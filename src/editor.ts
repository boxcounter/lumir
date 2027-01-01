import { ChangeSet, Compartment, EditorSelection, EditorState, Prec, StateEffect, Transaction } from "@codemirror/state";
import type { Extension, SelectionRange, Text, TransactionSpec } from "@codemirror/state";
import { EditorView, ViewPlugin, drawSelection, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from "@codemirror/view";
import type { ViewUpdate } from "@codemirror/view";
import { revealLineSpec } from "./landing-reveal";

/** 滚动位置快照的类型（`view.scrollSnapshot()` 的产物）。CM 不导出 ScrollTarget 类型，
 *  所以取方法的返回类型而不是手写泛型参数——类型随 CM 版本走，不会漂。 */
export type ScrollSnapshot = ReturnType<EditorView["scrollSnapshot"]>;
import { history, isolateHistory, undoDepth } from "@codemirror/commands";
import { deleteMarkupBackward, markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { DEFAULT_AUTO_INDENT, enterGridTableCell, enterWithAutoIndent } from "./enter-indent";
// M447：词 / 字素簇扫描与 kill 槽的**共用**实现（两侧只有一份）住在叶子模块 src/quote-card.ts
// ——composer 侧的模块图必须能进零 DOM 单测，而本模块的 import 图里有参数属性，两侧不能直接互
// import（同 src/enter-indent.ts / src/list-indent.ts 的模块头所述）。
import {
  clusterBackward,
  clusterForward,
  currentKillSlot,
  mergeKillText,
  scanRunBackward,
  scanRunForward,
  setKillSlot,
  wordEndForward,
  wordStartBackward,
} from "./quote-card";
import type { TextReader } from "./quote-card";
import { HighlightStyle, syntaxHighlighting, syntaxTree, ensureSyntaxTree } from "@codemirror/language";
import type { Language } from "@codemirror/language";
import { GFM } from "@lezer/markdown";
// GFM 脚注（change add-gfm-footnotes-dec19）：与 GFM 装配在同一份解析配置里；节点不带 tags.link。
import { footnoteSyntax } from "./preview/footnote-syntax";
import type { EditorMode } from "./bindings/EditorMode";
import { isDocSession } from "./session-kind";
import { isImeKeydown } from "./ime-keys";
import { escapeRouter } from "./escape-router";
import type { EditorSessionKind } from "./session-kind";
import { livePreview, previewRefresh, widgetCommands } from "./preview/livePreview";
import { blockCopyTarget, codeBlockSlotWrappers, codeBlockWrappers, focusBlockScroll } from "./preview/livePreview";
import { endMarker } from "./preview/endMarker";
import { linkSyntaxStyle } from "./preview/link-syntax-style";
import { mdHighlightStyle } from "./preview/md-highlight";
import { whitespaceMarkers } from "./preview/whitespace-markers";
import type { PreviewContext, WikilinkResolver } from "./preview/livePreview";
import type { BlockCopyRange } from "./preview/block-copy";
import type { CodeBlockFullscreenPort } from "./preview/block-trigger";
import type { ImageLightbox } from "./lightbox";
import type { TableFullscreen } from "./table-fullscreen";
import type { GotoLinePromptPort } from "./goto-line";
import type { GutterCopyPort } from "./gutter-copy";
import { GUTTER_MENU_TARGET_CLASS } from "./gutter-copy";
import { gutterMenuTargetField, setGutterMenuTarget } from "./gutter-menu-mark";
import { detectFrontmatter, firstBodyLineStart, frontmatterBlockField, normalizeFrontmatterCaret } from "./preview/frontmatter";
import { appRewrite, trustedLoad } from "./editor-annotations";
import { allowSessionChange } from "./change-filter";
import {
  CHANGE_MARK_LIMIT_BYTES,
  changeMarksField,
  changeBaselineOf,
  changeMarkCount,
  changeMarks,
  clearChangeBaseline,
  hasChangeBaseline,
  jumpToChange,
  markChangesSeen,
  setChangeBaseline,
  unseenChangeSessions,
  withinChangeMarkLimit,
} from "./change-marks";
import { mathSpansInWindow } from "./preview/math-lex";
import type { MathSpan } from "./preview/math-lex";
import { isMermaidFence } from "./preview/block-nodes";
import { findTables, isGridTable, tableAt } from "./preview/table";
import type { TableModel, TableRow } from "./preview/table";
import { selectionNormalization } from "./selection-normalize";
import { compositionPrefixGuard } from "./composition-prefix-guard";
import { cancelCompositionSettle, scheduleCompositionSettle } from "./composition-settle";
import { selectionPaintExtensions, shapeRevealEffect } from "./selection-paint";
import { tableCollapseTarget, tableHorizontalStep, tableLineBoundaryStep } from "./table-extend";
import { cellOfChange, escapeCellValue, escapedPipeSpanAt, expandEscapedPipe, parseCellBlock, planCellBlockPaste, planInCellChange, planShapeEdit, rectEdit, shapeClipboard } from "./rect-edit";
import type { ShapeEditOp, ShapeEditPlan } from "./rect-edit";
import { selectionShape, shapeCoveredCells } from "./selection-shape";
import { rectEditGuard } from "./rect-guard";
import {
  closeImeCollapseSession,
  collapsePlanForState,
  imeCollapseHistoryExtender,
  imeCollapseFilter,
  imeCollapseSession,
  imeCollapseSessionField,
  imeSessionMarkerExtender,
  imeSessionMarkerInvertedEffects,
  logImeCollapseDiagnostic,
  sessionJoinToEvent,
  settleImeCollapse as settleImeCollapsePure,
} from "./ime-collapse-session";
import { createLinearComposeTracking, linearComposeFilter, linearComposeHandlers } from "./ime-linear-compose";
import { skipEmptyRedo, skipEmptyUndo } from "./undo-commands";
import { splitDrawSelection } from "./draw-selection-split";
import { t } from "./copy";

/** drawSelection() 拆成 CM 选区层与其余部分（按层 class 识别，src/draw-selection-split.ts；评审 r1 P3-1）。md 模式用按形状绘制的
 *  选区层替换 CM 的选区层。拆不开（升级 CM 后结构变了）时不白屏：base 装整份 drawSelection()、code 模式不再额外装选区层，
 *  md 模式会多画一层 CM 线性带——记一条诊断；结构判据在单测层（tests/unit/draw-selection-split.test.ts）CI 必跑。 */
const DRAW_SELECTION_SPLIT = splitDrawSelection();
if (!DRAW_SELECTION_SPLIT.ok) console.error("lumir: drawSelection() 的组成与预期不符，选区层未拆分（md 模式退回整份 drawSelection）"); // i18n-exempt: log
const CM_SELECTION_LAYER: Extension = DRAW_SELECTION_SPLIT.layer ?? [];
const DRAW_SELECTION_BASE: Extension = DRAW_SELECTION_SPLIT.base;
import { cellClamp, cellContentEdge } from "./cell-geometry";
import type { CellClamp } from "./cell-geometry";
import { listIndentChange } from "./list-indent";
import type { ListIndentDirection } from "./list-indent";
import { logicalLineHead } from "./logical-line";
import { listContentStartAt, listHiddenRangeAt, planBackwardDelete } from "./preview/lists";
import { createInvokeAttachmentProvider, codeLanguageOfPath, collectImageRefs, fileClassOfPath, isEditablePath } from "./preview/attachments";
import type { AttachmentProvider, ImageQuoteHandler, ImageRef } from "./preview/attachments";
import { bindingHighlight } from "./code-identifiers";
import { remapPathAfterRename } from "./tree";
import { gutterVisible } from "./line-numbers";
import { LANGUAGES, TOKEN_GROUPS, tokenClassOf } from "./preview/code";
import type { CommandRunner, EditorCommandId } from "./keys";
import { isWidgetKeyTarget } from "./keys";
import { DEFAULT_CODE_BLOCK_WRAP, DEFAULT_CODE_MODE_LINE_WRAP, DEFAULT_LINE_WRAP, codeBindingTheme, codeTokenTheme, markdownNowrapScrollportTheme, wrapSpec } from "./preview/theme";
import type { WrapSettings } from "./preview/theme";
import { horizontalScrollLeft, MARKDOWN_NOWRAP_SCROLLPORT_CLASS, MARKDOWN_NOWRAP_SCROLLPORT_EDITOR_CLASS, markdownNowrapLayerSync, markdownNowrapScrollHandler, syncMarkdownScrollportLayers, writeHorizontalScrollLeft } from "./markdown-scrollport";
import { DEFAULT_FONT_SIZE, applyTypography as writeTypography, nextFontSize, textScaleRatio } from "./typography";
import { CONTENT_WIDTH_TOKEN, DEFAULT_CONTENT_WIDTH, clampContentWidth } from "./content-width";
import type { TextScaleDirection, TypographySettings } from "./typography";
import { lumirSearch } from "./search";
import { quoteFlashExtension } from "./quote-gesture";
import { NAVIGATION_HIGHLIGHT_MS, lineHighlightExtension, setLineHighlight } from "./navigation-highlight";
import type { ScrollPosition } from "./scroll-position";
// 阅读位置 view 侧原语（捕获 / 两个口径的恢复 / 交还焦点 / 视口让位窗口）在
// src/scroll-position-view.ts：facade 只转发，其余「以 view.focus() 交还焦点」的模块直接用
// 同一份实现。
import {
  applyLoadedScrollPosition,
  applyScrollPosition,
  duringViewportTransition,
  focusPreservingReadingPosition,
  readScrollPosition,
} from "./scroll-position-view";
import { fsFileMtime } from "./ipc";
import {
  attachmentDirOf,
  imagePasteItemIndex,
  hasImagePasteItem,
  paragraphContext,
  pastedImageInsertion,
  semanticNameTask,
  writePastedImage,
} from "./paste-image";
import type { PasteImagePort } from "./paste-image";
import {
  addPendingUrlTitle,
  clearPendingUrlTitleEffects,
  newPendingUrlTitle,
  pastedHttpUrl,
  pendingUrlTitleField,
  pendingUrlTitles,
  removePendingUrlTitle,
  urlTitleReplacement,
} from "./paste-url";
import type { PasteUrlTitlePort, PendingUrlTitle } from "./paste-url";
import {
  acceptLinkSuggestion,
  closeLinkSuggestion,
  linkSuggestExtension,
  linkSuggestKeyboardEvent,
  linkSuggestRefresh,
  linkSuggestionIsOpen,
  linkSuggestionIsSettling,
  moveLinkSuggestion,
} from "./link-suggest";

// 编辑器单内核双模式（ADR 0002 §2）：一个 CM6 内核、两种模式。
// md = 高亮 + live preview 装饰层（src/preview/）；code = 高亮 + 两模式共用的光标行空白标记（纯呈现）。
// 模式差异收敛进一个 Compartment，setMode / 装载用 reconfigure 热切换，
// 不重建 EditorView、不丢文档状态。M1 只读（ADR 0003 §3 铁律），装饰层不含编辑态逻辑。
//
// M149 多标签：全应用仍然只有**一个 EditorView**，但每打开一个文档就多一份独立的
// EditorState（EditorSession）。切标签 = `view.setState(会话的 state)`——撤销史、语法树、
// 选区、搜索查询、模式配置都在 state 里跟着走，因此切回来不重新解析、不丢撤销栈。
// 会话的公共面见 EditorSession / EditorHandle；装配层（src/main.ts）负责标签栏与打开意图。

// 垂直光标移动交给 CM6 处理（M103）：编辑器未装 commands keymap，ArrowUp/Down 与
// macOS Emacs 风格 Ctrl-P/N 原本全走原生 contenteditable 路径——光标越出视口时
// 浏览器延迟揭示并与 CM6 视口重建叠加，实测 scrollTop 单次跳 ~388px（整屏突变）。
// CM6 moveVertically 逐视觉行移动（支持软换行与 goal column），每次 dispatch 按
// y:"nearest" 最小滚动，光标贴边时逐行顺滑跟随。
// 例外是 ⌃⇧N / ⌃⇧P（change fix-logical-line-selection-nov30）：扩选步长按源文档逻辑行
//（src/logical-line.ts），软折行屏行不是停靠点；普通 ⌃N / ⌃P 与 ↑↓ 仍是上面的视觉行口径。

// 块级 replace widget（frontmatter / $$ 公式 / mermaid 围栏）的边界收集。
// moveVertically 跨这类原子块时会把光标一步扔到块另一侧（M110 真实桌面缺陷：
// 公式附近 Ctrl-N 落点错误），需钳制到块内最近源码位（不是块边界——边界位置会让 CM
// 按整块 widget 的包围盒画光标，见 clampAcrossBlockWidgets 与 `docs/specs/editor-caret.md`
// 的 C1/C4）。数学 span 用词法口径（findMathSpans，与装饰层一致）；mermaid 围栏按语法树
// FencedCode+CodeInfo。
function blockWidgetBoundaries(state: EditorState, from: number, to: number): { starts: number[]; ends: number[] } {
  const starts: number[] = [];
  const ends: number[] = [];
  const fm = detectFrontmatter(state.doc);
  if (fm && fm.to > from && fm.from < to) {
    starts.push(fm.from);
    ends.push(fm.to);
  }
  for (const span of mathSpansInWindow(state.doc, from, to, 4096, 8192)) {
    if (!span.display) continue;
    starts.push(span.from);
    ends.push(span.to);
  }
  syntaxTree(state).iterate({
    from,
    to,
    enter(ref) {
      if (ref.name !== "FencedCode") return;
      if (isMermaidFence(state.doc, ref.node)) {
        starts.push(ref.from);
        ends.push(ref.to);
      }
    },
  });
  return { starts, ends };
}

/** 垂直移动跨越块级原子 widget 时，把落点钳制到块内最近源码位（并显露该块）；未跨越返回原落点。
 *
 *  **落点是块内、不是块边界**（change cursor-visibility-oct23 的 C4）：块级 replace 在边界位置
 *  由 CM 按整块 widget 的包围盒画光标（空光标的 top/bottom 取 `coordsAtPos` 的结果，
 *  block widget 直接返回 `getBoundingClientRect()`）——frontmatter 上就是一条贯穿
 *  properties + doc-title 的竖线。停到边界另一侧也不行：M110 裁定「一步跨过整块」是缺陷
 *  （落点感知丢失）。因此推进一个字符进块：三类 replace（frontmatter / $$ 公式 / mermaid）
 *  的源码长度都 ≥ 2，`best ± 1` 必在块内，且严格重叠会撤下装饰、显露出光标所在的源码行。
 *  合同见 `docs/specs/editor-caret.md` 的 C1 / C4。
 *
 *  `includeLanding`（change fix-logical-line-selection-nov30）：逻辑行扩选的落点本身就是行边界，
 *  可能**正好落在块的近端**（向下落在块起始行行首、向上落在块结束行行尾）。此时选区还没触及
 *  块、块仍是渲染态 widget，空光标停在边界上会被 CM 按整块包围盒画 caret（C4 的同一现场）——
 *  把「正好停靠」也算作跨入：向下落到块起始 +1、向上落到块结束 -1。⌃N / ⌃P 的调用方不传此
 *  旗标，行为一字不变。 */
function clampAcrossBlockWidgets(state: EditorState, from: number, to: number, forward: boolean, includeLanding = false): number {
  if (from === to) return to;
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  // blockWidgetBoundaries 的收集口径是严格重叠：落点正好等于块的近端时块不在 [lo, hi] 内。
  // 探测窗口向行进方向多伸一个字符，让「正好停靠」的块进入 starts / ends。
  const probeLo = includeLanding && !forward ? Math.max(0, lo - 1) : lo;
  const probeHi = includeLanding && forward ? Math.min(state.doc.length, hi + 1) : hi;
  const { starts, ends } = blockWidgetBoundaries(state, probeLo, probeHi);
  if (forward) {
    let best = Infinity;
    for (const s of starts) if (s > from && (includeLanding ? s <= to : s < to) && s < best) best = s;
    return best === Infinity ? to : best + 1;
  }
  let best = -1;
  for (const e of ends) if (e < from && (includeLanding ? e >= to : e > to) && e > best) best = e;
  return best === -1 ? to : best - 1;
}

// grid 表格（rectangular 且未降级）内/外的垂直移动路由（M118 tower 裁决，取代
// M113 的「一次按键跳过整张表」——整表跳过矫枉过正，光标进不了表格）：
// - 从表内出发：逐 cell 行移动（goal column 保留列位）；在首/末行再按即离开表格。
// - 从表外相邻行出发（与表之间只隔空白行，即 0 高 block separator）：进入表格
//   首/末行 cell（进入方向决定首/末）。
// - 单步移动跨越整张表且不相邻：保持整表跳过（CM 单步移动实际不会走到这条，
//   作为引擎差异兜底）。
// 两方向对称。降级/非矩形表不参与（它们按原始 Markdown 逐行渲染）。
//
// 为什么向下要显式改落：CM6 moveVertically 的扫描在 posAtCoords 的 scanY 分支
// 用行块尾部坐标（coordsAt(block.to, -1)）判断落点是否在线上；grid 表格的行尾
// 是隐藏管道符 replace，该处坐标测量退化为 null，扫描不停止、继续向下逐行漏过
// 直到表外（向上取行首坐标，不受此影响）。实证：向下从表上方行/表内任意行都
// 一步跳到表下方，向上逐行正常——M113 观测到的方向不对称即源于此。

/** 坐标测量退化（null 或全零 rect）：隐藏 replace 邻接位的典型症状。 */
function coordsDegenerate(rect: { top: number; left: number; right: number; bottom: number } | null): boolean {
  return rect === null || (rect.top === 0 && rect.left === 0 && rect.right === 0 && rect.bottom === 0);
}

/**
 * 表行内落点吸附：隐藏管道符区（slot 间隙与行首尾）与空 cell 原子 widget 不可停靠。
 * 返回落点及其可见侧 assoc——caret 绘制与 scrollIntoView 都按 `range.assoc || 1`
 * 取 coordsAtPos 的 side，隐藏 replace 左缘用 side 1 测量会退化成全零 rect，
 * 滚动揭示随之把整窗内容拉偏（M118 Ctrl-E 下挫的同族机制）。
 */
function snapIntoCell(doc: Text, row: TableRow, pos: number): { pos: number; assoc: -1 | 1 } {
  const slots = row.slots;
  if (slots.length === 0) return { pos, assoc: 1 };
  const first = slots[0];
  if (pos <= first.from) return { pos: first.from, assoc: 1 }; // 行首隐藏管道符区：可见侧在前
  const last = slots[slots.length - 1];
  // 行尾隐藏管道符区（含 row.to：管道符零宽，视觉同位但两侧坐标均退化）
  if (pos >= last.to) return { pos: last.to, assoc: -1 };
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (pos < slot.from) {
      // 相邻 slot 间的隐藏管道符区：吸附到较近的 cell 边缘
      const prev = slots[i - 1];
      return pos - prev.to <= slot.from - pos ? { pos: prev.to, assoc: -1 } : { pos: slot.from, assoc: 1 };
    }
    if (pos < slot.to) {
      // 空 cell 整体是原子 widget，只能停靠其左缘（可见侧在前）
      if (doc.sliceString(slot.from, slot.to).trim() === "") return { pos: slot.from, assoc: 1 };
      return { pos, assoc: -1 };
    }
    if (pos === slot.to) return { pos, assoc: -1 }; // cell 右缘：可见侧在后
  }
  return { pos, assoc: -1 };
}

/** 改落到表格指定行：按原光标 x（goal column）取行内位置，吸附出隐藏原子区。 */
function cursorInTableRow(
  view: EditorView,
  row: TableRow,
  goalColumn: number | undefined,
): SelectionRange {
  const { doc } = view.state;
  let pos: number | null = null;
  if (goalColumn !== undefined) {
    const refPos = row.slots[0]?.from ?? row.from;
    const ref = view.coordsAtPos(refPos, 1) ?? view.coordsAtPos(row.from, 1);
    if (ref) {
      const x = view.contentDOM.getBoundingClientRect().left + goalColumn;
      pos = view.posAtCoords({ x, y: (ref.top + ref.bottom) / 2 }, false);
    }
  }
  const snapped = snapIntoCell(doc, row, Math.min(Math.max(pos ?? row.from, row.from), row.to));
  return EditorSelection.cursor(snapped.pos, snapped.assoc, undefined, goalColumn);
}

/** from 与表格在行进方向上是否相邻：之间没有非空白文本行（0 高空行不算间隔）。 */
function tableAdjacent(doc: Text, from: number, table: TableModel, forward: boolean): boolean {
  const fromLine = doc.lineAt(from).number;
  const edgeLine = doc.lineAt(forward ? table.from : table.to).number;
  const first = forward ? fromLine + 1 : edgeLine + 1;
  const last = forward ? edgeLine - 1 : fromLine - 1;
  for (let n = first; n <= last; n++) {
    if (doc.line(n).text.trim() !== "") return false;
  }
  return true;
}

function routeGridTable(
  view: EditorView,
  main: SelectionRange,
  target: SelectionRange,
  forward: boolean,
): SelectionRange {
  const { doc } = view.state;
  const from = main.head;
  const lo = Math.min(from, target.head);
  const hi = Math.max(from, target.head);
  const tree = ensureSyntaxTree(view.state, hi, 25) ?? syntaxTree(view.state);
  const tables = findTables((s, e) => doc.sliceString(s, e), doc.length, tree, lo, hi)
    .filter(isGridTable);
  if (tables.length === 0) return target;
  const goalColumn = main.goalColumn ?? (() => {
    // 与 moveCaretVertically 的起点归一化同理：DOM 回读后 assoc 归 0，隐藏
    // replace 左缘按 side 1 测量退化，需回退可见侧再取 x。
    const side = main.assoc || 1;
    const rect = view.coordsAtPos(from, side);
    const good = rect && !coordsDegenerate(rect) ? rect : view.coordsAtPos(from, -side as -1 | 1);
    return good ? good.left - view.contentDOM.getBoundingClientRect().left : undefined;
  })();

  const fromTable = tableAt(tables, from);
  if (fromTable) {
    if (tableAt(tables, target.head) === fromTable) {
      // 表内自然移动（向上常态）落点同样吸附出隐藏原子区
      const targetRow = fromTable.rows.find((r) => target.head >= r.from && target.head <= r.to);
      if (!targetRow) return target; // 分隔线等边角：不干预
      const snapped = snapIntoCell(doc, targetRow, target.head);
      return EditorSelection.cursor(snapped.pos, snapped.assoc, undefined, target.goalColumn);
    }
    const rowIndex = fromTable.rows.findIndex((r) => from >= r.from && from <= r.to);
    if (rowIndex < 0) return target; // 光标在分隔线等边角：不干预
    const next = forward ? fromTable.rows[rowIndex + 1] : fromTable.rows[rowIndex - 1];
    if (!next) return target; // 已在首/末行：离开表格
    // 自然移动漏过行进方向的下一行（向下扫描在行尾坐标退化所致）、或落到起点
    // 后方（起点坐标退化导致扫描起点错位）时，改落该行
    const missed = forward ? target.head > next.to || target.head < from : target.head < next.from || target.head > from;
    return missed ? cursorInTableRow(view, next, goalColumn) : target;
  }

  if (tableAt(tables, target.head)) return target; // 自然进入首/末行（向上常态）
  // 一步跨越整张表（向下常态）：相邻行进入首/末行 cell；不相邻保持整表跳过
  const crossed = tables.find((t) => (forward ? from < t.from && target.head > t.to : from > t.to && target.head < t.from));
  if (!crossed || !tableAdjacent(doc, from, crossed, forward)) return target;
  const row = forward ? crossed.rows[0] : crossed.rows[crossed.rows.length - 1];
  return cursorInTableRow(view, row, goalColumn);
}

/** 逻辑行扩选的一步是否落在 grid 表格行上（起点或逻辑行落点）：是则整步交给 `verticalTarget`，
 *  沿用与 ⌃N 相同的表格行路由与 cell 吸附（表格行不参与逻辑行边界落点）。
 *  过滤条件与 `routeGridTable` 逐字相同（矩形且未降级）——两处只能有一份判据。 */
function touchesGridTable(state: EditorState, a: number, b: number): boolean {
  const { doc } = state;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const tree = ensureSyntaxTree(state, hi, 25) ?? syntaxTree(state);
  const tables = findTables((s, e) => doc.sliceString(s, e), doc.length, tree, lo, hi)
    .filter(isGridTable);
  return tableAt(tables, a) !== undefined || tableAt(tables, b) !== undefined;
}

/** 垂直移动的落点（不含「非空选区折叠」这类调用方语义）：从 `start` 出发走一步。
 *  ⌃N / ⌃P 整条路径用本函数；⌃⇧N / ⌃⇧P 只在**表格行上**（或一步进入 grid 表格时）委托
 *  本函数——逻辑行扩选的普通行步长见 src/logical-line.ts。硬化口径只此一份（起点归一化 /
 *  文档边界兜底 / 跨原子块钳制 / 表格行路由）。 */
function verticalTarget(view: EditorView, start: SelectionRange, forward: boolean): SelectionRange {
  // 起点归一化：DOM 选区回读会把 assoc 归 0（实证：dispatch assoc=-1 的 cursor
  // 后同步读回 assoc=0）。落点停在隐藏 replace 左缘（表格管道符边界）时，CM
  // moveVertically 内部按 `start.assoc || (forward ? 1 : -1)` 取 side——空光标
  // 向下即 side 1，测量退化为全零 rect，goal column/扫描起点随之算出垃圾落点
  //（实测直接跳到文档开头）。退化则改用可见侧重建起点，CM 内部测量即恢复有效。
  let from = start;
  const startSide = (start.assoc || (forward ? 1 : -1)) as -1 | 1;
  if (coordsDegenerate(view.coordsAtPos(from.head, startSide)) && !coordsDegenerate(view.coordsAtPos(from.head, -startSide as -1 | 1))) {
    from = EditorSelection.cursor(from.head, -startSide, undefined, from.goalColumn);
  }
  const moved = view.moveVertically(from, forward);
  // 文档边界兜底（r1 review P2-2，与官方 cursorByLine 同款）：moveVertically 在
  // 末/首行原地不动时，改移行尾/行首——末行中段 ArrowDown 到行尾、首行到行首。
  let target = moved.head !== from.head ? moved : view.moveToLineBoundary(from, forward);
  if (target.head === from.head) return target;
  const clamped = clampAcrossBlockWidgets(view.state, from.head, target.head, forward);
  if (clamped !== target.head) target = EditorSelection.cursor(clamped);
  return routeGridTable(view, from, target, forward);
}

/** 折叠揭示的自愈（M222 回归 3）：当年 0 高分隔行（.cm-lp-block-separator，M218 C1 阶梯；
 *  M399 已随空行正常行高化退场）让 CM heightmap 的逐行估算与真实行高系统性偏离——长文档
 *  大跨度揭示时，校正环路每 pass 只能学进一个视口的行高，累计误差超过 CM 测量环路的
 *  6 次预算（"Viewport failed to stabilize"），scrollIntoView 停在半路（探针实证：
 *  caretBottom 962 vs scrollerBottom 775 卡死；分隔行还原为正常高度即收敛；直赋
 *  scrollTop 会被 CM 的滚动锚定保持回卷）。自愈：settle 后光标仍在视口外就补发一次
 *  scrollIntoView——heightmap 的行高学习跨轮累计，第二轮带着已学高度重算即收敛（探针
 *  实证：补发一轮 caretBottom 962→770 且不回卷）。CM 的环路在一次 rAF 内跑完（含放弃
 *  分支），故 rAF 后即 settle 点；CM 自己收敛时这是 no-op；选区已变（用户又敲了键）
 *  则放弃，不跟用户抢滚动。0 高行虽退场，其它高度估算漂移（widget 异步测高、折行翻转）
 *  仍可能触发同一形态，本自愈保留为通用兜底。M399 重写节奏（空行正常行高化后文档翻倍暴露）：
 *  ① 逐帧补发会让 CM 的测量-学习环路永远有新滚动待应用、永远学不完（探针实证：每帧补发
 *  卡死在 caretBottom 866 vs 775；静默后单次补发即收敛 9928/770）——故每次补发后静默
 *  4 帧再复查；② heightmap 学习中坐标会经过「恰好在内」的瞬态（t=35ms 在内、t=63ms 又被
 *  CM 迟到的校正顶出并卡死）——「在内」不能作为收手依据，改为 500ms 预算窗内持续守望：
 *  在窗内任何时刻光标在视口外就补发，撞窗止；选区一变即放弃。 */
function healCollapsedReveal(view: EditorView, pos: number, giveUpAt = performance.now() + 500, cooldown = 0): void {
  requestAnimationFrame(() => {
    if (view.state.selection.main.head !== pos) return;
    if (performance.now() >= giveUpAt) return;
    if (cooldown > 0) {
      healCollapsedReveal(view, pos, giveUpAt, cooldown - 1);
      return;
    }
    const coords = view.coordsAtPos(pos);
    if (!coords) return;
    const rect = view.scrollDOM.getBoundingClientRect();
    if (coords.bottom <= rect.bottom + 1 && coords.top >= rect.top - 1) {
      healCollapsedReveal(view, pos, giveUpAt);
      return;
    }
    view.dispatch({ scrollIntoView: true });
    healCollapsedReveal(view, pos, giveUpAt, 4);
  });
}

function moveCaretVertically(view: EditorView, forward: boolean): boolean {
  const main = view.state.selection.main;
  if (!main.empty) {
    // 非空选区：与原生行为一致，折叠到移动方向的一端；scrollIntoView 揭示光标
    //（r1 review P2-1：否则 Cmd+A → ArrowDown 光标到文档末尾但不可见）。
    const anchor = forward ? main.to : main.from;
    view.dispatch({ selection: { anchor }, scrollIntoView: true, userEvent: "select" });
    healCollapsedReveal(view, anchor);
    return true;
  }
  const target = verticalTarget(view, main, forward);
  if (target.head === main.head) return true; // 行首 ArrowUp / 行尾 ArrowDown：已无可移，仍视为已处理
  view.dispatch({
    selection: target,
    // scrollIntoView 传 SelectionRange（而非裸 pos）：caret 绘制与滚动测量都按
    // `range.assoc || 1` 取坐标 side，原子区邻接位必须带可见侧 assoc，否则测量
    // 退化成全零 rect、揭示滚动把整窗内容拉偏（M118）。
    effects: EditorView.scrollIntoView(target, { y: "nearest" }),
    userEvent: forward ? "move.line.down" : "move.line.up",
  });
  return true;
}

// 键位归统一层（M131）：⌃N/⌃P 与 ArrowUp/ArrowDown 的绑定在 keys.ts 的 KEY_BINDINGS，
// 命令实现仍是上面这两个函数——迁移只换了键位来源，移动语义与硬化原语一字未动。
// 原写法用 `{ mac: "Ctrl-n" }` 做平台分支（CM keymap 的 mac 标记）；现在 ⌃ 系一律归
// Emacs（D1），不再需要平台替换。

// 水平光标移动（M110/M111 真实桌面缺陷修复）：macOS Emacs 风格 Ctrl-F/B 原本走原生
// contenteditable 路径——原生 caret 无法进入 CM 的 replace 原子范围（公式
// widget），在边界卡住后经 posAtDOM 回弹跳过，永远无法进入公式。改由 CM 派发：
// 默认沿用 CM 语义（原子/隐藏装饰整体跳过）；唯一例外是数学公式——moveByChar
// 把隐藏 span 当原子一步跳过（落点在 span 另一侧边界）时，钳制为跨入 span 一个
// 字符。选区落入 span 即触发装饰显露（math.ts 选区重叠口径），源码可见、可继续
// 逐字符编辑；不会在隐藏源码长度上逐位空走。未装饰上下文（表格单元格/代码内的
// $）不产生原子跳步，钳制条件（落点越过 span 边界）不成立，逐字符通行不受影响。
/** display span 的收尾行在 span 之外是否有可见内容（全空白 = 该行随 widget 隐藏）。 */
function closingLineVisible(state: EditorState, s: MathSpan): boolean {
  const line = state.doc.lineAt(s.to);
  const prefix = s.from >= line.from ? state.doc.sliceString(line.from, s.from) : "";
  return (prefix + state.doc.sliceString(s.to, line.to)).trim() !== "";
}

function mathSpanCrossed(state: EditorState, from: number, to: number, forward: boolean): MathSpan | null {
  let best: MathSpan | null = null;
  for (const s of mathSpansInWindow(state.doc, Math.min(from, to), Math.max(from, to), 4096, 4096)) {
    if (forward) {
      // from 在 span 起点或其左（span 内部意味着已显露、正常逐字符），且落点越过起点
      if (s.from < from || s.from >= to) continue;
      if (best === null || s.from < best.from) best = s;
    } else {
      // 光标已在 span 内（已显露，正常逐字符）不关涉
      if (s.to > from) continue;
      if (s.to < to) {
        // 落点越过 span 右端：仅当 display span 的收尾行随 widget 隐藏（span 之外
        // 全是空白）才算跨越——尾巴逐字符走过全是不可见空走（M118 真实桌面缺陷：
        // `$$` 闭合行带两个尾随空格时 Ctrl+B 需 6 次才进入公式）。收尾行有可见
        // 内容（如 `$$ 注释`）时尾巴照常逐字符通行。
        if (!s.display) continue;
        if (state.doc.lineAt(s.to).number !== state.doc.lineAt(to).number) continue;
        if (closingLineVisible(state, s)) continue;
      } else if (s.to === to) {
        // 跨行落点钉在 span 右边界是「边界空走」（M113 真实桌面缺陷）：块级公式
        // 下方段落 / 行尾公式下一行行首按 Ctrl-B，光标停在不可见的边界位不进入，
        // 需再按一次（实测共 3 次）。跨行到达时直接钳入 span。同一行内的边界
        // 停靠：行内 span 保留（那是可见的可编辑位置，M111 既有行为）；display
        // span 仅当收尾行有可见内容时保留——否则边界位随 widget 隐藏，停靠即空走。
        if (state.doc.lineAt(from).number === state.doc.lineAt(to).number) {
          if (!s.display) continue;
          if (closingLineVisible(state, s)) continue;
        }
      }
      if (best === null || s.to > best.to) best = s;
    }
  }
  return best;
}

/** caret 落点的可见侧 assoc：优先按给定方向取侧，坐标测量退化（隐藏 replace 邻接位）
 *  则翻转到另一侧——退化侧的 scrollIntoView 会把整窗内容下挫（M118 缺陷族机制）。 */
function caretAssoc(view: EditorView, pos: number, preferred: -1 | 1): -1 | 1 {
  return coordsDegenerate(view.coordsAtPos(pos, preferred)) ? (preferred === 1 ? -1 : 1) : preferred;
}

/** 水平移动的落点（不含选区形态处理）：扩选命令与 ⌃F/⌃B 共用同一原子块/数学公式口径。 */
function horizontalTarget(view: EditorView, from: SelectionRange, forward: boolean): number {
  let head = view.moveByChar(from, forward).head;
  // 列表 marker 的隐藏源码区间是一个原子步（合同 docs/specs/editor-caret.md 的 C6、
  // docs/specs/lists.md 的 L5）：`moveByChar` 按文档位置逐字符走，隐藏的 `1. ` 会被
  // 走成 3 个不可见的落点——Ctrl+F 从行首要按 3 次才进正文，Ctrl+B 从正文起点要按 3 次
  // 才回到行首（Alex 2026-10-29 报告）。落点落在区间内部时钳到可见一侧的边界：这一步既是
  // 「跨过 marker」也是「停在可见行首 / 正文起点」。判定本体在 lists.ts（与渲染共用一份），
  // 这里只做钳制——不改文档、不改 marker 的渲染态。
  const snapped = listHiddenRangeAt(view.state, head, forward);
  if (snapped !== null) head = snapped;
  // cell 里的 `\|` 渲染为一个可见的 |，是一个 caret 步长（评审 r1 P2-2 裁定 B）：落在反斜杠与管道符之间时越到移动方向的一侧。
  const escaped = escapedPipeSpanAt(view.state, head);
  if (escaped !== null) head = forward ? escaped.to : escaped.from;
  const span = mathSpanCrossed(view.state, from.head, head, forward);
  if (span !== null) {
    // 字素簇步进走共用核（src/quote-card.ts）——取 ±64 字符窗口避免大文档整篇 sliceString
    // 的那件事由核自己按窗口读（口径与编辑器 / composer 两侧一致，只有一份）。
    const read = (a: number, b: number): string => view.state.doc.sliceString(a, b);
    const edge = forward ? span.from : span.to;
    head = forward ? clusterForward(read, edge, view.state.doc.length) : clusterBackward(read, edge, 0);
  }
  return head;
}

function moveCaretHorizontally(view: EditorView, forward: boolean): boolean {
  const main = view.state.selection.main;
  if (!main.empty) {
    // 非空选区：与原生行为一致，折叠到移动方向的一端。
    view.dispatch({ selection: { anchor: forward ? main.to : main.from }, scrollIntoView: true, userEvent: "select" });
    return true;
  }
  const head = horizontalTarget(view, main, forward);
  if (head === main.head) return true;
  // 落点 assoc 取可见侧（退化则翻转），理由见 caretAssoc。
  const target = EditorSelection.cursor(head, caretAssoc(view, head, forward ? 1 : -1));
  view.dispatch({
    selection: target,
    effects: EditorView.scrollIntoView(target, { y: "nearest" }),
    userEvent: forward ? "move.char.forward" : "move.char.backward",
  });
  return true;
}

// 键位归统一层（M131）：⌃F/⌃B/⌃E 的绑定在 keys.ts 的 KEY_BINDINGS，命令实现不动。

// Ctrl-E / Ctrl-A（macOS 文本系统的行尾 / 行首）改由 CM 派发（M118 真实桌面缺陷：这两个键
// 原本走原生 contenteditable 路径——原生 caret 在 grid 表格 cell 内落点失控，实测落在隐藏
// 管道符边界上，落点坐标测量退化（coordsAtPos top≈0），揭示滚动随之把整窗内容下挫；与 M103
// 垂直移动、M111 水平移动同一修复口径）。M132 的扩选变体（⌃⇧E / ⌃⇧A）与它们共用同一落点
// 计算，硬化口径只此一份。

/** 落点是否画得出 caret：前侧（assoc +1，即落点后一个字符所属的 DOM 节点）可测量
 *  才算可停靠。隐藏 replace（表格管道符、标题尾部标记）之后的位置测量退化为全零或
 *  null——那里 caret 没有位置（M168 实测：原生 caret 矩形 0×0，WKWebView 上表现为
 *  「光标串到下一行 cell」）。判据与 ⌃A 场景的「行内第一个可测量位置」同一条。 */
function dockable(view: EditorView, pos: number): boolean {
  const coords = view.coordsAtPos(pos, 1);
  return coords !== null && !coordsDegenerate(coords);
}

// cell 归属与 cell 内容区间（含 M168/M185 的 ⌃E 落点口径）在 src/cell-geometry.ts——纯位置判定，
// 单独立模块是为了让 tests/unit 那一层能直接加载并驱动它（editor.ts 的 import 图 strip-only 加载不了）。

/** 行首 / 行尾落点（含隐藏 replace 退化回退）。
 *  moveToLineBoundary 取文本行边界（硬边界，段落语义，不受软换行截断）；落点藏进隐藏
 *  replace（表格管道符、标题尾部标记）时坐标测量退化，回退到可停靠位置（dockable）——
 *  这正是 M118 未修净的那一半：当时的回退判据看的是后侧（assoc -1）、而 caret 画在前侧，
 *  隐藏管道符边界因此被判成「可停靠」，落点停在无 caret 的边界位上（M168 真实桌面缺陷：
 *  「表格 cell 里 ⌃E，光标会进入下面一行的 cell，而不是移动到当前 cell 的末尾」）。
 *
 *  表格 cell 内的行尾 = **当前 cell 的内容右缘**（不是整个表格行的行尾——那是末 cell；
 *  也不是文本行行尾——那里是隐藏管道符边界）。行首不并入本口径：行的可见行首（首 cell
 *  内容起点）本身可停靠，⌃A 的行级语义照旧（见 keymap-commands spec）。assoc 取可见侧
 *  （行尾 -1、行首 1）：退化侧的 scrollIntoView 会把整窗内容拉偏（M118，实测 ⌃A 未修前
 *  scrollTop 下挫 62px）。 */
function lineBoundaryTarget(view: EditorView, from: SelectionRange, forward: boolean): { head: number; assoc: -1 | 1 } {
  const { doc } = view.state;
  let head = view.moveToLineBoundary(from, forward, false).head;
  let limit = forward ? doc.lineAt(head).from : doc.lineAt(head).to;
  if (forward) {
    const edge = cellContentEdge(view.state, from.head);
    if (edge) {
      head = edge.to;
      limit = edge.from;
    }
  }
  if (head !== from.head) {
    while (forward ? head > limit : head < limit) {
      if (dockable(view, head)) break;
      head = forward ? prevCluster(view.state, head, limit) : nextCluster(view.state, head, limit);
    }
  }
  return { head, assoc: caretAssoc(view, head, forward ? -1 : 1) };
}

function moveCaretToLineEnd(view: EditorView): boolean {
  const main = view.state.selection.main;
  if (!main.empty) {
    // 非空选区：与原生行为一致，折叠到右端；scrollIntoView 揭示光标。
    view.dispatch({ selection: { anchor: main.to }, scrollIntoView: true, userEvent: "select" });
    return true;
  }
  const { head, assoc } = lineBoundaryTarget(view, main, true);
  if (head === main.head) return true; // 已在行尾：仍视为已处理
  const target = EditorSelection.cursor(head, assoc);
  view.dispatch({
    selection: target,
    effects: EditorView.scrollIntoView(target, { y: "nearest" }),
    userEvent: "move.line.end",
  });
  return true;
}

function moveCaretToLineStart(view: EditorView): boolean {
  const main = view.state.selection.main;
  if (!main.empty) {
    // 非空选区：与原生行为一致，折叠到左端；scrollIntoView 揭示光标。
    view.dispatch({ selection: { anchor: main.from }, scrollIntoView: true, userEvent: "select" });
    return true;
  }
  const { head, assoc } = lineBoundaryTarget(view, main, false);
  if (head === main.head) return true; // 已在行首：仍视为已处理
  const target = EditorSelection.cursor(head, assoc);
  view.dispatch({
    selection: target,
    effects: EditorView.scrollIntoView(target, { y: "nearest" }),
    userEvent: "move.line.start",
  });
  return true;
}

// ---------------------------------------------------------------------------
// M132：编辑命令（删除 / 转置 / kill-yank / 翻屏 / 重定位 / keyboard-quit）与
// shift-extend 扩选
//
// 全部建在上面的硬化原语上（先取落点、assoc 取可见侧、scrollIntoView 传 SelectionRange、
// 退化测量回退、跨原子块钳制），不换用 CM stock 命令，也不把按键留给原生 contenteditable
// 路径。另加一条 M132 硬纪律：**表格 cell 内不跨过隐藏管道符**——grid 表格的行内管道符是
// 零宽 replace，跨过去删除即破坏表格结构（M129 survey 实证），故所有编辑命令先取所在 cell
// 的可见内容区间，再在其中取步长。
// ---------------------------------------------------------------------------

/** 编辑命令的可见边界：表格 cell 内用 cell 内容区间，表格外用整篇文档。 */
function editLimits(state: EditorState, pos: number): { from: number; to: number; clamp: CellClamp | null } {
  const clamp = cellClamp(state, pos);
  return { from: clamp?.from ?? 0, to: clamp?.to ?? state.doc.length, clamp };
}

/** 编辑器侧的薄包装：口径的唯一来源是 `src/quote-card.ts` 的共用核（reader 读 `EditorState.doc`）。 */
const docReader = (state: EditorState): TextReader => (from, to) => state.doc.sliceString(from, to);
const scanForward = (state: EditorState, pos: number, limit: number, match: (ch: string) => boolean): number =>
  scanRunForward(docReader(state), pos, limit, match);
const scanBackward = (state: EditorState, pos: number, limit: number, match: (ch: string) => boolean): number =>
  scanRunBackward(docReader(state), pos, limit, match);
const forwardWordEnd = (state: EditorState, pos: number, limit: number): number =>
  wordEndForward(docReader(state), pos, limit);
const backwardWordStart = (state: EditorState, pos: number, limit: number): number =>
  wordStartBackward(docReader(state), pos, limit);
const nextCluster = (state: EditorState, pos: number, limit: number): number =>
  clusterForward(docReader(state), pos, limit);
const prevCluster = (state: EditorState, pos: number, limit: number): number =>
  clusterBackward(docReader(state), pos, limit);

// ---------------------------------------------------------------------------
// change propose-table-selection-shape-dec09：形状含 cell 矩形 / 整行吸附时的编辑入口（ADR 0009）
// ---------------------------------------------------------------------------

/** 「操作没有执行」时的一句话说明出口（ADR 0009 Decision 8 的唯一例外；装配层注入 toast）。编辑结果本身一律不提示。 */
let tableEditNotice: ((text: string) => void) | null = null;
export function setTableEditNotice(port: ((text: string) => void) | null): void {
  tableEditNotice = port;
}

function noticeRejected(plan: Exclude<ShapeEditPlan, { ok: true }>): void {
  if (plan.reason === "oversize") {
    tableEditNotice?.(t("D1164", { blockRows: plan.block.rows, blockCols: plan.block.cols, rows: plan.target.rows, cols: plan.target.cols }));
  } else if (plan.reason === "combo-block") {
    tableEditNotice?.(t("D1165", { blockRows: plan.block.rows, blockCols: plan.block.cols }));
  } else tableEditNotice?.(t("D1166"));
}

/** 形状含 cell 时按形状编辑（editor-live-preview「cell 矩形选区上的编辑」），返回 true = 已处置（含只读空转与拒绝）；
 *  线性形状返回 false，由调用方走既有线性路径。一次调用 = 一个事务 = 一个撤销步，带 `rectEdit` annotation。 */
function applyShapeEdit(view: EditorView, op: ShapeEditOp, userEvent: string, kill?: { forward: boolean }): boolean {
  const state = view.state;
  if (state.selection.main.empty) return false;
  const shape = selectionShape(state);
  if (shape.kind === "linear") return false;
  if (state.readOnly) return true;
  const plan = planShapeEdit(state, shape, op);
  if (plan === null) return false;
  if (!plan.ok) {
    noticeRejected(plan);
    return true;
  }
  if (kill) setKillSlot({ text: shapeClipboard(state, shape).text, forward: kill.forward, anchor: String(state.selection.main.from) });
  const after = state.update({ changes: plan.changes, selection: plan.selection, filter: false }).state;
  const head = plan.selection.main;
  view.dispatch({
    changes: plan.changes,
    selection: plan.selection,
    annotations: rectEdit.of(true),
    effects: shapeRevealEffect(after) ?? EditorView.scrollIntoView(EditorSelection.cursor(head.head), { y: "nearest" }),
    userEvent,
  });
  recordSelectionAfterEdit(view);
  return true;
}

/** 让重做落在编辑留下的选区上（评审 r1-delta）：CM history 的重做选区取该事件的 `selectionsAfter[0]`，缺省时才把编辑前的选区
 *  经改动映射过来——矩形键入后那是 Q 所在格到右格的两格矩形，而不是键入后的光标。紧跟一条只改选区、选区不变的事务，history 就把
 *  编辑后的选区记进这个事件的 selectionsAfter（`@codemirror/commands` 的 addSelection）。代价：此后的下一次键入不再并进这次编辑的
 *  撤销步（selectionsAfter 非空的事件不再合并），即「替换矩形」与随后接着键入是两个撤销步。 */
function recordSelectionAfterEdit(view: EditorView): void {
  view.dispatch({ selection: view.state.selection, userEvent: "select" });
}

/** 删除一段并把光标落在删除起点：变更与落点同一事务（可见侧 assoc + 揭示滚动）。 */
function deleteRange(view: EditorView, from0: number, to0: number, userEvent: string): void {
  if (from0 >= to0) return;
  // cell 里的 `\|` 渲染为一个可见的 |、是一个 caret 步长：删除边界切开它时删整个序列（评审 r1 P2-2，编排方裁定 B）。
  const { from, to } = expandEscapedPipe(view.state, from0, to0);
  // 一格之内的删除过结构后置校验与逐行补竖线（tasks 6.1e，Alex「修。」）：无首尾竖线表里删空首格 / 末格会错列或整表降级。
  const checked = planInCellChange(view.state, { from, to, insert: "" });
  if (checked === null) {
    tableEditNotice?.(t("D1166"));
    return;
  }
  if (checked !== undefined) {
    const at = checked.mapPos(from, 1);
    const cursor = EditorSelection.cursor(at, caretAssoc(view, from, -1));
    view.dispatch({ changes: checked, selection: cursor, effects: EditorView.scrollIntoView(cursor, { y: "nearest" }), userEvent });
    return;
  }
  const target = EditorSelection.cursor(from, caretAssoc(view, from, -1));
  view.dispatch({
    changes: { from, to },
    selection: target,
    effects: EditorView.scrollIntoView(target, { y: "nearest" }),
    userEvent,
  });
}

/** Emacs C-d：删除光标后的一个字符；有选区则删除选区。 */
function deleteCharForward(view: EditorView): void {
  const state = view.state;
  if (state.readOnly) return;
  const main = state.selection.main;
  if (!main.empty) {
    if (applyShapeEdit(view, { kind: "clear" }, "delete.selection")) return;
    deleteRange(view, main.from, main.to, "delete.selection");
    return;
  }
  const limits = editLimits(state, main.head);
  const start = Math.max(main.head, limits.from);
  deleteRange(view, start, nextCluster(state, start, limits.to), "delete.char.forward");
}

/** Emacs C-h（macOS 退格键位）：删除光标前的一个字符；有选区则删除选区。 */
function deleteCharBackward(view: EditorView): void {
  const state = view.state;
  if (state.readOnly) return;
  const main = state.selection.main;
  if (!main.empty) {
    if (applyShapeEdit(view, { kind: "clear" }, "delete.selection")) return;
    deleteRange(view, main.from, main.to, "delete.selection");
    return;
  }
  const limits = editLimits(state, main.head);
  const end = Math.min(main.head, limits.to);
  // 隐藏的行首前缀对删除与对光标一样是一个单位；屏幕不变时删掉 ← 会跨过的范围（change unify-quote-prefix-reveal-dec14
  // 评审 r1 P2-1，判定在 lists.ts planBackwardDelete）。
  const plan = planBackwardDelete(state, end, prevCluster(state, end, limits.from), null);
  const from = plan === "upstream" ? end : Math.max(plan.from, limits.from);
  deleteRange(view, from, end, "delete.char.backward");
}

/** ⌃H（`editor.delete-char-backward`）与物理 Backspace 同一条删除链（评审 r1 P2-1）：先上游 `deleteMarkupBackward`
 *  （markdown keymap 给物理 Backspace 的那一条，删最内一层列表 / 引用标记），未命中再按字素删除。 */
function deleteBackwardChain(view: EditorView): void {
  if (!markupBackspace(view)) deleteCharBackward(view);
}

/** 删除链的上游段：deleteMarkupBackward 会动手时按 planBackwardDelete 取「有可见变化」的结果并派发，返回 true；
 *  上游不处理返回 false（调用方走字素删除）。物理 Backspace 的 md keymap 与 ⌃H 共用这一处。 */
function markupBackspace(view: EditorView): boolean {
  const state = view.state;
  if (state.readOnly || view.composing || state.selection.ranges.length !== 1 || !state.selection.main.empty) return false;
  let tr: Transaction | null = null;
  if (!deleteMarkupBackward({ state, dispatch: (t) => { tr = t; } }) || tr === null) return false;
  const head = state.selection.main.head;
  const plan = planBackwardDelete(state, head, Math.max(0, head - 1), (tr as Transaction).state);
  if (plan === "upstream") view.dispatch(tr);
  else deleteRange(view, plan.from, plan.to, "delete.char.backward");
  return true;
}

/** 无修饰物理 Backspace 的字素步长（M860）：md 与 code 两个编辑面同一份判定。
 *
 *  折叠 caret 上的 `deleteContentBackward` 一律按 `prevCluster`（`quote-card.clusterBackward`）
 *  删一个整簇，与 `⌃H` / `⌃D` 同一份步长核。判据只读 `EditorState` 与 InputEvent 的
 *  `inputType`：修饰键变体不以本类型到达（`⌥⌫` = `deleteWordBackward`、`⌘⌫` =
 *  `deleteHardLineBackward` / `deleteSoftLineBackward`），因此「只认 `deleteContentBackward`」
 *  就是「只认无修饰 Backspace」；IME 组合期、只读会话与非空选区（归 M854 的选区编辑合同）
 *  保持既有路径。一个事务 = 一条 history 步。 */
function absorbGraphemeBackspace(event: InputEvent, view: EditorView): boolean {
  if (event.inputType !== "deleteContentBackward") return false;
  const state = view.state;
  if (state.readOnly || view.compositionStarted || event.isComposing) return false;
  const ranges = state.selection.ranges;
  if (ranges.length !== 1 || !ranges[0].empty) return false;
  event.preventDefault();
  deleteCharBackward(view);
  return true;
}

/** Emacs M-d kill-word：kill 到下一个词尾（先跳过非词字符）。 */
function deleteWordForward(view: EditorView): void {
  const state = view.state;
  if (state.readOnly) return;
  const main = state.selection.main;
  if (!main.empty) {
    if (applyShapeEdit(view, { kind: "clear" }, "delete.kill", { forward: true })) return;
    killRange(view, main.from, main.to, true);
    return;
  }
  const limits = editLimits(state, main.head);
  const start = Math.max(main.head, limits.from);
  killRange(view, start, forwardWordEnd(state, start, limits.to), true);
}

/** Emacs M-DEL backward-kill-word：kill 回上一个词首。 */
function deleteWordBackward(view: EditorView): void {
  const state = view.state;
  if (state.readOnly) return;
  const main = state.selection.main;
  if (!main.empty) {
    if (applyShapeEdit(view, { kind: "clear" }, "delete.kill", { forward: false })) return;
    killRange(view, main.from, main.to, false);
    return;
  }
  const limits = editLimits(state, main.head);
  const end = Math.min(main.head, limits.to);
  killRange(view, backwardWordStart(state, end, limits.from), end, false);
}

// ---------------------------------------------------------------------------
// M836 / M854：原生删除与键入替换的回读闸门（合同 docs/specs/lists.md L7）
// ---------------------------------------------------------------------------
//
// 现场（M835 双引擎实测）：裸 Delete / Backspace / ⌘⌫ 在行边界上删除换行时，浏览器会
// 重建「被吸收行」的 DOM——contenteditable=false 的 replace widget（ListMarker /
// WikilinkWidget / InlineMathWidget / 链接尾标）被摊平成显示文本，隐藏的源码标记
// （`**`、`#`、`>`）直接消失；CM 的 tile 映射随 widget 节点一起失效，DOMReader 按
// 文本回读，于是显示字形（`–`、`x`、`→`）被写进源文档并随 ⌘S 落盘。
//
// M854：M842 在双引擎上推翻了「选区删除不会被原生路径改写」这个前提假设（M836 探针
// 未覆盖 replace 区间**内部**的端点）。选区任一端落在渲染隐藏区里时，Backspace /
// Delete 同样落到原生路径，DOMReader 按渲染结果回写源码：表格结构被摧毁、有序列表
// marker 被吞，⌘S 把损坏结果落盘。M854 探针（chromium + webkit，程序化选区）坐实：
// state 里的选区与目标源码 range 逐值一致、文档未被触碰；原生删除后两引擎的损坏形状
// 还各不相同（列表上 chromium 多出换行、WebKit 丢一个空格），而同一 range 的显式事务
// 两引擎都逐字节等于「删掉该源码 range」。失真因此来自 DOM 回写，不在选区测量。
//
// 判据刻意**不检测 widget、不读 DOM 文本形状**：只读 EditorState。三类命中都是
// preventDefault + dispatch 显式事务：
//   · 非空选区删除（M854）：删掉的精确等于 state 里选区的源码字节，方向 / 删除粒度都不
//     改变合同（原生对非空选区的语义本来就是「删掉选区」）；
//   · 非空选区键入替换（M854 / M855 finding）：`insertText` 覆盖非空选区时按选区的源码
//     range 做 `replaceSelection(text)`——WebKit 的原生 edit target range 以可见 DOM 相邻
//     文本为单位，会把选区前的 cell 对齐空白一并吃掉（M855 探针）；IME 组合
//     （`insertCompositionText`）与粘贴（`insertFromPaste`）不在此列，语义不变；
//   · 空光标恰在行边界（M836）：被吸收的一侧确有行时删一个换行 / 按词删除。
//   · 空光标落在 grid 表格 cell slot 内（M855）：WebKit 原生键入会把 slot 首尾的对齐
//     空白当块级 padding（插入点折到块首、吃掉 padding），Backspace / Delete 的 target
//     range 还会跨过零宽 replace 覆盖的隐藏管道 / 换行 / 分隔行；命中时按 state 位置做
//     显式事务（键入插入 `event.data`；单字符删除走应用自身的 deleteCharBackward /
//     deleteCharForward，步长与 ⌃H / ⌃D 同源）。
//   · 折叠光标的无修饰 Backspace（M860）：任何位置都按 `prevCluster`
//     （`quote-card.clusterBackward`）删一个整字素簇，与 ⌃H / ⌃D 同一份步长核——浏览器
//     原生的码点粒度会把组合标记 / 肤色 / 职业 ZWJ / RTL 附标劈成孤立附标（M843 finding，
//     Chromium 比 WebKit 更碎）。md 与 code 两个编辑面同判（code 侧见
//     `codeGraphemeBackspaceGate`）；修饰键变体以不同 inputType 到达、IME 组合期、只读
//     会话与非空选区保持既有路径。
// 覆盖面因此与「哪一类 replace 装饰」无关（表格管道、列表 marker、链接、公式、隐藏
// 标记与将来的 widget 同在类内）；纯文本上的事务结果与原生逐字节相同，不需要按渲染
// 形状分支。
//
// 未被接管的按键先到 keymap（本文件的 markupKeymap / 上游 markdownKeymap），所以闸门
// 的实际命中面是「真的会落到浏览器原生编辑」的入口。空光标的行内前删由 M860 接管
// （md / code 同判）；forward Delete 仍走原生（两引擎按字素簇），grid 表格 cell slot 内
// 的删除另见 M855。
// forward 行删除变体（deleteSoftLineForward / deleteHardLineForward）在空光标时两引擎
// 实测 no-op 且默认键位不可达，不收；带选区时它们与其它删除同属一个合同，收。
//
// 词删除变体（⌥⌫ / ⌥⌦）在默认键位表里已绑到应用命令、不落原生；闸门仍收它们：空光标
// 命中时调用同一应用命令（杀词 + kill 槽），带选区时与其它删除同走「按选区源码删除」。
// 这样「键位被解绑后仍有确定落点」且两引擎结果一致——两引擎原生的行首词删除语义本就
// 不同（Chromium 只删换行，WebKit 删前一个词 + 换行）。
const LINE_MERGE_FORWARD_INPUTS = new Set(["deleteContentForward", "deleteWordForward"]);
const LINE_MERGE_BACKWARD_INPUTS = new Set([
  "deleteContentBackward",
  "deleteWordBackward",
  "deleteSoftLineBackward",
  "deleteHardLineBackward",
]);

/** 带选区时能落到原生路径的全部删除类 inputType（含行删除的 forward 变体）。 */
const SELECTION_DELETE_INPUTS = new Set([
  ...LINE_MERGE_FORWARD_INPUTS,
  ...LINE_MERGE_BACKWARD_INPUTS,
  "deleteSoftLineForward",
  "deleteHardLineForward",
]);

/** 折叠光标落在 grid 表格 cell slot 内时接管的单字符删除（M855；键入另由 insertText
 *  分支命中）。 */
const TABLE_CELL_DELETE_INPUTS = new Set(["deleteContentBackward", "deleteContentForward"]);

/** 非空选区的删除落点：删掉 state 里每个非空区间的**源码字节**，一个事务 = 一条 history
 *  步。单区间走既有 deleteRange（可见侧 assoc + 揭示滚动）；多区间按 state.selection 逐
 *  区间生成 changes，空区间原地保留——删除粒度只认 state，不读 DOM 形状（多光标当前未
 *  启用 `EditorState.allowMultipleSelections`，这里仍按 state 的一般形态处理）。 */
function deleteSelectedRanges(view: EditorView): void {
  const state = view.state;
  const ranges = state.selection.ranges;
  if (ranges.length === 1) {
    deleteRange(view, ranges[0].from, ranges[0].to, "delete.selection");
    return;
  }
  const spec = state.changeByRange((range) =>
    range.empty
      ? { range }
      : { changes: { from: range.from, to: range.to }, range: EditorSelection.cursor(range.from, -1) },
  );
  view.dispatch(state.update(spec, { scrollIntoView: true, userEvent: "delete.selection" }));
}

/** 选区落在一格之内时按 cell 的转义口径写（tasks 6.2）；否则原文。 */
function cellEscaped(state: EditorState, from: number, to: number, text: string): string {
  const cell = cellOfChange(state, from, to);
  return cell === null ? text : escapeCellValue(text, state.doc.sliceString(cell.slot.from, from));
}

/** 形状含 cell 时的 DOM 入口（tasks 6.1）：键入进左上格、删除类清空、Enter 只消费；其余会改文档的原生输入一律消费且
 *  不改文档（拼写替换、格式化、拖入等），用户发起的被拒给一句说明。撤销类交回既有路径。 */
function absorbShapeInput(event: InputEvent, view: EditorView): boolean {
  const type = event.inputType;
  if (type.startsWith("history")) return false;
  event.preventDefault();
  if (type === "insertText") {
    if (event.data !== null && event.data !== "") applyShapeEdit(view, { kind: "type", text: event.data }, "input.type");
    return true;
  }
  if (type.startsWith("delete")) {
    applyShapeEdit(view, { kind: "clear" }, "delete.selection");
    return true;
  }
  if (type === "insertParagraph" || type === "insertLineBreak") return true;
  tableEditNotice?.(t("D1167"));
  return true;
}

/** 非空选区的键入替换落点：按 `state.selection` 的源码 range 做 `replaceSelection`，一个事务
 *  = 一条 history 步、光标落在插入文本之后。`insertText` 的文本来自 beforeinput 的 `data`；
 *  空串 / 缺失数据交回原生（不猜意图）。 */
function replaceSelectedRanges(view: EditorView, text: string): void {
  view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: "input.type" });
}

