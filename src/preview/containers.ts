import type { syntaxTree } from "@codemirror/language";
import { Facet } from "@codemirror/state";
import type { EditorState, Line, Text } from "@codemirror/state";
import { CODE_BLOCK_NODES, CONTAINER_BLOCK_NODES } from "./block-nodes";
import { charColumns, columnSpan, lineQuoteDepth, quotePrefixEnd, quotePrefixIndentRuns } from "../indent-columns";

// @lezer/common 不是直接依赖（见 lists.ts 同口径），SyntaxNode 类型从 syntaxTree 推导。
type Node = ReturnType<typeof syntaxTree>["topNode"];
type Tree = ReturnType<typeof syntaxTree>;

/** 一行所在的**容器链**（change fix-quote-nesting-layout-dec08）：外 → 内的引用层（Blockquote，
 *  callout 也是 Blockquote），以及每一层竖线之前、上一层内容区里最内的列表项。
 *
 *  容器平移不变量（`editor-live-preview`「Markdown 渲染保真」第 3 项）按这条链递归成立：第 k 层
 *  引用的竖线落在「第 k−1 层内容左缘 + `items[k]` 的项正文列」上，内容左缘再加一条竖线与一份
 *  内距。livePreview（竖线 / 内距 / 外层竖线）与 ListLayout（项正文列的像素值）读同一份链，
 *  层号因此在两边一致（REVIEW.md「同一语义两处真源」条）。纯函数：只读解析树。 */
export interface ContainerChain {
  /** 外 → 内的 Blockquote 节点；空 = 本行不在任何引用里。 */
  readonly quotes: readonly Node[];
  /** 与 `quotes` 等长：`items[k]` 是第 k 层引用外侧、同一段（第 k−1 层内容区 / 文档顶层）里
   *  最内的 ListItem；null = 该层引用直接起于上一层内容左缘。 */
  readonly items: readonly (Node | null)[];
  /** 最内层引用之内（没有引用时 = 文档顶层段里）最内的 ListItem：本行在这个列表项的内容区里。
   *  行装饰不读它（列表行的几何归 ListLayout）；容器里的块级结构读它——块左缘还要再加这一项的
   *  项正文列（change fix-container-block-geometry-dec09 评审 r1 P2-1：只在列表项里的块）。 */
  readonly tail: Node | null;
}

const EMPTY: ContainerChain = { quotes: [], items: [], tail: null };

/** 本行的容器链。取行尾位置向上走祖先：行尾一定落在本行所属的最内层块里（含 lazy 行与
 *  只有 `>` 的空引用行），不会落到下一行的结构上。 */
export function containerChainAt(tree: Tree, line: Line): ContainerChain {
  if (tree.length < line.to) return EMPTY;
  const path: Node[] = [];
  for (let node: Node | null = tree.resolveInner(line.to, -1); node; node = node.parent) {
    if (node.name === "Blockquote" || node.name === "ListItem") path.push(node);
  }
  const quotes: Node[] = [];
  const items: (Node | null)[] = [];
  let item: Node | null = null;
  for (let i = path.length - 1; i >= 0; i--) {
    const node = path[i];
    if (node.name === "ListItem") {
      item = node;
      continue;
    }
    quotes.push(node);
    items.push(item);
    item = null;
  }
  return quotes.length === 0 && item === null ? EMPTY : { quotes, items, tail: item };
}

/** 节点是否嵌在另一个 Blockquote 里（行级装饰只由最外层引用统一写，内层不重复写）。 */
export function hasQuoteAncestor(node: Node): boolean {
  for (let p = node.parent; p; p = p.parent) if (p.name === "Blockquote") return true;
  return false;
}

