// 行内构造「此刻是否处于渲染态」的单一判据（change fix-emphasis-nested-inline-dec12，评审 r1 P2-1 / P3-3、
// r1-delta P2-1）。
//
// 装饰层（livePreview.ts 的 collectSyntaxDecorations）在渲染态隐藏强调定界符与链接的 `](target)`，
// 指针落点修正（hidden-tail-caret.ts，M539）只在这些隐藏段真的被隐藏时才修正落点——两处回答的是
// 同一个问题，判据 MUST 只有这一份（REVIEW.md「同一语义两处真源」条）。装饰层是一次自上而下的遍历，
// 某个祖先分支 `return false` 就剪掉整棵子树；落点修正从一个节点出发，必须把装饰层**全部**会剪掉
// 这个节点的祖先 / 上下文都问一遍，否则「装饰层没隐藏、落点修正却当它隐藏了」：
//   - 块上下文：节点完全落在 frontmatter 块内、或落在降级表格内（装饰层第一句剪枝）；
//   - 强调祖先显露：自身含端点相接（M168），或 callout 内容行被触及（M119）；
//   - 标准链接祖先显露：标准链接（`]` 紧跟 `(target)`）被选区严格触及（M145，整条显露含显示文本内的强调标记）；
//   - 标准图片祖先：图片整体换成 widget，alt 里的构造不装饰（无 `(target)` 的 `![S]` 不是图片、不剪枝，
//     `![[…]]` 嵌入按 wikilink 区间剪枝；change fix-bracket-bare-url-link-dec12）；
//   - wikilink 词法区间：`[[…]]` 内层在语法树里是无 `(target)` 的 `Link`，归 wikilink 层（collectWikilinks）
//     整体处理，装饰层不进入它的子树。
// 无 `(target)` 的其它方括号文本（`[甲 **粗体** 乙]`、`[甲 https://x 乙]`、引用式链接的引用点）不剪枝：按普通文本继续下钻
//（r1-delta P3-1）。blocked 链接（白名单外 scheme）未被触及时同样继续下钻、不剪枝。
// 相接口径与判据选区仍出自 ./reveal-gate，本模块只做节点层的组合。

import type { EditorState, Text } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { detectCallout } from "./callout";
import type { CalloutInfo } from "./callout";
import { detectFrontmatter, frontmatterBlockField } from "./frontmatter";
import type { FrontmatterBlock } from "./frontmatter";
import { standardImageTarget, standardLinkParts } from "./links";
import { rangeRevealsSource, touchesSource } from "./reveal-gate";
import { findTables, tableAt } from "./table";
import type { TableModel } from "./table";
import { withinWikilinkSpan } from "./wikilinks";

// @lezer/common 不是直接依赖（livePreview.ts 同口径），SyntaxNode 类型从 syntaxTree 推导。
type SyntaxNode = ReturnType<typeof syntaxTree>["topNode"];

/** Blockquote 节点 → callout 判定；装饰层传入带缓存的版本，其余调用方用缺省实现。 */
export type CalloutOf = (blockquote: SyntaxNode) => CalloutInfo | null;

/** 装饰层剪枝用的块上下文：装饰层每次重建算一次传入；落点修正不传，按需从 state 现算。 */
export interface BlockContext {
  frontmatter: FrontmatterBlock | null;
  tables: readonly TableModel[];
}

export function isEmphasisNode(node: { name: string }): boolean {
  return node.name === "StrongEmphasis" || node.name === "Emphasis" || node.name === "Strikethrough";
}

/** 块上下文剪枝：范围完全落在 frontmatter 块内，或落在降级表格内——这些位置一律保持原文。 */
export function prunedByBlockContext(ctx: BlockContext, from: number, to: number): boolean {
  const fm = ctx.frontmatter;
  if (fm !== null && from >= fm.from && to <= fm.to) return true;
  return tableAt(ctx.tables, from, to)?.degraded === true;
}

/** 落点修正侧现算块上下文：frontmatter 取 livePreview 装的同一个 StateField（缺省时现检测），
 *  表格只在节点有 `Table` 祖先时按该表范围跑同一份 findTables。 */
function blockContextOf(state: EditorState, node: SyntaxNode): BlockContext {
  const frontmatter = state.field(frontmatterBlockField, false) ?? detectFrontmatter(state.doc);
  for (let p = node.parent; p; p = p.parent) {
    if (p.name !== "Table") continue;
    const { doc } = state;
    const tables = findTables((s, e) => doc.sliceString(s, e), doc.length, syntaxTree(state), p.from, p.to);
    return { frontmatter, tables };
  }
  return { frontmatter, tables: [] };
}