const compositionStarts = new WeakMap<EditorView, number>();
const COMPOSITION_BACKSPACE_INPUTS = new Set(["deleteContentBackward", "deleteCompositionText"]);

/** 组合中 Backspace 只在即将删空 marked text 时改走显式事务；起点处消费事件、不改文档。
 *  L6 范围收窄：只有列表内容起点（真列表项 / 段落后 `- ` 的 setext 候选）才接管；
 *  普通段落、表格、代码块交回原生 IME（P2-1，合同 docs/specs/lists.md L6）。 */
function absorbCompositionBackspace(event: InputEvent, view: EditorView): boolean {
  if (!COMPOSITION_BACKSPACE_INPUTS.has(event.inputType)) return false;
  const start = compositionStarts.get(view);
  const main = view.state.selection.main;
  if (start === undefined || !main.empty || main.head < start) return false;
  if (!listContentStartAt(view.state, start)) return false;
  if (main.head === start) {
    event.preventDefault();
    return true;
  }
  const from = prevCluster(view.state, main.head, start);
  if (from !== start) return false;
  event.preventDefault();
  deleteRange(view, from, main.head, "input.type.compose");
  return true;
}

/** beforeinput 闸门本体：命中返回 true（事件已消费），否则 false 让原生编辑照常发生。 */
function absorbNativeEdit(event: InputEvent, view: EditorView): boolean {
  const state = view.state;
  // `view.composing` 只在已有组合改动后为真，`view.compositionStarted` 才覆盖
  // compositionstart 到首个改动之间的窗口。组合期只接管即将删空 marked text 的
  // Backspace；WKWebView 的 inputType 是 deleteCompositionText，Chromium 是
  // deleteContentBackward。其余输入仍交回 CM。
  if (state.readOnly) return false;
  if (view.compositionStarted || event.isComposing) return absorbCompositionBackspace(event, view);
  const ranges = state.selection.ranges;
  if (ranges.some((range) => !range.empty)) {
    // 形状含 cell 矩形 / 整行吸附：按形状分派（tasks 6.1），未列出的原生输入一律消费、不改文档。
    if (selectionShape(state).kind !== "linear") return absorbShapeInput(event, view);
    if (event.inputType === "insertText") {
      const text = event.data;
      if (text === null || text === "") return false;
      event.preventDefault();
      const main = state.selection.main;
      replaceSelectedRanges(view, cellEscaped(state, main.from, main.to, text));
      return true;
    }
    if (!SELECTION_DELETE_INPUTS.has(event.inputType)) return false;
    event.preventDefault();
    deleteSelectedRanges(view);
    return true;
  }
  if (ranges.length !== 1) return false;
  const main = ranges[0];
  // M855：折叠光标落在 grid 表格 cell slot 内——WebKit 的原生 target range 以可见 DOM
  // 相邻文本为单位，会把 slot 首尾对齐空白当块级 padding、跨过零宽 replace 覆盖的隐藏
  // 源码。命中时按 state 位置显式事务；非空选区分支已在上方早退，两段命中面互斥。
  if (event.inputType === "insertText" || TABLE_CELL_DELETE_INPUTS.has(event.inputType)) {
    const clamp = cellClamp(state, main.head);
    if (clamp !== null && clamp.inside) {
      if (event.inputType === "insertText") {
        const raw = event.data;
        if (raw === null || raw === "") return false;
        event.preventDefault();
        // cell 里键入的 `|` 写成 `\|`（tasks 6.2，裁决点 8）；「已转义」按结果源码判（光标前的连续反斜杠为奇数个时不再加）。
        const text = escapeCellValue(raw, state.doc.sliceString(clamp.from, main.head));
        const head = main.head + text.length;
        view.dispatch({
          changes: { from: main.head, insert: text },
          selection: { anchor: head },
          scrollIntoView: true,
          userEvent: "input.type",
        });
        return true;
      }
      event.preventDefault();
      if (event.inputType === "deleteContentBackward") deleteCharBackward(view);
      else deleteCharForward(view);
      return true;
    }
  }
  const line = state.doc.lineAt(main.head);
  if (LINE_MERGE_FORWARD_INPUTS.has(event.inputType)) {
    if (main.head !== line.to || main.head >= state.doc.length) return false;
    event.preventDefault();
    if (event.inputType === "deleteWordForward") deleteWordForward(view);
    else deleteRange(view, main.head, main.head + 1, "delete.char.forward");
    return true;
  }
  if (LINE_MERGE_BACKWARD_INPUTS.has(event.inputType) && main.head === line.from && main.head > 0) {
    event.preventDefault();
    if (event.inputType === "deleteWordBackward") deleteWordBackward(view);
    else deleteRange(view, main.head - 1, main.head, "delete.char.backward");
    return true;
  }
  // M860：行内（不跨行）折叠光标的无修饰 Backspace——md 与 code 两个编辑面同一份字素步长。
  return absorbGraphemeBackspace(event, view);
}

const COMPOSITION_SELECTION_CLASS = "cm-ime-composition";

function scheduleCompositionSelection(view: EditorView): void {
  view.requestMeasure({
    read: () => view.compositionStarted,
    write: (composing) => view.dom.classList.toggle(COMPOSITION_SELECTION_CLASS, composing),
  });
}

/** 组合范围只交给原生 marked text 呈现；CM 内部选区继续跟踪组合，不为视觉目的改 state。 */
const compositionSelectionPresentation = [
  ViewPlugin.fromClass(class {
    constructor(view: EditorView) { scheduleCompositionSelection(view); }
    update(update: ViewUpdate) { scheduleCompositionSelection(update.view); }
  }),
  EditorView.domEventObservers({
    compositionstart: (_event, view) => scheduleCompositionSelection(view),
    compositionupdate: (_event, view) => scheduleCompositionSelection(view),
    compositionend: (_event, view) => scheduleCompositionSelection(view),
    blur: (_event, view) => scheduleCompositionSelection(view),
  }),
];

/** 只装进 md 模式：code 模式没有 replace 装饰，原生删除 / 键入无回读风险。 */
const nativeEditGate = EditorView.domEventHandlers({
  compositionstart: (_event, view) => {
    const main = view.state.selection.main;
    compositionStarts.set(view, Math.min(main.anchor, main.head));
    return false;
  },
  compositionend: (_event, view) => {
    compositionStarts.delete(view);
    return false;
  },
  beforeinput: (event, view) => absorbNativeEdit(event as InputEvent, view),
});

/** 原生 historyUndo / historyRedo 的 beforeinput 拦截（change fix-ime-undo-grouping-dec11 tasks 1.4）：
 *  CM history() 自带一个 beforeinput 手柄把这两个 inputType 直接改走 CM 的 undo / redo，绕过命令层的空步跳过。
 *  用更高优先级的 beforeinput 手柄把它们也导向 skipEmptyUndo / skipEmptyRedo——菜单已是自定义项接 editor.undo/redo，
 *  但浏览器原生 / 系统路径仍可能产生这两个 inputType。只消费这两个 inputType，其余原样放行。 */
const historyUndoRedoGate = Prec.highest(EditorView.domEventHandlers({
  beforeinput: (event, view) => {
    const inputType = (event as InputEvent).inputType;
    if (inputType === "historyUndo") {
      event.preventDefault();
      skipEmptyUndo(view);
      return true;
    }
    if (inputType === "historyRedo") {
      event.preventDefault();
      skipEmptyRedo(view);
      return true;
    }
    return false;
  },
}));

/** 剪贴板里是否有图片文件项。 */
function clipboardHasImage(data: DataTransfer): boolean {
  for (const item of Array.from(data.items ?? [])) if (item.kind === "file" && item.type.startsWith("image/")) return true;
  return false;
}

/** HTML 剪贴板里的第一张表格 → 格子块（每格取纯文本；行内标记不保留）。没有表格时 null。 */
function htmlTableBlock(html: string): string[][] | null {
  if (!html.includes("<table") || typeof DOMParser === "undefined") return null;
  const table = new DOMParser().parseFromString(html, "text/html").querySelector("table");
  if (!table) return null;
  const rows = [...table.querySelectorAll("tr")].map((tr) => [...tr.querySelectorAll("th, td")].map((cell) => (cell.textContent ?? "").trim()));
  const nonEmpty = rows.filter((r) => r.length > 0);
  return nonEmpty.length > 0 ? nonEmpty : null;
}

