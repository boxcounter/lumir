// GFM 脚注的 lezer 解析扩展（change add-gfm-footnotes-dec19，design §1）。
//
// @lezer/markdown 1.8.3 没有脚注支持；本模块按 micromark-extension-gfm-footnote 的语法写一个
// `MarkdownConfig`，与上游 `Table` / `Strikethrough` 同层，装配在 `GFM` 旁边（src/editor.ts 的
// markdownConfig 与 src/preview/attachments.ts 的摘录解析器）。
//
// 可替换性合同：脚注节点名只出现在本文件与适配模块 src/preview/footnotes.ts（结构断言
// tests/unit/footnote-structure.test.ts）。上游将来提供官方扩展时，换掉本文件并改适配模块里的
// 节点名映射即可，下游不动。
//
// 语法（micromark gfm-footnote 的 BNF）：
//   - 标签：`[^` + 1–999 个码位 + `]`；码位不含空白、换行与未转义的 `[` `]`；`\[` `\]` `\\` 是转义
//     （各计 2 个码位）。
//   - 引用点 `[^label]`：行内构造，先于标准链接认领；`]` 紧跟 `(` 时让给标准链接（design §2：
//     GitHub 实际渲染无法离线核对，按「标准链接优先」保持既有可点链接不变）。
//   - 定义 `[^label]: 正文`：容器块；`:` 之后的空白被吃掉（不会形成缩进代码）；后续行缩进 4 列
//     （空格或 Tab）延续，空行不结束定义，惰性续行由 lezer 的段落续行机制承接；定义可打断段落
//     （micromark 的 document 级容器不检查 interrupt）；定义内可嵌套定义。
// 新节点 MUST NOT 带 `tags.link`：不声明 style，语法高亮层因此不给脚注上链接色。

import type { BlockContext, InlineContext, Line, MarkdownConfig } from "@lezer/markdown";

/** 标签码位上限（micromark `linkReferenceSizeMax`）。 */
export const FOOTNOTE_LABEL_MAX = 999;

/** 读一个脚注标签：`text[at]` 是 `[`。合法时返回 `]` 之后的位置，否则 -1。 */
export function scanFootnoteLabel(text: string, at: number): number {
  if (text.charCodeAt(at) !== 91 /* [ */ || text.charCodeAt(at + 1) !== 94 /* ^ */) return -1;
  let size = 0;
  let i = at + 2;
  while (i < text.length) {
    if (size > FOOTNOTE_LABEL_MAX) return -1;
    const code = text.codePointAt(i)!;
    if (code === 93 /* ] */) return size === 0 ? -1 : i + 1;
    if (code === 91 /* [ */ || code === 32 || code === 9 || code === 10 || code === 13) return -1;
    const width = code > 0xffff ? 2 : 1;
    size++;
    i += width;
    if (code === 92 /* \ */) {
      const next = text.charCodeAt(i);
      if (next === 91 || next === 92 || next === 93) {
        size++;
        i++;
      }
    }
  }
  return -1;
}

/** 行（自 `pos` 起）是不是定义起始：返回 `]:` 之后的位置，否则 -1。缩进代码（相对基准 ≥4 列）不算。 */
function definitionStart(line: Line): number {
  if (line.indent >= line.baseIndent + 4) return -1;
  const end = scanFootnoteLabel(line.text, line.pos);
  if (end < 0 || line.text.charCodeAt(end) !== 58 /* : */) return -1;
  return end + 1;
}

export const footnoteSyntax: MarkdownConfig = {
  defineNodes: [
    {
      name: "FootnoteDefinition",
      block: true,
      // 续行：空行照收；否则须比定义所在基准多缩进 4 列。不满足时返回 false，lezer 关闭本容器——
      // 若当前叶块是段落，该行作为惰性续行并入（与引用块 / 列表项同一机制）。
      composite(_cx: BlockContext, line: Line, value: number): boolean {
        if (line.next < 0) return true;
        if (line.indent < line.baseIndent + value) return false;
        line.moveBaseColumn(line.baseIndent + value);
        return true;
      },
    },
    "FootnoteDefinitionLabel",
    "FootnoteReference",
  ],
  parseBlock: [
    {
      name: "FootnoteDefinition",
      parse(cx: BlockContext, line: Line): boolean | null {
        const after = definitionStart(line);
        if (after < 0) return false;
        cx.startComposite("FootnoteDefinition", line.pos, 4);
        cx.addElement(cx.elt("FootnoteDefinitionLabel", cx.lineStart + line.pos, cx.lineStart + after));
        line.moveBase(after);
        return null;
      },
      endLeaf(_cx: BlockContext, line: Line): boolean {
        return definitionStart(line) >= 0;
      },
      before: "LinkReference",
    },
  ],
  parseInline: [
    {
      name: "FootnoteReference",
      parse(cx: InlineContext, next: number, pos: number): number {
        if (next !== 91 /* [ */ || cx.char(pos + 1) !== 94 /* ^ */) return -1;
        const local = pos - cx.offset;
        const end = scanFootnoteLabel(cx.text, local);
        if (end < 0) return -1;
        // `[^x](url)`：标准链接优先（design §2）。
        if (cx.text.charCodeAt(end) === 40 /* ( */) return -1;
        return cx.addElement(cx.elt("FootnoteReference", pos, end + cx.offset));
      },
      before: "Link",
    },
  ],
};
