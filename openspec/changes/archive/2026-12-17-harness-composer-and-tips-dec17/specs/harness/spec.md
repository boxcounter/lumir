## ADDED Requirements

### Requirement: 一轮回复的单一 Agent 消息块与时间顺序

一条用户消息引发的一轮回复 SHALL 呈现为**一个** Agent 消息块（`.lumir-hp-msg-assistant`，只有一个 `Agent` 角色行）：该轮后续的正文段、思考块与工具块 SHALL 都在这一块内，按实际发生的先后顺序交错排列。工具调用先于首个可见正文到达时，SHALL 先建立该轮的 Agent 消息块并把工具块放在其中；工具之后到达的正文 SHALL 接在工具块之后。MUST NOT 在每个 assistant 记录或每个模型步骤处另起一条带 `Agent` 标签的消息块。

快照恢复与会话恢复 SHALL 按记录发生序，把同一段连续 `assistant` / `tool` 记录合并重建为同一个 Agent 消息块：`assistant` 记录的正文与思考、`tool` 记录的步骤行按记录序追加；`user`、`compact` 或 `notice` 记录结束当前连续段，其后的 `assistant` / `tool` 记录另起新块。只有工具调用、没有可见正文的回复也 SHALL 建立这个 Agent 消息块，MUST NOT 把工具块挂到 transcript 根或上一条回复。合并后的块 SHALL 只有一个角色行和一条消息底部操作行；复制源 SHALL 是该块全部正文段按记录序的拼接（不含思考与工具文本），消息时刻 SHALL 取该块首个记录的时间。恢复路径 MUST NOT 另写一套与 live 不同的 Agent 消息块构建器。

#### Scenario: 多段正文与工具在一条消息内按时间序穿插

- **WHEN** 一轮回复依次产生正文 A、工具调用、正文 B、工具调用、正文 C
- **THEN** transcript 中该轮只有一个 `.lumir-hp-msg-assistant` 与一个 `Agent` 角色行；其直接内容子项按 A → 工具块 → B → 工具块 → C 的顺序排列；不出现为 B / C 另起的 Agent 消息块

#### Scenario: 工具先到也不另起消息块

- **WHEN** 一轮回复的首个事件是工具调用（首个正文分片在工具之后到达）
- **THEN** 该轮仍只有一个 Agent 消息块，工具块位于角色行之后、正文之前

#### Scenario: 恢复把同一轮的 assistant / tool 记录合成一块

- **WHEN** 从快照 / 会话恢复重放 `user`、`assistant(A)`、`tool`、`tool`、`assistant(B)` 五条记录
- **THEN** 只有一个 `.lumir-hp-msg-assistant`，直接内容子项按 A → 工具块 → B 排列，仍只有一个 `Agent` 角色行与一条 `.lumir-hp-msg-actions`；复制源为 A+B，消息时刻为首个 assistant 记录的时间

#### Scenario: 恢复的轮次边界不合并

- **WHEN** 恢复记录依次为 `user`、`assistant(A)`、`tool`、`user`、`assistant(B)`、`tool`、`compact`、`assistant(C)`
- **THEN** 得到三个 Agent 消息块（A+工具、B+工具、C），每一块内容只含本条记录段的正文与工具，不跨 `user` / `compact` 合并

#### Scenario: 纯工具回复也有 Agent 消息块

- **WHEN** 恢复记录为 `user` 后紧跟两条 `tool` 记录，没有任何 `assistant` 正文
- **THEN** 生成一个 Agent 消息块（含 `Agent` 角色行与工具块），不把工具块直接挂到 transcript 根或上一条回复之下

## MODIFIED Requirements

### Requirement: 对话面板

系统 SHALL 提供对话面板，位于**旁侧 pane**（pane 容器的内容件，见 `pane-layout` 的「harness pane」；不再位于骨架右栏 dock 列——dock 列随 `move-harness-to-pane-chat-frame` 移除），可经 `harness.toggle` 命令（⌘⇧A）与标题栏 toggle 钮唤起与收起。面板 SHALL 支持多轮对话并以流式增量呈现模型输出；模型输出 SHALL 按 Markdown 渲染（GFM 基本面含代码块高亮），一切模型输出 MUST 经转义后注入（零 HTML 直插）。全部可见文案 SHALL 走文案表（zh/en 双档），样式 SHALL 只消费 token 层取值。流式渲染与网络处理 MUST NOT 进入编辑器 keypress-to-paint 路径（ADR 0002 §6）。

