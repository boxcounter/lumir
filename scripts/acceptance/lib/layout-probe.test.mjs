// runner 侧只读布局探针客户端 + 命令校验的机器测试（零依赖，node:test）。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { sendLayoutCommand, validateLayoutCommand, waitLayoutReady, waitLayoutReport, writeLayoutReport } from "./layout-probe.mjs";

const withEnv = async (fn) => {
  const oldPort = process.env.LUMIR_ACCEPTANCE_PORT;
  const oldResults = process.env.LUMIR_ACCEPTANCE_RESULTS;
  const dir = await mkdtemp(path.join(os.tmpdir(), "lumir-layout-test-"));
  process.env.LUMIR_ACCEPTANCE_PORT = "54322";
  process.env.LUMIR_ACCEPTANCE_RESULTS = path.join(dir, "results");
  try {
    return await fn(dir);
  } finally {
    if (oldPort === undefined) delete process.env.LUMIR_ACCEPTANCE_PORT;
    else process.env.LUMIR_ACCEPTANCE_PORT = oldPort;
    if (oldResults === undefined) delete process.env.LUMIR_ACCEPTANCE_RESULTS;
    else process.env.LUMIR_ACCEPTANCE_RESULTS = oldResults;
    await rm(dir, { recursive: true, force: true });
  }
};

const fakeFetch = (handler) => {
  const old = globalThis.fetch;
  globalThis.fetch = handler;
  return () => {
    globalThis.fetch = old;
  };
};

test("layoutProbe 命令校验：id 与正整数 line", () => {
  assert.equal(validateLayoutCommand({ id: "x", line: 2 }), null);
  assert.match(validateLayoutCommand(null), /对象/);
  assert.match(validateLayoutCommand({ line: 2 }), /id/);
  assert.match(validateLayoutCommand({ id: "", line: 2 }), /id/);
  assert.match(validateLayoutCommand({ id: "x", line: 0 }), /line/);
  assert.match(validateLayoutCommand({ id: "x", line: 1.5 }), /line/);
});

test("layoutProbe 客户端：ready / command / report 的 HTTP 形状", async () => {
  await withEnv(async () => {
    const calls = [];
    const restore = fakeFetch(async (url, init) => {
      calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body });
      if (String(url).endsWith("/ready")) return new Response(JSON.stringify({ ready: true }), { status: 200 });
      if (String(url).endsWith("/command") && init?.method === "POST") return new Response("{}", { status: 202 });
      if (String(url).includes("/report?id=")) {
        return new Response(JSON.stringify({ id: "run-layout-1", line: 2, row_count: 3, wrapped: true }), { status: 200 });
      }
      return new Response("nope", { status: 404 });
    });
    try {
      await waitLayoutReady(1000);
      await sendLayoutCommand({ id: "run-layout-1", line: 2 });
      const report = await waitLayoutReport("run-layout-1", 1000);
      assert.deepEqual(report, { id: "run-layout-1", line: 2, row_count: 3, wrapped: true });
    } finally {
      restore();
    }
    assert.equal(calls[0].method, "GET");
    assert.match(calls[0].url, /\/__lumir-acceptance-layout\/ready$/);
    assert.equal(calls[1].method, "POST");
    assert.deepEqual(JSON.parse(calls[1].body), { id: "run-layout-1", line: 2 });
    assert.match(calls[2].url, /\/report\?id=run-layout-1$/);
  });
});

test("layoutProbe 命令非法时不下发（InfraError 前置）", async () => {
  await withEnv(async () => {
    const restore = fakeFetch(async () => new Response("{}", { status: 202 }));
    try {
      await assert.rejects(() => sendLayoutCommand({ id: "x", line: 0 }), /命令非法/);
    } finally {
      restore();
    }
  });
});

test("layoutProbe 报告落隔离 env：<envHome>/lumir/acceptance/layout/<id>.jsonl", async () => {
  await withEnv(async (dir) => {
    const report = { id: "run-layout-1", line: 2, row_count: 3, wrapped: true };
    const file = await writeLayoutReport("run-layout-1", report);
    assert.equal(file, path.join(dir, "env", "lumir", "acceptance", "layout", "run-layout-1.jsonl"));
    assert.equal(await readFile(file, "utf8"), `${JSON.stringify(report)}\n`);
  });
});
