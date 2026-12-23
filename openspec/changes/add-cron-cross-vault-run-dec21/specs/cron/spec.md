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

<!-- 「运行时定时守护」「运行记录」「modeline cron 指示器与任务面板」三条的基线是归档后的 living 现行正文——
     `add-cron-task-visibility-dec20`（2026-12-23 归档）并入的暂停判据与 Scenario、`add-cron-run-landing-dec22`（提交 f1f2bf86）
     并入的落地目标段与「带落地目标的运行行」段与两条 Scenario，以及 `add-cron-hourly-schedule-dec21`（提交 cd158d82）并入的
     应触发时刻判据段、`usage` / `missed` 段与对应 Scenario；本 delta 的正文已按该 living 重做，本 change 自己的改动（可派发性
     检查、跨 vault 的记录字段与面板行点名）保持不变。此后若又有 change 改这几条并归档，本 delta 需按新文本重做。 -->

### Requirement: 运行时定时守护

系统 SHALL 在应用**进程内**运行时间触发的评估循环，按本机本地时间评估 `[cron].tasks`；MUST NOT
安装、依赖或调用任何系统级守护（launchd / LaunchAgent / 登录项 / 系统 cron daemon）。

守护 SHALL 以「任务未暂停、本地时钟已越过该任务的一个**应触发时刻**、且该时刻尚未触发过」为唯一触发判据，
触发判定 MUST NOT 读文件系统、MUST NOT 写盘。应触发时刻集合 SHALL 由 `at` 与 `every_hours` 派生：以 `at` 为相位、每隔
`every_hours` 小时的**连续均匀网格**（`at + k × every_hours` 小时，k 为整数，跨日连续）；缺省 `every_hours` 时每天只有
`at` 一个时刻。`at` 的角色是「相位与分钟对齐」（决定网格落在哪些时刻），不是当天起点；`days` 过滤按每个应触发时刻所在
本地日期判定。同一任务在同一应触发时刻 MUST NOT 触发多于一次。守护 MUST NOT 提供 cron 表达式、
秒级触发、分钟级触发或非整小时的任意间隔——小时级由 `at` + `every_hours` 表达（以 `at` 为相位、每隔整数小时），
更细粒度或不规则的需求由多条任务表达或另立 change。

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
- **THEN** 守护按该任务的触达策略触发一次；`cron-state.json` 记录该应触发时刻；机制自身 MUST NOT
  创建、改写或删除 vault 内任何文件

#### Scenario: 未到点不触发

- **WHEN** 当前本地时间为 09:00，任务 `at` 为 `21:00`
- **THEN** 守护不投递通知、不发起运行

#### Scenario: 星期过滤

- **WHEN** 任务的 `days` 为 `[wed]`，当前为周二 21:05
- **THEN** 不触发；到周三 21:00 后按同一判据触发

#### Scenario: 小时级到点触发

- **WHEN** 任务 `at` 为 `09:00`、`every_hours` 为 `1`，当前为当日 15:10（应用自 08:50 起一直运行；08:50 启动时已补触发
  08:00 时刻，09:00–15:00 的各时刻均已各自触发过）
- **THEN** 每个整点时刻（09:00、10:00、…、15:00）各自触发一次，共 7 次；每个时刻在 `cron-state.json` 里各留一条记录

#### Scenario: 应触发时刻至多一次

- **WHEN** 任务 `at` 为 `09:00`、`every_hours` 为 `1`，15:00 的触发已完成，此后 15:10、15:20 多次评估
- **THEN** 15:00 这个时刻不再重复投递通知、不再重复发起运行；下一次动作发生在 16:00 时刻

#### Scenario: 跨日连续的均匀网格

- **WHEN** 任务 `at` 为 `09:00`、`every_hours` 为 `4`
- **THEN** 应触发时刻为 …01:00、05:00、09:00、13:00、17:00、21:00、次日 01:00…（跨日连续，不以当日为界）；
  `at` 为 `22:00`、`every_hours` 为 `4` 时网格落在 02:00、06:00、10:00、14:00、18:00、22:00

#### Scenario: 冷启动不被守护阻塞

- **WHEN** 配置含合法任务，启动应用
- **THEN** 启动就绪信号（`LUMIR_READY`）在守护首次评估之前发出；启动耗时不受任务数量影响

#### Scenario: 应用未运行无触达

