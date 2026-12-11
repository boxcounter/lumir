// IME 收拢会话的结算语义（design.md §14.6）：把**实际**会话挂点（imeCollapseSessionField + (a) transactionExtender +
// (b) sessionJoinToEvent）装进 EditorState + history，复现真机 trace 事务序，再模拟 settleImeCollapse 的判定
// （先取消后提交；取消 = 关会话 + while undo + 恢复矩形；提交 = 单个事件 + recordSelectionAfterEdit；退路 = ChangeSet 合成重放）。
// 这些用例只驱动 EditorState，不依赖 view / DOM；结算纯计算已由 ime-collapse-session.test.ts 覆盖，这里覆盖「实际挂点 + history 栈」整体语义。
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeSet, EditorSelection, EditorState, Text, Transaction } from "@codemirror/state";
import { history, isolateHistory, redo, undo, undoDepth } from "@codemirror/commands";
import { appRewrite } from "../../src/editor-annotations.ts";
import {
  cancelRestoreSelection,
  closeImeCollapseSession,
  fallbackReplayChanges,
  imeCollapseHistoryExtender,
  imeCollapseSession,
  imeCollapseSessionField,
  isCancelSession,
  openImeCollapseSession,
  sessionJoinToEvent,
  settleComposition,
} from "../../src/ime-collapse-session.ts";

// 合成矩形：X|BB|Y，选区 [2,5)（两格 BB），收拢清空 [2,4) 光标到 2。全空矩形 = 收拢无字节（cells 已空）。
const PRE = "X|BB|Y";
const preDoc = Text.of([PRE]);
const collapseChange = ChangeSet.of([{ from: 2, to: 4, insert: "" }], PRE.length);

const extensions = [
  history({ joinToEvent: sessionJoinToEvent }),
  imeCollapseSessionField,
  EditorState.transactionExtender.of(imeCollapseHistoryExtender),
];

let t = 0;
function tick(): number { return ++t; }

function makeState(): EditorState {
  return EditorState.create({ doc: PRE, extensions, selection: EditorSelection.single(2, 5) });
}

/** 收拢（emptyChange = 全空矩形、无字节）。 */
function collapse(st: EditorState, emptyChange = false): EditorState {
  const change = emptyChange ? ChangeSet.empty(st.doc.length) : collapseChange;
  return st.update({
    changes: change,
    selection: EditorSelection.single(2),
    effects: openImeCollapseSession.of({ preDoc: st.doc, collapseChange: change, depthBefore: undoDepth(st), preSelection: st.selection }),
    annotations: [isolateHistory.of("before"), Transaction.time.of(tick())],
    userEvent: "input.type.compose.start",
  }).state;
}

function beat(st: EditorState, changes: { from: number; to?: number; insert?: string }, sel: { anchor: number; head: number }, userEvent: string): EditorState {
  return st.update({
    changes,
    selection: EditorSelection.single(sel.anchor, sel.head, -1),
    annotations: [Transaction.time.of(tick())],
    userEvent,
  }).state;
}

/** 选区回读（纯选区，交 (a) extender 抑制）。 */
function selOnly(st: EditorState, pos: number): EditorState {
  return st.update({ selection: EditorSelection.single(pos), annotations: [Transaction.time.of(tick())], userEvent: "select" }).state;
}

/** 提交末尾的折叠光标拍。 */
function commitBeat(st: EditorState): EditorState {
  return st.update({ changes: { from: 2, insert: "是" }, selection: EditorSelection.single(3), annotations: [Transaction.time.of(tick())], userEvent: "input.type.compose" }).state;
}

function runUndo(st: EditorState): EditorState | null {
  let out: EditorState | null = null;
  const ok = undo({ state: st, dispatch: (tr) => { out = tr.state; } });
  return ok ? out : null;
}
function runRedo(st: EditorState): EditorState | null {
  let out: EditorState | null = null;
  const ok = redo({ state: st, dispatch: (tr) => { out = tr.state; } });
  return ok ? out : null;
}

/** 模拟取消算法：关会话 → while undo 撤到 depthBefore → 恢复矩形。返回结算后 state。 */
function settleCancel(st: EditorState, depthBefore: number): EditorState {
  const session = imeCollapseSession(st);
  assert.ok(session !== null);
  const comp = settleComposition(session);
  assert.equal(isCancelSession(comp), true);
  let settled = st.update({ effects: closeImeCollapseSession.of(null) }).state;
  while (undoDepth(settled) > depthBefore) {
    const next = runUndo(settled);
    assert.ok(next !== null);
    settled = next;
  }
  const expected = cancelRestoreSelection(session, comp);
  return settled.selection.eq(expected) ? settled : settled.update({ selection: expected, annotations: [Transaction.addToHistory.of(false)] }).state;
}

