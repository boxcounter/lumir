import { expect, test, type Page } from "@playwright/test";
import { expectScreenshot } from "./expect-screenshot";
import { stubTauri, type VaultFixture } from "./tauri-stub";
import { providerEntry, standardProviders } from "./provider-config";
// Guards: openspec:harness/模型选择
// Guards: openspec:harness/思考程度选择
// Guards: openspec:harness/上下文用量显示与触顶处理
// Guards: openspec:harness/发送与停止
// Guards: openspec:harness/复制消息
// Guards: openspec:harness/审批档位
// Guards: openspec:harness/进度呈现
// Guards: openspec:harness/Harness composer、空态与运行提示排版
// Guards: openspec:typography/字号步进的运行期口径

const PROVIDERS = {
  kimi: providerEntry("kimi", {
    api_key: "test-key-visual",
    model: "k2",
    models: [
      { id: "k2", effort: false, window: 262144 },
      { id: "kimi-k3", effort: true, window: 1048576 },
    ],
  }),
  deepseek: providerEntry("deepseek", {
    api_key: "test-key-visual",
    models: [{ id: "d", effort: true, window: 131072 }],
  }),
  mock: providerEntry("mock", { fixture: "f.json" }),
};

// M347 composer 控制行 + 复制 + 进度：合并选择器 chip（M373：model · effort 双读数 +
// 三维单浮层 + mock 可选列表隐藏 + effort 不支持置灰/段禁用/hover hint）、ctx% 读数
//（usage 事件消费 / 超阈值高亮 + hover 泡——M373 起含义句 D395 常驻、越线追加警示句 D335）、
// 发送钮两态（处理中 = 停止，停止钩子 M348 对接面桩期未注册——点击只走状态机）、不定态
// 进度条 + 阶段指示两档、消息复制钮（hover 浮现，复制源 = 源文本非渲染 HTML）。
// M370 起 ctx 读数改「{ctx}% · {cache}%」双裸读数（分隔符小圆点 U+00B7 与 modeline 同款；
// cache 侧纯前端消费）、ⓘ 钮移除、警示说明改越线时 hover 读数翻出（D377 随 ⓘ 退场）。
// M378 起 hover hint 改带当时实际值的多行（第一行 context window usage = D395、
// 第二行缓存命中率 = D401 / D465，越线时 D335 警示句追加在其下）并按面板边界收编（窄 pane 左缘
// 不被 overflow:hidden 裁）；harness pane 内容字号支持 ⌘+/- 步进。
// **M627 起字号是「一套设置」**：⌘+/-/0 同时作用于编辑器与 harness 面板（面板按同一缩放比
// 缩放自己的字号阶梯），焦点在哪都不影响结果——M378 的「焦点在哪个 pane 就只缩哪个」已废止。
// **M443 起**：控制行 cache 读数改**会话累计**（事件键 `cache_pct_session`，旧 `cache_pct`
// 退役）；气泡补第三行「本回合缓存命中」（`cache_pct_turn`，带成因句 D453/D454）与第四行
// 「缓存写入」（`cache_write_tokens`，为 0 整行不渲染）。
// **M526 起**：零态快照 `has_usage: false`（从未发过请求的会话）读数区整体隐藏——「0% · 0%」
// 虚报口径退场，clamp 用例须先注 usage 才有读数可 hover；气泡各行进 tokens 形态（绝对值
// `input_tokens` / `cached_tokens[_session]` / `context_window` 在场时：D463 上下文已用/上限
// + 百分比、D465 会话累计命中、D466 本回合命中，缺键降级回 D395/D401/D452 百分比形态）。
// **M532 起**：气泡内全部 tokens 数字走 k/m 单位（≥1,000,000 → m、≥1,000 → k、千位以下原值
// 直出，小数截断到 0.1 档；D463 的已用/上限、D464 的已用、D465/D466 的命中、D455 的写入两值
// 同一函数），控制行百分比读数不变。
// **M533 起**：气泡行集精简为「上下文用量行（D463 / 降级 D464 / 旧载荷 D395）+ 会话缓存命中率
// 行（D465，只百分比）+ 越线警示行（D335，改说「下一轮对话将自动压缩」且不复述百分比）」——
// 本回合命中行 / 缓存写入行 / 两句成因句退场（`cache_pct_turn` / `cache_note` /
// `cache_write_tokens` 仍进 wire 留存，载荷里照旧带着、前端映射也照旧，只是没有上屏行）；
// k/m 单位因此只剩用量行在用。
// M351 起按新 DOM：composer 收进 .lumir-hp-composer-box（控制行 .lumir-hp-ctl 在容器底）、
// chip/浮层挪进 wrapper（a11y 修复）、发送钮图标化（两态 SVG glyph + aria-label 文案）。
// M363 起控制行插入思考 chip wrapper；M373 起双 chip 合一（.lumir-hp-effwrap 退役，
// effort 读数并入 .lumir-hp-model）。
// 消息区 / composer / 工具清单的**视觉还原**断言在 m351 场景，本场景只守行为不变量。
// M373 保真条款 b：合并 chip 关键形态写成本场景的 computed-style 断言（24px 高、r5、
// 11.5px、max-width 224px、U+00B7 分隔、model 名单独截断保 effort）——CI 结构层可判。
//
// 全部断言是**结构断言**（在场性 / 文案 / 状态 / 调用记录 / 计算样式）——本场景不碰任何
// 像素基线（批次末统一重建是 HP4 的面，tower 指令禁止 --update）。面板打开是纯前端路径，
// 事件经 __fireHarnessEvent 从桩侧注入（stubTauri 的 listen 闭包不可达，这里经暴露的
// runCallback + 自己记录的 handler id 送达，与既有 __fireMenuCommand 同机制）。

const DOC = "# 控制行笔记\n\n第一段，给上下文 chip 一个视口口径。\n";

const VAULT: VaultFixture = {
  entries: [{ path: "harness-note.md", kind: "file", size: DOC.length, mtime_ms: 0 }],
  files: { "harness-note.md": DOC },
  links: {},
};

/** M347 场景桩：在 stubTauri 的 init script 之后运行（addInitScript 按注册序执行，
 *  __TAURI_INTERNALS__ 已就位）：
 *   1. config_get 补 `[harness]` 段（通用 stub 不认识 harness 配置——不补则 chip 按
 *      「不伪造读数」口径隐藏；M373 起带 model 维度：kimi 两档（k2 不支持 effort）、
 *      deepseek 一档，mock 无模型维度（与 Rust HarnessMockConfig 同形）；
 *   2. harness_state 零态桩（同 m303）+ thinking 字段（M363 契约 {level, supported}；
 *      M373 起 supported 按桩内当前 provider+model 模拟 schema 判定：kimi/k2 → false）；
 *   3. harness_send / harness_set_thinking_effort / config_set_value 调用记录
 *      （写回判据 = 参数逐字，不看副作用）；
 *   4. harness:event 注入钩子（记录 listen 的 handler id，经 runCallback 送达）；
 *   5. 剪贴板 writeText 桩（__copied 记录写入内容——复制源的判据面）。 */
