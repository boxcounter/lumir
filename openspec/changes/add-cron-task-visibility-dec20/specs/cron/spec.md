## ADDED Requirements

### Requirement: 任务暂停

任务 SHALL 可暂停与恢复。暂停态 SHALL 存在配置里（任务项的 `paused` 键），MUST NOT 存进 `cron-state.json`：配置是
任务的唯一真源，暂停是用户对任务的设定而不是运行状态。界面上的暂停 / 恢复与 `cron_task_pause` SHALL 走同一个写入
实现（既有统一写通道 + 重载工作项），MUST NOT 各写一套。恢复时 SHALL 删去 `paused` 键而不是写成 `false`（与
「缺省键不被写死」同口径）。

暂停 MUST NOT 中止在途运行：在途运行照常收尾并回执。恢复时 SHALL 套用「注册种子」规则：若恢复时当日 `at` 已过，
SHALL 写当日种子，当日 MUST NOT 补触发；未过点则当日照常触发。暂停不改 `last_fired` 以外的任何去重状态。

界面上的暂停 / 恢复是用户在场的直接操作，MUST NOT 弹批准卡；`cron_task_pause` 由模型发起，SHALL 沿用调度工具的
既有批准口径。

#### Scenario: 暂停后到点不触发

- **WHEN** 20:00 在任务列表里暂停一条 `at = "21:00"` 的任务
- **THEN** 配置里该任务出现 `"paused": true`；21:00 后无通知、无运行；列表里该行显示已暂停

#### Scenario: 过点后恢复不补触发

- **WHEN** 21:30 恢复一条 `at = "21:00"`、当日未触发的已暂停任务
- **THEN** 配置里该任务的 `paused` 键被删除；`cron-state.json` 写入当日种子；当日不投递通知、不发起运行；次日照常

#### Scenario: 暂停不打断在途运行

- **WHEN** 一条 `run-then-notify` 任务的运行在途时被暂停
- **THEN** 该次运行照常完成并投递结果通知；此后不再派发，直到恢复

### Requirement: 立即运行

任务面板 SHALL 为每条任务提供「立即运行」（在「全部任务」行的行尾菜单里）。立即运行是用户在场的手动运行：SHALL
不论任务的 `delivery` 档，一律在交互会话槽位发起运行（与点击 `notify-then-run` 通知同一段发起实现），
使用户看见运行过程；目标 vault 不是当前 vault 时 SHALL 经既有 vault 打开链路切过去（用户的显式动作）。

立即运行 MUST NOT 读写 `last_fired`：它不消耗也不重置当日的定时触发。立即运行 MUST 遵守「同一任务同一时刻不得
有多个在途运行」：该任务已有在途运行时 SHALL 不发起新运行，改为打开该在途运行的会话。已暂停的任务 SHALL 仍可
立即运行（暂停只管定时派发）。立即运行 SHALL 记入运行记录，来源标为手动。

失败详情里的「再试一次」SHALL 走与「立即运行」**同一段**发起实现与同一套在途互斥判定，只在运行记录上多带一个
「由再试一次发起」的标记（时间线据此把成功的那次标为「重试成功」，并把原失败行标为「已由重试解决」）。

待处理提醒的主动作「现在运行」SHALL 语义等同点击那条到点通知：唤起并聚焦主窗口、必要时经既有 vault 打开链路
打开目标 vault、在交互会话槽位发起运行；同日已跑过或已有在途运行时按点击通知的同一判定处置（只打开已有会话 /
只聚焦），MUST NOT 另写一套。

#### Scenario: 立即运行不影响当日定时触发

- **WHEN** 10:00 对一条 `at = "21:00"` 的任务点「立即运行」
- **THEN** 交互会话槽位出现一次运行，prompt 作为用户消息在场；`cron-state.json` 的 `last_fired` 不变；21:00 照常触发

#### Scenario: 已有在途运行时不重复发起

- **WHEN** 一条任务的运行仍在途，用户再点「立即运行」
- **THEN** 不新建会话、不产生新的模型请求；界面打开该在途运行的会话

#### Scenario: 再试一次与立即运行同构

- **WHEN** 在失败详情里点「再试一次」，随后该次运行完成
- **THEN** 时间线新增一行并标注「重试成功」，原失败行标注「已由重试解决」；该任务的未解决失败计数归零

