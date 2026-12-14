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
// 构造函数参数属性等），且只 import @codemirror 的 state / language、@lezer 类型推导与
// 本仓的纯函数列换算（src/indent-columns.ts）。
import { ChangeSet, EditorState } from "@codemirror/state";
import type { Line, Text } from "@codemirror/state";
import { ensureSyntaxTree, language, syntaxTree } from "@codemirror/language";
import { columnAt, columnSpan, indentRegion, lineQuoteDepth, quotePrefixEnd, whitespaceToColumn } from "./indent-columns";
import { listItemAt } from "./preview/block-nodes";
import { commonMarkItemContentColumn } from "./preview/containers";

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
//   目标列 = 上一同级项的 CommonMark 内容列（containers.ts `commonMarkItemContentColumn`，tab 按制表位
//   展开、marker 后空白超过 4 列时取 marker 后一列；change fix-list-tab-offset-dec14），SHIFT+TAB 的目标列 =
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
// - **同级联动**（change fix-tab-sibling-follow-dec14）：TAB 时上一同级项的 marker 行在行集内且本次实际右移
//   （位移 > 0），本项目标列 = 上一同级项移动后的 marker 列（两者仍同级）；位移 0 时按上一同级项的内容列。
// - **删除**：`min(结构步长, 本行可删空白)`；不越过 `>` 之后的分隔空白（`> - a` 已是该层顶
//   层），不碰 marker / 正文。删除量按视觉列计：末尾空格够删时只删空格，否则把可删空白重写为到目标列的
//   空格（行首 tab 读得动，写入侧只产空格；change fix-list-tab-offset-dec14 r1 前按字节截，含 tab 时跳级）。
// - **续行跟随**：续行所属项的 marker 行本次有实际位移时，续行按同一位移移动；否则按内容列宽。
// - **首项 TAB 无操作**：**父项 marker 行不在行集内**时，没有上一同级项的首项 / 首子项没有可
//   跟随的位移，写入只会留下渲染态看不见的空白 diff（M239 的 S1b 理由在行模型下仍成立）。首项
//   的续行照常按内容列宽处理；首项 SHIFT+TAB 照常按祖先层凸排。
// - **有序编号重排**（change renumber-list-on-indent-dec03，推翻 2026-11-27 的切断）：TAB /
//   SHIFT+TAB 改变项首行的组归属后，按**最终结构**重排受影响的 OrderedList 组。新建缩进子列表
//   首项 = 1；其余受影响组保留对应旧组的 start（顶层 start>1、既有子组非 1 起均保留），组内按
//   新归属连续递增。行模型不搬子树，缩进父项时未选中的子项会被解析器重挂到新组——它们属于
//   受影响组，一并重排（否则出现 1 / 3 / 4 跳号）。未受影响组与其它文本逐字节不动。
//   编号 changes 与空白 changes 合成**一个 ChangeSet**（一次 dispatch / 一次 undo）；marker
//   宽度变化（`9.` → `10.`）时后代缩进按 docs/specs/lists.md L9 在同一事务内同步。

type ListSyntaxNode = ReturnType<typeof syntaxTree>["topNode"];

/** 缩进方向（`TAB` = indent，`SHIFT+TAB` = outdent）。 */
export type ListIndentDirection = "indent" | "outdent";

/** 一次按键的编辑面：行首空白、受影响有序项的 marker 数字段、后代缩进补偿（设计口径见上）。 */
export interface ListIndentEdit {
  changes: ChangeSet;
}

/** 一次按键里每个**项首行**被处理 `ListItem` 的实际位移（键 = 旧树里的 `ListItem.from`）：
 *  TAB 记插入的空格数（正）、SHIFT+TAB 记实际删除的空格数（负）、该行没写记 0。只收行集内
 *  的项首行——父项 marker 行不在行集内时查不到，联动不生效。 */
type LineShifts = Map<number, number>;

/** 一次按键里真正被移动的项首行；`follow` 表示按父项位移跟随（组归属不变）。 */
interface LineMove {
  line: number;
  kind: "indent" | "outdent" | "follow";
  item: ListSyntaxNode;
  delta: number;
}

