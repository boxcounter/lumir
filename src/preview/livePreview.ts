// live preview 装饰层（editor-live-preview capability 的核心）。
// 裁决点 D 推荐项落地：视口增量 ViewPlugin —— 只为可见区域构建 decoration，
// 滚动/文档变化/语法树增量解析时重建；MUST NOT 全量构建（1MB <100ms 性能合同）。
// 编辑态口径（M1 只读期已结束）：光标/选区触及的结构显露源码——callout 行、
// 标准 Markdown 链接、普通 wikilink、frontmatter 块、公式与 mermaid widget；显露由选区驱动的
// 装饰重建实现，MUST NOT 改写文档（ADR 0003 §3 铁律）。

import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { EditorState, Prec, StateEffect, StateField } from "@codemirror/state";
import type { Extension, Line, Range, Text } from "@codemirror/state";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { livePreviewTheme } from "./theme";
import { cellKey, enclosedTables, selectionPaint } from "../selection-paint";
import { emptyCellLanding, selectionShape } from "../selection-shape";
import { cellClamp, cellContentRange } from "../cell-geometry";
import { escapedPipesIn } from "../rect-edit";
import { listDecorations, listLayoutPlugin } from "./lists";
import { blockGeometry } from "./block-geometry";
import {
  frontmatterBlockField,
  frontmatterCaretSpecs,
  FrontmatterWidget,
  normalizeFrontmatterCaret,
} from "./frontmatter";
import type { FrontmatterBlock } from "./frontmatter";
import {
  AttachmentNoticeWidget,
  IMAGE_SOURCE_CLASS,
  ImageWidget,
  isImageName,
  resolveImagePath,
} from "./attachments";
import type { AttachmentProvider, ImageOpenHandler, ImageQuoteHandler, ImageLink } from "./attachments";
import type { ImageLightbox } from "../lightbox";
import { findWikilinkSpans } from "./wikilinks";
import { createLinkMarkElement } from "./link-mark";
import { classifyLinkTarget, imageRevealAnchorOfNode, literalLinkOfNode, literalLinkRevealed, soleImageOfLink, standardImageTarget, standardLinkParts } from "./links";
import { collectInlineMath, mathBlockSet, onKatexReady } from "./math";
import { footnoteIndexOf, footnoteIndexPlugin, footnoteIndexReady, footnoteMatched, footnotesIn } from "./footnotes";
import { codeContextAt } from "./code-context";
import { isMermaidDiagram, mermaidBlockSet, onMermaidSettled } from "./mermaid";
import { calloutMarkerDecorations, detectCallout } from "./callout";
import type { CalloutInfo } from "./callout";
import { containerBlockLine, containerChainAt, containerPrefixLength, hasQuoteAncestor, isContainerBlockLine, quoteMarksBefore } from "./containers";
import type { ContainerChain } from "./containers";
import {
  beginPointerPress,
  detachPointerPress,
  pointerPressField,
  pointerPressFrame,
  rangeRevealsSource,
  touchesSource,
} from "./reveal-gate";
import {
  autolinkEnvelope,
  emphasisEnvelope,
  expandSelectionToSyntax,
  headingEnvelope,
  standardLinkEnvelope,
} from "./syntax-envelope";
import { hiddenInlineTailCaretFilter } from "./hidden-tail-caret";
import {
  emphasisRendered,
  imagePrunesSubtree,
  linkRendered,
  linkWithoutTargetPrunes,
  prunedByBlockContext,
} from "./inline-render-state";
import { enterReplacedSource } from "./replaced-source";
import { docTitleForFrontmatter, docTitleTop } from "./doc-title";
import { sampleCallback } from "../diagnostics";
import { focusPreservingReadingPosition } from "../scroll-position-view";
import type { LinkResolveResult } from "../bindings/LinkResolveResult";
import { BlockWrapper } from "@codemirror/view";
import { findTables, fullscreenTableAt, isGridTable, tableAt, tableRowsInRange, degradationNotice, type TableModel } from "./table";
import { TABLE_SLOT_CLASS, TableFullscreenTrigger } from "./table-trigger";
import {
  CODEBLOCK_SLOT_CLASS,
  BlockCopyTrigger,
  CodeBlockFullscreenTrigger,
} from "./block-trigger";
import type { CodeBlockFullscreenPort } from "./block-trigger";
import { codeBlockNodeAt, type BlockCopyRange } from "./block-copy";
import { CODE_BLOCK_NODES } from "./block-nodes";
import { lineQuoteDepth, quotePrefixIndentRuns } from "../indent-columns";
import { planCodeBlockOfDocument, type CodeBlockRender } from "./code-block-content";
import type { TableFullscreen } from "../table-fullscreen";
import { highlightCode } from "./code";
import { BLOCK_SCROLL_CLASS, TABLE_SCROLL_CLASS, WIDGET_SCROLL_STEP_PX } from "../keys";
import type { CommandRunner, WidgetCommandId } from "../keys";
import { t } from "../copy";

// @lezer/common 不是直接依赖（callout.ts 同口径），SyntaxNode 类型从 syntaxTree 推导。
type SyntaxNode = ReturnType<typeof syntaxTree>["topNode"];

export { previewRefresh } from "./preview-refresh";
import { previewRefresh } from "./preview-refresh";

/**
 * wikilink 语义解析的查询口（唯一实现是 Rust link_graph，经 invoke 到达）。
 * 命中缓存返回结果；未命中返回 undefined（pending），实现方负责后台解析
 * 并在完成后派发 previewRefresh 触发装饰重建。
 */
export interface WikilinkResolver {
  resolve(raw: string): LinkResolveResult | undefined;
}

/** 装饰层运行期上下文：可变引用，由编辑器装配处持有。 */
export interface PreviewContext {
  /** 当前打开文件的 vault 相对路径（标准 md 图片相对解析的基准）。 */
  currentFilePath(): string | undefined;
  /** 附件能力提供者；未接线时所有附件引用走占位。 */
  attachmentProvider(): AttachmentProvider | null;
  /** wikilink 解析器；未接线（无 vault / 后端无 link graph）时装饰层走降级渲染。 */
  wikilinkResolver(): WikilinkResolver | null;
  /** 图片放大查看的遮罩（M184）；未接线时返回 null——图片因此没有双击路径
   *（与 attachmentProvider 未接线即走占位同一口径）。 */
  lightbox(): ImageLightbox | null;
  /** 图片引用钮的口子（change add-image-quote-to-chat）；未接线时返回 null——图片没有引用钮
   *（同 lightbox 口径：能力没装配是结构性表现，不是一条要维护的开关）。 */
  quoteImage(): ImageQuoteHandler | null;
  /** 表格放大全屏查看的遮罩（M240）；未接线时返回 null——表格工具钮仍在（它由装饰层按
   *  「表渲染为 grid」的结构事实渲染），只是点它没反应（与 lightbox() 未接线时点击图片没反应
   *  同一口径：能力没装配是结构性表现，不是一条要维护的开关）。 */
  tableFullscreen(): TableFullscreen | null;
/** 代码块放大全屏查看的口子（M277）；未接线时返回 null——代码块工具钮仍在（它由装饰层按
 *  「块内有没有源码行」的结构事实渲染），只是点它没反应（与 tableFullscreen() 同口径）。 */
  codeBlockFullscreen(): CodeBlockFullscreenPort | null;
  /** 块级复制能力的口子（M277）；未接线时返回 null——复制钮仍在，只是点它没反应。 */
  blockCopy(): { copy(range: BlockCopyRange): void } | null;
  /** 文件 mtime（Unix 毫秒，doc-meta「修改于」的数据源，M218 A1）：缓存命中返回值，
   *  未命中返回 undefined（pending）——实现方后台取数，到达后派发 previewRefresh
   *  触发重建（wikilinkResolver 同款范式）。取不到 mtime 时缓存 null。 */
  fileMtime(path: string): number | null | undefined;
}

/** wikilink 三态（spec §4.1）显示 widget：replace 整条链接，显示 alias 或 target。 */
class WikilinkWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly status: "resolved" | "ambiguous" | "unresolved",
    readonly candidates: string[],
    readonly raw: string,
  ) {
    super();
  }

  eq(other: WikilinkWidget): boolean {
    return (
      other.label === this.label &&
      other.status === this.status &&
      other.candidates.join("\n") === this.candidates.join("\n")
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement("span");
    el.className = `cm-lp-wikilink cm-lp-wikilink-${this.status}`;
    el.dataset.status = this.status;
    el.textContent = this.label;
    el.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      if (view.state.readOnly) {
        // 只读会话：无修饰主键的点击不进入编辑，也不让 CM 的默认指针路径改选区 / 抢焦点。
        // MUST NOT 在这里 preventDefault：事件仍按原生路径冒泡（修饰键语义与 window 观察者不变），
        // 只在 pointer 手势结束后（mouseup / 随后的 selectionchange）把 CM 默认指针路径可能造成的
        // 选区 / 焦点变化还原。
        // Meta / Ctrl / Shift / Alt 仍直接让开（既有链接跟随 / 系统次级点击 / 原生手势不变）。
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const selection = view.state.selection;
        const active = el.ownerDocument.activeElement;
        let restored = false;
        let dragged = false;
        const startX = event.clientX;
        const startY = event.clientY;
        const doc = el.ownerDocument;
        const cleanup = (): void => {
          doc.removeEventListener("selectionchange", restoreSelection);
          doc.removeEventListener("mousemove", onMove, true);
          doc.removeEventListener("mousedown", cleanup, true);
          doc.removeEventListener("keydown", cleanup, true);
        };
        const onMove = (move: MouseEvent): void => {
          if (Math.abs(move.clientX - startX) > 3 || Math.abs(move.clientY - startY) > 3) dragged = true;
        };
        const restoreSelection = (): void => {
          if (restored || dragged) return;
          if (view.state.selection.eq(selection)) return;
          restored = true;
          cleanup();
          view.dispatch({ selection, userEvent: "select.pointer" });
        };
        const restoreFocus = (): void => {
          if (active instanceof HTMLElement && active !== view.contentDOM && active !== el.ownerDocument.body) {
            active.focus({ preventScroll: true });
          } else if (view.hasFocus) {
            view.contentDOM.blur();
          }
        };
        doc.addEventListener("selectionchange", restoreSelection);
        doc.addEventListener("mousemove", onMove, true);
        doc.addEventListener("mouseup", () => {
          if (dragged) {
            cleanup();
            return;
          }
          restoreSelection();
          restoreFocus();
        }, { once: true });
        // selectionchange 可能晚于 mouseup / click：第一次恢复后摘监听；没有变化时也在下一次用户
        // 交互（mousedown / keydown）摘掉，避免把后续真实选区当成这次点击的后遗症。
        // 指针移动超过 3px 视为拖选：不还原选区 / 焦点，保留只读文档的既有选选手势。
        doc.addEventListener("mousedown", cleanup, true);
        doc.addEventListener("keydown", cleanup, true);
        return;
      }
      if (event.metaKey || event.ctrlKey) return;
      if (event.shiftKey || event.altKey) {
        // 不消费事件；只在本次按压内挡住 widget 的原生拖选，保留既有 CM 选区。
        el.style.userSelect = "none";
        el.ownerDocument.defaultView?.addEventListener("mouseup", () => {
          el.style.userSelect = "";
        }, { once: true });
        return;
      }
      const from = view.posAtDOM(el);
      // 显露后开定界符把文本右移；尾缘点击仍对应 alias / target 的源码尾端。
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(el.firstChild ?? el);
      const atTail = event.clientX >= range.getBoundingClientRect().right - 1;
      enterReplacedSource(event, view, el, 2, this.raw.length - 2);
      if (atTail) {
        view.dispatch({ selection: { anchor: from + this.raw.length - 2 }, userEvent: "select.pointer" });
      }
    });
    if (this.status === "ambiguous") {
      // 歧义标识 + 悬停候选列表（spec §4.1：跳转前即可见）
      el.title = t("D215", { candidates: this.candidates.join("\n") });
      const badge = document.createElement("sup");
      badge.className = "cm-lp-wikilink-badge";
      badge.textContent = t("D34");
      el.append(badge);
    } else if (this.status === "unresolved") {
      el.title = t("D216", { raw: this.raw });
    } else {
      el.title = this.raw;
    }
    return el;
  }
}

/**
 * 分隔线（HorizontalRule，M138）：`---` / `***` / `___` 渲染为一条横线。
 * 走 replace widget 而非行装饰 + 隐藏源码——横线本体的宽度必须是栏宽，
 * 且高度不参与行高计算（0 高 + border，垂直位置由 vertical-align 定）。
 * 文档首部 frontmatter 的 `---` 定界符不在此列（inFrontmatter 剪枝，Obsidian 口径）。
 */
class HorizontalRuleWidget extends WidgetType {
  eq(other: HorizontalRuleWidget): boolean {
    return other instanceof HorizontalRuleWidget;
  }

  toDOM(): HTMLElement {
    const rule = document.createElement("hr");
    rule.className = "cm-lp-hr";
    // 横线本身没有可读文本（源码 `---` 已被替换），补一个读屏名，别让它成为
    // 无名的 separator（foundation-markdown §5「装饰隐藏标记时仍保留可理解的
    // 读屏文本或等价语义」）。
    rule.setAttribute("aria-label", t("D76"));
    return rule;
  }
}

/**
 * 链接标记：`↗︎`（外链与 vault 内资产，D77）与 `→`（应用内跳转，D80）。
 *
 * U+2197 后跟 U+FE0E（变体选择符 VS15）——不加它这个码位在部分字体下会按 emoji
 * 表现渲染成彩色箭头，与正文排版不搭。`→`（U+2192）本身就是文字表现，不需要选择符。
 *
 * 两个标记承载的是语义而不是强调（M145）：「会离开本应用」用 ↗︎、「应用内跳转」用 →，
 * 同一份文档里一眼能分辨哪条链接会把作者带出 Lumir。
 */
const EXTERNAL_LINK_MARK = "\u2197\uFE0E";
const INTERNAL_LINK_MARK = "\u2192";

/**
 * 标准链接的装饰类（change align-link-activation-dec11，ADR 0010 第 1 条「外观如实」）。
 * 链接色与尾标是**类别标识**，在不可激活处保留；手形只属于「点了会动作」的元素。vault 内的
 * 应用内笔记与资产需要解析基准（打开中的 vault 内 md 文件）——没有基准（vault 外只读文档、
 * 空工作区）时点击什么也不会发生，加 `cm-lp-link-inert` 让样式去掉手形。外链与纯锚点不需要
 * 基准，恒可激活。判据与激活路径（src/link-follow.ts 的 linkTargetAt）同源：都是「有没有基准」。
 */
function linkClassFor(kind: "external" | "internal" | "asset" | "anchor", ctx: PreviewContext): string {
  return linkInert(kind, ctx) ? "cm-lp-link cm-lp-link-inert" : "cm-lp-link";
}

/** 链接是否不可激活（需要解析基准而没有）：linkClassFor 与套链接图片的尾标（ImageWidget 的 link.inert）共用这一条判据。 */
function linkInert(kind: "external" | "internal" | "asset" | "anchor", ctx: PreviewContext): boolean {
  return (kind === "internal" || kind === "asset") && ctx.currentFilePath() === undefined;
}

/**
 * 链接渲染的尾部标记：`[title](target)` 渲染为 `title` + 标记，括号与目标源码隐藏
 *（隐藏走调用方的 replace 装饰，本 widget 只出标记）。标记是纯装饰——链接的
 * 可读文本是 title 本身，目标经 mark 的 `title` 属性给出（悬停可见、读屏可取），
 * 因此标记自身 `aria-hidden`，不参与阅读顺序。
 */
class LinkMarkWidget extends WidgetType {
  constructor(readonly mark: string) {
    super();
  }

  eq(other: LinkMarkWidget): boolean {
    return other.mark === this.mark;
  }

  toDOM(): HTMLElement {
    return createLinkMarkElement(this.mark);
  }
}

/** cell 里的 `\|`（转义管道符）渲染为一个可见的 `|`（change propose-table-selection-shape-dec09 裁决点 8「显示仍是竖线、表格不变形」；
 *  评审 r1 P2-2 编排方裁定 B）：反斜杠与管道符被同一个 replace 换成这一个字形，于是它也是一个 caret 步长（CM 的水平移动整体越过
 *  replace 区间）。删除的边界口径在 src/rect-edit.ts 的 expandEscapedPipe。 */
class EscapedPipeWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-lp-escaped-pipe";
    span.textContent = "|";
    return span;
  }
}

/** 零宽空槽（短行补出的空列、紧贴的 `||`）的插入点 widget。非零宽的空 cell 不用它——那里 slot 的空白作为文本留在 cell 的
 *  mark 里（editor-live-preview「空 cell 的编辑位置」）。 */
class EmptyTableCellWidget extends WidgetType {
  // selected：选区形状覆盖本格时整格着色（ADR 0009；探针 1.3——选中态必须落在 cell 元素自身，
  // 另挂一层 mark 在 widget 上完全不渲染）。
  constructor(readonly column: number, readonly header: boolean, readonly align: string, readonly selected = false) {
    super();
  }

  eq(other: EmptyTableCellWidget): boolean {
    return other.column === this.column && other.header === this.header && other.align === this.align && other.selected === this.selected;
  }

  // mousedown 交给编辑器（change propose-table-selection-shape-dec09）：默认的 ignoreEvent 让 CM 不处理 widget 内事件——
  // 单击 / 双击的原生行为会选中整张表（WKWebView 现场，Alex 2026-12-10 复现）、三击会选中整个 slot 的对齐空白。
  // 只放行单击 / 双击 / 三击的 mousedown，由 livePreview 的 mousedown 处理器统一落点：三击选该 cell 内容、
  // 单击 / 双击在空 cell 上落折叠光标到空 cell 落点。其余事件照旧忽略（既有行为不变）。
  ignoreEvent(event: Event): boolean {
    const detail = event.type === "mousedown" ? (event as MouseEvent).detail : 0;
    return !(detail >= 1 && detail <= 3);
  }

  toDOM(): HTMLElement {
    const cell = document.createElement("span");
    cell.className = "cm-lp-table-cell cm-lp-table-cell-empty" + (this.selected ? " " + CELL_SELECTED_CLASS : "");
    cell.setAttribute("role", this.header ? "columnheader" : "cell");
    cell.setAttribute("aria-colindex", String(this.column));
    cell.setAttribute("aria-label", t("D210"));
    cell.style.cssText = `grid-column:${this.column};text-align:${this.align}`;
    return cell;
  }
}

const tableMetadataCache = new WeakMap<EditorState, Map<string, TableModel[]>>();

// 表格发现依赖语法树的 Table 节点。两个真实桌面缺陷根源（M111 真实大文档
// 实证 + WebKit 复现）：
// 1) 后台解析在 WKWebView 走 500ms setTimeout 兜底（无 requestIdleCallback），
//    视口进入未解析区域时表格停在裸露源码态数秒；
// 2) syntaxTree(state) 是事务落地时的快照——后台解析推进后、Language.setState
//    落地前它是旧的；syntaxTreeAvailable 查的是 live context，不能用来决定信任
//    哪个快照（实证：isDone 为真时快照树仍缺 Table 节点，重建出裸露源码）。
// 因此一律取 ensureSyntaxTree 返回的 live context 最新树：已覆盖时 isDone 短路
//（零解析开销），未覆盖时同步推进至多 25ms（增量续跑已有进度），超时兜底回退
// 快照树。保证表格进入视口即正确渲染，不等后台调度。
function parseCoveredTree(state: EditorState, upto: number): ReturnType<typeof syntaxTree> {
  return ensureSyntaxTree(state, upto, 25) ?? syntaxTree(state);
}

function tableModels(state: EditorState, from: number, to: number): { models: TableModel[]; complete: boolean } {
  let ranges = tableMetadataCache.get(state);
  if (!ranges) {
    ranges = new Map();
    tableMetadataCache.set(state, ranges);
  }
  const key = `${from}:${to}`;
  const cached = ranges.get(key);
  if (cached) return { models: cached, complete: true };
  const doc = state.doc;
  const tree = parseCoveredTree(state, to);
  const tables = findTables((start, end) => doc.sliceString(start, end), doc.length, tree, from, to);
  // 树未覆盖发现范围（25ms 推进超时）时结果不完整，不缓存——等覆盖后重算，
  // 否则同状态同范围的后续重建会永久钉在残缺模型上。
  const complete = tree.length >= Math.min(to, doc.length);
  if (complete) ranges.set(key, tables);
  return { models: tables, complete };
}

function tableDiscoveryRange(view: EditorView): { from: number; to: number } {
  const margin = Math.max(view.state.doc.lineAt(view.viewport.from).length * 2, 2048);
  return {
    from: Math.max(0, view.viewport.from - margin),
    to: Math.min(view.state.doc.length, view.viewport.to + margin),
  };
}

// M115 真实桌面缺陷（双击表头选区漂到上方段落、视口上跳）：WKWebView 无
// requestIdleCallback，后台解析走 500ms setTimeout 兜底；ensureSyntaxTree 25ms
// 预算在 JSC 冷解析时不够，表格进入视口后停在裸露源码态、等 500ms tick 才翻转
// grid。翻转改变视口上方内容高度，滚动锚定随之移动视口——用户瞄准后、点击前
// 视口若移动，点击坐标便落在移位后的内容上。发现范围未覆盖时立即调度短延时
// 重试（previewRefresh 触发重算，每次再推进 ≤25ms 解析），把裸露窗口从 ~500ms
// 收敛到一两帧，让翻转在瞄准前完成；重试上限后仍回退后台 tick 兜底。
const discoveryRetry = new WeakMap<EditorView, { pending: boolean; count: number }>();
const DISCOVERY_RETRY_DELAY = 30;
const DISCOVERY_RETRY_MAX = 40;

function tableWrappers(view: EditorView) {
  const { from, to } = tableDiscoveryRange(view);
  const { models, complete } = tableModels(view.state, from, to);
  let retry = discoveryRetry.get(view);
  if (!retry) {
    retry = { pending: false, count: 0 };
    discoveryRetry.set(view, retry);
  }
  if (complete) {
    retry.count = 0;
  } else if (!retry.pending && retry.count < DISCOVERY_RETRY_MAX) {
    retry.pending = true;
    retry.count++;
    const token = retry;
    setTimeout(() => {
      token.pending = false;
      if (view.dom.isConnected) view.dispatch({ effects: previewRefresh.of(null) });
    }, DISCOVERY_RETRY_DELAY);
  }
  const wrappers = models
    .filter(isGridTable)
    .flatMap((table, index) => {
      const start = view.state.doc.lineAt(table.from).from;
      const label = t("D211", { index: index + 1 });
      return [
        // 触发钮的坐标系统（M240，rank 20 = 最外）：`position: relative` 让全屏触发钮
        // （绝对定位，见 ./table-trigger 的「别抄成跟着内容滚」）以**表格可视盒**为包含块，
        // 而横滚容器在它内侧——包含块在横滚容器之外的绝对定位元素不被该容器滚动 / 裁切。
        // 本层零样式足迹：无背景 / 边框 / 内外边距，静止帧与不装它时逐像素相同。
        BlockWrapper.create({
          tagName: "div",
          rank: 20,
          attributes: { class: TABLE_SLOT_CLASS },
        }).range(start, table.to),
        BlockWrapper.create({
          tagName: "div",
          rank: 10,
          attributes: { class: `${BLOCK_SCROLL_CLASS} ${TABLE_SCROLL_CLASS}`, role: "region", "aria-label": label, tabindex: "0" },
        }).range(start, table.to),
        BlockWrapper.create({
          tagName: "div",
          rank: 0,
          attributes: {
            class: "cm-lp-table",
            role: "table",
            "aria-label": label,
            "aria-colcount": String(table.columns),
            "aria-rowcount": String(table.rows.length),
            style: `--cm-lp-table-columns:${table.columns}`,
          },
        }).range(start, table.to),
      ];
    });
  return BlockWrapper.set(wrappers, true);
}

/** 表格全屏命中判定的结果：要克隆的 grid 元素 + 该表既有的读屏名。 */
export interface TableFullscreenTarget {
  table: HTMLElement;
  label: string;
}

/** grid 元素 → 目标：读屏名取元素上那份**既有**标签（`Markdown 表格 N`，唯一生成处在本文件
 *  的 tableWrappers 里），MUST NOT 在这里另写一份字面量。没有读屏名就不给目标
 *（`aria-modal` 的语义要求有名）。 */
function fullscreenTargetOf(grid: HTMLElement): TableFullscreenTarget | null {
  const label = grid.getAttribute("aria-label");
  return label === null ? null : { table: grid, label };
}

/**
 * `table.toggle-fullscreen` 的命中判定（M240）：命中返回「哪张表 + 它的读屏名」，否则 null
 * （命令据此不动作；「命中条件不满足时不消费事件」由装配层的命令级门承担，见 keys.ts 的
 * KeymapContext.commandGate）。
 *
 * 两个命中入口（spec 的命中条件 ②③）：
 *
 *   ① **表格滚动容器持焦**：容器元素本身就是「这张表当前渲染为 grid」的证据——装饰层只为
 *      `isGridTable`（矩形且未降级）的表建容器（同一个 filter，见 tableWrappers），降级表没有
 *      容器可言。这条不看 caret：滑块用户点了容器、或点了触发钮之后 caret 可能还留在原地。
 *   ② **caret 在表内**：先用模型判「落在一张当前渲染为 grid 的表内」（`fullscreenTableAt`
 *      的纯函数，判据与 ① 同源），再用 DOM 定位要克隆的元素——模型说能放大、DOM 里却还没有
 *      `.cm-lp-table`（首帧时序）时给 null，MUST NOT 拿一个半成品去克隆。
 *
 * MUST NOT 引入全文档扫描：模型来自视口有界的 `tableDiscoveryRange` + 缓存（既有纪律）。
 */
export function tableFullscreenTarget(view: EditorView): TableFullscreenTarget | null {
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof Element) {
    const container = active.closest(`.${TABLE_SCROLL_CLASS}`);
    const grid = container?.querySelector<HTMLElement>(".cm-lp-table") ?? null;
    if (grid !== null) {
      const target = fullscreenTargetOf(grid);
      if (target !== null) return target;
    }
  }
  const { from, to } = tableDiscoveryRange(view);
  const table = fullscreenTableAt(tableModels(view.state, from, to).models, view.state.selection.main.head);
  if (table === undefined) return null;
  const at = view.domAtPos(table.from).node;
  const grid = (at instanceof Element ? at : at.parentElement)?.closest<HTMLElement>(".cm-lp-table") ?? null;
  return grid === null ? null : fullscreenTargetOf(grid);
}

/**
 * 代码块的块级横滚容器（M180）：围栏 / 缩进代码块各包一层。
 *
 * 与表格容器并存：`EditorView.blockWrappers` 是 facet，多个值（表格一套 + 代码块一套）在
 * `RangeSet.iter(sets)` 里按 rank 合并，两套容器因此可以同时生效——实现期已实测确认，见
 * change line-wrap-options 的 design §4-0。rank 取 10（与表格容器同级；两者范围不会重叠）。
 *
 * 发现范围沿用表格的纪律：视口有界（`tableDiscoveryRange`），MUST NOT 全文档扫描。
 * 不复制表格那套「解析未覆盖 → 30ms 后 dispatch 重试」：容器不改变布局高度（无 padding /
 * 无 margin），晚一两帧出现只是让「可横滚」晚一点生效——不像表格 grid 翻转会把点击坐标
 * 挪走（M115 那类真实桌面缺陷）。
 *
 * 挂载由 `src/editor.ts` 的 `wrapExtensions` 决定（那边是折行扩展的唯一装配点）：只在
 * **md 模式 + 代码块不折行**时装。code 模式没有围栏渲染、天然没有容器；代码块折行时没有
 * 任何东西需要滚动，装了只会多出一个空的 `region`（spec 的「代码块折行可显式打开」明确
 * 要求那种口径下 MUST NOT 出现块内横向滚动容器）。
 */
export function codeBlockWrappers(view: EditorView) {
  const wrappers: Range<BlockWrapper>[] = codeBlocksIn(view).map((block) =>
    BlockWrapper.create({
      tagName: "div",
      rank: 10,
      attributes: {
        class: `${BLOCK_SCROLL_CLASS} cm-lp-codeblock-scroll`,
        role: "region",
        "aria-label": codeBlockLabel(block.index),
        tabindex: "0",
      },
    }).range(block.from, block.to),
  );
  return BlockWrapper.set(wrappers, true);
}

/**
 * 代码块触发钮的坐标系统（M277，BlockWrapper rank 20 = 最外）：`position: relative` 的唯一
 * 职责是给钮当包含块，机制与 `.cm-lp-table-slot` 逐条相同（见 ./table-trigger 的文件头）。
 *
 * 与 `codeBlockWrappers` 的**关键差异**：本层在 md 模式**无条件安装**（`src/editor.ts` 的
 * `wrapExtensions`），与 `editor.code_block_wrap` 无关——否则「打开代码块折行后复制钮无声消失」
 * 会变成一条要维护的开关，而它本该是结构性的。零足迹：无背景 / 边框 / 内外边距 / overflow，
 * 因此 M180 的「代码块折行时块内 MUST NOT 出现横向滚动容器」口径不变（slot 只是定位层）。
 */
export function codeBlockSlotWrappers(view: EditorView) {
  const wrappers: Range<BlockWrapper>[] = codeBlocksIn(view).map((block) =>
    BlockWrapper.create({
      tagName: "div",
      rank: 20,
      attributes: { class: CODEBLOCK_SLOT_CLASS },
    }).range(block.from, block.to),
  );
  return BlockWrapper.set(wrappers, true);
}

/** 一个代码块在装饰层眼里的全部事实（触发钮、命中判定与全屏内容共用同一份遍历）。 */
export interface CodeBlockInfo {
  /** 块范围（对齐整行，与容器同口径）。 */
  from: number;
  to: number;
  /** 块序数（读屏名 `Markdown 代码块 N` 里的 N）。 */
  index: number;
  /** info string（语言标记）；无则空串。 */
  info: string;
  /** 首行是否围栏行（`CodeMark`）——决定全屏里有没有头部条。 */
  head: boolean;
  /** 语法树节点（内容切片用）。 */
  node: SyntaxNode;
}

const codeBlockLabel = (index: number): string => t("D212", { index });

/**
 * 视口有界的代码块遍历（单一来源）：`codeBlockWrappers`、`codeBlockSlotWrappers` 与
 * `codeBlockAt` 全部走这一份，因此「触发钮挂在哪一块」「读屏名里的 N」与「命令命中哪一块」
 * 三处不可能漂移（REVIEW.md 「同一语义两处真源」条）。范围按整行取，与表格容器同口径。
 */
function codeBlocksIn(view: EditorView): CodeBlockInfo[] {
  const { from, to } = tableDiscoveryRange(view);
  const doc = view.state.doc;
  const blocks: CodeBlockInfo[] = [];
  let index = 0;
  parseCoveredTree(view.state, to).iterate({
    from,
    to,
    enter(ref) {
      if (!CODE_BLOCK_NODES.has(ref.name)) return;
      const start = doc.lineAt(ref.from).from;
      const end = Math.min(Math.max(doc.lineAt(Math.max(ref.from, ref.to - 1)).to, ref.to), doc.length);
      index++;
      const infoNode = ref.node.getChild("CodeInfo");
      blocks.push({
        from: start,
        to: end,
        index,
        info: infoNode === null ? "" : doc.sliceString(infoNode.from, infoNode.to),
        head: ref.node.getChild("CodeMark") !== null,
        node: ref.node,
      });
    },
  });
  return blocks;
}

/**
 * caret / 某位置落在哪个代码块里（`code-block.toggle-fullscreen` 与 `block.copy` 的命中判据）。
 *
 * 「在不在块里」沿用 `codeblockOnLine` 的既有判定（`codeBlockNodeAt`，MUST NOT 另写一份语法树
 * 上溯），块的 from / to / 序数 / info 由与装饰层**同一份遍历**给出。树未覆盖到该块时返回
 * null——命令因此不动作，而不是拿半成品去开浮层。
 */
export function codeBlockAt(view: EditorView, pos: number): CodeBlockInfo | null {
  if (codeBlockNodeAt(view.state, pos) === null) return null;
  const clamped = Math.min(Math.max(pos, 0), view.state.doc.length);
  return codeBlocksIn(view).find((block) => clamped >= block.from && clamped <= block.to) ?? null;
}

/** 代码块全屏浮层要的两样东西：按行 / token 切好的呈现计划 + 该块既有的读屏名。 */
export interface CodeBlockFullscreenTarget {
  render: CodeBlockRender;
  label: string;
}

