---
id: "1326-cron-hourly-trigger"
item: 1326
tier: full
title: 小时级到点触发：错过多个应触发时刻只补最晚一个，该时刻不重复、更早时刻不回补（change add-cron-hourly-schedule-dec21）
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron.json"
  cron:
    tasks:
      - id: "acc-cron-hourly"
        name: "acc-cron-hourly"
        vault: "$vault"
        # 今日已过的一分钟 + every_hours = 1：网格是每个整点（分钟分量 = at 的分钟），今天更早的
        # 那些时刻此刻都已过点且从未触发——启动拉取只应补最晚一个。
        at: "$pastMinute"
        every_hours: 1
        prompt: "CRON-HOURLY-PROBE 小时级到点：只补最晚一个应触发时刻。"
        delivery: "notify-then-run"
        session: "new"
steps:
  - name: 启动后的拉取触发：只按最晚一个已过点的应触发时刻投递一条通知
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_notified, task: acc-cron-hourly, kind: trigger }
    timeoutMs: 60000
    expect:
      - label: 到点通知恰一条（今天错过的更早时刻不逐个补发）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '/^.*"event":"cron_notified".*"kind":"trigger".*$/', exact: 1 }
      - label: last_fired 是时刻形态（YYYY-MM-DD HH:MM，去重键由日期改为应触发时刻）
        file:
          path: "env:cron-state.json"
          has: '/"last_fired":\s*"\d{4}-\d{2}-\d{2} \d{2}:\d{2}"/'
      - label: 未点击 ⇒ 零运行
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 0 }

  # 纯负向等待：去重命中时 `cron::plan` 返回 `Plan::Idle`，磁盘上没有正向见证。40s ≈ 一个 30s tick，
  # 覆盖「定时器又投一次」与「更早时刻被回补」两条路径。
  - name: 有界负观察窗 40s：该时刻不重复、更早时刻不回补
    do: sleep
    ms: 40000
    expect:
      - label: 仍只有一条 trigger 通知
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '/^.*"event":"cron_notified".*"kind":"trigger".*$/', exact: 1 }
      - label: 也没有因此发起运行
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 0 }
      - shot: 小时级到点后的界面

  - name: 多次切前台（焦点触发不重复判定 / 不重复投递）
    do: focusWindow
  - name: 再切一次前台
    do: focusWindow
  - name: 有界负观察窗 3s：焦点触发不补投 / 不补跑
    do: sleep
    ms: 3000
    expect:
      - label: 焦点触发没有产生第二条 trigger 通知
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '/^.*"event":"cron_notified".*"kind":"trigger".*$/', exact: 1 }
      - label: 也没有因此发起运行
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 0 }

  - name: 重启应用（启动补触发必须被该时刻的去重挡住）
    do: restart
  - name: 重启后等启动补触发与 tick 评估
    do: sleep
    ms: 20000
    expect:
      - label: 重启后仍只有一条 trigger 通知（该时刻已触发；更早时刻不回补）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '/^.*"event":"cron_notified".*"kind":"trigger".*$/', exact: 1 }
      - label: 未点击 ⇒ 全程零运行
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 0 }
      - shot: 重启后的界面
---

# 1326-cron-hourly-trigger —— 小时级到点触发与「只补最晚一个」

## 本场景在验什么

一条 `at` = 今日已过时刻、`every_hours = 1` 的任务：应触发时刻集合是以 `at` 为相位、每隔一小时的
连续均匀网格（change add-cron-hourly-schedule-dec21）。应用启动时今天更早的那些时刻都已过点且从未
触发，判定只应补**最晚一个**：

1. `cron_notified(kind=trigger)` 恰一条（不逐个补发更早时刻）；
2. `cron-state.json` 的 `last_fired` 是时刻形态 `YYYY-MM-DD HH:MM`（schema 版本 2，去重键由本地
   日期改为应触发时刻）；
3. 该时刻不重复（tick / 焦点 / 重启三条触发源都不再投），更早时刻也不回补；
4. 未点击 ⇒ 全程零运行（`notify-then-run` 不花 token）。

## 等待口径

唯一能等的正向事件是第一条 `cron_notified`（`waitForFile`）；其后各段是纯负向等待——去重命中时
`cron::plan` 是 `Plan::Idle`，不落任何事件，因此留有界观察窗（40s 覆盖一个 tick、3s 覆盖焦点合并 +
落盘），不是猜时长。

## 边界

- 「跨日只补今天最晚一个、昨天不补」由单测钉死（`decide_fires_only_the_latest_due_moment_and_counts_missed`），
  真机上跨日要等一天，本场景不覆盖。
- 通知横幅在 DND 下不可见，判据是日志条数与状态文件。
