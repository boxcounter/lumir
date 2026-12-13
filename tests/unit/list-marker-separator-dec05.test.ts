// 有序空 marker 的分隔空白门控（change require-list-marker-separator-dec05；合同
// docs/specs/lists.md 的 B1 修订）。本层分三段：
//
//   1. **独立模型**：只读原始文本 + 真 lezer 语法树，不使用 `src/preview/lists.ts` 的任何
//      判定算出期望值（marker 文本扫描、列表归属、呈现形态都在这里独立实现）；
//   2. **逐键矩阵**：`1.` / `1)` / `2.` / `9)` × 普通字符 / CJK / 空格 / tab / 多空格 ×
//      文档首部 / 空行后 / 段落后 / 已有列表 / 引用 / 嵌套；每键入一个字符都断言精确文档、
//      选区、原文 / widget 判定（`bare` / `info` / `emptyMarkerReveal`）、隐藏区间与 L6
//      归属，最后再断 caret 往返后的稳定终态；
//   3. **编辑路径**：粘贴（单事务）、直接装载、undo / redo、IME 起点判定。真键盘、指针与
//      原生 IME 归 Chromium 场景（tests/visual/scenes/list-semantics-dec05.spec.ts）与真机
//      验收；本层只钉住与 DOM 无关的判定同源。
//
// 反向必红见 .local/missions/require-list-marker-separator-dec05/：把无空格 candidacy 装回去
// （`bareListMarkerLine` 不看 `spaced`）或去掉真空项 reveal 后，相应断言 MUST 变红。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { Extension, Line, Text as TextType, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { history, redo, undo } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { syntaxTree } from "@codemirror/language";
import {
  listContentStartAt,
  listHiddenRangeAt,
  listLineRender,
} from "../../src/preview/lists.ts";
import { backspaceBareMarkerLine } from "../../src/enter-indent.ts";
import { completeTree } from "./syntax-tree.ts";

const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];
const PARSER = markdown({ base: markdownLanguage, extensions: [GFM] }).language.parser;

// ---------------------------------------------------------------------------
// 独立模型（MUST NOT 调用 src/preview/lists.ts）
// ---------------------------------------------------------------------------

type Tree = ReturnType<typeof PARSER.parse>;
type TreeNode = ReturnType<Tree["resolveInner"]>;

interface ModelMarker {
  readonly marker: string;
  readonly ordered: boolean;
  readonly markerFrom: number;
  readonly markerTo: number;
  readonly contentFrom: number;
  readonly spaced: boolean;
}

/** 行首 marker 的独立文本扫描：引用前缀 + 行首缩进 + 合法列表标记 +（分隔空白 | 行尾）。 */
const MODEL_LINE_RE = /^((?: {0,3}>[ \t]?)*)([ \t]*)((?:(\d{1,9})([.)]))|([-+*]))([ \t]*)(.*)$/;

function modelMarker(line: Line): ModelMarker | null {
  const m = MODEL_LINE_RE.exec(line.text);
  if (m === null) return null;
  const ordered = m[4] !== undefined;
  const spaced = m[7].length > 0;
  // 有序标记后既无分隔空白又有正文（`1.x`）不是列表标记；无序标记必须有分隔空白
  // （`-` 单独一行不是列表项）。
  if (!spaced && (m[8] !== "" || !ordered)) return null;
  const markerFrom = line.from + m[1].length + m[2].length;
  const markerTo = markerFrom + m[3].length;
  return {
    marker: m[3],
    ordered,
    markerFrom,
    markerTo,
    contentFrom: markerTo + m[7].length,
    spaced,
  };
}

/** 行内容列（引用前缀之后的首个非空白）。与生产 `listLineInfo` 同口径的独立扫描。 */
function modelOffset(line: Line): number {
  let offset = line.text.search(/\S/);
  if (offset >= 0 && line.text[offset] === ">") {
    let content = offset;
    while (line.text[content] === ">") {
      content += 1;
      while (content < line.text.length && (line.text[content] === " " || line.text[content] === "\t")) content += 1;
    }
    if (content < line.text.length) offset = content;
  }
  return offset;
}

