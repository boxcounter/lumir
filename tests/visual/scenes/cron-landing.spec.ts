// 落地位置回报（change add-cron-run-landing-dec22）：任务列表行主动作分叉——带落地目标的运行记录
// 主动作「打开并定位」，「打开会话」收进「…」菜单；无落地目标维持「打开」。数据全部合成。
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:cron/落地入口与点击语义分叉

const DOC = "# 目标\n\n正文一段。";

const ALL_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

function dateKeyOf(millis: number): string {
  const date = new Date(millis);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function todayAt(hour: number, minute: number): number {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

async function stubCronLanding(page: Page): Promise<void> {
  const today = dateKeyOf(Date.now());
  const list = {
    has_tasks: true,
    failed_count: 0,
    pending_count: 0,
    runs_max: 10,
    tasks: [
      {
        id: "landing",
        name: "落地任务",
        vault: "/tmp/lumir-visual-synthetic",
        at: "09:00",
        days: ALL_DAYS,
        delivery: "silent-run",
        paused: false,
        next_fire: null,
        last_run: null,
        runs: [
          {
            started_at: todayAt(9, 0),
            source: "scheduled",
            status: "completed",
            session_id: "s-synthetic-landing",
            retry: false,
            failure: null,
            landing: {
              path: "日志/2026-12-22.md",
              heading: "今天的标题",
              line: 3,
              revision: "abc123",
            },
          },
          {
            started_at: todayAt(8, 0),
            source: "scheduled",
            status: "completed",
            session_id: "s-synthetic-plain",
            retry: false,
            failure: null,
            landing: null,
          },
        ],
      },
    ],
  };
  await page.addInitScript((payload) => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "cron_list") return payload;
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

test("带落地目标的运行记录行：主动作「打开并定位」，「打开会话」收进「…」菜单", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCronLanding(page);
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  await page.locator(".modeline-cron").click();
  const panel = page.locator("#lumir-cron-popover");
  await expect(panel).toBeVisible();
  // 展开「今天」按天区，露出运行记录行。
  await panel.locator('[data-section="today"] .cron-row').first().click();
  // 带落地目标的运行行：主动作「打开并定位」。
  const landingRow = panel.locator(".cron-row").filter({ hasText: "落地任务" }).first();
  await expect(landingRow.locator(".cron-row-go")).toContainText("打开并定位");
  // 行尾「…」菜单里仍收着「打开会话」。
  await landingRow.locator(".cron-more").click();
  await expect(panel.locator(".cron-menu-item")).toContainText("打开会话");
});

