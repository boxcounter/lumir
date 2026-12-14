import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:harness/策略变更工具
// Guards: openspec:harness/deny 路径对 agent 不可见
// Guards: openspec:harness/批准闸呈现与决策后收敛（审批档位口径）

// vault 权限策略的两处可见面（change add-vault-permission-policy-dec12，openspec/specs/harness
// 「策略变更工具」「deny 路径对 agent 不可见」）——全部是**结构断言**（在场性 / 文案 / 几何），
// 不建像素基线：
//
//   1. 「修改权限策略」批准卡（permissions_update）：标题 D1230、逐条「变更 + 效果」（新增写当前匹配
//      文件数、零匹配附拼写提示、移除写将对 agent 可见的文件数）、判定依据 D1234、模型自述
//      reason、**没有**「采纳且本会话不再问」「以后都允许」两枚次级动作；长模式软换行、不撑出横向滚动。
//   2. 上下文 chip：当前文件受权限策略保护时显示「当前文件受权限策略保护，未注入」（D1235），
//      否则显示路径 + 视口；判定来自后端 `harness_path_denied`（桩里用 `__pathDenied` 控制），
//      前端不自己匹配路径。

const DOC = "# 策略笔记\n\n第一段，给上下文 chip 一个视口口径。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

// 长模式里刻意没有 `-` / `/` 这类断行机会：只有 `overflow-wrap: anywhere` 能让它软换行（否则整条撑出横向溢出）。
const LONG_PATTERN = "docs/" + "verylongsegment".repeat(10) + ".md";

const POLICY_CARD = {
  id: "ap-policy-1",
  tool: "permissions_update",
  purpose: "POLICYREASON 用户要求不再读取财务目录",
  reason: { kind: "policy_change" },
  policy_change: {
    file: ".lumir/permissions.json",
    changes: [
      { op: "add", pattern: "finance/", matches: 12 },
      { op: "add", pattern: "nothing-here/", matches: 0 },
      { op: "add", pattern: LONG_PATTERN, matches: 1 },
      { op: "remove", pattern: "people/", matches: 3 },
    ],
  },
};

async function stubHarness(page: Page): Promise<void> {
  await page.addInitScript((card: Record<string, unknown>) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const invoke = internals.invoke as (cmd: string, args: unknown) => unknown;
    w.__approvals = [] as unknown[];
    w.__pathDenied = false;
    w.__pathDeniedCalls = [] as string[];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") {
        return JSON.stringify({
          messages: [],
          usage: { ctx_pct: 0, cache_pct_session: 0 },
          pending_approvals: w.__withCard === false ? [] : [card],
          warn_ctx_pct: 85,
          in_flight: w.__withCard !== false,
        });
      }
      if (cmd === "harness_path_denied") {
        w.__pathDeniedCalls.push(args.path);
        return w.__pathDenied === true;
      }
      if (cmd === "harness_approve") {
        w.__approvals.push({ request_id: args.request_id, approved: args.approved, reason: args.reason });
        return null;
      }
      if (cmd === "harness_send" || cmd === "harness_abort" || cmd === "harness_new_session") return null;
      return invoke(cmd, args);
    };
  }, POLICY_CARD);
}

async function openPanel(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
}

test.beforeEach(async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page);
});

