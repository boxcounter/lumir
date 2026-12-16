# harness 增量规格

> 起草注记（非规格正文）：本 change 按 Alex 2026-12-16 已裁决的口径改写消息操作行。`## MODIFIED` 各条为整块复制
> 现行 living spec 再改必要句段（其余逐字不变），见 [proposal.md](../../proposal.md) 与 [design.md](../../design.md)。

## ADDED Requirements

### Requirement: 消息底部操作行

消息的操作行 SHALL 位于消息底部（正文、思考块与工具块之后），MUST NOT 再放在消息右上角；顶部的 `who` 行
SHALL 只保留角色名，时间读数 SHALL 从 who 行移到操作行。操作行的内容 SHALL 按消息类型为：assistant 消息 =
时间读数 + 复制钮；最后一条用户消息 = 时间读数 + 复制钮 + 撤回钮；其它用户消息 = 时间读数 + 复制钮。
时间读数 SHALL 沿用「消息呈现」条的 live / restored 两档形态、数据时间戳、30s 低频刷新与语言切换重绘；
无时间戳可归的消息 MUST NOT 伪造时间读数（也无 when 节点）。复制钮与撤回钮 SHALL 沿用「Harness 次级动作的
视觉与指针命中区」条的视觉 / 命中区口径（实际命中区 28×28 CSS px、既有图标与可访问名）与既有复制 / 撤回
语义；只调工具没有正文的 assistant 消息 MUST NOT 渲染复制钮（无源可复制），但 SHALL 保留时间读数。

显隐 SHALL 只让**最新一轮**常驻：最新一轮 = 最后一条用户消息及其后的 assistant 消息；该轮内每条消息的
操作行 SHALL 常驻显示。更早消息的操作行 SHALL 默认隐藏，仅在该消息被指针 hover 或消息内获得键盘焦点时
显示；进入新一轮后上一轮 SHALL 回到默认隐藏态。隐藏 SHALL 用 opacity（MUST NOT 用 display:none）并始终
预留操作行高度——显示 / 隐藏 MUST NOT 改变消息行高，也 MUST NOT 位移正文或相邻消息。隐藏态的操作行 MUST
NOT 截获指针命中（pointer-events: none），但其按钮 MUST 仍保留在 Tab 序内：键盘 Tab 聚焦其按钮时该消息的
操作行 SHALL 显示（MUST NOT 用 visibility: hidden 把按钮移出 Tab 序而使键盘无法到达）。最新一轮、hover 与
键盘焦点三者任一成立时，该消息的操作行 SHALL 以 opacity: 1 显示并恢复可命中的指针命中区。

流式输出中 MUST NOT 渲染该轮 assistant 消息的操作行：assistant 消息在生成中 / 等待批准 / 停止中 SHALL NOT
渲染操作行；该轮 assistant 消息的操作行 SHALL 仅在该轮终态出现——完成、用户停止、出错三者之一。因此该轮
assistant 消息的操作行出现即表示该轮已结束。在途期间最后一条用户消息的操作行仍常驻，撤回钮 disabled、以
0.45 不透明度显示，title 提示先停止本轮（编排方 2026-12-16 裁决）。停止 /
出错 / 转向的既有终态标注（「已停止」「未完成」「已按你的消息转向」）SHALL 并入该操作行内与时间读数同行
显示，MUST NOT 另起一行或挂在正文末尾；既有标注文案与判定语义不变。终态结束的该轮 assistant 消息若没有
任何正文，SHALL 仍渲染带时间读数的操作行。

#### Scenario: 操作行内容按消息类型

- **WHEN** 发送一轮对话并收到回答（最后一条用户消息及其后的 assistant 消息各有操作行）
- **THEN** 两条消息顶部都只有角色行（无时间读数）；消息底部操作行为：assistant 消息 = 时间读数 + 复制钮，
  最后一条用户消息 = 时间读数 + 复制钮 + 撤回钮；其它更早用户消息 = 时间读数 + 复制钮（无撤回钮）

#### Scenario: 最新一轮常驻、更早消息 hover 或键盘聚焦才显示

- **WHEN** 已有两轮对话；分别读取最新一轮消息、更早消息（未 hover / 未聚焦）、再把指针移到更早消息上、
  再用 Tab 把焦点移到该消息操作行内的按钮上
- **THEN** 最新一轮消息的操作行为 opacity 1 且可命中；更早消息的操作行在未 hover / 未聚焦时 opacity 0
  且 pointer-events: none（仍占原高度，消息行高与正文 / 相邻消息几何不变）；hover 或键盘焦点落在该消息内
  时其操作行 opacity 1 并可命中；显示 / 隐藏前后消息几何逐值不变

#### Scenario: 流式期间无操作行、终态才出现

- **WHEN** 一轮回答正在流式输出（已有思考 / 正文 / 工具调用），随后分别以 done / aborted / error 收口
- **THEN** 流式期间该轮 assistant 消息没有操作行；任一终态收口后操作行才出现（该轮行为结束信号）

#### Scenario: 停止 / 出错 / 转向标注并入操作行