/** 行首结构性前缀（连续 `>` / 空格 / tab）的结束位置＝该行的 marker / 内容起始位（indent-columns.ts 的
 *  `quotePrefixEnd`；代码块 / 表格 / HTML 块里的行不写，判定在 ./preview/block-nodes.ts 的 `listItemAt`）。 */
const linePrefixEnd = quotePrefixEnd;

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
  return listItemAt(tree, anchor, anchor === line.to ? -1 : 1);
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

/** 项 marker 的**列**（绝对视觉列，tab 按制表位展开；change fix-list-tab-offset-dec14 前是行内字节偏移，
 *  marker 前有 tab 时与解析器的列口径不一致）。 */
function itemMarkerColumn(state: EditorState, item: ListSyntaxNode): number | null {
  const mark = item.getChild("ListMark");
  if (!mark) return null;
  const line = state.doc.lineAt(mark.from);
  return columnAt(line.text, mark.from - line.from);
}

/** 项的内容列（绝对视觉列）＝ TAB 写入侧的目标列。直接取 containers.ts 的 `commonMarkItemContentColumn`
 *（change fix-list-tab-offset-dec14）：此前只数 marker 后的空格、不封顶，`-      a` 下的项被推到 7 列成了缩进代码块，
 *  `-\ta` 下的项只推 1 列仍同级。不变量：TAB 后的项 SHALL 成为上一项的子项，写入不越过内容列 + 3。 */
function itemMarkerContentOffset(state: EditorState, item: ListSyntaxNode): number | null {
  if (!item.getChild("ListMark")) return null;
  return commonMarkItemContentColumn(state.doc, item);
}

/** 列表节点的直接 `ListItem` 子节点（组内成员，按文档序）。 */
function listItemsOf(list: ListSyntaxNode): ListSyntaxNode[] {
  const items: ListSyntaxNode[] = [];
  for (let child = list.firstChild; child; child = child.nextSibling) {
    if (child.name === "ListItem") items.push(child);
  }
  return items;
}

/** 缩进后本项会并入的既有子列表（M239 D2c 的并入判定）；不并入时 null（另起一个新列表）。 */
function joinedSublist(
  state: EditorState,
  prev: ListSyntaxNode,
  type: string,
  targetColumn: number,
): ListSyntaxNode | null {
  const last = prev.lastChild;
  if (!last || last.name !== type) return null;
  const first = listItemsOf(last)[0];
  return first && itemMarkerColumn(state, first) === targetColumn ? last : null;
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
      const content = itemMarkerContentOffset(state, parent);
      if (marker === null || content === null) return null;
      // 父项移动后的内容列 = marker 列 + 实际位移 + 内容列宽（marker 宽 + 其后空格）。
      const target = marker + parentShift + (content - marker);
      return dir === "indent" ? target - own : own - target;
    }
    if (dir === "indent") {
      const prev = previousSiblingItem(item);
      if (!prev) return null; // 首项：没有可嵌套的父项
      // 同级联动（change fix-tab-sibling-follow-dec14）：上一同级项本次已实际右移时，本项落到它**移动后的
      // marker 列**，两者仍是同级。按它移动前的内容列走时，「内容列 = 新 marker 列」只在 marker 后空白恰等于
      // 上一层内容列宽时成立：marker 后是 tab（移动后内容列不变）时本项会多缩一层、成为它的子项，SHIFT+TAB 也回不去；
      // 空白更宽（`-   a`）时层级不变，只是本项 marker 与它不对齐。上一同级项位移为 0（首项无嵌套目标）时仍按它的内容列嵌套。
      const prevShift = shifts.get(prev.from);
      if (prevShift !== undefined && prevShift > 0) {
        const prevMarker = itemMarkerColumn(state, prev);
        return prevMarker === null ? null : prevMarker + prevShift - own;
      }
      const target = itemMarkerContentOffset(state, prev);
      return target === null ? null : target - own;
    }
    const ancestor = ancestorListItem(item);
    const target = ancestor ? itemMarkerColumn(state, ancestor) ?? 0 : 0;
    return own - target;
  }
  // 续行：所属项的 marker 行本次已实际移动时，续行跟随同一列位移（评审 fix-list-tab-offset-dec14 r1）。
  // marker 后是 tab 时，marker 移动会改变 tab 的展开宽度，「内容列宽」在移动前后不相等；按内容列宽走
  // 会让 TAB → SHIFT+TAB 回不到原样。marker 行不在行集内或本次没动时，仍按内容列宽。
  const own_shift = shifts.get(item.from);
  if (own_shift !== undefined && own_shift !== 0) {
    return dir === "indent" ? own_shift : -own_shift;
  }
  const content = itemMarkerContentOffset(state, item);
  return content === null ? null : content - own;
}