#### Scenario: 现在运行等同点击通知

- **WHEN** 在「等你处理」色块里对一条今天的待处理提醒点「现在运行」
- **THEN** 窗口被唤起、目标 vault 未打开时先打开、交互会话槽位出现一次运行；当日已跑过时只打开已有会话

### Requirement: 运行记录

守护线程 SHALL 为每条任务保存最近的运行记录，落在 `cron-state.json` 的 `runs` 段（键为任务 `id`，每任务至多 10 条，
新记录挤出最旧的）。每条记录 SHALL 只含：开始时间、来源（`scheduled` / `manual` / `click`）、终态
（`completed` / `failed` / `in_flight` / `notified`）、会话标识、失败归类（闭集合：卡在哪一步 + 原因，仅 `failed`
在场）与「是否由再试一次发起」的标记。MUST NOT 记录 prompt、运行正文或 vault 路径，也 MUST NOT 记录上游错误码
原文——归类后的两个闭集合码是失败原因的唯一留存形态。
`notify-then-run` 的「已通知、未点击」SHALL 作为一条终态为 `notified` 的记录出现，使用户能看到「提醒过但没处理」。

写者 SHALL 仍只有守护线程一处；任务面板与 `cron_task_list` 只读。`runs` 的读取纪律与该文件其余字段相同：缺失或
损坏时读作空记录，MUST NOT 报错、MUST NOT 阻断启动。任务从配置删除后其记录惰性残留，面板 MUST NOT 显示已删除任务。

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
## MODIFIED Requirements

### Requirement: 通用定时任务机制

系统 SHALL 提供通用定时任务机制：任务只以 `{id, name, vault, at, days?, prompt, delivery?, session?,
model?, paused?}` 声明「身份 + 给人看的名称 + 目标 vault + 调度 + 自然语言载荷 + 会话形态 + 触达策略 + 可选模型覆盖 + 暂停态」。
机制 MUST NOT 内置任何具体任务知识——MUST NOT 解析或生成笔记路径、MUST NOT 探测「该建的文件是否
已存在」、MUST NOT 提供占位符替换或模板实例化、MUST NOT 提供类型化动作枚举或条件表达式，实现代码
里 MUST NOT 出现任何任务 id、样例路径或样例小节标题的字面量。

任务「做什么」SHALL 全部由 `prompt` 表达；环境初始化与上下文装配 SHALL 是运行时职责：运行沿用既有
harness 会话装配（目标 vault 根 AGENTS.md 与既有三层指令上下文），由 agent 按 prompt 与 vault 约定
执行。新增、替换或删除任务 SHALL 只改配置（手写配置文件，或经交互会话里的调度工具，见「对话式任务
注册」）与对应 vault 的约定文档，MUST NOT 需要改机制代码。任务的**来源** SHALL 只有配置文件一处：
两条通道写的是同一份配置，MUST NOT 各自维护一份任务表；vault 文档只承载「这类任务怎么做」的约定，
MUST NOT 承载任务清单。

`name` 只是给人看的标签，机制 MUST NOT 从中解析任何语义；`paused` 只表示「不派发」，MUST NOT 携带任何任务知识。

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

### Requirement: 运行时定时守护

系统 SHALL 在应用**进程内**运行时间触发的评估循环，按本机本地时间评估 `[cron].tasks`；MUST NOT
安装、依赖或调用任何系统级守护（launchd / LaunchAgent / 登录项 / 系统 cron daemon）。

守护 SHALL 以「任务未暂停、本地日期属于 `days`、本地时钟已越过当日 `at`、且该任务当日尚未触发过」为唯一触发
判据，判定 MUST NOT 读文件系统、MUST NOT 写盘；同一任务在同一本地日期内 MUST NOT 触发多于一次。
守护 MUST NOT 提供 cron 表达式、秒级触发、一天多次触发或任意间隔（这类需求由多条任务表达或另立
change）。

守护 SHALL 在主窗口就绪之后启动，其装载、线程创建与首次评估 MUST NOT 落在冷启动测量路径上
（ADR 0002 第 6 条：冷启动 <300ms）；周期评估 SHALL 只做本地时钟比较。应用进程不在运行时 MUST NOT
有任何触达（无通知、无运行、无后台补发）：这是运行时守护的定义，不是缺陷。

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

