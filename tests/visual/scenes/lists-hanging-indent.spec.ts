import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { configApplied, stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
// Guards: openspec:editor-live-preview/嵌套列表悬挂缩进的内容列递推

// 合同（change refine-list-hanging-indent-dec02）：嵌套列表的内容列按单位数递推——
// 顶层 = 本组 marker 宽；嵌套 = **父组内容列 + 1 个 marker 宽度单位 + 本组 marker 宽**。
// 本场景在真实渲染下量像素读数，判据分三层：
//   1. 递推本体：bodyChild = (parentBody / unitParent + 1) × unitChild + markerChild；
//      `unit` 由同深度的纯 bullet 标定链量得（marker 宽 = 2 个单位）。
//   2. 悬挂：marker 盒右缘与正文首字符都落在本行内容列（`padding-inline-start` = `--lp-list-body`）。
//   3. 不变量：文档字节不变、渲染层级仍是 1–4（解析深度未被压平）。
// 1 是对 +1/+2 有区分度的判据（+2 时差恰好 1 个单位）；2 / 3 是同一合同的不变量面。
//
// 主题 light / dark / eink 各跑一次（主题只换色，不换横向几何），每次再按 ⌘= 提高一档字号
// 复测（单位像素随字号变，系数 1 不变）。

const FIXTURE = [
  "# 列表缩进",
  "",
  "100. hundred marker width",
  "     10. ten level",
  "         9. nine level",
  "            - [x] task level",
  "",
  "- bullet one",
  "  - bullet two",
  "    - bullet three",
  "      - bullet four",
  "",
].join("\n");

interface ChainSpec {
  readonly text: string;
  readonly depth: number;
  /** 该组内容列按组内最大 marker 预分配的宽度（单位数：显示字符数 + 任务 3.5 + 尾 1）。 */
  readonly widthUnits: number;
}

/** 主链：ol 100. → 10. → 9. → task；每层 marker 位数不同。 */
const CHAIN: readonly ChainSpec[] = [
  { text: "hundred", depth: 1, widthUnits: 5 },
  { text: "ten level", depth: 2, widthUnits: 4 },
  { text: "nine level", depth: 3, widthUnits: 3 },
  { text: "task level", depth: 4, widthUnits: 5.5 },
];

/** 标定链：四层纯 bullet（glyph 1 字符 + 尾 1 = 2 个单位），用来量每层的单位像素。 */
const BULLETS: readonly ChainSpec[] = [
  { text: "bullet one", depth: 1, widthUnits: 2 },
  { text: "bullet two", depth: 2, widthUnits: 2 },
  { text: "bullet three", depth: 3, widthUnits: 2 },
  { text: "bullet four", depth: 4, widthUnits: 2 },
];

interface Row {
  readonly text: string;
  readonly depth: number;
  /** 行内 `--lp-list-body` 的像素值（正文起点）。 */
  readonly body: number;
  /** 行内 `--lp-list-marker` 的像素值（本组 marker 宽）。 */
  readonly marker: number;
  readonly padding: number;
  readonly lineLeft: number;
  readonly markerRight: number;
  readonly textX: number;
}

async function open(page: Page, theme: "light" | "dark" | "eink"): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "indent.md", kind: "file", size: FIXTURE.length, mtime_ms: 0 }],
    files: { "indent.md": FIXTURE },
    config: { theme },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="indent.md"]').click();
  await configApplied(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.locator(".cm-lp-list-marker")).toHaveCount(CHAIN.length + BULLETS.length);
  await page.evaluate(() => document.fonts.ready);
}

/** 一次 evaluate 读完整个矩阵（同一帧的读数，避免逐行读取跨越装饰重建）。 */
async function readRows(page: Page, specs: readonly ChainSpec[]): Promise<Row[]> {
  return page.evaluate((specs) => {
    const lines = [...document.querySelectorAll<HTMLElement>(".cm-lp-list-line")];
    return specs.map(({ text, depth }) => {
      const el = lines.find((line) => (line.textContent ?? "").includes(text));
      if (!el) throw new Error(`找不到列表行：${text}`);
      const style = el.getAttribute("style") ?? "";
      const body = Number(/--lp-list-body:\s*([\d.]+)px/.exec(style)?.[1]);
      const marker = Number(/--lp-list-marker:\s*([\d.]+)px/.exec(style)?.[1]);
      if (!Number.isFinite(body) || !Number.isFinite(marker)) {
        throw new Error(`读不到行内缩进变量（判 FAIL，不当成零）：${text} / ${style}`);
      }
      const markerEl = el.querySelector<HTMLElement>(".cm-lp-list-marker");
      if (!markerEl) throw new Error(`找不到 marker widget：${text}`);
      const markerBox = markerEl.getBoundingClientRect();
      const lineBox = el.getBoundingClientRect();
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let textX = Number.NaN;
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (markerEl.contains(node)) continue;
        const value = node.textContent ?? "";
        if (!value.trim()) continue;
        const range = document.createRange();
        range.setStart(node, 0);
        range.setEnd(node, 1);
        textX = range.getBoundingClientRect().x;
        break;
      }
      if (!Number.isFinite(textX)) throw new Error(`量不到正文首字符：${text}`);
      return {
        text,
        depth,
        body,
        marker,
        padding: Number.parseFloat(getComputedStyle(el).paddingInlineStart),
        lineLeft: lineBox.left,
        markerRight: markerBox.right,
        textX,
      };
    });
  }, specs);
}

