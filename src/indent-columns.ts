// src/indent-columns.ts — 缩进列的 CommonMark 制表位换算（纯函数，无状态）。
//
// 为什么单独成模块：`src/list-marker-reindent.ts`（Enter 重排后的后代缩进同步，合同
// docs/specs/lists.md L9）与 `src/list-indent.ts`（TAB / SHIFT+TAB 的编号重排）都要把
// 「后代的缩进平移 N 列」。两处必须用同一份制表位口径（CommonMark 4 列）；各写一份正是
// REVIEW.md「同一语义两处真源」要消灭的形态。
//
// 本文件也是**行首引用前缀的文本级解析**的唯一居所（change unify-container-predicates-dec14，盘点报告
// 6.3 的 a2 / a3）。tab 换算一律走 `tabWidthAt` / `columnAt` / `columnSpan`，不在调用点手写 `4 - col % 4`。
// 引用前缀按调用点要回答的问题分成几个函数，字符面不同是因为问题不同：
//
// | 问题 | 函数 | 字符面 |
// |---|---|---|
// | 行首 `>` / 空白连续段在哪结束（宽容扫描，结构已由语法树认定，只找内容起点） | `quotePrefixEnd` | 任意空格 / tab / `>` 混排 |
// | 行首连续段里有几个 `>` | `lineQuoteDepth` | 同上 |
// | 按 CommonMark 剥掉恰好 depth 层引用标记（写入侧要知道分隔空白在哪） | `blockquotePrefixLength` | 每层 0–3 个空格 + `>` + 至多一个空白 |
// | 最后一层 `>` 的分隔符之后还剩几列缩进（判真续行） | `indentColumnsAfterQuotePrefix` | 分隔符只吃一列，tab 余列计缩进 |
// | 前缀里哪些空白段要随 `>` 一起隐藏（渲染层） | `quotePrefixIndentRuns` | 每个 `>` 后的首个空格算分隔符 |
//
// 沿容器链（列表项内容列 + 引用层）逐层剥前缀的是另一个问题，要读语法树，归 `src/preview/containers.ts`
// 的 `containerPrefixLength` / `containerLineSegments`；列表 marker 正则里的引用分组归 `src/preview/lists.ts`
// 的 `MARKER_TEXT_RE`（marker 识别的一部分）。单一真源守卫：tests/unit/single-predicate-guard.test.ts。
//
// 纪律（与 list-indent.ts 同）：本文件不得出现 strip-only 不支持的语法（enum、构造函数
// 参数属性等），只依赖字符串，不 import 任何 CodeMirror 运行时。

/** CommonMark 的制表位宽度：解析器按 4 列展开 tab，与编辑器 tabSize 配置无关。 */
export const COMMONMARK_TAB_SIZE = 4;

/** 第 `column` 列上的 tab 展开占几列（CommonMark 4 列制表位）。 */
export function tabWidthAt(column: number): number {
  return COMMONMARK_TAB_SIZE - (column % COMMONMARK_TAB_SIZE);
}

/** 第 `column` 列上的一个字符占几列：tab 按制表位展开，其余 1 列。 */
export function charColumns(ch: string | undefined, column: number): number {
  return ch === "\t" ? tabWidthAt(column) : 1;
}

/** 文本前 `upto` 个字符的显示列（tab 按 CommonMark 4 列制表位展开）。 */
export function columnAt(text: string, upto: number): number {
  let column = 0;
  for (let i = 0; i < upto; i += 1) {
    column += charColumns(text[i], column);
  }
  return column;
}

/** 从 `startColumn` 起，一段文本占用的列数（tab 按绝对列展开）。 */
export function columnSpan(text: string, startColumn = 0): number {
  let column = startColumn;
  for (let i = 0; i < text.length; i += 1) {
    column += charColumns(text[i], column);
  }
  return column - startColumn;
}

/** 从 `startColumn` 起生成一段空白，使光标 / marker 恰好落在 `targetColumn`。优先用 tab
 *  停在制表位上，余下列补空格；只用于负向平移删空格不足、必须重写缩进的情况。 */
