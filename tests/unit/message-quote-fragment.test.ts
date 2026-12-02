// tests/unit/message-quote-fragment.test.ts —— 消息摘录跳回的渲染文本投影、片段匹配与几何
// （change fix-message-quote-fragment-dec02）。
//
// 合同见 change design.md §3–§6：
//   - 投影带 offset → TextNode 映射，覆盖段落、`<br>`、行内拆分、列表、表格、`pre`、多 body；
//   - 精确匹配优先，去空白（折叠空白为单空格）匹配兜底；多命中一律判歧义，不猜第一个；
//   - 几何：片段适配可视区则居中，超高则起始行顶部对齐并留上下文；上下界钳制。
//
// 零 DOM：投影只依赖 nodeType / nodeValue / childNodes / tagName，本文件用最小结构替身驱动。
// 真 DOM 的 Range 构建与滚动由 tests/visual/scenes/m423-message-excerpt.spec.ts 覆盖。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FRAGMENT_CONTEXT_PX,
  fragmentEndpoints,
  fragmentScrollTop,
  locateRenderedFragment,
  messageScrollTop,
  projectRenderedText,
  type ProjectedText,
} from "../../src/message-quote-fragment.ts";

// ---------------------------------------------------------------------------
// 最小 DOM 替身（只覆盖投影用到的四个属性）
// ---------------------------------------------------------------------------

class FakeText {
  readonly nodeType = 3;
  readonly nodeValue: string;
  constructor(nodeValue: string) {
    this.nodeValue = nodeValue;
  }
}

class FakeEl {
  readonly nodeType = 1;
  readonly tagName: string;
  readonly childNodes: FakeNode[];
  readonly classes = new Set<string>();
  constructor(tagName: string, childNodes: FakeNode[] = []) {
    this.tagName = tagName;
    this.childNodes = childNodes;
  }
  get classList(): { contains(name: string): boolean } {
    return { contains: (name: string) => this.classes.has(name) };
  }
}

type FakeNode = FakeText | FakeEl;

const text = (value: string): FakeText => new FakeText(value);
const el = (tagName: string, ...children: FakeNode[]): FakeEl => new FakeEl(tagName, children);

function project(...roots: FakeNode[]): ProjectedText {
  return projectRenderedText(roots as unknown as Node[]);
}

// --- 投影 -------------------------------------------------------------------

test("投影：行内拆分直接拼接，强调 / 行内代码不引入分隔符", () => {
  const p = project(el("P", text("Alpha "), el("STRONG", text("bold")), text(" tail.")));
  assert.equal(p.text, "Alpha bold tail.\n");
  assert.equal(p.segments.length, 3);
  // 第二个文本节点 "bold" 在投影里的区间是 [6, 10)。
  assert.equal(p.segments[1].start, 6);
  assert.equal(p.segments[1].end, 10);
  assert.equal((p.segments[1].node as unknown as FakeText).nodeValue, "bold");
});

test("投影：<br> → 换行；块边界 → 换行；列表项之间一个换行", () => {
  assert.equal(project(el("P", text("Line one"), el("BR"), text("Line two"))).text, "Line one\nLine two\n");
  assert.equal(project(el("DIV", el("P", text("a")), el("P", text("b")))).text, "a\nb\n");
  assert.equal(
    project(el("UL", el("LI", text("one")), el("LI", text("two")))).text,
    "one\ntwo\n",
  );
});

test("投影：表格单元格之间 \\t、行之间 \\n；pre 内部换行原样", () => {
  const table = el(
    "TABLE",
    el("THEAD", el("TR", el("TH", text("H1")), el("TH", text("H2")))),
    el("TBODY", el("TR", el("TD", text("A1")), el("TD", text("B2")))),
  );
  assert.equal(project(table).text, "H1\tH2\nA1\tB2\n");
  assert.equal(project(el("PRE", text("pre line1\npre line2"))).text, "pre line1\npre line2\n");
});

test("投影：消息的全部 body 都参与，body 之间以空行连接（不只第一个）", () => {
  const first = el("DIV", el("P", text("first segment")));
  const second = el("DIV", el("P", text("second segment with target")));
  const p = project(first, second);
  assert.ok(p.text.includes("first segment"));
  assert.ok(p.text.includes("second segment with target"));
  assert.ok(p.text.indexOf("second segment") > p.text.indexOf("first segment"));
});

test("投影：引用 / 消息摘录卡片正文不进入投影（卡片自指不得制造假歧义）", () => {
  const card = el("DIV", el("DIV", text("QUOTE-TARGET")));
  card.classes.add("lumir-hp-qcard");
  const p = project(el("DIV", el("P", text("原文 QUOTE-TARGET 问题")), card));
  assert.equal(p.text, "原文 QUOTE-TARGET 问题\n");
  assert.equal(locateRenderedFragment(p, "QUOTE-TARGET").kind, "unique");
});

test("投影：script / style / svg 子树不进入文本", () => {
  const p = project(
    el(
      "DIV",
      el("P", text("visible"), el("SCRIPT", text("hidden script"))),
      el("SVG", el("TEXT", text("hidden icon text"))),
      el("P", text("tail")),
    ),
  );
  assert.equal(p.text, "visible\ntail\n");
});