模型输出里的链接 SHALL 上屏为可点锚元素：`[文字](url)` 按显示文本呈现、`<url>` 自动链接按 URL 呈现，**裸 URL**（GFM 直接产 `URL` 节点的三种形态：`https://…`、无 scheme 的 `www.…`、邮箱字面量）SHALL 以该 URL（裸 URL 的取值边界见「harness 面板里裸 URL 的文本边界」：止于首个 CJK / 全角字符之前，边界之后是锚后的正文）为上屏文本渲染为同一形态的锚——**MUST NOT 整段跳过**（跳过 = URL 在面板里隐身；表格 cell 里的裸 URL 同样在列）。锚的 `href` 只作展示与 `title`，浏览器默认导航 SHALL 一律被拦下；激活手势 SHALL 按 `activatable-elements` 的「主动作与手势表」：普通点击与焦点所在时的 `Enter` 弹出链接菜单（只读面，无「编辑链接」项），`⌘`-点击与焦点所在时的 `⌘⏎` 直接交给既有的外链打开命令，`⌃`-点击显式让开；菜单的打开项同样交给该命令（scheme 白名单在 Rust 侧判定，前端 MUST NOT 自行判定能不能开）。锚 SHALL 显式可聚焦（`tabIndex = 0`）；`[文字](url)` 的 URL 部分 MUST NOT 作为可见文本二次上屏。代码块与行内代码里的 URL SHALL 保持代码原文（不产锚）。

composer（输入区）与控制行 SHALL 收进同一个圆角卡片容器（内容底色 + 边框 + focus-within 强调框）；控制行位于容器底部，自左向右为模型 chip、权限 / 模式 chip、上下文标签、ctx 读数、弹性间隔、输入框展开 / 收起钮、发送钮（运行中停止钮位于发送钮左侧）。发送钮 SHALL 为图标钮（↑ / ■ 两态 glyph），配色 SHALL 按原型中性实心取值（浅色深灰近黑 + 白 glyph、深色浅灰 + 深 glyph、eink 纯黑，经组件级变量落账，不改全局 accent 一族）；处理中（busy）态 SHALL 显示脉冲环（box-shadow 呼吸动画，环色为与按钮同族的中性 tint；eink 下环不可见、状态由 glyph 承担；prefers-reduced-motion 下不脉冲）。其可读名称与悬停提示 SHALL 沿用文案表两态文案（发送 / 停止），行为口径（Enter 发送、处理中点击停止、stopping 幂等）不变。

模型输出里的 GFM 表格 SHALL 按**源码槽位矩形呈现**：每格的列位由它落在第几个与第几个分隔符之间决定，空槽占住自己的列位（补一个空 `th`/`td`），MUST NOT 让后续格子左移；格数少于 delimiter 行的行在尾部补空 cell；整表每行的格数相同，且以 delimiter 行的列数为下界。**MUST NOT 以「语法树里有没有 cell 节点」判空槽**——解析器对空单元格不产 cell 节点、只产相邻的两个分隔符，按节点缺失判空槽会把空格吃掉并把后续格子整体左移（三列渲染成两列）。某行的格数多于 delimiter 行时整表按更宽的那个列数呈现，MUST NOT 静默丢格。矩形性口径与编辑器侧 Foundation Table Reading 质量合同（`docs/specs/table-reading.md` §2）同源，差异只在「多于 delimiter 行」这一侧：编辑器整块降级为源码，面板是无源码可降的只读呈现，故取「不丢格」。

#### Scenario: 唤起与流式对话

- **WHEN** 面板经命令唤起并发送一条提问
- **THEN** 面板出现在旁侧 pane（无第二 pane 时自动分栏，默认宽度比 harness:文档 pane = **1:1**，canonical 定义见 `pane-layout` 的「harness pane」）；模型输出以增量方式逐段呈现并按 Markdown 渲染；期间编辑器键入响应不受影响

#### Scenario: composer 容器形态

- **WHEN** 面板打开且输入区获得焦点
- **THEN** 输入区与控制行在同一个圆角卡片容器内，容器呈 focus-within 强调框；发送钮为图标钮且读屏名为「发送」（处理中为「停止」）

#### Scenario: 文案与 token 纪律

- **WHEN** 界面语言切换（zh ↔ en）
- **THEN** 面板全部长驻文案经 `onRelabel` 重绘为对应语言；面板样式全部取值自 token 层

