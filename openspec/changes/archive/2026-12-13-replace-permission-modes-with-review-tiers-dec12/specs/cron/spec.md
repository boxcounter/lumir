## MODIFIED Requirements

### Requirement: 运行装配与会话形态

运行 SHALL 沿用既有 harness 会话装配与发送通道：目标 vault 的既有指令上下文（含 vault 根
AGENTS.md）照既有规则装配，任务 `prompt` SHALL 作为一条显式用户消息送入，MUST NOT 解析、替换
占位符或改写其文本。运行 MUST NOT 把 prompt 写入或覆盖用户的 composer 草稿。

`session` SHALL 取 `new`（缺省）或 `dedicated`：`new` 每次触发建立新会话；`dedicated` 每任务复用
一个专用会话并在后续触发中续写（缺状态时新建）。`model` 在场时 SHALL 作为该次会话的模型覆盖，按
运行时 `[harness].providers.<provider>.models` 的声明解析；未声明时回落该 provider 默认模型并给一条
warning，MUST NOT 丢弃任务。

**无人值守运行（`run-then-notify` / `silent-run`）MUST NOT 改写、重置或替换用户的交互会话**：其运行
槽位与交互会话槽位分离，其事件 MUST NOT 渲染进用户当前会话的 transcript；运行结果仍按既有 per-vault
布局落会话留存。**用户点击发起的运行**（`notify-then-run`）SHALL 落在交互会话槽位，使用户看见运行
过程。

同一任务同一时刻 MUST NOT 有多个在途运行。无人值守运行（`run-then-notify` / `silent-run`）遇到越界动作时
MUST NOT 无限挂起，SHALL 按当前 vault 的档位处理：`review` 档由审查模型代批；`ask` 档、审查模型超时或
出错、以及策略变更与定时任务的创建 / 删除 SHALL 按拒绝回送模型且本次运行继续——MUST NOT 中止整次运行、
MUST NOT 自动放行（`full` 档按该档语义直接执行）。

目标 vault 不是当前打开的 vault 时，无人值守运行 MUST NOT 切换用户当前 vault：SHALL 延后到当日
下一次拉取触发重试，当日始终未打开则当日不运行并落诊断，MUST NOT 跨日补。

#### Scenario: 每次触发新会话

- **WHEN** 任务 `session` 为 `new`，连续两日各触发一次运行
- **THEN** 两次运行落在两个不同的会话 id；第二天的运行上下文中不含第一天会话的历史消息

#### Scenario: 专用会话续写

- **WHEN** 任务 `session` 为 `dedicated`，第二次触发
- **THEN** 运行恢复同一专用会话并续写；`cron-state.json` 的 `session_id` 更新为续写后的会话 id

#### Scenario: 模型覆盖

- **WHEN** 任务声明了已在 `[harness].providers.<provider>.models` 中声明的 `model`
- **THEN** 该次会话按该模型建立（会话留存 `session_open` 记录该模型）；未声明时回落 provider 默认
  模型并给一条 warning，任务不丢

#### Scenario: 无人值守运行不影响用户当前会话

- **WHEN** 用户在一个会话里有历史消息，`run-then-notify` 任务在后台完成一次运行
- **THEN** 用户当前会话的内容与槽位不变，后台运行的事件不出现在其 transcript；后台会话可在既有
  会话历史中列出

#### Scenario: 需批准时中止而不是挂起

- **WHEN** 无人值守运行（`silent-run` / `run-then-notify`）在 `ask` 档发起一次越界动作，或 `review` 档下审查模型超时
- **THEN** 该调用按拒绝回送模型（`approval_denied` 语义），本次运行继续跑完并按触达策略收尾；
  MUST NOT 无限挂起等批准，也 MUST NOT 以 `approval_required` 中止整次运行、MUST NOT 自动放行

#### Scenario: 目标 vault 未打开时延后

- **WHEN** `silent-run` 任务到点，但目标 vault 不是当前打开 vault
- **THEN** 该次运行不发起、不切换 vault、不写 `last_fired`；当日打开目标 vault 或切前台后按同一
  判定补跑；当日未打开则当日不运行并落一条诊断

### Requirement: 对话式任务注册

系统 SHALL 向交互会话的模型提供三件调度工具：`cron_task_create`、`cron_task_list`、
`cron_task_remove`。三件工具**不操作 vault**，因此不属 vault 操作工具类；它们是调度入口，与
`task`（编排工具）同属「不操作 vault 的工具」这一侧。

