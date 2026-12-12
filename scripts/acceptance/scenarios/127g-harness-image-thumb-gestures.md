---
# change fix-activatable-deviations-dec12（ADR 0010 对齐链第 4 环）：harness 图片缩略图的拖拽 / ⌃ / ⌥-点击不放大。
# 编号按约定取 127g（item 取既有的 127）。
#
# **待真机时段（只写不跑）**：本场景由实现 mission 起草，没有在真机上执行过。首次真机跑需校准：
#   ① 缩略图在 AX 里是名字 "Image 1" 的 AXButton（读屏名 D447），放大遮罩的 AX 名未实测——判据先按「遮罩出现时标签栏
#      消失 / 缩略图按钮被遮挡」之外的最稳读数写：遮罩在场时 AX 里出现第二个名字含 Image 1 的节点，首次真机跑按实际校准；
#   ② 按住 ⌃ 时指针是否仍是放大镜没有 AX 读数（光标形状不在 AX 树里）：截图留证、归 Alex 手感，本场景只留截图。
# 机器层（chromium + WebKit）的判据在 tests/visual/scenes/fix-activatable-deviations-dec12.spec.ts。
id: "127g-harness-image-thumb-gestures"
item: 127
tier: full
title: harness 图片缩略图：元素内拖拽 / ⌃-点击 / ⌥-点击不放大，末步普通点击放大（对照）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-two.json"
seed:
  registry:
    - { id: acc-img, path: $vault, lastOpenedAt: 1757000002000 }
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: composer 在位
        ax: { has: "问点什么" }
  - name: 真实鼠标点 composer
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
  - name: 剪贴板置合成 png
    do: clipboardImage
    synth: { width: 480, height: 320, seed: 7 }
  - name: ⌘V 粘贴图片（cgevent 真键盘事件）
    do: key
    key: "cmd+v"
    channel: cgevent
    gapMs: 500
  - name: 等卡片出现
    do: waitFor
    waitFor:
      has: ["/Image 1 · 480×320/"]
    timeoutMs: 30000

  - name: 在缩略图内按下、右移 10pt、松开（拖拽）
    do: drag
    target: { role: AXButton, name: "^Image 1$" }
    dx: 10
    dy: 0
    settleMs: 600
    expect:
      - shot: 01-拖拽不放大
  - name: ⌃-点击缩略图
    do: click
    target: { role: AXButton, name: "^Image 1$", modifiers: ["ctrl"] }
  - name: Esc 收起可能弹出的系统菜单
    do: key
    key: escape
    channel: cgevent
  - name: ⌥-点击缩略图
    do: click
    target: { role: AXButton, name: "^Image 1$", modifiers: ["alt"] }
    expect:
      - shot: 02-修饰点击不放大
  - name: 对照：普通点击放大
    do: click
    target: { role: AXButton, name: "^Image 1$" }
    expect:
      - shot: 03-普通点击放大
---

# 127g-harness-image-thumb-gestures —— 缩略图的手势表合规（change fix-activatable-deviations-dec12）

负向判据以截图留证（遮罩有无在 AX 里的读数待首次真机跑校准，见头部注释①），末步普通点击放大是正向对照；
按住 ⌃ 时指针不是放大镜这一项没有 AX 读数，归 Alex 手感。机器层两引擎判据见 tests/visual/scenes/fix-activatable-deviations-dec12.spec.ts。
