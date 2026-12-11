---
# change propose-table-selection-shape-dec09 tasks 8.3：cell 矩形与跨表格边界选区在真实 WKWebView 上的编辑入口——TSV 粘贴、复制后贴进段落、
# 从段落选进表格后删除（整行吸附）、引用里的表上键入。判据一律落在 ⌘S 后的 file.exact（AX 是渲染后的 grid 文本）与系统剪贴板。
# 选区只靠键盘建立：clickInNode 点进数据行 → ⌃A 到可见行首 → ⇧→ ×3（与 266 W2 同一条命令路径 editor.table-extend-forward）。
# 反向必红（8.4，编排方真机执行）：把 src/editor.ts 的 tableInputHandlers 卸下（modeExtensions 里删掉该项）重建，T1 / T2 判红
# （CM 默认粘贴按跨管道符的源码区间执行、复制得到源码切片）；把 rectEditGuard + applyShapeEdit 都退化为线性路径，T3 / T4 判红。
# 只读会话（vault 外）不在本场景：套件没有把文件写到 vault 外已知绝对路径的动作；该条由 tests/visual/scenes/table-selection-keys-dec10.spec.ts
# 「只读会话（vault 外）」两引擎覆盖（如实登记的缺口）。
id: "266c-table-rect-editing-native"
item: 266
tier: full
title: cell 矩形与跨表格边界选区的编辑入口——TSV 粘贴、复制贴进段落、段落选进表格后删除、引用里的表上键入（tasks 8.3）
fixtures: [table-fullscreen.md]
open: table-fullscreen.md
marker: "表格全屏场景"
steps:
  - name: 改写成两张表的现场（顶层表 + 引用里的表）
    do: vaultWrite
    file: table-fullscreen.md
    content: "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n"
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
      - label: 两张表都以 grid 渲染
        editor: { not: "| c | d |" }
  - name: 记录基线T1
    do: record
    file: table-fullscreen.md
    as: 基线T1
  - name: T1 把 TSV 置入系统剪贴板
    do: clipboardText
    text: "1\t2"
  - name: T1 点进数据行
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.3
    dy: 0.75
  - name: T1 ⌃A 到数据行可见行首
    do: key
    key: "ctrl+a"
  - name: T1 ⇧→ ×3 建 c、d 两格矩形（前两次在首格里逐字，第三次越过隐藏管道符）
    do: keys
    keys: ["shift+right", "shift+right", "shift+right"]
    channel: cgevent
    gapMs: 200
  - name: T1 ⌘V 粘贴格子块
    do: key
    key: "cmd+v"
    gapMs: 300
  - name: T1 ⌘S
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: T1 落盘核对
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "基线T1" }
    timeoutMs: 15000
    expect:
      - label: TSV 从左上格起逐格写入，管道符与对齐空白逐字节保留
        file: { path: table-fullscreen.md, exact: "前文甲乙\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n", changedSince: 基线T1 }
  - name: T1 一次撤销
    do: key
    key: "cmd+z"
    gapMs: 300
  - name: T1 ⌘S 存回原文
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: T1 等原文落盘
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", exact: "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n" }
    timeoutMs: 15000
  - name: 记录基线T2
    do: record
    file: table-fullscreen.md
    as: 基线T2
  - name: T2 点进数据行
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.3
    dy: 0.75
  - name: T2 ⌃A 到数据行可见行首
    do: key
    key: "ctrl+a"
  - name: T2 ⇧→ ×3 建 c、d 两格矩形（前两次在首格里逐字，第三次越过隐藏管道符）
    do: keys
    keys: ["shift+right", "shift+right", "shift+right"]
    channel: cgevent
    gapMs: 200
  - name: T2 ⌘C 复制矩形
    do: key
    key: "cmd+c"
    gapMs: 300
    expect:
      - label: 剪贴板是 TSV（格间 Tab），不是跨管道符的源码切片
        clipboard: { exact: "c\td" }
  - name: T2 ⌘↑ 回到文首、⌃E 到段落行尾
    do: keys
    keys: ["cmd+up", "ctrl+e"]
    gapMs: 200
  - name: T2 ⌘V 贴进段落
    do: key
    key: "cmd+v"
    gapMs: 300
  - name: T2 ⌘S
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: T2 落盘核对
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "基线T2" }
    timeoutMs: 15000
    expect:
      - label: 段落里按线性口径插入 TSV 文本，表格不动
        file: { path: table-fullscreen.md, exact: "前文甲乙c\td\n\n| a | b |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n", changedSince: 基线T2 }
  - name: T2 一次撤销
    do: key
    key: "cmd+z"
    gapMs: 300
  - name: T2 ⌘S 存回原文
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: T2 等原文落盘
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", exact: "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n" }
    timeoutMs: 15000
  - name: 记录基线T3
    do: record
    file: table-fullscreen.md
    as: 基线T3
  - name: T3 ⌘↑ 回到文首、⌃F ×3 停在「乙」之前
    do: keys
    keys: ["cmd+up", "ctrl+f", "ctrl+f", "ctrl+f"]
    gapMs: 150
  - name: T3 ⌃⇧N ×2：补齐本行、再一步进入表头行（整行吸附）
    do: keys
    keys: ["ctrl+shift+n", "ctrl+shift+n"]
    gapMs: 200
  - name: T3 Delete
    do: key
    key: "forwarddelete"
    gapMs: 300
  - name: T3 ⌘S
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: T3 落盘核对
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "基线T3" }
    timeoutMs: 15000
    expect:
      - label: 线性部分「乙」按源码删除、段落与表格之间的空行保留、被吸附的表头行清空、表格仍是两列 grid
        file: { path: table-fullscreen.md, exact: "前文甲\n\n|  |  |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n", changedSince: 基线T3 }
  - name: T3 一次撤销
    do: key
    key: "cmd+z"
    gapMs: 300
  - name: T3 ⌘S 存回原文
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: T3 等原文落盘
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", exact: "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n" }
    timeoutMs: 15000
  - name: 记录基线T4
    do: record
    file: table-fullscreen.md
    as: 基线T4
  - name: T4 点进数据行
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 2" }
    dx: 0.3
    dy: 0.75
  - name: T4 ⌃A 到数据行可见行首
    do: key
    key: "ctrl+a"
  - name: T4 ⇧→ ×3 建 c、d 两格矩形（前两次在首格里逐字，第三次越过隐藏管道符）
    do: keys
    keys: ["shift+right", "shift+right", "shift+right"]
    channel: cgevent
    gapMs: 200
  - name: T4 键入 Q（cgevent 真键盘事件）
    do: key
    key: "shift+q"
    channel: cgevent
    gapMs: 300
  - name: T4 ⌘S
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: T4 落盘核对
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "基线T4" }
    timeoutMs: 15000
    expect:
      - label: 引用里的表同一口径：左上格写 Q、另一格清空，每行的 `> ` 逐字节保留
        file: { path: table-fullscreen.md, exact: "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | Q |  |\n", changedSince: 基线T4 }
  - name: T4 一次撤销
    do: key
    key: "cmd+z"
    gapMs: 300
  - name: T4 ⌘S 存回原文
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: T4 等原文落盘
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", exact: "前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n\n> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n" }
    timeoutMs: 15000
---

# 266c — cell 矩形与跨表格边界选区的编辑入口（tasks 8.3）

合同：editor-live-preview「cell 矩形选区上的编辑」（粘贴 / 复制 / 跨边界删除 / 容器里的表）。双引擎同一判据见
`tests/visual/scenes/table-selection-keys-dec10.spec.ts` 的「粘贴 / 复制 / 剪切」「cell 矩形上的编辑入口」两段与 `tests/unit/rect-edit.test.ts`。

## 判据边界

- T3 依赖 `⌃⇧N` 从表前空行一步进入表头行（logical-line-selection 的既有合同）；吸附行取整行，与 head 落在表头的哪一列无关。
- 真机执行与反向必红读数由编排方补进本节（本场景由实现 worker 起草，worker 不跑真机）。
