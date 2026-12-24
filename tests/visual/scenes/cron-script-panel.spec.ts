// 脚本任务的任务面板（change add-cron-script-executor-dec22 §4.6 / §5.4）：「脚本」标记、退出码与耗时、
// 失败归类人话、越界写入的「看原因」、脚本行无会话动作，以及无参事件 `cron:open_tasks` 只打开任务列表。
// 数据全部合成。**不入像素基线**：没有原型核对过的视觉变化，基线 --update 前须 Alex 过目；
// 设 LUMIR_REVIEW_SHOTS_DIR 时把三宽截图写到该目录供过目（默认不写、不进门禁）。
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:cron/modeline cron 指示器与任务面板

const DOC = "# Alpha\n\n正文一段。";
const ALL_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

function todayAt(hour: number, minute: number): number {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

function runSeed(seed: Record<string, unknown>) {
  return {
    started_at: todayAt(9, 0),
    source: "scheduled",
    status: "completed",
    session_id: null,
    retry: false,
    failure: null,
    ...seed,
  };
}

function scriptFixture() {
  return {
    has_tasks: true,
    failed_count: 1,
    pending_count: 0,
    runs_max: 10,
    tasks: [
      {
        id: "tidy",
        name: "整理草稿目录",
        vault: "/tmp/lumir-visual-synthetic",
        at: "08:00",
        days: ALL_DAYS,
        every_hours: null,
        delivery: "run-then-notify",
        executor: "script",
        paused: false,
        next_fire: null,
        last_run: null,
        runs: [
          runSeed({
            started_at: todayAt(8, 0),
            script: { exit_code: 0, duration_ms: 3200, script_sha256: "0".repeat(64), write_dirs: ["drafts"], net: "offline" },
          }),
          runSeed({
            started_at: todayAt(10, 0),
            status: "failed",
            failure: { step: "run", reason: "write_out_of_scope" },
            script: { exit_code: 1, duration_ms: 450, denied_path: "notes/private/a.md" },
          }),
          runSeed({
            started_at: todayAt(11, 0),
            status: "failed",
            failure: { step: "start", reason: "fingerprint_mismatch" },
            script: {},
          }),
        ],
      },
      {
        id: "digest",
        name: "晨间摘要",
        vault: "/tmp/lumir-visual-synthetic",
        at: "08:30",
        days: ALL_DAYS,
        every_hours: null,
        delivery: "run-then-notify",
        executor: "agent",
        paused: false,
        next_fire: null,
        last_run: null,
        runs: [runSeed({ started_at: todayAt(8, 31), session_id: "s-synthetic-1" })],
      },
    ],
  };
}

async function stubCron(page: Page): Promise<void> {
  await page.addInitScript((payload) => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
    const calls: Array<[string, unknown]> = [];
    w.__cronCalls = calls;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "cron_list") return payload;
      if (cmd.startsWith("cron_") && cmd !== "cron_bridge_ready") {
        calls.push([cmd, args]);
        return null;
      }
      return invoke(cmd, args);
    };
  }, scriptFixture());
}

async function boot(page: Page): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCron(page);
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await page.evaluate(() => {
    const w = window as unknown as { __fireEvent?: (name: string, payload: unknown) => void };
    w.__fireEvent?.("cron:state", { has_tasks: true, failed_count: 1, pending_count: 0 });
  });
}

