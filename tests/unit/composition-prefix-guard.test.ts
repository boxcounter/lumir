// 输入法组合删空时，组合起点之前的源码 MUST 逐字节不变（change retire-bare-marker-editing-state；合同
// docs/specs/lists.md L6「组合删除不越过组合起点」；实现 src/composition-prefix-guard.ts）。
//
// 重放 2026-12-13 真机 999r P2 记录的 WKWebView 事务序（evidence-999r-ime-convert-manual-tmp-20261213-175208/witness/
// ime-convert-p2-emptied.jsonl）：组合期 CM 的 DOM 回读依次写出
//   input.type.compose.start（插入 marked text）→ input.type.compose（逐字删 marked text）→
//   input.type.compose（WebKit 不可取消的 pending composition 删除再删掉组合前 k 个可编辑字符）。
// 输入分布：本行形态（普通文字 / 有序 / 无序 / 任务 / 引用内 / 段落后 / 列表项里）× 组合文本长度 × 被吞字符数
// k ∈ 1..组合前可编辑文本长度（含 WebKit 实测的「吞掉整段 marker」）× 是否分两次回读。期望值是常量（原文档），
// 不读生产判定。反向必红：不装 guard 时同一序列判红。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState, Transaction } from "@codemirror/state";
import type { Extension, TransactionSpec } from "@codemirror/state";
import { history, undo } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { compositionPrefixGuard, createCompositionAnchor } from "../../src/composition-prefix-guard.ts";

const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];

const DOCS: readonly string[] = [
  "- a\n  ab ", "- a\n  1. ", "- a\n  2. x", "- a\n  - ", "- [ ] a\n  1. ", "1. a\n   + ",
  "para\n1. ", "para\nab ", "para\n2. abc", "> para\n> 1. ", "> - a\n>   1. ", "ab", "- a", "1. ",
];
const MARKED = ["p", "pingguo", "ping'guo"] as const;

interface Run { doc: string; head: number; undone: string | null }

function replay(doc: string, marked: string, swallow: number, split: boolean, guarded: boolean): Run {
  const anchor = createCompositionAnchor();
  const extensions = [...MD, history(), ...(guarded ? [compositionPrefixGuard(anchor)] : [])];
  let state = EditorState.create({ doc, extensions, selection: EditorSelection.cursor(doc.length) });
  const start = doc.length;
  anchor.start = start; // compositionstart
  anchor.generation += 1;
  const apply = (spec: TransactionSpec) => { state = state.update(spec).state; };
  apply({ changes: { from: start, insert: marked }, selection: { anchor: start + marked.length }, userEvent: "input.type.compose.start" });
  // 逐字删 marked text（每次一条回读事务）。
  for (let n = marked.length; n > 1; n -= 1) {
    apply({ changes: { from: start + n - 1, to: start + n }, selection: { anchor: start + n - 1 }, userEvent: "input.type.compose" });
  }
  // 最后一下：WebKit 先删最后一个 marked 字符、再吞组合前 swallow 个可编辑字符；split = 两条回读（真机 999r），否则一条。
  if (split) {
    apply({ changes: { from: start, to: start + 1 }, selection: { anchor: start }, userEvent: "input.type.compose" });
    apply({ changes: { from: start - swallow, to: start }, selection: { anchor: start - swallow }, userEvent: "input.type.compose" });
  } else {
    apply({ changes: { from: start - swallow, to: start + 1 }, selection: { anchor: start - swallow }, userEvent: "input.type.compose" });
  }
  anchor.start = null; // compositionend 之后
  let undone: string | null = null;
  undo({ state, dispatch: (tr: Transaction) => { undone = tr.state.doc.toString(); } });
  return { doc: state.doc.toString(), head: state.selection.main.head, undone };
}

/** 组合起点之前、同一行里的可编辑字符数（WebKit 能吞到的上限；跨行不吞）。 */
function editableBefore(doc: string): number {
  return doc.length - (doc.lastIndexOf("\n") + 1);
}

function* cases(): Generator<{ doc: string; marked: string; swallow: number; split: boolean }> {
  for (const doc of DOCS) for (const marked of MARKED) for (let swallow = 1; swallow <= editableBefore(doc); swallow += 1) {
    for (const split of [true, false]) yield { doc, marked, swallow, split };
  }
}

