// scripts/perf/update-baseline.test.mjs — 滚动基线追加的读数有效性（node:test，零依赖）。
//
// P3-2 现场：enforce=false 的 warn-only 档下，fail 读数照常进基线；若读数是 0 / 缺字段，
// 窗口 median 会变 0（后续 regressionPct 除以 0）或 toFixed 直接抛错。本文件黑盒跑
// update-baseline.mjs（PERF_RESULTS_DIR / PERF_BASELINE_FILE 指到临时目录）：
// 无效读数任何 enforce 档都不追加；有效读数在 pass（及 warn-only 的 fail）下照常追加。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileP = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "update-baseline.mjs");

const initialBaseline = () => ({
  metrics: {
    "cold-start": {
      unit: "ms",
      gate: "median",
      history: [{ run_id: 1, ts: "2026-12-01T00:00:00.000Z", value: 140 }],
    },
  },
});

async function runBaseline({ enforce, verdict, coldStart }) {
  const dir = await mkdtemp(path.join(tmpdir(), "lumir-perf-baseline-"));
  const baselinePath = path.join(dir, "baseline.json");
  try {
    await writeFile(path.join(dir, "gate-status.json"), JSON.stringify({
      enforce,
      metrics: { "cold-start": { mode: "relative", gate: "median", ...verdict } },
    }) + "\n");
    await writeFile(path.join(dir, "cold-start.json"), JSON.stringify(coldStart) + "\n");
    await writeFile(baselinePath, JSON.stringify(initialBaseline()) + "\n");
    const env = { ...process.env, PERF_RESULTS_DIR: dir, PERF_BASELINE_FILE: baselinePath };
    let code = 0;
    let stdout = "";
    try {
      ({ stdout } = await execFileP(process.execPath, [script], { env }));
    } catch (err) {
      code = err.code;
      stdout = err.stdout ?? "";
    }
    const baseline = JSON.parse(await readFile(baselinePath, "utf8"));
    return { code, stdout, history: baseline.metrics["cold-start"].history };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("warn-only（enforce=false）下 0 读数也不进基线（P3-2）", async () => {
  const { code, stdout, history } = await runBaseline({
    enforce: false,
    verdict: { status: "fail", reason: "invalid-reading", value: 0 },
    coldStart: { metric: "cold-start", unit: "ms", median: 0, p95: 0, max: 0 },
  });
  assert.equal(code, 0);
  assert.match(stdout, /无效/);
  assert.deepEqual(history.map((h) => h.value), [140]);
});

test("缺字段读数同样不进基线且不抛错（原来会在 toFixed 崩）", async () => {
  const { code, history } = await runBaseline({
    enforce: false,
    verdict: { status: "fail", reason: "invalid-reading" },
    coldStart: { metric: "cold-start", unit: "ms" },
  });
  assert.equal(code, 0);
  assert.deepEqual(history.map((h) => h.value), [140]);
});

test("反向红：有效读数在 pass 下照常追加（判据不是恒不追加）", async () => {
  const { code, history } = await runBaseline({
    enforce: true,
    verdict: { status: "pass", value: 150 },
    coldStart: { metric: "cold-start", unit: "ms", median: 150, p95: 150, max: 160 },
  });
  assert.equal(code, 0);
  assert.deepEqual(history.map((h) => h.value), [140, 150]);
});

test("warn-only 档下有效 fail 读数仍照常追加（不误伤既有语义）", async () => {
  const { code, history } = await runBaseline({
    enforce: false,
    verdict: { status: "fail", reason: "regression-over-tolerance", value: 160 },
    coldStart: { metric: "cold-start", unit: "ms", median: 160, p95: 160, max: 170 },
  });
  assert.equal(code, 0);
  assert.deepEqual(history.map((h) => h.value), [140, 160]);
});
