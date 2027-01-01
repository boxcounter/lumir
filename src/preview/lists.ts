import { ensureSyntaxTree, forceParsing, language, syntaxTree, syntaxTreeAvailable } from "@codemirror/language";
import { StateEffect } from "@codemirror/state";
import type { EditorState, Extension, Line, Range, Text } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { EDITOR_FONT_FAMILY_TOKEN } from "../typography";
import { pointerPressFrame, revealSelection } from "./reveal-gate";
import { t } from "../copy";
import { scheduleCompositionSettle } from "../composition-settle";
import { containerChainAt, containerLineSegments, containerPrefixHiddenRanges, isContainerBlockLine } from "./containers";
import type { ContainerLine } from "./containers";
import { detectCallout } from "./callout";
import { LIST_LINE_STOP_NODES, SETEXT_STOP_NODES } from "./block-nodes";
import { columnSpan, indentColumnsAfterQuotePrefix, lineQuoteDepth, quotePrefixEnd, tabWidthAt } from "../indent-columns";

type Node = ReturnType<typeof syntaxTree>["topNode"];
type Tree = ReturnType<typeof syntaxTree>;
export interface ListGroup { width: number; body: number; depth: number; labels: ReadonlyMap<number, string> }
type Group = ListGroup;
const isList = (node: Node) => node.name === "BulletList" || node.name === "OrderedList";

/** 单行的列表归属分析：行首内容列（引用前缀之后）与语法树归属。
 *
 *  `ListLayout.build()` 与本模块的单测（tests/unit/list-lazy-continuation.test.ts）共用这一份
 *  判定——同语义不得两处写值（REVIEW.md 「同一语义两处真源」条）。纯函数：只读解析树与行文本，不碰 view /
 *  坐标 / 装饰，判定因此与光标位置无关（合同 docs/specs/lists.md 的 L3）。 */
export interface ListLineInfo {
  /** 行首内容列（跳过全部连续 `>` 与紧随空格后的首个非空白）；全空白行 -1。 */
  readonly offset: number;
  /** 语法树归属的 ListItem（行内容解析进列表项时）；否则 null。 */
  readonly item: Node | null;
  /** 本行携带该 ListItem 的 marker（marker 与内容同行）。 */
  readonly first: boolean;
  /** 本行是否按列表项行渲染（项首行，或容器前缀之后带源码缩进的项内段落行）。
   *
   *  非首行 + 容器前缀之后无源码缩进 + 解析进项内段落 = c = 0 的项内段落行：不装饰，落在容器
   *  内容左缘（合同 docs/specs/lists.md L1 的 X(0) = 0；与 Obsidian live preview 编辑层一致）。
   *  带缩进的非首行按容器分流（`listLineRender`）：顶层的项内段落行保留可见行首空白、按列映射
   *  显示（L1，change show-list-leading-whitespace-dec12）；引用 / callout 里的只隐藏容器前缀的语法字符
   *  （每层 `>` 与分隔空格），其后空白同样可见、按同一份 X(j) 从引用内容左缘起映射（change
   *  show-quote-leading-whitespace-dec13）。 */
  readonly rendered: boolean;
}

export function listLineInfo(tree: Tree, doc: Text, line: Line): ListLineInfo {
  let offset = line.text.search(/\S/);
  if (lineQuoteDepth(line.text) > 0) {
    // 引用内的列表（M138）：行首是引用标记时内容位置在标记之后，扫过全部连续 `>` 与紧随
    // 的空格 / tab 后按常规列表判定——引用内的列表与正文里的列表同一套标记 widget、同一套
    // 等宽序号与正文缩进。此前只有 callout（M109）放开这一路径，普通引用的列表停在源码态；
    // 放开后 callout 与普通引用走同一分支（callout 本就是 blockquote），嵌套引用
    // `> > ` 也自然按最内层内容起点解析。`>` 后的分隔空白必须与 MARKER_TEXT_RE 的
    // `[ \t]?` 同字符面（`>\t1.` 与 `> 1.` 同属引用内列表）。
    // 引用标记后的分隔空白按 marker 正则的 `[ \t]?` 识别（change
    // stabilize-list-editing-semantics-dec05）：只跳空格会让 `>\t1.` 的真列表判不出来。前缀扫描取
    // indent-columns.ts 的 `quotePrefixEnd`（change unify-container-predicates-dec14）。
    const content = quotePrefixEnd(line.text);
    if (content < line.text.length) offset = content;
  }
  if (offset < 0) return { offset, item: null, first: false, rendered: false };
  let node: Node | null = tree.resolveInner(line.from + offset, 1);
  let body = false;
  while (node && node.name !== "ListItem") {
    if (LIST_LINE_STOP_NODES.has(node.name)) break;
    if (node.name === "Paragraph" || node.name === "Task") body = true;
    node = node.parent;
  }
  if (node?.name !== "ListItem" || !node.parent || !isList(node.parent)) {
    return { offset, item: null, first: false, rendered: false };
  }
  const mark = node.getChild("ListMark");
  const first = mark !== null && doc.lineAt(mark.from).from === line.from;
  return { offset, item: node, first, rendered: first || (body && indentColumnsAfterQuotePrefix(line.text) > 0) };
}

/** 行首列表 marker 的文本级解析结果（纯文本形态，不读语法树）。
 *
 *  只用作**语法树已认定的结构内部**的辅助（ADR 0012 第 2 条，合同 docs/specs/lists.md S1–S4）：
 *  重编号的后代缩进同步（`src/list-marker-reindent.ts`，读树已认定的有序项行）、setext 候选的源码隔离
 *  与 L6 内容起点（先由树判 `SetextHeading2`），以及 compositionend 恢复链判断旧树是否可能过期
 *  （`targetExpectsList`，只决定要不要等对照解析，从不在树不认时补画结构）。MUST NOT 用它认定一行是列表：
 *  2026-10-12 起的「裸 marker 行编辑态」正是用它在光标驻留时把语法树不认的行补画成列表、并让 Enter /
 *  Backspace 按列表分派，change retire-bare-marker-editing-state 已整体撤销。 */
export interface ListMarkerText {
  /** marker 起点（绝对位，= 行首 + 前缀宽）。 */
  readonly markerFrom: number;
  /** marker 终点（绝对位，`.` / `)` 之后）。 */
  readonly markerTo: number;
  /** 内容起点（marker 后空白之后；空项时 = 行尾）。 */
  readonly contentFrom: number;
  /** marker 字面文本（`1.` / `2)` / `-` / `+` / `*`）。 */
  readonly marker: string;
  /** marker 后是否有至少一个 ASCII 空格或 tab（行尾无空白的 `1.` / `1)` 形态为 false）。 */
  readonly spaced: boolean;
  readonly ordered: boolean;
  /** 有序：数字部分；无序：null。 */
  readonly number: number | null;
  /** 有序：分隔符 `.` / `)`；无序：空串。 */
  readonly delimiter: string;
  /** 引用前缀：行首 0–3 个空格 + `>`，逐层；每层 `>` 后至多一个空白。 */
  readonly quote: string;
  /** 行首缩进：引用前缀之后、marker 之前的空白。 */
  readonly indent: string;
}

/** 引用前缀 + 行首缩进（**行首前缀**的分段：`quote` 是行结构，`indent` 是空白）。
 *  引用前缀按 CommonMark 允许每层 `>` 前有 0–3 个**空格**（` > 1. a` 合法；4 个空格是
 *  缩进代码，不按引用解析）。`>` 后的分隔空白接受 space/tab（与 `listLineInfo` 的扫描同
 *  字符面）；`>` 前的 tab 仍不在本正则内，见 lists.md L9 的已知边界。 */
const MARKER_TEXT_RE = /^((?: {0,3}>[ \t]?)*)([ \t]*)((\d{1,9})([.)])|([-+*]))([ \t]+)(.*)$/;

/** 行尾无尾随空白的 `1.` / `1)`（真列表空项的文本级形态，给重编号等树内消费者用）。其余分组与
 *  `MARKER_TEXT_RE` 同形。 */
const MARKER_EOL_RE = /^((?: {0,3}>[ \t]?)*)([ \t]*)(1)([.)])$/;

/** 从任意文本起点解析「行首列表 marker」：可选引用前缀 + 行首缩进 + 一个合法列表标记 +
 *  其后空白；或行尾无空白的 `1.` / `1)`。`from` 是文本在文档里的起点（行首时 = `line.from`）。
 *  纯文本形态级：不读语法树，围栏 / 表格 / 标题等上下文由调用方各自排除。`spaced` 区分
 *  两种形态：只有前者带首个分隔空白。 */
export function markerTextAt(text: string, from = 0): ListMarkerText | null {
  const m = MARKER_TEXT_RE.exec(text);
  if (m === null) {
    const eol = MARKER_EOL_RE.exec(text);
    if (eol === null) return null;
    const markerFrom = from + eol[1].length + eol[2].length;
    return {
      markerFrom,
      markerTo: markerFrom + 2,
      // 无尾随空白：marker 后即行尾，内容起点 == 行尾。
      contentFrom: from + text.length,
      marker: `${eol[3]}${eol[4]}`,
      spaced: false,
      ordered: true,
      number: 1,
      delimiter: eol[4],
      quote: eol[1],
      indent: eol[2],
    };
  }
  const quote = m[1];
  const indent = m[2];
  const markerFrom = from + quote.length + indent.length;
  const markerTo = markerFrom + m[3].length;
  const ordered = m[4] !== undefined;
  return {
    markerFrom,
    markerTo,
    // 内容起点钳到文本末尾：空项行（`2. `）的 contentFrom = 文本末位。
    contentFrom: Math.min(markerTo + m[7].length, from + text.length),
    marker: m[3],
    spaced: true,
    ordered,
    number: ordered ? Number(m[4]) : null,
    delimiter: ordered ? m[5] : "",
    quote,
    indent,
  };
}

/** 一行的列表渲染判定，以及随之被 replace 掉的源码区间。
 *
 *  `ListLayout.build()` 与水平移动（`src/editor.ts` 的 `horizontalTarget` 经
 *  `listHiddenRangeAt`）、几何（`ListMarker.coordsAt`）共用这一份判定：藏了哪段源码、
 *  为什么藏，只有这里写一次（REVIEW.md 「同一语义两处真源」条）。纯函数，只读树与行文本。
 *
 *  `editing`（判据选区与该行相接）只对两种**显露**有意义：活动无空格真空项显示完整原文（合同
 *  docs/specs/lists.md S1）与 setext 候选的源码隔离；结构判定本身只读语法树，与光标无关（S2，ADR 0012）。
 *  语法树判为段落的 marker 形文本行（非结构行）一律按字面渲染：没有隐藏区间、没有原子步、不是列表内容起点。 */
export interface ListLineRender {
  /** 按真实列表项渲染的那一份判定；null = 不是项首行 / 真续行。 */
  readonly info: ListLineInfo | null;
  /** setext 候选（`- ` 标题下划线）在编辑态的源码隔离 widget：字面文本、非可编辑原子节点。
   *  null = 不是 setext 候选、或不在编辑态。 */
  readonly shield: ListMarkerText | null;
  /** 活动无空格真空项的原文呈现（change require-list-marker-separator-dec05）：判据选区与
   *  真列表空项 `\d{1,9}[.)]` 相接且 marker 后没有 ASCII 空格 / tab 时为 true——MUST NOT
   *  隐藏源码、创建 marker widget、施加悬挂缩进或提供原子导航；光标离开后回到真列表渲染。
   *  `info` 仍保留该行的解析归属，结构命令不因呈现 reveal 降格。 */
  readonly emptyMarkerReveal: boolean;
  /** 被 replace 掉的源码区间（项首行的缩进 + marker + 尾随空白、setext 候选的标记段；引用内只含前缀与空白、
   *  切分不出正文的续行沿用旧的「容器前缀与缩进」）；null = 本行不隐藏源码。引用内项内段落行的语法字符段见 `prefix`。 */
  readonly hidden: { readonly from: number; readonly to: number } | null;
  /** 项内段落行的行首空白区间（合同 docs/specs/lists.md L1）：保留为可见、可编辑的文本，
   *  由 `ListLayout.build()` 按列映射调整显示宽度；没有隐藏区间，因此没有原子步（L5）、也不是
   *  列表内容起点（L6）。null = 不是项内段落行或行首无空白。 */
  readonly indent: { readonly from: number; readonly to: number } | null;
  /** 引用里的项内段落行（change show-quote-leading-whitespace-dec13）：容器前缀里的语法字符段（每层 `>` 与其
   *  分隔空格），渲染层恒隐藏、水平导航当作原子步（L5）；其余前缀空白可见。缺省 = 无。 */
  readonly prefix?: readonly { readonly from: number; readonly to: number }[];
  /** `indent` 的列口径：`start` = 区间起点的绝对列，`origin` = 列映射的原点列（引用内容起点）。缺省 = 0 / 0（顶层）。 */
  readonly indentColumns?: { readonly start: number; readonly origin: number };
}

