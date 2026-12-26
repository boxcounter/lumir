import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { admitSession, withSessionRegistration } from "./session-admission.mjs";
import { inspectSessionAcceptance } from "../session.mjs";
import { INSTALLED_APP_PATH } from "./installed-app.mjs";

// 只使用模拟宿主与互斥原语。驱动必须交出保存日志，不能直接宣告“已保存”。
function example() {
  const events = [];
  const record = (event) => events.push(event);
  const instance = { pid: 441, kind: "bundle", startedAt: 1_700_000_000_000,
    cmd: `${INSTALLED_APP_PATH}/Contents/MacOS/lumir` };
  const state = { instances: [instance], idle: true, allowed: true,
    log: "s0:g0:idle", update: "s1:g1:running s2:g1:ok" };
  const registry = {
    registerActiveRunner() { events.push("register"); },
    unregisterActiveRunner() { events.push("unregister"); return true; },
    assertNoActivePause() { events.push("available"); },
    acquirePauseLock() { events.push("lock"); },
    assertPauseExclusive() { if (!state.allowed) throw Error("locked"); },
    releasePauseLock() { events.push("unlock"); return true; },
  };
  const identity = { productId: "test", readBundleId: () => "test", realpath: x => x };
  const installed = {
    assertReady: async () => state.idle,
    listInstances: async () => state.instances,
    async activate(pid) { assert.equal(pid, 441); events.push("activate"); },
    async readState() { return `- [7] AXStaticText = "save-all-log ${state.log}"`; },
    async triggerSaveAll() { events.push("save"); state.log += ` ${state.update}`; },
    async pressKey(pid, key) { assert.equal(pid, 441); events.push(key); state.instances = []; },
  };
  const driver = { installed, async ready() { events.push("preflight"); assert.equal(state.instances.length, 0); } };
  const verify = async () => { if (state.drift) throw Error("fixture changed"); };
  const run = (pauseInstalled = true) => withSessionRegistration(pauseInstalled,
    () => admitSession({ driver, pauseInstalled, verify, record }, registry, identity), registry);
  return { state, driver, installed, registry, run, events, calls: () => events.filter(x => typeof x === "string") };
}

test("独占会话：当前一代保存成功才正常退出，解锁并再次预检", async () => {
  const e = example();
  await e.run();
  assert.deepEqual(e.calls(), ["register", "available", "lock", "activate", "save", "activate", "cmd+q", "unlock", "preflight", "unregister"]);
  assert.equal(e.events.find(v => v.operation === "pause-end").state, "closed");
});

test("已无安装版不拉起；未请求暂停时不触碰安装版；路径失效没有界面副作用", async () => {
  const e = example(); e.state.instances = [];
  await e.run();
  assert.deepEqual(e.calls(), ["register", "available", "lock", "unlock", "preflight", "unregister"]);
  const off = example();
  await assert.rejects(off.run(false));
  assert.deepEqual(off.calls(), ["register", "available", "preflight", "unregister"]);
  const drift = example(); drift.state.drift = true;
  await assert.rejects(drift.run(), /fixture changed/);
  assert.deepEqual(drift.calls(), ["register", "available", "unregister"]);
});

test("身份、互斥或用户活动不满足即中止，启用请求并不授予能力", async () => {
  for (const patch of [{ idle: false }, { allowed: false }, { instances: [{ kind: "dev" }] }]) {
    const e = example(); Object.assign(e.state, patch);
    await assert.rejects(e.run(), /暂停失败/);
    assert.deepEqual(e.calls(), ["register", "available", "lock", "unlock", "unregister"]);
  }
  const missing = example(); delete missing.installed.readState;
  await assert.rejects(missing.run(), /readState/);
  assert.ok(!missing.calls().includes("activate"));
});

test("与命令行相同：不能用旧回执、并发、跨代或失败状态冒充本次保存", async () => {
  for (const update of ["s1:g1:ok", "s1:g1:running s2:g1:failed", "s1:g1:running s2:g2:ok",
    "s1:g1:running s2:g1:busy s3:g1:ok", "broken"]) {
    const e = example(); e.state.update = update;
    await assert.rejects(e.run(), /暂停失败/);
    assert.deepEqual(e.calls(), ["register", "available", "lock", "activate", "save", "unlock", "unregister"]);
  }
});

