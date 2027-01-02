#!/usr/bin/env node
// scripts/gate-select.mjs — 按读入文件决定 quick 档工具自测是否执行（ADR 0020 / 行动清单 1.1）。
// 触发面以测试源码实际读入的文件与目录为准；改到任一读入文件即触发，未命中则 SKIP。
// GATE_FORCE_ALL=1 或非 quick 档由调用方跳过本判定、一律全跑。
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** 各门禁项的真实读入面（文件或目录前缀，目录以 / 结尾）。 */
export const GATE_INPUTS = {
  "gate-select-tests": [
    "scripts/gate-select.mjs",
    "scripts/gate-select.test.mjs",
    "scripts/gate.sh",
  ],
  "visual-cli-tests": [
    "scripts/visual/run.sh",
    "scripts/visual/run.test.mjs",
    "scripts/visual/stale-report.mjs",
    "scripts/visual/merge-reports.mjs",
    "scripts/gate.sh",
  ],
  "mutation-check-tests": [
    "scripts/visual/mutation-check.sh",
    "scripts/visual/mutation-check.test.mjs",
    "scripts/gate.sh",
  ],
  "visual-fingerprint-tests": [
    "scripts/visual/visual-fingerprint.mjs",
    "scripts/visual/visual-fingerprint.test.mjs",
    "scripts/visual/run.sh",
    "scripts/visual/browser-build.sh",
    "scripts/visual/merge-reports.mjs",
    "src/",
    "tests/visual/scenes/",
    "tests/visual/playwright.config.ts",
    "tests/visual/fixtures/",
    "vite.config.ts",
    "index.html",
    "scripts/gate.sh",
  ],
  "perf-fixture-tests": [
    "scripts/perf/",
    "tests/perf/",
    "scripts/gate.sh",
    ".github/workflows/perf.yml",
  ],
  "skill-eval-mock": [
    "src-tauri/src/harness/",
    "src-tauri/tests/skill_eval",
    "src-tauri/Cargo.toml",
    "src-tauri/Cargo.lock",
    "tests/skill-eval/",
    "scripts/skill-eval/",
    "scripts/gen-lumir-skill.mjs",
    "scripts/lumir-skill-exempt.json",
    "scripts/gate.sh",
  ],
  "acceptance-self-test": [
    "scripts/acceptance/",
    "scripts/docs-check.sh",
    "scripts/gate.sh",
    "src/save-all.ts",
    "src-tauri/Cargo.toml",
    "src-tauri/tauri.conf.json",
    "src-tauri/src/lib.rs",
    "src-tauri/src/main.rs",
    "src-tauri/src/logging.rs",
    "src-tauri/src/acceptance_isolation.rs",
    "src-tauri/src/acceptance_tap_probe.rs",
    "vite.config.ts",
  ],
};

export function matchesRule(file, rule) {
  if (rule.endsWith("/")) return file.startsWith(rule);
  return file === rule || file.startsWith(`${rule}/`) || file.startsWith(`${rule}.`);
}

export function matchInputs(gateName, changedFiles, rulesMap = GATE_INPUTS) {
  const rules = rulesMap[gateName];
  if (!rules) throw new Error(`未知门禁项：${gateName}`);
  return changedFiles.filter((file) => rules.some((rule) => matchesRule(file, rule)));
}

/** 收集相对基准分支分叉点的已提交改动 + 工作区改动（含未暂存与未跟踪）。 */
export function collectChangedFiles(cwd, baseRef = "master") {
  const git = (args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const files = new Set();
  // 1. 分叉点以来的提交改动（在 master 上则为空，此时靠工作区改动判断）
  try {
    const base = git(["merge-base", "HEAD", baseRef]).trim();
    if (base) {
      const head = git(["rev-parse", "HEAD"]).trim();
      if (base !== head) {
        for (const f of git(["diff", "--name-only", `${base}...HEAD`]).split("\n").filter(Boolean)) files.add(f);
      }
    }
  } catch {
    // 无 master 分支或浅克隆时保守全跑：返回特殊哨兵让上层走运行分支。
    return null;
  }
  // 2. 工作区改动（已暂存、未暂存、未跟踪）
  const status = git(["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  const entries = status.split("\0").filter(Boolean);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const xy = e.slice(0, 2);
    files.add(e.slice(3));
    if (xy.includes("R") || xy.includes("C")) files.add(entries[++i]);
  }
  // 3. 在 master 上且工作区干净（如合入后复验）：对最近一个提交的改动面做判断，
  //    保证 master 上刚合入提交跑 quick 也能命中该提交触及的读入面。
  if (files.size === 0) {
    try {
      for (const f of git(["diff-tree", "--no-commit-id", "--name-only", "-r", "-m", "HEAD"]).split("\n").filter(Boolean)) {
        files.add(f);
      }
    } catch {
      return null;
    }
  }
  return [...files].sort();
}

function main([cmd, gateName]) {
  if (cmd !== "should-run" || !gateName) {
    console.error("用法：gate-select.mjs should-run <gate-name>");
    return 2;
  }
  if (process.env.GATE_FORCE_ALL === "1") {
    console.log("RUN GATE_FORCE_ALL=1");
    return 0;
  }
  const changed = collectChangedFiles(process.cwd(), process.env.GATE_BASE_REF ?? "master");
  if (changed === null) {
    console.log("RUN 无法计算改动集（保守全跑）");
    return 0;
  }
  const hits = matchInputs(gateName, changed);
  if (hits.length > 0) {
    console.log(`RUN 命中读入面：${hits.slice(0, 3).join(", ")}${hits.length > 3 ? ` 等 ${hits.length} 个` : ""}`);
    return 0;
  }
  console.log(`SKIP 未触及读入面（改动 ${changed.length} 个文件；设 GATE_FORCE_ALL=1 强制全跑）`);
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
