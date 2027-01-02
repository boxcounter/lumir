#!/usr/bin/env node
// scripts/visual/visual-fingerprint.mjs —— 整档视觉回归的「构建输入指纹」与全绿结果的沿用记录。
//
// 用途（scripts/gate.sh 的 visual-regression）：当前提交的构建输入与某次**全绿整档**完全相同
// 时，沿用那次结果、不重跑——只改文档 / openspec 的提交不再触发约 24 分钟级的整档。
//
// 指纹 = 排除名单外所有入库文件的 git blob 哈希（git ls-tree -r HEAD）+ 运行环境（node / pnpm
// 版本、OS 内核版本与 build 号、系统与用户字体目录摘要、Playwright 浏览器构建目录名、会改变
// 用例集或判据的环境变量：CI 与 NEUTRAL_ENV 之外的 LUMIR_*）。采用**排除名单**而不是包含名单：仓库里新增
// 的任何顶层目录 / 文件默认算构建输入，漏登记只会多跑一次，不会假绿。排除名单只收「视觉回归
// 的构建与测试都不读」的路径，收录前须核对（grep 消费者）：
//   docs/、openspec/、.github/、src-tauri/、AGENTS.md、README.md、REVIEW.md、LICENSE、NOTICE。
// src-tauri/ 的依据：视觉回归只构建前端（`pnpm build` = 根 tsconfig 的 include ["src"] + vite build），
// 跑在 vite preview + tauri-stub 上；src/ 与 tests/visual/ 对 src-tauri 的引用全在注释里（2026-12-13
// grep 核对）。ts-rs 导出的 src/bindings/** 在 src/ 下，仍算输入。
// （tests/visual/README.md、scripts/acceptance/** 等子目录不排除：视觉 spec 会读验收场景与 fixture，
// vite.config.ts 也 import 验收驱动，判据保守。）
//
// 工作区不干净（排除名单外有未提交改动或未跟踪文件）时不算指纹：已提交的树不能代表实际构建
// 输入。此时既不沿用、也不记录。
//
// 记录落在 git 公共目录（各 worktree 共享，不入库）：$(git rev-parse --git-common-dir)/lumir-gate/
// visual-pass.tsv，每行 `指纹<TAB>提交<TAB>时间<TAB>日志副本路径`；日志副本在同目录 logs/ 下，
// 副本不在了就不命中。
//
// 子命令：
//   compute            打印指纹；工作区不干净时打印 `DIRTY <路径…>` 并退出码 3；git / 环境读取
//                      失败时错误进 stderr、退出码 1（gate.sh 据此区分「不干净」与「算不出」）
//   lookup <指纹>       命中则打印该行（提交 / 时间 / 日志），退出码 0；未命中退出码 1
//   record <指纹> <日志> 追加一行
import { existsSync as entryExists, realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const EXCLUDED_PREFIXES = ["docs/", "openspec/", ".github/", "src-tauri/"];
export const EXCLUDED_FILES = ["AGENTS.md", "README.md", "REVIEW.md", "LICENSE", "NOTICE"];

export function isExcluded(file) {
  return EXCLUDED_FILES.includes(file) || EXCLUDED_PREFIXES.some((p) => file.startsWith(p));
}

function git(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

/** 排除名单外的未提交改动 / 未跟踪文件（含已暂存未提交）。 */
export function dirtyInputs(cwd) {
  const out = git(["status", "--porcelain=v1", "-z", "--untracked-files=all"], cwd);
  const files = [];
  const entries = out.split("\0").filter(Boolean);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const status = e.slice(0, 2);
    files.push(e.slice(3));
    if (status.includes("R") || status.includes("C")) files.push(entries[++i]);
  }
  return files.filter((f) => !isExcluded(f));
}

// 不改变用例集与判据的环境变量（端口、worker 数、跑道开关、报告路径、本开关自身、浏览器副本路径）。
// 其余 LUMIR_* 与 CI 一律进指纹：它们会改变跑哪些用例或判据（CI 跳过本地断言、变异注入开关等），
// 带着它们跑出的全绿只能被同样带着它们的运行沿用。
export const NEUTRAL_ENV = [
  "LUMIR_VISUAL_PORT", "LUMIR_VISUAL_WORKERS", "LUMIR_VISUAL_LANES", "LUMIR_VISUAL_JSON_REPORT",
  "LUMIR_GATE_VISUAL_REUSE", "LUMIR_VISUAL_FRESH_SERVER",
];
// 系统按需下载的字体（中文回退 PingFang、手动下载的 Songti 等）装在 AssetsV2 的 MobileAsset_Font* 下。
const ASSETS = "/System/Library/AssetsV2";
const FONT_DIRS = [
  "/System/Library/Fonts",
  "/Library/Fonts",
  path.join(os.homedir(), "Library/Fonts"),
  ...(existsSync(ASSETS)
    ? readdirSync(ASSETS).filter((n) => n.startsWith("com_apple_MobileAsset_Font")).map((n) => path.join(ASSETS, n))
    : []),
];

/** 字体目录清单（文件名 + 大小 + mtime）的摘要：字体栈全靠系统字体，装 / 删字体会改变渲染。 */
export function fontDigest(dirs = FONT_DIRS) {
  const h = createHash("sha256");
  const walk = (dir) => {
    let names;
    try {
      names = readdirSync(dir).sort();
    } catch {
      return;
    }
    for (const name of names) {
      const p = path.join(dir, name);
      let st;
      try {
        st = statSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(p);
      else h.update(`${p}\t${st.size}\t${Math.floor(st.mtimeMs)}\n`);
    }
  };
  for (const d of dirs) walk(d);
  return h.digest("hex").slice(0, 16);
}

/** 运行环境里会改变视觉回归结果、但不在仓库里的部分。 */
export function environment(env = process.env) {
  const out = [`node ${process.version}`, `os ${os.platform()} ${os.release()}`];
  try {
    out.push(`os-build ${execFileSync("sw_vers", ["-buildVersion"], { encoding: "utf8" }).trim()}`);
  } catch {
    out.push("os-build NA");
  }
  out.push(`fonts ${fontDigest()}`);
  const behavioural = Object.keys(env)
    .filter((k) => (k === "CI" || k.startsWith("LUMIR_")) && !NEUTRAL_ENV.includes(k))
    .sort()
    .map((k) => `${k}=${env[k]}`);
  out.push(`env ${behavioural.join(" ") || "-"}`);
  return [...out, ...toolEnvironment(env)];
}

/** 构建 / 浏览器工具链：pnpm 版本与 Playwright 浏览器构建目录名（版本号在目录名里）。 */
function toolEnvironment(env) {
  const out = [];
  try {
    out.push(`pnpm ${execFileSync("pnpm", ["--version"], { encoding: "utf8" }).trim()}`);
  } catch {
    out.push("pnpm NA");
  }
  const cache = env.PLAYWRIGHT_BROWSERS_PATH ?? path.join(os.homedir(), "Library/Caches/ms-playwright");
  const builds = existsSync(cache) ? readdirSync(cache).filter((n) => !n.startsWith(".")).sort() : [];
  out.push(`playwright-browsers ${builds.join(",") || "NA"}`);
  return out;
}

export function computeFingerprint(cwd, envLines = environment()) {
  const tree = git(["ls-tree", "-r", "--full-tree", "HEAD"], cwd)
    .split("\n")
    .filter(Boolean)
    .filter((line) => !isExcluded(line.slice(line.indexOf("\t") + 1)));
  const h = createHash("sha256");
  for (const line of tree) h.update(line + "\n");
  h.update("--env--\n");
  for (const line of envLines) h.update(line + "\n");
  return h.digest("hex").slice(0, 32);
}

function recordFile(cwd) {
  const common = path.resolve(cwd, git(["rev-parse", "--git-common-dir"], cwd).trim());
  return path.join(common, "lumir-gate", "visual-pass.tsv");
}

/** 命中的前提之一是被沿用的整档日志仍在：日志是「那次确实全绿」的唯一凭据，丢了就重跑。 */
export function lookup(cwd, fp, file = recordFile(cwd)) {
  if (!existsSync(file)) return undefined;
  return readFileSync(file, "utf8")
    .split("\n")
    .reverse()
    .find((line) => {
      const cols = line.split("\t");
      return cols[0] === fp && cols[3] !== undefined && cols[3] !== "" && existsSync(cols[3]);
    });
}

/**
 * 记录一次全绿整档：把日志复制进记录目录（`$TMPDIR` 下的原日志会被系统清理，指针几天后就失效），
 * 记录行里的日志路径指向副本。
 */
export const LOG_MAX_FILES = 50;
export const LOG_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** 最近 maxFiles 份或 maxAgeMs 内的日志均保留。 */
export function pruneLogs(dir, { maxFiles = LOG_MAX_FILES, maxAgeMs = LOG_MAX_AGE_MS, now = Date.now() } = {}) {
  if (!existsSync(dir)) return 0;
  const entries = readdirSync(dir)
    .filter((n) => n.endsWith(".log"))
    .map((n) => {
      const p = path.join(dir, n);
      try {
        return { p, mtimeMs: statSync(p).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  let removed = 0;
  entries.forEach((entry, idx) => {
    if (idx >= maxFiles && now - entry.mtimeMs > maxAgeMs) {
      try {
        rmSync(entry.p, { force: true });
        removed += 1;
      } catch {}
    }
  });
  return removed;
}

export function record(cwd, fp, log, file = recordFile(cwd)) {
  const dir = path.join(path.dirname(file), "logs");
  mkdirSync(dir, { recursive: true });
  const commit = git(["rev-parse", "--short=8", "HEAD"], cwd).trim();
  const copy = path.join(dir, `${fp}-${commit}.log`);
  copyFileSync(log, copy);
  appendFileSync(file, [fp, commit, new Date().toISOString(), copy].join("\t") + "\n");
  pruneLogs(dir);
}

function main([cmd, ...args]) {
  const cwd = process.cwd();
  switch (cmd) {
    case "compute": {
      const dirty = dirtyInputs(cwd);
      if (dirty.length > 0) {
        console.log(`DIRTY ${dirty.slice(0, 5).join(" ")}${dirty.length > 5 ? ` …（共 ${dirty.length} 个）` : ""}`);
        return 3;
      }
      console.log(computeFingerprint(cwd));
      return 0;
    }
    case "lookup": {
      const hit = lookup(cwd, args[0]);
      if (!hit) return 1;
      console.log(hit);
      return 0;
    }
    case "record":
      record(cwd, args[0], args[1] ?? "");
      return 0;
    default:
      console.error("用法：visual-fingerprint.mjs compute | lookup <指纹> | record <指纹> <日志>");
      return 2;
  }
}

if (process.argv[1] && entryExists(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
