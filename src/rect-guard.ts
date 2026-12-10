// src/rect-guard.ts — cell 矩形 / 组合形状上的事务层兜底（ADR 0009 Decision 4；change propose-table-selection-shape-dec09 tasks 6.1a）。
//
// 合同：editor-live-preview「cell 矩形选区上的编辑」的「事务层兜底」段。照只读会话「DOM 入口拒收 + 事务层兜底」的先例：
// 起点形状含 cell 矩形或组合、且事务的某个改动区间（起点文档坐标）与所涉表的源码区间（第一张的 from 到最后一张的 to）
// 相交时，不带矩形编辑 annotation 的事务整次拒收（文档与选区不变）。表外写入照常落地。豁免只按 annotation 点名：
// `trustedLoad`（打开与外部重载）、`backupRestore`（崩溃备份恢复）；撤销 / 重做以 `filter: false` dispatch，天然不经过本闸。
// 说明只给用户发起的写入（事务带 userEvent）；程序化写入静默拒收（ADR 0009 Decision 8：用户的操作没执行才说一句）。
// 纪律：strip-only 语法（单测层直接加载）。
import { EditorState, Transaction } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { backupRestore, trustedLoad } from "./editor-annotations";
import { rectEdit } from "./rect-edit";
import { selectionShape } from "./selection-shape";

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
  if (tr.annotation(rectEdit) || tr.annotation(trustedLoad) || tr.annotation(backupRestore)) return false;
  const range = guardedRange(tr.startState);
  if (range === null) return false;
  let hit = false;
  tr.changes.iterChangedRanges((fromA, toA) => {
    if (fromA <= range.to && toA >= range.from) hit = true;
  });
  return hit;
}

/** 兜底过滤器。onRejectByUser 只在被拒的事务带 userEvent 时调用（调用方负责推迟到 dispatch 之外再给说明）。 */
export function rectEditGuard(onRejectByUser: (tr: Transaction) => void): Extension {
  return EditorState.transactionFilter.of((tr) => {
    if (!guardRejects(tr)) return tr;
    if (tr.annotation(Transaction.userEvent) !== undefined) onRejectByUser(tr);
    return [];
  });
}
