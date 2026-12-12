---
id: "50b-tab-menu-ctrl-g-dec11"
item: 50
tier: full
title: 标签右键菜单的 ⌃G 与 Esc 同样关闭；Tab 离开菜单即关闭（change propose-popup-nav-contract-dec11）
fixtures: [tabs-a.md, tabs-b.md]
seed:
  registry:
    - { id: acc-tabmenu-g, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-tabmenu-g: { tabs: [tabs-a.md, tabs-b.md], active: tabs-b.md }
steps:
  - name: 就绪起点——两个标签
    do: settle
    expect:
      - label: 两个标签都在
        ax: { count: { pattern: "关闭 ", exact: 2 } }

  - name: 右键第一个标签——菜单出现
    do: click
    target: { role: AXRadioButton, name: "^tabs-a\\.md$", button: right }
    expect:
      - label: 菜单在场
        ax: { has: "Close Other Tabs" }

  - name: ⌃G 关闭菜单
    do: key
    key: "ctrl+g"
    expect:
      - label: 菜单已收起
        ax: { not: "Close Other Tabs" }
      - label: 收起动作不关任何标签
        ax: { count: { pattern: "关闭 ", exact: 2 } }

  - name: 再右键并按 Tab——焦点离开菜单即被动关闭
    do: click
    target: { role: AXRadioButton, name: "^tabs-a\\.md$", button: right }
    expect:
      - label: 菜单在场
        ax: { has: "Close Other Tabs" }
  - name: 按 Tab
    do: key
    key: "tab"
    expect:
      - label: 菜单已收起
        ax: { not: "Close Other Tabs" }
      - label: 标签仍是两个
        ax: { count: { pattern: "关闭 ", exact: 2 } }
---

## 判据说明

统一导航合同（change propose-popup-nav-contract-dec11）的真机补充：合成事件下的矩阵场景（tests/visual/scenes/popup-nav-matrix.spec.ts）
不能代替真实 WKWebView 的键盘事件链，本场景只留最少的真机判据——**⌃G 与 Esc 对该浮层同样关闭**。
**待真机时段**：本场景只写不跑，由编排方在真机窗口统一执行。

## 环境与副作用

- 不写 vault 文件、不发消息；harness 相关的配置写回落在**隔离** `XDG_CONFIG_HOME` 的 config.json。
- 合成 vault `/tmp/lumir-m102-acceptance`；真实 vault 与 `~/.config/lumir` 全程不读写；1420 不碰。

## 本场景会真唤起系统应用吗

不会。本场景不打开外链、不调用系统默认应用。
