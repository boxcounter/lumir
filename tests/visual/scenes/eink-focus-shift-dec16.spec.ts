import { expect, test, type Page } from "@playwright/test";
import { boot } from "./popup-nav-openers";
import { fireHarnessEvent, lastUserMessage, openActionPanel } from "./harness-action-targets-nov27.fixture";
// Guards: openspec:ui-design-system/eink 降级规则
// Guards: openspec:harness/Harness composer、空态与运行提示排版
// Guards: openspec:harness/撤回最近一条用户消息

// 缺陷：eink 下 focus / hover 状态用 border-width 表达加粗。WebKit 在 DPR2 把 1.6px 取整到
// 1.5px（Chromium 取成 1px），focus-within 让 composer 盒高 +1px、整块上移；同一类问题在
// .lumir-hp-reason:focus、.lumir-hp-qcard:hover 与三个下划线输入框的 eink focus 上同形。
// 修法：状态切换不改 border-width，用不参与布局的 box-shadow 描边表达加粗。本文件在
// WebKit + deviceScaleFactor:2 下判（playwright.config.ts 的 webkit-realua 行登记）；
// chromium 这一支的 border 取整不同、看不见原缺陷，但同一份断言照样跑。
//
// 另：流式输出时 disabled 撤回钮曾以 opacity:.45 常驻可见（盖过 hover 才显形）。判它
// 未悬停不可见，悬停 / 键盘 focus-visible 才显现且仍以 0.45 表达禁用。
test.use({ deviceScaleFactor: 2 });

const ELEMENTS = {
  harness: ".lumir-harness",
  transcript: ".lumir-hp-transcript",
  composerArea: ".lumir-hp-composer-area",
  composerBox: ".lumir-hp-composer-box",
  ctl: ".lumir-hp-ctl",
  chip: ".lumir-hp-chip",
} as const;

type ElementName = keyof typeof ELEMENTS;

interface Reading {
  rect: { x: number; y: number; width: number; height: number; top: number; right: number; bottom: number; left: number };
  border: [string, string, string, string];
  boxShadow: string;
}

async function readGeometry(page: Page): Promise<Record<ElementName, Reading>> {
  return page.evaluate((selectors) => {
    const out: Record<string, Reading> = {};
    for (const [name, selector] of Object.entries(selectors)) {
      const el = document.querySelector(selector);
      if (el === null) throw new Error("找不到元素：" + selector);
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      out[name] = {
        rect: { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left },
        border: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
        boxShadow: cs.boxShadow,
      };
    }
    return out as Record<ElementName, Reading>;
  }, ELEMENTS);
}

async function settled(page: Page): Promise<void> {
  // 等两次 rAF 与 --dur-ui 过渡落定（与探针一致；不靠「读两次相同即稳定」）。
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.waitForTimeout(250);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

function expectSameGeometry(a: Record<ElementName, Reading>, b: Record<ElementName, Reading>, left: string, right: string, theme: string) {
  for (const name of Object.keys(ELEMENTS) as ElementName[]) {
    for (const field of ["x", "y", "width", "height", "top", "right", "bottom", "left"] as const) {
      const delta = Math.abs(a[name].rect[field] - b[name].rect[field]);
      expect(delta, `${theme} ${left}→${right} ${name}.rect.${field}：${a[name].rect[field]} → ${b[name].rect[field]}（Δ ${delta}）`).toBeLessThanOrEqual(0.01);
    }
    expect(b[name].border, `${theme} ${left}→${right} ${name} border-width`).toEqual(a[name].border);
  }
}

const DOC_CONTENT = ".editor-pane:not(:has(.lumir-harness)) .cm-content";
const COMPOSER_CONTENT = ".lumir-hp-composer .cm-content";

for (const theme of ["light", "dark", "eink"] as const) {
  test(`composer 焦点进出（doc→composer→doc）三态几何与 border-width 全等：${theme}`, async ({ page }) => {
    await boot(page, { harness: true });
    await page.locator(".lumir-hp-toggle").click();
    await expect(page.locator(".lumir-harness")).toBeVisible();
    await expect(page.locator(COMPOSER_CONTENT)).toBeVisible();
    await settled(page);
    // 预热一次完整的焦点进出：首次激活 pane 的一次性副作用（modeline 的 toc 读数等）先落定。
    await page.locator(COMPOSER_CONTENT).click();
    await settled(page);
    await page.locator(DOC_CONTENT).click();
    await settled(page);
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await settled(page);

    await page.locator(DOC_CONTENT).click();
    await settled(page);
    const before = await readGeometry(page);
    expect(await page.evaluate((sel) => document.activeElement?.closest(sel) !== null, DOC_CONTENT)).toBe(true);

    await page.locator(COMPOSER_CONTENT).click();
    await settled(page);
    const focused = await readGeometry(page);
    expect(await page.evaluate((sel) => document.activeElement?.closest(sel) !== null, COMPOSER_CONTENT)).toBe(true);

    await page.locator(DOC_CONTENT).click();
    await settled(page);
    const after = await readGeometry(page);
    expect(await page.evaluate((sel) => document.activeElement?.closest(sel) !== null, DOC_CONTENT)).toBe(true);

    expectSameGeometry(before, focused, "doc", "composer", theme);
    expectSameGeometry(focused, after, "composer", "doc", theme);
    expectSameGeometry(before, after, "doc", "doc", theme);

    // 加粗没有被删掉：只有 eink 的 composer focus 态有 0.6px 外描边（light / dark 走 accent 边框色）。
    if (theme === "eink") {
      expect(before.composerBox.boxShadow).toBe("none");
      expect(focused.composerBox.boxShadow).not.toBe("none");
      expect(focused.composerBox.boxShadow).toContain("0.6px");
      expect(after.composerBox.boxShadow).toBe("none");
    }
  });
}

async function opacityOf(page: Page, selector: string): Promise<number> {
  return page.locator(selector).evaluate((el) => Number.parseFloat(getComputedStyle(el).opacity));
}

test("流式中 disabled 撤回钮未悬停 opacity 为 0；hover 才显形为 0.45", async ({ page }) => {
  await openActionPanel(page);
  const user = lastUserMessage(page);
  const withdraw = user.locator(".lumir-hp-withdraw");
  await page.mouse.move(1, 1);
  await fireHarnessEvent(page, { type: "auto_turn_started" });
  await expect(withdraw).toBeDisabled();
  // 等 opacity 过渡（--dur-ui .12s）走完再判：否则 poll 会撞上过渡起点 0 而假绿。
  await settled(page);

  await expect.poll(() => opacityOf(page, ".lumir-hp-withdraw"), { timeout: 3000 }).toBe(0);

  await user.hover({ position: { x: 20, y: 12 } });
  await expect.poll(() => opacityOf(page, ".lumir-hp-withdraw"), { timeout: 3000 }).toBe(0.45);

  await page.mouse.move(1, 1);
  await expect.poll(() => opacityOf(page, ".lumir-hp-withdraw"), { timeout: 3000 }).toBe(0);

  // disabled 的 <button> 不在 Tab 序里，:focus-visible 不可达；CSS 仍保留
  // `.lumir-hp-withdraw:disabled:focus-visible`（与启用态的显形规则同形，不另造分支）。
});