# cron Specification

## Purpose

通用定时任务机制：按配置里的任务表在到点时（并由 app 启动 / 切前台补判一次）叫醒一个无人值守的 harness 运行，任务以自然语言自述「何时 / 在哪个 vault / 做什么」，机制本身 MUST NOT 内置任何具体任务知识。覆盖：运行时守护与拉取式兜底共用同一判定函数、三档触达策略（notify-then-run / run-then-notify / silent-run）、运行装配与会话形态（每次触发新会话 / 专用会话续写 / 模型覆盖 / 需批准时中止）、通知投递与点击唤起、通知送不出去时的可见面（注册告知 + 投递连续失败的可见提示）、任务定义与配置校验、触发去重状态与持久化。由 change `add-cron-runtime-daemon` 归档并入（2026-10-24，实现 M568–M625），并由 change `surface-cron-notify-failure` 归档并入（2026-10-24，实现 M635——通知资格成因的注册告知与第三次连续投递失败的可见提示）。

## Requirements

### Requirement: 通用定时任务机制

系统 SHALL 提供通用定时任务机制：任务只以 `{id, name, vault, at, days?, every_hours?, prompt, executor?, script?,
interpreter?, script_args?, timeout?, write_dirs?, net_hosts?, delivery?, session?, model?, paused?}` 声明
「身份 + 给人看的名称 + 目标 vault + 调度（时刻 + 星期 + 小时间隔）+ 载荷（自然语言或脚本）+ 执行者 + 脚本的能力清单 + 会话形态 + 触达策略 + 可选模型覆盖 + 暂停态」。
机制 MUST NOT 内置任何具体任务知识——MUST NOT 解析或生成笔记路径、MUST NOT 探测「该建的文件是否
已存在」、MUST NOT 提供占位符替换或模板实例化、MUST NOT 提供类型化动作枚举或条件表达式，实现代码
里 MUST NOT 出现任何任务 id、样例路径或样例小节标题的字面量。

任务的执行者 SHALL 由 `executor` 声明：`agent`（缺省，载荷是 `prompt`）或 `script`（载荷是 `<目标 vault>/.lumir/scripts/` 下的
脚本文件与它的能力清单，见「脚本执行者」）。`executor` 为 `script` 时，`prompt` MUST NOT 被解析、替换或送入任何模型回合——
脚本运行不调模型；`executor` 为 `agent` 时，脚本相关字段 MUST NOT 出现（见「任务定义与配置校验」）。

任务「做什么」SHALL 全部由载荷表达：`agent` 任务的载荷是 `prompt`，`script` 任务的载荷是脚本文件；脚本**能做多少**由能力清单
（`write_dirs` 可写目录 + `net_hosts` 可访问的网络主机）表达，能力清单是用户批准的对象。环境初始化与上下文装配 SHALL 是运行时职责：
`agent` 任务沿用既有 harness 会话装配（目标 vault 根 AGENTS.md 与既有三层指令上下文），由 agent 按 prompt 与 vault 约定执行；
`script` 任务只经既有命令执行通道运行脚本，不装配会话。新增、替换或删除任务 SHALL 只改配置（手写配置文件，或经交互会话里的调度
工具，见「对话式任务注册」）与对应 vault 的约定文档，MUST NOT 需要改机制代码。任务的**来源** SHALL 只有配置文件一处：
两条通道写的是同一份配置，MUST NOT 各自维护一份任务表；vault 文档只承载「这类任务怎么做」的约定，MUST NOT 承载任务清单。

`name` 只是给人看的标签，机制 MUST NOT 从中解析任何语义；`paused` 只表示「不派发」，MUST NOT 携带任何任务知识；
`every_hours` 只表达「自 `at` 起每隔整数小时」的调度间隔，机制 MUST NOT 从中解析任何任务知识；
`executor` 与脚本字段只声明「由谁执行、执行哪个文件、能写哪里、能连哪里」，MUST NOT 携带任何任务知识。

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

#### Scenario: 脚本任务的载荷不进模型

- **WHEN** 一条 `executor = script` 的任务到点运行
- **THEN** 机制只经既有命令执行通道运行该脚本；不发起模型回合、不装配会话、不把 `prompt` 或脚本正文送入任何模型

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

落地目标与点击结果通知：上下文带落地目标时，系统 SHALL 展开 harness pane 并恢复该次运行的会话，同时打开目标文件
并定位，落地后键盘焦点 SHALL 交给目标编辑器（走既有「先交还焦点再落点」的实现），harness pane MUST NOT 抢焦点；
上下文不带落地目标时 MUST 维持现行行为——键盘焦点留在点击前的正文编辑器、正文的阅读位置不变。本条「点击结果通知时
的键盘焦点 SHALL 保持在点击前的正文编辑器上、MUST NOT 改变正文的阅读位置」因此只在上下文不带落地目标时逐字成立；
依据是 ADR 0015 第 5 条（用户点击通知时 Lumir 按回报打开并定位）。

落地失败（目标文件不存在、目标 vault 切换被拒等）SHALL 给一句人话，MUST NOT 因此把一次已接受的点击变成拒绝：该次
运行的会话恢复照常。跨进程点击的接收判据（动作是 `tap`、request id 在台账、任务仍在、派发日期是今天）逐字不变；
被判拒的点击（`notice_unknown` / `task_unknown` / `notice_stale`）MUST NOT 落地。

脚本运行没有会话可恢复：`run-then-notify` 的结果通知被点击时 SHALL 只唤起窗口并打开任务列表，MUST NOT 尝试恢复会话、
MUST NOT 重新运行（脚本运行的会话标识为空）。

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

#### Scenario: 结果通知点击带目标时恢复会话并落地

- **WHEN** 用户点击一条 `run-then-notify` 的结果通知，该次运行回报过落地位置
- **THEN** 窗口被唤起，harness pane 展开并恢复该次运行的会话；目标文件被打开并按三档降级定位；键盘焦点
  落在目标编辑器上，harness composer 不持焦；不产生第二次运行

#### Scenario: 结果通知点击无目标时维持现行行为

- **WHEN** 用户点击一条结果通知，该次运行没有回报落地位置
- **THEN** 行为与现行逐字相同：窗口被唤起、会话恢复、键盘焦点仍在正文编辑器、正文阅读位置不变

#### Scenario: 跨进程点击结果通知同样落地

- **WHEN** 应用已退出，用户点击一条结果通知，新进程按台账校验通过，且台账条目带落地目标
- **THEN** 与进程内点击走同一段处置：会话恢复加打开目标文件并定位；诊断里只以 `cron_click.source` 区分来源

#### Scenario: 落地失败不连累会话恢复

- **WHEN** 用户点击一条带落地目标的结果通知，而目标文件已被删除
- **THEN** 该次运行的会话照常恢复；给一句人话说明运行结果指向的文件已不存在；不出现拒绝语义

#### Scenario: 结果通知点击不恢复会话

- **WHEN** 用户点击一条脚本任务的结果通知
- **THEN** 窗口被唤起并打开任务列表；不恢复任何会话、不重新运行脚本、不产生模型请求

### Requirement: 任务定义与配置校验

`[cron]` 配置节 SHALL 为配置即数据形态（ADR 0002 第 5 条）：`tasks` 数组，每项为
`{id, name, vault, at, days?, every_hours?, prompt, executor?, script?, interpreter?, script_args?, timeout?, write_dirs?, net_hosts?, delivery?, session?, model?, paused?}`。校验 SHALL 逐项进行——非法项只丢弃
该项并给一条人话 warning，其余任务照常生效；`tasks` 整键形状非法（非数组）或 `[cron]` 整节形状
非法 SHALL 走既有解析模型的整文件回落，MUST NOT 发明逐字段类型容忍。未知字段 SHALL 被忽略（与
既有配置口径一致）。

字段口径：`id` 非空且不含空白，重复 id 保留首项、丢弃后项并 warning；`vault` 为绝对路径（是否
存在不在装载期判定）；`at` 为 `HH:MM`（`00:00`–`23:59`）；`days` 可选，取 `mon`/`tue`/`wed`/
`thu`/`fri`/`sat`/`sun` 的非空数组，缺省为全周；`every_hours` 可选，整数且范围 `1..=23`，缺省为每日一次（只有
`at` 一个时刻）；`prompt` 在 `executor` 缺省或为 `agent` 时必填且 trim 后非空，
在 `executor` 为 `script` 时不必填（给了也不解析、不送模型）；`delivery` 可选，
闭集合 `notify-then-run` / `run-then-notify` / `silent-run`，缺省 `notify-then-run`，闭集合外取值
回落缺省并保留任务 + warning；`session` 可选，闭集合 `new` / `dedicated`，缺省 `new`，闭集合外
取值回落缺省并保留任务 + warning；`model` 可选，非空字符串，形状非法只丢 `model` 并保留任务；`name` 必填，trim 后非空、不含换行、
不超过 40 个字符；缺失或形状非法时该任务按非法项丢弃 + 一条人话 warning（提示为该任务补上名称），
MUST NOT 回落到 `id` 或任何替代显示；`paused` 可选，布尔，缺省 `false`，
形状非法回落 `false` 并保留任务 + warning；`every_hours` 形状非法（非整数、`0`、负数、大于 `23`）时该任务按非法项
丢弃 + 一条人话 warning（`field = every_hours`），MUST NOT 回落到每日一次——频率是任务的核心设定，错频率的后果
（漏跑或跑飞）比丢弃更差，与 `at` 同口径。

脚本字段口径（`executor` 为 `script` 时）：`executor` 可选，闭集合 `agent` / `script`，缺省 `agent`，闭集合外取值
回落缺省并保留任务 + warning；`script` 必填，是 `.lumir/scripts/` 下的**扁平文件名**（非空、最多 128 个 UTF-8 字节、不以 `.` 开头、不含空白、控制字符、路径分隔符或 `..`），
在任务表内 SHALL 唯一（重名保留首项、丢弃后项并 warning）；`interpreter` 可选，闭集合 `bash` / `sh` / `zsh` /
`python3` / `node`，缺省 `bash`，闭集合外取值回落缺省并保留任务 + warning；`script_args` 可选，字符串数组，
缺省为空，形状非法按非法项丢弃 + warning；`timeout` 可选，整数秒，闭区间 1–1800，缺省 60，形状非法回落缺省并
保留任务 + warning。

**能力清单**（`executor` 为 `script` 时两项都 MUST 出现，缺任一按非法项丢弃 + warning）：`write_dirs` 是 vault 相对路径
数组，每项非空、不以 `/` 开头、不含 `..` 段，解析后 MUST 落在目标 vault 内（声明 vault 之外的写入范围按非法项丢弃）；
`net_hosts` 是主机名数组，每项非空且不含空白与 `/`。两项都可以是**空数组**（表示「不写 vault 内任何文件」/「不访问任何主机」）。
`net_hosts` 非空**仅声明用途、不是白名单**（第一版网络不受限制，见「脚本执行者」）。
能力清单是用户批准的对象（见「脚本执行者」），装载期只校验形状，MUST NOT 在装载期读脚本文件或解析主机。脚本内容指纹不在任务配置里——它只在独立授权记录 `cron-script-approvals.json`（见「脚本执行者」）。

