---
# change fix-grid-table-cell-enter-dec05：grid 表格 cell 内 Enter 的同列下移与降级表对照。
# `Enter` 后文档必须逐字节不变（editor.unchangedSince + 磁盘 sha256/mtime 同判），但「文档
# 不变」本身不能证明按键落地——随后键入 sentinel q（不用 e，避开既有逐键丢 e 的已知注入
# 边界），⌘S 后 file.exact 证明 q 落在下一数据行同列 cell 的内容起点（`|qA|`）。
# 第二条用例用非矩形 / 降级表对照：同一按键仍插原生源码换行，证明 grid 分支没有扩大接管面。
# 2026-12-05 native r1：sentinel 步 FAIL 归因为 oracle / 注入层，不计产品 FAIL——工具注入
# 大写 Q 实际落盘为小写 q（editor 从 `top\n\nH\nA\nB` 变为 `top\n\nH\nqA\nB`，caret 已到
# 下一数据行 A 之前），runner 期望大写 Q 导致 partial。sentinel 因此改小写 q，file.exact
# 以实际落盘为准；03 / 59 已 PASS。
id: "896-grid-table-cell-enter-dec05"
item: 896
tier: full
title: grid 表格 cell 内 Enter 的同列下移（文档不变 / sentinel 精确落盘）与降级表源码换行对照
fixtures: [grid-table-enter.md, grid-table-enter-degraded.md]
open: grid-table-enter.md
marker: "top"
steps:
  # ---- 用例 1：矩形 grid 表内 Enter 下移同列；q 的落点由 file.exact 反证 ----
  - name: 起点：矩形 grid 表打开且渲染为表格
    do: clickEditor
    expect:
      - label: 起始源码逐字（单列表头 + 两个数据行）
        file: { path: grid-table-enter.md, exact: "top\n\n|H|\n|---|\n|A|\n|B|\n" }
      - label: 起始正文可读
        editor: { has: "top" }
      - label: grid 表已渲染为 AX 表
        ax: { has: "Markdown 表格" }
      - shot: 起点

  - name: 建立 key window 与编辑器焦点（真键盘通道前置）
    do: focusWindow
    retries: 4
    click: true

  - name: 光标到表头 cell 内容右缘（⌃N 两次进表头、⌃E 到 cell 内容右缘）
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+e"]
    channel: cgevent
    gapMs: 150
    expect:
      - label: 编辑器仍持焦点
        ax: { focused: "AXTextArea" }

  - name: 记录渲染态基线（Enter 后逐字节比较）
    do: recordEditor
    as: gridEnter渲染基线

  - name: 记录磁盘基线（Enter 不得触发写盘）
    do: record
    as: gridEnter磁盘基线
    file: grid-table-enter.md

  - name: 按 Enter（grid 内应只移动 caret，不写换行）
    do: key
    key: "return"

  - name: Enter 后核对：文档逐字节不变、表格仍渲染
    expect:
      - label: 渲染态逐字节不变（Enter 没有插入换行或改写 cell）
        editor: { unchangedSince: gridEnter渲染基线 }
      - label: 磁盘 sha256 与 mtime 都不变（没有隐式写盘）
        file: { path: grid-table-enter.md, unchangedSince: gridEnter磁盘基线, mtimeUnchangedSince: gridEnter磁盘基线 }
      - label: grid 表仍是渲染态
        ax: { has: "Markdown 表格" }
      - shot: Enter-后-文档不变

  - name: 键入 sentinel q（不用 e；若 caret 没到下一数据行，q 的落点会不同）
    do: keys
    keys: ["q"]
    gapMs: 150

  - name: 按 ⌘S 落盘（发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]

  - name: 落盘后核对 q 的落点
    do: waitForFile
    waitForFile: { path: "grid-table-enter.md", changedSince: "gridEnter磁盘基线" }
    timeoutMs: 15000
    expect:
      - label: 正观测：q 确实落地（文件被写过）
        file: { path: grid-table-enter.md, changedSince: gridEnter磁盘基线 }
      - label: 精确落盘：q 在第一数据行同列 cell 内容起点（`|qA|`），表头与第二数据行不动
        file: { path: grid-table-enter.md, exact: "top\n\n|H|\n|---|\n|qA|\n|B|\n" }
      - shot: q-落点

  # ---- 用例 2：降级 / 非矩形表对照——同一按键仍插原生源码换行 ----
  - name: 打开非矩形（降级）表 fixture
    do: open
    file: grid-table-enter-degraded.md
    marker: "H"
    expect:
      - label: 起始源码逐字（表头 1 列、数据行 2 列 ⇒ 非矩形）
        file: { path: grid-table-enter-degraded.md, exact: "| H |\n| --- |\n| A | B |\n" }
      - shot: 降级表-起点

  - name: 点入编辑器（降级表按源码行渲染）
    do: clickEditor

  - name: 建立焦点
    do: focusWindow
    retries: 4
    click: true

  - name: 光标到表头行末（⌃E）
    do: key
    key: "ctrl+e"
    expect:
      - label: 编辑器仍持焦点
        ax: { focused: "AXTextArea" }

  - name: 记录磁盘基线
    do: record
    as: 降级表基线
    file: grid-table-enter-degraded.md

  - name: 按 Enter（降级表应走原生源码换行）
    do: key
    key: "return"

  - name: 按 ⌘S 落盘
    do: keys
    keys: ["cmd+s", "cmd+s"]

  - name: 落盘后核对
    do: waitForFile
    waitForFile: { path: "grid-table-enter-degraded.md", changedSince: "降级表基线" }
    timeoutMs: 15000
    expect:
      - label: 正观测：Enter 确实落地
        file: { path: grid-table-enter-degraded.md, changedSince: 降级表基线 }
      - label: 精确落盘：表头行后插入真实换行（grid Enter 未接管降级表）
        file: { path: grid-table-enter-degraded.md, exact: "| H |\n\n| --- |\n| A | B |\n" }
      - shot: 降级表-源码换行
