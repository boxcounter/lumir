// 普通点击的抬手判定（change unify-document-navigation-dec06 r1）：
// 修饰键 / 位移 / 源会话身份三条各自可证伪，DOM 手势测试覆盖不到的层在这里钉住。
import assert from "node:assert/strict";
import { test } from "node:test";
import { CLICK_JITTER_PX, pointerClickOutcome } from "../../src/pointer-gesture.ts";
import type { GestureActive, GestureRelease, GestureStart } from "../../src/pointer-gesture.ts";

const sessionA = { id: "a" };
const sessionB = { id: "b" };
const start: GestureStart = { x: 100, y: 50, session: sessionA, path: "a.md" };

function release(overrides: Partial<GestureRelease> = {}): GestureRelease {
  return { x: 100, y: 50, button: 0, metaKey: false, shiftKey: false, altKey: false, ctrlKey: false, ...overrides };
}
function active(overrides: Partial<GestureActive> = {}): GestureActive {
  return { session: sessionA, path: "a.md", ...overrides };
}

test("干净点击跟随", () => {
  assert.equal(pointerClickOutcome(start, release(), active()), "follow");
});

test("抬起时任一修饰键为真都不跟随（按下后才按 / 按下又松开都收在这里）", () => {
  for (const modifier of ["metaKey", "shiftKey", "altKey", "ctrlKey"] as const) {
    assert.equal(pointerClickOutcome(start, release({ [modifier]: true }), active()), "ignore", modifier);
  }
});

test("位移超过点击抖动不跟随；等于上限仍算点击", () => {
  assert.equal(pointerClickOutcome(start, release({ x: start.x + CLICK_JITTER_PX }), active()), "follow");
  assert.equal(pointerClickOutcome(start, release({ x: start.x + CLICK_JITTER_PX + 1 }), active()), "ignore");
  assert.equal(pointerClickOutcome(start, release({ y: start.y - CLICK_JITTER_PX - 1 }), active()), "ignore");
});

test("源会话对象或路径变化都不跟随", () => {
  assert.equal(pointerClickOutcome(start, release(), active({ session: sessionB })), "ignore");
  assert.equal(pointerClickOutcome(start, release(), active({ path: "c.md" })), "ignore");
});

test("按下时带进来的主动作原样返回：menu 与 follow 共用同一套修饰键 / 位移 / 会话判定", () => {
  const menuStart: GestureStart = { ...start, action: "menu" };
  assert.equal(pointerClickOutcome(menuStart, release(), active()), "menu");
  // 缺省视为 follow（既有应用内笔记路径不受影响）。
  assert.equal(pointerClickOutcome({ ...start, action: undefined }, release(), active()), "follow");
  // 三条判定对 menu 同样成立：任一不满足即 ignore，不会误弹菜单。
  for (const modifier of ["metaKey", "shiftKey", "altKey", "ctrlKey"] as const) {
    assert.equal(pointerClickOutcome(menuStart, release({ [modifier]: true }), active()), "ignore", modifier);
  }
  assert.equal(pointerClickOutcome(menuStart, release({ x: menuStart.x + CLICK_JITTER_PX + 1 }), active()), "ignore");
  assert.equal(pointerClickOutcome(menuStart, release(), active({ session: sessionB })), "ignore");
  assert.equal(pointerClickOutcome(menuStart, release({ button: 2 }), active()), "ignore");
});

test("非左键不跟随", () => {
  assert.equal(pointerClickOutcome(start, release({ button: 2 }), active()), "ignore");
});
