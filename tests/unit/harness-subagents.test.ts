// 子代理任务区的纯模型层单测（change add-harness-subagents tasks §10，M590）：
//   - 事件 → 任务行状态的归约（started / progress / step / finished；未知 run 与未知终态丢弃）；
//   - 批准关联（挂起 → 等待批准；决策 / 收回 → 回到运行中）；
//   - 标题计数与「全部收敛后的一行摘要」、触顶提示行两种文案、按模型用量读数；
//   - 通知载荷的宽容解析（形状不认识即不显示 / 原文兜底，不伪造）。
// 合同：design §19 的可见面口径 + tasks §10.1–§10.8。
// 这一层是零 DOM 环境（tests/unit/README.md）：只驱动 src/harness-panel.ts 导出的纯函数；
// 行渲染与 AX 判据归真机场景 §8.19 / §8.21。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  attachRunApproval,
  autoWakeAlertText,
  detachRunApproval,
  formatDuration,
  isLiveSubrun,
  mergeLiveSubruns,
  mergeRestoredEnvelopes,
  mergeTerminalSubruns,
  noticeHeadline,
  noticeLineText,
  noticeRunsOf,
  parseApprovalSource,
  parseLiveSubruns,
  parseNoticeDisplayText,
  parsePlan,
  progressSummary,
  progressVisible,
  shouldAutoExpand,
  attentionRunIds,
  parseSubrunRuns,
  reduceSubruns,
  subrunDetailMeta,
  subrunStatusOf,
  subrunStatusWord,
  subrunStoppedByWord,
  subrunUsageLine,
  subrunUsageRows,
  subrunUsageSummary,
  taskAreaRuns,
} from "../../src/harness-panel.ts";
import type { SubrunView } from "../../src/harness-panel.ts";

function started(runId: string, overrides: Record<string, unknown> = {}): SubrunView[] {
  return reduceSubruns([], {
    type: "subagent_started",
    run_id: runId,
    agent: "research",
    description: "梳理变更",
    model: "mock-fast",
    background: false,
    ...overrides,
  } as Parameters<typeof reduceSubruns>[1]);
}

test("subrunStatusOf：后端终态映射到行状态，未知值返回 null（不猜）", () => {
  assert.equal(subrunStatusOf("running"), "running");
  assert.equal(subrunStatusOf("completed"), "done");
  assert.equal(subrunStatusOf("partial"), "partial");
  assert.equal(subrunStatusOf("failed"), "failed");
  assert.equal(subrunStatusOf("aborted"), "stopped");
  assert.equal(subrunStatusOf("unknown-status"), null);
  assert.equal(subrunStatusOf(undefined), null);
});

test("reduceSubruns：started 建行，progress / step 就地更新不改行数", () => {
  let runs = started("r1");
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.status, "running");
  assert.equal(runs[0]?.segments, 1);

  runs = reduceSubruns(runs, {
    type: "subagent_progress",
    run_id: "r1",
    rounds: 3,
    tool_calls: 2,
    last_tool: "vault_read",
    elapsed_ms: 12_000,
  });
  assert.equal(runs[0]?.rounds, 3);
  assert.equal(runs[0]?.toolCalls, 2);
  assert.equal(runs[0]?.elapsedMs, 12_000);

  runs = reduceSubruns(runs, {
    type: "subagent_step",
    run_id: "r1",
    tool: "vault_search",
    summary: "30_规范/** · 18 个文件",
  });
  assert.equal(runs[0]?.lastTool, "vault_search");
  assert.deepEqual(runs[0]?.steps, [{ tool: "vault_search", summary: "30_规范/** · 18 个文件" }]);
  assert.equal(runs.length, 1);
});

