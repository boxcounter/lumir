# Design: add-hourly-approval-card-schedule-dec23

## 1. 现状与契约

批准卡数据链（事件与快照两条入口同源同形）：`cron::create_preview`（`src-tauri/src/cron.rs:2883`）产出载荷，
字段含 `op` / `id` / `at` / `days` / `every_hours` / `delivery` / `session` / `vault` / `prompt` / `skip_today`；
前端 `parseCronTaskPreview`（`src/harness-panel.ts`）宽容解析后交 `renderCronTaskBlock` 渲染两列键值 + prompt 全文 +
注册日提示，`approvalArgsText` 产出行内摘要（工具行与决策后终态记录的参数格）。

现状缺口：`CronTaskPreview` 没有 `every_hours`，`renderCronTaskBlock` 的「时间」行只渲染 `at`；注册提示无条件用每日口径
D534/D535；`approvalArgsText` 只渲染 `id + at`。

## 2. 修复方案

### 2.1 解析 `every_hours`

`CronTaskPreview` 增 `every_hours?: number | undefined`；`parseCronTaskPreview` 只接受 `1..=23` 的整数（与后端
`parse_every_hours` 同域），其余（`null` / 缺键 / 非整数 / 越界）按缺席处理——宽容解析不伪造。

### 2.2 共享调度要素标签 `hourlyScheduleText`

新增 `src/cron-schedule.ts` 的 `hourlyScheduleText(everyHours, at)`，小时级与每日同一取值点，列表（`frequencyLabel`）与批准卡
（`cronScheduleLabel`）共用——REVIEW.md「同一语义两处真源」条：卡内频率与行内摘要 MUST 同源。取值：英文单数（N=1）用
D1479「Every hour (from HH:MM)」，复数英文与中文用 D1467「每 N 小时 / Every N hours」；`at` 缺席返回 `undefined`。

### 2.3 注册提示分流

`renderCronTaskBlock` 的注册提示按 `every_hours` 分流：删除 = D536 不变；`skip_today` 缺键 = 不伪造；小时级 = D1476；
每日 = `skip_today` 布尔值选 D534/D535。小时级不以「今天」为粒度，D1476 说「创建前错过的不会补跑，从下一个计划时间开始」，
不计算具体时刻、不改调度。

### 2.4 行内摘要同源

`approvalArgsText` 的调度工具分支改读 `cronScheduleLabel`（内部用 `hourlyScheduleText`）：小时级显示 `id + 小时级调度摘要`，
每日仍 `id + at`。决策后卡内键值块不保留，行内摘要是唯一持续可见的调度摘要，因此必须携带小时级间隔。
小时级调度摘要是 chrome 文案、随语言变化，而 `argsText` 初次生成后缓存；`relabelApproval` 对小时级创建条目
（`cronTask.every_hours` 在场）用 `approvalArgsText(pending)` 重算缓存，使行内摘要随语言切换重取（任务原始 id 不译文）。

### 2.5 窄卡适配（只作用域小时级创建）

小时级创建卡带 `data-cron-hourly` 标记（`appendApproval` 在 `every_hours` 在场时加），CSS 据此做局部适配：
`container-type: inline-size`（按卡实际可用宽度而非窗口宽）+ `@container` 窄列下键值改上下排；标题 `overflow-wrap: break-word`
（长工具名 `cron_task_create` 可折）；`dd` 改 `break-word`（时刻 `09:00` 不被拆）；按钮 `flex-wrap: wrap` + `white-space: nowrap`
（整词不拆、整颗换行）。每日与删除卡不带标记，布局与文案不变。

## 3. 文案

D1476（号段避让在途 `add-cron-cross-vault-run-dec21` 的 D1473–D1475、D1477–D1478）：
zh「创建前错过的不会补跑，从下一个计划时间开始」/ en「Runs start at the next scheduled time. Earlier runs are skipped.」。
「计划时刻」指通过 `at` 相位 + `every_hours` 间隔 + `days` 过滤的应触发时刻，与后端 `next_fire` 同一语义，前端不重算。
D1479：英文单数「Every hour (from {time})」/ zh「每 1 小时（自 {time} 起）」（中文无单复数区分，恒用 D1467，本列仅备查）。

## 4. 视觉断言（结构断言 + 像素基线）

新增 `tests/visual/scenes/cron-approval-card-schedule-dec23.spec.ts`：
- 小时级批准卡「时间」行显示调度摘要（zh 每 N 小时 / en 单数 Every hour / 复数 Every N hours），注册提示为 D1476；
- 每日批准卡「时间」行仍只显示时刻，注册提示仍为 D534/D535；删除卡任务 / 时间 / 删除提示不变；
- 1200 / 700 / 560 三种视口宽下整卡（含标题、按钮、时间行）无横向溢出；560 下频率块与按钮块分别截图；
- zh / en 两档语言 + 运行期语言切换（⌘⇧L）各跑一遍；间隔 4 小时、指定星期、skip_today=false 覆盖。

反向必红（REVIEW.md「断言等价于子串 / 读不到当成空」条）：临时撤掉 `hourlyScheduleText` 的小时级分支（时间行退回 `at`）
与 `data-cron-hourly` 标记（窄卡 CSS 失效）后，场景分别转红，随后恢复。

像素基线：Alex 2026-12-23 21:12「确认。」批准小时级三宽中文排版，本场景新增 4 张——`hourly-zh-1200.png` /
`hourly-zh-700.png`（整卡）、`hourly-zh-560-schedule.png` / `hourly-zh-560-actions.png`（560 分调度区与按钮区，防卡片过高被裁）。
经 `scripts/visual/run.sh --update` 生成；生成时逐张核对与 `.local/reviews/impl-hourly-approval-card-dec23/` 下过目原图同排版，
既有基线零变化。