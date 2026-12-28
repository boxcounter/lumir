import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sessionScenario } from "../../session.mjs";
import { expectedAssertionCount, runScenario } from "../../lib/execute.mjs";
import { Evidence } from "../../lib/evidence.mjs";
import { sessionDriver } from "./session.mjs";
import { InfraError, repoRoot } from "../../lib/util.mjs";

const fixture = { appPath: "/mock/Example.app", bundleId: "com.lumir.app.acceptance.session-abc12345", vault: "/mock/Vault", verify: async () => {} };
const scenario = { id: "09b-keys-config", marker: "测试正文", open: "plain.md", steps: [{ do: "type", text: "SAMPLE" }] };
// 真实场景供 activityHarness 默认使用；面板策略从已审原始场景推导，不复用占位对象。
const activityScenario = (await sessionScenario("252-harness-activity-presence")).scenario;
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

// 只模拟本机运行时投递给程序的异常类，不调用真实工具。
class HostFailure extends Error {
  constructor(message, toolName = "cua") {
    super(message);
    Object.defineProperties(this, { name: { value: "ToolCallError" }, toolName: { value: toolName } });
  }
}
const expired = "APP_ACCESS_TIMED_OUT: Approval request for \"Lumir\" timed out without a user response, so access was not granted. Do not retry Computer Use for this application on your own; use an alternative non-Computer-Use approach if appropriate, or inform the user and wait before trying again.";
const testApp = { ...fixture, appPath: "/mock/Lumir.app" };
const target = { appPath: testApp.appPath, bundleId: testApp.bundleId, id: scenario.id };
function approvalSample() {
  const { cua, state } = harness();
  const events = [];
  const original = cua.getApp;
  const list = cua.listApps;
  cua.listApps = async () => (await list()).map(a => a.identity === fixture.appPath ? { ...a, identity: testApp.appPath } : a);
  let lookups = 0;
  cua.getApp = async name => {
    lookups++;
    assert.equal(name, target.appPath);
    if (state.issue) throw state.issue;
    return original(fixture.appPath);
  };
  const options = { cua, toolVersion: "0.4.0-rc.1", ToolCallError: HostFailure };
  const driver = sessionDriver(options);
  const run = (d = driver) => d.connect(testApp, scenario, e => events.push({ ...e }));
  return { state, options, driver, events, run, count: () => lookups };
}

test("访问超时：原入口不自动重试，只有原驱动收到原回执才可走一次新申请", async () => {
  const { driver, run, events, state, count, options } = approvalSample();
  state.issue = new HostFailure(expired);
  await assert.rejects(run(), /APP_ACCESS_TIMED_OUT/);
  const ticket = events[0].unanswered;
  assert.ok(ticket);
  await assert.rejects(run(), /明确许可/);
  await assert.rejects(run(sessionDriver(options)), /明确许可/);
  assert.equal(count(), 1);
  assert.equal(state.active, false);
  delete state.issue;
  assert.equal(typeof driver.afterUserRequest, "function");
  await assert.rejects(driver.afterUserRequest({ ...ticket }, target, run), /未回应/);
  await assert.rejects(sessionDriver(options).afterUserRequest(ticket, target, run), /未回应/);
  assert.equal(count(), 1);
  const cu = await driver.afterUserRequest(ticket, target, () => run());
  assert.equal(count(), 2);
  assert.equal(events.filter(e => e.operation === "app-access-retry").length, 1);
  assert.equal(state.calls.length, 0);
  await cu.close();
  await assert.rejects(driver.afterUserRequest(ticket, target, () => run()), /未回应/);
  assert.equal(count(), 2);
  const subsequent = await run();
  await subsequent.close();
  assert.equal(count(), 3);
});

test("访问超时：没有可信来源、拒绝、撤销或混合信息一律不能取得重申入口", async () => {
  for (const issue of [
    Error(expired), Object.assign(Error(expired), { name: "ToolCallError", toolName: "cua" }),
    new HostFailure(expired, "other"), new HostFailure(expired.replace("Lumir", "Other")),
    new HostFailure("APP_ACCESS_DENIED: denied"), new HostFailure("APP_ACCESS_REVOKED: revoked"),
    new HostFailure("APP_ACCESS_TIMED_OUT: first; APP_ACCESS_DENIED: additional"),
    new HostFailure(`Earlier: ${expired}`), new HostFailure(`${expired} APP_ACCESS_REVOKED`),
    Object.assign(new HostFailure(expired), { code: "APP_ACCESS_DENIED" }),
    Object.assign(new HostFailure(expired), { cause: new Error("conflicting") }),
    new HostFailure("execution timed out"), new HostFailure("APP_APPROVAL_UNAVAILABLE"),
  ]) {
    const { driver, run, state, count, events } = approvalSample();
    state.issue = issue;
    await assert.rejects(run(), /未获应用访问许可/);
    assert.equal(events[0].unanswered, undefined);
    await assert.rejects(driver.afterUserRequest(undefined, target, run), /未回应/);
    await assert.rejects(run(), /明确许可/);
    assert.equal(count(), 1);
  }
});

test("访问超时：宿主版本、异常类型或专用包不匹配时，不接受诊断代替回执", async () => {
  for (const change of [{ toolVersion: "other" }, { ToolCallError: undefined },
    { appPath: "/mock/Example.app" }, { bundleId: "com.lumir.app" }]) {
    const { options, state, count, events } = approvalSample();
    const { appPath, bundleId, ...host } = change;
    const actual = { ...testApp, appPath: appPath ?? target.appPath, bundleId: bundleId ?? target.bundleId };
    state.issue = new HostFailure(expired);
    let selected = 0;
    options.cua.getApp = async () => { selected++; throw state.issue; };
    const d = sessionDriver({ ...options, ...host });
    await assert.rejects(d.connect(actual, scenario, e => events.push(e)), /未获应用访问许可/);
    assert.equal(events[0].unanswered, undefined);
    await assert.rejects(d.afterUserRequest({}, target, assert.fail), /未回应/);
    assert.equal(selected, 1);
    assert.equal(count(), 0);
  }
});

test("访问超时：原回执不接受副本、场景、适配器、普通入口或序列化重放", async () => {
  const { driver, run, events, count, state } = approvalSample();
  state.issue = new HostFailure(expired);
  await assert.rejects(run(), /TIMED_OUT/);
  const { unanswered } = events[0];
  const other = approvalSample();
  await assert.rejects(other.driver.afterUserRequest(unanswered, target, assert.fail), /未回应/);
  for (const override of [{ id: "07c-external-reload" }, { appPath: "/another/Lumir.app" }, { bundleId: "com.lumir.app" }]) {
    await assert.rejects(driver.afterUserRequest(unanswered, { ...target, ...override }, assert.fail), /未回应/);
  }
  await assert.rejects(driver.afterUserRequest(JSON.parse(JSON.stringify(unanswered)), target, assert.fail), /未回应/);
  await assert.rejects(driver.afterUserRequest(unanswered, target, () =>
    driver.connect({ ...testApp, appPath: "/another/Lumir.app" }, scenario, assert.fail)), /原目标/);
  await assert.rejects(run(), /明确许可/);
  assert.equal(count(), 1);
});

test("访问超时：新一次申请前重新核验环境，不复用旧窗口和动作", async () => {
  for (const kind of ["locked", "occupied", "isolation"]) {
    const { driver, run, events, count, state } = approvalSample();
    state.issue = new HostFailure(expired);
    await assert.rejects(run(), /TIMED_OUT/);
    if (kind === "locked") state.locked = true;
    if (kind === "occupied") state.foreign = { id: "com.lumir.app" };
    const verify = async () => { if (kind === "isolation") throw new Error("隔离中断"); };
    await assert.rejects(driver.afterUserRequest(events[0].unanswered, target, () =>
      driver.connect({ ...testApp, verify }, scenario, assert.fail)), /锁定|其他 Lumir|隔离中断/);
    await assert.rejects(run(), /明确许可/);
    assert.equal(count(), 1);
    assert.deepEqual(state.calls, []);
  }
});

test("访问超时：再次超时必须停在新事件，明确拒绝和撤销没有再次机会", async () => {
  for (const status of ["APP_ACCESS_TIMED_OUT", "APP_ACCESS_DENIED", "APP_ACCESS_REVOKED", "AMBIGUOUS"]) {
    const { driver, run, events, count, state } = approvalSample();
    state.issue = new HostFailure(expired);
    await assert.rejects(run(), /TIMED_OUT/);
    const original = events[0].unanswered;
    if (status !== "APP_ACCESS_TIMED_OUT") state.issue = new HostFailure(status + ": test");
    await assert.rejects(driver.afterUserRequest(original, target, () => run()), /未获应用访问许可/);
    await assert.rejects(driver.afterUserRequest(original, target, assert.fail), /未回应/);
    await assert.rejects(run(), /明确许可/);
    assert.equal(Boolean(events.at(-1).unanswered), status === "APP_ACCESS_TIMED_OUT");
    assert.notEqual(events.at(-1).unanswered, original);
    assert.equal(count(), 2);
    assert.deepEqual(state.calls, []);
  }
});

