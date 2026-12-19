// 文件内搜索替换（change add-in-file-replace-dec19）的纯逻辑单测。
//
// 只走 src/search.ts 的 planReplaceOne / planReplaceAll 的纯算定 + EditorState.update（不碰 DOM、
// 不建 EditorView）：替换区间、替换后选区、字面插入、无级联、>1000 全量、只读早退、撤销隔离。
// 面板 DOM / 焦点 / IME / Tab 循环与真实 WKWebView 行为归视觉场景与验收场景。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { TransactionSpec } from "@codemirror/state";
import { history, isolateHistory, redo, undo, undoDepth } from "@codemirror/commands";
import { SearchQuery } from "@codemirror/search";
import { planReplaceAll, planReplaceOne, tallyMatches } from "../../src/search.ts";
import {
  KEYLESS_COMMAND_IDS,
  KEY_BINDINGS,
  NON_TAB_GLOBAL_COMMAND_IDS,
  applyKeyOverrides,
  keyToken,
  scopeOfCommand,
} from "../../src/keys.ts";
import { COMMAND_META } from "../../src/command-meta.ts";
import { trustedLoad } from "../../src/editor-annotations.ts";
import { allowSessionChange } from "../../src/change-filter.ts";

function query(search: string, replace = "", caseSensitive = false): SearchQuery {
  return new SearchQuery({ search, replace, caseSensitive });
}

function makeState(
  doc: string,
  selection: { anchor: number; head?: number } | EditorSelection = EditorSelection.cursor(0),
  extensions: readonly unknown[] = [history()],
): EditorState {
  return EditorState.create({ doc, selection, extensions: extensions as never });
}

function apply(state: EditorState, spec: TransactionSpec | null): EditorState {
  assert.ok(spec !== null, "应当产生替换事务");
  return state.update(spec).state;
}

function undoOnce(state: EditorState): EditorState {
  let out = state;
  const handled = undo({ state, dispatch(transaction) { out = transaction.state; } });
  assert.equal(handled, true, "应当能撤销");
  return out;
}

function redoOnce(state: EditorState): EditorState {
  let out = state;
  const handled = redo({ state, dispatch(transaction) { out = transaction.state; } });
  assert.equal(handled, true, "应当能重做");
  return out;
}

function selectionOf(state: EditorState): [number, number] {
  return [state.selection.main.from, state.selection.main.to];
}

test("单次替换：当前匹配只改一处、选区推进到下一处、计数按新文档重算（大小写开启）", () => {
  const q = query("note", "NOTE", true);
  const before = makeState("note one note two note", { anchor: 0, head: 4 });
  const after = apply(before, planReplaceOne(before, q));
  assert.equal(after.doc.toString(), "NOTE one note two note");
  assert.deepEqual(selectionOf(after), [9, 13], "选区移到第二处 note");
  const tally = tallyMatches(after, q);
  assert.equal(tally.total, 2);
  assert.equal(tally.index, 0, "选区落在剩余匹配的第一处 → 计数 1/2");
  const after2 = apply(after, planReplaceOne(after, q));
  assert.equal(after2.doc.toString(), "NOTE one NOTE two note", "第二次替换只改第二处");
  assert.deepEqual(selectionOf(after2), [18, 22]);
});

test("大小写关闭：替换与查找共用同一匹配集合（NOTE 也匹配 note）", () => {
  const q = query("note", "NOTE");
  const before = makeState("note one note two note", { anchor: 0, head: 4 });
  const after = apply(before, planReplaceOne(before, q));
  assert.equal(after.doc.toString(), "NOTE one note two note");
  assert.equal(tallyMatches(after, q).total, 3, "NOTE 被算进匹配集合");
});

test("选区不在匹配上：直接替换下一处（不是只选中一拍），并环绕到剩余匹配", () => {
  const q = query("note", "X", true);
  const before = makeState("note one note", { anchor: 5 });
  assert.equal(tallyMatches(before, q).index, -1, "前置：选区不在任何匹配上");
  const after = apply(before, planReplaceOne(before, q));
  assert.equal(after.doc.toString(), "note one X", "从选区起的第一处匹配被替换（文档确实改变）");
  assert.deepEqual(selectionOf(after), [0, 4], "无下一处时环绕到剩余的匹配");
});

test("替换不会在插入文本里原地打转：a → aa 的下一处取自插入文本末尾之后", () => {
  const q = query("a", "aa", true);
  let state = makeState("a a a", { anchor: 0, head: 1 });
  state = apply(state, planReplaceOne(state, q));
  assert.equal(state.doc.toString(), "aa a a");
  assert.deepEqual(selectionOf(state), [3, 4], "下一处是原文档的第二处 a，不是刚插入的 a");
  state = apply(state, planReplaceOne(state, q));
  assert.equal(state.doc.toString(), "aa aa a");
  assert.deepEqual(selectionOf(state), [6, 7]);
});

