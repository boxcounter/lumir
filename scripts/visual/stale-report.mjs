#!/usr/bin/env node
// scripts/visual/stale-report.mjs —— 把 `run.sh --stale-check` 的 Playwright JSON 报告整理成
// 「哪些入库基线过期」的清单。只读：不改基线、不写文件。
//
// 用法：node scripts/visual/stale-report.mjs <playwright-json-report>
//
// 判据：失败用例的附件里，name 以 `-expected` 结尾的那份就是入库基线。Playwright 的
// SnapshotHelper 在比对失败时把 expectedPath（= 入库基线路径）塞进该附件（见
// tests/visual/scenes/expect-screenshot.ts 的零容差模式）。actual / diff 在临时输出目录，不列。
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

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
for (const spec of specs) {
  if (spec.ok) continue;
  for (const test of spec.tests ?? []) {
    for (const result of test.results ?? []) {
      for (const attachment of result.attachments ?? []) {
        if (!attachment.path) continue;
        if (!/-expected\.[a-z]+$/.test(attachment.name ?? "")) continue;
        baselines.add(path.relative(root, attachment.path));
      }
    }
  }
}

if (baselines.size === 0) {
  console.log("[stale] 报告里没有像素基线差异（失败可能来自结构断言 / 编译错误，见上方日志）。");
} else {
  console.log("[stale] 以下入库基线与当前渲染逐像素不同（阈值 0，均为 --stale-check 命中项）：");
  for (const baseline of [...baselines].sort()) console.log(`  ${baseline}`);
}