/** 代码块节点 → 呈现计划：映射本体在 ./code-block-content（M634 起 harness 面板共用同一条，
 *  两侧的头部条 / info 语言 / 64 KiB 上限只有一份判据）。 */
function codeBlockRender(view: EditorView, block: CodeBlockInfo): CodeBlockRender {
  return planCodeBlockOfDocument(view.state.doc, block.node);
}

/** 触发钮点击与命令入口共同的「这块代码块的全屏内容」。 */
export function codeBlockFullscreenTarget(view: EditorView, from: number): CodeBlockFullscreenTarget | null {
  const block = codeBlockAt(view, from);
  if (block === null) return null;
  return { render: codeBlockRender(view, block), label: codeBlockLabel(block.index) };
}

/**
 * `block.copy` 的命中判据（M277）：caret 落在一张**当前渲染为 grid** 的表内，或落在一个围栏 /
 * 缩进代码块内。命中返回要复制的文档范围，否则 null。
 *
 * 两条判据都取自语法树与表格模型（MUST NOT 读 DOM）；范围内的文本由 `src/preview/block-copy.ts`
 * 现取——触发钮与命令入口共用同一份口径。优先序不需要定：表格 cell 里没有块级节点，两条判据
 * 天然互斥（design §5）。
 */
export function blockCopyTarget(view: EditorView): BlockCopyRange | null {
  const { from, to } = tableDiscoveryRange(view);
  const head = view.state.selection.main.head;
  const table = fullscreenTableAt(tableModels(view.state, from, to).models, head);
  if (table !== undefined) return { kind: "table", from: table.from, to: table.to };
  const block = codeBlockAt(view, head);
  return block === null ? null : { kind: "codeblock", from: block.from, to: block.to };
}

/**
 * `editor.focus-block-scroll` 的实现（M474）：把焦点交给 caret 所在块的**块级横滚容器**
 * （表格与围栏 / 缩进代码块共用同一个 `BLOCK_SCROLL_CLASS`，判据的单一来源在 keys.ts）。
 *
 * 与上面 `blockCopyTarget` 的分工：那条命令的命中判据取自语法树与表格模型，因为「这块能不能
 * 复制」是一个**关于文档**的判断（DOM 只是它的投影，两者可能不同步）；本命令的落点是一个
 * **DOM 元素本身**——判据与落点是同一个东西，读 DOM 就是读真源，故这里不绕模型（模型还说不出
 * 容器在不在：折行档按既有口径不装容器，那种档位下 caret 在代码块里也没有任何东西可滚动，
 * 命令静默无操作正是正确结果）。
 *
 * 无 caret 在块内、块没有容器（代码块折行档）、或不在 md 模式（code 模式没有块包装层）时
 * 一律无操作——命中即消费的语义由键位层统一承担，与其余编辑器命令一致。
 *
 * `preventScroll`：容器就在 caret 处、必然已在视口内；显式关掉聚焦引发的滚动，避开 WebKit
 * 那条「聚焦把阅读位置拽走」的旧账（M274，`widget-escape` 的 `focusPreservingReadingPosition`
 * 是同一个坑的另一侧）。
 *
 * 焦点进入容器后，`focusin` 处理器（本文件 `EditorView.domEventHandlers`）会核对 DOM 选区是否
 * 仍在 contentDOM 内——本命令触发时编辑器持焦、选区必然在，故那条处理器不介入、选区原样保留。
 */
export function focusBlockScroll(view: EditorView): void {
  const at = view.domAtPos(view.state.selection.main.head);
  const node = at.node instanceof Element ? at.node : at.node.parentElement;
  const container = node?.closest<HTMLElement>(`.${BLOCK_SCROLL_CLASS}`) ?? null;
  container?.focus({ preventScroll: true });
}

/**
 * 轨道 D 的 widget 命令实现（M132 收编进统一键位表）。
 *
 * 迁移前这些键由本文件的 domEventHandlers 手柄消费（焦点在滚动容器上时生效），键位因此
 * 散在第二处；现在它们进 keys.ts 的 KEY_BINDINGS，命中条件由绑定的 `when` 表达（事件
 * 目标是本容器），实现仍留在这里——要滚动的只有这个 widget 自己。步进与逃逸语义与原
 * 手柄逐字一致：左右 120px、Home→最左、End→最右、Escape→焦点交还编辑器。
 */
export function widgetCommands(view: EditorView): Record<WidgetCommandId, CommandRunner> {
  // M180：容器查找从 TABLE_SCROLL_CLASS 泛化为 BLOCK_SCROLL_CLASS——表格与代码块的横滚容器
  // 共用同一个 class（判据的单一来源在 keys.ts），这两条实现因此不需要各写一份。
  const containerOf = (event?: KeyboardEvent): HTMLElement | null => {
    const target = event?.target;
    if (!(target instanceof Element)) return null;
    return target.closest<HTMLElement>(`.${BLOCK_SCROLL_CLASS}`);
  };
  const onContainer = (event: KeyboardEvent | undefined, apply: (el: HTMLElement) => void): void => {
    const el = containerOf(event);
    if (el) apply(el);
  };
  return {
    "editor.widget-scroll-left": (event) => onContainer(event, (el) => { el.scrollLeft -= WIDGET_SCROLL_STEP_PX; }),
    "editor.widget-scroll-right": (event) => onContainer(event, (el) => { el.scrollLeft += WIDGET_SCROLL_STEP_PX; }),
    "editor.widget-scroll-home": (event) => onContainer(event, (el) => { el.scrollLeft = 0; }),
    "editor.widget-scroll-end": (event) => onContainer(event, (el) => { el.scrollLeft = el.scrollWidth; }),
    // Escape 不滚动：把焦点交还编辑器（随后按键回到文本上下文），与原手柄同语义。
    // 交还焦点走 focusPreservingReadingPosition（M280）：容器持焦期间 caret 可能在视口之外
    // （Tab 进来时同步过一次 DOM 选区、之后视口又滚走了），裸 focus 会把视口拽回光标处。
    "editor.widget-escape": (event) => onContainer(event, () => { focusPreservingReadingPosition(view); }),
  };
}

// ---------------------------------------------------------------------------
// doc-title / doc-meta 块（M218 A1）：实现已迁往 ./doc-title（M222 把它扩成两种
// 挂载机制，独立成模块）。有 fm 落点折叠进 FrontmatterWidget（见下方
// frontmatterDecorations）；无 fm 落点是 scroller 级节点 docTitleTop。
// ---------------------------------------------------------------------------

/** 指针按压窗口的接线（M259）：按下开窗（冻住显露判定用的选区），抬起 / 失焦 / 视图销毁
 *  关窗。窗口语义与关闭路径见 ./reveal-gate。返回 false 是刻意的——落点仍归 CM 的鼠标
 *  选区，这里只记一个窗口，不消费事件。 */
const pointerPressWindow = ViewPlugin.fromClass(
  class {
    constructor(readonly view: EditorView) {}

    destroy() {
      detachPointerPress(this.view);
    }
  },
  {
    eventHandlers: {
      mousedown(event, view) {
        if ((event as MouseEvent).button === 0) beginPointerPress(view);
        return false;
      },
    },
  },
);

/**
 * frontmatter 边界光标的事务级兜底（合同 C3 / C4，change cursor-visibility-oct23）。
 * 判定与分流住在 `frontmatter.ts` 的 `frontmatterCaretSpecs`（本模块只负责装配）：
 * 同一条语义只应有一处实现，单测直接钉那份判定矩阵。
 */
const frontmatterCaretFilter: Extension = EditorState.transactionFilter.of(frontmatterCaretSpecs);

export function livePreview(ctx: PreviewContext) {
  // frontmatter 的 replace 跨行，而插件装饰不允许替换换行符（CM6 硬限制），
  // 故走 StateField：文档或选区变化时重算。块范围的检测只在 `frontmatterBlockField`
  // 一处（见 frontmatter.ts），本层只消费它——与光标规范化共读同一个答案。
  // 重算时机另加 previewRefresh：折叠进 widget 的 doc-title 的 mtime 段经它到达。
  // 需要 ctx（doc-title 的标题/路径段/mtime），故装配在闭包内而非模块级。
  const frontmatterDecorations = StateField.define<DecorationSet>({
    create(state) {
      return frontmatterSet(state);
    },
    update(value, tr) {
      return tr.docChanged ||
        tr.selection ||
        tr.effects.some((e) => e.is(previewRefresh) || e.is(pointerPressFrame))
        ? frontmatterSet(tr.state)
        : value;
    },
    provide: (f) => EditorView.decorations.from(f),
  });

  function frontmatterSet(state: EditorState): DecorationSet {
    const fm = state.field(frontmatterBlockField, false);
    if (!fm) return Decoration.none;
    // 显露判据（change cursor-visibility-oct23）：从「选区覆盖整块」改为严格重叠
    // （`touchesSource`，与 callout 行 / 链接同一口径），判据选区仍取 M259 的按压快照
    // （见 ./reveal-gate）。覆盖整块的旧条件只会换一层 --sel 底色、不显露源码，且那个
    // 态在新口径下不可达（严格重叠先撤 widget），已删除。
    if (touchesSource(state, fm.from, fm.to)) return Decoration.none;
    return Decoration.set([
      Decoration.replace({
        widget: new FrontmatterWidget(fm.inner, docTitleForFrontmatter(state, ctx, fm)),
        block: true,
      }).range(fm.from, fm.to),
    ]);
  }

  return [
    livePreviewTheme,
    // 无 fm 落点的 doc-title（scroller 级节点，M222——不走 CM 装饰，原因见 doc-title.ts 文件头）。
    docTitleTop(ctx, previewRefresh),
    // 指针按压窗口（M259）：只影响显露判定用哪个选区，不产生任何装饰。
    pointerPressField,
    pointerPressWindow,
    // 块范围检测场（单一检测处）：必须排在 frontmatterDecorations 之前，后者 create 时依赖它。
    frontmatterBlockField,
    // 隐藏尾标后的指针落点修正（M539）：点击渲染内容末字之后，光标落到闭合标记之后。
    hiddenInlineTailCaretFilter,
    // frontmatter 边界光标的事务级兜底（C3 / C4，cursor-visibility-oct23）。
    frontmatterCaretFilter,
    // frontmatter 边界光标的聚焦规范化（C3）：装载 / 程序化选区留下的边界光标在编辑器
    // 获得焦点时显形。MUST NOT 放进 ViewPlugin.update——CM 禁止在更新进行中 dispatch，
    // DOM 事件回调里 dispatch 是既有写法（enterReplacedSource 同款）。
    EditorView.domEventHandlers({
      focus(_event, view) {
        normalizeFrontmatterCaret(view);
        return false;
      },
    }),
    frontmatterDecorations,
    mathBlockDecorations,
    // 块级公式行不归列表层的列带装饰（change show-quote-leading-whitespace-dec13）：与块级容器包装同读这一份 field。
    containerBlockLine.of((state, pos) => {
      let hit = false;
      state.field(mathBlockDecorations, false)?.between(pos, pos, (from, to) => {
        if (from <= pos && pos <= to) {
          hit = true;
          return false;
        }
      });
      return hit;
    }),
    mermaidBlockDecorations,
    mermaidSettleBridge,
    katexReadyBridge,
    blockGeometry,
    listDecorations,
    EditorView.blockWrappers.of(tableWrappers),
    // 嵌套次序：同一来源内按 rank，跨来源按 facet 次序（@codemirror/view 的 OpenWrapper：
    // `源序 × 102 + rank`，序号越大越在外）。代码块的 slot / 横滚容器由 editor.ts 另行装配、
    // 排在本扩展之后，故本包装取 Prec.lowest 落到 facet 末尾，保证包在所有块级包装之外。
    Prec.lowest(EditorView.blockWrappers.of(containerBlockWrappers)),
    EditorView.domEventHandlers({
      // 表格 cell 内双击落在对齐填充空白上（M113 真实桌面缺陷）：cell slot 含
      // 对齐 padding 空白，CM 双击的按类选词会把整段 padding 当「词」选中
      //（wordAt 对空白返回 null，不能用它判定，直接按裁剪后内容区间判断）。
      // 落点在 padding 上时拦截，改选裁剪后离点击处最近的实际词；落在实际内容
      // 上时保持默认（选中该词）。空 cell（无实际内容）：单击 / 双击落折叠光标到空 cell 落点。
      mousedown(event, view) {
        if (event.button !== 0) return false;
        // 三击（change propose-table-selection-shape-dec09，裁决点 7）：grid cell 内三击只选中该 cell 的内容区间，
        // 不选整行源码（整行跨着隐藏管道符，随后键入会删掉它们）。空 cell 落在空 cell 落点。cell 外交回 CM 的三击选行。
        if (event.detail === 3) {
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos === null) return false;
          const clamp = cellClamp(view.state, pos);
          if (clamp === null || !clamp.inside) return false;
          const content = cellContentRange(view.state, clamp);
          event.preventDefault();
          view.dispatch({
            selection: content.from < content.to ? { anchor: content.from, head: content.to } : { anchor: Math.min(clamp.from + 1, clamp.to) },
            userEvent: "select.pointer",
          });
          return true;
        }
        // 单击 / 双击（M113 双击选词 + 空 cell 落点修复）：空 cell 上没有词可选，原生单击 / 双击曾把选区扩成整张表
        //（WKWebView 现场，Alex 2026-12-10 复现）；这里落折叠光标到空 cell 落点，随后键入进这一格（零宽空槽的插入点 widget 同样走这里）。
        // 非空 cell 单击照旧交 CM 原生落点，非空 cell 双击落在对齐填充空白上时改选裁剪后离点击处最近的实际词。
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos === null) return false;
        const { from, to } = tableDiscoveryRange(view);
        const table = tableAt(tableModels(view.state, from, to).models, pos);
        if (!table || !isGridTable(table)) return false;
        const slot = tableRowsInRange(table, pos, pos)[0]?.slots.find((s) => pos >= s.from && pos <= s.to);
        if (!slot) return false;
        const text = view.state.doc.sliceString(slot.from, slot.to);
        const contentFrom = slot.from + (text.length - text.trimStart().length);
        const contentTo = slot.from + text.trimEnd().length;
        if (contentFrom >= contentTo) {
          // 空 cell（评审 r1-delta4 R5-P2-1）：⇧ 点击交给编辑器扩选（从原 anchor 成矩形）。不带 ⇧ 的单击也交给编辑器自己的指针选区——
          // 非零宽空 cell 的空白是格内文本位置，从这里起步的拖选照常成矩形；落点在松开时补正（见 mouseup：选区仍是折叠光标才挪到
          // 空 cell 落点）。双击没有词可选，以及零宽 slot 的插入点 widget（没有文本位置可让编辑器落点），按下即落折叠光标。
          if (event.shiftKey) return false;
          const landing = emptyCellLanding(slot);
          if (event.detail === 2 || (event.detail === 1 && slot.from === slot.to)) {
            event.preventDefault();
            view.dispatch({ selection: { anchor: landing }, userEvent: "select.pointer" });
            return true;
          }
          if (event.detail === 1) emptyCellPress.set(view, { doc: view.state.doc, from: slot.from, to: slot.to, landing });
          return false;
        }
        if (event.detail !== 2) return false;
        if (pos >= contentFrom && pos <= contentTo) return false;
        const clamped = Math.min(Math.max(pos, contentFrom), contentTo - 1);
        const target = view.state.wordAt(clamped);
        event.preventDefault();
        view.dispatch({
          selection: target
            ? { anchor: target.from, head: target.to }
            : { anchor: contentFrom, head: contentTo },
          userEvent: "select.pointer",
        });
        return true;
      },
      // 指针手势结束时的语法包裹外扩（M687，change semantic-selection-markdown-oct23）。
      //
      // 时机是**契约**：contentDOM 的 mouseup 早于 document 层 Quote 手势的 mouseup、也早于
      // window 层的按压窗口关闭（reveal-gate）——外扩因此落在两者之前，Quote 手势读到的
      // 就是外扩后的选区（探针读数见 design §4.2/§4.3）。拖拽期间 MUST NOT 外扩：
      // 隐藏段零宽时实时外扩没有视觉收益，中途改写选区又会与 CM 的鼠标选区状态机打架
      // （M259 的按压窗口就是为「布局在按压期间不动」而存在的）。
      //
      // 选区与 `pointerPressFrame.of(null)` 合并进**同一事务**：装饰只重建一次，撤下装饰
      // 与选中底色落在同一帧——分开两次 dispatch 会短暂出现「标记上屏但尚未进入选区」，
      // 正是本 change 要消除的形态（M285：选区可见范围 MUST 等于编辑器选区范围）。
      // 事务刻意不标 `select.pointer`：M539 的过滤器以该标注识别「指针落点」，这次改写不是
      // 一次新的落点；标成同类会给将来加判据的人埋歧义。
      //
      // 只装在 md 的 live preview 扩展组里（code 模式没有这层扩展，规则因此不生效）；
      // 只听 mouseup，键盘 / 程序化选区 MUST NOT 经过这里（delta 的「只适用于指针选区」）。
      // 只读面（vault 外会话）MUST NOT 外扩：只读编辑器不承载「选中后要编辑」的语义，外扩只
      // 会把用户没选的定界符塞进复制 / 摘录；门控取 `state.readOnly`（与 editor.ts 装
      // `EditorState.readOnly.of(!editable)` 的单一判据同源，不另看 contenteditable）。
      mouseup(event, view) {
        if (event.button !== 0) return false;
        // 空 cell 单击的落点补正（R5-P2-1）：按下交给了编辑器，松开时选区仍是该 slot 内的折叠光标（不是拖选）才挪到空 cell 落点。
        const press = emptyCellPress.get(view);
        emptyCellPress.delete(view);
        if (press !== undefined && view.state.doc === press.doc) {
          const main = view.state.selection.main;
          if (main.empty && main.head >= press.from && main.head <= press.to && main.head !== press.landing) {
            view.dispatch({ selection: { anchor: press.landing }, userEvent: "select.pointer" });
          }
        }
        if (view.state.readOnly) return false;
        const selection = view.state.selection;
        if (selection.ranges.every((range) => range.empty)) return false;
        // 跨 cell 的指针选区（cell 矩形 / 整行吸附）不进外扩：编辑单位是整格，外扩只会把隐藏定界符塞进端点
        //（editor-live-preview「指针选区的语法包裹外扩」，change propose-table-selection-shape-dec09）。
        if (selectionShape(view.state).kind !== "linear") return false;
        const expanded = expandSelectionToSyntax(view.state, selection);
        if (expanded.eq(selection)) return false;
        view.dispatch({ selection: expanded, effects: pointerPressFrame.of(null) });
        return false;
      },
      focusin(event, view) {
        // M180：容器 class 泛化后，代码块的横滚容器同样享有一条——「同判据同行为」，
        // 表格与代码块不允许出现一个能 Tab 聚焦保住选区、另一个不能。
        const target = event.target;
        if (!(target instanceof HTMLElement) || !target.matches(`.${BLOCK_SCROLL_CLASS}`)) return false;
        const selection = view.dom.ownerDocument.getSelection();
        if (!selection?.anchorNode || !view.contentDOM.contains(selection.anchorNode)) {
          view.focus();
          const anchor = view.domAtPos(view.state.selection.main.anchor);
          const head = view.domAtPos(view.state.selection.main.head);
          selection?.setBaseAndExtent(anchor.node, anchor.offset, head.node, head.offset);
          target.focus({ preventScroll: true });
        }
        return false;
      },
      wheel(event) {
        // M180：与 widget 键同判据——块级横滚容器（表格与代码块）都吃横向滚轮。
        const target = event.target instanceof Element ? event.target.closest<HTMLElement>(`.${BLOCK_SCROLL_CLASS}`) : null;
        if (!target || !event.deltaX) return false;
        target.scrollLeft += event.deltaX;
        event.preventDefault();
        return true;
      },
      // 焦点作用域的滚动键（Escape / Home / End / 左右方向键）不在此处：M132 已收编进
      // keys.ts 的 KEY_BINDINGS（when 限定事件目标在本容器内），实现见 widgetCommands。
      // 在这里留一份就是第二条键位旁路——本 change 的整个动因。
    }),
    footnoteIndexPlugin,
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;

        constructor(view: EditorView) {
          this.decorations = buildDecorations(view, ctx);
        }

        update(u: ViewUpdate) {
          const forced = u.transactions.some((tr) =>
            // pointerPressFrame：按压窗口的开 / 关本身不改变选区，但它决定显露判定用
            // 哪个选区（M259）——不开这条触发条件，解冻那一刻的装饰不会重建。
            // footnoteIndexReady：长文档的脚注定义索引在后台补齐（change add-gfm-footnotes-dec19，D3 = A）。
            tr.effects.some((e) => e.is(previewRefresh) || e.is(pointerPressFrame) || e.is(footnoteIndexReady)),
          );
          if (
            forced ||
            u.docChanged ||
            u.selectionSet ||
            u.viewportChanged ||
            syntaxTree(u.state) !== syntaxTree(u.startState)
          ) {
            this.decorations = buildDecorations(u.view, ctx);
          }
        }
      },
      { decorations: (v) => v.decorations },
    ),
  ];
}

