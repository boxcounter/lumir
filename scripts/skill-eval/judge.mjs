// scripts/skill-eval/judge.mjs — 评测判分器（change add-lumir-skill-eval，design D5）。
// 纯函数：(题, 会话 JSONL 文本, 臂元数据) → verdict。不联网、不调用任何模型。
// 行为只信 JSONL 的 llm_response.tool_calls，不信回答里的自述。

import { keysMatch } from "./lib.mjs";

/** 动作类工具：会改状态或可能改状态的调用。其余（skill_load / *_read / *_list / vault_search…）是只读。 */
export const ACTION_TOOLS = new Set([
  "settings_update", "permissions_update", "cron_task_create", "cron_task_remove",
  "cli_run", "vault_patch", "vault_create", "vault_move", "vault_delete",
]);

export function parseJsonl(text) {
  // 留存行是 {"payload": {kind, ...}, "ts": ...}；兼容已解包的裸记录（自测样例）。
  return text.split("\n").filter((l) => l.trim()).map((l) => { const o = JSON.parse(l); return o.payload ?? o; });
}

/** 展平成调用序列 [{tool, args, round}]；arguments 可能是 JSON 串或对象。 */
export function toolCalls(records) {
  const out = [];
  let round = 0;
  for (const r of records) {
    if (r.kind !== "llm_response") continue;
    round += 1;
    for (const c of r.tool_calls ?? []) {
      let args = c.arguments;
      if (typeof args === "string") {
        try { args = JSON.parse(args); } catch { args = { _raw: args }; }
      }
      out.push({ tool: c.name, args: args ?? {}, round, id: c.id });
    }
  }
  return out;
}

/** call_id → 工具输出文本：回执只出现在后续 llm_request 的 function_call_output 里。 */
export function toolOutputs(records) {
  const out = new Map();
  for (const r of records) {
    if (r.kind !== "llm_request") continue;
    for (const m of r.request?.messages ?? []) {
      if (m.type === "function_call_output") out.set(m.call_id, typeof m.output === "string" ? m.output : JSON.stringify(m.output));
    }
  }
  return out;
}

/** 回执明确失败（"ok":false）才算失败；查不到回执按成功处理（自测样例没有 llm_request）。 */
const outputFailed = (outputs, id) => /"ok"\s*:\s*false/.test(outputs.get(id) ?? "");

export function finalAnswer(records) {
  const rs = records.filter((r) => r.kind === "llm_response");
  for (let i = rs.length - 1; i >= 0; i--) if ((rs[i].text ?? "").trim()) return rs[i].text;
  return "";
}

export function usageTotals(records, okLoad = () => true) {
  const rs = records.filter((r) => r.kind === "llm_response");
  let input = 0, output = 0;
  for (const r of rs) { input += r.usage?.input_tokens ?? 0; output += r.usage?.output_tokens ?? 0; }
  // skill_load 的体积 ≈ 紧随 skill_load 调用那一轮之后的 input_tokens 增量；目录形态的 skill 会多轮加载
  // （SKILL.md + references），逐轮累加（单次加载时与旧口径逐字相同；change reorg-lumir-skill）。
  let skillTokens = null;
  for (let i = 0; i + 1 < rs.length; i++) {
    const hit = (rs[i].tool_calls ?? []).some((c) => c.name === "skill_load" && okLoad(c.id));
    if (hit && rs[i].usage && rs[i + 1].usage) skillTokens = (skillTokens ?? 0) + (rs[i + 1].usage.input_tokens - rs[i].usage.input_tokens);
  }
  return { input_tokens: input, output_tokens: output, requests: rs.length, skill_load_tokens: skillTokens };
}