- **WHEN** 一轮被用户停止、以出错结束，或被 steer 转向；观察对应 assistant 消息的终态标注
- **THEN** 「已停止」/「未完成」/「已按你的消息转向」与时间读数、复制钮同处底部操作行同一行内，
  MUST NOT 另起一行挂在正文末尾；标注文案与判定语义不变

#### Scenario: 只调工具没有正文仍保留时间

- **WHEN** 一轮只发生工具调用、没有任何正文（live 终态收口）
- **THEN** 该轮 assistant 消息底部操作行仍显示时间读数；无正文可复制时不渲染复制钮

#### Scenario: 键盘可达与既有命中区口径

- **WHEN** 用键盘 Tab 进入更早消息的操作行、聚焦并激活复制钮；读取复制 / 撤回的真实矩形与命中点
- **THEN** 更早消息的操作行随键盘焦点显示、按钮可 Tab 聚焦；复制 / 撤回实际命中区保持 28×28 CSS px、
  相邻间隔 ≥ 2px、不覆盖正文文本，可访问名保持既有文案

## MODIFIED Requirements

### Requirement: 复制消息

transcript 中的消息（用户 / agent）SHALL 在消息底部操作行提供复制钮（行位置与显隐见「消息底部操作行」条：最新一轮常驻、更早消息 hover 或键盘焦点时显示），点击 SHALL 把该消息的 Markdown 源文本写入系统剪贴板（agent 消息 = 模型原始输出，用户消息 = 发送前的原始输入，MUST NOT 复制渲染后 HTML）；复制成功 SHALL 就地给出短时反馈（已复制态，自动消退）。无正文的 assistant 消息 MUST NOT 渲染复制钮。

#### Scenario: 复制 agent 消息

- **WHEN** 在一条 agent 消息的底部操作行点击复制钮（最新一轮直接可点；更早消息 hover 或键盘聚焦使操作行显形后点击）
- **THEN** 系统剪贴板内容为该消息的 Markdown 源文本；复制钮就地呈已复制反馈并短时消退


### Requirement: 消息呈现

transcript 中的用户与 agent 消息 SHALL 在顶部带角色行（who 行，只含角色名）；时间读数 SHALL 位于消息底部操作行（见「消息底部操作行」条），不再与角色同行。角色行与时间读数均视觉上降档于消息正文（micro 字号；角色取二级文字色 `--text-2`，时间读数取三级文字色 `--text-3`）。用户消息 SHALL 以气泡呈现，与 agent 消息的平铺正文一眼可分：light / dark 档取内容底色一族、柔和边框、圆角的气泡面，eink 档取正文纸面 + 结构档 1px 描边（MUST NOT 铺大片灰实底——e-ink 的中间调靠抖动呈现，压在灰底上的正文发糊）；气泡正文 SHALL 取正文档（与 agent 正文同档），MUST NOT 为「降一档」而压暗正文——正文可读性由气泡面与描边承担区分，气泡正文与其承载面的对比度 SHALL ≥ 7:1（WCAG AAA 正文档），三主题各自成立；agent 消息 SHALL 平铺排版（无气泡）。读数形态 SHALL 按数据来源分两档：**live**（本轮上屏打戳的消息）按「刚刚 / N 秒前 / N 分钟前 / N 小时前 / 昨天」分档；**restored**（快照恢复与会话恢复重放的消息，时间读数来自留存）按「同日窄相对 / 跨天短日期」呈现——留存在盘上，读数可以跨天甚至跨周，「昨天」对更老的消息是错读数。两档 SHALL 随时间低频刷新与随语言切换重绘（形态随消息携带、重绘不重算）。快照 / 恢复重建的消息 SHALL 以后端时间戳（`PanelMessage.ts`）显示真实读数；**会话恢复的 ts SHALL 来自留存记录的信封**（wire 项自身不带时间戳，按项在记录序里的产出时刻归属，见 design §3）；无时间戳可归的消息 SHALL 不显示时间读数（who 行仍显示角色）、SHALL NOT 伪造读数。快照消息面 SHALL 保真：正文为空的 assistant 轮（模型只发工具调用、无正文）MUST NOT 落成面板记录——快照恢复 MUST NOT 出现只有角色 meta 行、正文为空的「空气泡」；工具记录（`role: tool`）SHALL 持久化摘要（`PanelMessage.summary`），成功为调用参数摘要、失败含细分状态与错误码，使 webview 重载后工具行仍有信息；成功侧的参数摘要是**单行**人话文本，`cli_run` 为「命令 + 参数」拼接且**命令本体恒在最前**（参数 JSON 原样截断时，排在命令之前的 `args` 会把它挤出可见头部，工具行只剩一串参数），含空白或引号的参数 SHALL 加引号使参数边界可辨。同一份摘要 SHALL 是 live 事件、面板持久化与恢复重建三条路径的同一份（MUST NOT 各算各的）；恢复路径读到旧快照的参数 JSON 时 SHALL 按同一形态人话化呈现。

#### Scenario: 新消息带 meta 行

- **WHEN** 发送一条提问并收到 agent 回答
- **THEN** 两条消息顶部都带角色行，底部操作行都带时间读数（用户消息气泡与 agent 平铺正文同档）；读数初始落在「刚刚 / N 秒前」档