/** 单行的编辑：TAB 在行首结构前缀之后插空格；SHIFT+TAB 删该前缀末尾不超过步长的空白。
 *  项首行顺手把**实际位移**记进 `shifts`（TAB 正、SHIFT+TAB 负、没写记 0），供后面的子项
 *  按文档序读取——行集按文档序处理，父项 marker 行一定先于它的子项出现。真正写出了编辑的
 *  项首行同时记进 `moves`，供编号重排按最终结构判定受影响组。 */
function lineEdit(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  line: Line,
  dir: ListIndentDirection,
  shifts: LineShifts,
  moves: LineMove[],
): { from: number; to: number; insert: string } | null {
  if (/^\s*$/.test(line.text)) return null; // 纯空白行不写
  const item = listItemForLine(state, tree, line);
  if (!item) return null;
  const mark = item.getChild("ListMark");
  if (!mark) return null;
  const first = state.doc.lineAt(mark.from).from === line.from;
  const parent = first ? ancestorListItem(item) : null;
  const follow = parent !== null && shifts.has(parent.from);
  const delta = lineDelta(state, item, first, dir, shifts);
  if (delta === null || delta <= 0) {
    if (first) shifts.set(item.from, 0);
    return null;
  }

  if (dir === "indent") {
    const at = line.from + linePrefixEnd(line.text);
    if (first) {
      shifts.set(item.from, delta);
      moves.push({ line: line.number, kind: follow ? "follow" : "indent", item, delta });
    }
    return { from: at, to: at, insert: " ".repeat(delta) };
  }

  const editable = lineEditablePrefix(line.text);
  // 删除量是**视觉列**（lineDelta 的口径），可删前缀里可能有 tab：按列重写到目标列，不按字节截
  //（评审 fix-list-tab-offset-dec14 r1 P2-1：` \t- c` 删 2 字节 = 删 4 列，跳两级）。末尾空格够删时只删空格；
  // 否则整段可删前缀重写为空格（写入侧不产 tab），与 mergeIndentShift 的「重写到目标列」同法。
  const startColumn = columnAt(line.text, editable.from);
  const endColumn = columnAt(line.text, editable.to);
  const targetColumn = Math.max(startColumn, endColumn - delta);
  const written = endColumn - targetColumn;
  if (written <= 0) {
    if (first) shifts.set(item.from, 0);
    return null;
  }
  if (first) {
    shifts.set(item.from, -written);
    moves.push({ line: line.number, kind: follow ? "follow" : "outdent", item, delta: written });
  }
  const segment = line.text.slice(editable.from, editable.to);
  const trailingSpaces = / *$/.exec(segment)?.[0].length ?? 0;
  if (trailingSpaces >= written) {
    return { from: line.from + editable.to - written, to: line.from + editable.to, insert: "" };
  }
  return { from: line.from + editable.from, to: line.from + editable.to, insert: " ".repeat(targetColumn - startColumn) };
}

