---
id: "1333-cron-cross-vault-silent"
item: 1333
tier: full
title: 跨 vault 后台运行（silent-run）：目标 vault B 未打开也照常在后台运行，不切换用户当前 vault A，A 的未保存内容不变（change add-cron-cross-vault-run-dec21）
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron.json"
  cron:
    tasks:
      - id: "acc-cron-cross-silent"
        name: "acc-cron-cross-silent"
        vault: "$vault2"
        # $nextMinute：任务在场景开始轮询之后的下一分钟到点，留给「先在 A 里键入未保存内容」的时间。
        at: "$nextMinute"
        prompt: "CRON-CROSS-SILENT-PROBE 后台在目标 vault B 里运行，不要出现在用户当前会话里。"
        delivery: "silent-run"
        session: "new"
seed:
  registry:
    - { id: acc-a, path: $vault, lastOpenedAt: 1757000002000 }
    # 目标 vault B 预置稳定 id（acc-b），但不打开它：后台运行按注册表只读查找拿到 id，绝不开 B。
    - { id: acc-b, path: $vault2, lastOpenedAt: 1757000001000 }
  # 受控 seed：给 A 预置一条既有会话，让 sessions/acc-a/ 目录在断言前就存在——file.count 对空目录
  # 会 FAIL 而非 0（execute.mjs 的口径），预置后「A 没有该 prompt」的 count:0 才有真实文件可比。
  harnessSessions:
    - { vaultId: acc-a, name: "seed.jsonl", firstUserText: "A 的既有会话，不含跨 vault prompt" }
steps:
  - name: 打开 A 里的 foo.md 并键入未保存内容（脏态，不落盘）
    do: open
    file: foo.md
    marker: "# foo"
    expect:
      - label: 正文是 foo.md
        editor: { has: "# foo" }
  - name: 键入唯一标记（未保存，dirty 留在 A 里）
    do: type
    text: "CROSS-SILENT-UNSAVED"
    expect:
      - label: 输入落进文档
        editor: { has: "CROSS-SILENT-UNSAVED" }

  - name: 等后台运行发起（无用户点击）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_run_started, task: acc-cron-cross-silent }
    timeoutMs: 180000
    expect:
      - label: 后台运行已发起（无用户点击）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_run_started, task: acc-cron-cross-silent }

  - name: 等运行终态落盘（会话留存只在终态后写，见正文）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_run_finished, task: acc-cron-cross-silent, ok: "true" }
    timeoutMs: 120000
    expect:
      - label: 运行终态 ok=true
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_run_finished, task: acc-cron-cross-silent, ok: "true" }

  - name: 完成后核对：会话落在 B、A 的会话没有该 prompt、silent 全程零通知、A 的未保存内容不变
    expect:
      - label: 会话留存落在目标 vault B 的稳定 id 目录（sessions/acc-b/）
        file: { path: "env:harness/sessions/acc-b/*.jsonl", has: "CRON-CROSS-SILENT-PROBE" }
      - label: 用户当前 vault A 的会话目录没有该 prompt（目录由受控 seed 预置，非空）
        file: { path: "env:harness/sessions/acc-a/*.jsonl", count: { pattern: "CRON-CROSS-SILENT-PROBE", exact: 0 } }
      - label: silent-run 全程零通知（任何 kind 的 cron_notified 都是 0 条，完成后判）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_notified"', exact: 0 }
      - label: A 的未保存内容原样还在（后台运行不碰当前 vault）
        editor: { has: "CROSS-SILENT-UNSAVED" }
      - label: A 仍是 dirty（后台运行没有触发保存 / 没有切换 vault）
        ax: { has: "（未保存）" }
      - label: A 的面板仍没有该后台 prompt
        ax: { not: "CRON-CROSS-SILENT-PROBE" }
      - shot: 跨 vault 后台运行结束后 A 的界面
---

# 1333-cron-cross-vault-silent —— 跨 vault 无人值守后台运行（silent-run）

## 本场景在验什么

change add-cron-cross-vault-run-dec21 的核心：目标 vault B 未打开（用户当前打开 A）时，silent-run 到点
照常在后台按 B 装配上下文并运行，绝不切换用户当前 vault、绝不打开 B，也绝不碰 A 的内容。

B 通过 seed.registry 预置稳定 id（acc-b）但从不打开——后台运行按注册表只读查找拿到 id（tasks 1.2），
不注册、不 sweep、不改 last_opened_at。

## 等待顺序（为什么先 waitForFile started、再 waitForFile finished）

会话留存 JSONL 只在**运行终态**之后才落进 sessions/<vault 稳定 id>/（run 的 wire 留存随轮次推进写），
`cron_run_started` 当下还没有该文件；silent 的「零通知」是全程判据，须在终态之后判（通知若有，也在终态
路径上投递）。故本场景先等 started（只判「无用户点击发起」），再等 finished，最后一并核对留存归属、
零通知与 A 未变。

## 已知边界

- 按 B 装配上下文 / 不读 VaultState 由 Rust 侧可执行测试覆盖（vault_scope_for_target_binds_b_and_never_touches_a：
  scope 绑定 B 的规范化根与稳定 id、不碰 A）；「按 B 的权限拒绝受限操作」由既有权限层测试覆盖（matrix_layers_*、
  unattended_ask_tier_*）。本场景只判跨 vault 的槽位与留存归属，不重复判权限。
- mock provider 不真正读 B 的 AGENTS.md 三层上下文；「按 B 装配上下文」的判据在 Rust 侧的 vault_scope_for_target。
