// tests/unit/single-predicate-equivalence.test.ts — 单一判定收拢的等价性属性测试（change
// unify-container-predicates-dec14，盘点报告 6.3 的 a1 / a2 / a3 / a4 / a6 / a7 / a9 / a11 与冲突 C2）。
//
// 不变量：收拢前的每一份手写实现（下方 OLD_* 逐字冻结的旧代码）与收拢后的导出函数，在生成器扫出的
// 大分布上逐行 / 逐位置给出相同答案；唯一允许的差异是 C2 的有意修正与「行类别标签」的读树改判，
// 每类差异都有一个命名的解释谓词，落不进任何解释的差异判红。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, Text } from "@codemirror/state";
import type { Line } from "@codemirror/state";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import type { MarkdownParser } from "@lezer/markdown";
import { columnAt, columnSpan, lineQuoteDepth, quotePrefixEnd, indentColumnsAfterQuotePrefix, quotePrefixIndentRuns } from "../../src/indent-columns.ts";
import { CODE_BLOCK_NODES, CODE_CONTEXT_NODES, CONTAINER_BLOCK_NODES, LIST_LINE_STOP_NODES, OPAQUE_BLOCK_NODES, SETEXT_STOP_NODES, isMermaidFence, listItemAt } from "../../src/preview/block-nodes.ts";
import { listLineInfo, listLineRender, markerTextAt } from "../../src/preview/lists.ts";
import { commonMarkItemContentColumn, isContainerBlockLine } from "../../src/preview/containers.ts";
import { codeContextAt } from "../../src/preview/code-context.ts";
import { lineShapes } from "../../src/preview/block-geometry.ts";
import { findTables, isGridTable } from "../../src/preview/table.ts";
import type { TableModel } from "../../src/preview/table.ts";

const parser = (markdownLanguage.parser as MarkdownParser).configure(GFM);
type Tree = ReturnType<typeof parser.parse>;
type Node = Tree["topNode"];

// ---------------------------------------------------------------------------
// 生成器：可复现的伪随机（mulberry32），扫「前缀 × marker × 正文」三维。
// ---------------------------------------------------------------------------
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const PREFIXES = ["", "", "", " ", "  ", "   ", "    ", "      ", "\t", " \t", ">", "> ", ">\t", " > ", "   > ", ">>", "> > ", ">  ", "> \t", ">\t>", "  ", "    "];
const MARKERS = ["", "", "", "- ", "* ", "+ ", "1. ", "10. ", "2) ", "-\t", "-      ", "- [ ] ", "- [x] ", "-", "1.", "9. "];
const BODIES = ["a", "b c", "# h", "## h", "###### h", "####### h", "#", "```", "```mermaid", "``` mermaid ", "~~~", "| a | b |", "|---|---|", "<div>", "</div>", "---", "***", "===", "$$", "$$ x $$", "x = $y$ z", "$a$", "`$x$`", "> q", "- n", "-", "- ", "--", "Title", "    # h", "\t# h", "", "   "];
function genLine(r: () => number): string {
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  return pick(PREFIXES) + pick(MARKERS) + pick(BODIES);
}
function genDoc(r: () => number): string {
  const n = 1 + Math.floor(r() * 8);
  const lines: string[] = [];
  for (let i = 0; i < n; i++) lines.push(genLine(r));
  return lines.join("\n");
}
const DOC_COUNT = 6000;
function* docs(seed: number): Generator<{ src: string; doc: Text; tree: Tree }> {
  const r = rng(seed);
  for (let i = 0; i < DOC_COUNT; i++) {
    const src = genDoc(r);
    yield { src, doc: Text.of(src.split("\n")), tree: parser.parse(src) };
  }
}
function* linesOf(doc: Text): Generator<Line> {
  for (let n = 1; n <= doc.lines; n++) yield doc.line(n);
}

// ---------------------------------------------------------------------------
// OLD_*：收拢前的手写实现，逐字冻结（出处写在每个函数上方）。只用作对拍 oracle，不得被产品代码 import。
// ---------------------------------------------------------------------------

// a3：lists.ts sourceColumns / containers.ts 三处 / indent-columns.ts 的 `4 - col % 4` 循环。
function OLD_sourceColumns(text: string): number {
  let col = 0;
  for (const ch of text) col += ch === "\t" ? 4 - (col % 4) : 1;
  return col;
}

