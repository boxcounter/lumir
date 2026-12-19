## MODIFIED Requirements

### Requirement: 按 vault 持久化标签列表

系统 SHALL 为每个 vault 持久化「上次打开的标签列表」：有序的 vault 相对路径 + 激活项，按注册项稳定 id 键控，MUST NOT 存绝对路径（vault 重定位后相对路径仍然有效；相对路径是既有标签模型的口径）。同一份文件还记录每个 pane 的 pin 状态与 pin 顺序（形状与规则见「按 vault 持久化 pane 布局」；MUST NOT 另建状态文件）。**本文件**的持久化内容 MUST NOT 包含未保存内容、撤销史与光标位置（决策 3「只恢复标签列表」）；滚动位置不落在本文件里——它由「按 vault 持久化阅读位置」另存一份（不共用文件的理由：标签文件的写入触发点是标签集合变化，把随滚动改写的位置混进去会让每一次滚动牵动「打开哪些标签」这个关键状态）。**每一个有路径的 vault 内标签 SHALL 被持久化**：本版标签只有一种形态，「预览（临时）标签不入盘」这一分类随 change `preview-tab-removal` 退场（M254，Alex 2026-09-27 的斜体反馈）——MUST NOT 存在「有的 vault 内标签不入盘」这种例外；**唯一例外是 `quick-open` 打开的 vault 外只读标签**（它没有 vault 相对路径、不参与保存与恢复，见 `quick-open` 与 `multi-tabs` 的「打开语义」）：这类标签 MUST NOT 入盘，也 MUST NOT 出现在列表行的标签数里；它们不能 pin（见 `multi-tabs` 的「pin 标签的固定位置与生命周期」）。除这一条例外，列表行摘要里的标签数 SHALL 等于将被恢复的标签数。系统 SHALL 在标签集合 / 标签顺序 / pin 状态 / pin 顺序 / 激活项变化后落盘（可防抖），并在切换 vault 前与退出前 flush 待写内容（MUST NOT 只依赖防抖定时器）。落盘 SHALL 用临时文件 + rename 原子替换。写失败 SHALL 降级为 warning（与 `last_vault` 写失败同口径），MUST NOT 拦停用户动作，也 MUST NOT 影响 vault 打开的成功语义。会话数据 MUST NOT 与注册项存在同一个文件里（注册项解析失败会被既有读取路径当作无效项跳过，把易变的界面状态混进身份文件会扩大身份丢失面，见 design §2）。会话文件缺失或损坏 SHALL 等价于「没有标签历史」，MUST NOT 影响 vault 在列表中的存在、打开与治理。

#### Scenario: 只存路径与激活项

- **WHEN** 用户在某个 vault 里打开若干文件、滚动、编辑后未保存即切走
- **THEN** 落盘的只有有序的相对路径、激活项与 pin 状态 / pin 顺序；未保存内容、撤销史与光标都不在盘上；滚动位置不在本文件里（见「按 vault 持久化阅读位置」）

#### Scenario: 预览标签不入盘

- **WHEN** 某 vault 里打开了三个文件（其中有从未编辑过的、也有刚打开就被编辑过的）
- **THEN** 三个标签**都**在落盘列表里，列表行摘要显示 3（M254 起标签只有一种形态——「不入盘」这一分类已随 change `preview-tab-removal` 退场；本 scenario 的名字保留自 M163，改名通道是整条 Requirement 移除 + 新增承接条，理由见该 change 的 design §三，断言因此收敛成上面这条「一个都不少」）

#### Scenario: 切换前 flush

- **WHEN** 标签刚发生变化（防抖窗口未到）时用户就切换 vault
- **THEN** 当前 vault 的标签列表在切换前落盘，切回来时恢复的是变化后的列表

#### Scenario: 写失败只降级

- **WHEN** 会话落盘失败（磁盘只读 / 空间不足等）
- **THEN** 记一条 warning，切换与打开照常完成，用户不被拦下

#### Scenario: 会话损坏等价于无历史

