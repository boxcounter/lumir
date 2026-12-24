// 定时任务面板 v2（change add-cron-task-visibility-dec20）：指示钮三态、面板各区块、焦点与
// Escape 纪律、无任务时关闭浮层。数据全部合成（任务名 / 会话 id / vault 路径均为虚构）。
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:cron/modeline cron 指示器与任务面板
// Guards: openspec:cron/运行成本与错过留痕

const DOC = "# Alpha\n\n正文一段。";

const DAY = 24 * 60 * 60 * 1000;

function todayAt(hour: number, minute: number, base = Date.now()): number {
  const date = new Date(base);
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

function dateKeyOf(millis: number): string {
  const date = new Date(millis);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

interface RunSeed {
  started_at: number;
  source: string;
  status: string;
  session_id: string | null;
  retry: boolean;
  failure: { step: string; reason: string } | null;
  /** 该次运行的 token 用量（无模型调用时缺省）。 */
  usage?: { input_tokens: number; output_tokens: number } | null;
  /** 只补最近一次时被跳过的时刻数。 */
  missed?: number | null;
  /** 跨 vault 运行的目标 vault 显示名（change add-cron-cross-vault-run-dec21 D6）。 */
  vault?: string | null;
}

function run(seed: Partial<RunSeed> = {}): RunSeed {
  return {
    started_at: todayAt(9, 0),
    source: "scheduled",
    status: "completed",
    session_id: "s-synthetic-1",
    retry: false,
    failure: null,
    ...seed,
  };
}

const ALL_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

// 「近 7 天」会画出昨天的星期。夹具和页面统一用固定的周二，避免仅因运行日期变化就刷新截图。
const LIST_NOW = new Date(2026, 11, 22, 18, 0).getTime();

function listFixture() {
  const today = dateKeyOf(LIST_NOW);
  const at = (hour: number, minute: number) => todayAt(hour, minute, LIST_NOW);
  return {
    has_tasks: true,
    failed_count: 1,
    pending_count: 1,
    runs_max: 10,
    tasks: [
      {
        id: "digest",
        name: "晨间摘要",
        vault: "/tmp/lumir-visual-synthetic",
        at: "08:30",
        days: ALL_DAYS,
        delivery: "run-then-notify",
        paused: false,
        next_fire: null,
        last_run: null,
        runs: [
          run({ started_at: at(8, 31) }),
          run({ started_at: at(8, 31) - DAY, session_id: "s-synthetic-2" }),
        ],
      },
      {
        id: "inbox",
        name: "收件箱整理",
        vault: "/tmp/lumir-visual-synthetic",
        at: "12:00",
        days: ALL_DAYS,
        delivery: "silent-run",
        paused: false,
        next_fire: null,
        last_run: null,
        runs: [
          run({
            started_at: at(12, 0),
            status: "failed",
            session_id: "s-synthetic-3",
            failure: { step: "run", reason: "model" },
          }),
        ],
      },
      {
        id: "review",
        name: "每日复盘",
        vault: "/tmp/lumir-visual-synthetic",
        at: "16:30",
        days: ["mon", "tue", "wed", "thu", "fri"],
        delivery: "notify-then-run",
        paused: false,
        next_fire: null,
        last_run: null,
        runs: [
          run({ started_at: at(16, 30), status: "notified", session_id: null }),
        ],
      },
      {
        id: "weekly",
        name: "周报草稿",
        vault: "/tmp/lumir-visual-synthetic",
        at: "23:30",
        days: ALL_DAYS,
        delivery: "run-then-notify",
        paused: false,
        next_fire: { date: today, minutes: 23 * 60 + 30 },
        last_run: null,
        runs: [],
      },
    ],
  };
}

/** 小时级 + 运行成本读数（change add-cron-hourly-schedule-dec21）：一条每小时的 `run-then-notify`
 * 任务，两次运行分别带「补跑，错过 6 次」与单次用量，今日 token 用量 600。全部合成。 */
function hourlyFixture() {
  const today = dateKeyOf(Date.now());
  return {
    has_tasks: true,
    failed_count: 0,
    pending_count: 0,
    runs_max: 10,
    tasks: [
      {
        id: "hourly",
        name: "每小时拉数据",
        vault: "/tmp/lumir-visual-synthetic",
        at: "09:00",
        days: ALL_DAYS,
        every_hours: 1,
        delivery: "run-then-notify",
        paused: false,
        next_fire: { date: today, minutes: 16 * 60 },
        last_run: null,
        today_tokens: 600,
        runs: [
          run({
            started_at: todayAt(14, 0),
            usage: { input_tokens: 200, output_tokens: 250 },
          }),
          run({
            started_at: todayAt(15, 0),
            missed: 6,
            usage: { input_tokens: 100, output_tokens: 50 },
          }),
        ],
      },
    ],
  };
}

/** 装 cron 后端桩：`cron_list` 回给定读数，四个动作命令只记录调用。 */
async function stubCronWith(page: Page, list: unknown): Promise<void> {
  await page.addInitScript((payload) => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
    const calls: Array<[string, unknown]> = [];
    w.__cronCalls = calls;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "cron_list") return payload;
      if (cmd === "cron_pause") {
        calls.push([cmd, args]);
        return { id: args.id, paused: args.paused, effect: "active", skip_today: false };
      }
      if (cmd === "cron_run_now" || cmd === "cron_run_notified") {
        calls.push([cmd, args]);
        return null;
      }
      return invoke(cmd, args);
    };
  }, list);
}

