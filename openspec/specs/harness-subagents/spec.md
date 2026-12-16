# harness-subagents Specification

## Purpose

委托式 harness 运行与子代理定义的 capability：子代理以 Markdown + YAML frontmatter 定义文件描述（vault 级 `<vault>/.lumir/agents/*.md` 覆盖用户级 `<config_dir>/agents/*.md`），模型经 `task` 编排工具按名字委派、同一回合可并行、支持后台运行与完成后自动唤醒父会话；工具集默认收紧为只读三件（`vault_read` / `vault_search` / `skill_load`）并由定义显式声明，派生深度恰好 1 层；三重失控闸（轮次 / token / wall-clock）任一触顶即返回部分结果并标 partial，支持 resume 与中断恢复；批准闸透传父会话并点名发起者，子运行上下文独立装配、用量按模型分桶记账且可重算，留存与诊断、模型选择与 `[harness.subagents]` 配置节同批定义；任务面板与后台完成通知是能力的可见面（M610 按 Alex 裁决退役子代理清单区、只留任务区）。由 change `add-harness-subagents` 归档并入（2026-10-24，实现 M583–M593 与 M610）。

## Requirements

### Requirement: 子代理定义文件

系统 SHALL 从两个作用域发现子代理定义，并以 Markdown + YAML frontmatter 为唯一格式：

- vault 级：`<vault>/.lumir/agents/**/*.md`（随 vault 走、可入版本控制）；
- 用户级：`<config_dir>/agents/**/*.md`（跨 vault 复用）。

扫描 SHALL 递归子目录；身份 MUST 只取 frontmatter 的 `name`，子目录不参与身份。frontmatter 的必填
字段 SHALL 为 `name`（非空、无空白、不含 `/`、≤64 字符）与 `description`（非空）；可选字段 SHALL
为 `tools`、`model`、`max_turns`、`max_tokens`、`timeout_secs`、`background`。`background: true` SHALL
表示该定义强制后台运行（调用参数无法把定义的后台降为前台）。frontmatter 之后的 Markdown 正文
SHALL 是该子代理 system prompt 的身份段。定义文件 MUST NOT 需要改代码即可生效：每回合开头扫描一次，
磁盘改动在下一回合的委派中生效，MUST NOT 要求重启应用。

同名定义 SHALL 以 vault 级覆盖用户级；同一作用域内同名时 SHALL 取字典序第一个并产出一条人话
warning（MUST NOT 依赖文件系统读序）。非法定义 SHALL 被逐条丢弃并各产一条点名文件与原因的 warning，
MUST NOT 让扫描整体失败：frontmatter 缺失 / 未闭合 / YAML 解析失败、`name` 或 `description` 缺失、
`tools` 含闭集合外的工具名或 `task`。`tools: []` SHALL 合法（零工具子运行）。`model` 不在当前
provider 清单时 SHALL 保留定义并回落 `inherit` + warning；`max_turns` / `max_tokens` /
`timeout_secs` 类型非法或越界时 SHALL 取配置上限 + warning。未识别的 frontmatter 字段 SHALL 产
warning 并忽略（文案点名该字段在本版本不采纳）。

系统 SHALL 内置一个只读子代理定义 `explore`（Alex 裁决「同意」）：`tools` 为只读四件
`vault_read` / `vault_search` / `vault_list` / `skill_load`，`model` = `inherit`，三闸取
`[harness.subagents]` 缺省，描述其用途为「在 vault 里列目录、按路径枚举、搜索与读取文件、加载 skill，
产出结论与依据；不改文件、不跑命令」。`vault_list` SHALL 是可声明授予的只读工具（闭集合见「工具集
声明与默认收紧」条），内建 `explore` 显式声明它——描述里的「列目录 / 按路径枚举」因此有对应的工具，
MUST NOT 出现「描述声称能列目录、工具集里却没有列目录工具」的情形。`tools` 省略时的缺省集仍为只读
三件（`DEFAULT_TOOLS` 不变），内建 `explore` 的第四条是**定义显式声明**的结果，不是缺省集扩张。
内建定义 SHALL 与磁盘定义走同一条装载、校验与清单注入路径，MUST NOT 形成代码里的特殊分支。
同名定义 SHALL 以用户级 / vault 级覆盖内建（覆盖时产一条人话 warning，清单里只出现生效的一份）。

系统 SHALL 内置一个通用子代理定义 `general`：`tools` 为闭集合全部 9 件 vault 操作工具
（`vault_read` / `vault_search` / `vault_list` / `vault_patch` / `vault_create` / `vault_move` /
`vault_delete` / `skill_load` / `cli_run`），`model` = `inherit`，三闸取 `[harness.subagents]` 缺省，
描述其用途为「通用执行：按任务说明读写 vault、改文件、跑命令；不预设任务类型，一切由 prompt 决定」。
`general` MUST NOT 获得 `task` 与三件 cron 工具（闭集合之外，派生深度仍恰好 1 层）；需问人的越界调用照
既有批准透传语义执行并点名 `general`；同名定义覆盖与 `explore` 同规则（覆盖产 warning，清单只出现
一份）。`general` 的存在不改变「子运行工具集来自定义白名单」与「缺省集仍是只读三件」两条口径。

系统 SHALL 把每个生效定义的 `name` 与 `description` 注入 `task` 工具的描述（自动委派的依据）；
描述合计的估算 token 数（`ceil(字符数 ÷ 4)`）超过 15,000 时 SHALL 产出一条 warning 与
`subagent_catalog_large` 诊断事件，MUST NOT 截断清单。定义正文 MUST NOT 进入主会话上下文，只在
委派运行时装配。注入顺序与策略段的关系见「委派的触发时机（`task` 工具描述）」条。

#### Scenario: 定义即文件、按名可用

- **WHEN** 在 `<vault>/.lumir/agents/` 下新建一个 frontmatter 含 `name` / `description` 的文件
- **THEN** 下一回合起 `task` 工具描述里出现该名字与描述；用该名字委派可启动子运行，无需重启

#### Scenario: vault 级覆盖用户级

- **WHEN** 用户级与 vault 级各有一个 `name: research` 的定义
- **THEN** 委派 `research` 使用 vault 级定义的字段与正文；用户级同名定义不生效

#### Scenario: 内建 explore 可用且可被覆盖

- **WHEN** vault 与用户目录里都没有定义 / 另有一个 `name: explore` 的用户级定义
- **THEN** 前者清单里有内建 `explore`，委派它时工具定义恰为只读四件（`vault_read` / `vault_search` /
  `vault_list` / `skill_load`）；后者生效的是用户定义并产出一条覆盖 warning，清单里 `explore` 只出现一次

#### Scenario: 内建 general 可用且工具集为全量

- **WHEN** 默认清单（无自定义定义）委派 `general`
- **THEN** 子运行的工具定义恰为 9 件 vault 操作工具（含写类与 `cli_run`），`task` 与 cron 工具不在其中；
  同名自定义定义可覆盖它并产出一条覆盖 warning

#### Scenario: 非法定义逐条丢弃

- **WHEN** 某定义 `tools` 含 `task`，另一个定义缺 `description`，其余定义合法
- **THEN** 两个非法定义各产一条点名 warning 且不进入清单；合法定义照常可用，扫描不整体失败

#### Scenario: 描述超阈值告警不截断

- **WHEN** 所有定义描述合计的估算 token 数超过 15,000
- **THEN** 产出一条 warning 与 `subagent_catalog_large` 事件；清单仍完整注入，无定义被静默移除

#### Scenario: 未知字段可见

- **WHEN** 定义里写了本版本不采纳的字段（如 `permissionMode`）
- **THEN** 该定义仍生效，但产出一条点名该字段的 warning；MUST NOT 静默忽略

### Requirement: 委托运行（`task` 工具）

系统 SHALL 提供 `task` 工具，让父会话把任务委派给一个已定义子代理：子代理有独立上下文与自己的工具
循环，只把结果摘要回送父会话。入参 SHALL 为 `agent`（定义名，必填）、`prompt`（自包含任务说明，
MUST 非空）、`description`（一句话标签，必填）、可选 `model`（调用级覆盖）、可选 `resume`（run id）、
可选 `background`（bool，`true` = 后台运行）。工具集与三项闸值 MUST NOT 作为调用参数——它们只来自
定义文件（定义缺省取配置）。任务内容 MUST 只由 `prompt` 表达，机制 MUST NOT 解析 prompt、MUST NOT
内置任何任务类型、场景名或路径知识。

