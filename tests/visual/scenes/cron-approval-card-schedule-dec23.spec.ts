// 小时级任务批准卡的调度与注册提示（change add-hourly-approval-card-schedule-dec23）：
// 小时级「时间」行显示调度摘要（英文单数 Every hour / 复数 Every N hours / 中文每 N 小时）、
// 注册提示 D1476（不以「今天」为粒度）；每日任务时间行只显示时刻、注册提示仍 D534/D535；
// 行内摘要与卡内频率同源；小时级窄卡按容器宽度自适应（标题可折、键值上下排、按钮整颗换行、
// 时间不拆）。
// 结构断言（在场性 / 文本 / 溢出几何）+ 4 张像素基线——Alex 2026-12-23「确认。」批准的小时级
// 三宽中文排版（1200/700 整卡、560 分调度区与按钮区各一张；基线在 tests/visual/baselines/
// cron-approval-card-schedule-dec23-snapshots/）。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { expectScreenshot } from "./expect-screenshot";
// Guards: openspec:cron/小时级任务批准卡的调度与注册提示

const DOC = "# 批准卡调度笔记\n\n第一段，给上下文 chip 一个视口口径。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

const ALL_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"];

/** 小时级批准载荷（与后端 create_preview 同形：every_hours 在场）。 */
function hourlyPayload(everyHours = 1, options: { days?: string[]; skipToday?: boolean } = {}): Record<string, unknown> {
  return {
    id: "ap-cron-hourly",
    tool: "cron_task_create",
    reason: { kind: "cron_change" },
    cron_task: {
      op: "create",
      id: "每小时拉数据",
      at: "09:00",
      days: options.days ?? ALL_DAYS,
      every_hours: everyHours,
      delivery: "run-then-notify",
      session: "new",
      vault: "/tmp/lumir-visual-synthetic",
      prompt: "拉取外部数据写入 vault",
      skip_today: options.skipToday ?? true,
    },
  };
}

/** 每日批准载荷（无 every_hours）。 */
function dailyPayload(): Record<string, unknown> {
  return {
    id: "ap-cron-daily",
    tool: "cron_task_create",
    reason: { kind: "cron_change" },
    cron_task: {
      op: "create",
      id: "每日复盘",
      at: "21:00",
      days: ALL_DAYS,
      delivery: "notify-then-run",
      session: "new",
      vault: "/tmp/lumir-visual-synthetic",
      prompt: "写每日复盘",
      skip_today: true,
    },
  };
}

/** 长无空格 prompt（验证 prompt 软换行：末尾 token 不因横滚被裁掉）。 */
function longPromptPayload(language: "zh" | "en"): Record<string, unknown> {
  const long = language === "zh"
    ? "拉取外部数据写入 vault，这个地址是一整段没有空格的超长文本，用来验证窄列下它仍然按词折行而不是横向滚动。"
    : "fetch external data into the vault with a very long unbreakable path https://example.com/very/long/path/that/should/wrap/without/overflowing/horizontally";
  return {
    id: "ap-cron-hourly-long",
    tool: "cron_task_create",
    reason: { kind: "cron_change" },
    cron_task: {
      op: "create",
      id: "每小时拉数据",
      at: "09:00",
      days: ALL_DAYS,
      every_hours: 1,
      delivery: "run-then-notify",
      session: "new",
      vault: "/tmp/lumir-visual-synthetic",
      prompt: long,
      skip_today: true,
    },
  };
}

/** 删除批准载荷（op=remove，只有 id 与 at）。 */
function removePayload(): Record<string, unknown> {
  return {
    id: "ap-cron-remove",
    tool: "cron_task_remove",
    reason: { kind: "cron_change" },
    cron_task: { op: "remove", id: "每小时拉数据", at: "09:00" },
  };
}

