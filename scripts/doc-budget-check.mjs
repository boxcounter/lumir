// node scripts/doc-budget-check.mjs [--strict | --handoff]，仓库根执行。
// EXIT: 2027-02-02 | 等根因：入口膨胀与规则漂移；删除判据：等效检查接管后删除，试行期满核对误报再决定是否收紧。
import { existsSync as entryExists, realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const read = file => readFileSync(file, "utf8");
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 16 << 20 }).trimEnd();
const visual = "tests/visual/README.md";
const workflow = "docs/process/openspec-workflow.md";
// [字节、平均非空行字节、行数]。已明订的上限优先；其余按拆页后读数留余量。
export const budgets = {
  "AGENTS.md": [8192, 220],
  "REVIEW.md": [10240, 240],
  [workflow]: [10240, 220],
  [visual]: [8192, 240],
  "scripts/acceptance/README.md": [48000, 240, 300],
  "docs/backlog.md": [22000, 440, 80],
};

export function measure(text, [bytes, average, lines = Infinity]) {
  const rows = text.split("\n");
  if (!rows.at(-1)) rows.pop();
  const size = Buffer.byteLength(text);
  const mean = Math.ceil(size / Math.max(1, rows.filter(line => line.trim()).length));
  return { ok: text.trim().length > 0 && size <= bytes && mean <= average && rows.length <= lines,
    detail: `${size}/${bytes} B，非空行均 ${mean}/${average} B，${rows.length}${isFinite(lines) ? `/${lines}` : ""} 行` };
}

const homes = [
  ["CI 观察者", "docs/adr/0017-ci-observation.md", /推送方.{0,40}每条workflow.{0,12}终态|应跑未触发记「缺证」/],
  ["基线", visual, /容差内通过不证明画面相同|逐张核对.{0,16}留证.{0,20}基线|删[除改].{0,10}UI元素后.{0,40}gitlog/],
  ["归档", workflow, /独立reviewer.{0,20}机器对账.{0,24}真机证据/],
];
export function inspectDoc(file, text, files, today) {
  const info = [];
  for (const [i, line] of text.split("\n").entries()) {
    const at = `${file}:${i + 1}`;
    for (const [name, home, pattern] of homes) {
      if (file !== home && pattern.test(line.replace(/[\s*`]/g, ""))) info.push(`${at} ${name}口径复刻？居所 ${home}`);
    }
    if (/^(AGENTS|REVIEW)\.md$/.test(file) && /防线|机器|检查|必须/.test(line)) {
      for (const [, target] of line.matchAll(/(?:`|\()((?:scripts|tests)\/[\w./-]+\.(?:sh|mjs|ts))(?:`|\))/g)) {
        if (files.has(target)) info.push(`${at} 可降级为指针？核实 ${target} 是否完全接手（安全底线除外）`);
      }
    }
    const date = line.match(/试行.{0,25}?(?:截至|截止|结束|至)[：: ]*(\d{4}-\d\d-\d\d)/)?.[1];
    if (date && date < today) info.push(`${at} 试行已到期 ${date}`);
  }
  return [...new Set(info)];
}

const patches = {
  "tests/visual/scenes/tauri-stub.ts": "guardPageChannel",
  "scripts/gate.sh": "整档结果沿用",
  "scripts/doc-budget-check.mjs": "入口预算",
  "scripts/infra-health.mjs": "体检脚本",
};
export function checkExit(text, today) {
  const date = text.match(/^\s*(?:#|\/\/) EXIT: (\d{4}-\d\d-\d\d) \| 等根因：.+；删除判据：.+$/m)?.[1];
  if (!date || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) return "缺有效 EXIT:";
  return date < today ? `EXIT: 已过期 ${date}` : null;
}

export function staleNames(text, names) {
  return [...new Set([...text.matchAll(/`([a-zA-Z][a-zA-Z0-9_]{3,})`/g)].map(m => m[1]))]
    .filter(id => /[a-z][A-Z]|[a-zA-Z]_[a-zA-Z]/.test(id) && !names.has(id));
}

export function reminders() {
  const files = new Set(git("ls-files", "-z").split("\0").filter(Boolean));
  const today = new Date().toISOString().slice(0, 10);
  const info = [];
  const names = new Set();
  for (const file of files) {
    if (/^(src|src-tauri\/src|scripts|tests)\/.*\.(ts|rs|mjs|js|css|sh)$/.test(file)) {
      const code = read(file);
      for (const word of code.match(/[a-zA-Z_]\w*/g) ?? []) names.add(word);
      if (file.startsWith("scripts/") && /^(?:#|\/\/| \*).*一次性/m.test(code.split("\n", 12).join("\n"))) {
        const added = Number(git("log", "-1", "--diff-filter=A", "--format=%ct", "--", file));
        if (!added) info.push(`${file} 一次性脚本创建日期缺证`);
        else if (Date.now() - added * 1000 > 30 * 86400000) info.push(`${file} 一次性脚本超过 30 天`);
      }
    }
    if (/^(?:(?:AGENTS|REVIEW|README)\.md|(?:docs|scripts|tests)\/.*\.md)$/.test(file)) {
      info.push(...inspectDoc(file, read(file), files, today));
    }
  }
  for (const [file, name] of Object.entries(patches)) {
    const issue = checkExit(existsSync(file) ? read(file) : "", today);
    if (issue) info.push(`${file} ${name} ${issue}`);
  }
  for (const file of files) {
    if (!/^openspec\/specs\/[^/]+\/spec\.md$/.test(file)) continue;
    const missing = staleNames(read(file), names);
    if (missing.length) info.push(`${file} 代码未见：${missing.join(", ")}`);
  }
  return info;
}

if (process.argv[1] && entryExists(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  if (process.argv.includes("--handoff")) {
    try {
      const { ok, detail } = measure(read("HANDOFF.md"), [8192, 240, 40]);
      console.log("INFO HANDOFF.md", ok ? "预算内" : "超限或空文件", detail);
    }
    catch { console.log("INFO HANDOFF.md 不可读或不存在"); }
  } else {
    for (const [file, budget] of Object.entries(budgets)) {
      const { ok, detail } = measure(read(file), budget);
      console.log(ok ? "PASS" : "FAIL", file, detail);
      if (!ok) process.exitCode = 1;
    }
    const info = reminders();
    for (const line of info) console.log("INFO", line);
    if (info.length && process.argv.includes("--strict")) process.exitCode = 1;
  }
}
