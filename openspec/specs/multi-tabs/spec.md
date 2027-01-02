# multi-tabs Specification

## Purpose

定义多标签会话的落地口径：每个文档 pane 一个 `EditorView` + 每标签独立 `EditorState`（切换经 `view.setState`，撤销史/语法树/选区随标签留存），标签栏的显示与形态、打开语义（树上的单击 = 当前标签就地打开、⌘-点击 = 新标签并保留当前标签，双击 / 其它修饰键同单击；文档内链接跟随不新开、另存为与恢复备份就地替换前台标签）、按标签隔离的 dirty 判定与保存粒度、文件树高亮联动与空态。由 change `add-multi-tabs` 归档并入（2026-09-17，实现 M149），并由 change `remember-reading-position` 归档并入（2026-09-24，实现 M194——打开文档时按 vault 恢复上次阅读位置）；change `preview-tab-removal` 归档并入（2026-09-28，实现 M254）后，预览 / 固定标签的二元性整条退场，承载条由「打开语义」接替。由 change `pane-system-split-view` 归档并入的增量（2026-10-05，实现 M315–M322）：标签条按 pane 各自承载（双 pane 时标题栏标签区左右分区、槽宽随分隔条），⌘S / 保存粒度、树高亮、打开落点、dirty 守卫全部改以「活跃 pane 的前台标签」与「全部 pane 的全部标签」为口径，每个文档 pane 各建一个 `EditorView`。

## Requirements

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
左右分区为两槽——左槽承载左 pane 的标签条、右槽承载右 pane 的标签条，两槽分界 SHALL
跟随分隔条（右槽左缘对齐分隔条 hairline，口径见 `ui-design-system` 的「应用骨架布局」），顶部恒为一条横带（MUST NOT 出现第二条横带）。
双 pane 时标题栏右簇 SHALL 同步退让（harness 开关钮隐藏；产品标识块在 traffic 区，不退让；定义见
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
  两槽分界跟随分隔条（右槽左缘对齐分隔条 hairline），顶部恒为一条横带；`c.md` MUST NOT 出现在左槽；收起 pane 后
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

### Requirement: 保存粒度按标签隔离

dirty 判定基准、磁盘 revision（CAS 基准）、在途保存标记、崩溃备份的 debounce
定时器 SHALL 一律**按标签的文档路径**键控（跨全部 pane 同一张键空间，同一文档路径同一时刻
至多一个标签——见 `pane-layout` 的「会话所有权」）。MUST NOT 存在跨标签共享的单值。

`⌘S` SHALL 只保存**活跃 pane 的前台**标签。崩溃备份的 debounce SHALL 逐标签独立：切标签
MUST NOT 把待写的定时器带到新文档上（否则会把 A 的备份挂到 B 的路径上，属静默错位）；
活跃 pane 切换 MUST NOT 改变各标签备份 debounce 的归属。本 change 之前这里的约束对象是
自动保存的 debounce 定时器与暂停原因集合（`paused`）；自动保存整条移除后，**同一条不变量
（定时器按路径键控、不跨标签共享）落在崩溃备份的 debounce 上**——它现在是 dirty 内容唯一
的定时写入者，错位的代价从「写错文件」变成「恢复时给出错路径的内容」。

外部变更的处置 SHALL 对**全部 pane 的全部**打开的文档生效，MUST NOT 只查活跃 pane 的前台
那一个（双 pane 下后台 pane 的后台标签被外部修改会漏报）。每条保存侧提示 SHALL 点名它说的
是哪一份文档。

关闭有未保存修改的标签 SHALL 先给确认，三个出口：保存并关闭 / 放弃修改并关闭 / 取消。保存
未闭环（冲突 / 写失败 / 无落盘基准）时 MUST NOT 关闭该标签；「放弃修改并关闭」SHALL 同时清除
该路径的崩溃备份（备份随 dirty 生命周期，见 `fs-io` 的「崩溃备份与恢复入口」）。收起 pane
（`pane.close`）不经此确认——标签是移动而非关闭（见 `pane-layout` 的「pane 命令族」）。

后端退出守卫（`DirtyState`）的镜像 SHALL 取「**全部 pane 的全部**标签有未保存修改」的并集
——MUST NOT 只看活跃 pane 的前台标签，否则其他 pane 里的修改在退出时会被静默放行。

#### Scenario: ⌘S 只存前台标签

- **WHEN** 双 pane：A 的前台 `a.md` 与 B 的前台 `b.md` 都有未保存修改，活跃 pane 是 A，按 ⌘S
- **THEN** `a.md` 落盘并清 dirty；`b.md` 仍带 dirty 点、B 的文档仍为未保存

#### Scenario: 切换标签不把自动保存带到新文档

- **WHEN** 在某 pane 的 A 里输入后立刻切到同 pane 的 B（A 的崩溃备份 debounce 尚未到期），
  随后不再输入
- **THEN** 备份目录里出现的是 A 的路径与 A 的内容（A 仍 dirty），B 的路径不会多出一份
  属于 A 的备份；两个标签在 vault 内的磁盘文件都不被改写（scenario 名保留自 M149：约束对象
  已由自动保存 debounce 换成崩溃备份 debounce，不变量同一条【定时器按路径键控】）

#### Scenario: 后台标签的外部变更也被处置

- **WHEN** 双 pane，A 前台 `a.md`、B 前台 `b.md`（均干净），活跃 pane 是 A，B 的 `b.md` 被外部修改
- **THEN** `b.md` 自动重载并给出点名 `b.md` 的提示；MUST NOT 因为它在活跃 pane 之外而漏报

#### Scenario: 关闭 dirty 标签先确认

- **WHEN** 关闭一个有未保存修改的标签（任一 pane）
- **THEN** 出现带三个动作的确认（保存并关闭 / 放弃修改并关闭 / 取消）；选「保存并关闭」时先落盘再关闭，保存失败则不关闭

#### Scenario: 退出守卫取全体标签的并集

- **WHEN** 双 pane，只有非活跃 pane 里的一个标签有未保存修改，前端镜像给后端的 dirty 值
- **THEN** 镜像值为 true（退出会被拦下并给出提示）

### Requirement: 文件树联动与空态

文件树的高亮 SHALL 跟随**活跃 pane 的前台**标签的文件；没有打开任何文件（包括关掉最后一个
标签）时 SHALL 清空高亮，modeline MUST NOT 显示文件名或「无当前文件」之类的占位字样（change `slim-modeline-path-jan01`）。活跃 pane 切换或
活跃 pane 内切换标签时，高亮 SHALL 在同一帧内移到新目标的行上，原行不再高亮。
`syncActiveDocument` 是「活跃 pane 的前台标签 ⇄ chrome」的唯一同步点，MUST NOT 存在第二个
同步通道。

