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

命中 `deny` 的路径 SHALL 对 agent 不可见，内容 MUST NOT 进入模型上下文：`vault_read`、`vault_patch`（含批准预览）、`vault_move` 的源与 `vault_delete` 命中时 SHALL 返回与目标不存在相同的错误码与文案（`fs_not_found`）；`vault_create` 的目标与 `vault_move` 的目的地命中时 SHALL 返回 `policy_denied_path`，且 MUST NOT 区分目标是否已存在；`vault_list` 与 `vault_search` 的结果 MUST NOT 出现命中路径（目录命中时整棵子树不出现）。会话装配时，vault 根 `AGENTS.md` / `AGENTS.local.md` 命中 SHALL 按不存在处理（装配清单记 `exists:false`）；vault skill 根下命中的 skill MUST NOT 进入索引，`skill_load` MUST NOT 读取命中文件，且其路径解析 SHALL 先 canonicalize 再做 skill 根内判定（符号链接指向根外时拒绝）；`<vault>/.lumir/agents/**` 下命中的子代理定义 MUST NOT 进入清单，执行期重读正文前 SHALL 再判一次。图片语义命名的来源文件命中时 SHALL 返回 `skipped` 且不发出模型请求。当前 TAB 文件命中时，编辑器上下文（路径与视口行范围）SHALL 整段不注入，输入区上方 SHALL 显示「当前文件受权限策略保护，未注入」。用户经摘录手势显式附加的内容不受本 requirement 约束。deny 约束的是 agent 的读取，用户在编辑器与文件树里的操作（打开、保存、重命名、删除、新建）不受影响。vault 之外的 user-wide AGENTS、user-wide skill 与配置目录下的子代理定义不在 `deny` 的作用范围内。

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

