#!/usr/bin/env node
// scripts/acceptance/preflight-human-steps.mjs —— 开工预检：列出本次要操作的程序有没有被批过、
// tasks.md「人工步骤」段里还有哪些要人做的事（change add-preflight-human-steps-jan01）。
//
// 用法：
//   node scripts/acceptance/preflight-human-steps.mjs --target <路径> [--label <名字>] [--target <路径> ...]
//   node scripts/acceptance/preflight-human-steps.mjs --tasks openspec/changes/<change>/tasks.md
// 相对路径按仓库根解析。
// 退出码：0 全部已批且无未完成的人工步骤；3 有需要人的项（不是失败）；2 参数或环境错误。
//
// 主干只认能力端口（lib/consent-port.mjs）。怎么读某个 harness 的授权是适配层的事，
// 由 drivers/index.mjs 的注册表注入；没有适配认领时一律报「未知」。脚本只读，不替人批，也不发起申请。
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { discoverConsentPort, normalizeReadings } from "./lib/consent-port.mjs";
import { CONSENT_ADAPTERS } from "./drivers/index.mjs";
import { repoRoot } from "./lib/util.mjs";

export const EXIT_OK = 0;
export const EXIT_HUMAN = 3;
export const EXIT_USAGE = 2;

const STATUS_TEXT = {
  always: "总是允许",
  session: "本会话允许",
  "other-session": "仅某会话",
  denied: "已拒绝",
  unapproved: "未批",
  unknown: "未知",
};
const NEXT_TEXT = {
  "other-session": "换会话即失效",
  unapproved: "开工即申请",
  unknown: "按需人工确认",
  denied: "已被拒绝，不申请，报给 Alex",
};

/** 取 `## 人工步骤` 段（到下一个 `## ` 为止）的行；没有该段返回 null。 */
export function humanStepsSection(markdown) {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+人工步骤\s*$/.test(l));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^##\s/.test(l));
  if (end < 0) end = lines.length;
  return { start, end, lines: lines.slice(start + 1, end) };
}

function cleanPath(raw) {
  return raw.replace(/^["'`]+|["'`]+$/g, "").replace(/^\$PWD\//, "").replace(/^\$\{PWD\}\//, "");
}

/**
 * 目标清单：「人工步骤」段里的 `程序：<路径>`（可带全角括号标签），加段外任务行里的
 * `LUMIR_ACCEPTANCE_BUNDLE=<路径>`。按路径去重，保持出现顺序。
 */
export function targetsFromTasks(markdown) {
  const out = [];
  const seen = new Set();
  const add = (p, label) => {
    const cleaned = cleanPath(p);
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    out.push(label ? { path: cleaned, label } : { path: cleaned });
  };
  const section = humanStepsSection(markdown);
  const lines = markdown.split(/\r?\n/);
  lines.forEach((line, i) => {
    const inSection = section && i > section.start && i < section.end;
    if (inSection) {
      const m = /程序：\s*(`[^`]+`|\S+?)(?:（([^）]+)）)?(?=[\s。；，]|$)/.exec(line);
      if (m) add(m[1], m[2]);
    } else if (/^\s*- \[[ x]\] /.test(line)) {
      for (const m of line.matchAll(/LUMIR_ACCEPTANCE_BUNDLE=("[^"]+"|'[^']+'|[^\s`]+)/g)) add(m[1]);
    }
  });
  return out;
}

/** 「人工步骤」段里的 H<n> 行，原样列出（含勾选状态）。 */
export function humanStepsFromTasks(markdown) {
  const section = humanStepsSection(markdown);
  if (!section) return [];
  const steps = [];
  for (const line of section.lines) {
    const m = /^\s*- \[([ x])\]\s+(H\d+)\s*(.*)$/.exec(line);
    // 「程序：<路径>」已作为目标单独列出，这里截掉，免得输出里重复出现本机路径。
    if (m) steps.push({ id: m[2], done: m[1] === "x", text: m[3].replace(/[。；，]?\s*程序：.*$/, "").trim() });
  }
  return steps;
}

/** 显示用路径：仓库根写成 <仓库>，家目录写成 ~（输出常被抄进证据，不带本机用户名）。 */
export function displayPath(p, { root = repoRoot(), home = homedir() } = {}) {
  if (root && (p === root || p.startsWith(root + "/"))) return "<仓库>" + p.slice(root.length);
  if (home && (p === home || p.startsWith(home + "/"))) return "~" + p.slice(home.length);
  return p;
}

function labelOf(target, opts) {
  return target.label ?? displayPath(target.path, opts);
}

/**
 * 汇总。needHuman = 读数里 other-session / unapproved / unknown / denied + 未勾选的人工步骤；
 * denied 单列（不申请，报给 Alex）。
 */
export function summarize(readings, steps) {
  const counts = { approved: 0, otherSession: 0, unapproved: 0, unknown: 0, denied: 0 };
  for (const r of readings) {
    if (r.status === "always" || r.status === "session") counts.approved++;
    else if (r.status === "other-session") counts.otherSession++;
    else if (r.status === "unapproved") counts.unapproved++;
    else if (r.status === "denied") counts.denied++;
    else counts.unknown++;
  }
  const openSteps = steps.filter((s) => !s.done);
  const needHuman = counts.otherSession + counts.unapproved + counts.unknown + counts.denied + openSteps.length;
  return { counts, openSteps, needHuman };
}

