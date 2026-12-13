// 项内段落行上的 marker 形文本：渲染与命令共用同一份裸 marker 判定
// （change fix-bare-marker-true-continuation-dec13；合同 docs/specs/lists.md 的 B1「候选识别、Enter 空项
// 退出、内容起点 Backspace、水平原子步与 IME 内容起点判定 MUST 共用同一份 marker 判定」）。
//
// 缺陷形态（复现，tip b31fdba6 实测）：`- a\n  2. x` 的第二行被语法树解析进 `- a` 的段落（`2.` 起号不是 1、
// 不能打断段落，CommonMark §5.2 / §5.3）。`bareListMarkerLine` 把它当裸 marker 候选，Enter / Backspace 按
// 裸行分派；`listLineRender` 却先走「项内段落行」分支（L1：行首空白可见、无隐藏区间），编辑态也到不了
// 裸行分支——渲染与命令对同一行判定不一致。分叉面 = 行首空白列数 c ≥ 1 的全部项内段落行（含引用内的
// 同形行与空项 `  1. `）；c = 0 的 lazy 行两边一致。
//
// 本文件两层：
//   A. 复现：逐个定向形态读出渲染与命令的判定（修复前必红的那几条单列，读数进 change 证据）。
//   B. 属性测试：输入分布 = 父项 marker 种类 × 本行 marker 种类（含编号）× 空项 / 带正文 × 行首列数
//      c ∈ 0..W+1（W = 父项内容列）× 紧邻项首行 / 隔一条真续行 / 隔空行 × 有无引用前缀。
//      不变量（与语义取向无关）：对分布里任一行，
//        (I1) 命令层的裸行分派（Enter 于行尾、Backspace 于内容起点）命中 ⟺ 渲染层编辑态按裸 marker
//             渲染（`listLineRender(..., true).bare !== null`），或该行属 B4 整块降级块（降级只改呈现）；
//        (I2) 编辑态按裸 marker 渲染 ⟹ 内容起点是 L6 列表内容起点、隐藏区间止于内容起点；
//        (I3) 非编辑态 MUST NOT 按裸 marker 渲染（B1 门控）。
//      期望值另由只读文本 + 语法树的独立模型（`modelCandidate`，不调生产判定）算出，
//      与取向无关的行（c = 0、不在列表项段落里、真列表首行）逐行对拍。

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import type { Extension, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import {
  bareListMarkerLine,
  bareMarkerBlockDegraded,
  listContentStartAt,
  listLineRender,
} from "../../src/preview/lists.ts";
import { backspaceBareMarkerLine, enterBareMarkerLine } from "../../src/enter-indent.ts";
import { completeTree } from "./syntax-tree.ts";

const MD: Extension[] = [markdown({ base: markdownLanguage, extensions: [GFM] })];

function stateAt(doc: string, caret: number): EditorState {
  return completeTree(EditorState.create({ doc, extensions: MD, selection: EditorSelection.cursor(caret) }));
}

/** 生产命令体在假 view 上跑一次，只记是否命中与结果文档。 */
function runCommand(command: (view: EditorView) => boolean, doc: string, caret: number) {
  const state = stateAt(doc, caret);
  let next = state;
  const view = { state, dispatch: (tr: Transaction) => { next = tr.state; } } as unknown as EditorView;
  const handled = command(view);
  return { handled, doc: next.doc.toString(), head: next.selection.main.head };
}

interface Reading {
  /** 命令层：Enter 于行尾被裸行分派接管。 */
  enter: boolean;
  /** 命令层：Backspace 于内容起点被裸行分派接管。 */
  backspace: boolean;
  /** 渲染层：编辑态（光标驻留）按裸 marker 渲染。 */
  renderBare: boolean;
  /** 渲染层：非编辑态按裸 marker 渲染（B1 门控下恒 false）。 */
  idleBare: boolean;
  /** B4 整块降级（降级只改呈现，命令仍按裸行分派）。 */
  degraded: boolean;
  /** L6：内容起点是否列表内容起点。 */
  contentStart: boolean;
  /** 编辑态隐藏区间终点是否恰为内容起点。 */
  hiddenEndsAtContent: boolean;
  /** 内容起点（文档位置；模型给出，供命令 / 闸门探针使用）。 */
  contentFrom: number;
}

function read(doc: string, contentFrom: number): Reading {
  const state = stateAt(doc, contentFrom);
  const tree = syntaxTree(state);
  const line = state.doc.line(state.doc.lines);
  const bare = bareListMarkerLine(tree, state.doc, line);
  const editing = listLineRender(tree, state.doc, line, true);
  const idle = listLineRender(tree, state.doc, line, false);
  return {
    enter: runCommand(enterBareMarkerLine, doc, line.to).handled,
    backspace: runCommand(backspaceBareMarkerLine, doc, contentFrom).handled,
    renderBare: editing.bare !== null,
    idleBare: idle.bare !== null,
    degraded: bare !== null && bareMarkerBlockDegraded(tree, state.doc, line, bare),
    contentStart: listContentStartAt(state, contentFrom),
    hiddenEndsAtContent: editing.hidden !== null && editing.hidden.to === contentFrom,
    contentFrom,
  };
}

// ---------------------------------------------------------------------------
// 输入分布
// ---------------------------------------------------------------------------

/** 父行（不含引用前缀）与其内容列 W（CommonMark：marker 起点到正文起点的列宽；任务框属正文）。 */
const PARENTS: ReadonlyArray<{ text: string; width: number }> = [
  { text: "- a", width: 2 },
  { text: "* a", width: 2 },
  { text: "1. a", width: 3 },
  { text: "10. a", width: 4 },
  { text: "- [ ] a", width: 2 },
  /** 对照：列表项之外的段落（`para\n2. x` 是 M461 的原始裸行形态）。 */
  { text: "para", width: 0 },
];
/** 本行 marker：无序三种、有序 `.` / `)`、起号 1 / 非 1、两位编号。 */
const MARKERS = ["-", "+", "*", "1.", "2.", "1)", "9)", "10."] as const;
const BODIES = ["", "x"] as const;
/** 本行与父行之间：紧邻 / 隔一条缩进恰为 W 的真续行 / 隔一个空行 / 上一行是同缩进的有序 marker 文本
 *  （`7. y`，B4 观察块：多行都未形成真列表时整块降级、命令仍按裸行）。 */
const GAPS = ["adjacent", "continuation", "blank", "ordered-above"] as const;
const QUOTES = ["", "> "] as const;

interface Fixture {
  name: string;
  doc: string;
  /** 本行行首空白列数（引用前缀之后）。 */
  c: number;
  width: number;
  /** 本行在文档里的起点、marker 起点与内容起点。 */
  lineFrom: number;
  markerFrom: number;
  contentFrom: number;
}

function* fixtures(): Generator<Fixture> {
  for (const quote of QUOTES) {
    for (const parent of PARENTS) {
      for (const gap of GAPS) {
        for (const marker of MARKERS) {
          for (const body of BODIES) {
            for (let c = 0; c <= parent.width + 1; c += 1) {
              const lines = [quote + parent.text];
              if (gap === "continuation") lines.push(quote + " ".repeat(parent.width) + "b");
              if (gap === "blank") lines.push(quote.trimEnd());
              if (gap === "ordered-above") lines.push(quote + " ".repeat(c) + "7. y");
              const target = quote + " ".repeat(c) + marker + " " + body;
              lines.push(target);
              const doc = lines.join("\n");
              const lineFrom = doc.length - target.length;
              const markerFrom = lineFrom + quote.length + c;
              const contentFrom = markerFrom + marker.length + 1;
              yield {
                name: JSON.stringify(doc),
                doc,
                c,
                width: parent.width,
                lineFrom,
                markerFrom,
                contentFrom,
              };
            }
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 独立模型：只读语法树节点与行文本，不调生产判定
// ---------------------------------------------------------------------------

type Attribution =
  /** 语法树把本行认作列表项首行（真列表）。 */
  | "item-first"
  /** 本行被解析进某个列表项的段落，行首空白 c = 0（lazy）。 */
  | "item-paragraph-c0"
  /** 本行被解析进某个列表项的段落，c ≥ 1（真续行 / 带缩进的 lazy）。 */
  | "item-paragraph-indented"
  /** 本行在列表项之外的段落里（如 `para\n2. x`）。 */
  | "plain-paragraph"
  /** 其余（分布里实测只有 setext 标题下线 `- `，如 `para\n- `、`1. a\n   - `）。 */
  | "other";

function attribution(fx: Fixture): Attribution {
  const state = stateAt(fx.doc, 0);
  const tree = syntaxTree(state);
  let first = false;
  tree.iterate({
    from: fx.lineFrom,
    to: fx.doc.length,
    enter(node) {
      if (node.name === "ListMark" && node.from >= fx.lineFrom) first = true;
    },
  });
  if (first) return "item-first";
  let paragraph = false;
  for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(fx.markerFrom, 1); node; node = node.parent) {
    if (node.name === "Paragraph" || node.name === "Task") paragraph = true;
    if (node.name === "ListItem") return paragraph ? (fx.c === 0 ? "item-paragraph-c0" : "item-paragraph-indented") : "other";
  }
  return paragraph ? "plain-paragraph" : "other";
}

/** 与取向无关的期望：null = 取向相关（c ≥ 1 的项内段落行），待语义裁决后由 change 定值。 */
function modelCandidate(kind: Attribution): boolean | null {
  switch (kind) {
    case "item-first":
    case "other":
      return false;
    case "plain-paragraph":
    case "item-paragraph-c0":
      return true;
    case "item-paragraph-indented":
      return null;
  }
}

/** I1–I3 的违例描述；空数组 = 该行满足不变量。 */
function violations(r: Reading): string[] {
  const out: string[] = [];
  const command = r.enter;
  if (r.backspace !== command) out.push(`Enter 分派 ${command} ≠ Backspace 分派 ${r.backspace}`);
  if (command !== (r.renderBare || r.degraded)) {
    out.push(`I1：命令按裸行 ${command}，渲染编辑态裸 marker ${r.renderBare}（降级 ${r.degraded}）`);
  }
  if (r.renderBare && !(r.contentStart && r.hiddenEndsAtContent)) {
    out.push(`I2：裸 marker 渲染但内容起点 ${r.contentStart} / 隐藏区间止于内容起点 ${r.hiddenEndsAtContent}`);
  }
  if (r.idleBare) out.push("I3：非编辑态按裸 marker 渲染");
  return out;
}

const ALL = [...fixtures()].map((fx) => ({ fx, kind: attribution(fx), reading: read(fx.doc, fx.contentFrom) }));

// ---------------------------------------------------------------------------
// A. 复现（定向形态）
// ---------------------------------------------------------------------------

test("复现：c = 0 的 lazy 行渲染与命令一致（修复前已成立）", () => {
  const r = read("- a\n2. x", "- a\n2. ".length);
  assert.deepEqual(violations(r), []);
  assert.equal(r.renderBare, true);
  assert.equal(r.enter, true);
});

test("复现：c ≥ 1 的项内段落行 / 引用内同形行 / 空项，命令按裸行而渲染不按", { todo: "change fix-bare-marker-true-continuation-dec13 待语义裁决后实现；修复前必红" }, () => {
  for (const [doc, contentFrom] of [
    ["- a\n  2. x", 9],
    ["- a\n 2. x", 8],
    ["- a\n   2. x", 10],
    ["- a\n  2. ", 9],
    ["- a\n  1. ", 9],
    ["> - a\n>   2. x", 13],
  ] as const) {
    assert.deepEqual(violations(read(doc, contentFrom)), [], doc);
  }
});

// ---------------------------------------------------------------------------
// B. 属性测试
// ---------------------------------------------------------------------------

test("分布覆盖：每类归属都有样本（防止分布塌缩成单一形态后空转）", () => {
  const kinds = new Set(ALL.map((row) => row.kind));
  for (const kind of ["item-first", "item-paragraph-c0", "item-paragraph-indented", "plain-paragraph"] as const) {
    assert.ok(kinds.has(kind), `分布里缺少「${kind}」样本`);
  }
  assert.ok(ALL.length > 1000, `分布只有 ${ALL.length} 行`);
  assert.ok(ALL.some((row) => row.reading.degraded), "分布里缺少 B4 整块降级样本（I1 的降级分支空转）");
});

test("I1–I3：与取向无关的行（c = 0 / 列表项外 / 真列表首行）渲染与命令同判", () => {
  const failures = ALL.filter((row) => row.kind !== "item-paragraph-indented")
    .map((row) => ({ name: row.fx.name, v: violations(row.reading) }))
    .filter((row) => row.v.length > 0);
  assert.deepEqual(failures.slice(0, 5), [], `${failures.length} 行违例`);
});

test("独立模型对拍：与取向无关的行，命令与渲染的裸候选判定等于模型", () => {
  const failures: string[] = [];
  for (const row of ALL) {
    const expected = modelCandidate(row.kind);
    if (expected === null) continue;
    if (row.reading.enter !== expected) failures.push(`${row.fx.name}：命令 ${row.reading.enter}，模型 ${expected}（${row.kind}）`);
    if ((row.reading.renderBare || row.reading.degraded) !== expected) {
      failures.push(`${row.fx.name}：渲染 ${row.reading.renderBare}，模型 ${expected}（${row.kind}）`);
    }
  }
  assert.deepEqual(failures.slice(0, 5), [], `${failures.length} 处不符`);
});

test("I1–I3：c ≥ 1 的项内段落行渲染与命令同判", { todo: "change fix-bare-marker-true-continuation-dec13 待语义裁决后实现；修复前必红" }, () => {
  const rows = ALL.filter((row) => row.kind === "item-paragraph-indented");
  const failures = rows.map((row) => ({ name: row.fx.name, v: violations(row.reading) })).filter((row) => row.v.length > 0);
  assert.deepEqual(failures.slice(0, 5), [], `${failures.length} / ${rows.length} 行违例`);
});
