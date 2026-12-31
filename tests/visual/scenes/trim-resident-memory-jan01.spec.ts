import { expect, test } from "@playwright/test";
import { logEvents, stubTauri, type VaultFixture } from "./tauri-stub";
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
  // absolute 与 fixed 等几何的前提：文档不可滚动（scroll 高度不超过视口，滚动后位置不变）
  const scroll = await page.evaluate(() => {
    window.scrollTo(0, 10_000);
    return { y: window.scrollY, sh: document.documentElement.scrollHeight, vh: innerHeight };
  });
  expect(scroll.y).toBe(0);
  expect(scroll.sh).toBeLessThanOrEqual(scroll.vh);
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
/** 拦截 KaTeX 模块请求（构建产物 / dev 两种路径），按 handler 处置。 */
async function routeKatex(
  page: import("@playwright/test").Page,
  handler: (route: import("@playwright/test").Route) => Promise<void>,
): Promise<void> {
  await page.route(/\/(assets\/katex-[^/]*\.js|node_modules\/.*katex\/dist\/katex\.m?js|@fs\/.*katex\/dist\/katex\.m?js)(\?.*)?$/, handler);
}

test("加载中显示原文、无失败样式；放行后不经任何输入自动渲染", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let requested = false;
  await routeKatex(page, async (route) => {
    requested = true;
    await gate;
    await route.continue();
  });
  await openDoc(page, "math.md", MATH_MD);
  await expect.poll(() => requested).toBe(true);
  // 加载中：行内与块级都按原文显示，没有渲染结果，也没有失败样式
  await expect(page.locator(".cm-lp-math-inline.cm-lp-math-pending")).toHaveText("$E=mc^2$");
  await expect(page.locator(".cm-lp-math-block.cm-lp-math-pending")).toContainText("x^2");
  await expect(page.locator(".katex")).toHaveCount(0);
  await expect(page.locator(".cm-lp-math-fallback")).toHaveCount(0);
  // 稳定一段时间仍是 pending（不是被别的重建顺手换掉的）
  await page.waitForTimeout(500);
  await expect(page.locator(".cm-lp-math-pending")).toHaveCount(2);
  release();
  await expect(page.locator(".cm-lp-math-inline .katex")).toHaveCount(1);
  await expect(page.locator(".cm-lp-math-block .katex-display")).toHaveCount(1);
  await expect(page.locator(".cm-lp-math-pending")).toHaveCount(0);
});

test("KaTeX 模块加载失败：原文显示、只记一条 stage=load 诊断", async ({ page }) => {
  await routeKatex(page, (route) => route.fulfill({ status: 500, body: "" }));
  // 第二个公式在长文末尾：滚到它时触发第二次渲染 → 第二次加载尝试（失败态未缓存）。
  const filler = Array.from({ length: 200 }, (_, i) => `第 ${i + 1} 行正文。`).join("\n\n");
  const doc = `# 数学\n\n首个 $a^2$ 公式。\n\n${filler}\n\n末尾 $b^2$ 公式。\n`;
  await openDoc(page, "math-long.md", doc);
  await expect(page.locator(".cm-lp-math-inline")).toHaveCount(1);
  await expect(page.locator(".cm-lp-math-inline").first()).toHaveText("$a^2$");
  await expect(page.locator(".katex")).toHaveCount(0);
  await expect(page.locator(".cm-lp-math-fallback")).toHaveCount(0);
  const loadErrors = async () =>
    (await logEvents(page, "render_error")).filter((e) => e.fields.kind === "katex" && e.fields.stage === "load");
  await expect.poll(async () => (await loadErrors()).length).toBe(1);
  expect((await loadErrors())[0].fields).toEqual({ kind: "katex", stage: "load", code: "load_failed" });
  await page.evaluate(() => {
    const scroller = document.querySelector(".cm-scroller") as HTMLElement;
    scroller.scrollTop = scroller.scrollHeight;
  });
  await expect(page.locator(".cm-lp-math-inline", { hasText: "$b^2$" })).toHaveCount(1);
  await page.waitForTimeout(300);
  expect((await loadErrors()).length).toBe(1);
});
