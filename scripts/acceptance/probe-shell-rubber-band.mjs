#!/usr/bin/env node
// 真实 WKWebView 合成层回弹探针：连续手势 + 保持期窗口截图 + modeline 像素边界判定。
// DOM/AX 读数只作事件路径与场景前置断言，不能替代像素判据。
import { spawn, execFileSync, spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const HELP = `用法: node scripts/acceptance/probe-shell-rubber-band.mjs --window-id <id> --x <screen-x> --y <screen-y> --base-url <url> --expect-target <class> --expect-boundary <kind> [选项]

必填:
  --window-id <id>      CGWindowID（不是 AX window id）
  --x / --y <point>     手势落点，Quartz 全局屏幕坐标
  --base-url <url>      验收 dev server；采集 wheel 路径并确认事件进入目标 webview
  --expect-target <c>   事件路径上必须出现的结构 class token，如 cm-scroller
  --expect-boundary <k> zero / top / bottom / within；按最后一个本次 wheel 事件判定

选项:
  --label <name>        证据前缀，默认 gesture
  --dy <pixels>         纵向手势量，默认 -900；负 = 向下越界
  --hold-ms <ms>        保持时长，默认 4000，最小 3000
  --steps <n>           changed 事件数，默认 45
  --out-dir <dir>       证据目录，默认 .local/probes/shell-rubber-band
  -h, --help            显示帮助

退出码: 0 = 场景前置成立且 modeline 保持不动；1 = 检到位移；2 = 通道/场景前置/图片/参数无效。`;

function argsOf(argv) {
  const options = { label: "gesture", dy: "-900", holdMs: 4000, steps: 45, baseUrl: null, expectTarget: null, expectBoundary: null, outDir: path.join(ROOT, ".local", "probes", "shell-rubber-band") };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "-h" || flag === "--help") return { help: true };
    const value = argv[++i];
    if (value === undefined) throw new Error(`${flag} 缺值`);
    if (flag === "--window-id") options.windowId = value;
    else if (flag === "--x") options.x = value;
    else if (flag === "--y") options.y = value;
    else if (flag === "--label") options.label = value;
    else if (flag === "--dy") options.dy = value;
    else if (flag === "--hold-ms") options.holdMs = Number(value);
    else if (flag === "--steps") options.steps = Number(value);
    else if (flag === "--base-url") options.baseUrl = value;
    else if (flag === "--expect-target") options.expectTarget = value;
    else if (flag === "--expect-boundary") options.expectBoundary = value;
    else if (flag === "--out-dir") options.outDir = path.resolve(value);
    else throw new Error(`未知参数 ${flag}`);
  }
  return options;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const phaseTime = (trace, phase) => {
  const match = new RegExp(`^phase=${phase} ts_ms=(\\d+)$`, "m").exec(trace);
  return match ? Number(match[1]) : null;
};

function boundaryMatches(boundary, element) {
  const range = element.scrollHeight - element.clientHeight;
  if (boundary === "zero") return range === 0;
  if (boundary === "top") return range > 0 && element.scrollTop <= 0;
  if (boundary === "bottom") return range > 0 && element.scrollTop >= range - 1;
  if (boundary === "within") return range > 0 && element.scrollTop > 0 && element.scrollTop < range;
  return false;
}

