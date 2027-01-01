import { expect, test, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { providerEntry, standardProviders } from "./provider-config";
// Guards: openspec:harness/Harness 阅读密度、消息节奏与阅读宽
// Guards: openspec:harness/Harness 工具与批准决策区排版
// Guards: openspec:harness/Harness composer、空态与运行提示排版
// Guards: openspec:harness/消息呈现
// Guards: openspec:harness/工具调用呈现

const PROVIDERS = standardProviders();

// M351（change harness-pane-visual-fidelity）：harness pane 视觉保真还原的结构断言与
// 元素级基线。原型 = 已退役的 design/prototypes/phase2-harness-chat（design/prototypes/ 整目录
// 已于 2027-01-01 删除，原型见 git 历史；提取细节见 change
// design §2 视觉保真节）。四面：
//
//   1. **消息区**：who/when meta 行（角色 + 相对时间，live 上屏打戳）；用户气泡挂 body
//      （--sel 底 + border-soft 边 + r6 + 正文档 text——计算样式探针对照；M628 起正文
//      不再是次级档 text-2，可读性判据在 m628 场景）；快照
//      恢复消费后端 ts（M353）显示真实相对时间，无 ts 的旧快照只有角色（不伪造读数）。
//   2. **composer**：圆角卡片容器（content-bg + border + r8，focus-within 出 accent 框）；
//      发送钮 26×26 图标形态——M356 起配色按原型走组件级变量（中性值，非产品蓝
//      --accent-fill），busy 态脉冲环（动画名 + 中性 tint）在此断言。
//   3. **工具调用清单**（Alex 2026-10-06 裁决还原原型屏 4）：started = running 脉冲行、
//      done 翻 ✓ 行；单行轮次保持展开，≥2 行轮次结束折叠为摘要钮、点击展开回看。
//   4. **元素级基线**：消息区与 composer 区两张 crop——整页容差吞不掉的观感面
//     （m303/m345 的整页基线失效面随批重建，归 tower 的三联图纪律）。
//   5. **composer 空态形态（M361 2.1/2.2）**：空态与首行输入同高（输入不「变矮」）；占位
//      伪元素绝对定位压首行行位（与光标同位；refined-rows-720 起输入区最小高 48px）。
//
// 行为不变量（chip 写回 / ctx 读数 / 两态相位 / 复制源）在 m347 场景，这里不重复。

const DOC = "# 视觉还原笔记\n\n第一段，给上下文 chip 一个视口口径。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

/** M351 场景桩（m347 同构）：config_get 补 [harness] 段；harness_send 只记录不回复
 *  （回复经 __fireHarnessEvent 注入）；harness_abort 吞掉不发终态。 */
async function stubHarness(page: Page, state: unknown): Promise<void> {
  await page.addInitScript((providers) => {
    (window as unknown as Record<string, unknown>).__VISUAL_PROVIDERS = providers;
  }, PROVIDERS);
  await page.addInitScript((snapshot) => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__harnessEventHandlerIds = [];
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_send" || cmd === "harness_abort") return null;
      if (cmd === "harness_state") return JSON.stringify(snapshot);
      if (cmd === "plugin:event|listen" && args.event === "harness:event") {
        w.__harnessEventHandlerIds.push(args.handler ?? 0);
      }
      const result = await origInvoke(cmd, args);
      if (cmd === "config_get" && result?.config) {
        result.config.harness = {
          provider: "mock",
          providers: (window as unknown as Record<string, any>).__VISUAL_PROVIDERS,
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
  }, state);
}

const EMPTY_STATE = {
  messages: [],
  usage: { ctx_pct: 0, cache_pct_session: 0 },
  pending_approval: null,
  warn_ctx_pct: 85,
};

async function openPanel(page: Page, state: unknown = EMPTY_STATE): Promise<void> {
  await stubTauri(page, VAULT);
  await stubHarness(page, state);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
}

function fire(page: Page, payload: unknown): Promise<void> {
  return page.evaluate(
    (p) => (window as unknown as { __fireHarnessEvent: (x: unknown) => void }).__fireHarnessEvent(p),
    payload,
  );
}

/** token 探针：把 var() 取值解析成计算样式后与目标比对（主题无关——不硬编 rgb）。 */
async function probeColor(page: Page, prop: "color" | "background-color", token: string): Promise<string> {
  return page.evaluate(
    ([p, t]) => {
      const probe = document.createElement("div");
      probe.style.setProperty(p as string, `var(${t})`);
      document.body.append(probe);
      const value = getComputedStyle(probe).getPropertyValue(p as string);
      probe.remove();
      return value;
    },
    [prop, token] as const,
  );
}

test("消息区：who/when meta 行 + 用户气泡计算样式 + agent 平铺", async ({ page }) => {
  await openPanel(page);

  // ── 发送一条 → 用户消息：who 行（你 + 相对时间）+ body 气泡 ──
  await page.locator(".lumir-hp-composer .cm-content").fill("这段怎么用？");
  await page.locator(".lumir-hp-send").click();
  const userMsg = page.locator(".lumir-hp-msg-user");
  await expect(userMsg).toHaveCount(1);
  const userWho = userMsg.locator(".lumir-hp-who");
  await expect(userWho).toHaveCount(1);
  await expect(userWho.locator(".lumir-hp-role")).toHaveText("你");
  // 时间读数已移到底部操作行（change move-harness-message-actions-dec16）；who 行只剩角色。
  await expect(userWho.locator(".lumir-hp-when")).toHaveCount(0);
  const userWhen = userMsg.locator(".lumir-hp-msg-actions .lumir-hp-when");
  await expect(userWhen).toHaveCount(1);
  await expect(userWhen).toHaveText(/^\d{2}-\d{2} \d{2}:\d{2}$/);
  await expect(userWhen).toHaveAttribute("data-ts", /^\d+$/);
  // 气泡挂 body（不挂消息元素）：M351 = content-bg 底 / border-soft 边 / r6 / 正文 text-2
  // （探针对照）；M370 底色改挂 --sel（选中底色一族）——content-bg 与面板 --agent-bg 的
  // 两档明度差在一屏内不可辨（Alex「看不清我的消息和 Agent 的回复之间的边界」），--sel 是
  // 既有 token 里最强的中性底色（eink = #b9b9b9 灰实底，无色彩语义）。M628 正文改 --text
  // （可读性，三主题对比度判据在 m628 场景），eink 底色改白面 + 结构档描边。
  const userBody = userMsg.locator(".lumir-hp-body");
  await expect(userBody).toHaveCount(1);
  const bubble = await userBody.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      backgroundColor: s.backgroundColor,
      color: s.color,
      borderRadius: s.borderRadius,
      borderTopWidth: s.borderTopWidth,
      padding: s.padding,
    };
  });
  expect(bubble.backgroundColor).toBe(await probeColor(page, "background-color", "--sel"));
  expect(bubble.color).toBe(await probeColor(page, "color", "--text"));
  expect(bubble.borderRadius).toBe("6px");
  expect(bubble.borderTopWidth).toBe("1px");
  expect(bubble.padding).toBe("8px 12px"); // sp-4 sp-6（refined-rows-720）
  // 消息元素自身不再带气泡底色（样式已移挂 body）。
  const msgBg = await userMsg.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(msgBg).toBe("rgba(0, 0, 0, 0)");

  // ── agent 回答：who 行（Agent + when）+ body 平铺（无气泡，正文 text 色）──
  await fire(page, { type: "text_chunk", text: "这是回答。" });
  await fire(page, { type: "done" });
  const agentMsg = page.locator(".lumir-hp-msg-assistant");
  await expect(agentMsg).toHaveCount(1);
  const agentWho = agentMsg.locator(".lumir-hp-who");
  await expect(agentWho.locator(".lumir-hp-role")).toHaveText("Agent");
  await expect(agentWho.locator(".lumir-hp-when")).toHaveCount(0);
  await expect(agentMsg.locator(".lumir-hp-msg-actions .lumir-hp-when")).toHaveAttribute("data-ts", /^\d+$/);
  const agentBody = agentMsg.locator(".lumir-hp-body");
  await expect(agentBody).toContainText("这是回答。");
  const flat = await agentBody.evaluate((el) => {
    const s = getComputedStyle(el);
    return { backgroundColor: s.backgroundColor, borderTopWidth: s.borderTopWidth, color: s.color };
  });
  expect(flat.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(flat.borderTopWidth).toBe("0px");
  expect(flat.color).toBe(await probeColor(page, "color", "--text"));

  // who 行自身的降档形态：micro 字号 / semibold / 宽字距；角色与时间分色。
  const whoStyle = await agentWho.evaluate((el) => {
    const s = getComputedStyle(el);
    return { fontSize: s.fontSize, fontWeight: s.fontWeight, letterSpacing: s.letterSpacing, marginBottom: s.marginBottom };
  });
  expect(whoStyle.fontSize).toBe("10.5px");
  expect(whoStyle.fontWeight).toBe("600");
  expect(whoStyle.letterSpacing).toBe("0.525px"); // 0.05em × 10.5px
  expect(whoStyle.marginBottom).toBe("4px");
  expect(await agentWho.locator(".lumir-hp-role").evaluate((el) => getComputedStyle(el).color)).toBe(
    await probeColor(page, "color", "--text-2"),
  );
  expect(await agentMsg.locator(".lumir-hp-msg-actions .lumir-hp-when").evaluate((el) => getComputedStyle(el).color)).toBe(
    await probeColor(page, "color", "--text-3"),
  );

  // 元素级基线：消息区（who/when + 气泡 + 平铺的观感面）。
  await expectScreenshot(page.locator(".lumir-hp-transcript"), "m351-harness-messages.png");
});

