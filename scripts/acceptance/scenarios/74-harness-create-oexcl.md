---
id: "74-harness-create-oexcl"
item: 74
tier: full
title: Harness ⑤ vault_create O_EXCL：撞名不覆盖、新名落盘（免审层：无批准闸；change add-harness-probe，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-create.json"
    # vault_create 在新口径下属免审层（change replace-permission-modes-with-review-tiers-dec12 design §1 层 5）：
    # 任何档位都直接执行、没有批准闸；本场景只判 O_EXCL 的撞名不覆盖与换名落盘。
steps:
  - name: 记下既有文件的基线（sha256 + mtime）
    do: record
    as: before
    file: harness-note.md

  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 输入提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|makeit" }
    text: "makeit"
  - name: 发送
    do: key
    key: enter

  - name: 等循环收尾（vault_create 属免审层：撞名新建与换名新建都不经批准闸，直接执行）
    do: waitFor
    waitFor:
      has: ["新建完成。"]
    timeoutMs: 40000
    expect:
      - label: 没有批准闸（vault_create 在任何档位都直接执行）
        ax: { not: "要新建这个文件吗？" }
      - label: 撞名新建被 O_EXCL 拒掉（错误回送模型）
        ax: { has: "/fs_already_exists/" }
      - label: 既有文件内容逐字节不变（撞名新建没覆盖它）
        file: { path: harness-note.md, unchangedSince: before }
      - label: 既有文件 mtime 未推进
        file: { path: harness-note.md, mtimeUnchangedSince: before }
      - label: 新文件落盘
        file: { path: harness-created.md, exists: true }
      - label: 新文件内容正确
        file: { path: harness-created.md, has: "HNC-NEW 新建落盘内容。" }
      - label: JSONL 记下撞名失败（错误随 function_call_output 回送模型）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*fs_already_exists.*"type":"function_call_output".*$/' }
      - label: 全程没有人的批准决定
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"decision":"(approved|rejected)"/' }
      - shot: 01-新建完成
---

spec 判据（harness「工具循环」+ design §4 vault_create）：新建文档 O_EXCL 不覆盖既有
文件——撞名时既有文件逐字节不变（内容 + mtime 双判据），错误回送模型后循环继续；
换用新名后正常落盘。fixture 把「撞名 → 被拒 → 换名 → 成功」编在同一轮工具循环里。