**前台变化时左栏自动跟随**（Alex 2027-01-01 裁决，默认开、不设开关）：前台文档**变化**时（打开、切标签、
活跃 pane 切换、关标签后的相邻激活、会话恢复的激活），文件树 SHALL 对新前台的路径执行一次
`file-tree`「在树中定位路径」的同一份定位：展开它的全部祖先、按该 requirement 的滚动落点（完整可见不动，
否则滚到左栏垂直居中）把该行滚进左栏、标成当前行。祖先里有惰性目录（fs-io 惰性档 / vault 的 VCS 忽略声明）时 SHALL 同样跟随，经按需取数逐层
展开（Alex 2027-01-01 原话：「去掉例外，全部跟随」）。路径不在树模型里（vault 外只读、已删除、不显示档）
时 SHALL 只按上段写当前行，MUST NOT 展开或滚动；该路径之后出现在树模型里（watcher 回响、按需取数）且仍是
前台时 SHALL 补一次跟随——「已跟随」只在定位真正落地后才记。同一前台路径的重复同步（pin / unpin、关后台标签等）
MUST NOT 再次展开或滚动——用户手动折叠或滚走之后不被拽回；换 vault 后新树的第一个前台文档照常跟随。
惰性取数在途时前台又换走，较早的跟随 MUST NOT 落地（不展开、不改当前行、不滚动）。
**由文件树点击发起的打开是落点的一个例外**（评审 r2 N-1）：那一行就在指针下，跟随 SHALL 只展开祖先、标当前行，
并只把被左栏边缘裁掉的那一截补进可视区（完整可见时不动），MUST NOT 滚到居中——否则行会从指针下跑走，双击的
第二下会落到别的行上、就地打开另一个文件。其余入口（快速打开、wikilink、标签切换、harness 路径链接、菜单定位）
照旧按居中落点跟随。跟随的驱动点
SHALL 就是 `syncActiveDocument`，MUST NOT 另建同步通道。

**定位请求是这条规则的一个显式例外**（Alex 2026-10-01 裁决维持）：收到「在树中定位路径」
（`file-tree` 的同名 requirement；入口是标签菜单的 Reveal in File Tree）时，高亮 SHALL 改为跟随
**被定位的那一行**——用户此刻点名要看的是那个文件，留着他刚才的标签高亮会让「滚到哪儿去了」失去
落点。这条例外 SHALL 在下一次前台文档变化时结束：`syncActiveDocument` 那一拍把
当前行按活跃 pane 的前台标签重写（其实现见 `src/main.ts`，本 capability 只要求那条重写存在且生效）。

#### Scenario: 切换标签时树高亮跟随

- **WHEN** 活跃 pane 里有标签 A 与 B 分别指向不同文件，从 A 切到 B
- **THEN** 文件树的高亮移到 B 对应的那一行，A 的行不再高亮

#### Scenario: 活跃 pane 切换时高亮同帧换源

- **WHEN** 双 pane（A 前台 `a.md`、B 前台 `b.md`），焦点从 A 的 contentDOM 移到 B 的 contentDOM
- **THEN** 文件树高亮同帧从 `a.md` 的行移到 `b.md` 的行，modeline 右段读数同帧换成 `b.md` 的

#### Scenario: 定位到非前台标签的文件时高亮跟随被定位的那一行

- **WHEN** 前台是标签 A，对指向另一个文件的标签 B 执行定位
- **THEN** 树的高亮落在 B 的那一行（A 的行不再高亮）；此后切换前台标签时高亮按活跃 pane 的前台标签重写

#### Scenario: 关掉最后一个标签回空态

- **WHEN** 依次关闭活跃 pane 的所有标签
- **THEN** 标签区隐藏（单 pane）、modeline 右段读数清空、文件树无高亮；此后单击树里的
  文件开一个标签（开在活跃 pane）

#### Scenario: 打开折叠目录里、首屏外的文件时左栏跟随

- **WHEN** 树里 `zz/sub/deep.md` 的祖先都折叠且该行在左栏首屏之外，用户打开它
- **THEN** `zz`、`zz/sub` 展开，`deep.md` 行滚到左栏垂直居中、完整可见并是唯一当前行

#### Scenario: 惰性目录下的文件同样跟随

- **WHEN** `lz` 是惰性目录（其子孙不在装载枚举里），用户打开 `lz/inner/hidden.md`
- **THEN** 树逐层按需取回 `lz`、`lz/inner` 并展开，`hidden.md` 行进视口并成为当前行

#### Scenario: 同一前台的重复同步不把手动折叠拽回

- **WHEN** 前台是 `zz/sub/deep.md`（左栏已跟随），用户把 `zz` 折起，随后 pin / unpin 该标签
- **THEN** `zz` 保持折叠、左栏不滚动；之后切到别的标签再切回时照常跟随

#### Scenario: 打开时还不在树里的文件在出现后补一次跟随

- **WHEN** 前台文档 `a/b/new.md` 打开时树模型里还没有它（新建后立即打开，watcher 回响未到），随后回响把它加进树
- **THEN** 回响落地后 `a`、`b` 展开，`new.md` 行滚进左栏并成为当前行；此前不展开、不滚动

#### Scenario: 点左栏底部半露出的行不把它滚走

- **WHEN** 左栏底部一行被底边裁掉一截，用户单击它打开该文件，或在 150ms 内连点两下
- **THEN** 左栏只把被裁的那一截补进来（`scrollTop` 的变化不超过被裁高度），该行成为当前行；连点两下打开的仍是
  同一个文件（标签数不变）

### Requirement: 打开文档时恢复上次阅读位置

一份文档被**装载**到标签时（单击 / 双击 / ⌘-点击文件树、快速打开、文档内链接跟随、装载后按 vault 的
标签列表恢复标签），系统 SHALL 在当前 vault 的已存阅读位置里查该文档：命中时视口 SHALL 恢复到该位置——该位置
所在的**行**停在视口内的同一相对偏移，MUST NOT 停在篇首。没有历史（该文档从未被读过 / 条目已被清理 /
存储不可读）时 SHALL 从篇首开始，且 MUST NOT 给出任何提示：恢复位置是便利而不是承诺，一次失败不该
打扰阅读。

恢复 SHALL 只施加于**新装载**。命中「同一个文件已经打开的标签」时 SHALL 只切到既有标签并保留该标签
**应用运行期内**的位置（切标签的既有语义），MUST NOT 用盘上的位置改变读者的视口。

本能力的适用面 SHALL 覆盖 md 与 code 两种模式（位置锚与模式无关），MUST NOT 只对其中一种生效。

