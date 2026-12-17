// src/selection-paint.ts — 按形状绘制选区（ADR 0009；change propose-table-selection-shape-dec09 tasks 3.1–3.2）。
//
// 合同：editor-live-preview「选区形状」的绘制合同段 + 「live preview 装饰层」的选区可见范围段。
// - 线性部分：md 模式用本模块的 shapeSelectionLayer 取代 drawSelection 的选区层（同一个 class
//   cm-selectionLayer、同一个 marker class cm-selectionBackground，M285 的逐字符合同与既有断言不变），
//   画的是形状给出的线性区间、并剔除 grid 表格的全部行——表格行上 MUST NOT 有线性选中带
//   （2026-12-09 的 716 × 33,554,428 px 整窗带就是 CM 按文本行测量 grid 行、端点落在隐藏管道符零宽位时的退化）。
// - cell 内线性：mark 装饰 cm-lp-cell-text-selected，只覆盖选中的字形（不越出 cell 盒）。
// - cell 矩形 / 吸附行 / 被线性完整包住的表：cell 元素自身带 cm-lp-table-cell-selected（livePreview 的
//   cell mark attrs 与 EmptyTableCellWidget 自带选中态）。探针 1.3：另挂一层 mark 时 class 落在 cell 内层
//   span 上只涂字形框、空 cell widget 上完全不渲染，所以选中态必须落在 cell 元素自身。
// - 形状含 cell 时不画独立光标（编辑器根元素带 lumir-shape-cells，主题把光标层藏起来）。
import { EditorSelection, EditorState } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { EditorView, RectangleMarker, layer } from "@codemirror/view";
import type { StateEffect } from "@codemirror/state";
import { gridTablesInRange } from "./cell-geometry";
import { cellContentEnd, cellContentStart, selectionShape, shapeCoveredCells, shapeHeadCell } from "./selection-shape";
import type { SelectionShape } from "./selection-shape";
import type { TableModel } from "./preview/table";

export interface SelectionPaint {
  shape: SelectionShape;
  /** 被选中整格着色的 cell：key = table.from + ":" + row + ":" + col。 */
  cells: Set<string>;
  /** 线性部分（含完整包住的表——这些表的全部 cell 也整格着色）。 */
  linear: { from: number; to: number }[];
  /** cell 内线性范围（只覆盖字形的 mark）；不在 cell 内时 null。 */
  inCell: { from: number; to: number } | null;
}

const cache = new WeakMap<EditorState, SelectionPaint>();

export function cellKey(table: TableModel, row: number, col: number): string {
  return table.from + ":" + row + ":" + col;
}

/** 形状的绘制读数（同一 state 只算一次）。 */
export function selectionPaint(state: EditorState): SelectionPaint {
  const hit = cache.get(state);
  if (hit) return hit;
  const shape = selectionShape(state);
  const cells = new Set<string>();
  for (const c of shapeCoveredCells(shape)) cells.add(cellKey(c.table, c.row, c.col));
  let linear: { from: number; to: number }[] = [];
  let inCell: { from: number; to: number } | null = null;
  if (shape.kind === "linear" && shape.from < shape.to) {
    const table = gridTablesInRange(state, shape.from, shape.from).find((t) => t.from <= shape.from && t.to >= shape.to);
    const slot = table?.rows.flatMap((r) => r.slots).find((s) => shape.from >= s.from && shape.to <= s.to);
    if (table && slot && !(shape.from <= table.from && shape.to >= table.to)) inCell = { from: shape.from, to: shape.to };
    else linear = [{ from: shape.from, to: shape.to }];
  } else if (shape.kind === "combo") linear = shape.linear;
  const paint = { shape, cells, linear, inCell };
  cache.set(state, paint);
  return paint;
}

/** 被线性完整包住的表（只在给定窗口里找，绘制按视口取）。 */
export function enclosedTables(state: EditorState, linear: { from: number; to: number }[], from: number, to: number): TableModel[] {
  const out: TableModel[] = [];
  for (const r of linear) {
    const lo = Math.max(r.from, from);
    const hi = Math.min(r.to, to);
    if (lo > hi) continue;
    for (const t of gridTablesInRange(state, lo, hi)) if (r.from <= t.from && r.to >= t.to) out.push(t);
  }
  return out;
}

/** 线性区间减去与它相交的 grid 表的全部行（表头行到末行、含分隔行与容器前缀）。 */
export function linearSegments(state: EditorState, range: { from: number; to: number }, from: number, to: number): { from: number; to: number }[] {
  const lo = Math.max(range.from, from);
  const hi = Math.min(range.to, to);
  if (lo >= hi) return [];
  let segments = [{ from: lo, to: hi }];
  for (const t of gridTablesInRange(state, lo, hi)) {
    const blockFrom = state.doc.lineAt(t.from).from;
    const blockTo = state.doc.lineAt(t.to).to;
    const next: { from: number; to: number }[] = [];
    for (const s of segments) {
      if (s.to <= blockFrom || s.from > blockTo) {
        next.push(s);
        continue;
      }
      // 表前一段止于表格首行之前的换行（不画到表格行行首）；表后一段起于末行之后的下一行行首
      if (s.from < blockFrom) next.push({ from: s.from, to: Math.max(s.from, blockFrom - 1) });
      if (s.to > blockTo + 1) next.push({ from: blockTo + 1, to: s.to });
    }
    segments = next.filter((s) => s.to > s.from);
  }
  return segments;
}

