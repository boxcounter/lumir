// 事务层兜底（change propose-table-selection-shape-dec09 tasks 6.1a / 6.1d）。合同：editor-live-preview「cell 矩形选区上的编辑」
// 的「事务层兜底」段与场景「绕过 DOM 入口的写入被事务层拦下」；说明口径按 ADR 0009 Decision 8（用户发起的写入被拒才说一句，程序化静默）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { Transaction } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { history, undo } from "@codemirror/commands";
import { rectEditGuard } from "../../src/rect-guard.ts";
import { rectEdit } from "../../src/rect-edit.ts";
import { appRewrite, backupRestore, trustedLoad } from "../../src/editor-annotations.ts";
import { completeTree } from "./syntax-tree.ts";

const DOC = "段落一句。\n\n| a | b |\n| --- | --- |\n| c | d |\n\n后文 https://example.com 一句。\n";
const C = DOC.indexOf("c |");
const D = DOC.indexOf("d |");

function setup(anchor = C, head = D + 1) {
  const notices: Transaction[] = [];
  const state = completeTree(EditorState.create({ doc: DOC, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] }), history(), rectEditGuard((tr) => notices.push(tr))], selection: EditorSelection.single(anchor, head) }));
  return { state, notices };
}

test("用户直接输入族（键入 / 删除 / 粘贴 / 拖放 / 剪切）碰表又不带矩形编辑标记：整次拒收，每次一句说明", () => {
  const { state, notices } = setup();
  // 删除 [c, d] 跨隐藏管道符的源码区间（delta 场景的 [26,31) 同形）
  const user = state.update({ changes: { from: C, to: D + 1 }, userEvent: "delete.selection" });
  assert.equal(user.state.doc.toString(), DOC);
  assert.deepEqual([user.state.selection.main.anchor, user.state.selection.main.head], [C, D + 1]);
  assert.equal(notices.length, 1);
  for (const userEvent of ["input.type", "input.paste", "input.drop", "move.drop", "delete.cut", "input.type.compose"]) {
    const tr = state.update({ changes: { from: C, to: C + 1, insert: "X" }, userEvent });
    assert.equal(tr.state.doc.toString(), DOC, userEvent);
  }
  assert.equal(notices.length, 7);
});

test("评审 r1 P1-1：应用改写与程序化写入放行——矩形选区下改名对账（input.rewrite + appRewrite）改写段落与 cell 里的两处 [[old]]，不给说明", () => {
  const doc = "段落 [[old]] 一句。\n\n| a | b |\n| --- | --- |\n| [[old]] | d |\n";
  const notices: Transaction[] = [];
  const state = completeTree(EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] }), history(), rectEditGuard((tr) => notices.push(tr))], selection: EditorSelection.single(doc.lastIndexOf("[[old]]"), doc.indexOf("d |") + 1) }));
  const at = [doc.indexOf("[[old]]"), doc.lastIndexOf("[[old]]")];
  const specs = at.map((from) => ({ from: from + 2, to: from + 5, insert: "new" }));
  const renamed = state.update({ changes: specs, userEvent: "input.rewrite", annotations: appRewrite.of(true) }).state.doc.toString();
  assert.equal(renamed, doc.replaceAll("[[old]]", "[[new]]"));
  // 不带 appRewrite 的 input.rewrite 也不在直接输入族里：同样落地（判据不以「带 userEvent」近似「用户发起」）
  assert.equal(state.update({ changes: specs, userEvent: "input.rewrite" }).state.doc.toString(), doc.replaceAll("[[old]]", "[[new]]"));
  // URL 取标题的异步升级（input.paste + appRewrite）同样落地
  const u = doc.lastIndexOf("[[old]]");
  assert.ok(state.update({ changes: { from: u, to: u + 7, insert: "[t](https://example.com)" }, userEvent: "input.paste", annotations: appRewrite.of(true) }).state.doc.toString().includes("[t](https://example.com)"));
  // 不带 userEvent 的程序化写入放行
  assert.ok(state.update({ changes: { from: u, to: u + 1, insert: "X" } }).state.doc.toString().includes("X[old]]"));
  assert.equal(notices.length, 0);
});

test("只改表外段落的未标记事务照常落地、不给说明（模拟 URL 取标题升级）", () => {
  const { state, notices } = setup();
  const u = DOC.indexOf("https://");
  const tr = state.update({ changes: { from: u, to: u + "https://example.com".length, insert: "[例](https://example.com)" } });
  assert.ok(tr.state.doc.toString().includes("[例](https://example.com)"));
  const typed = state.update({ changes: { from: 2, insert: "Z" }, userEvent: "input.type" });
  assert.ok(typed.state.doc.toString().startsWith("段落Z"));
  assert.equal(notices.length, 0);
});

test("豁免按 annotation 点名：trustedLoad 整篇重载、backupRestore 备份恢复、rectEdit 矩形编辑落地", () => {
  const { state, notices } = setup();
  for (const ann of [trustedLoad.of(true), backupRestore.of(true), rectEdit.of(true)]) {
    const tr = state.update({ changes: { from: 0, to: DOC.length, insert: "整篇替换\n" }, annotations: ann, userEvent: "input.paste" });
    assert.equal(tr.state.doc.toString(), "整篇替换\n");
  }
  assert.equal(notices.length, 0);
});

test("撤销放行（filter: false）：矩形形状上撤销一次表格改动照常执行", () => {
  const { state } = setup(C, C);
  // 折叠光标时（形状线性）在 c 后键入一次进历史，再把选区建成两格矩形后撤销
  const typed = state.update({ changes: { from: C + 1, insert: "Q" }, userEvent: "input.type" }).state;
  const rect = typed.update({ selection: EditorSelection.single(C, D + 2) }).state;
  let out: EditorState = rect;
  undo({ state: rect, dispatch: (tr) => { out = tr.state; } });
  assert.equal(out.doc.toString(), DOC);
});

test("起点形状线性（折叠光标 / cell 内线性 / 整表包住）时不设闸", () => {
  for (const [a, h] of [[C, C], [C, C + 1], [0, DOC.length]]) {
    const { state, notices } = setup(a, h);
    const tr = state.update({ changes: { from: C, to: C + 1, insert: "X" }, userEvent: "input.type" });
    assert.equal(tr.state.doc.sliceString(C, C + 1), "X");
    assert.equal(notices.length, 0);
  }
});

test("编辑核在装了兜底的 state 上规划不被兜底误拦（试算事务 filter: false）", async () => {
  const { planShapeEdit } = await import("../../src/rect-edit.ts");
  const { selectionShape } = await import("../../src/selection-shape.ts");
  const { state } = setup();
  const plan = planShapeEdit(state, selectionShape(state), { kind: "type", text: "Q" });
  assert.ok(plan && plan.ok, "装了兜底也应规划成功");
  if (plan && plan.ok) {
    const out = state.update({ changes: plan.changes, selection: plan.selection, annotations: rectEdit.of(true) }).state;
    assert.ok(out.doc.toString().includes("| Q |  |"));
  }
});
