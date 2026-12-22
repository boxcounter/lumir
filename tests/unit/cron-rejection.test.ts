import assert from "node:assert/strict";
import { test } from "node:test";
import { cronNoticeTone } from "../../src/copy.ts";
import {
  CRON_CLICK_REJECTION_CODES,
  CronIndicatorGate,
  cronRejectionPlan,
  isCronClickRejection,
} from "../../src/cron-rejection.ts";
import { isClosable, lifetimeMs, toastKindOf } from "../../src/toast-stack.ts";

// change fix-cron-rejection-notice-dec21：被拒点击提示的纯逻辑——语气保持 neutral、8 秒由
//「neutral × 有动作」的既有映射拿到、锚点解析与回退、按 code 分流、无 ✕ / 无关闭钮（有任务档）。

test("语气保持 neutral：两条点击被拒 code 不归 error（无 ✕ / 竖条 / role=alert）", () => {
  assert.equal(cronNoticeTone({ code: "cron_click_task_deleted" }), "neutral");
  assert.equal(cronNoticeTone({ code: "cron_click_notice_stale" }), "neutral");
  // 投递连续失败仍是 error（本 change 不改它）。
  assert.equal(cronNoticeTone({ code: "cron_notify_delivery_failed" }), "error");
  assert.equal(cronNoticeTone({ code: "cron_notify_delivery_failed_identity" }), "error");
});

test("按 code 分流：只有两条点击被拒 code 走 cron 锚点", () => {
  assert.equal(isCronClickRejection("cron_click_task_deleted"), true);
  assert.equal(isCronClickRejection("cron_click_notice_stale"), true);
  assert.equal(isCronClickRejection("cron_notify_delivery_failed"), false);
  assert.equal(isCronClickRejection("cron_notify_delivery_failed_identity"), false);
  assert.equal(isCronClickRejection(undefined), false);
  assert.equal(isCronClickRejection("notice_unknown"), false);
  assert.deepEqual([...CRON_CLICK_REJECTION_CODES].sort(), [
    "cron_click_notice_stale",
    "cron_click_task_deleted",
  ]);
});

test("有有效任务：锚指示钮、带动作钮、无关闭钮，8 秒自动消失", () => {
  const plan = cronRejectionPlan(true);
  assert.equal(plan.anchor, "indicator");
  assert.equal(plan.hasAction, true);
  assert.equal(plan.sticky, false);
  assert.equal(plan.dismissible, false);
  // 有动作按钮 → 有自动消失计时；neutral × 有动作 = 8000ms。
  assert.equal(toastKindOf(plan.sticky, plan.hasAction), "actioned");
  assert.equal(lifetimeMs("neutral", plan.hasAction), 8000);
  // neutral 且非 sticky-dismissible → 无关闭钮（无 ✕ / 关闭钮）。
  assert.equal(isClosable("neutral", plan.sticky, plan.dismissible), false);
});

test("无有效任务：回退 modeline 右段、无动作钮、常驻可关闭（不自动消失）", () => {
  const plan = cronRejectionPlan(false);
  assert.equal(plan.anchor, "modeline-right");
  assert.equal(plan.hasAction, false);
  assert.equal(plan.sticky, true);
  assert.equal(plan.dismissible, true);
  // 常驻（persistent）→ 无自动消失计时；sticky && dismissible → 有关闭钮（读屏名取 D961）。
  assert.equal(toastKindOf(plan.sticky, plan.hasAction), "persistent");
  assert.equal(isClosable("neutral", plan.sticky, plan.dismissible), true);
  // 反向必红：无动作的 neutral 若走自动消失档是 3500，不是本档——本档靠 sticky 拿常驻、不靠时长。
  assert.equal(lifetimeMs("neutral", false), 3500);
});

test("lifetimeMs：neutral 有动作 8000、无动作 3500（反向必红：去掉动作钮即回落 3500）", () => {
  assert.equal(lifetimeMs("neutral", true), 8000);
  assert.equal(lifetimeMs("neutral", false), 3500);
  assert.notEqual(lifetimeMs("neutral", true), lifetimeMs("neutral", false));
});

// fix-cron-rejection-variant-dec22：冷启动重放时被拒提示早于首次 cron:state 到达，闸门让提示
// 等首次状态已知再判档，超时兜底不丢提示。

test("指示钮首次状态闸门：未知时等待，markKnown 后按已知兑现（带动作钮档）", async () => {
  const gate = new CronIndicatorGate();
  assert.equal(gate.isKnown(), false);
  const wait = gate.waitKnown(1000);
  assert.equal(gate.isKnown(), false);
  gate.markKnown();
  assert.equal(await wait, true);
  assert.equal(gate.isKnown(), true);
});

test("指示钮首次状态闸门：兜底超时后按当时状态兑现（不丢提示、不抛错）", async () => {
  const gate = new CronIndicatorGate();
  const wait = gate.waitKnown(10);
  assert.equal(await wait, false); // 超时兜底 → false
  assert.equal(gate.isKnown(), false); // 超时不置位，后续 markKnown 仍可兑现其它等待者
});

test("指示钮首次状态闸门：状态已知时立即兑现，不再等待", async () => {
  const gate = new CronIndicatorGate();
  gate.markKnown();
  assert.equal(gate.isKnown(), true);
  assert.equal(await gate.waitKnown(10), true);
});

test("指示钮首次状态闸门：markKnown 幂等，唤醒全部等待者", async () => {
  const gate = new CronIndicatorGate();
  const a = gate.waitKnown(1000);
  const b = gate.waitKnown(1000);
  gate.markKnown();
  gate.markKnown(); // 幂等
  assert.deepEqual([await a, await b], [true, true]);
});