test("访问超时：并发和延后回调均不能重复请求或消耗别的调用的机会", async () => {
  const { driver, run, events, count, state } = approvalSample();
  state.issue = new HostFailure(expired);
  await assert.rejects(run(), /TIMED_OUT/);
  const ticket = events[0].unanswered;
  const begin = Promise.withResolvers();
  const finish = Promise.withResolvers();
  let deferred;
  const waiting = driver.afterUserRequest(ticket, target, async () => {
    begin.resolve();
    await finish.promise;
    await assert.rejects(driver.afterUserRequest(ticket, target, assert.fail), /未回应/);
    deferred = new Promise(resolve => setImmediate(() => resolve(run().catch(e => e))));
  });
  await begin.promise;
  await assert.rejects(run(), /明确许可/);
  await assert.rejects(driver.afterUserRequest(ticket, target, assert.fail), /未回应/);
  finish.resolve(); await waiting;
  assert.ok(await deferred instanceof InfraError);
  assert.equal(count(), 1);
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

test("重复收尾：面板和普通文档都不能并行退出两次", async () => {
  for (const setup of [harness, activityHarness]) {
    const { state, start } = setup();
    const cu = await start();
    const outcomes = await Promise.allSettled([cu.close(), cu.close()]);
    assert.ok(state.calls.filter(x => x === "quit").length <= 1, JSON.stringify(state.calls));
    assert.ok(outcomes.some(r => r.status === "rejected" && r.reason instanceof InfraError));
    await assert.rejects(cu.close(), InfraError);
  }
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
test("两项原场景经会话驱动运行：丢失保存或重载反馈时相同派发回执也不能通过", async (t) => {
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
  for (const [id, noToast] of ["09b-keys-config", "07c-external-reload"].flatMap(k => [[k, false], [k, true]])) {
    const { scenario: real, plan } = await sessionScenario(id);
    const { state, start } = harness();
    state.shot = image;
    state.text = "纯文本基线 第三行内容。";
    state.observe = async () => {
      if (plan.focusOnly) return !noToast && state.calls.some((c) => c[0] === "control") ? "已保存" : "";
      const text = await readFile(path.join(vault, real.open), "utf8");
      state.text = text.trim().replaceAll("\n", " ");
      return !noToast && text.includes("只存在于磁盘") ? "自动重载" : "";
    };
    await writeFile(path.join(vault, real.open), state.text);
    const cu = await start(real);
    const evidence = new Evidence(path.join(root, "results"));
    const result = await runScenario({ cu, pid: state.pid, evidence, repoRoot: repoRoot(), sessionInput: plan,
      verifySession: async () => assert.equal(process.env.LUMIR_ACCEPTANCE_VAULT, vault) }, real);
    await cu.close();
    assert.equal(result.status, noToast ? "FAIL" : "PASS", JSON.stringify(result.records));
    assert.equal(result.records.filter(r => r.kind === "assert").length, 6);
    if (noToast) assert.match(evidence.failures[0].label, plan.focusOnly ? /重绑后/ : /自动重载反馈/);
    assert.deepEqual(state.calls, plan.focusOnly ? ["2", "3", "KEYSCFG", ["command", "s"], ["control", "s"], "quit"] : ["2", "quit"]);
  }
});

// 以原检测入口覆盖空态与异常收尾，不驱动真实桌面。
// 受审的两条中文活动场景：名称始终在，独立占位只在无正文且无卡片时出现。
const hint = "问点什么…（Enter 发送，⇧Enter 换行）";
function composerTree(state) {
  if (!state.panelOpen) return "";
  const value = state.composer || state.emptyValue || "";
  const raw = state.composerReadable ? `= ${JSON.stringify(value)}` : "value=unavailable";
  const placeholder = `  - [18] AXStaticText = "${hint}"`;
  return [
    `- [17] AXGroup "${hint}"`,
    ...(!state.composer && !state.noHint ? [placeholder] : []),
    "  - [26] AXGroup",
    "  - [23] AXGroup",
    `    - [7] AXTextArea ${state.composerFocused ? "focused " : ""}expanded=false selected=false valueWritable=true selectionWritable=true "${hint}" ${raw} selection=[0,0] actions=["AXPress","AXShowMenu","AXScrollToVisible","AXShowWritingTools"]`,
    "      - [24] AXGroup",
    ...(state.card ? ['        - [25] AXButton "移除摘录" actions=["AXPress"]'] : []),
  ].join("\n");
}

// 252-harness-activity-presence：面板展开时树里同时有编辑器与 composer 两个 AXTextArea。
// 下面的替身用 state 控制 composer 的在场 / 聚焦 / 值 / 可读性与停止钮个数，只驱动会话适配器的
// 定向动作，不起真实 app、不碰真实 CUA。
function activityHarness() {
  const state = {
    active: false, pid: 83, vault: "Vault", locked: false, moved: false, reads: 0,
    replaced: false, focusWorks: true, calls: [], foreign: null, denied: false,
    editor: "HNL-ALPHA 正文。",   // 编辑器内容始终含 marker
    composer: "",                 // composer 当前值
    composerFocused: true,        // composer 是否聚焦
    editorFocused: false,         // 编辑器是否聚焦（负例：焦点错位 / 不唯一）
    composerReadable: true,       // false → composer 值不可读（value="unavailable"）
    panelOpen: true,              // harness pane 展开（composer 在场）
    running: false,               // 停止钮在场（在途）
    stopCount: 1,                 // 停止钮个数（负例：>1）
  };
  const reply = () => ({ dispatched: true, foregroundChanged: state.moved });
  const win = {
    windowId: "main",
    getScreenshot: async () => {
      const shot = { path: state.shot, width: 300, height: 200 };
      state.afterShot?.();
      return shot;
    },
    async getAccessibilityTree() {
      state.reads++;
      state.frame?.();
      const composerLine = composerTree(state);
      const stops = state.running
        ? Array.from({ length: state.stopCount }, (_, i) => `- [${8 + i}] AXButton "停止" actions=["AXPress"]`).join("\n")
        : "";
      return [
        `- [0] AXWindow subrole=AXStandardWindow "Lumir" bounds=[0,0,300,200]`,
        `- [6] AXScrollArea bounds=[0,0,300,200]`,
        `- [1] AXPopUpButton "vault：${state.vault}（点击查看全部 vault）" actions=["AXPress"]`,
        `- [2] AXButton "${state.file ?? "harness-note.md"}" actions=["AXPress"]`,
        '- [30] AXGroup subrole=AXSectionFooter',
        `  - [31] AXStaticText = "${state.file ?? "harness-note.md"}"`,
        `  - [32] AXStaticText = "${state.lineCount ?? 1} 行"`,
        state.footer ?? "",
        state.noEditor ? "" : `- [3] AXTextArea ${state.editorFocused ? "focused " : ""}= ${JSON.stringify(state.editor)} actions=["AXPress"]`,
        state.transform ? state.transform(composerLine) : composerLine,
        state.dialog ? "- [27] AXDialog" : "",
        state.extra ?? "",
        state.dirty ? '- [29] AXStaticText = "（未保存）"' : "",
        state.otherComposer ? '- [13] AXTextArea "问点什么…" = "" actions=["AXPress"]' : "",
        stops,
        state.panelOpen ? '- [14] AXSplitter "分隔条"' : `- [14] AXCheckBox "Harness 面板" help="${state.badge ?? ""}"`,
        state.panelOpen ? '- [15] AXButton "发送" actions=["AXPress"]' : "",
        ...(state.rows?.() ?? []),
        state.panelOpen && state.message ? `- [16] AXStaticText = "${state.message}"` : "",
        state.panelOpen && state.duplicateMessage ? `- [17] AXStaticText = "${state.message}"` : "",
      ].filter((line) => line !== "").join("\n");
    },
    async invoke(id) {
      state.calls.push(id);
      if (id === "7") state.composerFocused = state.focusWorks;
      if (id === "8") await state.onStop?.();
      state.onSelect?.(id);
      return reply();
    },
  };
  const app = {
    getWindows: async () => [
      { title: "Lumir", windowId: state.replaced ? "new" : "main", isOnScreen: true, bounds: { x: 0, y: 0, width: 300, height: 200 } },
      ...(state.sharing ? [{ title: "Window", windowId: "aux", isOnScreen: true,
        bounds: { x: 6, y: 6, width: 66, height: 20 } }] : []),
    ],
    getWindow: async (id) => { assert.equal(id, "main"); return win; },
    async typeText(text) { state.calls.push(text); state.composer += text; return reply(); },
    async pressKey(key, mods) {
      state.calls.push([...(mods ?? []), key]);
      if (key === "a") state.onToggle?.();
      if (key === "g") state.onDismiss?.();
      if (key === "v") state.onPage?.();
      if (key === "w") state.onClose?.();
      if (key === "o") state.onOpenList?.();
      if (key === "enter") { await state.onSend?.(state.composer); state.composer = ""; }
      return reply();
    },
    getAccessibilityTree: async () => {
      const body = await win.getAccessibilityTree();
      await state.onMenuRead?.();
      return body + '\n- [5] AXMenuItem "Quit Lumir" actions=["AXPress"]';
    },
    async invoke(id) {
      assert.equal(id, "5"); state.active = false; state.calls.push("quit");
      await state.afterQuit?.();
      return reply();
    },
  };
  const cua = {
    getCapabilities: async () => ({ ...caps, sessionLocked: state.locked,
      permissions: { ...caps.permissions, accessibility: !state.revoked } }),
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
  state.events = [];
  return { state, start: (s = activityScenario, f = fixture) => host.connect({ ...f,
    verifyUnchangedNote: f.verifyUnchangedNote ?? (async editor => {
      (state.checkpoints ??= []).push(state.calls.at(-1));
      if (state.modified || editor !== "HNL-ALPHA 正文。") throw new InfraError("合成笔记已变");
    }),
  }, s, event => state.events.push(event)) };
}

test("活动空态：两库均要求同组的独立占位和可读值，单个原生换行可用，发前仍逐字验证", async () => {
  for (const pair of [false, true]) {
    const scenario = pair ? (await sessionScenario("253-harness-vault-activity")).scenario : activityScenario;
    const text = pair ? "vlt" : "act";
    const make = async () => {
      const h = pair ? pairHarness() : activityHarness();
      Object.assign(h.state, { panelOpen: true, emptyValue: "\n" });
      return { state: h.state, cu: await h.start(scenario) };
    };
    const good = await make();
    await good.cu.click(83, { index: 7 });
    await good.cu.typeText(83, text);
    await good.cu.pressKey(83, "enter");
    assert.deepEqual(good.state.calls, ["7", text, ["enter"]]);
    assert.deepEqual(good.state.events.find(e => e.operation === "composer-check"),
      { operation: "composer-check", pid: 83, raw: "lf", placeholder: true });
    for (const bad of [
      { noHint: true }, { noHint: true, emptyValue: "" }, { composer: "\n" },
      { composer: " " }, { composer: "\n\n" }, { composerReadable: false },
      { card: true, noHint: true, emptyValue: "" }, { card: true },
      { dirty: true }, { extra: "[Child list incomplete.]" }, { extra: "[One child could not be read.]" },
      { extra: "Window discovery incomplete. Some children could not be read." },
      { transform: s => s.replace("[18] AXStaticText =", "[18] AXStaticText") },
      { transform: s => s.replace("[17] AXGroup", "[17] AXGroup disabled") },
      { transform: s => s.replace("[17] AXGroup", '[17] AXGroup actions=["AXPress"]') },
      { transform: s => s.replace("selection=[0,0]", "selection=[1,0]") },
      { transform: s => s.replace("valueWritable=true", "valueWritable=false") },
      { transform: s => s.replace("selectionWritable=true", "selectionWritable=unknown") },
      { transform: s => s.replace("[26] AXGroup", '[26] AXGroup "" = "draft"') },
      { transform: s => s.replace("[18] AXStaticText", '[18] AXStaticText "draft"') },
      { transform: s => s.replace("[26] AXGroup", '[26] AXGroup actions=["AXPress"]') },
      { transform: s => s.replace("[18] AXStaticText", "[7] AXStaticText") },
      { transform: s => s.replace("[18] AXStaticText", "[18] AXButton") },
      { transform: s => s.replace("  - [18]", "- [18]") },
      { transform: s => s.replace("  - [18]", "    - [18]") },
      { transform: s => s.replace("  - [18]", `  - [28] AXStaticText = "${hint}"\n  - [18]`) },
      { transform: s => s.replace("[17] AXGroup", "[17] AXButton") },
      { transform: s => s.replace("[23] AXGroup", "[23] AXGroup disabled") },
      { transform: s => s.replace("[7] AXTextArea", "[7] AXTextArea disabled") },
    ]) {
      const { state, cu } = await make();
      Object.assign(state, bad);
      await assert.rejects(cu.typeText(83, text), InfraError, String(bad.transform ?? JSON.stringify(bad)));
      assert.deepEqual(state.calls, []);
    }
    const lost = await make();
    lost.state.noHint = true;
    await assert.rejects(lost.cu.click(83, { index: 7 }), InfraError);
    assert.deepEqual(lost.state.calls, []);
    for (const extra of [{ composer: text + "\n" }, { card: true }, { running: true }]) {
      const { state, cu } = await make();
      await cu.typeText(83, text);
      Object.assign(state, extra);
      await assert.rejects(cu.pressKey(83, "enter"), InfraError);
      assert.deepEqual(state.calls, [text]);
    }
  }
});

test("活动收尾：首次输入缺占位时不写；只在重新确认无修改后允许一次正常退出，原失败不可清除", async () => {
  for (const pair of [false, true]) {
    const h = pair ? pairHarness() : activityHarness();
    Object.assign(h.state, { panelOpen: true, emptyValue: pair ? "" : "\n" });
    if (!pair) h.state.editor += "\n"; // 原生正文比合成笔记多一个换行，状态栏仍是原行数。
    const scenario = pair ? (await sessionScenario("253-harness-vault-activity")).scenario : activityScenario;
    const cu = await h.start(scenario);
    h.state.noHint = true;
    let failure;
    await assert.rejects(cu.typeText(83, pair ? "vlt" : "act"), error => {
      failure = error; return error instanceof InfraError && /占位/.test(error.message);
    });
    assert.deepEqual(h.state.calls, []);
    h.state.noHint = false;
    await cu.close();
    assert.equal(h.state.active, false);
    assert.deepEqual(h.state.calls, ["quit"]);
    assert.deepEqual(h.state.events.slice(-5).map(e => e.operation),
      ["composer-check", "stop", "cleanup-only", "quit", "exited"]);
    await assert.rejects(cu.state(83), e => e === failure);
    await assert.rejects(cu.close());
    assert.deepEqual(h.state.calls, ["quit"]);
  }
});

test("活动收尾：中止当时已有疑点，随后消失也不能授权退出", async () => {
  for (const patch of [{ dirty: true }, { running: true }, { sharing: true },
    { composer: "\n" }, { extra: "- [28] AXProgressIndicator" },
    { extra: '- [28] AXWindow subrole=AXStandardWindow "Lumir"' },
    { extra: '- [28] AXButton "发送"' }, { extra: "[One child could not be read.]" }]) {
    const { start, state } = activityHarness();
    const cu = await start();
    Object.assign(state, patch, { noHint: true });
    await assert.rejects(cu.typeText(83, "act"), InfraError);
    const reads = state.reads;
    Object.assign(state, { dirty: false, running: false, sharing: false, noHint: false, extra: "" });
    await assert.rejects(cu.close(), InfraError, JSON.stringify(patch));
    assert.equal(state.reads, reads);
    assert.deepEqual(state.calls, []);
  }
});

test("活动收尾：异常后身份、窗口、草稿、焦点、磁盘或权限不明均保留现场，不二次尝试", async () => {
  for (const patch of [{ noHint: true }, { card: true }, { dirty: true }, { composer: "草稿" },
    { lineCount: 2 }, { emptyValue: "\n" },
    { running: true }, { composerReadable: false }, { sharing: true }, { extra: "- [5] AXGroup" },
    { extra: "[Child list incomplete.]" }, { extra: '- [28] AXWindow subrole=AXStandardWindow "Lumir"' },
    { onMenuRead: () => ({ locked: true }) }, { onMenuRead: () => ({ pid: 84 }) },
    { onMenuRead: () => ({ modified: true }) }, { onMenuRead: () => ({ sharing: true }) },
    { locked: true }, { revoked: true }, { dialog: true }, { replaced: true }, { pid: 84 },
    { composerFocused: false }, { otherComposer: true }, { editor: "外部内容" }, { vault: "其他库" },
    { editor: "HNL-ALPHA 另一份内容" }, { onMenuRead: () => ({ revoked: true }) },
    { modified: true }, { foreign: { id: "com.lumir.app" } }]) {
    const { start, state } = activityHarness();
    const cu = await start();
    state.noHint = true;
    await assert.rejects(cu.typeText(83, "act"), /占位/);
    const previous = { ...state, noHint: false };
    Object.assign(state, previous, patch);
    if (patch.onMenuRead) state.onMenuRead = () => Object.assign(state, patch.onMenuRead());
    await assert.rejects(cu.close(), InfraError);
    const reads = state.reads;
    Object.assign(state, previous, { reads, dialog: false, dirty: false, revoked: false, modified: false,
      otherComposer: false, card: false, sharing: false, extra: "", onMenuRead: undefined });
    await assert.rejects(cu.close(), InfraError);
    assert.equal(state.reads, reads);
    assert.deepEqual(state.calls, []);
  }
});

test("活动收尾：一旦输入、发现意外抢焦或焦点不明，不再为退出查询宿主", async () => {
  for (const kind of ["post", "foreground", "focus", "nonempty", "second", "permission"]) {
    const { start, state } = activityHarness();
    const cu = await start();
    if (kind === "post" || kind === "second") {
      await cu.typeText(83, "act");
      if (kind === "post") {
        state.composer = "";
        await assert.rejects(cu.pressKey(83, "enter"), InfraError);
      } else {
        await cu.pressKey(83, "enter");
        state.noHint = true;
        await assert.rejects(cu.typeText(83, "fail"), InfraError);
      }
    } else {
      if (kind === "foreground") state.moved = true;
      if (kind === "focus") state.composerFocused = false;
      if (kind === "nonempty") state.composer = "draft";
      if (kind === "permission") state.revoked = true;
      await assert.rejects(cu.typeText(83, "act"), InfraError);
    }
    const count = state.reads;
    Object.assign(state, { moved: false, composerFocused: true, composer: "", noHint: false, revoked: false });
    await assert.rejects(cu.close(), InfraError);
    assert.equal(state.reads, count);
    assert.ok(!state.calls.includes("quit"));
  }
});

test("活动收尾：从未确认过空态，或原场景结束后仍有草稿、卡片、在途状态，不退出", async () => {
  for (const patch of [{ noHint: true }, { composer: "合并回来的草稿" }, { card: true },
    { composer: "\n" }, { running: true }, { composerReadable: false }]) {
    const { start, state } = activityHarness();
    const cu = await start();
    Object.assign(state, patch);
    await assert.rejects(cu.close(), InfraError);
    const reads = state.reads;
    Object.assign(state, { noHint: false, composer: "", card: false, running: false, composerReadable: true });
    await assert.rejects(cu.close(), InfraError);
    assert.equal(state.reads, reads);
    assert.deepEqual(state.calls, []);
  }
  const { start, state } = activityHarness();
  Object.assign(state, { noHint: true, emptyValue: "\n" });
  const cu = await start();
  await assert.rejects(cu.typeText(83, "act"), InfraError);
  state.noHint = false;
  await assert.rejects(cu.close(), InfraError);
  assert.deepEqual(state.calls, []);
});

test("活动收尾：复核时撤销访问则两项原因均留存，原异常不变，同宿主不再申请", async () => {
  const { start, state } = activityHarness();
  const cu = await start();
  state.noHint = true;
  await assert.rejects(cu.typeText(83, "act"), /占位/);
  state.noHint = false;
  state.onMenuRead = () => { throw new Error("ACCESS_REVOKED"); };
  await assert.rejects(cu.close(), /占位/);
  assert.deepEqual(state.events.slice(-2).map(e => e.operation), ["stop", "cleanup-stop"]);
  assert.match(state.events.at(-1).reason, /ACCESS_REVOKED/);
  state.active = false;
  await assert.rejects(start(), /明确许可/);
  assert.deepEqual(state.calls, []);
});

test("活动收尾：原场景首次输入缺占位，退出后仍为无效，原实例不续跑", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  const dir = await mkdtemp(path.join(tmpdir(), "session-no-hint-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const image = path.join(dir, "stub.webp");
  await writeFile(image, "RIFF0000WEBP-test-double");
  const { scenario: real, plan } = await sessionScenario(activityScenario.id);
  const { start, state } = activityHarness();
  state.shot = image;
  state.panelOpen = false;
  state.onToggle = () => { state.panelOpen = true; };
  state.emptyValue = "\n";
  const cu = await start(real);
  const type = cu.typeText;
  cu.typeText = (...args) => { state.noHint = true; return type(...args); };
  const evidence = new Evidence(path.join(dir, "results"));
  await assert.rejects(runScenario({ cu, pid: state.pid, evidence, repoRoot: repoRoot(), sessionInput: plan,
    verifySession: async () => {}, readFrontmostPid() { assert.fail("不得抢占前台"); } }, real), /占位/);
  assert.equal(evidence.statusOverride, "INVALID");
  cu.typeText = type;
  state.noHint = false;
  await cu.close();
  assert.deepEqual(state.calls, ["2", ["command", "shift", "a"], "quit"]);
  assert.equal(state.active, false);
  assert.equal((await evidence.finish()).status, "INVALID");
  assert.ok(evidence.failures.some(r => r.detail.includes("占位")));
  await assert.rejects(cu.typeText(83, "act"), /占位/);
  // 同一宿主、独立的合成库与新进程；不重复使用刚才的驱动句柄或输入。
  Object.assign(state, { pid: 85, vault: "Next", calls: [], panelOpen: true });
  const next = await start(real, { ...fixture, vault: "/mock/Next" });
  await next.typeText(85, "act");
  await next.pressKey(85, "enter");
  await next.close();
  assert.deepEqual(state.calls, ["act", ["enter"], "quit"]);
  assert.equal(evidence.statusOverride, "INVALID");
});

test("活动：打开文件、toggle、composer 注入、Enter 发送与停止钮的完整定向序列", async () => {
  const { state, start } = activityHarness();
  const cu = await start();
  await cu.click(83, { index: 2 });            // 打开 harness-note.md
  await cu.pressKey(83, "cmd+shift+a");        // 打开面板
  await cu.click(83, { index: 7 });            // 焦点到 composer
  await cu.typeText(83, "act");                // 第一轮
  await cu.pressKey(83, "enter");
  await cu.pressKey(83, "cmd+shift+a");        // 收起 / 重开（第二轮）
  await cu.click(83, { index: 7 });
  await cu.typeText(83, "fail");
  await cu.pressKey(83, "enter");
  await cu.pressKey(83, "cmd+shift+a");        // 收起 / 重开（第三轮）
  await cu.click(83, { index: 7 });
  await cu.typeText(83, "stop");
  await cu.pressKey(83, "enter");
  state.running = true;                        // 在途：停止钮在场
  state.onStop = () => { state.running = false; };
  await cu.click(83, { index: 8 });            // 停止
  await cu.close();
  assert.deepEqual(state.calls, [
    "2", ["command", "shift", "a"], "7", "act", ["enter"],
    ["command", "shift", "a"], "7", "fail", ["enter"],
    ["command", "shift", "a"], "7", "stop", ["enter"], "8", "quit",
  ]);
});

test("活动：composer 焦点错位、不唯一或不可读时不注入", async () => {
  for (const patch of [
    { composerFocused: false },                       // 零聚焦
    { composerFocused: true, editorFocused: true },   // 焦点不唯一
    { composerFocused: false, editorFocused: true },  // 焦点在编辑器
    { composer: "残段" },                             // composer 非空
    { composerReadable: false },                      // composer 值不可读
  ]) {
    const { state, start } = activityHarness();
    const cu = await start();
    Object.assign(state, patch);
    await assert.rejects(cu.typeText(83, "act"), InfraError);
    assert.deepEqual(state.calls, []);
  }
});

test("活动：Enter 前 composer 实际内容与注入文本不符、或没有待发文本时不发送", async () => {
  const a = activityHarness();
  await assert.rejects((await a.start()).pressKey(83, "enter"), /没有待发送/);
  assert.deepEqual(a.state.calls, []);

  const b = activityHarness();
  const cu = await b.start();
  await cu.typeText(83, "act");
  b.state.composer = "别的";   // 注入后 composer 被外部改写
  await assert.rejects(cu.pressKey(83, "enter"), /不符/);
  assert.deepEqual(b.state.calls, ["act"]);
});

test("活动：停止钮不唯一或不属于本轮时拒绝", async () => {
  const a = activityHarness();
  const cua = await a.start();
  a.state.running = true;
  a.state.stopCount = 2;
  await assert.rejects(cua.click(83, { index: 8 }), /停止按钮/);
  assert.deepEqual(a.state.calls, []);

  const b = activityHarness();
  const cub = await b.start();
  await cub.typeText(83, "act");
  await cub.pressKey(83, "enter");   // lastSent = "act"
  b.state.running = true;
  await assert.rejects(cub.click(83, { index: 8 }), /不属于本轮/);
  assert.deepEqual(b.state.calls, ["act", ["enter"]]);
});

test("活动：编辑器通道的快捷键与未授权点击目标一律拒绝", async () => {
  for (const chord of ["cmd+s", "ctrl+s", "cmd+a"]) {
    const { state, start } = activityHarness();
    const cu = await start();
    await assert.rejects(cu.pressKey(83, chord), /不支持此快捷键/);
    assert.deepEqual(state.calls, []);
  }
  for (const index of [3, 6]) {
    const { state, start } = activityHarness();
    const cu = await start();
    await assert.rejects(cu.click(83, { index }), InfraError);
    assert.deepEqual(state.calls, []);
  }
});

test("活动：意外抢前台或派发失败时停止后续输入", async () => {
  const { state, start } = activityHarness();
  const cu = await start();
  state.moved = true;
  await assert.rejects(cu.pressKey(83, "cmd+shift+a"), InfraError);
  await assert.rejects(cu.typeText(83, "act"), InfraError);
  assert.deepEqual(state.calls, [["command", "shift", "a"]]);
});

test("活动：每次切换前复核进程和已加载正文，实例漂移不派发", async () => {
  for (const patch of [{ replaced: true }, { editor: "另一份文档" }, { foreign: { id: "com.lumir.app" } }]) {
    const { state, start } = activityHarness();
    const cu = await start();
    Object.assign(state, patch);
    await assert.rejects(cu.pressKey(83, "cmd+shift+a"), InfraError);
    assert.deepEqual(state.calls, []);
  }
});

test("活动：输入不在当轮计划、焦点漂移或识别不到文档绝不发送", async () => {
  for (const text of ["other", "fail", "stop"]) {
    const { state, start } = activityHarness();
    await assert.rejects((await start()).typeText(83, text), InfraError);
    assert.deepEqual(state.calls, []);
  }
  for (const patch of [{ composerFocused: false, editorFocused: true }, { editor: "另一份文档" },
    { editorFocused: true }, { otherComposer: true }]) {
    const { state, start } = activityHarness();
    const cu = await start();
    await cu.typeText(83, "act");
    Object.assign(state, patch);
    await assert.rejects(cu.pressKey(83, "enter"), InfraError);
    assert.deepEqual(state.calls, ["act"]);
  }
});

test("活动：原 22 步走会话适配器，遗漏末片不能被相同的派发结果掩盖", async (t) => {
  // 本替身的所有界面变化由动作和截图事件同步推进。只加速本用例，不改真机的任何超时。
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  const dir = await mkdtemp(path.join(tmpdir(), "session-activity-stub-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const image = path.join(dir, "stub.webp");
  await writeFile(image, "RIFF0000WEBP-test-double");
  const { scenario: real, plan } = await sessionScenario(activityScenario.id);
  for (const missingTail of [false, true]) {
    const { state, start } = activityHarness();
    Object.assign(state, { shot: image, panelOpen: false, message: "", badge: "", emptyValue: "\n" });
    state.onToggle = () => {
      state.panelOpen = !state.panelOpen;
      if (state.panelOpen) state.badge = "";
    };
    state.onSend = text => {
      state.running = text !== "fail";
      state.badge = text === "fail" ? "有失败结果" : "处理中";
      state.message = { act: "ACT-A 第一片。", fail: "ACT-FAIL", stop: "ACT-STOP-A 第一片。" }[text];
    };
    // 场景在收起态的处理中截图之后才收到末片。不靠延时模拟活跃流。
    state.afterShot = () => {
      if (!state.panelOpen && state.running && state.message.startsWith("ACT-A")) {
        state.running = false;
        state.badge = "有新的回复";
        if (!missingTail) state.message += "ACT-C 第三片。";
      }
    };
    state.onStop = () => { state.running = false; state.badge = ""; state.message += " 已停止"; };
    const cu = await start(real);
    const evidence = new Evidence(path.join(dir, missingTail ? "negative" : "positive"));
    const seen = await runScenario({ cu, pid: state.pid, evidence, repoRoot: repoRoot(), sessionInput: plan,
      verifySession: async () => {}, readFrontmostPid() { assert.fail("不得读取或抢占前台"); } }, real);
    await cu.close();
    assert.equal(seen.status, missingTail ? "FAIL" : "PASS", JSON.stringify(evidence.failures));
    assert.equal(seen.records.filter(r => r.kind === "assert").length, 34);
    assert.equal(evidence.failures.length, missingTail ? 1 : 0);
    if (missingTail) assert.match(evidence.failures[0].label, /末片/);
    assert.deepEqual(state.calls.filter(x => typeof x === "string"), ["2", "act", "fail", "stop", "8", "quit"]);
  }
});

// 由界面动作驱动，不访问真实窗口、应用、系统输入或默认资料库。
function pairHarness() {
  const { state, start } = activityHarness();
  const vault = "/mock/private/lumir-m102-acceptance";
  const pair = { ...fixture, vault, secondVault: `${vault}-b` };
  const first = path.basename(vault);
  const second = path.basename(pair.secondVault);
  Object.assign(state, { vault: first, panelOpen: false, round: 0, crossings: 0, badge: "" });
  state.onToggle = () => {
    state.panelOpen = !state.panelOpen;
    state.badge = state.panelOpen || !state.running ? "" : "处理中";
  };
  state.onSend = () => { state.running = true; state.round++; };
  // 真实窗口给出的可访问名包括摘要，当前库还带「当前」；移除钮在同一列表内。
  state.rows = () => {
    if (!state.switching) return [];
    const inA = state.vault === first;
    const a = `  - [20] AXStaticText "${first} ${inA ? "当前 1 个标签 · 现在打开" : "1 个标签 · 刚刚"}" actions=["AXPress"]`;
    const b = `  - [21] AXStaticText "${second} ${inA ? "" : "当前 "}还没有打开过文件" actions=["AXPress"]`;
    return [
      '- [19] AXList "vault" actions=["AXPress"]',
      ...(inA ? [a, b] : [b, a]),
      `  - [22] AXButton "从列表移除 ${inA ? second : first}" actions=["AXPress"]`,
    ];
  };
  state.onSelect = id => {
    if (id === "1") state.switching = true;
    if (id !== "20" && id !== "21") return;
    state.crossings++;
    state.switching = false;
    state.vault = id === "20" ? first : second;
    state.badge = state.vault === second ? "" : state.round === 2 ? "Harness 面板 · 有新的回复" : "处理中";
    if (state.round === 2) {
      state.running = false;
      state.message = "VAULT2-A 第一片。VAULT2-C 第三片。";
    }
  };
  state.afterShot = () => {
    if (state.panelOpen && state.round === 1 && state.running) {
      state.running = false;
      state.message = "VAULT-A 第一片。VAULT-C 第三片。";
    }
  };
  return { state, first, second, pair, start: real => start(real, pair) };
}

test("双库：复核切换目标、菜单、身份、方向与读回；不允许在 B 键入或退回坐标", async () => {
  const { scenario } = await sessionScenario("253-harness-vault-activity");
  for (const invalid of ["wrong", "unknown", "ambiguous", "changed", "missing-action", "no-receipt", "wrong-vault",
    "remove", "outside-list", "other-list", "stale-current", "two-current", "invalid-summary", "duplicate-list",
    "missing-row", "disabled", "alias-index", "name-only", "off-list-mirror"]) {
    const { state, start, second } = pairHarness();
    const cu = await start(scenario);
    await cu.pressKey(83, "cmd+shift+a");
    await cu.typeText(83, "vlt");
    await cu.pressKey(83, "enter");
    await cu.pressKey(83, "cmd+shift+a");
    await cu.state(83);
    await cu.click(83, { index: 1 });
    await cu.state(83);
    const before = state.calls.length;
    if (invalid === "wrong") await assert.rejects(cu.click(83, { index: 20 }), InfraError);
    else if (invalid === "unknown") await assert.rejects(cu.click(83, { x: 1, y: 2 }), InfraError);
    else if (invalid === "remove") await assert.rejects(cu.click(83, { index: 22 }), InfraError);
    else if (!["no-receipt", "wrong-vault"].includes(invalid)) {
      const rows = state.rows();
      const [list, current, target, remove] = rows;
      state.rows = () => ({
        ambiguous: [...rows, target.replace("[21]", "[23]")],
        changed: [list, current, target.replace(second, second + "-other")],
        "missing-action": [list, current, target.split(" actions=")[0]],
        "outside-list": [list, current, remove, target.trim()],
        "other-list": [list.replace("vault", "other"), current, target],
        "stale-current": [list, current.replace("当前 ", ""), target],
        "two-current": [list, current, target.replace(second, second + " 当前")],
        "invalid-summary": [list, current, target.replace("还没有打开过文件", "路径不可用")],
        "duplicate-list": [...rows, list.replace("[19]", "[25]")],
        "missing-row": [list, current, remove],
        "alias-index": [...rows, remove.replace("[22]", "[21]")],
        "name-only": [list, current, target.replace(" 还没有打开过文件", "")],
        "off-list-mirror": [list, current, target.replace("[21]", "[28]"), remove, target.trim()],
        "disabled": [list, current, target.replace("AXStaticText", "AXStaticText disabled")],
      })[invalid];
      await assert.rejects(cu.click(83, { index: 21 }), InfraError);
    } else {
      if (invalid === "no-receipt") state.onSelect = () => {};
      await cu.click(83, { index: 21 });
      await cu.state(83);
      await assert.rejects(cu.pressKey(83, "cmd+shift+a"), InfraError);
    }
    assert.equal(state.calls.length, before + Number(["no-receipt", "wrong-vault"].includes(invalid)), invalid);
  }
});

test("双库：原 44 步，跨节点和同一行重复分别触发对应的原场景断言", async (t) => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  const dir = await mkdtemp(path.join(tmpdir(), "session-pair-stub-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const shot = path.join(dir, "stub.webp");
  await writeFile(shot, "RIFF0000WEBP-test-double");
  const { scenario, plan } = await sessionScenario("253-harness-vault-activity");
  for (const duplicate of [null, "second-node", "same-line"]) {
    const { state, start } = pairHarness();
    state.shot = shot;
    state.emptyValue = "\n";
    const toggle = state.onToggle;
    state.onToggle = () => {
      toggle();
      if (state.panelOpen && state.round === 3 && state.crossings === 8) {
        state.running = false;
        state.message = "VAULT3-A 第一片。".repeat(duplicate === "same-line" ? 2 : 1);
        state.duplicateMessage = duplicate === "second-node";
      }
    };
    const cu = await start(scenario);
    const evidence = new Evidence(path.join(dir, duplicate ? "negative" : "positive"));
    const result = await runScenario({ cu, pid: state.pid, evidence, repoRoot: repoRoot(), sessionInput: plan,
      verifySession: async () => {}, readFrontmostPid() { assert.fail("不得读前台"); } }, scenario);
    await cu.close();
    assert.equal(state.crossings, 8);
    assert.equal(result.status, duplicate ? "FAIL" : "PASS", JSON.stringify(evidence.failures));
    assert.equal(result.records.filter(r => r.kind === "assert").length, 32);
    assert.equal(evidence.failures.length, duplicate ? 1 : 0);
    if (duplicate) assert.match(evidence.failures[0].label, duplicate === "same-line" ? /同一行/ : /重复消息/);
  }
});

// 原场景、模拟回复和笔记各取一份。只替代窗口与留存的产生，不另写断言。
test("只读笔记：原十项判据、一次按需聚焦和回答正确但回送错误", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  const root = await mkdtemp(path.join(tmpdir(), "session-read-"));
  const saved = process.env.LUMIR_ACCEPTANCE_RESULTS;
  t.after(async () => {
    if (saved === undefined) delete process.env.LUMIR_ACCEPTANCE_RESULTS;
    else process.env.LUMIR_ACCEPTANCE_RESULTS = saved;
    await rm(root, { recursive: true, force: true });
  });
  const image = path.join(root, "stub.webp");
  await writeFile(image, "RIFF0000WEBP-test-double");

  const { scenario, plan } = await sessionScenario("71-harness-tool-loop-read");
  const prompt = scenario.steps.find(s => s.do === "typeInNode").text;
  const { responses: [request, reply] } = JSON.parse(await readFile(scenario.config.harness.fixture, "utf8"));
  const [call] = request.tool_calls;
  const source = await readFile(path.join(repoRoot(), "scripts/acceptance/fixtures", scenario.open), "utf8");
  const lines = source.trimEnd().split("\n");
  assert.equal(lines.length, 5);
  const content = lines.map((l, i) => `${i + 1}→${l}`).join("\n");
  const full = { ok: true, path: scenario.open, from_line: 1, to_line: 5, total_lines: 5, truncated: false, content };
  const writeLog = (file, echo) => writeFile(file, [
    { kind: "session_open" },
    { kind: "llm_request", request: { messages: [] } },
    { kind: "llm_response", text: request.text, tool_calls: [call] },
    { kind: "llm_request", request: { messages: [
      { arguments: call.arguments, call_id: call.id, name: call.name, type: "function_call" },
      { call_id: call.id, output: JSON.stringify(echo), type: "function_call_output" },
    ] } },
    { kind: "llm_response", text: reply.text },
  ].map(payload => JSON.stringify({ payload, ts: 1 })).join("\n") + "\n", { flag: "wx" });

  async function run(echo, focused = true) {
    const dir = await mkdtemp(path.join(root, "case-"));
    const sessions = path.join(dir, "env/lumir/harness/sessions/synthetic");
    await mkdir(sessions, { recursive: true });
    process.env.LUMIR_ACCEPTANCE_RESULTS = path.join(dir, "results");
    const { state, start } = activityHarness();
    Object.assign(state, { shot: image, panelOpen: false, emptyValue: "\n", composerFocused: focused });
    state.onToggle = () => { state.panelOpen = true; };
    state.onSend = async text => {
      assert.equal(text, prompt);
      await writeLog(path.join(sessions, "test.jsonl"), echo);
      state.message = reply.text;
    };
    state.rows = () => state.message ? [
      `- [40] AXStaticText = "${call.name}"`,
      `- [41] AXButton "${scenario.open}" actions=["AXPress"]`,
    ] : [];
    const cu = await start(scenario);
    const evidence = new Evidence(process.env.LUMIR_ACCEPTANCE_RESULTS);
    const result = await runScenario({ cu, pid: state.pid, evidence, repoRoot: repoRoot(), sessionInput: plan,
      verifySession: async () => {}, readFrontmostPid() { assert.fail("不得读取或抢占前台"); } }, scenario);
    await cu.close();
    assert.equal(result.records.filter(r => r.kind === "assert").length, 10);
    assert.deepEqual(state.calls, ["2", ["command", "shift", "a"], ...(focused ? [] : ["7"]), prompt, ["enter"], "quit"]);
    assert.deepEqual(state.checkpoints, ["2", ...(focused ? [] : [["command", "shift", "a"]]),
      focused ? ["command", "shift", "a"] : "7", prompt, ["enter"]]);
    return result;
  }
  for (const focused of [true, false]) assert.equal((await run(full, focused)).status, "PASS");
  const bad = await run({ ...full, path: "other.md" });
  assert.equal(bad.status, "FAIL");
  const failures = bad.records.filter(r => r.kind === "assert" && !r.ok);
  assert.equal(failures.length, 1);
  assert.match(failures[0].label, /回送/);
});

test("只读笔记：拒绝错序、重放、越权和退出前的状态变化", async () => {
  const { scenario } = await sessionScenario("71-harness-tool-loop-read");
  const prompt = scenario.steps.find(s => s.do === "typeInNode").text;
  const toggle = cu => cu.pressKey(cu.pid, "cmd+shift+a");
  const enter = cu => cu.pressKey(cu.pid, "enter");
  const file = cu => cu.click(cu.pid, { index: 2 });
  const focus = cu => cu.click(cu.pid, { index: 7 });
  const type = cu => cu.typeText(cu.pid, prompt);
  const close = cu => cu.close();
  for (const [phase, action, mutate] of [
    [0, toggle], [1, file], [1, type], [2, toggle], [2, focus], [2, enter],
    [2, cu => cu.click(cu.pid, { index: 1 })],
    [2, cu => cu.click(cu.pid, { index: 8 }), s => { s.running = true; }],
    [2, cu => cu.typeText(cu.pid, prompt + " ")],
    [2, cu => cu.typeText(cu.pid, prompt, { clear: true })],
    [2, type, s => { s.composerFocused = false; }],
    [2, type, s => { s.foreign = { id: "com.lumir.app" }; }],
    [3, type], [3, enter, s => { s.composer += "\n"; }], [4, enter], [4, type],
    [4, cu => cu.click(cu.pid, { index: 41 }), s => { s.extra = '- [41] AXButton "harness-note.md" actions=["AXPress"]'; }],
    [4, close, s => { s.lineCount = 2; }], [4, close, s => { s.composer = "draft"; }],
    [4, close, s => { s.extra = '- [5] AXButton "other" actions=["AXPress"]'; }],
    [4, close, s => { s.onMenuRead = () => { s.revoked = true; }; }],
  ]) {
    const { state, start } = activityHarness();
    state.panelOpen = false;
    state.onToggle = () => { state.panelOpen = true; };
    const cu = await start(scenario);
    for (const act of [file, toggle, type, enter].slice(0, phase)) await act(cu);
    const before = [...state.calls];
    mutate?.(state);
    await assert.rejects(action(cu), InfraError);
    await assert.rejects(cu.close(), InfraError);
    assert.deepEqual(state.calls, before, `阶段 ${phase} 拒绝后不得继续派发`);
  }
});

// 各场只用自己临时根中的真实合成配置和文件。替身只接管全机互斥、标记和窗口，
// 原场景、驱动、输入回读、共享执行器和留存保护走生产代码。
async function withReadSample(t, id, body) {
  const { switchEnv, restoreEnv, withSessionFixtureImpl } = await import("../../lib/session-fixture.mjs");
  const { sessionGuards } = await import("../../lib/session-plan.mjs");
  const { assertSafeTargets, copyFixture, writeConfig } = await import("../../lib/app.mjs");
  const { prepareSeed } = await import("../../lib/app.mjs?session");
  const { lstat, realpath } = await import("node:fs/promises");
  const { scenario, plan } = await sessionScenario(id);
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "isolated-session-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sessionRoot = path.join(root, ".local/acceptance/sample");
  const vault = path.join(root, "Vault");
  await mkdir(sessionRoot, { recursive: true });
  await mkdir(vault);
  const shot = path.join(root, "stub.webp");
  await writeFile(shot, "RIFF0000WEBP-test-double");
  const events = [];
  const where = { ...fixture, sessionRoot, scenario };
  const before = process.env.LUMIR_ACCEPTANCE_RESULTS;
  let afterRead;
  let result;
  try {
    result = await withSessionFixtureImpl(where, async f => {
      const active = f.boundScenario ?? scenario;
      const guards = sessionGuards(f, active);
      const dir = path.join(f.env, "lumir");
      const cfg = JSON.parse(await readFile(path.join(dir, "config.json"), "utf8"));
      if (plan.revealOnly || plan.emptyPane === "return") assert.deepEqual(cfg.harness, { web_access: { enabled: false } });
      else if (plan.observeOnly && !plan.effortFixture && plan.emptyPane !== "toggle") assert.equal(cfg.harness, undefined);
      else {
        assert.equal(cfg.harness.web_access.enabled, false);
        assert.equal(cfg.harness.providers.mock.fixture, scenario.config.harness.fixture);
      }
      const log = path.join(dir, "harness/sessions/test/synthetic.jsonl");
      await mkdir(path.dirname(log), { recursive: true });
      const evidence = new Evidence(f.results);
      const run = async cu => {
        const report = await runScenario({ ...guards, cu, pid: cu.pid, evidence, repoRoot: repoRoot(), sessionInput: plan }, active);
        await guards.verifySession({ completed: report.status === "PASS" });
        await cu.close();
        await guards.verifySession();
        assert.equal(report.records.filter(r => r.kind === "assert").length, expectedAssertionCount(active));
        return report;
      };
      return body({ ...f, verify: guards.verifySession, scenario: active, plan, log, shot, run, evidence,
        createSessionSample: guards.createSessionSample,
        afterLogRead: callback => { afterRead = callback; } });
    }, {
      acquireLock: () => events.push("lock"), releaseLock: () => { events.push("unlock"); return true; },
      takeoverToken: () => ({ verify() {}, restore() { events.push("restore"); } }),
      verifyStillOwned: async () => true, assertSessionBundle() {}, mkdtempVault: () => vault,
      mkdirp: d => mkdir(d, { recursive: true }),
      switchEnv, restoreEnv, lstat, assertSafeTargets, copyFixture, writeConfig, prepareSeed,
      async readFile(file, ...args) {
        const bytes = await readFile(file, ...args);
        if (afterRead && file.endsWith(".jsonl")) {
          const callback = afterRead; afterRead = undefined; await callback();
        }
        return bytes;
      },
    });
  } finally {
    assert.deepEqual(events, ["lock", "restore", "unlock"]);
    assert.equal(process.env.LUMIR_ACCEPTANCE_RESULTS, before);
  }
  return result;
}

function syntheticRows(vault, first, final, fileText) {
  const assembly = [
    { exists: true, path: "src-tauri/src/harness/prompts/identity.md", source: "identity" },
    { exists: true, path: "src-tauri/src/harness/prompts/quote-reference.md", source: "quote_reference" },
    { exists: false, path: "AGENTS.md", source: "agents_vault_root" },
    { exists: false, path: "AGENTS.local.md", source: "agents_vault_root_local" },
  ];
  const start = { assembly, kind: "session_open", opened_from: "new", provider: "mock",
    session_id: "synthetic", system: "mock", vault_root: vault };
  const request = (messages = []) => ({ kind: "llm_request", request: { messages,
    params: { thinking: "off" }, provider: "mock", system: "mock" } });
  const answer = r => ({ kind: "llm_response", text: r.text, tool_calls: r.tool_calls,
    thinking: r.reasoning_chunks?.join(""), usage: { cache_write_tokens: 0, ...r.usage } });
  const call = first.tool_calls[0];
  const lines = fileText.trimEnd().split("\n");
  const output = JSON.stringify({ ok: true, path: "harness-note.md", from_line: 1, to_line: lines.length,
    total_lines: lines.length, truncated: false, content: lines.map((l, i) => `${i + 1}→${l}`).join("\n") });
  return [start, request(), answer(first), request([
    { type: "function_call", call_id: call.id, arguments: call.arguments, name: call.name },
    { type: "function_call_output", call_id: call.id, output },
  ]), answer(final)];
}

function transcript(rows) {
  return rows.map(payload => JSON.stringify({ payload, ts: 1 }) + "\n").join("");
}

async function runReadSample(t, id, defect, refocus = false) {
  return withReadSample(t, id, async f => {
    const { scenario, log, shot, vault, run } = f;
    const { responses } = JSON.parse(await readFile(scenario.config.harness.fixture, "utf8"));
    const [first, final] = responses.slice(-2);
    const editor = await readFile(path.join(vault, scenario.open), "utf8");
    const rows = syntheticRows(vault, first, final, editor);
    const { state, start } = activityHarness();
    Object.assign(state, { editor, shot, lineCount: editor.split("\n").length, panelOpen: false, composerFocused: !refocus });
    state.onToggle = () => { state.panelOpen = true; };
    const prompts = scenario.steps.filter(s => s.do === "typeInNode").map(s => s.text);
    let sent = 0;
    state.onSend = async text => {
      assert.equal(text, prompts[sent++]);
      if (sent === 1 && prompts.length === 2) {
        state.running = true;
        state.message = responses[0].chunks[0];
        state.extra = '- [31] AXStaticText = "正在生成回复…"';
        return;
      }
      const tool = ['- [40] AXStaticText = "vault_read"', '- [41] AXButton "harness-note.md" actions=["AXPress"]'];
      const intro = `- [42] AXStaticText = "${first.text}"`;
      if (sent === 2) {
        state.extra = `- [44] AXStaticText = "${responses[0].chunks[0]} 已停止"`;
        if (defect === "late") state.extra += `\n- [45] AXStaticText = "${responses[0].chunks[1]}"`;
      }
      state.rows = () => [
        ...(defect === "order" ? [...tool, intro] : [intro, ...tool]),
        ...Array.from({ length: defect === "split" ? 3 : 2 }, (_, i) => `- [${50 + i}] AXButton "复制消息"`),
      ];
      state.message = final.text;
      if (defect === "wire") delete rows[2].thinking;
      await writeFile(log, transcript(sent === 2 ? rows.slice(1) : rows), { flag: sent === 2 ? "a" : "wx" });
    };
    state.onStop = async () => {
      state.composerFocused = !refocus;
      state.running = false;
      state.extra = '- [44] AXStaticText = "已停止"';
      await writeFile(log, transcript([rows[0], rows[1], { kind: "llm_response", text: state.message },
        { kind: "turn_aborted" }]), { flag: "wx" });
    };
    const result = await run(await start(scenario, f));
    const focus = refocus ? ["7"] : [];
    assert.deepEqual(state.calls, ["2", ["command", "shift", "a"], ...focus, prompts[0], ["enter"],
      ...(prompts.length === 2 ? ["8", ...focus, prompts[1], ["enter"]] : []), "quit"]);
    return result;
  });
}

test("受限原场景：工具行顺序、请求留存、单块及停止续问分别走原判据", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const [id, defect, label] of [
    ["103-harness-tool-order", "order", /有序性/],
    ["105-harness-wire-retention", "wire", /思考展示文本/],
    ["1306-harness-round-single-block-dec17", "split", /一轮一块/],
    ["104-harness-stop-immediacy", "late", /不能迟到/],
  ]) {
    const good = await runReadSample(t, id);
    assert.equal(good.status, "PASS", JSON.stringify(good.records.filter(r => !r.ok && r.kind === "assert")));
    const bad = await runReadSample(t, id, defect);
    assert.equal(bad.status, "FAIL", id);
    const failed = bad.records.filter(r => !r.ok && r.kind === "assert");
    assert.equal(failed.length, 1, id);
    assert.match(failed[0].label, label);
  }
});

test("只观察表格：保留三步九项及反向判错，只有打开与退出", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "reason", "changed", "config", "extra", "replay", "dirty", "window"]) {
    await withReadSample(t, "render-table-degrade", async f => {
      const { scenario, shot, vault } = f;
      const { state, start } = activityHarness();
      const original = path.join(vault, scenario.open);
      const raw = await readFile(original, "utf8");
      Object.assign(state, { shot, file: scenario.open, panelOpen: false,
        editor: "表格降级场景\n| 名称 | 状态 | 备注 |\n| 乙 | 停用 | 补充 | 多余 |\n短行甲",
        extra: `- [43] AXStaticText = "Markdown 表格；${fault === "reason" ? "错误原因" : "第 10 行单元格数与表头不符（应为 3 列）"}；保留原始 Markdown"`,
      });
      const cu = await start(scenario, f);
      for (const method of ["typeText", "focusEditor", "pressKey", "scroll"]) assert.equal(cu[method], undefined);
      if (fault === "none" || fault === "reason") {
        const result = await f.run(cu);
        assert.equal(result.status, fault === "none" ? "PASS" : "FAIL", JSON.stringify(result.records.filter(r => !r.ok)));
        if (fault === "reason") assert.match(result.records.find(r => r.kind === "assert" && !r.ok).label, /出错行号/);
        assert.deepEqual(state.calls, ["2", "quit"]);
        assert.equal(await readFile(original, "utf8"), raw);
        return;
      }
      await cu.click(cu.pid, { index: 2 });
      if (fault === "changed") await writeFile(original, raw + "!");
      if (fault === "config") await writeFile(path.join(f.env, "lumir/config.json"), "{}");
      if (fault === "extra") await writeFile(path.join(vault, "other.md"), "!");
      if (fault === "dirty") state.dirty = true;
      if (fault === "window") state.replaced = true;
      if (fault === "replay") await assert.rejects(cu.click(cu.pid, { index: 2 }), /一次观察/);
      await assert.rejects(cu.close(), InfraError);
      assert.deepEqual(state.calls, ["2"]);
    });
  }
});

function expectOriginalVerdict(report, failedLabel) {
  const failed = report.records.filter(r => r.kind === "assert" && !r.ok);
  assert.equal(report.status, failedLabel ? "FAIL" : "PASS", JSON.stringify(failed));
  if (failedLabel) assert.ok(failed.some(r => failedLabel.test(r.label)), JSON.stringify(failed));
}

test("空模拟面板：只选当前会话档位并重置，不得发问或更换提供方", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "not-reset", "order", "extra", "draft", "provider", "retention", "menu", "wrong-tab"]) {
    await withReadSample(t, "95-harness-thinking-effort", async f => {
      const { state, start } = activityHarness();
      const note = await readFile(path.join(f.vault, f.scenario.open), "utf8");
      Object.assign(state, { editor: note, vault: path.basename(f.vault), shot: f.shot, level: "High" });
      const file = path.join(f.env, "lumir/config.json");
      const initial = await readFile(file, "utf8");
      assert.deepEqual(Object.keys(JSON.parse(initial).harness.providers), ["mock"]);
      state.rows = () => [
        `- [40] AXPopUpButton "模型：${state.provider ?? "mock"} · 思考程度：${state.level}（点击切换）" actions=["AXPress"]`,
        '- [41] AXButton "新会话" actions=["AXPress"]',
        '- [42] AXPopUpButton "新会话" actions=["AXPress"]',
        ...(state.menu ? [
          `- [43] AXMenu "${fault === "menu" ? "其他菜单" : "模型与思考程度"}"`,
          '  - [44] AXMenuItem "Low" actions=["AXPress"]',
          '  - [45] AXMenuItem "High" actions=["AXPress"]',
          '  - [46] AXMenuItem "Max" actions=["AXPress"]',
        ] : []),
        ...(state.reset && fault !== "not-reset" ? ['- [47] AXStaticText = "展开或收起"'] : []),
      ];
      state.onSelect = id => {
        if (id === "40") state.menu = true;
        if (id === "46") state.level = "Max";
        if (id === "41") { state.level = "High"; state.reset = true; state.menu = false; }
      };
      const cu = await start(f.scenario, f);
      for (const key of ["focusEditor", "pressKey", "typeText"]) assert.equal(cu[key], undefined);
      if (fault === "none" || fault === "not-reset") {
        expectOriginalVerdict(await f.run(cu), fault === "none" ? null : /视图回到空会话态/);
        assert.deepEqual(state.calls, ["2", "40", "46", "41", "quit"]);
        assert.equal(await readFile(file, "utf8"), initial);
        return;
      }
      const click = async index => { await cu.state(cu.pid); await cu.click(cu.pid, { index }); };
      await click(2);
      if (fault === "draft") state.composer = "未发送内容";
      if (fault === "provider") state.provider = "not-mock";
      if (fault === "retention") await writeFile(f.log, "{}\n");
      if (fault === "wrong-tab") await writeFile(path.join(f.env, "lumir/vault-sessions/acc-a.json"), "{}");
      if (fault === "menu" || fault === "extra") await click(40);
      if (fault === "extra") { await click(46); await click(41); }
      const before = state.calls.length;
      await assert.rejects(click(fault === "order" ? 41 : fault === "menu" ? 46 : 40), InfraError);
      await assert.rejects(cu.close(), InfraError);
      assert.equal(state.calls.length, before);
    });
  }
});

