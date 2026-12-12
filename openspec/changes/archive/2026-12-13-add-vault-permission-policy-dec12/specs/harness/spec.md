## ADDED Requirements

### Requirement: vault 权限策略文件

每个 vault SHALL 可以在 `<vault>/.lumir/permissions.json` 声明权限策略。本 requirement 定义的字段只有 `deny`：字符串数组，每项是相对 vault 根、以 `/` 分隔的路径或 glob（`*` 匹配段内任意字符，`**` 跨段；以 `/` 结尾或不含通配且指向目录的条目覆盖整个子树）。文件不存在 SHALL 等同于 `deny` 为空。文件存在但 JSON 解析失败、顶层不是对象、含未知键、`deny` 不是字符串数组、或某条模式以 `/` 开头 / 含 `..` 段 / 为空串时，系统 SHALL fail-closed：该 vault MUST NOT 发起新的 harness 回合，面板 SHALL 给出写明文件路径与第一处错误的错误行；文件修正后的下一次发送 SHALL 恢复。系统 SHALL 在每次判定时读取文件的当前内容，人手修改或经「策略变更工具」写入后的下一次工具调用即生效。`deny` 的匹配 SHALL 作用于 canonicalize 之后的 vault 相对路径且大小写不敏感，符号链接按解析后的目标判定；所有判定点 SHALL 经同一个匹配函数，MUST NOT 各自实现匹配。四件 vault 写类工具（`vault_patch` / `vault_create` / `vault_move` / `vault_delete`）以该文件（含其所在目录 `.lumir`、指向它的符号链接）为目标或目的地时 SHALL 返回 `policy_file_protected`，提示改用「策略变更工具」；读取不受限。

#### Scenario: 缺省无 deny

- **WHEN** vault 内不存在 `.lumir/permissions.json`，模型调用 `vault_read` 读取任一 vault 内文件
- **THEN** 读取按既有口径执行，不因策略文件缺失产生错误或告警

#### Scenario: 非法策略 fail-closed

- **WHEN** `.lumir/permissions.json` 含未知键 `deyn`，用户发送一条消息
- **THEN** 该回合不发起，面板错误行写明 `.lumir/permissions.json` 与「未知字段 deyn」；改正文件后再次发送，回合正常发起

#### Scenario: 写工具不能改策略文件

- **WHEN** 模型调用 `vault_patch` 修改 `.lumir/permissions.json`
- **THEN** 调用返回 `policy_file_protected`，文件不变；`vault_read` 读取该文件照常返回内容

### Requirement: deny 路径对 agent 不可见

命中 `deny` 的路径 SHALL 对 agent 不可见，内容 MUST NOT 进入模型上下文：`vault_read`、`vault_patch`（含批准预览）、`vault_move` 的源与 `vault_delete` 命中时 SHALL 返回与目标不存在相同的错误码与文案（`fs_not_found`）；路径的某个前缀命中 `deny` 时（含穿过 `deny` 文件的 `finance/q3.md/x`、穿过 `deny` 区里符号链接的形态）同样 SHALL 返回同一个 `fs_not_found`，MUST NOT 暴露「不是目录」「路径逃逸」这类与不存在不同的错误；`vault_move` 的源与 `vault_delete` 的目标是目录且其子树里有任一条目命中 `deny` 时 SHALL 返回 `policy_denied_path`（不区分是哪一条；否则移走祖先目录即可把受保护内容搬出路径锚定的模式）；`vault_create` 的目标与 `vault_move` 的目的地命中时 SHALL 返回 `policy_denied_path`，且 MUST NOT 区分目标是否已存在；`vault_list` 与 `vault_search` 的结果 MUST NOT 出现命中路径（目录命中时整棵子树不出现）。会话装配时，vault 根 `AGENTS.md` / `AGENTS.local.md` 命中 SHALL 按不存在处理（装配清单记 `exists:false`）；vault skill 根下命中的 skill MUST NOT 进入索引，`skill_load` MUST NOT 读取命中文件，且其路径解析 SHALL 先 canonicalize 再做 skill 根内判定（符号链接指向根外时拒绝）；`<vault>/.lumir/agents/**` 下命中的子代理定义 MUST NOT 进入清单，执行期重读正文前 SHALL 再判一次。图片语义命名的来源文件命中时 SHALL 返回 `skipped` 且不发出模型请求。当前 TAB 文件命中时，编辑器上下文（路径与视口行范围）SHALL 整段不注入，输入区上方 SHALL 显示「当前文件受权限策略保护，未注入」。用户经摘录手势显式附加的内容不受本 requirement 约束。deny 约束的是 agent 的读取，用户在编辑器与文件树里的操作（打开、保存、重命名、删除、新建）不受影响。vault 之外的 user-wide AGENTS、user-wide skill 与配置目录下的子代理定义不在 `deny` 的作用范围内。

