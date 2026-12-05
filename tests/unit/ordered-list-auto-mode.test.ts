// 裸 marker 行（「1. 」/「- 」空标记行不被语法树认作列表）的列表编辑态合同单测
//（M461，change editor-ordered-list-auto-mode-on-marker）。
//
// 为什么这条判据能在本层测：判定只读「行文本 + 真 lezer 解析树」——
// `src/preview/lists.ts` 的 `bareListMarkerLine`（纯函数，与 `listLineInfo` 同一形态），
// Enter 行为跑的是生产键位命令体本体 `src/enter-indent.ts` 的 `enterWithAutoIndent`
//（与 tests/unit/enter-indent.test.ts 同一假 view 手法）。两处都是生产那一份判定，
// 不是复刻（REVIEW.md 「同一语义两处真源」条）。
//
// 缺陷背景（Alex 2026-10-12 dogfood 原话）：「当我输入『1. 』（注意：有空格）……时，
// 没有自动进入列表编辑模式，这不符合预期。」机制：空列表项按 CommonMark 不能打断
// 段落，`para\n1. ` 的行被解析为段落 lazy continuation——渲染层不认列表、Enter 续行
// 不生效。本文件的合同：该行在光标驻留时按列表项渲染（渲染层判定），Enter 分派
// 「空项退出 / 有内容续行」两态（命令层判定）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, EditorSelection } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { bareListMarkerLine } from "../../src/preview/lists.ts";
import { backspaceBareMarkerLine, enterWithAutoIndent } from "../../src/enter-indent.ts";
import type { EditorMode } from "../../src/bindings/EditorMode.ts";
import { completeTree } from "./syntax-tree.ts";

/** 与生产同一份解析配置（src/editor.ts 的 md 模式）。 */
const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];

/** 对 doc 的第 lineNumber 行跑生产判定；返回可断言的扁平形态（null = 非裸 marker 行）。
 *  先过 `completeTree`：`bareListMarkerLine` 吃的是 `syntaxTree` 快照（见 `syntax-tree.ts`）。 */
function detect(doc: string, lineNumber: number) {
  const state = completeTree(EditorState.create({ doc, extensions: MD }));
  const line = state.doc.line(lineNumber);
  const hit = bareListMarkerLine(syntaxTree(state), state.doc, line);
  if (hit === null) return null;
  return {
    marker: hit.marker,
    ordered: hit.ordered,
    number: hit.number,
    delimiter: hit.delimiter,
    quote: hit.quote,
    indent: hit.indent,
    content: state.doc.sliceString(hit.contentFrom, line.to),
    // marker 的列（行内偏移），渲染层按它算悬挂缩进。
    markerColumn: hit.markerFrom - line.from,
  };
}

/**
 * 生产 Enter 命令体的假 view 驱动（与 tests/unit/enter-indent.test.ts 的 pressEnterAt
 * 同源）：真 EditorState + 真 parser，光标落在 pos；返回命令跑完后的全文与光标。
 * 状态先过 `completeTree`——`enterBareMarkerLine` 读 `syntaxTree` 快照（见 `syntax-tree.ts`）。
 */
function pressEnterAt(doc: string, pos: number, mode: EditorMode = "md") {
  const state = completeTree(EditorState.create({ doc, extensions: MD, selection: EditorSelection.cursor(pos) }));
  let next = state;
  let dispatches = 0;
  const view = {
    state,
    dispatch: (tr: { state: EditorState }) => {
      dispatches += 1;
      next = tr.state;
    },
  } as unknown as EditorView;
  const handled = enterWithAutoIndent(view, mode, true);
  return { handled, doc: next.doc.toString(), cursor: next.selection.main.head, dispatches };
}

function pressEnterAtEnd(doc: string) {
  return pressEnterAt(doc, doc.length);
}

function pressBackspaceAt(doc: string, pos: number, options: { anchor?: number; readOnly?: boolean } = {}) {
  const state = completeTree(EditorState.create({
    doc,
    extensions: [...MD, EditorState.readOnly.of(options.readOnly === true)],
    selection: EditorSelection.single(options.anchor ?? pos, pos),
  }));
  let next = state;
  let dispatches = 0;
  const view = {
    state,
    dispatch: (tr: { state: EditorState }) => {
      dispatches += 1;
      next = tr.state;
    },
  } as unknown as EditorView;
  const handled = backspaceBareMarkerLine(view);
  return { handled, doc: next.doc.toString(), cursor: next.selection.main.head, dispatches };
}

// ---------------------------------------------------------------------------
// A. 判定：bareListMarkerLine 的命中与排除分布
// ---------------------------------------------------------------------------

test("判定：段落紧邻的空标记行命中（Alex 现场形态 para\\n1. ）", () => {
  const hit = detect("para\n1. ", 2);
  assert.ok(hit, "para 下一行的「1. 」应判为裸 marker 行");
  assert.equal(hit.marker, "1.");
  assert.equal(hit.ordered, true);
  assert.equal(hit.number, 1);
  assert.equal(hit.delimiter, ".");
  assert.equal(hit.quote, "");
  assert.equal(hit.indent, "");
  assert.equal(hit.content, "");
});