test("长文翻页：只在同一文档与唯一焦点按原顺序逐键翻页，不补发", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "loading", "focus", "wrong", "again", "changed", "outside", "missing", "extra"]) {
    await withReadSample(t, "26-svg-scroll-stability", async f => {
      const { state, start } = activityHarness();
      const paragraphs = (await readFile(path.join(f.vault, f.scenario.open), "utf8")).split("\n").filter(s => s.startsWith("段落 "));
      let pages = 0;
      Object.assign(state, { file: f.scenario.open, shot: f.shot, panelOpen: false, editor: `${f.scenario.marker}\n${paragraphs[0]}` });
      state.onSelect = id => { if (id === "3") state.editorFocused = true; };
      state.onPage = () => {
        pages++;
        state.editor = paragraphs[pages === 17 ? paragraphs.length - 1 : 77];
        state.extra = [7, 22].includes(pages) ? '- [44] AXImage "![滚动大图](svg-scroll-tall.svg)"' : "";
        if (fault === "loading" && pages === 22) state.editor += "\n加载中…";
      };
      const cu = await start(f.scenario, f);
      assert.equal(cu.typeText, undefined);
      if (["none", "loading"].includes(fault)) {
        expectOriginalVerdict(await f.run(cu), fault === "none" ? null : /加载中状态已退场/);
        assert.equal(pages, 22);
        assert.deepEqual(state.calls, ["2", "3", ...Array(17).fill(["control", "v"]), ...Array(5).fill(["option", "v"]), "quit"]);
        return;
      }
      await cu.click(cu.pid, { index: 2 });
      if (fault !== "missing") await cu.focusEditor(cu.pid);
      if (fault === "focus") state.editorFocused = false;
      if (fault === "extra") state.extra = '- [46] AXButton focused "其他焦点"';
      if (fault === "changed") state.file = "other.md";
      if (fault === "outside") { await cu.pressKey(cu.pid, "ctrl+v"); state.editor = "其他文档"; }
      const before = state.calls.length;
      if (fault === "again") await assert.rejects(cu.focusEditor(cu.pid), InfraError);
      else await assert.rejects(cu.pressKey(cu.pid, fault === "wrong" ? "alt+v" : "ctrl+v"), InfraError);
      await assert.rejects(cu.close(), InfraError);
      assert.equal(state.calls.length, before);
    });
  }
});

