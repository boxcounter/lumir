// 壳层滚动边界探针的**服务端**（change fix-editor-overscroll-shell-nov30）。
//
// 从 vite.config.ts 抽出来是为了可单测：请求/回传是一条有超时、有互斥（同一时刻只允许一个
// 待采样请求）、有失配（result 的 id 与 pending 不符）的小协议；写在 config 里只能等真机窗口
// 才发现分支写错。vite 侧只负责 mount 与注入驱动脚本。
//
// 协议：
//   GET  /ready           → { ready }
//   POST /ready           → 204（页面驱动报到）
//   GET  /snapshot        → 挂起，直到页面回传；200 { sample } / 502 { error } / 504 超时 / 429 已有待采样
//   GET  /request         → 200 { id }（页面驱动轮询）/ 204（无待采样）
//   POST /result          → 204 接受；409 id 不匹配；400 形状错
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

function json(res, status, payload) {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader("content-type", JSON_HEADERS["content-type"]);
  res.setHeader("cache-control", JSON_HEADERS["cache-control"]);
  res.end(payload === undefined ? "" : JSON.stringify(payload));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) reject(new Error("请求体过大"));
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : null);
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

/**
 * 建一份探针服务端状态与处理器。`handle(req, res)` 收到的 `req.url` 是 mount 之后的剩余路径
 * （Connect 的 `use(path, fn)` 会剥掉前缀）。
 */
export function createScrollProbeServer({ timeoutMs = 5_000 } = {}) {
  let driverReady = false;
  /** @type {{ id: string, res: import("node:http").ServerResponse, timer: ReturnType<typeof setTimeout>, startedAt: number } | null} */
  let pending = null;

  const settle = (waiting, status, payload) => {
    if (pending?.id !== waiting.id) return;
    clearTimeout(pending.timer);
    pending = null;
    json(waiting.res, status, payload);
  };

  const handle = (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;

    if (req.method === "GET" && pathname === "/ready") return json(res, 200, { ready: driverReady });
    if (req.method === "POST" && pathname === "/ready") {
      driverReady = true;
      return json(res, 204, undefined);
    }
    if (req.method === "GET" && pathname === "/request") {
      if (!pending) {
        res.statusCode = 204;
        res.end();
        return;
      }
      return json(res, 200, { id: pending.id });
    }
    if (req.method === "GET" && pathname === "/snapshot") {
      if (pending) return json(res, 429, { error: "已有待采样的 snapshot 请求（探针串行取数）" });
      const id = `sp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const entry = { id, res, startedAt: Date.now(), timer: null };
      entry.timer = setTimeout(() => {
        if (pending?.id !== id) return;
        pending = null;
        json(res, 504, { error: `页面侧 ${timeoutMs}ms 内未回传读数（驱动未注入 / 页面 reload / 主线程卡住）` });
      }, timeoutMs);
      pending = entry;
      res.on("close", () => {
        if (pending?.id !== id) return;
        clearTimeout(entry.timer);
        pending = null;
      });
      return;
    }
    if (req.method === "POST" && pathname === "/result") {
      void readJson(req).then(
        (payload) => {
          const body = payload;
          if (!body || typeof body !== "object" || typeof body.id !== "string") {
            return json(res, 400, { error: "结果需要 id" });
          }
          if (!pending || pending.id !== body.id) return json(res, 409, { error: "没有匹配的待采样请求" });
          const waiting = pending;
          if (typeof body.error === "string") {
            settle(waiting, 502, { error: body.error });
            return json(res, 204, undefined);
          }
          if (!body.sample || typeof body.sample !== "object") {
            settle(waiting, 502, { error: "页面侧未回传 sample" });
            return json(res, 204, undefined);
          }
          settle(waiting, 200, { sample: body.sample });
          return json(res, 204, undefined);
        },
        (error) => json(res, 400, { error: String(error?.message ?? error) }),
      );
      return;
    }
    return json(res, 404, { error: "not found" });
  };

  return {
    handle,
    /** 测试与诊断用：当前是否有待采样请求、驱动是否报到。 */
    state: () => ({ driverReady, pending: pending ? { id: pending.id, startedAt: pending.startedAt } : null }),
    /** 关停时清掉挂起请求，避免测试进程被 timer 拖住。 */
    dispose: () => {
      if (!pending) return;
      clearTimeout(pending.timer);
      const entry = pending;
      pending = null;
      json(entry.res, 503, { error: "探针服务端已关闭" });
    },
  };
}
