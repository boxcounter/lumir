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
import { leftStepTarget, lineHiddenPrefixRanges, lineScreenKey, listHiddenRangeAt, planBackwardDelete } from "../../src/preview/lists.ts";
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

function screenOf(s: EditorState, lineNo: number): string {
  return lineScreenKey(s, s.doc.line(lineNo));
}

/** 解析预算落空的注入：`fn` 执行期间每读一次 `Date.now` 墙钟快进 1s。CodeMirror 的解析时限全按 `Date.now` 计，
 *  于是每个时限（新 state 构造时的 20ms、`ensureSyntaxTree` 的预算）都只够推进一步——新 state 的语法树快照停在半截，
 *  与机器忙时被抢占同一形态，但每次都发生，不靠运气。 */
function starved<T>(fn: () => T): T {
  const realNow = Date.now;
  let t = realNow();
  Date.now = () => (t += 1000);
  try {
    return fn();
  } finally {
    Date.now = realNow;
  }
}

// 删除链（⌃H 与物理 Backspace 同一条，评审 r1 P2-1，lead 裁 A）：生产 planBackwardDelete 决定删什么。
// `starve` 为真时，生产侧的两步（上游事务求值、删除计划）在解析预算落空下执行；判定结果用的 completeTree 不受注入。
let lastDeleted: { from: number; to: number } = { from: 0, to: 0 };
let lastChain: { from: number; to: number } | null = null;
// `planState`：交给 planBackwardDelete 的输入 state（缺省即 `s`）。上游 deleteMarkupBackward 始终读 `s`——它读半截树时
// 不处理本次删除属上游行为，不在本判定的合同内；这里只钉删除计划自身对输入快照的刷新。
function backspaceAt(s: EditorState, p: number, starve = false, planState: EditorState = s): EditorState {
  let up: EditorState | null = null;
  lastChain = null;
  const run = starve ? starved : <T>(fn: () => T): T => fn();
  const plan = run(() => {
    deleteMarkupBackward({ state: s, dispatch: (tr) => {
      up = tr.state;
      tr.changes.iterChangedRanges((a, b) => { lastChain = { from: a, to: b }; });
    } });
    return planBackwardDelete(planState, p, Math.max(0, p - 1), up);
  });
  if (plan === "upstream") { lastDeleted = lastChain!; return completeTree(up!); }
  lastDeleted = plan;
  return completeTree(s.update({ changes: plan, selection: { anchor: plan.from } }).state);
}

test("不变量 3：内容起点删除后屏幕必有可见变化（源码变化落在可见字符或整段隐藏区间上），且与解析进度无关", () => {
  const r = rng(47);
  let probes = 0;
  let wholeRange = 0;
  let starvedProbes = 0;
  for (let i = 0; i < 2500; i++) {
    const n = 1 + Math.floor(r() * 4);
    const parts: string[] = [];
    for (let k = 0; k < n; k++) parts.push(pick(r, PREFIX) + pick(r, ["q", "b **c**", "x y"]));
    const doc = parts.join("\n");
    const base = state(doc, 0);
    for (let ln = 1; ln <= base.doc.lines; ln++) {
      const line = base.doc.line(ln);
      for (const range of lineHiddenPrefixRanges(base, line)) {
        if (range.to === line.from || range.to > line.to) continue;
        const s = state(doc, range.to);
        const before = screenOf(s, ln);
        const after = backspaceAt(s, range.to);
        const lineAfter = after.doc.lineAt(after.selection.main.head).number;
        probes++;
        if (after.doc.toString() === doc.slice(0, range.from) + doc.slice(range.to)) wholeRange++;
        const screenAfter = after.doc.toString() === doc ? before : screenOf(after, lineAfter);
        // 删掉的范围 ⊆ ← 从内容起点逐步跨过的范围 ∪ 删除链原结果（上游或字素段）。
        let s0 = range.to;
        let reach = range.to;
        for (let k = 0; k < 8 && s0 > 0; k++) { s0 = leftStepTarget(s, s0); reach = Math.min(reach, s0); }
        const inLeft = lastDeleted.from >= reach && lastDeleted.to <= range.to;
        const inChain = lastChain !== null && lastDeleted.from >= (lastChain as { from: number }).from && lastDeleted.to <= (lastChain as { to: number }).to;
        assert.ok(inLeft || inChain, `删除范围越界：${JSON.stringify(lastDeleted)} ${JSON.stringify(doc)}`);
        assert.notEqual(screenAfter, before, `内容起点 @${range.to - line.from} 删除后屏幕无变化：${JSON.stringify(doc)} → ${JSON.stringify(after.doc.toString())}`);
        // 解析进度无关：新 state 的语法树快照停在半截（解析预算落空，机器忙时的形态）时，删除计划与解析完整时逐字相同。
        // 判定若读到半截树，会挑出屏幕不变的删法（2027-01-01 gate 偶发红的现场），这里每次都确定判红。
        // 删除计划的输入 state 也在注入下构造（不过 completeTree）：对应编辑器里 view.state 的快照只解析到视口的情形。
        const starvedInput = starved(() => EditorState.create({ doc, selection: EditorSelection.cursor(range.to), extensions: MD }));
        const starvedAfter = backspaceAt(state(doc, range.to), range.to, true, starvedInput);
        starvedProbes++;
        assert.equal(
          starvedAfter.doc.toString(),
          after.doc.toString(),
          `内容起点 @${range.to - line.from} 解析预算落空时删法不同：${JSON.stringify(doc)} → ${JSON.stringify(starvedAfter.doc.toString())}`,
        );
      }
    }
  }
  assert.ok(probes > 1500 && wholeRange > 50, `覆盖不足：${probes} 次删除 / ${wholeRange} 次整段删除`);
  assert.equal(starvedProbes, probes);
});

test("场景：引用续行行首 Backspace 与上一行并行（`> abc\\n> def` → `> abcdef`）；`- > q` 内容起点整段删除隐藏前缀", () => {
  const a = state("> abc\n> def", 8);
  assert.equal(backspaceAt(a, 8).doc.toString(), "> abcdef");
  // 嵌套列表内容起点：上游凸出一级（屏幕上嵌套层数变化），不得被当成「屏幕不变」去并行（视觉 spec markdown-editing-stability 的回归）。
  for (const doc of ["- a\n  - b", "1. a\n   1. b", "> - a\n>   - b"]) {
    const at = doc.lastIndexOf("b");
    const out = backspaceAt(state(doc, at), at).doc.toString();
    assert.equal(out.split("\n").length, 2, `${JSON.stringify(doc)} 不得并行：${JSON.stringify(out)}`);
  }
  // 视觉 spec markdown-editing-stability 的现场：光标在嵌套 marker 之前（缩进之后），上游凸出一级。
  assert.equal(backspaceAt(state("- a\n  - b\n", 6), 6).doc.toString(), "- a\n- b\n");
  const b = state("- > q", 4);
  assert.notEqual(screenOf(backspaceAt(b, 4), 1), screenOf(b, 1));
});
