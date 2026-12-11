---
# 266f — 空 cell 的编辑位置（change propose-table-selection-shape-dec09 tasks 6.5a；Alex 2026-12-10 真机现场，dev-only）。
#
# 现场：清空一格（或单击空 cell）后光标画成整行高、停在空 cell 与下一格的分界上；空 cell 里拼音组合的 marked text
# 进了相邻 cell 的 DOM。合同：editor-live-preview「选区形状」的「空 cell 的编辑位置」段——折叠光标在空 cell 落点时，
# 原生 DOM 选区焦点是该格内的文本节点（输入法就在这里落字），绘制光标在格盒内、高 ≤ 行高。
# 判据 = editorWitness 只读桥：CM 选区（head/anchor/empty）+ caret_cell（原生 DOM 选区焦点所在格 `L<行>C<列>`）+
# cursor_in_cell（绘制光标在该格盒内且高 ≤ 格行高）+ 键入后 CM doc + ⌘S 磁盘。
# fixture 由 vaultWrite 直接写（不经编辑路径）：第 5 行中间格是双空白空 cell（落点 49 在 slot 内部），第 6 行中间格是
# 单空白空 cell（落点 62 = slot 末端，紧挨隐藏管道符——这正是要靠「slot 两端朝格内关联」才落进格内的形态）。
# 自包含：借既有 fixture table-fullscreen.md 作 open 锚点，随后 vaultWrite 覆写全文。
# 反向必红（变异体，任选其一）：① src/preview/livePreview.ts 的非零宽空 cell 换回 `Decoration.replace({ widget: new
#   EmptyTableCellWidget(...) })` ⇒ caret_cell 为 null 或指向相邻列、cursor_in_cell=false；② src/selection-shape.ts 的
#   `caretAssocFix` 首行 `return null` ⇒ 第 6 行（单空白）那一步 caret_cell=null。双引擎同一判据见
#   tests/visual/scenes/table-empty-cell-caret-dec10.spec.ts（chromium + webkit-realua）。
id: "266f-empty-cell-caret-native"
item: 266
tier: evidence
title: 空 cell 的编辑位置——单击 / 清空后折叠光标的原生 DOM 选区在该格文本里、光标在格盒内，键入 Latin 落格（dev-only）
fixtures: [table-fullscreen.md]
open: table-fullscreen.md
marker: "表格全屏场景"
steps:
  - name: 写成带两种空 cell 的最小表格现场（vaultWrite 从外部写，随后 restart 重载）
    do: vaultWrite
    file: table-fullscreen.md
    content: "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| x |  | z |\n| y | | w |\n"
  - name: 重启并等文档重载
    do: restart
    expect:
      - label: 重启未留下 dirty 守卫
        ax: { not: "（未保存）" }
  - name: 起点：文档已重载、焦点在编辑器正文
    do: focusWindow
    retries: 4
    click: true
    expect:
      - label: 数据行 cell 文本在场
        editor: { has: "w" }
      - label: 表格以 grid 渲染（源码管道符不显露）
        editor: { not: "| a | b | c |" }
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }
  - name: 记录磁盘基线（键入前的原始态）
    do: record
    file: table-fullscreen.md
    as: 基线
  - name: 单击第 6 行的单空白空 cell（中间列；AXTable 三行三列，按相对位置点）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.5
    dy: 0.83
    expect:
      - shot: 01-单空白空cell单击后
  - name: 见证单空白空 cell 单击后的落点与 DOM 选区（只读桥）
    do: editorWitness
    witness: { tag: "empty-cell-single-space", declaredRoute: "press_key" }
    expect:
      - label: 折叠光标落在空 cell 落点 62（slot 末端）
        file:
          path: "env:acceptance/editor-witness/empty-cell-single-space.jsonl"
          jsonl: { head: 62, anchor: 62, empty: true }
      - label: 原生 DOM 选区焦点是第 6 行第 2 列的文本节点，光标画在该格盒内、高 ≤ 行高
        file:
          path: "env:acceptance/editor-witness/empty-cell-single-space.jsonl"
          jsonl: { caret_text_node: true, caret_cell: "L6C2", cursor_in_cell: true }
  - name: 单击第 5 行的双空白空 cell（中间列）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.5
    dy: 0.5
    expect:
      - shot: 02-双空白空cell单击后
  - name: 见证双空白空 cell 单击后的落点与 DOM 选区（只读桥）
    do: editorWitness
    witness: { tag: "empty-cell-click-caret", declaredRoute: "press_key" }
    expect:
      - label: 折叠光标落在空 cell 落点 49
        file:
          path: "env:acceptance/editor-witness/empty-cell-click-caret.jsonl"
          jsonl: { head: 49, anchor: 49, empty: true }
      - label: 原生 DOM 选区焦点是第 5 行第 2 列的文本节点，光标画在该格盒内、高 ≤ 行高（现场：整行高、停在格间分界）
        file:
          path: "env:acceptance/editor-witness/empty-cell-click-caret.jsonl"
          jsonl: { caret_text_node: true, caret_cell: "L5C2", cursor_in_cell: true }
  - name: 键入 Q 再退格清空这一格（「格子变空之后」的现场）
    do: key
    key: "shift+q"
    channel: cgevent
    gapMs: 300
  - name: 退格
    do: key
    key: "backspace"
    channel: cgevent
    gapMs: 300
    expect:
      - shot: 03-清空后
  - name: 见证清空后的落点与 DOM 选区（只读桥）
    do: editorWitness
    witness: { tag: "empty-cell-after-clear", declaredRoute: "cgevent" }
    expect:
      - label: 文档回到原文、光标仍在该格落点 49
        file:
          path: "env:acceptance/editor-witness/empty-cell-after-clear.jsonl"
          jsonl: { doc: "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| x |  | z |\n| y | | w |\n", head: 49, empty: true }
      - label: 清空后原生 DOM 选区仍在第 5 行第 2 列的文本节点里、光标在格盒内
        file:
          path: "env:acceptance/editor-witness/empty-cell-after-clear.jsonl"
          jsonl: { caret_text_node: true, caret_cell: "L5C2", cursor_in_cell: true }
  - name: 键入 Q（cgevent 真键盘事件）
    do: key
    key: "shift+q"
    channel: cgevent
    gapMs: 300
  - name: 见证键入后的 CM doc（只读桥）
    do: editorWitness
    witness: { tag: "empty-cell-caret-type", declaredRoute: "cgevent" }
    expect:
      - label: Q 落进该空 cell、其余逐字节保留
        file:
          path: "env:acceptance/editor-witness/empty-cell-caret-type.jsonl"
          jsonl: { doc: "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| x | Q | z |\n| y | | w |\n" }
  - name: ⌘S 落盘
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: 等新内容落盘并逐字核对
    do: waitForFile
    waitForFile: { path: table-fullscreen.md, changedSince: 基线 }
    timeoutMs: 8000
    expect:
      - label: 盘上全文 = Q 落进该空 cell
        file: { path: table-fullscreen.md, exact: "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| x | Q | z |\n| y | | w |\n", changedSince: 基线 }