// ---------------------------------------------------------------------------
// 有序编号重排（change renumber-list-on-indent-dec03）
// ---------------------------------------------------------------------------
//
// 判定全部按**移动后的最终结构**：先把行首空白 changes 应用到文档得到中间文档，再用同一份
// markdown 语言 parser 解析受影响项所在的顶层块。只解析这些块（不是整篇），超长文档仍按
// 25ms 预算推进旧树；新结构本身总是覆盖完整块。
//
// 受影响组 = 最终组的成员集合与「对应旧组」不同，或该组是本次 indent 新建的子列表。对应旧组
// **按最终组首项在旧结构中的组**确定（首项不可得时才退回成员多数）。只重排 OrderedList；组内
// 有未移动旧成员时 start 取对应旧组首项的源码数字，整组都是本次移动项的凸排新建组取首项原编号，
// 新建缩进子列表取 1。未受影响组与其它文本逐字节不动。

interface GroupMember {
  line: number;
  markerFrom: number;
  markerTo: number;
  digits: string | null;
  itemTo: number;
}

interface ListGroupSnapshot {
  type: string;
  key: string;
  startLine: number;
  blockStartLine: number;
  blockEndLine: number;
  startDigits: string | null;
  memberLines: number[];
  memberSet: Set<number>;
  memberByLine: Map<number, GroupMember>;
}

/** 收集 `tree` 里的全部列表组快照。`mapPos` 把树内位置映射为 `doc` 的绝对位置（整篇解析 =
 *  恒等；切片解析 = 加切片起点）。 */
function collectListGroups(
  tree: ReturnType<typeof syntaxTree>,
  doc: Text,
  mapPos: (pos: number) => number,
): ListGroupSnapshot[] {
  const groups: ListGroupSnapshot[] = [];
  const clamp = (pos: number): number => Math.min(Math.max(pos, 0), doc.length);
  tree.iterate({
    enter: (ref) => {
      if (ref.name !== "OrderedList" && ref.name !== "BulletList") return;
      const node = ref.node;
      const memberLines: number[] = [];
      const memberByLine = new Map<number, GroupMember>();
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (child.name !== "ListItem") continue;
        const mark = child.getChild("ListMark");
        if (!mark) continue;
        const markerFrom = clamp(mapPos(mark.from));
        const markerTo = clamp(mapPos(mark.to));
        const line = doc.lineAt(markerFrom);
        const text = doc.sliceString(markerFrom, markerTo);
        // single-predicate-allow: 对语法树已认定的 ListMark 文本取编号数字
        const digits = /^(\d{1,9})[.)]$/.exec(text)?.[1] ?? null;
        memberLines.push(line.number);
        memberByLine.set(line.number, {
          line: line.number,
          markerFrom,
          markerTo,
          digits,
          itemTo: clamp(mapPos(child.to)),
        });
      }
      if (memberLines.length === 0) return;
      let top: ListSyntaxNode = node;
      while (top.parent && top.parent.name !== "Document") top = top.parent;
      const blockFrom = clamp(mapPos(top.from));
      const blockTo = clamp(mapPos(top.to));
      const blockStartLine = doc.lineAt(blockFrom).number;
      const blockEndLine = doc.lineAt(Math.max(blockFrom, blockTo - 1)).number;
      const first = memberByLine.get(memberLines[0]);
      groups.push({
        type: ref.name,
        key: `${ref.name}:${doc.lineAt(clamp(mapPos(node.from))).number}`,
        startLine: doc.lineAt(clamp(mapPos(node.from))).number,
        blockStartLine,
        blockEndLine,
        startDigits: first?.digits ?? null,
        memberLines,
        memberSet: new Set(memberLines),
        memberByLine,
      });
    },
  });
  return groups;
}

/** 行首 marker 数字段的兜底定位（旧树没覆盖到该行时用）：引用前缀 + 缩进之后、`\d{1,9}` + `.` / `)`。 */
function markerDigitsInLine(text: string): { offset: number; digits: string } | null {
  const offset = quotePrefixEnd(text);
  // single-predicate-allow: 旧树未覆盖该行时的编号兜底定位（前缀扫描已走 quotePrefixEnd）
  const hit = /^(\d{1,9})[.)]/.exec(text.slice(offset));
  return hit ? { offset, digits: hit[1] } : null;
}

/** 一行真正处于几层 Blockquote 里：按语法树从行首结构前缀之后向上数 `Blockquote` 祖先。
 *  围栏 / 缩进代码块里的 `>` 是 CodeText（代码正文），不是引用前缀——按文本数 `>` 会把补偿
 *  写到代码正文里（reviewer P1-3）。树没覆盖该行时退回文本判定。 */
