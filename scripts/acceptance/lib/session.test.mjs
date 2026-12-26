import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { Evidence } from "./evidence.mjs";
import { runScenario } from "./execute.mjs";
import { InfraError, repoRoot } from "./util.mjs";
import { AGENT_MODE_ENV, DRIVER_ENV } from "./cu.mjs";
import { sessionGuards, sessionIds, sessionPlan, sessionRequested } from "./session-plan.mjs";

async function temp(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "session-check-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test("只接收明确选择的独立会话：没有外部驱动替代或隐式降级", () => {
  assert.equal(sessionRequested({}), false);
  assert.equal(sessionRequested({ [AGENT_MODE_ENV]: "1" }), true);
  assert.equal(sessionRequested({ [AGENT_MODE_ENV]: "1", [DRIVER_ENV]: "existing" }), false);
});

test("命令行：列出两项、拒绝未审查场景、无会话对象不得产生结果", async (t) => {
  const root = await temp(t);
  const env = { ...process.env, [DRIVER_ENV]: "", [AGENT_MODE_ENV]: "1", LUMIR_ACCEPTANCE_RESULTS: root };
  const cli = (...args) => spawnSync(process.execPath, ["scripts/acceptance/run.mjs", ...args], { cwd: repoRoot(), env, encoding: "utf8" });
  const list = cli("--list");
  assert.equal(list.status, 0, list.stderr);
  for (const id of sessionIds) assert.ok(list.stdout.includes(id));
  // 负对照必须在主线也存在：否则会因筛选无命中退出，根本没走到会话权限判据。
  const unsupported = "08c-crash-recovery";
  assert.equal(list.stdout.includes(unsupported), false);
  const no = cli("--list", unsupported);
  assert.equal(no.status, 2);
  assert.match(no.stdout, /未支持/);
  const detached = cli("09b");
  assert.equal(detached.status, 2);
  assert.match(detached.stdout, /runSessionAcceptance/);
  assert.deepEqual(await readdir(root), []);
});

test("场景指纹变化不继承许可，禁用未知操作", async (t) => {
  const root = await temp(t);
  const file = path.join(root, "example.md");
  await writeFile(file, "changed");
  assert.throws(() => sessionPlan(sessionIds[0], file), /内容已变/);
  assert.throws(() => sessionPlan("unknown", file), /未支持/);
  for (const id of sessionIds) {
    const plan = sessionPlan(id, path.join(repoRoot(), "scripts/acceptance/scenarios", `${id}.md`));
    assert.equal(plan.focusOnly, id === "09b-keys-config");
  }
});

test("正式入口：未经审查的场景在桌面探测前拒绝，锁屏只产生独立 INVALID 结果", async (t) => {
  const root = await temp(t);
  const evidenceRoot = path.join(await realpath(root), ".local", "acceptance");
  await mkdir(evidenceRoot, { recursive: true });
  const old = [process.env[AGENT_MODE_ENV], process.env[DRIVER_ENV]];
  t.after(() => {
    for (const [i, key] of [AGENT_MODE_ENV, DRIVER_ENV].entries()) {
      if (old[i] === undefined) delete process.env[key];
      else process.env[key] = old[i];
    }
  });
  process.env[AGENT_MODE_ENV] = "1";
  delete process.env[DRIVER_ENV];
  const { runSessionAcceptance } = await import("../session.mjs");
  let observed = 0;
  const driver = { driver: "mock-session", toolVersion: "test-1",
    ready() { observed++; throw new InfraError("锁屏"); }, connect() { assert.fail("不得启动"); } };
  await assert.rejects(runSessionAcceptance({ driver, id: "08e-crash-pending-old-keeps-new", evidenceRoot }), /未支持/);
  assert.equal(observed, 0);
  const id = sessionIds[0];
  const result = await runSessionAcceptance({ driver, id, evidenceRoot });
  assert.equal(observed, 1);
  assert.equal(result.status, "INVALID");
  assert.equal(result.exitCode, 2);
  const meta = JSON.parse(await readFile(path.join(result.results, id, "meta.json")));
  assert.equal(meta.driver, driver.driver);
  assert.equal(meta.toolVersion, driver.toolVersion);
  assert.equal(meta.fingerprint, result.fingerprint);
  assert.equal((await readFile(path.join(result.results, id, "status.txt"), "utf8")).trim(), "INVALID");
});

test("会话目录偏离时失败，所有外部前台与系统输入兜底均被拒绝", async () => {
  const { verifySession, ...blocked } = sessionGuards({ vault: "not-an-absolute-vault", verify: assert.fail });
  await assert.rejects(verifySession, /隔离路径/);
  for (const fallback of Object.values(blocked)) assert.throws(fallback, InfraError);
});

test("会话输入不进入前台补救路径；失败和无效读数不会误判通过", async (t) => {
  const root = await temp(t);
  const calls = [];
  const cu = { driverLabel: "test-session", focusEditor: async () => calls.push("focused"),
    pressKey: async (_, chord) => { calls.push(chord); return { json: { dispatched: true } }; } };
  const evidence = new Evidence(root);
  const ctx = { cu, pid: 12, evidence, repoRoot: root, sessionInput: { focusOnly: true },
    verifySession: async () => {},
    readFrontmostPid() { throw Error("不允许抢前台"); } };
  const run = (steps) => runScenario(ctx, { id: "mock", item: 0, title: "check", file: path.join(root, "sample"), steps });
  const readStatus = async () => (await readFile(path.join(root,"mock/status.txt"),"utf8")).trim();
  const key = { do: "key", key: "cmd+s", name: "定向保存", expect: [{ file: { path: path.join(root, "absent"), exists: true } }] };
  await run([{ name: "聚焦", do: "clickEditor" }, key]);
  assert.deepEqual(calls, ["focused", "cmd+s"]);
  assert.equal(await readStatus(), "FAIL");
  await assert.rejects(run([{ ...key, channel: "cgevent" }]), InfraError);
  assert.equal(await readStatus(), "INVALID");
  await assert.rejects(run([{ name: "必须精确点击", do: "clickEditor", real: true }]), InfraError);
  assert.equal(await readStatus(), "INVALID");
  assert.deepEqual(calls, ["focused", "cmd+s"]);
});