test("激活后换进程、保存后接管或错误带用户文本时不发退出且不留正文", async () => {
  for (const change of ["process", "user", "error"]) {
    const e = example();
    if (change === "process") e.installed.activate = async () => { e.state.instances[0].startedAt += 5000; };
    if (change === "user") e.installed.triggerSaveAll = async () => { e.state.idle = false; };
    if (change === "error") e.installed.readState = async () => { throw Error("PRIVATE_SAMPLE"); };
    await assert.rejects(e.run(), error => !error.message.includes("PRIVATE_SAMPLE"));
    assert.ok(!e.calls().includes("cmd+q"));
    assert.ok(!JSON.stringify(e.events).includes("PRIVATE_SAMPLE"));
  }
});

test("未提供暂停能力时显式记为跳过；不能将请求当作退出", async () => {
  const e = example();
  delete e.driver.installed;
  e.state.instances = [];
  await e.run();
  assert.ok(e.events.some(v => v.phase === "skipped-no-port"));
  assert.ok(!e.calls().includes("activate"));
  const mixed = example();
  mixed.state.instances.push({ kind: "dev", pid: 442 });
  await assert.rejects(mixed.run(), /暂停失败/);
  assert.deepEqual(mixed.calls(), ["register", "available", "lock", "unlock", "unregister"]);
});

test("持久会话并发禁止覆盖自己的登记；清理丢锁不能通过", async () => {
  const e = example();
  await withSessionRegistration(false, () => assert.rejects(e.run(), /已有验收/), e.registry);
  assert.deepEqual(e.calls(), ["register", "available", "unregister"]);
  e.registry.releasePauseLock = () => false;
  await assert.rejects(e.run(), /换主/);
  assert.equal(e.calls().at(-1), "unregister");
});

test("接手检查：锁屏仍能查构建与磁盘，不要把普通系统许可当应用授权", async (t) => {
  const temp = await mkdtemp(path.join(tmpdir(), "precheck-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const evidenceRoot = path.join(await realpath(temp), ".local/acceptance");
  await mkdir(evidenceRoot, { recursive: true });
  let launched = false;
  const driver = { driver: "test-session", toolVersion: "unit", ready() { throw Error("锁屏"); }, connect() { launched = true; } };
  const result = await inspectSessionAcceptance({ driver, id: "07c-external-reload", evidenceRoot });
  assert.equal(result.status, "BLOCKED");
  assert.deepEqual(result.checks.map(c => c.stage), ["desktop", "storage", "bundle"]);
  assert.match(result.checks[0].message, /锁屏/);
  assert.equal(result.checks[2].ok, false);
  assert.equal(result.appAccess, "unconfirmed");
  assert.equal(launched, false);
  assert.deepEqual(await readdir(evidenceRoot), []);
});

test("接手检查：宿主可用与安装版共存未认证分开报告，不为探路打开窗口", async (t) => {
  const temp = await mkdtemp(path.join(tmpdir(), "precheck-session-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const evidenceRoot = path.join(await realpath(temp), ".local/acceptance");
  await mkdir(evidenceRoot, { recursive: true });
  for (const locked of [false, true]) {
    const calls = [];
    const driver = { driver: "test-session", toolVersion: "unit",
      checkCapabilities() { calls.push("caps"); if (locked) throw Error("锁屏"); },
      ready() { calls.push("ready"); throw Error("不能与安装版共存"); },
      connect() { assert.fail("不应启动"); },
    };
    const result = await inspectSessionAcceptance({ driver, id: "252-harness-activity-presence", evidenceRoot });
    assert.equal(result.status, "BLOCKED");
    assert.deepEqual(calls, locked ? ["caps"] : ["caps", "ready"]);
    assert.equal(result.checks[0].ok, !locked);
    assert.equal(result.checks[0].stage, "desktop");
    assert.match(result.historicalNote, /历史对照.*不授予本次资格/);
    assert.equal(result.checks.at(-2).stage, "storage");
    assert.equal(result.checks.at(-1).stage, "bundle");
    if (!locked) assert.deepEqual(result.checks[1], { stage: "instances", ok: false, message: "不能与安装版共存" });
    assert.equal(result.appAccess, "unconfirmed");
    assert.deepEqual(await readdir(evidenceRoot), []);
  }
});
