// src/table-wrap-widths.ts 的单测（change propose-table-fullscreen-wrap-dec11，tasks 1.2 / 1.3）。
//
// 期望值来源：.local/probes/table-wrap-dec11/sim-fill.mjs 的 F1 输出（sim-fill-output.md，合成表 ×
// 两个窗口宽度）。这里复刻同一组生成器与同一个确定性宽度模型（CJK 字 13.5px、拉丁字符 7px、空格
// 3.4px、内边距 14px），因此求解函数的输出可以和模拟逐列对账；再在每个组合上验证规格的可测不变量
//（和为 W、不低于可读下限、保序、确定性）——对账防「悄悄改了算法」，不变量防「对账的期望本身错了」。
//
// 判据纪律（REVIEW.md「断言等价于子串」条）：每条不变量断言都配了「必须判红的输入」——
// 见文件末尾的 mutant 组：把保序步骤换成 F3（空余全给仍在折行的列）后，保序断言必须红。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WRAP_FLOOR_CJK_CHARS,
  WRAP_FLOOR_WORD_CAP,
  WRAP_MEASURE_SLACK,
  cellOfText,
  orderedFloors,
  solveWrapWidths,
} from "../../src/table-wrap-widths.ts";
import type { WrapCell, WrapInput } from "../../src/table-wrap-widths.ts";

// ---- 与 sim-fill.mjs 同一个宽度模型 ----
const CJK = 13.5;
const LAT = 7.0;
const SP = 3.4;
const PAD = 14;
const isCjk = (ch: string): boolean => /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef\u3000-\u303f]/.test(ch);
const simMeasure = (s: string): number => {
  let w = 0;
  for (const ch of s) w += ch === " " ? SP : isCjk(ch) ? CJK : LAT;
  return w;
};

function toInput(table: { header: string[]; rows: string[][] }): WrapInput {
  const cell = (text: string): WrapCell => cellOfText(text, simMeasure);
  return {
    rows: [table.header.map(cell), ...table.rows.map((r) => r.map(cell))],
    headerRows: 1,
    padding: PAD,
    cjkWidth: CJK,
    slack: 0, // 对账 sim-fill.mjs（无安全余量的参考实现）；余量与 minContent 另有专门用例
  };
}

// ---- 与 sim-fill.mjs 同一组生成器 ----
const cjkPool = "天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏闰余成岁律吕调阳云腾致雨露结为霜金生丽水玉出昆冈剑号巨阙珠称夜光果珍李柰菜重芥姜";
function cjkStr(n: number, seed: number): string {
  let s = "";
  for (let i = 0; i < n; i++) s += cjkPool[(seed * 7 + i * 3) % cjkPool.length];
  return s;
}
const wordsPool = ["alpha", "beta", "review", "needs", "blocked", "infra", "ticket", "done", "pending", "quick", "brown", "fox", "deploy", "rollback", "owner", "migration"];
function phrase(nw: number, seed: number): string {
  const a: string[] = [];
  for (let i = 0; i < nw; i++) a.push(wordsPool[(seed * 5 + i * 3) % wordsPool.length]);
  return a.join(" ");
}
const shortA = ["苹果", "香蕉汁", "橙", "西瓜皮", "梨子", "桃"];
type T = { header: string[]; rows: string[][] };