test("提交（单事件）：一次 undo 回原文与矩形、一次 redo 回提交且选区是折叠光标", () => {
  t = 0;
  let st = makeState();
  const depthBefore = undoDepth(st);
  st = collapse(st);
  st = beat(st, { from: 2, insert: "s" }, { anchor: 2, head: 3 }, "input.type.compose.start");
  st = selOnly(st, 3);
  st = beat(st, { from: 3, insert: "h" }, { anchor: 2, head: 4 }, "input.type.compose");
  st = selOnly(st, 4);
  st = beat(st, { from: 4, insert: "i" }, { anchor: 2, head: 5 }, "input.type.compose");
  st = selOnly(st, 5);
  st = beat(st, { from: 2, to: 5 }, { anchor: 2, head: 2 }, "input.type.compose");
  st = commitBeat(st);
  assert.equal(undoDepth(st) - depthBefore, 1, "单个事件覆盖整个会话");
  assert.ok(imeCollapseSession(st) !== null, "结算前会话仍在");
  // 结算提交（单个事件分支）：关会话 + recordSelectionAfterEdit。
  let settled = st.update({ effects: closeImeCollapseSession.of(null) }).state;
  settled = settled.update({ selection: settled.selection, userEvent: "select" }).state;
  const u = runUndo(settled);
  assert.ok(u !== null);
  assert.equal(u.doc.toString(), PRE);
  assert.equal(u.selection.main.from, 2);
  assert.equal(u.selection.main.to, 5);
  const r = runRedo(u);
  assert.ok(r !== null);
  assert.equal(r.doc.toString(), "X|是|Y");
  assert.equal(r.selection.main.head, 3);
  assert.equal(r.selection.main.empty, true, "redo 落提交后的折叠光标");
});

test("取消（非空矩形、有拍后 Esc）：净改动为空 → 撤回收拢，文档与矩形回组合前、撤销栈深度回 depthBefore", () => {
  t = 0;
  let st = makeState();
  const depthBefore = undoDepth(st);
  st = collapse(st);
  st = beat(st, { from: 2, insert: "s" }, { anchor: 2, head: 3 }, "input.type.compose.start");
  st = selOnly(st, 3);
  st = beat(st, { from: 3, insert: "h" }, { anchor: 2, head: 4 }, "input.type.compose");
  st = selOnly(st, 4);
  st = beat(st, { from: 4, insert: "i" }, { anchor: 2, head: 5 }, "input.type.compose");
  st = beat(st, { from: 2, to: 5 }, { anchor: 2, head: 2 }, "input.type.compose");
  const settled = settleCancel(st, depthBefore);
  assert.equal(settled.doc.toString(), PRE);
  assert.equal(settled.selection.main.from, 2);
  assert.equal(settled.selection.main.to, 5);
  assert.equal(undoDepth(settled), depthBefore);
});

test("取消（全空矩形、无拍即 Esc）：会话前那一步用户编辑存活", () => {
  t = 0;
  let st = makeState();
  // 会话前用户编辑一步。
  st = st.update({ changes: { from: 5, insert: "!" }, selection: EditorSelection.single(6), userEvent: "input.type", annotations: [Transaction.time.of(tick())] }).state;
  const depthBefore = undoDepth(st);
  assert.equal(depthBefore, 1, "会话前那一步编辑在栈里");
  // 全空矩形收拢（无字节），随后无任何组合拍直接 Esc。
  st = collapse(st, true);
  const settled = settleCancel(st, depthBefore);
  assert.equal(settled.doc.toString(), "X|BB|!Y", "会话前那一步编辑存活、收拢已撤");
  assert.equal(undoDepth(settled), depthBefore, "撤销栈深度回 depthBefore，未撤到会话之前");
});

