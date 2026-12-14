// src/preview/block-nodes.ts — 「遇到哪些语法树节点就停」与列表项归属的唯一定义（change
// unify-container-predicates-dec14，盘点报告 6.3 的 a1 / a7 / a9）。
//
// 为什么单独成模块：这些节点集合此前在 lists / containers / enter-indent / list-indent /
// list-marker-reindent / block-geometry / code-context / block-copy / livePreview 各写一份，成员不一，
// 却没有一处说明「哪个问题用哪个集合」（REVIEW.md「同一语义两处真源」条）。成员不一大多对应不同的
// 问题，所以这里**不合成一个集合**，而是每个问题一个命名集合，调用点按自己要回答的问题选：
//
// | 问题 | 集合 / 函数 | 消费者 |
// |---|---|---|
// | 这个位置在不在块级代码里（围栏 / 缩进代码块） | `CODE_BLOCK_NODES` | enter-indent 的代码块内 Enter、block-copy、livePreview 代码块装饰 |
// | 这个位置在不在代码上下文里（再加行内代码、HTML 块：数学 / wikilink 不在其中识别） | `CODE_CONTEXT_NODES` | code-context.ts |
// | 列表结构穿不进的块（代码块 / 表格 / HTML 块）：列表命令不写、找列表项时到此为止 | `OPAQUE_BLOCK_NODES`、`listItemAt` | enter-indent、list-indent、list-marker-reindent、block-geometry |
// | 渲染层判「本行是不是列表行」时向上走到哪里停（再加 Blockquote：引用里的行由引用层判） | `LIST_LINE_STOP_NODES` | lists.ts `listLineInfo` |
// | setext 候选判定向上走到哪里停（再加标题） | `SETEXT_STOP_NODES` | lists.ts setext 源码隔离与 L6 内容起点 |
// | 容器里的非段落块（再加标题与分隔线：不进列带几何） | `CONTAINER_BLOCK_NODES` | containers.ts `isContainerBlockLine` |
// | 这个围栏块是不是 mermaid（只看 info string） | `isMermaidFence` | mermaid.ts `isMermaidDiagram`、editor.ts 块级 widget 边界 |
//
// `- a` + `  > q` 这类行在 `LIST_LINE_STOP_NODES` 下不是列表行（渲染交给引用层），在 `listItemAt` 下属于外层
// 列表项（Enter 在列表项里续写）：两个问题不同，答案不同是预期，不是分叉。
//
// 纪律：本文件不得出现 strip-only 不支持的语法；只依赖语法树节点的结构接口。新增「遇到哪些节点就停」的判定
// MUST 先在这张表里找问题；找不到就加一行新问题与新集合，不得在调用点手写节点名（单一真源守卫：
// tests/unit/single-predicate-guard.test.ts）。

import type { syntaxTree } from "@codemirror/language";
import type { Text } from "@codemirror/state";

type Tree = ReturnType<typeof syntaxTree>;
type Node = Tree["topNode"];

/** 块级代码：围栏代码块与缩进代码块。 */
export const CODE_BLOCK_NODES: ReadonlySet<string> = new Set(["FencedCode", "CodeBlock"]);

/** 代码上下文：块级代码 + 行内代码 + HTML 块（其中的 `$` / `[[` 不按 Markdown 识别）。 */
export const CODE_CONTEXT_NODES: ReadonlySet<string> = new Set([...CODE_BLOCK_NODES, "InlineCode", "HTMLBlock"]);

/** 列表结构穿不进的块：块级代码、表格、HTML 块。即便嵌在列表项里，其中的行也不归列表命令改写。 */
export const OPAQUE_BLOCK_NODES: ReadonlySet<string> = new Set([...CODE_BLOCK_NODES, "HTMLBlock", "Table"]);

/** 标题节点（ATX 六级 + setext 两级）。 */
export const HEADING_NODES: ReadonlySet<string> = new Set([
  "ATXHeading1", "ATXHeading2", "ATXHeading3", "ATXHeading4", "ATXHeading5", "ATXHeading6",
  "SetextHeading1", "SetextHeading2",
]);

/** 渲染层「本行是不是列表行」的向上停止集合：列表穿不进的块 + 引用（引用里的行由引用层先判）。 */
export const LIST_LINE_STOP_NODES: ReadonlySet<string> = new Set([...OPAQUE_BLOCK_NODES, "Blockquote"]);

/** setext 候选（`- ` 下划线）判定的向上停止集合：列表穿不进的块 + 除 SetextHeading2 外的标题。 */
export const SETEXT_STOP_NODES: ReadonlySet<string> = new Set([...OPAQUE_BLOCK_NODES, ...[...HEADING_NODES].filter((name) => name !== "SetextHeading2")]);

/** 容器里的非段落块：列表穿不进的块 + 分隔线 + 标题（不进列带几何）。 */
export const CONTAINER_BLOCK_NODES: ReadonlySet<string> = new Set([...OPAQUE_BLOCK_NODES, "HorizontalRule", ...HEADING_NODES]);

/** 从 `node` 起向上找最近的 `ListItem`（其父必须是 BulletList / OrderedList）；先命中
 *  `OPAQUE_BLOCK_NODES` 或到达 Document 时返回 null。 */
export function listItemAbove(node: Node | null): Node | null {
  while (node && node.name !== "Document") {
    if (node.name === "ListItem") {
      const list = node.parent;
      return list && (list.name === "BulletList" || list.name === "OrderedList") ? node : null;
    }
    if (OPAQUE_BLOCK_NODES.has(node.name)) return null;
    node = node.parent;
  }
  return null;
}

/** `pos` 处（`side` 方向解析）最近的列表项；语义同 `listItemAbove`。 */
export function listItemAt(tree: Tree, pos: number, side: -1 | 0 | 1 = 1): Node | null {
  return listItemAbove(tree.resolveInner(pos, side));
}

/** 围栏块的 info string 是不是 `mermaid`（去首尾空白后逐字相等）。只回答「这是不是 mermaid 围栏」；
 *  「当前是否渲染成图表」（frontmatter、选区）由 mermaid.ts 的 `isMermaidDiagram` 在此之上判。 */
export function isMermaidFence(doc: Text, node: { getChild(name: string): { from: number; to: number } | null }): boolean {
  const info = node.getChild("CodeInfo");
  return info !== null && doc.sliceString(info.from, info.to).trim() === "mermaid";
}
