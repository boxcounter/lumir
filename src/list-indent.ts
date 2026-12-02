// src/list-indent.ts — 列表 TAB / SHIFT+TAB 的纯判定（只读 EditorState）。
//
// 为什么单独成模块：这套判定只读文档与解析树（不碰 view、不碰坐标测量、不碰渲染层），
// 因此能在 tests/unit 那一层用**真 EditorState + 真 markdown 解析器**直接驱动
//（tests/unit/list-indent.test.ts）。留在 editor.ts 里就没这个可能——那个模块的 import 图里
// 有构造函数参数属性（src/preview/livePreview.ts、src/preview/math.ts），而单测层跑的是
// Node 的类型剥离（strip-only）模式，直接抛 ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX（与
// src/cell-geometry.ts 的存在理由同源，见其文件头）。
//
// 纪律（与 cell-geometry.ts 同）：本文件不得出现 strip-only 不支持的语法（enum、
// 构造函数参数属性等），且只 import @codemirror 的 state / language 与 @lezer 类型推导。
import { EditorState } from "@codemirror/state";
import type { Line } from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";

// ---------------------------------------------------------------------------
// 行模型（change rework-list-tab-line-model-nov27）
// ---------------------------------------------------------------------------
//
// **操作对象是行，不是列表项 / 子树**（Alex 2026-11-27 裁决）。`listIndentChange` 是纯函数：
// 只读 EditorState（文档 + 语法树 + 选区），产出一组 CM changes（`null` = 无操作）。runner
//（readOnly 提前返回 + 单次 dispatch，选区交由 CM 的 change mapping、不显式重设）留在
// `src/editor.ts` 的 commands 记录里——那一半要真的 EditorView。
//
// 机械约定（口径全文与裁决点见 `openspec/changes/rework-list-tab-line-model-nov27` 的 design）：
//
// - **行集** = 选区（全部 range）触及的行。空选区取 head 行；非空选区取与选区相交的行，其中
//   起始位置恰等于选区终点的行（尾落行首）不计——与 CM `changeBySelectedLine` 的选择口径一致。
//   多 range 取并集、按文档序去重。命令 MUST NOT 以 `main.head` 所在项代替选区。
// - **逐行归属**：行首结构性前缀（连续的 `>` / 空格 / tab）之后 `resolveInner` 向上归最近的
//   `ListItem`；先命中 `FencedCode` / `CodeBlock` / `Table` / `HTMLBlock` 的行不写；不属于任何
//   列表项的行（段落 / 标题 / 引用正文）不写。纯空白行不写（不留下行尾空白）。
// - **步长**：项首行的父项（最近的祖先列表项）marker 行**不在行集内**时用结构目标——TAB 的
//   目标列 = 上一同级项的内容列（marker 位 + marker 宽 + 其后空格），SHIFT+TAB 的目标列 =
//   最近祖先列表项的 marker 列（无祖先项即 0）；续行用所属项的内容列宽（marker 宽 + 其后空
//   格）。列都是**绝对列**：同一列表各项的引用前缀宽度相同，绝对列比较与解析器的判定同义
//   （实测：`1. a` + `\n   2. b` 嵌套、`\n  2. b` 不嵌套；父项 marker 更宽时按内容列取值，
//   `9.` / `10.` 之下要 4 空格才嵌套）。
// - **父项联动**（change fix-parent-child-list-indent-nov30）：项首行的父项 marker 行也在行集内
//   时，目标列 = 父项 marker 列 + 父项本次**实际位移** + 父项内容列宽（= 父项移动后的内容列）。
//   位移按文档序记录：TAB 取插入的空格数、SHIFT+TAB 取实际删除的空格数（负）、该行没写记 0。
//   父项位移 **0**（顶层项凸排 / 父项自身也是父项未选中的家族首项）时目标列 = 子项当前所在的
//   列 ⇒ 子项及后代**整条不动**，不论子项本来就多缩进了几格（MUST NOT 把它单独往父项内容列收敛）。
//   这是「没有上一同级项 MUST NOT 写」的**有界例外**（仅父项 marker 行在行集内时成立），不是
//   「全选区统一步长」——不许拿 head 的步长去套别的行。
// - **删除**：`min(结构步长, 本行可删空白)`；不越过 `>` 之后的分隔空白（`> - a` 已是该层顶
//   层），不碰 marker / 正文。行首 tab 读得动（一个 tab 记一个删除单位），写入侧只产空格。
// - **首项 TAB 无操作**：**父项 marker 行不在行集内**时，没有上一同级项的首项 / 首子项没有可
//   跟随的位移，写入只会留下渲染态看不见的空白 diff（M239 的 S1b 理由在行模型下仍成立）。首项
//   的续行照常按内容列宽处理；首项 SHIFT+TAB 照常按祖先层凸排。
// - **不改写编号**（切断 M239 的 D2c）：行模型下重排会改动未选中的兄弟项；只排选中行又会制造
//   重复 / 跳号。有序列表的显示编号由 `src/preview/lists.ts` 按 CommonMark 计算：各组以自身
//   首项源码数字起算、组内递增；源码编号一律不改写（显示编号只是渲染结果）。