- **WHEN** 某 vault 的会话文件损坏或不存在
- **THEN** 该 vault 在列表里照常显示（标签数按 0 / 无历史呈现），打开它时不恢复任何标签，其余功能不受影响

#### Scenario: 外部只读标签不入盘、不计入标签数

- **WHEN** 某个 vault 里开着两个 vault 内标签与一个 vault 外只读标签，用户切换到另一个 vault
- **THEN** 落盘的标签列表只含那两个 vault 内标签（顺序不变），列表行摘要显示 2；切回来时不恢复外部
  只读标签，也 MUST NOT 因它给出「文件已删除」一类的跳过提示；外部只读标签不能 pin（见 `multi-tabs`），因此也不会产生 pin 状态或 `pinned` 条目

#### Scenario: pin 状态随标签列表持久化

- **WHEN** 某 vault 里把一个标签 pin 后立即切换 vault（防抖窗口未到）
- **THEN** 切换前该 vault 的会话文件已落盘该标签的 pin 状态与 pin 顺序；切回后该标签仍 pin 在
  显示顺序最左；未保存内容、撤销史与光标仍不入盘

### Requirement: 装载后恢复标签列表

每一次 vault 装载成功后（切换、新增后、启动恢复完成）系统 SHALL 按该 vault 的标签列表恢复标签：**标签的建立与文档内容的装载 SHALL 分成两步**，装载的等待时间 MUST NOT 随标签数线性增长。

**第一步（标签的建立，当帧）**：系统 SHALL 在装载完成的那一帧内，按存储口径为列表里每个条目建立起标签——标签的存在、路径、pin 状态与 pin 顺序、显示顺序（pinned 组按 pin 顺序在前、未 pin 组按打开顺序在后）与随后的激活项 SHALL 与存储一致（pin 的显示顺序见 `multi-tabs` 的「pin 标签的固定位置与生命周期」），MUST NOT 复用同一个标签就地替换（那会让列表只剩最后一个）。标签栏（含路径标题）与会话快照在此刻即为完整列表所应有的样子。

**第二步（文档内容的装载）**：

- 存储的激活项的文档内容 SHALL 在装载完成时装载；
- 其余标签的文档内容 SHALL 在该标签**首次成为前台**时装载（推荐案；若裁决取整批并发案，则 SHALL 在标签栏重建后并发发起装载，最终结果 MUST NOT 与逐标签串行的结果不同）；
- 内容的装载 SHALL 走既有打开链路（`openFile`），标签的建立 SHALL 走既有的会话创建路径，本 change MUST NOT 新增装载通道。

激活项不可用（不在列表里 / 文件缺失）时 SHALL 退化为第一个可打开的标签。会话里的条目若不是一个合法的 vault 相对路径（绝对路径 / 含 `..` / 越出 vault），SHALL 被丢弃且 MUST NOT 被打开——会话文件落在配置目录、是可被手工修改的面，ADR 0003 的边界不因它放宽。某个文件已不在 vault 内时 SHALL 跳过它并给**一次**计数提示（MUST NOT 逐个报错），跳过计数 SHALL 在装载完成时给出（MUST NOT 因为内容推迟装载而推迟或消失）；被跳过条目若在 `pinned` 里存在，其 pin 条目 SHALL 一并丢弃，其余 pin 标签的相对顺序不变，MUST NOT 留下悬空 pin 条目。**「在不在 vault 内」的判据 MUST NOT 只看装载时的枚举条目集**：被 vault 自己的 VCS 忽略声明挡住、因而未进枚举结果的条目（在文件树里可见、可打开，见 fs-io「全类型递归枚举」的用户规则档）同样是 vault 内文件——装载时 SHALL 对「不在条目集里」的会话条目做一次**批量** vault 内存在探测（fs-io「vault 内路径存在探测」，只探测、不改写任何文件），存在即照常恢复；探测失败时 SHALL **同批同参重试一次**，仍失败才按「都不存在」降级并计入跳过计数；探测的代价上界是会话条目的条数、**每次尝试**都是一次 IPC 往返（稳态一次，首次失败后至多两次）；全部标签都不在 vault 内时 SHALL 呈空 vault 首入态（标签栏隐藏 + 一句引导）。