/** 单位像素：标定链每层 marker 宽 / 2 个单位。 */
function unitsOf(bullets: readonly Row[]): number[] {
  return bullets.map((row) => row.marker / 2);
}

/** 逐层断言递推 + 悬挂对齐。`parentRows` 与 `rows` 同序（首行无父）。 */
function assertChain(rows: readonly Row[], specs: readonly ChainSpec[], units: readonly number[]): void {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const spec = specs[i];
    const unit = units[row.depth - 1];
    expect(unit, `depth ${row.depth} 的标定单位像素`).toBeGreaterThan(0);
    // 内容列以行内变量为准：padding 必须与它同值。
    expect(Math.abs(row.padding - row.body), `${row.text}：padding-inline-start == --lp-list-body`).toBeLessThanOrEqual(0.05);
    // 组宽 = 最大显示 marker 的字符数（+ 任务 3.5 + 尾 1）个单位——marker 宽度口径未变。
    expect(row.marker / unit, `${row.text}：marker 宽（单位数）`).toBeCloseTo(spec.widthUnits, 1);
    // 悬挂：marker 盒右缘与正文首字符都落在内容列。
    const bodyX = row.lineLeft + row.padding;
    expect(Math.abs(row.markerRight - bodyX), `${row.text}：marker 盒右缘 == 内容列`).toBeLessThanOrEqual(1);
    expect(Math.abs(row.textX - bodyX), `${row.text}：正文首字符 == 内容列`).toBeLessThanOrEqual(1);
    if (row.depth === 1) {
      expect(row.body, `${row.text}：顶层内容列 == 本组 marker 宽`).toBeCloseTo(row.marker, 1);
      continue;
    }
    const parent = rows[i - 1];
    const parentUnit = units[parent.depth - 1];
    const parentUnits = parent.body / parentUnit;
    const expected = (parentUnits + 1) * unit + row.marker;
    // +2 的实现会让实测值比这里多 1 个单位（默认字号约 7px）。
    expect(
      Math.abs(row.body - expected),
      `${row.text}：内容列 = 父内容列 ${parentUnits} 单位 + 1 单位 + 本组 marker ${spec.widthUnits} 单位`,
    ).toBeLessThanOrEqual(0.75);
    // 直接读「父内容列 → 子 marker 左缘」的差（换算回单位数）：恰好 1 个单位。
    const deltaUnits = (row.body - row.marker) / unit - parentUnits;
    expect(Math.abs(deltaUnits - 1), `${row.text}：父内容列 → 子 marker 左缘 MUST 恰为 1 个单位`).toBeLessThanOrEqual(0.1);
  }
}

/** 候选截图（仅当 env 置位）：只作 Alex 裁决材料，不进视觉基线。 */
async function capture(page: Page, theme: string): Promise<void> {
  const dir = process.env.LUMIR_HANGING_INDENT_CAPTURE;
  const tag = process.env.LUMIR_HANGING_INDENT_CAPTURE_TAG;
  if (!dir || !tag) return;
  mkdirSync(dir, { recursive: true });
  await page.addStyleTag({
    content: ".cm-cursor, .cm-dropCursor { visibility: hidden !important; } * { animation: none !important; transition: none !important; }",
  });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  await page.locator(".editor-pane").first().screenshot({ path: path.join(dir, `${tag}-${theme}.png`) });
}

for (const theme of ["light", "dark", "eink"] as const) {
  test(`列表内容列：每层 1 个单位递推，marker 与正文悬挂对齐（${theme}）`, async ({ page }) => {
    await open(page, theme);
    const bullets = await readRows(page, BULLETS);
    const chain = await readRows(page, CHAIN);
    const units = unitsOf(bullets);

    // 先截候选图再断言：反向必红跑（+2 实现）会在断言处停下，但 before 图仍需落盘。
    await capture(page, theme);

    // 标定链自身也是四层嵌套：同样必须满足 +1 递推（并且 depth 4 与 depth 3 同字号档）。
    assertChain(bullets, BULLETS, units);
    expect(units[3], "depth 4 与 depth 3 共用同一字号档（12.5px）").toBeCloseTo(units[2], 1);

    assertChain(chain, CHAIN, units);
    expect(chain.map((row) => row.depth), "渲染层级保持 1–4（解析深度未被压平）").toEqual([1, 2, 3, 4]);
    expect(await page.locator(".cm-lp-list-line").count(), "列表行数不变").toBe(CHAIN.length + BULLETS.length);
    expect(await readDocument(page), "渲染不改写文档字节").toBe(FIXTURE);

    // 字号 +1 档：单位像素随字号变，系数 1 不变。
    const before = chain.map((row) => row.body);
    await page.locator(".cm-content").click();
    await page.keyboard.press("Meta+=");
    await expect
      .poll(async () => (await readRows(page, CHAIN))[0].body, { timeout: 5000 })
      .not.toBe(before[0]);
    const zoomBullets = await readRows(page, BULLETS);
    const zoomChain = await readRows(page, CHAIN);
    const zoomUnits = unitsOf(zoomBullets);
    expect(zoomUnits[0], "提高字号后单位像素应变大").toBeGreaterThan(units[0]);
    assertChain(zoomBullets, BULLETS, zoomUnits);
    assertChain(zoomChain, CHAIN, zoomUnits);
    expect(await readDocument(page), "字号变化不改写文档字节").toBe(FIXTURE);
  });
}
