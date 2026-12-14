// 列表 TAB 写入偏移按 CommonMark 内容列（change fix-list-tab-offset-dec14）的属性测试。
//
// 不变量（docs/process/rendering-defect-contract-first.md 口径）：Tab 后被缩进的项 SHALL 成为上一项的子项
//（解析树 ListItem 父子关系），且缩进写入不越过 CommonMark 内容列 + 3（不变成缩进代码块）。
// 对称性：紧接着 SHIFT+TAB SHALL 逐字节还原。
// 输入分布：marker 种类（- * + 1. 1) 任务框）× marker 后空白（1–7 个空格、tab、空格 + tab 混合）
// × 嵌套深度（0–2）× 引用前缀有无。全组合穷举，不抽样。判父子只读解析树，不读文本。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { syntaxTree } from "@codemirror/language";
import { listIndentChange } from "../../src/list-indent.ts";
import { commonMarkItemContentColumn } from "../../src/preview/containers.ts";
import { columnAt, columnSpan } from "../../src/indent-columns.ts";
import { completeTree } from "./syntax-tree.ts";

const MD = [markdown({ base: markdownLanguage, extensions: [GFM] })];

// [上一项 marker, 同级下一项 marker]
const MARKERS: [string, string][] = [["-", "-"], ["*", "*"], ["+", "+"], ["1.", "2."], ["1)", "2)"], ["- [ ]", "- [x]"]];
const GAPS = [" ", "  ", "   ", "    ", "     ", "      ", "       ", "\t", " \t", "\t ", "  \t"];
const DEPTHS = [0, 1, 2];
const QUOTES = ["", "> "];

type Node = ReturnType<typeof syntaxTree>["topNode"];

function itemOnLine(state: EditorState, lineNo: number): Node | null {
  const line = state.doc.line(lineNo);
  let found: Node | null = null;
  syntaxTree(state).iterate({
    from: line.from,
    to: line.to,
    enter: (ref) => {
      if (ref.name !== "ListMark") return;
      if (state.doc.lineAt(ref.from).number === lineNo && ref.node.parent?.name === "ListItem") found = ref.node.parent;
    },
  });
  return found;
}

function parentItem(item: Node): Node | null {
  for (let n = item.parent?.parent ?? null; n; n = n.parent) if (n.name === "ListItem") return n;
  return null;
}

function build(quote: string, depth: number, marker: string, next: string, gap: string): { doc: string; line: number } {
  const out: string[] = [];
  let indent = "";
  for (let d = 0; d < depth; d++) {
    out.push(quote + indent + "- x" + d);
    indent += "  ";
  }
  out.push(quote + indent + marker + gap + "a");
  out.push(quote + indent + next + " b");
  return { doc: out.join("\n"), line: out.length };
}

function state(doc: string, lineNo: number): EditorState {
  const base = completeTree(EditorState.create({ doc, extensions: MD }));
  const line = base.doc.line(lineNo);
  return base.update({ selection: EditorSelection.cursor(line.to) }).state;
}

test("TAB 后的项成为上一项的子项、写入不越过内容列 + 3；SHIFT+TAB 逐字节还原（全组合）", () => {
  const failures: string[] = [];
  let cases = 0;
  for (const quote of QUOTES) for (const depth of DEPTHS) for (const [marker, next] of MARKERS) for (const gap of GAPS) {
    const { doc, line } = build(quote, depth, marker, next, gap);
    const before = state(doc, line);
    const prev = itemOnLine(before, line - 1);
    const cur = itemOnLine(before, line);
    // 前置条件：两项在原文里是同级（同一父项）；不成立的输入不属于本不变量的定义域。
    if (!prev || !cur || prev.parent?.from !== cur.parent?.from) continue;
    cases++;
    const label = JSON.stringify(doc);
    const edit = listIndentChange(before, "indent");
    if (!edit) { failures.push(label + " TAB 无操作"); continue; }
    const after = completeTree(before.update({ changes: edit.changes }).state);
    const p2 = itemOnLine(after, line - 1);
    const c2 = itemOnLine(after, line);
    const parent = c2 ? parentItem(c2) : null;
    if (!p2 || !c2 || !parent || parent.from !== p2.from) { failures.push(label + " TAB 后不是上一项的子项 → " + JSON.stringify(after.doc.toString())); continue; }
    const markCol = columnAt(after.doc.line(line).text, c2.getChild("ListMark")!.from - after.doc.line(line).from);
    const limit = commonMarkItemContentColumn(after.doc, p2) + 3;
    if (markCol > limit) failures.push(label + " marker 列 " + markCol + " 越过内容列 + 3 = " + limit);
    const back = listIndentChange(state(after.doc.toString(), line), "outdent");
    const restored = back ? after.update({ changes: back.changes }).state.doc.toString() : null;
    if (restored !== doc) failures.push(label + " SHIFT+TAB 未还原 → " + JSON.stringify(restored));
  }
  assert.ok(cases >= 300, "定义域内用例数 " + cases);
  assert.deepEqual(failures, [], failures.length + " / " + cases + " 条违反不变量");
});

