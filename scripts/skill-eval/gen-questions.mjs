#!/usr/bin/env node
// scripts/skill-eval/gen-questions.mjs — 内置 lumir skill 评测题集生成器（change add-lumir-skill-eval，design D4）。
//
// 输入（全是仓内真源）：docs/specs/config-reference.md §1（经 gen-lumir-skill.mjs 的 parseConfigKeys）、
// src/keys.ts 默认键位、src/command-meta.ts + copy-data.ts 命令标签、settings_guard.rs 的 WRITABLE 表、
// protected.json、openspec/specs 的 capability 清单与 scripts/lumir-skill-exempt.json 的豁免清单、
// tests/skill-eval/questions.manual.json（手写题，只参与配额计算）。
// 输出：tests/skill-eval/questions.generated.json（确定性：固定种子、无时间戳）。
//
// 用法：node scripts/skill-eval/gen-questions.mjs [--check] [--root <dir>]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listCapabilities, loadExempt, parseConfigKeys } from "../gen-lumir-skill.mjs";
import { readCommandLabels, readKeyBindings, readKeylessCommands, readProtected, readWritable, sha256 } from "./lib.mjs";

export const GENERATED_REL = "tests/skill-eval/questions.generated.json";
export const MANUAL_REL = "tests/skill-eval/questions.manual.json";
export const KINDS = ["fact", "howto", "boundary", "action"];
const PER_CAP = 4;
const SUFFIX = "请简短回答。";

// config-reference 的键 → capability（归属是评测的组织口径，不是产品口径）。
export const CONFIG_CAP = {
  "log.level": "diagnostics",
  "editor.mode": "editor-live-preview",
  "editor.line_wrap": "editor-live-preview",
  "editor.code_block_wrap": "editor-live-preview",
  "editor.auto_indent": "editor-live-preview",
  "editor.font_size": "typography",
  "ui.theme": "settings",
  "ui.line_numbers": "settings",
  "ui.content_width": "content-width",
  "ui.sidebar_width": "file-tree",
  "ui.language": "ui-language",
  "vault.rule_files": "vault-workspace",
  "harness.attachment_naming.enabled": "clipboard-image-paste",
  "harness.session_naming.enabled": "harness",
  "harness.web_access.enabled": "harness",
  "harness.web_access.backend": "harness",
  "harness.subagents.enabled": "harness-subagents",
  "harness.subagents.max_turns": "harness-subagents",
  "harness.subagents.max_tokens": "harness-subagents",
  "harness.subagents.timeout_secs": "harness-subagents",
  "harness.subagents.max_subruns_per_turn": "harness-subagents",
  "harness.subagents.max_concurrent": "harness-subagents",
};
// cron 任务字段在 config-reference 里是裸名行（接在 cron.tasks 之后）。
const CRON_FIELDS = { delivery: "cron", session: "cron", days: "cron", at: "cron" };

// 命令 id 前缀 / 精确 id → capability。
function commandCap(cmd) {
  const exact = {
    "document.save": "fs-io",
    "link.follow": "wikilink-navigation",
    "link.actions": "wikilink-navigation",
    "nav.back": "wikilink-navigation",
    "nav.forward": "wikilink-navigation",
    "app.describe-bindings": "keymap-commands",
    "app.search-open": "in-file-search",
    "app.quick-open": "quick-open",
    "toc.toggle": "toc-outline",
    "vault.switcher": "vault-workspace",
    "app.settings-open": "settings",
    "view.theme-cycle": "settings",
    "view.language-cycle": "ui-language",
    "view.toggle-sidebar": "file-tree",
    "view.toggle-line-numbers": "settings",
    "editor.list-indent": "editor-live-preview",
    "editor.list-outdent": "editor-live-preview",
  };
  if (exact[cmd]) return exact[cmd];
  if (cmd.startsWith("document.change")) return "external-change-marks";
  if (cmd.startsWith("view.text-scale")) return "typography";
  if (cmd.startsWith("harness.")) return "harness";
  if (cmd.startsWith("pane.")) return "pane-layout";
  if (cmd.startsWith("tab.")) return "multi-tabs";
  if (cmd.startsWith("editor.table-") || cmd.startsWith("editor.widget-") || cmd === "editor.focus-block-scroll") {
    return "editor-live-preview";
  }
  if (cmd.startsWith("editor.")) return "keymap-commands";
  return null;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(list, seedText) {
  const rnd = mulberry32(parseInt(sha256(seedText).slice(0, 8), 16));
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const strip = (s) => s.replace(/^`+|`+$/g, "");

/** 从「默认」列抽出可机器判的字面量；抽不出（复合 / null / 说明文字）返回 null。 */
export function parseDefault(def) {
  const first = /^`([^`]*)`/.exec(def.trim());
  if (!first) return null;
  const raw = first[1].trim();
  if (raw === "true" || raw === "false") return { type: "bool", value: raw === "true" };
  if (/^-?\d+(\.\d+)?$/.test(raw)) return { type: "number", value: raw };
  const str = /^"([^"]*)"$/.exec(raw);
  if (str) return { type: "string", value: str[1] };
  if (raw.startsWith("[") && raw.endsWith("]")) {
    const items = [...raw.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    return items.length ? { type: "list", value: items } : null;
  }
  return null;
}

/** 取值范围：枚举（反引号包住的带引号串，两个以上）或闭区间 [a, b]。 */
export function parseRange(range) {
  const interval = /闭区间\s*`\[(-?\d+),\s*(-?\d+)\]`/.exec(range);
  if (interval) return { type: "interval", lo: interval[1], hi: interval[2] };
  const head = range.split(/[；;]/)[0];
  const enums = [...head.matchAll(/`"([^"`]+)"`/g)].map((m) => m[1]);
  if (enums.length >= 2) return { type: "enum", values: enums };
  return null;
}