// --- 匹配 -------------------------------------------------------------------

function unique(projection: ProjectedText, quote: string): { from: number; to: number } {
  const located = locateRenderedFragment(projection, quote);
  assert.equal(located.kind, "unique", `期望唯一命中，实际 ${located.kind}`);
  if (located.kind !== "unique") throw new Error("unreachable");
  return { from: located.from, to: located.to };
}

test("精确匹配：同一段落内的片段唯一命中，区间覆盖原文", () => {
  const p = project(el("P", text("先读结论再读论证，倒序阅读。")));
  const { from, to } = unique(p, "结论再读");
  assert.equal(p.text.slice(from, to), "结论再读");
});

test("精确匹配：同一片段出现两次 → 歧义，不取第一个", () => {
  const p = project(el("P", text("重复片段 A。重复片段 B。")));
  assert.equal(locateRenderedFragment(p, "重复片段").kind, "ambiguous");
});

test("去空白兜底：跨段落选区（浏览器给 \\n\\n、投影给 \\n）仍唯一命中", () => {
  const p = project(el("DIV", el("P", text("Alpha bold tail.")), el("P", text("Second paragraph"))));
  const { from, to } = unique(p, "Alpha bold tail.\n\nSecond paragraph");
  assert.equal(p.text.slice(from, to), "Alpha bold tail.\nSecond paragraph");
});

test("去空白兜底：表格单元格之间 \\t 与选区 \\t 不同形也可命中", () => {
  const p = project(el("TABLE", el("TR", el("TD", text("H1")), el("TD", text("H2")))));
  const { from, to } = unique(p, "H1\tH2");
  assert.equal(p.text.slice(from, to), "H1\tH2");
});

test("去空白兜底不跨越不存在的空隙：quote 无空白、投影有块边界 → 不命中", () => {
  const p = project(el("DIV", el("P", text("ab")), el("P", text("cd"))));
  assert.equal(locateRenderedFragment(p, "bc").kind, "missing");
});

test("去空白兜底多命中 → 歧义；完全找不到 → missing；空白摘录 → missing", () => {
  const p = project(el("DIV", el("P", text("a b")), el("P", text("a  b"))));
  assert.equal(locateRenderedFragment(p, "a\nb").kind, "ambiguous");
  assert.equal(locateRenderedFragment(p, "不存在").kind, "missing");
  assert.equal(locateRenderedFragment(p, "   ").kind, "missing");
});

test("Range 端点：唯一命中映射回 TextNode 与节点内偏移", () => {
  const p = project(el("P", text("Alpha "), el("STRONG", text("bold")), text(" tail.")));
  const { from, to } = unique(p, "bold");
  const endpoints = fragmentEndpoints(p, from, to);
  assert.ok(endpoints !== null);
  assert.equal((endpoints.startNode as unknown as FakeText).nodeValue, "bold");
  assert.equal(endpoints.startOffset, 0);
  assert.equal(endpoints.endOffset, 4);
});

// --- 几何 -------------------------------------------------------------------

test("几何：片段不高于可视带 → 居中", () => {
  const top = fragmentScrollTop({
    quoteTop: 300,
    quoteBottom: 400,
    viewportTop: 0,
    viewportHeight: 500,
    scrollTop: 1000,
    scrollHeight: 2000,
  });
  assert.equal(top, 1000 + 300 - (500 - 100) / 2);
});

test("几何：片段高于可视带 → 起始行顶部对齐并留上下文", () => {
  const top = fragmentScrollTop({
    quoteTop: 300,
    quoteBottom: 1300,
    viewportTop: 50,
    viewportHeight: 500,
    scrollTop: 1000,
    scrollHeight: 3000,
  });
  assert.equal(top, 1000 + 250 - FRAGMENT_CONTEXT_PX);
});

test("几何：目标值钳进 [0, scrollHeight - viewportHeight]", () => {
  assert.equal(
    fragmentScrollTop({
      quoteTop: 0,
      quoteBottom: 100,
      viewportTop: 100,
      viewportHeight: 500,
      scrollTop: 10,
      scrollHeight: 2000,
    }),
    0,
  );
  assert.equal(
    fragmentScrollTop({
      quoteTop: 900,
      quoteBottom: 1000,
      viewportTop: 0,
      viewportHeight: 500,
      scrollTop: 1400,
      scrollHeight: 2000,
    }),
    1500,
  );
});

test("几何：消息级居中与超高消息顶部对齐共用同一钳制口径", () => {
  assert.equal(
    messageScrollTop({
      messageTop: 300,
      messageBottom: 700,
      viewportTop: 0,
      viewportHeight: 500,
      scrollTop: 1000,
      scrollHeight: 3000,
    }),
    1250,
  );
  assert.equal(
    messageScrollTop({
      messageTop: 300,
      messageBottom: 1800,
      viewportTop: 0,
      viewportHeight: 500,
      scrollTop: 1000,
      scrollHeight: 3000,
    }),
    1000 + 300 - FRAGMENT_CONTEXT_PX,
  );
});
