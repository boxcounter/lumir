---
# 992 — 普通段落 IME 撤销分组：拼音提交无空步、Esc 恢复被替换词（单行/多行）、中文接拉丁、Chatterfly（change fix-ime-undo-grouping-dec11 tasks 5.6，dev-only，人工协作）。
#
# 现场（change fix-ime-undo-grouping-dec11 立项根因）：WKWebView 下每次普通拼音提交都会在撤销栈里留一个空撤销步
#（deleteCompositionText 把组合事件合成空、insertFromComposition 另起事件），打中文后每隔一次 ⌘Z 都不做事；
# 选中一个词再打拼音、按 Esc 取消时，WKWebView 现状是词被删掉。合同：keymap-commands「撤销与重做」的
#「拼音提交后的空撤销步被跳过」+「取消后撤销与重做都不空步」、editor-live-preview「IME 组合与键入的撤销分组」的
#「非空选区上组合后取消恢复被替换文本」（含多行线性选区）——提交后连续 ⌘Z 每次必有可见变化、无空步；取消后文档与选区回到组合前。
# 机器段只键入 abc、按 ⌘Z、读见证；拼音与 Esc 由人在 sleep 窗口用真实输入法完成。每个 sleep 窗口先点一下 Lumir 标题栏
#（把窗口做成前台）再操作。判据 = editorWitness 只读桥（CM doc / 选区 + undo_depth / redo_depth + trace）。
# 多行窗口（P5）记录真实原生顺序：CM compositionstart observer 是否先以 input 删跨行选区（REVIEW.md #28 无原生 trace），
# 无论哪种顺序，Esc 后两行文字都应恢复。
# 反向必红（变异体）：去掉命令层空步跳过（skipEmptyUndo 退回裸 undo）⇒ 两次 ⌘Z 之间出现一次「文档不变」的见证；
#  去掉取消恢复（settleLinearCompose 首行 return）⇒ Esc 后 doc 停在「普通段落。\n第二行文字。\n」（选中的文字被删）。
#
# 跑法纪律（2026-12-12 真机）：本场景有 5 个人工窗口，**MUST 逐窗跑、逐窗核对**——不要一口气跑完 5 个窗口。
# 多个 sleep 窗口连跑时套件时钟与人不同步，人工容易脱节、后续窗口判 INVALID（2026-12-12 首次真机 run 1 即如此，
# 只有第一个窗口 commit/z1/z2 有效）。真机最终 PASS 的读数来自拆成单窗的临时场景（b/c/d/e，见节点 2 记录），
# 本场景保留为逐窗跑的手册。
id: "992-ime-undo-grouping-paragraph"
item: 992
tier: evidence
title: 探针——普通段落拼音提交后无空撤销步、Esc 恢复被替换词（单行/多行）、中文接拉丁、Chatterfly（dev-only，人工拼音）
fixtures: [ime-undo-paragraph.md]
open: ime-undo-paragraph.md
marker: "普通段落对照"
steps:
  - name: 起点：焦点在编辑器正文
    do: focusWindow
    retries: 4
    click: true
  - name: 键入 abc（机器段，建立一段可撤销的普通输入）
    do: keys
    keys: ["a", "b", "c"]
  - name: 见证起点（清空事务序记录，此后 trace 只含组合）
    do: editorWitness
    witness: { tag: "ime-undo-pre", declaredRoute: "type_text" }
    expect:
      - label: 起点文档 = abc + 原文
        file:
          path: "env:acceptance/editor-witness/ime-undo-pre.jsonl"
          jsonl: { doc: "abc普通段落对照。\n第二行文字。\n" }
  - name: 人工窗口 40 秒——先点一下 Lumir 标题栏，再用拼音键入 shi 并按空格提交「是」（不要动鼠标、不要按别的键）
    do: sleep
    ms: 40000
  - name: 见证提交结果与组合期事务序
    do: editorWitness
    witness: { tag: "ime-undo-commit", declaredRoute: "type_text" }
    expect:
      - label: 提交后文档 = abc + 是 + 原文
        file:
          path: "env:acceptance/editor-witness/ime-undo-commit.jsonl"
          jsonl: { doc: "abc是普通段落对照。\n第二行文字。\n" }
      - shot: 01-提交后
  - name: ⌘Z 第一次（命令层跳过空撤销步，删掉「是」）
    do: key
    key: "cmd+z"
    gapMs: 400
  - name: 见证第一次撤销
    do: editorWitness
    witness: { tag: "ime-undo-z1", declaredRoute: "press_key" }
    expect:
      - label: 第一次 ⌘Z 回到 abc + 原文（文档变了 = 不是空步）
        file:
          path: "env:acceptance/editor-witness/ime-undo-z1.jsonl"
          jsonl: { doc: "abc普通段落对照。\n第二行文字。\n" }
  - name: ⌘Z 第二次（命令层跳过空撤销步，删掉 abc）
    do: key
    key: "cmd+z"
    gapMs: 400
  - name: 见证第二次撤销
    do: editorWitness
    witness: { tag: "ime-undo-z2", declaredRoute: "press_key" }
    expect:
      - label: 第二次 ⌘Z 回到原文（两次 ⌘Z 之间没有「按了但文档不变」的空步）
        file:
          path: "env:acceptance/editor-witness/ime-undo-z2.jsonl"
          jsonl: { doc: "普通段落对照。\n第二行文字。\n" }
      - shot: 02-两次撤销后
  - name: 人工窗口 40 秒——先点一下 Lumir 标题栏，双击选中「对照」这个词，再用拼音键入 shi 后按 Esc 取消（不要提交）
    do: sleep
    ms: 40000
  - name: 见证 Esc 取消恢复被替换的词（单行）
    do: editorWitness
    witness: { tag: "ime-undo-cancel", declaredRoute: "type_text" }
    expect:
      - label: 取消后文档回到组合前（「对照」恢复，选区非空 = 不是被删掉）
        file:
          path: "env:acceptance/editor-witness/ime-undo-cancel.jsonl"
          jsonl: { doc: "普通段落对照。\n第二行文字。\n", empty: false }
      - shot: 03-取消后
  - name: 拿回正文焦点（中文接拉丁之前）
    # 人工窗口里人会点标题栏、也可能点到别的窗口；不先拿回焦点，下面的 ⌃E 可能不落地，
    # 光标停在上一窗口留下的位置（2026-12-31 真机：「是xyz」落在句号前，后三条连带判红）。
    do: focusWindow
    click: true
  - name: 光标到第一行行尾（机器段，为下一窗口准备折叠光标）
    do: key
    key: "ctrl+e"
  - name: 见证光标已在第一行行尾（下一窗口的落点前提）
    do: editorWitness
    witness: { tag: "ime-undo-eol-mixed", declaredRoute: "press_key" }
    expect:
      - label: 光标折叠在第一行行尾（否则下一窗口的判据失去前提，先红在这里）
        file:
          path: "env:acceptance/editor-witness/ime-undo-eol-mixed.jsonl"
          jsonl: { head: 7, anchor: 7 }
  - name: 人工窗口 40 秒——先点一下 Lumir 标题栏，用拼音键入 shi 并空格提交「是」，紧接着（不移动光标）键入拉丁 xyz
    do: sleep
    ms: 40000
  - name: 见证中文接拉丁的分组（分组口径以原生 TextEdit 对照为准，这里只记录事务序、不写死并组）
    do: editorWitness
    witness: { tag: "ime-undo-mixed", declaredRoute: "type_text" }
    expect:
      - label: 提交后文档含「是xyz」
        file:
          path: "env:acceptance/editor-witness/ime-undo-mixed.jsonl"
          jsonl: { doc: "普通段落对照。是xyz\n第二行文字。\n" }
  - name: 拿回正文焦点（Chatterfly 之前）
    # 人工窗口里人会点标题栏、也可能点到别的窗口；不先拿回焦点，下面的 ⌃E 可能不落地，
    # 光标停在上一窗口留下的位置（2026-12-31 真机：「是xyz」落在句号前，后三条连带判红）。
    do: focusWindow
    click: true
  - name: 光标到第一行行尾（机器段，为下一窗口准备折叠光标）
    do: key
    key: "ctrl+e"
  - name: 见证光标已在第一行行尾（下一窗口的落点前提）
    do: editorWitness
    witness: { tag: "ime-undo-eol-chatterfly", declaredRoute: "press_key" }
    expect:
      - label: 光标折叠在第一行行尾（否则下一窗口的判据失去前提，先红在这里）
        file:
          path: "env:acceptance/editor-witness/ime-undo-eol-chatterfly.jsonl"
          jsonl: { head: 11, anchor: 11 }
  - name: 人工窗口 40 秒——先点一下 Lumir 标题栏，切换到 Chatterfly 输入法，用拼音键入 shi 并空格提交「是」（与系统拼音同款组合路径）
    do: sleep
    ms: 40000
  - name: 见证 Chatterfly 提交（与系统拼音同款组合、一次提交一个撤销步）
    do: editorWitness
    witness: { tag: "ime-undo-chatterfly", declaredRoute: "type_text" }
    expect:
      - label: Chatterfly 提交后文档含第二个「是」
        file:
          path: "env:acceptance/editor-witness/ime-undo-chatterfly.jsonl"
          jsonl: { doc: "普通段落对照。是xyz是\n第二行文字。\n" }
  - name: 人工窗口 40 秒——先点一下 Lumir 标题栏，用鼠标从第一行拖选到第二行（选中跨两行的一段文字），再用拼音键入 shi 后按 Esc 取消（记录真实多行线性选区取消的原生顺序）
    do: sleep
    ms: 40000
  - name: 见证多行线性选区取消恢复（两行文字都恢复）
    do: editorWitness
    witness: { tag: "ime-undo-multiline", declaredRoute: "type_text" }
    expect:
      - label: 取消后文档回到组合前（跨行选区恢复，选区非空）
        file:
          path: "env:acceptance/editor-witness/ime-undo-multiline.jsonl"
          jsonl: { doc: "普通段落对照。是xyz是\n第二行文字。\n", empty: false }
      - shot: 04-多行取消后
