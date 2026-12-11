// src/ime-linear-compose.ts 的纯逻辑单测（change fix-ime-undo-grouping-dec11 tasks 2/3/5.3/5.4）：
// F 改标（组合首拍精确 .compose → .compose.start，不与更早无关事件并组）与非空选区组合后取消恢复。
// 只用 EditorState + history + 生产 transactionFilter，不碰 view / DOM（compositionstart/end 的复位与结算
// 由 resetLinearComposeTracking / settleLinearCompose 直接驱动，与生产 handler 同款闭包语义）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeSet, EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { history, undoDepth } from "@codemirror/commands";
import { createLinearComposeTracking, linearComposeFilter, resetLinearComposeTracking, settleLinearCompose } from "../../src/ime-linear-compose.ts";
import { imeCollapseSessionField, openImeCollapseSession, sessionJoinToEvent } from "../../src/ime-collapse-session.ts";

const S = (a: number, h?: number) => EditorSelection.single(a, h);
let T = 1_000_000;
const tm = (gap = 5) => Transaction.time.of((T += gap));

// Lumir 现行 joinToEvent（329fda90）：compose.start 不与前一普通输入并组（ime-collapse-session 的 sessionJoinToEvent 无会话分支）。
const lumirJoin = (tr: Transaction, adjacent: boolean) => adjacent && tr.annotation(Transaction.userEvent) !== "input.type.compose.start";

function mkState(doc: string, a: number, h?: number, withTracking: ReturnType<typeof createLinearComposeTracking> | null = null): EditorState {
  const exts = withTracking ? [history({ joinToEvent: lumirJoin }), linearComposeFilter(withTracking)] : [history({ joinToEvent: lumirJoin })];
  return EditorState.create({ doc, extensions: exts, selection: S(a, h) });
}

test("F 改标：组合首拍精确 .compose 改标为 .compose.start，另起事件、一次 ⌘Z 只撤本次组合", () => {
  const tracking = createLinearComposeTracking();
  let st = mkState("hello", 0, undefined, tracking);
  // 先键入 abc 并停顿超过分组窗口（60000ms）。
  st = st.update({ changes: { from: 0, insert: "abc" }, selection: S(3), userEvent: "input.type", annotations: [tm(60000)] }).state;
  // compositionstart：复位跟踪（生产在 compositionstart handler 里做）。
  resetLinearComposeTracking(tracking);
  // F 场景：compositionend 已清 compositionFirstChange，首拍回读被标成精确 .compose（不带 .start）。
  const tr = st.update({ changes: { from: 3, insert: "是" }, selection: S(3, 4), userEvent: "input.type.compose", annotations: [tm()] });
  assert.equal(tr.annotation(Transaction.userEvent), "input.type.compose.start", "首拍精确 .compose 被改标为 .compose.start");
  st = tr.state;
  assert.equal(st.doc.toString(), "abc是hello");
  assert.equal(undoDepth(st), 2, "abc 与本次组合是两个事件（不并入更早的 abc）");
});

test("F 反向必红：去掉改标（或非首拍）精确 .compose 无条件并进更早的 abc（一个事件）", () => {
  let st = mkState("hello", 0);
  st = st.update({ changes: { from: 0, insert: "abc" }, selection: S(3), userEvent: "input.type", annotations: [tm(60000)] }).state;
  const tr = st.update({ changes: { from: 3, insert: "是" }, selection: S(3, 4), userEvent: "input.type.compose", annotations: [tm()] });
  assert.equal(tr.annotation(Transaction.userEvent), "input.type.compose");
  assert.equal(undoDepth(tr.state), 1, "无改标：.compose 经 L507 并进 abc，一次 ⌘Z 会连带撤掉 abc");
});

test("F 只改首拍：同一组合后续 .compose 回读保持原样（组内合并），不再改标", () => {
  const tracking = createLinearComposeTracking();
  let st = mkState("hello", 0, undefined, tracking);
  resetLinearComposeTracking(tracking);
  const tr1 = st.update({ changes: { from: 0, insert: "s" }, selection: S(0, 1), userEvent: "input.type.compose", annotations: [tm()] });
  assert.equal(tr1.annotation(Transaction.userEvent), "input.type.compose.start", "首拍改标");
  st = tr1.state;
  const tr2 = st.update({ changes: { from: 1, insert: "h" }, selection: S(0, 2), userEvent: "input.type.compose", annotations: [tm()] });
  assert.equal(tr2.annotation(Transaction.userEvent), "input.type.compose", "后续拍不改标（保持 L507 组内合并）");
});

