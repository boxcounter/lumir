---
# change blank-line-whitespace-markers-dec19：光标所在纯空白行把空格 / Tab 画成淡色标记。
# 编号 1310（合并时由 1308 改号，避让 master 的 in-file-replace 1308 系列）按当时 COVERAGE.md 的最大 item + 1 取；fixture 全部为合成文本（notes 场景不需真实内容）。
# 只读 layoutProbe 的 wsMarks 读数（.cm-ws-mark 计数 / data-ws 逐字符序列 / ::before 字形 / 计算颜色）。
# 反向必红：修订前构建上 ws_count = 0，本场景的断言行必须判红；只读外部 code 会话按落位口径 2 同判。
id: "1310-blank-line-whitespace-markers-dec19"
item: 1310
tier: full
title: 光标所在纯空白行的空格 / Tab 淡色标记（md 与 code、Backspace 3→2→1→0、非空选区、只读外部 code、light 主题字形色）
fixtures: [blank-line-whitespace-markers.md, blank-line-whitespace-markers.txt]
open: blank-line-whitespace-markers.md
marker: "alpha-md"
steps:
  - name: 起点：拿前台，光标归到 md 文件第 1 行
    do: clickEditor
    retries: 4
    expect:
      - label: md fixture 打开（正文可读）
        editor: { has: "alpha-md" }
  - name: 到第 2 行（3 空格行）行尾
    do: keys
    keys: ["ctrl+n", "ctrl+e"]
    gapMs: 120
  - name: 只读布局探针：md 第 2 行（3 空格）的逐字符类型 / 字形 / 颜色
    do: layoutProbe
    layout: { line: 2, wsMarks: true }
    expect:
      - label: 3 空格行恰 3 个 space 标记、逐字符 space、字形 ·、颜色 = light 的 --text-3
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl:
            line: 2
            ws_count: 3
            ws_in_line: 3
            ws_space: 3
            ws_tab: 0
            ws_sequence: "space space space"
            ws_glyphs: "· · ·"
            ws_color: "#a9a79b"
      - shot: 01-md-3空格行标记
  - name: md 物理 Backspace 1（3→2）
    do: key
    key: "backspace"
  - name: 读数：第 2 行剩 2 个空格
    do: layoutProbe
    layout: { line: 2, wsMarks: true }
    expect:
      - label: Backspace 1 后 = 2 个 space 标记
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 2, ws_count: 2, ws_space: 2, ws_tab: 0 }
  - name: md 物理 Backspace 2（2→1）
    do: key
    key: "backspace"
  - name: 读数：第 2 行剩 1 个空格
    do: layoutProbe
    layout: { line: 2, wsMarks: true }
    expect:
      - label: Backspace 2 后 = 1 个 space 标记
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 2, ws_count: 1, ws_space: 1, ws_tab: 0 }
  - name: 文档见证：两次 Backspace 后源文本少 2 个空格（标记字形没有进文档）
    do: editorWitness
    witness: { tag: "ws-after-2-backspaces", declaredRoute: "press_key" }
    expect:
      - label: 文档逐字节 = alpha-md / 1 空格 / tab+空格 / 空行 / beta-md
        file:
          path: "env:acceptance/editor-witness/ws-after-2-backspaces.jsonl"
          jsonl: { doc: "alpha-md\n \n\t \n\nbeta-md\n", doc_len: 23 }
  - name: md 物理 Backspace 3（1→0）
    do: key
    key: "backspace"
  - name: 读数：第 2 行清空、标记 0
    do: layoutProbe
    layout: { line: 2, wsMarks: true }
    expect:
      - label: Backspace 3 后 = 0 个标记
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 2, ws_count: 0, ws_in_line: 0, ws_space: 0, ws_tab: 0 }
  - name: 到第 3 行（tab + 空格）行尾
    do: keys
    keys: ["ctrl+a", "ctrl+n", "ctrl+e"]
    gapMs: 120
  - name: 只读布局探针：md 第 3 行 tab + 空格
    do: layoutProbe
    layout: { line: 3, wsMarks: true }
    expect:
      - label: tab + 空格 = 1 个 tab(→) + 1 个 space(·)，逐字符顺序 [tab, space]
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl:
            line: 3
            ws_count: 2
            ws_in_line: 2
            ws_space: 1
            ws_tab: 1
            ws_sequence: "tab space"
            ws_glyphs: "→ ·"
            ws_color: "#a9a79b"
      - shot: 02-md-tab与空格行标记
  - name: 非空选区：shift+left 选中空白行上的一个字符
    do: key
    key: "shift+left"
  - name: 读数：非空选区时 0 个标记
    do: layoutProbe
    layout: { line: 3, wsMarks: true }
    expect:
      - label: 非空选区时全部标记 0
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 3, ws_count: 0, ws_in_line: 0, ws_space: 0, ws_tab: 0 }
  - name: 收拢（⌃E 回行尾空光标）
    do: key
    key: "ctrl+e"
  - name: 读数：收拢后恢复 2 个标记
    do: layoutProbe
    layout: { line: 3, wsMarks: true }
    expect:
      - label: 收拢后恢复 1 tab + 1 space
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 3, ws_count: 2, ws_space: 1, ws_tab: 1 }
  - name: 移开光标到第 4 行（空行）
    do: key
    key: "ctrl+n"
  - name: 读数：光标离开纯空白行后 0 个标记
    do: layoutProbe
    layout: { line: 4, wsMarks: true }
    expect:
      - label: 空行上是 0 个标记（标记只跟随光标行）
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 4, ws_count: 0, ws_in_line: 0 }
  - name: 切到 code 文件（.txt，code 模式）
    do: open
    file: blank-line-whitespace-markers.txt
    marker: "alpha-code"
  - name: 建立 code 模式编辑焦点（首行）
    do: clickEditor
    retries: 4
    expect:
      - label: code fixture 打开（正文可读）
        editor: { has: "alpha-code" }
  - name: 到第 2 行行尾（code）
    do: keys
    keys: ["ctrl+n", "ctrl+e"]
    gapMs: 120
  - name: 只读布局探针：code 第 2 行（3 空格）
    do: layoutProbe
    layout: { line: 2, wsMarks: true }
    expect:
      - label: code 模式同判：3 个 space 标记
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl:
            line: 2
            ws_count: 3
            ws_in_line: 3
            ws_space: 3
            ws_tab: 0
            ws_sequence: "space space space"
            ws_glyphs: "· · ·"
            ws_color: "#a9a79b"
      - shot: 03-code-3空格行标记
  - name: code 连按 3 次 Backspace（3→2→1→0）
    do: keys
    keys: ["backspace", "backspace", "backspace"]
    gapMs: 220
  - name: 读数：code 第 2 行清空、标记 0
    do: layoutProbe
    layout: { line: 2, wsMarks: true }
    expect:
      - label: code 三次 Backspace 后 = 0 个标记
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 2, ws_count: 0, ws_in_line: 0, ws_space: 0, ws_tab: 0 }
  - name: 到第 3 行（tab + 空格）行尾（code）
    do: keys
    keys: ["ctrl+a", "ctrl+n", "ctrl+e"]
    gapMs: 120
  - name: 只读布局探针：code 第 3 行 tab + 空格
    do: layoutProbe
    layout: { line: 3, wsMarks: true }
    expect:
      - label: code 第 3 行同判：1 tab + 1 space
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl:
            line: 3
            ws_count: 2
            ws_in_line: 2
            ws_space: 1
            ws_tab: 1
            ws_sequence: "tab space"
            ws_glyphs: "→ ·"
  - name: code 非空选区（shift+left）
    do: key
    key: "shift+left"
  - name: 读数：code 非空选区 0 个标记
    do: layoutProbe
    layout: { line: 3, wsMarks: true }
    expect:
      - label: code 非空选区时 0 个标记
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 3, ws_count: 0, ws_in_line: 0 }
  - name: code 收拢（⌃E）
    do: key
    key: "ctrl+e"
  - name: 读数：code 收拢恢复 2 个
    do: layoutProbe
    layout: { line: 3, wsMarks: true }
    expect:
      - label: code 收拢后恢复 2 个标记
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl: { line: 3, ws_count: 2, ws_space: 1, ws_tab: 1 }
  - name: 在第二个合成 vault 写入文件（主 vault 之外，用于只读外部会话）
    do: vaultWrite
    vault: second
    file: blank-line-whitespace-markers-external.txt
    content: "alpha-external\n   \n\t \n\nbeta-external\n"
  - name: 打开快速打开浮层（⌘P）
    do: keys
    keys: ["cmd+p"]
    expect:
      - label: 输入框持焦
        ax: { has: "/AXComboBox \\(按路径快速打开文件\\)/" }
  - name: 输入 vault 外绝对路径（$vault2 占位由套件替换）
    do: typeInNode
    target: { role: AXComboBox, name: "按路径快速打开文件|$vault2" }
    text: "$vault2/blank-line-whitespace-markers-external.txt"
  - name: Enter 打开（vault 外只读）
    do: key
    key: enter
  - name: 等外部只读文件装载
    do: waitFor
    waitFor:
      has: ["alpha-external"]
    timeoutMs: 15000
  - name: 外部只读现场
    do: settle
    expect:
      - label: 标签读屏名标出 vault 外只读（D579；modeline 的只读段已随 slim-chrome-tips-modeline-dec19 退场）
        ax: { has: "（vault 外只读）" }
      - label: 内容可读（外部合成 fixture 进了编辑器）
        editor: { has: "alpha-external" }
  - name: 到第 2 行行尾（vault 外只读 code 会话）
    do: keys
    keys: ["ctrl+n", "ctrl+e"]
    gapMs: 120
  - name: 只读布局探针：只读 code 会话按落位口径 2 同样显示
    do: layoutProbe
    layout: { line: 2, wsMarks: true }
    expect:
      - label: vault 外只读 code 会话同样 3 个 space 标记（与 editable 无关）
        file:
          path: "env:acceptance/layout/*.jsonl"
          jsonl:
            line: 2
            ws_count: 3
            ws_in_line: 3
            ws_space: 3
            ws_tab: 0
            ws_sequence: "space space space"
            ws_glyphs: "· · ·"
            ws_color: "#a9a79b"
      - shot: 04-只读外部code-3空格行标记
