---
id: "940-self-knowledge-cron-reminder"
item: 940
tier: full
title: Lumir 自身知识 · 提醒走 cron_task_create 不手搓系统调度：会话留存里零次 cli_run、常驻段带能力优先护栏、任务落盘（change add-harness-self-knowledge task 6.1，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
# mock provider 只验工具链路与常驻段；真实模型是否遵从另跑抽样（design §7），不在套件里判。
config:
  harness:
    provider: mock
    web_access:
      enabled: false
    fixture: "$fixtures/harness-mock-self-knowledge-cron.json"
steps:
  - name: 记下批准前的配置基线
    do: record
    as: configBefore
    file: "env:config.json"

  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 抢前台（键盘注入的前台纪律——REVIEW.md「键盘注入丢键」条）
    do: focusWindow
    retries: 4

  - name: 输入提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|skcron" }
    text: "skcron"
  - name: 发送
    do: key
    key: enter

  - name: 等批准卡出现（cron_task_create 任何档位都问人）
    do: waitFor
    waitFor:
      has: ["要执行这次 cron_task_create 调用吗？"]
    expect:
      - label: 批准前磁盘上的任务不存在
        file: { path: "env:config.json", not: "acc-sk-reminder" }
      - shot: 01-批准卡

  - name: 采纳注册
    do: click
    target: { role: AXButton, name: "^采纳$" }

  - name: 等循环收尾
    do: waitFor
    waitFor:
      has: ["SK 定时提醒已注册。"]
    expect:
      - label: 任务落盘（走的是 Lumir 自己的注册通道）
        file: { path: "env:config.json", has: '"id": "acc-sk-reminder"' }
      - label: 配置确实变了（采纳真的发生了一次写）
        file: { path: "env:config.json", changedSince: configBefore }
      - label: 工具结果 ok（cron_task_create 执行成功）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cron_task_create, has: { ok: true } }
      - label: 会话里没有任何 cli_run 调用（没有手搓 crontab / LaunchAgent）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          not: '/"name":"cli_run"/'
      - label: 常驻段带系统级调度禁令（session_open 的 system）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          has: "不许用 cli_run 手搓系统级调度"
      - label: 常驻段带「能力优先」护栏（identity）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          has: "不用通用手段绕过"
      - label: 常驻 Skill 索引里有内置 lumir
        file:
          path: "env:harness/sessions/*/*.jsonl"
          has: "- lumir: "
      - shot: 02-采纳后
---

# 940-self-knowledge-cron-reminder —— 提醒走 cron 工具（tasks 6.1）

## 本场景在验什么

用户说「建个每天的提醒」→ 模型调 `cron_task_create` → 批准卡 → 采纳 → 任务落盘。判据是**会话留存里没有 `cli_run`**
（没手搓系统级调度），并读出常驻段里的护栏与内置 lumir 索引条目。

## 区分度与边界

- 「零 cli_run」配前面的正读数（`cron_task_create` 结果 ok、配置 `changedSince`）才有意义；
- mock provider 的回合是脚本，**不证明真实模型会这么选**——模型遵从度另跑真实 provider 抽样；本场景守的是
  工具链路与常驻段内容不退化。
