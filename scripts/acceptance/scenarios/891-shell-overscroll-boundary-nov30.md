---
# 壳层滚动边界的真机判据（change fix-editor-overscroll-shell-nov30，tasks 3.3）。
#
# 状态：**已真机跑过**（2026-11-30：未修版本 PASS、修复后 PASS）。首跑确认 modeline 栏宽入口钮的
# AX bbox 可读（`@1693,1324 90×41`）；两支原卷在
# `.local/acceptance/2026-11-30/891-shell-overscroll-boundary-nov30-{unfixed,fixed}/`。
#
# 判据锚点：modeline 右段的「栏宽」入口（AXPopUpButton，`栏宽：调整阅读内容区域宽度`）是模型行内
# 一个有 bbox 的 flex 子项——模型行被抬高 / 压低时它逐值移动，因此用 `geom` 的
# `record` → `unchangedSince` 判「模型行没动」，再用不带基线的 `geom` 判它仍完整落在视口内。
# **该 bbox 对合成层回弹是盲的**（未修版本本场景也 PASS）：回弹判据见手势保持期像素，
# 本场景只守 AX 可见几何与内层滚动回归，不能单凭它宣称回弹已修。
#
# **本场景不能单独证明 WKWebView 回弹已修**：2026-11-30 实测，合成层回弹期间 DOM 的
# getBoundingClientRect 与 AX bbox 逐值不变，未修版本本场景也 PASS。回弹判据 = 手势保持期的
# 像素读数（cgevent-click.swift mode 9 + 截图，见
# .local/probes/editor-overscroll-shell-nov30/readings.md）；本场景守 AX 可见几何、内层滚动与
# 长短文 / 双 pane / 窗口尺寸的回归，是回弹判据的必要但不充分条件。
#
# 滚动通道：`do: scroll` + `wheel: true` 直接投 CGEvent 滚轮（KimiCU 的 scroll 在本 app 的
# `.cm-scroller` 上产不出位移，见 224 的「已知边界」）；dy 正数 = 上滚、负数 = 下滚。
#
# 分栏步的边界：`editor` / `do: open` 的 marker 读的是 AX 里第一个 AXTextArea（DOM 顺序 = 左
# pane），右 pane 的正文没有可断言通道（79 的「已知边界」）。因此分栏步的断言只落在壳层几何上，
# 「内容确实在右 pane」由 79 的场景覆盖，本场景不重复断言。
id: "891-shell-overscroll-boundary-nov30"
item: 891
tier: full
title: 壳层滚动边界：内容 pane 到底 / 到顶继续滚不抬高 modeline（单双 pane、长短文、窗口尺寸）
open: tabs-long.md
marker: "TOP-MARK"
steps:
  - name: 静止态：记录 modeline 锚点（栏宽入口钮）
    do: settle
    expect:
      - label: modeline 栏宽入口在场且有 bbox（后续判据的锚点）
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
          minHeight: 10
          record: "modeline-rest"
      - shot: 01-静止

  - name: 把窗口置为 key window 并让编辑器拿到焦点（滚轮落点前置）
    do: focusWindow
    click: true

  - name: 长文滚到末尾（真实滚轮，负数 = 下滚）
    do: scroll
    target: { x: 520, y: 360 }
    dy: -120
    wheel: true
    settleMs: 700
    expect:
      - label: 末段已滚进渲染窗口（到底的正向见证）
        editor: { has: "填充 85 行" }

  - name: 到底后继续向下滚（向下越界段）
    do: scroll
    target: { x: 520, y: 360 }
    dy: -30
    wheel: true
    settleMs: 500
    expect:
      - label: modeline 锚点逐值未变（越界不抬高 / 压低模型行）
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
          unchangedSince: "modeline-rest"
      - label: modeline 锚点仍完整落在视口内
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
      - shot: 02-到底继续滚

  - name: 回到文首（真实滚轮，正数 = 上滚）
    do: scroll
    target: { x: 520, y: 360 }
    dy: 200
    wheel: true
    settleMs: 700
    expect:
      - label: 首段标记回到渲染窗口（到顶的正向见证）
        editor: { has: "TOP-MARK" }

  - name: 到顶后继续向上滚（向上越界段）
    do: scroll
    target: { x: 520, y: 360 }
    dy: 30
    wheel: true
    settleMs: 500
    expect:
      - label: modeline 锚点逐值未变（向上越界同样不动壳层）
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
          unchangedSince: "modeline-rest"
      - shot: 03-到顶继续滚

  - name: 打开不足一屏的短文档
    do: open
    file: foo.md
    marker: "Foo"
    expect:
      - label: 短文档已打开（首个 AXTextArea 的正文可见）
        editor: { has: "Foo" }
      - label: 短文档静止态的 modeline 锚点
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
          minHeight: 10
          record: "modeline-short"

  - name: 短文档向下越界
    do: scroll
    target: { x: 520, y: 360 }
    dy: -30
    wheel: true
    settleMs: 500
    expect:
      - label: 短文档无内层滚动量时 modeline 仍不动
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
          unchangedSince: "modeline-short"
      - shot: 04-短文档越界

  - name: 短文档向上越界
    do: scroll
    target: { x: 520, y: 360 }
    dy: 30
    wheel: true
    settleMs: 500
    expect:
      - label: 短文档向上越界 modeline 仍不动
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
          unchangedSince: "modeline-short"

  - name: 分栏（⌥S），在新 pane 打开另一份长文
    do: key
    key: "alt+s"
    expect:
      - label: 分栏成立（分隔条在场）
        ax: { has: "分隔条" }

  - name: 在右 pane 打开长文（不给 marker：右 pane 正文无可断言通道，见文件头）
    do: open
    file: end-marker-long.md

  - name: 等打开落地
    do: settle

  - name: 分栏态在右 pane 下滚到底后继续越界
    do: scroll
    target: { x: 900, y: 360 }
    dy: -200
    wheel: true
    settleMs: 700
    expect:
      - label: 分栏态向下越界 modeline 锚点未变
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
          unchangedSince: "modeline-rest"
      - shot: 05-分栏到底

  - name: 分栏态继续向下越界一次
    do: scroll
    target: { x: 900, y: 360 }
    dy: -30
    wheel: true
    settleMs: 500
    expect:
      - label: 分栏态越界输入仍不移动 modeline
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
          unchangedSince: "modeline-rest"
      - label: modeline 锚点仍完整落在视口内
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }

  - name: 缩窗到 900px（窗口尺寸跨度）
    do: resizeWindow
    width: 900
    settleMs: 900
    expect:
      - label: 缩窗后重新记录 modeline 锚点（右簇随窗口重排）
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
          minHeight: 10
          record: "modeline-narrow"
      - shot: 06-缩窗

  - name: 缩窗后向下越界
    do: scroll
    target: { x: 600, y: 360 }
    dy: -200
    wheel: true
    settleMs: 700
    expect:
      - label: 缩窗后越界不移动 modeline
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
          unchangedSince: "modeline-narrow"
      - label: 缩窗后 modeline 锚点仍完整落在视口内
        geom:
          target: { role: AXPopUpButton, name: "栏宽：调整阅读内容区域宽度" }
      - shot: 07-缩窗越界
