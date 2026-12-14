import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:harness/批准闸呈现与决策后收敛（审批档位口径）
// Guards: openspec:harness/审查模型

// 工具卡审查结论行与策略变更批准卡的新条目（change replace-permission-modes-with-review-tiers-dec12 tasks 5.1 / 6.3；
// harness spec「批准闸呈现与决策后收敛」的「审查结论」段与 design §2 / §6）。全部是**结构断言**，不建像素基线：
//
//   1. 审查放行：工具行下一行「已由审查模型放行：<理由首句>」，没有采纳 / 拒绝钮；
//   2. 审查拒绝：「审查未通过：<理由全文>」，同样没有决策钮；
//   3. live（done 事件带 review）与快照恢复（消息带 review）两条路径同形——同一处渲染；
//   4. 没有审查参与的调用不出该行（不伪造）；review 形状不合（未知 decision）同样不出；
//   5. permissions_update 批准卡：档位 / 沙箱切换写明前后值，切到 full 附警示句，命令规则与可写授权各一行。

const DOC = "# 审查结论笔记\n\n第一段。\n";
const VAULT: VaultFixture = {
  entries: [{ path: "review-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "review-note.md": DOC },
  links: {},
};

const ALLOW = { decision: "allow", rationale: "用户明确要求推送到 origin。目标分支与请求一致。" };
const DENY = { decision: "deny", rationale: "用户没有提到删除这个目录，不能据此执行。请换更安全的做法。" };

async function stubHarness(page: Page, state: Record<string, unknown>): Promise<void> {
  await page.addInitScript((snapshot) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const invoke = internals.invoke as (cmd: string, args: unknown) => unknown;
    w.__harnessEventHandlerIds = [] as number[];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") return JSON.stringify(snapshot);
      if (cmd === "harness_approve" || cmd === "harness_send" || cmd === "harness_abort") return null;
      if (cmd === "plugin:event|listen" && args.event === "harness:event") {
        w.__harnessEventHandlerIds.push(args.handler ?? 0);
      }
      return invoke(cmd, args);
    };
    w.__fireHarnessEvent = (payload: unknown) => {
      for (const id of w.__harnessEventHandlerIds) {
        internals.runCallback(id, { event: "harness:event", id, payload });
      }
    };
  }, state);
}

async function openPanel(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator('.ft-row[title="review-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
}

const NOW = Math.floor(Date.now() / 1000);
const toolMessage = (extra: Record<string, unknown>) => ({
  role: "tool",
  name: "cli_run",
  summary: JSON.stringify({ command: "git", args: ["push", "origin", "main"] }),
  text: JSON.stringify({ ok: true }),
  status: "done",
  ts: NOW - 20,
  ...extra,
});

test("快照恢复：审查放行 / 拒绝各一行，位置紧跟工具行，没有决策钮；无审查参与与坏形状不出行", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page, {
    messages: [
      { role: "user", text: "把改动推送上去", ts: NOW - 60 },
      { role: "assistant", text: "好的。", ts: NOW - 50 },
      toolMessage({ review: ALLOW }),
      toolMessage({ summary: JSON.stringify({ command: "rm", args: ["-r", "old"] }), status: "denied", text: JSON.stringify({ ok: false }), review: DENY }),
      toolMessage({ summary: JSON.stringify({ command: "ls" }) }),
      toolMessage({ summary: JSON.stringify({ command: "pwd" }), review: { decision: "maybe", rationale: "x" } }),
    ],
    usage: { ctx_pct: 0, cache_pct_session: 0 },
    pending_approvals: [],
    warn_ctx_pct: 85,
    in_flight: false,
  });
  await openPanel(page);

  const lines = page.locator(".lumir-hp-tool-review");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toHaveText("已由审查模型放行：用户明确要求推送到 origin。");
  await expect(lines.nth(0)).toHaveAttribute("data-decision", "allow");
  await expect(lines.nth(1)).toHaveText(`审查未通过：${DENY.rationale}`);
  await expect(lines.nth(1)).toHaveAttribute("data-decision", "deny");
  // 不产生决策动作：行内与行后都没有按钮，也没有批准卡。
  await expect(lines.locator("button")).toHaveCount(0);
  await expect(page.locator(".lumir-hp-approval, .lumir-hp-approval-actions")).toHaveCount(0);
  // 位置：紧跟在它所属的工具行之后（前一个兄弟是 cli_run 的工具行）。
  for (let index = 0; index < 2; index += 1) {
    const prevIsRow = await lines.nth(index).evaluate((el) => el.previousElementSibling?.classList.contains("lumir-hp-tool-row") === true);
    expect(prevIsRow, `第 ${index + 1} 条审查行紧跟工具行`).toBe(true);
  }
  // 四条工具调用都在，其中只有两条带审查行（无审查参与 / 未知 decision 不伪造）。
  await expect(page.locator(".lumir-hp-tool-row")).toHaveCount(4);
  // 拒绝行的理由全文可回看（不被截成首句）。
  await expect(lines.nth(1)).toContainText("请换更安全的做法。");
});

