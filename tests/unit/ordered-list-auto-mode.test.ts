// 段落后 marker 形文本行（「1. 」「2. abc」「+ 」等语法树不认作列表项的行）的显示与按键合同单测。
//
// 沿革：本文件原是 M461（change editor-ordered-list-auto-mode-on-marker，Alex 2026-10-12 dogfood
// 裁决「输入『1. 』即进入列表编辑模式」）的合同单测，钉住光标驻留时把这类行补画成列表、Enter 两态
// 分派（空项退出 / 续下一序号）与内容起点 Backspace 一次删 marker。ADR 0012「编辑层只显露、不预演」
// （Alex 2026-12-13 批准）取代了那项裁决，change retire-bare-marker-editing-state 撤销了上述行为；
// 现在的合同（docs/specs/lists.md S2 / S3，Alex 2026-12-13 采纳选项 P）：这类行是**非结构行**，
// 按字面显示、与光标无关；Enter / Backspace 与同位置的普通文字相同。全分布的属性测试在
// tests/unit/reveal-only-guard.test.ts，本文件保留原 M461 的定向形态并改写为新期望。
//
// 判定只读「行文本 + 真 lezer 解析树」：渲染走生产 listLineRender，Enter 走生产 enterWithAutoIndent，
// Backspace 走生产 md 的键位链（上游 deleteMarkupBackward → 字素删除；ASCII 下与 deleteCharBackward
// 等价）。setext 候选 para\n- 的源码隔离（list-setext-shield）也在这里钉住。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, EditorSelection } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { deleteCharBackward } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { deleteMarkupBackward, markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { listLineRender } from "../../src/preview/lists.ts";
import { enterWithAutoIndent } from "../../src/enter-indent.ts";
import { completeTree } from "./syntax-tree.ts";

const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];

function stateAt(doc: string, pos: number, extensions: Extension[] = MD): EditorState {
  return completeTree(EditorState.create({ doc, extensions, selection: EditorSelection.cursor(pos) }));
}

/** 第 lineNumber 行在 editing（判据选区相接）下的渲染判定。 */
function render(doc: string, lineNumber: number, editing: boolean) {
  const state = stateAt(doc, 0);
  return listLineRender(syntaxTree(state), state.doc, state.doc.line(lineNumber), editing);
}

function press(command: (view: EditorView) => boolean, doc: string, pos: number, extensions: Extension[] = MD) {
  const state = stateAt(doc, pos, extensions);
  let next = state;
  let dispatches = 0;
  const view = {
    state,
    dispatch: (tr: { state: EditorState }) => {
      dispatches += 1;
      next = tr.state;
    },
  } as unknown as EditorView;
  const handled = command(view);
  return { handled, doc: next.doc.toString(), cursor: next.selection.main.head, dispatches };
}

const enter = (view: EditorView) => enterWithAutoIndent(view, "md", true);
const backspace = (view: EditorView) => deleteMarkupBackward(view) || deleteCharBackward(view);

// ---------------------------------------------------------------------------
// A. 显示：非结构行按字面，与光标无关；真列表照旧
// ---------------------------------------------------------------------------

test("显示：段落后的 1. / 2. abc / 1) / 缩进 1. / 引用内 1. / + / * 在两种选区状态下都按字面", () => {
  for (const doc of ["para\n1. ", "para\n2. abc", "para\n1) ", "para\n  1. ", "> para\n> 1. ", "para\n+ ", "para\n* ", "para\n1."]) {
    for (const editing of [false, true]) {
      const r = render(doc, 2, editing);
      assert.equal(r.info, null, JSON.stringify(doc) + " editing=" + editing + "：不是列表项");
      assert.equal(r.hidden, null, JSON.stringify(doc) + " editing=" + editing + "：MUST NOT 隐藏 marker 形文本");
      assert.equal(r.emptyMarkerReveal, false);
    }
  }
});

test("显示：语法树已认作列表项首行的形态照旧按列表渲染（文档首行 / 空行后 / 列表续项 / 引用内）", () => {
  for (const [doc, lineNumber] of [["1. ", 1], ["para\n\n1. ", 3], ["para\n\n- ", 3], ["- a\n- ", 2], ["> 1. ", 1]] as const) {
    const r = render(doc, lineNumber, false);
    assert.equal(r.info?.first, true, JSON.stringify(doc) + "：项首行");
    assert.ok(r.hidden, JSON.stringify(doc) + "：marker 隐藏、换 widget");
  }
});

