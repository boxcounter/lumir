---
# change show-quote-leading-whitespace-dec13：引用 / callout 容器链里的行首空白始终可见，按列带几何显示（editor-live-preview
#「引用与 callout 容器链里的行首空白可见与列带几何」；docs/specs/lists.md L1 / L5 平移进容器）。编号按「相关既有场景 + 小写字母后缀」
# 约定取 120q（item 取既有的 120：列表续行的渲染归属）。分布级断言由 chromium + webkit 属性测试守
#（tests/visual/scenes/quote-leading-whitespace-dec13.spec.ts）；本场景在真实 WKWebView 上读精确几何（只读 layoutProbe 的
# container 读数，元素矩形），走光标逐格经过项缩进、引用里的列表续行行首 ⌃D 与一次撤销。
# 反向必红：对修订前构建跑本场景，AX 文本里看不到被藏的空白，`editor: has` 与 container_text_ok 断言 MUST 判红。
id: "120q-quote-leading-whitespace-dec13"
item: 120
tier: full
title: 引用 / callout 容器链的行首空白可见（列表项里的引用缩进画在竖线左侧、引用里的列表续行按列映射、lazy 行空白按自然宽），竖线不动
fixtures: [quote-leading-whitespace.md]
open: quote-leading-whitespace.md
marker: "q std body"
steps:
  - name: 起点：拿前台，光标归到正文首行
    do: clickEditor
    retries: 4
    expect:
      - label: 打开成功（渲染态可读）
        editor: { has: "q std body" }
      - label: 列表项里的引用行，项缩进可见（修订前 AX 值里没有这两个空格）
        editor: { has: '/^  q std body$/m' }
      - label: 引用里的列表续行，分隔符之后的空白可见
        editor: { has: '/^  cont std body$/m' }
      - label: 引用段落的 lazy 行，行首空白可见
        editor: { has: '/^  lazy two body$/m' }
      - shot: 01-渲染态
  - name: 几何读数：第 4 行
    do: layoutProbe
    layout: { line: 4, container: { markerLine: 3, bar: true, band: true } }
    expect:
      - label: '列表项里的引用行（缩进 = k）：竖线在项正文列，项缩进补到 B，正文在引用内容左缘'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, container_text_ok: true, container_bar_ok: true, container_band_ok: true }
  - name: 几何读数：第 5 行
    do: layoutProbe
    layout: { line: 5, container: { markerLine: 3, bar: true, band: true, extra: 1 } }
    expect:
      - label: '缩进多 1 列：竖线不动，多出的一格画在竖线右侧（正文 = 内容左缘 + 1 个空格）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 5, container_text_ok: true, container_bar_ok: true, container_band_ok: true }
  - name: 几何读数：第 7 行
    do: layoutProbe
    layout: { line: 7, container: { markerLine: 3, bar: true, band: true } }
    expect:
      - label: '列表项里引用的 lazy 行：空白画在竖线左侧，正文落在引用内容左缘'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 7, container_text_ok: true, container_bar_ok: true, container_band_ok: true }
  - name: 几何读数：第 10 行
    do: layoutProbe
    layout: { line: 10, container: { markerLine: 9, quoteList: true, k: 2, bodyUnits: 2 } }
    expect:
      - label: '引用里的列表续行 c = k：与项正文同列'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 10, container_text_ok: true }
  - name: 几何读数：第 11 行
    do: layoutProbe
    layout: { line: 11, container: { markerLine: 9, quoteList: true, k: 2, bodyUnits: 2 } }
    expect:
      - label: 'c = 1：落在 X(1) = B / 2'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 11, container_text_ok: true }
  - name: 几何读数：第 12 行
    do: layoutProbe
    layout: { line: 12, container: { markerLine: 9, quoteList: true, k: 2, bodyUnits: 2 } }
    expect:
      - label: 'c = 3：多出的一列 1 个单位'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 12, container_text_ok: true }
  - name: 几何读数：第 15 行
    do: layoutProbe
    layout: { line: 15, container: { extra: 2 } }
    expect:
      - label: '引用段落的 lazy 行：两个空格按自然宽'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 15, container_text_ok: true }
  - name: 几何读数：第 18 行
    do: layoutProbe
    layout: { line: 18, container: { markerLine: 17, bar: true, band: true } }
    expect:
      - label: '任务项里按 CommonMark 两格写的引用：竖线在任务正文列，正文不动'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 18, container_text_ok: true, container_bar_ok: true, container_band_ok: true }
  - name: 几何读数：第 22 行
    do: layoutProbe
    layout: { line: 22, container: { markerLine: 20, bar: true, band: true } }
    expect:
      - label: '列表项里的 callout 正文行：项缩进补到 B（callout 字号下的自然宽）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 22, container_text_ok: true, container_bar_ok: true, container_band_ok: true }
  - name: 光标到第 4 行行首（⌃N × 3、⌃A）
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+a"]
    gapMs: 120
  - name: ⌃F 一次
    do: key
    key: "ctrl+f"
  - name: 几何读数：第 4 行（光标）
    do: layoutProbe
    layout: { line: 4, container: { markerLine: 3, bar: true, band: true } }
    expect:
      - label: '⌃F 只前进一列（项缩进逐字符通行，修订前光标在这里会显露整段前缀）；竖线与项缩进带不随光标移动'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, container_caret_col: 1, container_bar_ok: true, container_band_ok: true }
  - name: ⌃F 再一次
    do: key
    key: "ctrl+f"
  - name: 几何读数：第 4 行（光标）
    do: layoutProbe
    layout: { line: 4, container: { markerLine: 3, bar: true, band: true } }
    expect:
      - label: '第 2 列（`>` 之前）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, container_caret_col: 2, container_bar_ok: true, container_band_ok: true }
  - name: 光标到第 12 行分隔符之后（⌃N × 8、⌃A、⌃F：一步跨过 `> `）
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+a", "ctrl+f"]
    gapMs: 120
  - name: 几何读数：第 12 行（光标）
    do: layoutProbe
    layout: { line: 12, container: { markerLine: 9, quoteList: true, k: 2, bodyUnits: 2 } }
    expect:
      - label: '容器前缀 `> ` 是一个原子步：⌃F 从行首一步到第 2 列'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 12, container_caret_col: 2, container_text_ok: true }
  - name: ⌃D 删掉一个行首空白
    do: key
    key: "ctrl+d"
    expect:
      - label: 删掉的是可见空白（3 列 → 2 列）
        editor: { has: '/^  cont three body$/m' }
  - name: 几何读数：第 12 行（删后）
    do: layoutProbe
    layout: { line: 12, container: { markerLine: 9, quoteList: true, k: 2, bodyUnits: 2 } }
    expect:
      - label: '删后按新的 c = 2 重排（与项正文同列）'
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 12, container_text_ok: true }
  - name: 撤销一次
    do: key
    key: "cmd+z"
    expect:
      - label: 一次撤销恢复 3 列
        editor: { has: '/^   cont three body$/m' }
---

# 120q · 引用 / callout 容器链的行首空白

合成 fixture `quote-leading-whitespace.md`：列表项里的引用（缩进 = k / k + 1 / lazy / 任务项两格 / callout），引用里的列表续行（c = 1 / 2 / 3），
引用段落的 lazy 行。几何读数取元素矩形；正文首字符取文本节点矩形（节点从正文起时，WebKit 下也是分数精度），否则单字符 Range（截断 ≤ 1px）。
