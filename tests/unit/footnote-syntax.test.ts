// GFM 脚注的解析与匹配（change add-gfm-footnotes-dec19，design §6「解析」「匹配」两行）。
//
// 全部经适配模块（src/preview/footnotes.ts）读结果，不断言节点名——上游换官方扩展时这组用例原样作为回归网
//（design §1）。fixture 全是合成标签（src-a 一类）。每条正向用例旁有同文档的对照（REVIEW.md「读不到当成空」条）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { GFM } from "@lezer/markdown";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import { footnoteSyntax } from "../../src/preview/footnote-syntax.ts";
import {
  buildFootnoteIndex,
  footnoteMatched,
  footnoteRefSnippet,
  footnoteSiteAt,
  footnoteTargets,
  footnotesIn,
  footnoteIndexStats,
  indexAfterEdit,
  normalizeFootnoteLabel,
} from "../../src/preview/footnotes.ts";
import { completeTree } from "./syntax-tree.ts";

const MD = [markdown({ base: markdownLanguage, extensions: [GFM, footnoteSyntax] })];

function stateOf(doc: string): EditorState {
  return completeTree(EditorState.create({ doc, extensions: MD }));
}

/** 文档里的脚注：[类别, 区间原文, 规范化标签]。 */
function sites(doc: string): [string, string, string][] {
  const state = stateOf(doc);
  return footnotesIn(syntaxTree(state), state.doc).map((s) => [s.kind, doc.slice(s.from, s.to), s.normalized]);
}

function indexOf(doc: string) {
  const state = stateOf(doc);
  return { state, index: buildFootnoteIndex(syntaxTree(state), state.doc) };
}

test("单行定义与引用点：区间是 `[^label]` 与 `[^label]:`", () => {
  assert.deepEqual(sites("正文[^src-a]。\n\n[^src-a]: 合成出处\n"), [
    ["ref", "[^src-a]", "SRC-A"],
    ["def", "[^src-a]:", "SRC-A"],
  ]);
});

test("定义是容器块：空行后缩进 4 列的段落仍属定义（不是缩进代码），其中的引用点照常识别", () => {
  const doc = "[^src-a]: 第一段\n\n    第二段 [^src-b]\n\n[^src-b]: 另一条\n";
  assert.deepEqual(sites(doc).map((s) => s[1]), ["[^src-a]:", "[^src-b]", "[^src-b]:"]);
  // 对照：没有定义开头时，同一行是缩进代码，里面的同形文本不是脚注。
  assert.deepEqual(sites("正文\n\n    第二段 [^src-b]\n").map((s) => s[1]), []);
});

test("Tab 缩进同样延续定义", () => {
  assert.deepEqual(sites("[^src-a]: 第一段\n\n\t第二段 [^src-b]\n").map((s) => s[1]), ["[^src-a]:", "[^src-b]"]);
});

test("惰性续行不结束定义：续行之后的空行 + 缩进段落仍在定义内", () => {
  const doc = "[^src-a]: 第一行\n惰性续行\n\n    还在定义里 [^src-a]\n";
  assert.deepEqual(sites(doc).map((s) => s[1]), ["[^src-a]:", "[^src-a]"]);
});

test("未缩进的段落结束定义：其后的缩进行回到缩进代码", () => {
  const doc = "[^src-a]: 第一行\n\n结束\n\n    代码 [^src-a]\n";
  assert.deepEqual(sites(doc).map((s) => s[1]), ["[^src-a]:"]);
});

test("定义可嵌套定义；定义可打断段落", () => {
  assert.deepEqual(sites("[^src-a]: 外层\n    [^src-b]: 内层\n").map((s) => s[1]), ["[^src-a]:", "[^src-b]:"]);
  assert.deepEqual(sites("一段正文\n[^src-a]: 打断\n[^src-b]: 再一条\n").map((s) => s[1]), ["[^src-a]:", "[^src-b]:"]);
});

test("代码与 HTML 块里的同形文本不认领：行内代码、围栏、缩进代码、HTML 块", () => {
  const doc = [
    "行内 `[^src-a]` 代码",
    "",
    "```",
    "[^src-a]: x",
    "```",
    "",
    "    [^src-a]: 缩进代码",
    "",
    "<div>",
    "[^src-a]",
    "</div>",
    "",
    "对照 [^src-a]",
    "",
  ].join("\n");
  assert.deepEqual(sites(doc).map((s) => s[1]), ["[^src-a]"]);
});

