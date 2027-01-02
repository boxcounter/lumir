// EXIT: 2027-02-02 | 等根因：起效记录不可见；删除判据：同等证据已由常用入口提供时删本汇总，试行期满复核。
import { existsSync as entryExists, realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { localDirectory, localRoot, readLocal } from "./infra-health-log.mjs";
import { pathToFileURL } from "node:url";
import { reminders } from "./doc-budget-check.mjs";
import { parseGate, acceptanceRows, summarize, comparison, mergedRed } from "./infra-health-history.mjs";

const day = 86400000;
const read = f => readFileSync(f, "utf8");
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 32 << 20 }).trimEnd();
const dirs = dir => readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
const help = [
  "仓库根执行 node scripts/infra-health.mjs [--last 20] [--days 90] [--since ISO日期]，只读，--since 指定耗时比较分界。",
  "git 提交尾注：Infra-Weekly: <结论>（每周产出）；Alex-Rejected: <关口>（驳回回退）；Alex-Reviewed: <关口>（送审）。",
  "历史可选 reason（同因标识）、cause=tool（工具归因）。缺证不推定同因、通过或零驳回。",
  "周检还认主仓 .local/infra-health/YYYY-MM-DD.md 非空周报，按本机日期，未来日期不计。",
  "验收只统计主仓默认目录 .local/acceptance/YYYY-MM-DD，不跟随 LUMIR_ACCEPTANCE_RESULTS 或符号链接。",
  "验收优先追加日志（旧行耗时为分段近似和），索引仅保留每目录末次；不可由此退役真机或单向门。",
].join("\n");

function validDay(date) {
  return /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
}

function entries(local, bucket) {
  try {
    const root = localDirectory(local, [bucket]);
    return root ? readdirSync(root, { withFileTypes: true }) : [];
  } catch { console.log(`INFO ${bucket} 目录异常，缺证`); return []; }
}

export function weeklyReports(local, now) {
  const reports = [];
  for (const file of entries(local, "infra-health")) {
    if (!file.isFile() || !file.name.endsWith(".md")) continue;
    const date = file.name.slice(0, -3);
    if (!validDay(date)) continue;
    const at = Date.parse(`${date}T00:00:00`);
    if (at <= now && readLocal(local, ["infra-health"], file.name)?.trim()) {
      reports.push({ at, weekly: `.local/infra-health/${file.name}` });
    }
  }
  return reports;
}

export function governance(records, now, days) {
  const lines = [];
  const weekly = records.filter(r => r.weekly?.trim() && r.at <= now).sort((a, b) => b.at - a.at)[0];
  const start = weekly?.at ?? Date.parse("2027-01-02T14:26:00+08:00");
  if (now - start >= 14 * day) lines.push("红灯：连续两周未见周报或 Infra-Weekly 产出记录");
  lines.push(`上次结论：${weekly?.weekly || "缺证"}`);
  const recent = records.filter(r => now - r.at <= days * day);
  const gates = new Set(recent.flatMap(r => [r.review, r.reject]).filter(Boolean));
  if (!gates.size) lines.push("人工关口：送审与驳回缺证");
  for (const name of gates) {
    const count = recent.filter(r => r.review === name).length;
    const rejects = recent.filter(r => r.reject === name).length;
    lines.push(`${name} 送审记录 ${count || "缺证"}，驳回记录 ${rejects || (count ? "零驳回（仅据尾注）" : "缺证")}`);
  }
  return lines;
}

function localUsage(dir) {
  const stat = lstatSync(dir);
  let newest = stat.mtimeMs, bytes = stat.size;
  if (stat.isDirectory()) {
    for (const child of readdirSync(dir)) {
      const sub = localUsage(join(dir, child));
      newest = Math.max(newest, sub.newest);
      bytes += sub.bytes;
    }
  }
  return { newest, bytes };
}

// 只做候选提示；带「看完后」等条件的桶不能凭 mtime 推断。lstat 不跟随符号链接。
export function retention(local, now) {
  const policy = readLocal(local, [], "README.md");
  if (!policy) return ["INFO 保留期缺证"];
  const lines = [];
  for (const [, bucket, days] of policy.matchAll(/^\| `([\w-]+\*?)\/?` \|.*\| (\d+) 天 \|$/gm)) {
    const pattern = bucket.endsWith("*");
    const root = pattern ? local : join(local, bucket);
    if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) continue;
    for (const child of dirs(root)) {
      if (pattern && !child.startsWith(bucket.slice(0, -1))) continue;
      const path = join(root, child);
      const { newest, bytes } = localUsage(path);
      if (now - newest > Number(days) * day) lines.push(`超期候选 ${path} ${bytes} B；删前核对在途与待审`);
    }
  }
  return lines;
}

export function scenarios(local) {
  const rows = [];
  for (const entry of entries(local, "acceptance")) {
    if (!entry.isDirectory() || !validDay(entry.name)) continue;
    const parts = ["acceptance", entry.name];
    const index = readLocal(local, parts, "results.json");
    let results = [];
    if (index !== null) {
      try {
        results = JSON.parse(index);
        if (!Array.isArray(results)) throw new Error();
      } catch { console.log(`INFO ${entry.name} results.json 无效`); results = []; }
    }
    rows.push(...acceptanceRows(readLocal(local, parts, "run.log") ?? "", results));
  }
  return rows;
}

