// 普通点击的抬手判定（change unify-document-navigation-dec06 r1）：
// 修饰键 / 位移 / 源会话身份三条各自可证伪，DOM 手势测试覆盖不到的层在这里钉住。
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLICK_JITTER_PX,
  elementClickOutcome,
  elementKeyOutcome,
  imageSourceEntry,
  isDoubleClickUpgrade,
  pointerClickOutcome,
} from "../../src/pointer-gesture.ts";
import type { ElementKey, ElementRelease, GestureActive, GestureRelease, GestureStart } from "../../src/pointer-gesture.ts";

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


// ── 只读面元素的共用判据（change fix-activatable-deviations-dec12）────────────────────────────

const press = { x: 100, y: 50 };
function elementRelease(overrides: Partial<ElementRelease> = {}): ElementRelease {
  return { x: 100, y: 50, detail: 1, button: 0, metaKey: false, shiftKey: false, altKey: false, ctrlKey: false, ...overrides };
}

test("只读面点击：无修饰、无位移 = plain；仅 ⌘ = cmd", () => {
  assert.equal(elementClickOutcome(press, elementRelease()), "plain");
  assert.equal(elementClickOutcome(press, elementRelease({ metaKey: true })), "cmd");
});

test("只读面点击：⌃ / ⇧ / ⌥ 任一在场都 ignore，含与 ⌘ 同按（不依赖浏览器是否为 ⌃-点击派发 click）", () => {
  for (const modifier of ["ctrlKey", "shiftKey", "altKey"] as const) {
    assert.equal(elementClickOutcome(press, elementRelease({ [modifier]: true })), "ignore", modifier);
    assert.equal(elementClickOutcome(press, elementRelease({ [modifier]: true, metaKey: true })), "ignore", modifier + "+meta");
  }
});

test("只读面点击：位移上限边界（等于上限仍是点击，+1 是拖拽），cmd 同样受位移约束", () => {
  assert.equal(elementClickOutcome(press, elementRelease({ x: press.x + CLICK_JITTER_PX })), "plain");
  assert.equal(elementClickOutcome(press, elementRelease({ x: press.x + CLICK_JITTER_PX + 1 })), "ignore");
  assert.equal(elementClickOutcome(press, elementRelease({ y: press.y - CLICK_JITTER_PX - 1 })), "ignore");
  assert.equal(elementClickOutcome(press, elementRelease({ x: press.x + CLICK_JITTER_PX + 1, metaKey: true })), "ignore");
});

test("只读面点击：键盘合成的 click（detail 为 0）不判位移，修饰键判据照常", () => {
  assert.equal(elementClickOutcome(press, elementRelease({ detail: 0, x: 0, y: 0 })), "plain");
  assert.equal(elementClickOutcome(press, elementRelease({ detail: 0, x: 0, y: 0, metaKey: true })), "cmd");
  assert.equal(elementClickOutcome(press, elementRelease({ detail: 0, x: 0, y: 0, ctrlKey: true })), "ignore");
  // 没有按下记录（按下发生在监听之外）也不判位移。
  assert.equal(elementClickOutcome(null, elementRelease()), "plain");
});

test("只读面点击：非主键 ignore", () => {
  assert.equal(elementClickOutcome(press, elementRelease({ button: 1 })), "ignore");
  assert.equal(elementClickOutcome(press, elementRelease({ button: 2 })), "ignore");
});

function key(overrides: Partial<ElementKey> = {}): ElementKey {
  return { key: "Enter", metaKey: false, shiftKey: false, altKey: false, ctrlKey: false, ...overrides };
}

test("只读面键盘：Enter = plain，⌘⏎ = cmd，⌥⏎ = alt（只有 ↗︎ 类调用方使用，其余忽略），⌃⏎ / ⇧⏎ 与任何多修饰组合 = ignore", () => {
  assert.equal(elementKeyOutcome(key()), "plain");
  assert.equal(elementKeyOutcome(key({ metaKey: true })), "cmd");
  assert.equal(elementKeyOutcome(key({ altKey: true })), "alt");
  assert.equal(elementKeyOutcome(key({ ctrlKey: true })), "ignore");
  assert.equal(elementKeyOutcome(key({ shiftKey: true })), "ignore");
  assert.equal(elementKeyOutcome(key({ metaKey: true, altKey: true })), "ignore");
  assert.equal(elementKeyOutcome(key({ metaKey: true, shiftKey: true })), "ignore");
  assert.equal(elementKeyOutcome(key({ altKey: true, ctrlKey: true })), "ignore");
});

