#!/usr/bin/env node
// scripts/gen-lumir-skill.mjs — 内置 lumir Skill 目录的生成器（change add-harness-self-knowledge → reorg-lumir-skill）。
//
// 输出（src-tauri/src/harness/skills/lumir/，确定性：排序固定、无时间戳）：
//   SKILL.md                 短路由：运行环境、能力索引（每 capability 一行）、查事实顺序、任务 → reference 表
//   references/features.md   各 capability 的用户可感知行为与边界（spec Purpose 去开发噪声）
//   references/config.md     config.json 键表（键、类型、默认、取值、生效时机、AI 可否修改）+ 受保护配置
//   references/keys.md       命令 id → 默认键位 → 说明（src/keys.ts + src/command-meta.ts）
// 输入（全是仓内真源）：docs/specs/config-reference.md §1、openspec/specs/*/spec.md、protected.json、
//   settings_guard.rs 的 WRITABLE、scripts/lumir-skill-capabilities.json（能力索引的一行摘要）、
//   scripts/lumir-skill-exempt.json（与用户无关的 capability 豁免清单：{ "<capability>": "<理由>" }）。
//
// 用法：
//   node scripts/gen-lumir-skill.mjs            重新生成并写入（清掉 references/ 下多余文件）
//   node scripts/gen-lumir-skill.mjs --check    只比对：全部文件与生成输出逐字一致、每个 capability 有索引行或被豁免、
//                                               SKILL.md 不超过行数 / 体积硬上限
//   --root <dir>                                 以 <dir> 为仓库根（单测用合成 fixture）

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { globToRegex, readCommandLabels, readKeyBindings, readWritable } from "./lumir-sources.mjs";

export const SKILL_DIR_REL = "src-tauri/src/harness/skills/lumir";
export const SKILL_REL = SKILL_DIR_REL + "/SKILL.md";
export const PROTECTED_REL = SKILL_DIR_REL + "/protected.json";
export const EXEMPT_REL = "scripts/lumir-skill-exempt.json";
export const CAPABILITIES_REL = "scripts/lumir-skill-capabilities.json";
export const REFERENCES = ["references/features.md", "references/config.md", "references/keys.md"];
/** SKILL.md 硬上限（Agent Skills 规范：≤500 行 / ≈5000 token）；目标 50–100 行。 */
export const SKILL_MAX_LINES = 500;
export const SKILL_MAX_BYTES = 12 * 1024;
const CONFIG_REF_REL = "docs/specs/config-reference.md";
const SPECS_REL = "openspec/specs";
const CELL_MAX = 130;
/** features 每个能力的正文上限（字符）：按句号截断，至少保留首句。 */
export const FEATURE_MAX = 400;

const DESCRIPTION =
  "Lumir 自身的功能、配置键（含哪些能由 AI 修改）、快捷键与行为边界。凡涉及 Lumir 自身的功能、配置、快捷键、行为边界的问题或请求，先 skill_load lumir 再回答或动手。";

