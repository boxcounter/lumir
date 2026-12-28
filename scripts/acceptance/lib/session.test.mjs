import test from "node:test";
import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { Evidence } from "./evidence.mjs";
import { expectedAssertionCount, runScenario } from "./execute.mjs";
import { InfraError, repoRoot } from "./util.mjs";
import { AGENT_MODE_ENV, DRIVER_ENV } from "./cu.mjs";
import { sessionGuards, sessionIds, sessionActionPolicy, sessionPlan, sessionRequested } from "./session-plan.mjs";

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

test("命令行：列出受审候选、拒绝未审查场景、无会话对象不得产生结果", async (t) => {
  const root = await temp(t);
  const env = { ...process.env, [DRIVER_ENV]: "", [AGENT_MODE_ENV]: "1", LUMIR_ACCEPTANCE_RESULTS: root };
  const cli = (...args) => spawnSync(process.execPath, ["scripts/acceptance/run.mjs", ...args], { cwd: repoRoot(), env, encoding: "utf8" });
  const list = cli("--list");
  assert.equal(list.status, 0, list.stderr);
  for (const id of sessionIds) assert.ok(list.stdout.includes(id));
  const lines = list.stdout.trim().split("\n").filter(l => l.includes("会话候选"));
  assert.equal(lines.length, sessionIds.length);
  for (const line of lines) assert.match(line, /未执行.*历史对照.*不授予本次资格/);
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

test("只读笔记：精确候选清单，固定场景、回复和合成笔记；不得申请暂停安装版", async t => {
  const { sessionScenario, inspectSessionAcceptance, runSessionAcceptance } = await import("../session.mjs");
  const id = "71-harness-tool-loop-read";
  assert.deepEqual([...sessionIds].sort(), ["01-mermaid-click", "07c-external-reload", "09b-keys-config",
    "103-harness-tool-order", "104-harness-stop-immediacy", "104-harness-thinking-tool-order", "105-harness-wire-retention",
    "1304-harness-message-action-row-dec16", "1306-harness-round-single-block-dec17", "13b-toc-ctrl-g-dec11",
    "166-harness-auto-title-off", "167-harness-auto-title-provider-fallback", "18-vault-session-restore",
    "20-image-fallback", "23-image-first-open-width", "252-harness-activity-presence", "253-harness-vault-activity",
    "26-svg-scroll-stability",
    "34-restyle-theme-skeleton", "48-vault-registry-migration", "709-persistence-health-healthy", id, "80-pane-session-restore",
    "86-harness-pane-toggle", "875-harness-markdown-bold", "879-harness-stream-boundary-newline", "88-harness-turn-abort",
    "91-harness-pane-restore", "914-harness-anthropic-reasoning-roundtrip", "94-harness-thinking-absent", "95-harness-thinking-effort", "97-harness-stream-visible",
    "993-harness-plan-progress-dec16", "render-markdown", "render-table-degrade"]);
  await assert.rejects(sessionScenario("93-harness-thinking-blocks"), /未支持/);
  const { scenario, plan } = await sessionScenario(id);
  assert.equal(scenario.steps.length, 4);
  assert.equal(scenario.steps.flatMap(s => s.expect ?? []).length, 10);
  assert.equal(plan.sends, 1);
  const copy = await realpath(await temp(t));
  const file = path.join(copy, "scenarios", `${id}.md`);
  await mkdir(path.dirname(file));
  await mkdir(path.join(copy, "fixtures"));
  await writeFile(file, await readFile(scenario.file));
  const inputs = Object.keys(plan.inputs);
  assert.deepEqual(inputs.sort(), ["harness-mock-read.json", "harness-note.md"]);
  for (const name of inputs) {
    await writeFile(path.join(copy, "fixtures", name), await readFile(path.join(repoRoot(), "scripts/acceptance/fixtures", name)));
  }
  assert.equal(sessionPlan(id, file).sends, 1);
  const alias = path.join(copy, "scenarios", "same-link.md");
  await symlink(file, alias);
  assert.throws(() => sessionPlan(id, alias), /内容已变/);
  await link(file, path.join(copy, "same-hardlink.md"));
  assert.throws(() => sessionPlan(id, file), /内容已变/);
  await rm(path.join(copy, "same-hardlink.md"));
  for (const name of inputs) {
    const saved = path.join(copy, "fixtures", name);
    const bytes = await readFile(saved, "utf8");
    await writeFile(saved, bytes.replace("vault_read", "vault_patch") + " ");
    assert.throws(() => sessionPlan(id, file), /夹具/);
    await writeFile(saved, bytes);
  }
  await writeFile(file, (await readFile(file, "utf8")).replace("enabled: false", "enabled: true"));
  assert.throws(() => sessionPlan(id, file), /内容已变/);
  const env = [AGENT_MODE_ENV, DRIVER_ENV].map(k => [k, process.env[k]]);
  t.after(() => {
    for (const [k, v] of env) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
  process.env[AGENT_MODE_ENV] = "1";
  delete process.env[DRIVER_ENV];
  const evidenceRoot = path.join(copy, ".local/acceptance");
  await mkdir(evidenceRoot, { recursive: true });
  let access = 0;
  const driver = new Proxy({}, { get() { access++; throw new Error("不应接触宿主"); } });
  for (const run of [inspectSessionAcceptance, runSessionAcceptance]) {
    await assert.rejects(run({ id, driver, evidenceRoot, pauseInstalled: true }), /不得暂停/);
  }
  assert.equal(access, 0);
  assert.deepEqual(await readdir(evidenceRoot), []);
});


test("单库扩展：每项固定原件与合成输入，不继承其它场景的动作或暂停权限", async t => {
  const { sessionScenario, inspectSessionAcceptance, runSessionAcceptance } = await import("../session.mjs");
  const root = await realpath(await temp(t));
  const before = process.env[AGENT_MODE_ENV];
  const original = process.env[DRIVER_ENV];
  t.after(() => {
    for (const [k, v] of [[AGENT_MODE_ENV, before], [DRIVER_ENV, original]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  });
  process.env[AGENT_MODE_ENV] = "1";
  delete process.env[DRIVER_ENV];
  const evidenceRoot = path.join(root, ".local/acceptance");
  await mkdir(evidenceRoot, { recursive: true });
  const driver = new Proxy({}, { get() { assert.fail("不应查询桌面"); } });
  for (const [id, steps, checks, reads = 0] of [
    ["103-harness-tool-order", 4, 8, 1], ["105-harness-wire-retention", 4, 24, 1],
    ["1306-harness-round-single-block-dec17", 4, 4, 1], ["104-harness-stop-immediacy", 10, 22, 2],
    ["render-table-degrade", 3, 9], ["94-harness-thinking-absent", 5, 7],
    ["875-harness-markdown-bold", 6, 19], ["879-harness-stream-boundary-newline", 7, 16],
    ["88-harness-turn-abort", 7, 15], ["97-harness-stream-visible", 7, 16],
    ["914-harness-anthropic-reasoning-roundtrip", 8, 9],
    ["34-restyle-theme-skeleton", 6, 18], ["166-harness-auto-title-off", 5, 6],
    ["18-vault-session-restore", 1, 7], ["80-pane-session-restore", 2, 9],
    ["render-markdown", 5, 14], ["709-persistence-health-healthy", 2, 9],
    ["13b-toc-ctrl-g-dec11", 3, 5], ["20-image-fallback", 6, 19],
    ["01-mermaid-click", 2, 9], ["23-image-first-open-width", 3, 9], ["48-vault-registry-migration", 6, 17],
    ["26-svg-scroll-stability", 9, 17], ["95-harness-thinking-effort", 6, 14],
    ["86-harness-pane-toggle", 6, 24], ["91-harness-pane-restore", 10, 19],
    ["104-harness-thinking-tool-order", 10, 12, 1], ["167-harness-auto-title-provider-fallback", 4, 6],
    ["993-harness-plan-progress-dec16", 4, 5], ["1304-harness-message-action-row-dec16", 14, 18],
  ]) {
    const { scenario: s, plan } = await sessionScenario(id);
    const policy = await sessionActionPolicy(s);
    assert.equal(plan.readOnly, true);
    assert.equal(s.steps.length, steps);
    assert.equal(expectedAssertionCount(s), checks);
    assert.equal(policy.switchAfter, undefined);
    assert.equal(Boolean(policy.outline), id === "13b-toc-ctrl-g-dec11");
    assert.equal(Boolean(policy.imageBounds), ["20-image-fallback", "23-image-first-open-width"].includes(id));
    assert.equal(Boolean(policy.diagram), id === "01-mermaid-click");
    assert.equal(Boolean(policy.migration), id === "48-vault-registry-migration");
    assert.equal(Boolean(policy.pages), id === "26-svg-scroll-stability");
    assert.equal(Boolean(policy.effortFixture), id === "95-harness-thinking-effort");
    assert.equal(policy.emptyPane, id === "86-harness-pane-toggle" ? "toggle" :
      id === "91-harness-pane-restore" ? "return" : undefined);
    assert.equal(Boolean(policy.namingFallback), id === "167-harness-auto-title-provider-fallback");
    assert.deepEqual(policy.disclosures, id === "104-harness-thinking-tool-order" ? [0, 1, 0, 1] : undefined);
    if (id === "18-vault-session-restore" || id === "80-pane-session-restore") {
      assert.equal(policy.observeOnly, true);
      assert.equal(policy.restorePanes, id === "18-vault-session-restore" ? 1 : 2);
      assert.equal(policy.open, undefined);
      assert.ok(s.steps.every(step => ["waitFor", "sleep"].includes(step.do)));
    } else if (policy.emptyPane) {
      assert.equal(policy.observeOnly, true);
      assert.equal(policy.messages, undefined);
      assert.deepEqual(policy.keys, policy.emptyPane === "return" ? ["cmd+o", "cmd+o"] :
        ["cmd+shift+a", "cmd+shift+a", "cmd+shift+a", "alt+w"]);
      assert.throws(() => policy.keys.push("enter"), TypeError);
    } else if (policy.pages || policy.effortFixture) {
      assert.equal(policy.observeOnly, true);
      assert.equal(policy.messages, undefined);
      if (policy.pages) {
        assert.deepEqual(policy.pages, [...Array(17).fill("ctrl+v"), ...Array(5).fill("alt+v")]);
        assert.throws(() => policy.pages.push("enter"), TypeError);
      } else {
        assert.equal(policy.effortFixture, path.basename(s.config.harness.fixture));
        assert.ok(s.steps.every(step => ["click", "waitFor"].includes(step.do)));
      }
    } else if (policy.imageBounds || policy.outline || policy.diagram || policy.migration) {
      assert.equal(policy.observeOnly, true);
      assert.deepEqual(policy.files, s.fixtures);
      assert.equal(policy.files.length, policy.imageBounds ? 5 : 1);
      if (policy.migration) {
        assert.equal(s.teardown.length, 2);
        assert.equal(expectedAssertionCount({ ...s, teardown: [] }), 15);
        assert.equal(expectedAssertionCount({ steps: [], teardown: [{ file: { exists: true, has: "text" } }] }), 2);
      }
      assert.equal(policy.route.length, id === "23-image-first-open-width" ? 3 : 1);
      assert.equal(policy.messages, undefined);
      assert.equal(policy.sibling, undefined);
    } else if (id === "render-markdown" || id === "709-persistence-health-healthy") {
      assert.equal(policy.observeOnly, true);
      assert.equal(policy.messages, undefined);
      const panel = id === "709-persistence-health-healthy";
      assert.equal(!!policy.revealOnly, panel);
      assert.equal(!!plan.activity, panel);
      assert.equal(policy.sibling, panel ? undefined : "render-toml-yaml.md");
      assert.deepEqual(s.steps.map(step => step.do).filter(Boolean), panel ? ["keys"] : ["vaultWrite", "open"]);
    } else if (id === "render-table-degrade" || id === "34-restyle-theme-skeleton") {
      assert.equal(policy.observeOnly, true);
      assert.equal(policy.messages, undefined);
      assert.ok(s.steps.every(step => !step.do || ["record", "settle"].includes(step.do)));
    } else {
      const followup = id === "104-harness-stop-immediacy" || id === "914-harness-anthropic-reasoning-roundtrip";
      const stop = ["104-harness-stop-immediacy", "88-harness-turn-abort", "97-harness-stream-visible"].includes(id);
      const triple = id === "1304-harness-message-action-row-dec16";
      assert.equal(policy.stopAfter, triple ? 3 : stop ? 1 : undefined);
      assert.equal(policy.sends, triple ? 3 : followup ? 2 : 1);
      assert.deepEqual(policy.messages, s.steps.filter(step => step.do === "typeInNode").map(step => step.text));
      assert.equal(policy.readMock, path.basename(s.config.harness.fixture));
      const { responses } = JSON.parse(await readFile(s.config.harness.fixture, "utf8"));
      const calls = responses.flatMap(r => r.tool_calls ?? []);
      if (id === "993-harness-plan-progress-dec16") {
        assert.deepEqual(calls.map(c => c.name), ["update_plan"]);
        assert.equal(JSON.parse(calls[0].arguments).items.length, 2);
      } else {
        assert.equal(calls.length, reads);
        for (const call of calls) {
          assert.equal(call.name, "vault_read");
          assert.deepEqual(JSON.parse(call.arguments), { path: s.open });
        }
      }
    }
    await assert.rejects(sessionActionPolicy({ ...s, steps: s.steps.slice(1) }), /已审场景不符/);
    for (const run of [inspectSessionAcceptance, runSessionAcceptance]) {
      await assert.rejects(run({ id, driver, evidenceRoot, pauseInstalled: true }), /不得暂停/);
    }
    const base = path.join(root, id);
    const file = path.join(base, "scenarios", id + ".md");
    await mkdir(path.dirname(file), { recursive: true });
    await mkdir(path.join(base, "fixtures"));
    await writeFile(file, await readFile(s.file));
    for (const name of Object.keys(plan.inputs)) {
      await writeFile(path.join(base, "fixtures", name), await readFile(path.resolve(path.dirname(s.file), "../fixtures", name)));
    }
    assert.deepEqual(sessionPlan(id, file), plan);
    for (const name of Object.keys(plan.inputs)) {
      const input = path.join(base, "fixtures", name);
      const originalBytes = await readFile(input);
      await writeFile(input, Buffer.concat([originalBytes, Buffer.from(" ")]));
      assert.throws(() => sessionPlan(id, file), /夹具/);
      await writeFile(input, originalBytes);
    }
  }
  assert.deepEqual(await readdir(evidenceRoot), []);
});

test("只读笔记：受审文字与执行权限分开，替换解析对象或清单不能扩权", async () => {
  const { sessionScenario } = await import("../session.mjs");
  const { scenario } = await sessionScenario("71-harness-tool-loop-read");
  const requests = scenario.steps.filter(s => s.do === "typeInNode");
  const policy = await sessionActionPolicy(scenario);
  assert.deepEqual(policy.messages, [requests[0].text]);
  assert.equal(policy.sends, 1);
  assert.equal(policy.stopAfter, undefined);
  assert.equal(policy.switchAfter, undefined);
  assert.throws(() => policy.messages.push("extra"), TypeError);
  assert.throws(() => sessionIds.push("93-harness-thinking-blocks"), TypeError);
  await assert.rejects(sessionActionPolicy({}), InfraError);
  const { responses } = JSON.parse(await readFile(scenario.config.harness.fixture, "utf8"));
  const calls = responses.flatMap(r => r.tool_calls ?? []);
  assert.equal(responses.length, 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "vault_read");
  assert.deepEqual(JSON.parse(calls[0].arguments), { path: scenario.open });
  requests[0].text += " ";
  await assert.rejects(sessionActionPolicy(scenario), InfraError);
  assert.notEqual(policy.messages[0], requests[0].text);
});

test("迁移收尾判据：分别缺新注册项或残留旧目录时必须独立判红", async t => {
  // 单独验证原件两条文件断言，不伪造通过正式入口的迁移或桌面操作。
  const { sessionScenario } = await import("../session.mjs");
  const { scenario } = await sessionScenario("48-vault-registry-migration");
  const previous = process.env.LUMIR_ACCEPTANCE_RESULTS;
  t.after(() => {
    if (previous === undefined) delete process.env.LUMIR_ACCEPTANCE_RESULTS;
    else process.env.LUMIR_ACCEPTANCE_RESULTS = previous;
  });
  for (const error of ["none", "missing", "legacy"]) {
    const dir = await temp(t);
    const config = path.join(dir, "env/lumir");
    const results = path.join(dir, "results");
    process.env.LUMIR_ACCEPTANCE_RESULTS = results;
    await mkdir(path.join(config, "vault-registry"), { recursive: true });
    if (error !== "missing") await writeFile(path.join(config, "vault-registry/legacy-vault.json"), "{}");
    if (error === "legacy") await mkdir(path.join(config, "workspaces"));
    const evidence = new Evidence(results);
    const check = { id: "teardown-control", file: scenario.file, title: scenario.title, steps: [], teardown: scenario.teardown };
    const report = await runScenario({ cu: {}, evidence, repoRoot: repoRoot() }, check);
    assert.equal(report.status, error === "none" ? "PASS" : "FAIL");
    assert.deepEqual(report.records.filter(r => r.kind === "assert").map(r => r.ok), [error !== "missing", error !== "legacy"]);
  }
});

test("只读笔记：窗口读取后隔离失效，不再进入文件断言", async t => {
  const root = await temp(t);
  const evidence = new Evidence(root);
  let checks = 0;
  const verifySession = async () => {
    if (++checks === 2) throw new InfraError("隔离已失效");
  };
  const cu = { state: async () => ({ text: "ok", image: null }) };
  const step = { name: "核对留存", expect: [{ ax: { has: "ok" } }, { file: { path: "env:log", exists: true } }] };
  await assert.rejects(runScenario({ cu, evidence, repoRoot: root, pid: 12, sessionInput: {}, verifySession },
    { id: "mock", item: 0, title: "check", file: path.join(root, "sample"), steps: [step] }), /隔离已失效/);
  assert.equal(checks, 2);
  assert.equal(evidence.records.filter(r => r.kind === "assert" && r.ok).length, 1);
  assert.equal((await readFile(path.join(root, "mock/status.txt"), "utf8")).trim(), "INVALID");
});

test("会话活动候选：原始 22 步、34 条判据与固定的离线输入绑定", async (t) => {
  const { sessionScenario } = await import("../session.mjs");
  const id = "252-harness-activity-presence";
  const { scenario, plan } = await sessionScenario(id);
  assert.equal(scenario.steps.length, 22);
  assert.equal(scenario.steps.flatMap(s => s.expect ?? []).length, 34);
  assert.equal(plan.activity, true);
  assert.equal(plan.focusOnly, false);
  assert.equal(scenario.config.harness.provider, "mock");
  for (const other of ["994-harness-multisession-dec16", "19b-vault-switch-discard-keeps-other-vault-backup"]) {
    await assert.rejects(sessionScenario(other), /未支持/);
  }
  const copy = await realpath(await temp(t));
  const file = path.join(copy, "scenarios", `${id}.md`);
  await mkdir(path.dirname(file));
  await mkdir(path.join(copy, "fixtures"));
  await writeFile(file, await readFile(scenario.file));
  for (const name of ["harness-note.md", "harness-mock-activity.json"]) {
    const src = path.join(repoRoot(), "scripts/acceptance/fixtures", name);
    await writeFile(path.join(copy, "fixtures", name), await readFile(src));
  }
  assert.equal(sessionPlan(id, file).activity, true);
  for (const name of ["harness-note.md", "harness-mock-activity.json"]) {
    const f = path.join(copy, "fixtures", name);
    const original = await readFile(f);
    await writeFile(f, "changed");
    assert.throws(() => sessionPlan(id, file), /夹具/, name);
    await writeFile(f, original);
  }
  await writeFile(file, (await readFile(file, "utf8")).replace("cmd+shift+a", "cmd+q"));
  assert.throws(() => sessionPlan(id, file), /内容已变/);
});

test("会话活动：只允许单个定向面板键，不触发前台、系统事件或盲重试", async (t) => {
  const root = await temp(t);
  const calls = [];
  const cu = { driverLabel: "test-session", pressKey: async (_, k) => { calls.push(k); return { json: { dispatched: true } }; } };
  const ctx = { cu, evidence: new Evidence(root), pid: 12, repoRoot: root, verifySession: async () => {},
    sessionInput: { activity: true }, readFrontmostPid() { assert.fail("不允许抢前台"); } };
  const run = step => runScenario(ctx, { id: "mock", item: 0, title: "check", file: path.join(root, "sample"),
    steps: [{ name: "定向键", ...step }] });
  const keys = { do: "keys", keys: ["cmd+shift+a"], gapMs: 0 };
  await run(keys);
  assert.deepEqual(calls, ["cmd+shift+a"]);
  for (const step of [{ ...keys, channel: "cgevent" }, { ...keys, keys: ["cmd+q"] },
    { ...keys, keys: [...keys.keys, ...keys.keys] }, { ...keys, verify: {} },
    { do: "typeInNode", target: { role: "AXTextField" }, text: "act" },
    { do: "typeInNode", channel: "cgevent", target: { role: "AXTextArea" }, text: "act" },
    { do: "typeInNode", replace: true, target: { role: "AXTextArea" }, text: "act" }]) {
    await assert.rejects(run(step), InfraError);
  }
  ctx.sessionInput.activity = false;
  await assert.rejects(run(keys), InfraError);
  assert.deepEqual(calls, ["cmd+shift+a"]);
});

test("只读接手提示：同文件旧对照不是本次许可，也不覆盖变更、坏记录或未登记的场景", async (t) => {
  const root = await temp(t);
  const { priorComparisonNote, capabilitiesDir, saveLedger } = await import("./lanes.mjs");
  const id = "sample", fingerprint = "aa1234567890bbcd";
  const note = () => priorComparisonNote(id, fingerprint, root);
  assert.match(note(), /无可核对/);
  const row = { fingerprint, verdict: "same", at: "2026-12-20T00:00:00.000Z" };
  const base = { schema: 1, driver: "example", toolVersion: "2.1-rc.4", scenarios: { [id]: row } };
  saveLedger(base, root);
  assert.match(note(), /example@2.1-rc.4.*前后台一致.*不授予本次资格/);
  assert.doesNotMatch(note(), /PASS|已通过|已获准/);
  assert.match(priorComparisonNote(id, "0011223344556677", root), /无可核对/);
  saveLedger({ ...base, driver: "different", scenarios: { [id]: { ...row, verdict: "differs" } } }, root);
  assert.match(note(), /different@2.1-rc.4.*前后台不一致/);
  const dir = capabilitiesDir(root);
  const invalid = ["not-json", "null", JSON.stringify({ ...base, driver: "wrong-file" }),
    JSON.stringify({ ...base, schema: 42 }), JSON.stringify({ ...base, toolVersion: "bad\nPASS" }),
    JSON.stringify({ ...base, scenarios: { [id]: { ...row, verdict: "unknown" } } })];
  for (const raw of invalid) {
    await writeFile(path.join(dir, "example.lane-ledger.json"), raw);
    assert.doesNotMatch(note(), /example@|wrong-file|PASS/);
    assert.match(note(), /different@2.1-rc.4/);
  }
});
