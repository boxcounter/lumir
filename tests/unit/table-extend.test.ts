// grid 表格里的扩选步长（change propose-table-selection-shape-dec09 tasks 4.1 / 4.4）的纯判定单测。
// 合同：keymap-commands「shift-extend 扩选」的「grid 表格里的水平扩选」段 + 「编辑器光标命令的硬化底座」的
// 矩形折叠段。cell 内逐字素 / 按词的落点仍归既有命令（delegate），这里只钉越界与矩形态的步长。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { tableCollapseTarget, tableExtendGate, tableHorizontalStep, tableLineBoundaryStep } from "../../src/table-extend.ts";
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

// tasks 4.2：四条 ⇧ 方向键命令的命中条件（keymap-commands「表格外的 ⇧ 方向键仍走原生」）。
const MIXED = "段落一句。\n\n- 列表项\n\n> 引用一句\n\n> [!note] 标题\n> callout 正文\n\n| a | b |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n\n  | ia | ib |\n  | --- | --- |\n\n| x | y |\n| --- |\n| z |\n";
const at = (doc: string, pos: number, md = true) => completeTree(EditorState.create({ doc, extensions: md ? [markdown({ base: markdownLanguage, extensions: [GFM] })] : [], selection: EditorSelection.single(pos) }));

test("4.2 命中条件：head 在 grid 表格行（cell、行首尾管道、引用前缀、顶层缩进、分隔行）为真", () => {
  for (const needle of ["c |", "| c", "d |\n", "> | qc", "qd |", "  | ia", "--- | ---"]) {
    const i = MIXED.indexOf(needle);
    assert.ok(i >= 0, needle);
    for (const pos of [i, i + 1]) assert.equal(tableExtendGate(at(MIXED, pos)), true, needle + " @" + pos);
  }
  assert.equal(tableExtendGate(at(MIXED, MIXED.indexOf("> | qc"))), true, "引用前缀 > 上");
});

test("4.2 命中条件：段落 / 列表 / 引用 / callout / 表间空行 / 非矩形表 / code 模式为假（交回原生）", () => {
  for (const needle of ["段落", "列表项", "引用一句", "callout 正文", "标题"]) {
    const i = MIXED.indexOf(needle);
    for (const pos of [i, i + 1]) assert.equal(tableExtendGate(at(MIXED, pos)), false, needle);
  }
  assert.equal(tableExtendGate(at(MIXED, MIXED.indexOf("| a |") - 1)), false, "表前空行");
  assert.equal(tableExtendGate(at(MIXED, MIXED.indexOf("| z |") + 2)), false, "分隔行列数不符的非矩形表不是 grid");
  assert.equal(tableExtendGate(at(MIXED, MIXED.indexOf("c |"), false)), false, "code 模式（无 GFM 语法树）");
});

test("4.1 ⌃⇧F 与 ⇧→ 同一份步长：越界一步不停在管道符旁的零宽位（每步 head 都在某格内容边缘或内容内）", () => {
  // 紧贴形态 |cx|d|：相邻格内容起点就在管道符旁——head 只标识所在格，落点仍须是该格内容起点
  const doc = "|cx|d|甲|\n|---|---|---|\n";
  const s0 = (a: number, h = a) => completeTree(EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] })], selection: EditorSelection.single(a, h) }));
  const c = doc.indexOf("cx");
  let h = c;
  const heads: number[] = [];
  for (let i = 0; i < 5; i++) {
    const step = tableHorizontalStep(s0(c, h), true);
    h = step.kind === "move" ? step.head : step.kind === "stay" ? h : h + 1;
    heads.push(h);
  }
  assert.deepEqual(heads, [c + 1, c + 2, doc.indexOf("d|"), doc.indexOf("甲"), doc.indexOf("甲")]);
  assert.equal(selectionShape(s0(c, heads[2])).kind, "rect");
});

// 2026-12-10 真机现场（266c T4）：⌃A 落在首格内容起点之前的对齐空白，⇧→ 第一步不得只选中这个空格。
test("从对齐空白起步：折叠光标在首格内容之前 → snap 到内容起点再推进；在末尾对齐空白向后 → snap 到内容末端", () => {
  const doc = "> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n";
  const s = (a: number, h = a) => completeTree(EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] })], selection: EditorSelection.single(a, h) }));
  const qc = doc.indexOf("qc");
  assert.deepEqual(tableHorizontalStep(s(qc - 1), true), { kind: "snap", anchor: qc });
  assert.deepEqual(tableHorizontalStep(s(qc + 3), false), { kind: "snap", anchor: qc + 2 });
  // 已在内容边缘 / 内容内部 / 非空选区：不 snap（既有步长）
  assert.equal(tableHorizontalStep(s(qc), true).kind, "delegate");
  assert.equal(tableHorizontalStep(s(qc - 1, qc), true).kind, "delegate");
  // 前向时末尾对齐空白 = 已过内容边缘：照旧越界；后向时首部对齐空白同理
  assert.equal(tableHorizontalStep(s(qc + 3), true).kind, "move");
  assert.equal(tableHorizontalStep(s(qc - 1), false).kind, "stay");
});

// 评审 r1-delta R3-P3-1：row.from 之前（行首 | 之前、容器前缀 >）与行尾管道之后的折叠光标已被 tableCellAt 钳成内容边缘，
// snap 判据须用原始 head，否则第一步仍选中对齐空格（或被归一吞掉）。
test("行首/行尾钳位上的折叠光标同样 snap 到内容边缘（用原始 head，不用钳后 pos）", () => {
  const doc = "段落\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n\n| c | d |\n| --- | --- |\n| e | f |\n";
  const s = (a: number, h = a) => completeTree(EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] })], selection: EditorSelection.single(a, h) }));
  const qrow = doc.indexOf("> | qc"); // quote 数据行的 `>`
  const erow = doc.indexOf("| e |"); // top 数据行的行首 `|`
  const e = doc.indexOf("e |"); // top 首格内容起点
  const q = doc.indexOf("qc"); // quote 首格内容起点
  const f = doc.indexOf("f"); // top 末格内容起点（内容末端 = f + 1）
  // 行首 `|` 之前 / 容器前缀 `>` 上 / `> ` 之后：向前 snap 到首格内容起点
  assert.deepEqual(tableHorizontalStep(s(erow), true), { kind: "snap", anchor: e });
  assert.deepEqual(tableHorizontalStep(s(qrow + 2), true), { kind: "snap", anchor: q });
  assert.deepEqual(tableHorizontalStep(s(qrow), true), { kind: "snap", anchor: q });
  assert.deepEqual(tableHorizontalStep(s(qrow + 1), true), { kind: "snap", anchor: q });
  // 行尾管道之后：向后 snap 到末格内容末端
  assert.deepEqual(tableHorizontalStep(s(erow + 9), false), { kind: "snap", anchor: f + 1 });
});