test("评审复现两例（修订前后对照）", () => {
  const tab = (doc: string): string => {
    const s = state(doc, 2);
    const edit = listIndentChange(s, "indent")!;
    return s.update({ changes: edit.changes }).state.doc.toString();
  };
  // 修订前：7 个空格，`- b` 成为缩进代码块。
  assert.equal(tab("-      a\n- b"), "-      a\n  - b");
  // 修订前：1 个空格，两项仍同级。
  assert.equal(tab("-\ta\n- b"), "-\ta\n    - b");
});

// ---- 评审 r1（P2-1 / P3-1）补的两维：行首缩进含 tab（含空格 + tab 混合）与续行 ----
// 不变量：TAB 后被缩进的项 SHALL 成为上一项的子项，续行仍属于它；紧接着 SHIFT+TAB SHALL 回到原结构
//（每行所属 ListItem 链与是否缩进代码块相同，忽略编号），被移动项的 marker 列回到原列。

const LEADS = ["  ", " \t", "\t", "\t ", "  \t", "   "];
const CONTS = [null, "  ", "\t", "    ", " \t", "\t  "];

/** 每行的结构签名：行首结构前缀之后第一个字符所在的 ListItem 链（以项首行号记）+ 是否在缩进代码块里。 */
function structure(s: EditorState): string {
  const out: string[] = [];
  for (let n = 1; n <= s.doc.lines; n++) {
    const line = s.doc.line(n);
    const k = line.text.search(/[^ \t>]/);
    if (k < 0) { out.push("_"); continue; }
    const chain: number[] = [];
    let code = false;
    for (let x: Node | null = syntaxTree(s).resolveInner(line.from + k, 1); x; x = x.parent) {
      if (x.name === "ListItem") chain.push(s.doc.lineAt(x.from).number);
      if (x.name === "CodeBlock") code = true;
    }
    out.push((code ? "CB" : "") + chain.join(","));
  }
  return out.join("|");
}

function ranged(doc: string, fromLine: number, toLine: number): EditorState {
  const base = completeTree(EditorState.create({ doc, extensions: MD }));
  return base.update({ selection: EditorSelection.range(base.doc.line(fromLine).from + 1, base.doc.line(toLine).to) }).state;
}

function markCol(s: EditorState, lineNo: number): number {
  const item = itemOnLine(s, lineNo)!;
  const line = s.doc.line(lineNo);
  return columnAt(line.text, item.getChild("ListMark")!.from - line.from);
}


/** 行首结构前缀之后、正文之前的空白段（含起始列）：依次跳过 marker 与任务框，收集其后的空白段。 */
function prefixRuns(text: string): { run: string; col: number }[] {
  let pos = text.search(/[^ \t>]/);
  if (pos < 0) return [];
  const runs: { run: string; col: number }[] = [];
  for (;;) {
    const hit = /^(?:[-+*]|\d{1,9}[.)]|\[[ xX]\])(?=[ \t]|$)/.exec(text.slice(pos));
    if (!hit) return runs;
    pos += hit[0].length;
    const ws = /^[ \t]*/.exec(text.slice(pos))![0];
    if (ws) runs.push({ run: ws, col: columnAt(text, pos) });
    pos += ws.length;
  }
}