**未装载标签的语义**：内容尚未装载的标签 MUST NOT 被当作 dirty（内容没有进入内存，不存在可丢的修改），MUST NOT 拦住「切换 vault」「退出」这类 dirty 前置门，SHALL 被「保存全部脏标签」跳过。它的一段时间内没有内存镜像的后果（外部改写要等到首次装载才被发现、且不构成覆盖风险）如实记为本 requirement 的已知边界。

MUST NOT 恢复光标位置与撤销史；滚动位置不在本 requirement 内——装载内容的动作走的是 `multi-tabs` 的「打开文档时恢复上次阅读位置」，因此每个标签各自回到它上次的位置（时间点随内容的装载时机后移，可观察结果不变）。恢复 SHALL NOT 阻塞首帧与界面可交互性。启动恢复路径上的标签恢复 SHALL 应用在启动恢复完成、vault 装载之后，MUST NOT 挂在恢复线程或 `open_vault` 内；用户已在恢复期间成功装载了别的 vault 时（`startup-restore-off-main-thread` 的让位规则），本次恢复的标签列表 SHALL 一并被丢弃。恢复进行中（`restore_pending` 为 `true`）MUST NOT 恢复任何标签。

#### Scenario: 切回恢复标签列表与激活项

- **WHEN** 用户在 A 里开着三个文件（激活项是第二个）后切到 B，随后切回 A
- **THEN** 装载完成的那一帧标签栏就是三个标签（顺序与存储一致，激活项是第二个），A 的会话快照仍是三条；第二个标签的正文已就位，另外两个的正文在各自被点开时出现并回到各自上次的阅读位置

#### Scenario: 固定标签语义

- **WHEN** 某 vault 的上次列表有三个标签，装载后用户 **⌘-点击** 文件树里的另一个文件
- **THEN** 三个恢复出来的标签都保留（它们各占一个标签），新文件另开一个标签——`multi-tabs` 的
  「打开语义」规定普通点击 = 当前标签就地打开，本场景要验的是「恢复出来的标签不会被一次
  ⌘-点击新开挤掉」，因此手势取新标签意图

#### Scenario: 未装载标签不拦住切换与退出

- **WHEN** 某 vault 的标签栏里有若干尚未装载内容的标签，用户直接切换到另一个 vault
- **THEN** 切换不被拦下（它们不是 dirty），「保存全部脏标签」跳过它们；该 vault 的会话快照仍是完整的标签列表（MUST NOT 被截断成只存在于内存里的那几个）

#### Scenario: 跳过缺失文件并提示一次

- **WHEN** 上次列表里的某个文件已被删除或移出 vault
- **THEN** 该文件被跳过并计入一次计数提示（在装载完成时给出），其余标签照常建立，MUST NOT 逐个报错

#### Scenario: 全部标签都不可用

- **WHEN** 上次列表里的文件全部不在 vault 内
- **THEN** 标签栏隐藏，正文给出空 vault 的引导（不伪造内容）

#### Scenario: 会话里的越界条目不被打开

- **WHEN** 某 vault 的会话文件里含一个绝对路径或带 `..` 的条目（例如被手工改过）
- **THEN** 该条目被丢弃并按不可用跳过，其余标签照常恢复，MUST NOT 打开 vault 之外的文件

#### Scenario: 装载的等待不随标签数增长

- **WHEN** 某个 vault 的会话里有 40 个标签，用户切到它
- **THEN** 界面上「标签栏齐 + 激活标签的正文可用」这件事在装载完成后即刻成立，MUST NOT 等到 40 个标签的正文都装载完才结束等待

#### Scenario: 恢复出的标签各自回到各自的位置

- **WHEN** 上次退出时开着若干标签且其中两个读到了中部，本次启动完成 vault 装载并按列表恢复标签
- **THEN** 各标签在它的内容被装载时回到它上次的位置，互不串位；没有历史的标签从篇首开始

