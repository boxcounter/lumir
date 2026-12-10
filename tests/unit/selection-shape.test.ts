// 选区形状函数（change propose-table-selection-shape-dec09，tasks 2.1–2.3）的单测：
// 合同 = delta「选区形状：线性范围与 cell 矩形」（editor-live-preview）。形状只读 EditorState，所以本层
// 用真 EditorState + 真 markdown 解析器驱动；期望值由本文件的生成器**自己**从合成源码的字节位置算出
// （生成器知道每格写在哪），不 import 生产的表格模型——同源的期望没有区分度（REVIEW.md「断言等价于子串」条）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorSelection, EditorState } from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { selectionShape, normalizedMainSelection, shapeCoveredCells } from "../../src/selection-shape.ts";
import { completeTree } from "./syntax-tree.ts";

const ext = [markdown({ base: markdownLanguage, extensions: [GFM] })];
const stateOf = (doc: string, anchor = 0, head = anchor) =>
  completeTree(EditorState.create({ doc, extensions: ext, selection: EditorSelection.single(anchor, head) }));
const shapeAt = (doc: string, anchor: number, head: number) => selectionShape(stateOf(doc, anchor, head));
const at = (doc: string, needle: string, from = 0) => {
  const i = doc.indexOf(needle, from);
  assert.ok(i >= 0, "fixture 里找不到 " + JSON.stringify(needle));
  return i;
};
const cells = (s: ReturnType<typeof selectionShape>) => shapeCoveredCells(s).map((c) => c.row + ":" + c.col).join(" ");

// ---------------------------------------------------------------------------
// delta 场景逐条
// ---------------------------------------------------------------------------

const DOC = ["# 合成", "", "一段普通文字。", "", "| 名称 | 数量 | 备注 |", "| --- | --- | --- |", "| cx | d | 甲 |", "| 苹果 |  | 乙 |", "", "- 列表", ""].join("\n");

test("同一 cell 内的选区是线性范围（cx）", () => {
  const c = at(DOC, "cx");
  const s = shapeAt(DOC, c, c + 2);
  assert.equal(s.kind, "linear");
  assert.deepEqual([s.kind === "linear" && s.from, s.kind === "linear" && s.to], [c, c + 2]);
  assert.equal(cells(s), "");
});

test("越过 cell 内容边缘即成为 cell 矩形（2026-12-09 现场：head 落在管道符右侧 / 左侧 / d 内容起点）", () => {
  const c = at(DOC, "cx");
  const d = at(DOC, "| d |") + 2;
  for (const head of [d - 2 /* 管道符右侧位 */, d - 1, d, d + 1]) {
    const s = shapeAt(DOC, c, head);
    if (head === d - 2) {
      // 管道符左侧位 = 首格 slot.to（闭区间归本格）：仍是同一格的线性，钳后不含管道符
      assert.equal(s.kind, "linear", "head=" + head);
      continue;
    }
    assert.equal(s.kind, "rect", "head=" + head);
    assert.equal(cells(s), "1:0 1:1");
  }
});

test("反向矩形：anchor / head 所在格按方向记录", () => {
  const c = at(DOC, "cx");
  const yi = at(DOC, "乙");
  const s = shapeAt(DOC, yi, c);
  assert.equal(s.kind, "rect");
  if (s.kind !== "rect") return;
  assert.deepEqual([s.rowTop, s.rowBottom, s.colLeft, s.colRight], [1, 2, 0, 2]);
  assert.deepEqual(s.anchorCell, { row: 2, col: 2 });
  assert.deepEqual(s.headCell, { row: 1, col: 0 });
});

const QUOTE = "> | a | b |\n> | --- | --- |\n> | c | d |\n";

