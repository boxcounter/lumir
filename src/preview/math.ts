// Math/LaTeX 渲染（foundation-markdown「Math（LaTeX）」用户裁决，M105 选型 KaTeX）。
// 词法检测仿 findWikilinkSpans：findMathSpans 只回答「哪些字符区间是数学公式」，
// 代码上下文排除（fenced/inline code）在装饰层按语法树判定。渲染用 KaTeX
// renderToString 同步产出 HTML，嵌入 WidgetType.toDOM；结果按源码缓存。
// 失败降级：解析失败回落为「提示 + 完整原文」，不伪装已支持；装饰只改视图，
// 文档文本不动，选择/复制输出原始 Markdown（与其他 replace 装饰同口径）。
// KaTeX 无 eval，CSS 经 style.css @import 本地打包（字体走 vite asset，'self' 符合
// 现有 CSP，无需改动）；CSS 不在本模块侧效应导入，保证 Node 端测试可直接 import。

import katex from "katex";
import { Decoration, WidgetType } from "@codemirror/view";
import type { DecorationSet } from "@codemirror/view";
import type { EditorState, Range, Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { logEvent } from "../diagnostics";
import { enterReplacedSource } from "./replaced-source";
import { detectFrontmatter } from "./frontmatter";
import { findClosingRun, runLen } from "./lexical";
import { findTables, tableAt } from "./table";
import type { TableModel } from "./table";
import { t } from "../copy";
import { codeContextAt } from "./code-context";
import { mathLexFacts, type MathLexFacts } from "./math-lex-cache";
import { containerMathSource } from "./containers";
import { revealSelection, touchesSource } from "./reveal-gate";

export interface MathSpan {
  /** 整条公式的范围 `[from, to)`，含定界 `$` / `$$`。 */
  from: number;
  to: number;
  /** 是否 `$$...$$` 块级形态（可跨行）。 */
  display: boolean;
}

/**
 * 词法扫描 `$...$`（行内，不跨行）与 `$$...$$`（块级，可跨行）span。
 * 规则（Pandoc 口径）：行内开启 `$` 右侧不得为空白，闭合 `$` 左侧不得为空白、
 * 右侧不得紧跟数字（排除 `$5 and $10` 这类货币写法）；`\$` 为转义不界定；
 * 反引号 inline code run 内的 `$` 不识别（fenced code 由装饰层按语法树排除）。
 */
export function findMathSpans(text: string): MathSpan[] {
  const spans: MathSpan[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "\\" && text[i + 1] === "$") {
      i += 2;
      continue;
    }
    if (c === "`") {
      const run = runLen(text, i, "`");
      const end = findClosingRun(text, i + run, run);
      i = end === null ? i + run : end;
      continue;
    }
    if (c !== "$") {
      i++;
      continue;
    }
    if (text[i + 1] === "$") {
      const end = scanBlockEnd(text, i + 2);
      if (end !== null) {
        spans.push({ from: i, to: end, display: true });
        i = end;
      } else {
        i += 2;
      }
      continue;
    }
    const end = scanInlineEnd(text, i + 1);
    if (end !== null) {
      spans.push({ from: i, to: end, display: false });
      i = end;
    } else {
      i++;
    }
  }
  return spans;
}

/** 从 from 起找块级闭合 `$$`（允许跨行），返回闭合串之后的偏移。 */
function scanBlockEnd(text: string, from: number): number | null {
  let j = from;
  while (j + 1 < text.length) {
    if (text[j] === "\\" && text[j + 1] === "$") {
      j += 2;
      continue;
    }
    if (text[j] === "$" && text[j + 1] === "$") return j + 2;
    j++;
  }
  return null;
}

