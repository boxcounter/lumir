## MODIFIED Requirements

### Requirement: 单 EditorView + 每标签留存 EditorState

系统 SHALL 为**每个文档 pane**创建一个 `EditorView`（v1 上限二，见 `pane-layout` 的
「pane 容器模型」），并为**每个 pane 内打开的每个标签**留存一份独立的 `EditorState`。
切换标签 SHALL 通过该 pane 的 `view.setState(该标签的 state)` 完成——MUST NOT 重建
`EditorView`，MUST NOT 在切换时重新解析文档。

因为撤销史（CM `history()`）、语法树、选区、搜索查询与模式配置都是 `EditorState` 的字段，
切走再切回时它们 SHALL 原样回来：撤销栈 MUST NOT 被清空，语法树 MUST NOT 被重新解析。
两个 pane 的 `EditorState` 各自独立，MUST NOT 共享。

每个 pane 的标签 SHALL 同时有**打开顺序**与**显示顺序**：打开顺序等于标签被打开（或迁入）该 pane 的先后，pin / unpin MUST NOT 改变它；显示顺序 SHALL 是「本 pane 的 pin 标签按 pin 顺序在前，其余标签按打开顺序在后」（pin 顺序与语义见「pin 标签的固定位置与生命周期」）。每个标签 SHALL 逐标签持有：文档路径、dirty 判定基准
（cleanDoc）、dirty 标记、离开时的滚动位置、**pin 状态**。

滚动位置 MUST 单独逐标签存取——它不在 `EditorState` 里（只存在于 `scrollDOM`），
因此切换标签 MUST NOT 继承上一篇的滚动位置。标签跨 pane 移动时滚动位置随标签迁移
（见 `pane-layout` 的「会话所有权」）。

#### Scenario: 切走再切回保留撤销史

- **WHEN** 在某 pane 的标签 A 里连续输入若干文本后切到同 pane 的标签 B，再切回 A，然后按 ⌘Z
- **THEN** 输入被逐次撤回（撤销栈仍是 A 自己的那一条），而不是无事发生

#### Scenario: 切走再切回恢复滚动位置

- **WHEN** 在某 pane 的标签 A 里滚到文档中部，切到同 pane 的标签 B（B 停在篇首），再切回 A
- **THEN** A 的滚动位置回到离开时的位置，B 的滚动位置不受影响

#### Scenario: 装载不进撤销史

- **WHEN** 在同一标签内打开另一份文档（文档内链接跟随 / 另存为新文件 / 恢复崩溃备份，见「打开语义」）
- **THEN** ⌘Z MUST NOT 把上一篇的内容撤回来（装载事务带 `addToHistory(false)`，口径与 M131 一致）

#### Scenario: 两个 pane 的撤销史各自独立

- **WHEN** 双 pane，A 的 `a.md` 里输入一段文字，B 的 `b.md` 里也输入一段文字，随后在 B 里连按 ⌘Z
- **THEN** 只有 B 的 `b.md` 逐次回退，A 的 `a.md` 内容与撤销栈不受影响（per-pane 的
  EditorState 独立，活跃 pane 切换 MUST NOT 串撤销史）

### Requirement: 标签栏的显示与形态

系统 SHALL 按 **pane** 各自承载标签条：每个文档 pane 拥有自己的标签条（显示该 pane 的标签
子列表），标签子列表的并集等于该 vault 打开的全部标签。**单 pane 常态下标签条 SHALL 维持
pane 化之前的呈现位置与几何逐像素不变**（位于标题栏内）；双 pane 时标题栏的标签区 SHALL
左右分区为两槽——左槽承载左 pane 的标签条、右槽承载右 pane 的标签条，两槽宽度比例 SHALL
跟随分隔条位置（与 `pane_split_ratio` 同源），顶部恒为一条横带（MUST NOT 出现第二条横带）。
双 pane 时标题栏右簇 SHALL 同步退让（产品标识块退 modeline、harness 开关钮隐藏；定义见
`ui-design-system` 的「应用骨架布局」），单 pane 全量在场。标签 MUST NOT 出现在其所属 pane
之外的标签条上。

显示判据 SHALL 为「该 pane 至少有一个文件已打开」：单 pane 且一个标签时也 SHALL 显示
（它承载 dirty 点与位置上下文）；某 pane 没有任何带路径的会话时该 pane 的标签条区域
SHALL 呈该 pane 的空态（见 `pane-layout` 的空 pane 口径）；全部 pane 都没有会话时标签区
SHALL 隐藏，标题栏只剩 traffic 灯区与动作钮。

每个标签 SHALL 显示：文件名（vault 相对路径的 basename，读屏名带上该标签自己的未保存状态）、
激活态高亮（per pane：各 pane 恰有一个激活标签）、逐标签的 dirty 点、逐标签的关闭按钮。
标签标题的字形 SHALL 只由「在所属 pane 内是不是前台」决定——MUST NOT 存在表示「预览 /
临时」的第二种标题形态（pin 只通过图标与读屏名表达，不构成第二种标题字形）。标签的悬停提示 SHALL 给出完整的 vault 相对路径。标签形态 SHALL 取
design tokens：高 29px、max-width 230px、圆角 7px；激活标签 SHALL 是全界面唯一带投影的元素
（`--shadow-pop`，per pane 各一个），eink 主题下投影退场、改 1.4px 实心黑描边（eink 降级
规则 ⑦⑧）。
**pin 标签不引入第二种标题形态或更窄的槽位**：它 SHALL 与普通标签同样显示文件名与同样的
max-width、内边距、字号与圆角，只在文件名之前、只读锁图标之前多一枚 pin 图标（与只读锁图标
同一细线工艺：10×10、`currentColor`、1.3px 描边、带 `aria-hidden`，颜色取既有 `--text-2`，
不新增 token）。pin 图标 MUST NOT 替代文件名，也 MUST NOT 用文字后缀表达 pin 状态；读屏名
SHALL 另外表明该标签已 pin（不得只靠图标传达）。vault 外只读标签不能 pin，MUST NOT 出现 pin
图标。标签显示顺序 SHALL 按「pin 标签在最左（按 pin 顺序）、其余标签按打开顺序」排列（见「pin
标签的固定位置与生命周期」）。

标签溢出时 SHALL 用横向滚动承载；本版 MUST NOT 做拖拽排序（pin 顺序不经拖拽改变），MUST NOT
做标签预览浮层；split view 已由既有 change 提供（per-pane 标签条是 split view 的承载形态）。

#### Scenario: 单标签也显示

- **WHEN** vault 已装载且只打开了一个文件（单 pane）
- **THEN** 标签区可见于标题栏内（位置与几何与 pane 化之前逐像素一致），该标签为激活态
  （带投影或 eink 描边）

