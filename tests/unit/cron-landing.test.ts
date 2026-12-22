// src/cron-landing.ts 的三档降级判定与标题重算（change add-cron-run-landing-dec22）：纯函数，
// 反向必红与逐条分支都在这里断言（tasks 4.3 / 4.7）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { landingPlan, resolveLandingHeading } from "../../src/cron-landing.ts";

// 落地「零字节改动」的机器断言（tasks 6.3）：落地揭示路径的落点事务 = selection + scrollIntoView
// 效果（src/editor.ts 的 revealLineAt 唯一算式，jumpToLine / revealLine 都经它），按 CodeMirror
// 语义这类事务恒不产生 docChanged、不进撤销栈、不改变文档内容。真 EditorView 需要 DOM（见
// tests/unit/README.md），本层在真 EditorState 上对同一事务形状断言。
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history, undoDepth } from "@codemirror/commands";

test("落地揭示事务不改写文档：docChanged=false、撤销栈深度不变、文档逐字节不变", () => {
  const doc = "# 标题\n\n正文一段。";
  const state = EditorState.create({ doc, extensions: [history()] });
  const depthBefore = undoDepth(state);
  // revealLineAt 的落点事务：pos = doc.line(n).from，selection + scrollIntoView effect。
  const pos = state.doc.line(3).from;
  const tr = state.update({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: "center" }),
  });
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

