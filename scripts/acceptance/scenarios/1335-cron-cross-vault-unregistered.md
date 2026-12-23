---
id: "1335-cron-cross-vault-unregistered"
item: 1335
tier: full
title: 跨 vault 目标 vault 从未打开过：跳过 + 落诊断 + 面板一句人话，不写注册表、不写 last_fired（change add-cron-cross-vault-run-dec21 D2）
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron.json"
  cron:
    tasks:
      - id: "acc-cron-cross-fresh"
        name: "acc-cron-cross-fresh"
        vault: "$vault2"
        at: "$pastMinute"
        prompt: "CRON-CROSS-FRESH-PROBE 目标 vault 从未打开过，不应运行。"
        delivery: "silent-run"
        session: "new"
seed:
  registry:
    # 只预置 A；B（$vault2）不在注册表里 —— 从未在 Lumir 里打开过，没有稳定 id。
    - { id: acc-a, path: $vault, lastOpenedAt: 1757000002000 }
steps:
  - name: 等到点的可派发性检查落诊断（未登记跳过，不发起运行）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_run_skipped, task: acc-cron-cross-fresh, reason: vault_unregistered }
    timeoutMs: 120000
    expect:
      - label: 落一条 vault_unregistered 的 skip
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_run_skipped, task: acc-cron-cross-fresh, reason: vault_unregistered }
      - label: 不发起运行（cron_run_started 零条）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 0 }
      - label: 不写 last_fired（可派发性检查 MUST NOT 写 last_fired）
        file:
          path: "env:cron-state.json"
          count: { pattern: '"last_fired"', exact: 0 }

  - name: 打开定时任务面板，看未登记的那句人话
    do: waitFor
    waitFor:
      has: ["定时任务"]
    timeoutMs: 30000
  - name: 点击指示钮打开任务面板
    do: click
    target: { role: AXPopUpButton, name: "^定时任务" }
    expect:
      - label: 面板任务行给未登记的人话
        ax: { has: "这个 vault 还没在 Lumir 里打开过，打开一次后任务才会运行" }
      - shot: 未登记 vault 的面板提示
---

# 1335-cron-cross-vault-unregistered —— 目标 vault 从未打开过（D2）

## 本场景在验什么

change add-cron-cross-vault-run-dec21 D2：任务的目标 vault 在注册表里没有稳定 id（从未在 Lumir 里
打开过）时，交接前的可派发性检查判 vault_unregistered——跳过、落诊断、不发起运行、不写 last_fired、
不写注册表；面板给一句人话让用户知道打开一次即可。该 vault 之后被用户打开一次即获得稳定 id，
同日内的下一次拉取触发重新评估并照常运行（单测钉死，本场景不覆盖跨天）。

## 已知边界
- 「未登记不写注册表」的逐字节不变判据在 Rust 单测（tasks 1.3 / 1.2：注册表目录逐字节不变），
  本场景判日志与面板可见面，不重复逐字节比对。
- 面板提示的「打开一次后任务才会运行」只在任务行上屏；不打开面板则不可见（spec D2）。
