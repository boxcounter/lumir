---
# 回归守卫（fix-image-click-offset-dec20）：徽章图片行之后的正文点击落点。
# 修前（真实 WKWebView）：vault 内可编辑文档点第 5 行落到第 7 行——图片 widget 冷启动时加载中状态行在流内，高度表停在
# 「图 + 状态行」，之后每一行 posAtCoords 下移；vault 外只读文档（几何已缓存、状态行出流）不复现，保留为对照。
# 判据：两处点击都落在第 5 行（ALPHA 目标行）。只用合成文本与合成 SVG，不碰真实 vault；外部文件写在 $outside 下。
# 判据读数只来自 WKWebView 真实运行（layoutProbe 只读 EditorView.state.selection，不 dispatch）。
id: "1320-readonly-click-after-image-probe-dec20"
item: 1320
tier: full
title: 回归守卫：徽章图片行之后的点击落点（vault 内可编辑 + vault 外只读对照）
fixtures: [readonly-click-after-image.md, readonly-click-badge.svg]
open: readonly-click-after-image.md
marker: "ALPHA-TARGET-ROW"
steps:
  - name: 内部对照：拿前台并把焦点交给编辑器（真实正文单击，落首行）
    do: focusWindow
    click: true
    expect:
      - label: 焦点在编辑器
        ax: { focused: "AXTextArea" }
      - label: 打开的是 vault 内文档（可编辑，不是外部只读）
        ax: { not: "（vault 外只读）" }

  - name: 内部对照：留一拍（观察是否为图片异步加载 / 测量的时序差）
    do: sleep
    ms: 1500
    expect:
      - shot: 00-内部对照现场
  - name: 内部对照：读第 5 行（ALPHA 目标行）与徽章图片 widget 的现场几何
    do: layoutProbe
    layout: { line: 5, reveal: { anchor: "ALPHA-TARGET-ROW", widgets: [".cm-lp-image"] } }
    expect:
      - label: 徽章图片 widget 在场一个
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 5, reveal_widget_total: 1 } }

  - name: 内部对照：点击第 5 行 ALPHA 目标行左侧文字
    do: clickEditor
    real: true
    dx: 45
    dy: 215
    settleMs: 400

  - name: 内部对照：读第 5 行的选区 head（可编辑文档的落点基线）
    do: layoutProbe
    layout: { line: 5, reveal: { anchor: "ALPHA-TARGET-ROW" } }
    expect:
      - label: 内部对照点击后光标落在第 5 行（ALPHA 目标行）
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 5, reveal_head: 60 } }

  - name: 写合成外部只读文档到 $outside（vault 外）
    do: vaultWrite
    file: "$outside/readonly-click-after-image-$runTag.md"
    content: |
      首行参照文字。
      
      笔记徽章：[![外部徽章](readonly-click-badge.svg)](note.md)
      
      ALPHA-TARGET-ROW-甲
      
      BRAVO-TARGET-ROW-乙
      
      CHARLIE-TARGET-ROW-丙
      
      DELTA-TARGET-ROW-丁
      
      ECHO-TARGET-ROW-戊

  - name: 打开 Quick Open（⌘P）
    do: key
    key: "cmd+p"
    channel: cgevent
    expect:
      - label: 输入框持焦
        ax: { has: "/AXComboBox \\(按路径快速打开文件\\)/" }

  - name: 输入外部绝对路径
    do: typeInNode
    target: { role: AXComboBox, name: "按路径快速打开文件|$outside" }
    text: "$outside/readonly-click-after-image-$runTag.md"

  - name: Enter 打开外部只读标签
    do: key
    key: enter

  - name: 等外部只读文档装载（AX 出现只读读屏名）
    do: waitFor
    waitFor:
      has: ["vault 外只读"]
    timeoutMs: 15000

  - name: 外部只读现场：同内容文档 + 只读读屏名
    do: settle
    expect:
      - label: 外部文档内容进入编辑器
        editor: { has: "ALPHA-TARGET-ROW" }
      - label: 活动标签读屏名带 vault 外只读
        ax: { has: "/（vault 外只读）/" }
      - shot: 01-外部只读徽章行与目标行

  - name: 外部只读：读第 5 行（ALPHA 目标行）与徽章图片 widget 的现场几何
    do: layoutProbe
    layout: { line: 5, reveal: { anchor: "ALPHA-TARGET-ROW", widgets: [".cm-lp-image"] } }
    expect:
      - label: 徽章图片 widget 在场一个
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 5, reveal_widget_total: 1 } }

  - name: 外部只读：点击第 5 行 ALPHA 目标行左侧文字（与内部对照同一窗口点）
    do: clickEditor
    real: true
    dx: 45
    dy: 250
    settleMs: 400

  - name: 外部只读：读第 5 行的选区 head（光标落点）
    do: layoutProbe
    layout: { line: 5, reveal: { anchor: "ALPHA-TARGET-ROW" } }
    expect:
      - label: 外部只读点击后光标落在第 5 行（ALPHA 目标行），不是图片之后的别的行
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 5, reveal_head: 60 } }
      - shot: 02-外部只读点击后

  - name: 收尾：删掉场景造的 $outside 外部文档（只在 $outside 之下）
    do: vaultRm
    file: "$outside/readonly-click-after-image-$runTag.md"