/** 该行在语法树里的列表归属：项首行 / 项内续行（L2）/ 非列表。独立向上遍历。 */
function modelListShape(tree: Tree, doc: TextType, line: Line): { first: boolean; continuation: boolean; quoted: boolean } {
  const offset = modelOffset(line);
  if (offset < 0) return { first: false, continuation: false, quoted: false };
  let node: TreeNode | null = tree.resolveInner(line.from + offset, 1);
  let body = false;
  while (node && node.name !== "ListItem") {
    if (["FencedCode", "CodeBlock", "HTMLBlock", "Table", "Blockquote"].includes(node.name)) break;
    if (node.name === "Paragraph" || node.name === "Task") body = true;
    node = node.parent;
  }
  if (!node || node.name !== "ListItem" || !node.parent) return { first: false, continuation: false, quoted: false };
  if (node.parent.name !== "BulletList" && node.parent.name !== "OrderedList") {
    return { first: false, continuation: false, quoted: false };
  }
  const mark = node.getChild("ListMark");
  const first = mark !== null && doc.lineAt(mark.from).from === line.from;
  // 引用 / callout 容器（行首有 `>` 或所属项在 Blockquote 里）：lists.md 已知边界「容器内的列表续行」。
  let quoted = line.text.slice(0, offset).includes(">");
  for (let up: TreeNode | null = node.parent; up && !quoted; up = up.parent) quoted = up.name === "Blockquote";
  return { first, continuation: !first && body && offset > 0, quoted };
}

/** 非列表上下文（代码块 / 表格 / 标题等）不参与候选。 */
function modelExcluded(tree: Tree, marker: ModelMarker): boolean {
  for (let node: TreeNode | null = tree.resolveInner(marker.markerFrom, 1); node; node = node.parent) {
    const name = node.name;
    if (
      name === "FencedCode" || name === "CodeBlock" || name === "HTMLBlock" || name === "Table" ||
      name.startsWith("SetextHeading") || name.startsWith("ATXHeading") || name === "HeaderMark"
    ) {
      return true;
    }
    if (name === "Document") break;
  }
  return false;
}

/** 模型算出的活动行呈现：text（不是 marker 行）/ raw（marker 原文）/ true-raw（真列表
 *  无空格真空项的原文例外）/ candidate（裸候选）/ list（真列表 marker 渲染）。 */
type ModelPresentation =
  | { readonly kind: "text" }
  | { readonly kind: "continuation"; readonly hidden: { from: number; to: number } | null; readonly indent: { from: number; to: number } | null }
  | { readonly kind: "raw"; readonly markerFrom: number; readonly markerTo: number }
  | { readonly kind: "true-raw" }
  | { readonly kind: "candidate"; readonly hidden: { from: number; to: number } }
  | { readonly kind: "list"; readonly hidden: { from: number; to: number } };

function modelPresentation(tree: Tree, doc: TextType, line: Line, active: boolean): ModelPresentation {
  const marker = modelMarker(line);
  const shape = modelListShape(tree, doc, line);
  if (marker === null) return { kind: "text" };
  if (shape.first) {
    // 光标离开后恢复真列表渲染；活动无空格真空项是唯一例外。
    if (active && !marker.spaced) return { kind: "true-raw" };
    return { kind: "list", hidden: { from: line.from, to: marker.contentFrom } };
  }
  // 项内续行：顶层的行首空白保持可见（lists.md L1，change show-list-leading-whitespace-dec12），
  // 引用 / callout 里的仍隐藏容器前缀与缩进；marker 形文本是续行正文，不构成候选。
  if (shape.continuation) {
    const span = { from: line.from, to: line.from + modelOffset(line) };
    return shape.quoted ? { kind: "continuation", hidden: span, indent: null } : { kind: "continuation", hidden: null, indent: span };
  }
  if (active && marker.spaced && !modelExcluded(tree, marker)) {
    return { kind: "candidate", hidden: { from: line.from, to: marker.contentFrom } };
  }
  return { kind: "raw", markerFrom: marker.markerFrom, markerTo: marker.markerTo };
}

// ---------------------------------------------------------------------------
// 断言装置：模型 vs 生产（生产只当被测对象）
// ---------------------------------------------------------------------------

function stateAt(doc: string, caret: number, extensions: Extension[] = MD): EditorState {
  return completeTree(EditorState.create({ doc, extensions, selection: EditorSelection.cursor(caret) }));
}