/** 一行的**容器前缀**长度（字符数）：按容器链由外向内剥掉每一段的列表项内容缩进与每一层引用
 *  标记（CommonMark §5.1 / §5.2：引用标记 = 至多 3 个空格 + `>` + 一列分隔符；列表项的续行要
 *  缩进到项内容列），返回容器内容在本行的起点（change fix-container-block-geometry-dec09）。
 *  消费者：容器里块级结构的源码切片——代码块行的前缀隐藏、块级公式交 KaTeX 前剥前缀——与
 *  渲染层的竖线 / 内距共用 `containerChainAt` 同一份链。
 *
 *  - 列别按 4 列制表位展开（与 lists.ts 的 lazy 判据同口径）；tab 横跨边界时整个吃掉（字符
 *    不可拆，余下的列数在源码切片里不可表达）。
 *  - 某一层的 `>` 缺席（lazy 续行）时停在该处：余下的是段落续行文本，不是前缀。 */
export function containerPrefixLength(doc: Text, line: Line, chain: ContainerChain, withTail = true): number {
  const text = line.text;
  let pos = 0;
  let col = 0;
  const ws = () => text[pos] === " " || text[pos] === "\t";
  const advance = () => {
    col += charColumns(text[pos], col);
    pos++;
  };
  for (let k = 0; k < chain.quotes.length; k++) {
    const item = chain.items[k];
    if (item) {
      const target = commonMarkItemContentColumn(doc, item);
      while (pos < text.length && ws() && col < target) advance();
    }
    let spaces = 0;
    while (pos < text.length && text[pos] === " " && spaces < 3) {
      advance();
      spaces++;
    }
    if (text[pos] !== ">") return pos;
    advance();
    if (ws()) advance();
  }
  // 最内层引用之内的列表项：再剥到该项的内容列（`withTail` 为假时只剥到最后一个 `>` 之后）。
  if (withTail && chain.tail) {
    const target = commonMarkItemContentColumn(doc, chain.tail);
    while (pos < text.length && ws() && col < target) advance();
  }
  return pos;
}

/** 容器里的块级结构（块级公式等由 livePreview 判定、不在语法树里的块）的行判据：列带装饰（lists.ts 的
 *  `containerBandDecorations`）对这些行不生效，与 livePreview 的块级容器包装同一份判定（change
 *  show-quote-leading-whitespace-dec13）。提供方是 livePreview（读它的块级公式 StateField），消费方只读不写。 */
export const containerBlockLine = Facet.define<(state: EditorState, pos: number) => boolean>();

/** 语法树里的非段落块节点：其中的行按修订前的块级口径处理（容器前缀与项缩进隐藏、光标驻留时显露），不进列带几何
 *  （change show-quote-leading-whitespace-dec13）。代码块 / 表格 / HTML 块是「Markdown 渲染保真」(j) 的块级结构（评审 r1 P2-1：
 *  HTML 块曾只在列表层被排除、隐藏侧漏判）；标题与分隔线是非段落块（与 lists.md 已知边界「列表项里的非段落块」同口径），
 *  标题按自己的字号排版，列带的空白自然宽按正文量，进列带会让正文偏开约 1px（评审 r1 同一探针复核时实测）。 */
// 节点集合本身在 ./block-nodes.ts 的 `CONTAINER_BLOCK_NODES`（change unify-container-predicates-dec14）。

/** 本行是不是容器里的块级结构行（含标题与分隔线这两种非段落块）——列表层的列带装饰（lists.ts `containerBandDecorations`，跳过）与渲染层的项缩进隐藏
 *  （livePreview.ts，保留隐藏）读这同一份判据（REVIEW.md「同一语义两处真源」条）。判定点 = 本行第一个既非空白也非 `>` 的字符：
 *  语法树把它归进 `CONTAINER_BLOCK_NODES` 之一，或 `containerBlockLine` 的提供方（块级公式）认它。只含空白与 `>` 的行不是。 */
export function isContainerBlockLine(state: EditorState, tree: Tree, line: Line): boolean {
  const offset = quotePrefixEnd(line.text);
  if (offset >= line.text.length) return false;
  const pos = line.from + offset;
  for (let node: Node | null = tree.resolveInner(pos, 1); node; node = node.parent) {
    if (CONTAINER_BLOCK_NODES.has(node.name)) return true;
  }
  return state.facet(containerBlockLine).some((test) => test(state, pos));
}

