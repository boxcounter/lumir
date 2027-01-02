// runner 侧只读布局探针客户端 + 命令校验的机器测试（零依赖，node:test）。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { sendLayoutCommand, validateLayoutCommand, waitLayoutReady, waitLayoutReport, writeLayoutReport } from "./layout-probe.mjs";
import { acceptanceViteOverlay } from "../vite-probes.ts";

const withEnv = async (fn) => {
  const oldPort = process.env.LUMIR_ACCEPTANCE_PORT;
  const oldResults = process.env.LUMIR_ACCEPTANCE_RESULTS;
  const dir = await mkdtemp(path.join(os.tmpdir(), "lumir-layout-test-"));
  process.env.LUMIR_ACCEPTANCE_PORT = "54322";
  process.env.LUMIR_ACCEPTANCE_RESULTS = path.join(dir, "results");
  try {
    return await fn(dir);
  } finally {
    if (oldPort === undefined) delete process.env.LUMIR_ACCEPTANCE_PORT;
    else process.env.LUMIR_ACCEPTANCE_PORT = oldPort;
    if (oldResults === undefined) delete process.env.LUMIR_ACCEPTANCE_RESULTS;
    else process.env.LUMIR_ACCEPTANCE_RESULTS = oldResults;
    await rm(dir, { recursive: true, force: true });
  }
};

const fakeFetch = (handler) => {
  const old = globalThis.fetch;
  globalThis.fetch = handler;
  return () => {
    globalThis.fetch = old;
  };
};

test("layoutProbe 命令校验：id 与正整数 line", () => {
  assert.equal(validateLayoutCommand({ id: "x", line: 2 }), null);
  assert.match(validateLayoutCommand(null), /对象/);
  assert.match(validateLayoutCommand({ line: 2 }), /id/);
  assert.match(validateLayoutCommand({ id: "", line: 2 }), /id/);
  assert.match(validateLayoutCommand({ id: "x", line: 0 }), /line/);
  assert.match(validateLayoutCommand({ id: "x", line: 1.5 }), /line/);
});

test("layoutProbe 命令校验：可选 indent { markerLine, k, bodyUnits }（change show-list-leading-whitespace-dec12）", () => {
  assert.equal(validateLayoutCommand({ id: "x", line: 3, indent: { markerLine: 2, k: 3, bodyUnits: 3 } }), null);
  assert.equal(validateLayoutCommand({ id: "x", line: 3, indent: { markerLine: 2, k: 6, bodyUnits: 5.5 } }), null);
  assert.match(validateLayoutCommand({ id: "x", line: 3, indent: null }), /indent/);
  assert.match(validateLayoutCommand({ id: "x", line: 3, indent: { markerLine: 2, k: 3 } }), /bodyUnits/);
  assert.match(validateLayoutCommand({ id: "x", line: 3, indent: { markerLine: 0, k: 3, bodyUnits: 3 } }), /markerLine/);
  assert.match(validateLayoutCommand({ id: "x", line: 3, indent: { markerLine: 2, k: 2.5, bodyUnits: 3 } }), /indent\.k/);
  assert.match(validateLayoutCommand({ id: "x", line: 3, indent: { markerLine: 2, k: 3, bodyUnits: 3, tol: 1 } }), /未知键/);
});

test("layoutProbe 客户端：ready / command / report 的 HTTP 形状", async () => {
  await withEnv(async () => {
    const calls = [];
    const restore = fakeFetch(async (url, init) => {
      calls.push({ url: String(url), method: init?.method ?? "GET", body: init?.body });
      if (String(url).endsWith("/ready")) return new Response(JSON.stringify({ ready: true }), { status: 200 });
      if (String(url).endsWith("/command") && init?.method === "POST") return new Response("{}", { status: 202 });
      if (String(url).includes("/report?id=")) {
        return new Response(JSON.stringify({ id: "run-layout-1", line: 2, row_count: 3, wrapped: true }), { status: 200 });
      }
      return new Response("nope", { status: 404 });
    });
    try {
      await waitLayoutReady(1000);
      await sendLayoutCommand({ id: "run-layout-1", line: 2 });
      const report = await waitLayoutReport("run-layout-1", 1000);
      assert.deepEqual(report, { id: "run-layout-1", line: 2, row_count: 3, wrapped: true });
    } finally {
      restore();
    }
    assert.equal(calls[0].method, "GET");
    assert.match(calls[0].url, /\/__lumir-acceptance-layout\/ready$/);
    assert.equal(calls[1].method, "POST");
    assert.deepEqual(JSON.parse(calls[1].body), { id: "run-layout-1", line: 2 });
    assert.match(calls[2].url, /\/report\?id=run-layout-1$/);
  });
});