#### Scenario: 读取 deny 文件与不存在同形态

- **WHEN** `deny` 含 `finance/`，模型先后调用 `vault_read("finance/q3.md")`（文件存在）与 `vault_read("finance/none.md")`（文件不存在）
- **THEN** 两次调用返回相同的错误码 `fs_not_found` 与同一文案模板；回送模型的内容不含 `q3.md` 的任何正文

#### Scenario: 列表与搜索不出现 deny 路径

- **WHEN** `deny` 含 `finance/`，模型调用 `vault_list("")` 与 `vault_search` 搜一个只在 `finance/q3.md` 里出现的词
- **THEN** 列表里没有 `finance` 目录及其子项；搜索结果为空

#### Scenario: 大小写变体与符号链接

- **WHEN** `deny` 含 `finance/`，模型调用 `vault_read("Finance/Q3.md")`，再调用 `vault_read("link.md")`（`link.md` 是指向 `finance/q3.md` 的符号链接）
- **THEN** 两次调用都返回 `fs_not_found`

#### Scenario: 当前文件受保护时不注入上下文

- **WHEN** 当前 TAB 打开的是 `finance/q3.md`（命中 `deny`），用户在面板发送一条不带引用卡片的消息
- **THEN** 发给模型的消息不含该文件的路径与视口行范围；输入区上方显示「当前文件受权限策略保护，未注入」

#### Scenario: vault 内 AGENTS 被 deny 时按不存在处理

- **WHEN** `deny` 含 `AGENTS.local.md`，发起新会话
- **THEN** 系统上下文不含该文件内容；装配清单的本地层条目 `exists:false`

#### Scenario: 穿过 deny 文件的路径与不存在同形

- **WHEN** `deny` 含 `finance/`，模型分别调用 `vault_read("finance/q3.md/x")`（`q3.md` 是存在的文件）与 `vault_read("finance/none.md/x")`（`none.md` 不存在）
- **THEN** 两次调用返回相同的错误码 `fs_not_found` 与同一文案模板，MUST NOT 出现「不是目录」之类只有真实文件才会有的错误

#### Scenario: 移走 deny 路径的祖先目录被拒

- **WHEN** `deny` 含 `a/finance/`，模型调用 `vault_move("a", "b")`（`a/finance/s.md` 存在）
- **THEN** 调用返回 `policy_denied_path`，文件系统不变；随后 `vault_read("b/finance/s.md")` 返回 `fs_not_found`
- **AND** 子树里没有 deny 条目的目录照常移动；`vault_delete("a")` 同样返回 `policy_denied_path`

### Requirement: 策略变更工具

策略工具 `permissions_update` SHALL 是 agent 改写 vault 权限策略文件的唯一通道。入参 SHALL 含 `add_deny` / `remove_deny`（字符串数组，至少一项非空，模式按「vault 权限策略文件」校验）与必填的 `reason`（模型自述的变更理由，是阅读辅助不是判据）；`remove_deny` 含现行列表里没有的条目时 SHALL 报错，MUST NOT 静默忽略。任何权限模式下，该工具 SHALL 进入人的批准闸，allow 规则、会话内批准缓存 MUST NOT 放行它，用户 deny 规则命中时 SHALL 直接拒绝。批准卡 SHALL 以「修改权限策略」为标题，逐条一行列出变更与其效果（新增 deny 写明当前匹配的文件数，匹配数为 0 时附「当前没有匹配的文件，请确认拼写」；移除 deny 写明移除后将对 agent 可见的文件数），并显示 `reason`；批准卡 MUST NOT 提供「本会话不再问」与「以后都允许」次级动作。采纳后系统 SHALL 以读—改—写加临时文件原子替换写入策略文件；写入前若文件内容已与生成批准卡时不同，SHALL 放弃写入并回送 `policy_changed_concurrently`。拒绝时文件 MUST NOT 改变，理由回送模型。

#### Scenario: 经对话新增 deny

- **WHEN** 用户说「以后不要读 finance 目录」，模型调用 `permissions_update`，`add_deny` 为 `["finance/"]`
- **THEN** 面板出现「修改权限策略」批准卡，写明「新增 deny：finance/」与当前匹配的文件数，且没有「本会话不再问」「以后都允许」；用户采纳后策略文件的 `deny` 含 `finance/`，下一次 `vault_read("finance/q3.md")` 返回 `fs_not_found`

