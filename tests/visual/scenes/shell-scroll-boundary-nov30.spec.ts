import { expect, test } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";

// 壳层滚动边界（change fix-editor-overscroll-shell-nov30）：Chromium 结构层。
//
// 拆成四个独立 test 是**反向必红**的要求：删声明 / 造根溢出 / 移 modeline 时，只有对应那条
// 断言失败，其余 test 仍然执行——单条大 test 会在第一个失败处短路，后面的断言等于没验。
//
// 能判的：阻断声明进入计算样式、根无真实溢出、modeline 底缘贴视口底、内层滚动与块级横向滚动
// 照常。**不能判的**：WKWebView 的可视视口回弹——真机回弹由手势保持期像素证据判（见 change
// 的 tasks 与 `.local/probes/editor-overscroll-shell-nov30/readings.md`）。本场景不写截图断言，
// 不产生视觉基线。

const LONG_DOC = [
  "# 长文",
  "",
  "```ts",
  `const longLine = "${"a".repeat(320)}";`,
  "```",
  "",
  ...Array.from({ length: 120 }, (_, index) => `段落 ${index + 1}：用于把文档推到一屏装不下。`),
].join("\n\n");

const SHORT_DOC = "# 短\n\nSHORT-MARK\n";

const VAULT: VaultFixture = {
  entries: [
    { path: "long.md", kind: "file", size: LONG_DOC.length, mtime_ms: 1757000000000 },
    { path: "short.md", kind: "file", size: SHORT_DOC.length, mtime_ms: 1757000000000 },
  ],
  files: { "long.md": LONG_DOC, "short.md": SHORT_DOC },
};

async function readState(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const shell = document.querySelector(".app-shell") as HTMLElement;
    const modeline = document.querySelector(".modeline") as HTMLElement;
    const pane = document.querySelector(".pane-editor") as HTMLElement;
    const scroller = document.querySelector(".editor-pane .cm-scroller") as HTMLElement;
    const root = document.scrollingElement as HTMLElement;
    return {
      paneOverscrollY: getComputedStyle(pane).overscrollBehaviorY,
      scrollerOverscrollY: getComputedStyle(scroller).overscrollBehaviorY,
      rootScrollable: root.scrollHeight - root.clientHeight,
      scrollY: window.scrollY,
      modelineBottom: modeline.getBoundingClientRect().bottom,
      innerHeight: window.innerHeight,
      shellTop: shell.getBoundingClientRect().top,
      shellBottom: shell.getBoundingClientRect().bottom,
      scrollerScrollTop: scroller.scrollTop,
      scrollerScrollable: scroller.scrollHeight - scroller.clientHeight,
    };
  });
}

async function openDoc(page: import("@playwright/test").Page, name: string, marker: string) {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator(`.ft-row[title="${name}"]`).click();
  await expect(page.locator(".cm-content")).toContainText(marker);
}

test("阻断声明：pane 与编辑器滚动器都是 overscroll-behavior: contain", async ({ page }) => {
  await openDoc(page, "long.md", "长文");
  const state = await readState(page);
  expect(state.paneOverscrollY, "pane 必须阻断越界传播").toBe("contain");
  expect(state.scrollerOverscrollY, "编辑器滚动器必须阻断越界传播").toBe("contain");
});

test("壳层不滚动、modeline 贴底；内层滚动照常且不带动壳层", async ({ page }) => {
  await openDoc(page, "long.md", "长文");
  const rest = await readState(page);
  expect(rest.rootScrollable, "根不得有真实溢出").toBe(0);
  expect(rest.scrollY).toBe(0);
  expect(Math.abs(rest.modelineBottom - rest.innerHeight), "modeline 底缘贴视口底").toBeLessThanOrEqual(1);
  expect(rest.shellTop).toBe(0);
  expect(rest.shellBottom).toBe(rest.innerHeight);
  expect(rest.scrollerScrollable, "长文必须有可滚动量（区分度输入）").toBeGreaterThan(0);

  await page.locator(".editor-pane .cm-scroller").evaluate((element) => {
    (element as HTMLElement).scrollTop = 500;
  });
  const scrolled = await readState(page);
  expect(scrolled.scrollerScrollTop, "内层滚动必须生效").toBeGreaterThan(0);
  expect(Math.abs(scrolled.modelineBottom - rest.modelineBottom)).toBeLessThanOrEqual(1);
  expect(scrolled.rootScrollable).toBe(0);
});

test("到底继续滚不带动根与 modeline；块级横向滚动照常", async ({ page }) => {
  await openDoc(page, "long.md", "长文");
  const rest = await readState(page);

  await page.locator(".editor-pane .cm-scroller").evaluate((element) => {
    const scroller = element as HTMLElement;
    scroller.scrollTop = scroller.scrollHeight;
  });
  const box = await page.locator(".editor-pane .cm-scroller").boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.wheel(0, 1200);
  await page.waitForTimeout(150);
  const overscroll = await readState(page);
  expect(overscroll.rootScrollable).toBe(0);
  expect(overscroll.scrollY).toBe(0);
  expect(Math.abs(overscroll.modelineBottom - rest.modelineBottom)).toBeLessThanOrEqual(1);

  await page.locator(".editor-pane .cm-scroller").evaluate((element) => {
    (element as HTMLElement).scrollTop = 0;
  });
  const block = page.locator(".cm-lp-block-scroll").first();
  await expect(block, "超长代码行应形成块级横滚容器").toBeVisible();
  await block.evaluate((element) => {
    (element as HTMLElement).scrollLeft = (element as HTMLElement).scrollWidth;
  });
  expect(await block.evaluate((element) => (element as HTMLElement).scrollLeft)).toBeGreaterThan(0);
  const horizontal = await readState(page);
  expect(Math.abs(horizontal.modelineBottom - rest.modelineBottom)).toBeLessThanOrEqual(1);
  expect(horizontal.rootScrollable).toBe(0);
});

test("短文档与 doc+harness：壳层不变量与所有 pane 的 contain", async ({ page }) => {
  await openDoc(page, "short.md", "SHORT-MARK");
  const short = await readState(page);
  expect(short.rootScrollable).toBe(0);
  expect(short.scrollY).toBe(0);
  expect(Math.abs(short.modelineBottom - short.innerHeight)).toBeLessThanOrEqual(1);
  await expect.poll(async () => (await readState(page)).scrollerScrollable, { timeout: 2_000 }).toBe(0);

  await page.keyboard.press("Meta+Shift+A");
  await expect(page.locator(".pane-divider")).toBeVisible();
  const harness = await readState(page);
  expect(harness.rootScrollable).toBe(0);
  expect(harness.scrollY).toBe(0);
  expect(Math.abs(harness.modelineBottom - harness.innerHeight)).toBeLessThanOrEqual(1);
  const paneValues = await page.evaluate(() =>
    [...document.querySelectorAll(".pane")].map((element) => getComputedStyle(element).overscrollBehaviorY),
  );
  expect(paneValues.length, "分栏后应有文档 pane + harness pane（含左侧栏）").toBeGreaterThanOrEqual(2);
  expect(paneValues.every((value) => value === "contain"), `所有 pane 都必须 contain，实际 ${JSON.stringify(paneValues)}`).toBe(true);
});