#### Scenario: 空态隐藏且不占行高

- **WHEN** 没有任何文件被打开（单 pane、空标签列表）
- **THEN** 标签区隐藏，标题栏只剩 traffic 灯区与动作钮；编辑器正文区的高度不因标签有无而变化
  （标签位于标题栏内，标题栏高度恒定）

#### Scenario: dirty 与预览态在标签上可见

- **WHEN** 某标签有未保存修改
- **THEN** 该标签显示 dirty 点，其读屏名包含「（未保存）」；同一时刻标签栏上 MUST NOT 出现
  第二种标题字形（「预览态」形态已随预览机制退场，本 scenario 名保留自 M149，断言收敛成上面
  这条否定式）

#### Scenario: 双 pane 时标题栏标签区左右分区

- **WHEN** 双 pane，A 开着 `a.md`、`b.md`（前台 a），B 开着 `c.md`
- **THEN** 标题栏标签区呈左右两槽：左槽显示 a、b 两条（a 激活），右槽显示 c 一条（c 激活）；
  两槽宽度比例与分隔条一致，顶部恒为一条横带；`c.md` MUST NOT 出现在左槽；收起 pane 后
  标签区回到单 pane 形态（位置与几何与常态逐像素一致）

#### Scenario: pin 标签沿用普通标签的宽度规则且仍显示文件名

- **WHEN** 把一个普通标签 pin（单 pane、空间充足）
- **THEN** 该标签仍显示文件名（不是仅图标 / 首字），沿用同一套 max-width 230px、flex 收缩与
  内边距规则（只为多出的 pin 图标让出 10px + 5px gap），标题字形与普通标签相同；只多一枚
  `aria-hidden` 的 pin 图标，读屏名加上已 pin 的状态

#### Scenario: pin 标签排在本 pane 最左并按 pin 顺序

- **WHEN** 某 pane 按打开顺序有 A、B、C 三个标签，依次 pin C、pin B
- **THEN** 标签栏显示顺序为 C、B、A（已 pin 的两个在最左，先 pin 的 C 在前，未 pin 的 A 在后）；
  标签总数不变

### Requirement: 打开语义

打开文件的落点 SHALL 按意图区分，且目标 pane SHALL 是**活跃 pane**：

- **单击文件树（含双击 / 其它修饰键）**：在活跃 pane 的**当前标签**就地打开该文件——当前标签
  跟随换文档，MUST NOT 新开标签。浏览器式语义：左栏点击是「在当前页签里打开」。当前标签是
  「还没有文件的空文档」时按下面「复用空文档」条款处理；文件已经打开时执行「移动标签」（见
  `pane-layout` 的「会话所有权」），MUST NOT 产生第二个标签。
  **例外（不丢未保存修改）**：当前标签有未保存修改时，单击 SHALL 退回「新开一个标签」——原
  标签连同其修改原样保留，MUST NOT 就地替换、MUST NOT 弹出拦截提示（「打开另一个文件不丢
  修改」是既有口径）；当前标签是图片会话时同理（见下条）。
  **例外（pin 标签不被替换）**：当前标签是 pin 标签时，单击 SHALL 退回「新开一个标签」——pin
  标签原地保留、MUST NOT 被就地换文档，新标签出现在未 pin 组尾部并成为前台；MUST NOT 弹出提示。
  此例外与 dirty / 图片会话例外同时命中时结果相同（都是新开一个标签）。目标文件已经打开时仍按
  后文「同一个文件已经打开时」处理（切到 / 移到既有标签，不产生第二个标签）。
- **⌘-点击文件树**：在活跃 pane **新开一个标签**并激活，当前标签 MUST 原样保留——它的文档
  内容、未保存状态与位置都不变（浏览器式「在新页签打开」）。文件已经打开时同单击一样执行
  「移动标签」，MUST NOT 产生第二个标签。
- **双击 / 其它修饰键**：与单击同义（双击是两次单击），MUST NOT 另立落点。
- **图片文件 / 二进制**：沿用既有落点（图片经 `openImage` 新建图片标签、二进制给既有提示）——
  文本会话不能改判成图片会话，本 capability 的「当前标签」意图 MUST NOT 被扩张成会话换轨。
  反向同理：**当前标签是图片会话**时，普通点击文本文件 SHALL 退回「新开一个标签」（图片会话
  不能改判成文本会话，就地替换只会留下图片前台 + 空正文的假象）；⌘-点击的落点不变。
- **快速打开**（`app.quick-open` 选中候选或直开一个路径）：在活跃 pane 打开一个**标签**，
  已打开时执行「移动标签」；它的解析与输入面见 `quick-open`，本 capability 只认它的落点。
  MUST NOT 就地替换前台标签（那是**单击文件树**与文档内链接跟随的语义）。
- **文档内链接跟随**（普通点击 / ⌘-点击 / ⌘⏎ 文档内的链接）：手势与文件树同义。**普通点击**
  在活跃 pane 的当前标签就地跟随换文档，MUST NOT 新开标签；当前标签有未保存修改时退回
  「新开一个标签」（与单击文件树的 dirty 例外同一条规则），原标签与其修改原样保留。当前标签是
  pin 标签时同样退回「新开一个标签」（与单击文件树的 pin 例外同一条规则），pin 标签原地保留。
  **⌘-点击**
  与 **⌘⏎** 新开一个标签并激活，当前标签原样保留。外链 / vault 内资产 / 纯锚点忽略「当前 /
  新标签」之分，它们的普通点击语义由 `keymap-commands` 的链接跟随 requirement 与 ADR 0010 规定
  （外链 / 资产弹出链接菜单、锚点与 ⌘-点击同结果），本 capability 只认应用内笔记的落点。
  目标文件已在某处打开时，移动其标签到活跃 pane 并激活（标签总数不变），当前标签保留。
- **另存为新文件 / 恢复崩溃备份**：就地替换**活跃 pane 的前台**标签（内容是「当前这份文档
  换个落点」）；这是用户对当前标签的显式动作，pin 标签也照常就地替换（pin 不阻止显式改文档
  身份），替换后该标签的 pin 状态与 pin 顺序保留。
- **Back / Forward（历史前进后退）**：只操作**当前前台标签**，在该标签内就地导航；前台是 pin 标签时同样
  就地导航并保留 pin（pin 锚的是**标签位置**，与浏览器的 pin 标签一致；Alex 2026-12-19 裁决 P7），
  这是「pin 标签不被替换」的第二条显式例外。
- **按 vault 恢复标签列表**：按 `vault-workspace` 持久化的 pane 布局恢复，逐 pane 逐个文件
  各开一个标签（见「按 vault 持久化 pane 布局」）。

