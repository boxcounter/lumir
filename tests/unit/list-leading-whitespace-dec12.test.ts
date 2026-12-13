// 项内段落行的行首空白可见与列映射（change show-list-leading-whitespace-dec12；合同 docs/specs/lists.md
// L1 / L5 / L6）的判定层单测。
//
// 本层钉住「判定」一半：哪些行保留可见行首空白（`listLineRender.indent`）、哪些行仍走隐藏路径
// （引用 / callout 内）、所属项的正文起点列 k（`itemBodyColumn`，对拍只读文本的独立模型）、列映射
// X(j)（`itemColumnX`）的回归与连续性、这些行没有原子步也不是列表内容起点，以及上游 Enter /
// Backspace 写出的缩进恰为 k。几何（像素）一半归 tests/visual/scenes/list-leading-whitespace-dec12.spec.ts。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState, Text } from "@codemirror/state";
import type { Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage, deleteMarkupBackward } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { GFM } from "@lezer/markdown";
import type { MarkdownParser } from "@lezer/markdown";
import { itemBodyColumn, itemColumnX, listContentStartAt, listHiddenRangeAt, listLineRender, sourceColumns } from "../../src/preview/lists.ts";
import { enterWithAutoIndent } from "../../src/enter-indent.ts";
import { completeTree } from "./syntax-tree.ts";

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];
const parser = (markdownLanguage.parser as MarkdownParser).configure(GFM);

function stateAt(doc: string, pos = 0): EditorState {
  return completeTree(EditorState.create({ doc, selection: EditorSelection.cursor(pos), extensions: MD }));
}

/** 独立模型：marker 行正文起点列 k。只读 marker 行文本（行首缩进 + marker + 可选任务框 + 其后空白），
 *  tab 按 4 列制表位；marker 行无正文时 = marker（含任务框）终点列 + 1。不调用生产判定。 */
function modelK(markerLine: string): number {
  // 任务框其后必须紧跟空白才是 GFM 任务标记（lezer 实测：行尾的 `- [ ]` 是段落文本，`- [ ] ` 是任务）。
  const m = /^([ \t]*)(\d{1,9}[.)]|[-+*])((?:[ \t]+\[[ xX]\](?=[ \t]))?)([ \t]*)(.*)$/.exec(markerLine);
  assert.ok(m, `模型认不出 marker 行：${JSON.stringify(markerLine)}`);
  const head = m[1] + m[2] + m[3];
  if (m[5] === "") return sourceColumns(head) + 1;
  return sourceColumns(head + m[4]);
}

/** 生成器的列表头：每种 marker × 深度 1–4。子项缩进 = 父项的 CommonMark 内容列（marker 终点 + 1；
 *  任务框属于项内容，不计入——按 k 缩进 6 列会让任务项的子项变成缩进代码块）。返回 doc 行与最深一项的 marker 行。 */
const MARKERS = ["-", "*", "+", "1.", "2)", "10.", "100.", "- [ ]", "- [x]", "1. [ ]"];
function nested(marker: string, depth: number): { lines: string[]; markerLine: string } {
  const lines: string[] = [];
  let indent = "";
  for (let d = 1; d <= depth; d++) {
    const line = `${indent}${marker} item${d}`;
    lines.push(line);
    indent = " ".repeat(sourceColumns(indent + marker.replace(/ \[[ xX]\]$/, "")) + 1);
  }
  return { lines, markerLine: lines[lines.length - 1] };
}

const LEADS = (k: number): string[] => [" ", " ".repeat(Math.max(1, k - 1)), " ".repeat(k), " ".repeat(k + 1), " ".repeat(k + 3), "\t", " \t", "\t "];