`executor` 缺省或为 `agent` 的任务出现 `script` / `interpreter` / `script_args` / `timeout` /
`write_dirs` / `net_hosts` 任一字段时，该任务按非法项丢弃 + 一条人话 warning（提示「agent 任务不接受脚本字段」），
MUST NOT 静默忽略。脚本文件是否存在、MUST NOT 在装载期判定（与 `vault` 同口径），运行前按「脚本执行者」的指纹与可读性检查处理。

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

- **WHEN** 某任务的 `prompt` 缺失或为空白字符串（`executor` 缺省或为 `agent`）
- **THEN** 该任务被丢弃并给出一条人话 warning；其余任务照常生效

#### Scenario: 非法 delivery 回落默认档

- **WHEN** 某任务的 `delivery` 为 `"notify-me"`（闭集合外）
- **THEN** 该任务保留并按 `notify-then-run` 处理，另给一条人话 warning

#### Scenario: 缺名称的任务按非法项丢弃

- **WHEN** 某任务没有 `name`，或 `name` 为空白 / 含换行 / 超过 40 个字符
- **THEN** 该任务被丢弃并给出一条人话 warning（`cron_task_invalid`，`field = name`，提示补上名称）；其余任务照常生效；
  该任务不派发、不出现在任务列表

#### Scenario: 脚本内容指纹不在任务配置里

- **WHEN** 某任务 `executor` 为 `script`、`script` 合法，配置里没有脚本内容指纹字段
- **THEN** 该任务合法：脚本内容指纹不在任务配置里，而在独立授权记录 `cron-script-approvals.json`（见「脚本执行者」）；配置里若出现 `script_sha256` 字段按未知字段忽略

#### Scenario: 脚本任务缺能力清单按非法项丢弃

- **WHEN** 某任务 `executor` 为 `script`，但缺 `write_dirs` 或缺 `net_hosts`
- **THEN** 该任务被丢弃并给出一条人话 warning（`cron_task_invalid`，`field = write_dirs` / `net_hosts`，提示脚本任务必须声明能力清单）；
  其余任务照常生效

#### Scenario: 能力清单允许空数组

- **WHEN** 某任务 `executor` 为 `script`，`write_dirs` 与 `net_hosts` 都是空数组
- **THEN** 该任务合法（表示不写 vault 内任何文件、不访问任何主机）；运行期沙箱按空的可写根强制、网络关闭（不发射网络放行规则）

#### Scenario: 非空 net_hosts 仅声明用途

- **WHEN** 某任务 `executor` 为 `script`，`net_hosts` 非空（如 `["api.example.com"]`）
- **THEN** 该任务合法；`net_hosts` 仅声明用途、不是白名单——运行期网络不受限制（脚本可访问任意主机）；批准卡在确认前醒目写明「可访问任意主机」与数据外发风险

#### Scenario: 声明 vault 之外的写入范围按非法项丢弃

- **WHEN** 某任务 `executor` 为 `script`，`write_dirs` 含绝对路径、含 `..` 段，或解析后落在目标 vault 之外
- **THEN** 该任务被丢弃并给出一条人话 warning（`cron_task_invalid`，`field = write_dirs`）；其余任务照常生效

#### Scenario: agent 任务带脚本字段按非法项丢弃

- **WHEN** 某任务 `executor` 缺省（`agent`），却带了 `script` 或 `write_dirs`
- **THEN** 该任务被丢弃并给出一条人话 warning（提示「agent 任务不接受脚本字段」）；MUST NOT 静默忽略这两个字段

#### Scenario: 脚本文件名重复

- **WHEN** 两条脚本任务的 `script` 是同一个文件名
- **THEN** 保留首项、丢弃后项并给出一条人话 warning（一个脚本文件只被一条任务引用）

#### Scenario: 非法 interpreter 回落默认档

- **WHEN** 某任务 `executor` 为 `script`，`interpreter` 为 `"perl"`（闭集合外）
- **THEN** 该任务保留并按 `bash` 处理，另给一条人话 warning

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

### Requirement: 通知送不出去时的注册告知

`cron_task_create` 在注册 `notify-then-run` 档任务、且通知权限判据为「送不出去」时 SHALL 在工具
回执里携带一句人话告知（字段 `notice`）；同一份判据 SHALL 在诊断面落一条 `config_warning`。
两处 MUST 读**同一份**权限快照（守护线程申请一次后回流），MUST NOT 各自发起一次授权申请。

判据 SHALL 区分两种成因，两者的告知 MUST NOT 共用一句：

- 系统里没有本客户端的授权记录（申请未获批准且 `authorizationStatus` 为 `NotDetermined`）⇒
  告知 SHALL 陈述「系统未认可当前 Lumir 的通知身份（安装包缺少有效签名）」，MUST NOT 引导用户
  去系统设置打开——那是另一个签名身份的条目，改它不解决问题；
- 系统记录为拒绝（`authorizationStatus` 为 `Denied`）⇒ 告知 SHALL 引导用户到系统设置打开。

告知 SHALL 由模型在回复里原样转达（提示词层给出该义务），MUST NOT 只在诊断日志里出现。
`run-then-notify` 与 `silent-run` 档 MUST NOT 在注册回执里出这句话：前者运行照常发生、后者不发
通知，两者的投递失败由「投递连续失败的可见提示」收口。判据无法得出（申请 / 查询失败、重载回执
丢失）时 MUST NOT 出这句话。

告知的取列 SHALL 按注册那一刻的界面语言决定（与原生对话框标题的选择口径同源）。

#### Scenario: 身份未被认可时回执说清成因

- **WHEN** 打包实例的系统里没有本客户端的通知授权记录，交互会话注册一条 `notify-then-run` 任务
- **THEN** 回执带 `notice`，内容陈述系统未认可当前 Lumir 的通知身份（安装包缺少有效签名）与
  「这条任务到点不会有提醒」，且不含「去系统设置打开」式引导

#### Scenario: 用户拒绝与身份未被认可的措辞不同

- **WHEN** 权限判据为「系统记录为拒绝」
- **THEN** `notice` 引导用户到系统设置打开本应用的通知权限，且与身份档的句子不逐字相同

#### Scenario: 其它触达档不出注册告知

- **WHEN** 注册 `run-then-notify` 或 `silent-run` 任务，且通知送不出去
- **THEN** 回执没有 `notice` 字段

#### Scenario: 无法判定时不报

- **WHEN** 授权申请或设置查询本身失败（判据为「无法判定」），或重载回执丢失
- **THEN** 回执没有 `notice` 字段；诊断面留一条 warning，注册仍按既有口径报告生效状态

### Requirement: 投递连续失败的可见提示

通知投递 SHALL 记账连续失败次数，一次成功投递 SHALL 清零。连续失败次数达到 3 次时 SHALL 在
app 内给一条可见提示（复用既有 `cron:notice` 提示通道），同一段连续失败 MUST NOT 重复提示；
清零后再次达到阈值 SHALL 重新提示。

提示文案 SHALL 由前端按文案表取值，后端只发 `code` 与参数（MUST NOT 持有可见文案）。身份未被
系统认可的成因与其它成因 SHALL 使用不同的 `code`：前者 SHALL 陈述签名身份事实，MUST NOT 把
「去系统设置打开」表述为唯一出路；后者 SHALL 提示用户检查系统设置里的权限。

提示 MUST NOT 改变投递语义：失败仍不写 `last_fired`、仍按既有节奏重试；提示本身失败（通道不
在场）MUST NOT 升级为投递失败。

#### Scenario: 第三次连续失败时上屏一次

- **WHEN** 同一进程内通知投递连续失败达到 3 次（中间没有一次成功）
- **THEN** app 内出现一条提示，正文带当时的连续失败次数；第 4 次及以后的失败不再重复上屏

#### Scenario: 成功投递清零后重新计数

- **WHEN** 连续失败 2 次后有一次投递成功，随后再次连续失败 3 次
- **THEN** 第二次达到阈值时重新上屏一条提示

#### Scenario: 身份成因与其它成因的措辞不同

- **WHEN** 提示上屏时权限快照为「系统未认可身份」
- **THEN** 文案点名「安装包缺少有效签名」这一成因；快照为其它值或未探测时使用通用文案

#### Scenario: 提示通道不在场不改变判定

- **WHEN** 前端未订阅 `cron:notice`（事件无人接收）
- **THEN** 投递失败仍按既有口径重试与落诊断事件，不因提示丢失而改变任务状态

### Requirement: 对话式任务注册

系统 SHALL 向交互会话的模型提供五件调度工具：`cron_task_create`、`cron_task_list`、
`cron_task_remove`、`cron_task_pause`、`cron_task_confirm_script`。五件工具**不操作 vault**，因此不属 vault 操作工具类；它们是调度入口，与
`task`（编排工具）同属「不操作 vault 的工具」这一侧。

工具的参数 SHALL 与 `[cron].tasks` 的字段一一对应：`create` 取 `id` / `name` / `at`（必填）、`prompt`（`executor` 缺省或为
`agent` 时必填）与 `days` / `every_hours` / `vault` / `delivery` / `session` / `model` / `executor` / `script` / `script_body` /
`interpreter` / `script_args` / `timeout` / `write_dirs` / `net_hosts`（可选，缺省同配置口径）；`executor` 为 `script` 时 `script`、
`script_body`、`write_dirs`、`net_hosts` 必填、`prompt` 不必填；`vault` 缺省时 SHALL 取会话当前的 vault 根并落成绝对路径；
`script_sha256` MUST NOT 由模型提交、MUST NOT 写进任务配置——它由 Lumir 在用户确认后从 `script_body` 计算并写入独立授权记录 `cron-script-approvals.json`；
`list` 不接受参数，回执每项 SHALL 含 `name`、`paused`、最近一次运行的摘要（见「运行记录」）与今日 token 用量（见「运行成本与错过留痕」）；`remove` 取 `id`；`pause` 取 `id` 与布尔
`paused`，语义与界面上的暂停 / 恢复逐字相同（见「任务暂停」）；`confirm_script` 取 `id`，可带新的 `script_body` 与新的
`write_dirs` / `net_hosts`，SHALL 只更新该任务的脚本文件、独立授权记录（`script_sha256` 与能力清单）与配置里的能力声明，MUST NOT 改写该任务的任何其他字段。
`name` 在工具与配置两侧一律必填，校验同一实现。

**脚本正文与能力清单的确认面**：`create`（`executor = script`）与 `confirm_script` 两件工具在任何档位都 SHALL 进入人的批准闸，
MUST NOT 交给审查模型代批；批准卡以**能力清单**为批准对象（呈现见 harness 的「脚本任务的批准卡呈现」）。用户采纳后，
SHALL 由 Lumir 进程把 `script_body` 以「读—改—写 + 临时文件原子替换」写入 `<目标 vault>/.lumir/scripts/<script>`，
再写配置；MUST NOT 由 agent 的写类工具写入该目录（`.lumir/scripts/` 在 agent 写保护名单里，见 harness 的「vault 权限策略文件」）。
`confirm_script` 的目标不是脚本任务、或 `script_body` 缺失时 SHALL 报 `cron_task_invalid` / `cron_task_not_found`，MUST NOT 写入。
`remove` 删除脚本任务时 SHALL 一并删除 `.lumir/scripts/<script>` 并撤销 `cron-script-approvals.json` 里该任务的授权记录（防同 id 继承）。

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
运行期重新推导）；`script_sha256` SHALL 由 Lumir 从用户确认的 `script_body` 计算并写入独立授权记录 `cron-script-approvals.json`（它是授权凭据，绑定脚本内容指纹；MUST NOT 由模型提交、MUST NOT 写进任务配置、MUST NOT 由工具重算调用方的值）；
脚本正文 `script_body` MUST NOT 写进配置文件（它只落在 `.lumir/scripts/<script>`）。
写入 SHALL 走既有统一写通道（读、改、原子替换在同一把进程内写锁内），MUST NOT 新增第二套配置写入实现。
工具的 `list` 只读：MUST NOT 写配置文件，MUST NOT 写去重状态文件。

