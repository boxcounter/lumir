## MODIFIED Requirements

<!-- 基线说明：以下七条 requirement 的基线是归档后的 living 现行正文——`add-cron-task-visibility-dec20`（2026-12-23 归档）
     并入的 name / paused / 四件调度工具与 pause，`add-cron-run-landing-dec22`（提交 f1f2bf86）并入的落地目标段、面板
     「带落地目标的运行行」段、通知点击的焦点条款与对应 Scenario，以及 `add-cron-hourly-schedule-dec21`（提交 cd158d82）并入的
     `every_hours` 字段口径、应触发时刻判据、`usage` / `missed` 段与对应 Scenario；本 delta 的正文已按该 living 重做。此后若又有
     change 改这几条并归档，本 delta 需按新文本重做。 -->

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

## ADDED Requirements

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
