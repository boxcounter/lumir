## MODIFIED Requirements

<!-- 基线说明：以下四条 requirement 的基线是仓内在途 change `add-cron-task-visibility-dec20` 的 delta 版本（它 MODIFIED 了同样四条）。
     本 change MUST 在它归档之后归档；它若再改这几条，本 delta 需按新文本重做。
     「运行记录」「立即运行」「modeline cron 指示器与任务列表」由该 change 以 ADDED 定义、living 里尚无：归档对账门禁
     不接受指向 living 之外 requirement 的 MODIFIED，故本 change 不 MODIFY 它们，脚本运行的记录字段、立即运行与结果通知
     点击的例外写进下方 ADDED 的「脚本运行的记录、超时与失败收口」，并显式声明是增量例外。 -->

### Requirement: 通用定时任务机制

系统 SHALL 提供通用定时任务机制：任务只以 `{id, name, vault, at, days?, prompt, executor?, script?,
script_sha256?, interpreter?, script_args?, timeout?, delivery?, session?, model?, paused?}` 声明「身份 + 给人看的名称 +
目标 vault + 调度 + 载荷（自然语言或脚本）+ 执行者 + 会话形态 + 触达策略 + 可选模型覆盖 + 暂停态」。
机制 MUST NOT 内置任何具体任务知识——MUST NOT 解析或生成笔记路径、MUST NOT 探测「该建的文件是否
已存在」、MUST NOT 提供占位符替换或模板实例化、MUST NOT 提供类型化动作枚举或条件表达式，实现代码
里 MUST NOT 出现任何任务 id、样例路径或样例小节标题的字面量。

任务的执行者 SHALL 由 `executor` 声明：`agent`（缺省，载荷是 `prompt`）或 `script`（载荷是目标 vault 内的脚本
文件，见「脚本执行者」）。`executor` 为 `script` 时，`prompt` MUST NOT 被解析、替换或送入任何模型回合——脚本运行
不调模型；`executor` 为 `agent` 时，脚本相关字段 MUST NOT 出现（见「任务定义与配置校验」）。

任务「做什么」SHALL 全部由载荷表达：`agent` 任务的载荷是 `prompt`，`script` 任务的载荷是脚本文件；环境初始化与
上下文装配 SHALL 是运行时职责：`agent` 任务沿用既有 harness 会话装配（目标 vault 根 AGENTS.md 与既有三层指令
上下文），由 agent 按 prompt 与 vault 约定执行；`script` 任务只经既有命令执行通道运行脚本，不装配会话。新增、替换
或删除任务 SHALL 只改配置（手写配置文件，或经交互会话里的调度工具，见「对话式任务注册」）与对应 vault 的约定
文档，MUST NOT 需要改机制代码。任务的**来源** SHALL 只有配置文件一处：两条通道写的是同一份配置，MUST NOT 各自
维护一份任务表；vault 文档只承载「这类任务怎么做」的约定，MUST NOT 承载任务清单。

`name` 只是给人看的标签，机制 MUST NOT 从中解析任何语义；`paused` 只表示「不派发」，MUST NOT 携带任何任务知识；
`executor` 与脚本字段只声明「由谁执行、执行什么文件」，MUST NOT 携带任何任务知识。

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

#### Scenario: 脚本任务的载荷不进模型

- **WHEN** 一条 `executor = script` 的任务到点运行
- **THEN** 机制只经既有命令执行通道运行该脚本；不发起模型回合、不装配会话、不把 `prompt` 或脚本正文送入任何模型

### Requirement: 任务定义与配置校验

`[cron]` 配置节 SHALL 为配置即数据形态（ADR 0002 第 5 条）：`tasks` 数组，每项为
`{id, name, vault, at, days?, prompt, executor?, script?, script_sha256?, interpreter?, script_args?, timeout?, delivery?, session?, model?, paused?}`。校验 SHALL 逐项进行——非法项只丢弃
该项并给一条人话 warning，其余任务照常生效；`tasks` 整键形状非法（非数组）或 `[cron]` 整节形状
非法 SHALL 走既有解析模型的整文件回落，MUST NOT 发明逐字段类型容忍。未知字段 SHALL 被忽略（与
既有配置口径一致）。