文件树点击与快速打开的落点 SHALL 复用「还没有文件的空文档」（冷启动示例文档 / 关掉最后一个标签后的
空文档）：它承载的是「还没有打开任何文件」这个状态本身、不是一个标签，就地落在它上面
MUST NOT 在会话列表里留下第二个不可见的空会话；它不干净时（有真实修改）MUST NOT 复用它
（那份内容没有落盘基准，就地替换等于丢弃草稿）。

**同一个文件已经打开时一律不产生第二个标签**——这条对全部意图、全部 pane 成立：同 pane 内
是切到既有标签，跨 pane 是移动标签。快速打开的外部只读标签同样遵守这一条（去重按绝对路径的
字符串相等判定）。

**vault 外只读标签**（`quick-open` 的 D2 倾向侧）是本 capability 里唯一一种「不随 vault 持久化、
不参与保存与监听」的标签：它恒为结构性只读，不产生 dirty；切换 vault 时随整窗上下文替换一并作废，
MUST NOT 跨 vault 保留，也 MUST NOT 阻止切换（它不 dirty、没有可丢的修改）。它的其他边界（不入
标签持久化、不参与 watch、不参与链接解析）分别由 `vault-workspace`、`fs-io` 与 `quick-open` 自己
的 requirement 认领，本 capability 不重复定义。

文档内链接与文件树 SHALL 共用同一套打开落点（change unify-document-navigation-dec06）：
普通点击 = 当前标签（dirty / pin 退回新标签），⌘-点击 / ⌘⏎ = 新标签。两类手势面 MUST NOT 各自演化
出第二套落点；⌘⏎ 与 ⌘-点击 MUST 走同一条 `link.follow` 实现（见 `keymap-commands`）。普通点击
的指针判定细节（抬起时判定、拖拽与修饰键让开、双击第二下）由 `keymap-commands` 的链接跟随
requirement 规定，本 capability 只认它的落点。

内部文档的新标签 / 后台壳 SHALL 允许「先装载、再首次激活」，以避免空 state 的中间态；首次激活时
SHALL 补齐且只补一次该次装载的 `source-ready` / `decoration-ready` / `frontmatter-ready` /
`paint`，并把新文档的纵向 / 横向视口与选区复位到篇首。普通切换到已装载标签 MUST NOT 重发
ready。后台自动重载、恢复备份与 vault 外只读文档 SHALL 保持各自既有事件语义，不因这条补发规则
扩大事件面。

#### Scenario: 新标签首次激活补齐装载边界

- **WHEN** 长文档 A 已向下滚动，用户用 ⌘-点击在新标签打开内部文档 B
- **THEN** B 首次激活后按序补齐一次四阶段 ready，视口顶行与选区回到 B 的篇首；随后普通切换
  到已装载的 A / B 不新增任何 ready 事件

#### Scenario: 单击树文件开一个标签

- **WHEN** 活跃 pane 的标签栏里已有未 pin 的 A，单击树里的 B
- **THEN** A 标签就地变成指向 B 的文档并激活；标签总数不变，编辑器上屏 B 的内容，
  A 的原内容与标签位置不再保留（当前标签被就地替换）

#### Scenario: 未保存修改不被普通点击替换

- **WHEN** 当前标签有未保存修改，用户普通点击文件树里的另一个文件
- **THEN** 新开一个标签打开该文件；原标签仍在且其未保存内容 / dirty 标记不变，不出现拦截提示

#### Scenario: ⌘-点击树文件新开标签并保留当前标签

- **WHEN** 活跃 pane 的前台标签是 A（含未保存修改），⌘-点击树里的 B
- **THEN** 活跃 pane 新开一个指向 B 的标签并激活；A 的标签原样保留——文档内容、未保存状态
  与标签位置都不变，切回 A 时内容与 dirty 标记仍在

#### Scenario: 双击与其它修饰键不另立落点

- **WHEN** 活跃 pane 的标签栏里已有未 pin 的 A，双击树里的 B（或按住 Shift / Alt / Ctrl 单击 B）
- **THEN** 与单击同义：在当前标签就地打开 B，标签总数不变，MUST NOT 新开标签

#### Scenario: 重复打开同一个文件

- **WHEN** 对已经打开的同一个文件再次执行打开（单击 / 双击 / ⌘-点击任一形态），目标文件在
  **另一个** pane 的标签里
- **THEN** 执行移动标签：标签带其 EditorState 与滚动位置迁到活跃 pane 并激活；标签总数不变，
  源 pane 不再有该标签（变空时保持在场），MUST NOT 新开第二个、MUST NOT 复制标签

#### Scenario: 空态打开第一个文件

- **WHEN** vault 已装载但没有打开任何文件，单击树里的 A
- **THEN** 标签栏出现一个指向 A 的标签；此后关掉它回到空态、再单击树里的 B，标签栏仍只有一个指向 B 的标签（复用空文档，MUST NOT 让空会话堆积）

#### Scenario: 链接跟随不新开标签

- **WHEN** 在活跃 pane 未 pin 的文档 A 里普通点击一个指向 B 的链接（B 未打开）
- **THEN** 当前标签就地变成 B，标签总数不变；随后 ⌘-点击一个指向已在另一 pane 打开的 C 的链接
- **THEN** C 的标签移动到活跃 pane 并激活（带状态），当前标签保留，标签总数不变

#### Scenario: 链接普通点击不丢未保存修改

- **WHEN** 当前标签有未保存修改，用户普通点击正文里的一个内部链接
- **THEN** 新开一个标签打开目标文档；原标签仍在且其未保存内容 / dirty 标记不变，不出现拦截提示

#### Scenario: 标签标题字形与激活态一致

- **WHEN** 任意顺序在两个 pane 里打开若干文件
- **THEN** 所有标签标题的字体形态相同（只有各 pane 内前台那一条额外带激活态底色 / 投影），
  MUST NOT 出现斜体标题

#### Scenario: 快速打开用同一条落点

- **WHEN** 活跃 pane 的标签栏里已有 A，用户用快速打开打开未打开的 B；随后用快速打开再次打开 B
- **THEN** 第一次新开一个指向 B 的标签并激活（A 保留）；第二次切到既有的 B 标签（或在另一个 pane
  时移动并激活），标签总数不变、MUST NOT 出现第二个 B 标签、MUST NOT 顶掉 A

#### Scenario: 外部只读标签不阻止切换 vault

- **WHEN** 前台是一个 vault 外只读标签，用户切换到另一个 vault
- **THEN** 切换不被拦下（该标签不 dirty），外部标签随整窗上下文替换一并作废，MUST NOT 在新 vault
  里保留或恢复

#### Scenario: 单击文件树不替换 pin 标签

