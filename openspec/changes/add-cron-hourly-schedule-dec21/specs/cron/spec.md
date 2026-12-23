## ADDED Requirements

### Requirement: 运行成本与错过留痕

「今日 token 用量」SHALL 由当日（本地日期）记录的 `usage` 求和**派生**，MUST NOT 另存一份累计字段。记录字段（`usage` /
`missed`）见「运行记录」条，任务列表与展开记录的显示见「modeline cron 指示器与任务面板」条，`cron_task_list` 回执见
「对话式任务注册」条。

#### Scenario: 今日 token 用量由当日记录求和

- **WHEN** 一条小时级任务当日已运行 3 次，各次 `usage` 的 `input_tokens + output_tokens` 分别为 100、200、300
- **THEN** 列表与 `cron_task_list` 显示该任务今日 token 用量为 600；该数由当日记录派生，不单独落盘


## MODIFIED Requirements

### Requirement: 运行记录

守护线程 SHALL 为每条任务保存最近的运行记录，落在 `cron-state.json` 的 `runs` 段（键为任务 `id`，每任务至多 10 条，
新记录挤出最旧的）。每条记录 SHALL 只含：开始时间、来源（`scheduled` / `manual` / `click`）、终态
（`completed` / `failed` / `in_flight` / `notified`）、会话标识、失败归类（闭集合：卡在哪一步 + 原因，仅 `failed`
在场）与「是否由再试一次发起」的标记。MUST NOT 记录 prompt、运行正文或 vault 路径，也 MUST NOT 记录上游错误码
原文——归类后的两个闭集合码是失败原因的唯一留存形态。
`notify-then-run` 的「已通知、未点击」SHALL 作为一条终态为 `notified` 的记录出现，使用户能看到「提醒过但没处理」。

写者 SHALL 仍只有守护线程一处；任务面板与 `cron_task_list` 只读。`runs` 的读取纪律与该文件其余字段相同：缺失或
损坏时读作空记录，MUST NOT 报错、MUST NOT 阻断启动。任务从配置删除后其记录惰性残留，面板 MUST NOT 显示已删除任务。

每条记录在上述字段之外 SHALL 额外含该次运行的 token 用量（`usage`，可选）与错过次数（`missed`，可选）。`usage` SHALL 含
`input_tokens` 与 `output_tokens`（非负整数），由运行终态回执从该次运行的会话用量捕获——`dedicated` 会话取相对上一次运行
终态的增量、`new` 会话取会话总量；无模型调用时缺省（`notified` 记录、运行未到模型调用即失败、以及未来不调模型的脚本任务）。
`missed` SHALL 是该次派发因「只补最近一次」跳过的更早应触发时刻数，仅在大于 0 且来源为 `scheduled` 时在场。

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

任务列表 SHALL 显示每个任务的今日 token 用量（无模型调用时显示空）；小时级任务的调度摘要 SHALL 显示「每 N 小时（自 HH:MM
起）」；展开一条运行记录 SHALL 显示该次的 `usage`（在场时）与「补跑，错过 N 次」（`missed` 在场时）。「今日 token 用量」的
派生规则见「运行成本与错过留痕」。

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

#### Scenario: 小时级任务的调度摘要

- **WHEN** 打开任务列表，其中一条任务 `at = "09:00"`、`every_hours = 1`
- **THEN** 该行调度摘要显示「每 1 小时（自 09:00 起）」而非只显示单个时刻；下一次触发显示为最近一个未过点的时刻


### Requirement: 通用定时任务机制

系统 SHALL 提供通用定时任务机制：任务只以 `{id, name, vault, at, days?, every_hours?, prompt, delivery?, session?,
model?, paused?}` 声明「身份 + 给人看的名称 + 目标 vault + 调度（时刻 + 星期 + 小时间隔）+ 自然语言载荷 + 会话形态 +
触达策略 + 可选模型覆盖 + 暂停态」。机制 MUST NOT 内置任何具体任务知识——MUST NOT 解析或生成笔记路径、MUST NOT
探测「该建的文件是否已存在」、MUST NOT 提供占位符替换或模板实例化、MUST NOT 提供类型化动作枚举或条件表达式，
实现代码里 MUST NOT 出现任何任务 id、样例路径或样例小节标题的字面量。

任务「做什么」SHALL 全部由 `prompt` 表达；环境初始化与上下文装配 SHALL 是运行时职责：运行沿用既有 harness 会话装配
（目标 vault 根 AGENTS.md 与既有三层指令上下文），由 agent 按 prompt 与 vault 约定执行。新增、替换或删除任务 SHALL 只改
配置（手写配置文件，或经交互会话里的调度工具，见「对话式任务注册」）与对应 vault 的约定文档，MUST NOT 需要改机制代码。
任务的**来源** SHALL 只有配置文件一处：两条通道写的是同一份配置，MUST NOT 各自维护一份任务表；vault 文档只承载「这类
任务怎么做」的约定，MUST NOT 承载任务清单。

`name` 只是给人看的标签，机制 MUST NOT 从中解析任何语义；`paused` 只表示「不派发」，MUST NOT 携带任何任务知识；
`every_hours` 只表达「自 `at` 起每隔整数小时」的调度间隔，机制 MUST NOT 从中解析任何任务知识。

#### Scenario: 换一类任务不改代码