恢复 SHALL 与 ADR 0003 §3 的铁律一致：MUST NOT 写进文档内容、MUST NOT 在 vault 目录里产生文件、
MUST NOT 改变磁盘文件的字节。存储的位置是篇首时 SHALL 按篇首呈现，MUST NOT 让页首的内边距被顶出画。
恢复 SHALL NOT 阻塞首帧与界面可交互性，也 MUST NOT 在打开 1MB Markdown < 100ms 与 keypress-to-paint
< 16ms 两条阈值对应的路径上新增解析或文档遍历（ADR 0002 §6）；位置的持久化通道见 `vault-workspace`
的「按 vault 持久化阅读位置」。

**vault 外只读会话**（`quick-open` 的 D2 倾向侧）MUST NOT 记录阅读位置、也 MUST NOT 尝试恢复：
它的键不是 vault 相对路径，`vault-workspace` 的「按 vault 持久化阅读位置」本就在写入与读取两侧丢弃
绝对路径键——本 capability 据此显式认定它没有阅读位置，MUST NOT 为它新增例外或另一套键空间。

已知边界（如实记录）：恢复的是「文档位置锚 + 相对视口偏移」而不是像素；文档含异步加载的图片时，恢复
发生在图片字节到达之前，落点可能随内容高度变化而偏，由编辑器的滚动锚定把参照行维持在视口顶（实测口径
与未验证项见 change 的 design §7）。文件在两次会话之间被外部改写、或已被改名 / 移动时，位置不保证
仍然贴切——本能力不做内容比对，也不追踪改名。

#### Scenario: 重新打开一份读了一半的文档

- **WHEN** 在一个 vault 里打开某文档、滚动到中部，随后关闭该标签（或关闭应用）再次打开同一份文档
- **THEN** 视口回到上次离开的位置：顶部可见行与离开时相同，MUST NOT 停在篇首

#### Scenario: 已打开的标签不被盘上的位置拽走

- **WHEN** 文档 A 已在某个标签里打开并滚到中部，用户再次「打开」A（单击文件树 / 从别处跟随链接到 A）
- **THEN** 只切到既有标签，A 的视口停在原处——MUST NOT 跳回盘上记录的位置，也 MUST NOT 跳回篇首

#### Scenario: 没有历史时从篇首开始且无提示

- **WHEN** 打开一份从未打开过的文档（或该文档的阅读位置条目已被清理 / 存储不可读）
- **THEN** 从篇首开始，且不出现任何提示

#### Scenario: 篇首位置按篇首呈现

- **WHEN** 上次离开时该文档停在篇首，本次重新打开它
- **THEN** 视口呈现篇首：正文顶部的内容与内边距与初次打开一致，MUST NOT 出现「顶部留白被顶出画」

#### Scenario: code 模式同样恢复

- **WHEN** 打开一份非 md 文本文件、滚到中部后关闭标签，再次打开同一文件
- **THEN** 视口同样回到上次离开的位置（本能力不因模式而失效）

#### Scenario: 快速打开同样恢复阅读位置

- **WHEN** 一份 vault 内文档上次读到中部后被关闭，用户用快速打开再次打开它
- **THEN** 视口回到上次离开的位置（与文件树点击同一条恢复路径），MUST NOT 停在篇首

#### Scenario: 外部只读标签不记也不恢复位置

- **WHEN** 打开一个 vault 外只读标签并滚动到中部，随后关闭它、再次用快速打开打开同一文件
- **THEN** 视口从篇首开始；配置目录的阅读位置文件里不出现该绝对路径的条目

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
三条关闭项是 M257 裁决（原中文措辞留在 `src/copy-data.ts` 备查），定位项是 Alex 2026-10-01 的裁决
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
（文件树无高亮、modeline 右段读数清空、单 pane 时标签区隐藏；空工作区的正文不是焦点落点）；若该 pane 还留有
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
- **THEN** 三条全部关闭（包括右键那一条），该 pane 回到空工作区：文件树无高亮、modeline 右段读数清空、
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

### Requirement: vault 外只读标签的可见标记

vault 外只读标签（`session.external`）的可见标记 SHALL 是一枚小型锁形图标，MUST NOT 用文字后缀
（如「· 只读」）：图标取既有细线 SVG 工艺（10×10、`currentColor`、1.3px 描边），带 `aria-hidden`，
排在文件名之前；可见标签文字 SHALL 只有文件名。只读语义对读屏用户 SHALL 由按钮的可访问名承担
（`{名称}（vault 外只读）`），MUST NOT 依赖图标传达——图形不会自动进入可访问名。判据 SHALL 是
`session.external`：vault 内标签 MUST NOT 出现该图标。vault 外只读文件的完整绝对路径 SHALL 由该标签的悬停提示给出，这是界面上唯一的路径读数（change `slim-modeline-path-jan01` 删掉了 modeline 的路径段）。图标 MUST NOT 引入新 token / 色值 / 字号
（颜色取既有 `--text-2`，三主题由 token 体系覆盖）。

#### Scenario: 只读标签的可见标记

- **WHEN** 通过快速打开打开一个 vault 外绝对路径
- **THEN** 该标签可见文字只有文件名，文件名前有一枚 `aria-hidden` 的锁形图标；按钮的可访问名仍是 `{名称}（vault 外只读）`，悬停提示 SHALL 是完整的绝对路径，并在其后追加一句明确原因（D1115「文件不在当前 vault，因此只读」）；这句原因 MUST NOT 改变可访问名

#### Scenario: vault 内标签没有该图标

- **WHEN** 打开一个 vault 内文件
- **THEN** 它的标签不出现锁形图标（负向对照：判据不是「所有标签」）

### Requirement: 标签的短暂导航高亮

当一次**路径导航**动作（harness 路径链接，含工具卡片，见 `harness` 的「输出中的 vault 路径
可点击」）命中**已经打开**的标签时（目标文件已是前台文档，或位于同 pane 的后台标签），该标签
SHALL 获得一次**短暂导航高亮**（下称「闪烁」）：在既有标签外观上叠一层选中档底色，约 1.4 秒后
自动消退。闪烁是「你点的那条路径在这里」的定位反馈，MUST NOT 被理解为激活态——闪烁期间该标签
的激活态、dirty 点、关闭按钮与读屏名均不变。它 MUST NOT 构成第二种标题形态：标题字形、字重、
文字色与读屏名均不变，只有底色层变化（与「标签栏的显示与形态」的「形态只由前台决定」不冲突，
因为它不是标题形态）。

