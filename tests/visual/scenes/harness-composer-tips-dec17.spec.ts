import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { providerEntry } from "./provider-config";
import { COPY } from "../../../src/copy-data";
// Guards: openspec:harness/对话面板
// Guards: openspec:harness/上下文注入与可见性
// Guards: openspec:harness/工具调用呈现
// Guards: openspec:harness/一轮回复的单一 Agent 消息块与时间顺序
// Guards: openspec:harness/Harness composer、空态与运行提示排版
// Guards: openspec:harness/Harness 空态 tips 与显式新建会话焦点
// Guards: openspec:pane-layout/无标签文档 pane 的空工作区

// change harness-composer-and-tips-dec17：输入框 40% 自适应 + 80% 展开、上下文标签进底栏、工具折叠行与
// Thinking 同式、一轮一个 Agent 块（live 与快照恢复同构）、Harness 空态与 content pane 同式的 tips。
// 全部是结构 / 计算属性断言，不含像素基线；每条的反向必红步骤见
// .local/missions/harness-composer-and-tips-dec17/mutations.md。fixture 全部合成。

const DOC = "# 合成笔记\n\n第一段，给上下文标签一个视口口径。\n";
const DOC_TWO = "# 第二份\n\n切换文件后标签必须换读数。\n";
const VAULT: VaultFixture = {
  entries: [
    { path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 },
    { path: "harness-two.md", kind: "file", size: DOC_TWO.length, mtime_ms: 0 },
  ],
  files: { "harness-note.md": DOC, "harness-two.md": DOC_TWO },
  links: {},
};
const PROVIDERS = { mock: providerEntry("mock", { fixture: "f.json" }) };

type PanelMessage = Record<string, unknown>;

async function stubHarness(page: Page, messages: PanelMessage[] = [], inFlight = false): Promise<void> {
  await page.addInitScript((providers) => {
    (window as unknown as Record<string, unknown>).__VISUAL_PROVIDERS = providers;
  }, PROVIDERS);
  await page.addInitScript(({ panelMessages, flight }) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__harnessEventHandlerIds = [];
    w.__sent = [];
    // 可变的后端读数（用例按需改写：模拟后端状态在快照之后推进）。
    w.__panelMessages = panelMessages;
    w.__flight = flight;
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_send") {
        w.__sent.push(args);
        if (w.__rejectSend === true) throw { code: "harness_busy", message: "busy" };
        return null;
      }
      if (cmd === "harness_abort") {
        if (w.__abortNotRunning === true) throw { code: "harness_not_running", message: "no turn" };
        return null;
      }
      if (cmd === "harness_list_sessions") return JSON.stringify([]);
      if (cmd === "harness_state") {
        // 用例可扣住快照回包（模拟「请求已发出、回包迟到」）。
        if (w.__holdState) await w.__holdState;
        return JSON.stringify({
          messages: w.__panelMessages,
          in_flight: w.__flight,
          pending_approvals: [],
          usage: { ctx_pct: 0, cache_pct_session: 0 },
          pending_approval: null,
          warn_ctx_pct: 85,
          thinking: { level: "high", supported: true },
        });
      }
      if (cmd === "plugin:event|listen" && args.event === "harness:event") {
        w.__harnessEventHandlerIds.push(args.handler ?? 0);
      }
      const result = await origInvoke(cmd, args);
      if (cmd === "config_get" && result?.config) {
        result.config.harness = {
          provider: "mock",
          providers: w.__VISUAL_PROVIDERS,
          permissions: { allow: [], deny: [] },
          loop_max: 8,
          warn_ctx_pct: 85,
          auto_compact: true,
        };
      }
      return result;
    };
    w.__fireHarnessEvent = (payload: unknown) => {
      for (const id of w.__harnessEventHandlerIds) {
        internals.runCallback(id, { event: "harness:event", id, payload });
      }
    };
    w.__copied = [];
    Object.assign(navigator.clipboard, {
      writeText: (text: string) => {
        w.__copied.push(text);
        return Promise.resolve();
      },
    });
  }, { panelMessages: messages, flight: inFlight });
}

async function openPanel(page: Page, messages: PanelMessage[] = [], inFlight = false): Promise<void> {
  await stubTauri(page, VAULT);
  await stubHarness(page, messages, inFlight);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content").first()).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
}

const fire = (page: Page, payload: unknown) =>
  page.evaluate(
    (p) => (window as unknown as { __fireHarnessEvent: (x: unknown) => void }).__fireHarnessEvent(p),
    payload,
  );

const harnessHeight = (page: Page) => page.locator(".lumir-harness").evaluate((el) => el.clientHeight);
const composerHeight = (page: Page) =>
  page.locator(".lumir-hp-composer").evaluate((el) => el.getBoundingClientRect().height);

