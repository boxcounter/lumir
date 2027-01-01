// src/change-marks.ts — 外部改动标记（change add-external-change-marks-jan01）。
//
// 打开中的文件被外部改动并自动重载后，把「用户上次看到的版本」（基准）与当前文档的差异标在正文里。
// 基准、差异块、跳转焦点都住在会话 state 的一个 StateField 里：随会话 state 走（后台标签同样成立），
// 关标签 / 切 vault / 退出时随 state 一起丢弃——基准只在内存（design §1）。
//
// 为什么不用 `@codemirror/merge` 的 `unifiedMergeView`（tasks 1.1 探针，design §4）：它把删除块以 block widget
// 插在删除处，落在表格 grid（BlockWrapper）里时删除文字变成了表格的一列，整块渲染被拆散；它的行装饰也会
// 伸进表格行。这里只用它的公开 `Chunk.build`（内部即 `presentableDiff`），落点按整块区域自己避让。
//
// 有标记时只读（design §2）：本字段有基准即经 `Prec.highest` 的 editable / readOnly / aria-readonly 三个
// facet 把视图层翻成只读；事务层兜底是 `src/change-filter.ts` 的 `allowMarkedChange`，两层同判据（「基准在场」）。
// 基准清除后这几个 facet 不再贡献值，会话原本的可编辑性（modeExtensions）随即生效，不需要重配 Compartment。
//
// 纪律：标记只是装饰（ADR 0003 §3）——不改 doc、不进撤销史、不让会话 dirty；删除 widget 的文字不在文档里，
// 因此不可被光标进入、不进复制 / 保存 / 文件内搜索。

import { Chunk } from "@codemirror/merge";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, Prec, StateEffect, StateField } from "@codemirror/state";
import type { Extension, Range, Text, Transaction } from "@codemirror/state";
import { Decoration, EditorView, RectangleMarker, WidgetType, layer, showPanel } from "@codemirror/view";
import type { DecorationSet, LayerMarker, Panel, ViewUpdate } from "@codemirror/view";
import { appRewrite, trustedLoad } from "./editor-annotations";
import { allowMarkedChange } from "./change-filter";
import { detectFrontmatter } from "./preview/frontmatter";
import { documentMathSpans } from "./preview/math-lex";
import { OPAQUE_BLOCK_NODES } from "./preview/block-nodes";
import { t, tPlural } from "./copy";
import { focusPreservingReadingPosition } from "./scroll-position-view";

/** 基准上限（UTF-8 字节，design §3）：文档或基准超过它就不建立基准，照旧给「已自动重载」提示。
 *  读数见 tasks 1.2（证据在 .local/missions/external-change-marks-jan01/perf/）。 */
export const CHANGE_MARK_LIMIT_BYTES = 512 * 1024;

/** 差异算法的预算：只给 `timeout`（超时 `@codemirror/merge` 自己退回快速但粗的算法，DiffConfig）。
 *  不给 `scanLimit`：实测 512 KiB 文档里 20 处分散改动在 `scanLimit: 500` 下被并成 1 个覆盖全文的差异块
 *  （整篇标绿），不限时为 21 块、中位 30ms（tasks 1.2 读数）。比较只在外部重载后算一次，不在按键路径里。 */
const DIFF_CONFIG = { timeout: 200 };

/** 文本的 UTF-8 字节数（不分配缓冲：逐码元累加）。 */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

/** 一份文本是否在基准上限之内。 */
export function withinChangeMarkLimit(text: string): boolean {
  return text.length <= CHANGE_MARK_LIMIT_BYTES && utf8Length(text) <= CHANGE_MARK_LIMIT_BYTES;
}

/** 设置基准（已有基准时不动，design §1 表第二行）。值是重载前的文档。 */
export const setChangeBaseline = StateEffect.define<Text>();
/** 清除基准（看过了 / 外部删除 / 超上限）。 */
export const clearChangeBaseline = StateEffect.define<null>();
/** 跳转焦点落到第几处改动。 */
const setChangeFocus = StateEffect.define<number | null>();