- **WHEN** 21:00 时应用进程不在运行，随后于 21:30 启动应用
- **THEN** 21:00 不产生任何通知或运行（无进程）；21:30 启动后经拉取式兜底按同一判据只补最晚一个已过点时刻

#### Scenario: 主窗口不在场时无人值守运行照常发起

- **WHEN** 应用进程在运行、主窗口未创建或已关闭（前端接线层不在场），一条 `silent-run` 任务到点
- **THEN** 该次运行按目标 vault 在后台发起并完成；不落 `not_ready`；交接被接受时写 `last_fired`

### Requirement: 运行记录

守护线程 SHALL 为每条任务保存最近的运行记录，落在 `cron-state.json` 的 `runs` 段（键为任务 `id`，每任务至多 10 条，
新记录挤出最旧的）。每条记录 SHALL 只含：开始时间、来源（`scheduled` / `manual` / `click`）、终态
（`completed` / `failed` / `in_flight` / `notified`）、会话标识、失败归类（闭集合：卡在哪一步 + 原因，仅 `failed`
在场）与「是否由再试一次发起」的标记。MUST NOT 记录 prompt、运行正文或 vault 路径，也 MUST NOT 记录上游错误码
原文——归类后的两个闭集合码是失败原因的唯一留存形态。
`notify-then-run` 的「已通知、未点击」SHALL 作为一条终态为 `notified` 的记录出现，使用户能看到「提醒过但没处理」。

写者 SHALL 仍只有守护线程一处；任务面板与 `cron_task_list` 只读。`runs` 的读取纪律与该文件其余字段相同：缺失或
损坏时读作空记录，MUST NOT 报错、MUST NOT 阻断启动。任务从配置删除后其记录惰性残留，面板 MUST NOT 显示已删除任务。

落地目标：运行到达终态时，若该次运行有回报，该条运行记录 SHALL 带这份落地目标，与该条记录的终态在同一次落盘里写出；
快照内容 SHALL 只有 vault 相对 `path`、可选 `heading`、可选 `line` 与 `revision`，MUST NOT 落 vault 绝对路径或任何绝对
路径；运行记录的上限挤出 SHALL 整条挤出，MUST NOT 出现「记录在、落地目标丢了」或反之。本条「MUST NOT 记录 prompt、
运行正文或 vault 路径」对落地目标 SHALL 按「状态文件只允许 vault 相对路径、绝对路径仍然禁止」执行——落地目标是文件名与
定位信息，不含 vault 根，也不含任何正文；状态文件只落在用户本机的配置目录，不进 git、不进通知、不进诊断。依据是 ADR 0015
第 5 条（用户点击通知时按回报打开并定位）与 `silent-run` 没有通知、任务列表行是它唯一的落地入口。

每条记录在上述字段之外 SHALL 额外含该次运行的 token 用量（`usage`，可选）与错过次数（`missed`，可选）。`usage` SHALL 含
`input_tokens` 与 `output_tokens`（非负整数），由运行终态回执从该次运行的会话用量捕获——`dedicated` 会话取相对上一次运行
终态的增量、`new` 会话取会话总量；无模型调用时缺省（`notified` 记录、运行未到模型调用即失败、以及未来不调模型的脚本任务）。
`missed` SHALL 是该次派发因「只补最近一次」跳过的更早应触发时刻数，仅在大于 0 且来源为 `scheduled` 时在场。

跨 vault 运行的运行记录在上述字段之外 SHALL 额外带目标 vault 的显示名（注册表显示名，即 vault 目录名）：目标 vault 不是
用户当前打开的 vault 时在场，是当前打开的 vault 时不带。MUST NOT 记 vault 绝对路径，显示名 MUST NOT 成为会话归属或
派发判定的依据。

#### Scenario: 运行记录随终态更新

- **WHEN** 一次 `run-then-notify` 运行开始，随后完成
- **THEN** 该任务的 `runs` 先出现一条 `in_flight` 记录，完成后同一条变为 `completed` 且带会话标识；条目不含 prompt

#### Scenario: 失败记录只留闭集合归类

- **WHEN** 一次运行以错误码 `harness_network_failed` 失败
- **THEN** 该条记录带失败归类（卡在「跑到一半」、原因「模型服务」），不含错误码原文、不含 prompt 与 vault 路径

#### Scenario: 记录上限

