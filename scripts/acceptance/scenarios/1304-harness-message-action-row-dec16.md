---
id: "1304-harness-message-action-row-dec16"
item: 1304
tier: full
title: 消息操作行在消息底部：终态才出现时间 + 复制（+ 最后一条用户消息的撤回），流式中无该轮操作行
open: harness-note.md
marker: "HNL-ALPHA"
# change move-harness-message-actions-dec16 的真机半边。mock 用分片流（chunk_delay_ms 6000）：
# 两片之间就是「流式中」窗口——此刻本轮 assistant 消息不得有操作行（复制钮只有用户那一个）；
# done 后复制钮 1→2（操作行出现 = 该轮结束信号）。两轮之后复制钮 = 每条终态消息一个（4），
# 而撤回钮恒只有最后一条用户消息那一个（1）。流中停止后「已停止」与复制钮一并出现在被停止消息的
# 操作行（6 个复制钮）。可见性 / 隐藏几何与「同一行」DOM 落位归 chromium / webkit-realua 的
# tests/visual/scenes/harness-message-action-row-dec16.spec.ts；本场景只判真机 AX 可观测的面。
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-stream.json"
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位（发送钮）
        ax: { has: "/AXButton \\(发送\\)/" }
      - shot: 00-起始态

  - name: 输入第一问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|rowone" }
    text: "rowone"
  - name: 发送第一问
    do: key
    key: enter

  - name: 等第一片到达（流式中：本轮 assistant 尚无操作行）
    do: waitFor
    waitFor:
      has: ["STREAM-A 第一片。"]
    timeoutMs: 30000
    expect:
      - label: 流式中只有用户消息那一个复制钮（本轮 assistant 操作行尚未出现）
        ax: { count: { pattern: "AXButton (复制消息)", exact: 1 } }
      - label: 最后一条用户消息带撤回钮（唯一一条）
        ax: { count: { pattern: "AXButton (撤回这一轮)", exact: 1 } }
      - label: 阶段行已进入生成中
        ax: { has: "正在生成回复…" }
      - shot: 01-流式中无该轮操作行

  - name: 等第一轮完成
    do: waitFor
    waitFor:
      has: ["STREAM-C 第三片。"]
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 40000
    expect:
      - label: 终态后本轮 assistant 的操作行出现——复制钮 1 → 2（操作行出现 = 结束信号）
        ax: { count: { pattern: "AXButton (复制消息)", exact: 2 } }
      - label: 撤回钮仍只有最后一条用户消息那一个
        ax: { count: { pattern: "AXButton (撤回这一轮)", exact: 1 } }
      - label: 底部操作行的时间读数节点在（绝对时刻 MM-DD HH:mm，change harness-message-clock-dec17）
        node: { role: AXStaticText, name: '^([0-9]{4}-)?[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}(?![\s\S])', present: true }
      - shot: 02-终态操作行

  - name: 输入第二问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|rowtwo" }
    text: "rowtwo"
  - name: 发送第二问
    do: key
    key: enter
  - name: 等第二轮第一片（新一轮流式中）
    do: waitFor
    waitFor:
      has: ["STREAM-A 第一片。"]
    timeoutMs: 30000
    expect:
      - label: 新一轮流式中：前两轮 2 个 + 新用户消息 1 个 = 3，assistant 行尚未加
        ax: { count: { pattern: "AXButton (复制消息)", exact: 3 } }
      - label: 撤回钮仍只有一条（搬到新的最后一条用户消息）
        ax: { count: { pattern: "AXButton (撤回这一轮)", exact: 1 } }
  - name: 等第二轮完成
    do: waitFor
    waitFor:
      has: ["STREAM-C 第三片。"]
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 40000
    expect:
      - label: 第二轮终态：复制钮 3 → 4（每条消息一个操作行）
        ax: { count: { pattern: "AXButton (复制消息)", exact: 4 } }
      - label: 撤回钮仍只有最后一条用户消息那一个（不是每轮一个）
        ax: { count: { pattern: "AXButton (撤回这一轮)", exact: 1 } }
      - shot: 03-两轮终态

  - name: 输入第三问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|rowthree" }
    text: "rowthree"
  - name: 发送第三问
    do: key
    key: enter
  - name: 等第三轮第一片
    do: waitFor
    waitFor:
      has: ["STREAM-A 第一片。"]
    timeoutMs: 30000
  - name: 流中点停止
    do: click
    target: { role: AXButton, name: "^停止$" }
  - name: 等停止收口
    do: waitFor
    waitFor:
      has: ["已停止"]
    timeoutMs: 30000
    expect:
      - label: 被停止的 assistant 消息也带操作行（前两轮 4 + 新用户 1 + assistant 1 = 6）
        ax: { count: { pattern: "AXButton (复制消息)", exact: 6 } }
      - label: 「已停止」标注在场
        ax: { has: "已停止" }
      - shot: 04-已停止并入操作行
---