export interface ChangeMarksValue {
  /** 整块区域（按当前文档算一次；跳转只换焦点时复用，不重走语法树与公式扫描，评审 F8）。 */
  readonly regions: readonly BlockRegion[];
  /** 比较基准；null = 没有标记。 */
  readonly baseline: Text | null;
  /** 基准与当前文档之间的差异块（按当前文档位置升序）。 */
  readonly chunks: readonly Chunk[];
  /** 跳转焦点所在的差异块序号。 */
  readonly focus: number | null;
  readonly decorations: DecorationSet;
  /** 底色层要画的行段（当前文档位置，行首 / 行尾闭区间）：新加的行与整块标记的块。 */
  readonly bands: readonly Band[];
}

/** 底色层的一段：`ins` = 新加的行，`block` = 整块标记（表格 / 代码块 / 公式块 / frontmatter）。 */
export interface Band {
  readonly from: number;
  readonly to: number;
  readonly kind: "ins" | "block";
  readonly chunk: number;
}

const EMPTY: ChangeMarksValue = {
  regions: [],
  baseline: null,
  chunks: [],
  focus: null,
  decorations: Decoration.none,
  bands: [],
};

// ---------------------------------------------------------------------------
// 整块区域：落在这些渲染里的改动以整块为单位标记（design §4 第三条）
// ---------------------------------------------------------------------------

/** 整块区域：表格 / 代码块（含 mermaid）/ HTML 块由 BlockWrapper 或块级 widget 渲染，公式块与 frontmatter
 *  由块级 replace 整块替换。删除 widget 插进这些区域内部会拆散渲染，因此整块标记、不逐字。 */
interface BlockRegion {
  from: number;
  to: number;
}


function blockRegions(state: EditorState): BlockRegion[] {
  const regions: BlockRegion[] = [];
  const doc = state.doc;
  const fm = detectFrontmatter(doc);
  if (fm !== null) regions.push({ from: fm.from, to: fm.to });
  // 外部重载后语法树可能还没解析到文末：给一次有界的补解析（50ms），超时就用已有的部分树——整块判定对
  // 未解析段退化成逐行标记，不阻塞重载。
  (ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state)).iterate({
    enter(node) {
      // 整块渲染的节点集合与「列表结构穿不进的块」同一份（block-nodes.ts 的单一真源）。
      if (!OPAQUE_BLOCK_NODES.has(node.name)) return undefined;
      regions.push({ from: doc.lineAt(node.from).from, to: doc.lineAt(node.to).to });
      return false;
    },
  });
  for (const span of documentMathSpans(doc)) {
    if (!span.display) continue;
    const from = doc.lineAt(span.from).from;
    const to = doc.lineAt(span.to).to;
    if (regions.some((r) => from >= r.from && to <= r.to)) continue;
    regions.push({ from, to });
  }
  return regions.sort((a, b) => a.from - b.from);
}

/** 与 [from, to] 相交的整块区域。 */
function regionTouching(regions: readonly BlockRegion[], from: number, to: number): BlockRegion | undefined {
  return regions.find((r) => from <= r.to && to >= r.from);
}

// ---------------------------------------------------------------------------
// 装饰
// ---------------------------------------------------------------------------

interface DeletedLine {
  readonly text: string;
  /** 行内改动字的 [起, 止)（相对行首）。 */
  readonly strong: readonly (readonly [number, number])[];
}

