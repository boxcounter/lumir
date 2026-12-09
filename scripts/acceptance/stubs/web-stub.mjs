#!/usr/bin/env node
// scripts/acceptance/stubs/web-stub.mjs —— 合成的 Web 验收桩端点（change add-acceptance-web-build-dec09）。
//
// 用途：给「真实 WKWebView 里的 Web Search / Fetch 成功链路」做端到端验证，不需要任何 Key、
// 不烧配额。它与 src-tauri/tests/web_acceptance.rs 的 TestServer 同构，但由 Node 提供，可被真机
// runner 就地拉起：DeepSeek 的 /v1/tools/search + /v1/tools/fetch、Tavily 的 /search + /extract、
// 以及 fetch 预检目标站（HEAD + GET，text/html）全部由同一进程按路径分派。
//
// 请求日志是**逐行 JSONL**，每行 {`kind`,`method`,`path`,`authorization`,`body`}：
//   kind ∈ deepseek-search / deepseek-fetch / tavily-search / tavily-extract / target。
// kind 是稳定的路由判别字段——Tavily 的 /search 与 DeepSeek 的 /v1/tools/search 都含子串 /search，
// 按 path 子串计数会互相串，故场景断言一律按 kind 计数（`file.count.pattern` 匹配 "kind":"…"）。
// authorization 只记 <present> / null，不落 Key 原文（与产品「Key 不进日志」同口径）。
//
// 用法：node scripts/acceptance/stubs/web-stub.mjs [--port 4641 | env LUMIR_WEB_STUB_PORT] [--log <jsonl 路径>]
// 场景侧：runner 对 web: synthetic 的场景以 --features acceptance-web 起实例，并把
// LUMIR_ACCEPTANCE_WEB_ENDPOINTS 指向本桩（deepseek 与 tavily 同端口，targets.target.test 同端口）。

import http from "node:http";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// 缺省端口刻意避开套件 LUMIR_ACCEPTANCE_PORT（缺省 1430；各 worktree 批次另给 45xx 段）、
// anthropic-stub（4631）与 dev 端口；可由 --port 或 LUMIR_WEB_STUB_PORT 覆盖。runner 用 port=0
// 由系统分配，场景侧不写死端口。
export const DEFAULT_PORT = 4641;

/** 按 method + path 分派路由，返回稳定判别字段。 */
export function classify(method, url) {
  const reqPath = String(url ?? "").split("?")[0];
  if (method === "POST" && reqPath === "/v1/tools/search") return "deepseek-search";
  if (method === "POST" && reqPath === "/v1/tools/fetch") return "deepseek-fetch";
  if (method === "POST" && reqPath === "/search") return "tavily-search";
  if (method === "POST" && reqPath === "/extract") return "tavily-extract";
  return "target";
}

/** DeepSeek Search 的合成成功响应：parse_search 要求 results[] 每项 title + url 必填。 */
export function deepseekSearchResponse() {
  return {
    results: [
      { title: "Synthetic DeepSeek result", url: "http://target.test/page", snippet: "ds-snippet", summary: "ds-summary" },
    ],
  };
}

/** DeepSeek Fetch 的合成成功响应：parse_fetch 要求 content 非空 string，title 可选。 */
export function deepseekFetchResponse() {
  return { title: "Synthetic DeepSeek page", content: "# Synthetic DeepSeek content\n\nSTAGE5-DS-BODY" };
}

/** Tavily Search 的合成成功响应：parse_search（tavily）要求 results[] 每项 url 必填。 */
export function tavilySearchResponse() {
  return {
    results: [
      { url: "http://target.test/page", title: "Synthetic Tavily result", content: "tv-snippet", raw_content: "tv-body", published_date: "2026-12-01" },
    ],
  };
}

/** Tavily Extract 的合成成功响应：parse_fetch（tavily）取首条非空 raw_content。 */
export function tavilyExtractResponse(url) {
  return { results: [{ url: url ?? "http://target.test/page", raw_content: "# Synthetic Tavily extract content\n\nSTAGE5-TV-BODY" }] };
}

/**
 * 启动桩。返回 { server, port, requests, reset, close }。
 * requests 是收到的全部请求（同日志行的对象），供场景 / 单测按 kind 计数。
 */
export async function startStub({ port = 0, log = null } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let body = null;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        /* 非 JSON body（如预检 GET）按空处理 */
      }
      const reqPath = String(req.url ?? "").split("?")[0];
      const record = {
        kind: classify(req.method, req.url),
        method: req.method,
        path: reqPath,
        authorization: req.headers.authorization ? "<present>" : null,
        body,
      };
      requests.push(record);
      if (log) {
        mkdirSync(path.dirname(log), { recursive: true });
        appendFileSync(log, JSON.stringify(record) + "\n");
      }
      const json = (payload) => {
        res.writeHead(200, { "content-type": "application/json", connection: "close" });
        res.end(JSON.stringify(payload));
      };
      const html = (text) => {
        const bodyText = text;
        res.writeHead(200, {
          "content-type": "text/html",
          "content-length": Buffer.byteLength(bodyText),
          connection: "close",
        });
        // HEAD（预检第一跳）只回 headers 不回 body；GET（预检第二跳）回正文。
        res.end(req.method === "HEAD" ? undefined : bodyText);
      };
      if (record.kind === "deepseek-search") return json(deepseekSearchResponse());
      if (record.kind === "deepseek-fetch") return json(deepseekFetchResponse());
      if (record.kind === "tavily-search") return json(tavilySearchResponse());
      if (record.kind === "tavily-extract") return json(tavilyExtractResponse(body?.urls?.[0]));
      return html("<html><body>synthetic target page</body></html>\n");
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const reset = () => {
    requests.length = 0;
    if (log) {
      mkdirSync(path.dirname(log), { recursive: true });
      writeFileSync(log, "");
    }
  };
  return {
    server,
    port: server.address().port,
    requests,
    reset,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : null;
  };
  const stub = await startStub({
    port: Number(value("--port") ?? process.env.LUMIR_WEB_STUB_PORT ?? DEFAULT_PORT),
    log: value("--log"),
  });
  console.log(`web-stub listening on http://127.0.0.1:${stub.port}`);
  process.on("SIGTERM", () => stub.close().then(() => process.exit(0)));
}
