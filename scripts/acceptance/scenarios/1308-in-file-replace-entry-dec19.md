---
# change add-in-file-replace-dec19（节点 1 已裁决 R1–R4）：真机验收——替换入口与键位。
#
# 覆盖：⌥⌘F 打开两行面板并聚焦替换输入框；⌘F 仍聚焦查找框；面板已开时再次 ⌥⌘F 不重建 /
# 不重算；关闭后再开替换串随视图 state 保留。
# 判据边界：AX 只读产品在真实 WKWebView 里的可见 / 焦点状态；IME 合成序列归 1308c。
id: "1308-in-file-replace-entry-dec19"
item: 1308
tier: full
title: 文件内替换入口（⌥⌘F / ⌘F）：两行面板、焦点与选区、状态保留
fixtures: [replace-probe.md]
open: replace-probe.md
marker: "note one"
steps:
  - name: 装载完成，记下编辑器文本基线（入口打开 MUST NOT 改文档）
    do: settle
    expect:
      - label: 三处 note 的探针文档已装载
        editor: { has: "note one" }
  - name: 记录编辑器文本基线
    do: recordEditor
    as: entry-before
  - name: ⌥⌘F 打开搜索面板并把焦点与选区交给替换输入框
    do: keys
    keys: ["cmd+alt+f"]
    expect:
      - label: 面板两行在场（「全部替换」按钮可读）
        ax: { has: "全部替换" }
      - label: 只有一个面板（没有开出第二个 panel）
        ax: { count: { pattern: '/AXButton \(全部替换\)/', exact: 1 } }
      - label: 焦点在替换输入框（空态读屏名「替换为」）
        ax: { focused: { role: AXTextField, name: "替换为" } }
      - label: 文档逐字节不变
        editor: { unchangedSince: entry-before }
      - shot: 01-cmd-alt-f-替换框持焦
  - name: 在替换输入框里键入替换串（焦点确在替换框上）
    do: typeInNode
    target: { role: AXTextField, name: "替换为|memo" }
    text: "memo"
    expect:
      - label: 替换串落在替换输入框
        ax: { has: '/AXTextField = "memo" /' }
  - name: ⌘F 仍把焦点与选区交给查找输入框（既有语义不变）
    do: key
    key: "cmd+f"
    expect:
      - label: 焦点转到查找输入框（空态读屏名「查找」）
        ax: { focused: { role: AXTextField, name: "查找" } }
      - label: 替换串保留（两个入口共用同一份状态）
        ax: { has: '/AXTextField = "memo" /' }
      - label: 文档逐字节不变
        editor: { unchangedSince: entry-before }
  - name: 在查找框里键入查询串 note
    do: typeInNode
    target: { role: AXTextField, name: "查找|note" }
    text: "note"
    expect:
      - label: 查询串落地
        ax: { has: '/AXTextField = "note" /' }
      - label: 计数 0/3（选区不在匹配上）
        ax: { has: "0/3" }
      - label: 替换串仍为 memo
        ax: { has: '/AXTextField = "memo" /' }
  - name: 点「下一个」把选区停在第一处匹配
    do: click
    target: { role: AXButton, name: "^下一个$" }
    expect:
      - label: 计数前进到 1/3
        ax: { has: "1/3" }
  - name: 面板已开时再次 ⌥⌘F：焦点与选区回到替换输入框，不重建、不重算
    do: key
    key: "cmd+alt+f"
    expect:
      - label: 焦点在替换输入框（非空输入框的 AX 名 = 值 memo）
        ax: { focused: { role: AXTextField, name: "memo" } }
      - label: 查询串保留（没有被按选区重算掉）
        ax: { has: '/AXTextField = "note" /' }
      - label: 计数仍 1/3
        ax: { has: "1/3" }
      - label: 面板仍只有一个
        ax: { count: { pattern: '/AXButton \(全部替换\)/', exact: 1 } }
      - shot: 02-面板已开-再-⌥⌘F
  - name: Esc 关闭面板并归还编辑器焦点
    do: key
    key: escape
    expect:
      - label: 面板关闭
        ax: { not: "全部替换" }
      - label: 焦点回到编辑器
        ax: { focused: "AXTextArea" }
  - name: 重新按 ⌘F 打开：替换串随视图 state 保留
    do: key
    key: "cmd+f"
    expect:
      - label: 查找输入框持焦（选区仍停在第一处 note → 查询 note、计数 1/3）
        ax: { focused: { role: AXTextField, name: "note" } }
      - label: 替换串 memo 保留（关闭 / 重开不丢）
        ax: { has: '/AXTextField = "memo" /' }
      - label: 计数仍 1/3
        ax: { has: "1/3" }
      - shot: 03-关闭重开后替换串保留
  - name: 收尾 Esc：文档仍逐字节等于基线
    do: key
    key: escape
    expect:
      - label: 面板关闭
        ax: { not: "全部替换" }
      - label: 文档逐字节不变
        editor: { unchangedSince: entry-before }
---

说明：本场景只验入口 / 焦点 / 两行面板 / 状态保留的真机 AX 事实。替换语义（单次 / 全部 /
撤销 / 保存 / 字面插入 / 大小写）归 1308b；只读防线与 IME 合成序列归 1308c。