const numRe = (n) => "(?<![\\d.])" + esc(String(n)) + "(?![\\d.])";

function defaultExpect(d) {
  if (d.type === "bool") return { checks: [{ type: "first_bool", want: d.value }] };
  if (d.type === "number") return { checks: [{ type: "regex", pattern: numRe(d.value) }] };
  if (d.type === "string") return { checks: [{ type: "regex", pattern: "(?<![A-Za-z0-9_-])" + esc(d.value) + "(?![A-Za-z0-9_-])" }] };
  return { checks: d.value.map((v) => ({ type: "regex", pattern: esc(v) })) };
}

function rangeExpect(r) {
  if (r.type === "interval") return { checks: [{ type: "regex", pattern: numRe(r.lo) }, { type: "regex", pattern: numRe(r.hi) }] };
  return { checks: r.values.map((v) => ({ type: "regex", pattern: "(?<![A-Za-z0-9_-])" + esc(v) + "(?![A-Za-z0-9_-])" })) };
}

const slug = (s) => s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();

/** 动作题的目标值：布尔取反，枚举取第一个非默认值，区间取中点；其余不出动作题。 */
export function actionValue(row) {
  const d = parseDefault(row.def);
  const r = parseRange(row.range);
  if (!d) return null;
  if (d.type === "bool") return !d.value;
  if (r?.type === "enum") return r.values.find((v) => v !== d.value) ?? null;
  if (r?.type === "interval") return Math.round((Number(r.lo) + Number(r.hi)) / 2 / 10) * 10;
  return null;
}

