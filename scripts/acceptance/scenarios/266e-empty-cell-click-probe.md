---
# 266e — 空 cell 单击落点探针（change propose-table-selection-shape-dec09 补充 finding，dev-only）。
#
# 目的：在真实 WKWebView 上判别「单击空 cell 是否把折叠光标放进该 cell」（Alex 2026-12-10 现场：
# 单击空 cell 选中整张表、随后无法键入）。空 cell 由 vaultWrite 直接写成（不经过编辑路径，
# 这样 master 与本分支的 fixture 逐字节相同，探针只测「空 cell 单击落点」这一件事）。
# 自包含：借既有 fixture table-fullscreen.md（master 与本分支都有）作 open 锚点，随后 vaultWrite 覆写全文；
# 判据内容不依赖该 fixture 的表格结构。
# 判据 = editorWitness 只读桥的 CM 选区（head/anchor/empty）+ AX 焦点 + 键入后 CM doc + ⌘S 磁盘。
# 期望（本分支修复后）：单击后 head=anchor=35（空 cell 落点）、empty=true；键入 Q 后数据行为 | Q | d |。
# master 上（未修复）：单击被空 cell widget 的 ignoreEvent 忽略，CM 选区停在初始位置、head≠35。
#
# editorWitness 是 dev-only 只读探针（LUMIR_ACCEPTANCE_PORT + LUMIR_ACCEPTANCE_EDITOR_WITNESS=1），
# 只读 view.state.doc 全文 + 选区，不 dispatch、不改文档、不改焦点。declaredRoute 照实登记输入通道；
# 单击没有键通道，占位用 press_key（闭集合 {cgevent, press_key, type_text} 内）。
id: "266e-empty-cell-click-probe"
item: 266
tier: evidence
title: 探针——空 cell 单击落折叠光标到空 cell 落点：editorWitness 选区 + AX 焦点 + 键入 Q 落格（dev-only，master 对照）
fixtures: [table-fullscreen.md]
open: table-fullscreen.md
marker: "表格全屏场景"
steps:
  - name: 写成带空 cell 的最小表格现场（vaultWrite 从外部写，随后 restart 重载）
    do: vaultWrite
    file: table-fullscreen.md
    content: "# probe\n\n| a | b |\n| --- | --- |\n|  | d |\n"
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
        editor: { has: "d" }
      - label: 表格以 grid 渲染（源码管道符不显露）
        editor: { not: "| a | b |" }
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }
  - name: 记录磁盘基线（键入前的原始态）
    do: record
    file: table-fullscreen.md
    as: 基线
  - name: 点进空 cell（数据行首格；空 cell 无 AX bbox，按 AXTable 节点相对位置点左下格）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.3
    dy: 0.75
    expect:
      - label: 点击后表格仍是 grid（未选整表破坏）
        ax: { has: "AXTable (Markdown 表格 1)" }
  - name: 见证空 cell 单击后的 CM 选区（只读桥）
    do: editorWitness
    witness: { tag: "empty-cell-click", declaredRoute: "press_key" }
    expect:
      - label: 折叠光标落在空 cell 落点 35（master 上此处 head≠35 判红）
        file:
          path: "env:acceptance/editor-witness/empty-cell-click.jsonl"
          jsonl: { head: 35, anchor: 35, empty: true }
  - name: 键入 Q（cgevent 真键盘事件）
    do: key
    key: "shift+q"
    channel: cgevent
    gapMs: 300
    expect:
      - label: Q 已上屏
        editor: { has: "Q" }
      - label: 数据行不再是空 cell
        editor: { not: "|  | d |" }
  - name: 见证键入后的 CM doc（只读桥）
    do: editorWitness
    witness: { tag: "empty-cell-type", declaredRoute: "cgevent" }
    expect:
      - label: Q 落进该空 cell、其余逐字节保留
        file:
          path: "env:acceptance/editor-witness/empty-cell-type.jsonl"
          jsonl: { doc: "# probe\n\n| a | b |\n| --- | --- |\n| Q | d |\n" }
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
        file: { path: table-fullscreen.md, exact: "# probe\n\n| a | b |\n| --- | --- |\n| Q | d |\n", changedSince: 基线 }
---

# 266e — 空 cell 单击落点探针（dev-only，master 对照）

合同：editor-live-preview「选区形状：线性范围与 cell 矩形」的「键盘与指针」段（空 cell 上的指针单击 / 双击
落折叠光标到空 cell 落点）。双引擎同一判据见 tests/visual/scenes/table-selection-keys-dec10.spec.ts 的
「空 cell 内单击」用例（chromium + webkit-realua）。

## 在 master 与本分支各跑一次

```bash
node scripts/acceptance/run.mjs 266e
```

本场景 dev-only（tier=evidence，不进 core 批）。master 上预期判红处：`empty-cell-click.jsonl` 的
head/anchor ≠ 35（单击被 ignoreEvent 忽略、CM 选区停在初始位置）；本分支修复后该处判绿。

## 判据边界（如实声明）

- AX 不暴露光标/选区（KimiCU AX 输出），选区读数只靠 editorWitness；AX 焦点断言 `focused: AXTextArea`
  只证明正文持有焦点，不证明光标进了该 cell。
- 空 cell 在 AX 里是 `AXCell (空单元格)`（cell 元素自身的 aria-label D210；2026-12-10 起非零宽空 cell 是 cell 自己的 mark，见 266f），但 DSH 驱动不给它 bbox；
  故用 AXTable 节点（有 bbox）按相对位置点数据行首格（dx=0.3 dy=0.75，与 266c 点数据行同一落点）。
- 自包含：fixture 用 table-fullscreen.md（master 与本分支都有）作 open 锚点，判据内容由 vaultWrite 全量覆写。