function report(names, rows, options, split) {
  const groups = new Map(names.map(name => [name, []]));
  let unknown = 0;
  for (const row of rows) {
    if (!groups.has(row.item)) { unknown++; continue; }
    groups.get(row.item).push(row);
  }
  if (unknown) console.log(`INFO ${unknown} 条记录不在当前清单，未纳入`);
  const missing = [];
  for (const [item, data] of groups) {
    if (!data.length) { missing.push(item); continue; }
    const s = summarize(item, data, options);
    console.log(item, `近${s.runs}实跑 FAIL=${s.failures ?? "缺证"} 最近红=${s.lastFail ?? "未见"}`,
      `中位秒=${s.median ?? "缺证"} SKIP=${s.skip} 沿用=${s.reused} INVALID=${s.invalid}`,
      split ? `前后中位耗时=${comparison(data, split)}` : "", ...s.flags);
  }
  if (missing.length) console.log("缺证（无记录）：", missing.join(" "));
}


// 周检只比较版本声明和 Git 元数据，不安装依赖或调用可能下载工具链的代理。
export function environmentReport() {
  const lines = [`环境：本机 Node ${process.version}`];
  const visual = read(".github/workflows/visual.yml");
  const ci = visual.match(/node-version:\s*(\d+)/)?.[1];
  lines.push(ci ? `CI Node ${ci}（${ci === process.versions.node.split(".")[0] ? "主版本相同" : "主版本不同，仅提示"}）` : "CI Node 版本缺证");
  for (const pair of [["package.json", "pnpm-lock.yaml"], ["tests/visual/package.json", "tests/visual/pnpm-lock.yaml"], ["src-tauri/Cargo.toml", "src-tauri/Cargo.lock"]]) {
    const tracked = git("ls-files", "--", ...pair).split("\n");
    const missing = pair.filter(file => !tracked.includes(file) || !existsSync(file));
    if (missing.length) { lines.push(`依赖缺证：${missing.join(", ")}`); continue; }
    const dirty = git("diff", "--name-only", "HEAD", "--", ...pair);
    const changes = git("log", "--since=7 days ago", "--format=", "--name-only", "--", ...pair);
    const files = new Set([dirty, changes].join("\n").split("\n").filter(Boolean));
    lines.push(`${pair[0]}：近七天与工作区变化 ${[...files].join(", ") || "未见"}${files.size === 1 ? "（单边变更待核）" : ""}`);
  }
  return lines;
}

function main(args) {
  if (args.includes("--help")) return console.log(help);
  const opts = { now: Date.now(), days: 90, last: 20 };
  // 首次引入历史记录与改跑道在同一提交，改前缺证不能反推。
  let split = Date.parse("2027-01-02T15:39:43+08:00");
  while (args.length) {
    const key = args.shift(), value = args.shift();
    if (key === "--since" && Number.isFinite(Date.parse(value))) split = Date.parse(value);
    else if (["--last", "--days"].includes(key) && Number.isSafeInteger(+value) && +value > 0) opts[key.slice(2)] = +value;
    else throw new Error(help);
  }
  const log = git("log", "master", "--since=2027-01-02T00:00:00+08:00",
    "--format=%ct%x09%(trailers:key=Infra-Weekly,valueonly,separator=; )%x09%(trailers:key=Alex-Reviewed,valueonly,separator=; )%x09%(trailers:key=Alex-Rejected,valueonly,separator=; )");
  const records = log.split("\n").map(line => {
    const [ts, weekly, review, reject] = line.split("\t");
    return { at: Number(ts) * 1000, weekly, review, reject };
  });
  const local = localRoot();
  records.push(...weeklyReports(local, opts.now));
  for (const line of governance(records, opts.now, opts.days)) console.log(line);
  try { for (const line of environmentReport()) console.log(line); }
  catch { console.log("环境或依赖元数据缺证"); }
  const history = readLocal(local, ["gate"], "history.jsonl");
  const { rows, bad, retries } = parseGate(history ?? "", opts.now);
  console.log(`gate 最近 ${opts.last} 次实跑；比较分界 ${new Date(split).toISOString()}；坏行 ${bad}`);
  console.log("页面重跑记录（非自测）", retries.filter(r => !r.synthetic).length || "未见记录，不能证明未发生");
  const items = [...read("scripts/gate.sh").matchAll(/^\s*(?:if )?run_gate(?:_if_changed)? ([a-z][\w-]*) /gm)].map(m => m[1]);
  report([...items, "visual-regression"], rows, { ...opts, incomplete: bad > 0 }, split);
  const merges = git("log", "master", "--first-parent", "--merges", `--since=${opts.days} days ago`, "--format=%ct %P")
    .split("\n").flatMap(line => {
      const [ts, , ...parents] = line.split(" ");
      return parents.map(parent => ({ parent, at: Number(ts) * 1000 }));
    });
  const red = mergedRed(rows.filter(row => items.includes(row.item) || row.item === "visual-regression"), merges);
  if (!red.length) console.log("带红合并：未见记录，仅比对分支尖端，非完整证明");
  for (const row of red) console.log("带红合并待核（仅同提交分支尖端）", row.item, row.commit);
  console.log("真机验收（仅主仓默认 .local/acceptance/YYYY-MM-DD；日志分段近似；索引仅保留末次，不作降频依据）");
  const ids = readdirSync("scripts/acceptance/scenarios").filter(f => f.endsWith(".md")).map(f => f.slice(0, -3));
  report(ids, scenarios(local), { ...opts, incomplete: true });
  for (const line of reminders()) console.log("INFO", line);
  try { for (const line of retention(local, opts.now)) console.log(line); }
  catch (error) { console.log("INFO 保留期或目录缺证", error.code); }
}

if (process.argv[1] && entryExists(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main(process.argv.slice(2));
