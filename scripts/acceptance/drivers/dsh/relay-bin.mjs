#!/usr/bin/env node
// 转接驱动（执行器侧）：<bin> mcp | info。套件与判定层不变；执行器把它当「手」，它把每个
// cua_run_code 程序经本机 Unix 套接字交给持有宿主授权 cua 对象的会话进程执行
// （接收端 relay-host.mjs；目标闸口在接收端那边）。套接字路径由 LUMIR_DSH_RELAY_SOCKET 指定，缺失即失败。
//
// mcp 模式先发 hello 声明本次验收测试版的 .app 路径（执行器经 LUMIR_ACCEPTANCE_BUNDLE 传下来）：
// 接收端核对它是验收测试版（bundle id 以 com.lumir.app.acceptance 开头）才放行后续程序。
import net from "node:net";
import { serve } from "./server.mjs";
import { SURFACES, NO_SURFACE_REASONS, DRIVER_NAME } from "./info.mjs";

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
      if (msg.error) p.reject(new Error(msg.error)); else p.resolve(msg);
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
  const sock = await connect();
  const call = rpc(sock);
  if (mode === "info") {
    const { toolVersion } = await call({ kind: "info" });
    process.stdout.write(JSON.stringify({ driver: DRIVER_NAME, toolVersion, surfaces: [...SURFACES], noSurfaceReasons: { ...NO_SURFACE_REASONS } }) + "\n");
    process.exit(0);
  }
  const hello = await call({ kind: "hello", bundlePath: process.env.LUMIR_ACCEPTANCE_BUNDLE ?? "" });
  if (hello.error) {
    process.stderr.write("转接驱动：接收端不接受声明的验收测试版 — " + hello.error + "\n");
    process.exit(2);
  }
  const server = serve({
    input: process.stdin, output: process.stdout,
    runProgram: async ({ code, description }, { timeoutMs = 50_000 } = {}) => {
      const res = await call({ kind: "run", code, description, timeoutMs });
      return { texts: res.texts, images: res.images };
    },
  });
  const shutdown = () => { server.close(); sock.end(); process.exit(0); };
  process.stdin.on("end", shutdown); process.stdin.on("close", shutdown);
  process.on("SIGTERM", shutdown); process.on("SIGINT", shutdown);
}
main().catch((e) => { process.stderr.write("转接驱动启动失败：" + (e?.message ?? String(e)) + "\n"); process.exit(2); });
