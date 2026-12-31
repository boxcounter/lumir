import { expect, test } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:app-startup/首启面不独占合成层
// Guards: openspec:editor-live-preview/公式渲染库按需加载

// change trim-resident-memory-jan01：两条常驻内存优化的结构判据。
// 内存读数本身归 perf（scripts/perf/memory.mjs）；这里只判「优化手段在场」，防回退。

const RESTORING: VaultFixture = { entries: [], restorePending: true, lastVault: "/mock/restoring-vault" };

test("首启面用 absolute 定位且覆盖整窗", async ({ page }) => {
  await stubTauri(page, null);
  await page.goto("/");
  await expect(page.locator("#startup.startup-first-run")).toBeVisible();
  const box = await page.evaluate(() => {
    const el = document.querySelector("#startup") as HTMLElement;
    const r = el.getBoundingClientRect();
    return { position: getComputedStyle(el).position, x: r.x, y: r.y, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight };
  });
  expect(box.position).toBe("absolute");
  expect(box.x).toBeCloseTo(0, 1);
  expect(box.y).toBeCloseTo(0, 1);
  expect(box.w).toBeCloseTo(box.vw, 1);
  expect(box.h).toBeCloseTo(box.vh, 1);
});

test("非首启启动面仍为 fixed", async ({ page }) => {
  await stubTauri(page, RESTORING);
  await page.goto("/");
  await expect(page.locator("#startup")).toBeVisible();
  await expect(page.locator("#startup.startup-first-run")).toHaveCount(0);
  const position = await page.evaluate(() => getComputedStyle(document.querySelector("#startup") as Element).position);
  expect(position).toBe("fixed");
});

const PLAIN_MD = "# 标题\n\n没有公式的正文。\n";
const MATH_MD = "# 数学\n\n行内 $E=mc^2$ 结束。\n\n$$\nx^2\n$$\n";

async function openDoc(page: import("@playwright/test").Page, name: string, text: string): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: name, kind: "file", size: text.length, mtime_ms: 0 }],
    files: { [name]: text },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${name}"]`).click();
}

/** 页面已加载的脚本里是否含 KaTeX 库代码。按内容判（库内部函数名 `__renderToDomTree`，本仓源码不含），不按文件名：
 *  急加载时 KaTeX 被打进主 chunk、不会出现单独的 katex 文件，按文件名判会假绿。 */
async function katexCodeLoaded(page: import("@playwright/test").Page): Promise<boolean> {
  return page.evaluate(async () => {
    const urls = performance.getEntriesByType("resource").map((e) => e.name).filter((n) => /\.(m?js)(\?|$)/.test(n));
    for (const url of [...new Set(urls)]) {
      const text = await (await fetch(url)).text();
      if (text.includes("__renderToDomTree")) return true;
    }
    return false;
  });
}

test("无公式文档不加载 KaTeX", async ({ page }) => {
  await openDoc(page, "plain.md", PLAIN_MD);
  await expect(page.locator(".cm-content")).toContainText("没有公式的正文");
  await page.waitForTimeout(300);
  expect(await katexCodeLoaded(page)).toBe(false);
});

test("含公式文档：KaTeX 按需加载后渲染", async ({ page }) => {
  await openDoc(page, "math.md", MATH_MD);
  await expect(page.locator(".cm-lp-math-inline .katex")).toHaveCount(1);
  await expect(page.locator(".cm-lp-math-block .katex-display")).toHaveCount(1);
  await expect(page.locator(".cm-lp-math-pending")).toHaveCount(0);
  await expect(page.locator(".cm-lp-math-fallback")).toHaveCount(0);
  expect(await katexCodeLoaded(page)).toBe(true);
});