- **WHEN** 用户删掉 daily log 任务，改成一条「检查 vault 里特定文档之间引用一致性」的任务（只改
  `config.json` 的 `[cron].tasks` 与对应 vault 的约定文档）
- **THEN** 机制按同一套调度、触达与运行路径处理新任务，运行内容由新 prompt 表达；无任何代码改动

#### Scenario: 删除唯一任务后机制仍可用

- **WHEN** 所有任务被删除（`"tasks": []`）后重新加入一条形状相同、内容不同的任务
- **THEN** 守护空转期间零报错；新任务照常按判定函数触发，机制不残留任何被删任务的专属行为

#### Scenario: 实现代码不含任务字面量

- **WHEN** 检索实现代码（`src-tauri/src/**`、`src/**`）中的任务 id、样例路径与样例小节标题
- **THEN** 零命中；样例只存在于配置样例与 vault 文档样例

#### Scenario: 两条通道同一份配置

- **WHEN** 一条任务经对话注册、另一条由用户手写进 `config.json`
- **THEN** 两者在同一张 `[cron].tasks` 表里，守护线程按同一套校验与判定处理；不存在第二份任务表

#### Scenario: 小时级任务同样不含任务知识

- **WHEN** 用户把一条任务改成 `at = "09:00"`、`every_hours = 1` 的「每小时拉取外部数据写入 vault」
- **THEN** 机制只把「每隔一小时到点」当作调度事实处理，MUST NOT 解析或生成数据文件路径、MUST NOT 内置任何
  数据抓取的模板或动作枚举；运行内容仍全部由 `prompt` 表达

### Requirement: 运行时定时守护

系统 SHALL 在应用**进程内**运行时间触发的评估循环，按本机本地时间评估 `[cron].tasks`；MUST NOT
安装、依赖或调用任何系统级守护（launchd / LaunchAgent / 登录项 / 系统 cron daemon）。

守护 SHALL 以「任务未暂停、本地时钟已越过该任务的一个**应触发时刻**、且该时刻尚未触发过」为唯一触发判据，
判定 MUST NOT 读文件系统、MUST NOT 写盘。应触发时刻集合 SHALL 由 `at` 与 `every_hours` 派生：以 `at` 为相位、每隔
`every_hours` 小时的**连续均匀网格**（`at + k × every_hours` 小时，k 为整数，跨日连续）；缺省 `every_hours` 时每天只有
`at` 一个时刻。`at` 的角色是「相位与分钟对齐」（决定网格落在哪些时刻），不是当天起点；`days` 过滤按每个应触发时刻所在
本地日期判定。同一任务在同一应触发时刻 MUST NOT 触发多于一次。守护 MUST NOT 提供 cron 表达式、
秒级触发、分钟级触发或非整小时的任意间隔——小时级由 `at` + `every_hours` 表达（以 `at` 为相位、每隔整数小时），
更细粒度或不规则的需求由多条任务表达或另立 change。

守护 SHALL 在主窗口就绪之后启动，其装载、线程创建与首次评估 MUST NOT 落在冷启动测量路径上
（ADR 0002 第 6 条：冷启动 <300ms）；周期评估 SHALL 只做本地时钟比较。应用进程不在运行时 MUST NOT
有任何触达（无通知、无运行、无后台补发）：这是运行时守护的定义，不是缺陷。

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

- **WHEN** 任务 `at` 为 `09:00`、`every_hours` 为 `1`，当前为当日 15:10（应用自 08:50 起一直运行，`last_fired` 为当日
  08:00——08:00 时刻已触发过，09:00–15:00 的各时刻均已各自触发过）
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

### Requirement: 拉取式兜底与判定函数共享

系统 SHALL 在**三个**时机调用与定时器**同一个**判定函数：①应用启动就绪之后一次；②主窗口每次
获得焦点时一次；③目标 vault 打开成功之后一次。MUST NOT 为实现兜底再写一份判定逻辑、MUST NOT 让
不同触发源各自判定不同的条件。

判定 SHALL 使用同一组输入（`at`、`every_hours`、`days`、当前本地时间、去重状态）与同一组输出（不动作 /
该应触发时刻已触发 / 应触发），并遵守同一去重规则。判定 MUST NOT 产生任何文件写。判定 SHALL 是：存在应触发时刻
`f` 满足「`f` 所在本地日期 = 今天、已记录的最近时刻 < `f` ≤ 现在、且 `f` 命中 `days`」⇒ 触发其中最晚的一个；不存在
这样的 `f` ⇒ 不动作。**今天之内错过多个应触发时刻时 SHALL 只补最晚一个**：被跳过的更早时刻 MUST NOT 逐个补发，也
MUST NOT 在之后被回补。**跨日 MUST NOT 补发**：昨天及更早的应触发时刻一律不补、不计入 `missed`。焦点触发在短时间内的
重复到达 SHALL 合并，MUST NOT 因焦点切换风暴产生多次判定或多次触发。

#### Scenario: 启动补触发

- **WHEN** 任务 `at` 为 `21:00`，应用于 22:30 启动，当日尚未触发
- **THEN** 启动后按触达策略触发一次并记录该应触发时刻（`last_fired`）

#### Scenario: 切前台补触发

- **WHEN** 应用整天在后台运行，用户在 22:00 切到 Lumir，当日尚未触发
- **THEN** 主窗口获得焦点时调用同一判定函数并触发一次

