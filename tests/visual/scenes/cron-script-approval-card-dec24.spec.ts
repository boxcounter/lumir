// 脚本任务批准卡（change add-cron-script-executor-dec22 tasks 5.1–5.3 / 5.5）：真实前端渲染下的行为断言。
// 能力清单逐项标注强制与否；网络不受限时醒目风险（主机列表只作用途声明、不是白名单）；重新确认的
// 批准对象（内容变更 / 新增能力，离线 → 不受限出站不表达为「新增主机」）；agent 说明带固定标注；
// 敏感命令仅提示；脚本全文默认折叠可展开；无次级动作；预览不全 / 矛盾时采纳禁用只能拒绝；
// 窄卡无横向溢出；决策后收敛为终态行、全文仍折叠。只做结构断言，不写像素基线（基线未经 Alex 过目）。
// 设 LUMIR_SCRIPT_CARD_SHOTS=<目录> 时另存评审截图（不入 git）。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";

const DOC = "# 合成笔记\n\n用于脚本批准卡的合成 fixture。\n";
const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};
const SHOTS = process.env.LUMIR_SCRIPT_CARD_SHOTS;
const BODY = [
  "#!/usr/bin/env bash",
  "set -euo pipefail",
  "curl -s https://api.example.com/feed > inbox/feed.json",
  "rm -rf inbox/tmp",
  "echo done-SCRIPT-TAIL-MARKER",
].join("\n");

function script(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "fetch-feed.sh", interpreter: "bash", args: ["--quiet"], timeout: 120,
    write_dirs: ["inbox"], net_hosts: ["api.example.com"], network: "outbound_unrestricted",
    explanation: "每天拉取合成数据写进 inbox",
    scan: { status: "ok", hits: [{ line: 3, command: "curl -s https://api.example.com/feed" }, { line: 4, command: "rm -rf inbox/tmp" }] },
    body: BODY, ...over,
  };
}
function createPayload(s: Record<string, unknown>): Record<string, unknown> {
  return {
    id: "ap-script", tool: "cron_task_create", reason: { kind: "cron_change" },
    cron_task: { op: "create", id: "拉取数据", at: "09:00", days: ["mon"], delivery: "silent-run", vault: "/tmp/lumir-visual-synthetic", executor: "script", script: s },
  };
}
function confirmPayload(s: Record<string, unknown>): Record<string, unknown> {
  return {
    id: "ap-script-confirm", tool: "cron_task_confirm_script", reason: { kind: "cron_change" },
    cron_task: { op: "confirm_script", id: "拉取数据", vault: "/tmp/lumir-visual-synthetic", executor: "script", script: s },
  };
}

async function stubHarnessApproval(page: Page, payload: Record<string, unknown>): Promise<void> {
  await page.addInitScript((pending: Record<string, unknown>) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const invoke = internals.invoke as (cmd: string, args: unknown) => unknown;
    w.__approvals = [] as unknown[];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") {
        return JSON.stringify({ messages: [], usage: { ctx_pct: 0, cache_pct_session: 0 }, pending_approvals: [pending], warn_ctx_pct: 85, in_flight: true });
      }
      if (cmd === "harness_approve") {
        w.__approvals.push({ request_id: args.request_id, approved: args.approved });
        return null;
      }
      if (cmd === "harness_send" || cmd === "harness_abort" || cmd === "harness_new_session") return null;
      return invoke(cmd, args);
    };
  }, payload);
}

async function openCard(page: Page, language: "zh" | "en", payload: Record<string, unknown>): Promise<Locator> {
  await stubTauri(page, VAULT, { language });
  await stubHarnessApproval(page, payload);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  const card = page.locator(".lumir-hp-approval");
  await expect(card).toBeVisible();
  return card;
}
async function shot(locator: Locator, name: string): Promise<void> {
  if (SHOTS) await locator.screenshot({ path: `${SHOTS}/${name}` });
}
async function approvals(page: Page): Promise<unknown[]> {
  return page.evaluate(() => (window as any).__approvals as unknown[]);
}
async function noOverflow(locator: Locator, label: string): Promise<void> {
  const fits = await locator.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  expect(fits, `${label} 无横向溢出`).toBe(true);
}

