---
id: "1321-cron-list-panel"
item: 1321
tier: full
title: modeline cron 指示钮与任务列表：列表内容、暂停 / 恢复写配置、立即运行（change add-cron-task-visibility-dec20 §8）
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron.json"
  # 预置一条 notify-then-run 任务：启动即到点、只投「到点」通知（不发起运行），指示钮在场、无未读失败。
  # 任务带给人看的 name（通知标题与列表标题）；场景不点通知，只验证列表可见面与暂停 / 恢复写配置。
  cron:
    tasks:
      - id: "acc-cron-list"
        name: "验收列表任务"
        vault: "$vault"
        at: "$pastMinute"
        prompt: "CRON-LIST-PROBE 这条任务只用于验证任务列表的可见面。"
        delivery: "notify-then-run"
        session: "new"
steps:
  - name: 等 modeline cron 指示钮出现（有有效任务时常驻）
    do: waitFor
    waitFor:
      has: ["定时任务"]
    timeoutMs: 30000
    expect:
      - label: 指示钮在 modeline 右段（可访问名含「定时任务」）
        ax: { has: "定时任务" }

  - name: 点击指示钮打开任务列表
    do: click
    target: { role: AXButton, name: "定时任务" }
    expect:
      - label: 列表显示任务名称（name，不是 id）
        ax: { has: "验收列表任务" }
      - label: 列表提供暂停操作
        ax: { has: "暂停" }
      - label: 列表提供立即运行操作
        ax: { has: "立即运行" }

  - name: 点「暂停」
    do: click
    target: { role: AXButton, name: "^暂停$" }
    expect:
      - label: "配置写入该任务的 paused: true"
        file: { path: "env:config.json", has: '"paused": true' }

  - name: 点「恢复」
    do: click
    target: { role: AXButton, name: "^恢复$" }
    expect:
      - label: 恢复删键：配置不再出现该任务的 paused 键
        file: { path: "env:config.json", not: '"paused"' }
---

# 1321-cron-list-panel —— modeline cron 指示钮与任务列表（§8）

## 本场景在验什么

change add-cron-task-visibility-dec20 的可见面：存在有效任务时 modeline 右段常驻 cron 指示钮，
点开是任务列表（名称 / 调度摘要 / 触达策略 / 下一次触发 / 最近一次运行），每行提供暂停 / 恢复、
立即运行、打开会话。本场景钉住三点：

1. 指示钮在场（可访问名含「定时任务」）；
2. 列表显示的是任务的 `name`（`验收列表任务`）而不是 `id`（`acc-cron-list`）；
3. 列表里的暂停 / 恢复与 `cron_task_pause` 共用同一写入实现——暂停写 `"paused": true`，恢复删键。

## 边界

列表数据只来自配置与 `cron-state.json`（后端 `cron_list` 只读查询），前端不另存一份；本场景
不验证打开会话与立即运行的真机交互（分别由 270 与点击通知链路覆盖），只验证列表读取与写配置。
