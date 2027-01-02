import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, realpathSync, symlinkSync, linkSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { repoRoot, summarize, fastModeSummary, publishJson } from "./lib/stats.mjs";

const script = path.join(repoRoot(), "scripts/perf/check-thresholds.mjs");
const { runs } = JSON.parse(readFileSync(path.join(repoRoot(), "tests/perf/fixtures/local-cold-replay.json")));

function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-local-perf-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "baseline.json");
  const baseline = () => JSON.parse(readFileSync(file));
  function run(id, { cold = runs[0], key = 10, io = 1, preload = [], mutate = () => {}, exit = 0 } = {}) {
    const add = (metric, contract, samples, meta = {}, extra = {}) => {
      const result = { metric, samples, contract, unit: metric === "resident-memory" ? "MB" : "ms",
        meta: { localRunId: id, ci: false, ...meta }, ...summarize(samples), ...extra };
      mutate(result);
      writeFileSync(path.join(dir, `${metric}.json`), JSON.stringify(result));
    };
    add("cold-start", 300, [...cold], { runs: 20, warmupRuns: 1, panes: 0 });
    const keys = Array(50).fill(key);
    add("keypress-to-paint", 16, keys, { samplesRequested: 50 }, { fastCutMs: 45, ...fastModeSummary(keys, 45, 5) });
    add("open-1mb-file", 100, Array(50).fill(io), { samplesRequested: 50, fixtureBytes: 1048576, pageCache: "warm" });
    add("resident-memory", 150, Array(5).fill(120), { gateMetric: "phys_footprint",
      samplesRequested: 5, settleMs: 10000, intervalMs: 2000, panes: 0 });
    const p = spawnSync(process.execPath, [...preload, script, "--local"], { encoding: "utf8", env: { ...process.env,
      PERF_RESULTS_DIR: dir, PERF_BASELINE_FILE: file, PERF_LOCAL_RUN_ID: id } });
    assert.equal(p.status, exit, p.stdout + p.stderr);
    return { log: p.stdout + p.stderr, metrics: JSON.parse(readFileSync(path.join(dir, "gate-status.json"))).metrics };
  }
  return { file, baseline, run };
}

test("本机六轮冷启动实测回放，第六轮真比较；注入回退只冻结失败指标，历史上限 10", t => {
  const { run, baseline } = setup(t);
  const replay = runs.map((cold, i) => run(`r${i}`, { cold }));
  const last = replay.at(-1).metrics["cold-start"];
  assert.equal(last.status, "pass");
  assert.equal(last.historyRuns, 5);
  assert.equal(last.baselineValue, 128.2513120000001);
  t.diagnostic(replay.at(-1).log.split("\n").find(l => l.includes("cold-start:")));
  const red = run("regression", { cold: Array(20).fill(200), exit: 1 });
  assert.equal(red.metrics["cold-start"].reason, "regression-over-tolerance");
  assert.equal(baseline().metrics["cold-start"].history.length, 6);
  assert.equal(baseline().metrics["keypress-to-paint"].history.length, 7);
  for (let i = 0; i < 5; i++) run(`next${i}`);
  const history = baseline().metrics["cold-start"].history;
  assert.equal(history.length, 10);
  assert.equal(history[0].run_id, "r1");
});

