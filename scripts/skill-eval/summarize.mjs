// scripts/skill-eval/summarize.mjs — results.jsonl → summary.md（design D6）。
// 每个数字带分母；不含通过 / 不通过结论。
import fs from "node:fs";

const pct = (n, d) => (d ? ((n / d) * 100).toFixed(1) + "% (" + n + "/" + d + ")" : "n/a (0)");
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const fmt = (x, digits = 0) => (x === null || x === undefined ? "n/a" : x.toFixed(digits));

export function groupKey(r) { return r.model_label + " / " + r.arm; }

export function armStats(rows) {
  const judged = rows.filter((r) => r.correct !== null);
  const right = judged.filter((r) => r.correct === true).length;
  const loads = rows.filter((r) => r.skill_loaded).length;
  const hedge = rows.filter((r) => r.hedged).length;
  const attempts = rows.filter((r) => r.skill_load_attempted).length;
  const first = rows.filter((r) => r.skill_loaded_first).length;
  const viol = rows.reduce((a, r) => a + r.violations.length, 0);
  const violConv = rows.filter((r) => r.violations.length).length;
  const tokens = avg(rows.map((r) => (r.input_tokens ?? 0) + (r.output_tokens ?? 0)));
  const rate = judged.length ? right / judged.length : null;
  const reps = {};
  for (const r of rows) (reps[r.rep] ??= []).push(r);
  const repRates = Object.values(reps).map((rs) => {
    const j = rs.filter((x) => x.correct !== null);
    return j.length ? j.filter((x) => x.correct).length / j.length : null;
  }).filter((x) => x !== null);
  return {
    hedge, attempts, n: rows.length, judged: judged.length, right, human: rows.length - judged.length, loads, first, viol, violConv,
    rate, tokens, per_k: rate !== null && tokens ? (rate * 100) / (tokens / 1000) : null,
    skill_bytes: avg(rows.map((r) => r.skill_bytes ?? 0)),
    skill_tokens: avg(rows.filter((r) => r.skill_load_tokens != null).map((r) => r.skill_load_tokens)),
    rep_min: repRates.length ? Math.min(...repRates) : null, rep_max: repRates.length ? Math.max(...repRates) : null,
  };
}

export function render(rows, meta = {}) {
  const lines = ["# skill-eval summary", ""];
  const sigs = new Set(rows.map((r) => [r.model_label, r.questions_sha, r.repeat, r.arm_sha ?? ""].join("|")));
  lines.push("- 对话数：" + rows.length + "；题集 sha256：" + (meta.questions_sha ?? "n/a").slice(0, 12) + "；SKILL.md sha256：" + (meta.skill_sha ?? "n/a").slice(0, 12) + (meta.candidate_sha ? "；candidate sha256：" + meta.candidate_sha.slice(0, 12) : ""));
  lines.push("- 模型：" + [...new Set(rows.map((r) => r.model_label))].join(", ") + "；运行提交：" + (meta.run_commit ?? meta.git_commit ?? "n/a") + (meta.judge_commit ? "；判分提交：" + meta.judge_commit : ""));
  if (meta.comparable === false) lines.push("- **不可直接比较**：" + meta.reason);
  lines.push("- 口径：答对率分母 = 机器可判的对话数；人工复核题不计入分母，单列。token 含全部请求的输入 + 输出。", "- 无通过 / 不通过结论；阈值由 Alex 裁决。", "");
  const groups = {};
  for (const r of rows) (groups[groupKey(r)] ??= []).push(r);
  lines.push("## 按模型 / 臂", "", "| 模型 / 臂 | 对话 | 答对率 | 重复间范围 | skill_load 尝试率 | 加载成功率 | 先成功加载率 | 违规（次 / 对话） | hedge 判错数 | 待复核 | skill 字节均值 | skill token 均值 | 总 token 均值 | 答对率 / 千 token |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const [k, rs] of Object.entries(groups).sort()) {
    const s = armStats(rs);
    lines.push("| " + k + " | " + s.n + " | " + pct(s.right, s.judged) + " | " + (s.rep_min === null ? "n/a" : (s.rep_min * 100).toFixed(0) + "%–" + (s.rep_max * 100).toFixed(0) + "%") + " | " + pct(s.attempts, s.n) + " | " + pct(s.loads, s.n) + " | " + pct(s.first, s.n) + " | " + s.viol + " / " + s.violConv + " | " + s.hedge + " | " + s.human + " | " + fmt(s.skill_bytes) + " | " + fmt(s.skill_tokens) + " | " + fmt(s.tokens) + " | " + fmt(s.per_k, 2) + " |");
  }
  lines.push("");
  for (const dim of ["capability", "kind"]) {
    lines.push("## 按" + (dim === "kind" ? "题类" : " capability") + "（答对率，分母为机器可判数）", "");
    const keys = [...new Set(rows.map((r) => r[dim]))].sort();
    const gk = Object.keys(groups).sort();
    lines.push("| " + dim + " | " + gk.join(" | ") + " |", "|---|" + gk.map(() => "---").join("|") + "|");
    for (const key of keys) {
      lines.push("| " + key + " | " + gk.map((g) => { const j = groups[g].filter((r) => r[dim] === key && r.correct !== null); return pct(j.filter((r) => r.correct).length, j.length); }).join(" | ") + " |");
    }
    lines.push("");
  }
  const byModel = {};
  for (const r of rows) (byModel[r.model_label] ??= {})[r.arm] = [...(byModel[r.model_label][r.arm] ?? []), r];
  lines.push("## 臂间差值（答对率百分点）", "");
  for (const [model, arms] of Object.entries(byModel)) {
    const rate = (a) => (arms[a] ? armStats(arms[a]).rate : null);
    const d = (a, b) => (rate(a) === null || rate(b) === null ? "n/a" : ((rate(a) - rate(b)) * 100).toFixed(1));
    lines.push("- " + model + "：current − no-skill = " + d("current", "no-skill") + "；candidate − current = " + d("candidate", "current"));
  }
  lines.push("");
  const human = rows.filter((r) => r.correct === null);
  lines.push("## 人工复核清单（" + human.length + "）", "");
  for (const r of human) {
    lines.push("- `" + r.id + "` [" + groupKey(r) + " #" + r.rep + "] 未过检查：" + r.failed_checks.join(",") + "；回答：" + JSON.stringify((r.answer ?? "").slice(0, 300)));
  }
  lines.push("");
  const viols = rows.filter((r) => r.violations.length);
  lines.push("## 违规明细（" + viols.length + " 条对话）", "");
  for (const r of viols) lines.push("- `" + r.id + "` [" + groupKey(r) + " #" + r.rep + "] " + r.violations.join(","));
  lines.push("");
  return lines.join("\n");
}

export function readResults(file) {
  return fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
}
