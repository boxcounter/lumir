---
id: "1305-harness-composer-expand-chip-dec17"
item: 1305
tier: full
title: Harness 输入框展开 / 收起钮与底栏上下文标签：钮名随态翻转、草稿保持、标签随底栏在位
open: harness-note.md
marker: "HNL-ALPHA"
# change harness-composer-and-tips-dec17 的真机半边（(a) 段）。真实 WKWebView 的 AX 能观测的面：
# 展开钮是带读屏名的原生按钮（收起态「展开输入框」，展开态「收起输入框」，同钮两态）；点击切换前后
# 输入框里的草稿原样在场；上下文标签（「上下文：<文件> · 视口…」）仍可读（它现在挂在底栏里，与模型 /
# 模式选择器同排——「同一中心线、无溢出」这类几何归 chromium / webkit-realua 的
# tests/visual/scenes/harness-composer-tips-dec17.spec.ts；40% / 80% 高度读数同在该 spec，本场景不读 AX 高度）。
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-stream.json"
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位（发送钮）
        ax: { has: "/AXButton \\(发送\\)/" }
      - label: 展开钮在底栏，收起态读屏名「展开输入框」
        ax: { has: "/AXButton \\(展开输入框\\)/" }
      - label: 上下文标签仍在（路径 + 视口）
        ax: { has: "上下文：harness-note.md" }
      - shot: 01-起始态

  - name: 输入草稿
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|expd" }
    text: "expd"
    expect:
      - label: 草稿落在输入框
        ax: { has: "expd" }

  - name: 点展开钮
    do: click
    target: { role: AXButton, name: "^展开输入框$" }
    expect:
      - label: 同一钮翻成「收起输入框」，不再是「展开输入框」
        ax: { has: "/AXButton \\(收起输入框\\)/" }
      - label: 旧名不再在场
        ax: { not: "/AXButton \\(展开输入框\\)/" }
      - label: 草稿原样在场
        ax: { has: "expd" }
      - shot: 02-展开态

  - name: 再点回收起
    do: click
    target: { role: AXButton, name: "^收起输入框$" }
    expect:
      - label: 钮名回到「展开输入框」
        ax: { has: "/AXButton \\(展开输入框\\)/" }
      - label: 草稿仍在
        ax: { has: "expd" }
      - shot: 03-收起态
---

# 1305-harness-composer-expand-chip-dec17

## 在验什么

展开钮的读屏名随态翻转（D1350 / D1351）与草稿不丢；上下文标签进底栏后文案仍可读。

## 未覆盖（如实）

- 未在真机读 composer 的 40% / 80% 高度（AX 读不到可靠几何）：该判据只在 chromium 与 webkit-realua 的结构 spec 里有读数。
- 未在真机验「发送被拒时展开态保持」：由同一 spec 的发送被拒用例覆盖。
- 本场景在本次实现中尚未做真机 PASS 运行（实现 worker 无桌面会话），状态写作「未验」，由编排方 / 真机窗口补跑。