/** 项内段落行（合同 docs/specs/lists.md L1，change show-list-leading-whitespace-dec12）：非首行、
 *  不在引用 / callout 里（行首到内容之间没有 `>`，所属项的祖先链上没有 `Blockquote`）的项内段落
 *  行。引用里的同形行走 `listLineRender` 的容器链分支（change show-quote-leading-whitespace-dec13）。 */
function plainItemParagraphLine(line: Line, info: ListLineInfo): boolean {
  if (info.item === null || info.first || info.offset <= 0) return false;
  if (line.text.slice(0, info.offset).includes(">")) return false;
  for (let node: Node | null = info.item.parent; node; node = node.parent) {
    if (node.name === "Blockquote") return false;
  }
  return true;
}

/** 文本的列宽：tab 从文本起点按 CommonMark §2.2 展开到 4 列制表位（调用方传行首起的文本）。 */
export function sourceColumns(text: string): number {
  return columnSpan(text);
}

/** 列表项 marker 行的正文起点列 k（合同 docs/specs/lists.md L1 的术语）：该行被 marker widget
 *  替换的源码区间（行首缩进 + marker + 任务框 + 其后全部空白）的列宽；marker 行没有正文时取
 *  marker（含任务框）终点列 + 1。区间取 `listLineRender` 的同一份判定，不另写 marker 宽度规则。
 *  null = 该项没有可用的 marker 行。 */
export function itemBodyColumn(tree: Tree, doc: Text, item: Node): number | null {
  const mark = item.getChild("ListMark");
  if (!mark) return null;
  const line = doc.lineAt(mark.from);
  // 项首行就是本项时取渲染的那一份隐藏区间（单一判定）；同一行上有多个 marker（`1. > - a`：外层项的
  // marker 行同时是内层项的 marker 行）时 listLineRender 只认最外层，内层项按同一公式就地算
  // （change show-quote-leading-whitespace-dec13）。
  const render = listLineRender(tree, doc, line, false);
  const end = render.info?.item?.from === item.from && render.hidden !== null ? render.hidden.to : markerHiddenEnd(doc, line, item, mark);
  if (end < line.to) return sourceColumns(doc.sliceString(line.from, end));
  const task = item.getChild("Task")?.getChild("TaskMarker");
  return sourceColumns(doc.sliceString(line.from, task?.to ?? mark.to)) + 1;
}

/** 项首行 marker 替换区间的终点：marker（含任务框）之后的全部空白（与 listLineRender 项首行分支同一公式）。 */
function markerHiddenEnd(doc: Text, line: Line, item: Node, mark: Node): number {
  const task = item.getChild("Task")?.getChild("TaskMarker");
  let end = task?.to ?? mark.to;
  while (end < line.to && /[ \t]/.test(doc.sliceString(end, end + 1))) end++;
  return end;
}

/** 布局单位（1/64px，chromium 与 WebKit 的 LayoutUnit）量化。 */
function layoutUnit(v: number): number {
  return Math.round(v * 64) / 64;
}

/** 本行最内层引用是不是 callout（该行按 callout 正文字号排版，行首空白的自然宽取 callout 档）。 */
function innermostCallout(tree: Tree, doc: Text, line: Line): boolean {
  const quotes = containerChainAt(tree, line).quotes;
  return quotes.length > 0 && detectCallout(doc, quotes[quotes.length - 1]) !== null;
}

/** 列表项在它所在容器里的正文起点列 k（change show-quote-leading-whitespace-dec13）：`itemBodyColumn` 是 marker 行
 *  从行首量的绝对列，减去该项所在容器在 marker 行上的内容起点列（项外侧每层 `>` 与分隔符之后）。顶层项与
 *  `itemBodyColumn` 相同。null = 该项没有可用的 marker 行。 */
export function itemBandColumn(tree: Tree, doc: Text, item: Node): number | null {
  const body = itemBodyColumn(tree, doc, item);
  if (body === null) return null;
  const mark = item.getChild("ListMark");
  if (!mark) return body;
  // 原点 = marker 行上、本项之前最后一个 `>` 的分隔符之后（`1. > - a` 的内层项从 `> ` 之后量；顶层项为 0）。
  const line = doc.lineAt(mark.from);
  let lastQuote = -1;
  tree.iterate({ from: line.from, to: mark.from, enter: (node) => { if (node.name === "QuoteMark" && node.to <= mark.from) lastQuote = Math.max(lastQuote, node.to); } });
  if (lastQuote < 0) return body;
  const text = line.text;
  const at = lastQuote - line.from;
  const origin = sourceColumns(text.slice(0, at)) + (text[at] === " " || text[at] === "\t" ? 1 : 0);
  return body - origin;
}

/** 项内段落行第 j 列边界相对正文左缘的 x（合同 docs/specs/lists.md L1 的 X(j)）：
 *  j ≤ k 时 j × B / k，j > k 时 B + (j − k) × u。B = 所属组的 `body × u`，u = 该深度档单位。 */
export function itemColumnX(column: number, k: number, body: number, unit: number): number {
  if (k <= 0) return column * unit;
  return column <= k ? (column * body) / k : body + (column - k) * unit;
}

/** 真列表空项 marker 后没有 ASCII 空格 / tab（行尾即 marker 终点）：活动行显示完整原文。
 *  CommonMark 只认 space / tab 作列表 marker 的分隔空白——NBSP / 全角空格不算，但那种
 *  行也不会被解析成列表项（`info.first` 为 false），因此这里只需看紧邻字符。 */
function emptyMarkerWithoutSeparator(doc: Text, line: Line, mark: Node): boolean {
  if (!/^\d{1,9}[.)]$/.test(doc.sliceString(mark.from, mark.to))) return false;
  if (mark.to >= line.to) return true;
  return !/[ \t]/.test(doc.sliceString(mark.to, mark.to + 1));
}

/** setext 候选的源码隔离判定：行文本是纯 `-` + 空白、树把它判为 SetextHeading2，且本行是
 *  标题下划线。编辑态下把 `- ` 换成非可编辑原子 widget（字面文本），让原生 pending
 *  composition 删除无法沿可编辑文本节点吞掉标记。真列表项 / 代码块 / 表格等不在这里。 */
function setextCandidateShield(tree: Tree, doc: Text, line: Line): ListMarkerText | null {
  const marker = markerTextAt(line.text, line.from);
  if (marker === null || marker.marker !== "-" || marker.contentFrom !== line.to) return null;
  return inSetextUnderline(tree, marker.markerFrom) ? marker : null;
}

/** `pos` 向上先到 SetextHeading2（而不是 `SETEXT_STOP_NODES` 之一）：本行是 setext 标题下划线。
 *  setext 源码隔离与 L6 内容起点共用这一份（此前逐字两份）。 */
function inSetextUnderline(tree: Tree, pos: number): boolean {
  for (let node: Node | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (node.name === "SetextHeading2") return true;
    if (SETEXT_STOP_NODES.has(node.name)) return false;
  }
  return false;
}

export function listLineRender(tree: Tree, doc: Text, line: Line, editing: boolean): ListLineRender {
  const info = listLineInfo(tree, doc, line);
  if (info.rendered && info.item) {
    const mark = info.item.getChild("ListMark");
    if (info.first && mark) {
      // 活动无空格真空项：完整原文，不隐藏、不 widget、不悬挂缩进、无原子步（本 change 的
      // 唯一例外；光标离开后走下面的真列表渲染）。判据取 marker 后紧邻字符，首个 `[ \t]`
      // 即恢复既有反馈。
      if (editing && emptyMarkerWithoutSeparator(doc, line, mark)) {
        return { info, shield: null, emptyMarkerReveal: true, hidden: null, indent: null };
      }
      const end = markerHiddenEnd(doc, line, info.item, mark);
      return { info, shield: null, emptyMarkerReveal: false, hidden: { from: line.from, to: end }, indent: null };
    }
    // 项内段落行（L1）：行首空白是非语法字符，保留为可见文本，不隐藏（change
    // show-list-leading-whitespace-dec12）。引用 / callout 里的同形行见下方容器链分支。
    if (plainItemParagraphLine(line, info)) {
      // 行首空白只认 CommonMark 的空白（U+0020 与 tab，CommonMark §2.1）：U+3000 全角空格、NBSP 等是正文
      // 字符，按自然宽显示、MUST NOT 进列映射（评审 r1 P2-1；`listLineInfo.offset` 用 \S 判，会把它们算进去）。
      const lead = /^[ \t]*/.exec(line.text)![0].length;
      return { info, shield: null, emptyMarkerReveal: false, hidden: null, indent: lead > 0 ? { from: line.from, to: line.from + lead } : null };
    }
    // 引用 / callout 里的项内段落行（change show-quote-leading-whitespace-dec13）：只有每层 `>` 与分隔空格是语法
    // 字符（恒隐藏、原子步）；分隔符之后的空白按所属项的 X(j) 平移到引用内容左缘显示，列表项缩进（`>` 之前）由
    // ListLayout 的列带装饰显示。这些行没有 `hidden`，因而不是 L6 的列表内容起点（与顶层项内段落行同）。
    if (info.offset > 0) {
      const segs = containerLineSegments(doc, tree, line, (item) => itemBandColumn(tree, doc, item));
      const content = segs?.segments.find((seg) => seg.kind === "content") ?? null;
      if (segs && content && content.to < line.to) {
        const prefix = segs.segments.filter((seg) => seg.kind === "mark").map((seg) => ({ from: seg.from, to: seg.to }));
        return {
          info, shield: null, emptyMarkerReveal: false, hidden: null,
          indent: { from: content.from, to: content.to },
          prefix,
          indentColumns: { start: content.startCol, origin: content.originCol },
        };
      }
      return { info, shield: null, emptyMarkerReveal: false, hidden: { from: line.from, to: line.from + info.offset }, indent: null };
    }
    return { info, shield: null, emptyMarkerReveal: false, hidden: null, indent: null };
  }
  if (editing) {
    const shield = setextCandidateShield(tree, doc, line);
    if (shield) return { info: null, shield, emptyMarkerReveal: false, hidden: { from: line.from, to: shield.contentFrom }, indent: null };
  }
  // 语法树不认的 marker 形文本（非结构行，docs/specs/lists.md S2）：按字面渲染，与光标无关。
  return { info: null, shield: null, emptyMarkerReveal: false, hidden: null, indent: null };
}

/** 判据选区是否与行范围相接（含端点）——`listLineRender` 的 `editing` 门控（只管显露：活动无空格
 *  真空项的原文呈现 S1 与 setext 候选的源码隔离）。`ListLayout.build()` 与水平移动的原子步判定共用这一份
 *  （与 `revealSelection` 同一选区口径，按压窗口内取快照：M259）。 */
export function lineTouchesSelection(state: EditorState, line: Line): boolean {
  return revealSelection(state).ranges.some((r) => r.from <= line.to && r.to >= line.from);
}

/** 一行行首恒隐藏的源码区间（合并后按文档序）：列表层的 marker / 引用列表前缀（`listLineRender`），并上引用容器前缀
 *  （containers.ts `containerPrefixHiddenRanges`：`>` 与分隔空格等，change unify-quote-prefix-reveal-dec14）。相邻区间合并成一个
 *  原子步（`- > a` 的 marker 与 `>` 都隐藏，跨过它们是一步）。 */
export function lineHiddenPrefixRanges(state: EditorState, line: Line): { from: number; to: number }[] {
  const tree = syntaxTree(state);
  const render = listLineRender(tree, state.doc, line, lineTouchesSelection(state, line));
  const raw = [...(render.hidden ? [render.hidden] : render.prefix ?? []), ...containerPrefixHiddenRanges(state, tree, line)].sort((a, b) => a.from - b.from);
  const merged: { from: number; to: number }[] = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
    else merged.push({ from: r.from, to: r.to });
  }
  return merged;
}

/** 一行「屏幕上看得见的样子」：去掉恒隐藏前缀后的可见文本、引用层数、列表嵌套层数、是否带列表 marker（删除可见性判据用；
 *  列表凸出一级改变的是嵌套层数与横向位置，可见文本可能不变）。
 *  维护纪律：新增任何会改变行外观的渲染维度（新的隐藏区间、缩进几何、行级样式等）时，MUST 同步补进本判据——漏补的维度会让
 *  「外观已变」被误判为「屏幕不变」，删除计划随之去删 ← 跨过的范围（嵌套层数即此前漏掉的一维）。判据由
 *  tests/unit/quote-prefix-reveal-dec14.test.ts 的「不变量 3」属性测试钉住。 */
export function lineScreenKey(state: EditorState, line: Line): string {
  const tree = syntaxTree(state);
  const hidden = lineHiddenPrefixRanges(state, line);
  let visible = "";
  for (let p = line.from; p < line.to; p++) if (!hidden.some((r) => r.from <= p && p < r.to)) visible += state.doc.sliceString(p, p + 1);
  let marker = false;
  tree.iterate({ from: line.from, to: line.to, enter: (ref) => { if (ref.name === "ListMark" && ref.from >= line.from && ref.to <= line.to) marker = true; } });
  let listDepth = 0;
  for (let node: Node | null = tree.resolveInner(line.to, -1); node; node = node.parent) if (node.name === "ListItem") listDepth++;
  return JSON.stringify([visible, containerChainAt(tree, line).quotes.length, listDepth, marker]);
}