async function stubCron(page: Page): Promise<void> {
  await page.clock.setFixedTime(LIST_NOW);
  await stubCronWith(page, listFixture());
}

async function fireState(page: Page, state: { has_tasks: boolean; failed_count: number; pending_count: number }): Promise<void> {
  await page.evaluate((payload) => {
    const w = window as unknown as { __fireEvent?: (name: string, payload: unknown) => void };
    w.__fireEvent?.("cron:state", payload);
  }, state);
}

async function noOverflow(page: Page): Promise<void> {
  const fits = await page.evaluate(() => {
    const m = document.querySelector<HTMLElement>(".modeline");
    return m ? m.scrollWidth <= m.clientWidth : false;
  });
  expect(fits, "modeline 无横向溢出").toBe(true);
}

async function noPanelOverflow(page: Page): Promise<void> {
  const fits = await page.evaluate(() => {
    const panel = document.querySelector<HTMLElement>("#lumir-cron-popover");
    return panel ? panel.scrollWidth <= panel.clientWidth : false;
  });
  expect(fits, "任务面板无横向溢出").toBe(true);
}

const STATES = [
  { state: "ok", failed: 0, pending: 0, label: "一切正常" },
  { state: "pending", failed: 0, pending: 1, label: "有提醒等你处理" },
  { state: "failed", failed: 2, pending: 0, label: "2 次运行失败" },
] as const;

test("cron 指示钮三态：只显示图标，有失败加数字，有提醒加空心环；无任务整颗隐藏", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCron(page);
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();

  // 默认（无任务）隐藏：不占位。
  await expect(page.locator(".modeline-cron")).toBeHidden();

  for (const width of [1200, 700, 560]) {
    await page.setViewportSize({ width, height: 600 });
    for (const item of STATES) {
      await fireState(page, { has_tasks: true, failed_count: item.failed, pending_count: item.pending });
      const button = page.locator(".modeline-cron");
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute("data-state", item.state);
      await expect(button).toHaveAttribute("aria-label", `定时任务：${item.label}`);
      const badge = page.locator(".modeline-cron-badge");
      if (item.state === "ok") {
        await expect(badge).toBeHidden();
      } else {
        // 失败 = 红色数字；提醒 = 空心环（徽标在场但不带数字）。
        await expect(badge).toBeVisible();
        await expect(badge).toHaveText(item.state === "failed" ? String(item.failed) : "");
      }
      await noOverflow(page);
      await expectScreenshot(page.locator(".modeline"), `cron-modeline-${width}-${item.state}.png`);
    }
  }
});

