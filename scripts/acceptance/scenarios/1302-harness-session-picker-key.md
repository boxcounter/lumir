---
id: "1302-harness-session-picker-key"
item: 1302
tier: full
title: ⌘⇧H 会话浮层：pane 未开先开 → 浮层列出历史会话 → 键盘 Enter 恢复；再按收起
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
      - label: 空态 tips 第三条在场（change add-harness-session-picker-key-dec15）
        ax: { has: "选择并切换。" }

  - name: 输入提问（产生一个会话）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|hkeyalpha" }
    text: "hkeyalpha"
  - name: 发送
    do: key
    key: enter
  - name: 等回答到达且回合收口
    do: waitFor
    waitFor:
      has: ["验收回答：上下文已收到。"]
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 30000

  - name: 点「＋新会话」把源会话切成历史会话
    do: click
    target: { role: AXButton, name: "^新会话$" }
  - name: 等新会话空态
    do: waitFor
    waitFor:
      has: ["选择并切换。"]
    timeoutMs: 15000

  - name: ⌘⇧A 收起 pane（验「pane 未开先开」）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: pane 已收起
        ax: { not: "/AXButton \\(发送\\)/" }

  - name: ⌘⇧H 打开 pane 并展开会话浮层（WKWebView 下该组合可达的主判据）
    do: keys
    keys: ["cmd+shift+h"]
  - name: 等历史会话行出现
    do: waitFor
    waitFor:
      has: ["hkeyalpha"]
    timeoutMs: 15000
    expect:
      - label: pane 已打开
        ax: { has: "/AXButton \\(发送\\)/" }
      - shot: 01-浮层

  - name: Enter 恢复焦点项（键盘路径，不点击）
    do: key
    key: enter
  - name: 等恢复完成
    do: waitFor
    waitFor:
      has: ["/AXPopUpButton \\(hkeyalpha/"]
    timeoutMs: 15000
    expect:
      - label: 恢复后会话名以源会话提问开头
        ax: { has: "/AXPopUpButton \\(hkeyalpha/" }
      - shot: 02-恢复
---

# 1302-harness-session-picker-key —— ⌘⇧H 会话浮层的真机可达性

## 本场景在验什么

change add-harness-session-picker-key-dec15 的真机半边：Chromium 视觉场景
（`tests/visual/scenes/harness-session-picker-key-dec15.spec.ts`）已钉住 toggle、焦点与 composer
不插字；本场景只验 Chromium 验不到的两件事——WKWebView 不预占 ⇧⌘H、键盘 Enter 在真实
AX 焦点下能恢复会话。

## 断言口径

- 浮层展开即持焦当前项（无当前项取第一项）；本场景只有一条历史会话，Enter 恢复的必是它。
- 恢复完成的正观测同场景 106：会话名钮（AXPopUpButton）名以 `hkeyalpha` 开头。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；mock 只回文案。
