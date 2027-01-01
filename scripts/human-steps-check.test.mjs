// scripts/human-steps-check.test.mjs —— 人工步骤门禁的判据自测（change add-preflight-human-steps-jan01）。
// 跑法：node --test scripts/human-steps-check.test.mjs（经 scripts/docs-check.sh 进 quick 与 docs CI）。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { checkHumanSteps, report, scanChanges, triggeringTasks } from "./human-steps-check.mjs";

const md = (...lines) => lines.join("\n");

test("判据：关键词、run.mjs 不带 --check/--list、LUMIR_ACCEPTANCE_BUNDLE、tauri dev 都算", () => {
  const cases = [
    "- [ ] 5.3 真机：公式文档渲染",
    "- [x] 4.1 用 computer use 点一下",
    "- [ ] 4.2 人工窗口 15 秒",
    "- [ ] 4.3 人肉复验",
    "- [ ] 4.4 Alex 在场时跑",
    "- [ ] 4.5 打开系统设置",
    "- [ ] 4.6 等授权框",
    "- [ ] 4.7 node scripts/acceptance/run.mjs 12",
    "- [ ] 4.8 LUMIR_ACCEPTANCE_BUNDLE=x node y",
    "- [ ] 4.9 pnpm tauri dev 起实例",
  ];
  for (const c of cases) assert.equal(triggeringTasks(c).length, 1, c);
});

test("判据：静态检查、正文、引用块、已归档不算", () => {
  const cases = [
    "- [ ] 4.1 新增验收场景 12x（合成 vault）",
    "- [ ] 4.2 node scripts/acceptance/run.mjs --check",
    "- [ ] 4.3 node scripts/acceptance/run.mjs --list",
    "- [ ] 4.4 node scripts/acceptance/coverage.mjs",
    "真机验收放在下一批（正文行）",
    "> 真机由编排方跑（引用块）",
  ];
  for (const c of cases) assert.equal(triggeringTasks(c).length, 0, c);
});

test("缺段 ⇒ 报红并点名第一条触发任务", () => {
  const r = checkHumanSteps(md("## 4. 验收", "- [ ] 4.1 新增验收场景 12x", "- [ ] 4.2 真机首跑 12x，worktree 开发版，再跑一次确认"));
  assert.equal(r.problems.length, 1);
  assert.equal(r.problems[0].message, "含真机类任务（4.2「真机首跑 12x，worktree 开发…」）但缺「## 人工步骤」段（写法见 docs/process/openspec-workflow.md「人工步骤」节）");
});

test("无真机类任务、无段 ⇒ 通过", () => {
  assert.deepEqual(checkHumanSteps(md("- [ ] 1.1 改文档")).problems, []);
});

test("H 项缺时点 ⇒ 报红；有时点 ⇒ 通过；段内 H 行不反向触发", () => {
  const bad = checkHumanSteps(md("- [ ] 4.2 真机首跑", "## 人工步骤", "- [ ] H1 批准应用访问（真机）。对应 4.2"));
  assert.deepEqual(bad.problems.map((p) => p.message), ["「## 人工步骤」段 H1 缺「时点：」"]);
  const emptyWhen = checkHumanSteps(md("## 人工步骤", "- [ ] H1 批准。时点：。对应 4.2"));
  assert.equal(emptyWhen.problems.length, 1);
  const good = checkHumanSteps(md("- [ ] 4.2 真机首跑", "## 人工步骤", "> 预检读数：…", "- [ ] H1 批准。时点：开工即申请。对应 4.2", "- [x] H2 拼音输入。时点：Alex 在场时"));
  assert.deepEqual(good.problems, []);
  assert.equal(good.steps, 2);
  assert.equal(good.triggers.length, 1);
});

test("「无：理由」：有理由通过；缺理由、两行、与 H 项并存、空段都报红", () => {
  assert.deepEqual(checkHumanSteps(md("- [ ] 4.2 真机", "## 人工步骤", "- 无：只用已批的测试版，预检 0 项")).problems, []);
  assert.equal(checkHumanSteps(md("## 人工步骤", "- 无：")).problems.length, 1);
  assert.equal(checkHumanSteps(md("## 人工步骤", "- 无：a", "- 无：b")).problems.length, 1);
  assert.equal(checkHumanSteps(md("## 人工步骤", "- 无：a", "- [ ] H1 x。时点：y")).problems.length, 1);
  assert.equal(checkHumanSteps(md("## 人工步骤", "", "## 5. 验证")).problems.length, 1);
  assert.equal(checkHumanSteps(md("## 人工步骤", "- [ ] 批准（没编号）。时点：开工")).problems.length, 1);
});

test("扫描只看活跃 change（archive/ 不查），输出 ::error file= 与汇总行", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "lumir-human-steps-"));
  const put = (id, text) => { mkdirSync(path.join(dir, id), { recursive: true }); writeFileSync(path.join(dir, id, "tasks.md"), text); };
  put("archive/2026-01-01-old", "- [ ] 1.1 真机");
  // archive/ 本身也放一份 tasks.md：只有「排除 archive」这条守卫能让它不进扫描面
  writeFileSync(path.join(dir, "archive", "tasks.md"), "- [ ] 1.1 真机");
  put("a-missing", "- [ ] 4.2 真机首跑");
  put("b-ok", md("- [ ] 4.2 真机", "## 人工步骤", "- [ ] H1 x。时点：开工即申请"));
  put("c-quiet", "- [ ] 1.1 改文档");
  const results = scanChanges(dir);
  assert.deepEqual(results.map((r) => r.id), ["a-missing", "b-ok", "c-quiet"]);
  const out = [];
  assert.equal(report(results, dir, (l) => out.push(l)), 1);
  assert.match(out[0], /^::error file=a-missing\/tasks\.md::含真机类任务（4\.2「真机首跑」）但缺「## 人工步骤」段/);
  assert.equal(out.at(-1), "human-steps: FAIL（活跃 change 1 个有问题）");
  rmSync(path.join(dir, "a-missing"), { recursive: true });
  const out2 = [];
  assert.equal(report(scanChanges(dir), dir, (l) => out2.push(l)), 0);
  assert.equal(out2[0], "human-steps: PASS（活跃 change 2 个：1 个声明人工步骤共 1 项，0 个写明「无」，1 个无真机类任务）");
  rmSync(dir, { recursive: true, force: true });
});