#### Scenario: 完全访问档仍问人

- **WHEN** 权限模式为 `full_access`，且 allow 规则含 `permissions_update`，模型调用 `permissions_update`
- **THEN** 调用仍进入人的批准闸，MUST NOT 自动放行

#### Scenario: 并发修改冲突

- **WHEN** 批准卡挂起期间用户手工编辑了策略文件，随后采纳该卡
- **THEN** 系统不写入，回送 `policy_changed_concurrently`；文件保持用户手工编辑后的内容

## MODIFIED Requirements

### Requirement: 工具循环

对话运行时 SHALL 支持工具循环：模型返回工具调用时，系统执行对应工具并将结果回送，直至模型不再调用工具或达到循环上限（默认 50，`[harness].loop_max` 可调；出厂值 M367 由 8 上调至 50，上界仍为 64）。达到上限 SHALL 终止循环并在面板给出明确提示。运行时 SHALL 维护会话状态于 Rust core，webview 重载 MUST NOT 丢失会话。工具集 SHALL 为 9 件 vault 操作工具：`vault_read`、`vault_search`、`vault_list`、`vault_patch`、`vault_create`、`vault_move`、`vault_delete`、`skill_load`、`cli_run`；另有不操作 vault 的编排工具 `task`、调度工具 `cron_task_create` / `cron_task_list` / `cron_task_remove`、策略工具 `permissions_update`，以及交互主会话的 2 件 Web 阅读工具 `web_search` / `web_fetch`。`task` 属编排工具，是模型按名字委派子代理的入口，其入参与结果契约见 `harness-subagents` capability；子运行的运行上下文 MUST NOT 获得 `task`（派生深度恰好 1 层，实现口径为工具白名单）。3 件调度工具是交互会话注册定时任务的入口，其入参、校验与回执契约见 `cron` capability；它们 SHALL 只在**交互发送路径**注册——无人值守运行（cron 交接的工具白名单只含 9 件 vault 操作工具）与子运行（定义白名单的元素必须是 vault 操作工具）MUST NOT 获得它们。2 件 Web 阅读工具 SHALL 只在 `harness.web_access.enabled=true` 时于交互主会话注册，该键缺省为 `true`，因此默认注册；显式 false 不注册且幻觉调用回送 `tool_unknown`。cron 与子运行 MUST NOT 获得它们，本 change 不扩大既有 9 件白名单或内建 `general`。策略工具 `permissions_update` 是交互会话改写 vault 权限策略文件的唯一 agent 入口，契约见「策略变更工具」；它 SHALL 只在交互发送路径注册，无人值守运行与子运行 MUST NOT 获得它。清单外能力扩张须经 Alex 裁决（ADR 0007；`permissions_update` 的分类以该 ADR 2026-12 的修订为口径；`vault_move` / `vault_delete` 的扩张、`vault_list` 的加入、`task` 与 3 件调度工具的分类均以该 ADR 的修订为口径）。

同一条助手消息里的多个 `task` 调用 SHALL 并行执行，非 `task` 调用 SHALL 维持既有逐个执行口径；
工具结果 SHALL 按原调用顺序回填（并行只影响执行时刻，不改变结果的排列），父请求的 `tool_calls`
顺序 MUST NOT 因完成顺序变化。并行调用的并发上限、事件交错与配额语义见 `harness-subagents`
capability。

#### Scenario: 多轮工具往返

- **WHEN** 模型的回答需要先读文件（返回 `vault_read` 调用）
- **THEN** 系统执行读取、把内容回送模型、继续生成最终回答；面板可见「调用了什么工具」

#### Scenario: 移动与删除工具在册

- **WHEN** 模型调用 `vault_move` 或 `vault_delete`（参数为 vault 相对路径）
- **THEN** 系统执行移动/移入废纸篓并按统一结果信封回送；参数逃逸 vault 根时拒绝且文件系统不变

#### Scenario: 循环上限

- **WHEN** 模型连续调用工具达到 `loop_max`
- **THEN** 循环终止，面板显示达到上限的提示，不产生进一步工具执行

#### Scenario: 编排工具在册

- **WHEN** 交互会话模型发起 `task` 调用
- **THEN** 系统按 `harness-subagents` 的契约启动子运行；子运行的请求里 MUST NOT 出现 `task` 工具

#### Scenario: 同回合并行与按序回填

- **WHEN** 一条助手消息里模型连续发起两个 `task` 调用
- **THEN** 两次子运行并行执行；两条工具结果按调用的原始顺序回填，与各自的完成先后无关

#### Scenario: 调度工具只在交互路径注册