test("只读面键盘：Space 只在调用方声明接受时无修饰激活；其他键一律 ignore", () => {
  assert.equal(elementKeyOutcome(key({ key: " " })), "ignore");
  assert.equal(elementKeyOutcome(key({ key: " " }), { space: true }), "plain");
  assert.equal(elementKeyOutcome(key({ key: " ", metaKey: true }), { space: true }), "ignore");
  assert.equal(elementKeyOutcome(key({ key: " ", altKey: true }), { space: true }), "ignore");
  assert.equal(elementKeyOutcome(key({ key: "a" })), "ignore");
  assert.equal(elementKeyOutcome(key({ key: "Escape" })), "ignore");
});


test("点击抖动上限钉死为 4px（规格「移动超过 4px」的数值来源；边界测试都相对这个常量，常量被悄悄改大时只有这一条会红）", () => {
  assert.equal(CLICK_JITTER_PX, 4);
});

// ── 编辑器图片单击放大（change fix-editor-image-click-dec12，Alex 2026-12-12 采纳 B）──────────────────────

test("只读面点击：双击的第二下（detail ≥ 2）不激活——第一下已经激活过，第二下不是新的点击", () => {
  const press = { x: 10, y: 10 };
  const rel = (detail: number) => ({ x: 10, y: 10, detail, button: 0, metaKey: false, shiftKey: false, altKey: false, ctrlKey: false });
  assert.equal(elementClickOutcome(press, rel(1)), "plain");
  assert.equal(elementClickOutcome(press, rel(2)), "ignore");
  assert.equal(elementClickOutcome(press, rel(3)), "ignore");
  // 区分度对照：键盘合成的 click（detail 0）照旧激活；⌘ 的第二下同样不激活。
  assert.equal(elementClickOutcome(null, rel(0)), "plain");
  assert.equal(elementClickOutcome(press, { ...rel(2), metaKey: true }), "ignore");
});

test("图片双击升级：单击打开遮罩后，位置相近的无修饰主键第二下（detail 2）才升级为「进入源码」", () => {
  const opened = { x: 100, y: 80 };
  const second = { x: 101, y: 80, button: 0, detail: 2, metaKey: false, shiftKey: false, altKey: false, ctrlKey: false };
  assert.equal(isDoubleClickUpgrade(opened, second), true);
  // 没有打开记录（第一击没有打开遮罩）：不升级。
  assert.equal(isDoubleClickUpgrade(null, second), false);
  // 不是第二击（detail 1 / 3）、非主键：不升级。
  assert.equal(isDoubleClickUpgrade(opened, { ...second, detail: 1 }), false);
  assert.equal(isDoubleClickUpgrade(opened, { ...second, detail: 3 }), false);
  assert.equal(isDoubleClickUpgrade(opened, { ...second, button: 2 }), false);
  // 任一修饰键在场：留给遮罩自己的关闭路径。
  for (const modifier of ["metaKey", "shiftKey", "altKey", "ctrlKey"] as const) {
    assert.equal(isDoubleClickUpgrade(opened, { ...second, [modifier]: true }), false, modifier);
  }
  // 位移：等于抖动上限仍是同一处，+1 是另一处。
  assert.equal(isDoubleClickUpgrade(opened, { ...second, x: opened.x + CLICK_JITTER_PX, y: opened.y }), true);
  assert.equal(isDoubleClickUpgrade(opened, { ...second, x: opened.x + CLICK_JITTER_PX + 1, y: opened.y }), false);
});

test("图片源码进入点：取点击所在的一侧最近的内部位置，与方向键从该侧第一步进入同一位置", () => {
  // 引用占 [162, 177)：左半 → 起点之后一格，右半 → 终点之前一格。
  assert.equal(imageSourceEntry({ from: 162, to: 177 }, "start"), 163);
  assert.equal(imageSourceEntry({ from: 162, to: 177 }, "end"), 176);
  // 退化区间（长度 < 2，没有内部位置）：落在起点，不越界。
  assert.equal(imageSourceEntry({ from: 5, to: 6 }, "end"), 5);
  assert.equal(imageSourceEntry({ from: 5, to: 5 }, "start"), 5);
});
