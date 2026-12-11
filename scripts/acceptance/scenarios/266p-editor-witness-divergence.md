---
# 266p — 视图 / 源码发散的判别探针（场景 266 的 W1/W2 复现 ×3）
#
# 目的：一次真机 run 内判别「AX 显示新文本、⌘S 写旧内容、dirty 标记缺席」的三类根因——
#   (a) 编辑从未进 CM 状态（WebKit 原生插入绕过 CM，纯 DOM 变更）；
#   (b) 编辑进了 CM 但未标 dirty / 保存写旧内容（save/dirty 缺陷）；
#   (c) 输入没被投递成真键盘事件（driver/environment）。
# 判据 = 每步编辑后分别断言 AX 值（editor.has/not）、CM doc（editorWitness 只读桥）、
# dirty 标记（ax.has/not（未保存））、⌘S 磁盘（file.exact）——FAIL 形态即自分类：
#   [AX] 红 ⇒ (c)；[AX] 绿 + [CM doc] 红 ⇒ (a)；[AX][CM doc] 绿 + [dirty] 红 ⇒ (b1)；
#   [磁盘] 判据先 waitForFile 等 changedSince（保存前 record 的基线）落盘、等到之后才逐字比——
#   「写入只是晚于读盘」不再被误判为 (b2)；waitForFile 超时或等到了却不匹配，才是
#   (b2)「保存写旧内容」。[AX][CM doc][dirty] 绿 + [磁盘] 红 ⇒ (b2)。
#
# editorWitness 是 dev-only 只读探针（LUMIR_ACCEPTANCE_PORT + LUMIR_ACCEPTANCE_EDITOR_WITNESS=1
# + apply:serve；release dist 零标识），只读 CM view.state.doc 全文 + 选区 + declaredRoute
#（场景声明的输入通道标签，未经运行期对账）；不 dispatch、不改选区、不改文档、不改焦点。
id: "266p-editor-witness-divergence"
item: 266
tier: full
title: 视图/源码发散判别探针——表格单字符 cell 删除与跨 cell 键入替换 ×3：AX 值 / CM doc / dirty / ⌘S 磁盘四路分断言
fixtures: [table-fullscreen.md]
open: table-fullscreen.md
marker: "表格全屏场景"
steps:
  # ---------------------------------------------------------------------------
  # 迭代 1 重置：vaultWrite + restart 把内存与磁盘都回到最小现场。
  # ---------------------------------------------------------------------------
  - name: 迭代1 重置为最小表格现场（vaultWrite 从外部写，随后 restart 重载）
    do: vaultWrite
    file: table-fullscreen.md
    content: "| a | b |\n| --- | --- |\n| c | d |\n"

  - name: 迭代1 重启并等文档重载
    do: restart
    expect:
      - label: "重启未留下 dirty 守卫"
        ax: { not: "（未保存）" }

  - name: 迭代1 起点：文档已重载、焦点在编辑器正文
    do: focusWindow
    retries: 4
    click: true
    expect:
      - label: "数据行 cell 文本在场"
        editor: { has: "c" }
      - label: "表格以 grid 渲染"
        editor: { not: "| a | b |" }
      - label: "焦点在编辑器正文"
        ax: { focused: "AXTextArea" }

  - name: 迭代1 记录文档基线
    do: record
    file: table-fullscreen.md
    as: 文档基线1
  - name: 迭代1 截取表格现场
    do: settle
    expect:
      - shot: 01-迭代1-最小表格现场


  # ---------------------------------------------------------------------------
  # 迭代 1 W1：单字符 cell 删除（M842 WebKit 破坏形状）。Backspace 走 press_key 通道。
  # ---------------------------------------------------------------------------
  - name: 迭代1 W1 双击数据 cell 的单字符 c（word selection）
    do: doubleClick
    target: { x: 384, y: 202 }
    settleMs: 300

  - name: 迭代1 W1 Backspace 删除选区（driver press_key 通道）
    do: key
    key: "backspace"
    gapMs: 300
    expect:
      - label: "[AX] 邻接 cell 保留（未被渲染回写吞掉空格）"
        editor: { has: "d" }
      - label: "[AX] 被删字符不在场"
        editor: { not: "c" }
      - label: "[dirty] 未保存标记上屏（dirty 已被置位）"
        ax: { has: "（未保存）" }

  - name: 迭代1 W1 见证 CM doc（只读桥，declaredRoute=press_key）
    do: editorWitness
    witness: { tag: "w1-delete-r1", declaredRoute: "press_key" }
    expect:
      - label: "[CM doc] 删除已进 CM 状态（33 字符；红 = (a) DOM-only 残留）"
        file: { path: "env:acceptance/editor-witness/w1-delete-r1.jsonl", jsonl: { doc: "| a | b |\n| --- | --- |\n|  | d |\n" } }
      - label: "[未落盘] 只有 ⌘S 写盘"
        file: { path: table-fullscreen.md, unchangedSince: 文档基线1, mtimeUnchangedSince: 文档基线1 }

  - name: 迭代1 W1 ⌘S 落盘
    do: key
    key: "cmd+s"
    gapMs: 400

  - name: 迭代1 W1 等待新内容落盘并逐字核对（changedSince 轮询，超时红 = (b2) 保存写旧内容）
    do: waitForFile
    waitForFile:
      path: table-fullscreen.md
      changedSince: 文档基线1
    timeoutMs: 8000
    expect:
      - label: "[磁盘] 盘上全文 = 删掉 c 之后的精确结果（33 字符；waitForFile 已确认新内容落盘）"
        file: { path: table-fullscreen.md, exact: "| a | b |\n| --- | --- |\n|  | d |\n", changedSince: 文档基线1 }
      - label: "[dirty] dirty 已收窄（markCleanOf 在 await documentSave 返回后调用，dirty 清除 = 写入完成）"
        ax: { not: "（未保存）" }

  - name: 迭代1 W1 记录保存后基线
    do: record
    file: table-fullscreen.md
    as: 保存基线1

  - name: 迭代1 W1 一次撤销回删除前
    do: key
    key: "cmd+z"
    gapMs: 300
    expect:
      - label: "被删字符回来"
        editor: { has: "c" }
      - label: "零额外写盘"
        file: { path: table-fullscreen.md, unchangedSince: 保存基线1, mtimeUnchangedSince: 保存基线1 }

  # ---------------------------------------------------------------------------
  # 迭代 1 W2：跨 cell 选区键入替换（M855）。⇧→×3 与 shift+q 走 cgevent 真键盘事件。
  # ---------------------------------------------------------------------------
  - name: 迭代1 W2 双击数据 cell 的单字符 c（word selection，锚点 26）
    do: doubleClick
    target: { x: 384, y: 202 }
    settleMs: 300

  - name: 迭代1 W2 ⇧→ 三次：第一次即越过隐藏管道符成 c、d 两格 cell 矩形，后两次在行末格不动（ADR 0009）（cgevent 通道）
    do: keys
    keys: ["shift+right", "shift+right", "shift+right"]
    channel: cgevent
    gapMs: 200

  - name: 迭代1 W2 键入 Q 替换选区（cgevent 真键盘事件通道）
    do: key
    key: "shift+q"
    channel: cgevent
    gapMs: 300
    expect:
      - label: "[AX] 替换已落地（数据行只剩 Q）"
        editor: { has: "Q" }
      - label: "[AX] 被替换的 c 不在场"
        editor: { not: "c" }
      - label: "[AX] 被替换的 d 不在场"
        editor: { not: "d" }
      - label: "[dirty] 未保存标记上屏"
        ax: { has: "（未保存）" }

  - name: 迭代1 W2 见证 CM doc（只读桥，declaredRoute=cgevent）
    do: editorWitness
    witness: { tag: "w2-type-r1", declaredRoute: "cgevent" }
    expect:
      - label: "[CM doc] 替换已进 CM 状态（30 字符；红 = (a) DOM-only 残留）"
        file: { path: "env:acceptance/editor-witness/w2-type-r1.jsonl", jsonl: { doc: "| a | b |\n| --- | --- |\n| Q |  |\n" } }
      - label: "[未落盘] 只有 ⌘S 写盘"
        file: { path: table-fullscreen.md, unchangedSince: 保存基线1, mtimeUnchangedSince: 保存基线1 }

  - name: 迭代1 W2 ⌘S 落盘
    do: key
    key: "cmd+s"
    gapMs: 400

  - name: 迭代1 W2 等待新内容落盘并逐字核对（changedSince 轮询，超时红 = (b2) 保存写旧内容）
    do: waitForFile
    waitForFile:
      path: table-fullscreen.md
      changedSince: 保存基线1
    timeoutMs: 8000
    expect:
      - label: "[磁盘] 盘上全文 = 选区被 Q 精确替换（30 字符；waitForFile 已确认新内容落盘）"
        file: { path: table-fullscreen.md, exact: "| a | b |\n| --- | --- |\n| Q |  |\n", changedSince: 保存基线1 }
      - label: "[dirty] dirty 已收窄（markCleanOf 在 await documentSave 返回后调用，dirty 清除 = 写入完成）"
        ax: { not: "（未保存）" }

  - name: 迭代1 W2 记录替换后基线
    do: record
    file: table-fullscreen.md
    as: 替换基线1

  - name: 迭代1 W2 一次撤销回替换前
    do: key
    key: "cmd+z"
    gapMs: 300
    expect:
      - label: "被替换字符回来"
        editor: { has: "c" }
      - label: "零额外写盘"
        file: { path: table-fullscreen.md, unchangedSince: 替换基线1, mtimeUnchangedSince: 替换基线1 }

  # ---------------------------------------------------------------------------
  # 迭代 2 重置：vaultWrite + restart 把内存与磁盘都回到最小现场。
  # ---------------------------------------------------------------------------
  - name: 迭代2 重置为最小表格现场（vaultWrite 从外部写，随后 restart 重载）
    do: vaultWrite
    file: table-fullscreen.md
    content: "| a | b |\n| --- | --- |\n| c | d |\n"

  - name: 迭代2 重启并等文档重载
    do: restart
    expect:
      - label: "重启未留下 dirty 守卫"
        ax: { not: "（未保存）" }

  - name: 迭代2 起点：文档已重载、焦点在编辑器正文
    do: focusWindow
    retries: 4
    click: true
    expect:
      - label: "数据行 cell 文本在场"
        editor: { has: "c" }
      - label: "表格以 grid 渲染"
        editor: { not: "| a | b |" }
      - label: "焦点在编辑器正文"
        ax: { focused: "AXTextArea" }

  - name: 迭代2 记录文档基线
    do: record
    file: table-fullscreen.md
    as: 文档基线2

  # ---------------------------------------------------------------------------
  # 迭代 2 W1：单字符 cell 删除（M842 WebKit 破坏形状）。Backspace 走 press_key 通道。
  # ---------------------------------------------------------------------------
  - name: 迭代2 W1 双击数据 cell 的单字符 c（word selection）
    do: doubleClick
    target: { x: 384, y: 202 }
    settleMs: 300

  - name: 迭代2 W1 Backspace 删除选区（driver press_key 通道）
    do: key
    key: "backspace"
    gapMs: 300
    expect:
      - label: "[AX] 邻接 cell 保留（未被渲染回写吞掉空格）"
        editor: { has: "d" }
      - label: "[AX] 被删字符不在场"
        editor: { not: "c" }
      - label: "[dirty] 未保存标记上屏（dirty 已被置位）"
        ax: { has: "（未保存）" }

  - name: 迭代2 W1 见证 CM doc（只读桥，declaredRoute=press_key）
    do: editorWitness
    witness: { tag: "w1-delete-r2", declaredRoute: "press_key" }
    expect:
      - label: "[CM doc] 删除已进 CM 状态（33 字符；红 = (a) DOM-only 残留）"
        file: { path: "env:acceptance/editor-witness/w1-delete-r2.jsonl", jsonl: { doc: "| a | b |\n| --- | --- |\n|  | d |\n" } }
      - label: "[未落盘] 只有 ⌘S 写盘"
        file: { path: table-fullscreen.md, unchangedSince: 文档基线2, mtimeUnchangedSince: 文档基线2 }

  - name: 迭代2 W1 ⌘S 落盘
    do: key
    key: "cmd+s"
    gapMs: 400

  - name: 迭代2 W1 等待新内容落盘并逐字核对（changedSince 轮询，超时红 = (b2) 保存写旧内容）
    do: waitForFile
    waitForFile:
      path: table-fullscreen.md
      changedSince: 文档基线2
    timeoutMs: 8000
    expect:
      - label: "[磁盘] 盘上全文 = 删掉 c 之后的精确结果（33 字符；waitForFile 已确认新内容落盘）"
        file: { path: table-fullscreen.md, exact: "| a | b |\n| --- | --- |\n|  | d |\n", changedSince: 文档基线2 }
      - label: "[dirty] dirty 已收窄（markCleanOf 在 await documentSave 返回后调用，dirty 清除 = 写入完成）"
        ax: { not: "（未保存）" }

  - name: 迭代2 W1 记录保存后基线
    do: record
    file: table-fullscreen.md
    as: 保存基线2

  - name: 迭代2 W1 一次撤销回删除前
    do: key
    key: "cmd+z"
    gapMs: 300
    expect:
      - label: "被删字符回来"
        editor: { has: "c" }
      - label: "零额外写盘"
        file: { path: table-fullscreen.md, unchangedSince: 保存基线2, mtimeUnchangedSince: 保存基线2 }

  # ---------------------------------------------------------------------------
  # 迭代 2 W2：跨 cell 选区键入替换（M855）。⇧→×3 与 shift+q 走 cgevent 真键盘事件。
  # ---------------------------------------------------------------------------
  - name: 迭代2 W2 双击数据 cell 的单字符 c（word selection，锚点 26）
    do: doubleClick
    target: { x: 384, y: 202 }
    settleMs: 300

  - name: 迭代2 W2 ⇧→ 三次：第一次即越过隐藏管道符成 c、d 两格 cell 矩形，后两次在行末格不动（ADR 0009）（cgevent 通道）
    do: keys
    keys: ["shift+right", "shift+right", "shift+right"]
    channel: cgevent
    gapMs: 200

  - name: 迭代2 W2 键入 Q 替换选区（cgevent 真键盘事件通道）
    do: key
    key: "shift+q"
    channel: cgevent
    gapMs: 300
    expect:
      - label: "[AX] 替换已落地（数据行只剩 Q）"
        editor: { has: "Q" }
      - label: "[AX] 被替换的 c 不在场"
        editor: { not: "c" }
      - label: "[AX] 被替换的 d 不在场"
        editor: { not: "d" }
      - label: "[dirty] 未保存标记上屏"
        ax: { has: "（未保存）" }

  - name: 迭代2 W2 见证 CM doc（只读桥，declaredRoute=cgevent）
    do: editorWitness
    witness: { tag: "w2-type-r2", declaredRoute: "cgevent" }
    expect:
      - label: "[CM doc] 替换已进 CM 状态（30 字符；红 = (a) DOM-only 残留）"
        file: { path: "env:acceptance/editor-witness/w2-type-r2.jsonl", jsonl: { doc: "| a | b |\n| --- | --- |\n| Q |  |\n" } }
      - label: "[未落盘] 只有 ⌘S 写盘"
        file: { path: table-fullscreen.md, unchangedSince: 保存基线2, mtimeUnchangedSince: 保存基线2 }

  - name: 迭代2 W2 ⌘S 落盘
    do: key
    key: "cmd+s"
    gapMs: 400

  - name: 迭代2 W2 等待新内容落盘并逐字核对（changedSince 轮询，超时红 = (b2) 保存写旧内容）
    do: waitForFile
    waitForFile:
      path: table-fullscreen.md
      changedSince: 保存基线2
    timeoutMs: 8000
    expect:
      - label: "[磁盘] 盘上全文 = 选区被 Q 精确替换（30 字符；waitForFile 已确认新内容落盘）"
        file: { path: table-fullscreen.md, exact: "| a | b |\n| --- | --- |\n| Q |  |\n", changedSince: 保存基线2 }
      - label: "[dirty] dirty 已收窄（markCleanOf 在 await documentSave 返回后调用，dirty 清除 = 写入完成）"
        ax: { not: "（未保存）" }

  - name: 迭代2 W2 记录替换后基线
    do: record
    file: table-fullscreen.md
    as: 替换基线2

  - name: 迭代2 W2 一次撤销回替换前
    do: key
    key: "cmd+z"
    gapMs: 300
    expect:
      - label: "被替换字符回来"
        editor: { has: "c" }
      - label: "零额外写盘"
        file: { path: table-fullscreen.md, unchangedSince: 替换基线2, mtimeUnchangedSince: 替换基线2 }

  # ---------------------------------------------------------------------------
  # 迭代 3 重置：vaultWrite + restart 把内存与磁盘都回到最小现场。
  # ---------------------------------------------------------------------------
  - name: 迭代3 重置为最小表格现场（vaultWrite 从外部写，随后 restart 重载）
    do: vaultWrite
    file: table-fullscreen.md
    content: "| a | b |\n| --- | --- |\n| c | d |\n"

  - name: 迭代3 重启并等文档重载
    do: restart
    expect:
      - label: "重启未留下 dirty 守卫"
        ax: { not: "（未保存）" }

  - name: 迭代3 起点：文档已重载、焦点在编辑器正文
    do: focusWindow
    retries: 4
    click: true
    expect:
      - label: "数据行 cell 文本在场"
        editor: { has: "c" }
      - label: "表格以 grid 渲染"
        editor: { not: "| a | b |" }
      - label: "焦点在编辑器正文"
        ax: { focused: "AXTextArea" }

  - name: 迭代3 记录文档基线
    do: record
    file: table-fullscreen.md
    as: 文档基线3

  # ---------------------------------------------------------------------------
  # 迭代 3 W1：单字符 cell 删除（M842 WebKit 破坏形状）。Backspace 走 press_key 通道。
  # ---------------------------------------------------------------------------
  - name: 迭代3 W1 双击数据 cell 的单字符 c（word selection）
    do: doubleClick
    target: { x: 384, y: 202 }
    settleMs: 300

  - name: 迭代3 W1 Backspace 删除选区（driver press_key 通道）
    do: key
    key: "backspace"
    gapMs: 300
    expect:
      - label: "[AX] 邻接 cell 保留（未被渲染回写吞掉空格）"
        editor: { has: "d" }
      - label: "[AX] 被删字符不在场"
        editor: { not: "c" }
      - label: "[dirty] 未保存标记上屏（dirty 已被置位）"
        ax: { has: "（未保存）" }

  - name: 迭代3 W1 见证 CM doc（只读桥，declaredRoute=press_key）
    do: editorWitness
    witness: { tag: "w1-delete-r3", declaredRoute: "press_key" }
    expect:
      - label: "[CM doc] 删除已进 CM 状态（33 字符；红 = (a) DOM-only 残留）"
        file: { path: "env:acceptance/editor-witness/w1-delete-r3.jsonl", jsonl: { doc: "| a | b |\n| --- | --- |\n|  | d |\n" } }
      - label: "[未落盘] 只有 ⌘S 写盘"
        file: { path: table-fullscreen.md, unchangedSince: 文档基线3, mtimeUnchangedSince: 文档基线3 }

  - name: 迭代3 W1 ⌘S 落盘
    do: key
    key: "cmd+s"
    gapMs: 400

  - name: 迭代3 W1 等待新内容落盘并逐字核对（changedSince 轮询，超时红 = (b2) 保存写旧内容）
    do: waitForFile
    waitForFile:
      path: table-fullscreen.md
      changedSince: 文档基线3
    timeoutMs: 8000
    expect:
      - label: "[磁盘] 盘上全文 = 删掉 c 之后的精确结果（33 字符；waitForFile 已确认新内容落盘）"
        file: { path: table-fullscreen.md, exact: "| a | b |\n| --- | --- |\n|  | d |\n", changedSince: 文档基线3 }
      - label: "[dirty] dirty 已收窄（markCleanOf 在 await documentSave 返回后调用，dirty 清除 = 写入完成）"
        ax: { not: "（未保存）" }

  - name: 迭代3 W1 记录保存后基线
    do: record
    file: table-fullscreen.md
    as: 保存基线3

  - name: 迭代3 W1 一次撤销回删除前
    do: key
    key: "cmd+z"
    gapMs: 300
    expect:
      - label: "被删字符回来"
        editor: { has: "c" }
      - label: "零额外写盘"
        file: { path: table-fullscreen.md, unchangedSince: 保存基线3, mtimeUnchangedSince: 保存基线3 }

  # ---------------------------------------------------------------------------
  # 迭代 3 W2：跨 cell 选区键入替换（M855）。⇧→×3 与 shift+q 走 cgevent 真键盘事件。
  # ---------------------------------------------------------------------------
  - name: 迭代3 W2 双击数据 cell 的单字符 c（word selection，锚点 26）
    do: doubleClick
    target: { x: 384, y: 202 }
    settleMs: 300

  - name: 迭代3 W2 ⇧→ 三次：第一次即越过隐藏管道符成 c、d 两格 cell 矩形，后两次在行末格不动（ADR 0009）（cgevent 通道）
    do: keys
    keys: ["shift+right", "shift+right", "shift+right"]
    channel: cgevent
    gapMs: 200

  - name: 迭代3 W2 键入 Q 替换选区（cgevent 真键盘事件通道）
    do: key
    key: "shift+q"
    channel: cgevent
    gapMs: 300
    expect:
      - label: "[AX] 替换已落地（数据行只剩 Q）"
        editor: { has: "Q" }
      - label: "[AX] 被替换的 c 不在场"
        editor: { not: "c" }
      - label: "[AX] 被替换的 d 不在场"
        editor: { not: "d" }
      - label: "[dirty] 未保存标记上屏"
        ax: { has: "（未保存）" }

  - name: 迭代3 W2 见证 CM doc（只读桥，declaredRoute=cgevent）
    do: editorWitness
    witness: { tag: "w2-type-r3", declaredRoute: "cgevent" }
    expect:
      - label: "[CM doc] 替换已进 CM 状态（30 字符；红 = (a) DOM-only 残留）"
        file: { path: "env:acceptance/editor-witness/w2-type-r3.jsonl", jsonl: { doc: "| a | b |\n| --- | --- |\n| Q |  |\n" } }
      - label: "[未落盘] 只有 ⌘S 写盘"
        file: { path: table-fullscreen.md, unchangedSince: 保存基线3, mtimeUnchangedSince: 保存基线3 }

  - name: 迭代3 W2 ⌘S 落盘
    do: key
    key: "cmd+s"
    gapMs: 400

  - name: 迭代3 W2 等待新内容落盘并逐字核对（changedSince 轮询，超时红 = (b2) 保存写旧内容）
    do: waitForFile
    waitForFile:
      path: table-fullscreen.md
      changedSince: 保存基线3
    timeoutMs: 8000
    expect:
      - label: "[磁盘] 盘上全文 = 选区被 Q 精确替换（30 字符；waitForFile 已确认新内容落盘）"
        file: { path: table-fullscreen.md, exact: "| a | b |\n| --- | --- |\n| Q |  |\n", changedSince: 保存基线3 }
      - label: "[dirty] dirty 已收窄（markCleanOf 在 await documentSave 返回后调用，dirty 清除 = 写入完成）"
        ax: { not: "（未保存）" }

  - name: 迭代3 W2 记录替换后基线
    do: record
    file: table-fullscreen.md
    as: 替换基线3

  - name: 迭代3 W2 一次撤销回替换前
    do: key
    key: "cmd+z"
    gapMs: 300
    expect:
      - label: "被替换字符回来"
        editor: { has: "c" }
      - label: "零额外写盘"
        file: { path: table-fullscreen.md, unchangedSince: 替换基线3, mtimeUnchangedSince: 替换基线3 }

