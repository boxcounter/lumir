import { defineConfig } from "vite";
import { appendFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { validateImeCommand } from "./scripts/acceptance/driver/ime-cases.mjs";
import { createScrollProbeServer } from "./scripts/acceptance/lib/scroll-probe-server.mjs";

// 验收实例的 watch 忽略面（M359）。
//
// 为什么需要：验收 runner 以**仓库根**起 vite（`pnpm tauri dev` 的 beforeDevCommand），
// `.tower/worktrees/**` 因此也落在 watch 面内。同机别的 agent 在自己的 worktree 里
// checkout / 构建时写下的 `.html` / `tsconfig.json`，会让 vite 向验收实例的前端推一次整页
// reload——重载 = 前端在**同一个 Rust 进程**里重新启动，菜单、行内输入框、焦点这些瞬时界面
// 状态全灭，正在跑的场景于是产出一串与产品缺陷无法区分的级联假 FAIL。2026-10-07 现场：
// 一次跑批的 18 条 reload 全部来自 `.tower/worktrees/` 下，同刻场景 47 的 17 条断言级联判红
// （finding `.tower/comms/findings/20261007-worker-rfn1-bug-dev-server-watch-tower-worktrees-agent-html-tsconfig-reload.md`）。
//
// 为什么忽略这几处是安全的：套件不在这几处放「改了就该重载」的源码——`.tower/` 是别的 agent
// 的 worktree，`dist/` 与 `playwright-report/` 是构建 / 视觉门禁产物，`.local/` 是跑批
// 自己的证据目录。vite 8 自身已默认忽略 `.git/`、`node_modules/`、`test-results/`、cacheDir
// 与**根** outDir（见 `node_modules/vite/dist/node` 内的 `resolveChokidarOptions`）；这里补的是默认面之外的
// `.tower/`、`.local/`、worktree 里的嵌套 `dist/` 与 `playwright-report/`。`.local/` 必须显式
// 列出——它是点目录，不在默认面内；漏掉就等于让跑批自己写证据的动作触发整页 reload（M359
// 要挡的那类级联假 FAIL）。
const ACCEPTANCE_WATCH_IGNORED = [
  "**/.tower/**",
  "**/.local/**",
  "**/dist/**",
  "**/playwright-report/**",
];

// 验收实例的判定路径（M359）：`scripts/acceptance/run.mjs` 在真跑批开机时把 dev 端口的缺省值
// 显式落进 `LUMIR_ACCEPTANCE_PORT`，该变量在场即「这是验收实例」。Alex 手头的 `pnpm tauri dev`
// （1420，走 `src-tauri/tauri.conf.json` 的 `pnpm dev`）不经过 runner、不带这个变量 ⇒ 下面的
// `server` 段与加固前逐字节相同，日常 HMR 行为不变。
const acceptanceRun = process.env.LUMIR_ACCEPTANCE_PORT !== undefined;
// IME 自动回归驱动（change fix-ime-list-composition-nov20 收尾）：只有验收实例且场景显式
// 请求时才装。生产构建不经过 configureServer，`apply: "serve"` 再加一道硬门；普通 dev（1420）
// 不带 `LUMIR_ACCEPTANCE_IME`，看不到端点与脚本。
const acceptanceIme = acceptanceRun && process.env.LUMIR_ACCEPTANCE_IME === "1";
// 首启验收的 vault-open 桥（change add-first-run-onboarding-nov25）：只有含 `vaultOpenPath`
// 动作的场景由 run.mjs 设 `LUMIR_ACCEPTANCE_VAULT_OPEN=1` 时才装。普通 1420 dev 无此变量，
// 端点不存在；production build 不跑 `apply:"serve"`，桥与端点都不进产物。
const acceptanceVaultOpen = acceptanceRun && process.env.LUMIR_ACCEPTANCE_VAULT_OPEN === "1";
// 只读编辑器几何探针（change fix-logical-line-selection-nov30）：只有含 `layoutProbe` 动作的
// 场景由 run.mjs 设 `LUMIR_ACCEPTANCE_LAYOUT=1` 时才装。生产构建不跑 `configureServer`，
// 普通 1420 dev 不带该变量，端点与驱动都不存在。
const acceptanceLayout = acceptanceRun && process.env.LUMIR_ACCEPTANCE_LAYOUT === "1";
// 壳层滚动边界探针（change fix-editor-overscroll-shell-nov30 的实现前置）：只读采集器 + 请求/回传
// 端点。只有验收实例且显式设 `LUMIR_ACCEPTANCE_SCROLL_PROBE=1` 时才装；普通 dev 与生产构建看不到。
// 与上面的 layout 探针互不遮蔽：两者是独立插件、独立端点（/__lumir-acceptance-layout 与
// /__lumir-scroll-probe），各自只受自己的环境变量控制。
const acceptanceScrollProbe = acceptanceRun && process.env.LUMIR_ACCEPTANCE_SCROLL_PROBE === "1";
// 只读样式探针（change unify-selection-focus-style-dec16）：含 `styleProbe` 的场景由 run.mjs 设
// `LUMIR_ACCEPTANCE_STYLE_PROBE=1` 时才装（/__lumir-style-probe，协议复用 scroll-probe-server）。
const acceptanceStyleProbe = acceptanceRun && process.env.LUMIR_ACCEPTANCE_STYLE_PROBE === "1";
// 消息摘录片段跳回的只读几何探针（change fix-message-quote-fragment-dec02）：只有含
// `quoteProbe` 动作的场景由 run.mjs 设 `LUMIR_ACCEPTANCE_QUOTE_PROBE=1` 时才装。生产构建不跑
// `configureServer`，普通 1420 dev 不带该变量，端点与驱动都不存在。
const acceptanceQuoteProbe = acceptanceRun && process.env.LUMIR_ACCEPTANCE_QUOTE_PROBE === "1";
// 部分语法树 / 块公式的永久真机探针（change fix-block-math-partial-tree-dec05）：只有场景
// 显式声明 `probe: partial-tree` 时 run.mjs 设该变量；普通 dev 与生产构建看不到端点 / driver。
const acceptancePartialTree = acceptanceRun && process.env.LUMIR_ACCEPTANCE_PARTIAL_TREE === "1";
// 编辑器文档见证探针（只读 CM doc 全文 + 选区 + 输入 route）：只有含 `editorWitness` 动作的场景
// 由 run.mjs 设 `LUMIR_ACCEPTANCE_EDITOR_WITNESS=1` 时才装。生产构建不跑 `configureServer`，
// 普通 1420 dev 不带该变量，端点与驱动都不存在（与 layout / quote 探针同一注入纪律）。
const acceptanceEditorWitness = acceptanceRun && process.env.LUMIR_ACCEPTANCE_EDITOR_WITNESS === "1";

function acceptanceImeDriver() {
  let driverReady = false;
  let command: unknown = null;
  let report: { id?: string } | null = null;
  const json = (res: import("node:http").ServerResponse, status: number, payload: unknown) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(payload === undefined ? "" : JSON.stringify(payload));
  };
  const readJson = (req: import("node:http").IncomingMessage) =>
    new Promise<unknown>((resolve, reject) => {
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

  return {
    name: "lumir-acceptance-ime",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/driver/ime-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: { middlewares: { use: (path: string, handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) => void } }) {
      server.middlewares.use("/__lumir-ime", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;
        if (req.method === "GET" && pathname === "/ready") return json(res, 200, { ready: driverReady });
        if (req.method === "POST" && pathname === "/ready") {
          driverReady = true;
          return json(res, 204, undefined);
        }
        if (req.method === "GET" && pathname === "/command") {
          return command === null ? (res.statusCode = 204, res.end()) : json(res, 200, command);
        }
        if (req.method === "POST" && pathname === "/command") {
          void readJson(req).then(
            (payload) => {
              const problem = validateImeCommand(payload);
              if (problem) return json(res, 400, { error: problem });
              command = payload;
              return json(res, 202, { accepted: true });
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "POST" && pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              if (!payload || typeof payload !== "object" || typeof (payload as { id?: unknown }).id !== "string") {
                return json(res, 400, { error: "报告需要 id" });
              }
              report = payload as { id?: string };
              return json(res, 204, undefined);
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "GET" && pathname === "/report") {
          const id = url.searchParams.get("id");
          if (report && report.id === id) return json(res, 200, report);
          return json(res, 404, { error: "report not found" });
        }
        return json(res, 404, { error: "not found" });
      });
      console.log("[vite] 验收 IME 驱动已装入（/__lumir-ime）");
    },
  };
}


/** 仅验收实例：把「用户选中首个 vault」的终态交给前端完整 `switchToVault` 链路。
 *
 *  不能在 runner 里直接 invoke `vault_open_path`：后端切换后前端仍停在首启面；reload 又会
 *  丢掉本次启动的 firstRunPending。这里的桥只把 path 送进页面，页面调用 main.ts 在
 *  `import.meta.env.DEV` + 本插件注入的 flag 双开时安装的 `window.__lumirAcceptanceVaultOpen`
 *  （内部就是 `switchToVault`：loadUserVault → vaultOpenPath → applyVault，不重启 / 不 reload）。
 *  驱动脚本只做命令轮询与报告；报告落证据，不写产品状态。
 */
function acceptanceVaultOpenDriver() {
  let driverReady = false;
  let command: unknown = null;
  let report: { id?: string } | null = null;
  const json = (res: import("node:http").ServerResponse, status: number, payload: unknown) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(payload === undefined ? "" : JSON.stringify(payload));
  };
  const readJson = (req: import("node:http").IncomingMessage) =>
    new Promise<unknown>((resolve, reject) => {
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
          attrs: { type: "module", src: "/scripts/acceptance/driver/vault-open-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: { middlewares: { use: (path: string, handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) => void } }) {
      server.middlewares.use("/__lumir-acceptance-vault-open", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;
        if (req.method === "GET" && pathname === "/ready") return json(res, 200, { ready: driverReady });
        if (req.method === "POST" && pathname === "/ready") {
          driverReady = true;
          return json(res, 204, undefined);
        }
        if (req.method === "GET" && pathname === "/command") {
          return command === null ? (res.statusCode = 204, res.end()) : json(res, 200, command);
        }
        if (req.method === "POST" && pathname === "/command") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown; path?: unknown } | null;
              if (!body || typeof body.id !== "string" || typeof body.path !== "string" || body.path === "") {
                return json(res, 400, { error: "命令需要 id 与非空 path" });
              }
              command = { id: body.id, path: body.path };
              return json(res, 202, { accepted: true });
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "POST" && pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown } | null;
              if (!body || typeof body.id !== "string") return json(res, 400, { error: "报告需要 id" });
              report = body as { id?: string };
              return json(res, 204, undefined);
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "GET" && pathname === "/report") {
          const id = url.searchParams.get("id");
          if (report && report.id === id) return json(res, 200, report);
          return json(res, 404, { error: "report not found" });
        }
        return json(res, 404, { error: "not found" });
      });
      console.log("[vite] 验收 vault-open 驱动已装入（/__lumir-acceptance-vault-open）");
    },
  };
}

