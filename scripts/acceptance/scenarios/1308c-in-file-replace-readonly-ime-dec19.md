---
# change add-in-file-replace-dec19：真机验收——替换框的 IME 准入（合成序列）+ 只读防线。
#
# IME：native-input 合成序列（isTrusted:false）证明真实 WKWebView 里的产品 JS 路径；
#      它不是原生 TSM / 候选窗 / marked text 的复验（归 156 / 262 人工矩阵）。
# 只读：vault 外只读标签（seed.envFiles 放在隔离 env 下的外部文件，经 ⌘P 打开）——
#      查找 / 导航照常，两个替换按钮 disabled；绕过按钮禁用态的程序化 keydown
#      （imeDrive native-input，isTrusted:false）也 MUST NOT 改文档、dirty 与撤销栈。
id: "1308c-in-file-replace-readonly-ime-dec19"
item: 1308
tier: full
title: 文件内替换：只读防线（vault 外只读）与替换框 IME 合成序列
fixtures: [replace-probe.md]
seed:
  envFiles:
    - path: replace-readonly.md
      from: "$fixtures/replace-readonly.md"
open: replace-probe.md
marker: "note one"
steps:
  # ── (g) 替换框 IME：组合期 / 确认拍 Enter 不替换、不消费；普通 Enter 替换 ──
  - name: 光标归位文档头，⌘F 打开搜索面板
    do: clickEditor
  - name: 光标归位文档头（⌘↑ 原生）
    do: keys
    keys: ["cmd+up"]
  - name: ⌘F 打开搜索面板
    do: key
    key: "cmd+f"
  - name: 查找框键入 note
    do: typeInNode
    target: { role: AXTextField, name: "查找|note" }
    text: "note"
    expect:
      - label: 查询串落地、计数 0/3
        ax: { has: "0/3" }
  - name: 替换框键入 memo
    do: typeInNode
    target: { role: AXTextField, name: "替换为|memo" }
    text: "memo"
    expect:
      - label: 替换串落地、替换框持焦
        ax: { focused: { role: AXTextField, name: "memo" } }
  - name: 序列①（替换框）：组合期 Enter（isComposing=true / keyCode=229）
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-replace-input", sequence: composing-229 }
    expect:
      - label: 不替换、不消费、替换串与计数保留、焦点仍在替换框
        file:
          path: "env:acceptance/ime/native-input-composing-229.jsonl"
          jsonl: { run_tag: "$runTag", sequence: composing-229, prevented: false, element_present_after: true, focused_after: true, value_after: "memo", search_count: "0/3" }
  - name: 序列②（替换框）：组合期确认拍（isComposing=false / keyCode=229）
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-replace-input", sequence: resolved-229 }
    expect:
      - label: 不替换、不消费、替换串与计数保留、焦点仍在替换框
        file:
          path: "env:acceptance/ime/native-input-resolved-229.jsonl"
          jsonl: { run_tag: "$runTag", sequence: resolved-229, prevented: false, element_present_after: true, focused_after: true, value_after: "memo", search_count: "0/3" }
  - name: 序列③（替换框）：compositionend 后的普通 Enter（WebKit end-first）
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-replace-input", sequence: end-first }
    expect:
      - label: 确认窗内的确认拍不替换、不消费、替换串与计数保留、焦点仍在替换框
        file:
          path: "env:acceptance/ime/native-input-end-first.jsonl"
          jsonl: { run_tag: "$runTag", sequence: end-first, prevented: false, element_present_after: true, focused_after: true, value_after: "memo", search_count: "0/3" }
  - name: 见证三次序列后文档与查询 / 替换串逐字保留
    do: editorWitness
    witness: { tag: "ime-before-enter", declaredRoute: "press_key" }
    expect:
      - label: "文档仍是 note one / note two / note three"
        file: { path: "env:acceptance/editor-witness/ime-before-enter.jsonl", jsonl: { doc: "note one\nnote two\nnote three\n" } }
  - name: 普通 Enter（正向对照）：触发一次替换，焦点留在替换框
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-replace-input", sequence: plain-enter }
    expect:
      - label: 普通 Enter 由应用接管且触发替换（计数 0/3 → 1/2）
        file:
          path: "env:acceptance/ime/native-input-plain-enter.jsonl"
          jsonl: { run_tag: "$runTag", sequence: plain-enter, prevented: true, element_present_after: true, focused_after: true, value_after: "memo", search_count: "1/2" }
  - name: 见证普通 Enter 真的替换了第一处（文档与选区）
    do: editorWitness
    witness: { tag: "ime-after-enter", declaredRoute: "press_key" }
    expect:
      - label: "文档变为 memo one / note two / note three，选区 from=9,to=13"
        file: { path: "env:acceptance/editor-witness/ime-after-enter.jsonl", jsonl: { doc: "memo one\nnote two\nnote three\n", from: 9, to: 13 } }
  - name: Esc 关闭面板
    do: key
    key: escape
    expect:
      - label: 焦点回到编辑器
        ax: { focused: "AXTextArea" }

  - name: 撤销 IME 段那次替换，让 replace-probe.md 回到 clean 基线（避免它的「（未保存）」污染只读断言）
    do: key
    key: "cmd+z"
  - name: 等 replace-probe.md 的未保存标记消失
    do: waitFor
    waitFor:
      not: ["（未保存）"]
    timeoutMs: 10000
    expect:
      - label: 文档回到原始基线
        editor: { has: "note one" }
      - label: 回到 clean 后不再有未保存标记
        ax: { not: "（未保存）" }
  # ── (e) vault 外只读标签：查找照常、替换按钮 disabled、动作入口早退 ──────────
  - name: ⌘P 打开 Quick Open，准备打开 vault 外的只读文件（隔离 env 下的外部路径）
    do: keys
    keys: ["cmd+p"]
    expect:
      - label: Quick Open 输入框在场
        ax: { has: "按路径快速打开文件" }
  - name: 键入 vault 外的绝对路径 $env/replace-readonly.md
    do: typeInNode
    target: { role: AXComboBox, name: "按路径快速打开文件" }
    text: "$env/replace-readonly.md"
  - name: Enter 以 vault 外只读方式打开
    do: key
    key: enter
  - name: 等 vault 外文件装载并确认只读
    do: waitFor
    waitFor:
      has: ["note one note two"]
    timeoutMs: 15000
    expect:
      - label: modeline 出现只读段（vault 外 · 只读）
        ax: { has: "vault 外 · 只读" }
  - name: 记录 vault 外文件的磁盘基线（只读替换 MUST NOT 写盘）
    do: record
    as: readonly-file-before
    file: "env:replace-readonly.md"
  - name: ⌘F 打开搜索面板
    do: key
    key: "cmd+f"
    expect:
      - label: 查找输入框持焦
        ax: { focused: { role: AXTextField, name: "查找" } }
  - name: 查找框键入 note（只读时查找照常）
    do: typeInNode
    target: { role: AXTextField, name: "查找|note" }
    text: "note"
    expect:
      - label: 计数 0/2（查找照常）
        ax: { has: "0/2" }
  - name: 替换框键入 X（按钮应为禁用态）
    do: typeInNode
    target: { role: AXTextField, name: "替换为|X" }
    text: "X"
    expect:
      - label: 「替换」按钮为禁用态（AX 带 disabled）
        ax: { has: '/AXButton \(替换\)[^\n]*\(disabled\)/' }
      - label: 「全部替换」按钮为禁用态（AX 带 disabled）
        ax: { has: '/AXButton \(全部替换\)[^\n]*\(disabled\)/' }
      - label: 上一个 / 下一个按钮仍可用（不在 disabled 列表里）
        ax: { not: '/AXButton \(下一个\)[^\n]*\(disabled\)/' }
      - label: 替换串仍可编辑（0/2 计数保留）
        ax: { has: "0/2" }
  - name: 查找框 Enter 导航仍可用（选区移到第一处 note）
    do: key
    key: "cmd+f"
  - name: 在查找框按 Enter（导航）
    do: key
    key: enter
    expect:
      - label: 计数前进到 1/2（只读时导航照常）
        ax: { has: "1/2" }
  - name: 见证导航只改选区、不改文档与撤销栈
    do: editorWitness
    witness: { tag: "ro-nav", declaredRoute: "press_key" }
    expect:
      - label: "只读文档未变，选区 from=0,to=4，undo_depth=1（打开外部文件的基线即 1；动作后不变）"
        file: { path: "env:acceptance/editor-witness/ro-nav.jsonl", jsonl: { doc: "note one note two\n", from: 0, to: 4, undo_depth: 1 } }
  - name: 面板已开时 ⌥⌘F 把焦点送到替换输入框
    do: key
    key: "cmd+alt+f"
    expect:
      - label: 焦点在替换输入框
        ax: { focused: { role: AXTextField, name: "X" } }
  - name: 真实键盘在替换框按 Enter（只读时入口早退、文档不变）
    do: key
    key: enter
  - name: 见证真实键盘 Enter 后只读文档 / dirty / 撤销栈都不变
    do: editorWitness
    witness: { tag: "ro-after-key", declaredRoute: "press_key" }
    expect:
      - label: "文档未变、选区未动、undo_depth=1（与导航后一致）"
        file: { path: "env:acceptance/editor-witness/ro-after-key.jsonl", jsonl: { doc: "note one note two\n", from: 0, to: 4, undo_depth: 1 } }
      - label: 没有变 dirty
        ax: { not: "（未保存）" }
  - name: 程序化派发（绕开按钮禁用态）：imeDrive 合成 keydown 在替换框 plain-enter
    do: imeDrive
    ime: { case: native-input, selector: ".lumir-search-replace-input", sequence: plain-enter }
    expect:
      - label: 合成 keydown 到了应用（prevented=true），但不触发替换（计数仍 1/2）
        file:
          path: "env:acceptance/ime/native-input-plain-enter.jsonl"
          jsonl: { run_tag: "$runTag", sequence: plain-enter, prevented: true, element_present_after: true, focused_after: true, value_after: "X", search_count: "1/2" }
  - name: 见证程序化派发后只读文档 / 选区 / 撤销栈均不变
    do: editorWitness
    witness: { tag: "ro-after-synthetic", declaredRoute: "press_key" }
    expect:
      - label: "文档未变（note one note two），选区 [0,4]，undo_depth=1（与导航后一致）"
        file: { path: "env:acceptance/editor-witness/ro-after-synthetic.jsonl", jsonl: { doc: "note one note two\n", from: 0, to: 4, undo_depth: 1 } }
      - label: 仍未 dirty
        ax: { not: "（未保存）" }
      - label: 两个替换按钮仍为禁用态
        ax: { has: '/AXButton \(全部替换\)[^\n]*\(disabled\)/' }
  - name: 只读替换全程没有写盘（逐字节 + mtime 基线）
    do: settle
    expect:
      - label: 外部只读文件逐字节与 mtime 都未变
        file: { path: "env:replace-readonly.md", unchangedSince: readonly-file-before, mtimeUnchangedSince: readonly-file-before }
  - name: 收尾 Esc 关闭面板
    do: key
    key: escape
---

覆盖边界（如实登记）：
- IME 三种序列是 WKWebView 里由驱动派发的 isTrusted:false 合成事件，证明产品 JS 路径；
  不证明原生 TSM / 候选窗 / marked text（原生终判仍归 156 / 262 人工矩阵）。
- 「程序化派发」用 imeDrive native-input 的 plain-enter 合成 keydown 绕过按钮 disabled 态，
  走 onKeydown → replaceOne 入口；直接 `view.dispatch` 层面的只读拒收由单测的 planReplace 早退
  断言（tests/unit/search-replace.test.ts）与既有 EditorState.changeFilter 兜底。
- 只读判定用的是 `view.state.readOnly`（editor.ts 按会话 editable 装进 Compartment）。