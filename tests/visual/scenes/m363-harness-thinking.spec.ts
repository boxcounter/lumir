// M363 思考块 + 思考程度 chip（change add-harness-thinking-display-and-effort 的面板半边；
// 档位 / reasoning_chunk 事件 / thinking 快照字段的契约 = M362 的 core 半边）：
//   - agent 消息内渲染思考块：思考块 / 正文段 / 工具块按**事件到达序**排列（M383 起；
//     旧的「块在前正文在后」合同在 think↔text 交错时失效，到达序矩阵见
//     m383-harness-thinking-order.spec.ts）、多块按块序号序、无思考不渲染块（零噪声）；
//   - 折叠为默认（含流式期间）：折叠态 chevron +「思考过程 · N 秒」（D388），展开态
//     左边线 + 次级灰正文（token 层现行值——像素面归视觉还原，本场景只守结构）；
//   - 思考程度档位的呈现面（M373 起）：并入合并选择器 chip（.lumir-hp-model · effort
//     读数 + 三维单浮层）——三裸档（Low/High/Max，zh/en 均英文原文）无释义、当前档位
//     勾选；supported=false → 读数置灰 + 读屏名换 D390 + 置灰格 hover hint（D394）+
//     浮层 effort 段禁用（D390 段尾说明）；选定不关浮层（Alex 裁决）；
//   - 复制消息不含思考内容（复制源 = 正文源文本）。
//
// 全部断言是**结构断言**（在场性 / 文案 / 状态 / 调用记录）——本场景不碰任何像素基线
//（M347 先例：控制行一族场景只守行为不变量；像素面随批次末基线统一重建）。事件经
// __fireHarnessEvent 从桩侧注入（与 m347 同机制）。

import { expect, test, type Page } from "@playwright/test";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { providerEntry, standardProviders } from "./provider-config";
// Guards: openspec:harness/思考过程呈现
// Guards: openspec:harness/思考程度选择
// Guards: openspec:harness/复制消息

const PROVIDERS = { mock: providerEntry("mock", { fixture: "f.json" }) };

const DOC = "# 思考笔记\n\n第一段，给上下文 chip 一个视口口径。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

/** M363 场景桩：在 m347 桩的基础上补 thinking 字段与 harness_set_thinking_effort 记录。
 *  thinking 缺省 { level: "high", supported: true }（空态快照同形——chip 空态照显）。 */
async function stubHarnessThinking(page: Page, thinking?: unknown): Promise<void> {
  await page.addInitScript((providers) => {
    (window as unknown as Record<string, unknown>).__VISUAL_PROVIDERS = providers;
  }, PROVIDERS);
  await page.addInitScript((thinkingSnapshot) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__effortWrites = [];
    w.__sentMessages = [];
    w.__harnessEventHandlerIds = [];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_set_thinking_effort") {
        w.__effortWrites.push({ effort: args.effort });
        return null;
      }
      if (cmd === "harness_send") {
        w.__sentMessages.push({ parts_json: args.parts_json });
        return null;
      }
      if (cmd === "harness_abort") {
        return null;
      }
      if (cmd === "harness_state") {
        return JSON.stringify({
          messages: [],
          usage: { ctx_pct: 0, cache_pct_session: 0 },
          pending_approval: null,
          warn_ctx_pct: 85,
          thinking: thinkingSnapshot,
        });
      }
      if (cmd === "plugin:event|listen" && args.event === "harness:event") {
        w.__harnessEventHandlerIds.push(args.handler ?? 0);
      }
      const result = await origInvoke(cmd, args);
      if (cmd === "config_get" && result?.config) {
        result.config.harness = {
          provider: "mock",
          providers: (window as unknown as Record<string, any>).__VISUAL_PROVIDERS,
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
  }, thinking ?? { level: "high", supported: true });
}

async function openPanel(page: Page): Promise<void> {
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
}

const fire = (page: Page, payload: unknown) =>
  page.evaluate(
    (p) => (window as unknown as { __fireHarnessEvent: (x: unknown) => void }).__fireHarnessEvent(p),
    payload,
  );

