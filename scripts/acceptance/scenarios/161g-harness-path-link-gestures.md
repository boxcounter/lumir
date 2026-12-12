---
# change fix-activatable-deviations-dec12（ADR 0010 对齐链第 4 环）：harness 路径链接的拖拽 / ⌃ / ⌥-点击不打开。
# 编号按「相关既有场景 + 小写字母后缀」约定取 161g（item 取既有的 161）。
#
# **待真机时段（只写不跑）**：本场景由实现 mission 起草，没有在真机上执行过。首次真机跑需校准：
#   ① 拖拽落点：路径按钮的 AX bbox 取按钮自身，dx 取 10pt（必须超过 4px 点击抖动、又不出按钮盒）；
#   ② ⌃-点击在 WKWebView 上会弹出系统次级菜单（Look Up / Copy 一类），点击后按 Esc 收起，再判标签数；
#   ③ 标签数用 AXRadioButton 的 name 判（同 161）。
# 机器层（chromium + WebKit）的判据在 tests/visual/scenes/fix-activatable-deviations-dec12.spec.ts。
id: "161g-harness-path-link-gestures"
item: 161
tier: full
title: harness 路径链接：元素内拖拽 / ⌃-点击 / ⌥-点击不打开，末步普通点击仍打开（对照）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-path-link.json"
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板以旁侧 pane 出现
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 点 composer 聚焦并输入提问
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|plmark" }
    text: "plmark"
  - name: 发送
    do: key
    key: enter
  - name: 等 mock 回答渲染完
    do: waitFor
    waitFor:
      has: ["路径链接验收"]
    timeoutMs: 30000

  - name: 在路径按钮内按下、右移 10pt、松开（拖拽，起止都在按钮内）
    do: drag
    target: { role: AXButton, name: "^path-link-target\\.md:12$" }
    dx: 10
    dy: 0
    settleMs: 600
    expect:
      - label: 没有新开 path-link-target.md 的标签（拖拽不激活）
        ax: { not: '/AXRadioButton \\(path-link-target\\.md\\)/' }
      - shot: 01-拖拽不打开

  - name: ⌃-点击路径按钮（系统次级点击）
    do: click
    target: { role: AXButton, name: "^path-link-target\\.md:12$", modifiers: ["ctrl"] }
  - name: Esc 收起可能弹出的系统菜单
    do: key
    key: escape
    channel: cgevent
  - name: 判标签数
    do: settle
    expect:
      - label: 没有新开标签（⌃-点击不激活）
        ax: { not: '/AXRadioButton \\(path-link-target\\.md\\)/' }
      - shot: 02-ctrl 点击不打开

  - name: ⌥-点击路径按钮
    do: click
    target: { role: AXButton, name: "^path-link-target\\.md:12$", modifiers: ["alt"] }
    expect:
      - label: 没有新开标签（⌥-点击不激活）
        ax: { not: '/AXRadioButton \\(path-link-target\\.md\\)/' }

  - name: 对照：不移动的普通点击仍打开（判据有区分度，不是恒不激活）
    do: click
    target: { role: AXButton, name: "^path-link-target\\.md:12$" }
  - name: 等落点稳定
    do: settle
    expect:
      - label: 新标签打开并成为前台
        ax: { has: '/AXRadioButton \\(path-link-target\\.md\\) Value: true/' }
      - shot: 03-普通点击打开
---

# 161g-harness-path-link-gestures —— 路径链接的手势表合规（change fix-activatable-deviations-dec12）

ADR 0010 第 3 条：⌃-点击让回系统次级点击、⇧ / ⌥-点击与拖拽让回原生选区，MUST NOT 激活。本场景在真机 WKWebView 上
验证 harness 路径链接按此行事；每条负向判据都以末步普通点击打开作正向对照。chromium 与 WebKit 的机器判据见
tests/visual/scenes/fix-activatable-deviations-dec12.spec.ts。**⇧-点击不入本场景**：真机通道没有 shift 修饰点击的
覆盖面差异（与 alt 同形），由机器层两引擎判。