/**
 * 仅验收实例：把「消息摘录卡片的摘录对应的 Range 相对 transcript 的几何」只读地报给 runner
 * （change fix-message-quote-fragment-dec02）。真机 WKWebView 不暴露 transcript scrollTop，
 * AX 也不给静态文本 bbox；驱动在页面里独立投影、建 Range、读矩形，不改 DOM / 选区 / 滚动。
 * 端点只在 `LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_QUOTE_PROBE=1` 时存在。
 */
function acceptanceQuoteProbeDriver() {
  let driverReady = false;
  let command: unknown = null;
  let report: { id?: string } | null = null;
  const json = (res: import("node:http").ServerResponse, status = 200, payload: unknown = undefined) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(payload === undefined ? "" : JSON.stringify(payload));
  };
  const readJson = (req: import("node:http").IncomingMessage) =>
    new Promise<unknown>((resolve, reject) => {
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

  return {
    name: "lumir-acceptance-quote",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/driver/quote-probe-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: { middlewares: { use: (path: string, handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) => void } }) {
      server.middlewares.use("/__lumir-acceptance-quote", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;
        if (req.method === "GET" && pathname === "/ready") return json(res, 200, { ready: driverReady });
        if (req.method === "POST" && pathname === "/ready") {
          driverReady = true;
          return json(res, 204);
        }
        if (req.method === "GET" && pathname === "/command") {
          if (command === null) {
            res.statusCode = 204;
            res.end();
            return;
          }
          return json(res, 200, command);
        }
        if (req.method === "POST" && pathname === "/command") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown; cardIndex?: unknown } | null;
              if (!body || typeof body.id !== "string") return json(res, 400, { error: "命令需要 id" });
              const cardIndex = body.cardIndex ?? -1;
              if (!Number.isInteger(cardIndex) || (cardIndex as number) < -1) {
                return json(res, 400, { error: "cardIndex 需要 ≥ -1 的整数" });
              }
              command = { id: body.id, cardIndex };
              return json(res, 202, { accepted: true });
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "POST" && pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown } | null;
              if (!body || typeof body.id !== "string") return json(res, 400, { error: "报告需要 id" });
              report = body as { id?: string };
              return json(res, 204);
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "GET" && pathname === "/report") {
          const id = url.searchParams.get("id");
          if (report && report.id === id) return json(res, 200, report);
          return json(res, 404, { error: "report not found" });
        }
        return json(res, 404, { error: "not found" });
      });
      console.log("[vite] 验收消息摘录几何探针已装入（/__lumir-acceptance-quote）");
    },
  };
}