type ListSyntaxNode = ReturnType<typeof syntaxTree>["topNode"];

/** 缩进方向（`TAB` = indent，`SHIFT+TAB` = outdent）。 */
export type ListIndentDirection = "indent" | "outdent";

/** 一次按键的编辑面：只含行首空白区间（设计口径见上）。 */
export interface ListIndentEdit {
  changes: { from: number; to: number; insert: string }[];
}

/** 一次按键里每个**项首行**被处理 `ListItem` 的实际位移（键 = 旧树里的 `ListItem.from`）：
 *  TAB 记插入的空格数（正）、SHIFT+TAB 记实际删除的空格数（负）、该行没写记 0。只收行集内
 *  的项首行——父项 marker 行不在行集内时查不到，联动不生效。 */
type LineShifts = Map<number, number>;

/** 落在这些节点内的行一律不写（代码块 / 表格 / HTML 块），即便它们嵌在某个列表项里。 */
const LIST_INDENT_CODE_BLOCK_NODES = new Set(["FencedCode", "CodeBlock", "Table", "HTMLBlock"]);

/** 行首结构性前缀（连续 `>` / 空格 / tab）的结束位置＝该行的 marker / 内容起始位。 */
function linePrefixEnd(text: string): number {
  let i = 0;
  while (i < text.length && (text[i] === ">" || text[i] === " " || text[i] === "\t")) i++;
  return i;
}

/** 一行里可被缩进 / 凸排改写的空白区间（行内偏移，`[from, to)` 的空格 / tab 串）。
 *  `to` = 行首结构性前缀结束位；`from` 不越过 `>` 之后的强制分隔空白（tab 与空格同为
 *  一个删除单位——宽容读取、严格写入）。 */
function lineEditablePrefix(text: string): { from: number; to: number } {
  const to = linePrefixEnd(text);
  const lastQuote = text.lastIndexOf(">", to - 1);
  return { from: lastQuote < 0 ? 0 : Math.min(to, lastQuote + 2), to };
}

/** 选区（全部 range）触及的行：空 range 取 head 行，非空 range 取与它相交的行
 *（起始位置恰等于终点的行不计），多 range 并集去重、按文档序。 */
function touchedLines(state: EditorState): Line[] {
  const doc = state.doc;
  const seen = new Set<number>();
  const lines: Line[] = [];
  const add = (line: Line): void => {
    if (seen.has(line.from)) return;
    seen.add(line.from);
    lines.push(line);
  };
  for (const range of state.selection.ranges) {
    if (range.empty) {
      add(doc.lineAt(range.head));
      continue;
    }
    let line = doc.lineAt(range.from);
    add(line);
    while (line.number < doc.lines) {
      const next = doc.line(line.number + 1);
      if (range.to <= next.from) break; // 尾落行首 / 选区终点不在下一行内
      line = next;
      add(line);
    }
  }
  lines.sort((a, b) => a.from - b.from);
  return lines;
}

/** 一行归属的最近 `ListItem`；不在列表项内（段落 / 标题 / 引用正文）或先命中代码块 / 表格
 *  / HTML 块时返回 null。 */
function listItemForLine(state: EditorState, tree: ReturnType<typeof syntaxTree>, line: Line): ListSyntaxNode | null {
  const anchor = Math.min(line.from + linePrefixEnd(line.text), line.to);
  let node: ListSyntaxNode | null = tree.resolveInner(anchor, anchor === line.to ? -1 : 1);
  while (node && node.name !== "Document") {
    if (node.name === "ListItem") {
      const list = node.parent;
      return list && (list.name === "BulletList" || list.name === "OrderedList") ? node : null;
    }
    if (LIST_INDENT_CODE_BLOCK_NODES.has(node.name)) return null;
    node = node.parent;
  }
  return null;
}

/** 项的上一同级项（同组里的前一项）；没有（本项是该组第一项）返回 null。 */
function previousSiblingItem(item: ListSyntaxNode): ListSyntaxNode | null {
  for (let node = item.prevSibling; node; node = node.prevSibling) {
    if (node.name === "ListItem") return node;
  }
  return null;
}

/** 最近的祖先列表项（本项嵌在它里面）；没有（本项在顶层）返回 null。 */
function ancestorListItem(item: ListSyntaxNode): ListSyntaxNode | null {
  for (let node = item.parent?.parent ?? null; node; node = node.parent) {
    if (node.name === "ListItem") return node;
  }
  return null;
}

/** 项 marker 的**列**（行内偏移：`ListMark.from` 减本行行首）。 */
function itemMarkerColumn(state: EditorState, item: ListSyntaxNode): number | null {
  const mark = item.getChild("ListMark");
  return mark ? mark.from - state.doc.lineAt(mark.from).from : null;
}

