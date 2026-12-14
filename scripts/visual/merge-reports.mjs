#!/usr/bin/env node
// scripts/visual/merge-reports.mjs —— 把 run.sh 两条跑道（parallel / serial）各自的 Playwright JSON
// 报告合成一份，写到 LUMIR_VISUAL_JSON_REPORT 指定的位置，供 scripts/visual/ime-settle-retry.mjs
// 与其他报告消费者照旧只读一份报告。
//
// 用法：node scripts/visual/merge-reports.mjs [--require-tests] <输出> <报告1> [<报告2> ...]
// --require-tests：合并后用例总数（expected + unexpected + flaky + skipped）为 0 时退出码 3——
// run.sh 两段都带 --pass-with-no-tests，「过滤器什么都没选中」的防线由这里接回。
// 合并口径：suites / errors 直接拼接；stats 的计数与 duration 相加，startTime 取最早。
// 任一输入缺失或不是合法 JSON：退出码 1，并在输出里写一条顶层 error——缺一段报告就等于
// 「那一段没跑」，必须让消费者看得见，不能合成一份看起来完整的报告（静默少跑即假绿）。
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const COUNTERS = ["expected", "unexpected", "flaky", "skipped", "duration"];

export function mergeReports(reports) {
  const merged = { config: reports[0]?.config ?? {}, suites: [], errors: [], stats: {} };
  for (const key of COUNTERS) merged.stats[key] = 0;
  let start;
  for (const report of reports) {
    merged.suites.push(...(report.suites ?? []));
    merged.errors.push(...(report.errors ?? []));
    for (const key of COUNTERS) merged.stats[key] += Number(report.stats?.[key] ?? 0);
    const s = report.stats?.startTime;
    if (s && (start === undefined || s < start)) start = s;
  }
  if (start !== undefined) merged.stats.startTime = start;
  return merged;
}

export function totalTests(report) {
  return ["expected", "unexpected", "flaky", "skipped"].reduce((n, k) => n + Number(report.stats?.[k] ?? 0), 0);
}

function main(argv) {
  const requireTests = argv[0] === "--require-tests";
  const [out, ...inputs] = requireTests ? argv.slice(1) : argv;
  if (!out || inputs.length === 0) {
    console.error("用法：merge-reports.mjs <输出> <报告1> [<报告2> ...]");
    return 2;
  }
  const reports = [];
  const missing = [];
  for (const file of inputs) {
    try {
      reports.push(JSON.parse(readFileSync(file, "utf8")));
    } catch (err) {
      missing.push(`${file}: ${err.message}`);
    }
  }
  const merged = mergeReports(reports);
  for (const m of missing) merged.errors.push({ message: `[merge-reports] 跑道报告缺失或无法解析：${m}` });
  writeFileSync(out, JSON.stringify(merged));
  if (missing.length > 0) {
    console.error(`[merge-reports] ${missing.length} 份跑道报告缺失或无法解析：\n${missing.join("\n")}`);
    return 1;
  }
  if (requireTests && totalTests(merged) === 0) {
    console.error("[merge-reports] 两段合计 0 条用例：过滤器没有选中任何测试（文件名 / 行号写错或文件已改名）。");
    return 3;
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
