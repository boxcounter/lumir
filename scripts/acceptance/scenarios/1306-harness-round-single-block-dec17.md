---
id: "1306-harness-round-single-block-dec17"
item: 1306
tier: full
title: 一轮回复只有一个 Agent 块：正文 → 工具 → 正文按发生序，且只有一组操作行
open: harness-note.md
marker: "HNL-ALPHA"
# change harness-composer-and-tips-dec17 的真机半边（(b) 段）。沿用 103 的 mock 脚本（ORD1 + vault_read → ORD2）：
# 一轮的正文与工具必须在同一条 Agent 消息里按发生序排列，复制钮 = 每条终态消息一个（用户 1 + Agent 1 = 2），
# 即这一轮没有被拆成多条 Agent 消息。工具摘要行与 Thinking 同缩进、无分隔线的几何判据归
# tests/visual/scenes/harness-composer-tips-dec17.spec.ts（真机 AX 读不到这类像素级读数）。
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-tool-order.json"
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 空闲态：发送钮在场
        ax: { has: "/AXButton \\(发送\\)/" }
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|blk1" }
    text: "blk1"
  - name: 发送
    do: key
    key: enter
  - name: 等工具循环跑完
    do: waitFor
    waitFor:
      has: ["ORD2-最终答案在工具之后。"]
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 30000
    expect:
      - label: 有序：ORD1 → 工具行 → ORD2（同一轮的发生序）
        ax:
          has: '/ORD1-先读文件再回答。[\s\S]*vault_read[\s\S]{0,200}?AXButton \(harness-note\.md\)[\s\S]*ORD2-最终答案在工具之后。/'
      - label: 一轮一块：复制钮只有用户消息 1 + 这一轮 Agent 消息 1（没有被拆成多条 Agent 消息）
        ax: { count: { pattern: "AXButton (复制消息)", exact: 2 } }
      - shot: 01-一轮一块
---

# 1306-harness-round-single-block-dec17

## 在验什么

live 路径的一轮回复是一个 Agent 块（正文 / 工具交错、一组操作行）。**快照恢复路径**的同构（一轮 = 一块、复制源 A+B、
时刻取首个 assistant 记录）由 chromium / webkit-realua 的 spec 用 harness_state 快照 fixture 判；真机重载 webview
的操作成本高，本场景不做，如实标「恢复路径未在真机验」。

## 未覆盖（如实）

本场景在本次实现中尚未做真机 PASS 运行（实现 worker 无桌面会话），状态写作「未验」。
