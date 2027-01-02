// src/preview/endMarker.ts 的纯逻辑单测（change document-end-marker；change
// show-document-end-marker-all-docs-nov27 起判据扩大到所有已完成布局的 md 文档）：
// 出现判据的真值表与文案表 D114 的一致性。
//
// 不在这一层：标记的 DOM 组装与几何（需要 DOM 与布局引擎）——那部分归
// tests/visual/scenes/end-marker.spec.ts（短文 / 长文两态、视口为 0、滚动高度恒定、形态与配色、
// 非文档性、M238 位置不变量、M251 模式切换矩阵）与 scripts/acceptance/scenarios/27-document-end-marker.md（真机）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { COPY } from "../../src/copy-data.ts";
import { END_MARKER_TEXT, endMarkerVisible } from "../../src/preview/endMarker.ts";

test("出现判据：只要已完成布局（可用视口高度 > 0）就显示，与内容高度无关", () => {
  // 判据不再接收内容高度——short / long / 空文档同一个问题，答案只由布局是否完成决定
  assert.equal(endMarkerVisible(733), true);
  assert.equal(endMarkerVisible(1), true);
  assert.equal(endMarkerVisible(4000), true);
});

test("可用视口高度为零时一律不显示（未布局 / 被完全遮挡）", () => {
  assert.equal(endMarkerVisible(0), false);
  // 负值同样按不显示处理（判据不因异常读数翻成显示）
  assert.equal(endMarkerVisible(-1), false);
});

test("文档结束标记中英文均为 END，与文案表一致", () => {
  assert.equal(END_MARKER_TEXT, "END");
  assert.equal(COPY.D114.zh, END_MARKER_TEXT);
  assert.equal(COPY.D114.en, END_MARKER_TEXT);
});
