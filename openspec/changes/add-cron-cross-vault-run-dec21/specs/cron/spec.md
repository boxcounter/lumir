## RENAMED Requirements

<!-- 桥接：OpenSpec 1.12 的 validate 不许 MODIFIED 更名或删除场景，而本 change 要把「目标 vault 未打开时延后」
     换成「目标 vault 未打开时照常后台运行」，故先把 requirement 改成临时名、REMOVED 临时名、再按原名 ADDED
     （归档顺序 RENAMED → REMOVED → MODIFIED → ADDED）；净效果是同名 requirement 整条换成下面的新文本。 -->

- FROM: `### Requirement: 运行装配与会话形态`
- TO: `### Requirement: 运行装配与会话形态（待改写）`

## REMOVED Requirements

### Requirement: 运行装配与会话形态（待改写）

**Reason**: 仅为桥接；同名 requirement 在下方 ADDED 重新加入。「目标 vault 未打开即延后」条款改写为「按目标 vault
后台运行」，对应场景随之换名。

**Migration**: 无（无人值守运行的行为由本 change 改写，见「跨 vault 无人值守后台运行」）。

## MODIFIED Requirements

<!-- 「运行时定时守护」的基线是已归档 change `add-cron-task-visibility-dec20` 并入 living 后的现行正文（它 MODIFIED 了
     同一条 requirement，2026-12-23 归档）；本 delta 的正文已按归档后的 living 核对。此后若又有 change 改这一条并归档，
     本 delta 需按新文本重做。「运行记录」与「modeline cron 指示器与任务面板」两条已随该 change 归档进 living：现在对
     它们写 MODIFIED 的门禁前提已成立，本 change 仍不 MODIFY 它们（是否改写成 MODIFIED 待编排方裁决），跨 vault 的记录
     字段与面板行点名写进下方 ADDED 的「跨 vault 无人值守后台运行」。 -->

### Requirement: 运行时定时守护

系统 SHALL 在应用**进程内**运行时间触发的评估循环，按本机本地时间评估 `[cron].tasks`；MUST NOT
安装、依赖或调用任何系统级守护（launchd / LaunchAgent / 登录项 / 系统 cron daemon）。

守护 SHALL 以「任务未暂停、本地日期属于 `days`、本地时钟已越过当日 `at`、且该任务当日尚未触发过」为唯一触发
判据，触发判定 MUST NOT 读文件系统、MUST NOT 写盘；同一任务在同一本地日期内 MUST NOT 触发多于一次。
守护 MUST NOT 提供 cron 表达式、秒级触发、一天多次触发或任意间隔（这类需求由多条任务表达或另立
change）。

交接前的**可派发性检查**（目标 vault 是否已登记、目标目录是否可读、目标 vault 的权限策略文件是否可读
且合法）SHALL 是独立于触发判定的一步：它 MAY 读 vault 注册表与目标 vault 的策略文件，MUST NOT 写盘、
MUST NOT 写 `last_fired`、MUST NOT 改变任务集；判据与终态见「跨 vault 无人值守后台运行」。

守护 SHALL 在主窗口就绪之后启动，其装载、线程创建与首次评估 MUST NOT 落在冷启动测量路径上
（ADR 0002 第 6 条：冷启动 <300ms）；周期评估 SHALL 只做本地时钟比较。应用进程不在运行时 MUST NOT
有任何触达（无通知、无运行、无后台补发）：这是运行时守护的定义，不是缺陷。

「在主窗口就绪之后启动」只约束守护线程自身的启动时点（冷启动合同），MUST NOT 被读成「无人值守运行
需要主窗口在场」。无人值守运行的发起前提 SHALL 只有「应用进程在运行」：MUST NOT 以主窗口在场、前端
接线层就绪或当前 vault 已打开为前提，也 MUST NOT 因这三者缺席而落 `not_ready`。

#### Scenario: 暂停的任务不触发

- **WHEN** 任务 `paused` 为 true，当日 `at` 已过、当日尚未触发
- **THEN** 守护与拉取式兜底都判为不动作：不投递通知、不发起运行、不写 `last_fired`

#### Scenario: 到点触发一次

- **WHEN** 任务 `at` 为 `21:00`，当日 21:00 已过、当日尚未触发，应用运行中
- **THEN** 守护按该任务的触达策略触发一次；`cron-state.json` 记录今日本地日期；机制自身 MUST NOT
  创建、改写或删除 vault 内任何文件

#### Scenario: 未到点不触发

- **WHEN** 当前本地时间为 09:00，任务 `at` 为 `21:00`
- **THEN** 守护不投递通知、不发起运行

#### Scenario: 星期过滤

- **WHEN** 任务的 `days` 为 `[wed]`，当前为周二 21:05
- **THEN** 不触发；到周三 21:00 后按同一判据触发

#### Scenario: 冷启动不被守护阻塞

- **WHEN** 配置含合法任务，启动应用
- **THEN** 启动就绪信号（`LUMIR_READY`）在守护首次评估之前发出；启动耗时不受任务数量影响

