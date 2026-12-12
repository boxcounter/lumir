// 表格全屏「智能折行」的列宽求解（change propose-table-fullscreen-wrap-dec11）。纯函数、无 DOM、Node 可测。
//
// 问题：全屏可用宽 W 固定，表自然宽超出 W 时，把 W 分给各列。三个愿望不能同时成立——
//   (a) 填满 W；(b) 保序：多数内容很短的列不得比多数内容较长的列更宽；(c) 已放得下的列保持自然宽。
// 取舍次序（Alex 2026-12-11 裁决 F1）：保序 > 填满 > 已放得下的列保持自然宽度；即宁可让一列有
// 行尾留白，也不让短内容的列比长内容的列更宽。
//
// 本文件是 F1（保序填满，贪心）的**唯一实现**；两种快照来源（编辑器 grid / 对话面板 <table>）
// 的适配（src/table-fullscreen.ts）只产出本文件的输入，MUST NOT 各带一份常数
//（REVIEW.md「同一语义两处真源」条）。算法的参考实现与数据对账见
// .local/probes/table-wrap-dec11/sim-fill.mjs（tests/unit/table-wrap-widths.test.ts 以其输出为期望）。
//
// 输入是已经量好的**文本宽度**（调用方用画布 measureText 量，单测用确定性模型），不是 DOM：
// 一个单元格被切成「不可再断单元」序列（CJK 每字一个单元，字间可断；拉丁按空格分词，词内不可断，
// 超宽词按 overflow-wrap:anywhere 逐字符拆）。估计偏差只会让某列多折或少折一行，不会裁切——
// 最终折行由浏览器按轨道宽度完成。

/** 典型宽度取数据行自然宽的这一分位（nearest-rank）。选 0.8 是为了让个别离群格不进典型宽。
 *  无先例、只经合成表检验（design §6）；与下面几个常数同处一地，便于 dogfood 调参。 */
export const WRAP_QUANTILE = 0.8;
/** 离群格最多折几行：列宽抬到「该列所有格子至多折 K 行」所需的最小宽度（不超过自然宽）。 */
export const WRAP_MAX_LINES = 4;
/** 可读下限（一）：至少容纳这么多个 CJK 字。 */
export const WRAP_FLOOR_CJK_CHARS = 4;
/** 可读下限（二）：该列最长不可断单元的宽度，封顶于此（像素）。 */
export const WRAP_FLOOR_WORD_CAP = 100;
/**
 * 文本宽度估计的安全余量（像素，每列加在内边距上）。估计（画布 measureText）与浏览器真实排版之间有
 * 子像素级偏差，而一个「刚好放得下」的格子只差 0.1px 就会在空格 / CJK 字间折行（真机 WKWebView 的
 * 「行 1」折成「行」「1」就是这个形态）。1px 覆盖子像素偏差，代价是每列至多多出 1px 留白。
 */
export const WRAP_MEASURE_SLACK = 1;
/** 填满阶段向前找「第一个使总行数下降的宽度」的步长（像素）。 */
export const WRAP_GROW_STEP = 2;
/** 填满阶段外层迭代上限（防御）。 */
const GROW_GUARD = 400;
/** 剩余宽度小于它时视为分完（像素）。 */
const SPARE_EPS = 0.5;

/** 一个不可再断单元：宽度 + 它前面是否有空格（有则与前一单元之间隔一个空格宽）。 */
export interface WrapUnit {
  readonly w: number;
  readonly sp: boolean;
}

/** 一个单元格：单元序列 + 该格字体下的空格宽。 */
export interface WrapCell {
  readonly units: readonly WrapUnit[];
  readonly space: number;
}