/** 删除行：按原文（源码字符）显示，不经实时预览渲染（proposal P1）。 */
class DeletionWidget extends WidgetType {
  readonly lines: readonly DeletedLine[];
  readonly focused: boolean;
  // 不用 TypeScript 参数属性：单测层以 Node 类型剥离直接跑源码，strip-only 不支持它。
  constructor(lines: readonly DeletedLine[], focused: boolean) {
    super();
    this.lines = lines;
    this.focused = focused;
  }
  eq(other: DeletionWidget): boolean {
    if (other.focused !== this.focused || other.lines.length !== this.lines.length) return false;
    return other.lines.every((line, i) => {
      const mine = this.lines[i];
      return line.text === mine.text && line.strong.length === mine.strong.length &&
        line.strong.every((r, j) => r[0] === mine.strong[j][0] && r[1] === mine.strong[j][1]);
    });
  }
  toDOM(): HTMLElement {
    const block = document.createElement("div");
    block.className = this.focused ? "lumir-chg-del-block lumir-chg-focus" : "lumir-chg-del-block";
    for (const line of this.lines) {
      const row = document.createElement("div");
      row.className = "lumir-chg-del";
      let at = 0;
      for (const [from, to] of line.strong) {
        if (from > at) row.append(line.text.slice(at, from));
        const strong = document.createElement("span");
        strong.className = "lumir-chg-del-strong";
        strong.textContent = line.text.slice(from, to);
        row.append(strong);
        at = to;
      }
      if (at < line.text.length) row.append(line.text.slice(at));
      // 删除的空行也占一行高（否则它在视觉上消失）；用 <br> 撑行，不放任何文字字符。
      if (line.text.length === 0) row.append(document.createElement("br"));
      block.append(row);
    }
    return block;
  }
  ignoreEvent(): boolean {
    return true;
  }
}

const insertLine = Decoration.line({ class: "lumir-chg-ins" });
const insertLineFocused = Decoration.line({ class: "lumir-chg-ins lumir-chg-focus" });
const insertStrong = Decoration.mark({ class: "lumir-chg-ins-strong" });

/**
 * 差异块两侧的行配对（评审 F5 / F5-r2）：只有**配上对的行**才按「行内改动」加深；基准里没有对应旧行的新行是整行新，
 * 当前文档里没有对应新行的旧行是整行删，都不加深（spec「一行内只改了部分文字时，改动的字再加深一档」）。
 *
 * 为什么按配对而不按「剩下的是不是标点」：`Chunk.build` 会把相邻两行并进一个差异块，句末「。」、列表记号这类旧字符会
 * 被对齐成公共部分，逐字看像「只改了一部分」；但只改括号或加粗里的词（`（草稿）→（定稿）`、`**甲**→**乙**`）
 * 剩下的同样只有标点，那一行却确实是行内改动。按字符类别判分不开这两种，按「有没有对应行」能分开。
 *
 * 配对法：两侧文本之间的公共段（差异区间之外的部分，两侧等长）逐字把 A 行与 B 行连起来；空白不计分。得分最高的
 * 行对先配，要求不交叉（保持行序）、每行至多配一次、得分 ≥ 1。纯函数，单测直接跑。
 * `a` / `b` 是差异块两侧的文本（从各自行首起），`changes` 是相对块起点的差异区间。返回配上对的 A 行号与 B 行号（从 0 起）。
 */