/** 批准闸桩：harness_state 带一张 cron 批准卡（in_flight: true 是待批呈现的前提）。 */
async function stubHarnessApproval(page: Page, payload: Record<string, unknown>): Promise<void> {
  await page.addInitScript((fallback: Record<string, unknown>) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const invoke = internals.invoke as (cmd: string, args: unknown) => unknown;
    w.__approvals = [] as unknown[];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") {
        const override = w.__pendingApprovalOverride as Record<string, unknown> | undefined;
        return JSON.stringify({
          messages: [],
          usage: { ctx_pct: 0, cache_pct_session: 0 },
          pending_approvals: [override ?? fallback],
          warn_ctx_pct: 85,
          in_flight: true,
        });
      }
      if (cmd === "harness_approve") {
        w.__approvals.push({ request_id: args.request_id, approved: args.approved, reason: args.reason });
        return null;
      }
      if (cmd === "harness_send" || cmd === "harness_abort" || cmd === "harness_new_session") return null;
      if (cmd === "plugin:event|listen" && args.event === "harness:event") {
        (w.__harnessEventHandlerIds as number[] | undefined)?.push(args.handler ?? 0);
      }
      return invoke(cmd, args);
    };
  }, payload);
}

/** 打开带 cron 批准卡的面板（stubTauri 的 language 决定 zh / en 面）。 */
async function openCard(page: Page, language: "zh" | "en", payload: Record<string, unknown>): Promise<Locator> {
  await stubTauri(page, VAULT, { language });
  await stubHarnessApproval(page, payload);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-hp-pend")).toHaveCount(1);
  const card = page.locator(".lumir-hp-approval");
  await expect(card).toBeVisible();
  return card;
}

/** cron kv 的第 i 个 dd（0 起）。 */
function ddCell(card: Locator, index: number): Locator {
  return card.locator(".lumir-hp-cron-kv dd").nth(index);
}

/** 整卡（含标题、按钮、时间）无横向溢出。scrollWidth 会向上取整，故留 1px 亚像素容差。 */
async function noCardOverflow(card: Locator): Promise<void> {
  const fits = await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  expect(fits, "批准卡整卡无横向溢出").toBe(true);
}

/** 单个元素无横向溢出（pre / dd / 按钮各判一次，防止整卡 scrollWidth 被其它元素掩盖）。 */
async function noElementOverflow(locator: Locator, label: string): Promise<void> {
  const fits = await locator.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  expect(fits, `${label} 无横向溢出`).toBe(true);
}

const NOTE_HOURLY_ZH = "创建前错过的不会补跑，从下一个计划时间开始";
const NOTE_HOURLY_EN = "Runs start at the next scheduled time. Earlier runs are skipped.";

test("小时级批准卡：时间行每 N 小时、注册提示、行内摘要同源（zh，n=1）", async ({ page }) => {
  const card = await openCard(page, "zh", hourlyPayload());
  await expect(ddCell(card, 0)).toHaveText("每 1 小时（自 09:00 起）");
  await expect(card.locator(".lumir-hp-cron-note")).toHaveText(NOTE_HOURLY_ZH);
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("每小时拉数据 每 1 小时（自 09:00 起）");
});

test("小时级批准卡：英文单数 Every hour（en，n=1）", async ({ page }) => {
  const card = await openCard(page, "en", hourlyPayload());
  await expect(ddCell(card, 0)).toHaveText("Every hour (from 09:00)");
  await expect(card.locator(".lumir-hp-cron-note")).toHaveText(NOTE_HOURLY_EN);
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("每小时拉数据 Every hour (from 09:00)");
});

test("间隔 4 小时：英文复数 Every 4 hours（en，n=4）", async ({ page }) => {
  const card = await openCard(page, "en", hourlyPayload(4));
  await expect(ddCell(card, 0)).toHaveText("Every 4 hours (from 09:00)");
  await expect(card.locator(".lumir-hp-cron-note")).toHaveText(NOTE_HOURLY_EN);
});

test("指定星期 + skip_today=false：星期行照旧、注册提示仍小时级口径（zh）", async ({ page }) => {
  const card = await openCard(page, "zh", hourlyPayload(1, { days: WEEKDAYS, skipToday: false }));
  await expect(ddCell(card, 0)).toHaveText("每 1 小时（自 09:00 起）");
  await expect(ddCell(card, 1)).toHaveText("周一 / 周二 / 周三 / 周四 / 周五");
  await expect(card.locator(".lumir-hp-cron-note")).toHaveText(NOTE_HOURLY_ZH);
});

