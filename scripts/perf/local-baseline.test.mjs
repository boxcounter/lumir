import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { repoRoot, summarize, fastModeSummary } from "./lib/stats.mjs";

const script = path.join(repoRoot(), "scripts/perf/check-thresholds.mjs");
const { runs } = JSON.parse(readFileSync(path.join(repoRoot(), "tests/perf/fixtures/local-cold-replay.json")));

function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-local-perf-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "baseline.json");
  const baseline = () => JSON.parse(readFileSync(file));
  function run(id, { cold = runs[0], key = 10, io = 1, mutate = () => {}, exit = 0 } = {}) {
    const add = (metric, contract, samples, meta = {}, extra = {}) => {
      const result = { metric, samples, contract, unit: metric === "resident-memory" ? "MB" : "ms",
        meta: { localRunId: id, ci: false, ...meta }, ...summarize(samples), ...extra };
      mutate(result);
      writeFileSync(path.join(dir, `${metric}.json`), JSON.stringify(result));
    };
    add("cold-start", 300, [...cold]);
    const keys = Array(50).fill(key);
    add("keypress-to-paint", 16, keys, { samplesRequested: 50 }, { fastCutMs: 45, ...fastModeSummary(keys, 45, 5) });
    add("open-1mb-file", 100, Array(50).fill(io));
    add("resident-memory", 150, Array(5).fill(120), { gateMetric: "phys_footprint" });
    const p = spawnSync(process.execPath, [script, "--local"], { encoding: "utf8", env: { ...process.env,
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
