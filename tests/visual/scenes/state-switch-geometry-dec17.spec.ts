import { expect, test, type Page } from "@playwright/test";
import { configApplied, stubTauri } from "./tauri-stub";
// Guards: openspec:ui-design-system/状态切换不改变盒几何

// WebKit 对小数边框在双倍密度下的取整与 Chromium 单倍密度不同。
test.use({ deviceScaleFactor: async ({ browserName }, use) => use(browserName === "webkit" ? 2 : 1) });

type Theme = "light" | "dark" | "eink";

async function openFiles(page: Page, theme: Theme, names: string[]) {
  await stubTauri(page, {
    entries: names.map((path) => ({ path, kind: "file", size: 4, mtime_ms: 0 })),
    files: Object.fromEntries(names.map((name) => [name, "body"])),
    links: {},
    config: { theme },
  });
  await page.goto("/");
  await configApplied(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  for (const [index, name] of names.entries()) {
    await page.locator(`.ft-row[title="${name}"]`).click({ modifiers: index ? ["Meta"] : [] });
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function boxes(page: Page, selector: string, count: number) {
  const elements = page.locator(selector);
  await expect(elements).toHaveCount(count);
  return elements.evaluateAll(async (els) => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return els.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      if (!el.isConnected || !width || !height) throw new Error(`不可测量：${el.className}`);
      return [x, y, width, height];
    });
  });
}

for (const theme of ["light", "dark", "eink"] as const) {
  for (const alphabet of ["abcdefghij", "WMmw", "标签名称测试", "a标W签m"]) {
    test(`${theme} 切换标签不移动标签与关闭按钮：${alphabet}`, async ({ page }) => {
      const names = [1, 6, 18, 40].map((len) => alphabet.repeat(len).slice(0, len) + ".md");
      await openFiles(page, theme, names);
      const tabs = page.locator(".tab");
      await expect(tabs).toHaveCount(names.length);
      await expect(tabs.last()).toHaveClass(/is-active/);
      const read = () => boxes(page, ".tab, .tab-close", names.length * 2);
      const initial = await read();
      for (const index of [0, 2, 1, 3]) {
        await tabs.nth(index).locator(".tab-open").click();
        await expect(tabs.nth(index)).toHaveClass(/is-active/);
        await expect(tabs.nth(index).locator(".tab-name")).toHaveCSS("font-weight", "500");
        expect(await read(), `切换到 ${names[index]}`).toEqual(initial);
      }
    });
  }

  test(`${theme} 进入和退出按键捕获不挤压搜索框`, async ({ page }) => {
    await openFiles(page, theme, ["keys.md"]);
    await page.locator(".cm-content").first().click();
    await page.keyboard.press("Meta+/");
    const capture = page.locator(".lumir-bindings-capture");
    await expect(capture).toBeVisible();
    const read = () => boxes(page, ".lumir-bindings-capture, .lumir-bindings-input", 2);
    const initial = await read();
    for (const pressed of ["true", "false"]) {
      await capture.click();
      await expect(capture).toHaveAttribute("aria-pressed", pressed);
      if (theme === "eink" && pressed === "true") {
        await expect(capture).toHaveCSS("box-shadow", /inset/);
      }
      expect(await read()).toEqual(initial);
    }
  });
}