/** `lineNumber` 是目标行号；`active` 显式给渲染门控（等价于判据选区是否与该行相接）。 */
function assertPresentation(doc: string, lineNumber: number, active: boolean): void {
  const state = completeTree(EditorState.create({ doc, extensions: MD }));
  const tree = syntaxTree(state);
  const line = state.doc.line(lineNumber);
  const expected = modelPresentation(PARSER.parse(doc), state.doc, line, active);
  const actual = listLineRender(tree, state.doc, line, active);
  const label = `doc=${JSON.stringify(doc)} line=${lineNumber} active=${active}`;

  if (expected.kind === "text") {
    // 不是 marker 行：不得有候选 / reveal；结构缩进隐藏（嵌套续行）仍归既有 L2。
    assert.equal(actual.bare, null, `${label}：普通文本不得成为候选`);
    assert.equal(actual.emptyMarkerReveal, false, `${label}：普通文本不是真空项 reveal`);
  } else if (expected.kind === "continuation") {
    // 项内续行：顶层行首空白可见（L1，`indent`），引用内仍只隐藏容器前缀与缩进；没有 marker / 候选 / reveal。
    assert.equal(actual.bare, null, `${label}：续行不得成为候选`);
    assert.equal(actual.emptyMarkerReveal, false, `${label}：续行不是真空项 reveal`);
    assert.deepEqual(actual.hidden, expected.hidden, `${label}：续行的隐藏区间（顶层为 null）`);
    assert.deepEqual(actual.indent, expected.indent, `${label}：续行的可见行首空白区间`);
  } else if (expected.kind === "raw") {
    // marker 原文可见：隐藏区间至多覆盖行首缩进 / 引用前缀，MUST NOT 覆盖 marker 本身。
    assert.ok(
      actual.hidden === null || actual.hidden.to <= expected.markerFrom,
      `${label}：marker 原文不得被隐藏（hidden=${JSON.stringify(actual.hidden)} markerFrom=${expected.markerFrom}）`,
    );
    assert.equal(actual.bare, null, `${label}：marker 原文不得成为候选`);
    assert.equal(actual.emptyMarkerReveal, false, `${label}：marker 原文不是真空项 reveal`);
  } else if (expected.kind === "true-raw") {
    assert.ok(actual.info?.item, `${label}：真空项仍保留真列表归属`);
    assert.equal(actual.emptyMarkerReveal, true, `${label}：活动无空格真空项应走原文 reveal`);
    assert.equal(actual.hidden, null, `${label}：真空项 reveal 不得隐藏源码`);
    assert.equal(actual.bare, null, `${label}：真空项 reveal 不得成为候选`);
  } else if (expected.kind === "candidate") {
    assert.equal(actual.emptyMarkerReveal, false, `${label}：候选不是真空项 reveal`);
    assert.ok(actual.bare, `${label}：带分隔空白应成为候选`);
    assert.deepEqual(actual.hidden, expected.hidden, `${label}：候选隐藏区间`);
  } else {
    assert.ok(actual.info?.item, `${label}：真列表应保留解析归属`);
    assert.equal(actual.bare, null, `${label}：真列表不得走候选`);
    assert.equal(actual.emptyMarkerReveal, false, `${label}：真列表 marker 渲染不是 reveal`);
    assert.deepEqual(actual.hidden, expected.hidden, `${label}：真列表隐藏区间`);
  }
}

/** 活动光标下的完整读数：呈现 + L6 + 水平原子步。 */
function assertLineContract(doc: string): void {
  const state = stateAt(doc, doc.length);
  const tree = syntaxTree(state);
  const line = state.doc.lineAt(doc.length);
  const expected = modelPresentation(PARSER.parse(doc), state.doc, line, true);
  const render = listLineRender(tree, state.doc, line, true);

  if (expected.kind === "candidate" || expected.kind === "list") {
    assert.equal(listContentStartAt(state, expected.hidden.to), true, `${JSON.stringify(doc)}：L6 应接管内容起点`);
    const hidden = render.hidden!;
    for (let pos = hidden.from + 1; pos < hidden.to; pos += 1) {
      assert.equal(listHiddenRangeAt(state, pos, true), hidden.to, `${JSON.stringify(doc)} pos=${pos}：前进钳制`);
      assert.equal(listHiddenRangeAt(state, pos, false), hidden.from, `${JSON.stringify(doc)} pos=${pos}：后退钳制`);
    }
  } else if (expected.kind === "raw" || expected.kind === "true-raw") {
    assert.equal(listContentStartAt(state, doc.length), false, `${JSON.stringify(doc)}：无空格形态不属于列表内容起点`);
    // marker 内部不得是隐藏区间：活动无空格形态没有 marker 原子步（行首缩进隐藏是 L2 的
    // 结构缩进，不属于 marker 反馈）。
    const markerFrom = expected.kind === "raw" ? expected.markerFrom : line.text.indexOf("1.") + line.from;
    for (let pos = markerFrom; pos < line.to; pos += 1) {
      if (doc[pos] === " " || doc[pos] === "	") continue;
      assert.equal(listHiddenRangeAt(state, pos, true), null, `${JSON.stringify(doc)} pos=${pos}：marker 内不得有原子步`);
    }
  } else {
    // 不再是 marker 行（`1.s` 等）：L6 不接管；嵌套续行的行首缩进隐藏归既有 L2，
    // 这里不断言水平原子步（那是结构缩进，不是 marker 反馈）。
    assert.equal(listContentStartAt(state, doc.length), false, `${JSON.stringify(doc)}：普通文本不属于列表内容起点`);
  }
}

