// scripts/perf/load-wait.test.mjs — 负载等待常量单一真源（change move-100k-list-to-perf-jan01 评审 r1 P2-1）。
//
// 两个消费者：scripts/gate.sh（IME settle 复核，source scripts/perf/load-wait.env）与
// scripts/perf/dense-list.mjs（经 lib/load-wait.mjs 读同一文件）。本文件断言两边**实际取到**的是同一组值，
// 并把同一条判据跑在变异体上（REVIEW.md「断言等价于子串」条：反向必红要在变异体上重跑同一判据）：
// 任一边另写一份数值即红。经 check-thresholds.test.mjs 导入，随 gate quick 的 perf-fixture-tests
// 与 perf workflow 的夹具 step 同一条命令执行（不改两处命令行，先例 keypress-fast-mode.test.mjs）。
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { LOAD_WAIT_FILE, LOAD_WAIT_KEYS, readLoadWait } from "./lib/load-wait.mjs";
import { repoRoot } from "./lib/stats.mjs";

const root = repoRoot();
const gateText = readFileSync(path.join(root, "scripts/gate.sh"), "utf8");
const denseText = readFileSync(path.join(root, "scripts/perf/dense-list.mjs"), "utf8");
const KEY_RE = LOAD_WAIT_KEYS.join("|");

/**
 * gate.sh 顶层按行序生效的负载常量：`. <文件>` 把该文件的值并进来，`KEY=值` 覆盖。
 * 返回 { values, literals }：literals 是 gate.sh 自己写死的赋值行（应为空）。
 */
export function gateLoadWait(text) {
  const values = {};
  const literals = [];
  for (const raw of text.split("\n")) {
    const src = raw.match(/^\.\s+(\S+)/);
    if (src) {
      Object.assign(values, readLoadWait(path.join(root, src[1])));
      continue;
    }
    const lit = raw.match(new RegExp(`^(?:export\\s+)?(${KEY_RE})=(\\S+)`));
    if (lit) {
      literals.push(raw.trim());
      values[lit[1]] = Number(lit[2]);
    }
  }
  return { values, literals };
}

/** dense-list.mjs 的取值方式：必须从 readLoadWait() 解构全部三个键，且不得另写数字字面量。 */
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

test("真源文件：三个键齐全且为正数", () => {
  const v = readLoadWait();
  assert.deepEqual(Object.keys(v).sort(), [...LOAD_WAIT_KEYS].sort());
  for (const key of LOAD_WAIT_KEYS) assert.ok(v[key] > 0, key);
});

test("bash source 真源文件取到的值与 node 读数一致（gate.sh 的实际解析路径）", () => {
  const out = execFileSync("bash", ["-c", `. "${LOAD_WAIT_FILE}" && printf '%s\\n' ${LOAD_WAIT_KEYS.map((k) => "\"$" + k + "\"").join(" ")}`], { encoding: "utf8" });
  const bashValues = Object.fromEntries(out.trim().split("\n").map((x, i) => [LOAD_WAIT_KEYS[i], Number(x)]));
  assert.deepEqual(bashValues, readLoadWait());
});

test("gate.sh 与 dense-list.mjs 取到同一组值，且两边都不另写数值", () => {
  const gate = gateLoadWait(gateText);
  assert.deepEqual(gate.literals, [], "gate.sh 不得另写负载常量");
  assert.deepEqual(gate.values, readLoadWait(), "gate.sh 生效值必须等于真源");
  assert.deepEqual(denseListProblems(denseText), []);
});

test("反向必红：gate.sh 在 source 之后另写一个值 ⇒ 同一判据判红", () => {
  const mutant = gateText.replace(/^(\.\s+scripts\/perf\/load-wait\.env.*)$/m, "$1\nLOAD_AVG_THRESHOLD=4.0");
  assert.notEqual(mutant, gateText, "变异点必须存在（source 行）");
  const gate = gateLoadWait(mutant);
  assert.notDeepEqual(gate.values, readLoadWait());
  assert.equal(gate.literals.length, 1);
});

test("反向必红：gate.sh 删掉 source、回到写死数值 ⇒ 同一判据判红（即使数值相同）", () => {
  const mutant = gateText.replace(/^\.\s+scripts\/perf\/load-wait\.env.*$/m,
    "LOAD_AVG_THRESHOLD=3.0\nLOAD_SAMPLE_INTERVAL_SECONDS=15\nLOAD_WAIT_MAX_SECONDS=1200");
  assert.notEqual(mutant, gateText);
  assert.equal(gateLoadWait(mutant).literals.length, 3);
});

test("反向必红：dense-list.mjs 改回自带常量 ⇒ 同一判据判红", () => {
  const mutant = denseText.replace(/const\s*\{[^}]*\}\s*=\s*readLoadWait\(\);/,
    "const LOAD_AVG_THRESHOLD = 3.0;\nconst LOAD_SAMPLE_INTERVAL_SECONDS = 15;\nconst LOAD_WAIT_MAX_SECONDS = 1200;");
  assert.notEqual(mutant, denseText, "变异点必须存在（readLoadWait 解构）");
  assert.ok(denseListProblems(mutant).length >= 3);
});

test("真源文件读不懂即抛错，不回退内置默认值", () => {
  const bad = path.join(root, "scripts/perf/load-wait.test-missing.env");
  assert.throws(() => readLoadWait(bad));
});
