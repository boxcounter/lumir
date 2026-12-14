#!/usr/bin/env node
// scripts/visual/ime-settle-retry.mjs —— editing-oracle「正文 IME 大文档」settle 墙钟断言的
// 负载复核决策层（纯逻辑 + CLI；side-effect 的负载等待 / 重跑编排在 scripts/gate.sh）。
//
// 背景：tests/visual/scenes/editing-oracle.spec.ts「正文 IME 大文档：解析未完成时组合结束
// 走有界恢复并最终补回 marker（Chromium）」里的 settleSliceMaxMs < 60ms 断言只在本地 gate visual
// 执行（CI 已在 a690f42e 分流），且是环境负载 flake（.local/probes/ime-oracle-dec11/report.md：
// 负载 ~6 时 webkit-realua 3/5 红 60–69ms，空载 48–51ms）。gate.sh 在 visual-regression 失败且
// 失败集恰好只含这一条时，先等 1 分钟负载降下来再单独重跑 RETRY_COUNT 次，全红才判 FAIL。
// 等负载超时（Alex 2026-12-12「好，你可以找机会重跑。」）不再直接判红：多 agent 并行时负载整夜
// 高于阈值，旧口径「等不到就判红」让复核一次都没起作用。超时后照样重跑 RETRY_COUNT 次，判据不变
//（3 次都红才红、任一次绿即绿），每次重跑前后的 1/5/15 分钟负载写进日志与 INFO 行供事后判断。
//
// 判据（对齐 REVIEW.md「断言等价于子串，没有区分度」条）：失败用例按「文件 + 声明行 + 标题」
// 三要素精确匹配名单里唯一一条（不做通配）；settle 读数只认墙钟断言的「Received:」值（红跑）或
// 成功时 info.attach("ime-large-doc-settle") 的 settleSliceMaxMs（绿跑）。
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const ANSI = /\u001b\[[0-9;]*m/g;

export const RETRY_COUNT = 3;

// 名单只这一条，不做通配：file 相对 tests/visual、line 为 test 声明行、title 全等。
// line 不写死，按标题从 spec 源码里现算：写死的行号会随 spec 文件头的任何增删漂移（2026-12-14 两次：
// 1099→1102 是 master 上的改动，1102→1108 是补 Guards 注释行），漂移后失败集永远对不上名单，
// 复核静默失效。标题找不到时 line = -1（永不匹配 → 不复核、照常判红），自测同时判红提示改名单。
const IME_SETTLE_FILE = "scenes/editing-oracle.spec.ts";
const IME_SETTLE_TITLE = "正文 IME 大文档：解析未完成时组合结束走有界恢复并最终补回 marker（Chromium）";

export function declarationLine(source, title) {
  const index = source.split("\n").findIndex((line) => line.startsWith(`test(${JSON.stringify(title)}`));
  return index < 0 ? -1 : index + 1;
}

function readSpecSource() {
  try {
    return readFileSync(fileURLToPath(new URL(`../../tests/visual/${IME_SETTLE_FILE}`, import.meta.url)), "utf8");
  } catch {
    return "";
  }
}

export const IME_SETTLE_SPEC = {
  file: IME_SETTLE_FILE,
  line: declarationLine(readSpecSource(), IME_SETTLE_TITLE),
  title: IME_SETTLE_TITLE,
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

/**
 * 等负载阶段结束后是否执行单跑复核。唯一输入是失败集判定（decide 的 RETRY / NO_RETRY）：
 * 名单外失败不复核；名单内失败无论负载是否达标（含等待超时）都复核。loadTimedOut 故意不参与
 * 判定——它只影响 INFO 文案，不再是「保守判红」的理由。
 */
export function shouldRerun({ retry, loadTimedOut = false }) {
  void loadTimedOut;
  return retry === true;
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

/**
 * 报告顶层 errors 非空（跑道报告缺失 / 无法解析、Playwright 全局错误、worker 崩溃前的配置错误等）
 * 时不复核：失败集只反映「跑到了的」用例，单跑复核转绿也证明不了没跑到的那部分
 * （scripts/visual/merge-reports.mjs 把缺失的跑道报告记成顶层 error）。
 */
export function decideFromReport(report) {
  const failedSpecs = collectFailedSpecs(report);
  const topLevelErrors = (report?.errors ?? []).length;
  return {
    retry: topLevelErrors === 0 && isOnlyImeSettle(failedSpecs),
    failedSpecs,
    topLevelErrors,
    reading: settleMaxFromReport(report),
  };
}

function fmtMs(value) {
  return typeof value === "number" ? `${value}ms` : "NA";
}

function fmtLoad(value) {
  return typeof value === "number" ? `${value}` : "NA";
}

/**
 * 汇总判定。reruns: [{ ok, reading, before?, after? }]，before/after 是该次重跑前后的
 * 「1/5/15 分钟负载」字符串（如 "5.9/4.2/3.1"，取不到为 null）。
 * timedOut：等负载阶段超时仍重跑（waitMaxSeconds / threshold 只用于文案）。
 * 返回 { pass, info, lines }：info 是汇总 INFO 行；lines 是 info 之后的逐次负载 INFO 行
 * （超时说明行在 info 之前，故 lines = 全部 INFO 行、按打印顺序）。
 */
export function computeVerdict({ first, loads = [], reruns = [], timedOut = false, waitMaxSeconds, threshold }) {
  const red = reruns.filter((r) => !r.ok).length;
  const firstStr = fmtMs(first);
  const loadStr = loads.map(fmtLoad).join("/") || "NA";
  const rerunStr = reruns.map((r) => fmtMs(r.reading)).join("/") || "NA";
  const pass = red !== RETRY_COUNT;
  const info = pass
    ? `INFO visual-regression：IME settle 墙钟断言负载复核判 PASS（首跑 ${firstStr}；负载 ${loadStr}；重跑 ${rerunStr}，${red}/${RETRY_COUNT} 红）`
    : `INFO visual-regression：IME settle 墙钟断言负载复核仍 ${red}/${RETRY_COUNT} 红，判 FAIL（首跑 ${firstStr}；负载 ${loadStr}；重跑 ${rerunStr}）`;
  const lines = [];
  if (timedOut) {
    const waitStr = typeof waitMaxSeconds === "number" ? `${waitMaxSeconds}s 内` : "等待期内";
    const thrStr = typeof threshold === "number" ? ` ${threshold}` : "";
    lines.push(
      `INFO visual-regression：IME settle 墙钟断言等负载超时——${waitStr} 1 分钟 load 未降到${thrStr} 以下（末次 ${loads.length ? fmtLoad(loads[loads.length - 1]) : "NA"}），照样执行 ${RETRY_COUNT} 次单跑复核（3 次都红才判红）。`,
    );
  }
  lines.push(info);
  reruns.forEach((r, i) => {
    lines.push(
      `INFO visual-regression：IME settle 复核第 ${i + 1}/${RETRY_COUNT} 次 ${r.ok ? "绿" : "红"}（读数 ${fmtMs(r.reading)}；1/5/15 分钟负载 前 ${r.before || "NA"} → 后 ${r.after || "NA"}）`,
    );
  });
  return { pass, info, lines };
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
    case "rerun-plan": {
      // rerun-plan <RETRY|NO_RETRY> <0|1：等负载是否超时>：输出 RERUN / NO_RERUN。
      const retry = rest[0] === "RETRY";
      console.log(shouldRerun({ retry, loadTimedOut: rest[1] === "1" }) ? "RERUN" : "NO_RERUN");
      return 0;
    }
    case "retry-count":
      console.log(String(RETRY_COUNT));
      return 0;
    case "verdict": {
      let first = null;
      const loads = [];
      const reruns = [];
      let timedOut = false;
      let waitMaxSeconds;
      let threshold;
      for (let i = 0; i < rest.length; i++) {
        const tok = rest[i];
        if (tok === "--first") first = parseNum(rest[++i]);
        else if (tok === "--timed-out") timedOut = rest[++i] === "1";
        else if (tok === "--wait-max") waitMaxSeconds = parseNum(rest[++i]) ?? undefined;
        else if (tok === "--threshold") threshold = parseNum(rest[++i]) ?? undefined;
        else if (tok === "--loads") {
          for (const v of (rest[++i] ?? "").split(",")) {
            if (v === "") continue;
            const n = parseNum(v);
            loads.push(n);
          }
        } else if (tok === "--reruns") {
          for (const v of (rest[++i] ?? "").split(",")) {
            if (v === "") continue;
            // 形如 pass:51:5.9/4.2/3.1:2.1/3.0/3.3（结果:读数:重跑前负载:重跑后负载，后三段可缺）
            const [okToken, readingToken, before, after] = v.split(":");
            reruns.push({
              ok: okToken === "pass",
              reading: parseNum(readingToken),
              before: before && before !== "NA" ? before : null,
              after: after && after !== "NA" ? after : null,
            });
          }
        }
      }
      const verdict = computeVerdict({ first, loads, reruns, timedOut, waitMaxSeconds, threshold });
      console.log(verdict.pass ? "PASS" : "FAIL");
      for (const line of verdict.lines) console.log(line);
      return 0;
    }
    default:
      console.error("用法：node scripts/visual/ime-settle-retry.mjs <decide|reading|filter|rerun-plan|retry-count|verdict> ...");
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