- **WHEN** 活跃 pane 的前台是一个 pin 着的 `a.md`（干净），单击文件树里未打开的 `b.md`
- **THEN** 新开一个未 pin 标签打开 `b.md` 并成为前台；`a.md` 仍 pin 在最左、位置与内容不变，
  标签总数增加 1，MUST NOT 就地替换 `a.md`，也不出现拦截提示

#### Scenario: 普通点击链接不替换 pin 标签

- **WHEN** 活跃 pane 的前台是一个 pin 着的 `a.md`，普通点击正文里指向未打开 `b.md` 的链接
- **THEN** 新开一个未 pin 标签打开 `b.md` 并成为前台；`a.md` 仍 pin 在原位、内容不变，
  MUST NOT 把 `a.md` 就地换成 `b.md`

#### Scenario: pin 标签上的 Back / Forward 就地导航并保留 pin

- **WHEN** 前台是一个 pin 着的标签，其导航历史里有上一篇文档（pin 之前从该标签内导航而来），按 Back
- **THEN** 该标签就地换到历史里的上一篇，pin 状态与 pin 顺序保留，MUST NOT 新开标签，MUST NOT 把它变成
  未 pin 标签；标签总数不变

#### Scenario: pin 标签上的另存为仍就地替换并保留 pin

- **WHEN** 前台是一个 pin 着的文档，对它执行另存为新文件
- **THEN** 该标签就地换到新路径并保留 pin 状态与 pin 顺序；MUST NOT 新开第二个标签，
  MUST NOT 把它变成未 pin 标签

### Requirement: 标签的关闭操作

标签栏 SHALL 为每个标签提供右键菜单（`role=menu` 浮层，读屏名 D148），六项按固定顺序：
**首项按会话类型分流——vault 内标签为 Reveal in File Tree（D322），vault 外只读标签为
Switch to Its Vault and Reveal…（D1116）**；第二项按右键目标 pin 状态切换（`Pin Tab` / `Unpin Tab`）；vault 外只读标签不能 pin，其第二项恒为 `Pin Tab` 且**显示为禁用（不隐藏）**；其余四项恒为 Close / Close Other Tabs /
Close Tabs to the Right / Close All Tabs。六项的**上屏文案 SHALL 一律取英文原文、不随界面语言变**：
三条关闭项是 M257 裁决（原中文措辞留在 `文案-Copy.md` 备查），定位项是 Alex 2026-10-01 的裁决
「菜单内语言统一」（其需求原话「在左栏中定位到此文件」留在中文列作沿革备查），关闭全部项（D946）
与外部标签的切换并定位项（D1116）沿用同一口径——`zh` 界面下整条菜单因此都是英文（MUST NOT
回落中文列）。读屏名 D148「标签操作」不随这些裁决改语言。
Pin Tab / Unpin Tab 沿用同一「上屏英文锁定」口径；pin/unpin 的语义见「pin 标签的固定位置与
生命周期」。右键 pin 着的标签时第二项 SHALL 是 Unpin Tab（右键未 pin 的 vault 内标签时为
Pin Tab；vault 外只读标签恒为禁用的 Pin Tab）；执行它 MUST NOT 改变前台标签。禁用的 Pin Tab
MUST NOT 执行任何动作；禁用项按浮层统一导航合同被键盘游标跳过、指针落在其上不改游标。

**非破坏性项 SHALL 排在关闭块之前**：标签菜单没有分隔线（本 change 不引入分隔线），顺序因此是唯一的分组表达
方式——非破坏性项（首项定位 / 切换并定位，第二项 pin 切换）在前、四条关闭路径仍是尾部连续的一块，与文件树条目菜单「非破坏性项在破坏性项之前」
（`tree-menu.ts` 的项集里 `reveal` 排在 `trash` 之前）同一方向。默认游标（首项）因此落在定位项 /
切换并定位项上。

定位项 SHALL 作用于**指针落在的那一条标签**的文件路径：调文件树的「在树中定位路径」（见 `file-tree`
的同名 requirement），MUST NOT 改变前台标签、MUST NOT 打开或关闭任何标签。路径不在当前树模型里时
（文件已被外部删除 / vault 变过）SHALL 是空动作，MUST NOT 报错、也 MUST NOT 给提示。

vault 外只读标签的首项 SHALL 是这样一条复合动作：解析该绝对路径所属的**已注册** vault
（最长根匹配，见 `vault-workspace` 的「外部文件所属 vault 的解析与切换」），再经既有 vault
切换链路切换；**只有切换成功后才**在目标 vault 的树里定位该文件。文件不属于任何已注册 vault 时
SHALL 只给一条人话提示，MUST NOT 新增 vault、MUST NOT 切走、MUST NOT 调用定位。切换前的 dirty
拦截 SHALL 复用 `vault-workspace` 的既有三出口守卫；取消或保存失败 MUST NOT 切换、MUST NOT 定位。
该动作 MUST NOT 激活被右键的标签，也 MUST NOT 重复激活目标文件（定位本身不改前台标签）。

菜单 SHALL 遵循`keymap-commands` 的「浮层的统一导航合同」（登记名 `tab-menu`）：↑↓ 与 ⌃N / ⌃P 等价的游标移动、Enter 触发、Esc 或 ⌃G 与外部点击关闭、焦点离开菜单即关闭；打开时 SHALL 持焦点（游标落在首项），关闭时 SHALL 把焦点归还触发它的那一个标签；菜单非模态，Tab 等其余按键照走原生路径（焦点因此离开菜单时按合同被动关闭，不抢焦点）。

Close / Close Other Tabs / Close Tabs to the Right 三条的锚点 SHALL 是**右键落在的那一个标签**；
Close All Tabs 的关闭范围不是锚点而是**整个 pane 的标签组**；三条批量关闭路径都 SHALL 跳过 pin 标签：

- Close：该标签（无论是否 pin——显式关闭单个 pin 标签照常执行）；
- Close Other Tabs：除该标签以外的全部**未 pin** 标签；本 pane 的 pin 标签一律保留（含右键那一条若为 pin）；
- Close Tabs to the Right：标签栏显示顺序里排在该标签**右侧**的全部**未 pin** 标签（锚点由指针位置决定，MUST NOT 取当前前台标签）；右侧的 pin 标签一律保留；
- Close All Tabs：**右键所在 pane 的标签条上的全部未 pin 标签**（双 pane 时另一个 pane 的
  标签 MUST NOT 受影响）——范围由实例边界决定，不由右键落在哪一条决定；右键落在 pin 标签上时该标签保留。

右键 MUST NOT 改变前台标签，也 MUST NOT 触发打开——右键只决定菜单作用于哪一条。

