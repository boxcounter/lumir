// scripts/acceptance/vite-probes.ts —— 验收实例专用的 Vite 插件与 watch 忽略配置。
//
// 仅在 `LUMIR_ACCEPTANCE_PORT` 在场时装配验收插件；普通 dev（1420）与
// 生产构建不挂载任何探针插件，且每个插件显式声明 `apply: "serve" as const` 作为双重护栏。
import { appendFile, mkdir, rm } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { validateImeCommand } from "./dev-probe/ime-cases.mjs";
import { relayLayoutCommand } from "./lib/layout-command-relay.ts";
import { createScrollProbeServer } from "./lib/scroll-probe-server.mjs";

type MiddlewareServer = {
  middlewares: {
    use: (route: string, handler: (req: IncomingMessage, res: ServerResponse) => void) => void;
  };
};

// 验收实例的 watch 忽略面：`.local/` 为点目录不在 vite 默认忽略面内，必须显式忽略，
// 否则验收跑批写入证据或并发 worktree 写产物会触发 dev server 整页 reload，导致级联假 FAIL。
export const ACCEPTANCE_WATCH_IGNORED = [
  "**/.local/**",
  "**/dist/**",
  "**/playwright-report/**",
];

function sendJson(res: ServerResponse, status: number, payload?: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(payload === undefined ? "" : JSON.stringify(payload));
}

function readJson(req: IncomingMessage) {
  return new Promise<unknown>((resolve, reject) => {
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

function acceptanceImeDriver() {
  let driverReady = false;
  let command: unknown = null;
  let report: { id?: string } | null = null;

  return {
    name: "lumir-acceptance-ime",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/dev-probe/ime-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: MiddlewareServer) {
      server.middlewares.use("/__lumir-ime", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;
        if (req.method === "GET" && pathname === "/ready") return sendJson(res, 200, { ready: driverReady });
        if (req.method === "POST" && pathname === "/ready") {
          driverReady = true;
          return sendJson(res, 204);
        }
        if (req.method === "GET" && pathname === "/command") {
          return command === null ? ((res.statusCode = 204), res.end()) : sendJson(res, 200, command);
        }
        if (req.method === "POST" && pathname === "/command") {
          void readJson(req).then(
            (payload) => {
              const problem = validateImeCommand(payload);
              if (problem) return sendJson(res, 400, { error: problem });
              command = payload;
              return sendJson(res, 202, { accepted: true });
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "POST" && pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              if (!payload || typeof payload !== "object" || typeof (payload as { id?: unknown }).id !== "string") {
                return sendJson(res, 400, { error: "报告需要 id" });
              }
              report = payload as { id?: string };
              return sendJson(res, 204);
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "GET" && pathname === "/report") {
          const id = url.searchParams.get("id");
          if (report && report.id === id) return sendJson(res, 200, report);
          return sendJson(res, 404, { error: "report not found" });
        }
        return sendJson(res, 404, { error: "not found" });
      });
      console.log("[vite] 验收 IME 驱动已装入（/__lumir-ime）");
    },
  };
}

/** 仅验收实例：把「用户选中首个 vault」的终态交给前端完整 `switchToVault` 链路。 */
function acceptanceVaultOpenDriver() {
  let driverReady = false;
  let command: unknown = null;
  let report: { id?: string } | null = null;

  return {
    name: "lumir-acceptance-vault-open",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          children: "globalThis.__LUMIR_ACCEPTANCE_VAULT_OPEN__ = true;",
          injectTo: "head-prepend" as const,
        },
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/dev-probe/vault-open-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: MiddlewareServer) {
      server.middlewares.use("/__lumir-acceptance-vault-open", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;
        if (req.method === "GET" && pathname === "/ready") return sendJson(res, 200, { ready: driverReady });
        if (req.method === "POST" && pathname === "/ready") {
          driverReady = true;
          return sendJson(res, 204);
        }
        if (req.method === "GET" && pathname === "/command") {
          return command === null ? ((res.statusCode = 204), res.end()) : sendJson(res, 200, command);
        }
        if (req.method === "POST" && pathname === "/command") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown; path?: unknown } | null;
              if (!body || typeof body.id !== "string" || typeof body.path !== "string" || body.path === "") {
                return sendJson(res, 400, { error: "命令需要 id 与非空 path" });
              }
              command = { id: body.id, path: body.path };
              return sendJson(res, 202, { accepted: true });
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "POST" && pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown } | null;
              if (!body || typeof body.id !== "string") return sendJson(res, 400, { error: "报告需要 id" });
              report = body as { id?: string };
              return sendJson(res, 204);
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "GET" && pathname === "/report") {
          const id = url.searchParams.get("id");
          if (report && report.id === id) return sendJson(res, 200, report);
          return sendJson(res, 404, { error: "report not found" });
        }
        return sendJson(res, 404, { error: "not found" });
      });
      console.log("[vite] 验收 vault-open 驱动已装入（/__lumir-acceptance-vault-open）");
    },
  };
}

