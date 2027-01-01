// src/change-marks.ts 的状态层单测（change add-external-change-marks-jan01 tasks 4.1 / 4.2）：基准生命周期、差异为零自动清除、
// 有标记时事务层兜底拒收每一类改文档输入、标记不改 doc / 不进撤销史、跳转循环、上限。
//
// 只跑 EditorState（无 DOM）：视图层只读（contenteditable / aria-readonly）与 DOM 输入入口由视觉场景
// tests/visual/scenes/external-change-marks.spec.ts 钉住，这里钉「两层同判据」里的事务层与 facet 值。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text, Transaction } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, undoDepth } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import {
  CHANGE_MARK_LIMIT_BYTES,
  adjacentChange,
  changeMarkCount,
  changeMarksField,
  clearChangeBaseline,
  hasChangeBaseline,
  setChangeBaseline,
  utf8Length,
  pairChangedLines,
  withinChangeMarkLimit,
} from "../../src/change-marks.ts";
import { allowMarkedChange } from "../../src/change-filter.ts";
import { appRewrite, backupRestore, trustedLoad } from "../../src/editor-annotations.ts";

const V1 = "# 标题\n\n第一段。\n第二段。\n\n- 甲\n- 乙\n";
const V2 = "# 标题\n\n第一段（中间态）。\n第二段。\n\n- 甲\n- 乙\n";
const V3 = "# 标题\n\n第一段改了。\n\n- 甲\n- 乙\n- 丙\n";

function fresh(doc = V1): EditorState {
  return EditorState.create({ doc, extensions: [history(), markdown({ base: markdownLanguage, extensions: [GFM] }), changeMarksField] });
}

/** 外部改动的自动重载（与 editor.ts 的 reloadSessionExternally 同序）：先落基准，再以 trustedLoad 装载。 */
function externalReload(state: EditorState, next: string): EditorState {
  const withBase = state.update({ effects: setChangeBaseline.of(state.doc) }).state;
  return withBase.update({
    changes: { from: 0, to: withBase.doc.length, insert: next },
    annotations: [trustedLoad.of(true), Transaction.addToHistory.of(false)],
  }).state;
}

const baselineText = (s: EditorState) => s.field(changeMarksField).baseline?.toString() ?? null;

test("基准：第一次外部改动取重载前内容；再改不动；标记为首尾两版之差", () => {
  let s = fresh();
  s = externalReload(s, V2);
  assert.equal(baselineText(s), V1);
  s = externalReload(s, V3);
  assert.equal(baselineText(s), V1, "已有基准时 MUST 保持不变");
  assert.equal(s.doc.toString(), V3);
  const chunks = s.field(changeMarksField).chunks;
  assert.ok(chunks.length >= 2);
  const deleted = chunks.map((c) => V1.slice(c.fromA, c.toA)).join("");
  assert.ok(!deleted.includes("中间态") && !s.doc.toString().includes("中间态"), "中间态 v2 不出现在差异里");
});

test("差异为零（改回去）自动清除；看过了清除；清除后再改以那一刻为新基准", () => {
  let s = externalReload(fresh(), V3);
  assert.ok(hasChangeBaseline(s));
  s = externalReload(s, V1);
  assert.equal(hasChangeBaseline(s), false, "改回基准：标记与基准一并清除");
  s = externalReload(s, V3);
  s = s.update({ effects: clearChangeBaseline.of(null) }).state;
  assert.equal(hasChangeBaseline(s), false);
  assert.equal(changeMarkCount(s), 0);
  const V4 = V3.replace("丙", "丁");
  s = externalReload(s, V4);
  assert.equal(baselineText(s), V3, "看过了之后的新基准是看过那一刻的内容");
  assert.equal(changeMarkCount(s), 1);
});

