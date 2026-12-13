// 引用与 callout 容器链里的行首空白（change show-quote-leading-whitespace-dec13；合同 editor-live-preview「引用与 callout
// 容器链里的行首空白可见与列带几何」，lists.md L5）。
//
// 分布：容器链（引用 / callout / 两层引用 / 引用里的 ul · ol · 任务 / 列表项 ul · ol · 任务里的引用 / 列表项里的引用里的列表）
// × 被测行的形态（列表项缩进 0..k+1 列或 tab × \`>\` 前 0..2 个空格 × 分隔符 空格 / tab / 无 × 分隔符后空白 0..4 列含 tab，
// 以及省掉最内层 \`>\` 的 lazy 行 × 行首空白 0..4 列）× 选区（行内每个字符边界，以及不在本行）。
//
// 期望值由只读 lezer 节点与行文本的独立模型（modelSyntax）算出：语法字符 = 每层 \`>\` 与其后一个空格分隔符；列表项吃掉的
// 缩进按 marker 行正文起点列（独立正则 modelBody）计。断言：
//   Q1 语法段：生产的隐藏区间（hidden / prefix）只覆盖模型的语法字符，非语法空白在任何选区下都不在里面；
//   Q2 切分：containerLineSegments 的 item / pre / mark / content 段与模型逐段一致；
//   Q3 内容起点：这些行上任何位置都不是 L6 的列表内容起点；原子步只在语法段内部命中；
//   Q4 命令：新可达位置上的 Enter / Backspace 与上游命令逐字节相同（design §2.7 的表）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState, Text } from "@codemirror/state";
import type { Extension, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { deleteCharBackward } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage, deleteMarkupBackward } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { itemBandColumn, listContentStartAt, listHiddenRangeAt, listLineRender } from "../../src/preview/lists.ts";
import { containerLineSegments } from "../../src/preview/containers.ts";
import { enterWithAutoIndent } from "../../src/enter-indent.ts";
import { completeTree } from "./syntax-tree.ts";

const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];
const stateOf = (doc: string, caret = 0) => completeTree(EditorState.create({ doc, extensions: MD, selection: EditorSelection.cursor(caret) }));

/** marker 行的正文起点列（独立模型，只读文本）：行首缩进 + marker + 任务框 + 其后全部空白；从 \`from\` 列量起。 */
function modelBody(text: string, from: number): number {
  const rest = text.slice(from);
  const m = /^[ \t]*(?:\d{1,9}[.)]|[-+*])(?:[ \t]+\[[ xX]\])?[ \t]*/.exec(rest);
  if (!m) throw new Error("not a marker line: " + text);
  let col = 0;
  for (const ch of text.slice(0, from + m[0].length)) col += ch === "\t" ? 4 - (col % 4) : 1;
  let base = 0;
  for (const ch of text.slice(0, from)) base += ch === "\t" ? 4 - (base % 4) : 1;
  return col - base;
}

interface Layer { readonly item: { readonly body: number } | null }

/** 独立模型：按 CommonMark 容器匹配求本行的语法字符下标集合与各段。layers 外 → 内：每层先是该层外侧列表项（可空），再是一层引用。 */
function modelSyntax(text: string, layers: readonly Layer[]) {
  const syntax = new Set<number>();
  const items: { from: number; to: number }[] = [];
  let pos = 0;
  let col = 0;
  let origin = 0;
  let lazy = false;
  for (const layer of layers) {
    if (layer.item) {
      const from = pos;
      while ((text[pos] === " " || text[pos] === "\t") && col - origin < layer.item.body) {
        col += text[pos] === "\t" ? 4 - (col % 4) : 1;
        pos++;
      }
      items.push({ from, to: pos });
    }
    let scan = pos;
    let n = 0;
    while (text[scan] === " " && n < 3) { scan++; n++; }
    if (text[scan] !== ">") { lazy = true; break; }
    col += n;
    pos = scan;
    syntax.add(pos);
    pos++;
    col++;
    origin = col;
    if (text[pos] === " ") { syntax.add(pos); pos++; col++; origin = col; }
    else if (text[pos] === "\t") origin = col + 1;
  }
  return { syntax, items, lazy };
}

