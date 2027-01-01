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
  wholeLineChange,
  withinChangeMarkLimit,
} from "../../src/change-marks.ts";
import { allowMarkedChange } from "../../src/change-filter.ts";
import { appRewrite, trustedLoad } from "../../src/editor-annotations.ts";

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

// 评审 F5：纯新加 / 纯删除的行不按「行内改动」加深。
test("整行判定：改动之外只剩标点 / 空白 / 列表记号 ⇒ 整行；还剩字 ⇒ 行内", () => {
  const line = "- 筛选状态随 vault 保存，重开后还在。";
  // Chunk.build 把句末「。」与记号对齐成公共部分的形态
  assert.equal(wholeLineChange(line, [[2, line.length - 1]]), true, "只剩「- 」与「。」");
  assert.equal(wholeLineChange("1. 新的一行，", [[3, 7]]), true, "只剩编号与标点");
  assert.equal(wholeLineChange("> 引用里的新行", [[2, 8]]), true);
  assert.equal(wholeLineChange("现在只能靠搜索文件名，而文件名常常不带主题。", [[10, 21]]), false, "前半句是旧字：行内改动");
  assert.equal(wholeLineChange("abc", []), false, "没有改动区间不是整行改动");
  // 属性：任意行、把全部字母 / 数字 / 汉字都划进改动区间 ⇒ 整行；留下任意一个 ⇒ 行内
  const samples: Array<[string, number]> = [["- 侧栏顶部加一个标签筛选框，可以输入。", 0], ["1) item two", 3], ["  * 深层列表项：值 42。", 0], ["纯文字没有标点", 0]];
  for (const [text, skip] of samples) {
    const ranges: [number, number][] = [];
    for (let i = skip; i < text.length; i++) if (/[\p{L}\p{N}]/u.test(text[i])) ranges.push([i, i + 1]);
    assert.equal(wholeLineChange(text, ranges), true, text);
    for (let k = 0; k < ranges.length; k++) {
      assert.equal(wholeLineChange(text, ranges.filter((_, j) => j !== k)), false, `${text} 留下第 ${k} 个字`);
    }
  }
});

test("整行判定接线：相邻两行并进一块时，纯新加的行没有加深装饰", () => {
  const A = "# 题\n\n- 甲乙丙丁。\n";
  const B = "# 题\n\n- 甲乙丙丁戊。\n- 全新的一行内容。\n";
  const s = externalReload(fresh(A), B);
  const doc = s.doc.toString();
  const marks: string[] = [];
  s.field(changeMarksField).decorations.between(0, s.doc.length, (from, to, d) => {
    if ((d.spec as { class?: string }).class === "lumir-chg-ins-strong") marks.push(doc.slice(from, to));
  });
  assert.ok(!marks.some((m) => m.includes("全新")), `纯新加行不加深：${JSON.stringify(marks)}`);
});
