// 「某个位置是否落在代码上下文里」的单一判据（change add-image-quote-to-chat 的模块图拆分）。
//
// 为什么单独一个模块：`src/preview/math.ts` 里原本导出它，但 math.ts 有**参数属性**构造器——
// `tests/unit` 的 Node strip-only 类型剥离会直接抛 `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`（同
// `src/session-kind.ts` / `src/paste-image.ts` 的拆法）。选区图片枚举（`attachments.ts` 的
// `collectImageRefs`）需要在零 DOM 单测里直接跑，而它必须与装饰层用**同一份**代码上下文判据
//（REVIEW.md 「同一语义两处真源」条：MUST NOT 在枚举层另写一份节点名集合）。
//
// 语义：pos 落在 fenced / indented / inline code 或 HTML block 内即内；确定不在这些节点内即外；
// **当前 state 快照树尚未覆盖 pos** 时为未知（change fix-block-math-partial-tree-dec05）。
// `syntaxTree(state)` 是事务快照，不是正在推进的 ParseContext；`syntaxTreeAvailable` 的
// live context 已推进时快照仍可能残缺（tests/unit/syntax-tree.ts 的实测）。未知 MUST NOT 被
// 调用方当作「确定不在代码里」——数学 / wikilink 装饰在未知时暂不发布，等树推进后的重算。
//
// 覆盖判据：快照树长度 === 文档长度时整篇已覆盖（含文档末位）；否则只有 `pos < tree.length`
// 才算覆盖，`pos === tree.length` 是解析前沿，仍属未知。只读语法树，零 DOM。

import { syntaxTree } from "@codemirror/language";

const CODE_NODE_NAMES = new Set(["FencedCode", "CodeBlock", "InlineCode", "HTMLBlock"]);

export type CodeContext = "inside" | "outside" | "unknown";

/**
 * pos 的代码上下文：inside / outside / unknown。
 *
 * `docLength` 用来区分「快照树已覆盖整篇」与「只覆盖前缀」：快照长度等于文档长度时末位也算
 * 覆盖（文档末尾的光标需要 outside/inside 的确定答案）；否则快照长度处是解析前沿，未知。
 */
export function codeContextAt(
  tree: ReturnType<typeof syntaxTree>,
  pos: number,
  docLength: number,
): CodeContext {
  if (pos < 0 || pos > docLength) return "unknown";
  const covered = tree.length === docLength ? pos <= docLength : pos < tree.length;
  if (!covered) return "unknown";
  let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = null;
  try {
    node = tree.resolveInner(pos, 0);
  } catch {
    return "unknown";
  }
  while (node) {
    if (CODE_NODE_NAMES.has(node.name)) return "inside";
    node = node.parent;
  }
  return "outside";
}
