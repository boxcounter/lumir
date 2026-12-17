import { expect, test, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { providerEntry, standardProviders } from "./provider-config";
// Guards: openspec:harness/区外图片附件编号与引用
// Guards: openspec:harness/图片卡片的文字行与可访问名

const PROVIDERS = standardProviders();

// M454（change composer-image-mention）：harness 图片卡片的编号徽标、`@` 插入引用钮与
// transcript 可访问名（含编号）的结构 / 计算属性断言与新增表面基线。
//
//   1. **composer 态**：贴图 → 缩略图角上的编号徽标（`.lumir-hp-qc-ord`，裸编号 `1`）、
//      动作区（`.lumir-hp-qc-actions`）收 `@`（`.lumir-hp-qc-at`，读屏名 D457）与既有 `×`
//      （`.lumir-hp-qc-x`，行为不变）。
//   2. **两张图**：编号徽标按位序 `1` / `2`（只数图片块）。
//   3. **`@` 插入引用**：点 `@` → 光标处插入 `Image 1`。
//   4. **移除重编**：移除第一张 → 余图编号变 `1`（无空号）。
//   5. **transcript 态**：卡片可访问名是 `Image {n}`（D447 两列同形，不含文件名），徽标在场。
//
// 行为层（真 WKWebView 剪贴板 / 光标落点）归验收套件（场景 148 / 149）；这里钉结构、计算属性
// 与渲染。
//
// 基线纪律：本场景首跑写入的新表面基线属待裁决项——`expectScreenshot` 的基线经 **Alex 过目**
// 后才算数（未过目前 `gate.sh visual` 会因缺基线判红；本 mission 不动任何既有基线）。

const DOC = "# 图片编号与引用基线\n\n第一段，给上下文 chip 一个视口口径。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

// 合成 fixture（内容寻址名的字节来源是桩，fixture 全合成、无真实 vault 内容）。
const WRITTEN = { name: "pasted-0f9a8b7c6d5e4f.webp", width: 640, height: 360 };
const TS_USER = 1759000000;

const STATE = {
  messages: [
    {
      role: "user",
      text:
        "先看这张图\n" +
        `<image ref="${WRITTEN.name}" type="image/png" width="${WRITTEN.width}" height="${WRITTEN.height}"/>\n` +
        "这里哪里不对？",
      ts: TS_USER,
    },
    { role: "assistant", text: "图里第二行的数字算错了。", ts: TS_USER + 5 },
  ],
  usage: { ctx_pct: 0, cache_pct_session: 0 },
  pending_approval: null,
  warn_ctx_pct: 85,
};

const EMPTY_STATE = {
  messages: [],
  usage: { ctx_pct: 0, cache_pct_session: 0 },
  pending_approval: null,
  warn_ctx_pct: 85,
};

async function stubHarness(page: Page, opts: { snapshot?: unknown; written?: { name: string; width?: number; height?: number } } = {}): Promise<void> {
  await page.addInitScript((providers) => {
    (window as unknown as Record<string, unknown>).__VISUAL_PROVIDERS = providers;
  }, PROVIDERS);
  await page.addInitScript(
    ({ snapshot, written }) => {
      const w = window as unknown as Record<string, any>;
      const internals = w.__TAURI_INTERNALS__;
      const origInvoke = internals.invoke;
      w.__sentMessages = [];
      internals.invoke = async (cmd: string, args: any) => {
        if (cmd === "harness_write_image") {
          if (args.data_base64 === undefined) throw new Error("stub: data_base64 missing");
          return written;
        }
        if (cmd === "harness_read_image") {
          if (args.name !== written.name) {
            throw { code: "harness_image_read_failed", message: "无法读取图片附件（桩）", params: { name: args.name, reason: "not found" } };
          }
          return "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
        }
        if (cmd === "harness_send") {
          w.__sentMessages.push({ parts_json: args.parts_json, context_json: args.context_json });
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
    },
    { snapshot: opts.snapshot ?? STATE, written: opts.written ?? WRITTEN },
  );
}

async function openPanel(page: Page, opts: { empty?: boolean; written?: { name: string; width?: number; height?: number } } = {}): Promise<void> {
  await stubTauri(page, VAULT);
  await stubHarness(page, { snapshot: opts.empty === true ? EMPTY_STATE : STATE, written: opts.written });
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
}

/** 合成剪贴板图片粘贴（DataTransfer 只在 Chromium 构造器路径可靠——视觉场景层口径）。 */
async function pasteImage(page: Page, bytes: number[] = [137, 80, 78, 71]): Promise<void> {
  await page.locator(".lumir-hp-composer").evaluate((el, data) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(data)], "paste.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
  }, bytes);
}

const CARDS = ".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard";

/** 贴两张图到**不同锚点**（中间夹一个打字字符）：贴图 → 打字 → 再贴图。同锚点的连续贴图走
 *  整卡重建，不同锚点的删除才走 `InlineCardsWidget.updateDOM`（DOM 复用），两条路径都要覆盖。 */
async function twoAnchors(page: Page): Promise<void> {
  await pasteImage(page);
  await expect(page.locator(CARDS)).toHaveCount(1);
  await page.locator(".lumir-hp-composer .cm-content").click();
  await page.keyboard.press("End");
  await page.keyboard.type("x");
  await pasteImage(page, [137, 80, 78, 72]);
  await expect(page.locator(CARDS)).toHaveCount(2);
}

test("composer 态：图片卡片带编号徽标 1、@ 插入引用钮、既有 × 钮（动作区同容器）", async ({ page }) => {
  await openPanel(page, { empty: true });
  await pasteImage(page);

  const card = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
  await expect(card).toHaveCount(1);
  // 编号徽标：缩略图角上的裸编号（design §8）。
  const badge = card.locator(".lumir-hp-qc-ord");
  await expect(badge).toHaveCount(1);
  await expect(badge).toHaveText("1");
  // 动作区收 `@` 与既有 `×` 两钮（两钮恒显，裁决点 5 的 A）。
  const actions = card.locator(".lumir-hp-qc-actions");
  await expect(actions.locator(".lumir-hp-qc-at")).toHaveCount(1);
  await expect(actions.locator(".lumir-hp-qc-at")).toHaveAttribute("aria-label", "插入图片引用");
  await expect(actions.locator(".lumir-hp-qc-x")).toHaveCount(1);
  // × 的读屏名是图片专用文案 D1169（change propose-image-card-label-dec11），不再复用 D371。
  await expect(actions.locator(".lumir-hp-qc-x")).toHaveAttribute("aria-label", "移除图片");
  // 元信息行是 `Image N · W×H`（编号 + 宽高，文件名不上屏）。
  await expect(card.locator(".lumir-hp-qc-src")).toHaveText(`Image 1 · ${WRITTEN.width}×${WRITTEN.height}`);

});

test("两张图：编号徽标按位序 1 / 2（只数图片块）", async ({ page }) => {
  await openPanel(page, { empty: true });
  await pasteImage(page);
  await pasteImage(page, [137, 80, 78, 72]);

  const cards = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0).locator(".lumir-hp-qc-ord")).toHaveText("1");
  await expect(cards.nth(1).locator(".lumir-hp-qc-ord")).toHaveText("2");
});

