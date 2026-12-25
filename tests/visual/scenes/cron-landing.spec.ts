// 落地位置回报（change add-cron-run-landing-dec22）：任务列表行主动作分叉——带落地目标的运行记录
// 主动作「打开并定位」，无落地目标维持「打开」；「打开会话」收进「…」菜单由 cron-modeline 场景
// 守菜单结构。数据全部合成。
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
// Guards: openspec:cron/落地入口与点击语义分叉

const DOC = "# 目标\n\n正文一段。";

const ALL_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

function todayAt(hour: number, minute: number): number {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

async function stubCronLanding(page: Page): Promise<void> {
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
            landing: { path: "日志/2026-12-22.md", heading: "今天的标题", line: 3, revision: "abc123" },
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

test("带落地目标的运行记录行：主动作「打开并定位」，无落地目标维持「打开」", async ({ page }) => {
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
  // 今天时间线里两条运行：带落地目标的主动作「打开并定位」，无落地目标维持「打开」。
  const today = panel.locator('[data-section="today"]');
  await expect(today.locator(".cron-row-go").filter({ hasText: "打开并定位" })).toHaveCount(1);
  await expect(today.locator(".cron-row-go").filter({ hasText: /^打开 →$/ })).toHaveCount(1);
});
// ---------------------------------------------------------------------------
// 点击结果通知的落地（分支 fix-cron-landing-click-dec23）。真机 2026-12-23 现场：点了结果通知，
// 会话恢复了，但目标文件没被打开、光标没有落点、编辑器仍是空态，也没有任何提示。根因是点击
// 路径拿配置里的原样 vault 路径（`/tmp/...`）与已装载的规范化根（`/private/tmp/...`）做字符串
// 比较，判成「另一个 vault」而多做一次整库重载；并发重载让落地的在途打开按 `save.isCurrent`
// 早退返回 false，而 `landAt` 既不看返回值也没有 try/catch。后端修成下发规范化根（Rust 单测
// `wire_payloads_carry_the_canonical_vault_root_not_the_config_spelling` 钉住），前端修成
// 「失败必有人话」。下面三条各钉一档。
// ---------------------------------------------------------------------------

const LANDING_DOC = "# 标题\n\n第一段。\n\n# 今天的标题\n\n昨天的内容。\n";
const LANDING_TARGET = "cron-landing-target.md";
const CANONICAL_VAULT = "/private/tmp/lumir-visual-synthetic";
const RAW_VAULT = "/tmp/lumir-visual-synthetic";
const NOT_OPENED_TEXT = "运行结果指向的文件没能打开";

/** 模拟后端在一次点击里连发两条事件：`cron:open_session`（恢复会话）在前、`cron:landing`
 *  （immediate，直接落地）在后。 */
async function fireResultClick(page: Page, vault: string, target: string, content: string): Promise<void> {
  await page.evaluate(
    ({ vault, target, revision }) => {
      const w = window as unknown as { __fireEvent?: (name: string, payload: unknown) => void };
      w.__fireEvent?.("cron:open_session", { task: "t", vault, session_id: "s-synthetic" });
      w.__fireEvent?.("cron:landing", {
        mode: "immediate",
        task: "t",
        vault,
        path: target,
        heading: "今天的标题",
        line: 5,
        revision,
      });
    },
    { vault, target, revision: `fixture-revision-${content}` },
  );
}

test("点击结果通知（immediate）：同一 vault 不重载、目标文件被打开", async ({ page }) => {
  await stubTauri(page, {
    root: CANONICAL_VAULT,
    entries: [{ path: LANDING_TARGET, kind: "file", size: LANDING_DOC.length, mtime_ms: 0 }],
    files: { [LANDING_TARGET]: LANDING_DOC },
  });
  await page.goto("/");
  await expect(page.locator(`.ft-row[title="${LANDING_TARGET}"]`)).toBeVisible();
  await fireResultClick(page, CANONICAL_VAULT, LANDING_TARGET, LANDING_DOC);
  await expect(page.locator(".cm-content")).toContainText("昨天的内容。");
  // 后端下发的是规范化根：与已装载的 vault 同一条路径 ⇒ MUST NOT 再开一次 vault。
  const switches = await page.evaluate(
    () => (window as unknown as { __openPathCalls: string[] }).__openPathCalls.length,
  );
  expect(switches).toBe(0);
});

test("落地打开失败（openFile 返回 false）必须给一句人话，不许静默", async ({ page }) => {
  // 二进制目标：`openFile` 走「暂不支持预览」分支并返回 false——「打开没成功」这条分支的
  // 确定性触发方式（不需要时序）。
  const binary = "报告.pdf";
  await stubTauri(page, {
    root: CANONICAL_VAULT,
    entries: [{ path: binary, kind: "file", size: 3, mtime_ms: 0 }],
    files: { [binary]: "PDF" },
  });
  await page.goto("/");
  await expect(page.locator(`.ft-row[title="${binary}"]`)).toBeVisible();
  await fireResultClick(page, CANONICAL_VAULT, binary, "PDF");
  await expect(page.getByText(NOT_OPENED_TEXT)).toBeVisible();
});

test("并发 vault 重载让落地的打开失效时，必须给一句人话（真机现场的那条分支）", async ({ page }) => {
  const fixture = {
    root: CANONICAL_VAULT,
    entries: [{ path: LANDING_TARGET, kind: "file", size: LANDING_DOC.length, mtime_ms: 0 }],
    files: { [LANDING_TARGET]: LANDING_DOC },
    // 落地的两次读快照各慢 250ms：让「会话恢复那一次重载」正好落在落地的打开在途期间。
    snapshotDelayMs: { [LANDING_TARGET]: 250 },
  };
  await stubTauri(page, { ...fixture, switchTo: { ...fixture, root: CANONICAL_VAULT } });
  // 后端把 vault 根 canonicalize 后返回；第一次 `vault_open_path`（会话恢复那一次）慢 350ms。
  await page.addInitScript(
    ({ canonical, delays }: { canonical: string; delays: number[] }) => {
      const w = window as unknown as Record<string, any>;
      const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: any) => unknown;
      // 自己的同步计数（桩的 `__openPathCalls` 要等 handler 跑完才长）：按**发起顺序**取延迟。
      w.__landingSwitchCalls = 0;
      w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
        if (cmd === "vault_open_path") {
          const index = w.__landingSwitchCalls++;
          const delay = delays[index] ?? 0;
          if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
          // 经正常桩准备（返回 ticket / generation），只把根改写成规范化拼写；
          // 前端随后拿同一张 ticket 走 vault_commit_open。
          const info = (await invoke("vault_open_path", { ...args, path: canonical })) as any;
          return { ...info, root: canonical };
        }
        if (cmd === "harness_resume_session") return { switched: true };
        return invoke(cmd, args);
      };
    },
    { canonical: CANONICAL_VAULT, delays: [350, 0] },
  );
  await page.goto("/");
  await expect(page.locator(`.ft-row[title="${LANDING_TARGET}"]`)).toBeVisible();
  // 故意发**原样**路径（软链拼写）：前端据此多做一次整库重载，复现真机现场。
  await fireResultClick(page, RAW_VAULT, LANDING_TARGET, LANDING_DOC);
  await page.waitForTimeout(1500);
  // 判据是「不许静默」：文件被打开了（没失败），或者失败必须上屏一句人话。
  const opened = (await page.locator(".cm-content").allInnerTexts()).join("\n");
  if (!opened.includes("昨天的内容。")) {
    await expect(page.getByText(NOT_OPENED_TEXT)).toBeVisible();
  }
});

