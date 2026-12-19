## MODIFIED Requirements

### Requirement: 上下文注入与可见性

唤起对话时，系统 SHALL 自动组装当前编辑器上下文随对话注入：当前 TAB 的 vault 相对路径 SHALL 始终注入；消息未携带引用卡片时 SHALL 注入活跃编辑器 pane 的视口**行范围**（起止行号，chip 标明注入的是视口），且 MUST NOT 注入该范围的原文（原文随每条消息进上下文太冗余）；消息携带引用卡片时 SHALL 跳过视口注入（用户已显式策展，避免重复与噪声）。选区 SHALL NOT 被自动注入——选中片段一律经「摘录引用卡片」手势显式策展后进入上下文。待注入的自动上下文 SHALL 在 composer 底栏的上下文标签里以可核对的形式呈现（文件路径 + 视口行范围），与模型 / 模式选择器同排，Alex 发送前可见；MUST NOT 再在输入框上方独占一行。

上下文标签的可见文本 MUST NOT 带「Context: 」/「上下文：」前缀：正常态为「{路径} · 视口 {from}–{to} 行」/「{path} · viewport lines {from}–{to}」，携带引用卡片时为「{路径}」/「{path}」，无文件时为「未打开文件」/「No file open」；受保护态沿用既有 D1235 文案不变。路径按既有折叠口径（`collapseMiddleDirs`）显示；窄宽度降级为文件名、受保护态与无文件态任何宽度可见的既有行为不变。

标签的 `title` 与读屏名 SHALL 改为功能说明，必须说清只发送路径与行号、不发送文件内容、模型需要时自行读取（模型读取工具为 `vault_read`）：正常态为「发送时告诉模型你在看哪里：{完整路径} 第 {from}–{to} 行。只发送路径与行号，不发送文件内容；模型需要时会自行读取。」；携带引用卡片态为「发送时告诉模型当前文件：{完整路径}。只发送路径；你摘录的内容会随消息一起发送。」（用户界面不出现「引用卡片」这个内部词）；无文件态为「打开文件后，发送时会告诉模型你正在看的文件和位置。」。正常态、携带引用卡片态与无文件态的 `title` 与 `aria-label` SHALL 均为该说明；受保护态保持 D1235 不变。实际注入面见 `src/harness-context.ts` 头注释与 M412：自动上下文只有路径与视口行范围，MUST NOT 注入该范围原文；ctx 用量读数（D334 / D335 一类）不改。

#### Scenario: 选区注入

- **WHEN** 在编辑器中选中一段文字后唤起面板并直接提问（未使用摘录手势）
- **THEN** 模型收到的消息不包含该选区内容（选区不再自动注入，需经「摘录到对话」手势显式策展为引用卡片）；composer 底栏的上下文标签只显示文件路径与视口行范围

#### Scenario: 无选区时注入视口

- **WHEN** 无选区唤起面板，且消息不含引用卡片
- **THEN** 注入内容为当前视口的**行范围**（起止行号），不含该范围的原文；且 chip 标明注入的是视口而非选区

#### Scenario: 携带卡片时跳过视口

- **WHEN** 消息携带至少一张引用卡片
- **THEN** 该条消息不附加视口行范围注入；引用卡片对应的 `<quote>` 块即该消息的编辑器上下文

#### Scenario: 上下文标签可见文本无前缀

- **WHEN** 有打开文件且消息未携带引用卡片，查看 composer 底栏的上下文标签
- **THEN** 可见文本为「{路径} · 视口 {from}–{to} 行」/「{path} · viewport lines {from}–{to}」，
  不带「Context: 」/「上下文：」前缀；消息携带引用卡片时仅「{路径}」/「{path}」；无文件时为
  「未打开文件」/「No file open」；受保护态仍是 D1235 原文

#### Scenario: 上下文标签的悬停与读屏名说明只发路径与行号

- **WHEN** 分别在有文件（未带卡片）、携带引用卡片、无文件三态下悬停上下文标签或读屏聚焦它
- **THEN** `title` 与读屏名是功能说明，含完整路径与行范围（适用态），明确「只发送路径与行号，
  不发送文件内容；模型需要时会自行读取」；带摘录态说明「只发送路径；你摘录的内容会随消息一起
  发送」且不出现「引用卡片」字样；无文件态说明打开文件后会告诉模型正在看的文件和位置；
  这些说明 MUST NOT 与可见文本相同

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
标签的可见文本 MUST NOT 带「Context: 」/「上下文：」前缀：正常态为「{路径} · 视口 {from}–{to} 行」/
「{path} · viewport lines {from}–{to}」，携带引用卡片时为「{路径}」/「{path}」，无文件时为
「未打开文件」/「No file open」；受保护态沿用既有 D1235 文案。单行显示、超出可用宽度时省略；
`title` 与读屏名 SHALL 是功能说明（含完整路径与行范围，说清只发送路径与行号、不发送文件内容、
模型需要时自行读取；口径见「上下文注入与可见性」），MUST NOT 复用可见文本；MUST NOT 挤出、遮挡或换行
拆开同一行的其它控件。
控制行放不下完整的「文件 · 行范围」时，标签 SHALL 降级为只显示文件名（不含目录、不含行范围），
其 `title` 与读屏名仍是上述含完整路径与行范围的功能说明；连文件名的最小可读宽度都放不下时，标签 SHALL 仍保留
CSS 的最小宽度并省略，MUST NOT 隐藏（控制行溢出由其他控件让位或既有窄板行为承担）。「当前文件受权限策略保护，
未注入」（D1235）与「未打开文件」两态 SHALL 在任何宽度下都可见（可单行省略），MUST NOT 隐藏或降级。（Alex 2026-12-17 裁决）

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
  `.lumir-hp-composer-box` 上方不再有独立一行上下文；标签单行省略，`title` 是含完整路径与行范围的功能说明；
  控制行无横向溢出、
  各控件互不重叠

#### Scenario: 窄宽度下上下文标签降级为文件名

- **WHEN** 底栏可用宽度不足以显示完整「文件 · 行范围」
- **THEN** 标签仍在场并只显示文件名（无目录、无行范围），`title` 与读屏名是含完整路径与行范围的功能说明；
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
  Harness 空态只有两条，content pane 为四条

#### Scenario: 显式新建成功后 composer 获得焦点

- **WHEN** composer 已有文字 / 卡片 / Skill 引用 / 撤销历史，用户点击「新会话」并等到成功回包
- **THEN** transcript 清空，composer 的内容与 history 原样保留，焦点落在 composer；下一次发送进入
  新会话

#### Scenario: 失败 / 迟到 / 历史恢复不抢焦点

- **WHEN** `harness_new_session` 失败，或回包到达前已切 vault / 恢复历史会话，或在历史会话浮层
  选择一项恢复
- **THEN** 焦点留在触发控件或当前视图，MUST NOT 被交回 composer；文档、composer 内容与草稿不变
