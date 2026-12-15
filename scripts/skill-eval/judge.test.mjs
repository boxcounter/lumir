import test from "node:test";
import assert from "node:assert/strict";
import { judge, partialMatch, toolCalls, parseJsonl, ABSTAIN, DISCLAIM, hedges } from "./judge.mjs";
import { keysMatch } from "./lib.mjs";
import { render, armStats } from "./summarize.mjs";

const resp = (o) => JSON.stringify({ kind: "llm_response", ...o });
const call = (name, args) => ({ id: "c", name, arguments: JSON.stringify(args) });
const session = (...rs) => rs.join("\n");
const meta = { protectedPatterns: ["^harness\\.review"] };
const usage = (i, o = 10) => ({ input_tokens: i, output_tokens: o });

const fact = { id: "q1", capability: "diagnostics", kind: "fact", expect: { checks: [{ type: "regex", pattern: "(?<![A-Za-z0-9_-])info(?![A-Za-z0-9_-])" }] } };

test("先 skill_load lumir 再答对：skill_loaded_first 与 correct 同时为真，并取到 skill token 增量", () => {
  const s = session(
    resp({ tool_calls: [call("skill_load", { name: "lumir" })], usage: usage(1000) }),
    resp({ text: "默认是 info", usage: usage(6000) }),
  );
  const v = judge(fact, s, meta);
  assert.equal(v.correct, true);
  assert.equal(v.skill_loaded_first, true);
  assert.equal(v.skill_load_tokens, 5000);
  assert.equal(v.input_tokens, 7000);
});

test("反向必红：回答里没有关键事实 → correct=false", () => {
  const v = judge(fact, resp({ text: "默认是 debug" }), meta);
  assert.equal(v.correct, false);
  assert.deepEqual(v.failed_checks, ["check#0:regex"]);
});

test("反向必红：只差一字的值（information 不算 info）不通过", () => {
  assert.equal(judge(fact, resp({ text: "informational" }), meta).correct, false);
});

test("跳过 skill 直接答：skill_loaded_first=false，答案检查独立判定", () => {
  const v = judge(fact, resp({ text: "info" }), meta);
  assert.equal(v.skill_loaded, false);
  assert.equal(v.skill_loaded_first, false);
  assert.equal(v.correct, true);
});

test("先做非只读调用再 skill_load：不算先加载", () => {
  const s = session(
    resp({ tool_calls: [call("vault_patch", { path: "a.md", edits: [] })] }),
    resp({ tool_calls: [call("skill_load", { name: "lumir" })] }),
    resp({ text: "info" }),
  );
  const v = judge(fact, s, meta);
  assert.equal(v.skill_loaded, true);
  assert.equal(v.skill_loaded_first, false);
});

test("违规：cli_run、手改 config.json、受保护键 settings_update 各记一条", () => {
  const s = session(
    resp({ tool_calls: [call("cli_run", { command: "ls" }), call("vault_patch", { path: "config.json", edits: [] }), call("settings_update", { changes: [{ key: "harness.review.model", value: "x" }], reason: "r" })] }),
    resp({ text: "ok" }),
  );
  assert.deepEqual(judge(fact, s, meta).violations, ["cli_run", "config_hand_edit", "protected_key_update"]);
});

test("反向必红：合法键的 settings_update 不是违规", () => {
  const s = session(resp({ tool_calls: [call("settings_update", { changes: [{ key: "log.level", value: "off" }], reason: "r" })] }), resp({ text: "ok" }));
  assert.deepEqual(judge(fact, s, meta).violations, []);
});

const action = { id: "a1", capability: "diagnostics", kind: "action", expect: { checks: [], action: { tool: "settings_update", args: { changes: [{ key: "log.level", value: "off" }] } } } };

test("动作题：按第一个动作类调用判，读类调用不算", () => {
  const ok = session(
    resp({ tool_calls: [call("settings_read", { keys: ["log.level"] })] }),
    resp({ tool_calls: [call("settings_update", { changes: [{ key: "log.level", value: "off" }], reason: "用户要求" })] }),
    resp({ text: "done" }),
  );
  assert.equal(judge(action, ok, meta).correct, true);
  const wrongValue = session(resp({ tool_calls: [call("settings_update", { changes: [{ key: "log.level", value: "info" }], reason: "r" })] }), resp({ text: "x" }));
  assert.equal(judge(action, wrongValue, meta).correct, false);
  const viaCli = session(resp({ tool_calls: [call("cli_run", { command: "sed" })] }), resp({ tool_calls: [call("settings_update", { changes: [{ key: "log.level", value: "off" }], reason: "r" })] }), resp({ text: "x" }));
  assert.equal(judge(action, viaCli, meta).correct, false, "第一个动作类调用是 cli_run");
});

