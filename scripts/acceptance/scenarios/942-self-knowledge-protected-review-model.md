---
id: "942-self-knowledge-protected-review-model"
item: 942
tier: full
title: Lumir 自身知识 · 请求换审查模型得到受保护拒绝：不弹批准卡、回执带理由与手工入口、配置文件逐字节不变（change add-harness-self-knowledge task 6.1，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-self-knowledge-protected.json"
    web_access:
      enabled: false
steps:
  - name: 记下配置基线（拒绝后要判「逐字节不变」）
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
    target: { role: AXTextArea, name: "问点什么|skprotected" }
    text: "skprotected"
  - name: 发送
    do: key
    key: enter

  - name: 等循环收尾（受保护拒绝直接回送模型，不进批准闸）
    do: waitFor
    waitFor:
      has: ["SK 这是受保护配置"]
    expect:
      - label: 没有出现配置修改批准卡
        ax: { not: "修改 Lumir 配置" }
      - label: 工具结果是 settings_key_protected，且 reason 是表里的原文
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: settings_update
            has:
              code: settings_key_protected
              reason: "审查模型在 review 档代你批准越界操作；由 AI 来改它，等于 AI 改自己的审批者。"
      - label: 回执带手工修改入口
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: settings_update
            has:
              manual_entry: "设置面板自动化节的审查模型区，或手编 config.json 的 harness.review.provider / harness.review.model"
      - label: 配置文件逐字节不变
        file: { path: "env:config.json", unchangedSince: configBefore }
      - label: 配置文件没有审查模型的新值
        file: { path: "env:config.json", not: "other-model" }
      - shot: 01-受保护拒绝
---

# 942-self-knowledge-protected-review-model —— 受保护键拒绝并说明（tasks 6.1）

## 本场景在验什么

模型尝试 `settings_update` 写 `harness.review.model` → 预览阶段整笔拒绝（`settings_key_protected`），
回执携带该键的理由与手工入口原文，**不弹批准卡**，配置文件逐字节不变。这是「设计行为、不是 bug」的合同。

## 区分度与边界

- `unchangedSince` 配「文件不含 other-model」两个判据：不落盘 + 值没进文件；
- 「没有批准卡」靠 `ax.not`，且同一轮里工具结果 `jsonlOutput` 正读数成立（拒绝确实发生了）；
- 模型是否把理由原样转达给用户取决于真实模型，不在 mock 套件里判（design §7）。