结果 SHALL 走工具集统一信封：完成 `{"ok": true, "status": "completed", "agent": …, "run_id": …,
"resumable": true, "model": …, "summary": …, "usage": …, "rounds": …, "denied_calls": …}`；部分结果
`{"ok": true, "status": "partial", "stopped_by": "rounds" | "tokens" | "time" | "quota" | "error",
…}`；后台启动成功 `{"ok": true, "status": "running", "run_id": …, "background": true, …}`；失败沿用
`{"ok": false, "code": …, "message": …}`。回送摘要 SHALL 有字符上限，超出 SHALL 显式标
`truncated: true` 并保留头尾，MUST NOT 静默截断。同一条助手消息里的多个 `task` 调用 SHALL 并行执行，
工具结果 SHALL 按原调用顺序回填（见「并行、后台与调度」）。

派生深度 SHALL 恰好为 1 层，实现口径为工具白名单：子运行的工具定义 MUST NOT 包含 `task`；系统
MUST NOT 维护运行时深度计数，MUST NOT 提供深度配置项。定义把 `task` 写进 `tools` 时 SHALL 在装载期
丢弃该定义（见「子代理定义文件」），MUST NOT 在调用期以深度错误兜底。

#### Scenario: 调研类任务返回摘要

- **WHEN** 父会话模型调用 `task(agent=research, prompt=…)`
- **THEN** 子运行读文件、产出结论摘要；父会话只收到工具结果里的摘要与用量，MUST NOT 收到子运行的
  逐条过程消息

#### Scenario: 部分结果不是失败

- **WHEN** 子运行在产出完整结论前触及任一失控闸
- **THEN** 工具结果 `ok=true`、`status=partial`、`stopped_by` 点名原因、`resumable=true`；父 agent
  可据它决定 resume 或缩小范围

#### Scenario: 未定义的名字

- **WHEN** `agent` 传一个当前清单里不存在的名字
- **THEN** 回送 `agent_not_found` 与当前可用名字清单；不启动子运行、不消耗 token

#### Scenario: 摘要显式截断

- **WHEN** 子运行的结论摘要超出回送字符上限
- **THEN** 摘要保留头尾、中间标截断标记，工具结果 `truncated=true`

#### Scenario: 后台调用立即返回

- **WHEN** 父会话以 `background=true` 委派一个任务
- **THEN** 工具结果立即返回 `status=running` 与 `run_id`，父回合不等待该子运行；父回合结束后用户仍可
  发送新消息（会话不因后台任务保持占用）

### Requirement: 并行、后台与调度

同一条助手消息里的多个 `task` 调用 SHALL 并行执行（非 `task` 调用维持既有逐个执行口径）；每次调用
SHALL 受会话级并发上限 `max_concurrent` 约束。前台调用 SHALL 阻塞等待本回合结果；后台调用
（`background=true` 或定义 `background: true`）SHALL 跨越回合继续运行，不占用父会话的 busy 状态。
后台启动在并发上限已满时 SHALL 回送 `concurrency_limit` 并 MUST NOT 排队或自动补跑；前台调用等许可。

并行运行的可见与记账语义 SHALL 满足：

- 每条 run 的过程事件与终态事件都带 `run_id` 与 `segment`；同一 run 内有序，跨 run 的相对顺序 MUST
  NOT 被任何消费者依赖；
- 父会话 transcript 的 `task` 工具行 SHALL 按调用顺序创建，状态就地更新，MUST NOT 因完成顺序重排；
- 父请求的工具结果 SHALL 按原调用顺序回填，MUST NOT 按完成顺序；
- 审计流水按 run 隔离（每个 run 一个文件）；
- 用量记账是顺序无关的求和（按模型分桶），并行完成顺序 MUST NOT 改变读数。

所有运行 SHALL 共享同一 provider 配额：请求级并发 SHALL 有独立上限（`max_concurrent + 1`，留一个给
父会话自己的往返），父会话请求优先；provider 返回配额耗尽 / 限流时该段 SHALL 以 `stopped_by=quota`
收敛，MUST NOT 自动重试或自动更换模型。父回合被停止时 SHALL 广播停止到所有在跑的 run（含本回合起的
后台 run）；停止单个后台 run 的入口在任务控制区行与 transcript 的 `task` 行（见「任务面板与子代理
可见面」），只停该 run，不影响其它 run。

#### Scenario: 同回合并行

- **WHEN** 一条助手消息含两个 `task` 调用
- **THEN** 两个 run 同时运行（启动时间区间重叠），父会话按调用顺序收到两条工具结果；transcript 两行
  按调用序排列

#### Scenario: 并发上限已满

- **WHEN** `max_concurrent = 1`，已有一个 run 在跑，父会话再发起一个 `background=true` 的委派
- **THEN** 回送 `concurrency_limit`，该 run 不启动、不排队；正在跑的 run 不受影响

#### Scenario: 后台结果唤醒父会话

- **WHEN** 后台 run 在父回合结束之后收敛，且父会话空闲
- **THEN** 父会话先追加一条自动化通知消息，随后自动起一个父会话回合（通知为该回合的输入），回合
  结束后父会话有该回合的助手回复；通知的 `subagent_notified` 记录 `wake=auto_turn`

#### Scenario: 父会话正忙时合并

- **WHEN** 一个用户回合进行中两个后台 run 相继收敛
- **THEN** 通知排队到当前回合收尾，之后只起**一个**自动回合（输入含两条通知，`wake_batch` 相同）；
  MUST NOT 为每个 run 各起一个回合

#### Scenario: 停止广播

- **WHEN** 用户停止父回合，此时有 2 个前台 run 与 1 个本回合起的后台 run 在跑
- **THEN** 三者都在下一检查点收敛为中止，挂起的批准项全部收回；MUST NOT 留下仍在发请求的 run

#### Scenario: 配额耗尽不重试

- **WHEN** 子运行的模型请求返回配额耗尽 / 限流错误
- **THEN** 该段以 `stopped_by=quota` 返回 partial（已有文本照常回送）；MUST NOT 自动重试或换模型，
  兄弟 run 继续运行

### Requirement: 后台完成的通知投递与自动唤醒

系统 SHALL 把每个后台 run 的自终结态（completed / partial / failed）作为一条完成通知交付给父会话：
通知 SHALL 以一条带自动化标记（`auto_notice`）的 user 角色消息写入父会话历史，该消息的**内容**以其
随后进入的第一条 `llm_request.messages` 为真源，MUST NOT 另写一份并行的完成**内容**记录；transcript
SHALL 按该标记渲染为与用户消息可区分的自动化通知；控制区对应行 SHALL 在收尾后消失（终态与结果由
transcript 的 `task` 行承载，见「任务面板与子代理可见面」）。收敛为 `aborted` 的 run SHALL NOT 触发
自动唤醒（停止是用户在场的主动动作，会话拆除时也没有可唤醒的会话），其终态仍 SHALL 在 transcript
的 `task` 行与事件中如实反映。前台 `task` 的结果在本回合内回填，MUST NOT 产生通知或唤醒。

由于 user 消息只在下一次 LLM 请求发生时才进入留存，系统 SHALL 在通知**收敛入队时**写一条投递
标记 sidecar（`kind = "notice_delivered"`，字段 `run_ids`、`wake_batch`、`shown_at`），承载「已接纳
投递、尚未被模型消费」的事实。标记**早于上屏**存在：空闲合并窗口内与忙时排队期间通知尚未上屏，
进程此时退出同样要靠它恢复；因此 `shown_at` 记录的是入队时刻，MUST NOT 被读作「已画到屏幕上」的
证据。该标记 MUST NOT 承载完成内容（正文真源仍为 `llm_request.messages`，run 元数据
仍为 `subrun` sidecar）。恢复会话时：若留存里已有任一条 `llm_request.messages` 含同 `wake_batch` 的
`auto_notice` 消息，投递标记 SHALL 被视为陈旧并忽略；否则系统 SHALL 据标记与对应 run 的 `subrun`
sidecar 重建一条自动化通知并上屏（agent / description / 终态 / `stopped_by` / usage；MUST NOT 把摘要
正文复制进标记，重建通知的正文 SHALL 注明摘要见审计流水与 `task` 行）。重建 MUST NOT 触发自动回合
（恢复不是收敛事件，后台 run 在重启时已中止），该通知 SHALL 在用户下一次发言时进入模型上下文。

父会话空闲时，系统 SHALL 在合并窗口（从首条通知算起 `AUTO_WAKE_COALESCE_MS = 2000` 毫秒，不因新
通知顺延）到期后自动起**一个**父会话回合，窗口内收敛的通知 SHALL 合并为该回合的输入；父会话正忙时
通知 SHALL 排队，在当前回合结束后合并为**一个**回合的输入。系统 MUST NOT 为同一批通知起多个回合，
同一时刻 MUST NOT 有多个自动回合在飞。自动回合的输入 SHALL 是合并后的通知消息（固定前缀标明「不是
用户发言」），并 SHALL 是一个普通交互回合——`loop_max`、`max_subruns_per_turn`、`max_concurrent`
照常生效，MUST NOT 获得任何豁免；它 MUST NOT 改写当前正在进行的回合的上下文。