#### Scenario: 裸 URL 上屏为链接

- **WHEN** 模型输出的正文（含表格 cell 内）出现裸 URL（`https://…`、`www.…`、邮箱字面量）
- **THEN** 该 URL（取值边界见「harness 面板里裸 URL 的文本边界」）以其文字为上屏文本渲染为可点锚元素（与 `[文字](url)` 同一个样式与同一个打开入口），MUST NOT 在面板里缺席；普通点击弹出链接菜单、菜单首行为该 URL，执行打开项（或直接 `⌘`-点击）把该 URL 交给外链打开命令（能不能开由后端 scheme 白名单判定），导航被拦下

#### Scenario: 标准链接的 URL 不二次上屏

- **WHEN** 模型输出的正文出现 `[文字](https://…)`
- **THEN** 面板显示的链接文本是「文字」，URL 部分只作为锚的 `href` 与悬停提示，MUST NOT 作为可见文本再上屏一次

#### Scenario: 表格列数守恒（空单元格占列位）

- **WHEN** 模型输出的 GFM 表格里有空单元格（`| a |  | c |`、`| a || c |`，或表头首列 / 末列为空），或某一行的格数少于 delimiter 行的列数
- **THEN** 空槽占住自己的列位（渲染为一个空 `th`/`td`）、后续格子不左移，短行在尾部补空 cell；整表每行格数相同且不低于 delimiter 行的列数，MUST NOT 出现「源码三列渲染成两列」

### Requirement: 上下文注入与可见性

唤起对话时，系统 SHALL 自动组装当前编辑器上下文随对话注入：当前 TAB 的 vault 相对路径 SHALL 始终注入；消息未携带引用卡片时 SHALL 注入活跃编辑器 pane 的视口**行范围**（起止行号，chip 标明注入的是视口），且 MUST NOT 注入该范围的原文（原文随每条消息进上下文太冗余）；消息携带引用卡片时 SHALL 跳过视口注入（用户已显式策展，避免重复与噪声）。选区 SHALL NOT 被自动注入——选中片段一律经「摘录引用卡片」手势显式策展后进入上下文。待注入的自动上下文 SHALL 在 composer 底栏的上下文标签里以可核对的形式呈现（文件路径 + 视口行范围），与模型 / 模式选择器同排，Alex 发送前可见；MUST NOT 再在输入框上方独占一行。

#### Scenario: 选区注入

- **WHEN** 在编辑器中选中一段文字后唤起面板并直接提问（未使用摘录手势）
- **THEN** 模型收到的消息不包含该选区内容（选区不再自动注入，需经「摘录到对话」手势显式策展为引用卡片）；composer 底栏的上下文标签只显示文件路径与视口行范围

#### Scenario: 无选区时注入视口

- **WHEN** 无选区唤起面板，且消息不含引用卡片
- **THEN** 注入内容为当前视口的**行范围**（起止行号），不含该范围的原文；且 chip 标明注入的是视口而非选区

#### Scenario: 携带卡片时跳过视口

- **WHEN** 消息携带至少一张引用卡片
- **THEN** 该条消息不附加视口行范围注入；引用卡片对应的 `<quote>` 块即该消息的编辑器上下文

### Requirement: 工具调用呈现

工具调用 SHALL 以步骤清单形态呈现于当前 agent 消息块内：运行中的调用 SHALL 显示运行中行（脉冲指示 + 调用名），完成的调用 SHALL 翻为完成行（✓ 图标 + 结果摘要）；同一轮次的多次调用 SHALL 累积为有序多行清单。轮次结束后，含两行及以上的清单 SHALL 折叠为一行摘要（「N 个工具调用 · 全部完成」），摘要 SHALL 可点击展开回看全部步骤行；单行清单 SHALL 保持展开。折叠摘要行 SHALL 是 Agent 区块内与 Thinking 折叠头同级的折叠项：与 `.lumir-hp-think-head` 同左起点（±1px）、同行高 22px、同字号 / 文字色 / gap / chevron 尺寸与旋转样式，并共用同一份折叠头样式来源；工具块 MUST NOT 带上下 hairline 或横向分隔线，MUST NOT 形成横跨 pane 的独立区段。若存在横向分隔线，只允许位于轮次之间，Agent 消息块内部 MUST NOT 出现。展开后步骤行与附属内容 MUST NOT 超出 Agent 消息块的阅读栏。快照恢复的历史轮次 SHALL 按同口径重建清单与折叠态。组摘要的计数 SHALL 只计真实工具调用行；
Web 调用的结果健康摘要与默认关闭的审计详情 SHALL 作为该调用的附属内容，MUST NOT 计为另一次
调用、MUST NOT 影响单行 / 多行判定。点击摘要展开回看时，各调用的审计详情 SHALL 保持默认关闭
（组开合 MUST NOT 改写各详情自身的展开态）。