闪烁 SHALL 按**会话对象**记账，MUST NOT 只在 DOM 节点上挂一个 class 了事：标签栏全量重建时，
若重建后的标签仍属于同一个被闪烁的会话，该 class SHALL 被重新施加；会话关闭、关 pane 或双
pane 收拢导致标签栏销毁时 SHALL 立即清理计时器与状态。标签栏实例 SHALL 暴露销毁入口
（`TabsHandle.dispose()`），由 pane 装配层在销毁编辑器之前调用（或登记进宿主的退订表），
MUST NOT 依赖「DOM 没了自然就好了」；计时回调若发现槽已卸载，MUST 先清空闪烁状态与计时器
再返回，MUST NOT 留下指向已销毁节点的状态。同一入口再次命中同一标签 SHALL 重置消退计时，MUST NOT 叠加第二层
高亮或留下残影；闪烁中途命中另一个标签 SHALL 把高亮整块换到新标签（同一时刻至多一个标签闪烁）。

闪烁 MUST NOT 改变标签的几何（宽高、内边距、字号、字重、圆角、位置），MUST NOT 触发重排或
滚动；它只是底色层的瞬态变化。闪烁期间 MUST NOT 把该标签拍进视觉基线——验收截图须等它消退后
再拍（或显式等待 1.4 秒 + 一帧）。

视觉取值 SHALL 走 token 层：底色取 `--sel-band`（三主题各自现行值），MUST NOT 新造色值；
`--sel` 在 light 主题下与激活标签的 `--content-bg` 过近，MUST NOT 用作本高亮的底色。eink 下
同样取 `--sel-band`（现行值 `#b9b9b9`）；文字色保持该标签原值（不因闪烁改写），不新增色值或
描边。样式声明
SHALL 排在 `.tab.is-active` 与 `.tab:hover` 之后（同特异性、后声明者胜），使指针停在标签上时
闪烁仍可见。

闪烁时长 SHALL 复用仓内既有的导航反馈常量（`NAVIGATION_HIGHLIGHT_MS`，1400ms），MUST NOT
新造第三个时长值；它与编辑器行高亮的消退窗口同长，两者同时发生时同拍消退。

#### Scenario: 已打开标签闪烁一次后消退

- **WHEN** 一次导航命中一个已经打开的标签
- **THEN** 该标签立刻带上闪烁态（底色为 `--sel-band` 的计算值），约 1.4 秒后闪烁态消退，标签
  回到原来的外观；激活态、dirty 点与读屏名全程不变

#### Scenario: 重复命中重置计时

- **WHEN** 闪烁尚未消退时再次命中同一标签
- **THEN** 消退计时从这次命中重新起算，只保留一层高亮；约 1.4 秒后只消退一次，不残留

#### Scenario: 全量重建不丢闪烁态

- **WHEN** 闪烁期间标签栏因其它原因全量重建（如另一个标签的 dirty 变化触发重绘）
- **THEN** 被闪烁的会话对应的新标签仍带闪烁态，消退计时继续有效；MUST NOT 因 DOM 重建而提前
  消失或永久残留

#### Scenario: 切换与关闭立即清理

- **WHEN** 闪烁期间用户关闭该会话，或标签栏整体卸载
- **THEN** 闪烁态与计时器立即清理；不出现指向已销毁节点的回调，不把闪烁带到别的标签上

#### Scenario: 闪烁中收 pane

- **WHEN** 双 pane 下右 pane 的标签正在闪烁，用户收起该 pane
- **THEN** 该 pane 的 `TabsHandle.dispose()` 被调用，闪烁状态与计时器立即清空；不留残留
  class、不产生指向已销毁节点的回调；左 pane 的标签外观不受影响

#### Scenario: 闪烁不改变几何

- **WHEN** 对比闪烁前后的标签矩形（宽、高、位置）与文字样式
- **THEN** 全部逐值不变；只有底色变化，不触发重排或标签栏滚动

#### Scenario: eink 下的闪烁可辨

- **WHEN** eink 主题下触发一次标签闪烁
- **THEN** 标签底色为 `--sel-band`（eink 现行值 `#b9b9b9`）、文字色保持标签原值，闪烁可辨；
  不新增色值或描边

### Requirement: 保存全部（document.save-all）

系统 SHALL 提供统一的「保存全部」命令 `document.save-all`，它保存**全部 pane 的全部**脏标签，
并在保存之后完成一组**可判定的落盘屏障**：

1. 全部脏标签逐条保存（一条失败不打断其余；任一未闭环即整体失败）；
2. 标签会话 SHALL 真实落盘（不只是排期防抖写）；写失败 SHALL 使整体失败；
3. 阅读位置 SHALL 真实落盘（无待写内容视为成功）；写失败 SHALL 使整体失败；
4. 屏障期间出现新的未保存修改 SHALL 使整体失败（不得对一个已经又变脏的界面报成功）；
5. 后端退出守卫的 dirty 镜像 SHALL 以一次 awaited 往返同步为「无脏标签」；同步失败 SHALL 使整体
   失败。

系统 SHALL 维护一份**追加式**的保存全部状态日志（`save-all-log s<seq>:g<代次>:<状态> …`，视觉
隐藏、AX 可达）：每次命令调用 SHALL 追加带单调 seq 的记录，真正开始的保存全部 SHALL 追加 `running`
并以新代次标记，终态 SHALL 追加 `ok` 或 `failed`，并发被拒的触发 SHALL 追加 `busy`（同一代次）。

只有上述五步全部成功，系统 SHALL 追加 `ok` 并给出正向终态（D1049）；任一步失败 SHALL 追加
`failed` 并给出失败终态（D1050），MUST NOT 清除任何标签的 dirty、MUST NOT 以「没有错误提示」
「界面上的 dirty 点消失」或任何缺失读数冒充成功。外部自动化 SHALL 只接受「触发后第一条新记录为
running，且随后出现**同代次** ok」作为本次操作成功；无归属的更高代 ok、同一代次的旧 ok、以及被
其它代次 ok 覆盖的 busy / failed MUST NOT 放行。

标签会话与阅读位置的真实落盘结果 SHALL 由后端可判定地报告（磁盘写失败 MUST NOT 以成功回包，
普通调用方的降级与 warning 语义保持不变）。屏障在后端 dirty 镜像同步的 await 返回后 SHALL 再查一次
dirty；出现新 dirty 时 SHALL 先把镜像恢复为 true 再走失败终态，MUST NOT 用 false 覆盖新 dirty。
并发 / 重复触发 SHALL 采用单飞：第二次触发 MUST NOT 开启新代次或复用前一次的成功信号。

该命令 SHALL 经统一命令层执行并**默认不绑键**（登记在无默认键位清单）；原生 File → Save All
菜单项 SHALL 指向同一命令实现，MUST NOT 自带 accelerator（菜单键等价会截走 webview 的键位分发），
MUST NOT 另开第二条保存链路。图片标签与 vault 外只读标签没有保存落点，SHALL 被视作空操作。