/** 列保持的另一半（评审 r1 P3-1）：移动前后展开宽度不变的空白段 SHALL 逐字节不变（MUST NOT 无谓把 tab 改成空格）。 */
function unchangedRunsKept(before: string, after: string): boolean {
  const a = prefixRuns(before);
  const b = prefixRuns(after);
  if (a.length !== b.length) return false;
  return a.every((x, i) => columnSpan(x.run, x.col) !== columnSpan(x.run, b[i].col) || x.run === b[i].run);
}

test("行首缩进含 tab × 续行：TAB 成子项、续行随项，SHIFT+TAB 回到原结构与原 marker 列（全组合）", () => {
  const failures: string[] = [];
  let cases = 0;
  for (const quote of QUOTES) for (const [marker, next] of MARKERS) for (const gap of GAPS) for (const lead of LEADS) for (const cont of CONTS) for (const bGap of [" ", "\t", " \t"]) {
    // bGap：被缩进项 b 的 marker 后空白（评审 r1-delta P3-2：含 tab 时续行跟随才可观测）。
    const lines = [quote + "- x0", quote + lead + marker + gap + "a", quote + lead + next + bGap + "b"];
    if (cont !== null) lines.push(quote + lead + cont + "c");
    const doc = lines.join("\n");
    const last = lines.length;
    const s0 = ranged(doc, 3, last);
    const prev = itemOnLine(s0, 2);
    const cur = itemOnLine(s0, 3);
    if (!prev || !cur || prev.parent?.from !== cur.parent?.from) continue;
    const sig0 = structure(s0);
    if (cont !== null && sig0.split("|")[3] !== sig0.split("|")[2]) continue; // 续行原本不属于 b：不在定义域
    cases++;
    const label = JSON.stringify(doc);
    const edit = listIndentChange(s0, "indent");
    if (!edit) { failures.push(label + " TAB 无操作"); continue; }
    const s1 = completeTree(s0.update({ changes: edit.changes }).state);
    const c1 = itemOnLine(s1, 3);
    const p1 = itemOnLine(s1, 2);
    const parent = c1 ? parentItem(c1) : null;
    if (!c1 || !p1 || !parent || parent.from !== p1.from) { failures.push(label + " TAB 后不是上一项的子项 → " + JSON.stringify(s1.doc.toString())); continue; }
    // 列保持（change tab-shift-preserves-columns-dec14）：b 的「marker 列到内容列」宽度 SHALL 不变（marker 后 tab
    // 的展开宽度会变时重写为等宽空格；此前这一类不在定义域里）。
    const width = (s: EditorState, n: number): number => commonMarkItemContentColumn(s.doc, itemOnLine(s, n)!) - markCol(s, n);
    if (width(s1, 3) !== width(s0, 3)) failures.push(label + " TAB 后 b 的 marker 到内容列宽度变了 → " + JSON.stringify(s1.doc.toString()));
    if (!unchangedRunsKept(s0.doc.line(3).text, s1.doc.line(3).text)) failures.push(label + " TAB 后宽度不变的空白段被改写 → " + JSON.stringify(s1.doc.toString()));
    const sig1 = structure(s1).split("|");
    if (cont !== null && sig1[3] !== sig1[2]) failures.push(label + " TAB 后续行脱离 b → " + JSON.stringify(s1.doc.toString()));
    const back = listIndentChange(ranged(s1.doc.toString(), 3, last), "outdent");
    const s2 = back ? completeTree(s1.update({ changes: back.changes }).state) : s1;
    if (!unchangedRunsKept(s1.doc.line(3).text, s2.doc.line(3).text)) failures.push(label + " SHIFT+TAB 后宽度不变的空白段被改写 → " + JSON.stringify(s2.doc.toString()));
    if (structure(s2) !== sig0) failures.push(label + " SHIFT+TAB 未回到原结构 → " + JSON.stringify(s2.doc.toString()));
    else if (markCol(s2, 3) !== markCol(s0, 3)) failures.push(label + " SHIFT+TAB 后 marker 列 " + markCol(s2, 3) + " ≠ 原列 " + markCol(s0, 3));
    // 评审 r1-delta P3-2：marker 后是 tab、续行与 marker 行同在选区时，续行 SHALL 跟随 marker 的实际位移——
    // TAB → SHIFT+TAB 后续行回到原列（按内容列宽走时，tab 在移动前后展开宽度不同，回不到原列）。
    else if (cont !== null && columnAt(s2.doc.line(4).text, s2.doc.line(4).text.search(/[^ \t>]/)) !== columnAt(s0.doc.line(4).text, s0.doc.line(4).text.search(/[^ \t>]/))) failures.push(label + " SHIFT+TAB 后续行列 " + columnAt(s2.doc.line(4).text, s2.doc.line(4).text.search(/[^ \t>]/)) + " ≠ 原列 " + columnAt(s0.doc.line(4).text, s0.doc.line(4).text.search(/[^ \t>]/)) + " → " + JSON.stringify(s2.doc.toString()));
  }
  assert.ok(cases >= 1000, "定义域内用例数 " + cases);
  assert.deepEqual(failures, [], failures.length + " / " + cases + " 条违反不变量");
});

