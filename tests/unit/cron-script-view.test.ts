// 脚本任务在任务面板的视图模型（change add-cron-script-executor-dec22 §4.6 / §5.4）：
// 「脚本」标记、退出码与耗时、失败归类人话、写越界被拒位置、无会话动作。数据全部合成。
import { test } from "node:test";
import assert from "node:assert/strict";
import { setLanguageRoot } from "../../src/copy.ts";
import { durationText, failureDetail, isScriptTask, taskRows, todayRows } from "../../src/cron-view.ts";
import type { CronRun, CronTask } from "../../src/cron-view.ts";

setLanguageRoot(() => ({ lang: "zh" }));

const NOW = new Date(2026, 11, 21, 16, 50).getTime();
const at = (hour: number, minute: number): number => new Date(2026, 11, 21, hour, minute).getTime();

function run(overrides: Partial<CronRun> = {}): CronRun {
  return {
    started_at: at(9, 0),
    source: "scheduled",
    status: "completed",
    session_id: null,
    retry: false,
    failure: null,
    landing: null,
    usage: null,
    missed: null,
    vault: null,
    ...overrides,
  };
}

function task(runs: CronRun[], overrides: Partial<CronTask> = {}): CronTask {
  return {
    id: "sync-script",
    name: "整理脚本",
    vault: "/tmp/synthetic-vault",
    at: "09:00",
    days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
    every_hours: null,
    delivery: "run-then-notify",
    executor: "script",
    paused: false,
    next_fire: null,
    last_run: null,
    runs,
    today_tokens: null,
    vault_name: null,
    vault_unregistered: false,
    vault_ask_tier: false,
    ...overrides,
  };
}

test("脚本运行行：脚本标记、退出码与耗时读数，没有会话动作", () => {
  const subject = task([
    run({ script: { exit_code: 0, duration_ms: 3200 }, session_id: "leaked-session" }),
  ]);
  const [row] = todayRows([subject], NOW);
  assert.equal(row.script, true);
  assert.deepEqual(row.costParts, ["退出码 0", "耗时 3.2 秒"]);
  assert.equal(row.sessionId, null, "脚本行不承载会话 id");
  assert.equal(row.action, null, "脚本行无打开会话动作");
});

test("agent 任务不带脚本标记，行为不变", () => {
  const agent = task([run({ session_id: "s-1" })], { executor: "agent" });
  const [row] = todayRows([agent], NOW);
  assert.equal(row.script, false);
  assert.equal(row.action, "open");
  assert.equal(isScriptTask(agent), false);
  assert.equal(taskRows([agent])[0].script, false);
});

test("旧任务缺 executor：按 agent 模型处理，不因历史记录带 script 就把整个任务当脚本", () => {
  const legacy = task([run({ session_id: "s-1" }), run({ started_at: at(10, 0), script: { exit_code: 0 } })], {
    executor: undefined,
  });
  const rows = todayRows([legacy], NOW);
  assert.equal(rows[0].script, false);
  assert.equal(rows[0].action, "open");
  assert.equal(rows[1].script, true, "这条记录自己带 script 事实");
  assert.equal(taskRows([legacy])[0].script, false, "任务行只看当前执行者");
  assert.equal(isScriptTask(legacy), false);
});

test("混用：脚本任务里的历史 agent 记录按自己判断（保留会话动作），agent 任务里的历史脚本记录按自己判断（无会话）", () => {
  const nowScript = task(
    [run({ started_at: at(8, 0), session_id: "s-old" }), run({ started_at: at(9, 0), script: { exit_code: 0 } })],
    { executor: "script" },
  );
  const a = todayRows([nowScript], NOW);
  assert.equal(a[0].script, false);
  assert.equal(a[0].sessionId, "s-old");
  assert.equal(a[0].action, "open");
  assert.equal(a[1].script, true);
  assert.equal(a[1].action, null);
  assert.equal(taskRows([nowScript])[0].script, true);

  const nowAgent = task(
    [run({ started_at: at(8, 0), script: { exit_code: 2 }, status: "failed", failure: { step: "run", reason: "exit_nonzero" }, session_id: "x" }), run({ started_at: at(9, 0), session_id: "s-new" })],
    { executor: "agent" },
  );
  const b = todayRows([nowAgent], NOW);
  assert.equal(b[0].script, true);
  assert.equal(b[0].sessionId, null);
  assert.equal(failureDetail(nowAgent, 0).step, "脚本执行");
  assert.equal(b[1].script, false);
  assert.equal(b[1].action, "open");
  assert.equal(failureDetail(task([run({ status: "failed", failure: { step: "run", reason: "model" } })], { executor: "script" }), 0).step, "跑到一半", "没有 script 事实的失败记录不叫脚本执行");
});

