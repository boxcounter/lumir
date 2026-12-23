---
id: "1331-cron-hourly-token-usage"
item: 1331
tier: full
title: 运行成本：运行记录带 token 用量，任务列表显示小时级调度摘要、每次用量与今日 token 求和（change add-cron-hourly-schedule-dec21）
config:
  harness:
    provider: mock
    # mock 回答带 usage（input 1000 / output 20）⇒ 每次运行的记录带 usage。
    fixture: "$fixtures/harness-mock-cron.json"
  cron:
    tasks:
      - id: "acc-cron-tokens"
        name: "验收用量任务"
        vault: "$vault"
        at: "$pastMinute"
        every_hours: 1
        prompt: "CRON-TOKEN-PROBE 这条任务用于验证运行成本可见。"
        delivery: "run-then-notify"
        session: "new"
steps:
  - name: 等定时运行到达终态
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_run_finished, ok: "true" }
    timeoutMs: 120000
    expect:
      - label: 定时运行恰一条（只补最晚一个应触发时刻）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 1 }
      - label: 运行记录带 usage（输入 1000 / 输出 20）
        file:
          path: "env:cron-state.json"
          has: '/"usage":\s*\{\s*"input_tokens":\s*1000,\s*"output_tokens":\s*20\s*\}/'
      - shot: 运行完成后的界面

  - name: 点击指示钮打开任务面板
    do: click
    target: { role: AXPopUpButton, name: "^定时任务" }
    expect:
      - label: 「今天」时间线显示该次运行的单次用量
        ax: { has: "本次用量 1020 tokens" }

  - name: 展开「全部任务」
    do: click
    target: { role: AXButton, name: "全部任务" }
    expect:
      - label: 任务行显示小时级调度摘要
        ax: { has: "每 1 小时（自 " }
      - label: 任务行显示今日 token 用量（一次运行 = 1000 + 20）
        ax: { has: "今日 1020 tokens" }
      - shot: 任务面板的今日用量

  - name: 打开任务行尾的「…」菜单
    do: click
    target: { role: AXPopUpButton, name: "更多操作：验收用量任务" }

  - name: 点「立即运行」（第二次运行：今日用量应按记录求和）
    do: click
    target: { role: AXMenuItem, name: "^立即运行$" }

  # 立即运行走交互会话槽位：没有可等的独立事件文件名，用有界观察窗等它发起并落终态。
  - name: 有界观察窗 45s：等第二次运行发起
    do: sleep
    ms: 45000
    expect:
      - label: 两次运行（定时 + 立即运行）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 2 }

  # 点完「立即运行」后任务面板仍开着（菜单动作不关面板），「全部任务」保持展开；读数随 cron:state 重取。
  # 2026-12-23 真机首跑：原写法「再点一次指示钮」把仍开着的面板关掉了，随后找不到「全部任务」。
  - name: 等第二次运行的终态读数进面板（面板仍开着、「全部任务」保持展开）
    do: waitFor
    waitFor:
      has: ["今日 2040 tokens"]
    timeoutMs: 60000
    expect:
      - label: 今日 token 用量按当日记录求和（1020 + 1020）
        ax: { has: "今日 2040 tokens" }
      - shot: 两次运行后的今日用量
---

# 1331-cron-hourly-token-usage —— 运行成本与错过留痕的可见面

## 本场景在验什么

change add-cron-hourly-schedule-dec21 的「运行成本与错过留痕」在真机上的三件事：

1. 运行记录带 `usage`（运行终态回执从会话用量捕获；mock fixture 每次回答 `input 1000 / output 20`）；
2. 任务列表显示小时级调度摘要（「每 N 小时（自 HH:MM 起）」）与每次运行的用量；
3. 「今日 token 用量」由当日记录**派生求和**（不另存累计字段）：一次运行 1020，两次运行 2040。

## 边界

- `missed`（只补最近一次时被跳过的时刻数）随运行时刻而变（午夜后第一小时可能为 0，缺省不落盘），
  真机上不做精确断言；其口径由单测钉死（`missed_is_persisted_only_for_scheduled_and_positive`）。
- 「立即运行」是手动来源（`manual`）：不带 `missed`，但带 `usage`，因此计入今日求和。
- 面板数据只来自配置与 `cron-state.json`（后端 `cron_list` 只读查询），前端不另存一份。