---

# 266p — 视图 / 源码发散的判别探针（场景 266 的 W1/W2 复现 ×3）

本场景只放场景 266 的两条 witness（删除 / 键入替换），连跑三遍，并在**每步编辑后**插入一个
`editorWitness` 只读桥读数 + 四路分断言（AX 值 / CM doc / dirty 标记 / ⌘S 磁盘）。三遍让「偶发」
在同一 run 内暴露；每路的 label 前缀（`[AX]` / `[CM doc]` / `[dirty]` / `[磁盘]`）让 FAIL 形态
自己分类（见头注释的分类表）。

## 输入通道登记（declaredRoute 是声明标签，非运行期对账）

- W1 Backspace：`do: key` 不写 `channel` ⇒ driver `press_key`（named control key）；witness declaredRoute=`press_key`。
- W2 ⇧→×3 与 `shift+q`：`channel: cgevent` ⇒ 真键盘事件（keycode+flags）；witness declaredRoute=`cgevent`。
  `type_text`（`do: type`）本场景不用，但 editorWitness 的 declaredRoute 闭集合含它，供其它复现登记。
  declaredRoute 是**场景作者声明**的标签，`--check` 只校验闭集合、不跟上一编辑步的 channel 对账。

## 为什么 [磁盘] 判据先 waitForFile 等 changedSince

