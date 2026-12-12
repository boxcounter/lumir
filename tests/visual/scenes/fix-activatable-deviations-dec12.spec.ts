// change fix-activatable-deviations-dec12（ADR 0010 对齐链第 4 环）：三类只读面元素的拖拽、修饰点击、键盘修饰与 ⌃ 外观，
// 以及快照里外链 / 资产的 ⌥⏎、harness 图片卡缩略图的 ⌘⏎。
//
// 对象（每类都覆盖正文 / 卡片两处入口）：harness 路径链接（文件、目录；正文与工具卡片）、已加载的图片缩略图
// （transcript 与 composer）、摘录引用卡片（文件摘录卡与消息摘录卡；composer 与已发送消息）。
//
// 判据写法：每条负向断言（拖拽 / ⌃ / ⇧ / ⌥ / 键盘修饰不激活）都在同一页面里配正向对照（同一元素不移动的普通点击与 ⌘-点击
// 仍激活），并含「元素内起、元素外止」的对照拖拽——判据不是恒不激活（REVIEW.md「断言等价于子串，没有区分度」条）。
// ⌃-点击用「真 ⌃ 点击 + 补发带 ctrlKey 的合成 click」两步：macOS 上 chromium 把 ⌃-点击当次级点击、只发 contextmenu，
// 只发真点击会得到「什么都没发生」的假绿。
//
// 激活与否一律读结果（新标签 / 文件树变化 / 放大遮罩 / 跳回高亮 / 链接菜单），不看有没有监听。
// 两个引擎各跑一遍（chromium 与 webkit-realua）：拖选后的 click 派发、⌃-点击的事件序、button 的 Enter 激活时序都随引擎变化。

import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  type FaceDriver,
  HARNESS_BODY_DRIVER,
  HARNESS_BLOCK_DRIVER,
  HARNESS_TOOL_DRIVER,
  IMAGECARD_DRIVER,
  TABLE_DRIVER,
  NOW_S,
  WRITTEN_IMAGE,
  classify,
  harnessDriver,
  worldOf,
} from "./activatable-support";

// ── 目标 ─────────────────────────────────────────────────────────────────────

interface Target {
  id: string;
  driver: FaceDriver;
  locate(page: Page): Locator;
  /** 键盘手势：只读面上可聚焦的元素（composer 里的卡片是 role=presentation，没有键盘路径）。 */
  keyboard: boolean;
  /** 不按修饰键时的计算 cursor。 */
  hand: "pointer" | "zoom-in";
  /** 点击后「激活」的读法已含在 classify 里；这里只写需要排除的误报。 */
  note?: string;
}

const localStamp = (ts: number): string => {
  const d = new Date(ts * 1000);
  const p = (n: number): string => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
};

const ASSISTANT_TS = NOW_S - 30;
const ASSISTANT_TEXT = "收到，这是被摘录的回复。";
const IMAGE_TEXT =
  "先看这张图\n" + '<image ref="' + WRITTEN_IMAGE.name + '" type="image/png" width="' + WRITTEN_IMAGE.width + '" height="' + WRITTEN_IMAGE.height + '"/>\n' + "这里哪里不对？";
const FILE_QUOTE = '<quote file="harness-note.md" heading="普查宿主文档" lines="3-3">第一段正文。</quote>\n这条用户消息里含引用卡片';
const MSG_QUOTE = '<msg-quote role="assistant" at="' + localStamp(ASSISTANT_TS) + '">' + ASSISTANT_TEXT + "</msg-quote>\n这条用户消息里含消息摘录卡";

const TRANSCRIPT_THUMB_DRIVER = harnessDriver(
  [
    { role: "user", text: IMAGE_TEXT, ts: NOW_S - 40 },
    { role: "assistant", text: "图里第二行的数字算错了。", ts: NOW_S - 30 },
  ],
  async (page) => {
    await expect(page.locator(".lumir-hp-msg-user .lumir-hp-qc-thumb[data-thumb-url]")).toHaveCount(1);
  },
);

const SENT_FILE_CARD_DRIVER = harnessDriver(
  [
    { role: "user", text: FILE_QUOTE, ts: NOW_S - 40 },
    { role: "assistant", text: "收到。", ts: NOW_S - 30 },
  ],
  async (page) => {
    await expect(page.locator(".lumir-hp-msg-user .lumir-hp-qcard")).toHaveCount(1);
  },
);