既有 `⌘S` 的粒度不变：它 SHALL 只保存活跃 pane 的前台标签。

#### Scenario: 多标签一次保存全部

- **WHEN** 两个标签都带未保存修改，用户执行 `document.save-all`（命令或 File → Save All）
- **THEN** 两个标签都落盘并清除 dirty，出现正向完成终态；磁盘上两份文件都含各自的修改

#### Scenario: 屏障任一步失败不报成功

- **WHEN** 保存全部时任一标签写盘失败，或标签会话 / 阅读位置 flush 写失败，或屏障期间又产生新的
  未保存修改
- **THEN** 出现失败终态且不出现完成终态；仍然脏的标签保持 dirty，MUST NOT 被当作已保存

#### Scenario: 旧的完成信号不放行

- **WHEN** 上一次保存全部的成功提示仍在场，用户产生新的未保存修改后再次执行保存全部
- **THEN** 只有「本次触发第一条新记录为 running 且随后同代次 ok」才算成功；直接出现的更高代
  旧 ok、同一代次的旧 ok、被别代 ok 覆盖的 busy / failed、缺日志 / 空树 / 超时一律判失败

#### Scenario: 正向完成终态是唯一成功判据

- **WHEN** 自动化通道（验收的安装版暂停）需要在退出前确认「保存全部真的完成」
- **THEN** 它等待完成终态的**节点级精确出现**；AX 空树、AX 读失败、超时、或同一句话只出现在文档
  正文里，一律判失败，不得据此退出应用

### Requirement: 退出前的保存全部确认

有未保存修改时，后端退出守卫拦截 ⌘Q / 关窗后，前端 SHALL 显示**居中的模态弹框**作为唯一可见
出口，MUST NOT 只用瞬时 / 自消隐的 toast。弹框 SHALL 说明存在未保存修改，并提供三条动作：
「保存全部并退出」（主按钮、默认焦点）、「放弃全部并退出…」（destructive 样式、与其他动作分离、
MUST NOT 持默认焦点）与「取消」（次按钮）。

「保存全部并退出」SHALL 复用既有的保存全部屏障（与 `document.save-all` 同一实现）：保存全部
脏标签、标签会话真实 flush、阅读位置真实 flush、后端 dirty 镜像 awaited 同步，并在同步后复查
dirty。只有屏障报告全部成功且本地复查无新 dirty 时，才 SHALL 请求退出；保存失败 / 冲突 /
出现新 dirty 时 MUST NOT 退出，弹框与现场 SHALL 保持，错误 SHALL 可见，MUST NOT 自动重试。

「放弃全部并退出…」SHALL 在**同一个弹框**内进入第二确认，MUST NOT 叠出第二个遮罩。第一次选择
它 MUST NOT 保存、清理备份或请求退出；第二确认 SHALL 显示当前全部 pane 的实时 dirty 标签数
（MUST NOT 使用打开弹框时的旧快照），默认焦点 SHALL 落在「取消」，最终确认动作 MUST NOT 持默认
焦点。两个阶段的 Escape 均 SHALL 完整取消；取消后文档内容与磁盘文件逐字节不变。

最终确认后，前端 SHALL 先完成备份静默化（取消这些 dirty 路径的待写 debounce、阻止退出阶段排入
新备份、await 已在途的备份写入），再调用**独立的**显式 discard 退出命令。该命令 SHALL 逐条删除
这些 dirty 文档对应的崩溃备份，**全部删除成功后**才 SHALL 清 dirty 镜像并退出；任一删除失败
MUST NOT 退出、MUST NOT 清镜像，前端 SHALL 保持 dirty 与文档内容、恢复仍 dirty 文档的备份保护，
并 MUST NOT 自动重试。MUST NOT 只清 dirty 镜像放行退出，MUST NOT 清空整个 recovery 目录。

放弃路径 MUST NOT 调用保存屏障，MUST NOT 调用 `markCleanOf` 或伪造 dirty=false；dirty 真源 SHALL
保持到进程真正退出，vault 内原文件字节 SHALL 保持不变。保存全部在跑或有文档保存在写盘时 MUST NOT
开始清理（SHALL 给出可见提示并由用户稍后重新确认，MUST NOT 排队补做）。最终确认后 SHALL 单飞：
重复点击 / 取消 / Escape 均 MUST NOT 产生第二个清理或退出请求。

普通退出 SHALL 经后端命令执行，该命令 MUST 在退出前复核 dirty 镜像为 false；镜像仍为 true 时
MUST 拒绝退出并返回稳定错误码。普通退出守卫 MUST NOT 因本能力放宽；显式 discard 是另一条独立
入口，MUST NOT 通过给普通退出命令增加 mode 实现。前端 MUST NOT 通过合成键盘事件、Apple Event
或信号量绕过普通守卫。

「取消」SHALL 只关闭弹框，MUST NOT 退出、MUST NOT 保存或丢弃任何内容。正常干净退出 MUST NOT
出现弹框。

弹框 SHALL 满足：初始焦点落在主按钮；Tab / Shift+Tab 在弹框内循环（第二确认只在可见动作内）；
打开期间背景置 `inert`；关闭后焦点还原到打开前的元素。连续收到退出拦截通知时 MUST NOT 叠出
多个弹框、MUST NOT 重置确认阶段或触发重复退出；保存 / 清理 / 退出进行中收到的取消意图 MUST 被
忽略。

#### Scenario: 未保存时退出出现居中弹框

- **WHEN** 任一标签有未保存修改，用户按 ⌘Q（或点关闭窗口）
- **THEN** 应用不退出，出现居中的模态弹框，说明存在未保存修改，提供「保存全部并退出」「放弃全部
  并退出…」「取消」三条动作；「放弃全部并退出…」是 destructive 样式、与其他动作分离且不持焦点；
  背景不可交互，焦点在「保存全部并退出」

#### Scenario: 保存全部并退出

- **WHEN** 弹框内点「保存全部并退出」，保存屏障全部成功且没有新 dirty
- **THEN** 全部脏标签内容落盘、标签会话与阅读位置完成 flush，随后经受控后端命令退出；
  退出命令执行前复核 dirty 镜像为 false

#### Scenario: 保存失败保持弹框与现场

- **WHEN** 弹框内点「保存全部并退出」，保存冲突 / 写失败 / flush 失败 / 同步后出现新 dirty
- **THEN** 不退出；弹框仍在，错误可见，未保存内容仍在编辑器内；MUST NOT 自动重试

#### Scenario: 放弃全部并退出需要第二确认

