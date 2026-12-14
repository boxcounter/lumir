// src/preview/math-lex.ts — 公式词法：`$…$` / `$$…$$` span 的唯一扫描器，与按窗口取 span 的唯一入口
// （change unify-container-predicates-dec14，盘点报告 6.3 的 a6）。
//
// 三种窗口回答三个不同的问题，各自固定在一处，调用点不再自己切窗口：
//
// | 问题 | 窗口 | 居所 |
// |---|---|---|
// | 块级公式装饰：`$$` 配对的真值（跨行配对必须从文档起点扫） | 全文 | math.ts `analyzeMathDocument`（经 math-lex-cache 缓存） |
// | 行内公式装饰：一行里有哪些 `$…$`（行内 span 不跨行） | 逐行 | math.ts `collectInlineMath` |
// | 光标移动的启发式（块级 widget 边界、跨越公式的水平移动）：只要光标附近的 span | 局部窗口 | 本文件 `mathSpansInWindow`，editor.ts 两处调用 |
//
// 局部窗口只决定「取哪一段」，不决定「怎么配对」：配对 MUST 读全文扫描结果（docs/specs/editor-caret.md C7）。
// 曾经的实现把窗口文本单独再扫一遍，窗口起点切进一个 >4KB 的 `$$…$$` 中间时，窗口外的开启 `$$`
// 看不见，配对整体错位（多出不存在的块级 span、丢掉真实的行内 span）。现在窗口版从
// documentMathSpans 取全文 span 再按窗口截取：有 `$$` 的文档与 mathBlockSet 共用 math-lex-cache 的
// 同一份缓存（零额外扫描）；没有 `$$` 的文档按 Text 惰性扫一次全文（1MB 约 3ms，每份 Text 至多一次）。
//
// 纪律：本文件不得出现 strip-only 不支持的语法，只依赖 ./lexical 与 @codemirror/state 的 Text 类型。

import type { Text } from "@codemirror/state";
import { findClosingRun, runLen } from "./lexical";
import { mathLexFacts, type MathLexFacts } from "./math-lex-cache";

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

/** 首次遇到某份 Text 时做词法事实：逐行存在性检查，有 `$$` 才读全文 + findMathSpans。
 *  与 math.ts `mathBlockSet` 共用（同一个函数作 mathLexFacts 的 analyze，缓存条目同源）。 */
export function analyzeMathDocument(doc: Text): MathLexFacts {
  for (let n = 1; n <= doc.lines; n += 1) {
    if (doc.line(n).text.includes("$$")) {
      const text = doc.sliceString(0, doc.length);
      return { hasDisplay: true, text, spans: findMathSpans(text) };
    }
  }
  return { hasDisplay: false };
}

const noDisplaySpans = new WeakMap<Text, readonly MathSpan[]>();

/** 全文扫描的公式 span（按 from 升序、互不重叠），按 Text 身份缓存。 */
export function documentMathSpans(doc: Text): readonly MathSpan[] {
  const facts = mathLexFacts(doc, analyzeMathDocument);
  if (facts.spans !== undefined) return facts.spans;
  let spans = noDisplaySpans.get(doc);
  if (spans === undefined) {
    spans = findMathSpans(doc.sliceString(0, doc.length));
    noDisplaySpans.set(doc, spans);
  }
  return spans;
}

/** 与 `[from - before, to + after)`（钳到文档范围）相交的全文公式 span（整条，坐标为文档绝对位）。
 *  配对真值是全文扫描（C7）：结果恒为 documentMathSpans 的一个连续子序列。 */
export function mathSpansInWindow(doc: Text, from: number, to: number, before: number, after: number): MathSpan[] {
  const winFrom = Math.max(0, from - before);
  const winTo = Math.min(doc.length, to + after);
  const spans = documentMathSpans(doc);
  // 二分找第一条 to > winFrom 的 span（spans 按位置升序且不重叠，to 同样升序）。
  let lo = 0;
  let hi = spans.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (spans[mid].to > winFrom) hi = mid;
    else lo = mid + 1;
  }
  const out: MathSpan[] = [];
  for (let k = lo; k < spans.length && spans[k].from < winTo; k++) out.push(spans[k]);
  return out;
}