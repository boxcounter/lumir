// 转接接收端的对账自测（node:test，零新增依赖）。真起 Unix 套接字（临时目录），cua 用假对象，
// 不碰真实应用。每条协议纪律都配判红的反例。

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { BUNDLE, DAILY, GUARD_DEPS, TREE, daily, fakeCua, testBuild } from "./relay-fixture.mjs";
import { SYSTEM_UI_TARGETS } from "./relay-guard.mjs";
import { detectToolVersion, startRelayHost } from "./relay-host.mjs";

function connect(socketPath) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(socketPath, () => resolve(sock));
    sock.once("error", reject);
  });
}

function ask(sock) {
  let buf = "";
  let next = 1;
  const pending = new Map();
  sock.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      const p = pending.get(msg.id);
      if (!p) continue;
      pending.delete(msg.id);
      p(msg);
    }
  });
  return (payload) =>
    new Promise((resolve) => {
      const id = next++;
      pending.set(id, resolve);
      sock.write(JSON.stringify({ id, ...payload }) + "\n");
    });
}

async function withHost(fn, { cua = fakeCua(), allowSystemUi, defaultTimeoutMs } = {}) {
  const baseDir = mkdtempSync(path.join(tmpdir(), "lumir-relay-test-"));
  const host = await startRelayHost({ cua, toolVersion: "9.9.9", baseDir, allowSystemUi, defaultTimeoutMs, guardDeps: GUARD_DEPS });
  const sock = await connect(host.socketPath);
  try {
    return await fn({ host, call: ask(sock), cua });
  } finally {
    sock.destroy();
    await host.close();
    rmSync(baseDir, { recursive: true, force: true });
  }
}

test("info 不需要 hello；call 在 hello 之前一律判红", async () => {
  await withHost(async ({ call }) => {
    assert.deepEqual(await call({ kind: "info" }), { id: 1, toolVersion: "9.9.9" });
    const early = await call({ kind: "call", target: "cua", method: "listApps", args: [] });
    assert.match(early.error, /hello 之前不接受任何调用/);
  });
});

test("hello 声明日常版：判红，之后的 call 仍不执行；hello 只发一次", async () => {
  await withHost(async ({ call, host }) => {
    const hello = await call({ kind: "hello", bundlePath: DAILY });
    assert.match(hello.error, /不是验收测试版 id/);
    const run = await call({ kind: "call", target: "cua", method: "listApps", args: [] });
    assert.match(run.error, /hello 之前不接受任何调用/);
    assert.equal(host.stats().calls, 0);
    const good = await call({ kind: "hello", bundlePath: BUNDLE });
    assert.deepEqual(good, { id: 3, ok: true, toolVersion: "9.9.9" });
    const again = await call({ kind: "hello", bundlePath: BUNDLE });
    assert.match(again.error, /hello 只能发一次/);
  });
});

