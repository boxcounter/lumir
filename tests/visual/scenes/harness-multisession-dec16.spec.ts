import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
// Guards: openspec:harness/会话列表的后台状态与入口
// Guards: openspec:harness/面板收起与跨 vault 的活动在场
// Guards: openspec:harness/同一 vault 内多会话并行
// Guards: openspec:harness/写冲突检测与重新审批

// change harness-multisession-dec16：会话列表状态读数、入口条、排队说明、冲突块的结构断言。
// 事件经 `__fireHarnessEvent` 注入（带 session_token；视图会话令牌 = 快照的 session_token = 5；后台会话令牌更小（2 / 3），账本里没见过的更大令牌会被当作新会话收养）。
// 设 LUMIR_MULTISESSION_SHOTS=<目录> 时额外落截图（给 Alex 过目；不是基线）。

const DOC = "# 多会话\n\n第一段。\n";
const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

const LIST = [
  { session_id: "live-2", session_token: 2, title: "规范变更梳理", last_activity_ts: 1759912400 },
  { session_id: "s1759912345678-k3x9ab", session_token: 5, title: "当前会话", last_activity_ts: 1759912345 },
  { session_id: "s1759912000000-a1b2c3", first_user_text: "旧会话草稿", last_activity_ts: 1759912000 },
];

async function stubHarness(page: Page): Promise<void> {
  await page.addInitScript((rows) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__harnessEventHandlerIds = [] as number[];
    w.__resumeArgs = [] as string[];
    w.__deleted = [] as string[];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") {
        const switched = w.__holdSwitched && w.__resumeArgs.includes("live-2");
        // 切换会并发读取正文、思考档位和任务。三个调用共享同一个放行点。
        if (switched) {
          w.__switchedSnapshot ??= new Promise<boolean>((resolve) => { w.__resolveSwitched = resolve; });
          if (await w.__switchedSnapshot) throw new Error("合成快照读取失败");
        }
        return JSON.stringify({
          session_token: switched ? 2 : 5,
          messages: switched ? [{ role: "assistant", text: "切入的会话正文", ts: 1759912345 }] : [],
          usage: { ctx_pct: 0, cache_pct_session: 0 },
          pending_approvals: [],
          auto_wake: { chain: 0, max: 3, blocked: null },
          in_flight: false,
          subrun_usage: null,
          live_subruns: [],
          subrun_runs: [],
          plan: [],
          warn_ctx_pct: 85,
        });
      }
      if (cmd === "harness_send" || cmd === "harness_new_session") return null;
      if (cmd === "harness_list_sessions") {
        if (w.__failList === true) throw { code: "harness_session_unreadable", message: "boom" };
        return rows;
      }
      if (cmd === "harness_turn_gate") return { running: 2, queued: 1, limit: 2 };
      if (cmd === "harness_resume_session") {
        w.__resumeArgs.push(args.session_id);
        return { session_id: args.session_id, session_token: 2, restored_items: 0, messages: [], switched: true, withdrawable: false };
      }
      if (cmd === "harness_delete_session") {
        w.__deleted.push(args.session_id);
        return null;
      }
      if (cmd === "plugin:event|listen" && args.event === "harness:event") {
        w.__harnessEventHandlerIds.push(args.handler ?? 0);
      }
      return origInvoke(cmd, args);
    };
    w.__fireHarnessEvent = (payload: any) => {
      for (const id of w.__harnessEventHandlerIds) {
        internals.runCallback(id, { event: "harness:event", id, payload });
      }
    };
  }, LIST);
}

async function fire(page: Page, payload: Record<string, unknown>): Promise<void> {
  await page.evaluate(
    (body) => (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent(body),
    payload,
  );
}

async function openPane(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await stubHarness(page);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  // 其他场景还包含清单读取失败，此处不要求能打开会话列表。
  await page.waitForTimeout(100);
}

async function openBoundPane(page: Page): Promise<void> {
  await openPane(page);
  // 先核实进入快照已绑定当前令牌，再投递带令牌的事件。
  await page.locator(".lumir-hp-session").click();
  await expect(page.locator(".lumir-hp-sesspop-row.is-current .lumir-hp-sesspop-name")).toHaveText("当前会话");
  await page.locator(".lumir-hp-session").click();
}

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.LUMIR_MULTISESSION_SHOTS;
  if (dir === undefined || dir === "") return;
  await page.locator(".lumir-harness").screenshot({ path: `${dir}/${name}.png` });
}

