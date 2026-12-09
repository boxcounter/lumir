---
id: "85-quote-card-transcript"
item: 85
tier: full
title: 摘录卡片 ⑤ transcript 同构沉淀（卡片与问题段落平铺、卡片变跳回按钮、无 ×）
open: harness-quote.md
marker: "QALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  # 真实鼠标单击（M669/163b 的通过配方）：坐标点击是进程定向投递，不建立 contenteditable 的
  # DOM 焦点（2026-12-09 sweep 的 81/83/85/878 同形失败）；real: true 走 CGEvent 真实单击。
  - name: 把光标放进编辑器第 1 行（真实鼠标单击建立 DOM 焦点）
    do: clickEditor
    real: true
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
  - name: 抢前台
    do: focusWindow
    retries: 4
  - name: 光标下移到 QBETA 那一行
    do: keys
    keys: ["ctrl+n", "ctrl+n"]
  - name: ⌃⇧N 扩选
    do: keys
    keys: ["ctrl+shift+n"]

  # 键盘选区的浮现有 350ms 落定门（GESTURE_SETTLE_MS）：`keys` 返回时钮通常还没出，紧接着的
  # `click` 会报「找不到可点节点」，而失败证据里钮已在场（2026-12-09 sweep 的 83/85/878；
  # 同 163b 的既有课）。等可观测终态再点，判据不变。
  - name: 等键盘选区落定、浮动「摘录到对话」钮浮现
    do: waitFor
    waitFor:
      has: ["/AXButton \\(摘录到对话\\)/"]
    timeoutMs: 10000
    expect:
      - label: 浮动「摘录到对话」钮在场（选区建立的正观测）
        ax: { has: "/AXButton \\(摘录到对话\\)/" }

  - name: 点浮动钮把摘录做成卡片
    do: click
    target: { role: AXButton, name: "摘录到对话" }
    expect:
      - label: 卡片入 composer
        ax: { has: "harness-quote.md · 摘录卡片验收" }
  - name: 记录编辑器基线（守卫：素材注入不得漏进编辑器）
    do: recordEditor
    as: 编辑器基线-首问
  - name: 点 composer 确立焦点（AXPress 插卡后渲染层焦点可能仍在编辑器——M501/M500 归因；
      点底部空段落把焦点与 caret 都交给 composer，供随后的素材注入与 Enter 发送）
    do: clickInNode
    # 目标是 **composer 的空输入态**（占位读屏名），不是文档标题：标题文本同时存在于编辑器
    # AXTextArea 的 value 里——按标题找会先命中编辑器、把 caret 点进正文（2026-12-09 复核）。
    target: { role: AXTextArea, name: "问点什么" }
    dy: 0.9
    expect:
      - label: 焦点落在 composer（focused 标记在 AXTextArea 上）
        ax: { focused: "AXTextArea" }

  # M502 回退（tower 裁决，M500 归因）：卡片语境（AXPress 插卡后）三通道边界——
  #   type_text 无 index：真实投递与 AX (focused) 标记背离（标记在 composer、盲注落进编辑器）；
  #   type_text 带 index：AX 注入不进 composer 模型（后续读模型状态的步骤穿帮）；
  #   本步 press_key：该语境可靠（本场景 2026-10-13 03:39Z pre-M498 整场景 PASS 的对照）⇒ 回退 do:keys。
  # 素材串刻意无 'e'（press_key 确定性丢 'e'，M497 finding）——本族素材（alpha/q/tpmsg）均不含 'e'。
  # 保留：composer 焦点确立步（clickInNode）与 editor.unchangedSince 守卫。M501 的 typeInNode
  #   attempt-1 焦点校验防不住本族（真机复跑实证漏注入编辑器），守卫断言才是终防线。
  - name: 在卡片后的段落写问题
    do: keys
    keys: ["t", "p", "m", "s", "g"]
    gapMs: 100
    expect:
      - label: 注入没有漏进编辑器（逐字节比对基线）
        editor: { unchangedSince: 编辑器基线-首问 }
  - name: 发送
    do: key
    key: enter
  - name: 等 mock 回答到达
    do: waitFor
    waitFor:
      has: ["验收回答：上下文已收到。"]
    expect:
      - label: 已发送的用户消息里，卡片是**跳回按钮**（读屏名 D374：跳回原文位置 + 出处）
        ax: { has: "/AXButton \\(跳回原文位置: harness-quote\\.md · 摘录卡片验收\\)/" }
      - label: 问题文字与卡片同构平铺在 transcript 里（不是只剩卡片）
        ax: { has: "tpmsg" }
      - label: transcript 内的卡片没有 × 移除钮（× 只属 composer 形态；发送后 composer 也清零）
        ax: { not: "移除摘录" }
      - shot: 01-transcript沉淀
---

# 摘录卡片 ⑤ transcript 同构沉淀

spec 判据（change add-harness-quote-cards 的「混排对话输入区 · 已发送的用户消息同构呈现」）：
已发送的用户消息按块交错渲染——卡片与问题段落平铺；transcript 内的卡片**无 × 移除钮**，
整块是「跳回原文」按钮（读屏名 D374，键盘可达）。

## 判据为什么这样写

- **结构差异可判**：composer 里的卡片在 AX 里是 `AXGroup`（无读屏名、整块可点跳回），
  transcript 里的卡片带 `role=button` 与读屏名 `跳回原文位置: 文档名 · 标题`——本场景断言后者
  在场，正是「同构沉淀 + 变成跳回入口」的可读签名。
- **插卡后有点 composer 确立焦点一步**（M501，M500 归因）：与场景 82/83 同构——AXPress 插卡后
  渲染层焦点可能仍在编辑器；点击是 `editor.unchangedSince` 守卫的前置，也让 `do: keys` 的回读
  目标落在 composer。
- **素材注入走 `do: keys` 而非 `typeInNode`**（M502 回退，tower 裁决）：卡片语境里 `type_text`
  无 index 的真实投递与 AX `(focused)` 标记背离、带 index 的注入不进 composer 模型，而 press_key
  在此语境可靠（本场景 2026-10-13 03:39Z pre-M498 整场景 PASS 的对照）；素材串 `tpmsg` 刻意无 'e'
  （press_key 确定性丢 'e'，M497 finding）。
- 「无 ×」的负观测配一条正观测：transcript 卡片按钮在场（`AXButton (跳回原文位置…`）证明消息确实
  渲染出来了，负观测不是空转。
- 发送后 composer 清零：断言 composer 的出处行消失（否则负观测会读到残留的 composer 卡片）。
