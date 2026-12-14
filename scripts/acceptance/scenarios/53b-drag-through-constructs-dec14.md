---
# 53b — 拖选经过公式 / mermaid / 分隔线时布局不动（change fix-reveal-press-snapshot-dec14 的真机层）
#
# 合同（editor-live-preview「live preview 装饰层」M259 段）：从指针按下到抬起，同一屏幕坐标 SHALL 始终映射到
# 同一文档位置；选区驱动的显露（行内公式、块级公式、mermaid、分隔线）推迟到抬起后落地。chromium / webkit 属性测试在
# tests/visual/scenes/fix-reveal-press-snapshot-dec14.spec.ts；本场景在真实 WKWebView + 真实 CGEvent 指针上读同一条不变量。
# 编号：与 53（点击粗体不产生幻影选区，同属 M259）同 item，按「相关既有场景 + 小写字母后缀」约定取 53b（既有 53 / 54 / 55，无 53b）。
#
# 手法：mode 5 的 `drag` 一气呵成，中途不能读数，所以用拆开的 `pointer`（down / move / up，swift mode 10 / 11 / 12）
# 把「按住 → 拖过构造 → 中途采样 → 抬起」分成几步，中途用 layoutProbe 的 reveal 读数（参照字符屏幕坐标 + widget 在场数，
# 只读）。pointer 坐标 = 编辑器 AXTextArea 左上角 + (dx, dy)（窗口局部点；按 fixture 与 1200×900 窗口标定，改 fixture 后重取）。
#
# 反向必红：把 src/preview/mermaid.ts 的显露判据改回直读 state.selection（修前形态），mermaid 一段在「拖动中途」判红
# （widget 已撤下、参照字符坐标位移）。读数见 .local/missions/native-drag-reveal-scenario-dec14/。
id: "53b-drag-through-constructs-dec14"
item: 53
tier: full
title: 拖选经过行内公式 / 块级公式 / mermaid / 分隔线——按压中途布局不动，抬起后才显露源码（M259）
fixtures: [drag-reveal-constructs.md]
open: drag-reveal-constructs.md
marker: "首段文字用来起拖"
steps:
  - name: 窗口加高到 900（fixture 全长要放进视口，末段不被 modeline 压住）
    do: resizeWindow
    width: 1200
    height: 900
  - name: 起点：四个构造都在渲染态
    do: layoutProbe
    layout: { line: 1, reveal: { anchor: "首段", widgets: [".cm-lp-math-inline", ".cm-lp-math-block", ".cm-lp-mermaid", ".cm-lp-hr"] } }
    expect:
      - label: 四个 widget 各在场一个（共 4）；光标在文档开头，没有任何构造被显露
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 1, reveal_widget_total: 4 } }

  # ── 行内公式 $a+b=c$ 前的「行内」按下，拖过公式，停在公式后的「之后」
  - name: "行内公式：按下前基线（widget 在场，记下参照字符「之后」的屏幕坐标）"
    do: layoutProbe
    layout: { line: 3, reveal: { anchor: "之后", widgets: [".cm-lp-math-inline"], save: "行内公式" } }
    expect:
      - label: "行内公式：起点是渲染态（widget .cm-lp-math-inline 在场；不在场则场景空转）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 3, reveal_widget_total: 1 } }
  - name: "行内公式：在构造前方按下并按住"
    do: pointer
    phase: down
    dx: 52
    dy: 67
  - name: "行内公式：按住拖过构造，停在后方（鼠标仍按着）"
    do: pointer
    phase: move
    dx: 52
    dy: 67
    toDx: 191
    toDy: 67
  - name: "行内公式：拖动中途采样（按键未抬起）"
    do: layoutProbe
    layout: { line: 3, reveal: { anchor: "之后", widgets: [".cm-lp-math-inline"], against: "行内公式" } }
    expect:
      - label: "行内公式：拖动确实造出了非空选区（正观测；空选区则这条场景空转，如实判 FAIL）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 3, reveal_sel_empty: false } }
      - label: "行内公式：拖动中构造 widget 仍在场（按压期间不显露）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 3, reveal_widget_total: 1 } }
      - label: "行内公式：参照字符「之后」的屏幕坐标与按下前一致（|Δx|、|Δy| ≤ 1px，布局没动）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 3, reveal_still: true } }
  - name: "行内公式：抬起"
    do: pointer
    phase: up
    dx: 191
    dy: 67
    settleMs: 500
    expect:
      - label: "行内公式：抬起后源码已显露（AX 里可见 $a+b=c$）"
        editor: { has: "$a+b=c$" }
  - name: "行内公式：抬起后读数"
    do: layoutProbe
    layout: { line: 3, reveal: { anchor: "之后", widgets: [".cm-lp-math-inline"] } }
    expect:
      - label: "行内公式：抬起后 widget 已撤下（快照窗口确实关闭，不是永久冻住）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 3, reveal_widget_total: 0 } }
  - name: "行内公式：文档逐字节不变（CM doc 见证）"
    do: editorWitness
    witness: { tag: "doc-inline", declaredRoute: cgevent }
    expect:
      - label: "行内公式：拖选前后文档字节数与 FNV-1a 哈希都等于 fixture（133 字符）"
        file: { path: "env:acceptance/editor-witness/doc-inline.jsonl", jsonl: { doc_len: 133, doc_hash: 2301166685, empty: false } }
  - name: "行内公式：光标回文档末尾复位（四个构造都回渲染态，下一轮从同一布局起步）"
    do: keys
    keys: ["cmd+down"]

  # ── 行内公式之后的「之后」按下，拖过块级公式 $$…$$，停在其下方段落的「下方」
  - name: "块级公式：按下前基线（widget 在场，记下参照字符「下方」的屏幕坐标）"
    do: layoutProbe
    layout: { line: 9, reveal: { anchor: "下方", widgets: [".cm-lp-math-block"], save: "块级公式" } }
    expect:
      - label: "块级公式：起点是渲染态（widget .cm-lp-math-block 在场；不在场则场景空转）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 9, reveal_widget_total: 1 } }
  - name: "块级公式：在构造前方按下并按住"
    do: pointer
    phase: down
    dx: 191
    dy: 67
  - name: "块级公式：按住拖过构造，停在后方（鼠标仍按着）"
    do: pointer
    phase: move
    dx: 191
    dy: 67
    toDx: 111
    toDy: 204
  - name: "块级公式：拖动中途采样（按键未抬起）"
    do: layoutProbe
    layout: { line: 9, reveal: { anchor: "下方", widgets: [".cm-lp-math-block"], against: "块级公式" } }
    expect:
      - label: "块级公式：拖动确实造出了非空选区（正观测；空选区则这条场景空转，如实判 FAIL）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 9, reveal_sel_empty: false } }
      - label: "块级公式：拖动中构造 widget 仍在场（按压期间不显露）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 9, reveal_widget_total: 1 } }
      - label: "块级公式：参照字符「下方」的屏幕坐标与按下前一致（|Δx|、|Δy| ≤ 1px，布局没动）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 9, reveal_still: true } }
  - name: "块级公式：抬起"
    do: pointer
    phase: up
    dx: 111
    dy: 204
    settleMs: 500
    expect:
      - label: "块级公式：抬起后源码已显露（AX 里可见 $$）"
        editor: { has: "$$" }
  - name: "块级公式：抬起后读数"
    do: layoutProbe
    layout: { line: 9, reveal: { anchor: "下方", widgets: [".cm-lp-math-block"] } }
    expect:
      - label: "块级公式：抬起后 widget 已撤下（快照窗口确实关闭，不是永久冻住）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 9, reveal_widget_total: 0 } }
  - name: "块级公式：文档逐字节不变（CM doc 见证）"
    do: editorWitness
    witness: { tag: "doc-block", declaredRoute: cgevent }
    expect:
      - label: "块级公式：拖选前后文档字节数与 FNV-1a 哈希都等于 fixture（133 字符）"
        file: { path: "env:acceptance/editor-witness/doc-block.jsonl", jsonl: { doc_len: 133, doc_hash: 2301166685, empty: false } }
  - name: "块级公式：光标回文档末尾复位（四个构造都回渲染态，下一轮从同一布局起步）"
    do: keys
    keys: ["cmd+down"]

  # ── 块级公式下方段落的「块级」按下，拖过 mermaid 图，停在图下方段落的「下方」
  - name: "mermaid：按下前基线（widget 在场，记下参照字符「下方」的屏幕坐标）"
    do: layoutProbe
    layout: { line: 16, reveal: { anchor: "下方", widgets: [".cm-lp-mermaid"], save: "mermaid" } }
    expect:
      - label: "mermaid：起点是渲染态（widget .cm-lp-mermaid 在场；不在场则场景空转）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 16, reveal_widget_total: 1 } }
  - name: "mermaid：在构造前方按下并按住"
    do: pointer
    phase: down
    dx: 52
    dy: 204
  - name: "mermaid：按住拖过构造，停在后方（鼠标仍按着）"
    do: pointer
    phase: move
    dx: 52
    dy: 204
    toDx: 81
    toDy: 489
  - name: "mermaid：拖动中途采样（按键未抬起）"
    do: layoutProbe
    layout: { line: 16, reveal: { anchor: "下方", widgets: [".cm-lp-mermaid"], against: "mermaid" } }
    expect:
      - label: "mermaid：拖动确实造出了非空选区（正观测；空选区则这条场景空转，如实判 FAIL）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 16, reveal_sel_empty: false } }
      - label: "mermaid：拖动中构造 widget 仍在场（按压期间不显露）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 16, reveal_widget_total: 1 } }
      - label: "mermaid：参照字符「下方」的屏幕坐标与按下前一致（|Δx|、|Δy| ≤ 1px，布局没动）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 16, reveal_still: true } }
  - name: "mermaid：抬起"
    do: pointer
    phase: up
    dx: 81
    dy: 489
    settleMs: 500
    expect:
      - label: "mermaid：抬起后源码已显露（AX 里可见 graph TD）"
        editor: { has: "graph TD" }
  - name: "mermaid：抬起后读数"
    do: layoutProbe
    layout: { line: 16, reveal: { anchor: "下方", widgets: [".cm-lp-mermaid"] } }
    expect:
      - label: "mermaid：抬起后 widget 已撤下（快照窗口确实关闭，不是永久冻住）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 16, reveal_widget_total: 0 } }
  - name: "mermaid：文档逐字节不变（CM doc 见证）"
    do: editorWitness
    witness: { tag: "doc-mermaid", declaredRoute: cgevent }
    expect:
      - label: "mermaid：拖选前后文档字节数与 FNV-1a 哈希都等于 fixture（133 字符）"
        file: { path: "env:acceptance/editor-witness/doc-mermaid.jsonl", jsonl: { doc_len: 133, doc_hash: 2301166685, empty: false } }
  - name: "mermaid：光标回文档末尾复位（四个构造都回渲染态，下一轮从同一布局起步）"
    do: keys
    keys: ["cmd+down"]

  # ── 图表下方段落的「图表」按下，拖过分隔线，停在其下方段落的「下方」
  - name: "分隔线：按下前基线（widget 在场，记下参照字符「下方」的屏幕坐标）"
    do: layoutProbe
    layout: { line: 20, reveal: { anchor: "下方", widgets: [".cm-lp-hr"], save: "分隔线" } }
    expect:
      - label: "分隔线：起点是渲染态（widget .cm-lp-hr 在场；不在场则场景空转）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 20, reveal_widget_total: 1 } }
  - name: "分隔线：在构造前方按下并按住"
    do: pointer
    phase: down
    dx: 52
    dy: 489
  - name: "分隔线：按住拖过构造，停在后方（鼠标仍按着）"
    do: pointer
    phase: move
    dx: 52
    dy: 489
    toDx: 96
    toDy: 631
  - name: "分隔线：拖动中途采样（按键未抬起）"
    do: layoutProbe
    layout: { line: 20, reveal: { anchor: "下方", widgets: [".cm-lp-hr"], against: "分隔线" } }
    expect:
      - label: "分隔线：拖动确实造出了非空选区（正观测；空选区则这条场景空转，如实判 FAIL）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 20, reveal_sel_empty: false } }
      - label: "分隔线：拖动中构造 widget 仍在场（按压期间不显露）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 20, reveal_widget_total: 1 } }
      - label: "分隔线：参照字符「下方」的屏幕坐标与按下前一致（|Δx|、|Δy| ≤ 1px，布局没动）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 20, reveal_still: true } }
  - name: "分隔线：抬起"
    do: pointer
    phase: up
    dx: 96
    dy: 631
    settleMs: 500
    expect:
      - label: "分隔线：抬起后源码已显露（AX 里可见 ---）"
        editor: { has: "---" }
  - name: "分隔线：抬起后读数"
    do: layoutProbe
    layout: { line: 20, reveal: { anchor: "下方", widgets: [".cm-lp-hr"] } }
    expect:
      - label: "分隔线：抬起后 widget 已撤下（快照窗口确实关闭，不是永久冻住）"
        file: { path: "env:acceptance/layout/*.jsonl", jsonl: { line: 20, reveal_widget_total: 0 } }
  - name: "分隔线：文档逐字节不变（CM doc 见证）"
    do: editorWitness
    witness: { tag: "doc-hr", declaredRoute: cgevent }
    expect:
      - label: "分隔线：拖选前后文档字节数与 FNV-1a 哈希都等于 fixture（133 字符）"
        file: { path: "env:acceptance/editor-witness/doc-hr.jsonl", jsonl: { doc_len: 133, doc_hash: 2301166685, empty: false } }
  - name: "分隔线：光标回文档末尾复位（四个构造都回渲染态，下一轮从同一布局起步）"
    do: keys
    keys: ["cmd+down"]
---

人读说明：每个构造一轮「按下 → 拖过 → 中途采样 → 抬起」。中途采样三条判据同时成立才算「布局不动」：选区非空（手势真的造出了拖选）、
构造 widget 仍在场、参照字符坐标与按下前相差 ≤ 1px。抬起后 widget 撤下、源码显露、文档哈希不变。