test("@ 插入引用：点击在光标处插入 Image N（N = 该卡编号）", async ({ page }) => {
  await openPanel(page, { empty: true });
  await page.locator(".lumir-hp-composer").click();
  await pasteImage(page);

  const card = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
  await expect(card).toHaveCount(1);
  await card.locator(".lumir-hp-qc-at").click();
  // 段落里出现引用文本 `Image 1`（N 与该卡编号一致）。
  await expect(page.locator(".lumir-hp-composer")).toContainText("Image 1");
});

test("文字行固定英文：en 界面下 Image N · W×H 与 zh 界面逐字相同，且与 @ 插入文本一致", async ({ page }) => {
  await stubTauri(page, { ...VAULT, config: { language: "en" } });
  await stubHarness(page, { snapshot: EMPTY_STATE });
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await pasteImage(page);
  const card = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
  await expect(card).toHaveCount(1);
  // 文字行与读屏名都是固定英文（两列同形），与 zh 界面（composer 态测试断言）逐字相同。
  await expect(card.locator(".lumir-hp-qc-src")).toHaveText(`Image 1 · ${WRITTEN.width}×${WRITTEN.height}`);
  await expect(card.locator(".lumir-hp-qc-thumb")).toHaveAccessibleName("Image 1");
  // @ 插入文本与文字行的 Image N 前缀逐字一致。
  await card.locator(".lumir-hp-qc-at").click();
  await expect(page.locator(".lumir-hp-composer")).toContainText("Image 1");
});

