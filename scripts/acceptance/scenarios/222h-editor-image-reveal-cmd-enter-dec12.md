---
# change add-image-reveal-and-cmd-enter-dec12（Alex 2026-12-12 采纳 C + ⌘⏎ 合并立项）：编辑器图片行「原文与图片并显」与 ⌘⏎ 查看图片。
# 编号按约定取 222h（item 取既有的 222：同一份图片 fixture；222g 是上一环的单击 / 双击手势）。
#
# **待真机时段（只写不跑）**：本场景由实现 mission 起草，没有在真机上执行过。首次真机跑需校准：
#   ① 「原文可见」没有 AX 区分度：AXTextArea 的 value 恒含整篇原文（REVIEW.md「断言等价于子串」条，场景 881 的教训），
#      所以并显态只留截图（02 / 04），由 Alex 看「原文在上一行、图片在下」；机器判据在 chromium + WebKit 场景里；
#   ② 进入引用用双击（222g 已验证的入口：双击图片左半 → 光标落在起点后一格 42），之后的键盘步骤从这个位置出发；
#      fixture 里 `![[lightbox-bitmap.png]]` 占文档 [41, 65)（与 222g 头注同一读数）；
#   ③ 放大遮罩的 AX 读数沿用 222g 头注①的口径（首次真机跑校准，先以截图留证）；`cmd+enter` 走 cgevent 通道；
#   ④ editorWitness 只在验收实例的 dev server 上可用（bundle 实例 InfraError），按 222g 同口径执行；
#   ⑤ 「跨图片拖选」一步（评审 r1 P3-3）的起止点是**估计值**：起点取 QALPHA 段首、终点取 QOMEGA 段首附近的窗口局部点，
#      首次真机跑按 01 截图校准（图片上按下会被图片的激活监听吃掉、造不出选区，起止点都 MUST 落在正文文字上）。
#      判据：editorWitness 读到非空选区 + 文档不变；选中底色与图片在场只留截图（06）。真实输入法在替代文字里组合输入不进
#      真机自动化，已记入 Alex 手感清单（.local/reviews/dogfood-dec11/pending-for-alex.md）。
# 机器层（chromium + WebKit）的判据在 tests/visual/scenes/image-reveal-dec12.spec.ts。
id: "222h-editor-image-reveal-cmd-enter-dec12"
item: 222
tier: full
title: 编辑器图片：光标进入引用时原文与图片并显 / ⌘⏎ 打开大图 / 关闭后焦点与光标不变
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
      - shot: 01-渲染态

  - name: 记录文档基线（并显与 ⌘⏎ 都不改文档的对照物）
    do: record
    file: image-quote-note.md
    as: 文档基线1
    expect:
      - label: fixture 在左栏文件树里
        ax: { has: "image-quote-note.md" }

  - name: 双击图片左半进入引用——遮罩闪现后收起，光标落在引用起点后一格，原文与图片并显
    do: doubleClick
    target: { role: AXImage, any: "lightbox-bitmap.png" }
    dx: 0.15
    settleMs: 800
    expect:
      - label: 焦点在编辑器正文里（遮罩已收起）
        ax: { focused: "AXTextArea" }
      - shot: 02-并显态（原文在上一行、图片在下）

  - name: 见证读数 w1：光标在引用内（42）
    do: editorWitness
    witness: { tag: "w1-inside-ref", declaredRoute: "cgevent" }
    expect:
      - label: "[CM 选区] 光标落在 42（引用起点后一格），选区为空——双击没进引用时这里不是 42，判红"
        file: { path: "env:acceptance/editor-witness/w1-inside-ref.jsonl", jsonl: { head: 42, anchor: 42, empty: true } }

  - name: 光标在引用内按 ⌘⏎——打开大图
    do: key
    key: cmd+enter
    channel: cgevent
    settleMs: 600
    expect:
      - shot: 03-cmd-enter打开大图

  - name: Esc 关闭，焦点回编辑器
    do: key
    key: escape
    channel: cgevent
    expect:
      - label: 焦点回到编辑器正文（遮罩已关）
        ax: { focused: "AXTextArea" }
      - shot: 04-关闭后仍是并显态

  - name: 见证读数 w2：⌘⏎ 打开与关闭都没动光标
    do: editorWitness
    witness: { tag: "w2-after-close", declaredRoute: "cgevent" }
    expect:
      - label: "[CM 选区] 光标仍在 42、选区为空"
        file: { path: "env:acceptance/editor-witness/w2-after-close.jsonl", jsonl: { head: 42, anchor: 42, empty: true } }
      - label: "[CM doc] 文档逐字节不变（并显与 ⌘⏎ 都不改文档）"
        file: { path: image-quote-note.md, unchangedSince: 文档基线1, mtimeUnchangedSince: 文档基线1 }

  - name: ← 一步回到引用起点（41）——端点不显露，图片回到渲染态
    do: key
    key: left
    channel: cgevent
    settleMs: 400
    expect:
      - shot: 05-起点渲染态

  - name: 光标在引用起点按 ⌘⏎——同样打开大图（起点算）
    do: key
    key: cmd+enter
    channel: cgevent
    settleMs: 600
    expect:
      - shot: 06-起点cmd-enter打开大图
  - name: Esc 收尾
    do: key
    key: escape
    channel: cgevent
    expect:
      - label: 焦点回到编辑器正文
        ax: { focused: "AXTextArea" }

  - name: 跨图片拖选——从第一段文字拖到第二段文字（起止点按头注⑤校准）
    do: drag
    target: { x: 420, y: 196 }
    dx: 40
    dy: 260
    settleMs: 600
    expect:
      - shot: 07-跨图片拖选（原文显露、图片在场、选中底色连续）

  - name: 见证读数 w3：选区非空、跨过图片引用
    do: editorWitness
    witness: { tag: "w3-drag-across", declaredRoute: "cgevent" }
    expect:
      - label: "[CM 选区] 选区非空——拖选没造出选区时这里是空光标，判红"
        file: { path: "env:acceptance/editor-witness/w3-drag-across.jsonl", jsonl: { empty: false } }
      - label: "[CM doc] 文档逐字节不变（拖选不改文档）"
        file: { path: image-quote-note.md, unchangedSince: 文档基线1, mtimeUnchangedSince: 文档基线1 }
---

# 222h-editor-image-reveal-cmd-enter-dec12 —— 图片行并显与 ⌘⏎ 查看（change add-image-reveal-and-cmd-enter-dec12）

并显态的观感（原文一行在上、图片在下、跳动只有一行字高）只能截图留证，归 Alex 看（头注①）；光标位置与文档不变由
editorWitness 与文件基线判。遮罩的有无先以截图留证，AX 读数待首次真机跑校准（222g 头注①同口径）。
套在链接里的图片（外层链接优先）与「终点不算」在机器层判（chromium + WebKit），本场景不重复。
