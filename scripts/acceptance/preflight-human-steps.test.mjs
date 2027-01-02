// scripts/acceptance/preflight-human-steps.test.mjs —— 开工预检主干的自测（change add-preflight-human-steps-jan01）。
// 适配用注入的假端口，不读任何真实授权存储。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { EXIT_HUMAN, EXIT_OK, EXIT_USAGE, humanStepsFromTasks, parseArgs, preflight, render, targetsFromTasks } from "./preflight-human-steps.mjs";
import { discoverConsentPort, normalizeReadings, UNKNOWN_PORT } from "./lib/consent-port.mjs";

const TASKS = [
  "# Tasks: x",
  "## 4. 真机验收",
  "- [ ] 4.2 真机首跑：LUMIR_ACCEPTANCE_BUNDLE=\"/w/Lumir.app\" node scripts/acceptance/run.mjs 12",
  "> 说明行里的 LUMIR_ACCEPTANCE_BUNDLE=/not/a/task 不算",
  "## 人工步骤",
  "- [ ] H1 批准本次开发版的应用访问。时点：开工即申请。对应 4.2。程序：`/w/target/debug/lumir`（本次开发版）",
  "- [x] H2 已做完的一项。时点：Alex 在场时",
  "- [ ] H3 拼音输入 15 秒窗口 ×3。时点：Alex 在场时。对应 4.3",
  "## 5. 验证",
].join("\n");

const fakePort = (map) => ({ name: "fake", description: "假适配", async read(ts) { return ts.map((t) => ({ target: t, status: map[t.path] ?? "unapproved", keyedBy: "path", key: t.path })); } });

test("targetsFromTasks：段内「程序：」+ 段外任务行的 LUMIR_ACCEPTANCE_BUNDLE；引用块不算", () => {
  assert.deepEqual(targetsFromTasks(TASKS), [
    { path: "/w/Lumir.app" },
    { path: "/w/target/debug/lumir", label: "本次开发版" },
  ]);
});

test("humanStepsFromTasks：原样列出 H 行与勾选状态", () => {
  assert.deepEqual(humanStepsFromTasks(TASKS).map((s) => [s.id, s.done]), [["H1", false], ["H2", true], ["H3", false]]);
  assert.deepEqual(humanStepsFromTasks("# 没有段"), []);
});

test("render：全部已批且无未完成步骤 ⇒ 退出码 0", () => {
  const r = render({ port: fakePort({}), readings: [{ target: { path: "/a" }, status: "always", keyedBy: "path", key: "/a" }], steps: [] }, { root: "/r", home: "/h" });
  assert.equal(r.exitCode, EXIT_OK);
  assert.match(r.text, /^  专注模式 \/ 免打扰：缺证/m);
  assert.match(r.text, /^PREFLIGHT RESULT 已批 1 · 仅某会话 0 · 未批 0 · 未知 0  退出码 0$/m);
});

test("render：每种需要人的状态都让退出码变 3，末两行机器可读", () => {
  for (const status of ["other-session", "unapproved", "unknown", "denied"]) {
    const r = render({ port: fakePort({}), readings: [{ target: { path: "/a" }, status }], steps: [] }, { root: "/r", home: "/h" });
    assert.equal(r.exitCode, EXIT_HUMAN, status);
    const lines = r.text.split("\n");
    assert.match(lines.at(-2), /^PREFLIGHT HUMAN /);
    assert.match(lines.at(-1), /^PREFLIGHT RESULT /);
  }
  const stepOnly = render({ port: fakePort({}), readings: [], steps: [{ id: "H1", done: false, text: "x" }] }, {});
  assert.equal(stepOnly.exitCode, EXIT_HUMAN);
  const doneStep = render({ port: fakePort({}), readings: [], steps: [{ id: "H1", done: true, text: "x" }] }, {});
  assert.equal(doneStep.exitCode, EXIT_OK);
});

test("preflight：--tasks 端到端（假适配），路径里的仓库根写成占位", async () => {
  const r = await preflight(["--tasks", "t.md"], {
    env: {}, root: "/w", home: "/h", readFile: () => TASKS,
    adapters: [{ name: "fake", detect: () => fakePort({ "/w/Lumir.app": "always" }) }],
  });
  assert.equal(r.exitCode, EXIT_HUMAN);
  assert.match(r.text, /^preflight: harness=fake/);
  assert.match(r.text, /总是允许.*按路径 <仓库>\/Lumir\.app/);
  assert.match(r.text, /未批.*本次开发版.*→ 开工即申请/);
  assert.match(r.text, /「人工步骤」段另有 2 项：H1 .*；H3 /);
  assert.match(r.text, /PREFLIGHT HUMAN 需要 Alex 现在点同意的 1 项：本次开发版 应用访问/);
  assert.match(r.text, /PREFLIGHT RESULT 已批 1 · 仅某会话 0 · 未批 1 · 未知 0  退出码 3/);
  assert.doesNotMatch(r.text, /\/w\//);
});

test("无适配的 harness：一律未知，退出码 3，不报已批", async () => {
  const r = await preflight(["--target", "/w/x/lumir"], { env: {}, adapters: [], root: "/w", home: "/h" });
  assert.equal(r.exitCode, EXIT_HUMAN);
  assert.match(r.text, /^preflight: harness=未识别（没有适配实现）/);
  assert.match(r.text, /未知.*<仓库>\/x\/lumir.*→ 按需人工确认/);
  assert.match(r.text, /PREFLIGHT HUMAN 无法判断的 1 项/);
  assert.match(r.text, /PREFLIGHT RESULT 已批 0 · 仅某会话 0 · 未批 0 · 未知 1  退出码 3/);
});

test("端口兜底：detect 抛错 / 读数越出闭集 / read 抛错都落到未知", async () => {
  const p = await discoverConsentPort([{ name: "boom", detect() { throw new Error("x"); } }], {});
  assert.equal(p.name, "unknown");
  assert.match(p.description, /boom: x/);
  assert.equal(await discoverConsentPort([], {}), UNKNOWN_PORT);
  const t = [{ path: "/a" }, { path: "/b" }];
  assert.deepEqual(normalizeReadings(t, [{ status: "approved" }]).map((r) => r.status), ["unknown", "unknown"]);
  const r = await preflight(["--target", "/a"], { env: {}, root: "/w", home: "/h", adapters: [{ name: "x", detect: () => ({ name: "x", read: async () => { throw new Error("disk"); } }) }] });
  assert.match(r.text, /未知 1/);
});

test("参数错误 ⇒ 退出码 2", async () => {
  assert.ok(parseArgs([]).error);
  assert.ok(parseArgs(["--target"]).error);
  assert.ok(parseArgs(["--bogus"]).error);
  assert.equal((await preflight([], { adapters: [] })).exitCode, EXIT_USAGE);
  assert.equal((await preflight(["--tasks", "nope.md"], { adapters: [], readFile: () => { const e = new Error("x"); e.code = "ENOENT"; throw e; } })).exitCode, EXIT_USAGE);
});

test("主干不出现 harness 专有名词（适配只经注册表注入）", () => {
  for (const f of ["preflight-human-steps.mjs", "lib/consent-port.mjs"]) {
    const text = readFileSync(new URL("./" + f, import.meta.url), "utf8");
    assert.doesNotMatch(text, /\bdsh\b|DSH|\bcua\b/i, f);
  }
});
