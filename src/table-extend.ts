// src/table-extend.ts — grid 表格里扩选与折叠的步长（change propose-table-selection-shape-dec09 tasks 4.1 / 4.4）。
//
// 合同：keymap-commands「shift-extend 扩选」的「grid 表格里的水平扩选」段与「编辑器光标命令的硬化底座」的
// 矩形折叠段。纯判定（只读 EditorState，经 selection-shape 的同一份表格归属）：返回 delegate 时由既有命令
// 走 cell 内逐字素 / 按词的硬化落点，这里只决定「越过 cell 内容边缘」与「矩形态每步一格」两件事。
// 纪律：strip-only 语法（单测层直接加载）。
import type { EditorState } from "@codemirror/state";
import { cellContentRange, gridTableOnLine } from "./cell-geometry";
import { cellContentEnd, cellContentStart, selectionShape, tableCellAt } from "./selection-shape";

/** 四条 `editor.table-extend-*` 的命令级命中条件（tasks 4.2；keymap-commands「`⇧` 方向键进统一键位表」）：
 *  head 所在的逻辑行是矩形且未降级的 grid 表格行（与 grid Enter 同一份行相交规则 `gridTableOnLine`，引用前缀与
 *  顶层缩进不漏）。可编辑与只读会话同判；code 模式没有 GFM 语法树、恒为假。为假时分发器不消费、交回原生。 */
export function tableExtendGate(state: EditorState): boolean {
  return gridTableOnLine(state, state.selection.main.head) !== null;
}

export type TableStep =
  | { kind: "delegate" }
  | { kind: "stay" }
  | { kind: "move"; head: number }
  /** 折叠光标在 cell 的对齐空白里：先把光标归到这一格内容的近端（anchor），再由既有步长推进（2026-12-10 真机 266c T4）。 */
  | { kind: "snap"; anchor: number };

const DELEGATE: TableStep = { kind: "delegate" };
const STAY: TableStep = { kind: "stay" };

/** ⌃⇧F / ⌃⇧B / ⇧→ / ⇧←（以及 ⌥⇧F / ⌥⇧B 的越界部分）：
 *  - head 不在 grid 表格行的 cell 里：delegate；
 *  - 线性形状、head 在 cell 内容内部：delegate（既有逐字素 / 按词落点，不跨管道符）；
 *  - head 已在内容边缘（或其外的对齐空白、或空 cell），或形状已含 cell：一步越过对齐空白与隐藏管道符，
 *    落到相邻 cell 内容的近端；没有相邻 cell（行首 / 行末格）时不动，MUST NOT 折到相邻行。 */
export function tableHorizontalStep(state: EditorState, forward: boolean): TableStep {
  const main = state.selection.main;
  const at = tableCellAt(state, main.head);
  if (at === null || at.row < 0) return DELEGATE;
  const row = at.table.rows[at.row];
  const slot = row.slots[at.col];
  const content = cellContentRange(state, slot);
  const empty = content.from >= content.to;
  const cellular = selectionShape(state).kind !== "linear";
  // 从对齐空白起步（keymap-commands「从对齐空白起步的扩选」）：折叠光标在内容之前向前扩、或在内容之后向后扩时，
  // 对齐空白不是看得见的内容，不得单独成为一步、也不得被选进选区——先归到内容近端再推进。
  // 判据用原始 head（main.head）而非 tableCellAt 的钳后 pos：落在 row.from 之前（行首 | 之前、容器前缀 >）与行尾管道
  // 之后的 head 已被 tableCellAt 钳成内容边缘，用钳后 pos 会让这些位置跳过 snap、第一步仍选中对齐空白（评审 r1-delta R3-P3-1）。
  if (main.empty && !empty && (forward ? main.head < content.from : main.head > content.to)) {
    return { kind: "snap", anchor: forward ? content.from : content.to };
  }
  const atEdge = empty || (forward ? at.pos >= content.to : at.pos <= content.from);
  if (!cellular && !atEdge) return DELEGATE;
  const next = row.slots[at.col + (forward ? 1 : -1)];
  if (next === undefined) return STAY;
  return { kind: "move", head: forward ? cellContentStart(state, next) : cellContentEnd(state, next) };
}

/** ⌃⇧E / ⌃⇧A：形状含 cell 时 head 到所在行的末格内容末端 / 首格内容起点；其余 delegate（cell 内 ⌃⇧E
 *  到本格内容右缘、⌃⇧A 到可见行首，沿用既有落点）。 */
export function tableLineBoundaryStep(state: EditorState, forward: boolean): TableStep {
  const main = state.selection.main;
  if (selectionShape(state).kind === "linear") return DELEGATE;
  const at = tableCellAt(state, main.head);
  if (at === null || at.row < 0) return DELEGATE;
  const slots = at.table.rows[at.row].slots;
  const head = forward ? cellContentEnd(state, slots[slots.length - 1]) : cellContentStart(state, slots[0]);
  return head === main.head ? STAY : { kind: "move", head };
}

/** 4.4：形状含 cell 时，普通移动键先折叠到 head 所在 cell——forward（→ / ⌃F）到内容右缘，backward（← / ⌃B）
 *  到内容起点，other（⌃E ⌃A ⌃N ⌃P ↑ ↓）到内容起点、再由命令按既有语义移动。线性或折叠光标返回 null。
 *  内容右缘的可停靠回退归视图侧（keymap-commands「可停靠」判据）。 */
export function tableCollapseTarget(state: EditorState, kind: "forward" | "backward" | "other"): number | null {
  const main = state.selection.main;
  if (main.empty || selectionShape(state).kind === "linear") return null;
  const at = tableCellAt(state, main.head);
  if (at === null || at.row < 0) return null;
  const slot = at.table.rows[at.row].slots[at.col];
  return kind === "forward" ? cellContentEnd(state, slot) : cellContentStart(state, slot);
}
