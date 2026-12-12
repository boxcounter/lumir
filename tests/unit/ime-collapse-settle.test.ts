// 生产 settleImeCollapse（src/ime-collapse-session.ts 的纯函数）的结算语义单测（design §14.6 + 代码评审 PROBE-2..7）。
// 用真实 markdown + GFM 解析、生产挂点（field / extender / joinToEvent / filter / marker extender / invertedEffects），
// 驱动 {state,dispatch} 的 fake view，直接调 settleImeCollapse——不再在测试里重写一份结算算法（S14C-P3-4）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeSet, EditorSelection, EditorState, Text, Transaction } from "@codemirror/state";
import { history, isolateHistory, redo, undo, undoDepth } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { completeTree } from "./syntax-tree.ts";
import {
  collapsePlanForState,
  imeCollapseFilter,
  imeCollapseHistoryExtender,
  imeCollapseSession,
  imeCollapseSessionField,
  imeSessionMarkerExtender,
  imeSessionMarkerInvertedEffects,
  sessionJoinToEvent,
  setImeCollapseDiagnostic,
  settleImeCollapse,
} from "../../src/ime-collapse-session.ts";

setImeCollapseDiagnostic(() => {});
let T = 1_000_000;
const tm = (gap = 5) => Transaction.time.of((T += gap));
type FV = { state: EditorState; dispatch: (spec: any) => void };
function fakeView(state: EditorState): FV { const v: FV = { state, dispatch(spec) { const tr = spec instanceof Transaction ? spec : v.state.update(spec); v.state = tr.state; } }; return v; }
// R2-P1-1：像 CM 一样要求 tr.startState === 当前 state（dispatch 一个起点不符的事务就抛错）——抓住 state 快照 bug。
function strictFakeView(state: EditorState): FV { let cur = state; const v: FV = { get state() { return cur; }, dispatch(spec) { const tr = spec instanceof Transaction ? spec : cur.update(spec); if (tr.startState !== cur) throw new RangeError("stale state dispatch"); cur = tr.state; } }; return v; }
const ext = [
  markdown({ base: markdownLanguage, extensions: [GFM] }),
  history({ joinToEvent: sessionJoinToEvent }),
  imeCollapseSessionField,
  EditorState.transactionExtender.of(imeCollapseHistoryExtender),
  EditorState.transactionExtender.of(imeSessionMarkerExtender),
  imeSessionMarkerInvertedEffects,
  imeCollapseFilter(),
];
const line = (s: EditorState) => s.doc.toString().split("\n")[4];
function mk(doc: string, a: number, h: number): EditorState { return completeTree(EditorState.create({ doc, extensions: ext, selection: EditorSelection.single(a, h) })); }
// handler 收拢（与 editor.ts collapseShapeForComposition 同款：非线形选区、open + marker）。
// 收拢计划读语法树：fakeView 的每次 dispatch 都是增量重解析，机器忙时 20ms 预算落空，快照停在半截树，
// `selection-shape.ts` 判不出表格行而返回 null（2026-12-13 评审实测：CPU 压满时 master 100 次 1 红）。
// 计划一律在 completeTree 刷新后的快照上算——同一份文档、只刷新树快照，派发仍走 v.state。
function planOf(v: FV) { return collapsePlanForState(completeTree(v.state)); }
function handlerCollapse(v: FV): void { const plan = planOf(v); assert.ok(plan); if (!plan) return; v.dispatch({ changes: plan.changes, selection: plan.selection, effects: plan.effects, annotations: [isolateHistory.of("before"), tm()], userEvent: "input.type.compose.start" }); }
function pinyin(v: FV, at: number, commit: string | null): void {
  v.dispatch({ changes: { from: at, insert: "s" }, selection: EditorSelection.single(at, at + 1), userEvent: "input.type.compose.start", annotations: [tm()] });
  v.dispatch({ selection: EditorSelection.single(at + 1), userEvent: "select", annotations: [tm()] });
  v.dispatch({ changes: { from: at + 1, insert: "h" }, selection: EditorSelection.single(at, at + 2), userEvent: "input.type.compose", annotations: [tm()] });
  v.dispatch({ changes: { from: at + 2, insert: "i" }, selection: EditorSelection.single(at, at + 3), userEvent: "input.type.compose", annotations: [tm()] });
  v.dispatch({ changes: { from: at, to: at + 3 }, selection: EditorSelection.single(at), userEvent: "input.type.compose", annotations: [tm(2400)] });
  if (commit) v.dispatch({ changes: { from: at, insert: commit }, selection: EditorSelection.single(at + commit.length), userEvent: "input.type.compose", annotations: [tm()] });
}
const HEAD = "# probe\n\n| a | b | c |\n| --- | --- | --- |\n";

