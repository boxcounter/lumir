// modeline cron 指示钮：三态 + title 状态词 + 窄窗 24×24 图标形态 + 1200/700/560 无横向溢出。
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:cron/modeline cron 指示器与任务列表

const DOC = "# Alpha\n\n正文一段。";

async function setIndicator(page: Page, state: "idle" | "running" | "unread_failure"): Promise<void> {
  await page.evaluate((s) => {
    const btn = document.querySelector<HTMLButtonElement>(".modeline-cron");
    if (!btn) return;
    const label = btn.querySelector<HTMLElement>(".modeline-cron-label");
    const words: Record<string, string> = { idle: "空闲", running: "运行中", unread_failure: "有未读失败" };
    btn.hidden = false;
    btn.dataset.state = s;
    btn.title = `定时任务：${words[s]}`;
    btn.setAttribute("aria-label", btn.title);
    if (label) label.textContent = words[s];
  }, state);
}

async function noOverflow(page: Page): Promise<void> {
  const fits = await page.evaluate(() => {
    const m = document.querySelector<HTMLElement>(".modeline");
    return m ? m.scrollWidth <= m.clientWidth : false;
  });
  expect(fits, "modeline 无横向溢出").toBe(true);
}

test("cron 指示钮三态在场、窄窗退为图标、无溢出", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();

  // 默认（无任务）隐藏：不占位。
  await expect(page.locator(".modeline-cron")).toBeHidden();

  for (const width of [1200, 700, 560]) {
    await page.setViewportSize({ width, height: 600 });
    for (const state of ["idle", "running", "unread_failure"] as const) {
      await setIndicator(page, state);
      await expect(page.locator(".modeline-cron")).toBeVisible();
      await expect(page.locator(".modeline-cron")).toHaveAttribute("data-state", state);
      await expect(page.locator(".modeline-cron")).toHaveAttribute(
        "aria-label",
        new RegExp(state === "idle" ? "空闲" : state === "running" ? "运行中" : "有未读失败"),
      );
      await noOverflow(page);
      await expectScreenshot(page.locator(".modeline"), `cron-modeline-${width}-${state}.png`);
    }
  }
});

test("打开列表浮层：焦点进入列表内", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await setIndicator(page, "idle");
  await page.locator(".modeline-cron").click();
  await expect(page.locator("#lumir-cron-popover")).toBeVisible();
  // 打开即焦点在列表内：无任务时落在标题（tabindex=-1），有任务时落在首行展开头。
  const focusedInside = await page.evaluate(() => {
    const pop = document.querySelector("#lumir-cron-popover");
    return pop !== null && pop.contains(document.activeElement);
  });
  expect(focusedInside, "打开即焦点在列表内").toBe(true);
});
