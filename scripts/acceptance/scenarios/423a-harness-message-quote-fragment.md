---
id: "423a-harness-message-quote-fragment"
item: 423
tier: full
title: harness 消息摘录 ② 长多段消息片段跳回（真实 WKWebView Range 几何）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-long-message.json"
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位（发送钮在场 = 本次读取活着的正观测）
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 发一条提问，等长回答到达（transcript 自动滚到底，末段可见）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q225" }
    text: "q225"
  - name: 发送
    do: key
    key: enter
  - name: 等回答与目标段渲染
    do: waitFor
    waitFor:
      has: ["QFRAG-TARGET"]
    expect:
      - label: 长回答已渲染（末段目标在场 = 本次读取的正观测）
        ax: { has: "QFRAG-TARGET" }
      - shot: 01-长回答底部

  - name: 拖选末段里的目标片段（真实 CGEvent 拖选；坐标按 2048×1365 截图 → 1200×800 窗口点换算后标定）
    do: drag
    target: { x: 825, y: 542 }
    dx: 150
    dy: 0
    selection: "/AXButton \\(摘录到对话\\)/"
    expect:
      - label: 浮动「摘录到对话」钮在场（选区建立的正观测）
        ax: { has: "/AXButton \\(摘录到对话\\)/" }
      - shot: 02-目标段选区

  - name: 点浮动钮把摘录卡放进 composer
    do: click
    target: { role: AXButton, name: "摘录到对话" }
    expect:
      - label: 卡片出处行在场
        ax: { has: "对话 · Agent" }

  - name: 发送带摘录卡的消息（卡片在 transcript 里成为跳回入口）
    do: key
    key: enter
  - name: 等短回答与 transcript 卡片
    do: waitFor
    waitFor:
      has: ["短回答：摘录卡已收到。", "/AXButton \\(跳回来源消息: 对话 · Agent\\)/"]
    expect:
      - label: transcript 卡片是跳回入口（读屏名 D444 + 出处）
        ax: { has: "/AXButton \\(跳回来源消息: 对话 · Agent\\)/" }

  - name: 点 transcript 卡片跳回来源消息
    do: click
    target: { role: AXButton, name: "跳回来源消息: 对话 · Agent" }
  - name: 读真实 WKWebView 的引文 Range 几何
    do: quoteProbe
    quote: { cardIndex: 0, kind: unique, fullyVisible: true }
    expect:
      - label: 跳回后引文整段落在 transcript 可视带内（Range 几何，不是文本存在）
        ax: { has: "QFRAG-TARGET" }
      - shot: 03-引文已定位
---

# 423a-harness-message-quote-fragment —— 消息摘录 ②（长多段消息片段跳回）

## 本场景在验什么

在一条远高于 transcript 可视带的长 assistant 消息里，用真实 CGEvent 拖选末段片段 → 浮动
「摘录到对话」钮 → 卡片入 composer → 发送后点 transcript 卡片跳回。判据不是「消息高亮」或
「文本存在」，而是 **dev-only quote 探针在真实 WKWebView 页面里读到的引文 Range 几何**：
`kind = unique` 且 `quote_fully_visible = true`（引文上下缘都落在 `.lumir-hp-transcript`
客户盒内）。探针同时记录 `quote_top` / `quote_bottom` / `scroll_top` / `scroll_height` /
`flash`，落 `.local/acceptance/env/lumir/acceptance/quote/<id>.jsonl`。

## 坐标为什么是这些数

`drag` 的 `target {x,y}` 是**窗口点**，不是截图像素。本机证据截图是 2048×1365、窗口
1200×800，换算：`窗口 x = 截图 x × 1200/2048`、`窗口 y = 截图 y × 800/1365`。本轮按
`01-长回答底部.jpeg` 标定：目标段在截图 y≈925、QFRAG-TARGET 起于截图 x≈1415 →
窗口 `(825, 542)`，拖 `dx=150` 覆盖目标片段。改 fixture、窗口尺寸、消息排版或字号后 MUST
重取，不得把空白处拖选重试归因成产品选择器失效。

## 判据为什么有区分度

- **唯一片段**：长消息里 `QFRAG-TARGET` 只出现一次；探针在页面里独立投影（段落 / `br` /
  表格 / `pre` 规则与产品实现同口径但代码独立），命中多处会报 `ambiguous` 而不是随便取一个。
- **整段可见**：探针读的是 Range 与 transcript 客户盒的矩形关系；「引文存在但被滚出视口」
  （本 change 修复前的缺陷形态）会得到 `quote_fully_visible = false`，判红。
- **整消息高亮仍在**：报告带 `flash`（来源消息的 `.is-jump-flash`），成功路径必须为 true。
- **卡片自指**：发送后的用户消息卡片也含摘录原文；探针与产品投影都跳过 `.lumir-hp-qcard`，
  否则长消息片段会被判成两处。

## 已知边界

- **拖选是合成 CGEvent，不是原生 IME / 原生选区**：它产生真实 WKWebView DOM 选区与
  `selectionchange`，但输入通道不是人手轨迹；手感仍归 Alex。
- **重复摘录与 at null 的原生分支不在本场景**：重复片段需要重新标定第二处坐标、at null 需要
  预置无 ts 的会话留存；两条分支分别由 `tests/visual/scenes/m423-message-excerpt.spec.ts`
  的「同一片段出现两处」「at 为 null」用例与 `tests/unit/message-quote-*` 覆盖。本场景只承诺
  长多段消息 + 真实 WKWebView Range 几何这一条主路径。
- **探针只读**：不改 DOM、不改选区、不改滚动；报告不含摘录原文，只含长度与几何读数。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；dev 端口 1430（`LUMIR_ACCEPTANCE_PORT`），不碰 1420。
- `drag` 会移动真实光标、要求目标窗口前台无遮挡（套件自带前台纪律与坐标换算）。
