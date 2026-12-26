# Proposal: 使定时任务运行记录的类型符合实际缺省字段

- 日期：2026-12-26
- 节点 1：按 `AGENTS.md` 的确定性缺陷自决口径处理。已实测后端输出在严格类型检查下无法赋给现有声明。不改变产品设定、交互或传输协议。

## Why

`cron_list` 使用 `CronTaskSummary::to_json`。`run_json` 在没有落地位置、用量、错过次数或跨库显示名时省略相应字段。视图已处理缺省值，但 `CronRun` 要求这些键存在，常用测试夹具也总补 `null`，因而类型检查不能按真实输入约束读取者。

## What Changes

只对齐这四个可能缺席的字段。让现有面板单测使用真实缺省形态，同时保留显式空值对照。对序列化样本用严格类型与现有视图验证，不增加运行时转换。

## Non-goals

不调整调度、策略、通知、跨库归属、存储、面板行为或生成系统。不把配置表、状态通知和查询结果合并成一套机制。

## Impact

仅 TypeScript 类型声明和测试，用户可见输出不变。

## 节点 2：归档记录

本地证据在主仓 `.local/reports/cron-contract-20261226.3brpae/`。`snapshot.rs` 用现有 Rust 库创建状态、落盘、重新读取并调用真实 `CronTaskSummary::to_json`。九项合成任务、十条记录，包含空历史、通知、运行中、失败、重试、脚本和定位信息。没有运行任何任务。

测试判据缺口：旧的单测夹具总补空值，未覆盖键缺席的正常返回。原声明在 `wire-before.log` 与 `fixture-before.log` 中均报错。两个语言版本的视图模型能正确处理两种形态（`render.log`）。未实跑桌面或通知，不能由此推出原生验收通过。

### 归档前对账

- 批准依据见节点 1。仅调整类型和单测，转译的 JavaScript 未变（`js-equivalence.log`）。无 UI、权限、运行逻辑或交互变化；原生验收对本项不适用。
- 非作者独立评审在 `3dc0a1d3a8fb2b2de56d3b54ed6a3394bc7f4a17` 的结论为 clean / merge。主控另核对 46 项专项测试、11 组合法与 11 组非法输入，及错误库名反例还原（`verified.log`、`type-controls.log`、`wrong-vault.log`、`restored-view.log`）。
- 同一提交的 `bash scripts/gate.sh visual`：`GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0（`visual.log`）。原有基线未改。
- 本项无规格增量；全库归档检查扫过 4 份其他增量、1 条 MODIFIED、51 段，无静默丢失；严格校验 39 项通过。只在本地归档，不覆盖其他提案。

### 归档后审计

- 归档提交 `0060e0e67d3f850c8fddac7bc2ea43b36668cd72`，包装器结果：`Change 'align-cron-run-fields-dec26' archived as '2026-12-26-align-cron-run-fields-dec26'.`。
- `openspec-archive: 归档后修链 0 处（扫过 2 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 2026-12-26 15:11:45 +0800，`openspec-archive-check: PASS（openspec/changes/archive/2026-12-26-align-cron-run-fields-dec26 没有 specs/ 增量，无需对账）`，退出码 0。日志见上述目录的 `archive.log` 与 `archive-audit.log`。仅本地已归档，未合并、未发布。