字段口径：`id` 非空且不含空白，重复 id 保留首项、丢弃后项并 warning；`vault` 为绝对路径（是否
存在不在装载期判定）；`at` 为 `HH:MM`（`00:00`–`23:59`）；`days` 可选，取 `mon`/`tue`/`wed`/
`thu`/`fri`/`sat`/`sun` 的非空数组，缺省为全周；`prompt` 在 `executor` 缺省或为 `agent` 时必填且 trim 后非空，
在 `executor` 为 `script` 时不必填（给了也不解析、不送模型）；`delivery` 可选，
闭集合 `notify-then-run` / `run-then-notify` / `silent-run`，缺省 `notify-then-run`，闭集合外取值
回落缺省并保留任务 + warning；`session` 可选，闭集合 `new` / `dedicated`，缺省 `new`，闭集合外
取值回落缺省并保留任务 + warning；`model` 可选，非空字符串，形状非法只丢 `model` 并保留任务；`name` 必填，trim 后非空、不含换行、
不超过 40 个字符；缺失或形状非法时该任务按非法项丢弃 + 一条人话 warning（提示为该任务补上名称），
MUST NOT 回落到 `id` 或任何替代显示；`paused` 可选，布尔，缺省 `false`，
形状非法回落 `false` 并保留任务 + warning。

脚本字段口径（`executor` 为 `script` 时）：`executor` 可选，闭集合 `agent` / `script`，缺省 `agent`，闭集合外取值
回落缺省并保留任务 + warning；`script` 必填，vault 相对路径，不以 `/` 开头、不含 `..` 段、非空，
MUST NOT 落在 `.lumir/` 下（策略目录对写类工具与沙箱都只读）；`script_sha256` 必填，64 位小写十六进制
（确认时的脚本内容指纹，口径见「脚本执行者」），形状非法按非法项丢弃 + warning；`interpreter` 可选，
闭集合 `bash` / `sh` / `zsh` / `python3` / `node`，缺省 `bash`，闭集合外取值回落缺省并保留任务 + warning；
`script_args` 可选，字符串数组，缺省为空，形状非法按非法项丢弃 + warning；`timeout` 可选，整数秒，
闭区间 1–1800，缺省 60，形状非法回落缺省并保留任务 + warning。`executor` 缺省或为 `agent` 的任务
出现 `script` / `script_sha256` / `interpreter` / `script_args` / `timeout` 任一字段时，该任务按非法项丢弃 +
一条人话 warning（提示「agent 任务不接受脚本字段」），MUST NOT 静默忽略。脚本文件是否存在、MUST NOT 在装载期判定
（与 `vault` 同口径），运行前按「脚本执行者」的指纹与可读性检查处理。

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

- **WHEN** 某任务的 `prompt` 缺失或为空白字符串（`executor` 缺省或为 `agent`）
- **THEN** 该任务被丢弃并给出一条人话 warning；其余任务照常生效

#### Scenario: 非法 delivery 回落默认档

- **WHEN** 某任务的 `delivery` 为 `"notify-me"`（闭集合外）
- **THEN** 该任务保留并按 `notify-then-run` 处理，另给一条人话 warning

#### Scenario: 缺名称的任务按非法项丢弃

- **WHEN** 某任务没有 `name`，或 `name` 为空白 / 含换行 / 超过 40 个字符
- **THEN** 该任务被丢弃并给出一条人话 warning（`cron_task_invalid`，`field = name`，提示补上名称）；其余任务照常生效；
  该任务不派发、不出现在任务列表

#### Scenario: 脚本任务缺指纹按非法项丢弃

- **WHEN** 某任务 `executor` 为 `script`、`script` 合法，但没有 `script_sha256`，或它是 64 位小写十六进制以外的形状
- **THEN** 该任务被丢弃并给出一条人话 warning（`cron_task_invalid`，`field = script_sha256`，提示脚本任务必须带确认时的内容指纹）；
  其余任务照常生效

#### Scenario: agent 任务带脚本字段按非法项丢弃

