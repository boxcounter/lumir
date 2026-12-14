// scripts/visual/ime-settle-retry.test.mjs —— ime-settle-retry.mjs 的区分度自测
//（node:test，零新增依赖；挂在 scripts/gate.sh quick 的 visual-retry-tests）。
//
// 判据覆盖三条（对应任务要求）：
//   1. 只有该用例失败且重跑转绿 → PASS + INFO；
//   2. 重跑 RETRY_COUNT 次全红 → FAIL；
//   3. 失败集混有其它用例 → 不复核（retry=false，照常 FAIL）。
// 2026-12-12 增补（等负载超时后照样重跑）：
//   4. 等负载超时 + 失败集只含名单一条 → 仍重跑（rerun-plan / shouldRerun）；名单外失败超时与否都不复核；
//   5. 超时后 3 次全红判红、任一次绿判绿；INFO 带超时说明与逐次 1/5/15 分钟负载。
// 另覆盖 settle 读数的两个真源（红跑的「Received:」墙钟断言 / 绿跑的 ime-large-doc-settle 附件）
// 与 CLI 契约（decide / reading / filter / retry-count / verdict）。
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  IME_SETTLE_SPEC,
  RETRY_COUNT,
  collectFailedSpecs,
  isOnlyImeSettle,
  settleMaxFromReport,
  decideFromReport,
  declarationLine,
  computeVerdict,
  shouldRerun,
} from "./ime-settle-retry.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MOD = path.join(ROOT, "scripts/visual/ime-settle-retry.mjs");

// 与真实 JSON 报告同构：红跑的 error.message 含 ANSI（Expected: < 60 / Received:   65）。
const RED_MSG =
  'Error: [{"delay":1,"ms":65,"settle":true}]\n\n' +
  '\u001b[2mexpect(\u001b[22m\u001b[31mreceived\u001b[39m\u001b[2m).\u001b[22mtoBeLessThan\u001b[2m(\u001b[22m\u001b[32mexpected\u001b[39m\u001b[2m)\u001b[22m\n\n' +
  'Expected: < \u001b[32m60\u001b[39m\nReceived:   \u001b[31m65\u001b[39m';

function attachSettle(max) {
  return {
    name: "ime-large-doc-settle",
    contentType: "application/json",
    body: Buffer.from(JSON.stringify({ settleSliceMaxMs: max })).toString("base64"),
  };
}

function imeSpec(ok, { errorMessage, settleMax } = {}) {
  const results = [
    ok
      ? { status: "passed", attachments: [attachSettle(settleMax)] }
      : { status: "failed", error: { message: errorMessage }, errors: [{ message: errorMessage }], attachments: [] },
  ];
  return {
    title: IME_SETTLE_SPEC.title,
    ok,
    file: IME_SETTLE_SPEC.file,
    line: IME_SETTLE_SPEC.line,
    column: 1,
    tests: [{ results }],
  };
}

function otherSpec(title = "另一个失败用例") {
  return {
    title,
    ok: false,
    file: "scenes/other.spec.ts",
    line: 10,
    column: 1,
    tests: [{ results: [{ status: "failed", error: { message: "Error: boom" }, errors: [{ message: "Error: boom" }], attachments: [] }] }],
  };
}

function report(...specs) {
  return { suites: [{ title: "root", file: "root", line: 0, column: 0, specs }] };
}

// --- 失败集判定（场景 3：混有其它失败 → 不复核） ---

test("混有其它失败 → isOnlyImeSettle=false（不复核，照常 FAIL）", () => {
  const specs = collectFailedSpecs(report(imeSpec(false, { errorMessage: RED_MSG }), otherSpec()));
  assert.equal(specs.length, 2);
  assert.equal(isOnlyImeSettle(specs), false);
  assert.equal(decideFromReport(report(imeSpec(false, { errorMessage: RED_MSG }), otherSpec())).retry, false);
});

test("名单与真实 spec 对齐：名单标题必须在 editing-oracle.spec.ts 里有 test 声明（改名会让复核静默失效）", () => {
  assert.ok(IME_SETTLE_SPEC.line > 0, `标题在 ${IME_SETTLE_SPEC.file} 里找不到：「${IME_SETTLE_SPEC.title}」`);
  const spec = fs.readFileSync(path.join(ROOT, "tests/visual", IME_SETTLE_SPEC.file), "utf8").split("\n");
  assert.ok(spec[IME_SETTLE_SPEC.line - 1].startsWith(`test(${JSON.stringify(IME_SETTLE_SPEC.title)}`));
});

