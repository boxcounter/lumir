// 设置项 + modeline 阅读栏宽：真实 range、单源预览/提交、焦点、几何与旧手柄退场。
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { configApplied, fileText, stubTauri } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:content-width/宽度配置项与校验
// Guards: openspec:content-width/宽度持久化与写入纪律
// Guards: openspec:content-width/宽度变化的测量与重排口径
// Guards: openspec:content-width/内容模式决定 pane 宽度策略
// Guards: openspec:content-width/设置与 modeline 调宽入口

const PARAGRAPH = "Ordinary paragraph with enough words to wrap across the reading column so that the width of the column is measurable and the wrap count changes when the column widens. ";
const DOC = [PARAGRAPH.repeat(6).trim(), "", ...Array.from({ length: 30 }, (_, i) => `line ${String(i + 1).padStart(2, "0")} filler`), ""].join("\n");

async function open(page: Page, options: { width?: number; failures?: Record<string, { code: string; message: string }>; split?: boolean; theme?: "light" | "dark" | "eink" } = {}): Promise<void> {
  await stubTauri(page, {
    entries: [
      { path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 },
      ...(options.split ? [{ path: "other.md", kind: "file", size: DOC.length, mtime_ms: 0 }] : []),
    ],
    files: { "doc.md": DOC, ...(options.split ? { "other.md": DOC } : {}) },
    config: { content_width: options.width, theme: options.theme, ...(options.split ? { keys: { F2: "pane.split" } } : {}) },
    failures: options.failures,
  });
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await expectCurrentDoc(page, "doc.md");
  await configApplied(page);
  if (options.split) {
    await page.keyboard.press("F2");
    await page.locator('.ft-row[title="other.md"]').click();
    await expect(page.locator(".editor-pane")).toHaveCount(2);
  }
}

async function widthToken(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--layout-doc-measure").trim());
}

async function uiValueWrites(page: Page): Promise<Array<{ key: string; value: unknown }>> {
  return page.evaluate(() => [...((window as never as { __uiValueWrites: Array<{ key: string; value: unknown }> }).__uiValueWrites ?? [])]);
}

async function openModelineWidth(page: Page): Promise<void> {
  await page.locator(".modeline-content-width").click();
  await expect(page.locator("#lumir-content-width-popover")).toBeVisible();
  await expect(page.locator("#lumir-modeline-content-width")).toBeFocused();
}

async function dragRange(page: Page, selector: string, target: number, release = false): Promise<void> {
  const range = page.locator(selector);
  const box = (await range.boundingBox())!;
  const min = Number(await range.getAttribute("min"));
  const max = Number(await range.getAttribute("max"));
  let x = box.x + ((target - min) / (max - min)) * box.width;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 2, y);
  await page.mouse.down();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.mouse.move(x, y, { steps: 8 });
    const current = Number(await range.inputValue());
    if (current === target) break;
    x += ((target - current) / (max - min)) * box.width;
  }
  await expect(range).toHaveValue(String(target));
  if (release) await page.mouse.up();
}

test("配置启动生效，旧手柄零节点，modeline 入口有完整读屏名", async ({ page }) => {
  await open(page, { width: 800 });
  await expect.poll(() => widthToken(page)).toBe("800px");
  await expect(page.locator(".content-width-handles, .content-width-handle")).toHaveCount(0);
  const entry = page.locator(".modeline-content-width");
  await expect(entry).toHaveAttribute("aria-label", "栏宽：调整阅读内容区域宽度");
  await expect(entry).toHaveAttribute("aria-haspopup", "true");
  await expect(entry).toHaveAttribute("aria-controls", "lumir-content-width-popover");
  await openModelineWidth(page);
  await expect(page.locator("#lumir-modeline-content-width")).toHaveAccessibleName("内容区域宽度");
  await expect(page.locator('label[for="lumir-modeline-content-width"]')).toHaveText("内容区域宽度");
  await expect(page.locator("#lumir-modeline-content-width")).toHaveValue("800");
  await expect(page.locator("#lumir-modeline-content-width")).toHaveAttribute("aria-valuetext", "800 像素");
});