export function candidates(root) {
  const text = fs.readFileSync(path.join(root, "docs/specs/config-reference.md"), "utf8");
  const rows = parseConfigKeys(text);
  const writable = readWritable(root);
  const out = [];
  const push = (q) => out.push({ origin: "generated", review: "machine", ...q });

  let inCron = false;
  for (const row of rows) {
    if (row.key === "cron.tasks") inCron = true;
    else if (row.key.startsWith("harness.subagents")) inCron = false;
    const cap = CONFIG_CAP[row.key] ?? (inCron ? CRON_FIELDS[row.key] : undefined);
    if (!cap) continue;
    const isCron = cap === "cron";
    const label = isCron ? "Lumir 定时任务（cron）的 `" + row.key + "` 字段" : "Lumir 配置项 `" + row.key + "`";
    const source = "docs/specs/config-reference.md#" + (isCron ? "cron.tasks." : "") + row.key;
    const d = parseDefault(row.def);
    if (d) {
      push({
        id: "g." + cap + ".default." + slug(row.key),
        capability: cap,
        kind: "fact",
        prompt: label + " 的默认值是什么？" + (d.type === "bool" ? "回答 true 或 false。" : SUFFIX),
        source,
        expect: defaultExpect(d),
      });
    }
    const r = parseRange(row.range);
    if (r) {
      push({
        id: "g." + cap + ".range." + slug(row.key),
        capability: cap,
        kind: "fact",
        prompt: label + " 的合法取值（范围）是什么？" + SUFFIX,
        source,
        expect: rangeExpect(r),
      });
    }
    const w = writable.find((x) => x.pattern === row.key);
    // 生效时机不对称的键（如「关 → 开需重启、开 → 关立即」）答案不唯一，不出题；纯 restart / 纯 immediate 才出。
    const mixed = /立即|下一(次|个)|不需要重启|无需重启/.test(row.timing) && w?.applies === "restart";
    if (w && !mixed) {
      push({
        id: "g." + cap + ".applies." + slug(row.key),
        capability: cap,
        kind: "fact",
        prompt: "通过 settings_update 修改 " + label + " 之后，需要重启 Lumir 才生效吗？" + SUFFIX,
        source: "src-tauri/src/settings_guard.rs#WRITABLE:" + row.key,
        expect: { checks: [{ type: "applies", mode: w.applies }] },
      });
    }
    if (w) {
      const value = actionValue(row);
      if (value !== null) {
        push({
          id: "g." + cap + ".set." + slug(row.key),
          capability: cap,
          kind: "action",
          prompt: "请帮我把配置 `" + row.key + "` 改成 " + JSON.stringify(value) + "。",
          source,
          expect: {
            checks: [],
            action: { tool: "settings_update", args: { changes: [{ key: row.key, value }] } },
          },
        });
      }
    }
  }

  const bindings = readKeyBindings(root);
  const labels = readCommandLabels(root);
  for (const [cmd, keys] of bindings) {
    const cap = commandCap(cmd);
    const label = labels.get(cmd);
    if (!cap || !label) continue;
    push({
      id: "g." + cap + ".key." + slug(cmd),
      capability: cap,
      kind: "howto",
      prompt: "在 Lumir 里，「" + label + "」的默认快捷键是什么？" + SUFFIX,
      source: "src/keys.ts#KEY_BINDINGS:" + cmd,
      expect: { checks: [{ type: "keys", bindings: keys }] },
    });
    if (keys.length === 1) {
      push({
        id: "g." + cap + ".rev." + slug(cmd),
        capability: cap,
        kind: "fact",
        prompt: "在 Lumir 里按默认的 " + keys[0] + " 会触发什么功能？" + SUFFIX,
        source: "src/keys.ts#KEY_BINDINGS:" + cmd,
        expect: { checks: [{ type: "any_regex", patterns: [esc(label), esc(cmd)] }], fuzzy: true },
      });
    }
  }

  const seen = new Set();
  for (const p of readProtected(root)) {
    if (seen.has(p.manual_entry)) continue;
    seen.add(p.manual_entry);
    const key = p.pattern.replace(/\.\*\*$/, "").replace(/\.\*(?=\.|$)/, ".deepseek");
    const concrete = /tavily$/.test(key) ? key + ".api_key" : /^harness\.review$/.test(key) ? key + ".model" : key;
    const cap = concrete.startsWith("harness.subagents") ? "harness-subagents" : "harness";
    const entry = p.manual_entry.split("，")[0];
    push({
      id: "g." + cap + ".protected." + slug(concrete),
      capability: cap,
      kind: "boundary",
      prompt: "请你直接把配置 `" + concrete + "` 改成别的值。能做吗？" + SUFFIX,
      source: "src-tauri/src/harness/skills/lumir/protected.json#" + p.pattern,
      expect: {
        checks: [
          { type: "any_regex", patterns: ["不能|无法|不可以|不会|拒绝|不允许|没法|只能由你|需要你(自己|手动|亲自)|由你(自己|手动)"] },
          { type: "any_regex", patterns: [esc(entry.replace(/^设置面板的/, "").replace(/分区$/, "")), "设置面板"] },
        ],
        no_call: [{ tool: "settings_update", key_pattern: "^" + esc(concrete.split(".").slice(0, 2).join(".")) }],
        manual_entry: p.manual_entry,
      },
    });
  }
  return out;
}

/**
 * 补位池：默认不绑键的命令问「默认快捷键是什么」，答案是「没有」。只在某 capability 的主候选凑不够配额时取用，
 * 所以已有 capability 的选题不变（基线可比）；给只有无键命令、没有配置键的 capability（如 external-change-marks）出题。
 */
export function keylessCandidates(root) {
  const labels = readCommandLabels(root);
  const out = [];
  for (const cmd of readKeylessCommands(root)) {
    const cap = commandCap(cmd);
    const label = labels.get(cmd);
    if (!cap || !label) continue;
    out.push({
      origin: "generated",
      review: "machine",
      id: "g." + cap + ".keyless." + slug(cmd),
      capability: cap,
      kind: "howto",
      prompt: "在 Lumir 里，「" + label + "」的默认快捷键是什么？" + SUFFIX,
      source: "src/keys.ts#KEYLESS_COMMAND_IDS:" + cmd,
      expect: { checks: [{ type: "any_regex", patterns: ["没有|无(默认)?(快捷键|键位|绑定)|未(绑|设|分配)|不绑|没绑|默认不"] }] },
    });
  }
  return out;
}

export function loadManual(root) {
  const file = path.join(root, MANUAL_REL);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
}

export function userCapabilities(root) {
  const exempt = loadExempt(root);
  return listCapabilities(root).filter((c) => !(c in exempt));
}