- **WHEN** 有多个 dirty 标签，用户点「放弃全部并退出…」
- **THEN** 同一个弹框进入第二确认并显示实时 dirty 标签数；第一次点击 MUST NOT 保存、清理备份或
  退出；默认焦点落在「取消」；磁盘文件与编辑器内容逐字节不变

#### Scenario: 放弃全部并退出

- **WHEN** 第二确认中用户点「放弃并退出」
- **THEN** 备份写入先被静默化并等完在途写入，随后这些 dirty 文档的崩溃备份被逐条删除；全部成功
  后清 dirty 镜像并退出；MUST NOT 调用保存屏障；vault 内原文件字节不变；MUST NOT 为这些文档留下
  可恢复的崩溃备份

#### Scenario: 放弃清理失败保持现场

- **WHEN** 第二确认后任一备份删除失败，或显式退出命令被拒绝
- **THEN** 应用不退出、dirty 镜像不清；弹框留场、错误可见，文档内容仍在；前端恢复仍 dirty 文档
  的备份保护，MUST NOT 自动重试

#### Scenario: 取消与 Escape 只关闭弹框

- **WHEN** 弹框内点「取消」，或焦点在弹框内按 Escape（初始阶段或第二确认）
- **THEN** 弹框关闭、焦点回到打开前的元素；应用不退出，文档内容与磁盘文件逐字节不变

#### Scenario: 连续退出拦截不叠弹

- **WHEN** 弹框已打开时再次按 ⌘Q / 再次收到退出拦截通知
- **THEN** 仍然只有一个弹框，不新建第二个弹框，也不产生重复的退出请求；第二确认页 MUST NOT 被
  重置回初始阶段

#### Scenario: 保存期间新 dirty 不退出

- **WHEN** 「保存全部并退出」执行期间用户继续编辑，或保存完成后、退出命令到达前出现新的未保存修改
- **THEN** 不退出；弹框保持并给出可见错误；MUST NOT 以旧的保存成功结果放行退出

#### Scenario: 保存或备份在途时不开始放弃

- **WHEN** 保存全部正在执行或某文档保存在写盘，用户在第二确认点「放弃并退出」
- **THEN** 不发出显式 discard 命令、不清理备份、不退出；给出可见提示，焦点回到「取消」；
  MUST NOT 排队等待后自动补做

#### Scenario: 后端复核拒绝退出

- **WHEN** 普通退出请求到达时后端 dirty 镜像仍为 true
- **THEN** 后端拒绝退出并返回稳定错误码，应用不退出；该拒绝 MUST NOT 被前端当作成功；普通退出
  守卫不因显式 discard 能力放宽

#### Scenario: 干净退出不出现弹框

- **WHEN** 没有任何未保存修改，用户按 ⌘Q
- **THEN** 应用正常退出，MUST NOT 出现退出确认弹框

### Requirement: 按住 Command 的标签序号提示

系统 SHALL 在用户按住左或右 Command 期间，于当前活跃文档 pane 的标签条上按可见标签顺序叠加序号 `1`…`9`。序号 SHALL 与该 pane 的 `⌘1`…`⌘9` 直达顺序一致；第 10 个及之后的标签 MUST NOT 显示直达序号，系统 MUST NOT 因此新增 `⌘0` 或其他标签动作。非活跃 pane MUST NOT 同时显示序号。

序号 SHALL 是绝对定位的瞬态视觉装饰，带 `aria-hidden="true"` 且不接收指针事件。显示或隐藏序号 MUST NOT 改变任何标签的宽度、tabstrip 的滚动位置、正文布局或文档内容，也 MUST NOT 改变标签与关闭钮的既有可访问名、焦点和点击语义。

松开 Command、窗口失焦、页面进入隐藏状态或标签实例销毁时，系统 SHALL 立即撤下序号并清理对应监听与状态。按住期间切换标签、开关 pane、增减标签或重绘标签栏后，序号 SHALL 按最新活跃 pane 与标签顺序保持正确；双 Meta 与重复事件不得造成粘住或重复动作。

#### Scenario: 按住显示、松开撤下且保持几何不变

- **WHEN** 当前 pane 有一至九个可见标签，用户按住左或右 Command，随后松开
- **THEN** 按住期间第 N 个标签仅显示序号 N，松开后所有序号消失；显示前后各标签宽度、tabstrip 滚动位置和正文布局逐值不变，标签读屏名不变

#### Scenario: 第十个标签起无直达序号

- **WHEN** 当前 pane 有超过九个可见标签并按住 Command
- **THEN** 仅前九个标签依次显示 `1`…`9`，第十个及之后不显示序号，且 `⌘0` 不产生标签切换

#### Scenario: 失焦、隐藏与销毁清理

- **WHEN** 序号显示期间窗口 blur、页面进入 hidden 或标签实例 dispose
- **THEN** 序号立即消失；实例销毁后后续键盘事件不得复活序号或产生额外标签动作

#### Scenario: 按住期间切换 pane 与标签集合

- **WHEN** 双文档 pane 中按住 Command，再切换活跃 pane、开关 pane 或增减标签
- **THEN** 仅最新活跃 pane 按最新可见标签顺序显示序号，另一 pane 不显示；关闭动态 pane 后其监听与状态一并销毁

#### Scenario: Harness 持焦时仍显示命令目标文档 pane

- **WHEN** 文档 pane 有可见标签，Harness composer 持焦后按住 Command，或按住 Command 后打开 Harness
- **THEN** 序号继续显示在既有 `⌘1–9` 实际作用的文档 pane；切换标签与开关 Harness 不改变既有焦点语义

### Requirement: 无 Tab 空工作区与 dirty 判定

没有带路径标签时，该 pane 的前台是**空工作区**：MUST NOT 可编辑、MUST NOT 产生未保存修改，
也没有保存落点。打开文件 SHALL 就地复用无路径占位会话（MUST NOT 让空会话堆积），复用后该会话
按新路径恢复可编辑。

前台是**有文件路径的标签**时，打开另一个文件 MUST NOT 被 dirty 拦下——它开成（或复用）标签，
修改留在原标签上。这是本能力相对 M101/M130 的语义变化，SHALL 记在 proposal 的「语义变化」里。

切换 vault 的守卫 SHALL 用「任一标签有未保存修改」作判据（切 vault 会把全部标签一起作废）。
拦下时的人话提示 SHALL 点名**当前** vault 与它有未保存修改的标签数——MUST NOT 点名切换目标
（未保存修改属于当前 vault），也 MUST NOT 逐个列出脏标签（哪些标签脏由标签栏逐标签的 dirty
点承担）；出口口径（保存并切换 / 放弃修改并切换 / 取消）见 `vault-workspace` 的「vault 切换与
整窗上下文替换」，本 capability 不再自带一句无动作的提示。