- **WHEN** 同一份配置下分别取交互发送路径、cron 交接的运行路径（工具白名单为 9 件 vault 操作工具）
  与子运行路径的模型工具定义
- **THEN** 只有交互发送路径的请求含 `cron_task_create` / `cron_task_list` / `cron_task_remove`；
  另外两条路径 MUST NOT 含它们（定时运行不能给自己排任务，子代理不能排任务）

#### Scenario: 策略工具只在交互路径注册

- **WHEN** 同一份配置下分别取交互发送路径、cron 交接的运行路径与子运行路径的模型工具定义
- **THEN** 只有交互发送路径的请求含 `permissions_update`；另外两条路径 MUST NOT 含它

#### Scenario: Web 工具只在交互主会话注册

- **WHEN** `harness.web_access.enabled=true` 时分别取交互主会话、cron 交接与子运行的模型工具定义
- **THEN** 只有交互主会话含 `web_search` / `web_fetch`；另外两条路径不含它们，既有 9 件 vault 工具
  白名单与内建 `general` 不因此扩权
- **AND** `harness.web_access.enabled` 缺省为 true 时交互主会话默认注册；显式 false 时三条路径都不含
  这两件工具，幻觉调用回送 `tool_unknown`，不解析 provider 且不产生网络请求

### Requirement: 权限机制

系统 SHALL 实现两层权限规则：allow / deny（不存在 `ask` 规则表——需要「必须问」的语义由危险黑名单与模式默认分层承担），判定顺序 deny > allow > 默认分层。规则语法 SHALL 支持 tool 级与 tool+模式级（如 `cli(tavily *)` 的命令前缀匹配）；匹配语义 SHALL 为：模式以 `*` 结尾时按**主体串前缀**匹配，星号前是空格时（生成规则的标准形态，如 `cli(git push *)`）另 SHALL 命中「去掉该尾随空格后逐字相等」的主体串——无参数的 `git push` 与带参数的 `git push origin main` 同样命中，词边界 MUST NOT 因此放宽（`git pushx` 不命中）。allow 规则 SHALL 既可手写于配置，也可由批准卡沉淀（生成、去重与作用域口径见「权限规则的持久化与治理」），并 SHALL 在权限浮层中逐条可见、可删。权限规则之外，系统 SHALL 提供**三档权限模式**作为默认分层的档位：`read_only` / `vault_write`（默认）/ `full_access`，逐档语义如下——读类工具（`vault_read` / `vault_search` / `vault_list` / `skill_load` / `cron_task_list`）三档均直接放行；`vault_patch` / `vault_create` / `vault_move` 在 `read_only` 档 SHALL 逐个问（Always Ask，2026-10-09 Alex 裁决：该档语义为「读自动放行、一切写逐个问」，模式层 MUST NOT 直接拒绝），在 `vault_write` 与 `full_access` 档 SHALL 自动放行；`vault_delete` 在 `read_only` 与 `vault_write` 档 SHALL 逐个问（Vault Write 档的分界以 Alex 裁决点 1 为口径），在 `full_access` 档 SHALL 自动放行；`cli_run` 只读白名单命令三档均直接放行；`cli_run` 写命令在 `read_only` 与 `vault_write` 档 SHALL 逐个问，在 `full_access` 档 SHALL 自动放行（写目标在 vault 内者除外，见「cli_run 命令分类与 vault 写重定向」）；`cron_task_create` / `cron_task_remove` 在 `read_only` 与 `vault_write` 档 SHALL 逐个问、在 `full_access` 档 SHALL 自动放行（定时任务是持续性开销，批准的一刻是用户唯一能看见「它以后会自己跑」的时机）；危险黑名单命令（rm / shutdown·reboot·halt·poweroff / mkfs 系 / dd / git reset --hard / git clean / shell 包装器类，首版清单；shell 包装器中「受限解包」成立的只读形态除外，口径见「cli_run 命令分类与 vault 写重定向」）**任何档都 SHALL 逐个问**，MUST NOT 自动放行。模式层 SHALL 只在「直接放行」与「逐个问」之间切换，SHALL NOT 产出「拒绝」——拒绝只来自用户 deny 规则。

`web_search` / `web_fetch` SHALL 属于独立的 `web_read` 权限类，MUST NOT 加入上述读类工具白名单。
`harness.web_access.approval` 缺省为 `allow_all`，两件工具在 `read_only` / `vault_write` /
`full_access` 三档均 SHALL 默认直接执行；只有用户显式改为 `ask` 才进入批准闸。Web 判定顺序为
deny > 既有硬层 > `web_access.approval`，deny 永远优先；Web 不使用 allow 规则或会话缓存派生授权。
任何 approval 值都 MUST NOT 跳过执行期的 URL、DNS、重定向、内容类型、预算或密钥检查。
`web_read` 是权限分类，MUST NOT 被实现成第三件工具或第四档权限模式。