// ```mermaid 围栏块可跨行，与 frontmatter/块级公式同约束走 StateField。
// 除 docChanged/selection 外，previewRefresh（渲染 settle）也触发
// 重算：settle 后缓存状态对象变更，widget eq 不等，CM 重新调用 toDOM。
// 语法树推进也必须触发重算（M110 真实桌面缺陷）：大文档装载（editor.reloadSession）调度时
// 增量解析尚未覆盖尾部围栏块，字段算出 Decoration.none；后台解析经
// Language.setState 事务推进，若不监听树变化，装饰永久缺失、围栏停留源码。
const mermaidBlockDecorations = StateField.define<DecorationSet>({
  create(state) {
    return mermaidBlockSet(state);
  },
  update(value, tr) {
    return tr.docChanged ||
      tr.selection ||
      tr.effects.some((e) => e.is(previewRefresh) || e.is(pointerPressFrame)) ||
      syntaxTree(tr.state) !== syntaxTree(tr.startState)
      ? mermaidBlockSet(tr.state)
      : value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// mermaid 异步 settle → previewRefresh 的桥（wikilink pending 范式的实现侧）：
// 渲染完成时强制装饰层重建。dispose 随 view 销毁。
// dispatch 会同步跑完整轮装饰重建，是典型的「后台回调」——超 16ms 预算时采样记一条
// slow_callback（重渲染毛刺的现场就在这里）。
const mermaidSettleBridge = ViewPlugin.fromClass(
  class {
    private unsubscribe: () => void;

    constructor(view: EditorView) {
      this.unsubscribe = onMermaidSettled(() => {
        sampleCallback("mermaid_settle", () => {
          view.dispatch({ effects: previewRefresh.of(null) });
        });
      });
    }

    destroy() {
      this.unsubscribe();
    }
  },
);

// KaTeX 懒加载就绪 → previewRefresh 的桥（与 mermaidSettleBridge 同形）：公式在库加载前按原文
// 显示，就绪时强制装饰层重建一次，widget 因 ready 字段不等而换成渲染结果。
const katexReadyBridge = ViewPlugin.fromClass(
  class {
    private unsubscribe: () => void;

    constructor(view: EditorView) {
      this.unsubscribe = onKatexReady(() => {
        if (!view.dom.isConnected) return;
        sampleCallback("katex_ready", () => {
          view.dispatch({ effects: previewRefresh.of(null) });
        });
      });
    }

    destroy() {
      this.unsubscribe();
    }
  },
);

// 块级数学公式 $$...$$ 可跨行，与 frontmatter 同约束走 StateField（插件装饰
// 不允许替换换行符）；词法扫描为单趟全文档字符循环，渲染在 widget toDOM
// 惰性发生且有缓存（见 math.ts），docChanged / selection 变化时重算。
//
// 语法树推进也必须重算（change fix-block-math-partial-tree-dec05）：部分快照下
// `codeContextAt` 返回 unknown、不发布装饰；后台解析经 Language.setState 事务推进树时
// 没有 doc / selection 变化，若字段不监听树比较，合法的围栏外公式会永久缺席、树覆盖后的
// 判定也不会收敛。比较口径与同文件 ViewPlugin 的 inline 装饰、mermaid StateField 同形。
const mathBlockDecorations = StateField.define<DecorationSet>({
  create(state) {
    return mathBlockSet(state);
  },
  update(value, tr) {
    // pointerPressFrame：按压窗口开 / 关不改选区，但决定显露判据用快照还是活选区（M259，
    // change fix-reveal-press-snapshot-dec14）——不监听它，抬起后公式不会补显露。
    // previewRefresh：KaTeX 懒加载就绪时由 katexReadyBridge 派发，块级公式从原文换成渲染结果。
    return tr.docChanged ||
      tr.selection ||
      tr.effects.some((e) => e.is(pointerPressFrame) || e.is(previewRefresh)) ||
      syntaxTree(tr.state) !== syntaxTree(tr.startState)
      ? mathBlockSet(tr.state)
      : value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** 空 cell 上一次不带 ⇧ 的单击按下：松开时据此把折叠光标补正到空 cell 落点（R5-P2-1）。文档变了即作废。 */
const emptyCellPress = new WeakMap<EditorView, { doc: Text; from: number; to: number; landing: number }>();

/** 选区形状覆盖的 cell 的 class（整格着色，src/style.css；合同：editor-live-preview「选区形状」的绘制合同段）。 */
const CELL_SELECTED_CLASS = "cm-lp-table-cell-selected";
/** cell 内线性选区的字形着色（只覆盖选中的可见字符，不越出 cell 盒）。 */
const CELL_TEXT_SELECTED_CLASS = "cm-lp-cell-text-selected";

function collectTableDecorations(view: EditorView, tables: readonly TableModel[], from: number, to: number, decos: Range<Decoration>[]): void {
  // 绘制读形状（单一来源 src/selection-shape.ts，经 selection-paint 的每 state 缓存）：矩形 / 吸附行的 cell
  // 与被线性完整包住的表的全部 cell 整格着色；拖拽进行中按活选区实时跟随。
  const paint = selectionPaint(view.state);
  const enclosed = new Set(enclosedTables(view.state, paint.linear, from, to).map((t) => t.from));
  if (paint.inCell && paint.inCell.from >= from && paint.inCell.to <= to) {
    decos.push(Decoration.mark({ class: CELL_TEXT_SELECTED_CLASS }).range(paint.inCell.from, paint.inCell.to));
  }
  for (const table of tables) {
    if (!isGridTable(table) || table.to < from || table.from > to) continue;
    const wholeTable = enclosed.has(table.from);
    for (const row of tableRowsInRange(table, from, to)) {
      const rowIndex = table.rows.indexOf(row);
      const line = view.state.doc.lineAt(row.from);
      decos.push(Decoration.line({ class: "cm-lp-table-row", attributes: { role: "row" } }).range(line.from));
      let cursor = line.from;
      row.slots.forEach((slot, column) => {
        if (cursor < slot.from) decos.push(Decoration.replace({}).range(cursor, slot.from));
        const attrs = {
          role: row.header ? "columnheader" : "cell",
          "aria-colindex": String(column + 1),
          style: `grid-column:${column + 1};text-align:${table.align[column] ?? "left"}`,
        };
        const selected = wholeTable || paint.cells.has(cellKey(table, rowIndex, column));
        const slotText = view.state.doc.sliceString(slot.from, slot.to);
        const empty = slotText.trim() === "";
        if (empty && slot.to === slot.from) {
          // 零宽空槽（短行尾部补出的空 cell，M142，见 table.ts 的 padShortRow；紧贴的 `||`）没有源码字节可承载文本位置，
          // 以插入点 widget 呈现（合同里写明的已知边界：「空 cell 的编辑位置」不变量只覆盖非零宽空 cell）。
          decos.push(Decoration.widget({ widget: new EmptyTableCellWidget(column + 1, row.header, table.align[column] ?? "left", selected) }).range(slot.from));
        } else {
          // 非零宽 slot（含只有对齐空白的空 cell）一律是 cell 自己的 mark：slot 的源码空白作为可编辑文本留在 cell 元素之内，
          // 折叠光标与原生 DOM 选区因此落在这一格的文本位置上，光标按文本行高绘制、IME 的 marked text 写进这一格
          //（editor-live-preview「空 cell 的编辑位置」，Alex 2026-12-10 真机现场）。MUST NOT 换回原子 replace widget：
          // widget 里没有文本位置，CM 只能把光标放在 widget 外缘——光标按 grid 行盒画成整行高、输入法把字写进相邻 cell。
          // 空态只由 cell 元素自身的 class 与属性表达（读屏名 D210「空单元格」、style.css 的最小高度）。
          const cls = "cm-lp-table-cell" + (empty ? " cm-lp-table-cell-empty" : "") + (selected ? " " + CELL_SELECTED_CLASS : "");
          decos.push(Decoration.mark({ class: cls, attributes: empty ? { ...attrs, "aria-label": t("D210") } : attrs }).range(slot.from, slot.to));
          if (!empty && slotText.includes("\\|")) {
            for (const at of escapedPipesIn(slotText)) decos.push(Decoration.replace({ widget: new EscapedPipeWidget() }).range(slot.from + at, slot.from + at + 2));
          }
        }
        cursor = slot.to;
      });
      if (cursor < row.to) decos.push(Decoration.replace({}).range(cursor, row.to));
    }
    const separator = view.state.doc.lineAt(table.separator.from);
    if (separator.to >= from && separator.from <= to) {
      decos.push(Decoration.line({ class: "cm-lp-table-separator", attributes: { "aria-hidden": "true" } }).range(separator.from));
      decos.push(Decoration.replace({}).range(separator.from, separator.to));
    }
  }
}

function buildDecorations(view: EditorView, ctx: PreviewContext): DecorationSet {
  const decos: Range<Decoration>[] = [];
  // 块范围读同一个检测场（frontmatter.ts 的单一检测处），不再第二次扫文档首部。
  const fm = view.state.field(frontmatterBlockField, false) ?? null;
  const { from, to } = tableDiscoveryRange(view);
  const tables = tableModels(view.state, from, to).models;
  // 容器里的块级结构：与 containerBlockWrappers 同一份清单（块盒由包装平移，块内的行不再自带竖线）。
  const blocks = containerBlocks(view);
  // 只在列表项里的代码块（评审 r1 P2-1）：没有引用层，引用的行装饰路径不会经过它们，项缩进在这里
  // 逐行隐藏（与引用里的代码行同一条 hideCodeLinePrefix、同一条 touchesSource 显露判据）。
  for (const block of blocks) {
    if (block.kind !== "code" || block.chain.quotes.length > 0) continue;
    for (const vr of view.visibleRanges) {
      const from = Math.max(block.from, vr.from);
      const to = Math.min(block.to, vr.to);
      if (from > to) continue;
      for (let line = view.state.doc.lineAt(from); ; line = view.state.doc.line(line.number + 1)) {
        if (!touchesSource(view.state, line.from, line.to)) {
          hideCodeLinePrefix(line, 0, containerPrefixLength(view.state.doc, line, block.chain), decos);
        }
        if (line.to >= to || line.number >= view.state.doc.lines) break;
      }
    }
  }

  // 表格动作钮群（M240 的放大 + M277 的复制，D3 的双入口）：每张**渲染为 grid** 的表一组
  // （判据与 tableWrappers 的 BlockWrapper 完全一致——同一份 models、同一个矩形性 + 非降级
  // 条件），挂在表头行行首，DOM 是绝对定位的按钮（见 ./block-trigger 的坐标系统说明）。
  // 降级表 / 非矩形表天然没有它们：那两类没有 `.cm-lp-table` 子树，装饰也不会走到这里。
  // 组内自左至右「复制 → 放大」——复制钮的偏移因此固定在放大钮左侧（见 style.css）。
  for (const table of tables) {
    if (!isGridTable(table)) continue;
    const head = view.state.doc.lineAt(table.from).from;
    const range = { kind: "table", from: table.from, to: table.to } as const;
    decos.push(
      Decoration.widget({
        widget: new BlockCopyTrigger(range, () => ctx.blockCopy()),
        side: -1,
      }).range(head),
    );
    decos.push(
      Decoration.widget({
        widget: new TableFullscreenTrigger(() => ctx.tableFullscreen()),
        side: -1,
      }).range(head),
    );
  }

  for (const vr of view.visibleRanges) {
    for (const table of tables) {
      if (isGridTable(table) || table.to < vr.from || table.from > vr.to) continue;
      const line = view.state.doc.lineAt(table.from);
      // 降级文案带原因与出错行号（M138）：同一句话既上屏（style.css 的 ::after
      // 经 data 属性取用）也进 aria-label，读屏与视觉看到的是同一份归因。
      const notice = degradationNotice(table, (pos) => view.state.doc.lineAt(pos).number);
      decos.push(Decoration.line({
        class: "cm-lp-table-degraded",
        attributes: { "aria-label": notice, "data-degraded": notice },
      }).range(line.from));
    }
    collectTableDecorations(view, tables, vr.from, vr.to, decos);
    collectSyntaxDecorations(view, vr.from, vr.to, fm, ctx, decos, tables, blocks);
    collectWikilinks(view, vr.from, vr.to, fm, ctx, decos);
    collectFootnotes(view, vr.from, vr.to, fm, tables, decos);
    // 跨 slot 边界的词法配对 span（`| $a | b$ |`）跳过：pipe 被 replace 隐藏，
    // 横跨它的 replace 装饰会吞并相邻 cell（M113 r1 review P2-1）；降级表保留
    // 原始 Markdown，cell 内也不渲染。完全落在单个 slot 内的 span 正常渲染。
    // 同行 $$...$$ 只渲染完全落在单个 slot 内的（M119）；表外同行/跨行 $$
    // 仍由 mathBlockSet 块级路径处理。
    collectInlineMath(view, vr.from, vr.to, fm,
      (f, t) => {
        const table = tableAt(tables, f);
        if (!table) return false;
        if (!isGridTable(table)) return true;
        const slot = tableRowsInRange(table, f, f)[0]?.slots.find((s) => f >= s.from && f < s.to);
        return !slot || t > slot.to;
      },
      (f, t) => {
        const table = tableAt(tables, f);
        if (!table || !isGridTable(table)) return false;
        const slot = tableRowsInRange(table, f, f)[0]?.slots.find((s) => f >= s.from && f < s.to);
        return slot !== undefined && t <= slot.to;
      },
      decos);
    // M399（Alex 裁决，推翻 M218 C1 的 0 高分隔模型）：顶层空行**不再**加
    // `cm-lp-block-separator` 压成零高——空段落行恒以正常行高渲染、光标可见
    //（合同：openspec/specs/editor-live-preview/spec.md「空行渲染不变量」）。
    // 原实现（空行 0 高 + callout/codeblock 邻接补高）让「行首 Enter / 空列表项退出 /
    // 删 marker」三连缺陷里的空行全部不可见；段距变大是裁决接受的代价。
  }
  return Decoration.set(decos, true);
}

/**
 * GFM 脚注的链接样式（change add-gfm-footnotes-dec19，editor-live-preview「GFM 脚注的识别与渲染」）。
 *
 * 只读适配模块（./footnotes）给出的区间与匹配结果，本文件不认节点名。有对应定义的引用点 `[^label]` 与有匹配
 * 引用的定义标签 `[^label]:` 整段落既有 `.cm-lp-link`（原文逐字可见，不隐藏任何字符、不加尾标）；无定义 / 无引用的
 * 保持原文。选区触及即撤下（与标准链接同一条 touchesSource 判据）；frontmatter 与降级表格内一律原文。
 * 长文档视口外未解析时索引不完整，引用点暂按「无定义」显示（外观如实），后台补齐后经 footnoteIndexReady 重建。
 */
function collectFootnotes(
  view: EditorView,
  vrFrom: number,
  vrTo: number,
  fm: FrontmatterBlock | null,
  tables: readonly TableModel[],
  decos: Range<Decoration>[],
): void {
  const { state } = view;
  const sites = footnotesIn(syntaxTree(state), state.doc, vrFrom, vrTo);
  if (sites.length === 0) return;
  const index = footnoteIndexOf(view);
  const blockCtx = { frontmatter: fm, tables };
  for (const site of sites) {
    if (site.to <= vrFrom || site.from >= vrTo) continue;
    if (!footnoteMatched(index, site)) continue;
    if (prunedByBlockContext(blockCtx, site.from, site.to)) continue;
    if (touchesSource(state, site.from, site.to)) continue;
    decos.push(Decoration.mark({ class: "cm-lp-link cm-lp-footnote" }).range(site.from, site.to));
  }
}

// 节点完全落在 frontmatter 内才跳过（防止相交判断误剪根节点导致整棵树不遍历）。
const inFrontmatter = (fm: FrontmatterBlock | null, from: number, to: number): boolean =>
  fm !== null && from >= fm.from && to <= fm.to;

function lineRanges(
  view: EditorView,
  from: number,
  to: number,
): { from: number }[] {
  const lines: { from: number }[] = [];
  const { doc } = view.state;
  let line = doc.lineAt(from);
  while (true) {
    lines.push({ from: line.from });
    if (line.to >= to || line.number >= doc.lines) break;
    line = doc.line(line.number + 1);
  }
  return lines;
}

/** 隐藏标记符（replace 为空）；extendAfter/Before 吃掉相邻一个空格。 */
/**
 * 引用 / callout 行的行装饰（change fix-quote-nesting-layout-dec08，容器平移不变量）。
 *
 * 一行的全部引用层合成一条装饰。第 k 层竖线的 x（从本行所在文档 / 容器的左缘量起）=
 * Σ_{j≤k} 列表项正文列（`--lp-ctx<j>`，ListLayout 按同一份 `containerChainAt` 写像素值）+
 * Σ_{j<k}（竖线宽 + 第 j 层内距）。行盒自己的 `border-left` 画「自层」o 的竖线、`padding-left`
 * 是自层内距（`--lp-quote-inset`），行盒的 `margin-left` = x_o；其余各层竖线与 callout 底色是
 * `::before` 的背景层（样式在 theme.ts 的 `.cm-lp-quote-nest` / `.cm-lp-quote-markerline`）。
 *
 * - 普通行：自层 = 最内层（o = n−1），外层竖线都在 margin 区里。单层、且不在列表项里的引用
 *   不带 `cm-lp-quote-nest`，装饰与修复前逐字节相同。
 * - **项首行**（评审 r1 P2-1）：链里某一段的列表项 marker 就在本行（`- > 引文`、`1. > 引文`），
 *   行盒不能整体平移过那个 marker——自层退到该项所在的容器（o = s*−1，可为 −1 = 不画自层竖线），
 *   项内各层（k ≥ s*）的竖线 / 底色画在行盒里、marker 之后；正文起点由 ListLayout 的列表行内距加
 *   `--lp-quote-after-marker`（= 项内各层「竖线 + 内距」之和）合成，marker 留在兄弟项的 marker 列。
 *
 * 内距与色值只引用 theme.ts 的变量名（`--lp-inset-*` / `--lp-callout-bar-*` / …），本函数不写任何
 * 像素或颜色字面值。
 */
/** 容器链的横向几何（单一取值点，change fix-quote-nesting-layout-dec08 / fix-container-block-geometry-dec09）：
 *  行装饰（quoteLineDecoration）与块级容器包装（containerBlockStyle）都从这里取每层的内距、
 *  竖线 x 与竖线颜色，MUST NOT 各算一份。x_k = Σ_{j≤k} 列表项正文列（`--lp-ctx<j>`）+
 *  Σ_{j<k}（竖线宽 + 第 j 层内距）；contentLeft = 最内层内容左缘（x_{n−1} + 竖线 + 内距）。 */
function chainColumns(items: readonly (SyntaxNode | null)[], infos: readonly (CalloutInfo | null)[]) {
  const n = infos.length;
  const inset = (k: number) => (infos[k] ? "var(--lp-inset-callout)" : "var(--lp-inset-quote)");
  const step = (k: number) => `var(--lp-quote-bar) + ${inset(k)}`;
  const ctx = (k: number) => (items[k] !== null ? `var(--lp-ctx${k}, 0px)` : null);
  // 第 k 层竖线的颜色：唯一的「层级 → 颜色」取值点（评审 r2 P3-1）。callout 取族色；普通引用
  // 按**是否最内层**取 `--lp-inner-bar-quote` / `--lp-outer-bar-quote`——与竖线画在行盒边框、
  // ::before 层还是块级包装上无关，同一条竖线因此逐行同色。
  const barColor = (k: number) => {
    const info = infos[k];
    if (info) return `var(--lp-callout-bar-${info.family})`;
    return k === n - 1 ? "var(--lp-inner-bar-quote)" : "var(--lp-outer-bar-quote)";
  };
  const barX: string[] = [];
  const terms: string[] = [];
  for (let k = 0; k < n; k++) {
    const c = ctx(k);
    if (c) terms.push(c);
    barX.push(terms.length > 0 ? terms.join(" + ") : "0px");
    terms.push(step(k));
  }
  return { n, inset, step, ctx, barColor, barX, contentLeft: terms.join(" + ") };
}

/** 容器里的块级结构（代码块 / 渲染为 grid 的表格 / 块级公式）：块级容器包装与行装饰共用这一份
 *  清单（change fix-container-block-geometry-dec09）。范围按整行（块首行行首 → 块尾），与各自
 *  既有的 BlockWrapper 同范围；只收首行容器链里有引用层的块，顶层块不包、逐字节不变。视口有界：
 *  代码块与表格沿用 `tableDiscoveryRange` 的发现范围，公式只读该范围内的块级公式装饰。 */
interface ContainerBlock {
  readonly from: number;
  readonly to: number;
  readonly kind: "code" | "table" | "math";
  readonly chain: ContainerChain;
}

function containerBlocks(view: EditorView): ContainerBlock[] {
  const { from, to } = tableDiscoveryRange(view);
  const doc = view.state.doc;
  const tree = parseCoveredTree(view.state, to);
  const out: ContainerBlock[] = [];
  const push = (start: number, end: number, kind: ContainerBlock["kind"]) => {
    const line = doc.lineAt(start);
    const chain = containerChainAt(tree, line);
    // 引用链里的块，或只在列表项里的块（评审 r1 P2-1：列表项也是容器，块左缘落在项正文列）。
    if (chain.quotes.length > 0 || chain.tail !== null) out.push({ from: line.from, to: end, kind, chain });
  };
  for (const block of codeBlocksIn(view)) push(block.from, block.to, "code");
  for (const table of tableModels(view.state, from, to).models) {
    if (isGridTable(table)) push(table.from, table.to, "table");
  }
  view.state.field(mathBlockDecorations, false)?.between(from, to, (start, end) => {
    push(start, end, "math");
  });
  return out.sort((a, b) => a.from - b.from);
}

/** 块级容器包装的内联样式：块盒左缘 = 最内层内容左缘（padding-left），每层竖线与 callout 底色
 *  画在包装的 ::before 里（与行装饰同一份 chainColumns），`--lp-ctx<k>` 取 ListLayout 的同一份写值。 */
function containerBlockStyle(block: ContainerBlock, calloutOf: (node: SyntaxNode) => CalloutInfo | null, ctxStyle: string): string {
  const infos = block.chain.quotes.map(calloutOf);
  const { n, barColor, barX, contentLeft } = chainColumns(block.chain.items, infos);
  // 竖线与底色分两层（评审 r1 P3-1）：竖线在 ::after（选区层之上，选中时与段落行的边框竖线一样
  // 可见），callout 底色留在 ::before（低于代码块底板）。
  const bars: string[] = [];
  const barPos: string[] = [];
  const barSize: string[] = [];
  for (let k = 0; k < n; k++) {
    const color = barColor(k);
    bars.push(`linear-gradient(${color}, ${color})`);
    barPos.push(`calc(${barX[k]}) 0`);
    barSize.push("var(--lp-quote-bar) 100%");
  }
  const images: string[] = [];
  const positions: string[] = [];
  const sizes: string[] = [];
  for (let k = n - 1; k >= 0; k--) {
    const info = infos[k];
    if (!info) continue;
    const tint = `var(--lp-callout-tint-${info.family})`;
    images.push(`linear-gradient(${tint}, ${tint})`);
    positions.push(`calc(${barX[k]}) 0`);
    sizes.push(`calc(100% - (${barX[k]})) 100%`);
  }
  // 块左缘 = 最内层引用的内容左缘 + 引用之内那一个列表项的项正文列（只在列表项里时只有后者）。
  const tail = block.chain.tail !== null ? `var(--lp-ctx${n}, 0px)` : "";
  const left = [contentLeft, tail].filter((term) => term !== "").join(" + ") || "0px";
  const style = [`--lp-block-left:calc(${left})`];
  if (bars.length > 0) style.push(`--lp-block-bars:${bars.join(", ")}`, `--lp-block-bar-pos:${barPos.join(", ")}`, `--lp-block-bar-size:${barSize.join(", ")}`);
  if (images.length > 0) style.push(`--lp-quote-layers:${images.join(", ")}`, `--lp-quote-layer-pos:${positions.join(", ")}`, `--lp-quote-layer-size:${sizes.join(", ")}`);
  return ctxStyle === "" ? style.join(";") : `${ctxStyle};${style.join(";")}`;
}

/** 容器里块级结构的包装（rank 30 = 最外，包在代码块 / 表格各自的 slot 之外）：块盒随容器平移，
 *  横滚容器宽度随之收窄（max-inline-size 取包装的内容盒），竖线沿块的行连续。 */
function containerBlockWrappers(view: EditorView) {
  const layout = view.plugin(listLayoutPlugin);
  const cache = new Map<number, CalloutInfo | null>();
  const calloutOf = (node: SyntaxNode): CalloutInfo | null => {
    let hit = cache.get(node.from);
    if (hit === undefined) {
      hit = detectCallout(view.state.doc, node);
      cache.set(node.from, hit);
    }
    return hit;
  };
  const wrappers = containerBlocks(view).map((block) =>
    BlockWrapper.create({
      tagName: "div",
      rank: 30,
      attributes: {
        class: "cm-lp-container-block",
        style: containerBlockStyle(block, calloutOf, layout?.containerCtxStyle(view, view.state.doc.lineAt(block.from), true) ?? ""),
      },
    }).range(block.from, block.to),
  );
  return BlockWrapper.set(wrappers, true);
}

/** 容器块内行的装饰：只保留最内层的文字色 / 字号档（引用 / callout 类），几何交给块级包装。 */
function inBlockLineDecoration(
  chain: ContainerChain,
  calloutOf: (node: SyntaxNode) => CalloutInfo | null,
  fallback: SyntaxNode,
): Decoration {
  const quotes = chain.quotes.length > 0 ? chain.quotes : [fallback];
  const inner = calloutOf(quotes[quotes.length - 1]);
  const cls = inner ? `cm-lp-callout-line cm-lp-callout-fam-${inner.family}` : "cm-lp-quote-line";
  return Decoration.line({ class: `${cls} cm-lp-quote-inblock` });
}

function quoteLineDecoration(
  chain: ContainerChain,
  calloutOf: (node: SyntaxNode) => CalloutInfo | null,
  fallback: SyntaxNode,
  line: Line,
): Decoration {
  // 链为空只在解析树未覆盖本行时出现：退回「本节点单层」，下一次构建收敛。
  const quotes = chain.quotes.length > 0 ? chain.quotes : [fallback];
  const items = chain.quotes.length > 0 ? chain.items : [null];
  const infos = quotes.map(calloutOf);
  const n = quotes.length;
  const inner = infos[n - 1];
  const classes: string[] = [];
  if (inner) classes.push("cm-lp-callout-line", `cm-lp-callout-fam-${inner.family}`);
  else classes.push("cm-lp-quote-line");
  // callout 的首 / 末行补白与圆角：取包住本行的任一层 callout（最内层是普通引用、外层是 callout
  // 时，该 callout 的首 / 末行就是这条引用行——补白照样落在它上面，外层底色随 ::before 一起延伸）。
  if (infos.some((info) => info !== null && line.from === info.firstLineFrom)) classes.push("cm-lp-callout-first");
  if (infos.some((info) => info !== null && line.to === info.lastLineTo)) classes.push("cm-lp-callout-last");
  // 最外层那个 marker 落在本行的列表项所在的段（-1 = 没有）。
  const markerSegment = items.findIndex((item) => {
    const mark = item?.getChild("ListMark");
    return mark !== null && mark !== undefined && mark.from >= line.from && mark.from <= line.to;
  });
  if (n === 1 && items[0] === null) return Decoration.line({ class: classes.join(" ") });
  classes.push("cm-lp-quote-nest");
  const own = markerSegment >= 0 ? markerSegment - 1 : n - 1;
  const { inset, step, ctx, barColor, barX } = chainColumns(items, infos);
  const margin = own >= 0 ? barX[own] : "0px";
  const images: string[] = [];
  const positions: string[] = [];
  const sizes: string[] = [];
  // 背景层先写的在上：先全部非自层竖线，再由内向外的 callout 底色（内层底色盖住外层）。
  for (let k = 0; k < n; k++) {
    if (k === own) continue;
    const color = barColor(k);
    images.push(`linear-gradient(${color}, ${color})`);
    positions.push(`calc(${barX[k]}) 0`);
    sizes.push("var(--lp-quote-bar) 100%");
  }
  let outerTint: string | null = null;
  for (let k = n - 1; k >= 0; k--) {
    const info = infos[k];
    if (!info || k === own) continue;
    const tint = `var(--lp-callout-tint-${info.family})`;
    images.push(`linear-gradient(${tint}, ${tint})`);
    positions.push(`calc(${barX[k]}) 0`);
    // 自层之外的底色：外层（k < o）只铺到行盒左缘为止，行盒里由自层底色接手；项首行上项内的
    // 层（k > o）铺到行尾。
    sizes.push(k < own ? `calc((${margin}) - (${barX[k]})) 100%` : `calc(100% - (${barX[k]})) 100%`);
    if (k < own) outerTint ??= tint;
  }
  const style = [`--lp-quote-margin:calc(${margin})`];
  if (images.length > 0) {
    style.push(`--lp-quote-layers:${images.join(", ")}`, `--lp-quote-layer-pos:${positions.join(", ")}`, `--lp-quote-layer-size:${sizes.join(", ")}`);
  }
  if (markerSegment < 0) {
    // 最内层是普通引用、外面套着 callout：行盒本身仍在那个 callout 的底色里。
    if (!inner && outerTint) style.push(`--lp-quote-bg:${outerTint}`);
    return Decoration.line({ class: classes.join(" "), attributes: { style: style.join(";") } });
  }
  classes.push("cm-lp-quote-markerline");
  const ownInfo = own >= 0 ? infos[own] : null;
  const ownBg = ownInfo ? `var(--lp-callout-tint-${ownInfo.family})` : outerTint;
  const after: string[] = [];
  for (let k = markerSegment; k < n; k++) {
    if (k > markerSegment) {
      const c = ctx(k);
      if (c) after.push(c);
    }
    after.push(step(k));
  }
  style.push(
    `--lp-quote-inset:${own >= 0 ? inset(own) : "0px"}`,
    `--lp-own-bar-w:${own >= 0 ? "var(--lp-quote-bar)" : "0px"}`,
    `--lp-own-bar-c:${own >= 0 ? barColor(own) : "transparent"}`,
    `--lp-own-bg:${ownBg ?? "transparent"}`,
    `--lp-quote-after-marker:calc(${after.join(" + ")})`,
  );
  return Decoration.line({ class: classes.join(" "), attributes: { style: style.join(";") } });
}

/** 引用前缀里、位于某个 `>` 之前的空白段（行首缩进，以及两层 `>` 之间多出的缩进）。紧跟在 `>`
 *  之后的那一个空白是该 `>` 的分隔符，由 QuoteMark 的隐藏装饰吃掉（hideMark 的 eatSpaceAfter），
 *  这里跳过它，两条 replace 不重叠。只扫前缀：遇到第一个既非空白也非 `>` 的字符即停。 */
/** 容器里代码块首行之后的行：整段容器前缀（`>` 与项缩进）在渲染态隐藏（change fix-container-block-geometry-dec09）。 */
function hideCodeLinePrefix(line: Line, from: number, to: number, decos: Range<Decoration>[]): void {
  if (to > from) decos.push(Decoration.replace({}).range(line.from + from, line.from + to));
}

function hideQuoteIndent(line: Line, decos: Range<Decoration>[], lazy: boolean): void {
  for (const run of quotePrefixIndentRuns(line.text, lazy)) decos.push(Decoration.replace({}).range(line.from + run.from, line.from + run.to));
}

// 引用前缀的 `>` 计数与空白段：indent-columns.ts 的 `lineQuoteDepth` / `quotePrefixIndentRuns`（change unify-container-predicates-dec14）。

function hideMark(
  view: EditorView,
  from: number,
  to: number,
  decos: Range<Decoration>[],
  eatSpaceAfter: boolean,
  eatSpaceBefore: boolean,
): void {
  const { doc } = view.state;
  let f = from;
  let t = to;
  if (eatSpaceAfter && doc.sliceString(t, t + 1) === " ") t += 1;
  if (eatSpaceBefore && doc.sliceString(f - 1, f) === " ") f -= 1;
  decos.push(Decoration.replace({}).range(f, t));
}

function collectCodeTokens(
  view: EditorView,
  node: SyntaxNode,
  vrFrom: number,
  vrTo: number,
  decos: Range<Decoration>[],
): void {
  const text = node.getChild("CodeText");
  if (!text) return;
  const info = node.getChild("CodeInfo");
  const code = view.state.doc.sliceString(text.from, text.to);
  const tokens = highlightCode(code, info ? view.state.doc.sliceString(info.from, info.to) : "");
  for (const token of tokens) {
    // 只出视口内的 token：长块在视口外的那部分扫描过但不建装饰（视口增量义务）。
    if (text.from + token.to < vrFrom || text.from + token.from > vrTo) continue;
    decos.push(Decoration.mark({ class: token.cls }).range(text.from + token.from, text.from + token.to));
  }
}

/**
 * 行内 code 药丸的选中态分段（M295，Alex 2026-09-29 裁决「选中的药丸 = 选区带的一部分」）。
 *
 * 缺陷：药丸自带的底色（theme.ts 的 `.cm-lp-inline-code`）是 **in-flow 行内底色**，按 CSS 绘制
 * 顺序排在 `drawSelection` 的负 z-index 选区层（`.cm-selectionLayer`）**之后** ⇒ 药丸盒内读到的是
 * 药丸自己的灰，选中与未选中**逐像素同色**（M288 代码块是同一条机制；M291 已把这批 in-flow 表面
 * 登记为「未收口」）。M285 的「逐字符覆盖」判据是几何层，对药丸恒真——带矩形确实盖着药丸，
 * 只是被药丸底色挡住。
 *
 * 修法：把被选区盖住的那一段的底色**换挡到 `--sel-band`**（带本身画不出来，只能由药丸自己换挡）。
 * 选「换挡」而不是「让位（transparent）」是几何决定的：带的矩形按文档位置算、边界落在**文本盒**
 * 上（实测：选区 == 药丸时带 x 为 464..777、药丸盒 459..782），让位会让药丸两端各露 5px 纸色缺口。
 *
 * 拆段的几何不变量是**零位移**：药丸原本是一个盒子（左右各 5px 内边距 + r5 圆角），拆成 N 段后
 * 每段默认都带一份内边距与圆角，故按**位置**归零——不落在药丸左端的段去掉左内边距与左圆角
 * （`-flat-left`），不落在右端的去掉右侧（`-flat-right`）。段宽总和与拆前逐值相同、字形坐标不动
 * （M259 按压窗口的前提：同一屏幕坐标的落点判定 MUST NOT 跨布局）。
 *
 * 判据选区取**活选区**（`view.state.selection`），刻意不用 reveal-gate 的按压快照：本改动只改颜色
 * 与内边距的归属、不改布局，而选区带本身跟随活选区——用药丸高亮才会与带同步（用快照会让药丸的
 * 高亮滞后到 mouseup）。
 */
function pushInlineCodeMarks(
  decos: Range<Decoration>[],
  from: number,
  to: number,
  ranges: readonly { from: number; to: number }[],
): void {
  // 选区与药丸的交集段。CM 的 Selection.ranges 已归一（有序、不重叠），这里仍做一次合并——
  // 多区间选区命中同一药丸时，不相邻的交集段之间必须保持「未覆盖」形态。
  const covered: [number, number][] = [];
  for (const r of ranges) {
    if (r.from === r.to) continue;
    const a = Math.max(r.from, from);
    const b = Math.min(r.to, to);
    if (a >= b) continue;
    const last = covered[covered.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else covered.push([a, b]);
  }
  const push = (a: number, b: number, selected: boolean): void => {
    if (a >= b) return;
    const classes = ["cm-lp-inline-code"];
    if (a > from) classes.push("cm-lp-inline-code-flat-left");
    if (b < to) classes.push("cm-lp-inline-code-flat-right");
    if (selected) classes.push("cm-lp-inline-code-sel");
    decos.push(Decoration.mark({ class: classes.join(" ") }).range(a, b));
  };
  let cursor = from;
  for (const [a, b] of covered) {
    push(cursor, a, false);
    push(a, b, true);
    cursor = b;
  }
  push(cursor, to, false);
}

function collectSyntaxDecorations(
  view: EditorView,
  vrFrom: number,
  vrTo: number,
  fm: FrontmatterBlock | null,
  ctx: PreviewContext,
  decos: Range<Decoration>[],
  tables: readonly TableModel[] = [],
  blocks: readonly ContainerBlock[] = [],
): void {
  const { doc } = view.state;
  // 光标/选区严格落入某范围时该处显露源码（M110：callout/引用行的编辑进入
  // 路径——光标所在行显示 > 与 [!type] 原文，其余行保持渲染态）。严格重叠
  // 口径与 math/mermaid 的选区显露一致（空光标在行首不触发）。判据与判据选区
  // 的唯一出处是 ./reveal-gate（M259：按压期间取按下瞬间的快照）。
  const touchesSelection = (from: number, to: number): boolean => touchesSource(view.state, from, to);
  // callout 内容行与普通段落同判、按节点显露（change unify-quote-prefix-reveal-dec14，Alex 2026-12-14 裁决 2a）：
  // M119 的行级显露已退役。calloutOf 只给行装饰（竖线 / 族色）与首行标记用。
  const calloutCache = new Map<number, CalloutInfo | null>();
  const calloutOf = (node: SyntaxNode): CalloutInfo | null => {
    let hit = calloutCache.get(node.from);
    if (hit === undefined) {
      hit = detectCallout(doc, node);
      calloutCache.set(node.from, hit);
    }
    return hit;
  };
  // 判据本身（强调范围含端点相接、链接严格重叠，以及「强调祖先显露 ⇒ 子树
  // 整段显露」）的单一出处是 ./inline-render-state——指针落点修正（hidden-tail-caret.ts）调用同一份，
  // 装饰层隐藏什么、落点修正才修什么（change fix-emphasis-nested-inline-dec12，评审 r1 P2-1）。
  // 选区与节点范围相接即该范围整段显露源码（M168 真实桌面缺陷：光标放在 `**粗体**`
  // 的内容里仍是渲染态，`**` 被隐藏、进不了编辑态）。与链接整条显露同族（M145），
  // 区别是**含端点**：范围两端邻接位两侧都是隐藏标记（端点左是隐藏的定界符、右是
  // 隐藏的收尾定界符），停在端点上的 caret 坐标退化、也编辑不到定界符，端点相接一并
  // 显露才能让「光标所在范围」始终有可编辑的原文。适用面只看渲染态是否隐藏标记：
  // 强调系（Emphasis / StrongEmphasis / Strikethrough）隐藏 `*` / `_` / `~`；
  // 行内代码不隐藏反引号（渲染态既有 `` `code` `` 原文），故不并入本条。
  // 判据与判据选区同样出自 ./reveal-gate（M259 的缺陷就落在这条判据上：点击粗体时
  // `**` 的重新占宽把光标下的文字右移，按压期间的落点重算因此偏移 1–2 字符）。
  const revealRangeSource = (from: number, to: number): boolean =>
    rangeRevealsSource(view.state, from, to);
  // 块上下文剪枝（frontmatter 块内 / 降级表格内一律原文）的判据同样出自 ./inline-render-state，
  // 这里传入本次重建已算好的 fm 与表格模型，落点修正侧按需现算同一份。
  const blockCtx = { frontmatter: fm, tables };
  syntaxTree(view.state).iterate({
    from: vrFrom,
    to: vrTo,
    enter(ref) {
      if (prunedByBlockContext(blockCtx, ref.from, ref.to)) return false;
      // 表格内放行 inline 装饰（InlineCode / 强调系，cell 里的 `code`、**粗体**
      // 应有 live preview 样式）；块级与 replace 型装饰仍跳过，避免干扰 grid
      // 布局。降级表格整棵剪枝，保留原始 Markdown。
      // `URL`（M272 的裸 URL / 定义行 / 角括号自动链接）与 `Link` 同档放行：cell 内外
      // 的同一串 URL 行为必须一致（D4）。
      const table = tableAt(tables, ref.from, ref.to);
      const name = ref.name;
      if (table && name !== "InlineCode" && name !== "Emphasis" &&
          name !== "StrongEmphasis" && name !== "Strikethrough" && name !== "Link" &&
          name !== "URL") return;

      if (name === "Paragraph" && ref.node.parent?.name === "Document") {
        const first = doc.lineAt(ref.from);
        const lastFrom = doc.lineAt(ref.to).from;
        for (const line of lineRanges(view, Math.max(ref.from, vrFrom), Math.min(ref.to, vrTo))) {
          const classes = ["cm-lp-paragraph"];
          if (line.from === first.from) classes.push("cm-lp-paragraph-start");
          if (line.from === lastFrom) classes.push("cm-lp-paragraph-end");
          decos.push(Decoration.line({ class: classes.join(" ") }).range(line.from));
        }
      }

      if (/^ATXHeading[1-6]$/.test(name)) {
        const level = name.slice(-1);
        const headingLine = doc.lineAt(ref.from);
        decos.push(Decoration.line({ class: `cm-lp-h${level}` }).range(headingLine.from));
        // 隐藏开头与结尾的 # 标记串（连同相邻一个空格）——但光标/选区触及该标题行时
        // 显露原文（M297 缺陷修复：此前无条件隐藏，是本仓唯一没有 reveal 判据的隐藏标记，
        // 光标落在标题行上仍看不到 `#`、进不了编辑态，Alex 2026-10-01 实测）。
        // 判据取**整行含端点相接**（`rangeRevealsSource` 施加在 headingLine 上）：行级口径
        // 与 QuoteMark（:1224）/ HorizontalRule（:1232）/ callout 首行同族——标题的定界符是
        // 行级概念，不是行内范围；含端点则覆盖行首那一位，严格重叠在空光标落于 `line.from`
        // 时为假，而「把光标移到行首改 `#`」正是最自然的编辑入口。取行范围而非节点范围还
        // 照顾带缩进的 ATX 标题（`  # 标题` 的节点起点在 `#` 上、不在行首）。
        // 只 gate 标记隐藏：标题的字号 / 字重 / 字距等层级样式在显露态照常保留（编辑时仍
        // 看得出这是几级标题）——与「强调范围显露时撤下样式」的差别在于标题的样式不遮蔽字符。
        if (!revealRangeSource(headingLine.from, headingLine.to)) {
          // 隐藏 span 的单一出处：syntax-envelope 与外扩共用同一份节点 / 可见区间判据。
          const env = headingEnvelope(ref.node, doc);
          if (env !== null) for (const h of env.hidden) decos.push(Decoration.replace({}).range(h.from, h.to));
        }
        return;
      }

      if (name === "StrongEmphasis" || name === "Emphasis" || name === "Strikethrough") {
        // 显露态整段显露源码、不进入子树：光标落在该范围内（含端点，M168）；callout 内容行与普通
        // 段落同判（裁决 2a）。判据出自 ./inline-render-state（祖先显露的情形在这里
        // 天然不可达——显露的祖先已在本分支剪枝，判据里的祖先检查与剪枝同义）。
        if (!emphasisRendered(view.state, ref.node, blockCtx)) {
          // 强调里的图片随强调显露并显（change add-image-reveal-and-cmd-enter-dec12，评审 r1 P2-1；编排方裁修法一）：这里
          // return false 剪掉子树，Image / Link 分支都走不到，故就地按显露态落同一份 pushImageRef（套链接的图片挂在链接末尾）。
          // 能走到这个节点说明祖先没剪、块上下文也没剪；表格 cell 里的标准图片本就保持源码，同样跳过。
          if (!table) revealImagesIn(ref.node, doc, ctx, decos);
          return false;
        }
        const cls =
          name === "StrongEmphasis"
            ? "cm-lp-strong"
            : name === "Emphasis"
              ? "cm-lp-em"
              : "cm-lp-strike";
        decos.push(Decoration.mark({ class: cls }).range(ref.from, ref.to));
        // 隐藏定界标记（单一出处：syntax-envelope；EmphasisMark / StrikethroughMark 同源判定）。
        const env = emphasisEnvelope(ref.node);
        if (env !== null) for (const h of env.hidden) decos.push(Decoration.replace({}).range(h.from, h.to));
        // 渲染态继续进入子树（change fix-emphasis-nested-inline-dec12）：强调范围内的行内构造
        //（标准链接 / 裸 URL / 角括号自动链接 / 行内代码 / 图片 / 内层强调）走它不在强调内时的
        // 同一个分支，外层强调的 mark 叠加其上。此前这里 `return false` 剪掉子树，`**[x](u)**`
        // 的 `[` / `](u)` 与 `***x***` 的内层 `**` 原文全部可见。上面两处显露态的 `return false`
        // 是有意保留的：光标触及强调范围即整段显露源码，内层构造一并显露（与 Link 分支「显露连同
        // label 内的强调标记」同一口径）。envelope 只取**直接子节点**的 `*Mark`，内外层各隐藏各自的
        // 定界符，不会重复隐藏；表格 cell 内的白名单（本函数开头）对子节点照常生效。
        return;
      }

      if (name === "Blockquote") {
        // callout（Obsidian [!type]，M109）：首行 [!type] 命中的 blockquote 整块
        // 换 callout 行样式；**语义族**经族类名接线（restyle R2b 的收敛：13 类 → 五族，
        // 族归属的单一来源是 callout.ts 的 CALLOUT_TYPES，色值在 theme.ts 的
        // `.cm-lp-callout-fam-*`），标记替换为类型标签 widget；未命中保持普通引用样式。
        // 标记/标题装饰只在首行落入视口时添加（视口重建时补齐）。
        //
        // 行级装饰（竖线 / 内距 / 外层竖线 / 列表项内的平移）只由**最外层**引用统一写：一行的
        // 全部引用层要合成一条装饰才画得出「每层一条竖线」（change fix-quote-nesting-layout-dec08；
        // 此前每层各推一条同名 class，CM 合并成一条竖线、一份内距）。内层引用只补自己的
        // callout 首行标记（下方），不再写行装饰。
        const callout = calloutOf(ref.node);
        if (!hasQuoteAncestor(ref.node)) {
          const tree = syntaxTree(view.state);
          for (const l of lineRanges(view, Math.max(ref.from, vrFrom), Math.min(ref.to, vrTo))) {
            const line = doc.lineAt(l.from);
            const chain = containerChainAt(tree, line);
            const block = blocks.find((b) => line.from >= b.from && line.from <= b.to);
            if (block) {
              // 块内的行（change fix-container-block-geometry-dec09）：竖线 / 内距 / 平移都由块级
              // 容器包装承担，行保留引用的文字色与字号档，但去掉自己的竖线与内距（cm-lp-quote-inblock）。
              decos.push(inBlockLineDecoration(chain, calloutOf, ref.node).range(l.from));
              // 代码块首行之后的行：其 `>` 是代码块节点的子节点（装饰遍历不进代码块），整段容器前缀
              // 在这里一次隐藏；首行的前缀由 QuoteMark 与下方的缩进隐藏承担。表格行的前缀由行首
              // 间隙的隐藏承担（collectTableDecorations）。光标驻留时只显露 `>` 之前的项缩进（空白，合同 (j)）；`>` 与分隔空格
              // 恒隐藏（change unify-quote-prefix-reveal-dec14，与 QuoteMark 同口径；区间与 containers.ts containerPrefixHiddenRanges 同一份）。
              if (block.kind === "code") {
                // 首行：`>`（及其前的缩进）由 QuoteMark / 下方的缩进隐藏承担，这里只补最后一个 `>`
                // 之后、引用里那个列表项的项缩进（块在引用内的列表项里时）。
                const start = line.from === block.from ? containerPrefixLength(doc, line, block.chain, false) : 0;
                const prefixEnd = containerPrefixLength(doc, line, block.chain);
                if (!touchesSelection(line.from, line.to)) hideCodeLinePrefix(line, start, prefixEnd, decos);
                else if (line.from !== block.from) {
                  for (const i of quoteMarksBefore(line.text, prefixEnd, start)) hideMark(view, line.from + i, line.from + i + 1, decos, true, false);
                }
                // 前缀切片在 `>` 前的 tab 处停下时，语法树仍认的 QuoteMark 补隐藏（容器前缀恒渲染；与
                // containers.ts containerPrefixHiddenRanges 同一份区间）。
                tree.iterate({ from: line.from + prefixEnd, to: line.to, enter: (m) => {
                  if (m.name === "QuoteMark" && m.from >= line.from + prefixEnd && m.to <= line.to) hideMark(view, m.from, m.to, decos, true, false);
                } });
                if (line.from !== block.from) continue;
              }
              if (block.kind !== "code") continue;
            } else {
              decos.push(quoteLineDecoration(chain, calloutOf, ref.node, line).range(l.from));
            }
            // 行首空白是非语法字符，始终可见（change show-quote-leading-whitespace-dec13；合同 editor-live-preview
            // 「引用与 callout 容器链里的行首空白可见与列带几何」）：列表项缩进与 lazy 行的空白由 ListLayout 的列带
            // 装饰按 X(j) 画出，这里不再隐藏。非段落块的行（代码块首行、GFM 表格行含降级为文本的表格、HTML 块、块级公式、
            // ATX 与 setext 标题、分隔线）
            // 沿用修订前的「隐藏 + 光标驻留时显露」（合同 (j)：这些是 `>` 之前的空白，非语法字符；`>` 本身由 QuoteMark 分支恒隐藏）；
            // 判据与列表层跳过列带的是同一份（isContainerBlockLine）。
            const lazy = lineQuoteDepth(line.text) < chain.quotes.length;
            const blockLine = isContainerBlockLine(view.state, tree, line);
            if (blockLine && (lazy || chain.items.some((item) => item !== null)) && !touchesSelection(line.from, line.to)) {
              hideQuoteIndent(line, decos, lazy);
            }
          }
        }
        if (callout && callout.firstLineTo >= vrFrom && callout.firstLineFrom <= vrTo) {
          // 首行有光标/选区时显露 [!type] 源码（类型与标题可编辑），否则替换为类型标签。
          if (!touchesSelection(callout.firstLineFrom, callout.firstLineTo)) {
            const { marker, title } = calloutMarkerDecorations(callout);
            decos.push(marker);
            if (title) decos.push(title);
          }
        }
        return;
      }

      // 续行 QuoteMark 嵌在 Paragraph 内（不是 Blockquote 直接子节点），
      // 须靠节点级 case 统一隐藏（M109 修复：此前多行引用续行的 > 会漏出）。
      // 容器前缀恒渲染（change unify-quote-prefix-reveal-dec14，Alex 2026-12-14 裁决 B）：任何选区下都不显露 `>`，
      // 与引用里列表行的既有口径相同；水平原子步由 containers.ts 的 containerPrefixHiddenRanges 给出（同一份区间）。
      if (name === "QuoteMark") {
        hideMark(view, ref.from, ref.to, decos, true, false);
        return;
      }

      if (name === "HorizontalRule") {
        // `---` / `***` / `___` 的横线渲染（M138）。源码 `---` 与横线不可能同时可见，
        // 而横线本身 0 高——光标落在该行时若仍藏源码，用户既看不到光标也看不到刚敲进去
        // 的字符（callout 标记同款问题，同款解法）：选区触及该行即显露源码。
        // 判据取**整行含端点相接**（与标题行、强调同一口径 `rangeRevealsSource`）：严格重叠
        // 会漏掉停在行首 / 行尾的空光标——横线 widget 吞掉整行源码，那两处恰是光标唯一能停的
        // 位置，结果光标不可见（dec15 dogfood）。
        const ruleLine = doc.lineAt(ref.from);
        if (rangeRevealsSource(view.state, ruleLine.from, ruleLine.to)) return false;
        decos.push(Decoration.line({ class: "cm-lp-hr-line" }).range(ruleLine.from));
        decos.push(Decoration.replace({ widget: new HorizontalRuleWidget() }).range(ref.from, ref.to));
        return false;
      }

      if (CODE_BLOCK_NODES.has(name)) {
        // 块的**首行**：围栏块带 CodeMark（``` / ~~~ 行）时它是头部条（样式在 theme.ts 的
        // .cm-line.cm-lp-codeblock-head）——语言标记是围栏行自己的文字，不另造 DOM 元素。
        // 缩进代码块没有 CodeMark，也就没有头部条。
        const headLine = ref.node.getChild("CodeMark") !== null ? doc.lineAt(ref.from).from : -1;
        for (const l of lineRanges(view, Math.max(ref.from, vrFrom), Math.min(ref.to, vrTo))) {
          const classes = l.from === headLine ? "cm-lp-codeblock-line cm-lp-codeblock-head" : "cm-lp-codeblock-line";
          decos.push(Decoration.line({ class: classes }).range(l.from));
        }
        collectCodeTokens(view, ref.node, vrFrom, vrTo, decos);
        // 块级动作钮群（M277）：复制 + 放大，挂在该块**首行行首**，DOM 是绝对定位的按钮；
        // 最近的定位祖先是 slot 层（rank 20，见 codeBlockSlotWrappers），因此内容横滚时钮不动。
        // 「图表态的 mermaid 块没有钮」是结构性的：它被 widget 整块替换、块内没有源码行可挂
        //（判据复用 mermaid.ts 的 isMermaidDiagram，点图表显露源码后条件转假，钮随之出现）。
        if (!isMermaidDiagram(view.state, ref.node)) {
          decos.push(
            Decoration.widget({
              widget: new BlockCopyTrigger({ kind: "codeblock", from: ref.from, to: ref.to }, () => ctx.blockCopy()),
              side: -1,
            }).range(ref.from),
          );
          decos.push(
            Decoration.widget({
              widget: new CodeBlockFullscreenTrigger(ref.from, () => ctx.codeBlockFullscreen()),
              side: -1,
            }).range(ref.from),
          );
        }
        return false;
      }

      if (name === "InlineCode") {
        // M295：被选区盖住的那一段换挡到 `--sel-band`（分段与几何不变量见 pushInlineCodeMarks）。
        pushInlineCodeMarks(decos, ref.from, ref.to, view.state.selection.ranges);
        return false;
      }

      if (name === "Image") {
        // 标准图片的判据与标准链接同一份（links.ts 的 inlineTargetOf：`]` 紧跟 `(target)`，目标取 `(` 之后的 URL；
        // change fix-bracket-bare-url-link-dec12）。此前只看「有没有 URL 子节点」：`![https://x]` 被渲染成远程图片占位，
        // `![https://a](b)` 取标签里的 `a` 当图片源。
        // 显露 C（change add-image-reveal-and-cmd-enter-dec12）：选区严格重叠即原文与图片并显（pushImageRef）。
        // 外层渲染态标准链接（图片之外还有文字、多张图、强调包着图片等形态；图片恰好是全部显示内容的那种在 Link 分支就地处理）：
        // 不画尾标，只把「外层链接可不可激活」交给图片——可激活时单击按外层链接、图片取链接手形（change fix-linked-image-arrow-wrap-dec13，
        // ADR 0010 第 1 条外观如实）。能走到这里说明祖先链接没有因显露而剪枝。
        const deco = standardImageDecoration(ref.node, doc, ctx, enclosingImageLink(ref.node, doc, ctx));
        if (deco !== null) {
          pushImageRef(deco, ref.from, ref.to, touchesSelection(ref.from, ref.to), decos, imageRevealAnchorOfNode(ref.node, doc));
          return false;
        }
        // 无 `(target)` 的 `![S]` 不是图片：`!` 与方括号是正文，S 按方括号文本继续下钻（字面 URL、强调照常装饰）；
        // `![[x]]` 嵌入归 wikilink 层，不进入。判据与落点修正同源（./inline-render-state 的 imagePrunesSubtree）。
        return imagePrunesSubtree(doc, ref.node) ? false : undefined;
      }

      if (name === "Link") {
        const parts = standardLinkParts(ref.node, doc);
        // 无 `(target)` 的方括号文本（`[甲 **粗体** 乙]`、`[甲 https://x 乙]`、引用式链接的引用点、未闭合形态；
        // 判据是 links.ts 的「`]` 紧跟 `(target)`」，change fix-bracket-bare-url-link-dec12）：方括号本身保持
        // 原文，里面的行内构造按普通文本继续下钻装饰（change fix-emphasis-nested-inline-dec12，评审
        // r1-delta P3-1；此前这里 `return false` 剪掉了子树）。wikilink `[[x]]` 的内层也是这种节点，
        // 它归 collectWikilinks 整体处理，不进入（判据出自 ./inline-render-state，落点修正同源）。
        if (!parts) return linkWithoutTargetPrunes(doc, ref.node) ? false : undefined;
        // 光标/选区落在链接上即整条显露源码（连同 label 内的强调标记），编辑态与
        // 渲染前一致；同时避免长 URL 被隐藏后在中间产生大段「按键光标不动」的死区
        //（隐藏区间里的位置只能靠 CM 映射跨过）。口径与 callout 首行的显露同款。
        if (!linkRendered(view.state, ref.node, blockCtx)) {
          // 链接里的图片随链接显露并显（change add-image-reveal-and-cmd-enter-dec12，Alex 2026-12-12：C 覆盖套在链接里的图片）：
          // 这里 return false 不再访问子节点，Image 分支走不到，故就地按显露态落同一份 pushImageRef。只在链接**自身被选区触及**时
          // 做（能走到这个节点说明祖先没有剪枝、块上下文也没剪）；表格 cell 里的标准图片本就保持源码（上方 table 放行清单不含
          // Image），这里同样跳过。
          if (!table && touchesSelection(ref.from, ref.to)) revealImagesIn(ref.node, doc, ctx, decos);
          return false;
        }
        // 防御性收窄（不是可达路径）：Link 节点跨不到 cell 边界——标题里出现**未转义**
        // 管道符时那一行会被切成两个 cell，lezer 至此不再产出 Link 节点（实测
        // `| [x | y](u) |` 只剩 URL 节点），因此该形态自然保持原文。留着这条是因为
        // 跨槽的 replace 装饰会吞并相邻 cell（M113 r1 P2-1 同族）：一旦 parse 行为变化，
        // 这里必须先把装饰挡在 cell 内。
        if (table) {
          const slot = tableRowsInRange(table, ref.from, ref.from)[0]?.slots.find(
            (s) => ref.from >= s.from && ref.to <= s.to,
          );
          if (!slot) return false;
        }
        // M145：装饰与激活解耦——形态只看目标原文（分类在 links.ts），文件存不存在
        // 是激活时才问的问题。白名单外 scheme 与不可信目标保持原文（能开的才看起来能开）。
        const form = classifyLinkTarget(parts.target);
        if (form.kind === "blocked") return;
        const internal = form.kind === "internal" || form.kind === "anchor";
        // 空显示文本（`[](url)`）只出标记不出 mark：零宽 mark 无意义，也免去「CM 是否
        // 接受零宽 mark 装饰」这个问题。
        if (parts.labelFrom < parts.labelTo) {
          const title = form.kind === "external" ? form.url : parts.target;
          decos.push(
            Decoration.mark({ class: linkClassFor(form.kind, ctx), attributes: { title } }).range(
              parts.labelFrom,
              parts.labelTo,
            ),
          );
        }
        // 隐藏 span 的单一出处：syntax-envelope（与「标准链接」的外扩目标同一份判据）。
        const env = standardLinkEnvelope(ref.node, doc);
        if (env !== null) for (const h of env.hidden) decos.push(Decoration.replace({}).range(h.from, h.to));
        const mark = internal ? INTERNAL_LINK_MARK : EXTERNAL_LINK_MARK;
        // 图片恰好是链接的全部显示内容（README 徽章 `[![徽章](b.svg)](https://…)`；change fix-linked-image-arrow-wrap-dec13，Alex 2026-12-13
        // 选 A）：尾标改由图片 widget 画在挂载盒右下角外侧、与图片同一行框——图片包装盒占满栏宽，挂在链接末尾的尾标 widget 只能掉到
        // 图片下一行。这里就地落图片装饰并剪掉子树（Image 分支不再执行），链接不再单独出尾标。只在渲染态的图片上做：图片被选区严格
        // 触及时链接必然也被触及、已在上面显露；表格 cell 里的标准图片保持原文（cell 放行清单不含 Image），同样不走这里。
        const sole = table ? null : soleImageOfLink(ref.node, parts, doc);
        if (sole !== null && !touchesSelection(sole.from, sole.to)) {
          const image = standardImageDecoration(sole, doc, ctx, { mark, active: !linkInert(form.kind, ctx) });
          if (image !== null && image.spec.widget instanceof ImageWidget) {
            decos.push(image.range(sole.from, sole.to));
            return false;
          }
        }
        decos.push(Decoration.widget({ widget: new LinkMarkWidget(mark), side: 1 }).range(ref.to));
        return;
      }

      // 字面 URL（M272）：裸 URL（形态 2）、链接定义行的 URL 部分（形态 3）、角括号自动
      // 链接（形态 4）。URL 本身就是原文，因此**不隐藏任何字符**——装饰只有链接样式与尾标；
      // 唯一的隐藏是形态 4 的两个尖括号（语法定界符，按标准链接隐藏 `[` / `(` 同款）。
      // 白名单外 scheme 与无 scheme 的字面（`www.` / 裸邮箱）由 literalLinkOfNode 挡在
      // 门外，保持原文；标准链接（有 `(target)` 的 `Link`）/ `Image` 内的 `URL` 节点同样由它排除（那些归
      // Link / Image 分支），无 `(target)` 的方括号文本里的裸 URL 与角括号自动链接不排除（wikilink 区间内的除外）。
      if (name === "URL") {
        const literal = literalLinkOfNode(ref.node, doc);
        if (!literal) return false;
        // 编辑态撤下装饰（D6）：与标准链接同一条「选区触及即整条显露」判据，不另立一套
        // 编辑态语义。表现为链接色与尾标撤下，URL 原文在场（它从来没有被隐藏）。
        if (literalLinkRevealed(view.state, literal)) return false;
        // 跨槽的装饰会吞并相邻 cell（同 Link 分支的防御性收窄，见那里的说明）。
        if (table) {
          const slot = tableRowsInRange(table, ref.from, ref.from)[0]?.slots.find(
            (s) => ref.from >= s.from && ref.to <= s.to,
          );
          if (!slot) return false;
        }
        decos.push(
          Decoration.mark({
            class: "cm-lp-link",
            attributes: { title: literal.form.url },
          }).range(literal.from, literal.to),
        );
        // 角括号的隐藏 span 与「角括号字面链接」的外扩目标同源（Autolink 节点 → envelope）。
        const autolink = ref.node.parent?.name === "Autolink" ? autolinkEnvelope(ref.node.parent, doc) : null;
        if (autolink !== null) for (const h of autolink.hidden) decos.push(Decoration.replace({}).range(h.from, h.to));
        decos.push(
          Decoration.widget({
            widget: new LinkMarkWidget(EXTERNAL_LINK_MARK),
            side: 1,
          }).range(literal.markAt),
        );
        return false;
      }
      return;
    },
  });
}

/**
 * 图片引用的落装饰——显露 C「原文与图片并显」的唯一实现（change add-image-reveal-and-cmd-enter-dec12，Alex 2026-12-12 采纳 C）。
 *
 * 未显露：照旧把 `deco`（`Decoration.replace`，构造站点在 buildStandardImage / buildWikilink，替换装饰责任登记不变）
 * 落在引用区间上。显露（选区与引用严格重叠，判据由调用方给，`touchesSource` 口径）且 widget 是 `ImageWidget` 时：
 * 撤下替换，原文按可见文本留在原处（带 `IMAGE_SOURCE_CLASS` 标记——表格全屏快照的克隆清理据此摘掉原文），同一个 widget
 * 改挂在引用末尾（side 1；`at` 缺省为引用终点——套在链接里的图片挂在**链接**末尾，排在整条链接原文的下一行）。`.cm-lp-image` 占满栏宽，所以图片自然排到原文的下一视觉行（探针读数：两引擎行高 +25px，
 * 图片宽度不变）。提示类 widget（AttachmentNoticeWidget）与非替换装饰（待解析的嵌入 mark）不走并显，原样落下。
 *
 * 进出显露态**不重建、不重读**：替换与末尾挂载用的是同一类 widget，`ImageWidget.eq` 相等，CM 原样复用那一个 `<img>`
 *（实测两引擎读取计数不变、节点不换，视觉场景「光标走进引用」断言）。显露态下改替代文字也不重建（`ImageWidget.updateDOM` 原地改
 * alt，组合输入期间同样如此）；改路径才按新路径重建、重读——那正是「改路径时图片当场跟随」。挂载位置 `at` 一律取 links.ts 的
 * imageRevealAnchorOfNode（引用末尾或外层链接末尾），image-activation 的反查用同一份判据。
 */
function pushImageRef(
  deco: Decoration,
  from: number,
  to: number,
  revealed: boolean,
  decos: Range<Decoration>[],
  at: number = to,
): void {
  const widget: unknown = deco.spec.widget;
  if (revealed && widget instanceof ImageWidget) {
    decos.push(Decoration.mark({ class: IMAGE_SOURCE_CLASS }).range(from, to));
    decos.push(Decoration.widget({ widget, side: 1 }).range(at));
    return;
  }
  decos.push(deco.range(from, to));
}

/** 图片所在的标准链接（最近的、有 `(target)` 的 `Link` 祖先）给图片的口径：不画尾标，只给可激活与否；不在标准链接里时 undefined。
 *  可激活的判据与 linkClassFor / link-follow 的 linkTargetAt 同源：blocked 形态与缺解析基准的应用内笔记 / 资产不可激活（点击不被链接拦截）。 */
function enclosingImageLink(node: SyntaxNode, doc: Text, ctx: PreviewContext): ImageLink | undefined {
  for (let p = node.parent; p !== null; p = p.parent) {
    if (p.name !== "Link") continue;
    const parts = standardLinkParts(p, doc);
    if (parts === null) continue;
    const form = classifyLinkTarget(parts.target);
    return { mark: null, active: form.kind !== "blocked" && !linkInert(form.kind, ctx) };
  }
  return undefined;
}

/** 标准 `![alt](path)` 节点的图片装饰（没有 `(target)` 的形态不是图片，返回 null）。 */
function standardImageDecoration(node: SyntaxNode, doc: Text, ctx: PreviewContext, link?: ImageLink): Decoration | null {
  // 判据与链接同一份（links.ts 的 standardImageTarget，change fix-bracket-bare-url-link-dec12）：无 `(target)` 的 `![S]` 不是图片。
  const image = standardImageTarget(node, (from, to) => doc.sliceString(from, to));
  if (image === null) return null;
  return buildStandardImage(image.target, doc.sliceString(node.from, node.to), ctx, link);
}

/** 显露态构造（链接 / 强调）子树里的每张标准图片按显露态并显（与 Image 分支同一份 pushImageRef）：挂载位置取
 *  imageRevealAnchorOfNode——在链接里就挂在链接末尾（链接原文整条在上、图片在下），否则挂在图片引用自己的末尾。 */
function revealImagesIn(root: SyntaxNode, doc: Text, ctx: PreviewContext, decos: Range<Decoration>[]): void {
  const cursor = root.cursor();
  while (cursor.next() && cursor.from < root.to) {
    if (cursor.name !== "Image") continue;
    // 显露态同样把外层链接的可激活与否交给图片（评审 r1-delta P2-C，ADR 0010 第 1 条外观如实）：显露态单击图片仍按外层链接（弹菜单），
    // 指针随之取链接手形；不画尾标（mark 为 null，渲染态画过的尾标由 updateDOM 原地撤下，同一个 <img>）。
    const deco = standardImageDecoration(cursor.node, doc, ctx, enclosingImageLink(cursor.node, doc, ctx));
    if (deco !== null) pushImageRef(deco, cursor.from, cursor.to, true, decos, imageRevealAnchorOfNode(cursor.node, doc));
  }
}

/** 放大查看的接线（change design §3；fix-editor-image-click-dec12 起单击放大）：把「单击这一张终态 `<img>`」交给遮罩，
 *  源取它的 `src`——同一图像源的第二次使用，不重读附件字节。未接线（无遮罩句柄）时返回 undefined，widget 因此不挂监听：
 *  占位与加载态本来就没有 `<img>`，这里再叠一道「没接线就没有打开路径」。双击升级要收起大图，所以句柄带 close。 */
function imageOpenHandler(ctx: PreviewContext): ImageOpenHandler | undefined {
  const lightbox = ctx.lightbox();
  return lightbox === null
    ? undefined
    : {
        open: (img, rawRef, onClose) => lightbox.open(img.src, rawRef, { onClose }),
        close: () => lightbox.close("image"),
      };
}

/** 图片引用钮的接线（change add-image-quote-to-chat）：把「解析后的 vault 路径 + 引用原文」交给
 *  装配层。未接线时返回 undefined，widget 因此不渲染钮（与上面的双击接线同一口径）。 */
function imageQuoteHandler(ctx: PreviewContext): ImageQuoteHandler | undefined {
  return ctx.quoteImage() ?? undefined;
}

/** 远程 http(s) 引用的「字节来源」：空 payload 的 `data:` URL——`<img>` 解不出可见像素，
 *  失败事件随即把引用交给 ImageWidget 的占位终态（成因中立的 D113，见 attachments.ts）。 */
const REMOTE_IMAGE_SRC = (): Promise<string> => Promise.resolve("data:image/png;base64,");

/** 标准 ![alt](path)：**一律**经 vault 相对路径解析 + provider 读取。远程 http(s) 引用没有
 *  字节来源可读（现行 CSP 的 `img-src 'self' asset: data:` 不含 http(s)，直连在打包态与 dev
 *  态都走不通——M472 据此删掉原先那条死直连分支），落与本地附件失败**同一个** ImageWidget
 *  占位终态，原始引用串保留在占位文本里。不接 lightbox：幻影源永远渲染不出 `<img>`，点击路径
 *  因此不存在——与「占位与加载态没有打开路径」同一条结构性事实，不需要额外开关。 */
function buildStandardImage(
  target: string,
  rawRef: string,
  ctx: PreviewContext,
  link?: ImageLink,
): Decoration {
  if (/^https?:\/\//.test(target)) {
    return Decoration.replace({ widget: new ImageWidget(target, REMOTE_IMAGE_SRC, rawRef, undefined, undefined, link) });
  }
  const provider = ctx.attachmentProvider();
  if (!provider) {
    return Decoration.replace({
      widget: new AttachmentNoticeWidget(t("D32"), rawRef),
    });
  }
  const path = resolveImagePath(target, ctx.currentFilePath());
  return Decoration.replace({
    widget: new ImageWidget(
      path,
      () => provider.readDataUrl(path),
      rawRef,
      imageOpenHandler(ctx),
      imageQuoteHandler(ctx),
      link,
    ),
  });
}

/**
 * wikilink span 定位 + 三态装饰：词法范围由 findWikilinkSpans 给出（span 定位
 * 是前端唯一持有的逻辑，架构复查 P1-4），语义一律经 WikilinkResolver 取 Rust
 * link_graph 结果。未命中缓存的链接按 pending 渲染，解析完成后经
 * previewRefresh 重建；code/frontmatter 上下文排除沿用语法树与 frontmatter 检测。
 */
function collectWikilinks(
  view: EditorView,
  vrFrom: number,
  vrTo: number,
  fm: FrontmatterBlock | null,
  ctx: PreviewContext,
  decos: Range<Decoration>[],
): void {
  const { doc } = view.state;
  const resolver = ctx.wikilinkResolver();
  let line = doc.lineAt(vrFrom);
  while (line.from <= vrTo) {
    for (const span of findWikilinkSpans(line.text)) {
      const from = line.from + span.from;
      const to = line.from + span.to;
      if (inFrontmatter(fm, from, to) || codeContextAt(syntaxTree(view.state), from, doc.length) !== "outside") continue;
      const raw = doc.sliceString(from, to);
      const touched = touchesSource(view.state, from, to);
      const decoration = buildWikilink(raw, span.embed, ctx, resolver, touched);
      // 嵌入 `![[…]]` 渲染成图片时与标准图片同口径并显（pushImageRef）；普通 wikilink 的显露在 buildWikilink 里（revealSource）。
      if (decoration !== null && span.embed) pushImageRef(decoration, from, to, touched, decos);
      else if (decoration !== null) decos.push(decoration.range(from, to));
    }
    if (line.number >= doc.lines) break;
    line = doc.line(line.number + 1);
  }
}

/** wikilink 是否不可激活：没有解析基准（与 `linkClassFor` 同一判据，激活路径的 resolveBase 同源）。 */
function wikilinkInert(ctx: PreviewContext): boolean {
  return ctx.currentFilePath() === undefined;
}

/** 显示文本：alias 或 target（spec §2.1：alias 为空串时回落为按 target 显示）。 */
function wikilinkLabel(raw: string, embed: boolean): string {
  const inner = raw.slice(embed ? 3 : 2, -2);
  const pipe = inner.indexOf("|");
  const target = (pipe < 0 ? inner : inner.slice(0, pipe)).trim();
  const alias = pipe < 0 ? null : inner.slice(pipe + 1);
  return alias !== null && alias !== "" ? alias : target;
}

function buildWikilink(
  raw: string,
  embed: boolean,
  ctx: PreviewContext,
  resolver: WikilinkResolver | null,
  revealSource: boolean,
): Decoration | null {
  // 降级路径：无解析器（未打开 vault / 后端无 link graph）。不做任何语义判断：
  // embed 沿用既有附件占位路径，普通链接只加链接样式、保持原文。
  if (!resolver) {
    if (embed) {
      return Decoration.replace({ widget: buildWikiEmbedWidget(raw, raw.slice(3, -2), ctx) });
    }
    return Decoration.mark({ class: wikilinkInert(ctx) ? "cm-lp-wikilink cm-lp-wikilink-inert" : "cm-lp-wikilink" });
  }

  const result = resolver.resolve(raw);
  if (!result) {
    // 没有解析基准（vault 外只读文档 / 空工作区）时它永远是 pending 且点不了：加 inert 去掉手形，
    // 药丸与链接色照旧（类别标识）。有基准的 pending 只是解析在途，仍可点。
    return Decoration.mark({
      class: wikilinkInert(ctx)
        ? "cm-lp-wikilink cm-lp-wikilink-pending cm-lp-wikilink-inert"
        : "cm-lp-wikilink cm-lp-wikilink-pending",
    });
  }
  // spec §6：块引用不支持，显示原文与提示。
  if (result.status === "unsupported") {
    return Decoration.replace({ widget: new AttachmentNoticeWidget(t("D213"), raw) });
  }
  if (embed) {
    // spec §5 双语义判别：附件引用渲染 / 笔记嵌入提示 / 缺失占位。
    if (result.status === "unresolved") {
      return Decoration.replace({ widget: new AttachmentNoticeWidget(t("D214"), raw) });
    }
    if (result.embed_target === "note") {
      return Decoration.replace({ widget: new AttachmentNoticeWidget(t("D33"), raw) });
    }
    const provider = ctx.attachmentProvider();
    const path = result.path;
    if (!provider || path === null) {
      return Decoration.replace({ widget: new AttachmentNoticeWidget(t("D32"), raw) });
    }
    return Decoration.replace({
      widget: new ImageWidget(
        path,
        () => provider.readDataUrl(path),
        raw,
        imageOpenHandler(ctx),
        imageQuoteHandler(ctx),
      ),
    });
  }
  if (revealSource) return null;
  return Decoration.replace({
    widget: new WikilinkWidget(wikilinkLabel(raw, false), result.status, result.candidates, raw),
  });
}

/**
 * Obsidian 方言 ![[...]] 的降级渲染（无 wikilink 解析器时沿用 add-editor-live-preview
 * 的临时口径：裁决点 F 文件名唯一匹配），不做三态。
 */
function buildWikiEmbedWidget(rawRef: string, inner: string, ctx: PreviewContext): WidgetType {
  // ![[target|alias/size]]：竖线后为显示参数，不消费，只取目标。
  const target = inner.split("|")[0].trim();

  // ![[note]] 等笔记内容嵌入不做（ADR 0003 §2）：原文 + 人话提示。
  if (!isImageName(target)) {
    return new AttachmentNoticeWidget(t("D33"), rawRef);
  }

  const provider = ctx.attachmentProvider();
  if (!provider) {
    return new AttachmentNoticeWidget(t("D32"), rawRef);
  }

  // 带目录前缀按 vault 相对路径直接用；裸文件名按裁决点 F「文件名唯一匹配」解析。
  const path = target.includes("/") ? target.replace(/^\.?\//, "") : provider.resolveByName(target);
  if (path === null) {
    return new AttachmentNoticeWidget(t("D214"), rawRef);
  }
  return new ImageWidget(path, () => provider.readDataUrl(path), rawRef, imageOpenHandler(ctx), imageQuoteHandler(ctx));
}
