// runner 侧只读编辑器文档见证探针客户端 + 命令校验的机器测试（零依赖，node:test）。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { sendEditorWitnessCommand, validateEditorWitnessCommand, waitEditorWitnessReady, waitEditorWitnessReport, writeEditorWitnessReport } from "./editor-witness.mjs";

const withEnv = async (fn) => {
  const oldPort = process.env.LUMIR_ACCEPTANCE_PORT;
  const oldResults = process.env.LUMIR_ACCEPTANCE_RESULTS;
  const dir = await mkdtemp(path.join(os.tmpdir(), "lumir-editor-witness-test-"));
  process.env.LUMIR_ACCEPTANCE_PORT = "54323";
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

test("editorWitness 命令校验：id 非空 + 安全字符集 + declaredRoute 闭集合", () => {
  assert.equal(validateEditorWitnessCommand({ id: "w1-delete-r1", declaredRoute: "cgevent" }), null);
  assert.match(validateEditorWitnessCommand(null), /对象/);
  assert.match(validateEditorWitnessCommand({ declaredRoute: "cgevent" }), /id/);
  assert.match(validateEditorWitnessCommand({ id: "", declaredRoute: "cgevent" }), /id/);
  assert.match(validateEditorWitnessCommand({ id: "x", declaredRoute: "nope" }), /declaredRoute/);
  assert.match(validateEditorWitnessCommand({ id: "x" }), /declaredRoute/);
  // 安全字符集：tag 直接拼进报告文件名，路径分隔符 / .. / 点开头都要挡。
  assert.match(validateEditorWitnessCommand({ id: "../escape", declaredRoute: "cgevent" }), /字符集/);
  assert.match(validateEditorWitnessCommand({ id: "a/b", declaredRoute: "cgevent" }), /字符集/);
  assert.match(validateEditorWitnessCommand({ id: "a\\b", declaredRoute: "cgevent" }), /字符集/);
  assert.match(validateEditorWitnessCommand({ id: ".hidden", declaredRoute: "cgevent" }), /字符集/);
  assert.match(validateEditorWitnessCommand({ id: "带空格", declaredRoute: "cgevent" }), /字符集/);
});

test("editorWitness 客户端：ready / command / report 的 HTTP 形状", async () => {
  await withEnv(async () => {
    const calls = [];
    const restore = fakeFetch(async (url, init) => {
      calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body });
      if (String(url).endsWith("/ready")) return new Response(JSON.stringify({ ready: true }), { status: 200 });
      if (String(url).endsWith("/command") && init?.method === "POST") return new Response("{}", { status: 202 });
      if (String(url).includes("/report?id=")) {
        return new Response(JSON.stringify({ id: "w2-type-r1", declaredRoute: "cgevent", doc: "| a | b |\n| --- | --- |\n| Q |\n" }), { status: 200 });
      }
      return new Response("nope", { status: 404 });
    });
    try {
      await waitEditorWitnessReady(1000);
      await sendEditorWitnessCommand({ id: "w2-type-r1", declaredRoute: "cgevent" });
      const report = await waitEditorWitnessReport("w2-type-r1", 1000);
      assert.deepEqual(report, { id: "w2-type-r1", declaredRoute: "cgevent", doc: "| a | b |\n| --- | --- |\n| Q |\n" });
    } finally {
      restore();
    }
    assert.equal(calls[0].method, "GET");
    assert.match(calls[0].url, /\/__lumir-acceptance-editor-witness\/ready$/);
    assert.equal(calls[1].method, "POST");
    assert.deepEqual(JSON.parse(calls[1].body), { id: "w2-type-r1", declaredRoute: "cgevent" });
    assert.match(calls[2].url, /\/report\?id=w2-type-r1$/);
  });
});

test("editorWitness 命令非法时不下发（InfraError 前置）", async () => {
  await withEnv(async () => {
    const restore = fakeFetch(async () => new Response("{}", { status: 202 }));
    try {
      await assert.rejects(() => sendEditorWitnessCommand({ id: "x", declaredRoute: "nope" }), /命令非法/);
    } finally {
      restore();
    }
  });
});

test("editorWitness 报告落隔离 env：<envHome>/lumir/acceptance/editor-witness/<id>.jsonl", async () => {
  await withEnv(async (dir) => {
    const report = { id: "w1-delete-r1", declaredRoute: "press_key", doc: "| a | b |\n| --- | --- |\n|  | d |\n" };
    const file = await writeEditorWitnessReport("w1-delete-r1", report);
    assert.equal(file, path.join(dir, "env", "lumir", "acceptance", "editor-witness", "w1-delete-r1.jsonl"));
    assert.equal(await readFile(file, "utf8"), `${JSON.stringify(report)}\n`);
  });
});