test("frontmatter 里的同形文本不认领", () => {
  const doc = "---\ntitle: [^src-a]\n---\n\n正文 [^src-a]\n";
  assert.deepEqual(sites(doc).map((s) => [s[0], s[1]]), [["ref", "[^src-a]"]]);
});

test("标签含转义：`\\]` `\\[` `\\\\` 是标签的一部分", () => {
  assert.deepEqual(sites("甲[^a\\]b]乙[^c\\[d]").map((s) => s[1]), ["[^a\\]b]", "[^c\\[d]"]);
});

test("999 码位边界：999 个码位认领，1000 个不认领（码位按 Unicode 计，补充平面字符算 1 个）", () => {
  const ok = "x".repeat(998) + "😀";
  assert.deepEqual(sites("[^" + ok + "]").map((s) => s[0]), ["ref"]);
  assert.deepEqual(sites("[^" + ok + "x]").map((s) => s[0]), []);
});

test("空标签、含空白 / 换行的标签、未闭合与 Obsidian 行内脚注不认领", () => {
  assert.deepEqual(sites("[^] [^a b] [^a\tb] [^a\nb] [^open ^[行内脚注]"), []);
  assert.deepEqual(sites("[^]: x\n\n[^a b]: y\n"), []);
});

test("`[^x](url)` 按标准链接优先：不是脚注", () => {
  assert.deepEqual(sites("[^src-a](https://example.invalid/x)\n\n[^src-a]: 定义\n").map((s) => s[1]), ["[^src-a]:"]);
});

test("脚注节点不带 tags.link：语法高亮层不给它们链接色（对照：标准链接带）", () => {
  const doc = "正文[^src-a] 与 [链接](https://example.invalid/x)\n\n[^src-a]: 定义\n";
  const state = stateOf(doc);
  const linked: string[] = [];
  const hl = tagHighlighter([{ tag: [tags.link, tags.url], class: "L" }]);
  highlightTree(syntaxTree(state), hl, (from, to) => linked.push(doc.slice(from, to)));
  assert.ok(linked.some((s) => s.includes("链接")), "对照：标准链接应带 tags.link：" + JSON.stringify(linked));
  assert.ok(!linked.some((s) => s.includes("^")), "脚注不应带 tags.link：" + JSON.stringify(linked));
});

test("标签规范化：大小写折叠后相等即匹配", () => {
  assert.equal(normalizeFootnoteLabel("Src-A"), normalizeFootnoteLabel("src-a"));
  const { state, index } = indexOf("引用[^Src-A]\n\n[^src-a]: 第一\n");
  const ref = footnoteSiteAt(state, state.doc.toString().indexOf("[^Src-A]") + 1)!;
  assert.equal(footnoteMatched(index, ref), true);
});

test("重复定义取第一个：引用跳到第一条，第二条定义标签不可激活", () => {
  const doc = "引用[^SRC-A]\n\n[^src-a]: 第一\n\n[^Src-a]: 第二\n";
  const { state, index } = indexOf(doc);
  const ref = footnoteSiteAt(state, doc.indexOf("[^SRC-A]") + 2)!;
  const dest = footnoteTargets(index, ref);
  assert.equal(dest.length, 1);
  assert.equal(doc.slice(dest[0].landing, dest[0].landing + 2), "第一");
  const second = footnoteSiteAt(state, doc.indexOf("[^Src-a]:") + 1)!;
  assert.equal(second.kind, "def");
  assert.equal(footnoteMatched(index, second), false);
  const first = footnoteSiteAt(state, doc.indexOf("[^src-a]:") + 1)!;
  assert.equal(footnoteMatched(index, first), true);
});

test("无定义的引用点与无引用的定义都不可激活（对照：同文档里匹配的一对可激活）", () => {
  const doc = "正文[^missing] 与 [^src-a]\n\n[^src-a]: 有\n\n[^unused]: 无人引用\n";
  const { state, index } = indexOf(doc);
  const at = (needle: string) => footnoteSiteAt(state, doc.indexOf(needle) + 1)!;
  assert.equal(footnoteMatched(index, at("[^missing]")), false);
  assert.equal(footnoteMatched(index, at("[^unused]:")), false);
  assert.deepEqual(footnoteTargets(index, at("[^missing]")), []);
  assert.equal(footnoteMatched(index, at("[^src-a]\n")), true);
  assert.equal(footnoteMatched(index, at("[^src-a]:")), true);
});

