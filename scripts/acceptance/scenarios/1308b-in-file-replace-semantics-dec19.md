---
# change add-in-file-replace-dec19（节点 1 已裁决 R1–R4）：真机验收——替换执行语义。
#
# 覆盖：单次替换的「当前匹配 → 下一处」推进；选区不在匹配上直接替换下一处；a → aa 不打转；
# 全部替换覆盖全文档（一次事务）、一次 ⌘Z 逐字节还原且不连带先前编辑、⌘⇧Z 整体重做；
# 替换只改缓冲区（dirty / 磁盘未变 / ⌘S 才落盘 / 撤销回基准 dirty 清除）；
# 替换串按字面插入（$1$&）与大小写开关只替换匹配的一侧。
# 判据以 editorWitness（只读 EditorState，dev-only）的原文 / 选区 / 撤销栈为准。
id: "1308b-in-file-replace-semantics-dec19"
item: 1308
tier: full
title: 文件内替换语义：单次 / 全部替换、单事务撤销重做、dirty-保存链路、字面插入与大小写
fixtures: [replace-probe.md, replace-save.md, replace-case.md, replace-literal.md, replace-loop.md]
open: replace-probe.md
marker: "note one"
steps:
  - name: 装载探针文档并把光标定位到文档头（选区不在匹配上）
    do: clickEditor
  - name: 光标归位文档头（⌘↑ 原生）
    do: keys
    keys: ["cmd+up"]
    expect:
      - label: 文档已装载（三处 note）
        editor: { has: "note one" }
  # ── (b) 单次「替换」：当前匹配 → 下一处，计数重算 ─────────────────────────
  - name: ⌘F 打开搜索面板
    do: key
    key: "cmd+f"
    expect:
      - label: 查找输入框持焦
        ax: { focused: { role: AXTextField, name: "查找" } }
  - name: 查找框键入 note
    do: typeInNode
    target: { role: AXTextField, name: "查找|note" }
    text: "note"
    expect:
      - label: 查询串落地、计数 0/3（选区不在匹配上）
        ax: { has: '/AXTextField = "note" /' }
      - label: 计数 0/3
        ax: { has: "0/3" }
  - name: 查找框 Enter 把选区停在第一处匹配
    do: key
    key: enter
    expect:
      - label: 计数前进到 1/3
        ax: { has: "1/3" }
  - name: 替换框键入 memo
    do: typeInNode
    target: { role: AXTextField, name: "替换为|memo" }
    text: "memo"
    expect:
      - label: 替换串落地
        ax: { has: '/AXTextField = "memo" /' }
  - name: 替换框 Enter 执行单次「替换」（当前匹配 = 第一处 note）
    do: key
    key: enter
    expect:
      - label: 计数按新文档重算为 1/2（选区移动到第二处 note）
        ax: { has: "1/2" }
  - name: 见证一次替换后的文档与选区（只改第一处、选区到第二处）
    do: editorWitness
    witness: { tag: "b-single-1", declaredRoute: "press_key" }
    expect:
      - label: "第一处变为 memo、选区移到第二处 note（from=9,to=13）"
        file: { path: "env:acceptance/editor-witness/b-single-1.jsonl", jsonl: { doc: "memo one\nnote two\nnote three\n", from: 9, to: 13, empty: false } }
  - name: 替换框再按 Enter：只改第二处（当前匹配），选区推进到第三处
    do: key
    key: enter
    expect:
      - label: 计数变为 1/1
        ax: { has: "1/1" }
  - name: 见证第二次替换（只改第二处）
    do: editorWitness
    witness: { tag: "b-single-2", declaredRoute: "press_key" }
    expect:
      - label: "文档 memo one / memo two / note three，选区 from=18,to=22"
        file: { path: "env:acceptance/editor-witness/b-single-2.jsonl", jsonl: { doc: "memo one\nmemo two\nnote three\n", from: 18, to: 22 } }
  - name: Esc 关闭搜索面板
    do: key
    key: escape
    expect:
      - label: 焦点回到编辑器
        ax: { focused: "AXTextArea" }

  # ── (c)(d) 全部替换：单事务 / 单撤销 / 不连带先前编辑 / dirty 与保存链路 ────
  - name: 打开 replace-save.md，记下磁盘基线
    do: open
    file: replace-save.md
    marker: "old one"
  - name: 记录磁盘基线（之后 ⌘S 前必须逐字节 + mtime 不变）
    do: record
    as: save-before
    file: replace-save.md
  - name: 建立编辑器焦点并在文档头做一次普通编辑（PRE ）
    do: clickEditor
  - name: 光标归位文档头
    do: keys
    keys: ["cmd+up"]
  - name: 普通编辑：在文档头键入 PRE （这之后的 ⌘Z 不能连带撤销它）
    do: type
    text: "PRE "
    expect:
      - label: 普通编辑落地
        editor: { has: "PRE old one" }
  - name: ⌘F 打开搜索面板
    do: key
    key: "cmd+f"
  - name: 查找框键入 old
    do: typeInNode
    target: { role: AXTextField, name: "查找|old" }
    text: "old"
    expect:
      - label: 查询串落地、计数 0/3
        ax: { has: "0/3" }
  - name: 替换框键入 new
    do: typeInNode
    target: { role: AXTextField, name: "替换为|new" }
    text: "new"
  - name: 点「全部替换」：一次事务改全文档 3 处
    do: click
    target: { role: AXButton, name: "^全部替换$" }
    expect:
      - label: 面板仍在、计数 0/0（无匹配）
        ax: { has: "0/0" }
      - label: 文档变 dirty（标签出现未保存标记）
        ax: { has: "replace-save.md（未保存）" }
  - name: 见证全部替换后的缓冲区（一次事务；文档已是 new 三处）
    do: editorWitness
    witness: { tag: "save-all-replaced", declaredRoute: "press_key" }
    expect:
      - label: "缓冲区逐字节为 PRE new one / new two / new three"
        file: { path: "env:acceptance/editor-witness/save-all-replaced.jsonl", jsonl: { doc: "PRE new one\nnew two\nnew three\n" } }
  - name: 全部替换 MUST NOT 直接写盘（磁盘逐字节 + mtime 仍是基线）
    do: settle
    expect:
      - label: 磁盘文件仍是替换前内容
        file: { path: replace-save.md, unchangedSince: save-before, mtimeUnchangedSince: save-before }
  - name: Esc 关闭面板，焦点回编辑器
    do: key
    key: escape
    expect:
      - label: 焦点在编辑器
        ax: { focused: "AXTextArea" }
  - name: 一次 ⌘Z：全部替换整体回退、先前编辑 PRE 仍在（PRE 不是保存基准，dirty 保持）
    do: key
    key: "cmd+z"
  - name: 等撤销后的 doc 收敛（PRE 仍在）
    do: waitFor
    waitFor:
      has: ["PRE old one"]
      not: ["PRE new one"]
    timeoutMs: 15000
    expect:
      - label: 文档回到替换前（old 三处逐字节恢复）
        editor: { has: "PRE old one" }
      - label: 之前那次普通编辑 PRE 仍在（未被连带撤销）
        editor: { has: "PRE " }
      - label: 此时仍有 PRE 这次未保存编辑，dirty 应保持（回归的保存基准还未到）
        ax: { has: "replace-save.md（未保存）" }
  - name: 见证撤销后文档与先前编辑都在（逐字节）
    do: editorWitness
    witness: { tag: "save-after-undo", declaredRoute: "press_key" }
    expect:
      - label: "撤销后的缓冲区 = PRE old one / old two / old three"
        file: { path: "env:acceptance/editor-witness/save-after-undo.jsonl", jsonl: { doc: "PRE old one\nold two\nold three\n" } }
  - name: 一次 ⌘⇧Z：重做整体恢复同一批替换（不逐处重放）
    do: key
    key: "cmd+shift+z"
  - name: 等重做结果收敛
    do: waitFor
    waitFor:
      has: ["PRE new one"]
    timeoutMs: 15000
    expect:
      - label: 重做后重新 dirty
        ax: { has: "replace-save.md（未保存）" }
  - name: 见证重做后的文档
    do: editorWitness
    witness: { tag: "save-after-redo", declaredRoute: "press_key" }
    expect:
      - label: "重做后的缓冲区 = PRE new one / new two / new three"
        file: { path: "env:acceptance/editor-witness/save-after-redo.jsonl", jsonl: { doc: "PRE new one\nnew two\nnew three\n" } }
  - name: 两次 ⌘Z：先撤销全部替换，再撤销 PRE 编辑，回到保存基准（dirty 清除）
    do: keys
    keys: ["cmd+z", "cmd+z"]
  - name: 等 doc 回到保存基准且 dirty 清除
    do: waitFor
    waitFor:
      has: ["old one"]
      not: ["PRE old one", "replace-save.md（未保存）"]
    timeoutMs: 15000
    expect:
      - label: 文档逐字节回到打开时的保存基准
        editor: { has: "old one" }
      - label: 先前编辑 PRE 已被第二次撤销（PRE old one 不在）
        editor: { not: "PRE old one" }
      - label: 撤销回保存基准后 dirty 清除
        ax: { not: "replace-save.md（未保存）" }
  - name: 见证撤销回基准后的文档
    do: editorWitness
    witness: { tag: "save-after-undo-baseline", declaredRoute: "press_key" }
    expect:
      - label: "缓冲区 = old one / old two / old three"
        file: { path: "env:acceptance/editor-witness/save-after-undo-baseline.jsonl", jsonl: { doc: "old one\nold two\nold three\n" } }
  - name: 两次 ⌘⇧Z：回到替换后的状态（PRE 编辑 + 全部替换）
    do: keys
    keys: ["cmd+shift+z", "cmd+shift+z"]
  - name: 等回到替换后的状态
    do: waitFor
    waitFor:
      has: ["PRE new one"]
    timeoutMs: 15000
    expect:
      - label: 回到替换后状态后重新 dirty
        ax: { has: "replace-save.md（未保存）" }
  - name: ⌘S 才经既有保存链路落盘
    do: key
    key: "cmd+s"
  - name: 等磁盘落盘为替换后的内容
    do: waitForFile
    waitForFile: { path: replace-save.md, exact: "PRE new one\nnew two\nnew three\n" }
    timeoutMs: 15000
    expect:
      - label: 磁盘逐字节等于替换后的文档
        file: { path: replace-save.md, exact: "PRE new one\nnew two\nnew three\n" }
  - name: 保存后 dirty 清除
    do: waitFor
    waitFor: { not: ["replace-save.md（未保存）"] }
    timeoutMs: 15000
    expect:
      - label: 保存后不再显示未保存
        ax: { not: "replace-save.md（未保存）" }

  # ── (f) 大小写开关共用 / 字面插入 / a → aa 不打转 ─────────────────────────
  - name: 打开大小写探针文档
    do: open
    file: replace-case.md
    marker: "Note note"
  - name: ⌘F 打开面板并键入查询 note
    do: key
    key: "cmd+f"
  - name: 查找框键入 note（同标签切文件后查询串沿用旧值，先全选替换）
    do: typeInNode
    target: { role: AXTextField, name: "查找|old|note" }
    text: "note"
    replace: true
    expect:
      - label: 大小写关闭时 Note 与 note 都匹配（0/2）
        ax: { has: "0/2" }
  - name: 打开区分大小写开关
    do: click
    target: { role: AXCheckBox, name: "^区分大小写$" }
    expect:
      - label: 大小写开启后只剩 note 一处（0/1）
        ax: { has: "0/1" }
  - name: 替换框键入 X（旧替换串 new 先全选替换）
    do: typeInNode
    target: { role: AXTextField, name: "替换为|new|X" }
    text: "X"
    replace: true
  - name: 全部替换：开着大小写只改 note，Note 原样保留
    do: click
    target: { role: AXButton, name: "^全部替换$" }
  - name: 见证大小写一侧被替换
    do: editorWitness
    witness: { tag: "case-replaced", declaredRoute: "press_key" }
    expect:
      - label: "文档为 Note X（Note 未改）"
        file: { path: "env:acceptance/editor-witness/case-replaced.jsonl", jsonl: { doc: "Note X\n" } }
  - name: Esc 关闭面板
    do: key
    key: escape
  - name: 打开字面插入探针文档 replace-literal.md
    do: open
    file: replace-literal.md
    marker: "a a a"
  - name: ⌘F 打开面板并输入查询 a / 替换串 $1$&
    do: key
    key: "cmd+f"
  - name: 查找框键入 a（旧查询串 note 先全选替换）
    do: typeInNode
    target: { role: AXTextField, name: "查找|note|a" }
    text: "a"
    replace: true
  - name: 替换框键入 $1$&（旧替换串 X 先全选替换）
    do: typeInNode
    target: { role: AXTextField, name: '替换为|X|\$1\$&' }
    text: "$1$&"
    replace: true
  - name: 全部替换：$1$& 必须按字面插入
    do: click
    target: { role: AXButton, name: "^全部替换$" }
  - name: 见证字面插入（不被展开为捕获引用或整个匹配）
    do: editorWitness
    witness: { tag: "literal-replaced", declaredRoute: "press_key" }
    expect:
      - label: "文档逐字节为 $1$& $1$& $1$&（字面）"
        file: { path: "env:acceptance/editor-witness/literal-replaced.jsonl", jsonl: { doc: "$1$& $1$& $1$&\n" } }
  - name: Esc 关闭面板
    do: key
    key: escape
  - name: 打开 a → aa 探针文档 replace-loop.md
    do: open
    file: replace-loop.md
    marker: "a a a"
  - name: ⌘F 打开面板，查询 a、替换串 aa
    do: key
    key: "cmd+f"
  - name: 查找框键入 a（同标签切文件后查询串沿用 a，全选替换为同一个值）
    do: typeInNode
    target: { role: AXTextField, name: "查找|a" }
    text: "a"
    replace: true
  - name: 查找框 Enter 停到第一处 a（1/3）
    do: key
    key: enter
  - name: 替换框键入 aa（旧替换串 $1$& 先全选替换）
    do: typeInNode
    target: { role: AXTextField, name: '替换为|\$1\$&|aa' }
    text: "aa"
    replace: true
  - name: 替换框 Enter 单次替换当前匹配
    do: key
    key: enter
  - name: 见证 a → aa：下一处取自插入文本末尾之后，不会命中刚插入的 a
    do: editorWitness
    witness: { tag: "loop-first", declaredRoute: "press_key" }
    expect:
      - label: "文档 aa a a，选区 from=3,to=4（不是刚插入的 0 或 1）"
        file: { path: "env:acceptance/editor-witness/loop-first.jsonl", jsonl: { doc: "aa a a\n", from: 3, to: 4 } }
  - name: 再按一次 Enter 推进到原始第二处 a 之后
    do: key
    key: enter
  - name: 见证第二次推进
    do: editorWitness
    witness: { tag: "loop-second", declaredRoute: "press_key" }
    expect:
      - label: "文档 aa aa a，选区 from=6,to=7"
        file: { path: "env:acceptance/editor-witness/loop-second.jsonl", jsonl: { doc: "aa aa a\n", from: 6, to: 7 } }
  - name: 收尾 Esc
    do: key
    key: escape
---

覆盖边界（如实登记）：
- `editorWitness` 是 dev-only 只读探针（读 EditorView.state 的 doc / 选区 / 撤销栈深度），不 dispatch、
  不改变文档；本场景的「单事务」以一次 ⌘Z 的整体还原 / 重做与 undo_depth 读数作真机证据（纯算定的
  逐条单测在 tests/unit/search-replace.test.ts）。
- 场景未覆盖 >1000 处全量替换（由单测 1200 处覆盖，真机 fixture 不做巨型文档）；高亮与计数的
  视觉层由视觉场景搜索面板与 1308 的 AX 计数覆盖。
- `dirty` 的可见标记读 AX 的「（未保存）」——带文件名的 tab 文案 `replace-save.md（未保存）`（replace-probe.md 的 tab 在单次替换后故意仍 dirty，不用全局 `（未保存）` 以免串台）；磁盘落盘以 file.exact + waitForFile 判。