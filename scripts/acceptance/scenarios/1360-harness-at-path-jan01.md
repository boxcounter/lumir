---
id: "1360-harness-at-path-jan01"
item: 1360
tier: full
title: harness composer 的 @ 路径提及：键入 @ 弹出 vault 文件与目录候选，接受只插入路径文本（change add-harness-at-path-jan01）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-two.json"
seed:
  registry:
    - { id: acc-at-path, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-at-path:
      panes:
        - { tabs: [harness-note.md], active: harness-note.md }
      harnessPane: true
steps:
  - name: 合成目录与文件（at1360 前缀，合成 fixture）
    do: vaultWrite
    file: at1360-dir/at1360-plan.md
    content: |
      # AT1360 plan
  - name: 合成含空白的路径
    do: vaultWrite
    file: at1360 space/at1360 note.md
    content: |
      # AT1360 space
  - name: 等 watcher 把新条目收进索引与文件树
    do: sleep
    ms: 1500
  - name: 记编辑器文档基线（接受路径不得改动正文）
    do: recordEditor
    as: doc-before-at-path
  - name: 真实点击 composer 建立键盘焦点
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
  - name: 键入 @at1360-plan 打开路径候选
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|@at1360-plan" }
    text: "@at1360-plan"
    expect:
      - label: 路径候选出现（D1580 读屏名）
        ax: { has: "AXList (选择要提及的路径)" }
      - shot: 01-路径候选
  - name: Enter 接受当前高亮文件
    do: key
    key: enter
    expect:
      - label: composer 只插入 vault 相对路径文本
        ax: { has: '/AXTextArea = "at1360-dir\/at1360-plan\.md"/' }
      - label: 候选已关闭
        ax: { not: "AXList (选择要提及的路径)" }
      - label: 未发送（transcript 无该路径行）
        node: { role: AXStaticText, name: "^at1360-dir/at1360-plan\\.md", present: false }
      - label: 编辑器正文未变（没有打开或读入文件）
        editor: { unchangedSince: doc-before-at-path }
  - name: 接受后继续键入，证明留了空格
    do: keys
    keys: ["x"]
    expect:
      - label: 路径之后留空格，继续输入另起一词
        ax: { has: '/AXTextArea = "at1360-dir\/at1360-plan\.md x"/' }
  - name: 键入目录查询
    do: typeInNode
    # 定位并联注入前（上一步留下的 "at1360-dir/at1360-plan.md x"）与注入后（"@at1360-di"）两个值，见正文「定位」。
    target: { role: AXTextArea, name: "at1360-plan\\.md x|@at1360-di" }
    text: "@at1360-di"
    replace: true
    expect:
      - label: 候选出现
        ax: { has: "AXList (选择要提及的路径)" }
  - name: Enter 接受目录
    do: key
    key: enter
    expect:
      - label: 目录带单个尾斜杠插入
        ax: { has: '/AXTextArea = "at1360-dir\/"/' }
  - name: 键入含空白路径的查询
    do: typeInNode
    # 注入前 "at1360-dir/"（AX 裁掉尾随空格），注入后 "@at1360 no"。
    target: { role: AXTextArea, name: "at1360-dir/|@at1360 no" }
    text: "@at1360 no"
    replace: true
    expect:
      - label: 空白结束查询，不弹候选
        ax: { not: "AXList (选择要提及的路径)" }
  - name: 改成不含空白的查询
    do: typeInNode
    # 注入前 "@at1360 no"，注入后 "@note.md"——旧写法只认 at1360，注入后值里没有它，回读判「目标消失」（2027-01-01 真机现场）。
    target: { role: AXTextArea, name: "@at1360 no|@note\\.md" }
    text: "@note.md"
    replace: true
    expect:
      - label: 候选出现
        ax: { has: "AXList (选择要提及的路径)" }
  - name: Enter 接受含空白的文件路径
    do: key
    key: enter
    expect:
      - label: 含空白的路径整段包进反引号
        ax: { has: '/AXTextArea = "`at1360 space\/at1360 note\.md`"/' }
      - label: 整个流程未改编辑器
        editor: { unchangedSince: doc-before-at-path }
      - shot: 02-反引号路径
  - name: 邮箱写法对照
    do: typeInNode
    # 注入前 "`at1360 space/at1360 note.md`"（AX 裁掉尾随空格），注入后 "me@at1360"。
    target: { role: AXTextArea, name: "at1360 note\\.md|me@at1360" }
    text: "me@at1360"
    replace: true
    expect:
      - label: 邮箱形态不弹候选
        ax: { not: "AXList (选择要提及的路径)" }
---

# 1360-harness-at-path-jan01 —— composer 的 `@` 路径提及

验的是真实 WKWebView 下的键入 → 候选 → 接受链路：接受只插入 vault 相对路径文本（文件纯路径、
目录单尾斜杠、含空白包反引号），并补一个空格；不附内容、不打开文件（编辑器正文守卫）、不发送。

- 尾随空格照场景 868 的做法验证：AX 的 `AXTextArea = "…"` 会裁掉值尾空白，所以接受后再键入 `x`，
  得到 `路径 x` 才证明留了空格。
- 「不触发读取」的 IPC 级判据在视觉场景 `tests/visual/scenes/harness-at-path-jan01.spec.ts`（对比接受前后的
  invoke 命令名）；真机侧只守「编辑器正文未变、transcript 无该路径」。
- 候选的游标揭示与到端钳制由矩阵场景 `popup-nav-matrix.spec.ts` 判，这里不重复。
- **定位**：composer 有内容时 AX 里只剩值，读屏名随内容变化。每个 `typeInNode` 的 `target.name` 都并联
  「注入前的值」与「本步注入的值」两个分支（套件 README 动作表 `typeInNode` 条的硬规则，场景 868 同写法）；
  两个分支都不会命中编辑器正文（`HNL-*` 笔记）。2027-01-01 真机首跑「改成不含空白的查询」一步只写了 `at1360`，
  注入 `@note.md` 后值里没有它，回读判「目标在注入过程中消失」，本次按上述口径改齐四个 `typeInNode` 步。

所有路径与内容均为合成 fixture（`at1360` 前缀），不读真实 vault。