/** 剪贴板 → 格子块（editor-live-preview「cell 矩形选区上的编辑」的粘贴解析）：带 HTML 表格取表格，否则 text/plain 按 TSV /
 *  一个格的值。没有可插入文本时 null（严格空操作）。 */
function clipboardBlock(data: DataTransfer): string[][] | null {
  const html = htmlTableBlock(data.getData("text/html"));
  if (html !== null) return html;
  const plain = data.getData("text/plain") || data.getData("text/uri-list");
  return plain === "" ? null : parseCellBlock(plain);
}

/** 正在从本编辑器拖出的线性源码区间（同编辑器内拖进 cell 时按移动处置）。 */
const dragSources = new WeakMap<EditorView, { from: number; to: number }>();
/** 组合会话期间推迟的 URL 标题升级（§14.2 (d)）：会话里只有组合回读与改名（addToHistory:false）能改文档，
 *  立即落地的标题升级会被会话 field 当「外来改文档」放弃会话；结算后 flush。 */
interface DeferredUrlTitle { id: number; title: string | null; }
const deferredUrlTitles = new WeakMap<EditorView, DeferredUrlTitle[]>();
/** IME 收拢会话的结算（纯逻辑在 src/ime-collapse-session.ts 的 settleImeCollapse；这里包一层并冲刷 URL 取标题）。 */
function settleImeCollapse(view: EditorView): void {
  // state 用 getter：纯函数每次 dispatch 后读到的都是当前 state，而不是结算开始时的快照。
  const result = settleImeCollapsePure({ get state() { return view.state; }, dispatch: (tr) => view.dispatch(tr) });
  if (result !== "none") flushDeferredUrlTitles(view);
}

/** 排一次 IME 收拢会话结算：等 pending 回读清空后只跑一次判定；DOM 断开 / 结算超时的放弃分支同样回调结算（DS14-R2-P2-3）。 */
function scheduleImeCollapseSettle(view: EditorView): void {
  if (imeCollapseSession(view.state) === null) return;
  scheduleCompositionSettle(view, "rect-ime", () => settleImeCollapse(view), 0, () => {
    if (view.dom.isConnected) settleImeCollapse(view);
    else {
      // P3-4：DOM 已断开时只关会话、不派发撤销（可能已销毁的 view 不能派发）。
      logImeCollapseDiagnostic("结算时 DOM 已断开，放弃会话"); // i18n-exempt: log
      try { view.dispatch({ effects: closeImeCollapseSession.of(null) }); } catch { /* 已销毁 */ }
    }
  });
}

/** 结算后冲刷推迟的标题升级：现取挂起项重算（不缓存 change）；区间已不兼容变化则安全丢弃（保留 URL）。 */
function flushDeferredUrlTitles(view: EditorView): void {
  const list = deferredUrlTitles.get(view);
  if (list === undefined || list.length === 0) return;
  deferredUrlTitles.delete(view);
  // 按 id 在 pendingUrlTitles(view.state) 现取挂起项（位置随事务映射）；取不到（已切走/取消）就丢弃，绝不写进别的文档。
  for (const { id, title } of list) {
    const current = pendingUrlTitles(view.state).find((item) => item.id === id);
    if (current === undefined) continue;
    const change = urlTitleReplacement(view.state.doc, current, title);
    if (change === null) {
      view.dispatch({ effects: removePendingUrlTitle.of(id) });
      continue;
    }
    view.dispatch({
      changes: change,
      userEvent: "input.paste",
      annotations: [isolateHistory.of("full"), appRewrite.of(true)],
      effects: removePendingUrlTitle.of(id),
    });
  }
}

/** 非线形选区（cell 矩形 / 组合形状，含多行矩形）上开始 IME 组合：在输入法取得插入点之前收拢为「被覆盖 cell 全部清空、
 *  光标在左上格内容起点」（tasks 6.5，探针 1.1 的主路径；单行矩形真机验证过，trace t=14826）。收拢统一走
 *  `collapsePlanForState`（线性 / 空选区 / 只读返回 null，不 dispatch——保持单折叠光标的组合零 dispatch 合同，见
 *  selection-normalize.ts compositionFlag 同款边界）。CM compositionstart observer 派发的那条 "input" 删除由
 *  `imeCollapseFilter` 中和（§14.2 (e)），不再在 filter 里改写为收拢。收拢带 isolateHistory，随后的
 *  `input.type.compose` 事务按会话 joinToEvent 并进同一个撤销步。 */
function collapseShapeForComposition(view: EditorView): void {
  const state = view.state;
  if (state.readOnly || state.selection.main.empty) return;
  const plan = collapsePlanForState(state);
  if (plan === null) return;
  view.dispatch({
    changes: plan.changes,
    selection: plan.selection,
    effects: plan.effects,
    annotations: [rectEdit.of(true), isolateHistory.of("before")],
    userEvent: "input.type.compose.start",
  });
}

/** cell 矩形 / 组合形状与 cell 内的输入入口（ADR 0009；tasks 6.1b / 6.3 / 6.4 / 6.5）。Prec.highest：先于 CM 自己的
 *  paste / cut / dragstart / drop 处理器（它们直接 dispatch、不经过 beforeinput）与 pasteURLAsLink。只装 md 模式。 */
const tableInputHandlers = Prec.highest(EditorView.domEventHandlers({
  // keydown 229 挂点已删（design §14 R2-P1-1 / 真机 cancel FAIL 根因：Shift/Control/⌘⇧+数字 的 keydown 229 在无组合时误触收拢）。
  // 收拢统一在 compositionstart 时由 handler 完成（非线形选区），CM observer 的 "input" 删除由 imeCollapseFilter 中和。
  compositionstart: (_event, view) => {
    // S14C-P2-3：连续组合时先取消排下的结算、再同步结算上一会话，然后开始新会话（两个词各是一个撤销步）。
    cancelCompositionSettle(view, "rect-ime");
    if (imeCollapseSession(view.state) !== null) settleImeCollapse(view);
    collapseShapeForComposition(view);
    return false;
  },
  compositionend: (_event, view) => {
    // 收拢会话在组合结算完成后收尾（判提交 / 取消只看结算时的文档，见 settleImeCollapse）；结算等 CM 回读完最终文本，
    // 原生输入法删 marked text 的回读晚于 compositionend 到达时同样覆盖。
    scheduleImeCollapseSettle(view);
    // 任意组合（含普通段落）结算后冲刷推迟的 URL 标题（R2-P2-1）。
    scheduleCompositionSettle(view, "url-title", () => flushDeferredUrlTitles(view));
    return false;
  },
  blur: (_event, view) => {
    // 组合中失焦（§14.2 blur 结束条件）：WebKit 通常先提交 marked text 再 blur，但 compositionend 可能不到（DS14-P1-1），
    // 排一次结算——DOM 断开 / 结算超时的放弃分支同样回调结算。
    scheduleImeCollapseSettle(view);
    return false;
  },
  copy: (event, view) => {
    const state = view.state;
    const shape = selectionShape(state);
    if (state.selection.main.empty || shape.kind === "linear" || event.clipboardData === null) return false;
    const clip = shapeClipboard(state, shape);
    event.clipboardData.clearData();
    event.clipboardData.setData("text/plain", clip.text);
    if (clip.html !== null) event.clipboardData.setData("text/html", clip.html);
    event.preventDefault();
    return true;
  },
  cut: (event, view) => {
    const state = view.state;
    const shape = selectionShape(state);
    const main = state.selection.main;
    if (main.empty || event.clipboardData === null) return false;
    if (shape.kind === "linear") {
      // 一格之内的线性选区（无首尾竖线的行）：剪切的删除过同一结构后置校验与逐行补竖线（评审 r1 P3-2，6.1e 同一根因）。
      if (state.readOnly) return false;
      const checked = planInCellChange(state, { from: main.from, to: main.to, insert: "" });
      if (checked === undefined) return false;
      event.preventDefault();
      if (checked === null) {
        tableEditNotice?.(t("D1166"));
        return true;
      }
      event.clipboardData.clearData();
      event.clipboardData.setData("text/plain", state.doc.sliceString(main.from, main.to));
      view.dispatch({ changes: checked, selection: EditorSelection.cursor(checked.mapPos(main.from, 1)), scrollIntoView: true, userEvent: "delete.cut" });
      return true;
    }
    const clip = shapeClipboard(state, shape);
    event.clipboardData.clearData();
    event.clipboardData.setData("text/plain", clip.text);
    if (clip.html !== null) event.clipboardData.setData("text/html", clip.html);
    event.preventDefault();
    // 剪切 = 复制 + 清空（矩形）/ 删除（组合），一个撤销步；只读会话只复制。
    applyShapeEdit(view, { kind: "clear" }, "delete.cut");
    return true;
  },
  paste: (event, view) => {
    const state = view.state;
    const data = event.clipboardData;
    if (state.readOnly || data === null) return false;
    const main = state.selection.main;
    const shape = selectionShape(state);
    if (!main.empty && shape.kind !== "linear") {
      event.preventDefault();
      // 图片：矩形与跨表格边界形状上整次拒绝，不落盘（把同一个图片引用写进多个格不是可预期的结果）。
      if (clipboardHasImage(data)) {
        tableEditNotice?.(t("D1168"));
        return true;
      }
      const block = clipboardBlock(data);
      if (block !== null) applyShapeEdit(view, { kind: "block", block }, "input.paste");
      return true;
    }
    // cell 内（折叠光标或同一格内的线性选区）：多行压平、管道符转义、格子块从本格起整格覆盖（tasks 6.3）。
    const cell = cellOfChange(state, main.from, main.to);
    if (cell === null || clipboardHasImage(data)) return false;
    const block = clipboardBlock(data);
    if (block === null) return false;
    const plain = data.getData("text/plain");
    if (block.length === 1 && block[0].length === 1) {
      const text = escapeCellValue(block[0][0], state.doc.sliceString(cell.slot.from, main.from));
      // 无首尾竖线的行：粘贴（含纯空白替换掉首格全部内容）过同一结构后置校验与逐行补竖线（评审 r1 P3-2）。
      const checked = planInCellChange(state, { from: main.from, to: main.to, insert: text });
      if (checked === null) {
        event.preventDefault();
        tableEditNotice?.(t("D1166"));
        return true;
      }
      if (checked !== undefined) {
        event.preventDefault();
        view.dispatch({ changes: checked, selection: EditorSelection.cursor(checked.mapPos(main.from, 1) + text.length), scrollIntoView: true, userEvent: "input.paste" });
        return true;
      }
      // 单行、无管道符的纯文本交回既有路径（默认粘贴 / URL 取标题），结果与本条口径相同。
      if (!/[\r\n|]/.test(plain)) return false;
      event.preventDefault();
      view.dispatch({ changes: { from: main.from, to: main.to, insert: text }, selection: EditorSelection.cursor(main.from + text.length), scrollIntoView: true, userEvent: "input.paste" });
      return true;
    }
    event.preventDefault();
    const plan = planCellBlockPaste(state, main.from, block);
    if (plan === null) return true;
    if (!plan.ok) {
      noticeRejected(plan);
      return true;
    }
    view.dispatch({ changes: plan.changes, selection: plan.selection, annotations: rectEdit.of(true), scrollIntoView: true, userEvent: "input.paste" });
    recordSelectionAfterEdit(view);
    return true;
  },
  dragstart: (event, view) => {
    const state = view.state;
    const main = state.selection.main;
    if (!main.empty && selectionShape(state).kind !== "linear") {
      // 不能拖走一块格子（tasks 6.1b）：CM 的 dragstart 会把跨管道符的源码切片写进 dataTransfer，随后 move.drop 删掉它。
      event.preventDefault();
      tableEditNotice?.(t("D1167"));
      return true;
    }
    if (main.empty) dragSources.delete(view);
    else dragSources.set(view, { from: main.from, to: main.to });
    return false;
  },
  dragend: (_event, view) => {
    dragSources.delete(view);
    return false;
  },
  drop: (event, view) => {
    const state = view.state;
    const source = dragSources.get(view);
    dragSources.delete(view);
    if (state.readOnly || event.dataTransfer === null) return false;
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos === null) return false;
    const main = state.selection.main;
    const shape = selectionShape(state);
    // 拖进被选中的格子（矩形 / 吸附行覆盖的 cell）：不改文档（DOM 入口拒绝未列出的原生输入，tasks 6.1b）。
    // 只有落点在这些格里才拒绝；矩形之外的格按下面的 cell 内粘贴口径，表外按 CM 的既有拖放（评审 r1 P3-3）。
    if (!main.empty && shape.kind !== "linear" && shapeCoveredCells(shape).some((c) => pos >= c.slot.from && pos <= c.slot.to)) {
      event.preventDefault();
      tableEditNotice?.(t("D1167"));
      return true;
    }
    const raw = event.dataTransfer.getData("text/plain");
    const internal = source !== undefined && !(pos >= source.from && pos <= source.to) ? source : null;
    // 同编辑器内从无首尾竖线行的一格里拖走一段：源区间的删除过同一结构后置校验（评审 r1 P3-2，6.1e 同一根因）。
    const sourceDelete = internal ? planInCellChange(state, { from: internal.from, to: internal.to, insert: "" }) : undefined;
    const cell = cellOfChange(state, pos, pos);
    if (cell === null && sourceDelete === undefined) return false;
    if (raw === "") return false;
    event.preventDefault();
    if (sourceDelete === null) {
      tableEditNotice?.(t("D1166"));
      return true;
    }
    // 落点在 grid cell 内：按 cell 内粘贴口径（压平换行、转义管道符，tasks 6.1b）；落在表外时原文插入。同编辑器内拖来的按移动处置。
    const text = cell !== null ? escapeCellValue(parseCellBlock(raw).map((r) => r.join(" ")).join(" "), state.doc.sliceString(cell.slot.from, pos)) : raw;
    const removal = sourceDelete ?? ChangeSet.of(internal ? [{ from: internal.from, to: internal.to }] : [], state.doc.length);
    const at = removal.mapPos(pos, -1);
    const changes = removal.compose(ChangeSet.of([{ from: at, insert: text }], removal.newLength));
    view.dispatch({
      changes,
      selection: EditorSelection.cursor(at + text.length),
      scrollIntoView: true,
      userEvent: internal ? "move.drop" : "input.drop",
      // 落进矩形之外的格是一次 cell 内粘贴：带 rectEdit，事务层兜底据此放行（写入只进这一格的内容区间）。
      annotations: rectEdit.of(true),
    });
    return true;
  },
}));
/** code 模式的唯一接管面（M860）：没有 replace 装饰，不需要 M836 / M854 的回读与选区
 *  闸门；物理 Backspace 的字素粒度仍与 md 同判（无修饰 `deleteContentBackward` + 折叠
 *  caret，其余交回原生）。 */
const codeGraphemeBackspaceGate = EditorView.domEventHandlers({
  beforeinput: (event, view) => absorbGraphemeBackspace(event as InputEvent, view),
});

/** kill 一段：并入 kill 槽后删除。相接判定用「上次 kill 结束后的光标位置 = 本次 kill
 *  的相接端」——连续同向 kill（含 C-k C-k 先杀行内容再杀换行、⌥⌫ ⌥⌫ 连续杀词）因此合并
 *  成一条，与 Emacs 一致。**不变量**：deleteRange 把光标落在 `from`，故槽里记的 `anchor`
 *  恒为 `from`（后向 kill 亦然）——后向的相接端是本次的 `to`，即上一次 kill 后的光标位置。
 *  已知近似：kill 之后若在**同一位置**做别的编辑再 kill，会误判为连续 kill（kill ring
 *  是后续版本的事，此处不为此引入全局命令序号）。
 *
 *  M447：槽本体（`src/quote-card.ts` 的模块级单例）已提为**跨面共用**——编辑器与 composer
 *  的 `⌃K` / `⌃Y` / `⌥⌫` / `⌥D` 共用同一槽与同一份相接判定（`mergeKillText`）。 */
function killRange(view: EditorView, from: number, to: number, forward: boolean): void {
  if (from >= to) return;
  const text = view.state.doc.sliceString(from, to);
  const merged = mergeKillText(currentKillSlot(), text, forward, String(forward ? from : to));
  setKillSlot({ text: merged, forward, anchor: String(from) });
  deleteRange(view, from, to, "delete.kill");
}

/** Emacs C-k：kill 到行尾；已在行尾则连带换行（合并两行）。表格 cell 内只到 cell 尾，
 *  绝不跨过隐藏管道符；落点在管道符区（cell 间隙 / 行首尾）时不动文档。 */
function killLine(view: EditorView): void {
  const state = view.state;
  if (state.readOnly) return;
  const main = state.selection.main;
  if (!main.empty) {
    if (applyShapeEdit(view, { kind: "clear" }, "delete.kill", { forward: true })) return;
    killRange(view, main.from, main.to, true);
    return;
  }
  const clamp = cellClamp(state, main.head);
  if (clamp) {
    killRange(view, Math.max(main.head, clamp.from), clamp.to, true);
    return;
  }
  const line = state.doc.lineAt(main.head);
  if (main.head < line.to) {
    killRange(view, main.head, line.to, true);
    return;
  }
  if (line.number < state.doc.lines) killRange(view, line.to, line.to + 1, true);
}

/** Emacs C-y：把 kill 槽插入光标处（替换选区），光标落在插入内容之后。 */
function yank(view: EditorView): void {
  const state = view.state;
  if (state.readOnly) return;
  const text = currentKillSlot()?.text ?? "";
  if (text === "") return;
  // 矩形 / 组合上按粘贴口径（槽内容按 TSV 解析，TSV 槽还原成格子块；keymap-commands「kill 与 yank」）。
  if (applyShapeEdit(view, { kind: "block", block: parseCellBlock(text) }, "input.yank")) return;
  const main = state.selection.main;
  const head = main.from + text.length;
  // assoc 只能在**插入前**的文档里测量：插入把文档延伸出去时（在文档末尾 yank，槽内容比
  // 光标之后的剩余文档还长），head 已越出当前文档长度——coordsAtPos 内部的 doc.lineAt
  // 会抛 RangeError，命令无声失败（自证阶段实测：⌥⌫ ⌥⌫ → ⌃Y 在短文档里完全不生效）。
  // 越界时退化为按插入起点取可见侧 assoc——起点必在当前文档内。
  const assoc = head <= state.doc.length ? caretAssoc(view, head, 1) : caretAssoc(view, main.from, 1);
  const target = EditorSelection.cursor(head, assoc);
  view.dispatch({
    changes: { from: main.from, to: main.to, insert: text },
    selection: target,
    effects: EditorView.scrollIntoView(target, { y: "nearest" }),
    userEvent: "input.yank",
  });
}

/** Emacs C-t：转置光标两侧字符并把光标移到两者之后；已在行尾 / cell 尾时转置前两个。
 *  有选区时不插手（v0 无 mark mode）；落点在隐藏管道符区时不动文档。 */
function transposeChars(view: EditorView): void {
  const state = view.state;
  if (state.readOnly) return;
  const main = state.selection.main;
  if (!main.empty) return;
  const limits = editLimits(state, main.head);
  if (limits.clamp && !limits.clamp.inside) return;
  const line = state.doc.lineAt(main.head);
  const from = Math.max(line.from, limits.from);
  const to = Math.min(line.to, limits.to);
  const pos = Math.min(Math.max(main.head, from), to);
  const left = prevCluster(state, pos, from);
  const next = nextCluster(state, pos, to);
  if (left < pos && next > pos) {
    const a = state.doc.sliceString(left, pos);
    const b = state.doc.sliceString(pos, next);
    const target = EditorSelection.cursor(next, caretAssoc(view, next, -1));
    view.dispatch({
      changes: { from: left, to: next, insert: b + a },
      selection: target,
      effects: EditorView.scrollIntoView(target, { y: "nearest" }),
      userEvent: "move.transpose",
    });
    return;
  }
  const prev = prevCluster(state, left, from);
  if (prev >= left) return;
  const a = state.doc.sliceString(prev, left);
  const b = state.doc.sliceString(left, pos);
  view.dispatch({ changes: { from: prev, to: pos, insert: b + a }, userEvent: "move.transpose" });
}

/** Emacs C-v / M-v：视口翻屏。只滚视口、不移动光标（阅读推进用）；光标若被滚出视口，
 *  后续移动命令自身的 scrollIntoView 会把它揭示回来。 */
function scrollPage(view: EditorView, forward: boolean): void {
  const scroller = view.scrollDOM;
  const step = Math.max(scroller.clientHeight - 2 * view.defaultLineHeight, 24);
  scroller.scrollTop += forward ? step : -step;
}

/** Emacs C-l：把光标行滚到视口居中（v0 只做居中，不做 Emacs 的居中/页首/页尾三段循环）。 */
function recenter(view: EditorView): void {
  const main = view.state.selection.main;
  const target = EditorSelection.cursor(main.head, caretAssoc(view, main.head, main.assoc || 1));
  view.dispatch({ effects: EditorView.scrollIntoView(target, { y: "center" }) });
}

/** Emacs C-g keyboard-quit：撤下进行中的选择（折叠为光标，保持点不动）。多段 chord 的
 *  pending 由分发器自身在无关按键上清空，无需命令介入。 */
function keyboardQuit(view: EditorView): void {
  const main = view.state.selection.main;
  if (main.empty) return;
  const head = main.head;
  view.dispatch({
    selection: EditorSelection.cursor(head, caretAssoc(view, head, main.assoc || 1)),
    userEvent: "select",
  });
}

/** 扩选落点：保持 anchor，只把 head 移到目标位置（goalColumn 一并保留，列位不漂）。
 *  揭示：形状含 cell 矩形 / 整行吸附时取 head 格的内容区间（selection-paint 的 shapeRevealEffect，仍是公开的
 *  EditorView.scrollIntoView 路径），不取 head 位置——端点在隐藏管道符两侧时坐标退化（ADR 0009，tasks 3.4）。 */
function extendSelection(view: EditorView, head: number, preferred: -1 | 1, goalColumn: number | undefined): void {
  const anchor = view.state.selection.main.anchor;
  const target = EditorSelection.cursor(head, caretAssoc(view, head, preferred), undefined, goalColumn);
  const selection = EditorSelection.create([EditorSelection.range(anchor, head, target.goalColumn)]);
  const cellReveal = shapeRevealEffect(view.state.update({ selection }).state);
  view.dispatch({
    selection,
    effects: cellReveal ?? EditorView.scrollIntoView(target, { y: "nearest" }),
    userEvent: "select",
  });
}

/** grid 表格里的水平扩选（⌃⇧F/B、⌥⇧F/B、⇧→/⇧←；keymap-commands「grid 表格里的水平扩选」）：越过 cell 内容
 *  边缘一步到相邻 cell、矩形态每步一格（判定在 src/table-extend.ts）；cell 内部仍走既有逐字素 / 按词落点。 */
function extendInTableAware(view: EditorView, forward: boolean, unit: "char" | "word"): void {
  let step = tableHorizontalStep(view.state, forward);
  if (step.kind === "snap") {
    // 先把折叠光标归到内容近端（只改选区），再按既有步长推进；两条都是 select 事务，history 按选区事件合并。
    view.dispatch({ selection: EditorSelection.cursor(step.anchor, forward ? 1 : -1), userEvent: "select" });
    step = tableHorizontalStep(view.state, forward);
  }
  if (step.kind === "stay" || step.kind === "snap") return;
  if (step.kind === "move") {
    extendSelection(view, step.head, forward ? 1 : -1, undefined);
    return;
  }
  if (unit === "char") extendHorizontally(view, forward);
  else extendByWord(view, forward);
}

/** ⌃⇧E / ⌃⇧A：形状含 cell 时到所在行的末格 / 首格，其余沿用既有行首 / 行尾落点。 */
function extendToLineBoundaryTableAware(view: EditorView, forward: boolean): void {
  const step = tableLineBoundaryStep(view.state, forward);
  if (step.kind === "stay") return;
  if (step.kind === "move") {
    extendSelection(view, step.head, forward ? 1 : -1, undefined);
    return;
  }
  extendToLineBoundary(view, forward);
}

/** 形状含 cell 时普通移动键先折叠到 head 格（keymap-commands「编辑器光标命令的硬化底座」，tasks 4.4）：
 *  返回 true = 已折叠且本键到此为止（→ / ⌃F、← / ⌃B）；other 折叠到内容起点后返回 false，由调用方按
 *  既有语义从那里移动。线性 / 折叠光标不处理。 */
function collapseCellShapeForMove(view: EditorView, kind: "forward" | "backward" | "other"): boolean {
  let target = tableCollapseTarget(view.state, kind);
  if (target === null) return false;
  if (kind === "forward") {
    // 内容右缘不可停靠（caret 画不出，M168 同族）时按「可停靠」判据向内容起点回退，下界是本格内容起点——不跨回别的格。
    const floor = tableCollapseTarget(view.state, "backward") ?? target;
    while (target > floor && !dockable(view, target)) target = prevCluster(view.state, target, floor);
  }
  const cursor = EditorSelection.cursor(target, caretAssoc(view, target, kind === "forward" ? -1 : 1));
  view.dispatch({ selection: cursor, effects: EditorView.scrollIntoView(cursor, { y: "nearest" }), userEvent: "select" });
  return kind !== "other";
}

/** ⌃⇧F / ⌃⇧B：逐字符扩选（落点口径同 ⌃F / ⌃B，含数学公式原子跨入钳制）。 */
function extendHorizontally(view: EditorView, forward: boolean): void {
  const main = view.state.selection.main;
  const from = EditorSelection.cursor(main.head, main.assoc || (forward ? 1 : -1));
  const head = horizontalTarget(view, from, forward);
  if (head !== main.head) extendSelection(view, head, forward ? 1 : -1, main.goalColumn);
}

/** ⌃⇧N / ⌃⇧P：逐**逻辑行**扩选（步长 = 源文档硬换行，软折行屏行不是停靠点；普通 ⌃N / ⌃P
 *  仍逐视觉行，MUST NOT 随本命令改判）。普通行落到逻辑行边界（src/logical-line.ts）；
 *  表格行 / 一步进入 grid 表格时整步委托 `verticalTarget`（与 ⌃N 同一表格行路由与 cell 吸附）；
 *  跨块级 replace widget 复用 `clampAcrossBlockWidgets`，落点正好在块近端时也算跨入（块内 ±1）。 */
function extendVertically(view: EditorView, forward: boolean): void {
  const main = view.state.selection.main;
  const raw = logicalLineHead(view.state.doc, main.head, forward);
  if (raw !== main.head && touchesGridTable(view.state, main.head, raw)) {
    const start = EditorSelection.cursor(main.head, main.assoc || (forward ? 1 : -1), undefined, main.goalColumn);
    const target = verticalTarget(view, start, forward);
    if (target.head !== main.head) {
      extendSelection(view, target.head, (target.assoc || 1) as -1 | 1, target.goalColumn ?? main.goalColumn);
    }
    return;
  }
  const head = clampAcrossBlockWidgets(view.state, main.head, raw, forward, true);
  if (head !== main.head) extendSelection(view, head, forward ? 1 : -1, main.goalColumn);
}

/** ⌃⇧A / ⌃⇧E：扩选到行首 / 行尾（落点口径同 ⌃A / ⌃E）。 */
function extendToLineBoundary(view: EditorView, forward: boolean): void {
  const main = view.state.selection.main;
  const from = EditorSelection.cursor(main.head, main.assoc || 1);
  const { head, assoc } = lineBoundaryTarget(view, from, forward);
  if (head !== main.head) extendSelection(view, head, assoc, main.goalColumn);
}

/** ⌥⇧F / ⌥⇧B：按词扩选（词法口径与 ⌥D / ⌥⌫ 同一份扫描器；cell 内不跨过隐藏管道符）。 */
function extendByWord(view: EditorView, forward: boolean): void {
  const state = view.state;
  const main = state.selection.main;
  const limits = editLimits(state, main.head);
  const head = forward
    ? forwardWordEnd(state, Math.max(main.head, limits.from), limits.to)
    : backwardWordStart(state, Math.min(main.head, limits.to), limits.from);
  if (head !== main.head) extendSelection(view, head, forward ? 1 : -1, main.goalColumn);
}

/** 列表行缩进 / 凸排（M239；change rework-list-tab-line-model-nov27 起为行模型）的 runner：
 *  只读模式提前返回，判定与 changes 由纯函数 `listIndentChange`（src/list-indent.ts）给出，
 *  这里只做一次 dispatch，选区交由 CM 的 change mapping 平移（命令不显式重设选区）。
 *  行集、逐行步长与六个裁决点的口径见 `openspec/changes/rework-list-tab-line-model-nov27`
 *  的 design §2/§3。 */
function applyListIndent(view: EditorView, dir: ListIndentDirection): void {
  if (view.state.readOnly) return;
  const edit = listIndentChange(view.state, dir);
  if (edit === null) return;
  view.dispatch({
    changes: edit.changes,
    userEvent: dir === "indent" ? "input.indent" : "input.outdent",
  });
}

export type EditorReadyPhase =
  | "source-ready"
  | "decoration-ready"
  | "frontmatter-ready"
  | "paint";

export interface EditorReadyEvent {
  phase: EditorReadyPhase;
  path: string | undefined;
  requestId?: number;
  frontmatter: "present" | "absent";
  time: number;
}

export type EditorReadyListener = (event: EditorReadyEvent) => void;

/** 会话的运行期模式：文档会话取 `EditorMode`（md / code），图片会话取新档 `"image"`。
 *  `"image"` **不落盘、不进配置**，只是运行期投影（modeline 分支与命令层排除的判据）；
 *  它 MUST NOT 进 `bindings/EditorMode`——那是 Rust 契约（ts-rs）的生成面，加一档要改后端
 *  且会触发 bindings 漂移门禁。 */
export type SessionMode = EditorMode | "image";

/** 会话模式 → **文本模式**投影（图片会话按 `code` 档）：只给「按模式装扩展 / 取文本读数」的
 *  既有代码用（`wrapExtensions` / `modeAndWrapEffects` / toc 的 context）。
 *  语义分支一律用会话档（`isDocSession`），MUST NOT 用本投影反推「这是不是图片会话」。 */
export function textModeOf(mode: SessionMode): EditorMode {
  return mode === "image" ? "code" : mode;
}

// 会话档与「是不是文本文档」的判据在 `src/session-kind.ts`（零重依赖的叶子模块，理由见那边
// 文件头：本文件的 import 链带参数属性，tests/unit 的 strip-only 装载会直接抛）。这里原样
// 转出，编辑器的消费者按「一处 import」的既有习惯继续从本模块取。
export { isDocSession } from "./session-kind";
export type { EditorSessionKind } from "./session-kind";

/**
 * 一个**文档会话**（M149 多标签）：一份 EditorState + 逐文档的记账。
 *
 * 架构口径：全应用只有一个 EditorView，切标签走 `view.setState(会话的 state)`——
 * 撤销史（history 是 StateField）、语法树、选区、搜索查询、模式配置都随 state 走，
 * 切回来**不重新解析、不丢撤销栈**。这与「重建 view」的区别是可观测的：重建会丢掉
 * 撤销史与语法树，`setState` 不会。
 *
 * 会话对象是**活的**：内核在激活期间每次 dispatch 后回写 `state`，切走时回写滚动位置；
 * 装配层据此渲染标签栏，不要再自己缓存一份。
 */
/** 改名后一条会话的路径迁移（`remapSessionPaths` 的返回值）：调用方据此迁移按路径键控的
 *  旁路状态（当前唯一消费者是保存链路的 `noteRenamed`）。 */
export interface SessionPathRemap {
  from: string;
  to: string;
}