/** 从 from 起找行内闭合 `$`（同行），返回闭合符之后的偏移。 */
function scanInlineEnd(text: string, from: number): number | null {
  const first = text[from];
  if (first === undefined || first === " " || first === "\t" || first === "\n" || first === "$") {
    return null;
  }
  let j = from;
  while (j < text.length) {
    const c = text[j];
    if (c === "\n") return null;
    if (c === "\\" && text[j + 1] === "$") {
      j += 2;
      continue;
    }
    if (c === "$") {
      const prev = text[j - 1];
      const next = text[j + 1];
      if (prev !== " " && prev !== "\t" && !(next >= "0" && next <= "9")) return j + 1;
    }
    j++;
  }
  return null;
}

// 代码上下文判据在 ./code-context（模块头记着理由：本模块的参数属性构造器挡着零 DOM 单测，
// 而选区图片枚举必须与装饰层共用同一份判据）。本模块只 import 局部用，不再导出。

// ---------------------------------------------------------------------------
// 渲染：KaTeX renderToString 同步产出 HTML，按「模式 + 源码」缓存（含失败结果，
// 避免装饰重建时重复抛错）。缓存设上限，超限整批清空（重建成本是一次重新渲染）。
// ---------------------------------------------------------------------------

const RENDER_CACHE_LIMIT = 2000;

type RenderResult = { html: string } | { error: string };

const renderCache = new Map<string, RenderResult>();

/** 渲染一条公式；失败返回 error（消息取首行），不抛。 */
export function renderMath(source: string, displayMode: boolean): RenderResult {
  const key = `${displayMode ? "D" : "I"}\n${source}`;
  const hit = renderCache.get(key);
  if (hit) return hit;
  let result: RenderResult;
  try {
    result = { html: katex.renderToString(source, { displayMode, throwOnError: true }) };
  } catch (e) {
    const message = e instanceof Error ? e.message.split("\n")[0] : String(e);
    // 诊断埋点（结果入缓存，同一公式只记一次）：只记分类后的错误码，**不记原始错误
    // 文本**——KaTeX 的错误消息带公式尾部片段（文档内容），隐私边界不允许它进日志
    //（见 src-tauri/src/logging.rs 的白名单）。
    logEvent("render_error", {
      kind: "katex",
      stage: "render",
      code: mathErrorCode(message),
    });
    result = { error: message };
  }
  if (renderCache.size >= RENDER_CACHE_LIMIT) renderCache.clear();
  renderCache.set(key, result);
  return result;
}

/** KaTeX 失败的错误码（分类，不含原文）。 */
function mathErrorCode(message: string): string {
  return message.startsWith("KaTeX parse error") ? "parse_error" : "render_failed";
}

/** 测试钩子：当前缓存条目数。 */
export function mathRenderCacheSize(): number {
  return renderCache.size;
}

// 指针入口的实现已迁到 ./replaced-source（三类块级 replace 共用一份，change
// cursor-visibility-oct23）。公式的钳制区间是定界符内侧。
function enterMathSource(event: MouseEvent, view: EditorView, dom: HTMLElement, delimiter: number, rawLength: number): void {
  enterReplacedSource(event, view, dom, delimiter, rawLength - delimiter);
}

/** 行内公式 widget：渲染成功显示公式；失败回落为完整原文 + 失败提示。
 *  display=true 仅用于同行 $$ 定界（点击进编辑态的光标钳制跳过 2 字符定界符），
 *  渲染样式仍取行内（见 collectInlineMath 注释）。 */
class InlineMathWidget extends WidgetType {
  constructor(readonly source: string, readonly raw: string, readonly display = false) {
    super();
  }

  eq(other: InlineMathWidget): boolean {
    return other.source === this.source && other.display === this.display;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement("span");
    el.className = "cm-lp-math cm-lp-math-inline";
    const result = renderMath(this.source, false);
    if ("html" in result) {
      el.innerHTML = result.html;
      el.title = this.raw;
    } else {
      el.classList.add("cm-lp-math-fallback");
      el.textContent = this.raw;
      el.title = t("D217", { reason: result.error });
    }
    el.addEventListener("mousedown", (event) => enterMathSource(event, view, el, this.display ? 2 : 1, this.raw.length));
    return el;
  }
}

