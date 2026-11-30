#!/usr/bin/env node
// 壳层滚动边界的 WKWebView 只读测量探针（change fix-editor-overscroll-shell-nov30 的 tasks 1）。
//
// 用法（真机窗口内，app 由验收 dev server 起，见 --help 的「前置」）：
//   node scripts/acceptance/probe-scroll-boundary.mjs --label rest
//   node scripts/acceptance/probe-scroll-boundary.mjs --label normal --duration-ms 2000 --interval-ms 40
//   node scripts/acceptance/probe-scroll-boundary.mjs --label overscroll --duration-ms 3000
//   node scripts/acceptance/probe-scroll-boundary.mjs --label release --duration-ms 1500
//   node scripts/acceptance/probe-scroll-boundary.mjs --analyze <readings.json>
//
// 探针只读：采集 root / body / #app / .app-shell / .modeline / pane 链 / .cm-scroller 的
// scrollTop、scrollHeight、clientHeight、rect 与 overflow / overscroll 计算值。滚轮（真实越界
// 输入）由 KimiCU 或 `lib/cgevent-click.swift` 的 mode 8 在外部注入——本脚本不碰鼠标、不改页面。
// 证据落**主仓** `.local/probes/editor-overscroll-shell-nov30/`（git 外，worktree 清理后仍可复核）。
import { execFileSync } from "node:child_process";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatScrollSummary, summarizeScrollProbe } from "./lib/scroll-probe.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKTREE_ROOT = path.resolve(HERE, "../..");
const DEFAULT_PORT = 1430;
const DEFAULT_OUT_DIR = path.join(mainRepoRoot(), ".local", "probes", "editor-overscroll-shell-nov30");

const HELP = `用法: node scripts/acceptance/probe-scroll-boundary.mjs [选项]

选项:
  --label <name>        本次采样的时点名（rest / normal / overscroll / release…），默认 sample
  --samples <n>         连续采样数，默认 1
  --interval-ms <ms>    采样间隔，默认 40
  --duration-ms <ms>    按持续时间采样（优先于 --samples；至少采 1 次）
  --base-url <url>      验收 dev server 地址，默认 http://127.0.0.1:\${LUMIR_ACCEPTANCE_PORT ?? 1430}
  --out-dir <dir>       证据目录，默认 <主仓>/.local/probes/editor-overscroll-shell-nov30
  --wait-timeout-ms <ms> 等驱动就绪的上限，默认 10000
  --json                只打印完整 JSON（默认打印人读摘要）
  --analyze <file>      不连 app，重新汇总一份已有 readings.json
  -h, --help            本帮助

前置（真机窗口内）:
  1. 起验收实例：由 scripts/acceptance/run.mjs 起，或
     LUMIR_ACCEPTANCE_PORT=1430 LUMIR_ACCEPTANCE_SCROLL_PROBE=1 pnpm tauri dev
  2. 页面驱动就绪后（端点打印「验收滚动边界探针已装入」），把 app 置前并注入真实滚轮。
  3. 依次采 rest / normal / overscroll / release 四段；越界段要覆盖到底后继续滚与到顶后继续滚。

退出码: 0 = 采样完成；2 = 探针不可用（驱动未注入 / 端点不可达，本次读数不算数）；1 = 其它错误。`;

function mainRepoRoot() {
  try {
    const common = execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd: WORKTREE_ROOT, encoding: "utf8" }).trim();
    return path.dirname(path.resolve(WORKTREE_ROOT, common));
  } catch {
    return WORKTREE_ROOT;
  }
}