判定总序 SHALL 为：deny 规则 > 策略工具 > vault 内写重定向 > 危险黑名单 > allow 规则 > 模式默认分层——前五层模式无关，allow 规则 SHALL 在任何档生效（含 `read_only` 档；策略工具除外，见下），模式只替换最底层默认分层。策略工具 `permissions_update`（契约见「策略变更工具」）SHALL 位于用户 deny 规则之后、与危险黑名单同属 allow 规则与会话内批准缓存都放不过的「绝对层」：任何档都 SHALL 逐个问，allow 规则与「采纳且本会话不再问」MUST NOT 放行它，其批准卡 MUST NOT 提供这两类沉淀动作；用户 deny 规则命中时 SHALL 直接拒绝。deny 命中 SHALL 直接拒绝并回送模型：拒绝对话 MUST NOT 进入批准闸（不产批准卡、不等待用户决定），且回送的错误 SHALL 带上**命中的规则原文**（如「命中 deny 规则 cli(npm run deploy*)」），使「是哪条规则拦的」不必回配置文件核对；规则原文拼入后若超出工具行摘要的展示长度上限，SHALL 退回不带规则原文的既有文案，MUST NOT 呈现被截断的规则名。ask 档 SHALL 以批准闸呈现：执行前挂起循环，面板显示待批准项（写文档显示 diff 预览，CLI 显示完整命令），Alex 采纳后才执行，拒绝（及可选原因）回送模型；未决批准项 MUST NOT 自动超时通过。`cron_task_create` / `cron_task_remove` 的批准卡 SHALL 呈现该次动作的任务要素——`create`：`at`、`days`、`delivery`、`session`、目标 vault、`prompt` 全文，以及「注册当日是否补触发」；`remove`：任务 `id` 与 `at`。会话内批准缓存（「采纳且本会话不再问」）对这两件工具的主体串 SHALL 由 `id` / `at` / `days` 组成，MUST NOT 包含 `prompt`（主体串会进缓存键与诊断，`prompt` 的私密内容只出现在批准卡与会话留存里）。

#### Scenario: 默认档放行矩阵

- **WHEN** 模式为默认 `vault_write`，模型先后调用 `vault_read`、`vault_patch`、`cli_run("ls", ["-la"])`、`cli_run("npm", ["install"])`
- **THEN** `vault_read` / `vault_patch` / 白名单 `ls` 直接执行；`npm install` 挂起等待面板批准

#### Scenario: 只读档逐个问 vault 写（Always Ask）

- **WHEN** 模式为 `read_only`，模型调用 `vault_patch`
- **THEN** 调用进入批准闸等待用户决定（MUST NOT 直接拒绝、MUST NOT 自动执行）；用户拒绝后调用不执行、磁盘不变
- **AND** 同模式下模型调用 `vault_read` 则直接执行（读类自动放行）

#### Scenario: 危险黑名单任何档都问

- **WHEN** 模式为 `full_access`，模型调用 `cli_run("rm", ["-rf", "/tmp/x"])`
- **THEN** 调用进入批准闸等待用户决定，MUST NOT 自动放行

#### Scenario: deny 与 allow 规则跨模式优先序

- **WHEN** 模式为 `read_only`，配置 allow 规则含 `cli(npm run *)`，deny 规则含 `cli(npm run deploy*)`；模型调用 `cli_run("npm", ["run", "test"])`
- **THEN** `npm run test` 直接执行（allow 规则在只读档生效）；同模式下调 `npm run deploy` 则被 deny 规则拒绝

#### Scenario: deny 规则原文随拒绝回送

- **WHEN** 配置 deny 规则含 `cli(npm run deploy*)`，模型在任意档调用 `cli_run("npm", ["run", "deploy"])`
- **THEN** 调用被拒（不进批准闸、面板不出现批准卡），回送模型的错误里出现命中的规则原文 `cli(npm run deploy*)`，工具行显示该错误摘要

#### Scenario: 会话内同类不再问

- **WHEN** `vault_write` 档下 Alex 对某 `cli_run` 写命令点「采纳且本会话不再问」，同一会话内模型再次以相同规范化主体串（或同一命令前缀）调用同一命令
- **THEN** 第二次调用直接执行不进批准闸；「新会话」后同命令恢复逐个问

#### Scenario: 默认分层生效

