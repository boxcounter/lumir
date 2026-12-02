// 消息摘录跳回的片段定位（change fix-message-quote-fragment-dec02）。
//
// 分层：本模块是**纯逻辑 + 结构 DOM 投影**——不读布局、不写滚动；唯一的结构性 DOM 出口是
// `rangeForFragment`，只构造 Range 供面板同步测量并立即丢弃。消费者：
//   - src/message-quote-gesture.ts 的消息身份判定（role + at 唯一）；
//   - src/harness-panel.ts 的 jumpToMessageQuote（投影 → 匹配 → Range → transcript.scrollTop）。
//
// 为什么需要投影（design §3–§4）：卡片里的摘录原文来自 `selection.toString()`，是**渲染文本**
// 口径；`body.textContent` 不含块边界 / `<br>` / 表格分隔符。用 textContent 匹配会在跨段落、
// 列表、表格、`pre` 的选区上失配，或把不应相邻的字符粘在一起。投影按结构插入分隔符，并记录
// 每个文本节点对应的投影区间，命中后可以还原成 TextNode 上的 Range。
//
// 分隔规则由 2026-12-02 的 Chromium + 真实 WKWebView 探针实测
//（.local/probes/quote-fragment-dec02/）：`<br>` → `\n`；列表项之间 `\n`；表格单元格之间
// `\t`、行之间 `\n`；`pre` 内部原样；块边界至少一个换行；相邻 body `\n\n`。浏览器在相邻段落
// 之间给 `\n\n`，投影给 `\n`，因此匹配在精确匹配失败后走「折叠空白为单空格」的兜底（多命中
// 仍判歧义，不取第一个）。

/** 片段起始行顶部对齐时保留的上下文（px）。 */
export const FRAGMENT_CONTEXT_PX = 24;

/** 投影中的一个文本节点区间（`[start, end)` 是投影文本偏移）。 */
export interface ProjectedSegment {
  node: Text;
  start: number;
  end: number;
}

/** 渲染文本投影：文本 + 每个文本节点的偏移映射。 */
export interface ProjectedText {
  text: string;
  segments: ProjectedSegment[];
}

/** 片段定位结果：唯一 / 歧义 / 未找到。歧义与未找到都由调用方走消息级降级。 */
export type FragmentLocation =
  | { kind: "unique"; from: number; to: number }
  | { kind: "ambiguous" }
  | { kind: "missing" };

/** Range 端点（投影偏移 → TextNode + 节点内偏移）。 */
export interface FragmentEndpoints {
  startNode: Text;
  startOffset: number;
  endNode: Text;
  endOffset: number;
}

/** 块级元素：进入 / 离开时确保一个换行（已有换行则不重复）。 */
const BLOCK_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DD",
  "DETAILS",
  "DIV",
  "DL",
  "DT",
  "FIELDSET",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "FORM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "SUMMARY",
  "TABLE",
  "TBODY",
  "TFOOT",
  "THEAD",
  "TR",
  "UL",
]);

/** 不承载消息正文的子树（图标 / 脚本 / 样式）。 */
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "SVG", "NOSCRIPT", "TEMPLATE"]);

function ensureNewline(out: ProjectedText): void {
  if (out.text !== "" && !out.text.endsWith("\n")) out.text += "\n";
}

function appendText(out: ProjectedText, node: Text, value: string): void {
  if (value === "") return;
  const start = out.text.length;
  out.text += value;
  out.segments.push({ node, start, end: out.text.length });
}

