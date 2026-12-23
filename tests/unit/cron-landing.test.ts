// src/cron-landing.ts 的三档降级判定与标题重算（change add-cron-run-landing-dec22）：纯函数，
// 反向必红与逐条分支都在这里断言（tasks 4.3 / 4.7）。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  landingDirtyDecision,
  landingModeIsPrompt,
  landingPlan,
  landingUnavailableMessage,
  resolveLandingHeading,
  runLandingOpen,
} from "../../src/cron-landing.ts";

// 落地「零字节改动」的机器断言（tasks 6.3）：直接 import 生产代码 revealLineSpec（src/editor.ts 的
// revealLineAt 唯一事务构造，jumpToLine / revealLine 都经它），断言其事务恒不产生 docChanged、
// 不进撤销栈、不改变文档内容。真 EditorView 需要 DOM（见 tests/unit/README.md），本层在真
// EditorState 上驱动同一份生产事务。
import { EditorState } from "@codemirror/state";
import { history, undoDepth } from "@codemirror/commands";
import { revealLineSpec } from "../../src/landing-reveal.ts";

test("落地揭示事务不改写文档：docChanged=false、撤销栈深度不变、文档逐字节不变", () => {
  const doc = "# 标题\n\n正文一段。";
  const state = EditorState.create({ doc, extensions: [history()] });
  const depthBefore = undoDepth(state);
  const tr = state.update(revealLineSpec(3, state.doc));
  assert.equal(tr.docChanged, false, "揭示事务不得产生 docChanged");
  assert.equal(tr.state.doc.toString(), doc, "文档内容逐字节不变");
  assert.equal(undoDepth(tr.state), depthBefore, "撤销栈深度不变");
});

test("landingPlan 指纹一致且行号在界 → 用行号", () => {
  const plan = landingPlan({ revisionMatch: true, line: 12, heading: null, totalLines: 20 });
  assert.deepEqual(plan, { kind: "line", line: 12 });
});

test("landingPlan 行号越界 → 只打开并提示，不静默钳到末行", () => {
  const plan = landingPlan({ revisionMatch: true, line: 99, heading: null, totalLines: 20 });
  assert.deepEqual(plan, { kind: "open-only", message: "D1445" });
  const zero = landingPlan({ revisionMatch: true, line: 0, heading: null, totalLines: 20 });
  assert.deepEqual(zero, { kind: "open-only", message: "D1445" });
});

test("landingPlan 带 heading（指纹一致但无 line，或已不一致）→ 按标题重算", () => {
  assert.deepEqual(landingPlan({ revisionMatch: true, line: null, heading: "今天", totalLines: 20 }), {
    kind: "heading",
  });
  assert.deepEqual(landingPlan({ revisionMatch: false, line: null, heading: "今天", totalLines: 20 }), {
    kind: "heading",
  });
});

test("landingPlan 指纹已不一致且无 heading → 只打开并提示", () => {
  assert.deepEqual(landingPlan({ revisionMatch: false, line: null, heading: null, totalLines: 20 }), {
    kind: "open-only",
    message: "D1442",
  });
});

test("landingPlan 指纹一致但无 line 无 heading → 只打开且无提示", () => {
  assert.deepEqual(landingPlan({ revisionMatch: true, line: null, heading: null, totalLines: 20 }), {
    kind: "open-only",
    message: null,
  });
});

test("resolveLandingHeading 唯一匹配才落点", () => {
  const headings = [
    { text: "昨天", line: 3 },
    { text: "今天", line: 10 },
    { text: "明天", line: 20 },
  ];
  assert.deepEqual(resolveLandingHeading(headings, "今天"), { kind: "line", line: 10 });
});

test("resolveLandingHeading 零匹配 → 只打开并提示标题未找到", () => {
  assert.deepEqual(resolveLandingHeading([{ text: "昨天", line: 3 }], "今天"), {
    kind: "open-only",
    message: "D1443",
  });
});