async function typeLines(page: Page, count: number, prefix = "行"): Promise<void> {
  await page.locator(".lumir-hp-composer .cm-content").click();
  for (let i = 0; i < count; i += 1) {
    await page.keyboard.type(`${prefix}${i + 1}`);
    if (i < count - 1) await page.keyboard.press("Shift+Enter");
  }
}

// ── 1.2 composer 自适应高度 ─────────────────────────────────────────────────

test("composer：空 48px；随内容增长至 pane 高度 40% 封顶后盒内滚动；删字回落；pane 高度变化重算", async ({ page }) => {
  await openPanel(page);
  const composer = page.locator(".lumir-hp-composer");
  expect(Math.abs((await composerHeight(page)) - 48)).toBeLessThanOrEqual(1);

  const h = await harnessHeight(page);
  const cap = h * 0.4;
  await typeLines(page, 2);
  const h2 = await composerHeight(page);
  await typeLines(page, 4);
  const h4 = await composerHeight(page);
  expect(h4, "未超限时高度随内容增加").toBeGreaterThan(h2);
  expect(await composer.evaluate((el) => el.scrollHeight - el.clientHeight), "未超限时无内部纵滚").toBeLessThanOrEqual(1);
  expect(h4).toBeLessThan(cap);

  await typeLines(page, 40);
  const capped = await composerHeight(page);
  expect(Math.abs(capped - cap), "封顶 = harness 高度 40%（±1px）").toBeLessThanOrEqual(1);
  expect(await composer.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  expect(await composer.evaluate((el) => getComputedStyle(el).overflowY)).toBe("auto");

  await page.keyboard.press("Meta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("短");
  expect(Math.abs((await composerHeight(page)) - 48), "删字后回落").toBeLessThanOrEqual(1);

  await typeLines(page, 40);
  await page.setViewportSize({ width: 1200, height: 600 });
  await expect.poll(async () => Math.abs((await composerHeight(page)) - (await harnessHeight(page)) * 0.4)).toBeLessThanOrEqual(1);
});

// ── 1.3 展开钮 ──────────────────────────────────────────────────────────────

test("展开钮：可 Tab 聚焦；点击 → 80% 且 aria-expanded=true；再点回 40% 档；草稿 / 选区 / 撤销不变", async ({ page }) => {
  await openPanel(page);
  const composer = page.locator(".lumir-hp-composer");
  const button = page.locator(".lumir-hp-expand");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toHaveAttribute("aria-label", "展开输入框");
  await expect(button).toHaveAttribute("title", "展开输入框");
  expect(await button.evaluate((el) => el.tagName)).toBe("BUTTON");

  await typeLines(page, 6);
  const before = await page.evaluate(() => {
    const view = document.querySelector(".lumir-hp-composer .cm-content") as HTMLElement;
    return { text: view.innerText, sel: window.getSelection()?.anchorOffset ?? -1 };
  });
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(button).toHaveAttribute("aria-label", "收起输入框");
  await expect(button).toHaveAttribute("title", "收起输入框");
  const h = await harnessHeight(page);
  await expect.poll(async () => Math.abs((await composerHeight(page)) - h * 0.8)).toBeLessThanOrEqual(1);
  const after = await page.evaluate(() => {
    const view = document.querySelector(".lumir-hp-composer .cm-content") as HTMLElement;
    return { text: view.innerText, sel: window.getSelection()?.anchorOffset ?? -1 };
  });
  expect(after, "切换前后草稿文本与光标逐值不变").toEqual(before);
  await expect(page.locator(".lumir-hp-composer .cm-content")).toBeFocused();

  await typeLines(page, 80);
  expect(await composer.evaluate((el) => el.scrollHeight > el.clientHeight), "展开态内容超限仍内部滚动").toBe(true);

  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toHaveAttribute("aria-label", "展开输入框");
  await expect.poll(async () => Math.abs((await composerHeight(page)) - h * 0.4)).toBeLessThanOrEqual(1);

  // 键盘可达：Tab 链上有展开钮，聚焦后 Space 触发。
  await button.focus();
  await page.keyboard.press("Space");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(button).toHaveAttribute("aria-expanded", "false");
});

test("展开态：发送成功后复位；发送被拒（草稿仍在）时保持展开", async ({ page }) => {
  await openPanel(page);
  const button = page.locator(".lumir-hp-expand");
  await typeLines(page, 3, "拒");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__rejectSend = true;
  });
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-error").first()).toBeVisible();
  await expect(button, "发送被拒：草稿还原，展开态保持").toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".lumir-hp-composer .cm-content")).toContainText("拒1");

  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__rejectSend = false;
  });
  await page.locator(".lumir-hp-send").click();
  await expect(button, "发送成功：回常规态").toHaveAttribute("aria-expanded", "false");
});

