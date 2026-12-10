// cell 矩形选区上的编辑核（ADR 0009；change propose-table-selection-shape-dec09 tasks 4.3 起，6.x 复用）。
//
// 合同：editor-live-preview「cell 矩形选区上的编辑」（键入 / 删除 / 粘贴 / 复制的逐动作口径、结构后置校验与逐行补竖线、
// 短行补列、空 cell 落点）与 keymap-commands「表格 cell 的删除边界」的矩形段。期望值逐条取 delta 场景原文；
// 属性测试的期望由本文件自带的最小切分独立算（不 import 生产的表格解析），只用生产的 findTables 判「结果仍是同一张 grid」。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { syntaxTree } from "@codemirror/language";
import { escapeCellValue, parseCellBlock, planShapeEdit, shapeClipboard, unescapeCellValue } from "../../src/rect-edit.ts";
import type { RectShape } from "../../src/selection-shape.ts";
import { selectionShape } from "../../src/selection-shape.ts";
import { findTables } from "../../src/preview/table.ts";
import { completeTree } from "./syntax-tree.ts";

const ext = [markdown({ base: markdownLanguage, extensions: [GFM] })];
const st = (doc: string, a: number, h = a) => completeTree(EditorState.create({ doc, extensions: ext, selection: EditorSelection.single(a, h) }));
const tablesOf = (doc: string) => { const s = completeTree(EditorState.create({ doc, extensions: ext })); return findTables((a, b) => doc.slice(a, b), doc.length, syntaxTree(s) as any, 0, doc.length); };

function run(doc: string, a: number, h: number, op: Parameters<typeof planShapeEdit>[2], options?: Parameters<typeof planShapeEdit>[3]) {
  const s = st(doc, a, h);
  const plan = planShapeEdit(s, selectionShape(s), op, options);
  assert.ok(plan !== null, "形状应含 cell");
  if (!plan.ok) return { plan, doc: doc, state: s };
  const next = completeTree(s.update({ changes: plan.changes, selection: plan.selection }).state);
  return { plan, doc: next.doc.toString(), state: next };
}

const T4 = "| a | b |\n| --- | --- |\n| c | d |\n| e | f |\n";

test("键入进左上格、其余格清空（反向选区 f → c），光标在 Q 之后、形状回到线性", () => {
  const r = run(T4, T4.indexOf("f") + 1, T4.indexOf("c"), { kind: "type", text: "Q" });
  assert.equal(r.doc, "| a | b |\n| --- | --- |\n| Q |  |\n|  |  |\n");
  const m = r.state.selection.main;
  assert.equal(m.empty, true);
  assert.equal(m.head, r.doc.indexOf("Q") + 1);
});

test("Delete 清空四格、保留结构；anchor / head 落在原两角格的空 cell 落点，形状仍是同一矩形", () => {
  const r = run(T4, T4.indexOf("c"), T4.indexOf("f") + 1, { kind: "clear" });
  assert.equal(r.doc, "| a | b |\n| --- | --- |\n|  |  |\n|  |  |\n");
  const shape = selectionShape(r.state);
  assert.equal(shape.kind, "rect");
  if (shape.kind === "rect") assert.deepEqual([shape.rowTop, shape.rowBottom, shape.colLeft, shape.colRight], [1, 2, 0, 1]);
  const m = r.state.selection.main;
  assert.equal(m.anchor, r.doc.indexOf("|  |  |") + 2);
});

test("粘贴：一个格的值写进每格（管道符转义）；格子块从左上角写；块没写到的格清空；块比矩形大整次拒绝并给出两边行列数", () => {
  const cd = [T4.indexOf("c"), T4.indexOf("d") + 1] as const;
  const four = [T4.indexOf("c"), T4.indexOf("f") + 1] as const;
  assert.equal(run(T4, ...cd, { kind: "block", block: parseCellBlock("x|y") }).doc, "| a | b |\n| --- | --- |\n| x\\|y | x\\|y |\n| e | f |\n");
  assert.equal(run(T4, ...four, { kind: "block", block: parseCellBlock("1\t2\n3\t4") }).doc, "| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n");
  assert.equal(run(T4, ...four, { kind: "block", block: parseCellBlock("1\t2") }).doc, "| a | b |\n| --- | --- |\n| 1 | 2 |\n|  |  |\n");
  const over = run(T4, ...cd, { kind: "block", block: parseCellBlock("1\t2\n3\t4") });
  assert.deepEqual(over.plan, { ok: false, reason: "oversize", block: { rows: 2, cols: 2 }, target: { rows: 1, cols: 2 } });
});

