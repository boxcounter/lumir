---
id: "992-fullscreen-scroll-origin"
item: 992
tier: full
title: 表格全屏每次打开的滚动位置为原点（宽表接宽表，机器断言不继承上一次滚动）
fixtures: [table-fullscreen-wide.md]
open: table-fullscreen-wide.md
marker: "滚动原点场景"
config:
  keys: { "Cmd-j": "table.toggle-fullscreen" }
steps:
  - name: 宽表 A：caret 进表 → 打开全屏
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.5
    dy: 0.5
    expect:
      - label: 焦点在编辑器正文（命令发得出去的前置）
        ax: { focused: "AXTextArea" }
  - name: 打开宽表 A 的遮罩
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着（标签栏从 AX 树消失）
        ax: { not: "关闭 table-fullscreen-wide.md" }
  - name: 在遮罩里滚到非原点（滚动的落点与方向真机标定；读数由下面 fsScrollOrigin 判）
    do: scroll
    target: { x: 600, y: 400 }
    dx: 6
    expect:
      - label: 滚动已执行（是否滚走由最后一步 fsScrollOrigin 反证）
        ax: { not: "关闭 table-fullscreen-wide.md" }
  - name: Esc 关闭宽表 A
    do: key
    key: "escape"
    expect:
      - label: 遮罩退场
        ax: { has: "关闭 table-fullscreen-wide.md" }
  - name: 宽表 B：caret 进表 → 打开全屏
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 2" }
    dx: 0.5
    dy: 0.5
    expect:
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }
  - name: 打开宽表 B 的遮罩
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着
        ax: { not: "关闭 table-fullscreen-wide.md" }
  - name: 断言宽表 B 初始滚动位置为原点（机器读数，不是截图目测）
    do: fsScrollOrigin
    surface: table
    expect:
      - shot: 宽表 B 打开（应在最左最上）
---

# 992 表格全屏每次打开的滚动位置为原点（宽表接宽表）

真机（WKWebView）层的行为验收：`table.toggle-fullscreen` 打开的全屏遮罩，每次打开时滚动壳的初始
滚动位置必须为原点，不继承上一次打开（上一张宽表滚到中间后关闭）留下的位置。

## 覆盖（对应 `openspec/changes/fix-fullscreen-scroll-origin-dec11/tasks.md`）

| 任务 | 本场景的承接 |
|---|---|
| 4.1 扩展表格全屏场景 | 本文件 + `fixtures/table-fullscreen-wide.md`；触发走 `[keys]` 绑定的 ⌘J |
| 4.3 滚动位置读数通道 | `do: fsScrollOrigin`：读 `/__lumir-scroll-probe` 的 snapshot，取 `.lumir-table-fs-panel` 的 `scrollLeft` / `scrollTop`，非原点即 FAIL（StepError） |

## 判据口径

- **原点断言是机器读数，不是截图目测**：`do: fsScrollOrigin`（`scripts/acceptance/lib/fs-scroll-origin.mjs`）
  经 `/__lumir-scroll-probe` 端点读 `.lumir-table-fs-panel`（已加入 `scroll-probe.mjs` 的 `SCROLL_PROBE_CHAIN` 白名单）
  的 `scrollLeft` / `scrollTop`，两个都是 0 才 PASS。缺陷存在时（B 继承 A 的位置）读数非 0，判红。
- **滚动步只负责制造非原点态**：`do: scroll` 的落点与方向（`dx` 符号、面板内坐标）需真机标定；
  它不负责判定——判据全在最后一步的 fsScrollOrigin。标定前本场景可在真机窗口里按 Alex 的手感先走一遍。
- **「另一张」的两表发现**：宽表 B 在宽表 A（80 行）之后、可能不在初始发现范围，
  本场景的 `clickInNode`（`Markdown 表格 2`）依赖真机滚动把 B 带进发现范围——这是真机标定的另一处。
- **代码块同款**：视觉层由 `tests/visual/scenes/m277-code-block-fullscreen.spec.ts` 的 5.5c 覆盖（chromium），
  真机层对称场景见 `993-fullscreen-scroll-origin-codeblock.md`。