test("reduceSubruns：finished 落终态与用量；未知 run / 未知终态一律丢弃（不凭空造行）", () => {
  let runs = started("r1");
  runs = reduceSubruns(runs, {
    type: "subagent_finished",
    run_id: "r1",
    agent: "research",
    status: "partial",
    stopped_by: "tokens",
    rounds: 8,
    model: "mock-strong",
    input_tokens: 90_000,
    cached_tokens: 50_000,
    output_tokens: 2_000,
    denied_calls: 1,
    duration_ms: 111_000,
    summary_chars: 240,
  });
  assert.equal(runs[0]?.status, "partial");
  assert.equal(runs[0]?.stoppedBy, "tokens");
  assert.equal(runs[0]?.model, "mock-strong");
  assert.equal(runs[0]?.inputTokens, 90_000);
  assert.equal(runs[0]?.summaryChars, 240);
  assert.equal(runs[0]?.elapsedMs, 111_000);

  const before = runs.length;
  runs = reduceSubruns(runs, {
    type: "subagent_finished",
    run_id: "never-started",
    agent: "research",
    status: "completed",
    rounds: 1,
    model: "mock-fast",
    input_tokens: 1,
    cached_tokens: 0,
    output_tokens: 1,
    denied_calls: 0,
    duration_ms: 1,
    summary_chars: 1,
  });
  assert.equal(runs.length, before, "未知 run 的完成事件不得凭空造出一行");

  const unknown = reduceSubruns(runs, {
    type: "subagent_finished",
    run_id: "r1",
    agent: "research",
    status: "made-up",
    rounds: 1,
    model: "mock-fast",
    input_tokens: 1,
    cached_tokens: 0,
    output_tokens: 1,
    denied_calls: 0,
    duration_ms: 1,
    summary_chars: 1,
  });
  assert.equal(unknown[0]?.status, "partial", "未知终态不得覆盖已落定的状态");
});

test("批准关联：挂起 → 等待批准；最后一个待批项消失 → 回到运行中；终态不被翻面", () => {
  let runs = started("r1");
  runs = attachRunApproval(runs, "r1", "apr-1");
  runs = attachRunApproval(runs, "r1", "apr-2");
  assert.equal(runs[0]?.status, "waiting");
  assert.deepEqual(runs[0]?.approvalIds, ["apr-1", "apr-2"]);

  runs = detachRunApproval(runs, "apr-1");
  assert.equal(runs[0]?.status, "waiting", "还有一张卡挂着，行仍是等待批准");
  runs = detachRunApproval(runs, "apr-2");
  assert.equal(runs[0]?.status, "running", "拒绝 / 批准后行回到运行中");
  assert.deepEqual(runs[0]?.approvalIds, []);

  const finished = reduceSubruns(runs, {
    type: "subagent_finished",
    run_id: "r1",
    agent: "research",
    status: "completed",
    rounds: 2,
    model: "mock-fast",
    input_tokens: 1,
    cached_tokens: 0,
    output_tokens: 1,
    denied_calls: 0,
    duration_ms: 5,
    summary_chars: 0,
  });
  const late = attachRunApproval(finished, "r1", "apr-3");
  assert.equal(late[0]?.status, "done", "迟到的批准事件不得把终态行翻回等待批准");
});

test("taskAreaRuns：全部在跑 run（含单个前台）+ 未确认后台失败进进展条；完成 / 前台失败 / 已确认不进", () => {
  const running = started("r1");
  assert.deepEqual(
    taskAreaRuns(running, new Set()).map((run) => run.runId),
    ["r1"],
    "单个前台 run 也进进展条（推翻旧「只住对话流」口径）",
  );

  const two = reduceSubruns(running, {
    type: "subagent_started",
    run_id: "r2",
    agent: "reviewer",
    description: "复核结论",
    model: "mock-strong",
    background: false,
  });
  assert.deepEqual(taskAreaRuns(two, new Set()).map((run) => run.runId), ["r1", "r2"]);

  const background = reduceSubruns([], {
    type: "subagent_started",
    run_id: "r3",
    agent: "scribe",
    description: "落成笔记",
    model: "mock-fast",
    background: true,
  });
  const failedBackground = reduceSubruns(background, {
    type: "subagent_finished",
    run_id: "r3",
    agent: "scribe",
    status: "failed",
    rounds: 1,
    model: "mock-fast",
    input_tokens: 10,
    cached_tokens: 0,
    output_tokens: 2,
    denied_calls: 0,
    duration_ms: 900,
    summary_chars: 0,
  });
  assert.deepEqual(taskAreaRuns(failedBackground, new Set()).map((run) => run.runId), ["r3"]);
  assert.deepEqual(taskAreaRuns(failedBackground, new Set(["r3"])), [], "点过「知道了」就不再占位");

  const failedForeground = { ...failedBackground[0]!, background: false };
  assert.deepEqual(taskAreaRuns([failedForeground], new Set()), []);
  const doneBackground = { ...background[0]!, status: "done" as const };
  assert.deepEqual(taskAreaRuns([doneBackground], new Set()), []);
});

