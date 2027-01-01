#!/usr/bin/env node
// scripts/human-steps-check.mjs —— 文档门禁：活跃 change 的 tasks.md 含真机类任务时，必须有「## 人工步骤」段，
// 且每项写明时点（change add-preflight-human-steps-jan01；口径见 docs/process/openspec-workflow.md「人工步骤」节）。
//
// 只查段在不在、每项格式对不对，不查内容对不对（对不对靠开工预检 scripts/acceptance/preflight-human-steps.mjs）。
// 只查活跃 change（openspec/changes/ 的直接子目录，archive/ 不查）。报错格式与 backlog-check 一致：
// `::error file=<相对路径>::…`（本地可读，CI 上同时是注解）。
//
// 用法：node scripts/human-steps-check.mjs [--changes <目录>]   # 缺省 openspec/changes
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const TRIGGER_WORDS = ["真机", "computer use", "人工", "人肉", "Alex 在场", "系统设置", "授权框"];
export const TRIGGER_RE = [
  /acceptance\/run\.mjs(?![^\n]*--(?:check|list)\b)/,
  /LUMIR_ACCEPTANCE_BUNDLE|tauri dev/,
];
const TASK_LINE = /^\s*- \[[ x]\] /;
const SECTION_RE = /^##\s+人工步骤\s*$/;

function sectionRange(lines) {
  const start = lines.findIndex((l) => SECTION_RE.test(l));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
  if (end < 0) end = lines.length;
  return { start, end };
}

/** 触发的任务行（人工步骤段自身不计），返回 { line, text }[]。只看任务行，不看正文与引用块。 */
export function triggeringTasks(markdown) {
  const lines = markdown.split(/\r?\n/);
  const range = sectionRange(lines);
  const hits = [];
  lines.forEach((l, i) => {
    if (range && i > range.start && i < range.end) return;
    if (!TASK_LINE.test(l)) return;
    if (TRIGGER_WORDS.some((w) => l.includes(w)) || TRIGGER_RE.some((re) => re.test(l))) {
      hits.push({ line: i + 1, text: l.replace(TASK_LINE, "").trim() });
    }
  });
  return hits;
}

/**
 * 段存在性 + 每项格式。合法段：若干 `- [ ] H<n> …时点：<非空>…` 行；或恰好一行 `- 无：<非空理由>`、没有 H 项。
 * 段内其他行（说明、引用块）不判。
 * @returns {{ problems: {line: number|null, message: string}[], triggers: {line, text}[], steps: number, none: boolean }}
 */
export function checkHumanSteps(markdown) {
  const triggers = triggeringTasks(markdown);
  const lines = markdown.split(/\r?\n/);
  const range = sectionRange(lines);
  const problems = [];
  if (!range) {
    if (triggers.length) {
      const t = triggers[0];
      const id = /^(\d+(?:\.\d+)*[a-z]?)\s/.exec(t.text)?.[1];
      const body = id ? t.text.slice(id.length).trim() : t.text;
      const head = [...body].slice(0, 20).join("") + ([...body].length > 20 ? "…" : "");
      problems.push({ line: t.line, message: `含真机类任务（${id ? id : `第 ${t.line} 行`}「${head}」）但缺「## 人工步骤」段（写法见 docs/process/openspec-workflow.md「人工步骤」节）` });
    }
    return { problems, triggers, steps: 0, none: false };
  }
  let steps = 0;
  const noneLines = [];
  for (let i = range.start + 1; i < range.end; i++) {
    const l = lines[i];
    const h = /^\s*- \[[ x]\]\s+(H\d+)\b(.*)$/.exec(l);
    if (h) {
      steps++;
      if (!/时点：\s*[^\s。；，]/.test(h[2])) problems.push({ line: i + 1, message: `「## 人工步骤」段 ${h[1]} 缺「时点：」` });
      continue;
    }
    const n = /^\s*- 无[:：]\s*(.*)$/.exec(l);
    if (n) {
      noneLines.push(i + 1);
      if (!n[1].trim()) problems.push({ line: i + 1, message: "「## 人工步骤」段「无：」后缺理由" });
      continue;
    }
    if (/^\s*- \[[ x]\]/.test(l)) problems.push({ line: i + 1, message: "「## 人工步骤」段的任务项须以 H<n> 编号（如 `- [ ] H1 …。时点：…`）" });
  }
  if (noneLines.length > 1) problems.push({ line: noneLines[1], message: "「## 人工步骤」段「无：」只能写一行" });
  if (noneLines.length && steps) problems.push({ line: noneLines[0], message: "「## 人工步骤」段同时有 H 项与「无：」，二选一" });
  if (!noneLines.length && !steps && !problems.length) problems.push({ line: range.start + 1, message: "「## 人工步骤」段是空的：写 H 项，或一行「- 无：<理由>」" });
  return { problems, triggers, steps, none: noneLines.length > 0 && steps === 0 };
}

/** 扫活跃 change：changesDir 的直接子目录（排除 archive），有 tasks.md 的才查。 */
export function scanChanges(changesDir) {
  const results = [];
  for (const ent of fs.readdirSync(changesDir, { withFileTypes: true })) {
    if (!ent.isDirectory() || ent.name === "archive") continue;
    const file = path.join(changesDir, ent.name, "tasks.md");
    if (!fs.existsSync(file)) continue;
    results.push({ id: ent.name, file, ...checkHumanSteps(fs.readFileSync(file, "utf8")) });
  }
  return results.sort((a, b) => a.id.localeCompare(b.id));
}

/** 打印并返回退出码。 */
export function report(results, root = ROOT, log = console.log) {
  let bad = 0;
  for (const r of results) {
    const rel = path.relative(root, r.file) || r.file;
    for (const p of r.problems) log(`::error file=${rel}::${p.message}`);
    if (r.problems.length) bad++;
  }
  if (bad) {
    log(`human-steps: FAIL（活跃 change ${bad} 个有问题）`);
    return 1;
  }
  const declared = results.filter((r) => r.steps > 0);
  const none = results.filter((r) => r.none);
  const quiet = results.length - declared.length - none.length;
  const items = declared.reduce((s, r) => s + r.steps, 0);
  log(`human-steps: PASS（活跃 change ${results.length} 个：${declared.length} 个声明人工步骤共 ${items} 项，${none.length} 个写明「无」，${quiet} 个无真机类任务）`);
  return 0;
}

function main(argv) {
  const i = argv.indexOf("--changes");
  const dir = i >= 0 ? path.resolve(argv[i + 1]) : path.join(ROOT, "openspec", "changes");
  if (!fs.existsSync(dir)) {
    console.log(`::error::找不到 ${path.relative(ROOT, dir) || dir}，人工步骤门禁无法运行`);
    return 1;
  }
  return report(scanChanges(dir));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.log(`::error::human-steps-check 运行失败：${e?.message ?? e}`);
    process.exitCode = 1;
  }
}