/** 块级公式 widget（block:true replace，可跨行）。失败回落：提示 + 原文完整保留。 */
class BlockMathWidget extends WidgetType {
  constructor(readonly source: string, readonly raw: string) {
    super();
  }

  eq(other: BlockMathWidget): boolean {
    return other.source === this.source;
  }

  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement("div");
    box.className = "cm-lp-math cm-lp-math-block";
    const result = renderMath(this.source, true);
    if ("html" in result) {
      box.innerHTML = result.html;
      box.title = this.raw;
    } else {
      box.classList.add("cm-lp-math-fallback");
      const err = document.createElement("div");
      err.className = "cm-lp-math-error";
      err.textContent = t("D217", { reason: result.error });
      const raw = document.createElement("pre");
      raw.className = "cm-lp-math-raw";
      raw.textContent = this.raw;
      box.append(err, raw);
      // 降级块的纵向间距由 -outer padding 承载（widget margin 不计入 CM 测量）。
      const outer = document.createElement("div");
      outer.className = "cm-lp-math-fallback-outer";
      outer.append(box);
      outer.addEventListener("mousedown", (event) => enterMathSource(event, view, outer, 2, this.raw.length));
      return outer;
    }
    box.addEventListener("mousedown", (event) => enterMathSource(event, view, box, 2, this.raw.length));
    return box;
  }
}

/**
 * 视口内行内公式装饰（ViewPlugin 侧，单行 replace 允许跨插件装饰）。
 * 代码/frontmatter 上下文排除；表格 cell 内的行内公式照常渲染（M113：
 * 行内 replace 是 cell 文本内的内联 widget，不干扰 grid 布局）。
 * 同行 $$...$$（display span）：表外仍由 mathBlockSet 块级处理（StateField
 * 全文档扫描，含跨行块）；完全落在单个 table slot 内的同行 $$ 按行内公式
 * 渲染（M119 真实桌面缺陷：cell 内 $$y$$ 裸露原文——mathBlockSet 的 block
 * replace 会拆散 grid 行，行内 replace 不会）。显示样式取 inline 而非
 * display：.katex-display 的 block+居中+margin 在 cell 文本流/grid 行内
 * 视觉打架，cell 是紧凑行内容器。
 * crossesTableSlotBoundary：词法配对的 $...$（含 $$...$$）可能横跨 cell
 * 分隔管（`| $a | b$ |`），pipe 本身被 replace 隐藏，横跨它的 replace
 * 装饰会把两个 cell 吞并成一个幻影公式（r1 review P2-1 实测）——此类 span
 * 跳过，保持原文；完全落在单个 slot 内的 span 不受影响。
 */
export function collectInlineMath(
  view: EditorView,
  vrFrom: number,
  vrTo: number,
  fm: { from: number; to: number } | null,
  crossesTableSlotBoundary: (from: number, to: number) => boolean,
  insideTableSlot: (from: number, to: number) => boolean,
  decos: Range<Decoration>[],
): void {
  const { doc } = view.state;
  const tree = syntaxTree(view.state);
  // 判据选区走 reveal-gate 唯一入口：按压窗口内取按下瞬间的快照（M259，change fix-reveal-press-snapshot-dec14），
  // 并按形状读（change propose-table-selection-shape-dec09 tasks 6.0：cell 矩形 / 吸附行覆盖的 cell 不显露公式源码）。
  const selected = revealSelection(view.state);
  let line = doc.lineAt(vrFrom);
  while (line.from <= vrTo) {
    if (line.text.includes("$")) {
      for (const span of findMathSpans(line.text)) {
        const from = line.from + span.from;
        const to = line.from + span.to;
        // 同行 display span 只在 table slot 内由本层渲染；表外（普通段落、
        // 引用行等）继续走 mathBlockSet 的块级路径，跨 slot/降级表不渲染。
        if (span.display && !insideTableSlot(from, to)) continue;
        if (fm !== null && from >= fm.from && to <= fm.to) continue;
        if (codeContextAt(tree, from, doc.length) !== "outside") continue;
        if (crossesTableSlotBoundary(from, to)) continue;
        // 选区进入公式范围时跳过装饰显示源码（与 mathBlockSet 同口径；
        // M110：Ctrl-F/B 跨入即显露；M111：点击 widget 亦直接进入编辑态）。
        if (selected.ranges.some((r) => r.from < to && r.to > from)) continue;
        const raw = doc.sliceString(from, to);
        decos.push(
          Decoration.replace({
            widget: new InlineMathWidget(raw.slice(span.display ? 2 : 1, span.display ? -2 : -1), raw, span.display),
          }).range(from, to),
        );
      }
    }
    if (line.number >= doc.lines) break;
    line = doc.line(line.number + 1);
  }
}