/** 仅验收实例：把编辑器当前排版下的逻辑行 → 屏行几何只读地报给 runner。
 *
 *  为什么需要：真机场景要证明「这一行在**当次 WKWebView** 里确实软折行」——源文件里的长文本
 *  没有硬换行只是形态，宽度 / 字体 / 缩放一变就可能不折。驱动只读 `EditorView` 的
 *  `moveToLineBoundary(includeWrap)` 与行元素高度，不 dispatch、不改选区、不改文档；报告由
 *  runner 落隔离 env，场景用 `file.jsonl` 断言。端点只在 `LUMIR_ACCEPTANCE_PORT` +
 *  `LUMIR_ACCEPTANCE_LAYOUT=1` 时存在（与 IME / vault-open 同一注入纪律）。
 */
function acceptanceLayoutProbe() {
  let driverReady = false;
  let command: unknown = null;
  let report: { id?: string } | null = null;
  const json = (res: import("node:http").ServerResponse, status: number, payload: unknown) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(payload === undefined ? "" : JSON.stringify(payload));
  };
  const readJson = (req: import("node:http").IncomingMessage) =>
    new Promise<unknown>((resolve, reject) => {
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

  return {
    name: "lumir-acceptance-layout",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/driver/layout-probe-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: { middlewares: { use: (path: string, handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) => void } }) {
      server.middlewares.use("/__lumir-acceptance-layout", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;
        if (req.method === "GET" && pathname === "/ready") return json(res, 200, { ready: driverReady });
        if (req.method === "POST" && pathname === "/ready") {
          driverReady = true;
          return json(res, 204, undefined);
        }
        if (req.method === "GET" && pathname === "/command") {
          return command === null ? (res.statusCode = 204, res.end()) : json(res, 200, command);
        }
        if (req.method === "POST" && pathname === "/command") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown; line?: unknown; indent?: unknown; reveal?: unknown } | null;
              if (!body || typeof body.id !== "string" || !Number.isInteger(body.line) || (body.line as number) < 1) {
                return json(res, 400, { error: "命令需要 id 与正整数 line" });
              }
              // 可选 indent（change show-list-leading-whitespace-dec12）：形状由 runner 的 validateLayoutCommand 与
              // driver 两处判，这里只原样转交对象。
              command = {
                id: body.id,
                line: body.line,
                ...(body.indent && typeof body.indent === "object" ? { indent: body.indent } : {}),
                // 容器链行的列带读数（change show-quote-leading-whitespace-dec13）：与 indent 同一转发口径。
                ...(body.container && typeof body.container === "object" ? { container: body.container } : {}),
                // 按压期间布局不动的读数（change native-drag-reveal-scenario-dec14）：同一转发口径。
                ...(body.reveal && typeof body.reveal === "object" ? { reveal: body.reveal } : {}),
              };
              return json(res, 202, { accepted: true });
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "POST" && pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown } | null;
              if (!body || typeof body.id !== "string") return json(res, 400, { error: "报告需要 id" });
              report = body as { id?: string };
              return json(res, 204, undefined);
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "GET" && pathname === "/report") {
          const id = url.searchParams.get("id");
          if (report && report.id === id) return json(res, 200, report);
          return json(res, 404, { error: "report not found" });
        }
        return json(res, 404, { error: "not found" });
      });
      console.log("[vite] 验收布局探针已装入（/__lumir-acceptance-layout）");
    },
  };
}

