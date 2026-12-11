---
# change propose-table-selection-shape-dec09 tasks 8.2a（存量缺陷 Alex「修。」）：无首尾竖线的 GFM 表里，折叠光标逐字删空首格曾让该行错列
# （剩下的第一根管道符被读成行首管道，`d` 跑到第一列）。修后删除在 dispatch 前过结构后置校验与逐行补竖线：只给这一行补行首竖线，
# `d` 留在第二列，表头行与分隔行逐字节不变。判据落在 ⌘S 后的 file.exact（AX 是渲染后的 grid 文本，不是 raw doc oracle）。
#
# 光标落点只靠键盘归一：clickInNode 点进表格数据行（dy 0.75 落在第二行），⌃A 到该行可见行首——无首尾竖线的行，行首就是 `c` 之前。
# 反向必红（8.4，编排方真机执行）：把 src/rect-edit.ts 的逐行补竖线关掉（planWithBase 里 `options.patchPipes === false` 恒真）重建后跑本场景，
# 四条 file.exact 必须判红（落盘会是 ` | d`，即 d 错到第一列）；恢复后判绿。
id: "266b-bare-table-caret-delete"
item: 266
tier: full
title: 无首尾竖线表里折叠光标删空首格——Delete / ⌃D / Backspace / ⌃H 都只给该行补行首竖线、d 留在第二列、精确落盘、一次撤销（tasks 8.2a）
fixtures: [table-fullscreen.md]
open: table-fullscreen.md
marker: "表格全屏场景"
steps:
  - name: 改写成无首尾竖线的最小表格（vaultWrite 从外部写，随后 restart 重载）
    do: vaultWrite
    file: table-fullscreen.md
    content: "段落。\n\na | b\n--- | ---\nc | d\n"
  - name: 重启并等文档重载
    do: restart
    expect:
      - label: 重启未留下 dirty 守卫
        ax: { not: "（未保存）" }
  - name: 起点：焦点在编辑器正文
    do: focusWindow
    retries: 4
    click: true
    expect:
      - label: 表格以 grid 渲染（AX 里没有字面管道行）
        editor: { not: "c | d" }
      - label: 数据格文本在场
        editor: { has: "d" }
  - name: 记录文档基线
    do: record
    file: table-fullscreen.md
    as: 文档基线

  # 四个 witness 同形：点进数据行 → ⌃A 到行首（c 之前）→ 删掉 c（Delete / ⌃D 直接删；Backspace / ⌃H 先 ⌃F 到 c 之后）→ ⌘S → file.exact → ⌘Z
  - name: W1 点进数据行
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格" }
    dx: 0.3
    dy: 0.75
  - name: W1 ⌃A 到数据行行首（c 之前）
    do: key
    key: "ctrl+a"
  - name: W1 Delete 删掉 c
    do: key
    key: "forwarddelete"
    gapMs: 300
  - name: W1 ⌘S
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: W1 落盘核对
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "文档基线" }
    timeoutMs: 15000
    expect:
      - label: 只给数据行补行首竖线、d 留在第二列，段落 / 表头 / 分隔行逐字节不变
        file: { path: table-fullscreen.md, exact: "段落。\n\na | b\n--- | ---\n|  | d\n", changedSince: 文档基线 }
      - label: 表格仍以 grid 渲染（补竖线后没有退回源码）
        editor: { not: "| d" }
  - name: W1 一次撤销回删除前
    do: key
    key: "cmd+z"
    gapMs: 300
    expect:
      - label: c 回来
        editor: { has: "c" }
  - name: W1 ⌘S 存回原文（下一条 witness 的基线）
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: W1 等原文落盘
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", exact: "段落。\n\na | b\n--- | ---\nc | d\n" }
    timeoutMs: 15000
  - name: 记录 W2 基线
    do: record
    file: table-fullscreen.md
    as: 基线2
  - name: W2 点进数据行
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格" }
    dx: 0.3
    dy: 0.75
  - name: W2 ⌃A 到数据行行首（c 之前）
    do: key
    key: "ctrl+a"
  - name: W2 ⌃D 删掉 c
    do: key
    key: "ctrl+d"
    gapMs: 300
  - name: W2 ⌘S
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: W2 落盘核对
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "基线2" }
    timeoutMs: 15000
    expect:
      - label: ⌃D 同一结果：只给数据行补行首竖线、d 留在第二列
        file: { path: table-fullscreen.md, exact: "段落。\n\na | b\n--- | ---\n|  | d\n", changedSince: 基线2 }
  - name: W2 一次撤销并存回原文
    do: key
    key: "cmd+z"
    gapMs: 300
  - name: W2 ⌘S 存回原文
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: W2 等原文落盘
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", exact: "段落。\n\na | b\n--- | ---\nc | d\n" }
    timeoutMs: 15000
  - name: 记录 W3 基线
    do: record
    file: table-fullscreen.md
    as: 基线3
  - name: W3 点进数据行
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格" }
    dx: 0.3
    dy: 0.75
  - name: W3 ⌃A 到数据行行首（c 之前）
    do: key
    key: "ctrl+a"
  - name: W3 ctrl+f 移到 c 之后
    do: key
    key: "ctrl+f"
  - name: W3 Backspace 删掉 c
    do: key
    key: "backspace"
    gapMs: 300
  - name: W3 ⌘S
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: W3 落盘核对
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "基线3" }
    timeoutMs: 15000
    expect:
      - label: Backspace 同一结果：只给数据行补行首竖线、d 留在第二列
        file: { path: table-fullscreen.md, exact: "段落。\n\na | b\n--- | ---\n|  | d\n", changedSince: 基线3 }
  - name: W3 一次撤销并存回原文
    do: key
    key: "cmd+z"
    gapMs: 300
  - name: W3 ⌘S 存回原文
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: W3 等原文落盘
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", exact: "段落。\n\na | b\n--- | ---\nc | d\n" }
    timeoutMs: 15000
  - name: 记录 W4 基线
    do: record
    file: table-fullscreen.md
    as: 基线4
  - name: W4 点进数据行
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格" }
    dx: 0.3
    dy: 0.75
  - name: W4 ⌃A 到数据行行首（c 之前）
    do: key
    key: "ctrl+a"
  - name: W4 ctrl+f 移到 c 之后
    do: key
    key: "ctrl+f"
  - name: W4 ⌃H 删掉 c
    do: key
    key: "ctrl+h"
    gapMs: 300
  - name: W4 ⌘S
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: W4 落盘核对
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "基线4" }
    timeoutMs: 15000
    expect:
      - label: ⌃H 同一结果：只给数据行补行首竖线、d 留在第二列
        file: { path: table-fullscreen.md, exact: "段落。\n\na | b\n--- | ---\n|  | d\n", changedSince: 基线4 }
  - name: W4 一次撤销并存回原文
    do: key
    key: "cmd+z"
    gapMs: 300
  - name: W4 ⌘S 存回原文
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: W4 等原文落盘
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", exact: "段落。\n\na | b\n--- | ---\nc | d\n" }
    timeoutMs: 15000
---

# 266b — 无首尾竖线表里折叠光标删空首格（tasks 8.2a）

合同：editor-live-preview「表格 cell 内的原生键入与单字符删除」的新增场景「无首尾竖线表内折叠光标逐字删除首格」与
「cell 矩形选区上的编辑」的结构后置校验段（ADR 0003 §3 的显式例外：只给被编辑的行补竖线）。四个 witness（Delete / ⌃D / Backspace / ⌃H）
都必须落盘为 `|  | d`；chromium + webkit-realua 的同一判据在 `tests/visual/scenes/table-selection-keys-dec10.spec.ts`（「无首尾竖线表」四条）。

## 判据边界

- 光标落点靠 clickInNode + ⌃A：点在数据行哪一列不影响结果（⌃A 是该行的可见行首）。dy 0.75 依赖两行表的 AX bbox，表格行高变化时如实判红（落盘不对）。
- 真机执行与反向必红读数由编排方补进本节（本场景由实现 worker 起草，worker 不跑真机）。
