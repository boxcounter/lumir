import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { check, generate, loadQuestions, parseDefault, parseRange, problems, actionValue } from "./gen-questions.mjs";
import { readCommandLabels, readKeyBindings, readKeylessCommands, readWritable } from "./lib.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("入库题集与生成输出逐字一致，且两次生成确定性相同", () => {
  assert.deepEqual(check(repo), []);
  assert.equal(generate(repo), generate(repo));
});

test("覆盖：每个未豁免 capability 3–4 题，手写占比 ≤ 30%，四类都出现", () => {
  const qs = loadQuestions(repo);
  assert.deepEqual(problems(repo, qs), []);
  for (const kind of ["fact", "howto", "boundary", "action"]) assert.ok(qs.some((q) => q.kind === kind), kind);
});

test("反向必红：删掉某 capability 的题 → 覆盖断言报红", () => {
  const qs = loadQuestions(repo).filter((q) => q.capability !== "cron");
  assert.ok(problems(repo, qs).some((p) => p.includes("cron")));
});

test("反向必红：手写题缺 reason、手写占比超限、真实路径 / 邮箱 / key 形态都报红", () => {
  const qs = loadQuestions(repo);
  const noReason = qs.map((q) => (q.id === "m.app-window.1" ? { ...q, reason: undefined } : q));
  assert.ok(problems(repo, noReason).some((p) => p.includes("缺 reason")));
  const flip = qs.map((q) => ({ ...q, origin: "manual", reason: "x" }));
  assert.ok(problems(repo, flip).some((p) => p.includes("占比")));
  for (const dirty of ["/Users/someone/x", "a.b@example.com", "sk-abcdefgh12345"]) {
    const bad = qs.map((q, i) => (i === 0 ? { ...q, prompt: q.prompt + dirty } : q));
    assert.ok(problems(repo, bad).some((p) => p.includes("信息卫生")), dirty);
  }
});

test("反向必红：真源变动而题集未重生成 → --check 报红", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skill-eval-"));
  for (const rel of ["docs/specs/config-reference.md", "src/keys.ts", "src/command-meta.ts", "src/copy-data.ts", "src-tauri/src/settings_guard.rs", "src-tauri/src/harness/skills/lumir/protected.json", "scripts/lumir-skill-exempt.json", "tests/skill-eval/questions.manual.json", "tests/skill-eval/questions.generated.json"]) {
    fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
    fs.copyFileSync(path.join(repo, rel), path.join(tmp, rel));
  }
  fs.cpSync(path.join(repo, "openspec/specs"), path.join(tmp, "openspec/specs"), { recursive: true });
  assert.deepEqual(check(tmp), []);
  const ref = path.join(tmp, "docs/specs/config-reference.md");
  fs.writeFileSync(ref, fs.readFileSync(ref, "utf8").replace("| `log.level` | string 枚举 | `\"info\"` |", "| `log.level` | string 枚举 | `\"warn\"` |"));
  assert.ok(check(tmp).length > 0);
});

test("解析器：默认值 / 取值范围 / 动作目标值", () => {
  assert.deepEqual(parseDefault("`15`"), { type: "number", value: "15" });
  assert.deepEqual(parseDefault("`\"md\"`"), { type: "string", value: "md" });
  assert.deepEqual(parseDefault("`true`"), { type: "bool", value: true });
  assert.equal(parseDefault("`null`（沿用基线）"), null);
  assert.deepEqual(parseRange("`\"md\"` | `\"code\"`；其它"), { type: "enum", values: ["md", "code"] });
  assert.deepEqual(parseRange("闭区间 `[12, 32]`，区间外回落"), { type: "interval", lo: "12", hi: "32" });
  assert.equal(actionValue({ def: "`true`", range: "`true` / `false`" }), false);
  assert.equal(actionValue({ def: "`\"light\"`", range: "`\"light\"` | `\"dark\"`" }), "dark");
});

test("真源读取：键位表含已知条目，标签与可写表非空", () => {
  assert.deepEqual(readKeyBindings(repo).get("editor.line-end"), ["Ctrl-e"]);
  assert.ok(readCommandLabels(repo).get("editor.select-all"));
  assert.ok(readWritable(repo).some((w) => w.pattern === "log.level"));
});

test("补位池：无键命令只在主候选凑不够时补位，已有 capability 的选题不变", () => {
  const qs = JSON.parse(generate(repo)).questions;
  const ecm = qs.filter((q) => q.capability === "external-change-marks");
  assert.ok(ecm.length >= 3, "external-change-marks 有 3 题以上");
  assert.ok(ecm.every((q) => q.id.includes(".keyless.")));
  // 反向：multi-tabs / settings 也有无键命令（tab.toggle-pin / view.toggle-line-numbers），主候选够配额，MUST NOT 混入补位题。
  assert.ok(readKeylessCommands(repo).includes("tab.toggle-pin"));
  assert.ok(!qs.some((q) => q.id.includes(".keyless.") && q.capability !== "external-change-marks"));
});
