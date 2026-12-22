// 定时任务被拒点击提示（change fix-cron-rejection-notice-dec21）：归属图标 + 「定时任务：」前缀、
// 锚 cron 指示钮上方（无有效任务时锚 modeline 右端）、动作钮 / 常驻可关闭分档、面板让位。
// 数据全部合成（任务名 / 会话 id / vault 路径均为虚构）。
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { externalDelete, fireFsEvent, stubTauri } from "./tauri-stub";
// Guards: openspec:cron/被拒点击提示的归属与呈现
// Guards: openspec:ui-design-system/提示条的纵向堆叠、同文本合并与瞬态数量上限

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

test("冷启动重放：提示先到、首次状态未到，等状态后按有任务上屏（带动作钮）", async ({ page }) => {
  await boot(page);
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:10Z"));
  // 缺陷时序（fix-cron-rejection-variant-dec22）：被拒提示先到，首次 cron 状态尚未应用、指示钮
  // 仍是初始隐藏态。冻结时钟让 2000ms 兜底不会走完，验证提示确实在「等首次状态」而不是误判档。
  await fireNotice(page, "cron_click_task_deleted");
  await expect(page.locator(".lumir-toast")).toHaveCount(0);
  // 首次状态到位（有有效任务）：提示按「有任务」档上屏——带动作钮、无关闭钮。
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  const toast = page.locator(".lumir-toast");
  await expect(toast).toHaveCount(1);
  await expect(toast.locator(".toast-action")).toHaveText("打开定时任务");
  await expect(toast.locator(".toast-close")).toHaveCount(0);
});

test("无有效任务：提示锚在 modeline 右端、带关闭钮、不自动消失、无动作钮", async ({ page }) => {
  await boot(page);
  await expect(page.locator(".modeline-cron")).toBeHidden();
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  // 首次 cron:state 置位（无有效任务）：先置首次状态，让场景不依赖 2 秒兜底的时序。
  await fireState(page, { has_tasks: false, failed_count: 0, pending_count: 0 });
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
  await expectFlushWithIndicator(page);
  // 打开面板。
  await page.locator(".modeline-cron").click();
  const panel = page.locator("#lumir-cron-popover");
  await expect(panel).toBeVisible();
  // 让位：提示整体在面板上方，两者矩形不相交（重新定位异步，轮询到让位为止）。
  await page.waitForFunction(() => {
    const p = document.querySelector("#lumir-cron-popover");
    const t = document.querySelector(".lumir-toast-stack--cron > .lumir-toast");
    if (p === null || t === null) return false;
    const pr = p.getBoundingClientRect();
    const tr = t.getBoundingClientRect();
    return tr.bottom <= pr.top + 0.5;
  });
  // 关闭面板后回位到紧贴锚点上沿。
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expectFlushWithIndicator(page);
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

/** 等 cron 提示右下对齐 cron 指示钮上沿（重新同步是异步的，这里轮询到贴住为止）。 */
async function expectFlushWithIndicator(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const ind = document.querySelector(".modeline-cron");
    const toast = document.querySelector(".lumir-toast-stack--cron > .lumir-toast");
    if (ind === null || toast === null) return false;
    const ir = ind.getBoundingClientRect();
    const tr = toast.getBoundingClientRect();
    return Math.abs(tr.right - ir.right) < 1.5 && Math.abs(tr.bottom - ir.top) < 1.5;
  });
}

/** 等 cron 提示右下对齐 modeline 右段上沿。 */
async function expectFlushWithRight(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const right = document.querySelector(".modeline-right");
    const toast = document.querySelector(".lumir-toast-stack--cron > .lumir-toast");
    if (right === null || toast === null) return false;
    const rr = right.getBoundingClientRect();
    const tr = toast.getBoundingClientRect();
    return Math.abs(tr.right - rr.right) < 1.5 && Math.abs(tr.bottom - rr.top) < 1.5;
  });
}

test("提示在场时改窗口宽度 / 换主题 / 切换指示钮显隐后仍贴着锚点", async ({ page }) => {
  await boot(page);
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  await fireNotice(page, "cron_click_task_deleted");
  const toast = page.locator(".lumir-toast");
  await expect(toast).toHaveCount(1);
  await expectFlushWithIndicator(page);

  // 1) 改窗口宽度（跨媒体查询，modeline 右段布局变化）→ 仍贴指示钮。
  await page.setViewportSize({ width: 560, height: 600 });
  await expectFlushWithIndicator(page);

  // 2) 换主题名（主题钮文案变宽 → 锚点右缘位移）→ 仍贴指示钮。
  await page.evaluate(() => {
    const theme = document.querySelector<HTMLElement>(".modeline-theme");
    if (theme !== null) {
      theme.hidden = false;
      theme.textContent = "墨水屏";
    }
  });
  await expectFlushWithIndicator(page);

  // 3) 指示钮显隐（锚点解析切换）→ 无任务贴 modeline 右端，切回后贴指示钮。
  await fireState(page, { has_tasks: false, failed_count: 0, pending_count: 0 });
  await expect(page.locator(".modeline-cron")).toBeHidden();
  await expectFlushWithRight(page);
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  await expect(page.locator(".modeline-cron")).toBeVisible();
  await expectFlushWithIndicator(page);
});

test("pane 提示与 cron 提示同时在场：pane 提示让位上移、互不遮盖", async ({ page }) => {
  await boot(page);
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  await fireNotice(page, "cron_click_task_deleted");
  const cronToast = page.locator(".lumir-toast-stack--cron .lumir-toast");
  await expect(cronToast).toHaveCount(1);
  // 触发一条 pane 提示（外部删除的常驻提示）。
  await externalDelete(page, "doc.md");
  await fireFsEvent(page, [{ kind: "deleted", path: "doc.md", entry_kind: null }]);
  const paneToast = page.locator(".editor-pane .lumir-toast");
  await expect(paneToast).toHaveCount(1);
  // 让位：pane 提示整体在 cron 提示上方，矩形不相交（重新定位异步，轮询到让位为止）。
  await page.waitForFunction(() => {
    const c = document.querySelector(".lumir-toast-stack--cron > .lumir-toast");
    const p = document.querySelector(".editor-pane .lumir-toast");
    if (c === null || p === null) return false;
    const cb = c.getBoundingClientRect();
    const pb = p.getBoundingClientRect();
    return pb.bottom <= cb.top + 0.5;
  });
});