/** 一次删除后屏幕是否变化：行数变了（并行）即变；否则比较光标所在行的 lineScreenKey。 */
function screenChanged(before: EditorState, after: EditorState): boolean {
  if (after.doc.lines !== before.doc.lines) return true;
  const a = before.doc.lineAt(before.selection.main.head);
  const b = after.doc.lineAt(after.selection.main.head);
  return a.number !== b.number || lineScreenKey(before, a) !== lineScreenKey(after, b);
}

/** `←` 从 `pos` 走一步的落点（纯函数，与水平原子步同一份判定）：退一个字符（含换行；代理对整体退），落进隐藏区间内部时钳到左端。 */
export function leftStepTarget(state: EditorState, pos: number): number {
  if (pos <= 0) return 0;
  let cand = pos - 1;
  const code = state.doc.sliceString(cand, pos).charCodeAt(0);
  if (code >= 0xdc00 && code <= 0xdfff && cand > 0) cand -= 1;
  return listHiddenRangeAt(state, cand, false) ?? cand;
}

/** 供删除计划判定读的 state：语法树快照（`syntaxTree(st)`）已覆盖到 `upto`。只用于判定，不派发。
 *
 *  为什么不能只调 `ensureSyntaxTree`：它只推进 state 共享的解析上下文，不刷新 `syntaxTree(st)` 读的那份快照。
 *  快照在 state 构造时定格，构造时的解析只有 20ms 墙钟；机器忙时被抢占，快照就停在半截。判定读半截树会把
 *  「屏幕已变」看成「屏幕不变」（或反过来），删除计划随之挑到一段隐藏前缀、屏幕却不变（此前 settle 丢掉了
 *  `ensureSyntaxTree` 的返回值，正是这一坑；同一坑在测试侧的现场见 tests/unit/syntax-tree.ts 文件头）。
 *  空事务让 LanguageState 拿上下文的树重建快照：不改文档、不改选区。
 *
 *  逐片推进直到覆盖，不设「预算用完就按半截树判」的退路：没有完整的树就判不了屏幕变没变，任何退路都会重新
 *  放进这个缺陷。每次 `ensureSyntaxTree` 至少推进一步（上游 `ParseContext.work` 先 advance 再查时限），
 *  所以循环必然结束，耗时只取决于累计工作量；删除后的重解析复用未改动的片段，通常一片内完成。
 *  `stallAt` 只防解析器卡死把编辑器冻住（不是预算）：一次删除计划的全部判定共用一个截止点
 *  （`JUDGE_STALL_MS`），正常文档远到不了它；触发即上游解析器异常，此时按已有的树判定，与修前同一退化形态。 */
const JUDGE_STALL_MS = 5000;
function judgedState(st: EditorState, upto: number, stallAt: number): EditorState {
  if (st.facet(language) === null) return st;
  let tree = ensureSyntaxTree(st, upto, 50);
  while (tree === null && performance.now() < stallAt) tree = ensureSyntaxTree(st, upto, 50);
  if (tree === null) return st;
  return syntaxTree(st) === tree ? st : st.update({}).state;
}

/** 向后删除的计划（⌃H 与物理 Backspace 同一条删除链，change unify-quote-prefix-reveal-dec14 评审 r1 P2-1，lead 裁 A）：
 *  1. 上游 deleteMarkupBackward 的结果（`upstream`，调用方给出事务后的 state）屏幕有变化即用它；
 *  2. 否则字素删除（`clusterFrom`）屏幕有变化即用它（字素落进隐藏前缀时屏幕不变，由第 3 步整段删）；
 *  3. 否则删掉 `←` 从 pos 起会跨过的范围：逐步取 leftStepTarget，直到删掉 [s, pos) 后屏幕有变化（引用续行行首即与上一行并行：
 *     `> abc\n> def` 在 def 行首 → `> abcdef`）。删除与移动同口径，不另写「删到上一行行尾」的规则。
 *  返回 `"upstream"` 或要删的区间；都不产生可见变化时退回第 2 步的区间（文档首行行首等）。 */
export function planBackwardDelete(
  state: EditorState,
  pos: number,
  clusterFrom: number,
  upstream: EditorState | null,
): "upstream" | { from: number; to: number } {
  const stallAt = performance.now() + JUDGE_STALL_MS;
  const settle = (st: EditorState) => judgedState(st, Math.min(st.doc.length, st.doc.lineAt(st.selection.main.head).to + 1), stallAt);
  state = settle(state);
  if (upstream && screenChanged(state, settle(upstream))) return "upstream";
  const tryRange = (from: number) => screenChanged(state, settle(state.update({ changes: { from, to: pos }, selection: { anchor: from } }).state));
  const grapheme = clusterFrom;
  if (grapheme < pos && tryRange(grapheme)) return { from: grapheme, to: pos };
  let s = pos;
  for (let step = 0; step < 8 && s > 0; step++) {
    s = leftStepTarget(state, s);
    if (tryRange(s)) return { from: s, to: pos };
  }
  return { from: grapheme, to: pos };
}

/** 水平移动落在列表隐藏区间内部时的钳制落点（合同 docs/specs/editor-caret.md 的 C6：
 *  隐藏源码区间是一个原子步）。`pos` 严格落在区间内部才钳制——与 CM `atomicRanges` 的
 *  `skipAtomicRanges` 同口径（`from < pos < to`）：边界位本身是可见的停靠点，不移动。
 *  返回 null = 不在任何隐藏区间内，调用方保留原落点。 */
export function listHiddenRangeAt(state: EditorState, pos: number, forward: boolean): number | null {
  const doc = state.doc;
  const line = doc.lineAt(pos);
  for (const range of lineHiddenPrefixRanges(state, line)) {
    if (pos > range.from && pos < range.to) return forward ? range.to : range.from;
  }
  return null;
}

/** L6 输入闸门的内容起点判定：真列表项行的 `hidden.to`，以及「段落后 `- ` 尚未升级为列表」的
 *  setext 候选。列表识别不另写一份——与渲染共用 `listLineRender`，标记文本共用 `markerTextAt`
 *  （REVIEW.md「同一语义两处真源」条）。语法树判为段落的 marker 形文本行（非结构行，lists.md S2）
 *  不是内容起点。
 *
 *  setext 候选单列的原因：树把 `para\n- ` 判为 `SetextHeading2`（渲染不建 marker widget），而 L6 明确
 *  覆盖「段落后 `- ` 触发 setext 与列表解析切换」的内容起点：输入闸门必须在这里接管组合删除。 */
export function listContentStartAt(state: EditorState, pos: number): boolean {
  const doc = state.doc;
  const line = doc.lineAt(pos);
  const tree = syntaxTree(state);
  const render = listLineRender(tree, doc, line, lineTouchesSelection(state, line));
  if (render.hidden !== null && render.hidden.to === pos) return true;
  const marker = markerTextAt(line.text, line.from);
  // 活动无空格真空项没有 hidden.to，也不属于列表内容起点（本 change 的显式例外）：
  // 行尾无分隔空白的形态只保留文本级识别给重编号等消费者，不进 L6 闸门。
  if (marker === null || !marker.spaced || marker.contentFrom !== pos) return false;
  // 只补 setext 候选：本行是 `-` 标记、语法树把它当作 SetextHeading2 的 HeaderMark。
  // 代码块 / 表格 / HTML / ATX 标题与 `=` 下线按树侧排除（与 setextCandidateShield 同一排除面）。
  return inSetextUnderline(tree, marker.markerFrom) && marker.marker === "-";
}

/** ol 显示编号（CommonMark）：每组以该组**首项**的源码数字为起始，组内按位置递增——
 *  第 k 项（1 基）显示 `起始 + k − 1` 加尾点。后续项的源码数字不参与（`1. / 1. / 1.`
 *  显示 `1. / 2. / 3.`），也不拼父项编号（`1.` 下的子组显示 `1. / 2.`，不是 `1.1 / 1.2`）。
 *  编号只是显示：本函数与调用方 MUST NOT 改写文档（ADR 0003 §3 铁律）。 */
export function orderedItemLabel(start: number, index: number): string {
  return `${start + index - 1}.`;
}

/** ul 标记 glyph（定稿 index.html:271-277）：L1 `–`（en dash）、L2 及更深 `◦`。 */
export function bulletGlyph(depth: number): string {
  return depth <= 1 ? "–" : "◦";
}

/** 两份编号表逐键同值判定（组重扫的 publish 判据用）。 */
function labelsEqual(a: ReadonlyMap<number, string>, b: ReadonlyMap<number, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) if (b.get(key) !== value) return false;
  return true;
}

/** 标记字号的逐级递减档（定稿：13.5 / 13 / 12.5，正文锚 15px 下的 em 比值；深度 >3 同
 *  第三档）。与 theme.ts 的 `.cm-lp-list-marker-d1/-d2/-d3` 是同一组比值的两个写值：
 *  改一处必须改另一处（canvas 测量按它量标记宽度，见下方 measure 的注释）。 */
const MARKER_FONT_RATIOS = [13.5 / 15, 13 / 15, 12.5 / 15] as const;

/** setext 候选在编辑态的源码隔离 widget：渲染字面 marker 文本（`- `），非可编辑原子节点。
 *  只用 replace 覆盖，不加列表行 class / 悬挂缩进；组合结束或树变化后由正常 render 接管。 */
class SourceShield extends WidgetType {
  readonly text: string;
  constructor(text: string) {
    super();
    this.text = text;
  }
  eq(other: SourceShield) { return other.text === this.text; }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-lp-source-shield";
    span.contentEditable = "false";
    span.style.whiteSpace = "pre";
    span.textContent = this.text;
    return span;
  }
}

class ListMarker extends WidgetType {
  // 显式字段而非参数属性：tests/unit 的 Node 类型剥离（strip-only）不支持参数属性，
  // 本模块是单测的直接导入对象（content-restyle.test.ts）。
  readonly label: string;
  readonly task: string | null;
  readonly depth: number;
  constructor(label: string, task: string | null, depth: number) {
    super();
    this.label = label;
    this.task = task;
    this.depth = depth;
  }
  eq(other: ListMarker) { return this.label === other.label && this.task === other.task && this.depth === other.depth; }
  /** 光标矩形（合同 docs/specs/editor-caret.md 的 C1）：纵向 MUST 等于同一行**正文文本**的
   *  行盒，MUST NOT 取 marker 自己的盒子。
   *
   *  为什么需要覆盖：marker 是 13.5px 的 inline-flex widget，它的 `getClientRects()` 高度
   *  是自身字号 × 行高（15px 正文下 22.94px），而正文位置的光标取的是文本盒（18px）——
   *  同一行里「序号前 vs 正文处」光标一高一矮（Alex 2026-10-29 报告）。CM 的
   *  `coordsInWidget` 会优先采用 widget 自己给的矩形，所以几何只能在这里对齐到行盒。
   *  横向仍取 marker 的边：`pos > 0` 取右缘（源码终点），否则取左缘（可见行首）。 */
  coordsAt(dom: HTMLElement, pos: number, side: number) {
    const rect = dom.getBoundingClientRect();
    const box = bodyTextBox(dom);
    if (box === null) return null;
    const x = pos > 0 ? rect.right : rect.left;
    return { left: x, right: x, top: box.top, bottom: box.bottom };
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = `cm-lp-list-marker cm-lp-list-marker-d${Math.min(Math.max(this.depth, 1), 3)}`;
    const mark = document.createElement("span");
    mark.textContent = this.label;
    span.append(mark);
    if (this.task !== null) {
      const task = document.createElement("span");
      task.className = "cm-lp-task-marker";
      task.textContent = this.task;
      task.setAttribute("aria-label", this.task.toLowerCase() === "[x]" ? t("D227") : t("D228"));
      span.append(task);
    }
    return span;
  }
}

/** 项内段落行行首空白字符旁的间隙（合同 docs/specs/lists.md L1）：零长度、不可编辑、无文本的定宽块。
 *  `lead` = 放在字符**之前**（它的左缘是该字符的起始列边界 X(column)），否则放在字符之后（右缘是终止
 *  列边界）。光标矩形横向取对应边、纵向取本行正文文本的行盒（C1，与 `ListMarker.coordsAt` 同一口径）。
 *  `ignoreEvent` 返回 false：点击间隙由编辑器按坐标落到它所在的位置（左半间隙 → 左边界，右半 → 右边界）。 */