test("向短行补出的空列写入：键入不追加、格子块按列序追加、清空不追加任何字节", () => {
  const doc = "| a | b |\n| --- | --- |\n| c |\n";
  const a = doc.indexOf("c");
  const h = doc.length - 1; // 行尾管道之外 → 钳进末格（补出的空列）
  assert.equal(selectionShape(st(doc, a, h)).kind, "rect");
  assert.equal(run(doc, a, h, { kind: "type", text: "Q" }).doc, "| a | b |\n| --- | --- |\n| Q |\n");
  assert.equal(run(doc, a, h, { kind: "block", block: parseCellBlock("1\t2") }).doc, "| a | b |\n| --- | --- |\n| 1 | 2 |\n");
  assert.equal(run(doc, a, h, { kind: "clear" }).doc, "| a | b |\n| --- | --- |\n|  |\n");
});

test("无首尾管道的表：清空数据行 / 表头行补首尾竖线，只改被编辑那一行；清空末格不补；补后仍不成立整次拒绝（变异体）", () => {
  const doc = "a | b\n--- | ---\nc | d\n";
  assert.equal(run(doc, doc.indexOf("c"), doc.indexOf("d") + 1, { kind: "clear" }).doc, "a | b\n--- | ---\n|  |  |\n");
  assert.equal(run(doc, 0, doc.indexOf("b") + 1, { kind: "clear" }).doc, "|  |  |\n--- | ---\nc | d\n");
  const s = st(doc, 0);
  const table = tablesOf(doc)[0];
  const oneByOne: RectShape = { kind: "rect", table, rowTop: 1, rowBottom: 1, colLeft: 1, colRight: 1, anchorCell: { row: 1, col: 1 }, headCell: { row: 1, col: 1 } };
  const p = planShapeEdit(s, oneByOne, { kind: "clear" });
  assert.ok(p && p.ok);
  if (p && p.ok) assert.equal(s.update({ changes: p.changes }).state.doc.toString(), "a | b\n--- | ---\nc | \n");
  const rejected = run(doc, doc.indexOf("c"), doc.indexOf("d") + 1, { kind: "clear" }, { patchPipes: false });
  assert.deepEqual(rejected.plan, { ok: false, reason: "structure" });
});

test("容器里的表：引用前缀与项缩进逐字节保留；引用里的无首尾管道表补竖线落在 > 之后", () => {
  const q = "> | a | b |\n> | --- | --- |\n> | c | d |\n";
  assert.equal(run(q, q.indexOf("c"), q.indexOf("d") + 1, { kind: "clear" }).doc, "> | a | b |\n> | --- | --- |\n> |  |  |\n");
  const qb = "> a | b\n> --- | ---\n> c | d\n";
  assert.equal(run(qb, qb.indexOf("c"), qb.indexOf("b") + 1, { kind: "clear" }).doc, "> a | b\n> --- | ---\n> c | d\n".replace("> a | b", "> |  |  |").replace("> c | d", "> |  |  |"));
});

test("从段落选进表格后键入：线性部分替换、空行保留、被吸附的表头行与第一数据行清空", () => {
  const doc = "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n";
  const r = run(doc, doc.indexOf("乙"), doc.indexOf("c") + 1, { kind: "type", text: "Q" });
  assert.equal(r.doc, "前文甲Q\n\n|  |  |\n| --- | --- |\n|  |  |\n");
  assert.equal(r.state.selection.main.head, r.doc.indexOf("Q") + 1);
  const del = run(doc, doc.indexOf("乙"), doc.indexOf("c") + 1, { kind: "clear" });
  assert.equal(del.doc, "前文甲\n\n|  |  |\n| --- | --- |\n|  |  |\n");
  const block = run(doc, doc.indexOf("乙"), doc.indexOf("c") + 1, { kind: "block", block: parseCellBlock("1\t2") });
  assert.equal(block.plan.ok, false);
});

test("复制：矩形 text/plain 是 TSV（\\| 还原、字面 Tab 换空格），text/html 是同形 table；组合按源码顺序拼接", () => {
  const doc = "| a | b |\n| --- | --- |\n| c\\| | d |\n";
  const s = st(doc, doc.indexOf("a"), doc.indexOf("d") + 1);
  const clip = shapeClipboard(s, selectionShape(s));
  assert.equal(clip.text, "a\tb\nc|\td");
  assert.equal(clip.html, "<table><tr><td>a</td><td>b</td></tr><tr><td>c|</td><td>d</td></tr></table>");
  const para = "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n";
  const s2 = st(para, para.indexOf("乙"), para.indexOf("a") + 1);
  const c2 = shapeClipboard(s2, selectionShape(s2));
  assert.equal(c2.text, "乙\n| a | b |\n| --- | --- |");
  assert.equal(c2.html, null);
});