test("声明行现算：文件头增删行后行号跟着变；标题改名时为 -1（永不匹配）", () => {
  const title = "某条用例";
  const src = ["import x;", `test(${JSON.stringify(title)}, async () => {});`].join("\n");
  assert.equal(declarationLine(src, title), 2);
  assert.equal(declarationLine("// Guards: adr:0012\n" + src, title), 3);
  assert.equal(declarationLine(src, "别的标题"), -1);
});

test("报告顶层 errors 非空（如某条跑道报告缺失）→ 即使失败集只含名单一条也不复核", () => {
  const only = report(imeSpec(false, { errorMessage: RED_MSG }));
  assert.equal(decideFromReport(only).retry, true);
  const withError = { ...only, errors: [{ message: "[merge-reports] 跑道报告缺失或无法解析：/tmp/x" }] };
  const d = decideFromReport(withError);
  assert.equal(d.retry, false);
  assert.equal(d.topLevelErrors, 1);
});

test("失败集为空或只含别条 → 不复核", () => {
  assert.equal(isOnlyImeSettle([]), false);
  assert.equal(isOnlyImeSettle(collectFailedSpecs(report(otherSpec()))), false);
  assert.equal(isOnlyImeSettle(collectFailedSpecs(report(imeSpec(true, { settleMax: 50 })))), false);
});

test("只有 IME settle 用例失败 → isOnlyImeSettle=true（三要素精确匹配，不做通配）", () => {
  const specs = collectFailedSpecs(report(imeSpec(false, { errorMessage: RED_MSG })));
  assert.deepEqual(specs, [{ file: IME_SETTLE_SPEC.file, line: IME_SETTLE_SPEC.line, title: IME_SETTLE_SPEC.title }]);
  assert.equal(isOnlyImeSettle(specs), true);
  // 标题只差一字 / 行号偏移都不得命中（名单不做通配）。
  assert.equal(isOnlyImeSettle([{ ...specs[0], title: specs[0].title.slice(0, -1) }]), false);
  assert.equal(isOnlyImeSettle([{ ...specs[0], line: specs[0].line + 1 }]), false);
});

// --- settle 读数（红跑 Received / 绿跑附件） ---

test("红跑：墙钟断言的 Received 值即 settleSliceMaxMs（避开其它数字断言）", () => {
  assert.equal(settleMaxFromReport(report(imeSpec(false, { errorMessage: RED_MSG }))), 65);
  // 其它数字断言（entryMs<50 / markerMs<5000）的 Received 不得被误读成 settle 读数。
  const otherMsg = 'Error: expect(received).toBeLessThan(expected)\n\nExpected: < 50\nReceived:   55';
  assert.equal(settleMaxFromReport(report(imeSpec(false, { errorMessage: otherMsg }))), null);
});

test("绿跑：ime-large-doc-settle 附件的 settleSliceMaxMs", () => {
  assert.equal(settleMaxFromReport(report(imeSpec(true, { settleMax: 51.2 }))), 51.2);
});

test("无读数来源 → null", () => {
  assert.equal(settleMaxFromReport(report(imeSpec(false, { errorMessage: "Error: boom" }))), null);
  assert.equal(settleMaxFromReport({ suites: [] }), null);
});

// --- verdict（场景 1 / 场景 2） ---

test("重跑转绿 → PASS + INFO（含首跑 / 重跑 / 负载读数）", () => {
  const v = computeVerdict({
    first: 65,
    loads: [5.9, 2.1],
    reruns: [{ ok: true, reading: 51 }, { ok: true, reading: 48 }, { ok: true, reading: 52 }],
  });
  assert.equal(v.pass, true);
  assert.match(v.info, /判 PASS/);
  assert.match(v.info, /首跑 65ms/);
  assert.match(v.info, /负载 5\.9\/2\.1/);
  assert.match(v.info, /重跑 51ms\/48ms\/52ms/);
  assert.match(v.info, /0\/3 红/);
});

