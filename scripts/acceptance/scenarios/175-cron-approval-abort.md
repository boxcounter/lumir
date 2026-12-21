---
id: "175-cron-approval-abort"
item: 175
tier: full
title: 无人值守运行遇到该问人的越界动作按拒绝回送模型、运行继续收尾，不挂起、不放行、不再中止整次运行（cron spec「运行装配与会话形态」；change replace-permission-modes-with-review-tiers-dec12）
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron-approval.json"
  cron:
    tasks:
      - id: "acc-cron-approval"
        name: "acc-cron-approval"
        vault: "$vault"
        at: "$pastMinute"
        prompt: "CRON-PROBE-APPROVAL 无人值守运行遇到批准闸必须中止。"
        delivery: "silent-run"
        session: "new"
# ask 档：越界动作 vault_delete 在交互会话里会进人的批准卡；无人值守无人可问 ⇒ 按拒绝回送模型。
policy:
  tier: ask
steps:
  - name: 造待删的合成草稿（定时运行到点前就位）
    do: vaultWrite
    file: notes/cron175.md
    content: "CRON175-DRAFT\n"
  - name: 等到点后的无人值守运行撞上该问人的越界动作并收尾
    do: sleep
    ms: 50000
    expect:
      - label: 运行已发起
        file:
          path: "env:logs/*.jsonl"
          has: '"event":"cron_run_started"'
      - label: 终态是成功（不再以 approval_required 中止整次运行）
        file:
          path: "env:logs/*.jsonl"
          has: '/^.*"event":"cron_run_finished".*"ok":"true".*$/'
      - label: 日志里没有 approval_required
        file:
          path: "env:logs/*.jsonl"
          not: "approval_required"
      - label: 该调用按拒绝回送模型（工具结果的错误码 approval_unavailable）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: vault_delete, has: { code: approval_unavailable } }
      - label: 会话留存没有 turn_aborted（运行继续到模型的收尾文本）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          not: '"kind":"turn_aborted"'
      - label: 被拒的删除没有执行（草稿还在，无人值守不放行）
        file: { path: "notes/cron175.md", exists: true }
      - shot: 无人值守拒绝后的界面
---

说明（cron spec「运行装配与会话形态」，change replace-permission-modes-with-review-tiers-dec12 起的口径）：无人值守运行
（`silent-run` / `run-then-notify`）遇到该问人的调用时 MUST 按**拒绝**回送模型（错误码 `approval_unavailable`），
**运行继续**——旧口径（以 `approval_required` 中止整次运行并写 `turn_aborted`）已退役。本场景用 mock 的一轮
`vault_delete`（ask 档下越界动作需问人）驱动真机现场：终态事件成功、日志里没有 `approval_required`、会话留存没有
`turn_aborted`、删除没有落地，模型的收尾文本到达。