#### Scenario: 错过多次只补最近一次

- **WHEN** 任务 `at` 为 `09:00`、`every_hours` 为 `1`，应用自 08:50 起未运行，用户在 15:10 重新打开应用
- **THEN** 启动兜底只按最近一个已过点的应触发时刻（15:00）触发一次；09:00–14:00 的六个时刻不逐个补发，
  也不在后续评估里被回补；16:00 起按正常判据触发

#### Scenario: 当日已触发不重复

- **WHEN** 21:00 已触发过，用户在 21:30、22:00 多次切前台
- **THEN** 这些焦点触发不再投递通知、不再发起运行，也不写盘

#### Scenario: 跨日不补

- **WHEN** 任务 `at` 为 `16:30`（每日任务），昨日 16:30 应用未运行，今日 09:00 启动
- **THEN** 昨日的触发不补；今日 16:30 前判定为未到点

#### Scenario: 小时级跨日只补今天最晚一个

- **WHEN** 任务 `at` 为 `09:00`、`every_hours` 为 `1`，应用昨日全天未运行，今日 10:00 启动
- **THEN** 昨日的所有应触发时刻（00:00–23:00）不补发、不计入 `missed`；只按今天已过点的最晚一个应触发时刻
  （今日 10:00）触发一次，`missed` 只数今天被跳过的时刻；若今天尚无已过点时刻则不触发

#### Scenario: 判定不创建文件

- **WHEN** 触发源为定时器或拉取兜底，任务尚未被用户点击（`notify-then-run`）
- **THEN** 目标 vault 内无任何写入，`cron-state.json` 之外无任何写盘

### Requirement: 三档触达策略

每个任务的 `delivery` SHALL 取以下三档之一，缺省为 `notify-then-run`：

- `notify-then-run`：到点 SHALL 投递「到点」通知并记录该应触发时刻已触发，MUST NOT 在点击前发起运行；用户
  点击通知后 SHALL 唤起窗口、必要时打开目标 vault，并在交互会话槽位发起运行——点击即意图，无点击
  不产生任何模型调用。
- `run-then-notify`：到点 SHALL 静默发起运行并记录该应触发时刻已触发；运行到达终态后 SHALL 投递结果通知
  （正文只表明「已完成」或「运行失败」）；点击结果通知 SHALL 聚焦窗口并恢复该次运行的会话，MUST NOT
  重新运行。
- `silent-run`：到点 SHALL 静默发起运行并记录该应触发时刻已触发；MUST NOT 投递任何通知，结果只留在会话
  留存与诊断事件里。

三档 MUST 共用同一条运行实现（既有 harness 装配与发送通道），差别只在「何时通知、谁发起运行、
点击落地到哪」。通知投递失败时 MUST NOT 记录该应触发时刻已触发（允许下一次评估重试）；运行交接未被接受时
MUST NOT 记录该应触发时刻已触发。运行到达终态后 MUST NOT 在同一应触发时刻内自动重试（避免无人值守下的 token
风暴）；下一个应触发时刻是新的派发，不是上一次的重试。

#### Scenario: 默认档不在点击前花 token

- **WHEN** 任务的 `delivery` 缺省，到点条件满足
- **THEN** 只投递通知并记录 `last_fired`；无运行、无模型请求；直到用户点击通知才发起运行

#### Scenario: run-then-notify 静默运行后通知结果

- **WHEN** 任务 `delivery` 为 `run-then-notify`，到点条件满足
- **THEN** 无「到点」通知；运行在无用户点击的情况下发起；运行终态后投递一条结果通知；点击该通知
  恢复该次运行的会话且不重新运行

#### Scenario: silent-run 不通知

- **WHEN** 任务 `delivery` 为 `silent-run`，到点条件满足
- **THEN** 运行照常发起并完成；全程零通知；会话留存可经既有会话历史找到

#### Scenario: 通知投递失败不写去重

- **WHEN** 通知权限被拒或投递失败
- **THEN** `last_fired` 不写入；下一次评估（同一时刻内）再次尝试；不记录为已触发

#### Scenario: 同一时刻内不自动重试

- **WHEN** `run-then-notify` 任务在 15:00 时刻的运行以失败终态结束
- **THEN** 15:00 时刻内不自动重试；16:00 时刻照常作为一次新的派发发起运行

### Requirement: 任务定义与配置校验

`[cron]` 配置节 SHALL 为配置即数据形态（ADR 0002 第 5 条）：`tasks` 数组，每项为
`{id, name, vault, at, days?, every_hours?, prompt, delivery?, session?, model?, paused?}`。校验 SHALL 逐项进行——非法项只丢弃
该项并给一条人话 warning，其余任务照常生效；`tasks` 整键形状非法（非数组）或 `[cron]` 整节形状
非法 SHALL 走既有解析模型的整文件回落，MUST NOT 发明逐字段类型容忍。未知字段 SHALL 被忽略（与
既有配置口径一致）。

