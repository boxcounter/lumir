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
- 不改列表的调度规则或中文摘要；列表复用共享格式，英文每小时用单数。
- 不新增工具、不改 `cron_task_create` 参数、不改「定时任务」固定段正文。

## Impact

- 影响的 specs：`cron`（1 ADDED）。
- 影响的代码：`src/harness-panel.ts`、`src/harness-panel.css`、`src/cron-schedule.ts`、`src/cron-view.ts`、`src/copy-data.ts`、`文案-Copy.md`、`tests/visual/scenes/`（新增场景）。
- 验收面：`pnpm test`（copy 漂移门禁 + 单测）、`scripts/gate.sh visual`（结构断言与获准的中文像素基线）、
  `node scripts/acceptance/run.mjs --check`（套件自检，不跑真机）。
- 关联约束：不改写源文件铁律不受影响；信息卫生——场景 fixture 全合成。

## AI 入口

- `cron_task_create` 的参数与工具说明不变：`every_hours` 的 AI 入口已由 `add-cron-hourly-schedule-dec21` 落地
  （工具 schema 与「定时任务」固定段已含「每小时 / 每隔几小时用 every_hours」）。
- 本 change 是纯呈现修正，不新增工具、不改参数、不改固定段；`cron` 能力索引已含「every_hours 每 N 小时一次」，
  `lumir` skill 正文在起草期无需重新生成，归档时由归档包装器照常重新生成并 `--check`。

## 节点 2：归档记录

### 归档前：2026-12-23

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | `2298d595`，批准卡、待批行和列表使用同一份调度摘要 |
| released | 否 | 本批不打包 |
| machine PASS | 是 | 见下文；完整门禁、视觉用例、单测及评审记录存于 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/hourly-approval-card-dec23/` |
| native PASS | 不适用 | 纯前端展示，未改变原生交互与后端调度；本批为浏览器渲染及回归测试，不声称已做真机验收 |
| archived | 是 | `06bff01f`，归档审计 PASS，见归档后段 |

1. **批准依据**：Alex 2026-12-23「补上。」；同日 21:12「确认。」批准小时级创建卡排版。不改其他任务的调度行为。
2. **独立评审**：非作者 card-check 初评要求修复窄卡正文裁切，修订后复核通过。切换语言时待批行摘要也须更新；最终增量 `2298d595` 独立评审 clean / merge。评审摘要：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/hourly-approval-card-dec23/review-2298d595.md`。
3. **任务**：共 18 项，含基线与本记录；文案表和定向测试确认中英文、星期、每日、删除和语言切换。
4. **门禁**：`scripts/gate.sh quick` → `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`（退出码 0）。编排方在 `2298d595` 重跑 `scripts/gate.sh visual` → `GATE RESULT: 20/20 PASS（SKIP 0，沿用 0）`（退出码 0），见 `visual-2298d595.log`。3103 条单测通过、静态检查 419 个场景；9 条批准卡场景通过。四张中文基线与过目图逐字节相同；没有改动既有基线。
5. **规格对账**：本变更只向现行 cron 增加一条 requirement。归档前运行严格校验、归档对账与文档检查，读数见证据目录中的 `precheck.log`；队列条目与本次归档一并核销。

### 归档后：2026-12-23

- 归档提交 `06bff01f`。`node scripts/openspec-archive.mjs add-hourly-approval-card-schedule-dec23` 退出码 0，`Task status: ✓ Complete`，`Totals: + 1, ~ 0, - 0, → 0`。
- `归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 791 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- `node scripts/openspec-archive-check.mjs --archived add-hourly-approval-card-schedule-dec23` 退出码 0，`openspec-archive-check: PASS（openspec/changes/archive/2026-12-23-add-hourly-approval-card-schedule-dec23：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`。本次只有 ADDED，因此另逐字比对新增条款和 5 个场景，整段在现行 `cron` 规格中恰好出现一次。
- 机器与独立评审放行，归档前严格校验 36 项通过；归档前队列中该变更唯一，归档提交已核销。