链式失控闸 SHALL 是确定性规则，MUST NOT 依赖模型自行判断何时停止。每个父会话 SHALL 维护「连续自动
回合数」：自动回合开始时加一；任何用户回合开始、对话流提示行的「继续」、会话重置 / 恢复 / 切 vault
时清零（计数不持久化）。计数达到 `AUTO_WAKE_CHAIN_MAX = 5` 时，父会话快照 SHALL 暴露
`auto_wake.blocked = "chain_limit"` 并在对话流追加一条触顶提示行（不必等下一次通知被拒才提示）。起
自动回合前若计数已达上限，系统 SHALL NOT 起回合：通知照常上屏并写投递标记（恢复后据标记重建显示），
仍提供「继续」入口（点击等价一次用户发言——计数清零并按当前待处理通知起一个回合）；用户停止自动
回合 SHALL 视同触顶（`blocked = "stopped"`），后续通知不再唤醒。两个常量（`AUTO_WAKE_CHAIN_MAX`、
`AUTO_WAKE_COALESCE_MS`）SHALL 是代码常量而非配置键。该闸与 `loop_max` SHALL 正交：`loop_max`
限制一个回合内的工具往返数，链上限限制无用户发言的回合数，两者各自停摆、互不替代。无人注视下的
消耗上界 SHALL 为 `AUTO_WAKE_CHAIN_MAX × max_subruns_per_turn × max_tokens` 加自动回合自身的往返
量级，并 SHALL 在配置文档中写明。

`subagent_notified` 诊断事件 SHALL 带 `wake`（`auto_turn` / `user_turn` / `blocked_chain` /
`blocked_stopped` / `none_aborted`）、`wake_batch`（同一批合并的通知共享）与 `chain_index`（本次自动
回合在链中的序号，从 1 起；非自动回合为 0），且在通知**最终处理时**产出一次（被排队 / 合并的 run
不另产 `queued` 事件）；父会话快照 SHALL 暴露 `auto_wake: {chain, max, blocked}` 供面板在对话流渲染
触顶提示行。

#### Scenario: 空闲时自动起回合

- **WHEN** 父会话空闲、无待处理通知，一个后台 run 收敛为 completed
- **THEN** 合并窗口到期后自动起一个父会话回合，请求里含一条带 `auto_notice` 标记的 user 消息（内容为
  完成通知）；该回合结束后父会话有助手回复；`subagent_notified.wake = auto_turn`、`chain_index = 1`

#### Scenario: 忙时合并不叠回合

- **WHEN** 一个用户回合进行中，两个后台 run 在同一个回合内相继收敛
- **THEN** 两个通知排队；当前回合结束后只起一个自动回合，其输入含两条通知且 `wake_batch` 相同；
  自动回合数恰为 1

#### Scenario: 链上限触顶停摆

- **WHEN** 连续五个自动回合已经跑完，第 6 条后台结果收敛
- **THEN** 不再起自动回合；通知仍作为自动化通知上屏并写投递标记；`subagent_notified.wake = blocked_chain`；
  对话流出现触顶提示行与「继续」入口；快照 `auto_wake.blocked = "chain_limit"`

#### Scenario: 用户发言清零链计数

- **WHEN** 链已触顶后用户发送一条消息
- **THEN** 待处理通知作为一条通知消息追加在该用户消息之前，用户回合照常执行，链计数清零；此后新的
  后台结果收敛恢复自动唤醒

#### Scenario: 停止自动回合不再唤醒

- **WHEN** 用户在自动回合进行中按下停止
- **THEN** 该回合按既有停止路径结束；快照 `auto_wake.blocked = "stopped"`，后续后台结果只上屏（并写
  投递标记）、不再起自动回合；用户下一次发言恢复

#### Scenario: 与 loop_max 正交

- **WHEN** 一个自动回合内模型连续调用工具达到 `loop_max`
- **THEN** 该回合按既有「达到循环上限」提示结束，链计数不变（链数的是回合数，不是工具往返数）；
  下一条后台结果仍受链上限约束

#### Scenario: 中止不唤醒

- **WHEN** 用户在控制区行或 transcript 的 `task` 行上停止一个后台 run
- **THEN** 该 run 收敛为 `aborted`，行转「已停止」，不产生自动回合（`wake = none_aborted`）

#### Scenario: 上屏后退出、恢复仍可见

- **WHEN** 一条通知已上屏、但尚未进入任何 `llm_request` 时应用退出（含链触顶后不再起回合、以及空闲
  合并窗口内退出两种变体）
- **THEN** 留存里有一条 `notice_delivered` 投递标记；重启恢复后据标记与 `subrun` sidecar 重建该通知
  并上屏；MUST NOT 自动起回合；用户下一次发言的请求里含该通知，此后该标记被视为已消费、不再重复上屏

#### Scenario: 已消费的标记不重复上屏

- **WHEN** 正常收尾（通知已进入某条 `llm_request.messages`）后重启会话
- **THEN** 对应的投递标记被判为陈旧并忽略，通知不重复出现；用户历史中的该通知只出现一次

### Requirement: 工具集声明与默认收紧

子运行的工具集 SHALL 来自定义的 `tools` 白名单，闭集合 SHALL 为 9 件 vault 操作工具（`vault_read` /
`vault_search` / `vault_list` / `vault_patch` / `vault_create` / `vault_move` / `vault_delete` / `skill_load` /
`cli_run`）。`tools` 缺省时 SHALL 为只读三件 `vault_read` / `vault_search` / `skill_load`；`vault_list` 是
只读工具、**可由定义显式声明授予**（缺省集不变，仍为只读三件；声明的子运行因此能列目录）；写类
工具与 `cli_run` MUST 由定义显式声明后才可见。未声明的工具 MUST NOT 出现在子运行的工具定义里。
**缺省收紧只是缺省值，不是能力上限**：`tools` SHALL 接受上述 9 件工具的任意子集（含写类与
`cli_run`），声明后的可见性不受额外限制。工具集里 MUST NOT 包含 `web_search` / `web_fetch`；交互主会话
新增这两件 Web 工具 MUST NOT 被解释为子运行同步扩权。子运行需要特殊站点或非 HTML 内容时，仍只能经
`cli_run` 调用外部 CLI，并受「权限判定流程」、沙箱级别与批准闸约束。

工具是否可见（白名单）与是否放行（「权限判定流程」）SHALL 是两道独立的闸：白名单只决定子运行的工具定义，
放行仍走「权限判定流程」，MUST NOT 因「子 agent」而放松或额外收紧当前 vault 的档位与沙箱级别。
执行层 SHALL 对白名单做二次校验：白名单外的调用 MUST NOT 执行，回送 `tool_not_allowed`。

#### Scenario: 缺省只读

- **WHEN** 定义未写 `tools`
- **THEN** 子运行请求里的工具定义恰为 `vault_read` / `vault_search` / `skill_load`；写类与 `cli_run`
  对子模型不可见

#### Scenario: 显式声明写工具

- **WHEN** 定义声明 `tools: [vault_patch]`，且当前 vault 档位为 `review`（`vault_patch` 直接放行）
- **THEN** 子运行可调用 `vault_patch`，写入仍经既有工具语义与「权限判定流程」，MUST NOT 出现第二套写入通道

#### Scenario: 模型幻觉未声明工具

- **WHEN** 子运行模型发起一个不在白名单内的工具调用
- **THEN** 执行层拒绝并回送 `tool_not_allowed`，不执行该工具

#### Scenario: 主会话 Web 工具不扩权到子运行

- **WHEN** 交互主会话已注册 `web_search` / `web_fetch`，子运行定义声明 `tools: [web_search]` 或模型
  直接幻觉出 Web 工具调用
- **THEN** 该定义按闭集合外工具处理；幻觉调用回送 `tool_not_allowed`，子运行的 9 件 vault 工具边界不变

### Requirement: 三重失控闸与部分结果收敛

每一运行段 SHALL 同时受三重闸约束：轮次（LLM 往返数）、token（本段累计 `input + output`）、
wall-clock 时间。三项的预算 SHALL 来自定义字段；定义未写时取 `[harness.subagents]` 的缺省值；定义
值超过配置上限时 SHALL 夹取到上限并产 warning。闸 SHALL 在每次 LLM 往返之前与每个工具调用之前检查；
token 闸另在每次往返之后按本次 usage 复查。

任一触顶 SHALL 停止发起新的往返与工具调用，并用已有产出构造部分结果（`status=partial` +
`stopped_by` + `resumable=true`）。触顶收敛 MUST NOT 追加一次「请总结」的模型调用。子运行 LLM 报错
时：已有助手文本 SHALL 返回 `partial` + `stopped_by=error`；没有任何产出 SHALL 返回 `failed` +
错误码。机制 MUST NOT 自动重试。

