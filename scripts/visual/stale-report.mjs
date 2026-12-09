#!/usr/bin/env node
// scripts/visual/stale-report.mjs —— 把 `run.sh --stale-check` 的 Playwright JSON 报告整理成
// 「哪些入库基线过期 / 缺失、哪些失败不是像素基线差异」的清单。只读：不改基线、不写文件。
//
// 用法：node scripts/visual/stale-report.mjs <playwright-json-report>
//
// 判据：
//   - 失败用例的附件里，name 以 `-expected` 结尾的那份就是入库基线（Playwright 的
//     SnapshotHelper 在像素比对失败时把 expectedPath 塞进该附件）；
//   - 缺失基线在 `--update-snapshots=none` 下不会写出，也没有 expected 附件，只有
//     `A snapshot doesn't exist at <path>` 的错误文本——这里把它单列，不能当成「无差异」；
//   - 其余失败（结构断言 / 编译 / 配置错误）按 spec 位置列出，同样不能吞掉。
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ANSI = /\u001b\[[0-9;]*m/g;
// 用 `.png` 收尾而不是「到第一个句点」：基线路径里含 spec 文件名（`foo.spec.ts`），
// 非贪婪到第一个句点会把路径截在 `foo`。
const MISSING_SNAPSHOT = /A snapshot doesn't exist at (.+?\.png)/g;

/** 递归收集 suites 里的 spec（JSON 报告把 spec 嵌在任意层级的 suites 下）。 */
function collectSpecs(suites, out) {
  for (const suite of suites ?? []) {
    for (const spec of suite.specs ?? []) out.push(spec);
    collectSpecs(suite.suites, out);
  }
}

const reportPath = process.argv[2];
if (!reportPath) {
  console.error("用法：node scripts/visual/stale-report.mjs <playwright-json-report>");
  process.exit(2);
}

let report;
try {
  report = JSON.parse(readFileSync(reportPath, "utf8"));
} catch (error) {
  // 报告缺失 / 非法时不能冒充「无过期基线」；打一行说明，退出码仍由 run.sh 按 playwright 的结果决定。
  console.error(`[stale] 读不到 Playwright JSON 报告（${reportPath}）：${error.message}`);
  process.exit(0);
}

const specs = [];
collectSpecs(report.suites, specs);

const baselines = new Set();
const missingBaselines = new Set();
const otherFailures = [];

for (const spec of specs) {
  if (spec.ok) continue;
  let hasSnapshotSignal = false;
  for (const test of spec.tests ?? []) {
    for (const result of test.results ?? []) {
      for (const attachment of result.attachments ?? []) {
        if (!attachment.path) continue;
        if (!/-expected\.[a-z]+$/.test(attachment.name ?? "")) continue;
        baselines.add(path.relative(root, attachment.path));
        hasSnapshotSignal = true;
      }
      const message = String(result.error?.message ?? "").replace(ANSI, "");
      for (const match of message.matchAll(MISSING_SNAPSHOT)) {
        missingBaselines.add(path.relative(root, match[1]));
        hasSnapshotSignal = true;
      }
    }
  }
  if (!hasSnapshotSignal) {
    const where = spec.file ? `${spec.file}:${spec.line ?? 0}` : "(unknown location)";
    otherFailures.push(`${where} › ${spec.title ?? "(untitled)"}`);
  }
}

let printed = false;
if (baselines.size > 0) {
  console.log("[stale] 以下入库基线与当前渲染不同（阈值 0；pixelmatch 仍忽略抗锯齿像素）：");
  for (const baseline of [...baselines].sort()) console.log(`  ${baseline}`);
  printed = true;
}
if (missingBaselines.size > 0) {
  console.log("[stale] 以下入库基线缺失（--update-snapshots=none 下不会写出新基线）：");
  for (const baseline of [...missingBaselines].sort()) console.log(`  ${baseline}`);
  printed = true;
}
if (otherFailures.length > 0) {
  console.log("[stale] 以下失败不是像素基线差异（结构断言 / 编译 / 配置错误，见上方日志）：");
  for (const failure of otherFailures) console.log(`  ${failure}`);
  printed = true;
}
if (!printed) console.log("[stale] 未命中任何过期或缺失基线。");