function parseArgs(argv) {
  const options = {
    label: "sample",
    samples: 1,
    intervalMs: 40,
    durationMs: null,
    baseUrl: `http://127.0.0.1:${process.env.LUMIR_ACCEPTANCE_PORT ?? DEFAULT_PORT}`,
    outDir: DEFAULT_OUT_DIR,
    waitTimeoutMs: 10_000,
    json: false,
    analyze: null,
    help: false,
  };
  const needValue = (index, flag) => {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} 需要一个值`);
    return value;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "-h" || flag === "--help") options.help = true;
    else if (flag === "--json") options.json = true;
    else if (flag === "--label") options.label = needValue(i++, flag);
    else if (flag === "--samples") options.samples = positiveInt(needValue(i++, flag), flag);
    else if (flag === "--interval-ms") options.intervalMs = positiveInt(needValue(i++, flag), flag);
    else if (flag === "--duration-ms") options.durationMs = positiveInt(needValue(i++, flag), flag);
    else if (flag === "--base-url") options.baseUrl = needValue(i++, flag).replace(/\/+$/, "");
    else if (flag === "--out-dir") options.outDir = path.resolve(needValue(i++, flag));
    else if (flag === "--wait-timeout-ms") options.waitTimeoutMs = positiveInt(needValue(i++, flag), flag);
    else if (flag === "--analyze") options.analyze = path.resolve(needValue(i++, flag));
    else throw new Error(`未知选项 ${flag}`);
  }
  return options;
}

function positiveInt(value, flag) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) throw new Error(`${flag} 需要正整数，实际 ${JSON.stringify(value)}`);
  return number;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestJson(url, { timeoutMs = 8_000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { cache: "no-store", signal: controller.signal });
    const text = await response.text();
    const payload = text === "" ? null : JSON.parse(text);
    return { status: response.status, payload };
  } finally {
    clearTimeout(timer);
  }
}

async function waitReady(baseUrl, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = "端点不可达";
  while (Date.now() < deadline) {
    try {
      const { status, payload } = await requestJson(`${baseUrl}/__lumir-scroll-probe/ready`, { timeoutMs: 2_000 });
      if (status === 200 && payload?.ready === true) return;
      last = `HTTP ${status} ${JSON.stringify(payload)}`;
    } catch (error) {
      last = String(error?.message ?? error);
    }
    await sleep(150);
  }
  const error = new Error(
    `滚动边界探针未就绪（${timeoutMs}ms）：${last}。` +
      "探针只在验收实例的 Vite dev server 注入——确认实例以 LUMIR_ACCEPTANCE_PORT 启动、" +
      "并设了 LUMIR_ACCEPTANCE_SCROLL_PROBE=1，且端口与 --base-url 一致。",
  );
  error.code = "PROBE_UNAVAILABLE";
  throw error;
}

async function readSnapshot(baseUrl) {
  const { status, payload } = await requestJson(`${baseUrl}/__lumir-scroll-probe/snapshot`, { timeoutMs: 8_000 });
  if (status !== 200 || !payload?.sample) {
    const error = new Error(`snapshot 取数失败：HTTP ${status} ${JSON.stringify(payload)}`);
    if (status === 504 || status === 502) error.code = "PROBE_UNAVAILABLE";
    throw error;
  }
  return payload.sample;
}

async function collectSeries(options) {
  await waitReady(options.baseUrl, options.waitTimeoutMs);
  const samples = [];
  const startedAt = new Date().toISOString();
  const deadline = options.durationMs === null ? null : Date.now() + options.durationMs;
  for (;;) {
    samples.push(await readSnapshot(options.baseUrl));
    if (deadline === null) {
      if (samples.length >= options.samples) break;
    } else if (Date.now() >= deadline) {
      break;
    }
    await sleep(options.intervalMs);
  }
  return { label: options.label, startedAt, baseUrl: options.baseUrl, intervalMs: options.intervalMs, samples };
}

function safeLabel(label) {
  return label.replace(/[^\w.-]+/g, "-").slice(0, 60) || "sample";
}

async function writeEvidence(record, outDir) {
  await mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(outDir, `readings-${safeLabel(record.label)}-${stamp}.json`);
  await writeFile(file, `${JSON.stringify(record, null, 2)}\n`);
  await appendFile(
    path.join(outDir, "sessions.jsonl"),
    `${JSON.stringify({
      label: record.label,
      startedAt: record.startedAt,
      sampleCount: record.summary.sampleCount,
      verdict: record.summary.verdict,
      modelineBottomSpan: record.summary.modeline.bottom.span,
      file,
    })}\n`,
  );
  return file;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }
  if (options.analyze) {
    const parsed = JSON.parse(await readFile(options.analyze, "utf8"));
    const samples = Array.isArray(parsed) ? parsed : parsed.samples;
    const summary = summarizeScrollProbe(samples);
    console.log(options.json ? JSON.stringify({ file: options.analyze, summary }, null, 2) : formatScrollSummary(summary));
    return;
  }

  const record = await collectSeries(options);
  record.summary = summarizeScrollProbe(record.samples);
  const file = await writeEvidence(record, options.outDir);
  if (options.json) {
    console.log(JSON.stringify({ file, ...record }, null, 2));
  } else {
    console.log(formatScrollSummary(record.summary));
    console.log(`证据：${file}`);
  }
}

main().catch((error) => {
  console.error(`probe-scroll-boundary: ${error?.message ?? error}`);
  process.exit(error?.code === "PROBE_UNAVAILABLE" ? 2 : 1);
});