// ── 1.4 上下文标签进底栏 ─────────────────────────────────────────────────────

test("上下文标签：进底栏与模型 / 模式选择器同排；无溢出无重叠；单行省略且 title 为完整路径；随文件切换", async ({ page }) => {
  await openPanel(page);
  const chip = page.locator(".lumir-hp-chip");
  await expect(chip).toContainText("harness-note.md");
  // 宽度够时是完整「文件 · 行范围」，不够时降级为只显示文件名（见下方窄宽度用例）；title 都含完整路径。
  expect(await chip.evaluate((el) => el.closest(".lumir-hp-ctl") !== null)).toBe(true);
  expect(await page.locator(".lumir-hp-composer-area > .lumir-hp-chip").count(), "不再是 composerBox 上方独立一行").toBe(0);
  expect(await chip.getAttribute("title")).toContain("harness-note.md");

  const geo = await page.evaluate(() => {
    const centre = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { cy: r.top + r.height / 2, left: r.left, right: r.right };
    };
    const ctl = document.querySelector(".lumir-hp-ctl") as HTMLElement;
    const box = document.querySelector(".lumir-hp-composer-box")!.getBoundingClientRect();
    const ids = [".lumir-hp-model", ".lumir-hp-perm", ".lumir-hp-chip", ".lumir-hp-ctx", ".lumir-hp-expand", ".lumir-hp-send"];
    return {
      overflow: ctl.scrollWidth - ctl.clientWidth,
      boxLeft: box.left,
      boxRight: box.right,
      items: ids.map((sel) => ({ sel, ...centre(sel) })),
      white: getComputedStyle(document.querySelector(".lumir-hp-chip")!).whiteSpace,
      ellipsis: getComputedStyle(document.querySelector(".lumir-hp-chip")!).textOverflow,
    };
  });
  expect(geo.overflow, "控制行无横向溢出").toBeLessThanOrEqual(0);
  expect(geo.white).toBe("nowrap");
  expect(geo.ellipsis).toBe("ellipsis");
  const model = geo.items[0];
  for (const item of geo.items.slice(1)) expect(Math.abs(item.cy - model.cy), `${item.sel} 与模型 chip 同一中心线`).toBeLessThanOrEqual(1);
  const sorted = [...geo.items].sort((a, b) => a.left - b.left);
  for (let i = 1; i < sorted.length; i += 1) {
    expect(sorted[i].left, `${sorted[i].sel} 不与前一项重叠`).toBeGreaterThanOrEqual(sorted[i - 1].right - 1);
  }
  for (const item of geo.items) {
    expect(item.left).toBeGreaterThanOrEqual(geo.boxLeft - 1);
    expect(item.right).toBeLessThanOrEqual(geo.boxRight + 1);
  }

  await page.locator('.ft-row[title="harness-two.md"]').click();
  await expect(chip).toContainText("harness-two.md");
  await expect(chip).not.toContainText("harness-note.md");
  expect(await chip.getAttribute("title")).toContain("harness-two.md");
});

// ── 1.5 / 1.6 工具折叠行与一轮一块 ──────────────────────────────────────────

const TOOL_RECORDS = (name: string, summary: string): PanelMessage => ({ role: "tool", name, summary, status: "done" });
const RESTORED_ROUND: PanelMessage[] = [
  { role: "user", text: "问题甲", ts: 1765900000 },
  { role: "assistant", text: "正文段A。", reasoning: "思考甲。", ts: 1765900001 },
  TOOL_RECORDS("vault_read", "a.md"),
  TOOL_RECORDS("vault_read", "b.md"),
  { role: "assistant", text: "正文段B。", ts: 1765900002 },
  TOOL_RECORDS("vault_read", "c.md"),
  { role: "assistant", text: "正文段C。", ts: 1765900003 },
];

async function childSequence(page: Page): Promise<string[]> {
  return page.locator(".lumir-hp-msg-assistant").first().evaluate((el) =>
    [...el.children].map((child) => {
      const c = child as HTMLElement;
      if (c.classList.contains("lumir-hp-who")) return "who";
      if (c.classList.contains("lumir-hp-think")) return "think";
      if (c.classList.contains("lumir-hp-body")) return "body:" + (c.textContent ?? "").trim();
      if (c.classList.contains("lumir-hp-tools")) return "tools";
      if (c.classList.contains("lumir-hp-msg-actions")) return "actions";
      return c.className;
    }),
  );
}

