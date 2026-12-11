---
id: "40o-fullscreen-scroll-origin"
item: 40
tier: full
title: 表格全屏每次打开的滚动位置为原点（横纵两轴，先证滚离再证复位）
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
  - name: 打开宽表 A
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着（标签栏从 AX 树消失）
        ax: { not: "关闭 table-fullscreen-wide.md" }
  - name: 宽表 A 横向滚离原点（负 dx = 右滚，wheel 直投 CGEvent）
    do: scroll
    target: { x: 600, y: 400 }
    dx: -18
    wheel: true
    expect:
      - label: 滚动已执行
        ax: { not: "关闭 table-fullscreen-wide.md" }
  - name: 断言宽表 A 确实横向滚离原点（正观测，防「没滚动也判过」）
    do: fsScrollOrigin
    surface: table
    moved: "x"
  - name: Esc 关闭宽表 A
    do: key
    key: "escape"
    expect:
      - label: 遮罩退场
        ax: { has: "关闭 table-fullscreen-wide.md" }
  - name: 宽表 B：caret 进表 → 打开全屏（dy 取 0.01，点 B 首行附近，落在窗口内）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 2" }
    dx: 0.5
    dy: 0.01
    expect:
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }
  - name: 打开宽表 B
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着
        ax: { not: "关闭 table-fullscreen-wide.md" }
      - label: 遮罩里是宽表 B（快照含 Deep Work B 标记，不是重开 A）
        ax: { has: "Deep Work B" }
  - name: 断言宽表 B 初始滚动位置为原点（横向复位）
    do: fsScrollOrigin
    surface: table
    expect:
      - shot: 宽表 B 打开（原点）
  - name: 宽表 B 纵向滚离原点（负 dy = 下滚）
    do: scroll
    target: { x: 600, y: 400 }
    dy: -18
    wheel: true
    expect:
      - label: 滚动已执行
        ax: { not: "关闭 table-fullscreen-wide.md" }
  - name: 断言宽表 B 纵向确实滚离原点
    do: fsScrollOrigin
    surface: table
    moved: "y"
  - name: Esc 关闭宽表 B
    do: key
    key: "escape"
    expect:
      - label: 遮罩退场
        ax: { has: "关闭 table-fullscreen-wide.md" }
  - name: 重开宽表 B，断言纵向复位为原点
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着
        ax: { not: "关闭 table-fullscreen-wide.md" }
  - name: 断言宽表 B 纵向复位（同一张重开）
    do: fsScrollOrigin
    surface: table
    expect:
      - shot: 宽表 B 重开（原点）
---

# 40o 表格全屏每次打开的滚动位置为原点（横纵两轴）

真机（WKWebView）层的行为验收：`table.toggle-fullscreen` 打开的全屏遮罩，每次打开时滚动壳的初始
滚动位置必须为原点，不继承上一次打开留下的位置。

## 覆盖（对应 `openspec/changes/fix-fullscreen-scroll-origin-dec11/tasks.md`）

| 任务 | 本场景的承接 |
|---|---|
| 4.1 扩展表格全屏场景 | 本文件 + `fixtures/table-fullscreen-wide.md`；触发走 `[keys]` 绑定的 ⌘J |
| 4.3 滚动位置读数通道 | `do: fsScrollOrigin`：读 `/__lumir-scroll-probe` 的 `.lumir-table-fs-panel` 的 `scrollLeft` / `scrollTop` |

## 判据口径

- **先证滚离、再证复位**：每段滚动之后紧跟 `do: fsScrollOrigin` 的 `moved: "x"` / `moved: "y"`（分轴断言 `scrollLeft>0` 或
  `scrollTop>0`），杜绝「没滚动、B 读数 0、缺陷存在也 PASS」的假绿（REVIEW.md「断言等价于子串」条）。
- **横纵两轴都覆盖**：横向由「宽表 A 滚右 → 宽表 B 复位」覆盖；纵向由「宽表 B 滚下 → 重开宽表 B 复位」覆盖。
- **fixture 与正文一致**：宽表 A 2 数据行（只横向溢出、保证宽表 B 紧随其后在 AX 树可达）；宽表 B 80 数据行
  （横纵都溢出）。`do: scroll` 的落点（面板内坐标）与 `dx` / `dy` 符号（负 = 右滚 / 下滚，README 标定）
  仍需真机标定；`moved: "x"` / `"y"` 会在对应轴滚动没生效时判红，不靠「滚动调用成功」这种无区分度判据。
- **代码块同款**：视觉层由 `tests/visual/scenes/m277-code-block-fullscreen.spec.ts` 的 5.5c 覆盖（chromium），
  真机层对称场景见 `62o-fullscreen-scroll-origin-codeblock.md`。
