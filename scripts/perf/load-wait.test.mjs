// scripts/perf/load-wait.test.mjs — 负载等待常量真源校验（scripts/perf/load-wait.env → dense-list.mjs）。
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LOAD_WAIT_FILE, LOAD_WAIT_KEYS, readLoadWait, readLoadWaitRaw } from "./lib/load-wait.mjs";
import { repoRoot } from "./lib/stats.mjs";

const root = repoRoot();
const gateText = readFileSync(path.join(root, "scripts/gate.sh"), "utf8");
const denseText = readFileSync(path.join(root, "scripts/perf/dense-list.mjs"), "utf8");
const KEY_RE = LOAD_WAIT_KEYS.join("|");

/** dense-list.mjs 必须从 readLoadWait() 解构全部三个键，且不得另写数字字面量。 */
export function denseListProblems(text) {
  const problems = [];
  const destructure = text.match(/const\s*\{([^}]*)\}\s*=\s*readLoadWait\(\)/);
  const names = destructure ? destructure[1].split(",").map((s) => s.trim()) : [];
  for (const key of LOAD_WAIT_KEYS) {
    if (!names.includes(key)) problems.push(`未从 readLoadWait() 取 ${key}`);
  }
  for (const m of text.matchAll(new RegExp(`\\b(${KEY_RE})\\s*=\\s*[0-9]`, "g"))) {
    problems.push(`另写了数值：${m[0]}`);
  }
  return problems;
}

function withEnv(text, fn) {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-load-wait-"));
  try {
    const file = path.join(dir, "load-wait.env");
    writeFileSync(file, text);
    return fn(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const realEnv = readFileSync(LOAD_WAIT_FILE, "utf8");

test("真源文件：三个键齐全且为正数", () => {
  const v = readLoadWait();
  assert.deepEqual(Object.keys(v).sort(), [...LOAD_WAIT_KEYS].sort());
  for (const key of LOAD_WAIT_KEYS) assert.ok(v[key] > 0, key);
});

test("反向必红：CRLF / 秒数前导零 / 秒数小数 / 阈值前导零均被拒绝", () => {
  withEnv(realEnv.replace(/\n/g, "\r\n"), (f) => assert.throws(() => readLoadWaitRaw(f), /\r|CRLF/));
  withEnv(realEnv.replace(/^LOAD_SAMPLE_INTERVAL_SECONDS=15$/m, "LOAD_SAMPLE_INTERVAL_SECONDS=015"), (f) => assert.throws(() => readLoadWaitRaw(f), /015/));
  withEnv(realEnv.replace(/^LOAD_WAIT_MAX_SECONDS=1200$/m, "LOAD_WAIT_MAX_SECONDS=1200.5"), (f) => assert.throws(() => readLoadWaitRaw(f), /1200\.5/));
  withEnv(realEnv.replace(/^LOAD_AVG_THRESHOLD=3\.0$/m, "LOAD_AVG_THRESHOLD=03.0"), (f) => assert.throws(() => readLoadWaitRaw(f), /03\.0/));
  withEnv(realEnv.replace(/^LOAD_AVG_THRESHOLD=3\.0$/m, "LOAD_AVG_THRESHOLD=2.5"), (f) => assert.equal(readLoadWait(f).LOAD_AVG_THRESHOLD, 2.5));
});

test("dense-list.mjs 仅从 readLoadWait 取值且不另写数值（含反向必红）", () => {
  assert.deepEqual(denseListProblems(denseText), []);
  const mutant = denseText.replace(/const\s*\{[^}]*\}\s*=\s*readLoadWait\(\);/,
    "const LOAD_AVG_THRESHOLD = 3.0;\nconst LOAD_SAMPLE_INTERVAL_SECONDS = 15;\nconst LOAD_WAIT_MAX_SECONDS = 1200;");
  assert.notEqual(mutant, denseText);
  assert.ok(denseListProblems(mutant).length >= 3);
});

test("本文件直接列在 gate.sh 与 perf.yml 的夹具命令行上，且两处命令逐字相同", () => {
  const perfYml = readFileSync(path.join(root, ".github/workflows/perf.yml"), "utf8");
  const gateCmd = gateText.match(/run_gate(?:_if_changed)? perf-fixture-tests (node --test .+)$/m)?.[1];
  const ymlCmd = perfYml.match(/^\s+run: (node --test scripts\/perf\/.+)$/m)?.[1];
  assert.ok(gateCmd, "gate.sh 里找不到 perf-fixture-tests 命令行");
  assert.ok(ymlCmd, "perf.yml 里找不到夹具 step 的 node --test 命令行");
  assert.ok(gateCmd.split(/\s+/).includes("scripts/perf/load-wait.test.mjs"), "gate.sh 命令行缺 load-wait.test.mjs");
  assert.equal(ymlCmd.trim(), gateCmd.trim(), "perf.yml 与 gate.sh 的夹具命令必须逐字相同");
});

test("真源文件读不懂即抛错，不回退内置默认值", () => {
  const bad = path.join(root, "scripts/perf/load-wait.test-missing.env");
  assert.throws(() => readLoadWait(bad));
});