### Requirement: 任务定义与配置校验

`[cron]` 配置节 SHALL 为配置即数据形态（ADR 0002 第 5 条）：`tasks` 数组，每项为
`{id, name, vault, at, days?, prompt, delivery?, session?, model?, paused?}`。校验 SHALL 逐项进行——非法项只丢弃
该项并给一条人话 warning，其余任务照常生效；`tasks` 整键形状非法（非数组）或 `[cron]` 整节形状
非法 SHALL 走既有解析模型的整文件回落，MUST NOT 发明逐字段类型容忍。未知字段 SHALL 被忽略（与
既有配置口径一致）。

字段口径：`id` 非空且不含空白，重复 id 保留首项、丢弃后项并 warning；`vault` 为绝对路径（是否
存在不在装载期判定）；`at` 为 `HH:MM`（`00:00`–`23:59`）；`days` 可选，取 `mon`/`tue`/`wed`/
`thu`/`fri`/`sat`/`sun` 的非空数组，缺省为全周；`prompt` 必填且 trim 后非空；`delivery` 可选，
闭集合 `notify-then-run` / `run-then-notify` / `silent-run`，缺省 `notify-then-run`，闭集合外取值
回落缺省并保留任务 + warning；`session` 可选，闭集合 `new` / `dedicated`，缺省 `new`，闭集合外
取值回落缺省并保留任务 + warning；`model` 可选，非空字符串，形状非法只丢 `model` 并保留任务；`name` 必填，trim 后非空、不含换行、
不超过 40 个字符；缺失或形状非法时该任务按非法项丢弃 + 一条人话 warning（提示为该任务补上名称），
MUST NOT 回落到 `id` 或任何替代显示；`paused` 可选，布尔，缺省 `false`，
形状非法回落 `false` 并保留任务 + warning。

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

#### Scenario: 非法项只丢一项

- **WHEN** `tasks` 含两条任务，其中一条 `at` 为 `"25:00"`
- **THEN** 该条被丢弃并给出一条人话 warning（`cron_task_invalid`）；另一条任务照常生效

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
  一并被吸收（含按「新增任务」规则为手改新增的任务写当日种子）

### Requirement: 通知的投递与点击唤起

系统 SHALL 经系统通知中心投递通知（macOS 上为通知中心；应用在后台、被遮挡或最小化时同样投递）。
通知标题 SHALL 为任务的 `name`，正文 SHALL 是通用文案（「到点」/「已完成」/「运行失败」）；MUST NOT
含任务 prompt 内容、文档正文或 vault 绝对路径。

通知权限：存在至少一条有效任务时，系统 SHALL 在启动装载期检查通知权限；权限未决定 SHALL 申请
一次（系统弹窗）；权限被拒 SHALL 给出一条人话 warning、MUST NOT 反复申请、MUST NOT 阻断守护的
判定或非通知类功能。

点击响应 SHALL 由两条通道接收，彼此不互为前提：macOS 打包实例由进程内常驻的 delegate 接收（跨进程
恢复见「进程退出后的通知点击恢复」），非 macOS 平台与 macOS dev flavour 沿用投递时登记的等待回调。
两条通道 MUST 交出**同一形状的已校验点击上下文**（request id、任务、通知种类、快照会话标识、派发
本地日期）并进入同一段处置实现，MUST NOT 各写一套。

上下文的来源按通道分，MUST NOT 互为前提：

- **进程内通道**（所有平台）：投递时 SHALL 把该条通知的上下文按 request id 登记进**进程内上下文表**
  ——任务、通知种类、结果 / 失败通知的会话快照在投递点都已知；点击时由 macOS 的 delegate 回调或
  非 macOS 的等待回调按 request id 取用（实现 MAY 用逐条闭包携带同一份上下文，判据是「按 request
  id 可取、不读持久化台账」）。MUST NOT 因为「本机没有台账」而降级成只传任务 id。
- **跨进程通道**（仅 macOS 打包实例）：上下文由通知台账校验得出（台账只在 macOS 打包实例写入）。

