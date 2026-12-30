---
# 266h — 矩形 IME 收拢的补充探针（change propose-table-selection-shape-dec09 tasks 6.5b / design §14.6，dev-only，人工协作）。
# 覆盖 266g 未覆盖的形状与输入族：全空矩形（提交 / 取消）、多行矩形、组合形状（段落选进表格整行吸附）、修饰键 keydown 229 无组合不误触收拢。
# 判据同 266g：editorWitness 只读桥（CM doc / 选区 / 撤销栈深度 / trace），提交后一次 ⌘Z 回原文与矩形；取消后文档与矩形回组合前。
# 机器段只建形状、按 ⌘Z、读见证；拼音与听写由人在 sleep 窗口用真实输入法完成。每个 sleep 窗口先点一下 Lumir 标题栏（把窗口做成前台）再操作。
id: "266h-rect-ime-extra-cases"
item: 266
tier: evidence
title: 探针——全空矩形 / 多行矩形 / 组合形状的 IME 收拢，与修饰键 keydown 229 无组合不误触收拢（dev-only，人工拼音）
fixtures: [table-rect-ime.md]
open: table-rect-ime.md
marker: "表格矩形 IME 探针"
steps:
  - name: 写成含空格、多行、段落的合成表（vaultWrite 从外部写，随后 restart 重载）
    do: vaultWrite
    file: table-rect-ime.md
    content: "# probe\n\n一段普通文字，用来对照段落。\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n|  |  | 甲 |\n| cx | d | 乙 |\n"
  - name: 重启并等文档重载
    do: restart
    expect:
      - label: 重启未留下 dirty 守卫
        ax: { not: "（未保存）" }
  - name: 起点：焦点在编辑器正文
    do: focusWindow
    retries: 4
    click: true
  - name: 全空矩形（第一数据行两个空格）：P1 点进第一格（AXTable 三行三列：dx 0.17 = 首列、dy 0.63 = 第一数据行）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.17
    dy: 0.63
  - name: P1 ⌃A 到格内容起点
    do: key
    key: "ctrl+a"
  - name: P1 ⇧→ ×1 建两个空格的矩形（×3 会连「甲」一起选中——三格矩形，提交后「甲」被清空、判据 FAIL）
    do: keys
    keys: ["shift+right"]
    channel: cgevent
    gapMs: 200
  - name: P1 见证矩形已建好（清空事务序记录）
    do: editorWitness
    witness: { tag: "rect-ime-h-empty-rect", declaredRoute: "cgevent" }
    expect:
      - label: 两个空格子的矩形已建好（×3 会选到三格，在这里先红）
        file:
          path: "env:acceptance/editor-witness/rect-ime-h-empty-rect.jsonl"
          jsonl: { anchor: 63, head: 67 }
  - name: 人工窗口 40 秒——先点一下 Lumir 标题栏，再用拼音键入 shi 并按空格提交「是」
    do: sleep
    ms: 40000
  - name: P1 见证全空矩形提交结果与事务序
    do: editorWitness
    witness: { tag: "rect-ime-h-empty-commit", declaredRoute: "type_text" }
    expect:
      - label: 提交后左上格为「是」、第二格清空、备注不变
        file:
          path: "env:acceptance/editor-witness/rect-ime-h-empty-commit.jsonl"
          jsonl: { doc: "# probe\n\n一段普通文字，用来对照段落。\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n| 是 |  | 甲 |\n| cx | d | 乙 |\n", head: 65, anchor: 65 }
      - shot: 01-全空矩形提交后
  - name: P1 ⌘Z 一次
    do: key
    key: "cmd+z"
    gapMs: 400
  - name: P1 见证一次撤销结果
    do: editorWitness
    witness: { tag: "rect-ime-h-empty-undo", declaredRoute: "press_key" }
    expect:
      - label: 一次 ⌘Z 回到原文（全空矩形提交退路合成单条）
        file:
          path: "env:acceptance/editor-witness/rect-ime-h-empty-undo.jsonl"
          jsonl: { doc: "# probe\n\n一段普通文字，用来对照段落。\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n|  |  | 甲 |\n| cx | d | 乙 |\n" }
      - label: 一次 ⌘Z 同时恢复两个空格子的矩形（下一窗口直接在它上面组合，不要人重建）
        file:
          path: "env:acceptance/editor-witness/rect-ime-h-empty-undo.jsonl"
          jsonl: { anchor: 63, head: 67 }
      - shot: 02-全空矩形撤销后
  # 2026-12-31 真机：一次 ⌘Z 已把两格矩形恢复，旧提示要人「重新 ⇧→ ×1」会把「甲」也选进去（三格）。
  - name: 人工窗口 40 秒——先点一下 Lumir 标题栏，两个空格子已经选中（不要再按 ⇧→），直接用拼音键入 shi 后按 Esc 取消
    do: sleep
    ms: 40000
  - name: P2 见证全空矩形取消结果
    do: editorWitness
    witness: { tag: "rect-ime-h-empty-cancel", declaredRoute: "type_text" }
    expect:
      - label: 取消后文档与矩形回到组合前
        file:
          path: "env:acceptance/editor-witness/rect-ime-h-empty-cancel.jsonl"
          jsonl: { doc: "# probe\n\n一段普通文字，用来对照段落。\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n|  |  | 甲 |\n| cx | d | 乙 |\n" }
      - label: 取消后两格矩形仍在（与 266g 的取消判据同口径）
        file:
          path: "env:acceptance/editor-witness/rect-ime-h-empty-cancel.jsonl"
          jsonl: { anchor: 63, head: 67 }
      - shot: 03-全空矩形取消后
  - name: 两行矩形：P3 点进第一格（起点同 P1）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.17
    dy: 0.63
  - name: P3 ⌃A 到格内容起点
    do: key
    key: "ctrl+a"
  - name: P3 ⇧→ ×1 再 ⇧↓ 建两行矩形（第一行两个空格 + 第二行 cx/d）
    do: keys
    keys: ["shift+right", "shift+down"]
    channel: cgevent
    gapMs: 200
  - name: P3 见证两行矩形已建好（清空事务序记录）
    do: editorWitness
    witness: { tag: "rect-ime-h-multi-rect", declaredRoute: "cgevent" }
  - name: 人工窗口 40 秒——先点一下 Lumir 标题栏，再用拼音键入 shi 并按空格提交「是」（记录真实多行矩形组合事务序）
    do: sleep
    ms: 40000
  - name: P3 见证两行矩形提交结果与事务序
    do: editorWitness
    witness: { tag: "rect-ime-h-multi-commit", declaredRoute: "type_text" }
    expect:
      - label: 两行矩形提交后左上格为「是」、其余清空、备注不变
        file:
          path: "env:acceptance/editor-witness/rect-ime-h-multi-commit.jsonl"
          jsonl: { doc: "# probe\n\n一段普通文字，用来对照段落。\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n| 是 |  | 甲 |\n|  |  | 乙 |\n" }
      - shot: 04-两行矩形提交后
  - name: P3 ⌘Z 一次
    do: key
    key: "cmd+z"
    gapMs: 400
  - name: P3 见证一次撤销结果
    do: editorWitness
    witness: { tag: "rect-ime-h-multi-undo", declaredRoute: "press_key" }
    expect:
      - label: 一次 ⌘Z 回原文与两行矩形
        file:
          path: "env:acceptance/editor-witness/rect-ime-h-multi-undo.jsonl"
          jsonl: { doc: "# probe\n\n一段普通文字，用来对照段落。\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n|  |  | 甲 |\n| cx | d | 乙 |\n" }
      - shot: 05-两行矩形撤销后
