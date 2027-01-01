import { expect, test, type Page } from "@playwright/test";
import { configApplied, stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:ui-design-system/应用骨架布局
// Guards: openspec:multi-tabs/标签栏的显示与形态

// 标题栏两槽与 pane 分隔条的对齐不变量（change fix-titlebar-slot-align-jan01）：
//   分栏态（文档 + harness，或文档 + 文档）下，右槽（harness 段 / 右 pane 标签条）的左缘
//   与分隔条 hairline 的中线偏差 ≤ 1px；对任意窗口宽、DPR、分隔条比例、侧栏宽度与侧栏收起恒成立。
// 缺陷现场（Alex 2027-01-01，27 寸 5K 近乎全屏）：旧实现让两槽与两 pane 挂同一份 flexGrow，
// 偏差随比例变化（0.3 时 +1.7px、0.72 时 −2.9px）；侧栏收起时约为 traffic 宽 ×（1 − 比例）——
// 1:1 时约 80px、0.72 时约 42px；与窗口宽、DPR 无关。
// 测量读数见 change 的 proposal.md。

test.use({ deviceScaleFactor: async ({ browserName }, use) => use(browserName === "webkit" ? 2 : 1) });

const DOC = "# 对齐笔记\n\n正文一段。\n";
const NAMES = Array.from({ length: 8 }, (_, i) => `align-note-${i}-with-a-longer-name.md`);
const VAULT: VaultFixture = {
  entries: NAMES.map((path) => ({ path, kind: "file" as const, size: DOC.length, mtime_ms: 0 })),
  files: Object.fromEntries(NAMES.map((name) => [name, DOC])),
  links: {},
  config: { keys: { F2: "pane.split", F3: "pane.close" } },
};

/** 窗口宽（CSS px）：常规 1200（出厂窗口）、14 寸、16 寸、27 寸 5K 逻辑宽近乎全屏、更宽。 */
const WIDTHS = [1200, 1512, 1728, 2560, 3008];
const RATIOS = [0.2, 0.3, 0.5, 0.72, 0.8];

interface Reading { hairline: number; slotLeft: number; slotClass: string }

/** 分隔条 hairline 中线与右槽左缘（一次 evaluate 取全）。读不到返回 null，调用方判 FAIL。 */
async function read(page: Page): Promise<Reading | null> {
  return page.evaluate(() => {
    const divider = document.querySelector<HTMLElement>(".pane-divider");
    if (divider === null) return null;
    const slots = [...document.querySelectorAll<HTMLElement>(".titlebar > .tabstrip, .titlebar > .lumir-hp-seg")]
      .filter((el) => !el.hidden && getComputedStyle(el).display !== "none");
    if (slots.length !== 2) return null;
    const before = getComputedStyle(divider, "::before");
    const hairline = divider.getBoundingClientRect().left + parseFloat(before.left) + parseFloat(before.width) / 2;
    return { hairline, slotLeft: slots[1].getBoundingClientRect().left, slotClass: slots[1].className };
  });
}

async function expectAligned(page: Page, label: string): Promise<void> {
  // 窗口 / 侧栏变化后的对齐经 ResizeObserver 补一次：等状态，不等时间。
  await expect
    .poll(async () => {
      const r = await read(page);
      return r === null ? Number.POSITIVE_INFINITY : Math.abs(r.slotLeft - r.hairline);
    }, { message: `${label}：右槽左缘与分隔条中线偏差应 ≤ 1px（读不到按 FAIL）`, timeout: 2000 })
    .toBeLessThanOrEqual(1);
}

/** 把分隔条拖到 pane 容器的比例 ratio 处（真实指针序列，与用户拖拽同一路径）。 */
async function dragTo(page: Page, ratio: number): Promise<void> {
  const divider = (await page.locator(".pane-divider").boundingBox())!;
  const editor = (await page.locator(".pane-editor").boundingBox())!;
  const y = divider.y + 60;
  await page.mouse.move(divider.x + divider.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(editor.x + editor.width * ratio, y, { steps: 4 });
  await page.mouse.up();
}

async function sweep(page: Page, tag: string): Promise<void> {
  for (const ratio of RATIOS) {
    await page.setViewportSize({ width: 2560, height: 1380 });
    await dragTo(page, ratio);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expectAligned(page, `${tag} ratio=${ratio} width=${width}`);
    }
  }
}

async function boot(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await page.goto("/");
  for (const name of NAMES.slice(0, 5)) await page.locator(`.ft-row[title="${name}"]`).click();
  await configApplied(page);
  await page.waitForTimeout(80);
}

test("harness 段左缘与分隔条对齐：窗口宽 × 比例 × 侧栏宽度 × 侧栏收起", async ({ page }) => {
  await boot(page);
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-hp-seg")).toBeVisible();
  await expectAligned(page, "harness 首开（1:1）");
  await sweep(page, "harness");
  // 侧栏自定义宽度（拖拽与配置写的是同一个 token）。
  await page.evaluate(() => document.documentElement.style.setProperty("--layout-sidebar-w", "311px"));
  await sweep(page, "harness 侧栏 311px");
  await page.evaluate(() => document.documentElement.style.setProperty("--layout-sidebar-w", "236px"));
  // 侧栏收起：traffic 区按内容取宽、网格首列归 0——两者不等宽仍须对齐。
  await page.locator(".lumir-hp-composer .cm-content").click();
  await page.keyboard.press("Meta+b");
  await expect(page.locator(".app-shell")).toHaveClass(/is-sidebar-hidden/);
  await sweep(page, "harness 侧栏收起");
  await page.keyboard.press("Meta+b");
  await expect(page.locator(".app-shell")).not.toHaveClass(/is-sidebar-hidden/);
  await expectAligned(page, "harness 侧栏展开");
  // 收起 harness 后标题栏回到单 pane：两槽的 inline flex 全部清空（单 pane 几何逐像素不变的前提）。
  await page.keyboard.press("Meta+Shift+A");
  await expect(page.locator(".pane-divider")).toHaveCount(0);
  const inline = await page.evaluate(() => (document.querySelector(".titlebar > .tabstrip") as HTMLElement).style.cssText);
  expect(inline, "单 pane 时标签条不留 inline 布局样式").toBe("");
});

test("双文档 pane 的右槽左缘与分隔条对齐：窗口宽 × 比例", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("F2");
  await expect(page.locator(".pane-divider")).toBeVisible();
  await page.locator(`.ft-row[title="${NAMES[6]}"]`).click();
  await expect(page.locator(".tabstrip").nth(1).locator(".tab")).toHaveCount(1);
  await sweep(page, "doc+doc");
});

