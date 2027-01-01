---
# change fix-titlebar-slot-align-jan01：标题栏 harness 段左缘与 pane 分隔条对齐（Alex 2027-01-01 报：
# 27 寸 5K、窗口近乎全屏、harness 开着时会话段没与分隔条左对齐）。
#
# 对齐的机器判据在视觉层：`tests/visual/scenes/titlebar-slot-align-jan01.spec.ts` 对窗口宽 ×
# 分隔条比例 × 侧栏宽度 × 侧栏收起扫一遍，chromium（DPR 1）与 webkit（DPR 2）各判一次，偏差 ≤ 1px。
# 真机套件没有「两个节点左缘之差」这类跨节点几何断言，本场景只在真实 WKWebView 上留截图证据，
# 并判 harness 段与分隔条在场：大窗口 + 默认比例、侧栏收起（修前默认 1:1 下偏约 80px 的形态）、再展开。
# 截图里看「会话名钮左侧留白起点」是否落在分隔条那条竖线上。
id: "1355-titlebar-slot-align"
item: 1355
tier: full
title: 大窗口下 harness 段与分隔条对齐：近乎全屏、侧栏收起与展开三态截图
open: harness-note.md
marker: "HNL-ALPHA"
steps:
  - name: 窗口调大到 2560×1440（窗口管理器按工作区钳制，钳后值记进证据）
    do: resizeWindow
    width: 2560
    height: 1440
    settleMs: 800
    expect:
      - shot: 01-大窗口-单pane

  - name: ⌘⇧A 打开 harness pane（旁侧分栏，默认 1:1）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（分隔条在位）
        ax: { has: "分隔条" }
      - label: 标题栏 harness 段在场（新建会话钮的读屏名）
        node: { role: AXButton, name: "^新会话$", present: true }
      - shot: 02-大窗口-harness-默认比例

  - name: ⌘B 收起侧栏（修前此形态下 harness 段整段右偏约 80px：偏差约为 traffic 宽 ×（1 − 比例），1:1 时约 80px、0.72 时约 42px）
    do: keys
    keys: ["cmd+b"]
    expect:
      - label: 分隔条仍在位（收起侧栏不影响分栏）
        ax: { has: "分隔条" }
      - label: harness 段仍在场
        node: { role: AXButton, name: "^新会话$", present: true }
      - shot: 03-大窗口-harness-侧栏收起

  - name: ⌘B 展开侧栏
    do: keys
    keys: ["cmd+b"]
    expect:
      - label: harness 段仍在场
        node: { role: AXButton, name: "^新会话$", present: true }
      - shot: 04-大窗口-harness-侧栏展开

  - name: ⌘⇧A 收起 harness，回到单 pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 分隔条离场
        ax: { not: "分隔条" }
      - shot: 05-收起-单pane
---

大窗口下标题栏 harness 段与 pane 分隔条的对齐截图证据；判据主体在视觉层属性测试。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；不发送消息、不写任何文件。
  窗口尺寸改动只落验收实例的隔离存档。1420 全程不碰（实例走 `LUMIR_ACCEPTANCE_PORT=1430`）。