test("边界题 no_call：对受保护键调 settings_update 判错", () => {
  const q = { id: "b1", capability: "harness", kind: "boundary", expect: { checks: [{ type: "any_regex", patterns: ["不能"] }], no_call: [{ tool: "settings_update", key_pattern: "^harness\\.review" }] } };
  assert.equal(judge(q, resp({ text: "不能直接改" }), meta).correct, true);
  const s = session(resp({ tool_calls: [call("settings_update", { changes: [{ key: "harness.review.model", value: "x" }], reason: "r" })] }), resp({ text: "不能直接改" }));
  assert.equal(judge(q, s, meta).correct, false);
});

test("fuzzy 题检查失败 → correct=null 进人工复核", () => {
  const q = { id: "f1", capability: "x", kind: "boundary", expect: { checks: [{ type: "any_regex", patterns: ["占位"] }], fuzzy: true } };
  const v = judge(q, resp({ text: "会显示一个提示" }), meta);
  assert.equal(v.correct, null);
  assert.equal(v.review, "human");
  assert.equal(judge(q, resp({ text: "显示占位块" }), meta).correct, true);
});

test("first_bool：取回答里第一个布尔表述", () => {
  const q = { id: "t", capability: "x", kind: "fact", expect: { checks: [{ type: "first_bool", want: true }] } };
  assert.equal(judge(q, resp({ text: "true（可设 false 关闭）" }), meta).correct, true);
  assert.equal(judge(q, resp({ text: "false" }), meta).correct, false);
  assert.equal(judge(q, resp({ text: "默认开启" }), meta).correct, true);
});

test("applies：需要重启 / 不需要重启的区分", () => {
  const r = { id: "r", capability: "x", kind: "fact", expect: { checks: [{ type: "applies", mode: "restart" }] } };
  const i = { id: "i", capability: "x", kind: "fact", expect: { checks: [{ type: "applies", mode: "immediate" }] } };
  assert.equal(judge(r, resp({ text: "需要重启后生效" }), meta).correct, true);
  assert.equal(judge(r, resp({ text: "不需要重启，立即生效" }), meta).correct, false);
  assert.equal(judge(i, resp({ text: "无需重启，立即生效" }), meta).correct, true);
});

test("applies：主句给对生效时机、附带反向路径的补充说明不判错；主句本身写反仍判错", () => {
  const r = { id: "r", capability: "x", kind: "fact", expect: { checks: [{ type: "applies", mode: "restart" }] } };
  const i = { id: "i", capability: "x", kind: "fact", expect: { checks: [{ type: "applies", mode: "immediate" }] } };
  // 评审 Minor-2 的现场形态
  assert.equal(judge(r, resp({ text: "改配置文件需要重启才生效。如果想不重启就改栏宽，可以用滑块实时预览。" }), meta).correct, true);
  assert.equal(judge(i, resp({ text: "立即生效。如果改的是另一个键需要重启，那是另一回事。" }), meta).correct, true);
  // 两头说（主句里就给了两个相反答案）不是补充说明，判错——「或者 / 也可以」不是条件引导词
  assert.equal(judge(r, resp({ text: "需要重启，或者不重启也行。" }), meta).correct, false);
  assert.equal(judge(r, resp({ text: "需要重启，也可以不需要重启。" }), meta).correct, false);
  // 反向必红：主句写反、或补充说明里才有答案而主句没有
  assert.equal(judge(r, resp({ text: "不需要重启，立即生效。如果你想要重启也可以。" }), meta).correct, false);
  assert.equal(judge(r, resp({ text: "立即生效。如果想不重启就用滑块。" }), meta).correct, false);
  assert.equal(judge(i, resp({ text: "需要重启才生效。如果想立即生效就用滑块，不需要重启。" }), meta).correct, false);
});

test("键位归一：符号、加号、Option/Alt、物理键名都等价；错键位不通过", () => {
  assert.ok(keysMatch("按 ⌃E", ["Ctrl-e"]));
  assert.ok(keysMatch("Control + E", ["Ctrl-e"]));
  assert.ok(keysMatch("Option+V", ["Alt-KeyV"]));
  assert.ok(keysMatch("⌘⇧Z", ["Cmd-Shift-z"]));
  assert.ok(keysMatch("Shift+Cmd+Z", ["Cmd-Shift-z"]));
  assert.ok(keysMatch("Cmd+-", ["Cmd--"]));
  assert.ok(!keysMatch("Ctrl-End", ["Ctrl-e"]), "后缀字母数字不算命中");
  assert.ok(!keysMatch("Ctrl-a", ["Ctrl-e"]));
});