test("引用里的表：行首管道之前 / 行尾管道之后 / \`> \` 前缀上的端点钳进 cell，分隔行端点成矩形", () => {
  const line3 = at(QUOTE, "> | c");
  const c = at(QUOTE, "c |");
  const d = at(QUOTE, "d |");
  const end = QUOTE.length - 1; // 数据行行尾（\n 之前）
  const cases: [number, number, [number, number]][] = [
    [line3 + 2, c + 1, [c, c + 1]], // 行首管道之前 → c
    [d, end, [d, d + 1]], // 行尾管道之后 → d
    [line3, c + 1, [c, c + 1]], // \`> \` 上 → c
  ];
  for (const [a, h, want] of cases) {
    const s = shapeAt(QUOTE, a, h);
    assert.equal(s.kind, "linear", JSON.stringify([a, h]));
    if (s.kind === "linear") assert.deepEqual([s.anchor, s.head], want, JSON.stringify([a, h]));
    assert.deepEqual(normalizedMainSelection(stateOf(QUOTE, a, h)), { anchor: want[0], head: want[1] });
  }
  const aPos = at(QUOTE, "a |");
  const sepMid = at(QUOTE, "---") + 1;
  const s = shapeAt(QUOTE, aPos, sepMid);
  assert.equal(s.kind, "rect");
  assert.equal(cells(s), "0:0");
  assert.equal(normalizedMainSelection(stateOf(QUOTE, aPos, sepMid)), null, "矩形不归一");
});

test("⌘⇧→ 到行尾管道之后：钳成「到这一格文字末尾」的线性（llo），幂等", () => {
  const doc = "| x | hello |\n| --- | --- |\n";
  const he = at(doc, "hello") + 2;
  const s = shapeAt(doc, he, doc.indexOf("\n"));
  assert.equal(s.kind, "linear");
  if (s.kind === "linear") assert.deepEqual([s.anchor, s.head], [he, he + 3]);
  const n = normalizedMainSelection(stateOf(doc, he, doc.indexOf("\n")))!;
  assert.deepEqual(n, { anchor: he, head: he + 3 });
  assert.equal(normalizedMainSelection(stateOf(doc, n.anchor, n.head)), null, "归一后再判不触发");
});

test("顶层前导缩进上的端点钳进首格（不当成跨表格边界）", () => {
  const doc = "  | a | b |\n  | --- | --- |\n  | c | d |\n";
  const a = at(doc, "a |");
  const s = shapeAt(doc, 0, a + 1);
  assert.equal(s.kind, "linear");
  if (s.kind === "linear") assert.deepEqual([s.anchor, s.head], [a, a + 1]);
});

test("⌘A：文档以表格开头 / 结尾时是线性范围（完整包住先判）", () => {
  const doc = "| a | b |\n| --- | --- |\n| c | d |\n\n中间段落。\n\n| e | f |\n| --- | --- |\n| g | h |";
  const s = shapeAt(doc, 0, doc.length);
  assert.equal(s.kind, "linear");
  if (s.kind === "linear") assert.deepEqual([s.from, s.to], [0, doc.length]);
  assert.equal(normalizedMainSelection(stateOf(doc, 0, doc.length)), null);
  // 反向同判
  assert.equal(shapeAt(doc, doc.length, 0).kind, "linear");
});

test("完整包住整张表（两端在上下段落）是线性", () => {
  const doc = "上段落。\n\n| a | b |\n| --- | --- |\n| c | d |\n\n下段落。\n";
  const s = shapeAt(doc, 1, at(doc, "下段") + 1);
  assert.equal(s.kind, "linear");
});

test("从段落选进表格：线性部分止于表前最后一个非空行行尾，吸附表头到端点行", () => {
  const doc = "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n| e | f |\n";
  const yi = at(doc, "乙");
  const c = at(doc, "c |");
  const s = shapeAt(doc, yi, c);
  assert.equal(s.kind, "combo");
  if (s.kind !== "combo") return;
  assert.deepEqual(s.linear, [{ from: yi, to: doc.indexOf("\n") }]);
  assert.equal(s.rowBlocks.length, 1);
  assert.deepEqual([s.rowBlocks[0].rowTop, s.rowBlocks[0].rowBottom], [0, 1]);
  assert.equal(cells(s), "0:0 0:1 1:0 1:1");
  // 反向（head 在段落）同形
  const r = shapeAt(doc, c, yi);
  assert.equal(r.kind, "combo");
  assert.equal(cells(r), cells(s));
  // 表外端点在空行上：线性部分为空
  const blank = doc.indexOf("\n") + 1;
  const b = shapeAt(doc, blank, c);
  assert.equal(b.kind, "combo");
  if (b.kind === "combo") assert.deepEqual(b.linear, []);
});