export function pairChangedLines(
  a: string,
  b: string,
  changes: readonly { fromA: number; toA: number; fromB: number; toB: number }[],
): { a: ReadonlySet<number>; b: ReadonlySet<number> } {
  const lineOf = (text: string): Int32Array => {
    const out = new Int32Array(text.length);
    let line = 0;
    for (let i = 0; i < text.length; i++) {
      out[i] = line;
      if (text[i] === "\n") line++;
    }
    return out;
  };
  const la = lineOf(a);
  const lb = lineOf(b);
  const score = new Map<string, number>();
  const credit = (i: number, j: number) => {
    const ch = a[i];
    if (ch === "\n" || ch === " " || ch === "\t") return;
    const key = la[i] + ":" + lb[j];
    score.set(key, (score.get(key) ?? 0) + 1);
  };
  let pa = 0;
  let pb = 0;
  const common = (toA: number) => {
    const n = Math.min(toA - pa, b.length - pb);
    for (let k = 0; k < n; k++) credit(pa + k, pb + k);
  };
  for (const c of changes) {
    common(c.fromA);
    pa = c.toA;
    pb = c.toB;
  }
  common(a.length);
  const pairs = [...score.entries()]
    .map(([key, value]) => ({ i: Number(key.split(":")[0]), j: Number(key.split(":")[1]), value }))
    .filter((p) => p.value >= 1)
    .sort((x, y) => y.value - x.value || x.i - y.i);
  const chosen: { i: number; j: number }[] = [];
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  for (const p of pairs) {
    if (usedA.has(p.i) || usedB.has(p.j)) continue;
    if (chosen.some((q) => (q.i < p.i) !== (q.j < p.j))) continue; // 不交叉
    chosen.push(p);
    usedA.add(p.i);
    usedB.add(p.j);
  }
  return { a: usedA, b: usedB };
}

/** 一段文字范围按行切开，行内改动字按行裁剪。 */
function deletedLines(
  doc: Text,
  from: number,
  to: number,
  changes: readonly (readonly [number, number])[],
  paired: ReadonlySet<number>,
): DeletedLine[] {
  const lines: DeletedLine[] = [];
  const first = doc.lineAt(from).number;
  const last = doc.lineAt(Math.max(from, to)).number;
  for (let n = first; n <= last; n++) {
    const line = doc.line(n);
    const strong: [number, number][] = [];
    for (const [cFrom, cTo] of changes) {
      const s = Math.max(cFrom, line.from);
      const e = Math.min(cTo, line.to);
      if (e > s) strong.push([s - line.from, e - line.from]);
    }
    // 没有对应新行的旧行是整行删，不加深（见 pairChangedLines）。
    lines.push({ text: line.text, strong: paired.has(n - first) ? strong : [] });
  }
  return lines;
}