// ---------------------------------------------------------------------------
// 终态提示（mode: prompt）的排版（分支 fix-cron-landing-click-dec23）：真机 2026-12-23 现场是
// 窄面板里按钮文字被拆成两行、路径在中间断开（AX 暴露的文本因此不是连续串，验收场景 1325 读不到
// 提示）。判据：窄宽度（700 / 560）下提示在场，文案与动作按钮的 computed white-space 恒为 nowrap、
// 文案只占一个行盒、按钮的渲染高度是单行。
// ---------------------------------------------------------------------------

const PROMPT_ACTION_LABEL = "打开";

for (const width of [700, 560]) {
  test(`终态提示在 ${width} 宽下整条不换行：文案与动作按钮都是 nowrap、按钮单行`, async ({ page }) => {
    await stubTauri(page, {
      root: CANONICAL_VAULT,
      entries: [{ path: LANDING_TARGET, kind: "file", size: LANDING_DOC.length, mtime_ms: 0 }],
      files: { [LANDING_TARGET]: LANDING_DOC },
    });
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await expect(page.locator(`.ft-row[title="${LANDING_TARGET}"]`)).toBeVisible();
    await page.evaluate(
      ({ vault, target, revision }) => {
        const w = window as unknown as { __fireEvent?: (name: string, payload: unknown) => void };
        w.__fireEvent?.("cron:landing", {
          mode: "prompt",
          task: "t",
          vault,
          path: target,
          heading: "今天的标题",
          line: 5,
          revision,
        });
      },
      { vault: CANONICAL_VAULT, target: LANDING_TARGET, revision: `fixture-revision-${LANDING_DOC}` },
    );
    const toast = page.locator(".lumir-toast--nowrap");
    await expect(toast).toBeVisible();
    const metrics = await page.evaluate(() => {
      const el = document.querySelector(".lumir-toast--nowrap") as HTMLElement;
      const text = el.querySelector(".toast-text--nowrap") as HTMLElement;
      const btn = el.querySelector(".toast-action--nowrap") as HTMLElement;
      const style = getComputedStyle(btn);
      const lineHeight =
        style.lineHeight === "normal" ? parseFloat(style.fontSize) * 1.4 : parseFloat(style.lineHeight);
      const single =
        lineHeight +
        parseFloat(style.paddingTop) +
        parseFloat(style.paddingBottom) +
        parseFloat(style.borderTopWidth) +
        parseFloat(style.borderBottomWidth);
      return {
        textWhiteSpace: getComputedStyle(text).whiteSpace,
        textLineBoxes: text.getClientRects().length,
        text: text.textContent ?? "",
        buttonWhiteSpace: style.whiteSpace,
        buttonLabel: btn.textContent ?? "",
        buttonHeight: btn.getBoundingClientRect().height,
        singleLineHeight: single,
      };
    });
    expect(metrics.textWhiteSpace).toBe("nowrap");
    expect(metrics.textLineBoxes).toBe(1);
    // 路径整段在同一个行盒里：文案是连续串（含完整路径）。
    expect(metrics.text).toContain(LANDING_TARGET);
    expect(metrics.buttonWhiteSpace).toBe("nowrap");
    expect(metrics.buttonLabel).toBe(PROMPT_ACTION_LABEL);
    expect(metrics.buttonHeight).toBeLessThanOrEqual(metrics.singleLineHeight + 2);
  });
}

