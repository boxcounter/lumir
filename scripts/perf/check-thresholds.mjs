// 阈值比较（spec §5 + 总约定「相对回归门禁」）：对照 tests/perf/thresholds.json 检查 .local/perf/*.json。
// mode=absolute：门禁值 < threshold 即过；mode=relative：对照滚动基线（最近 window 次 master 门禁值的
// median），回退超过该指标容忍线拒合。enforce=true 时超阈/回退/结果缺失均 exit 1；
// 基线缺失只 warning 不拒合（否则基线永远无法建立或重建）。
//
// 相对回归的三条口径（2026-09-18 M174 修正，依据与算术见 spec「相对回归门禁」）：
// 0) 先分清主次：M172 的病根是**基线冻结**，不是容忍线太紧。抽样 9 次 master keypress 读数为
//    22.35–53.20ms（median 39.80ms），而冻结基线是**单样本** 28.15ms——比 9 次的 median 低 29%，
//    40% 判红线（28.15×1.4=39.4ms）于是落在实测散布内部。对 9 次读数做「k 条子集的 median」穷举：
//    k=1 时窗口 median 的可能范围就是整条散布（22.35–53.20，2.38 倍），k=5 起才收窄到 33.70–43.55。
//    即单样本「基线」根本不是一个水平值，而是散布里的一次抽样。（基线解冻 = update-baseline.mjs 那条。）
// 1) 容忍线逐指标：容忍线 = max(该指标配置值, 窗口高侧散布 × spreadHeadroom)。
//    keypress-to-paint 的配置值 60% 的来历：minRuns=5 下窗口 median 的最差组合是 33.70ms，与实测最高读数
//    53.20ms 相距 +57.9% → 取大于它的最小整十档 60%（静态 40% 在这个角落必误报）。
//    浮动项（spreadHeadroom）只松不紧，且只在窗口自身已含高端读数时生效。按同一穷举法，k≥minRuns=5 的
//    窗口高侧散布上界是 57.9%（窗口 22.35/26.75/33.70/33.90/53.20，median 33.70）×1.2 = 69.4%，**高于**
//    60% 配置值——即该窗口下浮动项会把容忍线抬到配置值以上；而完整 9 条窗口是 33.7%×1.2=40.4%、S3b 那个
//    低端紧致角落窗口是 18.1%×1.2=21.7%，两者低于 60%、浮动项惰性。护栏方向是「窗口抖动大→容忍线跟着放宽，
//    runner 稳定→回落配置值」，不会像静态常数那样在两种 runner 状态里必错一边。
// 2) 基线样本下限 minRuns=5：依据同上——k=1..4 的窗口 median 可达 +138%/117%/99%/76% 的假回退，
//    k=5 起收敛到 +57.9%；历史条数不足时判据稀薄 → 降级为 ::warning:: 不拒合（否则基线重建期必误报，
//    且永远走不出重建期）；但量级异常（超基线 median 的 outlierMultiplier 倍）仍拒合且不进基线——
//    稀薄的是精度，不是量级判断力。
// 3) 缺数据即红：enforce 下本次结果文件缺失仍是 exit 1，与上面两条无关。
//
// 判据落盘 .local/perf/gate-status.json（逐指标 pass/fail/skip）供 update-baseline.mjs 逐指标裁决
// 基线推进——基线推进与「整个 run 是否全绿」解耦，见 spec「基线更新规则」。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { baselinePath as resolveBaselinePath, isValidReading, repoRoot, resultsDir, summarize } from "./lib/stats.mjs";

const thresholdsPath = path.join(repoRoot(), "tests/perf/thresholds.json");
const { enforce, regression = {}, metrics } = JSON.parse(
  await readFile(thresholdsPath, "utf8")
);
const outDir = resultsDir();
const baselinePath = resolveBaselinePath(regression.baselineFile);
const windowSize = regression.window ?? 10;
const defaultMaxRegressionPct = regression.maxRegressionPct ?? 40;
const minRuns = regression.minRuns ?? 5;
const spreadHeadroom = regression.spreadHeadroom ?? 1.2;
const outlierMultiplier = regression.outlierMultiplier ?? 3;

let baseline = null;
try {
  baseline = JSON.parse(await readFile(baselinePath, "utf8"));
} catch (err) {
  console.log(
    `::warning::[perf] 滚动基线缺失或不可读（${baselinePath}: ${err.code ?? err.message}），` +
      `相对回归指标本次跳过比较（不拒合）；基线由下一次 master run 追加`
  );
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
  // resident-memory 归因不到进程时 max=0.00MB，`0 < 250` 直接判「通过」。测量问题一律 fail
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
          `基线由下一次 master 成功 run 以新口径重建`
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
      `（最近 ${recent.length} 次 master），回退 ${regressionPct.toFixed(1)}% vs 容忍 ≤${tolerance.toFixed(1)}%` +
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

  const ok = value < cfg.threshold;
  const line =
    `${metric}: ${statKey}=${value.toFixed(2)}${unit} vs 阈值 <${cfg.threshold}${unit} ` +
    (ok ? "通过" : "超阈");
  const base = {
    mode,
    gate: statKey,
    value,
    unit,
    threshold: cfg.threshold,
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
  await writeFile(
    statusPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        runId: Number(process.env.GITHUB_RUN_ID ?? 0),
        enforce,
        baselinePath,
        baselinePresent: baseline !== null,
        metrics: verdicts,
      },
      null,
      2
    ) + "\n"
  );
  console.log(`[perf] 判据已落盘 ${statusPath}`);
} catch (err) {
  violations++;
  console.log(
    `::${enforce ? "error" : "warning"}::[perf] 判据落盘失败（${statusPath}: ${err.code ?? err.message}）` +
      `${enforce ? "，拒合（缺判据时基线推进无从裁决）" : ""}`
  );
}

if (!enforce) {
  console.log("[perf] enforce=false：warn-only 模式，不拒合");
} else if (violations > 0) {
  console.error(`[perf] ${violations} 项违规（超阈/回退超阈/结果缺失/无效读数/快模态塌缩），拒合`);
  process.exit(1);
} else {
  console.log("[perf] 全部门禁通过");
}