// ---------------------------------------------------------------------------
// 矩阵：marker × 键序列 × 上下文
// ---------------------------------------------------------------------------

const CONTEXTS = [
  { name: "文档首部", prefix: "" },
  { name: "空行后", prefix: "aaaa\n\n" },
  { name: "段落后", prefix: "aaaa\n" },
  { name: "已有列表", prefix: "1. a\n" },
  { name: "引用·段落后", prefix: "> aaaa\n> " },
  { name: "引用·空行后", prefix: "> aaaa\n>\n> " },
  { name: "嵌套·父项空行后", prefix: "- a\n\n  " },
  { name: "嵌套·段落后", prefix: "- a\n  aaaa\n  " },
] as const;

const MARKERS = ["1.", "1)", "2.", "9)"] as const;

const KEYS = [
  { name: "普通字符", chars: ["s"] },
  { name: "CJK", chars: ["候"] },
  { name: "空格", chars: [" "] },
  { name: "tab", chars: ["\t"] },
  { name: "多空格", chars: [" ", " "] },
] as const;

test("矩阵：4 种编号 × 5 种键序列 × 8 种上下文，逐键文档 / 选区 / 呈现 / 隐藏区间 / L6", () => {
  const seen = new Set<string>();
  for (const context of CONTEXTS) {
    for (const marker of MARKERS) {
      for (const keys of KEYS) {
        const start = context.prefix + marker;
        let state = stateAt(start, start.length);
        const label = `${context.name} ${JSON.stringify(marker)} + ${keys.name}`;
        assert.equal(state.doc.toString(), start, `${label}：起始文档`);
        seen.add(modelPresentation(PARSER.parse(start), state.doc, state.doc.line(state.doc.lines), true).kind);
        assertPresentation(start, state.doc.lines, true);
        // 起始态（只输入 marker、无后续字符）的离开态也必须符合模型：真列表恢复渲染。
        assertPresentation(start, state.doc.lines, false);

        for (const [index, char] of keys.chars.entries()) {
          const head = state.selection.main.head;
          state = completeTree(state.update({
            changes: { from: head, insert: char },
            selection: EditorSelection.cursor(head + char.length),
          }).state);
          const doc = context.prefix + marker + keys.chars.slice(0, index + 1).join("");
          const stepState = completeTree(EditorState.create({ doc, extensions: MD }));
          const stepLine = stepState.doc.line(stepState.doc.lines);
          seen.add(modelPresentation(PARSER.parse(doc), stepState.doc, stepLine, true).kind);
          assert.equal(state.doc.toString(), doc, `${label}：逐键文档`);
          assert.equal(state.selection.main.head, doc.length, `${label}：逐键选区`);
          assertPresentation(doc, state.doc.lines, true);
          assertLineContract(doc);
          // 光标离开再回到同一位置：稳定呈现只由文档与选区决定（显式传 active=false 判离开态）。
          assertPresentation(doc, state.doc.lines, false);
          assert.equal(state.doc.toString(), doc, `${label}：门控不改文档`);
        }
      }
    }
  }
  // 矩阵必须真的覆盖到每个形态；任何一类为 0 都说明生成器退化成只测一种情况。
  for (const kind of ["text", "raw", "true-raw", "candidate", "list", "continuation"]) {
    assert.ok(seen.has(kind), `矩阵未覆盖形态 ${kind}（seen=${JSON.stringify([...seen])}）`);
  }
});

// ---------------------------------------------------------------------------
// 编辑路径：粘贴 / 直接装载 / undo-redo / IME 起点
// ---------------------------------------------------------------------------

function pressUndo(state: EditorState): EditorState {
  let next = state;
  undo({ state, dispatch: (tr: Transaction) => { next = tr.state; } });
  return next;
}

function pressRedo(state: EditorState): EditorState {
  let next = state;
  redo({ state, dispatch: (tr: Transaction) => { next = tr.state; } });
  return next;
}