test("重跑 RETRY_COUNT 次全红 → FAIL", () => {
  const reds = Array.from({ length: RETRY_COUNT }, () => ({ ok: false, reading: 66 }));
  const v = computeVerdict({ first: 65, loads: [2.1], reruns: reds });
  assert.equal(v.pass, false);
  assert.match(v.info, /判 FAIL/);
  assert.match(v.info, new RegExp(`${RETRY_COUNT}/${RETRY_COUNT} 红`));
});

test("重跑里只要有一次绿 → PASS（哪怕还有红）", () => {
  const v = computeVerdict({
    first: 65,
    reruns: [{ ok: false, reading: 66 }, { ok: false, reading: 64 }, { ok: true, reading: 50 }],
  });
  assert.equal(v.pass, true);
  assert.match(v.info, /2\/3 红/);
});

test("读数 NA 时不崩、照常出 INFO", () => {
  const v = computeVerdict({ first: null, loads: [], reruns: [{ ok: true, reading: null }] });
  assert.equal(v.pass, true);
  assert.match(v.info, /首跑 NA/);
  assert.match(v.info, /重跑 NA/);
});

// --- CLI 契约 ---

function cli(args) {
  return spawnSync(process.execPath, [MOD, ...args], { cwd: ROOT, encoding: "utf8" });
}

function writeReport(contents) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lumir-ime-retry-")), "report.json");
  fs.writeFileSync(file, JSON.stringify(contents));
  return file;
}

test("CLI decide：只有 IME settle 失败 → RETRY；混有其它 → NO_RETRY；读不到 → NO_RETRY", () => {
  const only = writeReport(report(imeSpec(false, { errorMessage: RED_MSG })));
  assert.equal(cli(["decide", only]).stdout.trim(), "RETRY");
  const mixed = writeReport(report(imeSpec(false, { errorMessage: RED_MSG }), otherSpec()));
  assert.equal(cli(["decide", mixed]).stdout.trim(), "NO_RETRY");
  assert.equal(cli(["decide", "/nonexistent/report.json"]).stdout.trim(), "NO_RETRY");
});

test("CLI reading / filter / retry-count", () => {
  const green = writeReport(report(imeSpec(true, { settleMax: 51.2 })));
  assert.equal(cli(["reading", green]).stdout.trim(), "51.2");
  assert.equal(cli(["filter"]).stdout.trim(), `${IME_SETTLE_SPEC.file}:${IME_SETTLE_SPEC.line}`);
  assert.equal(cli(["retry-count"]).stdout.trim(), String(RETRY_COUNT));
});

test("CLI verdict：PASS/FAIL 第一行 + INFO 第二行", () => {
  const pass = cli(["verdict", "--first", "65", "--loads", "5.9,2.1", "--reruns", "pass:51,pass:48,pass:52"]);
  const lines = pass.stdout.trim().split("\n");
  assert.equal(lines[0], "PASS");
  assert.match(lines[1], /判 PASS/);
  const fail = cli(["verdict", "--first", "65", "--loads", "2.1", "--reruns", "fail:66,fail:64,fail:68"]);
  const flines = fail.stdout.trim().split("\n");
  assert.equal(flines[0], "FAIL");
  assert.match(flines[1], /判 FAIL/);
});

// --- 等负载超时后仍重跑（2026-12-12） ---

const LOAD_A = "6.1/5.2/4.0";
const LOAD_B = "5.8/5.3/4.1";

test("超时后仍重跑：名单内失败，loadTimedOut=true/false 都 RERUN", () => {
  const only = decideFromReport(report(imeSpec(false, { errorMessage: RED_MSG })));
  assert.equal(only.retry, true);
  assert.equal(shouldRerun({ retry: only.retry, loadTimedOut: true }), true);
  assert.equal(shouldRerun({ retry: only.retry, loadTimedOut: false }), true);
});

test("名单外失败不复核：超时与否都 NO_RERUN", () => {
  const mixed = decideFromReport(report(imeSpec(false, { errorMessage: RED_MSG }), otherSpec()));
  assert.equal(mixed.retry, false);
  assert.equal(shouldRerun({ retry: mixed.retry, loadTimedOut: true }), false);
  assert.equal(shouldRerun({ retry: mixed.retry, loadTimedOut: false }), false);
  const other = decideFromReport(report(otherSpec()));
  assert.equal(shouldRerun({ retry: other.retry, loadTimedOut: true }), false);
});