#### Scenario: 应用未运行无触达

- **WHEN** 21:00 时应用进程不在运行，随后于 21:30 启动应用
- **THEN** 21:00 不产生任何通知或运行（无进程）；21:30 启动后经拉取式兜底按同一判据补触发一次
  （同日补，不是跨日补）

#### Scenario: 主窗口不在场时无人值守运行照常发起

- **WHEN** 应用进程在运行、主窗口未创建或已关闭（前端接线层不在场），一条 `silent-run` 任务到点
- **THEN** 该次运行按目标 vault 在后台发起并完成；不落 `not_ready`；交接被接受时写 `last_fired`

## ADDED Requirements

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
MUST NOT 无限挂起，SHALL 按该次运行绑定的 vault 的档位处理（无人值守运行 = 任务配置的目标 vault）：`review` 档由审查模型代批；`ask` 档、审查模型超时或
出错、以及策略变更与定时任务的创建 / 删除 SHALL 按拒绝回送模型且本次运行继续——MUST NOT 中止整次运行、
MUST NOT 自动放行（`full` 档按该档语义直接执行）。

无人值守运行（`run-then-notify` / `silent-run` 的到点触发）SHALL 按任务配置的目标 vault 装配上下文与
权限：目标 vault 的三层指令上下文与 Skill 索引、`.lumir/permissions.json` 策略、审查环境、沙箱规则、工具
路径解析与会话留存（`sessions/<目标 vault 的稳定 id>/`）SHALL 全部按目标 vault 取值。目标 vault 不是用户
当前打开的 vault 时 SHALL 照常在后台运行，且 MUST NOT 切换用户当前 vault、MUST NOT 打开目标 vault。
可派发性、可见性、并发、失败收口与可见面点名见「跨 vault 无人值守后台运行」。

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

#### Scenario: 目标 vault 未打开时照常后台运行

- **WHEN** `silent-run` 任务到点，目标 vault 不是用户当前打开的 vault（当前打开的是另一个 vault，或
  当前没有打开任何 vault）
- **THEN** 该次运行按目标 vault 装配并在后台发起；用户当前 vault 的根、打开世代号、watch、文件树与标签
  不变；交接被接受时写 `last_fired`；运行结果落在目标 vault 的会话留存里

### Requirement: 跨 vault 无人值守后台运行

无人值守运行（`run-then-notify` / `silent-run` 的到点触发）SHALL 按任务配置的目标 vault 在后台运行，与用户
当前打开的 vault 无关：运行 MUST NOT 切换用户当前 vault，MUST NOT 打开目标 vault（不写 `VaultState`、不启动
watch、不做全量枚举与建图、不写 `last_vault`、不写 vault 注册表），MUST NOT 依赖前端接线层就绪或主窗口在场。
运行槽位 SHALL 自带目标 vault 根：上下文装配、权限策略、审查环境、沙箱规则、工具路径解析与会话留存 SHALL
全部按目标 vault 取值。

**可见性**：后台跨 vault 运行对用户当前打开的 vault SHALL 默认不可见——该次运行的沙箱按目标 vault 生成规则，
用户当前打开的 vault 落进「其他已登记 vault」而整体拒读拒写，除非目标 vault 的策略以 `grants` 显式授权
（授权后被授权 vault 自己的 `deny` 与 `.lumir/` 只读保护照常生效）。用户当前 vault 的面板、vault 切换器行与
标题栏活动标记 MUST NOT 因后台运行改变。

**可派发性**：交接前 SHALL 做一次独立于触发判定的可派发性检查，每项判据各落一条 `cron_run_skipped`，MUST NOT
写 `last_fired`、MUST NOT 写 vault 注册表：

- 目标 vault 从未在 Lumir 里打开过（注册表里没有它的稳定 id）⇒ 跳过并落诊断；任务面板 SHALL 给出一个人话
  提示（「这个 vault 还没在 Lumir 里打开过，打开一次后任务才会运行」）。系统 MUST NOT 后台替它注册——注册会改
  用户的 vault 列表，是用户没有要求的副作用。该 vault 此后被用户打开一次即获得稳定 id，同日内的下一次拉取
  触发 SHALL 重新评估并照常运行。
- 目标目录不存在或不可读 ⇒ 跳过并落诊断。
- 目标 vault 的权限策略文件不可读或非法 ⇒ 跳过并落诊断（fail-closed，与交互发送同一口径）。

**失败收口**：可派发性检查未通过时 MUST NOT 发起运行；运行本身失败 SHALL 走既有终态回执
（`cron_run_finished(ok=false, error=…)`），MUST NOT 在同一本地日期内自动重试。跨 vault 无人值守失败 MUST NOT
额外弹提示：失败 SHALL 出现在任务面板既有的失败可见面（modeline 指示钮的「有未读失败」态与面板的待处理区）；
`run-then-notify` 的结果通知照旧投递；`silent-run` 仍 MUST NOT 投递任何通知。