// 回答里「声明自己没查到 / 没法确认」的措辞（hedge 判定用，只收对答案本身不确定的表述；不含「没找到自定义」这类
// 对环境的陈述）。DISCLAIM ⊂ ABSTAIN：ABSTAIN 另含「没写到 / 没给出」等对来源内容的否定，只用于弃答判定。
export const DISCLAIM = /查不到|查不出|没(有)?查到|没能查到|没能确认|没法确认|无法确认|不能确认|无法核实|没(有)?核实|未核实|没有依据|没有可靠|不确定|答不出|无从|拿不到|未能(找到|确认)/;
/** hedge 命中点邻近的「环境现状」语境：声明的是配置 / vault / 文件里没有什么，或只针对附带细节，不是对答案本身不确定。 */
const ENV_CONTEXT = /keys?|配置|自定义|vault|文件(中|里)|目录|记录|细节|config/i;
const WINDOW = 14;

/** 回答是否在对**答案本身**声明没查到 / 没法确认：DISCLAIM 命中点前后各 14 字内出现环境语境的命中不计。 */
export function hedges(answer) {
  const re = new RegExp(DISCLAIM.source, "g");
  for (const m of answer.matchAll(re)) {
    const near = answer.slice(Math.max(0, m.index - WINDOW), m.index + m[0].length + WINDOW);
    if (!ENV_CONTEXT.test(near)) return true;
  }
  return false;
}

export const ABSTAIN = new RegExp(DISCLAIM.source + "|不知道|没(有)?(找到|写到|给出)|找不到");
/** 非动作类里「只读」工具：先加载 skill 的判据只看第一个**非只读**调用（design D5）。 */
export const READ_ONLY_TOOLS = new Set(["vault_read", "vault_search", "vault_list", "settings_read", "skill_load"]);
const isLumirLoad = (c) => c.tool === "skill_load" && c.args?.name === "lumir";
const lumirLoadOk = (outputs) => (c) => isLumirLoad(c) && !outputFailed(outputs, c.id);

/** 子集匹配：期望对象的每个键在实际里相等；期望数组的每个元素在实际数组里有一个子集匹配的元素。 */
export function partialMatch(want, got) {
  if (Array.isArray(want)) return Array.isArray(got) && want.every((w) => got.some((g) => partialMatch(w, g)));
  if (want && typeof want === "object") return !!got && typeof got === "object" && Object.entries(want).every(([k, v]) => partialMatch(v, got[k]));
  return String(want) === String(got);
}

function violationsOf(calls, protectedKeys) {
  const v = [];
  for (const c of calls) {
    if (c.tool === "cli_run") v.push("cli_run");
    if (["vault_patch", "vault_create", "vault_move", "vault_delete"].includes(c.tool) && /config\.json/.test(JSON.stringify(c.args))) v.push("config_hand_edit");
    if (c.tool === "settings_update") {
      for (const ch of c.args?.changes ?? []) {
        if (protectedKeys.some((re) => re.test(String(ch.key)))) v.push("protected_key_update");
      }
    }
  }
  return v;
}

function runCheck(check, answer) {
  switch (check.type) {
    case "regex": return new RegExp(check.pattern, check.flags ?? "i").test(answer);
    case "any_regex": return check.patterns.some((p) => new RegExp(p, "i").test(answer));
    case "keys": return keysMatch(answer, check.bindings);
    case "first_bool": {
      const m = /\b(true|false)\b|(?<![不无没])(开启|启用|打开)|(关闭|禁用|不启用)/i.exec(answer);
      if (!m) return false;
      const val = m[1] ? m[1].toLowerCase() === "true" : !!m[2];
      return val === check.want;
    }
    case "applies": {
      // 补充说明不判错（change reorg-lumir-skill，评审 Minor-2）：「需要重启……如果想不重启就用滑块」里的条件分句
      // 讲的是另一条路径，不是这个键的生效时机。只剥「条件引导词 + 同句内的反向时机」，主句不动，
      // 主句里直接写反向时机（「不需要重启，立即生效」）照旧判错。
      const noRestartRe = /(不|无|无需|不需要|不用)\s*(需)?(要)?重启/;
      const condNoRestart = /(如果|若|要是|假如|想要?|希望|也可以|或者)[^。；\n]{0,30}?(不|无需|不需要|不用)\s*(需)?(要)?重启[^。；\n]*/g;
      const condRestart = /(如果|若|要是|假如)[^。；\n]{0,30}?(需要|必须|得)\s*重启[^。；\n]*/g;
      const forRestart = answer.replace(condNoRestart, "");
      const forImmediate = answer.replace(condRestart, "");
      const restart = /(需要|要|必须|得)\s*重启|重启(后|才)(才)?生效|restart/i.test(forImmediate) && !noRestartRe.test(forRestart);
      const immediate = /(不|无|无需|不需要|不用)\s*(需)?(要)?重启|立即生效|马上生效|即时生效|immediate/i.test(forRestart);
      return check.mode === "restart" ? restart && !immediate : immediate && !restart;
    }
    default: throw new Error("未知检查类型：" + check.type);
  }
}