function buildDecorations(
  state: EditorState,
  baseline: Text,
  chunks: readonly Chunk[],
  focus: number | null,
  regions: readonly BlockRegion[] = blockRegions(state),
): { decorations: DecorationSet; bands: Band[]; regions: readonly BlockRegion[] } {
  const doc = state.doc;
  const decos: Range<Decoration>[] = [];
  const bands: Band[] = [];
  const markedRegions = new Set<BlockRegion>();
  let current = 0;
  const markRegion = (region: BlockRegion, _focused: boolean) => {
    if (markedRegions.has(region)) return;
    markedRegions.add(region);
    bands.push({ from: region.from, to: region.to, kind: "block", chunk: current });
  };
  chunks.forEach((chunk, index) => {
    current = index;
    const focused = focus === index;
    const hasA = chunk.toA > chunk.fromA;
    const hasB = chunk.toB > chunk.fromB;
    const modified = hasA && hasB;
    // 行内改动字只在「旧行与新行成对出现」时有意义（spec「只改了几个字的那一处」）。
    const strongB = modified
      ? chunk.changes.filter((c) => c.toB > c.fromB).map((c) => [chunk.fromB + c.fromB, chunk.fromB + c.toB] as const)
      : [];
    const strongA = modified
      ? chunk.changes.filter((c) => c.toA > c.fromA).map((c) => [chunk.fromA + c.fromA, chunk.fromA + c.toA] as const)
      : [];
    // 行配对只在两侧都有内容时有意义；一侧为空的块本来就是整行新 / 整行删。
    const paired = modified
      ? pairChangedLines(
          baseline.sliceString(chunk.fromA, Math.min(chunk.toA, baseline.length)),
          doc.sliceString(chunk.fromB, Math.min(chunk.toB, doc.length)),
          chunk.changes,
        )
      : { a: new Set<number>(), b: new Set<number>() };
    // 先判整块：当前文档一侧的行段或删除落点碰到整块区域，整块标记，不插 widget、不逐行。
    const anchorB = Math.min(chunk.fromB, doc.length);
    const endB = hasB ? Math.min(chunk.endB, doc.length) : anchorB;
    const region = hasB
      ? regionTouching(regions, anchorB, endB)
      : regions.find((r) => anchorB > r.from && anchorB <= r.to);
    if (region !== undefined) {
      markRegion(region, focused);
      // 整块之外还有行（一个差异块跨过整块边界）：那些行照常逐行标。
    }
    if (hasB) {
      const firstLine = doc.lineAt(anchorB).number;
      const lastLine = doc.lineAt(endB).number;
      const chunkFirstLine = doc.lineAt(Math.min(chunk.fromB, doc.length)).number;
      for (let n = firstLine; n <= lastLine; n++) {
        const line = doc.line(n);
        const inRegion = regionTouching(regions, line.from, line.to);
        if (inRegion !== undefined) {
          markRegion(inRegion, focused);
          continue;
        }
        decos.push((focused ? insertLineFocused : insertLine).range(line.from));
        bands.push({ from: line.from, to: line.to, kind: "ins", chunk: index });
        const parts: [number, number][] = [];
        for (const [s, e] of strongB) {
          const from = Math.max(s, line.from);
          const to = Math.min(e, line.to);
          if (to > from) parts.push([from, to]);
        }
        // 没有对应旧行的新行是整行新，不加深（见 pairChangedLines）。
        if (paired.b.has(n - chunkFirstLine)) for (const [from, to] of parts) decos.push(insertStrong.range(from, to));
      }
    }
    if (hasA && region === undefined) {
      const endA = Math.min(chunk.endA, baseline.length);
      const lines = deletedLines(baseline, chunk.fromA, endA, strongA, paired.a);
      // 删除 widget 插在当前文档对应行的行首之前；块首紧贴整块区域时改插到上一行之后（否则被包进块里）。
      let pos = anchorB;
      let side = -1;
      if (chunk.fromB > doc.length) side = 1;
      const atRegionStart = regions.find((r) => r.from === pos);
      if (atRegionStart !== undefined && side === -1) {
        if (pos === 0) {
          markRegion(atRegionStart, focused);
          return;
        }
        pos -= 1;
        side = 1;
      }
      decos.push(Decoration.widget({ widget: new DeletionWidget(lines, focused), block: true, side }).range(pos));
    }
  });
  return { decorations: Decoration.set(decos, true), bands, regions };
}

function withChunks(state: EditorState, baseline: Text): ChangeMarksValue {
  const chunks = Chunk.build(baseline, state.doc, DIFF_CONFIG);
  // 差异为零（改动被改回去）：清除基准，标记与只读一并撤去（design §1「差异变为零」）。
  if (chunks.length === 0) return EMPTY;
  return { baseline, chunks, focus: null, ...buildDecorations(state, baseline, chunks, null) };
}

// ---------------------------------------------------------------------------
// 底色层：画在文字与选区之下（CM layer；本层在 drawSelection 之后装配，z 序更低），所以有标记的行里
// 选区照样可见——给 .cm-line 直接上背景会盖住 drawSelection 画在负 z 层的选区（M288 同一陷阱）。
// 标记行左右各外扩 8px（design §7.2），不改行高与折行：几何只读，不写回任何行盒。
// ---------------------------------------------------------------------------

const BAND_OUTSET = 8;

function textColumn(view: EditorView): { left: number; right: number } {
  const rect = view.contentDOM.getBoundingClientRect();
  const style = getComputedStyle(view.contentDOM);
  return {
    left: rect.left + parseFloat(style.paddingLeft || "0"),
    right: rect.right - parseFloat(style.paddingRight || "0"),
  };
}

function layerBase(view: EditorView): { left: number; top: number } {
  const rect = view.scrollDOM.getBoundingClientRect();
  return { left: rect.left - view.scrollDOM.scrollLeft, top: rect.top - view.scrollDOM.scrollTop };
}