---

# 壳层滚动边界的真机判据

本场景判「内容 pane 的越界滚动不把壳层 / modeline 抬起」这一条不变量（AX 可见几何层）：

- 单 pane 长文：静止、到底继续滚、回到文首、到顶继续滚；
- 短文档（不足一屏）：向下 / 向上越界；
- 双 pane：在右 pane 越界（壳层几何判据）；
- 窗口尺寸：默认宽与 900px 两档；
- 每个越界段都同时判「锚点逐值未变」与「锚点完整落在视口内」。

**本场景不覆盖**：

- **WKWebView 合成层回弹**：AX bbox 对它是盲的，未修版本本场景也 PASS。回弹判据是手势保持期的
  像素读数（`cgevent-click.swift` mode 9 + 截图），现有原生证据只覆盖 900×800、双文档 pane、
  light 主题、向下与向上越界；单 pane、doc+harness、三主题、侧栏、浮层与宽度逐档的保持期像素
  **仍未验**（见 proposal 节点 2 与 tasks 2.4 的未覆盖清单）。
- 「根真实溢出 / 可视视口回弹」的机制归因不在本场景：本场景只判 `modeline` 几何，机制读数归
  探针的 rest / normal / overscroll / release 时点。
- 返回左右 pane 各自的 `scrollTop`：验收套件没有该读数通道（README「已知边界」的滚动条），
  由探针补。
