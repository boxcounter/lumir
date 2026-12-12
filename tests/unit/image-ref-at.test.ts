// src/preview/links.ts 的图片相关查询（change add-image-reveal-and-cmd-enter-dec12）：
//   - `standardLinkAt` 向上找链接时穿过图片节点——套在链接里的图片判到外层链接（Alex 2026-12-12：外层链接优先）；
//   - `imageRefAt` 给出光标处的图片引用区间（标准 `![alt](path)` 与 `![[file]]`），起点算、终点不算。
// 用真 `EditorState` + 真 markdown parser（先例 literal-link.test.ts）。负向断言旁边都有同文档的命中对照。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { imageRefAt, standardLinkAt } from "../../src/preview/links.ts";
import { completeTree } from "./syntax-tree.ts";

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];
const stateOf = (doc: string): EditorState => completeTree(EditorState.create({ doc, extensions: MD }));
const at = (doc: string, needle: string, offset = 0): number => {
  const i = doc.indexOf(needle);
  assert.ok(i >= 0, "fixture 里找不到 " + needle);
  return i + offset;
};

test("套在链接里的图片：图片部分与目标部分都判到外层链接（外层链接优先）", () => {
  const doc = "前言。\n\n[![徽章](assets/b.svg)](https://example.invalid/x)\n";
  const state = stateOf(doc);
  for (const pos of [at(doc, "![徽章"), at(doc, "![徽章", 3), at(doc, "assets/b.svg", 2), at(doc, "example.invalid")]) {
    const link = standardLinkAt(state, pos);
    assert.ok(link, "位置 " + pos + " 应判到外层链接");
    assert.equal(link.form.kind, "external");
    assert.equal(link.form.kind === "external" ? link.form.url : "", "https://example.invalid/x");
  }
});

test("不在链接里的图片不是链接；同文档里的链接照常命中（对照）", () => {
  const doc = "![示例图](assets/sample.svg)\n\n[站点](https://example.invalid/site)\n";
  const state = stateOf(doc);
  assert.equal(standardLinkAt(state, at(doc, "示例图")), null);
  assert.equal(standardLinkAt(state, at(doc, "assets/sample")), null);
  assert.ok(standardLinkAt(state, at(doc, "站点")));
});

test("imageRefAt：标准图片起点与内部命中、终点不命中；区间等于引用原文", () => {
  const src = "![示例图](assets/sample.svg)";
  const doc = "前言。\n\n" + src + "\n";
  const state = stateOf(doc);
  const from = at(doc, src);
  const to = from + src.length;
  for (const pos of [from, from + 1, from + 10, to - 1]) assert.deepEqual(imageRefAt(state, pos), { from, to }, "位置 " + pos);
  assert.equal(imageRefAt(state, to), null, "终点不算");
  assert.equal(imageRefAt(state, from - 1), null, "起点之前不算");
});

test("imageRefAt：方言嵌入命中；普通 wikilink 不命中", () => {
  const doc = "![[sample.svg]] 与 [[笔记]]\n";
  const state = stateOf(doc);
  assert.deepEqual(imageRefAt(state, 0), { from: 0, to: "![[sample.svg]]".length });
  assert.deepEqual(imageRefAt(state, 5), { from: 0, to: "![[sample.svg]]".length });
  assert.equal(imageRefAt(state, at(doc, "[[笔记]]", 2)), null);
});

test("imageRefAt：首尾相接的两张图，共用位置归后一张", () => {
  const a = "![a](a.png)";
  const b = "![b](b.png)";
  const doc = a + b + "\n";
  const state = stateOf(doc);
  assert.deepEqual(imageRefAt(state, a.length), { from: a.length, to: a.length + b.length });
  assert.deepEqual(imageRefAt(state, a.length - 1), { from: 0, to: a.length });
});

test("imageRefAt：套在链接里的图片也给出图片区间（取图是否执行由调用方按「链接先于图片」决定）", () => {
  const img = "![徽章](assets/b.svg)";
  const doc = "[" + img + "](https://example.invalid/x)\n";
  const state = stateOf(doc);
  assert.deepEqual(imageRefAt(state, 2), { from: 1, to: 1 + img.length });
  assert.equal(imageRefAt(state, at(doc, "example")), null);
});

test("imageRefAt：无 (target) 的 ![S] 不是图片（与 fix-bracket-bare-url-link-dec12 同一判据）", () => {
  const doc = "![https://example.invalid/x] 与 ![y](b.png)\n";
  const state = stateOf(doc);
  assert.equal(imageRefAt(state, 3), null);
  assert.ok(imageRefAt(state, at(doc, "![y]", 2)), "对照：标准图片命中");
});

test("imageRefAt：代码里的图片语法不算", () => {
  const doc = "`![x](a.png)`\n\n```\n![[a.png]]\n```\n\n![y](b.png)\n";
  const state = stateOf(doc);
  assert.equal(imageRefAt(state, 3), null);
  assert.equal(imageRefAt(state, at(doc, "![[a.png]]", 2)), null);
  assert.ok(imageRefAt(state, at(doc, "![y]", 2)), "对照：正文图片命中");
});
