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
import { columnAt } from "../../src/indent-columns.ts";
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
