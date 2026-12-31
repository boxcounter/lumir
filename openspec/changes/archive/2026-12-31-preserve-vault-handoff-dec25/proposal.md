# Proposal: 让切库、备份、恢复及迟到结果只影响发起它们的对象

- Change ID: preserve-vault-handoff-dec25
- 日期: 2026-12-25
- 节点 1：Alex 在审阅《数据保全设计》《综合诊断与治理顺序》后回复「采纳你的建议。」（A / A / A）。本提案记录该已裁决方案，不扩展用户行为。

## Why

打开 B 后按当前库清理 A 的相对路径可能删错同名备份；旧恢复提示也可能删掉用户后来产生的工作备份。恢复和外部更新的应答可能跨越切库、重开或输入。依据：`src/main.ts` 的 switchToVault / applyVault、`src/save-controller.ts` 的 noteVaultReset / restoreBackup / dispatchExternalChange、`src-tauri/src/commands.rs` 的 recovery_discard。合成两库对照和同库乱序由第三阶段实验复现。

## What Changes

- 切换后仅清理明确放弃的源记录。清理异常保留新库并提示，不回切。等待期间的新编辑优先，过时的确认不能套用。
- 允许继续编辑；待恢复内容与工作备份有不同归属，最多另存一份待处理记录。正文与基准一次读，不能静默覆盖新输入。
- 过期文件事件、粘贴和任务结果不得写入、打开或定位别的对象。同一文档内粘贴仍沿用实时选区。

## Non-goals

不迁移整个备份目录，不建立版本历史，不改变模型策略、退出许可、正式发布条件或内存门槛。不改变用户未明确同意的文件内容。

## Impact

涉及 vault-workspace、fs-io、clipboard-image-paste、cron。复用原有切换入口、恢复目录和冲突保护。测试仅用合成资料库。

## 节点 2：归档记录

**以下 2026-12-26 一段为当时的候选读数，不是归档放行**（「当前为候选」只适用于这一段；本次放行见「归档前：2026-12-31」）。2026-12-26 核对。以下证据位置均相对主仓，日志不入库。

| 状态 | 结论与证据 |
|---|---|
| implemented | 是。产品实现及三方复核截至 `ea8972d4`；后续至 `346d5eef` 未更改产品代码、前端单测、视觉场景和性能测量器；治理与验收脚本有改动。见 `.local/reports/data-safety-20261225.irbYtI/独立评审与反例.md`。 |
| released | 否，本批未打包或发布。 |
| machine PASS | 视觉档通过，完整性能未通过。`346d5eef` 的 `bash scripts/gate.sh visual`：`GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0；浏览器内部 3,693 项通过、23 项跳过。`.local/reports/phase4-check-20261226.EwB1Fu/visual.log`。只有 1 MiB 读取和解码有本批读数；原性能判据因缺冷启动、按键到帧与驻留内存退出 1，见同目录 `metrics-status.log`。 |
| native PASS | 否。`08e-crash-pending-old-keeps-new` 与 `19b-vault-switch-discard-keeps-other-vault-backup` 均缺硬停机后的原生结果。`.local/reports/phase4-check-20261226.EwB1Fu/disk-bridge-checked.log` 仅验证真实后端文件及误删反例；另两项正常退出场景不替代。 |
| archived | 否。保留活动提案和现行规格，待完整放行后再做正式归档及事后审计。 |

预演范围：`.local/reports/phase4-rehearsal-20261226.f3c3aR/content.log`、`preview.log` 与 `preview-strict.log`。只在无 Git 历史的临时副本合入四份增量。4 条新增、1 条修改的 71 段逐条一致，其余 79 条需求未变；生成后的技能正文无变化，题集检查通过。该记录不代替正式归档、归档后审计或原生证据。

### 归档前：2026-12-31

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 产品实现截至 `ea8972d4`，在 master。之后同面有 `754c307d`（冷启动由通知拉起时先等启动装载，触及 `src/main.ts` 的 cron 切库入口）与 `7e792a59` / `11843e84`（废纸篓改进程内调用，触及 `src-tauri/src/fs_io.rs`）；两者属其他修复，交本次评审核对是否影响本 change 的合同 |
| released | 否 | 本批不打包 |
| machine PASS | 否：25/26，唯一 FAIL 为常驻内存，Alex 2026-12-31 裁决不挡本次归档 | 本 worktree（基于 master `4104d8fc`）`bash scripts/gate.sh all`：`GATE RESULT: 25/26 PASS（SKIP 0，沿用 0）`，退出码 1，日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-gate-all-vault.log`。唯一 FAIL 是 perf-thresholds 的常驻内存（max 264.72MB > 250MB）；Alex 2026-12-31 裁决「不挡，我们在另一个会话里专项处理」，交接 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/handoff-resident-memory-20261231.md`。本批正式性能四项读数齐：冷启动 median 141.74ms、按键到帧 fastMedian 10.50ms、打开 1MB p95 0.31ms、常驻内存 max 264.72MB。视觉回归 1212 passed、18 skipped。 |
| native PASS | 是 | 打包测试版（固定标识，二进制构建时间 2026-12-30 23:15，晚于 `7e792a59` 23:06 与 `4e9a03eb` 23:14:56；之后唯一产品面提交 `11843e84` 23:24 只加源码守卫测试、改注释与 `Cargo.toml` 注释，不改运行逻辑）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-crash/08e-crash-pending-old-keeps-new/status.txt` = PASS；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-crash/19b-vault-switch-discard-keeps-other-vault-backup/status.txt` = PASS。两次「硬停机后重启」由套件 `stopApp` 发 SIGTERM 再兜底 SIGKILL；产品未装信号处理，进程不走退出路径，等价硬停机。 |
| archived | 否：待归档 | — |

**2.2c 反向必红与恢复判绿**（同一批、同一构建）：各造一份只改一条判据的临时副本（用后已删，不入库）。

- 08e：把「丢弃后旧正文已移除」改成「旧正文仍在」→ `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-crash/999r-08e-redcheck-dec31/status.txt` = FAIL（期望含 `PENDING-OLD-8E`，实际备份里只有新正文）。原场景同批 PASS。
- 19b：把「切换后恢复目录只剩 1 份」改成「仍有 2 份」→ `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-crash/999r-19b-redcheck-dec31/status.txt` = FAIL（期望 2，实际 1）。原场景同批 PASS。边界：这份反向副本只验证了「恢复目录文件个数」这一条计数判据会判红；19b 里真正能区分新旧实现的是另两处判据——等 A 的备份被清掉（`/Users/boxcounter/Code/Boxcounter/lumir/.agents/worktrees/vault-handoff-close-dec31/scripts/acceptance/scenarios/19b-vault-switch-discard-keeps-other-vault-backup.md` 第 85 行）与留下的是 B 的备份（同文件第 98–99 行），它们没有单独造反向副本。
- 日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-31-crash-1798725829665.log`。