test("快照恢复：按后端 ts 显示相对时间；无 ts 的旧快照只有角色（不伪造）", async ({ page }) => {
  const NOW_S = Math.floor(Date.now() / 1000);
  await openPanel(page, {
    messages: [
      { role: "user", text: "恢复的问题", ts: NOW_S - 95 }, // 带后端 ts（M353）→ 显示相对时间
      { role: "assistant", text: "恢复的回答" }, // 缺 ts 的旧快照 → 只显示角色
      { role: "tool", name: "vault_read", summary: '{"path":"harness-note.md"}', ts: NOW_S - 90 },
    ],
    usage: { ctx_pct: 42, cache_pct_session: 0 },
    pending_approval: null,
    warn_ctx_pct: 85,
  });

  const userWho = page.locator(".lumir-hp-msg-user .lumir-hp-who");
  await expect(userWho.locator(".lumir-hp-role")).toHaveText("你");
  await expect(userWho.locator(".lumir-hp-when")).toHaveCount(0);
  await expect(page.locator(".lumir-hp-msg-user .lumir-hp-msg-actions .lumir-hp-when")).toHaveText(/^\d{2}-\d{2} \d{2}:\d{2}$/);
  const agentMsg = page.locator(".lumir-hp-msg-assistant");
  const agentWho = agentMsg.locator(".lumir-hp-who");
  await expect(agentWho.locator(".lumir-hp-role")).toHaveText("Agent");
  await expect(agentMsg.locator(".lumir-hp-msg-actions .lumir-hp-when")).toHaveCount(0); // 无 ts 不伪造
  // 恢复的工具记录：挂进最近一条 assistant 消息的清单块，done 行（单行保持展开）。
  // summary 取 M367 之后的真实形状（成功 = 调用参数摘要；M367 之前恒 None、恢复后是空摘要）。
  // M406 起行文本是三段式：工具名徽章 + 人话化参数（vault_read → 路径提取），JSON 原文不上屏。
  const tools = agentMsg.locator(".lumir-hp-tools");
  await expect(tools).toHaveCount(1);
  const rows = tools.locator(".lumir-hp-tool-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveClass(/is-done/);
  await expect(rows.first().locator(".lumir-hp-tool-name")).toHaveText("vault_read");
  await expect(rows.first().locator(".lumir-hp-tool-args")).toHaveText("harness-note.md");
  await expect(tools.locator(".lumir-hp-tool-summary")).toHaveCount(0);
});

test("composer：圆角卡片容器 + focus-within 强调框 + 图标发送钮", async ({ page }) => {
  await openPanel(page);

  const box = page.locator(".lumir-hp-composer-box");
  const boxStyle = await box.evaluate((el) => {
    const s = getComputedStyle(el);
    return { backgroundColor: s.backgroundColor, borderRadius: s.borderRadius, borderTopWidth: s.borderTopWidth };
  });
  expect(boxStyle.backgroundColor).toBe(await probeColor(page, "background-color", "--content-bg"));
  expect(boxStyle.borderRadius).toBe("8px");
  expect(boxStyle.borderTopWidth).toBe("1px");
  // 输入区自身无边框无底色（容器承担）；refined-rows-720 的 padding 为 sp-5 sp-6 sp-2。
  const composerStyle = await page.locator(".lumir-hp-composer").evaluate((el) => {
    const s = getComputedStyle(el);
    return { borderTopWidth: s.borderTopWidth, backgroundColor: s.backgroundColor, padding: s.padding };
  });
  expect(composerStyle.borderTopWidth).toBe("0px");
  expect(composerStyle.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(composerStyle.padding).toBe("10px 12px 4px");
  // focus-within：输入区获焦 → 容器出 accent 框； blur 后回结构档。
  await page.locator(".lumir-hp-composer").click();
  await expect
    .poll(async () => box.evaluate((el) => getComputedStyle(el).borderTopColor))
    .toBe(await probeColor(page, "color", "--accent"));
  await page.locator(".lumir-hp-transcript").click();
  await expect
    .poll(async () => box.evaluate((el) => getComputedStyle(el).borderTopColor))
    .not.toBe(await probeColor(page, "color", "--accent"));

  // 发送钮：26×26 图标形态（glyph 两态与 aria-label 的行为断言在 m347）。M356 起配色
  // 走组件级变量（原型中性值，不是产品蓝 --accent-fill——全局去蓝另案）：断言变量取值
  // = 原型浅主题 accent-fill，且 backgroundColor / glyph color 确实消费它。
  const sendStyle = await page.locator(".lumir-hp-send").evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      width: s.width,
      height: s.height,
      borderRadius: s.borderRadius,
      backgroundColor: s.backgroundColor,
      color: s.color,
      fillToken: s.getPropertyValue("--lumir-hp-send-fill").trim(),
    };
  });
  expect(sendStyle.width).toBe("26px");
  expect(sendStyle.height).toBe("26px");
  expect(sendStyle.borderRadius).toBe("6px");
  expect(sendStyle.fillToken).toBe("#38372f"); // 原型浅主题 accent-fill（中性深灰近黑）
  expect(sendStyle.backgroundColor).toBe("rgb(56, 55, 47)"); // = #38372f，background 消费组件变量落账
  expect(sendStyle.color).toBe("rgb(255, 255, 255)"); // 白 glyph（原型 accent-fill-text）

  // hover 反馈（M370，Alex「发送按钮没有 hover 效果」）：hover 背景翻到组件变量的
  // hover 档（--lumir-hp-send-fill-hover，原型中性灰族逐主题上调一档），移出还原。
  // 背景有 var(--dur-ui) 过渡——计算样式读的是过渡动画的当前帧，用 poll 等它走完。
  await page.locator(".lumir-hp-send").hover();
  const sendHover = await page.locator(".lumir-hp-send").evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      backgroundColor: s.backgroundColor,
      hoverVar: s.getPropertyValue("--lumir-hp-send-fill-hover").trim(),
    };
  });
  expect(sendHover.hoverVar).toBe("#55534a");
  await expect
    .poll(async () =>
      page.locator(".lumir-hp-send").evaluate((el) => getComputedStyle(el).backgroundColor),
    )
    .toBe("rgb(85, 83, 74)"); // = #55534a
  await page.mouse.move(10, 10);
  await expect
    .poll(async () =>
      page.locator(".lumir-hp-send").evaluate((el) => getComputedStyle(el).backgroundColor),
    )
    .toBe(sendStyle.backgroundColor);

  // 元素级基线：composer 区（卡片容器 + 控制行的观感面）。
  await expectScreenshot(page.locator(".lumir-hp-composer-area"), "m351-harness-composer.png");

  // 运行中脉冲环（M356 回继承原型 h-sendpulse）：change add-harness-steer-message-dec06 起
  // **脉冲环移到独立的停止钮** `.lumir-hp-stop`（`is-running`），发送钮 MUST NOT 再加脉冲
  // （它仍可点，脉冲会读成「忙 / 不可点」）。环色读计算态 box-shadow（动画全周期颜色恒定为
  // tint，只有 spread 在动）——必须是中性灰族（原型浅主题 accent-tint），不是产品蓝
  // --accent-tint（#eef1fb）。
  await page.locator(".lumir-hp-composer .cm-content").fill("触发运行中态");
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-send")).not.toHaveClass(/is-busy/);
  await expect(page.locator(".lumir-hp-stop")).toHaveClass(/is-running/);
  const busyStyle = await page.locator(".lumir-hp-stop").evaluate((el) => {
    const s = getComputedStyle(el);
    return { animationName: s.animationName, boxShadow: s.boxShadow };
  });
  expect(busyStyle.animationName).toBe("lumir-hp-stop-pulse");
  expect(busyStyle.boxShadow).toContain("rgba(0, 0, 0, 0.05)");
  await fire(page, { type: "done" });
  await expect(page.locator(".lumir-hp-stop")).toBeHidden();
});

