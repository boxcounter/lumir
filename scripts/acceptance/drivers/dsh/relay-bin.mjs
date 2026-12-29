#!/usr/bin/env node
// 转接驱动（执行器侧）：<bin> mcp | info。套件与判定层不变；执行器把它当「手」，它把驱动动作程序
// 放在本进程跑，程序里对 cua 的每次调用经本机 Unix 套接字交给持有宿主授权 cua 对象的会话进程
// （接收端 relay-host.mjs；目标闸口与原语白名单在接收端那边）。套接字路径由 LUMIR_DSH_RELAY_SOCKET 指定。
//
// mcp 模式先发 hello 声明本次被测目标：打包 flavour 是 LUMIR_ACCEPTANCE_BUNDLE 指向的 .app；
// dev flavour（该变量未设）是本仓库的 src-tauri/target/debug/lumir。接收端核对声明才接受后续调用。
import { readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { SURFACES, NO_SURFACE_REASONS, DRIVER_NAME } from "./info.mjs";
import { runProgramRemotely } from "./relay-proxy.mjs";
import { serve } from "./server.mjs";

const socketPath = process.env.LUMIR_DSH_RELAY_SOCKET;
if (!socketPath) { process.stderr.write("缺少 LUMIR_DSH_RELAY_SOCKET\n"); process.exit(2); }

function connect() {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(socketPath, () => resolve(sock));
    sock.once("error", reject);
  });
}

function rpc(sock) {
  let buf = ""; let next = 1; const pending = new Map();
  sock.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line); const p = pending.get(msg.id);
      if (!p) continue; pending.delete(msg.id);
      if (msg.error) {
        // 接收端原样带回错误名与错误文（驱动按错误文判 WINDOW_UNAVAILABLE / WINDOW_CHANGED / 索引失效）。
        const text = typeof msg.error === "string" ? msg.error : msg.error.message;
        const err = new Error(text ?? "转接接收端报错");
        if (typeof msg.error === "object" && msg.error.name) err.name = msg.error.name;
        p.reject(err);
      } else p.resolve(msg);
    }
  });
  sock.on("close", () => { for (const { reject } of pending.values()) reject(new Error("转接连接已断开")); pending.clear(); });
  return (payload) => new Promise((resolve, reject) => {
    const id = next++; pending.set(id, { resolve, reject });
    sock.write(JSON.stringify({ id, ...payload }) + "\n");
  });
}

async function main() {
  const mode = process.argv[2];
  if (mode !== "mcp" && mode !== "info") { process.stderr.write("用法：<bin> mcp | info\n"); process.exit(2); }
  // 收尾要在握手之前就挂上：执行器可能在本进程还没连上接收端时就已经关了 stdin（并发负载下实测过），
  // 那时再等 `end` 就永远等不到，进程会一直挂着。
  let sock = null;
  let server = null;
  let done = false;
  const shutdown = () => {
    if (done) return;
    done = true;
    try { server?.close(); } catch { /* 还没起 server */ }
    sock?.end();
    process.exit(0);
  };
  process.stdin.on("end", shutdown);
  process.stdin.on("close", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  sock = await connect();
  const call = rpc(sock);
  if (mode === "info") {
    const { toolVersion } = await call({ kind: "info" });
    process.stdout.write(JSON.stringify({ driver: DRIVER_NAME, toolVersion, surfaces: [...SURFACES], noSurfaceReasons: { ...NO_SURFACE_REASONS } }) + "\n");
    process.exit(0);
  }
  const bundlePath = process.env.LUMIR_ACCEPTANCE_BUNDLE ?? "";
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
  const hello = await call({
    kind: "hello",
    bundlePath,
    devBinary: bundlePath === "" ? path.join(repoRoot, "src-tauri", "target", "debug", "lumir") : null,
  });
  if (hello.error) {
    process.stderr.write("转接驱动：接收端不接受声明的验收目标 — " + hello.error + "\n");
    process.exit(2);
  }
  server = serve({
    input: process.stdin, output: process.stdout,
    runProgram: ({ code, description }, { timeoutMs = 50_000 } = {}) =>
      runProgramRemotely({ call, code, description, timeoutMs, readFile }),
  });
  if (process.stdin.readableEnded || process.stdin.destroyed) shutdown();
}
main().catch((e) => { process.stderr.write("转接驱动启动失败：" + (e?.message ?? String(e)) + "\n"); process.exit(2); });