/** 项 marker 之后第一个内容字符的列（marker 宽 + 其后空格，行内偏移）。 */
function itemContentColumn(state: EditorState, item: ListSyntaxNode): number | null {
  const mark = item.getChild("ListMark");
  if (!mark) return null;
  const line = state.doc.lineAt(mark.from);
  let column = mark.to - line.from;
  while (column < line.text.length && line.text[column] === " ") column++;
  return column;
}

/** 一行的步长：项首行先查父项联动（父项 marker 行在位移表里时按父项移动后的内容列），否则用
 *  结构目标（上一同级项内容列 / 祖先项 marker 列）；续行用所属项的内容列宽。返回 null = 该行
 *  没有可写的缩进 / 凸排目标。 */
function lineDelta(
  state: EditorState,
  item: ListSyntaxNode,
  first: boolean,
  dir: ListIndentDirection,
  shifts: LineShifts,
): number | null {
  const own = itemMarkerColumn(state, item);
  if (own === null) return null;
  if (first) {
    const parent = ancestorListItem(item);
    const parentShift = parent ? shifts.get(parent.from) : undefined;
    if (parent && parentShift !== undefined) {
      // 父项本次没有实际位移 ⇒ 子项目标列 = 当前列，一律不写（含本就行内多缩进的子项——
      // MUST NOT 把它单独往父项内容列收敛）。返回 0 让 0 进位移表，后代同样整条不动。
      if (parentShift === 0) return 0;
      const marker = itemMarkerColumn(state, parent);
      const content = itemContentColumn(state, parent);
      if (marker === null || content === null) return null;
      // 父项移动后的内容列 = marker 列 + 实际位移 + 内容列宽（marker 宽 + 其后空格）。
      const target = marker + parentShift + (content - marker);
      return dir === "indent" ? target - own : own - target;
    }
    if (dir === "indent") {
      const prev = previousSiblingItem(item);
      if (!prev) return null; // 首项：没有可嵌套的父项
      const target = itemContentColumn(state, prev);
      return target === null ? null : target - own;
    }
    const ancestor = ancestorListItem(item);
    const target = ancestor ? itemMarkerColumn(state, ancestor) ?? 0 : 0;
    return own - target;
  }
  const content = itemContentColumn(state, item);
  return content === null ? null : content - own;
}

/** 单行的编辑：TAB 在行首结构前缀之后插空格；SHIFT+TAB 删该前缀末尾不超过步长的空白。
 *  项首行顺手把**实际位移**记进 `shifts`（TAB 正、SHIFT+TAB 负、没写记 0），供后面的子项
 *  按文档序读取——行集按文档序处理，父项 marker 行一定先于它的子项出现。 */
function lineEdit(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  line: Line,
  dir: ListIndentDirection,
  shifts: LineShifts,
): { from: number; to: number; insert: string } | null {
  if (/^\s*$/.test(line.text)) return null; // 纯空白行不写
  const item = listItemForLine(state, tree, line);
  if (!item) return null;
  const mark = item.getChild("ListMark");
  if (!mark) return null;
  const first = state.doc.lineAt(mark.from).from === line.from;
  const delta = lineDelta(state, item, first, dir, shifts);
  if (delta === null || delta <= 0) {
    if (first) shifts.set(item.from, 0);
    return null;
  }

  if (dir === "indent") {
    const at = line.from + linePrefixEnd(line.text);
    if (first) shifts.set(item.from, delta);
    return { from: at, to: at, insert: " ".repeat(delta) };
  }

  const editable = lineEditablePrefix(line.text);
  const available = editable.to - editable.from;
  if (available <= 0) {
    if (first) shifts.set(item.from, 0);
    return null;
  }
  const written = Math.min(delta, available);
  if (first) shifts.set(item.from, -written);
  const from = editable.to - written;
  return { from: line.from + from, to: line.from + editable.to, insert: "" };
}

/** 列表行缩进（TAB / SHIFT+TAB）的纯判定：返回一次 dispatch 的 changes，无操作时 null。 */
export function listIndentChange(state: EditorState, dir: ListIndentDirection): ListIndentEdit | null {
  const lines = touchedLines(state);
  if (lines.length === 0) return null;
  // 解析前沿推到最后一条触及行之后 4096 字符：归属判定只需要行首，但一次按键可能跨多行，
  // 按最远一行推进可避免逐行重推。超时口径同 src/cell-geometry.ts（25ms）。
  const last = lines[lines.length - 1];
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, last.to + 4096), 25) ?? syntaxTree(state);
  // `touchedLines` 已按文档序排好：父项 marker 行先于子项处理，位移表因此总在子项判定前就绪。
  const shifts: LineShifts = new Map();
  const edits: { from: number; to: number; insert: string }[] = [];
  for (const line of lines) {
    const edit = lineEdit(state, tree, line, dir, shifts);
    if (edit) edits.push(edit);
  }
  if (edits.length === 0) return null;
  edits.sort((a, b) => a.from - b.from || a.to - b.to);
  return { changes: edits };
}
