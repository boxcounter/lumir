---
id: "81-quote-card-create"
item: 81
tier: full
title: 摘录卡片 ① 选区 → 浮动钮 → 卡片入 composer（harness pane 未开先开）
open: harness-quote.md
marker: "QALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  # 真实鼠标单击（M669/163b 的通过配方）：DSH 驱动的坐标点击是**进程定向**投递，不产生
  # WKWebView contenteditable 的真实 DOM mousedown 焦点——AX 会报 focused=AXTextArea，但随后的
  # ⌃⇧N 键盘扩选落空、浮动钮不浮现（2026-12-09 全量 sweep 的 81/83/85/878 四条同形）。
  # real: true 走 swift + CGEvent 真实左键单击，同时建立 DOM 焦点 / key window / webview 焦点。
  - name: 把光标放进编辑器第 1 行（键盘注入的前置；真实鼠标单击建立 DOM 焦点）
    do: clickEditor
    real: true
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
  - name: 抢前台（后台注入的 chord 被抢前台时会丢键——REVIEW.md 「键盘注入丢键」条）
    do: focusWindow
    retries: 4
  - name: 光标下移到第 3 行（标题行 + 空行之后）
    do: keys
    keys: ["ctrl+n", "ctrl+n"]
  - name: ⌃⇧N 选中第 3 行——浮动钮应在选区右下浮现
    do: keys
    keys: ["ctrl+shift+n"]
    expect:
      - label: harness pane 此刻是收起的（正观测：本步确实是「未开先开」的前置）
        ax: { not: "/AXButton \\(发送\\)/" }

  # 键盘选区的浮现有 350ms 落定门（GESTURE_SETTLE_MS）：`keys` 返回时钮通常还没出，单拍
  # `ax.has` 会随负载漂（2026-12-09 sweep 的 83/85/878 就是这么红的；同 163b 的既有课）。
  # 等到可观测终态再往下走，判据不变。
  - name: 等键盘选区落定、浮动「摘录到对话」钮浮现（此刻 harness pane 还没打开）
    do: waitFor
    waitFor:
      has: ["/AXButton \\(摘录到对话\\)/"]
    timeoutMs: 10000
    expect:
      - label: 浮动「摘录到对话」钮在场（此刻 harness pane 还没打开）
        ax: { has: "/AXButton \\(摘录到对话\\)/" }
      - shot: 01-浮动钮

  - name: 点浮动钮 → harness pane 自动分栏、卡片入 composer
    do: click
    target: { role: AXButton, name: "摘录到对话" }
    expect:
      - label: harness pane 自动分栏打开（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: 面板已自动打开（发送钮是在场正观测）
        ax: { has: "/AXButton \\(发送\\)/" }
      - label: composer 内的卡片带出处行（文档名 · 最近一级标题）
        ax: { has: "harness-quote.md · 摘录卡片验收" }
      - label: chip 走「仅路径」形态（消息携带卡片时跳过视口注入）
        ax: { has: "上下文：harness-quote.md" }
      - label: 卡片带 × 移除钮（composer 形态；读屏名 D371）
        ax: { has: "/AXButton \\(移除摘录\\)/" }
      - shot: 02-卡片入composer

  - name: 把卡后文本 q81 置入剪贴板
    do: clipboardText
    text: "q81"
  - name: ⌘V 贴入卡后文本（cgevent 真键盘事件；让 AXTextArea.value 可读且进入 composer 模型）
    do: key
    key: "cmd+v"
    channel: cgevent
    expect:
      - label: 卡片摘录进了 composer 且位于文本前；编辑器原文不参与 scoped 判序，卡片文本不进 value
        ax: { scope: { role: AXGroup, name: "问点什么" }, order: ["QALPHA 甲段", "q81"], notInValue: "QALPHA 甲段" }

  - name: 记录编辑器原文基线（× 不得误触父卡跳转或编辑）
    do: recordEditor
    as: quote-before-remove

  - name: × 的真实几何达到 28×28（change improve-harness-action-targets-nov27）
    do: settle
    expect:
      - geom: { target: { role: AXButton, name: "移除摘录" }, minWidth: 28, minHeight: 28 }

  - name: 真实指针点 × 中心（CGEvent mode=1，非 AXPress）
    do: doubleClick
    target: { role: AXButton, name: "移除摘录" }
    mode: 1
    dx: 0.5
    dy: 0.5
    expect:
      - label: 卡片被整体移除（出处行从 composer 消失）
        ax: { not: "harness-quote.md · 摘录卡片验收" }
      - label: 移除后 chip 回到「视口」形态（卡片没了 ⇒ 视口注入恢复，装配层读数）
        ax: { has: "/上下文：harness-quote\\.md · 视口 \\d+–\\d+ 行/" }
      - label: 编辑器原文未变（× 没有进入父卡编辑 / 跳转副作用）
        editor: { unchangedSince: quote-before-remove }
      - shot: 03-中心移除后

  - name: ⌘Z 恢复卡片（composer 共享 history；cgevent 真键盘事件）
    do: key
    key: "cmd+z"
    channel: cgevent
  - name: 等卡片恢复
    do: waitFor
    waitFor:
      has: ["harness-quote.md · 摘录卡片验收"]
    timeoutMs: 10000

  - name: 真实指针点 × 左缘透明区（bbox 左缘向内 4%，不是 AXPress）
    do: doubleClick
    target: { role: AXButton, name: "移除摘录" }
    mode: 1
    dx: 0.04
    dy: 0.5
    expect:
      - label: 透明边缘也只移除卡片（出处行消失）
        ax: { not: "harness-quote.md · 摘录卡片验收" }
      - label: 边缘点击后编辑器原文仍未变
        editor: { unchangedSince: quote-before-remove }
      - shot: 04-边缘移除后