test("快照恢复：一轮 = 一个 Agent 块；正文 / 工具按发生序交错；一条操作行；复制源 A+B+C；时刻取首个 assistant", async ({ page }) => {
  await openPanel(page, RESTORED_ROUND);
  await expect(page.locator(".lumir-hp-msg-assistant")).toHaveCount(1);
  await expect(page.locator(".lumir-hp-msg-assistant .lumir-hp-msg-actions")).toHaveCount(1);
  expect(await page.locator(".lumir-hp-msg-assistant .lumir-hp-who").count(), "只有一个 Agent 角色行").toBe(1);
  expect(await childSequence(page)).toEqual(["who", "think", "body:正文段A。", "tools", "body:正文段B。", "tools", "body:正文段C。", "actions"]);
  expect(await page.locator(".lumir-hp-msg-assistant").first().getAttribute("data-msg-ts")).toBe(String(1765900001 * 1000));
  await page.locator(".lumir-hp-msg-assistant .lumir-hp-copy").click();
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toEqual(["正文段A。正文段B。正文段C。"]);
  expect(await page.locator(".lumir-hp-transcript > .lumir-hp-tools").count(), "工具块不得成 transcript 根孤儿").toBe(0);
});

test("快照恢复：user / compact 边界不合并；纯工具回复也生成 Agent 消息块", async ({ page }) => {
  await openPanel(page, [
    { role: "user", text: "问一", ts: 1765900000 },
    TOOL_RECORDS("vault_read", "x.md"),
    TOOL_RECORDS("vault_read", "y.md"),
    { role: "user", text: "问二", ts: 1765900010 },
    { role: "assistant", text: "答二。", ts: 1765900011 },
    { role: "compact", summary: "压缩摘要" },
    { role: "assistant", text: "压缩后答。", ts: 1765900020 },
  ]);
  await expect(page.locator(".lumir-hp-msg-assistant")).toHaveCount(3);
  expect(await page.locator(".lumir-hp-transcript > .lumir-hp-tools").count()).toBe(0);
  const first = page.locator(".lumir-hp-msg-assistant").nth(0);
  await expect(first.locator(".lumir-hp-tools")).toHaveCount(1);
  await expect(first.locator(".lumir-hp-body")).toHaveCount(0);
  await expect(first.locator(".lumir-hp-copy")).toHaveCount(0);
});

test("live：同一轮正文→工具→正文→工具→正文只有一个 Agent 块，顺序与恢复同构；工具先到也先建块", async ({ page }) => {
  await openPanel(page);
  await fire(page, { type: "auto_turn_started" });
  const tool = (status: "started" | "done", n: string) => ({ type: "tool_call", name: "vault_read", status, summary: n });
  await fire(page, tool("started", "a.md"));
  await fire(page, tool("done", "a.md"));
  await expect(page.locator(".lumir-hp-msg-assistant")).toHaveCount(1);
  // 工具先到的 live 轮次：消息根必须带时刻戳（操作行时间读数的来源），不得被 null 戳抹掉。
  expect(await page.locator(".lumir-hp-msg-assistant").first().getAttribute("data-msg-ts")).not.toBeNull();
  await fire(page, { type: "text_chunk", text: "正文段A。" });
  await fire(page, tool("started", "b.md"));
  await fire(page, tool("done", "b.md"));
  await fire(page, tool("started", "c.md"));
  await fire(page, tool("done", "c.md"));
  await fire(page, { type: "text_chunk", text: "正文段B。" });
  await fire(page, { type: "done" });
  await expect(page.locator(".lumir-hp-msg-assistant")).toHaveCount(1);
  expect(await page.locator(".lumir-hp-who").count()).toBe(1);
  expect(await childSequence(page)).toEqual(["who", "tools", "body:正文段A。", "tools", "body:正文段B。", "actions"]);
  await expect(page.locator(".lumir-hp-msg-assistant .lumir-hp-msg-actions .lumir-hp-when")).toHaveCount(1);
  expect(await page.locator(".lumir-hp-transcript > .lumir-hp-tools").count()).toBe(0);
});

