#!/usr/bin/env node
// scripts/visual/ime-settle-retry.mjs —— editing-oracle「正文 IME 大文档」settle 墙钟断言的
// 负载复核决策层（纯逻辑 + CLI；side-effect 的负载等待 / 重跑编排在 scripts/gate.sh）。
//
// 背景：tests/visual/scenes/editing-oracle.spec.ts:1099「正文 IME 大文档：解析未完成时组合结束
// 走有界恢复并最终补回 marker（Chromium）」里的 settleSliceMaxMs < 60ms 断言只在本地 gate visual
// 执行（CI 已在 a690f42e 分流），且是环境负载 flake（.local/probes/ime-oracle-dec11/report.md：
// 负载 ~6 时 webkit-realua 3/5 红 60–69ms，空载 48–51ms）。gate.sh 在 visual-regression 失败且
// 失败集恰好只含这一条时，等负载降下来再单独重跑 RETRY_COUNT 次，全红才判 FAIL。
//
// 判据（对齐 REVIEW.md「断言等价于子串，没有区分度」条）：失败用例按「文件 + 声明行 + 标题」
// 三要素精确匹配名单里唯一一条（不做通配）；settle 读数只认墙钟断言的「Received:」值（红跑）或
// 成功时 info.attach("ime-large-doc-settle") 的 settleSliceMaxMs（绿跑）。
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const ANSI = /\u001b\[[0-9;]*m/g;

export const RETRY_COUNT = 3;

// 名单只这一条，不做通配：file 相对 tests/visual、line 为 test 声明行、title 全等。
export const IME_SETTLE_SPEC = {
  file: "scenes/editing-oracle.spec.ts",
  line: 1099,
  title: "正文 IME 大文档：解析未完成时组合结束走有界恢复并最终补回 marker（Chromium）",
};

export function collectSpecs(suites, out = []) {
  for (const suite of suites ?? []) {
    for (const spec of suite.specs ?? []) out.push(spec);
    collectSpecs(suite.suites, out);
  }
  return out;
}

export function collectFailedSpecs(report) {
  return collectSpecs(report?.suites)
    .filter((spec) => spec.ok === false)
    .map((spec) => ({ file: spec.file, line: spec.line, title: spec.title }));
}

export function isOnlyImeSettle(failedSpecs) {
  if (!Array.isArray(failedSpecs) || failedSpecs.length !== 1) return false;
  const s = failedSpecs[0];
  return (
    s.file === IME_SETTLE_SPEC.file &&
    s.line === IME_SETTLE_SPEC.line &&
    s.title === IME_SETTLE_SPEC.title
  );
}

/** 收集所有 error 的 message（红跑判据），ANSI 剥掉。 */
function errorMessages(specs) {
  const out = [];
  for (const spec of specs) {
    for (const test of spec.tests ?? []) {
      for (const result of test.results ?? []) {
        if (result.error?.message) out.push(String(result.error.message));
        for (const err of result.errors ?? []) {
          if (err?.message) out.push(String(err.message));
        }
      }
    }
  }
  return out;
}

/**
 * settleSliceMaxMs 读数：红跑认墙钟断言的「Received: N」（只认 Expected: < 60，避开本用例里
 * 其它数字断言）；绿跑认成功时 info.attach("ime-large-doc-settle") 的 body。都拿不到返回 null。
 */
export function settleMaxFromReport(report) {
  const specs = collectSpecs(report?.suites);
  for (const message of errorMessages(specs)) {
    const clean = message.replace(ANSI, "");
    const m = /Expected:\s*<\s*60[\s\S]*?Received:\s*(\d+(?:\.\d+)?)/.exec(clean);
    if (m) return Number(m[1]);
  }
  for (const spec of specs) {
    for (const test of spec.tests ?? []) {
      for (const result of test.results ?? []) {
        for (const attachment of result.attachments ?? []) {
          if (attachment.name !== "ime-large-doc-settle" || !attachment.body) continue;
          try {
            const parsed = JSON.parse(Buffer.from(attachment.body, "base64").toString("utf8"));
            if (typeof parsed.settleSliceMaxMs === "number") return parsed.settleSliceMaxMs;
          } catch {
            /* 附件 body 解不开就继续找 */
          }
        }
      }
    }
  }
  return null;
}

export function decideFromReport(report) {
  const failedSpecs = collectFailedSpecs(report);
  return { retry: isOnlyImeSettle(failedSpecs), failedSpecs, reading: settleMaxFromReport(report) };
}

function fmtMs(value) {
  return typeof value === "number" ? `${value}ms` : "NA";
}

function fmtLoad(value) {
  return typeof value === "number" ? `${value}` : "NA";
}

export function computeVerdict({ first, loads = [], reruns = [] }) {
  // reruns: [{ ok: boolean, reading: number|null }]
  const red = reruns.filter((r) => !r.ok).length;
  const firstStr = fmtMs(first);
  const loadStr = loads.map(fmtLoad).join("/") || "NA";
  const rerunStr = reruns.map((r) => fmtMs(r.reading)).join("/") || "NA";
  if (red === RETRY_COUNT) {
    return {
      pass: false,
      info: `INFO visual-regression：IME settle 墙钟断言负载复核仍 ${red}/${RETRY_COUNT} 红，判 FAIL（首跑 ${firstStr}；负载 ${loadStr}；重跑 ${rerunStr}）`,
    };
  }
  return {
    pass: true,
    info: `INFO visual-regression：IME settle 墙钟断言负载复核判 PASS（首跑 ${firstStr}；负载 ${loadStr}；重跑 ${rerunStr}，${red}/${RETRY_COUNT} 红）`,
  };
}

function readReport(file) {
  if (!file) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function parseNum(value) {
  if (value == null || value === "NA" || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function main(argv) {
  const [cmd, ...rest] = argv.slice(2);
  switch (cmd) {
    case "decide": {
      const report = readReport(rest[0]);
      // 读不到 JSON：不给复核（保守判红，交给 gate.sh 按原样 FAIL），不冒充「可复核」。
      console.log(report ? (decideFromReport(report).retry ? "RETRY" : "NO_RETRY") : "NO_RETRY");
      return 0;
    }
    case "reading": {
      const report = readReport(rest[0]);
      const reading = report ? settleMaxFromReport(report) : null;
      console.log(reading === null ? "NA" : String(reading));
      return 0;
    }
    case "filter":
      console.log(`${IME_SETTLE_SPEC.file}:${IME_SETTLE_SPEC.line}`);
      return 0;
    case "retry-count":
      console.log(String(RETRY_COUNT));
      return 0;
    case "verdict": {
      let first = null;
      const loads = [];
      const reruns = [];
      for (let i = 0; i < rest.length; i++) {
        const tok = rest[i];
        if (tok === "--first") first = parseNum(rest[++i]);
        else if (tok === "--loads") {
          for (const v of (rest[++i] ?? "").split(",")) {
            if (v === "") continue;
            const n = parseNum(v);
            loads.push(n);
          }
        } else if (tok === "--reruns") {
          for (const v of (rest[++i] ?? "").split(",")) {
            if (v === "") continue;
            const [okToken, readingToken] = v.split(":");
            reruns.push({ ok: okToken === "pass", reading: parseNum(readingToken) });
          }
        }
      }
      const verdict = computeVerdict({ first, loads, reruns });
      console.log(verdict.pass ? "PASS" : "FAIL");
      console.log(verdict.info);
      return 0;
    }
    default:
      console.error("用法：node scripts/visual/ime-settle-retry.mjs <decide|reading|filter|retry-count|verdict> ...");
      return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv);
  } catch (err) {
    console.error(`ime-settle-retry 运行失败：${err && err.message ? err.message : err}`);
    process.exitCode = 1;
  }
}
