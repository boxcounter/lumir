// src/selection-shape.ts — 选区形状（ADR 0009；change propose-table-selection-shape-dec09 tasks 2.1）。
//
// 合同：editor-live-preview「选区形状：线性范围与 cell 矩形」。形状是 selection + doc + tree 的**纯函数**，
// 只读源码结构（经 src/cell-geometry.ts 的同一份表格模型），不读 DOM / AX，不存进 state——撤销恢复选区
// 就等于恢复形状（REVIEW.md「同一语义两处真源」条）。产生者（键盘、指针）与消费者（编辑入口、剪贴板、
// 绘制、测试断言）共用这一处实现。
//
// 纪律：与 cell-geometry.ts 同层，strip-only 语法（单测层直接加载）。
import type { EditorState } from "@codemirror/state";
import { syntaxTreeAvailable } from "@codemirror/language";
import { cellContentRange, gridTableOnLine } from "./cell-geometry";
import { quotePrefixEnd } from "./indent-columns";
import type { TableModel, TableRow, TableSlot } from "./preview/table";

export interface CellRef {
  /** table.rows 的下标（0 = 表头行；分隔行不在 rows 里，归表头行）。 */
  row: number;
  col: number;
}

export interface LinearShape {
  kind: "linear";
  /** 钳后的方向化端点（表格行边缘与容器前缀上的端点已钳进 cell；表外端点原样）。 */
  anchor: number;
  head: number;
  from: number;
  to: number;
}

export interface RectShape {
  kind: "rect";
  table: TableModel;
  rowTop: number;
  rowBottom: number;
  colLeft: number;
  colRight: number;
  anchorCell: CellRef;
  headCell: CellRef;
}

export interface RowBlock {
  table: TableModel;
  rowTop: number;
  rowBottom: number;
}

export interface ComboShape {
  kind: "combo";
  /** 表外线性部分（0 或 1 段，已收进相邻非空行，不含表前后空行）。 */
  linear: { from: number; to: number }[];
  /** 端点所在表的吸附行（全部列），按文档序。 */
  rowBlocks: RowBlock[];
}

export type SelectionShape = LinearShape | RectShape | ComboShape;

export interface CoveredCell {
  table: TableModel;
  row: number;
  col: number;
  slot: TableSlot;
}

/** 空 cell 的落点：slot 起点之后一位（左侧对齐空白之后）；零宽 slot 取起点。 */
export function emptyCellLanding(slot: TableSlot): number {
  return Math.min(slot.from + 1, slot.to);
}

/** cell 内容的起点 / 末端；空 cell 两者都是空 cell 落点。 */
export function cellContentStart(state: EditorState, slot: TableSlot): number {
  const c = cellContentRange(state, slot);
  return c.from < c.to ? c.from : emptyCellLanding(slot);
}

export function cellContentEnd(state: EditorState, slot: TableSlot): number {
  const c = cellContentRange(state, slot);
  return c.from < c.to ? c.to : emptyCellLanding(slot);
}

interface Endpoint {
  /** 表内归属；null = 表外（含所在表被完整包住）。 */
  table: TableModel | null;
  /** 行下标；分隔行 = -1。 */
  row: number;
  /** 列下标；分隔行上 = -1（由另一端决定）。 */
  col: number;
  /** 钳后位置（只对表内端点有意义）。 */
  pos: number;
  /** 钳后是否落在 slot 闭区间内（cellClamp.inside 口径）。 */
  inside: boolean;
}

function rowOnLine(table: TableModel, lineFrom: number, lineTo: number): number {
  return table.rows.findIndex((r) => r.from >= lineFrom && r.from <= lineTo);
}

function slotIndexAt(row: TableRow, pos: number): number {
  return row.slots.findIndex((s) => pos >= s.from && pos <= s.to);
}

