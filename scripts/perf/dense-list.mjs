// 本地浏览器性能预算：Chromium 密集列表、Chromium 与已安装的 WebKit 输入法收尾。
// 依赖本轮 dist；负载等待、端口独占后，交给 Playwright 单 worker 串行判定（spec §6）。
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { loadavg } from "node:os";
import path from "node:path";
import { readLoadWait } from "./lib/load-wait.mjs";
import { repoRoot, resultsDir, sleep } from "./lib/stats.mjs";

// 两类预算共用一次负载等待，缺配置直接失败。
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