动作标识 SHALL 在平台层归一化：系统默认动作（`UNNotificationDefaultActionIdentifier`）归一为内部
`tap`，MUST NOT 依赖任何依赖库的转换层（自持后那一层已不存在）；dismiss 与自定义动作 MUST 保持
非处置路径。收到 `tap` 后，系统 SHALL 按上下文里的通知种类执行：`notify-then-run` → 唤起并聚焦主
窗口、必要时经既有 vault 打开链路打开目标 vault、在交互会话槽位发起运行；`run-then-notify` →
唤起并聚焦主窗口、恢复**该条通知对应的那次运行**的会话（取自上下文快照：进程内通道来自投递点构造
的那份，跨进程通道来自台账，MUST NOT 用任务的最新会话）。任一步失败 SHALL 落一条诊断事件并给人话
反馈，MUST NOT 静默。诊断事件 SHALL 带 `source` 字段区分来源（进程内 / 跨进程恢复）。

重复点击同一通知 SHALL 幂等：当日该任务已有运行会话时，只聚焦并打开该会话，MUST NOT 重复发起
运行，MUST NOT 产生重复的模型请求。

点击结果通知（`run-then-notify` / `silent-run` 的终态通知，以及幂等重复点击）时的**键盘焦点** SHALL
保持在点击前的正文编辑器上：系统 SHALL 展开 harness pane 并恢复该次运行的会话（pane 已存在时同样
确保可见与内容恢复），但 MUST NOT 把焦点移到 harness composer，MUST NOT 改变正文的阅读位置。显式
打开 / 切换 harness（`harness.toggle` 等用户主动动作）的 composer 聚焦行为 MUST NOT 受此条影响。

#### Scenario: 到点通知内容

- **WHEN** `notify-then-run` 任务到点，通知被投递
- **THEN** 通知标题为任务 `name`，正文为通用文案；不含 prompt、文档内容或绝对路径

#### Scenario: 点击通知发起运行

- **WHEN** 通知已投递，用户点击通知本体
- **THEN** 主窗口被唤起并置于前台；目标 vault 未打开时先打开；交互会话槽位出现一次新运行，任务的
  prompt 作为用户消息在场；运行事件与结果可在界面上观察

#### Scenario: 结果通知点击恢复会话

- **WHEN** `run-then-notify` 的结果通知被点击
- **THEN** 窗口被唤起，该次运行的会话被恢复并可继续对话；不产生第二次运行

#### Scenario: 结果通知点击不抢正文焦点

- **WHEN** 文档编辑器持有键盘焦点时，用户点击 `run-then-notify` 的结果通知（harness pane 关闭或已
  打开两种状态）
- **THEN** 窗口被唤起、harness pane 展开 / 保持可见、该次运行的会话恢复并可继续对话；键盘焦点仍在
  正文编辑器，正文的阅读位置不变；随后的键入落在正文而不是 harness composer

#### Scenario: 默认动作归一化为 tap

- **WHEN** 用户点击通知正文，系统报告的 `actionIdentifier` 是
  `UNNotificationDefaultActionIdentifier`
- **THEN** 平台层把它归一化为内部 `tap`，该次点击进入处置（发起运行或恢复会话）；`dismiss` 与
  自定义动作不进入处置，只按既有防御性口径落 warning

#### Scenario: 非 macOS 无台账仍能点击恢复

- **WHEN** 非 macOS 平台上一条 `run-then-notify` 的结果通知被点击，而本机没有任何持久化台账
  （`notices` 段为空或不存在）
- **THEN** 点击上下文由投递时登记的进程内上下文表构造（闭包携带同一份；任务、通知种类、该次运行
  的会话快照），进入同一段处置并恢复该次会话；`cron_click.source` 为 `in-process`；MUST NOT 因
  「台账查不到」而拒绝

#### Scenario: 台账写失败后同进程点击照常

- **WHEN** 一条通知的台账条目落盘失败（warning 已记），此后**同一进程内**该通知被点击
- **THEN** 上下文由投递点登记的进程内上下文表给出，点击照常处置（发起运行或恢复该次会话）；
  MUST NOT 落 `notice_unknown`，MUST NOT 因台账缺失拒绝

#### Scenario: 两种来源共用同一段处置

- **WHEN** 一条通知在投递它的进程内被点击，另一条在进程退出后被点击
- **THEN** 两者落到同一段处置实现，并交出同一形状的已校验点击上下文（request id、任务、通知
  种类、快照会话标识、派发日期）：vault 打开、窗口唤起、发起运行或恢复会话的行为逐项相同；
  诊断里仅以 `cron_click.source` 区分来源

