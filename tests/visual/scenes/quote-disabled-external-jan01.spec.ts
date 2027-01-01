import { expect, test, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:harness/摘录引用卡片

// change disable-external-quote-jan01：vault 外只读会话里选中文字，浮动「摘录到对话」钮照样浮现，
// 但处于**禁用态**——`aria-disabled="true"`（不是原生 disabled：悬停原因与键盘可达都要保留）、
// 字色退到 --text-3、指针 default、悬停提示与读屏名写明原因；点击 / Enter 不产出卡片、不打开面板。
// vault 内会话的钮保持可用态（负向对照：禁用态的判据是 `session.external`，不是「所有钮」）。
//
// 走真实入口打开 vault 外文件：⌘P → 绝对路径 → Enter（quick-open 的只读通道，m687 同款前置）。

const DOC = "# 内部文档\n\n可以摘录的一段内部正文。\n";
const EXTERNAL_PATH = "/tmp/lumir-visual/quote-disabled-external.md";
const EXTERNAL_DOC = "# 外部只读\n\n外部只读文档里的一段正文。\n";
const EXTERNAL_QUOTED = "外部只读文档里的一段正文。";
const INTERNAL_QUOTED = "可以摘录的一段内部正文。";

function vault(config: VaultFixture["config"] = {}): VaultFixture {
  return {
    entries: [{ path: "inside.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "inside.md": DOC },
    externalFiles: { [EXTERNAL_PATH]: EXTERNAL_DOC },
    links: {},
    config,
  };
}

async function openInside(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator('.ft-row[title="inside.md"]').click();
  await expect(page.locator(".cm-content")).toContainText(INTERNAL_QUOTED);
}

async function openExternal(page: Page): Promise<void> {
  await page.keyboard.press("Meta+p");
  await expect(page.locator(".lumir-qo-input")).toBeFocused();
  await page.keyboard.type(EXTERNAL_PATH);
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-qo")).toBeHidden();
  await expect(page.locator(".cm-content")).toContainText(EXTERNAL_QUOTED);
  // 前置：确实是 vault 外只读会话（否则下面的禁用态判据可能只是没走到被测路径）。
  const readOnly = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root
      .view;
    return view.state.readOnly === true;
  });
  expect(readOnly).toBe(true);
}

/** 程序化选区（m345 同手法）：CM focused 时写进 DOM 选区，触发 document selectionchange。 */
async function selectText(page: Page, quoted: string): Promise<void> {
  await page.evaluate((text) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root
      .view;
    const start = view.state.doc.toString().indexOf(text);
    view.focus();
    view.dispatch({ selection: { anchor: start, head: start + text.length } });
  }, quoted);
}

/** 钮的计算样式读数：字色 / 指针 与当前主题的 --text-3 / --text 两个 token。 */
async function buttonStyle(page: Page): Promise<{ color: string; cursor: string; text3: string; text: string }> {
  return page.evaluate(() => {
    const btn = document.querySelector(".editor-pane > .quote-gesture-btn") as HTMLElement;
    const probe = document.createElement("span");
    document.body.append(probe);
    probe.style.color = "var(--text-3)";
    const text3 = getComputedStyle(probe).color;
    probe.style.color = "var(--text)";
    const text = getComputedStyle(probe).color;
    probe.remove();
    const style = getComputedStyle(btn);
    return { color: style.color, cursor: style.cursor, text3, text };
  });
}

test("vault 外只读会话：选中文字后钮照样浮现，aria-disabled + 变灰 + 悬停 / 读屏名写明原因", async ({ page }) => {
  await stubTauri(page, vault());
  await openInside(page);
  await openExternal(page);
  const btn = page.locator(".editor-pane > .quote-gesture-btn");
  await expect(btn).toBeHidden();

  await selectText(page, EXTERNAL_QUOTED);
  await expect(btn, "vault 外只读会话里钮 MUST 照样浮现（旧实现不浮现）").toBeVisible();
  await expect(btn).toHaveText("摘录到对话");
  await expect(btn).toHaveAttribute("aria-disabled", "true");
  await expect(btn).toHaveAttribute("title", "vault 外的只读文件不能摘录到对话");
  await expect(btn).toHaveAttribute("aria-label", "摘录到对话（vault 外的只读文件不能摘录）");
  // 用 aria-disabled 而不是原生 disabled：原生 disabled 挡掉悬停与键盘聚焦。
  expect(await btn.evaluate((el) => (el as HTMLButtonElement).disabled)).toBe(false);
  // 读屏角色与可访问名（Playwright 的 a11y 计算）：button + 原因 + 不可用。
  await expect(page.getByRole("button", { name: "摘录到对话（vault 外的只读文件不能摘录）" })).toBeDisabled();

  const style = await buttonStyle(page);
  expect(style.color, "禁用态字色 = --text-3").toBe(style.text3);
  expect(style.color).not.toBe(style.text);
  expect(style.cursor).toBe("default");

  await expectScreenshot(btn, "quote-disabled-external-button-light.png");
});