test("不受限网络：醒目风险在按钮之前，主机只作用途声明；只有采纳 / 拒绝", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  await expect(card.locator(".lumir-hp-approval-basis")).toHaveText("定时任务变更：批准的是能力清单；确认后运行期不再逐次询问");
  const risk = card.locator(".lumir-hp-script-risk");
  await expect(risk).toBeVisible();
  await expect(risk).toContainText("网络不受限制：脚本可访问任意主机");
  await expect(risk).toContainText("外发风险");
  await expect(risk.locator(".lumir-hp-script-hosts")).toHaveText("声明的用途主机（仅说明用途，不是白名单，运行时不限制）：api.example.com");
  // 风险说明不是只显示声明的网站：主机行之外必须同时在场「任意主机」与「外发风险」两句。
  await expect(card.locator(".lumir-hp-script-net")).toHaveCount(0);
  const cap = card.locator(".lumir-hp-script-cap").first();
  await expect(cap).toContainText("inbox");
  await expect(cap).toContainText("运行时强制");
  // 风险在采纳按钮之前（不必滚过脚本全文才看得到）。
  const order = await card.evaluate((el) => {
    const r = el.querySelector(".lumir-hp-script-risk")!;
    const b = el.querySelector("button[data-act=approve]")!;
    const body = el.querySelector(".lumir-hp-script-body")!;
    return [r.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING, r.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING];
  });
  expect(order.every((bit) => bit !== 0), "风险在全文与按钮之前").toBe(true);
  await expect(card.locator("button")).toHaveCount(2);
  await expect(card.locator("button[data-act=approve]")).toBeEnabled();
  await expect(card.locator(".lumir-hp-script-disclaimer")).toHaveText("仅供理解，不是保证");
  await expect(card.locator(".lumir-hp-script-hit")).toHaveText(["第 3 行：curl -s https://api.example.com/feed", "第 4 行：rm -rf inbox/tmp"]);
  await expect(card.locator(".lumir-hp-script-subject")).toHaveAttribute("data-kind", "new");
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("拉取数据 09:00 fetch-feed.sh · 联网不受限");
  await shot(card, "zh-unrestricted-create.png");
});

test("脚本全文默认折叠，可展开回看完整正文", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  const details = card.locator(".lumir-hp-script-body");
  await expect(details).not.toHaveAttribute("open", "");
  await expect(card.locator(".lumir-hp-script-pre")).toBeHidden();
  await card.locator(".lumir-hp-script-summary").click();
  await expect(card.locator(".lumir-hp-script-pre")).toBeVisible();
  await expect(card.locator(".lumir-hp-script-pre")).toHaveText(BODY);
  await shot(card, "zh-body-expanded.png");
});

test("离线：网络关闭标注强制，无风险块、行内无联网后缀", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script({ net_hosts: [], network: "offline", scan: { status: "ok", hits: [] } })));
  await expect(card.locator(".lumir-hp-script-net")).toHaveText("网络关闭（运行时强制）");
  await expect(card.locator(".lumir-hp-script-risk")).toHaveCount(0);
  await expect(card.locator(".lumir-hp-script-scan-note")).toHaveText("未发现敏感命令");
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("拉取数据 09:00 fetch-feed.sh");
  await shot(card, "zh-offline-create.png");
});

test("重新确认：离线 → 不受限出站以网络能力为批准对象，不是新增主机（en）", async ({ page }) => {
  const card = await openCard(page, "en", confirmPayload(script({ change: { kind: "expand", added_write_dirs: ["out"], network_from: "offline", network_to: "outbound_unrestricted" } })));
  const subject = card.locator(".lumir-hp-script-subject");
  await expect(subject).toHaveAttribute("data-kind", "expand");
  await expect(subject).toContainText("Added capabilities");
  await expect(subject).toContainText("New writable folders: out");
  await expect(subject).toContainText("Network: offline → unrestricted outbound (any host, exfiltration risk)");
  await expect(subject).not.toContainText("api.example.com");
  await expect(card.locator(".lumir-hp-script-risk")).toContainText("Network unrestricted: the script can reach any host");
  await shot(card, "en-confirm-expand.png");
});