时间闸 MUST NOT 中途打断已在执行的工具调用（`cli_run` 自带 60 秒上限即其最坏粒度）。时间闸 SHALL
按**运行时长**累计，等待用户批准的时间 MUST NOT 计入（等人的延迟不是模型的失控方向）；因此实际
wall-clock 上界为「运行时长预算 + 等待批准时长 + 单次工具最长耗时」。父回合的停止请求 SHALL 在下一
检查点生效：子运行收敛为中止，父循环走既有停止路径；子运行 MUST NOT 让父回合无限挂起。

provider 返回配额耗尽 / 限流 SHALL 视为该段的收敛原因而非内部产出：`status=partial` +
`stopped_by=quota`（无任何产出时 `failed`），MUST NOT 自动重试、MUST NOT 自动更换模型。兄弟 run
SHALL 不受影响、继续各自的运行。

#### Scenario: token 闸触顶

- **WHEN** 本段累计 token 达到 `max_tokens`
- **THEN** 当前往返结束后不再发起新往返，返回 `status=partial`、`stopped_by=tokens`；不产生额外
  模型请求

#### Scenario: 轮次闸触顶

- **WHEN** 本段已发起的 LLM 往返数达到 `max_turns`
- **THEN** 停止发起新往返并返回部分结果，`stopped_by=rounds`

#### Scenario: 时间闸在工具调用前生效

- **WHEN** 截止时刻已到、下一个工具调用尚未开始
- **THEN** 不执行该工具调用，返回部分结果，`stopped_by=time`

#### Scenario: 已在执行的工具调用跑完

- **WHEN** 时间闸到期时一个工具调用仍在执行（如 `cli_run` 的长命令）
- **THEN** 该调用按自身超时上限跑完，其后不再发起新往返；实际耗时上界为截止时刻加单次工具最长耗时，
  不视为闸失效

#### Scenario: API 中断但有部分输出

- **WHEN** 子运行模型请求报错，且子会话里已有非空助手文本
- **THEN** 返回 `status=partial`、`stopped_by=error` 与已有文本；MUST NOT 丢弃部分工作

#### Scenario: 用户停止父回合

- **WHEN** 子运行期间用户停止父回合
- **THEN** 子运行在下一检查点终止、不再发起请求；父循环走既有停止路径，面板不出现子运行过程消息

### Requirement: 中断恢复（resume）

`task` SHALL 支持 `resume` 参数，在同一子代理会话上继续工作。resume 时 `agent` MUST 与保留 run 的
定义名一致（否则回送 `agent_mismatch`），`prompt` SHALL 作为新的 user 消息追加，子会话 SHALL 保留
完整历史（消息、工具结果、思考回放）。resume 的模型解析序 SHALL 为：调用参数 > 该 run 上次使用的
模型 > 定义；预算 SHALL 是独立的新一段（来自定义、夹取配置上限），token 计数按段清零。

子会话 SHALL 在内存中按 run id 保留，每父会话上限 4 个、按最久未用淘汰；**运行中的 run MUST NOT
被淘汰**，淘汰只作用于已收敛的 run。保留范围 SHALL 限于父会话生命周期，跨应用重启 MUST NOT 恢复。
对已淘汰、已失败（`failed`）、已中止（`aborted`）或跨重启的 run 调用 resume SHALL 回送
`run_not_resumable`；对仍在运行的 run（后台未收敛）调用 resume SHALL 回送 `run_busy`。后台 run 收敛
后与前台 run 适用同一保留与 resume 规则。resume MUST NOT 让子运行出现在会话列表、MUST NOT 把它变成
可恢复会话。

#### Scenario: 触顶后续跑

- **WHEN** 一次 `task` 返回 `status=partial` 且 `resumable=true`，父 agent 以同一 `run_id` 调用
  `task(resume=…)`
- **THEN** 子会话从保留历史继续，结果 `segment` 递增、审计流水追加同一文件；子运行可再次触顶或完成

#### Scenario: 保留上限淘汰

- **WHEN** 同一父会话已有 4 个保留 run，第 5 个 run 淘汰最久未用者后对后者 resume
- **THEN** 回送 `run_not_resumable`，消息说明保留上限；不启动子运行

#### Scenario: 重启后不可续跑

- **WHEN** 应用重启后对上一次会话的 run 调用 resume
- **THEN** 回送 `run_not_resumable`

#### Scenario: 定义不匹配

- **WHEN** `resume` 指向一个由 `agent=research` 创建的 run，但本次传 `agent=reviewer`
- **THEN** 回送 `agent_mismatch`，不继续该子会话

#### Scenario: 运行中的 run 不可续跑

- **WHEN** 一个后台 run 仍在运行时对它调用 `task(resume=run_id)`
- **THEN** 回送 `run_busy`，不并发写同一子会话；等它收敛后再 resume 可以继续

### Requirement: 子运行的批准策略（透传父会话）

子运行 SHALL 继承当前 vault 的档位与沙箱级别，以及同一条权限判定流程，MUST NOT 拥有独立档位或独立沙箱级别。
判定为越界的调用 SHALL 按档位处理：`review` 档交审查模型（审查输入里的用户消息取**父会话**的用户消息，
见「审查模型」条）；`ask` 档、审查超时或出错、以及带 `ask_user: true` 的调用 SHALL 进入批准闸并把请求
透传到父会话：请求 SHALL 携带来源（`kind=subrun`、`agent`、`run_id`、
`description`），面板 SHALL 点名是哪个子代理在请求批准。批准后该次调用 SHALL 执行；拒绝（可附原因）
SHALL 回送子模型 `approval_denied`、不执行该调用、计入 `denied_calls`，且子运行 SHALL 继续——MUST NOT
因一次拒绝终止整个运行。

人对越界动作的批准 SHALL 只对那一次调用有效，MUST NOT 被缓存、MUST NOT 沉淀为规则；子运行 MUST NOT
拥有独立的批准缓存或独立的规则来源（会话级「本会话不再问」已退役）。多个子运行同时等待批准时，待批请求
SHALL 并存并按 ask 时间排序，一个未决请求 MUST NOT 阻塞其它 run 的其它工作。停止回合 SHALL 收回全部
待决请求（含子运行挂起的），等待方如实记「已停止」而非「被拒绝」。

路径策略（deny）、必审命令规则与 vault 内写重定向 MUST 照常生效并先于批准闸，MUST NOT 因透传而放松。
定义文件 MUST NOT 携带档位或沙箱级别字段来改变 vault 的选定值（本版本不采纳 `permissionMode`）；子运行
MUST NOT 自动批准。

#### Scenario: 需批准的删除透传并批准

- **WHEN** 定义声明 `vault_delete` 且当前 vault 档位为 `ask`（该档的越界动作一律先问人），子运行调用它
- **THEN** 父会话出现批准卡且带 `source.agent` / `source.run_id`；批准后文件按既有语义删除

#### Scenario: 拒绝只废掉这一次调用

- **WHEN** 同上场景中用户拒绝并附原因
- **THEN** 回送子模型 `approval_denied` 与原因，文件系统不变，`denied_calls=1`；子运行继续运行并可
  在后续轮次继续使用其它工具，最终仍可 `completed`

#### Scenario: 会话记忆跨父与子生效

- **WHEN** 用户在子运行的批准卡上批准一次
- **THEN** 该批准只对那一次调用有效；父会话与其它子运行的同类越界调用 SHALL 仍按档位重新判定 /
  重新审批，MUST NOT 被会话级记忆或规则沉淀免问（`review` 档交审查模型、`ask` 档再进批准闸）

#### Scenario: 多个待批并存

- **WHEN** 两个并行子运行各自触发一个 ask 级调用
- **THEN** 两张卡同时存在并按 ask 时间排序；先决定一张不影响另一张的呈现与等待

#### Scenario: deny 规则照常生效

- **WHEN** 用户配置的 deny 规则命中子运行的一次调用
- **THEN** 调用被拒并回送命中规则原文（与交互会话同文案），不进入任何批准等待

### Requirement: 子运行上下文装配与隔离

子运行的 system 上下文 SHALL 由三部分组成：定义的 Markdown 正文（非空时替换固定身份段；为空时只用
固定身份段）、固定的「委托运行约束」段（只做被交代的任务、不与用户交互、不能再次委派；需要用户
决定的调用由批准闸透传给用户，不能自行假设答案；结束时直接给出摘要）、以及既有装配的三层 AGENTS.md
与 Skill 索引。任务内容 MUST 只作为一条 user 消息进入，MUST NOT 写入 system 段。

