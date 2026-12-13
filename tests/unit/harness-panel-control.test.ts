// composer 控制行纯模型层的单测（M347，composer 控制行 + 复制 + 进度）：
//   - 发送钮两态状态机（reduceSendPhase：sent / stop-clicked / finished 的全转移表，
//     连点幂等、忙时重复发送挡在门外）；
//   - 合并选择器的提取（harnessSelection：闭集合过滤、mock 在可选列表层隐藏、
//     model 维度逐项宽容提取、缺 harness 段；chipModelReading：model 读数回落链）；
//   - ctx% 读数高亮判据（usageOverWarn：≥ 阈值即高亮，边界取高亮侧；M370 起警示说明走
//     hover 浮层，呈现面在 DOM 层，判词不变）；
//   - 消息 when 的相对时间分档（relativeWhen，M351：<10s 刚刚 / N 秒前 / N 分钟前 /
//     N 小时前 / 昨天，未来戳 clamp，zh/en 双档）；
//   - 浮层重建后的焦点落点（pickRebuildFocus，change fix-escape-overlay-close-oct24
//     design §3.3 / D3：语义键 = 段 + 该项 id，键按重建时的**当前状态**取）。
// 合同：mission M347 任务 1 / 3 / 7 与 src/harness-panel.ts 控制行段的注释判词。
// 这一层是零 DOM 环境（tests/unit/README.md）：只驱动 src/harness-panel.ts 导出的纯函数。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chipModelReading,
  harnessSelection,
  pickRebuildFocus,
  reduceSendPhase,
  relativeWhen,
  usageOverWarn,
} from "../../src/harness-panel.ts";
import type { RebuildItem } from "../../src/harness-panel.ts";

// ── 发送钮两态状态机（M347 任务 3：两态 + stopping 幂等挡连点） ──

test("reduceSendPhase：idle + sent → running（可发送 → 处理中/停止态）", () => {
  assert.equal(reduceSendPhase("idle", { type: "sent" }), "running");
});

test("reduceSendPhase：running + finished → idle（done 与 error 共用终态）", () => {
  assert.equal(reduceSendPhase("running", { type: "finished" }), "idle");
});

test("reduceSendPhase：running + stop-clicked → stopping（停止请求受理）", () => {
  assert.equal(reduceSendPhase("running", { type: "stop-clicked" }), "stopping");
});

test("reduceSendPhase：stopping 挡连点（第二次 stop-clicked 不重复发停止钩子）", () => {
  assert.equal(reduceSendPhase("stopping", { type: "stop-clicked" }), "stopping");
});

test("reduceSendPhase：stopping + finished → idle（后端终态收口，钮回「发送」）", () => {
  assert.equal(reduceSendPhase("stopping", { type: "finished" }), "idle");
});

test("reduceSendPhase：忙时重复 sent 不前移（busy 协议，发送闸门的第一道闸）", () => {
  assert.equal(reduceSendPhase("running", { type: "sent" }), "running");
  assert.equal(reduceSendPhase("stopping", { type: "sent" }), "stopping");
});

test("reduceSendPhase：空闲点停止是无操作（没有可停的一轮）", () => {
  assert.equal(reduceSendPhase("idle", { type: "stop-clicked" }), "idle");
});

test("reduceSendPhase：finished 恒回 idle（终态之后再来终态不残留 stopping）", () => {
  assert.equal(reduceSendPhase("idle", { type: "finished" }), "idle");
});

// ── 合并选择器的提取（change add-model-automation-settings-oct24 §8：动态 provider id +
//    configured 读数 + mock 隐藏 + 规范顺序） ──

test("harnessSelection：provider 是动态映射——按规范顺序列出，mock 被过滤，configured ∪ 当前项进可选列表", () => {
  const harness = {
    provider: "deepseek",
    providers: {
      // 插入顺序刻意打乱：列表顺序必须由 preset 序 + id 字典序决定，不随 JSON 顺序漂。
      genericLab: { preset: "generic", configured: true, models: [] },
      mock: { preset: "mock", configured: true, fixture: "f.json" },
      deepseek: { preset: "deepseek", configured: false, api_key: "", models: [] },
      "kimi-work": { preset: "kimi", configured: true, api_key: "k", models: [] },
      "kimi-personal": { preset: "kimi", configured: false, api_key: "" },
    },
  };
  const sel = harnessSelection(harness);
  // `providers` 是全量条目（含 mock，规范顺序里 mock 排最后）；可选列表才过滤 mock。
  assert.deepEqual(
    sel?.providers.map((item) => item.id),
    ["kimi-personal", "kimi-work", "deepseek", "genericLab", "mock"],
  );
  // configured ∪ 当前项：kimi-personal 未配置且不是当前项 → 不进可选列表。
  assert.deepEqual(sel?.providerOptions, ["kimi-work", "deepseek", "genericLab"]);
  assert.equal(sel?.provider, "deepseek");
  assert.equal(sel?.current?.id, "deepseek");
  assert.equal(sel?.current?.configured, false);
  assert.equal(sel?.empty, false);
});

