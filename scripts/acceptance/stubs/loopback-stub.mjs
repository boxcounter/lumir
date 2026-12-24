#!/usr/bin/env node
// scripts/acceptance/stubs/loopback-stub.mjs —— 本机回环 TCP 桩（change add-cron-script-executor-dec22 §7.1）。
//
// 用途：证明脚本任务的网络两档——`net_hosts` 非空时脚本能主动出站、为空时网络关闭——而**不引入任何
// 公网依赖**：脚本只连 127.0.0.1 上这个由 runner 拉起的合成端口。桩只绑回环地址、不转发、不读请求
// 内容，连上就回一行固定文本并关闭；每次连接在日志里落一行 JSONL（`{"kind":"connection"}`）。
//
// 场景侧：front-matter 写 `loopback: true`，fixture / 配置里用 `$loopbackPort` 记号引用端口（与
// `$nextMinute` 同一展开点，见 lib/app.mjs）；断言看脚本写进 vault 的结果文件与本桩日志的连接计数
// （路径 `env:loopback-stub.log.jsonl`）。端口由系统分配（port 0），场景不写死。

import net from "node:net";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export const REPLY = "LOOPBACK-STUB-OK\n";

/** 起桩。`log` 是 JSONL 路径（缺省不落盘）；返回 { port, reset, close }。仅监听 127.0.0.1。 */
export async function startLoopbackStub({ log } = {}) {
  if (log) {
    mkdirSync(path.dirname(log), { recursive: true });
    writeFileSync(log, "");
  }
  const server = net.createServer((socket) => {
    if (log) appendFileSync(log, `${JSON.stringify({ kind: "connection" })}\n`);
    socket.on("error", () => {});
    socket.end(REPLY);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    port: server.address().port,
    reset() {
      if (log) writeFileSync(log, "");
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
