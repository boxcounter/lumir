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

**当前为候选，不是归档放行。** 2026-12-26 核对。以下证据位置均相对主仓，日志不入库。

| 状态 | 结论与证据 |
|---|---|
| implemented | 是。产品实现及三方复核截至 `ea8972d4`；后续至 `346d5eef` 未更改产品代码、前端单测、视觉场景和性能测量器；治理与验收脚本有改动。见 `.local/reports/data-safety-20261225.irbYtI/独立评审与反例.md`。 |
| released | 否，本批未打包或发布。 |
| machine PASS | 视觉档通过，完整性能未通过。`346d5eef` 的 `bash scripts/gate.sh visual`：`GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0；浏览器内部 3,693 项通过、23 项跳过。`.local/reports/phase4-check-20261226.EwB1Fu/visual.log`。只有 1 MiB 读取和解码有本批读数；原性能判据因缺冷启动、按键到帧与驻留内存退出 1，见同目录 `metrics-status.log`。 |
| native PASS | 否。`08e-crash-pending-old-keeps-new` 与 `19b-vault-switch-discard-keeps-other-vault-backup` 均缺硬停机后的原生结果。`.local/reports/phase4-check-20261226.EwB1Fu/disk-bridge-checked.log` 仅验证真实后端文件及误删反例；另两项正常退出场景不替代。 |
| archived | 否。保留活动提案和现行规格，待完整放行后再做正式归档及事后审计。 |

预演范围：`.local/reports/phase4-rehearsal-20261226.f3c3aR/content.log`、`preview.log` 与 `preview-strict.log`。只在无 Git 历史的临时副本合入四份增量。4 条新增、1 条修改的 71 段逐条一致，其余 79 条需求未变；生成后的技能正文无变化，题集检查通过。该记录不代替正式归档、归档后审计或原生证据。