test("图表源码：只按原围栏，不点同名控件或别的文档", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "unchanged", "different", "duplicate", "outside", "unavailable", "repeat"]) {
    await withReadSample(t, "01-mermaid-click", async f => {
      const { state, start } = activityHarness();
      const block = "```mermaid\ngraph TD\n  A[入口] --> B[出口]\n```";
      const label = JSON.stringify(fault === "different" ? block.replace("出口", "其他") : block);
      const group = `  - [45] AXGroup help=${label} ${fault === "unavailable" ? "" : 'actions=["AXPress"]'}`;
      Object.assign(state, { file: f.scenario.open, editor: "Mermaid 场景\n图表解析失败\nA[[[坏语法",
        panelOpen: false, shot: f.shot, extra: fault === "outside" ? group.trimStart() : group,
        rows: () => fault === "duplicate" ? [group.replace("[45]", "[46]")] : [] });
      state.onSelect = id => {
        if (id === "45" && fault !== "unchanged") { state.extra = ""; state.editor += "\n" + block; }
      };
      const cu = await start(f.scenario, f);
      assert.equal(cu.pressKey, undefined);
      assert.equal(cu.typeText, undefined);
      if (fault === "none" || fault === "unchanged") {
        expectOriginalVerdict(await f.run(cu), fault === "unchanged" ? /图表源码在正文显露/ : null);
        assert.deepEqual(state.calls, ["2", "45", "quit"]);
      } else {
        await cu.click(cu.pid, { index: 2 });
        if (fault === "repeat") await cu.click(cu.pid, { index: 45 });
        await assert.rejects(cu.click(cu.pid, { index: 45 }), InfraError);
        await assert.rejects(cu.close(), InfraError);
        assert.deepEqual(state.calls, fault === "repeat" ? ["2", "45"] : ["2"]);
      }
    });
  }
});