test("格值转义与解析：未转义管道符写成 \\|，已转义（结果源码里前导反斜杠为奇数）不再加；换行与 Tab 换成空格；TSV / 单值", () => {
  assert.equal(escapeCellValue("a|b"), "a\\|b");
  assert.equal(escapeCellValue("a\\|b"), "a\\|b");
  assert.equal(escapeCellValue("a\\\\|b"), "a\\\\\\|b");
  assert.equal(escapeCellValue("|", "x\\"), "|");
  assert.equal(escapeCellValue("x\ny\tz\r\nw"), "x y z w");
  assert.equal(unescapeCellValue("c\\|d"), "c|d");
  assert.deepEqual(parseCellBlock("1\t2\n3\t4\n"), [["1", "2"], ["3", "4"]]);
  assert.deepEqual(parseCellBlock("x\ny"), [["x y"]]);
  assert.deepEqual(parseCellBlock("https://example.com/a?b=1"), [["https://example.com/a?b=1"]]);
});

// --- 属性：任意表形态 × 任意矩形 × 清空 / 键入 / 单值粘贴 ----------------------------------------------
// 期望由本文件独立算：被覆盖格的内容 = 写入值（清空为空）、其余格原样；行列数不变；非编辑行逐字节不变。
const FORMS: Record<string, string> = {
  outer: "| a1 | b1 | c1 |\n| --- | --- | --- |\n| a2 | b2 | c2 |\n| a3 | b3 | c3 |\n",
  bare: "a1 | b1 | c1\n--- | --- | ---\na2 | b2 | c2\na3 | b3 | c3\n",
  compact: "|a1|b1|c1|\n|---|---|---|\n|a2|b2|c2|\n|a3|b3|c3|\n",
  compactBare: "a1|b1|c1\n---|---|---\na2|b2|c2\na3|b3|c3\n",
  short: "| a1 | b1 | c1 |\n| --- | --- | --- |\n| a2 | b2 |\n| a3 |\n",
  bareShort: "a1 | b1 | c1\n--- | --- | ---\na2 | b2\na3\n",
  escaped: "| a\\|1 | b1 | c1 |\n| --- | --- | --- |\n| a2 | b\\|2 | c2 |\n| a3 | b3 | c\\|3 |\n",
  quoteBare: "> a1 | b1 | c1\n> --- | --- | ---\n> a2 | b2 | c2\n> a3 | b3 | c3\n",
  listOuter: "- item\n\n  | a1 | b1 | c1 |\n  | --- | --- | --- |\n  | a2 | b2 | c2 |\n  | a3 | b3 | c3 |\n",
  listInQuoteBare: "> - item\n>\n>   a1 | b1 | c1\n>   --- | --- | ---\n>   a2 | b2 | c2\n>   a3 | b3 | c3\n",
  cjk: "| 甲一 | 乙一 | 丙一 |\n| --- | --- | --- |\n| 甲二 | 乙二 | 丙二 |\n| 甲三 | 乙三 | 丙三 |\n",
};

const OUTER_FORMS = new Set(["outer", "compact", "short", "escaped", "listOuter", "cjk"]);

/** 独立的最小切分：只覆盖上面这些 fixture 形态（不处理行内代码里的管道符）。 */
function cellsOf(doc: string): string[][] {
  const lines = doc.split("\n").map((l) => l.replace(/^[>\s]*/, ""));
  const rows: string[][] = [];
  let seenSep = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.includes("|") && !(seenSep && line !== "")) continue;
    if (/^\|?\s*-{3}/.test(line)) { seenSep = true; continue; }
    let body = line;
    if (body.startsWith("|")) body = body.slice(1);
    if (body.endsWith("|") && !body.endsWith("\\|")) body = body.slice(0, -1);
    const cells = body.split(/(?<!\\)\|/).map((c) => c.trim());
    rows.push(cells);
  }
  const cols = rows[0].length;
  return rows.map((r) => [...r, ...Array(Math.max(0, cols - r.length)).fill("")]);
}