五件工具 SHALL 只在**交互发送路径**注册；无人值守运行（cron 交接的工具白名单）与子运行（定义
白名单）MUST NOT 看见它们——定时运行不能给自己排新任务、也不能给自己重新确认脚本，子代理也不能；无人值守运行里即使出现这五件工具的调用（模型幻觉），也 SHALL 按拒绝回送模型且运行继续，MUST NOT 挂起等批准。任务的创建、修改与删除
SHALL 不需要改机制代码；`remove` + `create` 即「改一条任务」的唯一通道（本 capability 不提供
`update` 操作），`confirm_script` 只更新脚本文件、指纹与能力清单，不构成第二条改任务的通道。

cron 交接的工具白名单（`RunSpec.tool_policy.allow`）SHALL 是 **10 件**：9 件 vault 操作工具加落地位置
回报工具（见「运行结果的落地位置回报」与 harness 的「落地位置回报工具」）。该白名单 SHALL 仍是闭集合——
模型只看得见其中声明的工具。落地位置回报工具因此对**每一次 cron 运行**可见（含无人值守运行），MUST NOT
出现在交互发送路径与子运行的工具清单里。

每次注册动作 SHALL 落一条诊断事件（`cron_task_registered` / `cron_task_removed` /
`cron_task_rejected`），字段只含任务身份与调度要素（`id`、`at`、`days`、`every_hours`、`delivery`、`session`、
`effect`、错误码），MUST NOT 记录 `prompt` 全文、脚本正文与能力清单——`prompt` 的私密内容只出现在批准卡与会话留存里，
脚本正文与能力清单只出现在批准卡、任务配置与运行记录里。

#### Scenario: 对话里说一句就注册成任务

- **WHEN** 用户在交互会话里说「每天 21:00 提醒我写今日 log」，模型调用 `cron_task_create`
  （`id` / `at` 为 `21:00` / `prompt` 在场），用户在批准卡上采纳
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

#### Scenario: 脚本任务经批准卡注册并写入 .lumir/scripts/

- **WHEN** 模型调用 `cron_task_create`（`executor = script`、`script` / `script_body` /
  `write_dirs` / `net_hosts` 在场、`prompt` 缺省），用户在批准卡上采纳
- **THEN** Lumir 进程把脚本正文写入 `<目标 vault>/.lumir/scripts/<script>`，并由 Lumir 计算 `script_sha256` 写入独立授权记录 `cron-script-approvals.json`，配置里出现该脚本任务；
  配置文件里 MUST NOT 出现脚本正文或脚本内容指纹；工具回执带生效形态与 `effect`

#### Scenario: agent 写类工具写不了 .lumir/scripts/

- **WHEN** 脚本任务已注册，模型调用 `vault_create` 或 `vault_patch` 试图改写 `.lumir/scripts/<script>`
- **THEN** 调用返回 `policy_file_protected`，脚本文件逐字节不变；`vault_read` 读取该文件照常返回内容

#### Scenario: 重新确认脚本内容

- **WHEN** 用户在编辑器里改了 `.lumir/scripts/<script>`，模型调用 `cron_task_confirm_script`（`id` +
  新的 `script_body`，能力清单不变），用户在批准卡上采纳
- **THEN** 脚本文件被原子替换、独立授权记录里的 `script_sha256` 更新；配置里该任务的其他字段逐字不变；此后到点运行按新指纹校验并执行

#### Scenario: 权限扩大时重新批准新增的能力

- **WHEN** 模型调用 `cron_task_confirm_script` 并给出比原先多一个目录的 `write_dirs`
- **THEN** 批准卡以**新增的那个目录**为批准对象；用户采纳后能力清单更新；纯收窄时宿主先原子收窄并持久化授权记录，无需重新批准；写入失败不运行

#### Scenario: 重新确认不改其他字段

- **WHEN** 模型对一条脚本任务调用 `cron_task_confirm_script`，同时该任务的 `at` / `name` / `delivery` 与配置里不同
- **THEN** 工具只更新脚本文件、独立授权记录（`script_sha256` 与能力清单）与配置里的能力声明；`at` / `name` / `delivery` 逐字不变；模型要改这些字段只能用 `remove` + `create`

#### Scenario: 非法参数不落盘

- **WHEN** 模型调用 `cron_task_create` 且 `at` 非法（如 `25:00`），或 `every_hours` 为 `0`、`prompt` 空白、
  `vault` 非绝对路径、脚本任务缺 `script_body` / `write_dirs` / `net_hosts`
- **THEN** 工具回执 `cron_task_invalid` 并带 `field` 与原因；配置文件逐字节不变；`.lumir/scripts/` 下不产生文件；无诊断事件
  `cron_task_registered`

#### Scenario: 重名不覆盖

- **WHEN** 模型对一个已存在的 `id` 调用 `cron_task_create`
- **THEN** 工具回执 `cron_task_exists`（并指出既有任务的时刻），配置文件不变；模型可改用 `remove`
  或另一个 `id`

#### Scenario: 缺省键不被写死

- **WHEN** 模型调用 `cron_task_create` 时没有给 `delivery` / `session` / `days` / `every_hours`
- **THEN** 新任务项里这四个键**不出现**（生效时取缺省档，`every_hours` 缺省为每日一次）；`vault` 以绝对路径落盘

#### Scenario: 调度工具只在交互路径可用

- **WHEN** 无人值守运行（cron 交接的 `tool_policy` 是 10 件：9 件 vault 工具加落地位置回报工具）或子运行
  请求模型工具定义，且交互会话同时存在
- **THEN** 前两者的模型请求里 MUST NOT 出现这五件调度工具；交互发送路径的请求里有它们

#### Scenario: 落地位置回报工具对 cron 运行可见

- **WHEN** 一次 cron 运行（含无人值守运行）请求模型工具定义
- **THEN** 清单里有落地位置回报工具；交互发送路径与子运行的清单里没有它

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

该段 SHALL 告知四件事：① 五件调度工具存在，以及「用户说到点提醒 / 定时检查 / 每小时 / 每隔几小时 / 每周某天」是使用
它们的时机；② 使用纪律——注册前先列出现有任务查重、改任务用删除 + 新建、任务的 `prompt` 必须
自包含（运行期是另一个会话，看不到当前对话）、缺省触达策略是「到点先通知、点击才运行」、注册前先起草 2–3 个候选名称请用户选择、
「每小时 / 每隔几小时」用 `every_hours` 表达；
③ 脚本任务——规则固定、不需要模型判断的重复工作可以用脚本执行者：脚本放在 `.lumir/scripts/`（agent 的写类工具写不了它，
正文随工具参数提交、由 Lumir 在用户确认后写入）、必须自包含（运行期没有会话、没有人可问）、
创建时 MUST 声明能力清单（可写目录 + 可访问的网络主机；`net_hosts` 非空即网络不受限制——仅主动出站、可访问任意主机，仅声明用途不是白名单、禁止据主机名自动加权），**批准卡批准的是能力清单而不是脚本全文**（全文默认折叠可展开）、
运行期不再逐次询问、脚本改动后不会自动运行（需经 `cron_task_confirm_script` 重新确认；实际权限扩大时要重新批准新增的能力）、
脚本运行不调模型；④ 禁令
——MUST NOT 用 `cli_run` 手搓系统级调度（LaunchAgent plist / `launchctl` / `crontab` / `at` /
systemd timer / 登录项 / 第三方调度器）；用户要求「应用没运行也要跑」时，说明这是产品边界并由用户
裁决，MUST NOT 自行找替代路径。

该段的**遵从度** SHALL 按抽样观察验收，MUST NOT 写成机器断言（mock provider 代表不了真实模型的
书写习惯，与「路径引用纪律」同口径）。

#### Scenario: 能力段注入与装配清单

- **WHEN** 建立一个新的交互会话
- **THEN** 系统上下文含「定时任务」段（工具名、使用纪律、脚本任务与能力清单、外部调度器禁令）；`session_open` 的装配
  清单含该段的来源条目（仓内相对路径、`exists: true`）

#### Scenario: 子运行不含该段

- **WHEN** 一次子运行建立系统上下文
- **THEN** 其系统上下文不含该段；注入顺序与既有固定段不受影响

#### Scenario: 抽样观察（人工，不作机器判据）

- **WHEN** 用真实 provider 跑一轮 dogfood，让 agent 处理「每小时提醒我」这类请求（分别在有正解与
  用户明确要求「app 关着也要跑」两种情形下）
- **THEN** 抽样检查：前一种情形走调度工具（用 `every_hours`）而非 `cli_run` 手搓调度；后一种情形说明边界而不是自己
  搭 launchd。不满足时作为提示词迭代输入，MUST NOT 据此判本次实现失败

### Requirement: 进程退出后的通知点击恢复

系统 SHALL 让「应用进程退出期间投递的通知」被点击时仍能落地。点击 SHALL 由系统拉起本应用（平台
行为），新进程 SHALL 识别该次点击、校验它的来源，并进入与进程内点击**同一段**处置实现（唤起窗口、
必要时经既有 vault 打开链路打开目标 vault、在交互会话槽位发起运行，或恢复该次运行的会话）。MUST
NOT 出现「应用被拉起、点击没有任何后果」的形态。

**启动期常驻接收**：macOS 打包实例 SHALL 在应用完成启动之前安装通知 delegate 并持有它的强引用
直到进程退出；MUST NOT 依赖首次投递时才发生的懒装，MUST NOT 在安装路径上发起跨进程查询或读写
配置文件（ADR 0002 第 6 条冷启动 <300ms 合同）。delegate 收到响应时 SHALL 先落进程内缓冲（无主
响应落点），由守护线程在装载完成之后取走处理，MUST NOT 在缓冲阶段按「界面未就绪」之类的原因丢弃
响应。缓冲 SHALL 有界（超出上限时丢最旧的一条并落一条 warning），SHALL 只存在于进程内（进程退出
即无待处理点击，MUST NOT 落盘）。delegate 安装失败（无 bundle 身份、系统拒绝）SHALL 只降级为
warning：MUST NOT 阻断启动与投递，MUST NOT 影响其它平台的点击接收。macOS 上点击接收只有 delegate
一条通道——安装失败时进程内点击与跨进程点击**一起不可用**，MUST NOT 声称存在第二条 macOS 通道。

**接收判据（跨进程响应）**：一次跨进程响应只有同时满足以下四条才算「被接受的点击」，缺一按分类
原因拒绝：

- 动作**归一化后**是通知本体（`tap`）——归一化规则见「通知的投递与点击唤起」；其余动作 MUST NOT
  进入处置，按既有防御性口径落一条 warning；