test("发送后焦点回 composer：点击发送钮 → 回答到达后焦点在输入区，续打字不落文档（真机场景 100 的下沉面）", async ({
  page,
}) => {
  await openPanel(page);
  const composer = page.locator(".lumir-hp-composer");
  await composer.click();
  await page.keyboard.type("caretprobe1");
  await expect(composer).toContainText("caretprobe1");

  // 点击路径（真机缺陷现场：按钮拿到 DOM 焦点，焦点留在按钮上）
  await page.locator(".lumir-hp-send").click();
  // change add-harness-steer-message-dec06：处理中的判据改看独立停止钮（发送钮不再翻成停止态）。
  await expect(page.locator(".lumir-hp-stop")).toBeVisible();
  await fire(page, { type: "text_chunk", text: "CARET-ANSWER-01" });
  await fire(page, { type: "done" });
  await expect(page.locator(".lumir-hp-msg-assistant")).toContainText("CARET-ANSWER-01");
  await expect(composer.locator(".cm-content")).toBeFocused();

  // 续打字双锁：probe 进 composer，且文档逐字节未变（焦点真的不在编辑器）
  const before = await page.locator('.editor-pane:not(:has(.lumir-harness)) .cm-content').evaluate(
    (el) =>
      (el as unknown as { cmTile: { root: { view: { state: { doc: { toString(): string } } } } } }).cmTile.root.view
        .state.doc.toString(),
  );
  await page.keyboard.type("caretback2");
  await expect(composer).toContainText("caretback2");
  const after = await page.locator('.editor-pane:not(:has(.lumir-harness)) .cm-content').evaluate(
    (el) =>
      (el as unknown as { cmTile: { root: { view: { state: { doc: { toString(): string } } } } } }).cmTile.root.view
        .state.doc.toString(),
  );
  expect(after).toBe(before);
});