async function main() {
  const options = argsOf(process.argv.slice(2));
  if (options.help) { console.log(HELP); return 0; }
  if (!options.windowId || !options.x || !options.y || !options.baseUrl || !options.expectTarget || !options.expectBoundary) {
    throw new Error("window-id / x / y / base-url / expect-target / expect-boundary 必填");
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(options.expectTarget)) throw new Error("expect-target 必须是单个结构 class token");
  if (!["zero", "top", "bottom", "within"].includes(options.expectBoundary)) throw new Error("expect-boundary 只能是 zero / top / bottom / within");
  if (!Number.isFinite(options.holdMs) || options.holdMs < 3000) throw new Error("hold-ms 必须是 >= 3000 的数值");
  if (!Number.isInteger(options.steps) || options.steps < 1) throw new Error("steps 必须是 >= 1 的整数");
  if (!/^[a-zA-Z0-9_-]+$/.test(options.label)) throw new Error("label 只能含字母、数字、_、-");
  mkdirSync(options.outDir, { recursive: true });
  const prefix = (name) => path.join(options.outDir, `${options.label}-${name}`);
  rmSync(prefix("analysis.json"), { force: true });
  rmSync(prefix("run.json"), { force: true });
  const capture = (name) => execFileSync("screencapture", ["-x", `-l${options.windowId}`, prefix(`${name}.png`)], { stdio: "inherit" });

  capture("rest");
  const gestureStartedAt = Date.now();
  const gestureLog = openSync(prefix("gesture.log"), "w");
  const child = spawn("/usr/bin/swift", [path.join(ROOT, "scripts/acceptance/lib/cgevent-click.swift"), options.x, options.y, "9", options.dy, String(options.holdMs), String(options.steps)], { stdio: ["ignore", gestureLog, gestureLog] });
  const done = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(`连续手势退出码 ${code}`)));
  });

  const holdingDeadline = Date.now() + 30000 + options.steps * 20;
  let holdingTs = null;
  while (holdingTs === null) {
    const trace = readFileSync(prefix("gesture.log"), "utf8");
    holdingTs = phaseTime(trace, "holding");
    if (holdingTs !== null) break;
    if (child.exitCode !== null) throw new Error("连续手势在 holding 前退出");
    if (Date.now() >= holdingDeadline) throw new Error("等待连续手势 holding 超时");
    await sleep(25);
  }

  const holdCaptureStartedAt = Date.now();
  capture("hold");
  const holdCaptureCompletedAt = Date.now();
  const probeLog = openSync(prefix("probe.log"), "w");
  try {
    execFileSync(process.execPath, [path.join(ROOT, "scripts/acceptance/probe-scroll-boundary.mjs"), "--base-url", options.baseUrl, "--out-dir", options.outDir, "--label", `${options.label}-hold`], { stdio: ["ignore", probeLog, "inherit"] });
  } finally {
    closeSync(probeLog);
  }
  await done;
  closeSync(gestureLog);
  capture("after");

  const gestureTrace = readFileSync(prefix("gesture.log"), "utf8");
  const endedTs = phaseTime(gestureTrace, "ended");
  if (!/^mode=9 .*frontmost=lumir\s*$/im.test(gestureTrace)) {
    console.error("probe-shell-rubber-band: 手势未投到前台的 Lumir，本次像素比较无效");
    return 2;
  }
  if (endedTs === null || holdCaptureStartedAt < holdingTs || holdCaptureCompletedAt > endedTs) {
    console.error("probe-shell-rubber-band: hold.png 未完整落在手势 holding 相位内");
    return 2;
  }

  const readingName = readdirSync(options.outDir)
    .filter((name) => name.startsWith(`readings-${options.label}-hold-`) && name.endsWith(".json"))
    .sort()
    .at(-1);
  const readings = readingName ? JSON.parse(readFileSync(path.join(options.outDir, readingName), "utf8")) : null;
  const devicePixelRatio = readings?.samples?.at(-1)?.viewport?.devicePixelRatio;
  if (devicePixelRatio !== 2) {
    console.error(`probe-shell-rubber-band: 当前像素判据只验证过 DPR=2，实际 ${devicePixelRatio ?? "missing"}`);
    return 2;
  }
  const currentEvents = (readings?.samples ?? []).flatMap((sample) => sample.wheelEvents ?? []).filter((event) => event.ts >= gestureStartedAt);
  const latest = currentEvents.at(-1);
  const target = latest?.path?.find((element) => (element.className ?? "").split(/\s+/).includes(options.expectTarget));
  if (!target || !boundaryMatches(options.expectBoundary, target)) {
    const range = target ? target.scrollHeight - target.clientHeight : null;
    console.error(`probe-shell-rubber-band: 场景前置不成立（期望 ${options.expectTarget}/${options.expectBoundary}，实际 range=${range} scrollTop=${target?.scrollTop ?? "missing"}）`);
    return 2;
  }

  writeFileSync(prefix("run.json"), `${JSON.stringify({
    gestureStartedAt,
    holdingTs,
    holdCaptureStartedAt,
    holdCaptureCompletedAt,
    endedTs,
    devicePixelRatio,
    expectTarget: options.expectTarget,
    expectBoundary: options.expectBoundary,
    observedScrollTop: target.scrollTop,
    observedRange: target.scrollHeight - target.clientHeight,
    wheelEventCount: currentEvents.length,
  }, null, 2)}\n`);

  const analysis = spawnSync("/usr/bin/swift", [path.join(ROOT, "scripts/acceptance/lib/modeline-pixel-drift.swift"), prefix("rest.png"), prefix("hold.png")], { encoding: "utf8" });
  const output = analysis.stdout.trim();
  if (output) writeFileSync(prefix("analysis.json"), `${output}\n`);
  console.log(output || analysis.stderr.trim());
  if (analysis.error || analysis.status === 2 || analysis.status === null) return 2;
  return analysis.status === 0 ? 0 : 1;
}

main().then((code) => { process.exitCode = code; }, (error) => {
  console.error(`probe-shell-rubber-band: ${error.message}`);
  process.exitCode = 2;
});