/** 独立模型的容器层：只读 lezer 节点（行尾处的祖先链，外 → 内），每层引用外侧最近的 ListItem 记为该层的列表项，
 *  它的 k 由 modelBody 从 marker 行文本独立算出（从该项外侧 `>` 与分隔符之后量起）。 */
function modelLayers(state: EditorState): Layer[] {
  const line = state.doc.line(state.doc.lines);
  const path: { name: string; from: number }[] = [];
  for (let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(state).resolveInner(line.to, -1); node; node = node.parent) {
    if (node.name === "Blockquote" || node.name === "ListItem") path.unshift({ name: node.name, from: node.from });
  }
  const layers: Layer[] = [];
  let item: { from: number } | null = null;
  let quotesBefore = 0;
  for (const node of path) {
    if (node.name === "ListItem") { item = node; continue; }
    if (item) {
      const markerLine = state.doc.lineAt(item.from).text;
      // 该项外侧的 `>` 层数 = 已走过的引用层数；从它们之后量 marker 行的正文起点列。
      let pos = 0;
      for (let k = 0; k < quotesBefore; k++) {
        while (markerLine[pos] === " " || markerLine[pos] === "	") pos++;
        pos++;
        if (markerLine[pos] === " ") pos++;
      }
      layers.push({ item: { body: modelBody(markerLine, pos) } });
    } else layers.push({ item: null });
    item = null;
    quotesBefore++;
  }
  return layers;
}

interface Chain { readonly name: string; readonly head: string[]; readonly layers: (lines: string[]) => Layer[]; readonly prefixes: readonly string[]; readonly lazyOk: boolean }

const quoteOnly = (n: number) => () => Array.from({ length: n }, () => ({ item: null }));
const itemOuter = (markerLine: number) => (lines: string[]) => [{ item: { body: modelBody(lines[markerLine], 0) } }];

const CHAINS: readonly Chain[] = [
  { name: "引用", head: ["> a"], layers: quoteOnly(1), prefixes: [">"], lazyOk: true },
  { name: "callout", head: ["> [!note] T", "> a"], layers: quoteOnly(1), prefixes: [">"], lazyOk: true },
  { name: "两层引用", head: ["> > a"], layers: quoteOnly(2), prefixes: ["> >", ">  >"], lazyOk: true },
  { name: "引用里的 ul", head: ["> - a"], layers: quoteOnly(1), prefixes: [">"], lazyOk: false },
  { name: "引用里的 ol", head: ["> 1. a"], layers: quoteOnly(1), prefixes: [">"], lazyOk: false },
  { name: "引用里的任务", head: ["> - [ ] a"], layers: quoteOnly(1), prefixes: [">"], lazyOk: false },
  { name: "ul 里的引用", head: ["- a", "  > b"], layers: itemOuter(0), prefixes: ["  >", "   >", "\t>", " >"], lazyOk: true },
  { name: "ol 里的引用", head: ["1. a", "   > b"], layers: itemOuter(0), prefixes: ["   >", "  >", "    >"], lazyOk: true },
  { name: "任务里的引用", head: ["- [ ] a", "  > b"], layers: itemOuter(0), prefixes: ["  >", "      >"], lazyOk: true },
  { name: "ul 里的引用里的 ul", head: ["- a", "  > - b"], layers: itemOuter(0), prefixes: ["  >", "   >"], lazyOk: false },
];

const WS = ["", " ", "  ", "   ", "    ", "\t", " \t"] as const;
const SEPS = [" ", "\t", ""] as const;

interface Case { readonly name: string; readonly doc: string; readonly layers: Layer[] }

function* cases(): Generator<Case> {
  for (const chain of CHAINS) {
    for (const prefix of chain.prefixes) {
      for (const sep of SEPS) {
        for (const ws of WS) {
          const lines = [...chain.head, prefix + sep + ws + "x"];
          yield { name: chain.name + " " + JSON.stringify(lines[lines.length - 1]), doc: lines.join("\n"), layers: chain.layers(lines) };
        }
      }
    }
    if (chain.lazyOk) {
      for (const ws of WS) {
        const lines = [...chain.head, ws + "x"];
        yield { name: chain.name + " lazy " + JSON.stringify(ws + "x"), doc: lines.join("\n"), layers: chain.layers(lines) };
      }
    }
  }
}