test("删除批准卡不变：任务行 + 时间行 + 删除提示（zh）", async ({ page }) => {
  const card = await openCard(page, "zh", removePayload());
  await expect(ddCell(card, 0)).toHaveText("每小时拉数据");
  await expect(ddCell(card, 1)).toHaveText("09:00");
  await expect(card.locator(".lumir-hp-cron-note")).toHaveText("删除后不再触发");
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("每小时拉数据 09:00");
});

test("每日批准卡文案不变：时间行只显示时刻、注册提示仍按 skip_today（zh）", async ({ page }) => {
  const card = await openCard(page, "zh", dailyPayload());
  await expect(ddCell(card, 0)).toHaveText("21:00");
  await expect(card.locator(".lumir-hp-cron-note")).toHaveText("今天已过点，注册后今天不再触发");
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("每日复盘 21:00");
});

test("语言切换：zh→en→zh 卡内文案与行内摘要随语言重取", async ({ page }) => {
  const card = await openCard(page, "zh", hourlyPayload());
  await expect(ddCell(card, 0)).toHaveText("每 1 小时（自 09:00 起）");
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("每小时拉数据 每 1 小时（自 09:00 起）");
  await page.keyboard.press("Meta+Shift+L");
  await expect(ddCell(card, 0)).toHaveText("Every hour (from 09:00)");
  await expect(card.locator(".lumir-hp-cron-note")).toHaveText(NOTE_HOURLY_EN);
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("每小时拉数据 Every hour (from 09:00)");
  await page.keyboard.press("Meta+Shift+L");
  await expect(ddCell(card, 0)).toHaveText("每 1 小时（自 09:00 起）");
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("每小时拉数据 每 1 小时（自 09:00 起）");
});

test("1200 / 700 / 560 三种视口宽：整卡无横向溢出 + 像素基线", async ({ page }) => {
  await stubTauri(page, VAULT, { language: "zh" });
  await stubHarnessApproval(page, hourlyPayload());
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-hp-pend")).toHaveCount(1);
  const card = page.locator(".lumir-hp-approval");
  await expect(card).toBeVisible();
  const pre = card.locator(".lumir-hp-cron-prompt");
  const actions = card.locator(".lumir-hp-approval-actions");
  const cronBlock = card.locator(".lumir-hp-approval-cron");
  // 结构断言：三宽整卡与 pre / dd / 按钮各自无横向溢出。
  for (const width of [1200, 700, 560]) {
    await page.setViewportSize({ width, height: 800 });
    await noCardOverflow(card);
    await noElementOverflow(ddCell(card, 0), "时间行");
    await noElementOverflow(pre, "prompt");
    await noElementOverflow(actions, "按钮");
    await expect(ddCell(card, 0)).toHaveText("每 1 小时（自 09:00 起）");
  }
  // 像素基线（Alex 2026-12-23 21:12「确认。」批准的小时级三宽中文排版）：1200/700 整卡，
  // 560 分调度区与按钮区各一张（防卡片过高被整页裁掉）。
  await page.setViewportSize({ width: 1200, height: 800 });
  await expectScreenshot(card, "hourly-zh-1200.png");
  await page.setViewportSize({ width: 700, height: 800 });
  await expectScreenshot(card, "hourly-zh-700.png");
  await page.setViewportSize({ width: 560, height: 800 });
  await expectScreenshot(cronBlock, "hourly-zh-560-schedule.png");
  await expectScreenshot(actions, "hourly-zh-560-actions.png");
});

test("长无空格 prompt：软换行、末尾可见、无横滚（zh / en）", async ({ page }) => {
  for (const language of ["zh", "en"] as const) {
    const card = await openCard(page, language, longPromptPayload(language));
    await page.setViewportSize({ width: 560, height: 800 });
    const pre = card.locator(".lumir-hp-cron-prompt");
    await noElementOverflow(pre, `${language} 长 prompt`);
    // 末尾 token 真实可见或可纵向滚动：pre 的完整文本在场（不因横滚裁掉末尾）。
    const text = await pre.textContent();
    if (language === "zh") {
      expect(text, "中文长 prompt 末尾完整").toContain("而不是横向滚动");
    } else {
      expect(text, "英文长 prompt 末尾完整").toContain("horizontally");
    }
  }
});