function walk(node: Node, out: ProjectedText): void {
  if (node.nodeType === 3) {
    appendText(out, node as Text, node.nodeValue ?? "");
    return;
  }
  if (node.nodeType !== 1) return;
  const element = node as Element;
  const tag = (element.tagName ?? "").toUpperCase();
  if (SKIP_TAGS.has(tag)) return;
  // 引用 / 消息摘录卡片不是消息正文：捕获手势本就排除卡内选区，投影若把卡片里的摘录原文
  // 也算进来，会让「摘录卡在自己所属消息里再出现一次」制造假歧义（卡片自指）。
  if (element.classList?.contains("lumir-hp-qcard")) return;
  if (tag === "BR") {
    out.text += "\n";
    return;
  }
  const cell = tag === "TD" || tag === "TH";
  if (cell) {
    // 同一行相邻单元格之间是 \t；行首（投影刚换行 / 为空）不加。
    if (out.text !== "" && !out.text.endsWith("\n") && !out.text.endsWith("\t")) out.text += "\t";
  } else if (BLOCK_TAGS.has(tag)) {
    ensureNewline(out);
  }
  const children = node.childNodes;
  for (let index = 0; index < children.length; index += 1) walk(children[index], out);
  if (!cell && BLOCK_TAGS.has(tag)) ensureNewline(out);
}

/**
 * 把一个消息的全部 body 投影成渲染文本。多个 body 之间以 `\n\n` 连接（与实测的跨 body 选区
 * 同形）；调用方 MUST 传入消息内**全部** `.lumir-hp-body`，不能只传第一个——流式消息按工具
 * 边界分段，后续段落落在后面的 body 里。
 */
export function projectRenderedText(roots: readonly Node[]): ProjectedText {
  const out: ProjectedText = { text: "", segments: [] };
  for (const root of roots) {
    const part: ProjectedText = { text: "", segments: [] };
    walk(root, part);
    if (part.text === "") continue;
    if (out.text === "") {
      // 第一个非空 body：无需连接符。
    } else if (out.text.endsWith("\n\n")) {
      // 已有空行：不再追加。
    } else if (out.text.endsWith("\n")) {
      out.text += "\n";
    } else {
      out.text += "\n\n";
    }
    const shift = out.text.length;
    for (const segment of part.segments) {
      out.segments.push({ node: segment.node, start: segment.start + shift, end: segment.end + shift });
    }
    out.text += part.text;
  }
  return out;
}

/** 非重叠地数 needle 在 haystack 中的出现次数（重叠也算，宁可判歧义也不猜）。 */
function occurrences(haystack: string, needle: string): { count: number; first: number } {
  if (needle === "") return { count: 0, first: -1 };
  let count = 0;
  let first = -1;
  let index = 0;
  for (;;) {
    const at = haystack.indexOf(needle, index);
    if (at < 0) break;
    count += 1;
    if (first < 0) first = at;
    index = at + 1;
  }
  return { count, first };
}

/**
 * 折叠空白：每个空白串折成一个空格，并记录每个折叠后字符对应的原偏移。用于「去空白兜底」：
 * 它保留「两个字符之间有没有空白」这一信息（`bc` 不会匹配 `b\nc`），只抹平空白的形态
 * （`\n` / `\n\n` / `\t` / 多个空格视为同一种间隔）。
 */
function collapseWhitespace(text: string): { text: string; map: number[] } {
  let out = "";
  const map: number[] = [];
  let index = 0;
  while (index < text.length) {
    const ch = text[index];
    if (/\s/.test(ch)) {
      const start = index;
      while (index < text.length && /\s/.test(text[index])) index += 1;
      out += " ";
      map.push(start);
      continue;
    }
    out += ch;
    map.push(index);
    index += 1;
  }
  return { text: out, map };
}

/**
 * 片段定位（design §4）：
 *   1. 精确匹配：投影里恰出现一次 → unique；出现多次 → ambiguous；0 次 → 第 2 步。
 *   2. 去空白兜底：两侧空白折叠成单空格后恰出现一次 → unique（区间由映射还原）；
 *      多次 → ambiguous；0 次 → missing。
 * 多命中在任何一步都直接判歧义——不取第一个，不换一种匹配继续猜。
 */
export function locateRenderedFragment(projection: ProjectedText, quote: string): FragmentLocation {
  if (quote === "") return { kind: "missing" };
  const exact = occurrences(projection.text, quote);
  if (exact.count === 1) return { kind: "unique", from: exact.first, to: exact.first + quote.length };
  if (exact.count > 1) return { kind: "ambiguous" };

  const wanted = collapseWhitespace(quote.trim());
  if (wanted.text === "") return { kind: "missing" };
  const projected = collapseWhitespace(projection.text);
  const loose = occurrences(projected.text, wanted.text);
  if (loose.count > 1) return { kind: "ambiguous" };
  if (loose.count === 0) return { kind: "missing" };
  const from = projected.map[loose.first];
  const to = projected.map[loose.first + wanted.text.length - 1] + 1;
  if (from === undefined || to === undefined || from >= to) return { kind: "missing" };
  return { kind: "unique", from, to };
}