test("面板各区块：等你处理 / 今天时间线 / 接下来 / 近 7 天 / 全部任务与行内菜单", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCron(page);
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await fireState(page, { has_tasks: true, failed_count: 1, pending_count: 1 });
  await page.locator(".modeline-cron").click();
  const panel = page.locator("#lumir-cron-popover");
  await expect(panel).toBeVisible();

  // 标题 + 一句汇总：待处理优先。
  await expect(panel.locator(".cron-popover-title")).toHaveText("定时任务");
  await expect(panel.locator(".cron-popover-summary")).toHaveText("1 件事等你处理");
  // 「等你处理」色块只放需要动手的事项，主动作是「现在运行」。
  const attn = panel.locator(".cron-attn .cron-row");
  await expect(attn).toHaveCount(1);
  await expect(attn.locator(".cron-row-l1")).toHaveText("每日复盘");
  await expect(attn.locator(".cron-row-go")).toContainText("现在运行");
  // 「今天」时间线：每行 时间 / 状态图标 / 任务名 / 一句结果 / 一个主动作。
  const today = panel.locator('[data-section="today"]');
  const todayRows = today.locator(".cron-row:not(.cron-row-next)");
  await expect(todayRows.locator(".cron-row-l1")).toHaveText(["晨间摘要", "收件箱整理", "每日复盘"]);
  await expect(todayRows.locator(".cron-row-l2")).toHaveText(["已完成", "运行失败", "已提醒，未处理"]);
  // 失败行「看原因」展开详情：时间 / 卡在 / 原因 + 两个动作。
  await todayRows.locator(".cron-row-main").nth(1).click();
  await expect(todayRows.locator(".cron-row-go").nth(1)).toContainText("收起");
  const detail = panel.locator(".cron-detail");
  await expect(detail).toContainText("卡在");
  await expect(detail).toContainText("没连上模型服务，或模型报错了");
  await expect(detail.locator(".cron-detail-btn").first()).toHaveText("再试一次");
  await expectScreenshot(panel, "cron-panel-failed-detail.png");
  // 「接下来」行。
  await expect(panel.locator(".cron-row-next .cron-row-l1")).toHaveText("接下来：周报草稿");

  // 「近 7 天」按天汇总，可展开看当天每次运行。
  const weekToggle = panel.locator('[data-section="week"] .cron-toggle');
  await weekToggle.click();
  await expect(panel.locator('[data-section="week"] .cron-sub .cron-row-text').first()).toHaveText("1 次运行全部完成");
  // 「全部任务」：每任务一行 + 行尾「…」菜单。
  const tasksToggle = panel.locator('[data-section="tasks"] .cron-toggle');
  await tasksToggle.click();
  const taskRows = panel.locator('[data-section="tasks"] .cron-sub > .cron-row');
  await expect(taskRows).toHaveCount(4);
  await expect(taskRows.first().locator(".cron-row-l2")).toHaveText("每天 08:30 · 跑完通知你");
  await taskRows.first().locator(".cron-more").click();
  const menu = panel.locator(".cron-menu");
  await expect(menu.locator(".cron-menu-item")).toHaveText(["暂停", "立即运行", "打开会话"]);
  await expectScreenshot(panel, "cron-panel-tasks-menu.png");
});

test("焦点纪律：打开即焦点进入面板，Escape 逐层关闭，最后回到指示钮", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCron(page);
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  await page.locator(".modeline-cron").click();
  const panel = page.locator("#lumir-cron-popover");
  await expect(panel).toBeVisible();
  const focusedInside = await page.evaluate(() => {
    const pop = document.querySelector("#lumir-cron-popover");
    return pop !== null && pop.contains(document.activeElement);
  });
  expect(focusedInside, "打开即焦点在面板内").toBe(true);

  // 展开失败详情后按 Escape：先收详情，面板仍在。
  await panel.locator('[data-section="today"] .cron-row:not(.cron-row-next) .cron-row-main').nth(1).click();
  await expect(panel.locator(".cron-detail")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel.locator(".cron-detail")).toHaveCount(0);
  await expect(panel).toBeVisible();
  // 再按一次：关面板，焦点回到指示钮。
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.locator(".modeline-cron")).toBeFocused();
});

test("任务被全部移除：指示钮隐藏，面板随之关闭", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCron(page);
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  await page.locator(".modeline-cron").click();
  await expect(page.locator("#lumir-cron-popover")).toBeVisible();
  await fireState(page, { has_tasks: false, failed_count: 0, pending_count: 0 });
  await expect(page.locator("#lumir-cron-popover")).toBeHidden();
  await expect(page.locator(".modeline-cron")).toBeHidden();
});