test("粘贴与逐键到达同一文档时呈现相同；直接装载稳定终态不依赖到达路径", () => {
  const base = "aaaa\n1.";
  // 逐键：先普通字符（`1.s` 原文），再空格才成为候选。
  let typed = stateAt(base, base.length);
  for (const char of ["s", " "]) {
    const head = typed.selection.main.head;
    typed = completeTree(typed.update({
      changes: { from: head, insert: char },
      selection: EditorSelection.cursor(head + char.length),
    }).state);
  }
  assert.equal(typed.doc.toString(), "aaaa\n1.s ");

  // 粘贴：一次事务插入同一串（不是逐键）。
  const pasted = completeTree(EditorState.create({
    doc: base,
    extensions: [...MD, history()],
    selection: EditorSelection.cursor(base.length),
  }).update({
    changes: { from: base.length, insert: "s " },
    selection: EditorSelection.cursor(base.length + 2),
    userEvent: "input.paste",
  }).state);
  assert.equal(pasted.doc.toString(), typed.doc.toString(), "粘贴与逐键文档相同");
  assertPresentation(pasted.doc.toString(), pasted.doc.lines, true);
  assertPresentation(typed.doc.toString(), typed.doc.lines, true);

  // 直接装载：同一文档 / 选区 → 同一呈现（数据驱动，不看历史）。
  const loaded = stateAt(typed.doc.toString(), typed.doc.length);
  assertPresentation(loaded.doc.toString(), loaded.doc.lines, true);
  assert.equal(listContentStartAt(loaded, loaded.doc.length), false, "`1.s ` 的尾随空格不追溯构成候选");
});

test("undo / redo：一次粘贴一步撤销，`1.` 的原文态在撤销后逐字恢复", () => {
  const base = "aaaa\n1.";
  const initial = completeTree(EditorState.create({
    doc: base,
    extensions: [...MD, history()],
    selection: EditorSelection.cursor(base.length),
  }));
  const pasted = completeTree(initial.update({
    changes: { from: base.length, insert: "s" },
    selection: EditorSelection.cursor(base.length + 1),
    userEvent: "input.paste",
  }).state);
  assert.equal(pasted.doc.toString(), "aaaa\n1.s");
  assertPresentation(pasted.doc.toString(), pasted.doc.lines, true);

  const undone = pressUndo(pasted);
  assert.equal(undone.doc.toString(), base, "一次 undo 回到粘贴前");
  assertPresentation(undone.doc.toString(), undone.doc.lines, true);
  const redone = pressRedo(undone);
  assert.equal(redone.doc.toString(), "aaaa\n1.s", "一次 redo 回到粘贴后");
  assertPresentation(redone.doc.toString(), redone.doc.lines, true);
});

test("IME 起点：活动无空格真空项 / 段落后无空格行都不属于列表内容起点", () => {
  const cases = [
    "1.",
    "1)",
    "9)",
    "aaaa\n\n2.",
    "aaaa\n1.",
    "aaaa\n1)",
    "> aaaa\n> 1.",
    "- a\n\n  1.",
    "- a\n  aaaa\n  9)",
  ];
  for (const doc of cases) {
    const state = stateAt(doc, doc.length);
    assert.equal(listContentStartAt(state, doc.length), false, `${JSON.stringify(doc)}：活动无空格形态不得归 L6`);
    const render = listLineRender(syntaxTree(state), state.doc, state.doc.lineAt(doc.length), true);
    assert.equal(render.emptyMarkerReveal || render.bare === null, true, `${JSON.stringify(doc)}：无 marker 反馈`);
  }
  // 对照：首个分隔空白后 L6 恢复。
  for (const doc of ["1. ", "aaaa\n1. ", "> aaaa\n> 1. ", "- a\n\n  1. "]) {
    const state = stateAt(doc, doc.length);
    assert.equal(listContentStartAt(state, doc.length), true, `${JSON.stringify(doc)}：分隔空白后应归 L6`);
  }
});

test("Backspace 命令分流：无空格形态不接管（普通删除），带分隔空白候选仍接管", () => {
  for (const doc of ["aaaa\n1.", "aaaa\n1)", "> aaaa\n> 1.", "1."]) {
    let next = stateAt(doc, doc.length);
    const handled = backspaceBareMarkerLine({
      state: next,
      dispatch: (tr: Transaction) => { next = tr.state; },
    } as unknown as EditorView);
    assert.equal(handled, false, `${JSON.stringify(doc)}：无空格形态不得触发整 marker Backspace`);
    assert.equal(next.doc.toString(), doc);
  }
  let next = stateAt("aaaa\n1. ", 8);
  const handled = backspaceBareMarkerLine({
    state: next,
    dispatch: (tr: Transaction) => { next = tr.state; },
  } as unknown as EditorView);
  assert.equal(handled, true, "带分隔空白候选仍按 B3 接管");
  assert.equal(next.doc.toString(), "aaaa\n");
});