test("composer 空态：与首行输入同高（2.1）+ 占位压首行行位（2.2）", async ({ page }) => {
  await openPanel(page);

  // 占位伪元素：绝对定位、压在首行行位（padding sp-5 sp-6 = 光标位）——旧实现占位自占
  // 一行，空态比输入态高出一行、光标掉到占位下方的第二行（Alex 2026-10-07 2.1/2.2）。
  const before = await page.locator(".lumir-hp-composer").evaluate((el) => {
    const s = getComputedStyle(el, "::before");
    const lineHost = el.querySelector(".cm-editor") as HTMLElement | null;
    return {
      position: s.position,
      top: s.top,
      left: s.left,
      content: s.content,
      minHeight: getComputedStyle(el).minHeight,
      lineOffsetTop: lineHost?.offsetTop ?? null, // CM 首行宿主顶 = 首行行位（含 padding-top）
    };
  });
  expect(before.position).toBe("absolute");
  expect(parseFloat(before.top)).toBeCloseTo(before.lineOffsetTop ?? -1, 0); // 占位顶 == 首行行位
  expect(before.left).toBe("12px");
  expect(before.content).not.toBe("none"); // 空态占位在场
  expect(before.minHeight).toBe("48px");

  // 2.1：首行输入后 box 高度不跳变（±0.5px；旧实现空态高出约一行 19.5px）。
  const heightOf = async () => (await page.locator(".lumir-hp-composer-box").boundingBox())?.height ?? 0;
  const emptyH = await heightOf();
  await page.locator(".lumir-hp-composer .cm-content").click();
  await page.keyboard.type("这段怎么用？");
  const filledH = await heightOf();
  expect(Math.abs(filledH - emptyH)).toBeLessThanOrEqual(0.5);
  // 输入态占位退场（is-empty 摘除）。
  await expect(page.locator(".lumir-hp-composer")).not.toHaveClass(/is-empty/);
  const afterFill = await page.locator(".lumir-hp-composer").evaluate((el) => {
    const s = getComputedStyle(el, "::before");
    return { content: s.content, isEmpty: el.classList.contains("is-empty") };
  });
  expect(afterFill.isEmpty).toBe(false);
  expect(afterFill.content).toBe("none");
});

