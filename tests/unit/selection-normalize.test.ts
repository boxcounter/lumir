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

/** 解析预算落空的注入（与 link-suggest / quote-prefix-reveal-dec14 同一写法）：`fn` 执行期间每读一次 `Date.now`
 *  墙钟快进 1s，CodeMirror 的每个解析时限（含事务内 `LanguageState.apply` 的 20ms）都只够推进一步。 */
function starved<T>(fn: () => T): T {
  const realNow = Date.now;
  let t = realNow();
  Date.now = () => (t += 1000);
  try {
    return fn();
  } finally {
    Date.now = realNow;
  }
}

test("同事务归一过的编辑仍可一次撤销", () => {
  let st = fresh();
  const para = DOC.indexOf("段落");
  // 同事务归一在 transactionFilter 里读被测事务的新 state（tr.state）：`LanguageState.apply` 的增量重解析只有
  // 20ms 墙钟预算，机器繁忙 / 整文件 stall clock 时预算落空，filter 看到半截树 → 不归一（评审 r1 实测 5/5 红）。
  // 树是在被测事务内部读的：事务前补 completeTree 没用（事务改了文档、treeLen 归零重来），事务后补也没用
  // （选区在 filter 里已按半截树定下，completeTree 只刷新事务之后的快照；2027-01-01 实测仍得 8..13）。
  // 所以只把**解析预算**钉住：事务期间把 Date.now 换成不前进的时钟（work 的 deadline 判据只读 Date.now，永不
  // 触发，解析只受 CPU 限制），结束后恢复。不写任何 history annotation，撤销分组保持原样（本用例只有一次文档
  // 变更，undoDepth 仍为 1）。
  // 外层 starved：每次都在「20ms 预算打空」下跑，冻时钟若被删就确定判红，不靠机器负载碰运气。
  starved(() => {
    const starvedNow = Date.now;
    const frozen = starvedNow();
    Date.now = () => frozen;
    try {
      st = st.update({ changes: { from: para, insert: "Z" }, selection: { anchor: HE, head: EOL }, userEvent: "input.type" }).state;
      assert.deepEqual(sel(st), TARGET);
      assert.equal(undoDepth(st), 1);
      undo({ state: st, dispatch: (tr) => { st = tr.state; } });
    } finally {
      Date.now = starvedNow;
    }
  });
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
  // 组合回读是文档变更事务：紧随其后的负向断言不读树（组合标志在场时 pendingNormalization 第一步就返回 null），
  // 但「结算后补做」的正向断言要读树——增量重解析的 20ms 预算落空时，半截树会一路留到那条 effect-only 事务
  // （LanguageState.apply 直接 return this），正向断言偶发红。先过 completeTree 把解析推进到整篇（同 undo 那条用例）。
  st = completeTree(st);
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
  // 同上（此处回读是纯选区事务、树本该已是整篇）：两条组合期用例同口径，读语法树前统一过 completeTree。
  st = completeTree(st);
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
  // 撤销是文档变更事务：`LanguageState.apply` 只给增量重解析 20ms 墙钟预算，机器繁忙时预算落空、快照停在
  // 半截树（2026-12-13 gate quick 并发跑单测实测：syntaxTreeAvailable 为假 → 形状退化成「表外线性」→
  // 下面 pendingNormalization 返回 null 的偶发红）。读语法树的断言一律先过共享 helper 把解析推进到整篇并
  // 刷新快照（tests/unit/syntax-tree.ts；与 ime-collapse-settle 的偶发红同款修法 54c9031b）——只等解析，
  // 不改文档 / 选区 / 历史，断言本身不动。
  st = completeTree(st);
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

// ---------------------------------------------------------------------------
// 空 cell 的编辑位置（editor-live-preview「空 cell 的编辑位置」，Alex 2026-12-10 真机现场）：折叠光标停在 grid cell 的 slot 两端时
// 朝 cell 内侧关联（slot 末端 assoc -1、slot 起点 assoc 1），位置不变；组合期不动；表外与 cell 内部不动。期望由本测试从合成源码
// 的字节位置自算（生成器知道每格写在哪），不读生产的表格模型。
// ---------------------------------------------------------------------------

const EDOC = "| a | b | c |\n| --- | --- | --- |\n| x | | z |\n|  | cx |w|\n\n段落 | 不是表。\n";
const caret = (s: EditorState) => ({ head: s.selection.main.head, empty: s.selection.main.empty, assoc: s.selection.main.assoc });

/** 生成器：每个非零宽 slot 的 [from, to]（自算：两根管道符之间）。 */
function slotsOf(doc: string, lineStart: number): { from: number; to: number }[] {
  const end = doc.indexOf("\n", lineStart);
  const line = doc.slice(lineStart, end);
  const pipes = [...line].map((ch, i) => (ch === "|" ? i : -1)).filter((i) => i >= 0);
  const out: { from: number; to: number }[] = [];
  for (let k = 0; k + 1 < pipes.length; k++) if (pipes[k + 1] > pipes[k] + 1) out.push({ from: lineStart + pipes[k] + 1, to: lineStart + pipes[k + 1] });
  return out;
}

test("空 cell 的编辑位置：slot 末端的折叠光标在同一事务里改为 assoc -1、slot 起点改为 assoc 1，位置不变；cell 内部不动", () => {
  const st = fresh(EDOC);
  const rows = [0, EDOC.indexOf("| x |"), EDOC.indexOf("|  | cx")];
  let checked = 0;
  for (const rowStart of rows) {
    for (const slot of slotsOf(EDOC, rowStart)) {
      for (const a of [0, -1, 1] as const) {
        const atEnd = caret(st.update({ selection: EditorSelection.create([EditorSelection.cursor(slot.to, a)]) }).state);
        assert.deepEqual(atEnd, { head: slot.to, empty: true, assoc: -1 }, "slot 末端 " + slot.to + " assoc " + a);
        const atStart = caret(st.update({ selection: EditorSelection.create([EditorSelection.cursor(slot.from, a)]) }).state);
        assert.equal(atStart.head, slot.from);
        assert.notEqual(atStart.assoc, -1, "slot 起点 " + slot.from + " assoc " + a);
        checked++;
      }
      for (let p = slot.from + 1; p < slot.to; p++) {
        const inner = caret(st.update({ selection: EditorSelection.create([EditorSelection.cursor(p, -1)]) }).state);
        assert.deepEqual(inner, { head: p, empty: true, assoc: -1 }, "cell 内部不改写 " + p);
      }
    }
  }
  assert.equal(checked, 27, "样本数（3 行 × 3 个非零宽 slot × 3 个起始 assoc）");
  // 改写后判据为假（幂等）
  const fixed = st.update({ selection: { anchor: slotsOf(EDOC, rows[1])[1].to } }).state;
  assert.equal(pendingNormalization(fixed), null);
});

test("空 cell 的编辑位置：表外（无表格的含管道符段落）与组合期不改写关联方向；undo 后由单独路径补做", () => {
  const st = fresh(EDOC);
  const para = EDOC.indexOf("段落 |") + 3;
  assert.equal(caret(st.update({ selection: EditorSelection.create([EditorSelection.cursor(para, 1)]) }).state).assoc, 1);
  const end = slotsOf(EDOC, EDOC.indexOf("| x |"))[1].to;
  const composing = st.update({ effects: setComposing.of(true) }).state;
  assert.equal(caret(composing.update({ selection: EditorSelection.create([EditorSelection.cursor(end, 1)]) }).state).assoc, 1);
  // 组合回读事务本身也不改写
  assert.equal(caret(st.update({ selection: EditorSelection.create([EditorSelection.cursor(end, 1)]), userEvent: "input.type.compose" }).state).assoc, 1);
  // filter:false（撤销 / 重做同款）绕过过滤器：pendingNormalization 给出单独路径的目标
  const bypass = st.update({ selection: EditorSelection.create([EditorSelection.cursor(end, 1)]), filter: false }).state;
  assert.deepEqual(pendingNormalization(bypass), { anchor: end, head: end, assoc: -1 });
});

test("空 cell 的编辑位置（反向必红）：去掉关联改写后，slot 末端的光标保持 assoc 1——同一判据在变异体上判假", () => {
  const plain = completeTree(EditorState.create({ doc: EDOC, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] })] }));
  const end = slotsOf(EDOC, EDOC.indexOf("| x |"))[1].to;
  const got = caret(plain.update({ selection: EditorSelection.create([EditorSelection.cursor(end, 1)]) }).state);
  assert.notDeepEqual(got, { head: end, empty: true, assoc: -1 });
});
