#!/usr/bin/env node
// scripts/skill-eval/eval.mjs — 评测编排（change add-lumir-skill-eval，design D2 / D6）。
//
//   node scripts/skill-eval/eval.mjs new-dir                       打印一个未被占用的 .local/evals/<date>[-n]/ 目录并创建
//   node scripts/skill-eval/eval.mjs run --source <config.json> --label <模型标签> --out <目录>
//        [--provider <id>] [--arms no-skill,current,candidate] [--candidate <SKILL.md 路径 或 skill 目录>]
//        [--repeat 3] [--threads 4] [--limit N] [--ids a,b]
//        把 --source 只读复制成临时副本（去掉 cron.tasks、last_vault 指向合成 vault），经环境变量交给运行器，
//        跑完删除副本；随后自动判分 + 汇总。--source 必须显式给，没有默认路径。
//   node scripts/skill-eval/eval.mjs judge --out <目录>            只重判 + 重汇总（不烧 token）
//
// 不打印、不落盘任何 api_key；不写 --source 原件。

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadQuestions, GENERATED_REL, MANUAL_REL } from "./gen-questions.mjs";
import { judge } from "./judge.mjs";
import { readProtected, sha256 } from "./lib.mjs";
import { readResults, render } from "./summarize.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MAIN_LOCAL = process.env.LUMIR_EVAL_LOCAL_ROOT ?? path.join(root, ".local");

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) out[argv[i].slice(2)] = argv[++i];
    else out._.push(argv[i]);
  }
  return out;
}

export function newRunDir(base = path.join(MAIN_LOCAL, "evals"), date = new Date().toISOString().slice(0, 10)) {
  fs.mkdirSync(base, { recursive: true });
  for (let n = 1; ; n++) {
    const dir = path.join(base, n === 1 ? date : date + "-" + n);
    try {
      fs.mkdirSync(dir);
      return dir;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
}

/** 真实 config 的只读副本：去掉 cron.tasks、last_vault 指向合成 vault。返回副本路径。 */
export function prepareConfigCopy(source, dest, syntheticVault, provider) {
  const cfg = JSON.parse(fs.readFileSync(source, "utf8"));
  if (cfg.cron) cfg.cron.tasks = [];
  // 最小暴露：只留本次要用的 provider（缺省 = 会话 provider），其余 provider 与 tavily 的 key 不进副本。
  const keep = provider ?? cfg.harness?.provider;
  if (cfg.harness?.providers) {
    if (!(keep in cfg.harness.providers)) throw new Error("配置里没有 provider：" + keep);
    cfg.harness.providers = { [keep]: cfg.harness.providers[keep] };
    cfg.harness.provider = keep;
  }
  if (cfg.harness?.web_access?.tavily) delete cfg.harness.web_access.tavily;
  for (const sec of ["review", "session_naming", "attachment_naming"]) {
    if (cfg.harness?.[sec]) cfg.harness[sec] = {};
  }
  cfg.last_vault = syntheticVault;
  fs.writeFileSync(dest, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  return dest;
}

/** protected.json 的点分 glob → 锚定正则源：`**` 跨段，`*` 单段。 */
export function globToRegex(pattern) {
  const escape = (s) => s.replace(/[.+?^${}()|[\]\\]/g, (c) => "\\" + c);
  const body = pattern
    .split("**")
    .map((part) => part.split("*").map(escape).join("[^.]+"))
    .join(".+");
  return "^" + body + "$";
}

export function judgeAll(out) {
  const questions = new Map(loadQuestions(root).map((q) => [q.id, q]));
  const protectedPatterns = readProtected(root).map((p) => globToRegex(p.pattern));
  const qsha = sha256(fs.readFileSync(path.join(root, GENERATED_REL), "utf8") + fs.readFileSync(path.join(root, MANUAL_REL), "utf8"));
  const rawFile = path.join(out, "results.raw.jsonl");
  const raws = fs.existsSync(rawFile) ? readResults(rawFile) : [];
  const latest = new Map();
  for (const r of raws) latest.set([r.model_label, r.arm, r.id, r.rep].join("|"), r);
  const rows = [];
  let errors = 0;
  for (const raw of latest.values()) {
    if (raw.error || (raw.error_codes ?? []).length || !raw.session) { errors++; continue; }
    const q = questions.get(raw.id);
    if (!q) continue;
    const text = fs.readFileSync(path.join(out, raw.session), "utf8");
    rows.push({ ...raw, ...judge(q, text, { protectedPatterns }), questions_sha: qsha });
  }
  rows.sort((a, b) => [a.model_label, a.arm, a.id, a.rep].join("|").localeCompare([b.model_label, b.arm, b.id, b.rep].join("|")));
  fs.writeFileSync(path.join(out, "results.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
  // 目录口径（change reorg-lumir-skill）：SKILL.md + references/* 整体摘要，与 candidateSha 同一实现。
  const skillSha = candidateSha(path.join(root, "src-tauri/src/harness/skills/lumir"));
  const metaFile = path.join(out, "meta.json");
  const prev = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, "utf8")) : {};
  const meta = nextMeta(prev, { questionsSha: qsha, skillSha, errors, head: gitHead() });
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + "\n");
  fs.writeFileSync(path.join(out, "summary.md"), render(rows, meta) + (errors ? "\n> 另有 " + errors + " 次对话运行出错（provider 错误 / 无会话），未计入上表；原始记录见 results.raw.jsonl。\n" : ""));
  return { rows: rows.length, errors };
}

/**
 * 判分后的 meta：run_commit = 运行当时的提交，首写后不变（prev.run_commit ?? prev.git_commit ?? HEAD；旧版 meta 只有 git_commit，
 * 它在首次运行时写入、之后的重判会覆盖，所以旧值只在「从未被重判覆盖」时才可信，存档目录由人工核实后补 run_commit）；
 * judge_commit = 最近一次判分时的提交，每次更新。skill_sha 同样首写后不变（change reorg-lumir-skill）。
 */
export function nextMeta(prev, { questionsSha, skillSha, errors, head }) {
  const { git_commit: legacyCommit, ...rest } = prev;
  return {
    ...rest,
    questions_sha: questionsSha,
    skill_sha: prev.skill_sha ?? skillSha,
    skill_sha_scope: prev.skill_sha_scope ?? (prev.skill_sha ? "SKILL.md" : "dir"),
    run_commit: prev.run_commit ?? legacyCommit ?? head,
    judge_commit: head,
    errored_conversations: errors,
  };
}

/** candidate 是文件时取文件 sha；是目录时取「相对路径 + 内容」按路径排序后的整体 sha。 */
export function candidateSha(p) {
  if (!fs.statSync(p).isDirectory()) return sha256(fs.readFileSync(p, "utf8"));
  const files = [];
  const walk = (dir, rel) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + "/" + ent.name : ent.name;
      if (ent.isDirectory()) walk(path.join(dir, ent.name), r);
      else files.push(r);
    }
  };
  walk(p, "");
  return sha256(files.sort().map((r) => r + "\0" + fs.readFileSync(path.join(p, r), "utf8")).join("\0\0"));
}

