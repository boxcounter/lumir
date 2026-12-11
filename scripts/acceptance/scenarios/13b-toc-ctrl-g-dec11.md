---
id: "13b-toc-ctrl-g-dec11"
# item 取 1301 而非 13：batches.test.mjs 钉了「item 13 只选 13-toc」（M754 现场：13x 组曾被整组带出），本场景是它的 ⌃G 补充。
item: 1301
tier: full
title: 大纲浮层的 ⌃G 与 Esc 同样关闭，键位提示补上 ⌃G（change propose-popup-nav-contract-dec11：Esc ≡ ⌃G）
fixtures: [toc-outline.md]
open: toc-outline.md
marker: "第一部分说明段落"
steps:
  - name: 就绪起点（浮层未激活）
    do: settle
    expect:
      - label: 编辑器已装载本 fixture
        editor: { has: "第一部分说明段落" }

  - name: 点击 modeline 的位置指示段展开大纲
    do: click
    target: { role: AXButton, help: "点击展开大纲" }
    expect:
      - label: 浮层已展开，提示行覆盖 ⌃G（D86 补 ⌃G）
        ax: { has: "Esc ⌃G 关闭" }
      - shot: 浮层展开-提示含⌃G

  - name: ⌃G 关闭浮层（与 Esc 同一层栈、同一关闭函数）
    do: key
    key: "ctrl+g"
    expect:
      - label: 浮层已收起（提示串只存在于浮层里）
        ax: { not: "Esc ⌃G 关闭" }
      - label: 编辑器正文不变（⌃G 没有穿透成别的编辑动作）
        editor: { has: "第一部分说明段落" }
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