⌘S 保存链是异步 IPC（`documentSave`），写入落盘时刻不受场景控制；`file` 断言是单次读数、无轮询。
r1 真机里 12 次 ⌘S 读盘有 4 次「盘上仍是上一版内容」，而紧接的 `record` 基线哈希证明写入字节正确——
只是写入晚于那一次读盘。故每处 ⌘S 步不直接读盘；`[dirty] dirty 已收窄`（`markCleanOf` 在
`await documentSave` 返回后调用）与磁盘断言一起放进随后 `waitForFile` 步的 expect（磁盘断言在前），
等待本身用保存前 `record` 的基线判 **changedSince**（W1 `文档基线N`、W2 `保存基线N`），等到盘上
字节真的离开旧版后再逐字 + `exact`。这样超时红才是真 (b2)「保存写旧内容」，写入晚到不再被误判。

## 为什么用只读桥而不是 DOM 猜测

⌘S 保存链读的是 `session.state.doc.toString()`（`save-controller.ts`），dirty 由 CM 更新监听
（`updateDirty(state.doc.toString() !== cleanDoc)`）置位并驱动标签「（未保存）」标记。所以「视图 /
源码发散」的判别点就是：CM doc 是否已变（vs AX 渲染视图），dirty 标记是否上屏，⌘S 是否写新内容。
editorWitness 只读 `view.state.doc` 全文——不是读 DOM，不 dispatch、不改选区、不改文档、不改焦点。

## 判据边界（如实声明）

- AX 是渲染后文本（表格在 AX 里是 grid），不是 raw doc oracle：逐字节终态仍落 `file.exact` 与
  `editorWitness` 的 `doc` 全文；`editor.has/not` 只做「视图是否已变」的锚点。
- dirty 标记是可观察形态（标签「（未保存）」）；内部 `session.dirty` 布尔需产品侧 DEV 门控全局才能
  直读，本探针零产品代码、不读它——(b1)「CM 已变但 dirty 未标」与 (b2)「dirty 已标但保存写旧」
  由「[CM doc] 绿 + [dirty] 红」vs「[CM doc][dirty] 绿 + [磁盘] 红」区分。
- 坐标 `{x:384,y:202}` 由场景 266 的 shots/01 标定（1200×800 窗口、`c` 字形中心）；改 fixture /
  字号 / 栏宽后必须重标（与场景 228 / 233 / 266 同一纪律）。三遍同窗口同 fixture，坐标复用。
- editorWitness 只在 dev flavour + 验收实例可用（Vite dev server 注入）；bundle 实例直接
  `InfraError`、本次读数记 INVALID、不用于判产品缺陷（与 layoutProbe 同一纪律）。