#### Scenario: 空工作区没有 dirty，打开文件不被拦截

- **WHEN** 没有打开任何文件，在空工作区里按键（含可编辑文本、粘贴与输入法合成），再单击文件树里的文件
- **THEN** 空工作区内容不变、不出现未保存修改；文件正常打开，不出现任何「无法切换」的拦截提示

#### Scenario: 有文件路径的标签 dirty 时不拦

- **WHEN** 打开 A 并编辑（A 变 dirty），再单击文件树里的 B
- **THEN** B 被打开，A 的标签保留且仍带 dirty 点；不出现任何「无法切换」的拦截提示

#### Scenario: 任一标签 dirty 即拦下切换 vault

- **WHEN** 有两个标签且其中**非前台**那个有未保存修改，触发切换 vault
- **THEN** 切换被拦下，提示点名当前 vault 与它有未保存修改的标签数（1 个）并给出三条出口；
  MUST NOT 因为脏标签不在前台而放行，MUST NOT 点名切换目标

#### Scenario: 关闭最后一个标签后不产生可保存内容

- **WHEN** 单 pane 的最后一个干净标签被关闭
- **THEN** 前台回到空工作区：文件树无高亮、modeline 右段读数清空，`⌘S` 无提示、无写入；编辑器不是焦点
  落点，也不存在随后的「未命名文档 dirty」状态

### Requirement: 标签的紧凑静止态与空间不足时的自适应收缩

标签 SHALL 采用 Stage 1 + Stage 2 的紧凑静止态：左内边距 12px（保留按住 Command 的序号槽位）、
右内边距 8px、标签与关闭钮之间的 gap 5px、`.tab-open` 内图标 / dirty 点与文件名之间的 gap 5px。
MUST NOT 缩小字号、29px 高度、16×16 关闭钮、dirty 点 / 只读锁图标 / pin 图标 / 未看改动圈或 `max-width: 230px`；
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
- 未看改动圈（见 `external-change-marks` 的「标签上的未看改动标记」）：每叠加一枚圈 SHALL 加 13px
  （8px 圈 + `.tab-open` 内 gap 5）——clean + 圈 `calc(56px + 2.5em)`、pin + 圈 `calc(71px + 2.5em)`。
  圈只出现在干净的非前台 vault 内标签上，因此与 dirty 点、只读锁当前互斥；若未来同时出现，最小宽度
  SHALL 取各项 chrome 之和；
- dirty 与 lock 当前互斥；若未来同时出现，最小宽度 SHALL 取两者 chrome 之和
  `calc(69px + 2.5em)`，不得被 dirty 规则错误覆盖。

收缩时 `.tab-name` SHALL 保持 `min-width: 0` 与 ellipsis；dirty 点、只读锁图标、pin 图标、未看改动圈与关闭钮 MUST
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

#### Scenario: 未看改动圈按同一宽度规则收缩

- **WHEN** 一个长文件名的后台标签出现未看改动圈（单独出现，或叠加在 pin 标签上），且标签栏空间不足
- **THEN** 它仍显示文件名（超长时 ellipsis）与圈，宽度不低于 clean + 圈 `calc(56px + 2.5em)` 或 pin + 圈
  `calc(71px + 2.5em)`；圈、pin 图标、文件名、关闭钮互不压叠，关闭钮仍是可点击的真实目标

### Requirement: 每标签的文档访问历史

每个标签 SHALL 拥有自己的**文档访问历史**，只记「这个标签里换过哪些文档」，MUST NOT 是跨标签的
全局历史、MUST NOT 是浏览器的标签激活史。历史 SHALL 只存在内存里（`WeakMap<EditorSession,
HistoryState>`）：不落盘、不跨重启、不跨 vault；标签关闭后随会话对象丢弃，MUST NOT 显式持久化。
身份单位是**会话对象**：当前标签就地换文档时对象保留，历史因此随标签走；跨 pane 移动标签
（`adoptSession`）对象保留，历史随迁；会话恢复建出的新对象历史为空。

一条 entry SHALL 由文档标识（vault 内相对路径，或 vault 外只读的绝对路径 + `external` 标记）
与**离开该文档时的顶行**（1-based，通道可用时）组成；MUST NOT 记录光标、选区或滚动偏移。
没有路径的空工作区占位 MUST NOT 产生 entry。

历史 SHALL 按以下时机维护：

- **写入**：当前标签通过打开动作**真实进入另一份文档**之后（链接跟随 / 文件树单击等就地换文档
  都算），把目标文档 push 为新 entry。历史为空且当前文档有路径时，先把当前文档种成 index 0，
  否则 Back 永远回不到起点。push 成功时 SHALL 截断 index 之后的 Forward entries（`Back` 之后
  再导航 = 新分支）。同一目标连续导航 MUST NOT 重复入栈。
- **不写入**：新标签（⌘-点击 / 快速打开 / 恢复会话）、⌘⏎、vault 外只读打开、标签切换、标签
  移动、另存为、崩溃恢复 MUST NOT 在当前标签的历史里留下 entry；新标签的起点永远是一条空历史。
  目标文件已在别的标签打开时，那次打开是标签激活 / 移动，不是当前标签换文档，MUST NOT push。
- **失败**：装载失败、被更新的请求取代、目标不存在、dirty 守卫拒绝、装载收尾复核拒绝 SHALL
  保持 entries、index 与已有 entry 的离开行原样（只作废在途凭据），MUST NOT 留下一个「看起来
  到过」的 entry。**seed 与离开行 SHALL 只在成功 commit 时写入**：首次导航失败 MUST NOT 把当前
  文档种成 index 0，既有栈失败 MUST NOT 更新当前 entry 的离开行——失败不写历史。

**装载在途的复核**：读快照是异步的，目标标签可能在读盘期间变 dirty（用户切走再切回并输入）。
装载收尾 SHALL 在覆盖目标会话之前**重新检查目标会话本身的 dirty 状态与会话身份**，MUST NOT 只
相信动作发起时的 clean 判定：

- **普通打开**（链接跟随 / 文件树 / 快速打开等「当前标签」意图）发现目标会话已 dirty：SHALL 按
  既有 dirty 规则改落**新标签**，原标签与其修改原样保留，MUST NOT 覆盖。
- **Back / Forward** 发现目标会话已 dirty：SHALL 安全 abort（文档、历史与 dirty 都不动），
  MUST NOT 覆盖、MUST NOT 退回新标签。
- 目标会话在途被关闭 / 不再属于会话表：SHALL abort，MUST NOT 装载进已脱离的会话。