/** 节点是否在某个 callout（Blockquote 且 detectCallout 命中）之内。 */
function insideCallout(state: EditorState, node: SyntaxNode, calloutOf?: CalloutOf): boolean {
  for (let p = node.parent; p; p = p.parent) {
    if (p.name !== "Blockquote") continue;
    if ((calloutOf ? calloutOf(p) : detectCallout(state.doc, p)) !== null) return true;
  }
  return false;
}

/** callout 内容行的行级显露（M119）：选区严格触及节点所跨的行，且节点在 callout 内。 */
export function calloutLineRevealsSource(state: EditorState, node: SyntaxNode, calloutOf?: CalloutOf): boolean {
  const { doc } = state;
  return touchesSource(state, doc.lineAt(node.from).from, doc.lineAt(node.to).to) && insideCallout(state, node, calloutOf);
}

/** 强调范围**自身**是否显露（不看祖先）：含端点相接（M168）或 callout 内容行被触及（M119）。 */
export function emphasisRevealsSelf(state: EditorState, node: SyntaxNode, calloutOf?: CalloutOf): boolean {
  return rangeRevealsSource(state, node.from, node.to) || calloutLineRevealsSource(state, node, calloutOf);
}

/** 无 `(target)` 的 `Link` 节点（方括号文本 / 引用点 / wikilink 内层）是否归 wikilink 层、装饰层不进入。 */
export function linkWithoutTargetPrunes(doc: Text, node: SyntaxNode): boolean {
  return withinWikilinkSpan(doc, node.from, node.to);
}

/** `Image` 节点是否剪掉子树：标准图片（有 `(target)`）整体换成 widget；落在 wikilink 词法区间（`![[…]]` 嵌入）归
 *  wikilink 层。无 `(target)` 的 `![S]` 不是图片（change fix-bracket-bare-url-link-dec12），按方括号文本继续下钻。
 *  wikilink 那半句是防御性冗余（评审 r1 P3-2，有意保留）：现行语法树里 `![[x]]` 的内层 `Link` 已由 linkWithoutTargetPrunes
 *  剪掉，这半句不改变任何输出；保留它让嵌入的归属不依赖那个内层 `Link` 的存在（形状假设由 bracket-link-shape 单测钉住）。 */
export function imagePrunesSubtree(doc: Text, node: SyntaxNode): boolean {
  return standardImageTarget(node, (from, to) => doc.sliceString(from, to)) !== null || withinWikilinkSpan(doc, node.from, node.to);
}

/** 祖先链（不含 node 自身）上是否有装饰层会剪掉 node 的分支。 */
function prunedByAncestors(state: EditorState, node: SyntaxNode, calloutOf?: CalloutOf): boolean {
  const { doc } = state;
  for (let p = node.parent; p; p = p.parent) {
    if (isEmphasisNode(p)) {
      if (emphasisRevealsSelf(state, p, calloutOf)) return true;
    } else if (p.name === "Image") {
      if (imagePrunesSubtree(doc, p)) return true;
    } else if (p.name === "Link") {
      if (standardLinkParts(p, doc) === null) {
        if (linkWithoutTargetPrunes(doc, p)) return true;
      } else if (touchesSource(state, p.from, p.to)) {
        return true;
      }
    }
  }
  return false;
}

/** 强调范围是否处于渲染态（定界符被隐藏）：不在剪枝的块上下文里、自身未显露、没有剪掉它的祖先。 */
export function emphasisRendered(state: EditorState, node: SyntaxNode, calloutOf?: CalloutOf, ctx?: BlockContext): boolean {
  if (prunedByBlockContext(ctx ?? blockContextOf(state, node), node.from, node.to)) return false;
  return !emphasisRevealsSelf(state, node, calloutOf) && !prunedByAncestors(state, node, calloutOf);
}

/** 标准链接节点是否处于渲染态（就显露而言）：不在剪枝的块上下文里、自身未被严格触及、没有剪掉它
 *  的祖先。形态（blocked / 无 `(target)`）不在此判——调用方另用 links.ts 的形态判据。 */
export function linkRendered(state: EditorState, node: SyntaxNode, calloutOf?: CalloutOf, ctx?: BlockContext): boolean {
  if (prunedByBlockContext(ctx ?? blockContextOf(state, node), node.from, node.to)) return false;
  return !touchesSource(state, node.from, node.to) && !prunedByAncestors(state, node, calloutOf);
}