test("modeline range 拖动实时预览且零写，松手一次写，文档不变，Escape 交还焦点", async ({ page }) => {
  await open(page);
  const before = await fileText(page, "doc.md");
  const heightBefore = await page.locator(".cm-line").first().evaluate((node) => node.getBoundingClientRect().height);
  await openModelineWidth(page);
  await dragRange(page, "#lumir-modeline-content-width", 920);
  await expect.poll(() => widthToken(page)).toBe("920px");
  expect(await uiValueWrites(page)).toEqual([]);
  await expect(page.locator("#lumir-modeline-content-width-value")).toHaveText("920 px");
  await page.mouse.up();
  expect(await uiValueWrites(page)).toEqual([{ key: "content_width", value: 920 }]);
  expect(await fileText(page, "doc.md")).toBe(before);
  const heightAfter = await page.locator(".cm-line").first().evaluate((node) => node.getBoundingClientRect().height);
  expect(heightAfter).toBeLessThan(heightBefore);
  await page.keyboard.press("Escape");
  await expect(page.locator("#lumir-content-width-popover")).toBeHidden();
  await expect(page.locator(".modeline-content-width")).toBeFocused();
});

test("light dismiss 不抢焦点，打开设置前 Popover 已关闭", async ({ page }) => {
  await open(page);
  await openModelineWidth(page);
  await page.locator(".modeline-theme").click();
  await expect(page.locator("#lumir-content-width-popover")).toBeHidden();
  await expect(page.locator(".modeline-theme")).toBeFocused();
  expect((await uiValueWrites(page)).filter((write) => write.key === "content_width")).toEqual([]);
  await openModelineWidth(page);
  await page.keyboard.press("Meta+Comma");
  await expect(page.locator("#lumir-content-width-popover")).toBeHidden();
  await expect(page.locator(".lumir-set-panel")).toBeVisible();
  expect(await page.locator("#app").evaluate((node) => (node as HTMLElement).inert)).toBe(true);
});

test("无变化不写，上下限只提交钳制意图，重开与重载保持", async ({ page }) => {
  await open(page);
  await openModelineWidth(page);
  const range = page.locator("#lumir-modeline-content-width");
  await range.evaluate((node) => {
    const input = node as HTMLInputElement;
    input.value = "760";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(await uiValueWrites(page)).toEqual([]);
  await dragRange(page, "#lumir-modeline-content-width", 1200, true);
  expect(await uiValueWrites(page)).toEqual([{ key: "content_width", value: 1200 }]);
  await page.keyboard.press("Escape");
  await openModelineWidth(page);
  await expect(range).toHaveValue("1200");
  await page.keyboard.press("Escape");
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
    config: { content_width: 1200 },
  });
  await page.reload();
  await configApplied(page);
  await expect.poll(() => widthToken(page)).toBe("1200px");
  await openModelineWidth(page);
  await expect(range).toHaveValue("1200");
});

test("写盘失败 toast + 诊断日志，运行期宽度不回滚", async ({ page }) => {
  await open(page, { failures: { config_set_ui_value: { code: "config_write_failed", message: "只读文件系统" } } });
  await openModelineWidth(page);
  await dragRange(page, "#lumir-modeline-content-width", 880, true);
  await expect.poll(() => widthToken(page)).toBe("880px");
  await expect(page.locator(".lumir-toast", { hasText: "内容宽度没能存进配置" })).toContainText("只读文件系统");
  await expect(page.locator(".lumir-toast", { hasText: "内容宽度没能存进配置" })).toContainText("本次调整仍生效，重启后恢复");
  const warnings = await page.evaluate(() => ((window as never as { __logEvents: Array<{ event: string; fields: Record<string, string> }> }).__logEvents ?? []).filter((entry) => entry.event === "config_warning").map((entry) => entry.fields.message ?? ""));
  expect(warnings.some((message) => message.includes("只读文件系统"))).toBe(true);
});