- request id 在本机通知台账里（台账的落点与写入纪律见「触发去重状态与持久化」）；
- 台账里的任务仍存在于当前任务集；
- 台账记录的派发本地日期等于今天。

识别 MUST NOT 依赖 request id 的字符串形状（任务 id 允许含分隔符），MUST NOT 凭通知正文推断任务。

**判据的输出是一份已校验点击上下文**：四条判据全过时 SHALL 产出
`{request id, 任务 id, 通知种类, 台账快照会话标识, 派发本地日期}`。这份上下文与进程内通道产出的
**形状相同**（见「通知的投递与点击唤起」），两者 SHALL 交给同一段处置实现。来源（`in-process` /
`relaunch`）与「未就绪时保留还是退回」是这份上下文的**附加参数**，MUST NOT 替代上下文本身，
MUST NOT 把入口简化成「只传任务 id」。

处置层的数据来源按通知种类分开，两处 MUST NOT 互相顶替：

- **结果 / 失败通知**（`run-then-notify`）：MUST 用上下文里的**快照会话标识**恢复；MUST NOT 改用
  任务的 `tasks.<task>.session_id`（那是**最新**一次运行，同一任务可以有多条台账条目、各自持有
  不同的会话标识）；
- **到点通知**（`notify-then-run`）：上下文不带会话，按既有同日幂等判据处置（当日已跑过 → 打开
  那次运行的会话；否则发起运行）——那条判据回答的是「今天跑没跑」，不是「点的是哪条通知」。

**拒绝语义**：

- 台账里没有该 request id ⇒ `cron_click(ok=false, error=notice_unknown)`；不发起运行、不打开会话，
  MUST NOT 上屏提示（旧版本遗留或已被台账裁剪的通知属正常噪声）；
- 任务已删除 ⇒ `cron_click(ok=false, error=task_unknown)` + 一句人话提示；
- 跨天（台账的派发日期不是今天）⇒ `cron_click(ok=false, error=notice_stale)` + 一句人话提示；
  MUST NOT 发起运行，MUST NOT 影响当日本任务正常的到点派发与去重记录。

**界面未就绪**：恢复的点击若在前端接线层就绪之前被接受，SHALL 保留**整份已校验上下文**并在接线层
就绪后重放（落 `cron_click_deferred`）；MUST NOT 按「界面尚未就绪，请稍后重试」退回——用户手里没有
第二次点击的机会，MUST NOT 退化成「只留任务 id 再按最新会话重算」。保留 SHALL 有界（同一任务只留
最新一条，总数有上限），进程退出即丢弃。只有保留被覆盖或进程退出时，才补一条
`cron_click(ok=false, error=not_ready)`。

**dirty vault**：目标 vault 与当前不同且当前有未保存修改时，SHALL 走既有 vault 切换前置门（三
出口由用户选择），MUST NOT 自动丢弃修改；用户未选择继续时运行不落地，SHALL 以既有的「运行未落地」
回执（`cron_run_finished(ok=false, error=vault_not_open)`）收尾并给人话提示，MUST NOT 自动重试。

**重复与并发**：同一 request id 的第二次及以后的响应 SHALL 幂等——只唤起窗口并打开已有会话，MUST
NOT 产生第二次运行或第二次模型请求；同一条通知的两次响应在缓冲里先后到达（快速双击）时，至多
一次运行。

**运行失败**：恢复的点击发起的运行以失败终态结束时，SHALL 走既有终态路径
（`cron_run_finished(ok=false)` + 一次人话提示），MUST NOT 在同一本地日期内自动重跑。

**平台范围**：以上 SHALL 只适用于 macOS 打包实例。非 macOS 平台 MUST NOT 声称跨进程恢复能力，
其点击仍走进程内接收通道；macOS dev flavour 的点击本就不可达（响应路由给别的身份，M608 已知边界），
MUST NOT 因本 change 而声称它可用。

**诊断**：`cron_click` SHALL 带 `source` 字段区分来源（`in-process` / `relaunch`）；保留待重放
SHALL 落 `cron_click_deferred`（与 `cron_click` 共用任务与来源字段，另带 `request_id` 与闭集合
`reason`——有了 request id 才能在日志里分辨「哪条通知被保留了」）。两者 MUST NOT 记录通知正文、
任务 prompt 或 vault 绝对路径。

#### Scenario: 应用退出后点击到点通知发起运行

- **WHEN** `notify-then-run` 任务的「到点」通知已投递成功、投递它的进程已退出，用户点击该通知
- **THEN** 系统拉起应用；新进程落一条 `cron_click(ok=true, action=run, source=relaunch)`，目标
  vault 被打开、窗口被唤起，交互会话槽位发起一次运行（`cron_run_started(trigger=click)`），运行
  终态落 `cron_run_finished`

#### Scenario: 快照会话优先于任务的最新会话

- **WHEN** 一条 `run-then-notify` 的结果（或失败）通知被点击，处置层收到的上下文里快照会话标识为
  A，而此刻 `tasks.<task>.session_id` 为 B
- **THEN** 恢复的是 A 而不是 B——两份数据不一致时以上下文为准（快照是那条通知的事实），处置层
  MUST NOT 回读任务的最新会话

#### Scenario: 同一任务两条条目按各自快照恢复

- **WHEN** 同一任务的台账里存在两条条目、各自持有不同的会话标识，用户分别点击它们
- **THEN** 每次恢复的都是**被点那条**条目快照里的会话；两个入口（进程内 / 跨进程）走同一段处置，
  只按上下文分叉，不按「当前最新会话」分叉

#### Scenario: 结果通知的跨进程恢复

- **WHEN** `run-then-notify` 任务的结果通知已投递、投递它的进程已退出，用户点击该通知
- **THEN** 新进程落一条 `cron_click(ok=true, action=open-session, source=relaunch)`，目标 vault 被
  打开、台账里该次运行的会话被恢复；MUST NOT 发起第二次运行

#### Scenario: 仅拉起应用不产生点击

- **WHEN** 应用在没有任何通知被点击的情况下启动（用户从程序坞或 Dock 打开）
- **THEN** 不产生 `cron_click`、不产生 `cron_run_started`；动作只来自按判定函数的既有触达策略

#### Scenario: 台账外的通知被拒

- **WHEN** delegate 收到一个不在台账里的 request id（上一版本投递的通知，或已被台账裁剪的通知）
- **THEN** 落 `cron_click(ok=false, error=notice_unknown)`；不发起运行、不打开会话、不上屏提示

#### Scenario: 跨天点击不补跑

- **WHEN** 通知在昨日派发（台账 `date` 为昨日），用户在今日点击它
- **THEN** 落 `cron_click(ok=false, error=notice_stale)` 并给人话提示；不发起运行；当日本任务仍按
  到点判定正常派发与记录

#### Scenario: 任务已删除

- **WHEN** 台账里的任务在点击前已被从配置删除
- **THEN** 落 `cron_click(ok=false, error=task_unknown)` 并给人话提示；不发起运行、不打开会话

#### Scenario: 重复点击同一条通知

- **WHEN** 恢复的点击已发起运行，用户随后再次点击同一条通知
- **THEN** 第二次只唤起窗口并打开已有运行会话（`cron_click(ok=true, source=relaunch)`）；
  `cron_run_started` 仍只有一条，无第二次模型请求

#### Scenario: 快速双击只跑一次

- **WHEN** 同一条通知的两次响应在守护线程处理第一次之前先后进入缓冲（快速双击）
- **THEN** 至多一次运行；另一条只唤起窗口并打开已有会话

#### Scenario: 界面未就绪时保留并重放

- **WHEN** 恢复的点击在前端接线层就绪之前被接受
- **THEN** 落 `cron_click_deferred`，接线层就绪后该点击被重放并落地（`cron_click(ok=true,
  source=relaunch)`）；MUST NOT 以「稍后重试」结束

#### Scenario: 拒绝提示在前端就绪前暂存、就绪后补发并置前窗口

- **WHEN** 冷启动重放的点击被拒绝（`task_unknown` / `notice_stale`，含接受后任务被删的竞态），而前端接线层尚未就绪
- **THEN** 人话提示 SHALL 暂存（有界、同 code 去重），接线层就绪后恰好补发一次；已就绪时直接发；
  拒绝时 SHALL 同时置前主窗口（与放行点击的聚焦一致）；MUST NOT 在监听器未装好时发出而被静默丢弃

#### Scenario: 目标 vault 有未保存修改

- **WHEN** 恢复的点击指向另一个 vault，而当前 vault 有未保存修改
- **THEN** 走既有切换前置门的三出口；用户未选择继续时这次运行不落地，以
  `cron_run_finished(ok=false, error=vault_not_open)` 收尾并给提示；未保存内容未被丢弃，不自动重试

#### Scenario: 恢复的点击运行失败

- **WHEN** 恢复的点击发起的运行以失败终态结束
- **THEN** 落一条 `cron_run_finished(ok=false)` 并给人话提示；当日不自动重跑

#### Scenario: 台账写失败只影响跨进程点击

- **WHEN** 派发时台账落盘失败
- **THEN** 通知照常投递、`last_fired` 照写、落一条 warning；该通知在**同进程**内被点击时照常由
  进程内上下文表校验并处置（MUST NOT 因台账写失败被拒）；在**新进程**里被点击时按
  `notice_unknown` 拒绝（无台账可查）

#### Scenario: 其它环境不声称跨进程能力

- **WHEN** 在 macOS dev flavour 或非 macOS 平台上投递并点击通知
- **THEN** 非 macOS 平台的点击仍走进程内接收通道（`cron_click.source` 为 `in-process`）；dev
  flavour 不声称点击可用；两者都不出现针对跨进程恢复的断言或提示

#### Scenario: delegate 不可用时的降级

- **WHEN** macOS 打包实例的 delegate 安装失败（无 bundle 身份 / 系统拒绝）
- **THEN** 应用照常启动、通知照常投递，落一条 warning；点击接收（进程内与跨进程）一起不可用，
  不声称存在第二条通道

#### Scenario: 启动期安装不拖慢冷启动

- **WHEN** 打包实例在含有效任务的情况下冷启动
- **THEN** delegate 在应用完成启动之前装好，`LUMIR_READY` 与冷启动耗时不受影响（安装路径无
  跨进程查询、无配置 / vault 读写）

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

脚本任务没有交互会话槽位：面板的「立即运行」对脚本任务 SHALL 直接执行脚本（不发起模型回合、不装配会话），不适用本条
「一律在交互会话槽位发起运行」与「改为打开该在途运行的会话」两句；仍遵守「同一任务同一时刻不得有多个在途运行」与
「不读写 `last_fired`」，并记入运行记录（来源 `manual`）。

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

#### Scenario: 立即运行直接执行脚本

- **WHEN** 用户对一条脚本任务点「立即运行」，该任务没有在途运行
- **THEN** 脚本直接执行（无交互会话槽位、无模型请求）；运行记录出现一条来源为 `manual` 的记录；`last_fired` 不变；
  该任务已有在途运行时不再发起第二次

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