test("共存（后合并方责任）：矩形会话活跃时首拍精确 .compose 不改标", () => {
  const tracking = createLinearComposeTracking();
  let st = EditorState.create({
    doc: "hello",
    extensions: [history({ joinToEvent: sessionJoinToEvent }), imeCollapseSessionField, linearComposeFilter(tracking)],
    selection: S(0, 2),
  });
  // 打开矩形会话（收拢 effect）。
  st = st.update({
    changes: ChangeSet.of([{ from: 0, to: 2, insert: "" }], 5),
    selection: S(0),
    effects: openImeCollapseSession.of({ preDoc: st.doc, collapseChange: ChangeSet.of([{ from: 0, to: 2, insert: "" }], 5), preSelection: S(0, 2), sessionId: 1 }),
    userEvent: "input.type.compose.start",
  }).state;
  resetLinearComposeTracking(tracking);
  const tr = st.update({ changes: { from: 0, insert: "是" }, selection: S(0, 1), userEvent: "input.type.compose", annotations: [tm()] });
  assert.equal(tr.annotation(Transaction.userEvent), "input.type.compose", "矩形会话活跃时改标不生效");
});

test("非空选区取消恢复：选词→组合→Esc，词恢复、选区回到组合前、不新增撤销步", () => {
  const tracking = createLinearComposeTracking();
  let st = EditorState.create({ doc: "ab", extensions: [history({ joinToEvent: lumirJoin }), linearComposeFilter(tracking)], selection: S(2) });
  // 先键入「词」（用户上一步编辑）。
  st = st.update({ changes: { from: 2, insert: "词" }, selection: S(3), userEvent: "input.type", annotations: [tm()] }).state;
  assert.equal(st.doc.toString(), "ab词");
  const d0 = undoDepth(st);
  // 选中「词」[2,3) 后开始组合（compositionstart 复位）。
  st = st.update({ selection: S(2, 3), userEvent: "select", annotations: [tm()] }).state;
  resetLinearComposeTracking(tracking);
  // 首拍回读：选区被替换为 marked text。
  st = st.update({ changes: { from: 2, to: 3, insert: "s" }, selection: S(2, 3), userEvent: "input.type.compose.start", annotations: [tm()] }).state;
  st = st.update({ changes: { from: 3, insert: "h" }, selection: S(2, 4), userEvent: "input.type.compose", annotations: [tm()] }).state;
  st = st.update({ changes: { from: 4, insert: "i" }, selection: S(2, 5), userEvent: "input.type.compose", annotations: [tm()] }).state;
  // Esc：deleteCompositionText（无 insertFromComposition）。
  st = st.update({ changes: { from: 2, to: 5 }, selection: S(2), userEvent: "input.type.compose", annotations: [tm()] }).state;
  assert.equal(st.doc.toString(), "ab", "取消后（恢复前）词被删掉——WKWebView 现状");
  // 结算：判取消 → 撤销组合自己的事件恢复。
  const tr = settleLinearCompose(st, tracking);
  assert.ok(tr, "判为取消并拿到撤销事务");
  st = tr.state;
  assert.equal(st.doc.toString(), "ab词", "词恢复");
  assert.equal(st.selection.main.from, 2, "选区回到组合前");
  assert.equal(st.selection.main.to, 3);
  assert.equal(undoDepth(st), d0, "不新增撤销步（上一步「词」的撤销步仍在）");
});

test("非空选区提交（判据按结果）：提交「是」不误判为取消、不恢复", () => {
  const tracking = createLinearComposeTracking();
  let st = EditorState.create({ doc: "ab", extensions: [history({ joinToEvent: lumirJoin }), linearComposeFilter(tracking)], selection: S(2) });
  st = st.update({ changes: { from: 2, insert: "词" }, selection: S(3), userEvent: "input.type", annotations: [tm()] }).state;
  st = st.update({ selection: S(2, 3), userEvent: "select", annotations: [tm()] }).state;
  resetLinearComposeTracking(tracking);
  st = st.update({ changes: { from: 2, to: 3, insert: "s" }, selection: S(2, 3), userEvent: "input.type.compose.start", annotations: [tm()] }).state;
  st = st.update({ changes: { from: 3, insert: "h" }, selection: S(2, 4), userEvent: "input.type.compose", annotations: [tm()] }).state;
  st = st.update({ changes: { from: 4, insert: "i" }, selection: S(2, 5), userEvent: "input.type.compose", annotations: [tm()] }).state;
  st = st.update({ changes: { from: 2, to: 5 }, selection: S(2), userEvent: "input.type.compose", annotations: [tm()] }).state;
  // 提交：insertFromComposition「是」。
  st = st.update({ changes: { from: 2, insert: "是" }, selection: S(3), userEvent: "input.type.compose", annotations: [tm()] }).state;
  assert.equal(st.doc.toString(), "ab是", "提交后词被替换为「是」");
  const tr = settleLinearCompose(st, tracking);
  assert.equal(tr, null, "提交不判取消、不恢复（判据按结果，不是 compositionend.data）");
  assert.equal(st.doc.toString(), "ab是");
});