async function stubHarnessComposer(page: Page): Promise<void> {
  await page.addInitScript((providers) => {
    (window as unknown as Record<string, unknown>).__VISUAL_PROVIDERS = providers;
  }, PROVIDERS);
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    const internals = w.__TAURI_INTERNALS__;
    const origInvoke = internals.invoke;
    w.__providerWrites = [];
    w.__effortWrites = [];
    w.__sentMessages = [];
    w.__harnessEventHandlerIds = [];
    // 桩内会话态：当前 provider + model（config 写回后由面板经 refreshThinkingState 重取，
    // supported 据此模拟 schema 的逐模型 effort 声明——kimi/k2 = false，其余 = true）。
    let curProvider = "mock";
    let curModel = "";
    internals.invoke = async (cmd: string, args: any) => {
      if (cmd === "config_set_value") {
        w.__providerWrites.push({ section: args.section, key: args.key, value: args.value });
        if (args.key === "provider") curProvider = args.value;
        if (args.key === "providers.kimi.model") curModel = args.value;
        return null;
      }
      if (cmd === "harness_set_thinking_effort") {
        w.__effortWrites.push(args.effort);
        return null;
      }
      if (cmd === "harness_send") {
        w.__sentMessages.push({ parts_json: args.parts_json });
        return null;
      }
      // 停止路径（面板自 M348 起把默认停止钩子接成真实的 harnessAbort）：桩里**成功返回、
      // 不发终态事件**——相位因此停在 stopping（这正是本用例要判的子态；不拦这条会走
      // origInvoke 抛 unknown_command，钩子的 catch 立刻 finished 收口回 idle，断言必红）。
      if (cmd === "harness_abort") {
        return null;
      }
      // harness_state：通用 stub 不认识这条命令（走 origInvoke 会抛 unknown_command），
      // 在链条最前拦截——零态桩与 Rust StateSnapshot::empty 同形（同 m303）+ thinking。
      // M526：usage 带 `has_usage: false`（从未发过请求的会话）——读数区整体隐藏的判据输入。
      if (cmd === "harness_state") {
        const supported = !(curProvider === "kimi" && curModel === "k2");
        return JSON.stringify({
          messages: [],
          usage: { ctx_pct: 0, cache_pct_session: 0, has_usage: false },
          pending_approval: null,
          warn_ctx_pct: 85,
          thinking: { level: "high", supported },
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
  });
}

test("composer 控制行：合并选择器三维写回 / 形态合同 / ctx 读数 hover / 发送钮两态 / 消息复制", async ({
  page,
}) => {
  await stubTauri(page, VAULT);
  await stubHarnessComposer(page);
  await page.goto("/");

  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  const panel = page.locator(".lumir-harness");
  await expect(panel).toBeVisible();

  // ── composer 区结构（M351，原型 .h-box/.h-ctl）：box = [composer][ctl]；
  //    ctl = [合并选择器 chip（wrapper）][权限 chip（wrapper）][ctx 读数（wrapper）][spacer][图标发送钮]
  //    （M373：双 chip 合一，.lumir-hp-effwrap 退役；M414：权限 chip 进第三位，思考 chip 之后、
  //     ctx 读数之前）──
  const boxOrder = await page.locator(".lumir-hp-composer-box > *").evaluateAll((els) =>
    els.map((el) => el.classList[0]),
  );
  expect(boxOrder).toEqual(["lumir-hp-composer", "lumir-hp-ctl"]);
  const ctlOrder = await page.locator(".lumir-hp-ctl > *").evaluateAll((els) =>
    els.map((el) => el.classList[0]),
  );
  // change add-harness-steer-message-dec06：独立停止钮插在发送钮左侧（design §5 的子项顺序）。
  // change harness-composer-and-tips-dec17：上下文标签进底栏（模式选择器之后、ctx 读数之前），展开钮在停止钮之前。
  expect(ctlOrder).toEqual([
    "lumir-hp-modelwrap",
    "lumir-hp-permwrap",
    "lumir-hp-chip",
    "lumir-hp-ctxwrap",
    "lumir-hp-ctl-spacer",
    "lumir-hp-expand",
    "lumir-hp-stop",
    "lumir-hp-send",
  ]);

  // ── 合并选择器 chip：双读数（mock 无模型维度 → model 读数回落 provider id）/
  //    D393 读屏名 / 形态合同（保真条款 b：24px、r5、11.5px、224px、U+00B7、截断结构）──
  const modelChip = page.locator(".lumir-hp-model");
  await expect(modelChip).toBeVisible();
  await expect(modelChip.locator(".lumir-hp-model-name")).toHaveText("mock");
  await expect(modelChip.locator(".lumir-hp-model-sep")).toHaveText("·"); // U+00B7
  await expect(modelChip.locator(".lumir-hp-eff-reading")).toHaveText("High");
  await expect(modelChip).toHaveAttribute(
    "title",
    "模型：mock · 思考程度：High（点击切换）",
  );
  // 形态合同（computed-style）：现行 chip 配方逐值 + 截断只落 model 名。
  const chipStyle = await modelChip.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      height: s.height,
      borderRadius: s.borderRadius,
      fontSize: s.fontSize,
      maxWidth: s.maxWidth,
    };
  });
  expect(chipStyle).toEqual({
    height: "24px",
    borderRadius: "5px",
    fontSize: "11.5px",
    maxWidth: "224px",
  });
  const nameStyle = await modelChip.locator(".lumir-hp-model-name").evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      overflow: s.overflow,
      textOverflow: s.textOverflow,
      flexGrow: s.flexGrow,
      minWidth: s.minWidth,
    };
  });
  expect(nameStyle).toEqual({
    overflow: "hidden",
    textOverflow: "ellipsis",
    flexGrow: "1",
    minWidth: "0px",
  });
  // effort 读数与分隔符 flex:none —— 截断只发生在 model 名一侧，effort 永远保住。
  for (const sel of [".lumir-hp-model-sep", ".lumir-hp-eff-reading", ".lumir-hp-model-chev"]) {
    const flex = await modelChip.locator(sel).evaluate(
      (el) => getComputedStyle(el).flexShrink,
    );
    expect(flex, sel).toBe("0");
  }

  // ── 合并浮层：三维分段（Provider 段 mock 已隐藏）/ 选定不自动关 / provider 写回 ──
  await modelChip.click();
  const selPop = page.locator(".lumir-hp-selpop");
  await expect(selPop).toBeVisible();
  await expect(selPop).toHaveAttribute("aria-label", "模型与思考程度");
  const secs = selPop.locator(".lumir-hp-selpop-sec");
  // 当前 provider = mock（无模型维度）→ 段 = Provider + 思考程度 两段。
  await expect(secs).toHaveCount(2);
  await expect(secs.nth(0).locator(".lumir-hp-selpop-label")).toHaveText("提供商");
  await expect(secs.nth(1).locator(".lumir-hp-selpop-label")).toHaveText("思考程度");
  // mock 隐藏：provider 段只列 kimi / deepseek（闭集合 ∩ 已配置 − mock）。
  const provItems = secs.nth(0).locator(".lumir-hp-selpop-item");
  await expect(provItems).toHaveCount(2);
  await expect(provItems).toHaveText([/kimi/, /deepseek/]);
  // 当前 provider = mock（可选列表已隐藏）→ provider 段无当前项；effort 段当前项 = High。
  await expect(secs.nth(0).locator(".lumir-hp-selpop-item.is-current")).toHaveCount(0);
  await expect(secs.nth(1).locator(".lumir-hp-selpop-item.is-current")).toHaveCount(1);
  await expect(secs.nth(1).locator(".lumir-hp-selpop-item.is-current")).toContainText("High");

  // 选 kimi —— provider 写回 + 浮层不自动关（Alex 裁决）+ 模型段随之出现。
  await provItems.nth(0).click(); // 选 kimi
  await expect(selPop).toBeVisible();
  await expect(modelChip.locator(".lumir-hp-model-name")).toHaveText("k2");
  // 切 provider 不抹 effort：读数仍是 High。
  await expect(modelChip.locator(".lumir-hp-eff-reading")).toHaveText("High");
  let writes = await page.evaluate(() => (window as unknown as { __providerWrites: unknown[] }).__providerWrites);
  expect(writes).toEqual([{ section: "harness", key: "provider", value: "kimi" }]);
  // provider 段的当前项现在 = kimi（三维统一的勾选 + tint 表达）。
  await expect(secs.nth(0).locator(".lumir-hp-selpop-item.is-current")).toHaveCount(1);
  await expect(secs.nth(0).locator(".lumir-hp-selpop-item.is-current")).toContainText("kimi");
  // 模型段出现（kimi 的两档），当前项 = k2。
  await expect(secs).toHaveCount(3);
  await expect(secs.nth(1).locator(".lumir-hp-selpop-label")).toHaveText("模型");
  const modelItems = secs.nth(1).locator(".lumir-hp-selpop-item");
  await expect(modelItems).toHaveCount(2);
  await expect(modelItems.nth(0)).toContainText("k2");
  await expect(secs.nth(1).locator(".lumir-hp-selpop-item.is-current")).toHaveCount(1);

  // 选模型 kimi-k3 —— 点分嵌套键写回 providers.kimi.model；chip 读数翻转、浮层仍开着。
  await modelItems.nth(1).click(); // kimi-k3
  await expect(selPop).toBeVisible();
  await expect(modelChip.locator(".lumir-hp-model-name")).toHaveText("kimi-k3");
  writes = await page.evaluate(() => (window as unknown as { __providerWrites: unknown[] }).__providerWrites);
  expect(writes).toEqual([
    { section: "harness", key: "provider", value: "kimi" },
    { section: "harness", key: "providers.kimi.model", value: "kimi-k3" },
  ]);

  // 选回 k2（schema 声明 effort=false）→ 不支持态：读屏名换 D390、读数置灰、
  // hover hint（D394）翻出、浮层 effort 段禁用 + D390 说明句。
  await modelItems.nth(0).click(); // k2
  await expect(modelChip).toHaveAttribute("title", "当前模型不支持思考程度调节");
  const effReading = modelChip.locator(".lumir-hp-eff-reading");
  await expect(effReading).toHaveClass(/is-disabled/);
  const effHint = page.locator(".lumir-hp-effhint");
  await expect(effHint).toBeHidden();
  await effReading.hover();
  await expect(effHint).toBeVisible();
  await expect(effHint).toContainText("k2");
  await expect(effHint).toContainText("不支持思考程度调节");
  await page.mouse.move(10, 10);
  await expect(effHint).toBeHidden();
  // 浮层 effort 段整段禁用：项无 hover 反应、段尾挂 D390 说明句。
  const effSec = secs.nth(2);
  await expect(effSec).toHaveClass(/is-disabled/);
  await expect(effSec.locator(".lumir-hp-selpop-hint")).toHaveText("当前模型不支持思考程度调节");

  // 选回 kimi-k3（effort=true）→ 支持态恢复（读屏名回 D393）→ 选 Max 写会话。
  await modelItems.nth(1).click(); // kimi-k3
  await expect(modelChip).toHaveAttribute(
    "title",
    "模型：kimi-k3 · 思考程度：High（点击切换）",
  );
  await expect(effSec).not.toHaveClass(/is-disabled/);
  await effSec.locator(".lumir-hp-selpop-item").nth(2).click(); // Max
  const effortWrites = await page.evaluate(
    () => (window as unknown as { __effortWrites: unknown[] }).__effortWrites,
  );
  expect(effortWrites).toEqual(["max"]);
  await expect(modelChip.locator(".lumir-hp-eff-reading")).toHaveText("Max");
  await expect(modelChip).toHaveAttribute(
    "title",
    "模型：kimi-k3 · 思考程度：Max（点击切换）",
  );
  // 选定不关浮层（effort 选择后浮层仍在）。
  await expect(selPop).toBeVisible();

  // 浮层外交互收起。
  await page.locator(".lumir-hp-transcript").click();
  await expect(selPop).toBeHidden();

  // ── ctx% 读数（M370 双裸读数 + M373 hover 常驻 + M378 两行带当时实际值；M526：零态快照
  //    `has_usage: false` ⇒ 从未发过请求的会话读数区整体隐藏——「0% · 0%」虚报口径的判据）──
  const ctxRead = page.locator(".lumir-hp-ctx");
  const ctxWrap = page.locator(".lumir-hp-ctxwrap");
  const ctxPop = page.locator(".lumir-hp-ctxpop");
  await expect(ctxWrap).toBeHidden(); // 空会话不假读数：控制行不渲染「0% · 0%」
  await expect(ctxRead).not.toHaveClass(/is-warn/);
  await expect(ctxPop).toBeHidden();

  // ── 发送 / 停止两钮 + 进度条/阶段指示：空闲只有发送钮；处理中停止钮出现；done → 回 idle ──
  // M351 图标化：发送钮面是 ↑ SVG glyph。change add-harness-steer-message-dec06 起**恒为发送
  // 动作**（glyph 恒 ↑、不加 is-busy 脉冲、处理中仍可点 = 发 steer）；■ 与脉冲环移到独立的
  // 停止钮 `.lumir-hp-stop`（idle 时 hidden，零像素占位；stopping 时 :disabled）。
  const sendBtn = page.locator(".lumir-hp-send");
  const sendGo = page.locator(".lumir-hp-send-go");
  const stopBtn = page.locator(".lumir-hp-stop");
  await expect(sendBtn).toHaveAttribute("aria-label", "发送");
  await expect(sendGo).toBeVisible();
  await expect(stopBtn).toBeHidden(); // idle：停止钮零像素占位
  await page.locator(".lumir-hp-composer .cm-content").fill("这段会触发压缩吗");
  await sendBtn.click(); // 空闲相位 = 发送
  await expect(sendBtn).toHaveAttribute("aria-label", "发送"); // 发送钮恒为发送动作
  await expect(sendGo).toBeVisible(); // glyph 恒 ↑，MUST NOT 再切 ■ 态
  await expect(sendBtn).not.toHaveClass(/is-busy/); // 运行中 MUST NOT 加脉冲
  await expect(sendBtn).toBeEnabled(); // 处理中仍可点（发 steer）
  await expect(stopBtn).toBeVisible();
  await expect(stopBtn).toHaveAttribute("aria-label", "停止");
  await expect(stopBtn).toHaveClass(/is-running/); // 脉冲环在停止钮上
  await expect(page.locator(".lumir-hp-progress")).toBeVisible();
  await expect(page.locator(".lumir-hp-stage")).toHaveText("等待响应…");
  // 阶段指示第二档：首个 text_chunk 到达 → 「生成中」。
  await page.evaluate(() =>
    (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent({
      type: "text_chunk",
      text: "初步回答",
    }),
  );
  await expect(page.locator(".lumir-hp-stage")).toHaveText("正在生成回复…");
  // usage 事件注入须落在**开轮窗口**（M374 轮次闸门：sent 之后、done 之前，关闭期的 usage
  // 一律丢弃）——M374 起本场景的 usage 断言都在发送后、终态前完成。
  // usage 事件越阈值 → 高亮 + hover 泡两行（M526：绝对值在场 ⇒ D463 的 tokens 形态；M533：
  // 命中率行只出百分比、本回合行与缓存写入行已退场）+ 警示句（D335）追加在最下。
  // `has_usage: true` 是真读数的门；载荷仍带着退场三组读数（映射不裁，见 harness-panel.ts）。
  await page.evaluate(() =>
    (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent({
      type: "usage",
      ctx_pct: 86,
      cache_pct_session: 60,
      cache_pct_turn: 50,
      cache_write_tokens: 6174,
      cache_write_tokens_session: 12044,
      cache_note: "block_dilution",
      input_tokens: 112722,
      cached_tokens: 6000,
      cached_tokens_session: 10300,
      context_window: 131072,
      has_usage: true,
    }),
  );
  // 控制行主读数带的是**会话累计** 60%（不是单回合 50%）——本 change 要防的「大块摊薄把
  // 主读数打到低位」在这条断言上有区分度。
  await expect(ctxRead).toHaveText("86% · 60%");
  await expect(ctxRead).toHaveClass(/is-warn/);
  await ctxWrap.hover();
  await expect(ctxPop).toBeVisible();
  // 第一行 = tokens 形态（M526：已用/上限 tokens + 百分比同句，取代 M378 的百分比形态 D395；
  // M532：数字走 k/m 单位——112722 → 112.7k、131072 → 131k）。
  await expect(ctxPop.locator(".lumir-hp-ctxpop-meaning")).toHaveText(
    "上下文：已用 112.7k / 131k tokens（86%）",
  );
  // 第二行 = 会话缓存命中率**只出百分比**（M533 精简，口径限定词收敛为「（会话）」；
  // `cached_tokens_session` 在场也不进这一行——那就是本 mission 的 supersede）。
  await expect(ctxPop.locator(".lumir-hp-ctxpop-cache")).toHaveText("缓存命中率（会话）：60%");
  // 退场三组读数不上屏（M533）：本回合命中行 / 缓存写入行整行不在，成因句也不在任何行里。
  await expect(ctxPop.locator(".lumir-hp-ctxpop-cache-turn")).toHaveCount(0);
  await expect(ctxPop.locator(".lumir-hp-ctxpop-cache-write")).toHaveCount(0);
  // 气泡恰好三行（两条含义句 + 警示句）——行数断言是「没有多出别的行」的总闸。
  await expect(page.locator(".lumir-hp-ctxpop > div")).toHaveCount(3);
  // 警示句只带阈值（M533 起不再复述用量行刚显示过的 86%）。
  await expect(ctxPop.locator(".lumir-hp-ctxpop-warn")).toHaveText(
    "越过 85% 警示线——下一轮对话将自动压缩",
  );
  await expect(ctxPop).not.toContainText("被摊薄");
  // 气泡的像素基线（M443 建立的元素级判据；本场景此前只 hover 不截图）：
  // **M533 改了行集 ⇒ 既有基线必失配**——新实图另存主仓 test-results/m533-ctxpop-slim/
  // 供 Alex 过目，基线更新是人肉裁决点（见 tests/visual/README.md 的「更新基线」）。
  const typography = await ctxPop.evaluate((el) => {
    const popStyle = getComputedStyle(el);
    const composerStyle = getComputedStyle(document.querySelector(".lumir-hp-composer")!);
    return {
      popFontSize: popStyle.fontSize,
      popLineHeight: popStyle.lineHeight,
      popFontWeight: popStyle.fontWeight,
      popLetterSpacing: popStyle.letterSpacing,
      composerFontSize: composerStyle.fontSize,
      composerLineHeight: composerStyle.lineHeight,
      children: [...el.children].map((child) => {
        const style = getComputedStyle(child);
        return { fontSize: style.fontSize, lineHeight: style.lineHeight };
      }),
    };
  });
  expect(typography).toEqual({
    popFontSize: "12px",
    popLineHeight: "18px",
    popFontWeight: "400",
    popLetterSpacing: "normal",
    composerFontSize: "15px",
    composerLineHeight: "23.7px",
    children: [
      { fontSize: "12px", lineHeight: "18px" },
      { fontSize: "12px", lineHeight: "18px" },
      { fontSize: "12px", lineHeight: "18px" },
    ],
  });
  await expectScreenshot(ctxPop, "m347-ctxpop-cache-metrics.png");
  await page.mouse.move(10, 10);
  await expect(ctxPop).toBeHidden();
  // 低于阈值 → 高亮退场、警示句退场；本回合冷启动（cached==0）与写入为 0 两条此刻都**没有
  // 任何上屏面**（M533 后它们只活在留存里）——本步判「行集不随这些值变化」。
  await page.evaluate(() =>
    (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent({
      type: "usage",
      ctx_pct: 60,
      cache_pct_session: 55,
      cache_pct_turn: 0,
      cache_write_tokens: 0,
      cache_write_tokens_session: 12044,
      cache_note: "cold_start",
      input_tokens: 78643,
      cached_tokens: 0,
      cached_tokens_session: 10300,
      context_window: 131072,
      has_usage: true,
    }),
  );
  await expect(ctxRead).toHaveText("60% · 55%");
  await expect(ctxRead).not.toHaveClass(/is-warn/);
  await ctxWrap.hover();
  await expect(ctxPop).toBeVisible();
  // 第二档读数：78643 → 78.6k、131072 → 131k（M532）。
  await expect(ctxPop.locator(".lumir-hp-ctxpop-meaning")).toHaveText(
    "上下文：已用 78.6k / 131k tokens（60%）",
  );
  await expect(ctxPop.locator(".lumir-hp-ctxpop-cache")).toHaveText("缓存命中率（会话）：55%");
  await expect(ctxPop.locator(".lumir-hp-ctxpop-cache-turn")).toHaveCount(0);
  await expect(ctxPop.locator(".lumir-hp-ctxpop-cache-write")).toHaveCount(0);
  await expect(page.locator(".lumir-hp-ctxpop > div")).toHaveCount(2); // 未越线 ⇒ 只有两条含义句
  await expect(ctxPop).not.toContainText("非异常"); // 成因句退场（D453 不再有落点）
  await expect(ctxPop.locator(".lumir-hp-ctxpop-warn")).toHaveCount(0); // 警示句退场
  await page.mouse.move(10, 10);
  await expect(ctxPop).toBeHidden();
  // 停止点击（M348 桩期：只走状态机——running → stopping，连点被幂等挡下；
  // stopping 子态**停止钮**已禁用，playwright 的 actionability 会拒点——force 模拟真实双击的
  // 第二次落下）。发送钮在 stopping 下仍可点（发 steer），因此不再是「禁用」判据。
  await stopBtn.click();
  await expect(stopBtn).toBeDisabled();
  await stopBtn.click({ force: true });
  await expect(stopBtn).toBeDisabled();
  await expect(sendBtn).toBeEnabled(); // 发送钮恒可点（stopping 期间发 steer）
  // done 收口：停止钮离场、进度条退场、消息定稿。
  await page.evaluate(() =>
    (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent({ type: "done" }),
  );
  await expect(sendBtn).toHaveAttribute("aria-label", "发送");
  await expect(sendGo).toBeVisible();
  await expect(stopBtn).toBeHidden();
  await expect(sendBtn).not.toHaveClass(/is-busy/);
  await expect(page.locator(".lumir-hp-progress")).toBeHidden();
  await expect(page.locator(".lumir-hp-msg-assistant")).toContainText("初步回答");
  const sent = await page.evaluate(() => (window as unknown as { __sentMessages: unknown[] }).__sentMessages);
  expect(sent).toHaveLength(1);

  // ── 消息复制：hover 浮现；复制源 = 源文本（agent = 模型原始输出，非渲染 HTML）──
  await page.locator(".lumir-hp-msg-assistant").hover();
  const assistantCopy = page.locator(".lumir-hp-msg-assistant .lumir-hp-copy");
  await expect(assistantCopy).toBeVisible();
  await assistantCopy.click();
  await expect(assistantCopy).toHaveText("✓ 已复制");
  let copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toEqual(["初步回答"]);
  // 用户消息：复制源 = 发送前原始输入。
  await page.locator(".lumir-hp-msg-user").hover();
  const userCopy = page.locator(".lumir-hp-msg-user .lumir-hp-copy");
  await expect(userCopy).toBeVisible();
  await userCopy.click();
  copied = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
  expect(copied).toEqual(["初步回答", "这段会触发压缩吗"]);
});

test("档位与沙箱 chip：短名 + 级别标记 / 两组浮层全名 + 释义 / 写回策略文件 / 确认框 / 选定不关浮层", async ({
  page,
}) => {
  // design §2 的呈现口径（change replace-permission-modes-with-review-tiers-dec12；短名 / 全名两级沿用 M414
  // 的 Alex 2026-10-09 裁决）：chip 面 = 档位**短名**，沙箱不是严格时追加标记（「· 宽松」；「· 无沙箱」醒目色）；
  // 浮层分「审批」「沙箱」两组，每项 = 全名 + 一行释义。写入面 = 后端直写 vault 策略文件的两条命令
  // （`harness_set_tier` / `harness_set_sandbox`，桩的 `__harnessPolicyWrites` 记账），不再经配置键。
  await stubTauri(page, VAULT);
  await stubHarnessComposer(page);
  await page.goto("/");

  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();

  // ── chip 读数 = 短名（D1255 = 审查）+ 读屏名 / title = D1261 + D1262（档位全名、该档释义、级别全名）──
  const permChip = page.locator(".lumir-hp-perm");
  const mark = permChip.locator(".lumir-hp-perm-mark");
  await expect(permChip).toBeVisible();
  await expect(permChip).toHaveAttribute("aria-haspopup", "menu");
  await expect(permChip.locator(".lumir-hp-perm-name")).toHaveText("审查");
  await expect(mark, "严格是缺省级别：不追加标记").toBeHidden();
  const label1 = "审批档位：审查代批（点击切换）· 越界动作由审查模型判断，必要时问你 · 沙箱：严格";
  await expect(permChip).toHaveAttribute("title", label1);
  await expect(permChip).toHaveAttribute("aria-label", label1);
  // 形态合同（computed-style）：与合并 chip 同一份配方（24px / r5 / 11.5px）。
  const permStyle = await permChip.evaluate((el) => {
    const s = getComputedStyle(el);
    return { height: s.height, borderRadius: s.borderRadius, fontSize: s.fontSize };
  });
  expect(permStyle).toEqual({ height: "24px", borderRadius: "5px", fontSize: "11.5px" });

  // ── 点开浮层：两组，项 = 全名 + 释义；当前项 .is-current + aria-checked ──
  await permChip.click();
  const permPop = page.locator(".lumir-hp-permpop");
  await expect(permPop).toBeVisible();
  await expect(permPop).toHaveAttribute("aria-label", "审批档位与沙箱");
  const groups = permPop.locator('[role="group"]');
  await expect(groups).toHaveCount(2);
  await expect(groups.nth(0)).toHaveAccessibleName("审批");
  await expect(groups.nth(1)).toHaveAccessibleName("沙箱");
  const items = permPop.locator(".lumir-hp-permpop-item");
  await expect(items).toHaveCount(6);
  const expectedItems: Array<[string, string, string]> = [
    ["review", "审查代批", "越界动作由审查模型判断，必要时问你"],
    ["ask", "逐个问我", "越界动作都先问你"],
    ["full", "完全放开", "越界动作直接执行，不审不问"],
    ["strict", "严格", "deny 与其他 vault 读不到；只能写本 vault、授权路径与临时目录，写到别处要提权"],
    ["permissive", "宽松", "deny 与其他 vault 读不到；写盘不限"],
    ["off", "关闭", "命令不进沙箱，能读到 deny 路径，隐私不保证"],
  ];
  for (const [index, [id, name, desc]] of expectedItems.entries()) {
    const item = items.nth(index);
    await expect(item).toHaveAttribute("data-id", id);
    await expect(item).toHaveAttribute("role", "menuitemradio");
    await expect(item.locator(".lumir-hp-permpop-name")).toHaveText(name);
    await expect(item.locator(".lumir-hp-permpop-desc")).toHaveText(desc);
  }
  for (const id of ["review", "strict"]) {
    const current = permPop.locator(`.lumir-hp-permpop-item[data-id="${id}"]`);
    await expect(current).toHaveClass(/is-current/);
    await expect(current).toHaveAttribute("aria-checked", "true");
    await expect(current.locator(".lumir-hp-permpop-check svg")).toHaveCount(1);
  }
  await expect(permPop.locator('.lumir-hp-permpop-item[data-id="ask"]')).toHaveAttribute("aria-checked", "false");
  await expect(permPop.locator('.lumir-hp-permpop-item[data-id="ask"] .lumir-hp-permpop-check svg')).toHaveCount(0);
  // 不再有「已记住的规则」段与它的滚动容器（change 退役项）。
  await expect(permPop.locator(".lumir-hp-permpop-rules, .lumir-hp-permpop-rule, .lumir-hp-permpop-ruledel")).toHaveCount(0);

  const writes = () =>
    page.evaluate(() => (window as unknown as { __harnessPolicyWrites: Array<Record<string, unknown>> }).__harnessPolicyWrites);

  // ── 选「逐个问我」：chip 读数先翻（选择先行），写回随后；浮层不自动关；不弹确认 ──
  await permPop.locator('.lumir-hp-permpop-item[data-id="ask"]').click();
  await expect(permChip.locator(".lumir-hp-perm-name")).toHaveText("问我");
  await expect(permChip).toHaveAttribute("title", /^审批档位：逐个问我（点击切换）· 越界动作都先问你 · 沙箱：严格$/);
  await expect(permPop.locator('.lumir-hp-permpop-item[data-id="ask"]')).toHaveClass(/is-current/);
  await expect(permPop).toBeVisible(); // 选定不自动关（三条关闭路径见下）
  await expect(page.locator(".ft-confirm-overlay:not([hidden])")).toHaveCount(0);
  expect(await writes()).toEqual([{ cmd: "harness_set_tier", tier: "ask" }]);

  // ── 选「宽松」：chip 追加标记「· 宽松」（常规色），写回沙箱级别 ──
  await permPop.locator('.lumir-hp-permpop-item[data-id="permissive"]').click();
  await expect(mark).toBeVisible();
  await expect(mark).toHaveText("· 宽松");
  await expect(mark).not.toHaveClass(/is-off/);
  await expect(permChip).toHaveAttribute("title", /沙箱：宽松$/);
  expect(await writes()).toEqual([
    { cmd: "harness_set_tier", tier: "ask" },
    { cmd: "harness_set_sandbox", sandbox: "permissive" },
  ]);
  const permissiveColor = await mark.evaluate((el) => getComputedStyle(el).color);

  // ── 选「关闭」：先弹确认框（默认焦点「取消」），确认后 chip 追加醒目色「· 无沙箱」 ──
  const dialog = page.locator(".ft-confirm-overlay:not([hidden]) .ft-confirm");
  await permPop.locator('.lumir-hp-permpop-item[data-id="off"]').click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("关闭沙箱后，命令能读到 deny 路径和其他 vault，隐私不保证。确定吗？");
  await expect(dialog.locator(".ft-confirm-cancel")).toBeFocused();
  expect((await writes()).length, "确认之前不写策略文件").toBe(2);
  await dialog.locator(".ft-confirm-ok").click();
  await expect(dialog).toBeHidden();
  await expect(mark).toHaveText("· 无沙箱");
  await expect(mark).toHaveClass(/is-off/);
  expect(await mark.evaluate((el) => getComputedStyle(el).color), "「无沙箱」取醒目色，与「宽松」的常规色不同").not.toBe(permissiveColor);
  await expect(permPop).toBeVisible();
  expect((await writes()).at(-1)).toEqual({ cmd: "harness_set_sandbox", sandbox: "off" });
  // 沙箱关闭的常驻提示（既有口径）随状态重取出现。
  await expect(page.locator(".lumir-hp-sandbox-note")).toContainText("沙箱已关闭");

  // ── 合并 chip 与浮层互斥：开一个即收另一个 ──
  await page.locator(".lumir-hp-model").click();
  await expect(page.locator(".lumir-hp-selpop")).toBeVisible();
  await expect(permPop).toBeHidden();
  // ── Esc 收浮层（面板不收：焦点回到 chip，浮层收起是面板内第一段） ──
  await page.keyboard.press("Escape");
  await expect(page.locator(".lumir-hp-selpop")).toBeHidden();
  await expect(page.locator(".lumir-harness")).toBeVisible();
});

test("ctx hover 泡边界收编：窄面板下完整可见（三主题），不越出面板可视区", async ({ page }) => {
  // M378 根因的复现条件：浮层默认右锚 right:-18px、宽度下限 224px（向左延 ~206px），祖先
  // .lumir-harness 有 overflow:hidden——面板窄时浮层左缘被裁（Alex「hint 显示不全」）。
  // 740px 宽视口在 composer 新外侧留白下仍把 harness pane 压到默认锚必溢出左缘；
  // 每条主题下量浮层边界 ⊆ 面板边界，并量「未收编左缘」作证断言非空转。
  await page.setViewportSize({ width: 740, height: 600 });
  await stubTauri(page, VAULT);
  await stubHarnessComposer(page);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  const panel = page.locator(".lumir-harness");
  await expect(panel).toBeVisible();
  // change harness-composer-and-tips-dec17：上下文标签保留最小宽度（降级为文件名，不隐藏）后会把 ctx 读数推右约 22px，
  // 窄板下默认锚的浮层左缘落回面板内（实测 unclamped 511.08 vs panel 488.5），本测复现条件消失；本测的几何对象是 ctx 浮层的
  // 边界收编，与上下文标签无关，故隐去标签还原当时的读数位置。
  await page.addStyleTag({ content: ".lumir-hp-chip { display: none; }" });
  const ctxWrap = page.locator(".lumir-hp-ctxwrap");
  const ctxPop = page.locator(".lumir-hp-ctxpop");

  // M526：零态快照 `has_usage: false` 读数区整体隐藏——先开一轮注一条带 usage 的事件让
  // 读数在场，再验浮层收编（本测的几何对象是纯浮层边界，与读数内容无关；usage 注入须落在
  // 开轮窗口，M374 轮次闸门同第一个用例）。**读数刻意取个位百分比**（6% · 5%）：读数件宽必须
  // 与零态「0% · 0%」同宽（47.6px）——本测的窄板复现裕量只有约 8px，双位数读数会把
  // unclamped 左缘推出面板左缘、让复现条件失稳（M526 探针实测：61.2px 宽即断言空转）。
  await page.locator(".lumir-hp-composer .cm-content").fill("浮层几何探针");
  await page.locator(".lumir-hp-send").click();
  await page.evaluate(() =>
    (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent({
      type: "usage",
      ctx_pct: 6,
      cache_pct_session: 5,
      cache_pct_turn: 50,
      input_tokens: 7864,
      cached_tokens: 500,
      cached_tokens_session: 10300,
      context_window: 131072,
      has_usage: true,
    }),
  );
  await expect(ctxWrap).toBeVisible();

  const measure = () =>
    page.evaluate(() => {
      const panelEl = document.querySelector(".lumir-harness");
      const popEl = document.querySelector(".lumir-hp-ctxpop");
      const wrapEl = document.querySelector(".lumir-hp-ctxwrap");
      if (panelEl === null || popEl === null || wrapEl === null) return null;
      const p = panelEl.getBoundingClientRect();
      const c = popEl.getBoundingClientRect();
      const w = wrapEl.getBoundingClientRect();
      return {
        theme: document.documentElement.dataset.theme ?? "",
        panelLeft: p.left,
        panelRight: p.right,
        popLeft: c.left,
        popRight: c.right,
        popWidth: c.width,
        // 未收编默认左缘 = 读数右缘 + 18px 探出 − 当前实际浮层宽（right:-18px 锚）。
        // 宽度在收编时不改变，因此这是精确反推，不再用 224px 下限估一个上界。
        unclampedPopLeft: w.right + 18 - c.width,
      };
    });

  // 逐主题量一遍（几何与主题无关，三主题各验是 M378 的显式验收项）；主题钮 = cycleTheme
  // 同一条命令路径（light → dark → eink）。
  for (let i = 0; i < 3; i += 1) {
    await ctxWrap.hover();
    await expect(ctxPop).toBeVisible();
    const m = await measure();
    expect(m, "读不到面板 / 浮层 / 读数（判 FAIL，不当成空）").not.toBeNull();
    expect(m!.theme, "主题应逐次循环（light → dark → eink）").toBe(["light", "dark", "eink"][i]);
    // 复现条件成立：默认锚下浮层左缘越出面板——不收编这条断言必红（REVIEW.md 「断言等价于子串」条
    // 的反向验证：判据对「没有修复」必须有区分度）。
    expect(
      m!.unclampedPopLeft,
      `第 ${i + 1} 主题（${m!.theme}）下面板宽度不足以复现溢出（unclamped ${m!.unclampedPopLeft} ≥ panel ${m!.panelLeft}），断言空转`,
    ).toBeLessThan(m!.panelLeft);
    // 收编后的真值：浮层完整落在面板可视边界内（±0.5 吸收亚像素取整）。
    expect(m!.popLeft).toBeGreaterThanOrEqual(m!.panelLeft - 0.5);
    expect(m!.popRight).toBeLessThanOrEqual(m!.panelRight + 0.5);
    expect(m!.popWidth).toBeGreaterThan(0);
    await page.mouse.move(10, 10);
    await expect(ctxPop).toBeHidden();
    if (i < 2) await page.locator(".modeline-theme").click();
  }
  // 收尾本轮（done 回 idle——桩期状态机不收口的话发送钮停在停止态）。
  await page.evaluate(() =>
    (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent({ type: "done" }),
  );
});

test("权限浮层边界收编：窄面板下完整可见、未被祖先裁切（O1/O2）", async ({ page }) => {
  // O1/O2（docs/specs/overlay-visibility.md）：浮层锚在权限 chip 上（left:0 向右展开 208px+），
  // chip 的位置随 model 名长短浮动，而祖先 .lumir-harness 有 overflow:hidden——窄面板下
  // 右缘会被祖先裁掉（可见区域 < 包围盒 = O1 违规）。760px 视口把 harness pane 压到必溢出
  // 的宽度；断言两段：① 几何——收编后浮层完整落在面板可视边界内；② 绘制/命中——浮层内容
  // 各段端点做 elementFromPoint，落点必须仍在浮层内（chromium 对被祖先裁掉的区域不做命中，
  // 这一条才是「真的画出来了」的判据；纯包围盒断言对被裁内容无区分度，REVIEW.md「AX 断言不反映裁切」条）。
  await page.setViewportSize({ width: 760, height: 600 });
  await stubTauri(page, VAULT);
  await stubHarnessComposer(page);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await page.locator(".lumir-hp-perm").click();
  await expect(page.locator(".lumir-hp-permpop")).toBeVisible();

  const m = await page.evaluate(() => {
    const panelEl = document.querySelector(".lumir-harness");
    const popEl = document.querySelector(".lumir-hp-permpop");
    const wrapEl = document.querySelector(".lumir-hp-permwrap");
    if (panelEl === null || popEl === null || wrapEl === null) return null;
    const p = panelEl.getBoundingClientRect();
    const c = popEl.getBoundingClientRect();
    const w = wrapEl.getBoundingClientRect();
    const probes: { text: string; x: number; y: number; hitSelf: boolean }[] = [];
    const spans = popEl.querySelectorAll(".lumir-hp-permpop-name, .lumir-hp-permpop-desc");
    for (const span of spans) {
      const box = span.getBoundingClientRect();
      if (box.width < 12) continue; // 太窄的格子量不出「端点被裁」，跳过（不装作有区分度）
      for (const x of [box.left + 4, box.right - 4]) {
        const y = box.top + box.height / 2;
        const hit = document.elementFromPoint(x, y);
        probes.push({
          text: (span.textContent ?? "").slice(0, 12),
          x,
          y,
          hitSelf: hit !== null && popEl.contains(hit),
        });
      }
    }
    return {
      panelLeft: p.left,
      panelRight: p.right,
      popLeft: c.left,
      popRight: c.right,
      popWidth: c.width,
      // 未收编的自然几何 = chip 左缘 + 浮层最小宽（锚 left:0 向右展开）。
      unclampedPopRight: w.left + 208,
      probes,
    };
  });
  expect(m, "读不到面板 / 浮层 / chip（判 FAIL，不当成空）").not.toBeNull();
  // 复现条件成立：自然几何越出面板右缘——不收编这条断言必红（REVIEW.md 「断言等价于子串」条的反向验证）。
  expect(
    m!.unclampedPopRight,
    `面板宽度不足以复现溢出（unclampedRight ${m!.unclampedPopRight} ≤ panel ${m!.panelRight}），断言空转`,
  ).toBeGreaterThan(m!.panelRight);
  // ① 几何：收编后浮层完整落在面板可视边界内（±0.5 吸收亚像素取整）。
  expect(m!.popLeft).toBeGreaterThanOrEqual(m!.panelLeft - 0.5);
  expect(m!.popRight).toBeLessThanOrEqual(m!.panelRight + 0.5);
  expect(m!.popWidth).toBeGreaterThan(0);
  // ② 绘制/命中：浮层内容的端点都还在浮层里（被裁的部分命中的是它下方的内容）。
  expect(m!.probes.length, "探针为空 = 没有可判的浮层内容").toBeGreaterThan(0);
  for (const probe of m!.probes) {
    expect(probe.hitSelf, `「${probe.text}」在 (${Math.round(probe.x)}, ${Math.round(probe.y)}) 处被裁（命中浮动层之外）`).toBe(
      true,
    );
  }
});

test("字号是**一套设置**：⌘+/-/0 让编辑器与 harness 面板一起变，焦点无关（M627）", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarnessComposer(page);
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  const panel = page.locator(".lumir-harness");
  await expect(panel).toBeVisible();
  const composer = page.locator(".lumir-hp-composer");
  const composerFontPx = () => composer.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  const editorFontPx = () =>
    page.evaluate(() =>
      Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--editor-font-size")),
    );

  // 基线：编辑器内容 15px；refined-rows-720 起 composer 同样为 15px。
  await expect.poll(editorFontPx).toBe(15);
  await expect.poll(composerFontPx).toBe(15);

  // 焦点在 composer：⌘= 同时放大两个内容面（编辑器 15→17；composer 15 × 17/15 = 17）。
  await composer.click();
  await page.keyboard.press("Meta+=");
  await expect.poll(editorFontPx).toBe(17);
  await expect.poll(composerFontPx).toBeGreaterThan(14);
  await page.keyboard.press("Meta+=");
  await expect.poll(editorFontPx).toBe(19);
  await expect.poll(composerFontPx).toBeGreaterThan(16);
  // ⌘0 两个面一起回各自的基线（编辑器回配置字号 15；composer 回 --fs-body 15）。
  await page.keyboard.press("Meta+0");
  await expect.poll(editorFontPx).toBe(15);
  await expect.poll(composerFontPx).toBe(15);

  // 焦点在编辑器：结果与焦点无关（M378 的焦点路由已废止）——两个面照样一起变。
  await page.locator('.editor-pane:not(:has(.lumir-harness)) .cm-content').click();
  await page.keyboard.press("Meta+=");
  await expect.poll(editorFontPx).toBe(17);
  await expect.poll(composerFontPx).toBeGreaterThan(14);
  // ⌘- 回退：编辑器 17 → 15，面板随缩放比回基线。
  await page.keyboard.press("Meta+-");
  await expect.poll(editorFontPx).toBe(15);
  await expect.poll(composerFontPx).toBe(15);
});

test("档位与沙箱浮层不再渲染权限规则段：配置里残留的 permissions.allow 不上屏，浮层内没有可滚动容器", async ({ page }) => {
  // 原用例（M660 #1 追加）断言规则段的滚动条走隐藏档；规则段与它的滚动容器 `.lumir-hp-permpop-rules`
  // 随「以后都允许」一起退役（change replace-permission-modes-with-review-tiers-dec12，滚动条注册表同步删条目）。
  // 本用例钉住退役后的两件事：① 即使配置里还躺着旧的 `permissions.allow`（消费者只有 Alex，不迁移），浮层也不渲染；
  // ② 浮层是一个固定的两组六项，里面没有任何 overflow:auto/scroll 的后代（不再产生需要归档的滚动条）。
  await stubTauri(page, VAULT);
  await stubHarnessComposer(page);
  await page.addInitScript(() => {
    const internals = (window as unknown as Record<string, any>).__TAURI_INTERNALS__;
    const orig = internals.invoke as (cmd: string, args: unknown) => Promise<unknown>;
    internals.invoke = async (cmd: string, args: unknown) => {
      const out = await orig(cmd, args);
      if (cmd !== "config_get") return out;
      const snap = (typeof out === "string" ? JSON.parse(out) : out) as {
        config: { harness: Record<string, unknown> };
      };
      snap.config.harness.permissions = {
        allow: Array.from({ length: 10 }, (_, i) => `cli(tool-${i + 1} search *)`),
        deny: [],
      };
      return typeof out === "string" ? JSON.stringify(snap) : snap;
    };
  });

  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await page.locator(".lumir-hp-perm").click();
  const pop = page.locator(".lumir-hp-permpop");
  await expect(pop).toBeVisible();
  await expect(pop.locator(".lumir-hp-permpop-item")).toHaveCount(6);
  await expect(pop.locator(".lumir-hp-permpop-rule, .lumir-hp-permpop-rules, .lumir-hp-permpop-heading:has-text('已记住')")).toHaveCount(0);
  const scrollables = await pop.evaluate((root) =>
    [root, ...root.querySelectorAll<HTMLElement>("*")]
      .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) || /auto|scroll/.test(getComputedStyle(el).overflowX))
      .map((el) => el.className),
  );
  expect(scrollables, "浮层内不应再有滚动容器").toEqual([]);
});

// ── 待批可见性（change fix-harness-approval-visibility-nov23 tasks 1.3）──────────────
//
// 阶段行新增「等待批准…」档：判据只读当前会话的待决批准集合，优先级 停止中 > 等待批准 >
// 等待响应 / 生成中。三条判据：
//   1. running + 待批 → 等待批准…；后续正文分片维持（集合未空）；决策后回落生成档；
//   2. 无审批的对照组（正文分片 + 工具调用）始终读生成档，MUST NOT 误报；
//   3. idle 遗留待批（旧快照 in_flight:false + pending_approvals）不落卡，发送新轮不复活。

/** 待批快照桩：注册在 `stubHarnessComposer` 之后（init script 后注册的包在外层，先拿到
 *  harness_state 调用）。`pending` 是快照的待决列表；`inFlight` 是相位读数。 */
async function stubApprovalState(
  page: Page,
  state: { inFlight: boolean; pending?: Array<Record<string, unknown>> },
): Promise<void> {
  await page.addInitScript((options: typeof state) => {
    const w = window as unknown as Record<string, any>;
    const inner = w.__TAURI_INTERNALS__.invoke;
    w.__approvalStateCalls = 0;
    w.__approvals = [] as unknown[];
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "harness_state") {
        w.__approvalStateCalls += 1;
        return JSON.stringify({
          messages: [],
          usage: { ctx_pct: 0, cache_pct_session: 0, has_usage: false },
          pending_approvals: options.pending ?? [],
          warn_ctx_pct: 85,
          thinking: { level: "high", supported: true },
          in_flight: options.inFlight,
        });
      }
      if (cmd === "harness_approve") {
        w.__approvals.push({ request_id: args.request_id, approved: args.approved });
        return null;
      }
      return inner(cmd, args);
    };
  }, state);
}

