// IME 收拢会话的 history 层撤销分组（design.md §14）：用 EditorState + history 复现真机 trace 的事务序，
// 把设计评审实验 A–G 与 joinToEvent 列表 marker 回归钉成单测。这些用例只读 CM 的 history 行为，
// 不依赖编辑器视图；会话 / 结算 / 取消算法的行为由后续实现步的会话单测覆盖。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { history, isolateHistory, undoDepth } from "@codemirror/commands";

const DOC = "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| cx | d | 甲 |\n";
const CX = DOC.indexOf("cx"); // 45
const DX = DOC.indexOf("d |"); // 50
const S = (a: number, h: number, assoc = 0) => EditorSelection.single(a, h, assoc);

// Lumir 现行 joinToEvent（src/editor.ts:3175-3179，来自 329fda90）：compose.start 永不与前一事件并组
const lumirJoin = (tr: Transaction, adjacent: boolean) => adjacent && tr.annotation(Transaction.userEvent) !== "input.type.compose.start";
const sessionEvents = new Set(["input.type.compose.start", "input.type.compose"]);
const sessionJoin = (tr: Transaction, adjacent: boolean) => sessionEvents.has(tr.annotation(Transaction.userEvent) ?? "") || lumirJoin(tr, adjacent);

function runTrace(joinToEvent: (tr: Transaction, adjacent: boolean) => boolean, session: boolean, opts: { gapMs?: number; emptyRect?: boolean } = {}) {
  let st = EditorState.create({ doc: DOC, extensions: [history({ joinToEvent })], selection: S(CX, DX + 1) });
  let t = 0;
  const d = (spec: Record<string, unknown>) => {
    const anns = Array.isArray(spec.annotations) ? [...spec.annotations, Transaction.time.of(++t)] : [Transaction.time.of(++t)];
    st = st.update({ ...spec, annotations: anns }).state;
  };
  const selOnly = (sel: ReturnType<typeof S>) => {
    const annotations = session ? [Transaction.addToHistory.of(false), Transaction.time.of(++t)] : [Transaction.time.of(++t)];
    st = st.update({ selection: sel, userEvent: "select", annotations }).state;
  };
  if (opts.emptyRect) {
    d({ selection: S(CX), userEvent: "input.type.compose.start", annotations: [isolateHistory.of("before")] });
  } else {
    d({ changes: [{ from: CX, to: CX + 2 }, { from: DX, to: DX + 1 }], selection: S(CX), userEvent: "input.type.compose.start", annotations: [isolateHistory.of("before")] });
  }
  if (opts.gapMs) t += opts.gapMs;
  d({ changes: { from: CX, insert: "s" }, selection: S(CX, CX + 1, -1), userEvent: "input.type.compose.start" });
  selOnly(S(CX + 1));
  d({ changes: { from: CX + 1, insert: "h" }, selection: S(CX, CX + 2, -1), userEvent: "input.type.compose" });
  selOnly(S(CX + 2));
  d({ changes: { from: CX + 2, insert: "i" }, selection: S(CX, CX + 3, -1), userEvent: "input.type.compose" });
  selOnly(S(CX + 3));
  d({ changes: { from: CX, to: CX + 3 }, selection: S(CX), userEvent: "input.type.compose" });
  d({ changes: { from: CX, insert: "是" }, selection: S(CX + 1), userEvent: "input.type.compose" });
  return { st, undo: undoDepth(st), doc: st.doc.toString() };
}

const FINAL = "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| 是 |  | 甲 |\n";

test("A：现行配置复现 trace——收拢、首拍、提交是三个事件（3 次 undo）", () => {
  const r = runTrace(lumirJoin, false);
  assert.equal(r.undo, 3);
  assert.equal(r.doc, FINAL);
});

test("A3 反向必红：去掉 Lumir joinToEvent 规则后并成一个事件", () => {
  const r = runTrace((_tr, adjacent) => adjacent, false);
  assert.equal(r.undo, 1);
  assert.equal(r.doc, FINAL);
});

test("B：会话 joinToEvent + 回读排除 → 一个事件", () => {
  const r = runTrace(sessionJoin, true);
  assert.equal(r.undo, 1);
  assert.equal(r.doc, FINAL);
});

test("C：首拍晚于收拢 600ms → 会话合并也退回三个事件", () => {
  const r = runTrace(sessionJoin, true, { gapMs: 600 });
  assert.equal(r.undo, 3);
});

test("D：全空矩形（收拢只改选区、无字节）→ 提交分裂成两个事件", () => {
  const r = runTrace(sessionJoin, true, { emptyRect: true });
  assert.equal(r.undo, 2);
});

test("E 反向必红：master 普通组合先 abc（夹一个 move 选区）再拼音提交，多一个空事件", () => {
  let st = EditorState.create({ doc: "hello", extensions: [history()], selection: S(0) });
  let t = 0;
  const d = (spec: Record<string, unknown>) => { st = st.update({ ...spec, annotations: [Transaction.time.of(++t)] }).state; };
  d({ changes: { from: 0, insert: "abc" }, selection: S(3), userEvent: "input.type" });
  d({ selection: S(3), userEvent: "select" });
  d({ changes: { from: 3, insert: "s" }, selection: S(3, 4, -1), userEvent: "input.type.compose.start" });
  d({ selection: S(4), userEvent: "select" });
  d({ changes: { from: 4, insert: "h" }, userEvent: "input.type.compose" });
  d({ changes: { from: 5, insert: "i" }, userEvent: "input.type.compose" });
  d({ changes: { from: 3, to: 6 }, userEvent: "input.type.compose" });
  d({ changes: { from: 3, insert: "是" }, userEvent: "input.type.compose" });
  // abc + move 两拍后：s 单独成事件、h/i/delete 并成空事件、是 又单独——共 3 个事件
  assert.equal(undoDepth(st), 3);
});

test("G：组合中混入 input.rewrite（不带 isolate）→ compose 拍并进改写事件", () => {
  let st = EditorState.create({ doc: "hello", extensions: [history()], selection: S(0) });
  let t = 0;
  const d = (spec: Record<string, unknown>) => { st = st.update({ ...spec, annotations: [Transaction.time.of(++t)] }).state; };
  d({ changes: { from: 0, insert: "s" }, selection: S(0, 1, -1), userEvent: "input.type.compose.start" });
  d({ selection: S(1), userEvent: "select" });
  d({ changes: { from: 1, insert: "h" }, userEvent: "input.type.compose" });
  d({ changes: { from: 0, to: 2, insert: "Hello" }, userEvent: "input.rewrite" });
  d({ changes: { from: 2, insert: "i" }, userEvent: "input.type.compose" });
  d({ changes: { from: 2, to: 5 }, userEvent: "input.type.compose" });
  d({ changes: { from: 2, insert: "是" }, userEvent: "input.type.compose" });
  assert.equal(undoDepth(st), 2);
});

test("列表 marker 回归：普通组合的 compose.start 不与刚键入的列表 marker 并组（lumirJoin）", () => {
  let st = EditorState.create({ doc: "x", extensions: [history({ joinToEvent: lumirJoin })], selection: S(1) });
  let t = 0;
  const d = (spec: Record<string, unknown>) => { st = st.update({ ...spec, annotations: [Transaction.time.of(++t)] }).state; };
  d({ changes: { from: 1, insert: "- " }, selection: S(3), userEvent: "input.type" });
  d({ changes: { from: 3, insert: "s" }, selection: S(3, 4, -1), userEvent: "input.type.compose.start" });
  // compose.start 不并进 "- "：两个事件
  assert.equal(undoDepth(st), 2);
});