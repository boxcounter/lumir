# Proposal: 小时级任务批准卡显示调度间隔与正确的注册提示

- Change ID: add-hourly-approval-card-schedule-dec23
- 日期: 2026-12-23
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: ADR 0015 第 6 条落地拆分（`add-cron-hourly-schedule-dec21`，已归档）的小时级调度语义；Alex 2026-12-23 原话「补上。」
- 依赖: 无（纯前端呈现修正；后端 `cron::create_preview` 已下发 `every_hours`，本 change 不碰后端）

## 先看这里

创建小时级任务时，批准卡的调度信息只显示相位时刻（`at`），不显示「每 N 小时」的间隔；且注册提示沿用每日口径
「今天不再触发 / 今天照常触发」——小时级任务不以「今天」为粒度，15:30 建「每小时」任务在 16:00 仍会触发，这两句
会误导用户。本 change 复用列表已有 D1467「每 N 小时（自 HH:MM 起）」，新增英文单数 D1479「Every hour」与一条小时级
注册提示 D1476，修正批准卡；
每日任务与删除任务的 DOM 文案逐字不变。

## Why

1. 后端 `cron::create_preview` 已下发 `every_hours`（`src-tauri/src/cron.rs:2914`），前端 `parseCronTaskPreview`
   不解析它，`renderCronTaskBlock` 只渲染 `at`——小时级批准卡的「时间」行只显示相位时刻。
2. 列表已解决同一问题：`src/cron-view.ts:143` 的 `frequencyLabel` 用 D1467「每 N 小时（自 HH:MM 起）」；批准卡缺这一条。
3. 注册提示 D534「今天已过点，注册后今天不再触发」/ D535「今天照常触发」是每日口径；`openspec/specs/cron/spec.md`
   的「注册时已过点则当日不补触发」场景明定小时级任务 15:30 注册 `skip_today=true`、16:00 照常触发——这两句对小时级不成立。
4. 行内摘要 `approvalArgsText`（工具行与决策后终态记录的参数格）同样只显示 `id + at`；决策后卡内键值块不保留，行内摘要
   是唯一持续可见的调度摘要，小时级须与卡内频率同源。

## What Changes

1. `src/harness-panel.ts`：`CronTaskPreview` 增 `every_hours`；`parseCronTaskPreview` 解析它（整数 1..=23，其余按缺席）；
   新增共享 `hourlyScheduleText`（`src/cron-schedule.ts`，列表与批准卡同源：英文单数 D1479 / 复数与中文 D1467）；
   `renderCronTaskBlock` 时间行改读它、注册提示按
   `every_hours` 分流（小时级 = D1476，每日 = D534/D535，删除 = D536 不变）；`approvalArgsText` 的调度工具分支改读同一份
   `cronScheduleLabel`（与卡内频率同源）。
2. `src/copy-data.ts` + `文案-Copy.md`：新增 D1476（小时级注册提示）与 D1479（英文单数调度摘要）；号段避让在途
   `add-cron-cross-vault-run-dec21` 的 D1473–D1475、D1477–D1478。
3. `tests/visual/scenes/cron-approval-card-schedule-dec23.spec.ts`：真实批准卡结构断言（小时级显示 D1467、每日不变、
   1200/700/560 宽无溢出、zh/en 两档）。
4. `openspec/specs/cron/spec.md`：ADDED 一条「小时级任务批准卡的调度与注册提示」requirement。

## Non-goals

- 不改调度逻辑、不改 `create_preview` 载荷形状、不改 `skip_today` 的计算（后端已算好，前端不重算）。
- 不改每日任务与删除任务的批准卡 DOM 文案。
- 不改列表的 `frequencyLabel`（已正确）。
- 不新增工具、不改 `cron_task_create` 参数、不改「定时任务」固定段正文。

## Impact

- 影响的 specs：`cron`（1 ADDED）。
- 影响的代码：`src/harness-panel.ts`、`src/copy-data.ts`、`文案-Copy.md`、`tests/visual/scenes/`（新增场景）。
- 验收面：`pnpm test`（copy 漂移门禁 + 单测）、`scripts/gate.sh visual`（结构断言场景）、
  `node scripts/acceptance/run.mjs --check`（套件自检，不跑真机）。
- 关联约束：不改写源文件铁律不受影响；信息卫生——场景 fixture 全合成。

## AI 入口

- `cron_task_create` 的参数与工具说明不变：`every_hours` 的 AI 入口已由 `add-cron-hourly-schedule-dec21` 落地
  （工具 schema 与「定时任务」固定段已含「每小时 / 每隔几小时用 every_hours」）。
- 本 change 是纯呈现修正，不新增工具、不改参数、不改固定段；`cron` 能力索引已含「every_hours 每 N 小时一次」，
  `lumir` skill 正文在起草期无需重新生成，归档时由归档包装器照常重新生成并 `--check`。