- **WHEN** 某任务 `executor` 缺省（`agent`），却带了 `script` 或 `timeout`
- **THEN** 该任务被丢弃并给出一条人话 warning（提示「agent 任务不接受脚本字段」）；MUST NOT 静默忽略这两个字段

#### Scenario: 脚本路径越界按非法项丢弃

- **WHEN** 某任务 `executor` 为 `script`，`script` 为绝对路径、含 `..` 段，或落在 `.lumir/` 下
- **THEN** 该任务被丢弃并给出一条人话 warning（`cron_task_invalid`，`field = script`）；其余任务照常生效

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
  一并被吸收（含按「新增任务」规则为手改新增的任务写当日种子）

### Requirement: 对话式任务注册

系统 SHALL 向交互会话的模型提供五件调度工具：`cron_task_create`、`cron_task_list`、
`cron_task_remove`、`cron_task_pause`、`cron_task_confirm_script`。五件工具**不操作 vault**，因此不属 vault 操作工具类；它们是调度入口，与
`task`（编排工具）同属「不操作 vault 的工具」这一侧。

工具的参数 SHALL 与 `[cron].tasks` 的字段一一对应：`create` 取 `id` / `name` / `at`（必填）、`prompt`（`executor` 缺省或为
`agent` 时必填）与 `days` / `vault` / `delivery` / `session` / `model` / `executor` / `script` / `script_sha256` /
`interpreter` / `script_args` / `timeout`（可选，缺省同配置口径）；`executor` 为 `script` 时 `script` 与 `script_sha256` 必填、
`prompt` 不必填；`vault` 缺省时 SHALL 取会话当前的 vault 根并落成绝对路径；`list` 不接受参数，回执每项 SHALL 含 `name`、
`paused` 与最近一次运行的摘要（见「运行记录」）；`remove` 取 `id`；`pause` 取 `id` 与布尔 `paused`，
语义与界面上的暂停 / 恢复逐字相同（见「任务暂停」）；`confirm_script` 取 `id`，SHALL 只更新该任务的
`script_sha256`（按该任务 `script` 当前内容重算），MUST NOT 改写该任务的任何其他字段。`name` 在工具与配置两侧一律必填，校验同一实现。

脚本任务的批准卡 SHALL 按 harness 的「脚本任务的批准卡呈现」展示脚本全文、路径、指纹、解释器与参数、沙箱级别与
可写范围、网络与外传说明；`create`（`executor = script`）与 `confirm_script` 两件工具在任何档位都 SHALL 进入人的批准闸，
MUST NOT 交给审查模型代批。`confirm_script` 的目标不是脚本任务、或该任务的 `script` 不可读时 SHALL 报
`cron_task_invalid` / `cron_task_not_found`，MUST NOT 写入配置。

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
运行期重新推导）；`script_sha256` 由调用方给出时 SHALL 原样落盘（它是确认过的授权凭据，工具 MUST NOT 自行重算）。
写入 SHALL 走既有统一写通道（读、改、原子替换在同一把进程内写锁内），MUST NOT 新增第二套配置写入实现。
工具的 `list` 只读：MUST NOT 写配置文件，MUST NOT 写去重状态文件。

五件工具 SHALL 只在**交互发送路径**注册；无人值守运行（cron 交接的工具白名单）与子运行（定义
白名单）MUST NOT 看见它们——定时运行不能给自己排新任务、也不能给自己重新确认脚本，子代理也不能；无人值守运行里即使出现这五件工具的调用（模型幻觉），也 SHALL 按拒绝回送模型且运行继续，MUST NOT 挂起等批准。任务的创建、修改与删除
SHALL 不需要改机制代码；`remove` + `create` 即「改一条任务」的唯一通道（本 capability 不提供
`update` 操作），`confirm_script` 只更新脚本指纹、不构成第二条改任务的通道。

每次注册动作 SHALL 落一条诊断事件（`cron_task_registered` / `cron_task_removed` /
`cron_task_rejected`），字段只含任务身份与调度要素（`id`、`at`、`days`、`delivery`、`session`、
`effect`、错误码），MUST NOT 记录 `prompt` 全文、MUST NOT 记录脚本全文或脚本参数——`prompt` 与脚本的私密内容只出现在批准卡与会话留存里。