#### Scenario: 进行中清单

- **WHEN** agent 轮次中发生工具调用（started → done）
- **THEN** 当前 agent 消息内出现步骤行：started 时为运行中行（脉冲指示），done 时该行翻为完成行（✓ + 结果摘要）；多次调用按到达次序逐行累积

#### Scenario: 完成后折叠与回看

- **WHEN** 一轮含两次及以上工具调用的轮次结束
- **THEN** 清单折叠为一行摘要（含调用数）；点击摘要展开回看全部步骤行，再点收回

#### Scenario: 单行不折叠

- **WHEN** 一轮只含一次工具调用的轮次结束
- **THEN** 该步骤行保持展开可见，不出现摘要行

#### Scenario: Web 审计不计入调用数

- **WHEN** 一轮内只有一次 Web 工具调用，或先后发生两次真实工具调用且每次各带一个审计详情
- **THEN** 单调用不出现组摘要；两次调用仍折叠为「2 个工具调用」；展开组后各审计详情仍默认关闭

#### Scenario: 折叠行与 Thinking 折叠头同缩进同样式且无分隔线

- **WHEN** 同一 Agent 消息内同时有思考折叠行与含两次及以上调用的工具折叠摘要行
- **THEN** 两条折叠头的左缘差 ≤1px，计算高度同为 22px，字号、文字色、gap、chevron 尺寸与收起态旋转角度一致，
  且 hover 后文字色变化一致；`.lumir-hp-tools` 的上下边框均为 0，Agent 消息内部不出现横向分隔线

#### Scenario: 工具折叠行归属 Agent 消息块

- **WHEN** 一轮回复有两段以上工具调用，并夹有正文
- **THEN** 每个工具折叠行都在该轮同一个 `.lumir-hp-msg-assistant` 内，按发生顺序与正文段交错；
  transcript 的轮次之间才允许有分隔线，工具块不把它们隔成多条带独立 `Agent` 角色的消息

### Requirement: Harness composer、空态与运行提示排版

composer 输入 SHALL 以 `calc(var(--fs-body) * var(--lumir-hp-scale, 1))` 与 `var(--lh-chat)` 呈现，默认
计算值为 15px/1.58；min-height SHALL 为 48px，padding SHALL 为 10/12/4px。placeholder SHALL 取
`--text-2`，top / left 分别为 10/12px，与首行输入位置一致。composer SHALL 随内容自动增高，常规态高度上限
SHALL 为 harness pane 高度（`.lumir-harness` 的计算高度）的 40%（±1px）；内容超出上限时 SHALL 在输入框
内部纵向滚动，MUST NOT 增高 pane 或把控制行推出可视区。控制行 SHALL 提供可键盘聚焦的输入框展开 / 收起钮：
常规态点击后输入框 SHALL 撑到同一 pane 高度的 80%（±1px），展开态再点同钮 SHALL 回到常规态的自适应高度；
钮 SHALL 带与当前状态一致的 `aria-expanded` 与随语言切换的可读名 / 悬停提示。发送成功后输入框 SHALL
回到常规态；发送被拒或草稿仍在时 MUST NOT 改变当前展开态。展开 / 收起 MUST NOT 清空或
改写草稿、引用 / 图片 / 消息摘录卡片、光标与选区或撤销历史；焦点、CodeMirror 文本 / 选区 / IME 与发送行为
MUST NOT 因本 change 改变。窗口或 pane 高度变化后，两档高度上限 SHALL 随 pane 高度重算。
composer 外侧 padding 不变；composer 输入区 SHALL 与 transcript 阅读栏同宽同位（左右缘各 ±1px），内容区
不足栏宽时随 pane 可用宽伸缩。

