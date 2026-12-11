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
import { setComposing } from "../../src/selection-normalize.ts";
import { rectEdit } from "../../src/rect-edit.ts";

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
  // 结算：判取消 → 撤销组合自己的事件（链）恢复。
  const trs = settleLinearCompose(st, tracking);
  assert.ok(trs, "判为取消并拿到撤销事务链");
  st = trs[trs.length - 1].state;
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
  const trs = settleLinearCompose(st, tracking);
  assert.equal(trs, null, "提交不判取消、不恢复（判据按结果，不是 compositionend.data）");
  assert.equal(st.doc.toString(), "ab是");
});

test("多行线性选区取消恢复（观察者先删）：CM observer 先以 input 删跨行选区，Esc 后两行文字都恢复、不新增撤销步", () => {
  const tracking = createLinearComposeTracking();
  let st = EditorState.create({ doc: "line one\nline two", extensions: [history({ joinToEvent: lumirJoin }), linearComposeFilter(tracking)], selection: S(5, 13) });
  const d0 = undoDepth(st);
  // 生产顺序（评审 r1-delta IUG-D-P2-1）：插件 observer 复位先于 CM 内建 observer 删除执行。
  resetLinearComposeTracking(tracking);
  // CM compositionstart observer 再以 userEvent "input" 删掉跨行选区 [5,13) = "one\nline"（无 selection spec）。
  st = st.update({ changes: { from: 5, to: 13 }, userEvent: "input", annotations: [tm()] }).state;
  assert.equal(st.doc.toString(), "line  two", "观察者删除后跨行选区被删");
  // 反向必红判据：观察者删除这一拍就被捕获为被替换选区（旧实现不捕获 → 下面 settle 返回 null、文字不恢复）。
  assert.ok(tracking.pendingReplace !== null, "观察者删除被捕获为 pendingReplace");
  assert.equal(tracking.pendingReplace!.from, 5);
  assert.equal(tracking.pendingReplace!.to, 13);
  // 组合：首拍在折叠光标处插 marked text，随后删除。
  st = st.update({ changes: { from: 5, insert: "s" }, selection: S(5, 6), userEvent: "input.type.compose.start", annotations: [tm()] }).state;
  st = st.update({ changes: { from: 6, insert: "h" }, selection: S(5, 7), userEvent: "input.type.compose", annotations: [tm()] }).state;
  st = st.update({ changes: { from: 7, insert: "i" }, selection: S(5, 8), userEvent: "input.type.compose", annotations: [tm()] }).state;
  st = st.update({ changes: { from: 5, to: 8 }, selection: S(5), userEvent: "input.type.compose", annotations: [tm()] }).state;
  assert.equal(st.doc.toString(), "line  two", "取消后（恢复前）选中的文字仍被删");
  const trs = settleLinearCompose(st, tracking);
  assert.ok(trs, "判为取消并拿到撤销链");
  assert.equal(trs.length, 2, "链 = 空组合事件 + 观察者删除");
  st = trs[trs.length - 1].state;
  assert.equal(st.doc.toString(), "line one\nline two", "两行文字都恢复");
  assert.equal(st.selection.main.from, 5, "选区回到组合前");
  assert.equal(st.selection.main.to, 13);
  assert.equal(undoDepth(st), d0, "不新增撤销步");
});

test("P3-1：改标保留 Transaction.time / setComposing effect / addToHistory", () => {
  const tracking = createLinearComposeTracking();
  const st0 = EditorState.create({ doc: "hello", extensions: [history({ joinToEvent: lumirJoin }), linearComposeFilter(tracking)], selection: S(0) });
  resetLinearComposeTracking(tracking);
  const myTime = 123456789;
  const tr = st0.update({
    changes: { from: 0, insert: "s" },
    selection: S(0, 1),
    userEvent: "input.type.compose",
    effects: setComposing.of(true),
    annotations: [Transaction.time.of(myTime), Transaction.addToHistory.of(false)],
  });
  assert.equal(tr.annotation(Transaction.userEvent), "input.type.compose.start", "首拍改标生效");
  assert.equal(tr.annotation(Transaction.time), myTime, "Transaction.time 保留（不重加 Date.now）");
  assert.equal(tr.annotation(Transaction.addToHistory), false, "addToHistory 保留");
  assert.ok(tr.effects.some((e) => e.is(setComposing)), "setComposing effect 保留");
});

test("P3-1 反向必红：带已知注解（rectEdit）的精确 .compose 不改标、原样放行", () => {
  const tracking = createLinearComposeTracking();
  const st0 = EditorState.create({ doc: "hello", extensions: [history({ joinToEvent: lumirJoin }), linearComposeFilter(tracking)], selection: S(0) });
  resetLinearComposeTracking(tracking);
  // 带 rectEdit 的精确 .compose：不是纯组合回读，改标重建已知注解会丢掉 rectEdit，必须跳过改标。
  const tr = st0.update({
    changes: { from: 0, insert: "s" },
    selection: S(0, 1),
    userEvent: "input.type.compose",
    annotations: rectEdit.of(true),
  });
  assert.equal(tr.annotation(Transaction.userEvent), "input.type.compose", "带 rectEdit 的精确 .compose 不改标");
  assert.equal(tr.annotation(rectEdit), true, "rectEdit 注解保留");
});