test("hello 之后：顶层只读发现与测试版 getApp 放行；应用 / 窗口对象编码成引用，方法按白名单转发", async () => {
  await withHost(async ({ call, host, cua }) => {
    assert.equal((await call({ kind: "hello", bundlePath: BUNDLE })).ok, true);
    assert.deepEqual((await call({ kind: "call", target: "cua", method: "listApps", args: [] })).value, [daily, testBuild]);
    assert.deepEqual((await call({ kind: "call", target: "cua", method: "getCapabilities", args: [] })).value, { platform: "macos" });
    const got = await call({ kind: "call", target: "cua", method: "getApp", args: ["4242"] });
    assert.deepEqual(got.value, { $ref: "app:1", props: { appHandle: "h1" } });
    const wins = await call({ kind: "call", target: "app:1", method: "getWindows", args: [] });
    assert.deepEqual(wins.value, [
      { windowId: "w1", appName: "Lumir", title: "Lumir", bounds: { x: 0, y: 0, width: 1200, height: 800 }, isOnScreen: true, onCurrentSpace: true },
    ]);
    const win = await call({ kind: "call", target: "app:1", method: "getWindow", args: ["w1"] });
    assert.deepEqual(win.value, { $ref: "win:2", props: { windowId: "w1" } });
    assert.equal((await call({ kind: "call", target: "win:2", method: "getAccessibilityTree", args: [{ details: true }] })).value, TREE);
    assert.deepEqual((await call({ kind: "call", target: "win:2", method: "getScreenshot", args: [] })).value, {
      attachmentId: "a1",
      path: "/tmp/lumir-relay-fake-shot.jpg",
      width: 2,
      height: 2,
    });
    assert.deepEqual((await call({ kind: "call", target: "win:2", method: "invoke", args: ["7"] })).value, { dispatched: true });
    assert.deepEqual((await call({ kind: "call", target: "app:1", method: "pressKey", args: ["a", ["command"]] })).value, { dispatched: true });
    assert.deepEqual(cua.order, [
      "getApp:4242",
      "getWindows",
      "getWindow:w1",
      'tree:{"details":true}',
      "shot",
      "invoke:7",
      "pressKey:a+[\"command\"]",
    ]);
    const stats = host.stats();
    assert.deepEqual([stats.calls, stats.acceptance, stats.denied], [9, 1, 0]);
  });
});

test("闸口：日常版 pid、顶层 / 应用 / 窗口的未放行方法、未知引用、缺方法名，一律判红且不碰真实对象", async () => {
  await withHost(async ({ call, host, cua }) => {
    await call({ kind: "hello", bundlePath: BUNDLE });
    await call({ kind: "call", target: "cua", method: "getApp", args: ["4242"] });
    await call({ kind: "call", target: "app:1", method: "getWindow", args: ["w1"] });
    const orderBefore = cua.order.length;
    const denied = async (request, pattern, name = "RelayGuardError") => {
      const res = await call({ kind: "call", ...request });
      assert.equal(res.error.name, name, JSON.stringify(request));
      assert.match(res.error.message, pattern, JSON.stringify(request));
      assert.equal(res.value, undefined);
    };
    await denied({ target: "cua", method: "getApp", args: ["14051"] }, /不是声明的验收目标/);
    await denied({ target: "cua", method: "launchApp", args: [] }, /未放行的顶层方法 launchApp/);
    await denied({ target: "app:1", method: "launchApp", args: [] }, /未放行的应用方法 launchApp/);
    await denied({ target: "win:2", method: "drag", args: [[0, 0], [1, 1]] }, /未放行的窗口方法 drag/);
    await denied({ target: "app:9", method: "getWindows", args: [] }, /未知对象引用/, "Error");
    await denied({ target: "cua", method: "", args: [] }, /缺方法名/);
    assert.equal(cua.order.length, orderBefore, "被拒的调用不能触达真实对象");
    assert.equal(host.stats().denied, 1);
    assert.equal(host.stats().methodDenied, 2);
    assert.match(host.stats().denials[0].reason, /com\.lumir\.app/);
  });
});

test("系统界面目标只放行读取与点击：按键、打字、设值、滚动一律判红", async () => {
  const NC = SYSTEM_UI_TARGETS.NotificationCenter;
  await withHost(async ({ call, host, cua }) => {
    await call({ kind: "hello", bundlePath: BUNDLE });
    const got = await call({ kind: "call", target: "cua", method: "getApp", args: [NC] });
    assert.equal(got.value.$ref, "app:1");
    const win = await call({ kind: "call", target: "app:1", method: "getWindow", args: ["w1"] });
    assert.equal(win.value.$ref, "win:2");
    for (const [target, method] of [["app:1", "pressKey"], ["app:1", "typeText"], ["win:2", "setValue"], ["win:2", "scroll"]]) {
      const res = await call({ kind: "call", target, method, args: [] });
      assert.equal(res.error.name, "RelayGuardError", target + "." + method);
      assert.match(res.error.message, /未放行的系统界面/);
    }
    assert.equal((await call({ kind: "call", target: "win:2", method: "getAccessibilityTree", args: [{}] })).value, TREE);
    assert.deepEqual((await call({ kind: "call", target: "win:2", method: "invoke", args: ["7"] })).value, { dispatched: true });
    assert.equal(host.stats().methodDenied, 4);
    assert.equal(host.stats().systemUi, 1);
    assert.ok(cua.order.includes("getApp:" + NC));
    const again = await call({ kind: "call", target: "cua", method: "getApp", args: [NC] });
    assert.match(again.value.$ref, /^app:/);
    assert.equal(cua.order.filter((x) => x === "getApp:" + NC).length, 1, "路径选择子的句柄复用，不重复 getApp");
  });
});