上下文标签 SHALL 位于 composer 控制行内、与模型与模式选择器同一行，MUST NOT 再在输入框上方独占一行。
标签沿用既有取值（文件路径 + 视口行范围，或既有的无上下文 / 受保护文案），单行显示、超出可用宽度时
省略，完整文本保留在悬停提示；MUST NOT 挤出、遮挡或换行拆开同一行的其它控件。
控制行放不下完整的「文件 · 行范围」时，标签 SHALL 降级为只显示文件名（不含目录、不含行范围、不含前缀），
其悬停提示与读屏名 SHALL 保留完整文本（完整路径 + 行范围）；连文件名的最小可读宽度都放不下时，标签 SHALL 仍保留
CSS 的最小宽度并省略，MUST NOT 隐藏（控制行溢出由其他控件让位或既有窄板行为承担）。「当前文件受权限策略保护，
未注入」与「无上下文」两态 SHALL 在任何宽度下都可见（可单行省略），MUST NOT 隐藏或降级。（Alex 2026-12-17 裁决）

空态容器 SHALL 保持既有居中位置与 24px padding，空态内容的字号、颜色与排布 SHALL 采用与 content pane
「使用小贴士」列表同一份样式来源和结构（可见标题、两位编号、标题、说明、右侧快捷键 token），MUST NOT
另立第二份平行样式数值。空态只显示「Harness 空态 tips 与显式新建会话焦点」规定的两条 tips；MUST NOT
引入大卡片、按钮、输入框或新的视觉层。运行阶段提示 `.lumir-hp-stage` SHALL 取 `--text-2`；其位置、
既有不定态进度、动画与交互不变，进度区移动明确不属于本 requirement。

有序承接 SHALL 固定为 `fix-harness-approval-visibility-nov23` → 本 change →
`move-harness-progress-to-output-tail-nov23`。前置审批可见性 change 未归档且 `--archived` 审计未 PASS 时，
本 change MUST NOT 施工；前置阶段色 `--text-3` 由本 change 改为 `--text-2`。本 change 未归档、审计未 PASS
且新 idle 基线未经 Alex 批准落盘时，后续尾行 change MUST NOT 施工。后续 change SHALL 继承本 change 的
阶段 `--text-2`、16px gap、`16px 16px 12px` transcript padding 与空态排版，不得恢复旧值。

后续尾行 change 若仍取 2px 净间距，SHALL 把旧 `calc(var(--sp-2) - var(--sp-4))` 重算为
`calc(var(--sp-2) - var(--sp-8))`；仅在后续 change 把空态改为绝对定位时，四边 SHALL 按新 transcript
padding 取 `top/right/left:var(--sp-8); bottom:var(--sp-6)`，并继承 13px/1.58、`--text-2`、24px padding。
其“idle 零漂移”SHALL 只相对本 change 后的新 idle 基线判定。

#### Scenario: composer 默认计算值与 placeholder 对齐

- **WHEN** composer 为空并随后输入首行文字
- **THEN** 输入计算字号 / 行高为 15px / 23.7px、min-height 为 48px、padding 为 10px 12px 4px；
  placeholder top/left 为 10px/12px、颜色为 `--text-2`，与首行行位一致；输入后 placeholder 退场，
  空态与首行输入态不出现异常高度跳变

#### Scenario: composer 不被 720px 封顶

- **WHEN** 分别在 1200×800、1800×900、2400×1000 视口打开 Harness（默认跟随，编辑器栏宽 760），再把编辑器栏宽
  调到 1000
- **THEN** composer 外侧 padding 为 12px 16px 16px；1200 组 composer 随 pane 可用宽伸缩，宽 / 超宽组 composer 输入区
  左右缘与阅读栏左右缘一致（±1px），栏宽 1000 时同步变为 1000px；输入、模型 chip、模式 chip、上下文标签、
  ctx 读数、展开钮与发送钮均在 composer 内，无横向控制行溢出或遮挡

#### Scenario: 空态与运行提示只改指定排版

- **WHEN** 分别查看空会话与工具循环进行中的 Harness
- **THEN** 空态容器保持既有居中位置与 24px padding；容器内只显示共享「使用小贴士」列表样式的两条 tips（无按钮 /
  输入框、旧长提示文字与 Quote to chat 不在场），各项计算样式与 content pane tips 对应项一致；阶段提示为
  `--text-2`，不定态进度与阶段位置、动画和运行行为保持原样

#### Scenario: 后续尾行 change 按本 change 的新几何承接