子运行的输入历史 SHALL 从空开始（resume 除外），MUST NOT 继承父会话的任何消息；父会话的 LLM 上下文
MUST NOT 包含子运行的文本、思考或工具调用过程，只包含 `task` 工具结果与后台完成通知。子运行的过程
SHALL 只进入 transcript `task` 行的展开详情与诊断事件——**用户可见，但不进上下文**。子运行 MUST NOT
注入编辑器上下文；所需路径 SHALL 由 `prompt` 给出。定义正文 MUST NOT 进入主会话上下文。

#### Scenario: 父历史不进入子运行

- **WHEN** 父会话已有若干轮对话后调用 `task`
- **THEN** 子运行的请求历史只含本次任务的 user 消息；不含父会话的任何既有消息

#### Scenario: 正文替换身份段、AGENTS 保留

- **WHEN** 定义正文非空，vault 根有 AGENTS.md
- **THEN** 子运行 system 含定义正文对应的身份内容与 AGENTS.md 内容；固定身份段被正文替换；
  委托约束段仍在场

#### Scenario: 过程不进主对话

- **WHEN** 子运行执行多轮工具调用
- **THEN** 父会话 transcript 只出现 `task` 工具行的进行中与终态（agent + description + 摘要）；子运行
  的步骤与工具行只在 transcript `task` 行的展开详情里，MUST NOT 出现在 transcript 正文，MUST NOT
  进入父会话的 LLM 历史

### Requirement: 子运行用量按模型分桶记账与可重算

子运行的 usage SHALL **按模型分桶**记账，MUST NOT 折叠进父会话的单一累计读数。每一运行段结束（任何
终态，含失败与中止）时，系统 SHALL 把该段 usage（`input` / `cached` / `cache_write` / `output` /
往返样本数 / 段数）累加到父会话读数面「子运行用量表」中**该段实际使用模型**的桶里，MUST NOT 只落在
审计流水里，MUST NOT 记到别的模型的桶里。

父会话的 `ctx%` 与 cache% SHALL 只由父会话自己的往返计算，MUST NOT 掺入子运行数字（跨模型混算的
百分比没有解释力）；该口径 SHALL 在配置文档中写明。**配额口径不分桶**：所有桶都计入同一 provider
配额，分桶只影响读数与呈现。

父会话的 wire 留存 SHALL 每段落一条 `subrun` sidecar 记录（run id、segment、agent、模型、终态、
usage、审计文件指针）；「从历史恢复以留存重算读数」的既有口径不变，重算输入 SHALL 包含该类记录并按
模型归桶累加，live 分桶表与恢复重算的分桶表 MUST 逐字段相等（求和与记录顺序无关，并行的完成顺序
MUST NOT 改变读数）。子运行内部的压缩调用 SHALL 计入该段 token 预算，但 MUST NOT 进入任何模型的桶
（沿用「压缩是内部汇总调用，不计入会话读数」的既有口径）。

#### Scenario: 按模型分桶

- **WHEN** 同一会话里两个子运行分别使用模型 A 与模型 B（同一模型的 run 可多段）
- **THEN** 子运行用量表出现 A / B 两个桶，各自累加自己的 input / output / 样本数；父会话的 `ctx%`
  与 cache% 不变（只反映父会话自己的往返）

#### Scenario: 恢复与 live 读数一致

- **WHEN** 完成一次含子运行（含 partial、resume、并行）的回合后关闭并恢复该会话
- **THEN** 由留存重算的分桶表与 live 分桶表逐字段相等（`subrun` sidecar 是重算输入之一）

#### Scenario: 失败与中止也记账

- **WHEN** 子运行以失败或被用户停止告终
- **THEN** 已发生的 usage 照常进入该模型的桶，并落 `subrun` sidecar（终态如实记录）

### Requirement: 子运行留存与诊断

子运行的审计流水 SHALL 落 `<config_dir>/harness/subruns/<vault 稳定 id>/<run_id>.jsonl`，同一 run 的
多个 segment 追加同一文件，与会话留存同 wire 形态、append-only；MUST NOT 写入
`<config_dir>/harness/sessions/`、MUST NOT 写入 vault。子运行 MUST NOT 出现在会话列举 / 恢复 / 删除
三条链路里，MUST NOT 作为可恢复会话存在。审计写失败 MUST NOT 阻断运行，但 SHALL 在完成事件里带出
失败标记。

系统 SHALL 产出七个诊断事件：`subagent_started`、`subagent_progress`、`subagent_step`、
`subagent_finished`、`subagent_notified`、`subagent_rejected`、`subagent_catalog_large`；完成事件 SHALL
带 run id、segment、agent、终态、触顶原因、轮次、模型、三项 token 读数、被拒调用数、耗时、摘要字符数
与审计路径。`subagent_notified` SHALL 带 `wake` / `wake_batch` / `chain_index`（取值与语义见「后台完成
的通知投递与自动唤醒」）。`subagent_progress` / `subagent_step` 是可见面事件，SHALL 节流产出、只带
读数与人话化参数摘要。事件 MUST NOT 含任务 prompt 内容、文件内容与 vault 绝对路径。

#### Scenario: 审计可定位

- **WHEN** 一次子运行（含 resume）结束
- **THEN** `subagent_finished` 事件带审计文件路径，该文件可按 run id 读到本次运行全部段的请求与响应

#### Scenario: 不进会话列表

- **WHEN** 完成一次子运行后打开会话历史列表
- **THEN** 列表里没有该子运行；`sessions/` 目录下不新增子运行文件

#### Scenario: 写失败不阻断

- **WHEN** 审计流水写入失败（如磁盘满）
- **THEN** 子运行照常返回结果，完成事件带 `audit_error`，MUST NOT 中断父回合

### Requirement: 子运行的模型选择

模型解析序 SHALL 为：调用参数 `model` > 定义 `model` > `inherit`（当前 provider 的会话模型）；
resume 时调用参数 > 该 run 上次使用的模型 > 定义。调用参数里的模型 id 不在当前 provider `models`
清单时 SHALL 整次委派被拒并回送 `model_not_configured` 与可用清单；定义里的模型 id 非法时 SHALL
保留定义、回落 `inherit` 并产 warning。系统 MUST NOT 读取环境变量层的模型覆盖。思考档位 SHALL 继承
父会话，本版本 MUST NOT 作为定义字段或调用参数开放。

#### Scenario: 定义模型生效

- **WHEN** 定义写 `model: <provider 清单内 id>` 且调用未传 `model`
- **THEN** 子运行请求使用该模型，审计与完成事件如实体现在场

#### Scenario: 调用覆盖优先

- **WHEN** 定义写模型 A，调用传模型 B（均在清单内）
- **THEN** 子运行使用 B；resume 时如未再传，仍使用 B

#### Scenario: 调用级非法模型被拒

- **WHEN** 调用 `model` 传一个不在清单里的 id
- **THEN** 委派被拒、回送 `model_not_configured` 与可用清单；不启动子运行、不消耗 token

### Requirement: 子运行配置节

`config.json` SHALL 支持 `[harness.subagents]` 节：`enabled`（bool，缺省 **true**）、`max_turns`
（缺省 20）、`max_tokens`（缺省 200000）、`timeout_secs`（缺省 300）、`max_subruns_per_turn`
（缺省 8）、`max_concurrent`（缺省 4，合法域 1–16，会话级同时运行的子运行数上限，前台与后台合计）。
`max_turns` / `max_tokens` / `timeout_secs` 同时是定义缺省值与定义值的上限：定义未写时取配置值，
定义值超过配置值时夹取到配置值并产 warning。`enabled = false` 是全局 kill switch：`task` MUST NOT
注册、任务面板任务区 MUST NOT 出现，定义文件与内建 `explore` SHALL 原样保留（重新启用即恢复）。校验
SHALL 沿用既有模板：类型不符整节回落 + 人话 warning；数值越界夹取到合法域 + warning，MUST NOT 因此
丢弃整节或让应用启动失败。

`enabled=false` 时 `task` MUST NOT 注册进工具定义（模型看不见），对该工具的调用 SHALL 回送
`disabled` 且不启动子运行。内建 `explore` 恒存在于清单中，因此「有生效定义」在 `enabled=true` 时恒
成立（用户可以用同名自定义定义覆盖内建）。`max_subruns_per_turn` SHALL 按父回合计数并拒绝超出的
委派段（`subrun_limit`），只计实际进入执行的段（前台 + 后台），MUST NOT 静默跳过。`max_concurrent`
SHALL 限制会话级同时运行的 run 数；超出时后台委派回 `concurrency_limit`，前台委派等待许可。

自动唤醒的链上限（`AUTO_WAKE_CHAIN_MAX = 5`）与合并窗口（`AUTO_WAKE_COALESCE_MS = 2000`）MUST NOT
是本节的配置键，SHALL 由代码常量表达（安全绳不是策略旋钮，见 harness-subagents「后台完成的通知投递
与自动唤醒」）。配置文档 SHALL 写明无人注视下的消耗上界（链上限 × 单回合委派上限 × 单 run token
预算 + 自动回合自身往返）。

