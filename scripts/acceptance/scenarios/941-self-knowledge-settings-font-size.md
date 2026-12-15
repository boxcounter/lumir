---
id: "941-self-knowledge-settings-font-size"
item: 941
tier: full
title: Lumir 自身知识 · 「把字号调到 18」走 settings_update：批准卡显示 15 → 18 与需重启提示，采纳后文件只改该键（change add-harness-self-knowledge task 6.1，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
# 不预置 editor.font_size：默认配置的用户键缺席，卡上旧值取生效默认值 15 并标「默认」（r1 P3-1）。
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-self-knowledge-settings.json"
    web_access:
      enabled: false
# 最宽的档：任何档都问人的判据在这里最有区分度。
policy:
  tier: full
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
    target: { role: AXTextArea, name: "问点什么|sksettings" }
    text: "sksettings"
  - name: 发送
    do: key
    key: enter

  - name: 等批准卡出现（settings_update 任何档位都问人）
    do: waitFor
    waitFor:
      has: ["修改 Lumir 配置"]
    expect:
      - label: 卡问句（D1311）
        ax: { has: "修改 Lumir 配置" }
      - label: 逐条「键：旧值 → 新值」（D1307 + D1314）：editor.font_size：15（默认） → 18
        ax: { has: "editor.font_size：15（默认） → 18" }
      - label: 需重启提示（D1310）
        ax: { has: "需重启 Lumir 后生效" }
      - label: 判定依据：任何审批档位都需确认（D1306）
        ax: { has: "修改 Lumir 配置在任何审批档位下都需要你确认" }
      - label: 模型自述的理由在卡上
        ax: { has: "SKREASON 用户要求把字号调到 18" }
      - label: 批准窗内文件仍是旧值（未采纳不落盘）
        file: { path: "env:config.json", not: '/"font_size":\s*18/' }
      - shot: 01-配置修改批准卡

  - name: 点击采纳
    do: click
    target: { role: AXButton, name: "^采纳$" }

  - name: 等循环收尾
    do: waitFor
    waitFor:
      has: ["SK 字号已改为 18"]
    expect:
      - label: 文件里字号为 18
        file: { path: "env:config.json", has: '/"font_size":\s*18/' }
      - label: 配置确实变了
        file: { path: "env:config.json", changedSince: configBefore }
      - label: 工具回执 ok 且写明需重启（生效时机进回执）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: settings_update, has: { ok: true, restart_required: true } }
      - label: 采纳决定落了 sidecar
        file:
          path: "env:harness/sessions/*/*.jsonl"
          has: '/^.*"decision":"approved".*"tool":"settings_update".*$/'
      - shot: 02-采纳后
---

# 941-self-knowledge-settings-font-size —— 改字号经批准卡（tasks 6.1）

## 本场景在验什么

`settings_update`（`editor.font_size = 18`）→ 批准卡显示「editor.font_size：15（默认） → 18」+ 需重启提示 + 判定依据 →
采纳 → `config.json` 里字号为 18，工具回执 `restart_required: true`。

## 区分度

- 不预置 `editor.font_size`（默认配置形态）：文件里没有该键，卡上旧值是生效默认值 15 并标「默认」，不是「未设置」；
- 批准窗内文件不含 18、采纳后含 18，且 `changedSince` 基线证明发生了一次写；
- 生效时机是回执字段（不靠模型转述）。
