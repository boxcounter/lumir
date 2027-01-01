---
# change add-harness-new-session-key-jan01：⌘⇧N 新建 harness 会话的真机链路。
#
# 判据分三段：
#   ① 默认配置下 ⌘⇧N 不再切行号：配置文件里 line_numbers 仍是 off；
#   ② pane 收起时按 ⌘⇧N：pane 打开、旧会话的提问不在 transcript 里、空态 tips 在场（含第 3 条「新建会话」，
#      change add-harness-new-session-tip-jan01）；
#   ③ 新建成功后焦点在 composer——用真实键盘键入 sentinel，必须落进 composer 的 AXTextArea
#      且 transcript 仍是空态（没有发送）。焦点若留在正文，sentinel 会进正文、node 判据落空。
id: "1370-harness-new-session-key"
item: 1370
tier: full
title: ⌘⇧N 新建 harness 会话：pane 未开先开、旧对话清空、焦点进 composer；默认不再切行号
open: harness-note.md
marker: "HNL-ALPHA"
config:
  lineNumbers: off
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

  - name: 输入提问（产生一段旧对话）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|nskold" }
    text: "nskold"
  - name: 发送
    do: key
    key: enter
  - name: 等回答到达且回合收口
    do: waitFor
    waitFor:
      has: ["验收回答：上下文已收到。"]
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 30000

  - name: ⌘⇧A 收起 pane（验「pane 未开先开」）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: pane 已收起
        ax: { not: "/AXButton \\(发送\\)/" }

  - name: 建立编辑器焦点（⌘⇧N 从正文发起）
    do: clickEditor
    expect:
      - label: 焦点在编辑器正文里
        ax: { focused: "AXTextArea" }

  - name: ⌘⇧N 打开 pane 并新建会话（WKWebView 下该组合可达的主判据）
    do: keys
    keys: ["cmd+shift+n"]
  - name: 等新会话空态
    do: waitFor
    waitFor:
      has: ["选择并切换。", "/AXButton \\(发送\\)/"]
      not: ["验收回答：上下文已收到。"]
    timeoutMs: 20000
    expect:
      - label: 旧对话不在 transcript 里
        ax: { not: "验收回答：上下文已收到。" }
      - label: 空态 tips 第 3 条「新建会话」在场（change add-harness-new-session-tip-jan01）
        ax: { has: "开始新的对话。" }
      - label: ⌘⇧N 没有切行号（配置仍是 off）
        file: { path: env:config.json, has: "\"line_numbers\": \"off\"" }
      - shot: 01-新建后

  # 不给任何点击：只发真实键盘字符。焦点没在 composer 时 sentinel 不会落进 composer。
  - name: 键入 sentinel（真实键盘通道）
    do: keys
    keys: ["n", "s", "k", "q", "z"]
    gapMs: 60

  - name: 核对 sentinel 落进 composer 且没有发送
    do: sleep
    ms: 300
    expect:
      - label: sentinel 在 composer 的 AXTextArea 里（焦点真的在 composer）
        node: { role: AXTextArea, name: "nskqz", present: true }
      - label: 正文没有被键入 sentinel
        editor: { not: "nskqz" }
      - label: transcript 仍是空态（没有发送）
        ax: { has: "选择并切换。" }
      - shot: 02-sentinel-落点
---

# 1370-harness-new-session-key —— ⌘⇧N 新建会话的真机可达性

## 本场景在验什么

change add-harness-new-session-key-jan01 的真机半边：Chromium 视觉场景
（`tests/visual/scenes/harness-new-session-key-jan01.spec.ts`）已钉住与 ＋ 钮同一路径、composer 保留、
失败不抢焦点；本场景只验 Chromium 验不到的三件事——WKWebView 不预占 ⇧⌘N、pane 收起时真实键盘能
打开并新建、新建后真实键盘输入落在 composer。

## 断言口径

- 「旧对话不在」用 mock 回答原文的缺席判；它在同一轮先以正向 `waitFor` 出现过，缺席有区分度。
- 空态信号取空态 tips 第二条的说明全句「选择并切换。」（带句号）：它只出现在空态 tips 里。不用「展开或收起」——会话列表命令的标签也含这几个字，出现在 AX 树里就会在非空态下误绿。
- 空态 tips 第 3 条取说明全句「开始新的对话。」（带句号）：只出现在 Harness 空态 tips 里；旧会话在场时它不在 AX 树中，正向判有区分度。
- 焦点用真实键入的 sentinel 判（同场景 897）：不点击，只发键盘字符。
- 「不切行号」读 `env:config.json`：切换即回写，没有回写 = 没有切。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；mock 只回文案。