---

# 992 —— 普通段落 IME 撤销分组：拼音提交无空步、Esc 恢复被替换词（单行/多行）、中文接拉丁、Chatterfly

合同：keymap-commands「撤销与重做」（拼音提交后的空撤销步被跳过、取消后撤销与重做都不空步）与
editor-live-preview「IME 组合与键入的撤销分组」（非空选区上组合后取消恢复被替换文本，含多行线性选区）。
合成事件序的同一判据见 tests/unit/undo-skip-empty.test.ts 与 tests/unit/ime-linear-compose.test.ts（多行见
「多行线性选区取消恢复（观察者先删）」）。

## 跑法

```bash
node scripts/acceptance/run.mjs 992
```

每个 `sleep` 是人工窗口，窗口内**先点一下 Lumir 标题栏（把窗口做成前台）再操作**；
键入拼音时不要动鼠标、不要按别的键（否则选区 / 光标被改掉，后续判据失去前提）。

**跑法纪律**：本场景 5 个人工窗口 MUST **逐窗跑、逐窗核对**，不要一口气跑完——多窗口连跑时套件时钟与
人不一致，容易脱节、后续窗口判 INVALID（2026-12-12 真机 run 1 即如此，只有 commit/z1/z2 有效）。真机最终
PASS 的读数来自拆成单窗的临时场景（b 取消恢复 / c 中文接拉丁 / d Chatterfly / e 多行取消，见 change 节点 2）。

