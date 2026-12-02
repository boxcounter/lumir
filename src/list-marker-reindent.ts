// src/list-marker-reindent.ts — `Enter` 自动编号重排后的后代缩进同步（纯判定 + ChangeSet）。
//
// 背景（change fix-ordered-list-marker-width-dec02，合同 docs/specs/lists.md L9）：
// 上游 `insertNewlineContinueMarkupCommand` 的 `renumberList` 把后续有序项的字面编号顺延
// （`9.` → `10.`），marker 变宽使该项内容列 3 → 4，但它只改数字、不碰后代行。后代仍保持
// 3 空格时，CommonMark 不再把它们解析为该项的子项——解析树深度从 2 掉到 1。
//
// 本模块只做三件事：
//   1. 从上游事务里认出「编号替换」change（旧 / 新文本都是纯数字，且落在 ordered marker 的
//      数字段内）；
//   2. 比较该项重排前后的**内容列**；相等即不处理（`8.`→`9.` 这类宽度未变的项逐字节不动）；
//   3. 对内容列变了的项，把它旧节点覆盖的后代行整体平移相同列数，产出以**新文档**为基线的
//      `ChangeSet`。
//
// 纪律：
// - **同一语义一处真源**：marker / 内容列 / 引用前缀都取 `src/preview/lists.ts` 的
//   `markerTextAt`（裸 marker 行与渲染层已在用的同一份纯文本判定），不在这里另写一套正则。
// - 不改上游包、不改保存链路、不做全局格式化；只产出这一个事务内要补的 changes。
// - 本文件不得出现 strip-only 不支持的语法，单测在 Node 类型剥离层直接跑它。

import { ChangeSet } from "@codemirror/state";
import type { Text, Transaction } from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { markerTextAt } from "./preview/lists";

type ListItemNode = ReturnType<typeof syntaxTree>["topNode"];
type SyntaxTree = ReturnType<typeof syntaxTree>;

/** 从 `pos` 向上找最近的列表项；先命中代码块 / 表格等非列表上下文时返回 null。 */
function listItemAt(tree: SyntaxTree, pos: number): ListItemNode | null {
  let node: ListItemNode | null = tree.resolveInner(pos, 1);
  while (node && node.name !== "Document") {
    if (node.name === "ListItem") {
      const parent = node.parent;
      return parent && (parent.name === "BulletList" || parent.name === "OrderedList") ? node : null;
    }
    if (node.name === "FencedCode" || node.name === "CodeBlock" || node.name === "Table" || node.name === "HTMLBlock") {
      return null;
    }
    node = node.parent;
  }
  return null;
}

/** 一行的缩进平移目标：引用前缀之后（有引用时）或行首。空白行返回 null（不写行尾空白）。 */
function shiftAnchor(doc: Text, lineFrom: number, quote: string): number | null {
  const line = doc.lineAt(lineFrom);
  if (/^\s*$/.test(line.text)) return null;
  return line.from + (quote.length > 0 && line.text.startsWith(quote) ? quote.length : 0);
}

/**
 * 上游事务里由 `renumberList` 引起、且内容列真的变化了的 ordered 项，其后的缩进补丁。
 * 返回 null = 没有需要补的编辑（调用方应原样 dispatch 上游事务）。
 */
export function markerWidthReindentChanges(tr: Transaction): ChangeSet | null {
  if (!tr.docChanged) return null;
  const oldDoc = tr.startState.doc;
  const newDoc = tr.newDoc;

  let maxOldTo = 0;
  tr.changes.iterChanges((_fromA, toA) => {
    maxOldTo = Math.max(maxOldTo, toA);
  });
  // 旧树只需要覆盖被重排的项及其兄弟（上游 renumberList 本身也要求树覆盖到这些节点）。
  const oldTree =
    ensureSyntaxTree(tr.startState, Math.min(oldDoc.length, maxOldTo + 4096), 25) ?? syntaxTree(tr.startState);

  // 行起始位 → { 插入点（行内偏移）, 平移列数 }。多个受影响项覆盖同一行时按行聚合，
  // 外层项先遇到、以它的引用前缀决定插入点；内层项的内容列变化继续叠加到同一行。
  const perLine = new Map<number, { at: number; delta: number }>();

  tr.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
    const before = oldDoc.sliceString(fromA, toA);
    const after = inserted.toString();
    // renumberList 的 change 恰好覆盖 marker 的数字段；新行插入 / 空项删除不会命中。
    if (!/^\d+$/.test(before) || !/^\d+$/.test(after)) return;

    const oldLine = oldDoc.lineAt(fromA);
    const oldMarker = markerTextAt(oldLine.text, oldLine.from);
    if (!oldMarker || !oldMarker.ordered) return;
    // 数字段 = marker 去掉末尾分隔符（`.` / `)`）。change 必须正好落在这里，避免把正文里的
    // 纯数字替换误认成编号重排。
    if (fromA !== oldMarker.markerFrom || toA !== oldMarker.markerTo - 1) return;

    const oldItem = listItemAt(oldTree, oldMarker.markerFrom);
    if (!oldItem || oldItem.parent?.name !== "OrderedList") return;
    if (!oldItem.getChild("ListMark")) return;

    const newLine = newDoc.lineAt(fromB);
    const newMarker = markerTextAt(newLine.text, newLine.from);
    if (!newMarker || !newMarker.ordered) return;
    if (fromB < newMarker.markerFrom || fromB >= newMarker.markerTo) return;

    const oldColumn = oldMarker.contentFrom - oldLine.from;
    const newColumn = newMarker.contentFrom - newLine.from;
    const delta = newColumn - oldColumn;
    // 数字变了但宽度没变（`8.`→`9.`）⇒ 内容列未变 ⇒ 该项及其后代逐字节不动。
    if (delta === 0) return;

    // 旧项的 `to` 覆盖它的全部后代；映射到新文档后作为后代行的右边界。用旧节点而不是新树，
    // 是因为新树可能只解析到 marker 附近，未必覆盖长后代。
    const endPos = tr.changes.mapPos(oldItem.to, -1);
    if (endPos <= newLine.to) return;
    const endLine = newDoc.lineAt(endPos - 1);
    for (let number = newLine.number + 1; number <= endLine.number; number += 1) {
      const line = newDoc.line(number);
      const at = shiftAnchor(newDoc, line.from, oldMarker.quote);
      if (at === null) continue;
      const existing = perLine.get(line.from);
      if (existing) {
        existing.delta += delta;
      } else {
        perLine.set(line.from, { at: at - line.from, delta });
      }
    }
  });

  if (perLine.size === 0) return null;

  const edits: { from: number; to: number; insert: string }[] = [];
  for (const [lineFrom, { at, delta }] of [...perLine].sort((a, b) => a[0] - b[0])) {
    if (delta === 0) continue;
    const from = lineFrom + at;
    if (delta > 0) {
      edits.push({ from, to: from, insert: " ".repeat(delta) });
      continue;
    }
    // 负向：只删空格，遇到 tab 即停——不引入第二套 tab 展开 / 改写规则；少删只会保留额外
    // 缩进，不会破坏嵌套。
    const text = newDoc.lineAt(lineFrom).text;
    let available = 0;
    while (at + available < text.length && text[at + available] === " ") available += 1;
    const remove = Math.min(-delta, available);
    if (remove > 0) edits.push({ from, to: from + remove, insert: "" });
  }
  if (edits.length === 0) return null;
  return ChangeSet.of(edits, newDoc.length);
}