test("parsePlan：宽容解析 update_plan 形状；非法项丢弃，active_form 缺省回落 content", () => {
  assert.deepEqual(parsePlan(undefined), []);
  const plan = parsePlan([
    { content: "梳理目录", active_form: "正在梳理目录", status: "completed" },
    { content: "合并条目", status: "in_progress" },
    { content: "", active_form: "x", status: "pending" },
    { content: "坏状态", active_form: "x", status: "done" },
    "junk",
  ]);
  assert.deepEqual(plan, [
    { content: "梳理目录", activeForm: "正在梳理目录", status: "completed" },
    { content: "合并条目", activeForm: "合并条目", status: "in_progress" },
  ]);
});

test("progressSummary：n 是已完成项数；折叠行主文案是进行项 activeForm，无计划退回相位文案", () => {
  const plan = parsePlan([
    { content: "a", active_form: "正在 a", status: "completed" },
    { content: "b", active_form: "正在 b", status: "completed" },
    { content: "c", active_form: "正在 c", status: "in_progress" },
    { content: "d", active_form: "正在 d", status: "pending" },
  ]);
  let runs = started("r1");
  runs = attachRunApproval(runs, "r1", "apr-1");
  runs = reduceSubruns(runs, {
    type: "subagent_started",
    run_id: "r2",
    agent: "scribe",
    description: "落成笔记",
    model: "mock-fast",
    background: true,
  });
  const failed = reduceSubruns([], {
    type: "subagent_started",
    run_id: "r9",
    agent: "scribe",
    description: "x",
    model: "m",
    background: true,
  }).map((run) => ({ ...run, status: "failed" as const }));
  const summary = progressSummary(plan, [...runs, ...failed], "正在生成回复…");
  assert.deepEqual(summary, {
    title: "正在 c",
    done: 2,
    total: 4,
    subtasks: 2,
    pending: 1,
    unconfirmed: 1,
  });
  const noPlan = progressSummary([], runs, "正在生成回复…");
  assert.equal(noPlan.title, "正在生成回复…");
  assert.equal(noPlan.total, 0);
});

test("shouldAutoExpand：只有注意项出现新成员才展开；同一批注意项再渲染不顶开手动折叠", () => {
  assert.equal(shouldAutoExpand([], new Set()), false);
  assert.equal(shouldAutoExpand(["r1"], new Set()), true, "待批首次出现：展开");
  assert.equal(shouldAutoExpand(["r1"], new Set(["r1"])), false, "用户折叠后同一批注意项不再顶开");
  assert.equal(shouldAutoExpand(["r1", "r2"], new Set(["r1"])), true, "新增一个注意项：再展开一次");
});

test("progressVisible / attentionRunIds：本轮在跑或有可见 run 才出现；完成后收起；注意项 = 待批 + 未确认失败", () => {
  const plan = parsePlan([{ content: "a", active_form: "正在 a", status: "in_progress" }]);
  assert.equal(progressVisible(false, plan, []), false, "本轮结束且无 run：收起（变体 A）");
  assert.equal(progressVisible(true, plan, []), true, "本轮在跑且有计划：出现");
  assert.equal(progressVisible(true, [], []), false, "本轮在跑但无计划无子任务：只会复述阶段行，不出现");
  const allDone = parsePlan([
    { content: "a", active_form: "正在 a", status: "completed" },
    { content: "b", active_form: "正在 b", status: "completed" },
    { content: "c", active_form: "正在 c", status: "completed" },
  ]);
  assert.equal(
    progressVisible(true, allDone, []),
    false,
    "上一轮 3/3 全完成，下一轮单问答不出现进展条",
  );
  assert.equal(progressVisible(true, allDone, started("r9")), true, "全完成的旧计划不压过 live 子任务");
  const running = started("r1");
  assert.equal(progressVisible(false, [], running), true, "后台 live run 常驻");
  assert.deepEqual(attentionRunIds(running, new Set()), []);
  const waiting = attachRunApproval(running, "r1", "apr-1");
  assert.deepEqual(attentionRunIds(waiting, new Set()), ["r1"]);
});

