// 脚本任务的任务面板（change add-cron-script-executor-dec22 §4.6 / §5.4）：「脚本」标记、退出码与耗时、
// 失败归类人话、越界写入的「看原因」、脚本行无会话动作，以及无参事件 `cron:open_tasks` 只打开任务列表。
// 合成数据。锁定已核对的失败详情和任务菜单布局；各主题另外比较实际 SVG 描边。
// 设 LUMIR_REVIEW_SHOTS_DIR 时把三宽截图写到该目录供过目（默认不写、不进门禁）。
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:cron/modeline cron 指示器与任务面板
// Guards: openspec:cron/脚本运行的记录、超时与失败收口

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

async function stubCron(page: Page, fixture: unknown = scriptFixture()): Promise<void> {
  await page.addInitScript((payload) => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: unknown) => unknown;
    const calls: Array<[string, unknown]> = [];
    w.__cronCalls = calls;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") return JSON.stringify({ messages: [], usage: { ctx_pct: 0, cache_pct_session: 0 }, pending_approval: null, warn_ctx_pct: 85 });
      if (cmd === "harness_list_sessions") return JSON.stringify([]);
      if (cmd === "harness_send") return null;

      if (cmd === "cron_list") return payload;
      if (cmd.startsWith("cron_") && cmd !== "cron_bridge_ready") {
        calls.push([cmd, args]);
        return null;
      }
      return invoke(cmd, args);
    };
  }, fixture);
}

async function boot(page: Page, fixture: unknown = scriptFixture()): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: "doc.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
    files: { "doc.md": DOC },
  });
  await stubCron(page, fixture);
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

const SCRIPT_TASK = {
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
};

/** 验收图一：只有脚本任务，今天一次成功 + 一次越界失败（记录与任务执行者一致）。 */
function detailFixture() {
  return {
    has_tasks: true,
    failed_count: 1,
    pending_count: 0,
    runs_max: 10,
    tasks: [
      {
        ...SCRIPT_TASK,
        runs: [
          runSeed({
            started_at: todayAt(8, 0),
            script: { exit_code: 0, duration_ms: 3200, write_dirs: ["drafts"], net: "offline" },
          }),
          runSeed({
            started_at: todayAt(10, 0),
            status: "failed",
            failure: { step: "run", reason: "write_out_of_scope" },
            script: { exit_code: 1, duration_ms: 450, write_dirs: ["drafts"], net: "offline", denied_path: "notes/private/a.md" },
          }),
        ],
      },
    ],
  };
}