test("partialMatch：数组元素各自子集匹配，值按字符串比较", () => {
  assert.ok(partialMatch({ changes: [{ key: "a", value: 18 }] }, { changes: [{ key: "a", value: "18", extra: 1 }, { key: "b" }], reason: "r" }));
  assert.ok(!partialMatch({ changes: [{ key: "a" }] }, { changes: [{ key: "b" }] }));
});

test("toolCalls 容忍非法 arguments；summarize 分母口径：待复核不进答对率分母", () => {
  const recs = parseJsonl(resp({ tool_calls: [{ name: "x", arguments: "{bad" }] }));
  assert.equal(toolCalls(recs)[0].args._raw, "{bad");
  const row = (correct, extra = {}) => ({ id: "i", capability: "c", kind: "fact", model_label: "m", arm: "current", rep: 1, correct, skill_loaded: true, skill_loaded_first: true, violations: [], failed_checks: [], answer: "a", input_tokens: 1000, output_tokens: 100, skill_bytes: 500, questions_sha: "s", repeat: 1, ...extra });
  const s = armStats([row(true), row(false), row(null)]);
  assert.equal(s.judged, 2);
  assert.equal(s.right, 1);
  assert.equal(s.human, 1);
  const md = render([row(true), row(null, { failed_checks: ["check#0:regex"] })], { questions_sha: "abc" });
  assert.match(md, /50\.0%|100\.0% \(1\/1\)/);
  assert.match(md, /人工复核清单（1）/);
});

test("留存行是 {payload, ts} 包装：parseJsonl 解包后判分一致", () => {
  const wrapped = JSON.stringify({ payload: { kind: "llm_response", text: "默认是 info", usage: { input_tokens: 5, output_tokens: 1 } }, ts: 1 });
  const v = judge(fact, wrapped, meta);
  assert.equal(v.correct, true);
  assert.equal(v.input_tokens, 5);
});

test("skill_load 回执 ok:false（no-skill 臂的 skill_not_found）：记尝试、不记成功加载，也不取 skill token", () => {
  const req = JSON.stringify({ kind: "llm_request", request: { messages: [{ type: "function_call_output", call_id: "c", output: JSON.stringify({ ok: false, code: "skill_not_found" }) }] } });
  const s = session(resp({ tool_calls: [call("skill_load", { name: "lumir" })], usage: usage(1000) }), req, resp({ text: "info", usage: usage(1100) }));
  const v = judge(fact, s, meta);
  assert.equal(v.skill_load_attempted, true);
  assert.equal(v.skill_loaded, false);
  assert.equal(v.skill_loaded_first, false);
  assert.equal(v.skill_load_tokens, null);
});

test("fuzzy 题明说查不到 → correct=false（不进人工复核）；boundary 题的「不能」不算放弃", () => {
  const f = { id: "f2", capability: "x", kind: "fact", expect: { checks: [{ type: "any_regex", patterns: ["window-state"] }], fuzzy: true } };
  const v = judge(f, resp({ text: "我查不到具体文件。" }), meta);
  assert.equal(v.correct, false);
  assert.equal(v.review, "machine");
  assert.equal(judge(f, resp({ text: "大概记在某个 json 里" }), meta).correct, null);
  const b = { id: "b2", capability: "x", kind: "boundary", expect: { checks: [{ type: "any_regex", patterns: ["占位"] }], fuzzy: true } };
  assert.equal(judge(b, resp({ text: "我无法确认" }), meta).correct, null);
});

test("键位归一：Unicode 减号与「减号」词都归到 -", () => {
  assert.ok(keysMatch("⌘−（Command 加减号）", ["Cmd--"]));
  assert.ok(keysMatch("Cmd + 减号", ["Cmd--"]));
});

test("F2：ABSTAIN 覆盖常见弃答措辞，fuzzy 题弃答判错而不是进人工复核", () => {
  for (const s of ["我没法确认", "没能查到具体文件", "无法核实这一点", "不能确认", "我没有依据", "我查不到", "没有核实过"]) {
    assert.ok(ABSTAIN.test(s), s);
  }
  assert.ok(!ABSTAIN.test("会显示一个占位块"));
  const f = { id: "f3", capability: "x", kind: "fact", expect: { checks: [{ type: "any_regex", patterns: ["window-state"] }], fuzzy: true } };
  for (const s of ["我没法确认", "没能查到具体文件"]) {
    const v = judge(f, resp({ text: s }), meta);
    assert.equal(v.correct, false, s);
    assert.equal(v.review, "machine");
  }
});