test("从下方段落选进表格：线性部分起于表后第一个非空行行首，吸附端点行到末行；引用里的 \`>\` 空行不进线性", () => {
  const doc = "> | a | b |\n> | --- | --- |\n> | c | d |\n> | e | f |\n>\n> 后文甲乙\n";
  const c = at(doc, "c |");
  const yi = at(doc, "乙");
  const s = shapeAt(doc, c, yi);
  assert.equal(s.kind, "combo");
  if (s.kind !== "combo") return;
  const tail = at(doc, "> 后文");
  assert.deepEqual(s.linear, [{ from: tail, to: yi }]);
  assert.deepEqual([s.rowBlocks[0].rowTop, s.rowBlocks[0].rowBottom], [1, 2]);
});

test("两端分在两张表：两段吸附 + 中间线性", () => {
  const doc = "| a | b |\n| --- | --- |\n| c | d |\n\n中间。\n\n| e | f |\n| --- | --- |\n| g | h |\n";
  const s = shapeAt(doc, at(doc, "c |"), at(doc, "e |"));
  assert.equal(s.kind, "combo");
  if (s.kind !== "combo") return;
  assert.deepEqual(s.linear, [{ from: at(doc, "中间"), to: at(doc, "中间。") + 3 }]);
  assert.deepEqual(s.rowBlocks.map((b) => [b.table.from, b.rowTop, b.rowBottom]), [[0, 1, 1], [at(doc, "| e"), 0, 0]]);
});

test("两端都在分隔行：表头行全部列的矩形", () => {
  const doc = "| a | b | c |\n| --- | --- | --- |\n| d | e | f |\n";
  const sep = at(doc, "| ---");
  const s = shapeAt(doc, sep + 3, sep + 10);
  assert.equal(s.kind, "rect");
  assert.equal(cells(s), "0:0 0:1 0:2");
});

test("短行补出的空列参与矩形（行尾管道之后 = 补列）", () => {
  const doc = "| a | b |\n| --- | --- |\n| c |\n";
  const c = at(doc, "c |");
  const s = shapeAt(doc, c, doc.length - 1);
  assert.equal(s.kind, "rect");
  assert.equal(cells(s), "1:0 1:1");
});

test("无首尾管道的表：跨格是矩形，格内是线性", () => {
  const doc = "a | b\n--- | ---\nc | d\n";
  assert.equal(shapeAt(doc, at(doc, "c"), at(doc, "d") + 1).kind, "rect");
  const s = shapeAt(doc, at(doc, "c"), at(doc, "c") + 1);
  assert.equal(s.kind, "linear");
});

test("降级表与表外选区恒为线性、无 cell", () => {
  const doc = "| a | b |\n| --- | --- |\n| c | d | e |\n\n段落。\n";
  const s = shapeAt(doc, at(doc, "a"), at(doc, "e"));
  assert.equal(s.kind, "linear");
  assert.equal(cells(s), "");
  assert.equal(shapeAt(doc, at(doc, "段"), at(doc, "落")).kind, "linear");
});

test("空选区恒为线性（折叠光标不钳，含行尾管道之外）", () => {
  const doc = "| a | b |\n| --- | --- |\n";
  const s = shapeAt(doc, 9, 9);
  assert.equal(s.kind, "linear");
  if (s.kind === "linear") assert.deepEqual([s.from, s.to], [9, 9]);
  assert.equal(normalizedMainSelection(stateOf(doc, 9, 9)), null);
});

// 空 cell 的 slot 空白自 2026-12-10 起是格内的可编辑文本（「空 cell 的编辑位置」）；DOM 回读仍可能把光标落在 slot 两端，形状须不变。
test("2.2a 空 cell 落点在 slot 内部：DOM 回读落在 slot 两端时形状不变", () => {
  const doc = "| a | b |\n| --- | --- |\n|  |  |\n";
  const row = at(doc, "|  |  |");
  const slot0 = { from: row + 1, to: row + 3 };
  const slot1 = { from: row + 4, to: row + 6 };
  const want = cells(shapeAt(doc, slot0.from + 1, slot1.from + 1));
  assert.equal(want, "1:0 1:1");
  for (const a of [slot0.from, slot0.from + 1, slot0.to]) for (const h of [slot1.from, slot1.from + 1, slot1.to]) {
    assert.equal(cells(shapeAt(doc, a, h)), want, JSON.stringify([a, h]));
  }
});

// ---------------------------------------------------------------------------
// 生成器：容器 × 列数 × 对齐空白 × 首尾管道 × 短行 × 转义管道 × 端点类别 × 方向
// ---------------------------------------------------------------------------