test("失败归类：每个脚本原因码给人话，步骤 run 叫「脚本执行」", () => {
  const expected: Record<string, string> = {
    exit_nonzero: "脚本以非 0 退出码结束",
    timeout: "脚本超过了任务声明的时限，已被终止",
    write_out_of_scope: "脚本写了声明范围之外的位置，已被拦下",
    sandbox_unavailable: "沙箱不可用，脚本没有运行",
    policy_invalid: "脚本的权限声明不合法，脚本没有运行",
    script_missing: "找不到脚本文件，脚本没有运行",
    script_unreadable: "脚本文件读取不了，脚本没有运行",
    fingerprint_mismatch: "脚本内容在批准后变了，需要重新确认",
    approval_required_for_script: "脚本的权限还没批准或已扩大，需要重新批准",
    forbidden: "脚本命令命中了禁止规则，没有运行",
    sandbox_level_unsupported: "沙箱不是严格档，脚本没有运行",
  };
  for (const [reason, text] of Object.entries(expected)) {
    const step = ["exit_nonzero", "timeout", "write_out_of_scope"].includes(reason) ? "run" : "start";
    const subject = task([run({ status: "failed", failure: { step, reason }, script: {} })]);
    const detail = failureDetail(subject, 0);
    assert.equal(detail.reason, text, reason);
    assert.equal(detail.step, step === "run" ? "脚本执行" : "还没开始跑", reason);
  }
  const unknown = task([run({ status: "failed", failure: { step: "run", reason: "brand_new" } })]);
  assert.equal(failureDetail(unknown, 0).reason, "其它原因");
});

test("越界写入：失败行带「看原因」，详情显示 vault 相对路径或「目标 vault 之外」", () => {
  const inside = task([
    run({
      status: "failed",
      failure: { step: "run", reason: "write_out_of_scope" },
      script: { exit_code: 1, duration_ms: 120, denied_path: "notes/private/a.md" },
    }),
  ]);
  const [row] = todayRows([inside], NOW);
  assert.equal(row.kind, "fail");
  assert.equal(row.action, "why");
  assert.equal(row.actionLabel, "看原因");
  assert.equal(row.detail?.deniedPath, "notes/private/a.md");
  assert.deepEqual(row.costParts, ["退出码 1", "耗时 120 毫秒"]);

  const outside = task([
    run({
      status: "failed",
      failure: { step: "run", reason: "write_out_of_scope" },
      script: { denied_path: "outside_vault" },
    }),
  ]);
  assert.equal(failureDetail(outside, 0).deniedPath, "目标 vault 之外");

  // 其它失败原因即使记录里带 denied_path 也不显示。
  const other = task([
    run({ status: "failed", failure: { step: "run", reason: "timeout" }, script: { denied_path: "x/y" } }),
  ]);
  assert.equal(failureDetail(other, 0).deniedPath, null);
});

test("耗时三档：毫秒 / 秒 / 分秒", () => {
  assert.equal(durationText(450), "450 毫秒");
  assert.equal(durationText(3000), "3 秒");
  assert.equal(durationText(3250), "3.3 秒");
  assert.equal(durationText(125_000), "2 分 5 秒");
  assert.equal(durationText(59_960), "1 分 0 秒");
});

test("任务行带脚本标记", () => {
  assert.equal(taskRows([task([])])[0].script, true);
});