/** 端点所在行的 grid 表——只读**已解析**的语法树（评审 r1 P2-1）：端点所在行还没被解析到时按表外处置（线性），不为形状判定
 *  强行把解析推到文末（1MB 文档上每次约 25ms）。可达性：CodeMirror 保证视口与其后 100,000 字符已解析，指针与可见的键盘落点
 *  都在其中；落在未解析区的端点只来自 ⌘A / 扩到文末这类选区，而那时表格被完整包住，形状本就是线性。程序化 dispatch 到未解析区
 *  深处的跨 cell 选区会被判成线性（已知边界，单测钉住；解析推进后形状随之更正）。 */
function tableOnParsedLine(state: EditorState, pos: number): TableModel | null {
  if (!syntaxTreeAvailable(state, state.doc.lineAt(pos).to)) return null;
  return gridTableOnLine(state, pos);
}

function resolveEndpoint(state: EditorState, pos: number, from: number, to: number): Endpoint {
  const outside: Endpoint = { table: null, row: -1, col: -1, pos, inside: false };
  const table = tableOnParsedLine(state, pos);
  if (table === null) return outside;
  // 完整包住先判（含 ⌘A：起点 0 恰是 table.from）——被包住的表不算端点所在的表。
  if (from <= table.from && to >= table.to) return outside;
  const line = state.doc.lineAt(pos);
  if (table.separator.from >= line.from && table.separator.from <= line.to) {
    return { table, row: -1, col: -1, pos, inside: false };
  }
  const ri = rowOnLine(table, line.from, line.to);
  if (ri < 0) return outside;
  const row = table.rows[ri];
  if (row.slots.length === 0) return outside;
  const index = slotIndexAt(row, pos);
  if (index >= 0) return { table, row: ri, col: index, pos, inside: true };
  // 先钳：row.from 之前（容器前缀、项缩进、顶层前导缩进、行首管道左侧）→ 首格内容起点；
  // 行尾管道之外（含行尾空白）→ 末格内容末端。
  if (pos < row.slots[0].from) return { table, row: ri, col: 0, pos: cellContentStart(state, row.slots[0]), inside: true };
  const last = row.slots.length - 1;
  return { table, row: ri, col: last, pos: cellContentEnd(state, row.slots[last]), inside: true };
}

/** 单点的表内归属（不判完整包住）：行首 / 行尾管道之外与容器前缀上的位置已钳进首 / 末格；
 *  分隔行上 row = -1；表外 null。扩选与折叠命令用它找 head 所在的格。 */
export function tableCellAt(state: EditorState, pos: number): { table: TableModel; row: number; col: number; pos: number } | null {
  const e = resolveEndpoint(state, pos, pos, pos);
  return e.table === null ? null : { table: e.table, row: e.row, col: e.col, pos: e.pos };
}

/** 只有空白与引用前缀的行（indent-columns.ts 的 `quotePrefixEnd` 走到行尾）。 */
function isBlankLine(text: string): boolean {
  return quotePrefixEnd(text) === text.length;
}

/** 表格之前最后一个非空行的行尾；越过 floor 或没有则 -1。 */
function lastNonBlankBefore(state: EditorState, table: TableModel, floor: number): number {
  let n = state.doc.lineAt(table.from).number - 1;
  while (n >= 1) {
    const line = state.doc.line(n);
    if (line.to < floor) return -1;
    if (!isBlankLine(line.text)) return line.to;
    n -= 1;
  }
  return -1;
}

/** 表格之后第一个非空行的行首；越过 ceil 或没有则 -1。 */
function firstNonBlankAfter(state: EditorState, table: TableModel, ceil: number): number {
  let n = state.doc.lineAt(table.to).number + 1;
  while (n <= state.doc.lines) {
    const line = state.doc.line(n);
    if (line.from > ceil) return -1;
    if (!isBlankLine(line.text)) return line.from;
    n += 1;
  }
  return -1;
}

/** 每个 EditorState 只算一次当前选区的形状（评审 r1 P2-1）：同一次更新里归一过滤器、兜底、绘制、显露、公式显露各自都要问形状。
 *  EditorState 不可变，按对象缓存不会过期。只缓存不带 range 的调用。 */