function treeQuoteDepth(tree: ReturnType<typeof syntaxTree>, line: Line): number {
  const anchor = Math.min(line.from + linePrefixEnd(line.text), line.to);
  let node: ListSyntaxNode | null = tree.resolveInner(anchor, anchor === line.to ? -1 : 1);
  let depth = 0;
  while (node && node.name !== "Document") {
    if (node.name === "Blockquote") depth += 1;
    node = node.parent;
  }
  return depth;
}

/** 把一次「后代缩进平移」合并到该行已有的行首空白编辑上；返回合并后的编辑（null = 不写）。
 *  `delta` 是列数（正 = 右移、负 = 左移）；tab 按 CommonMark 4 列制表位换算。`depth` 是该行
 *  真实的 Blockquote 层数（由语法树给出，代码正文里的 `>` 不算）。 */
function mergeIndentShift(
  line: Line,
  base: { from: number; to: number; insert: string } | null,
  delta: number,
  depth: number,
): { from: number; to: number; insert: string } | null {
  if (delta === 0) return base;
  const region = indentRegion(line.text, depth);
  if (!region) return base;
  const oldSegment = line.text.slice(region.start, region.end);
  let segment = oldSegment;
  if (base) {
    if (base.insert !== "" && base.from === line.from + region.end && base.to === base.from) {
      segment += base.insert;
    } else if (base.insert === "" && base.to === line.from + region.end) {
      segment = segment.slice(0, Math.max(0, segment.length - (base.to - base.from)));
    } else {
      return base; // 非行首空白编辑：不合并，保留原编辑
    }
  }
  if (delta > 0) {
    segment += " ".repeat(delta);
  } else {
    const remove = -delta;
    const trailingSpaces = / *$/.exec(segment)?.[0].length ?? 0;
    if (trailingSpaces >= remove) {
      segment = segment.slice(0, segment.length - remove);
    } else {
      const startColumn = columnAt(line.text, region.start);
      const endColumn = startColumn + columnSpan(segment, startColumn);
      segment = whitespaceToColumn(startColumn, Math.max(startColumn, endColumn + delta));
    }
  }
  if (segment === oldSegment) return base;
  return { from: line.from + region.start, to: line.from + region.end, insert: segment };
}

/** 装配一次按键的全部 changes：行首空白（含被后代平移替换的行）+ 编号数字段。
 *  同一行的缩进编辑与编号编辑相邻时合成一条 change，避免同一位置出现插入 + 替换。 */
function assembleChanges(
  state: EditorState,
  lineEdits: { from: number; to: number; insert: string }[],
  indentByLine: Map<number, { from: number; to: number; insert: string }>,
  numbers: { line: number; from: number; to: number; insert: string }[],
): ChangeSet {
  const byLine = new Map<number, { from: number; to: number; insert: string }>();
  for (const edit of lineEdits) byLine.set(state.doc.lineAt(edit.from).number, edit);
  for (const [lineNo, edit] of indentByLine) byLine.set(lineNo, edit);
  const numbersByLine = new Map<number, { from: number; to: number; insert: string }>();
  for (const { line, ...edit } of numbers) numbersByLine.set(line, edit);
  const out: { from: number; to: number; insert: string }[] = [];
  const lineNumbers = new Set<number>([...byLine.keys(), ...numbersByLine.keys()]);
  for (const lineNo of lineNumbers) {
    const indent = byLine.get(lineNo);
    const number = numbersByLine.get(lineNo);
    if (indent && number) {
      if (indent.to === number.from) {
        out.push({ from: indent.from, to: number.to, insert: indent.insert + number.insert });
      } else {
        out.push(indent, number);
      }
    } else if (indent) {
      out.push(indent);
    } else if (number) {
      out.push(number);
    }
  }
  out.sort((a, b) => a.from - b.from || a.to - b.to);
  return ChangeSet.of(out, state.doc.length);
}

