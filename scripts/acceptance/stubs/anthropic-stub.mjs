#!/usr/bin/env node
// scripts/acceptance/stubs/anthropic-stub.mjs —— 合成的 Anthropic Messages 兼容桩端点
// （change add-harness-anthropic-messages-dec08，tasks 7.1）。
//
// 用途：给 `anthropic_messages` 方言做端到端验证，不需要任何 Key、不烧配额。它按 Anthropic 官方文档
// 的规则**校验请求**（出处见该 change 的 design.md §1），违规即回 400，因此客户端违规时场景会红：
//   F9  assistant 的 tool_use 之后必须紧跟 user 消息，其内容以全部对应的 tool_result 开头（tool_result 之前不得有 text）；
//   F10 最后一条消息必须是 user（不得预填）；
//   F11 回带的 thinking / redacted_thinking 块必须与本桩此前发出的**逐字节相同**（签名、文本），且**整条 assistant 消息里
//       块的顺序与类型序列必须等于桩当时发出的那一响应**（思考块与 text / tool_use 的相对位置不得改动；整体丢弃思考块合法），否则回 400，文案取官方的
//       「The block is bound to a different conversation」片段（F12）。
//   F1  必须带 x-api-key（或本桩以 --no-key 启动）与 anthropic-version 头，且不得带 Authorization。
//
// 回复由**最后一条 user 文本里的关键字**决定（无状态脚本，场景可重复运行）：
//   STUB-TOOLS      思考块 + 两个并行 tool_use（首轮）；收到 tool_result 之后回终答（含思考块）
//   STUB-OVERLOAD   该文本第一次出现回 HTTP 529 overloaded_error，第二次起正常（验证显式重试）
//   STUB-CACHE-REJECT 请求体带顶层 cache_control 时回 400，message 提到 cache_control（验证拒绝兜底文案）
//   STUB-MISMATCH   请求里只要带 thinking 块就回 F12 的 400（验证丢弃思考块重发一次）
//   其它            一句普通回答
// usage：请求带顶层 cache_control 时，首次回 cache_creation_input_tokens，其后同前缀回 cache_read_input_tokens。
//
// 用法：node scripts/acceptance/stubs/anthropic-stub.mjs [--port 4631 | env LUMIR_ANTHROPIC_STUB_PORT] [--log <jsonl 路径>] [--no-key]
// 场景侧：config.harness.rawProviders 里一条 preset=generic、wire_api=anthropic_messages、base_url=http://127.0.0.1:<port> 的条目。

import http from "node:http";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// 缺省端口刻意避开套件的 LUMIR_ACCEPTANCE_PORT（缺省 1430；各 worktree 批次另给 45xx 段）与 dev 端口；
// 可由 --port 或环境变量 LUMIR_ANTHROPIC_STUB_PORT 覆盖——但场景 915 的 rawProviders.base_url 是写死的
// （front-matter 没有端口占位符），覆盖端口时必须同步改场景里的 base_url。
export const DEFAULT_PORT = 4631;

/** 桩的身份 / 状态复位路由（2026-12-10）。
 *
 *  套件**不托管**本桩，桩进程会跨场景 / 跨 run 复用；它的**进程级状态**（缓存写读数、
 *  STUB-OVERLOAD 计数）会把上一次 run 的读数带进本场——2026-12-10 全量 sweep 的 915 现场：
 *  「cache_write_tokens 非零」的断言读到的其实是上一场留下的缓存前缀。runner 在场景起 app 之前
 *  先 GET IDENTITY_PATH 确认「这是个自报身份的合成桩」，再 POST RESET_PATH 复位一次；不是桩的
 *  端口不会被写状态。两条路由都是桩自己的诊断面，不参与 Messages 协议。 */
export const STUB_ID = "anthropic-stub";
export const IDENTITY_PATH = "/__stub";
export const RESET_PATH = "/__reset";

export const PREFIX_MISMATCH_MESSAGE =
  "messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to \"drop_block\".";

