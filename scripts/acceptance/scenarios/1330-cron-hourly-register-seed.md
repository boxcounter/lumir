---
id: "1330-cron-hourly-register-seed"
item: 1330
tier: full
title: 小时级注册种子：已过点注册写「最晚一个 ≤ 现在的应触发时刻」，切前台 / 重启都不补发（change add-cron-hourly-schedule-dec21）
open: harness-note.md
marker: "HNL-ALPHA"
# 对照组（acc-cron-control，启动即到点）是本场景的**区分度正观测**：它证明调度线程在跑、
# 到点通知会投递、日志通路通着。注册任务（acc-cron-hourly-skip）的 at 是「今日已过」——
# 注册时写种子，此后多次切前台 + restart 都不得投递。
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron-hourly-register.json"
  cron:
    tasks:
      - id: "acc-cron-control"
        name: "acc-cron-control"
        vault: "$vault"
        at: "$pastMinute"
        prompt: "CRON-CONTROL-PROBE 对照组：到点投通知。"
        delivery: "notify-then-run"
        session: "new"
steps:
  - name: 启动后的拉取触发：对照组照常投递（正观测）
    do: sleep
    ms: 30000
    expect:
      - label: 对照组到点通知已投递（调度线程与日志通路活着的证据）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_notified, task: acc-cron-control, kind: trigger }
      - label: 注册任务此刻还不存在（本场景从「只有对照组」的状态起）
        file: { path: "env:config.json", not: "acc-cron-hourly-skip" }

  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 抢前台（键盘注入的前台纪律）
    do: focusWindow
    retries: 4

  - name: 输入「建一条每小时跑、今天已过点的任务」并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|cronhourly" }
    text: "cronhourly"
  - name: 发送
    do: key
    key: enter

  - name: 等批准卡出现
    do: waitFor
    waitFor:
      has: ["要执行这次 cron_task_create 调用吗？"]
    expect:
      - label: 批准卡问句在场
        ax: { has: "要执行这次 cron_task_create 调用吗？" }
      # 小时级不以「今天」为粒度：every_hours 在场时批准卡读 D1476（src/harness-panel.ts:1937-1946 的 noteKey），
      # 每日口径的 D534 只在没有 every_hours 时才出现（src/copy-data.ts:3721-3727）。
      - label: 小时级口径：创建前错过的不会补跑，从下一个计划时间开始（D1476，every_hours 在场）
        ax: { has: "创建前错过的不会补跑，从下一个计划时间开始" }
      - label: prompt 全文在卡上
        ax: { has: "CRON-HOURLY-SKIP-PROBE 小时级注册种子：已过时刻不该再响。" }
      - shot: 01-已过点批准卡

  - name: 采纳注册
    do: click
    target: { role: AXButton, name: "^采纳$" }

  - name: 等循环收尾
    do: waitFor
    waitFor:
      has: ["任务已注册，已过时刻不再补发。"]
    expect:
      - label: 注册即写种子（last_fired = 最晚一个已过点的应触发时刻，时刻形态）
        file:
          path: "env:cron-state.json"
          has: '/"acc-cron-hourly-skip":\s*\{\s*"last_fired":\s*"\d{4}-\d{2}-\d{2} \d{2}:\d{2}"/'
      - label: 配置里带 every_hours（小时级任务经对话注册）
        file: { path: "env:config.json", has: '"every_hours": 1' }
      - label: 两条任务都在（新增不覆盖对照组）
        file: { path: "env:config.json", has: '"id": "acc-cron-hourly-skip"' }
      - label: 对照组仍在配置里
        file: { path: "env:config.json", has: '"id": "acc-cron-control"' }
      - shot: 02-注册后

  # 诊断日志是异步批量落盘（200ms 静默期）：UI 回执到了不等于这一行已在盘上，等它落盘再断言。
  - name: 等注册诊断事件落盘（cron_task_registered）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_task_registered, task: acc-cron-hourly-skip, skip_today: "true" }
    timeoutMs: 20000
    expect:
      - label: 注册诊断事件：cron_task_registered(skip_today=true)，调度要素带 every_hours
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_task_registered, task: acc-cron-hourly-skip, skip_today: "true", every_hours: "1" }

  - name: 切前台（焦点拉取触发，评估一次）
    do: focusWindow
    retries: 4
  - name: 再切一次前台
    do: focusWindow
    retries: 4

  - name: 重启应用（启动补触发必须被注册种子挡住）
    do: restart

  - name: 重启后等启动补触发与 tick 评估
    do: sleep
    ms: 20000
    expect:
      - label: 注册任务全程零通知（多次切前台 + 重启都不补发已过时刻）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '/cron_notified[^}]*acc-cron-hourly-skip/', exact: 0 }
      - label: 对照组也只投递过一次（该时刻已触发，正观测仍在）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '/cron_notified[^}]*acc-cron-control/', exact: 1 }
      - label: 未点击 ⇒ 全程零运行
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 0 }
      - shot: 03-重启后
---

# 1330-cron-hourly-register-seed —— 小时级注册种子

## 本场景在验什么

在对话里注册一条 `at` = 今日已过、`every_hours = 1` 的任务：批准卡如实给出小时级口径的「创建前错过的
不会补跑，从下一个计划时间开始」（D1476），采纳后写种子——`last_fired` = **最晚一个 ≤ 现在的应触发时刻**（时刻形态
`YYYY-MM-DD HH:MM`），把现在及之前的所有应触发时刻视为已播种。此后多次切前台与 `restart` 都
不得为已过时刻投递通知，下一个未来时刻起正常派发。

## 区分度（负向断言的正观测）

「零通知」在调度线程完全没跑时也成立，因此配置里预置一条**对照组**（`acc-cron-control`，今日已过
时刻、启动即到点）：它的 `cron_notified` 必须恰投递一次。这一条同时证明线程在跑、到点判定成立、
日志在记；两条任务按任务 id 分开计数，「有 / 没有」因此有区分度。

## `at` 与时间口径

fixture 里的 `at` 写 `$pastMinute`（写入配置时刻的前一分钟），对照组同理；两者都不写死时刻，跨天
重跑成立。`every_hours` 由模型在工具参数里给出（fixture 静态 JSON），落到配置后由 `--check` 与
本场景的 `config.json` 断言共同钉住。

## 环境与边界

合成 vault + 隔离 `XDG_CONFIG_HOME`；通知横幅不上屏也能判定（判据是应用日志与状态文件）。