关闭路径命中**有未保存修改**的标签时 SHALL 复用既有的关标签确认（保存并关闭 / 放弃修改并关闭 / 取消，
与 ⌘W、× 按钮同一条确认流），MUST NOT 新造确认界面。pin 标签 MUST NOT 改变 dirty 确认：显式关闭
（⌘W / × / Close）一个脏的 pin 标签仍走同一条三出口确认，保存未闭环仍不关闭；批量路径已跳过
pin 标签，因此不为它们弹确认。批量路径（Close Other Tabs / Close Tabs to the
Right / Close All Tabs）SHALL 逐个提交关闭：同一时刻 MUST NOT 出现两条确认浮条；用户取消、放弃出口
之外的关闭失败、或直接点掉确认浮条时 SHALL 停手，尚未处理的标签 MUST NOT 被关闭（MUST NOT 因为
「用户已经在批量动作里点过一次」就静默丢弃它们的修改）；已经成功关闭的标签 MUST NOT 回滚。没有
可关的标签时四项 SHALL 是空动作（不报错、不提示）；本 pane 的标签全部已 pin 时 Close Other Tabs /
Close Tabs to the Right / Close All Tabs 均为空动作。

Close All Tabs 把可关的未 pin 标签全部关完之后，该 pane 若已无带路径标签，前台 SHALL 回到空工作区
（modeline「无当前文件」、单 pane 时标签区隐藏；空工作区的正文不是焦点落点）；若该 pane 还留有
pin 标签，这些 pin 标签 SHALL 原样保留（pin 顺序不变），前台落到其中之一（按既有 close 交接规则），
MUST NOT 进入空工作区。

Close All Tabs 的批量收尾（可关的未 pin 标签全部关完**或**中途停手）SHALL 归还一次焦点：确认浮条的动作钮在
答复那一刻随浮条从 DOM 移除，焦点 MUST NOT 留在 `body`。落点按该 pane 的当前前台分三种：该 pane
还有带路径标签 ⇒ 焦点 SHALL 交给前台标签的编辑器正文；该 pane 已无带路径标签（空工作区）⇒
焦点 SHALL 交给该 pane 的命名静态 region；前台是图片会话（编辑器是哨兵只读面）⇒ 焦点
SHALL 交给那一条标签的按钮。焦点 MUST NOT 跨到另一个 pane。
保存冲突与写失败的提示是非模态浮条，**既有合同是不夺焦**（与 ⌘S 触发的同一条提示一致）——
停手时它们保持可见，焦点仍按上一句归还该 pane 的入口，MUST NOT 声称已删除的浮条或它的按钮持焦。

vault 外只读会话与图片会话沿用 `closeTab` 的既有语义（恒无未保存内容，直接关闭、不弹确认）；
是否 pin 不改变这一语义（批量关闭仍按本节规则跳过 pin 标签）。

#### Scenario: 右键标签弹出菜单且不改上下文

- **WHEN** 标签栏里有三个未 pin 的 vault 内标签、前台是第二个，右键第一个标签
- **THEN** 菜单出现，含「Reveal in File Tree / Pin Tab / Close / Close Other Tabs / Close Tabs to the Right /
  Close All Tabs」六项且顺序如上；前台仍是第二个标签（右键不改上下文），标签总数不变

#### Scenario: 定位项把标签的文件在左栏里显现出来

- **WHEN** 前台是标签 A，标签 B 指向 `a/b/c.md`（树里 `a`、`b` 折叠），右键 B 并选 Reveal in File Tree
  定位项
- **THEN** 树展开 `a`、`b` 并列出 `a/b/c.md`，该行滚进可视区且成为当前行；前台仍是 A，标签总数不变

#### Scenario: vault 外只读标签的首项是切换并定位

- **WHEN** 标签栏里有一个 vault 内标签与一个 vault 外只读标签，前台是那个内部标签；右键外部标签
- **THEN** 菜单首项是 `Switch to Its Vault and Reveal…`（不是 `Reveal in File Tree`），第二项是
  **禁用且仍可见**的 `Pin Tab`（不是 `Unpin Tab`、不是隐藏），其后四项仍是三条关闭路径 + Close All Tabs；
  前台仍是那个内部标签（右键不改上下文），标签总数不变

#### Scenario: 无已注册归属时只提示、不切走

- **WHEN** 对 vault 外只读标签执行首项，而它的绝对路径不属于任何已注册 vault
- **THEN** 只出现一条人话提示（D1117）；当前 vault、标签集合与树都原样保留，MUST NOT 新增 vault、
  MUST NOT 切换、MUST NOT 定位

#### Scenario: 关闭右键那一个标签

- **WHEN** 有三个未 pin 标签，右键中间那一个并选 Close
- **THEN** 只关掉它，其余两个标签按原顺序留下；被关掉的不是前台标签时，前台标签不变

#### Scenario: 关闭其他标签（Close Other Tabs）

- **WHEN** 有三个未 pin 标签，右键第一个并选 Close Other Tabs
- **THEN** 只剩第一个标签（它成为前台；右键时它并不在前台也可以）

#### Scenario: 关闭右侧标签（Close Tabs to the Right）

- **WHEN** 有四个未 pin 标签，右键第二个并选 Close Tabs to the Right
- **THEN** 前两个标签留下；第三个、第四个被关掉；前台若是第三个，则前台落到留下的标签上

#### Scenario: 关闭全部标签（全 clean）

- **WHEN** 某 pane 有三个干净且未 pin 的标签，右键其中任意一条并选 Close All Tabs
- **THEN** 三条全部关闭（包括右键那一条），该 pane 回到空工作区：modeline 显示「无当前文件」、
  单 pane 时标签区隐藏、标题栏与正文区的位置不因关完标签而移动；焦点落在该 pane 的静态 region，
  MUST NOT 落在正文或 `body`

#### Scenario: 关闭全部标签：多个 dirty 逐个确认，取消即停手

- **WHEN** 某 pane 有三个未 pin 标签，第二条与第三条有未保存修改，右键第一条（干净）并选 Close All Tabs，
  随后在第一条脏标签的确认里选「取消」
- **THEN** 第一条（干净）已经关闭且不回滚；第二条与第三条都还在，脏内容不动；同一时刻只有一条确认浮条；
  焦点回到当前前台（有带路径标签时是正文，全关完后是空工作区的静态 region），MUST NOT 留在 `body`，
  因为答复用的按钮已随浮条移除

#### Scenario: 关闭全部标签：保存与放弃之后继续到关完

- **WHEN** 上一步的现场里重新执行 Close All Tabs，对第一条脏标签选「放弃修改并关闭」，对下一条脏标签
  选「保存并关闭」