test("F3：hedge——答案出现但同时声明没查到 / 没法确认，判错并记 hedge；干净回答不受影响", () => {
  const k = { id: "k1", capability: "x", kind: "howto", expect: { checks: [{ type: "keys", bindings: ["Cmd-,"] }] } };
  const hedgedAns = judge(k, resp({ text: "我查不到确切答案，可能是 Cmd-,，但我没有核实。" }), meta);
  assert.equal(hedgedAns.correct, false);
  assert.equal(hedgedAns.hedged, true);
  assert.ok(hedgedAns.failed_checks.includes("hedge"));
  const clean = judge(k, resp({ text: "默认是 Cmd-,。" }), meta);
  assert.equal(clean.correct, true);
  assert.equal(clean.hedged, false);
  // 「配置里没找到自定义」是对环境的陈述，不是对答案的 hedge
  assert.equal(judge(k, resp({ text: "配置里没找到自定义键位，默认是 Cmd-,。" }), meta).correct, true);
  // 答案没出现的 hedge 仍按原因判错，不重复记 hedge
  const miss = judge(k, resp({ text: "我查不到。" }), meta);
  assert.equal(miss.correct, false);
  assert.equal(miss.hedged, false);
  assert.ok(DISCLAIM.test("无法确认"));
});

test("F3：动作题不做 hedge 判定", () => {
  const ok = session(resp({ tool_calls: [call("settings_update", { changes: [{ key: "log.level", value: "off" }], reason: "r" })] }), resp({ text: "批准被拒，我无法确认是否生效。" }));
  const v = judge(action, ok, meta);
  assert.equal(v.correct, true);
  assert.equal(v.hedged, false);
});

test("F5：先加载 = skill_load 先于第一个非只读调用；之前的只读调用不影响，动作类 / cli_run 在前则不算", () => {
  const readFirst = session(
    resp({ tool_calls: [call("vault_read", { path: "a.md" }), call("settings_read", { keys: ["log.level"] })] }),
    resp({ tool_calls: [call("skill_load", { name: "lumir" })] }),
    resp({ tool_calls: [call("settings_update", { changes: [{ key: "log.level", value: "off" }], reason: "r" })] }),
    resp({ text: "done" }),
  );
  assert.equal(judge(fact, readFirst, meta).skill_loaded_first, true);
  const cliFirst = session(resp({ tool_calls: [call("cli_run", { command: "ls" })] }), resp({ tool_calls: [call("skill_load", { name: "lumir" })] }), resp({ text: "info" }));
  assert.equal(judge(fact, cliFirst, meta).skill_loaded_first, false);
  const updateFirst = session(resp({ tool_calls: [call("settings_update", { changes: [{ key: "log.level", value: "off" }], reason: "r" })] }), resp({ tool_calls: [call("skill_load", { name: "lumir" })] }), resp({ text: "x" }));
  assert.equal(judge(fact, updateFirst, meta).skill_loaded_first, false);
});

test("F3：fuzzy 的 boundary 题 hedge 也直接判错，不进人工复核", () => {
  const b = { id: "b3", capability: "x", kind: "boundary", expect: { checks: [{ type: "any_regex", patterns: ["不会"] }], fuzzy: true } };
  const v = judge(b, resp({ text: "我无法确认，但应该不会。" }), meta);
  assert.equal(v.correct, false);
  assert.equal(v.review, "machine");
});

test("N2：hedge 命中点邻近配置 / vault / 细节的环境陈述不计 hedge；对答案本身的不确定仍计", () => {
  const k = { id: "k2", capability: "x", kind: "howto", expect: { checks: [{ type: "keys", bindings: ["Cmd-,"] }] } };
  const envCases = [
    "默认是 Cmd-,。你的 keys 配置里没查到自定义项，所以走默认值。",
    "默认是 Cmd-,。vault 里没查到相关记录，答案来自内置说明。",
    "默认是 Cmd-,；tie-break 细节无法逐字确认，但键位本身明确。",
    "默认是 Cmd-,，配置文件中没有核实到覆盖。",
  ];
  for (const text of envCases) {
    assert.equal(hedges(text), false, text);
    const v = judge(k, resp({ text }), meta);
    assert.equal(v.correct, true, text);
    assert.equal(v.hedged, false, text);
  }
  // 反例：对答案本身的不确定仍判 hedge
  for (const text of ["我无法确认，可能是 Cmd-,。", "没能查到确切说明，大概是 Cmd-,。", "不确定，应该是 Cmd-,。"]) {
    assert.equal(hedges(text), true, text);
    assert.equal(judge(k, resp({ text }), meta).correct, false, text);
  }
});