export interface EditorSession {
  /** 会话 id（单调递增，供标签栏做 DOM key / 断言；顺序由 sessions() 的数组序决定）。 */
  readonly id: number;
  /** 会话档（M629）：文本文档 / 图片。判别字段，**全生命周期不变**——
   *  图片会话不会被改判成文档会话（反之亦然）。 */
  readonly kind: EditorSessionKind;
  /** 当前状态：激活期间每次 dispatch 后回写，非激活会话是上次切走时的那一份。
   *
   *  图片会话的 state 是本实例的**共享哨兵空状态**（见 imageSentinelState）：只读、无路径
   *  语义、恒零内容。MUST NOT 让图片会话持有上一份文档的 state——任何读 `view.state` 的命令
   *  （⌘S 尤其）都会落到一份真实文档上。 */
  state: EditorState;
  /** 文档的 vault 相对路径；空工作区（没有打开文件）为 undefined。 */
  path: string | undefined;
  /**
   * 该会话的**文档内容是否已装载**（M283，change vault-switch-restore-perf 的 3.1）。
   *
   * vault 会话恢复的第一步（建壳）产出的标签是「`path` / `mode` / `editable` 就位、内容为空、
   * `loaded === false`」的**壳**：它已是一个真实标签（顺序、路径标题、会话快照全按真标签工作），
   * 正文留到它**首次成为前台**时装载（`reloadSession` 是那条装载路径，它把本字段置真）。
   * 无路径的空工作区占位会话没有盘上内容可等，恒为 true。
   *
   * 两个读点：`activate()` 里的 `ensureMtime`（壳态跳过——那是每标签一次的 IPC，留到装载时）
   * 与装配层的按需装载触发（`src/main.ts` 的 `syncActiveDocument`）。
   *
   * **dirty 语义不看它**：壳的 `cleanDoc` 是空串、`dirty` 恒 false——未装载的内容没有可丢的修改，
   * 因此它既不拦「切换 vault / 退出」（`vaultSwitchBlock`）、也不进「保存全部脏标签」
   * （`saveAllDirty`），更不会被当成「无落盘基准」（`saveBaseline` 只对有本字段为真的会话有意义）。
   *
   * **图片会话同一条口径**（M629）：建图片会话时 `loaded === false`（失败恢复建出来的壳也是），
   * 它的「装载」是字节读取 + 查看面显示，由装配层在唯一同步点触发；读成 / 读失败都把本字段
   * 置真——失败不会反复重试，占位就是终态（用户再点一次这个标签是重试路径）。
   */
  loaded: boolean;
  /** dirty 判定基准：最近一次装载或保存时的全文。 */
  cleanDoc: string;
  /** 相对 cleanDoc 是否有改动。 */
  dirty: boolean;
  /**
   * 该会话的编辑器模式。**逐会话**存在这里而不是内核的一个单值：视图层扩展按它装配
   *（`modeExtensions`：md 装 live preview、code 装 gutter 与语言高亮），切标签 / 装载 /
   * 重命名都必须与 state 一起换，否则前台是 code 会话而模式变量还停在 md，重配会装错那一套
   *（install 期 setMode 也可能改模式，故不能只按路径反推）；折行命令按前台会话模式选轴
   *（`toggleLineWrap`）、保存链路按它取语言名，读的也都是这里那一份。
   *
   * 历史注记（M241，change editable-non-md-files）：本字段在 M130 期还兼作 `changeFilter`
   * 的拦截投影（当时判据是「非 md 全拦」）；该判据已换成按会话 `editable`，投影随之改为
   * `currentEditable`（见其注释），**changeFilter 不再读模式**——本字段的存在理由只剩上面
   * 那类装配与分支消费点。
   *
   * M629：图片会话取运行期新档 `"image"`（见 SessionMode）。语义分支一律走 `kind`
   * （`isDocSession`），本字段只服务「按模式装扩展 / 取读数」这一类投影。
   */
  mode: SessionMode;
  /**
   * 该会话是否可编辑（editable-non-md-files，裁决 D1「注册表全量文本类」）。取值 =
   * **有文件路径**且 `isEditablePath(path)`，且 **vault 外只读会话恒为假**
   *（change quick-open-file-oct23 的 D2）。无路径是**空工作区占位会话**（change
   * make-no-tab-empty-workspace-nov28）：MUST NOT 可编辑、MUST NOT 产生 dirty。判据只有
   * `attachments.ts` 的 `isEditablePath` 一处（REVIEW.md 「同一语义两处真源」条）。同 `mode` 一样是**逐会话**
   * 的：`modeExtensions` 按它装视图层 editability（`editable` / `readOnly` / `aria-readonly`），
   * dispatch 层的 `changeFilter` 按它的实例级投影放行，保存链路的 `saveBaseline` 也读它
   *（save-controller.ts）。装载与激活时必须与 state / mode 一起同步（见 syncProjection）。
   *
   * 三处按路径重算的地方（`makeSession` / `reloadSession` / `remapSessionPaths`）必须收敛到
   * **同一个表达式** `!external && path !== undefined && isEditablePath(path)`——漏一处，一次
   * 装载就能把只读翻回可编辑（change quick-open-file-oct23 的 design §5.2 点名的风险点）。
   */
  editable: boolean;
  /**
   * 该会话的前台是否是**结构性只读**的呈现态：无路径的空工作区占位会话（change
   * make-no-tab-empty-workspace-nov28）与首启 tips 在场的空白正文（change
   * add-first-run-onboarding-nov25）都属这一类。它与 `editable` 不是同一维：
   *  - `editable === false` 还可能是 vault 外只读会话 / 图片（非文本）会话——那些不是
   *    「结构性」只读，本标志对它们恒假；结构只读只是 `editable === false` 的一个子集。
   *  - 本标志只服务**呈现**：结构性只读前台不画 CM 插入光标（`modeExtensions` 在
   *    `.cm-editor` 上挂 `lumir-structural-readonly`，样式隐藏 `.cm-cursorLayer`）。
   *    正文不是焦点落点（空工作区经装配层的 `focusDocPaneEntry` 落到静态 region，宿主 inert）。
   *  - 创建点（`makeSession`）对无路径会话直接置真；值另由装配层在唯一同步点
   *    `renderAllTabStrips` 经 `setSessionEditable` 的第三参重算；打开文档后的恢复在同一
   *    条写入路径上，不存在第二处改判。
   */
  structuralReadOnly: boolean;
  /**
   * 是否是**vault 外只读会话**（change quick-open-file-oct23 的 D2 倾向侧）。
   *
   * **全生命周期不变**，只在创建点定死（`EditorHandle.createExternalSession`）。它是「这个
   * 会话来自 vault 之外」的唯一判据，派生的行为散在各消费点、但判据不看 `path` 是否以 `/`
   * 开头（那会在每个消费点长出第二个判据）：不保存、不登记磁盘 revision、不写崩溃备份、
   * 不参与 watch 与阅读位置、不进按 vault 持久化的标签列表、不提供链接解析基准。
   *
   * 结构性只读由 `editable === false` 承担（视图层 + `changeFilter` 两层拒收），本字段只
   * 回答「它是不是外部会话」。
   */
  readonly external: boolean;
  /** 离开该会话时的滚动位置：CM 快照负责纵向锚，x 记录当前模式真实的横向 scrollport。
   *  滚动不在 CM state 里，必须逐会话保存；图片会话没有位置可锚，恒为 undefined。 */
  scroll: { snapshot: ScrollSnapshot; x: number } | undefined;
  /** pin 序号（change add-pinned-tabs-dec19）：`undefined` = 未 pin；有值 = 已 pin，**值的大小就是
   *  本 pane 的 pin 顺序**（先 pin 的小）。它是 pin 状态与 pin 顺序的唯一真源，写入口只有
   *  `src/tab-order.ts`；会话对象跨 pane 迁移时随对象走，到达目标 pane 时由装配层重新追加到末尾。 */
  pinOrder?: number;
}

export interface EditorHandle {
  view: EditorView;
  /**
   * 编辑器侧命令实现（keys.ts 统一键位层的全部 editor.* 命令，由装配处注入分发器）。
   * 命令只读 view 的当前状态并自行 dispatch；命中即视为已消费，无事可做也不放行
   * 原生路径（例如 ⌘Z 在历史为空时同样吞掉默认行为，避免浏览器原生撤销插手文档）。
   */
  commands: Record<EditorCommandId, CommandRunner>;
  /**
   * 显式切换模式（配置加载 / 用户切换）：除热切换当前模式外，同时把该模式记为
   * 配置默认基线，createSession 对无文件上下文（path 缺失）文档的回落以此为锚。
   * Compartment 热切换，不重建 view。
   */
  setMode(mode: EditorMode): void;
  /** 前台会话的模式（图片会话是 `"image"`，见 SessionMode）。 */
  mode(): SessionMode;
  /**
   * 设置**应用运行期**的折行口径（M180，D1 裁决原话「应用级」）：配置加载（启动时喂初值）与
   * 两条 toggle 命令都走这一个入口，全部会话随即同步重配。只传要改的轴，未传的轴保持不变；
   * 值没变时直接返回，不做无谓的全量重配。不写文档、不进撤销栈、不碰 dirty、不落盘。
   */
  setWrap(next: Partial<WrapSettings>): void;
  /** 当前应用运行期的折行口径（只读快照：命令层据此翻转，断言据此读值）。 */
  wrapSettings(): WrapSettings;
  /**
   * 设置 `Enter` 自动缩进的开关（change enter-auto-indent）：装配层在 `config_get` 之后
   * 调用一次（与 `setWrap` / `applyTypography` 同一处）。启动装载一次的口径——不落盘、
   * 不回写 config.json，本 change 不提供运行期开关命令。不重配扩展、不重建 state：
   * 该标志在命令执行时读取（与 `currentEditable` 同一形态），切标签与新建会话自动取当前值。
   */
  setAutoIndent(next: boolean): void;
  /** 翻转正文行折行——翻的是**前台会话模式**对应的那一轴（md → `lineWrap`，code →
   *  `codeModeLineWrap`，M247）；应用运行期状态，该模式的全部会话同步生效。 */
  toggleLineWrap(): void;
  /** 翻转代码块折行——同左；非 md 文件没有围栏渲染，翻转对它无可观测效果。 */
  toggleCodeBlockWrap(): void;
  /**
   * 施加排版配置（change typography-and-zoom）：写 `--editor-*` token 并请求重测量（唯一写入
   * 路径，见实现处的注释）。装配层在 `config_get` 之后调用一次；启动之后只有三条步进命令改
   * 字号。返回值为配置值层面的 warning（非法字族），由装配层按既有口径记 console + 诊断日志。
   */
  applyTypography(settings: TypographySettings): readonly string[];
  /** 排版口径的运行期只读快照（含字号步进后的当前字号，与 `wrapSettings` 同形）：
   *  双 pane（M316）新建编辑器实例时据此对齐实例记账。 */
  typographySettings(): TypographySettings;
  /**
   * 把实例内的排版记账对齐到运行期快照（M316 双 pane）：`applyTypography` 表达不了
   * 「运行期字号 ≠ 配置基线」——它恒把 `baseFontSize` 写成入参字号（⌘0 回落锚），经它注入
   * 步进后的字号会让新 pane 的 ⌘0 错误地「回到」缩放值而不是配置档。`--editor-*` token 写在
   * documentElement 上、天然覆盖全部实例，因此这里只补实例记账（+ 一次重测量），不重写 token。
   */
  syncRuntimeTypography(settings: TypographySettings): void;
  /** 字号步进一档 / 回到配置字号（应用运行期口径，不落盘）。
   *  返回**步进后的缩放比**（`textScaleRatio(当前字号, 配置基线)`，1 = 基线）——M627 起装配层
   *  用它把同一套字号同步施加到 harness pane；到界 / 无变化时返回当前比值（仍是一次读数，
   *  MUST NOT 返回 undefined——那会让调用方把它当成「重置到基线」）。 */
  textScale(direction: TextScaleDirection): number;
  /**
   * 施加阅读栏宽（M228，change content-width-drag）：写 `--layout-doc-measure` token 并请求
   * 重测量（唯一写入路径，见实现处的注释）。装配层在 `config_get` 之后调用一次；启动之后
   * 由栏宽拖拽每帧调用（live，D4），松手后的持久化在装配层（写 `ui.content_width`）。
   */
  setContentWidth(width: number): void;
  /** 当前生效的阅读栏宽（运行期真源的只读快照：拖拽换算与断言据此读值）。 */
  contentWidth(): number;
  /**
   * 新建一个**空文档**会话（M149）：建立逐会话记账，但不装载内容、不激活。
   * 路径与内容由调用方随后的 reloadSession 补上（装载走事务派生，会话因此能继承
   * 搜索面板一类的 StateField 状态；新建 state 会把它们丢掉）。模式先取配置默认基线，
   * 装载时按路径裁决。
   */
  createSession(): EditorSession;
  /**
   * 建一个**壳会话**（M283，change vault-switch-restore-perf 的 3.1）：`path` / `mode` /
   * `editable` 就位、内容为空、`loaded === false`。vault 会话恢复的第一步用它——建壳是同步的、
   * 极便宜的（空文档 + 一次 `EditorState` 构造），所以标签栏与 `sessionSnapshot` 在装载完成的
   * 那一帧就拿到完整列表，而**每标签一次的 IPC**（`ensureMtime`）与正文装载留到它首次成为前台
   * （`reloadSession`）。
   *
   * 不激活、不装载内容——调用方按存储顺序建完壳后自己决定激活哪一个。
   */
  createShellSession(path: string): EditorSession;
  /**
   * 建一个**图片会话**（M629，change add-image-file-preview §1.2）：`kind === "image"`、
   * `mode === "image"`、`editable === false`、`dirty === false`、`cleanDoc === ""`、
   * `scroll === undefined`，`state` 取本实例的共享哨兵空状态（只读、零内容）。
   *
   * `loaded` 缺省 `false`：字节装载不在这里做——它由装配层在「成为前台」这一个时点触发
   * （与文档壳的按需装载同一挂点），打开与恢复因此共用同一条路径。不激活、不碰 view。
   *
   * **分类不在这里判**：调用方按 `openKind(path)` 分流（`"image"` 才调本方法），本层不持
   * 第二份扩展名 / 分类判据（REVIEW.md「同一语义两处真源」条）。
   */
  createImageSession(path: string, loaded?: boolean): EditorSession;
  /**
   * 建一个 **vault 外只读会话**（change quick-open-file-oct23 的 D2 倾向侧 / design §5.2）：
   * `external === true`、`editable === false`、`path` 是**绝对路径**、内容未装载
   * （`loaded === false`，随后的 `reloadSession` 填正文）。
   *
   * 与 `createShellSession` 的区别只有两处取值：`external` 与可编辑性——后者按路径判
   *（绝对路径同样能判出 md / code / text），而外部会话**恒只读**（`editable` 的三处重算
   * 因此都收敛到 `!external && isEditablePath(path)`）。
   *
   * 不读盘、不激活：字节读取走装配层的 `fs_read_external`（ADR 0002 §3：webview 不直接触
   * 文件系统），本层只建账。
   */
  createExternalSession(path: string): EditorSession;
  /**
   * 写会话的「内容已装载」标志（M629，只服务图片会话的查看面生命周期）。
   *
   * 图片会话的 `loaded` 语义与文本壳同一格，但装载动作在查看面（装配层）：字节读成、
   * 读失败、以及切走释放 src（D3）三条路径都由装配层经本入口落账。文本会话的 `loaded`
   * 只由 `createShellSession` / `reloadSession` 写，不走这里——两条装载语义因此各有一个
   * 写入者，没有跨语义的复用。
   */
  setSessionLoaded(session: EditorSession, loaded: boolean): void;
  /**
   * 注入「外部只读会话上的编辑尝试」通知口（change quick-open-file-oct23 的 D2 追加裁决 ③：
   * 尝试编辑**不生效并给一次性提示**）。装配层收到就弹一条瞬态提示。
   *
   * **触发判据在本层**：键入（无修饰键的可打印字符 / Enter / Backspace / Delete）、粘贴与
   * 拖入文本都算一次「编辑尝试」——结构性只读把它们全部拒收（视图层摘掉 contenteditable、
   * `changeFilter` 兜底），不给人话反馈时表现就是「打了没反应」。**去重也在这里**：按会话
   * 对象记（`WeakSet`），同一个外部标签只提示一次；关掉重开是另一个会话对象，因此会再提示
   * 一次（与「每会话一次」的口径一致）。会话不是外部只读会话时什么都不做——本口子只服务
   * 那一种会话，别处（普通只读文档、图片会话）行为一字不变。
   *
   * 未注入（`null` / 从未调用）时是空操作：探针仍然只听不报。
   */
  setExternalEditGuard(guard: ((session: EditorSession) => void) | null): void;
  /**
   * 用新内容改写一个既有会话（外部重载 / 放弃我的修改 / 恢复崩溃备份）。
   * 目标会话不在前台时只换它的 state，不碰 view。
   */
  reloadSession(session: EditorSession, doc: string, path: string | undefined, requestId?: number, deferReady?: boolean): void;
  /**
   * 外部改动的自动重载（change add-external-change-marks-jan01 design §1）：与 `reloadSession` 同一条装载，
   * 另在替换前把当时的文档留作比较基准（已有基准则不动；文档或基准超上限则不建并清掉既有基准）。
   * 返回重载后是否有标记——调用方据此决定改动条替代「已自动重载」提示，还是照旧提示。
   * 后台会话（非前台）在有标记时记一次「有未看的改动」（标签空心圈，design §6）。
   */
  reloadSessionExternally(session: EditorSession, doc: string, path: string, requestId?: number): boolean;
  /** 会话的改动处数（没有标记为 0）。 */
  changeMarkCount(session: EditorSession): number;
  /** 会话是否有「未看的改动」（后台被外部改动、还没成为过前台）。 */
  hasUnseenChanges(session: EditorSession): boolean;
  /** 前台会话的改动跳转 / 看过了（命令 `document.change-prev` / `-next` / `document.changes-seen`）；无标记时空动作。 */
  jumpToChange(direction: 1 | -1): boolean;
  markChangesSeen(): boolean;
  /** 清掉某会话的基准（外部删除）。 */
  clearChangeMarks(session: EditorSession): void;
  /** 注入「有改动标记时尝试编辑」通知口（每段有标记期间一次）。 */
  setChangeMarkEditGuard(guard: ((session: EditorSession) => void) | null): void;
  /** 标记状态变化的订阅（改动处数 / 未看标志变了）：装配层据此重绘 modeline 与标签条。 */
  onChangeMarks(listener: (session: EditorSession) => void): () => void;
  /**
   * 对一个会话应用一组**文本改写点**（change add-semantic-image-naming，design §5.3）：异步改名
   * 完成时，dirty 文档的内存文本里可能还有指向旧名的引用（刚粘贴、尚未保存的引用只存在于内存）。
   * 按编辑事务应用 ⇒ 保留撤销栈与未保存内容；选区由 CM 映射。后台会话同样支持（只换代它的
   * state，与 reloadSession 的既有分岔同形）。
   *
   * 空变更 / 会话不属于本实例时是空操作（返回 false）。调用方（装配层）负责判定哪些会话走
   * 内存改写（dirty）与哪些走磁盘重载（clean），本层不重复那一套判据。
   */
  applySessionChanges(
    session: EditorSession,
    changes: readonly { from: number; to: number; insert: string }[],
  ): boolean;
  /**
   * 保存 / 退出前尽力冲刷一次组合会话期间推迟的 URL 标题升级（design.md §14.2 (d)）：
   * 会话已结束时同步 flush；会话仍活跃则不动（结算后 flush 兜底，保存时标题未升级只算一次外观缺口）。
   */
  flushDeferredUrlTitle(): void;
  /**
   * 运行期置某会话的可编辑性（空工作区 / 首启 tips 的结构性只读）。
   *
   * **为什么需要它**：会话的可编辑性在创建点（`makeSession`）与路径变更点
   * （`reloadSession` / `remapSessionPaths`）按路径算一次；无路径的空工作区占位会话创建即
   * 只读，但有路径的会话在前台切换 / 首启 tips 撤下时需要运行期入口重算。装配层因此在
   * `renderAllTabStrips` 这一个同步点显式写入，打开文件后按路径裁决复原。
   *
   * **这是结构性只读，不是「按键被吞」**：`editable(false)` 走的是与 image/binary 只读会话
   * 同一条路（`modeExtensions` 的 view 层拒收 + `changeFilter` 兜底），MUST NOT 用 DOM 层
   * 拦截按键来冒充（那种「contenteditable 在场但按键被吞」的假可编辑编辑器见 `modeExtensions`
   * 与 `baseExtensions` 的两处反例注释）。
   *
   * 值没变时是空操作（装配层在每个同步点重算一次，幂等）；会话不在本实例时忽略（防御性——
   * 调用方按会话对象传，只有本实例的会话有意义）。前台会话立刻经 dispatch 生效（投影与
   * `aria-readonly` 同步），后台会话只换代它的 state（与 `reconfigureWrap` 等既有分流同形）。
   *
   * 第三参 `structuralReadOnly`（change fix-no-tab-empty-state-nov27）是该只读状态的**呈现
   * 维度**：为真时前台不画 CM 插入光标（见 `EditorSession.structuralReadOnly` 的注释）。
   * 它与 `editable` 一起比较、一起重配——只翻一个会让「可编辑但无光标」或「只读却有光标」
   * 的假态残留。
   *
   * 条款居所（living spec）：`openspec/specs/pane-layout/spec.md` 的「无标签文档 pane 的空
   * 工作区」——本条是实现只读的那个运行期入口。
   */
  setSessionEditable(session: EditorSession, editable: boolean, structuralReadOnly?: boolean): void;
  /** 设置本实例所属文档 pane 是否有**带路径标签**（change fix-no-tab-empty-state-nov27）：
   *  行号 gutter 的在场判据之一（`src/line-numbers.ts` 的 `gutterVisible`，唯一判据）。装配层
   *  在 `renderAllTabStrips` 把既有 `hasTabs` 逐 pane 喂进来；无标签的空工作区（单 pane 与
   *  分栏同一条规则）不显示行号，⌥G 的临时 gutter 同样受此约束。打开 / 新建带路径文件后
   *  hasTabs 转真，
   *  同一同步点按配置恢复。值没变时是空操作；新建会话直接读当前实例值。 */
  setPaneHasTabs(hasTabs: boolean): void;
  /**
   * 改名后就地 remap 打开中的会话路径（M244 裁决点 5，菜单发起的重命名专用）：
   * `from` 单个会话替换、`from/` 子树全部前缀替换。**只改路径**——内容、选区、滚动
   * 位置、dirty 与磁盘 revision 基准全部原样保留（改名不改字节，CAS 依旧有效）。
   * 扩展名变化会改 mode / editable，这里一并按新路径重裁。
   * 返回**被 remap 的路径对**（`from` → `to`，按会话创建顺序；空数组 = 没有打开中的文档
   * 命中）：调用方据此把**同样按路径键控**的旁路状态迁到新键上——当前唯一消费者是保存链路
   * 的 `noteRenamed`（磁盘 revision 基准 + 崩溃备份；见 save-controller 的注释）。
   * 目录改名时这里逐会话给出前缀替换后的新路径，调用方逐条喂进去即可。
   */
  remapSessionPaths(from: string, to: string): readonly SessionPathRemap[];
  /**
   * 激活会话：把 view 的 state 换成它那一份，并恢复该会话的滚动位置。
   * 同步调用、无异步等待——切换只换 state，不重新解析文档。
   */
  activateSession(session: EditorSession): void;
  /** 当前激活的会话。 */
  activeSession(): EditorSession;
  /** 全部会话，按创建顺序（= 标签栏的从左到右顺序）。 */
  sessions(): readonly EditorSession[];
  /** 按路径查会话；未打开返回 undefined。 */
  sessionForPath(path: string): EditorSession | undefined;
  /** 关闭会话：从列表中摘除（脏内容由调用方先行确认）。 */
  closeSession(session: EditorSession): void;
  /**
   * 接管一份**来自别的编辑器实例**的会话（M316 双 pane 的 pane 收拢迁移，也是 tasks 4.1
   * 标签移动的原语）：对象本体（path / dirty / cleanDoc / loaded / 滚动快照）与**整个
   * `state`**（撤销史 / 语法树 / 选区 / 搜索查询）原样迁入、追加进本实例会话表，不激活。
   *
   * M317 4.1 起 `state` **不再重建**：mode / 折行 / md gutter 三处 Compartment 已提为
   * **模块级共享单例**（见其声明处），迁移来的 state 与目标实例的重配因此共用同一批定位
   * token——目标实例随后的 `reconfigure` 照常生效。此前逐实例的 compartment 会让它被
   * `@codemirror/state` 静默丢弃，旧实现只能重建 state 并以「撤销史不随迁」为代价；重建
   * 路径已整条退场（REVIEW.md 「断言等价于子串」条：注释与实现同改）。
   */
  adoptSession(session: EditorSession): void;
  /** 按路径标记「已与磁盘同步」：更新 cleanDoc 并清 dirty（保存成功 / 重载后）。 */
  markCleanOf(path: string, content: string): void;
  /** 监听文档装载、装饰和首个 paint 的可观测阶段。 */
  onReady(listener: EditorReadyListener): () => void;
  /**
   * 清空全部会话并复位上下文（vault 切换 / 关闭时调用）：只留一个空工作区占位会话
   *（无路径、结构性只读），模式回到配置默认基线（defaultMode，与 createSession 对空工作区
   *  占位会话的回落锚一致——不继承上一个文件漂移出的模式）。
   */
  reset(): void;
  /**
   * 注入附件能力（add-vault-workspace 的 fs-io「二进制附件读取」，vault 波在装配处调用）。
   * 未注入时附件引用显示占位；默认 provider 已按裁决 A 契约编码但无 vault 索引。
   */
  setAttachmentProvider(provider: AttachmentProvider): void;
  /**
   * 注入 wikilink 解析器（add-wikilink；vault 打开后由装配处注入，关闭时置 null）。
   * 装饰层据此做三态渲染；null 时走降级渲染（不做语义判断）。
   */
  setWikilinkResolver(resolver: WikilinkResolver | null): void;
  /** 注入与 Quick Open 相同的 vault 文件索引活读口；只用于行内 [[ 候选，不发 IPC。 */
  setLinkSuggestFiles(files: () => readonly string[]): void;
  /**
   * 注入图片放大查看的遮罩（M184）；未注入（维护性调用 / 纯桩）时图片没有双击路径。
   */
  setLightbox(lightbox: ImageLightbox | null): void;
  /**
   * 枚举文档区间内的图片引用（change add-image-quote-to-chat 的选区摘录）：判据与渲染层同源
   * （`src/preview/attachments.ts` 的 `collectImageRefs`），按文档序、按路径去重。
   */
  collectImages(state: EditorState, from: number, to: number): ImageRef[];
  /**
   * 注入表格放大全屏查看的遮罩（M240）；未注入（维护性调用 / 纯桩）时表格工具钮点击无反应
   * （同 `setLightbox` 口径：能力未接线是结构性表现，不是一条要维护的开关）。
   */
  setTableFullscreen(fullscreen: TableFullscreen | null): void;
  /**
   * 注入代码块放大全屏查看的口子（M277）；未注入时代码块工具钮点击无反应（同 `setLightbox`
   * 口径：能力未接线是结构性表现，不是一条要维护的开关）。
   */
  setCodeBlockFullscreen(port: CodeBlockFullscreenPort | null): void;
  /**
   * 注入块级复制能力（M277，触发钮与 `block.copy` 共用一个口子）；未注入时复制钮点击无反应。
   */
  setBlockCopy(copy: { copy(range: BlockCopyRange): void } | null): void;
  /**
   * 注入剪贴板图片落盘 / 失败提示口令（M416，change paste-clipboard-image）：装配层在
   * vault 波注册（`write` 走 ipc 的 `fsWriteAttachment`，`toast` 复用既有 deck 化提示）。
   * 未注入时粘贴拦截不消费事件、默认文本粘贴逐字节不变。
   */
  setPasteImagePort(port: PasteImagePort | null): void;
  /**
   * 注入粘贴 URL 取标题的口令（change add-url-paste-title-nov21）：装配层在 vault 波注册
   * （`fetchTitle` 走 ipc 的 `fetchUrlTitle`）。未注入时整条能力不启用——URL 按默认文本粘贴
   * 落地，不产生任何异步改写（与 `setPasteImagePort` 同一形态）。
   */
  setPasteUrlTitlePort(port: PasteUrlTitlePort | null): void;
  /**
   * 注入跳转到行的输入条（M281，change goto-line-command；能力与浮层 DOM 在
   * `src/goto-line.ts`）。命令执行时才读这个口子，注入**不**触发装饰重建（与上面几个
   * 「装饰层构建期读口子」的注入点不同）。未注入时 `editor.goto-line` 无操作。
   */
  setGotoLinePrompt(prompt: GotoLinePromptPort | null): void;
  /**
   * 注入行号 gutter 右键菜单的出口（change gutter-copy-menu-dec20；取代 gutter-copy-path-line-nov21 的
   * 右键直接复制）：`open(request)` 由装配层在指针处弹菜单，选中后写剪贴板并给反馈。未注入时右键
   * 不接管（原生菜单照旧，不假装能开菜单）。
   *
   * **只接能力**：本入口 MUST NOT 改变 gutter 的在场判据（唯一来源仍是 `gutterExtensions()`），
   * 也不触发任何重配 / 重建——处理器是 gutter 扩展的一部分，注入后下一次右键即生效。
   */
  setGutterCopy(port: GutterCopyPort | null): void;
  /**
   * 设置行号 gutter 的全局开关（change global-line-numbers-toggle-nov23；取代 M281 的
   * `setMarkdownLineNumbers(tier)` 的旧口径）。装配层在启动装载与运行期切换（`applyLineNumbers`）各喂一次；
   * 一份值管**全部会话、两种模式**（含后台标签）——md 与只读 code 不再各判一套档位。
   * 值未变时**不派发任何事务**（保留 M281 的启动期零事务守卫，理由见实现处注释）。
   */
  setLineNumbers(on: boolean): void;
  /**
   * 同步「跳转输入条是否在场」（M281 的 D4 二次改判；本 change 起它与持久开关解耦）：
   * `off` 档下行号 gutter 随输入条装 / 卸——装配层在浮层 `open` 与每条收起路径上调用它。
   * `on` 档下这个标志无效果（gutter 已常驻）。
   */
  setGotoLineGutterVisible(visible: boolean): void;
  /** 强制重建装饰（解析缓存更新 / watch 增量后调用）。 */
  refreshPreview(): void;
  /** 滚动定位到 1-based 行号并把光标移到行首（wikilink 锚点跳转用）。 */
  revealLine(line: number): void;
  /**
   * 给一段闭区间行加**瞬态行高亮**（1-based，含两端；越界钳到文档边界；change
   * add-path-line-target-highlight-nov02）。只加行装饰：不碰选区、不改正文、不进撤销栈，
   * 约 1.4s 后自动消退；再次调用整块替换并重置计时，切标签 / 关闭会话即清除。
   * 落点与滚动仍是 `revealLine` 的职责，两者互不替代。
   */
  highlightLineRange(from: number, to: number): void;
  /**
   * 同上，但**先把焦点交还编辑器**再落点（M281，change goto-line-command 的确认路径）：
   * 输入条收起后焦点若还停在浮层（或已落到 body），只 dispatch 选区不会让 caret 可见。
   * 落点与滚动复用同一份实现，调用方 MUST NOT 自己拼「行号 → 位置 → 滚动」的算式。
   */
  jumpToLine(line: number): void;
  /**
   * 读当前前台视图的阅读位置（捕获侧唯一构造点；值语义见 src/scroll-position.ts，view 侧
   * 实现在 src/scroll-position-view.ts）。
   * 不可读（锚处没有可量的字符盒）返回 null——调用方按「本次不记录」处理，不写半个值。
   */
  readScrollPosition(): ScrollPosition | null;
  /**
   * 恢复侧唯一入口，**两个口径分开**（M280 拆开，实测依据见 src/scroll-position-view.ts）：
   *   - `applyLoadedScrollPosition`：装载复位（`scrollTop = 0`）之后施加落盘位置——读数是绝对
   *     落点，落点 ≤ 0 即「这条历史就落在篇首」，静默不施加（保 M110 的页首内边距）；
   *   - `applyScrollPosition`：运行期施加——读数在当前 `scrollTop` 上，同一算式退化成差值而不是
   *     落点，因此**唯一的早退是锚落在文档原点**，其余一律 dispatch。**当前唯一消费者是下面那条
   *     `focusPreservingReadingPosition`**（交还焦点的全部调用点）；切标签 / 切模式**不**经这里，
   *     那条路走 CM 自己的 `scrollSnapshot` 通道（见 `activate()`）。
   * 两者都不抛错、不提示；位置不可读时静默沿用现状。
   */
  applyLoadedScrollPosition(position: ScrollPosition): void;
  /** 运行期施加（同上条注释的口径区分）。 */
  applyScrollPosition(position: ScrollPosition): void;
  /**
   * 把焦点交还编辑器**且不改变阅读位置**（M277 落地，M280 收敛为全仓唯一实现；收敛建议见
   * docs/backlog.md 的「交还焦点 MUST NOT 改阅读位置」条）：取阅读位置 → `view.focus()` →
   * 经上面的运行期原语写回，三步同帧、写回不依赖即时测量。写回 MUST NOT 裸写滚动容器——CM 的
   * 滚动锚点簿记会把它改掉。**所有「以 `view.focus()` 交还焦点」的浮层类路径都用它**（浮层
   * 关闭、Esc 逃逸、面板收起），实现与调用点清单见 src/scroll-position-view.ts。
   */
  focusPreservingReadingPosition(): void;
  /** 订阅前台滚动容器的滚动信号（捕获侧的信号源）；返回退订函数。 */
  onScroll(listener: () => void): () => void;
  /** 前台会话是否相对它的 dirty 基准有改动。 */
  isDirty(): boolean;
  onDirty(listener: (dirty: boolean) => void): () => void;
  /**
   * 监听**任一会话**的 dirty 跃迁（逐会话、带路径）。保存链路据此让崩溃备份的生命周期
   * 与 dirty 对齐（dirty 转 clean ⇒ 该路径的备份作废，M278）：撤销 / 重做回到基线、
   * 重新载入（放弃我的修改）这两条路径不经任何保存动作，只有这里看得到。只在**值真的
   * 变化**时通知（与 updateDirty / setSessionDirty 的早返回同口径），调用方不必自己去重。
   */
  onSessionDirty(listener: (session: EditorSession, dirty: boolean) => void): () => void;
  /**
   * 监听**前台会话**的内容变化（每次 docChanged）。保存链路的崩溃备份排期挂这里。
   * M149 之前它由 save-controller 往 view 上 appendConfig 一个 updateListener 实现；
   * appendConfig 只作用于当时那一个 state，新建会话会漏掉它——备份排期因此会静默失效，
   * 所以改成内核的正式回调（回调进所有会话，与 appendConfig 无关）。
   */
  onDocChanged(listener: () => void): () => void;
}

// code 模式的语法高亮（M120）：扩展名 → 语言名的映射是注册表（preview/attachments.ts
// 的 CODE_EXTENSIONS）的职责；语言名 → CM6 Language 的表由 preview/code.ts 单一持有
// （LANGUAGES 同时供 markdown 围栏代码块使用，编译期合同见其注释）。

/** code 模式按路径取语言包（经注册表：文件名约定优先于扩展名）；无语言线索或该文件
 *  无语言包返回 null（纯文本，不着色）。 */
function codeLanguageFor(path: string | undefined): Language | null {
  if (path === undefined) return null;
  const name = codeLanguageOfPath(path);
  return name === null ? null : LANGUAGES[name];
}

// code 模式 token 着色（M376，backlog M220 建条的 (a) 修法落地）：逐 role 取 `.cm-lp-tok-*`
// 类名，色值与字重的**唯一真源是 src/preview/theme.ts 的 CODE_TOKEN_RULES**——与围栏侧共用同
// 一份 CSS，`:root[data-theme="eink"]` 限定（keyword 700）因此在两条渲染路径上同档生效。
// tag 分组与「条目序即优先级」由 preview/code.ts 的 TOKEN_GROUPS 单一持有；TagStyle 给了
// `class` 即不再接受内联样式（@codemirror/language 的机制），配色真源因此整份迁到 CSS。
// code 模式编辑器 MUST 装 codeTokenTheme（modeExtensions 的 code 分支）这份 CSS 才到达本侧。
const codeHighlight = syntaxHighlighting(
  HighlightStyle.define(TOKEN_GROUPS.map((group) => ({ tag: group.tags, class: tokenClassOf(group.role) }))),
  { fallback: true },
);

/** 打开文件时的模式裁决（M130 方向 A）：.md/.markdown → md；其余**一切已打开的文件**
 *  一律 code——不再回落配置默认。旧口径把 .php/.svelte/.txt 等未收录扩展交给
 *  defaultMode，出厂为 md：文件可编辑、可 dirty，却没有磁盘 revision 可保存（main.ts
 *  只为 md 登记 revision），Cmd+S 静默失败，dirty 又锁死切换与退出。无扩展名线索的
 *  文件（basename 无点如 LICENSE/Makefile）同样是「非 md」，一并走 code（tower 裁决 M130
 *  评审：D4「非 md 即只读」优先于任务书「ext 缺失保持 fallback」的字面）。
 *  配置默认基线只对「没有文件上下文」的文档有意义：path 缺失（空态 / 新建 / reset）。
 *
 *  **模式与可编辑性正交**（editable-non-md-files）：本函数只裁决模式，M130 的只读部分已
 *  解除——code 模式对文本类可编辑，判据见 `isEditablePath`（不回落到这里，也不随
 *  `editor.mode` 漂移）。 */
function modeForPath(path: string | undefined, fallback: EditorMode): EditorMode {
  if (path === undefined) return fallback;
  return fileClassOfPath(path) === "md" ? "md" : "code";
}

/**
 * 折行相关扩展的**唯一装配点**（M180；M247 起正文行按模式分叉）：判定在 `preview/theme.ts`
 * 的 `wrapSpec`，这里只把判定结果装成扩展——正文行看**该模式自己的**折行键（md → `lineWrap`，
 * code → `codeModeLineWrap`），代码块行看 `codeBlockWrap`（内容级 class，样式同一模块），
 * `mode` 只决定代码块那一层有没有作用对象（非 md 不装）。
 */
