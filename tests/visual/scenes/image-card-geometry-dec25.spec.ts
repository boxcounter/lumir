import { expect, test, type Page } from "@playwright/test";
import { standardProviders } from "./provider-config";
import { configApplied, stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:ui-design-system/状态切换不改变盒几何
// Guards: openspec:harness/模型图片能力声明

// 真实 composer 图片卡经能力闸拒绝原位转 is-error：三主题下卡盒、下方编辑行与
// .lumir-hp-composer-box 几何不变；border-width 不变（错态靠不占盒的 inset 描边强调）。
// 旧样式把 is-error 的 border-width 改成 2px，会让卡盒长高 2px、下方编辑行与 composer 盒
// 跟着位移，因此本文件在修复前必红（REVIEW.md「断言等价于子串」条的反向必红口径）。
// 不并入 m440：那守图片卡结构与内容，这里守状态切换的盒几何，需要逐主题、逐次发送前后对拍。

// WebKit 对边框在双倍密度下的取整与 Chromium 单倍密度不同（与同批 state-switch 场景同口径）。
test.use({ deviceScaleFactor: async ({ browserName }, use) => use(browserName === "webkit" ? 2 : 1) });

type Theme = "light" | "dark" | "eink";
type Box = [number, number, number, number];

interface Snapshot {
  card: Box;
  line: Box;
  box: Box;
  border: string[];
  borderColor: string;
  boxShadow: string;
}

const PROMPT = "这里哪里不对？";
const DOC = "# 图片卡片几何\n\n第一段。\n";
const WRITTEN = { name: "pasted-0f9a8b7c6d5e4f.webp", width: 640, height: 360 };
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PROVIDERS = standardProviders();
const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

/** 真实 composer 打开路径：主题走配置通道；harness_send 桩回能力闸拒绝信封，
 *  harness_state / 图片读写按 m440 同型应答，config_get 补与真后端同形的 harness 段。 */
async function openComposer(page: Page, theme: Theme): Promise<void> {
  await stubTauri(page, { ...VAULT, config: { theme } });
  await page.addInitScript(({ providers, written, png }) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__imageRejections = 0;
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_send") {
        w.__imageRejections += 1;
        throw {
          code: "harness_image_unsupported",
          message: "当前模型 probe-model 不支持图片输入（桩）",
          params: { model: "probe-model" },
        };
      }
      if (cmd === "harness_write_image") return written;
      if (cmd === "harness_read_image") return png;
      if (cmd === "harness_abort") return null;
      if (cmd === "harness_state") {
        return JSON.stringify({
          messages: [],
          usage: { ctx_pct: 0, cache_pct_session: 0 },
          pending_approval: null,
          warn_ctx_pct: 85,
        });
      }
      const result = await origInvoke(cmd, args);
      if (cmd === "config_get" && result?.config) {
        result.config.harness = {
          provider: "mock",
          providers,
          permissions: { allow: [], deny: [] },
          loop_max: 8,
          warn_ctx_pct: 85,
          auto_compact: true,
        };
      }
      return result;
    };
  }, { providers: PROVIDERS, written: WRITTEN, png: PNG_B64 });
  await page.goto("/");
  await configApplied(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect(page.locator(".lumir-hp-composer .cm-content")).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** 从真实粘贴事件进入图片卡创建路径，不手工插卡或切换错误类。 */
async function pasteImage(page: Page): Promise<void> {
  await page.locator(".lumir-hp-composer").evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "paste.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
  });
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.waitForTimeout(250); // --dur-ui 的 border-color / background 过渡
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

/** 以 .lumir-hp-composer-area 为公共原点读几何：拒绝产生的绝对定位 toast 若影响外层，
 *  相对容器的偏移仍应不变（不把外层位移误算进输入区）。 */
