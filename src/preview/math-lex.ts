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
// 局部窗口的起点可能切进一个 `$$…$$` 中间，此时窗口内的配对可能与全文不同（窗口外的 `$$` 看不见）。
// 这是窗口版的已知近似，不是本模块要修的行为；与全文的差异由 tests/unit/single-predicate-equivalence.test.ts 量化。
//
// 纪律：本文件不得出现 strip-only 不支持的语法，只依赖 ./lexical 与 @codemirror/state 的 Text 类型。

import type { Text } from "@codemirror/state";
import { findClosingRun, runLen } from "./lexical";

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

/** 文档里 `[from - before, to + after)`（钳到文档范围）这一段文本的公式 span，坐标换回文档绝对位。
 *  窗口口径见文件头：只给光标移动类启发式用，配对真值以全文为准。 */
export function mathSpansInWindow(doc: Text, from: number, to: number, before: number, after: number): MathSpan[] {
  const winFrom = Math.max(0, from - before);
  const winTo = Math.min(doc.length, to + after);
  return findMathSpans(doc.sliceString(winFrom, winTo)).map((span) => ({ from: winFrom + span.from, to: winFrom + span.to, display: span.display }));
}
