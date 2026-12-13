---
# change show-list-leading-whitespace-dec12：列表项段落行的行首空白始终可见，按方案 A 的列映射显示（docs/specs/lists.md L1 / L5）。
# 编号按「相关既有场景 + 小写字母后缀」约定取 120w（item 取既有的 120：列表续行的渲染归属）。
# 不变量的输入分布（列表类型 × 深度 × 行首列数 × 第二段 × 软折行）由 chromium + webkit 属性测试守
#（tests/visual/scenes/list-leading-whitespace-dec12.spec.ts）；本场景在真实 WKWebView 上读精确几何（只读 layoutProbe 的
# indent 读数，元素矩形，不用 coordsAtPos）并走 Alex 现场的两次 ⌃D、行首逐格移动、行首删除与 Enter 续行。
# 反向必红：对修订前 src/preview/lists.ts + theme.ts 跑本场景，indent_ok / caret_col 断言 MUST 判红。
id: "120w-list-leading-whitespace-dec12"
item: 120
tier: full
title: 列表续行的行首空白可见、按列映射显示（标准缩进对齐正文、非标准缩进如实显示），光标逐格经过行首空白，⌃D 可见地左移
fixtures: [list-leading-whitespace.md]
open: list-leading-whitespace.md
marker: "cont three spaces"
steps:
  - name: 起点：拿前台，光标归到正文首行
    do: clickEditor
    retries: 4
    expect:
      - label: 打开成功（渲染态可读）
        editor: { has: "cont three spaces" }
      - label: 续行的行首空白在编辑器文本里可见（修订前被隐藏，AX 值里没有这 3 个空格）
        editor: { has: "/^   cont three spaces$/" }
      - shot: 01-渲染态
  - name: 几何读数：第 4 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 4, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: '标准缩进（3 列 = k）：行首空白段两缘与 X(j) 偏差 ≤ 0.5px，终点 = 项正文列'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, indent_cols: 3, indent_ok: true }
  - name: 几何读数：第 5 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 5, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: '少于 k 的 lazy 行（1 列）：按 B / k 落在正文左侧'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 5, indent_cols: 1, indent_ok: true }
  - name: 几何读数：第 6 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 6, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: '多于 k（6 列）：多出的每列 1 个单位'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 6, indent_cols: 6, indent_ok: true }
  - name: 几何读数：第 7 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 7, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: 'tab 按 4 列制表位展开'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 7, indent_cols: 4, indent_ok: true }
  - name: 几何读数：第 12 行（所属项 marker 在第 11 行，k = 6，正文列 8 单位）
    do: layoutProbe
    layout: { line: 12, indent: { markerLine: 11, k: 6, bodyUnits: 8 } }
    expect:
      - label: '深度 3 标准缩进（k = 6，正文列 8 单位）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 12, indent_cols: 6, indent_ok: true }
  - name: 几何读数：第 24 行（所属项 marker 在第 22 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 24, indent: { markerLine: 22, k: 3, bodyUnits: 3 } }
    expect:
      - label: '项内第二段（隔空行、缩进 = k）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 24, indent_cols: 3, indent_ok: true }
  - name: 几何读数：第 27 行（所属项 marker 在第 26 行，k = 6，正文列 5.5 单位）
    do: layoutProbe
    layout: { line: 27, indent: { markerLine: 26, k: 6, bodyUnits: 5.5 } }
    expect:
      - label: '任务项续行（k 从任务框之后算 = 6，裁决 2 = T1）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 27, indent_cols: 6, indent_ok: true }
  - name: 几何读数：第 33 行（所属项 marker 在第 32 行，k = 6，正文列 5 单位）
    do: layoutProbe
    layout: { line: 33, indent: { markerLine: 32, k: 6, bodyUnits: 5 } }
    expect:
      - label: 'tab 缩进嵌套（marker 行 \t- ，k = 6）下 c = k 的续行（\t + 2 空格）对齐项正文列（评审 r1 P1-1）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 33, indent_cols: 6, indent_ok: true }
  - name: 几何读数：第 34 行（所属项 marker 在第 32 行，k = 6，正文列 5 单位）
    do: layoutProbe
    layout: { line: 34, indent: { markerLine: 32, k: 6, bodyUnits: 5 } }
    expect:
      - label: '两个 tab（8 列 > k）：多出的 2 列每列 1 个单位'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 34, indent_cols: 8, indent_ok: true }
  - name: 几何读数：第 37 行（所属项 marker 在第 36 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 37, indent: { markerLine: 36, k: 3, bodyUnits: 3 } }
    expect:
      - label: 'U+3000 全角空格是正文：只有其前 3 个 ASCII 空格进列映射，全角空格从 X(3) 起按自然宽（评审 r1 P2-1）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 37, indent_cols: 3, indent_ok: true, head_at_xc: true, head_natural_ok: true }
  - name: 光标到第 4 行行首（⌃N × 3、⌃A）
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+a"]
    gapMs: 120
  - name: 几何读数：第 4 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 4, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: '光标在行首时画在行左缘（修订前画在文字起点，看不出在行首）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, caret_col: 0, caret_ok: true }
  - name: ⌃F 一次
    do: key
    key: "ctrl+f"
  - name: 几何读数：第 4 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 4, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: '⌃F 只前进一列（修订前一步跳到第 3 列）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, caret_col: 1, caret_ok: true }
  - name: ⌃F 再一次
    do: key
    key: "ctrl+f"
  - name: 几何读数：第 4 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 4, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: '第 2 列'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, caret_col: 2, caret_ok: true }
  - name: ⌃F 第三次
    do: key
    key: "ctrl+f"
  - name: 几何读数：第 4 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 4, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: '第 3 列 = 正文起点'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, caret_col: 3, caret_ok: true }
  - name: ⌃B 回退一列
    do: key
    key: "ctrl+b"
  - name: 几何读数：第 4 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 4, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: '⌃B 逐列回退'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, caret_col: 2, caret_ok: true }
  - name: 回行首后 ⌃D 删一个行首空格
    do: keys
    keys: ["ctrl+a", "ctrl+d"]
    gapMs: 150
  - name: 落盘（⌘S 发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 等落盘：行首少一个空格
    do: waitForFile
    waitForFile: { path: "list-leading-whitespace.md", has: '/^  cont three spaces$/' }
    timeoutMs: 15000
  - name: 几何读数：第 4 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 4, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: '⌃D 后文字可见地左移一格：正文落在 X(2)'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, indent_cols: 2, indent_ok: true }
  - name: 撤销一次
    do: key
    key: "cmd+z"
  - name: 落盘（⌘S 发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 等落盘：撤销后 3 个空格回来
    do: waitForFile
    waitForFile: { path: "list-leading-whitespace.md", has: '/^   cont three spaces$/' }
    timeoutMs: 15000
  - name: 几何读数：第 4 行（所属项 marker 在第 3 行，k = 3，正文列 3 单位）
    do: layoutProbe
    layout: { line: 4, indent: { markerLine: 3, k: 3, bodyUnits: 3 } }
    expect:
      - label: '撤销后回到项正文列'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, indent_cols: 3, indent_ok: true }
  - name: Alex 现场：光标到第 19 行（`3. C`）行首，⌃D 两次删掉 `3.`
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+a", "ctrl+d", "ctrl+d"]
    gapMs: 120
  - name: 落盘（⌘S 发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 等落盘：源码成了「 C」（行首 1 个空格）
    do: waitForFile
    waitForFile: { path: "list-leading-whitespace.md", has: '/^ C$/' }
    timeoutMs: 15000
  - name: 几何读数：第 19 行（所属项 marker 在第 18 行，k = 6，正文列 7 单位）
    do: layoutProbe
    layout: { line: 19, indent: { markerLine: 18, k: 6, bodyUnits: 7 } }
    expect:
      - label: '「 C」按所属项 bb（k = 6，正文列 7 单位）的 X(1) = B / 6 显示，不再被推到 bb 的正文列'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 19, indent_cols: 1, indent_ok: true }
  - name: 截图：Alex 现场删掉 3. 之后
    do: sleep
    ms: 300
    expect:
      - shot: 02-Alex现场-C行
  - name: 第 27 行（任务续行）行尾按 Enter 续行，再键入 x
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+e", "return"]
    gapMs: 120
  - name: 键入 x
    do: keys
    keys: ["x"]
  - name: 落盘（⌘S 发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 等落盘：Enter 续行写出 6 个空格（= k），x 在其后
    do: waitForFile
    waitForFile: { path: "list-leading-whitespace.md", has: '/^      x$/' }
    timeoutMs: 15000
  - name: 几何读数：第 28 行（所属项 marker 在第 26 行，k = 6，正文列 5.5 单位）
    do: layoutProbe
    layout: { line: 28, indent: { markerLine: 26, k: 6, bodyUnits: 5.5 } }
    expect:
      - label: 'Enter 续行产出的是标准缩进：与任务正文对齐'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 28, indent_cols: 6, indent_ok: true }
  - name: 收尾截图
    do: sleep
    ms: 300
    expect:
      - shot: 03-收尾