#### Scenario: 角色与时间的颜色分层

- **WHEN** 在 light / dark / eink 下读取任一用户或 agent 消息的角色行与底部操作行的时间节点
- **THEN** 角色节点消费 `--text-2`，时间节点消费 `--text-3`，二者均保持 10.5px；角色在实际面板背景上的
  对比度 ≥4.5:1，时间继续作为刻意退后的 meta，不改变其文本、数据时间戳或刷新行为

#### Scenario: 恢复消息按后端时间戳显示

- **WHEN** webview 重载或 pane 恢复后从快照重建 transcript，或从会话浮层恢复历史会话后重放 transcript
- **THEN** 携带 `ts` 的恢复消息按该戳显示时间读数（同日给窄相对、跨天给短日期）；缺 `ts` 的消息只显示角色、不显示时间读数（不伪造）

#### Scenario: 工具轮快照保真

- **WHEN** 模型某轮只返回工具调用、无正文文本，随后 webview 重载从快照恢复
- **THEN** transcript 不出现只有角色 meta 行、正文为空的 agent 消息；工具行仍显示调用参数摘要（调用失败时显示细分状态与错误码）

#### Scenario: 语言切换重绘

- **WHEN** 界面语言切换（zh ↔ en）
- **THEN** 角色名与时间读数随 `onRelabel` 重绘为对应语言；恢复消息的读数形态保持 restored（不因重绘回落到 live 档）

#### Scenario: 会话恢复的消息带留存时间

- **WHEN** 从会话浮层选择一个历史会话恢复（源会话留存在盘上，可能已跨天）
- **THEN** 重放出的每条消息的 meta 行都带该消息在源会话里的时间读数（用户消息 = 它所属请求的发送时刻，助手回复 = 产出它的那次响应时刻）；跨天的消息显示短日期而不是「昨天」；源记录缺 `ts` 时该消息不显示时间读数


### Requirement: 消息摘录序列化协议

发送新消息时，消息摘录附件 SHALL 序列化为 `<msg-quote role="…" at="…">摘录原文</msg-quote>`——每段消息摘录一行，全部 `<msg-quote>` 上下文 SHALL 按「新消息的附件前置序列化协议」条的**块序**投影落在各自锚点位置（该 requirement 标题沿用归档身份，正文口径以块序为准）；历史已发送消息的任意交错顺序只用于留存、解析与呈现，MUST NOT 被重排。`role` MUST 为 `user` 或 `assistant` 且 MUST 在场；`at`（来源消息上屏时刻，ISO 8601 本地时间串、秒级）可缺——不可考时产出 role-only 元素；属性值与文本节点 MUST 做 XML 转义。序列化结构 SHALL NOT 包含任何编号——遵循一致性原则：投递给模型的上下文要素对人必须也可查（transcript 消息顶部显示角色、底部操作行显示相对时间，卡片 hover 显示完整摘录与绝对时间），编号对人无区分价值故不进协议。会话 JSONL 留存 SHALL 记录序列化后的完整消息（含 `<msg-quote>` 元素，与 `<quote>` 同纪律），历史 JSONL MUST NOT 因新投递语义改写。解析还原路径 SHALL 识别 `<msg-quote>` 还原为消息摘录卡片，并保留历史消息的文字 / 卡片交错顺序；对不识别元素 SHALL 保守处理，MUST NOT 静默丢弃其文本内容。agent 回复 SHALL 按摘录内容与角色/时间回指。

#### Scenario: 序列化结构

- **WHEN** 发送一条「消息摘录卡 + 问题」的消息
- **THEN** 模型收到的消息中摘录为一个 `<msg-quote>` 元素（role 属性在场且合法、at 随来源消息可缺、无编号属性），问题文字按块序落在 `</msg-quote>` 之后

#### Scenario: 转义 round-trip

- **WHEN** 摘录原文含 `<`、`&`、`"` 等字符，或来源消息无 at
- **THEN** 序列化输出中对应位置为 XML 转义形式，解析后还原为原文；无 at 来源产出无 at 属性的元素，解析还原为 at 为空的消息摘录卡片

#### Scenario: UI 与协议无编号

- **WHEN** 输入区或 transcript 呈现消息摘录卡片，或 agent 回复引用某段消息摘录
- **THEN** 界面任何位置与投递给模型的消息中均不出现 `#N` / `index` 形式的卡片编号

#### Scenario: 未知元素保守处理

- **WHEN** 快照恢复的留存消息文本中含序列化协议不认识的元素
- **THEN** 该元素的文本内容 MUST NOT 被静默丢弃（维持既有保守解析口径）


### Requirement: 撤回最近一条用户消息

面板 SHALL 在**最后一条用户消息**上提供撤回入口；撤回 SHALL 同时完成三件事：该消息及其后全部
轮次（assistant 正文、工具调用与结果、思考块）不再进入后续模型上下文、不再出现在显示历史、
原文回到 composer 供编辑。只把消息从显示面移除 MUST NOT 被当作撤回——模型上下文由会话 `input`
决定，显示面只是它的投影。

