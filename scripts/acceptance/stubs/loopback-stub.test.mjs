// 回环桩的自测（node:test：不碰外部网络；端口由系统分配）。
import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPLY, startLoopbackStub } from "./loopback-stub.mjs";

function connect(port) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1");
    let data = "";
    socket.on("data", (chunk) => (data += chunk));
    socket.on("end", () => resolve(data));
    socket.on("error", reject);
  });
}

test("回环桩：连上即回固定文本，并逐次落一行连接日志；reset 清零", async () => {
  const log = path.join(mkdtempSync(path.join(os.tmpdir(), "lumir-loopback-")), "l.jsonl");
  const stub = await startLoopbackStub({ log });
  try {
    assert.ok(stub.port > 0);
    assert.equal(await connect(stub.port), REPLY);
    assert.equal(await connect(stub.port), REPLY);
    const lines = readFileSync(log, "utf8").trim().split("\n");
    assert.deepEqual(lines.map((l) => JSON.parse(l).kind), ["connection", "connection"]);
    stub.reset();
    assert.equal(readFileSync(log, "utf8"), "");
  } finally {
    await stub.close();
  }
});

test("回环桩：关闭后端口拒连（反向必红：没有桩时脚本的「连得上」判据必为假）", async () => {
  const stub = await startLoopbackStub();
  const { port } = stub;
  await stub.close();
  await assert.rejects(connect(port));
});