test("跳转落点：引用 → 定义正文起点（空白之后）；正文为空时落在 `:` 之后；定义 → 各引用的 `[` 之前（文档序）", () => {
  const doc = "甲[^src-a]乙[^src-a]\n\n[^src-a]:   合成出处\n\n[^src-b]:\n引[^src-b]\n";
  const { state, index } = indexOf(doc);
  const ref = footnoteSiteAt(state, doc.indexOf("[^src-a]") + 3)!;
  assert.equal(footnoteTargets(index, ref)[0].landing, doc.indexOf("合成出处"));
  const def = footnoteSiteAt(state, doc.indexOf("[^src-a]:"))!;
  assert.deepEqual(footnoteTargets(index, def).map((r) => r.landing), [doc.indexOf("[^src-a]"), doc.indexOf("[^src-a]", 3)]);
  const empty = footnoteSiteAt(state, doc.indexOf("[^src-b]:") + 1)!;
  assert.equal(empty.landing, doc.indexOf("[^src-b]:") + "[^src-b]:".length);
});

test("位置判定：区间外（`]` 之后、定义正文里）不是脚注", () => {
  const doc = "甲[^src-a]乙\n\n[^src-a]: 正文\n";
  const state = stateOf(doc);
  assert.equal(footnoteSiteAt(state, doc.indexOf("乙")), null);
  assert.equal(footnoteSiteAt(state, doc.indexOf("正文")), null);
  assert.notEqual(footnoteSiteAt(state, doc.indexOf("[^src-a]")), null);
});

test("引用列表片段：引用点完整保留，两侧按显示宽度截断并补省略号", () => {
  const doc = "很长很长很长很长很长很长的前文[^src-a]很长很长很长很长很长很长很长很长的后文\n\n[^src-a]: x\n";
  const state = stateOf(doc);
  const ref = footnoteSiteAt(state, doc.indexOf("[^src-a]"))!;
  const snippet = footnoteRefSnippet(state.doc, ref, 8, 8);
  assert.equal(snippet, "…长的前文[^src-a]很长很长…");
});

test("按键路径不做全树遍历：docChanged 后的索引只经映射得到，未触及的站点位置随改动平移、被改动触及的站点丢弃", () => {
  const doc = "甲[^src-a]乙[^src-b]\n\n[^src-a]: 出处甲\n\n[^src-b]: 出处乙\n";
  const { state, index } = indexOf(doc);
  // 在开头插入两个字符，并改写第二处引用的标签。
  const tr = state.update({ changes: [{ from: 0, insert: "前缀" }, { from: doc.indexOf("src-b"), to: doc.indexOf("src-b") + 5, insert: "src-c" }] });
  const before = footnoteIndexStats.fullBuilds;
  const next = indexAfterEdit(index, tr.changes, tr.state);
  assert.equal(footnoteIndexStats.fullBuilds, before, "按键路径发生了全树重建");
  assert.equal(next.complete, false);
  assert.equal(next.doc, tr.state.doc);
  const text = tr.state.doc.toString();
  const refA = next.refs.get("SRC-A")!;
  assert.equal(text.slice(refA[0].from, refA[0].to), "[^src-a]");
  assert.equal(text.slice(next.defs.get("SRC-A")!.landing, next.defs.get("SRC-A")!.landing + 3), "出处甲");
  // 被改写的引用不再在索引里（不会指向错误位置）；未触及的定义仍在、位置平移。
  assert.equal(next.refs.get("SRC-B"), undefined);
  assert.equal(text.slice(next.defs.get("SRC-B")!.from, next.defs.get("SRC-B")!.to), "[^src-b]:");
});

test("整篇替换（打开 / 切换文档）不是按键：直接按新文档建索引，脚注立即可匹配", () => {
  const { state, index } = indexOf("旧文档[^old]\n\n[^old]: 旧\n");
  const next = "新文档[^src-a]\n\n[^src-a]: 新\n";
  const tr = state.update({ changes: { from: 0, to: state.doc.length, insert: next } });
  const fresh = completeTree(tr.state);
  const got = indexAfterEdit(index, tr.changes, fresh);
  assert.equal(got.doc, fresh.doc);
  assert.ok(got.defs.has("SRC-A"), "整篇替换后新文档的定义应立即在索引里");
  assert.equal(got.defs.has("OLD"), false);
});