function alexWide(n = 24): T {
  const rows: string[][] = [];
  for (let i = 0; i < n; i++) rows.push([shortA[i % 6], cjkStr(36 + (i % 9), i)]);
  rows[Math.floor(n / 2)][0] = cjkStr(80, 3);
  return { header: ["列A", "列B"], rows };
}
function mixedWide(n = 24): T {
  const rows: string[][] = [];
  for (let i = 0; i < n; i++) rows.push([String(100 + i), shortA[i % 6], cjkStr(24 + (i % 7), i + 11), phrase(3 + (i % 4), i), "https://example.com/docs/" + "x".repeat(40 + (i % 9))]);
  rows[Math.floor(n / 2)][1] = cjkStr(36, 5);
  rows[2][3] = phrase(28, 2);
  return { header: ["ID", "名称", "说明", "Notes", "链接"], rows };
}
function midTable(n = 16): T {
  const rows: string[][] = [];
  for (let i = 0; i < n; i++) rows.push([shortA[i % 6], cjkStr(54 + (i % 7), i + 2), phrase(6 + (i % 4), i + 1), String(1000 + i)]);
  return { header: ["名称", "说明", "备注", "编号"], rows };
}
function narrowTable(n = 8): T {
  const rows: string[][] = [];
  for (let i = 0; i < n; i++) rows.push([shortA[i % 6], cjkStr(8 + (i % 3), i), String(10 + i)]);
  return { header: ["名称", "说明", "数量"], rows };
}
function heavyOutlier3(n = 24): T {
  const rows: string[][] = [];
  for (let i = 0; i < n; i++) rows.push([cjkStr(3 + (i % 3), i), cjkStr(30 + (i % 7), i + 4), cjkStr(40 + (i % 7), i + 9)]);
  rows[Math.floor(n / 2)][0] = cjkStr(60, 8);
  return { header: ["A", "B", "C"], rows };
}
function barely4(n = 24): T {
  const rows: string[][] = [];
  for (let i = 0; i < n; i++) rows.push([cjkStr(3 + (i % 3), i), cjkStr(36 + (i % 5), i + 4), cjkStr(28 + (i % 5), i + 9), shortA[i % 6]]);
  rows[Math.floor(n / 2)][0] = cjkStr(50, 8);
  return { header: ["A", "B", "C", "D"], rows };
}
function noOutlier3(n = 24): T {
  const rows: string[][] = [];
  for (let i = 0; i < n; i++) rows.push([cjkStr(30 + (i % 9), i), cjkStr(30 + (i % 9), i + 4), cjkStr(24 + (i % 6), i + 9)]);
  return { header: ["A", "B", "C"], rows };
}
function twoColMild(n = 24): T {
  const rows: string[][] = [];
  for (let i = 0; i < n; i++) rows.push([shortA[i % 6], cjkStr(50 + (i % 9), i)]);
  rows[Math.floor(n / 2)][0] = cjkStr(40, 3);
  return { header: ["列A", "列B"], rows };
}

const WINDOWS = { "窗口1280": 1280 - 130, "窗口1728": 1728 - 130 } as const;

/** sim-fill-output.md 的 F1 行（四舍五入到整数）；null = 自然宽放得下，按钮不显示。 */
const EXPECTED: Record<string, Record<keyof typeof WINDOWS, number[] | null>> = {
  三列重离群: { 窗口1280: [193, 421, 535], 窗口1728: [425, 515, 658] },
  四列略超宽: { 窗口1280: [181, 507, 407, 55], 窗口1728: [368, 647, 518, 65] },
  三列无离群: { 窗口1280: [412, 412, 326], 窗口1728: null },
  两列轻离群: { 窗口1280: [292, 858], 窗口1728: null },
  两列放大: { 窗口1280: [554, 596], 窗口1728: [601, 997] },
  五列混合: { 窗口1280: [35, 119, 322, 261, 413], 窗口1728: [36, 260, 422, 333, 546] },
  中宽表: { 窗口1280: [55, 713, 341, 42], 窗口1728: null },
  窄表: { 窗口1280: null, 窗口1728: null },
};
const GENERATORS: Record<string, () => T> = {
  三列重离群: heavyOutlier3,
  四列略超宽: barely4,
  三列无离群: noOutlier3,
  两列轻离群: twoColMild,
  两列放大: alexWide,
  五列混合: mixedWide,
  中宽表: midTable,
  窄表: narrowTable,
};