test("有标记时只读：每类用户输入事务都被拒，文档逐字节不变；装载与应用改写放行", () => {
  const marked = externalReload(fresh(), V3);
  const inputs: Array<[string, () => Transaction]> = [
    ["键入", () => marked.update({ changes: { from: 2, insert: "x" }, userEvent: "input.type" })],
    ["删除", () => marked.update({ changes: { from: 2, to: 3 }, userEvent: "delete.backward" })],
    ["粘贴", () => marked.update({ changes: { from: 2, insert: "贴" }, userEvent: "input.paste" })],
    ["拖入", () => marked.update({ changes: { from: 2, insert: "拖" }, userEvent: "input.drop" })],
    ["IME 上屏", () => marked.update({ changes: { from: 2, insert: "字" }, userEvent: "input.type.compose" })],
    ["文件内替换", () => marked.update({ changes: { from: 2, to: 4, insert: "换" }, userEvent: "input.replace" })],
    ["图片粘贴", () => marked.update({ changes: { from: 2, insert: "![[a.png]]" }, userEvent: "input.paste" })],
  ];
  for (const [name, make] of inputs) {
    const tr = make();
    assert.equal(tr.state.doc.toString(), V3, `${name}：文档 MUST 逐字节不变`);
    assert.equal(tr.docChanged, false, `${name}：事务层兜底拒收`);
  }
  // 视图层同判据：readOnly / editable facet 在基准在场时翻面
  assert.equal(marked.readOnly, true);
  assert.equal(marked.facet(EditorView.editable), false);
  const seen = marked.update({ effects: clearChangeBaseline.of(null) }).state;
  assert.equal(seen.readOnly, false, "清除后恢复可编辑");
  assert.equal(seen.facet(EditorView.editable), true);
  const typed = seen.update({ changes: { from: 2, insert: "x" }, userEvent: "input.type" }).state;
  assert.notEqual(typed.doc.toString(), V3);
  // 判据本体：装载（trustedLoad）与应用改写（appRewrite）放行，其余拒收
  const load = marked.update({ changes: { from: 0, insert: "a" }, annotations: trustedLoad.of(true) });
  assert.equal(load.docChanged, true);
  const rewrite = marked.update({ changes: { from: 0, insert: "a" }, annotations: appRewrite.of(true) });
  assert.equal(rewrite.docChanged, true);
  assert.equal(hasChangeBaseline(rewrite.state), false, "应用自己的改写：清除标记，不出现在差异里（tasks 2.4）");
  assert.equal(allowMarkedChange(marked.update({ changes: { from: 0, insert: "a" } }), false), true, "无标记时不拦");
});

test("标记只是装饰：不改 doc、不进撤销史；删除行文字不在文档里", () => {
  const before = fresh();
  const depth0 = undoDepth(before);
  const s = externalReload(before, V3);
  assert.equal(s.doc.toString(), V3);
  assert.equal(undoDepth(s), depth0, "装载与标记都不进撤销史");
  const deletedText = s.field(changeMarksField).chunks.map((c) => V1.slice(c.fromA, c.toA)).join("");
  assert.ok(deletedText.includes("第二段"));
  assert.equal(s.doc.toString().includes("第二段"), false, "删除行只在 widget 里，复制 / 保存 / 搜索读的文档里没有它");
  // 装饰里恰有一条删除 widget（块级）
  let widgets = 0;
  s.field(changeMarksField).decorations.between(0, s.doc.length, (_f, _t, d) => {
    if ((d.spec as { block?: boolean }).block === true) widgets += 1;
  });
  assert.ok(widgets >= 1);
});

test("整块区域（表格）内的改动按整块标记：不插删除 widget", () => {
  const T1 = "段落。\n\n| 列一 | 列二 |\n| --- | --- |\n| 甲 | 乙 |\n\n尾。\n";
  const T2 = T1.replace("| 甲 |", "| 甲改 |");
  let s = fresh(T1);
  s = externalReload(s, T2);
  const value = s.field(changeMarksField);
  assert.equal(value.chunks.length, 1);
  let widgets = 0;
  value.decorations.between(0, s.doc.length, (_f, _t, d) => {
    if ((d.spec as { block?: boolean }).block === true) widgets += 1;
  });
  assert.equal(widgets, 0, "删除 widget 插进表格会拆散 grid");
  const blocks = value.bands.filter((b) => b.kind === "block");
  assert.equal(blocks.length, 1);
  assert.equal(T2.slice(blocks[0].from, blocks[0].to), "| 列一 | 列二 |\n| --- | --- |\n| 甲改 | 乙 |");
});

test("跳转：下一处 / 上一处循环，起点上的光标必须离开当前处", () => {
  const starts = [10, 40, 90];
  assert.equal(adjacentChange(starts, 0, 1), 0);
  assert.equal(adjacentChange(starts, 10, 1), 1);
  assert.equal(adjacentChange(starts, 95, 1), 0, "第 3 处之后按下一处回到第 1 处");
  assert.equal(adjacentChange(starts, 10, -1), 2, "第 1 处上按上一处回到最后一处");
  assert.equal(adjacentChange(starts, 41, -1), 1);
  assert.equal(adjacentChange([], 0, 1), -1);
});

test("上限：UTF-8 字节计，512 KiB 之内建基准，之外不建", () => {
  assert.equal(utf8Length("a"), 1);
  assert.equal(utf8Length("改"), 3);
  assert.equal(utf8Length("😀"), 4);
  assert.equal(withinChangeMarkLimit("a".repeat(CHANGE_MARK_LIMIT_BYTES)), true);
  assert.equal(withinChangeMarkLimit("a".repeat(CHANGE_MARK_LIMIT_BYTES + 1)), false);
  assert.equal(withinChangeMarkLimit("改".repeat(Math.floor(CHANGE_MARK_LIMIT_BYTES / 3) + 1)), false, "按字节而不是码元计");
  assert.ok(Text.of([""]).length === 0);
});