test("L1：顶层项内段落行（紧邻 / 第二段 × 列表类型 × 深度 1–4 × 行首形态）保留可见行首空白，不隐藏源码", () => {
  let checked = 0;
  for (const marker of MARKERS) {
    for (let depth = 1; depth <= 4; depth++) {
      const { lines, markerLine } = nested(marker, depth);
      const k = modelK(markerLine);
      for (const lead of LEADS(k)) {
        for (const blank of [false, true]) {
          const doc = [...lines, ...(blank ? [""] : []), `${lead}body text`].join("\n");
          const text = Text.of(doc.split("\n"));
          const tree = parser.parse(doc);
          const line = text.line(text.lines);
          const render = listLineRender(tree, text, line, false);
          // 隔空行且缩进不够进项（c < 最外层 k）的是普通段落，不是本条输入（裁决 1 = A）。
          if (render.info === null) {
            assert.ok(blank, `${JSON.stringify(doc)}：紧邻的缩进行必须解析进列表项`);
            continue;
          }
          assert.equal(render.hidden, null, `${JSON.stringify(doc)}：项内段落行 MUST NOT 隐藏行首空白`);
          assert.deepEqual(render.indent, { from: line.from, to: line.from + lead.length }, `${JSON.stringify(doc)}：可见行首空白区间`);
          checked++;
        }
      }
    }
  }
  assert.ok(checked > 500, `矩阵太小（${checked}），生成器可能退化`);
});

test("L1：无缩进 lazy 行（c = 0）不装饰；项首行隐藏区间不变（L2）", () => {
  for (const marker of MARKERS) {
    const doc = `${marker} alpha\nlazy`;
    const text = Text.of(doc.split("\n"));
    const render = listLineRender(parser.parse(doc), text, text.line(2), false);
    assert.equal(render.hidden, null);
    assert.equal(render.indent, null, `${JSON.stringify(doc)}：c = 0 没有行首空白可装饰`);
    const first = listLineRender(parser.parse(doc), text, text.line(1), false);
    assert.equal(first.indent, null, "项首行没有 indent");
    assert.equal(first.hidden?.to, text.line(1).from + modelK(text.line(1).text), "项首行隐藏到正文起点（k 列，无 tab）");
  }
});

test("引用 / callout 里的项内段落行：只隐藏容器前缀语法段，分隔符之后的空白进 indent（change show-quote-leading-whitespace-dec13）", () => {
  // [文档, 行号, 语法段（相对行首）, indent（相对行首）, indent 起点绝对列, 映射原点列]
  for (const [doc, lineNumber, prefix, indent, start, origin] of [
    ["> - a\n>   b", 2, [[0, 2]], [2, 4], 2, 2],
    ["> - a\n>  b", 2, [[0, 2]], [2, 3], 2, 2],
    ["> - a\n>     b", 2, [[0, 2]], [2, 6], 2, 2],
    ["> - a\n>\tb", 2, [[0, 1]], [1, 2], 1, 2],
    ["> [!note] t\n> - a\n>   b", 3, [[0, 2]], [2, 4], 2, 2],
    ["> > - a\n> >   b", 2, [[0, 2], [2, 4]], [4, 6], 4, 4],
    ["> - a\n  b", 2, [], [0, 2], 0, 0],
  ] as const) {
    const text = Text.of(doc.split("\n"));
    const line = text.line(lineNumber);
    const render = listLineRender(parser.parse(doc), text, line, false);
    const at = (r: readonly number[]) => ({ from: line.from + r[0], to: line.from + r[1] });
    assert.equal(render.hidden, null, `${JSON.stringify(doc)}：没有整段隐藏区间（不是 L6 内容起点）`);
    assert.deepEqual(render.prefix, prefix.map(at), `${JSON.stringify(doc)}：语法段`);
    assert.deepEqual(render.indent, at(indent), `${JSON.stringify(doc)}：indent`);
    assert.deepEqual(render.indentColumns, { start, origin }, `${JSON.stringify(doc)}：列口径`);
  }
});

test("k：itemBodyColumn 与独立模型逐项相同（列表类型 × 深度 × 任务框 × 多空格 / tab 分隔 × 空 marker 行）", () => {
  const shapes = [];
  for (const marker of MARKERS) for (let depth = 1; depth <= 4; depth++) shapes.push(nested(marker, depth));
  for (const extra of ["1.  a", "-   a", "-\ta", "1.\ta", "  -\ta", "- [ ]   a", "-", "- ", "1.", "- [ ]", "- [ ] ", "10)    a"]) shapes.push({ lines: [extra], markerLine: extra });
  for (const { lines, markerLine } of shapes) {
    const doc = [...lines, "   cont"].join("\n");
    const state = stateAt(doc);
    const tree = syntaxTree(state);
    const markLine = state.doc.line(lines.length);
    let item = tree.resolveInner(markLine.from + markLine.text.search(/\S/), 1) as ReturnType<typeof tree.resolveInner> | null;
    while (item && item.name !== "ListItem") item = item.parent;
    if (!item) continue; // `-` / `1.` 单独一行在 CommonMark 下可能不是列表项（无内容）
    assert.equal(state.doc.lineAt(item.from).number, lines.length, `${JSON.stringify(markerLine)}：最深一项必须真的是列表项（生成器自检）`);
    assert.equal(itemBodyColumn(tree, state.doc, item), modelK(markerLine), `${JSON.stringify(markerLine)} 的 k`);
  }
});

