import test from "node:test";
import assert from "node:assert/strict";
import { sessionDriver } from "./session.mjs";
import { InfraError } from "../../lib/util.mjs";

const fixture = { appPath: "/mock/Example.app", bundleId: "com.test.example", vault: "/mock/Vault", verify: async () => {} };
const scenario = { marker: "测试正文", open: "plain.md", steps: [{ do: "type", text: "SAMPLE" }] };
const caps = { platform: "macos", sessionLocked: false, appLevelAccessibility: true, keyboard: ["app"],
  permissions: { accessibility: true, screenRecording: true },
  methods: ["listApps", "getApp", "listWindows", "getState", "invoke", "screenshot", "pressKey", "typeText"] };
function harness() {
  const state = { active: false, focused: false, dirty: false, pid: 83, vault: "Vault", text: "测试正文",
    locked: false, moved: false, replaced: false, focusWorks: true, calls: [] };
  const reply = () => ({ dispatched: true, foregroundChanged: state.moved });
  const win = { windowId: "main", async getAccessibilityTree() {
    return [
      `- [1] AXPopUpButton "vault：${state.vault}（点击查看全部 vault）" actions=["AXPress"]`,
      `- [2] AXButton "plain.md" actions=["AXPress"]`,
      `- [3] AXTextArea ${state.focused ? "focused " : ""}= "${state.text}" actions=["AXPress"]`,
      state.dirty ? `- [4] AXStaticText = "plain.md（未保存）"` : "",
    ].join("\n");
  }, async invoke(id) { state.calls.push(id); state.focused = id === "3" && state.focusWorks; return reply(); } };
  const app = {
    getWindows: async () => [
      { title: "Lumir", windowId: state.replaced ? "new" : "main", isOnScreen: true, bounds: { x: 0, y: 0, width: 300, height: 200 } },
      { title: "other", windowId: "second", isOnScreen: Boolean(state.extraWindow) },
    ],
    getWindow: async () => win,
    async typeText(text) { state.calls.push(text); state.text += text; return reply(); },
    async pressKey(key, mods) { state.calls.push([...mods, key]); return reply(); },
    getAccessibilityTree: async () => await win.getAccessibilityTree() + `\n- [5] AXMenuItem "Quit Lumir" actions=["AXPress"]`,
    async invoke(id) { assert.equal(id, "5"); state.active = false; state.calls.push("quit"); return reply(); },
  };
  const cua = {
    getCapabilities: async () => ({ ...caps, sessionLocked: state.locked }),
    listApps: async () => state.active ? [{ identity: fixture.appPath, id: fixture.bundleId, pid: state.pid }] : [],
    getApp: async (p) => { assert.equal(p, fixture.appPath); state.active = true; return app; },
  };
  const host = sessionDriver({ cua, toolVersion: "1" });
  return { state, start: () => host.connect(fixture, scenario, () => {}) };
}

test("会话：只用目标元素、定向按键、干净退出，不需要系统输入", async () => {
  const { state, start } = harness();
  const cu = await start();
  await cu.click(83, { index: 2 });
  await cu.focusEditor(83);
  await cu.typeText(83, "SAMPLE", { index: 3 });
  await cu.pressKey(83, "cmd+s");
  await cu.pressKey(83, "ctrl+s");
  await cu.close();
  assert.deepEqual(state.calls, ["2", "3", "SAMPLE", ["command", "s"], ["control", "s"], "quit"]);
});

test("会话：已有实例或锁屏时不启动", async () => {
  for (const flag of ["active", "locked"]) {
    const { state, start } = harness();
    state[flag] = true;
    await assert.rejects(start, InfraError);
    assert.deepEqual(state.calls, []);
  }
});

test("会话：拒绝旧进程、换窗、跨库、锁屏和错误目标，拒绝后不再发操作", async () => {
  for (const patch of [{ pid: 84 }, { replaced: true }, { extraWindow: true }, { vault: "Other" }, { locked: true }]) {
    const { state, start } = harness();
    const cu = await start();
    Object.assign(state, patch);
    await assert.rejects(cu.focusEditor(83), InfraError);
    await assert.rejects(cu.close(), patch.locked ? /锁定/ : InfraError);
    assert.deepEqual(state.calls, []);
  }
  const { state, start } = harness();
  const cu = await start();
  await assert.rejects(cu.click(83, { index: 3 }), /文件入口|文档/);
  assert.deepEqual(state.calls, []);
});

test("会话：已派发但焦点没变、或意外抢前台，不能继续输入", async () => {
  for (const patch of [{ focusWorks: false }, { moved: true }]) {
    const { start, state } = harness();
    const cu = await start();
    Object.assign(state, patch);
    await assert.rejects(cu.focusEditor(83), InfraError);
    await assert.rejects(cu.typeText(83, "SAMPLE", { index: 3 }), InfraError);
    assert.deepEqual(state.calls, ["3"]);
  }
});

test("会话：输入没有落地时不发送后续保存按键", async () => {
  const { start, state } = harness();
  const cu = await start();
  await cu.focusEditor(83);
  await assert.rejects(cu.pressKey(83, "ctrl+s"), /输入未按预期/);
  assert.deepEqual(state.calls, ["3"]);
});

test("会话：脏文档不自动退出，更不能点放弃", async () => {
  const { start, state } = harness();
  const cu = await start();
  state.dirty = true;
  await assert.rejects(cu.close(), /未保存/);
  assert.deepEqual(state.calls, []);
});