test("小时级与运行成本：调度摘要、今日 token 用量、补跑标记；三种宽度下 modeline 与面板无溢出", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCronWith(page, hourlyFixture());
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  await page.locator(".modeline-cron").click();
  const panel = page.locator("#lumir-cron-popover");
  await expect(panel).toBeVisible();

  // 「今天」时间线：补跑标记与单次用量在场时单独成段（14:00 只有用量，15:00 两者都有）。
  const today = panel.locator('[data-section="today"] .cron-row:not(.cron-row-next)');
  await expect(today).toHaveCount(2);
  await expect(today.locator(".cron-row-l2").nth(0)).toHaveText("已完成");
  await expect(today.locator(".cron-row-meta").nth(0)).toHaveText("本次用量 450 tokens");
  await expect(today.locator(".cron-row-l2").nth(1)).toHaveText("已完成");
  await expect(today.locator(".cron-row-meta").nth(1)).toHaveText("补跑，错过 6 次 · 本次用量 150 tokens");

  // 「全部任务」：小时级调度摘要 + 今日 token 用量。
  await panel.locator('[data-section="tasks"] .cron-toggle').click();
  const taskRow = panel.locator('[data-section="tasks"] .cron-sub > .cron-row').first();
  await expect(taskRow.locator(".cron-row-l1")).toHaveText("每小时拉数据");
  await expect(taskRow.locator(".cron-row-l2")).toHaveText("每 1 小时（自 09:00 起） · 跑完通知你");
  await expect(taskRow.locator(".cron-row-meta")).toHaveText("今日 600 tokens");

  // 成本读数的每一段内部不换行（数字与单位不拆开）；段与段之间才允许换行。
  const parts = panel.locator(".cron-row-meta-part");
  await expect(parts).toHaveCount(4);
  const whiteSpaces = await parts.evaluateAll((nodes) =>
    nodes.map((node) => getComputedStyle(node).whiteSpace),
  );
  expect(whiteSpaces, "每一段内部不换行").toEqual(["nowrap", "nowrap", "nowrap", "nowrap"]);

  // 1200 / 700 / 560 三种宽度：modeline 与面板都没有横向溢出；各拍一张像素基线。
  // 视口高度取 800：与 Alex 2026-12-23 过目的六张审阅截图同一视口（面板开着、「全部任务」已展开、
  // 15:00 那行是「补跑，错过 6 次 ·」+「本次用量 150 tokens」两段）。基线只新增这 6 张。
  for (const width of [1200, 700, 560]) {
    await page.setViewportSize({ width, height: 800 });
    await noOverflow(page);
    await noPanelOverflow(page);
    await expectScreenshot(page.locator(".modeline"), `cron-modeline-${width}-hourly.png`);
    await expectScreenshot(panel, `cron-panel-hourly-${width}.png`);
  }
});

test("行内动作：暂停写配置、立即运行与现在运行各自发对应命令", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCron(page);
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await fireState(page, { has_tasks: true, failed_count: 1, pending_count: 1 });
  await page.locator(".modeline-cron").click();
  const panel = page.locator("#lumir-cron-popover");
  await expect(panel).toBeVisible();

  // 「现在运行」= 待处理提醒的主动作，语义等同点击那条通知。
  await panel.locator(".cron-attn .cron-row-main").click();
  await expect(panel).toBeHidden();
  let calls = await page.evaluate(() => (window as unknown as { __cronCalls: Array<[string, unknown]> }).__cronCalls);
  expect(calls).toContainEqual(["cron_run_notified", { id: "review" }]);

  // 失败详情里的「再试一次」带 retry 标记。
  await page.locator(".modeline-cron").click();
  await panel.locator(".cron-section").nth(1).locator(".cron-row-main").nth(1).click();
  await panel.locator(".cron-detail-btn").first().click();
  calls = await page.evaluate(() => (window as unknown as { __cronCalls: Array<[string, unknown]> }).__cronCalls);
  expect(calls).toContainEqual(["cron_run_now", { id: "inbox", retry: true }]);

  // 全部任务行尾菜单：暂停。
  await panel.locator('[data-section="tasks"] .cron-toggle').click();
  await panel.locator('[data-section="tasks"] .cron-sub > .cron-row').first().locator(".cron-more").click();
  await panel.locator(".cron-menu-item").first().click();
  calls = await page.evaluate(() => (window as unknown as { __cronCalls: Array<[string, unknown]> }).__cronCalls);
  expect(calls).toContainEqual(["cron_pause", { id: "digest", paused: true }]);
});

/** 跨 vault 可见面（change add-cron-cross-vault-run-dec21 D6）：一条任务的目标 vault 不是当前
 * 打开的 vault（显示名「另一个库」）、一条是当前 vault、一条从未登记。全部合成。 */