function gitHead() {
  const r = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "unknown";
}

function run(args) {
  for (const k of ["source", "label", "out"]) if (!args[k]) throw new Error("缺少 --" + k);
  const out = path.resolve(args.out);
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lumir-skill-eval-cfg-"));
  try {
    const copy = prepareConfigCopy(path.resolve(args.source), path.join(tmp, "config.json"), path.join(tmp, "vault"), args.provider);
    const env = {
      ...process.env,
      LUMIR_SKILL_EVAL_CONFIG: copy,
      LUMIR_SKILL_EVAL_OUT: out,
      LUMIR_SKILL_EVAL_MODEL_LABEL: args.label,
      LUMIR_SKILL_EVAL_CONFIG_CONSUME: "1",
    };
    const map = { provider: "PROVIDER", arms: "ARMS", candidate: "CANDIDATE", repeat: "REPEAT", threads: "THREADS", limit: "LIMIT", ids: "IDS" };
    for (const [k, v] of Object.entries(map)) if (args[k]) env["LUMIR_SKILL_EVAL_" + v] = args[k];
    if (args.candidate) {
      const meta = path.join(out, "meta.json");
      const prev = fs.existsSync(meta) ? JSON.parse(fs.readFileSync(meta, "utf8")) : {};
      fs.writeFileSync(meta, JSON.stringify({ ...prev, candidate_sha: candidateSha(args.candidate) }, null, 2) + "\n");
    }
    const r = spawnSync("cargo", ["test", "--features", "skill-eval", "--test", "skill_eval", "--", "--ignored", "--nocapture", "real_provider_eval"], {
      cwd: path.join(root, "src-tauri"), env, stdio: "inherit",
    });
    if (r.status !== 0) throw new Error("运行器退出码 " + r.status);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return judgeAll(out);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (cmd === "new-dir") console.log(newRunDir());
  else if (cmd === "run") console.log(JSON.stringify(run(args)));
  else if (cmd === "judge") console.log(JSON.stringify(judgeAll(path.resolve(args.out))));
  else {
    console.error("用法：见文件头注释");
    process.exit(2);
  }
}