test("工具折叠行与 Thinking 折叠行同式；工具块无上下分隔线；摘要按内容收缩", async ({ page }) => {
  await openPanel(page, RESTORED_ROUND);
  const think = page.locator(".lumir-hp-think-head").first();
  const summary = page.locator(".lumir-hp-tool-summary").first();
  await expect(think).toBeVisible();
  await expect(summary).toBeVisible();
  const read = (sel: string) =>
    page.locator(sel).first().evaluate((el) => {
      const cs = getComputedStyle(el);
      const chev = el.querySelector("svg");
      const ccs = chev ? getComputedStyle(chev) : null;
      return {
        left: el.getBoundingClientRect().left,
        chevLeft: chev?.getBoundingClientRect().left ?? -1,
        height: cs.height,
        fontSize: cs.fontSize,
        color: cs.color,
        gap: cs.columnGap,
        chevW: ccs?.width,
        chevH: ccs?.height,
        width: el.getBoundingClientRect().width,
      };
    });
  const a = await read(".lumir-hp-think-head");
  const b = await read(".lumir-hp-tool-summary");
  expect(Math.abs(a.left - b.left), "左缘一致").toBeLessThanOrEqual(1);
  expect(Math.abs(a.chevLeft - b.chevLeft), "chevron 左缘一致（摘要无额外左 padding）").toBeLessThanOrEqual(1);
  expect(a.height).toBe("22px");
  expect(b.height).toBe("22px");
  expect(b.fontSize).toBe(a.fontSize);
  expect(b.color).toBe(a.color);
  expect(b.gap).toBe(a.gap);
  expect(b.chevW).toBe(a.chevW);
  expect(b.chevH).toBe(a.chevH);
  const bodyWidth = await page.locator(".lumir-hp-msg-assistant").first().evaluate((el) => el.getBoundingClientRect().width);
  expect(b.width, "摘要按内容收缩，不铺满阅读栏").toBeLessThan(bodyWidth * 0.8);
  const borders = await page.locator(".lumir-hp-tools").first().evaluate((el) => {
    const cs = getComputedStyle(el);
    return [cs.borderTopWidth, cs.borderBottomWidth];
  });
  expect(borders).toEqual(["0px", "0px"]);
  // 展开 / 收起旋转与 hover 提色一致。颜色与旋转都走 --dur-ui（0.12s）过渡：
  // 用 toHaveCSS 等到稳定值，不能 hover / click 后立刻读 getComputedStyle（负载高会读到过渡中间值）。
  const hoverColor = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.color = "var(--text)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await summary.hover();
  await expect(summary, "工具摘要 hover 提色到 --text").toHaveCSS("color", hoverColor);
  await think.hover();
  await expect(think, "Thinking 行 hover 提色到 --text").toHaveCSS("color", hoverColor);
  await summary.click();
  await think.click();
  const rotated = await page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.transform = "rotate(90deg)";
    document.body.append(probe);
    const transform = getComputedStyle(probe).transform;
    probe.remove();
    return transform;
  });
  await expect(summary.locator("svg"), "工具摘要展开：chevron 旋转 90°").toHaveCSS("transform", rotated);
  await expect(think.locator("svg"), "Thinking 展开：chevron 旋转 90°").toHaveCSS("transform", rotated);
});

// ── 窄板：标签降级（完整 → 只显示文件名），始终在场，不挤压 / 遮挡 ctx 读数与发送钮 ──────────────

const CHIP_WIDTHS = [900, 1000, 1060, 1100, 1150, 1200, 1600];

test("底栏窄宽度：标签在每个宽度都在场且有文字；降级档只显示文件名（title / 读屏名保留完整文本）；ctx / 展开 / 发送不重叠", async ({ page }) => {
  await openPanel(page);
  await fire(page, { type: "auto_turn_started" });
  await fire(page, { type: "usage", ctx_pct: 6, cache_pct_session: 5, cache_pct_turn: 50, input_tokens: 7864, cached_tokens: 500, cached_tokens_session: 10300, context_window: 131072, has_usage: true });
  await expect(page.locator(".lumir-hp-ctxwrap")).toBeVisible();
  const seen: Record<string, string> = {};
  for (const width of CHIP_WIDTHS) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(150); // ResizeObserver 落定
    const g = await page.evaluate(() => {
      const rect = (sel: string) => {
        const el = document.querySelector(sel) as HTMLElement;
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, w: r.width, shown: getComputedStyle(el).display !== "none" && !el.hidden };
      };
      const box = document.querySelector(".lumir-hp-composer-box")!.getBoundingClientRect();
      const ctl = document.querySelector(".lumir-hp-ctl") as HTMLElement;
      const chip = document.querySelector(".lumir-hp-chip") as HTMLElement;
      const ctxRead = document.querySelector(".lumir-hp-ctx") as HTMLElement;
      return {
        overflow: ctl.scrollWidth - ctl.clientWidth,
        box: { left: box.left, right: box.right },
        chip: rect(".lumir-hp-chip"),
        chipText: (chip.textContent ?? "").trim(),
        chipTitle: chip.title,
        chipAria: chip.getAttribute("aria-label"),
        ctx: rect(".lumir-hp-ctxwrap"),
        ctxNeeded: ctxRead.scrollWidth,
        send: rect(".lumir-hp-send"),
        expand: rect(".lumir-hp-expand"),
      };
    });
    expect(g.chip.shown, `${width}：标签始终在场（不 hidden）`).toBe(true);
    expect(g.chipText.length, `${width}：标签有文字`).toBeGreaterThan(0);
    const compact = g.chipText === "harness-note.md";
    seen[String(width)] = `${compact ? "文件名" : "完整"} ${Math.round(g.chip.w)}px overflow=${g.overflow}`;
    if (compact) {
      expect(g.chipText, "降级档不含目录 / 行范围 / 前缀").not.toMatch(/上下文|视口|·/);
      expect(g.chipTitle, "降级档 title 是含完整路径与行范围的功能说明").toMatch(/harness-note\.md 第 \d+–\d+ 行/);
      expect(g.chipAria, "降级档读屏名是同一份功能说明").toMatch(/harness-note\.md 第 \d+–\d+ 行/);
    } else {
      expect(g.chipText).toContain("harness-note.md");
      expect(g.chipText).toContain("视口");
    }
    // 溢出不判红（Alex 2026-12-17：标签保留最小宽度，溢出由其他件让位 / 既有窄板行为承担），只记读数。
    const visible = [g.chip, g.ctx, g.expand, g.send].sort((x, y) => x.left - y.left);
    for (let i = 1; i < visible.length; i += 1) expect(visible[i].left, `${width}：相邻件不重叠`).toBeGreaterThanOrEqual(visible[i - 1].right - 1);
    if (g.overflow <= 0) {
      for (const item of visible) {
        expect(item.left).toBeGreaterThanOrEqual(g.box.left - 1);
        expect(item.right).toBeLessThanOrEqual(g.box.right + 1);
      }
    }
    expect(g.ctx.w, `${width}：ctx 读数不被挤压到小于内容宽`).toBeGreaterThanOrEqual(g.ctxNeeded - 1);
  }
  test.info().annotations.push({ type: "chip-by-viewport", description: JSON.stringify(seen) });
  const states = Object.values(seen).map((v) => v.split(" ")[0]);
  expect(states.includes("文件名"), "窄端必须真有降级分支（否则本用例空转）").toBe(true);
  expect(states.includes("完整"), "宽端是完整文本").toBe(true);
});