test("layoutProbe 命令非法时不下发（InfraError 前置）", async () => {
  await withEnv(async () => {
    const restore = fakeFetch(async () => new Response("{}", { status: 202 }));
    try {
      await assert.rejects(() => sendLayoutCommand({ id: "x", line: 0 }), /命令非法/);
    } finally {
      restore();
    }
  });
});

test("生产反向断言：layout / editor-witness 探针只在 serve + env 双开时注入（release dist 零标识）", async () => {
  const viteSrc = await readFile(new URL("../../../vite.config.ts", import.meta.url), "utf8");
  assert.match(viteSrc, /from "\.\/scripts\/acceptance\/vite-probes\.ts"/, "vite.config.ts 必须挂载 scripts/acceptance/vite-probes.ts");
  assert.match(viteSrc, /acceptanceViteOverlay\(\)/, "vite.config.ts 必须调用 acceptanceViteOverlay()");
  const src = await readFile(new URL("../vite-probes.ts", import.meta.url), "utf8");
  const gates = [
    { name: "Layout", env: "LAYOUT", fn: "LayoutProbe", plugin: "lumir-acceptance-layout", driver: "/scripts/acceptance/dev-probe/layout-probe-driver.mjs" },
    { name: "EditorWitness", env: "EDITOR_WITNESS", fn: "EditorWitnessProbe", plugin: "lumir-acceptance-editor-witness", driver: "/scripts/acceptance/dev-probe/editor-witness-driver.mjs" },
  ];
  for (const { name, env, fn, plugin, driver } of gates) {
    // 门：acceptanceRun（= LUMIR_ACCEPTANCE_PORT 在场）与显式 env=1 双开，普通 1420 dev 不可见。
    assert.ok(
      src.includes(`const acceptance${name} = acceptanceRun && env.LUMIR_ACCEPTANCE_${env} === "1";`),
      `acceptance${name} 门必须写成 acceptanceRun && env===1（漏掉 env 会让普通 dev 看到端点）`,
    );
    // 注册：条件表达式，只有门开才装插件。
    assert.ok(
      src.includes(`...(acceptance${name} ? [acceptance${fn}()] : []),`),
      `acceptance${fn}() 必须按 ...(acceptance${name} ? [...] : []) 注册（条件关闭时零插件）`,
    );
    // 插件体：apply:"serve"（生产构建不跑 configureServer）+ 注入驱动脚本 + 挂端点。
    const start = src.indexOf(`function acceptance${fn}()`);
    assert.ok(start >= 0, `找不到 function acceptance${fn}()`);
    const next = src.indexOf("function ", start + 1);
    const body = src.slice(start, next < 0 ? undefined : next);
    assert.ok(body.includes('apply: "serve" as const'), `${plugin} 必须 apply:"serve"（release dist 零驱动标识的结构保证）`);
    assert.ok(body.includes(driver), `${plugin} 必须注入 ${driver}`);
  }
});

test("layoutProbe 报告落隔离 env：<envHome>/lumir/acceptance/layout/<id>.jsonl", async () => {
  await withEnv(async (dir) => {
    const report = { id: "run-layout-1", line: 2, row_count: 3, wrapped: true };
    const file = await writeLayoutReport("run-layout-1", report);
    assert.equal(file, path.join(dir, "env", "lumir", "acceptance", "layout", "run-layout-1.jsonl"));
    assert.equal(await readFile(file, "utf8"), `${JSON.stringify(report)}\n`);
  });
});