/** 渲染成终端文本；末两行机器可读（PREFLIGHT HUMAN / PREFLIGHT RESULT）。返回 { text, exitCode }。 */
export function render({ port, readings, steps }, opts = {}) {
  const { counts, openSteps, needHuman } = summarize(readings, steps);
  const out = [];
  out.push(port.name === "unknown"
    ? `preflight: harness=未识别（${port.description ?? "没有适配实现"}）`
    : `preflight: harness=${port.name}（${port.description ?? "适配层"}）`);
  if (readings.length === 0) out.push("  （没有声明要操作的程序）");
  for (const r of readings) {
    const key = r.keyedBy === "bundle-id" ? `按包标识 ${r.key}`
      : r.keyedBy === "path" ? `按路径 ${displayPath(r.key, opts)}`
      : displayPath(r.target.path, opts);
    const next = NEXT_TEXT[r.status];
    const why = r.status === "unknown" && r.reason ? `（${r.reason}）` : "";
    out.push(`  ${STATUS_TEXT[r.status].padEnd(6, "　")}  ${labelOf(r.target, opts)}  ${key}${next ? `  → ${next}${why}` : ""}`);
  }
  if (openSteps.length) {
    out.push(`  tasks.md「人工步骤」段另有 ${openSteps.length} 项：${openSteps.map((s) => `${s.id} ${s.text}`).join("；")}`);
  }
  // 许可读数不含通知投递状态，缺证不改变应用授权与人工步骤的退出码。
  out.push("  专注模式 / 免打扰：缺证（未接入已授权的公开状态接口；依赖通知横幅时先确认投递条件）");
  const consent = readings.filter((r) => r.status === "other-session" || r.status === "unapproved");
  const unknown = readings.filter((r) => r.status === "unknown");
  const denied = readings.filter((r) => r.status === "denied");
  const parts = [];
  if (consent.length) {
    parts.push(`需要 Alex 现在点同意的 ${consent.length} 项：${consent.map((r) => `${labelOf(r.target, opts)} 应用访问${r.status === "other-session" ? "（或改用已批构建）" : ""}`).join("；")}`);
  }
  if (unknown.length) parts.push(`无法判断的 ${unknown.length} 项：请在开工时人工确认该程序可被操作`);
  if (denied.length) parts.push(`已被拒绝的 ${denied.length} 项：${denied.map((r) => labelOf(r.target, opts)).join("；")}（不申请，报给 Alex）`);
  out.push(`PREFLIGHT HUMAN ${parts.length ? parts.join("；") : "无需现在点同意"}`);
  const exitCode = needHuman > 0 ? EXIT_HUMAN : EXIT_OK;
  const deniedPart = counts.denied ? ` · 已拒 ${counts.denied}` : "";
  out.push(`PREFLIGHT RESULT 已批 ${counts.approved} · 仅某会话 ${counts.otherSession} · 未批 ${counts.unapproved} · 未知 ${counts.unknown}${deniedPart}  退出码 ${exitCode}${exitCode === EXIT_HUMAN ? "（需要人，不是失败）" : ""}`);
  return { text: out.join("\n"), exitCode };
}

/** 参数解析：返回 { targets, tasksFile } 或 { error }。 */
export function parseArgs(argv) {
  const targets = [];
  let tasksFile = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === "--target") {
      if (!v || v.startsWith("--")) return { error: "--target 后面要跟路径" };
      targets.push({ path: v });
      i++;
    } else if (a === "--label") {
      if (!v || targets.length === 0) return { error: "--label 要跟在某个 --target 后面" };
      targets[targets.length - 1].label = v;
      i++;
    } else if (a === "--tasks") {
      if (!v || v.startsWith("--")) return { error: "--tasks 后面要跟 tasks.md 路径" };
      tasksFile = v;
      i++;
    } else {
      return { error: `不认识的参数：${a}` };
    }
  }
  if (!tasksFile && targets.length === 0) return { error: "至少给一个 --target 或 --tasks" };
  return { targets, tasksFile };
}

/** 可测的主流程：env / adapters / root 可注入。返回 { text, exitCode }。 */
export async function preflight(argv, { env = process.env, adapters = CONSENT_ADAPTERS, root = repoRoot(), home = homedir(), readFile = readFileSync } = {}) {
  const args = parseArgs(argv);
  if (args.error) return { text: `preflight: 参数错误：${args.error}`, exitCode: EXIT_USAGE };
  let targets = [...args.targets];
  let steps = [];
  if (args.tasksFile) {
    let md;
    try {
      md = readFile(path.resolve(root, args.tasksFile), "utf8");
    } catch (e) {
      return { text: `preflight: 读不到 ${args.tasksFile}：${e.code ?? e.message}`, exitCode: EXIT_USAGE };
    }
    targets = [...targets, ...targetsFromTasks(md)];
    steps = humanStepsFromTasks(md);
  }
  targets = targets.map((t) => ({ ...t, path: path.isAbsolute(t.path) ? t.path : path.join(root, t.path) }));
  const port = await discoverConsentPort(adapters, env);
  let readings;
  try {
    readings = normalizeReadings(targets, await port.read(targets));
  } catch (e) {
    readings = targets.map((target) => ({ target, status: "unknown", reason: `适配读取出错：${e.message}` }));
  }
  return render({ port, readings, steps }, { root, home });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { text, exitCode } = await preflight(process.argv.slice(2));
  console.log(text);
  process.exitCode = exitCode;
}
