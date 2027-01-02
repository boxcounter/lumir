// 100k 密集有序列表后台回调预算（spec §6；living spec「100k 密集有序列表后台回调预算测量」）。
//
// 来历：原为 tests/visual/scenes/lists.spec.ts「100k密集项完整回调预算与最终标记」。低负载下单跑 28.5–29.1s，
// 视觉档 test timeout 30s，整档负载一高就超时（读数 .local/missions/jan01/integrate/100k-reruns.log）。
// 2027-01-01 Alex 裁决「挪到性能档」：判据逐字不变（100k 项、3 轮、16ms 回调 p95 < 60ms + 末端编号
// 100000.[x] + 文档逐字一致），只换入口与跑法。
//
// 本脚本只做跑前准备与调度，判定在端点本身（tests/visual/perf/dense-list-callbacks.spec.ts）：
//   1. 等 1 分钟负载降到 LOAD_AVG_THRESHOLD 以下（采样 ≤60s，最长 LOAD_WAIT_MAX_SECONDS）；等不到照样跑，
//      跑前跑后的 1/5/15 分钟负载打进日志并写进结果 meta，读数可信度事后凭负载判断；
//   2. 端口被占即拒跑（不复用来历不明的 vite preview，防静默假绿，同 scripts/visual/run.sh）；
//   3. workers 1 串行跑 Playwright（配置 tests/visual/playwright.perf.config.ts），退出码即判定。
// 前提：dist/ 已是本次构建（scripts/gate.sh all 在 vite-build 之后调用本脚本）。
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { loadavg } from "node:os";
import path from "node:path";
import { readLoadWait } from "./lib/load-wait.mjs";
import { repoRoot, resultsDir, sleep } from "./lib/stats.mjs";

// 负载常量复用 scripts/gate.sh 的 IME settle 复核那一组：唯一真源是 scripts/perf/load-wait.env，
// gate.sh source 它，这里经 lib/load-wait.mjs 读它。单跑本脚本（不经 gate.sh）读的是同一个文件，
// 不靠环境变量，也没有内置缺省值；文件缺失或读不懂即抛错退出。
const { LOAD_AVG_THRESHOLD, LOAD_SAMPLE_INTERVAL_SECONDS, LOAD_WAIT_MAX_SECONDS } = readLoadWait();
const METRIC = "dense-list-100k-callbacks";

const root = repoRoot();
const port = Number(process.env.LUMIR_PERF_PORT ?? 4373);
const triple = () => loadavg().map((x) => x.toFixed(2)).join("/");

if (!existsSync(path.join(root, "dist/index.html"))) {
  console.error("[perf] dense-list: 缺 dist/index.html，先 pnpm build（gate all 的 vite-build 一步）");
  process.exit(1);
}
try {
  const holder = execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" });
  if (holder.trim()) {
    console.error(`[perf] dense-list: 端口 ${port} 已被占用，拒绝复用未知来源的服务：\n${holder}`);
    process.exit(1);
  }
} catch {
  // lsof 无监听时退出码 1：端口空闲。
}

const waitStart = Date.now();
const loads = [];
let timedOut = false;
for (;;) {
  const one = loadavg()[0];
  loads.push(Number(one.toFixed(2)));
  if (one < LOAD_AVG_THRESHOLD) break;
  const waited = (Date.now() - waitStart) / 1000;
  if (waited >= LOAD_WAIT_MAX_SECONDS) {
    timedOut = true;
    break;
  }
  console.log(`[perf] dense-list: 等负载 1 分钟 load=${one.toFixed(2)} ≥ ${LOAD_AVG_THRESHOLD}（已等 ${Math.round(waited)}s / ${LOAD_WAIT_MAX_SECONDS}s）`);
  await sleep(LOAD_SAMPLE_INTERVAL_SECONDS * 1000);
}
const waitedSeconds = Math.round((Date.now() - waitStart) / 1000);
if (timedOut) {
  console.log(`::warning::[perf] dense-list: ${LOAD_WAIT_MAX_SECONDS}s 内负载没降到 ${LOAD_AVG_THRESHOLD} 以下，照样测量；读数按下方负载解读`);
}
const before = triple();
console.log(`[perf] dense-list: 开跑前 1/5/15 分钟负载 ${before}（等待 ${waitedSeconds}s，采样 ${loads.join(",")}）`);

// 先删上一次的结果：本次若在落盘前失败，陈旧读数不能冒充本次。
rmSync(path.join(resultsDir(), `${METRIC}.json`), { force: true });

const visual = path.join(root, "tests/visual");
const run = (args) => spawnSync("pnpm", ["--dir", visual, ...args], { stdio: "inherit", env: process.env });
for (const args of [["install", "--ignore-workspace", "--frozen-lockfile"], ["exec", "playwright", "install", "chromium"]]) {
  const r = run(args);
  if (r.status !== 0) {
    console.error(`[perf] dense-list: 准备步骤失败：pnpm ${args.join(" ")}（exit ${r.status}）`);
    process.exit(1);
  }
}
const env = {
  ...process.env,
  LUMIR_PERF_PORT: String(port),
  PERF_RESULTS_DIR: resultsDir(),
  PERF_DENSE_LIST_LOAD: JSON.stringify({ before, waitedSeconds, timedOut, threshold: LOAD_AVG_THRESHOLD, samples: loads }),
};
const r = spawnSync("pnpm", ["--dir", visual, "exec", "playwright", "test", "-c", "playwright.perf.config.ts"], {
  stdio: "inherit",
  env,
});
console.log(`[perf] dense-list: 结束后 1/5/15 分钟负载 ${triple()}；playwright exit=${r.status}`);
process.exit(r.status ?? 1);
