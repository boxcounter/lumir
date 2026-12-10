// grid 表格里的扩选步长（change propose-table-selection-shape-dec09 tasks 4.1 / 4.4）的纯判定单测。
// 合同：keymap-commands「shift-extend 扩选」的「grid 表格里的水平扩选」段 + 「编辑器光标命令的硬化底座」的
// 矩形折叠段。cell 内逐字素 / 按词的落点仍归既有命令（delegate），这里只钉越界与矩形态的步长。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { tableCollapseTarget, tableHorizontalStep, tableLineBoundaryStep } from "../../src/table-extend.ts";
import { selectionShape } from "../../src/selection-shape.ts";
import { completeTree } from "./syntax-tree.ts";

const DOC = "段落。\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n| cx | d | 甲 |\n|  | 3 | 乙 |\n";
const st = (a: number, h = a) => completeTree(EditorState.create({ doc: DOC, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] })], selection: EditorSelection.single(a, h) }));
const C = DOC.indexOf("cx");
const D = DOC.indexOf("d |");
const JIA = DOC.indexOf("甲");
const EMPTY = DOC.indexOf("|  |") + 2; // 空 cell 落点（slot 起点之后一位）

/** 模拟 ⇧→ 序列：delegate 时按「cell 内逐字素」前进一位（既有命令的口径，这里只需字素 = 码元）。 */
function press(a: number, h: number, forward: boolean): number {
  const step = tableHorizontalStep(st(a, h), forward);
  if (step.kind === "move") return step.head;
  if (step.kind === "stay") return h;
  return h + (forward ? 1 : -1);
}

test("⇧→ ×5 从 c 之前：cx 线性 → 越界到 d 内容起点（矩形）→ 甲 → 行末不动（现场序列）", () => {
  const heads: number[] = [];
  let h = C;
  for (let i = 0; i < 5; i++) {
    h = press(C, h, true);
    heads.push(h);
  }
  assert.deepEqual(heads, [C + 1, C + 2, D, JIA, JIA]);
  assert.equal(selectionShape(st(C, C + 2)).kind, "linear");
  assert.equal(selectionShape(st(C, D)).kind, "rect");
});

test("⇧← 逐格收缩，回到 cx 所在 cell 后按字素收缩", () => {
  let h = JIA;
  const heads: number[] = [];
  for (let i = 0; i < 3; i++) {
    h = press(C, h, false);
    heads.push(h);
  }
  // 甲 → d 内容末端（d 之后）→ cx 内容末端（x 之后，回到 anchor 所在格 = 线性）→ 字素收缩
  assert.deepEqual(heads, [D + 1, C + 2, C + 1]);
  assert.equal(selectionShape(st(C, C + 2)).kind, "linear");
});

test("首格内容起点向后：越到不存在的前一格 = 不动；空 cell 两侧都算边缘", () => {
  assert.equal(tableHorizontalStep(st(C, C), false).kind, "stay");
  const fromEmpty = tableHorizontalStep(st(EMPTY, EMPTY), true);
  assert.deepEqual(fromEmpty, { kind: "move", head: DOC.indexOf("3 |") });
  assert.equal(tableHorizontalStep(st(EMPTY, EMPTY), false).kind, "stay");
});

test("对齐空白里（钳后线性的 head）再按一次即越界", () => {
  // cx 之后的对齐空格（slot 内、内容末端之后）
  assert.deepEqual(tableHorizontalStep(st(C, C + 3), true), { kind: "move", head: D });
});

test("矩形态不分 cell 内位置，每步一格；表外与 cell 内部 delegate", () => {
  assert.deepEqual(tableHorizontalStep(st(C, D), true), { kind: "move", head: JIA });
  assert.equal(tableHorizontalStep(st(1, 2), true).kind, "delegate");
  assert.equal(tableHorizontalStep(st(C, C + 1), true).kind, "delegate");
});

test("⌃⇧E / ⌃⇧A：矩形态到所在行末格 / 首格；线性态 delegate", () => {
  assert.deepEqual(tableLineBoundaryStep(st(C, D), true), { kind: "move", head: JIA + 1 });
  assert.deepEqual(tableLineBoundaryStep(st(JIA, D), false), { kind: "move", head: C });
  assert.equal(tableLineBoundaryStep(st(C, C + 1), true).kind, "delegate");
});

test("4.4 矩形上的普通移动先折叠到 head 格：→ 内容右缘、← 内容起点、其余 内容起点", () => {
  assert.equal(tableCollapseTarget(st(C, D), "forward"), D + 1);
  assert.equal(tableCollapseTarget(st(JIA, D + 1), "backward"), D);
  assert.equal(tableCollapseTarget(st(C, D + 1), "other"), D);
  assert.equal(tableCollapseTarget(st(C, C + 2), "forward"), null, "线性不折叠");
  assert.equal(tableCollapseTarget(st(C, C), "other"), null, "折叠光标不动");
});
