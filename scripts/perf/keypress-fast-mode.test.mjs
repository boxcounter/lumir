// scripts/perf/keypress-fast-mode.test.mjs — keypress-to-paint 快模态判据（stabilize-keypress-to-paint-ci-dec15）。
//
// 三层：fastModeSummary 纯函数；check-thresholds 黑盒（塌缩先于一切基线路径、慢占比不门禁、
// 快模态回退判红、口径切换）；40 次 master run 原始样本回放（新判据 0 假红、旧判据 3 假红、+30ms 全红）。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { fastModeSummary, summarize } from "./lib/stats.mjs";

const execFileP = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const script = path.join(here, "check-thresholds.mjs");
const update = path.join(here, "update-baseline.mjs");
const thresholds = JSON.parse(await readFile(path.join(root, "tests/perf/thresholds.json"), "utf8"));
const ktp = thresholds.metrics["keypress-to-paint"];
const CUT = ktp.fastCutMs;
const MIN = ktp.minFastSamples;

const rep = (v, n) => Array.from({ length: n }, () => v);
const ktpResult = (samples) => ({
  metric: "keypress-to-paint",
  unit: "ms",
  samples,
  ...summarize(samples),
  ...fastModeSummary(samples, CUT, MIN),
  fastCutMs: CUT,
});
const others = {
  "cold-start.json": { metric: "cold-start", unit: "ms", median: 150, p95: 150, max: 160 },
  "open-1mb-file.json": { metric: "open-1mb-file", unit: "ms", median: 1, p95: 1, max: 2 },
  "resident-memory.json": { metric: "resident-memory", unit: "MB", median: 120, p95: 120, max: 122 },
};
const history = (gate, values) => ({
  metrics: {
    "keypress-to-paint": {
      unit: "ms",
      gate,
      history: values.map((value, i) => ({ run_id: i + 1, ts: "2026-12-01T00:00:00Z", value })),
    },
  },
});

