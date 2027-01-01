# multi-tabs 增量规格（slim-modeline-path-jan01）

## MODIFIED Requirements

### Requirement: 文件树联动与空态

文件树的高亮 SHALL 跟随**活跃 pane 的前台**标签的文件；没有打开任何文件（包括关掉最后一个
标签）时 SHALL 清空高亮，modeline MUST NOT 显示文件名或「无当前文件」之类的占位字样（change `slim-modeline-path-jan01`）。活跃 pane 切换或
活跃 pane 内切换标签时，高亮 SHALL 在同一帧内移到新目标的行上，原行不再高亮。
`syncActiveDocument` 是「活跃 pane 的前台标签 ⇄ chrome」的唯一同步点，MUST NOT 存在第二个
同步通道。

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
