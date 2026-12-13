// 守门单元层：列表结构的显示与按键都只读语法树（ADR 0012「编辑层只显露、不预演」；合同
// docs/specs/lists.md S1–S4，change retire-bare-marker-editing-state）。
//
// 本文件取代两份旧测试：tests/unit/bare-marker-block.test.ts（钉住已撤销的裸 marker 编辑态与 B4
// 整块降级）与起草期的 tests/unit/bare-marker-true-continuation-dec13.test.ts（复现「列表项里
// c ≥ 1 的 marker 形段落行渲染按段落、命令按裸 marker」的 482 / 578 行分叉）。复现读数与骨架的反向
// 必红留在 .local/missions/fix-bare-marker-true-continuation-dec13/。
//
// 分布：父行（无 / 段落 / - · * · 1. · 10. · 任务项）× 中间行（紧邻 / 缩进恰为 W 的真续行 / 空行 /
// 上一行是同缩进有序 marker 文本）× 有无引用前缀 × 本行 marker（- + * 1. 2. 1) 9) 10. 与行尾无空格 1.）
// × 空项 / 带正文 × 行首空白列数 c ∈ 0..W+1 × 选区（本行每个字符边界，以及不在本行）。
//
// 期望值由只读 lezer 节点的独立模型算出（modelOf），不调用生产判定。断言：
//   G1 显示不越过树：项首行判定（info.first）只出现在模型判为 ListItem 首行的行；hidden 区间是
//      模型给出的语法字符段（项首行：行首 → ListMark / 任务框之后的空白末；引用内续行：容器前缀；
//      setext 候选：- 段），非结构行上 hidden 不覆盖 marker 形文本。
//   G2 结构与光标无关：同一行在全部选区下的 info 相同；随选区变化的只有 S1（活动无空格真空项）与
//      setext 候选的源码隔离。
//   G3 按键同判：listContentStartAt / listHiddenRangeAt 只在 G1 允许的区间命中，非结构行上恒不命中。
//   F1-D（F1 对照的区分度）：真列表项首行上行尾 Enter 的结果与字母对照**必不同**，非结构行上必相同——证明「换成同长
//      字母」确实能区分「按列表分派」与「按普通文字」，F1 不是在两个恒等的输入上空转。沿革：撤销裸 marker 编辑态前这条
//      叫 I1「渲染与命令同判」（命令按裸行分派 ⟺ 编辑态按裸候选渲染）；撤销后不存在裸行分派，原语义随之消失，它实际
//      检验的就是 F1 对照的区分度，故改名（评审 r1 P3-5）。
//   F1 形态无关：非结构行上 Enter / Backspace 的事务（changes + 选区）与字母对照逐项相同；唯一例外是
//      lists.md 已知边界 8（上游续行的缩进启发式）：两侧只差新行插入的行首前缀（空白，引用内含 >）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { Extension, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { history, undo, deleteCharBackward } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage, deleteMarkupBackward } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import {
  lineTouchesSelection,
  listContentStartAt,
  listHiddenRangeAt,
  listLineInfo,
  listLineRender,
} from "../../src/preview/lists.ts";
import { enterWithAutoIndent } from "../../src/enter-indent.ts";
import { completeTree } from "./syntax-tree.ts";

const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];

function stateAt(doc: string, caret: number, extensions: Extension[] = MD): EditorState {
  return completeTree(EditorState.create({ doc, extensions, selection: EditorSelection.cursor(caret) }));
}

interface Outcome {
  handled: boolean;
  doc: string;
  head: number;
  changes: string;
  dispatches: number;
}

function run(command: (view: EditorView) => boolean, doc: string, caret: number, extensions: Extension[] = MD): Outcome {
  const state = stateAt(doc, caret, extensions);
  let next = state;
  let changes = "[]";
  let dispatches = 0;
  const view = {
    state,
    dispatch: (tr: Transaction) => {
      dispatches += 1;
      next = tr.state;
      changes = JSON.stringify(tr.changes.toJSON());
    },
  } as unknown as EditorView;
  const handled = command(view);
  return { handled, doc: next.doc.toString(), head: next.selection.main.head, changes, dispatches };
}