// ---- 规格不变量的独立判据（不复用求解内部的任何函数） ----
const naturalOf = (cell: WrapCell): number => cell.units.reduce((s, u, i) => s + u.w + (i > 0 && u.sp ? cell.space : 0), 0);
function columnStats(input: WrapInput) {
  const cols = input.rows[0].length;
  const out: { max: number; typical: number; floorCap: number; floorDesign: number }[] = [];
  for (let c = 0; c < cols; c++) {
    const all = input.rows.map((r) => naturalOf(r[c]));
    const data = all.slice(input.headerRows).sort((a, b) => a - b);
    const n = data.length;
    // 规格第 4 条：数据行不足 3 行时取最大值；3 行及以上至少排除最大的一行
    const rank = n >= 3 ? Math.min(Math.ceil(0.8 * n), n - 1) : n;
    const longest = Math.max(...input.rows.map((r) => Math.max(0, ...r[c].units.map((u) => u.w))));
    const max = Math.max(...all) + input.padding;
    // 规格第 3 条（下限）：「4 个 CJK 字宽 + 右内边距」与「该列自然宽」中较小者；design §3.1 在此之上
    // 再加「最长不可断单元（封顶 100px）」。这里两个都算：规格下限是必须守的底线，design 下限用来判断
    // 「合计下限已超过 W」这一例外（此时填满与保序都让位给可读性，表仍略超宽）。
    const floorSpec = Math.min(max, WRAP_FLOOR_CJK_CHARS * input.cjkWidth + input.padding);
    const floorDesign = Math.min(max, Math.max(WRAP_FLOOR_CJK_CHARS * input.cjkWidth, Math.min(longest, WRAP_FLOOR_WORD_CAP)) + input.padding);
    out.push({ max, typical: data[rank - 1], floorCap: floorSpec, floorDesign });
  }
  return out;
}

/** 规格第 4 条的反例列表：A 的典型宽比 B 小 20% 以上，却 A 宽 > B 宽 + 1px。**没有任何豁免**——规格第 4 条
 *  没有「顶在可读下限上就不算」这一条；下限与保序冲突时由求解端抬高另一列的下限（orderedFloors），不由判据放水。 */
function orderViolations(input: WrapInput, widths: readonly number[]): string[] {
  const stats = columnStats(input);
  const out: string[] = [];
  for (let a = 0; a < widths.length; a++) {
    for (let b = 0; b < widths.length; b++) {
      if (stats[a].typical < stats[b].typical * 0.8 && widths[a] > widths[b] + 1) out.push(a + ">" + b);
    }
  }
  return out;
}

for (const [name, make] of Object.entries(GENERATORS)) {
  for (const [wname, W] of Object.entries(WINDOWS) as [keyof typeof WINDOWS, number][]) {
    const expected = EXPECTED[name][wname];
    test(`与 sim-fill.mjs 对账：${name} × ${wname}（可用宽 ${W}）`, () => {
      const input = toInput(make());
      const solved = solveWrapWidths(input, W);
      if (expected === null) {
        // 自然宽放得下：不折行，原样返回各列自然宽（合计不超过 W）
        assert.equal(solved.fits, true);
        assert.ok(solved.widths.reduce((s, x) => s + x, 0) <= W + 1e-6);
        return;
      }
      assert.equal(solved.fits, false);
      assert.deepEqual(solved.widths.map((w) => Math.round(w)), expected);
    });

    test(`不变量：${name} × ${wname}——和为 W、不低于可读下限、保序、确定性`, () => {
      const input = toInput(make());
      const solved = solveWrapWidths(input, W);
      const stats = columnStats(input);
      if (solved.fits) {
        assert.deepEqual(solved.widths.map((w) => Math.round(w)), stats.map((s) => Math.round(s.max)));
        return;
      }
      const total = solved.widths.reduce((s, x) => s + x, 0);
      // 第 2 条填满：合计等于 W（容差 1px）；可读下限合计已超过 W 的表不在此列（下面单独一条）
      assert.ok(Math.abs(total - W) <= 1, `合计 ${total} 应等于 ${W}`);
      // 第 3 条可读下限（容差 1px，收缩段的线性插值落在下限之上）
      solved.widths.forEach((w, c) => assert.ok(w >= stats[c].floorCap - 1 || w >= stats[c].max - 1, `列 ${c} 宽 ${w} 低于下限 ${stats[c].floorCap}`));
      // 第 4 条保序
      assert.deepEqual(orderViolations(input, solved.widths), []);
      // 确定性：同输入同输出
      assert.deepEqual(solveWrapWidths(toInput(make()), W).widths, solved.widths);
    });
  }
}

test("分支：自然宽合计不超过可用宽时原样返回（fits），不论模型多宽", () => {
  const input = toInput(narrowTable());
  const solved = solveWrapWidths(input, 5000);
  assert.equal(solved.fits, true);
  // 与「刚好等于」的边界同侧：W 恰为合计时也不折行
  const total = solved.widths.reduce((s, x) => s + x, 0);
  assert.equal(solveWrapWidths(input, total).fits, true);
  assert.equal(solveWrapWidths(input, total - 1).fits, false);
});

