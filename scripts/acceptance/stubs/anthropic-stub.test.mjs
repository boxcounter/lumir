// 桩的自测（节点 test：不起 app、不碰外部网络；端口用 0 由系统分配）。
// 这里的每条「违规 ⇒ 400」断言就是桩作为验收 oracle 的反向必红：桩若放过违规请求，场景就会假绿。
import test from "node:test";
import assert from "node:assert/strict";
import { startStub, PREFIX_MISMATCH_MESSAGE } from "./anthropic-stub.mjs";

const HEADERS = { "content-type": "application/json", "x-api-key": "synthetic", "anthropic-version": "2026-10-21" };

async function post(stub, body, headers = HEADERS) {
  const response = await fetch(`http://127.0.0.1:${stub.port}/v1/messages`, { method: "POST", headers, body: JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, text, json: response.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null };
}

function events(sse) {
  return sse.split("\n\n").filter(Boolean).map((chunk) => JSON.parse(chunk.split("\n").find((l) => l.startsWith("data:")).slice(5)));
}

/** 把一段 SSE 还原成 assistant 内容块（思考块带 signature，tool_use 带解析后的 input）。 */
function contentOf(sse) {
  const blocks = [];
  for (const e of events(sse)) {
    if (e.type === "content_block_start") blocks[e.index] = { ...e.content_block, _json: "" };
    if (e.type === "content_block_delta") {
      const b = blocks[e.index];
      if (e.delta.type === "thinking_delta") b.thinking += e.delta.thinking;
      if (e.delta.type === "signature_delta") b.signature = e.delta.signature;
      if (e.delta.type === "text_delta") b.text += e.delta.text;
      if (e.delta.type === "input_json_delta") b._json += e.delta.partial_json;
    }
  }
  return blocks.map((b) => { const { _json, ...rest } = b; if (rest.type === "tool_use") rest.input = JSON.parse(_json || "{}"); return rest; });
}

const user = (text) => ({ role: "user", content: [{ type: "text", text }] });
const base = (messages, extra = {}) => ({ model: "claude-synthetic", max_tokens: 1000, stream: true, messages, ...extra });

test("请求头与基本字段：缺 x-api-key / 缺 version / 带 Authorization / 缺 max_tokens / 带 temperature / 末条非 user 都是 400 或 401", async () => {
  const stub = await startStub();
  try {
    assert.equal((await post(stub, base([user("hi")]))).status, 200);
    assert.equal((await post(stub, base([user("hi")]), { "content-type": "application/json", "anthropic-version": "x" })).status, 401);
    assert.equal((await post(stub, base([user("hi")]), { "content-type": "application/json", "x-api-key": "k" })).status, 400);
    assert.equal((await post(stub, base([user("hi")]), { ...HEADERS, authorization: "Bearer k" })).status, 400);
    assert.equal((await post(stub, { model: "m", messages: [user("hi")] })).status, 400);
    assert.equal((await post(stub, base([user("hi")], { temperature: 1 }))).status, 400);
    assert.equal((await post(stub, base([user("hi"), { role: "assistant", content: [{ type: "text", text: "a" }] }]))).status, 400);
    assert.equal((await post(stub, base([{ role: "user", content: [{ type: "text", text: "" }] }]))).status, 400, "空文本块被拒");
  } finally { await stub.close(); }
});

test("思考块 + 并行 tool_use：原样回带 ⇒ 200；改一字节 / 多一个本地字段 / 漏回带 tool_result / tool_result 在 text 之后 ⇒ 400", async () => {
  const stub = await startStub();
  try {
    const first = await post(stub, base([user("STUB-TOOLS 列目录")]));
    assert.equal(first.status, 200);
    const content = contentOf(first.text);
    const thinking = content.filter((b) => b.type === "thinking").map(({ type, thinking, signature }) => ({ type, thinking, signature }));
    const uses = content.filter((b) => b.type === "tool_use");
    assert.equal(thinking.length, 2);
    assert.equal(uses.length, 2);
    const assistant = { role: "assistant", content: [thinking[0], { type: "text", text: "STUB-TOOL-INTRO 我先看看目录。" }, uses[0], thinking[1], uses[1]] };
    const results = { role: "user", content: uses.map((u) => ({ type: "tool_result", tool_use_id: u.id, content: "ok" })) };
    const history = [user("STUB-TOOLS 列目录"), assistant, results];
    const ok = await post(stub, base(history));
    assert.equal(ok.status, 200);
    assert.match(ok.text, /STUB-FINAL/);
    // 反向必红 1：改一个字符的签名。
    const tampered = structuredClone(history);
    tampered[1].content[0].signature = tampered[1].content[0].signature.replace("SIG", "SIX");
    const r1 = await post(stub, base(tampered));
    assert.equal(r1.status, 400);
    assert.ok(r1.json.error.message.includes(PREFIX_MISMATCH_MESSAGE.slice(0, 60)));
    // 反向必红 2：思考块多带本地定位字段 at（客户端泄漏本地字段）。
    const leaked = structuredClone(history);
    leaked[1].content[0].at = 0;
    assert.equal((await post(stub, base(leaked))).status, 400);
    // 反向必红 3：漏回带一个 tool_result。
    const missing = structuredClone(history);
    missing[2].content.pop();
    const r3 = await post(stub, base(missing));
    assert.equal(r3.status, 400);
    assert.match(r3.json.error.message, /tool_result/);
    // 反向必红 4：tool_result 排在 text 之后。
    const late = structuredClone(history);
    late[2].content.unshift({ type: "text", text: "先说一句" });
    assert.equal((await post(stub, base(late))).status, 400);
    // 正向对照：text 排在 tool_result 之后合法（steer 并入形态）。
    const steer = structuredClone(history);
    steer[2].content.push({ type: "text", text: "改做别的" });
    assert.equal((await post(stub, base(steer))).status, 200);
  } finally { await stub.close(); }
});

test("思考块顺序：交换两个思考块 / 把思考块挪到 text 之前 / 漏中间一个思考块 ⇒ 400；整体丢弃思考块合法", async () => {
  const stub = await startStub();
  try {
    const first = await post(stub, base([user("STUB-TOOLS 列目录")]));
    const content = contentOf(first.text);
    const [t0, t1] = content.filter((b) => b.type === "thinking").map(({ type, thinking, signature }) => ({ type, thinking, signature }));
    const [u0, u1] = content.filter((b) => b.type === "tool_use");
    const text = { type: "text", text: "STUB-TOOL-INTRO 我先看看目录。" };
    const results = { role: "user", content: [u0, u1].map((u) => ({ type: "tool_result", tool_use_id: u.id, content: "ok" })) };
    const withOrder = (blocks) => base([user("STUB-TOOLS 列目录"), { role: "assistant", content: blocks }, results]);
    assert.equal((await post(stub, withOrder([t0, text, u0, t1, u1]))).status, 200, "原顺序合法");
    assert.equal((await post(stub, withOrder([t1, text, u0, t0, u1]))).status, 400, "交换两个思考块");
    assert.equal((await post(stub, withOrder([text, t0, u0, t1, u1]))).status, 400, "思考块挪到 text 之后");
    assert.equal((await post(stub, withOrder([t0, text, u0, u1]))).status, 400, "漏掉中间的思考块");
    assert.equal((await post(stub, withOrder([text, u0, u1]))).status, 200, "整体丢弃思考块合法");
  } finally { await stub.close(); }
});

test("STUB-OVERLOAD 第一次 529 第二次正常；STUB-CACHE-REJECT 仅在带顶层 cache_control 时 400；STUB-MISMATCH 见思考块即 400", async () => {
  const stub = await startStub();
  try {
    const a = await post(stub, base([user("STUB-OVERLOAD")]));
    assert.equal(a.status, 529);
    assert.equal(a.json.error.type, "overloaded_error");
    assert.equal((await post(stub, base([user("STUB-OVERLOAD")]))).status, 200);
    const rejected = await post(stub, base([user("STUB-CACHE-REJECT")], { cache_control: { type: "ephemeral" } }));
    assert.equal(rejected.status, 400);
    assert.match(rejected.json.error.message, /cache_control/);
    assert.equal((await post(stub, base([user("STUB-CACHE-REJECT")]))).status, 200);
    const first = await post(stub, base([user("STUB-TOOLS")]));
    const content = contentOf(first.text);
    const thinking = content.filter((b) => b.type === "thinking").map(({ type, thinking, signature }) => ({ type, thinking, signature }));
    const uses = content.filter((b) => b.type === "tool_use");
    const withThinking = [user("STUB-TOOLS"), { role: "assistant", content: [thinking[0], uses[0], thinking[1], uses[1]] }, { role: "user", content: [...uses.map((u) => ({ type: "tool_result", tool_use_id: u.id, content: "x" })), { type: "text", text: "STUB-MISMATCH" }] }];
    assert.equal((await post(stub, base(withThinking))).status, 400);
    const dropped = structuredClone(withThinking);
    dropped[1].content = dropped[1].content.filter((b) => b.type !== "thinking");
    assert.equal((await post(stub, base(dropped))).status, 200, "丢弃思考块重发后正常");
  } finally { await stub.close(); }
});

test("缓存 usage：带顶层 cache_control 时首次回 creation、其后回 read；不带则全部算普通 input", async () => {
  const stub = await startStub();
  try {
    const usageOf = (sse) => events(sse).find((e) => e.type === "message_start").message.usage;
    const first = usageOf((await post(stub, base([user("a")], { cache_control: { type: "ephemeral" } }))).text);
    assert.ok(first.cache_creation_input_tokens > 0 && first.cache_read_input_tokens === 0);
    const second = usageOf((await post(stub, base([user("a")], { cache_control: { type: "ephemeral" } }))).text);
    assert.ok(second.cache_read_input_tokens > 0);
    const none = usageOf((await post(stub, base([user("a")]))).text);
    assert.equal(none.cache_read_input_tokens + none.cache_creation_input_tokens, 0);
  } finally { await stub.close(); }
});

// 跨场景复用的前提（change 2026-12-10 的 915 修复）：runner 靠 GET /__stub 认身份、POST /__reset 复位。
// 身份探针不能随便给「像桩」的答案；复位必须把进程级状态清回「本场首次请求」形态——915 的
// cache_write_tokens 非零断言依赖这一点（不清就读到上一场留下的缓存前缀）。
test("诊断面：GET /__stub 自报身份；POST /__reset 清回首次请求形态（缓存写读数重新从 0 起算）", async () => {
  const stub = await startStub();
  try {
    const who = await fetch(`http://127.0.0.1:${stub.port}/__stub`);
    assert.equal(who.status, 200);
    assert.equal((await who.json()).stub, "anthropic-stub");
    const usageOf = (sse) => events(sse).find((e) => e.type === "message_start").message.usage;
    const first = usageOf((await post(stub, base([user("a")], { cache_control: { type: "ephemeral" } }))).text);
    assert.ok(first.cache_creation_input_tokens > 0 && first.cache_read_input_tokens === 0);
    const second = usageOf((await post(stub, base([user("a")], { cache_control: { type: "ephemeral" } }))).text);
    assert.ok(second.cache_read_input_tokens > 0);
    const reset = await fetch(`http://127.0.0.1:${stub.port}/__reset`, { method: "POST" });
    assert.equal(reset.status, 200);
    const third = usageOf((await post(stub, base([user("a")], { cache_control: { type: "ephemeral" } }))).text);
    assert.ok(third.cache_creation_input_tokens > 0 && third.cache_read_input_tokens === 0, "复位后回到首次请求形态");
    // 复位路由只认 POST：GET 不得改状态（清签发表本身由下一条用例单独判）。
    assert.equal((await fetch(`http://127.0.0.1:${stub.port}/__reset`, { method: "GET" })).status, 404, "GET 不触发复位");
  } finally { await stub.close(); }
});

test("POST /__reset 清空签发表：复位前合法的思考块回带，复位后必须判 400", async () => {
  const stub = await startStub();
  try {
    const first = await post(stub, base([user("STUB-TOOLS 列目录")]));
    assert.equal(first.status, 200);
    const content = contentOf(first.text);
    const thinking = content.filter((b) => b.type === "thinking").map(({ type, thinking, signature }) => ({ type, thinking, signature }));
    const uses = content.filter((b) => b.type === "tool_use");
    const history = [
      user("STUB-TOOLS 列目录"),
      { role: "assistant", content: [thinking[0], { type: "text", text: "STUB-TOOL-INTRO 我先看看目录。" }, uses[0], thinking[1], uses[1]] },
      { role: "user", content: uses.map((u) => ({ type: "tool_result", tool_use_id: u.id, content: "ok" })) },
    ];
    assert.equal((await post(stub, base(history))).status, 200, "复位前回带本桩签发的思考块合法");
    assert.equal((await fetch(`http://127.0.0.1:${stub.port}/__reset`, { method: "POST" })).status, 200);
    const replay = await post(stub, base(history));
    assert.equal(replay.status, 400, "复位后上一场的思考块不得再被认作本桩签发");
    assert.ok(replay.json.error.message.includes(PREFIX_MISMATCH_MESSAGE.slice(0, 60)));
  } finally { await stub.close(); }
});
