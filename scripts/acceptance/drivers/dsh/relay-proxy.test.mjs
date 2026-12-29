// 转接代理的对账自测（node:test，零新增依赖）。不碰真实应用。

import assert from "node:assert/strict";
import test from "node:test";

import { createRemote, runProgramRemotely } from "./relay-proxy.mjs";

test("远端代理：方法调用转发、引用还原、属性直读；then / toJSON 不是远端方法", async () => {
  const seen = [];
  const call = async (req) => {
    seen.push(req.target + "." + req.method);
    if (req.method === "getApp") return { value: { $ref: "app:1", props: { appHandle: "h1" } } };
    if (req.method === "getWindows") return { value: [{ windowId: "w1" }, { $ref: "win:2", props: { windowId: "w2" } }] };
    return { value: { ok: true } };
  };
  const { cua } = createRemote({ call });
  const app = await cua.getApp("4242");
  assert.equal(app.appHandle, "h1");
  const wins = await app.getWindows();
  assert.equal(wins[0].windowId, "w1");
  assert.equal(wins[1].windowId, "w2");
  assert.equal(wins[1].$ref, "win:2");
  assert.equal(typeof wins[1].then, "undefined");
  assert.equal(typeof wins[1].toJSON, "undefined");
  assert.deepEqual(seen, ["cua.getApp", "app:1.getWindows"]);
});

test("程序超时后不再向接收端发任何调用（独立评审 P1：迟到动作会与下一步交错）", async () => {
  const seen = [];
  const call = async (req) => {
    seen.push(req.method + ":" + (req.args ?? []).join(","));
    return { value: { $ref: "app:1", props: {} } };
  };
  await assert.rejects(
    () =>
      runProgramRemotely({
        call,
        code: 'await cua.getApp("1"); await new Promise((r) => setTimeout(r, 120)); await cua.getApp("2"); inspect("late");',
        description: "slow",
        timeoutMs: 30,
        readFile: async () => Buffer.alloc(0),
      }),
    /程序超时（30ms）：slow/,
  );
  await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(seen, ["getApp:1"]);
});

test("inspect 的文本与截图分拣：截图按路径回读成 base64", async () => {
  const call = async () => ({ value: { $ref: "app:1", props: {} } });
  const out = await runProgramRemotely({
    call,
    code: 'inspect("text-1", { path: "/tmp/x.png", width: 2, height: 2 }, 42);',
    description: "mix",
    timeoutMs: 1000,
    readFile: async () => Buffer.from([1, 2, 3]),
  });
  assert.deepEqual(out.texts, ["text-1", "42"]);
  assert.deepEqual(out.images, [{ type: "image", data: Buffer.from([1, 2, 3]).toString("base64"), mimeType: "image/png" }]);
});
