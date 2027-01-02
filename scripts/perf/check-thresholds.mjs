// 本地 --local 在同一进程中比较并推进本机基线；CI 单独调用 update-baseline。
import { localBaselinePath, readLocal, validLocalResult, advanceLocal } from "./lib/local-baseline.mjs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { baselinePath as resolveBaselinePath, isValidReading, repoRoot, resultsDir, summarize, publishJson } from "./lib/stats.mjs";

const thresholdsPath = path.join(repoRoot(), "tests/perf/thresholds.json");
const { enforce, regression = {}, metrics } = JSON.parse(
  await readFile(thresholdsPath, "utf8")
);
const local = process.argv.includes("--local");
const outDir = resultsDir(local);
const baselinePath = local ? localBaselinePath() : resolveBaselinePath(regression.baselineFile);
const windowSize = regression.window ?? 10;
const defaultMaxRegressionPct = regression.maxRegressionPct ?? 40;
const minRuns = regression.minRuns ?? 5;
const spreadHeadroom = regression.spreadHeadroom ?? 1.2;
const outlierMultiplier = regression.outlierMultiplier ?? 3;

const localId = process.env.PERF_LOCAL_RUN_ID;
let baseline = local ? readLocal(baselinePath, metrics, localId) : null;
if (local && !baseline) console.log("::warning::[perf] 首轮没有本地基线，合格读数将用于建立基线");
if (!local) {
  try {
    baseline = JSON.parse(await readFile(baselinePath, "utf8"));
  } catch (err) {
    console.log(
      `::warning::[perf] 滚动基线缺失或不可读（${baselinePath}: ${err.code ?? err.message}），` +
        `相对回归指标本次跳过比较（不拒合）；基线由下一次 master run 追加`
    );
  }
}

// 容忍线 = max(配置值, 窗口高侧散布 × headroom)。返回值带 observedPct，供日志与 spec 的算术对齐。
function resolveTolerance(recent, configuredPct) {
  const s = summarize(recent);
  const observedPct = ((s.max - s.median) / s.median) * 100;
  return { pct: Math.max(configuredPct, observedPct * spreadHeadroom), observedPct };
}

// 逐指标判据：pass/fail 是拒合与否的裁决，skip 是「本次弃权但仍可进基线」（薄基线、基线缺失、口径迁移）。
const verdicts = {};
const record = (metric, v) => {
  verdicts[metric] = v;
};

