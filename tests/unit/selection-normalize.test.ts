// 选区归一（change propose-table-selection-shape-dec09 tasks 2.2c）的状态层单测。合同：delta「选区形状」的
// 「钳后的线性范围 SHALL 归一进 state.selection」三条路径 + 不归一时段 + 幂等。视图层的单独归一事务
// （排在更新之后 dispatch、拖拽松开后不滚动）归视觉场景（tasks 3.5）；这里钉判据本身。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import { history, undo, undoDepth } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { pointerPressField, pointerPressFrame } from "../../src/preview/reveal-gate.ts";
import { composingField, pendingNormalization, selectionNormalizationState, setComposing } from "../../src/selection-normalize.ts";
import { completeTree } from "./syntax-tree.ts";

const DOC = "| x | hello |\n| --- | --- |\n\n段落。\n";
const HE = DOC.indexOf("hello") + 2;
const EOL = DOC.indexOf("\n");
const TARGET = { anchor: HE, head: HE + 3 };

const fresh = (doc = DOC) =>
  completeTree(EditorState.create({
    doc,
    extensions: [markdown({ base: markdownLanguage, extensions: [GFM] }), history(), pointerPressField, selectionNormalizationState],
  }));
const sel = (s: EditorState) => ({ anchor: s.selection.main.anchor, head: s.selection.main.head });

test("同事务路径：⌘⇧→ 落到行尾管道之后，同一事务里归一为钳后区间；不增删 userEvent / scrollIntoView / addToHistory", () => {
  const tr = fresh().update({ selection: { anchor: HE, head: EOL }, userEvent: "select.extend", scrollIntoView: true });
  assert.deepEqual(sel(tr.state), TARGET);
  assert.equal(tr.annotation(Transaction.userEvent), "select.extend");
  assert.equal(tr.scrollIntoView, true);
  assert.equal(tr.annotation(Transaction.addToHistory), undefined);
  // 幂等：再按一次（再落到行尾）得到同一区间，归一后判据为假
  const again = tr.state.update({ selection: { anchor: HE, head: EOL } }).state;
  assert.deepEqual(sel(again), TARGET);
  assert.equal(pendingNormalization(again), null);
});

test("同事务归一过的编辑仍可一次撤销", () => {
  let st = fresh();
  const para = DOC.indexOf("段落");
  st = st.update({ changes: { from: para, insert: "Z" }, selection: { anchor: HE, head: EOL }, userEvent: "input.type" }).state;
  assert.deepEqual(sel(st), TARGET);
  assert.equal(undoDepth(st), 1);
  undo({ state: st, dispatch: (tr) => { st = tr.state; } });
  assert.equal(st.doc.toString(), DOC);
});

test("折叠光标、矩形与组合不归一", () => {
  const st = fresh();
  assert.deepEqual(sel(st.update({ selection: { anchor: EOL } }).state), { anchor: EOL, head: EOL });
  const x = DOC.indexOf("x");
  assert.deepEqual(sel(st.update({ selection: { anchor: x, head: EOL } }).state), { anchor: x, head: EOL });
  const para = DOC.indexOf("段落");
  assert.deepEqual(sel(st.update({ selection: { anchor: HE, head: para } }).state), { anchor: HE, head: para });
});

test("IME 组合期（StateField 标志）不改写任何事务的选区；结算后由单独归一补做", () => {
  let st = fresh().update({ effects: setComposing.of(true) }).state;
  assert.equal(st.field(composingField), true);
  st = st.update({ selection: { anchor: HE, head: EOL } }).state;
  assert.deepEqual(sel(st), { anchor: HE, head: EOL }, "组合期纯选区事务不被改写");
  // 组合回读（marked text 落在 cell 内），选区头仍在行尾管道之外
  st = st.update({ changes: { from: HE, insert: "s" }, selection: { anchor: HE, head: EOL + 1 }, userEvent: "input.type.compose" }).state;
  assert.deepEqual(sel(st), { anchor: HE, head: EOL + 1 }, "组合回读事务不被改写");
  assert.equal(pendingNormalization(st), null, "组合期不发单独归一");
  st = st.update({ effects: setComposing.of(false) }).state;
  assert.deepEqual(pendingNormalization(st), { anchor: HE, head: HE + 4 }, "结算后补做");
});

test("组合期从折叠光标起步：日文分节选中的非空选区回读（input.type.compose）由过滤器补写标志、不被归一抹掉", () => {
  // compositionstart 时是折叠光标（例如行尾管道之外开始组合）——b8cb03b8 起不写标志；回读事务经 filter 补写。
  let st = fresh();
  st = st.update({ selection: { anchor: HE } }).state;
  assert.equal(st.field(composingField), false, "折叠光标起步：compositionstart 未写标志");
  st = st.update({ selection: { anchor: HE, head: EOL }, userEvent: "input.type.compose" }).state;
  assert.equal(st.field(composingField), true, "回读事务在 filter 里补写组合标志（同一事务，不多 dispatch）");
  assert.deepEqual(sel(st), { anchor: HE, head: EOL }, "分节选中的非空选区不被归一改写");
  assert.equal(pendingNormalization(st), null, "组合期不发单独归一");
  st = st.update({ effects: setComposing.of(false) }).state;
  assert.deepEqual(pendingNormalization(st), TARGET, "结算后补做");
});

test("按压窗口内只在形状上钳、不改选区；窗口关闭后由单独归一补做", () => {
  let st = fresh();
  st = st.update({ effects: pointerPressFrame.of(st.selection) }).state;
  st = st.update({ selection: { anchor: HE, head: EOL }, userEvent: "select.pointer" }).state;
  assert.deepEqual(sel(st), { anchor: HE, head: EOL });
  assert.equal(pendingNormalization(st), null);
  st = st.update({ effects: pointerPressFrame.of(null) }).state;
  assert.deepEqual(pendingNormalization(st), TARGET);
  st = st.update({ selection: TARGET, annotations: Transaction.addToHistory.of(false) }).state;
  assert.equal(pendingNormalization(st), null, "单独归一后幂等");
});

test("撤销到记录了未归一选区的历史点后，单独归一使形状与 state.selection 相等", () => {
  let st = fresh();
  st = st.update({ effects: pointerPressFrame.of(st.selection) }).state;
  st = st.update({ selection: { anchor: HE, head: EOL } }).state; // 按压期间未归一
  const para = DOC.indexOf("段落");
  // 一条与表格无关的文档改动落地（关闭按压窗口，起点选区未归一并被记进历史）
  st = st.update({ changes: { from: para, insert: "URL标题" } }).state;
  assert.equal(st.field(pointerPressField), null);
  undo({ state: st, dispatch: (tr) => { st = tr.state; } });
  assert.equal(st.doc.toString(), DOC);
  assert.deepEqual(sel(st), { anchor: HE, head: EOL }, "撤销（filter:false）还原出未归一选区");
  const target = pendingNormalization(st);
  assert.deepEqual(target, TARGET);
  st = st.update({ selection: target!, annotations: Transaction.addToHistory.of(false) }).state;
  assert.deepEqual(sel(st), TARGET);
  assert.equal(pendingNormalization(st), null);
});

test("只读会话同样归一（只改选区）", () => {
  const st = completeTree(EditorState.create({
    doc: DOC,
    extensions: [EditorState.readOnly.of(true), markdown({ base: markdownLanguage, extensions: [GFM] }), pointerPressField, selectionNormalizationState],
  }));
  assert.deepEqual(sel(st.update({ selection: { anchor: HE, head: EOL } }).state), TARGET);
});
