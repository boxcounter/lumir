---
# change add-gfm-footnotes-dec19：GFM 脚注的引用 / 定义互跳（真机 WKWebView 行为）。只走**键盘路径**（⌘⏎）：编辑器正文里的
# 脚注没有 AX 节点、鼠标落点不稳；鼠标路径（普通点击 / ⌘-点击 / 拖拽 / 引用列表）的判据在
# tests/visual/scenes/gfm-footnotes-dec19.spec.ts。落点靠「跳转后键入一个探测字符、看它落在哪」判定，随即撤销。
# fixture 只用合成标签。
id: "12f-gfm-footnotes-dec19"
item: 12
tier: full
title: GFM 脚注：⌘⏎ 引用跳到定义、定义标签跳回引用、无定义引用无动作
fixtures: [footnotes.md]
open: footnotes.md
marker: "开头的引用点"
steps:
  - name: 回前台（光标在文档首 = 首个引用点的 [ 处）
    do: focusWindow
    expect:
      - label: 引用点原文逐字可见（不隐藏方括号、不渲染上标）
        editor: { has: "[^src-a] 开头的引用点" }

  - name: ⌘⏎ 从引用跳到定义，键入探测字符
    do: keys
    keys: ["cmd+return", "Ω"]
    expect:
      - shot: 引用到定义
      - label: 探测字符落在定义正文起点
        editor: { has: "[^src-a]: Ω合成出处" }
      - label: 跳转不是「打开」：没有 link_open 诊断事件
        file: { path: "env:logs/*.jsonl", not: '/"event":"link_open".*"category":"anchor"/' }

  - name: 撤销探测字符，行首（定义标签）按 ⌘⏎ 跳回唯一的引用，键入探测字符
    do: keys
    keys: ["cmd+z", "ctrl+a", "cmd+return", "Ψ"]
    expect:
      - shot: 定义到引用
      - label: 探测字符落在引用点的 [ 之前
        editor: { has: "Ψ[^src-a] 开头的引用点" }

  - name: 撤销，下移两行到无定义引用点，⌘⏎ 无动作
    do: keys
    keys: ["cmd+z", "ctrl+a", "ctrl+n", "ctrl+n", "cmd+return", "Σ"]
    expect:
      - label: 光标没有移动（探测字符仍在无定义引用点之前）
        editor: { has: "Σ[^missing] 没有定义的引用点" }

  - name: 撤销后磁盘文件逐字节未变
    do: keys
    keys: ["cmd+z"]
    expect:
      - label: 源文件仍是原文
        file: { path: footnotes.md, has: "[^src-a]: 合成出处" }
---

鼠标路径、引用列表与长文档判据在 tests/visual/scenes/gfm-footnotes-dec19.spec.ts（chromium + webkit-realua）。
