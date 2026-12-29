// 转接驱动端到端对账（node:test，零新增依赖）：真起接收端（假 cua）+ 真起 relay-bin 子进程（mcp），
// 走完整 MCP 协议（initialize → tools/call）。证明执行器侧的 8 个工具经转接拿到与直连同形的结果，
// 且目标闸口在链路末端真的拦住日常版。

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { BUNDLE, DAILY, GUARD_DEPS, fakeCua } from "./relay-fixture.mjs";
import { startRelayHost } from "./relay-host.mjs";

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), "relay-bin.mjs");

function jsonRpc(child) {
  let buf = "";
  let next = 1;
  const pending = new Map();
  child.stdout.on("data", (d) => {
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
  return (method, params) =>
    new Promise((resolve) => {
      const id = next++;
      pending.set(id, resolve);
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
}

async function withRelay(fn, { bundle = BUNDLE } = {}) {
  const baseDir = mkdtempSync(path.join(tmpdir(), "lumir-rb-"));
  const shotPath = path.join(baseDir, "shot.jpg");
  writeFileSync(shotPath, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  const cua = fakeCua({ shotPath });
  const host = await startRelayHost({ cua, toolVersion: "9.9.9", baseDir, guardDeps: GUARD_DEPS });
  const child = spawn(process.execPath, [BIN, "mcp"], {
    env: { ...process.env, LUMIR_DSH_RELAY_SOCKET: host.socketPath, LUMIR_ACCEPTANCE_BUNDLE: bundle },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d; });
  const rpc = jsonRpc(child);
  const callTool = async (name, args) => (await rpc("tools/call", { name, arguments: args })).result;
  try {
    await rpc("initialize", { protocolVersion: "2024-11-05" });
    return await fn({ host, cua, callTool, child });
  } finally {
    child.stdin.end();
    const exited = new Promise((resolve) => child.on("exit", resolve));
    const grace = setTimeout(() => child.kill("SIGTERM"), 2000);
    await exited;
    clearTimeout(grace);
    await host.close();
    rmSync(baseDir, { recursive: true, force: true });
  }
}

const payloadOf = (result) => JSON.parse(result.content.find((c) => c.type === "text").text);

test("info 子命令：驱动名与工具版本来自接收端", async () => {
  const baseDir = mkdtempSync(path.join(tmpdir(), "lumir-rb-"));
  const host = await startRelayHost({ cua: fakeCua(), toolVersion: "9.9.9", baseDir, guardDeps: GUARD_DEPS });
  const child = spawn(process.execPath, [BIN, "info"], {
    env: { ...process.env, LUMIR_DSH_RELAY_SOCKET: host.socketPath },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  const code = await new Promise((resolve) => child.on("exit", resolve));
  await host.close();
  rmSync(baseDir, { recursive: true, force: true });
  assert.equal(code, 0);
  const info = JSON.parse(out.trim());
  assert.equal(info.driver, "dsh");
  assert.equal(info.toolVersion, "9.9.9");
});

test("声明日常版：relay-bin 启动即退出码 2，不起 MCP server", async () => {
  const baseDir = mkdtempSync(path.join(tmpdir(), "lumir-rb-"));
  const host = await startRelayHost({ cua: fakeCua(), toolVersion: "9.9.9", baseDir, guardDeps: GUARD_DEPS });
  const child = spawn(process.execPath, [BIN, "mcp"], {
    env: { ...process.env, LUMIR_DSH_RELAY_SOCKET: host.socketPath, LUMIR_ACCEPTANCE_BUNDLE: DAILY },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d; });
  const code = await new Promise((resolve) => child.on("exit", resolve));
  await host.close();
  rmSync(baseDir, { recursive: true, force: true });
  assert.equal(code, 2);
  assert.match(stderr, /不是验收测试版 id/);
});

test("8 个工具经转接：list_apps / get_app_state（ax 与 full）/ press_key 拿到与直连同形的结果", async () => {
  await withRelay(async ({ host, cua, callTool }) => {
    const listed = payloadOf(await callTool("list_apps", {}));
    assert.equal(listed.ok, true);
    assert.deepEqual(listed.apps, [
      { pid: 14051, bundle_id: "com.lumir.app", name: "Lumir" },
      { pid: 4242, bundle_id: "com.lumir.app.acceptance", name: "Lumir" },
    ]);
    const ax = await callTool("get_app_state", { pid: 4242, mode: "ax" });
    const axText = ax.content.find((c) => c.type === "text").text;
    assert.match(axText, /# Lumir App State/);
    assert.match(axText, /element_count: 2/);
    assert.match(axText, /AXStaticText.*hello/);
    assert.equal(ax.content.some((c) => c.type === "image"), false);
    const full = await callTool("get_app_state", { pid: 4242, mode: "full" });
    const image = full.content.find((c) => c.type === "image");
    assert.equal(image.mimeType, "image/jpeg");
    assert.equal(image.data, Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64"));
    const pressed = payloadOf(await callTool("press_key", { pid: 4242, keys: "a" }));
    assert.equal(pressed.ok, true);
    assert.deepEqual(cua.order, [
      "getApp:4242",
      "getWindows",
      "getWindow:w1",
      'tree:{"details":true}',
      "getApp:4242",
      "getWindows",
      "getWindow:w1",
      'tree:{"details":true}',
      "shot",
      "getApp:4242",
      "pressKey:a+[]",
    ]);
    assert.equal(host.stats().denied, 0);
  });
});

test("闸口在链路末端：日常版 pid 的 get_app_state 判红，真实对象没被碰", async () => {
  await withRelay(async ({ host, cua, callTool }) => {
    const result = await callTool("get_app_state", { pid: 14051, mode: "ax" });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /转接闸口拒绝/);
    assert.deepEqual(cua.order, []);
    assert.equal(host.stats().denied, 1);
  });
});