export interface WrapInput {
  /** rows[r][c]：必须是矩形（适配层把短行补空格子）。表头行在最前。 */
  readonly rows: readonly (readonly WrapCell[])[];
  /** 前几行是表头：计入「自然宽 / 可读下限 / 折行数」，不计入典型宽度的分位。 */
  readonly headerRows: number;
  /** 单元格水平内边距合计（像素）；适配层从计算样式读，不在这里写常量。 */
  readonly padding: number;
  /** 一个 CJK 字的宽度（像素），可读下限用。 */
  readonly cjkWidth: number;
  /**
   * 各列在**不折行态**下的真实渲染宽（像素，含内边距），由适配层在点击时（含折行态下窗口变化的重求解）
   * 每列读一次（O(列数)，不逐格读）。画布估计的自然宽只是估计：编辑器 grid 的 cell 有 `min-inline-size: 7ch`
   * （窄内容的列因此比文本自然宽宽，「行 1」只有约 25px、列却是 7ch + 内边距），字体回退 / 字距 / 子像素取整
   * 也会让估计偏小。真实宽作为该列自然宽 max 的下界；其中「短列」（全部格子的文本都在可读下限之内）的可读
   * 下限直接取它的 max，所以短列的宽度结构性地 ≥ 默认态真实宽，不依赖估计准不准。含长内容的列不在此列：
   * 它们本来就要在 [可读下限, 自然宽] 之间折行。
   */
  readonly naturalWidths?: readonly number[];
  /** 估计安全余量，缺省 WRAP_MEASURE_SLACK；单测对账 sim-fill 时置 0。 */
  readonly slack?: number;
}

export interface WrapSolution {
  /** 各列的自然宽合计不超过可用宽：不需要折行，widths 即各列自然宽。 */
  readonly fits: boolean;
  /** 各列像素宽（含内边距）。fits 为假时合计等于可用宽，除非可读下限合计已超过它。 */
  readonly widths: readonly number[];
}

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef\u3000-\u303f]/;

export function isCjkChar(ch: string): boolean {
  return CJK_RE.test(ch);
}

/**
 * 文本 → 单元格。`measure(s)` 返回字符串 s 在该格字体下的宽度（不含字距）；`letterSpacing` 是每个
 * 字符额外加的字距（像素，表头有）。空格不计入单元，记在「它后面那个单元」的 `sp` 上。
 */
export function cellOfText(text: string, measure: (s: string) => number, letterSpacing = 0): WrapCell {
  const units: WrapUnit[] = [];
  let word = "";
  let pendingSpace = false;
  const flush = (): void => {
    if (word === "") return;
    units.push({ w: measure(word) + letterSpacing * [...word].length, sp: pendingSpace });
    word = "";
    pendingSpace = false;
  };
  for (const ch of text) {
    if (isCjkChar(ch)) {
      flush();
      units.push({ w: measure(ch) + letterSpacing, sp: pendingSpace });
      pendingSpace = false;
    } else if (ch === " ") {
      flush();
      pendingSpace = true;
    } else {
      word += ch;
    }
  }
  flush();
  return { units, space: measure(" ") + letterSpacing };
}

function naturalOf(cell: WrapCell): number {
  let sum = 0;
  cell.units.forEach((unit, i) => {
    sum += unit.w + (i > 0 && unit.sp ? cell.space : 0);
  });
  return sum;
}

function longestOf(cell: WrapCell): number {
  let longest = 0;
  for (const unit of cell.units) if (unit.w > longest) longest = unit.w;
  return longest;
}

/** 贪心折行：返回该格在可用内容宽 `avail` 下占几行。超宽单元按 overflow-wrap:anywhere 逐字符拆。 */
function linesOf(cell: WrapCell, avail: number): number {
  if (cell.units.length === 0) return 1;
  const room = Math.max(avail, 1);
  let n = 1;
  let cur = 0;
  for (const unit of cell.units) {
    const gap = cur > 0 && unit.sp ? cell.space : 0;
    if (cur + gap + unit.w <= room + 1e-6) {
      cur += gap + unit.w;
      continue;
    }
    if (unit.w > room) {
      const extra = Math.ceil(unit.w / room);
      if (cur > 0) n++;
      n += extra - 1;
      cur = unit.w - (extra - 1) * room;
      continue;
    }
    n++;
    cur = unit.w;
  }
  return n;
}

const sum = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0);