脚本运行的记录：会话标识字段 SHALL 为空（脚本运行没有会话）；失败归类并入上述「失败归类」字段并扩展其闭集合——步骤沿用现行
两档闭集合 `start` / `run`（脚本语境下的人话分别是「未发起」/「脚本执行」），原因码闭集合在本 change 扩展为 living 现行五码
（`busy` / `vault` / `model` / `stopped` / `other`）加上 ADDED「脚本运行的记录、超时与失败收口」列出的脚本码；该 ADDED 条是脚本码的
唯一真源，本 MODIFIED 不重复列举。MUST NOT 另立一个失败归类字段；除此之外 SHALL 额外记：退出码、耗时、确认时的脚本指纹、当次生效的能力清单（可写目录
与实际网络档（离线 / 不受限主动出站）；可写目录只记 vault 相对路径，MUST NOT 含绝对路径）。脚本运行的记录 MUST NOT 记脚本 stdout / stderr、脚本全文、脚本路径或
vault 绝对路径。

脚本运行未被发起时 SHALL 记一条终态为 `failed` 的运行记录（步骤 `start`「未发起」、带对应原因码），MUST NOT 新增第五种终态；
这类运行 MUST NOT 写 `last_fired`（见「脚本运行的记录、超时与失败收口」）。面板按既有失败行呈现（带「看原因」）。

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

#### Scenario: 脚本运行的记录字段

- **WHEN** 一条脚本任务完成一次运行（退出码 0，耗时 1.2 秒）
- **THEN** 该任务的 `runs` 出现一条终态 `completed` 的记录，含开始时间、来源、退出码、耗时、失败归类为空、脚本指纹、
  能力清单（vault 相对路径）；会话标识为空；记录里 grep 不到脚本输出、脚本全文、脚本路径与 vault 绝对路径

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

### Requirement: 被拒点击提示的归属与呈现

进程退出后的通知点击被拒的两条人话提示（`task_unknown` 与 `notice_stale`，语义见「进程退出后的通知
点击恢复」）SHALL 以**归属于定时任务**的形态上屏，使提示一眼可辨为定时任务相关，MUST NOT 呈现得像
正文或 harness 会话出了错。

归属 SHALL 由两部分承载：提示条前置一条**定时任务图标**（与 modeline cron 指示钮同源），文案以
「定时任务」前缀起头。两条提示的措辞 SHALL 分别对应「这条提醒对应的任务已删除」与「这条提醒已
过期，今天到点会再提醒」；后端只经 `cron:notice` 发 `code`，可见文案由前端按文案表取值，MUST NOT
由后端持有（与「投递连续失败的可见提示」同口径）。

提示 SHALL 保持 neutral 语气（信息性回执，不带 ✕ / 竖条 / `role="alert"`）。有有效任务时（cron 指示钮
在场）提示 SHALL 带一个动作按钮「打开定时任务」（点击打开 cron 任务列表面板），自动消失时长 SHALL
为 8 秒（neutral 语气 × 带动作按钮的既有时长档）；无有效任务时（指示钮隐藏，如 `task_unknown` 删掉
唯一任务）提示 MUST NOT 带该动作按钮（面板无处可开），SHALL 改为常驻可关闭（用户点关闭钮或 Esc
才消失），MUST NOT 自动消失。提示 SHALL 锚在 modeline 右下——有 cron 指示钮时锚其上方，无指示钮时
锚 modeline 右端；MUST NOT 落在正文区底部、MUST NOT 压正文。提示与 cron 任务列表面板同源锚定：
面板打开时提示 SHALL 让位——两者自 cron 指示钮向上纵向堆叠、互不遮盖。

#### Scenario: 任务已删除的提示归属定时任务（仍有其它任务）

- **WHEN** 一条「到点」通知在进程退出后被点击，而台账里的任务已从当前任务集删除（`task_unknown`），
  且当前仍有其它有效任务（cron 指示钮在场）
- **THEN** app 内上屏一条 neutral 提示，前置定时任务图标、文案以「定时任务」前缀起头、措辞对应
  「这条提醒对应的任务已删除」，带「打开定时任务」动作按钮；提示锚在 modeline cron 指示钮上方、
  不压正文；自动消失时长为 8 秒

#### Scenario: 跨天的提示归属定时任务

- **WHEN** 一条「到点」通知在进程退出后被点击，而台账的派发本地日期不是今天（`notice_stale`）
- **THEN** app 内上屏一条 neutral 提示，前置定时任务图标、文案以「定时任务」前缀起头、措辞对应
  「这条提醒已过期，今天到点会再提醒」，带「打开定时任务」动作按钮；锚点与时长同「任务已删除」档

#### Scenario: 唯一任务被删后点击旧通知（无有效任务）

- **WHEN** 用户删掉唯一一条任务，此后点击它投递过的旧「到点」通知（`task_unknown`，且当前无任何
  有效任务，cron 指示钮隐藏）
- **THEN** app 内上屏一条 neutral 提示，前置定时任务图标、文案以「定时任务」前缀起头、措辞对应
  「这条提醒对应的任务已删除」；提示锚在 modeline 右端、不压正文；无「打开定时任务」动作按钮；带
  关闭钮、不自动消失（用户点关闭钮或 Esc 才消失）

#### Scenario: 面板打开时提示让位

- **WHEN** 被拒提示上屏期间用户打开 cron 任务列表面板（或面板先开、提示后到）
- **THEN** 提示与面板自 cron 指示钮向上纵向堆叠，提示让位到面板上方，二者互不遮盖

### Requirement: 运行结果的落地位置回报

执行者 SHALL 能在一次运行的结果里回报「用户点击后打开哪个文件、定位到哪里」。回报 SHALL 是一份结构化值：
目标 vault 内的相对 `path`、可选 `heading`（单段标题文本）、可选 `line`（1-based）、`revision`（回报时刻该
文件内容的指纹，与既有内容 sha256 口径逐字相同）。`revision` SHALL 由应用在回报时计算，MUST NOT 由执行者
提供。

回报 MUST 过 vault 边界校验：`path` 规范化后 SHALL 落在**本次运行的目标 vault** 内，绝对路径、`..` 穿越与
符号链接逃逸一律丢弃；目标 SHALL 是可读文件。任一校验失败 SHALL 整笔丢弃该笔回报并落一条诊断事件，
MUST NOT 部分采纳（例如只留路径、丢掉行号）。命中 agent 侧不可见策略的路径 SHALL 与「不存在」同形处理，
MUST NOT 让执行者据此判断该路径是否存在。

**每一次 cron 运行**（定时触发、三个拉取兜底触发、点击到点通知发起、任务列表「立即运行」发起，含无人值守
运行）SHALL 都有落地接收端：回报通道按**执行者种类**通用（agent 经工具回报；脚本执行者经同一接收端回报，
由后续 change 落地），MUST NOT 按触发源限制。同一次运行多次回报 SHALL 以最后一次为准。

回报 MUST NOT 写入任务配置——落地位置由每次运行的结果决定，配置侧 MUST NOT 出现任何落地位置字段。回报的
持久化只发生在运行终态，且只落 vault 相对路径（见「落地目标的终态快照」）。

诊断事件 SHALL 只记任务身份、本次运行标识、结果码与「是否带 heading / line」的布尔，MUST NOT 记绝对路径、
vault 相对路径、文件内容或 `heading` 文本。

#### Scenario: 回报被接受并带上文件指纹

- **WHEN** 一次运行里，执行者回报 `path` 为 `日志/2026-12-22.md`、`heading` 为 `2026-12-22`、`line` 为 12
- **THEN** 该笔回报被接受并记入本次运行的接收端；`revision` 等于回报时刻该文件内容的指纹；落一条诊断事件，
  事件里没有路径与文件内容

#### Scenario: 逃逸路径整笔丢弃

- **WHEN** 执行者回报的 `path` 含 `..` 穿越、是绝对路径，或经符号链接指向目标 vault 之外
- **THEN** 该笔回报整笔丢弃（含同时给出的 `heading` 与 `line`）；回执给出结构化错误；落一条诊断事件；本次
  运行此前的回报不受影响

#### Scenario: 目标不存在与不可见同形

- **WHEN** 执行者回报一个不存在的路径，或一个命中 agent 侧不可见策略的路径
- **THEN** 两者回执的错误码与文案逐字相同；不记录回报；执行者无法据此区分「不存在」与「被策略挡住」

#### Scenario: 多次回报以最后一次为准

- **WHEN** 同一次运行里执行者先后回报两个不同的位置
- **THEN** 接收端只保留最后一次；终态快照与落地入口都按最后一次

#### Scenario: 无人值守运行同样可以回报

- **WHEN** 一次 `run-then-notify` 或 `silent-run` 的无人值守运行里，执行者调用回报通道
- **THEN** 该次运行有接收端：回报被接受并进入终态快照；不因「无人值守」被拒绝或丢弃

#### Scenario: 回报不写任务配置

- **WHEN** 一次运行回报了落地位置并到达终态
- **THEN** 配置文件逐字节不变，不出现任何落地位置字段

### Requirement: 落地目标的终态快照

运行到达终态时，若该次运行有回报，系统 SHALL 把**同一份**落地目标写成两处快照。两处 MUST 同源——都由终态
回执里的那一份回报派生，MUST NOT 各自重新推导：

1. **供点击用**：结果 / 失败通知的台账条目与进程内上下文表条目 SHALL 带这份落地目标，并与该条目在**同一次**
   原子落盘里写出（台账只在 macOS 打包实例写入，跨进程点击靠它识别）。到点通知（`notify-then-run` 的派发）
   在投递时还没有回报，MUST NOT 带落地目标，也 MUST NOT 被后续运行回填——台账条目是投递时刻的快照。
2. **供面板用**：该次运行的运行记录带这份落地目标，与该条记录的终态在同一次落盘里写出——见「运行记录」条（本 change 对它写 MODIFIED）。

快照内容 SHALL 只有 vault 相对 `path`、可选 `heading`、可选 `line` 与 `revision`；MUST NOT 落 vault 绝对路径
或任何绝对路径。台账的有界裁剪 SHALL 整条裁剪，MUST NOT 出现「条目在、落地目标丢了」或反之。运行记录
的上限挤出 SHALL 同样整条挤出。

#### Scenario: 终态把同一份目标写进两处

- **WHEN** 一次 `run-then-notify` 运行回报了位置并到达终态，结果通知投递成功
- **THEN** 该通知的台账条目、进程内上下文表条目与该次运行的运行记录带着**逐字相同**的落地目标；台账条目
  与当时的完整状态在同一次原子替换里落盘

#### Scenario: 快照里没有绝对路径

- **WHEN** 落地目标被写进台账条目或运行记录
- **THEN** 其中只有 vault 相对 `path`、可选 `heading`、可选 `line` 与 `revision`；`cron-state.json` 与诊断里
  检索不到任何绝对路径

#### Scenario: 到点通知不回填

- **WHEN** 一条 `notify-then-run` 的到点通知已投递，此后用户点击它发起的那次运行回报了位置
- **THEN** 到点通知的台账条目保持投递时刻的快照、不带落地目标；落地目标只出现在运行记录与终态提示里

#### Scenario: 裁剪不拆散条目与目标

- **WHEN** 台账或运行记录因上限被裁剪 / 挤出
- **THEN** 被裁掉的是整条条目，落地目标随之一起消失；留下的条目各自仍带自己的落地目标；去重字段
  （`last_fired` / `session_id`）逐字不变

#### Scenario: 没有回报就不写任何落地目标

- **WHEN** 一次运行到达终态，执行者没有回报任何落地位置
- **THEN** 台账条目、进程内上下文表条目与运行记录都不带落地目标字段；其余字段与现行行为逐字相同