test("宽窄窗与三主题：入口至少 24×24，其他控件在界内，modeline 不横溢", async ({ page }) => {
  await open(page);
  for (const theme of ["light", "dark", "eink"] as const) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    for (const width of [1200, 700, 560]) {
      await page.setViewportSize({ width, height: 800 });
      const reading = await page.locator(".modeline").evaluate((line) => {
        const entry = line.querySelector(".modeline-content-width")!.getBoundingClientRect();
        const controls = [...line.querySelectorAll("button")].filter((node) => node.getClientRects().length > 0).map((node) => {
          const rect = node.getBoundingClientRect();
          return { left: rect.left, right: rect.right };
        });
        return { client: line.clientWidth, scroll: line.scrollWidth, w: entry.width, h: entry.height, controls, viewport: innerWidth };
      });
      expect(reading.w, `${theme}/${width}`).toBeGreaterThanOrEqual(24);
      expect(reading.h, `${theme}/${width}`).toBeGreaterThanOrEqual(24);
      expect(reading.scroll, `${theme}/${width}`).toBeLessThanOrEqual(reading.client);
      for (const control of reading.controls) {
        expect(control.left).toBeGreaterThanOrEqual(0);
        expect(control.right).toBeLessThanOrEqual(reading.viewport);
      }
    }
  }
});

test("双 pane 共用意图且容量钳制不回写，code 仍满 pane 且无手柄", async ({ page }) => {
  await open(page, { split: true });
  await openModelineWidth(page);
  await dragRange(page, "#lumir-modeline-content-width", 1200, true);
  expect(await uiValueWrites(page)).toEqual([{ key: "content_width", value: 1200 }]);
  const geometry = await page.locator(".editor-pane").evaluateAll((panes) => panes.map((pane) => ({
    pane: pane.getBoundingClientRect().width,
    content: pane.querySelector(".cm-content")!.getBoundingClientRect().width,
  })));
  for (const item of geometry) expect(item.content).toBeLessThanOrEqual(item.pane - 48 + 1);
  await expect.poll(() => widthToken(page)).toBe("1200px");

  const code = "const alpha = 1;\nconst bravo = 2;\n";
  await stubTauri(page, { entries: [{ path: "main.ts", kind: "file", size: code.length, mtime_ms: 0 }], files: { "main.ts": code } });
  await page.goto("/");
  await page.locator('.ft-row[title="main.ts"]').click();
  await configApplied(page);
  const codeGeometry = await page.evaluate(() => ({
    content: document.querySelector(".cm-content")!.getBoundingClientRect(),
    scroller: document.querySelector(".cm-scroller")!.getBoundingClientRect(),
  }));
  expect(codeGeometry.content.left).toBeCloseTo(codeGeometry.scroller.left, 0);
  expect(codeGeometry.content.right).toBeCloseTo(codeGeometry.scroller.right, 0);
  await expect(page.locator(".content-width-handles, .content-width-handle")).toHaveCount(0);
});


const REVIEW_DIR = process.env.LUMIR_CONTENT_WIDTH_REVIEW_DIR;

test("候选图矩阵：三主题 × 宽窗/窄窗/双 pane，modeline 不横溢", async ({ page }) => {
  for (const theme of ["light", "dark", "eink"] as const) {
    for (const item of [
      { name: "wide", width: 1200, split: false },
      { name: "narrow", width: 560, split: false },
      { name: "double", width: 1200, split: true },
    ] as const) {
      await page.setViewportSize({ width: item.width, height: 800 });
      await open(page, { theme, split: item.split });
      if (item.name === "wide") await openModelineWidth(page);
      const geometry = await page.locator(".modeline").evaluate((line) => ({
        client: line.clientWidth,
        scroll: line.scrollWidth,
      }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.client);
      await expect(page.locator(".modeline-content-width")).toBeVisible();
      if (REVIEW_DIR !== undefined) {
        mkdirSync(REVIEW_DIR, { recursive: true });
        await page.screenshot({
          path: path.join(REVIEW_DIR, `${theme}-${item.name}${item.name === "wide" ? "-popover" : ""}.png`),
          animations: "disabled",
        });
      }
    }
  }
});
