// 容器前缀的剥离（change fix-container-block-geometry-dec09）：容器里块级结构的源码切片——代码块行
// 的前缀隐藏、块级公式交 KaTeX 前的源码——与渲染层共用 containerChainAt 同一份容器链。缺陷背景：
// `> $$` / `> x = y` / `> $$` 把 `>` 当成公式源码交给 KaTeX，渲染成 `>x=y>`。

import { test } from "node:test";
import assert from "node:assert/strict";
import { Text } from "@codemirror/state";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import type { MarkdownParser } from "@lezer/markdown";
import { containerChainAt, containerMathSource, containerPrefixLength } from "../../src/preview/containers.ts";

const parser = (markdownLanguage.parser as MarkdownParser).configure(GFM);

function prefixes(doc: string): string[] {
  const text = Text.of(doc.split("\n"));
  const tree = parser.parse(doc);
  const out: string[] = [];
  for (let n = 1; n <= text.lines; n++) {
    const line = text.line(n);
    out.push(line.text.slice(0, containerPrefixLength(text, line, containerChainAt(tree, line))));
  }
  return out;
}

function mathOf(doc: string) {
  const text = Text.of(doc.split("\n"));
  const tree = parser.parse(doc);
  // 块级公式 span 的定界：首个 `$` 到其后第一个 `$` 之后（与 math.ts 的词法同口径的最小复刻，
  // 只给本用例定位输入；被测的是容器前缀剥离，不是词法）。
  const open = doc.indexOf("$");
  const close = doc.indexOf("$", open + 2);
  const span = open >= 0 && close > open ? { from: open, to: close + 2 } : undefined;
  assert.ok(span, `${JSON.stringify(doc)} 应有块级公式 span`);
  return { text, result: containerMathSource(text, tree, span!) };
}

test("容器前缀：引用 / 嵌套引用 / callout / 列表项内引用 / 引用内列表项内引用，逐行剥到容器内容起点", () => {
  assert.deepEqual(prefixes("> a\n> b"), ["> ", "> "]);
  assert.deepEqual(prefixes("> > a\n> > b"), ["> > ", "> > "]);
  assert.deepEqual(prefixes("> [!note] t\n> body"), ["> ", "> "]);
  assert.deepEqual(prefixes("- outer\n  > a\n  > b"), ["", "  > ", "  > "]);
  assert.deepEqual(prefixes("> - outer\n>   > a"), ["> ", ">   > "]);
  // 代码缩进不是容器前缀：只剥掉 `> `，余下的 4 个空格留给代码。
  assert.deepEqual(prefixes("> ```\n>     indented code\n> ```").slice(1, 2), ["> "]);
  // 顶层行没有容器：前缀为空（顶层渲染逐值不变）。
  assert.deepEqual(prefixes("plain\n- item"), ["", ""]);
  // 只在列表项里：剥到项内容列（无序 2 列、有序 3 列、嵌套 4 列）。
  assert.deepEqual(prefixes("- a\n\n  ```\n  code\n  ```").slice(3, 4), ["  "]);
  assert.deepEqual(prefixes("1. a\n\n   ```\n   code\n   ```").slice(3, 4), ["   "]);
  assert.deepEqual(prefixes("- a\n  - b\n\n    ```\n    code\n    ```").slice(4, 5), ["    "]);
});

test("块级公式在容器里：交 KaTeX 的源码不含 `>`，块级 replace 从首行行首起", () => {
  const { text, result } = mathOf("> $$\n> x = y\n> $$");
  assert.ok(result, "容器里的块级公式走容器路径");
  assert.equal(result!.source, "\nx = y\n", "源码剥掉每行的 `> `");
  assert.equal(result!.raw, "$$\nx = y\n$$");
  assert.equal(result!.from, text.line(1).from, "replace 起点是首行行首（不留只剩前缀的残行）");

  const nested = mathOf("- item\n  > > $$\n  > > a > b\n  > > $$").result;
  assert.equal(nested?.source, "\na > b\n", "正文里的 `>` 原样保留，只剥容器前缀");

  const callout = mathOf("> [!note] t\n> $$\n> e = mc^2\n> $$").result;
  assert.equal(callout?.source, "\ne = mc^2\n");
});

test("首行 `$$` 前有正文：replace 起点不变，但第 2 行起照样剥前缀（评审 r1 P3-2）", () => {
  const doc = "> text $$\n> x = y\n> $$";
  const { result } = mathOf(doc);
  assert.ok(result, "容器里的公式都走容器路径");
  assert.equal(result!.from, doc.indexOf("$$"), "replace 起点仍在 $$（前面是正文）");
  assert.equal(result!.source, "\nx = y\n", "源码不含容器前缀");
  assert.ok(!/(^|\n)\s*>/.test(result!.raw), "raw 里没有以 > 起首的行");
});

test("只在列表项里的公式：剥掉项缩进（评审 r1 P2-1）", () => {
  const doc = "- item\n\n  $$\n  x = y\n  $$";
  const { text, result } = mathOf(doc);
  assert.ok(result, "列表项也是容器");
  assert.equal(result!.source, "\nx = y\n");
  assert.equal(result!.from, text.line(3).from, "replace 起点是首行行首");
});

test("反向用例：顶层公式不走容器路径", () => {
  assert.equal(mathOf("$$\nx = y\n$$").result, null, "顶层公式保持原路径");
});