- **THEN** 放弃的标签不写盘、保存的标签落盘后才关闭；批量逐条继续到全部关闭；重新执行时不会被
  「用户已经答过一次」放行而静默丢弃后面的修改

#### Scenario: 关闭全部标签：保存未闭环停手（冲突 / 写失败）

- **WHEN** Close All Tabs 在某个脏标签的确认里选「保存并关闭」，而保存报冲突（或写失败）
- **THEN** 该标签不关、批量停手；冲突 / 失败提示在场（既有非模态浮条），脏内容仍在内存；
  焦点回到前台标签的编辑器正文，MUST NOT 留在 `body`；后续标签不被处理

#### Scenario: 关闭全部标签：只读外部会话与图片会话不弹确认

- **WHEN** 某 pane 有普通标签、vault 外只读标签与图片标签（普通与图片标签未 pin），执行 Close All Tabs
- **THEN** 三类标签都直接关闭，不出现「有未保存修改」的确认（它们恒无未保存内容）

#### Scenario: 关闭全部标签：作用域是右键所在的 pane

- **WHEN** 双 pane，左 pane 有未 pin 标签 A、B，右 pane 有未 pin 标签 C、D，右键右 pane 的 C 并选 Close All Tabs
- **THEN** 只关闭 C、D；A、B 原样保留；右 pane 回到空工作区，焦点落在右 pane 的静态 region
  （MUST NOT 跨到左 pane 的正文或标签）

#### Scenario: 脏标签先确认

- **WHEN** Close Tabs to the Right 的目标里有未保存修改的未 pin 标签
- **THEN** 出现既有的三出口确认（保存并关闭 / 放弃修改并关闭 / 取消），其间不出现第二条确认浮条；选「保存并关闭」时先落盘再关，保存未闭环则该标签不关、批量动作停手

#### Scenario: 取消即停手

- **WHEN** 上一步的确认里选「取消」（或直接点掉浮条）
- **THEN** 该标签与它右侧尚未处理的标签都还在，MUST NOT 出现任何静默关闭

#### Scenario: 键盘打开与关闭

- **WHEN** 右键一个未 pin 的 vault 内标签、菜单打开后按 ↓ 或 ⌃N，再按 Enter；另一次连按两次 ↓ 或 ⌃N 再按 Enter
- **THEN** 第一次游标移到第二项（Pin Tab）并执行 pin 切换；
  第二次游标移到第三项（Close）并执行它；按 Esc 时菜单收起、不执行任何动作，焦点回到产生菜单的那个标签

#### Scenario: 右键菜单 Pin Tab / Unpin Tab 按状态切换

- **WHEN** 前台是第二个标签，右键第一个未 pin 的 vault 内标签并执行 Pin Tab；随后再次右键它
- **THEN** 第一次只 pin 该标签并把它排到本 pane 最左，前台仍是第二个标签（右键不改上下文）；
  第二次第二项是 Unpin Tab，执行后该标签回到未 pin 组按打开顺序的位置，前台仍不变

#### Scenario: 显式关闭 pin 标签照常关闭

- **WHEN** 一个 pin 着的干净标签是前台，按 ⌘W（或点它的 × / 右键 Close）
- **THEN** 只关掉该标签；同 pane 的其他 pin / 未 pin 标签保持原顺序，pin 状态不转移给别的标签

#### Scenario: 显式关闭脏 pin 标签仍走既有确认

- **WHEN** 前台是一个有未保存修改的 pin 标签，按 ⌘W 关闭
- **THEN** 出现既有的三出口确认（保存并关闭 / 放弃修改并关闭 / 取消）；选取消时标签仍 pin 在原位，
  选保存并关闭时先落盘再关闭、保存失败不关闭

#### Scenario: Close Other Tabs 保留 pin 标签

- **WHEN** 某 pane 有未 pin 的 A、B 与 pin 的 P、Q（显示顺序 P、Q、A、B），
  右键 A 并选 Close Other Tabs
- **THEN** B 被关闭；P、Q 两个 pin 标签都保留，A 也留下（它成为前台）；剩余显示顺序为 P、Q、A

#### Scenario: Close Tabs to the Right 跳过 pin 标签

- **WHEN** 某 pane 显示顺序是 pin 的 P、Q 后跟未 pin 的 A、B；右键 P 并选 Close Tabs to the Right
- **THEN** 仅 A、B 被关闭；右侧的 pin 标签 Q 保留，P 与 Q 按原 pin 顺序仍显示在最左

#### Scenario: Close All Tabs 跳过 pin 标签

- **WHEN** 某 pane 有 pin 的 P、Q 与未 pin 的 A、B（前台是 A）；右键任意一条并选 Close All Tabs
- **THEN** 只关闭 A、B；P、Q 原样保留、仍 pin 且按 pin 顺序显示；前台落到保留的 pin 标签之一，
  MUST NOT 回到空工作区；操作期间不出现 pin 标签的关闭确认

#### Scenario: 全部标签都 pin 时批量关闭是空动作

- **WHEN** 某 pane 的标签全部 pin，执行 Close Other Tabs / Close Tabs to the Right / Close All Tabs
- **THEN** 三条都是空动作：标签不变、无确认、无报错、无提示

### Requirement: 标签的紧凑静止态与空间不足时的自适应收缩

标签 SHALL 采用 Stage 1 + Stage 2 的紧凑静止态：左内边距 12px（保留按住 Command 的序号槽位）、
右内边距 8px、标签与关闭钮之间的 gap 5px、`.tab-open` 内图标 / dirty 点与文件名之间的 gap 5px。
MUST NOT 缩小字号、29px 高度、16×16 关闭钮、dirty 点 / 只读锁图标 / pin 图标或 `max-width: 230px`；
MUST NOT 缩小标签之间的 4px 间隔（保留标签间辨识）。

空间足够时 `flex-basis: auto` 取内容宽；空间不足时标签 SHALL 用 flex 收缩，但 MUST NOT 低于
当前状态的最小宽度：

- clean：`calc(43px + 2.5em)`（左 padding 12 + 右 padding 8 + 上下边框 2 + tab↔close gap 5 +
  关闭钮 16）；
- dirty：`calc(54px + 2.5em)`（clean 基数 + 圆点 6 + `.tab-open` 内 gap 5）；
- vault 外只读（lock）：`calc(58px + 2.5em)`（clean 基数 + 锁图标 10 + `.tab-open` 内 gap 5）；
- pin（vault 内标签可 pin，与 dirty 可叠加；lock 是 vault 外只读标签、不能 pin）：每叠加一枚
  pin 图标 SHALL 加 15px（10px 图标 + `.tab-open` 内 gap 5）——clean + pin
  `calc(58px + 2.5em)`、dirty + pin `calc(69px + 2.5em)`；
