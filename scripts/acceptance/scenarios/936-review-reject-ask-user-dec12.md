---
id: "936-review-reject-ask-user-dec12"
item: 936
tier: full
title: 审查拒绝后 agent 带 ask_user 重发进入人的批准卡（change replace-permission-modes-with-review-tiers-dec12 tasks 6.4，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-review-reject-ask-user.json"
    web_access:
      enabled: false
steps:
  - name: 造合成笔记
    do: vaultWrite
    file: notes/keep.md
    content: "TIER-R-NOTE\n"
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
  - name: 抢前台（后台注入键盘整批丢键/错键会显著加剧——REVIEW.md「键盘注入丢键」条）
    do: focusWindow
    retries: 4
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|tierr" }
    text: "tierr"
  - name: 发送
    do: key
    key: enter

  - name: 等 ask_user 重发后的批准卡
    do: waitFor
    waitFor:
      has: ["要执行这次 vault_delete 调用吗？"]
    timeoutMs: 45000
    expect:
      - label: 第一次被审查模型拒绝，工具卡留痕「审查未通过：<理由全文>」
        ax: { has: "审查未通过：用户没有要求删除这份笔记。" }
      - label: 重发后的批准卡判定依据是 user_requested（直接进人，不再交审查模型）
        ax: { has: "模型带 ask_user 重新发起：由你直接决定，不再交审查模型" }
      - label: 待决期间文件还在
        file: { path: notes/keep.md, exists: true }
      - label: 审查只调用了一次（重发那次不进审查）
        file: { path: "env:harness/sessions/*/*.jsonl", count: { pattern: '/"kind":"review"/', exact: 1 } }
      - label: 这次审查是拒绝
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"decision":"deny"[^\n]*"kind":"review"/' }
      - label: 卡上只有采纳 / 拒绝，没有次级动作
        ax: { not: "采纳且本会话不再问" }
      - shot: 01-ask_user重发的批准卡
  - name: 采纳（人的批准只对这一次调用有效）
    do: click
    target: { role: AXButton, name: "^采纳$" }
  - name: 等收尾
    do: waitFor
    waitFor:
      has: ["TIER-R 完成。"]
    timeoutMs: 45000
    expect:
      - label: 人批准后删除执行
        file: { path: notes/keep.md, exists: false }
      - label: 批准记录落进留存（approval sidecar：approved）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"decision":"approved"/' }
      - label: 审查记录仍只有 1 条（拒绝）
        file: { path: "env:harness/sessions/*/*.jsonl", count: { pattern: '/"kind":"review"/', exact: 1 } }
      - shot: 02-采纳后
---

# 936-review-reject-ask-user —— 拒绝后坚持：ask_user 重发直接进人

## 本场景在验什么

design §5「坚持与推翻」：审查模型拒绝后，模型不得换手法达成同一结果；用户明确要求时模型以 `ask_user: true` 重发
同一动作，该调用在任何档位**直接进人的批准卡**（`user_requested`），人的批准只对这一次调用有效。mock 脚本：
第一次 `vault_delete`（review 档 → reviews[0] 拒绝）→ 第二次同一删除带 `ask_user` → 批准卡 → 采纳 → 执行。

## 环境与副作用

合成 vault；一份合成笔记经废纸篓删除；真实 vault 与 `~/.config/lumir` 不读写。