1. **方案已批准**：节点 1（Alex「采纳你的建议。」A / A / A，见头部）。性能项：Alex 2026-12-31 裁决内存超阈不挡本次归档。实施期无扩 scope。
2. **独立评审**：此前三方复核截至 `ea8972d4`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/data-safety-20261225.irbYtI/独立评审与反例.md`）。本批非作者 reviewer（`reviewer-vault`）在 tip `aa10b199` 结论 merge-with-nits，即 clean / merge，无 P1 / P2；其 P3 记录类意见已在下一提交补改（只改记录文字），fs-io delta 第 7 行措辞一条记为后续，补改后复核见归档后段。
3. **tasks**：全部勾选。
4. **门禁与真机证据**：见上表。
5. **规格对账（归档前读数，2026-12-31）**：有 delta（`specs/` 下 clipboard-image-paste / cron / fs-io / vault-workspace）。`node scripts/openspec-archive-check.mjs` → `openspec-archive-check: PASS（扫过 4 份 delta，1 条 MODIFIED，对比 51 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`；归档跟踪队列本 change 恰一条。

### 归档后：2026-12-31

- 补改后复核：非作者 reviewer（`reviewer-vault`）在 tip `4a1fa4a2` 确认 clean / merge，可以归档；顺带指出 `4e9a03eb` 时间应为 23:14:56（仍早于构建时间 23:15，结论不变），已在本段提交改正。
- 归档提交 `edc86820`：四份 delta 并入 `openspec/specs/{clipboard-image-paste,cron,fs-io,vault-workspace}/spec.md`。
- `node scripts/openspec-archive.mjs preserve-vault-handoff-dec25` 退出码 0：`Totals: + 4, ~ 1, - 0, → 0`；`Change 'preserve-vault-handoff-dec25' archived as '2026-12-31-preserve-vault-handoff-dec25'.`。
- 修链与门禁：`归档后修链 0 处（扫过 7 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。四个 capability 均为既有 capability，无新建、无 `TBD` Purpose。
- `node scripts/openspec-archive-check.mjs --archived preserve-vault-handoff-dec25` 退出码 0：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-31-preserve-vault-handoff-dec25：1 条 MODIFIED，对比 51 段；人工恢复 0 段，声明认领 0 段）`。
- `docs/backlog.md` 归档跟踪队列本条目随归档核销，空的队列标题一并删除。
- 后续：fs-io 备份位置一条的措辞（评审 P3-3）不在本次改，留给下一次触及 fs-io 的 change。
