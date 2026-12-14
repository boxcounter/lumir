import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { standardProviders } from "./provider-config";
// Guards: openspec:harness/harness 图片卡的放大查看
// Guards: openspec:activatable-elements/只读面可激活元素的键盘路径

// change add-harness-image-click-view-dec08 评审 r1 P1-1 / P3-1：图片卡缩略图的**键盘路径**。
//
// 鼠标路径由 m440 守；这里补评审实测漏网的那条：composer 缩略图聚焦后按 Enter 会命中 composer
// 的 capture 阶段 keydown（发送分支），草稿被直接发出。判据是四条可外部观测的事实在两个引擎各判
// 一次（chromium / webkit-realua，见 playwright.config.ts 的 testMatch）：
//   1. 缩略图聚焦时 Enter / Space 打开既有遮罩（不是发送）；
//   2. `harness_send` 调用计数不增（草稿没有被发出去）；
//   3. 草稿文本与图片卡原样保留；
//   4. Esc 关闭后焦点回缩略图，再按 Enter 仍然打开遮罩（不是发送）。
// 另判 `@` / `×` 两个既有钮上的 Enter 也走原生激活（插入引用 / 移除卡片），不是发送。
//
// 为什么必须两个引擎：缺陷来自捕获监听 + 原生按钮激活的事件序，Chromium 与 WebKit 的 Enter /
// Space 激活时序不同（Space 在 WebKit 走 keyup）。

const PROVIDERS = standardProviders();
const DOC = "# 键盘放大验收\n\n第一段正文。\n";
const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};
const WRITTEN = { name: "pasted-0f9a8b7c6d5e4f.webp", width: 640, height: 360 };
const EMPTY_STATE = {
  messages: [],
  usage: { ctx_pct: 0, cache_pct_session: 0 },
  pending_approval: null,
  warn_ctx_pct: 85,
};

async function stubHarness(page: Page): Promise<void> {
  await page.addInitScript((providers) => {
    (window as unknown as Record<string, unknown>).__VISUAL_PROVIDERS = providers;
  }, PROVIDERS);
  await page.addInitScript(({ snapshot, written }) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__sentMessages = [];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_write_image") return written;
      if (cmd === "harness_read_image") {
        if (args.name !== written.name) {
          throw { code: "harness_image_read_failed", message: "无法读取图片附件（桩）", params: { name: args.name, reason: "not found" } };
        }
        return "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      }
      if (cmd === "harness_send") {
        w.__sentMessages.push({ parts_json: args.parts_json });
        return null;
      }
      if (cmd === "harness_abort") return null;
      if (cmd === "harness_state") return JSON.stringify(snapshot);
      const result = await origInvoke(cmd, args);
      if (cmd === "config_get" && result?.config) {
        result.config.harness = {
          provider: "mock",
          providers: (window as unknown as Record<string, any>).__VISUAL_PROVIDERS,
          permissions: { allow: [], deny: [] },
          loop_max: 8,
          warn_ctx_pct: 85,
          auto_compact: true,
        };
      }
      return result;
    };
  }, { snapshot: EMPTY_STATE, written: WRITTEN });
}

async function openPanel(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await stubHarness(page);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
}

async function pasteImage(page: Page): Promise<void> {
  await page.locator(".lumir-hp-composer").evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "paste.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
  });
}

async function sentCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __sentMessages?: unknown[] }).__sentMessages?.length ?? 0);
}

const composerCard = (page: Page) =>
  page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");

/** composer 里先写一段草稿 + 贴一张图；返回该卡的缩略图按钮。 */
async function draftAndPaste(page: Page): Promise<ReturnType<Page["locator"]>> {
  await page.locator(".lumir-hp-composer").click();
  await page.keyboard.type("DRAFT-KEEP");
  await pasteImage(page);
  const card = composerCard(page);
  await expect(card).toHaveCount(1);
  const thumb = card.locator(".lumir-hp-qc-thumb");
  await expect(thumb.locator(".lumir-hp-qc-img")).toBeVisible();
  return thumb;
}

const overlay = (page: Page) => page.locator(".lumir-lightbox-overlay");

test("composer 缩略图聚焦：Enter 打开遮罩、不发送、草稿保留；Esc 回缩略图后再 Enter 仍打开", async ({ page }) => {
  await openPanel(page);
  const thumb = await draftAndPaste(page);
  expect(await sentCount(page)).toBe(0);

  await thumb.focus();
  await expect(thumb).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(overlay(page)).toBeVisible();
  expect(await sentCount(page), "Enter 打开遮罩，MUST NOT 发送").toBe(0);
  await expect(page.locator(".lumir-hp-composer")).toContainText("DRAFT-KEEP");
  await expect(composerCard(page)).toHaveCount(1);

  await page.keyboard.press("Escape");
  await expect(overlay(page)).toBeHidden();
  await expect(thumb).toBeFocused();

  // 关键回归点：焦点回到缩略图后再按 Enter，仍必须是「打开遮罩」而不是「发送」。
  await page.keyboard.press("Enter");
  await expect(overlay(page)).toBeVisible();
  expect(await sentCount(page), "第二次 Enter 仍不得发送").toBe(0);
  await expect(page.locator(".lumir-hp-composer")).toContainText("DRAFT-KEEP");
});

test("composer 缩略图聚焦：Space 打开遮罩、不发送、草稿保留", async ({ page }) => {
  await openPanel(page);
  const thumb = await draftAndPaste(page);
  await thumb.focus();
  await expect(thumb).toBeFocused();
  await page.keyboard.press("Space");
  await expect(overlay(page)).toBeVisible();
  expect(await sentCount(page), "Space 打开遮罩，MUST NOT 发送").toBe(0);
  await expect(page.locator(".lumir-hp-composer")).toContainText("DRAFT-KEEP");
  await expect(composerCard(page)).toHaveCount(1);
});

test("composer 缩略图在正向 Tab 序里（已加载显式 tabindex=0）", async ({ page }) => {
  await openPanel(page);
  const thumb = await draftAndPaste(page);
  await expect(thumb).toHaveAttribute("tabindex", "0");
  await page.locator(".lumir-hp-composer .cm-content").click();
  await page.keyboard.press("Tab");
  await expect(thumb).toBeFocused();
});

test("卡片动作钮的键盘激活：@ 插入引用、× 移除卡片，均不发送", async ({ page }) => {
  await openPanel(page);
  const card = composerCard(page);
  await page.locator(".lumir-hp-composer").click();
  await page.keyboard.type("DRAFT-KEEP");
  await pasteImage(page);
  await expect(card).toHaveCount(1);

  const at = card.locator(".lumir-hp-qc-at");
  await at.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".lumir-hp-composer")).toContainText("Image 1");
  expect(await sentCount(page), "@ 的 Enter 只插入引用").toBe(0);
  await expect(overlay(page)).toBeHidden();

  const remove = card.locator(".lumir-hp-qc-x");
  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(composerCard(page)).toHaveCount(0);
  expect(await sentCount(page), "× 的 Enter 只移除卡片").toBe(0);
});