interface Prepared {
  readonly input: WrapInput;
  /** 内边距 + 安全余量：全部「内容宽 ↔ 列宽」换算只用这一个量。 */
  readonly pad: number;
  readonly cols: number;
  /** 各列自然宽的最大值 + 内边距。 */
  readonly max: number[];
  /** 各列可读下限（不超过 max）。 */
  readonly floor: number[];
  /** 各列数据行自然宽（升序）。 */
  readonly data: number[][];
}

function prepare(input: WrapInput): Prepared {
  const cols = input.rows[0]?.length ?? 0;
  const pad = input.padding + (input.slack ?? WRAP_MEASURE_SLACK);
  const naturals = input.naturalWidths ?? [];
  const max: number[] = [];
  const floor: number[] = [];
  const data: number[][] = [];
  for (let c = 0; c < cols; c++) {
    let widest = 0;
    let longest = 0;
    const column: number[] = [];
    input.rows.forEach((row, r) => {
      const cell = row[c];
      if (cell === undefined) return;
      const natural = naturalOf(cell);
      if (natural > widest) widest = natural;
      const lw = longestOf(cell);
      if (lw > longest) longest = lw;
      if (r >= input.headerRows) column.push(natural);
    });
    column.sort((a, b) => a - b);
    const estimated = widest + pad;
    const m = Math.max(estimated, naturals[c] ?? 0);
    max.push(m);
    const readable = Math.max(WRAP_FLOOR_CJK_CHARS * input.cjkWidth, Math.min(longest, WRAP_FLOOR_WORD_CAP)) + pad;
    // 「短列」：全部格子的文本都在可读下限之内（估计宽 ≤ 可读下限）。这类列没有任何折行的理由，下限直接取
    // 它的真实列宽——否则默认态的 7ch 最小宽比「4 个 CJK 字 + 内边距」还宽时（字体的 ch 更大），收缩段会把
    // 它压到可读下限、小于默认宽。长内容的列照旧在 [可读下限, 自然宽] 之间由求解决定。
    floor.push(estimated <= readable ? m : Math.min(m, readable));
    data.push(column);
  }
  return { input, pad, cols, max, floor, data };
}

/** 数据行自然宽的第 Q 分位（nearest-rank）。数据行 ≥3 时名次不超过 n−1：至少排除最大的一行，
 *  使 3–4 行的小表也能识别单个离群格。无数据行时取该列最大自然宽。 */
function typicalOf(p: Prepared, c: number): number {
  const column = p.data[c];
  const n = column.length;
  if (n === 0) return p.max[c] - p.pad;
  const rank = n >= 3 ? Math.min(Math.ceil(WRAP_QUANTILE * n), n - 1) : n;
  return column[Math.max(0, rank - 1)];
}

/** 总行数 = 各行「行内各格行数的最大值」之和。 */
function totalHeight(p: Prepared, widths: readonly number[]): number {
  let h = 0;
  for (const row of p.input.rows) {
    let m = 1;
    for (let c = 0; c < p.cols; c++) m = Math.max(m, linesOf(row[c], widths[c] - p.pad));
    h += m;
  }
  return h;
}