---

# 266h —— 矩形 IME 收拢的补充探针

合同同 266g：editor-live-preview「cell 矩形选区上的编辑」的 IME 段。合成事件序的同一判据见 tests/visual/scenes/table-empty-cell-caret-dec10.spec.ts。

## 跑法

```bash
node scripts/acceptance/run.mjs 266h
```

每个 `sleep` 是人工窗口，窗口内**先点一下 Lumir 标题栏（把窗口做成前台）再操作**；不要点鼠标到编辑器里，否则矩形被改掉、后续判据失去前提。

## 覆盖的补充形状（全空矩形与多行矩形已机器钉正文，组合与修饰键登记人工观察项）

- **全空矩形**：第一数据行两个空格（收拢无字节、退路合成重放）的提交与取消（正文 P1 / P2 机器段已钉；建矩形用 ⇧→ ×1——×3 会连「甲」一起选中）。
- **多行矩形**：从第一数据行空格 ⇧→ ×1 再 ⇧↓ 扩到第二行 `cx | d`（跨两行、2×2），拼音 `shi` + 空格提交——一次 ⌘Z 回原文与两行矩形（正文 P3 机器段已钉，编辑器见证记录真实多行矩形组合事务序）。
- **组合形状**：从段落到表格首行整行吸附（段落末到 `| cx | d |` 行），拼音 `shi` + 空格提交——线性部分替换为「是」、吸附行清空，一次 ⌘Z 还原。
- **修饰键 keydown 229 无组合不误触收拢**：拼音输入法开着、**不打字**，在两格矩形上依次单按 `⇧`、`⌥`、`⌘`，以及 `⌘⇧`+数字（截图快捷键）——文档逐字节不变、矩形不被清空（keydown 挂点已删）。
- 组合 / 修饰键两项以人工观察项登记，读数与截图落 `.local/acceptance/<日期>-ime-extra/ledger.md`（git 外）。