test("陈旧、零值、伪造摘要、快模态塌缩、重复运行和损坏基线均不能写入", t => {
  const { run, file, baseline } = setup(t);
  run("ok");
  const before = baseline();
  const ci = spawnSync(process.execPath, [path.join(repoRoot(), "scripts/perf/update-baseline.mjs")], {
    encoding: "utf8", env: { ...process.env, PERF_RESULTS_DIR: path.dirname(file), PERF_BASELINE_FILE: file },
  });
  assert.equal(ci.status, 1);
  assert.match(ci.stderr, /不得更新本地基线/);
  assert.deepEqual(baseline(), before);
  for (const [id, mutate] of Object.entries({
    stale: r => { r.meta.localRunId = "old"; },
    zero: r => { r.samples[0] = 0; },
    forged: r => { r.median = r.fastMedian = 1; },
    wrong: r => { r.unit = "s"; },
  })) {
    const { metrics } = run(id, { mutate, exit: 1 });
    for (const name of Object.keys(before.metrics)) assert.equal(metrics[name].reason, "invalid-local-result");
    assert.deepEqual(baseline(), before);
  }
  assert.match(run("ok", { exit: 1 }).log, /重复运行/);
  assert.deepEqual(baseline(), before);
  const bad = run("collapse", { key: 90, cold: Array(20).fill(500), exit: 1 });
  assert.equal(bad.metrics["keypress-to-paint"].reason, "fast-mode-collapsed");
  assert.equal(bad.metrics["cold-start"].reason, "outlier-on-thin-baseline");
  assert.deepEqual(baseline(), before);
  before.metrics["cold-start"].history[0].value = null;
  writeFileSync(file, JSON.stringify(before));
  assert.match(run("bad", { exit: 1 }).log, /本地基线损坏/);
  assert.deepEqual(baseline(), before);
});

test("热缓存观察线不拒合，原绝对上限仍拒合", t => {
  const { run } = setup(t);
  assert.equal(run("observe", { io: 3 }).metrics["open-1mb-file"].watch, true);
  assert.equal(run("fail", { io: 100, exit: 1 }).metrics["open-1mb-file"].reason, "over-threshold");
});

test("样本数一致仍拒绝非标准预热、稳定时间、采样设置及缺字段", t => {
  const { run, baseline } = setup(t);
  run("first");
  for (const [i, fields] of [
    { warmupRuns: 0, settleMs: 0, samplesRequested: 49 },
    { runs: 19, intervalMs: 100, pageCache: "cold", samplesRequested: 51 },
    { panes: 1, fixtureBytes: 1, samplesRequested: 0 },
    { warmupRuns: undefined, settleMs: undefined, samplesRequested: undefined },
  ].entries()) {
    const { metrics } = run(`bad${i}`, { exit: 1, mutate: r => Object.assign(r.meta, fields) });
    for (const v of Object.values(metrics)) assert.equal(v.reason, "invalid-local-result");
  }
  for (const v of Object.values(baseline().metrics)) assert.deepEqual(v.history.map(h => h.run_id), ["first"]);
  const { metrics } = run("settle-only", { exit: 1, mutate: r => { r.meta.settleMs = 0; } });
  assert.equal(metrics["resident-memory"].reason, "invalid-local-result");
  assert.equal(baseline().metrics["cold-start"].history.length, 2);
});

test("隔离路径单边或空值在写入前拒绝", t => {
  const { run, file, baseline } = setup(t);
  run("first");
  const before = baseline();
  for (const [dir, base] of [[path.dirname(file), undefined], [undefined, file], [" ", file], [path.dirname(file), ""]]) {
    const p = spawnSync(process.execPath, [script, "--local"], { encoding: "utf8", env: { ...process.env,
      PERF_RESULTS_DIR: dir, PERF_BASELINE_FILE: base, PERF_LOCAL_RUN_ID: "partial" } });
    assert.equal(p.status, 1);
    assert.match(p.stderr, /必须成对指定/);
  }
  assert.deepEqual(baseline(), before);
});

test("判据原子替换而非截断；并发发布后只保留完整一轮，本地不回读共享判据", async t => {
  const { run, file, baseline } = setup(t);
  const status = path.join(path.dirname(file), "gate-status.json");
  const old = `${status}.old`;
  run("first");
  linkSync(status, old);
  run("second");
  assert.equal(JSON.parse(readFileSync(old)).localRunId, "first");
  assert.equal(JSON.parse(readFileSync(status)).localRunId, "second");
  const rounds = Array.from({ length: 8 }, (_, i) => ({ localRunId: `r${i}`, data: "x".repeat(50000 * i) }));
  await Promise.all(rounds.map(r => publishJson(status, r)));
  const last = JSON.parse(readFileSync(status));
  assert.deepEqual(last, rounds.find(r => r.localRunId === last.localRunId));
  // 精确在判据发布后、基线追加前模拟另一个进程替换共享状态。
  const hook = `${status}.hook.cjs`;
  writeFileSync(hook, [
    'const fs = require("node:fs");',
    "const log = console.log;",
    "console.log = (line) => {",
    '  if (line.includes("判据已落盘")) fs.writeFileSync(process.env.PERF_RESULTS_DIR + "/gate-status.json", JSON.stringify({ localRunId: "other", metrics: {} }));',
    "  log(line);",
    "};",
  ].join("\n"));
  run("third", { preload: ["--require", hook] });
  assert.equal(JSON.parse(readFileSync(status)).localRunId, "other");
  assert.deepEqual(baseline().metrics["cold-start"].history.map(h => h.run_id), ["first", "second", "third"]);
});