test("reduceSubruns：同一 run_id 的 resume 段合并为一个身份，rounds / steps / 用量跨段累计", () => {
  // 段一：5 轮、12 次工具调用，tokens 触顶后 partial。
  let runs = started("r1");
  runs = reduceSubruns(runs, {
    type: "subagent_progress",
    run_id: "r1",
    rounds: 5,
    tool_calls: 12,
    last_tool: "vault_read",
    elapsed_ms: 93_000,
  });
  runs = reduceSubruns(runs, {
    type: "subagent_step",
    run_id: "r1",
    tool: "vault_read",
    summary: "a.md",
  });
  runs = reduceSubruns(runs, {
    type: "subagent_finished",
    run_id: "r1",
    agent: "research",
    status: "partial",
    stopped_by: "tokens",
    rounds: 5,
    model: "mock-fast",
    input_tokens: 80_000,
    cached_tokens: 60_000,
    output_tokens: 2_000,
    denied_calls: 0,
    duration_ms: 93_000,
    summary_chars: 20,
    summary: "第一段摘要",
  });
  runs = reduceSubruns(runs, {
    type: "subagent_started",
    run_id: "r1",
    agent: "research",
    description: "梳理变更",
    model: "mock-fast",
    background: false,
  });
  assert.equal(runs.length, 1, "同一 run 的第二段不得另立一行");
  assert.equal(runs[0]?.segments, 2);
  assert.equal(runs[0]?.status, "running");
  assert.equal(runs[0]?.stoppedBy, null, "上一段的触顶原因不得延续到新段");
  assert.equal(runs[0]?.rounds, 5, "第二段尚未发进度前保留第一段读数");
  assert.equal(runs[0]?.toolCalls, 12);
  assert.equal(runs[0]?.steps.length, 1);

  // 段二：段内 1 轮、2 次调用 ⇒ 累计 6 轮、14 次。
  runs = reduceSubruns(runs, {
    type: "subagent_progress",
    run_id: "r1",
    rounds: 1,
    tool_calls: 2,
    last_tool: "vault_search",
    elapsed_ms: 9_000,
  });
  assert.equal(runs[0]?.rounds, 6);
  assert.equal(runs[0]?.toolCalls, 14);
  runs = reduceSubruns(runs, {
    type: "subagent_step",
    run_id: "r1",
    tool: "vault_search",
    summary: "30_规范/**",
  });
  assert.equal(runs[0]?.steps.length, 2);
  runs = reduceSubruns(runs, {
    type: "subagent_finished",
    run_id: "r1",
    agent: "research",
    status: "completed",
    rounds: 1,
    model: "mock-fast",
    input_tokens: 20_000,
    cached_tokens: 10_000,
    output_tokens: 1_000,
    denied_calls: 0,
    duration_ms: 9_000,
    summary_chars: 10,
    summary: "第二段摘要",
  });
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.segments, 2);
  assert.equal(runs[0]?.status, "done");
  assert.equal(runs[0]?.rounds, 6, "完成事件带段内轮次，需加到段基线上");
  assert.equal(runs[0]?.inputTokens, 100_000, "用量按 run 累计（两段相加）");
  assert.equal(runs[0]?.cachedTokens, 70_000);
  assert.equal(runs[0]?.outputTokens, 3_000);
  assert.equal(runs[0]?.summary, "第二段摘要");
  assert.equal(runs[0]?.segments, 2);
});

test("subrunDetailMeta / subrunUsageLine：rounds 只在触顶时出现；用量缺读数不伪造", () => {
  let runs = started("r1");
  runs = reduceSubruns(runs, {
    type: "subagent_progress",
    run_id: "r1",
    rounds: 4,
    tool_calls: 7,
    last_tool: "vault_read",
    elapsed_ms: 61_000,
  });
  const running = runs[0]!;
  assert.deepEqual(subrunDetailMeta(running, "zh"), ["模型 mock-fast", "7 步", "用时 1m01s"]);
  assert.equal(subrunUsageLine(running, "zh"), "", "还没有真读数时不出用量行");

  const done = reduceSubruns(runs, {
    type: "subagent_finished",
    run_id: "r1",
    agent: "research",
    status: "completed",
    rounds: 4,
    model: "mock-fast",
    input_tokens: 82_000,
    cached_tokens: 60_000,
    output_tokens: 2_400,
    denied_calls: 0,
    duration_ms: 61_000,
    summary_chars: 10,
  })[0]!;
  assert.deepEqual(subrunDetailMeta(done, "zh"), ["模型 mock-fast", "7 步", "用时 1m01s"]);
  assert.equal(subrunUsageLine(done, "zh"), "用量：输入 82k（缓存 60k）· 输出 2.4k");

  const stopped = reduceSubruns(runs, {
    type: "subagent_finished",
    run_id: "r1",
    agent: "research",
    status: "partial",
    stopped_by: "rounds",
    rounds: 8,
    model: "mock-fast",
    input_tokens: 10,
    cached_tokens: 0,
    output_tokens: 1,
    denied_calls: 0,
    duration_ms: 61_000,
    summary_chars: 0,
  })[0]!;
  assert.deepEqual(subrunDetailMeta(stopped, "zh"), [
    "模型 mock-fast",
    "7 步",
    "用时 1m01s",
    "用尽轮次预算（8 轮）",
  ]);
});