#### Scenario: 对话里说一句就注册成任务

- **WHEN** 用户在交互会话里说「每天 21:00 提醒我写今日 log」，模型调用 `cron_task_create`
  （`id` / `at = "21:00"` / `prompt` 在场），用户在批准卡上采纳
- **THEN** 配置文件的 `[cron].tasks` 出现该任务；工具回执带该任务的生效形态与 `effect`；不经任何
  重启，守护线程在运行期接纳它（见「运行时任务集重载」）

#### Scenario: 先选名称再注册

- **WHEN** 用户在交互会话里要求「每天 16:30 提醒我写日记」
- **THEN** 模型先给出 2–3 个候选名称请用户选择；用户选定后 `cron_task_create` 的 `name` 为所选名称；
  缺 `name` 的 `create` 调用回执 `cron_task_invalid`（`field = name`）且配置不变

#### Scenario: 脚本任务经批准卡注册

- **WHEN** 模型先用 `vault_create` 写好脚本，再调用 `cron_task_create`（`executor = script`、
  `script` / `script_sha256` / `interpreter` 在场、`prompt` 缺省），用户在批准卡上看到脚本全文与路径后采纳
- **THEN** 配置里出现该脚本任务（`script_sha256` 与调用方给出的值逐字相同）；工具回执带生效形态与 `effect`；
  批准卡上出现过脚本全文、路径、指纹与网络说明

#### Scenario: 脚本改动后重新确认

- **WHEN** 用户在编辑器里改了某脚本任务指向的脚本，模型调用 `cron_task_confirm_script`（`id`），
  用户在批准卡上看到改动后的全文后采纳
- **THEN** 配置里只有该任务的 `script_sha256` 变化（其余字段逐字不变）；此后到点运行按新指纹校验并执行

#### Scenario: 重新确认不改其他字段

- **WHEN** 模型对一条脚本任务调用 `cron_task_confirm_script`，同时该任务的 `at` / `name` / `delivery` 与配置里不同
- **THEN** 工具只更新 `script_sha256`；`at` / `name` / `delivery` 逐字不变；模型要改这些字段只能用 `remove` + `create`

#### Scenario: 非法参数不落盘

- **WHEN** 模型调用 `cron_task_create` 且 `at` 为 `"25:00"`（或 `prompt` 空白、`vault` 非绝对路径、
  脚本任务缺 `script_sha256`）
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
- **THEN** 前两者的模型请求里 MUST NOT 出现这五件工具；交互发送路径的请求里有它们

### Requirement: 定时任务能力告知与外部调度器禁令

系统 SHALL 在交互会话的系统上下文里注入一段「定时任务」固定段，与既有固定段（身份段、摘录回指
纪律、路径引用纪律）同族：正文的真源是仓内 Markdown 文件，编译期嵌入，装配清单记一条来源条目
（仓内相对路径、`exists: true`、注入文本字节数）。子运行的系统上下文 MUST NOT 注入该段（子运行
的工具白名单里没有调度工具，告知即噪音；子运行的身份段由定义正文承载）。

该段 SHALL 告知四件事：① 五件调度工具存在，以及「用户说到点提醒 / 定时检查 / 每周某天」是使用
它们的时机；② 使用纪律——注册前先列出现有任务查重、改任务用删除 + 新建、任务的 `prompt` 必须
自包含（运行期是另一个会话，看不到当前对话）、缺省触达策略是「到点先通知、点击才运行」、注册前先起草 2–3 个候选名称请用户选择；
③ 脚本任务——规则固定、不需要模型判断的重复工作可以用脚本执行者：脚本是 vault 内的普通文件、
必须自包含（运行期没有会话、没有人可问）、创建时批准卡会展示脚本全文与内容指纹、运行期不再逐次询问、
脚本改动后不会自动运行（需经 `cron_task_confirm_script` 重新确认）、脚本运行不调模型；④ 禁令
——MUST NOT 用 `cli_run` 手搓系统级调度（LaunchAgent plist / `launchctl` / `crontab` / `at` /
systemd timer / 登录项 / 第三方调度器）；用户要求「应用没运行也要跑」时，说明这是产品边界并由用户
裁决，MUST NOT 自行找替代路径。