function bandMarkers(view: EditorView, focusOnly: boolean): LayerMarker[] {
  const value = view.state.field(changeMarksField, false);
  if (value === undefined || value.bands.length === 0) return [];
  const { from: vFrom, to: vTo } = view.viewport;
  const base = layerBase(view);
  const column = textColumn(view);
  const left = column.left - BAND_OUTSET - base.left;
  const width = column.right - column.left + BAND_OUTSET * 2;
  const markers: LayerMarker[] = [];
  // 焦点框：同一处改动的所有行段（含删除 widget）合成一个外框。
  let focusTop = Infinity;
  let focusBottom = -Infinity;
  for (const band of value.bands) {
    if (band.to < vFrom || band.from > vTo) continue;
    const top = view.lineBlockAt(band.from).top + view.documentTop - base.top;
    const bottom = view.lineBlockAt(band.to).bottom + view.documentTop - base.top;
    if (band.chunk === value.focus) {
      focusTop = Math.min(focusTop, top);
      focusBottom = Math.max(focusBottom, bottom);
    }
    if (focusOnly) continue;
    const cls = band.kind === "ins" ? "lumir-chg-band lumir-chg-band-ins" : "lumir-chg-band lumir-chg-band-block";
    markers.push(new RectangleMarker(cls, left, top, width, bottom - top));
  }
  if (!focusOnly) return markers;
  // 整块标记的左边线画在文字之上的层（它在 8px 外扩的留白里，不压字）：底色层在代码块底色之下看不见
  // （代码块底色是不透明的块面），左边线保证整块标记在任何块面上都可见（design §4「块左边线 + 底色」）。
  const bars: LayerMarker[] = [];
  for (const band of value.bands) {
    if (band.kind !== "block" || band.to < vFrom || band.from > vTo) continue;
    const top = view.lineBlockAt(band.from).top + view.documentTop - base.top;
    const bottom = view.lineBlockAt(band.to).bottom + view.documentTop - base.top;
    bars.push(new RectangleMarker("lumir-chg-block-bar", left, top, 3, bottom - top));
  }
  if (value.focus === null) return bars;
  const deleted = view.contentDOM.querySelector(".lumir-chg-del-block.lumir-chg-focus");
  if (deleted !== null) {
    const rect = deleted.getBoundingClientRect();
    focusTop = Math.min(focusTop, rect.top - base.top);
    focusBottom = Math.max(focusBottom, rect.bottom - base.top);
  }
  if (!Number.isFinite(focusTop)) return bars;
  return [...bars, new RectangleMarker("lumir-chg-focus-ring", left, focusTop, width, focusBottom - focusTop)];
}

function bandsChanged(update: ViewUpdate): boolean {
  return (
    update.docChanged ||
    update.viewportChanged ||
    update.geometryChanged ||
    update.startState.field(changeMarksField, false) !== update.state.field(changeMarksField, false)
  );
}

const changeBandLayer = layer({
  above: false,
  class: "lumir-chg-layer",
  update: bandsChanged,
  markers: (view) => bandMarkers(view, false),
});

/** 焦点框画在文字之上（它是外框，不遮字）：2px --accent，外偏移 3px（design §7.2）。 */
const changeFocusLayer = layer({
  above: true,
  class: "lumir-chg-focus-layer",
  update: bandsChanged,
  markers: (view) => bandMarkers(view, true),
});