test("layoutProbe 命令校验：可选 container（change show-quote-leading-whitespace-dec13）", () => {
  assert.equal(validateLayoutCommand({ id: "x", line: 3, container: { markerLine: 1, bar: true, band: true } }), null);
  assert.equal(validateLayoutCommand({ id: "x", line: 3, container: { extra: 2 } }), null);
  assert.equal(validateLayoutCommand({ id: "x", line: 3, container: { markerLine: 2, quoteList: true, k: 2, bodyUnits: 2 } }), null);
  assert.match(validateLayoutCommand({ id: "x", line: 3, container: { bar: true } }), /markerLine/);
  assert.match(validateLayoutCommand({ id: "x", line: 3, container: { markerLine: 2, quoteList: true } }), /quoteList/);
  assert.match(validateLayoutCommand({ id: "x", line: 3, container: { extra: -1 } }), /extra/);
  assert.match(validateLayoutCommand({ id: "x", line: 3, container: { markerline: 2 } }), /未知键/);
});

test("layoutProbe 命令校验：可选 wsMarks: true（change blank-line-whitespace-markers-dec19）", () => {
  assert.equal(validateLayoutCommand({ id: "x", line: 2, wsMarks: true }), null);
  assert.match(validateLayoutCommand({ id: "x", line: 2, wsMarks: false }), /wsMarks/);
  assert.match(validateLayoutCommand({ id: "x", line: 2, wsMarks: {} }), /wsMarks/);
});

test("reveal 读数命令校验（change native-drag-reveal-scenario-dec14）", () => {
  assert.equal(validateLayoutCommand({ id: "x", line: 3, reveal: { anchor: "之后", widgets: [".cm-lp-hr"], save: "a", against: "a" } }), null);
  assert.match(validateLayoutCommand({ id: "x", line: 3, reveal: {} }), /anchor/);
  assert.match(validateLayoutCommand({ id: "x", line: 3, reveal: { anchor: "a", bogus: 1 } }), /未知键/);
  assert.match(validateLayoutCommand({ id: "x", line: 3, reveal: { anchor: "a", widgets: [""] } }), /widgets/);
  assert.match(validateLayoutCommand({ id: "x", line: 3, reveal: { anchor: "a", save: "" } }), /save/);
});

test("验收探针按需注入：模块路径实际可读，生产与普通开发不挂载", async (t) => {
  const flags = ["IME", "VAULT_OPEN", "LAYOUT", "SCROLL_PROBE", "STYLE_PROBE", "QUOTE_PROBE", "PARTIAL_TREE", "EDITOR_WITNESS"];
  const seen = new Set();
  // partial-tree 在装配时会清旧记录，只传本测试新建的空目录。
  const home = await mkdtemp(path.join(os.tmpdir(), "probe-xdg-"));
  t.after(() => rm(home, { recursive: true }));
  const acceptance = { LUMIR_ACCEPTANCE_PORT: "1430", XDG_CONFIG_HOME: home };
  assert.equal(acceptanceViteOverlay(acceptance).plugins.length, 0);
  for (const flag of flags) {
    const enabled = { [`LUMIR_ACCEPTANCE_${flag}`]: "1" };
    assert.equal(acceptanceViteOverlay(enabled).plugins.length, 0);
    const { plugins } = acceptanceViteOverlay({ ...acceptance, ...enabled });
    assert.equal(plugins.length, 1, flag);
    assert.equal(plugins[0].apply, "serve");
    const modules = plugins[0].transformIndexHtml().filter((tag) => tag.attrs?.type === "module");
    assert.equal(modules.length, 1, flag);
    const src = modules[0].attrs?.src;
    assert.ok(src, flag);
    assert.match(src, /^\/scripts\/acceptance\/dev-probe\/[\w-]+\.mjs$/);
    assert.ok((await readFile(new URL(`../../..${src}`, import.meta.url), "utf8")).length > 0, src);
    seen.add(src);
  }
  assert.equal(seen.size, flags.length);
});
