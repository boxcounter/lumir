// 共享 IME 准入的零 DOM 单测（change fix-input-face-ime-keys-dec02）。
//
// 合同：docs/specs/text-input-faces.md 的 T4。三条必须被挡住的序列（缺陷现场
// `.local/probes/tree-ime-enter-dec02/evidence.json`）：
//   ① compositionstart → Enter(isComposing=true, keyCode=229)
//   ② compositionstart → Enter(isComposing=false, keyCode=229)
//   ③ compositionstart → compositionend → Enter(isComposing=false, keyCode=13)
// 正向对照：普通 Enter 放行；⇧Enter / ⌘Enter 不是 IME 确认键，不被确认窗吞；
// 普通 Escape 放行；组合期 Escape 归输入法。
//
// 本文件只驱动纯状态机；DOM 接线（compositionstart/end 事件真的挂上了）由浏览器矩阵
// `tests/visual/scenes/input-face-ime-enter-dec02.spec.ts` 与验收场景分工。

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  IME_CONFIRM_WINDOW_MS,
  bindImeLifecycle,
  imeEnterAdmission,
  isImeKeydown,
} from "../../src/ime-keys.ts";

const T0 = 1_000_000;

interface KeyInit {
  key: string;
  isComposing?: boolean;
  keyCode?: number;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

function key(init: KeyInit): {
  key: string;
  isComposing: boolean;
  keyCode: number;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
} {
  return {
    key: init.key,
    isComposing: init.isComposing === true,
    keyCode: init.keyCode ?? (init.key === "Enter" ? 13 : 0),
    shiftKey: init.shiftKey === true,
    metaKey: init.metaKey === true,
    ctrlKey: init.ctrlKey === true,
    altKey: init.altKey === true,
  };
}

// ── 谓词 ────────────────────────────────────────────────────────────────────

test("isImeKeydown：组合期与 229 两种自报信号都命中，普通键不命中", () => {
  assert.equal(isImeKeydown(key({ key: "Enter", isComposing: true, keyCode: 13 })), true);
  assert.equal(isImeKeydown(key({ key: "Enter", isComposing: false, keyCode: 229 })), true);
  assert.equal(isImeKeydown(key({ key: "Enter", isComposing: false, keyCode: 13 })), false);
  assert.equal(isImeKeydown(key({ key: "a", isComposing: false, keyCode: 0 })), false);
});

// ── 原生准入：三条确认序 ────────────────────────────────────────────────────

test("原生准入 ①：组合期 Enter 归输入法；随后 compositionend 不开窗，下一拍 Enter 放行", () => {
  const admission = imeEnterAdmission();
  admission.compositionStart();
  assert.equal(admission.blocks(key({ key: "Enter", isComposing: true, keyCode: 229 }), T0), true);
  admission.compositionEnd(T0 + 10);
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + 20), false);
});

test("原生准入 ②：isComposing 已复位但 keyCode=229 的确认拍仍归输入法，且不开窗", () => {
  const admission = imeEnterAdmission();
  admission.compositionStart();
  assert.equal(admission.blocks(key({ key: "Enter", isComposing: false, keyCode: 229 }), T0), true);
  admission.compositionEnd(T0 + 10);
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + 20), false);
});

test("原生准入 ③：compositionend 后确认窗内的普通 Enter 被吞，下一拍 Enter 放行", () => {
  const admission = imeEnterAdmission();
  admission.compositionStart();
  admission.compositionEnd(T0);
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + 10), true);
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + 20), false);
});

test("原生准入：确认窗超时后的 Enter 放行", () => {
  const admission = imeEnterAdmission();
  admission.compositionStart();
  admission.compositionEnd(T0);
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + IME_CONFIRM_WINDOW_MS + 1), false);
});

// ── 正向对照：正常输入不被破坏 ──────────────────────────────────────────────

test("普通 Enter：没有组合时直接放行", () => {
  const admission = imeEnterAdmission();
  assert.equal(admission.blocks(key({ key: "Enter" }), T0), false);
});

test("⇧Enter：不是 IME 确认键，确认窗内也放行（并关窗）", () => {
  const admission = imeEnterAdmission();
  admission.compositionStart();
  admission.compositionEnd(T0);
  assert.equal(admission.blocks(key({ key: "Enter", shiftKey: true }), T0 + 10), false);
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + 20), false);
});

test("⌘Enter / ⌃Enter：不是 IME 确认键，确认窗内也放行", () => {
  for (const init of [
    { key: "Enter", metaKey: true },
    { key: "Enter", ctrlKey: true },
  ] as const) {
    const admission = imeEnterAdmission();
    admission.compositionStart();
    admission.compositionEnd(T0);
    assert.equal(admission.blocks(key(init), T0 + 10), false);
  }
});

test("组合期 Escape / 非 Enter 键归输入法；普通 Escape 放行", () => {
  const admission = imeEnterAdmission();
  admission.compositionStart();
  assert.equal(admission.blocks(key({ key: "Escape" }), T0), true);
  assert.equal(admission.blocks(key({ key: "a" }), T0 + 1), true);
  admission.compositionEnd(T0 + 10);
  // 组合期没有收到确认 Enter：compositionend 开窗，但 Escape 不是确认键——放行并关窗。
  assert.equal(admission.blocks(key({ key: "Escape" }), T0 + 20), false);
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + 30), false);
});

test("确认窗内的普通字符是真实输入：关窗，随后的 Enter 放行", () => {
  const admission = imeEnterAdmission();
  admission.compositionStart();
  admission.compositionEnd(T0);
  assert.equal(admission.blocks(key({ key: "a" }), T0 + 10), false);
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + 20), false);
});

test("确认窗未消费时新的 compositionstart 直接关窗", () => {
  const admission = imeEnterAdmission();
  admission.compositionStart();
  admission.compositionEnd(T0);
  admission.compositionStart();
  assert.equal(admission.blocks(key({ key: "Enter", isComposing: true, keyCode: 229 }), T0 + 20), true);
  admission.compositionEnd(T0 + 30);
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + 40), false);
});

// ── DOM 接线：只验证事件名与状态推进，不碰真实 DOM ─────────────────────────

test("bindImeLifecycle：compositionstart / compositionend 推进同一份准入状态", () => {
  const handlers = new Map<string, (event: unknown) => void>();
  const target = {
    addEventListener(type: string, handler: (event: unknown) => void) {
      handlers.set(type, handler);
    },
  };
  const admission = imeEnterAdmission();
  bindImeLifecycle(target, admission);
  assert.deepEqual([...handlers.keys()].sort(), ["compositionend", "compositionstart"]);

  handlers.get("compositionstart")?.({});
  assert.equal(admission.blocks(key({ key: "a" }), T0), true, "组合期非 Enter 键归输入法");
  handlers.get("compositionend")?.({});
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + 10), true, "确认窗内的确认拍被吞");
  assert.equal(admission.blocks(key({ key: "Enter" }), T0 + 20), false, "确认窗消费后放行");
});
