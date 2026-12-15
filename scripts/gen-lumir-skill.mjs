#!/usr/bin/env node
// scripts/gen-lumir-skill.mjs — 内置 lumir Skill 正文的生成器（change add-harness-self-knowledge，design §4）。
//
// 输入（全部是仓内真源，不手写第二份说明）：
//   - docs/specs/config-reference.md §1 的键值表（键、类型、默认、取值、生效时机）
//   - openspec/specs/*/spec.md 的 Purpose 段与 Requirement 标题
//   - src-tauri/src/harness/skills/lumir/protected.json（受保护配置表的 JSON 投影，
//     由 settings_guard.rs 的单测钉住与 Rust 表逐字一致）
//   - scripts/lumir-skill-exempt.json（与用户无关的 capability 豁免清单：{ "<capability>": "<理由>" }）
// 输出：src-tauri/src/harness/skills/lumir/SKILL.md（确定性：排序固定、无时间戳）。
//
// 用法：
//   node scripts/gen-lumir-skill.mjs            重新生成并写入
//   node scripts/gen-lumir-skill.mjs --check    只比对：入库正文与生成输出逐字一致、每个 capability 有段或被豁免
//   --root <dir>                                 以 <dir> 为仓库根（单测用合成 fixture）

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SKILL_REL = "src-tauri/src/harness/skills/lumir/SKILL.md";
export const PROTECTED_REL = "src-tauri/src/harness/skills/lumir/protected.json";
export const EXEMPT_REL = "scripts/lumir-skill-exempt.json";
const CONFIG_REF_REL = "docs/specs/config-reference.md";
const SPECS_REL = "openspec/specs";
const CELL_MAX = 200;

const DESCRIPTION =
  "Lumir 自身的功能清单、配置键表（含哪些配置能改、哪些必须用户手工改）与行为边界。凡涉及 Lumir 自身的功能、配置、快捷键、行为边界的问题或请求，先 skill_load lumir 再回答或动手。";

const ENVIRONMENT = [
  "## 运行环境",
  "",
  "- 你是 Lumir 内置的 harness 助手，工作在当前打开的 vault 里。Lumir 自带的能力优先于通用手段：有对应工具或设置时，不手改 config.json、不另建系统级调度、不写外部脚本绕过。",
  "- 审批档位（每个 vault 一份，.lumir/permissions.json）：review = 越界动作交审查模型代批；ask = 越界动作逐个问用户；full = 完全放开。修改权限策略只能用 permissions_update。",
  "- 沙箱级别：strict / permissive 由 permissions_update 切换；off 只能由用户在界面上直接操作。",
  "- 定时任务：只能用 cron_task_create / cron_task_list / cron_task_remove；任务只在 Lumir 运行时触发，没有系统级守护。",
  "- 配置：config.json 是用户配置的唯一真源。读用 settings_read，改用 settings_update（每次都弹批准卡，逐条显示「键：旧值 → 新值」）。下面「配置键表」里的键不是都能经工具修改：受保护键与白名单外的键，工具会整笔拒绝。",
  "- Lumir 配置目录（含 config.json 与其中的 provider 密钥）对 cli_run 与 vault 类工具不可读：配置只能经 settings_read 读（密钥只回末 4 位），不要用 cat / 读文件之类手段去读它；被拒时如实告诉用户，不要换路径重试。沙箱级别为 off 时没有这层保护，所以 off 只能由用户在界面上直接开启。",
  "- 无人值守运行（cron 触发的会话轮）与子运行拿不到 settings_read / settings_update / permissions_update / cron_task_*：在那些运行里遇到相关请求，如实说明做不到，不要改用手编文件或其它通用手段。",
  "- settings_update 回执里 applies 为 restart 的键需重启 Lumir 才生效，必须如实告诉用户。",
].join("\n");