test("判定：有内容但语法树不接管的有序行命中（非 1 起号不能打断段落）", () => {
  const hit = detect("para\n2. abc", 2);
  assert.ok(hit);
  assert.equal(hit.marker, "2.");
  assert.equal(hit.number, 2);
  assert.equal(hit.content, "abc");
});

test("判定：`1)` 分隔符、行首缩进、引用前缀三形态", () => {
  const paren = detect("para\n1) ", 2);
  assert.ok(paren);
  assert.equal(paren.delimiter, ")");
  const indented = detect("para\n  1. ", 2);
  assert.ok(indented);
  assert.equal(indented.quote, "");
  assert.equal(indented.indent, "  ");
  assert.equal(indented.markerColumn, 2);
  const quoted = detect("> para\n> 1. ", 2);
  assert.ok(quoted, "引用内 lazy 形态应命中");
  assert.equal(quoted.quote, "> ");
  assert.equal(quoted.indent, "");
});

test("判定：语法树已认作列表项首行的形态 MUST NOT 命中（真源唯一，不许两层抢）", () => {
  // 空行之后 / 文档首行——lezer 把「1. 」解析成 OrderedList 的空项，既有渲染与
  // M399 退出行为已覆盖；裸 marker 判定 MUST NOT 把这些行也判进来（同语义两处真源
  // 会分叉，REVIEW.md 「同一语义两处真源」条）。
  assert.equal(detect("1. ", 1), null, "文档首行的「1. 」已被语法树接管");
  assert.equal(detect("para\n\n1. ", 3), null, "空行后的「1. 」已被语法树接管");
  assert.equal(detect("para\n\n- ", 3), null, "空行后的「- 」已被语法树接管");
  assert.equal(detect("- a\n- ", 2), null, "列表自身的空续项已被语法树接管");
  assert.equal(detect("> 1. ", 1), null, "引用内的「1. 」已被语法树接管");
});

test("判定：`- ` 紧接段落是 setext 标题下线，MUST NOT 命中（与 Obsidian 同口径）", () => {
  assert.equal(detect("para\n- ", 2), null, "「- 」作为 setext 下线被排除");
  assert.equal(detect("> para\n> - ", 2), null, "引用内的同形态同样被排除");
});

test("判定：`+ ` / `* ` 紧接段落命中（非 setext 字符，落到 lazy 段落）", () => {
  const plus = detect("para\n+ ", 2);
  assert.ok(plus);
  assert.equal(plus.ordered, false);
  assert.equal(plus.marker, "+");
  assert.ok(detect("para\n* ", 2), "「* 」同理");
});

test("判定：围栏代码块 / 缩进代码块内的 marker 形态 MUST NOT 命中", () => {
  assert.equal(detect("```\n1. \n```", 2), null, "围栏内是代码文本");
  assert.equal(detect("para\n\n    1. x", 3), null, "4 空格缩进代码块内");
});

test("判定：非 marker 行与病态形态 MUST NOT 命中", () => {
  assert.equal(detect("para\n12", 2), null, "无标记符");
  assert.equal(detect("para\n1.", 2), null, "行尾无分隔空白的 `1.` 不再是候选（change require-list-marker-separator-dec05）");
  assert.equal(detect("para\n1)", 2), null, "行尾无分隔空白的 `1)` 不再是候选");
  assert.equal(detect("para\n1.x", 2), null, "marker 后无空白");
  assert.equal(detect("para\n1234567890. ", 2), null, "超过 9 位不是合法有序标记");
  assert.equal(detect("para", 1), null);
});

// ---------------------------------------------------------------------------
// B. Enter 分派：空项退出（Obsidian 惯例）
// ---------------------------------------------------------------------------

test("Enter：裸空标记行退出——删标记留空行、光标在行首、不新增行", () => {
  const result = pressEnterAtEnd("para\n1. ");
  assert.equal(result.handled, true);
  assert.equal(result.doc, "para\n", "「1. 」被删去、行保留为空行");
  assert.equal(result.cursor, 5, "光标落在空行行首");
});

test("Enter：裸空标记行的无序同族（+ / *）与引用前缀形态同口径退出", () => {
  const plus = pressEnterAtEnd("para\n+ ");
  assert.equal(plus.doc, "para\n");
  const star = pressEnterAtEnd("para\n* ");
  assert.equal(star.doc, "para\n");
  const quoted = pressEnterAtEnd("> para\n> 1. ");
  assert.equal(quoted.doc, "> para\n> ", "引用前缀保留、只删 marker");
  assert.equal(quoted.cursor, 9, "光标落在引用前缀之后");
});