test("宽度往返：首开和返回分别核对，文件名、次序与入口均不可替换", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "first", "return", "missing", "zero", "same", "swap", "again"]) {
    await withReadSample(t, "23-image-first-open-width", async f => {
      const { state, start } = activityHarness();
      const other = "image-width-probe-other.md";
      const first = f.scenario.open;
      const image = (id, name, title, w, h) =>
        `- [${id}] AXImage "![${title}](image-width-probe-${name}.svg)" bounds=[12,18,${w},${h}]`;
      let opens = 0;
      Object.assign(state, { file: first, editor: "图片宽度场景", shot: f.shot, panelOpen: false });
      state.rows = () => {
        const mismatch = (opens === 1 && fault === "first") || (opens === 3 && fault === "return");
        return [`- [${state.swap ? 46 : 45}] AXButton "${state.file === first ? other : first}" actions=["AXPress"]`,
          fault === "missing" && opens === 1 ? '- [51] AXImage "![percent svg again](image-width-probe-percent.svg)"' :
            image(51, "percent", "percent svg again", fault === "zero" && opens === 1 ? 0 : mismatch ? 379 : 720, 77),
          image(52, "wide", "wide svg", 720, 54), image(53, "narrow", "narrow svg", 400, 60)];
      };
      state.onSelect = id => {
        opens++;
        if (id === "45") state.file = state.file === first ? other : first;
        state.editor = state.file === first ? "图片宽度场景" : "另一篇";
      };
      const cu = await start(f.scenario, f);
      if (["none", "first", "return", "missing", "zero"].includes(fault)) {
        const report = await f.run(cu);
        expectOriginalVerdict(report, fault === "none" ? null : fault === "return" ? /切回后仍按栏宽/ : /首开即按栏宽/);
        assert.deepEqual(state.calls, ["2", "45", "45", "quit"]);
        return;
      }
      await cu.click(cu.pid, { index: 2 });
      if (fault === "again") {
        for (let i = 0; i < 2; i++) { await cu.state(cu.pid); await cu.click(cu.pid, { index: 45 }); }
      }
      await cu.state(cu.pid);
      if (fault === "swap") state.swap = true;
      await assert.rejects(cu.click(cu.pid, { index: fault === "same" ? 2 : 45 }), InfraError);
      await assert.rejects(cu.close(), InfraError);
      assert.equal(opens, fault === "again" ? 3 : 1);
    });
  }
});

// Node 的权限模式不允许在限目录写入时创建符号链接。将其独立成例，常规门禁仍必跑。
test("迁移日志：目录或文件是链接时，停止本次操作且不读取目标", async t => {
  const { symlink } = await import("node:fs/promises");
  for (const directory of [true, false]) {
    await withReadSample(t, "48-vault-registry-migration", async f => {
      const { state, start } = activityHarness();
      state.vault = path.basename(f.vault);
      const cu = await start(f.scenario, f);
      const logs = path.join(f.env, "lumir/logs");
      if (directory) await symlink(f.results, logs);
      else {
        await mkdir(logs);
        await symlink(f.shot, path.join(logs, "sample.jsonl"));
      }
      await assert.rejects(cu.state(cu.pid), /迁移(目录|记录)非独立/);
      await assert.rejects(cu.close(), InfraError);
      assert.deepEqual(state.calls, []);
    });
  }
});

test("注册迁移：新旧目录只许原地搬动，原十五项和收尾两项缺一不可", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  const { rename } = await import("node:fs/promises");
  for (const fault of ["none", "outcome", "unmoved", "copied", "revert", "wrong", "duplicate", "expanded", "select"]) {
    await withReadSample(t, "48-vault-registry-migration", async f => {
      const { scenario, env, vault } = f;
      const root = path.join(env, "lumir");
      const old = path.join(root, "workspaces");
      const current = path.join(root, "vault-registry");
      const entry = "legacy-vault.json";
      const initial = JSON.parse(await readFile(path.join(old, entry), "utf8"));
      assert.deepEqual(initial, { id: "legacy-vault", path: vault });
      assert.equal(scenario.seed.legacyRegistry[0].path, vault);
      const { state, start } = activityHarness();
      Object.assign(state, { editor: "第一行内容", file: "plain.md", vault: path.basename(vault), shot: f.shot, panelOpen: false });
      state.onSelect = id => {
        if (id === "1") state.extra = ['- [48] AXList "vault"',
          `  - [49] AXStaticText = "${state.vault} 当前 1 个标签" actions=["AXPress"]`,
          '  - [50] AXButton "选择一个目录作为新 vault" actions=["AXPress"]'].join("\n");
      };
      const cu = await start(scenario, f);
      assert.equal(cu.pressKey, undefined);
      assert.equal(cu.typeText, undefined);
      if (fault !== "unmoved") {
        if (fault === "copied") {
          await rename(old, path.join(root, "previous"));
          await mkdir(current);
        } else await rename(old, current);
        const row = { ...initial, last_opened_at: 123 };
        if (fault === "wrong") row.path = path.dirname(vault);
        await writeFile(path.join(current, entry), JSON.stringify(row));
        if (fault === "duplicate") await writeFile(path.join(current, "extra.json"), JSON.stringify(row));
        if (fault === "revert") { await f.verify(); await rename(current, old); }
        const logs = path.join(root, "logs");
        await mkdir(logs);
        const event = { event: "vault_registry_migrated", outcome: fault === "outcome" ? "failed" : "migrated" };
        await writeFile(path.join(logs, "test.jsonl"), JSON.stringify(event) + "\n");
      }
      if (fault === "none" || fault === "outcome") {
        const report = await f.run(cu);
        expectOriginalVerdict(report, fault === "none" ? null : /终局是 migrated/);
        const checks = report.records.filter(r => r.kind === "assert");
        assert.equal(checks.length, 17);
        assert.ok(checks.slice(-2).every(r => r.ok && r.label.startsWith("收尾：")));
        assert.deepEqual(state.calls, ["2", "1", "quit"]);
      } else {
        if (fault === "select" || fault === "expanded") {
          await cu.click(cu.pid, { index: 2 });
          if (fault === "select") await cu.click(cu.pid, { index: 1 });
          else {
            state.extra = '- [47] AXList description="vault"';
            await cu.state(cu.pid);
          }
        }
        const index = fault === "select" ? 49 : fault === "expanded" ? 1 : 2;
        await assert.rejects(cu.click(cu.pid, { index }), InfraError);
        await assert.rejects(cu.close(), InfraError);
        assert.deepEqual(state.calls, fault === "select" ? ["2", "1"] : fault === "expanded" ? ["2"] : []);
      }
    });
  }
});