test("PROBE-1 trace：handler 收拢 + 拼音提交 = 单事件、一次 undo 回原文与矩形（基线）", () => {
  const D = HEAD + "| cx | d | 甲 |\n";
  const v = fakeView(mk(D, 45, 50));
  const d0 = undoDepth(v.state);
  handlerCollapse(v); pinyin(v, 45, "是");
  assert.equal(settleImeCollapse(v), "commit");
  assert.equal(line(v.state), "| 是 |  | 甲 |");
  undo(v);
  assert.equal(line(v.state), "| cx | d | 甲 |");
  assert.equal(undoDepth(v.state), d0);
});

test("PROBE-2（S14C-P1-1）：全空矩形提交退路，一次 ⌘Z 只撤「是」、不撤之前用户编辑", () => {
  const D = HEAD + "|  |  | 甲 |\nxyz\n";
  const v = fakeView(mk(D, 0, 0));
  const xyz = v.state.doc.toString().indexOf("xyz");
  v.dispatch({ changes: { from: xyz + 3, insert: "!" }, selection: EditorSelection.single(xyz + 4), userEvent: "input.type", annotations: [tm(60000)] });
  v.dispatch({ selection: EditorSelection.single(45, 48), userEvent: "select", annotations: [tm(3000)] });
  handlerCollapse(v); pinyin(v, 45, "是");
  assert.equal(settleImeCollapse(v), "fallback");
  undo(v);
  assert.ok(v.state.doc.toString().includes("xyz!"), "一次 undo 不连带撤掉用户上一步");
});

function saturate(v: FV, n: number): void { for (let i = 0; i < n; i++) v.dispatch({ changes: { from: v.state.doc.length, insert: "w" }, userEvent: "input.type", annotations: [tm(1000)] }); }

for (const n of [118, 119, 120]) test("PROBE-3（S14C-P1-2）饱和历史（" + n + " 个前置事件）Esc 取消恢复 cells 与矩形", () => {
  const D = HEAD + "| cx | d | 甲 |\n\n";
  const v = fakeView(mk(D, 0, 0)); saturate(v, n);
  v.dispatch({ selection: EditorSelection.single(45, 50), userEvent: "select", annotations: [tm(1000)] });
  handlerCollapse(v); pinyin(v, 45, null);
  assert.equal(settleImeCollapse(v), "cancel");
  assert.equal(line(v.state), "| cx | d | 甲 |");
});

for (const n of [118, 119, 120]) test("PROBE-4（S14C-P1-2）饱和历史（" + n + " 个前置事件）提交不写坏文档", () => {
  const D = HEAD + "| ab | c | 甲 |\n\n";
  const v = fakeView(mk(D, 0, 0)); saturate(v, n);
  v.dispatch({ selection: EditorSelection.single(45, 50), userEvent: "select", annotations: [tm(1000)] });
  handlerCollapse(v); pinyin(v, 45, "是是是");
  let err: string | null = null; try { settleImeCollapse(v); } catch (e) { err = String(e); }
  assert.equal(err, null);
  assert.equal(line(v.state), "| 是是是 |  | 甲 |");
});

test("PROBE-5（多行矩形）compositionstart observer 的 'input' 删除被中和、handler 收拢后提交一次撤销回两行矩形", () => {
  const D = HEAD + "| cx | d | 甲 |\n| 苹果 | 3 | 乙 |\n";
  const a = D.indexOf("cx"), h = D.indexOf("3");
  const v = fakeView(mk(D, a, h));
  const d0 = undoDepth(v.state);
  // CM compositionstart observer 派发的 "input" 删除：非线形选区上被 filter 中和（返回 []，文档不变）。
  v.dispatch({ changes: [{ from: a, to: h }], userEvent: "input", annotations: [tm()] });
  assert.equal(v.state.doc.toString(), D, "observer 的多行线性范围整体删除必须被中和，不落地");
  assert.equal(imeCollapseSession(v.state), null, "中和后不开启会话");
  // 收拢由 compositionstart handler 完成（非线形选区同款单行路径）。
  handlerCollapse(v);
  assert.equal(v.state.doc.toString().split("\n")[4], "|  |  | 甲 |");
  assert.equal(v.state.doc.toString().split("\n")[5], "|  |  | 乙 |");
  pinyin(v, v.state.selection.main.head, "是");
  assert.equal(settleImeCollapse(v), "commit");
  assert.equal(v.state.doc.toString().split("\n")[4], "| 是 |  | 甲 |");
  assert.equal(v.state.doc.toString().split("\n")[5], "|  |  | 乙 |");
  undo(v);
  assert.equal(v.state.doc.toString(), D, "一次 undo 回原文");
  assert.equal(undoDepth(v.state), d0);
});