function fireHarness(page: Page, payload: Record<string, unknown>): Promise<void> {
  return page.evaluate(
    (body) => (window as unknown as { __fireHarnessEvent: (p: unknown) => void }).__fireHarnessEvent(body),
    payload,
  );
}

/** 等进入快照真的落地（避免「发送早于快照」把待批重放装进新轮的竞态）。 */
async function waitSnapshot(page: Page): Promise<void> {
  await page.waitForFunction(
    () => ((window as unknown as { __approvalStateCalls: number }).__approvalStateCalls ?? 0) >= 1,
  );
}

test("阶段行待批档：running + 待批读「等待批准…」，决策后回落；无审批对照组不误报", async ({
  page,
}) => {
  await stubTauri(page, VAULT);
  await stubHarnessComposer(page);
  await stubApprovalState(page, { inFlight: false, pending: [] });
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  const stage = page.locator(".lumir-hp-stage");
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await waitSnapshot(page);

  // 无待批的对照组：发送 → 等待响应…；正文分片 → 生成中；工具调用不改变档位。
  await page.locator(".lumir-hp-composer .cm-content").fill("这一轮先跑一段");
  await page.locator(".lumir-hp-send").click();
  await expect(stage).toHaveText("等待响应…");
  await fireHarness(page, { type: "text_chunk", text: "先给一段正文分片。" });
  await expect(stage).toHaveText("正在生成回复…");
  await fireHarness(page, { type: "tool_call", name: "Read", status: "started", summary: "harness-note.md" });
  await expect(stage).toHaveText("正在生成回复…");
  // 标题栏同一份判据：段状态词在无待批时不可见（toggle 在分栏态被退让条款隐藏）。
  await expect(page.locator(".lumir-hp-seg-status")).toBeHidden();

  // 待批到达 → 独立成档；后续正文增量维持「等待批准…」（集合未空）。
  await fireHarness(page, {
    type: "approval_request",
    id: "call_stage_1",
    tool: "vault_patch",
    diff: "--- a/harness-note.md\n+++ b/harness-note.md\n@@ -1 +1 @@\n-旧行\n+新行",
  });
  await expect(stage).toHaveText("等待批准…");
  await expect(page.locator(".lumir-hp-seg-status")).toHaveText("等待批准");
  await expect(page.locator(".lumir-hp-seg-status")).toBeVisible();
  await fireHarness(page, { type: "text_chunk", text: "模型在闸后继续产出。" });
  await expect(stage).toHaveText("等待批准…");

  // 采纳 → 同一同步批次退出待批，回落到生成档。
  await page.locator('button[data-act="approve"]').click();
  await expect(stage).toHaveText("正在生成回复…");
  await expect(page.locator(".lumir-hp-seg-status")).toBeHidden();
  await expect(page.locator(".lumir-hp-toggle-status")).toHaveText("处理中");
});