- **WHEN** 模型先调用 `vault_read` 再调用 `vault_patch`（默认 `vault_write` 档，均无规则命中）
- **THEN** `vault_read` 直接执行；`vault_patch` 直接执行（默认档写工具自动放行）

#### Scenario: deny 优先

- **WHEN** 一条 `cli_run` 同时匹配 allow 与 deny 规则
- **THEN** 该调用被拒绝并把原因回送模型，不进入批准闸

#### Scenario: 采纳与拒绝

- **WHEN** 面板收到 ask 档批准项的预览（写文档显示 diff、CLI 显示完整命令），Alex 点击采纳（或拒绝）
- **THEN** 采纳则执行（写工具落盘口径不变）；拒绝则副作用不发生，模型收到对应结果

#### Scenario: 持久 allow 规则在任意档生效

- **WHEN** Alex 经批准卡持久化 `cli(tvly search *)`（或手写于配置），随后在 `read_only` 档模型调用 `cli_run("tvly", ["search", "x"])`
- **THEN** 调用直接执行、不进批准闸——allow 规则在任何档生效；规则原文在同一浮层的「已记住的规则」段可见

#### Scenario: 前缀规则的词边界与等值匹配

- **WHEN** 配置 allow 规则含 `cli(git push *)`，模型分别调用 `cli_run("git", ["push"])`、`cli_run("git", ["push", "origin", "main"])` 与 `cli_run("git", ["pushx"])`
- **THEN** 无参数的 `git push` 与带参数的 `git push origin main` 都直接执行、不进批准闸（星号前的空格是词边界，等值形态一并命中）；`git pushx` 不命中该规则——词边界 MUST NOT 因等值容差而放宽

#### Scenario: 定时任务工具的档位

- **WHEN** 模式为默认 `vault_write`，模型调用 `cron_task_list` 与 `cron_task_create`
- **THEN** `cron_task_list` 直接执行（读类，无副作用）；`cron_task_create` 进入批准闸
- **AND** 模式为 `read_only` 时两者行为不变（`list` 直接执行、`create` 仍进闸）；模式为
  `full_access` 时 `create` 直接执行

#### Scenario: 任务批准卡呈现要素

- **WHEN** `cron_task_create` 进入批准闸
- **THEN** 卡片呈现 `at` / `days` / `delivery` / `session` / 目标 vault / `prompt` 全文与「注册当日
  是否补触发」；`prompt` 的全文不出现在诊断日志里
- **AND** 用户对本条点「采纳且本会话不再问」后，同一 `id` + `at` + `days` 的再次创建不再进闸，
  改 `prompt` 但时间不变的创建同样不再进闸（主体串不含 `prompt`）

#### Scenario: Web 默认 Allow 与 deny 硬边界

- **WHEN** `harness.web_access.approval` 缺省为 `allow_all`，模型在三种权限模式中的任一种调用
  `web_search` 或 `web_fetch`
- **THEN** 调用不进入批准闸而直接执行，工具行保留 query / URL；provider、费用与 untrusted 审计
  保留在默认关闭的「查看详情」中（呈现口径见「Web 访问策略与 origin 例外」条）；若目标命中
  `web_fetch(origin)` deny 或其它硬边界，仍按对应错误拒绝且不产生请求

#### Scenario: 策略工具任何档都问（含 allow 规则）

- **WHEN** 模式为 `full_access`，配置 allow 规则含 `permissions_update`，模型调用 `permissions_update`
- **THEN** 调用进入批准闸等待用户决定，MUST NOT 自动放行；批准卡不显示「采纳且本会话不再问」与「以后都允许」
- **AND** 用户在配置里为 `permissions_update` 写了 deny 规则时，调用被直接拒绝、不进批准闸

### Requirement: 批准闸呈现与决策后收敛

批准闸的 diff 预览中，以 `+` / `-` 起首的增删行底色 MUST 覆盖该行文本的完整宽度，与卡片可视宽度
无关：行文本超出可视宽度（容器出现横向滚动）时，底色 MUST 随文本延伸至整行末尾，MUST NOT 在可视
宽度处截断。该不变量对任意行内容长度与任意面板宽度恒成立（渲染缺陷合同先行，条款引用输入分布而非
具体案例）。

批准项被采纳或拒绝后，卡片 MUST 收敛为一行终态记录：工具名 + 决策结果（已采纳 / 已拒绝）+ 决策的
相对时间戳。diff / argv 预览 MUST 默认折叠，可经单一入口展开回看；待决语义副句（写类「批准后才会
落盘」）、判定依据行、决策按钮与次级动作按钮 MUST 随决策退场，MUST NOT 以置灰形态残留在终态记录里
（置灰按钮会被误读为「待处理 / 等待中」）。拒绝时若附了原因，原因文本 MUST 在终态记录中直接可见
（无需展开详情）。`cli_run` 批准卡 SHALL 在命令上方显眼位置展示模型自述的 `purpose` 用途句，命令
原文完整可见、MUST NOT 被用途句替代或截断；purpose 是阅读辅助而非安全判据，权限判定 MUST NOT
参考 purpose。