test("resolveLandingHeading 多匹配 → 只打开并提示，不猜第一个", () => {
  const headings = [
    { text: "今天", line: 3 },
    { text: "今天", line: 9 },
  ];
  assert.deepEqual(resolveLandingHeading(headings, "今天"), {
    kind: "open-only",
    message: "D1444",
  });
});

test("landingUnavailableMessage 逃逸与不可读同收口到「文件已不存在」", () => {
  // 逃逸（路径出界）与不可读（不存在 / deny / 非文件）都只给 D1440，不做模糊匹配。
  assert.equal(landingUnavailableMessage("fs_path_escape"), "D1440");
  assert.equal(landingUnavailableMessage("fs_not_found"), "D1440");
  assert.equal(landingUnavailableMessage(null), null);
  assert.equal(landingUnavailableMessage("fs_read_failed"), null, "其它错误码不在此收口");
});

test("landingDirtyDecision dirty 目标只打开不定位 + 一句人话", () => {
  assert.deepEqual(landingDirtyDecision(true), { openOnly: true, message: "D1441" });
  assert.deepEqual(landingDirtyDecision(false), { openOnly: false, message: null });
});

test("landingModeIsPrompt 两种取值：prompt 给提示、immediate 直接落地", () => {
  assert.equal(landingModeIsPrompt("prompt"), true);
  assert.equal(landingModeIsPrompt("immediate"), false);
});

// 「失败必有人话」的机器判据（分支 fix-cron-landing-click-dec23）：落地的「打开 + 落点」段
// 任何失败形态都必须经 onFailure 上屏，MUST NOT 静默返回（真机 2026-12-23 现场）。
test("runLandingOpen 打开返回 false → 一句人话，且不跑 afterOpened", async () => {
  const failures: string[] = [];
  let afterOpened = 0;
  await runLandingOpen({
    open: async () => false,
    afterOpened: () => {
      afterOpened += 1;
    },
    onFailure: (text) => failures.push(text),
    notOpenedText: "没能打开",
    errorText: () => "不该走到这里",
  });
  assert.deepEqual(failures, ["没能打开"]);
  assert.equal(afterOpened, 0);
});

test("runLandingOpen 打开抛异常 → 走 errorText 收口", async () => {
  const failures: string[] = [];
  await runLandingOpen({
    open: async () => {
      throw new Error("boom");
    },
    onFailure: (text) => failures.push(text),
    notOpenedText: "没能打开",
    errorText: (error) => `错误：${(error as Error).message}`,
  });
  assert.deepEqual(failures, ["错误：boom"]);
});

test("runLandingOpen afterOpened 抛异常 → 同样收口成人话", async () => {
  const failures: string[] = [];
  await runLandingOpen({
    open: async () => true,
    afterOpened: () => {
      throw new Error("reveal 失败");
    },
    onFailure: (text) => failures.push(text),
    notOpenedText: "没能打开",
    errorText: (error) => `错误：${(error as Error).message}`,
  });
  assert.deepEqual(failures, ["错误：reveal 失败"]);
});

test("runLandingOpen 成功 → 不提示，afterOpened 跑一次", async () => {
  const failures: string[] = [];
  let afterOpened = 0;
  await runLandingOpen({
    open: async () => true,
    afterOpened: () => {
      afterOpened += 1;
    },
    onFailure: (text) => failures.push(text),
    notOpenedText: "没能打开",
    errorText: () => "不该走到这里",
  });
  assert.deepEqual(failures, []);
  assert.equal(afterOpened, 1);
});

test("runLandingOpen 没有 afterOpened 时成功也不提示", async () => {
  const failures: string[] = [];
  await runLandingOpen({
    open: async () => true,
    onFailure: (text) => failures.push(text),
    notOpenedText: "没能打开",
    errorText: () => "不该走到这里",
  });
  assert.deepEqual(failures, []);
});