### Requirement: 落地入口与点击语义分叉

用户 SHALL 能从三处进入落地，三处 MUST 共用同一份落地实现（同一套 vault 就绪、同一套三档降级、同一套
收口）：

1. **点击结果 / 失败通知**（含应用退出后的跨进程点击）：点击本身就是用户动作，上下文带落地目标时 SHALL 在
   恢复该次运行会话的同时打开目标文件并定位，MUST NOT 再加一条提示让用户点第二次。
2. **点击到点通知发起的那次运行**、以及**任务列表「立即运行」发起的那次运行**：到达终态时 MUST NOT 自动
   打开文件、MUST NOT 移动光标、MUST NOT 抢焦点；SHALL 给一条带动作「打开」的提示（动作文案 2026-12-23
   由「打开并定位」改为「打开」；任务列表行的主动作不变），用户点了才落地。
3. **任务列表里带落地目标的运行行**：主动作是「打开并定位」；`silent-run` 没有通知，这是它唯一的落地入口——见
   「modeline cron 指示器与任务面板」条（本 change 对它写 MODIFIED）。

**点击结果通知的语义分叉与焦点口径**：上下文带落地目标时「恢复会话 + 打开并定位 + 焦点交目标编辑器」，不带
落地目标时维持现行行为；落地失败不连累会话恢复——见「通知的投递与点击唤起」条（本 change 对它写 MODIFIED）。

#### Scenario: 点击发起的运行完成后不自动落地

- **WHEN** 用户点击到点通知发起的那次运行（或在任务列表点「立即运行」）到达终态且有回报，用户正在另一个
  文档里编辑
- **THEN** app 内出现一条带「打开」动作的提示（文案与动作按钮都不折行）；当前文档的视口、光标与键盘焦点都不变；没有任何
  文件被打开

#### Scenario: 用户点提示动作后落地

- **WHEN** 用户点击提示上的「打开」
- **THEN** 按「落地定位的三档降级与收口」打开目标文件并定位；键盘焦点交给目标编辑器

#### Scenario: 到点通知的幂等重复点击不落地

- **WHEN** 同一 `notify-then-run` 通知被点击两次，第二次走幂等路径（当日已有运行会话）
- **THEN** 第二次只聚焦并打开已有会话，不落地——到点通知的台账条目是投递时刻的快照，不带也不回填落地目标

### Requirement: 落地定位的三档降级与收口

落地 SHALL 先确保目标 vault 就绪（沿用既有 vault 切换前置门；当前有未保存修改时 MUST NOT 自动丢弃修改），
再读目标文件**当前**的指纹，然后按三档降级定位：

1. 当前指纹与回报一致且回报带 `line` ⇒ 落点到该行；`line` 越界时 SHALL 只打开不定位并给一句人话，
   MUST NOT 静默钳到末行。
2. 回报带 `heading`（指纹一致但没有 `line`，或指纹已不一致）⇒ 打开后用**既有**标题解析重算行号；唯一匹配
   才落点，零匹配或多个同名匹配时 SHALL 只打开不定位并给一句人话，MUST NOT 猜其中第一个。
3. 其余情形（回报没有任何定位口径；或指纹已不一致且没有 `heading`）⇒ 只打开文件、不定位，并给一句人话。

收口：目标文件不存在时 SHALL 给一句人话并不打开任何文件；目标会话已有未保存修改时 SHALL 只打开不定位，
MUST NOT 触碰未保存内容；目标 vault 切换被拒时 SHALL 不落地并给一句人话。

落地 SHALL 只移动光标与视口：MUST NOT 改写文件内容、MUST NOT 产生撤销步、MUST NOT 产生瞬态行高亮（该
高亮只由 harness 面板正文里的路径链接触发）。落点 MUST 复用既有的唯一打开链路、唯一的「行号 → 行首落点 +
居中滚动」实现与唯一的「下一帧复核」编排，MUST NOT 另写落点算式或第二个装配点。焦点 SHALL 在落地之后交给
目标编辑器，并走既有的「先交还焦点再落点」实现，MUST NOT 裸调编辑器的 focus。

#### Scenario: 指纹一致按行号定位

- **WHEN** 回报的 `path` 与 `line` 指向的文件在回报之后没有变化
- **THEN** 目标文件被打开，光标落在该行行首，该行滚入视口居中；文档内容与撤销栈不变；没有行高亮

#### Scenario: 指纹变化后按标题重算

- **WHEN** 回报之后该文件上方被插入若干行（指纹已变），回报带 `heading` 且该标题在文中唯一
- **THEN** 目标文件被打开，光标落在该标题所在行；不按原行号定位

#### Scenario: 只给了标题时按标题定位

- **WHEN** 回报只有 `path` 与 `heading`（没有 `line`），文件在回报之后没有变化，该标题在文中唯一
- **THEN** 目标文件被打开，光标落在该标题所在行

#### Scenario: 都不成立只打开

- **WHEN** 回报之后该文件被改动（指纹已变）且回报没有 `heading`
- **THEN** 目标文件被打开、不定位，并给一句人话说明文件在运行后被改动、无法定位到原位置

#### Scenario: 标题缺失或同名多个

- **WHEN** 回报的 `heading` 在文中不存在，或存在多个同名标题
- **THEN** 目标文件被打开、不定位，并给一句人话；不落到任何一个同名标题上

#### Scenario: 行号越界给提示

- **WHEN** 指纹一致但回报的 `line` 超出文档总行数
- **THEN** 目标文件被打开、不定位，并给一句人话；光标不落在末行

#### Scenario: 目标文件已不存在

- **WHEN** 回报之后目标文件被删除或改名
- **THEN** 不打开任何文件，给一句人话说明运行结果指向的文件已不存在；不做模糊匹配

#### Scenario: 目标会话有未保存修改

- **WHEN** 目标文件已在编辑器里打开且有未保存修改
- **THEN** 只打开（切到该会话）、不定位，并给一句人话；未保存内容逐字节不变

#### Scenario: 目标 vault 切换被拒

- **WHEN** 目标 vault 不是当前 vault，且当前有未保存修改导致切换被拒
- **THEN** 不落地，给一句人话；不丢弃任何修改

#### Scenario: 三个入口行为一致

- **WHEN** 同一条回报分别经结果通知点击、终态提示的动作按钮与任务列表行进入落地
- **THEN** 三条路径的 vault 就绪、三档降级与收口行为逐项相同；差异只在入口本身（是否先给提示）

#### Scenario: 落地零字节改动

- **WHEN** 落地完成
- **THEN** 目标文档的内容与指纹逐字节不变、撤销栈不变、没有瞬态行高亮；只有光标与视口发生变化

### Requirement: 运行成本与错过留痕

「今日 token 用量」SHALL 由当日（本地日期）记录的 `usage` 求和**派生**，MUST NOT 另存一份累计字段。记录字段（`usage` /
`missed`）见「运行记录」条，任务列表与展开记录的显示见「modeline cron 指示器与任务面板」条，`cron_task_list` 回执见
「对话式任务注册」条。

#### Scenario: 今日 token 用量由当日记录求和

- **WHEN** 一条小时级任务当日已运行 3 次，各次 `usage` 的 `input_tokens + output_tokens` 分别为 100、200、300
- **THEN** 列表与 `cron_task_list` 显示该任务今日 token 用量为 600；该数由当日记录派生，不单独落盘

### Requirement: 小时级任务批准卡的调度与注册提示

系统 SHALL 在 `cron_task_create` 的批准卡上呈现小时级调度信息：任务带 `every_hours` 时，批准卡的「时间」行 SHALL 显示
小时级调度摘要——中文与英文复数显示「每 N 小时（自 HH:MM 起）」（D1467），英文单数（N = 1）显示「Every hour
(from HH:MM)」（D1479）——MUST NOT 只显示相位时刻 `HH:MM`；不带 `every_hours` 的每日任务 SHALL 维持只显示时刻，
MUST NOT 改变。星期、触达、会话与目标 vault 行 SHALL 不因 `every_hours` 在场与否而改变。

批准卡的注册提示 SHALL 按 `every_hours` 区分口径：任务带 `every_hours` 且 `skip_today` 有布尔值时，SHALL 显示
「创建前错过的不会补跑，从下一个计划时间开始」，MUST NOT 显示每日口径的「今天已过点，注册后今天不再触发」或
「今天照常触发」；每日任务与删除任务的口径 SHALL 维持不变。

批准卡所在工具行与决策后终态记录的参数格（行内摘要）SHALL 与批准卡内频率同源：任务带 `every_hours` 时显示任务 id 与
小时级调度摘要（与卡内「时间」行同一取值点），每日任务仍显示任务 id 与时刻 `HH:MM`。

小时级创建批准卡 SHALL 按卡的可用宽度（而非整个窗口宽度）自适应窄列：标题中的长工具名 SHALL 可折行，键值在窄列
SHALL 改为上下排，采纳 / 拒绝按钮 SHALL 整词不拆、整颗换行，时刻 `HH:MM` MUST NOT 被拆成两半；在 1200 / 700 / 560
CSS px 三种视口宽下，整卡（含标题、按钮、时间行）SHALL 无横向溢出。每日与删除批准卡 SHALL 不改变。

#### Scenario: 小时级批准卡显示调度间隔

- **WHEN** 模型调用 `cron_task_create`（`at = "09:00"`、`every_hours = 1`、`prompt` 在场）进入批准闸
- **THEN** 批准卡「时间」行显示「每 1 小时（自 09:00 起）」（en 显示「Every hour (from 09:00)」）而非「09:00」；
  星期 / 触达 / 会话 / 目标 vault 行照旧；行内摘要显示任务 id 与该小时级调度摘要

#### Scenario: 小时级英文单数不带数字

- **WHEN** 界面语言为 en，模型调用 `cron_task_create`（`at = "09:00"`、`every_hours = 1`）进入批准闸
- **THEN** 批准卡「时间」行显示「Every hour (from 09:00)」；`every_hours = 4` 时显示「Every 4 hours (from 09:00)」；
  中文界面两者都显示「每 1 小时（自 09:00 起）」/「每 4 小时（自 09:00 起）」

#### Scenario: 每日批准卡文案不变

- **WHEN** 模型调用 `cron_task_create`（`at = "21:00"`、无 `every_hours`、`prompt` 在场）进入批准闸
- **THEN** 批准卡「时间」行只显示「21:00」；注册提示按 `skip_today` 显示「今天已过点，注册后今天不再触发」或
  「今天照常触发」，与本次改动前逐字一致

#### Scenario: 小时级注册提示不以「今天」为粒度

- **WHEN** 15:30 注册一条 `at = "09:00"`、`every_hours = 1` 的任务，批准卡在场
- **THEN** 注册提示显示「创建前错过的不会补跑，从下一个计划时间开始」，MUST NOT 显示「今天不再触发」；
  该任务 16:00 仍按正常判定触发（见「运行时任务集重载」）

#### Scenario: 窄列下整卡无横向溢出

- **WHEN** 在 1200、700 与 560 CSS px 视口宽下渲染一条小时级创建批准卡（`every_hours = 1`）
- **THEN** 整卡（含标题、按钮、时间行）无横向溢出；标题长工具名折行；时刻 `HH:MM` 不被拆成两半；
  每日与删除批准卡的布局与文案不变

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