const enter = (view: EditorView) => enterWithAutoIndent(view, "md", true);
/** 生产 md 的 Backspace 链（keymap 里已没有应用自己的接管）：上游 deleteMarkupBackward → 字素删除。
 *  分布里只有 ASCII，`deleteCharBackward` 与应用的字素步长（M860）在这里等价。 */
const backspace = (view: EditorView) => deleteMarkupBackward(view) || deleteCharBackward(view);

// ---------------------------------------------------------------------------
// 输入分布
// ---------------------------------------------------------------------------

/** width = CommonMark 内容列 W（任务框属正文）；markupWidth = 上游续行命令认定的项标记宽（任务项含
 *  `[ ] `，见 lang-markdown getContext），已知边界 8 的「缩进不足」按它判。 */
const PARENTS: ReadonlyArray<{ text: string | null; width: number; markupWidth: number }> = [
  { text: null, width: 0, markupWidth: 0 },
  { text: "para", width: 0, markupWidth: 0 },
  { text: "- a", width: 2, markupWidth: 2 },
  { text: "* a", width: 2, markupWidth: 2 },
  { text: "1. a", width: 3, markupWidth: 3 },
  { text: "10. a", width: 4, markupWidth: 4 },
  { text: "- [ ] a", width: 2, markupWidth: 6 },
];
const GAPS = ["adjacent", "continuation", "blank", "ordered-above"] as const;
const QUOTES = ["", "> "] as const;
const MARKERS = ["-", "+", "*", "1.", "2.", "1)", "9)", "10.", "1.$"] as const;
const BODIES = ["", "x"] as const;

interface Fixture {
  name: string;
  doc: string;
  c: number;
  width: number;
  markupWidth: number;
  lineFrom: number;
  markerFrom: number;
  markerTo: number;
  contentFrom: number;
  spaced: boolean;
}