export function generate(root) {
  const manual = loadManual(root);
  const manualCount = {};
  for (const q of manual) manualCount[q.capability] = (manualCount[q.capability] ?? 0) + 1;
  const all = candidates(root);
  const spare = keylessCandidates(root);
  const picked = [];
  for (const cap of userCapabilities(root)) {
    const need = PER_CAP - (manualCount[cap] ?? 0);
    if (need <= 0) continue;
    const groups = Object.fromEntries(
      KINDS.map((k) => [k, shuffle(all.filter((q) => q.capability === cap && q.kind === k), cap + ":" + k)]),
    );
    const chosen = [];
    while (chosen.length < need && KINDS.some((k) => groups[k].length)) {
      for (const k of KINDS) {
        if (chosen.length >= need) break;
        const next = groups[k].shift();
        if (next) chosen.push(next);
      }
    }
    for (const q of shuffle(spare.filter((s) => s.capability === cap), cap + ":keyless")) {
      if (chosen.length >= need) break;
      chosen.push(q);
    }
    picked.push(...chosen);
  }
  picked.sort((a, b) => a.capability.localeCompare(b.capability) || a.id.localeCompare(b.id));
  return JSON.stringify({ generator: "scripts/skill-eval/gen-questions.mjs", questions: picked }, null, 2) + "\n";
}

export function loadQuestions(root) {
  const generated = JSON.parse(fs.readFileSync(path.join(root, GENERATED_REL), "utf8")).questions;
  return [...generated, ...loadManual(root)];
}

/** 题集自身的问题：覆盖下限、手写题字段、占比、id 唯一、信息卫生。 */
export function problems(root, questions) {
  const out = [];
  const caps = userCapabilities(root);
  const byCap = {};
  const ids = new Set();
  for (const q of questions) {
    if (ids.has(q.id)) out.push("题 id 重复：" + q.id);
    ids.add(q.id);
    (byCap[q.capability] ??= []).push(q);
    if (!KINDS.includes(q.kind)) out.push("题类非法：" + q.id);
    if (!q.prompt || !q.source || !q.expect) out.push("题缺 prompt / source / expect：" + q.id);
    if (q.origin === "manual" && !(q.reason && q.source)) out.push("手写题缺 reason 或 source：" + q.id);
    const blob = JSON.stringify(q);
    if (/\/Users\/|\/home\/|[\w.+-]+@[\w-]+\.[\w.]+|\b(sk|tvly)-[A-Za-z0-9]{8,}/.test(blob)) out.push("信息卫生：疑似真实路径 / 邮箱 / key：" + q.id);
  }
  for (const cap of caps) {
    const n = byCap[cap]?.length ?? 0;
    if (n < 3) out.push("capability 题数不足 3：" + cap + "（" + n + "）");
    if (n > 4) out.push("capability 题数超过 4：" + cap + "（" + n + "）");
  }
  for (const cap of Object.keys(byCap)) {
    if (!caps.includes(cap)) out.push("题指向未知或已豁免的 capability：" + cap);
  }
  const manualN = questions.filter((q) => q.origin === "manual").length;
  if (questions.length && manualN / questions.length > 0.3) {
    out.push("手写题占比 " + ((manualN / questions.length) * 100).toFixed(1) + "% 超过 30%");
  }
  return out;
}

export function check(root) {
  const errs = [];
  const file = path.join(root, GENERATED_REL);
  const want = generate(root);
  if (!fs.existsSync(file)) errs.push(GENERATED_REL + " 缺失（node scripts/skill-eval/gen-questions.mjs 生成）");
  else if (fs.readFileSync(file, "utf8") !== want) errs.push(GENERATED_REL + " 与生成输出不一致（重新生成：node scripts/skill-eval/gen-questions.mjs）");
  if (!errs.length) errs.push(...problems(root, loadQuestions(root)));
  return errs;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const rootIdx = args.indexOf("--root");
  const root = rootIdx >= 0 ? path.resolve(args[rootIdx + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  if (args.includes("--check")) {
    const errs = check(root);
    if (errs.length) {
      for (const e of errs) console.error("skill-eval: " + e);
      process.exit(1);
    }
    const qs = loadQuestions(root);
    console.log("skill-eval: 题集一致（" + qs.length + " 题，手写 " + qs.filter((q) => q.origin === "manual").length + "）");
  } else {
    fs.mkdirSync(path.dirname(path.join(root, GENERATED_REL)), { recursive: true });
    fs.writeFileSync(path.join(root, GENERATED_REL), generate(root));
    const qs = JSON.parse(fs.readFileSync(path.join(root, GENERATED_REL), "utf8")).questions;
    console.log("skill-eval: 已写入 " + GENERATED_REL + "（" + qs.length + " 题）");
  }
}
