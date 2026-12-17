import { expect, test, type Locator, type Page } from "@playwright/test";
import { standardProviders } from "./provider-config";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { horizontalGap, readHits, readMessageTextRects, readRect, rectsOverlap } from "./harness-action-targets-nov27.fixture";
// Guards: openspec:harness/消息底部操作行
// Guards: openspec:harness/消息呈现
// Guards: openspec:harness/复制消息
// Guards: openspec:harness/撤回最近一条用户消息
// Guards: openspec:harness/Harness 次级动作的视觉与指针命中区
//
// change move-harness-message-actions-dec16 的浏览器结构 / 几何 / 显隐 / 键盘可达判据。
// 为什么不并入 harness-action-targets-nov27.spec.ts 或 m351：本文件需要「两轮快照 + 流式 /
// 终态事件注入 + Tab 序」的独立 fixture（那份 fixture 的消息快照没有 ts、且不带 in-flight
// 事件切换），判据面（操作行内容 / 最新一轮显隐 / 终态时机）也不同。
//
// 断言只读 DOM / getComputedStyle / getBoundingClientRect / elementFromPoint，零像素基线。

const ROOT = "/tmp/lumir-message-action-row-dec16";
const DOC = "# 操作行笔记\n\n第一段，给面板一个视口口径。\n";
const VAULT: VaultFixture = {
  entries: [{ path: "action-row.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "action-row.md": DOC },
  links: {},
  root: ROOT,
  vault_id: "message-action-row",
};

const NOW_S = Math.floor(Date.now() / 1000);
const MESSAGES = [
  { role: "user", text: "FIRST-ROUND-Q", ts: NOW_S - 300 },
  { role: "assistant", text: "FIRST-ROUND-A", ts: NOW_S - 290 },
  { role: "user", text: "SECOND-ROUND-Q", ts: NOW_S - 120 },
  { role: "assistant", text: "SECOND-ROUND-A", ts: NOW_S - 110 },
];

async function openPanel(page: Page, messages: Array<Record<string, unknown>> = MESSAGES): Promise<void> {
  await stubTauri(page, {
    ...VAULT,
    config: { theme: "light", language: "zh", font_size: 15 },
  });
  await page.addInitScript(
    ({ providers, snapshot }) => {
      const w = window as unknown as Record<string, any>;
      const internals = w.__TAURI_INTERNALS__;
      const origInvoke = internals.invoke;
      w.__copied = [] as string[];
      w.__harnessEventHandlerIds = [] as number[];
      w.__busy = false;
      internals.invoke = async (cmd: string, args: any) => {
        if (cmd === "harness_state") {
          return JSON.stringify({ ...snapshot, in_flight: w.__busy });
        }
        if (cmd === "harness_send" || cmd === "harness_abort") return null;
        if (cmd === "harness_draft_get" || cmd === "harness_draft_put") return null;
        if (cmd === "plugin:event|listen" && args.event === "harness:event") {
          w.__harnessEventHandlerIds.push(args.handler ?? 0);
        }
        const result = await origInvoke(cmd, args);
        if (cmd === "config_get" && result?.config) {
          result.config.harness = {
            provider: "mock",
            providers,
            permissions: { allow: [], deny: [] },
            loop_max: 8,
            warn_ctx_pct: 85,
            auto_compact: true,
          };
        }
        return result;
      };
      Object.assign(navigator.clipboard, {
        writeText: (text: string) => {
          w.__copied.push(text);
          return Promise.resolve();
        },
      });
      w.__fireHarnessEvent = (payload: unknown) => {
        const type = (payload as { type?: string }).type;
        if (type === "auto_turn_started") w.__busy = true;
        if (type === "done" || type === "aborted" || type === "error") w.__busy = false;
        for (const id of w.__harnessEventHandlerIds) {
          internals.runCallback(id, { event: "harness:event", id, payload });
        }
      };
    },
    {
      providers: standardProviders(),
      snapshot: {
        messages,
        usage: { ctx_pct: 0, cache_pct_session: 0 },
        pending_approval: null,
        warn_ctx_pct: 85,
        withdrawable: true,
        session_token: 11,
      },
    },
  );
  await page.goto("/");
  await page.locator('.ft-row[title="action-row.md"]').click();
  await expect(page.locator(".cm-content").first()).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await expect(page.locator(".lumir-hp-msg")).toHaveCount(messages.length);
}

async function fire(page: Page, payload: Record<string, unknown>): Promise<void> {
  await page.evaluate(
    ([event, vault]) => {
      (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent({
        vault,
        session_token: 11,
        ...(event as Record<string, unknown>),
      });
    },
    [payload, ROOT] as const,
  );
}

interface RowReading {
  opacity: number;
  pointerEvents: string;
  height: number;
}

async function readRow(locator: Locator): Promise<RowReading> {
  return locator.evaluate((el) => {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return { opacity: Number(s.opacity), pointerEvents: s.pointerEvents, height: r.height };
  });
}

async function readMessageGeometry(page: Page): Promise<number[][]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll(".lumir-hp-msg")).map((el) => {
      const r = el.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 100) / 100);
    }),
  );
}