function* fixtures(): Generator<Fixture> {
  for (const quote of QUOTES) {
    for (const parent of PARENTS) {
      for (const gap of GAPS) {
        if (parent.text === null && gap !== "adjacent") continue;
        for (const raw of MARKERS) {
          const spaced = raw !== "1.$";
          const marker = spaced ? raw : "1.";
          for (const body of spaced ? BODIES : ([""] as const)) {
            for (let c = 0; c <= parent.width + 1; c += 1) {
              const lines: string[] = [];
              if (parent.text !== null) lines.push(quote + parent.text);
              if (gap === "continuation") lines.push(quote + " ".repeat(parent.width) + "b");
              if (gap === "blank") lines.push(quote.trimEnd());
              if (gap === "ordered-above") lines.push(quote + " ".repeat(c) + "7. y");
              const target = quote + " ".repeat(c) + marker + (spaced ? " " : "") + body;
              lines.push(target);
              const doc = lines.join("\n");
              const lineFrom = doc.length - target.length;
              const markerFrom = lineFrom + quote.length + c;
              const markerTo = markerFrom + marker.length;
              yield {
                name: JSON.stringify(doc),
                doc,
                c,
                width: parent.width,
                markupWidth: parent.markupWidth,
                lineFrom,
                markerFrom,
                markerTo,
                contentFrom: spaced ? markerTo + 1 : markerTo,
                spaced,
              };
            }
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 独立模型：只读 lezer 节点名与区间
// ---------------------------------------------------------------------------

type Kind = "item-first" | "non-structural" | "setext" | "other";

interface Model {
  kind: Kind;
  /** 项首行：行首 → ListMark（含任务框）之后全部空白的末位（隐藏区间的期望终点）。 */
  firstHiddenTo: number | null;
  /** 项首行是无空格真空有序项（S1 显露的候选）。 */
  revealable: boolean;
  /** 本行在某个列表项的段落里（项首在别的行）。 */
  inItemParagraph: boolean;
}

function modelOf(state: EditorState, fx: Fixture): Model {
  const tree = syntaxTree(state);
  const doc = state.doc;
  const line = doc.lineAt(fx.lineFrom);
  let mark: { from: number; to: number } | null = null;
  let taskTo: number | null = null;
  tree.iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (node.name === "ListMark" && node.from >= line.from && node.from <= line.to) mark = { from: node.from, to: node.to };
      if (node.name === "TaskMarker" && node.from >= line.from && node.from <= line.to) taskTo = node.to;
    },
  });
  let setext = false;
  let paragraph = false;
  let inItem = false;
  for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(fx.markerFrom, 1); node; node = node.parent) {
    if (node.name === "SetextHeading2" || node.name === "SetextHeading1") setext = true;
    if (node.name === "Paragraph" || node.name === "Task") paragraph = true;
    if (node.name === "ListItem") inItem = true;
  }
  if (mark !== null) {
    const m = mark as { from: number; to: number };
    let end = (taskTo as number | null) ?? m.to;
    while (end < line.to && /[ \t]/.test(doc.sliceString(end, end + 1))) end += 1;
    const text = doc.sliceString(m.from, m.to);
    const revealable = /^\d{1,9}[.)]$/.test(text) && (m.to >= line.to || !/[ \t]/.test(doc.sliceString(m.to, m.to + 1)));
    return { kind: "item-first", firstHiddenTo: end, revealable, inItemParagraph: false };
  }
  if (setext) return { kind: "setext", firstHiddenTo: null, revealable: false, inItemParagraph: false };
  if (paragraph) return { kind: "non-structural", firstHiddenTo: null, revealable: false, inItemParagraph: inItem };
  return { kind: "other", firstHiddenTo: null, revealable: false, inItemParagraph: false };
}

/** 引用内续行的容器前缀终点（每层 > 与其后空白之后）；不在引用里返回 null。 */
function quotePrefixEnd(text: string): number | null {
  const first = text.search(/\S/);
  if (first < 0 || text[first] !== ">") return null;
  let pos = first;
  while (text[pos] === ">") {
    pos += 1;
    while (pos < text.length && (text[pos] === " " || text[pos] === "\t")) pos += 1;
  }
  return pos;
}

/** 字母对照：marker 形文本换成同长普通字母。 */
function twin(fx: Fixture): string {
  return fx.doc.slice(0, fx.markerFrom) + "a".repeat(fx.markerTo - fx.markerFrom) + fx.doc.slice(fx.markerTo);
}

/** 只差新行插入的行首前缀（lists.md 已知边界 8）：ChangeSet.toJSON 的插入段是 [删除长度, ...插入行]，
 *  把第 2 行起每行开头的空白与引用 `>`（[ \t>]*）剥掉后比较。 */
function stripNewlineIndent(changes: string): string {
  const parts = JSON.parse(changes) as Array<number | [number, ...string[]]>;
  return JSON.stringify(parts.map((part) => (Array.isArray(part) ? [part[0], ...part.slice(1).map((text, i) => (i === 0 ? text : String(text).replace(/^[ \t>]*/, ""))) ] : part)));
}

interface Row {
  fx: Fixture;
  model: Model;
}

const ROWS: Row[] = [...fixtures()].map((fx) => ({ fx, model: modelOf(stateAt(fx.doc, 0), fx) }));

test("分布覆盖：每类归属都有样本，且含列表项内 c ≥ 1 / c = 0、引用内与列表项外的非结构行", () => {
  const counts = new Map<string, number>();
  for (const row of ROWS) counts.set(row.model.kind, (counts.get(row.model.kind) ?? 0) + 1);
  for (const kind of ["item-first", "non-structural", "setext"] as const) {
    assert.ok((counts.get(kind) ?? 0) > 0, "缺少「" + kind + "」样本：" + JSON.stringify([...counts]));
  }
  const ns = ROWS.filter((row) => row.model.kind === "non-structural");
  assert.ok(ns.some((row) => row.model.inItemParagraph && row.fx.c >= 1), "缺少列表项内 c ≥ 1 的非结构行");
  assert.ok(ns.some((row) => row.model.inItemParagraph && row.fx.c === 0), "缺少列表项内 c = 0 的非结构行");
  assert.ok(ns.some((row) => row.fx.doc.startsWith(">")), "缺少引用内的非结构行");
  assert.ok(ns.some((row) => !row.model.inItemParagraph), "缺少列表项外的非结构行");
  assert.ok(ROWS.length > 2000, "分布只有 " + ROWS.length + " 行");
});

function violationsG(row: Row): string[] {
  const { fx, model } = row;
  const out: string[] = [];
  const base = stateAt(fx.doc, 0);
  const line = base.doc.lineAt(fx.lineFrom);
  const positions: number[] = [];
  for (let pos = line.from; pos <= line.to; pos += 1) positions.push(pos);
  const infoKeys = new Set<string>();
  const hiddenKeys = new Set<string>();
  const quoteEnd = quotePrefixEnd(line.text);
  const check = (caret: number, onLine: boolean) => {
    const state = stateAt(fx.doc, caret);
    const tree = syntaxTree(state);
    const editing = lineTouchesSelection(state, line);
    if (editing !== onLine) out.push("门控：caret " + caret + " 的 lineTouchesSelection = " + editing);
    const render = listLineRender(tree, state.doc, line, editing);
    infoKeys.add(JSON.stringify({ item: render.info?.item ? [render.info.item.from, render.info.item.to] : null, first: render.info?.first ?? false }));
    const reveal = render.emptyMarkerReveal || render.shield !== null;
    if (!reveal) hiddenKeys.add(JSON.stringify(render.hidden));
    const first = render.info?.first ?? false;
    if (first !== (model.kind === "item-first")) out.push("G1：info.first " + first + " 与模型 " + model.kind + " 不符（caret " + caret + "）");
    if (render.emptyMarkerReveal && !(model.kind === "item-first" && model.revealable && editing)) out.push("G1：emptyMarkerReveal 出现在 S1 以外（caret " + caret + "）");
    if (render.shield !== null && !(model.kind === "setext" && editing)) out.push("G1：setext 隔离出现在 setext 候选编辑态以外（caret " + caret + "）");
    if (render.hidden !== null) {
      const h = render.hidden;
      if (model.kind === "item-first") {
        if (h.from !== line.from || h.to !== model.firstHiddenTo) out.push("G1：项首行 hidden " + JSON.stringify(h) + " ≠ [" + line.from + ", " + model.firstHiddenTo + "]");
      } else if (model.kind === "setext") {
        if (h.from !== line.from || h.to !== fx.contentFrom) out.push("G1：setext 隔离区间 " + JSON.stringify(h));
      } else if (model.kind === "non-structural") {
        if (quoteEnd === null || h.from !== line.from || h.to > fx.markerFrom) out.push("G1：非结构行 hidden " + JSON.stringify(h) + " 覆盖了 marker 形文本或不是容器前缀（caret " + caret + "）");
      } else {
        out.push("G1：" + model.kind + " 行出现 hidden " + JSON.stringify(h));
      }
    }
    for (const pos of positions) {
      const start = listContentStartAt(state, pos);
      const allowed =
        (model.kind === "item-first" && !render.emptyMarkerReveal && render.hidden !== null && pos === render.hidden.to) ||
        (model.kind === "setext" && pos === fx.contentFrom) ||
        // 引用 / callout 内的项内段落行：容器前缀与缩进隐藏、终点算内容起点（lists.md 已知边界 1，
        // 与同位置普通文字相同，不因 marker 形文本而变）。
        (model.kind === "non-structural" && model.inItemParagraph && quoteEnd !== null && render.hidden !== null && pos === render.hidden.to && render.hidden.to <= fx.markerFrom);
      if (start && !allowed) out.push("G3：listContentStartAt(" + pos + ") 命中 " + model.kind + " 行的非法位置（caret " + caret + "）");
      if (model.kind === "non-structural" && pos >= fx.markerFrom) {
        if (listHiddenRangeAt(state, pos, true) !== null || listHiddenRangeAt(state, pos, false) !== null) out.push("G3：非结构行 marker 段 pos " + pos + " 有原子步");
      }
    }
  };
  for (const caret of positions) check(caret, true);
  if (line.number > 1) check(0, false);
  if (infoKeys.size !== 1) out.push("G2：info 随选区变化 " + [...infoKeys].join(" / "));
  if (hiddenKeys.size > 1) out.push("G2：hidden 随选区变化（显露之外）" + [...hiddenKeys].join(" / "));
  return out;
}

test("G1–G3：结构装饰只来自语法树，与光标无关；按键闸门只在树认定的区间命中", () => {
  const failures: string[] = [];
  for (const row of ROWS) for (const v of violationsG(row)) failures.push(row.fx.name + "：" + v);
  assert.deepEqual(failures.slice(0, 8), [], failures.length + " 处违例");
});

/** 已知边界 8 的格：列表项里行首空白不足上游认定的项标记宽的非结构行。 */
function upstreamIndentHeuristic(row: Row): boolean {
  return row.model.kind === "non-structural" && row.model.inItemParagraph && row.fx.c < row.fx.markupWidth;
}

function sameOutcome(real: Outcome, other: Outcome, relax: boolean): boolean {
  if (relax) return stripNewlineIndent(real.changes) === stripNewlineIndent(other.changes);
  return real.changes === other.changes && real.head === other.head && real.handled === other.handled;
}

test("F1-D（F1 对照的区分度）：真列表项首行与字母对照必不同，非结构行必相同（行尾 Enter）", () => {
  const failures: string[] = [];
  for (const row of ROWS) {
    if (row.model.kind !== "item-first" && row.model.kind !== "non-structural") continue;
    const real = run(enter, row.fx.doc, row.fx.doc.length);
    const other = run(enter, twin(row.fx), row.fx.doc.length);
    const same = sameOutcome(real, other, upstreamIndentHeuristic(row));
    if (same !== (row.model.kind === "non-structural")) {
      failures.push(row.fx.name + "（" + row.model.kind + "）：Enter 与字母对照" + (same ? "相同" : "不同") + "——" + real.changes + " vs " + other.changes);
    }
  }
  assert.deepEqual(failures.slice(0, 8), [], failures.length + " 处违例");
});

test("F1：非结构行上 Enter / Backspace（行尾、内容起点、marker 之后）与字母对照逐项相同", () => {
  const failures: string[] = [];
  let compared = 0;
  for (const row of ROWS) {
    if (row.model.kind !== "non-structural") continue;
    const alt = twin(row.fx);
    const carets = [...new Set([row.fx.doc.length, row.fx.contentFrom, row.fx.markerTo])];
    for (const caret of carets) {
      for (const [label, command] of [["Enter", enter], ["Backspace", backspace]] as const) {
        const real = run(command, row.fx.doc, caret);
        const other = run(command, alt, caret);
        compared += 1;
        if (!sameOutcome(real, other, label === "Enter" && upstreamIndentHeuristic(row))) {
          failures.push(row.fx.name + " " + label + "@" + caret + "：" + real.changes + " → head " + real.head + " vs 字母 " + other.changes + " → head " + other.head);
        }
        if (real.dispatches > 1) failures.push(row.fx.name + " " + label + "@" + caret + "：" + real.dispatches + " 个事务");
      }
    }
  }
  assert.ok(compared > 1000, "只对拍了 " + compared + " 次");
  assert.deepEqual(failures.slice(0, 8), [], failures.length + " 处违例");
});

test("非结构行的期望终态：Enter 与 Backspace 按普通文字（Alex 2026-12-13 采纳选项 P）", () => {
  const cases: Array<[doc: string, enter: string, backspace: string]> = [
    ["para\n1. |", "para\n1. \n|", "para\n1.|"],
    ["para\n2. x|", "para\n2. x\n|", "para\n2. |"],
    ["para\n2. |x", "para\n2. \n|x", "para\n2.|x"],
    ["para\n+ |", "para\n+ \n|", "para\n+|"],
    ["- a\n  1. |", "- a\n  1.\n  |", "- a\n  1.|"],
    ["- a\n  2. x|", "- a\n  2. x\n  |", "- a\n  2. |"],
    ["- a\n  2. |x", "- a\n  2.\n  |x", "- a\n  2.|x"],
    ["> para\n> 1. |", "> para\n> 1.\n> |", "> para\n> 1.|"],
    ["> - a\n>   1. |", "> - a\n>   1.\n>   |", "> - a\n>   1.|"],
    ["- a\n 2. x|", "- a\n 2. x\n  |", "- a\n 2. |"],
    ["- a\n2. x|", "- a\n2. x\n  |", "- a\n2. |"],
  ];
  const show = (o: Outcome) => o.doc.slice(0, o.head) + "|" + o.doc.slice(o.head);
  for (const [raw, enterOut, backspaceOut] of cases) {
    const caret = raw.indexOf("|");
    const doc = raw.replace("|", "");
    assert.equal(show(run(enter, doc, caret)), enterOut, JSON.stringify(raw) + " Enter");
    assert.equal(show(run(backspace, doc, caret)), backspaceOut, JSON.stringify(raw) + " Backspace");
  }
});

test("非结构行的 Enter 是一次撤销步；只读会话不改文档", () => {
  const doc = "para\n1. ";
  const state = stateAt(doc, doc.length, [...MD, history()]);
  let next = state;
  enterWithAutoIndent({ state, dispatch: (tr: Transaction) => { next = tr.state; } } as unknown as EditorView, "md", true);
  assert.equal(next.doc.toString(), "para\n1. \n");
  let undone = next;
  undo({ state: next, dispatch: (tr: Transaction) => { undone = tr.state; } });
  assert.equal(undone.doc.toString(), doc, "一次 undo 逐字还原");
  const ro = run(enter, doc, doc.length, [...MD, EditorState.readOnly.of(true)]);
  assert.equal(ro.handled, false);
  assert.equal(ro.dispatches, 0);
  assert.equal(ro.doc, doc);
});

test("真列表不受影响：空项 Enter 删一级标记，带正文 Enter 续下一项，S1 活动无空格真空项无原子步", () => {
  for (const [doc, expected] of [
    ["1. ", ""],
    ["1.", ""],
    ["9)", ""],
    ["aaaa\n\n2.", "aaaa\n\n"],
    ["1. a\n2.", "1. a\n"],
    ["- a\n  * ", "- a\n- "],
    ["1. uno\n2. dos", "1. uno\n2. dos\n3. "],
  ] as const) {
    assert.equal(run(enter, doc, doc.length).doc, expected, JSON.stringify(doc));
  }
  const active = stateAt("1.", 1);
  assert.equal(listHiddenRangeAt(active, 1, true), null, "活动无空格真空项不得有原子步（S1）");
  const away = stateAt("1.\n\nx", 5);
  assert.equal(listHiddenRangeAt(away, 1, true), 2, "离开后恢复真列表隐藏区间");
});

test("引用前缀含 tab：真列表项由语法树接管；同形的引用内段落行按字面", () => {
  const real = ">\taaaa\n>\t1. bbbbbbb\n>\t2. ccccccc";
  const state = stateAt(real, 0);
  for (const number of [2, 3]) {
    const line = state.doc.line(number);
    const info = listLineInfo(syntaxTree(state), state.doc, line);
    assert.equal(info.first, true, "第 " + number + " 行是项首行");
    assert.ok(listLineRender(syntaxTree(state), state.doc, line, true).hidden, "真列表项首行有隐藏区间");
  }
  const literal = ">\tpara\n>\t2. abc";
  const ls = stateAt(literal, literal.length);
  const render = listLineRender(syntaxTree(ls), ls.doc, ls.doc.line(2), true);
  assert.equal(render.info, null, "引用内 2. 不能打断段落，不是列表");
  assert.equal(render.hidden, null, "按字面显示，不隐藏 marker");
});

test("多行 marker 形段落：每行都按字面显示（原 B4 整块降级成为通则）", () => {
  for (const doc of ["aaaa\n1.\n2. bbbbbbb\n3. ccccccc", "para\n2. abc\n3. ", "- a\n2. abc\n3. def", "> aaaa\n> 1.\n> 2. bbbbbbb"]) {
    const state = stateAt(doc, doc.length);
    for (let number = 2; number <= state.doc.lines; number += 1) {
      const line = state.doc.line(number);
      const render = listLineRender(syntaxTree(state), state.doc, line, true);
      assert.equal(render.info?.first ?? false, false, JSON.stringify(doc) + " 第 " + number + " 行不是项首行");
      assert.ok(render.hidden === null || (doc.startsWith(">") && render.hidden.to <= line.from + 2), JSON.stringify(doc) + " 第 " + number + " 行不得隐藏 marker");
    }
  }
});