test("重新确认：能力不变 ⇒ 批准对象是内容变更", async ({ page }) => {
  const card = await openCard(page, "zh", confirmPayload(script({ change: { kind: "content", added_write_dirs: [], network_from: "outbound_unrestricted", network_to: "outbound_unrestricted" } })));
  await expect(card.locator(".lumir-hp-script-subject")).toContainText("内容变更（能力清单不变）");
  await expect(card.locator("button[data-act=approve]")).toBeEnabled();
});

test("扫描失败仅提示，不阻断采纳", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script({ scan: { status: "failed" } })));
  await expect(card.locator(".lumir-hp-script-scan-note")).toContainText("扫描失败");
  await card.locator("button[data-act=approve]").click();
  expect(await approvals(page)).toEqual([{ request_id: "ap-script", approved: true }]);
});

for (const [label, over] of [
  ["缺 network", { network: undefined }],
  ["network 与主机矛盾", { network: "offline" }],
  ["缺正文", { body: undefined }],
  ["缺可写目录", { write_dirs: undefined }],
] as const) {
  test(`预览${label}：采纳禁用、点击不发、只能拒绝，网络按不受限呈现`, async ({ page }) => {
    const card = await openCard(page, "zh", createPayload(script(over as Record<string, unknown>)));
    await expect(card.locator(".lumir-hp-script-invalid")).toHaveText("批准信息不完整或互相矛盾，不能采纳，只能拒绝");
    await expect(card.locator(".lumir-hp-script-risk")).toBeVisible();
    const approve = card.locator("button[data-act=approve]");
    await expect(approve).toBeDisabled();
    await approve.click({ force: true });
    expect(await approvals(page)).toEqual([]);
    await card.locator("button[data-act=reject]").click();
    expect(await approvals(page)).toEqual([{ request_id: "ap-script", approved: false }]);
    if (label === "缺 network") await shot(page.locator(".lumir-hp-pend, .lumir-hp-termwrap").first(), "zh-invalid-rejected.png");
  });
}

test("窄窗口 700 / 560：整卡、能力项、风险块与全文无横向溢出", async ({ page }) => {
  const longDir = "very/long/synthetic/folder/name/without/spaces/that/should/wrap/anywhere";
  const card = await openCard(page, "zh", createPayload(script({ write_dirs: [longDir], body: BODY + "\n" + "x".repeat(400) })));
  await card.locator(".lumir-hp-script-summary").click();
  for (const width of [700, 560]) {
    await page.setViewportSize({ width, height: 900 });
    await noOverflow(card, `${width} 整卡`);
    await noOverflow(card.locator(".lumir-hp-script-cap").first(), `${width} 能力项`);
    await noOverflow(card.locator(".lumir-hp-script-risk"), `${width} 风险块`);
    await noOverflow(card.locator(".lumir-hp-script-pre"), `${width} 全文`);
    await noOverflow(card.locator(".lumir-hp-approval-actions"), `${width} 按钮`);
    await expect(card.locator(".lumir-hp-script-pre")).toContainText("SCRIPT-TAIL-MARKER");
  }
  await shot(card, "zh-narrow-560.png");
});

test("采纳后收敛为终态行：详情默认折叠，展开后能力清单在、全文仍折叠", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  await card.locator(".lumir-hp-script-summary").click();
  await card.locator("button[data-act=approve]").click();
  await expect(page.locator(".lumir-hp-approval")).toHaveCount(0);
  const row = page.locator(".lumir-hp-termwrap > .lumir-hp-tool-row[role=button]");
  await expect(row).toHaveClass(/is-done/);
  const body = page.locator(".lumir-hp-term-body");
  await expect(body).toBeHidden();
  await row.click();
  await expect(body).toBeVisible();
  await expect(body.locator(".lumir-hp-script-risk")).toBeVisible();
  await expect(body.locator(".lumir-hp-script-body")).not.toHaveAttribute("open", "");
  await shot(page.locator(".lumir-hp-termwrap").first(), "zh-settled-expanded.png");
});

test("语言切换：卡内文案重取、全文展开态保留", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  await card.locator(".lumir-hp-script-summary").click();
  await page.keyboard.press("Meta+Shift+L");
  await expect(card.locator(".lumir-hp-script-risk-main")).toHaveText("Network unrestricted: the script can reach any host");
  await expect(card.locator(".lumir-hp-script-body")).toHaveAttribute("open", "");
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("拉取数据 09:00 fetch-feed.sh · network unrestricted");
});
