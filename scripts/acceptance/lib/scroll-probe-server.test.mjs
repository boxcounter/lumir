// 探针服务端协议自测（node:test，零新增依赖）：ready 握手、snapshot 挂起/回传、id 失配、
// 互斥（同一时刻一个待采样）、超时、页面侧报错、客户端断开、服务端 dispose。
//
// 为什么值得单测：这条协议有超时与互斥两个时序分支，写错时真机窗口里只会表现为「探针超时」，
// 与「驱动没注入」同形——归因成本高，且窗口只有两小时（2026-11-30 11:32–13:25）。
//   node --test scripts/acceptance/lib/scroll-probe-server.test.mjs
import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";

import { createScrollProbeServer } from "./scroll-probe-server.mjs";

const MOUNT = "/__lumir-scroll-probe";

async function withServer(timeoutMs, fn) {
  const probe = createScrollProbeServer({ timeoutMs });
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (!url.pathname.startsWith(`${MOUNT}/`)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    req.url = url.pathname.slice(MOUNT.length) + url.search;
    probe.handle(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}${MOUNT}`;
  try {
    await fn({ probe, base });
  } finally {
    probe.dispose();
    // 客户端 abort / keep-alive 可能留下半开连接；先强制关掉，避免 server.close 等它等到超时。
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function call(base, pathname, init) {
  const response = await fetch(`${base}${pathname}`, { cache: "no-store", ...init });
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : JSON.parse(text) };
}

test("ready 握手：页面驱动未报到前 ready=false，报到后 true", async () => {
  await withServer(200, async ({ base }) => {
    assert.deepEqual((await call(base, "/ready")).body, { ready: false });
    assert.equal((await call(base, "/ready", { method: "POST" })).status, 204);
    assert.deepEqual((await call(base, "/ready")).body, { ready: true });
  });
});

test("无待采样请求时 /request 返回 204", async () => {
  await withServer(200, async ({ base }) => {
    assert.equal((await call(base, "/request")).status, 204);
  });
});

test("snapshot 挂起 → /request 给出 id → /result 回传 sample → snapshot 200", async () => {
  await withServer(1_000, async ({ base }) => {
    const snapshotPromise = call(base, "/snapshot");
    const request = await call(base, "/request");
    assert.equal(request.status, 200);
    assert.match(request.body.id, /^sp-/);
    const sample = { ts: 1, elements: { modeline: { present: true } } };
    assert.equal((await call(base, "/result", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: request.body.id, sample }) })).status, 204);
    const snapshot = await snapshotPromise;
    assert.equal(snapshot.status, 200);
    assert.deepEqual(snapshot.body.sample, sample);
    assert.equal((await call(base, "/request")).status, 204, "回传后待采样清空");
  });
});

test("id 失配对 result 返回 409，且不吞掉真实 snapshot", async () => {
  await withServer(1_000, async ({ base }) => {
    const snapshotPromise = call(base, "/snapshot");
    const { body } = await call(base, "/request");
    const wrong = await call(base, "/result", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "sp-wrong", sample: { ts: 0 } }),
    });
    assert.equal(wrong.status, 409);
    assert.equal((await call(base, "/request")).body.id, body.id, "失配的 result 不影响 pending");
    await call(base, "/result", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: body.id, sample: { ts: 2 } }),
    });
    assert.equal((await snapshotPromise).status, 200);
  });
});

test("同一时刻只允许一个待采样：第二个 snapshot 得 429", async () => {
  await withServer(1_000, async ({ base }) => {
    const first = call(base, "/snapshot");
    const second = await call(base, "/snapshot");
    assert.equal(second.status, 429);
    const { body } = await call(base, "/request");
    await call(base, "/result", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: body.id, sample: { ts: 3 } }),
    });
    assert.equal((await first).status, 200);
  });
});

test("页面侧超时：snapshot 得 504，pending 清空", async () => {
  await withServer(120, async ({ base }) => {
    const snapshot = await call(base, "/snapshot");
    assert.equal(snapshot.status, 504);
    assert.match(snapshot.body.error, /未回传读数/);
    assert.equal((await call(base, "/request")).status, 204);
  });
});

test("页面侧报错：snapshot 得 502，错误原文带出", async () => {
  await withServer(1_000, async ({ base }) => {
    const snapshotPromise = call(base, "/snapshot");
    const { body } = await call(base, "/request");
    await call(base, "/result", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: body.id, error: "collectScrollProbe 炸了" }),
    });
    const snapshot = await snapshotPromise;
    assert.equal(snapshot.status, 502);
    assert.match(snapshot.body.error, /collectScrollProbe 炸了/);
  });
});

test("result 形状错：缺 id → 400；缺 sample → 502", async () => {
  await withServer(1_000, async ({ base }) => {
    assert.equal((await call(base, "/result", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 400);
    const snapshotPromise = call(base, "/snapshot");
    const { body } = await call(base, "/request");
    const bad = await call(base, "/result", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: body.id }),
    });
    assert.equal(bad.status, 204, "页面侧回传本身被接受（204），失败体现在挂起的 snapshot 上");
    assert.equal((await snapshotPromise).status, 502);
  });
});

test("客户端断开 snapshot：pending 清空，不留下悬挂请求", async () => {
  await withServer(1_000, async ({ base }) => {
    const controller = new AbortController();
    const pendingFetch = fetch(`${base}/snapshot`, { signal: controller.signal }).catch(() => null);
    for (let i = 0; i < 50; i += 1) {
      const request = await call(base, "/request");
      if (request.status === 200) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    controller.abort();
    await pendingFetch;
    assert.equal((await call(base, "/request")).status, 204);
  });
});

test("dispose：挂起的 snapshot 得 503，状态清空", async () => {
  const probe = createScrollProbeServer({ timeoutMs: 1_000 });
  const server = http.createServer((req, res) => {
    req.url = req.url?.replace(MOUNT, "") ?? "/";
    probe.handle(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}${MOUNT}`;
  try {
    const snapshotPromise = call(base, "/snapshot");
    await new Promise((resolve) => setTimeout(resolve, 30));
    probe.dispose();
    const snapshot = await snapshotPromise;
    assert.equal(snapshot.status, 503);
    assert.equal(probe.state().pending, null);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