const SENT_MSG_CARD_DRIVER = harnessDriver(
  [
    { role: "assistant", text: ASSISTANT_TEXT, ts: ASSISTANT_TS },
    { role: "user", text: MSG_QUOTE, ts: NOW_S - 20 },
  ],
  async (page) => {
    await expect(page.locator(".lumir-hp-msg-user .lumir-hp-qcard.lumir-hp-msgquote")).toHaveCount(1);
  },
);

const QUOTE_DRAFT_CARD = { kind: "quote", card: { file: "harness-note.md", heading: "普查宿主文档", headingPath: "普查宿主文档", lines: "3-3", text: "第一段正文。" } };
const MSG_DRAFT_CARD = { kind: "msgquote", card: { role: "assistant", at: ASSISTANT_TS * 1000, text: ASSISTANT_TEXT } };

const COMPOSER_FILE_CARD_DRIVER = harnessDriver(
  [{ role: "assistant", text: "收到。", ts: NOW_S - 30 }],
  async (page) => {
    await expect(page.locator(".lumir-hp-composer .lumir-hp-qcard")).toHaveCount(1);
  },
  undefined,
  { draft: { version: 3, text: "AB", caret: 0, cards: [{ card: QUOTE_DRAFT_CARD, at: 1 }], skills: [] } },
);

const COMPOSER_MSG_CARD_DRIVER = harnessDriver(
  [{ role: "assistant", text: ASSISTANT_TEXT, ts: ASSISTANT_TS }],
  async (page) => {
    await expect(page.locator(".lumir-hp-composer .lumir-hp-qcard.lumir-hp-msgquote")).toHaveCount(1);
  },
  undefined,
  { draft: { version: 3, text: "AB", caret: 0, cards: [{ card: MSG_DRAFT_CARD, at: 1 }], skills: [] } },
);