/**
 * 编辑器文档见证探针（dev-only，只读）：只读 CM `EditorView.state.doc` 全文 + 主选区 + 输入 route，
 * 不 dispatch、不改选区、不改文档、不改焦点。端点只在 `LUMIR_ACCEPTANCE_PORT` +
 * `LUMIR_ACCEPTANCE_EDITOR_WITNESS=1` 时存在（与 layout / quote 探针同一注入纪律）；生产构建不跑
 * `configureServer`、`apply:"serve"` 保证 `dist/` 零驱动标识。
 */
function acceptanceEditorWitnessProbe() {
  let driverReady = false;
  let command: unknown = null;
  let report: { id?: string } | null = null;
  const json = (res: import("node:http").ServerResponse, status: number, payload: unknown) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(payload === undefined ? "" : JSON.stringify(payload));
  };
  const readJson = (req: import("node:http").IncomingMessage) =>
    new Promise<unknown>((resolve, reject) => {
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

  return {
    name: "lumir-acceptance-editor-witness",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/driver/editor-witness-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: { middlewares: { use: (path: string, handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) => void } }) {
      server.middlewares.use("/__lumir-acceptance-editor-witness", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const pathname = url.pathname;
        if (req.method === "GET" && pathname === "/ready") return json(res, 200, { ready: driverReady });
        if (req.method === "POST" && pathname === "/ready") {
          driverReady = true;
          return json(res, 204, undefined);
        }
        if (req.method === "GET" && pathname === "/command") {
          return command === null ? (res.statusCode = 204, res.end()) : json(res, 200, command);
        }
        if (req.method === "POST" && pathname === "/command") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown; declaredRoute?: unknown } | null;
              const routes = ["cgevent", "press_key", "type_text"];
              if (!body || typeof body.id !== "string" || body.id === "" || !routes.includes(body.declaredRoute as string)) {
                return json(res, 400, { error: "命令需要 id（非空字符串）与 declaredRoute（cgevent / press_key / type_text）" });
              }
              command = { id: body.id, declaredRoute: body.declaredRoute };
              return json(res, 202, { accepted: true });
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "POST" && pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              const body = payload as { id?: unknown } | null;
              if (!body || typeof body.id !== "string") return json(res, 400, { error: "报告需要 id" });
              report = body as { id?: string };
              return json(res, 204, undefined);
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        if (req.method === "GET" && pathname === "/report") {
          const id = url.searchParams.get("id");
          if (report && report.id === id) return json(res, 200, report);
          return json(res, 404, { error: "report not found" });
        }
        return json(res, 404, { error: "not found" });
      });
      console.log("[vite] 验收编辑器文档见证探针已装入（/__lumir-acceptance-editor-witness）");
    },
  };
}
/**
 * 部分语法树 / 块公式的只读真机探针（change fix-block-math-partial-tree-dec05）。
 * driver 在 head-prepend 注入（先于 boot），记录首次 load 事务、树覆盖事务与选择事务；
 * 报告固定写 `<XDG_CONFIG_HOME>/lumir/acceptance/partial-tree/partial-tree.jsonl`，由场景用
 * `file.jsonl` 断言。端点只在验收实例 + 场景显式声明时存在（与 layout / quote 探针同一纪律）。
 */
