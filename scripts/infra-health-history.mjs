import { validCommit } from "./infra-health-log.mjs";

// 只有明确核过、没有单向门职责的项才允许提降频。新项、真机、混合套件默认保护。
const adjustable = new Set(["cargo-fmt", "tsc-unit", "tsc-visual", "visual-cli-tests", "perf-dense-list"]);
const day = 86400000;
const time = row => Date.parse(row.ts);
const measured = r => !r.reused && ["PASS", "FAIL"].includes(r.result);
const duration = n => Number.isFinite(n) && n >= 0;

export function median(rows) {
  const values = rows.filter(measured).map(r => r.secs).filter(duration).sort((a, b) => a - b);
  if (!values.length) return null;
  const mid = Math.floor(values.length / 2);
  return (values[mid] + values[Math.floor((values.length - 1) / 2)]) / 2;
}

export function summarize(item, rows, { now, days, last, incomplete = false }) {
  const sorted = rows.filter(r => time(r) <= now).sort((a, b) => time(a) - time(b));
  const runs = sorted.filter(measured);
  const recent = runs.slice(-last);
  const fail = runs.findLast(r => r.result === "FAIL");
  const start = now - days * day;
  const window = runs.filter(r => time(r) >= start);
  const flags = [];
  if (incomplete) flags.push("记录残缺");
  if (!window.length || !runs.some(r => time(r) <= start)) flags.push(`${days}天覆盖不足`);
  else if (!incomplete && !window.some(r => r.result === "FAIL")) {
    flags.push(`${days}天实跑记录零拦截`);
    if (days >= 90 && adjustable.has(item)) flags.push("降频候选");
  }
  const tail = sorted.filter(r => !r.reused && r.result !== "SKIP").slice(-3);
  if (tail.length === 3 && tail.every(r => r.result === "FAIL")) {
    if (tail.every(r => typeof r.reason === "string" && r.reason.trim() && r.reason === fail.reason)) {
      flags.push(!incomplete && adjustable.has(item) ? "同因修或删候选" : "同因复核（保护，不退役）");
    } else flags.push("连续红，同因未证");
  }
  const reds = window.filter(r => r.result === "FAIL");
  if (reds.length && reds.every(r => r.cause === "tool")) flags.push("已记录失败仅工具红");
  else if (reds.some(r => !r.cause)) flags.push("归因缺证");
  const count = result => sorted.filter(r => r.result === result).length;
  return { item, runs: recent.length, failures: recent.length ? recent.filter(r => r.result === "FAIL").length : null,
    median: median(recent), lastFail: fail ? `${new Date(time(fail)).toISOString()}@${validCommit(fail.commit) ? fail.commit : "缺证"}` : null,
    skip: count("SKIP"), reused: sorted.filter(r => r.reused).length, invalid: count("INVALID"), flags };
}

export function parseGate(text, now) {
  const rows = [], retries = [];
  let bad = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { bad++; continue; }
    if (typeof row?.ts !== "string" || !(time(row) <= now)) { bad++; continue; }
    if (!validCommit(row.commit)) { row.commit = null; bad++; }
    if (row.event === "page-channel-retry") { retries.push(row); continue; }
    if (typeof row.item !== "string" || !/^[a-z][a-z0-9-]*$/.test(row.item) || !["PASS", "FAIL", "SKIP"].includes(row.result)
        || typeof row.reused !== "boolean" || (row.reused && row.result !== "PASS")) { bad++; continue; }
    if (!duration(row.secs)) bad++;
    rows.push(row);
  }
  return { rows, retries, bad };
}

// 同日 results.json 覆盖旧结果，追加日志保留每次。只用索引补最新精确秒数或日志中缺失的条目。
export function acceptanceRows(log, index) {
  const rows = [];
  for (const line of log.split("\n")) {
    const hit = line.match(/^(\S+) ([\w.-]+) (PASS|FAIL|INVALID) \| (.*)$/);
    if (!hit || !Number.isFinite(Date.parse(hit[1]))) continue;
    const [, ts, item, result, phases] = hit;
    const values = [...phases.matchAll(/ (\d+(?:\.\d+)?)s/g)].map(m => Number(m[1]));
    rows.push({ ts, item, result, secs: values.length === 5 ? values.reduce((a, b) => a + b) : null });
  }
  for (const r of index) {
    if (typeof r?.id !== "string" || !/^[\w.-]+$/.test(r.id) || r.control || typeof r.at !== "string") continue;
    const row = { item: r.id, ts: r.at, result: r.status, secs: r.seconds,
      commit: validCommit(r.commit) ? r.commit : null, reason: r.reason, cause: r.cause };
    const last = rows.findLast(x => x.item === row.item && x.result === row.result && Math.abs(time(x) - time(row)) < 2000);
    if (last) Object.assign(last, row);
    else if (Number.isFinite(time(row)) && ["PASS", "FAIL", "INVALID"].includes(row.result)) rows.push(row);
  }
  return rows;
}

export function comparison(rows, split) {
  const before = median(rows.filter(r => time(r) < split));
  const after = median(rows.filter(r => time(r) >= split));
  return before === null || after === null ? "缺证" : `${before}s → ${after}s（差 ${after - before}s）`;
}

// 只报告同提交、同项末次实跑为红且在合并前发生的线索。历史未记录 dirty，不能推断因果。
export function mergedRed(rows, merges) {
  const latest = new Map();
  for (const row of rows.filter(measured).sort((a, b) => time(a) - time(b))) {
    if (!validCommit(row.commit)) continue;
    const merged = merges.find(m => m.parent.startsWith(row.commit) && m.at >= time(row));
    if (merged) latest.set(`${merged.parent}:${row.item}`, row);
  }
  return [...latest.values()].filter(r => r.result === "FAIL");
}