class WhitespaceGap extends WidgetType {
  /** 像素宽；字符串是 CSS 长度（引用带 = 竖线宽 + 内距，取 theme.ts 的变量，change show-quote-leading-whitespace-dec13）。 */
  readonly width: number | string;
  readonly lead: boolean;
  readonly column: number;
  constructor(width: number | string, lead: boolean, column: number) {
    super();
    this.width = width;
    this.lead = lead;
    this.column = column;
  }
  eq(other: WhitespaceGap) {
    if (other.lead !== this.lead || other.column !== this.column) return false;
    if (typeof other.width === "number" && typeof this.width === "number") return Math.abs(other.width - this.width) < 1e-3;
    return other.width === this.width;
  }
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = `cm-lp-ws-gap cm-lp-ws-gap-${this.lead ? "lead" : "trail"}`;
    span.setAttribute("aria-hidden", "true");
    span.dataset.col = String(this.column);
    span.style.width = typeof this.width === "number" ? `${this.width}px` : this.width;
    return span;
  }
  ignoreEvent() { return false; }
  coordsAt(dom: HTMLElement) {
    const rect = dom.getBoundingClientRect();
    const box = bodyTextBox(dom);
    if (box === null) return null;
    const x = this.lead ? rect.left : rect.right;
    return { left: x, right: x, top: box.top, bottom: box.bottom };
  }
}

/** DOM 文本节点的结构形态。本文件的 `Node` 已被 CM 语法树节点类型占用（模块头部的
 *  `type Node = ...`），DOM 全局同名类型被遮蔽——这里只按用到的字段做结构判别，
 *  避免与树节点类型纠缠。 */
interface DomTextNode {
  readonly data: string;
}

/** 文本节点在行盒里的纵向范围（C1 的「行盒」口径：文本 Range 的 rect，不含行 padding）。
 *  与 tests/visual/scenes/m647-caret-geometry.spec.ts 的读数同一口径——场景侧量文本 Range，
 *  这里量同一个东西，断言才有区分度。 */
function textBoxOf(node: DomTextNode): { top: number; bottom: number } | null {
  const range = document.createRange();
  range.selectNodeContents(node as unknown as HTMLElement);
  for (const rect of Array.from(range.getClientRects())) {
    if (rect.height > 0) return { top: rect.top, bottom: rect.bottom };
  }
  return null;
}

/** marker 所在行里正文文本的行盒：优先取 marker **之后**的第一段非空文本（光标从 marker 边界
 *  移到正文起点时高度必须一致），本行没有正文时（空项 `1. ` / 任务项）退到相邻行测**高度**，
 *  再按本行的内容盒居中——同一字体度量下两行行盒等高，垂直位置取本行的。 */
function bodyTextBox(dom: HTMLElement): { top: number; bottom: number } | null {
  const line = dom.closest(".cm-line");
  if (!line) return null;
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  let fallback: { top: number; bottom: number } | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as unknown as DomTextNode;
    if (!text.data.trim()) continue;
    // marker widget 自己的文本（`1.` / `–`）在 dom 内部：它的字号是 13.5px，量它会得到
    // marker 的盒高，正是本条要避开的那个值。
    if (dom.contains(text as unknown as HTMLElement)) continue;
    const box = textBoxOf(text);
    if (box === null) continue;
    if (dom.compareDocumentPosition(text as unknown as HTMLElement) & globalThis.Node.DOCUMENT_POSITION_FOLLOWING) return box;
    fallback ??= box;
  }
  if (fallback !== null) return fallback;
  // 空项：本行没有正文文本。行盒高度优先借相邻可见行的**正文**文本盒（同一字体度量下两行
  // 等高）；20 行搜索半径内也没有正文时（整篇只有一行空列表项），退到用本行自己的排版
  // 量一个真实文本盒——C1 对任意 md 文档成立，MUST NOT 以 marker 盒高回退（M795 r1 P1-1）。
  const height = siblingTextBoxHeight(line) ?? measuredTextBoxHeight(line);
  if (height === null) return null;
  const rect = line.getBoundingClientRect();
  const style = getComputedStyle(line);
  const padTop = parseFloat(style.paddingTop || "0");
  const padBottom = parseFloat(style.paddingBottom || "0");
  const top = rect.top + padTop;
  const content = rect.height - padTop - padBottom;
  return { top: top + (content - height) / 2, bottom: top + (content + height) / 2 };
}

/** 正文文本盒高度的**排版兜底**：用本行的 computed 字体（族 / 字号 / 字重 / 字形）在离屏容器里
 *  量一个真实文本盒。
 *
 *  为什么不用字体度量常量或 Canvas：文本盒高度是字体与字号共同决定的（15px 正文字体实测 18px，
 *  32px 档按比例放大），写死系数会在换字体 / 改字号时与真实行盒分叉；这里量的东西与
 *  `textBoxOf`（文本 Range 的 rect）是同一种几何，区别只是把文字挪到离屏容器——同一份排版
 *  取值（`.cm-line` 的 computed style），不引入第二真源。
 *
 *  离屏容器挂在 `document.body`（不进编辑器 DOM，CM 的 DOMObserver 看不见），按字体签名缓存：
 *  主题 / 字号切换产生新签名，旧键留在缓存里也无副作用（条目数以「用户改过几档字号/字体」为界）。 */
let measureHost: HTMLElement | null = null;
const textBoxHeightCache = new Map<string, number>();

function measuredTextBoxHeight(line: Element): number | null {
  const style = getComputedStyle(line);
  const key = [style.fontFamily, style.fontSize, style.fontWeight, style.fontStyle].join("|");
  const cached = textBoxHeightCache.get(key);
  if (cached !== undefined) return cached;
  if (measureHost === null) {
    measureHost = document.createElement("div");
    measureHost.setAttribute("aria-hidden", "true");
    // visibility:hidden 保留布局（display:none 会量不到矩形），同时不参与命中与读屏。
    measureHost.style.cssText =
      "position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;white-space:pre;";
    document.body.append(measureHost);
  }
  const probe = document.createElement("span");
  probe.style.fontFamily = style.fontFamily;
  probe.style.fontSize = style.fontSize;
  probe.style.fontWeight = style.fontWeight;
  probe.style.fontStyle = style.fontStyle;
  // 代表串只用拉丁字符：`src/**` 的 CJK 串字面量门禁（tests/unit/copy.test.ts）不豁免；
  // 文本盒高度取字体度量，与具体字形无关。
  probe.textContent = "Ag";
  measureHost.replaceChildren(probe);
  const range = document.createRange();
  range.selectNodeContents(probe);
  const rect = Array.from(range.getClientRects()).find((r) => r.height > 0);
  probe.remove();
  if (rect === undefined) return null;
  textBoxHeightCache.set(key, rect.height);
  return rect.height;
}

/** 相邻行（同字体度量）文本盒的高度；找不到时 null。
 *  空项行两侧常常也是空行（`- ` 前后各一个空行），所以向两侧**逐行外扩**找到第一段正文——
 *  同一字体度量下行盒等高，取最近的那一行就是本行的行盒高度。 */
function siblingTextBoxHeight(line: Element): number | null {
  let before: Element | null = line.previousElementSibling;
  let after: Element | null = line.nextElementSibling;
  for (let step = 0; step < 20 && (before !== null || after !== null); step++) {
    for (const sibling of [before, after]) {
      if (!(sibling instanceof HTMLElement) || !sibling.classList.contains("cm-line")) continue;
      const walker = document.createTreeWalker(sibling, NodeFilter.SHOW_TEXT);
      const marker = sibling.querySelector(".cm-lp-list-marker");
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node as unknown as DomTextNode;
        if (!text.data.trim()) continue;
        // marker 自己的文本按逐级递减的标记字号（12.5–13.5px）排，量它会得到标记的盒高
        // ——正是本条要避开的那个值。取相邻行的**正文**文本。
        if (marker !== null && marker.contains(node)) continue;
        const box = textBoxOf(text);
        if (box !== null) return box.bottom - box.top;
      }
    }
    before = before?.previousElementSibling ?? null;
    after = after?.nextElementSibling ?? null;
  }
  return null;
}


const measured = StateEffect.define<readonly number[]>();
/** 行首空白自然宽量具每段的字符数（取平均，抹掉单字符的亚像素取整）。 */
const WHITESPACE_RULER_COUNT = 20;
/** 量具与正文同步的字体属性（字体签名）：任一变化即重测行首空白自然宽。 */
const WHITESPACE_FONT_PROPS = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontFeatureSettings", "fontVariationSettings", "fontKerning"] as const;
const metadataReady = StateEffect.define<null>();
/** 组合结束 → 目标行末（绝对位）。恢复链只补解析到该位置，不碰整篇文档。 */
export const compositionSettled = StateEffect.define<number>();
export interface GroupScan {
  item: Node | null;
  width: number;
  indent: number;
  /** 列表嵌套深度（1 = 顶层）：标记 glyph 与字号档按它取。 */
  depth: number;
  /** ol 组的起始编号 = 该组首项的源码数字（CommonMark）；非有序组为 null。 */
  start: number | null;
  /** ol 组内已扫到的项序号（1 基）。 */
  index: number;
  /** item.from → 显示编号（ol 组；ul 组恒为空表）。 */
  labels: Map<number, string>;
}

interface GroupContext {
  readonly indent: number;
  readonly depth: number;
}

/** 同一容器内的父列表。引用 / callout（Blockquote）是**容器边界**：引用里的列表从顶层起算
 *  （深度 1、内容列从引用内容左缘起），即使引用本身嵌在列表项里——容器内容按顶层文档排版再平移
 *  （change fix-quote-nesting-layout-dec08，容器平移不变量）。此前跨过 Blockquote 认外层列表为
 *  父组，`- a\n  > - b` 的 b 按第 2 层算缩进与 glyph，比引用段落右缩一档。 */
function parentList(list: Node): Node | null {
  let parent = list.parent;
  while (parent && !isList(parent)) {
    if (parent.name === "Blockquote") return null;
    parent = parent.parent;
  }
  return parent;
}

function groupContext(list: Node, ancestor: Group | null): GroupContext | null {
  const parent = parentList(list);
  if (parent !== null && ancestor === null) return null;
  return {
    // 嵌套增量 = **1 个 marker 宽度单位**（父组内容列 → 子 marker 左缘的可见间距）：
    // body(n) = body(n-1) + 1 + width(n)，顶层 body = width（Alex 2026-12-02 裁决，原为 +2）。
    // 单位是当前层标记字号下数字 "0" 的宽度，像素换算由 build() 的 `group.body * unit` 完成。
    // 合同（不变量与证伪口径）见 change refine-list-hanging-indent-dec02 的
    // `specs/editor-live-preview`「嵌套列表悬挂缩进的内容列递推」。
    indent: (ancestor?.body ?? 0) + (parent ? 1 : 0),
    depth: ancestor ? ancestor.depth + 1 : 1,
  };
}

/** 有序组的起始编号 = 该组首项 marker 的源码数字（CommonMark：只有首项的数字参与，
 *  后续项按位置递增）。非有序组 / 首项没有 marker 时 null。 */
function orderedStart(list: Node, doc: Text): number | null {
  const mark = list.firstChild?.getChild("ListMark");
  if (!mark) return null;
  const digits = /^(\d{1,9})/.exec(doc.sliceString(mark.from, mark.to));
  return digits ? Number(digits[1]) : null;
}

function groupItemShape(item: Node, doc: Text, context: GroupContext, index: number, start: number | null) {
  const mark = item.getChild("ListMark");
  if (!mark) return null;
  const source = doc.sliceString(mark.from, mark.to);
  const task = item.getChild("Task")?.getChild("TaskMarker");
  const ordered = /^\d/.test(source);
  const display = ordered
    ? orderedItemLabel(start ?? Number(source.replace(/[.)].*$/, "")), index)
    : bulletGlyph(context.depth);
  return {
    ordered,
    display,
    width: display.length + (task ? 3.5 : 0) + 1,
  };
}

function estimatedAncestor(list: Node, doc: Text): Group | null {
  const parent = parentList(list);
  const parentItem = list.parent;
  return parent && parentItem ? estimateGroup(parent, doc, parentItem) : null;
}

export function estimateGroup(list: Node, doc: Text, item: Node | null = list.firstChild, ancestor?: Group | null): Group | null {
  if (
    !item || item.name !== "ListItem" || item.parent?.from !== list.from ||
    list.firstChild?.from !== item.from || item.nextSibling !== null
  ) return null;
  const inherited = ancestor === undefined ? estimatedAncestor(list, doc) : ancestor;
  const context = groupContext(list, inherited);
  if (!context) return null;
  const shape = groupItemShape(item, doc, context, 1, orderedStart(list, doc));
  if (!shape) return null;
  return {
    width: shape.width,
    body: context.indent + shape.width,
    depth: context.depth,
    labels: shape.ordered ? new Map([[item.from, shape.display]]) : new Map(),
  };
}

export function createGroupScan(list: Node, doc: Text, ancestor?: Group | null): GroupScan {
  const inherited = ancestor === undefined ? estimatedAncestor(list, doc) : ancestor;
  const context = groupContext(list, inherited);
  if (!context) throw new Error("Missing ready ancestor list group");
  return {
    item: list.firstChild,
    width: 0,
    indent: context.indent,
    depth: context.depth,
    start: orderedStart(list, doc),
    index: 0,
    labels: new Map(),
  };
}