async function snapshot(page: Page): Promise<Snapshot> {
  return (await page.evaluate((prompt) => {
    const area = document.querySelector<HTMLElement>(".lumir-hp-composer-area");
    const box = document.querySelector<HTMLElement>(".lumir-hp-composer-box");
    const card = document.querySelector<HTMLElement>(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
    const line = Array.from(document.querySelectorAll<HTMLElement>(".lumir-hp-composer .cm-content .cm-line"))
      .find((el) => el.textContent?.includes(prompt));
    if (!area || !box || !card || !line) throw new Error("composer 几何探针缺宿主：无法空过");
    const origin = area.getBoundingClientRect();
    const boxOf = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) throw new Error("零尺寸几何");
      return [r.x - origin.x, r.y - origin.y, r.width, r.height] as [number, number, number, number];
    };
    const cs = getComputedStyle(card);
    return {
      card: boxOf(card),
      line: boxOf(line),
      box: boxOf(box),
      border: [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth],
      borderColor: cs.borderTopColor,
      boxShadow: cs.boxShadow,
    };
  }, PROMPT)) as Snapshot;
}

function expectSameBox(before: Box, after: Box, what: string): void {
  const fields = ["x", "y", "width", "height"] as const;
  before.forEach((value, i) => {
    const delta = Math.abs(value - after[i]);
    expect(delta, `${what}.${fields[i]}：${value} → ${after[i]}（Δ ${delta}）`).toBeLessThanOrEqual(0.01);
  });
}

for (const theme of ["light", "dark", "eink"] as const) {
  test(`真实图片卡被能力闸拒绝转 is-error 不改卡盒、下方编辑行与 composer 外框：${theme}`, async ({ page }) => {
    await openComposer(page, theme);
    await page.locator(".lumir-hp-composer").click();
    await page.keyboard.type("先看这张图");
    await pasteImage(page);
    await expect(page.locator(".lumir-hp-composer .lumir-hp-imgcard")).toBeVisible();
    await page.keyboard.type(PROMPT);

    const card = page.locator(".lumir-hp-composer .cm-content .lumir-hp-cwidget > .lumir-hp-imgcard");
    await expect(card).toHaveCount(1);
    await expect(card).not.toHaveClass(/is-error/);
    await expect(page.locator(".lumir-hp-composer .cm-content .cm-line").filter({ hasText: PROMPT })).toHaveCount(1);
    await page.mouse.move(0, 0); // 清掉 hover 边框色，避免读到状态伪类
    await settle(page);
    const before = await snapshot(page);
    expect(before.card[2], "图片卡宽度非零").toBeGreaterThan(100);
    expect(before.card[3], "图片卡高度非零").toBeGreaterThan(50);
    expect(before.line[1], "编辑行在图片卡正下方").toBeGreaterThanOrEqual(before.card[1] + before.card[3] - 0.01);
    expect(before.border, "普通卡初始四边 1px").toEqual(["1px", "1px", "1px", "1px"]);

    await page.locator(".lumir-hp-send").click();
    await expect(card).toHaveClass(/is-error/);
    await expect(page.locator(".lumir-hp-composer")).toContainText(PROMPT);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __imageRejections?: number }).__imageRejections ?? 0)).toBe(1);
    await expect(page.locator('.lumir-toast[data-tone="error"]')).toBeVisible();
    await page.mouse.move(0, 0);
    await settle(page);
    const after = await snapshot(page);

    expectSameBox(before.card, after.card, `${theme} 图片卡`);
    expectSameBox(before.line, after.line, `${theme} 下方编辑行`);
    expectSameBox(before.box, after.box, `${theme} composer-box`);
    expect(after.border, `${theme} 错态不改 border-width`).toEqual(before.border);
    expect(after.borderColor, `${theme} 错态仍以语义色标出`).not.toBe(before.borderColor);
    expect(after.boxShadow, `${theme} 错态用不占盒的 inset 描边强调`).toContain("inset");
    expect(before.boxShadow, `${theme} 普通卡没有 inset 描边`).not.toContain("inset");
    await card.hover();
    await expect(card).toHaveCSS("box-shadow", after.boxShadow);
    expectSameBox(after.card, (await snapshot(page)).card, `${theme} 错态悬停`);
  });
}
