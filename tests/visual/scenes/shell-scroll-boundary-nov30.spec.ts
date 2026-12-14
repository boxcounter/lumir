import { expect, test } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:ui-design-system/壳层滚动边界与 modeline 贴底

// 壳层滚动边界（change fix-editor-overscroll-shell-nov30）：Chromium 结构层。
//
// 每条合同断言都有稳定 ID（A1…D6）并统一用 `expect.soft`：同一 test 内某条失败不会短路后续
// 断言，反向必红的日志因此能逐条读出「哪条红、哪条仍绿」。对应 mutation 表见
// `.local/probes/editor-overscroll-shell-nov30/reverse-red/README.md`；A3/A4 的根值 mutation
// 原卷见 `.local/probes/overscroll-root/reverse-red/`。
//
// 删除的断言：`window.scrollY === 0`。根 `scrollHeight - clientHeight === 0` 时它不可能非零，
// 没有独立反例；保留会让「每条断言都有红态」退化成同义反复。
//
// 能判的：阻断声明进入计算样式（根 html/body 的 none + 内层 contain）、根无真实溢出、modeline 贴底、
// 壳矩形、内层/横向滚动能力。
// **不能判的**：WKWebView 合成层回弹——由手势保持期像素证据判。本场景不写截图断言、不产生基线；
// Chromium 绿不代表真机回弹已验。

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
      htmlOverscrollY: getComputedStyle(document.documentElement).overscrollBehaviorY,
      bodyOverscrollY: getComputedStyle(document.body).overscrollBehaviorY,
      paneOverscrollY: getComputedStyle(pane).overscrollBehaviorY,
      scrollerOverscrollY: getComputedStyle(scroller).overscrollBehaviorY,
      rootScrollable: root.scrollHeight - root.clientHeight,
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

/** 根值 mutation：把 html / body 的计算值改回 auto，用于证明 A3/A4 有区分度；只注入页面样式，不动产品文件。 */
async function maybeRootAuto(page: import("@playwright/test").Page) {
  if (process.env.LUMIR_SHELL_MUTATE === "root-auto") {
    await page.addStyleTag({ content: "html, body { overscroll-behavior: auto !important; }" });
  }
}

/** 时序 mutation：在 rest 读数**之后**才把 modeline 上移，用于证明相对 rest 的 delta 断言有区分度。 */
async function maybeShiftAfterRest(page: import("@playwright/test").Page) {
  if (process.env.LUMIR_SHELL_MUTATE === "shift-after-rest") {
    await page.addStyleTag({ content: ".modeline { transform: translateY(-66px); }" });
  }
}

/** 集合 mutation：清空 `.pane` 集合，用于证明 D6a 的非空守卫不是空真。 */
async function maybeEmptyPaneSet(page: import("@playwright/test").Page) {
  if (process.env.LUMIR_SHELL_MUTATE === "empty-pane-set") {
    await page.evaluate(() => {
      document.querySelectorAll(".pane").forEach((element) => element.classList.remove("pane"));
    });
  }
}

test("A：阻断声明进入计算样式（根 none + 内层 contain）", async ({ page }) => {
  await openDoc(page, "long.md", "长文");
  await maybeRootAuto(page);
  const state = await readState(page);
  expect.soft(state.paneOverscrollY, "A1 pane 必须 overscroll-behavior: contain").toBe("contain");
  expect.soft(state.scrollerOverscrollY, "A2 编辑器滚动器必须 overscroll-behavior: contain").toBe("contain");
  expect.soft(state.htmlOverscrollY, "A3 html 必须 overscroll-behavior: none（短文档越界不得传到根）").toBe("none");
  expect.soft(state.bodyOverscrollY, "A4 body 必须 overscroll-behavior: none（短文档越界不得传到根）").toBe("none");
});

