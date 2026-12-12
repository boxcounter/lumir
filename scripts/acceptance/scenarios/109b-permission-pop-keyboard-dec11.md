---
id: "109b-permission-pop-keyboard-dec11"
item: 109
tier: full
title: 权限浮层的键盘游标：打开即持焦于当前档，↓ + Enter 选定，⌃G 收浮层且不收面板（change propose-popup-nav-contract-dec11）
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
      - label: 权限 chip 在场，出厂档为保险库写入
        ax: { has: "权限模式：保险库写入（点击切换）" }

  - name: 点权限 chip 展开浮层（焦点随即进入当前档位项）
    do: click
    target: { name: "^权限模式：" }
    expect:
      - label: 三档在场
        ax: { has: "完全访问" }

  - name: ↓ 把游标（焦点）移到「完全访问」，Enter 选定
    do: keys
    keys: ["down", "enter"]

  - name: 等 chip 读数翻成完全访问档
    do: waitFor
    waitFor:
      has: ["权限模式：完全访问（点击切换）"]
    timeoutMs: 15000
    expect:
      - label: 选定不自动关浮层（既有裁决）
        ax: { has: "/AXMenuItem/" }
      - label: 写回落盘
        file: { path: "env:config.json", has: "\"permission_mode\": \"full_access\"" }

  - name: ⌃G 只收浮层
    do: key
    key: "ctrl+g"
    expect:
      - label: 浮层已收起
        ax: { not: "/AXMenuItem/" }
      - label: harness 面板仍在
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 鼠标点开权限 chip 菜单，⇧Tab 关闭且焦点回 chip（评审 r1 P2-1 真机版）
    do: click
    target: { name: "^权限模式：" }
    expect:
      - label: 三档在场（菜单已开）
        ax: { has: "/AXMenuItem/" }
  - name: 按 ⇧Tab
    do: key
    key: "shift+tab"
    expect:
      - label: 菜单关闭（AXMenuItem 不在场）
        ax: { not: "/AXMenuItem/" }
      - label: 焦点落在 chip 上
        ax: { focused: { role: "AXPopUpButton", name: "权限模式" } }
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
