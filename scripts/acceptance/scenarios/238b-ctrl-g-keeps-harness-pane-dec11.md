---
id: "238b-ctrl-g-keeps-harness-pane-dec11"
item: 238
tier: full
title: harness 面板里按 ⌃G 不收面板（pane 层豁免）；有浮层时只收浮层，Esc 才收面板（change propose-popup-nav-contract-dec11）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: 没有任何浮层时按 ⌃G
    do: key
    key: "ctrl+g"
    expect:
      - label: 面板仍在（⌃G 不收 pane 层）
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 展开权限浮层再按 ⌃G
    do: click
    target: { name: "^权限模式：" }
    expect:
      - label: 浮层在场
        ax: { has: "读自动放行；写操作都先问你" }
  - name: ⌃G
    do: key
    key: "ctrl+g"
    expect:
      - label: 只收了浮层
        ax: { not: "读自动放行；写操作都先问你" }
      - label: 面板仍在
        ax: { has: "/AXButton \\(发送\\)/" }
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