撤回入口 SHALL 是**小型图标钮**（不放大入口）：挂在最后一条用户消息底部操作行的时间读数 + 复制钮
之后（操作行结构与显隐见「消息底部操作行」条——最后一条用户消息属于最新一轮，其操作行常驻；
在途期间该入口随操作行常驻但为 disabled、以 0.45 不透明度显示，悬停提示先停止本轮）；
读屏名 SHALL 为「撤回这一轮」，悬停提示 SHALL 完整说明后果——撤回该消息及其
引发的回答与工具记录、原文回到 composer，MUST NOT 用「后续回答」一类含糊措辞暗示只移除用户
文字。悬停或键盘聚焦撤回入口时，面板 SHALL 对**将被移除的那一段**（该用户消息、其后的 assistant
回答与工具记录）施加共同的轻微轮廓 / 高亮预览；预览 MUST NOT 改变布局。指针悬停与键盘焦点
SHALL 作为**两个独立激活源**分别跟踪：任一仍成立时 MUST NOT 清除预览，只有两者都退出、或
Escape / 在途状态变化 / 会话切换 / 面板摘除 / 撤回动作开始时才强制清除并复位两个激活源，
MUST NOT 留下常驻装饰或额外跳动。该轮之后存在后台通知时（后端会以
`harness_withdraw_tail_notice` 拒绝整个撤回），面板 MUST NOT 显示任何预览——预览只描述**实际
可执行**的撤回，MUST NOT 仅把通知排除出高亮后继续暗示其余内容将被移除；预览期间到达这类通知
SHALL 立即撤下已显示的预览。撤回动作与既有后端错误语义 SHALL 保持不变（入口不静默禁用、不
另造拒绝判据）。撤回成功的提示 SHALL 按同一口径说明消息与回答被撤回、原文回到 composer。
工具副作用不回滚的二次确认 SHALL 保留，其说明 SHALL 同时给出本轮已执行的工具名与「这些操作
不会撤销」。

撤回 SHALL 创建新逻辑会话 B：`session_open` 记 `opened_from=withdraw` 与 `restored_from=<原会话
A>`，`system` / `assembly` 沿用 A，标题按 `session_title inherit` 继承，读数与子运行种子随首行
落账。B SHALL 在撤回动作内**立即发布**（不等首条真实请求），初始记录 SHALL 含
`withdraw_seed`——撤回点之前的 `input` 原样切片；恢复路径在没有 `llm_request` 时 SHALL 回落读它，
使「撤回后切走会话再回来」仍得到撤回点之前的历史而不是空会话。撤回 MUST NOT 改写 A 或任何既有
JSONL。

撤回成功 SHALL 删除 A 的留存文件：默认会话清单只剩 B 一行，MUST NOT 保留、隐藏或双份展示 A。
撤回 SHALL 封闭旧会话的事件源：`harness:event` 信封 SHALL 携带**逻辑会话令牌**，面板 SHALL 按与
`persistence` 相同的准入丢弃退役 / 更旧令牌的事件（含 `subagent_*` / `notice` / `title` 与回合
事件），旧会话的后台线程 MUST NOT 把行 / 通知 / 标题写进 B 的视图；后端写父会话的通道（通知插入、
投递标记）MUST 比较中枢建时的父会话令牌，不符即放弃。令牌水位 SHALL **按 vault 分账**：令牌是
进程级单调分配的，不同 vault 的会话各有各的号，MUST NOT 用单个全局水位——否则从大 token 的 A
切到小 token 的 B 后，B 的合法事件 / 快照会被持续误判为旧会话（含 `persistence`）。切到尚无水位
的 vault 时 SHALL 先接纳其首条事件 / 快照，随后按该 vault 自己的水位收紧；已退役令牌的集合仍
全局生效。缺 `session_token` 的兼容事件 SHALL 只放行、MUST NOT 清空该 vault 的既有水位（否则
未退役的旧令牌会重新通过），也 MUST NOT 阻止后续合法快照按同一水位纠偏。
A 已有任何派生 / 恢复会话（`restored_from` 链能走回 A）时，撤回 MUST 被拒绝并给出明确原因；
MUST NOT 级联删除这些会话，MUST NOT 静默保留 A。派生检测 SHALL 在动作前与「发布 B 之后、删除 A
之前」各复核一次（第二次排除 B 自身）。

删除 A 失败时，系统 MUST 撤销本次新建的 B（清掉其发布文件）并保留 A，MUST NOT 报成成功，也
MUST NOT 改动原会话与 composer。任何失败路径 MUST NOT 先丢弃 A。

撤回 SHALL 只对**本进程发起的交互轮 / 重试轮**、或**恢复出来且本进程尚未跑过任何轮时的恢复
目标**开放：在途（含 `Finishing` 与待批）MUST 被拒绝（用户先停止）；cron / 自动唤醒 / 子运行推入
的用户项 MUST 被拒绝并给出原因——本进程一旦跑过任何轮（含上述非交互轮），轮次来源 SHALL 优先于
恢复目标，恢复目标 MUST NOT 越过来源闸复活。停止 SHALL 保持「不再继续、不回滚」的既有语义，
MUST NOT 被当作撤回。

