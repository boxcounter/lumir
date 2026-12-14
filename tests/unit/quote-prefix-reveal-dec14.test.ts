// tests/unit/quote-prefix-reveal-dec14.test.ts — 容器前缀恒渲染与 callout 内容行按节点显露的属性测试
// （change unify-quote-prefix-reveal-dec14，Alex 2026-12-14 裁决 B + 2a；合同先行规则）。
//
// 不变量 1（容器前缀）：任一引用 / callout / 多层引用 / 引用里的列表行上，语法树认定的每个 `>`（QuoteMark）
// 都落在该行恒隐藏的前缀区间里，区间与选区无关；水平移动落进区间内部时钳到移动方向的边界（原子步）。
// 不变量 2（callout 内容行）：同一段行内源码放进 callout 与放进普通段落，任一光标位置下每个强调 / 链接节点的
// 渲染态判定相同（按节点显露，不按行）。
// 渲染层（DOM 里不出现 `>` 字符）的同一条不变量由视觉 spec tests/visual/scenes/quote-prefix-reveal-dec14.spec.ts 判。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import { deleteMarkupBackward, markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { lineHiddenPrefixRanges, listHiddenRangeAt } from "../../src/preview/lists.ts";
import { emphasisRendered, isEmphasisNode, linkRendered } from "../../src/preview/inline-render-state.ts";
import { completeTree } from "./syntax-tree.ts";

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

const PREFIX = ["> ", ">", "> > ", ">> ", " > ", "   > ", "> \t", "- > ", "1. > ", "> - ", "> 1. ", "> - [ ] ", "  > ", "", "> >"];
const BODY = ["a", "b **c** d", "`x`", "[l](https://e.invalid)", "", "    code", "# h", "---", "```", "| a | b |", "> q", "[!note] T", "*i*"];

function state(doc: string, head: number): EditorState {
  return completeTree(EditorState.create({ doc, selection: EditorSelection.cursor(head), extensions: MD }));
}

/** 该行恒隐藏的前缀区间（与 listHiddenRangeAt 同源）。 */
function hiddenOf(s: EditorState, lineNo: number, _editing: boolean): { from: number; to: number }[] {
  return lineHiddenPrefixRanges(s, s.doc.line(lineNo));
}

test("不变量 1：每个 QuoteMark 落在恒隐藏前缀区间内，区间与选区无关，水平移动跨过它是一个原子步", () => {
  const r = rng(41);
  let marks = 0;
  let lines = 0;
  for (let i = 0; i < 2500; i++) {
    const n = 1 + Math.floor(r() * 5);
    const parts: string[] = [];
    for (let k = 0; k < n; k++) parts.push(pick(r, PREFIX) + pick(r, BODY));
    const doc = parts.join("\n");
    const base = state(doc, 0);
    const tree = syntaxTree(base);
    for (let ln = 1; ln <= base.doc.lines; ln++) {
      const line = base.doc.line(ln);
      const quoteMarks: number[] = [];
      tree.iterate({ from: line.from, to: line.to, enter: (ref) => { if (ref.name === "QuoteMark" && ref.from >= line.from && ref.to <= line.to) quoteMarks.push(ref.from); } });
      if (quoteMarks.length === 0) continue;
      lines++;
      const ranges = hiddenOf(base, ln, false);
      for (const at of quoteMarks) {
        marks++;
        assert.ok(ranges.some((x) => x.from <= at && at < x.to), `第 ${ln} 行 \`>\`@${at} 未被恒隐藏区间覆盖：${JSON.stringify(doc)} ${JSON.stringify(ranges)}`);
      }
      // 选区无关：光标在该行每个位置时区间不变（编辑态参数只影响登记在案的列表例外，不影响 `>`）。
      for (let p = line.from; p <= line.to; p++) {
        const s = state(doc, p);
        const now = hiddenOf(s, ln, true);
        for (const at of quoteMarks) assert.ok(now.some((x) => x.from <= at && at < x.to), `光标 @${p} 时 \`>\`@${at} 显露：${JSON.stringify(doc)}`);
        // 原子步：严格落在区间内部的位置钳到移动方向的边界。
        for (const x of now) {
          if (p > x.from && p < x.to) {
            assert.equal(listHiddenRangeAt(s, p, true), x.to);
            assert.equal(listHiddenRangeAt(s, p, false), x.from);
          }
        }
      }
    }
  }
  assert.ok(marks > 2000 && lines > 1000, `覆盖不足：${marks} 个 > / ${lines} 行`);
});

test("不变量 2：callout 内容行与普通段落按节点同判（任一光标位置，每个强调 / 链接节点的渲染态相同）", () => {
  const r = rng(43);
  const INLINE = ["前", "**粗**", "*斜*", "~~删~~", "[链](https://e.invalid)", "**[x](https://e.invalid)**", " ", "后"];
  let checked = 0;
  for (let i = 0; i < 600; i++) {
    let body = "";
    const n = 2 + Math.floor(r() * 5);
    for (let k = 0; k < n; k++) body += pick(r, INLINE);
    const calloutDoc = `> [!note] 标题\n> ${body}`;
    const plainDoc = `标题\n\n${body}`;
    const cOff = calloutDoc.indexOf(body, calloutDoc.indexOf("\n"));
    const pOff = plainDoc.indexOf(body, plainDoc.indexOf("\n\n"));
    for (let p = 0; p <= body.length; p++) {
      const cs = state(calloutDoc, cOff + p);
      const ps = state(plainDoc, pOff + p);
      const collect = (s: EditorState, off: number) => {
        const out: string[] = [];
        syntaxTree(s).iterate({ from: off, to: off + body.length, enter: (ref) => {
          if (ref.from < off) return;
          if (isEmphasisNode(ref)) out.push(`E${ref.from - off}:${emphasisRendered(s, ref.node)}`);
          if (ref.name === "Link") out.push(`L${ref.from - off}:${linkRendered(s, ref.node)}`);
        } });
        return out;
      };
      const a = collect(cs, cOff);
      const b = collect(ps, pOff);
      assert.deepEqual(a, b, `光标 @${p} ${JSON.stringify(body)}`);
      if (a.length > 0) checked++;
    }
  }
  assert.ok(checked > 2000, `覆盖不足：${checked}`);
});

// 内容起点 Backspace 交给上游 deleteMarkupBackward（markdown() 默认 keymap，Prec.high，先于 beforeinput 的字素删除）：
// 删的是最内一层标记（列表 marker 先于 `>`），本仓不另写分派。
test("内容起点 Backspace：上游 deleteMarkupBackward 每次删最内一层容器标记", () => {
  const cases: [string, number, string][] = [
    ["> abc", 2, "abc"],
    ["> abc\n> def", 8, "> abc\ndef"],
    ["> > abc", 4, "> abc"],
    ["> - a", 4, "> a"],
    ["> [!note]\n> body", 12, "> [!note]\nbody"],
    [">abc", 1, "abc"],
  ];
  for (const [doc, head, want] of cases) {
    const s = state(doc, head);
    let got: string | null = null;
    deleteMarkupBackward({ state: s, dispatch: (tr) => { got = tr.state.doc.toString(); } });
    assert.equal(got, want, JSON.stringify(doc));
  }
});
