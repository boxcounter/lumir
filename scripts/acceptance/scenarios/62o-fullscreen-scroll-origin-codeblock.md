---
id: "62o-fullscreen-scroll-origin-codeblock"
item: 62
tier: full
title: 代码块全屏每次打开的滚动位置为原点（横纵两轴，先证滚离再证复位）
fixtures: [code-block-fullscreen-wide.md]
open: code-block-fullscreen-wide.md
marker: "滚动原点场景"
config:
  keys: { "Cmd-j": "code-block.toggle-fullscreen" }
steps:
  - name: 焦点进编辑器首行（块内文本节点在 AX 里无 bbox，clickInNode 点不到代码块；改用 clickEditor + ⌃N，与 62 同一条）
    do: clickEditor
    dx: 40
    dy: 6
    expect:
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }
  - name: caret 下移到代码块 A（⌃N × 5 ⇒ 第 6 行 alpha-a；块 A 跨 5..8，±1 步仍落块内）
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n"]
    expect:
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }
  - name: 打开代码块 A
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着
        ax: { not: "关闭 code-block-fullscreen-wide.md" }
  - name: 代码块 A 横向滚离原点（负 dx = 右滚）
    do: scroll
    target: { x: 600, y: 400 }
    dx: -18
    wheel: true
    expect:
      - label: 滚动已执行
        ax: { not: "关闭 code-block-fullscreen-wide.md" }
  - name: 断言代码块 A 确实横向滚离原点
    do: fsScrollOrigin
    surface: codeblock
    moved: "x"
  - name: Esc 关闭代码块 A
    do: key
    key: "escape"
    expect:
      - label: 遮罩退场
        ax: { has: "关闭 code-block-fullscreen-wide.md" }
  - name: caret 下移到代码块 B（从第 6 行再 ⌃N × 7 ⇒ 第 13 行 alpha-b；块 B 跨 12..163，±1 步仍落块内）
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n"]
    expect:
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }
  - name: 打开代码块 B
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着
        ax: { not: "关闭 code-block-fullscreen-wide.md" }
      - label: 遮罩里是代码块 B（快照含 alpha-b 标记，不是重开 A）
        ax: { has: "alpha-b" }
  - name: 断言代码块 B 初始滚动位置为原点（横向复位）
    do: fsScrollOrigin
    surface: codeblock
    expect:
      - shot: 代码块 B 打开（原点）
  - name: 代码块 B 纵向滚离原点（负 dy = 下滚）
    do: scroll
    target: { x: 600, y: 400 }
    dy: -18
    wheel: true
    expect:
      - label: 滚动已执行
        ax: { not: "关闭 code-block-fullscreen-wide.md" }
  - name: 断言代码块 B 纵向确实滚离原点
    do: fsScrollOrigin
    surface: codeblock
    moved: "y"
  - name: Esc 关闭代码块 B
    do: key
    key: "escape"
    expect:
      - label: 遮罩退场
        ax: { has: "关闭 code-block-fullscreen-wide.md" }
  - name: 重开代码块 B，断言纵向复位为原点
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着
        ax: { not: "关闭 code-block-fullscreen-wide.md" }
  - name: 断言代码块 B 纵向复位（同一块重开）
    do: fsScrollOrigin
    surface: codeblock
    expect:
      - shot: 代码块 B 重开（原点）
---

# 62o 代码块全屏每次打开的滚动位置为原点（横纵两轴）

真机（WKWebView）层的行为验收：`code-block.toggle-fullscreen` 打开的全屏遮罩，每次打开时滚动壳的
初始滚动位置必须为原点，不继承上一次打开留下的位置。

## 覆盖（对应 `openspec/changes/fix-fullscreen-scroll-origin-dec11/tasks.md`）

| 任务 | 本场景的承接 |
|---|---|
| 4.2 代码块真机场景 | 本文件 + `fixtures/code-block-fullscreen-wide.md`；`do: fsScrollOrigin` 读 `.lumir-codeblock-fs-panel` |

## 判据口径

- 与 40o 同一条读数通道与同一套「先证滚离、再证复位」判据。代码块 A 2 行（只横向溢出、保证块 B 紧随其后在
  AX 树可达）；代码块 B 150 行（横纵都溢出）。横向由「块 A 滚右 → 块 B 复位」覆盖，纵向由「块 B 滚下 → 重开块 B 复位」覆盖。
- 滚动落点与 `dx` / `dy` 符号（负 = 右滚 / 下滚）需真机标定；`moved: "x"` / `"y"` 在对应轴滚动没生效时判红。