/** 仅验收实例：消息摘录卡片对应 Range 相对 transcript 的只读几何探针。 */
function acceptanceQuoteProbeDriver() {
  let driverReady = false;
  let command: unknown = null;
  let report: { id?: string } | null = null;

  return {
    name: "lumir-acceptance-quote",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/dev-probe/quote-probe-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: MiddlewareServer) {
      server.middlewares.use("/__lumir-acceptance-quote", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;
        if (req.method === "GET" && pathname === "/ready") return sendJson(res, 200, { ready: driverReady });
        if (req.method === "POST" && pathname === "/ready") {
          driverReady = true;
          return sendJson(res, 204);
        }
        if (req.method === "GET" && pathname === "/command") {
          if (command === null) {
            res.statusCode = 204;
            res.end();
            return;
          }
          return sendJson(res, 200, command);
        }
        if (req.method === "POST" && pathname === "/command") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown; cardIndex?: unknown } | null;
              if (!body || typeof body.id !== "string") return sendJson(res, 400, { error: "命令需要 id" });
              const cardIndex = body.cardIndex ?? -1;
              if (!Number.isInteger(cardIndex) || (cardIndex as number) < -1) {
                return sendJson(res, 400, { error: "cardIndex 需要 ≥ -1 的整数" });
              }
              command = { id: body.id, cardIndex };
              return sendJson(res, 202, { accepted: true });
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "POST" && pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown } | null;
              if (!body || typeof body.id !== "string") return sendJson(res, 400, { error: "报告需要 id" });
              report = body as { id?: string };
              return sendJson(res, 204);
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "GET" && pathname === "/report") {
          const id = url.searchParams.get("id");
          if (report && report.id === id) return sendJson(res, 200, report);
          return sendJson(res, 404, { error: "report not found" });
        }
        return sendJson(res, 404, { error: "not found" });
      });
      console.log("[vite] 验收消息摘录几何探针已装入（/__lumir-acceptance-quote）");
    },
  };
}

/** 仅验收实例：逻辑行到屏行几何的只读探针。 */
function acceptanceLayoutProbe() {
  let driverReady = false;
  let command: unknown = null;
  let report: { id?: string } | null = null;

  return {
    name: "lumir-acceptance-layout",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/dev-probe/layout-probe-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: MiddlewareServer) {
      server.middlewares.use("/__lumir-acceptance-layout", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;
        if (req.method === "GET" && pathname === "/ready") return sendJson(res, 200, { ready: driverReady });
        if (req.method === "POST" && pathname === "/ready") {
          driverReady = true;
          return sendJson(res, 204);
        }
        if (req.method === "GET" && pathname === "/command") {
          return command === null ? ((res.statusCode = 204), res.end()) : sendJson(res, 200, command);
        }
        if (req.method === "POST" && pathname === "/command") {
          void readJson(req).then(
            (payload) => {
              const body = payload as {
                id?: unknown;
                line?: unknown;
                indent?: unknown;
                container?: unknown;
                reveal?: unknown;
                wsMarks?: unknown;
              } | null;
              if (!body || typeof body.id !== "string" || !Number.isInteger(body.line) || (body.line as number) < 1) {
                return sendJson(res, 400, { error: "命令需要 id 与正整数 line" });
              }
              // 命令形状白名单的唯一实现在 layout-command-relay.ts。
              command = relayLayoutCommand(body);
              return sendJson(res, 202, { accepted: true });
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "POST" && pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown } | null;
              if (!body || typeof body.id !== "string") return sendJson(res, 400, { error: "报告需要 id" });
              report = body as { id?: string };
              return sendJson(res, 204);
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "GET" && pathname === "/report") {
          const id = url.searchParams.get("id");
          if (report && report.id === id) return sendJson(res, 200, report);
          return sendJson(res, 404, { error: "report not found" });
        }
        return sendJson(res, 404, { error: "not found" });
      });
      console.log("[vite] 验收布局探针已装入（/__lumir-acceptance-layout）");
    },
  };
}