#### Scenario: 启动恢复完成后才恢复标签

- **WHEN** 启动时 `last_vault` 指向的 vault 的恢复仍在进行
- **THEN** 界面呈恢复中态、没有任何标签被恢复；恢复完成并装载 vault 之后，该 vault 的标签列表才被恢复

#### Scenario: 用户抢先切换则丢弃本次恢复的标签

- **WHEN** 启动恢复进行中用户已成功装载了另一个 vault
- **THEN** 本次启动恢复的结果（含它的标签列表）整体被丢弃，界面保持用户在用的那个 vault

#### Scenario: 被忽略规则挡住但仍可见的文件照常恢复

- **WHEN** 上次会话里开着一个位于惰性目录（如 `.gitignore` 声明的 `.local/`）中的文件，而它不在装载时的枚举条目集里
- **THEN** 该文件照常被恢复（标签回来、内容可装载），MUST NOT 被计成「已删除」的跳过项；确实不存在的条目仍计入跳过计数

#### Scenario: 恢复 pin 状态与显示顺序

- **WHEN** 某 vault 的上次会话里某 pane 的 `tabs` 为 `["a.md","b.md","c.md"]`、`pinned` 为 `["c.md","b.md"]`、激活项为 `a.md`，装载该 vault
- **THEN** 装载完成那一帧的标签栏显示 `c.md`、`b.md`、`a.md`（前两个为 pinned，按 pin 顺序），
  激活项仍是 `a.md`（未 pin，显示在末尾）；三个标签的 pin 状态与内容装载顺序符合存储

### Requirement: 按 vault 持久化 pane 布局

系统 SHALL 为每个 vault 持久化「上次打开的内容区 pane 布局」，**扩展** vault-sessions 会话文件（与「按 vault 持久化标签列表」同一份 per-vault 文件，MUST NOT 另建状态文件）：

- `panes`：数组，每元素为该 pane 的 `{tabs: 有序 vault 相对路径[], pinned: 有序 vault 相对路径[], active: 相对路径}`——per pane 的标签列表（`tabs` 保持打开顺序：标签各一次、不因 pin 重排；v1 至多两个元素）、pin 列表（`pinned` 是 `tabs` 的子集，按 pin 顺序：先 pin 的在前）与激活项。条目的路径校验 SHALL 复用既有 `valid_entry` 口径（绝对路径 / 含 `..` / 越出 vault 一律丢弃），MUST NOT 被用来打开 vault 之外的文件；`pinned` 里无法通过同一 `valid_entry` 校验的条目、重复条目与不在 `tabs` 的条目 SHALL 丢弃，其余照常恢复。缺少 `pinned` 字段（旧会话文件）SHALL 按空列表解释（全部标签未 pin，不改变既有 `version` 语义；读取侧缺省，不写第二份真源）。
- `harness_pane`：bool——记录 harness pane 是否在场。恢复时 `harness_pane: true` SHALL 重新装配 harness pane（面板本体为无文档状态件；**会话内容不持久化**——恢复出的是空会话，会话内存态口径不变）。无 `harness_pane` 字段的旧版会话文件 SHALL 按 `false` 解释（读取侧兼容，MUST NOT 写双份真源）。
- `pane_split_ratio`：分隔条位置（0–1），per-vault 布局数据；分隔条拖拽松手 SHALL 写入本会话文件（MUST NOT 复用全局 `ui.content_width` 的配置键——栏宽是全局偏好，分栏比例是 vault 布局，两个真源各管一层）。harness 自动分栏的默认宽度比（harness:文档 pane = **1:1**，canonical 定义见 `pane-layout` 的「harness pane」）SHALL 只在无存储值时生效。
pin 状态是该 JSON 的普通可编辑字段（ADR 0002 §5「配置即数据」）：人工编辑后下次装载按上面的校验生效，MUST NOT 在别处再存一份镜像。