/** 验收图二：今天没有运行（脚本记录在昨天），「全部任务」里一条脚本任务 + 一条 agent 任务。 */
function menuFixture() {
  return {
    has_tasks: true,
    failed_count: 0,
    pending_count: 0,
    runs_max: 10,
    tasks: [
      {
        ...SCRIPT_TASK,
        runs: [
          runSeed({
            started_at: todayAt(8, 0) - 24 * 60 * 60 * 1000,
            script: { exit_code: 0, duration_ms: 3200, write_dirs: ["drafts"], net: "offline" },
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
        runs: [runSeed({ started_at: todayAt(8, 31) - 24 * 60 * 60 * 1000, session_id: "s-synthetic-1" })],
      },
    ],
  };
}

/** 面板主体没滚动，且目标元素整个落在面板与视口之内（不是滚动中间态、不被裁）。 */
async function expectWhole(page: Page, targets: ReturnType<Page["locator"]>[]): Promise<void> {
  const panel = page.locator("#lumir-cron-popover");
  expect(await panel.locator(".cron-popover-body").evaluate((n) => n.scrollTop), "面板未滚动").toBe(0);
  const pb = (await panel.boundingBox())!;
  const vp = page.viewportSize()!;
  for (const target of targets) {
    const box = (await target.boundingBox())!;
    expect(box, "目标在场").not.toBeNull();
    expect(box.y).toBeGreaterThanOrEqual(pb.y);
    expect(box.y + box.height).toBeLessThanOrEqual(pb.y + pb.height + 0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(pb.x + pb.width + 0.5);
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
  }
}

// 比较实际绘制路径，不能只读外层 .cron-ic 的 color：内层工具图标曾把勾叉覆盖成灰色。
test("勾叉描边与工具调用一致，墨水屏保留黑色形状", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await boot(page, detailFixture());
  await page.locator(".lumir-hp-toggle").click();
  const composer = page.locator(".lumir-hp-composer .cm-content");
  await composer.fill("检查合成笔记");
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(1);
  await page.evaluate(() => {
    const w = window as unknown as { __fireEvent(name: string, data: unknown): void };
    for (const [call_id, summary] of [["ok", "成功"], ["failed", "error · not_found: 不存在"]]) {
      const event = { type: "tool_call", name: "vault_read", call_id };
      w.__fireEvent("harness:event", { ...event, status: "started", summary: "doc.md" });
      w.__fireEvent("harness:event", { ...event, status: "done", summary });
    }
    w.__fireEvent("harness:event", { type: "done" });
  });
  const panel = page.locator("#lumir-cron-popover");
  await page.locator(".modeline-cron").click();
  await expect(panel).toBeVisible();
  for (const theme of ["light", "dark", "eink"]) {
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    const strokes: string[] = [];
    for (const [status, tool] of [["ok", "done"], ["fail", "fail"]]) {
      const actual = panel.locator(`[data-section="today"] .cron-ic.is-${status} svg path`);
      const reference = page.locator(`.lumir-hp-tool-row.is-${tool} .lumir-hp-tool-ic svg path`);
      await expect(reference).toHaveCount(1);
      await expect(actual).toHaveCount(1);
      const expected = await reference.evaluate((node) => getComputedStyle(node).stroke);
      const stroke = await actual.evaluate((node) => getComputedStyle(node).stroke);
      expect.soft(stroke, `${theme} / ${status}`).toBe(expected);
      expect(await actual.getAttribute("d")).toBe(await reference.getAttribute("d"));
      strokes.push(stroke);
    }
    if (theme === "eink") expect.soft(strokes).toEqual(["rgb(0, 0, 0)", "rgb(0, 0, 0)"]);
    else expect.soft(strokes[0]).not.toBe(strokes[1]);
    const dir = process.env.LUMIR_CRON_COLOR_SHOTS;
    if (dir) await panel.screenshot({ path: `${dir}/${theme}.png` });
  }
});

for (const width of [1200, 700, 560]) {
  test(`验收图一（${width}）：未滚动时完整显示脚本标记、退出码与耗时、越界失败展开的被拒路径与「再试一次」`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await boot(page, detailFixture());
    await page.locator(".modeline-cron").click();
    const panel = page.locator("#lumir-cron-popover");
    await expect(panel).toBeVisible();
    const rows = panel.locator('[data-section="today"] .cron-row:not(.cron-row-next)');
    await expect(rows).toHaveCount(2);
    await rows.nth(1).locator(".cron-row-main").click();
    const detail = rows.nth(1).locator(".cron-detail");
    await expect(rows.locator(".cron-tag")).toHaveText(["脚本", "脚本"]);
    await expect(rows.nth(0).locator(".cron-row-meta")).toHaveText("退出码 0 · 耗时 3.2 秒");
    await expect(rows.nth(1).locator(".cron-row-meta")).toHaveText("退出码 1 · 耗时 450 毫秒");
    await expect(detail).toContainText("notes/private/a.md");
    const retry = detail.getByRole("button", { name: "再试一次" });
    await expect(retry).toBeVisible();
    await expectWhole(page, [rows.nth(0), rows.nth(1), detail, retry]);
    if (width === 560) await expectScreenshot(panel, "script-panel-detail-560.png");
    const shots = process.env.LUMIR_REVIEW_SHOTS_DIR;
    if (shots) await page.screenshot({ path: `${shots}/script-panel-detail-${width}.png` });
  });

  test(`验收图二（${width}）：全部任务里脚本行的菜单只有暂停与立即运行`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await boot(page, menuFixture());
    await page.locator(".modeline-cron").click();
    const panel = page.locator("#lumir-cron-popover");
    await expect(panel).toBeVisible();
    await panel.locator('[data-section="tasks"] .cron-toggle').click();
    const scriptRow = panel.locator('[data-section="tasks"] .cron-sub > .cron-row').filter({ hasText: "整理草稿目录" });
    await expect(scriptRow.locator(".cron-tag")).toHaveText("脚本");
    await scriptRow.locator(".cron-more").click();
    const items = panel.locator(".cron-menu .cron-menu-item");
    await expect(items).toHaveText(["暂停", "立即运行"]);
    await expectWhole(page, [scriptRow, panel.locator(".cron-menu")]);
    if (width === 700) await expectScreenshot(panel, "script-panel-menu-700.png");
    const shots = process.env.LUMIR_REVIEW_SHOTS_DIR;
    if (shots) await page.screenshot({ path: `${shots}/script-panel-menu-${width}.png` });
  });
}