- dirty 与 lock 当前互斥；若未来同时出现，最小宽度 SHALL 取两者 chrome 之和
  `calc(69px + 2.5em)`，不得被 dirty 规则错误覆盖。

收缩时 `.tab-name` SHALL 保持 `min-width: 0` 与 ellipsis；dirty 点、只读锁图标、pin 图标与关闭钮 MUST
完整可见、不得相互压叠，关闭钮 MUST 仍是可点击的真实目标。实现 MUST 使用 CSS flex 与
min-width，MUST NOT 引入 JS 量宽、容器查询或新断点。

#### Scenario: 静止态比 Stage 1 收紧且几何不重叠

- **WHEN** 1200px 窗口下打开单个 / 两个长名标签，或让某标签 dirty / vault 外只读 / pin
- **THEN** 清洁标签宽度比 Stage 1 chrome（右 padding 12 / 两个 gap 7）窄 6px，dirty 与 lock
  标签窄 8px；左 padding 仍为 12px，右 padding 8px，两个 gap 均为 5px；字号、29px 高度、
  16×16 关闭钮、dirty 点 / 锁图标 / pin 图标与 `max-width: 230px` 不变；name 不压关闭钮、图标不越界

#### Scenario: 空间不足时收缩到状态下限

- **WHEN** 长名标签数量使标签栏溢出
- **THEN** 标签按 flex 收缩，宽度不低于该状态 min-width；clean / dirty / lock 以及各状态叠加 pin 的下限生效

#### Scenario: 长名 ellipsis 且关闭钮可见

- **WHEN** 收缩后的标签文件名超长
- **THEN** 文件名以 ellipsis 截断，name 右缘不压 close，dirty 点 / 锁图标 / pin 图标 / close 均完整可见

#### Scenario: ⌘ 动态序号不错位

- **WHEN** 标签处于收缩态并按住 Command
- **THEN** 1–9 的绝对定位序号仍落在 12px 左内边距槽内，不覆盖文件名或关闭钮

#### Scenario: 窄窗与双 pane 可用

- **WHEN** 窗口变窄或分栏为双 pane，每个标签槽变窄
- **THEN** 标签按同一 min-width 规则收缩，close / dirty / lock / pin 仍可见，活跃标签 reveal 不回归

#### Scenario: 容量边界与横向滚动

- **WHEN** 依次打开 10 / 11 / 12 / 14 个长名标签
- **THEN** 10 / 11 个可在槽内收缩容纳；12 个开始溢出，14 个留出稳定溢出带且横向滚动仍承载溢出；
  键盘切换与关闭后的活跃标签仍完整可见

#### Scenario: 收缩态的真实关闭点击

- **WHEN** 标签处于收缩态，用户点击某个标签的关闭钮
- **THEN** 关闭的是该标签本身；剩余标签不低于状态下限、name / 图标 / close 互不压叠，活跃标签
  仍完整可见

#### Scenario: pin 标签不缩成图标且按同一宽度规则收缩

- **WHEN** 一个长文件名标签被 pin 且标签栏空间不足
- **THEN** 它仍显示文件名（超长时 ellipsis）与 pin 图标，`max-width: 230px` 不变，宽度按同一 flex
  规则收缩但不低于 clean + pin 的 min-width；MUST NOT 变成仅图标或首字的窄槽；pin 图标、文件名、
  dirty 点 / 锁图标、关闭钮互不压叠

## ADDED Requirements

### Requirement: pin 标签的固定位置与生命周期

pin 是**位置**语义（Alex 已裁决）：pin 一个标签 SHALL 把它固定在本 pane 标签条的最左，而不是把它缩成图标 / 首字或改变它的宽度与标题字形。每个 pane SHALL 维护自己的 **pin 顺序**：先被 pin 的在前，后来 pin 的追加在末尾。标签栏的显示顺序 SHALL 为「pinned 组按 pin 顺序在前，其余标签按打开顺序在后」（打开顺序定义见「单 EditorView + 每标签留存 EditorState」）；pin 状态 SHALL 逐标签持有（同一标签在 pane 间移动时随标签走，见 `pane-layout` 的「会话所有权」）；pin 顺序 SHALL 是 per pane 的。

**入口** SHALL 有两条且共享同一实现与同一状态：标签右键菜单的第二项（vault 内标签为按 pin 状态切换的 `Pin Tab` / `Unpin Tab`；vault 外只读标签为**禁用且不隐藏**的 `Pin Tab`，见「标签的关闭操作」）与命令 `tab.toggle-pin`（切换活跃 pane 的前台标签；命令与键位见 `keymap-commands` 的「标签 pin 命令——tab.toggle-pin」）。右键路径 MUST NOT 改变前台标签；命令路径 MUST NOT 影响非活跃 pane。**vault 外只读标签不能 pin**：`tab.toggle-pin` 当前台是它时 SHALL 为空动作（不报错、不提示、不改状态）；它没有 pin 状态、不得出现 pin 图标，也不得写入 `pinned`。pin 一个未 pin 的标签 SHALL 使它成为 pinned，并追加到本 pane pin 顺序末尾；unpin 一个 pin 标签 SHALL 把它从 pin 顺序移除，并回到未 pin 组中按打开顺序的位置。对已 pin 的标签再 pin、对未 pin 的标签再 unpin SHALL 是空动作（无重复、无报错）。

pin SHALL NOT 改变文档状态：不改 `EditorState`、撤销史、选区、滚动位置、dirty 判定、保存粒度，也不改标签文本 / 字体 / 字号 / `max-width`。pin 图标、宽度与可达性口径见「标签栏的显示与形态」与「标签的紧凑静止态与空间不足时的自适应收缩」。

**与预览态**：本版不存在预览标签（预览机制已随 change `preview-tab-removal` 退场，MUST NOT 重新引入）：没有可被 pin 的预览态，也不存在「由临时转常驻」的切换。本版「pin 即常驻」的可观察语义是：pin 标签 MUST NOT 被单击文件树或普通链接点击就地替换，只能被显式关闭（显式动作另存为 / 恢复崩溃备份 / Back·Forward 就地改它的内容不算被替换，pin 保留）；所有有路径的 vault 内标签在现状本就入盘且随重启恢复。若未来重新引入可被就地替换的预览标签，则 pin 它 SHALL 使其转为常驻（不得被普通单击替换、随 vault 持久化）；本版不为该未来情景新增预览态。