字段口径：`id` 非空且不含空白，重复 id 保留首项、丢弃后项并 warning；`vault` 为绝对路径（是否
存在不在装载期判定）；`at` 为 `HH:MM`（`00:00`–`23:59`）；`days` 可选，取 `mon`/`tue`/`wed`/
`thu`/`fri`/`sat`/`sun` 的非空数组，缺省为全周；`every_hours` 可选，整数且范围 `1..=23`，缺省为每日一次（只有
`at` 一个时刻）；`prompt` 必填且 trim 后非空；`delivery` 可选，
闭集合 `notify-then-run` / `run-then-notify` / `silent-run`，缺省 `notify-then-run`，闭集合外取值
回落缺省并保留任务 + warning；`session` 可选，闭集合 `new` / `dedicated`，缺省 `new`，闭集合外
取值回落缺省并保留任务 + warning；`model` 可选，非空字符串，形状非法只丢 `model` 并保留任务；`name` 必填，trim 后非空、不含换行、
不超过 40 个字符；缺失或形状非法时该任务按非法项丢弃 + 一条人话 warning（提示为该任务补上名称），
MUST NOT 回落到 `id` 或任何替代显示；`paused` 可选，布尔，缺省 `false`，
形状非法回落 `false` 并保留任务 + warning；`every_hours` 形状非法（非整数、`0`、负数、大于 `23`）时该任务按非法项
丢弃 + 一条人话 warning（`field = every_hours`），MUST NOT 回落到每日一次——频率是任务的核心设定，错频率的后果
（漏跑或跑飞）比丢弃更差，与 `at` 同口径。

任务集合 SHALL 在启动装载时读一次；运行期 SHALL 只经显式注册通道重载（工具写入配置后投递的
重载工作项，见「运行时任务集重载」），**MUST NOT** 监听配置文件、MUST NOT 在周期评估上重读配置
——手改配置文件**不单独触发重读**：其内容最迟在下一次启动或下一次注册通道触发的重载时被吸收
（该次重载读到的手改内容按正常规则生效，见「运行时任务集重载」）。`"tasks": []` SHALL 表示守护
空转：不触发任何任务、不报错，且 MUST NOT 终止守护线程。

「一条任务是否合法」SHALL 只有一处定义，装载期与调度工具共用同一校验实现与同一套原因文案；
两条通道唯一的差别是处置——装载期非法项丢弃并 warning，工具调用非法时拒绝写入并返回错误。

#### Scenario: 合法任务被调度

- **WHEN** 配置一条 `at = "21:00"`、`prompt` 非空、`vault` 为绝对路径的任务
- **THEN** 守护在本地 21:00 后按判定函数评估该任务；无需重启以外的额外动作

#### Scenario: 小时级任务被调度

- **WHEN** 配置一条 `at = "09:00"`、`every_hours = 1`、`prompt` 非空、`vault` 为绝对路径的任务
- **THEN** 守护在本地 09:00 起每个整点时刻按判定函数评估该任务；无需重启以外的额外动作

#### Scenario: 非法项只丢一项

- **WHEN** `tasks` 含两条任务，其中一条 `at` 为 `"25:00"`
- **THEN** 该条被丢弃并给出一条人话 warning（`cron_task_invalid`）；另一条任务照常生效

#### Scenario: 非法 every_hours 丢项

- **WHEN** `tasks` 含一条 `every_hours` 为 `0`（或 `2.5`、`-1`、`24`）的任务
- **THEN** 该条被丢弃并给出一条人话 warning（`cron_task_invalid`，`field = every_hours`）；其余任务照常生效；
  该任务不派发、不出现在任务列表

#### Scenario: 缺 prompt 丢项

- **WHEN** 某任务的 `prompt` 缺失或为空白字符串
- **THEN** 该任务被丢弃并给出一条人话 warning；其余任务照常生效

#### Scenario: 非法 delivery 回落默认档

- **WHEN** 某任务的 `delivery` 为 `"notify-me"`（闭集合外）
- **THEN** 该任务保留并按 `notify-then-run` 处理，另给一条人话 warning

#### Scenario: 缺名称的任务按非法项丢弃

- **WHEN** 某任务没有 `name`，或 `name` 为空白 / 含换行 / 超过 40 个字符
- **THEN** 该任务被丢弃并给出一条人话 warning（`cron_task_invalid`，`field = name`，提示补上名称）；其余任务照常生效；
  该任务不派发、不出现在任务列表

#### Scenario: 重复 id

- **WHEN** 两条任务的 `id` 相同
- **THEN** 保留首项、丢弃后项，并给出一条人话 warning

#### Scenario: 空任务表

- **WHEN** 配置为 `"cron": { "tasks": [] }` 或无 `[cron]` 节
- **THEN** 应用正常启动，守护不触发任何任务、无 warning

#### Scenario: 整节错形状回落

- **WHEN** 配置为 `"cron": "daily-log"`（整节不是对象）
- **THEN** 走整文件回落（全部字段回默认值 + 一条 warning），启动不失败

#### Scenario: 装载期与工具同一套校验

- **WHEN** 同一个非法形态（如 `at = "25:00"`）分别出现在配置文件与一次 `cron_task_create` 调用里
- **THEN** 两者给出的字段定位与原因文案逐字相同；处置不同（装载期丢该项 + warning，工具拒绝写入）

#### Scenario: 手改文件不单独触发重读

- **WHEN** 应用运行期间用户直接编辑 `config.json` 的 `[cron].tasks`，此后没有发生任何一次注册通道
  触发的重载
- **THEN** 运行期不重读该文件（无文件监听）：改动最迟在下一次启动后生效
- **AND** 若此后发生了一次注册通道触发的重载，该次重载读的是文件当下内容——先前未生效的手改可能
  一并被吸收（含按「新增任务」规则为手改新增的任务写种子）