test("不变量：组合删空后，组合起点之前的源码逐字节不变，光标落在组合起点", () => {
  const failures: string[] = [];
  let count = 0;
  for (const c of cases()) {
    count += 1;
    const r = replay(c.doc, c.marked, c.swallow, c.split, true);
    if (r.doc !== c.doc || r.head !== c.doc.length) failures.push(JSON.stringify(c) + " → " + JSON.stringify(r.doc) + " head " + r.head);
  }
  assert.ok(count > 200, "分布只有 " + count + " 例");
  assert.deepEqual(failures.slice(0, 6), [], failures.length + " / " + count + " 例违例");
});

test("组合删除本身照常生效：marked text 逐字删、未删空时组合起点之后的文字不受影响", () => {
  const anchor = createCompositionAnchor();
  let state = EditorState.create({ doc: "- a\n  1. ", extensions: [...MD, compositionPrefixGuard(anchor)], selection: EditorSelection.cursor(9) });
  anchor.start = 9;
  state = state.update({ changes: { from: 9, insert: "pin" }, selection: { anchor: 12 }, userEvent: "input.type.compose.start" }).state;
  state = state.update({ changes: { from: 11, to: 12 }, selection: { anchor: 11 }, userEvent: "input.type.compose" }).state;
  assert.equal(state.doc.toString(), "- a\n  1. pi");
  // 组合起点之后的替换（候选提交）不受约束。
  state = state.update({ changes: { from: 9, to: 11, insert: "苹果" }, selection: { anchor: 11 }, userEvent: "input.type.compose" }).state;
  assert.equal(state.doc.toString(), "- a\n  1. 苹果");
});

test("显式编辑命令不受约束：组合起点仍在（compositionend 之后同一拍）时 delete.backward 照常越过起点", () => {
  const anchor = createCompositionAnchor();
  let state = EditorState.create({ doc: "alpha beta\ngamma", extensions: [...MD, compositionPrefixGuard(anchor)], selection: EditorSelection.cursor(11) });
  anchor.start = 11;
  state = state.update({ changes: { from: 10, to: 11 }, selection: { anchor: 10 }, userEvent: "delete.backward" }).state;
  assert.equal(state.doc.toString(), "alpha betagamma", "行合并的 Backspace 不被收窄（editor-transition-matrix settling 格）");
});

test("组合之外不约束：组合结束后普通删除照常越过任意位置", () => {
  const anchor = createCompositionAnchor();
  let state = EditorState.create({ doc: "- a\n  1. ", extensions: [...MD, compositionPrefixGuard(anchor)], selection: EditorSelection.cursor(9) });
  assert.equal(anchor.start, null);
  state = state.update({ changes: { from: 6, to: 9 }, userEvent: "delete.backward" }).state;
  assert.equal(state.doc.toString(), "- a\n  ");
});

test("组合期起点之前的带插入变更不改写（不猜意图），起点随前方变更映射", () => {
  const anchor = createCompositionAnchor();
  let state = EditorState.create({ doc: "ab cd", extensions: [...MD, compositionPrefixGuard(anchor)], selection: EditorSelection.cursor(5) });
  anchor.start = 5;
  state = state.update({ changes: { from: 0, to: 2, insert: "XYZ" }, userEvent: "input.type.compose" }).state;
  assert.equal(state.doc.toString(), "XYZ cd", "带插入的变更原样通过");
  assert.equal(anchor.start, 6, "组合起点随前方变更映射");
  state = state.update({ changes: { from: 4, to: 6 }, userEvent: "input.type.compose" }).state;
  assert.equal(state.doc.toString(), "XYZ cd", "映射后的起点之前仍受保护");
});

test("撤销：受保护后的组合是一次可撤销编辑，撤销回到组合前文档", () => {
  for (const doc of ["- a\n  1. ", "para\n1. "]) {
    const r = replay(doc, "pingguo", 3, true, true);
    assert.equal(r.doc, doc);
    assert.equal(r.undone ?? doc, doc, JSON.stringify(doc) + "：撤销后仍是原文（不出现被吞后的中间态）");
  }
});

test("反向对照：不装 guard 时同一序列会吞掉组合前文字（判据有区分度）", () => {
  let swallowed = 0;
  let count = 0;
  for (const c of cases()) {
    count += 1;
    if (replay(c.doc, c.marked, c.swallow, c.split, false).doc !== c.doc) swallowed += 1;
  }
  assert.equal(swallowed, count, "无 guard 时每一例都应复现吞字");
});