interface GenCell { slot: [number, number]; content: [number, number]; }
interface GenRow { line: [number, number]; cells: GenCell[]; }
interface GenTable { doc: string; rows: GenRow[]; sep: [number, number]; columns: number; from: number; to: number; }

const CONTAINERS: { id: string; head: string; prefix: string }[] = [
  { id: "top", head: "", prefix: "" },
  { id: "indent", head: "", prefix: "  " },
  { id: "quote", head: "", prefix: "> " },
  { id: "callout", head: "> [!note]\n", prefix: "> " },
  { id: "list", head: "- 项\n\n", prefix: "  " },
  { id: "listQuote", head: "- 项\n\n  > 引\n  >\n", prefix: "  > " },
];

function genTable(cont: typeof CONTAINERS[number], columns: number, pad: boolean, outer: boolean, short: boolean, escaped: boolean): GenTable {
  const sp = pad ? " " : "";
  let doc = "前文。\n\n" + cont.head;
  const rows: GenRow[] = [];
  let sep: [number, number] = [0, 0];
  const values = (r: number) => Array.from({ length: columns }, (_, c) => (escaped && r === 1 && c === 0 ? "x\\|y" : "v" + r + c));
  const emitRow = (vals: string[], record: boolean) => {
    const lineFrom = doc.length;
    doc += cont.prefix;
    const cellsOut: GenCell[] = [];
    if (outer) doc += "|";
    vals.forEach((v, i) => {
      if (i > 0) doc += "|";
      const slotFrom = doc.length;
      doc += sp + v + sp;
      cellsOut.push({ slot: [slotFrom, doc.length], content: [slotFrom + sp.length, slotFrom + sp.length + v.length] });
    });
    if (outer) doc += "|";
    const lineTo = doc.length;
    doc += "\n";
    if (record) rows.push({ line: [lineFrom, lineTo], cells: cellsOut });
  };
  emitRow(values(0), true);
  const sepFrom = doc.length;
  doc += cont.prefix + (outer ? "|" : "") + Array.from({ length: columns }, () => sp + "---" + sp).join("|") + (outer ? "|" : "");
  sep = [sepFrom, doc.length];
  doc += "\n";
  emitRow(values(1), true);
  const shortVals = short ? values(2).slice(0, columns - 1) : values(2);
  emitRow(shortVals, true);
  if (!outer) {
    // 无首尾管道时 TableRow 节点起于首格文字（lezer 实测：行首的对齐空格与顶层前导缩进同类、在节点之外），
    // 止于行尾（含行尾空白）：首格 slot 从内容起，末格 slot 到行尾
    for (const r of rows) r.cells[0].slot[0] = r.cells[0].content[0];
  }
  if (short) {
    const r = rows[2];
    // 补列：零宽 slot 在该行 TableRow 末端（行尾）
    const end = r.line[1];
    r.cells.push({ slot: [end, end], content: [end, end] });
  }
  doc += "\n后文。\n";
  // 表的源码区间（Table 节点）：表头行容器前缀之后起，到末行行尾止
  return { doc, rows, sep, columns, from: outer ? rows[0].line[0] + cont.prefix.length : rows[0].cells[0].content[0], to: rows[rows.length - 1].line[1] };
}

/** 生成器自己的端点归属（不读生产表格模型）：返回 [行, 列, 钳后位置]；行 = -1 表示分隔行。 */
function owner(t: GenTable, pos: number): [number, number, number] {
  if (pos >= t.sep[0] && pos <= t.sep[1]) return [-1, -1, pos];
  const ri = t.rows.findIndex((r) => pos >= r.line[0] && pos <= r.line[1]);
  const row = t.rows[ri];
  const landing = (c: GenCell, end: boolean) => (c.content[1] > c.content[0] ? (end ? c.content[1] : c.content[0]) : Math.min(c.slot[0] + 1, c.slot[1]));
  const ci = row.cells.findIndex((c) => pos >= c.slot[0] && pos <= c.slot[1]);
  if (ci >= 0) return [ri, ci, pos];
  if (pos < row.cells[0].slot[0]) return [ri, 0, landing(row.cells[0], false)];
  return [ri, row.cells.length - 1, landing(row.cells[row.cells.length - 1], true)];
}