test("全部替换：全文档覆盖 1200 处（不受 1000 计数上限截断），计数归零", () => {
  const doc = "old ".repeat(1200);
  const q = query("old", "new", true);
  const before = makeState(doc);
  const spec = planReplaceAll(before, q);
  assert.ok(Array.isArray(spec?.changes), "changes 是区间数组");
  assert.equal((spec!.changes as unknown[]).length, 1200);
  const after = apply(before, spec);
  assert.equal(after.doc.toString(), "new ".repeat(1200));
  const tally = tallyMatches(after, q);
  assert.equal(tally.total, 0);
  assert.equal(tally.index, -1);
});

test("全部替换无级联：替换文本里的查询串不在同一轮再替换", () => {
  const q = query("a", "aa", true);
  const before = makeState("a a a");
  const after = apply(before, planReplaceAll(before, q));
  assert.equal(after.doc.toString(), "aa aa aa");
});

test("空替换串等价于删除；替换串按字面插入（$1$& 不展开）", () => {
  const empty = query("a", "", true);
  const deleted = apply(makeState("x-a-y-a-z"), planReplaceAll(makeState("x-a-y-a-z"), empty));
  assert.equal(deleted.doc.toString(), "x--y--z");

  const literal = query("a", "$1$&", true);
  const src = makeState("a", { anchor: 0, head: 1 });
  const one = apply(src, planReplaceOne(src, literal));
  assert.equal(one.doc.toString(), "$1$&", "单次替换字面插入");
  const allSrc = makeState("a a");
  assert.equal(apply(allSrc, planReplaceAll(allSrc, literal)).doc.toString(), "$1$& $1$&", "全部替换字面插入");
});

test("大小写开关同时作用于全部替换：开着只改 note，Note 原样保留", () => {
  const before = makeState("Note note");
  const on = apply(before, planReplaceAll(before, query("note", "X", true)));
  assert.equal(on.doc.toString(), "Note X");
  const off = apply(before, planReplaceAll(before, query("note", "X", false)));
  assert.equal(off.doc.toString(), "X X");
});

test("只读 / 空查询 / 无匹配：算定返回 null（入口早退，不产生事务）", () => {
  const readOnlyState = makeState("note note", undefined, [history(), EditorState.readOnly.of(true)]);
  assert.equal(planReplaceOne(readOnlyState, query("note", "X", true)), null);
  assert.equal(planReplaceAll(readOnlyState, query("note", "X", true)), null);
  assert.equal(tallyMatches(readOnlyState, query("note", "X", true)).total, 2, "只读时查找计数照常");
  const plain = makeState("note note");
  assert.equal(planReplaceOne(plain, query("", "X")), null);
  assert.equal(planReplaceAll(plain, query("zzz", "X")), null);
});

test("只读第二层防线：把替换 spec 直接 dispatch 到不可编辑会话，changeFilter（共用判据）拒收文档改动", () => {
  // 判据本体在 src/change-filter.ts：editor.ts 的 changeFilter 与这里引用同一份实现
  // （allowSessionChange），不再各自复刻表达式——产品代码改坏共用判据、或在调用处改成恒放行 /
  // 内联旧表达式，本用例都会变红（见下一个实现守卫）。
  // currentEditable 是实例级投影；不可编辑会话（editor.ts 按会话 editable=false 同步）读它是 false。
  let currentEditable = false;
  const nonEditable = EditorState.create({
    doc: "note note",
    selection: EditorSelection.cursor(0),
    extensions: [
      history(),
      EditorState.readOnly.of(true),
      EditorState.changeFilter.of((tr) => allowSessionChange(tr, currentEditable)),
    ],
  });
  // 从可编辑状态算定与正常替换相同形状的 spec（绕过 planReplace 入口的 state.readOnly 早退）：
  // 这一步证明 spec 本身含可改文档的 changes，而不是空事务。
  const editable = makeState("note note", { anchor: 0, head: 4 });
  const one = planReplaceOne(editable, query("note", "X", true));
  const all = planReplaceAll(editable, query("note", "X", true));
  assert.ok(one !== null && all !== null, "可编辑状态下同一 spec 正常算定");

  const oneResult = nonEditable.update(one!);
  assert.equal(oneResult.docChanged, false, "单次替换的 docChanged 被 changeFilter 拒收");
  assert.equal(oneResult.state.doc.toString(), "note note", "文档逐字节不变");
  assert.equal(undoDepth(oneResult.state), 0, "被拒收的替换不进撤销栈（undoDepth=0）");
  assert.equal(undo({ state: oneResult.state, dispatch() {} }), false, "无可撤销的替换步");

  const allResult = nonEditable.update(all!);
  assert.equal(allResult.docChanged, false, "全部替换的 docChanged 被 changeFilter 拒收");
  assert.equal(allResult.state.doc.toString(), "note note", "全文档逐字节不变");
  assert.equal(undoDepth(allResult.state), 0, "被拒收的全部替换不进撤销栈");

  // 对照：同一 spec 在同一 state 上把实例投影翻回 editable（changeFilter 放行）就会生效——
  // 证明被拒收的是过滤器，而不是 spec 失效或 state 没接 changeFilter。
  currentEditable = true;
  const allowed = nonEditable.update(one!);
  assert.equal(allowed.docChanged, true);
  assert.equal(allowed.state.doc.toString(), "X note", "投影为可编辑时同一 spec 生效");

  // 另一条既有豁免同形：trustedLoad 装载事务在只读投影下仍放行（共用判据的 annotation 分支）。
  currentEditable = false;
  const trusted = nonEditable.update({ changes: { from: 0, insert: "Z" }, annotations: trustedLoad.of(true) });
  assert.equal(trusted.docChanged, true);
  assert.equal(trusted.state.doc.toString(), "Znote note");
});