/** 仅验收实例：编辑器文档见证只读探针。 */
function acceptanceEditorWitnessProbe() {
  let driverReady = false;
  let command: unknown = null;
  let report: { id?: string } | null = null;

  return {
    name: "lumir-acceptance-editor-witness",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/dev-probe/editor-witness-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: MiddlewareServer) {
      server.middlewares.use("/__lumir-acceptance-editor-witness", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;
        if (req.method === "GET" && pathname === "/ready") return sendJson(res, 200, { ready: driverReady });
        if (req.method === "POST" && pathname === "/ready") {
          driverReady = true;
          return sendJson(res, 204);
        }
        if (req.method === "GET" && pathname === "/command") {
          return command === null ? ((res.statusCode = 204), res.end()) : sendJson(res, 200, command);
        }
        if (req.method === "POST" && pathname === "/command") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown; declaredRoute?: unknown } | null;
              const routes = ["cgevent", "press_key", "type_text"];
              if (!body || typeof body.id !== "string" || body.id === "" || !routes.includes(body.declaredRoute as string)) {
                return sendJson(res, 400, { error: "命令需要 id（非空字符串）与 declaredRoute（cgevent / press_key / type_text）" });
              }
              command = { id: body.id, declaredRoute: body.declaredRoute };
              return sendJson(res, 202, { accepted: true });
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "POST" && pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown } | null;
              if (!body || typeof body.id !== "string") return sendJson(res, 400, { error: "报告需要 id" });
              report = body as { id?: string };
              return sendJson(res, 204);
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "GET" && pathname === "/report") {
          const id = url.searchParams.get("id");
          if (report && report.id === id) return sendJson(res, 200, report);
          return sendJson(res, 404, { error: "report not found" });
        }
        return sendJson(res, 404, { error: "not found" });
      });
      console.log("[vite] 验收编辑器文档见证探针已装入（/__lumir-acceptance-editor-witness）");
    },
  };
}

/** 仅验收实例：部分语法树 / 块公式只读探针。 */
function acceptancePartialTreeProbe(configHome: string | undefined) {
  if (!configHome) throw new Error("acceptancePartialTreeProbe：验收实例缺少 XDG_CONFIG_HOME");
  const outPath = path.join(configHome, "lumir", "acceptance", "partial-tree", "partial-tree.jsonl");
  void rm(outPath, { force: true });
  let queue = Promise.resolve();

  return {
    name: "lumir-acceptance-partial-tree",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/dev-probe/partial-tree-probe-driver.mjs" },
          injectTo: "head-prepend" as const,
        },
      ];
    },
    configureServer(server: MiddlewareServer) {
      server.middlewares.use("/__lumir-acceptance-partial-tree", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (req.method === "GET" && url.pathname === "/health") {
          return sendJson(res, 200, { out: outPath });
        }
        if (req.method === "POST" && url.pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              if (!payload || typeof payload !== "object" || typeof (payload as { event?: unknown }).event !== "string") {
                return sendJson(res, 400, { error: "记录需要 event 字符串" });
              }
              const line = `${JSON.stringify(payload)}\n`;
              queue = queue
                .then(async () => {
                  await mkdir(path.dirname(outPath), { recursive: true });
                  await appendFile(outPath, line);
                })
                .catch((error) => {
                  console.error(`[vite] partial-tree 记录写盘失败：${String(error?.message ?? error)}`);
                });
              return sendJson(res, 204);
            },
            (error) => sendJson(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        return sendJson(res, 404, { error: "not found" });
      });
      console.log(`[vite] 验收 partial-tree 探针已装入（${outPath}）`);
    },
  };
}