export function advanceGroupScan(scan: GroupScan, doc: Text, count: number): void {
  let remaining = count;
  while (scan.item && remaining-- > 0) {
    const item = scan.item;
    const index = scan.index + 1;
    const shape = groupItemShape(item, doc, scan, index, scan.start);
    if (shape) {
      if (shape.ordered) {
        scan.index = index;
        scan.labels.set(item.from, shape.display);
      }
      scan.width = Math.max(scan.width, shape.width);
    }
    scan.item = item.nextSibling;
  }
}

/** 组合结束后的补解析预算（目标只到提交行末，不是整篇）：
 *  - 每次同步切片目标 ≤5ms（单块不可抢占时可能略超；1MB 结构化 fixture 实测 ≤9.2ms）；
 *    未完成按 16ms 重试，1s 后降频 100ms；
 *  - 4s 后**不取消目标**，转 250ms 低频恢复直到解析覆盖提交行（destroy / 新组合 /
 *    普通编辑会收束）；只有 `syntaxTreeAvailable` 为真才认为可渲染。
 *  **不承诺一次同步调用解析完整文档**，也不把「解析完成」当作组合结束的前置条件。 */
const COMPOSITION_SETTLE = {
  stepMs: 5,
  parseChunk: 8 * 1024,
  lowFreqChunk: 64 * 1024,
  retryMs: 16,
  slowAfterMs: 1000,
  slowRetryMs: 100,
  lowFreqAfterMs: 4000,
  lowFreqRetryMs: 250,
  /** 源码形态与旧树判定冲突时，每拍推进对照解析的工作预算。
   *  这是**工作预算，不是硬耗时上限**：`advance()` 只在返回后才检查 deadline，单个不可
   *  抢占的解析块可能超出该数字（与 stepMs 同口径）。整份对照解析跨多拍推进，不设长度上限。 */
  referenceParseMs: 8,
} as const;

/** 目标行在指定树下的归属与节点链（只记节点名 / 位置，不含正文）。 */
interface TargetRead {
  kind: string;
  first: string;
  chain: string;
}

function readTarget(view: EditorView, tree: Tree, to: number): TargetRead {
  const doc = view.state.doc;
  const line = doc.lineAt(Math.min(to, doc.length));
  const render = listLineRender(tree, doc, line, lineTouchesSelection(view.state, line));
  const at = Math.min(line.from + 2, line.to);
  const names: string[] = [];
  for (let node: Node | null = tree.resolveInner(at, 1); node && names.length < 10; node = node.parent) {
    names.push(`${node.name}@${node.from}-${node.to}`);
  }
  return {
    kind: render.info?.item ? (render.info.rendered ? "list" : "lazy") : "none",
    first: String(render.info?.first ?? false),
    chain: names.join("<").slice(0, 240),
  };
}

/** 目标行源码里有 marker 且有正文：期望它渲染成 list（用于区分「该出 marker」与「源码形态」）。 */
function targetExpectsList(view: EditorView, to: number): boolean {
  const line = view.state.doc.lineAt(Math.min(to, view.state.doc.length));
  const marker = markerTextAt(line.text, line.from);
  return marker !== null && marker.contentFrom < line.to;
}

/** 有界强制推进 parse context（不 dispatch、不解析整篇）；返回推进后的 context tree。 */
function reparseParseContext(view: EditorView, to: number): Tree | null {
  const values = (view.state as unknown as { values?: unknown[] }).values ?? [];
  const lang = values.find((value) => value && typeof value === "object" && "context" in value && "tree" in value) as
    { context?: { updateViewport?(range: { from: number; to: number }): void; work?(timeout: number, upto: number): unknown; tree: Tree } } | undefined;
  const context = lang?.context;
  if (!context || typeof context.work !== "function") return null;
  try {
    context.updateViewport?.({ from: 0, to });
    context.work(5, to);
  } catch {
    return null;
  }
  return context.tree;
}

/** 按当前 doc 从零读给 markdown parser 的输入（同 Lezer StringInput 的 chunk 口径）。 */
class DocStringInput {
  readonly length: number;
  readonly lineChunks = false;
  private readonly doc: Text;
  constructor(doc: Text) { this.doc = doc; this.length = doc.length; }
  chunk(pos: number): string { return this.doc.sliceString(pos, Math.min(this.length, pos + 1024)); }
  read(from: number, to: number): string { return this.doc.sliceString(from, to); }
}

/** 跨拍推进的独立对照解析（按当前 doc 从零解析到目标行末）。
 *
 *  为什么需要从零解析：`reparseParseContext` / `ensureSyntaxTree` 都沿 parse context 走，
 *  而 context 自认已解析到目标位置时 `work()` 不会重解析——旧 list 树会原样返回（WKWebView
 *  删空残留的现场）。这里不读 context 状态，只按当前 doc 解析。
 *
 *  为什么跨拍：对照解析的长度只受文档本身限制，不设 32KB 之类的正确性边界。每拍只推进
 *  `referenceParseMs` 的工作预算（`advance()` 不可抢占，单块可能超出，见常量注释）；未完成
 *  时返回 null，调用方保留 settle 目标并与分片/低频恢复一起继续推进。不按文本形态一刀切：
 *  空列表项仍由树决定，只有对照树也不判 list 才移除 marker。 */
interface ReferenceParse {
  readonly doc: Text;
  readonly to: number;
  readonly parse: { advance(): Tree | null };
}

class ListLayout {
  /** 测量读数：[0..2] = 三档 marker 单位（「0」宽），[3] = 正文空格自然宽，[4] = `tab-size: 0` 的 tab
   *  自然宽（后两项给项内段落行的列映射，见 `measure`）。 */
  private units: readonly number[] | null = null;
  private ruler: HTMLElement | null = null;
  private observer: MutationObserver;
  private measure = () => this.view.requestMeasure({
    key: this,
    read: () => {
      const style = getComputedStyle(this.view.contentDOM);
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d")!;
      // 字体族与**三档字号比值**都必须与标记渲染用的那一份同源（change
      // typography-and-zoom / restyle-ui-tokens-v1 / M218 C3）：
      // - 族：`.cm-lp-list-marker` 的 fontFamily 是 `var(--editor-font-family)`（sans，
      //   定稿的标记族；src/preview/theme.ts），这里读的也是它。**这是字符串取值、不是
      //   CSS 引用**：改 token 名不会带着它走，所以非默认 `font_family` 下若两处不同源，
      //   标记会按旧族算宽、与正文对不齐（REVIEW.md 「同一语义两处真源」条的第二种形态：一处是 CSS
      //   引用、一处是 JS 取值）。
      // - 字号比值：标记字号逐级递减 13.5 / 13 / 12.5（正文锚 15px），比值表
      //   MARKER_FONT_RATIOS 与 theme.ts 的 `.cm-lp-list-marker-d1/-d2/-d3` 是同一组
      //   比值的两个写值：改一处必须改另一处，否则测量宽度与渲染宽度分叉，悬挂缩进
      //   逐级错位。这里量的是「0」在各档**标记渲染字号**下的宽度（数字在 sans 下
      //   等宽——标记带了 tabular-nums，逐级一个单位宽）。
      // 族取值点同时受视觉场景钉住（typography.spec.ts）：口径是 canvas 拿到的族串 =
      // token **原文**（自定义属性 getPropertyValue 返回 var() 代入后的未归一字面量）；
      // 它与标记的**计算** fontFamily 不是同一形态——sans 栈经 Chromium 归一
      //（BlinkMacSystemFont → "system-ui"）后与原文分叉，mono 栈无别名时恰好相等。
      // 场景侧分别钉：canvasFonts 断言钉原文串，listMarkerFontFamily 断言钉归一形态。
      const family = style.getPropertyValue(EDITOR_FONT_FAMILY_TOKEN);
      const base = parseFloat(style.fontSize);
      const units = MARKER_FONT_RATIOS.map((ratio) => {
        context.font = `${base * ratio}px ${family}`;
        return context.measureText("0").width;
      });
      // 项内段落行行首空白的自然宽（合同 docs/specs/lists.md L1；change
      // show-list-leading-whitespace-dec12）：间隙 = 目标宽 − 自然宽，自然宽 MUST 在页面里实测——
      // canvas 的空格宽比 DOM 排版宽约 0.2px（15px 正文：3.984 vs 3.7875，WKWebView 探针实测），
      // 6 个空格累计 1.2px；`tab-size: 0` 的 tab 在 chromium 宽 0、WebKit 约 4px，同样实测。
      // 量具在构造时挂到 scrollDOM 下（不在 contentDOM 里，CM 的 MutationObserver 看不见）；read 段
      // 只读——字体签名与量具不一致时由 write 段同步量具字体并重测，不在 read 段写 DOM（评审 r1 P3-4）。
      const font = WHITESPACE_FONT_PROPS.map((prop) => style[prop]);
      const ruler = this.ruler;
      const spans = ruler ? (Array.from(ruler.children) as HTMLElement[]) : [];
      const natural = spans.length === 4
        ? spans.map((span) => span.getBoundingClientRect().width / WHITESPACE_RULER_COUNT)
        : [NaN, NaN, NaN, NaN];
      return { units: [...units, ...natural], font };
    },
    write: ({ units: read, font }) => queueMicrotask(() => {
      if (this.destroyed) return;
      const ruler = this.ruler;
      let value = read;
      if (ruler && WHITESPACE_FONT_PROPS.some((prop, i) => ruler.style[prop] !== font[i])) {
        // 量具字体与正文不一致（只在启动与字体 / 主题变化时发生）：同步字体后**同一拍**重读两个自然宽，
        // 不再另排一轮 requestMeasure——多一轮 rAF 会让首批 marker 装饰（units 就绪才产出）晚一帧出现，
        // CI 慢帧下 editor-transition-matrix 的 list-marker 格「marker 必须至少 1 个」因此判红
        // （change fix-list-marker-ci-timing-dec13；rAF 延迟 8ms 即可复现，修前 b31fdba6 判红、fa82d258 绿）。
        // 这里在 microtask 里（CM 测量周期之外）读一次布局，只付一次强制 reflow。
        WHITESPACE_FONT_PROPS.forEach((prop, i) => { ruler.style[prop] = font[i]; });
        const spans = Array.from(ruler.children) as HTMLElement[];
        value = [
          ...read.slice(0, MARKER_FONT_RATIOS.length),
          ...[0, 1, 2, 3].map((i) => (spans[i] ? spans[i].getBoundingClientRect().width / WHITESPACE_RULER_COUNT : NaN)),
        ];
      }
      const changed = this.units === null || value.some((v, i) => Math.abs(v - (this.units?.[i] ?? 0)) > .01);
      if (changed) this.view.dispatch({ effects: measured.of(value) });
    }),
  });
  decorations: DecorationSet = Decoration.none;
  private tree: ReturnType<typeof syntaxTree>;
  private groups = new Map<number, Group>();
  /** 编辑后待重扫确认的陈旧组（key 与 groups 同步映射）；重扫登记后即移除。 */
  private stale = new Set<number>();
  private scans = new Map<number, GroupScan>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending = false;
  private destroyed = false;
  /** compositionend 恢复链：目标行末、起点时刻、重试定时器。 */
  private settleTo: number | null = null;
  private settleStarted = 0;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  /** 恢复链拿到的 context tree（可能比 state 快照新）；同一 doc 的非 doc 更新沿用它 build。 */
  private settledTree: Tree | null = null;
  private settledTreeDoc: Text | null = null;
  /** 保留 settledTree 时对应的收束目标（行末）；非文档更新用它重跑 reconciliation。 */
  private settledTreeTo: number | null = null;
  /** 跨拍推进的独立对照解析（doc / 目标位置变化即重建）。 */
  private referenceParse: ReferenceParse | null = null;
  /** 对照解析无法建立 / 推进（无 parser、parser 抛错）：这是异常路径，不是长度边界；
   *  置位后退回原树判定并允许收束，避免 settle 链空转。 */
  private referenceFailed = false;

  private view: EditorView;