// 当前会话在屏幕上才算查看；同库后台行的未读不随它清算。
for (const terminal of ["done", "error"] as const) {
  for (const background of [false, true]) {
    test(`已读归属：收起后 ${terminal}，重开只读当前会话，后台未读=${background}`, async ({ page }) => {
      await openBoundPane(page);
      const toggle = page.locator(".lumir-hp-toggle");
      await page.locator(".lumir-hp-composer .cm-content").fill("摘要");
      await page.locator(".lumir-hp-send").click();
      await expect(page.locator(".lumir-hp-stop")).toBeVisible();
      await page.keyboard.press("Meta+Shift+A");
      await expect(page.locator(".lumir-harness")).toBeHidden();
      await fire(page, { type: "text_chunk", session_token: 5, text: "本轮内容已显示" });
      await fire(page, { type: terminal, session_token: 5, code: "harness_http_failed", message: "合成失败" });
      await expect(toggle).toHaveAttribute("data-activity", terminal === "done" ? "reply" : "failure");
      if (background) await fire(page, { type: "done", session_token: 2 });
      await toggle.click();
      await expect(page.getByText("本轮内容已显示", { exact: true })).toBeVisible();
      await page.locator(".lumir-hp-session").click();
      const current = page.locator(".lumir-hp-sesspop-row.is-current");
      await expect(current.locator(".lumir-hp-sesspop-st")).toHaveText(terminal === "done" ? "已完成" : "失败");
      await expect(current.locator(".lumir-hp-dot")).toHaveCount(0);
      if (background) {
        const other = page.locator(".lumir-hp-sesspop-row").filter({ hasText: "规范变更梳理" });
        await expect(other.locator(".lumir-hp-sesspop-st")).toHaveText("完成未读");
      }
      await page.locator(".lumir-hp-session").click();
      await page.keyboard.press("Meta+Shift+A");
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute("data-activity", background ? "reply" : "idle");
    });
  }
}

for (const first of ["snapshot", "pane", "reject"] as const) {
  const order = { snapshot: "快照先到", pane: "面板先打开", reject: "快照失败后收到新回复" }[first];
  test(`已读归属：切入未读会话后收起，${order}，只在内容上屏时清除`, async ({ page }) => {
    await openBoundPane(page);
    const toggle = page.locator(".lumir-hp-toggle");
    const sessions = page.locator(".lumir-hp-session");
    await fire(page, { type: "done", session_token: 2 });
    await sessions.click();
    const target = page.locator(".lumir-hp-sesspop-row").filter({ hasText: "规范变更梳理" });
    await expect(target).toHaveClass(/is-unread/);
    await page.evaluate(() => { (window as any).__holdSwitched = true; });
    await target.locator(".lumir-hp-sesspop-item").click();
    await expect.poll(() => page.evaluate(() => typeof (window as any).__resolveSwitched)).toBe("function");
    await page.keyboard.press("Meta+Shift+A");
    await expect(toggle).toBeVisible();
    const release = (reject = false) => page.evaluate((fail) => (window as any).__resolveSwitched(fail), reject);
    if (first !== "pane") await release(first === "reject");
    await expect(toggle).toHaveAttribute("data-activity", "reply");
    await toggle.click();
    if (first === "pane") {
      await sessions.click();
      await expect(target).toHaveClass(/is-current/);
      await expect(target).toHaveClass(/is-unread/);
      await sessions.click();
      await release();
    }
    if (first === "reject") {
      // 读取失败不表示已查看。旧快照失败也不能挡住后续实际到达的新回复。
      await sessions.click();
      await expect(target).toHaveClass(/is-unread/);
      await sessions.click();
      await page.locator(".lumir-hp-composer .cm-content").fill("继续");
      await page.locator(".lumir-hp-send").click();
      await expect(page.locator(".lumir-hp-stop")).toBeVisible();
      await page.keyboard.press("Meta+Shift+A");
      await expect(toggle).toBeVisible();
      await fire(page, { type: "text_chunk", session_token: 2, text: "新一轮回复" });
      await fire(page, { type: "done", session_token: 2 });
      await expect(toggle).toHaveAttribute("data-activity", "reply");
      await toggle.click();
    }
    await expect(page.getByText(first === "reject" ? "新一轮回复" : "切入的会话正文", { exact: true })).toBeVisible();
    await sessions.click();
    await expect(target).toHaveClass(/is-current/);
    await expect(target.locator(".lumir-hp-sesspop-st")).toHaveText("已完成");
    await expect(toggle).toHaveAttribute("data-activity", "idle");
  });
}

const approval = (session: number, id: string): Record<string, unknown> => ({
  type: "approval_request",
  id,
  tool: "vault_delete",
  argv: ["notes/a.md"],
  session_token: session,
});

