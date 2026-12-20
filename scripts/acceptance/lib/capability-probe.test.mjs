import assert from "node:assert/strict";
import { test } from "node:test";

import { CAPABILITY_CLASSES, manifestProblems } from "./delivery.mjs";
import { EXPERIMENTS, GENERIC_NO_SURFACE, judgeCell, runProbe } from "./capability-probe.mjs";

const APP = 100;
const OTHER = 7;
const REASONS = { "text-locate": "mock：没有选区工具", "pointer-drag": "mock：没有拖拽工具", ime: "mock：没有输入法" };
const INFO = {
  driver: "mock",
  toolVersion: "1.0",
  surfaces: ["keyboard", "press", "set-value", "pointer-click", "scroll"],
  noSurfaceReasons: REASONS,
};

/** 模拟驱动 + 界面：lies 里列出的能力类「自报已发送但界面不变」；steals 里的会把前台抢给被测实例。 */
function mockEnv({ lies = [], steals = [], throws = [], blockReset = false, noFocus = false } = {}) {
  const s = { editor: blockReset ? "bravo-1\n" : "alpha-1\nalpha-2\n", y: 50, front: OTHER, caret: 0 };
  const insert = (text) => {
    s.editor = s.editor.slice(0, s.caret) + text + s.editor.slice(s.caret);
    s.caret += text.length;
  };
  const effect = (cls, fn) => {
    const sent = { ok: true, dispatched: true };
    if (throws.includes(cls)) throw new Error("tool refused " + cls);
    if (!lies.includes(cls)) fn();
    if (steals.includes(cls)) s.front = APP;
    return sent;
  };
  return {
    state: s,
    appPid: APP,
    frontPid: () => s.front,
    async enter() {
      s.front = OTHER;
    },
    async settle() {},
    async read() {
      return { editor: s.editor, textareaY: s.y };
    },
    async reset(file, marker) {
      if (blockReset) return false;
      s.editor = file === "probe-long.md" ? "long-1\nlong-2\n" : "alpha-1\nalpha-2\n";
      s.y = 50;
      s.caret = 0;
      s.front = OTHER;
      return s.editor.includes(marker);
    },
    async focusEditor() {
      return !noFocus;
    },
    async keyboardWorks() {
      return !lies.includes("keyboard") && !throws.includes("keyboard");
    },
    async press() {
      return effect("press", () => (s.editor = "bravo-1\n"));
    },
    async typeText(text) {
      return effect("keyboard", () => insert(text));
    },
    async pressKey(k) {
      return effect("keyboard", () => insert(k));
    },
    async setValue() {
      return effect("set-value", () => (s.editor += "SETV-1"));
    },
    async clickEditorBottom() {
      return effect("pointer-click", () => (s.caret = s.editor.length));
    },
    async scroll() {
      return effect("scroll", () => (s.y -= 10));
    },
  };
}

test("探针自测：诚实的驱动 ⇒ 有投递面的类后台可用；无投递面的类不可用并写明原因", async () => {
  const m = await runProbe({ env: mockEnv(), info: INFO, modes: ["background"] });
  for (const c of Object.keys(EXPERIMENTS)) assert.equal(m.classes[c].background.status, "available", c);
  for (const c of Object.keys(REASONS)) {
    assert.equal(m.classes[c].background.status, "unavailable", c);
    assert.equal(m.classes[c].background.evidence, REASONS[c], "原因文本由驱动提供，主干不替驱动写事实");
  }
  assert.equal(m.classes.press.foreground.status, "untested", "没跑的条件记 untested，不冒充");
  assert.deepEqual(manifestProblems(m), []);
  assert.equal(m.driver, "mock");
  assert.equal(m.toolVersion, "1.0");
});

test("探针自测（反向必红）：自报已发送但界面状态未变 ⇒ 必须记不可用", async () => {
  const m = await runProbe({ env: mockEnv({ lies: ["pointer-click", "set-value"] }), info: INFO, modes: ["background"] });
  assert.equal(m.classes["pointer-click"].background.status, "unavailable");
  assert.match(m.classes["pointer-click"].background.evidence, /界面未变/);
  assert.match(m.classes["pointer-click"].background.evidence, /dispatched/, "证据里留着工具自报，方便看出它在撒谎");
  assert.equal(m.classes["set-value"].background.status, "unavailable");
  assert.equal(m.classes.press.background.status, "available", "没撒谎的类不受牵连");
});

