// computer use 能力侧的 MCP stdio 客户端：起 dsh --profile cua-mcp，把程序交给 cua_run_code。
//
// 协议与套件侧 lib/cu.mjs 同形（行分隔的 JSON-RPC）；这里只多两件事：
//   ① 结果解析成 { texts, images }（cua_run_code 用 inspect 带出文本与截图）；
//   ② 失败（含 isError）一律抛 DshError，错误文本原样带出——shim 的上层据此判「动作没发出去」。

import { spawn } from "node:child_process";

export class DshError extends Error {}

export class DshClient {
  #proc;
  #buf = "";
  #nextId = 1;
  #pending = new Map();
  #stderr = [];
  #spawnError = null;

  static async start({ bin, args = ["--profile", "cua-mcp"], env = process.env, cwd } = {}) {
    const client = new DshClient();
    await client.#spawn({ bin, args, env, cwd });
    return client;
  }

  async #spawn({ bin, args, env, cwd }) {
    this.#proc = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"], env, cwd });
    this.#proc.on("error", (e) => {
      this.#spawnError = new DshError("起 computer use 服务失败（" + bin + "）：" + e.message);
      for (const { reject } of this.#pending.values()) reject(this.#spawnError);
      this.#pending.clear();
    });
    this.#proc.stderr.on("data", (d) => this.#stderr.push(d.toString()));
    this.#proc.stdout.on("data", (d) => this.#onData(d.toString()));
    this.#proc.on("exit", (code) => {
      const tail = this.#stderr.join("").slice(-800);
      for (const { reject } of this.#pending.values()) {
        reject(new DshError("computer use 服务退出（code=" + code + "）：" + tail));
      }
      this.#pending.clear();
    });
    await this.#request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "lumir-acceptance-dsh-driver", version: "0" },
    });
    this.#proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }) + "\n");
  }

  #onData(chunk) {
    this.#buf += chunk;
    let idx;
    while ((idx = this.#buf.indexOf("\n")) >= 0) {
      const line = this.#buf.slice(0, idx);
      this.#buf = this.#buf.slice(idx + 1);
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue; // 服务端的裸打印不算协议帧
      }
      const entry = this.#pending.get(msg.id);
      if (!entry) continue;
      this.#pending.delete(msg.id);
      if (msg.error) entry.reject(new DshError("MCP 错误：" + JSON.stringify(msg.error)));
      else entry.resolve(msg.result);
    }
  }

  #request(method, params, timeoutMs = 120_000) {
    if (this.#spawnError) return Promise.reject(this.#spawnError);
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new DshError("MCP " + method + " 超时（" + timeoutMs + "ms）"));
      }, timeoutMs);
      this.#pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.#proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }

  /** 跑一个 cua_run_code 程序；返回 { texts, images }（images 是 MCP image block 数组）。 */
  async runProgram({ code, description }, { timeoutMs = 50_000 } = {}) {
    const res = await this.#request(
      "tools/call",
      { name: "cua_run_code", arguments: { code, description, timeoutMs } },
      timeoutMs + 5_000,
    );
    const blocks = res?.content ?? [];
    const texts = blocks.filter((b) => b.type === "text").map((b) => b.text);
    const images = blocks.filter((b) => b.type === "image");
    if (res?.isError) {
      throw new DshError(texts.join("\n").trim() || "cua_run_code 失败（无文本）");
    }
    return { texts, images };
  }

  stderrTail() {
    return this.#stderr.join("").slice(-800);
  }

  async stop() {
    if (!this.#proc) return;
    const proc = this.#proc;
    this.#proc = null;
    proc.stdin.end();
    const exited = new Promise((resolve) => proc.once("exit", resolve));
    const timer = setTimeout(() => proc.kill("SIGKILL"), 3_000);
    await exited;
    clearTimeout(timer);
  }
}