test("B：根不滚动、modeline/壳贴底；内层滚动照常", async ({ page }) => {
  await openDoc(page, "long.md", "长文");
  const rest = await readState(page);
  expect.soft(rest.rootScrollable, "B1 根无真实溢出").toBe(0);
  expect.soft(Math.abs(rest.modelineBottom - rest.innerHeight), "B2 modeline 底缘贴视口底").toBeLessThanOrEqual(1);
  expect.soft(rest.shellTop, "B3 壳顶贴视口顶").toBe(0);
  expect.soft(rest.shellBottom, "B4 壳底贴视口底").toBe(rest.innerHeight);
  expect.soft(rest.scrollerScrollable, "B5 长文必须有可滚动量（区分度输入）").toBeGreaterThan(0);

  await maybeShiftAfterRest(page);
  await page.locator(".editor-pane .cm-scroller").evaluate((element) => {
    (element as HTMLElement).scrollTop = 500;
  });
  const scrolled = await readState(page);
  expect.soft(scrolled.scrollerScrollTop, "B6 内层滚动必须生效").toBeGreaterThan(0);
  expect.soft(Math.abs(scrolled.modelineBottom - rest.modelineBottom), "B7 内层滚动不得移动 modeline").toBeLessThanOrEqual(1);
  expect.soft(scrolled.rootScrollable, "B8 内层滚动后根仍无溢出").toBe(0);
});

test("C：到底继续滚不带动根与 modeline；横向滚动照常", async ({ page }) => {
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

  await maybeShiftAfterRest(page);
  const overscroll = await readState(page);
  expect.soft(overscroll.rootScrollable, "C1 越界后根无真实溢出").toBe(0);
  expect.soft(Math.abs(overscroll.modelineBottom - rest.modelineBottom), "C2 越界不得移动 modeline（相对 rest）").toBeLessThanOrEqual(1);

  await page.locator(".editor-pane .cm-scroller").evaluate((element) => {
    (element as HTMLElement).scrollTop = 0;
  });
  const block = page.locator(".cm-lp-block-scroll").first();
  let blockCount = 0;
  for (let attempt = 0; attempt < 20 && blockCount === 0; attempt += 1) {
    await page.waitForTimeout(50);
    blockCount = await block.count();
  }
  expect.soft(blockCount, "C3a 超长代码行形成块级横滚容器（存在）").toBeGreaterThan(0);
  if (blockCount > 0) {
    expect.soft(await block.isVisible(), "C3a 超长代码行形成块级横滚容器（可见）").toBe(true);
    await block.evaluate((element) => {
      (element as HTMLElement).scrollLeft = (element as HTMLElement).scrollWidth;
    });
    expect.soft(await block.evaluate((element) => (element as HTMLElement).scrollLeft), "C3 块级横向滚动必须生效").toBeGreaterThan(0);
  }
  const horizontal = await readState(page);
  expect.soft(Math.abs(horizontal.modelineBottom - rest.modelineBottom), "C4 横向滚动不得移动 modeline").toBeLessThanOrEqual(1);
  expect.soft(horizontal.rootScrollable, "C5 横向滚动后根仍无溢出").toBe(0);
});

test("D：短文档与 doc+harness 的壳层不变量与 pane 声明", async ({ page }) => {
  await openDoc(page, "short.md", "SHORT-MARK");
  const short = await readState(page);
  expect.soft(short.rootScrollable, "D1 短文档根无真实溢出").toBe(0);
  expect.soft(Math.abs(short.modelineBottom - short.innerHeight), "D2 短文档 modeline 贴底").toBeLessThanOrEqual(1);

  let shortScrollable = short.scrollerScrollable;
  for (let attempt = 0; attempt < 20 && shortScrollable !== 0; attempt += 1) {
    await page.waitForTimeout(50);
    shortScrollable = (await readState(page)).scrollerScrollable;
  }
  expect.soft(shortScrollable, "D3 短文档无内层滚动量").toBe(0);

  await maybeShiftAfterRest(page);
  await page.keyboard.press("Meta+Shift+A");
  await expect(page.locator(".pane-divider")).toBeVisible();
  const harness = await readState(page);
  expect.soft(harness.rootScrollable, "D4 doc+harness 根无真实溢出").toBe(0);
  expect.soft(Math.abs(harness.modelineBottom - harness.innerHeight), "D5 doc+harness modeline 贴底").toBeLessThanOrEqual(1);

  await maybeEmptyPaneSet(page);
  const paneValues = await page.evaluate(() =>
    [...document.querySelectorAll(".pane")].map((element) => getComputedStyle(element).overscrollBehaviorY),
  );
  expect.soft(paneValues.length, "D6a 至少两个 .pane（文档 + harness / 侧栏）").toBeGreaterThanOrEqual(2);
  expect.soft(paneValues.every((value) => value === "contain"), `D6 所有 pane 都必须 contain，实际 ${JSON.stringify(paneValues)}`).toBe(true);
});
