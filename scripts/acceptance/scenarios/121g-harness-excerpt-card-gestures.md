---
# change fix-activatable-deviations-dec12（ADR 0010 对齐链第 4 环）：摘录引用卡片的拖拽 / ⌃ / ⌥-点击 / ⌥⏎ 不跳回。
# 编号按约定取 121g（item 取既有的 121）。
#
# **待真机时段（只写不跑）**：本场景由实现 mission 起草，没有在真机上执行过。首次真机跑需校准：
#   ① 卡片点击落点：卡片是 composer 内的 role=presentation 元素，没有稳定的 AX 名，按 composer 的 bbox 比例取点；
#   ② 跳回的落点与高亮不进 AX（编辑器选区与行装饰读不到）——判据用 editor.unchangedSince 守「编辑器内容 / 视口未被改动」，
#      跳回本身的正向对照看截图；
#   ③ 按住 ⌃ 时指针形状没有 AX 读数，截图留证、归 Alex 手感。
# 机器层（chromium + WebKit）的判据在 tests/visual/scenes/fix-activatable-deviations-dec12.spec.ts。
id: "121g-harness-excerpt-card-gestures"
item: 121
tier: full
title: 摘录引用卡片：卡内拖拽 / ⌃-点击 / ⌥-点击不跳回，末步普通点击跳回（对照）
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
      - label: composer 在位
        ax: { has: "问点什么" }
  - name: 先发一条提问建立 assistant 消息（拖选的选区目标）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|hme" }
    text: "hme"
  - name: 发送
    do: key
    key: enter
  - name: 等回答到达
    do: waitFor
    waitFor:
      has: ["验收回答：上下文已收到。"]
    expect:
      - label: assistant 消息已渲染
        ax: { has: "验收回答：上下文已收到。" }
  - name: 拖选编辑器正文造选区（摘录手势的前置）
    do: drag
    target: { x: 760, y: 170 }
    dx: 120
    dy: 0
    selection: "/AXButton \\(摘录到对话\\)/"
  - name: 点浮动钮把卡片放进 composer
    do: click
    target: { role: AXButton, name: "摘录到对话" }
  - name: 记编辑器内容基线
    do: record
    as: editor-before
    file: "harness-note.md"

  - name: 在卡片内按下、右移 10pt、松开（拖拽）
    do: drag
    target: { role: AXTextArea, name: "问点什么" }
    dx: 10
    dy: 0
    settleMs: 600
    expect:
      - shot: 01-拖拽不跳回
  - name: ⌃-点击 composer 里的卡片
    do: click
    target: { role: AXTextArea, name: "问点什么", modifiers: ["ctrl"] }
  - name: Esc 收起可能弹出的系统菜单
    do: key
    key: escape
    channel: cgevent
  - name: ⌥-点击 composer 里的卡片
    do: click
    target: { role: AXTextArea, name: "问点什么", modifiers: ["alt"] }
    expect:
      - label: 编辑器文档字节未变（跳回只动选区 / 视口，这里只守「没有意外写入」；跳回与否看截图）
        file: { path: "harness-note.md", mtimeUnchangedSince: editor-before }
      - shot: 02-修饰点击不跳回
  - name: 对照：普通点击卡片跳回原文并高亮
    do: click
    target: { role: AXTextArea, name: "问点什么" }
    expect:
      - shot: 03-普通点击跳回
---

# 121g-harness-excerpt-card-gestures —— 摘录卡片的手势表合规（change fix-activatable-deviations-dec12）

卡片点击经 composer 的 bbox 比例取点（卡片没有 AX 名），跳回的落点与高亮不进 AX，因此负向判据以截图与「文档无意外写入」留证，
末步普通点击是正向对照；已发送消息里的卡片的键盘路径（⌥⏎ / ⌃⏎ / ⇧⏎ 不跳回，⌘⏎ 与 Enter 跳回）由机器层两引擎判。