const shapeCache = new WeakMap<EditorState, SelectionShape>();

/** 选区形状。range 缺省取 state.selection.main（allowMultipleSelections 关闭，只看 main）。 */
export function selectionShape(state: EditorState, range?: { anchor: number; head: number }): SelectionShape {
  if (range !== undefined) return computeShape(state, range);
  const hit = shapeCache.get(state);
  if (hit !== undefined) return hit;
  const shape = computeShape(state);
  shapeCache.set(state, shape);
  return shape;
}

function computeShape(state: EditorState, range?: { anchor: number; head: number }): SelectionShape {
  const anchor = range?.anchor ?? state.selection.main.anchor;
  const head = range?.head ?? state.selection.main.head;
  const from = Math.min(anchor, head);
  const to = Math.max(anchor, head);
  if (from === to) return { kind: "linear", anchor, head, from, to };
  const a = resolveEndpoint(state, anchor, from, to);
  const h = resolveEndpoint(state, head, from, to);
  if (a.table === null && h.table === null) return { kind: "linear", anchor, head, from, to };
  if (a.table !== null && h.table !== null && a.table.from === h.table.from) {
    const table = a.table;
    if (a.row >= 0 && a.row === h.row && a.col === h.col && a.inside && h.inside) {
      return { kind: "linear", anchor: a.pos, head: h.pos, from: Math.min(a.pos, h.pos), to: Math.max(a.pos, h.pos) };
    }
    const rowA = a.row < 0 ? 0 : a.row;
    const rowH = h.row < 0 ? 0 : h.row;
    let colA = a.col;
    let colH = h.col;
    if (a.row < 0 && h.row < 0) {
      colA = 0;
      colH = table.columns - 1;
    } else if (a.row < 0) colA = colH;
    else if (h.row < 0) colH = colA;
    return {
      kind: "rect",
      table,
      rowTop: Math.min(rowA, rowH),
      rowBottom: Math.max(rowA, rowH),
      colLeft: Math.min(colA, colH),
      colRight: Math.max(colA, colH),
      anchorCell: { row: rowA, col: colA },
      headCell: { row: rowH, col: colH },
    };
  }
  // 组合：表外线性 + 表内整行吸附（裁决点 3）。lo / hi = 文档序靠前 / 靠后的端点。
  const [lo, hi] = anchor <= head ? [a, h] : [h, a];
  const rowBlocks: RowBlock[] = [];
  let linFrom = from;
  let linTo = to;
  if (lo.table !== null) {
    rowBlocks.push({ table: lo.table, rowTop: lo.row < 0 ? 0 : lo.row, rowBottom: lo.table.rows.length - 1 });
    linFrom = firstNonBlankAfter(state, lo.table, to);
  }
  if (hi.table !== null) {
    rowBlocks.push({ table: hi.table, rowTop: 0, rowBottom: hi.row < 0 ? 0 : hi.row });
    linTo = lastNonBlankBefore(state, hi.table, from);
  }
  const linear = linFrom >= 0 && linTo >= 0 && linFrom < linTo && linFrom >= from && linTo <= to ? [{ from: linFrom, to: linTo }] : [];
  return { kind: "combo", linear, rowBlocks };
}

/** head 所在的 cell（矩形取 headCell；组合里 head 在表内时取它所在行列，在分隔行上取表头首格）；
 *  线性或 head 在表外时 null。揭示滚动与摘录浮动钮在含 cell 的形状上取这一格的盒子（零宽位坐标会退化）。 */