### Requirement: 触发去重状态与持久化

触发去重状态 SHALL 落在配置目录根下的独立小文件 `cron-state.json`（与 `window-state.json` 同
惯例）；MUST NOT 写入 `config.json`，MUST NOT 写入任何 vault。存档 SHALL 记录每个任务**最近一次已派发或已播种的
应触发时刻**（`last_fired`，本地日期加时刻 `YYYY-MM-DD HH:MM` 的时间戳）与最近一次运行的会话标识（`session_id`，在场时），
并携带 schema 版本号。

存档 SHALL 另记一份**通知台账**（`notices`；只在 macOS 打包实例上写入——唯一消费者是跨进程点击
的识别与校验，其它平台没有消费者，MUST NOT 写没有消费者的台账）：每条已投递的通知一行——request
id、任务 id、通知种类、派发的本地日期、该次运行的会话标识（结果 / 失败通知在场时）。台账 SHALL
只服务**跨进程点击**的识别与校验，MUST NOT 被当作第二份任务表：它的键是 request id，不含调度要素，
也不参与派发判定；条目 SHALL 在写入时快照，后续运行 MUST NOT 改写既有条目。**台账 MUST NOT 成为
同进程点击的前提**：同进程通道的上下文来自投递点登记的进程内上下文表（见「通知的投递与点击唤起」）。

投递端口 SHALL 返回该条通知的 request id（平台不提供时由本仓显式指定），台账以它为键。台账的写入
SHALL 分两条路径，各自的原子性判据不同：

- 到点通知（`notify-then-run` 的派发）：台账条目 SHALL 与 `last_fired` 在**同一次**原子替换里
  落盘；
- 结果 / 失败通知（`run-then-notify` 的运行终态之后）：该路径不写 `last_fired`（派发时已写），
  台账条目 SHALL 在投递成功后与**当时的完整状态**在同一次原子替换里落盘，且条目的 `session_id`
  MUST 与同一次落盘里 `tasks.<task>.session_id` 逐字相同——MUST NOT 出现「会话标识已更新、台账
  条目缺失」或两者不一致。

台账 SHALL 有界（按派发日期与条数上限裁剪），裁剪 MUST NOT 触碰 `tasks` 段；两条路径的台账写失败
SHALL 降级为 warning（投递、`last_fired` 与 `session_id` 仍然成立）。**写失败的影响范围 SHALL 只限
跨进程通道**：该通知随后在**新进程**里被点击时不可被校验（无台账可查）；**同进程点击 MUST NOT
受影响**——它的上下文来自投递点登记的进程内上下文表，MUST NOT 因台账写失败而拒绝或降级。

`last_fired` SHALL 是「最近一次已派发或已播种的应触发时刻」，语义是「早于等于这一刻的所有应触发时刻都不再派发」。
它 SHALL 在两个时机写入：① 派发成功（通知投递成功，或运行交接被接受）；② 运行期注册或恢复引入的任务在**该时刻已过点**时
写入种子。种子 SHALL 把「现在及之前的所有应触发时刻」视为已播种（写 `last_fired` = 最晚一个 ≤ 现在的应触发时刻）：
运行期注册（对话式任务注册 / 运行时任务集重载）或恢复（「任务暂停」的恢复）时，若该任务已有应触发时刻已过，
SHALL 把最晚一个记为已触发，使任务从下一个未来时刻起正常派发，MUST NOT 补发已过的时刻。运行失败、运行被跳过、
通知投递失败 MUST NOT 写入；启动装载引入的任务 MUST NOT 写种子（启动补触发是既有语义）。`session_id` SHALL 由
运行终态回执更新，消费者是结果通知的会话恢复与 `dedicated` 的续写。

**schema 版本升为 2**：`last_fired` 由本地日期改为应触发时刻，与本 change 之前的旧存档不兼容。旧存档
（`version` 为 1，`last_fired` 只到本地日期粒度）SHALL 按「version 与实现不符」处理——视为没有去重状态，
MUST NOT 抛错、MUST NOT 阻断启动，记一条 warning；**不做逐条迁移**（旧值只到日期粒度，无法唯一确定当时
触发的是哪个时刻）。后果：升级当天，旧档已记为「当日已触发」的任务最多按新判据再触发一次（最近一个已过点的
应触发时刻），其后各时刻正常。

写入 SHALL 使用临时文件 + rename 原子替换；写失败 SHALL 降级为 warning，MUST NOT 阻断守护循环或
影响其它功能。写入者 SHALL 只有守护线程一处：调度工具 MUST NOT 写该文件（`list` 只读）。读取纪律：
文件缺失、不可读、非合法 JSON、`version` 与实现不符，四类对调用方的语义完全相同——「没有去重
状态」（最多导致一次重复触发），一律 MUST NOT 抛错、MUST NOT 阻断启动；缺失是常态不告警，其余
三类各记一条 warning。任务从配置删除后其状态记录 SHALL 惰性残留，MUST NOT 为清理它做启动期扫描。

#### Scenario: 当日至多一次

- **WHEN** 同一任务某应触发时刻已派发过（或已写入该时刻种子），随后多次触发判定
- **THEN** 不再投递通知、不再发起运行（状态文件记录该时刻）

#### Scenario: 跨日重新允许

