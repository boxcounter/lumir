import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:harness/沙箱级别与关闭出口
// Guards: openspec:harness/策略变更工具的授权操作
// Guards: openspec:harness/cli_run 沙箱

// cli_run 沙箱与只读授权的三处可见面（change add-cli-run-sandbox-dec12，openspec/specs/harness
// 「沙箱级别与关闭出口」「策略变更工具的授权操作」）——全部是**结构断言**（在场性 / 文案），不建像素基线：
//
//   1. 授权批准卡：每条授权一行（路径 + read）、指向已登记 vault 时写名称与仍然生效的 deny 条数、目录包含
//      vault 时列出名称、授权目录是主目录或其上层时附醒目提示；没有次级动作。
//   2. 沙箱状态常驻块：级别 off 时「沙箱已关闭：命令能读到 deny 路径，隐私不保证」，改回后消失；
//      被授权 vault 的策略文件非法时给告警。判定来自后端 `harness_sandbox_state`（桩里用 `__sandboxState`）。
//   3. cli_run 工具行：结果信封带 sandbox = off 时行尾标「无沙箱」，没有该键的行没有标记。

const DOC = "# 沙箱笔记\n\n第一段。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

const NOW_S = Math.floor(Date.now() / 1000);

const GRANT_CARD = {
  id: "ap-grant-1",
  tool: "permissions_update",
  purpose: "GRANTREASON 用户要求只读访问代码仓库",
  reason: { kind: "policy_change" },
  policy_change: {
    file: ".lumir/permissions.json",
    changes: [
      {
        op: "add_grant",
        path: "/work/code-repo",
        access: "read",
        vault: { name: "code-repo", denies: 2, inside: false },
        contains_vaults: [],
        broad: false,
      },
      {
        op: "add_grant",
        path: "/work/projects",
        access: "read",
        vault: null,
        contains_vaults: ["alpha", "beta"],
        broad: false,
      },
      { op: "add_grant", path: "/Users", access: "read", vault: null, contains_vaults: [], broad: true },
      {
        op: "add_grant",
        path: "/work/broken",
        access: "read",
        vault: { name: "broken", denies: null, inside: false },
        contains_vaults: [],
        broad: false,
      },
      {
        op: "remove_grant",
        path: "/work/old",
        access: "read",
        vault: { name: "old", denies: 1, inside: true },
        contains_vaults: [],
        broad: false,
      },
    ],
  },
};

const TOOL_STATE = {
  messages: [
    { role: "user", text: "跑两条命令", ts: NOW_S - 30 },
    { role: "assistant", text: "好的。", ts: NOW_S - 25 },
    {
      role: "tool",
      name: "cli_run",
      summary: "ls /work",
      status: "done",
      text: JSON.stringify({ ok: true, command: "ls", args: ["/work"], exit_code: 0, stdout: "x", stderr: "", sandbox: "off" }),
      ts: NOW_S - 20,
    },
    {
      role: "tool",
      name: "cli_run",
      summary: "pwd",
      status: "done",
      text: JSON.stringify({ ok: true, command: "pwd", args: [], exit_code: 0, stdout: "/v", stderr: "" }),
      ts: NOW_S - 10,
    },
  ],
  usage: { ctx_pct: 1, cache_pct_session: 0 },
  pending_approvals: [] as unknown[],
  warn_ctx_pct: 85,
  in_flight: false,
};

async function stubHarness(page: Page, state: unknown): Promise<void> {
  await page.addInitScript((snapshot: unknown) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const invoke = internals.invoke as (cmd: string, args: unknown) => unknown;
    w.__sandboxState = { level: "permissive", warnings: [] };
    w.__sandboxCalls = 0;
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") return JSON.stringify(snapshot);
      if (cmd === "harness_sandbox_state") {
        w.__sandboxCalls += 1;
        return w.__sandboxState;
      }
      if (cmd === "harness_path_denied") return false;
      if (cmd === "harness_approve" || cmd === "harness_send" || cmd === "harness_abort") return null;
      return invoke(cmd, args);
    };
  }, state);
}

async function openPanel(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
}