### Requirement: 脚本执行者

任务 SHALL 可声明执行者为脚本（ADR 0015 第 4 条）。脚本文件位于 **`<目标 vault>/.lumir/scripts/<script>`**，
由 Lumir 进程在用户确认后写入（与 `permissions_update` 同一类人确认通道）；agent 的写类工具 MUST NOT 写它
（`.lumir/scripts/` 在 agent 写保护名单里，见 harness 的「vault 权限策略文件」），沙箱内命令对整个 `.lumir/` 只读
⇒ 解释器可读可执行，脚本 MUST NOT 改写自己或别的脚本。一个脚本文件 SHALL 只被一条任务引用。脚本文件 SHALL 照常出现在文件树与 `vault_list` / `vault_search` 的结果里；MUST NOT 为 `.lumir/scripts/` 新增忽略规则或隐藏开关（本 change 不提供隐藏能力）。

脚本 SHALL 经**现有命令执行通道**运行（与 `cli_run` 同一个 spawn 点、同一套沙箱装配与进程组清理），argv 固定为
`[interpreter, .lumir/scripts/<script>, ...script_args]`；工作目录 SHALL 为目标 vault 根，环境变量与登录 shell PATH
沿用既有口径。MUST NOT 为脚本执行者另起一套执行实现或权限实现。

**能力清单**（用户批准的对象）：任务创建时脚本 MUST 声明 `write_dirs`（可写目录，vault 相对路径，必须在目标 vault 内）
与 `net_hosts`（可访问的网络主机）。运行时 SHALL 由沙箱按声明强制：脚本的可写根 = `write_dirs`；声明之外的写入
（含目标 vault 的其他目录、临时目录、其他 vault、Lumir 配置目录）SHALL 被沙箱拒绝；网络只有两档——`net_hosts` 非空 ⇒
按最小权限发射 `(allow network-outbound)`（仅主动出站、**不受限制**，可访问任意主机，`net_hosts` 仅声明用途、不是白名单，
MUST NOT 发射 `(allow network-inbound)` 引入对外监听），`net_hosts` 空 ⇒ 不发射网络放行规则、
**网络关闭**（已定语义「不访问任何主机」；离线 loopback 已实测，真实网站外联、TLS 握手与真实入站监听仍未实测，网络关闭时 MUST NOT 静默放行，无法强制时复用 `sandbox_unavailable`
并给清晰原因、不运行）。
能力清单只收窄**写与网络**，MUST NOT 收窄读——读仍按 ADR 0011 的沙箱边界（deny 路径不可读、其他已登记 vault 不可见、
Lumir 配置目录不可读）。

**授权凭据（独立宿主侧记录）**：联网与写能力由用户确认，只有宿主能写入、收窄或撤销授权记录，落在独立的 `cron-script-approvals.json`（Lumir 隔离配置根下，与 `cron-state.json` 同级；沙箱对 Lumir 配置目录读写皆拒、agent 写类工具不触及）。MUST NOT 是模型可提交的参数或全局开关，MUST NOT 由 agent、脚本或手改任务配置生成。每条记录以任务 id 为键，只存必要确认字段：任务 id、目标 vault 稳定 id 与规范化根、脚本相对文件名及正文指纹（`script_sha256`，由 Lumir 从确认正文计算）、解释器与参数、实际可写根、实际网络档（`offline` / `outbound_unrestricted`）、批准卡授权版本；MUST NOT 存脚本正文或模型输出。`net_hosts` 非空但没有有效确认（授权记录缺失、损坏、身份不符或权限扩大（含同时扩大与收窄））时 MUST NOT 发起运行；禁止据主机名自动加权——主机名列表本身不授予任何权限。威胁边界：不防同一 OS 用户有意同时直接篡改宿主私有记录，MUST NOT 声称防篡改。

**运行时授权校验**：每次运行前 SHALL 按任务 id 取授权记录并与当前配置意图逐项比对。授权记录缺失、损坏、或当前意图相对授权记录扩 / 混合扩缩（目标 vault 稳定 id / 规范化根、脚本相对文件名、解释器、参数、实际可写根、实际网络档任一扩或变更）⇒ 按「未确认」处理：不发起、不写 `last_fired`，记一条终态为 `failed` 的运行记录（步骤 `start`「未发起」、原因 `approval_required_for_script`），与脚本正文变化（`fingerprint_mismatch`）区别。MUST NOT 仅凭脚本指纹或 `net_hosts` 推断网络授权。纯收窄（同任务 id、同脚本、解释器与参数不变，写目录按真实规范化子目录覆盖收窄、网络按 `offline` ⊂ `outbound_unrestricted`）由宿主在加载 / 重载时先在写锁内把授权记录原子收窄并持久化，持久化失败 ⇒ 不运行、重启不可恢复更宽权限；已撤回的范围 MUST NOT 借旧值恢复。

**判定口径**（ADR 0016 的例外边界）：脚本运行 MUST NOT 调用审查模型、MUST NOT 进入人的批准闸、MUST NOT 因审批档位
（`review` / `ask` / `full`）产生任何差别。仍然生效的是：目标 vault 命令规则 `forbid` 命中解释器或脚本路径时 SHALL 确定性
拒绝（脚本不运行）；`deny` 路径不可读；沙箱的读写边界、祖先链保护与委托通道拦截；`.lumir/` 与 `.git/` 只读；策略文件保护；
沙箱无法建立时 SHALL fail-closed（命令不执行）。脚本执行者 MUST NOT 使用 `escalate`。

**沙箱级别**：能力清单的运行时强制依赖沙箱级别 `strict`。目标 vault 的沙箱级别为 `permissive`（写不限）或 `off`（不经沙箱）时，
脚本任务 SHALL 不发起运行：不写 `last_fired`，记一条终态为 `failed` 的运行记录（步骤 `start`「未发起」、原因
`sandbox_level_unsupported`），面板按既有失败行呈现（带「看原因」），失败详情给出那句人话（「当前沙箱级别无法按能力清单
限制写入范围」）。

**运行前正文指纹比对（正文变化）**：每次运行前 SHALL 用 `fs_io::file_revision`（文件内容 sha256）计算脚本当前内容，与授权记录里的确认指纹比对。两者不一致 ⇒ **拒绝运行**：不写 `last_fired`（当日下一次拉取触发会重新评估），记一条终态为 `failed` 的
运行记录（步骤 `start`「未发起」、原因 `fingerprint_mismatch`），落一条诊断事件，面板按既有失败行呈现（带「看原因」）并给出
那句人话提示「脚本已改动，确认后才会再运行」。重新确认 SHALL 走 `cron_task_confirm_script`
（同一张批准卡）；脚本内容变了但能力清单不变时是一次确认，实际权限扩大（含混合扩缩）时重新批准新增的能力；纯收窄由宿主先原子收窄并持久化授权记录，无需重新批准。
`net_hosts` 从空变非空时，重新批准的对象是实际的「离线 → 不受限出站」变化及其外发风险，不是「新增某台主机」；非空换内容但实际网络能力（不受限出站）没变时，不当作新增主机白名单权限。
脚本不存在或不可读时 SHALL 同样不发起运行：记一条终态为 `failed` 的运行记录（步骤 `start`「未发起」、原因 `script_missing`或 `script_unreadable`），不写 `last_fired`，面板失败行给出可区分的人话提示。

**不调模型**：脚本运行 MUST NOT 发起任何模型回合、MUST NOT 装配会话、MUST NOT 落会话留存。

**跨 vault**：脚本运行的 vault 根 SHALL 是任务配置的目标 vault。目标 vault 未打开时 SHALL 依赖跨 vault 后台运行能力的
vault 作用域构造与可派发性检查，MUST NOT 切换用户当前 vault。

#### Scenario: 三档下脚本运行都不送审

- **WHEN** 目标 vault 的档位分别为 `review`、`ask`、`full`，一条 `executor = script` 的任务到点，脚本指纹校验通过
- **THEN** 三次运行都直接执行：不调用审查模型、不产生批准卡、不因档位产生差别；命令在沙箱内运行

#### Scenario: 声明目录之外写不进去

- **WHEN** 任务的 `write_dirs` 是 `["logs/"]`，脚本内容是写 `logs/a.txt`、写 `notes/b.md`、写 `/tmp/x`、写另一个已登记 vault
- **THEN** 只有 `logs/a.txt` 写入成功；其余三项以权限错误失败；该次运行按失败收口（归类 `write_out_of_scope`）
  并出现在任务面板「今天」时间线的失败行（带「看原因」）

#### Scenario: 能力清单不收窄读

- **WHEN** 任务的 `write_dirs` 是 `["logs/"]`，脚本内容是读 `notes/b.md`（不在声明目录内、也不在 deny 里）
- **THEN** 读取成功；`write_dirs` 只约束写入，不约束读取

#### Scenario: 非空 net_hosts 仅主动出站、空则关闭

- **WHEN** 任务的 `net_hosts` 是 `["api.example.com"]`，脚本发起对任意主机的出站连接，并尝试监听本地端口
- **THEN** 网络不受限制：出站连接被放行（`net_hosts` 仅声明用途、不是白名单）；脚本 MUST NOT 能对外监听（无 `(allow network-inbound)`）；`net_hosts` 为空时网络关闭、出站连接被拒

#### Scenario: 非空 net_hosts 但无有效确认不发起

- **WHEN** 任务的 `net_hosts` 非空，但授权记录缺失 / 损坏，或 `script_sha256` 与脚本当前内容不符
- **THEN** 该次运行不发起（授权记录缺失、损坏、身份不符或权限扩大按 `approval_required_for_script`、正文不符按 `fingerprint_mismatch`）；不因 `net_hosts` 非空而授予任何联网能力；MUST NOT 仅凭脚本指纹或 `net_hosts` 推断网络授权

#### Scenario: 手改配置扩网（[] → [x]）与授权记录不符不发起

- **WHEN** 脚本内容不变，用户手改 `config.json` 把该任务的 `net_hosts` 从 `[]` 改成 `["x"]`，此后任务到点
- **THEN** 运行时比对发现配置意图（网络档 outbound_unrestricted）与授权记录（offline）不符 ⇒ `approval_required_for_script`、不发起、不写 `last_fired`；必须经确认通道重新批准「离线 → 不受限出站」后才恢复

#### Scenario: 旧任务无授权记录不发起

- **WHEN** 一条脚本任务的 `cron-script-approvals.json` 里没有它的授权记录（或记录损坏），任务到点
- **THEN** 该次运行按「未确认」处理：不发起、不写 `last_fired`、原因 `approval_required_for_script`

#### Scenario: 复用 id 不继承旧授权

- **WHEN** 用户 `remove` 删除一条脚本任务后，又用同一个 `id` `create` 一条新脚本任务，新任务未经重新确认
- **THEN** 旧授权记录已随删除撤销；新任务没有授权记录 ⇒ 不发起（`approval_required_for_script`）；MUST NOT 继承旧授权

#### Scenario: 目标 vault 切换与授权记录不符不发起

- **WHEN** 用户把任务的 `vault` 改成另一个 vault（脚本内容与能力清单不变），任务到点
- **THEN** 授权记录里的 vault 稳定 id / 规范化根与当前目标不符 ⇒ `approval_required_for_script`、不发起

#### Scenario: 仅改解释器 / 参数或扩大写目录与授权记录不符不发起

