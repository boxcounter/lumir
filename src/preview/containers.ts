import type { syntaxTree } from "@codemirror/language";
import type { Line } from "@codemirror/state";

// @lezer/common 不是直接依赖（见 lists.ts 同口径），SyntaxNode 类型从 syntaxTree 推导。
type Node = ReturnType<typeof syntaxTree>["topNode"];
type Tree = ReturnType<typeof syntaxTree>;

/** 一行所在的**容器链**（change fix-quote-nesting-layout-dec08）：外 → 内的引用层（Blockquote，
 *  callout 也是 Blockquote），以及每一层竖线之前、上一层内容区里最内的列表项。
 *
 *  容器平移不变量（`editor-live-preview`「Markdown 渲染保真」第 3 项）按这条链递归成立：第 k 层
 *  引用的竖线落在「第 k−1 层内容左缘 + `items[k]` 的项正文列」上，内容左缘再加一条竖线与一份
 *  内距。livePreview（竖线 / 内距 / 外层竖线）与 ListLayout（项正文列的像素值）读同一份链，
 *  层号因此在两边一致（REVIEW.md「同一语义两处真源」条）。纯函数：只读解析树。 */
export interface ContainerChain {
  /** 外 → 内的 Blockquote 节点；空 = 本行不在任何引用里。 */
  readonly quotes: readonly Node[];
  /** 与 `quotes` 等长：`items[k]` 是第 k 层引用外侧、同一段（第 k−1 层内容区 / 文档顶层）里
   *  最内的 ListItem；null = 该层引用直接起于上一层内容左缘。 */
  readonly items: readonly (Node | null)[];
}

const EMPTY: ContainerChain = { quotes: [], items: [] };

/** 本行的容器链。取行尾位置向上走祖先：行尾一定落在本行所属的最内层块里（含 lazy 行与
 *  只有 `>` 的空引用行），不会落到下一行的结构上。 */
export function containerChainAt(tree: Tree, line: Line): ContainerChain {
  if (tree.length < line.to) return EMPTY;
  const path: Node[] = [];
  for (let node: Node | null = tree.resolveInner(line.to, -1); node; node = node.parent) {
    if (node.name === "Blockquote" || node.name === "ListItem") path.push(node);
  }
  if (!path.some((node) => node.name === "Blockquote")) return EMPTY;
  const quotes: Node[] = [];
  const items: (Node | null)[] = [];
  let item: Node | null = null;
  for (let i = path.length - 1; i >= 0; i--) {
    const node = path[i];
    if (node.name === "ListItem") {
      item = node;
      continue;
    }
    quotes.push(node);
    items.push(item);
    item = null;
  }
  return { quotes, items };
}

/** 节点是否嵌在另一个 Blockquote 里（行级装饰只由最外层引用统一写，内层不重复写）。 */
export function hasQuoteAncestor(node: Node): boolean {
  for (let p = node.parent; p; p = p.parent) if (p.name === "Blockquote") return true;
  return false;
}
