## MODIFIED Requirements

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