test("取消（首拍间隔 ≥500ms 后 Esc）：depth +2，取消算法撤到 depthBefore", () => {
  t = 0;
  let st = makeState();
  const depthBefore = undoDepth(st);
  st = collapse(st);
  t += 600; // 首拍晚于收拢 600ms，收拢与首拍不并组。
  st = beat(st, { from: 2, insert: "s" }, { anchor: 2, head: 3 }, "input.type.compose.start");
  st = selOnly(st, 3);
  st = beat(st, { from: 3, insert: "h" }, { anchor: 2, head: 4 }, "input.type.compose");
  st = beat(st, { from: 4, insert: "i" }, { anchor: 2, head: 5 }, "input.type.compose");
  st = beat(st, { from: 2, to: 5 }, { anchor: 2, head: 2 }, "input.type.compose");
  assert.ok(undoDepth(st) - depthBefore >= 2, "间隔导致收拢与首拍分裂成多事件");
  const settled = settleCancel(st, depthBefore);
  assert.equal(settled.doc.toString(), PRE);
  assert.equal(settled.selection.main.from, 2);
  assert.equal(settled.selection.main.to, 5);
  assert.equal(undoDepth(settled), depthBefore);
});

test("组合中混入改名对账（addToHistory:false）：⌘Z 不回退改名、混入后 Esc 恢复原文加改名", () => {
  t = 0;
  let st = makeState();
  const depthBefore = undoDepth(st);
  st = collapse(st);
  st = beat(st, { from: 2, insert: "s" }, { anchor: 2, head: 3 }, "input.type.compose.start");
  st = selOnly(st, 3);
  // 改名对账混入：X→WX，addToHistory:false + appRewrite，不结束会话。
  st = st.update({
    changes: { from: 0, to: 1, insert: "WX" },
    userEvent: "input.rewrite",
    annotations: [appRewrite.of(true), Transaction.addToHistory.of(false), Transaction.time.of(tick())],
  }).state;
  st = beat(st, { from: 4, insert: "h" }, { anchor: 2, head: 5 }, "input.type.compose");
  st = beat(st, { from: 5, insert: "i" }, { anchor: 2, head: 6 }, "input.type.compose");
  st = beat(st, { from: 3, to: 6 }, { anchor: 3, head: 3 }, "input.type.compose");
  assert.ok(imeCollapseSession(st) !== null, "改名对账不结束会话");
  const settled = settleCancel(st, depthBefore);
  assert.equal(settled.doc.toString(), "WX|BB|Y", "改名保留、收拢与组合拍撤掉");
  assert.equal(undoDepth(settled), depthBefore);
  // 改名不在 undo 栈里：再 undo 不把改名撤成原文。
  const below = runUndo(settled);
  assert.ok(below === null || below.doc.toString() !== "X|BB|Y", "改名不是可撤销步骤");
});

test("提交退路（全空矩形）：会话拆成多事件，ChangeSet 合成重放成单条", () => {
  t = 0;
  let st = makeState();
  const depthBefore = undoDepth(st);
  st = collapse(st, true); // 全空：无字节。
  st = beat(st, { from: 2, insert: "s" }, { anchor: 2, head: 3 }, "input.type.compose.start");
  st = selOnly(st, 3);
  st = beat(st, { from: 3, insert: "h" }, { anchor: 2, head: 4 }, "input.type.compose");
  st = beat(st, { from: 4, insert: "i" }, { anchor: 2, head: 5 }, "input.type.compose");
  st = beat(st, { from: 2, to: 5 }, { anchor: 2, head: 2 }, "input.type.compose");
  st = commitBeat(st);
  assert.ok(undoDepth(st) - depthBefore > 1, "全空矩形提交分裂成多事件");
  const session = imeCollapseSession(st);
  assert.ok(session !== null);
  const comp = settleComposition(session);
  assert.equal(isCancelSession(comp), false);
  // 退路：关会话 → 撤到 depthBefore → ChangeSet 合成重放成单条。
  const finalSelection = st.selection;
  const finalDoc = st.doc;
  let settled = st.update({ effects: closeImeCollapseSession.of(null) }).state;
  while (undoDepth(settled) > depthBefore) {
    const next = runUndo(settled);
    assert.ok(next !== null);
    settled = next;
  }
  const replayChanges = fallbackReplayChanges(session, comp);
  const replaySelection = finalSelection.map(replayChanges.invert(settled.doc), 1);
  settled = settled.update({
    changes: replayChanges,
    selection: replaySelection,
    annotations: [isolateHistory.of("full"), Transaction.time.of(tick())],
    userEvent: "input.type.compose",
  }).state;
  assert.equal(settled.doc.toString(), finalDoc.toString());
  assert.equal(undoDepth(settled) - depthBefore, 1, "重放后合成单条事件");
});