批准卡 SHALL 在待决问句下方展示一行**判定依据**，说明这次调用**为什么进闸**（人话一行，随卡片
出现）。判定依据 SHALL 由后端判定管线产出并随批准请求事件与 `harness_state` 快照两条通道同源到达
前端，前端 MUST NOT 自行推导层级；依据 SHALL 覆盖产批准卡的各层，并如实区分：**危险黑名单**命中
（shell 包装器类点名包装器命令名并说明其内容不可知；其余危险命令类说明命中安全黑名单）与**模式
默认分层**（带当时判定的档位名与该档释义），以及 **Web access 策略**（独立
`DecisionReason::WebAccessPolicy { approval: "ask" }`，明确实际 `harness.web_access.approval=ask`）。
Web access 依据 MUST NOT 使用 `ModeDefault`，也 MUST NOT 显示 `read_only` / `vault_write` /
`full_access` 的档释义作为进闸原因；`allow_all` 自动放行不产依据，origin deny 沿用 `DenyRule`
且不产批准卡。**策略工具**的卡显示独立依据 `DecisionReason::PolicyChange`（人话：修改权限策略在任何权限档位下都需要你确认），MUST NOT 使用 `ModeDefault`，也不显示档释义。判定依据 MISSING（旧后端 / 旧快照载荷）时该行 SHALL NOT 渲染，MUST NOT 以猜测或
默认文案填充。该行 SHALL 随界面语言重取文案，MUST NOT 残留旧语言串。

批准卡的次级动作 SHALL 由后端随批准请求下发（事件与快照两条通道同源），前端 MUST NOT 按判定依据
或其它字段自行推断可见性。非 Web 工具因模式默认分层进闸的卡 SHALL 显示
「采纳且本会话不再问（记住 `<粒度>`）」；
可持久化规则的工具（非危险层进闸的 `cli_run`、`vault_patch` / `vault_create` / `vault_move`）另
SHALL 显示「以后都允许 `<规则原文>`」，规则原文由后端单一真源生成、按钮逐字显示。**危险黑名单
命中的卡与策略工具的卡 MUST NOT 显示这两枚次级动作**：这两层先于 allow 规则与会话缓存判定，这两枚按钮在那类卡上
是死按钮（点了也不生效），显示即误导。次级动作字段缺省（旧后端 / 旧快照载荷）时两枚按钮 MUST NOT
渲染。

`harness.web_access.approval` 缺省为 `allow_all`，Web 工具 SHALL NOT 默认产生批准卡；只有显式
`approval=ask` 时，Web 批准卡的预览载荷才 SHALL 与批准请求事件 / `harness_state` 快照同源：
Search 显示完整 query、实际 provider id、query 发往 DeepSeek 的外发与计费说明；Fetch 显示完整 URL、
规范化 origin、实际 provider id，以及「Lumir 先做本地 HEAD / Range GET 预检、再把 URL 发给
DeepSeek 抓取」的双路外发与计费说明。provider 尚未解析成功时预览中的 provider / provider id 为 null，
不伪造 `"deepseek"` 为配置 id。Web 卡不生成专用持久 allow / 免问动作；origin deny 只在设置与
权限规则中管理。批准或拒绝后，待决字段、说明与动作 SHALL 按本条统一终态折叠，只保留工具名 +
决策结果 + 相对时间；完整 query / URL 与决策摘要 SHALL 可在展开详情中回看，不以待决按钮或置灰
动作残留。默认 Allow 的工具行 / 结果 SHALL 与决策后同形：紧凑行 + 默认关闭的「查看详情」；
输入、provider、费用与 untrusted 审计 SHALL 保留在该详情中，MUST NOT 以「常驻显示」为默认态。

#### Scenario: diff 行高亮覆盖整行文本

- **WHEN** 面板呈现含超出可视宽度的增删行的 diff 预览（任意行长度 × 任意面板宽度）
- **THEN** 每个增删行元素的宽度 ≥ 该行文本的完整宽度，底色铺满整行、横向滚动区外无未高亮文本

#### Scenario: 采纳后收敛为终态记录