该段的**遵从度** SHALL 按抽样观察验收，MUST NOT 写成机器断言（mock provider 代表不了真实模型的
书写习惯，与「路径引用纪律」同口径）。

#### Scenario: 能力段注入与装配清单

- **WHEN** 建立一个新的交互会话
- **THEN** 系统上下文含「定时任务」段（工具名、使用纪律、脚本任务、外部调度器禁令）；`session_open` 的装配
  清单含该段的来源条目（仓内相对路径、`exists: true`）

#### Scenario: 子运行不含该段

- **WHEN** 一次子运行建立系统上下文
- **THEN** 其系统上下文不含该段；注入顺序与既有固定段不受影响

#### Scenario: 抽样观察（人工，不作机器判据）

- **WHEN** 用真实 provider 跑一轮 dogfood，让 agent 处理「每天提醒我」这类请求（分别在有正解与
  用户明确要求「app 关着也要跑」两种情形下）
- **THEN** 抽样检查：前一种情形走调度工具而非 `cli_run` 手搓调度；后一种情形说明边界而不是自己
  搭 launchd。不满足时作为提示词迭代输入，MUST NOT 据此判本次实现失败

## ADDED Requirements

### Requirement: 脚本执行者

任务 SHALL 可声明执行者为脚本（ADR 0015 第 4 条）。脚本是**目标 vault 内的普通文件**，任务配置只存 vault 相对路径、
解释器、参数与确认时的内容指纹；脚本由用户或 agent 经既有 vault 写工具写入 vault。脚本 MUST NOT 位于 `.lumir/` 下
（策略目录对写类工具与沙箱都只读），MUST NOT 落在目标 vault 策略的 `deny` 路径下（deny 路径对 agent 不可见，沙箱内也读不到）。

脚本 SHALL 经**现有命令执行通道**运行（与 `cli_run` 同一个 spawn 点、同一套沙箱装配与进程组清理），argv 固定为
`[interpreter, <script 的 vault 相对路径>, ...script_args]`；工作目录 SHALL 为目标 vault 根，环境变量与登录 shell PATH
沿用既有口径。MUST NOT 为脚本执行者另起一套执行实现或权限实现。

**判定口径**（ADR 0016 的例外边界）：脚本运行 MUST NOT 调用审查模型、MUST NOT 进入人的批准闸、MUST NOT 因审批档位
（`review` / `ask` / `full`）产生任何差别。仍然生效的是：目标 vault 命令规则 `forbid` 命中解释器或脚本路径时 SHALL 确定性
拒绝（脚本不运行）；`deny` 路径不可读；沙箱的读写边界、祖先链保护与委托通道拦截；`.lumir/` 与 `.git/` 只读；策略文件保护；
沙箱无法建立时 SHALL fail-closed（命令不执行）。脚本执行者 MUST NOT 使用 `escalate`（提权是模型工具的入参）。

**运行前指纹校验**：每次运行前 SHALL 用 `fs_io::file_revision`（文件内容 sha256）计算脚本当前内容，与任务配置里确认时的
`script_sha256` 比对。两者不一致 ⇒ **拒绝运行**：按「运行被跳过」处理（不写 `last_fired`，当日下一次拉取触发会重新评估），
落一条诊断事件，并给出一句人话提示「脚本已改动，确认后才会再运行」。重新确认 SHALL 走**同一张批准卡**（`cron_task_confirm_script`
或面板入口），确认后只更新 `script_sha256`；确认后的当日下一次拉取触发即恢复运行。脚本不存在或不可读时 SHALL 同样按跳过处理，
并给出可区分的人话提示。

**写入范围**：脚本的写入范围 SHALL 等于目标 vault 策略生成的沙箱可写根，脚本执行者 MUST NOT 新增或放宽任何一个可写根
（严格级别下即目标 vault 根 + 该 vault 策略里已有的 `write` 授权 + 临时目录；`.lumir/` 与 `.git/` 只读）。脚本对 vault 的写入
不经 vault 写工具，因此不触发 vault 内写重定向，也不进 vault 工具的读账本 / revision CAS——这是已知代价。