test("分支：可读下限合计已超过 W 时取下限（表仍略超宽，横向滚动兜底）", () => {
  const input = toInput(mixedWide());
  const stats = columnStats(input);
  const solved = solveWrapWidths(input, 100);
  assert.equal(solved.fits, false);
  const total = solved.widths.reduce((s, x) => s + x, 0);
  assert.ok(total > 100, "合计下限已超过 W，不得硬塞进 W");
  solved.widths.forEach((w, c) => assert.ok(w >= Math.min(stats[c].max, stats[c].floorCap) - 1e-6));
  // 与「恰好放不下」的另一侧对照：给足 W 时同一张表合计等于 W
  const roomy = solveWrapWidths(input, 1150);
  assert.ok(Math.abs(roomy.widths.reduce((s, x) => s + x, 0) - 1150) <= 1);
});

test("小表规则：数据行 ≥3 时典型宽度至少排除最大的一行（单个离群格不进典型宽）", () => {
  // 列 A：三个数据行 2 / 2 / 60 字——排除最大的一行后典型宽取 2 字；列 B 恒 12 字
  const mk = (aLen: number[]): T => ({
    header: ["A", "B"],
    rows: aLen.map((n, i) => [cjkStr(n, i), cjkStr(12, i + 5)]),
  });
  const withOutlier = toInput(mk([2, 2, 60]));
  const noOutlier = toInput(mk([2, 2, 2]));
  const W = 400;
  const a = solveWrapWidths(withOutlier, W);
  const b = solveWrapWidths(noOutlier, W);
  assert.equal(a.fits, false);
  // 保序：A 的典型宽（2 字）远小于 B（12 字），离群格不得把 A 撑得比 B 宽
  assert.deepEqual(orderViolations(withOutlier, a.widths), []);
  assert.ok(a.widths[0] <= a.widths[1] + 1, `A ${a.widths[0]} 不得宽于 B ${a.widths[1]}`);
  // 数据行不足 3 行时取最大值：两行数据里的离群格计入典型宽，A 因此可以比 B 宽
  const two = toInput({ header: ["A", "B"], rows: [[cjkStr(2, 0), cjkStr(12, 5)], [cjkStr(60, 1), cjkStr(12, 6)]] });
  const c = solveWrapWidths(two, 400);
  assert.ok(c.widths[0] > c.widths[1], `两行数据时离群格计入典型宽：A ${c.widths[0]} 应宽于 B ${c.widths[1]}`);
  // 无离群对照（正观测）：三行都短时 A 远窄于 B（保证上面的「不宽于」不是恒真）
  assert.ok(b.widths[0] < b.widths[1] - 50);
});

test("naturalWidths：窄内容列的列宽不低于它的真实渲染宽（编辑器 cell 的 7ch），不被压到文本估计宽以下", () => {
  // 第 1 列只有「行 N」（估计自然宽约 24px + 内边距），但真实渲染宽是 7ch + 内边距 = 61.6（真机缺陷现场：
  // 求解给了 39.9，「行 1」在空格处折成「行」「1」）
  const table: T = {
    header: ["值", "说明", "备注"],
    rows: Array.from({ length: 6 }, (_, i) => [`行 ${i + 1}`, cjkStr(30, i), cjkStr(40, i + 3)]),
  };
  const base = toInput(table);
  const real = 61.6;
  const withReal: WrapInput = { ...base, naturalWidths: [real, 0, 0] };
  const W = 700; // 自然宽远超 W，必须折行
  const plain = solveWrapWidths(base, W);
  const guarded = solveWrapWidths(withReal, W);
  assert.equal(plain.fits, false);
  assert.ok(plain.widths[0] < real - 10, `无真实宽时第 1 列被压到估计宽附近：${plain.widths[0]}（正观测：这就是缺陷形态）`);
  assert.ok(guarded.widths[0] >= real - 1e-6, `有真实宽时第 1 列 ${guarded.widths[0]} 不得低于 ${real}`);
  assert.ok(Math.abs(guarded.widths.reduce((s, x) => s + x, 0) - W) <= 1, "仍然填满");
  // 真实宽小于估计宽时不起作用（只是下界）
  const lower = solveWrapWidths({ ...base, naturalWidths: [1, 1, 1] }, W);
  assert.deepEqual(lower.widths.map(Math.round), plain.widths.map(Math.round));
});