test("错误原样带回：错误名与错误文逐字（驱动按错误文判 WINDOW_UNAVAILABLE / WINDOW_CHANGED / 索引失效）", async () => {
  const treeError = Object.assign(new Error("WINDOW_UNAVAILABLE: window closed"), { name: "ToolCallError" });
  await withHost(
    async ({ call }) => {
      await call({ kind: "hello", bundlePath: BUNDLE });
      await call({ kind: "call", target: "cua", method: "getApp", args: ["4242"] });
      await call({ kind: "call", target: "app:1", method: "getWindow", args: ["w1"] });
      const res = await call({ kind: "call", target: "win:2", method: "getAccessibilityTree", args: [{}] });
      assert.deepEqual(res.error, { name: "ToolCallError", message: "WINDOW_UNAVAILABLE: window closed" });
    },
    { cua: fakeCua({ treeError }) },
  );
});

test("串行：两条调用先后到达时逐条执行；未知消息 kind 判红；调用超时判红", async () => {
  const order = [];
  await withHost(
    async ({ call }) => {
      await call({ kind: "hello", bundlePath: BUNDLE });
      const first = call({ kind: "call", target: "cua", method: "getApp", args: ["4242"] });
      const second = call({ kind: "call", target: "app:1", method: "getWindows", args: [] });
      const [a, b] = await Promise.all([first, second]);
      assert.equal(a.value.$ref, "app:1");
      assert.equal(b.value[0].windowId, "w1");
      assert.match((await call({ kind: "nope" })).error, /未知消息 kind/);
    },
    { cua: fakeCua({ order, windowsDelayMs: 40 }) },
  );
  assert.deepEqual(order, ["getApp:4242", "getWindows"]);
  await withHost(
    async ({ call }) => {
      await call({ kind: "hello", bundlePath: BUNDLE });
      await call({ kind: "call", target: "cua", method: "getApp", args: ["4242"] });
      const slow = await call({ kind: "call", target: "app:1", method: "getWindows", args: [] });
      assert.match(slow.error.message, /调用超时（20ms）：app:1\.getWindows/);
    },
    { cua: fakeCua({ windowsDelayMs: 300 }), defaultTimeoutMs: 20 },
  );
});

test("close：套接字目录被清掉，之后连不上", async () => {
  const baseDir = mkdtempSync(path.join(tmpdir(), "lumir-relay-test-"));
  const host = await startRelayHost({ cua: fakeCua(), toolVersion: "9.9.9", baseDir, guardDeps: GUARD_DEPS });
  const sock = await connect(host.socketPath);
  sock.destroy();
  await host.close();
  await assert.rejects(() => connect(host.socketPath));
  rmSync(baseDir, { recursive: true, force: true });
});

test("工具版本：读正在运行的 DSH 应用；读不到就报错，不编版本号", async () => {
  const dsh = { id: "com.deepseek.dsh", identity: "/Applications/DeepSeek Harness.app", pid: 1, isRunning: true };
  assert.equal(await detectToolVersion({ listApps: async () => [dsh] }, () => "0.4.0-rc.1"), "0.4.0-rc.1");
  await assert.rejects(() => detectToolVersion({ listApps: async () => [] }, () => "0.4.0-rc.1"), /找不到正在运行的 DeepSeek Harness/);
  await assert.rejects(() => detectToolVersion({ listApps: async () => [dsh] }, () => null), /读不到/);
});