export function whitespaceToColumn(startColumn: number, targetColumn: number): string {
  let column = startColumn;
  let out = "";
  while (column < targetColumn) {
    const nextTab = column + tabWidthAt(column);
    if (nextTab > targetColumn) break;
    out += "\t";
    column = nextTab;
  }
  if (column < targetColumn) out += " ".repeat(targetColumn - column);
  return out;
}

/** 跳过 `depth` 层 CommonMark 引用前缀，返回其后的位置；不足 depth（lazy continuation 等）
 *  返回 0——按「没有可识别的引用前缀」处理，不猜半截结构。每层允许 `>` 前 0–3 个空格。 */
export function blockquotePrefixLength(text: string, depth: number): number {
  let i = 0;
  for (let level = 0; level < depth; level += 1) {
    let spaces = 0;
    while (spaces < 3 && text[i] === " ") {
      i += 1;
      spaces += 1;
    }
    if (text[i] !== ">") return 0;
    i += 1;
    if (text[i] === " " || text[i] === "\t") i += 1;
  }
  return i;
}

/** 一行的引用层数（行首 `>` 链；空格 / tab 视为前缀的一部分）。 */
export function lineQuoteDepth(text: string): number {
  let depth = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === ">") depth += 1;
    else if (ch !== " " && ch !== "\t") break;
    i += 1;
  }
  return depth;
}

/** 一行的空白缩进区间（引用前缀之后到首个非空白之前）；空白行返回 null。 */
export function indentRegion(text: string, depth: number): { start: number; end: number } | null {
  if (/^\s*$/.test(text)) return null;
  const start = depth > 0 ? blockquotePrefixLength(text, depth) : 0;
  let end = start;
  while (end < text.length && (text[end] === " " || text[end] === "\t")) end += 1;
  return { start, end };
}
/** 行首 `>` / 空格 / tab 连续段的结束位置（宽容扫描：不论层数与空白宽度）。不以 `>` 起头的行
 *  返回行首空白之后的位置；全是前缀字符时返回 `text.length`。 */
export function quotePrefixEnd(text: string): number {
  let i = 0;
  while (i < text.length && (text[i] === ">" || text[i] === " " || text[i] === "\t")) i += 1;
  return i;
}

/** 行首容器前缀之后的源码缩进宽（**列数**）：跳过行首空白与每一层 `>`，每层 `>` 之后的第一列是
 *  标记自己的分隔符，返回最后一层之后剩下的缩进列数。tab 按 CommonMark §2.2 展开到 4 列制表位：
 *  `>` 后紧跟 tab 时 tab 占 3 列、其中 1 列是分隔符，剩 2 列算缩进（`> - a` / `>\tb` 的第二行
 *  因此是真续行）。不在引用里时 = 行首空白的列数。 */
export function indentColumnsAfterQuotePrefix(text: string): number {
  let pos = 0;
  let col = 0;
  const advance = () => {
    col += charColumns(text[pos], col);
    pos += 1;
  };
  while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) advance();
  if (text[pos] !== ">") return col;
  let indent = 0;
  while (text[pos] === ">") {
    advance();
    // 分隔符只吃一列：空格整个吃掉；tab 吃掉其中一列，余下的列算缩进。
    let carry = 0;
    if (text[pos] === " ") advance();
    else if (text[pos] === "\t") {
      const before = col;
      advance();
      carry = col - before - 1;
    }
    const start = col;
    while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) advance();
    indent = carry + (col - start);
  }
  return indent;
}

/** 行首引用前缀里要随 `>` 一起隐藏的空白段（行内偏移）：每个 `>` 之后的首个空格是分隔符、不在段内，
 *  其余 `>` 之间的空白各成一段。`trailing`：最后一个 `>`（或行首）之后、正文之前的空白也算一段
 *  （段落 lazy 续行）。 */
export function quotePrefixIndentRuns(text: string, trailing = false): { from: number; to: number }[] {
  const runs: { from: number; to: number }[] = [];
  let pos = 0;
  while (pos < text.length) {
    let start = pos;
    if (pos > 0 && text[pos - 1] === ">" && text[pos] === " ") start = ++pos;
    while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) pos++;
    if (text[pos] !== ">") {
      if (trailing && pos > start && pos < text.length) runs.push({ from: start, to: pos });
      break;
    }
    if (pos > start) runs.push({ from: start, to: pos });
    pos++;
  }
  return runs;
}
