// 部分语法树的代码上下文判定（change fix-block-math-partial-tree-dec05）。
//
// 判据是 **state 快照树**，不是 live ParseContext：`syntaxTreeAvailable` 在快照残缺时也会
// 报 true（tests/unit/syntax-tree.ts 的实测）。因此本层覆盖两件事：
//   1) 未知（快照未覆盖）绝不能被当成 outside；
//   2) 快照覆盖整篇（含文档末位）时 inside / outside 的常规分支不变。
import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { codeContextAt } from "../../src/preview/code-context.ts";
import { completeTree } from "./syntax-tree.ts";

type SyntaxTree = ReturnType<typeof syntaxTree>;

/** 只实现 codeContextAt 用到的 `length` + `resolveInner`：链按「叶子 → 根」给。 */
function fakeTree(length: number, chain: string[]): SyntaxTree {
  let node: { name: string; parent: { name: string; parent: unknown } | null } | null = null;
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    node = { name: chain[i], parent: node };
  }
  return {
    length,
    resolveInner: () => node,
  } as unknown as SyntaxTree;
}

test("codeContextAt：快照未覆盖的位置返回 unknown，不返回 outside", () => {
  const tree = fakeTree(100, ["Document"]);
  assert.equal(codeContextAt(tree, 99, 200), "outside", "覆盖范围内的普通位置仍是 outside");
  assert.equal(codeContextAt(tree, 100, 200), "unknown", "快照长度处是解析前沿");
  assert.equal(codeContextAt(tree, 101, 200), "unknown", "前沿之后必须未知");
  assert.equal(codeContextAt(tree, 150, 200), "unknown");
});

test("codeContextAt：未知优先于节点链（未覆盖时不拿残缺链做否定证据）", () => {
  const tree = fakeTree(100, ["CodeText", "FencedCode", "Document"]);
  assert.equal(codeContextAt(tree, 50, 200), "inside");
  assert.equal(codeContextAt(tree, 120, 200), "unknown");
});

test("codeContextAt：覆盖整篇时文档末位也有确定答案", () => {
  assert.equal(codeContextAt(fakeTree(200, ["Document"]), 200, 200), "outside");
  assert.equal(codeContextAt(fakeTree(200, ["CodeText", "CodeBlock", "Document"]), 200, 200), "inside");
});

test("codeContextAt：非法位置按 unknown 处理", () => {
  const tree = fakeTree(100, ["Document"]);
  assert.equal(codeContextAt(tree, -1, 200), "unknown");
  assert.equal(codeContextAt(tree, 201, 200), "unknown");
});

test("codeContextAt：真实完整树上的围栏 / 缩进 / HTML 块与普通段落", () => {
  const doc = [
    "# PT",
    "",
    "```text",
    "$$",
    "\\text{F}",
    "$$",
    "```",
    "",
    "    $$",
    "    \\text{I}",
    "    $$",
    "",
    "<div>",
    "$$",
    "\\text{H}",
    "$$",
    "</div>",
    "",
    "paragraph $$O$$",
    "",
  ].join("\n");
  const state = EditorState.create({ doc, extensions: [markdown()] });
  const full = completeTree(state);
  const tree = syntaxTree(full);
  assert.equal(tree.length, full.doc.length, "completeTree 必须给出覆盖整篇的快照");
  const at = (needle: string): number => {
    const pos = full.doc.toString().indexOf(needle);
    assert.ok(pos >= 0, `fixture 缺少 ${needle}`);
    return pos;
  };
  assert.equal(codeContextAt(tree, at("\\text{F}"), full.doc.length), "inside");
  assert.equal(codeContextAt(tree, at("\\text{I}"), full.doc.length), "inside");
  assert.equal(codeContextAt(tree, at("\\text{H}"), full.doc.length), "inside");
  assert.equal(codeContextAt(tree, at("paragraph"), full.doc.length), "outside");
});

test("codeContextAt：真实节点链 + 截断快照长度时，前沿之后为 unknown", () => {
  const doc = ["# PT", "", "paragraph", "", "    $$", "    \\text{DEEP-CODE}", "    $$", ""].join("\n");
  const state = completeTree(EditorState.create({ doc, extensions: [markdown()] }));
  const full = syntaxTree(state);
  const target = state.doc.toString().indexOf("\\text{DEEP-CODE}");
  assert.ok(target > 0);
  const truncated = {
    length: target,
    resolveInner: full.resolveInner.bind(full),
  } as unknown as SyntaxTree;
  assert.equal(codeContextAt(full, target, state.doc.length), "inside");
  assert.equal(codeContextAt(truncated, target, state.doc.length), "unknown");
});
