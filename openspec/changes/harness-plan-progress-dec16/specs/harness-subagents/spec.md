## RENAMED Requirements

<!-- 桥接：OpenSpec 1.12 的 validate 不许 MODIFIED 给场景换名，也不许同名 requirement 既 REMOVED 又 ADDED；故先改临时名、REMOVED 临时名、再按原名整条 ADDED（归档顺序 RENAMED → REMOVED → MODIFIED → ADDED；见 docs/process/openspec-workflow.md「给 requirement 里的场景换名」）。 -->

- FROM: `### Requirement: 任务面板与子代理可见面`
- TO: `### Requirement: 任务面板与子代理可见面（待换名）`

## REMOVED Requirements

### Requirement: 任务面板与子代理可见面（待换名）

**Reason**: 仅为桥接；同名 requirement 在下方 ADDED 整条重写（进展条取代任务控制区，场景「单个前台 run 只出现在对话流」换名为与新口径一致的标题）。

**Migration**: 无（零读者，旧控制区组件整体删除）。

## ADDED Requirements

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