- **WHEN** 某任务已有 10 条记录，又发生一次运行
- **THEN** 最旧一条被挤出，记录数保持 10；面板的「近 7 天」区块底部给出一句保留上限提示

#### Scenario: 已通知未点击可见

- **WHEN** `notify-then-run` 任务到点投递了通知，用户整天没有点击
- **THEN** 该任务有一条终态为 `notified` 的记录；面板的「等你处理」色块里出现这一条

#### Scenario: 运行记录携带 token 用量

- **WHEN** 一次运行完成，该次运行产生模型用量（`input_tokens` / `output_tokens`）
- **THEN** 该运行记录的 `usage` 含这两个数；`notified` 记录与未到模型调用即失败的记录没有 `usage` 键

#### Scenario: 只补最近一次时错过次数留痕

- **WHEN** 一条 `at = "09:00"`、`every_hours = 1` 的任务（`last_fired` 为当日 08:00——08:00 时刻已触发过）因应用未运行
  错过 09:00–14:00，15:00 的补触发被发起
- **THEN** 该次运行的记录带 `missed = 6`；列表里该次运行显示「补跑，错过 6 次」；更早的 09:00–14:00 不各留一条记录

#### Scenario: 跨 vault 运行的记录带 vault 显示名

- **WHEN** 一次目标 vault 不是用户当前打开的 vault 的无人值守运行到达终态
- **THEN** 该条运行记录带目标 vault 的显示名（vault 目录名，不是绝对路径）；目标 vault 是用户当前打开的 vault 时不带；
  记录里检索不到 vault 绝对路径

### Requirement: modeline cron 指示器与任务面板

存在至少一条有效任务时，modeline 右段 SHALL 常驻一个 cron 指示钮（`.modeline-cron`），位于栏宽入口之前；没有任何
有效任务时 MUST NOT 显示任何入口——指示钮整颗隐藏、没有命令、没有空态面板；任务在面板开着时被全部移除，面板
SHALL 随之关闭。

指示钮 SHALL 只显示时钟图标，按当天读数呈现三种形态：有尚未解决的失败时加一个红色数字（数字是失败次数）；有等你
处理的提醒时加一个空心环；全部正常时只有图标。墨水屏下 SHALL 靠形状区分（实心数字 / 空心环）。完整可访问名 SHALL
同时写进钮的 `title` 与 `aria-label`（WKWebView 下 AX 可读的唯一载体），MUST NOT 只靠颜色。窄窗时 SHALL 保持至少
24×24 CSS px 的可点面积，modeline MUST NOT 横向溢出。指示钮 MUST NOT 自动展开、MUST NOT 抢焦点、MUST NOT 触发
系统通知，也 MUST NOT 新增全局键位。

点击指示钮 SHALL 打开任务面板，语义与栏宽浮层相同：非模态，打开时焦点进入面板，Escape 逐层关闭（行内菜单 → 失败
详情 → 任务详情 → 面板）并把焦点交还指示钮，light dismiss 已把焦点交给其他控件时 MUST NOT 抢回；打开设置前 SHALL
关闭该面板。

面板自上而下 SHALL 是：

1. 标题「定时任务」+ 右侧一句汇总：有待处理提醒时写「N 件事等你处理」；否则今天有未解决的失败时写
   「今天 N 次运行失败」；否则写「今天都好 · 下一件 {时间} {任务名}」，今天没有下一件时写「今天都好」。
2. 「等你处理」色块：只放需要用户动手的事项（今天提醒过、之后没有任何后续记录的提醒），每条一个主动作
   「现在运行」；失败已在时间线里时 MUST NOT 在这里重复失败详情。
3. 「今天」时间线：每行是时间、状态图标、任务名、一句人话结果、一个主动作（已完成 =「打开」恢复该次运行的会话；
   失败 =「看原因」；待处理 =「现在运行」；运行中 =「打开会话」）。
4. 「接下来」行：下一件何时、怎么做；今天没有下一件时给一句说明。
5. 「近 7 天」：按天一行汇总——每条运行都完成时写「N 次运行全部完成」；有失败时写「N 次运行，M 次失败」；没有失败但有
   运行没跑完（终态回执缺失的残留记录）时写「N 次运行，M 次没有跑完」，MUST NOT 声称「全部完成」——可展开看当天每次运行；某任务的记录已
   顶到保留上限时 SHALL 在区块底部显示一句保留上限提示。