// a2：livePreview.ts quoteMarkCount。
function OLD_quoteMarkCount(text: string): number {
  let count = 0;
  for (const ch of text) {
    if (ch === ">") count++;
    else if (ch !== " " && ch !== "\t") break;
  }
  return count;
}
// a2：list-indent.ts linePrefixEnd。
function OLD_linePrefixEnd(text: string): number {
  let i = 0;
  while (i < text.length && (text[i] === ">" || text[i] === " " || text[i] === "\t")) i++;
  return i;
}
// a2：containers.ts isContainerBlockLine 的判定点。
function OLD_containerBlockOffset(text: string): number {
  return text.search(/[^ \t>]/);
}
// a2：list-indent.ts markerDigitsInLine。
function OLD_markerDigitsInLine(text: string): { offset: number; digits: string } | null {
  const hit = /^([ \t]*(?:>[ \t]*)*)(\d{1,9})[.)]/.exec(text);
  return hit ? { offset: hit[1].length, digits: hit[2] } : null;
}
function NEW_markerDigitsInLine(text: string): { offset: number; digits: string } | null {
  const offset = quotePrefixEnd(text);
  const hit = /^(\d{1,9})[.)]/.exec(text.slice(offset));
  return hit ? { offset, digits: hit[1] } : null;
}
// a2：lists.ts indentAfterQuotePrefix（原样搬进 indent-columns.ts，对拍防搬运走样）。
function OLD_indentAfterQuotePrefix(text: string): number {
  let pos = 0;
  let col = 0;
  const advance = () => {
    col += text[pos] === "\t" ? 4 - (col % 4) : 1;
    pos++;
  };
  while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) advance();
  if (text[pos] !== ">") return col;
  let indent = 0;
  while (text[pos] === ">") {
    advance();
    let carry = 0;
    if (text[pos] === " ") advance();
    else if (text[pos] === "\t") {
      const before = col;
      advance();
      carry = col - before - 1;
    }
    const start = col;
    while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) advance();
    indent = carry + (col - start);
  }
  return indent;
}
// a2：livePreview.ts quotePrefixIndent。
function OLD_quotePrefixIndent(text: string, trailing = false): { from: number; to: number }[] {
  const runs: { from: number; to: number }[] = [];
  let pos = 0;
  while (pos < text.length) {
    let start = pos;
    if (pos > 0 && text[pos - 1] === ">" && text[pos] === " ") start = ++pos;
    while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) pos++;
    if (text[pos] !== ">") {
      if (trailing && pos > start && pos < text.length) runs.push({ from: start, to: pos });
      break;
    }
    if (pos > start) runs.push({ from: start, to: pos });
    pos++;
  }
  return runs;
}

// a1 + a2：lists.ts listLineInfo（含 `>` 前缀扫描与 `[...].includes` 停止集合）。
const isList = (node: Node) => node.name === "BulletList" || node.name === "OrderedList";
function OLD_listLineInfo(tree: Tree, doc: Text, line: Line) {
  let offset = line.text.search(/\S/);
  if (offset >= 0 && line.text[offset] === ">") {
    let content = offset;
    while (line.text[content] === ">") {
      content++;
      while (content < line.text.length && (line.text[content] === " " || line.text[content] === "\t")) content++;
    }
    if (content < line.text.length) offset = content;
  }
  if (offset < 0) return { offset, item: null as Node | null, first: false, rendered: false };
  let node: Node | null = tree.resolveInner(line.from + offset, 1);
  let body = false;
  while (node && node.name !== "ListItem") {
    if (["FencedCode", "CodeBlock", "HTMLBlock", "Table", "Blockquote"].includes(node.name)) break;
    if (node.name === "Paragraph" || node.name === "Task") body = true;
    node = node.parent;
  }
  if (node?.name !== "ListItem" || !node.parent || !isList(node.parent)) {
    return { offset, item: null as Node | null, first: false, rendered: false };
  }
  const mark = node.getChild("ListMark");
  const first = mark !== null && doc.lineAt(mark.from).from === line.from;
  return { offset, item: node as Node | null, first, rendered: first || (body && OLD_indentAfterQuotePrefix(line.text) > 0) };
}

