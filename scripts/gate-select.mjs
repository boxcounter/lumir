#!/usr/bin/env node
// scripts/gate-select.mjs — 按读入文件决定 quick 档工具自测是否执行（ADR 0020 / 行动清单 1.1）。
// 触发面以测试源码实际读入的文件与目录为准；改到任一读入文件即触发，未命中则 SKIP。
// GATE_FORCE_ALL=1 或非 quick 档由调用方跳过本判定、一律全跑。
import { existsSync as entryExists, realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** 各门禁项的真实读入面（文件或目录前缀，目录以 / 结尾）。 */
export const GATE_INPUTS = {
  "gate-select-tests": [
    "scripts/acceptance/check-suite.sh",
    "scripts/gate-select.mjs",
    "scripts/gate-select.test.mjs",
    "scripts/gate.sh",
  ],
  "visual-cli-tests": [
    "tests/visual/scenes/",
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
    "scripts/acceptance/", "scripts/infra-health-retry.mjs", "scripts/infra-health-log.mjs", "tests/unit/",
    "scripts/visual/visual-fingerprint.mjs",
    "scripts/visual/visual-fingerprint.test.mjs",
    "scripts/visual/run.sh",
    "scripts/visual/browser-build.sh",
    "scripts/visual/merge-reports.mjs",
    "src/",
    "tests/visual/scenes/",
    "tests/visual/playwright.config.ts", "tests/visual/webkit-env.ts",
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
    "src-tauri/",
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
    "src/", "src-tauri/", "scripts/lumir-sources.mjs",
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
  const common = ["scripts/gate-select.mjs", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"];
  return changedFiles.filter((file) => common.includes(file) || rules.some((rule) => matchesRule(file, rule)));
}

/** 收集相对基准分支分叉点的已提交改动 + 工作区改动（含未暂存与未跟踪）。 */
export function collectChangedFiles(cwd, baseRef = "master") {
  const git = (args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  try {
    let base = git(["merge-base", "HEAD", baseRef]).trim();
    if (base === git(["rev-parse", "HEAD"]).trim()) {
      // 主线复验覆盖所有未推送提交，至少包括最近一次合并。
      const refs = git(["for-each-ref", "--format=%(refname)", "refs/remotes/origin/master"]).trim();
      const upstream = refs && git(["merge-base", "HEAD", "origin/master"]).trim();
      base = upstream && upstream !== base ? upstream : "HEAD^1";
    }
    const files = new Set();
    // 历史、索引和工作区分别取两端，路径不经 Git 引号转义。
    for (const args of [[base, "HEAD"], ["--cached", "HEAD"], []]) {
      const names = git(["diff", "--no-renames", "--name-only", "-z", ...args, "--"]);
      for (const name of names.split("\0")) if (name) files.add(name);
    }
    for (const name of git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0")) {
      if (name) files.add(name);
    }
    return [...files].sort();
  } catch {
    return null;
  }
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

if (process.argv[1] && entryExists(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