/** 容器链行的一段行首源码（change show-quote-leading-whitespace-dec13；合同 editor-live-preview
 *  「引用与 callout 容器链里的行首空白可见与列带几何」）。列一律是从行首起的绝对列（tab 按 4 列制表位展开）。
 *  - `item`：第 `layer` 层引用之前、被该层外侧列表项吃掉的行首空白（非语法字符，按该项的 X(j) 画在列表项带里）；
 *  - `pre`：`>` 之前、列表项没吃掉的 0–3 个空格（非语法字符，画在该层竖线之后）；
 *  - `mark`：`>` 与其后的分隔空格（语法字符；分隔符落在 tab 里时 tab 不在此段，见 `content`）；
 *  - `content`：最后一层前缀之后（或 lazy 停止处之后）、正文之前的空白（非语法字符）。 */
export interface ContainerSegment {
  readonly kind: "item" | "pre" | "mark" | "content";
  readonly from: number;
  readonly to: number;
  readonly startCol: number;
  readonly endCol: number;
  /** `item` / `pre` / `mark`：所属引用层号；`content`：-1。 */
  readonly layer: number;
  /** `item`：吃掉这段空白的列表项；其余 null。 */
  readonly item: Node | null;
  /** `item`：该项带的起点列（列映射的原点）；`content`：内容带的原点列（最后一个分隔符之后的列）。 */
  readonly originCol: number;
  /** `item`：该项的正文起点列 k（相对 originCol）。 */
  readonly bodyCol: number;
}

export interface ContainerLine {
  readonly chain: ContainerChain;
  readonly segments: readonly ContainerSegment[];
  /** 每层引用带在本行上的落点：带宽（竖线 + 内距）画在这个位置之前（lazy 缺席的层落在停止处）。 */
  readonly bands: readonly { readonly layer: number; readonly at: number }[];
  /** 第一层缺席的 `>`（lazy 续行）的层号；null = 各层 `>` 都在。 */
  readonly lazyLayer: number | null;
}

/** 容器链行的行首切分（纯函数，只读行文本与解析树）：按 CommonMark 的容器匹配沿容器链由外向内，每层列表项
 *  吃掉至多 k_I 列空白（k_I 由调用方按「列表项段落行的行首空白可见与列映射几何」的 k 给出，相对该段起点列），
 *  每层引用吃掉至多 3 个空格、`>` 与一列分隔符；某层 `>` 缺席时停下。tab 横跨列表项带边界时整个归该带
 *  （字符不可拆，与 `containerPrefixLength` 同口径）。
 *
 *  与 `containerPrefixLength` 的分工：后者给块级结构做源码切片，项缩进按 CommonMark 内容列剥；本函数给行的
 *  显示几何用，列表项吃到的列数取显示用的 k（任务项取任务框之后），两者语义不同，各自一份。
 *  不在引用里的行返回 null。 */