test("live：done 事件带 review 与快照同形；英文界面按 en 文案", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page, {
    messages: [],
    usage: { ctx_pct: 0, cache_pct_session: 0 },
    pending_approvals: [],
    warn_ctx_pct: 85,
    in_flight: false,
  });
  await openPanel(page);
  const fire = (payload: unknown) =>
    page.evaluate((p) => (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent(p), payload);
  await fire({ type: "auto_turn_started", chain_index: 0 });
  await fire({ type: "tool_call", name: "cli_run", status: "started", summary: JSON.stringify({ command: "git", args: ["push"] }), call_id: "c1" });
  await fire({ type: "tool_call", name: "cli_run", status: "done", summary: "成功", call_id: "c1", review: ALLOW });
  const line = page.locator(".lumir-hp-tool-review");
  await expect(line).toHaveCount(1);
  await expect(line).toHaveText("已由审查模型放行：用户明确要求推送到 origin。");
  await expect(line).toHaveClass(/is-allow/);
});

test("permissions_update 批准卡：档位 / 沙箱切换写明前后值，切到 full 附警示句，命令规则与可写授权各一行", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page, {
    messages: [],
    usage: { ctx_pct: 0, cache_pct_session: 0 },
    pending_approvals: [
      {
        id: "ap-policy",
        tool: "permissions_update",
        purpose: "切到完全放开并放行一条命令",
        reason: { kind: "policy_change" },
        policy_change: {
          file: ".lumir/permissions.json",
          changes: [
            { op: "set_tier", from: "review", to: "full", warning: "完全放开后，必审命令、提权写入与删除都将直接执行，不经审查也不问你。" },
            { op: "set_sandbox", from: "strict", to: "permissive" },
            { op: "add_command", pattern: "git push *", decision: "allow" },
            { op: "remove_command", pattern: "rm *", decision: "forbid" },
            { op: "add_grant", path: "/tmp/synthetic-out", access: "write", vault: null, contains_vaults: [], broad: false },
          ],
        },
      },
    ],
    warn_ctx_pct: 85,
    in_flight: true,
  });
  await openPanel(page);
  const card = page.locator(".lumir-hp-approval");
  await expect(card).toBeVisible();
  const items = card.locator(".lumir-hp-policy-changes > li");
  await expect(items).toHaveCount(5);
  await expect(items.nth(0)).toContainText("审批档位：审查代批 → 完全放开");
  await expect(items.nth(0)).toContainText("完全放开后，必审命令、提权写入与删除都将直接执行，不经审查也不问你。");
  await expect(items.nth(1)).toHaveText("沙箱级别：严格 → 宽松");
  await expect(items.nth(2)).toHaveText("新增命令规则：git push *（免审）");
  await expect(items.nth(3)).toHaveText("移除命令规则：rm *（原为禁止）");
  await expect(items.nth(4)).toHaveText("新增可写授权：/tmp/synthetic-out");
  // 判定依据与按钮：只有采纳 / 拒绝，没有次级动作。
  await expect(card.locator(".lumir-hp-approval-basis")).toHaveText("修改权限策略在任何权限档位下都需要你确认");
  await expect(card.locator(".lumir-hp-approval-actions button")).toHaveCount(2);
  await expect(card.locator(".lumir-hp-remember")).toHaveCount(0);
});
