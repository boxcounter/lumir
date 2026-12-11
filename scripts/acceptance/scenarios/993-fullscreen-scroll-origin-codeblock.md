---
id: "993-fullscreen-scroll-origin-codeblock"
item: 993
tier: full
title: 代码块全屏每次打开的滚动位置为原点（机器断言不继承上一次滚动）
fixtures: [code-block-fullscreen-wide.md]
open: code-block-fullscreen-wide.md
marker: "滚动原点场景"
config:
  keys: { "Cmd-j": "code-block.toggle-fullscreen" }
steps:
  - name: 代码块 A：caret 进块 → 打开全屏
    do: clickInNode
    target: { role: "AXScrollArea", any: "Markdown 代码块 1" }
    dx: 0.5
    dy: 0.5
    expect:
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }
  - name: 打开代码块 A 的遮罩
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着
        ax: { not: "关闭 code-block-fullscreen-wide.md" }
  - name: 在遮罩里滚到非原点（落点与方向真机标定）
    do: scroll
    target: { x: 600, y: 400 }
    dx: 6
    expect:
      - label: 滚动已执行
        ax: { not: "关闭 code-block-fullscreen-wide.md" }
  - name: Esc 关闭代码块 A
    do: key
    key: "escape"
    expect:
      - label: 遮罩退场
        ax: { has: "关闭 code-block-fullscreen-wide.md" }
  - name: 代码块 B：caret 进块 → 打开全屏
    do: clickInNode
    target: { role: "AXScrollArea", any: "Markdown 代码块 2" }
    dx: 0.5
    dy: 0.5
    expect:
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }
  - name: 打开代码块 B 的遮罩
    do: key
    key: "cmd+j"
    expect:
      - label: 遮罩开着
        ax: { not: "关闭 code-block-fullscreen-wide.md" }
  - name: 断言代码块 B 初始滚动位置为原点
    do: fsScrollOrigin
    surface: codeblock
    expect:
      - shot: 代码块 B 打开（应在最左最上）
---

# 993 代码块全屏每次打开的滚动位置为原点

真机（WKWebView）层的行为验收：`code-block.toggle-fullscreen` 打开的全屏遮罩，每次打开时滚动壳的
初始滚动位置必须为原点，不继承上一次打开留下的位置。

## 覆盖（对应 `openspec/changes/fix-fullscreen-scroll-origin-dec11/tasks.md`）

| 任务 | 本场景的承接 |
|---|---|
| 4.2 代码块真机场景 | 本文件 + `fixtures/code-block-fullscreen-wide.md`；`do: fsScrollOrigin` 读 `.lumir-codeblock-fs-panel` 的 `scrollLeft` / `scrollTop` |

## 判据口径

- 与 992 同一条读数通道：`do: fsScrollOrigin`（surface=codeblock）读 `/__lumir-scroll-probe` 的
  `.lumir-codeblock-fs-panel`（已加入 `SCROLL_PROBE_CHAIN` 白名单），两个都是 0 才 PASS。
- 滚动步的落点与方向、以及块 B 的发现（块 A 150 行之后）都需真机标定。