export const changeMarksField = StateField.define<ChangeMarksValue>({
  create: () => EMPTY,
  update(value, tr: Transaction) {
    let next = value;
    for (const effect of tr.effects) {
      if (effect.is(clearChangeBaseline)) next = EMPTY;
      else if (effect.is(setChangeBaseline) && next.baseline === null) next = { ...EMPTY, baseline: effect.value };
    }
    if (next.baseline === null) return next;
    if (tr.docChanged) {
      // 应用自己的改写（改名对账改写引用）不是外部改动，MUST NOT 出现在差异里：改写时清除标记
      // （design §1 的二选一，tasks 2.4 取「清除」——把改写再映射进基准要求改写点对基准同样成立，不成立时
      // 会造出一处假改动；清除只丢掉「还没看的标记」，不丢内容）。
      if (tr.annotation(appRewrite) === true && tr.annotation(trustedLoad) !== true) return EMPTY;
      return withChunks(tr.state, next.baseline);
    }
    let focus: number | null | undefined;
    for (const effect of tr.effects) if (effect.is(setChangeFocus)) focus = effect.value;
    if (focus !== undefined && focus !== next.focus && next.chunks.length > 0) {
      // 跳转只换焦点：文档没变，整块区域复用上一次的（评审 F8：不重走语法树与公式扫描）。
      return { ...next, focus, ...buildDecorations(tr.state, next.baseline, next.chunks, focus, next.regions) };
    }
    return next;
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    // 两个 layer 排在层序**最末**（Prec.lowest）：CM 按层序给 z-index（`-1 - pos` / `150 - pos`），排在选区层之前会把
    // 选区层从 -2 挤到 -3，落到代码块底色伪元素（-3 / -4，src/style.css 的 M288 说明）之下——选区在代码块里看不见
    // （m288 / m291 场景实测判红）。排最末后选区层不动，底色层在更低处。
    Prec.lowest(changeBandLayer),
    Prec.lowest(changeFocusLayer),
    Prec.highest(EditorView.editable.computeN([field], (s) => (s.field(field).baseline !== null ? [false] : []))),
    Prec.highest(EditorState.readOnly.computeN([field], (s) => (s.field(field).baseline !== null ? [true] : []))),
    Prec.highest(
      EditorView.contentAttributes.computeN([field], (s) =>
        s.field(field).baseline !== null ? [{ "aria-readonly": "true" }] : [],
      ),
    ),
    EditorState.changeFilter.of((tr) => allowMarkedChange(tr, tr.startState.field(field).baseline !== null)),
    EditorView.editorAttributes.computeN([field], (s) =>
      s.field(field).baseline !== null ? [{ class: "lumir-chg-marked" }] : [],
    ),
    showPanel.computeN([field], (s) => (s.field(field).baseline !== null ? [createChangeBar] : [])),
  ],
});

// ---------------------------------------------------------------------------
// 读数与命令
// ---------------------------------------------------------------------------

/** 会话 state 的改动处数（没有基准为 0）。 */
export function changeMarkCount(state: EditorState): number {
  return state.field(changeMarksField, false)?.chunks.length ?? 0;
}

/** 会话 state 的基准（没有为 null）：编辑尝试提示按「哪一段有标记期间」去重时读它。 */
export function changeBaselineOf(state: EditorState): Text | null {
  return state.field(changeMarksField, false)?.baseline ?? null;
}

/** 会话 state 是否有基准（有 = 只读）。 */
export function hasChangeBaseline(state: EditorState): boolean {
  return (state.field(changeMarksField, false)?.baseline ?? null) !== null;
}

/** 相邻一处改动的序号（循环）：`head` 之后（或之前）的第一处。纯函数，单测直接用。 */
export function adjacentChange(starts: readonly number[], head: number, direction: 1 | -1): number {
  if (starts.length === 0) return -1;
  if (direction === 1) {
    const index = starts.findIndex((s) => s > head);
    return index < 0 ? 0 : index;
  }
  for (let i = starts.length - 1; i >= 0; i--) if (starts[i] < head) return i;
  return starts.length - 1;
}