test("图像回退：保留无动作图像的真实几何，不用有文字或占位替代", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "zero", "missing", "changed"]) {
    await withReadSample(t, "20-image-fallback", async f => {
      const { state, start } = activityHarness();
      const empty = "图片无法显示：![empty bitmap](image-fallback-empty.png)";
      const missing = "图片读取失败：![missing svg](image-fallback-missing.svg)";
      Object.assign(state, { file: f.scenario.open, shot: f.shot, panelOpen: false,
        editor: `图片引用场景\n${empty}\n${missing}`,
        rows: () => [
          '- [41] AXImage "![normal svg](image-fallback-normal.svg)" bounds=[30,40,240,80]',
          `- [42] AXImage "![percent svg](image-fallback-percent.svg)" ${fault === "missing" ? "" :
            `bounds=[30,90,${fault === "zero" ? 0 : 720},240]`}`,
          '- [43] AXImage "![script svg](image-fallback-script.svg)" bounds=[30,160,240,80]',
          `- [44] AXStaticText = "${empty}"`,
        ],
      });
      const cu = await start(f.scenario, f);
      assert.equal(cu.pressKey, undefined);
      assert.equal(cu.typeText, undefined);
      assert.equal((await readFile(path.join(f.vault, "image-fallback-empty.png"))).length, 0);
      if (fault === "changed") {
        await writeFile(path.join(f.vault, "image-fallback-missing.svg"), "other");
        await assert.rejects(cu.click(cu.pid, { index: 2 }), /额外文件/);
        assert.deepEqual(state.calls, []);
        return;
      }
      expectOriginalVerdict(await f.run(cu), fault === "none" ? null : /固有宽度不定/);
      assert.deepEqual(state.calls, ["2", "quit"]);
    });
  }
});

test("文档大纲：只对已核实的入口与提示送一次关闭，保留显示和消失判据", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "stale", "duplicate", "before", "wrong", "other", "repeat"]) {
    await withReadSample(t, "13b-toc-ctrl-g-dec11", async f => {
      const { state, start } = activityHarness();
      const entry = '  - [43] AXButton "第一部分" help="点击展开大纲" actions=["AXPress"]';
      Object.assign(state, { file: f.scenario.open, shot: f.shot, panelOpen: false,
        editor: "第一部分说明段落。", footer: fault === "duplicate" ? `${entry}\n${entry}` : entry });
      state.onSelect = id => {
        if (id === "43") state.extra = `- [45] AXStaticText = "↑↓ ⌃N⌃P 选择 · Enter ${fault === "other" ? "打开" : "跳转"} · Esc ⌃G 关闭"`;
      };
      state.onDismiss = () => { state.extra = fault === "stale" ? '- [46] AXStaticText = "Esc ⌃G 关闭"' : ""; };
      const cu = await start(f.scenario, f);
      if (fault === "none" || fault === "stale") {
        expectOriginalVerdict(await f.run(cu), fault === "stale" ? /浮层已收起/ : null);
        assert.deepEqual(state.calls, ["2", "43", ["control", "g"], "quit"]);
        return;
      }
      await cu.click(cu.pid, { index: 2 });
      if (fault === "before") await assert.rejects(cu.pressKey(cu.pid, "ctrl+g"), InfraError);
      else if (fault === "duplicate") await assert.rejects(cu.click(cu.pid, { index: 43 }), InfraError);
      else {
        await cu.click(cu.pid, { index: 43 });
        if (fault === "repeat") await cu.pressKey(cu.pid, "ctrl+g");
        await assert.rejects(cu.pressKey(cu.pid, fault === "wrong" ? "enter" : "ctrl+g"), InfraError);
      }
      await assert.rejects(cu.close(), InfraError);
      assert.equal(state.calls.filter(Array.isArray).length, fault === "repeat" ? 1 : 0);
    });
  }
});

test("未注册命名引用：只允许本轮 mock，文件中的标题和界面标题分别判定", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "missing", "provider", "late"]) {
    await withReadSample(t, "167-harness-auto-title-provider-fallback", async f => {
      const { state, start } = activityHarness();
      const { responses, titles } = JSON.parse(await readFile(f.scenario.config.harness.fixture, "utf8"));
      const { title } = JSON.parse(titles[0].text);
      const cfgPath = path.join(f.env, "lumir/config.json");
      const cfg = JSON.parse(await readFile(cfgPath, "utf8"));
      assert.deepEqual(cfg.harness.session_naming, { provider: "openai" });
      assert.deepEqual(Object.keys(cfg.harness.providers), ["mock"]);
      const editor = await readFile(path.join(f.vault, f.scenario.open), "utf8");
      Object.assign(state, { editor, shot: f.shot, lineCount: editor.split("\n").length, panelOpen: false });
      state.onToggle = () => { state.panelOpen = true; };
      state.onSend = async () => {
        state.message = responses[0].text;
        state.extra = `- [42] AXPopUpButton "${title}"`;
        const rows = [{ kind: "session_open", session_id: "synthetic", provider: "mock", opened_from: "new", vault_root: f.vault },
          { kind: "llm_request" }, { kind: "llm_response", text: state.message }];
        if (fault !== "missing") rows.push({ kind: "session_title", decision: "initial", title });
        await writeFile(f.log, transcript(rows), { flag: "wx" });
        if (fault === "late") f.afterLogRead(() => writeFile(f.log, transcript([rows.at(-1)]), { flag: "a" }));
      };
      const cu = await start(f.scenario, f);
      if (fault === "provider") {
        cfg.harness.providers.openai = { preset: "mock" };
        await writeFile(cfgPath, JSON.stringify(cfg));
        await assert.rejects(cu.click(cu.pid, { index: 2 }), /配置已变/);
        assert.deepEqual(state.calls, []);
      } else if (fault === "late") {
        await assert.rejects(f.run(cu), /留存已变/);
      } else {
        expectOriginalVerdict(await f.run(cu), fault === "missing" ? /记录带本次生成的标题值/ : null);
      }
    });
  }
});

test("限两块折叠：两次展开与收起均服从原控件顺序，反向排列仍被原判据抓住", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "order", "changed", "third", "disabled", "replay", "reverse", "duplicate", "busy"]) {
    await withReadSample(t, "104-harness-thinking-tool-order", async f => {
      const { state, start } = activityHarness();
      const { responses: [first, last] } = JSON.parse(await readFile(f.scenario.config.harness.fixture, "utf8"));
      const editor = await readFile(path.join(f.vault, f.scenario.open), "utf8");
      const expanded = [false, false];
      const header = (id, disabled = false) => `- [${id}] AXButton ${disabled ? "disabled " : ""}"思考过程 · 1 秒" actions=["AXPress"]`;
      Object.assign(state, { editor, shot: f.shot, lineCount: editor.split("\n").length, panelOpen: false });
      state.onToggle = () => { state.panelOpen = true; };
      state.onSelect = id => {
        const pos = ["50", "51"].indexOf(id);
        if (pos >= 0) expanded[pos] = !expanded[pos];
      };
      state.onSend = async () => {
        await writeFile(f.log, transcript(syntheticRows(f.vault, first, last, editor)), { flag: "wx" });
        const text = (id, s) => `- [${id}] AXStaticText = "${s}"`;
        const tool = [text(46, "vault_read"), '- [47] AXButton "harness-note.md" actions=["AXPress"]'];
        state.rows = () => [
          header(state.changed ? 56 : 50, fault === "disabled"),
          ...(expanded[0] ? [text(43, first.reasoning_chunks[0])] : []), text(44, first.text),
          ...(fault === "order" ? [] : tool), header(fault === "duplicate" ? 50 : 51),
          ...(expanded[1] ? [text(45, last.reasoning_chunks[0])] : []),
          ...(fault === "order" ? tool : []), text(48, last.text), ...(fault === "third" ? [header(52)] : []),
        ];
      };
      const cu = await start(f.scenario, f);
      if (fault === "none" || fault === "order") {
        expectOriginalVerdict(await f.run(cu), fault === "order" ? /有序性判据/ : null);
        assert.deepEqual(state.calls.slice(-5), ["50", "51", "50", "51", "quit"]);
        return;
      }
      await cu.click(cu.pid, { index: 2 });
      await cu.pressKey(cu.pid, "cmd+shift+a");
      await cu.typeText(cu.pid, "ttoq");
      await cu.pressKey(cu.pid, "enter");
      if (fault === "replay") {
        for (const index of [50, 51, 50, 51]) { await cu.state(cu.pid); await cu.click(cu.pid, { index }); }
      }
      await cu.state(cu.pid);
      if (fault === "changed") state.changed = true;
      if (fault === "busy") state.running = true;
      const before = state.calls.length;
      await assert.rejects(cu.click(cu.pid, { index: fault === "reverse" ? 51 : 50 }), InfraError);
      await assert.rejects(cu.close(), InfraError);
      assert.equal(state.calls.length, before);
    });
  }
});

test("核心渲染拒绝：未提供专用创建能力时，不能退回通用写入", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  await withReadSample(t, "render-markdown", async f => {
    const { state, start } = activityHarness();
    Object.assign(state, { file: f.scenario.open, shot: f.shot, panelOpen: false,
      editor: "渲染场景\nfn main() -> i32 { return 42; }\nplain text stays plain\n甲项\n嵌套一",
      extra: '- [42] AXStaticText = "分隔线"' });
    const cu = await start(f.scenario, f);
    await assert.rejects(runScenario({ cu, pid: cu.pid, evidence: f.evidence, repoRoot: repoRoot(),
      sessionInput: f.plan, verifySession: f.verify }, f.scenario), /没有创建样本的权限/);
    await assert.rejects(readFile(path.join(f.vault, f.plan.sibling)), { code: "ENOENT" });
    assert.deepEqual(state.calls, ["2"]);
  });
});

test("核心渲染：只在原步骤创建独占样本，原件和第二份文档逐一核对", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "color-source", "exists", "replaced", "extra", "changed-step", "order", "repeated"]) {
    await withReadSample(t, "render-markdown", async f => {
      const { state, start } = activityHarness();
      const step = f.scenario.steps.find(s => s.do === "vaultWrite");
      const dest = path.join(f.vault, step.file);
      const first = path.join(f.vault, f.scenario.open);
      const raw = await readFile(first, "utf8");
      Object.assign(state, { file: f.scenario.open, shot: f.shot, panelOpen: false,
        editor: "渲染场景\nfn main() -> i32 { return 42; }\nplain text stays plain\n甲项\n嵌套一",
        extra: '- [42] AXStaticText = "分隔线"',
        rows: () => state.second ? [`- [44] AXButton "${step.file}" actions=["AXPress"]`] : [],
      });
      state.onSelect = id => {
        if (id === "44") {
          state.file = step.file;
          state.editor = fault === "color-source" ? step.content.replace("key: north", "key: changed") : step.content;
          state.second = false;
        }
      };
      const cu = await start(f.scenario, f);
      for (const key of ["typeText", "focusEditor", "pressKey"]) assert.equal(cu[key], undefined);
      await assert.rejects(readFile(dest), { code: "ENOENT" });
      if (fault === "none" || fault === "color-source") {
        const { existsSync } = await import("node:fs");
        state.frame = () => { state.second = state.file === f.scenario.open && existsSync(dest); };
        const report = await f.run(cu);
        expectOriginalVerdict(report, fault === "none" ? null : /yaml 围栏的键/);
        assert.deepEqual(state.calls, ["2", "44", "quit"]);
        assert.equal(await readFile(dest, "utf8"), step.content);
      } else {
        await cu.click(cu.pid, { index: 2 });
        if (fault === "order") {
          state.second = true;
          await cu.state(cu.pid);
          await assert.rejects(cu.click(cu.pid, { index: 44 }), /尚未创建/);
        } else if (fault === "exists") {
          await writeFile(dest, "已有内容", { flag: "wx" });
          await assert.rejects(f.createSessionSample(step, dest), InfraError);
          assert.equal(await readFile(dest, "utf8"), "已有内容");
        } else if (fault === "changed-step") {
          await assert.rejects(f.createSessionSample({ ...step, content: "其他内容" }, dest), InfraError);
          await assert.rejects(readFile(dest), { code: "ENOENT" });
        } else {
          await f.createSessionSample(step, dest);
          if (fault === "repeated") await assert.rejects(f.createSessionSample(step, dest), InfraError);
          if (fault === "extra") await writeFile(path.join(f.vault, "extra.md"), "other");
          if (fault === "replaced") {
            const replacement = path.join(f.results, "replacement");
            await writeFile(replacement, step.content);
            const { rename } = await import("node:fs/promises");
            await rename(replacement, dest);
          }
        }
        await assert.rejects(cu.close(), InfraError);
        assert.deepEqual(state.calls, ["2"]);
      }
      assert.equal(await readFile(first, "utf8"), raw);
    });
  }
});

test("留存健康：只展开一次，健康状态误报和输入越界分别判错", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const fault of ["none", "warning", "draft", "busy", "repeat", "wrong", "card", "changed", "concurrent"]) {
    await withReadSample(t, "709-persistence-health-healthy", async f => {
      const { state, start } = activityHarness();
      Object.assign(state, { file: f.scenario.open, shot: f.shot, panelOpen: false, editor: "纯文本基线" });
      state.onToggle = () => {
        state.panelOpen = true;
        if (fault === "warning") state.message = "对话记录写入失败";
      };
      const cu = await start(f.scenario, f);
      assert.equal(cu.typeText, undefined);
      assert.equal(cu.focusEditor, undefined);
      assert.equal(f.createSessionSample, undefined);
      if (fault === "none" || fault === "warning") {
        const report = await f.run(cu);
        expectOriginalVerdict(report, fault === "warning" ? /留存健康状态行/ : null);
        assert.deepEqual(state.calls, ["2", ["command", "shift", "a"], "quit"]);
        return;
      }
      await cu.click(cu.pid, { index: 2 });
      if (fault === "concurrent") {
        const reveal = () => cu.pressKey(cu.pid, "cmd+shift+a");
        const results = await Promise.allSettled([reveal(), reveal()]);
        assert.ok(results.some(r => r.status === "rejected" && r.reason instanceof InfraError));
        assert.ok(state.calls.filter(Array.isArray).length <= 1);
        await assert.rejects(cu.close(), InfraError);
        return;
      }
      if (fault === "wrong") await assert.rejects(cu.pressKey(cu.pid, "enter"), InfraError);
      else await cu.pressKey(cu.pid, "cmd+shift+a");
      if (fault === "repeat") await assert.rejects(cu.pressKey(cu.pid, "cmd+shift+a"), InfraError);
      if (fault === "draft") state.composer = "未发草稿";
      if (fault === "busy") state.running = true;
      if (fault === "card") state.card = true;
      if (fault === "changed") await writeFile(path.join(f.vault, "harness-note.md"), "changed");
      await assert.rejects(cu.close(), InfraError);
      assert.deepEqual(state.calls, fault === "wrong" ? ["2"] : ["2", ["command", "shift", "a"]]);
    });
  }
});