// a1：lists.ts setextCandidateShield（与 listContentStartAt 里逐字的第二份同形）。
function OLD_setextShield(tree: Tree, line: Line) {
  const marker = markerTextAt(line.text, line.from);
  if (marker === null || marker.marker !== "-" || marker.contentFrom !== line.to) return null;
  for (let node: Node | null = tree.resolveInner(marker.markerFrom, 1); node; node = node.parent) {
    const name = node.name;
    if (name === "SetextHeading2") return marker;
    if (
      name === "SetextHeading1" || name.startsWith("ATXHeading") ||
      name === "FencedCode" || name === "CodeBlock" || name === "HTMLBlock" ||
      name === "Table" || name === "Document"
    ) {
      return null;
    }
  }
  return null;
}

// a9：enter-indent.ts listItemAt（无父节点检查）。
function OLD_enterListItemAt(tree: Tree, pos: number): Node | null {
  let node: Node | null = tree.resolveInner(pos, 1);
  while (node && node.name !== "Document") {
    if (node.name === "ListItem") return node;
    if (node.name === "FencedCode" || node.name === "CodeBlock" || node.name === "Table" || node.name === "HTMLBlock") return null;
    node = node.parent;
  }
  return null;
}
// a9：list-marker-reindent.ts listItemAt（多一道父节点检查）；list-indent.ts listItemForLine 同形、只换锚点与方向。
function OLD_reindentListItemAt(tree: Tree, pos: number, side: -1 | 1 = 1): Node | null {
  let node: Node | null = tree.resolveInner(pos, side);
  while (node && node.name !== "Document") {
    if (node.name === "ListItem") {
      const parent = node.parent;
      return parent && (parent.name === "BulletList" || parent.name === "OrderedList") ? node : null;
    }
    if (node.name === "FencedCode" || node.name === "CodeBlock" || node.name === "Table" || node.name === "HTMLBlock") return null;
    node = node.parent;
  }
  return null;
}

// a1：containers.ts CONTAINER_BLOCK_NODES 与 isContainerBlockLine。
const OLD_CONTAINER_BLOCK_NODES = new Set(["FencedCode", "CodeBlock", "HTMLBlock", "Table", "HorizontalRule", "SetextHeading1", "SetextHeading2", "ATXHeading1", "ATXHeading2", "ATXHeading3", "ATXHeading4", "ATXHeading5", "ATXHeading6"]);
function OLD_isContainerBlockLine(tree: Tree, line: Line): boolean {
  const offset = line.text.search(/[^ \t>]/);
  if (offset < 0) return false;
  for (let node: Node | null = tree.resolveInner(line.from + offset, 1); node; node = node.parent) {
    if (OLD_CONTAINER_BLOCK_NODES.has(node.name)) return true;
  }
  return false;
}
// a1：code-context.ts CODE_NODE_NAMES。
function OLD_codeContextAt(tree: Tree, pos: number, docLength: number): string {
  const names = new Set(["FencedCode", "CodeBlock", "InlineCode", "HTMLBlock"]);
  if (pos < 0 || pos > docLength) return "unknown";
  const covered = tree.length === docLength ? pos <= docLength : pos < tree.length;
  if (!covered) return "unknown";
  for (let node: Node | null = tree.resolveInner(pos, 0); node; node = node.parent) if (names.has(node.name)) return "inside";
  return "outside";
}

// a4：containers.ts itemContentColumn。
function OLD_itemContentColumn(doc: Text, item: Node): number {
  const mark = item.getChild("ListMark");
  if (!mark) return 0;
  const line = doc.lineAt(mark.from);
  const text = line.text;
  let col = 0;
  for (let i = 0; i < mark.to - line.from; i++) col += text[i] === "\t" ? 4 - (col % 4) : 1;
  const markEnd = col;
  let i = mark.to - line.from;
  while (i < text.length && (text[i] === " " || text[i] === "\t")) {
    col += text[i] === "\t" ? 4 - (col % 4) : 1;
    i++;
  }
  if (i >= text.length || col - markEnd > 4) return markEnd + 1;
  return col;
}

// a7：mermaid.ts isMermaidDiagram 的 info 判定 / editor.ts blockWidgetBoundaries 的 info 判定。
function OLD_isMermaidInfo(doc: Text, node: Node): boolean {
  const info = node.getChild("CodeInfo");
  return info !== null && doc.sliceString(info.from, info.to).trim() === "mermaid";
}

