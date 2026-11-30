// src/logical-line.ts 的纯步长单测（change fix-logical-line-selection-nov30）：
// ⌃⇧N / ⌃⇧P 的步长单位 = 源文档逻辑行（硬换行），不是软折行屏行。
//
// 为什么这条口径能在本层测：步长只读 `Text`（`doc.lineAt` / `doc.lines`），不碰 view、坐标测量
// 或选区绘制（与 tests/unit/list-indent.test.ts 同一形态）。真软折行的前提守卫与 band / TAB
// 端到端归 chromium 场景 tests/visual/scenes/logical-line-selection-nov30.spec.ts——本层不做
// 几何断言，只钉每键的 head 位置与行集。
//
// 口径（写在这里，避免下一个人按「⌃N 是视觉行，扩选也该是」的直觉改回去）：
// 1. 行中起点第一次按键补齐 head 一侧的本行部分：向下到**本行之后**的逻辑行行首（本行是末行
//    则到行尾），向上到本行行首。
// 2. 行边界起点每按一次纳入 / 移出一个完整逻辑行：向下到再下一逻辑行行首（新纳入行是末行
//    则到它的行尾），向上到上一逻辑行行首。
// 3. 首 / 末行没有相邻行时原地不动；软折行不产生停靠点（一条没有硬换行的超长行就是一行）。
// 4. 表格行与块级 widget 的硬化不在本层：它们由 editor.ts 的既有原语接管（视觉场景覆盖）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState, Text } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { history, undo } from "@codemirror/commands";
import { logicalLineHead } from "../../src/logical-line.ts";
import { listIndentChange } from "../../src/list-indent.ts";
import { completeTree } from "./syntax-tree.ts";

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];

function text(doc: string): Text {
  return Text.of(doc.split("\n"));
}

/** 文档里第 `line` 行、行内第 `column` 列的 offset（列越界钳到行尾）。 */
function pos(doc: string, line: number, column = 0): number {
  const t = text(doc);
  const target = t.line(line);
  return Math.min(target.from + column, target.to);
}

/** 从 `start` 连续按 `count` 次后的 head 序列（每键一个读数）。 */
function press(doc: string, start: number, count: number, forward: boolean): number[] {
  const t = text(doc);
  let head = start;
  const heads: number[] = [];
  for (let i = 0; i < count; i += 1) {
    head = logicalLineHead(t, head, forward);
    heads.push(head);
  }
  return heads;
}

test("行中起点：向下补齐到下一逻辑行行首，向上回到本行行首（不要求回原列位）", () => {
  const doc = "alpha beta gamma\nsecond line";
  const start = pos(doc, 1, "alpha ".length);
  assert.deepEqual(
    press(doc, start, 3, true),
    [pos(doc, 2), pos(doc, 2, "second line".length), pos(doc, 2, "second line".length)],
    "第一次补到第 2 行行首；第二次到末行行尾；第三次原地不动",
  );
  assert.deepEqual(press(doc, start, 2, false), [pos(doc, 1), pos(doc, 1)], "向上回本行行首后停住（已是首行）");
});

test("行边界起点：向下每次一整行，行中折行不产生停靠点", () => {
  // 一条没有硬换行的超长行：逻辑行口径下一次就跨过它，软折行屏行不参与步长。
  const long = "x".repeat(400);
  const doc = `L1\n${long}\nL3\nL4`;
  assert.deepEqual(
    press(doc, pos(doc, 1), 4, true),
    [pos(doc, 2), pos(doc, 3), pos(doc, 4), pos(doc, 4, "L4".length)],
    "L1 → 长行 → L3 → L4 行尾（末行回落）→ 原地",
  );
});