test("移除后位序重编：移除第一张，余图徽标 / 文字行 / 读屏名同步变 1（无空号）", async ({ page }) => {
  await openPanel(page, { empty: true });
  await pasteImage(page);
  await pasteImage(page, [137, 80, 78, 72]);

  const cards = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
  await expect(cards).toHaveCount(2);
  // 重编前：第二张卡的文字行 / 读屏名 / 徽标都是 2。
  await expect(cards.nth(1).locator(".lumir-hp-qc-src")).toHaveText(`Image 2 · ${WRITTEN.width}×${WRITTEN.height}`);
  await expect(cards.nth(1).locator(".lumir-hp-qc-thumb")).toHaveAccessibleName("Image 2");
  await cards.nth(0).locator(".lumir-hp-qc-x").click();
  const remaining = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
  await expect(remaining).toHaveCount(1);
  // 重编后：剩余那张卡的徽标 / 文字行 / 读屏名一起变 1（change propose-image-card-label-dec11 的
  // 删除重编同步；MUST NOT 出现「徽标是 1、文字行还写 Image 2」）。
  await expect(remaining.locator(".lumir-hp-qc-ord")).toHaveText("1");
  await expect(remaining.locator(".lumir-hp-qc-src")).toHaveText(`Image 1 · ${WRITTEN.width}×${WRITTEN.height}`);
  await expect(remaining.locator(".lumir-hp-qc-thumb")).toHaveAccessibleName("Image 1");
});

test("transcript 态：图片卡片可访问名含编号（D447 改形）+ 徽标在场", async ({ page }) => {
  await openPanel(page);
  const card = page.locator(".lumir-hp-msg-user .lumir-hp-imgcard");
  await expect(card).toHaveCount(1);
  // change add-harness-image-click-view-dec08：整卡 role=group，可访问名（D447）由缩略图按钮承担。
  await expect(card).toHaveAttribute("role", "group");
  await expect(card.locator(".lumir-hp-qc-thumb")).toHaveAccessibleName("Image 1");
  await expect(card.locator(".lumir-hp-qc-ord")).toHaveText("1");
  const badge = card.locator(".lumir-hp-qc-ord");
  const metrics = await card.evaluate((el) => {
    const badgeEl = el.querySelector(".lumir-hp-qc-ord")!;
    const body = el.closest(".lumir-hp-body")!;
    const cardStyle = getComputedStyle(el);
    const badgeStyle = getComputedStyle(badgeEl);
    const pseudo = getComputedStyle(badgeEl, "::before");
    const token = (name: string, prop: string) => {
      const probe = document.createElement("div");
      probe.style.setProperty(prop, `var(${name})`);
      document.body.append(probe);
      const value = getComputedStyle(probe).getPropertyValue(prop);
      probe.remove();
      return value;
    };
    return {
      cardWidth: el.getBoundingClientRect().width,
      bodyWidth: body.getBoundingClientRect().width,
      bodyPadding: getComputedStyle(body).padding,
      cardFontSize: cardStyle.fontSize,
      cardLineHeight: cardStyle.lineHeight,
      cardPadding: cardStyle.padding,
      badgeWidth: badgeEl.getBoundingClientRect().width,
      badgeHeight: badgeEl.getBoundingClientRect().height,
      badgeFontSize: badgeStyle.fontSize,
      badgeLineHeight: badgeStyle.lineHeight,
      badgeBackground: badgeStyle.backgroundColor,
      content: pseudo.content,
      color: pseudo.color,
      textToken: token("--text", "background-color"),
      contentBgToken: token("--content-bg", "color"),
    };
  });
  // change widen-harness-reading-column-dec17：1200 视口下阅读栏 448.5px；用户气泡按内容收缩
  // （222.34375），不再撑满栏宽，卡片只随气泡内容盒走（body − 26）。
  expect(metrics).toEqual({
    cardWidth: 196.34375,
    bodyWidth: 222.34375,
    bodyPadding: "8px 12px",
    cardFontSize: "13px",
    cardLineHeight: "19.5px",
    cardPadding: "4px 8px 4px 6px",
    badgeWidth: 16,
    badgeHeight: 16,
    badgeFontSize: "10.5px",
    badgeLineHeight: "10.5px",
    badgeBackground: metrics.textToken,
    content: '"1"',
    color: metrics.contentBgToken,
    textToken: metrics.textToken,
    contentBgToken: metrics.contentBgToken,
  });
  expect(metrics.bodyWidth).toBeLessThan(448.5);
  // 卡片只随气泡内容盒自然收窄（左右 padding 24px + 两侧 border 2px），不设置固定宽。
  expect(metrics.bodyWidth - metrics.cardWidth).toBeCloseTo(26, 1);

  // 像素区分：可见 glyph 必须真实贡献像素；撤掉伪元素前后若相同，就是“DOM 有 1、画面没 1”。
  const withGlyph = await badge.screenshot({ animations: "disabled" });
  const withoutGlyphRule = await page.addStyleTag({
    content: ".lumir-hp-msg-user .lumir-hp-qc-ord::before { content: none !important; }",
  });
  const withoutGlyph = await badge.screenshot({ animations: "disabled" });
  const identical = withGlyph.length === withoutGlyph.length && withGlyph.every((value, index) => value === withoutGlyph[index]);
  expect(identical, "编号 glyph 必须在 badge 像素中可见").toBe(false);
  await withoutGlyphRule.evaluate((el) => el.parentNode?.removeChild(el));
  await expect(badge).toHaveJSProperty("textContent", "1");
  // transcript 态无动作钮。
  await expect(card.locator(".lumir-hp-qc-at")).toHaveCount(0);
  await expect(card.locator(".lumir-hp-qc-x")).toHaveCount(0);

  await expectScreenshot(card, "m454-image-card-transcript-numbered.png");
});