test("CLI rerun-plan：超时 + RETRY → RERUN；NO_RETRY → NO_RERUN", () => {
  assert.equal(cli(["rerun-plan", "RETRY", "1"]).stdout.trim(), "RERUN");
  assert.equal(cli(["rerun-plan", "RETRY", "0"]).stdout.trim(), "RERUN");
  assert.equal(cli(["rerun-plan", "NO_RETRY", "1"]).stdout.trim(), "NO_RERUN");
  assert.equal(cli(["rerun-plan", "NO_RETRY", "0"]).stdout.trim(), "NO_RERUN");
  // 读不到参数时保守不复核（沿用 decide 读不到 → NO_RETRY 的口径）。
  assert.equal(cli(["rerun-plan"]).stdout.trim(), "NO_RERUN");
});

test("超时后 3 次全红 → FAIL，INFO 含超时说明与逐次前后负载", () => {
  const reds = Array.from({ length: RETRY_COUNT }, () => ({ ok: false, reading: 66, before: LOAD_A, after: LOAD_B }));
  const v = computeVerdict({ first: 65, loads: [6.2, 6.4], reruns: reds, timedOut: true, waitMaxSeconds: 1200, threshold: 3 });
  assert.equal(v.pass, false);
  assert.match(v.lines[0], /等负载超时.*1200s.*未降到 3 以下.*末次 6\.4.*照样执行 3 次单跑复核/);
  assert.match(v.lines[1], /判 FAIL/);
  const perRun = v.lines.slice(2);
  assert.equal(perRun.length, RETRY_COUNT);
  perRun.forEach((line, i) => {
    assert.match(line, new RegExp(`第 ${i + 1}/${RETRY_COUNT} 次 红`));
    assert.match(line, /1\/5\/15 分钟负载 前 6\.1\/5\.2\/4\.0 → 后 5\.8\/5\.3\/4\.1/);
  });
});

test("超时后任一次绿 → PASS", () => {
  for (const greenAt of [0, 1, 2]) {
    const reruns = Array.from({ length: RETRY_COUNT }, (_, i) => ({
      ok: i === greenAt,
      reading: i === greenAt ? 52 : 66,
      before: LOAD_A,
      after: LOAD_B,
    }));
    const v = computeVerdict({ first: 65, loads: [6.2], reruns, timedOut: true, waitMaxSeconds: 1200, threshold: 3 });
    assert.equal(v.pass, true, `第 ${greenAt + 1} 次绿应判 PASS`);
    assert.match(v.info, /判 PASS/);
    assert.match(v.info, /2\/3 红/);
  }
});

test("未超时（负载达标）路径不带超时说明行，但仍带逐次负载", () => {
  const v = computeVerdict({
    first: 65,
    loads: [5.9, 2.1],
    reruns: [{ ok: true, reading: 51, before: "2.1/3.0/3.3", after: "2.2/3.0/3.3" }],
  });
  assert.equal(v.pass, true);
  assert.doesNotMatch(v.lines.join("\n"), /等负载超时/);
  assert.equal(v.lines[0], v.info);
  assert.match(v.lines[1], /第 1\/3 次 绿.*前 2\.1\/3\.0\/3\.3 → 后 2\.2\/3\.0\/3\.3/);
});

test("CLI verdict：--timed-out 1 + 逐次负载（结果:读数:前:后）", () => {
  const out = cli([
    "verdict", "--first", "65", "--loads", "6.2,6.0", "--timed-out", "1", "--wait-max", "1200", "--threshold", "3",
    "--reruns", `fail:66:${LOAD_A}:${LOAD_B},fail:64:${LOAD_A}:${LOAD_B},fail:68:${LOAD_A}:${LOAD_B}`,
  ]);
  const lines = out.stdout.trim().split("\n");
  assert.equal(lines[0], "FAIL");
  assert.match(lines[1], /等负载超时/);
  assert.match(lines[2], /判 FAIL/);
  assert.equal(lines.length, 3 + RETRY_COUNT);
  assert.match(lines[3], /前 6\.1\/5\.2\/4\.0 → 后 5\.8\/5\.3\/4\.1/);
  const green = cli(["verdict", "--first", "65", "--timed-out", "1", "--reruns", `fail:66:${LOAD_A}:${LOAD_B},pass:50:${LOAD_A}:${LOAD_B},fail:64`]);
  assert.equal(green.stdout.trim().split("\n")[0], "PASS");
});
