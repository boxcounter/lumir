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
  # 受控 seed：预置空 cron-state.json，让「不写 last_fired」的 count:0 判据有真实文件可比
  # （file.count 对缺文件会 FAIL 而非 0）。可派发性检查被拒本就不写该文件。
  envFiles:
    - { path: "cron-state.json", from: "$fixtures/cron-state-empty.json" }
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
      - label: 不写 last_fired（cron-state.json 由受控 seed 预置为空，仍无 last_fired）
        file:
          path: "env:cron-state.json"
          count: { pattern: '"last_fired"', exact: 0 }

  - name: 打开定时任务面板（未登记提示只在「全部任务」展开后可见）
    do: waitFor
    waitFor:
      has: ["定时任务"]
    timeoutMs: 30000
  - name: 点击指示钮打开任务面板
    do: click
    target: { role: AXPopUpButton, name: "^定时任务" }
    expect:
      - label: 面板有「全部任务」折叠头
        ax: { has: "全部任务" }
  - name: 展开「全部任务」（未登记人话在任务行上，收起时不可见）
    do: click
    target: { role: AXButton, name: "全部任务" }
    expect:
      - label: 面板任务行给未登记的人话
        ax: { has: "这个 vault 还没在 Lumir 里打开过，打开一次后任务才会运行" }
      - shot: 未登记 vault 的面板提示
---

# 1335-cron-cross-vault-unregistered —— 目标 vault 从未打开过（D2）

## 本场景在验什么

change add-cron-cross-vault-run-dec21 D2：任务的目标 vault 在注册表里没有稳定 id（从未在 Lumir 里
打开过）时，交接前的可派发性检查判 vault_unregistered——跳过、落诊断、不发起运行、不写 last_fired、
不写注册表；面板给一句人话让用户知道打开一次即可。

## 为什么面板提示要先展开「全部任务」

未登记 / 需要确认的人话只渲染在「全部任务」的**任务行**上（cron-panel.ts 任务行渲染），面板打开时该
折叠段是收起的——只开面板读不到那句人话。故本场景先点指示钮、再点「全部任务」折叠头，再判任务行文本。

## 已知边界
- 「未登记不写注册表」的逐字节不变判据在 Rust 单测（find_registered_in_is_read_only_and_hits_by_canonical_path），
  本场景判日志与面板可见面，不重复逐字节比对。
- 「该 vault 之后被打开一次后同日的下一次拉取触发重新评估」由 cron.rs 单测钉死，本场景不覆盖跨天。