async function waitOpacity(locator: Locator, value: number): Promise<void> {
  await expect
    .poll(async () => (await readRow(locator)).opacity, { timeout: 2000 })
    .toBe(value);
}

/** 操作行里直接子节点的 class 序（忽略终态标注以外的其它结构）。 */
function actionChildClasses(page: Page): Promise<string[][]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll(".lumir-hp-msg")).map((el) => {
      const actions = el.querySelector(":scope > .lumir-hp-msg-actions");
      return actions === null ? [] : Array.from(actions.children).map((k) => k.className);
    }),
  );
}

test("操作行结构：底部一行按消息类型给时间 + 复制 (+ 撤回)，who 行只留角色", async ({ page }) => {
  await openPanel(page);

  // 顶部 who 行不再带时间；每个消息的 who 只有角色名。
  await expect(page.locator(".lumir-hp-who .lumir-hp-when")).toHaveCount(0);
  await expect(page.locator(".lumir-hp-who")).toHaveCount(4);
  const roles = await page
    .locator(".lumir-hp-who .lumir-hp-role")
    .allTextContents();
  expect(roles).toEqual(["你", "Agent", "你", "Agent"]);

  // 每条消息：操作行是直接子节点且是最后一个子节点（消息底部）；内容按类型区分。
  const structure = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".lumir-hp-msg")).map((el) => {
      const actions = el.querySelector(":scope > .lumir-hp-msg-actions");
      const when = actions?.querySelector(":scope > .lumir-hp-when");
      return {
        isUser: el.classList.contains("lumir-hp-msg-user"),
        lastChildIsActions: actions !== null && el.lastElementChild === actions,
        actionsCount: el.querySelectorAll(":scope > .lumir-hp-msg-actions").length,
        whenText: when?.textContent ?? null,
        whenTs: when?.getAttribute("data-ts") ?? null,
        whenForm: when?.getAttribute("data-when-form") ?? null,
        copies: actions?.querySelectorAll(":scope > .lumir-hp-copy").length ?? 0,
        withdraws: actions?.querySelectorAll(":scope > .lumir-hp-withdraw").length ?? 0,
      };
    }),
  );
  for (const item of structure) {
    expect(item.lastChildIsActions, JSON.stringify(item)).toBe(true);
    expect(item.actionsCount).toBe(1);
    expect(item.whenForm).toBe("restored");
    expect(item.whenText).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(item.whenText, "操作行时间不再带「角色 · 时间」的间隔号前缀").not.toMatch(/·/);
  }
  expect(structure.map((s) => s.copies)).toEqual([1, 1, 1, 1]);
  expect(structure.map((s) => s.withdraws)).toEqual([0, 0, 1, 0]);
  expect(structure[0]?.whenTs).toBe(String((NOW_S - 300) * 1000));

  // 顺序：时间 → 复制 → 撤回（最后一条用户消息）/ 时间 → 复制（assistant 与更早用户消息）。
  const classes = await actionChildClasses(page);
  expect(classes).toEqual([
    ["lumir-hp-when", "lumir-hp-copy"],
    ["lumir-hp-when", "lumir-hp-copy"],
    ["lumir-hp-when", "lumir-hp-copy", "lumir-hp-withdraw"],
    ["lumir-hp-when", "lumir-hp-copy"],
  ]);

  // 最新一轮 = 最后一条用户消息及其后的 assistant 消息。
  await expect(page.locator(".lumir-hp-msg.is-latest-round")).toHaveCount(2);
  const latestTexts = await page.locator(".lumir-hp-msg.is-latest-round").allTextContents();
  expect(latestTexts[0]).toContain("SECOND-ROUND-Q");
  expect(latestTexts[1]).toContain("SECOND-ROUND-A");
});