test("subrunUsageSummary：单模型桶不分桶、只给总量；多桶才按模型分组", () => {
  const single = subrunUsageSummary(
    { "mock-fast": { input: 118_000, cached: 74_000, output: 5_200, samples: 4, segments: 3 } },
    "zh",
  );
  assert.equal(single.grouped, false);
  assert.equal(single.rows.length, 1);
  assert.equal(single.rows[0]?.model, "");
  assert.match(single.rows[0]?.text ?? "", /118k/);
  assert.match(single.rows[0]?.text ?? "", /3 段/);

  const multi = subrunUsageSummary(
    {
      "mock-strong": { input: 44_000, cached: 28_000, output: 2_100, samples: 2, segments: 1 },
      "mock-fast": { input: 118_000, cached: 74_000, output: 5_200, samples: 4, segments: 3 },
      broken: { input: "nope" },
    },
    "zh",
  );
  assert.equal(multi.grouped, true);
  assert.deepEqual(multi.rows.map((row) => row.model), ["mock-fast", "mock-strong"]);

  assert.deepEqual(subrunUsageSummary(null, "zh"), { grouped: false, rows: [] });
});

test("parseLiveSubruns / mergeLiveSubruns：快照是在跑行的权威来源，切走期间收尾的不复活", () => {
  const live = parseLiveSubruns([
    {
      run_id: "r1",
      agent: "research",
      description: "梳理变更",
      model: "mock-fast",
      background: true,
      segment: 2,
      rounds: 3,
      tool_calls: 7,
      last_tool: "vault_read",
      elapsed_ms: 12_000,
    },
    { run_id: "", agent: "broken" },
    "not-an-object",
  ]);
  assert.equal(live.length, 1);
  assert.equal(live[0]?.runId, "r1");
  assert.equal(live[0]?.segments, 2);
  assert.equal(live[0]?.rounds, 3);
  assert.equal(live[0]?.toolCalls, 7);
  assert.equal(live[0]?.lastTool, "vault_read");
  assert.equal(live[0]?.elapsedMs, 12_000);
  assert.equal(live[0]?.status, "running");

  // 本地视图已有 steps / 摘要：快照合并保留它们（过程材料不在快照里）。
  let local = started("r1");
  local = reduceSubruns(local, {
    type: "subagent_step",
    run_id: "r1",
    tool: "vault_search",
    summary: "30_规范/**",
  });
  const merged = mergeLiveSubruns(local, live);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0]?.steps, [{ tool: "vault_search", summary: "30_规范/**" }]);
  assert.equal(merged[0]?.rounds, 3);

  // 快照没有它 = 已收尾：移除，不保留假的「运行中」。
  assert.deepEqual(mergeLiveSubruns(local, []), []);

  // 后台异常终态待确认的行不在 live 列表里，原样保留。
  let background = started("r2", { background: true });
  background = reduceSubruns(background, {
    type: "subagent_finished",
    run_id: "r2",
    agent: "research",
    status: "failed",
    rounds: 1,
    model: "mock-fast",
    input_tokens: 10,
    cached_tokens: 0,
    output_tokens: 2,
    denied_calls: 0,
    duration_ms: 900,
    summary_chars: 0,
  });
  const kept = mergeLiveSubruns(background, []);
  assert.equal(kept.length, 1);
  assert.equal(kept[0]?.status, "failed");

  // 陈旧快照：同一段的迟到回包（segments 不增）不得把已收尾的 run 复活成运行中。
  const stale = mergeLiveSubruns(background, [{ ...live[0]!, runId: "r2", segments: 1 }]);
  assert.equal(stale[0]?.status, "failed", "同一段号的迟到回包 MUST NOT 复活终态行");

  // 上一段已收尾、新段在跑（切走期间发生 resume）：同一身份续上、段数 +1、段基线建立。
  const resumed = mergeLiveSubruns(background, [{ ...live[0]!, runId: "r2", segments: 3 }]);
  assert.equal(resumed.length, 1);
  assert.equal(resumed[0]?.status, "running");
  assert.equal(resumed[0]?.segments, 3, "上一段是第 2 段 ⇒ 新段是第 3 段");
  assert.equal(
    resumed[0]?.rounds,
    background[0]!.rounds + 3,
    "跨段累计 = 上一段汇总 + 本段已到达的读数",
  );
  assert.notEqual(resumed[0]?.segmentBase, null);

  assert.deepEqual(parseLiveSubruns(null), []);
});