撤回目标 SHALL 是**入队时记录的那一条交互用户消息**（input 与 panel 两份下标），MUST NOT 用
「输入里最后一条 `role=user`」反推——后台通知（blocked / 触顶分支）同样以 user 项进入 input、
以 notice 行进入面板，反推会把它当成目标、错删真实用户轮次并让工具清单从空切片起算。该轮之后混入**非交互来源**的 user 项（后台通知）时，撤回 MUST 被拒绝（不得吞掉通知），
且 MUST NOT 产生任何文件或 composer 变化。该轮之后存在**本轮运行中注入的 steer 用户项**
（见「运行中消息注入（steer）」）时，撤回 SHALL 照常执行：steer 项随该轮一并移除，撤回目标不变。

恢复出来的会话 SHALL 在恢复时从灌回的 input 重建撤回目标：取**最后一条带交互来源标记的用户项**及
其在重建面板里的行下标。该标记 SHALL 是用户项顶层的机器字段（`lumir_user_origin`，值
`interactive`），只在交互发送 / 重试轮的入队点写入、随 `llm_request.messages` 与 `withdraw_seed`
持久化，发送给 provider 前 SHALL 剥除（provider 永不看见）；来源 MUST NOT 由正文文本推断——后台
通知的正文标记不是来源证据。留存没有该标记（本 change 之前的旧记录）、命中项没有面板行、或历史
已被压缩替换时，恢复出来的会话 MUST 视为没有可撤回目标并安全拒绝（`harness_withdraw_not_applicable`），
MUST NOT 猜一条目标，MUST NOT 给旧记录补写标记。

恢复件上的撤回 SHALL 删除**恢复来源 A 的留存**——恢复本身尚未发布任何轮次，当前会话没有自己的
文件；B 的 `restored_from` SHALL 指向 A。恢复占用检查 SHALL **排除本会话自己登记的那一份**，且
MUST NOT 在撤回成功换出之前释放它（发布时间 / 删除失败 / 派生或祖先链拒绝 / 回滚失败等任何失败
路径都必须保留该占用——否则外部 Runtime 可趁隙恢复并删除来源，本会话之后发布的派生文件会复活被
撤回的消息）；占用只 SHALL 在旧会话被换出（丢弃）时随之释放。随后按既有栅栏与派生检测复核。
删除前 SHALL 沿 A 的 `restored_from` 祖先链逐项比对，确认没有更早的留存仍包含被撤回的那一条消息；
命中时撤回 MUST 被拒绝（`harness_withdraw_copy_exists`）并点名那些留存，MUST NOT 静默留下副本；
祖先不可读、祖先链出现环或超过深度上限时 MUST 按扫描失败 fail closed（`harness_withdraw_scan_failed`），
MUST NOT 当作「已扫完、没有副本」继续删除；只有祖先文件在盘上正常缺失才允许终止扫描。

派生检测 MUST 与「恢复」共享同一把进程级栅栏：恢复在读取源文件之前 SHALL 登记占用，撤回从
「检查占用 / 扫描派生」到「删除 A」MUST 全程持有该栅栏；有会话正在从 A 恢复（包括尚未发布的
惰性恢复，如独立 Runtime 的 cron 专用会话）时撤回 MUST 被拒绝。扫描 MUST fail closed——目录项
不可读、任一留存首行不可读即拒绝撤回，MUST NOT 跳过不可读候选后删除 A。

B 的 `assembly` MUST 原样沿用 A 的装配记录；读取失败或记录缺 `assembly` 时撤回 MUST 失败并保留
A，MUST NOT 把缺失读数伪装成空装配。

A 删除失败时若撤销 B 的发布文件也失败，系统 MUST 显式暴露「回滚未完成」终态（原会话保留、
新建会话残留、清单可能多一行），MUST NOT 报成干净的失败，也 MUST NOT 声称清单唯一。

工具副作用 MUST NOT 回滚。该轮出现过 `function_call` 时，首次调用 SHALL **不做任何动作**、只
回执工具名（去重、按出现序）；用户确认后再次调用才执行，届时全部校验与派生检测重新复跑。

composer 回填 SHALL 包含：用户消息的序列化文本（引用卡 / 消息摘录卡 / 图片占位按原交错）、
图片附件引用、**全部显式 Skill 名**（成功加载与被拒 / 不存在都在，按选择顺序去重——名单来自
用户项的 `lumir_skill_trace` 与 `lumir_skill` part 两处），光标落在原文末尾；Skill 名 SHALL 用
**完整原名**（trace 的展示名可能被截断，MUST NOT 兼任恢复协议；原名随 `lumir_skill_trace` 在
provider wire 前整体剥除），旧记录缺完整原名时 SHALL 回落展示名并安全降级（MUST NOT 从 `…` 猜测）；MUST NOT 包含自动
注入的「当前编辑器上下文」节，MUST NOT 包含显式 Skill 的正文（注入内容）。composer 原有内容非空时 SHALL 合并（撤回内容在前、
当前输入在后），MUST NOT 丢弃任何一边。

#### Scenario: 撤回后显示与上下文同时移除