test("底栏最窄：受保护态（D1235）与无文件态仍可见（单行省略，不 hidden、不降级）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarness(page);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const orig = internals.invoke;
    internals.invoke = async (cmd: string, args: any) => (cmd === "harness_path_denied" ? true : orig(cmd, args));
  });
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await page.setViewportSize({ width: 700, height: 800 });
  await page.waitForTimeout(200);
  const chip = page.locator(".lumir-hp-chip");
  // 受保护：chip 在输入框获焦时按后端判定刷新。
  await page.locator(".cm-content").first().click();
  await page.locator(".lumir-hp-composer .cm-content").click();
  await expect(chip).toHaveClass(/is-protected/);
  const probe = () => chip.evaluate((el) => ({ shown: getComputedStyle(el).display !== "none" && !(el as HTMLElement).hidden, w: el.getBoundingClientRect().width, text: el.textContent ?? "", ell: getComputedStyle(el).textOverflow }));
  const protectedState = await probe();
  expect(protectedState.shown, "受保护态最窄宽度可见").toBe(true);
  expect(protectedState.w).toBeGreaterThanOrEqual(55);
  expect(protectedState.text).toBe("当前文件受权限策略保护，未注入");
  expect(protectedState.ell).toBe("ellipsis");
  // 无文件态：关掉文件，标签显示 D333，同样不隐藏。
  await page.locator(".cm-content").first().click();
  await page.keyboard.press("Meta+w");
  await page.locator(".lumir-hp-composer .cm-content").click();
  await expect(chip).toHaveClass(/is-none/);
  const none = await probe();
  expect(none.shown, "无文件态最窄宽度可见").toBe(true);
  expect(none.text).toBe("未打开文件");
  await expect(chip).toHaveAttribute("title", COPY.D1365.zh);
  await expect(chip).toHaveAttribute("aria-label", COPY.D1365.zh);
});

// ── 会话运行中恢复快照后接续 live 事件：同一轮的块数 ───────────────────────────────

