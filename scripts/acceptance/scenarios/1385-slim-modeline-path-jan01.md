---
id: "1385-slim-modeline-path-jan01"
item: 1385
tier: full
title: modeline 左段只留大纲指示段：不显示文件路径、不显示「（未保存）」，未保存只看标签，当前文件看标签选中态
fixtures: [tabs-a.md]
open: tabs-a.md
marker: "标签场景 A"
# change slim-modeline-path-jan01（Alex 2027-01-01 节点 1 批准）的真机场景。结构 / 计算属性的完整判据
#（左段只剩 .modeline-section、段首无「›」）在 tests/visual/scenes/restyle-skeleton.spec.ts；本场景守
# 真实 WKWebView 的 AX 树里 modeline 不再出现路径与「（未保存）」。vault 外只读标签的悬停提示（完整绝对路径）
# 由 707-gutter-copy 的外部文件步骤判。
steps:
  - name: 起始：当前文件由标签选中态表达，modeline 里没有文件名
    do: settle
    expect:
      - label: 编辑器装载 tabs-a
        editor: { has: "标签场景 A" }
      - label: 标签选中态（AXRadioButton Value 为 true）
        ax: { has: '/AXRadioButton \(tabs-a\.md\) Value: true/' }
      - label: modeline 在场（右段「N 行」节点正观测，下面两条负向断言因此有读数）
        node: { role: AXStaticText, name: '^\d+ 行$', present: true }
      - label: 反向：全树没有文本恰为 tabs-a.md 的 AXStaticText（旧 modeline 路径段的形态；标签与树行不是文本节点，编辑器内部文本不计）
        node: { role: AXStaticText, name: '^tabs-a\.md$', present: false }
      - shot: 01-起始

  - name: 键入内容（标签转 dirty）
    do: type
    text: "SLIM1385"
    expect:
      - label: 输入落进文档
        editor: { has: "SLIM1385" }
      - label: 标签读屏名带「（未保存）」（未保存只由标签表达）
        ax: { has: '/AXRadioButton \(tabs-a\.md（未保存）\) Value: true/' }
      - label: 反向：没有任何文本节点带「（未保存）」（旧 modeline 后缀的形态是 AXStaticText「tabs-a.md（未保存）」）
        node: { role: AXStaticText, name: '（未保存）', present: false }
      - shot: 02-未保存

  - name: ⌘S 保存
    do: key
    key: "cmd+s"
  - name: 等落盘
    do: waitForFile
    waitForFile: { path: "tabs-a.md", has: "SLIM1385" }
    timeoutMs: 15000
    expect:
      - label: 保存后标签读屏名不再带「（未保存）」
        ax: { has: '/AXRadioButton \(tabs-a\.md\) Value: true/' }
      - label: 全树不再有「（未保存）」
        ax: { not: "（未保存）" }
      - shot: 03-已保存
---

# 1385-slim-modeline-path-jan01

## 本场景在验什么

modeline 左段原是「文件路径（dirty 时带「（未保存）」）› 当前标题链」。change slim-modeline-path-jan01
把路径段与后缀删掉，左段只留大纲指示段。真机判据三条：

1. 当前文件只由标签选中态表达：`AXRadioButton (tabs-a.md) Value: true`。
2. modeline 不出现文件名：全树没有文本恰为 `tabs-a.md` 的 `AXStaticText`（旧 modeline 路径段正是这个形态，
   见场景 34 的历史 AX 记录）。标签是 `AXRadioButton`、树行是 `AXButton`，不会误命中；编辑器内部文本由
   `lib/ax.mjs` 的 `hasEditorAncestor` 排除。
3. 未保存只由标签表达：dirty 时标签读屏名是 `tabs-a.md（未保存）`，而没有任何 `AXStaticText` 带「（未保存）」。

## 反向必红（真机跑批时做）

把 `src/shell.ts` 的路径段加回（或在 master 上跑本场景），第 1 步「没有文本恰为 tabs-a.md 的 AXStaticText」与
第 2 步「没有文本节点带（未保存）」都应判红。本 worker 不起真机（批次纪律），只过契约检查；读数由 lead 合并后跑批补记。

## 已知边界

- 「段首没有 ›」与「左段只剩指示段」是 DOM / 计算属性判据，真机 AX 读不到伪元素，归 `restyle-skeleton.spec.ts`。
- 会写 `tabs-a.md`：验收 vault 每个场景按 fixture 重建，不影响其他场景。