- **WHEN** 用户对最近一条用户消息执行撤回且本轮没有任何工具调用
- **THEN** transcript 不再显示该消息及其后的 assistant 内容；composer 得到该消息原文且光标在末尾；
  下一条 `llm_request.messages` 不含该消息及其后任何项

#### Scenario: 原会话被物理删除、只剩新会话

- **WHEN** 撤回成功
- **THEN** 原会话 A 的 JSONL 不存在；A 的 vault 会话目录里有且只有 B 一份 JSONL；B 的首行
  `opened_from` 为 `withdraw` 且 `restored_from` 为 A 的 session id

#### Scenario: 撤回后切走会话再回来不复活

- **WHEN** 撤回成功后切到另一个会话，再从清单选中 B
- **THEN** B 从 `withdraw_seed` 恢复出撤回点之前的历史；被撤回的消息与其后轮次既不在面板上、
  也不在模型上下文里

#### Scenario: 在途先停止

- **WHEN** 轮次在跑（含等待批准）时请求撤回
- **THEN** 请求被拒绝（`harness_busy`），会话与文件都不变；用户停止本轮后再次撤回才执行

#### Scenario: 非交互来源不开放撤回

- **WHEN** 最近一轮来自 cron / 自动唤醒 / 子运行，或恢复出来的会话在本进程已经跑过这样的轮次
- **THEN** 撤回被拒绝（`harness_withdraw_not_applicable`），并给出「不是你在本窗口发出的消息」
  的原因；文件与会话均不变；恢复目标 MUST NOT 越过该来源闸复活

#### Scenario: 恢复出来的会话可撤回最近一条真实用户消息

- **WHEN** 用户从会话清单恢复一份普通交互会话（最后一条用户消息带交互来源标记），未发送任何新消息
  就请求撤回
- **THEN** 撤回照常执行：恢复来源 A 的留存被删除，B 从撤回点之前的前缀发布；composer 得到该消息
  原文；面板只剩撤回点之前的历史

#### Scenario: 恢复后切走再回来不复活

- **WHEN** 在恢复出来的会话里撤回成功，之后切到新会话再从清单选中 B
- **THEN** B 从 `withdraw_seed` 恢复出撤回点之前的历史；被撤回的消息与其后轮次既不在面板上、也不
  在磁盘的任何会话留存里

#### Scenario: 旧记录或压缩后的恢复没有可撤回目标

- **WHEN** 恢复一份本 change 之前写下的会话（用户项没有来源标记），或恢复一份历史已被压缩替换的
  会话
- **THEN** 快照的 `withdrawable` 为 false；撤回被拒绝（`harness_withdraw_not_applicable`）；文件与
  会话均不变，MUST NOT 按正文文本猜目标、MUST NOT 给旧记录补写标记

#### Scenario: 恢复件撤回失败后占用不释放

- **WHEN** 恢复出来的会话撤回在发布 / 删除 / 回滚任一步失败
- **THEN** 该会话对恢复来源的占用保留：另一 Runtime 从该来源恢复后尝试撤回被拒
  （`harness_withdraw_resume_in_flight`），直到失败撤回的会话被丢弃（新会话 / 换会话）才放行；
  来源留存不被删除

#### Scenario: 祖先链成环或超深时 fail closed

- **WHEN** 恢复来源的 `restored_from` 祖先链出现环，或超过深度上限
- **THEN** 撤回被拒绝（`harness_withdraw_scan_failed`，点名当前路径与原因）；来源留存不删除、
  不创建 B

#### Scenario: 恢复件的尾部后台通知不被当成目标

- **WHEN** 恢复出来的会话在最后一条交互消息之后还有后台通知（input 里是 user 项、面板里是 notice 行）
- **THEN** 撤回被拒绝（`harness_withdraw_tail_notice`）；通知不被吞掉、不创建 B、composer 不变

#### Scenario: 恢复来源的更早留存仍含该消息时拒绝

- **WHEN** 恢复来源 A 自身是另一份会话的恢复件，且被撤回的消息仍存在于 A 的更早留存里
- **THEN** 撤回被拒绝（`harness_withdraw_copy_exists`，回执点名那些留存）；A 不被删除、不创建 B

#### Scenario: 派生会话在场时拒绝

- **WHEN** A 的 `restored_from` 链上存在其它留存文件
- **THEN** 撤回被拒绝（`harness_withdraw_derived_exists`，回执列出派生 session id）；A 与派生
  文件都不被删除、也不创建 B

#### Scenario: 删除原会话失败时回滚

- **WHEN** B 已发布但删除 A 的 JSONL 失败
- **THEN** 本次新建的 B 被清理，A 仍是当前会话且其文件仍在；回执为失败
  （`harness_withdraw_delete_failed`），composer 不被改写

#### Scenario: 工具副作用只告知不回滚

- **WHEN** 被撤回的那一轮执行过 `vault_patch` / `cli_run` 等工具
- **THEN** 首次撤回请求不产生任何动作，只回执工具名；确认后的撤回照常完成，但已产生的副作用
  不被回滚——确认文案如实列出工具名并说明不会撤销

#### Scenario: composer 回填保留卡片与 Skill 引用