test("PROBE-5b（组合形状）段落选进表格：observer 'input' 删除被中和、handler 收拢（线性部分删除 + 吸附行清空）后提交一次撤销", () => {
  const D = "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n";
  const a = D.indexOf("乙"), h = D.indexOf("c") + 1;
  const v = fakeView(mk(D, a, h));
  const d0 = undoDepth(v.state);
  // CM compositionstart observer 派发的 "input" 删除：组合形状上被 filter 中和（返回 []，文档不变）。
  v.dispatch({ changes: [{ from: a, to: h }], userEvent: "input", annotations: [tm()] });
  assert.equal(v.state.doc.toString(), D, "observer 的多行线性范围整体删除必须被中和，不落地");
  assert.equal(imeCollapseSession(v.state), null, "中和后不开启会话");
  // 收拢由 compositionstart handler 完成：线性部分「乙」删除、被吸附的表头行 + 第一数据行清空。
  handlerCollapse(v);
  assert.equal(v.state.doc.toString(), "前文甲\n\n|  |  |\n| --- | --- |\n|  |  |\n");
  pinyin(v, v.state.selection.main.head, "是");
  settleImeCollapse(v);
  assert.equal(v.state.doc.toString(), "前文甲是\n\n|  |  |\n| --- | --- |\n|  |  |\n");
  undo(v);
  assert.equal(v.state.doc.toString(), D, "一次 undo 回原文与组合形状");
  assert.equal(undoDepth(v.state), d0);
});

test("PROBE-5c（组合形状）Esc 取消：收拢 + marked text 删除后文档与组合形状回到组合前", () => {
  const D = "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n";
  const a = D.indexOf("乙"), h = D.indexOf("c") + 1;
  const v = fakeView(mk(D, a, h));
  const d0 = undoDepth(v.state);
  handlerCollapse(v);
  assert.equal(v.state.doc.toString(), "前文甲\n\n|  |  |\n| --- | --- |\n|  |  |\n");
  pinyin(v, v.state.selection.main.head, null);
  assert.equal(settleImeCollapse(v), "cancel");
  assert.equal(v.state.doc.toString(), D, "取消后回原文与组合形状");
  assert.equal(undoDepth(v.state), d0);
});

test("PROBE-5d（全空矩形退路重放）提交后折叠光标在提交文本末尾（不在其前）", () => {
  // 全空矩形收拢只改选区（无字节）；pinyin 的 2400ms 间隔让会话拆成多事件 → 退路 ChangeSet 合成重放。
  // 重放后光标必须落在「是」之后（S14C-R5-P3-2：真机空矩形提交 head 停在「是」前）。
  const D = HEAD + "|  |  | 甲 |\n";
  const v = fakeView(mk(D, 45, 48));
  handlerCollapse(v);
  assert.equal(v.state.doc.toString(), D, "全空矩形收拢不产生字节");
  pinyin(v, v.state.selection.main.head, "是");
  assert.equal(settleImeCollapse(v), "fallback");
  const doc = v.state.doc.toString();
  assert.equal(doc, HEAD + "| 是 |  | 甲 |\n");
  assert.equal(v.state.selection.main.head, doc.indexOf("是") + 1, "重放后折叠光标应在「是」末尾");
  assert.equal(v.state.selection.main.empty, true);
});

test("PROBE-5e（全空矩形退路重放）改名对账与提交文本重叠：不抛错、保留提交态、落诊断（S14C-R6-P3-1）", () => {
  // 改名对账（input.rewrite + addToHistory:false）与提交文本「是」重叠：退路重放坐标失配（ChangeSet 长度不匹配会抛错）。
  // 预校验须在 undoMarked 之前放弃重放、保留提交态，不抛错。
  const D = HEAD + "|  |  | 甲 |\n";
  const v = fakeView(mk(D, 45, 48));
  handlerCollapse(v);
  const at = v.state.selection.main.head;
  pinyin(v, at, "是");
  const diags: string[] = [];
  setImeCollapseDiagnostic((m) => diags.push(m));
  v.dispatch({ changes: { from: at, to: at + 1, insert: "改" }, userEvent: "input.rewrite", annotations: [Transaction.addToHistory.of(false)] });
  const committed = v.state.doc.toString();
  assert.equal(committed, HEAD + "| 改 |  | 甲 |\n", "改名对账把「是」改成「改」");
  assert.equal(settleImeCollapse(v), "fallback");
  setImeCollapseDiagnostic(() => {});
  assert.equal(v.state.doc.toString(), committed, "退路重放放弃后文档保持提交态");
  assert.ok(diags.some((m) => m.includes("退路重放预校验失败")), "应落预校验失败诊断：" + JSON.stringify(diags));
});

