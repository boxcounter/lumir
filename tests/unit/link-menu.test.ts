// 链接菜单的零 DOM 部分（change align-link-activation-dec11）：放置钳制。
// 键位识别与游标移动已归共用 helper（tests/unit/popup-nav.test.ts，change propose-popup-nav-contract-dec11）；
// DOM 行为（持焦、层栈、焦点归还）由视觉场景 activatable-link-menu-dec11 钉。
import assert from "node:assert/strict";
import { test } from "node:test";
import { placeLinkMenu } from "../../src/link-menu.ts";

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