test("跨锚点删除走 update 路径（贴图 → 打字 → 再贴图）：文字行 / 读屏名 / 组名 / 徽标同步重编", async ({ page }) => {
  await openPanel(page, { empty: true });
  await twoAnchors(page);
  // 第二张卡贴上 DOM 标记：删除第一张后若仍复用同一元素（update 路径），标记仍在；重建则丢失。
  // 这条断言钉住「本用例覆盖 update 路径」，否则它退化到同锚点重建路径（P2-1 的缺口）。
  await page.locator(CARDS).nth(1).evaluate((el) => { (el as unknown as { __mark?: number }).__mark = 1; });
  await expect(page.locator(CARDS).nth(1).locator(".lumir-hp-qc-src")).toHaveText("Image 2 · 640×360");
  await page.locator(CARDS).nth(0).locator(".lumir-hp-qc-x").click();
  await expect(page.locator(CARDS)).toHaveCount(1);
  const reused = await page.locator(CARDS).first().evaluate((el) => (el as unknown as { __mark?: number }).__mark === 1);
  expect(reused, "跨锚点删除必须复用 DOM（走 update），否则本条不覆盖 update 路径").toBe(true);
  await expect(page.locator(CARDS).first().locator(".lumir-hp-qc-ord")).toHaveText("1");
  await expect(page.locator(CARDS).first().locator(".lumir-hp-qc-thumb")).toHaveAccessibleName("Image 1");
  await expect(page.locator(CARDS).first().locator(".lumir-hp-qc-src")).toHaveText("Image 1 · 640×360");
  await expect(page.locator(CARDS).first()).toHaveAttribute("aria-label", "Image 1 · 640×360");
});

test("无宽高卡（读回补记）跨锚点重编后宽高保持", async ({ page }) => {
  await openPanel(page, { empty: true, written: { name: WRITTEN.name } });
  await twoAnchors(page);
  // 写盘桩不返回宽高 ⇒ 卡片模型无宽高，文字行经读回补记 1×1（合成 PNG 的自然尺寸）。
  await expect(page.locator(CARDS).nth(1).locator(".lumir-hp-qc-src")).toHaveText("Image 2 · 1×1");
  await page.locator(CARDS).nth(0).locator(".lumir-hp-qc-x").click();
  await expect(page.locator(CARDS)).toHaveCount(1);
  await expect(page.locator(CARDS).first().locator(".lumir-hp-qc-ord")).toHaveText("1");
  // 重编后宽高必须保持（spec「B、C 的宽高保持」），MUST NOT 被 update 的空宽高覆盖成裸 Image 1。
  await expect(page.locator(CARDS).first().locator(".lumir-hp-qc-src")).toHaveText("Image 1 · 1×1");
});

test("无宽高卡读回前重编，读回后文字行 / 组名编号不陈旧", async ({ page }) => {
  await openPanel(page, { empty: true, written: { name: WRITTEN.name } });
  await page.evaluate(() => {
    const w = window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => unknown } };
    const inner = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: unknown) => {
      if (cmd === "harness_read_image") await new Promise((r) => setTimeout(r, 1500));
      return inner(cmd, args);
    };
  });
  await twoAnchors(page);
  // 读回延迟 1.5s：在这之前删掉第一张，第二张的编号已重编为 1，读回后到。
  await page.locator(CARDS).nth(0).locator(".lumir-hp-qc-x").click();
  await expect(page.locator(CARDS)).toHaveCount(1);
  await page.waitForTimeout(2500);
  await expect(page.locator(CARDS).first().locator(".lumir-hp-qc-ord")).toHaveText("1");
  // 文字行与组名必须用当前编号（1）+ 读回宽高（1×1），MUST NOT 写回旧编号 Image 2。
  await expect(page.locator(CARDS).first().locator(".lumir-hp-qc-src")).toHaveText("Image 1 · 1×1");
  await expect(page.locator(CARDS).first()).toHaveAttribute("aria-label", "Image 1 · 1×1");
});
