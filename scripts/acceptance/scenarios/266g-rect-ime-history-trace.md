---
# 266g — 矩形上的真实拼音组合：撤销分组与 Esc 取消的事务序探针（change propose-table-selection-shape-dec09 tasks 6.5b，dev-only，人工协作）。
#
# 现场（Alex 2026-12-11，eea30541）：cx+d 两格矩形上拼音 `shi` + 空格提交「是」结果正确，但要 ⌘Z 三次才回原文（第一次清掉「是」、
# 第二次只挪光标、第三次还原）；矩形上拼音 `shi` 后按 Esc，两格停在清空态。合同：editor-live-preview「cell 矩形选区上的编辑」IME 段
# 「判据只看结果、不看事件序」——提交后一次 ⌘Z 回原文与矩形；取消后文档与矩形回到组合前。
# 机器段只建矩形、按 ⌘Z、读见证；拼音必须由人在两个 sleep 窗口里用真实输入法完成（原生 TSM 没有注入通道）。
# 判据 = editorWitness 只读桥：CM doc / 选区 + undo_depth / redo_depth + trace（自上次见证以来的每个事务：userEvent、addToHistory、
# 是否改文档、改动、选区与 assoc、组合状态、事务后的撤销栈深度；以及 keydown keyCode / composition* / beforeinput / input 的
# inputType、data、isComposing）。trace 是下一轮推断原生事件序的一手读数——失败时也请把三份 jsonl 原样交回。
# 反向必红（变异体）：src/editor.ts 的 settleImeCollapse 首行 `return;` ⇒「一次 ⌘Z」那一步 doc 停在 `|  |  | 甲 |` 或残留「是」，
#   Esc 那一步 doc 停在 `|  |  | 甲 |`。合成序的同一判据见 tests/visual/scenes/table-empty-cell-caret-dec10.spec.ts「IME 收拢会话」。
id: "266g-rect-ime-history-trace"
item: 266
tier: evidence
title: 探针——矩形上真实拼音提交后一次 ⌘Z 回原文与矩形、Esc 取消撤回收拢；记录组合期事务序（dev-only，人工拼音）
fixtures: [table-fullscreen.md]
open: table-fullscreen.md
marker: "表格全屏场景"
steps:
  - name: 写成 Alex 现场的最小表格（vaultWrite 从外部写，随后 restart 重载）
    do: vaultWrite
    file: table-fullscreen.md
    content: "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| cx | d | 甲 |\n"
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
      - label: 表格以 grid 渲染
        editor: { not: "| cx | d |" }
  - name: P1 点进数据行 cx 格（AXTable 两行三列：dx 0.17 = 首列、dy 0.75 = 数据行）
    do: clickInNode
    target: { role: "AXTable", any: "Markdown 表格 1" }
    dx: 0.17
    dy: 0.75
  - name: P1 ⌃A 到 cx 格内容起点
    do: key
    key: "ctrl+a"
  - name: P1 ⇧→ ×3 建 cx、d 两格矩形（前两次在首格里逐字，第三次越过隐藏管道符）
    do: keys
    keys: ["shift+right", "shift+right", "shift+right"]
    channel: cgevent
    gapMs: 200
  - name: P1 见证矩形已建好（同时清空事务序记录，此后的 trace 只含组合）
    do: editorWitness
    witness: { tag: "rect-ime-p1-rect", declaredRoute: "cgevent" }
    expect:
      - label: 选区 = cx 起点到 d 内容起点（两格矩形）
        file:
          path: "env:acceptance/editor-witness/rect-ime-p1-rect.jsonl"
          jsonl: { anchor: 45, head: 50, doc: "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| cx | d | 甲 |\n" }
      - shot: 01-两格矩形
  - name: 人工窗口 40 秒——用拼音输入法键入 shi，按空格提交「是」（不要动鼠标、不要按别的键）
    do: sleep
    ms: 40000
  - name: P1 见证提交结果与组合期事务序
    do: editorWitness
    witness: { tag: "rect-ime-p1-commit", declaredRoute: "type_text" }
    expect:
      - label: 提交后左上格为「是」、第二格清空、甲不变
        file:
          path: "env:acceptance/editor-witness/rect-ime-p1-commit.jsonl"
          jsonl: { doc: "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| 是 |  | 甲 |\n" }
      - shot: 02-提交后
  - name: P1 ⌘Z 一次
    do: key
    key: "cmd+z"
    gapMs: 400
  - name: P1 见证一次撤销的结果
    do: editorWitness
    witness: { tag: "rect-ime-p1-undo1", declaredRoute: "press_key" }
    expect:
      - label: 一次 ⌘Z 回到原文（现场：要三次）
        file:
          path: "env:acceptance/editor-witness/rect-ime-p1-undo1.jsonl"
          jsonl: { doc: "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| cx | d | 甲 |\n" }
      - label: 两格矩形同时恢复
        file:
          path: "env:acceptance/editor-witness/rect-ime-p1-undo1.jsonl"
          jsonl: { anchor: 45, head: 50 }
      - shot: 03-一次撤销后
  - name: 人工窗口 40 秒——矩形仍在：用拼音键入 shi，然后按 Esc 取消（不要提交）
    do: sleep
    ms: 40000
  - name: P2 见证 Esc 取消的结果与事务序
    do: editorWitness
    witness: { tag: "rect-ime-p2-cancel", declaredRoute: "type_text" }
    expect:
      - label: 取消后文档回到原文（现场：两格停在清空态）
        file:
          path: "env:acceptance/editor-witness/rect-ime-p2-cancel.jsonl"
          jsonl: { doc: "# probe\n\n| a | b | c |\n| --- | --- | --- |\n| cx | d | 甲 |\n" }
      - label: 取消后两格矩形恢复
        file:
          path: "env:acceptance/editor-witness/rect-ime-p2-cancel.jsonl"
          jsonl: { anchor: 45, head: 50 }
      - shot: 04-取消后