function acceptancePartialTreeProbe() {
  const configHome = process.env.XDG_CONFIG_HOME;
  if (!configHome) throw new Error("acceptancePartialTreeProbe：验收实例缺少 XDG_CONFIG_HOME");
  const outPath = path.join(configHome, "lumir", "acceptance", "partial-tree", "partial-tree.jsonl");
  void rm(outPath, { force: true });
  let queue = Promise.resolve();
  const json = (res, status, payload) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(payload === undefined ? "" : JSON.stringify(payload));
  };
  const readJson = (req) =>
    new Promise((resolve, reject) => {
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

  return {
    name: "lumir-acceptance-partial-tree",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/driver/partial-tree-probe-driver.mjs" },
          injectTo: "head-prepend" as const,
        },
      ];
    },
    configureServer(server) {
      server.middlewares.use("/__lumir-acceptance-partial-tree", (req, res) => {
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        if (req.method === "GET" && url.pathname === "/health") {
          return json(res, 200, { out: outPath });
        }
        if (req.method === "POST" && url.pathname === "/report") {
          void readJson(req).then(
            (payload) => {
              if (!payload || typeof payload !== "object" || typeof payload.event !== "string") {
                return json(res, 400, { error: "记录需要 event 字符串" });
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
              return json(res, 204, undefined);
            },
            (error) => json(res, 400, { error: String(error?.message ?? error) }),
          );
          return;
        }
        return json(res, 404, { error: "not found" });
      });
      console.log(`[vite] 验收 partial-tree 探针已装入（${outPath}）`);
    },
  };
}

