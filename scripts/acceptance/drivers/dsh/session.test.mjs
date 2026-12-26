import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sessionScenario } from "../../session.mjs";
import { runScenario } from "../../lib/execute.mjs";
import { Evidence } from "../../lib/evidence.mjs";
import { sessionDriver } from "./session.mjs";
import { InfraError, repoRoot } from "../../lib/util.mjs";

const fixture = { appPath: "/mock/Example.app", bundleId: "com.test.example", vault: "/mock/Vault", verify: async () => {} };
const scenario = { marker: "测试正文", open: "plain.md", steps: [{ do: "type", text: "SAMPLE" }] };
const caps = { platform: "macos", sessionLocked: false, appLevelAccessibility: true, keyboard: ["app"],
  permissions: { accessibility: true, screenRecording: true },
  methods: ["listApps", "getApp", "listWindows", "getState", "invoke", "screenshot", "pressKey", "typeText"] };
function harness() {
  const state = { active: false, focused: false, dirty: false, pid: 83, vault: "Vault", text: "测试正文",
    locked: false, moved: false, replaced: false, focusWorks: true, calls: [] };
  const reply = () => ({ dispatched: true, foregroundChanged: state.moved });
  const win = { windowId: "main",
    getScreenshot: async () => ({ path: state.shot, width: 300, height: 200 }),
    async getAccessibilityTree() {
    const toast = await state.observe?.();
    return [
      `- [0] AXWindow subrole=AXStandardWindow "Lumir" bounds=[0,0,300,200]`,
      `- [6] AXScrollArea bounds=[0,0,300,200]`,
      toast ? `- [7] AXStaticText = "${toast}"` : "",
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
      { title: "Window", windowId: "sharing", isOnScreen: Boolean(state.sharing),
        bounds: { x: state.shifted ? 7 : 6, y: 6, width: 66, height: 20 } },
    ],
    getWindow: async id => { assert.equal(id, "main"); return win; },
    async typeText(text) { state.calls.push(text); state.text += text; return reply(); },
    async pressKey(key, mods) { state.calls.push([...mods, key]); return reply(); },
    getAccessibilityTree: async () => await win.getAccessibilityTree() +
      (state.dialog ? "\n- [9] AXDialog" : "") +
      (state.secondRoot ? '\n- [10] AXWindow subrole=AXStandardWindow "Other"' : "") +
      `\n- [5] AXMenuItem "Quit Lumir" actions=["AXPress"]`,
    async invoke(id) { assert.equal(id, "5"); state.active = false; state.calls.push("quit"); return reply(); },
  };
  const cua = {
    getCapabilities: async () => ({ ...caps, sessionLocked: state.locked }),
    listApps: async () => [
      ...(state.active ? [{ identity: fixture.appPath, id: fixture.bundleId, pid: state.pid }] : []),
      ...(state.foreign ? [state.foreign] : []),
    ],
    getApp: async (p) => {
      assert.equal(p, fixture.appPath);
      if (state.denied) { state.calls.push("access"); throw Error("APP_ACCESS_TIMED_OUT: PRIVATE_SAMPLE"); }
      state.active = true; return app;
    },
  };
  const host = sessionDriver({ cua, toolVersion: "1" });
  return { state, cua, start: (s = scenario) => host.connect(fixture, s, () => {}) };
}

test("授权超时后不重复申请，另一场重建适配器也不能绕过", async () => {
  const { start, state, cua } = harness();
  state.denied = true;
  await assert.rejects(start(), e => /APP_ACCESS_TIMED_OUT/.test(e.message) && !e.message.includes("PRIVATE_SAMPLE"));
  await assert.rejects(start(), /明确许可/);
  const other = sessionDriver({ cua, toolVersion: "1" });
  await assert.rejects(other.connect(fixture, scenario, () => {}), /明确许可/);
  assert.deepEqual(state.calls, ["access"]);
});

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

test("安装版或其他 Lumir 在场，开始前即拒绝，不读它的窗口、不启动副本", async () => {
  for (const app of [
    { id: "com.lumir.app", displayName: "Lumir", identity: "/mock/Lumir.app" },
    { id: "org.other.debug", displayName: "lumir", identity: "/mock/target/debug/lumir" },
    { id: "com.lumir.app.acceptance.session-abcdef", displayName: "Test" },
  ]) {
    const { state, start } = harness();
    state.foreign = app;
    await assert.rejects(start, /其他 Lumir/);
    assert.equal(state.active, false);
    assert.deepEqual(state.calls, []);
  }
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

test("截图后出现系统共享小窗仍锁定主窗；同尺寸异位或带对话框的仿冒不放行", async () => {
  for (const patch of [{}, { shifted: true }, { dialog: true }, { secondRoot: true }]) {
    const { state, start } = harness();
    const cu = await start();
    Object.assign(state, { sharing: true }, patch);
    if (patch.shifted || patch.dialog || patch.secondRoot) {
      await assert.rejects(cu.focusEditor(83), InfraError);
      assert.deepEqual(state.calls, []);
    } else {
      await cu.focusEditor(83);
      assert.deepEqual(state.calls, ["3"]);
    }
  }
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

// 用本地替身检查真实场景 → 会话适配器 → 原断言。无原生权限，不生成正式运行记录。
test("两项原场景经会话驱动运行：丢失保存反馈时相同派发回执也不能通过", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "session-predicate-"));
  const saved = { vault: process.env.LUMIR_ACCEPTANCE_VAULT, results: process.env.LUMIR_ACCEPTANCE_RESULTS };
  t.after(async () => {
    for (const [key, value] of Object.entries(saved)) {
      const name = `LUMIR_ACCEPTANCE_${key.toUpperCase()}`;
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    await rm(root, { recursive: true, force: true });
  });
  const vault = path.join(root, "Vault");
  process.env.LUMIR_ACCEPTANCE_VAULT = vault;
  process.env.LUMIR_ACCEPTANCE_RESULTS = path.join(root, "results");
  await mkdir(vault);
  await mkdir(path.join(root, "env/lumir"), { recursive: true });
  await writeFile(path.join(root, "env/lumir/config.json"), "{}");
  const image = path.join(root, "sample.webp");
  await writeFile(image, "RIFF0000WEBP-test-double");
  for (const [id, noToast] of [["09b-keys-config", false], ["07c-external-reload", false], ["09b-keys-config", true]]) {
    const { scenario: real, plan } = await sessionScenario(id);
    const { state, start } = harness();
    state.shot = image;
    state.text = "纯文本基线 第三行内容。";
    state.observe = async () => {
      if (plan.focusOnly) return !noToast && state.calls.some((c) => c[0] === "control") ? "已保存" : "";
      const text = await readFile(path.join(vault, real.open), "utf8");
      state.text = text.trim().replaceAll("\n", " ");
      return text.includes("只存在于磁盘") ? "自动重载" : "";
    };
    await writeFile(path.join(vault, real.open), state.text);
    const cu = await start(real);
    const evidence = new Evidence(path.join(root, "results"));
    const result = await runScenario({ cu, pid: state.pid, evidence, repoRoot: repoRoot(), sessionInput: plan,
      verifySession: async () => assert.equal(process.env.LUMIR_ACCEPTANCE_VAULT, vault) }, real);
    await cu.close();
    assert.equal(result.status, noToast ? "FAIL" : "PASS", JSON.stringify(result.records));
    assert.equal(result.records.filter(r => r.kind === "assert").length, 6);
    if (noToast) assert.match(evidence.failures[0].label, /重绑后/);
    assert.deepEqual(state.calls, plan.focusOnly ? ["2", "3", "KEYSCFG", ["command", "s"], ["control", "s"], "quit"] : ["2", "quit"]);
  }
});
