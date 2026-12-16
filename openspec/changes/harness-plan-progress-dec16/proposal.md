# Proposal: harness 进展条——计划清单与子任务调度状态合一

- Change ID: `harness-plan-progress-dec16`
- 日期: 2026-12-16
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 方向来源：Alex 已裁决「新增计划工具；可推翻 harness-subagents 里『单前台 run 只住对话流』的规则」（经 lead 转述）。节点 1：按 Alex 已裁决方向开工，原话待 lead 补录。

## Why

现状下 harness 的调度状态散在多处：后端没有计划工具；子代理入口在对话流 `task` 行与 composer 上方「任务」控制区之间按条件跳（`taskAreaRuns`）；并行时两处重复列出且都带停止；窄宽下状态被截成「运行…」、停止挤成竖排；展开显示的是模型名与 token 而非进度；`steps` 后端保留 20 条只显示 1 条；`denied_calls` 不显示。用户看不到「模型打算做什么、做到哪」。

## What Changes

1. 新增 `update_plan` 工具（全量替换、三态、`content`/`activeForm`/`status`），计划进事件与会话快照，ts-rs 导出。（harness 新增 2 条 requirement）
2. 前端在 composer 正上方做唯一常驻的**进展条**：折叠一行（当前项 `activeForm` + `n/m` + 子任务数 + 待批数），待批/失败变色并自动展开；展开为计划清单 + 子任务段；子任务点开看最近 3 至 5 步、摘要、被拒调用、停止，模型名与用量收到详情末尾。
3. **推翻** `harness-subagents`「任务面板与子代理可见面」中「单个前台 run 只住对话流、控制区不出现」的规则：改为进展条统一承载；对话流 `task` 行退化为只读指针，不带停止。（MODIFIED）
4. 更新 `lumir` skill 与系统提示词，让模型在多步任务里维护计划。

## Non-goals

- 不做计划编辑 UI（用户不改计划，只看与停子任务）。
- 不改子代理运行、批准、用量记账语义；不改后台通知与自动唤醒。
- 不做兼容层：旧控制区组件整体删除，无存量读者。
- 不改 eink 焦点规则、撤回钮与消息操作行（由其他 change 承担）。

## Impact

- specs：`harness-subagents`（MODIFIED 1 条）、`harness`（ADDED 2 条）。
- 代码：`src-tauri/src/harness/{tools,events,session,turn}.rs`、`src/harness-panel.ts` 与 `src/harness-panel.css` 的任务区、`src/bindings/**`、`scripts/gen-lumir-skill.mjs` 及生成物。
- 测试与基线：Rust 单测、前端单测、`tests/visual` 场景；harness 面板整页基线预计变化，更新前出新旧截图交 Alex 过目。
- 验收套件：新增场景。

## 节点 1：待补录

裁决方向见上；实现按方向推进，基线 `--update` 仍留给 Alex。