async function runGate(samples, baseline, { withUpdate = false } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "lumir-ktp-fast-"));
  try {
    for (const [name, body] of Object.entries({ ...others, "keypress-to-paint.json": ktpResult(samples) })) {
      await writeFile(path.join(dir, name), JSON.stringify(body) + "\n");
    }
    const baselineFile = path.join(dir, "baseline.json");
    if (baseline) await writeFile(baselineFile, JSON.stringify(baseline) + "\n");
    const env = { ...process.env, PERF_RESULTS_DIR: dir, PERF_BASELINE_FILE: baselineFile, GITHUB_RUN_ID: "99" };
    let code = 0;
    try {
      await execFileP(process.execPath, [script], { env });
    } catch (err) {
      code = err.code;
    }
    const status = JSON.parse(await readFile(path.join(dir, "gate-status.json"), "utf8"));
    let after = null;
    if (withUpdate) {
      await execFileP(process.execPath, [update], { env });
      after = JSON.parse(await readFile(baselineFile, "utf8"));
    }
    return { code, verdict: status.metrics["keypress-to-paint"], after };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("门禁配置：keypress-to-paint gate=fastMedian、分界 45ms、塌缩下限 5", () => {
  assert.equal(ktp.gate, "fastMedian");
  assert.equal(CUT, 45);
  assert.equal(MIN, 5);
});

test("fastModeSummary：双峰样本取快峰，整批 median 落在慢峰", () => {
  const s = [...rep(20, 24), ...rep(100, 26)];
  const r = fastModeSummary(s, CUT, MIN);
  assert.equal(r.fastMedian, 20);
  assert.equal(r.fastCount, 24);
  assert.equal(r.slowFraction, 0.52);
  assert.equal(summarize(s).median, 100);
});

test("fastModeSummary：全慢样本塌缩为 null；分界值本身计入快模态", () => {
  assert.equal(fastModeSummary(rep(100, 50), CUT, MIN).fastMedian, null);
  const edge = fastModeSummary([...rep(45, 5), ...rep(100, 45)], CUT, MIN);
  assert.equal(edge.fastCount, 5);
  assert.equal(edge.fastMedian, 45);
  assert.equal(fastModeSummary([...rep(20, 4), ...rep(100, 46)], CUT, MIN).fastMedian, null);
});

const collapsed = [...rep(20, 4), ...rep(100, 46)];
for (const [label, baseline] of [
  ["满基线", history("fastMedian", rep(20, 10))],
  ["基线缺失", null],
  ["口径切换（历史 gate=median）", history("median", rep(50, 10))],
  ["薄基线（3 条 < minRuns）", history("fastMedian", rep(20, 3))],
]) {
  test(`快模态塌缩先于基线比较：${label}下同样 fail/fast-mode-collapsed、exit 1、不进基线`, async () => {
    const { code, verdict, after } = await runGate(collapsed, baseline, { withUpdate: true });
    assert.equal(code, 1);
    assert.equal(verdict.status, "fail");
    assert.equal(verdict.reason, "fast-mode-collapsed");
    assert.notEqual(verdict.reason, "result-missing");
    assert.notEqual(verdict.reason, "invalid-reading");
    assert.equal(verdict.fastCount, 4);
    const hist = after?.metrics?.["keypress-to-paint"]?.history ?? [];
    assert.equal(hist.some((h) => h.run_id === 99), false);
  });
}

test("慢占比 10%→70% 而快模态不变：判 pass，慢占比照实上报", async () => {
  const base = history("fastMedian", rep(20, 10));
  for (const slow of [5, 35]) {
    const { code, verdict } = await runGate([...rep(20, 50 - slow), ...rep(100, slow)], base);
    assert.equal(code, 0);
    assert.equal(verdict.status, "pass");
    assert.equal(verdict.value, 20);
    assert.equal(verdict.slowFraction, slow / 50);
  }
});

test("快模态 +100%（20→40ms）判 fail/regression-over-tolerance", async () => {
  const { code, verdict } = await runGate(rep(40, 50), history("fastMedian", rep(20, 10)));
  assert.equal(code, 1);
  assert.equal(verdict.reason, "regression-over-tolerance");
});

test("口径切换：历史 gate=median → skip/gate-mismatch，update-baseline 以 fastMedian 重建", async () => {
  const { code, verdict, after } = await runGate(rep(20, 50), history("median", rep(50, 10)), { withUpdate: true });
  assert.equal(code, 0);
  assert.equal(verdict.status, "skip");
  assert.equal(verdict.reason, "gate-mismatch");
  const entry = after.metrics["keypress-to-paint"];
  assert.equal(entry.gate, "fastMedian");
  assert.deepEqual(entry.history.map((h) => h.value), [20]);
});

// --- 回放：按 spec「相对回归门禁」的窗口规则逐 run 重放（窗口 10、minRuns、容忍线浮动、fail 不进基线）。
const { runs } = JSON.parse(await readFile(path.join(root, "tests/perf/fixtures/ktp-replay-dec15.json"), "utf8"));
const median = (a) => summarize(a).median;
const reg = thresholds.regression;
function replay(stat, data) {
  const hist = [];
  let reds = 0;
  for (const samples of data) {
    const v = stat(samples);
    if (v === null) { reds++; continue; }
    if (hist.length >= reg.minRuns) {
      const w = hist.slice(-reg.window);
      const b = median(w);
      const tol = Math.max(ktp.maxRegressionPct, ((Math.max(...w) - b) / b) * 100 * reg.spreadHeadroom);
      if (((v - b) / b) * 100 > tol) { reds++; continue; }
    }
    hist.push(v);
  }
  return reds;
}
const fast = (s) => fastModeSummary(s, CUT, MIN).fastMedian;

test("回放 40 次 master run：新判据 0 假红，旧判据（整批 median）3 假红", () => {
  assert.equal(runs.length, 40);
  assert.ok(runs.every((s) => s.length === 50));
  assert.equal(replay(fast, runs), 0);
  assert.equal(replay(median, runs), 3);
});

test("回放：第 11–40 次 run 每样本 +30ms，以前 10 次未加值为窗口，新判据 30/30 判红", () => {
  let caught = 0;
  for (let i = 10; i < runs.length; i++) {
    const w = runs.slice(i - 10, i).map(fast);
    const b = median(w);
    const tol = Math.max(ktp.maxRegressionPct, ((Math.max(...w) - b) / b) * 100 * reg.spreadHeadroom);
    const v = fast(runs[i].map((x) => x + 30));
    if (v === null || ((v - b) / b) * 100 > tol) caught++;
  }
  assert.equal(caught, 30);
});