- **WHEN** 某应触发时刻已触发，随后下一个应触发时刻到点（含跨到下一本地日期）且条件满足
- **THEN** 下一时刻按判据可再次触发一次（应触发时刻变化即重新允许）

#### Scenario: 注册种子

- **WHEN** 15:30 经调度工具注册一条 `at = "09:00"`、`every_hours = 1` 的新任务（注册时 09:00–15:00 的
  各时刻均已过点）
- **THEN** 状态文件里该任务 `last_fired` 为 15:00（最近一个已过点的应触发时刻），已过时刻不补发；16:00 起
  恢复正常判定

#### Scenario: 未过点的新任务不写种子

- **WHEN** 20:00 注册一条 `at = "21:00"` 的新任务
- **THEN** 状态文件不出现该任务的记录；21:00 后按正常判定派发

#### Scenario: 旧版状态文件视为无状态

- **WHEN** `cron-state.json` 的 `version` 为 1（升级前的旧档），且其中某任务的 `last_fired` 为今日日期
- **THEN** 应用正常启动并记一条 warning；该任务视为无状态，最多按新判据再触发一次（最近一个已过点的应触发时刻）；
  不做把日期换算成时刻的迁移

#### Scenario: 状态文件损坏

- **WHEN** `cron-state.json` 被截断或含非法 JSON
- **THEN** 应用正常启动，视为无状态（最多重复触发一次），并记一条 warning；跨进程点击因台账为空
  而被拒（`notice_unknown`）

#### Scenario: 会话标识随运行更新

- **WHEN** 一次运行到达终态并回执成功
- **THEN** `cron-state.json` 中该任务的 `session_id` 为本次运行的会话；点击结果通知可据此恢复

#### Scenario: 到点通知的台账与去重同次落盘

- **WHEN** 一条「到点」通知被投递并被系统确认送达
- **THEN** 同一次原子替换里既有该通知的台账条目（request id、任务、种类、派发本地日期），也有该
  任务该应触发时刻的 `last_fired`

#### Scenario: 结果通知的台账与完整状态同次落盘

- **WHEN** `run-then-notify` 的运行终态之后结果（或失败）通知被投递成功
- **THEN** 一次原子替换写入该通知的台账条目与当时的完整状态；条目里的 `session_id` 与
  `tasks.<task>.session_id` 逐字相同；`last_fired` 保持派发时写入的值不变

#### Scenario: 台账条目是快照，不被后续运行改写

- **WHEN** 同一任务次日再次运行并写入新的台账条目
- **THEN** 前一条目的各字段逐字不变；两条条目独立存在

#### Scenario: 台账有界且不碰去重字段

- **WHEN** 派发次数超过台账上限（或条目早于保留窗口）
- **THEN** 最旧的条目被裁剪；`tasks` 段的 `last_fired` / `session_id` 逐字不变

#### Scenario: 不污染配置与 vault

- **WHEN** 完成一次触发与一次运行
- **THEN** 去重状态只出现在 `cron-state.json`；`config.json` 无新增运行态字段；机制自身不向 vault
  写入任何内容（运行期写入由 agent 经既有工具与权限闸完成）

#### Scenario: 工具不写状态

- **WHEN** 一次 `cron_task_list` 调用读出 `last_fired`
- **THEN** 该文件的内容与 mtime 均不被改变（读取不产生写入）

### Requirement: 对话式任务注册

系统 SHALL 向交互会话的模型提供四件调度工具：`cron_task_create`、`cron_task_list`、
`cron_task_remove`、`cron_task_pause`。四件工具**不操作 vault**，因此不属 vault 操作工具类；它们是调度入口，与
`task`（编排工具）同属「不操作 vault 的工具」这一侧。

工具的参数 SHALL 与 `[cron].tasks` 的字段一一对应：`create` 取 `id` / `name` / `at` / `prompt`（必填）与
`days` / `every_hours` / `vault` / `delivery` / `session` / `model`（可选，缺省同配置口径）；`vault` 缺省时 SHALL
取会话当前的 vault 根并落成绝对路径；`list` 不接受参数，回执每项 SHALL 含 `name`、
`paused`、最近一次运行的摘要（见「运行记录」）与今日 token 用量（见「运行成本与错过留痕」）；`remove` 取 `id`；`pause` 取 `id` 与布尔 `paused`，
语义与界面上的暂停 / 恢复逐字相同（见「任务暂停」）。`name` 在工具与配置两侧一律必填，校验同一实现。

工具说明与「定时任务」固定段 SHALL 要求模型在调用 `create` 之前先起草 2–3 个候选名称交给用户选择
（或由用户自拟），以用户选定的那个作为 `name`；名称 SHALL 让人在通知中心第一眼看懂是什么事，MUST NOT
含 vault 绝对路径。候选与选择发生在对话里，MUST NOT 新增专用界面。

注册 SHALL 走与装载期**同一个**单条任务校验：`create` 的任一字段不合口径时 MUST NOT 写入配置，
SHALL 以结构化错误回执模型（错误码 `cron_task_invalid`，并给出该字段与该字段的人话原因，文案与
装载期的 warning 逐字同源）。`id` 的唯一性判据 SHALL 是配置文件里**出现的全部** `id`（含装载期
因非法而被丢弃的项）：重名时 MUST NOT 覆盖、MUST NOT 静默丢弃，SHALL 报 `cron_task_exists`；
`remove` 的目标不存在时 SHALL 报 `cron_task_not_found`。

