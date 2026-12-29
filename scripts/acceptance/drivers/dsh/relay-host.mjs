// 转接接收端（会话侧）：在持有 cua 的会话程序里起一个本机 Unix 套接字服务，把会话的 cua 对象
// 按**原语操作**开放给执行器侧的转接驱动（relay-bin.mjs）。
//
// 为什么只开放原语、不执行驱动发来的程序代码：会话的运行时禁止从字符串生成代码（`new Function` 不可用），
// 让会话执行外部代码本身也不该是转接的形态。驱动自己的动作程序（programs.mjs）照旧在执行器侧进程里跑，
// 其中对 cua / app / window 的每次方法调用经套接字转成一次 `call`，由这里在真实对象上执行。
//
// 协议（行分隔 JSON，一问一答）：
//   { id, kind: "hello", bundlePath, devBinary } → { id, ok: true, toolVersion } | { id, error }
//   { id, kind: "info" }                         → { id, toolVersion }
//   { id, kind: "call", target, method, args }   → { id, value } | { id, error: { name, message } }
//     target 是 "cua"（顶层）或对象引用 "app:N" / "win:N"；value 里的应用 / 窗口对象编码成
//     { $ref, props }，其余按 JSON 原样。hello 之前不接受 call；hello 只发一次；调用逐条串行。
//
// 纪律：
//   - 目标闸口（relay-guard.mjs）：顶层只放行 getApp 与只读发现；应用 / 窗口对象只放行驱动 8 个工具
//     用到的方法（见 APP_METHODS / WINDOW_METHODS），其余一律拒绝；
//   - 套接字放在 mkdtemp 的 0700 目录里（别的本地用户连不上），close() 时连目录一起删；
//   - 工具版本读正在运行的 DSH 应用的 Info.plist（与 `dsh --version` 同源），读不到就报错，不编版本号。

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { RelayGuardError, createGuardedCua, createTargetGuard } from "./relay-guard.mjs";

/** 顶层放行的方法（getApp 由闸口核目标；其余是只读发现）。 */
export const CUA_METHODS = Object.freeze(["getApp", "listApps", "findApps", "getState", "getCapabilities"]);
/** 应用对象放行的方法（驱动 8 个工具用到的）。 */
export const APP_METHODS = Object.freeze(["getWindows", "getWindow", "pressKey", "typeText"]);
/** 窗口对象放行的方法。 */
export const WINDOW_METHODS = Object.freeze([
  "getAccessibilityTree",
  "getScreenshot",
  "invoke",
  "performAction",
  "setValue",
  "click",
  "scroll",
  "listActions",
]);
/** 系统界面目标（通知中心 / 菜单栏宿主）只放行读取与点击：批准口径是「读通知链路 + 点通知条目与时钟项」， */
/** 不打字、不设值、不按键（独立评审 P2）。 */
export const SYSTEM_UI_APP_METHODS = Object.freeze(["getWindows", "getWindow"]);
export const SYSTEM_UI_WINDOW_METHODS = Object.freeze([
  "getAccessibilityTree",
  "getScreenshot",
  "invoke",
  "performAction",
  "click",
  "listActions",
]);

const KIND_LABEL = { app: "应用", win: "窗口", systemUiApp: "系统界面应用", systemUiWin: "系统界面窗口" };

/**
 * 按路径选中的应用句柄（系统界面进程）——**模块级**：DSH 对同一进程的第二次 `getApp(路径)` 报 STALE_APP
 * （「这条连接已持有该进程的句柄」），句柄丢了就再也取不回来，所以同一会话里多次起接收端必须共用这一份。
 * 跑批之间请复用同一个模块实例（不要带查询参数重新导入）。按 pid 选的验收目标不进这里：
 * 套件 `do: restart` 会换 pid，每次重新取。
 */
const pathHandles = new Map();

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
  // 超时先赢时，调用自己的拒绝要有人接，否则变成 unhandled rejection。
  promise.catch(() => {});
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`转接接收端：调用超时（${ms}ms）：${label}`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function isAppFacade(value) {
  return typeof value.getWindows === "function" && typeof value.getWindow === "function";
}

function isWindowFacade(value) {
  return typeof value.getAccessibilityTree === "function";
}