test("评审 r1 定点：SHIFT+TAB 按列删到目标列，不按字节截", () => {
  const out = (doc: string, from: number, to: number): string => {
    const s = ranged(doc, from, to);
    return s.update({ changes: listIndentChange(s, "outdent")!.changes }).state.doc.toString();
  };
  // 修订前（按字节）：删掉 ` \t` 共 4 列，c 跳到顶层。
  assert.equal(out("- a\n  - b\n \t- c", 3, 3), "- a\n  - b\n  - c");
  // 续行跟随 marker 的实际位移（2 列）；修订前（按字节）整段前缀被清空到第 0 列。marker 后的 tab 左移后会变宽
  //（从 3 列变成 1 列），按列保持重写为等宽的 3 个空格（change tab-shift-preserves-columns-dec14）。
  assert.equal(out("  - a\n    -\tb\n\t  c", 2, 3), "  - a\n  -   b\n\tc");
});

// SHIFT+TAB 直接作用于行首含 tab 的子项（不经 TAB 生成）：子项 SHALL 恰好回到父项的同级（同一父 ListItem），
// marker 列 = 父项 marker 列，续行仍随项。删除按列计，不按字节截（评审 r1 P2-1 的反向必红即此条）。
const CHILD_LEADS = ["\t", " \t", "  \t", "\t ", "\t  ", " \t ", "    ", "      "];
test("SHIFT+TAB：行首含 tab 的子项回到父项同级、marker 列对齐父项（全组合）", () => {
  const failures: string[] = [];
  let cases = 0;
  for (const quote of QUOTES) for (const [marker, next] of MARKERS) for (const gap of GAPS) for (const childLead of CHILD_LEADS) for (const cont of CONTS) {
    for (const parentLead of ["", "  "]) {
      const lines = [quote + "- x0", quote + parentLead + marker + gap + "a", quote + parentLead + childLead + next + " b"];
      if (cont !== null) lines.push(quote + parentLead + childLead + cont + "c");
      const doc = lines.join("\n");
      const s0 = ranged(doc, 3, lines.length);
      const a = itemOnLine(s0, 2);
      const b = itemOnLine(s0, 3);
      if (!a || !b || parentItem(b)?.from !== a.from) continue; // b 原本须是 a 的子项
      const sig0 = structure(s0).split("|");
      if (cont !== null && sig0[3] !== sig0[2]) continue;
      cases++;
      const label = JSON.stringify(doc);
      const edit = listIndentChange(s0, "outdent");
      if (!edit) { failures.push(label + " SHIFT+TAB 无操作"); continue; }
      const s1 = completeTree(s0.update({ changes: edit.changes }).state);
      const a1 = itemOnLine(s1, 2);
      const b1 = itemOnLine(s1, 3);
      if (!a1 || !b1 || parentItem(b1)?.from !== parentItem(a1)?.from || b1.from === a1.from) { failures.push(label + " 未回到父项同级 → " + JSON.stringify(s1.doc.toString())); continue; }
      if (markCol(s1, 3) !== markCol(s1, 2)) failures.push(label + " marker 列 " + markCol(s1, 3) + " ≠ 父项列 " + markCol(s1, 2));
      const sig1 = structure(s1).split("|");
      if (cont !== null && sig1[3] !== sig1[2]) failures.push(label + " 续行脱离 b → " + JSON.stringify(s1.doc.toString()));
    }
  }
  assert.ok(cases >= 500, "定义域内用例数 " + cases);
  assert.deepEqual(failures, [], failures.length + " / " + cases + " 条违反不变量");
});