#### Scenario: 权限被拒

- **WHEN** 用户拒绝通知权限，配置含合法任务
- **THEN** 启动不失败，产生一条人话 warning；到点不投递通知、不写 `last_fired`；其它任务形态
  （如 `silent-run`）的判定与运行不受影响

#### Scenario: 重复点击幂等

- **WHEN** 同一 `notify-then-run` 通知被连续点击两次，第一次已发起运行
- **THEN** 第二次只聚焦并打开已有运行会话；不新建第二个会话、不产生第二次模型请求

### Requirement: 对话式任务注册

系统 SHALL 向交互会话的模型提供四件调度工具：`cron_task_create`、`cron_task_list`、
`cron_task_remove`、`cron_task_pause`。四件工具**不操作 vault**，因此不属 vault 操作工具类；它们是调度入口，与
`task`（编排工具）同属「不操作 vault 的工具」这一侧。

工具的参数 SHALL 与 `[cron].tasks` 的字段一一对应：`create` 取 `id` / `name` / `at` / `prompt`（必填）与
`days` / `vault` / `delivery` / `session` / `model`（可选，缺省同配置口径）；`vault` 缺省时 SHALL
取会话当前的 vault 根并落成绝对路径；`list` 不接受参数，回执每项 SHALL 含 `name`、
`paused` 与最近一次运行的摘要（见「运行记录」）；`remove` 取 `id`；`pause` 取 `id` 与布尔 `paused`，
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
`cron_task_rejected`），字段只含任务身份与调度要素（`id`、`at`、`days`、`delivery`、`session`、
`effect`、错误码），MUST NOT 记录 `prompt` 全文——`prompt` 的私密内容只出现在批准卡与会话留存里。

#### Scenario: 对话里说一句就注册成任务

- **WHEN** 用户在交互会话里说「每天 21:00 提醒我写今日 log」，模型调用 `cron_task_create`
  （`id` / `at = "21:00"` / `prompt` 在场），用户在批准卡上采纳
- **THEN** 配置文件的 `[cron].tasks` 出现该任务；工具回执带该任务的生效形态与 `effect`；不经任何
  重启，守护线程在运行期接纳它（见「运行时任务集重载」）

#### Scenario: 先选名称再注册

- **WHEN** 用户在交互会话里要求「每天 16:30 提醒我写日记」
- **THEN** 模型先给出 2–3 个候选名称请用户选择；用户选定后 `cron_task_create` 的 `name` 为所选名称；
  缺 `name` 的 `create` 调用回执 `cron_task_invalid`（`field = name`）且配置不变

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
- **THEN** 前两者的模型请求里 MUST NOT 出现这四件工具；交互发送路径的请求里有它们

### Requirement: 定时任务能力告知与外部调度器禁令

系统 SHALL 在交互会话的系统上下文里注入一段「定时任务」固定段，与既有固定段（身份段、摘录回指
纪律、路径引用纪律）同族：正文的真源是仓内 Markdown 文件，编译期嵌入，装配清单记一条来源条目
（仓内相对路径、`exists: true`、注入文本字节数）。子运行的系统上下文 MUST NOT 注入该段（子运行
的工具白名单里没有调度工具，告知即噪音；子运行的身份段由定义正文承载）。

该段 SHALL 告知三件事：① 四件调度工具存在，以及「用户说到点提醒 / 定时检查 / 每周某天」是使用
它们的时机；② 使用纪律——注册前先列出现有任务查重、改任务用删除 + 新建、任务的 `prompt` 必须
自包含（运行期是另一个会话，看不到当前对话）、缺省触达策略是「到点先通知、点击才运行」、注册前先起草 2–3 个候选名称请用户选择；③ 禁令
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

- **WHEN** 用真实 provider 跑一轮 dogfood，让 agent 处理「每天提醒我」这类请求（分别在有正解与
  用户明确要求「app 关着也要跑」两种情形下）
- **THEN** 抽样检查：前一种情形走调度工具而非 `cli_run` 手搓调度；后一种情形说明边界而不是自己
  搭 launchd。不满足时作为提示词迭代输入，MUST NOT 据此判本次实现失败