  constructor(view: EditorView) {
    this.view = view;
    this.tree = syntaxTree(view.state);
    this.observer = new MutationObserver(this.measure);
    this.observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });
    document.fonts.addEventListener("loadingdone", this.measure);
    this.createWhitespaceRuler();
    this.measure();
    this.build(view);
  }

  /** 行首空白自然宽的量具（构造时创建、随插件销毁）：两段各 `WHITESPACE_RULER_COUNT` 个空格 /
   *  `tab-size: 0` 的 tab。 */
  private createWhitespaceRuler(): void {
    const ruler = document.createElement("span");
    ruler.className = "cm-lp-ws-ruler";
    ruler.setAttribute("aria-hidden", "true");
    ruler.style.cssText = "position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;white-space:pre;letter-spacing:normal;word-spacing:normal";
    // 与渲染同一上下文：每个空白字符夹在零宽 inline-block 之间（渲染时它两侧是间隙 widget），量到的是
    // 它作为独立行内盒、经布局单位取整后的真实前进宽度——否则「20 个连续空格的平均宽」与逐盒取整后的
    // 宽度差几十分之一像素，k 个字符累计超过 0.1px（评审 r1 后 chromium 实测）。
    // 后两段按 callout 正文字号量（`--lp-callout-font-size`，theme.ts 的单一写值）：callout 里的行首空白按该行字号
    // 排版，间隙要扣的是那个字号下的自然宽（change show-quote-leading-whitespace-dec13）。
    for (const [text, tabSize, callout] of [[" ", "", false], ["\t", "0", false], [" ", "", true], ["\t", "0", true]] as const) {
      const span = document.createElement("span");
      if (tabSize) span.style.tabSize = tabSize;
      if (callout) span.style.fontSize = "var(--lp-callout-font-size)";
      for (let i = 0; i < WHITESPACE_RULER_COUNT; i++) {
        const gap = document.createElement("span");
        gap.style.cssText = "display:inline-block;width:0;height:0";
        span.append(gap, text);
      }
      ruler.appendChild(span);
    }
    this.view.scrollDOM.appendChild(ruler);
    this.ruler = ruler;
  }

  destroy() {
    this.destroyed = true;
    this.ruler?.remove();
    this.referenceParse = null;
    clearTimeout(this.timer);
    clearTimeout(this.settleTimer);
    this.observer.disconnect();
    document.fonts.removeEventListener("loadingdone", this.measure);
  }

  update(update: ViewUpdate) {
    const tree = syntaxTree(update.state);
    let resized = false;
    let settleAt: number | null = null;
    // 显露门控（活动无空格真空项 S1、setext 隔离）是「判据选区」（reveal-gate，M259 按压快照）——
    // 按压窗口开 / 关本身不改选区，不触发重建会让冻结那一帧的门控判错。
    let pointerMoved = false;
    for (const tr of update.transactions) for (const effect of tr.effects) {
      if (effect.is(measured)) { this.units = effect.value; resized = true; }
      if (effect.is(metadataReady)) resized = true;
      if (effect.is(pointerPressFrame)) pointerMoved = true;
      if (effect.is(compositionSettled)) {
        settleAt = effect.value;
      }
    }
    if (update.docChanged) {
      // ViewPlugin 的 decorations provider 不做自动映射；组合期即使跳过 build，已有
      // line/replace 区间也必须随变更移动，否则后续项的 marker 会暂时覆盖旧坐标。
      this.decorations = this.decorations.map(update.changes);
      // 编辑不清掉已发布的组：键位经 changes 映射后旧宽度先顶着渲染，stale
      // 驱动后台重扫，只有宽度真变了才 publish 重建（见 schedule）。直接清空
      // 会让每次击键掉装饰 ≥16ms，列表文字左右抖动（桌面验收缺陷）。
      // labels 的键（item.from）随组键一起映射：陈旧编号先顶着（插项导致的
      // 错号最多存留一个重扫周期），重扫 publish 后归零。
      const remapped = new Map<number, Group>();
      for (const [from, group] of this.groups) {
        const labels = new Map<number, string>();
        for (const [itemFrom, label] of group.labels) labels.set(update.changes.mapPos(itemFrom, 1), label);
        remapped.set(update.changes.mapPos(from, 1), { ...group, labels });
      }
      this.groups = remapped;
      this.stale = new Set(remapped.keys());
      this.scans.clear();
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (!update.docChanged && this.settledTree !== null && this.settledTreeDoc === update.state.doc) {
      // 非文档更新也要 reconciliation：state 字段树可能已经同步到收束目标之后。复用前把
      // 保留树装回 this.tree 并重跑既有的 retainSettledTree 判定——state 已覆盖收束目标且
      // 判定一致时它会清空保留、改用当前 state 树；仍有分歧才继续保留。
      this.tree = this.settledTree;
      if (this.settledTreeTo !== null) this.retainSettledTree(update.view, this.settledTreeTo);
      if (this.settledTree === null) this.tree = tree;
    } else {
      this.tree = tree;
      if (update.docChanged) {
        this.settledTree = null;
        this.settledTreeDoc = null;
        this.settledTreeTo = null;
        this.referenceParse = null;
        this.referenceFailed = false;
      }
    }
    // 新组合开始或组合后的普通编辑会改变目标行；旧恢复链就此收束，避免拿过期行末
    // 继续补解析。组合结束那一笔自身常带 docChanged，不能在这里取消（settleAt 已置）。
    if (update.view.compositionStarted || (update.docChanged && settleAt === null)) this.cancelSettle();
    if (settleAt !== null) {
      this.beginSettle(update.view, settleAt);
      return;
    }
    // 注意：geometryChanged 刻意不是测量触发点。标记宽度只依赖字体族/字号
    //（documentElement 的 style/class 经 MutationObserver、字体就绪经
    // document.fonts loadingdone、初始值经构造时的 measure——typography.ts 的字体
    // token 就写在 documentElement.style 上），窗口 resize / 主题切换都不改变它们。
    // 挂 geometryChanged 的反例（M222 回归 3 探针实证）：⌘A→↓ 的滚动校正环路每个
    // pass 都 geometryChanged → 每 pass 再排一次 requestMeasure → 测量环路被洪峰
    // 打断（CM 的 "Measure loop restarted more than 5 times"），scrollTarget 的末次
    // 校正跑不完，无 fm 长文档的 ↓ 揭示不足（cursor-motion.spec.ts:84）。
    // 组合期保持进入组合前的 DOM 形态。尤其段落后 `- ` 输入首字符时，不能一边让
    // 输入法持有原始文本节点，一边插入 marker widget；compositionend 再统一重建。
    if (!update.view.compositionStarted &&
        (resized || update.docChanged || tree !== syntaxTree(update.startState) || update.viewportChanged || update.selectionSet || pointerMoved)) {
      this.build(update.view);
    }
  }

  /** compositionend 恢复链：只对提交行末做有界补解析与重建。
   *
   *  为什么不在这里同步 `forceParsing(doc.length)`：上游只保证「最多工作 N ms」并返回
   *  是否到达目标；忽略返回值等于把「解析完」写成未经验证的结论，1MB 文档上还会把整篇
   *  解析塞进组合结束这一拍。这里改成分片推进：每次 ≤5ms，未完成按 16ms（1s 后 100ms）
   *  重试，4s 后转 250ms 低频恢复直到覆盖提交行（不取消目标）；只有
   *  `syntaxTreeAvailable` 为真且 state/本地树覆盖目标才认为可渲染。
   *
   *  第一拍必须异步：本方法由 `update()` 调用，而 `forceParsing` 成功时会
   *  `view.dispatch({})`；在 EditorView.update 进行中 dispatch 会被 CM 拒绝
   *  （"Calls to EditorView.update are not allowed while an update is in progress"），
   *  插件随之崩溃、整段列表装饰消失（1MB 恢复用例钉出的现场）。 */
  private beginSettle(view: EditorView, pos: number): void {
    const doc = view.state.doc;
    const at = Math.max(0, Math.min(pos, doc.length));
    this.settleTo = Math.min(doc.length, doc.lineAt(at).to);
    this.settleStarted = performance.now();
    if (this.settleTimer !== undefined) {
      clearTimeout(this.settleTimer);
      this.settleTimer = undefined;
    }
    this.settleTimer = setTimeout(() => this.settleStep(view), 0);
  }

  private cancelSettle(): void {
    this.settleTo = null;
    this.referenceParse = null;
    if (this.settleTimer !== undefined) {
      clearTimeout(this.settleTimer);
      this.settleTimer = undefined;
    }
  }

  /** 收束时发布最后一拍 build。`settleStep` 由 timer 调用，不在 `EditorView.update()`
   *  内——只改 `this.decorations` 不会让 CM 重绘插件装饰；若此后没有别的 update（解析树
   *  已同步、组合 flush 也没有残留），旧 marker 会永久留在 DOM（2026-11-21 重复跑复现：
   *  树已正确、build 已跑，DOM 仍停在旧装饰）。这里补一拍 metadataReady
   *  更新，让刚算出的装饰真正上屏。 */
  private publishSettled(view: EditorView, to: number): void {
    this.cancelSettle();
    view.dispatch({ effects: metadataReady.of(null) });
  }

  /** 收束用的树与冲突状态。`unresolved` = 源码已不期望 list，但现有树仍判 list，且对照
   *  解析尚未覆盖到目标行——调用方 MUST NOT 收束，须保留 settle 目标继续推进（长文档不设
   *  正确性边界；32KB 之类的长度上限会把旧树判定写回并永久残留 marker）。 */
  private treeForSource(
    view: EditorView,
    to: number,
    expectsList: boolean,
    candidate: Tree,
  ): { tree: Tree; unresolved: boolean } {
    if (expectsList || readTarget(view, candidate, to).kind !== "list") return { tree: candidate, unresolved: false };
    // 对照解析已在推进时不再重复推进 context：每拍 5ms 的 work 对旧树没有帮助。
    const pending = this.referenceParse !== null && this.referenceParse.doc === view.state.doc && this.referenceParse.to === to;
    const advanced = pending ? null : reparseParseContext(view, to);
    if (advanced && readTarget(view, advanced, to).kind !== "list") return { tree: advanced, unresolved: false };
    const reference = this.advanceReferenceTree(view, to);
    if (reference) return { tree: reference, unresolved: false };
    // 解析器无法建立 / 推进是异常路径（不是长度边界）：退回原树判定，不空转 settle 链。
    if (this.referenceFailed) return { tree: advanced ?? candidate, unresolved: false };
    return { tree: advanced ?? candidate, unresolved: true };
  }

  /** 推进（必要时新建）对照解析，最多花 `referenceParseMs` 工作预算；未完成返回 null。
   *  `parse.advance()` 只在返回后检查 deadline——预算是工作上限而非硬耗时上限，单个不可
   *  抢占的解析块可能超出。整份对照解析跨多拍推进，文档/目标位置变化即重建。 */
  private advanceReferenceTree(view: EditorView, to: number): Tree | null {
    if (this.referenceFailed) return null;
    let state = this.referenceParse;
    if (!state || state.doc !== view.state.doc || state.to !== to) {
      const parser = view.state.facet(language)?.parser;
      if (!parser) {
        this.referenceFailed = true;
        return null;
      }
      try {
        const parse = parser.startParse(new DocStringInput(view.state.doc), []);
        parse.stopAt(to);
        state = { doc: view.state.doc, to, parse };
        this.referenceParse = state;
      } catch {
        this.referenceFailed = true;
        return null;
      }
    }
    if (!state) return null;
    const deadline = performance.now() + COMPOSITION_SETTLE.referenceParseMs;
    for (;;) {
      try {
        const tree = state.parse.advance();
        if (tree) {
          this.referenceParse = null;
          return tree;
        }
      } catch {
        this.referenceParse = null;
        this.referenceFailed = true;
        return null;
      }
      if (performance.now() > deadline) return null;
    }
  }

  /** settle 链的重试间隔（与分片解析分支同一阶梯）。 */
  private settleRetryDelay(): number {
    const elapsed = performance.now() - this.settleStarted;
    return elapsed < COMPOSITION_SETTLE.slowAfterMs
      ? COMPOSITION_SETTLE.retryMs
      : elapsed < COMPOSITION_SETTLE.lowFreqAfterMs
        ? COMPOSITION_SETTLE.slowRetryMs
        : COMPOSITION_SETTLE.lowFreqRetryMs;
  }

  /** 旧树只在「最终判定与 state 树判定不一致」时保留：这是 context 领先 / state 快照落后
   *  的真实分歧，后续非文档更新（metadata / selection）需要沿用它。两者一致时清除——
   *  否则一次收束留下的旧树会压过之后同步好的 state 树（P2-2 的复用通道）。
   *
   *  state 字段树未解析到目标行（`tree.length < to`）时，它对目标行的判定是「未知」而不是
   *  结论——长文档删空后 state 树常停在中途，若把它的 `none` 当成与对照树一致，就会在
   *  `publishSettled` 的更新里丢掉刚算出的对照树，旧 marker 再次留下。此时无条件保留。 */
  private retainSettledTree(view: EditorView, to: number): void {
    const stateTree = syntaxTree(view.state);
    if (stateTree.length < to) {
      this.settledTree = this.tree;
      this.settledTreeDoc = view.state.doc;
      this.settledTreeTo = to;
      return;
    }
    const stateRead = readTarget(view, stateTree, to);
    const settledRead = readTarget(view, this.tree, to);
    if (stateRead.kind === settledRead.kind) {
      this.settledTree = null;
      this.settledTreeDoc = null;
      this.settledTreeTo = null;
      return;
    }
    this.settledTree = this.tree;
    this.settledTreeDoc = view.state.doc;
    this.settledTreeTo = to;
  }

  private settleStep(view: EditorView): void {
    if (this.settleTimer !== undefined) {
      clearTimeout(this.settleTimer);
      this.settleTimer = undefined;
    }
    if (this.destroyed || this.settleTo === null) return;
    // 组合态尚未归位（DOM 事件顺序可能让自定义 handler 先于 CM 的 compositionend
    // observer 运行）：延后一拍重试，不丢目标。真出现新组合时，compositionend 会用
    // 新目标替换本链。
    if (view.compositionStarted) {
      this.settleTimer = setTimeout(() => this.settleStep(view), COMPOSITION_SETTLE.slowRetryMs);
      return;
    }
    const to = Math.min(view.state.doc.length, this.settleTo);
    if (syntaxTreeAvailable(view.state, to)) {
      // 优先用 ensureSyntaxTree 返回的 parse.context.tree：state 字段快照可能内容仍旧
      // （WKWebView 实测长度相同、判定为 none）。state 同步只作后续维护，不是 marker
      // 恢复的前置。
      const contextTree = ensureSyntaxTree(view.state, to, 0);
      const expectsList = targetExpectsList(view, to);
      const resolved = this.treeForSource(view, to, expectsList, contextTree ?? syntaxTree(view.state));
      this.tree = resolved.tree;
      if (resolved.unresolved) {
        // 旧树仍判 list 而源码已不期望 list：对照解析未覆盖到目标行，不得按旧树 build
        // 并 publishSettled 收束（那会把旧判定写回并永久残留 marker）。
        this.settleTimer = setTimeout(() => this.settleStep(view), this.settleRetryDelay());
        return;
      }
      const read = readTarget(view, this.tree, to);
      this.build(view);
      if (read.kind === "list") {
        // 只有最终判定与 state 快照分歧（context 领先 / state 落后）时才保留这份树；
        // 两者都 list 时保留陈旧树会阻止后续 reparse 纠正（删除后 marker 残留）。
        this.retainSettledTree(view, to);
        this.publishSettled(view, to);
        return;
      }
      if (!expectsList) {
        // 源码形态（空 marker / setext）不期望 marker：收束。treeForSource 已排除「旧树
        // 判 list」这一条；若 state 仍落后于当前源码，保留这份判定给后续非文档更新。
        this.retainSettledTree(view, to);
        this.publishSettled(view, to);
        return;
      }
      // 期望 list 但当前树判不成：有界推进一次 parse context，不空 dispatch。
      const reparsed = reparseParseContext(view, to);
      if (reparsed) {
        this.tree = reparsed;
        const reread = readTarget(view, reparsed, to);
        this.build(view);
        if (reread.kind === "list") {
          this.retainSettledTree(view, to);
          this.publishSettled(view, to);
          return;
        }
      }
      this.settleTimer = setTimeout(() => this.settleStep(view), COMPOSITION_SETTLE.lowFreqRetryMs);
      return;
    }
    const elapsed = performance.now() - this.settleStarted;
    // 每次只把解析目标推进一个有界分片，而不是「剩余多少解多少」：1.25MB 文档上一次
    // forceParsing(to=doc 末尾) 实测会占 80ms+；且 forceParsing 成功时会顺带
    // `view.dispatch({})`，1MB+ 上那次全量 update 实测再占 47ms。分片后每拍推进
    // 8KB（低频期 64KB），用 ensureSyntaxTree 直接取树、不触发全量 update。
    const treeLength = syntaxTree(view.state).length;
    const chunk = elapsed >= COMPOSITION_SETTLE.lowFreqAfterMs
      ? COMPOSITION_SETTLE.lowFreqChunk
      : COMPOSITION_SETTLE.parseChunk;
    const parseTo = Math.min(to, treeLength + chunk);
    // 用 ensureSyntaxTree 推进解析上下文并直接取树，避免 forceParsing 成功时的
    // `view.dispatch({})`：在 1MB+ 文档上那次全量 update 实测占 40ms+。状态字段由
    // 后台 parse worker 照常同步；本拍的 build 用刚返回的树即可。
    this.tree = ensureSyntaxTree(view.state, parseTo, COMPOSITION_SETTLE.stepMs) ?? syntaxTree(view.state);
    this.build(view);
    if (syntaxTreeAvailable(view.state, to)) {
      // 同 available 分支：优先用 context tree，state 快照只作后续维护。
      const contextTree = ensureSyntaxTree(view.state, to, 0) ?? this.tree;
      const expectsList = targetExpectsList(view, to);
      const resolved = this.treeForSource(view, to, expectsList, contextTree);
      this.tree = resolved.tree;
      if (resolved.unresolved) {
        this.settleTimer = setTimeout(() => this.settleStep(view), this.settleRetryDelay());
        return;
      }
      const read = readTarget(view, this.tree, to);
      this.build(view);
      if (read.kind === "list") {
        this.retainSettledTree(view, to);
        this.publishSettled(view, to);
        return;
      }
      if (!expectsList) {
        this.retainSettledTree(view, to);
        this.publishSettled(view, to);
        return;
      }
      const reparsed = reparseParseContext(view, to);
      if (reparsed) {
        this.tree = reparsed;
        const reread = readTarget(view, reparsed, to);
        this.build(view);
        if (reread.kind === "list") {
          this.retainSettledTree(view, to);
          this.publishSettled(view, to);
          return;
        }
      }
      this.settleTimer = setTimeout(() => this.settleStep(view), COMPOSITION_SETTLE.lowFreqRetryMs);
      return;
    }
    // 4s 后转低频恢复而不是取消：解析器可能被中断，目标必须保留到覆盖提交行为止；
    // 每次仍只推进一个有界分片，destroy / 新组合 / 普通编辑会收束本链。
    this.settleTimer = setTimeout(() => this.settleStep(view), this.settleRetryDelay());
  }

  private schedule() {
    if (this.timer !== undefined || (!this.pending && !this.scans.size) || this.destroyed) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.destroyed) return;
      if (this.view.compositionStarted) {
        this.pending = true;
        return;
      }
      if (this.scans.size) {
        const deadline = performance.now() + 3;
        let remaining = 512;
        let published = false;
        for (const [from, scan] of this.scans) {
          while (scan.item && remaining > 0 && performance.now() < deadline) {
            advanceGroupScan(scan, this.view.state.doc, 1);
            remaining--;
          }
          if (!scan.item) {
            const next: Group = { width: scan.width, body: scan.indent + scan.width, depth: scan.depth, labels: scan.labels };
            const previous = this.groups.get(from);
            this.groups.set(from, next);
            this.scans.delete(from);
            // 重扫结果与已发布值一致不触发重建：陈旧组顶渲染期间宽度本就正确，
            // 一致时还 dispatch 会多一轮无变化的全量 build。labels 必须参与比较：
            // 插项只改编号不改宽度时，靠它把新编号发布出去。
            if (!previous || previous.width !== next.width || previous.body !== next.body || !labelsEqual(previous.labels, next.labels)) published = true;
          }
          if (remaining <= 0 || performance.now() >= deadline) break;
        }
        if (published) this.view.dispatch({ effects: metadataReady.of(null) });
      } else {
        const target = Math.min(this.view.state.doc.length, syntaxTree(this.view.state).length + 16384);
        forceParsing(this.view, target, 5);
        this.build(this.view);
      }
      this.schedule();
    }, 16);
  }

  private complete(list: Node, state: EditorState) {
    if (syntaxTreeAvailable(state, state.doc.length)) return true;
    for (let node: Node | null = list; node; node = node.parent) {
      if (node.nextSibling && syntaxTreeAvailable(state, node.nextSibling.to)) return true;
    }
    return false;
  }

  private group(list: Node, state: EditorState, item: Node): Group | null {
    const cached = this.groups.get(list.from);
    if (cached) {
      // 陈旧组先用旧宽度渲染（不掉装饰 = 不抖动），同时登记后台重扫；树不完整
      // 或祖先未就绪时保留 stale，下一轮 build 重试。
      if (this.stale.has(list.from) && this.complete(list, state) && this.enqueue(list, state)) this.stale.delete(list.from);
      return cached;
    }
    if (!this.complete(list, state)) { this.pending = true; return null; }
    this.pending = true;
    this.enqueue(list, state);
    // 组合收束 / 保留树期间沿用扫描判定，不让源码形态估算抢跑恢复合同。
    if (this.settleTo !== null || this.settledTree !== null || this.tree.length < item.to) return null;
    const parent = parentList(list);
    const ancestor = parent ? this.groups.get(parent.from) : null;
    return estimateGroup(list, state.doc, item, ancestor);
  }

  /** 登记一个组的宽度扫描；祖先组未就绪或陈旧（嵌套列表）时不登记，返回 false。 */
  private enqueue(list: Node, state: EditorState): boolean {
    if (this.scans.has(list.from)) return true;
    const parent = parentList(list);
    // 祖先 cached body 未确认（stale 或重扫已登记未完成）时，用它登记 indent
    // 会让子组在祖先 publish 后错位且不自愈；视为未就绪，pending 保活等下一轮
    // build 重试。两处都要查：stale 在祖先扫描登记时即摘除，而 body 要等扫描
    // 完成才更新——同一轮 build 里祖先行先于子行处理，仅查 stale 会漏。
    const ancestorReady = parent === null || (!this.stale.has(parent.from) && !this.scans.has(parent.from));
    const parentItem = list.parent;
    const ancestor: Group | null = parent && parentItem ? this.group(parent, state, parentItem) : null;
    if ((parent !== null && ancestor === null) || !ancestorReady) { this.pending = true; return false; }
    this.scans.set(list.from, createGroupScan(list, state.doc, ancestor));
    this.pending = true;
    return true;
  }

  /** 列表项里的引用 / callout 行：写出每段的项正文列像素值 `--lp-ctx<k>`（第 k 层竖线之前那一段
   *  最内的列表项），livePreview 的 quoteLineDecoration 按同一份 `containerChainAt` 引用这些变量
   *  合成竖线位置与行盒 margin（change fix-quote-nesting-layout-dec08）。像素值 = 该项所在组的
   *  `body × unit`，与该项真续行的内容列同一份写值；组未就绪时不写（变量 fallback 0，就绪后
   *  下一次 build 收敛）。 */
  private containerOffsets(view: EditorView, line: Line, decorations: Range<Decoration>[]): void {
    const style = this.containerCtxStyle(view, line);
    if (style !== "") decorations.push(Decoration.line({ attributes: { style } }).range(line.from));
  }

  /** 同一份 `--lp-ctx<k>` 写值给块级容器包装用（change fix-container-block-geometry-dec09）：容器里的
   *  代码块 / 表格 / 块级公式由 livePreview 的 BlockWrapper 平移，包装元素不是行、拿不到行装饰上的
   *  变量，因此按块首行向本插件取同一份像素值（`body × unit`），MUST NOT 另算一份。 */
  containerCtxStyle(view: EditorView, line: Line, includeTail = false): string {
    if (!this.units) return "";
    const chain = containerChainAt(this.tree, line);
    const style: string[] = [];
    const px = (item: Node | null, k: number) => {
      if (!item?.parent) return;
      const group = this.group(item.parent, view.state, item);
      if (!group) return;
      // 按布局单位量化（change show-quote-leading-whitespace-dec13）：列带装饰的项缩进按 q(X(j)) 补宽，竖线 / margin /
      // 负首行缩进读同一份量化值，两者逐值相等——否则 WebKit 把差出的 −0.002px 当作文本 run 的负偏移截成 −1px。
      style.push(`--lp-ctx${k}:${layoutUnit(group.body * this.units![Math.min(group.depth, 3) - 1])}px`);
    };
    chain.items.forEach(px);
    // 块级包装另要最内层引用之内那一个列表项的项正文列（层号 = 引用层数，紧接在各层之后）。
    if (includeTail) px(chain.tail, chain.quotes.length);
    return style.join(";");
  }

  /** 项内段落行的列映射装饰（合同 docs/specs/lists.md L1）：第 j 列边界的 x = X(j)（`itemColumnX`）。
   *
   *  手段（评审 r1 P1-1 / P2-2 之后）：行首空白字符本身**不加任何字距样式**、按自然宽排版；每个字符两侧
   *  各插一个零长度、不可编辑的间隙 widget（`WhitespaceGap`），两半间隙之和 = 该字符的目标宽 − 实测自然宽。
   *  tab 另加 `tab-size: 0`，自然宽按实测扣除（chromium 0、WebKit 约 4px），其宽度因此与 CSS tab 停位
   *  原点无关——停位从块容器的内容边量，悬挂缩进把内容边推到 X(c)，长度型 `tab-size` 在 tab 后还有空白
   *  时必然错位（评审 r1 的复现）。间隙分在字符两侧，点击落在左半落到左边界、右半落到右边界（与普通
   *  字符的就近口径一致）；它不可编辑，浏览器把新键入 / IME 候选写进它**之后**的文本节点，不会写进
   *  带样式的节点——候选按自然宽显示（P2-2）。行装饰写 `--lp-ws-indent = X(c)`，CSS 用「内距 + 负首行
   *  缩进」悬挂，软折行的后续屏行落在 X(c)。 */
  private indentDecorations(
    doc: Text,
    line: Line,
    indent: { from: number; to: number },
    item: Node,
    body: number,
    unit: number,
    decorations: Range<Decoration>[],
    columns: { start: number; origin: number } = { start: 0, origin: 0 },
    callout = false,
  ): void {
    // k 取该项在所在容器里的正文起点列（顶层项即 itemBodyColumn；引用里的项减去 marker 行的容器前缀列，
    // change show-quote-leading-whitespace-dec13）。
    const k = itemBandColumn(this.tree, doc, item) ?? 0;
    const x = (column: number) => itemColumnX(column, k, body, unit);
    const end = this.mapWhitespace(doc, indent.from, indent.to, columns.start, columns.origin, x, null, decorations, callout);
    decorations.push(Decoration.line({ class: "cm-lp-list-ws", attributes: { style: `--lp-ws-indent:${layoutUnit(x(end.column))}px` } }).range(line.from));
  }

  /** 把 [from, to) 的空白按列映射 x(j) 画出：字符按自然宽排版，两侧各插一个定宽间隙补到目标列宽（L1 (e) 的手段）。
   *  `startCol` 是区间起点的绝对列（tab 按 4 列制表位从行首展开），映射列 = 绝对列 − `origin`（不小于 0）；
   *  `cap` 非 null 时映射列不超过它（列表项带：tab 横跨带边界时越界的列不另显示）。宽度按布局单位（1/64px，
   *  chromium 与 WebKit 的 LayoutUnit）量化：每个列边界落在 q(X(j))，误差不随字符数累计（≤ 1/128px）；自然宽取
   *  量具在同一上下文里量到的逐盒宽度。返回末端的映射列与 x。 */
  private mapWhitespace(
    doc: Text,
    from: number,
    to: number,
    startCol: number,
    origin: number,
    x: (column: number) => number,
    cap: number | null,
    decorations: Range<Decoration>[],
    callout = false,
  ): { column: number; x: number } {
    const units = this.units!;
    const space = units[callout ? 5 : 3];
    const tab = units[callout ? 6 : 4];
    const text = doc.sliceString(from, to);
    const q = layoutUnit;
    const rel = (column: number) => {
      const r = Math.max(0, column - origin);
      return cap === null ? r : Math.min(r, cap);
    };
    let abs = startCol;
    let at = q(x(rel(abs)));
    for (let i = 0; i < text.length; i++) {
      const pos = from + i;
      const isTab = text[i] === "\t";
      const span = isTab ? tabWidthAt(abs) : 1;
      const startRel = rel(abs);
      const end = q(x(rel(abs + span)));
      const natural = isTab ? tab : space;
      const extra = Math.max(0, end - at - natural);
      // 两半间隙都落在布局单位上：前半向下取、后半向上取（inline-block 宽度会被布局截到 1/64px，
      // 不在格上的后半会被截短，自然宽不在格上时——callout 字号、WKWebView 正文——累计少一截，
      // 列边界落在目标左侧；WebKit 再把文本 run 的负偏移截成 −1px）。`at` 记实际落点，下一个字符据此修正，
      // 末端至多比目标多 1/64px（change show-quote-leading-whitespace-dec13）。
      const lead = Math.floor((extra / 2) * 64) / 64;
      const trail = Math.max(0, Math.ceil((extra - lead) * 64) / 64);
      decorations.push(Decoration.widget({ widget: new WhitespaceGap(lead, true, startRel), side: 1 }).range(pos));
      if (isTab) decorations.push(Decoration.mark({ class: "cm-lp-ws-tab" }).range(pos, pos + 1));
      abs += span;
      decorations.push(Decoration.widget({ widget: new WhitespaceGap(trail, false, rel(abs)), side: -1 }).range(pos + 1));
      at = at + lead + natural + trail;
    }
    return { column: rel(abs), x: at };
  }

  /** 容器链行的列带（change show-quote-leading-whitespace-dec13；合同 editor-live-preview「引用与 callout 容器链里的
   *  行首空白可见与列带几何」）：列表项里的引用 / callout 行与其 lazy 续行，`>` 之前（或 lazy 停止处之前）的项缩进
   *  保持可见，按该项的 X(j) 画在列表项带里、补到项正文列 B；每层引用带（竖线 + 内距）由 `>` 之前的定宽间隙承担；
   *  行级 `cm-lp-quote-pull` 用负首行缩进把首屏行拉回容器左缘（行盒的 margin / 竖线 / 内距不动，软折行屏行仍落在
   *  内容左缘，竖线位置与修订前相同）。只在本行有被列表项吃掉的空白时启用——没有时（`- a` / `  > b` 下的 `c`）
   *  维持修订前渲染。项首行、只含空白的行、代码块 / 表格 / HTML 块与块级公式里的行不在内。任一层组未就绪则整行
   *  不装饰（下一次 build 收敛），避免半套间隙。 */
  private containerBandDecorations(view: EditorView, line: Line, decorations: Range<Decoration>[]): void {
    if (!this.units) return;
    const doc = view.state.doc;
    const segs: ContainerLine | null = containerLineSegments(doc, this.tree, line, (item) => itemBandColumn(this.tree, doc, item));
    if (!segs) return;
    const items = segs.segments.filter((seg) => seg.kind === "item");
    if (!items.some((seg) => seg.to > seg.from)) return;
    const last = segs.segments[segs.segments.length - 1];
    const textFrom = last ? last.to : line.from;
    if (textFrom >= line.to) return;
    // 非段落块行（代码块 / 表格 / HTML 块 / 块级公式 / ATX 与 setext 标题 / 分隔线）不进列带：与渲染层保留隐藏的判据是同一份（containers.ts）。
    if (isContainerBlockLine(view.state, this.tree, line)) return;
    const local: Range<Decoration>[] = [];
    const quotes = segs.chain.quotes;
    const callout = detectCallout(doc, quotes[quotes.length - 1]) !== null;
    for (const seg of items) {
      const item = seg.item!;
      const group = item.parent ? this.group(item.parent, view.state, item) : null;
      if (!group) return;
      const unit = this.units[Math.min(group.depth, 3) - 1];
      const body = layoutUnit(group.body * unit);
      const x = (column: number) => itemColumnX(column, seg.bodyCol, body, unit);
      const end = this.mapWhitespace(doc, seg.from, seg.to, seg.startCol, seg.originCol, x, seg.bodyCol, local, callout);
      if (end.x < body - 1e-3) local.push(Decoration.widget({ widget: new WhitespaceGap(body - end.x, false, seg.bodyCol), side: -1 }).range(seg.to));
    }
    for (const band of segs.bands) {
      const quote = segs.chain.quotes[band.layer];
      const inset = detectCallout(doc, quote) ? "var(--lp-inset-callout)" : "var(--lp-inset-quote)";
      local.push(Decoration.widget({ widget: new WhitespaceGap(`calc(var(--lp-quote-bar) + ${inset})`, false, -1), side: -1 }).range(band.at));
    }
    local.push(Decoration.line({ class: "cm-lp-quote-pull" }).range(line.from));
    decorations.push(...local);
  }

  private build(view: EditorView) {
    this.pending = false;
    const decorations: Range<Decoration>[] = [];
    const seen = new Set<number>();
    const { doc } = view.state;
    // 显露门控（S1 活动无空格真空项、setext 隔离）：判据选区（reveal-gate 的按压快照，M259）
    // 与行范围**相接即算**（含端点），与 M110 行级显露同取向；光标在上一行行尾（= 本行行首 - 1）
    // 不满足 `r.to >= line.from`，不会误触发。判定本体在 lineTouchesSelection（与水平移动的原子步
    // 共用一份）。结构判定只读语法树，与光标无关（lists.md S2，ADR 0012）。
    const cursorOnLine = (line: Line): boolean => lineTouchesSelection(view.state, line);
    for (const range of view.visibleRanges) {
      let line = doc.lineAt(range.from);
      while (line.from <= range.to) {
        if (!seen.has(line.from)) {
          seen.add(line.from);
          this.containerOffsets(view, line, decorations);
          const render = listLineRender(this.tree, doc, line, this.units !== null && cursorOnLine(line));
          const info = render.info;
          if (!info?.first) this.containerBandDecorations(view, line, decorations);
          // 活动无空格真空项（change require-list-marker-separator-dec05）：与 lazy
          // continuation 同走「不加 `cm-lp-list-line` / 不施加 `--lp-list-body`」的原文
          // 分支——没有隐藏区间、没有 widget、没有悬挂缩进；结构命令仍按真列表处理。
          // 无缩进的项内段落行（`info.rendered === false`）不装饰：字符与光标落在行首
          // （合同 docs/specs/lists.md L1 的 X(0) = 0；判定与光标位置无关，L3）。
          if (info && info.item && !render.emptyMarkerReveal) {
            const mark = info.item.getChild("ListMark");
            const group = this.group(info.item.parent!, view.state, info.item);
            if (!group || !this.units) {
              if (line.number === doc.lines) break;
              line = doc.line(line.number + 1);
              continue;
            }
            // 测量单位按组深度取档（标记字号逐级递减，见 MARKER_FONT_RATIOS）。
            const unit = this.units[Math.min(group.depth, 3) - 1];
            if (render.indent) {
              // 项内段落行（L1，change show-list-leading-whitespace-dec12）：行首空白保持可见，
              // 只改它们自身的显示宽度——不加 `cm-lp-list-line`、不施加 `--lp-list-body`。
              // 引用里的项内段落行（change show-quote-leading-whitespace-dec13）：每层 `>` 与分隔空格恒隐藏（原子步），
              // 分隔符之后的空白按同一份 X(j) 从引用内容左缘起映射。
              for (const range of render.prefix ?? []) decorations.push(Decoration.replace({}).range(range.from, range.to));
              this.indentDecorations(doc, line, render.indent, info.item, group.body * unit, unit, decorations, render.indentColumns, innermostCallout(this.tree, doc, line));
              if (line.number === doc.lines) break;
              line = doc.line(line.number + 1);
              continue;
            }
            decorations.push(Decoration.line({
              class: `cm-lp-list-line${info.first ? " cm-lp-list-first" : ""}`,
              attributes: { style: `--lp-list-body:${group.body * unit}px;--lp-list-marker:${group.width * unit}px` },
            }).range(line.from));
            if (render.hidden && info.first && mark) {
              const task = info.item.getChild("Task")?.getChild("TaskMarker");
              const label = doc.sliceString(mark.from, mark.to);
              // 显示标记：ol 取组扫描算好的 CommonMark 编号（组首项源码数字起、组内递增；
              // 扫描保证覆盖本项；陈旧组顶渲染期间取不到时退回源码字面数字，重扫 publish
              // 后归位），ul 按深度取 glyph（`–` / `◦`）。
              const display = /^\d/.test(label)
                ? group.labels.get(info.item.from) ?? label
                : bulletGlyph(group.depth);
              decorations.push(Decoration.replace({ widget: new ListMarker(display, task ? doc.sliceString(task.from, task.to) : null, group.depth) }).range(render.hidden.from, render.hidden.to));
            } else if (render.hidden) {
              // 引用 / callout 里只含容器前缀与空白、没有正文的续行（不在列带合同内）：沿用修订前的隐藏。
              decorations.push(Decoration.replace({}).range(render.hidden.from, render.hidden.to));
            }
          } else if (render.shield) {
            // setext 候选的编辑态源码隔离：字面 `- ` 换成非可编辑原子 widget。原生 pending
            // composition 删除无法沿可编辑文本节点吞掉标记；组合结束 / 树变化后正常 render
            // 接管（真列表项走上面的 marker 分支）。不加上列表行 class / 悬挂缩进。
            decorations.push(Decoration.replace({
              widget: new SourceShield(doc.sliceString(line.from, render.shield.contentFrom)),
            }).range(line.from, render.shield.contentFrom));
          }
        }
        if (line.number === doc.lines) break;
        line = doc.line(line.number + 1);
      }
    }
    this.decorations = Decoration.set(decorations, true);
    this.schedule();
  }
}

/** 列表布局插件本体：livePreview 的块级容器包装经 `view.plugin(listLayoutPlugin)` 取 `--lp-ctx<k>`。 */
export const listLayoutPlugin = ViewPlugin.fromClass(ListLayout, { decorations: plugin => plugin.decorations });

export const listDecorations: Extension = [
  listLayoutPlugin,
  EditorView.domEventHandlers({
    input(event, view) {
      // WKWebView 候选提交可能走 insertText（isComposing:false）且不发 compositionend。
      // 提交已发生，补一次 end 信号让 CM 退出组合视图并走既有 settle；持续拼音走
      // insertCompositionText / isComposing:true，不命中；新组合 start 会重新建立状态。
      const input = event as InputEvent;
      if (view.compositionStarted && input.inputType === "insertText" && !input.isComposing) {
        queueMicrotask(() => {
          if (!view.dom.isConnected || !view.compositionStarted) return;
          view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
        });
      }
      return false;
    },
    compositionend(_event, view) {
      // 等 pending MutationRecord flush 后重读最终 head，再经既有 effect 恢复列表。
      scheduleCompositionSettle(view, "lists", () => {
        view.dispatch({ effects: compositionSettled.of(view.state.selection.main.head) });
      });
      return false;
    },
  }),
];