**网络**：按目标 vault 的沙箱策略执行；脚本执行者 MUST NOT 新增网络能力、也 MUST NOT 新增网络限制。批准卡 SHALL 写明
脚本能联网、能把 vault 里非 deny 的内容发出去。

**不调模型**：脚本运行 MUST NOT 发起任何模型回合、MUST NOT 装配会话、MUST NOT 落会话留存。

**跨 vault**：脚本运行的 vault 根 SHALL 是任务配置的目标 vault。目标 vault 未打开时 SHALL 依赖跨 vault 后台运行能力的
vault 作用域构造与可派发性检查（该能力尚未落地时，脚本任务在目标 vault 不是当前打开的 vault 时同样不运行，沿用既有
`vault_not_current` 跳过），MUST NOT 切换用户当前 vault。

#### Scenario: 三档下脚本运行都不送审

- **WHEN** 目标 vault 的档位分别为 `review`、`ask`、`full`，一条 `executor = script` 的任务到点，脚本指纹校验通过
- **THEN** 三次运行都直接执行：不调用审查模型、不产生批准卡、不因档位产生差别；命令在沙箱内运行

#### Scenario: forbid 命中时脚本不运行

- **WHEN** 目标 vault 的命令规则含 `{"pattern": "bash", "decision": "forbid"}`，一条 `interpreter = bash` 的脚本任务到点
- **THEN** 该次运行被确定性拒绝、脚本不执行；落一条归因为 `forbidden` 的跳过记录；不写 `last_fired`

#### Scenario: 脚本改动后拒绝运行

- **WHEN** 一条脚本任务确认后，脚本文件被改动了一个字节，任务到点
- **THEN** 该次运行不执行；`cron-state.json` 的 `last_fired` 不写；面板与诊断面出现「脚本已改动，确认后才会再运行」；
  用户经同一张批准卡重新确认后，当日下一次拉取触发即恢复运行

#### Scenario: 脚本不存在

- **WHEN** 任务到点，`script` 指向的文件不存在或不可读
- **THEN** 该次运行不执行；落一条归因为 `script_missing` 或 `script_unreadable` 的跳过记录；不写 `last_fired`；
  提示写明该任务的脚本路径找不到

#### Scenario: 脚本读不到 deny、写不了策略目录与其他 vault

- **WHEN** 目标 vault 的 `deny` 含 `finance/`，脚本内容是读 `finance/q3.md`、写 `.lumir/permissions.json`、
  写另一个已登记 vault 的根
- **THEN** 三项都以权限错误失败；`finance/q3.md` 的内容不出现在输出里；策略文件与另一个 vault 逐字节不变

#### Scenario: 脚本运行不产生模型请求与会话

- **WHEN** 一条脚本任务完成一次运行
- **THEN** 该次运行前后没有任何模型请求、没有会话建立、目标 vault 的会话留存目录没有新增文件

#### Scenario: 目标 vault 未打开

- **WHEN** 一条脚本任务到点，目标 vault 不是用户当前打开的 vault，跨 vault 后台运行已落地
- **THEN** 该次运行按目标 vault 的根、策略与沙箱在后台执行；用户当前 vault 不被切换；跨 vault 后台运行未落地时
  该次运行按既有 `vault_not_current` 跳过、不写 `last_fired`

### Requirement: 脚本运行的记录、超时与失败收口

脚本运行的记录 SHALL 落在 `cron-state.json` 的同一 `runs` 段（键为任务 `id`，每任务至多 10 条，新记录挤出最旧的；
写者仍只有守护线程）。脚本运行没有会话，其**会话标识字段 SHALL 为空**；在此基础上 SHALL 额外记四样：
**退出码**、**耗时**、**失败归类码**、**确认时的脚本指纹**——这是对「运行记录」条字段闭集合（开始时间 / 来源 / 终态 /
会话标识）的增量例外。脚本运行的记录 MUST NOT 记脚本 stdout / stderr、脚本全文、脚本路径或 vault 绝对路径。

