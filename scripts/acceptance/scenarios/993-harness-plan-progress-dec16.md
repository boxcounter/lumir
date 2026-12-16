---
id: "993-harness-plan-progress-dec16"
item: 993
tier: full
title: 计划工具 update_plan：模型调用成功落 JSONL、回合收尾后进展条收起（变体 A）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-update-plan.json"
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现
        ax: { has: "分隔条" }

  - name: 输入提问并发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|plan" }
    text: "plan"
  - name: 发送
    do: key
    key: enter

  - name: 等轮次定稿（update_plan → 回送 → PLN2）
    do: waitFor
    waitFor:
      has: ["PLN2-计划已建立并完成。"]
    timeoutMs: 30000
    expect:
      - shot: 01-定稿后
      - label: 首轮正文与定稿同轮共存
        ax: { has: "PLN1-先列计划。" }
      - label: JSONL 记下 update_plan 调用（wire 口径）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*"kind":"llm_response".*"id":"call_plan_1","name":"update_plan".*$/' }
      - label: 本轮结束且无子任务：进展条收起（不留常驻完成汇总）。断言针选进展条独有的 n/m 计数「0/2」——
          计划条目文案「读取笔记」也出现在 update_plan 工具行的参数摘要里，不能作针
        ax: { not: "0/2" }
---

# 993-harness-plan-progress-dec16 —— update_plan 与进展条收起

## 本场景在验什么

change `harness-plan-progress-dec16`：模型在交互回合里可调 `update_plan`（只读元工具、免批准），
调用进 wire 记录；回合收尾（done）后进展条按变体 A 收起，计划文案不再常驻。进展中的折叠 / 展开 /
待批变色等观感由 `tests/visual/scenes/harness-plan-progress-dec16.spec.ts` 的结构断言守护，
像素观感归 Alex 过目。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；update_plan 不写 vault。