test("真实 Git 工作树：移除后历史仍在主树；结果、CI 缓存及隔离路径互不覆盖", t => {
  const { run, file } = setup(t);
  const root = realpathSync(path.dirname(file));
  const main = path.join(root, "main tree");
  const linked = path.join(root, "linked tree");
  mkdirSync(main);
  const env = { ...process.env, PERF_RESULTS_DIR: undefined, PERF_BASELINE_FILE: undefined };
  for (const k of Object.keys(env)) if (k.startsWith("GIT_")) delete env[k];
  const git = (...args) => execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], { cwd: main, env });
  git("init", "-q");
  for (const f of ["scripts/perf/check-thresholds.mjs", "scripts/perf/lib/stats.mjs",
    "scripts/perf/lib/local-baseline.mjs", "tests/perf/thresholds.json"]) {
    mkdirSync(path.dirname(path.join(main, f)), { recursive: true });
    copyFileSync(path.join(repoRoot(), f), path.join(main, f));
  }
  git("add", "scripts", "tests");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", "commit", "--no-gpg-sign", "-qm", "fixture");
  git("worktree", "add", "-q", "--detach", linked);
  const shared = path.join(main, ".local/perf/baseline/local.json");
  const ci = path.join(path.dirname(shared), "baseline.json");
  mkdirSync(path.dirname(shared), { recursive: true });
  writeFileSync(ci, "CI sentinel");
  function check(tree, id, exit = 0) {
    const out = path.join(tree, ".local/perf");
    mkdirSync(out, { recursive: true });
    const { metrics } = run(id);
    for (const key of Object.keys(metrics)) copyFileSync(path.join(root, `${key}.json`), path.join(out, `${key}.json`));
    const p = spawnSync(process.execPath, [path.join(tree, "scripts/perf/check-thresholds.mjs"), "--local"], {
      cwd: root, encoding: "utf8", env: { ...env, PERF_LOCAL_RUN_ID: id },
    });
    assert.equal(p.status, exit, p.stdout + p.stderr);
    if (exit) return assert.match(p.stderr, /本地基线路径异常/);
    return JSON.parse(readFileSync(path.join(out, "gate-status.json")));
  }
  assert.equal(check(linked, "linked").baselinePath, shared);
  assert.equal(existsSync(path.join(main, ".local/perf/gate-status.json")), false);
  assert.equal(existsSync(path.join(linked, ".local/perf/baseline")), false);
  assert.equal(realpathSync(linked), path.join(root, "linked tree"));
  git("worktree", "remove", "--force", linked);
  assert.equal(check(main, "main").metrics["cold-start"].historyRuns, 1);
  assert.deepEqual(JSON.parse(readFileSync(shared)).metrics["cold-start"].history.map(h => h.run_id), ["linked", "main"]);
  assert.equal(readFileSync(ci, "utf8"), "CI sentinel");
  assert.equal(realpathSync(shared), path.join(main, ".local/perf/baseline/local.json"));
  rmSync(shared);
  symlinkSync(path.join(root, "absent"), shared);
  check(main, "dangling", 1);
  const dir = path.dirname(shared);
  assert.equal(realpathSync(dir), path.join(main, ".local/perf/baseline"));
  rmSync(dir, { recursive: true });
  symlinkSync(root, dir);
  check(main, "redirect", 1);
  assert.equal(existsSync(path.join(root, "local.json")), false);
});
