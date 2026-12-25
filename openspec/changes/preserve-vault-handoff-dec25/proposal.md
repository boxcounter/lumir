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

待实现和独立验证；本次不打包。