function endpoints(t: GenTable): number[] {
  const out = new Set<number>();
  for (const r of t.rows) {
    out.add(r.line[0]);
    out.add(r.line[1]);
    for (const c of r.cells) {
      out.add(c.slot[0]);
      out.add(c.slot[1]);
      out.add(c.content[0]);
      out.add(c.content[1]);
      if (c.content[1] - c.content[0] > 1) out.add(c.content[0] + 1);
    }
  }
  out.add(t.sep[0] + 1);
  out.add(t.sep[1] - 1);
  return [...out].sort((a, b) => a - b);
}

test("属性：形状全函数 + 与生成器独立算出的分类 / cell 集合 / 钳后区间逐一相等 + P7 线性不跨结构", () => {
  let samples = 0;
  for (const cont of CONTAINERS) for (const columns of [1, 2, 3, 5]) for (const pad of [true, false]) for (const outer of [true, false]) for (const short of [false, true]) for (const escaped of [false, true]) {
    if (!outer && columns === 1) continue; // 无管道的单列不是表
    if (short && columns === 1) continue;
    const t = genTable(cont, columns, pad, outer, short, escaped);
    const st = stateOf(t.doc);
    // 前提：这张表确实被渲染为 grid（否则生成器自身有误）
    const probe = selectionShape(stateOf(t.doc, t.rows[0].cells[0].content[0], t.rows[1].cells[0].content[0]));
    assert.equal(probe.kind, "rect", "fixture 不是 grid 表：" + JSON.stringify(t.doc));
    const eps = endpoints(t);
    for (const a of eps) for (const h of eps) {
      if (a === h) continue;
      samples++;
      const s = selectionShape(st.update({ selection: EditorSelection.single(a, h) }).state);
      const oa = owner(t, a), oh = owner(t, h);
      const label = JSON.stringify({ doc: t.doc, a, h });
      if (Math.min(a, h) <= t.from && Math.max(a, h) >= t.to) {
        // 完整包住先判（合同：按区间判定、先于端点归属）
        assert.equal(s.kind, "linear", "包住 " + label);
        if (s.kind === "linear") assert.deepEqual([s.anchor, s.head], [a, h], label);
        continue;
      }
      const sameCell = oa[0] >= 0 && oa[0] === oh[0] && oa[1] === oh[1];
      if (sameCell) {
        assert.equal(s.kind, "linear", label);
        if (s.kind !== "linear") continue;
        assert.deepEqual([s.anchor, s.head], [oa[2], oh[2]], label);
        // P7：区间落在同一 slot 内，不含换行
        const slot = t.rows[oa[0]].cells[oa[1]].slot;
        assert.ok(s.from >= slot[0] && s.to <= slot[1] && !t.doc.slice(s.from, s.to).includes("\n"), "P7 " + label);
        continue;
      }
      assert.equal(s.kind, "rect", label);
      if (s.kind !== "rect") continue;
      const rowA = oa[0] < 0 ? 0 : oa[0], rowH = oh[0] < 0 ? 0 : oh[0];
      let colA = oa[1], colH = oh[1];
      if (oa[0] < 0 && oh[0] < 0) { colA = 0; colH = t.columns - 1; }
      else if (oa[0] < 0) colA = colH;
      else if (oh[0] < 0) colH = colA;
      assert.deepEqual([s.rowTop, s.rowBottom, s.colLeft, s.colRight], [Math.min(rowA, rowH), Math.max(rowA, rowH), Math.min(colA, colH), Math.max(colA, colH)], label);
    }
  }
  assert.ok(samples > 20000, "样本数 " + samples);
});

test("属性：跨表格边界（端点在表前 / 表后段落）恒为组合，线性部分不含表前后空行", () => {
  for (const cont of CONTAINERS) for (const outer of [true, false]) {
    const t = genTable(cont, 3, true, outer, false, false);
    const st = stateOf(t.doc);
    const before = at(t.doc, "前文") + 1;
    const after = at(t.doc, "后文") + 1;
    for (const p of endpoints(t)) {
      if (p >= t.sep[0] && p <= t.sep[1]) continue;
      const pairs = [[before, p], [p, before], [after, p], [p, after]].filter(([a, h]) => !(Math.min(a, h) <= t.from && Math.max(a, h) >= t.to));
      for (const [a, h] of pairs) {
        const s = selectionShape(st.update({ selection: EditorSelection.single(a, h) }).state);
        const label = JSON.stringify({ doc: t.doc, a, h });
        assert.equal(s.kind, "combo", label);
        if (s.kind !== "combo") continue;
        for (const seg of s.linear) {
          const text = t.doc.slice(seg.from, seg.to);
          assert.ok(!/\n[ \t>]*\n/.test("\n" + text + "\n") || !text.includes("|"), "线性部分不得吃进表格行：" + label);
          assert.ok(!text.includes("|"), "线性部分不含表格源码：" + label);
          assert.ok(!/\n\s*$/.test(text) && !/^\s*\n/.test(text), "线性部分不含表前后空行：" + label + " " + JSON.stringify(text));
        }
      }
    }
  }
});