- **WHEN** 前置审批可见性 change 和本 change 已依次归档且审计 PASS，本 change 的新 idle 基线已获 Alex
  批准并落盘，随后 `move-harness-progress-to-output-tail-nov23` 开始施工
- **THEN** 尾行阶段提示继承 `--text-2`，不恢复 `--text-3`；2px 净间距按 16px gap 使用
  `calc(var(--sp-2) - var(--sp-8))`；空态绝对定位四边使用 `sp-8/sp-8/sp-6/sp-8`，并继承本 change 的
  13px/1.58、`--text-2`、24px padding；其 idle 对拍使用本 change 后的新基线，不使用旧 8px gap、
  `8/8/4px` transcript padding 或旧空态配方

#### Scenario: composer 随内容增高并在 40% 上限内滚动

- **WHEN** 逐行输入或粘贴内容直至超过 harness pane 高度的 40%，再删除内容
- **THEN** 未超限时 `.lumir-hp-composer` 高度随内容增长而增大且无内部纵向滚动；达到 40% 上限（±1px）后高度
  不再增长，`scrollHeight > clientHeight` 且计算 `overflow-y: auto`；删除内容后高度回落；改变 pane 高度后
  上限按新 pane 高度重算，pane 自身高度不因输入而改变

#### Scenario: 展开 / 收起输入框

- **WHEN** 在内容不足 40% 与超过 40% 两种状态下点击底栏的展开钮，再点同钮（含键盘聚焦后触发）
- **THEN** 展开后 `.lumir-hp-composer` 高度为 pane 高度的 80%（±1px），内容超过该上限时在输入框内部滚动；
  展开钮 `aria-expanded=true`、可读名为「收起输入框」；再点后回到常规态自适应高度（≤40%）、
  `aria-expanded=false`、可读名为「展开输入框」；切换前后草稿文字、卡片、光标 / 选区与撤销历史不变

#### Scenario: 上下文标签进入底栏并与模型 / 模式选择器同排

- **WHEN** 打开有当前文件的 Harness，并在 1200×800 默认 1:1 pane 下查看 composer 控制行
- **THEN** `.lumir-hp-chip` 位于 `.lumir-hp-ctl` 内、与模型与模式 chip 同一行（垂直中心差 ≤1px），
  `.lumir-hp-composer-box` 上方不再有独立一行上下文；标签单行省略且 `title` 含完整路径；控制行无横向溢出、
  各控件互不重叠

#### Scenario: 窄宽度下上下文标签降级为文件名

- **WHEN** 底栏可用宽度不足以显示完整「文件 · 行范围」
- **THEN** 标签仍在场并只显示文件名（无目录、无「上下文：」前缀、无行范围），`title` 与读屏名为完整文本；
  受保护与无文件两态在最窄宽度下仍可见；ctx 读数、展开钮、发送钮互不重叠


### Requirement: Harness 空态 tips 与显式新建会话焦点

Harness 面板在空 transcript 时 SHALL 显示与 content pane「使用小贴士」列表同样式、同结构的动作 tips：
可见标题「使用小贴士」+ 有序列表，每项含两位编号、标题、说明与右侧快捷键 token；只保留两条，顺序固定为
「Harness 面板」（⌘⇧A，`harness.toggle`；说明「展开或收起。」）与「Harness 会话」（⌘⇧H，`harness.sessions`；
说明「选择并切换。」），MUST NOT 再出现「Select text → Quote to chat」条目或其他 tips。键位字形 SHALL
从产品默认绑定表派生（tips 展示档可用修饰键间距），MUST NOT 在面板源码硬编码字形。结构 / 样式 SHALL
复用 content pane tips 的同一份来源（标题、编号、标题层级、说明、快捷键与容器查询退让）及相同的
读屏语义（由可见 `h2` 命名的 `role=region`、列表与 `h3` 条目标题），MUST NOT 另写一份平行样式；沿用
`.lumir-hp-empty` 的既有居中位置与 24px padding，MUST NOT 引入大卡片、营销式空态、按钮或输入框；
旧的长提示文案 MUST NOT 再上屏。tips 文案 SHALL 随界面语言重取，MUST NOT 保留旧语言快照。

用户通过标题栏 harness 段显式新建会话时，在 `harness_new_session` 成功、发起时的 view 世代与
vault 仍匹配、且既有 `preserveComposerAcrossSessionSwitch` 执行后，系统 SHALL 把焦点交给 composer。
该焦点移交 MUST NOT 清空或重建 composer 的文字、引用 / 图片 / 消息摘录卡片、Skill 引用、光标或
撤销历史；下一次发送仍进入新会话。失败回包、迟到回包（view 世代已前进）、切 vault、恢复 / 切换
历史会话与面板销毁路径 MUST NOT 抢焦点。

