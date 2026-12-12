---
# change align-link-activation-dec11（ADR 0010 对齐链第 1 环）：↗︎ 类链接的链接菜单。
# 编号按「相关既有场景 + 小写字母后缀」约定取 12m（item 取既有的 12）。本场景只走**键盘路径**：
# 编辑器正文里的链接没有 AX 节点、鼠标落点要靠窗口局部坐标，真机上不稳；鼠标路径（普通点击 / 拖拽不弹 /
# ⌘-点击直达）的判据在 tests/visual/scenes/activatable-link-menu-dec11.spec.ts（桩记账）。
# 光标 / 光标形状不在 AX 树里，按住 ⌘ 的光标与 vault 外只读文档的手形走 probes（待真机时段，见正文末节）。
id: "12m-link-menu-dec11"
item: 12
tier: full
title: 链接菜单：⌥⏎ 在外链上弹出、↑↓ ⌃N ⌃P 移动、Enter 执行、Esc 归还焦点
fixtures: [links.md]
open: links.md
marker: "第一条外链"
steps:
  - name: 回前台（⌥⏎ 与菜单键都要求窗口在前台；focusWindow 不带 click——正文单击固定落在 AXTextArea 左上 + (40,6)，即首行「第一条外链」，普通点击会弹出链接菜单、焦点被菜单接管成 AXMenuItem 而 INVALID；纯前台即可，光标已在首行外链上，与 12-links 同一条）
    do: focusWindow
    expect:
      - label: 编辑器仍可读，外链渲染成 title + ↗︎（光标在文档首 = 首条外链的起点）
        editor: { has: "/第一条外链↗/" }

  - name: ⌥⏎ 在光标处的外链上弹出链接菜单
    do: key
    key: "alt+return"
    expect:
      - shot: 菜单-打开
      - label: 菜单出现（读屏名「链接操作」）
        ax: { has: "链接操作" }
      - label: 首行是完整目标（外链解码后的 URL）
        ax: { has: "https://example.invalid/alpha" }
      - label: 项集：打开项（编辑面三项齐全之一）
        ax: { has: "在浏览器打开" }
      - label: 项集：复制项
        ax: { has: "复制链接" }
      - label: 项集：编辑项（只读面没有这一项，编辑面有）
        ax: { has: "编辑链接" }
      - label: 弹菜单不是打开：没有任何打开尝试的诊断事件
        file: { path: "env:logs/*.jsonl", not: '/"event":"link_open".*"category":"external"/' }

  - name: ⌃N 移到「复制链接」，Enter 执行
    do: keys
    keys: ["ctrl+n", "enter"]
    expect:
      - label: 剪贴板逐字等于链接目标（in-run 对照：不依赖上一轮残留）
        clipboard: { exact: "https://example.invalid/alpha" }
      - label: 成功提示
        ax: { has: "已复制链接" }
      - label: 菜单已关闭
        ax: { not: "链接操作" }
      - label: 焦点回到编辑器
        ax: { focused: "AXTextArea" }

  - name: ⌥⏎ 再开，↓ ↓ 到「编辑链接」，Enter：光标进目标源码、链接显露
    do: keys
    keys: ["alt+return", "down", "down", "enter"]
    expect:
      - shot: 编辑链接-之后
      - label: 链接显露源码（目标源码在场）
        editor: { has: "[第一条外链](https://example.invalid/alpha)" }
      - label: 菜单已关闭
        ax: { not: "链接操作" }
      - label: 文档没被改写（磁盘逐字节仍含原链接）
        file: { path: links.md, has: "[第一条外链](https://example.invalid/alpha)" }

  - name: ⌥⏎ 再开，Esc：菜单关闭、焦点回编辑器
    do: keys
    keys: ["alt+return", "escape"]
    expect:
      - label: 菜单已关闭
        ax: { not: "链接操作" }
      - label: 焦点回编辑器
        ax: { focused: "AXTextArea" }
      - label: Esc 没有触发原生关窗（app 仍在、编辑器可读）
        editor: { has: "第一条外链" }

  - name: ⌥⏎ 再开，⌃G 同样关闭
    do: keys
    keys: ["alt+return", "ctrl+g"]
    expect:
      - label: 菜单已关闭
        ax: { not: "链接操作" }
      - label: 焦点回编辑器
        ax: { focused: "AXTextArea" }
---

链接菜单（ADR 0010 裁决点 1 的方案 (3)）的真机键盘路径判据。

## 断言口径

- 本场景**不执行「在浏览器打开」**：那会真的唤起系统浏览器，且「打开」项走的是与 `⌘⏎` 同一条链路
  （场景 12 已覆盖 `link_open` 的 `outcome=opened`）。打开项在菜单里的接线判在视觉场景
  `tests/visual/scenes/activatable-link-menu-dec11.spec.ts`（桩记账 `open_external_url`）。
- 「弹菜单不是打开」的负向判据用日志文件的 `not`：它与同日线上一轮 run 的残留事件有交叉风险
  （见场景 12「诊断日志断言的残余风险」），因此与同步骤的 AX 正向断言联合构成判定。
- 键序列用 `keys`（单步多键），`alt+return` 是 ⌥⏎（键位表 token `Alt-Enter`，按物理键判定）。

## 待真机时段（不在本场景内，探针脚本已写）

`scripts/acceptance/probe-link-cursor.mjs` 与同目录说明 `scripts/acceptance/probes/link-activation.md`：
按住 ⌘ 时光标是否变箭头、vault 外只读文档内部链接是否无手形、普通点击外链时 WKWebView 是否零闪烁、
harness 外链是否可被 Tab 到达。这些是 change tasks 0.1 / 0.2 / 5.2 的剩余项；光标形状不在 AX 树里，
判据只能是带光标截屏，归 Alex 手感复核。