test("harnessSelection：model 维度逐项宽容提取（id / effort / window），坏项丢弃", () => {
  const harness = {
    provider: "kimi",
    providers: {
      kimi: {
        preset: "kimi",
        configured: true,
        model: "k3-256k",
        models: [
          { id: "kimi-k3", effort: true, window: 1048576 },
          { id: "kimi-k2.6", effort: false, window: 262144 },
          "not-an-object",
          { id: "", effort: true, window: 1 },
          { effort: true, window: 1 },
          { id: "no-window", effort: true },
        ],
      },
    },
  };
  const sel = harnessSelection(harness);
  assert.deepEqual(sel?.models.kimi, {
    current: "k3-256k",
    options: [
      { id: "kimi-k3", effort: true, window: 1048576 },
      { id: "kimi-k2.6", effort: false, window: 262144 },
      { id: "no-window", effort: true, window: 0 },
    ],
  });
});

test("harnessSelection：当前 provider 指向不存在的 id → 照实显示读数，current 为 null，可选列表只列 configured", () => {
  const harness = {
    provider: "legacy",
    providers: { kimi: { preset: "kimi", configured: true }, deepseek: { preset: "deepseek" } },
  };
  const sel = harnessSelection(harness);
  assert.equal(sel?.provider, "legacy");
  assert.equal(sel?.current, null);
  assert.deepEqual(sel?.providerOptions, ["kimi"]);
});

test("harnessSelection：harness 段缺失 / providers 不是对象 → null（chip 隐藏，不伪造读数）", () => {
  assert.equal(harnessSelection(undefined), null);
  assert.equal(harnessSelection(null), null);
  assert.equal(harnessSelection({}), null);
  assert.equal(harnessSelection({ provider: "mock" }), null);
  assert.equal(harnessSelection({ providers: "nope" }), null);
  assert.equal(harnessSelection({ providers: [] }), null);
});

test("harnessSelection：空态判据——无条目 / 无 configured 且无当前项为空态；只剩 mock 不算", () => {
  assert.equal(harnessSelection({ providers: {} })?.empty, true);
  assert.equal(
    harnessSelection({ providers: { kimi: { preset: "kimi", configured: false } } })?.empty,
    true,
  );
  // 当前项存在（即使未配置）→ 不是空态：chip 必须让用户看到自己正处在一个坏配置上。
  assert.equal(
    harnessSelection({ provider: "kimi", providers: { kimi: { preset: "kimi", configured: false } } })?.empty,
    false,
  );
  // 只剩 mock 条目：可见列表为空，但当前项仍在 → 不判空态。
  assert.equal(harnessSelection({ provider: "mock", providers: { mock: { preset: "mock" } } })?.empty, false);
});

test("chipModelReading：显式 model 优先（不在清单里也照实显示），其次清单首项", () => {
  const withExplicit = harnessSelection({
    provider: "kimi",
    providers: {
      kimi: {
        preset: "kimi",
        configured: true,
        model: "my-model",
        models: [{ id: "kimi-k3", effort: true, window: 1 }],
      },
    },
  });
  assert.equal(chipModelReading(withExplicit!), "my-model");
  const fallback = harnessSelection({
    provider: "kimi",
    providers: {
      kimi: { preset: "kimi", configured: true, model: "", models: [{ id: "kimi-k3", effort: true, window: 1 }] },
    },
  });
  assert.equal(chipModelReading(fallback!), "kimi-k3");
});

test("chipModelReading：空清单 → 空串（不伪造读数，调用方收起 model 名走 D403）", () => {
  const sel = harnessSelection({
    provider: "kimi",
    providers: { kimi: { preset: "kimi", configured: false, model: "", models: [] } },
  });
  assert.equal(chipModelReading(sel!), "");
});