持久化纪律 SHALL 与既有标签列表逐条同构：写入 SHALL 用临时文件 + rename 原子替换；`version` 与实现不符 SHALL 等价于「没有 pane 历史」（不报错、不提示，回落默认布局）；写失败 SHALL 降级为 warning（不拦停切换 / 退出 / 分栏动作）。无 `panes` 字段的旧版会话文件 SHALL 在读取侧按「单 pane = 既有顶层 tabs / active」解释（向后兼容只做在读取侧，MUST NOT 写双份真源）。
新增 `pinned` 字段不改变既有 `version` 常数：缺字段按空列表读取、写入恒写 `pinned`（当前值可为空数组）；其余版本与损坏口径照旧。

写入触发点 SHALL 是「pane 集合 / 某 pane 的标签集合 / pin 状态 / pin 顺序 / 激活项 / 分隔条位置 / harness pane 在场态变化后」（可防抖），并在切换 vault 前与退出前 flush 待写内容（MUST NOT 只依赖防抖定时器）。每一个有路径的 vault 内标签（跨全部文档 pane）SHALL 被持久化（其 pin 状态与 pin 顺序随之入盘），MUST NOT 存在「有的 vault 内标签不入盘」的例外；`quick-open` 的 vault 外只读标签是**唯一**例外（它没有 vault 相对路径）——这类标签 MUST NOT 入盘、也不能 pin（见 `multi-tabs`；因此不会产生 `pinned` 条目），口径与「按 vault 持久化标签列表」的同一例外是**同一条**（MUST NOT 在两处各写一份判据）；某 pane 的前台是外部只读标签时，该 pane 的 `active` SHALL 按「激活项不在入盘集合里即落 null」的既有口径落 `null`，恢复时退化为该 pane 的第一个可打开标签。

恢复 SHALL 在每次 vault 装载成功后执行（复用「装载后恢复标签列表」的两步口径，落到每 pane）：**第一步（pane 与标签的建立，当帧）**——按存储口径建立全部 pane 与其标签条，`harness_pane: true` 时 harness pane 一并就位；pane 的存在、顺序、标签、pin 状态 / pin 顺序、显示顺序（pinned 组按 pin 顺序在前、未 pin 组按 `tabs` 顺序在后）与激活项 SHALL 与存储一致；**第二步（内容装载）**——各文档 pane 存储的激活项文档在装载完成时装载，其余标签首次成为前台时装载；内容装载 SHALL 走既有打开链路，MUST NOT 新增装载通道。条目不可用（不在 vault 内 / 非法路径）时 SHALL 按既有口径跳过并计一次数；被丢弃条目若同时出现在 `pinned` 里，其 pin 条目 SHALL 一并丢弃，其余 pin 标签的相对 pin 顺序不变；全部文档 pane 的条目都不可用时 SHALL 回落单 pane 空 vault 首入态；激活项不可用时 SHALL 退化为该 pane 的第一个可打开标签（有 pinned 组时即按显示顺序的第一个 pin 标签，见 `multi-tabs`）；`pinned` 缺省或空数组时全部标签按打开顺序显示、无一 pin。单 pane 存储（`panes` 只有一个元素或无 `panes` 字段）且 `harness_pane` 为 `false` 时恢复后 MUST NOT 出现第二 pane。

#### Scenario: 双 pane 布局随 vault 往返恢复

- **WHEN** 在 vault A 里分双 pane（左 `a.md` 前台、右 `b.md` + `c.md` 前台 `c.md`，分隔条偏右），切到 vault B 再切回 A
- **THEN** 装载完成的那一帧双 pane 就位：左 pane 标签条 a、b…（存储口径），右 pane 标签条含 `c.md` 为前台，分隔条位置与存储一致；两个 pane 的激活项正文就位，其余标签首次前台时装载并回到各自阅读位置

#### Scenario: harness pane 在场态随 vault 往返恢复

- **WHEN** 在 vault A 里打开着 harness pane（有一轮进行中的对话），切到 vault B 再切回 A
- **THEN** 装载完成的那一帧 harness pane 就位（宽度比与存储一致）；恢复出的是空会话——切换前的对话内容不恢复（会话内存态口径）