function wrapExtensions(mode: EditorMode, settings: WrapSettings): Extension[] {
  const spec = wrapSpec(mode, settings);
  const extensions: Extension[] = spec.lineWrapping ? [EditorView.lineWrapping] : [];
  if (spec.codeBlockClass !== null) {
    extensions.push(EditorView.contentAttributes.of({ class: spec.codeBlockClass }));
  }
  if (mode === "md" && !spec.lineWrapping) {
    extensions.push(
      EditorView.contentAttributes.of({ class: MARKDOWN_NOWRAP_SCROLLPORT_CLASS }),
      EditorView.editorAttributes.of({ class: MARKDOWN_NOWRAP_SCROLLPORT_EDITOR_CLASS }),
      markdownNowrapScrollportTheme,
      markdownNowrapScrollHandler,
      markdownNowrapLayerSync,
    );
  }
  // 代码块的块级横滚容器（M180）：只有「代码块不折行」时才装——折行打开时没有任何东西需要
  // 横滚，装一个空容器只会多出一个空的 `region`（spec 的「代码块折行可显式打开」明确要求
  // 那种口径下 MUST NOT 出现块内横向滚动容器）。装/卸走同一个 Compartment，翻转即生效。
  if (mode === "md" && !settings.codeBlockWrap) {
    extensions.push(EditorView.blockWrappers.of(codeBlockWrappers));
  }
  // 代码块动作钮的坐标系统（M277）：**无条件**装（与 `codeBlockWrap` 无关）——否则「打开
  // 代码块折行后复制 / 放大钮无声消失」会变成一条要维护的开关，而它本该是结构性的。本层零
  // 足迹（无背景 / 边框 / 内外边距 / overflow），不改变块的渲染盒，也不构成横向滚动容器
  //（M180 的口径不变）。
  if (mode === "md") {
    extensions.push(EditorView.blockWrappers.of(codeBlockSlotWrappers));
  }
  return extensions;
}

/**
 * 五个 Compartment 的**模块级单例**（M317 tasks 4.1，tower 裁决采 (a)，2026-10-03；r1 评审
 * P1-1 补入 baseCompartment）。
 *
 * 为什么必须模块级：跨 pane 移动标签要把**同一份 `EditorState` 对象**迁到目标 pane 的视图上
 *（design §6：MUST NOT 重建 state，撤销史 / 语法树 / 选区 / 搜索查询随 state 走）。若这些
 * Compartment 仍逐实例创建，迁移来的 state 里带的是源实例的 compartment，目标实例随后的
 * `reconfigure` 会被 `@codemirror/state` **静默丢弃**（`Configuration.resolve` 只认 config 树里
 * 的那一个实例）——表现是「移动过去的标签换不了模式 / 切不动折行 / 基础层闭包仍绑源实例」。
 *
 * 共享安全性：`Compartment` 只是一个身份 token，`of` 产出 `CompartmentInstance`、`reconfigure`
 * 产出按该 token 定位的 effect，`Configuration.resolve` 在**每个 state 各自的** config 树里记一份
 * （`config.compartments` 是不可变 Map）。因此**同一个 Compartment 出现在多个 state 的 config 树
 * 里是标准用法**，各 view 的 reconfigure 只作用于自己的 state。唯一禁忌仍是「同一棵树里出现两次」
 *（`flatten` 抛 `Duplicate use of compartment in extensions`）——下面各处各自只在一个分支里引用
 * 一次，不受影响。
 *
 * 内容（mode extensions / 折行 extensions / gutter extensions / 基础层闭包）仍**逐实例**传入：
 * 这些闭包捕获了各实例的 provider / resolver / `active` / `currentEditable` 等，只能在各自的重配点
 * 现取（见 `modeAndWrapEffects` / `reconfigureGutter` / `baseExtensions`）。共享的只是定位 token，
 * 不是内容。
 */
const modeCompartment = new Compartment();
/** 折行口径的 Compartment（M180）：正文行的 `lineWrapping` 与代码块行的内容级 class 都装在
 *  它里面，翻转走一次 reconfigure（与 modeCompartment 并列同形）。 */
const wrapCompartment = new Compartment();
/**
 * 行号 gutter 的 Compartment（M281，change goto-line-command 的 D4 二次改判；change
 * global-line-numbers-toggle-nov23 起**两个模式共用**这一个安置点）：md 与只读 code 分支
 * 各引用一次 `gutterCompartment.of(gutterExtensions())`——视图按 mode 二选一，永不并存。
 * 走独立 compartment 而不是 modeCompartment 的理由：开关切换（或缺省档下输入条开 / 关）
 * 每次都要装 / 卸 gutter，而重配 modeCompartment 会连带把 live preview 与语法高亮的整批
 * 装配重建（昂贵的、也是无谓的视口重建）。
 *
 * **实例在扩展树里 MUST NOT 出现两次**——CM 的 `Configuration.resolve` 对同一 compartment
 * 出现两次直接抛 `Duplicate use of compartment in extensions`，因此 `gutterExtensions()`
 * 的返回值在每个分支只被引用一次。
 */
const gutterCompartment = new Compartment();
/**
 * **基础层**的 Compartment（M317 r1 评审 P1-1）：`sessionState` 里两条**绑实例闭包**的基础扩展
 * ——`changeFilter`（读实例级 `currentEditable` 投影）与 `updateListener`（`active.state` 回写 /
 * `updateDirty` / `docChangedListeners` 全读实例绑定）——收进这里。
 *
 * 为什么它们必须进共享 compartment：`adoptSession` 整体迁入的 state 若带着源实例的这两条闭包，
 * 迁移后的会话在目标 pane 被编辑时，回写会落进**源实例的前台会话**（污染它、保存写错文件），
 * 而迁移会话自身 state 永不回写（切标签丢编辑、⌘S 写陈旧内容）、dirty 永不置位（退出守卫漏判）
 * ——静默数据丢失级缺陷。收进共享 compartment 后，`adoptSession` 用**目标实例**的
 * `baseExtensions()` reconfigure 一次即完成换绑（不制造撤销事件、不重新解析；history 是
 * `@codemirror/commands` 的模块级 StateField，reconfigure 不丢撤销栈——探针实测）。
 */
const baseCompartment = new Compartment();
const linkSuggestCompartment = new Compartment();

/**
 * `editor.auto_indent` 的 TypeScript 侧出厂默认与 `Enter` 的命令体都在
 * `src/enter-indent.ts`（单独一个模块的理由：判定要能在 `tests/unit` 被直接跑到，而
 * `src/editor.ts` 的模块图里有 TypeScript 参数属性，Node 的类型剥离口径吃不下——见该文件头）。
 * 这里只负责**装配**：把它装成 `Prec.highest` 的 `Enter` 键位。
 *
 * 优先级取 `Prec.highest`：同一 keyspec 上优先级高的处理器先跑，返回 false 才轮到上游
 * `markdown()` 用 `Prec.high` 装进来的 `markdownKeymap`（`addKeymap` 默认 true）。
 * **先委派上游**是这条实现的核心：上游在列表项 / 引用里返回 true（续写标记、保持层级——既有行为，
 * 唯一例外是 M399 裁决的空列表项退出：命令体改用 `nonTightLists: false` 的上游配置版，
 * 见 `src/enter-indent.ts` 文件头），在围栏 / 缩进代码块 / 段落里返回 false，委派因此**恰好**等于
 * 「只接管本来没人管的那部分」，不必自己抄一份上下文判据（REVIEW.md 「同一语义两处真源」条）。
 *
 * code 模式没有 md 语法树、也没有上游键位，直接自动缩进（同一命令体内的分支）。
 * `Enter` **不进** `src/keys.ts` 的 KEY_BINDINGS：表内绑定表达不了「光标在围栏代码块内」这个
 * 语法上下文判据，且表内「命中即消费、MUST NOT 放回原生路径」的纪律会与「在列表 / 引用里让位给
 * 上游续行」直接冲突（裁决 D1a，代价见 `src/keys.ts` 的更正条）。
 *
 * `Shift-Enter` 收不到上面的 `Enter` 绑定：CM 的键位查表在按住 Shift 时只查
 * `Shift-Enter`（`runHandlers` 的 `modifiers(name, event, !isChar)`，Enter 不是单字符键）。
 * 本文件另绑一条 `Shift-Enter`：只在 md 且 `enterGridTableCell` 命中（矩形未降级 grid 内）
 * 时委托同一处理，其余返回 false 维持既有裸换行（change fix-grid-table-cell-enter-dec05）。
 */
// 剪贴板图片粘贴（change paste-clipboard-image，M416）：**纯判据**（拦截判定 / 落盘目录推导 /
// 插入事务形态 / 落盘段）住在 `src/paste-image.ts`——那一层 DOM 无关、可被 `tests/unit` 直接测
// （`editor.ts` 的 import 链带参数属性，本层跑不了）。本文件只留 **DOM 接线**：paste 事件拦截、
// EditorView 事务派发、口令端口。
//
// 链路：DOM paste 事件 → `imagePasteItemIndex` 判拦不拦 → 取 Blob → **一次** `fs_write_attachment`
// （后端转码 + 内容寻址命名 + 全 vault 去重）→ 用返回的 `name` 在光标处插 `![[name]]`。
// 前端不算 hash、不调 `fs_paths_exist`；命名与去重的唯一事实源在 Rust 侧（design §1 / §3）。
/** createEditor 的可选创建期依赖（change add-image-quote-to-chat）。
 *
 *  这些口子的共同前提：必须在**视图创建前**落位。装饰层在首帧构建时读它们，创建后注入要
 *  派发 previewRefresh 重建——那会把启动文档里已渲染的图片重建一次、多读一次附件字节
 *  （markdown-combo 的「打开遮罩不重读字节」判据实测判红）。 */
export interface EditorCreateOptions {
  /** 图片引用钮的处理器；未提供时图片没有引用钮。 */
  quoteImage?: ImageQuoteHandler | null;
}

