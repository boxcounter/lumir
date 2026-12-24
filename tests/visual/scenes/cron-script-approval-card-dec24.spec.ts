// Guards: openspec:harness/脚本任务的批准卡呈现

// 脚本任务批准卡（change add-cron-script-executor-dec22 tasks 5.1–5.3 / 5.5）：真实前端渲染下的行为断言。
// 卡上只放紧凑摘要 +「查看并确认」+ 拒绝（窄栏也看得清、不可能在卡上误批准）；完整授权事项（可写 / 可读 /
// 网络风险 / 批准对象 / agent 说明 / 敏感命令 / 折叠全文）在原生模态 <dialog> 宽预览里，采纳只在那里。
// 预览不全时禁止采纳。三宽均验证结构，中文摘要和宽预览另做元素像素对比。
// 设 LUMIR_SCRIPT_CARD_SHOTS=<目录> 时另存整窗截图（不入 git）。
import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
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
    w.__harnessEventHandlerIds = [] as number[];
    w.__fireHarnessEvent = (payload: unknown) => {
      for (const id of w.__harnessEventHandlerIds) internals.runCallback(id, { event: "harness:event", id, payload });
    };
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "plugin:event|listen" && args.event === "harness:event") w.__harnessEventHandlerIds.push(args.handler ?? 0);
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
async function shot(page: Page, name: string): Promise<void> {
  // 截完整可见窗口（不是元素裁切），窄窗下也能看到标题与按钮的真实位置。
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}` });
}
async function approvals(page: Page): Promise<unknown[]> {
  return page.evaluate(() => (window as any).__approvals as unknown[]);
}
async function noOverflow(locator: Locator, label: string): Promise<void> {
  const fits = await locator.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  expect(fits, `${label} 无横向溢出`).toBe(true);
}

const ZH_RISK = "网络不受限制：脚本可访问任意网站";
const ZH_SEND = "脚本可将它能读取的内容发送给任意网站";
const ZH_READ = "本机大部分文件，不只限本库（本库禁止路径、未授权的其他 vault 与 Lumir 配置目录除外）";

async function openDialog(page: Page, card: Locator): Promise<Locator> {
  await card.locator("button[data-act=review]").click();
  const dialog = page.locator("dialog.lumir-hp-script-dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}
async function inViewport(page: Page, locator: Locator, label: string): Promise<void> {
  const box = await locator.boundingBox();
  const vp = page.viewportSize()!;
  expect(box, label).not.toBeNull();
  expect(box!.x >= 0 && box!.y >= 0 && box!.x + box!.width <= vp.width + 1 && box!.y + box!.height <= vp.height + 1, `${label} 完整在可见窗口内`).toBe(true);
}

test("卡上没有采纳钮：紧凑摘要 + 查看并确认 + 拒绝；网络风险在卡上可见", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  const actions = card.locator(".lumir-hp-approval-actions").first();
  await expect(actions.locator("button")).toHaveText(["查看并确认", "拒绝"]);
  await expect(card.locator("button[data-act=approve]")).toBeHidden();
  await expect(card.locator(".lumir-hp-script-compact-net")).toHaveText(ZH_RISK);
  await expect(card.locator(".lumir-hp-script-compact-hint")).toHaveText("采纳前须先查看全部授权事项");
  await expect(card.locator(".lumir-hp-approval-basis")).toHaveText("定时任务变更：批准的是能力清单；确认后运行期不再逐次询问");
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("拉取数据 09:00 fetch-feed.sh · 联网不受限");
});

test("宽预览：授权事项完整（可写 / 可读 / 网络风险 / 域名非限制）、只有采纳 / 拒绝 / 返回", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  const dialog = await openDialog(page, card);
  await expect(dialog.locator(".lumir-hp-script-dialog-title")).toHaveText("确认脚本任务：拉取数据");
  await expect(dialog.locator("[data-cap=write]")).toContainText("inbox");
  await expect(dialog.locator("[data-cap=write]")).toContainText("运行时强制");
  await expect(dialog.locator("[data-cap=read]")).toContainText(ZH_READ);
  await expect(dialog.locator(".lumir-hp-script-risk-main")).toHaveText(ZH_RISK);
  await expect(dialog.locator(".lumir-hp-script-risk-sub")).toHaveText(ZH_SEND);
  await expect(dialog.locator(".lumir-hp-script-hosts")).toHaveText("声明的网站：api.example.com（仅说明用途，不限制访问）");
  await expect(dialog.locator(".lumir-hp-script-disclaimer")).toHaveText("仅供理解，不是保证");
  await expect(dialog.locator(".lumir-hp-script-hit")).toHaveText(["第 3 行：curl -s https://api.example.com/feed", "第 4 行：rm -rf inbox/tmp"]);
  await expect(dialog.locator(".lumir-hp-script-dialog-actions button")).toHaveText(["采纳", "拒绝", "返回"]);
  await expect(dialog.locator("button[data-act=approve]")).toBeEnabled();
});

test("键盘：Enter 打开、初始焦点在返回、Esc 关闭不决策；Space 展开全文；Shift+Tab 到采纳后 Enter 才发出", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  await card.locator("button[data-act=review]").focus();
  await page.keyboard.press("Enter");
  const dialog = page.locator("dialog.lumir-hp-script-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("button[data-act=back]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(await approvals(page)).toEqual([]);
  await expect(card.locator("button[data-act=review]")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await dialog.locator(".lumir-hp-script-summary").focus();
  await expect(dialog.locator(".lumir-hp-script-pre")).toBeHidden();
  await page.keyboard.press("Space");
  await expect(dialog.locator(".lumir-hp-script-pre")).toHaveText(BODY);
  await dialog.locator("button[data-act=back]").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.locator("button[data-act=reject]")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.locator("button[data-act=approve]")).toBeFocused();
  await page.keyboard.press("Enter");
  expect(await approvals(page)).toEqual([{ request_id: "ap-script", approved: true }]);
  await expect(page.locator(".lumir-hp-approval")).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
});

test("离线：卡上与预览都写网络关闭，无风险块、行内无联网后缀", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script({ net_hosts: [], network: "offline", scan: { status: "ok", hits: [] } })));
  await expect(card.locator(".lumir-hp-script-compact-net")).toHaveText("网络关闭");
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("拉取数据 09:00 fetch-feed.sh");
  const dialog = await openDialog(page, card);
  await expect(dialog.locator(".lumir-hp-script-net")).toHaveText("网络关闭（运行时强制）");
  await expect(dialog.locator(".lumir-hp-script-risk")).toHaveCount(0);
  await expect(dialog.locator(".lumir-hp-script-scan-note")).toHaveText("未发现敏感命令");
});

test("重新确认：离线 → 不受限以网络能力为批准对象，不是新增网站（en）", async ({ page }) => {
  const card = await openCard(page, "en", confirmPayload(script({ change: { kind: "expand", added_write_dirs: ["out"], network_from: "offline", network_to: "outbound_unrestricted" } })));
  await expect(card.locator("button[data-act=review]")).toHaveText("Review and approve");
  const dialog = await openDialog(page, card);
  const subject = dialog.locator(".lumir-hp-script-subject");
  await expect(subject).toHaveAttribute("data-kind", "expand");
  await expect(subject).toContainText("New writable folders: out");
  await expect(subject).toContainText("Network: offline → unrestricted (any website; readable content can be sent out)");
  await expect(subject).not.toContainText("api.example.com");
  await expect(dialog.locator(".lumir-hp-script-risk-sub")).toHaveText("The script can send anything it can read to any website");
  await expect(dialog.locator("[data-cap=read]")).toContainText("not only this vault");
});

test("重新确认：能力不变 ⇒ 批准对象是内容变更", async ({ page }) => {
  const card = await openCard(page, "zh", confirmPayload(script({ change: { kind: "content", added_write_dirs: [], network_from: "outbound_unrestricted", network_to: "outbound_unrestricted" } })));
  const dialog = await openDialog(page, card);
  await expect(dialog.locator(".lumir-hp-script-subject")).toContainText("内容变更（能力未扩大）");
});

test("扫描失败仅提示，不阻断采纳", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script({ scan: { status: "failed" } })));
  const dialog = await openDialog(page, card);
  await expect(dialog.locator(".lumir-hp-script-scan-note")).toContainText("扫描失败");
  await dialog.locator("button[data-act=approve]").click();
  expect(await approvals(page)).toEqual([{ request_id: "ap-script", approved: true }]);
});

for (const [label, over] of [
  ["缺 network", { network: undefined }],
  ["network 与主机矛盾", { network: "offline" }],
  ["缺正文", { body: undefined }],
  ["缺可写目录", { write_dirs: undefined }],
] as const) {
  test(`预览${label}：预览里采纳禁用、点击不发，只能拒绝，网络按不受限呈现`, async ({ page }) => {
    const card = await openCard(page, "zh", createPayload(script(over as Record<string, unknown>)));
    await expect(card.locator(".lumir-hp-script-compact-hint")).toHaveText("批准信息不完整或互相矛盾，不能采纳，只能拒绝");
    const dialog = await openDialog(page, card);
    await expect(dialog.locator(".lumir-hp-script-invalid")).toBeVisible();
    await expect(dialog.locator(".lumir-hp-script-risk")).toBeVisible();
    const approve = dialog.locator("button[data-act=approve]");
    await expect(approve).toBeDisabled();
    await approve.click({ force: true });
    expect(await approvals(page)).toEqual([]);
    await dialog.locator("button[data-act=reject]").click();
    expect(await approvals(page)).toEqual([{ request_id: "ap-script", approved: false }]);
  });
}

for (const language of ["zh", "en"] as const) {
  test(`三宽 560 / 700 / 1200（${language}）：卡与预览无横向溢出，授权事项与按钮完整在窗口内`, async ({ page }) => {
    const longDir = "very/long/synthetic/folder/name/without/spaces/that/should/wrap/anywhere";
    const card = await openCard(page, language, createPayload(script({ write_dirs: [longDir], body: BODY + "\n" + "x".repeat(400) })));
    for (const width of [560, 700, 1200]) {
      await page.setViewportSize({ width, height: 800 });
      await noOverflow(card, `${width} 卡`);
      // 卡在 transcript 里，用户会滚到它；滚入后按钮必须完整可见（不被面板裁切）。
      await card.locator("button[data-act=review]").scrollIntoViewIfNeeded();
      await inViewport(page, card.locator("button[data-act=review]"), `${width} 查看并确认`);
      await shot(page, `${language}-${width}-card.png`);
      if (language === "zh" && width === 1200) await expectScreenshot(card, "script-approval-card-1200.png");
      const dialog = await openDialog(page, card);
      await noOverflow(dialog, `${width} 预览`);
      await noOverflow(dialog.locator(".lumir-hp-script-dialog-body"), `${width} 预览正文`);
      await inViewport(page, dialog, `${width} 预览`);
      await inViewport(page, dialog.locator(".lumir-hp-script-dialog-actions"), `${width} 预览按钮`);
      await inViewport(page, dialog.locator(".lumir-hp-script-risk"), `${width} 网络风险`);
      await shot(page, `${language}-${width}-dialog.png`);
      if (language === "zh" && width === 700) await expectScreenshot(dialog, "script-approval-dialog-700.png");
      await dialog.locator(".lumir-hp-script-summary").click();
      await expect(dialog.locator(".lumir-hp-script-pre")).toContainText("SCRIPT-TAIL-MARKER");
      await noOverflow(dialog.locator(".lumir-hp-script-pre"), `${width} 全文`);
      await inViewport(page, dialog.locator(".lumir-hp-script-dialog-actions"), `${width} 展开后按钮`);
      if (width === 560) await shot(page, `${language}-560-dialog-expanded.png`);
      await page.keyboard.press("Escape");
      await dialog.locator(".lumir-hp-script-summary").evaluate((el) => (el.parentElement as HTMLDetailsElement).open = false);
    }
  });
}

test("采纳后收敛为终态行：详情默认折叠，展开后授权事项在、全文仍折叠", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  const dialog = await openDialog(page, card);
  await dialog.locator(".lumir-hp-script-summary").click();
  await dialog.locator("button[data-act=approve]").click();
  await expect(page.locator(".lumir-hp-approval")).toHaveCount(0);
  const row = page.locator(".lumir-hp-termwrap > .lumir-hp-tool-row[role=button]");
  await expect(row).toHaveClass(/is-done/);
  const termBody = page.locator(".lumir-hp-term-body");
  await expect(termBody).toBeHidden();
  await row.click();
  await expect(termBody.locator(".lumir-hp-script-risk")).toBeVisible();
  await expect(termBody.locator("[data-cap=read]")).toBeVisible();
  await expect(termBody.locator(".lumir-hp-script-body")).not.toHaveAttribute("open", "");
  await shot(page, "zh-settled-expanded.png");
});

test("语言切换：卡与预览文案重取、全文展开态保留", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  await page.keyboard.press("Meta+Shift+L");
  await expect(card.locator("button[data-act=review]")).toHaveText("Review and approve");
  await expect(card.locator(".lumir-hp-script-compact-net")).toHaveText("Network unrestricted: the script can reach any website");
  await expect(page.locator(".lumir-hp-tool-args")).toHaveText("拉取数据 09:00 fetch-feed.sh · network unrestricted");
  const dialog = await openDialog(page, card);
  await expect(dialog.locator(".lumir-hp-script-dialog-title")).toHaveText("Approve script task: 拉取数据");
  await expect(dialog.locator("button[data-act=back]")).toHaveText("Back");
});

test("收窄重确认：不受限 → 离线以 content 下发可采纳；反向以 content 下发矛盾、禁止采纳", async ({ page }) => {
  const narrow = confirmPayload(script({ net_hosts: [], network: "offline", change: { kind: "content", added_write_dirs: [], network_from: "outbound_unrestricted", network_to: "offline" } }));
  const card = await openCard(page, "zh", narrow);
  await expect(card.locator(".lumir-hp-script-compact-net")).toHaveText("网络关闭");
  const dialog = await openDialog(page, card);
  await expect(dialog.locator(".lumir-hp-script-invalid")).toHaveCount(0);
  await expect(dialog.locator(".lumir-hp-script-subject")).toContainText("内容变更（能力未扩大）");
  await expect(dialog.locator(".lumir-hp-script-net")).toHaveText("网络关闭（运行时强制）");
  await dialog.locator("button[data-act=approve]").click();
  expect(await approvals(page)).toEqual([{ request_id: "ap-script-confirm", approved: true }]);
});

test("反向：离线 → 不受限 以 content 下发 ⇒ 采纳禁用", async ({ page }) => {
  const widen = confirmPayload(script({ change: { kind: "content", added_write_dirs: [], network_from: "offline", network_to: "outbound_unrestricted" } }));
  const card = await openCard(page, "zh", widen);
  const dialog = await openDialog(page, card);
  await expect(dialog.locator(".lumir-hp-script-invalid")).toBeVisible();
  await expect(dialog.locator("button[data-act=approve]")).toBeDisabled();
  await dialog.locator("button[data-act=approve]").click({ force: true });
  expect(await approvals(page)).toEqual([]);
});

test("预览打开时切语言：全文展开、焦点、滚动位置保留", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 500 });
  const card = await openCard(page, "zh", createPayload(script({ body: BODY + "\n" + "line\n".repeat(80) })));
  const dialog = await openDialog(page, card);
  const summary = dialog.locator(".lumir-hp-script-summary");
  await summary.click();
  await summary.focus();
  const body = dialog.locator(".lumir-hp-script-dialog-body");
  await body.evaluate((el) => { el.scrollTop = 120; });
  const before = await body.evaluate((el) => el.scrollTop);
  expect(before).toBeGreaterThan(0);
  await page.keyboard.press("Meta+Shift+L");
  await expect(dialog.locator(".lumir-hp-script-dialog-title")).toHaveText("Approve script task: 拉取数据");
  await expect(dialog.locator(".lumir-hp-script-body")).toHaveAttribute("open", "");
  await expect(dialog.locator(".lumir-hp-script-summary")).toBeFocused();
  expect(await body.evaluate((el) => el.scrollTop)).toBe(before);
});

test("轮次结束撤卡时关闭预览：无残留模态、页面可交互、未发决策", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  const dialog = await openDialog(page, card);
  await expect(dialog).toBeVisible();
  await page.evaluate(() => (window as any).__fireHarnessEvent({ type: "done" }));
  await expect(page.locator(".lumir-hp-approval")).toHaveCount(0);
  expect(await page.evaluate(() => document.querySelector("dialog:modal") === null)).toBe(true);
  expect(await approvals(page)).toEqual([]);
  await page.locator(".lumir-hp-composer, .lumir-hp-input, textarea").first().click();
});

test("⌃G：只关预览本身，不收起面板、不撤卡、不决策", async ({ page }) => {
  const card = await openCard(page, "zh", createPayload(script()));
  const dialog = await openDialog(page, card);
  await page.keyboard.press("Control+g");
  await expect(dialog).toBeHidden();
  await expect(card).toBeVisible();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  expect(await approvals(page)).toEqual([]);
  // 预览关掉后再按 ⌃G：回到既有归属（不因预览残留而多关一层）。
  await page.keyboard.press("Control+g");
  await expect(card).toBeVisible();
});