test("显隐：最新一轮常驻；更早消息默认 opacity 0 占高，hover 或键盘 Tab 聚焦才显形且零布局位移", async ({ page }) => {
  await openPanel(page);

  const msgs = page.locator(".lumir-hp-msg");
  const first = msgs.nth(0);
  const second = msgs.nth(1);
  const latestUser = msgs.nth(2);
  const latestAssistant = msgs.nth(3);
  const firstRow = first.locator(".lumir-hp-msg-actions");
  const secondRow = second.locator(".lumir-hp-msg-actions");
  const latestUserRow = latestUser.locator(".lumir-hp-msg-actions");
  const latestAssistantRow = latestAssistant.locator(".lumir-hp-msg-actions");

  // 最新一轮常驻：opacity 1、可命中。
  expect(await readRow(latestUserRow)).toMatchObject({ opacity: 1, pointerEvents: "auto" });
  expect(await readRow(latestAssistantRow)).toMatchObject({ opacity: 1, pointerEvents: "auto" });
  // 更早消息：默认隐藏但仍占高（预留 28px 操作行，不塌陷）。
  const hiddenFirst = await readRow(firstRow);
  const hiddenSecond = await readRow(secondRow);
  expect(hiddenFirst.opacity).toBe(0);
  expect(hiddenFirst.pointerEvents).toBe("none");
  expect(hiddenSecond.opacity).toBe(0);
  expect(hiddenSecond.pointerEvents).toBe("none");
  expect(hiddenFirst.height).toBeGreaterThanOrEqual(28);

  // 隐藏态不截获指针：正对隐藏的复制钮中心 elementFromPoint 也不得命中操作行里的按钮。
  const hiddenHit = await firstRow.evaluate((el) => {
    const btn = el.querySelector(":scope > .lumir-hp-copy") as HTMLElement;
    const r = btn.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit === null ? "null" : hit.closest(".lumir-hp-copy, .lumir-hp-withdraw") === null ? "not-a-button" : "button";
  });
  expect(hiddenHit).toBe("not-a-button");

  const geometryBefore = await readMessageGeometry(page);

  // hover 更早消息 → 其操作行显形；移开 → 回到隐藏。
  await page.mouse.move(3, 3);
  await first.hover();
  await waitOpacity(firstRow, 1);
  expect((await readRow(firstRow)).pointerEvents).toBe("auto");
  expect(await readMessageGeometry(page), "hover 显形不得改变任何消息几何").toEqual(geometryBefore);
  await page.mouse.move(3, 3);
  await waitOpacity(firstRow, 0);

  // 键盘：隐藏态不得把按钮移出 Tab 序。自然 tabIndex 为 0；focus() 成功即 :focus-within 显形；
  // 从它按 Tab 前进、再 Shift+Tab 返回必须仍是它（在真实的 Tab 序列里，没有被跳过）。
  const olderCopy = first.locator(".lumir-hp-copy");
  expect(await olderCopy.evaluate((el) => (el as HTMLButtonElement).tabIndex)).toBe(0);
  await olderCopy.evaluate((el) => {
    el.dataset.focusProbe = "1";
  });
  await olderCopy.focus();
  await waitOpacity(firstRow, 1);
  expect(await readMessageGeometry(page), "键盘聚焦显形不得改变任何消息几何").toEqual(geometryBefore);
  const focusedOnCopy = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return {
      isCopy: el?.classList.contains("lumir-hp-copy") ?? false,
      isProbe: el?.dataset.focusProbe === "1",
    };
  });
  expect(focusedOnCopy).toEqual({ isCopy: true, isProbe: true });
  await page.keyboard.press("Tab");
  const movedOn = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return { isCopy: el?.classList.contains("lumir-hp-copy") ?? false, isProbe: el?.dataset.focusProbe === "1" };
  });
  expect(movedOn.isCopy, "从复制钮按 Tab 应移向下一个可聚焦控件").toBe(true);
  expect(movedOn.isProbe, "Tab 应离开当前复制钮").toBe(false);
  await page.keyboard.press("Shift+Tab");
  const backOn = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return { isCopy: el?.classList.contains("lumir-hp-copy") ?? false, isProbe: el?.dataset.focusProbe === "1" };
  });
  expect(backOn, "Shift+Tab 必须回到隐藏态更早消息的复制钮（在 Tab 序内，未被 visibility:hidden 跳过）").toEqual({
    isCopy: true,
    isProbe: true,
  });
  await waitOpacity(firstRow, 1);
  const focused = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return {
      isCopy: el?.classList.contains("lumir-hp-copy") ?? false,
      rowOpacity: el === null ? null : Number(getComputedStyle(el.closest(".lumir-hp-msg")!.querySelector(":scope > .lumir-hp-msg-actions")!).opacity),
    };
  });
  expect(focused.isCopy).toBe(true);
  expect(focused.rowOpacity).toBe(1);
});