- **WHEN** Alex 对带 diff 预览的批准项点击采纳
- **THEN** 卡片收敛为一行记录（工具名 + 已采纳 + 相对时间戳）；diff 默认折叠、展开后可回看；待决标题、判定依据行、决策按钮与次级动作按钮退场，界面不再出现置灰的采纳 / 拒绝钮

#### Scenario: 拒绝附原因可见

- **WHEN** Alex 填写拒绝原因并点击拒绝
- **THEN** 终态记录直接显示原因文本（不依赖展开详情）；diff 默认折叠、可展开回看

#### Scenario: 用途句在命令上方呈现

- **WHEN** 一个带 `purpose` 的 `cli_run` 写命令进入批准闸
- **THEN** 批准卡命令上方显眼位置显示 purpose 用途句，命令原文完整可见；purpose 不参与判定（判定结果与同命令不带 purpose 时一致）

#### Scenario: 危险黑名单进闸时的判定依据

- **WHEN** 模型在任意档（含 `full_access`）调用 shell 包装器命令（如 `cli_run("zsh", ["-lc", "rm -rf /tmp/x"])`，脚本不可解包）
- **THEN** 批准卡的判定依据行说明这是 shell 包装器命令、点出包装器命令名、并说明内容不可知因而任何权限档都需逐个确认

#### Scenario: 模式默认分层进闸时的判定依据

- **WHEN** 默认 `vault_write` 档下模型调用库外写命令（如 `cli_run("npm", ["install"])`）进入批准闸
- **THEN** 批准卡的判定依据行带出当时档位（`保险库写入` / `Vault Write`）与该档释义（库内写自动放行、库外命令先问），使「已是 Write 档为何还问」在卡上自洽可读

#### Scenario: full_access 下 Web Ask 依据独立于权限模式

- **WHEN** 权限模式为 `full_access` 且 `harness.web_access.approval=ask`，模型调用 Web 工具
- **THEN** 判定依据为 `WebAccessPolicy{approval:"ask"}`，明确网页访问策略是 Ask，不出现
  `ModeDefault` 或 full_access 档释义；approval=allow_all 时不产卡，origin deny 时不产卡

#### Scenario: 判定依据随决策退场

- **WHEN** Alex 对带判定依据行的批准项点击采纳或拒绝
- **THEN** 终态记录里不出现判定依据行（与待决副句、决策按钮、次级动作按钮一同退场），界面零残留

#### Scenario: 可持久化的卡显示两枚次级动作

- **WHEN** 默认 `vault_write` 档下 `cli_run("tvly", ["search", "x"])` 进入批准闸
- **THEN** 卡上同时显示「采纳且本会话不再问（记住 `tvly search`）」与「以后都允许 `cli(tvly search *)`」两枚次级动作；两枚文本与后端生成的粒度 / 规则逐字相同

#### Scenario: 危险卡不显示次级动作

- **WHEN** 任意档下 shell 包装器命令（脚本不可解包）或危险黑名单命令进入批准闸
- **THEN** 卡上 MUST NOT 出现「采纳且本会话不再问」与「以后都允许」两枚按钮（MUST NOT 以置灰形态出现）；只保留采纳 / 拒绝

#### Scenario: 可选 Ask 的 Fetch 预览与终态折叠

- **WHEN** `harness.web_access.approval=ask`，`web_fetch("https://example.com/a?q=1")` 进入批准闸且
  provider 已解析成功，随后用户采纳或拒绝
- **THEN** 卡片显示完整 URL、origin `https://example.com`、实际 provider id，以及 Lumir 预检 +
  DeepSeek 抓取的双路外发与计费说明；不出现 Web 专用持久 allow / 免问动作。决策后预览与按钮退场，
  卡片折叠为工具名 + 决策结果 + 相对时间，展开详情仍可回看完整 URL 与决策摘要

#### Scenario: 默认 Allow 不产生批准卡且审计仍在

- **WHEN** `harness.web_access.approval` 缺省为 `allow_all`，模型连续调用 Search / Fetch
- **THEN** 不产生逐次批准卡或 Web 专用持久 allow 动作，调用直接执行；工具行保留 query / URL，
  provider、费用与 `trust:"untrusted"` 保留在默认关闭的「查看详情」中

#### Scenario: 策略变更批准卡的依据与次级动作

- **WHEN** 模型调用 `permissions_update` 进入批准闸
- **THEN** 批准卡的判定依据行写明「修改权限策略在任何权限档位下都需要你确认」（`policy_change`，不是档位释义）；卡上只有「采纳」「拒绝」两枚按钮，没有「采纳且本会话不再问」与「以后都允许」；事件与快照两条通道的载荷都不带 `remember` / `persist_rule`