test("入口条：只数非当前且待批的会话；N 是会话数；当前会话的事件不进入口条", async ({ page }) => {
  await openPane(page);
  const strip = page.locator(".lumir-hp-attn");
  await expect(strip).toBeHidden();
  await fire(page, approval(2, "ap-2a"));
  await fire(page, approval(2, "ap-2b"));
  await expect(strip).toBeVisible();
  await expect(strip.locator("b")).toHaveText("1 个会话等你");
  await expect(strip.locator(".lumir-hp-attn-sub")).toContainText("2 项待批");
  // 后台会话的批准卡不进当前 transcript。
  await expect(page.locator(".lumir-hp-approval")).toHaveCount(0);
  await fire(page, approval(3, "ap-3"));
  await expect(strip.locator("b")).toHaveText("2 个会话等你");
  // 会话 2 完成（终态收口待批）→ 只剩会话 3。
  await fire(page, { type: "done", session_token: 2 });
  await expect(strip.locator("b")).toHaveText("1 个会话等你");
  await shot(page, "attn-strip");
});

test("会话列表：四态读数（形状 + 文字）、当前行 aria-current、历史行无状态节点、顺序不变", async ({ page }) => {
  await openPane(page);
  await fire(page, approval(2, "ap-2a"));
  await page.locator(".lumir-hp-session").click();
  const rows = page.locator(".lumir-hp-sesspop-row");
  await expect(rows).toHaveCount(3);
  // 后端顺序原样：待批的会话 2 排第一是后端给的顺序（最近活动），不是前端置顶。
  await expect(rows.nth(0).locator(".lumir-hp-sesspop-name")).toHaveText("规范变更梳理");
  await expect(rows.nth(0)).toHaveClass(/is-waiting/);
  await expect(rows.nth(0).locator(".lumir-hp-sesspop-st")).toHaveText("待批 1");
  await expect(rows.nth(0).locator(".lumir-hp-sesspop-ic svg")).toHaveCount(1);
  await expect(rows.nth(1)).toHaveClass(/is-current/);
  await expect(rows.nth(1).locator(".lumir-hp-sesspop-item")).toHaveAttribute("aria-current", "true");
  await expect(rows.nth(2).locator(".lumir-hp-sesspop-st")).toBeHidden();
  await shot(page, "list-waiting");
  // 状态变化就地更新（不重排、不重开）：会话 2 完成未读。
  await fire(page, { type: "done", session_token: 2 });
  await expect(rows.nth(0)).toHaveClass(/is-unread/);
  await expect(rows.nth(0).locator(".lumir-hp-sesspop-st")).toHaveText("完成未读");
  await expect(rows.nth(0).locator(".lumir-hp-dot")).toHaveCount(1);
  await fire(page, { type: "error", code: "harness_http_failed", message: "x", session_token: 2 });
  await expect(rows.nth(0)).toHaveClass(/is-failed/);
  await expect(rows.nth(0).locator(".lumir-hp-sesspop-st")).toHaveText("失败");
  await shot(page, "list-failed");
});

test("会话列表：排队中读数 + 并发脚注只在有排队时出现", async ({ page }) => {
  await openPane(page);
  await fire(page, { type: "turn_queued", running: 2, queued: 1, limit: 2, resumed: false, session_token: 2 });
  await page.locator(".lumir-hp-session").click();
  const rows = page.locator(".lumir-hp-sesspop-row");
  await expect(rows.nth(0)).toHaveClass(/is-queued/);
  await expect(rows.nth(0).locator(".lumir-hp-sesspop-st")).toHaveText("排队中 · 限速等待中");
  await expect(page.locator(".lumir-hp-sesspop-cap")).toBeVisible();
  await expect(page.locator(".lumir-hp-sesspop-cap")).toHaveText("同时运行 2 / 上限 2 · 排队 1");
  await shot(page, "list-queued");
});

test("点击驻留行：按令牌换入（live-<令牌>），不走文件恢复；运行中 / 待批 / 当前行拒删", async ({ page }) => {
  await openPane(page);
  await fire(page, approval(2, "ap-2a"));
  await page.locator(".lumir-hp-session").click();
  const rows = page.locator(".lumir-hp-sesspop-row");
  // 待批行的 × 直接提示、不进两步确认、不调后端删除。
  await rows.nth(0).locator(".lumir-hp-sesspop-del").click();
  await expect(page.locator(".lumir-hp-sesspop-confirm-yes")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__deleted)).toEqual([]);
  // 当前行同样拒删。
  await rows.nth(1).locator(".lumir-hp-sesspop-del").click();
  await expect(page.locator(".lumir-hp-sesspop-confirm-yes")).toHaveCount(0);
  // 历史行（无令牌）仍是两步确认。
  await rows.nth(2).locator(".lumir-hp-sesspop-del").click();
  await expect(page.locator(".lumir-hp-sesspop-confirm-yes")).toHaveCount(1);
  await page.locator(".lumir-hp-sesspop-confirm-no").click();
  // 点击驻留行：换入走 live-2。
  await rows.nth(0).locator(".lumir-hp-sesspop-item").click();
  await expect.poll(() => page.evaluate(() => (window as any).__resumeArgs)).toEqual(["live-2"]);
});

