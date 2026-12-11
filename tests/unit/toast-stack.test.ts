import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TRANSIENT_CAP,
  announceRoleOf,
  isClosable,
  lifetimeMs,
  mergeKey,
  pickEviction,
  toastKindOf,
  type StackEntry,
  type ToastTone,
} from "../../src/toast-stack.ts";

// change propose-toast-stack-dec11：提示条堆叠的纯逻辑。上限 / 收起次序 / 合并键 / 时长映射。

function entry(id: number, kind: StackEntry["kind"], tone: ToastTone, remainingMs: number): StackEntry {
  return { id, kind, tone, remainingMs };
}

test("上限是 3", () => {
  assert.equal(TRANSIENT_CAP, 3);
});

test("时长映射：无动作 3500、有动作 8000，两种语气一致", () => {
  for (const tone of ["neutral", "success"] as const) {
    assert.equal(lifetimeMs(tone, false), 3500);
    assert.equal(lifetimeMs(tone, true), 8000);
  }
});

test("时长映射：error 无论有无动作都是 8000（change add-eink-error-markers-dec11）", () => {
  assert.equal(lifetimeMs("error", false), 8000);
  assert.equal(lifetimeMs("error", true), 8000);
});

test("播报档：只有 error 自带 alert，其余落容器的 status", () => {
  assert.equal(announceRoleOf("error"), "alert");
  assert.equal(announceRoleOf("neutral"), null);
  assert.equal(announceRoleOf("success"), null);
});

test("关闭钮：error 语气恒有；其余语气只有 sticky 且 dismissible 才有", () => {
  assert.equal(isClosable("error", false, false), true);
  assert.equal(isClosable("error", true, false), true);
  for (const tone of ["neutral", "success"] as const) {
    assert.equal(isClosable(tone, false, false), false);
    assert.equal(isClosable(tone, false, true), false);
    assert.equal(isClosable(tone, true, false), false);
    assert.equal(isClosable(tone, true, true), true);
  }
});

test("收起次序：error 后于 neutral / success 被收起，即使它剩余时间最短", () => {
  const list = [
    entry(1, "transient", "error", 200),
    entry(2, "transient", "neutral", 3000),
    entry(3, "transient", "success", 2500),
  ];
  assert.equal(pickEviction(list), 3);
  const allError = [
    entry(4, "transient", "error", 7000),
    entry(5, "transient", "error", 300),
    entry(6, "transient", "error", 5000),
  ];
  assert.equal(pickEviction(allError), 5);
});

test("分类：常驻优先，其次看动作按钮", () => {
  assert.equal(toastKindOf(true, false), "persistent");
  assert.equal(toastKindOf(true, true), "persistent");
  assert.equal(toastKindOf(false, true), "actioned");
  assert.equal(toastKindOf(false, false), "transient");
});

test("合并键：文案相同语气不同不合并，语气相同文案不同不合并", () => {
  assert.equal(mergeKey("已保存", "neutral"), mergeKey("已保存", "neutral"));
  assert.notEqual(mergeKey("已保存", "neutral"), mergeKey("已保存", "success"));
  assert.notEqual(mergeKey("已保存", "neutral"), mergeKey("已保存 ", "neutral"));
});

test("现有瞬态不足上限：不收起", () => {
  assert.equal(pickEviction([]), null);
  assert.equal(pickEviction([entry(1, "transient", "neutral", 100), entry(2, "transient", "neutral", 200)]), null);
});

test("达到上限：收起剩余可见时间最短的那条", () => {
  const list = [
    entry(1, "transient", "neutral", 3000),
    entry(2, "transient", "success", 1000),
    entry(3, "transient", "neutral", 2000),
  ];
  assert.equal(pickEviction(list), 2);
});

test("剩余时间相同：取先进入的", () => {
  const list = [
    entry(7, "transient", "neutral", 1500),
    entry(8, "transient", "neutral", 1500),
    entry(9, "transient", "neutral", 1500),
  ];
  assert.equal(pickEviction(list), 7);
});

test("常驻与带动作的自动消失既不计入上限也不会被选中", () => {
  const list = [
    entry(1, "persistent", "neutral", 0),
    entry(2, "actioned", "neutral", 1),
    entry(3, "transient", "neutral", 3000),
    entry(4, "transient", "neutral", 2000),
  ];
  // 瞬态只有 2 条：没到上限，哪怕常驻 / 带动作的剩余时间更短也不收起
  assert.equal(pickEviction(list), null);
  const full = [...list, entry(5, "transient", "neutral", 2500)];
  assert.equal(pickEviction(full), 4);
});

// 其它语气（本 change 落地时代码里只有 neutral / success；用类型断言代表「将来新增的第三种语气」）。
const OTHER = "other" as unknown as ToastTone;

test("其它语气后于普通语气被收起：即使它剩余时间最短", () => {
  const list = [
    entry(1, "transient", OTHER, 500),
    entry(2, "transient", "neutral", 3000),
    entry(3, "transient", "success", 2000),
  ];
  assert.equal(pickEviction(list), 3);
});

test("现有瞬态全是其它语气：收起其中剩余时间最短的", () => {
  const list = [
    entry(1, "transient", OTHER, 3000),
    entry(2, "transient", OTHER, 500),
    entry(3, "transient", OTHER, 2000),
  ];
  assert.equal(pickEviction(list), 2);
});