`create` 写配置时 SHALL 只写调用方实际给出的字段——缺省的可选字段 MUST NOT 被写成显式值（它们
跟随出厂默认，见配置参考的写回纪律）；`vault` 是例外，缺省时必须落成绝对路径（运行坐标不能在
运行期重新推导）。写入 SHALL 走既有统一写通道（读、改、原子替换在同一把进程内写锁内），MUST NOT
新增第二套配置写入实现。工具的 `list` 只读：MUST NOT 写配置文件，MUST NOT 写去重状态文件。

四件工具 SHALL 只在**交互发送路径**注册；无人值守运行（cron 交接的工具白名单）与子运行（定义
白名单）MUST NOT 看见它们——定时运行不能给自己排新任务，子代理也不能；无人值守运行里即使出现这四件工具的调用（模型幻觉），也 SHALL 按拒绝回送模型且运行继续，MUST NOT 挂起等批准。任务的创建、修改与删除
SHALL 不需要改机制代码；`remove` + `create` 即「改一条任务」的唯一通道（本 capability 不提供
`update` 操作）。

每次注册动作 SHALL 落一条诊断事件（`cron_task_registered` / `cron_task_removed` /
`cron_task_rejected`），字段只含任务身份与调度要素（`id`、`at`、`days`、`every_hours`、`delivery`、`session`、
`effect`、错误码），MUST NOT 记录 `prompt` 全文——`prompt` 的私密内容只出现在批准卡与会话留存里。

#### Scenario: 对话里说一句就注册成任务

- **WHEN** 用户在交互会话里说「每天 21:00 提醒我写今日 log」，模型调用 `cron_task_create`
  （`id` / `at = "21:00"` / `prompt` 在场），用户在批准卡上采纳
- **THEN** 配置文件的 `[cron].tasks` 出现该任务；工具回执带该任务的生效形态与 `effect`；不经任何
  重启，守护线程在运行期接纳它（见「运行时任务集重载」）

#### Scenario: 小时级任务经对话注册

- **WHEN** 用户在交互会话里说「每小时检查一次 external 数据」，模型调用 `cron_task_create`
  （`at = "09:00"` / `every_hours = 1` / `prompt` 在场），用户在批准卡上采纳
- **THEN** 配置文件的 `[cron].tasks` 出现该任务（含 `every_hours`）；工具回执带该任务的生效形态与 `effect`；
  守护线程在运行期接纳它（见「运行时任务集重载」）

#### Scenario: 先选名称再注册

- **WHEN** 用户在交互会话里要求「每天 16:30 提醒我写日记」
- **THEN** 模型先给出 2–3 个候选名称请用户选择；用户选定后 `cron_task_create` 的 `name` 为所选名称；
  缺 `name` 的 `create` 调用回执 `cron_task_invalid`（`field = name`）且配置不变

#### Scenario: 非法参数不落盘

- **WHEN** 模型调用 `cron_task_create` 且 `at` 为 `"25:00"`（或 `every_hours` 为 `0`、`prompt` 空白、
  `vault` 非绝对路径）
- **THEN** 工具回执 `cron_task_invalid` 并带 `field` 与原因；配置文件逐字节不变；无诊断事件
  `cron_task_registered`

#### Scenario: 重名不覆盖

- **WHEN** 模型对一个已存在的 `id` 调用 `cron_task_create`
- **THEN** 工具回执 `cron_task_exists`（并指出既有任务的时刻），配置文件不变；模型可改用 `remove`
  或另一个 `id`

#### Scenario: 缺省键不被写死

- **WHEN** 模型调用 `cron_task_create` 时没有给 `delivery` / `session` / `days` / `every_hours`
- **THEN** 新任务项里这四个键**不出现**（生效时取缺省档，`every_hours` 缺省为每日一次）；`vault` 以绝对路径落盘

#### Scenario: 调度工具只在交互路径可用

- **WHEN** 无人值守运行（cron 交接的 `tool_policy` 只含 9 件 vault 工具）或子运行请求模型工具定义，
  且交互会话同时存在
- **THEN** 前两者的模型请求里 MUST NOT 出现这四件工具；交互发送路径的请求里有它们

### Requirement: 运行时任务集重载

守护线程 SHALL 在运行期接纳任务集的增删：工具写入配置后 SHALL 向该线程投递一条**只带重载意图、
不带任务载荷**的工作项，线程 SHALL 重读配置文件并替换任务集。任务表 MUST NOT 因此出现第二份
真源——运行期任务集的唯一来源始终是配置文件。

守护线程 MUST NOT 因任务表为空而退出（空表 SHALL 只表示空转：零派发、零报错）；否则运行期新增
的任务没有消费者。重载 MUST NOT 落在 tick 的常规路径上——周期间隔内的判定仍然只做纯内存比较，
重载只由显式工作项触发；文件变化本身 MUST NOT 触发重载（本 capability 不做文件监听）。重载读的是
配置文件**当下内容**：先前未重启生效的手改因此可能被这次重载一并吸收（含按「新增任务」规则为
手改新增的任务写种子）——这是「配置是唯一真源 + 重载重读整份文件」的必然结果，不是额外语义。