test("安全余量：缺省每列多留 WRAP_MEASURE_SLACK，自然宽下刚好放得下的格子在求解宽度里有富余", () => {
  const table = narrowTable();
  const exact = solveWrapWidths({ ...toInput(table), slack: 0 }, 5000);
  const slacked = solveWrapWidths({ ...toInput(table), slack: undefined }, 5000);
  exact.widths.forEach((w, c) => assert.equal(Math.round((slacked.widths[c] - w) * 1000) / 1000, WRAP_MEASURE_SLACK));
  assert.equal(WRAP_MEASURE_SLACK >= 1, true);
});

test("估计说放得下、真实布局放不下（naturalWidths 合计 > W ≥ 估计合计）：仍走折行求解并保序，不按自然宽等比放大", () => {
  // 列 A：多数 2 字、一格 30 字（估计自然宽 419）；列 B：每格 12 字（估计 176，真实渲染 236）。
  // 估计合计 595 ≤ W=600 < 真实合计 655。等比放大会让列 A（max 大）比列 B 宽——正是要避免的形态。
  const table: T = {
    header: ["A", "B"],
    rows: Array.from({ length: 8 }, (_, i) => [i === 4 ? cjkStr(30, 1) : cjkStr(2, i), cjkStr(12, i + 5)]),
  };
  const input: WrapInput = { ...toInput(table), naturalWidths: [419, 236] };
  const W = 600;
  assert.equal(solveWrapWidths(toInput(table), W).fits, true, "正观测：只看估计，这张表『放得下』");
  const solved = solveWrapWidths(input, W);
  assert.equal(solved.fits, false);
  assert.ok(Math.abs(solved.widths.reduce((s, x) => s + x, 0) - W) <= 1);
  assert.ok(solved.widths[1] >= 236 - 1e-6, "列 B 不低于真实渲染宽");
  assert.deepEqual(orderViolations(input, solved.widths), []);
  assert.ok(solved.widths[0] <= solved.widths[1] + 1, `离群格撑大的列 A（${solved.widths[0]}）不得宽于列 B（${solved.widths[1]}）`);
  // 对照：等比放大（旧兜底）的结果会违序——判据在变异体上必须判假
  const scaled = [419, 176].map((w) => (w * W) / 595);
  assert.deepEqual(orderViolations(input, scaled), ["0>1"]);
});

test("短列的下限 = 真实列宽：默认态最小宽（7ch）大于「4 个 CJK 字 + 内边距」时也不被压到可读下限", () => {
  // 评审合成字宽的复现：列 0 只有「行 N」，真实默认宽 75.3（比 4×13.5+14+1 = 69 的可读下限宽），
  // 修前收缩段把它压到 69.0；修后短列的下限取真实宽 75.3。
  const table: T = {
    header: ["值", "说明", "备注"],
    rows: Array.from({ length: 6 }, (_, i) => [`行 ${i + 1}`, cjkStr(30, i), cjkStr(40, i + 3)]),
  };
  const input: WrapInput = { ...toInput(table), slack: 1, naturalWidths: [75.3, 0, 0] };
  const W = 700;
  const solved = solveWrapWidths(input, W);
  assert.equal(solved.fits, false);
  assert.ok(solved.widths[0] >= 75.3 - 1e-6, `短列宽 ${solved.widths[0]} 不得小于默认态真实宽 75.3`);
  assert.ok(Math.abs(solved.widths.reduce((s, x) => s + x, 0) - W) <= 1, "仍然填满");
  // 对照：长内容的列（第 2、3 列）照旧在可读下限以上收缩，没有被一并钉死在自然宽
  assert.ok(solved.widths[1] < 30 * CJK, "长内容列仍参与收缩");
});

// ---- 反向必红：变异体上同一条判据必须判假（design §7 的第一个反例） ----
/** F3 变异体：忽略保序，把全部空余给「自然宽最大的列」（等价于「直接把空余全给离群列」）。 */
function mutantFillOutlier(input: WrapInput, W: number): number[] {
  const stats = columnStats(input);
  const base = stats.map((s) => Math.min(s.max, Math.max(s.floorCap, s.typical)));
  const spare = W - base.reduce((s, x) => s + x, 0);
  const widest = stats.reduce((best, s, i) => (s.max > stats[best].max ? i : best), 0);
  return base.map((v, i) => (i === widest ? v + spare : v));
}

