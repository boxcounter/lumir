// scripts/perf/load-wait.test.mjs — 负载等待常量单一真源（change move-100k-list-to-perf-jan01 评审 r1 P2-1）。
//
// 两个消费者：scripts/gate.sh（IME settle 复核，source scripts/perf/load-wait.env）与
// scripts/perf/dense-list.mjs（经 lib/load-wait.mjs 读同一文件）。本文件断言两边**实际取到**的是同一组值，
// 并把同一条判据跑在变异体上（REVIEW.md「断言等价于子串」条：反向必红要在变异体上重跑同一判据）：
// 任一边另写一份数值即红。本文件直接列在 gate quick 的 perf-fixture-tests 与 perf workflow 夹具 step 的
// 命令行上（评审 r2 P3-2：不挂在别的测试文件里导入，删掉 import 会让它静默不跑）。
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LOAD_WAIT_FILE, LOAD_WAIT_KEYS, readLoadWait, readLoadWaitRaw } from "./lib/load-wait.mjs";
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

const SECOND_KEYS = ["LOAD_SAMPLE_INTERVAL_SECONDS", "LOAD_WAIT_MAX_SECONDS"];

/** bash source 该文件后逐键原样打出的字符串（不 trim、不转数字；\r 也原样带回）。 */
function bashRaw(file) {
  const keys = LOAD_WAIT_KEYS.map((k) => "\"$" + k + "\"").join(" ");
  const out = execFileSync("bash", ["-c", `. "${file}" && printf '%s\\0' ${keys}`], { encoding: "utf8" });
  return Object.fromEntries(out.split("\0").slice(0, LOAD_WAIT_KEYS.length).map((x, i) => [LOAD_WAIT_KEYS[i], x]));
}

/** bash 按 gate.sh 的用法对秒数键做整数算术 $((x+0))，返回结果字符串；算不了就抛错。 */
function bashSeconds(file) {
  const out = execFileSync("bash", ["-c", `. "${file}" && printf '%s\\0' ${SECOND_KEYS.map((k) => "$((" + k + "+0))").join(" ")}`], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return Object.fromEntries(out.split("\0").slice(0, SECOND_KEYS.length).map((x, i) => [SECOND_KEYS[i], x]));
}

/**
 * 同一条判据：node 的原始字面与 bash source 出来的字符串逐字相同，且 bash 对秒数键的整数运算结果
 * 等于 node 的数值。返回问题列表（空即通过）。node 先拒绝的文件视作已拦住（返回 node 的报错）。
 */
function sameValueProblems(file) {
  let raw;
  try {
    raw = readLoadWaitRaw(file);
  } catch (err) {
    return [`node 拒绝：${err.message}`];
  }
  const problems = [];
  const fromBash = bashRaw(file);
  for (const key of LOAD_WAIT_KEYS) {
    if (fromBash[key] !== raw[key]) problems.push(`${key}: bash=${JSON.stringify(fromBash[key])} node=${JSON.stringify(raw[key])}`);
  }
  let seconds;
  try {
    seconds = bashSeconds(file);
  } catch (err) {
    return [...problems, `bash 整数运算失败：${String(err.stderr ?? err.message).trim()}`];
  }
  for (const key of SECOND_KEYS) {
    if (Number(seconds[key]) !== Number(raw[key])) problems.push(`${key}: bash $((x+0))=${seconds[key]} node=${raw[key]}`);
  }
  return problems;
}

/** 在临时目录写一份变异后的 env 文件，跑同一条判据。 */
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

test("bash source 真源文件取到的原始字符串与 node 逐字相同，秒数键的 bash 整数运算等于 node 数值", () => {
  assert.deepEqual(sameValueProblems(LOAD_WAIT_FILE), []);
  // 判据对真文件也不是空真：原始字符串确实取到了。
  assert.deepEqual(bashRaw(LOAD_WAIT_FILE), readLoadWaitRaw());
});

test("反向必红：CRLF 行尾 ⇒ node 拒绝；同一份文件若放过，bash 取到的值带 \\r、与文件字面不等", () => {
  const crlf = realEnv.replace(/\n/g, "\r\n");
  assert.notEqual(crlf, realEnv, "变异点必须存在");
  withEnv(crlf, (file) => {
    assert.throws(() => readLoadWaitRaw(file), /\\r|CRLF/);
    assert.ok(sameValueProblems(file).length > 0);
    // 旧口径（先 trim 再 Number 比较）在这里会判同值：证明收紧不是多余的。
    assert.ok(bashRaw(file).LOAD_WAIT_MAX_SECONDS.endsWith("\r"));
  });
});

test("反向必红：秒数带前导零 015 ⇒ node 拒绝；bash 按八进制得 13", () => {
  const octal = realEnv.replace(/^LOAD_SAMPLE_INTERVAL_SECONDS=15$/m, "LOAD_SAMPLE_INTERVAL_SECONDS=015");
  assert.notEqual(octal, realEnv, "变异点必须存在");
  withEnv(octal, (file) => {
    assert.throws(() => readLoadWaitRaw(file), /015/);
    assert.equal(bashSeconds(file).LOAD_SAMPLE_INTERVAL_SECONDS, "13");
  });
});

test("反向必红：秒数写成小数 1200.5 ⇒ node 拒绝；bash 整数运算报错", () => {
  const frac = realEnv.replace(/^LOAD_WAIT_MAX_SECONDS=1200$/m, "LOAD_WAIT_MAX_SECONDS=1200.5");
  assert.notEqual(frac, realEnv, "变异点必须存在");
  withEnv(frac, (file) => {
    assert.throws(() => readLoadWaitRaw(file), /1200\.5/);
    assert.throws(() => bashSeconds(file));
  });
});

test("阈值：整数部分前导零拒绝，合法小数接受", () => {
  withEnv(realEnv.replace(/^LOAD_AVG_THRESHOLD=3\.0$/m, "LOAD_AVG_THRESHOLD=03.0"), (file) => {
    assert.throws(() => readLoadWaitRaw(file), /03\.0/);
  });
  withEnv(realEnv.replace(/^LOAD_AVG_THRESHOLD=3\.0$/m, "LOAD_AVG_THRESHOLD=2.5"), (file) => {
    assert.deepEqual(sameValueProblems(file), []);
    assert.equal(readLoadWait(file).LOAD_AVG_THRESHOLD, 2.5);
  });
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

test("本文件直接列在 gate.sh 与 perf.yml 的夹具命令行上，且两处命令逐字相同（评审 r2 P3-2）", () => {
  const perfYml = readFileSync(path.join(root, ".github/workflows/perf.yml"), "utf8");
  const gateCmd = gateText.match(/^run_gate perf-fixture-tests (node --test .+)$/m)?.[1];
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