/** 被测行在语法树里的归属：仍在引用里、是段落（不是代码块 / 列表项首行）。不满足的生成形态跳过（例如 4 列缩进成了代码块）。 */
function eligible(state: EditorState): boolean {
  const line = state.doc.line(state.doc.lines);
  const at = line.from + line.text.indexOf("x");
  let quote = false;
  let paragraph = false;
  for (let node: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(state).resolveInner(at, 1); node; node = node.parent) {
    if (["FencedCode", "CodeBlock", "HTMLBlock", "Table"].includes(node.name)) return false;
    if (node.name === "Paragraph") paragraph = true;
    if (node.name === "Blockquote") quote = true;
    if (node.name === "ListItem") {
      const mark = node.getChild("ListMark");
      if (mark && state.doc.lineAt(mark.from).number === line.number) return false;
    }
  }
  return quote && paragraph;
}

test("Q1–Q3：容器链行的隐藏区间只覆盖 \`>\` 与分隔空格，非语法空白在任何选区下可见、可停靠，任何位置都不是列表内容起点", () => {
  let checked = 0;
  let withItemBand = 0;
  let listParagraph = 0;
  for (const c of cases()) {
    const state = stateOf(c.doc);
    if (!eligible(state)) continue;
    const doc = state.doc;
    const line = doc.line(doc.lines);
    const tree = syntaxTree(state);
    const model = modelSyntax(line.text, modelLayers(state));
    // Q2：切分与模型一致（item 段、语法段）。
    const segs = containerLineSegments(doc, tree, line, (item) => itemBandColumn(tree, doc, item));
    assert.ok(segs !== null, c.name + "：应在引用里");
    const marks = new Set<number>();
    for (const seg of segs!.segments) if (seg.kind === "mark") for (let p = seg.from; p < seg.to; p++) marks.add(p - line.from);
    assert.deepEqual([...marks].sort((a, b) => a - b), [...model.syntax].sort((a, b) => a - b), c.name + "：语法段");
    const itemSegs = segs!.segments.filter((s) => s.kind === "item").map((s) => ({ from: s.from - line.from, to: s.to - line.from }));
    assert.deepEqual(itemSegs, model.items, c.name + "：列表项吃掉的缩进");
    assert.equal(segs!.lazyLayer !== null, model.lazy, c.name + "：lazy");
    if (itemSegs.some((s) => s.to > s.from)) withItemBand++;
    // Q1 / Q3：每个选区下的隐藏区间只覆盖语法字符；任何位置都不是内容起点；原子步只在语法段内部。
    for (const caret of [0, ...Array.from({ length: line.length + 1 }, (_, i) => line.from + i)]) {
      const s = stateOf(c.doc, caret);
      const render = listLineRender(syntaxTree(s), s.doc, line, caret >= line.from);
      const hiddenRanges = [...(render.hidden ? [render.hidden] : []), ...(render.prefix ?? [])];
      for (const r of hiddenRanges) for (let p = r.from; p < r.to; p++) {
        assert.ok(model.syntax.has(p - line.from), c.name + "：位置 " + (p - line.from) + " 不是语法字符却被隐藏（caret " + caret + "）");
      }
      if (render.prefix) listParagraph++;
      for (let p = line.from; p <= line.to; p++) {
        assert.equal(listContentStartAt(s, p), false, c.name + "：位置 " + (p - line.from) + " 不得是列表内容起点");
        const snapped = listHiddenRangeAt(s, p, true);
        if (snapped !== null) assert.ok(model.syntax.has(p - line.from - 1) && model.syntax.has(p - line.from), c.name + "：原子步只能落在语法段内部（位置 " + (p - line.from) + "）");
      }
    }
    checked++;
  }
  // 分布自检：防止生成器 / 过滤器把被测面筛空（REVIEW.md「断言等价于子串」条）。
  assert.ok(checked >= 150, "被测形态过少：" + checked);
  assert.ok(withItemBand >= 30, "带列表项缩进的形态过少：" + withItemBand);
  assert.ok(listParagraph >= 20, "引用里的项内段落行形态过少：" + listParagraph);
});