/**
 * 选区层几何合同（docs/specs/editor-caret.md C8）：选区矩形左缘 MUST >= 行号 gutter 右缘。
 * md 的列模板固定左轨道最小 24px（正文居中合同，m281），而 2–3 位行号的 gutter 盒约 34px，
 * 窄视口下 gutter 盒溢出到正文列左缘；CM 对跨行选区的中间行 / 末行从内容元素左缘起画，
 * 于是选区盖住行号。这里按 gutter 实测右缘裁掉矩形左侧的越界部分，不动列模板。
 */
function gutterRightInLayer(view: EditorView): number | null {
  const gutters = view.scrollDOM.querySelector(".cm-gutters");
  if (!gutters) return null;
  const base = view.scrollDOM.getBoundingClientRect().left - view.scrollDOM.scrollLeft;
  return gutters.getBoundingClientRect().right - base;
}

function clampToGutter(m: RectangleMarker, minLeft: number | null): RectangleMarker {
  if (minLeft === null || m.left >= minLeft) return m;
  const cut = minLeft - m.left;
  const width = m.width === null ? null : Math.max(0, m.width - cut);
  return new RectangleMarker("cm-selectionBackground", minLeft, m.top, width, m.height);
}

export const shapeSelectionLayer: Extension = layer({
  above: false,
  class: "cm-selectionLayer",
  markers(view) {
    const paint = selectionPaint(view.state);
    const markers: RectangleMarker[] = [];
    const { from, to } = view.viewport;
    const minLeft = gutterRightInLayer(view);
    for (const r of paint.linear) {
      for (const s of linearSegments(view.state, r, from, to)) {
        for (const m of RectangleMarker.forRange(view, "cm-selectionBackground", EditorSelection.range(s.from, s.to))) markers.push(clampToGutter(m, minLeft));
      }
    }
    return markers;
  },
  update(update) {
    return update.docChanged || update.selectionSet || update.viewportChanged || update.geometryChanged;
  },
});

/** 形状含 cell 时根元素带 lumir-shape-cells（主题据此不画独立光标）。 */
const NO_ATTRS: Record<string, string> = {};
const CELLS_ATTRS: Record<string, string> = { class: "lumir-shape-cells" };
export const shapeEditorClass: Extension = EditorView.editorAttributes.compute(["selection", "doc"], (state) =>
  selectionPaint(state).shape.kind === "linear" ? NO_ATTRS : CELLS_ATTRS);

export const selectionPaintTheme: Extension = EditorView.theme({
  "&.lumir-shape-cells .cm-cursorLayer": { display: "none" },
});

/** md 模式的绘制装配点（选区层 + 根 class + 主题）；cell 着色在 livePreview 的表格装饰里读 selectionPaint。 */
export const selectionPaintExtensions: Extension = [shapeSelectionLayer, shapeEditorClass, selectionPaintTheme];

/** 含 cell 的形状上 head 格的 DOM 元素（摘录浮动钮的锚，content-width 的揭示同取这一格）；没有则 null。
 *  按行元素 + aria-colindex 找，不按 head 位置的坐标找——head 落在隐藏管道符两侧时坐标退化（2026-12-09 现场）。 */
export function headCellElement(view: EditorView): HTMLElement | null {
  const cell = shapeHeadCell(view.state, selectionPaint(view.state).shape);
  if (cell === null) return null;
  const row = cell.table.rows[cell.row];
  let node: Node | null;
  try {
    node = view.domAtPos(row.from).node;
  } catch {
    return null;
  }
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  const line = el?.closest(".cm-lp-table-row") ?? null;
  return line?.querySelector<HTMLElement>('.cm-lp-table-cell[aria-colindex="' + (cell.col + 1) + '"]') ?? null;
}

/** 含 cell 的形状的揭示：走同一条公开 CM 揭示路径（EditorView.scrollIntoView），目标是 head 格的内容区间，
 *  不是 head 位置（content-width「同一公开 CM 扩展路径揭示」条款的实现约束，design.md §3.3）。线性返回 null。 */
export function shapeRevealEffect(state: EditorState): StateEffect<unknown> | null {
  const cell = shapeHeadCell(state, selectionPaint(state).shape);
  if (cell === null) return null;
  return EditorView.scrollIntoView(EditorSelection.range(cellContentStart(state, cell.slot), cellContentEnd(state, cell.slot)));
}
