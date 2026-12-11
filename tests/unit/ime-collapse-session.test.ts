// src/ime-collapse-session.ts 的纯逻辑单测（design.md §14）：field 生命周期（开启 / 组合拍 / 改名变基 / 外来放弃）
// 与结算纯计算（netChange 变基、退路重放、取消恢复选区）。只驱动 EditorState + ChangeSet，不碰 view / DOM。
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeSet, EditorSelection, EditorState, Text, Transaction } from "@codemirror/state";
import { history, undoDepth } from "@codemirror/commands";
import { appRewrite } from "../../src/editor-annotations.ts";
import {
  cancelRestoreSelection,
  fallbackReplayChanges,
  imeCollapseSession,
  imeCollapseSessionField,
  isCancelSession,
  openImeCollapseSession,
  renamesInPreDoc,
  settleComposition,
} from "../../src/ime-collapse-session.ts";
import type { ImeCollapseSession } from "../../src/ime-collapse-session.ts";

const PRE = "X|BB|Y"; // X=0 |=1 BB=2..4 |=4 Y=5（长度 6）
const preDoc = Text.of([PRE]);
// 收拢：清空 [2,4) 的 "BB" → "X||Y"，光标到 2（首格内容起点）。
const collapseChange = ChangeSet.of([{ from: 2, to: 4, insert: "" }], PRE.length);

function changedRanges(cs: ChangeSet): { from: number; to: number; insert: string }[] {
  const out: { from: number; to: number; insert: string }[] = [];
  cs.iterChanges((fromA, toA, _f, _t, inserted) => out.push({ from: fromA, to: toA, insert: inserted.toString() }));
  return out;
}

test("field：开启会话 → 组合拍进 edits → 改名变基不结束 → 外来改文档放弃", () => {
  let st = EditorState.create({ doc: PRE, extensions: [history(), imeCollapseSessionField], selection: EditorSelection.single(2, 5) });
  st = st.update({
    changes: collapseChange,
    selection: EditorSelection.single(2),
    effects: openImeCollapseSession.of({ preDoc, collapseChange, depthBefore: undoDepth(st), preSelection: st.selection }),
    userEvent: "input.type.compose.start",
  }).state;
  assert.ok(imeCollapseSession(st) !== null, "收拢后会话开启");
  assert.equal(imeCollapseSession(st)!.edits.length, 0);
  st = st.update({ changes: { from: 2, insert: "s" }, selection: EditorSelection.single(3), userEvent: "input.type.compose" }).state;
  assert.equal(imeCollapseSession(st)!.edits.length, 1);
  assert.equal(imeCollapseSession(st)!.edits[0].beat, true);
  // 改名对账（appRewrite + addToHistory:false）不结束会话，进 edits。
  st = st.update({
    changes: { from: 0, to: 1, insert: "WX" },
    userEvent: "input.rewrite",
    annotations: [appRewrite.of(true), Transaction.addToHistory.of(false)],
  }).state;
  assert.ok(imeCollapseSession(st) !== null, "改名对账不结束会话");
  assert.equal(imeCollapseSession(st)!.edits.length, 2);
  assert.equal(imeCollapseSession(st)!.edits[1].beat, false);
  // 外来改文档事务（粘贴这类非组合的直接输入族之外的动作）→ 直接放弃。
  st = st.update({ changes: { from: 5, insert: "!" }, userEvent: "input.paste" }).state;
  assert.equal(imeCollapseSession(st), null, "外来改文档直接放弃会话");
});

function session(edits: ImeCollapseSession["edits"]): ImeCollapseSession {
  return { preDoc, collapseChange, depthBefore: 0, preSelection: EditorSelection.single(2, 5), edits };
}

test("settleComposition：改名交错时 netChange 变基正确、renames 文本保留", () => {
  const s = session([
    { beat: true, changes: ChangeSet.of([{ from: 2, insert: "s" }], 4) },        // "X||Y" → "X|s|Y"（5）
    { beat: true, changes: ChangeSet.of([{ from: 3, insert: "h" }], 5) },        // → "X|sh|Y"（6）
    { beat: true, changes: ChangeSet.of([{ from: 4, insert: "i" }], 6) },        // → "X|shi|Y"（7）
    { beat: false, changes: ChangeSet.of([{ from: 0, to: 1, insert: "WX" }], 7) }, // 改名 → "WX|shi|Y"（8）
    { beat: true, changes: ChangeSet.of([{ from: 3, to: 6, insert: "" }], 8) },     // 删 marked → "WX||Y"（5）
    { beat: true, changes: ChangeSet.of([{ from: 3, insert: "是" }], 5) },         // → "WX|是|Y"（6）
  ]);
  const comp = settleComposition(s);
  // 组合净改动：只含 beats 的净结果 "是"@2（collapsedDoc 坐标，不含改名）。
  assert.deepEqual(changedRanges(comp.netChange), [{ from: 2, to: 2, insert: "是" }]);
  // renames：改名对账（collapsedDoc+beats 坐标：X→WX 在 [0,1)，长度 +1）。
  assert.deepEqual(changedRanges(comp.renames), [{ from: 0, to: 1, insert: "WX" }]);
  assert.equal(isCancelSession(comp), false, "净改动非空 → 提交");
  // 退路重放：collapse + 净改动 在 preDoc + 改名 坐标下合成 → "WX|是|Y"。
  const replay = fallbackReplayChanges(s, comp);
  assert.equal(replay.apply(Text.of(["WX|BB|Y"])).toString(), "WX|是|Y");
  // 取消恢复选区：preSelection [2,5) 经改名（X→WX，+1）映射到 [3,6)。
  const restored = cancelRestoreSelection(s, comp);
  assert.equal(restored.main.from, 3);
  assert.equal(restored.main.to, 6);
});

test("settleComposition：纯取消（无改名）netChange 为空 → 取消", () => {
  const s = session([
    { beat: true, changes: ChangeSet.of([{ from: 2, insert: "s" }], 4) },   // s
    { beat: true, changes: ChangeSet.of([{ from: 3, insert: "h" }], 5) },   // sh
    { beat: true, changes: ChangeSet.of([{ from: 4, insert: "i" }], 6) },   // shi
    { beat: true, changes: ChangeSet.of([{ from: 2, to: 5, insert: "" }], 7) }, // 删 shi
  ]);
  const comp = settleComposition(s);
  assert.equal(comp.netChange.empty, true, "组合净改动为空（取消）");
  assert.equal(isCancelSession(comp), true);
});

test("renamesInPreDoc：改名映射到 preDoc 坐标", () => {
  const s = session([
    { beat: true, changes: ChangeSet.of([{ from: 2, insert: "是" }], 4) },   // 提交 "是"@2
    { beat: false, changes: ChangeSet.of([{ from: 0, to: 1, insert: "WX" }], 5) }, // 改名 X→WX
  ]);
  const comp = settleComposition(s);
  const rp = renamesInPreDoc(s, comp);
  assert.deepEqual(changedRanges(rp), [{ from: 0, to: 1, insert: "WX" }], "改名在 preDoc 坐标仍是 [0,1)→WX");
});