/** 二分：使第 c 列所有格子至多折 k 行的最小宽度（在 [floor, max] 内）。 */
function needFor(p: Prepared, c: number, k: number): number {
  const ok = (w: number): boolean => p.input.rows.every((row) => linesOf(row[c], w - p.pad) <= k);
  let lo = p.floor[c];
  let hi = p.max[c];
  if (!ok(hi)) return hi;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/**
 * 目标宽的保序修正：「离群格最多折 K 行」的抬升（need(K)）可能让典型宽度很小的列比典型宽度更大的列
 * 还宽——例如列 A 仅一格 60 字、其余 2 字，列 B 全是 12 字，need(K) 把 A 抬到 216px 而 B 自然宽只有
 * 176px。规格把保序列为 MUST、折行数只是 SHOULD，所以这里按典型宽度从大到小，把每列压到不超过任一
 * 典型宽度比它大的列（已定稿）的目标宽；压不过可读下限。
 */
function capByOrder(target: readonly number[], typical: readonly number[], floor: readonly number[]): number[] {
  const out = target.slice();
  const order = typical.map((_, i) => i).sort((a, b) => typical[b] - typical[a]);
  for (const c of order) {
    let cap = Infinity;
    for (let j = 0; j < out.length; j++) if (typical[j] > typical[c] + 1e-6) cap = Math.min(cap, out[j]);
    out[c] = Math.min(out[c], Math.max(cap, floor[c]));
  }
  return out;
}

/** 规格的「保序」关系：A 的典型宽度比 B 小 20% 以上。 */
const ORDER_RATIO = 0.8;
const ORDER_TOLERANCE = 1;

function hasOrderViolation(widths: readonly number[], key: readonly number[]): boolean {
  for (let a = 0; a < widths.length; a++) {
    for (let b = 0; b < widths.length; b++) {
      if (key[a] < key[b] * ORDER_RATIO && widths[a] > widths[b] + ORDER_TOLERANCE) return true;
    }
  }
  return false;
}

/**
 * 保序的下限：可读下限本身可能不保序（长词把典型宽度小的列的下限抬得比典型宽度大的列还高），此时
 * 收缩段在「下限」与「目标」之间的线性插值会颠倒顺序。把每列的下限抬到不低于任一「典型宽度比它小
 * 20% 以上」的列的下限：抬高只增不减，可读下限因此始终成立；代价是合计下限可能超过 W，此时取下限、
 * 表仍略超宽（保序 > 填满，规格取舍次序）。只在朴素收缩结果违序时才用（见 solveWrapWidths），
 * 其余情形与参考实现逐列一致。
 */
export function orderedFloors(floor: readonly number[], key: readonly number[]): number[] {
  return floor.map((f, c) => {
    let lifted = f;
    for (let a = 0; a < floor.length; a++) if (key[a] < key[c] * ORDER_RATIO) lifted = Math.max(lifted, floor[a]);
    return lifted;
  });
}

/** 在可读下限与目标之间按同一比例线性收缩，使合计等于 W；合计下限已超过 W 时取下限。 */
function shrinkTo(floor: readonly number[], target: readonly number[], W: number): number[] {
  if (W <= sum(floor)) return floor.slice();
  const t = (W - sum(floor)) / (sum(target) - sum(floor));
  return floor.map((v, i) => v + t * (target[i] - v));
}

/** 保序上限：第 c 列的宽度不得超过任一「典型宽度比它大」的列的当前宽度。 */
function orderCap(typical: readonly number[]): (c: number, w: readonly number[]) => number {
  return (c, w) => {
    let m = Infinity;
    for (let j = 0; j < w.length; j++) if (typical[j] > typical[c] + 1e-6) m = Math.min(m, w[j]);
    return m;
  };
}

/** 贪心：把 spare 分给「仍在折行」的列；每轮选「下一个能降低总行数的宽度」性价比最高的列加宽。 */
function growWrapping(
  p: Prepared,
  start: readonly number[],
  spareIn: number,
  capOf: (c: number, w: readonly number[]) => number,
): { w: number[]; spare: number } {
  const w = start.slice();
  let spare = spareIn;
  for (let guard = 0; guard < GROW_GUARD && spare > SPARE_EPS; guard++) {
    const h0 = totalHeight(p, w);
    let best: { c: number; x: number; r: number } | null = null;
    for (let c = 0; c < p.cols; c++) {
      const limit = Math.min(p.max[c], capOf(c, w), w[c] + spare);
      for (let x = w[c] + WRAP_GROW_STEP; x <= limit + 1e-6; x += WRAP_GROW_STEP) {
        const trial = w.slice();
        trial[c] = x;
        const dh = h0 - totalHeight(p, trial);
        if (dh > 0) {
          const r = dh / (x - w[c]);
          if (best === null || r > best.r) best = { c, x, r };
          break;
        }
      }
    }
    if (best === null) break;
    spare -= best.x - w[best.c];
    w[best.c] = best.x;
  }
  return { w, spare };
}

/**
 * 求各列像素宽（F1 保序填满，贪心）。
 *
 *   1. Σ自然宽 ≤ W：不折行，原样返回（fits）。
 *   2. 目标宽 target = clamp(max(典型宽, need(K)), 可读下限, 自然宽)，再做一遍保序修正（capByOrder）。
 *      Σtarget ≥ W：在可读下限与 target 之间按比例收缩到恰好 W（Σ可读下限 ≥ W 时取下限，此时表仍略超宽，
 *      保留横向滚动兜底）。
 *   3. Σtarget < W：把空余分给仍在折行的列（性价比最高者先加宽，且不得超过任一典型宽度比它大的
 *      列的当前宽度）；仍有剩余时按典型宽度的比例分给所有列（可能产生列内留白，这是规格接受的代价）。
 *
 * 保序是 MUST，可读下限也是 MUST，二者在极端表上会冲突（一列典型宽度很小、却有一个长词把下限顶高，
 * 旁边一列自然宽比这个下限还窄）。先按参考实现的步骤求一遍；结果违序时用 orderedFloors 抬高下限再求
 * 一遍，仍违序时再把剩余宽度的权重换成随典型宽单调的量——抬高后的下限仍不低于原下限，代价由
 * 「保序 > 填满」承担（表可能略超宽或某列有留白）。每一遍之后都检查保序，不是只检查第一遍。
 */
export function solveWrapWidths(input: WrapInput, available: number): WrapSolution {
  const p = prepare(input);
  if (p.cols === 0) return { fits: true, widths: [] };
  const W = available;
  if (sum(p.max) <= W) return { fits: true, widths: p.max.slice() };
  if (!(W > 0)) return { fits: false, widths: p.floor.slice() };

  // 保序的比较键用**未夹下限**的典型自然宽：典型宽度 28px 的列与 68px 的列都被可读下限抬到 68 之后
  // 就分不出先后，而规格比的是典型宽度本身。目标宽 / 填满用夹过 [下限, 自然宽] 的版本。
  const rawTypical = p.max.map((_, c) => typicalOf(p, c));
  const needs = p.max.map((_, c) => Math.min(p.max[c], needFor(p, c, WRAP_MAX_LINES)));

  const pass = (floor: readonly number[], byRaw: boolean): number[] => {
    const typical = p.max.map((m, c) => Math.min(m, Math.max(floor[c], rawTypical[c] + p.pad)));
    const target = capByOrder(
      typical.map((v, c) => Math.max(v, needs[c], floor[c])),
      rawTypical,
      floor,
    );
    if (sum(target) >= W) return shrinkTo(floor, target, W);
    let { w, spare } = growWrapping(p, target, W - sum(target), orderCap(rawTypical));
    if (spare > SPARE_EPS) {
      // 剩余宽度按典型宽度的比例分。参考实现用夹过 [下限, 自然宽] 的典型宽；夹过之后「典型宽小、下限高」的列
      // 权重反而更大，会把顺序再颠倒一次，第三遍改用未夹的典型宽（随典型宽单调）。
      const weight = byRaw ? rawTypical.map((v) => v + p.pad) : typical;
      const total = sum(weight);
      w = w.map((v, i) => v + (spare * weight[i]) / total);
    }
    return w;
  };

  // 三遍，逐遍放宽，直到不违序：①参考实现的步骤；②抬高违序列的下限（保序 > 可读下限的绝对值 > 填满）；
  // ③在②的基础上，剩余宽度改按随典型宽单调的权重分。②③的结果仍违序时（理论上不会：下限、目标、增量都
  // 已按典型宽单调）取③，由单测的多种子随机表兜底。
  const first = pass(p.floor, false);
  if (!hasOrderViolation(first, rawTypical)) return { fits: false, widths: first };
  const lifted = orderedFloors(p.floor, rawTypical);
  const second = pass(lifted, false);
  if (!hasOrderViolation(second, rawTypical)) return { fits: false, widths: second };
  return { fits: false, widths: pass(lifted, true) };
}