## 读法

- 判绿：`ime-undo-z1` 的 doc 是 `abc` 开头（删掉了「是」）、`ime-undo-z2` 的 doc 回到原文——
  两次 ⌘Z 之间 doc 每次都变，没有「按了但文档不变」的空步；`ime-undo-cancel` 与 `ime-undo-multiline` 的 doc 都回到原文、
  `empty: false`（选区非空 = 词恢复而非被删）。
- 判红时看 `trace`：每条 `kind: "tx"` 是一个事务（`user` = userEvent，`undo` = 事务后的撤销栈深度），
  `kind: "ev"` 是 DOM 事件（`inputType` / `data` / `isComposing`）。提交那份里应看到
  `deleteCompositionText` 后 `insertFromComposition` 提交「是」；两次 ⌘Z 的 trace 里每次 `doc: true`（改文档）。
- `ime-undo-multiline` 的 trace 记录多行线性选区取消的**真实原生顺序**：是否先有一条 `userEvent: input` 的
  跨行删除（CM compositionstart observer），还是首拍回读直接替换选区——这是 REVIEW.md #28 要求的下一次原生
  事件序证据（此前无多行线性选区的原生 trace）。
- 证据位置：`<env>/lumir/acceptance/editor-witness/ime-undo-*.jsonl` 与本次 run 的 shots。

## 判据边界（如实声明）

- 拼音 / Esc 由人键入：机器段只判「⌘Z 后文档逐次变化、取消后词恢复」这些**结果**，不读 TSM 内部状态；
  trace 读的是编辑器事务与 DOM 事件，供归因（哪一拍被标成 `.compose` / `.compose.start`）。
- 中文接拉丁（P3）的分组口径写成「与现状相同、以原生 TextEdit 对照为准」，机器只钉文档含「是xyz」、
  不写死「并组为一步」——WebKit 提交后若先来一条纯选区回读就不会并组，写死 SHALL 会撞上做不到的断言。
- Chatterfly（P4）走正常组合路径（与系统拼音同款 compositionstart → insertCompositionText → deleteCompositionText →
  insertFromComposition → compositionend，已由 266g-run2 记录）；Chatterfly 语音整句上屏（insertText）未记录、
  Alex 同意不在本场景覆盖。
- 选区恢复的**精确区间**在合成层（tests/unit/ime-linear-compose.test.ts 断言 anchor/head）与视觉层钉死，
  本场景只钉「文档恢复 + 选区非空」这条结果判据。多行选区的精确区间随真人拖选而定，不在原生层断言。