test("停止续问：不得跳过停止、错轮、重放、改写原日志或追加第三问", async t => {
  for (const fault of ["skip", "twice", "without-record", "wrong-event", "rewrite", "again"]) {
    await withReadSample(t, "104-harness-stop-immediacy", async f => {
      const { state, start } = activityHarness();
      const { scenario, vault, log } = f;
      const editor = await readFile(path.join(vault, scenario.open), "utf8");
      Object.assign(state, { editor, lineCount: editor.split("\n").length, panelOpen: false });
      state.onToggle = () => { state.panelOpen = true; };
      const cu = await start(scenario, f);
      const pid = cu.pid;
      const [a, b] = scenario.steps.filter(s => s.do === "typeInNode").map(s => s.text);
      await cu.click(pid, { index: 2 });
      await cu.pressKey(pid, "cmd+shift+a");
      await cu.typeText(pid, a);
      await cu.pressKey(pid, "enter");
      const stop = () => cu.click(pid, { index: 8 });
      if (fault === "skip") {
        await assert.rejects(cu.typeText(pid, b), /未就绪/);
      } else {
        state.running = true;
        await cu.state(pid);
        await stop();
        if (fault === "twice") {
          await assert.rejects(stop(), /不属于本轮/);
        } else {
          state.running = false;
          const header = { kind: "session_open", session_id: "synthetic", vault_root: vault, opened_from: "new", provider: "mock" };
          const prefix = transcript([header, { kind: "llm_request" }, { kind: "llm_response" },
            { kind: fault === "wrong-event" ? "other" : "turn_aborted" }]);
          if (fault !== "without-record") {
            await writeFile(log, prefix);
            await f.verify({ beforeFile: true });
          }
          if (fault === "without-record" || fault === "wrong-event") {
            await assert.rejects(cu.typeText(pid, b), /前序|未确认本轮会话留存/);
            assert.equal(state.calls.includes(b), false);
          } else {
            await cu.typeText(pid, b);
            await cu.pressKey(pid, "enter");
            if (fault === "rewrite") {
              await writeFile(log, prefix.replace("llm_request", "changed"));
              await assert.rejects(cu.state(pid), /前序留存/);
            } else await assert.rejects(cu.typeText(pid, b), /未就绪/);
          }
        }
      }
      await assert.rejects(cu.close(), InfraError);
      assert.equal(state.calls.includes("quit"), false);
      assert.equal(state.calls.filter(x => x === "8").length, fault === "skip" ? 0 : 1);
      assert.equal(state.calls.filter(x => x[0] === "enter").length, ["again", "rewrite"].includes(fault) ? 2 : 1);
    });
  }
});

// 按已记录的原步骤供给合成观察帧；不改场景的等待条件，也不把替身当实际流式计时。
async function runTextSample(t, id, fault) {
  return withReadSample(t, id, async f => {
    const { scenario, log, vault, shot, plan, evidence } = f;
    const { responses } = JSON.parse(await readFile(scenario.config.harness.fixture, "utf8"));
    const [first] = responses;
    const { state, start } = activityHarness();
    const editor = await readFile(path.join(vault, scenario.open), "utf8");
    Object.assign(state, { editor, shot, lineCount: editor.split("\n").length, panelOpen: false });
    state.onToggle = () => { state.panelOpen = true; };
    const prompts = scenario.steps.filter(s => s.do === "typeInNode").map(s => s.text);
    const header = { kind: "session_open", session_id: "synthetic", provider: "mock", opened_from: "new", vault_root: vault };
    const request = { kind: "llm_request" };
    const response = { kind: "llm_response", text: first.text };
    let sent = 0;
    state.onSend = async text => {
      assert.equal(text, prompts[sent++]);
      if (sent === 2) {
        const blocks = first.reasoning.anthropic.blocks.map(({ at, type, signature, thinking, data }) =>
          ({ at, data, signature, thinking, type }));
        if (fault) delete blocks[0].signature;
        state.message = responses[1].text;
        await writeFile(log, transcript([{ ...request, anthropic: { blocks } },
          { kind: "llm_response", text: state.message }]), { flag: "a" });
        return;
      }
      if (plan.stopAfter) {
        state.running = true;
        state.extra = first.delay_ms ? '- [40] AXStaticText = "等待响应…"' : '- [40] AXStaticText = "正在生成回复…"';
        state.message = first.delay_ms ? "" : first.chunks[0];
        return;
      }
      if (first.reasoning) {
        response.reasoning = first.reasoning;
        response.usage = { cache_write_tokens: first.usage.cache_write_tokens, cached_tokens: first.usage.cached_tokens };
      }
      await writeFile(log, transcript([header, request, response]), { flag: "wx" });
      if (!first.chunks) {
        state.message = first.text;
        if (fault) state.extra = '- [40] AXStaticText = "思考过程 · 多余块"';
      } else if (first.reasoning) state.message = first.text;
      else state.rows = () => {
        const frame = evidence.records.filter(r => r.kind === "step").length - 3;
        let shown = first.chunks.slice(0, frame).join("");
        if (!fault || frame !== 2) shown = shown.replaceAll("**", "");
        else if (id === "879-harness-stream-boundary-newline") shown = shown.replace("首字符", "字符");
        return [`- [40] AXStaticText = ${JSON.stringify(shown)}`];
      };
    };
    state.onStop = async () => {
      state.running = false;
      state.message = first.delay_ms ? first.text : first.chunks[0];
      state.extra = '- [40] AXStaticText = "已停止"';
      await writeFile(log, transcript([header, request, { ...response, text: state.message },
        { kind: fault ? "unexpected" : "turn_aborted" }]), { flag: "wx" });
    };
    const report = await f.run(await start(scenario, f));
    assert.deepEqual(state.calls, ["2", ["command", "shift", "a"], ...prompts.flatMap(p => [p, ["enter"]]),
      ...(plan.stopAfter ? ["8"] : []), "quit"]);
    return report;
  });
}

test("纯模拟回复：六份原场景的正例和单点错误分别通过和判红", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const [id, label] of [
    ["94-harness-thinking-absent", /折叠行/],
    ["875-harness-markdown-bold", /粗体|星号|星标|标记/],
    ["879-harness-stream-boundary-newline", /首字|首字符/],
    ["88-harness-turn-abort", /中断|turn_aborted/],
    ["97-harness-stream-visible", /中断|turn_aborted/],
    ["914-harness-anthropic-reasoning-roundtrip", /signature/],
  ]) {
    const positive = await runTextSample(t, id, false);
    assert.equal(positive.status, "PASS", id + JSON.stringify(positive.records.filter(r => r.kind === "assert" && !r.ok)));
    const negative = await runTextSample(t, id, true);
    assert.equal(negative.status, "FAIL", id);
    assert.match(negative.records.find(r => r.kind === "assert" && !r.ok).label, label, id);
  }
});

test("续问：两轮均失焦时每轮只允许一次必要的定向聚焦", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  const result = await runReadSample(t, "104-harness-stop-immediacy", undefined, true);
  assert.equal(result.status, "PASS");
});

// 观察只暴露原文件入口；主题需使用私有目录内固定库名，两个相邻同级节点不能合并。
test("主题观察：保留私有库名、完整配置、状态栏与磁盘判据", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const bad of [false, true]) await withReadSample(t, "34-restyle-theme-skeleton", async f => {
    const { state, start } = activityHarness();
    const editor = await readFile(path.join(f.vault, f.scenario.open), "utf8");
    const cfg = JSON.parse(await readFile(path.join(f.env, "lumir/config.json"), "utf8"));
    assert.deepEqual(cfg.ui, { language: "zh", theme: "eink" });
    assert.equal(path.basename(f.vault), "lumir-m102-acceptance");
    assert.equal(path.basename(path.dirname(f.vault)), "Vault");
    Object.assign(state, { file: f.scenario.open, editor, vault: path.basename(f.vault),
      lineCount: editor.split("\n").length, shot: f.shot, panelOpen: false,
      extra: bad ? '- [40] AXStaticText = "未打开 vault"' : "" });
    const result = await f.run(await start(f.scenario, f));
    assert.equal(result.status, bad ? "FAIL" : "PASS", JSON.stringify(result.records.filter(r => r.kind === "assert" && !r.ok)));
    if (bad) assert.match(result.records.find(r => r.kind === "assert" && !r.ok).label, /独有文案/);
    assert.deepEqual(state.calls, ["2", "quit"]);
  });
});

test("固定计划和禁用自动命名：不接入其他工具或命名来源", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const id of ["166-harness-auto-title-off", "993-harness-plan-progress-dec16"]) {
    for (const bad of [false, true]) await withReadSample(t, id, async f => {
      const { state, start } = activityHarness();
      const { responses, titles } = JSON.parse(await readFile(f.scenario.config.harness.fixture, "utf8"));
      const cfg = JSON.parse(await readFile(path.join(f.env, "lumir/config.json"), "utf8"));
      const editor = await readFile(path.join(f.vault, f.scenario.open), "utf8");
      Object.assign(state, { editor, lineCount: editor.split("\n").length, shot: f.shot, panelOpen: false });
      state.onToggle = () => { state.panelOpen = true; };
      state.onSend = async text => {
        const rows = [{ kind: "session_open", session_id: "synthetic", provider: "mock", opened_from: "new", vault_root: f.vault },
          { kind: "llm_request" }, { kind: "llm_response", text: responses[0].text, tool_calls: responses[0].tool_calls }];
        state.message = responses.at(-1).text;
        if (titles) {
          assert.deepEqual(cfg.harness.session_naming, { enabled: false });
          state.extra = `- [42] AXPopUpButton "${text}"`;
          if (bad) rows.push({ kind: "session_title", title: titles[0].text });
        } else {
          state.extra = `- [42] AXStaticText = "${responses[0].text}${bad ? " 0/2" : ""}"`;
          rows.push({ kind: "llm_request" }, { kind: "llm_response", text: state.message });
        }
        await writeFile(f.log, transcript(rows), { flag: "wx" });
      };
      const result = await f.run(await start(f.scenario, f));
      assert.equal(result.status, bad ? "FAIL" : "PASS", JSON.stringify(result.records.filter(r => r.kind === "assert" && !r.ok)));
      if (bad) assert.match(result.records.find(r => r.kind === "assert" && !r.ok).label, titles ? /session_title/ : /进展条/);
    });
  }
});

test("三轮操作行：逐轮核对留存与终态，只在第三轮停止且不操作消息按钮", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const bad of [false, true]) await withReadSample(t, "1304-harness-message-action-row-dec16", async f => {
    const { state, start } = activityHarness();
    const { responses: [response] } = JSON.parse(await readFile(f.scenario.config.harness.fixture, "utf8"));
    const editor = await readFile(path.join(f.vault, f.scenario.open), "utf8");
    const prompts = f.scenario.steps.filter(s => s.do === "typeInNode").map(s => s.text);
    Object.assign(state, { editor, lineCount: editor.split("\n").length, shot: f.shot, panelOpen: false });
    state.onToggle = () => { state.panelOpen = true; };
    const rows = [{ kind: "session_open", session_id: "synthetic", provider: "mock", opened_from: "new", vault_root: f.vault }];
    let sent = 0;
    state.onSend = async text => {
      assert.equal(text, prompts[sent++]);
      rows.push({ kind: "llm_request" }, { kind: "llm_response", text: sent < 3 ? response.text : response.chunks[0] });
      await writeFile(f.log, transcript(rows));
    };
    const step = () => f.evidence.records.filter(r => r.kind === "step").length;
    let stopped = false;
    state.onStop = async () => {
      assert.equal(sent, 3);
      stopped = true;
      await writeFile(f.log, transcript([{ kind: "turn_aborted" }]), { flag: "a" });
    };
    state.frame = () => {
      if (!sent) return;
      state.running = !stopped && (sent === 3 || step() === (sent === 1 ? 4 : 8));
      state.message = stopped ? "已停止" : state.running ? response.chunks[0] : response.text;
      state.extra = state.running ? '- [41] AXStaticText = "正在生成回复…"' : '- [41] AXStaticText = "12-28 11:15"';
    };
    state.rows = () => {
      if (!sent) return [];
      const count = sent * 2 - Number(state.running) + Number(bad && stopped);
      return ['- [44] AXButton "撤回这一轮"', ...Array.from({ length: count }, (_, i) => `- [${50 + i}] AXButton "复制消息"`)];
    };
    const report = await f.run(await start(f.scenario, f));
    assert.equal(report.status, bad ? "FAIL" : "PASS", JSON.stringify(report.records.filter(r => !r.ok && r.kind === "assert")));
    if (bad) assert.match(report.records.find(r => r.kind === "assert" && !r.ok).label, /被停止/);
    assert.deepEqual(state.calls, ["2", ["command", "shift", "a"], ...prompts.flatMap(p => [p, ["enter"]]), "8", "quit"]);
  });
});

test("纯界面判据：完成写盘晚于最后一帧时只在空闲收尾前冻结，之后不得改写", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const tag of ["response", "late-title", "after-freeze", "missing", "wrong-text", "tool", "extra", "rewrite"]) {
    await withReadSample(t, "94-harness-thinking-absent", async f => {
      const { state, start } = activityHarness();
      const { responses: [response] } = JSON.parse(await readFile(f.scenario.config.harness.fixture, "utf8"));
      const editor = await readFile(path.join(f.vault, f.scenario.open), "utf8");
      Object.assign(state, { editor, lineCount: editor.split("\n").length, shot: f.shot, panelOpen: false });
      state.onToggle = () => { state.panelOpen = true; };
      state.onSend = async () => {
        state.message = response.text;
        await writeFile(f.log, transcript([{ kind: "session_open", session_id: "synthetic", vault_root: f.vault,
          opened_from: "new", provider: "mock" }, { kind: "llm_request" }]));
      };
      state.onMenuRead = async () => {
        if (tag === "missing") return;
        const reply = { kind: "llm_response", text: tag === "wrong-text" ? "other" : response.text };
        if (tag === "tool") reply.tool_calls = [];
        const rows = tag === "extra" ? [reply, { kind: "llm_request" }] : [reply];
        await writeFile(f.log, transcript(rows), { flag: tag === "rewrite" ? "w" : "a" });
      };
      state.afterQuit = () => !["late-title", "after-freeze"].includes(tag) ? undefined : writeFile(f.log, transcript([tag === "late-title"
        ? { kind: "session_title", reason: "first-turn", decision: "error", code: "harness_title_invalid" }
        : { kind: "llm_request" }]), { flag: "a" });
      const run = f.run(await start(f.scenario, f));
      if (["missing", "wrong-text", "tool", "extra", "rewrite"].includes(tag)) {
        await assert.rejects(run, /最终响应|判定后的会话留存已变/);
        assert.ok(!state.calls.includes("quit"));
        return;
      }
      if (tag === "after-freeze") await assert.rejects(run, /判定后的会话留存已变/);
      else assert.equal((await run).status, "PASS");
      assert.equal(state.calls.at(-1), "quit");
    });
  }
});