let violations = 0;
for (const [metric, cfg] of Object.entries(metrics)) {
  const mode = cfg.mode ?? "absolute";
  const resultPath = path.join(outDir, `${metric}.json`);
  let result;
  try {
    result = JSON.parse(await readFile(resultPath, "utf8"));
  } catch (err) {
    // enforce 后缺数据即红（reviewer finding 20260905）：缺失不得静默跳过
    record(metric, { status: "fail", reason: "result-missing", mode });
    if (enforce) {
      violations++;
      console.log(
        `::error::[perf] ${metric}: 结果文件缺失或不可读（${resultPath}: ${err.code ?? err.message}），拒合`
      );
    } else {
      console.log(
        `::warning::[perf] ${metric}: 结果文件缺失或不可读（${resultPath}: ${err.code ?? err.message}），跳过阈值比较`
      );
    }
    continue;
  }

  const statKey = cfg.gate ?? "p95";
  if (local && !validLocalResult(result, metric, cfg, localId)) {
    violations++;
    record(metric, { status: "fail", reason: "invalid-local-result", mode });
    console.log(`::error::[perf] ${metric}: 非本轮读数、样本或统计口径无效`);
    continue;
  }
  const value = result[statKey];
  const unit = result.unit;

  // 快模态塌缩（spec「keypress-to-paint 测量」，2026-12-15）：先于读数有效性与一切基线路径判定——
  // 基线缺失 / 口径切换 / 薄基线期同样判 fail；它是「几乎全部按键变慢」的回退形态，不是测量缺失，
  // 故 fastMedian=null 不得落进 invalid-reading 或 result-missing。fastCount 缺失时交给下面的有效性判据。
  if (cfg.minFastSamples !== undefined && Number.isFinite(result.fastCount) && result.fastCount < cfg.minFastSamples) {
    violations++;
    record(metric, {
      status: "fail",
      reason: "fast-mode-collapsed",
      mode,
      gate: statKey,
      value: null,
      unit,
      fastCount: result.fastCount,
      slowFraction: result.slowFraction ?? null,
      minFastSamples: cfg.minFastSamples,
    });
    console.log(
      `::${enforce ? "error" : "warning"}::[perf] ${metric}: 快样本（≤${cfg.fastCutMs}ms）仅 ${result.fastCount} 个` +
        `（< ${cfg.minFastSamples}），快模态塌缩${enforce ? "，拒合" : "（enforce=false，warn-only）"}`
    );
    continue;
  }
  // 慢占比只上报（不门禁）：附进本指标判据，供人看趋势。
  const report =
    result.slowFraction !== undefined ? { fastCount: result.fastCount, slowFraction: result.slowFraction } : {};

  // 读数有效性（2026-12-10 假绿）：0 / 非有限值不是「很好的成绩」，而是没测到东西——
  // resident-memory 归因不到进程时 max=0.00MB，`0 < 阈值` 直接判「通过」。测量问题一律 fail
  // （reason=invalid-reading），不得当 pass 或 skip（skip 是「本次弃权但读数仍进基线」，
  // 无效读数不该进基线）。memory.mjs 侧已拒绝不写无效读数，update-baseline 侧也无条件拒绝
  // 无效读数；这里是门禁侧的最后一道防线。
  // 前提：本规则假设所有门禁指标都是严格为正的耗时 / 内存量（当前 4 个指标均满足）。
  // 将来若新增合法可为 0 的计数类指标（丢帧数 / 错误数），必须同时加 per-metric 豁免，
  // 否则会恒判 invalid-reading；现在按 YAGNI 不加开关。
  if (!isValidReading(value)) {
    violations++;
    record(metric, {
      status: "fail",
      reason: "invalid-reading",
      mode,
      gate: statKey,
      value: Number.isFinite(value) ? value : null,
      unit,
    });
    console.log(
      `::${enforce ? "error" : "warning"}::[perf] ${metric}: ${statKey}=` +
        `${Number.isFinite(value) ? value : "(缺失/非数值)"}${unit} 不是有效读数` +
        `（≤0 / 非有限值 = 没测到），不得参与阈值比较${enforce ? "，拒合" : "（enforce=false，warn-only）"}`
    );
    continue;
  }

  if (mode === "relative") {
    const entry = baseline?.metrics?.[metric];
    const history = entry?.history ?? [];
    if (history.length === 0) {
      record(metric, { status: "skip", reason: "baseline-missing", mode, gate: statKey, value, unit, ...report });
      console.log(
        `::warning::[perf] ${metric}: ${statKey}=${value.toFixed(2)}${unit}，` +
          `基线无历史，跳过相对回归比较（不拒合）`
      );
      continue;
    }
    if (entry.gate && entry.gate !== statKey) {
      record(metric, { status: "skip", reason: "gate-mismatch", mode, gate: statKey, value, unit, ...report });
      console.log(
        `::warning::[perf] ${metric}: ${statKey}=${value.toFixed(2)}${unit}，` +
          `基线历史的统计口径（${entry.gate}）与当前门禁口径（${statKey}）不一致，` +
          `混用统计量的比较必然系统性误报，跳过相对回归比较（不拒合）；` +
          `下次推进基线时以新口径重建`
      );
      continue;
    }
    const recent = history.slice(-windowSize).map((h) => h.value);
    const baselineValue = summarize(recent).median;
    const configuredPct = cfg.maxRegressionPct ?? defaultMaxRegressionPct;
    const { pct: tolerance, observedPct } = resolveTolerance(recent, configuredPct);
    const regressionPct = ((value - baselineValue) / baselineValue) * 100;
    const line =
      `${metric}: ${statKey}=${value.toFixed(2)}${unit} vs 基线 median-of-${statKey}s=${baselineValue.toFixed(2)}${unit} ` +
      `（最近 ${recent.length} 次${local ? "本机" : " master"}），回退 ${regressionPct.toFixed(1)}% vs 容忍 ≤${tolerance.toFixed(1)}%` +
      `（配置 ${configuredPct}%、窗口高侧散布 ${observedPct.toFixed(1)}%×${spreadHeadroom}）`;
    const base = {
      mode,
      gate: statKey,
      value,
      unit,
      historyRuns: recent.length,
      baselineValue,
      regressionPct,
      tolerancePct: tolerance,
      configuredPct,
      observedSpreadPct: observedPct,
      ...report,
    };

    if (recent.length < minRuns) {
      // 薄基线：判据稀薄，降级为 warning；仅量级异常（超 outlierMultiplier 倍）仍然拒合。
      if (regressionPct > (outlierMultiplier - 1) * 100) {
        violations++;
        record(metric, { ...base, status: "fail", reason: "outlier-on-thin-baseline" });
        console.log(
          `::${enforce ? "error" : "warning"}::[perf] ${line}；基线仅 ${recent.length} 条（<minRuns ${minRuns}）` +
            `但本次读数超基线 ${outlierMultiplier} 倍，量级异常${enforce ? "，拒合" : "（enforce=false，warn-only）"}`
        );
      } else {
        record(metric, { ...base, status: "skip", reason: "baseline-thin" });
        const level = regressionPct > tolerance ? "::warning::" : "";
        console.log(
          `${level}[perf] ${line}；基线仅 ${recent.length} 条（<minRuns ${minRuns}），` +
            `判据稀薄、本次降级为不拒合（读数照常进基线以走出重建期）` +
            (level ? `（若按容忍线判本应拒合，此处不拒合）` : "")
        );
      }
      continue;
    }

    const ok = regressionPct <= tolerance;
    if (ok) {
      record(metric, { ...base, status: "pass" });
      console.log(`[perf] ${line}`);
    } else {
      violations++;
      record(metric, { ...base, status: "fail", reason: "regression-over-tolerance" });
      console.log(
        `::${enforce ? "error" : "warning"}::[perf] ${line}${enforce ? "，拒合" : "（enforce=false，warn-only）"}`
      );
    }
    continue;
  }

  const { threshold, localProxyWatchMs } = cfg;
  const proxy = local && localProxyWatchMs !== undefined;
  const watch = proxy && value >= localProxyWatchMs;
  if (watch) console.log(`::warning::[perf] ${metric}: IO/解码 p95 ≥ ${localProxyWatchMs}ms，仅观察，不是首屏耗时`);
  const ok = value < threshold;
  const line =
    `${metric}: ${statKey}=${value.toFixed(2)}${unit} vs ${proxy ? "IO/解码上限（非首屏）" : "阈值"} <${threshold}${unit} ` +
    (ok ? "通过" : "超阈");
  const base = {
    mode,
    gate: statKey,
    value,
    unit,
    threshold,
    ...(proxy ? { localProxyWatchMs, watch } : {}),
  };
  if (ok) {
    record(metric, { ...base, status: "pass" });
    console.log(`[perf] ${line}`);
  } else {
    violations++;
    record(metric, { ...base, status: "fail", reason: "over-threshold" });
    console.log(
      `::${enforce ? "error" : "warning"}::[perf] ${line}${enforce ? "，拒合" : "（enforce=false，warn-only）"}`
    );
  }
}