function sse(events) {
  return events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`).join("");
}

function lastUserText(messages) {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return "";
  const blocks = Array.isArray(last.content) ? last.content : [{ type: "text", text: String(last.content) }];
  return blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
}

function hasToolResult(messages) {
  const last = messages[messages.length - 1];
  return !!last && Array.isArray(last.content) && last.content.some((b) => b.type === "tool_result");
}

/** 一条 assistant 内容块序列的键序列：thinking 取其规范 JSON、text 取 "text"、tool_use 取 id——顺序校验用。 */
function blockKey(block) {
  if (block.type === "thinking") return JSON.stringify({ type: "thinking", thinking: block.thinking, signature: block.signature });
  if (block.type === "redacted_thinking") return JSON.stringify({ type: "redacted_thinking", data: block.data });
  if (block.type === "tool_use") return `tool_use:${block.id}`;
  return block.type;
}

/**
 * 按文档规则校验请求；返回 null = 合法，否则 { status, type, message }。
 * issued = 本桩已发出的思考块（JSON 串集合）；issuedSequences = 每个已发响应的块键序列（顺序校验）。
 */
export function validateRequest(body, headers, issued, options = {}, issuedSequences = []) {
  const bad = (message, type = "invalid_request_error", status = 400) => ({ status, type, message });
  if (!options.noKey && !headers["x-api-key"]) return bad("x-api-key header is required", "authentication_error", 401);
  if (!headers["anthropic-version"]) return bad("anthropic-version: header is required");
  if (headers["authorization"]) return bad("unexpected Authorization header");
  if (typeof body?.max_tokens !== "number") return bad("max_tokens: Field required");
  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length === 0) return bad("messages: at least one message is required");
  if (messages[messages.length - 1].role !== "user") return bad("This model does not support assistant message prefill. The conversation must end with a user message.");
  for (const forbidden of ["temperature", "top_p", "top_k"]) {
    if (forbidden in body) return bad(`${forbidden}: Extra inputs are not permitted`);
  }
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block.type === "text" && block.text === "") return bad(`messages.${i}.content: text content blocks must be non-empty`);
      if (block.type === "thinking" || block.type === "redacted_thinking") {
        if (message.role !== "assistant") return bad(`messages.${i}: thinking blocks are only valid in assistant messages`);
        const canonical = JSON.stringify(block.type === "thinking"
          ? { type: "thinking", thinking: block.thinking, signature: block.signature }
          : { type: "redacted_thinking", data: block.data });
        if (!issued.has(canonical) || Object.keys(block).length !== Object.keys(JSON.parse(canonical)).length) {
          return bad(PREFIX_MISMATCH_MESSAGE);
        }
      }
    }
    if (message.role === "assistant" && Array.isArray(message.content) && message.content.some((b) => b.type === "thinking" || b.type === "redacted_thinking")) {
      // 带思考块的 assistant 消息：块序列必须逐项等于桩发出过的某一响应（位置 / 类型 / 顺序都不得变）。
      const keys = message.content.map(blockKey);
      if (!issuedSequences.some((sequence) => sequence.length === keys.length && sequence.every((key, n) => key === keys[n]))) {
        return bad(`messages.${i}.content: ${PREFIX_MISMATCH_MESSAGE}`);
      }
    }
    if (message.role === "assistant") {
      const uses = message.content.filter((b) => b.type === "tool_use");
      if (uses.length > 0) {
        const next = messages[i + 1];
        const missing = "`tool_use` ids were found without `tool_result` blocks immediately after";
        if (!next || next.role !== "user" || !Array.isArray(next.content)) return bad(missing);
        const results = [];
        let sawNonResult = false;
        for (const block of next.content) {
          if (block.type === "tool_result") {
            if (sawNonResult) return bad(`messages.${i + 1}: tool_result blocks must come first, before any text`);
            results.push(block.tool_use_id);
          } else sawNonResult = true;
        }
        for (const use of uses) if (!results.includes(use.id)) return bad(missing);
      }
    }
  }
  return null;
}

/** 思考块签名：按**块身份**取固定值，不按进程内序号。
 *
 *  签名会被验收场景逐字断言（915 的两条留存判据），而本桩的进程跨场景 / 跨 run 复用（套件不托管它）：
 *  序号计数会让同一句话的签名随「这个桩进程服务过几次」漂成 0002+（2026-12-10 全量 sweep 的 915 现场——
 *  断言写死 0001，桩却已发到 0002）。固定值让「场景断言的签名」=「本次 run 实际发出的签名」，
 *  且不需要重置端点。签名仍是桩自己的不透明串，F11 的逐字节回带校验只看 issued 集合，不受影响。 */
function thinkingBlock(issued, text, signature) {
  const block = { type: "thinking", thinking: text, signature };
  issued.add(JSON.stringify(block));
  return block;
}

function usageFor(body, state) {
  const input = JSON.stringify(body.messages).length;
  if (body.cache_control) {
    const prefix = state.cacheWritten;
    state.cacheWritten = Math.max(state.cacheWritten, input);
    return prefix > 0
      ? { input_tokens: 12, cache_read_input_tokens: prefix, cache_creation_input_tokens: Math.max(0, input - prefix) }
      : { input_tokens: 12, cache_read_input_tokens: 0, cache_creation_input_tokens: input };
  }
  return { input_tokens: input, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
}

function textTurn(body, state, text, thinking) {
  const events = [["message_start", { message: { id: "msg_stub", type: "message", role: "assistant", content: [], model: body.model, stop_reason: null, usage: { ...usageFor(body, state), output_tokens: 1 } } }]];
  let index = 0;
  if (thinking) {
    events.push(["content_block_start", { index, content_block: { type: "thinking", thinking: "", signature: "" } }]);
    events.push(["content_block_delta", { index, delta: { type: "thinking_delta", thinking: thinking.thinking } }]);
    events.push(["content_block_delta", { index, delta: { type: "signature_delta", signature: thinking.signature } }]);
    events.push(["content_block_stop", { index }]);
    index += 1;
  }
  events.push(["content_block_start", { index, content_block: { type: "text", text: "" } }]);
  events.push(["content_block_delta", { index, delta: { type: "text_delta", text } }]);
  events.push(["content_block_stop", { index }]);
  events.push(["message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 20 } }]);
  events.push(["message_stop", {}]);
  return sse(events);
}

function toolTurn(body, state, issued, sequences) {
  const first = thinkingBlock(issued, "STUB-THINK-A 需要读两个文件。", "SIG-STUB-A==");
  const second = thinkingBlock(issued, "STUB-THINK-B 第二个文件。", "SIG-STUB-B==");
  const events = [["message_start", { message: { id: "msg_stub", type: "message", role: "assistant", content: [], model: body.model, stop_reason: null, usage: { ...usageFor(body, state), output_tokens: 1 } } }]];
  const think = (index, block) => {
    events.push(["content_block_start", { index, content_block: { type: "thinking", thinking: "", signature: "" } }]);
    events.push(["content_block_delta", { index, delta: { type: "thinking_delta", thinking: block.thinking } }]);
    events.push(["content_block_delta", { index, delta: { type: "signature_delta", signature: block.signature } }]);
    events.push(["content_block_stop", { index }]);
  };
  const use = (index, id, path) => {
    events.push(["content_block_start", { index, content_block: { type: "tool_use", id, name: "vault_list", input: {} } }]);
    events.push(["content_block_delta", { index, delta: { type: "input_json_delta", partial_json: "" } }]);
    events.push(["content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify({ path }) } }]);
    events.push(["content_block_stop", { index }]);
  };
  sequences.push([blockKey(first), "text", "tool_use:toolu_stub_01", blockKey(second), "tool_use:toolu_stub_02"]);
  think(0, first);
  events.push(["content_block_start", { index: 1, content_block: { type: "text", text: "" } }]);
  events.push(["content_block_delta", { index: 1, delta: { type: "text_delta", text: "STUB-TOOL-INTRO 我先看看目录。" } }]);
  events.push(["content_block_stop", { index: 1 }]);
  use(2, "toolu_stub_01", ".");
  think(3, second);
  use(4, "toolu_stub_02", ".");
  events.push(["message_delta", { delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 60 } }]);
  events.push(["message_stop", {}]);
  return sse(events);
}

/**
 * 启动桩。返回 { server, port, requests, close }：requests 是收到的全部请求（headers + body），
 * 场景 / 单测据此断言「客户端到底发了什么」。
 */
export async function startStub({ port = 0, log = null, noKey = false } = {}) {
  const issued = new Set();
  const sequences = [];
  const seenTexts = new Map();
  const state = { cacheWritten: 0 };
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let body = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* 非 JSON 体按空处理，校验会拒 */ }
      const record = { method: req.method, url: req.url, headers: req.headers, body };
      requests.push(record);
      if (log) appendFileSync(log, JSON.stringify({ url: req.url, headers: { "x-api-key": req.headers["x-api-key"] ? "<present>" : null, "anthropic-version": req.headers["anthropic-version"] ?? null, authorization: req.headers.authorization ? "<present>" : null }, body }) + "\n");
      const fail = (status, type, message) => {
        res.writeHead(status, { "content-type": "application/json", "request-id": "req_stub_" + requests.length });
        res.end(JSON.stringify({ type: "error", error: { type, message }, request_id: "req_stub_" + requests.length }));
      };
      // 诊断面（不参与 Messages 协议）：身份探针与进程级状态复位。只收 GET / POST，避免别的写法误触发。
      if (req.method === "GET" && req.url === IDENTITY_PATH) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ stub: STUB_ID }));
      }
      if (req.method === "POST" && req.url === RESET_PATH) {
        issued.clear();
        sequences.length = 0;
        seenTexts.clear();
        state.cacheWritten = 0;
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ ok: true }));
      }
      if (req.method !== "POST" || req.url !== "/v1/messages") return fail(404, "not_found_error", "no route " + req.url);
      const invalid = validateRequest(body, req.headers, issued, { noKey }, sequences);
      if (invalid) return fail(invalid.status, invalid.type, invalid.message);
      const text = lastUserText(body.messages);
      const key = text.match(/STUB-[A-Z-]+/)?.[0] ?? "";
      if (key === "STUB-OVERLOAD") {
        const n = (seenTexts.get(text) ?? 0) + 1;
        seenTexts.set(text, n);
        if (n === 1) return fail(529, "overloaded_error", "Overloaded");
      }
      if (key === "STUB-CACHE-REJECT" && body.cache_control) return fail(400, "invalid_request_error", "cache_control: Extra inputs are not permitted");
      const hasThinking = body.messages.some((m) => Array.isArray(m.content) && m.content.some((b) => b.type === "thinking" || b.type === "redacted_thinking"));
      if (key === "STUB-MISMATCH" && hasThinking) return fail(400, "invalid_request_error", PREFIX_MISMATCH_MESSAGE);
      res.writeHead(200, { "content-type": "text/event-stream", "request-id": "req_stub_" + requests.length });
      if (key === "STUB-TOOLS" && !hasToolResult(body.messages)) return res.end(toolTurn(body, state, issued, sequences));
      if (hasToolResult(body.messages)) {
        const closing = thinkingBlock(issued, "STUB-THINK-C 汇总。", "SIG-STUB-C==");
        sequences.push([blockKey(closing), "text"]);
        return res.end(textTurn(body, state, "STUB-FINAL 两个目录都看过了。", closing));
      }
      return res.end(textTurn(body, state, `STUB-ANSWER ${key || "普通回答"}`, null));
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    server,
    port: server.address().port,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const value = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
  const stub = await startStub({ port: Number(value("--port") ?? process.env.LUMIR_ANTHROPIC_STUB_PORT ?? DEFAULT_PORT), log: value("--log"), noKey: args.includes("--no-key") });
  console.log(`anthropic-stub listening on http://127.0.0.1:${stub.port}`);
  process.on("SIGTERM", () => stub.close().then(() => process.exit(0)));
}
