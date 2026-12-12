// change add-eink-error-markers-dec11（tasks 4.2 / 评审 r1 P3-1）：提示条出口的语气归类门禁。
//
// 规则（Alex「同意默认规则。」+ lead 2026-12-12 代裁的本意表述）：后端失败（命令拒绝、错误信封、后端事件携带的
// 失败码）→ error 语气；前端本地判定的一次性轻提示（含浏览器剪贴板失败）→ 原语气。
//
// 判据分三层：
//   1. 源码扫描：`src/*.ts` 里每个 `toast(` / `showToast(` / `deps.toast(` 调用，实参里只要出现后端失败的文案
//      生产者（errorText / errorMessage / saveErrorWithPath / quoteImageErrorText），就必须带 `"error"` 实参——
//      `errorToast(` 本身就是 error 出口，不在扫描面里。解析按括号配对取顶层实参（多行调用同样覆盖）。
//   2. 间接出口逐条钉：经 deps 回调（fail / warn）转发、固定文案（D1050 / D471）、按码分语气（cron:notice）。
//   3. 白名单：浏览器剪贴板失败三处保持原语气（判据是「它们仍在、且没走 errorToast」，白名单不能悄悄腐烂）。
// 反向必红记录见 .local/missions/impl-eink-error-markers-dec11/6.3-reverse-red.txt（P3-1 段）。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { cronNoticeTone } from "../../src/copy.ts";

const SRC = new URL("../../src/", import.meta.url);

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

interface ToastCall {
  file: string;
  line: number;
  callee: string;
  args: string[];
}

/** 取每个提示条调用的顶层实参（括号 / 方括号 / 花括号配对，字符串字面量内的符号不计）。 */
export function toastCalls(file: string, source: string): ToastCall[] {
  const out: ToastCall[] = [];
  const re = /(?<![A-Za-z_$.])(?:this\.)?(deps\.toast|showToast|toast)\(/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const args: string[] = [];
    let depth = 1;
    let current = "";
    let quote: string | null = null;
    for (let i = match.index + match[0].length; i < source.length && depth > 0; i += 1) {
      const ch = source[i]!;
      if (quote !== null) {
        current += ch;
        if (ch === quote && source[i - 1] !== "\\") quote = null;
        continue;
      }
      if (ch === "\"" || ch === "'" || ch === "`") {
        quote = ch;
        current += ch;
      } else if (ch === "(" || ch === "[" || ch === "{") {
        depth += 1;
        current += ch;
      } else if (ch === ")" || ch === "]" || ch === "}") {
        depth -= 1;
        if (depth > 0) current += ch;
      } else if (ch === "," && depth === 1) {
        args.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    args.push(current.trim());
    out.push({ file, line: source.slice(0, match.index).split("\n").length, callee: match[1]!, args });
  }
  return out;
}

const PRODUCERS = /\b(errorText|errorMessage|saveErrorWithPath|quoteImageErrorText)\(/;

/** 违例：实参里有后端失败文案生产者、却没有 `"error"` 实参的提示条调用。 */
export function toneViolations(file: string, source: string): string[] {
  return toastCalls(file, stripComments(source))
    .filter((call) => call.args.some((arg) => PRODUCERS.test(arg)) && !call.args.includes('"error"'))
    .map((call) => `${call.file}:${call.line} ${call.callee}(${call.args.join(", ")})`);
}

const SOURCES = readdirSync(SRC)
  .filter((name) => name.endsWith(".ts") && name !== "copy-data.ts")
  .map((name) => ({ name, text: readFileSync(new URL(name, SRC), "utf8") }));
const MAIN = stripComments(SOURCES.find((entry) => entry.name === "main.ts")!.text);

test("源码扫描：带后端失败文案的提示条调用一律带 \"error\" 语气", () => {
  const violations = SOURCES.flatMap((entry) => toneViolations(entry.name, entry.text));
  assert.deepEqual(violations, [], "以下出口是后端失败却仍是原语气：\n" + violations.join("\n"));
});

test("扫描器有区分度：同一调用去掉 \"error\" 判违例，带上判合规（多行调用也解析得到）", () => {
  const neutral = "deps.toast(\n  t(\"D446\", { reason: errorMessage(e) }),\n);";
  const error = "deps.toast(\n  t(\"D446\", { reason: errorMessage(e) }),\n  \"error\",\n);";
  assert.equal(toneViolations("x.ts", neutral).length, 1);
  assert.equal(toneViolations("x.ts", error).length, 0);
  // 字符串里的逗号 / 括号不拆实参；errorToast( 不在扫描面里。
  assert.equal(toneViolations("x.ts", "toast(\"a, (b)\", [], false, \"error\");").length, 0);
  assert.equal(toneViolations("x.ts", "errorToast(errorText(e));").length, 0);
});

test("间接出口：fail / warn 回调、保存全部失败 D1050、引用部分未更新 D471 都走 errorToast", () => {
  assert.equal(MAIN.match(/fail: \(message\) => errorToast\(message\)/g)?.length, 2, "vault 切换闸与打开的 fail 两处");
  assert.equal(MAIN.match(/warn: \(text\) => errorToast\(text\)/g)?.length, 2, "会话恢复与阅读位置写回的 warn 两处");
  assert.match(MAIN, /toastFailure: \(\) => errorToast\(t\("D1050"\)\)/);
  assert.match(MAIN, /errorToast\(t\("D471", \{ count: outcome\.skipped\.length \}\)\)/);
  assert.match(MAIN, /showToast\(harnessPaneMount\(\), text, \[\], false, cronNoticeTone\(event\.payload\)\)/);
  // 引用图片：后端失败与本地预检分别透传语气（端口签名带 tone）。
  assert.match(MAIN, /productionQuoteImagePorts\(\(text, tone\) =>/);
});

test("cron:notice 按码分语气：投递连续失败 → error，点击被拒与未登记码 → neutral", () => {
  assert.equal(cronNoticeTone({ code: "cron_notify_delivery_failed", params: { count: "3" } }), "error");
  assert.equal(cronNoticeTone({ code: "cron_notify_delivery_failed_identity", params: { count: "3" } }), "error");
  assert.equal(cronNoticeTone({ code: "cron_click_task_deleted" }), "neutral");
  assert.equal(cronNoticeTone({ code: "cron_click_notice_stale" }), "neutral");
  assert.equal(cronNoticeTone({ message: "未登记" }), "neutral");
});

test("白名单：浏览器剪贴板失败三处仍在且保持原语气（前端本地失败，不是后端失败）", () => {
  for (const call of ["toast(COPY_BLOCK_FAILED_TOAST(reason))", "toast(COPY_PATH_FAILED_TOAST(reason))", 'toast(t("D155", { reason }))']) {
    assert.ok(MAIN.includes(call), "白名单出口不在了（改名 / 删除后要同步更新本表）：" + call);
    assert.ok(!MAIN.includes("error" + call.charAt(0).toUpperCase() + call.slice(1)), "白名单出口被改成了 errorToast：" + call);
  }
});