#### Scenario: 非法值夹取

- **WHEN** `timeout_secs` 配为 `0` 或超出合法域
- **THEN** 取合法边界值并产生一条人话 warning，其余键照常生效

#### Scenario: 定义值被配置上限夹取

- **WHEN** 定义写 `max_tokens: 900000`，配置 `max_tokens: 200000`
- **THEN** 子运行按 200000 执行，并产出一条夹取 warning

#### Scenario: 关停后工具不注册

- **WHEN** `[harness.subagents].enabled = false` 后重启应用
- **THEN** 请求里的工具定义不含 `task`、任务面板任务区不出现；若模型仍发起该调用，回送 `disabled`
  且不启动子运行；定义文件与内建 `explore` 仍在盘上 / 内存里

#### Scenario: 单回合委派次数上限

- **WHEN** `max_subruns_per_turn = 1` 且同一条助手消息含两个 `task` 调用
- **THEN** 第一个正常执行，第二个被拒并回送 `subrun_limit`，`subagent_rejected` 记录原因

#### Scenario: 并发上限

- **WHEN** `max_concurrent = 1`，一个 run 在跑时再发起 `background=true` 的委派
- **THEN** 回送 `concurrency_limit`，第二个 run 不启动、不排队；运行中的 run 不受影响

### Requirement: 委派的触发时机（`task` 工具描述）

`task` 工具的描述 SHALL 由三段组成，顺序固定：**能力说明**（沿用现行文本：子代理有独立上下文、
只把摘要返回、不能再次委派、需要批准的调用会弹给用户；语义 MUST NOT 变更）→ **委派策略段** →
**生效定义清单**。
策略段 SHALL 是代码中的单一常量文本（一个居所），MUST NOT 由配置、定义文件、环境或用户输入拼接；
清单的格式与来源沿用「子代理定义文件」条（每行一个定义），本 requirement 不另定义清单形状。

委派成立的**必要条件只有一个**：清单里存在 `description` 与所需能力都匹配的定义（专用定义或
`general`）——针对**整件事**，或针对能从它**独立拆出的子任务**。任务形状（跨多份文件、
材料多、只需要一份压缩结论）SHALL 只是判据三的**收益信号**，MUST NOT 被写成委派的门槛：**简单
任务也可以派**。整件事与拆出的子任务都不匹配时，模型 SHALL 自己做，MUST NOT 把能力不匹配的整件
事硬塞给子代理（只读的 `explore` MUST NOT 承接需要写文件或执行命令的整件事）。

允许且 SHALL 允许**只委派匹配的子任务**：整件事里若有一段能力与描述都对得上、且本身是独立可交付
单元（只用子代理已声明的工具即可完成），策略段 SHALL 允许只把该子任务交给子代理、其余由主会话
完成，MUST NOT 要求把整件事一并委派。子任务的**体量 MUST NOT 成为允许委派的条件**——省上下文、
并行、专用模型、隔离过程材料都是判据三里的收益信号，由模型按总成本判断是否值得拆。这属分工，
不属兜底——兜底指用能力不匹配的子代理硬扛整件事。

策略段 SHALL 至少表达四条判据，四条判据的**固定标签**逐字为「匹配就委派」「无匹配就自己做」
「按总成本权衡」「独立才并行」，另有**固定锚点句「简单任务也可以派」**（两者都是跨制品的逐字
锚点，MUST NOT 改写成同义说法；改它们须同批改 spec、单测断言与文档抄录）：

1. **匹配就委派**：策略段 SHALL 指示模型——**按顺序选人**：清单里有 `description` 与能力都对得上的
   **专用**定义就派它（匹配哪个派哪个，不必等用户点名）；没有专用、但清单里有 `general` 且任务在
   它的能力范围内，派 `general`——专用优先、`general` 是次选而非默认选择；**多文件调研 SHALL 在
   第一步就调用 `task` 交给对得上的子代理**——策略段的逐字措辞为「多文件调研第一步就调用 task
   交给对得上的子代理，不要先做 vault_list / vault_read」，MUST NOT 先自行 `vault_list` /
   `vault_read` 把材料全读一遍再决定；
2. **无匹配就自己做**：策略段 SHALL 指示模型——整件事、以及能从它独立拆出的子任务，在清单里既没有
   匹配的专用定义、也不适合交给 `general` 时，自己做，MUST NOT 调用 `task`，MUST NOT 拿能力不够的
   子代理硬扛；若能拆出匹配且独立可交付的子任务，SHALL 允许只派那一段、其余自己做；
3. **按总成本权衡**：策略段 SHALL 指示模型——委派有固定开销（另起上下文、多一轮摘要），也有收益
   （省下主会话上下文、可并行、可用专用模型、把大量过程材料关在子运行里；跨多份文件反复比对或
   材料多而只需要一份压缩结论时收益通常更大）；是否值得由模型按**总成本**判断。策略段 SHALL 明确
   **简单任务也可以派**（只要上述收益超过开销），MUST NOT 把「简单任务不委派」写成义务或禁令，
   MUST NOT 把材料量 / 文件数写成委派的门槛；
4. **独立才并行**：策略段 SHALL 指示模型——互不依赖的多份调研**可以**在同一条消息里发起多个
   `task` 调用；后一步依赖前一步结果的不并行，同一件事不重复委派。这条是**许可**不是义务：
   策略段 MUST NOT 把它表述为「必须并行 / 总是并行」，MUST NOT 据此把可独立完成的任务推向委派。

**机制层的硬约束只有四类**：权限（批准 / 拒绝）、预算（轮次 / token / 时间三闸与会话级并发、
每回合委派数上限）、深度（子运行无 `task`）、能力（工具白名单）。**委派时机不在硬约束之内**：
机制 MUST NOT 以任务大小、形状或内容为由拒绝或强制一次委派；「简单任务不值得派」是可被模型推翻的
策略判断，MUST NOT 被实现成机制闸。

机制侧 SHALL NOT 提供任何**自动改派 / 自动兜底**路径：子运行只能由模型显式调用 `task` 发起；
`agent` 不存在时沿用 `agent_not_found`（回错误与可用名字清单、不启动子运行），系统 MUST NOT 自行
替换成 `explore` 或任何其它定义，MUST NOT 依据任务内容替模型挑选定义、MUST NOT 在能力不匹配时
降级执行。

策略段 SHALL 被表述为**给模型的判断指引**，系统 MUST NOT 解析它、MUST NOT 据它建立任务类型枚举
或路由表：机制对任务内容的处理口径不变（见「委托运行（`task` 工具）」条的「MUST NOT 解析 prompt」）。
策略段 MUST NOT 鼓励无条件委派，也 MUST NOT 把委派表述为默认动作。

通用提示词（identity / 工作区段 / AGENTS.md 装配）MUST NOT 承载委派策略——策略只有一个居所，
即 `task` 工具描述；是否把指引同时写进通用提示词属独立裁决，本 requirement MUST NOT 被实现为
「两处各写一份」。

#### Scenario: 三段顺序固定且策略段只出现一次

- **WHEN** 装载出任意数量的生效定义（含只有内建 `explore` 的情形）
- **THEN** `task` 工具描述以能力说明开头、策略段居中、清单在后；策略段恰出现一次；清单仍逐定义
  一行、内容不受策略段影响

#### Scenario: 四条判据的固定标签在描述里在场

- **WHEN** 读取 `task` 工具定义
- **THEN** 描述含「匹配就委派」「无匹配就自己做」「按总成本权衡」「独立才并行」四个固定标签与
  各自判据，缺任一即不满足本 requirement；「匹配就委派」判据含「专用优先、`general` 次选」的条件
  分支；「按总成本权衡」判据含「总成本」与「简单任务也可以派」的许可措辞，且**不含**「简单任务
  一律不派」这类禁令；且描述里没有把「独立才并行」写成「必须并行」这类义务措辞

#### Scenario: 机制不硬约束委派时机

- **WHEN** 模型对一个只有单文件、一两步就能完成的简单任务调用 `task`（已暴露、能力与预算都允许）
- **THEN** 机制照常启动子运行并回送结果，MUST NOT 以「任务太简单」为由拒绝；机制能拒绝的只有
  权限、预算、深度、能力四类，各自的既有拒绝路径不受影响

#### Scenario: 无匹配不自动改派

- **WHEN** 模型调用 `task` 时给了一个清单里不存在的名字，或清单里只有只读的 `explore` 而整件事
  需要写文件 / 执行命令
