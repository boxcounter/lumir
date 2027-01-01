---
# change refine-pane-tips-session-focus-dec06：Harness 空态新 tips + 显式新建会话后的 composer 焦点。
#
# 判据分两段：
#   ① Harness 空态：旧长提示（D346）不在场，新的紧凑 tips 在场（change add-harness-new-session-tip-jan01 起为三条）；
#   ② 显式点击「＋新会话」成功后，composer 获得焦点——用真实键盘键入 sentinel，必须落进
#      composer 的 AXTextArea，且 transcript 仍是空态（没有发送）。焦点如果没交回 composer，
#      sentinel 会落空或进正文，node / 空态两条同时失败。
#
# 不跑真机时本场景由 --check 做静态校验；真机由主会话复跑。
id: "897-refine-harness-new-session-focus"
item: 897
tier: core
title: Harness 空态紧凑 tips 与显式新建会话后的 composer 焦点（真实键入 sentinel 不发送）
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
      - label: 分隔条与 composer 在位
        ax: { has: "分隔条" }
      - label: composer 在位
        ax: { has: "问点什么" }
      - shot: 00-面板就位

  - name: 等空态 tips 上屏
    do: waitFor
    waitFor:
      has: ["展开或收起"]
    timeoutMs: 30000
    expect:
      - label: 新 tips 的 Harness 动作说明在场
        ax: { has: "展开或收起" }
      - label: 旧长提示不在场
        ax: { not: "与当前文档对话" }
      - shot: 01-空态-tips

  - name: 真实鼠标点 composer（建立 CM contentDOM 焦点）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }

  - name: 先键入一段内容（新会话后仍需保留的输入区内容）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|nfocus-keep" }
    text: "nfocus-keep"

  - name: 点「＋新会话」（唯一叫「新会话」的 AXButton）
    do: clickInNode
    target: { role: AXButton, name: "^新会话$" }

  - name: 等新会话成功 + 焦点交回 composer
    do: waitFor
    waitFor:
      has: ["展开或收起"]
    timeoutMs: 30000
    expect:
      - label: 新建成功后 composer 持焦点（AXTextArea focused）
        ax: { focused: "AXTextArea" }
      - label: transcript 回到空态（新会话已切）
        ax: { has: "展开或收起" }
      - shot: 02-新建后-focus

  # 不给任何点击：只发真实键盘字符。焦点没在 composer 时 sentinel 不会落进 composer。
  - name: 键入 sentinel（不含 e；真实键盘通道）
    do: keys
    keys: ["n", "f", "s", "n", "t", "n", "l"]
    gapMs: 60

  - name: 核对 sentinel 落进 composer 且没有发送
    do: sleep
    ms: 300
    expect:
      - label: sentinel 在 composer 的 AXTextArea 里（焦点真的在 composer）
        node: { role: AXTextArea, name: "nfsntnl", present: true }
      - label: transcript 仍是空态（没有把 sentinel 当消息发送）
        ax: { has: "展开或收起" }
      - shot: 03-sentinel-落点
---

# refine-pane-tips-session-focus-dec06 —— Harness 空态 tips 与新建会话焦点

## 这个场景验什么

| 动作 | 期望 | 真机判据 |
|---|---|---|
| 打开 Harness 面板且 transcript 为空 | 新的紧凑 tips 在场（现为三条），旧长提示不在场 | `ax.has` / `ax.not` |
| 空 composer 点「＋新会话」成功 | composer 持焦点 | `ax.focused: AXTextArea` |
| 不点击直接键入 sentinel | 字符落进 composer，transcript 仍空态 | `node` composer value + 空态提示仍在 |

## 判据的写法纪律

1. **sentinel 必须走真实键盘**：只有焦点真的在 composer，逐字键入才会落进 AXTextArea；
   如果焦点留在「新会话」钮或正文，`node` 会读不到目标串。不要改用 `typeInNode`（它带点击，
   会把焦点问题掩盖掉）。
2. **「没有发送」用空态在场判**：transcript 空态提示仍在 = 没有用户消息；只判 composer 有
   字不能排除误发送。
3. **不把 AX 序列化当整篇文档**：本场景只读 Harness 面板的 AXTextArea / 空态文本，不读正文
   全文；正文与 composer 的分层由既有场景覆盖。