- **WHEN** 被撤回的消息含引用卡 / 图片引用 / 显式 Skill 选择
- **THEN** composer 里出现相同的文本、卡片与图片引用、Skill 名；文本不含自动注入的编辑器上下文
  节，也不含 Skill 正文

#### Scenario: 撤回不复活重试与自动命名

- **WHEN** 撤回前这一轮处于可重试失败态，或自动命名任务在途
- **THEN** 撤回后旧重试动作失效（`harness_turn_stale` / `harness_no_failed_turn`）；旧命名任务
  因 `session_id` 不符被丢弃，不给 B 落标题

#### Scenario: 重复触发幂等

- **WHEN** 撤回成功后再次请求撤回
- **THEN** 请求被拒绝且不产生第二份 B、不删除任何文件；会话清单仍只有 B

#### Scenario: 尾部后台通知不被当成撤回目标

- **WHEN** 交互轮结束后到达一条 blocked / 触顶后台通知（input 里是 user 项、面板里是 notice 行），
  用户随即请求撤回
- **THEN** 撤回被拒绝（`harness_withdraw_tail_notice`）；会话、留存文件与 composer 都不变，通知
  不被吞掉；工具确认流程不启动

#### Scenario: 旧会话的迟到事件不进入新会话

- **WHEN** 撤回完成（A→B）后，旧 A 的后台线程仍发出 `subagent_started` / `notice` / `title` 事件
- **THEN** 面板按会话令牌丢弃这些事件：任务区不出现旧 run、transcript 不出现旧通知、标题不被旧
  标题覆盖；B 的新令牌事件照常上屏

#### Scenario: 恢复进行中拒绝撤回

- **WHEN** 另一个 Runtime（如 cron 专用会话）已开始从 A 恢复但尚未发布派生文件，用户请求撤回
- **THEN** 撤回被拒绝（`harness_withdraw_resume_in_flight`），A 的留存不动；该恢复会话结束后撤回
  恢复可用

#### Scenario: 不可读候选使撤回 fail closed

- **WHEN** 会话目录里存在首行不可读的 `.jsonl`（或目录项读取失败）
- **THEN** 撤回被拒绝（`harness_withdraw_scan_failed`）并点名该路径；MUST NOT 跳过它删除 A

#### Scenario: 装配记录不可读时保留原会话

- **WHEN** A 的留存首行不可读或缺少 `assembly`
- **THEN** 撤回被拒绝（`harness_withdraw_read_failed`），A 仍是当前会话且不创建 B

#### Scenario: 双故障如实暴露回滚未完成

- **WHEN** 删除 A 失败，随后清理新建的 B 也失败
- **THEN** 回执为 `harness_withdraw_rollback_incomplete`（附残留 B 的 session id）；A 仍是当前会话，
  清单可能同时出现 A 与 B，MUST NOT 报成「原会话与输入区均未改变」的干净失败

#### Scenario: 失败 / 被拒的显式 Skill 随撤回恢复

- **WHEN** 被撤回的消息包含一个成功加载的 Skill 与一个不存在 / 被拒的显式 Skill
- **THEN** composer 后端的 Skill 名单同时包含两者（按选择顺序去重），重发后两个 `/name` 仍是
  显式调用；Skill 正文不回填

#### Scenario: 本轮含已消费的 steer 项时照常撤回

- **WHEN** 一轮交互对话里含一条已被轮首消费的 steer 用户项，用户在该轮结束后请求撤回
- **THEN** 撤回目标仍是本轮那条交互用户消息；该轮与 steer 项一并从显示面与模型上下文移除；
  MUST NOT 报 `harness_withdraw_tail_notice`（那是后台通知的拒绝口径）


### Requirement: Harness 次级动作的视觉与指针命中区

Harness 的次级图标动作 SHALL 遵守 `docs/specs/pointer-targets.md` 的次级图标动作指针命中区合同。
本条首批消费者是 transcript 的消息复制 / 撤回、composer 引用 / 消息摘录 / 图片卡片的移除 ×，以及图片卡片的 @。
实现 MUST 分离图标视觉尺寸、可见按钮底板与实际指针命中区：实际命中区 SHALL 默认至少为 28×28 CSS px，
受限候选的宽、高 MUST 各自不低于 24 CSS px；不得把图标或紧凑底板的尺寸当成命中尺寸，也不得把 28 写成 W3C 标准。
本 requirement MUST NOT 被实现为触屏式 44px 桌面按钮改造。

复制动作 SHALL 使用无依赖的内联 SVG，视觉视盒约为 14×14 CSS px，MUST NOT 继续依赖字符 `⧉` 的字体造型；
× SHALL 保持约 14px 的紧凑 glyph，@ SHALL 保留既有 mono 视觉层级。撤回 SHALL 保持既有 12px 撤销 SVG 与
20×20 CSS px 可见盒，只扩实际命中层，MUST NOT 恢复文字。复制 / 撤回的显隐 SHALL 按「消息底部操作行」条
（最新一轮常驻、更早消息 hover 或键盘焦点显形，隐藏预留高度）；图片 @ / × SHALL 继续恒显。可见底板保持轻量，
命中区扩大 MUST NOT 同步放大成视觉大按钮。撤回的 pointer / focus 双激活源预览、tail notice 在场时整段不预览、
完整后果提示与既有后端拒绝语义 MUST NOT 因命中区扩大而改变。

