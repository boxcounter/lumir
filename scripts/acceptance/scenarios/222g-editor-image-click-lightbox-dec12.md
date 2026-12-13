---
# change fix-editor-image-click-dec12（ADR 0010 对齐链第 5 环，Alex 2026-12-12 采纳 B）：编辑器里单击图片打开大图，
# 修饰点击 / 拖拽不放大，双击进入源码区间。编号按约定取 222g（item 取既有的 222：同一份图片 fixture）。
#
# **待真机时段（只写不跑）**：本场景由实现 mission 起草，没有在真机上执行过。首次真机跑需校准：
#   ① 放大遮罩在 AX 里的读数未实测——判据先按「遮罩开着时 aria-modal 让标签栏 / 图片 AXImage 从树里让位」之外最稳的
#      读数写成截图留证（01 / 04），遮罩有无的 ax 判据首次真机跑按实际校准（参照 127g 头注）；
#   ② `do: click` 取节点是 AXPress（不带 mousedown / 按下记录）：编辑器图片的 click 监听对「没有按下记录」的合成 click
#      不判位移（与键盘合成同口径），所以普通点击步骤可读；真鼠标手势（修饰点击、双击）走 CGEvent 通道；
#   ③ 双击步骤的判据有区分度（评审 r1 P3-3）：用 editorWitness（只读 CM 状态桥，dev-only）读主选区——fixture 里图片引用
#      `![[lightbox-bitmap.png]]` 占文档 [41, 65)，双击图片左半（dx 0.15）MUST 让光标落在 42（起点后一格），anchor 同；双击之前的
#      见证读数（w0）头位置是焦点单击落在顶部留白后的首行位置，不等于 42。双击什么都没做（或只放大没进源码）时 head ≠ 42，判红。
#      editorWitness 只在验收实例的 dev server 上可用（bundle 实例 InfraError），首次真机跑按该口径执行；
#   ④ 按住 ⌃ 时指针是不是放大镜没有 AX 读数（光标形状不在 AX 树里）：归 Alex 手感；双击时遮罩在第一击后闪现约一个双击间隔
#      再收起（design 第 2 节的固有代价）同样只留截图、归 Alex 手感。
# 机器层（chromium + WebKit）的判据在 tests/visual/scenes/editor-image-click-dec12.spec.ts。
id: "222g-editor-image-click-lightbox-dec12"
item: 222
tier: full
title: 编辑器图片：单击放大 / ⌃⌥⇧-点击不放大 / 双击进入源码区间 / 关闭后焦点回编辑器
fixtures: [image-quote-note.md, lightbox-bitmap.png, image-quote-logo.svg]
open: image-quote-note.md
marker: "QALPHA"
steps:
  - name: 拿前台并建立 key window 与编辑器焦点（真实正文单击，不写文档）
    do: focusWindow
    click: true
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }

  - name: 记录文档基线（双击只放光标、不改文档的对照物）
    do: record
    file: image-quote-note.md
    as: 文档基线1
    expect:
      - label: fixture 在左栏文件树里
        ax: { has: "image-quote-note.md" }

  - name: 单击已渲染的图片——放大遮罩打开
    do: click
    target: { role: AXImage, any: "lightbox-bitmap.png" }
    settleMs: 600
    expect:
      - shot: 01-单击放大

  - name: Esc 关闭遮罩，焦点回编辑器
    do: key
    key: escape
    channel: cgevent
    expect:
      - label: 焦点回到编辑器正文（遮罩已关）
        ax: { focused: "AXTextArea" }
      - shot: 02-Esc关闭

  - name: ⌃-点击图片（macOS 系统次级点击，MUST NOT 放大）
    do: click
    target: { role: AXImage, any: "lightbox-bitmap.png", modifiers: ["ctrl"] }
    expect:
      - shot: 03-ctrl点击不放大
  - name: Esc 收起可能弹出的系统菜单
    do: key
    key: escape
    channel: cgevent
  - name: ⌥-点击图片（让回原生选区，MUST NOT 放大）
    do: click
    target: { role: AXImage, any: "lightbox-bitmap.png", modifiers: ["alt"] }
    expect:
      - shot: 04-alt点击不放大

  - name: 双击前的见证读数 w0（光标还不在图片引用内）
    do: editorWitness
    witness: { tag: "w0-before-dblclick", declaredRoute: "cgevent" }
    expect:
      - label: "[CM 选区] 双击前主选区不在图片引用内（head 不是 42；这一步只留证据，下一步才有区分度）"
        file: { path: "env:acceptance/editor-witness/w0-before-dblclick.jsonl", jsonl: { empty: true } }

  - name: 双击图片左半——遮罩闪现后收起，光标进入该引用的源码区间
    do: doubleClick
    target: { role: AXImage, any: "lightbox-bitmap.png" }
    dx: 0.15
    settleMs: 800
    expect:
      - label: 焦点在编辑器正文里（遮罩已收起）
        ax: { focused: "AXTextArea" }
      - shot: 05-双击进入源码

  - name: 双击后的见证读数 w1（光标确实进了源码区间）
    do: editorWitness
    witness: { tag: "w1-after-dblclick", declaredRoute: "cgevent" }
    expect:
      - label: "[CM 选区] 光标落在图片引用起点后一格（42），anchor 同、选区为空——双击什么都没做时这里是双击前的位置，判红"
        file: { path: "env:acceptance/editor-witness/w1-after-dblclick.jsonl", jsonl: { head: 42, anchor: 42, empty: true } }
      - label: "[CM doc] 文档逐字节不变（双击只放光标，不改文档）"
        file: { path: image-quote-note.md, unchangedSince: 文档基线1, mtimeUnchangedSince: 文档基线1 }

  - name: 对照：再单击同一张图仍然放大（上面的负向步骤不是「图根本点不开」）
    do: click
    target: { role: AXImage, any: "lightbox-bitmap.png" }
    settleMs: 600
    expect:
      - shot: 06-单击放大对照
  - name: Esc 收尾
    do: key
    key: escape
    channel: cgevent
---

# 222g-editor-image-click-lightbox-dec12 —— 编辑器图片的单击 / 双击手势（change fix-editor-image-click-dec12）

负向判据（修饰点击不放大）与遮罩有无以截图留证，遮罩的 AX 读数待首次真机跑校准（见头部注释①）；末步单击放大是正向对照。
按住 ⌃ 的指针外观与双击时遮罩闪现的手感归 Alex。双击进入源码区间后按 change add-image-reveal-and-cmd-enter-dec12 的「原文与图片并显」显露原文、图片保留在原文下方（并显与 ⌘⏎ 的真机步骤见 222h）。