/** 仅验收实例：壳层滚动边界只读测量探针。 */
function acceptanceScrollProbeDriver() {
  const probe = createScrollProbeServer({ timeoutMs: 5_000 });
  return {
    name: "lumir-acceptance-scroll-probe",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/dev-probe/scroll-probe-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: MiddlewareServer) {
      server.middlewares.use("/__lumir-scroll-probe", (req, res) => probe.handle(req, res));
      console.log("[vite] 验收滚动边界探针已装入（/__lumir-scroll-probe）");
    },
  };
}

/** 仅验收实例：焦点元素计算焦点框 / 游标行样式只读探针。 */
function acceptanceStyleProbeDriver() {
  const probe = createScrollProbeServer({ timeoutMs: 5_000 });
  return {
    name: "lumir-acceptance-style-probe",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/dev-probe/style-probe-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: MiddlewareServer) {
      server.middlewares.use("/__lumir-style-probe", (req, res) => probe.handle(req, res));
      console.log("[vite] 验收样式探针已装入（/__lumir-style-probe）");
    },
  };
}

/** 按环境变量条件装配全部验收探针插件与 watch 忽略配置；非验收实例返回空插件与空 watch。 */
export function acceptanceViteOverlay(env: NodeJS.ProcessEnv = process.env) {
  const acceptanceRun = env.LUMIR_ACCEPTANCE_PORT !== undefined;
  const acceptanceIme = acceptanceRun && env.LUMIR_ACCEPTANCE_IME === "1";
  const acceptanceVaultOpen = acceptanceRun && env.LUMIR_ACCEPTANCE_VAULT_OPEN === "1";
  const acceptanceLayout = acceptanceRun && env.LUMIR_ACCEPTANCE_LAYOUT === "1";
  const acceptanceScrollProbe = acceptanceRun && env.LUMIR_ACCEPTANCE_SCROLL_PROBE === "1";
  const acceptanceStyleProbe = acceptanceRun && env.LUMIR_ACCEPTANCE_STYLE_PROBE === "1";
  const acceptanceQuoteProbe = acceptanceRun && env.LUMIR_ACCEPTANCE_QUOTE_PROBE === "1";
  const acceptancePartialTree = acceptanceRun && env.LUMIR_ACCEPTANCE_PARTIAL_TREE === "1";
  const acceptanceEditorWitness = acceptanceRun && env.LUMIR_ACCEPTANCE_EDITOR_WITNESS === "1";

  if (acceptanceRun) {
    // 正向见证：确认验收模式 watch-ignore 已装入，供负向「零 reload」断言判别。
    console.log(
      `[vite] 验收模式 watch-ignore 生效（LUMIR_ACCEPTANCE_PORT=${env.LUMIR_ACCEPTANCE_PORT}）：` +
        ACCEPTANCE_WATCH_IGNORED.join(", "),
    );
  }

  return {
    plugins: [
      ...(acceptanceIme ? [acceptanceImeDriver()] : []),
      ...(acceptanceVaultOpen ? [acceptanceVaultOpenDriver()] : []),
      ...(acceptanceLayout ? [acceptanceLayoutProbe()] : []),
      ...(acceptanceScrollProbe ? [acceptanceScrollProbeDriver()] : []),
      ...(acceptanceStyleProbe ? [acceptanceStyleProbeDriver()] : []),
      ...(acceptanceQuoteProbe ? [acceptanceQuoteProbeDriver()] : []),
      ...(acceptancePartialTree ? [acceptancePartialTreeProbe(env.XDG_CONFIG_HOME)] : []),
      ...(acceptanceEditorWitness ? [acceptanceEditorWitnessProbe()] : []),
    ],
    serverWatch: acceptanceRun ? { watch: { ignored: ACCEPTANCE_WATCH_IGNORED } } : {},
  };
}