// 评审 F5 / F5-r2：按差异块两侧的行配对判「整行新 / 整行删」——有对应旧行就按行内改动加深，没有才不加深。
/** 外部重载后的加深读数：新文档一侧加深的字、删除 widget 里加深的字。 */
function strongs(A: string, B: string): { ins: string[]; del: string[] } {
  const s = externalReload(fresh(A), B);
  const doc = s.doc.toString();
  const ins: string[] = [];
  const del: string[] = [];
  s.field(changeMarksField).decorations.between(0, s.doc.length, (from, to, d) => {
    const spec = d.spec as { class?: string; widget?: { lines?: Array<{ text: string; strong: Array<[number, number]> }> } };
    if (spec.class === "lumir-chg-ins-strong") ins.push(doc.slice(from, to));
    for (const line of spec.widget?.lines ?? []) for (const [a, b] of line.strong) del.push(line.text.slice(a, b));
  });
  return { ins, del };
}

test("行配对：只改括号 / 强调 / 链接文字 / 数字里的词 ⇒ 行内改动，两侧都加深", () => {
  // 改动外只剩旧标点或强调记号（评审 F5-r2 的三条反例）与对照组
  assert.deepEqual(strongs("（草稿）\n", "（定稿）\n"), { ins: ["定稿"], del: ["草稿"] });
  assert.deepEqual(strongs("- (draft)\n", "- (final)\n"), { ins: ["final"], del: ["draft"] });
  assert.deepEqual(strongs("**甲**\n", "**乙**\n"), { ins: ["乙"], del: ["甲"] });
  assert.deepEqual(strongs("[旧](x)\n", "[新](x)\n"), { ins: ["新"], del: ["旧"] });
  assert.deepEqual(strongs("价格 42 元\n", "价格 43 元\n"), { ins: ["43"], del: ["42"] });
});

test("行配对：基准里没有对应旧行的新行不加深（整行新）；没有对应新行的旧行不加深（整行删）", () => {
  // 上一轮 F5 的形态：相邻新行被并进一块，句末「。」对齐成公共部分
  const A = "- 侧栏顶部加一个标签下拉框。\n- 选中标签后。\n- 标签来自 frontmatter 的 tags 字段。\n";
  const B = "- 侧栏顶部加一个标签筛选框，可以输入，也可以选择。\n- 选中标签后。\n- 标签来自 frontmatter 的 tags 字段，也认正文里的 #标签。\n- 筛选状态随 vault 保存，重开后还在。\n";
  const got = strongs(A, B);
  assert.ok(!got.ins.some((m) => m.includes("重开")), `纯新加行不加深：${JSON.stringify(got.ins)}`);
  assert.ok(got.ins.some((m) => m.includes("筛选框")), "配上对的行照常加深");
  assert.deepEqual(strongs("- 他的书。\n", "- 他的书。\n- 他的书架很高。\n"), { ins: [], del: [] });
  const gone = strongs("- 甲。\n- 乙整行会被删掉。\n- 丙。\n", "- 甲。\n- 丙。\n");
  assert.deepEqual(gone.del, [], "整行删的旧行不加深");
});

test("行配对纯函数属性：一侧行的公共字全部配给另一侧同一行；不交叉；每行至多一次", () => {
  // 两行换两行，各自只改中间一个词：第 0 行配第 0 行，第 1 行配第 1 行
  const a = "（甲）旧词一\n（乙）旧词二";
  const b = "（甲）新词一\n（乙）新词二";
  const changes = [
    { fromA: 3, toA: 5, fromB: 3, toB: 5 },
    { fromA: 10, toA: 12, fromB: 10, toB: 12 },
  ];
  const p = pairChangedLines(a, b, changes);
  assert.deepEqual([...p.a].sort(), [0, 1]);
  assert.deepEqual([...p.b].sort(), [0, 1]);
  // 整段替换（没有公共字）：谁也配不上
  const none = pairChangedLines("旧", "新", [{ fromA: 0, toA: 1, fromB: 0, toB: 1 }]);
  assert.equal(none.a.size + none.b.size, 0);
  // 只有空白是公共的：不计分，配不上
  const ws = pairChangedLines("甲 乙", "丙 丁", [{ fromA: 0, toA: 1, fromB: 0, toB: 1 }, { fromA: 2, toA: 3, fromB: 2, toB: 3 }]);
  assert.equal(ws.a.size, 0);
});

// 评审 r2 P3-1：恢复备份与只读兜底的真实判据（EditorState 级，不经替身）。
test("恢复事务：有基准时被真实的 allowMarkedChange 拒收；派 clearChangeBaseline 之后同一事务放行", () => {
  const marked = externalReload(fresh(V1), V3);
  const restore = (s: EditorState) =>
    s.update({ changes: { from: 0, to: s.doc.length, insert: "备份正文" }, annotations: backupRestore.of(true) });
  const blocked = restore(marked);
  assert.equal(blocked.docChanged, false, "有基准：带 backupRestore 的恢复事务被只读兜底拒收");
  assert.equal(blocked.state.doc.toString(), V3);
  const cleared = marked.update({ effects: clearChangeBaseline.of(null) }).state;
  assert.equal(hasChangeBaseline(cleared), false);
  const landed = restore(cleared);
  assert.equal(landed.docChanged, true, "清基准之后同一事务放行");
  assert.equal(landed.state.doc.toString(), "备份正文");
});