test("排队说明与冲突块：视图会话的排队行出现 / 拿到名额后撤掉；冲突块带两个 hash 与副句", async ({ page }) => {
  await openPane(page);
  await page.locator(".lumir-hp-composer .cm-content").fill("整理");
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(1);
  await fire(page, { type: "turn_queued", running: 2, queued: 1, limit: 2, resumed: false, session_token: 5 });
  const note = page.locator(".lumir-hp-queue-note");
  await expect(note).toHaveText("同时运行已达上限 2，本轮限速等待中");
  await shot(page, "queue-note");
  await fire(page, { type: "turn_dequeued", running: 2, queued: 0, limit: 2, session_token: 5 });
  await expect(note).toHaveCount(0);
  await fire(page, { type: "tool_call", name: "vault_read", status: "started", summary: "", call_id: "c1", session_token: 5 });
  await fire(page, {
    type: "tool_call",
    name: "vault_patch",
    status: "done",
    summary: "error·document_conflict",
    call_id: "c2",
    conflict: { read_hash: "3f2a…91c", current_hash: "7bd4…20e" },
    session_token: 5,
  });
  const conflict = page.locator(".lumir-hp-conflict");
  await expect(conflict).toHaveCount(1);
  await expect(conflict).toContainText("写入被拒 · 文件已被外部修改");
  await expect(conflict).toContainText("document_conflict");
  await expect(conflict).toContainText("3f2a…91c");
  await expect(conflict).toContainText("7bd4…20e");
  await expect(conflict).toContainText("未写入任何内容");
  await shot(page, "conflict-block");
});

test("评审必修 1：收养窗口外账本里没见过的更大令牌不改写视图会话（也不渲染进视图）", async ({ page }) => {
  await openPane(page);
  // 视图会话令牌 = 5；令牌 9 从未见过、窗口外：按后台会话处理。
  await fire(page, { type: "error", code: "harness_http_failed", message: "后台会话 9 的失败", session_token: 9 });
  await expect(page.locator(".lumir-hp-error")).toHaveCount(0);
  // 视图会话自己的事件仍然渲染（令牌没被 9 劫持）：先发一条再收视图会话 5 的错误。
  await page.locator(".lumir-hp-composer .cm-content").fill("整理");
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(1);
  await fire(page, { type: "error", code: "harness_http_failed", message: "视图会话 5 的失败", session_token: 5 });
  await expect(page.locator(".lumir-hp-error")).toHaveCount(1);
  // 视图已有令牌时发送不开收养窗口：发送之后令牌 9 仍是后台会话，不渲染、不劫持视图。
  await fire(page, { type: "error", code: "harness_http_failed", message: "后台会话 9 再次失败", session_token: 9 });
  await expect(page.locator(".lumir-hp-error")).toHaveCount(1);
  await fire(page, { type: "text_chunk", text: "来自 9 的正文", session_token: 9 });
  await expect(page.locator(".lumir-hp-transcript")).not.toContainText("来自 9 的正文");
});

test("驻留清单对账失败不静默：留一条诊断，面板照常可用", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "warning") warnings.push(message.text());
  });
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__failList = true;
  });
  await openPane(page);
  await expect.poll(() => warnings.some((w) => w.includes("驻留会话清单对账失败"))).toBe(true);
  await expect(page.locator(".lumir-harness")).toBeVisible();
});

test("评审必修 1b：窗口内（空槽首发 / 新会话后发送）未见过的更大令牌被收养", async ({ page }) => {
  await openPane(page);
  await page.locator(".lumir-hp-seg-new").click();
  await page.locator(".lumir-hp-composer .cm-content").fill("新会话首条");
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(1);
  await fire(page, { type: "error", code: "harness_http_failed", message: "新会话 9", session_token: 9 });
  await expect(page.locator(".lumir-hp-error")).toHaveCount(1);
});

test("A 待批时点新会话：A 转后台，入口条随即出现（视图令牌变化也要重画）", async ({ page }) => {
  await openPane(page);
  await page.locator(".lumir-hp-composer .cm-content").fill("整理");
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(1);
  await fire(page, approval(5, "ap-view"));
  await expect(page.locator(".lumir-hp-attn")).toBeHidden(); // 视图会话自己的待批不进入口条
  await page.locator(".lumir-hp-seg-new").click();
  await expect(page.locator(".lumir-hp-attn")).toBeVisible();
  await expect(page.locator(".lumir-hp-attn b")).toHaveText("1 个会话等你");
  await shot(page, "attn-after-new-session");
});