function crossVaultFixture() {
  const today = dateKeyOf(Date.now());
  return {
    has_tasks: true,
    failed_count: 0,
    pending_count: 0,
    runs_max: 10,
    tasks: [
      {
        id: "cross",
        name: "跨库整理",
        vault: "/tmp/lumir-visual-synthetic-other",
        at: "08:30",
        days: ALL_DAYS,
        every_hours: null,
        delivery: "silent-run",
        paused: false,
        next_fire: null,
        last_run: null,
        vault_name: "另一个库",
        vault_unregistered: false,
        vault_ask_tier: false,
        runs: [{ ...run({ started_at: todayAt(8, 31) }), vault: "另一个库" }],
      },
      {
        id: "local",
        name: "当前库任务",
        vault: "/tmp/lumir-visual-synthetic",
        at: "09:00",
        days: ALL_DAYS,
        every_hours: null,
        delivery: "run-then-notify",
        paused: false,
        next_fire: null,
        last_run: null,
        vault_name: null,
        vault_unregistered: false,
        vault_ask_tier: false,
        runs: [],
      },
      {
        id: "fresh",
        name: "没打开过的库",
        vault: "/tmp/lumir-visual-synthetic-never",
        at: "10:00",
        days: ALL_DAYS,
        every_hours: null,
        delivery: "silent-run",
        paused: false,
        next_fire: null,
        last_run: null,
        vault_name: null,
        vault_unregistered: true,
        vault_ask_tier: false,
        runs: [],
      },
      {
        id: "askvault",
        name: "审问库任务",
        vault: "/tmp/lumir-visual-synthetic-ask",
        at: "11:00",
        days: ALL_DAYS,
        every_hours: null,
        delivery: "silent-run",
        paused: false,
        next_fire: null,
        last_run: null,
        vault_name: "审问库",
        vault_unregistered: false,
        vault_ask_tier: true,
        runs: [],
      },
    ],
  };
}

test("跨 vault 面板点名：任务行 / 时间线行显示 vault 显示名，当前 vault 与未登记各按口径", async ({ page }) => {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCronWith(page, crossVaultFixture());
  await page.goto("/");
  await page.locator('.ft-row[title="doc.md"]').click();
  await fireState(page, { has_tasks: true, failed_count: 0, pending_count: 0 });
  await page.locator(".modeline-cron").click();
  const panel = page.locator("#lumir-cron-popover");
  await expect(panel).toBeVisible();

  // 今天时间线：跨库整理那行点名 vault（显示名是次要文字，落在 .cron-row-vault）。
  const today = panel.locator('[data-section="today"] .cron-row:not(.cron-row-next)');
  await expect(today.locator(".cron-row-vault").first()).toHaveText("另一个库");

  // 全部任务：跨库整理行带显示名；当前库任务行没有；没打开过的库行给一句人话。
  await panel.locator('[data-section="tasks"] .cron-toggle').click();
  const taskRows = panel.locator('[data-section="tasks"] .cron-sub > .cron-row');
  const crossRow = taskRows.filter({ hasText: "跨库整理" });
  await expect(crossRow.locator(".cron-row-vault")).toHaveText("另一个库");
  const localRow = taskRows.filter({ hasText: "当前库任务" });
  await expect(localRow.locator(".cron-row-vault")).toHaveCount(0);
  const freshRow = taskRows.filter({ hasText: "没打开过的库" });
  await expect(freshRow.locator(".cron-row-meta")).toContainText(
    "这个 vault 还没在 Lumir 里打开过，打开一次后任务才会运行",
  );
  const askRow = taskRows.filter({ hasText: "审问库任务" });
  await expect(askRow.locator(".cron-row-vault")).toHaveText("审问库");
  await expect(askRow.locator(".cron-row-meta")).toContainText(
    "后台运行时，需要你确认的操作不会执行",
  );

  // 三宽都无横向溢出（显示名不把行撑破）。
  // 现状图（原型未覆盖的视觉变化，基线 --update 前须 Alex 过目）：设 LUMIR_REVIEW_SHOTS_DIR
  // 时把三宽整页截图写到该目录（默认不写、不进门禁）。
  const reviewShotsDir = process.env.LUMIR_REVIEW_SHOTS_DIR;
  for (const width of [1200, 700, 560]) {
    await page.setViewportSize({ width, height: 800 });
    await noOverflow(page);
    await noPanelOverflow(page);
    // 整页像素基线（Alex 2026-12-23 确认的跨 vault 面板排版）：三宽各一张，与过目的现状图同状态
    // （面板开着、「全部任务」已展开，含另一库显示名 / 未登记人话 / 需要确认不执行提示）。
    await expectScreenshot(page, `cron-panel-cross-vault-${width}.png`);
    if (reviewShotsDir) {
      await page.screenshot({ path: `${reviewShotsDir}/cross-vault-${width}.png` });
    }
  }
});