test("思考程度：合并 chip 读数 / 三裸档浮层 + 当前勾选 / 档位写会话 / 选定不关浮层", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarnessThinking(page);
  await openPanel(page);

  // ── chip 在场：effort 读数并入合并选择器（M373，.lumir-hp-effwrap 退役）──
  const ctlOrder = await page.locator(".lumir-hp-ctl > *").evaluateAll((els) =>
    els.map((el) => el.classList[0]),
  );
  // change add-harness-steer-message-dec06：独立停止钮插在发送钮左侧（design §5 的子项顺序）。
  expect(ctlOrder).toEqual([
    "lumir-hp-modelwrap",
    "lumir-hp-permwrap",
    "lumir-hp-chip", // change harness-composer-and-tips-dec17：上下文标签进底栏
    "lumir-hp-ctxwrap",
    "lumir-hp-ctl-spacer",
    "lumir-hp-expand",
    "lumir-hp-stop",
    "lumir-hp-send",
  ]);
  const chip = page.locator(".lumir-hp-model");
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("aria-haspopup", "menu");
  // effort 读数 = 裸档位名（zh/en 均英文原文、首字母大写）；支持态读屏名 = D393。
  await expect(chip.locator(".lumir-hp-eff-reading")).toHaveText("High");
  await expect(chip).toHaveAttribute(
    "title",
    "模型：mock · 思考程度：High（点击切换）",
  );
  await expect(chip).toHaveAttribute(
    "aria-label",
    "模型：mock · 思考程度：High（点击切换）",
  );

  // ── 浮层 effort 段：三个裸档位、无释义、当前档位勾选（check 图形 + is-current）──
  await chip.click();
  const pop = page.locator(".lumir-hp-selpop");
  await expect(pop).toBeVisible();
  await expect(pop).toHaveAttribute("role", "menu");
  await expect(pop).toHaveAttribute("aria-label", "模型与思考程度"); // D398 读屏名
  const secs = pop.locator(".lumir-hp-selpop-sec");
  await expect(secs).toHaveCount(2); // mock 无模型维度 → Provider + 思考程度
  const effItems = secs.nth(1).locator(".lumir-hp-selpop-item");
  await expect(effItems).toHaveCount(3);
  await expect(effItems).toHaveText(["Low", "High", "Max"]); // 裸档：无「当前」之类附加词
  // menuitemradio 语义逐项（严格模式：多元素 locator 的 toHaveAttribute 会撞歧义）。
  const roles = await effItems.evaluateAll((els) => els.map((el) => el.getAttribute("role")));
  expect(roles).toEqual(["menuitemradio", "menuitemradio", "menuitemradio"]);
  // 当前项唯一、勾选在场（High = 快照档位）。
  const current = secs.nth(1).locator(".lumir-hp-selpop-item.is-current");
  await expect(current).toHaveCount(1);
  await expect(current).toContainText("High");
  await expect(current).toHaveAttribute("aria-checked", "true");
  await expect(secs.nth(1).locator('.lumir-hp-selpop-item[aria-checked="false"]')).toHaveCount(2);
  await expect(current.locator(".lumir-hp-selpop-check svg")).toBeVisible();

  // ── 选择 Max：chip 读数先更新、写回 harness_set_thinking_effort（参数逐字判据）；
  //    选定不自动关浮层（Alex 裁决）→ 勾选跟随新档位当场可见 ──
  await effItems.nth(2).click();
  await expect(pop).toBeVisible(); // 不关（与 M363 前「选定即关」相反，M373 裁决）
  await expect(chip.locator(".lumir-hp-eff-reading")).toHaveText("Max");
  await expect(chip).toHaveAttribute(
    "title",
    "模型：mock · 思考程度：Max（点击切换）",
  );
  const writes = await page.evaluate(
    () => (window as unknown as { __effortWrites: unknown[] }).__effortWrites,
  );
  expect(writes).toEqual([{ effort: "max" }]);
  await expect(secs.nth(1).locator(".lumir-hp-selpop-item.is-current")).toContainText("Max");
  // 浮层外交互收起。
  await page.locator(".lumir-hp-transcript").click();
  await expect(pop).toBeHidden();
});