重载的失败与边界：配置重读失败 SHALL 保留既有任务集（MUST NOT 清空）、落一条 `config_warning`，
并把失败经回执交给调用方；重载 SHALL 同时更新与配置读数绑定的运行参数（如交接的轮次预算上限）；
被删除任务的在途运行 SHALL 允许收尾并回执，MUST NOT 因任务消失而丢弃其终态；任务集从空变为非空时
SHALL 补做一次通知权限检查（既有检查只覆盖「启动时已有任务」的路径）。

工具 SHALL 以一次性回执区分「已生效」与「配置已写入但运行时未确认」：只有收到线程确认时回执
`effect = active`；回执超时或通道断开时回执 `effect = pending_restart`，且 MUST NOT 回滚已写入的
配置（配置已写入是事实，回滚会制造第二个真源）。诊断事件 `cron_task_registered` /
`cron_task_removed` SHALL 只在 `effect = active` 时产出。

去重状态文件 SHALL 只有一个写者（守护线程）：工具 MUST NOT 写它；`list` 可读它（缺失或损坏时该
字段为空，不报错）。

#### Scenario: 注册后当天照常触发

- **WHEN** 20:00 注册一条 `at = "21:00"` 的 `notify-then-run` 任务，注册时今日尚未过点
- **THEN** 21:00 后守护线程按既有判定投递通知（`cron_notified(kind = trigger)`）；工具回执的
  `skip_today` 为 false

#### Scenario: 注册时已过点则当日不补触发

- **WHEN** 15:30 注册一条 `at = "09:00"`、`every_hours = 1` 的任务（今日 09:00–15:00 的各时刻均已过点、
  均未触发过）
- **THEN** 已过点的时刻 MUST NOT 投递通知、MUST NOT 发起运行；去重状态写入种子（`last_fired` = 最近一个
  已过点的应触发时刻 15:00，语义见「触发去重状态与持久化」）；工具回执的 `skip_today` 为 true；16:00 起按正常判定触发

#### Scenario: 空任务表不终止守护

- **WHEN** 启动时 `[cron].tasks` 为空，随后的会话里注册了一条任务
- **THEN** 该任务被运行期接纳并按判定触发（线程没有在空表时退出）

#### Scenario: 配置重读失败保留旧任务集

- **WHEN** 重载时配置文件不可读或不是合法 JSON
- **THEN** 既有任务集继续生效；落一条 `config_warning`；工具回执带失败原因，配置内容不被工具改写

#### Scenario: 删除后不再触发

- **WHEN** `cron_task_remove` 删除一条任务且重载已确认
- **THEN** 该任务不再进入派发；到点无通知、无运行；配置里不再有该任务项；其去重状态记录可惰性残留

#### Scenario: 运行时未确认时不谎报生效

- **WHEN** 工具写入配置成功但守护线程不存在（未运行或已退出），回执超时
- **THEN** 工具回执 `effect = pending_restart` 且配置保留；不产出 `cron_task_registered`

### Requirement: 定时任务能力告知与外部调度器禁令

系统 SHALL 在交互会话的系统上下文里注入一段「定时任务」固定段，与既有固定段（身份段、摘录回指
纪律、路径引用纪律）同族：正文的真源是仓内 Markdown 文件，编译期嵌入，装配清单记一条来源条目
（仓内相对路径、`exists: true`、注入文本字节数）。子运行的系统上下文 MUST NOT 注入该段（子运行
的工具白名单里没有调度工具，告知即噪音；子运行的身份段由定义正文承载）。

该段 SHALL 告知三件事：① 四件调度工具存在，以及「用户说到点提醒 / 定时检查 / 每小时 / 每隔几小时 / 每周某天」是使用
它们的时机；② 使用纪律——注册前先列出现有任务查重、改任务用删除 + 新建、任务的 `prompt` 必须
自包含（运行期是另一个会话，看不到当前对话）、缺省触达策略是「到点先通知、点击才运行」、注册前先起草 2–3 个候选名称请用户选择、
「每小时 / 每隔几小时」用 `every_hours` 表达；③ 禁令
——MUST NOT 用 `cli_run` 手搓系统级调度（LaunchAgent plist / `launchctl` / `crontab` / `at` /
systemd timer / 登录项 / 第三方调度器）；用户要求「应用没运行也要跑」时，说明这是产品边界并由用户
裁决，MUST NOT 自行找替代路径。

该段的**遵从度** SHALL 按抽样观察验收，MUST NOT 写成机器断言（mock provider 代表不了真实模型的
书写习惯，与「路径引用纪律」同口径）。

#### Scenario: 能力段注入与装配清单

- **WHEN** 建立一个新的交互会话
- **THEN** 系统上下文含「定时任务」段（工具名、使用纪律、外部调度器禁令）；`session_open` 的装配
  清单含该段的来源条目（仓内相对路径、`exists: true`）

#### Scenario: 子运行不含该段

- **WHEN** 一次子运行建立系统上下文
- **THEN** 其系统上下文不含该段；注入顺序与既有固定段不受影响

#### Scenario: 抽样观察（人工，不作机器判据）

- **WHEN** 用真实 provider 跑一轮 dogfood，让 agent 处理「每小时提醒我」这类请求（分别在有正解与
  用户明确要求「app 关着也要跑」两种情形下）
- **THEN** 抽样检查：前一种情形走调度工具（用 `every_hours`）而非 `cli_run` 手搓调度；后一种情形说明边界而不是自己
  搭 launchd。不满足时作为提示词迭代输入，MUST NOT 据此判本次实现失败