test("X(j)：c = k 恰为 B、c = 0 为 0；同一所属项内连续、严格递增；深度 1 标准 marker 退化为每列 1 单位", () => {
  for (const [k, bodyUnits, unit] of [[3, 3, 8.391], [2, 2, 8.391], [4, 5, 8.112], [6, 7, 8.112], [6, 8, 7.837], [6, 5.5, 8.391], [9, 7.5, 8.391]] as const) {
    const body = bodyUnits * unit;
    assert.equal(itemColumnX(0, k, body, unit), 0);
    assert.ok(Math.abs(itemColumnX(k, k, body, unit) - body) < 1e-9, "c = k 恰为 B");
    let prev = -1;
    for (let j = 0; j <= k + 6; j++) {
      const x = itemColumnX(j, k, body, unit);
      assert.ok(x > prev, `严格递增 j=${j}`);
      prev = x;
    }
    assert.ok(Math.abs(itemColumnX(k + 1, k, body, unit) - body - unit) < 1e-9, "c > k 每列 u");
    if (bodyUnits === k) assert.ok(Math.abs(itemColumnX(1, k, body, unit) - unit) < 1e-9, "B / k = u 时每列 1 单位");
  }
  // Alex 现场：`   2. bb`（深度 2 有序，k = 6，body = 7 单位）下的 ` C` 落在 B / 6。
  assert.ok(Math.abs(itemColumnX(1, 6, 7 * 8.112, 8.112) - 9.464) < 0.001);
});

test("Alex 现场：` C` 的所属项是二级项 bb（lazy 续行有所属项），k = 6，行首 1 个空格可见", () => {
  const doc = "1. A\n   1. a\n2. B\n   1. b\n   2. bb\n C\n4. D";
  const state = stateAt(doc);
  const tree = syntaxTree(state);
  const line = state.doc.line(6);
  const render = listLineRender(tree, state.doc, line, false);
  assert.ok(render.info?.item, "lazy 行解析进列表项");
  assert.equal(state.doc.sliceString(render.info!.item!.from, render.info!.item!.from + 5), "2. bb");
  assert.deepEqual(render.indent, { from: line.from, to: line.from + 1 });
  assert.equal(itemBodyColumn(tree, state.doc, render.info!.item!), 6);
});

test("L5 / L6：项内段落行每个位置都不钳制、都不是列表内容起点；项首行内容起点照旧", () => {
  for (const doc of ["- a\n  bcd", "- a\n bcd", "- a\n    bcd", "1. a\n   bcd", "- a\n\tbcd", "- [ ] a\n      bcd", "- a\n  - b\n    bcd", "- a\n\n  bcd"]) {
    const lastFrom = Text.of(doc.split("\n")).line(doc.split("\n").length).from;
    const lastTo = doc.length;
    for (let pos = lastFrom; pos <= lastTo; pos++) {
      const state = stateAt(doc, pos);
      assert.equal(listContentStartAt(state, pos), false, `${JSON.stringify(doc)} 位置 ${pos - lastFrom} 不是列表内容起点`);
      assert.equal(listHiddenRangeAt(state, pos, true), null);
      assert.equal(listHiddenRangeAt(state, pos, false), null);
    }
    const markerEnd = doc.indexOf(" ") + 1 + (doc.startsWith("- [ ]") ? 4 : 0);
    assert.equal(listContentStartAt(stateAt(doc, markerEnd), markerEnd), true, `${JSON.stringify(doc)}：项首行内容起点仍接管`);
  }
});

function pressEnter(doc: string): string {
  const state = stateAt(doc, doc.length);
  let next = state;
  const view = { state, dispatch: (tr: Transaction) => { next = tr.state; } } as unknown as EditorView;
  assert.equal(enterWithAutoIndent(view, "md", true), true);
  return next.doc.toString();
}

