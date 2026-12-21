// 定时任务被拒点击提示（change fix-cron-rejection-notice-dec21）：归属图标 + 「定时任务：」前缀、
// 锚 cron 指示钮上方（无有效任务时锚 modeline 右端）、动作钮 / 常驻可关闭分档、面板让位。
// 数据全部合成（任务名 / 会话 id / vault 路径均为虚构）。
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:cron/被拒点击提示的归属与呈现

const DOC = "# Alpha\n\n正文一段。";

const DAY = 24 * 60 * 60 * 1000;

function todayAt(hour: number, minute: number): number {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

function listFixture() {
  return {
    has_tasks: true,
    failed_count: 0,
    pending_count: 0,
    runs_max: 10,
    tasks: [
      {
        id: "digest",
        name: "晨间摘要",
        vault: "/tmp/lumir-visual-synthetic",
        at: "08:30",
        days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        delivery: "run-then-notify",
        paused: false,
        next_fire: null,
        last_run: null,
        runs: [
          { started_at: todayAt(8, 31), source: "scheduled", status: "completed", session_id: "s-synthetic-1", retry: false, failure: null },
        ],
      },
    ],
  };
}

/** 装 cron 后端桩：`cron_list` 回合成读数。 */
async function stubCron(page: Page): Promise<void> {
  const list = listFixture();
  await page.addInitScript((payload) => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "cron_list") return payload;
      if (cmd === "cron_pause") return { id: args.id, paused: args.paused, effect: "active", skip_today: false };
      if (cmd === "cron_run_now" || cmd === "cron_run_notified") return null;
      return invoke(cmd, args);
    };
  }, list);
}

async function fireState(page: Page, state: { has_tasks: boolean; failed_count: number; pending_count: number }): Promise<void> {
  await page.evaluate((payload) => {
    const w = window as unknown as { __fireEvent?: (name: string, payload: unknown) => void };
    w.__fireEvent?.("cron:state", payload);
  }, state);
}

async function fireNotice(page: Page, code: string): Promise<void> {
  await page.evaluate((c) => {
    const w = window as unknown as { __fireEvent?: (name: string, payload: unknown) => void };
    w.__fireEvent?.("cron:notice", { code: c });
  }, code);
}

async function boot(page: Page): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCron(page);
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
}

test("有有效任务：提示锚在 cron 指示钮上方、带图标与「打开定时任务」、无 ✕ 与关闭钮", async ({ page }) => {
  await boot(page);
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  await expect(page.locator(".modeline-cron")).toBeVisible();
  await fireNotice(page, "cron_click_task_deleted");
  const toast = page.locator(".lumir-toast");
  await expect(toast).toHaveCount(1);
  // 归属：图标 + 「定时任务：」前缀。
  await expect(toast.locator(".toast-cron-icon svg")).toHaveCount(1);
  await expect(toast).toContainText("定时任务：这条提醒对应的任务已删除");
  // 收口：带动作按钮、neutral 语气（无 ✕ / 竖条 / role=alert）、无关闭钮。
  await expect(toast.locator(".toast-action")).toHaveText("打开定时任务");
  await expect(toast.locator(".toast-close")).toHaveCount(0);
  await expect(toast.locator(".toast-glyph")).toHaveCount(0);
  await expect(toast).not.toHaveAttribute("data-tone", "error");
  await expect(toast).not.toHaveAttribute("role", "alert");
  // 锚点：右下对齐 cron 指示钮上沿（右对齐按钮右缘、底贴按钮上沿）。
  const ir = await page.locator(".modeline-cron").boundingBox();
  const tr = await toast.boundingBox();
  expect(ir).not.toBeNull();
  expect(tr).not.toBeNull();
  expect(Math.abs(tr!.x + tr!.width - (ir!.x + ir!.width))).toBeLessThan(1.5);
  expect(Math.abs(tr!.y + tr!.height - ir!.y)).toBeLessThan(1.5);
  await expectScreenshot(page.locator(".app-shell"), "cron-rejection-hastasks.png");
});

test("无有效任务：提示锚在 modeline 右端、带关闭钮、不自动消失、无动作钮", async ({ page }) => {
  await boot(page);
  await expect(page.locator(".modeline-cron")).toBeHidden();
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await fireNotice(page, "cron_click_notice_stale");
  const toast = page.locator(".lumir-toast");
  await expect(toast).toHaveCount(1);
  await expect(toast.locator(".toast-cron-icon svg")).toHaveCount(1);
  await expect(toast).toContainText("定时任务：这条提醒已过期，今天到点会再提醒");
  // 常驻可关闭：无动作钮、有关闭钮、sticky 标记（persistent，无自动消失计时）。
  await expect(toast.locator(".toast-action")).toHaveCount(0);
  await expect(toast.locator(".toast-close")).toHaveCount(1);
  await expect(toast).toHaveAttribute("data-sticky-text", "定时任务：这条提醒已过期，今天到点会再提醒");
  // 不自动消失：推进假时钟 10s 仍在场。
  await page.clock.runFor(10_000);
  await expect(toast).toHaveCount(1);
  // 锚点：右下对齐 modeline 右段上沿。
  const rr = await page.locator(".modeline-right").boundingBox();
  const tr = await toast.boundingBox();
  expect(rr).not.toBeNull();
  expect(tr).not.toBeNull();
  expect(Math.abs(tr!.x + tr!.width - (rr!.x + rr!.width))).toBeLessThan(1.5);
  expect(Math.abs(tr!.y + tr!.height - rr!.y)).toBeLessThan(1.5);
  await expectScreenshot(page.locator(".app-shell"), "cron-rejection-notasks.png");
});

test("面板打开时提示让位到面板上方、互不遮盖", async ({ page }) => {
  await boot(page);
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  await fireNotice(page, "cron_click_task_deleted");
  const toast = page.locator(".lumir-toast");
  await expect(toast).toHaveCount(1);
  // 打开面板。
  await page.locator(".modeline-cron").click();
  const panel = page.locator("#lumir-cron-popover");
  await expect(panel).toBeVisible();
  // 让位：提示整体在面板上方，两者矩形不相交。
  const pr = await panel.boundingBox();
  const tr = await toast.boundingBox();
  expect(pr).not.toBeNull();
  expect(tr).not.toBeNull();
  expect(tr!.y + tr!.height).toBeLessThanOrEqual(pr!.y + 0.5);
  // 关闭面板后回位到紧贴锚点上沿。
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  const ir = await page.locator(".modeline-cron").boundingBox();
  const tr2 = await toast.boundingBox();
  expect(Math.abs(tr2!.y + tr2!.height - ir!.y)).toBeLessThan(1.5);
});

test("1200 / 700 / 560 宽：提示不溢出视口", async ({ page }) => {
  await boot(page);
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  for (const width of [1200, 700, 560]) {
    await page.setViewportSize({ width, height: 600 });
    // 清掉上一轮的提示（动作钮提示不合并、逐条堆叠），再按当前宽度重发一条。
    await page.evaluate(() => document.querySelectorAll(".lumir-toast").forEach((el) => el.remove()));
    await fireNotice(page, "cron_click_task_deleted");
    const toast = page.locator(".lumir-toast");
    await expect(toast).toHaveCount(1);
    const tr = await toast.boundingBox();
    expect(tr).not.toBeNull();
    expect(tr!.x).toBeGreaterThanOrEqual(0);
    expect(tr!.y).toBeGreaterThanOrEqual(0);
    expect(tr!.x + tr!.width).toBeLessThanOrEqual(width + 0.5);
    expect(tr!.y + tr!.height).toBeLessThanOrEqual(600 + 0.5);
  }
});
