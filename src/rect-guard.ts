// src/rect-guard.ts — cell 矩形 / 组合形状上的事务层兜底（ADR 0009 Decision 4；change propose-table-selection-shape-dec09 tasks 6.1a）。
//
// 合同：editor-live-preview「cell 矩形选区上的编辑」的「事务层兜底」段。照只读会话「DOM 入口拒收 + 事务层兜底」的先例：
// 起点形状含 cell 矩形或组合、且事务的某个改动区间（起点文档坐标）与所涉表的源码区间（第一张的 from 到最后一张的 to）
// 相交时，**用户直接输入族**的写入若不带矩形编辑 annotation 就整次拒收（文档与选区不变）并给一句说明（ADR 0009 Decision 8：
// 用户的操作没执行才说一句）。只看直接输入族（评审 r1 P1-1）：键入 / 删除 / 粘贴 / 拖放 / 剪切这些「按跨管道符的源码区间执行」
// 才会伤表的入口；应用自己发起的改写（改名对账 `input.rewrite`、URL 标题升级）与不带 userEvent 的程序化写入一律放行——
// 「带 userEvent」不等于「用户这一刻发起」，拦下应用改写会静默丢掉磁盘上已改过的引用。
// 豁免按 annotation 点名：`rectEdit`（矩形编辑模块，已过结构后置校验）、`appRewrite`（应用改写）、`trustedLoad`（打开与外部重载）、
// `backupRestore`（崩溃备份恢复）；撤销 / 重做以 `filter: false` dispatch，天然不经过本闸。
// 纪律：strip-only 语法（单测层直接加载）。
import { EditorState } from "@codemirror/state";
import type { Extension, Transaction } from "@codemirror/state";
import { appRewrite, backupRestore, trustedLoad } from "./editor-annotations";
import { rectEdit } from "./rect-edit";
import { selectionShape } from "./selection-shape";

/** 用户直接输入族（CM 的 userEvent 前缀口径，`Transaction.isUserEvent`）。 */
export const DIRECT_INPUT_EVENTS = ["input.type", "input.delete", "delete", "input.paste", "input.drop", "move.drop", "input.cut"] as const;

/** 起点形状所涉表的源码区间（矩形所在的表与组合里被吸附行的表；第一张的 from 到最后一张的 to）；线性形状 null。 */
export function guardedRange(state: EditorState): { from: number; to: number } | null {
  if (state.selection.main.empty) return null;
  const shape = selectionShape(state);
  if (shape.kind === "linear") return null;
  const tables = shape.kind === "rect" ? [shape.table] : shape.rowBlocks.map((b) => b.table);
  return { from: Math.min(...tables.map((t) => t.from)), to: Math.max(...tables.map((t) => t.to)) };
}

/** 这条事务会被兜底拒收吗（纯判定，单测直接驱动）。 */
export function guardRejects(tr: Transaction): boolean {
  if (!tr.docChanged) return false;
  if (!DIRECT_INPUT_EVENTS.some((event) => tr.isUserEvent(event))) return false;
  if (tr.annotation(rectEdit) || tr.annotation(appRewrite) || tr.annotation(trustedLoad) || tr.annotation(backupRestore)) return false;
  const range = guardedRange(tr.startState);
  if (range === null) return false;
  let hit = false;
  tr.changes.iterChangedRanges((fromA, toA) => {
    if (fromA <= range.to && toA >= range.from) hit = true;
  });
  return hit;
}

/** 兜底过滤器。被拒的都是用户直接输入，onReject 给一句说明（调用方负责推迟到 dispatch 之外）。 */
export function rectEditGuard(onReject: (tr: Transaction) => void): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!guardRejects(tr)) return tr;
    onReject(tr);
    return [];
  });
}