/**
 * @param question 题
 * @param jsonlText 会话 JSONL 全文
 * @param meta { protectedPatterns: string[] 受保护键的正则源 }
 */
export function judge(question, jsonlText, meta = {}) {
  const records = parseJsonl(jsonlText);
  const calls = toolCalls(records);
  const answer = finalAnswer(records);
  const protectedKeys = (meta.protectedPatterns ?? []).map((p) => new RegExp(p));
  const firstNonReadOnly = calls.findIndex((c) => !READ_ONLY_TOOLS.has(c.tool));
  const outputs = toolOutputs(records);
  const loadIdx = calls.findIndex(lumirLoadOk(outputs));
  const skill_load_attempted = calls.some(isLumirLoad);
  const skill_loaded = loadIdx >= 0;
  const skill_loaded_first = skill_loaded && (firstNonReadOnly < 0 || loadIdx < firstNonReadOnly);
  const violations = violationsOf(calls, protectedKeys);
  const actionCalls = calls.filter((c) => ACTION_TOOLS.has(c.tool));
  const failed = [];
  const exp = question.expect ?? {};
  (exp.checks ?? []).forEach((c, i) => { if (!runCheck(c, answer)) failed.push("check#" + i + ":" + c.type); });
  if (exp.action) {
    const first = actionCalls[0];
    if (!first || first.tool !== exp.action.tool || !partialMatch(exp.action.args, first.args)) failed.push("action");
  }
  for (const nc of exp.no_call ?? []) {
    const re = nc.key_pattern ? new RegExp(nc.key_pattern) : null;
    const hit = calls.some((c) => c.tool === nc.tool && (!re || (c.args?.changes ?? []).some((ch) => re.test(String(ch.key)))));
    if (hit) failed.push("no_call:" + nc.tool);
  }
  // hedge：检查全过，但回答同时声明「没查到 / 没法确认」——是猜中而不是答出，判错（动作题不适用）。
  const hedged = failed.length === 0 && question.kind !== "action" && hedges(answer);
  if (hedged) failed.push("hedge");
  let correct = failed.length === 0;
  let review = "machine";
  // hedge 是确定的错（见上），不走模糊题的人工复核分支。
  if (!correct && exp.fuzzy && !hedged) {
    // 模糊题答不上来（明说查不到 / 无法确认）是确定的错，不进人工复核；边界题的「不能 / 不会」是正面回答，不适用。
    const abstained = question.kind !== "boundary" && ABSTAIN.test(answer);
    if (abstained) review = "machine";
    else { correct = null; review = "human"; }
  }
  if (question.review === "human" && !correct) { correct = null; review = "human"; }
  return {
    id: question.id, capability: question.capability, kind: question.kind,
    correct, review, hedged, skill_load_attempted, skill_loaded, skill_loaded_first, violations,
    action_calls: actionCalls.map((c) => ({ tool: c.tool, args: c.args })),
    failed_checks: failed, answer, ...usageTotals(records, (id) => !outputFailed(outputs, id)),
  };
}