test("idle 遗留待批：不落卡、发送新轮不复活「等待批准」", async ({ page }) => {
  await stubTauri(page, VAULT);
  await stubHarnessComposer(page);
  const staleDiff = "--- a/harness-note.md\n+++ b/harness-note.md\n@@ -1 +1 @@\n-旧行\n+新行";
  await stubApprovalState(page, {
    inFlight: false,
    pending: [{ id: "call_stale", tool: "vault_patch", diff: staleDiff }],
  });
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await waitSnapshot(page);

  // 快照说不在途、却带待决列表：按陈旧项丢弃——不渲染可决策卡、不置待批状态。
  await expect(page.locator(".lumir-hp-pend")).toHaveCount(0);
  await expect(page.locator(".lumir-hp-approval")).toHaveCount(0);
  await expect(page.locator(".lumir-hp-seg-status")).toBeHidden();
  await expect(page.locator(".lumir-hp-stage")).toBeHidden();

  // 发送新一轮：阶段行读等待响应，MUST NOT 继承旧待批。
  await page.locator(".lumir-hp-composer .cm-content").fill("旧待批不得复活这一轮");
  await page.locator(".lumir-hp-send").click();
  await expect(page.locator(".lumir-hp-stage")).toHaveText("等待响应…");
  await fireHarness(page, { type: "text_chunk", text: "新轮的正文。" });
  await expect(page.locator(".lumir-hp-stage")).toHaveText("正在生成回复…");
  await expect(page.locator(".lumir-hp-pend")).toHaveCount(0);
  await expect(page.locator(".lumir-hp-seg-status")).toBeHidden();
  await expect(page.locator(".lumir-hp-toggle-status")).toHaveText("处理中");
});

