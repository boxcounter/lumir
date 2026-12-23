# Design: add-cron-hourly-schedule-dec21

## 1. 应触发时刻模型（唯一调度真源）

一个任务的应触发时刻集合由 `at` 与 `every_hours` 派生，`schedule_of` 之外不得再抄一份派生逻辑：

- 缺省 `every_hours`（每日任务）：每天只有 `at` 一个时刻。
- `every_hours: N`（小时级）：以 `at` 为相位、每隔 `N` 小时的**连续均匀网格**——`at + k × N` 小时（k 为整数，跨日连续）。
  `at` 的角色是「相位与分钟对齐」（决定网格落在哪些时刻），不是当天起点。例：`at=09:00`、`every_hours=4` ⇒
  …01:00、05:00、09:00、13:00、17:00、21:00、次日 01:00…；`at=22:00`、`every_hours=4` ⇒ 02:00、06:00、10:00、
  14:00、18:00、22:00；`every_hours=1` ⇒ 每个整点。
- 时刻的 `days` 过滤按该时刻所在本地日期的 weekday 判。

`at` 的分钟分量就是所有时刻的分钟对齐（`at=09:30`、`every_hours=1` ⇒ 09:30、10:30、…）。`parse_at` 保持现有严格形态
（恰好 5 字符），不扩展；`every_hours` 校验见下。

**边界（实现时注意）**：`every_hours` 不整除 24（如 5、7、9、10、11）时，连续网格的**每日时刻会逐日漂移**（`at=00:00`、
`every_hours=5` 次日时刻是 05:00、再次日 10:00…）。常见取值 1/2/3/4/6/8/12 都整除 24，每日时刻固定。是否约束到「整除 24
的取值」是价值裁决，见 proposal「需要裁决的事项」补充项；本 spec 按纯网格（不约束）写。

## 2. 判定函数与「只补最晚一个」

`decide` 的输入在现有 `CheckInput`（`at_minutes`、`days`、`now`、`last_fired`、`paused`）上加 `every_hours`，输出收窄为
`NotDue / Fire` 两档（`Done` 不再单独产出——「该时刻已触发」被 `last_fired` 的严格大于语义自然覆盖）：

1. `paused` ⇒ `NotDue`。
2. 在时刻集合里找「最晚一个满足 `f 所在本地日期 = 今天`、`last_fired < f ≤ now`、`weekday(f) ∈ days`」的 `f`；不存在 ⇒
   `NotDue`。
3. 存在 ⇒ `Fire(f)`（把 `f` 作为本次派发时刻，`f` 的时间戳作为新的 `last_fired`）。

「今天之内只补最晚一个」是这条的直接结果：`f` 之前被错过的**今天**时刻严格小于 `f`、永远不被选中，也就不被逐个补发。
昨天及更早的应触发时刻因「本地日期 = 今天」的条件被整段排除，不补、不计入 `missed`。「错过的时刻数」由 `f` 与 `last_fired`
之间的**今天**时刻个数派生（见 §4）。`latest_due_moment` 与 `next_fire`（列表用）共用同一份时刻集合派生，避免两份调度
逻辑。`plan_reload` 的种子判据与 `decide` 用**同一个** `latest_due_moment`，不各写一份。

## 3. 去重状态：时刻键 + schema 升 2

`CronTaskRecord.last_fired` 从 `YYYY-MM-DD` 改为 `YYYY-MM-DD HH:MM`（本地日期 + 时刻，串形态，仍然不用 `serde` 时间类型——
与现有 `LocalNow.date` 同口径），语义是「最近一次已派发或已播种的应触发时刻」——早于等于它的所有时刻都不再派发（单调高水位）。
`STATE_VERSION` 从 1 升为 2；`load_state` 的版本判据不变（`version != STATE_VERSION` ⇒ 无状态 + warning），因此旧档自动落入
既有「版本不符」分支，零迁移代码。

后果与边界：升级当天，旧档 `last_fired == 今日日期` 的任务在新判据下视为未触发，最多对「最晚一个已过点的应触发时刻」再触发
一次（`notify-then-run` 多一条通知、`run-then-notify`/`silent-run` 多一次运行），不是 24 次；次日起正常。旧档的 `session_id`、
`notices`、`runs`（第 1 项新段，旧档本就缺失读作空）不受影响——只有 `last_fired` 语义变了，而它随版本号整体作废。

种子（注册 / 恢复写种子）改为「写 `last_fired` = 最晚一个 ≤ 现在的应触发时刻」：注册/恢复时若已有已过点时刻，把「现在及
之前的所有应触发时刻」视为已播种，已过时刻不补发、下一未来时刻起正常；未过点则不写。这使 `plan_reload` 的 `due_now` 分支
自然改成 `latest_due_moment`。

通知台账 `notices` 的 `date` 字段**保持日期粒度**（它的消费者是跨进程点击的「是否跨天」判据，与去重无关），不改。

## 4. token 用量与错过次数进运行记录

`RunRecord` 加两个可选字段（`skip_serializing_if` 缺省不落盘，旧文件读作缺省）：

- `usage: Option<{input_tokens: u64, output_tokens: u64}>`：运行终态回执时，由 lib.rs 侧读该次运行的会话用量差——
  `new` 会话取会话总量，`dedicated` 会话取「相对上次运行终态」的增量（专用会话跨次累计，必须取差，否则会重复计数）。
  `notified` 记录、未到模型调用即失败的运行、以及未来脚本任务缺省。
- `missed: Option<u64>`：本次派发跳过的更早应触发时刻数——严格位于 `last_fired` 与本次触发时刻 `f` 之间（开区间）、命中
  `days`、且所在本地日期 = 今天 的时刻个数。昨天及更早的应触发时刻不补、不计入 `missed`。无 `last_fired`（首次触发）时
  是该区间内命中 `days` 且属于今天的时刻总数。只在 `> 0` 且来源为 `scheduled` 时落盘。

「今日 token 用量」是派生读数：对 `runs` 里 `started_at` 落在今天（本地日期）的记录求和，后端在只读查询里算好给前端与
`cron_task_list`，不另存累计字段（避免第二个真源，REVIEW.md「同一语义两处真源」）。

## 5. 下一次触发与列表

`next_fire` 改为在时刻集合上找「> now 的最小且命中 `days` 的时刻」。小时级任务的调度摘要显示「每 N 小时（自 HH:MM 起）」，
下一次触发显示最近一个未过点的时刻。列表与 `cron_task_list` 共用同一个只读查询（第 1 项已定），本 change 只在该查询的
输出上加 `every_hours`、今日 token 用量、运行记录的 `usage`/`missed`。

## 6. DST / 回拨边界（沿用现有口径，只改粒度）

连续网格在 DST 跳变日：本地时钟**回拨**时同一个本地时刻出现两次，`last_fired` 的高水位语义（早于等于该时刻都不再派发）
把第二次抑制掉（同一本地时刻至多一次）；**前跳**时网格上那个本地时刻不存在，该时刻自然跳过。与既有「每日任务在不存在 /
重复时刻」的口径同族，不新增特判。

## 7. 校验与工具

`every_hours` 校验放单条任务校验（装载期与工具同一实现、同一文案）：整数、`1..=23`；非法（非整数、`0`、负数、`>23`）丢弃
该任务 + `cron_task_invalid(field = every_hours)`，与 `at` 同口径（不回落——频率是核心设定）。`CronTaskDraft` 加 `every_hours`
（`from_args` 读、`item()` 只写给出的键，缺省不落盘，与 `days`/`delivery`/`session` 同纪律）。诊断事件加 `every_hours` 字段
（不记 `prompt`）。