test("授权批准卡：路径 / vault 名称与 deny 条数 / 包含的 vault / 过宽提示；没有次级动作", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page, {
    messages: [],
    usage: { ctx_pct: 0, cache_pct_session: 0 },
    pending_approvals: [GRANT_CARD],
    warn_ctx_pct: 85,
    in_flight: true,
  });
  await openPanel(page);
  const card = page.locator(".lumir-hp-pend .lumir-hp-approval");
  await expect(card.locator(".lumir-hp-approval-title")).toHaveText("修改权限策略");
  const items = card.locator(".lumir-hp-policy-changes li");
  await expect(items).toHaveCount(5);
  await expect(items.nth(0)).toContainText("新增只读授权：/work/code-repo");
  await expect(items.nth(0)).toHaveClass(/lumir-hp-policy-grant-add/);
  await expect(items.nth(0).locator(".lumir-hp-policy-hint")).toHaveText(
    "这是 vault「code-repo」，它自己的 2 条 deny 仍然生效",
  );
  await expect(items.nth(1).locator(".lumir-hp-policy-hint")).toHaveText(
    "该目录包含这些 vault，它们都将对 agent 可读：alpha / beta（各 vault 自己的 deny 仍然生效）",
  );
  // 过宽提示：醒目（带 warn 类），且只出现在 broad 的那一条。
  const broad = items.nth(2).locator(".lumir-hp-policy-warn");
  await expect(broad).toHaveText("这会让 agent 读到该目录下所有已登记 vault 的内容（各 vault 自己的 deny 仍然生效）");
  await expect(items.nth(0).locator(".lumir-hp-policy-warn")).toHaveCount(0);
  await expect(items.nth(3).locator(".lumir-hp-policy-hint")).toContainText("权限策略文件不可用");
  await expect(items.nth(4)).toContainText("移除只读授权：/work/old");
  await expect(items.nth(4)).toHaveClass(/lumir-hp-policy-grant-remove/);
  await expect(items.nth(4).locator(".lumir-hp-policy-hint")).toContainText("位于 vault「old」内");
  // 工具行摘要：+路径 / -路径。
  await expect(page.locator(".lumir-hp-pend .lumir-hp-tool-row .lumir-hp-tool-args")).toContainText("+/work/code-repo");
  await expect(card.locator("button")).toHaveCount(2);
  await expect(card).not.toContainText("以后都允许");
  // 只有授权条目、没有新增 deny：不出 deny 脚注。
  await expect(card.locator(".lumir-hp-policy-footnote")).toHaveCount(0);
});

test("沙箱状态常驻块：off 时显示且不可关闭，改回后消失；被授权 vault 策略非法有告警", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page, { ...TOOL_STATE, messages: [] });
  await openPanel(page);
  const note = page.locator(".lumir-hp-sandbox-note");
  await expect(note).toBeHidden();
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__sandboxState = { level: "off", warnings: [] };
  });
  // 输入框获焦时重取状态（人手改策略文件后回到输入框）。
  await page.locator(".cm-content").first().click();
  await page.locator(".lumir-hp-composer-area .cm-content").first().click();
  await expect(note).toBeVisible();
  await expect(note).toHaveText("沙箱已关闭：命令能读到 deny 路径，隐私不保证");
  await expect(note.locator("button")).toHaveCount(0);
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__sandboxState = {
      level: "permissive",
      warnings: [{ kind: "granted_vault_invalid", vault: "beta", path: "/w/beta", reason: "未知字段 deyn" }],
    };
  });
  await page.locator(".cm-content").first().click();
  await page.locator(".lumir-hp-composer-area .cm-content").first().click();
  await expect(note).toContainText("被授权的 vault「beta」的权限策略文件不可用，它整体不可读：未知字段 deyn");
  await expect(note).not.toContainText("沙箱已关闭");
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__sandboxState = { level: "permissive", warnings: [] };
  });
  await page.locator(".cm-content").first().click();
  await page.locator(".lumir-hp-composer-area .cm-content").first().click();
  await expect(note).toBeHidden();
});

test("cli_run 工具行：信封带 sandbox=off 的行标「无沙箱」，其余行没有", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page, TOOL_STATE);
  await openPanel(page);
  // 工具块默认折叠：展开摘要钮。
  const summary = page.locator(".lumir-hp-tool-summary");
  if (await summary.count()) await summary.first().click();
  const rows = page.locator(".lumir-hp-tool-row");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("ls /work");
  await expect(rows.nth(0).locator(".lumir-hp-tool-nosandbox")).toHaveText("· 无沙箱");
  await expect(rows.nth(1)).toContainText("pwd");
  await expect(rows.nth(1).locator(".lumir-hp-tool-nosandbox")).toHaveCount(0);
});