test("PROBE-6（S14C-P2-2）非 compositionstart 的 input（换行）不开启会话", () => {
  const D = HEAD + "| cx | d | 甲 |\n| ef | g | 乙 |\n";
  const g = D.indexOf("| g |") + 2;
  const v = fakeView(mk(D, 45, g + 1));
  v.dispatch({ changes: { from: 45, to: g + 1, insert: "\n" }, selection: EditorSelection.single(46), userEvent: "input", annotations: [tm()] });
  assert.equal(imeCollapseSession(v.state), null, "非组合 input 不开会话");
});

test("PROBE-7（S14C-P2-3）连续组合：先结算第一个词，第二个词单独一个撤销步", () => {
  const D = HEAD + "| cx | d | 甲 |\n";
  const v = fakeView(mk(D, 45, 50));
  handlerCollapse(v); pinyin(v, 45, "是");
  // compositionstart 同步结算第一个词（editor.ts 里先 settle 再开新会话）。
  assert.equal(settleImeCollapse(v), "commit");
  assert.equal(line(v.state), "| 是 |  | 甲 |");
  // 第二个词在光标 46 处普通组合（非矩形，无会话）。
  pinyin(v, 46, "的");
  undo(v);
  assert.equal(line(v.state), "| 是 |  | 甲 |", "一次 ⌘Z 只撤「的」，保留「是」");
});

test("R2-P1-1：严格 view（dispatch 校验 tr.startState === 当前 state）下结算不抛错、结果正确", () => {
  const D = HEAD + "| cx | d | 甲 |\n";
  const v = strictFakeView(mk(D, 45, 50));
  handlerCollapse(v); pinyin(v, 45, "是");
  assert.equal(settleImeCollapse(v), "commit");
  assert.equal(line(v.state), "| 是 |  | 甲 |");
});

test("R2-P1-2（R2-8）：提交第一个词后 Esc 第二个词，只撤第二个词的收拢、保留第一个词", () => {
  const D = HEAD + "| cx | d | 甲 |\n";
  const v = fakeView(mk(D, 45, 50));
  handlerCollapse(v); pinyin(v, 45, "是");
  assert.equal(settleImeCollapse(v), "commit");
  assert.equal(line(v.state), "| 是 |  | 甲 |");
  // 重新选矩形（| 是 |  | 甲 | 里 [45,48) = 是+空格），开第二个会话，Esc 无拍。
  v.dispatch({ selection: EditorSelection.single(45, 48), userEvent: "select", annotations: [tm()] });
  const plan2 = planOf(v);
  assert.ok(plan2, "第二个矩形应能收拢");
  handlerCollapse(v);
  assert.equal(settleImeCollapse(v), "cancel");
  assert.equal(line(v.state), "| 是 |  | 甲 |", "第二个词取消只撤第二个词的收拢，第一个词提交保留");
});

test("R2-P1-2（R2-7）：两个连续会话 id 不同", () => {
  const D = HEAD + "| cx | d | 甲 |\n";
  const v = fakeView(mk(D, 45, 50));
  handlerCollapse(v);
  const id1 = imeCollapseSession(v.state)!.sessionId;
  assert.equal(settleImeCollapse(v), "cancel");
  v.dispatch({ selection: EditorSelection.single(45, 50), userEvent: "select", annotations: [tm()] });
  handlerCollapse(v);
  const id2 = imeCollapseSession(v.state)!.sessionId;
  assert.notEqual(id2, id1, "两次会话 id 必须不同");
  assert.equal(settleImeCollapse(v), "cancel");
});

test("R2-P1-2（R2-9）：⌘Z 撤旧会话、⌘⇧Z 重做回，新会话结算不把旧会话算进去", () => {
  const D = HEAD + "| cx | d | 甲 |\n";
  const v = fakeView(mk(D, 45, 50));
  handlerCollapse(v); pinyin(v, 45, "是");
  assert.equal(settleImeCollapse(v), "commit");
  assert.equal(line(v.state), "| 是 |  | 甲 |");
  // ⌘Z 撤旧会话（id=1 进 redo 栈），再 ⌘⇧Z 重做回 done 栈。
  undo(v);
  assert.equal(line(v.state), "| cx | d | 甲 |");
  assert.ok(redo({ state: v.state, dispatch: (t) => v.dispatch(t) }));
  assert.equal(line(v.state), "| 是 |  | 甲 |");
  // 新会话（id=2）提交「的」——结算只数 id=2，不把重做回来的 id=1 算进去。
  v.dispatch({ selection: EditorSelection.single(45, 48), userEvent: "select", annotations: [tm()] });
  handlerCollapse(v); pinyin(v, 45, "的");
  assert.equal(settleImeCollapse(v), "commit");
  assert.equal(line(v.state), "| 的 |  | 甲 |");
});