工具的参数 SHALL 与 `[cron].tasks` 的字段一一对应：`create` 取 `id` / `at` / `prompt`（必填）与
`days` / `vault` / `delivery` / `session` / `model`（可选，缺省同配置口径）；`vault` 缺省时 SHALL
取会话当前的 vault 根并落成绝对路径；`list` 不接受参数；`remove` 取 `id`。

注册 SHALL 走与装载期**同一个**单条任务校验：`create` 的任一字段不合口径时 MUST NOT 写入配置，
SHALL 以结构化错误回执模型（错误码 `cron_task_invalid`，并给出该字段与该字段的人话原因，文案与
装载期的 warning 逐字同源）。`id` 的唯一性判据 SHALL 是配置文件里**出现的全部** `id`（含装载期
因非法而被丢弃的项）：重名时 MUST NOT 覆盖、MUST NOT 静默丢弃，SHALL 报 `cron_task_exists`；
`remove` 的目标不存在时 SHALL 报 `cron_task_not_found`。

`create` 写配置时 SHALL 只写调用方实际给出的字段——缺省的可选字段 MUST NOT 被写成显式值（它们
跟随出厂默认，见配置参考的写回纪律）；`vault` 是例外，缺省时必须落成绝对路径（运行坐标不能在
运行期重新推导）。写入 SHALL 走既有统一写通道（读、改、原子替换在同一把进程内写锁内），MUST NOT
新增第二套配置写入实现。工具的 `list` 只读：MUST NOT 写配置文件，MUST NOT 写去重状态文件。

三件工具 SHALL 只在**交互发送路径**注册；无人值守运行（cron 交接的工具白名单）与子运行（定义
白名单）MUST NOT 看见它们——定时运行不能给自己排新任务，子代理也不能；无人值守运行里即使出现这三件工具的调用（模型幻觉），也 SHALL 按拒绝回送模型且运行继续，MUST NOT 挂起等批准。任务的创建、修改与删除
SHALL 不需要改机制代码；`remove` + `create` 即「改一条任务」的唯一通道（本 capability 不提供
`update` 操作）。

每次注册动作 SHALL 落一条诊断事件（`cron_task_registered` / `cron_task_removed` /
`cron_task_rejected`），字段只含任务身份与调度要素（`id`、`at`、`days`、`delivery`、`session`、
`effect`、错误码），MUST NOT 记录 `prompt` 全文——`prompt` 的私密内容只出现在批准卡与会话留存里。

#### Scenario: 对话里说一句就注册成任务

- **WHEN** 用户在交互会话里说「每天 21:00 提醒我写今日 log」，模型调用 `cron_task_create`
  （`id` / `at = "21:00"` / `prompt` 在场），用户在批准卡上采纳
- **THEN** 配置文件的 `[cron].tasks` 出现该任务；工具回执带该任务的生效形态与 `effect`；不经任何
  重启，守护线程在运行期接纳它（见「运行时任务集重载」）

#### Scenario: 非法参数不落盘

- **WHEN** 模型调用 `cron_task_create` 且 `at` 为 `"25:00"`（或 `prompt` 空白、`vault` 非绝对路径）
- **THEN** 工具回执 `cron_task_invalid` 并带 `field` 与原因；配置文件逐字节不变；无诊断事件
  `cron_task_registered`

#### Scenario: 重名不覆盖

- **WHEN** 模型对一个已存在的 `id` 调用 `cron_task_create`
- **THEN** 工具回执 `cron_task_exists`（并指出既有任务的时刻），配置文件不变；模型可改用 `remove`
  或另一个 `id`

#### Scenario: 缺省键不被写死

- **WHEN** 模型调用 `cron_task_create` 时没有给 `delivery` / `session` / `days`
- **THEN** 新任务项里这三个键**不出现**（生效时取缺省档）；`vault` 以绝对路径落盘

#### Scenario: 调度工具只在交互路径可用

- **WHEN** 无人值守运行（cron 交接的 `tool_policy` 只含 9 件 vault 工具）或子运行请求模型工具定义，
  且交互会话同时存在
- **THEN** 前两者的模型请求里 MUST NOT 出现这三件工具；交互发送路径的请求里有它们