/** 按最终结构重排受影响的有序组，返回其后代缩进平移与编号替换（都在**旧文档**坐标里）。 */
function renumberAfterMove(
  state: EditorState,
  tree: ReturnType<typeof syntaxTree>,
  midDoc: Text,
  structuralMoves: LineMove[],
  lineEdits: { from: number; to: number; insert: string }[],
  movedLines: Set<number>,
): {
  indentByLine: Map<number, { from: number; to: number; insert: string }>;
  numbers: { line: number; from: number; to: number; insert: string }[];
} {
  const empty = { indentByLine: new Map(), numbers: [] };
  // 初始树已覆盖整篇时不再推进解析（常见小文档零额外成本）；超长文档仍受 25ms 预算约束。
  const oldTree = tree.length >= state.doc.length ? tree : ensureSyntaxTree(state, state.doc.length, 25) ?? tree;
  const oldGroups = collectListGroups(oldTree, state.doc, (pos) => pos);
  const oldByKey = new Map(oldGroups.map((group) => [group.key, group]));
  const oldByLine = new Map<number, ListGroupSnapshot>();
  const oldMemberByLine = new Map<number, GroupMember>();
  for (const group of oldGroups) {
    for (const line of group.memberLines) {
      oldByLine.set(line, group);
      const member = group.memberByLine.get(line);
      if (member) oldMemberByLine.set(line, member);
    }
  }

  // indent 新建子列表的首行：上一同级项没有同型、同列的末位子列表。
  const newSublistFirst = new Set<number>();
  for (const move of structuralMoves) {
    if (move.kind !== "indent") continue;
    const parent = move.item.parent;
    if (!parent || (parent.name !== "BulletList" && parent.name !== "OrderedList")) continue;
    const prev = previousSiblingItem(move.item);
    if (!prev) continue;
    const own = itemMarkerColumn(state, move.item);
    if (own === null) continue;
    if (joinedSublist(state, prev, parent.name, own + move.delta) === null) newSublistFirst.add(move.line);
  }

  let sliceStartLine = Number.POSITIVE_INFINITY;
  let sliceEndLine = 0;
  for (const move of structuralMoves) {
    const group = oldByLine.get(move.line);
    if (!group) continue;
    sliceStartLine = Math.min(sliceStartLine, group.blockStartLine);
    sliceEndLine = Math.max(sliceEndLine, group.blockEndLine);
  }
  if (!Number.isFinite(sliceStartLine) || sliceEndLine < sliceStartLine) return empty;
  if (sliceStartLine < 1 || sliceEndLine > midDoc.lines) return empty;

  const lang = state.facet(language);
  if (!lang) return empty;
  const sliceFrom = midDoc.line(sliceStartLine).from;
  const sliceTo = midDoc.line(sliceEndLine).to;
  const sliceTree = lang.parser.parse(midDoc.sliceString(sliceFrom, sliceTo));
  const midGroups = collectListGroups(sliceTree, midDoc, (pos) => sliceFrom + pos);

  const numbers: { line: number; from: number; to: number; insert: string }[] = [];
  const widthShift = new Map<number, number>();

  for (const group of midGroups) {
    if (group.type !== "OrderedList") continue;
    const lines = group.memberLines;
    const firstLine = lines[0];
    // 对应旧组按**最终组首项**在旧结构里的组确定：缩进并入既有子列表时首项是既有项（保留其
    // start），凸排并回祖先组时首项是祖先（保留祖先组 start），首项离开时新首项承接旧组。
    // 成员多数在「移动项多于目标原成员」时会错取被移动项的原组（reviewer P1-1 反例 A/B）。
    const firstOld = oldByLine.get(firstLine);
    let oldGroup = firstOld;
    if (!oldGroup) {
      // 旧树没覆盖首行时的兜底（超长列表的解析预算边界）：退回成员多数。
      const counts = new Map<string, number>();
      for (const line of lines) {
        const key = oldByLine.get(line)?.key;
        if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      let bestKey: string | null = null;
      let bestCount = -1;
      for (const [key, count] of counts) {
        if (count > bestCount) {
          bestKey = key;
          bestCount = count;
        }
      }
      oldGroup = bestKey ? oldByKey.get(bestKey) : undefined;
    }
    const same =
      oldGroup !== undefined &&
      lines.length === oldGroup.memberLines.length &&
      lines.every((line) => oldGroup.memberSet.has(line));
    if (same) continue;

    // 全部成员都是本次移动项 ⇒ 该组没有旧成员可承接，是凸排新建的组：start 取首项移动前的
    // 源码数字（reviewer P1-1 跨类型反例：`2. y` 凸排后仍是 2，不回退到旧子组 start 1）。
    // 缩进新建的子列表由 newSublistFirst 单独判为 1（优先于本条）。
    const allMoved = lines.every((line) => movedLines.has(line));
    const ownDigits =
      oldMemberByLine.get(firstLine)?.digits ??
      markerDigitsInLine(state.doc.line(firstLine).text)?.digits ??
      null;
    const start = newSublistFirst.has(firstLine)
      ? 1
      : allMoved
        ? Number(ownDigits ?? group.startDigits ?? "1")
        : firstOld?.startDigits
          ? Number(firstOld.startDigits)
          : Number(group.startDigits ?? "1");
    lines.forEach((line, index) => {
      const oldMember = oldMemberByLine.get(line);
      const digits = oldMember?.digits ?? markerDigitsInLine(state.doc.line(line).text)?.digits;
      if (!digits) return;
      const target = String(start + index);
      if (digits === target) return;
      const from = oldMember?.markerFrom ?? state.doc.line(line).from + (markerDigitsInLine(state.doc.line(line).text)?.offset ?? 0);
      numbers.push({ line, from, to: from + digits.length, insert: target });
      const delta = target.length - digits.length;
      if (delta === 0 || !oldMember) return;
      const markerLine = state.doc.line(line);
      const endPos = Math.min(oldMember.itemTo, state.doc.length);
      if (endPos <= markerLine.to) return;
      const endLine = state.doc.lineAt(endPos - 1).number;
      for (let number = line + 1; number <= endLine; number += 1) {
        const child = state.doc.line(number);
        if (child.from >= endPos) break;
        if (/^\s*$/.test(child.text)) continue;
        // L9：所有后代非空白行都随 marker 宽度平移，不受是否选中限制（reviewer P1-2）。
        widthShift.set(number, (widthShift.get(number) ?? 0) + delta);
      }
    });
  }

  if (numbers.length === 0 && widthShift.size === 0) return empty;
  const baseByLine = new Map<number, { from: number; to: number; insert: string }>();
  for (const edit of lineEdits) baseByLine.set(state.doc.lineAt(edit.from).number, edit);
  const indentByLine = new Map<number, { from: number; to: number; insert: string }>();
  for (const [lineNo, delta] of widthShift) {
    if (delta === 0) continue;
    const line = state.doc.line(lineNo);
    const depth = line.to <= oldTree.length ? treeQuoteDepth(oldTree, line) : lineQuoteDepth(line.text);
    const merged = mergeIndentShift(line, baseByLine.get(lineNo) ?? null, delta, depth);
    if (merged) indentByLine.set(lineNo, merged);
  }
  return { indentByLine, numbers };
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
  const moves: LineMove[] = [];
  for (const line of lines) {
    const edit = lineEdit(state, tree, line, dir, shifts, moves);
    if (edit) edits.push(edit);
  }
  if (edits.length === 0) return null;
  edits.sort((a, b) => a.from - b.from || a.to - b.to);

  const structural = moves.filter((move) => move.kind !== "follow");
  if (structural.length === 0) return { changes: preserveColumns(state, ChangeSet.of(edits, state.doc.length)) };

  // 行首空白先落到中间文档；重排只解析受影响项所在的顶层块，不解析整篇。
  const whitespace = ChangeSet.of(edits, state.doc.length);
  const midDoc = whitespace.apply(state.doc);
  const movedLines = new Set(moves.map((move) => move.line));
  const renumber = renumberAfterMove(state, tree, midDoc, structural, edits, movedLines);
  // 后代缩进平移已在 renumber 里合并到该行已有的行首空白编辑上；装配时按行覆盖。
  const changes = assembleChanges(state, edits, renumber.indentByLine, renumber.numbers);
  return { changes: preserveColumns(state, changes) };
}

// ---------------------------------------------------------------------------
// 列保持（change tab-shift-preserves-columns-dec14，Alex 2026-12-14 裁决 A）
// ---------------------------------------------------------------------------
//
// TAB / SHIFT+TAB 的定义：把这一行（及跟随移动的续行）的内容整体移动 N 列；移动后，行首到正文之间每个字符的
// 屏幕位置恰好是原位置 ± N。上面的步长逻辑只写行首空白（与 marker 数字段），写入点之前的字符列不变、写入点处
// 的列位移恰为 N；写入点之后、正文之前的空白段（marker 后、任务框后）若含 tab，展开宽度会随起始列改变。
// 本函数按定义把这类空白段重写为与移动前等宽的空格。只有空格的段宽度不随列变，逐字节不动（常规写法零差异）。

/** 行首结构前缀之后、正文之前的结束偏移：依次跳过 marker（`-` / `*` / `+` / `1.` / `1)`）、任务框与其后空白。 */
function lineBodyStart(text: string): number {
  let pos = quotePrefixEnd(text);
  for (;;) {
    // single-predicate-allow: 列保持只用于界定待重写空白段的右端；重写为等宽空格对任何写法都不改变显示列
    const hit = /^(?:[-+*]|\d{1,9}[.)]|\[[ xX]\])(?=[ \t]|$)/.exec(text.slice(pos));
    if (!hit) return pos;
    pos += hit[0].length;
    while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) pos += 1;
  }
}

