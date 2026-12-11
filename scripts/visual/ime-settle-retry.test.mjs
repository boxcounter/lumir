// scripts/visual/ime-settle-retry.test.mjs —— ime-settle-retry.mjs 的区分度自测
//（node:test，零新增依赖；挂在 scripts/gate.sh quick 的 visual-retry-tests）。
//
// 判据覆盖三条（对应任务要求）：
//   1. 只有该用例失败且重跑转绿 → PASS + INFO；
//   2. 重跑 RETRY_COUNT 次全红 → FAIL；
//   3. 失败集混有其它用例 → 不复核（retry=false，照常 FAIL）。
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
  computeVerdict,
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