test("chipModelReading：mock 无模型维度 → 回落 provider id（验收专用档，双读数形态不变形）", () => {
  const sel = harnessSelection({
    provider: "mock",
    providers: { mock: { preset: "mock", configured: true, fixture: "f.json" } },
  });
  assert.equal(chipModelReading(sel!), "mock");
});

// ── ctx% 读数高亮判据（M347 任务 2：超阈值（默认 85%）读数高亮；M370 起警示说明为
//   hover 读数浮层——呈现面在 DOM 层，本层判词不变） ──

test("usageOverWarn：越阈值即高亮（86/85 高亮，84/85 不高亮）", () => {
  assert.equal(usageOverWarn(86, 85), true);
  assert.equal(usageOverWarn(84, 85), false);
});

test("usageOverWarn：边界取高亮侧（85/85 高亮——下一轮就触发压缩，按已越线呈现）", () => {
  assert.equal(usageOverWarn(85, 85), true);
});

test("usageOverWarn：阈值随快照配置（自定义 warn_ctx_pct 生效）", () => {
  assert.equal(usageOverWarn(72, 70), true);
  assert.equal(usageOverWarn(69, 70), false);
});

// ── 消息 when 的相对时间分档（M351，change harness-pane-visual-fidelity design §4）──
// 分档：「<10s 刚刚（复用 D100.1）/ <60s N 秒前 / <60min N 分钟前 / <24h N 小时前 /
// 否则昨天」；时钟回拨（打戳在将来）clamp 进「刚刚」。走 Intl narrow 式：zh 无空格
// （「10秒前」，对齐原型「12 秒前」），en「10s ago」。

const WHEN_NOW = 1_800_000_000_000; // 固定基准戳（值任意，用例全部传显式 now/lang）

test("relativeWhen：<10s = 刚刚（zh/en 复用 D100.1 同一真源）", () => {
  assert.equal(relativeWhen(WHEN_NOW - 9_000, WHEN_NOW, "zh"), "刚刚");
  assert.equal(relativeWhen(WHEN_NOW - 9_000, WHEN_NOW, "en"), "just now");
  assert.equal(relativeWhen(WHEN_NOW, WHEN_NOW, "zh"), "刚刚"); // 0s 同档
});

test("relativeWhen：未来戳 clamp 进「刚刚」（时钟回拨不产出负数档）", () => {
  assert.equal(relativeWhen(WHEN_NOW + 30_000, WHEN_NOW, "zh"), "刚刚");
  assert.equal(relativeWhen(WHEN_NOW + 30_000, WHEN_NOW, "en"), "just now");
});

test("relativeWhen：秒档边界（10s 起 N 秒前，59s 仍在秒档）", () => {
  assert.equal(relativeWhen(WHEN_NOW - 10_000, WHEN_NOW, "zh"), "10秒前");
  assert.equal(relativeWhen(WHEN_NOW - 10_000, WHEN_NOW, "en"), "10s ago");
  assert.equal(relativeWhen(WHEN_NOW - 59_000, WHEN_NOW, "zh"), "59秒前");
});

test("relativeWhen：分钟档边界（60s 入分钟档，59min 仍在分钟档）", () => {
  assert.equal(relativeWhen(WHEN_NOW - 60_000, WHEN_NOW, "zh"), "1分钟前");
  assert.equal(relativeWhen(WHEN_NOW - 60_000, WHEN_NOW, "en"), "1m ago");
  assert.equal(relativeWhen(WHEN_NOW - 59 * 60_000, WHEN_NOW, "zh"), "59分钟前");
});

test("relativeWhen：小时档边界（60min 入小时档，23h 仍在小时档）", () => {
  assert.equal(relativeWhen(WHEN_NOW - 60 * 60_000, WHEN_NOW, "zh"), "1小时前");
  assert.equal(relativeWhen(WHEN_NOW - 23 * 3_600_000, WHEN_NOW, "en"), "23h ago");
});

test("relativeWhen：≥24h 兜底「昨天」（会话是内存态，更老的值实际不出现）", () => {
  assert.equal(relativeWhen(WHEN_NOW - 24 * 3_600_000, WHEN_NOW, "zh"), "昨天");
  assert.equal(relativeWhen(WHEN_NOW - 24 * 3_600_000, WHEN_NOW, "en"), "yesterday");
  assert.equal(relativeWhen(WHEN_NOW - 96 * 3_600_000, WHEN_NOW, "zh"), "昨天");
});