const pathLink = (scope: string, text: string) => (page: Page): Locator =>
  page.locator(scope + " .lumir-hp-pathlink").filter({ hasText: new RegExp("^\\s*" + text.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&") + "\\s*$") }).first();

const TARGETS: Target[] = [
  { id: "路径链接（文件，正文）", driver: HARNESS_BODY_DRIVER, locate: pathLink(".lumir-hp-body", "notes/other.md"), keyboard: true, hand: "pointer" },
  { id: "路径链接（目录，正文）", driver: HARNESS_BODY_DRIVER, locate: pathLink(".lumir-hp-body", "notes/"), keyboard: true, hand: "pointer" },
  { id: "路径链接（文件，工具卡片）", driver: HARNESS_TOOL_DRIVER, locate: pathLink(".lumir-hp-tool-row", "notes/other.md"), keyboard: true, hand: "pointer" },
  { id: "缩略图（transcript）", driver: TRANSCRIPT_THUMB_DRIVER, locate: (p) => p.locator(".lumir-hp-msg-user .lumir-hp-qc-thumb[data-thumb-url]").first(), keyboard: true, hand: "zoom-in" },
  { id: "缩略图（composer）", driver: IMAGECARD_DRIVER, locate: (p) => p.locator(".lumir-hp-composer .lumir-hp-qc-thumb[data-thumb-url]").first(), keyboard: true, hand: "zoom-in" },
  { id: "摘录卡（文件，已发送）", driver: SENT_FILE_CARD_DRIVER, locate: (p) => p.locator(".lumir-hp-msg-user .lumir-hp-qcard").first(), keyboard: true, hand: "pointer" },
  { id: "摘录卡（消息，已发送）", driver: SENT_MSG_CARD_DRIVER, locate: (p) => p.locator(".lumir-hp-msg-user .lumir-hp-qcard.lumir-hp-msgquote").first(), keyboard: true, hand: "pointer" },
  { id: "摘录卡（文件，composer）", driver: COMPOSER_FILE_CARD_DRIVER, locate: (p) => p.locator(".lumir-hp-composer .lumir-hp-qcard").first(), keyboard: false, hand: "pointer" },
  { id: "摘录卡（消息，composer）", driver: COMPOSER_MSG_CARD_DRIVER, locate: (p) => p.locator(".lumir-hp-composer .lumir-hp-qcard.lumir-hp-msgquote").first(), keyboard: false, hand: "pointer" },
];

// ── 读数与手势 ───────────────────────────────────────────────────────────────

async function composerState(page: Page): Promise<{ text: string; sent: number }> {
  return page.evaluate(() => ({
    text: (document.querySelector(".lumir-hp-composer .cm-content") as HTMLElement | null)?.innerText ?? "",
    sent: ((window as unknown as { __sent?: unknown[] }).__sent ?? []).length,
  }));
}

/** 做一次手势并读结果：返回观测到的结果词（"不激活" 以外都算激活）。 */
async function attempt(page: Page, act: () => Promise<void>): Promise<string> {
  const before = await worldOf(page);
  await act();
  await page.waitForTimeout(300);
  return classify(before, await worldOf(page));
}

/** 在元素内按下、移动、松开（目标点由调用方给）。 */
async function dragFromElement(page: Page, el: Locator, to: (box: { x: number; y: number; width: number; height: number }) => { x: number; y: number }): Promise<void> {
  await el.scrollIntoViewIfNeeded();
  const box = (await el.boundingBox())!;
  const end = to(box);
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
}

for (const target of TARGETS) {
  test("指针手势 · " + target.id + "：元素内拖拽 / ⌃ / ⇧ / ⌥ 点击不激活，元素外止的拖拽不激活；不移动的普通点击与 ⌘-点击激活", async ({ page }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(8_000);
    await target.driver.setup(page);
    await target.driver.enter(page);
    const el = target.locate(page);
    await expect(el).toBeVisible();
    const width = (await el.boundingBox())!.width;
    expect(width, "元素太窄，元素内拖拽造不出超过点击抖动的位移").toBeGreaterThanOrEqual(12);

    // 负向（同一页面连续做；任何一次激活都会改变现场，后面的断言随之失败，所以先判完负向再做正向）
    const innerDrag = await attempt(page, () => dragFromElement(page, el, (b) => ({ x: b.x + 2 + Math.min(10, b.width - 4), y: b.y + b.height / 2 + 1 })));
    expect(innerDrag, "元素内按下、移动超过 4px、元素内松开").toBe("不激活");
    const outerDrag = await attempt(page, () => dragFromElement(page, el, (b) => ({ x: b.x + b.width + 120, y: b.y + b.height / 2 })));
    expect(outerDrag, "元素内按下、元素外松开").toBe("不激活");
    const ctrl = await attempt(page, async () => {
      await el.click({ modifiers: ["Control"] });
      await el.evaluate((node) => node.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true, button: 0 })));
    });
    expect(ctrl, "⌃-点击（真点击 + 补发带 ctrlKey 的合成 click）").toBe("不激活");
    expect(await attempt(page, () => el.click({ modifiers: ["Shift"] })), "⇧-点击").toBe("不激活");
    expect(await attempt(page, () => el.click({ modifiers: ["Alt"] })), "⌥-点击").toBe("不激活");

    // 正向对照
    const plain = await attempt(page, () => el.click());
    expect(plain, "不移动的普通点击").not.toBe("不激活");
    await target.driver.enter(page);
    const meta = await attempt(page, () => target.locate(page).click({ modifiers: ["Meta"] }));
    expect(meta, "⌘-点击与普通点击同结果").toBe(plain);
  });

  if (target.keyboard) {
    test("键盘手势 · " + target.id + "：Enter 与 ⌘⏎ 激活；⌥⏎ / ⌃⏎ / ⇧⏎ 不激活、不触发发送、草稿不变", async ({ page }) => {
      test.setTimeout(180_000);
      page.setDefaultTimeout(8_000);
      await target.driver.setup(page);
      await target.driver.enter(page);
      const el = target.locate(page);
      const draft = await composerState(page);
      for (const key of ["Alt+Enter", "Control+Enter", "Shift+Enter"]) {
        const observed = await attempt(page, async () => {
          await el.focus();
          await page.keyboard.press(key);
        });
        expect(observed, key + " 不激活").toBe("不激活");
        expect(await composerState(page), key + "：草稿不变、未发送").toEqual(draft);
      }
      const enter = await attempt(page, async () => {
        await el.focus();
        await page.keyboard.press("Enter");
      });
      expect(enter, "Enter 激活").not.toBe("不激活");
      expect((await composerState(page)).sent, "Enter 不触发发送").toBe(0);
      await target.driver.enter(page);
      const cmdEnter = await attempt(page, async () => {
        await target.locate(page).focus();
        await page.keyboard.press("Meta+Enter");
      });
      expect(cmdEnter, "⌘⏎ 与 Enter 同结果").toBe(enter);
      expect((await composerState(page)).sent, "⌘⏎ 不触发发送").toBe(0);
    });
  }

  test("外观 · " + target.id + "：按住 ⌃ 时计算 cursor 是 default（显式值），松开恢复", async ({ page }) => {
    test.setTimeout(120_000);
    page.setDefaultTimeout(8_000);
    await target.driver.setup(page);
    await target.driver.enter(page);
    const el = target.locate(page);
    const cursor = (): Promise<string> => el.evaluate((node) => getComputedStyle(node).cursor);
    expect(await cursor()).toBe(target.hand);
    await page.keyboard.down("Control");
    await el.hover();
    expect(await cursor(), "按住 ⌃").toBe("default");
    await page.keyboard.up("Control");
    await el.hover();
    expect(await cursor(), "松开 ⌃").toBe(target.hand);
  });
}