test("2.3 性能：1MB 文档 ⌘A 与表内矩形的形状判定只看两端所在的表", () => {
  const unit = "| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n\n段落文字段落文字段落文字。\n\n";
  let doc = "";
  while (doc.length < 1024 * 1024) doc += unit;
  doc += "| x | y |\n| --- | --- |\n| z | w |\n";
  const st = stateOf(doc);
  const all = st.update({ selection: EditorSelection.single(0, doc.length) }).state;
  const zi = doc.lastIndexOf("z");
  const rect = st.update({ selection: EditorSelection.single(zi, doc.lastIndexOf("w")) }).state;
  // 每次取一个新 state（同一选区）：selectionShape 按 state 缓存（评审 r1 P2-1），重复调用同一 state 只测到缓存命中。
  const time = (s: EditorState) => { let total = 0; for (let i = 0; i < 20; i++) { const fresh = s.update({}).state; const t0 = performance.now(); selectionShape(fresh); total += performance.now() - t0; } return total / 20; };
  selectionShape(all);
  const tAll = time(all);
  const tRect = time(rect);
  assert.equal(selectionShape(all).kind, "linear");
  assert.equal(selectionShape(rect).kind, "rect");
  console.log("[perf] 1MB ⌘A shape " + tAll.toFixed(3) + "ms / 末表矩形 " + tRect.toFixed(3) + "ms（doc " + doc.length + " 字符）");
  assert.ok(tAll < 8 && tRect < 8, "形状判定须远低于 16ms 帧预算：⌘A " + tAll + "ms，矩形 " + tRect + "ms");
});

test("评审 r1 P2-1：语法树只解析到前 100,000 字符（CodeMirror 的解析预读上限）时，1MB 文档的 ⌘A 不强推解析、形状仍正确；未解析区里的跨 cell 选区按线性（已知边界），解析推进后更正", async () => {
  const { ensureSyntaxTree } = await import("@codemirror/language");
  const unit = "| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n\n段落文字段落文字段落文字。\n\n";
  let doc = "";
  while (doc.length < 1024 * 1024) doc += unit;
  doc += "| x | y |\n| --- | --- |\n| z | w |\n";
  const base = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage, extensions: [GFM] })] });
  ensureSyntaxTree(base, 100_000, 5000);
  const timed = (anchor: number, head: number) => {
    const s = base.update({ selection: EditorSelection.single(anchor, head) }).state;
    const t0 = performance.now();
    const shape = selectionShape(s);
    return { shape, ms: performance.now() - t0 };
  };
  const all = timed(0, doc.length);
  assert.equal(all.shape.kind, "linear");
  const firstRect = timed(doc.indexOf("1 |"), doc.indexOf("3 |"));
  assert.equal(firstRect.shape.kind, "rect", "已解析区里的矩形照常判出");
  const zi = doc.lastIndexOf("z");
  const farRect = timed(zi, doc.lastIndexOf("w"));
  assert.equal(farRect.shape.kind, "linear", "未解析区：按线性处置，不为形状判定强推解析");
  console.log("[perf] 部分树：⌘A " + all.ms.toFixed(3) + "ms / 首表矩形 " + firstRect.ms.toFixed(3) + "ms / 末表（未解析）" + farRect.ms.toFixed(3) + "ms");
  assert.ok(all.ms < 4 && farRect.ms < 4, "部分树上不得阻塞：⌘A " + all.ms + "ms，末表 " + farRect.ms + "ms");
  ensureSyntaxTree(base, doc.length, 20_000);
  const parsed = base.update({ selection: EditorSelection.single(zi, doc.lastIndexOf("w")) }).state;
  assert.equal(selectionShape(parsed).kind, "rect", "解析推进后同一选区判为矩形");
});