// 判据落盘：update-baseline.mjs 据此逐指标推进基线（写入失败即拒合——没有判据就无从判断哪些读数可进基线）。
const statusPath = path.join(outDir, "gate-status.json");
try {
  await mkdir(outDir, { recursive: true });
  await publishJson(statusPath, {
    generatedAt: new Date().toISOString(),
    runId: Number(process.env.GITHUB_RUN_ID ?? 0),
    enforce,
    baselinePath,
    localRunId: local ? localId : undefined,
    baselinePresent: baseline !== null,
    metrics: verdicts,
  });
  // 共享判据文件可能已被其他轮次替换；本地只推进内存中的本轮 verdicts。
  console.log(`[perf] 判据已落盘 ${statusPath}`);
  if (local) advanceLocal(baselinePath, baseline, verdicts, localId, windowSize, metrics);
} catch (err) {
  violations++;
  console.log(
    `::${enforce ? "error" : "warning"}::[perf] 判据或基线落盘失败（${statusPath}: ${err.message}）`
  );
}

if (!enforce) {
  console.log("[perf] enforce=false：warn-only 模式，不拒合");
} else if (violations > 0) {
  console.error(`[perf] ${violations} 项违规（超阈/回退超阈/结果缺失/无效读数/快模态塌缩），拒合`);
  process.exit(1);
} else {
  const skipped = Object.keys(verdicts).filter(k => verdicts[k].status === "skip");
  console.log(skipped.length ? `[perf] 无违规；尚未完整比较：${skipped.join(", ")}` : "[perf] 全部门禁通过");
}