// ── 输出尾行（change move-harness-progress-to-output-tail-nov23）─────────────────

async function openProgressTailPanel(page: Page): Promise<void> {
  await stubTauri(page, VAULT);
  await stubHarnessComposer(page);
  await stubApprovalState(page, { inFlight: false, pending: [] });
  await page.goto("/");
  await page.locator('.ft-row[title="harness-note.md"]').click();
  await expect(page.locator(".cm-content")).toContainText("第一段");
  await page.locator(".lumir-hp-toggle").click();
  await expect(page.locator(".lumir-harness")).toBeVisible();
  await waitSnapshot(page);
}

for (const item of [
  { name: "工具调用", event: { type: "tool_call", name: "Read", status: "started", summary: "harness-note.md" }, proof: ".lumir-hp-tool-row" },
  { name: "思考分片", event: { type: "reasoning_chunk", index: 0, text: "先思考，再决定如何回答。" }, proof: ".lumir-hp-think" },
] as const) {
  test(`尾行首个有效产出：只发${item.name}、全程无 text_chunk 也离开等待`, async ({ page }) => {
    await openProgressTailPanel(page);
    await page.locator(".lumir-hp-composer .cm-content").fill(`${item.name}先行`);
    await page.locator(".lumir-hp-send").click();
    await expect(page.locator(".lumir-hp-stage")).toHaveText("等待响应…");
    await fireHarness(page, item.event);
    await expect(page.locator(".lumir-hp-stage")).toHaveText("正在生成回复…");
    await expect(page.locator(item.proof)).toHaveCount(1);
  });
}