test("parseSubrunRuns / mergeTerminalSubruns：后台异常切回后仍进控制区；跨段 live 以汇总为基线", () => {
  const records = parseSubrunRuns([
    {
      run_id: "r1",
      agent: "research",
      description: "后台两段",
      model: "mock-fast",
      background: true,
      status: "partial",
      stopped_by: "tokens",
      rounds: 5,
      segments: 1,
      input_tokens: 100,
      cached_tokens: 40,
      output_tokens: 7,
      duration_ms: 1200,
      tool_calls: 9,
    },
    {
      run_id: "r2",
      agent: "scribe",
      description: "前台完成",
      model: "mock-fast",
      background: false,
      status: "completed",
      rounds: 2,
      segments: 1,
      input_tokens: 10,
      cached_tokens: 0,
      output_tokens: 2,
      duration_ms: 900,
      tool_calls: 3,
    },
    { run_id: "bad", status: "running" },
  ]);
  assert.deepEqual(records.map((run) => run.runId), ["r1", "r2"], "running 记录跳过、身份缺失丢弃");
  assert.equal(records[0]?.status, "partial");
  assert.equal(records[0]?.stoppedBy, "tokens");
  assert.equal(records[0]?.background, true);

  // 切回后（本地视图为空）后台异常必须进入进展条并保留到确认；前台完成不进。
  const merged = mergeTerminalSubruns([], records);
  assert.deepEqual(
    taskAreaRuns(merged, new Set()).map((run) => run.runId),
    ["r1"],
  );
  assert.deepEqual(taskAreaRuns(merged, new Set(["r1"])), []);

  // 第二段在切走期间 resume：live 段以 r1 的逐 run 汇总为基线累计（rounds / steps / tokens）。
  const live = parseLiveSubruns([
    {
      run_id: "r1",
      agent: "research",
      description: "后台两段",
      model: "mock-fast",
      background: true,
      segment: 2,
      rounds: 2,
      tool_calls: 3,
      elapsed_ms: 500,
    },
  ]);
  const resumed = mergeLiveSubruns(merged, live);
  const run = resumed.find((item) => item.runId === "r1")!;
  assert.equal(run.status, "running");
  assert.equal(run.rounds, 7, "第一段 5 轮 + 第二段已到达的 2 轮");
  assert.equal(run.toolCalls, 12);
  assert.equal(run.segments, 2);
  assert.equal(run.inputTokens, 100, "token 基线取上一段汇总（新段尚无收尾读数）");
  assert.deepEqual(run.segmentBase, {
    rounds: 5,
    toolCalls: 9,
    inputTokens: 100,
    cachedTokens: 40,
    outputTokens: 7,
  });
  assert.equal(run.elapsedMs, 500, "首次合并的用时取当前段快照（不是上一段 duration）");

  // 同一段的第二次快照：段内值推进，累计必须继续前进（MUST NOT 与累计值取 Math.max）。
  const second = mergeLiveSubruns(
    resumed,
    parseLiveSubruns([
      {
        run_id: "r1",
        agent: "research",
        description: "后台两段",
        model: "mock-fast",
        background: true,
        segment: 2,
        rounds: 3,
        tool_calls: 4,
        elapsed_ms: 1_500,
      },
    ]),
  );
  const progressed = second.find((item) => item.runId === "r1")!;
  assert.equal(progressed.rounds, 8, "上一段 5 + 本段当前 3");
  assert.equal(progressed.toolCalls, 13, "上一段 9 + 本段当前 4");
  assert.equal(progressed.elapsedMs, 1_500, "后续快照的用时同样取当前段");
  assert.equal(progressed.segments, 2);

  // 更早段的迟到快照不应用（段号回退 = 旧回包）。
  const staleSegment = mergeLiveSubruns(
    second,
    parseLiveSubruns([
      {
        run_id: "r1",
        agent: "research",
        description: "后台两段",
        model: "mock-fast",
        background: true,
        segment: 1,
        rounds: 9,
        tool_calls: 9,
        elapsed_ms: 99_000,
      },
    ]),
  );
  const untouched = staleSegment.find((item) => item.runId === "r1")!;
  assert.equal(untouched.rounds, 8);
  assert.equal(untouched.elapsedMs, 1_500);
});