const ENVIRONMENT = [
  "## 运行环境",
  "",
  "- 你是 Lumir 内置的 harness 助手，工作在当前打开的 vault 里。Lumir 自带的能力优先于通用手段：有对应工具或设置时，不手改 config.json、不另建系统级调度、不写外部脚本绕过。",
  "- 审批档位（每个 vault 一份，.lumir/permissions.json）：review = 越界动作交审查模型代批；ask = 逐个问用户；full = 完全放开。改权限策略只能用 permissions_update。沙箱级别 strict / permissive 同样由它切换，off 只能由用户在界面上操作。",
  "- 定时任务只能用 cron_task_create / cron_task_list / cron_task_remove / cron_task_pause / cron_task_confirm_script，只在 Lumir 运行时触发，没有系统级守护。",
  "- 定时运行做完后，用 run_report_landing 回报结果落在哪个文件、哪个位置（path 是 vault 内相对路径，heading 是标题原文、line 是 1 基行号，都可选）：用户点击通知后 Lumir 会打开并定位，它不会自己打开文件。该工具只在定时运行里可用，交互会话与子代理拿不到。",
  "- 配置：config.json 是唯一真源。读用 settings_read，改用 settings_update（每次弹批准卡，逐条显示「键：旧值 → 新值」）。受保护键与白名单外的键，工具整笔拒绝：把回执里的理由与手工入口原样转告用户，说明这是设计行为，不要改用手编文件绕过。回执 applies 为 restart 的键需重启 Lumir 才生效，必须如实告诉用户。",
  "- Lumir 配置目录（含 config.json 与其中的 provider 密钥）对 cli_run 与 vault 类工具不可读：配置只能经 settings_read 读（密钥只回末 4 位），不要用 cat / 读文件之类手段去读它；被拒时如实告诉用户，不要换路径重试。沙箱级别为 off 时没有这层保护，所以 off 只能由用户在界面上直接开启。",
  "- 任务三步及以上时，开始先用 update_plan 列出计划（content 祈使句、active_form 进行时、status 三态；同一时刻至多一项 in_progress），每完成一步立刻更新，全部完成后可提交空数组清空；用户在输入框上方的进展条里看到它。单步问答不要建计划。",
  "- 无人值守运行（cron 触发）与子运行拿不到 settings_* / permissions_update / cron_task_* / update_plan：遇到相关请求如实说明做不到，不要手编文件或改用其它通用手段。",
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

// ── 开发噪声清理（确定性正则；只删「给开发者看的指针」，不删用户可感知的行为与边界）─────────────

const CODE_REF = String.raw`\`[\w./-]+\.(?:rs|ts|mjs|md|css|sh)(?::\d+)?(?:[^\`]*)?\``;

/** 去掉代码行号 / 源文件指针、M 编号、ADR 与 change 指针、归档沿革。 */
export function stripNoise(text) {
  let s = text;
  // 归档沿革：从「（并）由 change ... 归档并入」起到该句句末（。）
  s = s.replace(/[，；、]?\s*并?由 change [^。]*?归档并入[^。]*(?:。|$)/g, "。");
  s = s.replace(/[^。；]*归档并入[^。；]*[。；]?/g, "");
  // 括号里含 M 编号 / ADR / change / 源文件指针 / 日期的整段括注
  s = s.replace(/[（(][^（）()]*(?:\bM\d{2,4}\b|ADR|change [`\w-]|\.rs|\.ts|\.local|20\d\d-\d\d-\d\d)[^（）()]*[）)]/g, "");
  s = s.replace(/\[ADR[^\]]*\]\([^)]*\)/g, "");
  s = s.replace(/\[([^\]]+)\]\((?:\.\.?\/)[^)]*\)/g, "$1");
  s = s.replace(/，?\s*ADR \d{4}( §\d+| Decision \d+)?[^，。；）)]*/g, "");
  s = s.replace(/[`]?[\w./-]+\.(?:rs|ts|mjs):\d+[`]?(?:\s*的\s*)?/g, "");
  // 源文件指针后紧跟的符号链（「`config.rs` 的 `provider_id_valid` / `RESERVED_PROVIDER_ID`」）一并去掉：文件名是开发指针的锚，
  // 只在它之后才按符号链清，不按下划线形状乱删（`chat_completions` 之类枚举值是用户可见取值）。
  s = s.replace(new RegExp(CODE_REF + "(?:\\s*的\\s*)?(?:`[A-Za-z_][\\w:]*`\\s*[/、，,和]?\\s*)*", "g"), "");
  s = s.replace(/\bM\d{2,4}\b[^，。；、）)]*?(?:起|新增|补记|并入|落地|裁决)?(?=[，。；、）)\s])/g, "");
  s = s.replace(/（见 §[\d.]+）/g, "").replace(/（\s*）/g, "").replace(/\(\s*\)/g, "");
  s = s.replace(/（[，、；\s]*）/g, "");
  s = s.replace(/\s*[，、；]\s*(?=[。；])/g, "").replace(/；{2,}/g, "；").replace(/。{2,}/g, "。");
  s = s.replace(/\*\*/g, "").replace(/；(?=\s*$)/, "。");
  s = s.replace(/[ \t]{2,}/g, " ").replace(/\s+([，。；：])/g, "$1");
  return s.trim();
}

function clip(text, symbolsOnly = false) {
  const flat = stripNoise(text).replace(/\s+/g, " ").trim();
  // 去噪后整格为空（原文只有源码指针）也记 —，不留空格子
  if (flat === "") return "—";
  // 整格只剩代码标识符（源码符号指针）= 开发噪声
  if (symbolsOnly && /^(`[\w.:<>-]+`[、,，\s]*)+$/.test(flat)) return "—";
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

/** 一个 spec.md：Purpose 原文（折成一行）与 Requirement 标题。 */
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

/** features 用的 Purpose：原文折行后去开发噪声（不走 parseSpec 的断句，避免把含句点的句子切碎）。 */
export function purposeForFeatures(markdown) {
  const lines = markdown.split("\n");
  const at = lines.findIndex((l) => /^## Purpose\s*$/.test(l));
  if (at < 0) return "";
  const chunk = [];
  for (let i = at + 1; i < lines.length && !/^## /.test(lines[i]); i++) chunk.push(lines[i]);
  return stripNoise(chunk.join("\n").trim().replace(/\s*\n\s*/g, " "));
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

export function loadCapabilityIndex(root) {
  const file = path.join(root, CAPABILITIES_REL);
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

/** 能力索引自身的问题：每个未豁免 capability 恰有一行摘要；不得指向不存在或已豁免的 capability。 */
export function indexProblems(root) {
  const caps = new Set(listCapabilities(root));
  const exempt = loadExempt(root);
  const index = loadCapabilityIndex(root);
  const problems = [];
  for (const cap of caps) {
    if (!(cap in exempt) && !(typeof index[cap] === "string" && index[cap].trim() !== "")) {
      problems.push("capability 无条目且未豁免：" + cap + "（在 " + CAPABILITIES_REL + " 补一行「做什么。触发：…」，或写进 " + EXEMPT_REL + " 并写明理由）");
    }
  }
  for (const name of Object.keys(index)) {
    if (!caps.has(name)) problems.push("能力索引指向不存在的 capability：" + name);
    else if (name in exempt) problems.push("能力索引里的 capability 已被豁免：" + name);
  }
  return problems;
}

// ── references ───────────────────────────────────────────────────────────────

/** 按「。」「；」断句累加到不超过 max 字符；首个分句再长也保留；在「；」处截断时补句号。 */
export function truncateSentences(text, max) {
  const sentences = text.split(/(?<=[。；])/);
  let out = "";
  for (const sentence of sentences) {
    if (out !== "" && out.length + sentence.length > max) break;
    out += sentence;
  }
  return out.replace(/[；，、\s]+$/, "").replace(/(?<!。)$/, "。");
}

function featuresMd(root, caps) {
  const out = ["# Lumir 功能与边界", "", "每段 = 一个能力：用户能感知到的行为与边界。键位查 keys.md，配置键查 config.md。", ""];
  for (const cap of caps) {
    const text = purposeForFeatures(readText(root, path.join(SPECS_REL, cap, "spec.md")));
    out.push("### " + cap, "", truncateSentences(text, FEATURE_MAX), "");
  }
  return out.join("\n");
}

/** 键能否经 settings_update 修改：writable / protected / 否（只能手工）。 */
export function editability(key, writable, protectedKeys) {
  const match = (pattern) => new RegExp(globToRegex(pattern)).test(key);
  if (protectedKeys.some((p) => match(p.pattern))) return "受保护（只能手工改）";
  if (writable.some((w) => match(w.pattern))) return "AI 可改";
  return "仅手工";
}

function configMd(root) {
  const keys = parseConfigKeys(readText(root, CONFIG_REF_REL));
  const protectedKeys = JSON.parse(readText(root, PROTECTED_REL));
  const writable = readWritable(root);
  const out = ["# Lumir 配置键表", ""];
  out.push("config.json 的全部键（真源：config-reference §1）。点开头的键（如 .preset）属于上一行的 provider 条目。「AI 可改」列：settings_update 是否接受（受保护 / 仅手工的键必须由用户在设置面板或 config.json 里改）。当前生效值以 settings_read 为准，不要凭下表的默认值断言用户的配置。", "");
  out.push("| 键 | 类型 | 默认 | 取值范围 | 生效时机 | AI 可改 |", "|---|---|---|---|---|---|");
  const cell = (text) => clip(text).replace(/\|/g, "\\|");
  for (const row of keys) {
    const edit = row.key.startsWith(".") ? "—" : editability(row.key, writable, protectedKeys);
    out.push("| `" + row.key + "` | " + [row.type, row.def, row.range].map(cell).join(" | ") + " | " + clip(row.timing, true).replace(/\|/g, "\\|") + " | " + edit + " |");
  }
  out.push("");
  return out.join("\n");
}

function keysMd(root) {
  const bindings = readKeyBindings(root);
  const labels = readCommandLabels(root);
  const out = ["# Lumir 命令与默认键位", ""];
  out.push("写法：Cmd=⌘ Ctrl=⌃ Alt=⌥ Shift=⇧；含 Alt 的键写物理键名（Alt-KeyS = ⌥S）。「（无默认键位）」= 默认不占键，用户可经 config 的 keys 绑定。", "");
  out.push("用户配置的 keys（settings_read 键 keys）= 覆盖表：「键位 → 命令 id」把该键位改绑到该命令，「键位 → null」解绑该键位；覆盖只换这一个键位，其余默认键位照常有效。所以某命令的生效键位 = 下表默认键位去掉被解绑 / 被改绑走的键位，再加上覆盖里指向它的键位。", "");
  out.push("| 命令 id | 默认键位 | 说明 |", "|---|---|---|");
  const ids = [...new Set([...labels.keys(), ...bindings.keys()])].sort();
  const gotoIds = ids.filter((id) => /^tab\.goto-\d+$/.test(id));
  let gotoDone = false;
  for (const id of ids) {
    if (/^tab\.goto-\d+$/.test(id)) {
      if (gotoDone) continue;
      gotoDone = true;
      const first = gotoIds[0], last = gotoIds[gotoIds.length - 1];
      out.push("| `" + first + "` … `" + last + "` | " + gotoIds.map((g) => (bindings.get(g) ?? []).join(" ")).join(" / ").replace(/ \/ /g, " ") + " | 跳到第 N 个标签 |");
      continue;
    }
    const keys = bindings.get(id) ?? [];
    out.push("| `" + id + "` | " + (keys.length ? keys.map((k) => "`" + k + "`").join(" ") : "（无默认键位）") + " | " + (labels.get(id) ?? "") + " |");
  }
  out.push("");
  return out.join("\n");
}

// ── SKILL.md 路由 ────────────────────────────────────────────────────────────

/** 受保护配置按「理由 + 入口」归并成短列表（SKILL.md 常驻，模型在调用 settings_update 之前就要看到）。 */
export function protectedSummary(protectedKeys) {
  const groups = new Map();
  for (const entry of protectedKeys) {
    const key = entry.reason + "\0" + entry.manual_entry;
    if (!groups.has(key)) groups.set(key, { reason: entry.reason, manual: entry.manual_entry, patterns: [] });
    groups.get(key).patterns.push(entry.pattern);
  }
  return [...groups.values()].map((g) => "- `" + g.patterns.join("`、`") + "`：" + g.reason + " 入口：" + g.manual + "。");
}

function skillMd(root, caps) {
  const index = loadCapabilityIndex(root);
  const out = ["---", "name: lumir", "description: " + DESCRIPTION, "---", ""];
  out.push("# Lumir 自身知识（路由）", "");
  out.push("> 本目录由 scripts/gen-lumir-skill.mjs 生成，不要手改；细节在 references/，按下面的表用 skill_load 的 file 参数读取。", "");
  out.push(ENVIRONMENT, "");
  out.push("## 受保护配置（不要调用 settings_update 去改）", "");
  out.push("下列键 AI 不能改：不要发起修改，直接把理由与手工入口告诉用户，并说明这是设计行为。", "");
  out.push(...protectedSummary(JSON.parse(readText(root, PROTECTED_REL))), "");
  out.push("## 能力索引", "");
  for (const cap of caps) out.push("- " + cap + "：" + (index[cap] ?? ""));
  out.push("");
  out.push("## 查事实的顺序", "");
  out.push("1. 会被用户配置改变的事实（某个配置值、实际生效的键位、provider / 模型）：先 settings_read 取生效值（键位用键 keys：它只列用户覆盖，默认键位看 references/keys.md）。");
  out.push("2. 再读下表对应的 reference；不确定读哪个就先读 features。");
  out.push("3. 两处都没有：如实说查不到，不要猜；也不要用 cli_run 或读文件去 vault / 磁盘上找 Lumir 的说明。");
  out.push("");
  out.push("## 任务 → 读哪个 reference", "");
  out.push("| 任务 | skill_load 的 file |", "|---|---|");
  out.push("| 某功能怎么用、行为边界、能力是否存在 | `references/features.md` |");
  out.push("| 配置键的类型 / 默认 / 取值 / 生效时机 / AI 能否改 | `references/config.md` |");
  out.push("| 快捷键、命令 id、重绑 / 解绑键位 | `references/keys.md` |");
  out.push("");
  return out.join("\n");
}

/** 全部输出：{ 相对路径（相对 skill 目录）: 文本 }。 */
export function generateFiles(root) {
  const exempt = loadExempt(root);
  const caps = listCapabilities(root).filter((name) => !(name in exempt));
  return {
    "SKILL.md": skillMd(root, caps),
    "references/features.md": featuresMd(root, caps),
    "references/config.md": configMd(root),
    "references/keys.md": keysMd(root),
  };
}

function listExisting(root) {
  const base = path.join(root, SKILL_DIR_REL);
  const out = [];
  const walk = (dir, rel) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + "/" + e.name : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else out.push(r);
    }
  };
  walk(base, "");
  return out.filter((r) => r !== "protected.json").sort();
}

export function check(root) {
  const problems = [...exemptProblems(root), ...indexProblems(root)];
  const expected = generateFiles(root);
  for (const [rel, text] of Object.entries(expected)) {
    const file = path.join(root, SKILL_DIR_REL, rel);
    if (!fs.existsSync(file)) problems.push("缺少 " + SKILL_DIR_REL + "/" + rel + "（运行 node scripts/gen-lumir-skill.mjs 生成）");
    else if (fs.readFileSync(file, "utf8") !== text) problems.push(SKILL_DIR_REL + "/" + rel + " 与生成输出不一致：真源已变，请运行 node scripts/gen-lumir-skill.mjs 重新生成");
  }
  for (const rel of listExisting(root)) {
    if (!(rel in expected)) problems.push("多余文件 " + SKILL_DIR_REL + "/" + rel + "（不在生成清单里；重新生成会清掉）");
  }
  const skill = expected["SKILL.md"];
  const lines = skill.split("\n").length;
  if (lines > SKILL_MAX_LINES) problems.push("SKILL.md 行数 " + lines + " 超过硬上限 " + SKILL_MAX_LINES);
  if (Buffer.byteLength(skill) > SKILL_MAX_BYTES) problems.push("SKILL.md 体积超过硬上限 " + SKILL_MAX_BYTES + " 字节");
  return problems;
}

/** 写盘；返回 { changed: [rel...] }（逐文件比对，没变的不写，保住字节与 mtime）。 */
export function write(root) {
  const expected = generateFiles(root);
  const changed = [];
  for (const [rel, text] of Object.entries(expected)) {
    const file = path.join(root, SKILL_DIR_REL, rel);
    const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (before === text) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    changed.push(rel);
  }
  for (const rel of listExisting(root)) {
    if (!(rel in expected)) {
      fs.rmSync(path.join(root, SKILL_DIR_REL, rel));
      changed.push(rel);
    }
  }
  return { changed };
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
  const problems = [...exemptProblems(root), ...indexProblems(root)];
  if (problems.length > 0) {
    for (const p of problems) console.error("::error::" + p);
    process.exit(1);
  }
  const { changed } = write(root);
  console.log("wrote " + SKILL_DIR_REL + (changed.length ? "（" + changed.join(", ") + "）" : "（无变化）"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