/** 按「行首到正文之间每个字符的列位移恰为 N」补写 marker 后含 tab 的空白段；返回合成后的 ChangeSet。 */
function preserveColumns(state: EditorState, changes: ChangeSet): ChangeSet {
  const specs: { from: number; to: number; insert: string }[] = [];
  const byLine = new Map<number, { from: number; to: number; insert: string }[]>();
  changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const spec = { from: fromA, to: toA, insert: inserted.toString() };
    specs.push(spec);
    const lineNo = state.doc.lineAt(fromA).number;
    const list = byLine.get(lineNo) ?? [];
    list.push(spec);
    byLine.set(lineNo, list);
  });
  const extra: { from: number; to: number; insert: string }[] = [];
  for (const [lineNo, edits] of byLine) {
    const line = state.doc.line(lineNo);
    const text = line.text;
    const tailFrom = Math.max(...edits.map((edit) => edit.to)) - line.from;
    const bodyStart = lineBodyStart(text);
    if (bodyStart <= tailFrom) continue;
    // 写入点之后的旧文本在新行里原样保留；新行里它的起始列 = 新行头部的列宽。
    let head = "";
    let cursor = 0;
    for (const edit of [...edits].sort((a, b) => a.from - b.from)) {
      head += text.slice(cursor, edit.from - line.from) + edit.insert;
      cursor = edit.to - line.from;
    }
    head += text.slice(cursor, tailFrom);
    let oldCol = columnAt(text, tailFrom);
    let newCol = columnSpan(head, 0);
    let pos = tailFrom;
    while (pos < bodyStart) {
      if (text[pos] !== " " && text[pos] !== "\t") {
        pos += 1;
        oldCol += 1;
        newCol += 1;
        continue;
      }
      let end = pos;
      while (end < bodyStart && (text[end] === " " || text[end] === "\t")) end += 1;
      const run = text.slice(pos, end);
      const oldWidth = columnSpan(run, oldCol);
      const newWidth = columnSpan(run, newCol);
      if (oldWidth !== newWidth) extra.push({ from: line.from + pos, to: line.from + end, insert: " ".repeat(oldWidth) });
      oldCol += oldWidth;
      newCol += oldWidth;
      pos = end;
    }
  }
  if (extra.length === 0) return changes;
  const all = [...specs, ...extra].sort((a, b) => a.from - b.from || a.to - b.to);
  return ChangeSet.of(all, state.doc.length);
}