/** 外部只读会话 + 选区 + 禁用钮在场：三条触发路径用例的共同前置。 */
async function disabledButton(page: Page) {
  await stubTauri(page, vault());
  await openInside(page);
  await openExternal(page);
  await selectText(page, EXTERNAL_QUOTED);
  const btn = page.locator(".editor-pane > .quote-gesture-btn");
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAttribute("aria-disabled", "true");
  return btn;
}

/** 触发之后的共同判据：不开面板、不产卡、文档逐字节不变。 */
async function expectNoQuote(page: Page): Promise<void> {
  await page.waitForTimeout(150);
  await expect(page.locator(".lumir-harness")).toHaveCount(0);
  await expect(page.locator(".lumir-hp-qcard")).toHaveCount(0);
  const text = await page.evaluate(() => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile.root
      .view;
    return view.state.doc.toString();
  });
  expect(text).toBe(EXTERNAL_DOC);
}

test("vault 外只读会话：指针点击禁用钮不产出卡片、不打开 harness 面板、不改文档", async ({ page }) => {
  const btn = await disabledButton(page);
  // Playwright 的 actionability 把 aria-disabled 当「未启用」拒点，这里 force 跳过这道检查——
  // 鼠标事件照样落到钮上（WKWebView 里用户的点击也会送达），被测的是处理器的守卫。
  await btn.click({ force: true });
  await expectNoQuote(page);
});

// 键盘两条各自独立（评审 r1 P3-1）：Enter 在 keydown、Space 在 keyup 合成 click，两条路径各做反向必红。
for (const key of ["Enter", "Space"] as const) {
  test(`vault 外只读会话：键盘聚焦禁用钮按 ${key} 不产出卡片、不打开 harness 面板、不改文档`, async ({ page }) => {
    const btn = await disabledButton(page);
    // 键盘可达：aria-disabled 不把钮移出焦点序（原生 disabled 会）。
    await btn.focus();
    await expect(btn).toBeFocused();
    await page.keyboard.press(key);
    await expectNoQuote(page);
  });
}

test("负向对照：切回 vault 内文档，钮回到可用态并照常入卡", async ({ page }) => {
  await stubTauri(page, vault());
  await openInside(page);
  await openExternal(page);
  await selectText(page, EXTERNAL_QUOTED);
  const btn = page.locator(".editor-pane > .quote-gesture-btn");
  await expect(btn).toHaveAttribute("aria-disabled", "true");

  await page.locator(".tab-open").filter({ hasText: "inside.md" }).click();
  await expect(page.locator(".cm-content")).toContainText(INTERNAL_QUOTED);
  await selectText(page, INTERNAL_QUOTED);
  await expect(btn).toBeVisible();
  await expect(btn).not.toHaveAttribute("aria-disabled", /.*/);
  await expect(btn).not.toHaveAttribute("title", /.*/);
  await expect(btn).toHaveAttribute("aria-label", "摘录到对话");
  const style = await buttonStyle(page);
  expect(style.color).toBe(style.text);
  expect(style.cursor).toBe("pointer");

  await btn.click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect(page.locator(".lumir-hp-composer .lumir-hp-qcard")).toHaveCount(1);
});

test("禁用态三主题 / en 形态：dark 与 en 的元素截图，en 悬停与读屏名取英文列", async ({ page }) => {
  await stubTauri(page, vault({ theme: "dark", language: "en" }));
  await openInside(page);
  await openExternal(page);
  await selectText(page, EXTERNAL_QUOTED);
  const btn = page.locator(".editor-pane > .quote-gesture-btn");
  await expect(btn).toBeVisible();
  await expect(btn).toHaveText("Quote to chat");
  await expect(btn).toHaveAttribute("title", "Read-only files outside the vault can't be quoted to chat");
  await expect(btn).toHaveAttribute("aria-label", "Quote to chat (read-only files outside the vault can't be quoted)");
  const style = await buttonStyle(page);
  expect(style.color).toBe(style.text3);
  await expectScreenshot(btn, "quote-disabled-external-button-dark-en.png");
});