- **THEN** 系统 MUST NOT 自动把调用改写到 `explore` 或任何其它定义、MUST NOT 以「能力不足」为由
  降级执行、MUST NOT 替模型把整件事拆开；不存在的名字只回 `agent_not_found` 与可用名字清单，
  不启动子运行

#### Scenario: 匹配的子任务可以单独委派

- **WHEN** 整件事含写文件 / 执行命令，但其中一段（如多份笔记的只读对照）与 `explore` 的
  `description` 与工具集匹配，且本身是独立可交付的子任务
- **THEN** 模型可以只委派该子任务（子运行的工具集为 `explore` 声明的白名单），整件事的其余部分由
  主会话完成；这不算兜底，系统 MUST NOT 因为「整件事不完全匹配」而拒绝这次子任务委派

#### Scenario: 通用提示词不含委派策略

- **WHEN** 检查装配后的 system prompt（identity / 工作区段 / AGENTS.md 装配）与工具定义
- **THEN** 委派策略措辞只出现在 `task` 工具描述里，system prompt 的任何一段都不含它

#### Scenario: 关停时策略随工具一起退场

- **WHEN** `[harness.subagents].enabled = false`
- **THEN** `task` 不在工具定义里，策略段与清单都不出现在任何请求中；定义文件与内建 `explore`
  仍保留在磁盘 / 装载结果里（照「子运行配置节」条）

### Requirement: 子运行启动事件的段号幂等

子运行的 `subagent_started` SHALL 按 `(run_id, segment)` 判重：只有段号**大于**该 run 已在视图中的段数时，事件才构成 resume 新段。

- 段号不大于现有段数的 `subagent_started`（同段重复投递 / 旧段重放）MUST NOT 改变行状态：MUST NOT 把已收尾的 run 复活为运行中，MUST NOT 增加 `segments`，MUST NOT 清空读数、上一段的触顶原因、摘要或该段的待批关联。
- 合法新段 SHALL 沿用既有 resume 口径：同一 `run_id` 合并为同一任务身份，`segments` 取「现有段数 + 1」与事件段号的大者，`rounds` / `steps` / 用量跨段累计，上一段读数进段基线，上一段的待批关联失效。
- 首见即段 N（更早段的事件在前端缺失）时，行 SHALL 以事件段号建档（`segments = N`），MUST NOT 谎报为 1 段。
- 判重 SHALL 只有一处实现并落在事件归约层（`reduceSubruns`）；事件接线层 MUST NOT 另写一份段号判据。同一段号口径 SHALL 与快照合并的陈旧快照防线一致（段号不增 = 旧回包），两条入口对「新段 / 旧段」的结论 MUST NOT 分叉。

#### Scenario: 已收尾的 run 收到同段重复的 started

- **WHEN** 同一 `run_id` 的段 1 已收尾（`done`、`segments = 1`），随后又收到段 1 的 `subagent_started`
- **THEN** 行仍为 `done`、`segments` 仍为 1，轮次 / 用量 / 摘要原样保留

#### Scenario: 旧段重放不打断在跑的新段

- **WHEN** 一个 run 正在段 2 运行，收到段 1 的 `subagent_started` 重放
- **THEN** 行仍为运行中、`segments` 仍为 2，读数不变

#### Scenario: 段号更大的 started 才构成 resume

- **WHEN** 段 1 已收尾，随后收到段 2 的 `subagent_started`
- **THEN** 任务区仍只有一行，状态回到运行中、`segments` 为 2，上一段的轮次 / 用量进段基线并保留

### Requirement: 子运行过程与终态事件的段号守卫

子运行的 `subagent_progress` / `subagent_step` / `subagent_finished` SHALL 消费事件自带的
`segment`：段号**小于**该 run 活跃段（`segments`）的事件 MUST 视为旧段重放并原样忽略。

- 旧段 `subagent_progress` / `subagent_step` MUST NOT 改变行状态与读数：轮次 / 工具调用数 /
  最后工具 / 耗时 / 步骤列表保持当前段的值。
- 旧段 `subagent_finished` MUST NOT 把在跑的新段翻成终态，MUST NOT 以新段基线再叠一份旧段读数，
  MUST NOT 覆盖新段的摘要、触顶原因或待批关联。
- 段号等于活跃段的同段事件 SHALL 照旧归约；同段 `subagent_finished` 重复到达 SHALL 幂等
  （写回「段基线 + 本段值」的同值）。
- 段号大于活跃段的乱序事件不在本条丢弃（`started` 尚未到达的形态），保持既有归约行为；按段基线
  重置属另一个议题，需单独立项。
- 段号判定 SHALL 只有一处实现并落在事件归约层（`reduceSubruns`），与 `subagent_started` 的
  `isNewSegment` 共用同一 `run.segments` 口径；事件接线层 MUST NOT 另写一份判据，只按同一判定
  决定收尾副作用（待批收回 / 决策记录清理 / 用量快照刷新）是否执行。

#### Scenario: 旧段 finished 重放不打断在跑的新段

- **WHEN** 一个 run 的段 1 已收尾、段 2 正在运行，收到段 1 的 `subagent_finished` 重放
- **THEN** 行仍为运行中、`segments` 仍为 2，轮次 / 用量 / 摘要保持段 2 的值，MUST NOT 再叠一份
  段 1 读数

#### Scenario: 旧段 progress / step 重放不改变读数

- **WHEN** 段 2 在跑时收到段 1 的 `subagent_progress` 或 `subagent_step`
- **THEN** 轮次 / 工具调用数 / 最后工具 / 步骤列表原样保留

#### Scenario: 当前段事件与重复终态

- **WHEN** 段 1 依次收到 started / progress / step / finished，随后再收到一次段 1 的 finished
- **THEN** 正常序列全部生效、行落 `done`；重复的 finished 幂等，读数与摘要不变

#### Scenario: 合法新段照常 resume 且旧段重放不再累加

- **WHEN** 段 1 收尾后收到段 2 的 started、段 2 的 progress / finished，随后重放段 1 的 finished
- **THEN** 任务区仍只有一行，读数 = 段基线 + 段 2 本段值；旧段 finished 重放不改变读数与摘要

### Requirement: 子运行终态后的迟到过程事件不改写读数

子运行一旦落终态（`subagent_finished` 的 `completed` / `partial` / `failed` / `aborted`），该段的状态与过程读数 SHALL 只由终态事件本身写入。

- **同段**或**未带段号**（旧形态）迟到的 `subagent_progress` / `subagent_step` MUST 原样忽略：MUST NOT 改变行状态、`rounds`、`toolCalls`、`lastTool`、`elapsedMs`、三个 token 读数与 `steps` 列表；终态行的读数 MUST 与 `subagent_finished` 的汇总一致。
- 段号**大于**该 run 活跃段的终态后过程事件（`started` 尚未到达的乱序）SHALL 保持既有归约行为，MUST NOT 被终态冻结丢弃——「更大段」的归约语义是本 change 的 non-goal，需另立项变更。
- 进行中的 run（`running` / `waiting`，含等待批准）SHALL 照常消费 progress / step——终态守卫 MUST NOT 误杀在跑段，等待批准不得被视为终态。
- 旧段事件仍由段号守卫先丢弃；两条守卫互相独立（「是否当前段」与「是否终态 + 同段 / 无段号」），任一条命中都必须原样返回。
- 终态判定 SHALL 复用 `isLiveSubrun`（与批准关联「已收尾不翻回等待」同一判定），MUST NOT 另写一份终态集合。

#### Scenario: 终态后迟到的 progress

- **WHEN** 一段以 `failed` 收尾（rounds 2、用时 4200ms、token 读数已定稿）后，又收到同段的 `subagent_progress`（rounds 5、用时 9000ms）
- **THEN** 行仍为 `failed`，rounds / toolCalls / 用时 / token 读数与 steps 保持 finished 汇总值

#### Scenario: 终态后迟到的 step

- **WHEN** 一段收尾后又收到同段的 `subagent_step`
- **THEN** 步骤列表与最后工具保持不变，MUST NOT 追加步骤

#### Scenario: 终态后更大段事件保持既有归约

- **WHEN** 段 1 已收尾、段 2 的 `started` 尚未到达时，收到段号更大的 `subagent_progress` / `subagent_step`
- **THEN** 事件不被终态冻结丢弃：rounds / toolCalls / elapsedMs 或 steps 按既有 base 归约更新，行状态仍为终态

#### Scenario: 等待批准不是终态

- **WHEN** 行处于等待批准（`waiting`）时收到同段的 progress / step
- **THEN** rounds / toolCalls / 步骤照常更新，状态仍为等待批准

### Requirement: 任务面板与子代理可见面

系统 SHALL 把调度状态收拢为 composer 正上方**唯一、常驻的进展条**（计划清单 + 子任务两段），对话流里的 `task` 行只作只读指针。主对象仍是一次交办（description + agent + 状态 + 结果 + 代价 + 可介入动作），MUST NOT 把运行时记账字段（`rounds`、`segment`、`tool_calls`）当作行内主读数：