test("显示：setext 候选 para\\n- 只在编辑态把字面 - 换成源码隔离节点，不呈现列表结构", () => {
  for (const doc of ["para\n- ", "> para\n> - "]) {
    const off = render(doc, 2, false);
    assert.equal(off.shield, null);
    assert.equal(off.hidden, null);
    const on = render(doc, 2, true);
    assert.ok(on.shield, JSON.stringify(doc) + "：编辑态隔离 - ");
    assert.equal(on.info, null, "不是列表项");
  }
});

test("显示：围栏 / 缩进代码块内的 marker 形态不是列表", () => {
  for (const [doc, lineNumber] of [["```\n1. \n```", 2], ["para\n\n    1. x", 3]] as const) {
    const r = render(doc, lineNumber, true);
    assert.equal(r.info?.first ?? false, false);
    assert.equal(r.hidden, null);
  }
});

// ---------------------------------------------------------------------------
// B. Enter：与同位置普通文字相同（不退出、不续号）
// ---------------------------------------------------------------------------

test("Enter：段落后的空 marker 形文本行平换行，marker 原样保留（不再退出）", () => {
  for (const [doc, expected] of [
    ["para\n1. ", "para\n1. \n"],
    ["para\n+ ", "para\n+ \n"],
    ["para\n* ", "para\n* \n"],
    ["para\n  1. ", "para\n  1. \n"],
    ["> para\n> 1. ", "> para\n> 1.\n> "],
  ] as const) {
    const result = press(enter, doc, doc.length);
    assert.equal(result.handled, true);
    assert.equal(result.doc, expected, JSON.stringify(doc));
    assert.equal(result.cursor, expected.length, "光标落在新行末");
    assert.equal(result.dispatches, 1, "一次 Enter 一个事务");
  }
});

test("Enter：带正文的非 1 起号有序行 / bullet 形行平换行，不续出下一序号", () => {
  for (const [doc, expected] of [
    ["para\n2. abc", "para\n2. abc\n"],
    ["para\n2) abc", "para\n2) abc\n"],
    ["> para\n> 2. abc", "> para\n> 2. abc\n> "],
  ] as const) {
    assert.equal(press(enter, doc, doc.length).doc, expected, JSON.stringify(doc));
  }
});

test("Enter：真实解析的列表项路径照旧（空项退出 / 续行），只读会话不改文档", () => {
  assert.equal(press(enter, "1. ", 3).doc, "", "语法树接管的空项仍走 M399 退出");
  const cont = "1. uno\n2. dos";
  assert.equal(press(enter, cont, cont.length).doc, "1. uno\n2. dos\n3. ", "真实列表续行照旧");
  // 带正文的 bullet 能打断段落（CommonMark §5.3 只限制有序列表的起号与空项），是真列表。
  assert.equal(press(enter, "para\n+ abc", 10).doc, "para\n+ abc\n+ ", "段落后带正文的 + 是真列表，续同标记");
  const doc = "para\n1. ";
  const ro = press(enter, doc, doc.length, [...MD, EditorState.readOnly.of(true)]);
  assert.equal(ro.handled, false);
  assert.equal(ro.doc, doc);
});

// ---------------------------------------------------------------------------
// C. Backspace：删光标前一个字符
// ---------------------------------------------------------------------------

test("Backspace：非结构行在内容起点 / 行尾只删光标前一个字符，引用前缀照旧由上游处理", () => {
  const cases: Array<[doc: string, pos: number, expected: string]> = [
    ["para\n1. ", 8, "para\n1."],
    ["para\n2. abc", 8, "para\n2.abc"],
    ["para\n2. abc", 11, "para\n2. ab"],
    ["> para\n> 1. ", 12, "> para\n> 1."],
    ["para\n  1. ", 10, "para\n  1."],
  ];
  for (const [doc, pos, expected] of cases) {
    const result = press(backspace, doc, pos);
    assert.equal(result.doc, expected, JSON.stringify(doc) + " @" + pos);
    assert.equal(result.dispatches, 1);
  }
});