#### Scenario: Harness 空态显示紧凑 tips

- **WHEN** 打开 Harness 面板且 transcript 为空
- **THEN** 空态显示「使用小贴士」标题与恰好两条列表项（01 Harness 面板、02 Harness 会话）：两位编号、标题、
  说明与右侧快捷键 token 的结构和计算样式与 content pane 的 tips 对应项一致；键位由默认绑定表派生为
  ⌘⇧A 与 ⌘⇧H；Quote to chat 条目不在场；没有按钮、输入框或大卡片

#### Scenario: 空态 tips 与 content pane tips 逐项同样式

- **WHEN** 在同一主题与缩放档下分别渲染 Harness 空态两条 tips 与 content pane 的「使用小贴士」列表
- **THEN** 两处标题、编号、条目标题、说明、快捷键的计算字号、字重、颜色、行高、对齐与窄宽退让一致；
  Harness 空态只有两条，content pane 为六条

#### Scenario: 显式新建成功后 composer 获得焦点

- **WHEN** composer 已有文字 / 卡片 / Skill 引用 / 撤销历史，用户点击「新会话」并等到成功回包
- **THEN** transcript 清空，composer 的内容与 history 原样保留，焦点落在 composer；下一次发送进入
  新会话

#### Scenario: 失败 / 迟到 / 历史恢复不抢焦点

- **WHEN** `harness_new_session` 失败，或回包到达前已切 vault / 恢复历史会话，或在历史会话浮层
  选择一项恢复
- **THEN** 焦点留在触发控件或当前视图，MUST NOT 被交回 composer；文档、composer 内容与草稿不变

### Requirement: deny 路径对 agent 不可见

命中 `deny` 的路径 SHALL 对 agent 不可见，内容 MUST NOT 进入模型上下文：`vault_read`、`vault_patch`（含批准预览）、`vault_move` 的源与 `vault_delete` 命中时 SHALL 返回与目标不存在相同的错误码与文案（`fs_not_found`）；路径的某个前缀命中 `deny` 时（含穿过 `deny` 文件的 `finance/q3.md/x`、穿过 `deny` 区里符号链接的形态）同样 SHALL 返回同一个 `fs_not_found`，MUST NOT 暴露「不是目录」「路径逃逸」这类与不存在不同的错误；`vault_move` 的源与 `vault_delete` 的目标是目录且其子树里有任一条目命中 `deny` 时 SHALL 返回 `policy_denied_path`（不区分是哪一条；否则移走祖先目录即可把受保护内容搬出路径锚定的模式）；`vault_create` 的目标与 `vault_move` 的目的地命中时 SHALL 返回 `policy_denied_path`，且 MUST NOT 区分目标是否已存在；`vault_list` 与 `vault_search` 的结果 MUST NOT 出现命中路径（目录命中时整棵子树不出现）。会话装配时，vault 根 `AGENTS.md` / `AGENTS.local.md` 命中 SHALL 按不存在处理（装配清单记 `exists:false`）；vault skill 根下命中的 skill MUST NOT 进入索引，`skill_load` MUST NOT 读取命中文件，且其路径解析 SHALL 先 canonicalize 再做 skill 根内判定（符号链接指向根外时拒绝）；`<vault>/.lumir/agents/**` 下命中的子代理定义 MUST NOT 进入清单，执行期重读正文前 SHALL 再判一次。图片语义命名的来源文件命中时 SHALL 返回 `skipped` 且不发出模型请求。当前 TAB 文件命中时，编辑器上下文（路径与视口行范围）SHALL 整段不注入，composer 底栏的上下文标签 SHALL 显示「当前文件受权限策略保护，未注入」。用户经摘录手势显式附加的内容不受本 requirement 约束。deny 约束的是 agent 的读取，用户在编辑器与文件树里的操作（打开、保存、重命名、删除、新建）不受影响。vault 之外的 user-wide AGENTS、user-wide skill 与配置目录下的子代理定义不在 `deny` 的作用范围内。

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
- **THEN** 发给模型的消息不含该文件的路径与视口行范围；composer 底栏的上下文标签显示「当前文件受权限策略保护，未注入」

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