/** 投影偏移 → 所在文本节点与节点内偏移；偏移落在分隔符上（没有 TextNode）返回 null。 */
function segmentAt(projection: ProjectedText, offset: number): ProjectedSegment | null {
  for (const segment of projection.segments) {
    if (offset >= segment.start && offset < segment.end) return segment;
  }
  return null;
}

/** 唯一命中区间 → Range 端点。端点必须落在 TextNode 内；任何一端落在分隔符上返回 null。 */
export function fragmentEndpoints(
  projection: ProjectedText,
  from: number,
  to: number,
): FragmentEndpoints | null {
  if (!(from >= 0 && to <= projection.text.length && from < to)) return null;
  const start = segmentAt(projection, from);
  const end = segmentAt(projection, to - 1);
  if (start === null || end === null) return null;
  return {
    startNode: start.node,
    startOffset: from - start.start,
    endNode: end.node,
    endOffset: to - end.start,
  };
}

/** 建 Range（只在调用方同步执行内使用；MUST NOT 存进状态或跨帧持有）。 */
export function rangeForFragment(projection: ProjectedText, from: number, to: number): Range | null {
  const endpoints = fragmentEndpoints(projection, from, to);
  if (endpoints === null) return null;
  const range = document.createRange();
  range.setStart(endpoints.startNode, endpoints.startOffset);
  range.setEnd(endpoints.endNode, endpoints.endOffset);
  return range;
}

/** 片段滚动的几何输入（client 坐标 + 当前滚动读数）。 */
export interface FragmentScrollInput {
  /** 引文 Range 的包围盒（client 坐标）。 */
  quoteTop: number;
  quoteBottom: number;
  /** transcript 客户盒上缘（client 坐标）。 */
  viewportTop: number;
  viewportHeight: number;
  scrollTop: number;
  scrollHeight: number;
  contextPx?: number;
}

/** 消息滚动的几何输入。 */
export interface MessageScrollInput {
  messageTop: number;
  messageBottom: number;
  viewportTop: number;
  viewportHeight: number;
  scrollTop: number;
  scrollHeight: number;
  contextPx?: number;
}

function clampScroll(target: number, input: { viewportHeight: number; scrollTop: number; scrollHeight: number }): number {
  if (input.viewportHeight <= 0) return input.scrollTop;
  const max = Math.max(0, input.scrollHeight - input.viewportHeight);
  return Math.min(Math.max(target, 0), max);
}

function centeredScrollTop(
  top: number,
  bottom: number,
  input: { viewportTop: number; viewportHeight: number; scrollTop: number; scrollHeight: number; contextPx?: number },
): number {
  const height = Math.max(0, bottom - top);
  const relativeTop = top - input.viewportTop;
  const context = input.contextPx ?? FRAGMENT_CONTEXT_PX;
  const offset =
    height <= input.viewportHeight ? (input.viewportHeight - height) / 2 : context;
  return clampScroll(input.scrollTop + relativeTop - offset, input);
}

/**
 * 片段成功跳回的目标 `scrollTop`（design §6）：
 *   - 片段不高于可视带 → 居中；
 *   - 片段高于可视带 → 起始行顶部对齐并留 `contextPx`（默认 24px）上下文；
 *   - 结果钳进 `[0, scrollHeight - viewportHeight]`。
 */
export function fragmentScrollTop(input: FragmentScrollInput): number {
  return centeredScrollTop(input.quoteTop, input.quoteBottom, input);
}

/** 消息级降级的目标 `scrollTop`：消息居中；消息高于可视带时顶部对齐并留上下文。 */
export function messageScrollTop(input: MessageScrollInput): number {
  return centeredScrollTop(input.messageTop, input.messageBottom, input);
}
