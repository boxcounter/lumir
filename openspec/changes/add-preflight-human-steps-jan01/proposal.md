# Proposal: 开工预检、人工步骤段与测试版固定身份

- Change ID: add-preflight-human-steps-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草与实现）
- 节点 1：Alex 2027-01-01 对方案原型（三项改动演示页与配套伪 diff，主仓 `.local/reviews/preflight-human-steps-jan01/`）的原话：「3项都做」。覆盖下文 What Changes 的三项，含 AGENTS.md「专用测试版按需使用」条补一句固定身份纪律。

## Why

2026-12-30 夜里的无人值守任务做完代码才去真机验收。测试版在新 worktree 路径下，应用访问授权按可执行文件路径记，是新身份，弹框无人点，超时，场景拖到第二天。要人做的事没在开工时列出来，也没有工具能在开工时告诉 agent「哪些程序还没批」。

## What Changes

零产品行为变更：不改 `src/**`、`src-tauri/**`，不改任何 living spec，只改验收工具脚本、文档门禁与流程文档。

1. **开工预检**：新增 `scripts/acceptance/preflight-human-steps.mjs`（主干，不含 harness 专有名词）、能力端口 `scripts/acceptance/lib/consent-port.mjs`（含「未知」兜底）、适配注册表 `scripts/acceptance/drivers/index.mjs` 与 DSH 适配 `scripts/acceptance/drivers/dsh/consent.mjs`（只读授权存储；读不懂报「未知」，不报「已批」）。五种状态、汇总行、退出码 0 / 3 / 2。
2. **人工步骤段 + 文档门禁**：新增 `scripts/human-steps-check.mjs`（+ 自测），接入 `scripts/docs-check.sh` 第 12 条；只查活跃 change。`docs/process/openspec-workflow.md` 新增「人工步骤」节，`docs/process/templates/tasks.md` 加空段示例。活跃的 `trim-resident-memory-jan01` 补段（其 5.3 真机已于 2027-01-01 完成）并随之进归档跟踪队列。
3. **测试版固定身份**：新增 `scripts/acceptance/stage-test-build.mjs`（+ 自测）与共用判据 `scripts/acceptance/lib/test-build.mjs`；`build-bundle.mjs` 末尾写构建指纹记录；`lib/app.mjs` 从固定位置起 `.app` 前比对指纹，不一致拒启动（退出码 2）。README「单机无人值守验收」「实例 flavour」改写；AGENTS.md 补一句固定身份纪律。

DSH 专有细节（读哪个文件、身份公式、分组规则）只写进 `docs/process/harness/dsh.md`「授权预检的适配」节。

## Non-goals

- 不替人批准、不发起授权申请；预检只读。
- 不识别系统级授权（通知权限、控制 Finder）。
- 门禁只查段在不在、格式对不对，不查内容对不对；不回溯已归档 change。
- 不改套件对非固定位置 `.app` 的既有启动路径；不在转接驱动上补暂停。

## Impact

无 capability 的 spec 增量，因此没有 `specs/` 目录（`skip_specs: true`）。不影响用户可见功能，AI 入口豁免（见 tasks）。

## 节点 2：归档记录

未归档。待非作者评审。