test("流式期间不渲染该轮操作行；done / aborted / error 终态才出现", async ({ page }) => {
  await openPanel(page);
  const assistants = page.locator(".lumir-hp-msg-assistant");
  await expect(assistants).toHaveCount(2);

  // ── done：流式中有正文但无操作行；终态出现带时间 + 复制的操作行（时间 = 刚刚）──
  await fire(page, { type: "auto_turn_started" });
  await fire(page, { type: "text_chunk", text: "STREAM-DONE-BODY" });
  await expect(assistants).toHaveCount(3);
  const doneMsg = assistants.nth(2);
  await expect(doneMsg).toContainText("STREAM-DONE-BODY");
  await expect(doneMsg.locator(".lumir-hp-msg-actions")).toHaveCount(0);
  await expect(doneMsg.locator(".lumir-hp-who .lumir-hp-when")).toHaveCount(0);
  await fire(page, { type: "done" });
  await expect(doneMsg.locator(".lumir-hp-msg-actions")).toHaveCount(1);
  await expect(doneMsg.locator(".lumir-hp-msg-actions > .lumir-hp-when")).toHaveText(/^\d{2}-\d{2} \d{2}:\d{2}$/);
  await expect(doneMsg.locator(".lumir-hp-msg-actions > .lumir-hp-copy")).toHaveCount(1);
  await expect(doneMsg.locator(".lumir-hp-msg-actions > .lumir-hp-withdraw")).toHaveCount(0);

  // ── aborted：半截正文保留，「已停止」并入同一操作行（与 when 同一行容器）──
  await fire(page, { type: "auto_turn_started" });
  await fire(page, { type: "text_chunk", text: "STREAM-ABORTED-BODY" });
  await expect(assistants).toHaveCount(4);
  const abortedMsg = assistants.nth(3);
  await fire(page, { type: "aborted" });
  await expect(abortedMsg).toContainText("STREAM-ABORTED-BODY");
  const abortedActions = abortedMsg.locator(".lumir-hp-msg-actions");
  await expect(abortedActions).toHaveCount(1);
  await expect(abortedActions.locator(".lumir-hp-stopped")).toHaveText("已停止");
  // 标注只能在操作行内：消息根下不得再有直接子节点的独立标注行。
  expect(await abortedMsg.evaluate((el) => el.querySelectorAll(":scope > .lumir-hp-stopped").length)).toBe(0);
  expect(
    await abortedMsg.evaluate((el) => {
      const actions = el.querySelector(":scope > .lumir-hp-msg-actions")!;
      return [
        actions.querySelector(":scope > .lumir-hp-when") !== null,
        actions.querySelector(":scope > .lumir-hp-stopped") !== null,
        actions.querySelector(":scope > .lumir-hp-copy") !== null,
      ];
    }),
  ).toEqual([true, true, true]);

  // aborted 无产出：补一条 assistant 标记消息，仍带时间 + 「已停止」操作行。
  await fire(page, { type: "auto_turn_started" });
  await fire(page, { type: "aborted" });
  await expect(assistants).toHaveCount(5);
  const marker = assistants.nth(4);
  await expect(marker.locator(".lumir-hp-msg-actions > .lumir-hp-when")).toHaveCount(1);
  await expect(marker.locator(".lumir-hp-msg-actions > .lumir-hp-stopped")).toHaveText("已停止");

  // ── error：半截正文 + 「未完成」并入同一操作行 ──
  await fire(page, { type: "auto_turn_started" });
  await fire(page, { type: "text_chunk", text: "STREAM-ERROR-BODY" });
  await expect(assistants).toHaveCount(6);
  const errorMsg = assistants.nth(5);
  await fire(page, { type: "error", code: "harness_network_failed", message: "合成网络失败" });
  await expect(errorMsg).toContainText("STREAM-ERROR-BODY");
  await expect(errorMsg.locator(".lumir-hp-msg-actions > .lumir-hp-incomplete")).toHaveText("未完成");
  expect(await errorMsg.evaluate((el) => el.querySelectorAll(":scope > .lumir-hp-incomplete").length)).toBe(0);
});