test("策略变更批准卡：标题、逐条变更与效果、判定依据、reason；没有次级动作", async ({ page }) => {
  await openPanel(page);
  const pend = page.locator(".lumir-hp-pend");
  await expect(pend).toHaveCount(1);
  // 工具行：工具名徽章 + 增删模式摘要（与卡内逐条列表同源）。
  const row = pend.locator(".lumir-hp-tool-row");
  await expect(row.locator(".lumir-hp-tool-name")).toHaveText("permissions_update");
  await expect(row.locator(".lumir-hp-tool-args")).toContainText("+finance/ +nothing-here/");
  await expect(row.locator(".lumir-hp-tool-args")).toContainText("-people/");
  const card = pend.locator(".lumir-hp-approval");
  await expect(card.locator(".lumir-hp-approval-title")).toHaveText("修改权限策略");
  await expect(card.locator(".lumir-hp-approval-basis")).toHaveText(
    "修改权限策略在任何权限档位下都需要你确认",
  );
  const items = card.locator(".lumir-hp-policy-changes li");
  await expect(items).toHaveCount(4);
  await expect(items.nth(0)).toContainText("新增 deny：finance/（当前匹配 12 个文件）");
  await expect(items.nth(0)).toHaveClass(/lumir-hp-policy-add/);
  // 零匹配：该条之下附拼写提示；有匹配的条目没有提示（区分度：提示不是每条都带）。
  await expect(items.nth(1)).toContainText("新增 deny：nothing-here/（当前匹配 0 个文件）");
  await expect(items.nth(1).locator(".lumir-hp-policy-hint")).toHaveText("当前没有匹配的文件，请确认拼写");
  await expect(items.nth(0).locator(".lumir-hp-policy-hint")).toHaveCount(0);
  await expect(items.nth(2).locator(".lumir-hp-policy-hint")).toHaveCount(0);
  await expect(items.nth(3)).toContainText("移除 deny：people/（移除后 3 个文件将对 agent 可见）");
  await expect(items.nth(3)).toHaveClass(/lumir-hp-policy-remove/);
  // 新增 deny 的脚注（只在有新增条目时出现；列表项里没有它）。
  await expect(card.locator(".lumir-hp-policy-footnote")).toHaveText(
    "deny 只保护该路径本身：已进 git 历史、备份或同步盘的副本仍可读，需另行处理",
  );
  // reason（模型自述）在卡上。
  await expect(card.locator(".lumir-hp-approval-purpose")).toHaveText(
    "POLICYREASON 用户要求不再读取财务目录",
  );
  // 没有次级动作：卡内按钮只有「采纳」「拒绝」两枚，文案里也没有两枚次级动作的字样。
  await expect(card.locator("button")).toHaveCount(2);
  await expect(card.locator('button[data-act="approve"]')).toBeVisible();
  await expect(card.locator('button[data-act="reject"]')).toBeVisible();
  await expect(card).not.toContainText("本会话不再问");
  await expect(card).not.toContainText("以后都允许");
});

test("长模式软换行：卡内列表没有横向溢出", async ({ page }) => {
  await openPanel(page);
  const li = page.locator(".lumir-hp-policy-changes li").nth(2);
  await expect(li).toContainText("verylongsegment");
  const m = await li.evaluate((el) => ({ scrollW: el.scrollWidth, clientW: el.clientWidth }));
  // 输入维度：模式文本确实比一行宽（否则断言在「没有长文本」上空转）。
  const textW = await li.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().width;
  });
  expect(m.clientW, "列表项有可见宽度").toBeGreaterThan(0);
  expect(m.scrollW, "没有横向溢出").toBeLessThanOrEqual(m.clientW + 1);
  expect(textW, "长模式确实折成了多行（文本总宽不超过一行宽）").toBeLessThanOrEqual(m.clientW + 1);
});

test("采纳 / 拒绝照常回送决策（没有次级动作参数）", async ({ page }) => {
  await openPanel(page);
  await page.locator(".lumir-hp-reason").fill("先别动");
  await page.locator('button[data-act="reject"]').click();
  const approvals = await page.evaluate(() => (window as unknown as { __approvals: unknown[] }).__approvals);
  expect(approvals).toEqual([{ request_id: "ap-policy-1", approved: false, reason: "先别动" }]);
});

test("上下文 chip：当前文件受策略保护时显示「未注入」，否则显示路径与视口", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__withCard = false;
  });
  await openPanel(page);
  const chip = page.locator(".lumir-hp-chip");
  // 未保护：路径 + 视口行范围（既有口径不变）。
  await expect(chip).toContainText("上下文：harness-note.md · 视口");
  await expect(chip).not.toHaveClass(/is-protected/);
  // 后端判该文件受保护后（chip 由后端判定驱动）：整段文案换成「未注入」，路径与行号都不显示。
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__pathDenied = true;
  });
  // chip 在输入框获焦（focusin）时刷新：先点编辑器把焦点移走，再点输入框触发一次 focusin。
  await page.locator(".cm-content").first().click();
  await page.locator(".lumir-hp-composer-area .cm-content").first().click();
  await expect(chip).toHaveText("当前文件受权限策略保护，未注入");
  await expect(chip).toHaveClass(/is-protected/);
  await expect(chip).not.toContainText("harness-note.md");
  await expect(chip).not.toContainText("视口");
  // 判定交给后端：chip 询问的是当前文件路径。
  const calls = await page.evaluate(() => (window as unknown as { __pathDeniedCalls: string[] }).__pathDeniedCalls);
  expect(calls).toContain("harness-note.md");
  // 恢复：不受保护后回到路径 + 视口。
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__pathDenied = false;
  });
  await page.locator(".cm-content").first().click();
  await page.locator(".lumir-hp-composer-area .cm-content").first().click();
  await expect(chip).toContainText("上下文：harness-note.md · 视口");
  await expect(chip).not.toHaveClass(/is-protected/);
});