所有相关状态下的实际命中区 MUST 满足：相邻动作的命中矩形无正面积交集；在元素完整可见的稳态下不被祖先裁切、
不越过容器形成不可达区域；不截获正文、摘录、出处或其他既有内容区域的指针操作。复制 success 文案变宽、语言切换、
撤回 disabled 与 focus 状态也属于同一几何合同，撤回动作层 SHALL 在需要时同步让位，且不得推挤消息 / 文档布局。
hover / focus / 显现 / 消退 MUST NOT 改变消息行高、文档文本、composer 精确 anchor、卡片块序、选区或 history。

嵌套在可点击引用 / 消息摘录卡片内的 ×，其整个命中区 SHALL 只执行一次移除并阻止父卡跳转；中心与透明边缘同权。
父卡自身的大面积 MUST NOT 计作 × 的命中区，命中区之外的父卡 SHALL 保持既有跳回行为。图片 @ / × 的整个命中区
SHALL 各自只执行一次插入引用 / 移除，不得互相串发或改变既有选区、编号反查与焦点语义。

全部动作 SHALL 保留既有 accessible name；icon-only 动作 MUST 有可访问名，inline SVG MUST NOT 另产独立读屏控件。
复制源、复制成功反馈与约 1.5s 消退、撤回可用性 / disabled 提示、@ 的 `Image N` 插入行为均保持不变。
复制 / 撤回的既有键盘路径不变；composer 卡片及其 @ / × SHALL 继续遵守既有 `tabIndex=-1` 与 CodeMirror 键盘模型，
MUST NOT 因本条款新增 Tab 停靠点或接管文本编辑按键。

#### Scenario: 消息动作的三层尺寸与状态几何

- **WHEN** 在最后一条用户消息与一条 agent 消息上分别检查复制 / 撤回的正常、hover、focus-visible、disabled、success
  与 zh / en 状态，并读取真实矩形和命中结果
- **THEN** 实际命中区默认达到 28×28 CSS px（含 success 完整文案的复制动作可更宽），任何方向不小于 24；复制 SVG 保持小巧，
  可见底板不变为触屏式大按钮；复制 / 撤回的显隐按「消息底部操作行」条，显现 / 隐藏不改变消息行高与正文布局
- **AND** 复制 success 显示完整既有文案期间，撤回命中区同步让位，两者无交集；反馈约 1.5s 消退后几何恢复，
  disabled 撤回不执行动作

#### Scenario: composer 动作槽不重叠且不遮内容

- **WHEN** composer 分别含引用 / 消息摘录卡与带 @ + × 的图片卡，在默认 / 窄 pane 和相关缩放档读取动作与内容几何
- **THEN** 每个 × 与 @ 的实际命中区默认达到 28×28 CSS px，@ / × 之间无正面积交集；动作区不被祖先裁切，
  不与可见摘录、出处、正文或其他既有内容矩形相交，卡片块序与 composer 文档 / 选区 / history 不变

#### Scenario: 引用卡 × 的中心与透明边缘不触发父卡

- **WHEN** 用真实指针分别点击引用 / 消息摘录卡 × 的中心、四边内侧与近角透明扩展，再点击紧邻命中区之外的父卡
- **THEN** 每次点击 × 只移除对应卡片一次，父卡跳回处理器零调用；点击命中区之外的父卡才执行既有跳回原文 / 来源消息，
  不把父卡面积当作 × 的命中区

#### Scenario: 图片 @ 与 × 的真实命中互不串发

- **WHEN** 用真实指针点击图片 @ 与 × 的中心及相邻透明边缘
- **THEN** @ 只在当前文本选区插入一次正确的 `Image N`，× 只移除对应图片一次；两者不互相触发，
  既有选区、编号反查与焦点语义不变

#### Scenario: 可访问名与 composer 键盘模型保持

- **WHEN** 读屏读取复制、撤回、@、× 与 composer 子树，并用键盘经过复制 / 撤回和 composer
- **THEN** 全部动作保留既有 accessible name，复制内联 SVG 不另产读屏控件；复制 / 撤回有既有 focus-visible 路径，
  composer 卡片及 @ / × 仍为 `tabIndex=-1`，Enter、IME、Backspace / Delete、⌘A、⌘C 与 history 行为不变

#### Scenario: 机器判据验证真实几何与命中

- **WHEN** 为本条新增或修改自动化断言
- **THEN** 断言使用真实矩形与 `document.elementFromPoint()` 或等效方法检查中心、边缘、相邻隔离、裁切与内容保护，
  并通过真实指针事件核对动作 / 父卡副作用；只读取 CSS 声明 MUST NOT 被判为命中 PASS
- **AND** 每条断言分别以尺寸回退、相邻重叠、祖先裁切、正文覆盖或事件隔离失效等必红输入实测 FAIL，
  恢复后实测 PASS，红 / 绿证据分别留存