test("只调工具、没有正文的一轮：终态仍有带时间的操作行，且不渲染复制钮", async ({ page }) => {
  await openPanel(page);
  const assistants = page.locator(".lumir-hp-msg-assistant");
  await fire(page, { type: "auto_turn_started" });
  await fire(page, { type: "tool_call", name: "vault_read", status: "started", summary: '{"path":"action-row.md"}' });
  await fire(page, { type: "tool_call", name: "vault_read", status: "done", summary: '{"path":"action-row.md"}' });
  await expect(assistants).toHaveCount(3);
  const msg = assistants.nth(2);
  await expect(msg.locator(".lumir-hp-msg-actions")).toHaveCount(0);
  await fire(page, { type: "done" });
  await expect(msg.locator(".lumir-hp-msg-actions")).toHaveCount(1);
  await expect(msg.locator(".lumir-hp-msg-actions > .lumir-hp-when")).toHaveText(/^\d{2}-\d{2} \d{2}:\d{2}$/);
  await expect(msg.locator(".lumir-hp-msg-actions > .lumir-hp-copy")).toHaveCount(0);
  await expect(msg.locator(".lumir-hp-body")).toHaveCount(0);
  await expect(msg.locator(".lumir-hp-tools")).toHaveCount(1);
});

test("转向标注（快照恢复 status=steer_interrupted）并入操作行同一行", async ({ page }) => {
  await openPanel(page, [
    ...MESSAGES,
    { role: "user", text: "STEER-ROUND-Q", ts: NOW_S - 30 },
    { role: "assistant", text: "STEER-ROUND-A", ts: NOW_S - 20, status: "steer_interrupted" },
  ]);
  const msg = page.locator(".lumir-hp-msg-assistant").last();
  const actions = msg.locator(".lumir-hp-msg-actions");
  await expect(actions).toHaveCount(1);
  await expect(actions.locator(".lumir-hp-steer-interrupted")).toHaveText("已按你的消息转向");
  expect(await msg.evaluate((el) => el.querySelectorAll(":scope > .lumir-hp-steer-interrupted").length)).toBe(0);
  // 同一行：when 与标注同在一个 .lumir-hp-msg-actions 直接子节点集合里。
  const order = await actions.evaluate((el) => Array.from(el.children).map((k) => k.className));
  expect(order[0]).toContain("lumir-hp-when");
  expect(order[1]).toContain("lumir-hp-steer-interrupted");
});

test("最新一轮切换：发出新用户消息后上一轮不再常驻（操作行隐藏但保留高度）", async ({ page }) => {
  await openPanel(page);
  await expect(page.locator(".lumir-hp-msg.is-latest-round")).toHaveCount(2);
  const oldLatestUser = page.locator(".lumir-hp-msg").nth(2);
  const oldLatestRow = oldLatestUser.locator(".lumir-hp-msg-actions");

  await page.locator(".lumir-hp-composer .cm-content").fill("THIRD-ROUND-Q");
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-msg-user")).toHaveCount(3);
  await expect(page.locator(".lumir-hp-msg.is-latest-round")).toHaveCount(1);
  await expect(page.locator(".lumir-hp-msg.is-latest-round")).toContainText("THIRD-ROUND-Q");
  await waitOpacity(oldLatestRow, 0);
  expect((await readRow(oldLatestRow)).height).toBeGreaterThanOrEqual(28);

  // 新一轮的 assistant 回答：流式期无操作行，done 后出现并回到最新一轮。
  await fire(page, { type: "text_chunk", text: "THIRD-ROUND-A" });
  const newest = page.locator(".lumir-hp-msg-assistant").last();
  await expect(newest).toContainText("THIRD-ROUND-A");
  await expect(newest.locator(".lumir-hp-msg-actions")).toHaveCount(0);
  await fire(page, { type: "done" });
  await expect(newest.locator(".lumir-hp-msg-actions")).toHaveCount(1);
  await expect(page.locator(".lumir-hp-msg.is-latest-round")).toHaveCount(2);
  await expect(page.locator(".lumir-hp-msg.is-latest-round").last()).toContainText("THIRD-ROUND-A");
});