---

# 摘录卡片 ① 选区 → 浮动钮 → 卡片入 composer

spec 判据（change add-harness-quote-cards 的「摘录引用卡片」与「混排对话输入区」）：
在编辑器 pane 选中片段 → 选区右下浮现「摘录到对话」浮动钮（文案 D370）→ 点击后 harness pane
**未开先开**（自动分栏，旁侧 pane；M346 起取代原 dock 列）、选段以 block 级引用卡片进入 composer。
卡片出处行 = 文档名 · 最近一级标题
（裁决点 7 的最近一级标题语义）；卡片按原子块整体作用，可被移除。

## × 移除钮的来历（M343 的模块装缺陷，本场景首次抓到）

本场景第一版就断言了 × 移除钮，当场判红：`src/harness-panel.ts` 的 `createCardEl` 创建了
`.lumir-hp-qc-x`（文案 / 样式 / 点击处理器齐全）却漏了把它挂到卡片元素上，因此 AX 树与截图
上都找不到它——而 M343 的模型层单测（`removeBlockAt`）全绿，模块装的缺陷无人拦。
修法是一行 `el.append(remove)`（finding `20261006-worker-qc4-bug-composer-dom-createcardel-append.md`）；
DOM 侧另加一道防线在 `tests/visual/scenes/m345-quote-card.spec.ts`（结构在场 + 点击移除卡片），
本场景则验真机行为：× 在场（读屏名 D371）→ 点击 → 卡片消失、chip 回到视口形态。

## 判据为什么这样写

- 选区在 AX 层不可断言（套件「光标/选区不可断言」边界），用 ⌃⇧N 键盘扩选建立选区（与场景
  64/70 同一手势）。
- 「浮动钮在场」是**正观测**（AX 里出现名字为「摘录到对话」的 AXButton）；「面板未开」配一条
  负观测（发送钮不在场）——两条一起把「未开先开」的前置钉死，否则这条场景可能是「面板本来就
  开着」的空转。
- 卡片是否真进了 composer：以**出处行**「文档名 · 标题」为判据。该串只由卡片渲染产出，
  编辑器正文里没有它。
- chip 走 D373「仅路径」形态（`上下文：harness-quote.md`，不带「视口」）——它是「消息携带
  卡片 ⇒ 跳过视口注入」在装配层的可读读数。
