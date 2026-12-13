---
# change require-list-marker-separator-dec05 的真机场景：活动无空格真空项显示原文、首个
# ASCII 空格触发既有列表反馈、caret 离开恢复真列表渲染，以及精确落盘（不自动补字节）。
# 判据口径：AX 把 marker + 正文序列化成换行（`1.\ns`），因此 `editor.has: "1.s"` 只在
# **原文同一行**时成立——用它区分「提前显示 marker」与「普通文本」。渲染观感（原文 / marker
# widget / 悬挂缩进）以截图作为 Alex 抽审证据；逐行 marker 数量与几何归 Chromium 场景。
#
# 空格注入通道（r2 归因）：真机 `keys: [" ", "s"]` 会被 AXTextArea.value 的
# `1.\ns` marker + 正文换行序列化误判为 partial；894 的 `keys: [" "]` 也三次未落地。
# 两者都是注入层失效，不归产品缺陷。本场景改用既有可靠通道：`clipboardText " "` →
# 真实 ⌘V（cgevent，不点击、不移动 caret）→ 再单独 `keys: ["s"]`。分开 s 的理由是
# 空格步不再用会被序列化愚弄的 AX 断言证明落地，最终 `file.exact: "1. s"` 是唯一
# 落地判据：粘贴失败会留下 `1.s`，exact 如实判红。
id: "895-list-marker-separator-dec05"
item: 895
tier: full
title: 有序空 marker 的分隔空白门控（无空格原文 / 首个空格触发 / 真列表离开恢复 / 精确落盘）
fixtures: [list-marker-separator.md]
open: list-marker-separator.md
marker: "z"
steps:
  # ---- 用例 1：文档首部真空 `1.` 活动行原文；caret 离开恢复正常列表渲染 ----
  - name: 起点：真列表无空格真空项 + 独立段落
    do: clickEditor
    expect:
      - label: 起始源码逐字
        file: { path: list-marker-separator.md, exact: "1.\n\nz" }
      - label: 起始正文
        editor: { has: "z" }
      - shot: 起点

  - name: 建立 key window 与编辑器焦点（真键盘通道前置）
    do: focusWindow
    retries: 4
    click: true

  - name: 光标到第 1 行行尾（活动无空格真空项）
    do: keys
    keys: ["ctrl+p", "ctrl+p", "ctrl+p", "ctrl+p", "ctrl+e"]
    channel: cgevent
    gapMs: 150
    expect:
      - label: 编辑器仍持焦点
        ax: { focused: "AXTextArea" }
      - shot: 活动行-原文

  - name: 光标离开到第 3 行（真列表恢复正常渲染）
    do: keys
    keys: ["ctrl+n", "ctrl+n"]
    channel: cgevent
    gapMs: 150
    expect:
      - shot: 离开后-列表渲染

  - name: 记下无编辑保存前的磁盘基线（保存 MUST NOT 改写字节；no-op 没有正向事实可等）
    do: record
    as: 无编辑基线
    file: list-marker-separator.md

  - name: 无编辑保存
    do: keys
    keys: ["cmd+s", "cmd+s"]
    gapMs: 150

  # no-op 保存没有可等待的正向事实：给保存落盘留 1500ms 缺席窗口（266p 实测 ~400ms + IPC 裕量，
  # 不短于旧写法的 1200ms），再用 unchangedSince + mtimeUnchangedSince 判「真的没写」。
  - name: 核对门控不改写字节（1500ms 缺席窗口）
    do: sleep
    ms: 1500
    expect:
      - label: 活动 / 离开两态文档逐字节不变（sha256 + mtime 双判）
        file:
          { path: list-marker-separator.md, unchangedSince: 无编辑基线, mtimeUnchangedSince: 无编辑基线 }
      - shot: 离开后-落盘

  - name: 显式到第 3 行行尾（两次 ⌃N 后 caret 在 z 之前；不补 ⌃E 会得到 xz）
    do: keys
    keys: ["ctrl+e"]
    channel: cgevent
    gapMs: 150

  - name: 在离开的段落行尾键入 x 并保存（真列表行不得被牵连）
    do: keys
    keys: ["x", "cmd+s", "cmd+s"]
    gapMs: 150

  - name: 核对第 1 行逐字不变
    do: waitForFile
    waitForFile: { path: "list-marker-separator.md", exact: "1.\n\nzx" }
    timeoutMs: 15000
    expect:
      - label: x 只落在第 3 行，`1.` 行未改写 / 未补空格
        file: { path: list-marker-separator.md, exact: "1.\n\nzx" }

  # ---- 用例 2：真列表 `1.` + 普通字符：全程原文 ----
  - name: 重写 fixture 并打开
    do: vaultWrite
    file: list-marker-separator.md
    content: "1.\n\nz"

  - name: 打开 fixture
    do: open
    file: list-marker-separator.md
    marker: "z"

  - name: 建立焦点
    do: focusWindow
    retries: 4
    click: true

  - name: 光标到第 1 行行尾
    do: keys
    keys: ["ctrl+p", "ctrl+p", "ctrl+p", "ctrl+p", "ctrl+e"]
    channel: cgevent
    gapMs: 150

  - name: 输入普通字符「s」（无分隔空白，不得出现 marker 反馈）
    do: keys
    keys: ["s"]
    gapMs: 150
    expect:
      - label: 源码是同一行的 `1.s`（marker 序列化会是 `1.\ns`，此判据不成立）
        editor: { has: "1.s" }
      - shot: 无空格-普通字符

  - name: 落盘并核对
    do: keys
    keys: ["cmd+s", "cmd+s"]
    gapMs: 150
  - name: 落盘并核对（落盘后）
    do: waitForFile
    waitForFile: { path: "list-marker-separator.md", exact: "1.s\n\nz" }
    timeoutMs: 15000
    expect:
      - label: 精确落盘：未自动补空格、未创建列表
        file: { path: list-marker-separator.md, exact: "1.s\n\nz" }

  # ---- 用例 3：真列表 `1.` + 首个空格 + 普通字符：恢复列表反馈 ----
  - name: 重写 fixture 并打开
    do: vaultWrite
    file: list-marker-separator.md
    content: "1.\n\nz"

  - name: 打开 fixture
    do: open
    file: list-marker-separator.md
    marker: "z"

  - name: 建立焦点
    do: focusWindow
    retries: 4
    click: true

  - name: 光标到第 1 行行尾
    do: keys
    keys: ["ctrl+p", "ctrl+p", "ctrl+p", "ctrl+p", "ctrl+e"]
    channel: cgevent
    gapMs: 150

  - name: 剪贴板置单个空格（不点击、不移动 caret）
    do: clipboardText
    text: " "

  - name: 在当前 caret 粘贴首个分隔空白（真实 ⌘V；不点击、不移动 caret）
    do: key
    key: "cmd+v"
    channel: cgevent
    gapMs: 500

  - name: 单独键入普通字符「s」（不与空格合并为一次注入）
    do: keys
    keys: ["s"]
    gapMs: 150

  - name: 落盘并核对
    do: keys
    keys: ["cmd+s", "cmd+s"]
    gapMs: 150
  - name: 落盘并核对（落盘后）
    do: waitForFile
    waitForFile: { path: "list-marker-separator.md", exact: "1. s\n\nz" }
    timeoutMs: 15000
    expect:
      - label: 精确落盘：`1. s`（首个分隔空白逐字保留）
        file: { path: list-marker-separator.md, exact: "1. s\n\nz" }

  # ---- 用例 4：非 1 起号的真列表空项同形（`2.` / `9)`） ----
  - name: 重写 fixture 为 `2.` 真空项
    do: vaultWrite
    file: list-marker-separator.md
    content: "2.\n\nz"

  - name: 打开 fixture
    do: open
    file: list-marker-separator.md
    marker: "z"

  - name: 建立焦点
    do: focusWindow
    retries: 4
    click: true

  - name: 光标到第 1 行行尾
    do: keys
    keys: ["ctrl+p", "ctrl+p", "ctrl+p", "ctrl+p", "ctrl+e"]
    channel: cgevent
    gapMs: 150

  - name: 输入普通字符「s」
    do: keys
    keys: ["s"]
    gapMs: 150
    expect:
      - label: 源码是同一行的 `2.s`（无 marker 序列化）
        editor: { has: "2.s" }

  - name: 落盘并核对
    do: keys
    keys: ["cmd+s", "cmd+s"]
    gapMs: 150
  - name: 落盘并核对（落盘后）
    do: waitForFile
    waitForFile: { path: "list-marker-separator.md", exact: "2.s\n\nz" }
    timeoutMs: 15000
    expect:
      - label: 精确落盘：`2.s`（非 1 起号同样只认首个分隔空白）
        file: { path: list-marker-separator.md, exact: "2.s\n\nz" }

  - name: 重写 fixture 为 `9)` 真空项
    do: vaultWrite
    file: list-marker-separator.md
    content: "9)\n\nz"

  - name: 打开 fixture
    do: open
    file: list-marker-separator.md
    marker: "z"

  - name: 建立焦点
    do: focusWindow
    retries: 4
    click: true

  - name: 光标到第 1 行行尾
    do: keys
    keys: ["ctrl+p", "ctrl+p", "ctrl+p", "ctrl+p", "ctrl+e"]
    channel: cgevent
    gapMs: 150

  - name: 输入普通字符「s」
    do: keys
    keys: ["s"]
    gapMs: 150
    expect:
      - label: 源码是同一行的 `9)s`（无 marker 序列化）
        editor: { has: "9)s" }

  - name: 落盘并核对
    do: keys
    keys: ["cmd+s", "cmd+s"]
    gapMs: 150
  - name: 落盘并核对（落盘后）
    do: waitForFile
    waitForFile: { path: "list-marker-separator.md", exact: "9)s\n\nz" }
    timeoutMs: 15000
    expect:
      - label: 精确落盘：`9)s`（`)` 分隔符同构）
        file: { path: list-marker-separator.md, exact: "9)s\n\nz" }
  - name: 收尾：重写合成 fixture 回到初始形态
    do: vaultWrite
    file: list-marker-separator.md
    content: "1.\n\nz"