test("三轮操作行：每一轮须独立完成，前序不能覆写，停止只允许在第三轮", async t => {
  for (const mode of ["rewrite", "missing", "early-stop", "repeat-focus"]) {
    await withReadSample(t, "1304-harness-message-action-row-dec16", async f => {
      const { state, start } = activityHarness();
      const editor = await readFile(path.join(f.vault, f.scenario.open), "utf8");
      Object.assign(state, { editor, lineCount: editor.split("\n").length, panelOpen: false });
      state.onToggle = () => { state.panelOpen = true; };
      const cu = await start(f.scenario, f);
      const pid = cu.pid;
      const [a, b, c] = f.scenario.steps.filter(step => step.do === "typeInNode").map(step => step.text);
      await cu.click(pid, { index: 2 });
      await cu.pressKey(pid, "cmd+shift+a");
      await cu.typeText(pid, a);
      await cu.pressKey(pid, "enter");
      const rows = [{ kind: "session_open", session_id: "synthetic", vault_root: f.vault, opened_from: "new", provider: "mock" },
        { kind: "llm_request" }, { kind: "llm_response" }];
      await writeFile(f.log, transcript(rows));
      if (mode === "early-stop") {
        state.running = true;
        await cu.state(pid);
        await assert.rejects(cu.click(pid, { index: 8 }), /不属于本轮/);
      } else if (mode === "repeat-focus") {
        state.composerFocused = false;
        await cu.state(pid);
        await cu.click(pid, { index: 7 });
        state.composerFocused = false;
        await assert.rejects(cu.click(pid, { index: 7 }), /不重复聚焦/);
        assert.equal(state.calls.filter(s => s === "7").length, 1);
      } else {
        await cu.typeText(pid, b);
        await cu.pressKey(pid, "enter");
        if (mode === "rewrite") await writeFile(f.log, transcript([{ ...rows[0], modified: true }, ...rows.slice(1), ...rows.slice(1)]));
        await assert.rejects(cu.typeText(pid, c), /前序/);
        assert.ok(!state.calls.includes(c));
      }
      await assert.rejects(cu.close(), InfraError);
      assert.ok(!state.calls.includes("quit") && !state.calls.includes("8"));
    });
  }
});

test("普通轮迟到：前两轮各允许一个匹配的收尾响应，缺失或额外请求不得进入下一轮", async t => {
  for (const fault of ["none", "wrong", "missing", "extra"]) {
    await withReadSample(t, "1304-harness-message-action-row-dec16", async f => {
      const { state, start } = activityHarness();
      const { responses: [reply] } = JSON.parse(await readFile(f.scenario.config.harness.fixture, "utf8"));
      const editor = await readFile(path.join(f.vault, f.scenario.open), "utf8");
      Object.assign(state, { editor, lineCount: editor.split("\n").length, panelOpen: false });
      state.onToggle = () => { state.panelOpen = true; };
      const prompts = f.scenario.steps.filter(s => s.do === "typeInNode").map(s => s.text);
      const cu = await start(f.scenario, f);
      await cu.click(cu.pid, { index: 2 });
      await cu.pressKey(cu.pid, "cmd+shift+a");
      await cu.typeText(cu.pid, prompts[0]);
      await cu.pressKey(cu.pid, "enter");
      const header = { kind: "session_open", session_id: "synthetic", vault_root: f.vault, opened_from: "new", provider: "mock" };
      await writeFile(f.log, transcript([header]));
      for (const prompt of prompts.slice(1)) {
        await writeFile(f.log, transcript([{ kind: "llm_request" }]), { flag: "a" });
        if (fault !== "missing") f.afterLogRead(async () => {
          const rows = [{ kind: "llm_response", text: fault === "wrong" ? "other" : reply.text }];
          if (fault === "extra") rows.push({ kind: "llm_request" });
          await writeFile(f.log, transcript(rows), { flag: "a" });
        });
        if (fault !== "none") {
          await assert.rejects(cu.typeText(cu.pid, prompt), InfraError);
          assert.equal(state.calls.includes(prompt), false);
          await assert.rejects(cu.close(), InfraError);
          return;
        }
        await cu.typeText(cu.pid, prompt);
        await cu.pressKey(cu.pid, "enter");
      }
      assert.equal(state.calls.filter(x => x[0] === "enter").length, 3);
      state.running = true;
      await cu.state(cu.pid);
      state.onStop = () => { state.running = false; };
      await cu.click(cu.pid, { index: 8 });
      await cu.close();
    });
  }
});

test("启动恢复：只读回本轮两个标签，保留激活、双栏及回写判据，不能点击", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  for (const id of ["18-vault-session-restore", "80-pane-session-restore"]) {
    for (const fault of ["none", "business", "foreign", "swapped", "extra"]) await withReadSample(t, id, async f => {
      const { state, start } = activityHarness();
      const { scenario, plan, env, vault } = f;
      const split = plan.restorePanes === 2;
      assert.equal(scenario.seed.registry[0].path, vault);
      const root = path.join(env, "lumir");
      const registry = path.join(root, "vault-registry/acc-a.json");
      const session = path.join(root, "vault-sessions/acc-a.json");
      assert.equal(JSON.parse(await readFile(registry, "utf8")).path, vault);
      const initial = JSON.parse(await readFile(session, "utf8"));
      assert.equal(initial.version, split ? 2 : 1);
      if (split) assert.deepEqual(initial.panes, scenario.seed.sessions["acc-a"].panes);
      else assert.equal(initial.active, "tabs-b.md");
      const name = split ? "tabs-a.md" : "tabs-b.md";
      const editor = await readFile(path.join(vault, name), "utf8");
      Object.assign(state, { editor, vault: path.basename(vault), shot: f.shot, file: name, panelOpen: false });
      const second = await readFile(path.join(vault, "tabs-b.md"), "utf8");
      state.rows = () => ['- [38] AXButton "关闭 tabs-a.md"', '- [39] AXButton "关闭 tabs-b.md"',
        ...(split ? ['- [40] AXSplitter "分隔条"', `- [41] AXTextArea = ${JSON.stringify(second)}`] : []),
        ...(!split && fault === "business" ? ['- [42] AXStaticText = "知识链接"'] : [])];
      const cu = await start(scenario, f);
      for (const key of ["click", "typeText", "pressKey", "focusEditor"]) assert.equal(cu[key], undefined);
      if (fault === "foreign") await writeFile(registry, JSON.stringify({ id: "acc-a", path: path.dirname(vault) }));
      if (fault === "swapped") await writeFile(path.join(vault, "tabs-b.md"), editor + "!");
      if (fault === "extra") await writeFile(session, JSON.stringify({ version: 1, tabs: ["unexpected.md"] }));
      if (fault === "none" || fault === "business") {
        if (fault === "business" && split) {
          initial.panes[1].tabs.unshift(initial.panes[0].tabs.pop());
          await writeFile(session, JSON.stringify(initial, null, 2));
        }
        const result = await f.run(cu);
        assert.equal(result.status, fault === "none" ? "PASS" : "FAIL", JSON.stringify(result.records.filter(r => !r.ok)));
        if (fault === "business") assert.match(result.records.find(r => r.kind === "assert" && !r.ok).label, /空 pane|引导/);
        assert.deepEqual(state.calls, ["quit"]);
      } else {
        await assert.rejects(cu.state(cu.pid), /注册身份|合成笔记|未受审的标签/);
        await assert.rejects(cu.close(), InfraError);
        assert.deepEqual(state.calls, []);
      }
    });
  }
});

// 空面板开合（86）：三次 ⌘⇧A 与单次 ⌥W，用私有目录里的真实布局记录做正反例，
// 并复核 ⌥W 前的 composer 唯一焦点。不接真实窗口、应用、系统输入或默认资料库。
test("空面板开合：三次开合与单次关闭，核对布局记录和 composer 唯一焦点", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  async function open(f, ratio) {
    const { state, start } = activityHarness();
    const { scenario, plan, vault, env, shot } = f;
    assert.equal(plan.emptyPane, "toggle");
    assert.equal(plan.observeOnly, true);
    assert.equal(plan.readOnly, true);
    const editor = await readFile(path.join(vault, scenario.open), "utf8");
    const session = path.join(env, "lumir", "vault-sessions", "acc-a.json");
    await mkdir(path.dirname(session), { recursive: true });
    Object.assign(state, {
      editor, vault: path.basename(vault), file: scenario.open, shot,
      panelOpen: false, composer: "", lineCount: editor.split("\n").length,
    });
    const setPanel = visible => {
      state.panelOpen = visible;
      writeFileSync(session, JSON.stringify({
        version: 2, harness_pane: visible, pane_split_ratio: ratio,
        panes: [{ tabs: [scenario.open], active: scenario.open, pinned: [] }],
      }, null, 2) + "\n");
    };
    state.onToggle = () => setPanel(!state.panelOpen);
    state.onClose = () => setPanel(false);
    state.rows = () => [
      '- [38] AXButton "关闭 tabs-a.md" actions=["AXPress"]',
      ...(state.panelOpen ? ['- [39] AXButton "新会话" actions=["AXPress"]'] : []),
    ];
    const cu = await start(scenario, f);
    for (const key of ["typeText", "focusEditor"]) assert.equal(cu[key], undefined);
    return { state, cu };
  }
  for (const bad of [false, true]) await withReadSample(t, "86-harness-pane-toggle", async f => {
    const { state, cu } = await open(f, bad ? 0.6 : 0.5);
    const result = await f.run(cu);
    expectOriginalVerdict(result, bad ? /默认宽度比/ : null);
    assert.equal(result.records.filter(r => r.kind === "assert").length, 24);
    assert.deepEqual(state.calls, ["2", ...Array(3).fill(["command", "shift", "a"]), ["option", "w"], "quit"]);
  });
  for (const fault of ["initial", "focus", "dirty", "extra"]) await withReadSample(t, "86-harness-pane-toggle", async f => {
    const { state, cu } = await open(f, 0.5);
    if (fault === "initial") {
      await assert.rejects(cu.pressKey(cu.pid, "cmd+shift+a"), InfraError);
      assert.deepEqual(state.calls, []);
      return;
    }
    await cu.click(cu.pid, { index: 2 });
    for (let i = 0; i < 3; i++) await cu.pressKey(cu.pid, "cmd+shift+a");
    if (fault === "focus") state.editorFocused = true;
    if (fault === "dirty") state.composer = "不应代为关闭的草稿";
    if (fault === "extra") await writeFile(path.join(f.env, "lumir/vault-sessions/foreign.json"), "{}");
    await assert.rejects(cu.pressKey(cu.pid, "alt+w"), InfraError);
    await assert.rejects(cu.close(), InfraError);
    assert.deepEqual(state.calls, ["2", ...Array(3).fill(["command", "shift", "a"])]);
  });
});

// 空面板跨库（91）：⌘O 往返切换，复用原始 vaultDestination 的两行形状；B 无编辑器/面板，
// 反例是切回 A 缺空态标记。不接真实窗口、应用、系统输入或默认资料库。
test("空面板跨库：⌘O 往返切换，核对列表两行形状与切回空态标记", async t => {
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (fn, ms, ...args) => schedule(fn, Math.min(ms, 1), ...args));
  async function open(f, bad) {
    const { state, start } = activityHarness();
    const { scenario, plan, vault, shot } = f;
    assert.equal(plan.emptyPane, "return");
    assert.equal(plan.observeOnly, true);
    assert.equal(plan.readOnly, true);
    const first = path.basename(vault);
    const second = path.basename(f.secondVault);
    const file = scenario.fixtures[0];
    const editor = await readFile(path.join(vault, file), "utf8");
    Object.assign(state, {
      vault: first, file, editor, shot, panelOpen: true, composer: "",
      lineCount: editor.split("\n").length, switching: false, crossings: 0,
    });
    state.onOpenList = () => { state.switching = true; };
    state.onSelect = id => {
      if (id === "20") { state.vault = first; state.panelOpen = true; state.noEditor = false; state.editor = editor; state.file = file; }
      else if (id === "21") { state.vault = second; state.panelOpen = false; state.noEditor = true; state.editor = ""; state.file = ""; }
      if (id === "20" || id === "21") { state.crossings++; state.switching = false; }
    };
    state.rows = () => {
      const rows = [];
      if (state.vault === first) rows.push('- [38] AXButton "关闭 tabs-a.md" actions=["AXPress"]');
      if (state.panelOpen && state.vault === first && (!bad || state.crossings === 0)) rows.push('- [40] AXStaticText = "展开或收起"');
      if (state.switching) {
        const inA = state.vault === first;
        const a = '  - [20] AXStaticText "' + first + ' ' + (inA ? '当前 1 个标签 · 现在打开' : '1 个标签 · 刚刚') + '" actions=["AXPress"]';
        const b = '  - [21] AXStaticText "' + second + ' ' + (inA ? '' : '当前 ') + '还没有打开过文件" actions=["AXPress"]';
        rows.push('- [41] AXStaticText = "选择一个目录作为新 vault"');
        rows.push('- [19] AXList "vault" actions=["AXPress"]');
        rows.push.apply(rows, inA ? [a, b] : [b, a]);
        rows.push('  - [22] AXButton "从列表移除 ' + (inA ? second : first) + '" actions=["AXPress"]');
      }
      return rows;
    };
    const cu = await start(scenario, f);
    for (const key of ["typeText", "focusEditor"]) assert.equal(cu[key], undefined);
    return { state, cu };
  }
  for (const bad of [false, true]) await withReadSample(t, "91-harness-pane-restore", async f => {
    const { state, cu } = await open(f, bad);
    const result = await f.run(cu);
    expectOriginalVerdict(result, bad ? /空会话|展开或收起/ : null);
    assert.equal(result.records.filter(r => r.kind === "assert").length, 19);
    assert.deepEqual(state.calls, [["command", "o"], "21", ["command", "o"], "20", "quit"]);
  });
  for (const fault of ["before", "third", "extra", "unread", "stale", "late", "wrong-layout"]) {
    await withReadSample(t, "91-harness-pane-restore", async f => {
      const { state, cu } = await open(f, false);
      const cfg = path.join(f.env, "lumir/config.json");
      const initial = JSON.parse(await readFile(cfg, "utf8"));
      const setVault = root => writeFile(cfg, JSON.stringify({ ...initial, last_vault: root }));
      if (fault === "before") {
        await setVault(f.secondVault);
        await assert.rejects(cu.pressKey(cu.pid, "cmd+o"), InfraError);
        assert.deepEqual(state.calls, []);
        return;
      }
      await cu.pressKey(cu.pid, "cmd+o");
      await cu.state(cu.pid);
      await cu.click(cu.pid, { index: 21 });
      await setVault(fault === "third" ? path.dirname(f.vault) : f.secondVault);
      if (fault === "extra") await writeFile(path.join(f.secondVault, "unknown.md"), "unexpected");
      if (fault === "wrong-layout") {
        await writeFile(path.join(f.env, "lumir/vault-sessions/acc-b.json"), JSON.stringify({
          version: 2, panes: [{ tabs: ["other.md"], active: "other.md" }],
        }));
      }
      if (["third", "extra", "wrong-layout"].includes(fault)) await assert.rejects(cu.state(cu.pid), InfraError);
      else if (fault === "unread") await assert.rejects(cu.pressKey(cu.pid, "cmd+o"), InfraError);
      else {
        await cu.state(cu.pid);
        await cu.pressKey(cu.pid, "cmd+o");
        await cu.state(cu.pid);
        await cu.click(cu.pid, { index: 20 });
        await cu.state(cu.pid);
        if (fault === "late") {
          await setVault(f.vault);
          state.onMenuRead = () => setVault(f.secondVault);
        }
      }
      const before = state.calls.slice();
      await assert.rejects(cu.close(), InfraError);
      assert.deepEqual(state.calls, before);
    });
  }
  await withReadSample(t, "91-harness-pane-restore", async f => {
    const { state, cu } = await open(f, false);
    await cu.pressKey(cu.pid, "cmd+o");
    await cu.state(cu.pid);
    await assert.rejects(cu.click(cu.pid, { index: 22 }), InfraError);
    assert.deepEqual(state.calls, [["command", "o"]]);
    await assert.rejects(cu.close(), InfraError);
    assert.deepEqual(state.calls, [["command", "o"]]);
  });
});
