// src/cron-panel.ts 的纯逻辑层：modeline cron 指示钮的三态 × 窄窗 → 视图模型（hidden / title /
// 可见标签）。数据只来自后端 `cron:state` 推送（has_tasks + 三态），本层不碰 DOM。
//
// 在这层验的：没有有效任务时整钮隐藏；三态状态词进 title（WKWebView 下 AX 可读的唯一载体）；
// 窄窗退为图标形态（可见标签清空，title 仍完整）。
// 不在这层（DOM 行为）：popover 打开 / 焦点 / Escape 关闭——归 tests/visual 的
// cron-modeline.spec.ts 与 popup-nav-matrix.spec.ts（本层纪律不许造 DOM 替身）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { cronIndicatorView } from "../../src/cron-panel.ts";

test("没有有效任务时整钮隐藏，title 与标签为空", () => {
  const view = cronIndicatorView({ hasTasks: false, indicator: "idle", narrow: false });
  assert.equal(view.hidden, true);
  assert.equal(view.title, "");
  assert.equal(view.label, "");
});

test("三态状态词进 title，宽窗可见标签 = 状态词（单测环境语言钉 zh）", () => {
  const cases: Array<["idle" | "running" | "unread_failure", string]> = [
    ["idle", "空闲"],
    ["running", "运行中"],
    ["unread_failure", "有未读失败"],
  ];
  for (const [indicator, word] of cases) {
    const view = cronIndicatorView({ hasTasks: true, indicator, narrow: false });
    assert.equal(view.hidden, false, indicator);
    assert.equal(view.title, `定时任务：${word}`, indicator);
    assert.equal(view.label, word, indicator);
  }
});

test("窄窗退为图标形态：可见标签清空，title 仍含状态词", () => {
  const view = cronIndicatorView({ hasTasks: true, indicator: "unread_failure", narrow: true });
  assert.equal(view.label, "");
  assert.equal(view.title, "定时任务：有未读失败");
});
