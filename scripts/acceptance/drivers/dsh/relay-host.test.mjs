// 转接接收端的对账自测（node:test，零新增依赖）。真起 Unix 套接字（临时目录），假 cua / 假截图文件，
// 不碰真实应用。每条协议纪律都配判红的反例。

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { detectToolVersion, startRelayHost } from "./relay-host.mjs";

const BUNDLE = "/private/tmp/lumir-acceptance/Lumir.app";
const DAILY = "/Applications/Lumir.app";

function fakeCua({ order = [] } = {}) {
  const apps = [
    { id: "com.lumir.app", identity: DAILY, pid: 14051, isRunning: true, displayName: "Lumir" },
    { id: "com.lumir.app.acceptance", identity: BUNDLE, pid: 4242, isRunning: true, displayName: "Lumir" },
  ];
  return {
    order,
    listApps: async () => apps,
    getApp: async (selector) => {
      order.push("getApp:" + selector);
      return { appHandle: "handle:" + selector };
    },
  };
}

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

const GUARD_DEPS = {
  readBundleInfo: (appPath) => ({ bundleId: appPath === BUNDLE ? "com.lumir.app.acceptance" : "com.lumir.app", executable: "lumir" }),
  readProcessPath: () => null,
  realpath: (p) => p,
};

async function withHost(fn, { cua = fakeCua(), allowSystemUi } = {}) {
  const baseDir = mkdtempSync(path.join(tmpdir(), "lumir-relay-test-"));
  const host = await startRelayHost({ cua, toolVersion: "9.9.9", baseDir, allowSystemUi, guardDeps: GUARD_DEPS });
  const sock = await connect(host.socketPath);
  try {
    return await fn({ host, call: ask(sock), cua });
  } finally {
    sock.destroy();
    await host.close();
    rmSync(baseDir, { recursive: true, force: true });
  }
}

test("info 不需要 hello；run 在 hello 之前一律判红", async () => {
  await withHost(async ({ call }) => {
    assert.deepEqual(await call({ kind: "info" }), { id: 1, toolVersion: "9.9.9" });
    const early = await call({ kind: "run", code: 'inspect("不该执行")', description: "early" });
    assert.match(early.error, /hello 之前不执行任何程序/);
    assert.equal(early.texts, undefined);
  });
});

test("hello 声明日常版：判红，之后的 run 仍不执行；hello 只发一次", async () => {
  await withHost(async ({ call, host }) => {
    const hello = await call({ kind: "hello", bundlePath: DAILY });
    assert.match(hello.error, /不是验收测试版 id/);
    const run = await call({ kind: "run", code: 'inspect("不该执行")', description: "after-bad-hello" });
    assert.match(run.error, /hello 之前不执行任何程序/);
    assert.equal(host.stats().programs, 0);
    const good = await call({ kind: "hello", bundlePath: BUNDLE });
    assert.deepEqual(good, { id: 3, ok: true, toolVersion: "9.9.9" });
    const again = await call({ kind: "hello", bundlePath: BUNDLE });
    assert.match(again.error, /hello 只能发一次/);
  });
});

test("hello 之后：放行测试版 pid 的程序，文本原样回送；指向日常版的程序判红且不调 cua", async () => {
  await withHost(async ({ call, host, cua }) => {
    assert.equal((await call({ kind: "hello", bundlePath: BUNDLE })).ok, true);
    const ok = await call({
      kind: "run",
      description: "state",
      code: 'const app = await cua.getApp("4242"); const apps = await cua.listApps(); inspect(JSON.stringify({ h: app.appHandle, n: apps.length }));',
    });
    assert.deepEqual(ok.texts, [JSON.stringify({ h: "handle:4242", n: 2 })]);
    assert.deepEqual(ok.images, []);
    const bad = await call({ kind: "run", description: "daily", code: 'await cua.getApp("14051"); inspect("不该到这")' });
    assert.match(bad.error, /转接闸口拒绝/);
    assert.deepEqual(cua.order, ["getApp:4242"]);
    const stats = host.stats();
    assert.deepEqual([stats.programs, stats.acceptance, stats.denied], [2, 1, 1]);
    assert.match(stats.denials[0].reason, /com\.lumir\.app/);
  });
});

test("截图按扩展名回 mimeType 与 base64；未知消息 kind 判红；程序抛错原样回错误", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-relay-shot-"));
  const png = path.join(dir, "shot.png");
  writeFileSync(png, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  try {
    await withHost(async ({ call }) => {
      await call({ kind: "hello", bundlePath: BUNDLE });
      const res = await call({
        kind: "run",
        description: "shot",
        code: `inspect(JSON.stringify({ ok: true }), { path: ${JSON.stringify(png)}, width: 2, height: 2, attachmentId: "a" });`,
      });
      assert.equal(res.texts.length, 1);
      assert.deepEqual(res.images.map((i) => i.mimeType), ["image/png"]);
      assert.equal(res.images[0].data, readFileSync(png).toString("base64"));
      assert.match((await call({ kind: "nope" })).error, /未知消息 kind/);
      const boom = await call({ kind: "run", description: "boom", code: 'throw new Error("程序自己抛的")' });
      assert.equal(boom.error, "程序自己抛的");
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("串行：两条程序先后到达时逐条执行（并发会互相作废快照）", async () => {
  const order = [];
  await withHost(
    async ({ call }) => {
      await call({ kind: "hello", bundlePath: BUNDLE });
      const first = call({ kind: "run", description: "first", code: 'await new Promise((r) => setTimeout(r, 40)); await cua.getApp("4242"); inspect("first")' });
      const second = call({ kind: "run", description: "second", code: 'await cua.getApp("4242"); inspect("second")' });
      const [a, b] = await Promise.all([first, second]);
      assert.deepEqual([a.texts, b.texts], [["first"], ["second"]]);
    },
    { cua: fakeCua({ order }) },
  );
  assert.deepEqual(order, ["getApp:4242", "getApp:4242"]);
});

test("程序超时判红（超时的程序迟到 inspect 不回送）", async () => {
  await withHost(async ({ call }) => {
    await call({ kind: "hello", bundlePath: BUNDLE });
    const res = await call({ kind: "run", description: "slow", timeoutMs: 20, code: 'await new Promise((r) => setTimeout(r, 300)); inspect("late")' });
    assert.match(res.error, /程序超时（20ms）：slow/);
    assert.equal(res.texts, undefined);
  });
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