---

# 1320 — 徽章图片行之后的点击落点探针（dec20）

## 在验什么

Chromium 探针报告：vault 外只读文档里，徽章图片行之后的正文，`view.posAtCoords` 对 DOM 元素中心
返回的位置比实际元素低约两行（点击落点错行）。本场景在真实 WKWebView app 里用同一份合成文档复验：

1. **内部对照**：同一份内容以 vault 内文档打开（可编辑）。`layoutProbe` 读第 5 行（ALPHA 目标行）
   的 `reveal_head`，期望 60（第 5 行左端）。
2. **外部只读**：同一份内容写到 `$outside`（vault 外），经 Quick Open（⌘P）按绝对路径只读打开，
   断言标签读屏名带「（vault 外只读）」。在同一个窗口点重复点击第 5 行，再读 `reveal_head`，
   期望 60（第 5 行左端）；落到下文行（例如第 7 行 BRAVO，offset 80）即为复现。

`layoutProbe` 只读 `EditorView.state.selection` 与几何（不 dispatch、不改选区、不改文档）。
页面里徽章图片由 `readonly-click-badge.svg`（合成 240×80 SVG，fixture 复制进验收 vault）提供；
外部文档没有当前文件路径，图片路径按 vault 根相对解析（见 `resolveImagePath`）。
两处点击都用 `clickEditor real: true`（CGEvent 真实左键）；dx/dy 以本窗 1200×800 的真实排版标定：
内部对照带 doc-title 块（content_top 152.11）dy=215，外部只读没有 doc-title（content_top 42）dy=250。

## 首次真机跑（2026-12-20，WKWebView，1200×800）

- **外部只读：不复现**。点击第 5 行中心 → `reveal_head` = 60（第 5 行，正确）。附加扫描（同一 run
  之外）第 1/5/7/9/11/13 行中心 → head 0/60/80/100/122/142，全部与 `doc.line(n).from` 一致。
- **vault 内对照：复现，且偏 +2 行**。同一点按 → `reveal_head` = 80 = 第 7 行 BRAVO 行首。
  扫描第 4/5/6/7/8/9 行中心 → head 79/80/99/100/121/122（逐行 +2）；图片之前的第 1/2 行正确
  （0/8）。内部文档有 scroller 级 doc-title 块（`.cm-lp-doc-title-top`，无 frontmatter 时出现），
  外部只读文档没有 currentFilePath、没有这块；两者的 content_top 与行几何都不同。
- 结论：按「vault 外只读文档」这一条件，Chromium-only 的错位在真机 WKWebView **不复现**；
  但同一形态（徽章图片行之后的正文 posAtCoords 偏 +2 行）在 WKWebView 的 **vault 内**
  （带 doc-title 块、可编辑）文档上复现。它不是「只读面」专属，也不能归为纯 Chromium 测试桩产物。

## 边界

- 只判「光标落在哪一行」这一个读数；不宣称覆盖其他点击目标（链接 / 表格 / 图片本体）。
- `reveal_head` 的精确期望值（60）来自真实 WKWebView 的标定；dy 随窗口排版变。
- 合成 fixture 只含占位文本与合成 SVG；不涉及真实 vault 内容。
