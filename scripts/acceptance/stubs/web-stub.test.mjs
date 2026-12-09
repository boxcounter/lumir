// 桩的自测（node:test：不起 app、不碰外部网络；端口用 0 由系统分配）。
// 这里的「路由 → 成功形状」断言就是桩作为验收 oracle 的正向判据：桩若回错形状，产品 provider
// 解析就会失败，场景的 ok:true 断言必红。同时覆盖 target 预检（HEAD/GET）与 kind 判别字段，
// 后者是场景「Tavily / DeepSeek 各一次、零新增」计数断言不串线的依据。
import test from "node:test";
import assert from "node:assert/strict";
import { classify, startStub } from "./web-stub.mjs";

async function post(stub, path, body) {
  const response = await fetch(`http://127.0.0.1:${stub.port}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer synthetic" },
    body: JSON.stringify(body),
  });
  return { status: response.status, json: await response.json() };
}

test("classify 按 method + path 分派，/search 与 /v1/tools/search 不串", () => {
  assert.equal(classify("POST", "/search"), "tavily-search");
  assert.equal(classify("POST", "/v1/tools/search"), "deepseek-search");
  assert.equal(classify("POST", "/extract"), "tavily-extract");
  assert.equal(classify("POST", "/v1/tools/fetch"), "deepseek-fetch");
  assert.equal(classify("GET", "/page"), "target");
  assert.equal(classify("HEAD", "/page"), "target");
});

test("四个 provider 端点各回对应后端的成功形状，且记录 kind", async () => {
  const stub = await startStub();
  try {
    const ds = await post(stub, "/v1/tools/search", { query: "q", count: 5, need_content: false });
    assert.equal(ds.status, 200);
    assert.equal(ds.json.results[0].title, "Synthetic DeepSeek result");
    assert.equal(ds.json.results[0].url, "http://target.test/page");

    const df = await post(stub, "/v1/tools/fetch", { url: "http://target.test/page" });
    assert.equal(df.status, 200);
    assert.match(df.json.content, /STAGE5-DS-BODY/);

    const tv = await post(stub, "/search", { query: "q" });
    assert.equal(tv.status, 200);
    assert.equal(tv.json.results[0].url, "http://target.test/page");
    assert.equal(tv.json.results[0].raw_content, "tv-body");

    const te = await post(stub, "/extract", { urls: ["http://target.test/page"] });
    assert.equal(te.status, 200);
    assert.match(te.json.results[0].raw_content, /STAGE5-TV-BODY/);

    const kinds = stub.requests.map((r) => r.kind);
    assert.deepEqual(kinds, ["deepseek-search", "deepseek-fetch", "tavily-search", "tavily-extract"]);
    assert.equal(stub.requests[0].authorization, "<present>", "Key 只记 <present>，不落原文");
    assert.equal(stub.requests[0].body.query, "q", "请求 body 完整保留");
  } finally {
    await stub.close();
  }
});

test("target 预检：HEAD 无正文、GET 回 text/html 正文，均记 target 且 authorization 为空", async () => {
  const stub = await startStub();
  try {
    const head = await fetch(`http://127.0.0.1:${stub.port}/page`, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("content-type"), "text/html");
    assert.equal(await head.text(), "", "HEAD 不回正文");

    const get = await fetch(`http://127.0.0.1:${stub.port}/page`, { method: "GET" });
    assert.equal(get.status, 200);
    assert.match(await get.text(), /synthetic target page/);

    assert.equal(stub.requests.length, 2);
    assert.equal(stub.requests[0].kind, "target");
    assert.equal(stub.requests[1].kind, "target");
    assert.equal(stub.requests[1].authorization, null, "预检不携带 Key");
  } finally {
    await stub.close();
  }
});

test("reset 清空内存请求并截断日志文件", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const log = path.join(os.tmpdir(), `web-stub-test-${process.pid}.jsonl`);
  const stub = await startStub({ log });
  try {
    await post(stub, "/search", { query: "q" });
    assert.equal(stub.requests.length, 1);
    assert.ok(fs.readFileSync(log, "utf8").includes('"kind":"tavily-search"'));
    stub.reset();
    assert.equal(stub.requests.length, 0, "reset 清空内存请求");
    assert.equal(fs.readFileSync(log, "utf8"), "", "reset 截断日志文件");
  } finally {
    await stub.close();
    fs.rmSync(log, { force: true });
  }
});
