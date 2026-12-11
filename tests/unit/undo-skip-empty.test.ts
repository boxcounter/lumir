// src/undo-commands.ts 的纯逻辑单测（change fix-ime-undo-grouping-dec11 tasks 1/5.3/5.4）：
// 命令层「跳过空撤销步」——拼音提交 / 取消留下的空 ChangeSet 历史条目在 ⌘Z / ⌘⇧Z 时被跳过，
// 每次按键必有可见变化。只用公开 API（undo/redo 试算），不读 CM 未导出的 history 内部。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { history, redo, undo, undoDepth } from "@codemirror/commands";
import { collectHistoryTransactions, skipEmptyRedo, skipEmptyUndo, trialHistoryTransaction } from "../../src/undo-commands.ts";

const S = (a: number, h?: number) => EditorSelection.single(a, h);
let T = 1_000_000;
const tm = (gap = 5) => Transaction.time.of((T += gap));

/** 模拟 CM `view.dispatch(trs: Transaction[])` 的 fake view（校验 tr.startState 链式相接）。 */
type FV = { state: EditorState; dispatch: (trs: readonly Transaction[]) => void };
function fakeView(state: EditorState): FV {
  const v: FV = {
    state,
    dispatch(trs) {
      let cur = v.state;
      for (const tr of trs) {
        if (tr.startState !== cur) throw new RangeError("stale state dispatch");
        cur = tr.state;
      }
      v.state = cur;
    },
  };
  return v;
}

/** 普通段落拼音提交的完整事务序（评审实验 E）：abc → 组合 s/h/i → deleteCompositionText → insertFromComposition 是。
 *  提交后 done 栈 = [abc, 空事件, 是]（undoDepth 3，中间那个空事件是「每隔一次 ⌘Z 不做事」的来源）。 */
function pinyinCommitState(doc = "hello"): EditorState {
  let st = EditorState.create({ doc, extensions: [history()], selection: S(0) });
  const d = (spec: Record<string, unknown>) => { st = st.update({ ...spec, annotations: [tm()] }).state; };
  d({ changes: { from: 0, insert: "abc" }, selection: S(3), userEvent: "input.type" });
  d({ selection: S(3), userEvent: "select" });
  d({ changes: { from: 3, insert: "s" }, selection: S(3, 4), userEvent: "input.type.compose.start" });
  d({ selection: S(4), userEvent: "select" });
  d({ changes: { from: 4, insert: "h" }, userEvent: "input.type.compose" });
  d({ changes: { from: 5, insert: "i" }, userEvent: "input.type.compose" });
  d({ changes: { from: 3, to: 6 }, userEvent: "input.type.compose" });
  d({ changes: { from: 3, insert: "是" }, userEvent: "input.type.compose" });
  return st;
}

/** 空选区组合后取消：abc → 组合 s/h/i → deleteCompositionText（无 insertFromComposition）。done = [abc, 空事件]。 */
function pinyinCancelState(doc = "hello"): EditorState {
  let st = EditorState.create({ doc, extensions: [history()], selection: S(0) });
  const d = (spec: Record<string, unknown>) => { st = st.update({ ...spec, annotations: [tm()] }).state; };
  d({ changes: { from: 0, insert: "abc" }, selection: S(3), userEvent: "input.type" });
  d({ selection: S(3), userEvent: "select" });
  d({ changes: { from: 3, insert: "s" }, selection: S(3, 4), userEvent: "input.type.compose.start" });
  d({ selection: S(4), userEvent: "select" });
  d({ changes: { from: 4, insert: "h" }, userEvent: "input.type.compose" });
  d({ changes: { from: 5, insert: "i" }, userEvent: "input.type.compose" });
  d({ changes: { from: 3, to: 6 }, userEvent: "input.type.compose" });
  return st;
}

test("skip-empty undo：拼音提交后两次 ⌘Z 各产生一次可见变化、中间无空步", () => {
  const st = pinyinCommitState();
  assert.equal(st.doc.toString(), "abc是hello");
  assert.equal(undoDepth(st), 3, "abc / 空 / 是 三个事件");

  const v = fakeView(st);
  assert.equal(skipEmptyUndo(v), true);
  assert.equal(v.state.doc.toString(), "abchello", "第一次 ⌘Z 删掉「是」");
  assert.equal(skipEmptyUndo(v), true);
  assert.equal(v.state.doc.toString(), "hello", "第二次 ⌘Z 跳过空事件、删掉 abc");
  assert.equal(skipEmptyUndo(v), false, "第三次 ⌘Z 无事可做");
});

test("反向必红：不用 skip（裸 undo 试算）第二次会落在空事件上（docChanged=false）", () => {
  const st = pinyinCommitState();
  // 第一次裸 undo：删「是」。
  const tr1 = trialHistoryTransaction(undo, st);
  assert.ok(tr1);
  assert.equal(tr1.docChanged, true);
  // 第二次裸 undo：落在空事件上（不改变文档）——这正是 skip-empty 要跳掉的空步。
  const tr2 = trialHistoryTransaction(undo, tr1.state);
  assert.ok(tr2);
  assert.equal(tr2.docChanged, false, "裸 undo 第二次是空步");
  // skip-empty 在第二次会把空事件和 abc 一起收进链。
  const chain = collectHistoryTransactions(undo, tr1.state);
  assert.ok(chain);
  assert.equal(chain.length, 2, "链 = 空事件 + abc");
  assert.equal(chain[0].docChanged, false);
  assert.equal(chain[1].docChanged, true);
  assert.equal(chain[1].state.doc.toString(), "hello");
});

test("skip-empty redo：取消后 ⌘⇧Z 恢复 abc、不是空步", () => {
  const v = fakeView(pinyinCancelState());
  assert.equal(v.state.doc.toString(), "abchello");
  assert.equal(undoDepth(v.state), 2, "abc / 空 两个事件");
  // ⌘Z：跳过空事件，一次撤销到 hello。
  assert.equal(skipEmptyUndo(v), true);
  assert.equal(v.state.doc.toString(), "hello");
  // ⌘⇧Z：恢复 abc（可见变化）。
  assert.equal(skipEmptyRedo(v), true);
  assert.equal(v.state.doc.toString(), "abchello", "⌘⇧Z 恢复 abc");
  // 再 ⌘⇧Z：无可重做（选区条目不构成重做步）。
  assert.equal(skipEmptyRedo(v), false);
});

test("纯选区条目：undo/redo 返回 false（选区变化不进撤销栈，CM 常规语义沿用）", () => {
  let st = EditorState.create({ doc: "hello", extensions: [history()], selection: S(0) });
  st = st.update({ selection: S(3), userEvent: "select", annotations: [tm()] }).state;
  assert.equal(undoDepth(st), 0, "纯选区不构成撤销步");
  assert.equal(trialHistoryTransaction(undo, st), null);
  assert.equal(collectHistoryTransactions(undo, st), null);
  assert.equal(trialHistoryTransaction(redo, st), null);
  assert.equal(collectHistoryTransactions(redo, st), null);
});

