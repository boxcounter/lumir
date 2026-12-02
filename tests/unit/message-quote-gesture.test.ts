// tests/unit/message-quote-gesture.test.ts —— 消息摘录跳回的消息身份判定
// （change fix-message-quote-fragment-dec02）。
//
// 合同：消息身份**只**由 role + at 唯一定位。
//   - at 为 null → lost / at-missing（提示不支持，不退回全文搜索）；
//   - role + at 命中 0 条或多条 → lost / message-missing（失锚或歧义，只提示不滚动）；
//   - 恰 1 条 → found。
//
// 断言纪律（REVIEW.md「断言等价于子串」条）：每个正向判据都配一条必须判红/判 lost 的反例——
// role 不符、同秒双消息、无 at、空 transcript 各有一条。

import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveMessageAnchor, type MessageAnchor } from "../../src/message-quote-gesture.ts";
import { formatMessageAt } from "../../src/quote-card.ts";

const T0 = new Date(2026, 9, 10, 21, 40, 33).getTime(); // 2026-10-10T21:40:33 本地
const T1 = T0 + 60_000; // 晚一分钟（格式化后是另一个 ISO 串）

function msg(role: string, at: number | null): MessageAnchor {
  return { role, at };
}

test("role + at 唯一命中 → found，返回消息下标", () => {
  const messages = [msg("user", T0 - 10_000), msg("assistant", T0), msg("user", T0 + 5_000)];
  assert.deepEqual(resolveMessageAnchor(messages, { role: "assistant", at: T0 }), { kind: "found", index: 1 });
});

test("at 为 null → 直接 lost / at-missing，不退回全文搜索", () => {
  const messages = [msg("assistant", null), msg("user", T0)];
  assert.deepEqual(resolveMessageAnchor(messages, { role: "assistant", at: null }), {
    kind: "lost",
    reason: "at-missing",
  });
});

test("同秒双消息（同 role 同秒，命中 ≥2）→ lost / message-missing，不猜", () => {
  const messages = [msg("assistant", T0), msg("assistant", T0)];
  assert.deepEqual(resolveMessageAnchor(messages, { role: "assistant", at: T0 }), {
    kind: "lost",
    reason: "message-missing",
  });
});

test("多消息同文不参与身份判定：同文两条按 role + at 唯一定位，不取首个", () => {
  // 消息锚没有文本字段：同文消息不会让定位退化成「取第一个包含摘录原文的消息」。
  const messages = [msg("assistant", T0), msg("assistant", T1)];
  assert.deepEqual(resolveMessageAnchor(messages, { role: "assistant", at: T1 }), { kind: "found", index: 1 });
});

test("role 必须相符：同秒但角色不同的消息不算命中", () => {
  const messages = [msg("user", T0)];
  assert.deepEqual(resolveMessageAnchor(messages, { role: "assistant", at: T0 }), {
    kind: "lost",
    reason: "message-missing",
  });
});

test("at 差一秒（格式化后不同串）不算命中；无任何消息也是 lost", () => {
  const messages = [msg("assistant", T1)];
  assert.deepEqual(resolveMessageAnchor(messages, { role: "assistant", at: T0 }), {
    kind: "lost",
    reason: "message-missing",
  });
  assert.deepEqual(resolveMessageAnchor([], { role: "assistant", at: T0 }), {
    kind: "lost",
    reason: "message-missing",
  });
});

test("同一秒内的毫秒差异仍算同一消息（格式化到秒比较）", () => {
  const messages = [msg("assistant", T0 + 400)];
  assert.deepEqual(resolveMessageAnchor(messages, { role: "assistant", at: T0 }), { kind: "found", index: 0 });
  assert.equal(formatMessageAt(T0), formatMessageAt(T0 + 400));
});
