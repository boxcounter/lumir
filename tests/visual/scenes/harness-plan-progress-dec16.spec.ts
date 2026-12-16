import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:harness/计划工具与计划状态
// Guards: openspec:harness-subagents/任务面板与子代理可见面

// change harness-plan-progress-dec16：进展条（计划清单 + 子任务）的结构断言。
// 事件经 `__fireHarnessEvent` 注入；快照桩的 live_subruns 恒空（事件路径）。
// 设 LUMIR_PLAN_SHOTS=<目录> 时额外落截图（给 Alex 过目；不是基线，不参与像素断言）。

const DOC = "# 进展条\n\n第一段。\n";
const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

async function stubHarness(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__harnessEventHandlerIds = [] as number[];
    w.__sent = false;
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_send") {
        w.__sent = true;
        return null;
      }
      if (cmd === "harness_state") {
        return JSON.stringify({
          messages: [],
          usage: { ctx_pct: 0, cache_pct_session: 0 },
          pending_approvals: [],
          auto_wake: { chain: 0, max: 3, blocked: null },
          in_flight: w.__sent,
          subrun_usage: null,
          live_subruns: [],
          subrun_runs: [],
          plan: w.__plan ?? [],
          warn_ctx_pct: 85,
        });
      }
      if (cmd === "plugin:event|listen" && args.event === "harness:event") {
        w.__harnessEventHandlerIds.push(args.handler ?? 0);
      }
      return origInvoke(cmd, args);
    };
    w.__fireHarnessEvent = (payload: any) => {
      // 真后端的快照与事件同源：plan 事件同时是后续快照的内容。
      if (payload.type === "plan") w.__plan = payload.items;
      for (const id of w.__harnessEventHandlerIds) {
        internals.runCallback(id, { event: "harness:event", id, payload });
      }
    };
  });
}

async function fire(page: Page, payload: Record<string, unknown>): Promise<void> {
  await page.evaluate(
    (body) => (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent(body),
    payload,
  );
}

async function openPane(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
}

async function startTurn(page: Page): Promise<void> {
  await page.locator(".lumir-hp-composer .cm-content").fill("整理阅读清单");
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(1);
}

const item = (content: string, status: string): Record<string, unknown> => ({
  content,
  active_form: "正在" + content,
  status,
});

const PLAN = [
  item("梳理目录", "completed"),
  item("合并重复条目", "in_progress"),
  item("更新标注", "pending"),
];

function subStarted(runId: string, description: string, background = false): Record<string, unknown> {
  return {
    type: "subagent_started",
    run_id: runId,
    agent: "research",
    description,
    model: "mock-fast",
    background,
  };
}

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.LUMIR_PLAN_SHOTS;
  if (dir === undefined || dir === "") return;
  await page.locator(".lumir-harness").screenshot({ path: `${dir}/${name}.png` });
}

test("计划事件：折叠行 = 进行项 activeForm + n/m（n=完成数）；展开见三态清单；全量替换", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page);
  await openPane(page);
  await startTurn(page);

  await fire(page, { type: "plan", items: PLAN });
  const bar = page.locator(".lumir-tp");
  await expect(bar).toBeVisible();
  await expect(page.locator(".lumir-tp-title")).toHaveText("正在合并重复条目");
  await expect(page.locator(".lumir-tp-counts")).toHaveText("1/3");
  await expect(page.locator(".lumir-tp-chev")).toHaveText("▸");
  await expect(page.locator(".lumir-tp-list")).toBeHidden();
  await shot(page, "plan-collapsed");

  // 整行可点；展开指示符变 ▾；清单三态。
  await page.locator(".lumir-tp-head").click();
  await expect(page.locator(".lumir-tp-chev")).toHaveText("▾");
  const items = page.locator(".lumir-tp-plan-item");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toHaveClass(/is-completed/);
  await expect(items.nth(1)).toHaveClass(/is-in_progress/);
  await expect(items.nth(2)).toHaveClass(/is-pending/);
  await expect(items.nth(0)).toContainText("梳理目录");
  await shot(page, "plan-expanded");

  // 展开体上限 = pane 高度 40%（标题行 + 展开体合占）。
  const ratio = await page.evaluate(() => {
    const bar = document.querySelector(".lumir-tp") as HTMLElement;
    const pane = document.querySelector(".lumir-harness") as HTMLElement;
    return bar.getBoundingClientRect().height / pane.getBoundingClientRect().height;
  });
  expect(ratio).toBeLessThanOrEqual(0.41);

  // 全量替换：第二次事件整体换掉清单。
  await fire(page, { type: "plan", items: [item("收尾", "in_progress")] });
  await expect(page.locator(".lumir-tp-plan-item")).toHaveCount(1);
  await expect(page.locator(".lumir-tp-title")).toHaveText("正在收尾");
  await expect(page.locator(".lumir-tp-counts")).toHaveText("0/1");

  // 本轮结束且无子任务：进展条收起（变体 A）。
  await fire(page, { type: "done" });
  await expect(bar).toBeHidden();
});

