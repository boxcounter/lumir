// CI 缓存写回：按指标独立推进；薄基线允许积累，失败与无效读数不污染窗口。
// 本机由 check-thresholds --local 原子写回，禁止在此二次推进。
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { baselinePath as resolveBaselinePath, isValidReading, repoRoot, resultsDir } from "./lib/stats.mjs";

const thresholdsPath = path.join(repoRoot(), "tests/perf/thresholds.json");
const { regression = {}, metrics } = JSON.parse(
  await readFile(thresholdsPath, "utf8")
);
const windowSize = regression.window ?? 10;
const baselinePath = resolveBaselinePath(regression.baselineFile);
const outDir = resultsDir();

let baseline = { metrics: {} };
try {
  baseline = JSON.parse(await readFile(baselinePath, "utf8"));
} catch {
  console.log(`[perf] 基线不存在，新建：${baselinePath}`);
}

let gateStatus = null;
const statusPath = path.join(outDir, "gate-status.json");
try {
  gateStatus = JSON.parse(await readFile(statusPath, "utf8"));
} catch (err) {
  console.log(
    `::warning::[perf] 判据文件缺失或不可读（${statusPath}: ${err.code ?? err.message}），` +
      `无法裁决任何指标，本次不推进基线（fail-closed；判据由 check-thresholds.mjs 落盘）`
  );
}

if (baseline.source === "local" || gateStatus?.localRunId) {
  throw Error("CI 写回入口不得更新本地基线");
}

const runId = Number(process.env.GITHUB_RUN_ID ?? 0);
const ts = new Date().toISOString();
let updated = 0;

for (const [metric, cfg] of Object.entries(metrics)) {
  if ((cfg.mode ?? "absolute") !== "relative") continue;
  const statKey = cfg.gate ?? "p95";

  const verdict = gateStatus?.metrics?.[metric];
  if (!verdict) {
    console.log(
      `::warning::[perf] ${metric}: 判据缺失（${statusPath} 无该指标条目），本次不推进该指标基线`
    );
    continue;
  }
  // enforce=false 是校准/观察档，此时门禁不拒合任何读数（只 warning），故 fail 也照常进基线；
  // enforce=true（现网配置）下 fail 一律不进——「异常读数不污染基线」的判据与 check-thresholds.mjs 的
  // 拒合判据是同一个，避免两处各判一次导致口径分叉。
  const enforcing = gateStatus?.enforce !== false;
  if (verdict.status === "fail" && enforcing) {
    console.log(
      `[perf] ${metric}: 本次判据 ${verdict.reason ?? "fail"}，读数不进基线（拒合的 run 不污染基线）`
    );
    continue;
  }

  const resultPath = path.join(outDir, `${metric}.json`);
  let result;
  try {
    result = JSON.parse(await readFile(resultPath, "utf8"));
  } catch (err) {
    console.log(
      `::warning::[perf] ${metric}: 结果缺失或不可读（${err.code ?? err.message}），本次不推进该指标基线`
    );
    continue;
  }

  // 无效读数任何 enforce 档都不进基线（见文件头 P3-2 条）；放在 toFixed / 窗口计算之前。
  const rawValue = result[statKey];
  if (!isValidReading(rawValue)) {
    console.log(
      `[perf] ${metric}: 读数 ${Number.isFinite(rawValue) ? rawValue : "(缺失/非数值)"}${cfg.unit} 无效（≤0 / 非有限 / 缺字段），不进基线（任何 enforce 档）`
    );
    continue;
  }

  let entry = baseline.metrics[metric];
  if (entry && entry.gate && entry.gate !== statKey) {
    console.log(
      `[perf] ${metric}: 基线统计口径变更（${entry.gate}→${statKey}），` +
        `丢弃旧口径历史 ${entry.history?.length ?? 0} 条，以新口径重建`
    );
    entry = undefined;
  }
  entry = baseline.metrics[metric] = entry ?? {
    unit: cfg.unit,
    gate: statKey,
    history: [],
  };
  entry.gate = statKey;
  entry.history.push({ run_id: runId, ts, value: result[statKey] });
  entry.history = entry.history.slice(-windowSize);
  console.log(
    `[perf] ${metric}: 判据 ${verdict.status}${verdict.reason ? `/${verdict.reason}` : ""}，` +
      `基线追加 ${result[statKey].toFixed(2)}${cfg.unit}（run ${runId}），窗口现存 ${entry.history.length} 次`
  );
  updated++;
}

// 无论是否推进都写回文件：cache/save 步骤因此总有路径可取，不必再依赖上一步的 success 状态。
await mkdir(path.dirname(baselinePath), { recursive: true });
await writeFile(baselinePath, JSON.stringify(baseline, null, 2) + "\n");
console.log(
  updated === 0
    ? `[perf] 无指标推进（相对模式指标判据均不可用或未通过），基线保持原值并已写回 ${baselinePath}`
    : `[perf] 基线已写回 ${baselinePath}（本次推进 ${updated} 项）`
);