test("Enter：裸空标记行退出是一次撤销步（单事务）", () => {
  const result = pressEnterAtEnd("para\n1. ");
  assert.equal(result.dispatches, 1, "退出 MUST NOT 产生第二步撤销");
});

// ---------------------------------------------------------------------------
// C. Enter 分派：有内容续行（自动续下一序号 / 同标记）
// ---------------------------------------------------------------------------

test("Enter：非 1 起号的 lazy 有序行续行（序号 +1、分隔符沿用、引用/缩进前缀复用）", () => {
  const result = pressEnterAtEnd("para\n2. abc");
  assert.equal(result.handled, true);
  assert.equal(result.doc, "para\n2. abc\n3. ", "续下一序号");
  assert.equal(result.cursor, result.doc.length, "光标落在新 marker 之后");

  const paren = pressEnterAtEnd("para\n2) abc");
  assert.equal(paren.doc, "para\n2) abc\n3) ", "分隔符沿用 )");

  const quoted = pressEnterAtEnd("> para\n> 2. abc");
  assert.equal(quoted.doc, "> para\n> 2. abc\n> 3. ", "引用前缀复用");
});

test("Enter：有内容的裸 bullet 行续同标记（lazy 形态）", () => {
  const result = pressEnterAtEnd("para\n+ abc");
  assert.equal(result.handled, true);
  assert.equal(result.doc, "para\n+ abc\n+ ");
});

test("Enter：续行是一次撤销步（单事务）", () => {
  const result = pressEnterAtEnd("para\n2. abc");
  assert.equal(result.dispatches, 1);
});

// ---------------------------------------------------------------------------
// D. 回归钉：真实列表路径与只读会话逐字节不变
// ---------------------------------------------------------------------------

test("Enter：真实解析的列表项路径行为不被本 change 改动（空项退出 / 续行照旧）", () => {
  const exit = pressEnterAt("1. ", 3);
  assert.equal(exit.doc, "", "语法树接管的空项仍走 M399 退出");
  const cont = pressEnterAtEnd("1. uno\n2. dos");
  assert.equal(cont.doc, "1. uno\n2. dos\n3. ", "真实列表续行照旧");
});

test("Enter：只读会话里裸 marker 行 MUST NOT 产生文档变更", () => {
  const doc = "para\n1. ";
  const state = completeTree(EditorState.create({
    doc,
    extensions: [...MD, EditorState.readOnly.of(true)],
    selection: EditorSelection.cursor(doc.length),
  }));
  let next = state;
  const view = {
    state,
    dispatch: (tr: { state: EditorState }) => {
      next = tr.state;
    },
  } as unknown as EditorView;
  const handled = enterWithAutoIndent(view, "md", true);
  assert.equal(handled, false);
  assert.equal(next.doc.toString(), doc);
});

// ---------------------------------------------------------------------------
// E. Backspace：裸 marker 内容起点第一次按键即删除
// ---------------------------------------------------------------------------

test("Backspace：裸空标记第一次按键即删除，保留空行且只有一次事务", () => {
  const doc = "para\n1. ";
  const result = pressBackspaceAt(doc, doc.length);
  assert.equal(result.handled, true);
  assert.equal(result.doc, "para\n");
  assert.equal(result.cursor, 5);
  assert.equal(result.dispatches, 1);
});

test("Backspace：带内容裸行的内容起点只删标记，引用 / 缩进前缀保留", () => {
  const content = "para\n2. abc";
  const withContent = pressBackspaceAt(content, content.indexOf("abc"));
  assert.equal(withContent.handled, true);
  assert.equal(withContent.doc, "para\nabc");
  assert.equal(withContent.cursor, 5);

  const quoted = "> para\n> 1. ";
  const withQuote = pressBackspaceAt(quoted, quoted.length);
  assert.equal(withQuote.doc, "> para\n> ");
  assert.equal(withQuote.cursor, 9);

  const indented = "para\n  1. ";
  const withIndent = pressBackspaceAt(indented, indented.length);
  assert.equal(withIndent.doc, "para\n  ");
  assert.equal(withIndent.cursor, 7);
});

test("Backspace：真列表 / 正文末尾 / 非空选区 / 只读会话不接管", () => {
  const realList = pressBackspaceAt("1. ", 3);
  assert.equal(realList.handled, false);
  assert.equal(realList.doc, "1. ");

  const content = "para\n2. abc";
  const inContent = pressBackspaceAt(content, content.length);
  assert.equal(inContent.handled, false);
  assert.equal(inContent.doc, content);

  const selected = pressBackspaceAt(content, content.length, { anchor: content.indexOf("abc") });
  assert.equal(selected.handled, false);
  assert.equal(selected.doc, content);

  const bare = "para\n1. ";
  const readOnly = pressBackspaceAt(bare, bare.length, { readOnly: true });
  assert.equal(readOnly.handled, false);
  assert.equal(readOnly.doc, bare);
  assert.equal(readOnly.dispatches, 0);
});