export function containerLineSegments(
  doc: Text,
  tree: Tree,
  line: Line,
  bodyColumn: (item: Node) => number | null,
): ContainerLine | null {
  const chain = containerChainAt(tree, line);
  if (chain.quotes.length === 0) return null;
  const text = line.text;
  let pos = 0;
  let col = 0;
  const ws = () => text[pos] === " " || text[pos] === "\t";
  const width = () => charColumns(text[pos], col);
  const segments: ContainerSegment[] = [];
  const bands: { layer: number; at: number }[] = [];
  let lazyLayer: number | null = null;
  let origin = 0;
  for (let k = 0; k < chain.quotes.length; k++) {
    const item = chain.items[k];
    if (item) {
      const body = bodyColumn(item);
      const start = pos;
      const startCol = col;
      if (body !== null) {
        while (pos < text.length && ws() && col - origin < body) {
          col += width();
          pos++;
        }
      }
      segments.push({ kind: "item", from: line.from + start, to: line.from + pos, startCol, endCol: col, layer: k, item, originCol: origin, bodyCol: body ?? 0 });
    }
    const bandAt = pos;
    const bandCol = col;
    let spaces = 0;
    let scan = pos;
    while (scan < text.length && text[scan] === " " && spaces < 3) {
      scan++;
      spaces++;
    }
    if (text[scan] !== ">") {
      lazyLayer = k;
      for (let j = k; j < chain.quotes.length; j++) bands.push({ layer: j, at: line.from + bandAt });
      origin = bandCol;
      break;
    }
    bands.push({ layer: k, at: line.from + bandAt });
    if (spaces > 0) segments.push({ kind: "pre", from: line.from + pos, to: line.from + scan, startCol: col, endCol: col + spaces, layer: k, item: null, originCol: col, bodyCol: 0 });
    col += spaces;
    pos = scan;
    const markFrom = pos;
    const markCol = col;
    pos++;
    col++;
    origin = col;
    if (text[pos] === " ") {
      pos++;
      col++;
      origin = col;
    } else if (text[pos] === "\t") {
      origin = col + 1;
    }
    segments.push({ kind: "mark", from: line.from + markFrom, to: line.from + pos, startCol: markCol, endCol: origin, layer: k, item: null, originCol: markCol, bodyCol: 0 });
  }
  const start = pos;
  const startCol = col;
  while (pos < text.length && ws()) {
    col += width();
    pos++;
  }
  if (pos > start) segments.push({ kind: "content", from: line.from + start, to: line.from + pos, startCol, endCol: col, layer: -1, item: null, originCol: origin, bodyCol: 0 });
  return { chain, segments, bands, lazyLayer };
}

/** 列表项的 **CommonMark 内容列**（绝对列，制表位展开）：项首行 marker 之后 1–4 个空白之后的那一列；marker 后
 *  没有内容或空白超过 4 列时取 marker 之后一列（CommonMark §5.2 的规则 2 / 3）。
 *
 *  回答的问题：解析器认为「续行要缩进到第几列才仍属本项」——容器前缀剥离（源码切片）用它。
 *  与 lists.ts 的 `itemBodyColumn`（显示用的正文起点列 k：marker widget 吞掉其后**全部**空白、任务项取任务框之后）
 *  是不同问题：`-      a` 的 CommonMark 内容列是 2，显示正文起点列是 7，两者分开命名，不得互相替代（change
 *  unify-container-predicates-dec14）。list-indent.ts 的 TAB 写入目标列也取本函数（change fix-list-tab-offset-dec14）。 */
export function commonMarkItemContentColumn(doc: Text, item: Node): number {
  const mark = item.getChild("ListMark");
  if (!mark) return 0;
  const line = doc.lineAt(mark.from);
  const text = line.text;
  let col = columnSpan(text.slice(0, mark.to - line.from));
  const markEnd = col;
  let i = mark.to - line.from;
  while (i < text.length && (text[i] === " " || text[i] === "\t")) {
    col += charColumns(text[i], col);
    i++;
  }
  if (i >= text.length || col - markEnd > 4) return markEnd + 1;
  return col;
}

/** 容器（引用 / callout / 列表项）里的块级公式（change fix-container-block-geometry-dec09；消费者是 math.ts
 *  的 mathBlockSet，放在本模块是因为 math.ts 的参数属性构造器挡着零 DOM 单测，见
 *  tests/unit/container-prefix.test.ts）：每行先剥掉容器前缀（`containerPrefixLength`，与渲染层同一份
 *  容器链），再交 KaTeX——此前 `> $$` / `> x = y` / `> $$` 把 `>` 当成公式源码，渲染成比较运算符。
 *  首行 `$$` 之前只有容器前缀时，块级 replace 从首行**行首**起（不留只剩前缀的残行，块级容器包装
 *  按整行包住它）；首行 `$$` 前还有正文时 replace 起点不变，但第 2 行起照样逐行剥前缀（评审 r1
 *  P3-2：剥离与 replace 起点是两件事）。不在任何容器里时返回 null（走原路径）。 */
