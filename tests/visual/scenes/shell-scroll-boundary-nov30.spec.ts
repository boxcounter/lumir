import { expect, test } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";

// 壳层滚动边界（change fix-editor-overscroll-shell-nov30）：Chromium 结构层。
//
// 能判的：阻断声明进入了计算样式、根无真实溢出、modeline 底缘贴视口底、内层滚动与块级横向
// 滚动照常。**不能判的**：WKWebView 的可视视口回弹——Chromium 没有同族读数，真机回弹由
// 手势保持期的像素证据判（见 change 的证据与 tasks）。本场景不写截图断言，不产生视觉基线。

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

test("壳层不滚动、modeline 贴底，内层与横向滚动不受影响", async ({ page }) => {
  await stubTauri(page, VAULT);
  await page.goto("/");
  await page.locator('.ft-row[title="long.md"]').click();
  await expect(page.locator(".cm-line").first()).toBeVisible();

  const rest = await readState(page);
  expect(rest.paneOverscrollY, "pane 必须阻断越界传播").toBe("contain");
  expect(rest.scrollerOverscrollY, "编辑器滚动器必须阻断越界传播").toBe("contain");
  expect(rest.rootScrollable, "根不得有真实溢出").toBe(0);
  expect(rest.scrollY).toBe(0);
  expect(Math.abs(rest.modelineBottom - rest.innerHeight), "modeline 底缘贴视口底").toBeLessThanOrEqual(1);
  expect(rest.shellTop).toBe(0);
  expect(rest.shellBottom).toBe(rest.innerHeight);
  expect(rest.scrollerScrollable, "长文必须有可滚动量（区分度输入）").toBeGreaterThan(0);

  // 内层正常滚动：滚了、modeline 不动、根不动。
  await page.locator(".editor-pane .cm-scroller").evaluate((element) => {
    (element as HTMLElement).scrollTop = 500;
  });
  const scrolled = await readState(page);
  expect(scrolled.scrollerScrollTop).toBeGreaterThan(0);
  expect(Math.abs(scrolled.modelineBottom - rest.modelineBottom)).toBeLessThanOrEqual(1);
  expect(scrolled.rootScrollable).toBe(0);

  // 到底后继续滚：越界量不得传到根。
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

  // 块级横向滚动照常（代码块超长行）。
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

  // 短文档（不足一屏）：越界同样不带动壳层。
  await page.locator('.ft-row[title="short.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("SHORT-MARK");
  const short = await readState(page);
  expect(short.rootScrollable).toBe(0);
  expect(short.scrollY).toBe(0);
  expect(Math.abs(short.modelineBottom - short.innerHeight)).toBeLessThanOrEqual(1);
  // 切换文档后 scroller 度量有一帧滞后；等它收敛再判「短文档无滚动量」。
  await expect.poll(async () => (await readState(page)).scrollerScrollable, { timeout: 2_000 }).toBe(0);

  // doc + harness：⌘⇧A 分栏后，所有 pane（含 harness）都持有阻断声明，壳层不变量不变。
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