test("Enter 续行（生产命令体）写出的新行缩进恰为 k——编辑器自己产出的续行恒为标准缩进", () => {
  for (const [doc, k] of [["1. a\n   cont", 3], ["- a\n  cont", 2], ["- [ ] a\n      cont", 6], ["1.  a\n    cont", 4], ["10. a\n    cont", 4], ["- a\n      cont", 2], ["1. A\n   2. bb\n      cont", 6]] as const) {
    const out = pressEnter(doc);
    assert.equal(out, `${doc}\n${" ".repeat(k)}`, `${JSON.stringify(doc)}：Enter 后新行 = k 个空格`);
  }
});

test("文字起点 Backspace（上游删除标记命令）的结果不变：一次删到上一层内容列；c < k 的 lazy 行不接管", () => {
  const run = (doc: string, pos: number): string | null => {
    let out: string | null = null;
    deleteMarkupBackward({ state: stateAt(doc, pos), dispatch: (tr: Transaction) => { out = tr.state.doc.toString(); } });
    return out;
  };
  assert.equal(run("1. a\n   cont", 8), "1. a\ncont");
  assert.equal(run("- a\n      cont", 10), "- a\n  cont");
  assert.equal(run("1. A\n   2. bb\n      cont", 20), "1. A\n   2. bb\n   cont");
  assert.equal(run("- [ ] task\n      cont", 17), "- [ ] task\ncont");
  assert.equal(run("- a\n cont", 5), null);
});

test("行首空白只认 U+0020 与 tab（评审 r1 P2-1）：U+3000 全角空格 / NBSP 是正文，不进 indent", () => {
  for (const [doc, want] of [
    ["1. a\n   \u3000\u3000x", 3],
    ["1. a\n\u3000\u3000x", null],
    ["- a\n  \u00a0x", 2],
    ["- a\n \t\u3000x", 2],
  ] as const) {
    const text = Text.of(doc.split("\n"));
    const line = text.line(2);
    const render = listLineRender(parser.parse(doc), text, line, false);
    assert.equal(render.hidden, null, `${JSON.stringify(doc)}：不隐藏`);
    assert.deepEqual(render.indent, want === null ? null : { from: line.from, to: line.from + want }, `${JSON.stringify(doc)}：indent 只覆盖 ASCII 空白`);
  }
});

test("行首空白内部的 Enter / Backspace 沿用上游行为（评审 r1 P3-2：去掉原子步后新可达的位置，结果钉住）", () => {
  const backspace = (doc: string, pos: number): string | null => {
    let out: string | null = null;
    deleteMarkupBackward({ state: stateAt(doc, pos), dispatch: (tr: Transaction) => { out = tr.state.doc.toString(); } });
    return out;
  };
  const enterAt = (doc: string, pos: number): string => {
    const state = stateAt(doc, pos);
    let next = state;
    const view = { state, dispatch: (tr: Transaction) => { next = tr.state; } } as unknown as EditorView;
    assert.equal(enterWithAutoIndent(view, "md", true), true);
    return next.doc.toString();
  };
  // Backspace：光标前至少 2 列空白时上游删到上一级缩进（一次删掉看得见的多个空格），只剩 1 列时不接管（原生删 1 个）。
  assert.equal(backspace("- a\n    cont", 6), "- a\n  cont", "第 2 列：一次删 2 个空格");
  assert.equal(backspace("- a\n    cont", 7), "- a\n   cont", "第 3 列：删 1 个");
  assert.equal(backspace("- a\n    cont", 5), null, "第 1 列：上游不接管");
  assert.equal(backspace("1. a\n   cont", 7), null, "有序项第 2 列：上游不接管");
  // Enter：在行首空白内部换行，上游在其前插空行并把本行重写为续行缩进（行首空白列数可能变化）。
  assert.equal(enterAt("- a\n    cont", 5), "- a\n\n     cont", "第 1 列：插空行，本行变 5 列");
  assert.equal(enterAt("- a\n    cont", 6), "- a\n\n    cont", "第 2 列：插空行，本行仍 4 列");
  assert.equal(enterAt("1. a\n   cont", 6), "1. a\n\n   cont", "有序项第 1 列：插空行，本行仍 3 列");
  assert.equal(enterAt("- a\n  cont", 5), "- a\n\n   cont", "k 列行的第 1 列：插空行，本行变 3 列");
});