/** 把光标与视口移到相邻一处改动（循环），该处画焦点框。无标记时空动作，返回 false。 */
export function jumpToChange(view: EditorView, direction: 1 | -1): boolean {
  const value = view.state.field(changeMarksField, false);
  if (value === undefined || value.chunks.length === 0) return false;
  const length = view.state.doc.length;
  const starts = value.chunks.map((c) => Math.min(c.fromB, length));
  // 光标恰在某处改动的起点：「下一处」必须离开它，因此比较用严格大于 / 小于（见 adjacentChange）。
  const index = adjacentChange(starts, view.state.selection.main.head, direction);
  const anchor = starts[index];
  view.dispatch({
    selection: { anchor },
    effects: [setChangeFocus.of(index), EditorView.scrollIntoView(anchor, { y: "center" })],
  });
  return true;
}

/** 看过了：清除基准，标记与只读一并撤去。无标记时空动作，返回 false。 */
export function markChangesSeen(view: EditorView): boolean {
  if (!hasChangeBaseline(view.state)) return false;
  view.dispatch({ effects: clearChangeBaseline.of(null) });
  return true;
}

// ---------------------------------------------------------------------------
// 改动条（design §5 / §7.1）：CM 顶部 panel，正文滚动时保持可见（不是提示条堆叠的一员）
// ---------------------------------------------------------------------------

/** 后台标签的「有未看的改动」（design §6）：该会话不是所在 pane 的前台时被外部改动、且改动后仍有标记。
 *  模块级 WeakSet：会话对象跨 pane 迁移时随对象走；会话关闭后不拖住对象。写入点只有 editor.ts 的
 *  reloadSession（置位）与 activate（成为前台即清）。 */
export const unseenChangeSessions = new WeakSet<object>();

type BarLabel = "D1558" | "D1559" | "D1560";

function barButton(className: string, glyph: string | null, labelKey: BarLabel, run: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lumir-chg-bar-btn " + className;
  if (glyph !== null) {
    const icon = document.createElement("span");
    icon.className = "lumir-chg-bar-glyph";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = glyph;
    button.append(icon);
  }
  const label = document.createElement("span");
  label.textContent = t(labelKey);
  button.append(label);
  // 不抢焦点：按下阻止默认，点击后交还编辑器（REVIEW.md「浮层关闭后交还焦点」条：不裸 focus）。
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", run);
  return button;
}

function createChangeBar(view: EditorView): Panel {
  const dom = document.createElement("div");
  dom.className = "lumir-chg-bar";
  dom.setAttribute("role", "status");
  const text = document.createElement("div");
  text.className = "lumir-chg-bar-text";
  const count = document.createElement("span");
  count.className = "lumir-chg-bar-count";
  const sub = document.createElement("span");
  sub.className = "lumir-chg-bar-sub";
  text.append(count, sub);
  const actions = document.createElement("div");
  actions.className = "lumir-chg-bar-actions";
  const act = (run: (v: EditorView) => boolean) => () => {
    focusPreservingReadingPosition(view);
    run(view);
  };
  actions.append(
    barButton("lumir-chg-prev", "\u2191", "D1558", act((v) => jumpToChange(v, -1))),
    barButton("lumir-chg-next", "\u2193", "D1559", act((v) => jumpToChange(v, 1))),
    barButton("lumir-chg-seen", null, "D1560", act(markChangesSeen)),
  );
  dom.append(text, actions);
  const render = (state: EditorState): void => {
    const n = changeMarkCount(state);
    const label = tPlural("D1556", n, { n });
    if (count.textContent !== label) count.textContent = label;
    const rest = " \u00b7 " + t("D1557");
    if (sub.textContent !== rest) sub.textContent = rest;
  };
  render(view.state);
  return {
    dom,
    top: true,
    update(update: ViewUpdate) {
      if (update.startState.field(changeMarksField, false) !== update.state.field(changeMarksField, false)) {
        render(update.state);
      }
    },
  };
}

/** 会话 state 的扩展（md 与 code 模式共用；装在 editor.ts 的模式无关层）。 */
export function changeMarks(): Extension {
  return changeMarksField;
}