test("mergeRestoredEnvelopes：同一 run 的两段恢复信封合并为一个身份（段数/累计/最近段终态）", () => {
  const segment1 = {
    ok: true,
    status: "partial",
    agent: "research",
    run_id: "r1",
    segment: 1,
    call_id: "call-a",
    background: false,
    model: "mock-fast",
    stopped_by: "tokens",
    rounds: 5,
    duration_ms: 90_000,
    tool_calls: { vault_read: 7, vault_search: 2 },
    usage: { input_tokens: 80_000, cached_tokens: 60_000, output_tokens: 2_000 },
    summary: "第一段摘要",
  };
  const segment2 = {
    ok: true,
    status: "completed",
    agent: "research",
    run_id: "r1",
    segment: 2,
    call_id: "call-b",
    background: false,
    model: "mock-fast",
    rounds: 3,
    duration_ms: 40_000,
    tool_calls: { vault_read: 1, vault_search: 3 },
    usage: { input_tokens: 20_000, cached_tokens: 10_000, output_tokens: 1_000 },
    summary: "第二段摘要",
  };
  const merged = mergeRestoredEnvelopes(segment1, segment2);
  assert.equal(merged.segment, 2, "段数取最近段");
  assert.equal(merged.status, "completed", "终态取最近段");
  assert.equal(merged.stopped_by, undefined, "上一段的触顶原因不延续");
  assert.equal(merged.rounds, 8, "rounds 跨段求和");
  assert.deepEqual(merged.tool_calls, { vault_read: 8, vault_search: 5 }, "steps 跨段求和");
  assert.equal(merged.duration_ms, 130_000);
  assert.deepEqual(merged.usage, {
    input_tokens: 100_000,
    cached_tokens: 70_000,
    output_tokens: 3_000,
  });
  assert.equal(merged.summary, "第二段摘要");
  assert.equal(merged.call_id, "call-b");

  // 反向顺序（旧段迟到）仍以更大的 segment 为最近段。
  const reversed = mergeRestoredEnvelopes(segment2, segment1);
  assert.equal(reversed.segment, 2);
  assert.equal(reversed.status, "completed");
  assert.equal(reversed.summary, "第二段摘要");
});

test("isLiveSubrun：只有运行中 / 等待批准算在跑", () => {
  const [run] = started("r1");
  assert.equal(isLiveSubrun(run!), true);
  assert.equal(isLiveSubrun({ ...run!, status: "waiting" }), true);
  assert.equal(isLiveSubrun({ ...run!, status: "partial" }), false);
  assert.equal(isLiveSubrun({ ...run!, status: "failed" }), false);
});


test("autoWakeAlertText：chain_limit / stopped 两种文案 + 已继续结果句；未触顶为 null", () => {
  assert.equal(autoWakeAlertText(null, 5, false, "zh"), null);
  assert.equal(
    autoWakeAlertText("chain_limit", 5, false, "zh"),
    "自动回合已达上限（5）：后续后台结果只上屏，等你发言后处理。",
  );
  assert.equal(
    autoWakeAlertText("stopped", 5, false, "zh"),
    "你停止了自动回合：后续后台结果只上屏，不再自动唤醒。",
  );
  assert.equal(
    autoWakeAlertText("stopped", 5, true, "zh"),
    "已继续：链计数清零，已按待处理通知起一个回合",
  );
  assert.match(autoWakeAlertText("chain_limit", 5, false, "en") ?? "", /limit \(5\)/);
});