export function containerMathSource(
  doc: Text,
  tree: Tree,
  span: { readonly from: number; readonly to: number },
): { from: number; source: string; raw: string } | null {
  const first = doc.lineAt(span.from);
  const chain = containerChainAt(tree, first);
  if (chain.quotes.length === 0 && chain.tail === null) return null;
  const prefixOnly = containerPrefixLength(doc, first, chain) === span.from - first.from;
  const last = doc.lineAt(span.to);
  const parts: string[] = [];
  let closeAt = -1;
  let offset = 0;
  for (let n = first.number; n <= last.number; n++) {
    const line = doc.line(n);
    // 首行从 `$$` 起切（前面不论是前缀还是正文都不属于公式）；其余行剥掉各自的容器前缀。
    const cut = n === first.number ? span.from - line.from : Math.min(containerPrefixLength(doc, line, containerChainAt(tree, line)), line.length);
    const body = line.text.slice(cut, n === last.number ? span.to - line.from : line.length);
    if (n === last.number) closeAt = offset + body.length;
    parts.push(body);
    offset += body.length + 1;
  }
  const raw = parts.join("\n").slice(0, closeAt);
  return { from: prefixOnly ? first.from : span.from, source: raw.slice(2, -2), raw };
}

/** 一行上**恒隐藏的引用容器前缀**区间（绝对位，已按文档序合并相邻 / 重叠段；change unify-quote-prefix-reveal-dec14，
 *  Alex 2026-12-14 裁决 B：容器前缀恒渲染，任何选区下都不显露）。与 livePreview.ts 的三处隐藏一一对应：
 *  - 每个 `QuoteMark` 与其后紧邻的一个空格（livePreview `hideMark(…, eatSpaceAfter)`）；
 *  - 容器里的非段落块行（isContainerBlockLine）在 lazy 或带列表项层时的前缀缩进（livePreview `hideQuoteIndent`）；
 *  - 容器里代码块首行之后的行：整段容器前缀（livePreview `hideCodeLinePrefix`），外加该行上语法树仍认的 QuoteMark（`>` 前带 tab 时
 *    containerPrefixLength 在 tab 处停下，那个 `>` 由 livePreview 的代码行分支按 QuoteMark 补隐藏）。
 *  水平移动把这些区间当作原子步（lists.ts `listHiddenRangeAt` 的回退分支）。引用里的列表行由 `listLineRender` 自己给区间，
 *  不走这里。不在任何引用里的行返回空数组。纯函数：只读语法树、文档与 state 的 containerBlockLine facet。 */
export function containerPrefixHiddenRanges(state: EditorState, tree: Tree, line: Line): { from: number; to: number }[] {
  const chain = containerChainAt(tree, line);
  if (chain.quotes.length === 0) return [];
  const doc = state.doc;
  const raw: { from: number; to: number }[] = [];
  let inCode = false;
  for (let node: Node | null = tree.resolveInner(line.to, -1); node; node = node.parent) {
    if (CODE_BLOCK_NODES.has(node.name)) {
      inCode = doc.lineAt(node.from).from !== line.from;
      break;
    }
  }
  if (inCode) {
    const end = containerPrefixLength(doc, line, chain);
    if (end > 0) raw.push({ from: line.from, to: line.from + end });
  }
  {
    tree.iterate({
      from: line.from,
      to: line.to,
      enter: (ref) => {
        if (ref.name !== "QuoteMark" || ref.from < line.from || ref.to > line.to) return;
        raw.push({ from: ref.from, to: doc.sliceString(ref.to, ref.to + 1) === " " ? ref.to + 1 : ref.to });
      },
    });
  }
  if (!inCode) {
    const lazy = lineQuoteDepth(line.text) < chain.quotes.length;
    if ((lazy || chain.items.some((item) => item !== null)) && isContainerBlockLine(state, tree, line)) {
      for (const run of quotePrefixIndentRuns(line.text, lazy)) raw.push({ from: line.from + run.from, to: line.from + run.to });
    }
  }
  raw.sort((a, b) => a.from - b.from);
  const merged: { from: number; to: number }[] = [];
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
    else merged.push({ ...r });
  }
  return merged;
}