function readText(root, rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

/** 按未转义的 | 切表行；单元格里的 \| 还原为 |。 */
function splitRow(line) {
  const cells = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "\\" && line[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (ch === "|") {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells.slice(1, -1).map((c) => c.trim());
}

function clip(text) {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= CELL_MAX ? flat : flat.slice(0, CELL_MAX).trimEnd() + "…";
}

/** config-reference §1：只取第一格是单个反引号键名（可带前导点）的五列表行。 */
export function parseConfigKeys(markdown) {
  const start = markdown.indexOf("\n## 1. ");
  const end = markdown.indexOf("\n## 2. ");
  const body = markdown.slice(start >= 0 ? start : 0, end >= 0 ? end : undefined);
  const rows = [];
  for (const line of body.split("\n")) {
    if (!line.startsWith("| `")) continue;
    const cells = splitRow(line);
    const key = /^`([^`]+)`$/.exec(cells[0] ?? "");
    if (!key || cells.length < 5) continue;
    rows.push({ key: key[1], type: cells[1], def: cells[2], range: cells[3], timing: cells[4] });
  }
  return rows;
}

/** 一个 spec.md：Purpose 段（去掉归档沿革句）与 Requirement 标题。 */
export function parseSpec(markdown) {
  const lines = markdown.split("\n");
  const purposeAt = lines.findIndex((l) => /^## Purpose\s*$/.test(l));
  let purpose = "";
  if (purposeAt >= 0) {
    const chunk = [];
    for (let i = purposeAt + 1; i < lines.length && !/^## /.test(lines[i]); i++) chunk.push(lines[i]);
    purpose = chunk.join("\n").trim().replace(/\s*\n\s*/g, " ");
    purpose = purpose
      .split(/(?<=[。.])\s*/)
      .filter((s) => s !== "" && !s.includes("归档并入"))
      .join("");
  }
  const requirements = lines
    .map((l) => /^### Requirement:\s*(.+?)\s*$/.exec(l))
    .filter(Boolean)
    .map((m) => m[1]);
  return { purpose, requirements };
}

export function listCapabilities(root) {
  const dir = path.join(root, SPECS_REL);
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, "spec.md")))
    .map((e) => e.name)
    .sort();
}

export function loadExempt(root) {
  const file = path.join(root, EXEMPT_REL);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
}

/** 豁免清单自身的问题：条目必须指向存在的 capability，理由非空。 */
export function exemptProblems(root) {
  const caps = new Set(listCapabilities(root));
  const problems = [];
  for (const [name, reason] of Object.entries(loadExempt(root))) {
    if (!caps.has(name)) problems.push("豁免清单指向不存在的 capability：" + name);
    if (typeof reason !== "string" || reason.trim() === "") problems.push("豁免清单条目缺理由：" + name);
  }
  return problems;
}

export function generate(root) {
  const exempt = loadExempt(root);
  const keys = parseConfigKeys(readText(root, CONFIG_REF_REL));
  const protectedKeys = JSON.parse(readText(root, PROTECTED_REL));
  const caps = listCapabilities(root).filter((name) => !(name in exempt));

  const out = [];
  out.push("---", "name: lumir", "description: " + DESCRIPTION, "---", "");
  out.push("# Lumir 自身知识", "");
  out.push("> 本文件由 scripts/gen-lumir-skill.mjs 生成（真源：openspec/specs、docs/specs/config-reference.md、受保护配置表），不要手改；改了真源后重新生成，文档门禁会比对漂移。", "");
  out.push(ENVIRONMENT, "");

  out.push("## 功能清单", "");
  out.push("每段 = 一个能力：它做什么，以及它的需求条目标题（细节以对应 spec 为准）。", "");
  for (const cap of caps) {
    const { purpose, requirements } = parseSpec(readText(root, path.join(SPECS_REL, cap, "spec.md")));
    out.push("### " + cap, "");
    if (purpose) out.push(purpose, "");
    if (requirements.length > 0) {
      out.push("需求条目：");
      for (const title of requirements) out.push("- " + title);
      out.push("");
    }
  }

  out.push("## 配置键表", "");
  out.push("config.json 的全部键（真源：config-reference §1）。点开头的键（如 .preset）属于上一行的 provider 条目。", "");
  out.push("| 键 | 类型 | 默认 | 取值范围 | 生效时机 |", "|---|---|---|---|---|");
  for (const row of keys) {
    const cell = (text) => clip(text).replace(/\|/g, "\\|");
    out.push("| `" + row.key + "` | " + [row.type, row.def, row.range, row.timing].map(cell).join(" | ") + " |");
  }
  out.push("");

  out.push("## 受保护配置", "");
  out.push("下列键不让 AI 修改：settings_update 命中即整笔拒绝，回执携带理由与入口。用户要求改这些键时，把理由和手工修改入口原样告诉用户，并说明这是设计行为；不要改用手编文件等手段绕过。", "");
  for (const entry of protectedKeys) {
    out.push("- `" + entry.pattern + "`：" + entry.reason + " 入口：" + entry.manual_entry + "。");
  }
  out.push("");
  return out.join("\n");
}

export function check(root) {
  const problems = exemptProblems(root);
  const skillPath = path.join(root, SKILL_REL);
  const actual = fs.existsSync(skillPath) ? fs.readFileSync(skillPath, "utf8") : null;
  const expected = generate(root);
  const exempt = loadExempt(root);
  if (actual === null) problems.push("缺少 " + SKILL_REL + "（运行 node scripts/gen-lumir-skill.mjs 生成）");
  else {
    for (const cap of listCapabilities(root)) {
      if (!(cap in exempt) && !actual.includes("\n### " + cap + "\n")) {
        problems.push("capability 无条目且未豁免：" + cap + "（重新生成，或把它写进 " + EXEMPT_REL + " 并写明理由）");
      }
    }
    if (actual !== expected) problems.push(SKILL_REL + " 与生成输出不一致：真源已变，请运行 node scripts/gen-lumir-skill.mjs 重新生成");
  }
  return problems;
}

function main(argv) {
  const rootAt = argv.indexOf("--root");
  const root = rootAt >= 0 ? path.resolve(argv[rootAt + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  if (argv.includes("--check")) {
    const problems = check(root);
    if (problems.length > 0) {
      for (const p of problems) console.error("::error::" + p);
      process.exit(1);
    }
    console.log("gen-lumir-skill --check: PASS");
    return;
  }
  const problems = exemptProblems(root);
  if (problems.length > 0) {
    for (const p of problems) console.error("::error::" + p);
    process.exit(1);
  }
  fs.writeFileSync(path.join(root, SKILL_REL), generate(root));
  console.log("wrote " + SKILL_REL);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