/**
 * 全文档块级公式装饰（StateField 侧：跨行 block replace 不允许走插件装饰，
 * 与 frontmatter 同约束）。词法扫描是单趟字符循环，1MB 文档为毫秒级；
 * 渲染在 widget toDOM 惰性发生且有缓存，不阻塞 F0。选区进入公式范围时
 * 跳过装饰显示原文（编辑/选择可见源码；与 frontmatter 的显露同源：选区与块源码范围
 * 严格重叠即显露，见 ./reveal-gate）。
 * 表格单元格内的 $$ 不做 replace（block replace 会拆散表格 grid 行），保留原文；
 * cell 内的行内 $ 公式不受影响，由 collectInlineMath 正常渲染。
 */
/** 首次遇到某份 Text 时做词法事实：逐行存在性检查，有 `$$` 才读全文 + findMathSpans。 */
function analyzeMathDocument(doc: Text): MathLexFacts {
  for (let n = 1; n <= doc.lines; n += 1) {
    if (doc.line(n).text.includes("$$")) {
      const text = doc.sliceString(0, doc.length);
      return { hasDisplay: true, text, spans: findMathSpans(text) };
    }
  }
  return { hasDisplay: false };
}

export function mathBlockSet(state: EditorState): DecorationSet {
  const { doc } = state;
  // 词法结果只依赖不可变 Text：树推进 / 选区变化时复用；编辑产生新 Text 时 WeakMap
  // 自然走未命中。缓存不含表格 / 代码上下文 / 选区 / 装饰——这些仍每次重算。
  const facts = mathLexFacts(doc, analyzeMathDocument);
  if (!facts.hasDisplay) return Decoration.none;
  const text = facts.text ?? "";
  const spans = facts.spans ?? [];
  const fm = detectFrontmatter(doc);
  const tree = syntaxTree(state);
  let tables: TableModel[] | null = null;
  const decos: Range<Decoration>[] = [];
  for (const span of spans) {
    if (!span.display) continue;
    if (fm !== null && span.from >= fm.from && span.to <= fm.to) continue;
    if (codeContextAt(tree, span.from, doc.length) !== "outside") continue;
    // 显露判据走 reveal-gate（严格重叠 + M259 按压快照 + 选区形状），change fix-reveal-press-snapshot-dec14。
    if (touchesSource(state, span.from, span.to)) continue;
    // 首个 display span 才做一次表格扫描（findTables 走语法树 Table 节点）。
    tables ??= findTables((s, e) => doc.sliceString(s, e), doc.length, tree, 0, doc.length);
    if (tableAt(tables, span.from, span.to)) continue;
    // 容器里的公式先逐行剥掉容器前缀（containerMathSource），顶层公式取原文。
    const raw = text.slice(span.from, span.to);
    const block = containerMathSource(doc, tree, span) ?? { from: span.from, source: raw.slice(2, -2), raw };
    decos.push(
      Decoration.replace({
        widget: new BlockMathWidget(block.source, block.raw),
        block: true,
      }).range(block.from, span.to),
    );
  }
  return Decoration.set(decos, true);
}
