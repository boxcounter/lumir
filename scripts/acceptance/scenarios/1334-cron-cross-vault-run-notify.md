---
id: "1334-cron-cross-vault-run-notify"
item: 1334
tier: bundle
requires: bundle
title: 跨 vault 后台运行（run-then-notify）：到点静默运行、终态后投递结果通知，目标 vault B 未打开也照常，不切换用户当前 vault A（change add-cron-cross-vault-run-dec21）
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron.json"
  cron:
    tasks:
      - id: "acc-cron-cross-run"
        name: "acc-cron-cross-run"
        vault: "$vault2"
        at: "$nextMinute"
        prompt: "CRON-CROSS-RUNTHEN-PROBE 后台在目标 vault B 里运行，结果通知我。"
        delivery: "run-then-notify"
        session: "new"
seed:
  registry:
    - { id: acc-a, path: $vault, lastOpenedAt: 1757000002000 }
    - { id: acc-b, path: $vault2, lastOpenedAt: 1757000001000 }
  # 受控 seed：给 A 预置一条既有会话，让 sessions/acc-a/ 目录在断言前就存在（file.count 空目录 FAIL）。
  harnessSessions:
    - { vaultId: acc-a, name: "seed.jsonl", firstUserText: "A 的既有会话，不含跨 vault prompt" }
steps:
  - name: 打开 A 里的 foo.md 并键入未保存内容
    do: open
    file: foo.md
    marker: "# foo"
    expect:
      - label: 正文是 foo.md
        editor: { has: "# foo" }
  - name: 键入唯一标记（未保存）
    do: type
    text: "CROSS-RUNTHEN-UNSAVED"
    expect:
      - label: 输入落进文档
        editor: { has: "CROSS-RUNTHEN-UNSAVED" }

  - name: 等后台运行发起（无用户点击）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_run_started, task: acc-cron-cross-run }
    timeoutMs: 180000
    expect:
      - label: 后台运行已发起（无用户点击）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_run_started, task: acc-cron-cross-run }

  - name: 等运行终态落盘
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_run_finished, task: acc-cron-cross-run, ok: "true" }
    timeoutMs: 120000
    expect:
      - label: 运行终态 ok=true
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_run_finished, task: acc-cron-cross-run, ok: "true" }

  - name: 等结果通知落盘（终态之后投递，顺序见 lib.rs finish）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_notified, kind: result }
    timeoutMs: 30000
    expect:
      - label: 终态后投递了结果通知（kind=result）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_notified, kind: result }

  - name: 完成后核对：会话落在 B、A 的会话没有该 prompt、不投到点通知、A 的未保存内容不变
    expect:
      - label: 会话留存落在 B 的稳定 id 目录
        file: { path: "env:harness/sessions/acc-b/*.jsonl", has: "CRON-CROSS-RUNTHEN-PROBE" }
      - label: A 的会话目录没有该 prompt（目录由受控 seed 预置，非空）
        file: { path: "env:harness/sessions/acc-a/*.jsonl", count: { pattern: "CRON-CROSS-RUNTHEN-PROBE", exact: 0 } }
      - label: run-then-notify 不投「到点」通知（全程 kind=trigger 为 0）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '/^.*"event":"cron_notified".*"kind":"trigger".*$/', exact: 0 }
      - label: A 的未保存内容原样还在
        editor: { has: "CROSS-RUNTHEN-UNSAVED" }
      - label: A 仍是 dirty（后台运行没有保存 / 没有切换 vault）
        ax: { has: "（未保存）" }
      - label: A 的面板没有该后台 prompt
        ax: { not: "CRON-CROSS-RUNTHEN-PROBE" }
      - shot: 跨 vault run-then-notify 结束后 A 的界面
---

# 1334-cron-cross-vault-run-notify —— 跨 vault 无人值守后台运行（run-then-notify）

## 本场景在验什么

与 1333 同一条跨 vault 槽位，delivery 换成 run-then-notify：后台按 B 装配运行、终态后投递结果通知，
全程不切换用户当前 vault、不打开 B、不碰 A 的内容。判据只多一条结果通知（kind=result），其余与 1333 同形。

## 等待顺序

结果通知在**终态之后**才投递（lib.rs finish：先 `cron_run_finished` 再 `deliver_notification`），所以
`cron_notified(kind=result)` 单独一步 waitForFile，不与 `cron_run_finished` 同一步判。会话留存同样在终态后
才落 sessions/acc-b/，故拿到 finished 之后再核留存归属。

点击结果通知恢复会话这条链路与同 vault 的 171 完全同形（跨 vault 运行的结果通知点击后切到 B 并恢复会话），
由 171 / 1324 覆盖，本场景不重复判点击。

## 已知边界
- 结果通知的真实投递只能在打包实例上判（dev flavour 的投递路由到 Terminal），故本场景 requires: bundle。
- 按 B 装配上下文 / 按 B 的权限拒绝受限操作由 Rust 侧可执行测试覆盖（vault_scope_for_target_binds_b_and_never_touches_a、
  matrix_layers_*、unattended_ask_tier_*），本场景只判跨 vault 槽位与留存归属。