test("脚本任务：行与记录显示脚本标记、退出码、耗时与失败人话；越界失败行看原因给出被拒位置；无会话动作", async ({ page }) => {
  await boot(page);
  await page.locator(".modeline-cron").click();
  const panel = page.locator("#lumir-cron-popover");
  await expect(panel).toBeVisible();

  const rows = panel.locator('[data-section="today"] .cron-row:not(.cron-row-next)');
  await expect(rows).toHaveCount(4);
  const scriptRows = rows.filter({ hasText: "整理草稿目录" });
  await expect(scriptRows).toHaveCount(3);
  await expect(scriptRows.locator(".cron-tag")).toHaveText(["脚本", "脚本", "脚本"]);
  await expect(scriptRows.nth(0).locator(".cron-row-meta")).toHaveText("退出码 0 · 耗时 3.2 秒");
  await expect(scriptRows.nth(1).locator(".cron-row-meta")).toHaveText("退出码 1 · 耗时 450 毫秒");
  // 完成的脚本行没有任何动作（没有会话可打开）；agent 行仍是「打开会话」。
  await expect(scriptRows.nth(0).locator(".cron-row-go")).toHaveCount(0);
  await expect(rows.filter({ hasText: "晨间摘要" }).locator(".cron-row-go")).toHaveText("打开 →");
  await expect(rows.filter({ hasText: "晨间摘要" }).locator(".cron-tag")).toHaveCount(0);

  // 越界写入：「看原因」展开后有被拦下位置，且没有「打开会话看过程」。
  await scriptRows.nth(1).locator(".cron-row-main").click();
  const detail = scriptRows.nth(1).locator(".cron-detail");
  await expect(detail).toContainText("脚本执行");
  await expect(detail).toContainText("脚本写了声明范围之外的位置，已被拦下");
  await expect(detail).toContainText("被拦下的位置");
  await expect(detail).toContainText("notes/private/a.md");
  await expect(detail.getByRole("button", { name: "再试一次" })).toHaveCount(1);
  await expect(detail.getByRole("button", { name: "打开会话看过程" })).toHaveCount(0);

  // 未发起类失败：人话 + 步骤「还没开始跑」。
  await scriptRows.nth(2).locator(".cron-row-main").click();
  await expect(scriptRows.nth(2).locator(".cron-detail")).toContainText("脚本内容在批准后变了，需要重新确认");

  // 全部任务：脚本任务行带标记，菜单没有「打开会话」；agent 任务菜单保留。
  await panel.locator('[data-section="tasks"] .cron-toggle').click();
  const taskRows = panel.locator('[data-section="tasks"] .cron-sub > .cron-row');
  await expect(taskRows.filter({ hasText: "整理草稿目录" }).locator(".cron-tag")).toHaveText("脚本");
  await taskRows.filter({ hasText: "整理草稿目录" }).locator(".cron-more").click();
  await expect(panel.locator(".cron-menu .cron-menu-item")).toHaveText(["暂停", "立即运行"]);
  await page.keyboard.press("Escape");
  await taskRows.filter({ hasText: "晨间摘要" }).locator(".cron-more").click();
  await expect(panel.locator(".cron-menu .cron-menu-item").last()).toHaveText("打开会话");

  const reviewShotsDir = process.env.LUMIR_REVIEW_SHOTS_DIR;
  for (const width of [1200, 700, 560]) {
    await page.setViewportSize({ width, height: 800 });
    const fits = await panel.evaluate((node) => node.scrollWidth <= node.clientWidth);
    expect(fits, "任务面板无横向溢出").toBe(true);
    if (reviewShotsDir) await page.screenshot({ path: `${reviewShotsDir}/script-panel-${width}.png` });
  }
});

test("cron:open_tasks：面板关着时打开并展开全部任务；不发任何运行 / 会话 / 切库命令；面板已开时不重复打开", async ({ page }) => {
  await boot(page);
  const panel = page.locator("#lumir-cron-popover");
  await expect(panel).toBeHidden();
  await page.evaluate(() => {
    const w = window as unknown as { __fireEvent?: (name: string, payload?: unknown) => void };
    w.__fireEvent?.("cron:open_tasks");
  });
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-section="tasks"] .cron-toggle')).toHaveAttribute("aria-expanded", "true");
  await expect(panel.locator('[data-section="tasks"] .cron-sub > .cron-row')).toHaveCount(2);
  const calls = await page.evaluate(() => (window as unknown as { __cronCalls: unknown[] }).__cronCalls);
  expect(calls, "只打开列表：不重跑、不恢复会话、不切库").toEqual([]);

  // 面板已开且「全部任务」已收起：再来一次事件只展开，不关闭。
  await panel.locator('[data-section="tasks"] .cron-toggle').click();
  await expect(panel.locator('[data-section="tasks"] .cron-toggle')).toHaveAttribute("aria-expanded", "false");
  await page.evaluate(() => {
    const w = window as unknown as { __fireEvent?: (name: string, payload?: unknown) => void };
    w.__fireEvent?.("cron:open_tasks");
  });
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-section="tasks"] .cron-toggle')).toHaveAttribute("aria-expanded", "true");
});