---

# 266g — 矩形上的真实拼音：撤销分组与 Esc 取消的事务序探针（dev-only，人工协作）

合同：editor-live-preview「cell 矩形选区上的编辑」的 IME 段（「判据只看结果、不看事件序」）。合成事件序的同一判据见
tests/visual/scenes/table-empty-cell-caret-dec10.spec.ts 的「IME 收拢会话」。

## 跑法

```bash
node scripts/acceptance/run.mjs 266g
```

两个 `sleep` 各 40 秒是人工窗口：第一个窗口里用拼音输入 `shi` + 空格提交「是」；第二个窗口里（一次 ⌘Z 之后矩形应已恢复）输入
`shi` 再按 Esc。窗口内不要点鼠标，否则矩形会被改掉、后面的判据失去前提。

## 读法

- 判绿：`rect-ime-p1-undo1` 的 doc 是原文、anchor/head 是 45/50；`rect-ime-p2-cancel` 同样。
- 判红时看 `trace`：每条 `kind: "tx"` 是一个事务（`user` = userEvent，`hist` = addToHistory 注记，`undo` = 事务后的撤销栈深度），
  `kind: "ev"` 是输入相关的 DOM 事件（`inputType` / `data` / `isComposing` / keydown 的 `keyCode`）。提交那份里 `undo` 从收拢前到结算后
  应只 +1（中间允许临时变大，结算时合并）；取消那份里结算后应回到收拢前的深度。
- 证据位置：`<env>/lumir/acceptance/editor-witness/rect-ime-*.jsonl` 与本次 run 的 shots。

## 判据边界（如实声明）

- 拼音由人键入：机器段不判「候选窗是否贴着该格」，只留截图；trace 读的是编辑器事务与 DOM 事件，不读 TSM 内部状态。
- 点位按 AXTable 节点相对位置（两行三列），首跑按 shots 复核；`rect-ime-p1-rect` 的 anchor/head 断言兜住点错格。
