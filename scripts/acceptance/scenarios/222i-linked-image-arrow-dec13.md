---
# change fix-linked-image-arrow-wrap-dec13（Alex 2026-12-13「修，请你安排」+ 外观选 A；同日解除「先不安排真机」，本场景只写、过 --check、不由本 change 跑）：
# 套在链接里的图片，外层链接的 ↗︎ 尾标贴在图片右下角外侧、与图片同一行框（修前单独掉到图片下一行）。
# 编号按约定取 222i（item 取既有的 222：图片 fixture 一族；222g / 222h 是上两环的手势与并显）。
#
# **待真机时段（只写不跑，由 device-runner 统一安排）**：首次真机跑需校准：
#   ① 「尾标与图片同一行」没有 AX 区分度：尾标是 aria-hidden 的装饰、不进 AX 树，AXImage 的 bbox 也给不出尾标位置——只留截图
#      （01 渲染态），由人看「↗ 紧贴徽章 / 宽图右下角、没有单独一行」；机器判据（尾标底边 = 图片底边、左缘贴图片右缘、不越出栏宽、
#      行高不多一行）在 tests/visual/scenes/linked-image-arrow-dec13.spec.ts（chromium + webkit-realua）。
#   ② 点尾标的落点按 AXImage 的 bbox 比例外推（尾标没有 AX 节点）：小徽章 88×20 → dx 1.07 / dy 0.75（图片右缘外 6pt、下半部）；
#      宽图尾标真机实测落在**栏右缘**（窗口 x≈1098，即 bbox 右缘外 ~59pt，dx≈1.09 / dy≈0.88），不是图片右缘外 6pt；
#      且该尾标点击的 flake 根因是**前一步 badge 菜单的 Esc 走了默认通道**（KimiCU press_key 不投真 escape、菜单未真正关，
#      残留状态吞掉后续宽图点击），badge Esc 改 channel: cgevent 后稳定命中；落点走 CGEvent 单点（doubleClick mode:1）。
#      点偏到图片上同样弹菜单 / 打开链接（图片本体也按外层链接），所以 PASS 不单独证明「点中了尾标」——落点由截图 02 / 04 复核。
#   ③ 进入链接用 ⌃N / ⌃F（focusWindow 的正文单击把光标放在首行；⌃N ×4 到徽章行首 = 链接起点，端点不显露；⌃F ×3 进到图片引用内部）。
#      AXTextArea 的 value 是渲染窗口的可见文字（REVIEW.md「断言等价于子串」条的读数），显露后链接原文进入 value，渲染态时不在。
#   ④ ⌘-点击会唤起系统浏览器打开 example.invalid（与 12e 同口径），之后先 focusWindow 拿回前台。
#   ⑤ 光标形态（套链接的图片应为链接手形、不是放大镜）不在 AX 树里，hover 后截图 01b 留证；截图是否带系统光标随截图通道而定，
#      拍不到光标时该项转人工手感（机器判据在 chromium + WebKit 场景的「外观如实」用例与 activatable-census）。
id: "222i-linked-image-arrow-dec13"
item: 222
tier: full
title: 套链接的图片：↗︎ 尾标贴图片右下角同一行 / 单击尾标弹链接菜单 / ⌘-点击打开外链 / 光标进入后显露原文
fixtures: [linked-image-arrow.md, linked-badge.svg, image-width-probe-wide.svg]
open: linked-image-arrow.md
marker: "LINK222I"
steps:
  - name: 拿前台并建立 key window 与编辑器焦点（真实正文单击落在首行，不写文档）
    do: focusWindow
    click: true
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
      - label: 两张图都渲染成图片（渲染态，链接源码不在可见文字里）
        editor: { not: "example.invalid/badge222i" }
      - shot: 01-渲染态（↗ 贴徽章与宽图右下角、没有单独一行）

  - name: 悬停在徽章上——截图留证光标形态（应为链接手形，不是放大镜；AX 读不到光标，只截图）
    do: hover
    target: { role: AXImage, any: "linked-badge.svg" }
    settleMs: 400
    expect:
      - shot: 01b-悬停徽章（光标应为手形）

  - name: 记下文件基线（装饰与激活 MUST NOT 改写磁盘内容）
    do: record
    as: 文件基线
    file: linked-image-arrow.md

  - name: 单击小徽章右侧的尾标（落点见头注②）
    do: clickInNode
    target: { role: AXImage, any: "linked-badge.svg" }
    dx: 1.07
    dy: 0.75
    expect:
      - label: 链接菜单出现（读屏名「链接操作」）
        ax: { has: "链接操作" }
      - label: 菜单首行是徽章外链的完整目标
        ax: { has: "https://example.invalid/badge222i" }
      - shot: 02-单击徽章尾标弹菜单

  - name: Esc 关菜单，焦点回编辑器
    do: key
    key: escape
    channel: cgevent
    settleMs: 800
    expect:
      - label: 焦点回到编辑器正文
        ax: { focused: "AXTextArea" }

  - name: 单击宽图尾标（CGEvent 单点通道，见头注②；放在 ⌘-点击之前避开浏览器唤起）
    do: doubleClick
    target: { role: AXImage, any: "image-width-probe-wide.svg" }
    dx: 1.10
    dy: 0.85
    mode: 1
    settleMs: 600
    expect:
      - label: 链接菜单出现
        ax: { has: "链接操作" }
      - label: 菜单首行是宽图外链的完整目标
        ax: { has: "https://example.invalid/wide222i" }
      - shot: 03-单击宽图尾标弹菜单

  - name: Esc 关菜单
    do: key
    key: escape
    expect:
      - label: 焦点回到编辑器正文
        ax: { focused: "AXTextArea" }

  - name: 记下日志基线（下一步要证「落了一条新的外链打开事件」）
    do: record
    as: 日志基线1
    file: "env:logs/*.jsonl"

  - name: ⌘-点击小徽章右侧的尾标
    do: click
    target: { role: AXImage, any: "linked-badge.svg", modifiers: ["meta"] }
    dx: 1.07
    dy: 0.75
    settleMs: 800
    expect:
      - label: 打开链路没有报错
        ax: { not: "/打不开这类链接|打开链接失败/" }

  - name: 诊断日志确认 ⌘-点击走到了外链打开
    do: sleep
    ms: 1200
    expect:
      - label: 诊断日志被追加（与日志基线比 sha256）
        file: { path: "env:logs/*.jsonl", changedSince: 日志基线1 }
      - label: 追加的是外链打开事件（link_open，category=external、outcome=opened）
        file: { path: "env:logs/*.jsonl", has: '/^.*"category":"external".*"event":"link_open".*"outcome":"opened".*$/' }

  - name: 重新拿回前台（上一步唤起了系统浏览器）
    do: focusWindow
    click: true
    expect:
      - label: 焦点回到编辑器正文
        ax: { focused: "AXTextArea" }

  - name: 记下日志基线（宽图那一次）
    do: record
    as: 日志基线2
    file: "env:logs/*.jsonl"

  - name: ⌘-点击宽图右下角外侧的尾标
    do: click
    target: { role: AXImage, any: "image-width-probe-wide.svg", modifiers: ["meta"] }
    dx: 1.09
    dy: 0.88
    settleMs: 800
    expect:
      - label: 打开链路没有报错
        ax: { not: "/打不开这类链接|打开链接失败/" }

  - name: 诊断日志确认宽图的 ⌘-点击也走到了外链打开
    do: sleep
    ms: 1200
    expect:
      - label: 诊断日志再次被追加
        file: { path: "env:logs/*.jsonl", changedSince: 日志基线2 }
      - label: 追加的是外链打开事件
        file: { path: "env:logs/*.jsonl", has: '/^.*"category":"external".*"event":"link_open".*"outcome":"opened".*$/' }

  - name: 拿回前台，光标回到首行
    do: focusWindow
    click: true
    expect:
      - label: 焦点回到编辑器正文
        ax: { focused: "AXTextArea" }

  - name: 光标走进徽章链接内部（⌃N ×4 到徽章行首，⌃F ×3 进到图片引用里；见头注③）
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+f", "ctrl+f", "ctrl+f"]
    expect:
      - label: 链接整条显露原文（光标真的进了链接；丢键会红在这里）
        editor: { has: "[![徽章](linked-badge.svg)](https://example.invalid/badge222i)" }
      - label: 另一条链接仍是渲染态
        editor: { not: "example.invalid/wide222i" }
      - shot: 04-显露态（原文一行在上、徽章在下、不带尾标）

  - name: 收尾断言
    do: sleep
    ms: 300
    expect:
      - label: 源文件全程逐字节未变（sha256 + mtime 双比；装饰、点击与显露都不改写源文件，ADR 0003 §3）
        file: { path: linked-image-arrow.md, unchangedSince: 文件基线, mtimeUnchangedSince: 文件基线 }
---

# 222i-linked-image-arrow-dec13 —— 套链接图片的尾标位置（change fix-linked-image-arrow-wrap-dec13）

| 要判的东西 | 通道 | 说明 |
|---|---|---|
| ↗︎ 与图片同一行、贴右下角 | 截图 01（人看） | 尾标 aria-hidden、不进 AX；几何判据在 chromium + WebKit 场景 |
| 套链接图片的光标是手形 | 截图 01b（hover 后；头注⑤） | 机器判据：computed cursor = pointer、按住 ⌃ = default（两引擎）与普查 |
| 单击尾标弹链接菜单 | AX：菜单读屏名 + 首行目标 | 落点按 AXImage bbox 外推（头注②）；落到图片上也会弹同一个菜单，截图复核落点 |
| ⌘-点击打开外链 | 诊断日志 `link_open`（external / opened）+ 日志 sha256 变化 | 真机日志不含 URL 原文（隐私边界），「开的是哪个 URL」由 chromium 场景的 `__openedUrls` 断言承担 |
| 光标进入后显露原文 | 编辑器可见文字含链接原文 + 截图 04 | 显露态与修前相同（不带尾标、图片在原文下一行） |
| 不改文档 | 文件 sha256 + mtime 双比 | ADR 0003 §3 |