/**
 * 起接收端。
 *
 * @param {object} deps
 * @param {object} deps.cua 会话里的 cua 对象
 * @param {string} [deps.toolVersion] 缺省读正在运行的 DSH 应用
 * @param {boolean} [deps.allowSystemUi] 是否放行系统界面进程（通知中心 / 菜单栏宿主）
 * @param {number} [deps.defaultTimeoutMs] 调用没带 timeoutMs 时的上限
 * @param {object} [deps.guardDeps] 闸口的可注入依赖（单测用：readBundleInfo / readProcessPath / realpath）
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
  // macOS 的 Unix 套接字路径上限是 104 字节：超了只报 EINVAL，这里先说人话。
  if (Buffer.byteLength(socketPath) >= 104) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`转接接收端：套接字路径 ${socketPath.length} 字节，达到 macOS 上限（sun_path 104 字节含结尾 NUL）——换一个更短的 baseDir`);
  }
  const contexts = new Set();
  const guards = [];
  const refs = new Map();
  let nextRef = 1;
  let calls = 0;
  let methodDenied = 0;

  // 处理循环必须在**调用 startRelayHost 的上下文**里启动并自行 await：会话运行时按异步上下文认定
  // 「这次求值还在不在」，套接字回调里直接调会话工具会报 `PTC evaluation ended`（实测，2026-12-29）。
  // 所以回调只入队，循环从队列取下一条再处理——循环的续体始终留在启动它的上下文里。
  const queue = [];
  const STOP = Symbol("stop");
  let wake = null;
  const enqueue = (item) => {
    queue.push(item);
    if (wake) {
      const resolve = wake;
      wake = null;
      resolve(queue.shift());
    }
  };
  const pump = (async () => {
    for (;;) {
      const item = queue.length > 0 ? queue.shift() : await new Promise((resolve) => { wake = resolve; });
      if (item === STOP) return;
      try {
        await handle(item.ctx, item.msg);
      } catch {
        // handle 自己回错误；这里只保证循环不断
      }
    }
  })();

  const send = (ctx, payload) => {
    if (ctx.socket.writable) ctx.socket.write(JSON.stringify(payload) + "\n");
  };

  function encode(value, { systemUi = false, selector = null } = {}) {
    if (value === undefined) return null;
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map((item) => encode(item));
    if (isAppFacade(value) || isWindowFacade(value)) {
      const isApp = isAppFacade(value);
      const kind = isApp ? (systemUi ? "systemUiApp" : "app") : systemUi ? "systemUiWin" : "win";
      const ref = `${isApp ? "app" : "win"}:${nextRef++}`;
      refs.set(ref, { kind, obj: value, selector });
      const props = {};
      if (typeof value.appHandle === "string") props.appHandle = value.appHandle;
      if (typeof value.windowId === "string") props.windowId = value.windowId;
      return { $ref: ref, props };
    }
    return JSON.parse(JSON.stringify(value));
  }

  async function handleCall(ctx, msg) {
    const target = msg.target;
    const method = msg.method;
    const args = Array.isArray(msg.args) ? msg.args : [];
    if (typeof method !== "string" || method === "") throw new RelayGuardError("转接闸口拒绝：调用缺方法名");
    const label = `${target}.${method}`;
    const run = async () => {
      if (target === "cua") {
        if (!CUA_METHODS.includes(method)) throw new RelayGuardError(`转接闸口拒绝：未放行的顶层方法 ${method}`);
        if (method === "getApp") {
          const { selector, systemUi } = await ctx.guard.classify(args[0]);
          let obj;
          if (typeof selector === "string" && selector.startsWith("/")) {
            obj = pathHandles.get(selector);
            if (!obj) {
              obj = await cua.getApp(selector);
              pathHandles.set(selector, obj);
            }
          } else {
            obj = await cua.getApp(selector);
          }
          return encode(obj, { systemUi, selector });
        }
        return encode(await createGuardedCua({ cua, guard: ctx.guard })[method](...args));
      }
      const entry = refs.get(target);
      if (!entry) throw new Error(`转接接收端：未知对象引用 ${JSON.stringify(target)}`);
      const allowed =
        entry.kind === "app"
          ? APP_METHODS
          : entry.kind === "win"
            ? WINDOW_METHODS
            : entry.kind === "systemUiApp"
              ? SYSTEM_UI_APP_METHODS
              : SYSTEM_UI_WINDOW_METHODS;
      if (!allowed.includes(method)) {
        methodDenied += 1;
        throw new RelayGuardError(`转接闸口拒绝：未放行的${KIND_LABEL[entry.kind]}方法 ${method}`);
      }
      try {
        return encode(await entry.obj[method](...args), { systemUi: entry.kind.startsWith("systemUi"), selector: entry.selector });
      } catch (e) {
        // 句柄失效（系统界面进程重启等）：丢掉缓存，下一次 getApp 重新取；本次调用不重放。
        if (entry.selector && /STALE_APP|APP_UNAVAILABLE/.test(String(e?.message ?? e))) pathHandles.delete(entry.selector);
        throw e;
      }
    };
    calls += 1;
    return withTimeout(run(), typeof msg.timeoutMs === "number" && msg.timeoutMs > 0 ? msg.timeoutMs : defaultTimeoutMs, label);
  }

  async function handle(ctx, msg) {
    const id = msg.id;
    if (msg.kind === "hello") {
      if (ctx.guard) return send(ctx, { id, error: "转接接收端：hello 只能发一次" });
      try {
        ctx.guard = createTargetGuard({
          cua,
          declaredBundlePath: msg.bundlePath ?? null,
          declaredDevBinary: msg.devBinary ?? null,
          allowSystemUi,
          ...guardDeps,
        });
        guards.push(ctx.guard);
        return send(ctx, { id, ok: true, toolVersion: version });
      } catch (e) {
        return send(ctx, { id, error: String(e?.message ?? e) });
      }
    }
    if (msg.kind === "info") return send(ctx, { id, toolVersion: version });
    if (msg.kind === "call") {
      if (!ctx.guard) return send(ctx, { id, error: "转接接收端：hello 之前不接受任何调用" });
      try {
        return send(ctx, { id, value: await handleCall(ctx, msg) });
      } catch (e) {
        return send(ctx, { id, error: { name: String(e?.name ?? "Error"), message: String(e?.message ?? e) } });
      }
    }
    return send(ctx, { id, error: "转接接收端：未知消息 kind " + JSON.stringify(msg.kind) });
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
        enqueue({ ctx, msg });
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
        calls,
        acceptance: guards.reduce((n, g) => n + g.stats.acceptance, 0),
        systemUi: guards.reduce((n, g) => n + g.stats.systemUi, 0),
        denied: guards.reduce((n, g) => n + g.stats.denied, 0),
        methodDenied,
        denials: guards.flatMap((g) => g.stats.denials),
      };
    },
    async close() {
      enqueue(STOP);
      for (const ctx of contexts) ctx.socket.destroy();
      await new Promise((resolve) => server.close(resolve));
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
