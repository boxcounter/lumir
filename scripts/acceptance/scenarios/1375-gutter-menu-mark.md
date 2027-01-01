---
# change mark-gutter-menu-line-jan01：行号 gutter 复制菜单开着时，被右键的那一格行号换底色；菜单关闭即恢复。
#
# 为什么要有真机层：标记的摘除挂在菜单的关闭路径上（Esc 层栈 / 焦点移出），而 WKWebView 的焦点与 gutter
# 重绘次序只有真机能证；chromium / webkit 桩的判据在 tests/visual/scenes/gutter-menu-mark-jan01.spec.ts
# （计算底色 = --sel-band、五条关闭路径、三主题）。本场景只判「真机上那一格确实画出了不同底色、关闭后画回来」。
#
# 坐标口径（MUST 保持）：行号数字不在 AX 树里（场景 56 的已登记边界），落点与采样点只能给**窗口局部点**。
# 取 code 模式（gutter 钉在编辑器面板左缘，位置只随侧栏宽度变，不随正文栏宽变），与场景 707 的 code 落点同源：
# 707 的首行落点 `dx: 0.205 / dy: 0.108`（窗口根节点比例，定窗 1200×800）折成窗口点约 (246, 86)；行高约 25pt，
# 因此第 2 行约 y=111、第 3 行约 y=136。右键点在行号数字上（x=248）；**采样点取行号格左侧留白**（x=241，
# 数字右对齐、左侧是纯底色），patch 缩到 5pt 免得压到侧栏分隔线。侧栏宽度或 code gutter 位置变了要按新截图重标。
#
# 判据只用相对关系（REVIEW.md「同一语义两处真源」条：色值真源在 token 层，场景不写副本）：
#   · 菜单开着：第 2 行格（作用行）与第 3 行格（普通行）**异色**；
#   · Esc 关闭后：两格**同色**。第 1 行是当前行（光标在首行，带 --hover 底），不拿它做参照。
# 反向必红：把 src/editor.ts 里的标记派发注释掉，第一条「异色」必红；把 onClose 清除注释掉，第二条「同色」必红。
#
# 覆盖边界（如实登记）：只跑 light 主题与 Esc 一条关闭路径；其余主题 / 关闭路径 / md 模式在视觉场景里判。
id: "1375-gutter-menu-mark"
item: 1375
tier: full
title: 行号 gutter 复制菜单开着时作用行换底色，Esc 关闭后恢复（code 模式，像素异色 / 同色）
fixtures: ["block-copy.txt"]
open: "block-copy.txt"
marker: "纯文本文件"
config:
  lineNumbers: on
steps:
  - name: 起点：code 文件已打开、gutter 常驻
    do: settle
    expect:
      - label: 文件已装载
        editor: { has: "纯文本文件" }
      - label: 配置已落盘（gutter 常驻来自启动口径）
        file: { path: env:config.json, has: "\"line_numbers\": \"on\"" }
      - shot: 起点

  - name: 记录磁盘基线（右键只读）
    do: record
    file: block-copy.txt
    as: baseline

  - name: 建立编辑器焦点（光标落在首行，第 1 行是当前行）
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }

  - name: 菜单打开前：第 2 行格与第 3 行格同色（两格都是普通行号格）
    do: settle
    expect:
      - label: 右键前没有作用行底色
        pixel:
          same:
            - [ { x: 241, y: 111, as: "第 2 行行号格" }, { x: 241, y: 136, as: "第 3 行行号格" } ]
          patch: 5
          tol: 10

  - name: 右键第 2 行行号
    do: click
    target: { x: 248, y: 111, button: right }
    expect:
      - label: 复制菜单在场
        ax: { has: "复制相对路径" }
      - label: 没有弹 WKWebView 原生菜单
        ax: { not: "/AXMenuItem \\((?:Look Up|Translate)[^)]*\\)/" }
      - label: 菜单开着：作用行（第 2 行）格与普通行（第 3 行）格异色
        pixel:
          differ:
            - [ { x: 241, y: 111, as: "第 2 行行号格（作用行）" }, { x: 241, y: 136, as: "第 3 行行号格" } ]
          patch: 5
          min: 16
      - shot: 菜单开着

  - name: Esc 关闭菜单
    do: key
    key: escape
    expect:
      - label: 菜单已关闭
        ax: { not: "复制相对路径" }
      - label: 关闭后作用行底色撤掉：两格回到同色
        pixel:
          same:
            - [ { x: 241, y: 111, as: "第 2 行行号格" }, { x: 241, y: 136, as: "第 3 行行号格" } ]
          patch: 5
          tol: 10
      - label: 焦点回到编辑器
        ax: { focused: "AXTextArea" }
      - shot: 菜单关闭后

  - name: 零写盘
    do: settle
    expect:
      - label: 文件逐字节与 mtime 都不变
        file: { path: block-copy.txt, unchangedSince: baseline, mtimeUnchangedSince: baseline }
---

# 1375-gutter-menu-mark —— 行号菜单作用行标记（change mark-gutter-menu-line-jan01）

## 本场景在验什么

右键行号弹出复制菜单时，被右键的那一格行号换底色（`--sel-band`）；Esc 关闭菜单后底色恢复。判据是同一份窗口截图上两格行号的底色异 / 同，不写色值。
