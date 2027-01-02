// Harness toggle 的悬停提示 / 可访问名文案（change improve-file-open-harness-affordance-nov26，
// 合同 3）：同一枚 toggle 的三处可读身份（钮 title / 钮 aria-label / 面板容器 aria-label）共用
// D327；键盘速查里的同一条命令标签（D648）与命令来由（D345）也 MUST 用 Harness 措辞。
//
// 全表完整性检查不判断措辞，故在此独立断言。
// 本条判的是**取值本身**（逐字）与「旧措辞不再出现」，是文案合同唯一的机器判据。视觉场景
// （m303 / m756 一族）判上屏，二者互补。

import assert from "node:assert/strict";
import { test } from "node:test";
import { COPY } from "../../src/copy-data.ts";

const OLD = /Chat pane|Chat panel/i;
const OLD_ZH = /对话面板/;

test("D327 两档逐字：en「Harness pane」/ zh「Harness 面板」", () => {
  assert.equal(COPY.D327.en, "Harness pane");
  assert.equal(COPY.D327.zh, "Harness 面板");
  assert.doesNotMatch(COPY.D327.en, OLD, "D327 en 不得残留 Chat pane / Chat panel");
  assert.doesNotMatch(COPY.D327.zh, OLD_ZH, "D327 zh 不得残留「对话面板」");
});

test("同一命令的速查标签与来由同用 Harness 措辞（D648 / D345）", () => {
  assert.equal(COPY.D648.zh, "打开或收起 Harness 面板");
  assert.equal(COPY.D648.en, "Toggle the Harness pane");
  assert.doesNotMatch(COPY.D648.zh, OLD_ZH);
  assert.doesNotMatch(COPY.D648.en, OLD);

  // D345 是 ⌘⇧A 的来由文本（键位面板逐条显示）：首句不得再叫「harness chat pane」。
  assert.match(COPY.D345.en, /^Open \/ collapse the Harness pane/);
  assert.doesNotMatch(COPY.D345.en, OLD);
  assert.match(COPY.D345.zh, /^在旁侧 pane 打开 \/ 收起 harness/);
  assert.doesNotMatch(COPY.D345.zh, OLD_ZH);
});
