// 转接接收端（会话侧）：在持有 cua 的会话程序里起一个本机 Unix 套接字服务，接执行器侧
// relay-bin.mjs 转来的「程序」并交给 cua 执行。执行器、场景、判据都在另一侧，这里只做三件事：
// 核对目标（relay-guard.mjs 的闸口）、按到达顺序逐条执行、把结果（文本 + 截图）原路送回。
//
// 协议（行分隔 JSON，一问一答）：
//   { id, kind: "hello", bundlePath }  → { id, ok: true, toolVersion } | { id, error }
//   { id, kind: "info" }               → { id, toolVersion }
//   { id, kind: "run", code, description, timeoutMs } → { id, texts, images } | { id, error }
// hello 之前不执行任何程序；hello 只发一次。
//
// 纪律：
//   - 串行：cua 的快照是「最后一次显式读树」才有效，并发执行两条程序会互相作废快照；
//   - 套接字放在 mkdtemp 的 0700 目录里（别的本地用户连不上），close() 时连目录一起删；
//   - 工具版本读正在运行的 DSH 应用的 Info.plist（与 `dsh --version` 同源），读不到就报错，不编版本号。

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { createGuardedCua, createTargetGuard } from "./relay-guard.mjs";

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const MIME_BY_EXT = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

function mimeOf(file) {
  return MIME_BY_EXT[path.extname(file).toLowerCase()] ?? "image/png";
}

/** 读 plist 里的一个字符串键（plutil 认二进制 plist）。读不到返回 null。 */
export function readPlistString(plist, key, run = execFileSync) {
  try {
    const out = String(run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plist], { encoding: "utf8" })).trim();
    return out === "" ? null : out;
  } catch {
    return null;
  }
}

/** 工具版本 = 正在运行的 DSH 应用（com.deepseek.dsh）的 CFBundleShortVersionString。 */
export async function detectToolVersion(cua, read = readPlistString) {
  const apps = await cua.listApps();
  const dsh = apps.find((a) => a.id === "com.deepseek.dsh" && a.isRunning !== false && typeof a.identity === "string");
  if (!dsh) throw new Error("转接接收端：找不到正在运行的 DeepSeek Harness（com.deepseek.dsh），读不到工具版本");
  const version = read(path.join(dsh.identity, "Contents", "Info.plist"), "CFBundleShortVersionString");
  if (version === null) throw new Error(`转接接收端：读不到 ${dsh.identity} 的 CFBundleShortVersionString`);
  return version;
}

function withTimeout(promise, ms, label) {
  // 超时先赢时，程序自己的拒绝要有人接，否则变成 unhandled rejection。
  promise.catch(() => {});
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`转接接收端：程序超时（${ms}ms）：${label || "(无描述)"}`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function isImage(value) {
  return value !== null && typeof value === "object" && typeof value.path === "string" && typeof value.width === "number";
}

/**
 * 起接收端。
 *
 * @param {object} deps
 * @param {object} deps.cua 会话里的 cua 对象
 * @param {string} [deps.toolVersion] 缺省读正在运行的 DSH 应用
 * @param {boolean} [deps.allowSystemUi] 是否放行系统界面进程（通知中心 / 菜单栏宿主）
 * @param {number} [deps.defaultTimeoutMs] 程序没带 timeoutMs 时的上限
 * @param {object} [deps.guardDeps] 闸口的可注入依赖（单测用：readBundleId / readProcessPath / realpath）
 */
export async function startRelayHost({
  cua,
  toolVersion,
  allowSystemUi = true,
  defaultTimeoutMs = 60_000,
  baseDir = tmpdir(),
  guardDeps = {},
}) {
  const version = toolVersion ?? (await detectToolVersion(cua));
  const dir = mkdtempSync(path.join(baseDir, "lumir-relay-"));
  const socketPath = path.join(dir, "relay.sock");
  const contexts = new Set();
  const guards = [];
  let chain = Promise.resolve();
  let programs = 0;

  const send = (ctx, payload) => {
    if (ctx.socket.writable) ctx.socket.write(JSON.stringify(payload) + "\n");
  };

  async function runProgram(ctx, msg) {
    const texts = [];
    const shots = [];
    const sink = (...values) => {
      for (const value of values) {
        if (typeof value === "string") texts.push(value);
        else if (isImage(value)) shots.push(value);
        else texts.push(String(value));
      }
    };
    const guarded = createGuardedCua({ cua, guard: ctx.guard });
    programs += 1;
    await withTimeout(
      new AsyncFunction("cua", "inspect", msg.code)(guarded, sink),
      typeof msg.timeoutMs === "number" && msg.timeoutMs > 0 ? msg.timeoutMs : defaultTimeoutMs,
      msg.description,
    );
    const images = [];
    for (const shot of shots) {
      const bytes = await readFile(shot.path);
      images.push({ type: "image", data: bytes.toString("base64"), mimeType: mimeOf(shot.path) });
    }
    return { texts, images };
  }

  async function handle(ctx, msg) {
    const id = msg.id;
    if (msg.kind === "hello") {
      if (ctx.guard) return send(ctx, { id, error: "转接接收端：hello 只能发一次" });
      try {
        ctx.guard = createTargetGuard({ cua, declaredBundlePath: msg.bundlePath, allowSystemUi, ...guardDeps });
        guards.push(ctx.guard);
        return send(ctx, { id, ok: true, toolVersion: version });
      } catch (e) {
        return send(ctx, { id, error: String(e?.message ?? e) });
      }
    }
    if (msg.kind === "info") return send(ctx, { id, toolVersion: version });
    if (msg.kind === "run") {
      if (!ctx.guard) return send(ctx, { id, error: "转接接收端：hello 之前不执行任何程序" });
      try {
        const result = await runProgram(ctx, msg);
        return send(ctx, { id, ...result });
      } catch (e) {
        return send(ctx, { id, error: String(e?.message ?? e) });
      }
    }
    return send(ctx, { id, error: `转接接收端：未知消息 kind ${JSON.stringify(msg.kind)}` });
  }

  const server = net.createServer((socket) => {
    const ctx = { socket, guard: null };
    contexts.add(ctx);
    socket.on("close", () => contexts.delete(ctx));
    socket.on("error", () => {});
    let buf = "";
    socket.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue; // 非协议帧，丢弃
        }
        chain = chain.then(() => handle(ctx, msg)).catch(() => {});
      }
    });
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, resolve);
  });

  return {
    socketPath,
    toolVersion: version,
    stats() {
      return {
        programs,
        acceptance: guards.reduce((n, g) => n + g.stats.acceptance, 0),
        systemUi: guards.reduce((n, g) => n + g.stats.systemUi, 0),
        denied: guards.reduce((n, g) => n + g.stats.denied, 0),
        denials: guards.flatMap((g) => g.stats.denials),
      };
    },
    async close() {
      for (const ctx of contexts) ctx.socket.destroy();
      await new Promise((resolve) => server.close(resolve));
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