test("无计划：折叠行退回「相位 + 子任务计数」", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page);
  await openPane(page);
  await startTurn(page);

  await fire(page, subStarted("r1", "梳理变更"));
  await expect(page.locator(".lumir-tp")).toBeVisible();
  await expect(page.locator(".lumir-tp-title")).toHaveText(/等待响应|正在生成回复/);
  await expect(page.locator(".lumir-tp-counts")).toHaveText("1 子任务");
});

test("待批：整行变色并自动展开到该项；允许手动折叠且不被后续渲染顶开", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page);
  await openPane(page);
  await startTurn(page);

  await fire(page, { type: "plan", items: PLAN });
  await fire(page, subStarted("r1", "子运行写文件"));
  await fire(page, {
    type: "approval_request",
    id: "call_sub_1",
    tool: "vault_patch",
    diff: "--- a/x.md\n+++ b/x.md\n@@ -1 +1 @@\n-旧\n+新",
    source: { kind: "subrun", run_id: "r1", agent: "research", description: "子运行写文件" },
  });
  const bar = page.locator(".lumir-tp");
  await expect(bar).toHaveClass(/is-pending/);
  await expect(page.locator(".lumir-tp-head")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".lumir-tp-counts")).toContainText("1 待批");
  await expect(page.locator(".lumir-tp-ask")).toBeVisible();
  await shot(page, "approval");

  // 手动折叠后，后续渲染（进度事件）不再把它顶开。
  await page.locator(".lumir-tp-head").click();
  await expect(page.locator(".lumir-tp-head")).toHaveAttribute("aria-expanded", "false");
  await fire(page, {
    type: "subagent_progress",
    run_id: "r1",
    rounds: 1,
    tool_calls: 1,
    last_tool: "vault_read",
    elapsed_ms: 3000,
  });
  await expect(page.locator(".lumir-tp-head")).toHaveAttribute("aria-expanded", "false");
  await expect(bar).toHaveClass(/is-pending/);
});

test("子任务详情：最近多步、被拒调用读数、停止只在详情里；窄宽下状态词不截断", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page);
  await openPane(page);
  await startTurn(page);

  await fire(page, subStarted("r1", "一个相当长的子任务描述用来验证唯一可截断字段是描述而不是状态词"));
  for (const tool of ["vault_read", "vault_search", "vault_list", "vault_read", "vault_patch"]) {
    await fire(page, { type: "subagent_step", run_id: "r1", segment: 1, tool, summary: "第 " + tool });
  }
  await fire(page, {
    type: "subagent_progress",
    run_id: "r1",
    rounds: 2,
    tool_calls: 5,
    last_tool: "vault_patch",
    elapsed_ms: 12000,
  });
  await page.locator(".lumir-tp-head").click();
  const run = page.locator('.lumir-tp-run[data-run="r1"]');
  // 行上没有停止；状态词与用时完整可见。
  await expect(run.locator(".lumir-tp-row").getByRole("button")).toHaveCount(0);
  const state = run.locator(".lumir-tp-state");
  await expect(state).toHaveText("运行中");
  const clipped = await state.evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(clipped, "状态词不得被截断").toBe(false);
  await run.locator(".lumir-tp-row").click();
  await expect(run.locator(".lumir-tp-step")).toHaveCount(4); // 5 步里取最近 4 步
  await expect(run.getByRole("button", { name: "停止该任务" })).toBeVisible();
  await shot(page, "subtask-detail");
});