teardown:
  - label: md fixture 源文件未受探针 / 标记影响（内存里的 Backspace 未保存）
    file: { path: blank-line-whitespace-markers.md, exact: "alpha-md\n   \n\t \n\nbeta-md\n" }
  - label: code fixture 源文件未受探针 / 标记影响
    file: { path: blank-line-whitespace-markers.txt, exact: "alpha-code\n   \n\t \n\nbeta-code\n" }
---

# 1310 · 光标所在纯空白行的空格 / Tab 淡色标记（change blank-line-whitespace-markers-dec19）

## 这个场景验什么

Alex 2026-12-19 裁决（提案节点 1 通过）：光标停在“非空、且整行只含 U+0020 / U+0009”的行上时，每个
源码空白画一个淡色标记（空格 → ·，Tab → →），不写文档、不拦输入、不改几何；仅当单空光标在该行时显示。

本场景在真实 WKWebView 上：

1. md / code 两模式都只在这条光标行上出现标记（read-only layoutProbe 的 wsMarks：计数 / 逐字符
   data-ws / ::before 字形 / hex 颜色）；3 空格行 = 3 个 space；tab+空格行 = tab(→) + space(·)。
2. 连续 3 次物理 Backspace：计数 3→2→1→0；文档见证确认源文本每次少一个空格（不是标记字形落进文档）。
3. 非空选区（shift+left）时计数 0，收拢恢复；移开光标到空行后 0。
4. vault 外只读 code 会话（editable=false）按落位口径 2 同样显示 3 个 space 标记；标签读屏名带「（vault 外只读）」（D579）；modeline 的只读段已随 slim-chrome-tips-modeline-dec19 退场。
5. 颜色 / 字形取 light 主题的 --text-3（#a9a79b）与 · / →；其余两主题与几何不变量由
   tests/visual/scenes/blank-line-whitespace-markers-dec19.spec.ts 在 chromium + webkit-realua 守。

## 已知边界与未跑的项

- 本轮真机运行未排期（Alex 正在用电脑）：本场景已通过 node scripts/acceptance/run.mjs --check 与
  bash scripts/acceptance/check-suite.sh 的静态校验，真机 PASS 证据留待 lead 排期后落
  .local/acceptance/<日期>/1310-blank-line-whitespace-markers-dec19/status.txt。
- 只断言 light 主题；dark / eink 的计算颜色与几何由视觉 spec 与三主题截图过目覆盖。
- IME 组合（CDP）只在 Chromium 视觉 spec 里判；WKWebView 原生输入法事件序不由本场景合成冒充。