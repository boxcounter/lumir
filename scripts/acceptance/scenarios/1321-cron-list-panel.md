---
id: "1321-cron-list-panel"
item: 1321
tier: full
title: modeline cron 指示钮与任务面板 v2：面板结构、全部任务行内菜单的暂停 / 恢复写配置（change add-cron-task-visibility-dec20）
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron.json"
  # 预置一条 notify-then-run 任务：启动即到点、只投「到点」通知（不发起运行）。到点通知投递成功后
  # 该任务有一条 notified 记录 ⇒ 面板打开时它出现在「等你处理」与「今天」时间线里。
  # 任务带给人看的 name（通知标题与面板里的任务名）；场景不点通知，只验证面板结构与暂停 / 恢复写配置。
  cron:
    tasks:
      - id: "acc-cron-list"
        name: "验收列表任务"
        vault: "$vault"
        at: "$pastMinute"
        prompt: "CRON-LIST-PROBE 这条任务只用于验证任务面板的可见面。"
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

  - name: 点击指示钮打开任务面板
    do: click
    # 指示钮用 popover API，WKWebView 把它暴露成 AXPopUpButton；可访问名带状态（如「定时任务：有提醒等你处理」）。
    target: { role: AXPopUpButton, name: "^定时任务" }
    expect:
      - label: 面板显示任务名称（name，不是 id）
        ax: { has: "验收列表任务" }
      - label: 待处理提醒的主动作是「现在运行」（语义等同点击那条通知）
        ax: { has: "现在运行" }
      - label: 面板有「全部任务」折叠头（暂停 / 立即运行 / 打开会话收在行尾菜单里）
        ax: { has: "全部任务" }

  - name: 展开「全部任务」
    do: click
    target: { role: AXButton, name: "全部任务" }
    expect:
      - label: 任务行显示「频率 · 做法」
        ax: { has: "到点先提醒你" }

  - name: 打开任务行尾的「…」菜单
    do: click
    target: { role: AXPopUpButton, name: "更多操作：验收列表任务" }
    expect:
      - label: 菜单提供暂停
        ax: { has: "暂停" }
      - label: 菜单提供立即运行
        ax: { has: "立即运行" }

  - name: 点「暂停」
    do: click
    target: { role: AXMenuItem, name: "^暂停$" }

  - name: 等暂停写进配置（写盘异步，点完立刻断言会读到旧字节）
    do: waitForFile
    waitForFile: { path: "env:config.json", has: '"paused": true' }
    timeoutMs: 15000
    expect:
      - label: "配置写入该任务的 paused: true"
        file: { path: "env:config.json", has: '"paused": true' }

  - name: 再开一次菜单
    do: click
    target: { role: AXPopUpButton, name: "更多操作：验收列表任务" }
    expect:
      - label: 已暂停的任务提供恢复
        ax: { has: "恢复" }

  - name: 点「恢复」
    do: click
    target: { role: AXMenuItem, name: "^恢复$" }

  - name: 等恢复删键落地（删键异步；负向断言前留 2s 缺席窗口）
    do: sleep
    ms: 2000
    expect:
      - label: 恢复删键：配置不再出现该任务的 paused 键
        file: { path: "env:config.json", not: '"paused"' }
---

# 1321-cron-list-panel —— modeline cron 指示钮与任务面板 v2

## 本场景在验什么

change add-cron-task-visibility-dec20 的可见面（v2「今日动态」）：存在有效任务时 modeline 右段常驻
cron 指示钮，点开是任务面板——「等你处理」色块（只放需要用户动手的事项，主动作「现在运行」）、
「今天」时间线、「接下来」行、「近 7 天」按天汇总、「全部任务」（每任务一行，暂停 / 恢复、立即运行、
打开会话收在行尾「…」菜单里）。本场景钉住三点：

1. 指示钮在场（可访问名含「定时任务」）；
2. 面板显示的是任务的 `name`（`验收列表任务`）而不是 `id`（`acc-cron-list`）；
3. 行尾菜单里的暂停 / 恢复与 `cron_task_pause` 共用同一写入实现——暂停写 `"paused": true`，恢复删键。

## 边界

面板数据只来自配置与 `cron-state.json`（后端 `cron_list` 只读查询），前端不另存一份；本场景不验证
打开会话、立即运行与「现在运行」的真机交互（分别由 270 与点击通知链路覆盖），只验证面板读取与
写配置。无有效任务时没有任何入口（指示钮整颗隐藏、无空态面板），因此本场景必须预置任务。