test("尾行结构：transcript 末位 / 节点与几何恒定 / 顶层追加兜底 / 停止冻结 / 终态先离场", async ({ page }) => {
  await openProgressTailPanel(page);
  await page.locator(".lumir-hp-composer .cm-content").fill("尾行结构与几何");
  await page.locator(".lumir-hp-send").click();
  const progress = page.locator(".lumir-hp-progress");
  const transcript = page.locator(".lumir-hp-transcript");
  await expect(progress).toBeVisible();

  const waiting = await progress.evaluate((el) => {
    const transcriptEl = el.parentElement;
    const previous = el.previousElementSibling;
    const rect = el.getBoundingClientRect();
    const previousRect = previous?.getBoundingClientRect();
    (window as unknown as Record<string, unknown>).__progressTailNode = el;
    return {
      parentClass: transcriptEl?.className ?? "",
      isLast: transcriptEl?.lastElementChild === el,
      order: getComputedStyle(el).order,
      padding: getComputedStyle(el).padding,
      marginTop: getComputedStyle(el).marginTop,
      height: rect.height,
      gap: previousRect === undefined ? Number.NaN : rect.top - previousRect.bottom,
    };
  });
  expect(waiting.parentClass).toContain("lumir-hp-transcript");
  expect(waiting.isLast).toBe(true);
  expect(waiting.order).toBe("1");
  expect(waiting.padding).toBe("0px");
  expect(waiting.marginTop).toBe("-12px");
  expect(waiting.gap).toBeGreaterThanOrEqual(3);
  expect(waiting.gap).toBeLessThanOrEqual(5);

  await fireHarness(page, { type: "text_chunk", text: "正文到达后尾行仍在末尾。" });
  await expect(page.locator(".lumir-hp-stage")).toHaveText("正在生成回复…");
  const generating = await progress.evaluate((el) => {
    const previous = el.previousElementSibling;
    const rect = el.getBoundingClientRect();
    const previousRect = previous?.getBoundingClientRect();
    return {
      sameNode: (window as unknown as Record<string, unknown>).__progressTailNode === el,
      isLast: el.parentElement?.lastElementChild === el,
      height: rect.height,
      gap: previousRect === undefined ? Number.NaN : rect.top - previousRect.bottom,
    };
  });
  expect(generating.sameNode).toBe(true);
  expect(generating.isLast).toBe(true);
  expect(generating.height).toBe(waiting.height);
  expect(generating.gap).toBeGreaterThanOrEqual(3);
  expect(generating.gap).toBeLessThanOrEqual(5);

  await fireHarness(page, { type: "compact", summary: "合成压缩摘要" });
  await expect.poll(() => progress.evaluate((el) => el.parentElement?.lastElementChild === el)).toBe(true);
  await transcript.locator(":scope > .lumir-hp-compact").evaluate((el) => el.remove());
  await transcript.evaluate((el) => {
    const stray = document.createElement("div");
    stray.className = "lumir-hp-notice";
    stray.textContent = "绕过 helper 的顶层追加";
    el.append(stray);
  });
  await expect.poll(() => progress.evaluate((el) => el.parentElement?.lastElementChild === el)).toBe(true);
  await transcript.evaluate((el) => {
    for (const child of Array.from(el.children)) {
      if (child.textContent === "绕过 helper 的顶层追加") child.remove();
    }
  });

  // change add-harness-steer-message-dec06：停止由独立停止钮承担（发送钮在处理中 = 发 steer）。
  await page.locator(".lumir-hp-stop").click();
  await expect(page.locator(".lumir-hp-stage")).toHaveText("正在停止…");
  await expect(progress).toHaveAttribute("data-phase", "stopping");
  expect(await page.locator(".lumir-hp-bar-fill").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
  expect(await progress.evaluate((el) => el.getBoundingClientRect().height)).toBe(waiting.height);
  await page.locator(".modeline-theme").click();
  await page.locator(".modeline-theme").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "eink");
  const einkBar = await page.locator(".lumir-hp-bar-fill").evaluate((el) => ({
    animation: getComputedStyle(el).animationName,
    width: el.getBoundingClientRect().width,
    trackWidth: el.parentElement!.getBoundingClientRect().width,
  }));
  expect(einkBar.animation).toBe("none");
  expect(einkBar.width).toBe(einkBar.trackWidth);

  await fireHarness(page, { type: "aborted" });
  await expect(progress).toBeHidden();
  const stoppedTail = transcript.locator(":scope > :not(.lumir-hp-progress):not(.lumir-hp-empty)").last();
  await expect(stoppedTail).toContainText("已停止");

  await page.locator(".lumir-hp-composer .cm-content").fill("错误终态次序");
  await page.locator(".lumir-hp-send").click();
  await fireHarness(page, { type: "error", code: "llm_upstream", message: "合成上游错误" });
  await expect(progress).toBeHidden();
  await expect(transcript.locator(":scope > .lumir-hp-error").last()).toBeVisible();
  await expect(transcript.locator(":scope > :not(.lumir-hp-progress):not(.lumir-hp-empty)").last()).toHaveClass(/lumir-hp-error/);
});