test("属性：11 种表形态 × 全部矩形（行区间 × 列区间）× 清空 / 键入 / 单值粘贴——结构不变、只改被覆盖格、非编辑行逐字节不变", () => {
  let samples = 0;
  for (const [name, doc] of Object.entries(FORMS)) {
    const table = tablesOf(doc)[0];
    assert.ok(table && table.rectangular && !table.degraded, name);
    const before = cellsOf(doc);
    const rowsN = table.rows.length;
    const colsN = table.columns;
    for (let r0 = 0; r0 < rowsN; r0++) for (let r1 = r0; r1 < rowsN; r1++) for (let c0 = 0; c0 < colsN; c0++) for (let c1 = c0; c1 < colsN; c1++) {
      const shape: RectShape = { kind: "rect", table, rowTop: r0, rowBottom: r1, colLeft: c0, colRight: c1, anchorCell: { row: r0, col: c0 }, headCell: { row: r1, col: c1 } };
      for (const op of [{ kind: "clear" as const }, { kind: "type" as const, text: "Q" }, { kind: "block" as const, block: [["v|w"]] }]) {
        samples += 1;
        const s = st(doc, 0);
        const plan = planShapeEdit(s, shape, op);
        const id = name + " r" + r0 + "-" + r1 + " c" + c0 + "-" + c1 + " " + op.kind;
        assert.ok(plan && plan.ok, id + " 不应被拒绝");
        if (!plan || !plan.ok) continue;
        const out = s.update({ changes: plan.changes }).state.doc.toString();
        const after = tablesOf(out)[0];
        assert.ok(after && after.rectangular && !after.degraded && after.rows.length === rowsN && after.columns === colsN, id + " 结构：" + JSON.stringify(out));
        const expected = before.map((row, ri) => row.map((v, ci) => {
          if (ri < r0 || ri > r1 || ci < c0 || ci > c1) return v;
          if (op.kind === "clear") return "";
          if (op.kind === "type") return ri === r0 && ci === c0 ? "Q" : "";
          return "v\\|w";
        }));
        assert.deepEqual(cellsOf(out), expected, id + " 格值：" + JSON.stringify(out));
        const touchedLines = new Set<number>();
        for (let ri = r0; ri <= r1; ri++) touchedLines.add(doc.slice(0, table.rows[ri].from).split("\n").length - 1);
        const a = doc.split("\n");
        const b = out.split("\n");
        assert.equal(a.length, b.length, id);
        a.forEach((line, i) => { if (!touchedLines.has(i)) assert.equal(b[i], line, id + " 非编辑行 " + i); });
        // 带首尾管道的形态：被编辑行只换内容区间（对齐空白、管道符、容器前缀逐字节保留）——期望行独立按段算
        if (OUTER_FORMS.has(name)) {
          for (let ri = r0; ri <= r1; ri++) {
            const li = doc.slice(0, table.rows[ri].from).split("\n").length - 1;
            const segs = a[li].split(/(?<!\\)\|/);
            let skip = false;
            for (let ci = c0; ci <= c1; ci++) {
              const k = ci + 1;
              const v = expected[ri][ci];
              if (k >= segs.length - 1) { if (v !== "") skip = true; continue; }
              const seg = segs[k];
              const lead = seg.length - seg.trimStart().length;
              const core = seg.trim();
              segs[k] = core === "" ? (v === "" ? seg : seg.slice(0, Math.min(1, seg.length)) + v + seg.slice(Math.min(1, seg.length))) : seg.slice(0, lead) + v + seg.slice(lead + core.length);
            }
            if (!skip) assert.equal(b[li], segs.join("|"), id + " 被编辑行逐字节");
          }
        }
      }
    }
  }
  assert.ok(samples > 1000, "样本数 " + samples);
});
// tasks 6.1e：折叠光标单字符删除并入结构后置校验与逐行补竖线（Alex「修。」）
test("6.1e 无首尾竖线表：删掉首格唯一字符 → 只给这一行补行首竖线；末格删空不补；带首尾管道的行走前置判据放行；补后仍不成立整次拒绝（变异体）", async () => {
  const { planInCellChange } = await import("../../src/rect-edit.ts");
  const apply = (doc: string, from: number, to: number, options?: { patchPipes?: boolean }) => {
    const s = st(doc, from);
    const set = planInCellChange(s, { from, to, insert: "" }, options);
    if (set === undefined) return "untouched";
    if (set === null) return null;
    return s.update({ changes: set }).state.doc.toString();
  };
  const bare = "a | b\n--- | ---\nc | d\n";
  const c = bare.indexOf("c");
  assert.equal(apply(bare, c, c + 1), "a | b\n--- | ---\n|  | d\n");
  assert.equal(apply(bare, bare.indexOf("d"), bare.indexOf("d") + 1), "a | b\n--- | ---\nc | \n");
  assert.equal(apply("ab | b\n--- | ---\ncx | d\n", 18, 19), "ab | b\n--- | ---\nc | d\n", "首格未删空：不补");
  const outer = "| a | b |\n| --- | --- |\n| c | d |\n";
  // 两侧都有管道的行：便宜的前置判据直接放行（评审 r1 P2-2），不付试算 + 重解析的代价
  assert.equal(apply(outer, outer.indexOf("c"), outer.indexOf("c") + 1), "untouched");
  assert.equal(apply("段落 abc\n", 3, 4), "untouched", "表外不经本校验");
  assert.equal(apply(bare, c, c + 1, { patchPipes: false }), null, "补竖线关掉时结构校验判出拒绝");
  const quoted = "> a | b\n> --- | ---\n> c | d\n";
  assert.equal(apply(quoted, quoted.indexOf("c"), quoted.indexOf("c") + 1), "> a | b\n> --- | ---\n> |  | d\n", "引用里补在 > 之后");
});