test("subrunStatusWord / subrunStoppedByWord：词表唯一，未知原因原样返回", () => {
  assert.equal(subrunStatusWord("waiting", "zh"), "等待批准");
  assert.equal(subrunStatusWord("done", "en"), "Completed");
  assert.equal(subrunStoppedByWord("tokens", "zh"), "token 预算");
  assert.equal(subrunStoppedByWord("quota", "en"), "quota exhausted");
  assert.equal(subrunStoppedByWord("mystery", "zh"), "mystery", "未知原因不吞信息");
});

test("subrunUsageRows：按模型分桶成读数行，坏桶跳过、键序确定", () => {
  const rows = subrunUsageRows(
    {
      "mock-strong": { input: 44_000, cached: 28_000, output: 2_100, samples: 2, segments: 1 },
      "mock-fast": { input: 118_000, cached: 74_000, output: 5_200, samples: 4, segments: 3 },
      broken: { input: "nope" },
    },
    "zh",
  );
  assert.deepEqual(rows.map((row) => row.model), ["mock-fast", "mock-strong"]);
  assert.match(rows[0]?.text ?? "", /118k/);
  assert.match(rows[0]?.text ?? "", /3 段/);
  assert.deepEqual(subrunUsageRows(null), []);
});

test("formatDuration：秒 / 分秒 / 时分的短串", () => {
  assert.equal(formatDuration(21_000), "21s");
  assert.equal(formatDuration(72_000), "1m12s");
  assert.equal(formatDuration(3_900_000), "1h05m");
  assert.equal(formatDuration(-5), "0s");
});

test("通知：单条点名 agent / 多条说合并；正文行带状态与摘要；展示串可还原", () => {
  const single = noticeRunsOf([
    { run_id: "r1", agent: "research", description: "梳理变更", status: "completed", stopped_by: null, summary: "结论一行" },
  ]);
  assert.equal(noticeHeadline(single, "zh"), "后台任务完成 · research");
  assert.equal(noticeLineText(single[0]!, "zh"), "research · 梳理变更 — 已完成 — 结论一行");

  const merged = noticeRunsOf([
    { run_id: "r1", agent: "research", description: "梳理变更", status: "partial", stopped_by: "tokens", summary: "部分" },
    { run_id: "r2", agent: "scribe", description: "落成笔记", status: "completed", stopped_by: null, summary: "" },
  ]);
  assert.equal(noticeHeadline(merged, "zh"), "2 个后台任务完成 · 已合并为一条通知");
  assert.equal(noticeLineText(merged[0]!, "zh"), "research · 梳理变更 — 部分结果（token 预算） — 部分");

  // 快照恢复路径：后端展示串 → 结构（解析失败时调用方回落原文，不丢内容）。
  const restored = parseNoticeDisplayText(
    [
      "以下是后台任务的完成通知，不是用户发言。",
      "- research（梳理变更）：partial（tokens） — 结论一行",
      "- scribe（落成笔记）：completed",
      "请简要说明结果与建议的下一步。",
      "",
      "[lumir:auto_notice wake_batch=wb-1]",
    ].join("\n"),
  );
  assert.equal(restored.length, 2);
  assert.equal(restored[0]?.agent, "research");
  assert.equal(restored[0]?.description, "梳理变更");
  assert.equal(restored[0]?.status, "partial");
  assert.equal(restored[0]?.stoppedBy, "tokens");
  assert.equal(restored[0]?.summary, "结论一行");
  assert.equal(restored[1]?.status, "completed");
  assert.deepEqual(parseNoticeDisplayText("没有结构的一段话"), []);
});

test("parseApprovalSource：interactive / subrun 两态，缺 run_id 的 subrun 丢弃", () => {
  assert.deepEqual(parseApprovalSource({ kind: "interactive" }), { kind: "interactive" });
  assert.deepEqual(parseApprovalSource({ kind: "subrun", agent: "research", run_id: "r1", description: "任务" }), {
    kind: "subrun",
    agent: "research",
    run_id: "r1",
    description: "任务",
  });
  assert.equal(parseApprovalSource({ kind: "subrun", agent: "research" }), null);
  assert.equal(parseApprovalSource(undefined), null);
});