6. 「全部任务」：每任务一行——名称、「频率 · 做法」、行尾「…」菜单（暂停 / 恢复、立即运行、打开会话），可再展开看
   频率、做法与最近几次。

带落地目标的运行行：任务列表里带落地目标的运行记录，行内主动作 SHALL 是「打开并定位」，「打开会话」SHALL 收进该行的
「…」菜单；无落地目标的运行记录维持「打开」= 恢复会话。`silent-run` 没有通知，任务列表行是它唯一的落地入口。

任务列表 SHALL 显示每个任务的今日 token 用量（无模型调用时显示空）；小时级任务的调度摘要 SHALL 显示「每 N 小时（自 HH:MM
起）」；展开一条运行记录 SHALL 显示该次的 `usage`（在场时）与「补跑，错过 N 次」（`missed` 在场时）。「今日 token 用量」的
派生规则见「运行成本与错过留痕」。

任务行与它展开的每条运行记录，当任务的目标 vault 不是用户当前打开的 vault 时 SHALL 以次要文字显示该 vault 的显示名
（注册表显示名，即 vault 目录名）；目标 vault 是当前打开的 vault 时 MUST NOT 显示；MUST NOT 改变该行的匹配对象、游标
空间与既有操作的语义。

状态图标：已完成 SHALL 用 harness pane 工具调用完成态的**同一个**对勾图标资源与同一组颜色 token，MUST NOT 另造
一份；失败、待处理、接下来、运行中按同一视觉族协调（失败 = 叉、待处理 / 接下来 = 空心环、运行中 = 实心点）。

措辞 SHALL 是人话：三种触达方式统一为「到点先提醒你」「跑完通知你」「跑完不提醒你」，MUST NOT 出现暗示背着用户
的措辞。

失败详情（「看原因」）SHALL 显示：时间、卡在哪一步、原因、已重试几次；动作是「再试一次」与「打开会话看过程」。
步骤与原因 SHALL 来自后端的闭集合码，MUST NOT 记录或显示 prompt、文档正文或 vault 路径；「已重试 N 次」SHALL 由
同任务当天的重试记录推，推不出时 MUST NOT 显示这一项。

面板的数据 SHALL 只来自配置（任务定义）与 `cron-state.json`（`last_fired` 与 `runs`），由后端读出后交给前端；前端
MUST NOT 另存一份任务表或运行记录。两个计数（今天未解决的失败 / 今天待处理的提醒）SHALL 由 `runs` 派生，MUST NOT
另立第二套运行状态；「未解决」= 该失败记录之后同一任务没有再完成过一次。

#### Scenario: 没有任务时不显示任何入口

- **WHEN** 配置无有效任务
- **THEN** modeline 无 cron 指示钮；没有命令、没有空态面板；注册第一条任务并重载确认后指示钮出现，无需重启

#### Scenario: 任务被全部移除时面板关闭

- **WHEN** 面板开着时所有任务被移除
- **THEN** 指示钮隐藏，面板随之关闭，不残留陈旧内容

#### Scenario: 失败与待处理可瞥见

- **WHEN** 一条 `silent-run` 任务今天运行失败且之后没有再完成过，用户未打开面板
- **THEN** 指示钮带红色数字（失败次数），可访问名含对应状态词；「再试一次」成功后数字归零

#### Scenario: 面板结构与行内菜单

- **WHEN** 打开任务面板
- **THEN** 自上而下是标题与汇总、「等你处理」、「今天」时间线、「接下来」、「近 7 天」、「全部任务」；全部任务每行
  的行尾菜单提供暂停 / 恢复、立即运行、打开会话；面板内容与 `cron_task_list` 的回执同源

#### Scenario: 失败详情与再试一次

- **WHEN** 在时间线的失败行点「看原因」，随后点「再试一次」
- **THEN** 详情显示时间、卡在哪一步、原因与（推得出时）已重试几次；再试一次在交互会话槽位重跑该任务，时间线新增一行

#### Scenario: 浮层焦点纪律

- **WHEN** 从指示钮打开面板，展开失败详情后按 Escape，再按一次；再次打开后 light dismiss 到另一控件
- **THEN** 第一次 Escape 只收详情、面板仍在；第二次 Escape 关闭面板且焦点回到指示钮；light dismiss 不抢回焦点