---

# 266f — 空 cell 的编辑位置（dev-only）

合同：editor-live-preview「选区形状：线性范围与 cell 矩形」的「空 cell 的编辑位置」段与场景「空 cell 里的光标与 IME 组合
留在该格」。双引擎同一判据见 tests/visual/scenes/table-empty-cell-caret-dec10.spec.ts。

## 跑法

```bash
node scripts/acceptance/run.mjs 266f
```

## 人工段（原生输入法，Alex 与真机）

机器段只能用 Latin 真键盘事件；原生拼音组合（marked text / 候选窗）没有可注入通道，归人工：

- N1：单击第 5 行中间空 cell，切到拼音，键入 `shi`：marked text 显示在该格内（不在右侧 `z` 格里、不重复字母），候选窗贴着该格；选「是」提交后该行为 `| x | 是 | z |`。
- N2：单击第 6 行中间空 cell（单空白）重复 N1：提交后该行为 `| y | 是| w |`（落点 = slot 起点之后一位，单空白时在空白之后）。
- N3：选中第 5 行 `x` 与中间格两格（`⇧→` 越过管道符成矩形）后直接用拼音键入 `shi`：两格先被清空、marked text 显示在左上格（`x` 那格）内，候选窗不消失；提交后该行为 `| 是 |  | z |`，一次 ⌘Z 回到原文与两格选区。

## 判据边界（如实声明）

- AX 不暴露光标 / 选区，选区与 DOM 落点读数只靠 editorWitness（dev-only 只读桥）；`caret_cell` 读的是原生 DOM 选区焦点——输入法落字的位置，
  `cursor_in_cell` 读的是编辑器绘制光标层的几何，二者都不经过 dispatch。
- 空 cell 在 AX 里仍是 `AXCell (空单元格)`（cell 元素自身的 aria-label D210），驱动不给它 bbox，故按 AXTable 节点相对位置点（三行三列：
  dy 0.5 = 第 5 行、0.83 = 第 6 行，dx 0.5 = 中间列）。首跑请按 shots 复核点位。
- 零宽 slot（短行补出的空列、紧贴的 `||`）不在本场景：合同把它们登记为已知边界（没有源码字节承载文本位置）。