test("思考程度不支持态：读数置灰 + D390 读屏名 + hover hint + 浮层段禁用", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarnessThinking(page, { level: "high", supported: false });
  await openPanel(page);

  const chip = page.locator(".lumir-hp-model");
  await expect(chip).toBeVisible();
  // 合并 chip 永不禁用（置灰只落 effort 读数这一格）——支持换组合的入口不丢。
  await expect(chip).toBeEnabled();
  const effReading = chip.locator(".lumir-hp-eff-reading");
  await expect(effReading).toHaveClass(/is-disabled/);
  // 读屏名 = Alex 裁决点 2 原句（D390）。
  await expect(chip).toHaveAttribute("title", "当前模型不支持思考程度调节");
  await expect(chip).toHaveAttribute("aria-label", "当前模型不支持思考程度调节");
  // hover hint（D394）：置灰格悬停翻出、移出收回。
  const effHint = page.locator(".lumir-hp-effhint");
  await expect(effHint).toBeHidden();
  await effReading.hover();
  await expect(effHint).toBeVisible();
  await expect(effHint).toContainText("不支持思考程度调节");
  await page.mouse.move(10, 10);
  await expect(effHint).toBeHidden();
  // 浮层照开（选择器可点开换组合），effort 段整段禁用 + D390 段尾说明。
  await chip.click();
  const pop = page.locator(".lumir-hp-selpop");
  await expect(pop).toBeVisible();
  const effSec = pop.locator(".lumir-hp-selpop-sec").nth(1);
  await expect(effSec).toHaveClass(/is-disabled/);
  await expect(effSec.locator(".lumir-hp-selpop-hint")).toHaveText("当前模型不支持思考程度调节");
  // 禁用项带 aria-disabled、点击不落写。
  await effSec.locator(".lumir-hp-selpop-item").nth(2).click({ force: true });
  const writes = await page.evaluate(
    () => (window as unknown as { __effortWrites: unknown[] }).__effortWrites,
  );
  expect(writes).toEqual([]);
});