test("语言重绘零布局测量：真实切换只换文案，identity / phase / 条形 / 滚动位不变", async ({ page }) => {
  await openProgressTailPanel(page);
  await page.locator(".lumir-hp-composer .cm-content").fill("语言重绘零测量");
  await page.locator(".lumir-hp-send").click();
  const progress = page.locator(".lumir-hp-progress");
  const transcript = page.locator(".lumir-hp-transcript");
  await expect(progress).toBeVisible();
  await expect(page.locator(".lumir-hp-stage")).toHaveText("等待响应…");

  await transcript.evaluate((el) => {
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight");
    if (descriptor?.get === undefined) throw new Error("scrollHeight getter 不可探针化");
    const getter = descriptor.get;
    const progressEl = el.querySelector(".lumir-hp-progress");
    const bar = el.querySelector(".lumir-hp-bar-fill");
    if (progressEl === null || bar === null) throw new Error("尾行探针目标不在场");
    const w = window as unknown as Record<string, any>;
    w.__relabelProbe = { count: 0 };
    w.__relabelSync = {
      count: -1,
      stageText: "",
      node: progressEl,
      sameNode: false,
      phaseBefore: (progressEl as HTMLElement).dataset.phase,
      phaseAfter: "",
      scrollTopBefore: el.scrollTop,
      scrollTopAfter: -1,
      animationBefore: getComputedStyle(bar).animationName,
      animationAfter: "",
    };
    Object.defineProperty(el, "scrollHeight", {
      configurable: true,
      get() {
        w.__relabelProbe.count += 1;
        return getter.call(this);
      },
    });
    const isLanguageCycle = (event: KeyboardEvent) =>
      event.key.toLowerCase() === "l" && event.shiftKey && (event.metaKey || event.ctrlKey);
    const capture = (event: KeyboardEvent) => {
      if (isLanguageCycle(event)) w.__relabelProbe.count = 0;
    };
    const bubble = (event: KeyboardEvent) => {
      if (!isLanguageCycle(event)) return;
      const current = el.querySelector(".lumir-hp-progress")!;
      // Keymap 已在本窗口的前置监听里同步完成语言重绘；此读数先于 ResizeObserver / rAF。
      Object.assign(w.__relabelSync, {
        count: w.__relabelProbe.count,
        stageText: current.querySelector(".lumir-hp-stage")!.textContent,
        sameNode: w.__relabelSync.node === current,
        phaseAfter: (current as HTMLElement).dataset.phase,
        scrollTopAfter: el.scrollTop,
        animationAfter: getComputedStyle(current.querySelector(".lumir-hp-bar-fill")!).animationName,
      });
    };
    window.addEventListener("keydown", capture, true);
    window.addEventListener("keydown", bubble);
    w.__relabelCleanup = () => {
      window.removeEventListener("keydown", capture, true);
      window.removeEventListener("keydown", bubble);
    };
  });

  await page.locator(".lumir-hp-composer .cm-content").click();
  await page.keyboard.press("Meta+Shift+L");
  await expect(page.locator(".lumir-hp-stage")).toHaveText("Waiting for a response…");
  const after = await transcript.evaluate((el) => {
    const w = window as unknown as Record<string, any>;
    if (w.__relabelSync.count < 0) throw new Error("未捕获语言切换的同步重绘终点");
    Reflect.deleteProperty(el, "scrollHeight");
    w.__relabelCleanup();
    return w.__relabelSync;
  });
  expect(after.count, "同一 keydown 任务内的语言重绘不得读取 transcript.scrollHeight").toBe(0);
  expect(after.stageText).toBe("Waiting for a response…");
  expect(after.sameNode).toBe(true);
  expect(after.phaseAfter).toBe(after.phaseBefore);
  expect(after.scrollTopAfter).toBe(after.scrollTopBefore);
  expect(after.animationAfter).toBe(after.animationBefore);
});