teardown:
  - label: 收尾：合成 fixture 回到打开时的逐字形态
    file: { path: list-marker-separator.md, exact: "1.\n\nz" }
---

# 895 · 有序空 marker 的分隔空白门控

change `require-list-marker-separator-dec05` 把列表创建反馈绑定到 marker 后的首个
ASCII 空格 / tab：

- 活动无空格真空项（`1.` / `1)` / `2.` / `9)`）显示完整原文——无 marker widget、
  无悬挂缩进、无 marker 原子步；光标离开后恢复正常列表渲染。
- 段落后的 `1.` / `1)` 是段落文字，普通字符全程原文，Enter / Backspace 走普通文本路径；
  change retire-bare-marker-editing-state 起加空格后的 `1. ` 同样是原文，敲下首字（以 1 起号、非空）
  才成为真列表（docs/specs/lists.md S2 / S4）。
- NBSP / 全角空格不是分隔空白；不自动补字节。

本场景只判 WKWebView 下的输入与保存字节：AX 值用于区分「同一行原文」与「marker + 正文
换行序列化」，渲染形态（原文 / marker widget / 悬挂缩进）看截图。逐行 marker 数量、行高 /
padding / 悬挂缩进计算值与逐键矩阵归 `tests/unit/list-marker-separator-dec05.test.ts`、
`tests/unit/reveal-only-guard.test.ts` 与 `tests/visual/scenes/list-semantics-dec05.spec.ts`。