test("实现守卫：editor.ts 的 changeFilter 引用共用判据，不得内联复刻或恒放行", () => {
  const source = readFileSync(new URL("../../src/editor.ts", import.meta.url), "utf8");
  const at = source.indexOf("EditorState.changeFilter.of(");
  assert.ok(at >= 0, "editor.ts 应安装 EditorState.changeFilter");
  const callSite = source.slice(at, at + 200);
  assert.match(
    callSite,
    /\ballowSessionChange\(tr,\s*currentEditable\)/,
    "changeFilter 必须调用共用判据 allowSessionChange(tr, currentEditable)",
  );
  assert.ok(
    !/tr\.docChanged\s*&&\s*!currentEditable\s*&&\s*!tr\.annotation\(trustedLoad\)/.test(source),
    "editor.ts 不得再内联复刻 changeFilter 判据表达式（回到两处真源）",
  );
});

test("替换事务带 isolateHistory full；连续两次单次替换是两个独立撤销步", () => {
  const q = query("a", "X", true);
  let state = makeState("a a a", { anchor: 0, head: 1 });
  const tr = state.update(planReplaceOne(state, q)!);
  assert.equal(tr.annotation(isolateHistory), "full");
  state = tr.state;
  state = apply(state, planReplaceOne(state, q));
  assert.equal(state.doc.toString(), "X X a");
  const once = undoOnce(state);
  assert.equal(once.doc.toString(), "X a a", "一次撤销只回退第二次替换（没有被并成一步）");
  const twice = undoOnce(once);
  assert.equal(twice.doc.toString(), "a a a");
  const redone = redoOnce(twice);
  assert.equal(redone.doc.toString(), "X a a");
});

test("全部替换：一次撤销逐字节还原且不连带之前的编辑；重做整体恢复", () => {
  const q = query("old", "new", true);
  let state = makeState("old old old");
  state = state.update({ changes: { from: 0, insert: "PRE " }, userEvent: "input.type" }).state;
  state = apply(state, planReplaceAll(state, q));
  assert.equal(state.doc.toString(), "PRE new new new");
  const undone = undoOnce(state);
  assert.equal(undone.doc.toString(), "PRE old old old", "替换被一次撤销、之前的编辑仍在");
  const redone = redoOnce(undone);
  assert.equal(redone.doc.toString(), "PRE new new new", "重做整体恢复同一批替换");
});
test("⌥⌘F 入口：Cmd-Alt-KeyF 全局绑定、可重绑 / 解绑、进全局组与命令元数据", () => {
  const binding = KEY_BINDINGS.find((item) => item.command === "app.search-replace-open");
  assert.equal(binding?.key, "Cmd-Alt-KeyF");
  assert.equal(binding?.scope, "global");
  assert.ok(NON_TAB_GLOBAL_COMMAND_IDS.includes("app.search-replace-open" as never));
  assert.equal(KEYLESS_COMMAND_IDS.includes("app.search-replace-open" as never), false);
  assert.equal(scopeOfCommand("app.search-replace-open"), "global");
  assert.equal(COMMAND_META["app.search-replace-open"].labelKey, "D1361");
  assert.equal(COMMAND_META["app.search-replace-open"].aliases?.includes("find and replace"), true);
  // 含 Alt 的组合按物理键 code 判定：Option 层把 event.key 变成 ƒ，code 仍是 KeyF。
  assert.equal(
    keyToken({ key: "ƒ", code: "KeyF", metaKey: true, ctrlKey: false, altKey: true, shiftKey: false }),
    "Cmd-Alt-KeyF",
  );
  const rebound = applyKeyOverrides({ "Cmd-Alt-KeyF": null, "Cmd-Alt-KeyG": "app.search-replace-open" });
  assert.equal(rebound.bindings.find((item) => item.command === "app.search-replace-open")?.key, "Cmd-Alt-KeyG");
  assert.deepEqual(rebound.warnings, []);
  const killed = applyKeyOverrides({ "Cmd-Alt-KeyF": null });
  assert.equal(killed.bindings.some((item) => item.command === "app.search-replace-open"), false);
});