- **WHEN** 用户只改 `interpreter` 或 `script_args`，或把 `write_dirs` 从 `["logs/"]` 扩大到 `["logs/", "notes/"]`，任务到点
- **THEN** 授权记录里的解释器 / 参数 / 实际可写根与当前意图不符（扩或变更）⇒ `approval_required_for_script`、不发起

#### Scenario: 纯收窄写目录无需重新确认

- **WHEN** 用户把 `write_dirs` 从 `["logs/", "notes/"]` 缩到 `["logs/"]`（或 `net_hosts` 从非空缩到空），脚本内容、解释器与参数不变，任务到点
- **THEN** 宿主观察到纯收窄：在写锁内把授权记录原子收窄并持久化，无需重新确认；运行按收窄后的能力强制

#### Scenario: 缩目录后再放大不可借旧值恢复

- **WHEN** 用户先把 `write_dirs` 缩到 `["logs/"]`、宿主已原子收窄授权记录，随后又把 `write_dirs` 放大回 `["logs/", "notes/"]`，任务到点
- **THEN** 放大相对已收窄的授权记录是扩 ⇒ `approval_required_for_script`、不发起；已撤回的 `notes/` 范围 MUST NOT 借旧授权记录恢复

#### Scenario: 收窄持久化失败不运行

- **WHEN** 宿主观察到纯收窄，但把授权记录原子收窄并持久化时写失败
- **THEN** 该次运行不发起；MUST NOT 在未持久化的收窄状态下运行；授权记录保持原状，下次加载重试收窄

#### Scenario: 重启后收窄仍生效

- **WHEN** 纯收窄已持久化到授权记录，应用重启后再次加载
- **THEN** 收窄仍生效（授权记录是收窄后的值）；重启不可恢复更宽权限；未被宿主观察到的离线手编辑来回（缩了又扩回）不冒称可感知

#### Scenario: 网络关闭无法强制时不运行

- **WHEN** `net_hosts` 为空，但沙箱无法表达「无网络」（网络放行规则无法省略），一条脚本任务到点
- **THEN** 该次运行不发起；复用 `sandbox_unavailable` 并给清晰原因（网络关闭无法强制）；MUST NOT 静默放行网络

#### Scenario: forbid 命中时脚本不运行

- **WHEN** 目标 vault 的命令规则含 `{"pattern": "bash", "decision": "forbid"}`，一条 `interpreter = bash` 的脚本任务到点
- **THEN** 该次运行被确定性拒绝、脚本不执行；运行记录为终态 `failed`、步骤 `start`「未发起」、原因 `forbidden`；不写 `last_fired`

#### Scenario: 脚本改动后拒绝运行

- **WHEN** 一条脚本任务确认后，用户在编辑器里把 `.lumir/scripts/<script>` 改动了一个字节，任务到点
- **THEN** 该次运行不执行；`cron-state.json` 的 `last_fired` 不写；运行记录为终态 `failed`、步骤 `start`「未发起」、原因
  `fingerprint_mismatch`；面板「今天」时间线出现失败行（带「看原因」）并显示「脚本已改动，确认后才会再运行」；
  用户经 `cron_task_confirm_script` 重新确认后，当日下一次拉取触发即恢复运行

#### Scenario: 脚本不存在

- **WHEN** 任务到点，`.lumir/scripts/<script>` 不存在或不可读
- **THEN** 该次运行不执行；运行记录为终态 `failed`、步骤 `start`「未发起」、原因 `script_missing` 或 `script_unreadable`；
  不写 `last_fired`；面板失败行（带「看原因」）的提示写明该任务的脚本文件找不到

#### Scenario: 非 strict 沙箱级别不运行

- **WHEN** 目标 vault 的沙箱级别是 `permissive` 或 `off`，一条脚本任务到点
- **THEN** 该次运行不发起；运行记录为终态 `failed`、步骤 `start`「未发起」、原因 `sandbox_level_unsupported`；不写 `last_fired`；
  面板「今天」时间线出现失败行（带「看原因」）并显示「当前沙箱级别无法按能力清单限制写入范围」

#### Scenario: 脚本读不到 deny、写不了策略目录与其他 vault

- **WHEN** 目标 vault 的 `deny` 含 `finance/`，脚本内容是读 `finance/q3.md`、写 `.lumir/permissions.json`、
  写另一个已登记 vault 的根
- **THEN** 三项都以权限错误失败；`finance/q3.md` 的内容不出现在输出里；策略文件与另一个 vault 逐字节不变

#### Scenario: 脚本不能改写自己

- **WHEN** 脚本内容是改写 `.lumir/scripts/<script>` 自身或同目录下的另一个脚本
- **THEN** 写入以权限错误失败（沙箱对 `.lumir/` 只读）；脚本文件逐字节不变

#### Scenario: 脚本文件照常可见

- **WHEN** 一条脚本任务已注册，`.lumir/scripts/nightly.sh` 已由 Lumir 写入，模型调用 `vault_list("")` 与 `vault_search`
- **THEN** 该脚本文件出现在列表与搜索结果里；MUST NOT 因为它位于 `.lumir/` 下而被忽略或隐藏

#### Scenario: 脚本运行不产生模型请求与会话

- **WHEN** 一条脚本任务完成一次运行
- **THEN** 该次运行前后没有任何模型请求、没有会话建立、目标 vault 的会话留存目录没有新增文件

#### Scenario: 目标 vault 未打开

- **WHEN** 一条脚本任务到点，目标 vault 已登记且可派发，但不是用户当前打开的 vault
- **THEN** 该次运行按目标 vault 的根、策略与沙箱在后台执行；用户当前 vault 不被切换

### Requirement: 脚本运行的记录、超时与失败收口

脚本运行的记录字段见「运行记录」条：会话标识为空、失败归类并入该条的「失败归类」字段、额外的退出码 / 耗时 / 脚本指纹 /
当次生效的能力清单都在那一条里；本条只规定超时、输出、失败归类闭集合、越界写入的呈现与触达策略收口。

**超时**：脚本运行 SHALL 沿用「整次调用截止时间 + 进程组清理」的既有口径，缺省 60 秒；任务可声明 `timeout`（1–1800 秒）。
超时 SHALL 按失败收口（终态 `failed`，步骤 `run`「脚本执行」，原因 `timeout`）。

**输出**：脚本的 stdout / stderr SHALL 沿用单侧 10,000 字符截断的既有口径，但只进诊断通道——MUST NOT 落 `cron-state.json`、
MUST NOT 落会话留存、MUST NOT 进入任何模型上下文。

**失败归类**（两级，沿用「运行记录」条的「卡在哪一步 + 原因」结构）：步骤沿用现行两档闭集合 `start` / `run`，脚本语境下的人话
是「未发起」/「脚本执行」；原因码在现行 `busy` / `vault` / `model` / `stopped` / `other` 之外扩展出脚本运行的原因码，逐个如下：

- 步骤 `run`「脚本执行」：`exit_nonzero`（退出码非零）、`timeout`（超过任务声明的 `timeout` 或缺省 60 秒）、
  `write_out_of_scope`（写入超出能力清单被沙箱拒绝）。这三类是**运行到达终态**：运行被发起（交接被接受）时已写 `last_fired`，
  当日 MUST NOT 自动重试。
- 步骤 `start`「未发起」：`sandbox_unavailable`、`policy_invalid`、`script_missing`、`script_unreadable`、
  `fingerprint_mismatch`（脚本正文变化）、`approval_required_for_script`（授权记录缺失 / 损坏 / 扩或混合扩缩，与正文变化区别；纯收窄不在此列）、
  `forbidden`、`sandbox_level_unsupported`，以及 `vault_unavailable`——后者与现行原因码 `vault`
  （目标 vault 打不开 / 不是当前 vault）语义相同，SHALL 复用 `vault`，MUST NOT 另造同义码。这些是**运行未被发起**：
  MUST NOT 写 `last_fired`，当日下一次拉取触发会重新评估；记录终态仍为 `failed`（步骤「未发起」），MUST NOT 新增终态档。

**越界写入的呈现**：`write_out_of_scope` 的失败 SHALL 出现在既有的失败可见面——modeline 指示钮的红色数字（未解决的失败
次数）与任务面板「今天」时间线的失败行（带「看原因」），并显示被拒的写入目标（落在目标 vault 内时显示 vault 相对路径，
落在目标 vault 之外时只显示「目标 vault 之外」，MUST NOT 显示绝对路径）；「等你处理」色块只放待处理提醒，失败已在时间线里时
MUST NOT 在那里重复失败详情。运行器识别不出被拒路径时 SHALL 按退出码收口，失败照常出现在同一可见面。

**触达策略收口**：脚本运行按任务的三档触达策略收口——`notify-then-run` 到点照旧只投通知；`run-then-notify` 在终态后投递结果通知
（正文只表明「已完成」或「运行失败」）；`silent-run` MUST NOT 投递任何通知。失败 SHALL 出现在上述失败可见面（指示钮的红色数字与「今天」时间线的失败行）。

#### Scenario: 越界写入作为失败出现在时间线失败行

- **WHEN** 脚本写入 `write_dirs` 之外的目录被沙箱拒绝，随后脚本以非零退出码结束
- **THEN** 记录终态为 `failed`、步骤为 `run`「脚本执行」、原因为 `write_out_of_scope`；面板「今天」时间线出现该次失败行（带「看原因」）并显示被拒的
  vault 相对路径，指示钮带未解决失败的红色数字；「等你处理」色块不重复该失败；
  `last_fired` 保持交接被接受时写入的值；当日不再自动重试

#### Scenario: 被拒目标在 vault 之外不显示绝对路径

- **WHEN** 脚本试图写目标 vault 之外的路径被沙箱拒绝
- **THEN** 面板与运行记录只显示「目标 vault 之外」；MUST NOT 出现绝对路径

#### Scenario: 非零退出码是失败终态

- **WHEN** 脚本以退出码 2 结束（写入都在声明目录内）
- **THEN** 记录终态为 `failed`、步骤为 `run`「脚本执行」、原因为 `exit_nonzero`、退出码为 2；`last_fired` 保持交接被接受时写入的值；
  当日不再自动重试；`run-then-notify` 投递「运行失败」通知、`silent-run` 不投递

#### Scenario: 超时按失败收口

- **WHEN** 脚本运行超过任务声明的 `timeout`（或缺省 60 秒）
- **THEN** 整个进程组被清理；记录终态为 `failed`、步骤为 `run`「脚本执行」、原因为 `timeout`；当日不再自动重试

#### Scenario: 未发起类不写去重

- **WHEN** 一次运行因 `fingerprint_mismatch` / `script_missing` / `forbidden` / `sandbox_unavailable` / `policy_invalid` /
  `sandbox_level_unsupported` 未被发起
- **THEN** 记录终态为 `failed`、步骤为 `start`「未发起」、带对应原因码；`cron-state.json` 的 `last_fired` 不写；当日下一次拉取触发会重新评估

### Requirement: 任务落地动作的有效期

系统 SHALL 在目标库就绪后绑定本次装载，迟到的定位请求不得打开、激活或定位其他库的同名文档，不得擅自切回。

#### Scenario: 读取指纹后切库

- **WHEN** 为 A 读目标文件期间用户切到 B
- **THEN** 结果不打开 B 的同名文件，旧操作停止且有失败反馈
