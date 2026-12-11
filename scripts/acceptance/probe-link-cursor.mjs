#!/usr/bin/env node
// 链接光标探针（change align-link-activation-dec11 的 tasks 0.1 / 5.2；**待真机时段**，未执行）。
//
// 要回答的问题：编辑器正文外链上按住 ⌘ 时，真机光标是否变回箭头（Alex 观察，机制未定位）？
// 光标形状不在 AX 树里，也不在 chromium 里，判据只能是**带光标的屏幕截图**（screencapture -C）。
//
// 做法：把真实光标移到链接中心 → 依次截「不按 / 按 ⌘ / 松开 ⌘」三态，各截一张含光标的小图，
// 并打印每张图的 sha256。不按与按 ⌘ 两张哈希不同 = 光标（或链接外观）在按 ⌘ 时变了；
// 哈希相同 = 光标没变。哈希只是机器读数，**是不是「变回箭头」要看图**（归 Alex 手感复核）。
//
// 用法（真机、前台窗口、合成 vault，MUST NOT 指向真实 vault）：
//   node scripts/acceptance/probe-link-cursor.mjs --x <屏幕 x> --y <屏幕 y> [--label <名>] [--out-dir <目录>]
//   --x / --y   链接显示文本中心的 Quartz 全局屏幕坐标（与 probe-shell-rubber-band 同口径）
//   --label     证据前缀，默认 link
//   --out-dir   证据目录，默认 .local/probes/link-cursor
//
// 前置：先用 `node scripts/acceptance/run.mjs 12` 或手动起验收实例并打开 links.md（光标在文档首）；
// 把窗口放在前台。本脚本不起 app、不点击、不写文档，只移动光标并按放 ⌘。
// 退出码：0 = 三态截图已落盘（哈希是否相同见输出）；2 = 参数 / 通道无效。
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const CLICK = path.join(HERE, "lib", "cgevent-click.swift");
const KEY = path.join(HERE, "lib", "cgevent-key.swift");

function parseArgs(argv) {
  const options = { label: "link", outDir: path.join(ROOT, ".local", "probes", "link-cursor") };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[++i];
    if (value === undefined) throw new Error(`${flag} 缺值`);
    if (flag === "--x") options.x = Number(value);
    else if (flag === "--y") options.y = Number(value);
    else if (flag === "--label") options.label = value;
    else if (flag === "--out-dir") options.outDir = path.resolve(value);
    else throw new Error(`未知参数 ${flag}`);
  }
  if (!Number.isFinite(options.x) || !Number.isFinite(options.y)) throw new Error("--x / --y 必填且为数值");
  return options;
}

function swift(script, args) {
  const result = spawnSync("swift", [script, ...args.map(String)], { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`swift ${path.basename(script)} 失败（${result.status}）：${result.stderr}`);
}

function shot(file, x, y) {
  // -C 含光标；-x 静音；-R 区域：链接中心附近 120×80 点。
  execFileSync("screencapture", ["-C", "-x", "-R", `${Math.round(x - 60)},${Math.round(y - 40)},120,80`, file]);
  return createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 16);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  mkdirSync(options.outDir, { recursive: true });
  const out = (state) => path.join(options.outDir, `${options.label}-${state}.png`);
  const hashes = {};
  swift(CLICK, [options.x, options.y, 0]); // 只移动光标
  await new Promise((r) => setTimeout(r, 400));
  hashes.plain = shot(out("plain"), options.x, options.y);
  try {
    swift(KEY, ["--modifier", 55, "down"]);
    await new Promise((r) => setTimeout(r, 400));
    hashes.meta = shot(out("meta"), options.x, options.y);
  } finally {
    swift(KEY, ["--modifier", 55, "up"]); // 无论如何松开 ⌘
  }
  await new Promise((r) => setTimeout(r, 400));
  hashes.released = shot(out("released"), options.x, options.y);
  console.log(JSON.stringify({ outDir: options.outDir, hashes, cursorChangedOnMeta: hashes.plain !== hashes.meta }));
  console.log("哈希只是机器读数；「光标是否变回箭头」请看三张图（归 Alex 手感复核）。");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
});