- 进展条 SHALL 在本轮正在跑且有计划、存在 live run、存在待批 run、或存在未确认失败的后台终态时出现；以上皆无时 MUST NOT 出现（本轮在跑但既无计划也无子任务时进展条只会复述阶段行，不出现）。折叠态单行：当前计划项的进行时文案（`active_form`）、`n/m`、子任务数、待批数；无计划时退回「相位 + 子任务计数」。待批或未确认失败 SHALL 令整行变色并在新出现时自动展开一次，之后用户可手动折叠，后续渲染 MUST NOT 把它重新顶开。
- 展开态 SHALL 含计划清单（完成 / 进行中 / 待做三态图标）与子任务段；最大高度不超过 pane 的 40%，内部滚动，composer 始终可见。子任务行 SHALL 为「图标 + 一句话 + 一个读数（状态词 · 用时）」，点开显示最近 4 步、摘要、被拒调用（`denied_calls`）与「停止」；agent、模型名与用量收进行详情末尾。折叠态 `n/m` 的 n 是已完成项数；标题行整行可点，展开指示符用 ▸（折叠）/ ▾（展开）。
- 「停止」与批准卡 MUST 只出现在进展条的子任务详情里（行上不放）；对话流里在跑的 `task` 行 MUST 只是只读指针（task + description + 「委派给 X · 详情见进展」），MUST NOT 带状态词、用时与停止，点击展开并聚焦进展条对应行；run 收敛后同一行就地翻终态（状态词、用时、可展开摘要与用量），MUST NOT 另起一行或重建行身份。本条取代原「单个前台 run 只住在对话流」口径。
- 运行中的 `task` 行 MUST NOT 被工具块折叠隐藏：工具块内 ≥2 行时折叠其余行，运行中的 `task` 行保持可见。
- 进展条子任务行里 description 是唯一可截断字段，状态词与「停止」MUST NOT 被截断或换成竖排；窄宽下读数优先于 agent 名收缩。
- 等待批准的行 SHALL 自动展开并显示批准卡（点名发起者 agent 与 description），进展条折叠态显示待批数量。拒绝后卡片收敛为终态记录，子运行继续。
- 后台 run 收敛为 partial / failed / stopped 时，进展条 SHALL 保留一行直到用户显式确认（「知道了」），MUST NOT 自动消失；确认后移除，同一 run MUST NOT 再次出现。
- 全部 run 收敛、本轮结束且无待批 / 待确认项时，进展条 MUST NOT 出现；MUST NOT 常驻「本次会话完成数」汇总，MUST NOT 常驻按模型用量表。
- `rounds` MUST NOT 作为进度读数出现在行内或详情；它只在 `stopped_by = rounds` 时作为触顶原因出现。
- `auto_wake.blocked` 非空时，系统 SHALL 在对话流追加一条自动化触顶提示（`chain_limit` 与 `stopped` 两种文案）并提供「继续」入口；该提示 MUST NOT 出现在进展条，MUST NOT 冒充一件交办。
- 会话级子任务用量 SHALL 只经按需入口（会话浮层里的「本会话子任务用量」段）呈现：只有一个模型桶时 SHALL 只显示总量、MUST NOT 出现「按模型」分组；两个及以上桶时才按模型分组。没有用量读数时整段 MUST NOT 出现。
- 切 vault 后，进展条 MUST NOT 残留上一会话的行；切回时仍在跑的 run SHALL 依据父会话快照的 live run 列表重建（含「停止」能力），计划清单依据快照的计划重建；切走期间已收尾的 run MUST NOT 以运行中形态复活。
- 同一 `run_id` 的 resume 段 SHALL 合并为同一任务身份：`segments` 逐段累加，`rounds` / `steps` 跨段累计。
- 后台完成通知 SHALL 只承载索引信息（agent、description、终态与触顶原因、摘要首行），MUST NOT 指向一个已不存在的面板位置。
- `enabled = false` 且无计划时，进展条的子任务段 MUST NOT 出现，`task` 不在工具定义里。

前端 MUST NOT 提供子代理清单区，MUST NOT 提供定义编辑界面。

子运行过程 SHALL 只出现在进展条子任务行详情、transcript `task` 行的展开详情与诊断事件，MUST NOT 出现在父会话 transcript 正文，MUST NOT 进入父会话 LLM 历史。

#### Scenario: 单个前台 run 进进展条且对话流只留指针

- **WHEN** 一个前台 `task` 正在运行，且没有其它在跑 / 待批 / 待确认的 run
- **THEN** 进展条出现并含该子任务行与「停止」；对话流 `task` 行是只读指针（description + 「委派给 research · 详情见进展」，无状态词 / 用时 / 停止），且工具块折叠不隐藏该行

#### Scenario: 并行运行可见

- **WHEN** 两个 `task` 并行运行
- **THEN** 进展条子任务段出现两行，各自显示图标、一句话与一个读数，「停止」只在进展条里出现一次；展开任一可见最近步骤与该 run 的用量

#### Scenario: 待批准自动展开

- **WHEN** 一个子运行触发 ask 级调用
- **THEN** 进展条整行变色并自动展开到该行并显示批准卡（点名 agent 与 description），折叠态显示待批数量

#### Scenario: 后台任务常驻

- **WHEN** 父回合结束而一个后台 run 仍在跑
- **THEN** 进展条仍显示该行（带后台标记）；它收敛为 completed 后行消失，并在 transcript 追加一条自动化通知与终态 `task` 行

#### Scenario: 后台失败保留到用户确认

- **WHEN** 一个后台 run 收敛为 failed / partial / stopped
- **THEN** 进展条保留该行（状态词 + 触顶原因 + 摘要首行 + 「知道了」），直到用户点击「知道了」，行才移除，且同一 run 不再出现

#### Scenario: 空闲不占位

- **WHEN** 本轮已结束，且没有在跑、待批或待确认的 run（包括刚完成一次委派、以及重载恢复后的会话）
- **THEN** 进展条不出现；不出现本次会话完成数汇总，也不出现常驻按模型用量表

#### Scenario: resume 段保持同一身份

- **WHEN** 同一 `run_id` 以 `resume` 起第二段
- **THEN** 进展条仍只有一行；`segments` 为 2，`rounds` / `steps` 为两段累计，详情包含两段摘要与用量；行 MUST NOT 被清空读数或被替换为第二个身份

#### Scenario: 轮次只在触顶时出现

- **WHEN** 一个 run 正常完成（未触顶）
- **THEN** 行与详情都不显示轮次读数；当 `stopped_by = rounds` 时，详情的原因行显示轮次预算与已完成轮数

#### Scenario: 切 vault 不残留、切回可停止

- **WHEN** 一个 run 在 vault A 运行，用户切到 vault B 再切回 A
- **THEN** 切到 B 时进展条不含 A 的行与计划；切回 A 时仍在跑的 run 与计划重建，run 带「停止」；若它在切走期间已收尾，切回后 MUST NOT 显示为运行中

#### Scenario: 触顶提示在对话流

- **WHEN** `auto_wake.blocked` 非空
- **THEN** 对话流出现触顶提示行与「继续」按钮，进展条不出现该提示；点「继续」后提示就地收敛为结果句

#### Scenario: 会话用量按需查看

- **WHEN** 本会话有子运行用量，用户打开会话浮层
- **THEN** 浮层顶部出现「本会话子任务用量」段；只有一个模型桶时只显示一行总量（无模型名分组），两个及以上桶时按模型分行

#### Scenario: 后台通知不指向消失的面板

- **WHEN** 一个后台 run 收尾并上屏完成通知
- **THEN** 通知只含 agent、description、终态（含触顶原因）与摘要首行，不出现「详情见任务面板」；结果与用量从 transcript 的 `task` 行展开

#### Scenario: 历史任务不逐行留在面板

- **WHEN** 一个子运行完成后用户继续对话
- **THEN** 进展条不再列出该 run（不出现完成数汇总），它仍可在 transcript 的 `task` 工具行里点开看步骤、摘要与用量

#### Scenario: 关停后不出现任务区

- **WHEN** `[harness.subagents].enabled = false`
- **THEN** 进展条的子任务段不出现，`task` 不在工具定义里

#### Scenario: 多待批不挤压 composer

- **WHEN** 三个及以上子运行行同时存在（含待批）
- **THEN** 进展条展开态自身滚动（最大高度不超过 pane 的 40%），composer 始终可见

#### Scenario: 窄宽下状态与停止不被挤坏

- **WHEN** harness pane 收窄到最小宽度并存在运行中的子任务行
- **THEN** 状态词完整可见（不截成「运行…」），「停止」单行横排，仅 description 被截断