**并发**：同一任务同一时刻 MUST NOT 有多个在途运行（既有口径）；不同任务 SHALL 允许同时在途，沿用既有
provider 级并发闸；MUST NOT 新增后台运行总数上限。

**可见面点名 vault**：任务面板的任务行与它展开的每条运行记录，当任务的目标 vault 不是用户当前打开的 vault 时
SHALL 以次要文字显示该 vault 的显示名（注册表显示名，即 vault 目录名）；目标 vault 是当前打开的 vault 时 MUST NOT
显示；MUST NOT 改变该行的匹配对象、游标空间与既有操作的语义。跨 vault 运行的运行记录 SHALL 额外带目标 vault 的
显示名，这是对「运行记录」条字段闭集合（开始时间 / 来源 / 终态 / 会话标识）的增量例外；MUST NOT 记录 vault 绝对
路径，显示名 MUST NOT 成为会话归属或派发判定的依据。

**用户在场发起的运行不受本条约束**：点击 `notify-then-run` 通知、面板的「现在运行」与「立即运行」SHALL 一律
允许经既有 vault 打开链路切到目标 vault（用户在场即意图）。当前 vault 有未保存修改时 MUST NOT 自动丢弃修改，
SHALL 走既有切换前置门；用户未选择继续时该次运行不落地并给人话提示。

#### Scenario: 用户正在当前 vault 编辑未保存内容时后台运行

- **WHEN** 用户在 vault A 里编辑未保存内容，一次目标 vault 为 B 的无人值守运行到点
- **THEN** 后台运行按 B 装配并照常发起；A 的未保存内容、当前 vault 根、打开世代号、watch、文件树与标签均不变；
  A 的会话与 transcript 不出现该次运行的事件

#### Scenario: 目标 vault 的策略与上下文生效

- **WHEN** 目标 vault B 的 `.lumir/permissions.json` 为 `ask` 档且含 `deny` 条目，一次无人值守运行以 B 为根发起
- **THEN** 该次运行按 B 的档位与 deny 判定越界动作（无人值守按拒绝回送、运行继续）；系统上下文按 B 的三层指令
  与 Skill 索引装配；会话落在 `sessions/<B 的稳定 id>/`；A 的会话列表不出现该会话

#### Scenario: 用户当前 vault 默认不可见

- **WHEN** 一次后台运行以 B 为根，B 的策略没有 `grants` 授权 A，用户当前打开 A
- **THEN** 该次运行里读 A 的文件、写 A 的文件、写 A 的 `.lumir/` 全部以权限错误失败；A 的策略文件与 deny 不参与
  该次运行的规则；只有 B 的策略显式 `grants` 授权 A 时才可读（授权范围内 A 自己的 deny 仍生效）

#### Scenario: 目标 vault 从未打开过

- **WHEN** 任务到点，目标 vault 在注册表里没有稳定 id
- **THEN** 不发起运行、不写注册表、不写 `last_fired`；落一条 `cron_run_skipped`；任务面板出现「这个 vault 还没在
  Lumir 里打开过，打开一次后任务才会运行」；该 vault 随后被用户打开一次后，同日的下一次拉取触发重新评估并运行

#### Scenario: 目标目录不存在或策略非法

- **WHEN** 目标目录不存在或不可读，或目标 vault 的权限策略文件不可读 / 非法
- **THEN** 不发起运行；各落一条原因可区分的 `cron_run_skipped`；`last_fired` 不写；不在同一本地日期内自动重试

#### Scenario: 同一任务不并发、不同任务可并发

- **WHEN** 同一任务的两个触发先后到达，同时另有两条不同任务到点
- **THEN** 同一任务只保留一个在途运行（第二个落 `busy`）；两条不同任务可同时在途；provider 级并发闸照常生效；
  不因后台运行新增总数上限

#### Scenario: 跨 vault 失败不上屏额外提示

- **WHEN** 一次跨 vault 无人值守运行以失败终态结束
- **THEN** 不弹额外提示；失败出现在任务面板的失败可见面；`run-then-notify` 照旧投递结果通知、`silent-run` 不投递
  任何通知；`last_fired` 保持交接被接受时写入的值

#### Scenario: 面板点名非当前 vault

- **WHEN** 任务的目标 vault 不是当前打开的 vault
- **THEN** 任务行与它的运行记录以次要文字显示该 vault 的显示名（vault 目录名，不是绝对路径）；目标 vault 是当前
  vault 的任务不显示

#### Scenario: 用户在场发起的运行照旧切 vault

- **WHEN** 用户点击 `notify-then-run` 通知，或点面板的「现在运行」/「立即运行」，而目标 vault 不是当前 vault
- **THEN** 经既有 vault 打开链路切到目标 vault 并在交互会话槽位运行；当前 vault 有未保存修改时不自动丢弃，走既有
  切换前置门，用户未选择继续时该次运行不落地并给人话提示