export function createEditor(parent: HTMLElement, initialMode: EditorMode = "md", markdownConfig: Parameters<typeof markdown>[0] = { base: markdownLanguage, extensions: [GFM, footnoteSyntax] }, options: EditorCreateOptions = {}): EditorHandle {
  // 五个 Compartment（mode / 折行 / gutter / 基础层 / wikilink 候选）是**模块级共享**的，理由见其声明处（M317 4.1）。
  // 前台会话「可编辑性」的**投影**：changeFilter 的闭包在 state 创建时就绑好了，只能读实例
  // 变量，所以真源放在会话上（EditorSession.editable），这里只是把它投给创建期闭包。
  // 唯一写入点是 syncProjection()，由激活 / 装载 / setMode 三处调用——不构成第二份真源。
  // （M130 时这里是模式投影 `currentMode`，只服务「非 md 拦截」；该拦截按文件类放宽后
  // 模式不再被闭包读取，投影随判据一并换成 editable。）
  let currentEditable = true;
  /** 普通文本 IME 组合的撤销分组跟踪（change fix-ime-undo-grouping-dec11）：F 改标与取消恢复的
   *  组合级状态。createEditor 闭包持有（跨会话共享——切标签 = view.setState 换会话，组合不跨标签，
   *  闭包对象稳定即可）；compositionstart 复位、compositionend 结算，不派发复位。 */
  const linearCompose = createLinearComposeTracking();
  // 配置默认基线：createSession 对无文件上下文（path 缺失）文档的回落锚在这里；
  // 只有 setMode（配置加载 / 用户显式切换）会移动它，装载本身不改。
  let defaultMode = initialMode;
  /**
   * `Enter` 自动缩进的开关（`editor.auto_indent`，change enter-auto-indent）：配置在启动时
   * 喂一次初值（`setAutoIndent`），之后不再变（本 change 不加运行期开关命令）。它是**命令执行
   * 时读取的实例变量**、不是 state 扩展的一部分，因此不需要 Compartment、也不需要重配——
   * 与 `currentEditable` 同一形态（那里是 changeFilter 的创建期闭包读它）。
   */
  let autoIndent = DEFAULT_AUTO_INDENT;
  /**
   * 折行口径的**应用运行期真源**（M180，D1 裁决原文「应用级」，见 `setWrap`）：一份值管全部
   * 会话——翻转时遍历 session 逐个重配，新建 / 装载会话都从这里起步。这里**不是**「新标签页的
   * 起点」：配置项只在启动时喂一次初值，之后的翻转对所有会话（含新开的）立即生效。
   *
   * 三个轴按**会话模式**取用（M247，change code-mode-line-wrap）：`lineWrap` / `codeBlockWrap`
   * 只管 md 模式的正文行与围栏代码块，`codeModeLineWrap` 只管 code 模式的正文行——出厂即
   * 「md 折 / code 不折」的分叉（`DEFAULT_*` 三项）。
   */
  let wrap: WrapSettings = {
    lineWrap: DEFAULT_LINE_WRAP,
    codeBlockWrap: DEFAULT_CODE_BLOCK_WRAP,
    codeModeLineWrap: DEFAULT_CODE_MODE_LINE_WRAP,
  };
  /**
   * 排版口径的**应用运行期真源**（change typography-and-zoom）：配置只在启动时喂一次初值，
   * 之后由三条 `view.text-scale-*` 命令推进（D5 裁决「不持久化」——不落盘、不回写
   * config.json、不进撤销栈、不碰 dirty）。一份值管全部会话：真值经 documentElement 上的
   * token 表达，因此后台标签页与**随后新建**的会话天然取当前运行期值（新标签页 MUST NOT
   * 取配置默认）。
   */
  let typography: TypographySettings = {
    fontFamily: null,
    monoFontFamily: null,
    fontSize: DEFAULT_FONT_SIZE,
  };
  /** `reset` 回到的那一份字号（D4：回到**配置值**，不是出厂 16px）。 */
  let baseFontSize = DEFAULT_FONT_SIZE;
  /**
   * 阅读栏宽的**应用运行期真源**（M228，change content-width-drag）：配置在启动时喂一次初值，
   * 之后由栏宽拖拽推进——与 typography 不同，拖拽松手会**回写** `ui.content_width`（D3 裁决：
   * 宽度是持久偏好，不是瞬态开关），因此运行期值与配置值天然同步，无双真源。token 写在
   * `documentElement` 上，全部会话（含后台与新建）与 md/code 两种模式天然同宽。
   */
  let contentWidth = DEFAULT_CONTENT_WIDTH;
  let provider: AttachmentProvider = createInvokeAttachmentProvider();
  let wikilinkResolver: WikilinkResolver | null = null;
  let linkSuggestFiles: () => readonly string[] = () => [];
  /** 图片放大查看的遮罩（M184）：装配层注入，装饰层只经 PreviewContext 取用。 */
  let lightbox: ImageLightbox | null = null;
  /**
   * 图片引用钮的处理器（change add-image-quote-to-chat）：**创建期依赖**，由 createEditor 的
   * options 在视图创建前落位——首帧装饰就能渲染出钮。不走「创建后注入 + previewRefresh」的
   * 形态：那会把启动文档里已渲染的图片重建一次、多读一次附件字节（markdown-combo 的
   * 「打开遮罩不重读字节」判据会红）。未提供时图片没有引用钮（结构性表现，不是开关）。
   */
  const quoteImageHandler: ImageQuoteHandler | null = options.quoteImage ?? null;
  /** 表格放大全屏查看的遮罩（M240）：同上，装配层注入。 */
  let tableFullscreen: TableFullscreen | null = null;
  /** 代码块放大全屏查看的口子（M277）：装配层注入，装饰层只经 PreviewContext 取用。 */
  let codeBlockFullscreen: CodeBlockFullscreenPort | null = null;
  /** 块级复制能力（M277）：装配层注入；未注入时复制钮仍在、点了没反应。 */
  let blockCopy: { copy(range: BlockCopyRange): void } | null = null;
  /** 跳转到行的输入条（M281）：装配层注入（能力与浮层 DOM 在 src/goto-line.ts）。
   *  **命令执行时才读**（不是装饰层构建期读），因此注入不需要触发重建——与上面几个
   *  「装饰层在构建期读口子」的注入点不同（那些要 previewRefresh）。未注入时命令无操作
   *  （纯桩 / 维护性装配：能力没接上就不假装能打开）。 */
  let gotoLinePrompt: GotoLinePromptPort | null = null;
  /** 行号 gutter 右键菜单的出口（change gutter-copy-menu-dec20）：装配层经
   *  `setGutterCopy` 注入菜单装配、剪贴板写入与反馈。**DOM 事件处理器执行时才读**，因此注入
   *  不需要重建；未注入时右键不接管（原生菜单照旧），不假装能开菜单。 */
  let gutterCopy: GutterCopyPort | null = null;
  /** 本实例弹出的复制菜单所属会话（change mark-gutter-menu-line-jan01）：菜单确实打开时写入、
   *  菜单任一路径关闭（`onClose`）时清空。该会话的文档一变化就关菜单（`closeGutterMenuOnDocChange`）。 */
  let gutterMenuSession: EditorSession | null = null;
  /**
   * 剪贴板图片口令（M416，change paste-clipboard-image）：装配层经 `setPasteImagePort` 注入。
   * **DOM 事件处理器执行时才读**（不是装饰层构建期），因此注入不需要重建；未注入时
   * paste 拦截整条不启用（与 `gotoLinePrompt` 同形态）。
   */
  let pasteImagePort: PasteImagePort | null = null;
  /**
   * 粘贴 URL 取标题的口令（change add-url-paste-title-nov21）：装配层经
   * `setPasteUrlTitlePort` 注入（`fetchTitle` 走 Rust 的 `fetch_url_title`）。
   * **DOM 事件处理器执行时才读**；未注入时整条能力不启用，默认粘贴逐字节不变。
   */
  let pasteUrlTitlePort: PasteUrlTitlePort | null = null;
  /**
   * 行号 gutter 的全局开关（`ui.line_numbers`，change global-line-numbers-toggle-nov23）：
   * 由装配层经 `setLineNumbers` 在启动装载与运行期切换时写入，**一份值管全部会话、两种模式**
   *（与 `theme` 同族：运行期可切换、切换即回写配置）。gutter 的在场判据只在 `gutterExtensions()`
   * 里读它一次，各会话的 state 经 compartment 落定，不另存第二份判定。
   */
  let lineNumbersOn = false;
  /**
   * 跳转输入条是否在场（`off` 档下 gutter 的唯一运行期触发源）：由装配层在浮层的
   * `open` / 收起路径上同步（`setGotoLineGutterVisible`）。它是**实例变量而不是 state 扩展**，
   * 因为 gutter 的在场判据在 `gutterExtensions()` 里被读一次、再经 compartment 落进 state。
   * `on` 档下这个标志被忽略（gutter 已常驻）。
   */
  let gotoGutterVisible = false;
  /**
   * 本实例所属文档 pane 是否有**带路径标签**（change fix-no-tab-empty-state-nov27）：gutter
   * 在场判据的第三个维度，由装配层在 `renderAllTabStrips` 逐 pane 经 `setPaneHasTabs` 写入。
   * 初值 `false`——没有任何标签的空工作区（单 pane 与分栏同一规则）不显示行号；打开 / 新建带
   * 路径文件后同一同步点转真，按配置恢复。`setLineNumbers` / `setGotoLineGutterVisible` 的
   * 重配都会读它，⌥G 的临时 gutter 因此同样受约束。
   */
  let paneHasTabs = false;
  const readyListeners = new Set<EditorReadyListener>();
  let readyPath: string | undefined;
  let readyRequestId: number | undefined;
  let readySerial = 0;
  const pendingReady = new WeakMap<EditorSession, number | undefined>();
  const dirtyListeners = new Set<(dirty: boolean) => void>();
  /** 逐会话的 dirty 跃迁订阅者（与 dirtyListeners 的区别：带会话，且**后台会话**也算）。
   *  保存链路用它把崩溃备份的生命周期挂在 dirty 上（M278）。 */
  const sessionDirtyListeners = new Set<(session: EditorSession, dirty: boolean) => void>();
  /** 文档内容变化（docChanged）的订阅者：保存链路的崩溃备份排期挂在这里，取代
   *  save-controller 原先往 view 上 appendConfig 一个 updateListener 的写法
   *（那条路径由 M149 收编——扩展追加只作用于当时那一个 state，新建会话会漏掉它）。 */
  const docChangedListeners = new Set<() => void>();
  /** 改动标记状态变化的订阅者（modeline 读数 / 标签空心圈，change add-external-change-marks-jan01）。 */
  const changeMarkListeners = new Set<(session: EditorSession) => void>();
  /** reloadSession 正被外部改动的自动重载调用（保留基准）；其余装载一律清除基准。 */
  let externalReloadInFlight = false;
  function notifyChangeMarks(session: EditorSession): void {
    changeMarkListeners.forEach((listener) => listener(session));
  }
  // 装载事务的注解住在叶子模块（frontmatter 光标过滤器也要读它，见 src/editor-annotations.ts）。

  // ---------------------------------------------------------------------------
  // 会话（M149 多标签）：sessions 按创建顺序持有全部文档会话，active 是前台那一个
  // ---------------------------------------------------------------------------
  let sessionSerial = 0;
  const sessions: EditorSession[] = [];
  /** 前台会话。`updateDirty` / `cleanDoc` / `currentPath` 这些原本的实例级单值
   *  一律改从它读，避免「内核以为在改 A、其实 view 显示的是 B」这类静默错配。 */
  let active: EditorSession;
  const linkSuggest = linkSuggestExtension(
    () => linkSuggestFiles(),
    () => active?.mode === "md" && isDocSession(active),
  );
  /** 导航行高亮（change add-path-line-target-highlight-nov02）的持有者与消退计时器。
   *  装饰存于各会话自己的 state；`view` 只是当前那一份的显示面，因此计时到点必须按**会话**
   *  清除（见 clearSessionLineHighlight），否则切标签后会把 null 派发到别的会话上、原会话的
   *  装饰永久留在 state 里。 */
  let lineHighlightSession: EditorSession | null = null;
  let lineHighlightTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * 运行时经 `StateEffect.appendConfig` 追加到 view 上的扩展（当前只有 src/toc.ts
   * 用它装大纲的 updateListener）。appendConfig 的语义是「追加到**当时那一个**
   * state 的 config」（@codemirror/state 的 Configuration 合并规则），新建会话若不
   * 显式带上，那些监听会在切标签后静默失效——大纲指示段停更是最难查的一类。
   *
   * 收集靠下面的 updateListener 读事务里的 appendConfig 效果：谁追加、追加什么，
   * 内核不需要知道，因此 toc.ts 维持零改动（它不在本 mission 的改动面内）。
   */
  const appendedExtensions: Extension[] = [];
  function collectAppendedExtensions(update: ViewUpdate): void {
    for (const transaction of update.transactions) {
      for (const effect of transaction.effects) {
        if (!effect.is(StateEffect.appendConfig)) continue;
        for (const extension of Array.isArray(effect.value) ? effect.value : [effect.value]) {
          if (!appendedExtensions.includes(extension)) appendedExtensions.push(extension);
        }
      }
    }
  }

  // 装载/复位事务（打开文件、外部重载、vault 切换清空）不进撤销史（M131）：
  // 它们的 addToHistory 标 false，CM history 只把这次替换累积成 mapping 并作用到已有
  // 事件上——整篇替换会把旧事件的位置映射力竭，事件被逐个丢弃（实测：装载后
  // undoDepth 归零、undo 返回 false）。这样 ⌘Z 不会把上一个文件的内容"撤"回新文档里。
  function dispatchTrusted(spec: Parameters<EditorView["dispatch"]>[0]): void {
    view.dispatch({
      ...spec,
      annotations: [trustedLoad.of(true), Transaction.addToHistory.of(false)],
    });
  }

  function updateDirty(next: boolean): void {
    if (active.dirty === next) return;
    active.dirty = next;
    dirtyListeners.forEach((listener) => listener(next));
    sessionDirtyListeners.forEach((listener) => listener(active, next));
  }

  /**
   * 改某个会话的 dirty 并广播。前台会话走这里；**后台会话同样要广播**——标签栏的
   * dirty 点是逐标签的，不广播就会一直留着旧状态（可达路径：冲突浮条还开着时切走，
   * 再点它的「强制覆盖保存」）。
   */
  function setSessionDirty(session: EditorSession, next: boolean): void {
    if (session === active) {
      updateDirty(next);
      return;
    }
    if (session.dirty === next) return;
    session.dirty = next;
    dirtyListeners.forEach((listener) => listener(next));
    sessionDirtyListeners.forEach((listener) => listener(session, next));
  }

  function emitReady(phase: EditorReadyPhase): void {
    const event: EditorReadyEvent = {
      phase,
      path: readyPath,
      requestId: readyRequestId,
      frontmatter: detectFrontmatter(view.state.doc) ? "present" : "absent",
      time: performance.now(),
    };
    readyListeners.forEach((listener) => listener(event));
  }

  function schedulePaint(serial: number): void {
    requestAnimationFrame(() => {
      if (serial !== readySerial || readyPath !== active.path) return;
      emitReady("paint");
    });
  }

  // doc-meta「修改于」的 mtime 缓存（M218 A1）：键 = vault 相对路径。装饰层构建期
  // 只读缓存（fileMtime）；未缓存时这里后台取数，到达后 previewRefresh 触发重建
  //（wikilinkResolver 的 pending 范式）。三条刷新路径：reloadSession（打开 / 外部
  // 重载 / 恢复——磁盘内容可能已变，一律重取）、activateSession（缓存命中即零成本）、
  // markCleanOf（保存落盘后 mtime 必变，废掉重取）。
  const mtimeCache = new Map<string, number | null>();
  const mtimeInflight = new Set<string>();
  function ensureMtime(path: string | undefined): void {
    if (path === undefined || mtimeCache.has(path) || mtimeInflight.has(path)) return;
    mtimeInflight.add(path);
    fsFileMtime(path).then((meta) => {
      mtimeInflight.delete(path);
      mtimeCache.set(path, meta.mtime_ms);
      // 路径仍属于某个会话才触发重建（reset / 关标签后到達的迟到响应不打扰前台）。
      if (sessions.some((s) => s.path === path)) view.dispatch({ effects: previewRefresh.of(null) });
    }).catch(() => {
      // 无 Tauri 后端（纯浏览器预览）或读取失败：不缓存，下次触发路径自然重试。
      mtimeInflight.delete(path);
    });
  }

  const previewContext: PreviewContext = {
    // 活读前台会话的路径：装饰层（wikilink / 附件相对路径解析）必须用**当前显示
    // 那一份文档**的基准，切标签时它随 active 一起换（M149 前的静默错误面就在这里）。
    // 启动早期（EditorView 的 StateField create 早于 active 赋值）读到 undefined：
    // 装饰层按「无文件上下文」降级渲染，首个会话激活后随状态重建自然补齐（M218 A1）。
    // vault 外只读会话不提供基准（change quick-open-file-oct23 的 spec「外部会话的文档内
    // wikilink / 相对路径链接 MUST NOT 被解析」）：它的 path 是绝对路径，按 vault 相对路径
    // 解析只会得到错的东西——链接保持原样、不可激活。
    currentFilePath: () => (active?.external === true ? undefined : active?.path),
    attachmentProvider: () => provider,
    wikilinkResolver: () => wikilinkResolver,
    lightbox: () => lightbox,
    quoteImage: () => quoteImageHandler,
    tableFullscreen: () => tableFullscreen,
    codeBlockFullscreen: () => codeBlockFullscreen,
    blockCopy: () => blockCopy,
    fileMtime: (path) => mtimeCache.get(path),
  };

  // 编辑器失焦时 CM 不回写 DOM 选区（M110 真实桌面缺陷）：打开新文档替换整篇
  // 内容后，旧文档的原生选区被浏览器节点钳制映射进新 DOM，用户看到"意外选中
  // 一段内容"而 CM 态光标在 0。装载/清空后焦点不在编辑器时显式清空原生选区；
  // 编辑器聚焦时 CM 自行同步，不干预。
  function collapseDomSelectionIfBlurred(): void {
    if (view.hasFocus) return;
    view.dom.ownerDocument.getSelection()?.removeAllRanges();
  }

  function modeExtensions(
    mode: EditorMode,
    path: string | undefined,
    editable: boolean,
    structuralReadOnly: boolean,
  ): Extension[] {
    // 编辑器内核键位：Enter 走自动缩进 / markup 续行。命令体在 `src/enter-indent.ts`（单独模块的
    // 理由见那里），这里只装配。Backspace 只把上游 deleteMarkupBackward 包进可见性计划（见下），不另写分派。
    const markupKeymap = Prec.highest(
      keymap.of([
        {
          key: "Enter",
          run: (view) => {
            const event = linkSuggestKeyboardEvent(view);
            if (mode === "md" && linkSuggestionIsOpen(view) && (linkSuggestionIsSettling(view) || (event !== undefined && isImeKeydown(event)))) return false;
            if (mode === "md" && acceptLinkSuggestion(view, event)) return true;
            return enterWithAutoIndent(view, mode, autoIndent);
          },
        },
        {
          // 物理 Backspace 的上游段（deleteMarkupBackward）经同一份可见性计划（change unify-quote-prefix-reveal-dec14 评审 r1
          // P2-1）；上游不处理时返回 false，照旧落到 beforeinput 的字素删除（absorbGraphemeBackspace → deleteCharBackward）。
          key: "Backspace",
          run: (view) => mode === "md" && markupBackspace(view),
        },
        {
          // Shift-Enter 只在 md grid 表格内委托同一处理；其余上下文返回 false，维持
          // 「裸换行」的既有行为（code 模式的知情不对称照旧）。
          key: "Shift-Enter",
          run: (view) => mode === "md" && enterGridTableCell(view),
        },
      ]),
    );
    // md 走 lezer markdown 解析器（高亮规则维持 M1 以来口径不动）；
    // code 按扩展名选 legacy-modes StreamLanguage（M120），未知扩展纯文本不着色。
    const highlight: Extension[] = mode === "md"
      ? [
          markdown(markdownConfig),
          // 规则表与级联次序见 ./preview/md-highlight.ts。
          syntaxHighlighting(mdHighlightStyle, { fallback: true }),
          linkSyntaxStyle(),
        ]
      : (() => {
          const language = codeLanguageFor(path);
          // 双击标识符高亮同一变量（M198）：只装进 code 分支，且只有 T1 的 8 门语言有落点
          //（判定在 code-identifiers 的 supportsVariableBinding，语言分层的单一来源是
          // code-structure 的 STRUCTURE_SUPPORT）。md 分支零改动——本能力不做 md 模式。
          const binding = bindingHighlight(path === undefined ? null : codeLanguageOfPath(path));
          return language ? [language, codeHighlight, binding] : [codeHighlight, binding];
        })();
    // CM6 的基础层必须继承 shell 的排版基线配色（ADR 0006，单一基线）；live
    // preview 只增加 Markdown 语义装饰，避免 code 模式落回默认白底、灰 gutter 或默认选区颜色。
    //
    // 字体族取**编辑器作用域**的 token（change typography-and-zoom）：md 走 `--editor-font-family`、
    // code 走 `--editor-mono-family`，两者缺省分别引用基线的 `--font-sans` / `--font-mono`
    //（见 src/style.css 的 :root）。MUST NOT 在这里直接引用 shell 基线 token——那会让「配置只
    // 影响编辑器」从结构事实退化成「逐处记得别改」。
    // 取色一律走 token 层（change restyle-ui-tokens-v1）；族的取法见上一条注释。
    const baseTheme = EditorView.theme({
      "&": {
        color: "var(--text)",
        backgroundColor: "var(--content-bg)",
        fontFamily: mode === "md" ? "var(--editor-font-family)" : "var(--editor-mono-family)",
      },
      // 阅读栏宽（design §4 未决项 1 的落法）：中列**定值** `--layout-doc-measure`（默认 760px，
      // tokens 文档 §布局尺寸；content-width-drag 起可被 `ui.content_width` 与栏宽拖拽覆写，
      // 合法区间 [760, 1200]），两侧 `minmax(24px, 1fr)` 等分剩余空间 ⇒ 正文列在视口内居中；
      // 旧口径 `--measure: 80%`（百分比）随之退役。正文自己的 32px/44px/20px 内边距在下一条
      // （`--sp-11/--sp-13/--sp-9`，tokens 文档 §间距阶梯点名的「正文 padding」高频出处），
      // 因此 760px 是**框宽**、文字实测宽 672px（760 − 88，88 = 44 × 2 左右内边距）——与定稿图
      // `.doc { max-width:664px;
      // padding:32px 44px 20px }`（border-box）同构（框宽 − 88px 内边距 = 文字宽）。
      //
      // md 也有行号 gutter（M281，change goto-line-command 的 D4 改判）：**模板不为它改写**
      // ——gutter 落在这条模板的**左侧空余轨道**（col 1，`justifySelf: end` 贴正文列左缘），
      // 因此「正文列居中」这条守恒条款逐值不变（gutter 在场只改左轨道里放什么，不改轨道宽度；
      // 几何判据见 tests/visual/scenes/m281-goto-line.spec.ts 的实测断言）。
      //
      // code 模式是工作区型内容（change model-code-pane-workspace-nov27）：不消费阅读栏
      // token。gutter 列只取行号自然宽（无 gutter 时为 0），正文列吃满剩余可用宽度；
      // `minmax(0,1fr)` 保留收缩能力，不折行长行仍由主 scroller 横向到达。
      ".cm-scroller": {
        fontFamily: "inherit", lineHeight: "var(--lh-reading)",
        display: "grid !important", gridTemplateColumns: mode === "md"
          ? "minmax(24px, 1fr) minmax(0, var(--layout-doc-measure)) minmax(24px, 1fr)"
          : "max-content minmax(0, 1fr) 0px",
        alignItems: "start",
      },
      ".cm-content": {
        fontFamily: "inherit", fontSize: "var(--editor-font-size)",
        gridColumn: "2", gridRow: "1", minWidth: "0", width: "100%",
        marginInline: "0", paddingBlock: "var(--sp-11) var(--sp-9)", paddingInline: "var(--sp-13)",
        textAlign: "start", textIndent: "0", hangingPunctuation: "none", textAutospace: "no-autospace",
      },
      ".cm-line": { padding: "0" },
      // gutter 的**两模式共用落点**：提示档文字色 + 框体底色 + 结构档右缘（tokens 文档
      // 的 bg 层级：--frame 是「窗口框体/标题栏/侧栏/modeline」档，gutter 与它们同居框体面）。
      // M281（change goto-line-command 的 D4 改判）起 md 也有行号 gutter，**md 的几何与配色
      // 真源不在这里**：md 侧去掉底色与右缘、并把 gridRow 挪到与正文同行（有 doc-title 落点时
      // 正文在 row 2），那些规则与 md 的其它 grid 真源同居（src/preview/theme.ts 的 gutter 段，
      // 选择器带 `.cm-scroller` 锚点以确定性压过本条 base 规则——两条都是 CM theme，
      // CSS 先后顺序不是可依赖的契约）。本条只保证 **code 模式**的既有形态逐值不变。 */
      ".cm-gutters": {
        gridColumn: "1", gridRow: "1", justifySelf: "start", alignSelf: "stretch",
        color: "var(--text-3)",
        backgroundColor: "var(--frame)",
        borderRight: "1px solid var(--border)",
      },
      // 当前行行号底色（M281）：两个模式都装 `highlightActiveLineGutter()`，只给行号加底、
      // 不改正文行的底色（md 阅读视图的正文行没有整行底色，`highlightActiveLine` 不装）。
      // 当前行底色取 `--hover`（交互反馈档）：它与「同一变量绑定匹配」的 `--code-bg` 底纹
      // 必须不同——同值会让刚双击那一行上的匹配隐形（M198 的原始缺陷形态，见 theme.ts 的
      // codeBindingTheme 注释）。
      ".cm-activeLine": { backgroundColor: "var(--hover)" },
      ".cm-activeLineGutter": { backgroundColor: "var(--hover)", color: "var(--text)" },
      // 行号菜单作用行（change mark-gutter-menu-line-jan01）：复制菜单开着时被右键的那一格。底色取
      // `--sel-band`（编辑器选区带，既有 token、零新色值），理由逐条：
      //   · 不取 `--hover`：那是当前行行号（上一条）与指针悬停的底色，右键的往往就是当前行，同值等于
      //     没有反馈（与文件树菜单作用行「不取 --hover」同一条理由）；
      //   · 不取 `--sel`：light 下它压 `--frame` 只有 1.12:1、压当前行底色 1.04:1，看不出来；
      //     `--sel-band` 三主题压承载面 ≥1.57:1、压当前行底色 ≥1.44:1（light / dark / eink，
      //     数据记在 change design.md），且已有 chrome 消费先例（标签短暂高亮 `.tab.is-flash`）。
      // 文字取 `--text`：与当前行行号同档。只改颜色，不改盒几何（ui-design-system「状态切换不改变
      // 盒几何」）。选择器带 `.cm-gutterElement` 多一个类，确定性压过上一条（两者同在一格时）。
      [`.cm-gutterElement.${GUTTER_MENU_TARGET_CLASS}`]: { backgroundColor: "var(--sel-band)", color: "var(--text)" },
      // 选中底色 / 选中前景（M285 起是 drawSelection 自绘层的落点，**本文件是唯一一处**；
      // M291 起底色改取 `--sel-band`，两处口径变化逐条写在下面）：
      //   · `.cm-selectionBackground` 必须 `!important`：CM 的 base theme 自带一条
      //     `.ͼ2.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground
      //      { background: #d7d4f0 }`（实测从 `document.styleSheets` 逐条读出），它是 5 个类的
      //     选择器；应用自己的主题规则只有 2–3 个类，特异性上必然输 ⇒ 不写 `!important` 时
      //     选区底色会落到库默认的淡紫（实测 rgb(215,212,240)），token 被静默架空。
      //   · 底色取 `--sel-band` 而不是 `--sel`（M291）：编辑器选区是**画在文字之下**的填充，
      //     前景改不了，下界因此还要压住 `--code-bg`（代码块的行区带）；`--sel` 留给 chrome 的
      //     选中态（树行 / 浮层当前项 / frontmatter 显露态——那里前景是显式写的，反白成立）。
      //   · 本主题**不写** `::selection` 的底色：drawSelection 的 `hideNativeSelection` 用
      //     `!important` 把编辑器内原生选区的底色置透明，裸声明永远输——M285 那条是死声明，
      //     M291 删掉，免得它成为选区底色的第二处写入点。
      //   · eink 不再依赖「选中文字反白」这条路（M291，tokens 文档 §eink 规则④）：选区带是
      //     **明度带**（`--sel-band` = `#b9b9b9`）、文字保持正文色 ⇒ 任选区内文字都可辨。反白
      //     之所以整条退场：它的实现只能落在原生选区的 `::selection { color }` 上，而那段样式只
      //     作用于**仍被原生选区覆盖**的文字——选区驱动的装饰重建（显露）会把那段 DOM 重建出来，
      //     WebKit 不把重建出的节点画进选中层（M273 的机理；M285 只修了**底色**那一半）。Alex 的
      //     现场是引用块里的粗体段（显露时被重建）：同一条选区里普通文字正常、粗体段被吞。
      //     底色 / 字色的规则分工：底色在本文件（CM 自绘那一层），`::selection` 的前景在
      //     `src/style.css`（那里的 eink 值已是黑字，两条规则同值是刻意的一致，不是两处真源）。
      ".cm-selectionBackground": { backgroundColor: "var(--sel-band) !important" },
      // IME 内部组合范围不是作者选区；只隐藏呈现，不改 CM 跟踪组合所需的 selection state。
      "&.cm-ime-composition .cm-selectionLayer": { visibility: "hidden" },
      // 光标（合同 docs/specs/editor-caret.md；三次改裁按时间序记在下面）：
      //   · 2026-10-23（change cursor-visibility-oct23 的 D2）：Alex 反馈光标太细，应用从「只覆盖
      //     颜色」改为 2px 宽度 + `-1px` 居中（CM 的 `-0.6px` 是 1.2px 的居中量，两者必须配套）。
      //   · 2026-10-24：Alex 反馈「光标可见性调地有些过头了——现在光标不闪了，也不容易一眼扫到」⇒
      //     只恢复闪烁（M654 曾以 `animation: none !important` 取消），宽度仍留 2px。
      //   · 2026-11-23（change restore-default-caret-width-nov23）：宽度 / 居中一并还给 CM 基础主题
      //     ——light / dark / eink 三主题同用 `border-left: 1.2px` + `margin-left: -0.6px`，本主题
      //     只保留颜色覆盖。eink 的可发现性由闪烁承担（1.2px 与 1px hairline 的 0.2px 差不是判据）。
      //   · 因此 **MUST NOT** 再写 `borderLeft`（宽度 / 样式 / 颜色三合一的简写，写了就等于继续覆盖
      //     宽度）或 `marginLeft`：宽度与居中的唯一来源是 CM 基础主题，CM 升级跟随升级，不另行钉值。
      //     **MUST NOT** 以「再粗一点更显眼」为由回改 2px（这是对 2026-10-23 裁决的正式推翻，
      //     再改须走新裁决并改 requirement 与改裁记录）。颜色仍走 `--text`：CM 默认 `black` 在
      //     dark 主题下不可见，这是唯一保留的覆盖项。
      //   · 闪烁：用 CM 原生口径（基础主题的 `steps(1) cm-blink 1.2s infinite`；周期由
      //     `EditorView.cursorBlinkRate` facet 写进内联 `animationDuration`，默认 1200ms）。
      //     闪烁是光标可发现性的核心信号；eink 同口径，残影风险归真机 dogfood 手感项。
      //   · 本主题 **MUST NOT** 覆盖 `.cm-cursorLayer` 的 animation：CM 在光标移动时把
      //     `animationName` 写成元素**内联样式**（`cm-blink` / `cm-blink2` 交替，用于免重排
      //     重启相位），`!important` 会压住这条重启——光标在「灭」相位移动后要等半程才可见。
      //     m647 场景钉住 `animationName = cm-blink*`、`animationDuration = 1.2s` 且动画运行中。
      // 本条此前是「声明了没有消费者」的存量，M285 装上 `drawSelection()` 后才是真的生效路径。
      ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--text)" },
    });
    // 可编辑性随会话标志装进 Compartment（editable-non-md-files）：此前硬绑
    // `mode === "md"`（M101 的只读合同），现在按**文件类**——md 与注册表文本类
    // （code/text）都可编辑，image/binary 不进编辑器（树侧分流 + 提示，见 tree.ts）。
    // 视图层先拒收：`editable(false)` 摘掉 contenteditable，`readOnly(true)` 让 CM6
    // 在 DOM 输入入口（beforeinput / EditContext / drop / paste / 输入法组合）直接拒收；
    // dispatch 层还有 changeFilter 兜底（见 sessionState），两层同判据。
    // 注意只翻这里不翻 changeFilter 会得到**假可编辑**编辑器：contenteditable 在场、
    // 视觉断言全绿，但按键在 dispatch 层被吞（REVIEW.md 「断言等价于子串」条同族陷阱）。
    const editability: Extension[] = [
      EditorView.editable.of(editable),
      EditorState.readOnly.of(!editable),
      EditorView.contentAttributes.of({ tabindex: "0", "aria-readonly": String(!editable) }),
    ];
    // 结构性只读的**呈现**标记（change fix-no-tab-empty-state-nov27）：挂在 `.cm-editor`
    // 外层，`src/style.css` 的 `.lumir-structural-readonly .cm-cursorLayer { visibility:
    // hidden }` 只隐藏插入光标层——选区层不受影响，只读内容仍可选中复制；tabindex 与焦点
    // 归还也不改。MUST NOT 用 `:has()` 从 `contenteditable=false` 反推：vault 外只读会话
    // 同样是 contenteditable=false，但它们不在「结构性只读」的范围内（仍保留光标）。
    // 标记装进 mode 这个 Compartment：切会话 / 可编辑性翻面时与 editability 同一批重配。
    const structuralPresentation: Extension[] = structuralReadOnly
      ? [EditorView.editorAttributes.of({ class: "lumir-structural-readonly" })]
      : [];
    // 行号可见面（M281，change goto-line-command；change global-line-numbers-toggle-nov23 起
    // md 与只读 code **共用同一个开关、同一个判据**）：装 / 卸一律走 `gutterCompartment`
    // （不重配 modeCompartment，避免连带重建 live preview），见 `gutterExtensions`。
    // `"off"`（默认）时两种模式都没有 gutter；跳转输入条（⌥G）打开期间临时装上（两模式一致），
    // 收起即卸；`"on"` 时常驻，输入条开 / 关不改变在场。
    // 两个模式装同一套 `lineNumbers()` + `highlightActiveLineGutter()`，**不装**
    // `highlightActiveLine`（正文行的整行底色不在本 change 内；md 阅读视图本就没有它——
    // 当前行只由行号底色指出，见 `.cm-activeLineGutter` 规则）。
    // 几何与配色的模式差异全在 md 侧的样式真源（src/preview/theme.ts 的 gutter 段）；
    // 这里的 baseTheme 是两模式共用的落点（col 1 / row 1），md 的 gridRow 由那边覆写。
    return mode === "md"
      ? [
          ...editability,
          ...structuralPresentation,
          ...highlight,
          baseTheme,
          // 光标所在纯空白行的空白字符标记：md 与 code 共用的纯呈现装饰（change blank-line-whitespace-markers-dec19）。
          whitespaceMarkers(),
          livePreview(previewContext),
          // 结构性空态（分栏空 pane / 首启 tips）不是文档：不装 END，与行号 / 光标的空态口径同源
          // （change fix-no-tab-empty-state-nov27）。打开带路径文档后 `structuralReadOnly` 翻假，
          // modeCompartment 重配时插件重新装上；插件销毁时的元素清理走 endMarker 的生命周期闸门。
          ...(structuralReadOnly ? [] : [endMarker]),
          gutterCompartment.of(gutterExtensions()),
          markupKeymap,
          // M836 / M854 / M855：原生删除与键入的回读闸门（见函数组注释；只 md 有 replace 装饰）。
          nativeEditGate,
          // 输入法组合删空时组合起点之前的源码不变（WebKit 不可取消的 pending composition 删除会吞掉组合前的
          // marker 形可编辑文本；change retire-bare-marker-editing-state，见 src/composition-prefix-guard.ts）。
          compositionPrefixGuard(),
          // 选区形状的归一（ADR 0009，change propose-table-selection-shape-dec09 tasks 2.2c）：钳后的线性选区
          // 归一进 state.selection（同事务 / 单独事务 / 组合期与按压期不归一，见 src/selection-normalize.ts）。
          // 编辑入口前置排在最前：按压窗口内的编辑先关窗归一、再交给后面的闸门按归一后的选区执行。
          selectionNormalization.state,
          selectionNormalization.view,
          Prec.highest(selectionNormalization.entry),
          selectionPaintExtensions,
          // IME 收拢会话（design §14）：会话 StateField（生命周期）+ transactionExtender（(a) 选区回读排除）。
          imeCollapseSessionField,
          EditorState.transactionExtender.of(imeCollapseHistoryExtender),
          EditorState.transactionExtender.of(imeSessionMarkerExtender),
          imeSessionMarkerInvertedEffects,
          // 事务层兜底（ADR 0009 Decision 4，tasks 6.1a）：起点形状含 cell 矩形 / 组合时，碰到所涉表又不带 rectEdit 的写入整次拒收；
          // 用户发起的才给一句说明（推迟到本次 dispatch 之外），程序化写入静默。
          rectEditGuard(() => queueMicrotask(() => tableEditNotice?.(t("D1167")))),
          // (e) 多行矩形 / 组合形状的收拢改写（§14.2）：注册在 rectEditGuard 之后 → 事务过滤器逆序执行、本 filter 先跑，
          // 兜底路径的 compose.start 改写要先于 rectEditGuard 的拒收，改写的组合拍带 rectEdit 因此被豁免。
          imeCollapseFilter(),
          tableInputHandlers,
          // 普通文本 IME 组合的撤销分组（change fix-ime-undo-grouping-dec11）：F 改标 transactionFilter +
          // 非空选区取消恢复的组合 start/end handler。只装 md 模式（组合侧条款归 editor-live-preview）；
          // 撤销命令本身的空步跳过在共享命令层（skipEmptyUndo，见 editor.undo/redo），md 与 code 两模式都生效。
          linearComposeFilter(linearCompose),
          linearComposeHandlers(linearCompose),
        ]
      : [CM_SELECTION_LAYER, ...editability, ...structuralPresentation, ...highlight, baseTheme, whitespaceMarkers(), codeTokenTheme, codeBindingTheme, gutterCompartment.of(gutterExtensions()), highlightActiveLine(), markupKeymap, codeGraphemeBackspaceGate];
  }

  /** 行号 gutter 的**唯一装配点**（两模式共用）：md 与 code 分支都经 `gutterExtensions()`
   *  从这里取，因此行号渲染与右键行为不会各装一份。
   *
   *  右键复制菜单（change gutter-copy-menu-dec20）挂在 `lineNumbers` 自己的 `domEventHandlers` 上：
   *  处理器随 gutter 一起安装 / 卸载，gutter 不在场时它也不存在。右键 MUST NOT 直接写剪贴板——
   *  它只把锁定的源行号、会话路径与指针坐标交给装配层弹菜单。
   *  返回 `true` 让 CM 调 `event.preventDefault()`——原生右键菜单不再弹出；本处理器 MUST NOT
   *  自己再 `preventDefault`，也 MUST NOT `focus`：右键只读，不改文档、选区、dirty 与阅读位置。
   *  唯一派发的事务是作用行标记（change mark-gutter-menu-line-jan01，`src/gutter-menu-mark.ts`）：
   *  只带 `setGutterMenuTarget` effect、不改文档 / 选区、不滚动、不进撤销史；菜单确实打开才标，
   *  菜单任一路径关闭时经 `onClose` 清掉。行号取 `BlockInfo` 对应的源文档逻辑行（与 gutter 显示
   *  的数字同源），在右键那一刻锁定。
   *
   *  `active.path` / `active.external` 是路径口径的唯一来源（vault 内 = vault 相对路径，vault 外 =
   *  绝对路径、只读）；处理器在事件发生时读它，不缓存——切标签 / 切 pane 后右键取到的就是当时那一份。 */
  function lineNumberGutterExtensions(): Extension[] {
    return [
      lineNumbers({
        domEventHandlers: {
          // 右键的焦点副作用先在 mousedown 截住：`contextmenu` 处理器只能消费右键菜单本身，
          // 拦不住 mousedown 默认行为带来的焦点转移（编辑器失焦 / `off` 档下跳转输入条
          // 的 focusout 会把临时 gutter 卸掉）。只拦辅助键（macOS 的右键 = button 2；Ctrl+左键
          // 同义），左键的既有 gutter 行为一字不动。返回 true 让 CM 调 `preventDefault`。
          mousedown: (_editorView, _block, event) => {
            if (gutterCopy === null) return false;
            const mouse = event as MouseEvent;
            return mouse.button === 2 || (mouse.button === 0 && mouse.ctrlKey);
          },
          contextmenu: (editorView, block, event) => {
            if (gutterCopy === null) return false;
            const mouse = event as MouseEvent;
            const session = active;
            const opened = gutterCopy.open({
              path: session.path,
              external: session.external === true,
              line: editorView.state.doc.lineAt(block.from).number,
              x: mouse.clientX,
              y: mouse.clientY,
              onClose: () => {
                if (gutterMenuSession === session) gutterMenuSession = null;
                markGutterMenuTarget(session, null);
              },
            });
            // 先开菜单、再标：无路径 ⇒ 不弹菜单 ⇒ 没有关闭信号，此时标了就会一直挂着。
            // 替换旧菜单时旧菜单的 onClose 已在 open 里先跑完（teardown），新标记不会被它清掉。
            if (opened) {
              gutterMenuSession = session;
              markGutterMenuTarget(session, block.from);
            }
            return true;
          },
        },
      }),
      highlightActiveLineGutter(),
      // 作用行标记字段（change mark-gutter-menu-line-jan01）：随 gutter 一起装卸——gutter 不在场时
      // 没有菜单，也就没有要标的格。字段对象是模块级常量，gutterCompartment 重配时值不丢。
      gutterMenuTargetField,
    ];
  }

  /** 给某个会话设置 / 清除行号菜单作用行标记（change mark-gutter-menu-line-jan01）：只带一个
   *  effect 的事务，不改文档与选区、不滚动、不进撤销史。前台会话经 dispatch 生效（updateListener
   *  回写 state）；关闭时若该会话已退到后台（菜单开着时切了标签）只换代 state——与 reconfigureGutter
   *  同一分流。会话已不属于本实例（被迁到别的 pane）时不动它：那一次迁移的 mousedown 已先关了菜单，
   *  字段随迁移带走的只会是「无标记」。 */
  function markGutterMenuTarget(session: EditorSession, pos: number | null): void {
    const spec = { effects: setGutterMenuTarget.of(pos), annotations: Transaction.addToHistory.of(false) };
    // 清除时字段已空（文档变化那一笔已把它清掉，或 gutter 已卸）就不派发：没有要撤的标记。
    if (pos === null) {
      const current = (session === active ? view.state : session.state).field(gutterMenuTargetField, false);
      if (current === undefined || current.size === 0) return;
    }
    if (session === active) {
      view.dispatch(spec);
    } else if (sessions.includes(session)) {
      session.state = session.state.update(spec).state;
    }
  }

  /** 菜单所属会话的文档变化了（编辑、外部改盘重载、harness 写入；前台与后台路径都调这里）：
   *  关掉复制菜单（change mark-gutter-menu-line-jan01，评审 r1 P3-1 的编排方裁定）。标记已由字段
   *  在同一笔变化里清掉；关菜单放进微任务——调用点可能正处在 CM 的一次更新里，不能同步派发
   *  事务或移动焦点。 */
  function closeGutterMenuOnDocChange(session: EditorSession): void {
    if (gutterMenuSession === null || gutterMenuSession !== session) return;
    gutterMenuSession = null;
    const port = gutterCopy;
    queueMicrotask(() => port?.close());
  }

  /** 行号 gutter 的**在场判据的唯一来源**（REVIEW.md「同一语义两处真源」条——别处 MUST NOT
   *  自行判断）。md 与只读 code 共用它，三个维度合成一次判断（纯函数在 `src/line-numbers.ts`
   *  的 `gutterVisible`）：持久开关 `lineNumbersOn` 常驻、或（`off` 档下）跳转输入条打开期间
   *  临时在场；两者都只在**该 pane 有带路径标签**时成立（change fix-no-tab-empty-state-nov27
   *  ——无标签空态不出行号，⌥G 临时档也不例外）。收起输入条时 `gotoGutterVisible` 先被置回
   *  false，再重配。 */
  function gutterExtensions(): Extension {
    return gutterVisible(paneHasTabs, lineNumbersOn, gotoGutterVisible) ? lineNumberGutterExtensions() : [];
  }

  /** 把 gutter 的在场状态重配到**全部会话**（md 与 code 一视同仁；照 `reconfigureWrap` 的既有
   *  分流：前台 dispatch、后台只换代 state——漏掉后台会做的话，切走再切回会看到上一轮的 gutter）。 */
  function reconfigureGutter(): void {
    for (const session of sessions) {
      const effects = gutterCompartment.reconfigure(gutterExtensions());
      if (session === active) view.dispatch({ effects });
      else session.state = session.state.update({ effects }).state;
    }
  }

  /**
   * 换 mode / 换折行口径时要派发的两个 Compartment 重配（M180）——**两件事必须一起做**：
   * 模式变了，md 专属的 live preview 要跟着换；折行也要跟着重配，因为代码块内容级 class
   * 只在 md 模式有意义（`wrapSpec` 的 mode 分支），只重配模式会让 code → md 切回来的代码块
   * 丢掉那一层。折行值取自应用运行期的 `wrap`（应用级口径下所有会话取值一致，任何一次
   * state 重建都取当前值）。视图层可编辑性装在**模式**这个 Compartment 里（它与模式同批
   * 装载/重配，见 modeExtensions），因此这里随 mode 一起传下去。
   */
  function modeAndWrapEffects(
    mode: EditorMode,
    path: string | undefined,
    editable: boolean,
    structuralReadOnly: boolean,
  ): StateEffect<unknown>[] {
    return [
      modeCompartment.reconfigure(modeExtensions(mode, path, editable, structuralReadOnly)),
      linkSuggestRefresh.of(null),
      wrapCompartment.reconfigure(wrapExtensions(mode, wrap)),
    ];
  }

  /**
   * 会话**基础层**的扩展（收进 `baseCompartment`，见其声明处的 P1-1 说明）：
   *   - `pendingUrlTitleField`：粘贴 URL 取标题的待返回区间，随会话 state 走；
   *   - `changeFilter`：读实例级 `currentEditable` 投影，挡住绕过 DOM 输入路径的程序化 dispatch；
   *   - `updateListener`：前台会话 state 回写 + dirty 判定 + `docChangedListeners` 广播
   *     （再加运行时 appendConfig 扩展的收集）。
   * 后两者都绑**创建它的实例**的闭包，因此每次 adopt 都要用目标实例的 `baseExtensions()` 重配一次
   * ——否则迁移来的会话在目标 pane 被编辑时，回写会落进源实例前台会话（污染）、自身 state 永不
   * 回写（切标签丢编辑 / ⌘S 写陈旧内容）、dirty 永不置位（退出守卫漏判）。修法只在「谁绑闭包」，
   * 逻辑本身与 M149 起逐字相同。
   */
  function baseExtensions(): Extension[] {
    return [
      // 粘贴 URL 取标题的待返回区间（change add-url-paste-title-nov21）：StateField 随会话
      // state 走——切标签后旧请求的区间仍能映射；`setState` 不重建 field，撤销 / 重做也不会
      // 把「哪个区间还等着标题」这条账丢失。纯规则在 `src/paste-url.ts`，这里只装字段。
      pendingUrlTitleField,
      // 兜底防线：editability 已按会话 editable 在视图层拒收输入，changeFilter 再挡住任何
      // 绕过 DOM 输入路径的程序化 dispatch（trustedLoad 标记的装载事务除外）——两处同判据。
      // 判据本体在 `src/change-filter.ts`（DOM-free 叶子模块），单测直接引用同一份实现，不再复刻表达式。
      // 闭包读的是实例级 currentEditable——切标签时必须同步（syncProjection），否则
      // 前台是可编辑会话而投影还停在只读，输入会被错判吞掉（REVIEW.md 「断言等价于子串」条：只翻
      // 视图层会得到「contenteditable 在场但按键被吞」的假可编辑编辑器）。
      EditorState.changeFilter.of((tr) => allowSessionChange(tr, currentEditable)),
      EditorView.updateListener.of((update) => {
        collectAppendedExtensions(update);
        // 前台会话的 state 回写（M149）：装配层与保存链路都按会话读文档全文与选区，
        // 会话对象因此必须始终持有最新那一份（setState 不触发本监听，激活时另写）。
        active.state = update.state;
        // 改动标记状态变了（改动条按钮 / 命令 / 差异归零）：通知装配层重绘 modeline 与标签条。
        if (update.startState.field(changeMarksField, false) !== update.state.field(changeMarksField, false)) {
          notifyChangeMarks(active);
        }
        if (update.docChanged) {
          updateDirty(update.state.doc.toString() !== active.cleanDoc);
          docChangedListeners.forEach((listener) => listener());
          closeGutterMenuOnDocChange(active);
        }
      }),
      // 剪贴板贴图（M416）：装在**基础层**而不是 `sessionState` 的顶层扩展里——它绑实例闭包
      // （`active` / `pasteImagePort`），必须随 `adoptSession` 用目标实例的闭包重配，否则迁移来的
      // 会话会用源实例的前台会话判据（同一形态的缺陷见 changeFilter / updateListener 的 P1-1）。
      //
      // 拦截判据（spec「粘贴触发与引用插入」）：md 模式 + 可编辑 + 确实有 image/* 文件项。
      // 任一不成立即落到下面的降级闸门——默认文本粘贴逐字节不变（降级条款）。
      // 走 DOM 事件层而不是 keymap 的 ⌘V：⌘V 还有菜单路径（M131 菜单命令事件），事件层两条都罩。
      EditorView.domEventHandlers({
        paste: (event, view) => {
          // 有改动标记时只读（change add-external-change-marks-jan01 design §2）：图片粘贴 MUST 在落盘之前拒收。
          // 图片通道的判据只看会话的 editable，而改动标记的只读走 facet、不改 editable——不在这里先挡，
          // `fs_write_attachment` 会先把图片写进 vault，插入事务再被事务层兜底拒掉，留下孤儿附件（评审 F3）。
          // 只读提示由 contentDOM 的 paste 探针给出（同一句、每段一次）。
          if (hasChangeBaseline(view.state)) {
            const items = event.clipboardData?.items;
            if (items !== undefined && items !== null && hasImagePasteItem(items)) {
              event.preventDefault();
              return true;
            }
          }
          if (pasteImagePort !== null) {
            const items = event.clipboardData?.items;
            if (items !== undefined && items !== null) {
              const index = imagePasteItemIndex(active, items);
              const blob = index === null ? null : items[index].getAsFile();
              if (blob !== null) {
                // 图文同板取图（已定 A）：消费事件，阻止 WebKit 默认的文本粘贴。
                event.preventDefault();
                void pasteImage(view, active, blob);
                return true;
              }
            }
          }
          // 降级闸门（change fix-html-only-paste-selection-nov19）：CM 的默认 paste 读
          // `text/plain || text/uri-list`，**取到空串仍走 replaceSelection**——HTML-only /
          // 只有文件项的剪贴板会静默删掉非空选区（finding 20261119-…-html-only-cm-dopaste）。
          // 判据与那条默认语义**同源**（同一组 getData，不另立「哪些 MIME 算文本」的表）：
          //   · 只读会话 `return false`——CM 的 paste 处理器自己按 readOnly 提前返回，语义不变；
          //   · plain / uri-list 任一非空 `return false`——默认粘贴逐字节接管；
          //   · 两者都为空：消费事件并保持**严格空操作**（文档 / 选区 / 撤销栈 / dirty 全不变；
          //     MUST NOT 解析或转换 HTML）。
          if (view.state.readOnly) return false;
          const data = event.clipboardData;
          if (data === null) return false;
          // 粘贴 URL 取标题（change add-url-paste-title-nov21）：只在 **md + 可编辑 + 空选区**
          // 且整段 plain 恰好是一个 http(s) URL 时接管。有选区时放行——CM 的
          // `pasteURLAsLink` 已有「选中文本变链接标签」的语义，本能力不抢它。
          // 图片通道在上方先判；HTML-only / 文件项粘贴不走到这里（plain 为空）。
          if (
            pasteUrlTitlePort !== null &&
            active.mode === "md" &&
            active.editable &&
            view.state.selection.main.empty
          ) {
            const url = pastedHttpUrl(data.getData("text/plain"));
            if (url !== null) {
              event.preventDefault();
              const range = view.state.selection.main;
              const to = range.from + url.length;
              const pending = newPendingUrlTitle(range.from, to, url);
              view.dispatch({
                changes: { from: range.from, to: range.to, insert: url },
                selection: EditorSelection.cursor(to),
                scrollIntoView: true,
                userEvent: "input.paste",
                // 与随后的标题升级分成两个撤销事件（见 fetchPastedUrlTitle 的同款注记）。
                annotations: [isolateHistory.of("full")],
                effects: addPendingUrlTitle.of(pending),
              });
              // 先落地 URL 再异步换标题：网络慢 / 失败时用户看到的仍是原文，不会出现
              // 「粘贴后短暂空白 / 吞文本」。失败路径只撤账，文档不再变。
              void fetchPastedUrlTitle(view, active, pending);
              return true;
            }
          }
          if (data.getData("text/plain") !== "" || data.getData("text/uri-list") !== "") return false;
          event.preventDefault();
          return true;
        },
      }),
    ];
  }

  /**
   * 贴图链路（异步，一次 invoke）：Blob → base64 → 落盘（后端转码 + 内容寻址 + 去重）→ 用返回的
   * `name` 在**dispatch 时的最新选区**插入 `![[name]]`（design §1：插入点取 dispatch 那一刻的
   * 选区，用户在等待期间继续键入也安全）。任一步失败走 `port.toast`——MUST NOT 静默失败、
   * MUST NOT 插入引用留下破图。
   */
  /** 文档装载代数：每次 `reloadSession` 装载（打开 / 同标签换文件 / 外部重载 / 恢复备份）加一。
   *  粘贴落盘期间的异步段按它判「还是不是粘贴时的那份文档」：同一会话对象可被换成别的文件，
   *  A→B→A 回到同路径也是新的装载，只比会话对象或路径都会放过。同文档继续输入不改它。 */
  const docLoadGeneration = new WeakMap<EditorSession, number>();
  const loadGenerationOf = (session: EditorSession): number => docLoadGeneration.get(session) ?? 0;

  async function pasteImage(
    view: EditorView,
    session: EditorSession,
    blob: Blob,
  ): Promise<void> {
    const port = pasteImagePort;
    if (port === null) return;
    const pasteGeneration = loadGenerationOf(session);
    try {
      // 命名只取粘贴瞬间的内容。保留 CodeMirror 不可变快照，不在粘贴热路径复制全文。
      const notePath = session.path;
      const pasteDoc = view.state.doc;
      const pasteRange = view.state.selection.main;
      const namingEnabled = port.semanticNaming?.() ?? false;
      // 第二道：落盘前再判一次只读（改动标记在场 / 会话已不可编辑）——任何绕过 paste 处理器的调用也不落盘。
      if (view.state.readOnly) return;
      const written = await writePastedImage(port, attachmentDirOf(notePath), blob);
      // 落盘期间前台会话可能已换（切标签 / 关标签）：换过就不插——插进别的文档比不插更糟。
      // 图片本身已落盘（内容寻址，重贴即去重命中），不构成「半截状态」。
      // 同一会话被换成别的文件（含 A→B→A）同样不插：以装载代数判，不以光标或路径判。
      if (active !== session || loadGenerationOf(session) !== pasteGeneration) return;
      // 落盘期间选区变成了 cell 矩形 / 跨表格边界（tasks 6.1d 的竞态）：不插，给一句说明；图片文件留作附件。
      if (!view.state.selection.main.empty && selectionShape(view.state).kind !== "linear") {
        tableEditNotice?.(t("D1168"));
        return;
      }
      const range = view.state.selection.main;
      const insertionDoc = view.state.doc;
      const doc = insertionDoc.toString();
      const changes = pastedImageInsertion(doc, range.from, range.to, written.name);
      view.dispatch({
        changes,
        selection: { anchor: changes.from + changes.insert.length },
        userEvent: "input.paste",
      });
      // 语义命名（change add-semantic-image-naming）：**投递即返回**，不 await、不阻塞插入。
      const task = semanticNameTask(written, namingEnabled, {
        notePath,
        ...paragraphContext(pasteDoc === insertionDoc ? doc : pasteDoc.toString(), pasteRange.from, pasteRange.to),
      });
      if (task !== null) port.name?.(task);
    } catch (error) {
      // 文档已换装载：旧文档的失败不报给新文档。
      if (active === session && loadGenerationOf(session) === pasteGeneration) port.toast(error);
    }
  }

  /**
   * 粘贴 URL 取标题的异步段（change add-url-paste-title-nov21）：URL 已经按普通粘贴落地，
   * 这里只做「拿到标题后把这段 URL 原地换成 `[标题](URL)`」。
   *
   * 不满足任何一个前提就**只撤账、不改文档**：失败 / 超时 / 非 2xx / 无标题 → 保留原始 URL；
   * 前台会话已换 → 不往别的文档写；用户在区间内编辑过 → `urlTitleReplacement` 切片对不上，
   * 放弃改写。区间由 StateField 映射，等待期间在别处的键入 / 删除不会让改写落到错的位置。
   */
  async function fetchPastedUrlTitle(
    view: EditorView,
    session: EditorSession,
    pending: PendingUrlTitle,
  ): Promise<void> {
    const port = pasteUrlTitlePort;
    if (port === null) return;
    let title: string | null = null;
    try {
      title = await port.fetchTitle(pending.url);
    } catch {
      title = null;
    }
    // 切标签 / 关标签：不往别的文档写（URL 已经落在那份文档里，保持原样即可）。
    // 响应在 inactive 到达时还必须**撤清那份会话的 pending**——否则这条账会留在后台 state
    // 里永远不消；只换代它的 state，MUST NOT 对当前前台 view 派发。
    if (active !== session) {
      if (isDocSession(session)) {
        const effects = clearPendingUrlTitleEffects(session.state);
        if (effects.length > 0) session.state = session.state.update({ effects }).state;
      }
      return;
    }
    const current = pendingUrlTitles(view.state).find((item) => item.id === pending.id);
    if (current === undefined) return;
    // 组合进行中（含普通段落组合）推迟标题升级（§14.2 (d) / §14.4 G）：立即落地会被下一拍精确 compose 并进同一事件；结算/保存后 flush。
    if (imeCollapseSession(view.state) !== null || view.composing || view.compositionStarted) {
      const list = deferredUrlTitles.get(view) ?? [];
      deferredUrlTitles.set(view, [...list, { id: current.id, title }]);
      return;
    }
    const change = urlTitleReplacement(view.state.doc, current, title);
    if (change === null) {
      view.dispatch({ effects: removePendingUrlTitle.of(pending.id) });
      return;
    }
    view.dispatch({
      changes: change,
      userEvent: "input.paste",
      // 第一次撤销只回退这次标题升级，第二次才回退原粘贴——两次都是用户可理解的稳定状态，
      // 不把异步结果合进粘贴事件（`isolateHistory` 两侧都隔离，避免 500ms 内的历史合并）。
      // appRewrite：异步结果是应用替用户做的改写，cell 矩形上的事务层兜底点名豁免（评审 r1 P1-1 同族）。
      annotations: [isolateHistory.of("full"), appRewrite.of(true)],
      effects: removePendingUrlTitle.of(pending.id),
    });
  }

  /** adopt 时的完整换绑效果（M317 P1-1）：模式 / 折行 / **基础层**三处一起重配到本实例的闭包。
   *  mode 扩展闭包里的全屏端口（`paneIdOfHandle` 捕获源 handle）与基础层闭包（`active` /
   *  `currentEditable`）都**逐实例**——只共享 compartment 的定位 token 不够，内容要换成目标实例
   *  现取的。`state.update({ effects })` 不带 changes ⇒ 不制造撤销事件、不重新解析；history 是
   *  模块级 StateField，reconfigure 不丢撤销栈。 */
  function rebindEffects(
    mode: EditorMode,
    path: string | undefined,
    editable: boolean,
    structuralReadOnly: boolean,
  ): StateEffect<unknown>[] {
    return [
      ...modeAndWrapEffects(mode, path, editable, structuralReadOnly),
      baseCompartment.reconfigure(baseExtensions()),
      linkSuggestCompartment.reconfigure(linkSuggest),
    ];
  }

  /**
   * 一个会话的 EditorState。**每次新建会话都重建一份**（而不是复用同一个 state
   * 对象）：撤销史 / 语法树 / 搜索查询都是 StateField，必须逐会话独立，否则标签之间
   * 会共享一个撤销栈。创建期扩展逐条有据，见下面各段注释。
   */
  function sessionState(
    doc: string,
    path: string | undefined,
    mode: EditorMode,
    editable: boolean,
    settings: WrapSettings,
    structuralReadOnly = false,
  ): EditorState {
    return EditorState.create({
      doc,
      extensions: [
        // 撤销史（M131）：CM history 的线性双栈（done/undone），undo/redo 命令经统一键位层
        // 绑定（keys.ts 的 KEY_BINDINGS）。history() 自带一个 beforeinput 手柄（原生
        // historyUndo/historyRedo 输入类型直接改走 CM 的撤销栈），所以即使有别的路径触发
        // 浏览器原生撤销，落点也仍在这一个栈上，不会出现两套撤销互相打架。
        //
        // 与既有机制的相容口径（逐条对照源码）：
        // - trustedLoad 装载事务带 Transaction.addToHistory.of(false)：不进栈，并把旧事件
        //   映射力竭后丢弃（见 dispatchTrusted 注释）。
        // - changeFilter 不拦撤销：CM 的 undo/redo 事务带 filter:false 绕过变更过滤器，
        //   命令本身也只在 `state.readOnly` 时返回 false——editable-non-md-files 后只有
        //   image/binary 类（不进编辑器）会是 readOnly，文本类会话的撤销照常生效。
        // - dirty 判定不变：仍以文本与 cleanDoc 比较为准，因此撤销回到已保存内容时
        //   dirty 自然收窄为 false（不依赖撤销栈位置，见 updateListener）。
        // - 撤销史**逐会话独立**（M149）：history 是 StateField，每个 state 自带一份栈；
        //   切标签走 view.setState，栈跟着 state 走，切回来仍能撤销。
        history({
          // 会话感知并组（design §14.2 (b)）：IME 收拢会话里的收拢 + 组合回读恒并成一个事件；普通事务保留 329fda90 语义——
          // compose.start 不与之前的普通输入并组，一次 undo 必须回到这段组合之前，而不是连用户刚输入的列表 marker 一起撤掉；
          // 后续 compose 仍由 CM 无条件并组。
          joinToEvent: sessionJoinToEvent,
        }),
        // historyUndo / historyRedo 输入类型的 beforeinput 走 CM history() 自带的 undo/redo（绕过命令层的空步跳过）。
        // 用更高优先级的 beforeinput 手柄把这两个 inputType 也导向 skipEmptyUndo / skipEmptyRedo：
        // 菜单已是自定义项（lib.rs）接 editor.undo/redo，但浏览器原生 / 系统路径仍可能产生这两个 inputType。
        historyUndoRedoGate,
        // 选区自绘（M285，缺陷修复）：`drawSelection()` 让选区与光标由 CM 自己的 state 画在
        // `.cm-selectionLayer` / `.cm-cursorLayer` 上，**不再走浏览器原生选区**。修的是这么一条
        // 真实缺陷（M273 survey 定位，全量报告 test-results/m277/findings.md）：
        // md 的 live preview 在 mouseup 解冻那一拍重建强调段（`**粗体**` 显露）的 DOM，WebKit 没有
        // 把重建出来的那段文字画进选中层 ⇒ 选中跨粗体时粗体段无选中底色（复制内容却是对的，因为
        // 复制走 CM 的 state）。chromium 层渲不出这个洞（4 路径 × 3 主题全绿），所以这条缺陷在
        // 像素门禁下是假绿——判据落在「选区底色的几何由 CM 自己算」这条结构事实上：
        // `tests/visual/scenes/m285-selection-layer.spec.ts`（结构层）与真机场景 64（像素层）。
        // 装在**模式无关的基础层**（md 与 code 同一条路径）：`src/preview/theme.ts` 与
        // `baseTheme` 里的 `.cm-selectionBackground` 规则此前是「声明了没有消费者」的存量
        // （REVIEW.md 「声明了却没有消费者」条），装上之后它们才是选中底色的真源；`::selection` 那条退成
        // 原生路径的兜底（drawSelection 会把自己范围内的原生选区底色置为透明）。
        // 副作用（须知）：光标也交给 CM 画（`.cm-cursor`，原生 caret 被置为 transparent），
        // 与原生 caret 的形态略有差别；`src/table-fullscreen.ts` 的快照拒绝表里那两条选择器
        // 从「纯防御」变成「真拦得住」。
        // 选区层按模式分（ADR 0009，change propose-table-selection-shape-dec09 tasks 3.1）：基础层只留
        // drawSelection 的光标层与原生选区隐藏；选区层由 modeCompartment 装——code 模式是 CM 自己的
        // 选区层，md 模式是按形状绘制的同名层（src/selection-paint.ts）。
        DRAW_SELECTION_BASE,
        compositionSelectionPresentation,
        EditorView.theme({ ".cm-gutters-before": { border: "none" } }),
        // 文件内搜索（M139）：官方 search 能力 + 本项目的搜索 panel（src/search.ts）。
        // 装在**模式无关**的基础层：md 与 code 两种模式都能查（code 只读，panel 里也没有替换
        // 这类会改文档的控件）。panel 的 Compartment 之外落点也意味着模式热切换（装载时的
        // reconfigure）不会把它连带重建——面板与查询跨文件保留，与编辑器行为一致。
        lumirSearch(),
        // 摘录跳回高亮（M344，change add-harness-quote-cards design §5 瞬态纪律）：借用
        // pending-tint 语义的 ~1.4s 瞬态装饰，范围经 setQuoteFlash 效果设置 / 清除——零常驻
        // 装饰。装在模式无关的基础层，md / code 同一条路径。
        quoteFlashExtension,
        // 导航行高亮（change add-path-line-target-highlight-nov02）：`Decoration.line` 行装饰，
        // 范围经 setLineHighlight 效果设置 / 清除。同样装在模式无关的基础层，md / code 与只读
        // 会话都生效；生命周期（计时 / 替换 / 切标签 / 关闭会话）归本模块的会话内核。
        lineHighlightExtension,
        // 外部改动标记（change add-external-change-marks-jan01）：基准 / 差异 / 只读 / 改动条随会话 state 走，
        // md 与 code 模式共用；装在模式无关层，模式热切换不重建它（基准因此跨模式重配保留）。
        changeMarks(),
        modeCompartment.of(modeExtensions(mode, path, editable, structuralReadOnly)),
        // 基础层（changeFilter + updateListener）：绑实例闭包，收进模块级共享的 baseCompartment，
        // 由 adoptSession 用目标实例的闭包重配（见 baseExtensions / rebindEffects 的 P1-1 说明）。
        baseCompartment.of(baseExtensions()),
        linkSuggestCompartment.of(linkSuggest),
        // 折行口径（M180）：正文行（`lineWrapping`）与代码块行（内容级 class）两层的装配点。
        // 值取应用运行期的折行状态——新会话因此从**当前应用态**起步，而不是配置默认
        //（配置只是启动时喂进来的初值）：这正是 D1「应用级」与初稿「标签页级」的关键差异。
        wrapCompartment.of(wrapExtensions(mode, settings)),
        // 运行时追加的扩展（见 appendedExtensions）：不带上的话，用 appendConfig 装的
        // 监听器（当前是 src/toc.ts 的大纲指示段）会在切到新会话后静默失效。
        ...appendedExtensions,
      ],
    });
  }

  function makeSession(
    doc: string,
    path: string | undefined,
    mode: EditorMode,
    loaded = true,
    external = false,
  ): EditorSession {
    // 可编辑性按文件类裁决（唯一判据在 attachments.ts 的 isEditablePath）：无路径是**空工作区
    // 占位会话**（change make-no-tab-empty-workspace-nov28）——MUST NOT 可编辑、MUST NOT 产生
    // dirty，structurally read-only 从创建点就成立；有路径时 md/code/text 可编辑，
    // image/binary 不可（它们不进编辑器）。vault 外只读会话（external）**恒不可编辑**——
    // 三处重算共用这一个表达式（design §5.2）。
    const emptyWorkspace = path === undefined;
    const editable = !external && !emptyWorkspace && isEditablePath(path);
    return {
      id: ++sessionSerial,
      kind: "doc",
      state: sessionState(doc, path, mode, editable, wrap, emptyWorkspace),
      path,
      loaded,
      mode,
      editable,
      structuralReadOnly: emptyWorkspace,
      external,
      cleanDoc: doc,
      dirty: false,
      scroll: undefined,
    };
  }

  /**
   * 图片会话的**共享哨兵空状态**（M629，design §1.2）：本实例一份、全部图片会话共用。
   *
   * 三条理由：
   *  - **MUST NOT 留上一份文档的状态**：图片成为前台时 `view.setState` 必须换成一份空状态，
   *    否则任何读 `view.state` 的命令（⌘S 的 `contentOf` 尤其）都会作用在上一份文档上；
   *  - 共享（每实例一份而非每标签一份）省掉重复构造，也保证它**永不被写入**——没有 dispatch
   *    会落到它上面（`editable === false` 在视图层与 changeFilter 两层拒收），因此可以跨图片
   *    会话复用同一对象；
   *  - 按 `code` 档构造：不装 live preview、不解析 Markdown，内容恒空。
   *
   * 它不是全局单例：`sessionState` 里的基础层（changeFilter / updateListener）绑**本实例**的
   * 闭包，跨实例共享会让图片会话的输入 / dirty 判定落到别人的前台会话上。
   */
  let imageSentinel: EditorState | null = null;
  function imageSentinelState(): EditorState {
    imageSentinel ??= sessionState("", undefined, "code", false, wrap);
    return imageSentinel;
  }

  /** 建一个图片会话（不激活、不装载字节，见 EditorHandle.createImageSession 的契约）。
   *  取值全部在构造点定死：图片会话是**结构性只读**，运行期不会再变（editable / dirty /
   *  mode 都没有改判路径）。 */
  function makeImageSession(path: string, loaded: boolean): EditorSession {
    return {
      id: ++sessionSerial,
      kind: "image",
      state: imageSentinelState(),
      path,
      loaded,
      mode: "image",
      editable: false,
      structuralReadOnly: false,
      external: false,
      cleanDoc: "",
      dirty: false,
      scroll: undefined,
    };
  }

  // 启动时的会话：**空工作区占位会话**（无文件上下文、结构性只读）。它也是标签栏不显示的
  // 那一个——只承载「还没有打开任何文件」这个状态（M851：不再预置演示文档——首屏把内部注解 /
  // 错误占位 / 中英混排的伪文档当正文，既不真实也误导；change make-no-tab-empty-workspace-nov28
  // 起它不再可编辑）。
  const initialSession = makeSession("", undefined, initialMode);
  sessions.push(initialSession);
  active = initialSession;
  const view = new EditorView({ state: active.state, parent });

  /** 滚动信号的订阅者：外层与 Markdown nowrap 的 contentDOM 共用原生 scroll 通知；
   *  inner 滚动额外让 CM 测量与自绘图层失效，再进入既有捕获/防抖链。 */
  const scrollListeners = new Set<() => void>();
  const notifyScroll = () => {
    for (const listener of scrollListeners) listener();
  };
  view.scrollDOM.addEventListener("scroll", notifyScroll);
  view.contentDOM.addEventListener("scroll", () => {
    view.requestMeasure();
    syncMarkdownScrollportLayers(view);
    notifyScroll();
  });

  // ---------------------------------------------------------------------------
  // 外部只读会话的「编辑尝试」探针（change quick-open-file-oct23 的 D2 追加裁决 ③：
  // 尝试编辑**不生效并给一次性提示**）。
  //
  // 为什么必须有这条探针：结构性只读在视图层摘掉 contenteditable、`changeFilter` 再兜底，
  // 键入 / 粘贴 / 拖入都不会产生任何文档变更——没有反馈时用户看到的是「打了没反应」，
  // 与「键位丢了 / 界面卡了」不可区分。提示的**内容与呈现**归装配层（它才有提示出口），
  // 本层只负责「发生了一次编辑尝试」与「每会话只报一次」。
  //
  // 为什么挂在 DOM 事件而不是 changeFilter：被拒的 transaction 在 `changeFilter` 里能看见，
  // 但视图层先一步摘掉了 contenteditable ⇒ 大多数键入**根本到不了** dispatch（没有 DOM 变更
  // 就没有 transaction），只有 DOM 入口能覆盖全部路径。挂点选 contentDOM（不是 window）：
  // 它只在本 pane 的正文区被聚焦时收到事件，多 pane / composer / 浮层里的按键不会误报。
  // 事件本身一律不消费、不 preventDefault——只读语义已经由视图层与 changeFilter 决定，
  // 这条探针 MUST NOT 改变任何输入行为。
  let externalEditGuard: ((session: EditorSession) => void) | null = null;
  /** 已提示过的外部会话（每会话一次；`WeakSet` 不拖住已关闭的会话对象）。 */
  const externalEditHinted = new WeakSet<EditorSession>();

  function reportExternalEditAttempt(): void {
    if (externalEditGuard === null) return;
    const session = active;
    if (!isDocSession(session) || session.external !== true) return;
    if (externalEditHinted.has(session)) return;
    externalEditHinted.add(session);
    externalEditGuard(session);
  }

  view.contentDOM.addEventListener("keydown", (event) => {
    // 打字键（无修饰键的可打印字符；Shift 仍属打字——与键位层的 `isTypingKey` 同口径）与
    // 三个纯粹「改动文档」的命名键。方向键 / Tab / 翻页键不算编辑尝试（它们是导航）。
    const typing = event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey;
    const editing = event.key === "Enter" || event.key === "Backspace" || event.key === "Delete";
    if (typing || editing) reportExternalEditAttempt();
  });
  view.contentDOM.addEventListener("paste", () => reportExternalEditAttempt());
  view.contentDOM.addEventListener("drop", () => reportExternalEditAttempt());

  // 有改动标记时的「编辑尝试」探针（change add-external-change-marks-jan01 design §2）：与上面外部只读会话
  // 的探针同一形态——只读由 change-marks 的 facet 与 changeFilter 决定，这里只报「发生了一次编辑尝试」。
  // 去重按「一段有标记期间」：记住提示时的基准对象，基准换了（看过了之后再被改）即是新的一段。
  let changeMarkEditGuard: ((session: EditorSession) => void) | null = null;
  const changeMarkHinted = new WeakMap<EditorSession, unknown>();
  function reportChangeMarkEditAttempt(): void {
    if (changeMarkEditGuard === null) return;
    const session = active;
    if (!isDocSession(session)) return;
    const baseline = changeBaselineOf(view.state);
    if (baseline === null || changeMarkHinted.get(session) === baseline) return;
    changeMarkHinted.set(session, baseline);
    changeMarkEditGuard(session);
  }
  view.contentDOM.addEventListener("keydown", (event) => {
    const typing = event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey;
    const editing = event.key === "Enter" || event.key === "Backspace" || event.key === "Delete";
    if (typing || editing) reportChangeMarkEditAttempt();
  });
  view.contentDOM.addEventListener("paste", () => reportChangeMarkEditAttempt());
  view.contentDOM.addEventListener("drop", () => reportChangeMarkEditAttempt());
  view.contentDOM.addEventListener("compositionstart", () => reportChangeMarkEditAttempt());

  // 统一键位层（keys.ts）的编辑器侧命令实现：每条只读 view 当前状态并自行 dispatch。
  // 全部返回 void——命中即已消费，分发器统一吞掉默认行为（命中但无事可做，例如历史
  // 为空的 ⌘Z，也必须吞掉，否则原生 contenteditable 撤销会插手 CM 管理的文档）。
  //
  // 轨道 D 的 widget 命令（M132）：实现在 livePreview.ts，在此与内核命令同一个记录里
  // 装配——统一表的每条绑定都必须有归属实现，分组只表达「谁提供实现」。取成局部常量是为了
  // 让 cursor 命令能按焦点分派到其中两条（M795，见各自条目）。
  const widget = widgetCommands(view);
  /** 块级横滚容器的焦点分支：容器自身持焦、且这次按键是 ←/→ 时，归容器的横向滚动。
   *  只认方向键——⌃F / ⌃B 与箭头共用同一条命令，但容器持焦时的 ⌃F/⌃B 仍按既有语义移光标
   *  （M795 只改方向键的可见行为，MUST NOT 顺带改 Emacs 键的语义）。 */
  const widgetScrollEvent = (event: KeyboardEvent | undefined): boolean =>
    event !== undefined &&
    (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
    isWidgetKeyTarget(event);
  const commands: Record<EditorCommandId, CommandRunner> = {
    ...widget,
    // 块级复制（M277，change block-copy-affordance 的裁决点 5）：命中判据取自语法树与表格
    // 模型（livePreview 的 blockCopyTarget，MUST NOT 读 DOM），复制动作经装配层注入的口子
    // ——内容切片、剪贴板写入与 toast 全在装配层（`src/main.ts`），这里只做「命中哪一块」。
    // 未接线（纯桩 / 维护性调用）时命中也不动作：能力没装配是结构性表现。
    "block.copy": () => {
      const range = blockCopyTarget(view);
      if (range === null) return;
      blockCopy?.copy(range);
    },
    // 块级横滚容器的焦点入口（M474，`⌃⌥S`）：实现在 livePreview.ts（与 `block.copy` 同一个
    // 模块——「块级横滚容器」这个概念的归属地），这里只做装配。命中即已消费：caret 不在块内
    // 或该块没有容器时静默无操作，键位层统一吞掉默认行为（不用 commandGate 做前置门——
    // 门的作用是「不命中就放行给原生路径」，而 ⌃⌥S 没有原生含义可放行）。
    "editor.focus-block-scroll": () => {
      focusBlockScroll(view);
    },
    "editor.cursor-up": (event) => {
      if (moveLinkSuggestion(view, -1, event)) return;
      collapseCellShapeForMove(view, "other");
      moveCaretVertically(view, false);
    },
    "editor.cursor-down": (event) => {
      if (moveLinkSuggestion(view, 1, event)) return;
      collapseCellShapeForMove(view, "other");
      moveCaretVertically(view, true);
    },
    "editor.cursor-forward": (event) => {
      // 块级横滚容器自身持焦时，→ 归容器的横向滚动（M795）：←/→ 与 ⌃F/⌃B 共用这条命令，
      // 而一个 token 只能有一条绑定，容器分支只能在这里按焦点分派（判据与 Home/End 的
      // `when` 共用 keys.ts 的 isWidgetKeyTarget）。
      if (widgetScrollEvent(event)) {
        widget["editor.widget-scroll-right"](event);
        return;
      }
      if (collapseCellShapeForMove(view, "forward")) return;
      moveCaretHorizontally(view, true);
    },
    "editor.cursor-backward": (event) => {
      if (widgetScrollEvent(event)) {
        widget["editor.widget-scroll-left"](event);
        return;
      }
      if (collapseCellShapeForMove(view, "backward")) return;
      moveCaretHorizontally(view, false);
    },
    "editor.line-start": () => {
      collapseCellShapeForMove(view, "other");
      moveCaretToLineStart(view);
    },
    "editor.line-end": () => {
      collapseCellShapeForMove(view, "other");
      moveCaretToLineEnd(view);
    },
    "editor.select-all": () => {
      view.dispatch({ selection: { anchor: 0, head: view.state.doc.length }, userEvent: "select" });
    },
    "editor.undo": () => {
      skipEmptyUndo(view);
    },
    "editor.redo": () => {
      skipEmptyRedo(view);
    },
    // M132：Emacs 编辑键（删除 / 转置 / kill-yank / 翻屏 / 重定位 / keyboard-quit）
    "editor.delete-char-forward": () => {
      deleteCharForward(view);
    },
    "editor.delete-char-backward": () => {
      deleteBackwardChain(view);
    },
    "editor.transpose-chars": () => {
      transposeChars(view);
    },
    "editor.delete-word-forward": () => {
      deleteWordForward(view);
    },
    "editor.delete-word-backward": () => {
      deleteWordBackward(view);
    },
    "editor.kill-line": () => {
      killLine(view);
    },
    "editor.yank": () => {
      yank(view);
    },
    "editor.keyboard-quit": () => {
      // 统一导航合同：⌃G 先让栈顶的非 pane 层收口（候选类打开时焦点在编辑器里，⌃G 命中本命令而不是
      // 窗口兜底——先关候选、不折叠选区；关完后的下一次 ⌃G 才折叠选区）。判据只有一处：层栈。
      if (escapeRouter.quitTop()) return;
      keyboardQuit(view);
    },
    "editor.scroll-page-down": () => {
      scrollPage(view, true);
    },
    "editor.scroll-page-up": () => {
      scrollPage(view, false);
    },
    "editor.recenter": () => {
      recenter(view);
    },
    // M132：shift-extend 扩选
    "editor.extend-char-forward": () => {
      extendInTableAware(view, true, "char");
    },
    "editor.extend-char-backward": () => {
      extendInTableAware(view, false, "char");
    },
    "editor.extend-line-down": () => {
      extendVertically(view, true);
    },
    "editor.extend-line-up": () => {
      extendVertically(view, false);
    },
    "editor.extend-line-start": () => {
      extendToLineBoundaryTableAware(view, false);
    },
    "editor.extend-line-end": () => {
      extendToLineBoundaryTableAware(view, true);
    },
    "editor.extend-word-forward": () => {
      extendInTableAware(view, true, "word");
    },
    "editor.extend-word-backward": () => {
      extendInTableAware(view, false, "word");
    },
    // change propose-table-selection-shape-dec09：⇧ 方向键在 grid 表格行里的四条命令（命中条件在 main.ts 的
    // commandGate：head 所在行是矩形且未降级的 grid 表格行；不命中时分发器不消费、交回原生）。落点与
    // ⌃⇧F / ⌃⇧B / ⌃⇧N / ⌃⇧P 同一份实现。
    "editor.table-extend-forward": () => {
      extendInTableAware(view, true, "char");
    },
    "editor.table-extend-backward": () => {
      extendInTableAware(view, false, "char");
    },
    "editor.table-extend-down": () => {
      extendVertically(view, true);
    },
    "editor.table-extend-up": () => {
      extendVertically(view, false);
    },
    // M239：列表行缩进 / 凸排（change list-tab-indent；行模型见 change
    // rework-list-tab-line-model-nov27）。判定与 changes 由纯函数
    // `listIndentChange` 给出（见其上方注释段），这里只做 readOnly 提前返回与单次 dispatch。
    "editor.list-indent": () => {
      applyListIndent(view, "indent");
    },
    "editor.list-outdent": () => {
      applyListIndent(view, "outdent");
    },
    // M281：按行号跳转（change goto-line-command）。命令只做一件事——把「当前行号 + 总行数」
    // 交给注入的输入条（`src/goto-line.ts`）；确认后的落点由 `jumpToLine` 承担（它复用既有
    // `revealLine` 的落点与滚动，见那边的说明）。零文档改动：这里不 dispatch 任何事务。
    // 输入条开着期间前台会话被换掉（切标签 / 外部打开请求置换）时由装配层在唯一同步点
    // （`syncActiveDocument`）收起它且不跳转——落点行号只对打开时那份文档有意义。
    "editor.goto-line": () => {
      if (gotoLinePrompt === null) return;
      // 真正空工作区（无路径占位会话）没有行可跳：不打开输入条（change
      // make-no-tab-empty-workspace-nov28）。有路径文档——含 vault 外只读 / 尚未装载等
      // 异常会话——行为不变；本门 MUST NOT 扩到它们。
      if (active.path === undefined) return;
      gotoLinePrompt.open(view.state.doc.lineAt(view.state.selection.main.head).number, view.state.doc.lines);
    },
  };

  // ---------------------------------------------------------------------------
  // 会话操作（M149）：切标签 = 换 state，不重建 view、不重新解析文档
  // ---------------------------------------------------------------------------

  /** 把前台会话的可编辑性投影给创建期闭包（见 currentEditable 声明处）。装载与激活都必须
   *  调用它——漏掉一处就会出现「前台是 A 会话、闭包按 B 判」的错判。 */
  function syncProjection(): void {
    currentEditable = active.editable;
  }

  /**
   * 以 frontmatter 开头的 md 文档的初始光标（合同 C3，change cursor-visibility-oct23）：
   * 放到块之后第一条可见正文行。纯 state 运算（无 view、无渲染中间态），装载路径用。
   *
   * 只在选区停在块起点（装载复位的 0 = `fm.from`）时生效；无正文行时不动——widget 正常
   * 渲染 properties 盒，编辑器获得焦点时由 `normalizeFrontmatterCaret` 接管（C3 的聚焦支）。
   */
  function initialCaretState(state: EditorState): EditorState {
    const fm = detectFrontmatter(state.doc);
    if (!fm || state.selection.main.head !== fm.from) return state;
    const body = firstBodyLineStart(state.doc, fm);
    if (body === null) return state;
    return state.update({ selection: { anchor: body } }).state;
  }

  /**
   * 前台装载之后的同一口径（openFile 的 dispatchTrusted 之后调用）：有正文行 → 正文首行；
   * 无正文行且编辑器已聚焦 → 按 C3 显露源码；未聚焦则不动（widget 正常渲染）。
   *
   * 不靠 focus 事件：openFile 常在「编辑器已聚焦」时发生（切文件），focus 不会再触发一次。
   */
  function normalizeInitialCaret(): void {
    const fm = view.state.field(frontmatterBlockField, false);
    if (!fm || view.state.selection.main.head !== fm.from) return;
    const body = firstBodyLineStart(view.state.doc, fm);
    if (body !== null) {
      view.dispatch({ selection: { anchor: body } });
      return;
    }
    if (view.hasFocus) normalizeFrontmatterCaret(view);
  }

  /**
   * 装载事务：整篇替换 + 复位选区，不进撤销史（口径见 dispatchTrusted 的注释）。
   *
   * 走事务派生新 state 而不是 `EditorState.create`，是为了让装载**继承原 state 的
   * 其余字段**——搜索面板的查询与开合状态是 StateField，新建 state 会把它们丢掉，
   * 而「打开新文件后面板与查询仍在」是 M139 以来的既有行为（见 src/search.ts 的
   * panel 注释）。后台会话的重载同理，只是派生完不往 view 上派发。
   */
  function loadedState(
    state: EditorState,
    doc: string,
    mode: EditorMode,
    path: string | undefined,
    editable: boolean,
    structuralReadOnly: boolean,
  ): EditorState {
    const next = state.update({
      changes: { from: 0, to: state.doc.length, insert: doc },
      selection: { anchor: 0 },
      // 模式（含视图层可编辑性）与折行两个 Compartment 一起重配（M180）：装载可能把会话
      // 从 md 换成 code，代码块内容级 class 的有无取决于 mode，只重配模式会留下它。
      // 整篇重载同时撤清取标题 pending：旧区间锚在一份已被替换的正文上，没有可升级的语义。
      effects: [...modeAndWrapEffects(mode, path, editable, structuralReadOnly), ...clearPendingUrlTitleEffects(state)],
      annotations: [trustedLoad.of(true), Transaction.addToHistory.of(false)],
    }).state;
    // C3：初始光标放到 frontmatter 之后的第一条正文行（md 专属；code 模式没有 properties
    // 渲染面，选区 0 就是正常的文档起点）。
    return mode === "md" ? initialCaretState(next) : next;
  }

  /** 激活会话本体：换 state + 恢复该会话的滚动位置 + 同步模式/可编辑性上下文。 */
  function activate(session: EditorSession): void {
    if (session === active) return;
    // 切标签即离开当前文档：行高亮是「刚才跳到哪」的瞬态提示，装饰存在 state 里，不带它走就
    // 会在切回时原样复现——在这里先清（change add-path-line-target-highlight-nov02）。
    clearLineHighlight();
    // 离开前把滚动位置记回前台会话：滚动不在 state 里。CM 快照负责纵向锚，
    // 旁边的 x 记录当前真实横向 scrollport；恢复时先走 CM 快照，再写回 inner/outer x。
    // 直接写 scrollDOM.scrollTop 会被 CM 的滚动锚点维护逻辑改掉（M149 实测差 242px）。
    //
    // 图片会话不存快照（M629）：它的 `scroll` 恒 undefined（图片没有「上次读到哪里」），
    // 且哨兵空状态里没有可锚的文档位置——给空文档记一份再「恢复」没有语义。
    if (isDocSession(active)) active.scroll = { snapshot: view.scrollSnapshot(), x: horizontalScrollLeft(view) };
    // 切走即取消（change add-url-paste-title-nov21 的 spec 语义）：离开会话时撤清它的取标题
    // pending。此后即使标题响应在切回之前到达，也没有可升级的区间——切走再切回不会补写。
    // 放在 `clearLineHighlight` 之后：那条路径可能派发视图事务并经 updateListener 回写
    // `active.state`，先清会被它用旧 state 覆盖。这里只换代旧会话的 state，不向即将被
    // 换掉的 view 派发。
    if (isDocSession(active)) {
      const effects = clearPendingUrlTitleEffects(active.state);
      if (effects.length > 0) active.state = active.state.update({ effects }).state;
    }
    closeLinkSuggestion(view);
    // 组合中切标签（§14.2 切标签结束条件）：先结算旧会话的收拢会话，否则 (a)(b)(d) 挂在旧 state 上、切回来仍生效。
    // WebKit 通常在 blur 时已提交 marked text、回读已落地，直接按结果判；组合仍进行（程序化切标签、无 blur）时放弃会话、不判定。
    // 切走即取消（url-paste spec）：推迟的标题升级一并丢弃，切回 MUST NOT 补写。
    deferredUrlTitles.delete(view);
    if (imeCollapseSession(view.state) !== null) {
      if (view.compositionStarted) {
        logImeCollapseDiagnostic("切标签时组合仍进行，放弃会话"); // i18n-exempt: log
        view.dispatch({ effects: closeImeCollapseSession.of(null) });
      } else {
        settleImeCollapse(view);
      }
    }
    active = session;
    syncProjection();
    readyPath = session.path;
    // 成为前台即「看到了」：标签空心圈消失（正文标记保留到「看过了」，design §6）。
    if (unseenChangeSessions.delete(session)) notifyChangeMarks(session);
    // 壳态（内容未装载）不取 mtime：那是每标签一次的 IPC，而壳的正文本来就没有可标注的
    // doc-meta（M283）；装载时 `reloadSession` 会补上，随后前台重建装饰时缓存已就位。
    // 图片会话同样不取：它没有正文装饰，字节装载走查看面（装配层）。
    // vault 外只读会话也不取（design §5.2）：绝对路径走 vault 内校验必然被拒。
    if (isDocSession(session) && session.loaded && !session.external) ensureMtime(session.path);
    // 在途的 paint 事件作废：它属于刚切走的那个会话。
    ++readySerial;
    // 只换 state——撤销史 / 语法树 / 选区 / 搜索查询都在 state 里跟着走，不重新解析。
    // setState 不能在 update 进行中调用（CM 会抛），本函数只在命令层与装配层的
    // 事件回调里调用，都不在 update 内。
    //
    // 图片会话换到**哨兵空状态**（M629，design §1.3）：MUST NOT 留着上一份文档的状态——
    // 否则任何读 `view.state` 的命令都会作用在上一份文档上，⌘S 尤其危险。
    view.setState(isDocSession(session) ? session.state : imageSentinelState());
    // 恢复该会话的滚动位置。没有快照（新建会话）时不干预：新装载的文档由
    // reloadSession 复位到篇首，空工作区占位会话本来就在篇首。
    if (session.scroll !== undefined) {
      const { snapshot, x } = session.scroll;
      view.dispatch({ effects: snapshot });
      requestAnimationFrame(() => writeHorizontalScrollLeft(view, x));
    }
    collapseDomSelectionIfBlurred();
    // C3（change cursor-visibility-oct23）：切到「装载时未被聚焦、只有 frontmatter」的后台
    // 会话不会再触发 focus 事件——已聚焦状态下换 state 后补一刀边界光标规范化。code 模式
    // 没有检测场，normalizer 自然 no-op。只改选区，不碰滚动（上面的快照恢复优先）。
    if (view.hasFocus) normalizeFrontmatterCaret(view);
    if (pendingReady.has(session)) {
      readyRequestId = pendingReady.get(session);
      pendingReady.delete(session);
      duringViewportTransition(() => {
        view.scrollDOM.scrollTop = 0;
        view.scrollDOM.scrollLeft = 0;
        view.contentDOM.scrollLeft = 0;
      });
      emitReady("source-ready");
      emitReady("decoration-ready");
      emitReady("frontmatter-ready");
      schedulePaint(readySerial);
    }
  }

  /**
   * 把折行口径重配到**全部会话**（M180 应用级口径的唯一写入路径）。
   *
   * 前台会话经 dispatch 生效（updateListener 把新 state 回写 session.state）；后台会话只换代
   * 它的 state，不碰 view——与 reloadSession 的既有分岔同形。「全部会话同步」是应用级的定义，
   * 不是可选优化：漏掉后台会话，切回去的标签页会显示旧口径。
   */
  function reconfigureWrap(): void {
    for (const session of sessions) {
      // 图片会话没有文本面（哨兵空状态里没有可折行的正文），翻折行口径对它无可观测效果；
      // 跳过而不是给 `wrapExtensions` 喂 "image"（它只接受 EditorMode）。
      if (!isDocSession(session)) continue;
      const effects = wrapCompartment.reconfigure(wrapExtensions(textModeOf(session.mode), wrap));
      if (session === active) view.dispatch({ effects });
      else session.state = session.state.update({ effects }).state;
    }
  }

  /**
   * 排版口径的**唯一写入路径**（change typography-and-zoom）：配置加载与三条步进命令共用。
   * 写 documentElement 上的 `--editor-*`（字体族只在配置了才写，见 src/typography.ts），随后
   * 请求一次重测量——「CSS 换了而 CM 没重测」的表现是坐标与画面错位（M103 / M110 缺陷族同
   * 形态）。实测（change 的 design §4-1）：`documentElement` 上的变量变化会唤醒 lists.ts 的既有
   * 观察者、CM 也会在一个渲染帧内跟上，但那条兜底只在「文档含列表」时存在；显式请求让这条
   * 正确性不依赖某个消费者恰好在场。后台会话各自持有 state 而没有 view——它们不需要立即测
   *（切回前台时 CM 自己会测），与 reloadSession 的既有分岔同形。
   */
  function applyTypographySettings(next: TypographySettings): readonly string[] {
    typography = { ...next };
    baseFontSize = next.fontSize;
    const result = writeTypography(typography);
    view.requestMeasure();
    keepCaretVisible();
    return result.warnings;
  }

  /**
   * 阅读栏宽的**唯一写入路径**（M228，change content-width-drag）：启动装配（配置值）与
   * 栏宽拖拽（每帧 live，D4）共用。三步同 design §2.3：写 `--layout-doc-measure` token
   *（documentElement，与 applyTypography 同落点）→ 显式 `view.requestMeasure()`（CSS 变量
   * 变化不触发 CM 的 ResizeObserver——它只观察 scrollDOM；不请求就是 M103/M110 同族的
   * 「坐标与画面错位」）→ 光标行保持可见（收窄会把光标行推出视口，与字号放大同形）。
   * 值没变直接返回（拖拽到界后继续拖不触发无谓的样式重算与重测量）。
   * 不改写文档、不进撤销栈、不碰 dirty。
   */
  function setContentWidth(width: number): void {
    const next = clampContentWidth(width);
    if (next === contentWidth) return;
    contentWidth = next;
    document.documentElement.style.setProperty(CONTENT_WIDTH_TOKEN, `${next}px`);
    view.requestMeasure();
    keepCaretVisible();
  }

  /**
   * 施加排版后把光标行保持在视口内（spec 的「改字号后光标仍可见」）。
   *
   * 字号变大会把光标行推到当前视口以下（实测：光标在可见区最下一行时按四档放大，行被推出
   * 视口——滚动位置由 CM 的锚点维护，不跟着光标走）。`y: "nearest"` 只滚**最小必要距离**，
   * 光标本来就在视口内时是 no-op，因此不会出现「按一下字号整屏跳走 / 跳到篇首」。
   * 传 SelectionRange 而不是裸 pos 是 M118 的既有口径（assoc 取可见侧，否则测量可能退化成
   * 全零 rect 把整窗内容拉偏）。
   */
  function keepCaretVisible(): void {
    view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main, { y: "nearest" }) });
  }

  /**
   * 字号步进一档（`up` / `down`）或回到配置字号（`reset`）。到界后**无变化、无提示、不报错**：
   * 值没变就不写样式、不请求重测量（避免无意义的样式重算与重测量），但仍返回当前缩放比——
   * 装配层每次按键都拿它同步两个内容面（M627）。只动字号，字体族不参与步进（没有「下一档
   * 字体」这种语义）。
   */
  function textScale(direction: TextScaleDirection): number {
    const current = typography.fontSize;
    const next = direction === "reset" ? baseFontSize : nextFontSize(current, direction);
    if (next === current) return textScaleRatio(current, baseFontSize);
    typography = { ...typography, fontSize: next };
    writeTypography(typography);
    view.requestMeasure();
    keepCaretVisible();
    return textScaleRatio(next, baseFontSize);
  }

  /** 应用运行期折行口径的写入路径（M180）：配置加载与两条 toggle 命令共用，只传要改的轴。 */
  function setWrap(next: Partial<WrapSettings>): void {
    const merged: WrapSettings = {
      lineWrap: next.lineWrap ?? wrap.lineWrap,
      codeBlockWrap: next.codeBlockWrap ?? wrap.codeBlockWrap,
      codeModeLineWrap: next.codeModeLineWrap ?? wrap.codeModeLineWrap,
    };
    if (
      merged.lineWrap === wrap.lineWrap &&
      merged.codeBlockWrap === wrap.codeBlockWrap &&
      merged.codeModeLineWrap === wrap.codeModeLineWrap
    ) {
      return;
    }
    wrap = merged;
    reconfigureWrap();
  }

  /** 1-based 行号 → 行首落点 + 居中滚动的**唯一实现**（M281 抽出）：公共面 `revealLine`
   *  （wikilink 锚点跳转）与 goto-line 的确认路径（`jumpToLine`）共用同一份算式——MUST NOT
   *  各写一套（REVIEW.md 「同一语义两处真源」条：同一语义两处真源即漂移）。越界在这里钳制（`1..doc.lines`），
   *  因此调用方不必自己判界。
   *
   *  **捕获让位窗口**（change harness-path-link，阅读位置合同 CL-2）：行跳转是应用自己推动
   *  视口，滚动事件落在视口动作的中间态上，不得被阅读位置的捕获侧记录。窗口在下一帧关闭
   *  （边界由写回落地定义，不用时长量）——与 `focusPreservingReadingPosition` 同一开窗器。 */
  function revealLineAt(line: number): void {
    duringViewportTransition(() => {
      view.dispatch(revealLineSpec(line, view.state.doc));
    });
  }

  /** 按**会话**清除行高亮装饰：前台走 dispatch（updateListener 顺手回写 state），后台直接换代
   *  它的 state（与 reconfigureWrap / reloadSession 的既有分岔同形），已关闭 / 已 reset 的会话
   *  跳过（state 已作废，派发会落到别人的 state 上）。 */
  function clearSessionLineHighlight(session: EditorSession): void {
    if (!sessions.includes(session)) return;
    if (session === active) {
      view.dispatch({ effects: setLineHighlight.of(null) });
      return;
    }
    session.state = session.state.update({ effects: setLineHighlight.of(null) }).state;
  }

  /** 清掉当前行高亮并停表（切标签 / 关闭会话 / reset 用）。 */
  function clearLineHighlight(): void {
    if (lineHighlightTimer !== null) {
      clearTimeout(lineHighlightTimer);
      lineHighlightTimer = null;
    }
    const session = lineHighlightSession;
    lineHighlightSession = null;
    if (session !== null) clearSessionLineHighlight(session);
  }

  /** 给闭区间行加瞬态高亮（`EditorHandle.highlightLineRange` 的实现）。
   *
   *  重复点击：先清旧计时器再设新装饰，消退计时从这一次重新起算（装饰本身的整块替换由
   *  StateField 的值语义保证，不叠加）。效果只带 effects、不带 changes / selection ⇒ 不进
   *  撤销栈、不触发 docChanged、dirty 不变（spec「高亮不改正文、不进撤销栈、不碰 dirty」）。
   *  越界钳制与 2000 行上限在 `lineHighlightRanges` 里（行装饰的唯一构造点）。 */
  function highlightLineRange(from: number, to: number): void {
    if (lineHighlightTimer !== null) {
      clearTimeout(lineHighlightTimer);
      lineHighlightTimer = null;
    }
    const previous = lineHighlightSession;
    if (previous !== null && previous !== active) clearSessionLineHighlight(previous);
    lineHighlightSession = active;
    view.dispatch({ effects: setLineHighlight.of({ from, to }) });
    lineHighlightTimer = setTimeout(() => {
      lineHighlightTimer = null;
      const session = lineHighlightSession;
      lineHighlightSession = null;
      if (session !== null) clearSessionLineHighlight(session);
    }, NAVIGATION_HIGHLIGHT_MS);
  }

  return {
    view,
    commands,
    setMode(mode: EditorMode) {
      // 显式切换即新的配置默认基线；即便与当前模式相同也要锚定（当前模式
      // 可能是上一个文件经装载漂移来的）。
      defaultMode = mode;
      // 前台是图片会话（M629）：配置默认模式只对**文本**会话有意义——MUST NOT 把它写进
      // 图片会话的 `mode`（那会把 "image" 改判成 md/code，modeline 与命令层的排除判据随之失准）。
      // 基线已锚定，之后新建 / 装载的文本会话照常取它。
      if (!isDocSession(active)) return;
      if (mode === active.mode) return;
      active.mode = mode;
      syncProjection();
      // 模式（含视图层可编辑性）与折行一起重配：代码块内容级 class 只在 md 模式有意义
      //（见 modeAndWrapEffects）。可编辑性不随模式漂移，取会话上那一份（active.editable）。
      view.dispatch({ effects: modeAndWrapEffects(mode, active.path, active.editable, active.structuralReadOnly) });
      if (mode !== "md") closeLinkSuggestion(view);
      // C3（change cursor-visibility-oct23）：切到 md 之后若编辑器仍聚焦，边界光标会显形
      //（code 模式下没有 frontmatter 检测场，normalizer 自然 no-op）。
      if (view.hasFocus) normalizeFrontmatterCaret(view);
    },
    mode: () => active.mode,
    setWrap,
    wrapSettings: () => ({ ...wrap }),
    setAutoIndent(next: boolean) {
      autoIndent = next;
    },
    toggleLineWrap() {
      // M247（change code-mode-line-wrap）：正文行的折行按**前台会话的模式**翻对应轴——md →
      // `lineWrap`、code → `codeModeLineWrap`。为什么不做「只翻 lineWrap」：code 模式的正文行
      // 已只读 `codeModeLineWrap`，只翻 `lineWrap` 会让这条命令在 code 模式下按了没反应
      // （keymap-commands 的「配置绑定后真的能触发」要求「立即变化、不是无反应」）。三个轴仍是
      // 应用运行期的一份值（D1），翻转对**该模式的全部会话**同步生效（含后台标签页）。
      setWrap(
        active.mode === "md"
          ? { lineWrap: !wrap.lineWrap }
          : { codeModeLineWrap: !wrap.codeModeLineWrap },
      );
    },
    toggleCodeBlockWrap() {
      setWrap({ codeBlockWrap: !wrap.codeBlockWrap });
    },
    applyTypography: applyTypographySettings,
    typographySettings: () => ({ ...typography }),
    syncRuntimeTypography(settings: TypographySettings) {
      typography = { ...settings };
      // token 是全局的（documentElement），别的实例已经写过；这里只补实例记账与重测量。
      view.requestMeasure();
    },
    textScale,
    setContentWidth,
    contentWidth: () => contentWidth,
    onReady(listener: EditorReadyListener) {
      readyListeners.add(listener);
      return () => readyListeners.delete(listener);
    },
    createSession() {
      // 空文档起步：路径与内容都由随后的 reloadSession 补上——装载走事务派生，会话因此
      // 能继承搜索面板一类的 StateField 状态（新建 state 会把它们丢掉）。
      const session = makeSession("", undefined, defaultMode);
      sessions.push(session);
      return session;
    },
    createShellSession(path: string) {
      // 壳：路径与模式就位、内容为空（`loaded === false`）。**不取 mtime**——那是每标签一次的
      // IPC，按需装载的价值正落在「不给未访问的标签付这笔钱」；`reloadSession` 会在内容装载时补。
      const session = makeSession("", path, modeForPath(path, defaultMode), false);
      sessions.push(session);
      return session;
    },
    createExternalSession(path: string) {
      // vault 外只读会话（change quick-open-file-oct23 的 §5.2）：与壳同形，但 `external`
      // 定死为真（可编辑性因此恒假）。字节读取在装配层（ADR 0002 §3）。
      const session = makeSession("", path, modeForPath(path, defaultMode), false, true);
      sessions.push(session);
      return session;
    },
    createImageSession(path: string, loaded = false) {
      // 图片会话（M629）：不建文本壳、不读字节、不激活（契约见 EditorHandle）。
      const session = makeImageSession(path, loaded);
      sessions.push(session);
      return session;
    },
    setSessionLoaded(session: EditorSession, loaded: boolean) {
      // 幂等；不属于本实例的会话忽略（防御性——调用方按会话对象传）。
      if (session.loaded === loaded || !sessions.includes(session)) return;
      session.loaded = loaded;
    },
    setExternalEditGuard(guard) {
      externalEditGuard = guard;
    },
    reloadSession(session: EditorSession, doc: string, path: string | undefined, requestId?: number, deferReady = false) {
      // 图片会话没有可装载的文本：字节装载走查看面（装配层），MUST NOT 经本条把一份
      // 「空文本」装进图片会话——那会把它变成一份可被 ⌘S 写回的空文档（design §1.2 的红线）。
      if (!isDocSession(session)) return;
      // 改动标记（change add-external-change-marks-jan01 design §1）：只有外部改动的自动重载
      // （reloadSessionExternally）保留基准；打开别的文件、恢复备份、放弃我的修改、应用自己的改写
      // （改名对账后的磁盘重载）都不是「外部改动」，一律清除，否则它们会以差异的形式出现在正文里。
      if (!externalReloadInFlight) {
        const marked = session === active ? view.state : session.state;
        if (hasChangeBaseline(marked)) {
          if (session === active) view.dispatch({ effects: clearChangeBaseline.of(null) });
          else session.state = session.state.update({ effects: clearChangeBaseline.of(null) }).state;
          unseenChangeSessions.delete(session);
          notifyChangeMarks(session);
        }
      }
      const mode = modeForPath(path, defaultMode);
      // 可编辑性按文件类（与 mode 正交，唯一判据 isEditablePath）：path 一换就要一起改，
      // 否则会话会停在上一份文件的编辑性上。无路径（防御性：空工作区占位会话）恒不可编辑，
      // vault 外只读会话恒不可编辑——三处重算的同一表达式（design §5.2）。
      const emptyWorkspace = path === undefined;
      const editable = !session.external && !emptyWorkspace && isEditablePath(path);
      docLoadGeneration.set(session, loadGenerationOf(session) + 1);
      session.path = path;
      session.mode = mode;
      session.editable = editable;
      // 有路径文档装载 / 恢复备份后退出结构性只读（change make-no-tab-empty-workspace-nov28）；
      // 无路径仍按空工作区裁决。装配层的同一同步点随后会再算一次（幂等）。MUST NOT 让上一帧
      // 的空态标记留到有内容的文档上——那会隐藏一个本应可见的可编辑光标。
      session.structuralReadOnly = emptyWorkspace;
      // 内容进来了（壳会话的「填充」这一步也走这里，M283）：`loaded` 置真之后按需装载不再触发。
      session.loaded = true;
      session.cleanDoc = doc;
      // 装载 = 磁盘内容以这次为准（打开 / 外部重载 / 恢复备份）：mtime 缓存一律废掉重取。
      // vault 外只读会话不取 mtime（design §5.2 的「逐项不参与」表）：它的路径是绝对路径，
      // `fs_file_mtime` 走 vault 内校验必然被拒——每标签一次的必然失败 IPC 没有意义。
      if (path !== undefined && !session.external) {
        mtimeCache.delete(path);
        ensureMtime(path);
      }
      // 内容整篇换掉：旧的滚动快照锚在一份已经不存在的正文上，作废。
      session.scroll = undefined;
      if (session !== active) {
        // 后台会话只换代 state，不碰正在显示另一篇文档的 view。内部文档若由「先装载、再激活」
        // 路径显式选择 deferReady，则在首次成为前台时补齐一次 ready 与篇首视口；外部变更自动
        // 重载、恢复备份和外部只读文档维持既有语义，不在后台发事件。
        session.state = loadedState(session.state, doc, mode, path, editable, session.structuralReadOnly);
        closeGutterMenuOnDocChange(session);
        setSessionDirty(session, false);
        if (deferReady) pendingReady.set(session, requestId);
        return;
      }
      pendingReady.delete(session);
      closeLinkSuggestion(view);
      readyPath = path;
      readyRequestId = requestId;
      const serial = ++readySerial;
      syncProjection();
      // 视口那两步（换文档 + 复位到篇首）都包在捕获让位窗口里（M286）：装载复位是**应用自己
      // 推动**的位移，中间态（`scrollTop = 0`）会在滚动容器上派发一次滚动事件，而目标位置由
      // 调用方紧随其后的 `readingPositions.restoreFor` 经 CM 的测量周期施加（openFile 与外部
      // 重载同序）。窗口的边界与理由见 src/scroll-position-view.ts 的 `duringViewportTransition`。
      duringViewportTransition(() => {
        dispatchTrusted({
          changes: { from: 0, to: view.state.doc.length, insert: doc },
          // 显式复位选区与滚动（M110 真实桌面缺陷排查）：替换整篇文档后 CM 会把
          // 旧选区映射进新文档、滚动位置也继承上一篇——新文件应从文档起点开始。
          // 滚动复位用直接赋值而非 scrollIntoView 效果：后者带 scrollMargin，文档
          // 溢出视口时会把 pos 0 对齐到视口顶而主动下滚，页首 padding 被顶出画。
          selection: { anchor: 0 },
          effects: [...modeAndWrapEffects(mode, path, editable, session.structuralReadOnly), ...clearPendingUrlTitleEffects(view.state)],
        });
        // 新装载的文档从篇首开始：这里用直接赋值而不是 scrollIntoView 效果（M110 真实
        // 桌面缺陷排查）——后者带 scrollMargin，文档溢出视口时会把 pos 0 对齐到视口顶而
        // 主动下滚，页首 padding 被顶出画。
        view.scrollDOM.scrollTop = 0;
        view.scrollDOM.scrollLeft = 0;
        view.contentDOM.scrollLeft = 0;
      });
      updateDirty(false);
      collapseDomSelectionIfBlurred();
      // C3（change cursor-visibility-oct23）：装载事务把选区复位到 0，有 frontmatter 时 0 就是
      // 块边界。放到正文首行（无正文行时视聚焦态显露源码）。必须在装载事务之后单独一步——
      // 它是 selection-only 事务，不碰文档字节（ADR 0003 §3）。
      normalizeInitialCaret();
      emitReady("source-ready");
      emitReady("decoration-ready");
      emitReady("frontmatter-ready");
      schedulePaint(serial);
    },
    reloadSessionExternally(session: EditorSession, doc: string, path: string, requestId?: number) {
      if (!isDocSession(session)) return false;
      const before = session === active ? view.state : session.state;
      const previous = before.doc;
      // 上限（design §3）：重载前后任一份超上限就不建基准；已有基准时一并清掉（基准本身在上限内，但
      // 对超限文档算差异会越过性能合同）。
      const limited = !withinChangeMarkLimit(doc) || previous.length > CHANGE_MARK_LIMIT_BYTES ||
        !withinChangeMarkLimit(previous.toString());
      const effect = limited ? clearChangeBaseline.of(null) : setChangeBaseline.of(previous);
      // 基准先落进 state（装载事务之前），随后的装载事务按它算差异。
      if (session === active) view.dispatch({ effects: effect });
      else session.state = session.state.update({ effects: effect }).state;
      externalReloadInFlight = true;
      try {
        this.reloadSession(session, doc, path, requestId);
      } finally {
        externalReloadInFlight = false;
      }
      const state = session === active ? view.state : session.state;
      const marked = hasChangeBaseline(state);
      if (marked && session !== active) unseenChangeSessions.add(session);
      if (!marked) unseenChangeSessions.delete(session);
      notifyChangeMarks(session);
      return marked;
    },
    changeMarkCount(session: EditorSession) {
      if (!isDocSession(session)) return 0;
      return changeMarkCount(session === active ? view.state : session.state);
    },
    hasUnseenChanges: (session: EditorSession) => unseenChangeSessions.has(session),
    jumpToChange: (direction: 1 | -1) => isDocSession(active) && jumpToChange(view, direction),
    markChangesSeen() {
      if (!isDocSession(active) || !markChangesSeen(view)) return false;
      notifyChangeMarks(active);
      return true;
    },
    clearChangeMarks(session: EditorSession) {
      if (!isDocSession(session)) return;
      const state = session === active ? view.state : session.state;
      if (!hasChangeBaseline(state)) return;
      if (session === active) view.dispatch({ effects: clearChangeBaseline.of(null) });
      else session.state = session.state.update({ effects: clearChangeBaseline.of(null) }).state;
      unseenChangeSessions.delete(session);
      notifyChangeMarks(session);
    },
    setChangeMarkEditGuard(guard) {
      changeMarkEditGuard = guard;
    },
    onChangeMarks(listener) {
      changeMarkListeners.add(listener);
      return () => changeMarkListeners.delete(listener);
    },
    applySessionChanges(session, changes) {
      if (!sessions.includes(session) || changes.length === 0) return false;
      const specs = changes.map((change) => ({
        from: change.from,
        to: change.to,
        insert: change.insert,
      }));
      if (session === active) {
        const before = view.state.doc;
        // 改名对账不记撤销史（design §14 R2-P2-3）：⌘Z 绝不能撤掉与磁盘已改名保持一致的内存改写。
        view.dispatch({ changes: specs, userEvent: "input.rewrite", annotations: [appRewrite.of(true), Transaction.addToHistory.of(false)] });
        return view.state.doc !== before;
      }
      // 后台会话：只换代它的 state（与 reloadSession / remapSessionPaths 的既有分岔同形）。
      const update = session.state.update({ changes: specs, userEvent: "input.rewrite", annotations: [appRewrite.of(true), Transaction.addToHistory.of(false)] });
      if (!update.docChanged) return false;
      session.state = update.state;
      closeGutterMenuOnDocChange(session);
      setSessionDirty(session, update.state.doc.toString() !== session.cleanDoc);
      return true;
    },
    flushDeferredUrlTitle() {
      // 会话仍活跃时不 flush：标题升级（appRewrite 不带 addToHistory:false）会被 field 当外来改文档放弃会话。
      if (imeCollapseSession(view.state) === null) flushDeferredUrlTitles(view);
    },
    remapSessionPaths(from, to) {
      // 菜单发起的重命名（M244，裁决点 5）：**只改路径**，不碰内容 / 选区 / 滚动 / dirty
      // ——改名不改字节，磁盘 revision 基准因此依旧有效（CAS 不失效）。路径是若干旁路状态的
      // 键：mtimeCache 在这里（旧键废掉、新键重取）；**保存链路那份键在它自己的表里**，
      // 这里改不到——返回路径对交给装配层调 save-controller 的 `noteRenamed` 去迁
      //（r1 评审 P2-2：不迁会让新路径落到「未登记磁盘版本」的不可保存态、旧路径的备份成孤儿）。
      const remapped: SessionPathRemap[] = [];
      for (const session of sessions) {
        const path = session.path;
        if (path === undefined) continue;
        const next = remapPathAfterRename(path, from, to);
        if (next === undefined) continue;
        remapped.push({ from: path, to: next });
        mtimeCache.delete(path);
        session.path = next;
        // 图片会话（M629）：只改路径。它没有文本面——mode / editable / mtime / 装饰一律不涉及；
        // 查看面的字节按新路径重读由装配层的同步点判据（路径变了就重装）承担。
        if (!isDocSession(session)) continue;
        // 扩展名可能变了（a.md → a.txt）：mode 与可编辑性按新路径重裁，内容不动。
        // vault 外只读会话同样收敛到同一表达式（它的路径是绝对路径，改名链路本就不会命中它，
        // 这条判据是防线而不是活路径，design §5.2）。
        const mode = modeForPath(next, defaultMode);
        const editable = !session.external && isEditablePath(next);
        const modeChanged = mode !== session.mode || editable !== session.editable;
        session.mode = mode;
        session.editable = editable;
        if (!session.external) {
          mtimeCache.delete(next);
          ensureMtime(next);
        }
        // 前台会话经 dispatch 生效（updateListener 把新 state 回写 session.state），
        // 后台会话只换代它的 state——与 reconfigureWrap / reloadSession 的既有分岔同形。
        // 路径进装饰层的基准（previewContext.currentFilePath 活读 active.path）与
        // doc-meta 查表（fileMtime），因此前台必须重建一次装饰，哪怕模式没变。
        if (session === active) {
          readyPath = next;
          syncProjection();
          view.dispatch({
            effects: [
              ...(modeChanged ? modeAndWrapEffects(mode, next, editable, session.structuralReadOnly) : []),
              previewRefresh.of(null),
            ],
          });
        } else if (modeChanged) {
          session.state = session.state.update({
            effects: modeAndWrapEffects(mode, next, editable, session.structuralReadOnly),
          }).state;
        }
      }
      return remapped;
    },
    setSessionEditable(session, editable, structuralReadOnly = false) {
      // 幂等：装配层在唯一的同步点上每次重算（稳态下绝大多数调用在这里早退）。
      // 两个维度一起比较——structuralReadOnly 从真翻假（打开文档 / tips 撤下）时
      // editable 可能仍为 false（例如落到一份 vault 外只读文档），只比 editable 会漏掉
      // 光标标记的翻面。
      if (session.editable === editable && session.structuralReadOnly === structuralReadOnly) return;
      if (!sessions.includes(session)) return; // 防御性：不属于本实例的会话忽略
      // vault 外只读会话是**结构性只读**（change quick-open-file-oct23 的 D2）：可编辑性在
      // 创建点定死，运行期没有改判路径（本入口只服务空工作区 / 首启 tips 的结构性只读）。
      if (session.external) return;
      // 图片会话是**结构性只读**（M629）：editable 恒 false，运行期没有改判路径，
      // 也没有可重配的文本面。这里守住而不是让下面喂 "image" 给 modeAndWrapEffects。
      if (!isDocSession(session)) return;
      session.editable = editable;
      session.structuralReadOnly = structuralReadOnly;
      // 视图层与 dispatch 层**同判据一起翻**（changeFilter 读的 currentEditable 是前台会话的
      // 投影）：只翻视图层会得到「contenteditable 在场但按键在 dispatch 层被吞」的假可编辑
      // 编辑器（反例注释在 modeExtensions 与 baseExtensions）。可编辑性装在 mode 那个
      // Compartment 里，所以复用 modeAndWrapEffects（折行随同重配，幂等）。
      const effects = modeAndWrapEffects(
        textModeOf(session.mode),
        session.path,
        editable,
        structuralReadOnly,
      );
      if (session === active) {
        syncProjection();
        view.dispatch({ effects });
      } else {
        // 后台会话只换代它的 state，不碰 view——与 reloadSession / remapSessionPaths 的分岔同形。
        session.state = session.state.update({ effects }).state;
      }
    },
    activateSession(session: EditorSession) {
      activate(session);
    },
    activeSession: () => active,
    sessions: () => sessions,
    sessionForPath(path: string) {
      return sessions.find((session) => session.path === path);
    },
    closeSession(session: EditorSession) {
      const index = sessions.indexOf(session);
      if (index < 0) return;
      // 关掉的若是持有行高亮的会话，先清装饰与计时器（关闭后它的 state 不再被任何 view 显示，
      // 但计时器仍会到点——不清会留下一个指向已作废会话的悬挂回调）。
      if (lineHighlightSession === session) clearLineHighlight();
      sessions.splice(index, 1);
      if (session !== active) return;
      // 关掉的是前台会话：激活右邻，没有右邻则左邻（浏览器 / VS Code 同口径）。
      const neighbour = sessions[index] ?? sessions[index - 1];
      if (neighbour !== undefined) {
        activate(neighbour);
        return;
      }
      // 最后一个也关了——回到空工作区占位会话（标签栏随之隐藏）。
      const blank = makeSession("", undefined, defaultMode);
      sessions.push(blank);
      activate(blank);
    },
    adoptSession(session: EditorSession) {
      // 跨实例接管（M317 4.1 + r1 评审 P1-1）：五个 Compartment 已提为模块级共享，因此**原
      // state 对象整体迁入**（撤销史 / 语法树 / 选区 / 搜索查询等全部 StateField 随 state 走，
      // MUST NOT 重建——重建会清空撤销栈，与 design §6 冲突），随后用本实例的闭包**换绑**
      // 模式 / 折行 / 基础层 / wikilink 候选四处扩展：迁入的 state 带的仍是源实例的闭包，不回写就会让迁移会话
      // 在目标 pane 的编辑落到源实例前台会话（污染 + 丢编辑 + dirty 漏判，P1-1 的后果链）。
      // `state.update({ effects })` 不带 changes ⇒ 不制造撤销事件、不重新解析；history 是模块级
      // StateField，reconfigure 不丢撤销栈。
      if (!isDocSession(session)) {
        // 图片会话（M629）：哨兵空状态绑的是**源实例**的闭包（changeFilter / updateListener），
        // 迁进本实例后要换成本实例那一份。它没有可保留的文本状态，因此直接取本实例的哨兵状态
        // ——比 rebind 一份共享哨兵更干净（同一实例的全部图片会话仍共用同一个 state 对象）。
        session.state = imageSentinelState();
        sessions.push(session);
        return;
      }
      session.state = session.state.update({
        effects: rebindEffects(textModeOf(session.mode), session.path, session.editable, session.structuralReadOnly),
      }).state;
      sessions.push(session);
    },
    markCleanOf(path: string, content: string) {
      const session = sessions.find((s) => s.path === path);
      if (session === undefined) return;
      // dirty 基准推到已落盘的那份内容；此后若又改了，dirty 自然重新变 true
      // （保存期间用户继续输入的情形——不把「保存时的快照」当成文档已干净）。
      session.cleanDoc = content;
      setSessionDirty(session, session.state.doc.toString() !== content);
      // 保存落盘 = mtime 已变：废掉重取，doc-meta 的「修改于」随即刷新。
      mtimeCache.delete(path);
      ensureMtime(path);
    },
    reset() {
      ++readySerial;
      readyPath = undefined;
      readyRequestId = undefined;
      // 行高亮的装饰随会话作废；计时器与持有者先清，避免悬挂回调指向已丢弃的 state。
      clearLineHighlight();
      closeLinkSuggestion(view);
      // 全部会话作废，只留一个空工作区占位会话（vault 切换 / 关闭）。旧会话对象随 GC 回收。
      sessions.length = 0;
      // mtime 缓存按路径索引，vault 换了同 rel 路径指向别的文件——随会话一起作废。
      mtimeCache.clear();
      mtimeInflight.clear();
      const blank = makeSession("", undefined, defaultMode);
      sessions.push(blank);
      activate(blank);
      updateDirty(false);
    },
    isDirty: () => active.dirty,
    onDirty(listener) { dirtyListeners.add(listener); return () => dirtyListeners.delete(listener); },
    onSessionDirty(listener) {
      sessionDirtyListeners.add(listener);
      return () => sessionDirtyListeners.delete(listener);
    },
    onDocChanged(listener) { docChangedListeners.add(listener); return () => docChangedListeners.delete(listener); },
    setAttachmentProvider(next: AttachmentProvider) {
      provider = next;
      // doc/viewport 均未变化，派发专用 effect 强制装饰层重建（只重建前台会话的；
      // 后台会话切回来时由 CM 重建 ViewPlugin 装饰，口径见 EditorSession 的说明）。
      view.dispatch({ effects: previewRefresh.of(null) });
    },
    setWikilinkResolver(next: WikilinkResolver | null) {
      wikilinkResolver = next;
      view.dispatch({ effects: previewRefresh.of(null) });
    },
    setLinkSuggestFiles(next: () => readonly string[]) {
      linkSuggestFiles = next;
      view.dispatch({ effects: linkSuggestRefresh.of(null) });
    },
    setLightbox(next: ImageLightbox | null) {
      lightbox = next;
      // 装饰层在构建期读这个口子（widget 的双击接线），注入后必须重建一次——否则注入前
      // 已渲染出来的图片不会获得双击路径。
      view.dispatch({ effects: previewRefresh.of(null) });
    },
    collectImages: (state: EditorState, from: number, to: number) =>
      collectImageRefs(state, from, to, previewContext),
    setTableFullscreen(next: TableFullscreen | null) {
      tableFullscreen = next;
      // 同 setLightbox：装饰层在构建期读这个口子（表格全屏触发钮的点击接线），注入后重建一次。
      view.dispatch({ effects: previewRefresh.of(null) });
    },
    setCodeBlockFullscreen(next: CodeBlockFullscreenPort | null) {
      codeBlockFullscreen = next;
      // 同 setTableFullscreen：代码块放大触发钮的点击接线在构建期读这个口子。
      view.dispatch({ effects: previewRefresh.of(null) });
    },
    setBlockCopy(next: { copy(range: BlockCopyRange): void } | null) {
      blockCopy = next;
      // 同 setTableFullscreen：复制触发钮的点击接线在构建期读这个口子。
      view.dispatch({ effects: previewRefresh.of(null) });
    },
    setPasteImagePort(port) {
      // 口令在 DOM 事件处理器执行时才读（不是装饰层构建期读），注入**不**派发 previewRefresh
      // ——与 setGotoLinePrompt 同一形态。
      pasteImagePort = port;
    },
    setPasteUrlTitlePort(port) {
      // 同 setPasteImagePort：paste 处理器执行时才读，注入不重建装饰。
      pasteUrlTitlePort = port;
    },
    setGotoLinePrompt(next: GotoLinePromptPort | null) {
      // **不**派发 previewRefresh（与上面几个注入点的差别）：这个口子在命令执行时才被读
      // （`editor.goto-line` 的闭包），不参与任何装饰构建，注入不改变已渲染的任何东西。
      gotoLinePrompt = next;
    },
    setGutterCopy(port) {
      // 同 setGotoLinePrompt：右键处理器在 DOM 事件执行时才读这个口子，注入不需要重建 gutter
      //（重建会扰动滚动 / 阅读位置，见 setLineNumbers 的同款理由）。
      gutterCopy = port;
    },
    setLineNumbers(on: boolean) {
      // 值没变就**什么都不做**：启动装配喂的若就是默认 `off`（最常见的情况），这条路径
      // MUST NOT 派发任何事务——compartment 的 reconfigure 会让 CM 把 state 标成 reconfigured 并
      // 触发一次全量重测量，那会扰动同一拍里的滚动 / 阅读位置恢复（视觉套件里滚动类用例对这类
      // 扰动敏感：实测 m132 的 ⌥V 翻屏在整轮跑里因一次启动期重测落在中途而读到 scrollTop=8）。
      if (on === lineNumbersOn) return;
      lineNumbersOn = on;
      // 真正切换时才重配，并立即生效到**全部会话、两种模式**（新建会话在 sessionState 里直接
      // 读当前值，因此也天然跟上；后台会话经 `session.state.update` 换新 state）。
      reconfigureGutter();
    },
    setPaneHasTabs(hasTabs: boolean) {
      // 幂等：稳态下装配层每个同步点都会重算一次，值没变时 MUST NOT 派发事务
      //（reconfigure 会让 CM 全量重测量，扰动滚动 / 阅读位置，理由同 setLineNumbers）。
      if (paneHasTabs === hasTabs) return;
      paneHasTabs = hasTabs;
      // 与开关切换共用同一条重配路径：全部会话、两种模式一起翻；⌥G 的临时 gutter
      // 也读这个实例值，因此无标签时同样被压掉（见 gutterExtensions）。
      reconfigureGutter();
    },
    setGotoLineGutterVisible(visible: boolean) {
      // 赋值 MUST 发生在任何「按常驻开关提前 return」之前：`gotoGutterVisible` 记录的是
      // 「输入条当前是否开着」，与持久开关无关——顺序写反会让两个交叉态各错一个方向
      //（`on → ⌥G → 切 off` 会错误卸掉正在用的临时 gutter；`off → ⌥G → 切 on → 收起输入条`
      // 会错误保留一个已经不存在的输入条对应的标志）。
      if (gotoGutterVisible === visible) return;
      gotoGutterVisible = visible;
      // `on` 档下 gutter 的在场与这个标志无关 ⇒ 只在 `off` 档才需要重配
      //（避免每次开 / 关输入条都白走一趟 dispatch 与一次 DOM 写入）。
      if (lineNumbersOn) return;
      reconfigureGutter();
    },
    focusPreservingReadingPosition() {
      // 三段实现（取位置 → 聚焦 → 写回）在 src/scroll-position-view.ts：M280 起它不再是 facade
      // 私有物——src/toc.ts / src/search.ts / src/preview/livePreview.ts 那几条同样「以
      // `view.focus()` 交还焦点」的路径手里只有裸 EditorView，统一走同一份实现（REVIEW.md 「同一语义两处真源」条）。
      focusPreservingReadingPosition(view);
    },
    refreshPreview() {
      view.dispatch({ effects: previewRefresh.of(null) });
    },
    revealLine(line: number) {
      revealLineAt(line);
    },
    highlightLineRange(from: number, to: number) {
      highlightLineRange(from, to);
    },
    jumpToLine(line: number) {
      // goto-line 的确认路径（M281）：**先把焦点交还编辑器再落点**——输入条收起后若焦点还在
      // 浮层（或已经落到 body），只 dispatch 选区不会让 caret 可见，后续按键也不会落回文本
      // 上下文。落点与滚动复用同一份 `revealLineAt`（MUST NOT 另写一套算式，REVIEW.md 「同一语义两处真源」条）。
      view.focus();
      revealLineAt(line);
    },
    readScrollPosition(): ScrollPosition | null {
      return readScrollPosition(view);
    },
    applyLoadedScrollPosition(position: ScrollPosition) {
      applyLoadedScrollPosition(view, position);
    },
    applyScrollPosition(position: ScrollPosition) {
      applyScrollPosition(view, position);
    },
    onScroll(listener: () => void) {
      scrollListeners.add(listener);
      return () => void scrollListeners.delete(listener);
    },
  };
}