test("运行中恢复快照后接续 live 事件：流式期间与终态都是一块，在途块无操作行 / 复制钮", async ({ page }) => {
  await openPanel(
    page,
    [
      { role: "user", text: "续写测试", ts: 1765900000 },
      { role: "assistant", text: "快照里的前半段。", ts: 1765900001 },
    ],
    true,
  );
  const blocks = page.locator(".lumir-hp-msg-assistant");
  await expect(blocks).toHaveCount(1);
  // 在途块不得提前出现操作行 / 复制钮（操作行出现即该轮结束信号）。
  await expect(blocks.locator(".lumir-hp-msg-actions")).toHaveCount(0);
  await expect(blocks.locator(".lumir-hp-copy")).toHaveCount(0);
  await fire(page, { type: "text_chunk", text: "live 接续的后半段。" });
  await page.waitForTimeout(500);
  await expect(page.locator(".lumir-hp-transcript")).toContainText("live 接续的后半段。");
  expect(await blocks.count(), "流式期间：快照块与 live 分片同属一块").toBe(1);
  await expect(blocks.first()).toContainText("快照里的前半段。");
  await expect(blocks.first()).toContainText("live 接续的后半段。");
  await expect(blocks.locator(".lumir-hp-msg-actions")).toHaveCount(0);
  await expect(blocks.locator(".lumir-hp-copy")).toHaveCount(0);
  await fire(page, { type: "done" });
  await expect(blocks, "终态对账后仍是一块").toHaveCount(1);
  await expect(blocks.locator(".lumir-hp-msg-actions")).toHaveCount(1);
  await expect(blocks.locator(".lumir-hp-msg-actions .lumir-hp-when")).toHaveCount(1);
  await expect(blocks.locator(".lumir-hp-copy")).toHaveCount(1);
});

test("运行中恢复后终态事件丢失：停止被后端回「没有在途轮次」、相位本地收回 idle 时，在途块收口（操作行 / 复制钮出现）", async ({ page }) => {
  await openPanel(
    page,
    [
      { role: "user", text: "续写测试", ts: 1765900000 },
      { role: "assistant", text: "快照里的前半段。", ts: 1765900001 },
    ],
    true,
  );
  const blocks = page.locator(".lumir-hp-msg-assistant");
  await expect(blocks).toHaveCount(1);
  await expect(blocks.locator(".lumir-hp-msg-actions")).toHaveCount(0);
  // 后端已结束该轮，终态事件没有送达前端；用户点停止，后端回「没有在途轮次」，相位本地收回 idle。
  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__abortNotRunning = true;
  });
  await page.locator(".lumir-hp-stop").click();
  await expect(page.locator(".lumir-hp-error").first()).toBeVisible();
  await expect(blocks).toHaveCount(1);
  await expect(blocks.locator(".lumir-hp-msg-actions"), "相位收口后在途块必须收口").toHaveCount(1);
  await expect(blocks.locator(".lumir-hp-copy")).toHaveCount(1);
});

test("运行中恢复后 live 工具 + 正文：一块，顺序 A → 工具块（2 行）→ 正文；终态一条操作行；复制源与时刻", async ({ page }) => {
  await openPanel(
    page,
    [
      { role: "user", text: "问题乙", ts: 1765900000 },
      { role: "assistant", text: "快照正文A。", ts: 1765900001 },
      TOOL_RECORDS("vault_read", "a.md"),
    ],
    true,
  );
  const blocks = page.locator(".lumir-hp-msg-assistant");
  await expect(blocks).toHaveCount(1);
  const tool = (status: "started" | "done") => ({ type: "tool_call", name: "vault_read", status, summary: "b.md", call_id: "live-1" });
  await fire(page, tool("started"));
  await fire(page, tool("done"));
  await fire(page, { type: "text_chunk", text: "live 正文。" });
  await page.waitForTimeout(500);
  await expect(blocks).toHaveCount(1);
  expect(await childSequence(page), "流式期间：无操作行").toEqual(["who", "body:快照正文A。", "tools", "body:live 正文。"]);
  await expect(blocks.locator(".lumir-hp-tools .lumir-hp-tool-row")).toHaveCount(2);
  // 终态：后端留存此时含 live 产出（对账快照据此重建）。
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__flight = false;
    w.__panelMessages = [
      { role: "user", text: "问题乙", ts: 1765900000 },
      { role: "assistant", text: "快照正文A。", ts: 1765900001 },
      { role: "tool", name: "vault_read", summary: "a.md", status: "done" },
      { role: "tool", name: "vault_read", summary: "b.md", status: "done" },
      { role: "assistant", text: "live 正文。", ts: 1765900005 },
    ];
  });
  await fire(page, { type: "done" });
  await expect(blocks).toHaveCount(1);
  await expect(blocks.locator(".lumir-hp-msg-actions")).toHaveCount(1);
  expect(await childSequence(page)).toEqual(["who", "body:快照正文A。", "tools", "body:live 正文。", "actions"]);
  await expect(blocks.locator(".lumir-hp-tools .lumir-hp-tool-row")).toHaveCount(2);
  expect(await blocks.first().getAttribute("data-msg-ts")).toBe(String(1765900001 * 1000));
  await blocks.locator(".lumir-hp-copy").click();
  const copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toEqual(["快照正文A。live 正文。"]);
});