// C2 + a11：block-geometry.ts classifyBoundary（正则版）。
const OLD_MARKER_RE = /^[ \t>]*(?:[-+*]|\d{1,9}[.)])(?:$|[ \t])/;
const OLD_ATX_RE = /^ {0,3}(#{1,6})(?:[ \t]|$)/;
function OLD_ancestors(tree: Tree, line: Line): Node[] {
  const offset = line.text.search(/\S/);
  const result: Node[] = [];
  for (let node: Node | null = tree.resolveInner(line.from + Math.max(offset, 0), 1); node; node = node.parent) result.push(node);
  return result;
}
function OLD_classify(tree: Tree, line: Line): { kind: string; headingLevel?: number } {
  if (!line.text.trim()) return { kind: "blank" };
  const chain = OLD_ancestors(tree, line);
  const has = (...names: string[]) => chain.some((node) => names.includes(node.name));
  if (has("FencedCode", "CodeBlock", "HTMLBlock", "Table")) return { kind: "code/table" };
  const heading = OLD_ATX_RE.exec(line.text);
  if (heading) return { kind: "heading", headingLevel: heading[1].length };
  if (has("HorizontalRule")) return { kind: "hr" };
  const marker = OLD_MARKER_RE.test(line.text);
  if (!marker && /^[ \t>]*>/.test(line.text)) return { kind: "quote" };
  if (marker) return { kind: "list-item" };
  return { kind: "text" };
}

// ---------------------------------------------------------------------------
// 对拍
// ---------------------------------------------------------------------------

const sameNode = (a: Node | null, b: Node | null) => (a === null) === (b === null) && (a === null || (a.from === b!.from && a.to === b!.to && a.name === b!.name));

test("a3 / a2：行文本级函数与旧实现逐行同值（tab 列、`>` 计数、前缀终点、续行缩进、隐藏空白段、编号兜底）", () => {
  const r = rng(11);
  const alphabet = [" ", "\t", ">", "a", "-", "1", ".", ")", "#"];
  let checked = 0;
  for (let i = 0; i < 40000; i++) {
    const len = Math.floor(r() * 12);
    let text = "";
    for (let j = 0; j < len; j++) text += alphabet[Math.floor(r() * alphabet.length)];
    assert.equal(columnSpan(text), OLD_sourceColumns(text), JSON.stringify(text));
    assert.equal(columnAt(text, text.length), OLD_sourceColumns(text), JSON.stringify(text));
    assert.equal(lineQuoteDepth(text), OLD_quoteMarkCount(text), JSON.stringify(text));
    assert.equal(quotePrefixEnd(text), OLD_linePrefixEnd(text), JSON.stringify(text));
    const off = OLD_containerBlockOffset(text);
    assert.equal(off < 0, quotePrefixEnd(text) >= text.length, JSON.stringify(text));
    if (off >= 0) assert.equal(quotePrefixEnd(text), off, JSON.stringify(text));
    assert.equal(indentColumnsAfterQuotePrefix(text), OLD_indentAfterQuotePrefix(text), JSON.stringify(text));
    assert.deepEqual(quotePrefixIndentRuns(text, false), OLD_quotePrefixIndent(text, false), JSON.stringify(text));
    assert.deepEqual(quotePrefixIndentRuns(text, true), OLD_quotePrefixIndent(text, true), JSON.stringify(text));
    assert.deepEqual(NEW_markerDigitsInLine(text), OLD_markerDigitsInLine(text), JSON.stringify(text));
    // selection-shape.ts isBlankLine 的旧正则。
    assert.equal(quotePrefixEnd(text) === text.length, /^[ \t>]*$/.test(text), JSON.stringify(text));
    checked++;
  }
  assert.ok(checked === 40000);
});

test("a1：命名集合的成员与各调用点收拢前的字面集合逐一相同", () => {
  const eq = (a: ReadonlySet<string>, b: string[]) => assert.deepEqual([...a].sort(), [...b].sort());
  eq(CODE_BLOCK_NODES, ["FencedCode", "CodeBlock"]);
  eq(CODE_CONTEXT_NODES, ["FencedCode", "CodeBlock", "InlineCode", "HTMLBlock"]);
  eq(OPAQUE_BLOCK_NODES, ["FencedCode", "CodeBlock", "Table", "HTMLBlock"]);
  eq(LIST_LINE_STOP_NODES, ["FencedCode", "CodeBlock", "HTMLBlock", "Table", "Blockquote"]);
  eq(CONTAINER_BLOCK_NODES, [...OLD_CONTAINER_BLOCK_NODES]);
  // setext 旧写法：SetextHeading1 + name.startsWith("ATXHeading") + 四种块 + Document（Document 是根，走到它与走完等价）。
  eq(SETEXT_STOP_NODES, ["SetextHeading1", "ATXHeading1", "ATXHeading2", "ATXHeading3", "ATXHeading4", "ATXHeading5", "ATXHeading6", "FencedCode", "CodeBlock", "HTMLBlock", "Table"]);
});

test("a1 / a2 / a4 / a7 / a9：读树判定在生成文档的每一行 / 每一位置上与旧实现同值", () => {
  const counts = { docs: 0, lines: 0, positions: 0, items: 0, listLines: 0, shields: 0, containerBlock: 0, mermaid: 0, codeInside: 0, enterItems: 0 };
  for (const { doc, tree } of docs(7)) {
    counts.docs++;
    const state = EditorState.create({ doc });
    for (const line of linesOf(doc)) {
      counts.lines++;
      const a = OLD_listLineInfo(tree, doc, line);
      const b = listLineInfo(tree, doc, line);
      assert.equal(b.offset, a.offset);
      assert.ok(sameNode(b.item, a.item), JSON.stringify(line.text));
      assert.equal(b.first, a.first);
      assert.equal(b.rendered, a.rendered);
      if (a.item) counts.listLines++;
      const oldShield = OLD_setextShield(tree, line);
      const newShield = listLineRender(tree, doc, line, true).shield;
      assert.deepEqual(newShield, oldShield, JSON.stringify(doc.toString()));
      if (oldShield) counts.shields++;
      const cb = OLD_isContainerBlockLine(tree, line);
      assert.equal(isContainerBlockLine(state, tree, line), cb, JSON.stringify(line.text));
      if (cb) counts.containerBlock++;
      // list-indent.ts listItemForLine 的锚点与方向。
      const anchor = Math.min(line.from + quotePrefixEnd(line.text), line.to);
      const side = anchor === line.to ? -1 : 1;
      assert.ok(sameNode(listItemAt(tree, anchor, side), OLD_reindentListItemAt(tree, anchor, side)));
    }
    for (let pos = 0; pos <= doc.length; pos++) {
      counts.positions++;
      const e = OLD_enterListItemAt(tree, pos);
      if (e) counts.enterItems++;
      assert.ok(sameNode(listItemAt(tree, pos), e), `enter-indent listItemAt @${pos} ${JSON.stringify(doc.toString())}`);
      assert.ok(sameNode(listItemAt(tree, pos), OLD_reindentListItemAt(tree, pos)));
      const cc = OLD_codeContextAt(tree, pos, doc.length);
      assert.equal(codeContextAt(tree, pos, doc.length), cc);
      if (cc === "inside") counts.codeInside++;
    }
    tree.iterate({
      enter(ref) {
        if (ref.name === "ListItem") {
          counts.items++;
          assert.equal(commonMarkItemContentColumn(doc, ref.node), OLD_itemContentColumn(doc, ref.node));
        }
        if (ref.name === "FencedCode") {
          const m = OLD_isMermaidInfo(doc, ref.node);
          assert.equal(isMermaidFence(doc, ref.node), m);
          if (m) counts.mermaid++;
        }
      },
    });
  }
  // 防空真：分布里每一类判定都要真的出现过。
  for (const [key, value] of Object.entries(counts)) assert.ok(value > (key === "shields" ? 10 : 50), `${key} 只出现 ${value} 次，生成器覆盖不足`);
});

// a6（mathSpansInWindow）不再与收拢前的手切窗口对拍：手切窗口在 >4KB 的 `$$` 块旁会切进公式中间、
// 配对错位（评审 r1 (6) 复现的既有缺陷）。窗口版的合同改为「与全文扫描一致」，属性测试在
// tests/unit/math-window-spans.test.ts（docs/specs/editor-caret.md C7）。

// C2 的解释谓词：旧正则判不出、语法树认定的 ATX 标题——标题行首字符前有 4 列以上缩进、嵌在列表项里
// （CommonMark 的列表项内容列可以超过 3）。这是冲突 C2 要修的那一类，差异是有意的。
function headingInsideListItemBeyondThreeSpaces(tree: Tree, line: Line): boolean {
  const chain = OLD_ancestors(tree, line);
  return chain.some((n) => /^ATXHeading[1-6]$/.test(n.name)) && chain.some((n) => n.name === "ListItem") && !OLD_ATX_RE.test(line.text);
}

test("C2：纵向几何读树后，padding 与旧正则版逐行同值，差异只在「列表项里缩进 ≥4 的 ATX 标题」", () => {
  const diffs = { heading: 0, kindOnly: new Map<string, number>() };
  let headings = 0;
  for (const { src, doc, tree } of docs(5)) {
    const shapes = lineShapes(doc, tree, 0, doc.length, null);
    for (const line of linesOf(doc)) {
      const now = shapes.get(line.from)!;
      const old = OLD_classify(tree, line);
      if (now.kind === "heading") headings++;
      if (old.kind === "heading" || now.kind === "heading") {
        if (old.kind === now.kind && old.headingLevel === now.headingLevel) continue;
        assert.ok(old.kind !== "heading" && headingInsideListItemBeyondThreeSpaces(tree, line), `标题判定的差异落不进 C2 解释：${JSON.stringify(src)} 第 ${line.number} 行（旧 ${JSON.stringify(old)} / 新 ${JSON.stringify(now)}）`);
        diffs.heading++;
        continue;
      }
      // 非标题行：padding 恒 0（合同「块边界纵向几何的源码同步稳定性」），只有类别标签可能不同。
      assert.equal(now.top, 0);
      assert.equal(now.bottom, 0);
      if (old.kind !== now.kind) {
        const key = `${old.kind}→${now.kind}`;
        diffs.kindOnly.set(key, (diffs.kindOnly.get(key) ?? 0) + 1);
      }
    }
  }
  assert.ok(headings > 100, `标题行只出现 ${headings} 次`);
  assert.ok(diffs.heading > 0, "分布里没有 C2 那一类输入：生成器覆盖不足（反向必红的前提）");
  // 类别标签的改判只允许下列几种（都不影响 padding）：
  //   list-item→text / list-item→quote：行文本像 marker、树不认（段落里的 `10. b`、`-` 后无空白接正文等）；
  //   text→quote：lazy 续行（无 `>` 的行仍在 Blockquote 里）；quote→list-item：引用里的列表项首行（旧正则因 marker 先判 list-item 只在无 `>` 时成立）；
  //   quote→text / text→list-item / quote→code/table 等：树与行首文本形状不一致的其余情形，同样只换标签。
  const allowed = new Set(["list-item→text", "list-item→quote", "text→quote", "quote→list-item", "quote→text", "text→list-item", "list-item→code/table", "quote→code/table", "text→code/table", "hr→list-item", "list-item→hr"]);
  for (const key of diffs.kindOnly.keys()) assert.ok(allowed.has(key), `未解释的类别改判 ${key}`);
});
// ---------------------------------------------------------------------------
// a8 grid 表 = 矩形且未降级（change 无，纯重构：同 unify-container-predicates 先例）
// 冻结的旧实现：收拢前 7 处手写（editor.ts ×2、livePreview.ts ×3、cell-geometry.ts ×2）的 4 种写法。
// ---------------------------------------------------------------------------
type GridFields = Pick<TableModel, "rectangular" | "degraded">;
const OLD_GRID: Record<string, (t: GridFields) => boolean> = {
  // editor.ts ×2、livePreview.ts tableWrappers、cell-geometry.ts 的 full 复核、livePreview 块复制范围
  rectAndNotDegraded: (t) => t.rectangular && !t.degraded,
  // livePreview.ts 动作钮群：`if (table.degraded || !table.rectangular) continue` 的补集
  notSkipped: (t) => !(t.degraded || !t.rectangular),
  // cell-geometry.ts 候选筛选：`if (!c.rectangular || c.degraded) continue` 的补集
  notSkipped2: (t) => !(!t.rectangular || t.degraded),
  // table.ts fullscreenTableAt
  fullscreen: (t) => t.rectangular && !t.degraded,
  // livePreview.ts 原只判 degraded 的站点（:883、:1099、:1222 的取反；因 degraded 已含 !rectangular，与上面等价）
  notDegradedOnly: (t) => !t.degraded,
  // :1194 的 `!table.degraded || …` 跳过条件、:1216 的 `if (table.degraded) return true`：新写法是 !isGridTable 的取反
  degradedOnlyNegated: (t) => !t.degraded,
};
/** 旧「只判 degraded」站点在 undefined 表上的答案（`!table || table.degraded`、inline-render-state 的 `?.degraded === true`）。 */
const OLD_MISSING_OR_DEGRADED = (t: GridFields | undefined): boolean => !t || t.degraded;
const NEW_MISSING_OR_DEGRADED = (t: GridFields | undefined): boolean => !t || !isGridTable(t);
const OLD_INLINE_DEGRADED = (t: GridFields | undefined): boolean => t?.degraded === true;
const NEW_INLINE_DEGRADED = (t: GridFields | undefined): boolean => t !== undefined && !isGridTable(t);

test("a8 等价：可达布尔组合上新函数与全部旧写法逐位一致", () => {
  let n = 0;
  for (const rectangular of [true, false]) for (const degraded of [true, false]) {
    if (!rectangular && !degraded) continue; // 不可达：findTables 保证 degraded = !rectangular || oversize
    const t = { rectangular, degraded };
    for (const [name, old] of Object.entries(OLD_GRID)) {
      assert.equal(isGridTable(t), old(t), name + " @ " + JSON.stringify(t));
      n++;
    }
  }
  assert.equal(n, 18);
  for (const t of [undefined, { rectangular: true, degraded: false }, { rectangular: false, degraded: true }, { rectangular: true, degraded: true }]) {
    assert.equal(NEW_MISSING_OR_DEGRADED(t), OLD_MISSING_OR_DEGRADED(t), JSON.stringify(t));
    assert.equal(NEW_INLINE_DEGRADED(t), OLD_INLINE_DEGRADED(t), JSON.stringify(t));
  }
});

test("a8 等价：生成文档里 findTables 产出的每张表上零差异", () => {
  const TABLE_LINES = ["| a | b |", "|---|---|", "| 1 | 2 |", "| 1 |", "| 1 | 2 | 3 |", "a | b", "--|--", "|", "text", "", "> | a |", "- | a | b |", "| a | b |  ", "|:-:|--:|"];
  const r = rng(0xa8);
  let tables = 0, grid = 0, nonGrid = 0, mismatch = 0;
  const states = { gridOk: 0, nonRectangular: 0, oversize: 0 };
  for (let i = 0; i < 4000; i++) {
    const nLines = 1 + Math.floor(r() * 10);
    const lines: string[] = [];
    for (let k = 0; k < nLines; k++) lines.push(TABLE_LINES[Math.floor(r() * TABLE_LINES.length)]);
    // 列数一致、超 64 KiB：矩形但 oversize 降级（degraded = !rectangular || oversize 的第二条腿）
    if (r() < 0.05) {
      const wide = " " + "z".repeat(40000) + " ";
      lines.push("", "|" + wide + "|", "|---|", "|" + wide + "|");
    }
    const src = lines.join("\n");
    const tree = parser.parse(src);
    for (const tb of findTables((s, e) => src.slice(s, e), src.length, tree)) {
      tables++;
      const g = isGridTable(tb);
      g ? grid++ : nonGrid++;
      if (tb.rectangular && !tb.degraded) states.gridOk++;
      else if (!tb.rectangular) states.nonRectangular++;
      else states.oversize++;
      for (const old of Object.values(OLD_GRID)) if (old(tb) !== g) mismatch++;
      if (NEW_MISSING_OR_DEGRADED(tb) !== OLD_MISSING_OR_DEGRADED(tb) || NEW_INLINE_DEGRADED(tb) !== OLD_INLINE_DEGRADED(tb)) mismatch++;
    }
  }
  assert.equal(mismatch, 0);
  assert.ok(states.gridOk > 0 && states.nonRectangular > 0 && states.oversize > 0, "三种可达状态都要出现：" + JSON.stringify(states));
  assert.ok(grid > 100 && nonGrid > 100, "分布须同时覆盖两侧：grid=" + grid + " 非grid=" + nonGrid);
  console.log("a8 对拍：tables=" + tables + " grid=" + grid + " 非grid=" + nonGrid + " 差异=" + mismatch + " 状态=" + JSON.stringify(states));
});