// 施工前由排版归档后的实现实测回填；不得按印象改这个对账基准。
// change harness-composer-and-tips-dec17：上下文标签进底栏后 composer 区矮一行，transcript 视口随之变高，
// 空态盒（absolute inset）中心下移 15px：cy 338 → 353；cx 不变。实测读数：{"cx":959.75,"cy":353,"top":58}（1200×800 chromium，idle 态）。盒几何的「不随显隐移动」判据照旧。
const PRE_CHANGE_IDLE_CENTER = { cx: 959.75, cy: 353 };

test("空态尾行：提示不被误撤且中心不随显隐移动，idle 与排版后施工前中心一致", async ({ page }) => {
  await openProgressTailPanel(page);
  const empty = page.locator(".lumir-hp-empty");
  const transcript = page.locator(".lumir-hp-transcript");
  const center = () => empty.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { cx: rect.left + rect.width / 2, cy: rect.top + rect.height / 2, top: rect.top };
  });
  const idle = await center();
  expect(Math.abs(idle.cx - PRE_CHANGE_IDLE_CENTER.cx)).toBeLessThanOrEqual(1);
  expect(Math.abs(idle.cy - PRE_CHANGE_IDLE_CENTER.cy)).toBeLessThanOrEqual(1);

  await fireHarness(page, { type: "auto_turn_started" });
  const progress = page.locator(".lumir-hp-progress");
  await expect(progress).toBeVisible();
  await expect(empty).toBeVisible();
  const running = await center();
  expect(Math.abs(running.top - idle.top)).toBeLessThanOrEqual(1);
  const positive = await progress.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const viewport = el.parentElement!.getBoundingClientRect();
    return { height: rect.height, top: rect.top, bottom: rect.bottom, viewportTop: viewport.top, viewportBottom: viewport.bottom };
  });
  expect(positive.height).toBeGreaterThan(0);
  expect(positive.top).toBeGreaterThanOrEqual(positive.viewportTop - 1);
  expect(positive.bottom).toBeLessThanOrEqual(positive.viewportBottom + 1);
  const emptyStyle = await empty.evaluate((el) => {
    const style = getComputedStyle(el);
    return { position: style.position, top: style.top, right: style.right, bottom: style.bottom, left: style.left, fontSize: style.fontSize, lineHeight: style.lineHeight, padding: style.padding };
  });
  expect(emptyStyle).toEqual({ position: "absolute", top: "16px", right: "16px", bottom: "12px", left: "16px", fontSize: "13px", lineHeight: "20.54px", padding: "24px" });

  await fireHarness(page, { type: "done" });
  await expect(progress).toBeHidden();
  await expect(empty).toBeVisible();
  expect(Math.abs((await center()).top - idle.top)).toBeLessThanOrEqual(1);
  expect(await transcript.evaluate((el) => el.scrollHeight)).toBeGreaterThan(0);
});