#### Scenario: 窄窗共存

- **WHEN** 在 1200、700 与 560 CSS px 窗口下读取 modeline
- **THEN** cron 指示钮在场且可点面积不小于 24×24、读屏名完整；栏宽入口、行号钮、主题钮仍在；modeline 无横向溢出

#### Scenario: 面板行落地

- **WHEN** 一条 `silent-run` 运行回报了位置，用户在任务列表里找到该次运行并点行内主动作
- **THEN** 主动作是「打开并定位」；目标文件被打开并定位；「打开会话」在该行的「…」菜单里

#### Scenario: 无目标的运行行维持打开

- **WHEN** 一条运行记录没有落地目标
- **THEN** 行内主动作是「打开」，点击后恢复该次运行的会话，不打开任何文档

#### Scenario: 小时级任务的调度摘要

- **WHEN** 打开任务列表，其中一条任务 `at = "09:00"`、`every_hours = 1`
- **THEN** 该行调度摘要显示「每 1 小时（自 09:00 起）」而非只显示单个时刻；下一次触发显示为最近一个未过点的时刻

#### Scenario: 面板点名非当前 vault

- **WHEN** 任务的目标 vault 不是当前打开的 vault
- **THEN** 任务行与它的运行记录以次要文字显示该 vault 的显示名（vault 目录名，不是绝对路径）；目标 vault 是当前
  vault 的任务不显示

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
可派发性、可见性、并发与失败收口见「跨 vault 无人值守后台运行」；可见面点名见「运行记录」与「modeline cron 指示器与任务面板」。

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

**准入与排队**：可派发性检查与 provider 许可准入 SHALL 在独立的准入线程上执行，不占守护线程（tick /
点击 / 回执照常处理）。许可准入 SHALL 有上限（10 分钟）：超时即 `provider_queue_timeout`，MUST NOT 建会话、
MUST NOT 起线程、MUST NOT 写 `last_fired`；被拒或超时前取得的许可 SHALL 归还，MUST NOT 阻塞新任务或
「立即运行」。

**过期上下文**：provider 许可等待期间任务可能被移除 / 暂停 / 换配置 / 换目标 vault，起跑前（拿到许可之后、
建会话之前）SHALL 重读配置，把当前任务与发起时刻登记的整份任务配置**逐字段比对**——prompt / model /
delivery / session / at / days / every_hours / 暂停 / 目标 vault / name 任一变化都判 `task_changed`、取消发起，
MUST NOT 按过期上下文起跑。取消路径 MUST NOT 产生副作用：不建会话、不写 `last_fired`、不写注册表、不重复执行
已有副作用的运行。

**失败收口**：可派发性检查未通过时 MUST NOT 发起运行；运行本身失败 SHALL 走既有终态回执
（`cron_run_finished(ok=false, error=…)`），MUST NOT 在同一本地日期内自动重试。跨 vault 无人值守失败 MUST NOT
额外弹提示：失败 SHALL 出现在既有的失败可见面——modeline 指示钮的红色数字（未解决的失败次数）与任务面板「今天」时间线的失败行（带「看原因」）；「等你处理」色块只放待处理提醒，失败已在时间线里时 MUST NOT 在那里重复失败详情；
`run-then-notify` 的结果通知照旧投递；`silent-run` 仍 MUST NOT 投递任何通知。

**并发**：同一任务同一时刻 MUST NOT 有多个在途运行（既有口径）；不同任务 SHALL 允许同时在途，沿用既有
provider 级并发闸；MUST NOT 新增后台运行总数上限。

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
- **THEN** 不弹额外提示；失败出现在 modeline 指示钮的红色数字与任务面板「今天」时间线的失败行（带「看原因」），  「等你处理」色块不重复失败详情；`run-then-notify` 照旧投递结果通知、`silent-run` 不投递
  任何通知；`last_fired` 保持交接被接受时写入的值

#### Scenario: 用户在场发起的运行照旧切 vault

- **WHEN** 用户点击 `notify-then-run` 通知，或点面板的「现在运行」/「立即运行」，而目标 vault 不是当前 vault
- **THEN** 经既有 vault 打开链路切到目标 vault 并在交互会话槽位运行；当前 vault 有未保存修改时不自动丢弃，走既有
  切换前置门，用户未选择继续时该次运行不落地并给人话提示
