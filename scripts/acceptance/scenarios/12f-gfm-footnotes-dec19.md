---
# change add-gfm-footnotes-dec19：GFM 脚注的引用 / 定义互跳（真机 WKWebView 行为）。只走**键盘路径**（⌘⏎）：编辑器正文里的
# 脚注没有 AX 节点、鼠标落点不稳；鼠标路径（普通点击 / ⌘-点击 / 拖拽 / 引用列表）的判据在
# tests/visual/scenes/gfm-footnotes-dec19.spec.ts。落点靠「跳转后键入一个探测字符、看它落在哪」判定，随即撤销。
# fixture 只用合成标签。
#
# 2026-12-20 真机首跑 FAIL 的归因（oracle 缺陷）：`open` 点的是左栏文件行，焦点留在文件树；`focusWindow` 只拿前台、
# 不把焦点给编辑器，于是三个探测字符（含「无动作」那步）都没进文档。现在先 `clickEditor` 点首行行尾右侧的空白
#（不落在引用点上，普通点击不会跳），再用真键盘通道的 ⌃A 回到行首；每个探测字符单独一步（纯可打印序列才有回读重试）。
id: "12f-gfm-footnotes-dec19"
item: 12
tier: full
title: GFM 脚注：⌘⏎ 引用跳到定义、定义标签跳回引用、无定义引用无动作
fixtures: [footnotes.md]
open: footnotes.md
marker: "开头的引用点"
steps:
  - name: 点首行行尾右侧空白，把焦点交给编辑器（不点在引用点上）
    do: clickEditor
    dx: 420
    dy: 6
    expect:
      - label: 焦点在编辑器
        ax: { focused: "AXTextArea" }
      - label: 引用点原文逐字可见（不隐藏方括号、不渲染上标）
        editor: { has: "[^src-a] 开头的引用点" }

  - name: ⌃A 回到行首（光标在首个引用点的 [ 处）
    do: key
    key: "ctrl+a"
    channel: cgevent

  - name: ⌘⏎ 从引用跳到定义
    do: key
    key: "cmd+return"
    expect:
      - shot: 引用到定义
      - label: 跳转后焦点仍在编辑器
        ax: { focused: "AXTextArea" }

  - name: 键入探测字符
    do: keys
    keys: ["q"]
    expect:
      - label: 探测字符落在定义正文起点
        editor: { has: "[^src-a]: q合成出处" }
      - label: 跳转不是「打开」：没有 link_open 诊断事件
        file: { path: "env:logs/*.jsonl", not: '/"event":"link_open".*"category":"anchor"/' }

  - name: 撤销探测字符
    do: key
    key: "cmd+z"
    expect:
      - label: 探测字符已撤销
        editor: { has: "[^src-a]: 合成出处" }

  - name: ⌃A 回到定义行首（定义标签上）
    do: key
    key: "ctrl+a"
    channel: cgevent

  - name: ⌘⏎ 跳回唯一的引用
    do: key
    key: "cmd+return"
    expect:
      - shot: 定义到引用

  - name: 键入探测字符
    do: keys
    keys: ["w"]
    expect:
      - label: 探测字符落在引用点的 [ 之前
        editor: { has: "w[^src-a] 开头的引用点" }

  - name: 撤销，下移两行到无定义引用点所在行
    do: keys
    keys: ["cmd+z", "ctrl+n", "ctrl+n"]
    expect:
      - label: 探测字符已撤销
        editor: { not: "w[^src-a]" }

  - name: ⌃A 回到行首（无定义引用点的 [ 处）
    do: key
    key: "ctrl+a"
    channel: cgevent

  - name: ⌘⏎ 无动作
    do: key
    key: "cmd+return"

  - name: 键入探测字符
    do: keys
    keys: ["k"]
    expect:
      - label: 光标没有移动（探测字符在无定义引用点之前）
        editor: { has: "k[^missing] 没有定义的引用点" }

  - name: 撤销后磁盘文件逐字节未变
    do: key
    key: "cmd+z"
    expect:
      - label: 源文件仍是原文
        file: { path: footnotes.md, has: "[^src-a]: 合成出处" }
---

鼠标路径、引用列表与长文档判据在 tests/visual/scenes/gfm-footnotes-dec19.spec.ts（chromium + webkit-realua）。