---

# grid 表格 cell 内 Enter 的同列下移（change `fix-grid-table-cell-enter-dec05`）

## 这个场景验什么

| 动作 | 期望 | 真机判据 |
|---|---|---|
| `top\n\n\|H\|\n\|---\|\n\|A\|\n\|B\|` 表头 cell 内容区按 Enter | 文档逐字节不变；caret 到第一数据行同列 cell 内容起点 | `editor.unchangedSince` + `file` 双基线 |
| 随后键入 q 并 ⌘S | q 落在 `|A|` 的内容起点 → `|qA|` | `file.exact` 全文 |
| 非矩形 / 降级表表头行末按 Enter | 插入原生源码换行 | `file.exact` 全文 |

## 判据的写法纪律

1. **「文档不变」不是键落地的证据**：Enter 是盲发注入，丢键时 doc 不变会静默假绿；
   因此第二条正观测必须是 sentinel 键 + 精确落盘全文。sentinel 用 `q`，不用 `e`（既有注入层对
   `e` 有已知丢键边界，见 894/895 的 r2 归因）；也不再用大写 `Q`——native r1 实测工具注入
   大写 Q 落盘为小写 q，runner 按大写比会判 partial，属 oracle / 注入层归因，不计产品缺陷。
2. **对照必须有区分度**：降级表用例要求真实新增换行；若 grid 分支错误地扩大到降级表，这条
   会 FAIL，而不是和主用例一起「文档不变」。
3. **解析树 / 逐列落点不在本场景**：AX 不暴露 table 内部 caret；精确列位与同列递推由
   `tests/unit/grid-table-cell-enter.test.ts` 与 Chromium 场景判定，本场景只守 WKWebView 下
   真实保存载荷与命令行为。

## 已知边界

- AX 不暴露 caret 的列位；sentinel 的落点是唯一真机判据。
- 末数据行原地、选区、auto_indent=false、Shift-Enter 由 unit / Chromium 覆盖；真机只复跑
  Enter 下移与降级表对照，注入成本与判据增量不成比例。
