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

  - name: 等到点后的后台运行完成（无用户点击）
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
      - label: silent-run 全程零通知
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_notified"', exact: 0 }
      - label: 会话留存落在目标 vault B 的稳定 id 目录（sessions/acc-b/）
        file: { path: "env:harness/sessions/acc-b/*.jsonl", has: "CRON-CROSS-SILENT-PROBE" }
      - label: 用户当前 vault A 的会话列表不出现该会话（A 的 id 目录没有该 prompt）
        file: { path: "env:harness/sessions/acc-a/*.jsonl", count: { pattern: "CRON-CROSS-SILENT-PROBE", exact: 0 } }
      - label: 用户当前界面没有该后台 prompt（隔离 runtime 不进 A 的 transcript）
        ax: { not: "CRON-CROSS-SILENT-PROBE" }

  - name: 等终态回执落盘
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_run_finished, task: acc-cron-cross-silent, ok: "true" }
    timeoutMs: 30000
    expect:
      - label: 运行终态 ok=true
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_run_finished, task: acc-cron-cross-silent, ok: "true" }

  - name: 后台运行结束后 A 的未保存内容、当前 vault 与界面不变
    expect:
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

## 已知边界

- B 的权限策略与沙箱逃逸（读 A / 写 A / 写 A 的 .lumir/ 都以权限错误失败）由 Rust 单测覆盖
  （tasks 4.3 的真实 sandbox-exec 用例），本场景只判跨 vault 的槽位与留存归属，不重复判沙箱。
- mock provider 不真正读 B 的 AGENTS.md 三层上下文；「按 B 装配上下文」的判据在 Rust 侧的
  vault_scope_for_target 单测（tasks 1.1：构造点不读 VaultState）。