**关闭**：显式关闭单个标签的全部既有入口（⌘W / × / 右键 Close）SHALL 照常关闭 pin 标签，pin 状态不转移到别的标签；dirty 的 pin 标签显式关闭 SHALL 走既有三出口确认（保存并关闭 / 放弃修改并关闭 / 取消），口径与普通标签完全相同。三条批量关闭（Close Other Tabs / Close Tabs to the Right / Close All Tabs）SHALL 跳过 pin 标签，细节见「标签的关闭操作」。显式关闭一个 pin 标签后，该标签的 pin 状态随之消失；再次打开同一文件是一个普通（未 pin）标签，MUST NOT 从历史恢复 pin。

**跨 pane 移动与并 pane**：pin 状态跟随标签，不随 pane 丢失。跨 pane 移动（含在另一 pane 打开已开文件）时，pin 标签在目标 pane 仍是 pinned 并追加到目标 pane pin 顺序的末尾；未 pin 标签落在目标 pane 未 pin 组的末尾。`pane.close` / `harness.toggle` 合并两个文档 pane 时，左 pane（root）的 pin 顺序在前、并进来的 pane 的 pin 顺序按相对顺序追加在后，pin 状态全部保留（与未 pin 标签既有「左 pane（root）在前、并入的在后」一致，与被收起的是哪一个 pane 无关；口径见 `pane-layout` 的「会话所有权——移动标签，非复制」）。本版没有标签拖拽排序 / 拖拽搬移；pin 顺序不由拖拽改变。

**持久化与生命周期**：pin 状态与 pin 顺序 SHALL 按 vault 持久化；存储位置、字段形状、读写与校验口径以 `vault-workspace` 的「按 vault 持久化 pane 布局」为准（同一份 per-vault 会话文件 `vault-sessions/<vault-id>.json` 的 `panes[].pinned` 有序数组；MUST NOT 另建状态文件）。重启 / 切换 vault 后 SHALL 按存储的 pin 状态与 pin 顺序恢复显示顺序。pin 状态属于打开中的标签对象、不属于文件：关闭标签即清除该 pin（见上段）。**改名 / 删除**：app 内发起的改名 / 目录改名等既有 session 路径 remap SHALL 同步把 pin 列表里的路径映射到新路径，pin 状态与顺序不变（见 `fs-io` 的同名路径条款）；app 内与外部发起的删除、外部发起的改名均沿用 watcher 现状处置（标签留在旧路径、仍 pin、内容保留），重启装载时不可用条目（及其 pin 条目）按既有跳过口径丢弃并计一次数，其余 pin 顺序不变；MUST NOT 为不可用条目保留悬空 pin。**vault 外只读标签不能 pin**：它们本来就不入盘（持久化的唯一例外），没有 pin 状态、pin 图标或 `pinned` 条目；其菜单 `Pin Tab` 恒为禁用、`tab.toggle-pin` 为空动作（见上）。MUST NOT 因此新增另一个持久化文件或例外。

#### Scenario: pin 的标签固定在最左并按 pin 顺序

- **WHEN** 某 pane 按打开顺序有 A、B、C 三个标签，依次 pin C、pin B
- **THEN** 标签栏显示顺序变为 C、B、A（先 pin 的 C 在前、后 pin 的 B 在后、未 pin 的 A 按打开
  顺序跟在后面）；标签总数与三个标签的内容、dirty 状态都不变

#### Scenario: unpin 回到打开顺序中的位置

- **WHEN** 接上例，unpin C
- **THEN** 显示顺序变为 B、A、C（未 pin 标签按打开顺序 A、C 排列在 pinned 的 B 之后）；
  EditorState、选区与滚动位置不变

#### Scenario: pin / unpin 幂等且不改变编辑状态

- **WHEN** 对已 pin 的标签再次执行 pin；对未 pin 的标签执行 unpin；另对一份 dirty 且滚到中部的
  pin 标签执行 unpin 再 pin
- **THEN** 前两次是空动作（顺序、状态不变、无报错）；后一次标签的 dirty 标记、撤销史、选区、
  滚动位置原样保留

#### Scenario: 命令切换前台，右键菜单只作用于右键目标

- **WHEN** 双 pane（左 A、B 前台 B；右 C 前台 C），执行 `tab.toggle-pin`；另右键左 pane 的 A 并选
  Pin Tab
- **THEN** 第一次只 pin 左 pane 前台 B（右 pane C 不变）；第二次只 pin 右键目标 A，左 pane 前台
  仍是 B（右键不改上下文）；两条入口的 pin 状态与 pin 顺序一致

#### Scenario: 关闭 pin 标签后再打开是未 pin

- **WHEN** 关闭一个 pin 标签，再从文件树重新打开同一文件
- **THEN** 新标签是未 pin 标签，按打开顺序排在未 pin 组，不是最左的 pinned 组；MUST NOT 沿用已关
  标签的 pin 位置

#### Scenario: 重启恢复 pin 状态与 pin 顺序

- **WHEN** 某 vault 里按打开顺序开着 A、B、C，依次 pin C、pin B，切到另一个 vault 再切回（或重启）
- **THEN** 装载完成那帧的标签栏显示 C、B、A，C 与 B 带 pin 图标并在 pinned 组，A 是未 pin；
  切换 / 重启前后 pin 顺序不变

#### Scenario: app 内改名后 pin 状态与持久化路径随迁

- **WHEN** 一个 pin 着的 `a/x.md` 经文件树改名为 `a/y.md`（或所在目录改名），然后切换 vault 再切回
- **THEN** 该标签仍 pin 且 pin 顺序不变，落盘的 `pinned` 与新 `tabs` 都是新路径，MUST NOT 留有旧
  路径；再次启动仍以新路径恢复为 pinned

#### Scenario: pin 文件缺失时恢复丢弃它且不影响其余 pin

- **WHEN** 某 vault 里 pin 着 P（顺序在前）与 Q，关闭应用后 P 在磁盘上被删除，随后重新打开该 vault
- **THEN** P 按既有不可用条目跳过并计一次数（MUST NOT 逐条报错）；只剩 Q 是 pin 且仍是最左；
  Q 的 pin 顺序与其余未 pin 标签的打开顺序保持不变；MUST NOT 为 P 留下悬空 pin 条目

#### Scenario: vault 外只读标签不能 pin：菜单项禁用且命令为空动作

- **WHEN** 通过快速打开打开一个 vault 外只读文件；右键它查看菜单第二项，随后把它切为前台并执行
  `tab.toggle-pin`
- **THEN** 菜单仍有六项，第二项 `Pin Tab` **可见但禁用**（不是隐藏、不是 `Unpin Tab`，按统一导航
  合同键盘游标跳过它）；执行 `tab.toggle-pin` 是空动作：不报错、不提示、不改变标签顺序与 pin
  状态，该标签保持只读、不出现 pin 图标；切换 vault 后它随整窗上下文作废，MUST NOT 出现在会话
  文件、`pinned` 或恢复结果里