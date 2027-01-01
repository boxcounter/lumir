---
# change disable-external-quote-jan01：vault 外只读文件里选中文字，浮动「摘录到对话」钮照样浮现，但处于
# 禁用态（aria-disabled、变灰、悬停 / 读屏名写明原因），点击不生成卡片、不打开 harness 面板。
# 外部文件只用**第二合成 vault**（/tmp 下，套件每次重铺）——它不在当前 vault 内，快速打开按 vault 外只读
# 打开；不读取任何真实目录。选区用 ⌃⇧N 键盘扩选（场景 81 / 163b 的同款配方，只读编辑器照样能移光标与建选区）。
id: "1380-quote-disabled-external"
item: 1380
tier: full
title: vault 外只读文件选中文字 → 摘录钮照样浮现但禁用（悬停与读屏名说明原因），点击不生成卡片、不开面板
open: harness-quote.md
marker: "QALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  - name: 在第二合成 vault 造一份外部文本文件（对当前 vault 而言在 vault 外）
    do: vaultWrite
    vault: second
    file: quote-1380.md
    content: "# 外部只读\n\nQ1380-EXTERNAL 外部只读文档里的一段正文。\n"
  - name: 焦点在编辑器，准备快速打开
    do: clickEditor
  - name: 按 ⌘P
    do: keys
    keys: ["cmd+p"]
    expect:
      - label: 输入框持焦
        ax: { has: "/AXComboBox \\(按路径快速打开文件\\)/" }
  - name: 输入外部文件的绝对路径
    do: typeInNode
    target: { role: AXComboBox, name: "按路径快速打开文件|$vault2" }
    text: "$vault2/quote-1380.md"
  - name: Enter 只读打开
    do: key
    key: enter
  - name: 等外部文件装载
    do: waitFor
    waitFor:
      has: ["Q1380-EXTERNAL"]
    timeoutMs: 15000
    expect:
      - label: 确实是 vault 外只读会话（标签读屏名带只读后缀）
        ax: { has: "quote-1380.md（vault 外只读）" }

  - name: 真实鼠标单击正文建立 DOM 焦点（键盘扩选的前置）
    do: clickEditor
    real: true
    retries: 4
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
  - name: 抢前台（后台注入的 chord 被抢前台时会丢键）
    do: focusWindow
    retries: 4
  - name: 记录编辑器基线（禁用钮的点击 MUST NOT 改文档）
    do: recordEditor
    as: external-before-quote
    expect:
      - label: 基线是外部文档本身（不是不可读的空串）
        editor: { has: "Q1380-EXTERNAL" }
  - name: 光标下移到第 3 行（标题行 + 空行之后）
    do: keys
    keys: ["ctrl+n", "ctrl+n"]
  - name: ⌃⇧N 选中第 3 行
    do: keys
    keys: ["ctrl+shift+n"]
    expect:
      - label: harness pane 此刻是收起的（后面「不开面板」的前置正观测）
        ax: { not: "/AXButton \\(发送\\)/" }

  # 键盘选区有 350ms 落定门（GESTURE_SETTLE_MS），等可观测终态。
  - name: 等禁用态摘录钮浮现（读屏名带原因）
    do: waitFor
    waitFor:
      has: ["摘录到对话（vault 外的只读文件不能摘录）"]
    timeoutMs: 10000
    expect:
      - label: 钮照样浮现，读屏名以可见文字开头并附原因（旧行为：vault 外根本不浮现）
        ax: { has: "/AXButton \\(摘录到对话（vault 外的只读文件不能摘录）\\)/" }
      - label: 悬停提示说明原因（title → AX help）
        ax: { has: 'help="vault 外的只读文件不能摘录到对话"' }
      - label: 没有可用态的同名钮（可用态读屏名恰为「摘录到对话」）
        node: { role: AXButton, name: "^摘录到对话$", present: false }
      - shot: 01-禁用态摘录钮

  - name: 真实指针点禁用钮（坐标点击，不走 AXPress）
    do: clickInNode
    target: { role: AXButton, name: "摘录到对话（vault 外的只读文件不能摘录）" }
    dx: 0.5
    dy: 0.5
  - name: 点击后现场（1500ms 缺席窗口：错误路径的迟到开面板会在窗口内落地并被判红）
    do: sleep
    ms: 1500
    expect:
      - label: harness pane 没有被打开（发送钮不在场）
        ax: { not: "/AXButton \\(发送\\)/" }
      - label: 没有分栏分隔条（面板未开的第二条读数）
        ax: { not: "分隔条" }
      - label: 没有生成引用卡片（出处行不在场）
        ax: { not: "quote-1380.md · 外部只读" }
      - label: 外部文档逐字节不变
        editor: { unchangedSince: external-before-quote }
      - shot: 02-点击禁用钮后
---

# 1380 —— vault 外只读文件的摘录钮禁用态

## 本场景在验什么

vault 外只读文件不能摘录（卡片按 vault 相对路径寻址，外部文档没有这个基准）。旧行为是选中文字后
干脆不出钮，用户以为是缺陷。新合同（`harness`「摘录引用卡片」的禁用态段）：钮照样浮现、变灰、
悬停与读屏名说明原因，点击不生成卡片、不打开面板、不改文档。

## 判据为什么这样写

- **前置正观测**：标签读屏名带「vault 外只读」，证明被测的确实是外部只读会话；选区后、点击前断言
  发送钮不在场，证明「点击后面板没开」不是空转。
- **读屏名带原因**是禁用态的正观测；再用 `node` 断言「没有名字恰为『摘录到对话』的 AXButton」，
  排除可用态的钮混在场上（禁用钮的名字含可用态名字作前缀，`ax.not` 子串匹配没有区分度）。
- **点击走坐标**（`clickInNode`）而不是 AXPress：aria-disabled 在 AX 里可能报为不可用，AXPress 对
  不可用元素的行为由驱动决定；坐标点击是用户的真实路径，被测的是处理器的守卫。
- 点击后用 1500ms 缺席窗口 + 三条负向读数（发送钮 / 分隔条 / 卡片出处行）+ 编辑器逐字节不变。

## 覆盖边界

- 变灰的像素与指针形态归视觉层（`tests/visual/scenes/quote-disabled-external-jan01.spec.ts`，含元素基线）。
- 键盘聚焦到禁用钮后按 Enter / Space 不生成卡片，归视觉层（真机键盘把焦点送进浮动钮没有稳定通道）。
- 本场景随 change 只写不跑；真机跑批由编排方合并后统一执行。