// ---------------------------------------------------------------------------
// 落地动作的有效期（change preserve-vault-handoff-dec25）：为 A 读目标文件的指纹期间用户切到
// B，而 B 里恰有同名文件。迟到的落地不得打开 / 定位 B 的同名文档，也不得擅自切回 A，且必须
// 给一句人话。对照：不切库时同一事件照常落地。
// ---------------------------------------------------------------------------

const HOLD_A_ROOT = "/tmp/synthetic-landing-A";
const HOLD_B_ROOT = "/tmp/synthetic-landing-B";
const HOLD_DOC_B = "# 另一个库\n\nB 库的同名文档。\n";

async function landingTwoVaults(page: Page): Promise<void> {
  const rows = [
    { id: "land-a", path: HOLD_A_ROOT, name: "land-A", available: true, last_opened_at: 2, tab_count: 0 },
    { id: "land-b", path: HOLD_B_ROOT, name: "land-B", available: true, last_opened_at: 1, tab_count: 0 },
  ];
  const mk = (id: string, root: string, doc: string) => ({
    root,
    vault_id: id,
    entries: [{ path: LANDING_TARGET, kind: "file" as const, size: doc.length, mtime_ms: 0 }],
    files: { [LANDING_TARGET]: doc },
    vaults: rows,
  });
  await stubTauri(page, { ...mk("land-a", HOLD_A_ROOT, LANDING_DOC), switchTo: mk("land-b", HOLD_B_ROOT, HOLD_DOC_B) });
  // 第一次读目标文件（落地取指纹）：先执行、应答被挂住，直到场景放行。
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    const invoke = w.__TAURI_INTERNALS__.invoke as (cmd: string, args: any) => Promise<unknown>;
    w.__landingHold = { armed: false, release: null as null | (() => void), held: 0 };
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      const result = await invoke(cmd, args);
      if (cmd === "fs_read_snapshot" && w.__landingHold.armed) {
        w.__landingHold.armed = false;
        w.__landingHold.held += 1;
        await new Promise<void>((resolve) => (w.__landingHold.release = resolve));
      }
      return result;
    };
  });
  await page.goto("/");
  await expect(page.locator(".ft-row[title=\"" + LANDING_TARGET + "\"]")).toBeVisible();
}

test("落地读指纹期间切到 B：不打开 B 的同名文档、不切回 A，并给人话", async ({ page }) => {
  await landingTwoVaults(page);
  await page.evaluate(() => ((window as any).__landingHold.armed = true));
  await fireResultClick(page, HOLD_A_ROOT, LANDING_TARGET, LANDING_DOC);
  await expect.poll(() => page.evaluate(() => (window as any).__landingHold.held)).toBe(1); // 正观测：读真的在途

  await page.locator(".ft-vault").click();
  await page.locator('.vault-row[data-vault="land-b"]').click();
  await expect(page.locator(".ft-vault-name")).toHaveText("synthetic-landing-B");
  const callsBefore = await page.evaluate(() => (window as any).__openPathCalls.slice());
  await page.evaluate(() => (window as any).__landingHold.release());

  await expect(page.getByText(NOT_OPENED_TEXT)).toBeVisible();
  await expect(page.locator(".ft-vault-name")).toHaveText("synthetic-landing-B"); // 没有擅自切回
  const calls = await page.evaluate(() => (window as any).__openPathCalls.slice());
  expect(calls).toEqual(callsBefore); // 释放后没有任何新的打开
  expect(calls).not.toContain(HOLD_A_ROOT);
  expect((await page.locator(".cm-content").allInnerTexts()).join("\n")).not.toContain("B 库的同名文档");
});

test("对照：不切库时同一落地事件照常打开并定位", async ({ page }) => {
  await landingTwoVaults(page);
  await page.evaluate(() => ((window as any).__landingHold.armed = true));
  await fireResultClick(page, HOLD_A_ROOT, LANDING_TARGET, LANDING_DOC);
  await expect.poll(() => page.evaluate(() => (window as any).__landingHold.held)).toBe(1);
  await page.evaluate(() => (window as any).__landingHold.release());
  await expect(page.locator(".cm-content")).toContainText("昨天的内容。");
  await expect(page.getByText(NOT_OPENED_TEXT)).toHaveCount(0);
});
