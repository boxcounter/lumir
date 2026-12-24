// src/cron-view.ts 的纯视图模型层：指示钮三态、标题汇总、「等你处理」色块、「今天」时间线、
// 「接下来」行、「近 7 天」按天汇总、失败详情映射与保留上限提示。数据只来自后端 `cron_list`
// 的读数，本层不碰 DOM（DOM 行为归 tests/visual 的 cron-modeline.spec.ts）。
//
// 语言档钉 zh（`setLanguageRoot`），断言读的是中文列。

import { test } from "node:test";
import assert from "node:assert/strict";
import { setLanguageRoot } from "../../src/copy.ts";
import {
  attentionRows,
  buildPanelModel,
  cronIndicatorView,
  failureDetail,
  frequencyLabel,
  nextRow,
  retentionHint,
  taskRows,
  todayRows,
  weekRows,
} from "../../src/cron-view.ts";
import type { CronListResponse, CronRun, CronTask } from "../../src/cron-view.ts";

setLanguageRoot(() => ({ lang: "zh" }));

/** 「现在」= 本地时间 2026-12-21 16:50（周五）。 */
const NOW = new Date(2026, 11, 21, 16, 50).getTime();
const at = (hour: number, minute: number, dayOffset = 0): number =>
  new Date(2026, 11, 21 + dayOffset, hour, minute).getTime();

function run(overrides: Partial<CronRun> = {}): CronRun {
  return {
    started_at: at(9, 0),
    source: "scheduled",
    status: "completed",
    session_id: "s-1",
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
    id: "digest",
    name: "晨间摘要",
    vault: "/tmp/synthetic-vault",
    at: "08:30",
    days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
    every_hours: null,
    delivery: "run-then-notify",
    paused: false,
    next_fire: null,
    last_run: runs.length > 0 ? runs[runs.length - 1] : null,
    runs,
    today_tokens: null,
    vault_name: null,
    vault_unregistered: false,
    vault_ask_tier: false,
    ...overrides,
  };
}