teardown:
  - label: 收尾：文档里其余行逐字未动（标准续行仍是 3 个空格）
    file: { path: list-leading-whitespace.md, has: '/^   cont three spaces$/' }
---

# 120w · 列表续行的行首空白可见与列映射（change show-list-leading-whitespace-dec12）

## 这个场景验什么

Alex 报告：列表 `1. A` / `   1. a` / `2. B` / `   1. b` / `   2. bb` / `3. C` / `4. D` 在 `3. C` 行首按 ⌃D 两次删掉 `3.`，
源码成了 ` C`，这一行跳到二级项 `bb` 的正文列；行首那个空格被隐藏，⌃D 删的是看不见的字符。合同改为
`docs/specs/lists.md` L1：项内段落行的行首空白始终可见，第 j 列的 x = j·B/k（j ≤ k）或 B + (j − k)·u（j > k）。

本场景在真实 WKWebView 上：

1. 读标准缩进、少于 k、多于 k、tab、深度 3、第二段、任务项七种行的精确几何（`layoutProbe` 的 `indent` 读数：
   行首空白装饰段与 marker 盒的**元素矩形**，偏差 ≤ 0.5px）；
2. 光标在行首画在左缘，⌃F / ⌃B 逐列移动（绘制光标与 X(j) 偏差 ≤ 1.1px——WKWebView 对光标的整数截断，修订前同样存在）；
3. 行首 ⌃D 删一个空格后文字可见地左移一格，⌘Z 复原；
4. Alex 现场两次 ⌃D 后 ` C` 落在 bb 的 X(1)，不再被推到 bb 的正文列；
5. 任务续行行尾 Enter 写出 6 个空格（k），键入后与任务正文对齐。

## 已知边界

- 原生 IME 不在本场景（机器通道进不了 TSM，见 README「native WKWebView IME 不可达」）：组合输入的人工探针另行登记。
- 引用 / callout 内的列表续行仍按修订前口径隐藏缩进（`lists.md` 已知边界「容器内的列表续行」），本场景不覆盖。