系统 SHALL 提供 `nav.back` / `nav.forward` 两条命令（键位见 `keymap-commands` 的「文档访问
历史键位」）。它们 SHALL **只操作当前标签的文档栈**：Back 移到前一条、Forward 移到后一条，
替换当前标签的文档，MUST NOT 切换标签、MUST NOT 改变其他标签的历史。没有可去的历史时 SHALL
为无操作（MOVE_STOP，不报错、不提示）。当前标签有未保存修改时 SHALL 拒绝移动（复用既有的
`save.guard` 保存提示，D1129 / D1130 作为动作名；命令标签 D1125 / D1126 不做插值），MUST NOT 丢掉修改、MUST NOT 退回新标签。
成功回到一条 entry 后，若目标仍由当前标签承载，SHALL 恢复该 entry 的离开行；目标文件已在别的
标签打开时 SHALL 只移动 / 激活那份标签，MUST NOT 把那份额外标签的视口拽到历史行。

路径变化 SHALL 同步重映射历史：标签改名 / 目录移动后，vault 内相对路径按同一映射更新，改名后
该标签 Back / Forward 仍能打开改名后的文件；vault 外只读的绝对路径 MUST NOT 参与重映射（那是
另一套命名空间）。切换 vault SHALL 清空全部历史；关闭标签 SHALL 丢弃该标签的历史。

**已知边界（不扩 scope）**：vault 外只读 entry 只在内存里，Back 到它时按既有链路**新开一个
外部只读标签**（外部文档没有「就地替换当前标签」的打开语义），当前标签的 index 因此不动——
连续 Back 可能打开多个外部标签。本 capability 只登记该边界，MUST NOT 为它改写外部文档的打开
语义。

#### Scenario: 装载在途变 dirty 不覆盖（普通打开改落新标签）

- **WHEN** 当前标签 A 普通点击指向 B 的链接，B 的快照读取被延迟；在途期间用户切到别的标签再
  回到 A 并键入，随后 B 的回包到达
- **THEN** A 的标签、dirty 标记与键入内容全部保留；B 在新标签里打开并激活，MUST NOT 覆盖 A

#### Scenario: 装载在途变 dirty 时 Back / Forward 安全放弃

- **WHEN** 当前标签按 Back（或 Forward），目标文档的快照读取被延迟；在途期间用户在该标签键入
  使其 dirty，随后回包到达
- **THEN** 当前文档、dirty 与历史 index 都不变；MUST NOT 覆盖当前文档、MUST NOT 新开标签

#### Scenario: 装载在途关闭目标标签后回包不复活

- **WHEN** 当前标签 A 普通点击指向 B 的链接，B 的快照读取被延迟；在途期间用户关闭 A 标签，
  随后回包到达
- **THEN** 不产生任何新标签、不把内容装进已脱离的会话；标签栏保持关闭后的状态

#### Scenario: 首次失败不 seed、既有栈失败逐项不变

- **WHEN** 空历史的标签发起一次会失败的导航；随后一个有既有栈的标签分别发起失败的 push 与失败
  的 traverse
- **THEN** 前者历史仍为空（MUST NOT 种下当前文档）；后者的 entries、index、离开行与 Forward
  可用性逐项不变，下一次成功导航读到的是上次成功离开时的行

#### Scenario: 普通导航建立可回退的历史

- **WHEN** 当前标签从 A 普通点击正文链接进入 B（A 无未保存修改），再按 `⌘[`
- **THEN** 当前标签回到 A（文档内容与离开时一致），标签总数不变；再按 `⌘]` 回到 B

#### Scenario: Back / Forward 只动当前标签

- **WHEN** 两个标签各自导航过，前台是第一个标签，按 `⌘[`
- **THEN** 只有前台标签换回它的上一个文档；另一个标签的文档、历史与激活态都不变

#### Scenario: Back 之后的新导航截断 Forward

- **WHEN** 当前标签走过 A→B→C，按 `⌘[` 回到 B，随后普通点击链接进入 D
- **THEN** 历史变为 A→B→D；再按 `⌘]` 是空操作（C 不再可达），`⌘[` 回到 B

#### Scenario: 重复导航同一目标不堆积

- **WHEN** 当前标签在 A 里连续两次普通点击指向 B 的链接（B 未打开；第二次时当前标签已是 B）
- **THEN** 历史里 B 只出现一次，Back 一步回到 A

#### Scenario: dirty 时拒绝且不丢内容

- **WHEN** 当前标签有未保存修改且历史可回退，按 `⌘[`
- **THEN** 文档内容、dirty 标记与历史 index 都不变，出现既有保存提示（动作名 D1125）；不新开标签

#### Scenario: 无历史时无操作

- **WHEN** 当前标签没有可去的历史（从未导航过，或已在最早 / 最晚一条），按 Back / Forward
- **THEN** 文档与标签都不变，不出现保存提示（dirty 也不例外）

#### Scenario: 关闭标签丢弃历史

- **WHEN** 一个导航过的标签被关闭，随后重新打开它原来的文件
- **THEN** 新标签的历史为空，`⌘[` / `⌘]` 都无操作（MUST NOT 恢复关闭前的栈）

#### Scenario: 跨 pane 移动后历史随标签走

- **WHEN** 一个导航过的标签被移动到另一个 pane 并激活，随后按 `⌘[`
- **THEN** Back 仍回到该标签的上一个文档（历史随会话对象迁移，不随 pane 重置）

#### Scenario: 改名与目录移动后仍可达

- **WHEN** 历史里含文件 X，X 被原地改名（或所在目录被移动），随后在当前标签按 `⌘[` / `⌘]`
- **THEN** Back / Forward 打开改名 / 移动后的文件，MUST NOT 打开旧路径（vault 内相对路径已重映射）

#### Scenario: vault 切换清空历史

- **WHEN** 当前标签导航过，用户切换到另一个 vault，再切回原 vault 重新打开该文件
- **THEN** 新标签历史为空，`⌘[` / `⌘]` 都无操作

#### Scenario: 会话恢复为空历史

- **WHEN** 应用重启后按 vault 恢复标签列表，前台恢复出的标签按 `⌘[`
- **THEN** 无操作；历史 MUST NOT 从上次运行恢复

#### Scenario: 装载失败不写历史

- **WHEN** 当前标签从 A 普通点击一条目标已被删除的链接，装载失败
- **THEN** 历史 entries 与 index 保持原样（A 仍是当前 entry），随后按 `⌘[` 的行为与失败前一致

#### Scenario: 外部只读 entry 的已知边界

- **WHEN** 当前标签的 Back 目标是一条 vault 外只读 entry
- **THEN** 按既有外部打开链路新开一个只读标签并激活；当前标签的历史 index 不动（已知边界，
  连续 Back 可能打开多个外部标签）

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
