// 链接菜单的零 DOM 部分（change align-link-activation-dec11）：键位识别 / 游标移动 / 放置钳制。
// DOM 行为（持焦、层栈、焦点归还）由视觉场景 activatable-link-menu-dec11 钉；这里钉的是
// 将来被 popup-nav 共用 helper 替换的那两个纯函数的口径，以及放置算法。
import assert from "node:assert/strict";
import { test } from "node:test";
import { linkMenuIntent, moveCursor, placeLinkMenu } from "../../src/link-menu.ts";

function key(init: Partial<Parameters<typeof linkMenuIntent>[0]> & { key: string }): Parameters<typeof linkMenuIntent>[0] {
  return { code: init.key, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...init };
}

test("↑↓ 与 ⌃N / ⌃P 等价；Enter 执行；⌃G 关闭；Tab 主动关闭", () => {
  assert.equal(linkMenuIntent(key({ key: "ArrowDown" })), "next");
  assert.equal(linkMenuIntent(key({ key: "n", code: "KeyN", ctrlKey: true })), "next");
  assert.equal(linkMenuIntent(key({ key: "ArrowUp" })), "prev");
  assert.equal(linkMenuIntent(key({ key: "p", code: "KeyP", ctrlKey: true })), "prev");
  assert.equal(linkMenuIntent(key({ key: "Enter" })), "accept");
  assert.equal(linkMenuIntent(key({ key: "g", code: "KeyG", ctrlKey: true })), "close");
  assert.equal(linkMenuIntent(key({ key: "Tab" })), "tab");
  assert.equal(linkMenuIntent(key({ key: "Tab", shiftKey: true })), "tab");
});

test("带 ⇧ ⌘ ⌥ 的同名键不消费；无关键不消费", () => {
  assert.equal(linkMenuIntent(key({ key: "ArrowDown", shiftKey: true })), null);
  assert.equal(linkMenuIntent(key({ key: "ArrowDown", metaKey: true })), null);
  assert.equal(linkMenuIntent(key({ key: "n", code: "KeyN", ctrlKey: true, shiftKey: true })), null);
  assert.equal(linkMenuIntent(key({ key: "Enter", metaKey: true })), null);
  assert.equal(linkMenuIntent(key({ key: "a", code: "KeyA" })), null);
});

test("输入法组合期整组让路（含没有输入框的菜单）", () => {
  assert.equal(linkMenuIntent(key({ key: "ArrowDown", isComposing: true })), null);
  assert.equal(linkMenuIntent(key({ key: "Enter", keyCode: 229 })), null);
  assert.equal(linkMenuIntent(key({ key: "n", code: "KeyN", ctrlKey: true, isComposing: true })), null);
});

test("moveCursor：到端钳制不环绕，空列表 -1", () => {
  assert.equal(moveCursor(3, 0, 1), 1);
  assert.equal(moveCursor(3, 2, 1), 2);
  assert.equal(moveCursor(3, 0, -1), 0);
  assert.equal(moveCursor(3, 1, -1), 0);
  assert.equal(moveCursor(0, 0, 1), -1);
});

const bounds = { left: 0, top: 0, right: 800, bottom: 600 };
const size = { width: 300, height: 120 };

test("放置：锚点之下、左缘对齐", () => {
  const pos = placeLinkMenu({ left: 100, top: 200, bottom: 220 }, size, bounds);
  assert.deepEqual(pos, { left: 100, top: 226 });
});

test("放置：下方放不下翻到上方；右缘钳在面内", () => {
  const flipped = placeLinkMenu({ left: 100, top: 560, bottom: 580 }, size, bounds);
  assert.equal(flipped.top, 560 - 6 - 120);
  const clamped = placeLinkMenu({ left: 700, top: 100, bottom: 120 }, size, bounds);
  assert.ok(clamped.left + size.width <= bounds.right, "右缘不越出面");
  assert.equal(clamped.left, 800 - 300 - 8);
});

test("放置：上下都放不下时整体钳制在面内", () => {
  const tiny = { left: 0, top: 0, right: 800, bottom: 130 };
  const pos = placeLinkMenu({ left: 10, top: 60, bottom: 80 }, size, tiny);
  assert.ok(pos.top >= tiny.top && pos.top + size.height <= tiny.bottom, "纵向落在面内");
});