test("行尾起点向下纳入相邻行；行首起点向上纳入上一行", () => {
  const doc = "L1\nL2\nL3";
  assert.equal(press(doc, pos(doc, 1, "L1".length), 1, true)[0], pos(doc, 3), "从 L1 行尾向下：L2 整行纳入，head 到 L3 行首");
  assert.equal(press(doc, pos(doc, 3), 1, false)[0], pos(doc, 2), "从 L3 行首向上：L2 整行纳入，head 到 L2 行首");
  assert.equal(press(doc, pos(doc, 1, "L1".length), 2, true)[0], pos(doc, 3), "行尾起点不需要先空走一步");
});

test("反向逐行收缩：向下 k 次后向上逐次退回行边界，不回到行中起点", () => {
  const doc = "L1\nL2\nL3";
  const start = pos(doc, 1, 1);
  let head = start;
  for (let i = 0; i < 2; i += 1) head = logicalLineHead(text(doc), head, true);
  assert.equal(head, pos(doc, 3));
  assert.equal(logicalLineHead(text(doc), head, false), pos(doc, 2), "收缩一步回到 L2 行首");
  assert.equal(logicalLineHead(text(doc), pos(doc, 2), false), pos(doc, 1), "再收缩一步回到 L1 行首");
  assert.equal(logicalLineHead(text(doc), pos(doc, 1), false), pos(doc, 1), "首行行首原地不动");
});

test("首末行回落：首行向上停行首、末行向下停行尾", () => {
  const doc = "first\nsecond";
  assert.equal(logicalLineHead(text(doc), pos(doc, 1, 2), false), 0, "首行行中向上到行首");
  const last = pos(doc, 2, 3);
  assert.equal(logicalLineHead(text(doc), last, true), doc.length, "末行行中向下到文档末端");
  assert.equal(logicalLineHead(text(doc), doc.length, true), doc.length, "末行行尾再向下原地不动");
});

test("空行是一条真实逻辑行：起点向下纳入相邻行，不越过它一次跨两行", () => {
  const doc = "A\n\nB\nC";
  // 空行 start == end：按「anchor 停在行尾」口径本次纳入相邻行，head 落到再下一行行首。
  assert.equal(press(doc, pos(doc, 1), 1, true)[0], pos(doc, 2), "A 行首向下：A 整行纳入，head 到空行行首");
  assert.equal(press(doc, pos(doc, 2), 1, true)[0], pos(doc, 4), "空行行首向下：B 整行纳入，head 到 C 行首");
});

test("TAB 端到端：两次 ⌃⇧N 的行集恰好是 A、B 两行；一次 undo 还原", () => {
  const a = "- A 这一条会被软折行撑成多屏，但它仍然只是**一条**逻辑行，句尾标记 QALINE";
  const doc = `- Z\n${a}\n- B\n- C\n`;
  const base = completeTree(EditorState.create({ doc, extensions: [...MD, history()] }));
  const aStart = base.doc.line(2).from;
  const cStart = base.doc.line(4).from;
  let head = aStart;
  for (let i = 0; i < 2; i += 1) head = logicalLineHead(base.doc, head, true);
  assert.equal(head, cStart, "两次向下后 head 落在 C 行首（A、B 两行完整纳入）");
  assert.deepEqual(
    press(doc, aStart, 2, true).map((h) => base.doc.lineAt(h).number),
    [3, 4],
    "每键的逻辑行状态：A 行首 → B 行首 → C 行首",
  );

  let state = base.update({ selection: EditorSelection.range(aStart, head) }).state;
  const edit = listIndentChange(state, "indent");
  assert.ok(edit !== null, "选区里有两行可缩进的列表项");
  state = state.update({ changes: edit.changes, userEvent: "input.indent" }).state;
  assert.equal(state.doc.toString(), `- Z\n  ${a}\n  - B\n- C\n`, "恰好缩进 A、B；C 逐字节不变；长行只计一行");
  const target = { state, dispatch: (tr: { state: EditorState }) => { state = tr.state; } };
  undo(target);
  assert.equal(state.doc.toString(), doc, "一次 undo 还原整次多行编辑");
});