export function shapeHeadCell(state: EditorState, shape: SelectionShape): { table: TableModel; row: number; col: number; slot: TableSlot } | null {
  if (shape.kind === "linear") return null;
  if (shape.kind === "rect") {
    const slot = shape.table.rows[shape.headCell.row]?.slots[shape.headCell.col];
    return slot ? { table: shape.table, row: shape.headCell.row, col: shape.headCell.col, slot } : null;
  }
  const main = state.selection.main;
  const h = resolveEndpoint(state, main.head, main.from, main.to);
  if (h.table === null) return null;
  const row = h.row < 0 ? 0 : h.row;
  const col = h.col < 0 ? 0 : h.col;
  const slot = h.table.rows[row]?.slots[col];
  return slot ? { table: h.table, row, col, slot } : null;
}

/** 形状覆盖的 cell（矩形与吸附行；被线性完整包住的表不在此列——那由绘制层按视口给整格着色）。 */
export function shapeCoveredCells(shape: SelectionShape): CoveredCell[] {
  const out: CoveredCell[] = [];
  const push = (table: TableModel, rowTop: number, rowBottom: number, colLeft: number, colRight: number) => {
    for (let r = rowTop; r <= rowBottom; r += 1) {
      const row = table.rows[r];
      for (let c = colLeft; c <= colRight; c += 1) {
        const slot = row.slots[c];
        if (slot) out.push({ table, row: r, col: c, slot });
      }
    }
  };
  if (shape.kind === "rect") push(shape.table, shape.rowTop, shape.rowBottom, shape.colLeft, shape.colRight);
  else if (shape.kind === "combo") for (const b of shape.rowBlocks) push(b.table, b.rowTop, b.rowBottom, 0, b.table.columns - 1);
  return out;
}

/** 归一目标：非空 main 选区的形状是钳过的线性、且与 state.selection 不相等时返回钳后端点；
 *  否则 null（含折叠光标、矩形、组合与已归一的线性——幂等）。 */
export function normalizedMainSelection(state: EditorState): { anchor: number; head: number } | null {
  const main = state.selection.main;
  if (main.empty) return null;
  const shape = selectionShape(state);
  if (shape.kind !== "linear") return null;
  if (shape.anchor === main.anchor && shape.head === main.head) return null;
  return { anchor: shape.anchor, head: shape.head };
}

/** 折叠光标在 grid cell 两端时应取的关联方向（editor-live-preview「空 cell 的编辑位置」）：落在非零宽 slot 的末端时
 *  朝前（-1，关联 cell 内的最后一个字符），落在 slot 起点时朝后（1）；其余位置（cell 内部、零宽 slot、表外）null。
 *  理由：slot 两侧紧挨着被隐藏的管道符（`Decoration.replace({})`），CodeMirror 按关联方向挑 DOM 落点——朝向隐藏管道符的
 *  一侧会把原生 DOM 选区放到行元素层级（不在该格的文本节点里），光标按 grid 行盒测量（整行高或零高），输入法的 marked text
 *  也写在那里（2026-12-10 真机现场；合成探针：`| x | | z |` 空 cell 末端 assoc 0 / 1 时 DOM 焦点 = 表格容器 DIV、光标高 0，
 *  assoc -1 时 = cell 文本节点、光标高 16）。纯函数，只读源码结构。 */
export function cellEdgeCaretAssoc(state: EditorState, pos: number): -1 | 1 | null {
  const line = state.doc.lineAt(pos);
  if (!line.text.includes("|")) return null;
  const table = tableOnParsedLine(state, pos);
  if (table === null) return null;
  const row = table.rows[rowOnLine(table, line.from, line.to)];
  if (row === undefined) return null;
  for (const slot of row.slots) {
    if (slot.to <= slot.from) continue;
    if (pos === slot.to) return -1;
    if (pos === slot.from) return 1;
  }
  return null;
}

/** 折叠 main 光标的关联方向需要改写时返回目标 assoc；否则 null（幂等）。 */
export function caretAssocFix(state: EditorState): -1 | 1 | null {
  const main = state.selection.main;
  if (!main.empty) return null;
  const want = cellEdgeCaretAssoc(state, main.head);
  if (want === null) return null;
  if (want === -1 ? main.assoc === -1 : main.assoc !== -1) return null;
  return want;
}
