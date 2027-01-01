---
# change harness-path-shorthand-jan01 的真机判据：harness 正文路径链接只显示短名（完整路径在可访问名里），
# 行内代码里单独的 `:行号` 绑定到同一条消息里前面最近的文件、点击落到该行。
# AX 名 = aria-label = 完整路径 + 后缀（可见文本是短名，AX 读不到可见文本与可访问名的差别，
# 可见文本由截图 01 判读、由 chromium 场景 harness-path-shorthand-jan01.spec.ts 机器判定）。
id: "221b-harness-path-shorthand"
item: 552
tier: full
title: harness 正文路径链接显示短名，行号简写绑定到前一个文件并可点击
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-path-shorthand.json"
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板以旁侧 pane 出现（发送钮在场是 AX 读取活着的正观测）
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 造同名文件之一（两个目录各一份 dup.md，给「同名加父目录」造现场）
    do: vaultWrite
    file: "sh-a/dup.md"
    content: "# 同名 A\n\nSH-DUP-A\n"
  - name: 造同名文件之二
    do: vaultWrite
    file: "sh-b/dup.md"
    content: "# 同名 B\n\nSH-DUP-B\n"
  - name: 等 watch 增量把新文件送进索引（外部写入没有 UI 信号，留一拍再发问）
    do: sleep
    ms: 1200

  - name: 点 composer 聚焦并输入提问
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|shmark" }
    text: "shmark"
    expect:
      - label: 提问落进 composer（注入落地的正观测）
        ax: { has: "shmark" }
  - name: 发送
    do: key
    key: enter

  - name: 等 mock 回答渲染完
    do: waitFor
    waitFor:
      has: ["简写链接验收"]
    timeoutMs: 30000

  - name: 可点性与可访问名
    do: settle
    expect:
      - label: 行号简写是可点元素，可访问名是它绑定到的完整路径 + 行号
        ax: { has: '/AXButton \(goto-line-long\.md:39\)/' }
      - label: 写全的文件链接可访问名是完整路径 + 行号
        ax: { has: '/AXButton \(sh-a\/dup\.md:2\)/' }
      - label: 同名的另一份同样可点（完整路径）
        ax: { has: '/AXButton \(sh-b\/dup\.md\)/' }
      - label: 时间 10:30 不成简写（反向判据）
        ax: { not: '/AXButton \([^)]*:30\)/' }
      - shot: 01-短名与简写（可见文本应为 sh-a/dup.md:2、sh-b/dup.md、goto-line-long.md:12、:39）

  - name: 点行号简写（新标签打开 goto-line-long.md 并落到第 39 行）；截图紧跟点击、不 settle
    do: click
    target: { role: AXButton, name: "^goto-line-long\\.md:39$" }
    expect:
      - shot: 02-简写落点高亮（点击后 ~0.6s 内；第 39 行整行应带底色）

  - name: 简写落点复核
    do: waitFor
    waitFor:
      has: ["JUMP-TARGET-39"]
    timeoutMs: 15000
    expect:
      - label: 目标文件在新标签里且成为前台
        ax: { has: '/AXRadioButton \(goto-line-long\.md\) Value: true/' }
      - label: 目标行文本在场
        editor: { has: "JUMP-TARGET-39" }
---

# 221b-harness-path-shorthand —— 正文路径短显示 + 行号简写

## 本场景在验什么

Alex 2027-01-01 的困扰：模型先写一次完整路径，之后同一文件的别的行只写 `:5`、`:16`，这些简写点不了；
长路径又在窄面板里折成好几行。本 change 让简写绑到同一条消息里前面最近的文件，并把正文链接的可见文本
缩成文件名（同名加父目录），完整路径放在悬停提示与可访问名里。

mock 回复一次铺开：

1. `sh-a/dup.md:2` 与 `sh-b/dup.md`：同名不同路径，可见文本应分别是 `sh-a/dup.md:2` 与 `sh-b/dup.md`（短名按整段目录名加父目录）（截图判读）。
2. `goto-line-long.md:12` 之后的行内代码 `:39`：绑到 `goto-line-long.md`（最近的文件，不是前面的 dup.md），
   可访问名 `goto-line-long.md:39`，点击新标签打开并落到第 39 行（`JUMP-TARGET-39`）。
3. `10:30`：前一字符是数字，不成简写。

## 判据为什么这样写

- **按可访问名找元素**：路径按钮带 `aria-label` = 完整路径 + 后缀，AX 名取它；「简写绑到最近的文件」
  因此能直接从 AX 名判定——绑错（例如绑到 `sh-a/dup.md`）时名字是 `sh-a/dup.md:39`，`has` 落空。
- **可见文本只有截图证据**：AX 名与可见文本不同，真机层读不到可见文本；机器判据在 chromium 场景。

## 覆盖边界（如实登记）

- 可见短名、复制拿完整路径、跨正文段绑定、不跨消息、工具卡片不变：机器判据在
  `tests/visual/scenes/harness-path-shorthand-jan01.spec.ts` 与 `tests/unit/harness-transcript-render.test.ts`。
- 高亮底色与落点居中由截图判读（与场景 221 同一已知边界）。
- prompt 遵从度（模型是否按新纪律写简写）是抽样观察，不进机器断言。
- 样例全合成：文件名与正文标记都是验收用的合成串。
