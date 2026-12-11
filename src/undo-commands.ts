// src/undo-commands.ts — 命令层「跳过空撤销步」的撤销 / 重做（change fix-ime-undo-grouping-dec11 tasks 1）。
//
// 背景：WKWebView 拼音提交在 `deleteCompositionText` 之后把组合事件合成为空 ChangeSet（CM history 的
// `addChanges` L501 前置判据 `!lastEvent.changes.empty` 短路），随后 `insertFromComposition` 另起事件，
// 于是在撤销栈里留下一个「应用后不改变文档」的空事件——打中文后每隔一次 ⌘Z 都不做事。
//
// 本模块在命令层收口：试算 undo/redo，跳过 `!docChanged` 的空条目，直到真正改文档或栈耗尽。
// 只用公开 API（`undo({ state, dispatch })` / `redo({ state, dispatch })`），不读 CM 未导出的 history 内部。
// 作用于 md 与 code 两种模式（二者共享同一个 history 扩展；命令是模式无关的共享入口）。
import { EditorState, Transaction } from "@codemirror/state";
import { redo, undo } from "@codemirror/commands";

/** skipEmptyUndo / skipEmptyRedo 需要的最小 view 面（真 EditorView 与单测 fake view 都满足）。 */
export interface HistoryDispatchView {
  state: EditorState;
  dispatch(trs: readonly Transaction[]): void;
}

/** 撤销 / 重做这两条 CM 公开命令的试算签名。 */
type HistoryCommand = typeof undo | typeof redo;

/** 试算一条撤销 / 重做事务（不派发）；返回 null = 栈耗尽或栈顶是纯选区条目（CM 常规 undo 对这类返回 false）。 */
export function trialHistoryTransaction(command: HistoryCommand, state: EditorState): Transaction | null {
  let tr: Transaction | null = null;
  const ok = command({ state, dispatch: (t: Transaction) => { tr = t; } });
  return ok && tr !== null ? tr : null;
}

/** 从栈顶起收集撤销 / 重做事务：跳过「应用后不改变文档」的空 ChangeSet 条目，直到改文档或栈耗尽。
 *  返回 null = 链上没有真正改文档的那一条（MUST NOT 派发任何事务——空条目带 startSelection，
 *  派发会把选区改掉，违反「无事发生」）。 */
export function collectHistoryTransactions(command: HistoryCommand, state: EditorState): Transaction[] | null {
  const trs: Transaction[] = [];
  let current = state;
  for (;;) {
    const tr = trialHistoryTransaction(command, current);
    if (tr === null) return null;
    trs.push(tr);
    if (tr.docChanged) return trs;
    current = tr.state;
  }
}

/** 跳过空步的撤销命令：把整串事务一次性交给 view（view 只更新一次）。返回是否真的改了文档。 */
export function skipEmptyUndo(view: HistoryDispatchView): boolean {
  const trs = collectHistoryTransactions(undo, view.state);
  if (trs === null) return false;
  view.dispatch(trs);
  return true;
}

/** 跳过空步的重做命令（对称）。 */
export function skipEmptyRedo(view: HistoryDispatchView): boolean {
  const trs = collectHistoryTransactions(redo, view.state);
  if (trs === null) return false;
  view.dispatch(trs);
  return true;
}

