// 统计与结果落盘 —— 四项测量脚本共用的唯一统计实现（spec: docs/specs/perf-measurement.md 总约定）。
import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * 门禁读数有效性：所有门禁指标都是严格为正的耗时 / 内存量（见 tests/perf/thresholds.json），
 * ≤0 / 非有限 / 缺失都不是「好成绩」而是没测到。该判据只在 stats.mjs 定义一次，
 * check-thresholds（拒合）与 update-baseline（不进基线）共用，避免两处口径分叉。
 */
export function isValidReading(value) {
  return Number.isFinite(value) && value > 0;
}

export function summarize(samples) {
  if (samples.length === 0) throw new Error("no samples");
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const median =
    n % 2 === 1
      ? sorted[(n - 1) / 2]
      : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  // nearest-rank p95
  const p95 = sorted[Math.ceil(0.95 * n) - 1];
  const mean = sorted.reduce((a, b) => a + b, 0) / n;
  return { median, p95, max: sorted[n - 1], min: sorted[0], mean };
}

/**
 * keypress-to-paint 快模态摘要（spec §2「采样口径」，2026-12-15 stabilize-keypress-to-paint-ci-dec15）：
 * 样本呈快（约 20ms）/ 慢（约 100ms）双峰，整批 median 随慢占比在两峰间跳；门禁取 ≤cutMs 部分的 median。
 * 快样本少于 minFast 个时 fastMedian=null（快模态塌缩，由 check-thresholds 判 fail/fast-mode-collapsed）。
 * 分界值本身计入快模态。
 */
export function fastModeSummary(samples, cutMs, minFast) {
  const fast = samples.filter((x) => x <= cutMs);
  const fastCount = fast.length;
  return {
    fastMedian: fastCount >= minFast ? summarize(fast).median : null,
    fastCount,
    slowFraction: samples.length === 0 ? null : (samples.length - fastCount) / samples.length,
  };
}

// 产出根：`.local/perf/`（git 外，`.local/` 已在 .gitignore 内；场景分层见 .local/README.md）。
// `PERF_RESULTS_DIR` 覆盖能力保留（本地取数、探针复跑用）。
export function resultsDir(local = process.env.PERF_LOCAL_RUN_ID !== undefined) {
  const { PERF_RESULTS_DIR: dir, PERF_BASELINE_FILE: file } = process.env;
  if (local && (dir !== undefined || file !== undefined) && (!dir?.trim() || !file?.trim())) {
    throw Error("本地隔离必须成对指定 PERF_RESULTS_DIR 和 PERF_BASELINE_FILE");
  }
  return dir ?? path.join(repoRoot(), ".local/perf");
}

// 滚动基线落点：`PERF_BASELINE_FILE` > thresholds.json 的 `regression.baselineFile` > 默认。
// 单点解析——原本两个脚本各写一份「默认值 + 环境变量」链，改路径时容易只改一处
// （REVIEW.md「同一语义两处真源」条）。
export function baselinePath(baselineFile) {
  return (
    process.env.PERF_BASELINE_FILE ??
    path.join(repoRoot(), baselineFile ?? ".local/perf/baseline/baseline.json")
  );
}

// 同目录独占临时文件 + rename：并发读取只能看见完整的旧轮或新轮。
export async function publishJson(file, data) {
  const temp = `${file}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  await rename(temp, file);
}

// 结果 schema 见 spec 总约定：metric/unit/contract/samples/统计量/meta。
export async function writeResult({ metric, unit, contract, samples, extra = {}, meta = {} }) {
  const result = {
    metric,
    unit,
    contract,
    samples,
    ...summarize(samples),
    ...extra,
    meta: {
      ts: new Date().toISOString(),
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      ci: !!process.env.CI,
      ...meta,
      localRunId: process.env.PERF_LOCAL_RUN_ID,
    },
  };
  const outDir = resultsDir();
  await mkdir(outDir, { recursive: true });
  const file = path.join(outDir, `${metric}.json`);
  await publishJson(file, result);
  console.log(
    `[perf] ${metric}: p95=${result.p95.toFixed(2)}${unit} ` +
      `median=${result.median.toFixed(2)} max=${result.max.toFixed(2)} ` +
      `(n=${samples.length}, contract<${contract}${unit}) -> ${file}`
  );
  return result;
}

export function repoRoot() {
  // scripts/perf/lib/stats.mjs -> repo root
  return path.resolve(fileURLToPath(new URL(".", import.meta.url)), "../../..");
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