test("Q2：任务项里的引用按显示用的 k（任务框之后）吃缩进，竖线左侧最多 6 列", () => {
  const doc = "- [ ] a\n  > q";
  const state = stateOf(doc);
  const tree = syntaxTree(state);
  const line = state.doc.line(2);
  const segs = containerLineSegments(state.doc, tree, line, (item) => itemBandColumn(tree, state.doc, item))!;
  const item = segs.segments.find((s) => s.kind === "item")!;
  assert.equal(item.bodyCol, 6, "k = 任务框之后（12-12 裁决 2 = T1）");
  assert.deepEqual([item.from - line.from, item.to - line.from], [0, 2], "两格缩进都在列表项带里");
});

test("Q2：引用里列表项的 k 从引用内容起点量（itemBandColumn 减去 marker 行的容器前缀列）", () => {
  for (const [doc, k] of [["> - a\n>  b", 2], ["> 1. a\n>  b", 3], [">\t- a\n>  b", 4], ["> > 10. a\n> >  b", 4], ["- a\n  > - b\n  >  c", 2]] as const) {
    const state = stateOf(doc);
    const tree = syntaxTree(state);
    const line = state.doc.line(state.doc.lines);
    const render = listLineRender(tree, state.doc, line, false);
    assert.ok(render.info?.item, doc + "：应归入引用里的列表项");
    assert.equal(itemBandColumn(tree, state.doc, render.info!.item!), k, doc);
  }
});

function run(command: (view: EditorView) => boolean, doc: string, caret: number): string {
  const state = stateOf(doc, caret);
  let next = state;
  const view = { state, dispatch: (tr: Transaction) => { next = tr.state; } } as unknown as EditorView;
  command(view);
  const d = next.doc.toString();
  const h = next.selection.main.head;
  return d.slice(0, h) + "|" + d.slice(h);
}
const enter = (view: EditorView) => enterWithAutoIndent(view, "md", true);
const backspace = (view: EditorView) => deleteMarkupBackward(view) || deleteCharBackward(view);

test("Q4：新可达位置上的 Enter / Backspace 沿用上游 Markdown 命令（design §2.7，2026-12-13 实测值）", () => {
  // [文档（| 为光标）, Enter 结果, Backspace 结果]
  const table: [string, string, string][] = [
    ["> - a\n>  | b", "> - a\n>\n>   | b", "> - a\n> | b"],
    ["> - a\n>   |b", "> - a\n>\n>   |b", "> - a\n> |b"],
    ["- a\n | > q", "- a\n\n  | > q", "- a\n| > q"],
    ["- a\n   |> q", "- a\n\n  |> q", "- a\n  |> q"],
    ["> a\n | q", "> a\n\n> | q", "> a\n| q"],
    ["> > a\n>  | q", "> > a\n>\n> > | q", "> > a\n> | q"],
  ];
  for (const [marked, entered, deleted] of table) {
    const caret = marked.indexOf("|");
    const doc = marked.slice(0, caret) + marked.slice(caret + 1);
    assert.equal(run(enter, doc, caret), entered, JSON.stringify(marked) + " + Enter");
    assert.equal(run(backspace, doc, caret), deleted, JSON.stringify(marked) + " + Backspace");
  }
});

test("Q1 反例自检：模型把 \`>\` 前的缩进与分隔符后的空白判为非语法字符", () => {
  const m = modelSyntax("  >   x", [{ item: { body: 2 } }]);
  assert.deepEqual([...m.syntax], [2, 3]);
  assert.deepEqual(m.items, [{ from: 0, to: 2 }]);
  const tab = modelSyntax(">\tx", [{ item: null }]);
  assert.deepEqual([...tab.syntax], [0], "分隔符落在 tab 里时 tab 不是语法字符（保留可见）");
  void Text;
});