#### Scenario: 单 pane 恢复不出第二 pane

- **WHEN** 某 vault 的上次布局是单 pane 且无 harness（或无 `panes` 字段的旧版会话文件）
- **THEN** 恢复后只有一个 pane，界面与从未分栏过的 vault 完全一致（无分隔条、标签条在标题栏内）

#### Scenario: 版本不符与写失败的既有口径不变

- **WHEN** 会话文件的 `version` 与实现不符；或 pane 布局落盘失败（磁盘只读 / 空间不足）
- **THEN** 前者等价于没有 pane 历史（回落默认布局，不报错不提示）；后者记一条 warning，打开、切换、退出与分栏动作照常完成，用户不被拦下

#### Scenario: 切换前 flush 与越界条目丢弃

- **WHEN** 刚分栏（防抖窗口未到）就切换 vault；且该 vault 的 `panes` 数组里含一个绝对路径条目
- **THEN** 切换前当前 vault 的 pane 布局（含新分栏）落盘；绝对路径条目按 `valid_entry` 口径丢弃、MUST NOT 被打开，其余条目照常恢复

#### Scenario: 收起 pane 后的布局入盘

- **WHEN** 双 pane 时执行 `pane.close`（标签并入另一 pane）后切换 vault 再切回
- **THEN** 恢复出的是收起后的单 pane 布局：并入 pane 的标签按序在该 pane 的标签条上，激活项为 `pane.close` 后的前台标签；若有 pin 标签，pin 状态与 pin 顺序按 `multi-tabs` 的合并口径随之恢复（在显示顺序最左）

#### Scenario: 无存储比例的 vault 用新默认值

- **WHEN** 某 vault 从未分栏过（会话文件里没有存储的分隔条比例），在其中执行 `harness.toggle` 自动分栏
- **THEN** 分栏按 harness:文档 = 1:1 出现（该默认值只在无存储值时生效）

#### Scenario: 已存比例的 vault 不受新默认值影响

- **WHEN** 某 vault 的会话文件里已存有分隔条比例（用户此前拖拽过），在其中执行 `harness.toggle` 自动分栏
- **THEN** 分栏按**存储的比例**出现，MUST NOT 被新默认值（1:1）覆盖

#### Scenario: 外部只读标签不改变 pane 入盘内容

- **WHEN** 双 pane 里各有一个 vault 内标签，其中一个 pane 的前台是 vault 外只读标签，用户切换 vault 再切回
- **THEN** 该 vault 的 `panes` 只含两个 vault 内标签（外部标签 MUST NOT 入盘）；外部标签所在 pane 的
  `active` 落 `null`，切回时退化为该 pane 的第一个可打开标签；外部标签本身不恢复，也不计入跳过提示

#### Scenario: pin 状态与 pin 顺序随 vault 往返恢复

- **WHEN** 在 vault A 的某 pane 里按打开顺序开着 `a.md`、`b.md`、`c.md`，依次 pin `c.md`、pin `b.md`，
  切到 vault B 再切回（或重启）
- **THEN** 切换前写入的 `vault-sessions/<vault-id>.json` 该 pane 的 `tabs` 为 `["a.md","b.md","c.md"]`、
  `pinned` 为 `["c.md","b.md"]`、`active` 照旧；切回后的标签栏显示 `c.md`、`b.md`、`a.md`
  （前两个 pinned、按 pin 顺序），三个标签的 pin 状态与内容都恢复；`pinned` 缺失的旧文件按空
  列表恢复为「都不 pin」，不报错

#### Scenario: 手工编辑 pinned 按配置即数据校验

- **WHEN** 手工把会话文件的 `pinned` 改成含一个合法 `b.md`、一个重复的 `b.md`、一个不在 `tabs`
  的 `ghost.md` 与一个绝对路径
- **THEN** 打开该 vault 时只有 `b.md` 作为 pin 生效，非法 / 重复 / 不在 `tabs` 的条目被丢弃且
  MUST NOT 打开 vault 之外的文件；其余标签照常恢复，无崩溃