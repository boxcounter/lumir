// src/indent-columns.ts — 缩进列的 CommonMark 制表位换算（纯函数，无状态）。
//
// 为什么单独成模块：`src/list-marker-reindent.ts`（Enter 重排后的后代缩进同步，合同
// docs/specs/lists.md L9）与 `src/list-indent.ts`（TAB / SHIFT+TAB 的编号重排）都要把
// 「后代的缩进平移 N 列」。两处必须用同一份制表位口径（CommonMark 4 列）；各写一份正是
// REVIEW.md「同一语义两处真源」要消灭的形态。
//
// 纪律（与 list-indent.ts 同）：本文件不得出现 strip-only 不支持的语法（enum、构造函数
// 参数属性等），只依赖字符串，不 import 任何 CodeMirror 运行时。

/** CommonMark 的制表位宽度：解析器按 4 列展开 tab，与编辑器 tabSize 配置无关。 */
export const COMMONMARK_TAB_SIZE = 4;

/** 文本前 `upto` 个字符的显示列（tab 按 CommonMark 4 列制表位展开）。 */
export function columnAt(text: string, upto: number): number {
  let column = 0;
  for (let i = 0; i < upto; i += 1) {
    column += text[i] === "\t" ? COMMONMARK_TAB_SIZE - (column % COMMONMARK_TAB_SIZE) : 1;
  }
  return column;
}

/** 从 `startColumn` 起，一段文本占用的列数（tab 按绝对列展开）。 */
export function columnSpan(text: string, startColumn = 0): number {
  let column = startColumn;
  for (let i = 0; i < text.length; i += 1) {
    column += text[i] === "\t" ? COMMONMARK_TAB_SIZE - (column % COMMONMARK_TAB_SIZE) : 1;
  }
  return column - startColumn;
}

/** 从 `startColumn` 起生成一段空白，使光标 / marker 恰好落在 `targetColumn`。优先用 tab
 *  停在制表位上，余下列补空格；只用于负向平移删空格不足、必须重写缩进的情况。 */
export function whitespaceToColumn(startColumn: number, targetColumn: number): string {
  let column = startColumn;
  let out = "";
  while (column < targetColumn) {
    const nextTab = column + (COMMONMARK_TAB_SIZE - (column % COMMONMARK_TAB_SIZE));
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