test("命中区与布局：复制 / 撤回 28×28 不重叠不盖正文，success 变宽仍不重叠，显隐不改几何", async ({ page }) => {
  await openPanel(page);
  const user = page.locator(".lumir-hp-msg-user").last();
  const assistant = page.locator(".lumir-hp-msg-assistant").last();

  const copy = user.locator(".lumir-hp-msg-actions > .lumir-hp-copy");
  const withdraw = user.locator(".lumir-hp-msg-actions > .lumir-hp-withdraw");
  const assistantCopy = assistant.locator(".lumir-hp-msg-actions > .lumir-hp-copy");

  for (const target of [copy, withdraw, assistantCopy]) {
    const hits = await readHits(target);
    expect(hits.rect.width).toBeCloseTo(28, 1);
    expect(hits.rect.height).toBeCloseTo(28, 1);
    expect(hits.misses).toEqual([]);
  }
  expect(horizontalGap(await readRect(copy), await readRect(withdraw))).toBeGreaterThanOrEqual(2);

  // 操作行新增的时间文本也计入正文文本矩形：动作命中区不得与任何消息文本相交。
  const textRects = await readMessageTextRects(user);
  expect(textRects.length).toBeGreaterThan(0);
  for (const target of [await readRect(copy), await readRect(withdraw)]) {
    for (const text of textRects) expect(rectsOverlap(target, text)).toBe(false);
  }

  const geometry = await readMessageGeometry(page);
  await copy.click();
  await expect(copy).toHaveText("✓ 已复制");
  expect((await readRect(copy)).width).toBeGreaterThan(28);
  expect(horizontalGap(await readRect(copy), await readRect(withdraw))).toBeGreaterThanOrEqual(2);
  expect(await readMessageGeometry(page), "success 文案变宽不得改消息几何").toEqual(geometry);
  await expect(copy).not.toHaveClass(/is-copied/, { timeout: 3000 });
  expect(await readRect(copy)).toMatchObject({ width: 28, height: 28 });

  // 键盘激活：聚焦复制钮后 Enter 触发复制（同一操作行键盘路径）。
  await copy.focus();
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => page.evaluate(() => (window as unknown as { __copied: string[] }).__copied))
    .toContain("SECOND-ROUND-Q");
});

test("横向对齐：时间读数、复制 / 撤回图标与可见底板的垂直中线一致（±1px）", async ({ page }) => {
  await openPanel(page);
  const rows = page.locator(".lumir-hp-msg.is-latest-round > .lumir-hp-msg-actions");
  await expect(rows).toHaveCount(2);
  const readings = await rows.evaluateAll((els) =>
    els.map((row) => {
      const mid = (r: DOMRect): number => r.top + r.height / 2;
      const when = row.querySelector(":scope > .lumir-hp-when")!;
      const range = document.createRange();
      range.selectNodeContents(when);
      const out: Record<string, number> = { when: mid(range.getBoundingClientRect()) };
      for (const sel of [".lumir-hp-copy", ".lumir-hp-withdraw"]) {
        const btn = row.querySelector(`:scope > ${sel}`);
        if (btn === null) continue;
        out[`${sel}-svg`] = mid(btn.querySelector("svg")!.getBoundingClientRect());
        const b = btn.getBoundingClientRect();
        const plate = getComputedStyle(btn, "::before");
        // 底板居中判据：底板（right/bottom 锚定）上下余量相等 => 底板中线 = 命中盒中线。
        const pb = parseFloat(plate.bottom);
        const ph = parseFloat(plate.height);
        out[`${sel}-plate-centered`] = Math.abs(b.height - pb - ph - pb) <= 0.5 ? 1 : 0;
        out[`${sel}-box`] = mid(b);
      }
      return out;
    }),
  );
  for (const r of readings) {
    for (const [k, v] of Object.entries(r)) {
      if (k.endsWith("-plate-centered")) expect(v, k).toBe(1);
      else expect(Math.abs(v - r.when), `${k} 中线 ${v} vs 时间 ${r.when}`).toBeLessThanOrEqual(1);
    }
  }
});