function response(tasks: CronTask[], overrides: Partial<CronListResponse> = {}): CronListResponse {
  return {
    has_tasks: tasks.length > 0,
    failed_count: 0,
    pending_count: 0,
    runs_max: 10,
    tasks,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 指示钮三态
// ---------------------------------------------------------------------------

test("指示钮：没有有效任务时整颗隐藏", () => {
  const view = cronIndicatorView({ hasTasks: false, failedCount: 3, pendingCount: 1 });
  assert.equal(view.hidden, true);
  assert.equal(view.title, "");
  assert.equal(view.badge, "");
});

test("指示钮：有失败显示红色数字，有提醒显示空心环，全部正常只有图标", () => {
  const failed = cronIndicatorView({ hasTasks: true, failedCount: 2, pendingCount: 1 });
  assert.equal(failed.hidden, false);
  assert.equal(failed.state, "failed");
  assert.equal(failed.badge, "2");
  assert.equal(failed.title, "定时任务：2 次运行失败");

  const pending = cronIndicatorView({ hasTasks: true, failedCount: 0, pendingCount: 1 });
  assert.equal(pending.state, "pending");
  assert.equal(pending.badge, "", "空心环不带数字");
  assert.equal(pending.title, "定时任务：有提醒等你处理");

  const ok = cronIndicatorView({ hasTasks: true, failedCount: 0, pendingCount: 0 });
  assert.equal(ok.state, "ok");
  assert.equal(ok.badge, "");
  assert.equal(ok.title, "定时任务：一切正常");
});

// ---------------------------------------------------------------------------
// 「今天」时间线
// ---------------------------------------------------------------------------

test("时间线：只列今天的记录，按开始时间升序，昨天的记录不进来", () => {
  const rows = todayRows(
    [
      task([
        run({ started_at: at(12, 0), status: "completed", source: "manual" }),
        run({ started_at: at(8, 31), status: "completed" }),
        run({ started_at: at(9, 0, -1), status: "completed" }),
      ]),
    ],
    NOW,
  );
  assert.deepEqual(
    rows.map((row) => row.time),
    ["08:31", "12:00"],
  );
});

test("时间线：手动运行与重试成功各带一条备注，失败被重试解决后标已解决", () => {
  const rows = todayRows(
    [
      task([
        run({ started_at: at(12, 0), status: "failed", failure: { step: "run", reason: "model" }, session_id: null }),
        run({ started_at: at(12, 5), status: "completed", source: "manual", retry: true }),
        run({ started_at: at(13, 0), status: "completed", source: "manual" }),
      ]),
    ],
    NOW,
  );
  assert.equal(rows[0].result, "运行失败 · 已由重试解决");
  assert.equal(rows[1].result, "已完成 · 重试成功");
  assert.equal(rows[2].result, "已完成 · 手动运行");
  assert.equal(rows[0].action, "why");
  assert.equal(rows[1].action, "open");
});

test("时间线：待处理提醒的主动作是「现在运行」，运行中行没有会话时不带动作", () => {
  const rows = todayRows(
    [
      task([
        run({ started_at: at(16, 30), status: "notified", session_id: null }),
        run({ started_at: at(16, 40), status: "in_flight", session_id: null }),
      ]),
    ],
    NOW,
  );
  assert.equal(rows[0].kind, "wait");
  assert.equal(rows[0].action, "now-run");
  assert.equal(rows[0].actionLabel, "现在运行");
  assert.equal(rows[1].kind, "run");
  assert.equal(rows[1].action, null);
});

// ---------------------------------------------------------------------------
// 「等你处理」与汇总
// ---------------------------------------------------------------------------

test("等你处理：只放今天提醒过且之后没有任何后续记录的事项", () => {
  const rows = attentionRows(
    [
      task([run({ started_at: at(16, 30), status: "notified", session_id: null })], { id: "review", name: "每日复盘" }),
      task(
        [
          run({ started_at: at(9, 0), status: "notified", session_id: null }),
          run({ started_at: at(9, 5), status: "in_flight", source: "click", session_id: null }),
        ],
        { id: "clicked", name: "已点过" },
      ),
      task([run({ started_at: at(9, 0, -1), status: "notified", session_id: null })], { id: "old", name: "昨天的" }),
    ],
    NOW,
  );
  assert.deepEqual(
    rows.map((row) => row.taskName),
    ["每日复盘"],
  );
  assert.equal(rows[0].line2, "16:30 提醒过你，还没处理");
  assert.equal(rows[0].actionLabel, "现在运行");
});

test("汇总：待处理优先，其次今天的失败，都没事说下一件", () => {
  const tasks = [
    task([], { id: "weekly", name: "周报草稿", at: "17:30", next_fire: { date: "2026-12-21", minutes: 17 * 60 + 30 } }),
  ];
  assert.equal(
    buildPanelModel(response(tasks, { pending_count: 2 }), NOW).summary,
    "2 件事等你处理",
  );
  assert.equal(
    buildPanelModel(response(tasks, { failed_count: 1 }), NOW).summary,
    "今天 1 次运行失败",
  );
  assert.equal(
    buildPanelModel(response(tasks), NOW).summary,
    "今天都好 · 下一件 17:30 周报草稿",
  );
  assert.equal(buildPanelModel(response([]), NOW).summary, "今天都好");
});

test("接下来：用后端给的 next_fire，暂停的任务与明天的不算", () => {
  const next = nextRow(
    [
      task([], { id: "paused", name: "已暂停", paused: true, next_fire: null }),
      task([], { id: "tomorrow", name: "明天", next_fire: { date: "2026-12-22", minutes: 9 * 60 } }),
      task([], { id: "later", name: "晚些", next_fire: { date: "2026-12-21", minutes: 20 * 60 } }),
      task([], { id: "soon", name: "马上", next_fire: { date: "2026-12-21", minutes: 17 * 60 } }),
    ],
    NOW,
  );
  assert.equal(next?.taskId, "soon");
  assert.equal(next?.line1, "接下来：马上");
  assert.equal(next?.line2, "今天 17:00 · 跑完通知你");
});

// ---------------------------------------------------------------------------
// 「近 7 天」按天汇总
// ---------------------------------------------------------------------------

test("近 7 天：按天一行汇总，只列有记录的日子，今天不重复", () => {
  const days = weekRows(
    [
      task([
        run({ started_at: at(9, 0), status: "completed" }),
        run({ started_at: at(9, 0, -1), status: "completed" }),
        run({ started_at: at(13, 5, -1), status: "failed", failure: { step: "run", reason: "model" } }),
        run({ started_at: at(9, 0, -2), status: "completed" }),
        run({ started_at: at(9, 0, -9), status: "completed" }),
      ]),
    ],
    NOW,
  );
  assert.deepEqual(
    days.map((day) => [day.dateKey, day.kind, day.summary]),
    [
      ["2026-12-20", "fail", "2 次运行，1 次失败"],
      ["2026-12-19", "ok", "1 次运行全部完成"],
    ],
  );
  assert.equal(days[0].runs.length, 2, "展开可看当天每次运行");
});

test("近 7 天：运行次数只数真正发生过的运行，只有未处理提醒的日子不声称「运行」", () => {
  const days = weekRows(
    [
      task([
        // 前天：一次运行 + 一条没处理的提醒 ⇒ 只数那次运行。
        run({ started_at: at(9, 0, -2), status: "completed" }),
        run({ started_at: at(16, 30, -2), status: "notified", session_id: null }),
        // 昨天：只有一条没处理的提醒 ⇒ 没有任何运行。
        run({ started_at: at(16, 30, -1), status: "notified", session_id: null }),
      ]),
    ],
    NOW,
  );
  assert.deepEqual(
    days.map((day) => [day.dateKey, day.kind, day.summary]),
    [
      ["2026-12-20", "wait", "1 条提醒等你处理"],
      ["2026-12-19", "ok", "1 次运行全部完成"],
    ],
  );
});

test("近 7 天：只有全部 completed 才说「全部完成」；有 in_flight 残留改说没跑完，有失败仍按失败口径", () => {
  const days = weekRows(
    [
      task([
        // 12-19：两条都完成。
        run({ started_at: at(9, 0, -2), status: "completed" }),
        run({ started_at: at(13, 0, -2), status: "completed" }),
        // 12-18：一条完成 + 一条没跑完（运行中途进程崩溃、终态回执丢失的残留）。
        run({ started_at: at(9, 0, -3), status: "completed" }),
        run({ started_at: at(13, 0, -3), status: "in_flight", session_id: null }),
        // 12-17：只有一条没跑完的残留。
        run({ started_at: at(9, 0, -4), status: "in_flight", session_id: null }),
        // 12-16：一条失败 + 一条没跑完的残留。
        run({ started_at: at(9, 0, -5), status: "failed", failure: { step: "run", reason: "model" } }),
        run({ started_at: at(13, 0, -5), status: "in_flight", session_id: null }),
      ]),
    ],
    NOW,
  );
  assert.deepEqual(
    days.map((day) => [day.dateKey, day.kind, day.summary]),
    [
      ["2026-12-19", "ok", "2 次运行全部完成"],
      ["2026-12-18", "unfinished", "2 次运行，1 次没有跑完"],
      ["2026-12-17", "unfinished", "1 次运行，1 次没有跑完"],
      ["2026-12-16", "fail", "2 次运行，1 次失败"],
    ],
  );
  for (const day of days) {
    if (day.kind !== "ok") {
      assert.ok(!day.summary.includes("全部完成"), `${day.dateKey} 不是全部完成却说了「全部完成」`);
    }
  }
});

// ---------------------------------------------------------------------------
// 失败详情与保留上限
// ---------------------------------------------------------------------------

test("失败详情：时间 / 卡在哪一步 / 原因来自闭集合，已重试次数由当天记录推", () => {
  const failed = run({ started_at: at(12, 0), status: "failed", failure: { step: "run", reason: "model" } });
  const retried = run({ started_at: at(12, 5), status: "failed", source: "manual", retry: true, failure: { step: "run", reason: "model" } });
  const subject = task([failed, retried]);
  assert.deepEqual(failureDetail(subject, 0), {
    time: "今天 12:00",
    vault: null,
    step: "跑到一半",
    reason: "没连上模型服务，或模型报错了",
    retries: 1,
    deniedPath: null,
  });
  assert.equal(failureDetail(subject, 1).retries, null, "没有重试记录时不显示这一项");
});

test("失败详情：没开始跑的失败与未知归类如实显示，不编原因", () => {
  const busy = task([run({ status: "failed", failure: { step: "start", reason: "busy" }, session_id: null })]);
  assert.equal(failureDetail(busy, 0).step, "还没开始跑");
  assert.equal(failureDetail(busy, 0).reason, "会话正忙，没接上这次运行");

  const legacy = task([run({ status: "failed", failure: null, session_id: null })]);
  assert.equal(failureDetail(legacy, 0).step, null, "后端没给归类时不显示这一步");
  assert.equal(failureDetail(legacy, 0).reason, "其它原因");
});

test("保留上限提示：某任务记录顶到上限时给出，没有则不给", () => {
  const many = Array.from({ length: 10 }, (_unused, index) => run({ started_at: at(9, index) }));
  assert.equal(retentionHint([task(many)], 10), "每个任务只保留最近 10 次运行，更早的记录不在这里");
  assert.equal(retentionHint([task(many.slice(0, 3))], 10), null);
});

// ---------------------------------------------------------------------------
// 小时级调度与运行成本（change add-cron-hourly-schedule-dec21）
// ---------------------------------------------------------------------------

test("任务行：小时级调度摘要显示「每 N 小时（自 HH:MM 起）」，星期子集拼在后面", () => {
  assert.equal(
    frequencyLabel(task([], { id: "h", name: "每小时检查", at: "09:00", every_hours: 1 })),
    "每 1 小时（自 09:00 起）",
  );
  assert.equal(
    frequencyLabel(task([], { id: "h4", name: "四小时一次", at: "22:00", every_hours: 4 })),
    "每 4 小时（自 22:00 起）",
  );
  assert.equal(
    frequencyLabel(
      task([], { id: "hw", name: "工作日每两小时", at: "09:30", every_hours: 2, days: ["mon", "wed"] }),
    ),
    "每 2 小时（自 09:30 起） · 周一、周三",
  );
  assert.equal(frequencyLabel(task([], { at: "08:30" })), "每天 08:30", "缺省仍是每日口径");
});

test("任务行：今日 token 用量在场时拼在「频率 · 做法」后面，无模型调用时不显示", () => {
  const withTokens = task([], {
    id: "a",
    name: "每小时拉数据",
    at: "09:00",
    every_hours: 1,
    today_tokens: 600,
  });
  const row = taskRows([withTokens])[0];
  assert.equal(row.line2, "每 1 小时（自 09:00 起） · 跑完通知你");
  assert.equal(row.todayTokens, "今日 600 tokens", "今日用量单独成段，不并进会被截断的第二行");
  const without = taskRows([task([], { id: "b", name: "无模型调用", at: "09:00" })])[0];
  assert.equal(without.line2, "每天 09:00 · 跑完通知你");
  assert.equal(without.todayTokens, null, "无模型调用时不显示这一段");
});

test("时间线：补跑标记与单次用量在场时显示，缺省不显示", () => {
  const rows = todayRows(
    [
      task([
        run({
          started_at: at(15, 0),
          status: "completed",
          missed: 6,
          usage: { input_tokens: 100, output_tokens: 50 },
        }),
        run({ started_at: at(16, 0), status: "completed" }),
      ]),
    ],
    NOW,
  );
  assert.equal(rows[0].result, "已完成");
  assert.equal(rows[0].cost, "补跑，错过 6 次 · 本次用量 150 tokens");
  assert.deepEqual(rows[0].costParts, ["补跑，错过 6 次", "本次用量 150 tokens"], "分段渲染：每段内部不换行");
  assert.equal(rows[1].result, "已完成");
  assert.equal(rows[1].cost, null, "缺省不显示这一段");
});

test("全部任务行：名称 +「频率 · 做法」，暂停的行带标签", () => {
  const rows = taskRows([
    task([], { id: "a", name: "每日复盘", at: "16:30", days: ["mon", "tue", "wed", "thu", "fri"], delivery: "notify-then-run" }),
    task([], { id: "b", name: "收件箱整理", at: "12:00", delivery: "silent-run", paused: true }),
  ]);
  assert.equal(rows[0].line2, "周一、周二、周三、周四、周五 16:30 · 到点先提醒你");
  assert.equal(rows[1].line2, "每天 12:00 · 跑完不提醒你");
  assert.equal(rows[1].paused, true);
});

// ---------------------------------------------------------------------------
// 跨 vault 可见面（change add-cron-cross-vault-run-dec21 D6）
// ---------------------------------------------------------------------------

test("跨 vault：任务行只在目标 vault 不是当前 vault 时给显示名，未登记 / ask 档各给一句人话", () => {
  const rows = taskRows([
    task([], { id: "cross", name: "跨库整理", vault_name: "另一个库" }),
    task([], { id: "cur", name: "当前库" }), // 未给 vault_name ⇒ 当前 vault ⇒ 不显示
    task([], {
      id: "fresh",
      name: "没打开过",
      vault_name: null,
      vault_unregistered: true,
    }),
    task([], {
      id: "ask",
      name: "逐个问我",
      vault_name: "审问库",
      vault_ask_tier: true,
    }),
  ]);
  assert.equal(rows[0].vault, "另一个库");
  assert.equal(rows[0].unregisteredHint, null);
  assert.equal(rows[0].askTierHint, null);
  assert.equal(rows[1].vault, null, "当前 vault 的任务不显示显示名");
  assert.equal(rows[2].vault, null);
  assert.equal(
    rows[2].unregisteredHint,
    "这个 vault 还没在 Lumir 里打开过，打开一次后任务才会运行",
  );
  assert.equal(rows[3].vault, "审问库");
  assert.equal(
    rows[3].askTierHint,
    "后台运行时，需要你确认的操作不会执行",
  );
});

test("跨 vault：时间线行带目标 vault 显示名，失败详情带该次运行记录的 vault 显示名", () => {
  const subject = task(
    [
      run({ started_at: at(9, 0), status: "failed", failure: { step: "run", reason: "model" }, vault: "另一个库" }),
      run({ started_at: at(10, 0), status: "completed", vault: "另一个库" }),
    ],
    { vault_name: "另一个库" },
  );
  const rows = todayRows([subject], NOW);
  assert.equal(rows[0].vault, "另一个库");
  assert.equal(rows[0].detail?.vault, "另一个库", "失败详情点名这次运行发生在哪个 vault");
  assert.equal(rows[1].vault, "另一个库");

  // 运行记录未带 vault（非跨 vault）时失败详情不点名。
  const local = task([run({ status: "failed", failure: { step: "run", reason: "model" } })]);
  assert.equal(failureDetail(local, 0).vault, null);
});

// 反向必红（change add-cron-cross-vault-run-dec21 D6 可见面）：显示名 / 未登记 / ask 档三条判据
// 各配正反输入；旧读数缺键（vault_name / run.vault 为 undefined）归一成 null，不 crash 也不误显。
test("跨 vault 可见面反向必红：三条判据的正反输入与旧读数缺键归一", () => {
  // 显示名：目标 vault ≠ 当前 vault（vault_name 在场）→ 显示；null（当前 vault）→ 不显示。
  assert.equal(taskRows([task([], { id: "cross", name: "跨库", vault_name: "另一个库" })])[0].vault, "另一个库");
  assert.equal(taskRows([task([], { id: "cur", name: "当前库", vault_name: null })])[0].vault, null);
  // 旧读数缺键（后端旧版本不产 vault_name）→ 归一 null，不误显、不 crash。
  const legacyTask = task([], { id: "legacy", name: "旧读数" });
  delete (legacyTask as { vault_name?: string | null }).vault_name;
  assert.equal(taskRows([legacyTask])[0].vault, null);

  // 未登记人话：true 在场、false 缺席。
  const fresh = taskRows([task([], { id: "f", name: "x", vault_unregistered: true })])[0];
  assert.equal(fresh.unregisteredHint, "这个 vault 还没在 Lumir 里打开过，打开一次后任务才会运行");
  assert.equal(taskRows([task([], { id: "g", name: "y" })])[0].unregisteredHint, null);

  // ask 档人话：true 在场、false 缺席。
  const ask = taskRows([task([], { id: "h", name: "z", vault_ask_tier: true })])[0];
  assert.equal(ask.askTierHint, "后台运行时，需要你确认的操作不会执行");
  assert.equal(taskRows([task([], { id: "i", name: "w" })])[0].askTierHint, null);

  // 失败详情 / 时间线的 vault：run.vault 在场即点名、缺键（旧读数）归一 null。
  const failed = task([run({ started_at: at(9, 0), status: "failed", failure: { step: "run", reason: "model" }, vault: "另一个库" })]);
  assert.equal(failureDetail(failed, 0).vault, "另一个库");
  const legacyRunTask = task([run({ started_at: at(9, 0), status: "failed", failure: { step: "run", reason: "model" } })]);
  delete (legacyRunTask.runs[0] as { vault?: string | null }).vault;
  assert.equal(failureDetail(legacyRunTask, 0).vault, null);
});