**超时**：脚本运行 SHALL 沿用「整次调用截止时间 + 进程组清理」的既有口径，缺省 60 秒；任务可声明 `timeout`（1–1800 秒）。
超时 SHALL 按失败收口（终态 `failed`，归类 `timeout`）。

**输出**：脚本的 stdout / stderr SHALL 沿用单侧 10,000 字符截断的既有口径，但只进诊断通道——MUST NOT 落 `cron-state.json`、
MUST NOT 落会话留存、MUST NOT 进入任何模型上下文。

**失败归类**（闭集合）：`exit_nonzero`（退出码非零）、`timeout`、`sandbox_unavailable`、`policy_invalid`、`script_missing`、
`script_unreadable`、`fingerprint_mismatch`、`forbidden`、`vault_unavailable`。其中 `exit_nonzero` 与 `timeout` 是**运行到达终态**：
运行被发起（交接被接受）时已写 `last_fired`，当日 MUST NOT 自动重试；其余七类是**运行未被发起**（跳过）：MUST NOT 写
`last_fired`，当日下一次拉取触发会重新评估。

**触达策略收口**：脚本运行按任务的三档触达策略收口——`notify-then-run` 到点照旧只投通知；`run-then-notify` 在终态后投递结果通知
（正文只表明「已完成」或「运行失败」）；`silent-run` MUST NOT 投递任何通知。失败 SHALL 出现在任务面板既有的失败可见面。

**无会话的例外**：脚本运行没有会话可恢复，因此（a）`run-then-notify` 的结果通知被点击时 SHALL 只唤起窗口并打开任务列表，
MUST NOT 尝试恢复会话、MUST NOT 重新运行；（b）面板的「立即运行」对脚本任务 SHALL 直接执行脚本（没有交互会话槽位），
仍遵守「同一任务同一时刻不得有多个在途运行」与「不读写 `last_fired`」，并记入运行记录（来源 `manual`）——这是对
「立即运行」条「一律在交互会话槽位」的增量例外。落地入口（点击后打开文件并定位）由 ADR 0015 拆分第 4 项的另一半另立 change。

#### Scenario: 脚本运行的记录字段

- **WHEN** 一条脚本任务完成一次运行（退出码 0，耗时 1.2 秒）
- **THEN** 该任务的 `runs` 出现一条终态 `completed` 的记录，含开始时间、来源、退出码、耗时、失败归类码为空、脚本指纹；
  会话标识为空；记录里 grep 不到脚本输出、脚本全文、脚本路径与 vault 绝对路径

#### Scenario: 非零退出码是失败终态

- **WHEN** 脚本以退出码 2 结束
- **THEN** 记录终态为 `failed`、失败归类为 `exit_nonzero`、退出码为 2；`last_fired` 保持交接被接受时写入的值；
  当日不再自动重试；`run-then-notify` 投递「运行失败」通知、`silent-run` 不投递

#### Scenario: 超时按失败收口

- **WHEN** 脚本运行超过任务声明的 `timeout`（或缺省 60 秒）
- **THEN** 整个进程组被清理；记录终态为 `failed`、失败归类为 `timeout`；当日不再自动重试

#### Scenario: 跳过类不写去重

- **WHEN** 一次运行因 `fingerprint_mismatch` / `script_missing` / `forbidden` / `sandbox_unavailable` / `policy_invalid` 未被发起
- **THEN** 记录终态为跳过并带对应归类码；`cron-state.json` 的 `last_fired` 不写；当日下一次拉取触发会重新评估

#### Scenario: 结果通知点击不恢复会话

- **WHEN** 用户点击一条脚本任务的结果通知
- **THEN** 窗口被唤起并打开任务列表；不恢复任何会话、不重新运行脚本、不产生模型请求

#### Scenario: 立即运行直接执行脚本

- **WHEN** 用户对一条脚本任务点「立即运行」，该任务没有在途运行
- **THEN** 脚本直接执行（无交互会话槽位、无模型请求）；运行记录出现一条来源为 `manual` 的记录；`last_fired` 不变；
  该任务已有在途运行时不再发起第二次