test("运行中恢复：enter 快照回包迟到，期间终态事件先到 → 回包仍 in_flight=true 时在途块也按终态收口", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    w.__holdState = new Promise<void>((resolve) => {
      w.__releaseState = resolve;
    });
  });
  await openPanel(
    page,
    [
      { role: "user", text: "续写测试", ts: 1765900000 },
      { role: "assistant", text: "快照里的前半段。", ts: 1765900001 },
    ],
    true,
  );
  await expect.poll(() => page.evaluate(() => (window as unknown as { __harnessEventHandlerIds: unknown[] }).__harnessEventHandlerIds.length)).toBeGreaterThan(0);
  const blocks = page.locator(".lumir-hp-msg-assistant");
  await expect(blocks).toHaveCount(0);
  // 回包还没到时，该轮已结束、终态事件先到（phaseEpoch 推进，此刻没有流式块可收）。
  await fire(page, { type: "done" });
  // 迟到的回包仍是 in_flight=true（读的是终态前的状态）。
  await page.evaluate(() => (window as unknown as { __releaseState: () => void }).__releaseState());
  await expect(blocks).toHaveCount(1);
  await expect(blocks.locator(".lumir-hp-msg-actions"), "按终态收口：有操作行").toHaveCount(1);
  await expect(blocks.locator(".lumir-hp-copy")).toHaveCount(1);
});

// ── 1.7 tips ────────────────────────────────────────────────────────────────

test("Harness 空态：「使用小贴士」+ 三条 tips，与 content pane 同样式；无 Quote / Select 条目", async ({ page }) => {
  await stubTauri(page, { ...VAULT, entries: [], files: {}, config: { language: "zh" } });
  await stubHarness(page);
  await page.goto("/");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  const empty = page.locator(".lumir-hp-empty");
  await expect(empty.locator("h2")).toHaveText("使用小贴士");
  // change add-harness-new-session-tip-jan01：第 3 条「新建会话」（⌘⇧N）在末位。
  await expect(empty.locator(".workspace-tips-item")).toHaveCount(3);
  await expect(empty.locator(".workspace-tips-index")).toHaveText(["01", "02", "03"]);
  await expect(empty.locator(".workspace-tips-label")).toHaveText(["Harness 面板", "Harness 会话", "新建会话"]);
  await expect(empty.locator(".workspace-tips-description")).toHaveText(["展开或收起。", "选择并切换。", "开始新的对话。"]);
  await expect(empty.locator(".workspace-tips-token")).toHaveText(["⇧ ⌘ A", "⇧ ⌘ H", "⇧ ⌘ N"]);
  await expect(empty).not.toContainText("摘录到对话");
  await expect(empty).not.toContainText("选中文本");
  await expect(empty.locator("button, input, textarea")).toHaveCount(0);

  const style = (root: string) =>
    page.locator(root).first().evaluate((el) => {
      const pick = (sel: string, props: string[]) => {
        const node = el.querySelector(sel)!;
        const cs = getComputedStyle(node);
        return Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)]));
      };
      return {
        title: pick(".workspace-tips-title", ["font-size", "font-weight", "color", "border-bottom-width"]),
        item: pick(".workspace-tips-item", ["padding-top", "column-gap", "border-bottom-width", "display"]),
        index: pick(".workspace-tips-index", ["font-size", "color", "font-family"]),
        label: pick(".workspace-tips-label", ["font-size", "font-weight", "color"]),
        desc: pick(".workspace-tips-description", ["font-size", "color"]),
        token: pick(".workspace-tips-token", ["font-size", "color", "font-family"]),
      };
    });
  const harness = await style(".lumir-hp-empty");
  await expect(page.locator(".pane-empty-workspace .workspace-tips-item")).toHaveCount(4);
  const content = await style(".pane-empty-workspace");
  expect(harness, "两处计算样式逐项一致").toEqual(content);
});

test("content pane：四条，末位查看快捷键 ⌘ /，第 3 条文件树 ⌘ B", async ({ page }) => {
  await stubTauri(page, { ...VAULT, entries: [], files: {}, config: { language: "zh" } });
  await stubHarness(page);
  await page.goto("/");
  const items = page.locator(".pane-empty-workspace .workspace-tips-item");
  await expect(items).toHaveCount(4);
  await expect(items.nth(2).locator(".workspace-tips-label")).toHaveText("文件树");
  await expect(items.nth(2).locator(".workspace-tips-description")).toHaveText("收起或展开左侧文件树。");
  await expect(items.nth(2).locator(".workspace-tips-token")).toHaveText("⌘ B");
  await expect(items.nth(2).locator(".workspace-tips-index")).toHaveText("03");
  await expect(items.last().locator(".workspace-tips-label")).toHaveText("查看快捷键");
  await expect(items.last().locator(".workspace-tips-description")).toHaveText("打开键位速查，查看全部快捷键。");
  await expect(items.last().locator(".workspace-tips-token")).toHaveText("⌘ /");
  await expect(items.last().locator(".workspace-tips-index")).toHaveText("04");
});
