// src/rect-edit.ts — cell 矩形 / 跨表格边界选区上的编辑核（ADR 0009；change propose-table-selection-shape-dec09）。
//
// 合同：editor-live-preview「cell 矩形选区上的编辑」——编辑只改被覆盖 cell 的内容区间；新增字节只有两种：向短行
// 补出的空列写值时在行尾追加缺失的 cell，以及结构后置校验判出错列 / 降级时给**被编辑的那一行**补首 / 尾竖线
//（ADR 0003 §3 的显式例外，ADR 0009 Decision 4）。dispatch 前用与渲染同一份 lezer GFM 解析器（findTables，经
// gridTablesInRange）重新解析结果源码、逐格比对；补后仍不成立整次拒绝。
//
// 纯函数：只读 EditorState，产出 changes + 新选区（不 dispatch、不读 DOM）。编辑入口（键盘命令、beforeinput、
// 粘贴 / 剪切、IME 收拢）共用这一处；它们 dispatch 时带 `rectEdit` annotation，事务层兜底据此放行。
// 纪律：strip-only 语法（单测层直接加载）。
import { Annotation, ChangeSet, EditorSelection } from "@codemirror/state";
import type { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { cellContentRange, gridTablesInRange } from "./cell-geometry";
import { cellContentStart, selectionShape, tableCellAt } from "./selection-shape";
import type { CellRef, SelectionShape } from "./selection-shape";
import type { TableModel, TableRow, TableSlot } from "./preview/table";

/** 矩形编辑模块 dispatch 的事务都带它（事务层兜底据此放行；带它的事务已过结构后置校验）。 */
export const rectEdit = Annotation.define<true>();

export type ShapeEditOp =
  | { kind: "clear" }
  /** 键入（含 IME 提交与按键入口径处置的单值粘贴）：text 是原文，写进格时由本模块转义。 */
  | { kind: "type"; text: string }
  /** 粘贴格子块（parseCellBlock 的结果；1×1 = 一个格的值，写进每个被覆盖的格）。 */
  | { kind: "block"; block: string[][] };

export type ShapeEditPlan =
  | { ok: true; changes: ChangeSet; selection: EditorSelection }
  | { ok: false; reason: "structure" }
  | { ok: false; reason: "oversize"; block: { rows: number; cols: number }; target: { rows: number; cols: number } }
  /** 跨表格边界的形状上粘贴多于一格的块（整次拒绝）。 */
  | { ok: false; reason: "combo-block"; block: { rows: number; cols: number } };

export interface ShapeEditOptions {
  /** 测试注入的变异体用：关掉逐行补竖线，结构后置校验因此判出拒绝（delta 场景「补竖线后仍不成立」）。 */
  patchPipes?: boolean;
}

// --- 格值 ---------------------------------------------------------------------------------------

/** 写进 cell 的值：换行与 Tab 换成空格；未转义的 `|` 写成 `\|`。「已转义」按结果源码判——紧挨在 `|` 前面的连续
 *  反斜杠（含 before 的尾部，即插入点之前的 cell 源码）为奇数个时不再加。 */
export function escapeCellValue(value: string, before = ""): string {
  const flat = value.replace(/\r\n|[\r\n\t]/g, " ");
  let run = 0;
  for (let i = before.length - 1; i >= 0 && before[i] === "\\"; i -= 1) run += 1;
  let out = "";
  for (const ch of flat) {
    if (ch === "|" && run % 2 === 0) out += "\\";
    out += ch;
    run = ch === "\\" ? run + 1 : 0;
  }
  return out;
}

/** cell 源码 → 格值（复制口径）：`\|` 还原为 `|`，字面 Tab 换成空格（否则 TSV 错格）。 */
export function unescapeCellValue(src: string): string {
  return src.replace(/\\\|/g, "|").replace(/\t/g, " ");
}

/** 剪贴板纯文本 → 格子块：含 Tab 按 TSV（Tab 分格、换行分行，末尾一个换行不成行）；否则是一个格的值，多行以空格连接。 */
export function parseCellBlock(text: string): string[][] {
  const normalized = text.replace(/\r\n?/g, "\n");
  if (normalized.includes("\t")) {
    const lines = normalized.replace(/\n$/, "").split("\n");
    return lines.map((line) => line.split("\t"));
  }
  return [[normalized.split("\n").join(" ")]];
}

// --- 表格模型上的小工具 ---------------------------------------------------------------------------

/** 短行补出的空列：零宽 slot 恰在行尾（真实的零宽空槽 `||` 总在行尾管道之前）。 */
function isPadded(row: TableRow, slot: TableSlot): boolean {
  return slot.from === slot.to && slot.from === row.to;
}

function realSlotCount(row: TableRow): number {
  let n = row.slots.length;
  while (n > 0 && isPadded(row, row.slots[n - 1])) n -= 1;
  return n;
}

function cellSource(state: EditorState, row: TableRow, slot: TableSlot): string {
  if (isPadded(row, slot)) return "";
  const c = cellContentRange(state, slot);
  return c.from < c.to ? state.doc.sliceString(c.from, c.to) : "";
}

function rowPipes(state: EditorState, row: TableRow): { leading: boolean; trailing: boolean; end: number } {
  const text = state.doc.sliceString(row.from, row.to);
  return { leading: text.trimStart().startsWith("|"), trailing: text.trimEnd().endsWith("|"), end: row.from + text.trimEnd().length };
}

interface Change { from: number; to: number; insert: string }

interface TableWrite {
  table: TableModel;
  /** row → (col → 写入的源码值，已转义)。 */
  rows: Map<number, Map<number, string>>;
}

function writeChanges(state: EditorState, w: TableWrite): Change[] {
  const out: Change[] = [];
  for (const [ri, cols] of w.rows) {
    const row = w.table.rows[ri];
    const appends: { col: number; value: string }[] = [];
    for (const [ci, value] of cols) {
      const slot = row.slots[ci];
      if (slot === undefined) continue;
      if (isPadded(row, slot)) {
        if (value !== "") appends.push({ col: ci, value });
        continue;
      }
      const c = cellContentRange(state, slot);
      if (c.from < c.to) {
        if (state.doc.sliceString(c.from, c.to) !== value) out.push({ from: c.from, to: c.to, insert: value });
      } else if (value !== "") {
        const at = Math.min(slot.from + 1, slot.to);
        out.push({ from: at, to: at, insert: value });
      }
    }
    if (appends.length > 0) {
      // 向补出的空列写值：在行尾按列序追加缺失的 cell（直到最后一个被写的列；中间没写的列追加空 cell）。
      const real = realSlotCount(row);
      const last = Math.max(...appends.map((a) => a.col));
      const pipes = rowPipes(state, row);
      let insert = "";
      for (let ci = real; ci <= last; ci += 1) {
        const v = appends.find((a) => a.col === ci)?.value ?? "";
        insert += pipes.trailing ? " " + v + " |" : " | " + v;
      }
      out.push({ from: pipes.end, to: pipes.end, insert });
    }
  }
  return out;
}

/** 期望的格值（trim 后的源码）：被写的格取写入值，其余取原值。 */
function expectedCells(state: EditorState, w: TableWrite): string[][] {
  return w.table.rows.map((row, ri) => row.slots.map((slot, ci) => {
    const v = w.rows.get(ri)?.get(ci);
    return v !== undefined ? v.trim() : cellSource(state, row, slot).trim();
  }));
}

/** 结构后置校验：结果源码里该表仍是同一张矩形且未降级的 grid 表、行列数不变、逐格等于期望。
 *  返回不一致的行（null = 表已不在 / 行列数变了）。 */
function verify(next: EditorState, from: number, to: number, expected: string[][]): number[] | null {
  ensureSyntaxTree(next, Math.min(next.doc.length, to + 1), 500);
  const table = gridTablesInRange(next, from, to).find((t) => t.from === from);
  if (!table || table.rows.length !== expected.length || table.columns !== expected[0].length) return null;
  const bad: number[] = [];
  table.rows.forEach((row, ri) => {
    const got = row.slots.map((slot) => cellSource(next, row, slot).trim());
    if (got.join("\u0000") !== expected[ri].join("\u0000")) bad.push(ri);
  });
  return bad;
}

/** 逐行补竖线：只给被编辑、且结构校验不过的行补——首格写成空且无行首管道补 `| `（TableRow 起点，容器前缀之后），
 *  末格（最后一个源码 slot）写成空且无行尾管道补 ` |`。 */
function pipePatches(state: EditorState, w: TableWrite, rows: Iterable<number>): Change[] {
  const out: Change[] = [];
  for (const ri of rows) {
    const cols = w.rows.get(ri);
    if (!cols) continue;
    const row = w.table.rows[ri];
    const pipes = rowPipes(state, row);
    const last = realSlotCount(row) - 1;
    const emptyAfter = (ci: number) => (cols.has(ci) ? cols.get(ci)!.trim() : cellSource(state, row, row.slots[ci]).trim()) === "";
    if (!pipes.leading && emptyAfter(0)) out.push({ from: row.from, to: row.from, insert: "| " });
    if (!pipes.trailing && last >= 0 && emptyAfter(last)) out.push({ from: pipes.end, to: pipes.end, insert: " |" });
  }
  return out;
}

/** 多张表的写入 + 表外线性改动，过结构后置校验（必要时逐行补竖线后再校验一次）。不成立返回 null。 */
export function planTableWrites(state: EditorState, writes: TableWrite[], linear: Change[], options: ShapeEditOptions = {}): ChangeSet | null {
  return planWithBase(state, writes, [...linear, ...writes.flatMap((w) => writeChanges(state, w))], options);
}

function planWithBase(state: EditorState, writes: TableWrite[], base: Change[], options: ShapeEditOptions): ChangeSet | null {
  const attempt = (changes: Change[]) => {
    const set = ChangeSet.of(changes, state.doc.length);
    const next = state.update({ changes: set, filter: false }).state;
    const bad = writes.map((w) => verify(next, set.mapPos(w.table.from, -1), set.mapPos(w.table.to, 1), expectedCells(state, w)));
    return { set, bad };
  };
  const first = attempt(base);
  if (first.bad.every((b) => b !== null && b.length === 0)) return first.set;
  if (options.patchPipes === false) return null;
  const patches = writes.flatMap((w, i) => {
    const b = first.bad[i];
    return pipePatches(state, w, b === null ? w.rows.keys() : b.filter((ri) => w.rows.has(ri)));
  });
  if (patches.length === 0) return null;
  const second = attempt([...base, ...patches]);
  return second.bad.every((b) => b !== null && b.length === 0) ? second.set : null;
}

// --- 形状上的编辑 --------------------------------------------------------------------------------

function newTableAt(next: EditorState, from: number, to: number): TableModel | null {
  ensureSyntaxTree(next, Math.min(next.doc.length, to + 1), 500);
  return gridTablesInRange(next, from, to).find((t) => t.from === from) ?? null;
}

function landing(next: EditorState, table: TableModel | null, cell: CellRef, fallback: number): number {
  const slot = table?.rows[cell.row]?.slots[cell.col];
  return slot ? cellContentStart(next, slot) : fallback;
}

function contentEnd(next: EditorState, table: TableModel | null, cell: CellRef, fallback: number): number {
  const slot = table?.rows[cell.row]?.slots[cell.col];
  if (!slot) return fallback;
  const c = cellContentRange(next, slot);
  return c.from < c.to ? c.to : cellContentStart(next, slot);
}

function rectWrite(table: TableModel, rowTop: number, rowBottom: number, colLeft: number, colRight: number, value: (dr: number, dc: number) => string): TableWrite {
  const rows = new Map<number, Map<number, string>>();
  for (let r = rowTop; r <= rowBottom; r += 1) {
    const cols = new Map<number, string>();
    for (let c = colLeft; c <= colRight; c += 1) cols.set(c, value(r - rowTop, c - colLeft));
    rows.set(r, cols);
  }
  return { table, rows };
}

/** 形状上的一次编辑（清空 / 键入 / 粘贴块）。线性形状返回 null（由既有线性路径处置）。 */
export function planShapeEdit(state: EditorState, shape: SelectionShape, op: ShapeEditOp, options: ShapeEditOptions = {}): ShapeEditPlan | null {
  if (shape.kind === "linear") return null;
  if (shape.kind === "rect") {
    const rows = shape.rowBottom - shape.rowTop + 1;
    const cols = shape.colRight - shape.colLeft + 1;
    let value: (dr: number, dc: number) => string;
    if (op.kind === "clear") value = () => "";
    else if (op.kind === "type") {
      const text = escapeCellValue(op.text);
      value = (dr, dc) => (dr === 0 && dc === 0 ? text : "");
    } else {
      const bRows = op.block.length;
      const bCols = Math.max(...op.block.map((r) => r.length));
      if (bRows === 1 && bCols === 1) {
        const v = escapeCellValue(op.block[0][0]);
        value = () => v;
      } else if (bRows > rows || bCols > cols) {
        return { ok: false, reason: "oversize", block: { rows: bRows, cols: bCols }, target: { rows, cols } };
      } else value = (dr, dc) => escapeCellValue(op.block[dr]?.[dc] ?? "");
    }
    const write = rectWrite(shape.table, shape.rowTop, shape.rowBottom, shape.colLeft, shape.colRight, value);
    const changes = planTableWrites(state, [write], [], options);
    if (changes === null) return { ok: false, reason: "structure" };
    const next = state.update({ changes, filter: false }).state;
    const table = newTableAt(next, changes.mapPos(shape.table.from, -1), changes.mapPos(shape.table.to, 1));
    if (op.kind === "type") {
      const at = contentEnd(next, table, { row: shape.rowTop, col: shape.colLeft }, changes.mapPos(state.selection.main.from, 1));
      return { ok: true, changes, selection: EditorSelection.single(at) };
    }
    const main = state.selection.main;
    const anchor = landing(next, table, shape.anchorCell, changes.mapPos(main.anchor, -1));
    const head = landing(next, table, shape.headCell, changes.mapPos(main.head, 1));
    return { ok: true, changes, selection: EditorSelection.single(anchor, head) };
  }
  // 组合：表外线性部分按源码精确编辑，被吸附的整行全部清空（裁决点 3）。
  if (op.kind === "block" && (op.block.length > 1 || op.block[0].length > 1)) {
    return { ok: false, reason: "combo-block", block: { rows: op.block.length, cols: Math.max(...op.block.map((r) => r.length)) } };
  }
  const text = op.kind === "clear" ? "" : op.kind === "type" ? op.text : op.block[0][0];
  const lin = shape.linear[0];
  const writes = shape.rowBlocks.map((b, i) => {
    const intoCell = lin === undefined && i === 0 && text !== "" ? escapeCellValue(text) : "";
    return rectWrite(b.table, b.rowTop, b.rowBottom, 0, b.table.columns - 1, (dr, dc) => (dr === 0 && dc === 0 ? intoCell : ""));
  });
  const linear: Change[] = lin ? [{ from: lin.from, to: lin.to, insert: text }] : [];
  const changes = planTableWrites(state, writes, linear, options);
  if (changes === null) return { ok: false, reason: "structure" };
  const main = state.selection.main;
  if (op.kind !== "clear") {
    if (lin) return { ok: true, changes, selection: EditorSelection.single(changes.mapPos(lin.from, -1) + text.length) };
    const next = state.update({ changes, filter: false }).state;
    const b = shape.rowBlocks[0];
    const table = newTableAt(next, changes.mapPos(b.table.from, -1), changes.mapPos(b.table.to, 1));
    return { ok: true, changes, selection: EditorSelection.single(contentEnd(next, table, { row: b.rowTop, col: 0 }, changes.mapPos(main.from, 1))) };
  }
  return { ok: true, changes, selection: EditorSelection.single(changes.mapPos(main.anchor, main.anchor <= main.head ? -1 : 1), changes.mapPos(main.head, main.head < main.anchor ? -1 : 1)) };
}

/** 当前选区上的编辑（便捷入口）：形状由同一个形状函数派生。 */
export function planSelectionEdit(state: EditorState, op: ShapeEditOp, options: ShapeEditOptions = {}): ShapeEditPlan | null {
  return planShapeEdit(state, selectionShape(state), op, options);
}

// --- 复制 / 剪切的序列化 ------------------------------------------------------------------------------

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 形状的剪贴板内容（复制口径；kill 槽同用）。矩形：TSV + 同形 `<table>`；组合：线性部分 + 吸附行整行源码按文档顺序
 *  拼接（含表头时连分隔行一起），无 HTML；线性形状：源码切片。 */
export function shapeClipboard(state: EditorState, shape: SelectionShape): { text: string; html: string | null } {
  if (shape.kind === "linear") return { text: state.doc.sliceString(shape.from, shape.to), html: null };
  if (shape.kind === "rect") {
    const grid: string[][] = [];
    for (let r = shape.rowTop; r <= shape.rowBottom; r += 1) {
      const row = shape.table.rows[r];
      const cells: string[] = [];
      for (let c = shape.colLeft; c <= shape.colRight; c += 1) {
        const slot = row.slots[c];
        cells.push(slot ? unescapeCellValue(cellSource(state, row, slot)) : "");
      }
      grid.push(cells);
    }
    const html = "<table>" + grid.map((cells) => "<tr>" + cells.map((v) => "<td>" + escapeHtml(v) + "</td>").join("") + "</tr>").join("") + "</table>";
    return { text: grid.map((cells) => cells.join("\t")).join("\n"), html };
  }
  const pieces: { from: number; to: number }[] = shape.linear.map((l) => ({ from: l.from, to: l.to }));
  for (const b of shape.rowBlocks) {
    const from = state.doc.lineAt(b.table.rows[b.rowTop].from).from;
    let end = b.table.rows[b.rowBottom].to;
    if (b.rowTop === 0 && b.rowBottom === 0) end = Math.max(end, b.table.separator.to);
    pieces.push({ from, to: state.doc.lineAt(end).to });
  }
  pieces.sort((a, b) => a.from - b.from);
  return { text: pieces.map((p) => state.doc.sliceString(p.from, p.to)).join("\n"), html: null };
}

// --- 折叠光标 / cell 内线性选区上的单格改动（tasks 6.1e / 6.2 / 6.3）---------------------------------------

/** 改动落在 grid cell 的同一个 slot 内时返回该格（行列与 slot）；否则 null。 */
export function cellOfChange(state: EditorState, from: number, to: number): { table: TableModel; row: number; col: number; slot: TableSlot } | null {
  const at = tableCellAt(state, from);
  if (at === null || at.row < 0) return null;
  const slot = at.table.rows[at.row].slots[at.col];
  if (slot === undefined || from < slot.from || to > slot.to || isPadded(at.table.rows[at.row], slot)) return null;
  return { table: at.table, row: at.row, col: at.col, slot };
}

/** 一格之内的改动（折叠光标逐字删除、cell 内键入 / 粘贴一个格的值）过同一结构后置校验与同一逐行补竖线
 *  （6.1c / 6.1e：无首尾竖线表里删空首格 / 末格会错列或整表降级）。不在 grid cell 内返回 undefined（调用方照旧执行）；
 *  补后仍不成立返回 null（整次拒绝）。 */
export function planInCellChange(state: EditorState, change: Change, options: ShapeEditOptions = {}): ChangeSet | null | undefined {
  const cell = cellOfChange(state, change.from, change.to);
  if (cell === null) return undefined;
  // 便宜的前置判据（评审 r1 P2-2）：被编辑行两侧都有管道时，一格之内的改动不会错列也不会让整表降级（管道符只能被
  // 未转义的 `|` 改动，而键入 / 粘贴都已转义、删除不会造出管道符），不付试算 + 重解析的代价。
  const pipes = rowPipes(state, cell.table.rows[cell.row]);
  if (pipes.leading && pipes.trailing) return undefined;
  const text = state.doc.sliceString(cell.slot.from, change.from) + change.insert + state.doc.sliceString(change.to, cell.slot.to);
  const write: TableWrite = { table: cell.table, rows: new Map([[cell.row, new Map([[cell.col, text.trim()]])]]) };
  return planWithBase(state, [write], [change], options);
}

/** cell 内粘贴多于一格的块：以光标所在格为左上角逐格整格覆盖；超出表格现有的行或列时整次拒绝（裁决点 5）。 */
export function planCellBlockPaste(state: EditorState, pos: number, block: string[][]): ShapeEditPlan | null {
  const at = tableCellAt(state, pos);
  if (at === null || at.row < 0) return null;
  const table = at.table;
  const bRows = block.length;
  const bCols = Math.max(...block.map((r) => r.length));
  const rows = table.rows.length - at.row;
  const cols = table.columns - at.col;
  if (bRows > rows || bCols > cols) return { ok: false, reason: "oversize", block: { rows: bRows, cols: bCols }, target: { rows, cols } };
  const rect: SelectionShape = {
    kind: "rect", table, rowTop: at.row, rowBottom: at.row + bRows - 1, colLeft: at.col, colRight: at.col + bCols - 1,
    anchorCell: { row: at.row, col: at.col }, headCell: { row: at.row + bRows - 1, col: at.col + bCols - 1 },
  };
  return planShapeEdit(state, rect, { kind: "block", block });
}

function escapingBackslashBefore(state: EditorState, pos: number): boolean {
  let run = 0;
  for (let i = pos - 1; i >= 0 && state.doc.sliceString(i, i + 1) === "\\"; i -= 1) run += 1;
  return run % 2 === 1;
}

/** cell 里的 `\|` 渲染成一个可见的 `|`（反斜杠与管道符被同一个 replace 装饰换成一个字形，见 src/preview/livePreview.ts），是一个 caret 步长。
 *  删除区间的边界切开了这个序列时（评审 r1 P2-2，编排方裁定 B）按看到的意图扩成整个 `\|`：折叠光标在它后面 Backspace / 前面 Delete
 *  删的是这一个可见字符，MUST NOT 只删掉反斜杠（管道符失去转义、cell 被切开）或只删掉管道符（留下孤立的反斜杠）。
 *  不在 grid cell 里、或边界没有切开 `\|` 时原样返回。 */
export function expandEscapedPipe(state: EditorState, from: number, to: number): { from: number; to: number } {
  let f = from;
  let t = to;
  if (state.doc.sliceString(f, f + 1) === "|" && escapingBackslashBefore(state, f)) f -= 1;
  if (state.doc.sliceString(t - 1, t) === "\\" && state.doc.sliceString(t, t + 1) === "|" && escapingBackslashBefore(state, t)) t += 1;
  if ((f === from && t === to) || cellOfChange(state, f, t) === null) return { from, to };
  return { from: f, to: t };
}

/** 一格之内未转义判定下的 `\|` 序列起点（渲染层用：每个起点对应一个两字符的 replace）。 */
export function escapedPipesIn(text: string): number[] {
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "|" && run % 2 === 1) out.push(i - 1);
    run = ch === "\\" ? run + 1 : 0;
  }
  return out;
}

/** pos 恰在 grid cell 里一个 `\|` 的反斜杠与管道符之间时返回这个序列（水平移动用：一个 caret 步长，中间不停靠）。 */
export function escapedPipeSpanAt(state: EditorState, pos: number): { from: number; to: number } | null {
  if (state.doc.sliceString(pos - 1, pos) !== "\\" || state.doc.sliceString(pos, pos + 1) !== "|" || !escapingBackslashBefore(state, pos)) return null;
  return cellOfChange(state, pos - 1, pos + 1) === null ? null : { from: pos - 1, to: pos + 1 };
}