test("反向必红：把空余全给离群列（F3 变异体）时，保序判据必须判假", () => {
  const input = toInput(alexWide());
  const W = WINDOWS["窗口1728"];
  // 正观测：真实现满足保序
  assert.deepEqual(orderViolations(input, solveWrapWidths(input, W).widths), []);
  // 变异体：列 A（典型宽 2–3 字、自然宽被一个 80 字离群格撑大）拿走全部空余 ⇒ 宽于列 B ⇒ 判据必须报反例
  const mutated = mutantFillOutlier(input, W);
  assert.deepEqual(orderViolations(input, mutated), ["0>1"], `变异体宽度 ${mutated.map(Math.round)}`);
});

// ---- 随机表的不变量（固定种子，确定性）：规格的可测不变量对任意输入成立，不只对上面几张手选表 ----
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
function randomTable(rand: () => number): T {
  const cols = 2 + Math.floor(rand() * 5);
  const rows = 3 + Math.floor(rand() * 28);
  const kinds = Array.from({ length: cols }, () => Math.floor(rand() * 4));
  const cell = (kind: number, outlier: boolean): string => {
    const scale = outlier ? 4 : 1;
    if (kind === 0) return cjkStr(Math.max(1, Math.floor(rand() * 4 * scale) + 1), Math.floor(rand() * 50));
    if (kind === 1) return cjkStr(Math.floor(rand() * 20 * scale) + 8, Math.floor(rand() * 50));
    if (kind === 2) return phrase(Math.floor(rand() * 5 * scale) + 1, Math.floor(rand() * 50));
    return "https://example.com/" + "x".repeat(Math.floor(rand() * 30 * scale) + 5);
  };
  const header = kinds.map((_, c) => `H${c}`);
  const body: string[][] = [];
  for (let r = 0; r < rows; r++) body.push(kinds.map((k) => cell(k, rand() < 0.04)));
  return { header, rows: body };
}

test("随机表（7 个固定种子 × 250 张 × 6 个宽度比例）：填满、可读下限、保序在任意输入上成立", () => {
  const SEEDS = [20261211, 1, 2, 3, 777, 12345, 99991];
  let checked = 0;
  const failures: string[] = [];
  for (const seed of SEEDS) {
  const rand = prng(seed);
  for (let i = 0; i < 250; i++) {
    const input = toInput(randomTable(rand));
    const stats = columnStats(input);
    const maxTotal = stats.reduce((s, x) => s + x.max, 0);
    for (const frac of [0.35, 0.6, 0.8, 0.9, 0.95, 0.97]) {
      const W = Math.floor(maxTotal * frac);
      const solved = solveWrapWidths(input, W);
      if (solved.fits) continue;
      checked++;
      const total = solved.widths.reduce((s, x) => s + x, 0);
      const floorTotal = stats.reduce((s, x) => s + x.floorDesign, 0);
      // 合计 ≠ W 只有两种合法原因：可读下限合计已超过 W，或保序把下限抬高之后合计超过 W（保序 > 填满）
      const liftedTotal = orderedFloors(stats.map((x) => x.floorDesign), stats.map((x) => x.typical)).reduce((s, x) => s + x, 0);
      if (floorTotal < W && liftedTotal < W && Math.abs(total - W) > 1) failures.push(`#${i} 填满：合计 ${total.toFixed(1)} ≠ ${W}`);
      solved.widths.forEach((w, c) => {
        if (w < Math.min(stats[c].max, stats[c].floorCap) - 1) failures.push(`#${i} 下限：列 ${c} 宽 ${w.toFixed(1)}`);
      });
      const violations = orderViolations(input, solved.widths);
      if (violations.length > 0) failures.push(`seed ${seed} #${i} W=${W} 保序：${violations.join(",")} 宽度 ${solved.widths.map(Math.round)} 典型 ${stats.map((s) => Math.round(s.typical))}`);
    }
  }
  }
  assert.ok(checked > 400, `正观测：确实有 ${checked} 个需要折行的组合被检验`);
  assert.deepEqual(failures.slice(0, 5), []);
});