test("工具清单：running/done 行 + ≥2 行折叠摘要可回看", async ({ page }) => {
  await openPanel(page);

  // ── 轮次一（单工具）：started = running 脉冲行 → done 翻 ✓ 行；终态后单行保持展开 ──
  await page.locator(".lumir-hp-composer .cm-content").fill("读一下笔记");
  await page.locator(".lumir-hp-send").click();
  await fire(page, { type: "tool_call", name: "vault_read", status: "started", summary: '{"path":"harness-note.md"}' });
  const tools = page.locator(".lumir-hp-msg-assistant .lumir-hp-tools");
  await expect(tools).toHaveCount(1);
  const row = tools.locator(".lumir-hp-tool-row");
  await expect(row).toHaveCount(1);
  await expect(row).toHaveClass(/is-running/);
  // M406 起行文本是三段式（名徽章 + 人话化参数 + 可选尾注）：running 行 = 名 + 参数。
  await expect(row.locator(".lumir-hp-tool-name")).toHaveText("vault_read");
  await expect(row.locator(".lumir-hp-tool-args")).toHaveText("harness-note.md");
  await expect(row.locator(".lumir-hp-tool-pulse")).toHaveCount(1);
  await fire(page, { type: "tool_call", name: "vault_read", status: "done", summary: "成功" });
  await expect(row).toHaveClass(/is-done/);
  // 成功侧 done 摘要恒为固定串（零信息量），M406 起不上屏：done 行 = ✓ + 名 + 参数
  // （参数取 started 那份——done 不带参数摘要；判定见 src/harness-panel.ts appendToolCall）。
  await expect(row.locator(".lumir-hp-tool-name")).toHaveText("vault_read");
  await expect(row.locator(".lumir-hp-tool-args")).toHaveText("harness-note.md");
  await expect(row.locator(".lumir-hp-tool-out")).toHaveCount(0); // 成功行无尾注
  await expect(row.locator(".lumir-hp-tool-ic svg")).toHaveCount(1); // ✓
  await fire(page, { type: "done" });
  await expect(tools.locator(".lumir-hp-tool-summary")).toHaveCount(0); // 单行不折叠
  await expect(row).toBeVisible();

  // ── 轮次二（两个工具）：终态折叠为摘要钮；点击展开回看、再点收回 ──
  await page.locator(".lumir-hp-composer .cm-content").fill("再搜一遍");
  await page.locator(".lumir-hp-send").click();
  await fire(page, { type: "tool_call", name: "vault_search", status: "started", summary: '{"query":"笔记"}' });
  await fire(page, { type: "tool_call", name: "vault_search", status: "done", summary: "成功" });
  await fire(page, { type: "tool_call", name: "vault_read", status: "started", summary: '{"path":"harness-note.md"}' });
  await fire(page, { type: "tool_call", name: "vault_read", status: "done", summary: "成功" });
  await fire(page, { type: "text_chunk", text: "搜完了。" });
  await fire(page, { type: "done" });

  const tools2 = page.locator(".lumir-hp-msg-assistant").nth(1).locator(".lumir-hp-tools");
  await expect(tools2).toHaveCount(1);
  const summary = tools2.locator(".lumir-hp-tool-summary");
  await expect(summary).toHaveCount(1);
  await expect(summary).toContainText("2 个工具调用 · 全部完成");
  await expect(summary).toHaveAttribute("aria-expanded", "false");
  const rows2 = tools2.locator(".lumir-hp-tool-row");
  await expect(rows2).toHaveCount(2);
  await expect(rows2.nth(0)).toBeHidden();
  await expect(rows2.nth(1)).toBeHidden();
  await summary.click();
  await expect(summary).toHaveAttribute("aria-expanded", "true");
  await expect(rows2.nth(0)).toBeVisible();
  await expect(rows2.nth(0).locator(".lumir-hp-tool-name")).toHaveText("vault_search");
  await expect(rows2.nth(0).locator(".lumir-hp-tool-args")).toHaveText("笔记");
  await expect(rows2.nth(1)).toBeVisible();
  await summary.click();
  await expect(rows2.nth(0)).toBeHidden();
});