/** 单 pane 零残留：标题栏里所有在场的槽都不带 inline 布局样式（单 pane 几何逐像素不变的前提）。 */
async function expectNoSlotResidue(page: Page, label: string): Promise<void> {
  const inline = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".titlebar > .tabstrip")].map((el) => el.style.cssText),
  );
  expect(inline.length, `${label}：单 pane 恰一条标签条`).toBe(1);
  expect(inline, `${label}：单 pane 时标签条不留 inline 布局样式`).toEqual([""]);
}

test("侧栏收起后再开 harness：首帧即对齐", async ({ page }) => {
  await boot(page);
  await page.setViewportSize({ width: 2560, height: 1380 });
  await page.locator(".cm-content").first().click();
  await page.keyboard.press("Meta+b");
  await expect(page.locator(".app-shell")).toHaveClass(/is-sidebar-hidden/);
  await page.keyboard.press("Meta+Shift+A");
  await expect(page.locator(".lumir-hp-seg")).toBeVisible();
  await expectAligned(page, "侧栏收起后开 harness（1:1）");
  await dragTo(page, 0.72);
  await expectAligned(page, "侧栏收起后开 harness，拖到 0.72");
});

test("双文档直接切 harness：并 pane 后开 harness，对齐成立", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("F2");
  await expect(page.locator(".pane-divider")).toBeVisible();
  await page.locator(`.ft-row[title="${NAMES[6]}"]`).click();
  // 保持 1:1 不拖：并 pane（左 pane 变满宽）再开 harness（回到一半）发生在同一个任务里，
  // 左 pane 宽度净变化为 0，ResizeObserver 不回调——首帧对齐只能靠开合时的同步对齐。
  await expectAligned(page, "双文档 1:1");
  await page.keyboard.press("Meta+Shift+A");
  await expect(page.locator(".lumir-hp-seg")).toBeVisible();
  await expect(page.locator(".titlebar > .tabstrip")).toHaveCount(1);
  await expectAligned(page, "双文档切 harness");
  await page.setViewportSize({ width: 2560, height: 1380 });
  await expectAligned(page, "双文档切 harness 后放大窗口");
});

test("双文档收回单 pane：标题栏零残留", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("F2");
  await expect(page.locator(".pane-divider")).toBeVisible();
  await page.locator(`.ft-row[title="${NAMES[6]}"]`).click();
  await dragTo(page, 0.72);
  await expectAligned(page, "双文档 0.72");
  await page.keyboard.press("F3");
  await expect(page.locator(".pane-divider")).toHaveCount(0);
  await expectNoSlotResidue(page, "双文档收回");
});

test("只有 traffic 区变宽（pane 行不动）也重新对齐", async ({ page }) => {
  await boot(page);
  await page.setViewportSize({ width: 2560, height: 1380 });
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-hp-seg")).toBeVisible();
  await page.locator(".lumir-hp-composer .cm-content").click();
  await page.keyboard.press("Meta+b");
  await expect(page.locator(".app-shell")).toHaveClass(/is-sidebar-hidden/);
  await expectAligned(page, "侧栏收起");
  // 侧栏收起时 traffic 区按内容取宽：只加长产品名（换语言 / 标识块装载的同类几何变化），
  // 窗口与 pane 行都不动——只有 traffic 观察能让两槽重新对齐。
  const before = await page.evaluate(() => {
    const pane = document.querySelector<HTMLElement>(".editor-pane-row > .editor-pane")!;
    const traffic = document.querySelector<HTMLElement>(".titlebar-traffic")!;
    const w = { pane: pane.getBoundingClientRect().width, traffic: traffic.getBoundingClientRect().width };
    (document.querySelector(".ti-name") as HTMLElement).textContent = "Lumir Wider Identity Block";
    return w;
  });
  await expect
    .poll(() => page.evaluate(() => document.querySelector<HTMLElement>(".titlebar-traffic")!.getBoundingClientRect().width))
    .toBeGreaterThan(before.traffic + 40);
  const paneAfter = await page.evaluate(() => document.querySelector<HTMLElement>(".editor-pane-row > .editor-pane")!.getBoundingClientRect().width);
  expect(paneAfter, "pane 行不动（本用例只让 traffic 区变化）").toBeCloseTo(before.pane, 1);
  await expectAligned(page, "只有 traffic 区变宽");
});
