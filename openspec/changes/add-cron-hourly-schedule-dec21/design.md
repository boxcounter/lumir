# Design: add-cron-hourly-schedule-dec21

## 1. 应触发时刻模型（唯一调度真源）

一个任务的应触发时刻集合由 `at` 与 `every_hours` 派生，`schedule_of` 之外不得再抄一份派生逻辑：

- 缺省 `every_hours`（每日任务）：当天只有 `at` 一个时刻。
- `every_hours: N`（小时级）：当天时刻 = `at_minutes + k*N*60`（k = 0,1,2,…），取 `< 1440`（`23:59` 之内）的全部值。
- **逐日从 `at` 重新起算**：跨午夜不延续（`at=09:00`、`every_hours=2` 当天最后时刻是 23:00，次日仍从 09:00 起，
  不出现 01:00、03:00）。
- 时刻的 `days` 过滤按该时刻所在本地日期的 weekday 判。

`at` 的分钟分量就是所有时刻的分钟对齐（`at=09:30`、`every_hours=1` ⇒ 09:30、10:30、…）。`parse_at` 保持现有严格形态
（恰好 5 字符），不扩展；`every_hours` 校验见下。

## 2. 判定函数与「只补最近一次」

`decide` 的输入在现有 `CheckInput`（`at_minutes`、`days`、`now`、`last_fired`、`paused`）上加 `every_hours`，输出仍是
`NotDue / Done / Fire` 三档：

1. `paused` ⇒ `NotDue`。
2. 算「最近一个已过点的应触发时刻」`m = latest_due_moment(task, now)`：在**今天**、weekday ∈ `days`、且 `m ≤ now` 的时刻里
   取最大的；不存在（今天不在 `days`，或 `at` 尚未到）⇒ `NotDue`。
3. `last_fired == Some(m.key)` ⇒ `Done`；否则 ⇒ `Fire`（把 `m` 作为本次派发时刻，`m.key` 作为新的 `last_fired`）。

「只补最近一次」是这条 `latest_due_moment` 的直接结果：`m` 之前被错过的时刻永远小于 `m`，不会被选中，也就不会被逐个补发。
跨日不补 = 只在**今天**找 `m`（与现有「跨日不补」一致）。`latest_due_moment` 与 `next_fire`（列表用）共用同一份时刻集合
派生，避免两份调度逻辑。

`due_now` 的现有签名（`days` + `at_minutes`）被 `latest_due_moment` 取代，但 `plan_reload` 的种子判据与 `decide` 用**同一个**
`latest_due_moment`，不各写一份。

## 3. 去重状态：时刻键 + schema 升 2

`CronTaskRecord.last_fired` 从 `YYYY-MM-DD` 改为 `YYYY-MM-DD HH:MM`（本地日期 + 时刻，串形态，仍然不用 `serde` 时间类型——
与现有 `LocalNow.date` 同口径）。`STATE_VERSION` 从 1 升为 2；`load_state` 的版本判据不变（`version != STATE_VERSION` ⇒
无状态 + warning），因此旧档自动落入既有「版本不符」分支，零迁移代码。

后果与边界：升级当天，旧档 `last_fired == 今日日期` 的任务在新判据下视为未触发，最多对「最近一个已过点的应触发时刻」再触发
一次（`notify-then-run` 多一条通知、`run-then-notify`/`silent-run` 多一次运行），不是 24 次；次日起正常。旧档的 `session_id`、
`notices`、`runs`（第 1 环新段，旧档本就缺失读作空）不受影响——只有 `last_fired` 语义变了，而它随版本号整体作废。

种子（注册 / 恢复写种子）改为「写 `last_fired = latest_due_moment(now).key`」：注册/恢复时若今日已有已过点时刻，写最近一个，
已过时刻不补发、下一时刻起正常；未过点则不写。这使 `plan_reload` 的 `due_now` 分支自然改成 `latest_due_moment`。

通知台账 `notices` 的 `date` 字段**保持日期粒度**（它的消费者是跨进程点击的「是否跨天」判据，与去重无关），不改。

## 4. token 用量与错过次数进运行记录

`RunRecord` 加两个可选字段（`skip_serializing_if` 缺省不落盘，旧文件读作缺省）：

- `usage: Option<{input_tokens: u64, output_tokens: u64}>`：运行终态回执时，由 lib.rs 侧读该次运行的会话用量差——
  `new` 会话取会话总量，`dedicated` 会话取「相对上次运行终态」的增量（专用会话跨次累计，必须取差，否则会重复计数）。
  `notified` 记录、未到模型调用即失败的运行、以及未来脚本任务缺省。
- `missed: Option<u64>`：只补最近一次时被跳过的更早时刻数（`latest_due_moment` 与 `last_fired` 之间的时刻个数；无 `last_fired`
  时是当天已过点时刻总数减一）。只在 `> 0` 且来源为 `scheduled` 时落盘。

「今日 token 用量」是派生读数：对 `runs` 里 `started_at` 落在今天（本地日期）的记录求和，后端在只读查询里算好给前端与
`cron_task_list`，不另存累计字段（避免第二个真源，REVIEW.md「同一语义两处真源」）。

## 5. 下一次触发与列表

`next_fire` 改为在时刻集合上找「> now 的最小时刻」（今天未过点的，或未来某天 `days` 命中的首个时刻）。小时级任务的调度摘要
显示「每 N 小时（自 HH:MM 起）」，下一次触发显示最近一个未过点的时刻。列表与 `cron_task_list` 共用同一个只读查询
（第 1 环已定），本 change 只在该查询的输出上加 `every_hours`、今日 token 用量、运行记录的 `usage`/`missed`。

## 6. DST / 回拨边界（沿用现有口径，只改粒度）

现有「当日去重挡第二次 / 回拨最多抑制当天一次」的 DST 处理随 `last_fired` 变时刻粒度自然成立：同一时刻的重复出现由
`last_fired == m.key` 抑制；回拨到过去只可能抑制最近一个已过点时刻，不再按「当天」整体抑制。小时级任务在 DST 跳变日
可能出现一个不存在的整点（跳过）或一个重复整点（去重抑制第二次），与「每日任务在不存在/重复时刻」的既有口径同族，
不新增特判。

## 7. 校验与工具

`every_hours` 校验放单条任务校验（装载期与工具同一实现、同一文案）：整数、`1..=23`；非法（非整数、`0`、负数、`>23`）丢弃
该任务 + `cron_task_invalid(field = every_hours)`，与 `at` 同口径（不回落——频率是核心设定）。`CronTaskDraft` 加 `every_hours`
（`from_args` 读、`item()` 只写给出的键，缺省不落盘，与 `days`/`delivery`/`session` 同纪律）。诊断事件加 `every_hours` 字段
（不记 `prompt`）。