if (acceptanceRun) {
  // 正向见证：让「跑批期间一次 reload 都没有」这条**负向**判据有输入——app.log 里看得到忽略面
  // 确实装上了。少了这行，日志里没有 reload 既可能是修好了，也可能是这段配置根本没生效
  // （REVIEW.md 「断言等价于子串 / 读不到当成空」条：负向断言必须先确认自己读到的不是缺失值）。
  console.log(
    `[vite] 验收模式 watch-ignore 生效（LUMIR_ACCEPTANCE_PORT=${process.env.LUMIR_ACCEPTANCE_PORT}）：` +
      ACCEPTANCE_WATCH_IGNORED.join(", "),
  );
}

/** 仅验收实例：壳层滚动边界的只读测量探针（change fix-editor-overscroll-shell-nov30）。
 *
 *  页面驱动轮询 `/request` → 在页面里跑 `lib/scroll-probe.mjs` 的 `collectScrollProbe` → 回传
 *  `/result`；Node 侧 `scripts/acceptance/probe-scroll-boundary.mjs` 用 `/snapshot` 同步取一份读数。
 *  协议与超时/互斥分支在 `lib/scroll-probe-server.mjs`（有单测）；本节只做 mount 与注入。
 */
function acceptanceScrollProbeDriver() {
  const probe = createScrollProbeServer({ timeoutMs: 5_000 });
  return {
    name: "lumir-acceptance-scroll-probe",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/driver/scroll-probe-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: { middlewares: { use: (path: string, handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) => void } }) {
      server.middlewares.use("/__lumir-scroll-probe", (req, res) => probe.handle(req, res));
      console.log("[vite] 验收滚动边界探针已装入（/__lumir-scroll-probe）");
    },
  };
}

/** 仅验收实例：焦点元素计算焦点框 / 游标行样式的只读探针（change unify-selection-focus-style-dec16）。 */
function acceptanceStyleProbeDriver() {
  const probe = createScrollProbeServer({ timeoutMs: 5_000 });
  return {
    name: "lumir-acceptance-style-probe",
    apply: "serve" as const,
    transformIndexHtml() {
      return [
        {
          tag: "script",
          attrs: { type: "module", src: "/scripts/acceptance/driver/style-probe-driver.mjs" },
          injectTo: "body" as const,
        },
      ];
    },
    configureServer(server: { middlewares: { use: (path: string, handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) => void } }) {
      server.middlewares.use("/__lumir-style-probe", (req, res) => probe.handle(req, res));
      console.log("[vite] 验收样式探针已装入（/__lumir-style-probe）");
    },
  };
}

// Tauri 2 约定：固定端口、直连、相对 base（见 tauri.conf.json devUrl/frontendDist）
export default defineConfig({
  base: "./",
  plugins: [
    ...(acceptanceIme ? [acceptanceImeDriver()] : []),
    ...(acceptanceVaultOpen ? [acceptanceVaultOpenDriver()] : []),
    ...(acceptanceLayout ? [acceptanceLayoutProbe()] : []),
    ...(acceptanceScrollProbe ? [acceptanceScrollProbeDriver()] : []),
    ...(acceptanceStyleProbe ? [acceptanceStyleProbeDriver()] : []),
    ...(acceptanceQuoteProbe ? [acceptanceQuoteProbeDriver()] : []),
    ...(acceptancePartialTree ? [acceptancePartialTreeProbe()] : []),
    ...(acceptanceEditorWitness ? [acceptanceEditorWitnessProbe()] : []),
  ],
  server: {
    port: 1420,
    strictPort: true,
    host: "127.0.0.1",
    ...(acceptanceRun ? { watch: { ignored: ACCEPTANCE_WATCH_IGNORED } } : {}),
  },
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
  },
});
