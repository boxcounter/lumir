import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fastModeSummary, isValidReading, repoRoot, summarize } from "./stats.mjs";

// porcelain -z 的首条记录是主工作树；不以 cwd 或当前分支名推断。
function mainTree() {
  const env = { ...process.env };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR"]) delete env[key];
  const records = execFileSync("git", ["worktree", "list", "--porcelain", "-z"], {
    cwd: repoRoot(), encoding: "utf8", env,
  }).split("\0");
  const main = records[0].slice("worktree ".length);
  if (!records[0].startsWith("worktree ") || !path.isAbsolute(main) || records[1] === "bare" ||
      !records.includes(`worktree ${repoRoot()}`) || !lstatSync(main).isDirectory()) {
    throw Error("无法确认 Git 主工作树，拒绝写入本地基线");
  }
  return main;
}

const localFile = [".local", "perf", "baseline", "local.json"];
export function localBaselinePath() {
  if (process.env.PERF_BASELINE_FILE !== undefined) return process.env.PERF_BASELINE_FILE;
  return path.join(mainTree(), ...localFile);
}

// 逐级 lstat，不能让目录链接、悬空链接或特殊文件把共享读写引出主工作树。
function checkPath(file) {
  const paths = [file];
  if (process.env.PERF_BASELINE_FILE === undefined) {
    while (paths.length < localFile.length) paths.unshift(path.dirname(paths[0]));
  }
  for (const current of paths) {
    const info = lstatSync(current, { throwIfNoEntry: false });
    if (info && !(current === file ? info.isFile() : info.isDirectory())) {
      throw Error(`本地基线路径异常（符号链接或类型错误）：${current}`);
    }
  }
}

// 本地门禁只接受本轮的标准采样。诊断短跑、旧制品和 CI 缓存都不能作本机历史。
const counts = { "cold-start": 20, "keypress-to-paint": 50, "open-1mb-file": 50, "resident-memory": 5 };
export function validLocalResult(result, metric, cfg, id) {
  if (result?.metric !== metric || result.unit !== cfg.unit || result.contract !== cfg.threshold ||
      result.meta?.localRunId !== id || result.meta.ci !== false) return false;
  const { samples, meta } = result;
  if (!Array.isArray(samples) || !samples.every(isValidReading)) return false;
  if (metric === "cold-start" && (meta.runs !== counts[metric] || meta.warmupRuns !== 1 || meta.panes !== 0)) return false;
  if (metric === "resident-memory" && (meta.gateMetric !== "phys_footprint" || meta.panes !== 0 ||
      meta.settleMs !== 10_000 || meta.intervalMs !== 2_000 || meta.samplesRequested !== counts[metric])) return false;
  if (metric === "open-1mb-file" && (meta.samplesRequested !== counts[metric] ||
      meta.fixtureBytes !== 1_048_576 || meta.pageCache !== "warm")) return false;
  if (metric === "keypress-to-paint") {
    if (meta.samplesRequested !== counts[metric] || samples.length < counts[metric] * 0.9 ||
        samples.length > counts[metric] || result.fastCutMs !== cfg.fastCutMs) return false;
    const fast = fastModeSummary(samples, cfg.fastCutMs, cfg.minFastSamples);
    return fast.fastCount === result.fastCount && fast.fastMedian === result.fastMedian && fast.slowFraction === result.slowFraction;
  }
  return samples.length === counts[metric] && summarize(samples)[cfg.gate] === result[cfg.gate];
}

export function readLocal(file, metrics, id) {
  if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) throw Error("缺少或无效的 PERF_LOCAL_RUN_ID");
  checkPath(file);
  let raw;
  try { raw = readFileSync(file, "utf8"); } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  const data = JSON.parse(raw);
  if (data.source !== "local" || !data.metrics || typeof data.metrics !== "object" || Array.isArray(data.metrics)) {
    throw Error(`非本地基线或结构损坏：${file}`);
  }
  for (const [key, entry] of Object.entries(data.metrics)) {
    const cfg = metrics[key];
    if (cfg?.mode !== "relative" || entry?.unit !== cfg.unit || typeof entry.gate !== "string" || !entry.gate || !Array.isArray(entry.history) ||
        !entry.history.length || entry.history.some(h => !isValidReading(h?.value) || typeof h.run_id !== "string" || !h.run_id || h.run_id === id) ||
        new Set(entry.history.map(h => h.run_id)).size !== entry.history.length) {
      throw Error(`本地基线损坏或重复运行：${key}`);
    }
  }
  return data;
}

// 只消费已落盘的本轮判据值，不再读取可能已被下一轮替换的采样文件。
export function advanceLocal(file, previous, verdicts, id, windowSize, metrics) {
  const next = structuredClone(previous) ?? { source: "local", metrics: {} };
  let changed = false;
  for (const [key, v] of Object.entries(verdicts)) {
    if (v.mode !== "relative" || !["pass", "skip"].includes(v.status)) continue;
    const prev = next.metrics[key];
    const history = prev?.gate === v.gate ? prev.history : [];
    history.push({ run_id: id, ts: new Date().toISOString(), value: v.value });
    next.metrics[key] = { gate: v.gate, unit: v.unit, history: history.slice(-windowSize) };
    changed = true;
  }
  if (!changed) return;
  checkPath(file);
  mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  mkdirSync(lock);
  try {
    if (JSON.stringify(readLocal(file, metrics, id)) !== JSON.stringify(previous)) throw Error("本地基线已变化，请重测");
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(next, null, 2) + "\n", { flag: "wx" });
    renameSync(temp, file);
    console.log(`[perf] 本地基线已写回 ${file}（${id}）`);
  } finally {
    rmdirSync(lock);
  }
}