// ── 重建保焦（change fix-escape-overlay-close-oct24：D3 的「段 + 该项 id」语义键）──
//
// 这一组判的是**落点算式**本身：给定重建前的语义键与重建后的项清单，焦点该落在哪一项。
// 真实 DOM 上的「重建前记键、重建后 focus」在 tests/visual/scenes/escape-admission.spec.ts
// 与真机场景 238 里判（那一层才看得见「持焦件被摘除 → body」这条 DOM 事实）。

/** 项清单的简写：`[seg, id, current]`。 */
function items(...rows: Array<[RebuildItem["seg"], string, boolean]>): RebuildItem[] {
  return rows.map(([seg, id, current]) => ({ seg, id, current }));
}

test("pickRebuildFocus：同一段同一 id → 落回该项（成功路径：键取状态里的新值）", () => {
  const list = items(["provider", "kimi", false], ["provider", "deepseek", true]);
  const hit = pickRebuildFocus(list, { seg: "provider", id: "deepseek" });
  assert.equal(hit?.id, "deepseek");
});

test("pickRebuildFocus：语义键不存在时落回该段的当前项（切 provider 后 model 段换了内容）", () => {
  const list = items(["model", "k2-256k", true], ["model", "k3", false]);
  const hit = pickRebuildFocus(list, { seg: "model", id: "k2-32k" });
  assert.equal(hit?.id, "k2-256k", "旧 model 不在新清单里 ⇒ 落当前项，而不是丢焦点");
});

test("pickRebuildFocus：整段不在 → null（调用方回落触发钮）", () => {
  const list = items(["effort", "high", true]);
  assert.equal(pickRebuildFocus(list, { seg: "model", id: "k3" }), null);
  assert.equal(pickRebuildFocus([], { seg: "tier", id: "full" }), null);
});

test("pickRebuildFocus：档位段（tier）、沙箱段（sandbox）与合并选择器三段共用同一份算式，两组互不串段", () => {
  const list = items(
    ["tier", "review", false],
    ["tier", "full", true],
    ["sandbox", "strict", true],
    ["sandbox", "off", false],
  );
  assert.equal(pickRebuildFocus(list, { seg: "tier", id: "full" })?.id, "full");
  assert.equal(pickRebuildFocus(list, { seg: "tier", id: "ask" })?.id, "full", "键不在该段 ⇒ 落该段当前项");
  assert.equal(pickRebuildFocus(list, { seg: "sandbox", id: "off" })?.id, "off");
  // 两组的 id 集合不相交，但段仍是键的一半：沙箱段的键不得命中档位段的项。
  assert.equal(pickRebuildFocus(list, { seg: "sandbox", id: "full" })?.id, "strict");
});

test("pickRebuildFocus：写回失败回滚后的重建落回回滚项（MUST NOT 用点击目标当键）", () => {
  // 现场：用户点「deepseek」，写回失败 → 状态回滚到 kimi → 按当前状态重建。键因此是 kimi。
  const list = items(["provider", "kimi", true], ["provider", "deepseek", false]);
  assert.equal(pickRebuildFocus(list, { seg: "provider", id: "kimi" })?.id, "kimi");
  // 反向：若实现拿点击目标（deepseek）当键，就会精确命中失败的那个新项——这条断言把那种实现判红。
  assert.equal(pickRebuildFocus(list, { seg: "provider", id: "deepseek" })?.id, "deepseek");
});

test("pickRebuildFocus：id 相同但段不同不得命中（段是键的一半，缺了它跨段串项）", () => {
  // 「high」既是 effort 档名也可能出现在别处：只看 id 的实现会在这里串段。
  const list = items(["effort", "high", true], ["model", "high", false]);
  const hit = pickRebuildFocus(list, { seg: "model", id: "high" });
  assert.equal(hit?.seg, "model");
  assert.equal(hit?.current, false, "命中的是 model 段那一项，不是 effort 段的当前项");
});

test("pickRebuildFocus：同一段里多个 current（异常现场）取第一个候选，不抛错", () => {
  const list = items(["effort", "low", true], ["effort", "high", true]);
  assert.equal(pickRebuildFocus(list, { seg: "effort", id: "gone" })?.id, "low");
});