// ── 快照里的 ⌥⏎：↗︎ 类弹菜单，其余不消费 ─────────────────────────────────────────

const menu = (page: Page): Locator => page.locator(".lumir-link-menu");

test("快照 ⌥⏎ · 编辑器表格快照：外链与资产弹出链接菜单，应用内笔记 / 锚点 / 图片不消费", async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(8_000);
  await TABLE_DRIVER.setup(page);
  await TABLE_DRIVER.enter(page);
  const snap = page.locator(".lumir-table-fs-snapshot");
  // 对照先行：不消费的类别按 ⌥⏎ 不弹菜单、不导航、不收遮罩（⌥⏎ 不得被别的路径吃掉后看起来「没反应」是合规的假象，
  // 所以紧接着的正向对照必须弹出菜单）。
  for (const [label, locator] of [
    ["wikilink", snap.locator(".cm-lp-wikilink").first()],
    ["相对路径 md", snap.locator(".cm-lp-link", { hasText: "说明" }).first()],
    ["纯锚点", snap.locator(".cm-lp-link", { hasText: "去小节" }).first()],
    ["图片", snap.locator("img[data-lumir-act]").first()],
  ] as const) {
    const observed = await attempt(page, async () => {
      await locator.focus();
      await page.keyboard.press("Alt+Enter");
    });
    expect(observed, label + " 按 ⌥⏎ 不消费").toBe("不激活");
    await expect(page.locator(".lumir-table-fs-overlay"), label + " 遮罩仍在").toBeVisible();
  }
  for (const text of ["外链", "手册"]) {
    await snap.locator(".cm-lp-link", { hasText: text }).first().focus();
    await page.keyboard.press("Alt+Enter");
    await expect(menu(page), text + " 按 ⌥⏎ 弹出链接菜单").toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator(".lumir-table-fs-overlay")).toBeVisible();
  }
});

test("快照 ⌥⏎ · harness 表格快照：外链弹出链接菜单，路径链接不消费", async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(8_000);
  await HARNESS_BLOCK_DRIVER.setup(page);
  await HARNESS_BLOCK_DRIVER.enter(page);
  const snap = page.locator(".lumir-table-fs-snapshot");
  const pathObserved = await attempt(page, async () => {
    await snap.locator(".lumir-hp-pathlink").first().focus();
    await page.keyboard.press("Alt+Enter");
  });
  expect(pathObserved, "路径链接按 ⌥⏎ 不消费").toBe("不激活");
  await expect(page.locator(".lumir-table-fs-overlay")).toBeVisible();
  await snap.locator("a.lumir-hp-link, .lumir-hp-link").first().focus();
  await page.keyboard.press("Alt+Enter");
  await expect(menu(page), "外链按 ⌥⏎ 弹出链接菜单").toBeVisible();
  await expect(page.locator(".lumir-table-fs-overlay")).toBeVisible();
});