test("探针自测：界面变了但后台投递抢了前台 ⇒ 不可用（其后的后台实验因前台已被抢记 untested）；工具报错 ⇒ 不可用", async () => {
  const m = await runProbe({ env: mockEnv({ steals: ["press"] }), info: INFO, modes: ["background"] });
  assert.equal(m.classes.press.background.status, "unavailable");
  assert.match(m.classes.press.background.evidence, /前台变成了被测实例/);
  assert.equal(m.classes.keyboard.background.status, "untested");
  const m2 = await runProbe({ env: mockEnv({ throws: ["scroll"] }), info: INFO, modes: ["background"] });
  assert.equal(m2.classes.scroll.background.status, "unavailable");
  assert.match(m2.classes.scroll.background.evidence, /工具报错/);
});

test("探针自测：前置不成立 ⇒ untested（不冒充不可用）；键盘不可用时依赖它的指针实验也是 untested", async () => {
  const m1 = await runProbe({ env: mockEnv({ blockReset: true }), info: INFO, modes: ["background"] });
  for (const c of Object.keys(EXPERIMENTS)) assert.equal(m1.classes[c].background.status, "untested", c);
  const m2 = await runProbe({ env: mockEnv({ lies: ["keyboard"] }), info: INFO, modes: ["background"] });
  assert.equal(m2.classes["pointer-click"].background.status, "untested");
});

test("探针自测：后台条件不成立（被测实例已是前台）⇒ untested，不拿前台读数冒充后台", async () => {
  const env = mockEnv();
  env.enter = async () => {
    env.state.front = APP;
  };
  env.reset = async () => true; // reset 不改前台
  const m = await runProbe({ env, info: INFO, modes: ["background"] });
  assert.equal(m.classes.press.background.status, "untested");
  assert.match(m.classes.press.background.evidence, /后台条件不成立/);
});

test("judgeCell：前台条件下界面变了即可用；读不到前台的后台读数不算可用", () => {
  assert.equal(judgeCell({ mode: "foreground", changed: true, detail: "d", frontBefore: APP, frontAfter: APP, appPid: APP }).status, "available");
  assert.equal(judgeCell({ mode: "background", changed: true, detail: "d", frontBefore: OTHER, frontAfter: null, appPid: APP }).status, "unavailable");
  assert.equal(judgeCell({ mode: "background", changed: true, detail: "d", frontBefore: OTHER, frontAfter: OTHER, appPid: APP }).status, "available");
});

test("驱动没报的能力类记不可用：有原因用驱动的原因，没原因用通用文案；surfaces 没上报则拒跑", async () => {
  const info = { ...INFO, surfaces: ["press"], noSurfaceReasons: { keyboard: "驱动说：没有键盘" } };
  const m = await runProbe({ env: mockEnv(), info, modes: ["background"] });
  assert.equal(m.classes.keyboard.background.evidence, "驱动说：没有键盘");
  assert.equal(m.classes.scroll.background.status, "unavailable");
  assert.equal(m.classes.scroll.background.evidence, GENERIC_NO_SURFACE);
  assert.equal(m.classes.press.background.status, "available");
  await assert.rejects(runProbe({ env: mockEnv(), info: { driver: "d", toolVersion: "1" }, modes: ["background"] }), /没有上报 surfaces/);
});

test("驱动上报有投递面但探针没有对应实验 ⇒ untested（不冒充可用）", async () => {
  const info = { ...INFO, surfaces: [...INFO.surfaces, "ime"] };
  const m = await runProbe({ env: mockEnv(), info, modes: ["background"] });
  assert.equal(m.classes.ime.background.status, "untested");
});

test("主干探针文件里没有任何 harness 专有名词（驱动事实由驱动自己上报）", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./capability-probe.mjs", import.meta.url), "utf8");
  assert.ok(!/dsh|kimi|deepseek/i.test(src));
});

test("探针自测：建立不了编辑器焦点 ⇒ 键盘与指针实验都是 untested，不记成不可用", async () => {
  const m = await runProbe({ env: mockEnv({ noFocus: true }), info: INFO, modes: ["background"] });
  assert.equal(m.classes.keyboard.background.status, "untested");
  assert.equal(m.classes["pointer-click"].background.status, "untested");
  assert.equal(m.classes.press.background.status, "available");
});