test("思考块：折叠默认（含流式）/ 到达序排列 / 多块按序号 / 复制不含思考内容", async ({
  page,
}) => {
  await stubTauri(page, VAULT);
  await stubHarnessThinking(page);
  await openPanel(page);

  // 发一条消息开一轮（事件序：reasoning_chunk 先于 text_chunk，M362 保证）。
  await page.locator(".lumir-hp-composer .cm-content").fill("想清楚再答");
  await page.locator(".lumir-hp-send").click();

  // 零噪声：首个事件到达前没有思考块元素（transcript 里此刻只有用户消息）。
  await expect(page.locator(".lumir-hp-think")).toHaveCount(0);

  // 思考分片流入：折叠态单行（chevron + 「思考过程 · N 秒」，D388），正文不上屏。
  await fire(page, { type: "reasoning_chunk", text: "先看文档结构。", index: 0 });
  const think = page.locator(".lumir-hp-think");
  await expect(think).toHaveCount(1);
  await expect(page.locator(".lumir-hp-msg-assistant")).toBeVisible();
  const head = think.locator(".lumir-hp-think-head");
  await expect(head).toHaveAttribute("aria-expanded", "false"); // 折叠 = 默认（流式期间同）
  await expect(head).toContainText("思考过程 ·"); // 时长读数在场（秒数依注入间隔，不钉死）
  await expect(think.locator(".lumir-hp-think-body")).toBeHidden();
  // 折叠行 chevron 图形在场（i18n-exempt glyph）。
  await expect(head.locator("svg")).toBeVisible();

  // 同块第二分片 + 正文分片：内容实时流入折叠块（不展开也能累积）。
  await fire(page, { type: "reasoning_chunk", text: "再分三段。", index: 0 });
  await fire(page, { type: "text_chunk", text: "正文回答" });
  await expect(think.locator(".lumir-hp-think-body")).toContainText("先看文档结构。再分三段。");

  // 多块按到达（= 块序号）序：第二轮思考（index 1）到达在第一轮正文之后、第二轮正文之前
  //  （M383 到达序合同：思考块 / 正文段严格按事件到达序排列，旧的「思考一律在正文前」
  //  合同在交错时失效，已由 m383 场景矩阵钉死）。
  await fire(page, { type: "reasoning_chunk", text: "第二轮的思考。", index: 1 });
  await fire(page, { type: "text_chunk", text: "第二轮正文" });
  await expect(page.locator(".lumir-hp-think")).toHaveCount(2);
  // 结构落位走 rAF 合帧（src/harness-panel.ts 的 scheduleFlush → flushPendingStructures）：
  // 两个 fire() 之间已经渲过一帧时，第二个思考块先落位，第二轮正文段还压在下一帧的缓冲里。
  // 此时上面的 toHaveCount(2) 已满足，直接读 children 会只拿到 4 个子节点
  //（msgKids[4] === undefined）。读取前必须等这次读取依赖的完整结构到场——两个正文段。
  const bodies = page.locator(".lumir-hp-msg-assistant .lumir-hp-body");
  await expect(bodies).toHaveCount(2);
  const msgKids = await page
    .locator(".lumir-hp-msg-assistant")
    .evaluate((el) => [...el.children].map((k) => k.className));
  // 结构序（到达序）：who 行 → 块 0 → 第一轮正文段 → 块 1 → 第二轮正文段。
  expect(msgKids[0]).toContain("lumir-hp-who");
  expect(msgKids[1]).toContain("lumir-hp-think");
  expect(msgKids[2]).toContain("lumir-hp-body");
  expect(msgKids[3]).toContain("lumir-hp-think");
  expect(msgKids[4]).toContain("lumir-hp-body");
  expect(
    await think.nth(0).locator(".lumir-hp-think-body").textContent(),
  ).toContain("先看文档结构。");
  await expect(think.nth(1).locator(".lumir-hp-think-body")).toContainText("第二轮的思考。");

  // 展开态：点击头 → aria-expanded + 正文显形（想看的人点开即直播——流式期间同一条路）。
  await think.nth(0).locator(".lumir-hp-think-head").click();
  await expect(think.nth(0)).toHaveClass(/is-open/);
  await expect(think.nth(0).locator(".lumir-hp-think-head")).toHaveAttribute("aria-expanded", "true");
  await expect(think.nth(0).locator(".lumir-hp-think-body")).toBeVisible();

  // 轮次结束：块与正文定稿；复制源 = 正文源文本，不含思考内容。
  await fire(page, { type: "done" });
  await expect(page.locator(".lumir-hp-think")).toHaveCount(2); // 定格留存（不随终态消失）
  await page.locator(".lumir-hp-msg-assistant").hover();
  await page.locator(".lumir-hp-msg-assistant .lumir-hp-copy").click();
  const copied = await page.evaluate(
    () => (window as unknown as { __copied: string[] }).__copied,
  );
  expect(copied).toHaveLength(1);
  expect(copied[0]).toContain("正文回答");
  expect(copied[0]).not.toContain("先看文档结构"); // 复制消息不含思考内容
  expect(copied[0]).not.toContain("第二轮的思考");
});

test("无思考的一轮：零噪声——消息只有正文，不渲染思考块", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarnessThinking(page);
  await openPanel(page);

  await page.locator(".lumir-hp-composer .cm-content").fill("直接回答");
  await page.locator(".lumir-hp-send").click();
  await fire(page, { type: "text_chunk", text: "没有思考的答复" });
  await fire(page, { type: "done" });

  await expect(page.locator(".lumir-hp-msg-assistant")).toContainText("没有思考的答复");
  await expect(page.locator(".lumir-hp-think")).toHaveCount(0);
});
