## MODIFIED Requirements

### Requirement: 标签的关闭操作

标签栏 SHALL 为每个标签提供右键菜单（`role=menu` 浮层，读屏名 D148），五项按固定顺序：
**首项按会话类型分流——vault 内标签为 Reveal in File Tree（D322），vault 外只读标签为
Switch to Its Vault and Reveal…（D1116）**；其余四项恒为 Close / Close Other Tabs /
Close Tabs to the Right / Close All Tabs。五项的**上屏文案 SHALL 一律取英文原文、不随界面语言变**：
三条关闭项是 M257 裁决（原中文措辞留在 `文案-Copy.md` 备查），定位项是 Alex 2026-10-01 的裁决
「菜单内语言统一」（其需求原话「在左栏中定位到此文件」留在中文列作沿革备查），关闭全部项（D946）
与外部标签的切换并定位项（D1116）沿用同一口径——`zh` 界面下整条菜单因此都是英文（MUST NOT
回落中文列）。读屏名 D148「标签操作」不随这些裁决改语言。

**非破坏性首项 SHALL 排在首位**：标签菜单没有分隔线（本 change 不引入分隔线），顺序因此是唯一的分组表达
方式——非破坏性项在前、四条关闭路径仍是尾部连续的一块，与文件树条目菜单「非破坏性项在破坏性项之前」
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

菜单 SHALL 支持 ↑↓ 与 ⌃N⌃P 等价的游标移动、Enter 触发、Esc 与外部点击关闭；打开时 SHALL 持焦点
（游标落在首项），关闭时 SHALL 把焦点归还触发它的那一个标签；菜单非模态，其余按键照走原生路径。

Close / Close Other Tabs / Close Tabs to the Right 三条的锚点 SHALL 是**右键落在的那一个标签**；
Close All Tabs 的关闭范围不是锚点而是**整个 pane 的标签组**：

- Close：该标签；
- Close Other Tabs：除该标签以外的全部标签（本版 MUST NOT 保留任何标签——不存在「固定标签」这一分类）；
- Close Tabs to the Right：标签栏里排在该标签**右侧**的全部标签（锚点由指针位置决定，MUST NOT 取当前前台标签）；
- Close All Tabs：**右键所在 pane 的标签条上的全部标签**（含右键那一条；双 pane 时另一个 pane 的
  标签 MUST NOT 受影响）——范围由实例边界决定，不由右键落在哪一条决定。

右键 MUST NOT 改变前台标签，也 MUST NOT 触发打开——右键只决定菜单作用于哪一条。

关闭路径命中**有未保存修改**的标签时 SHALL 复用既有的关标签确认（保存并关闭 / 放弃修改并关闭 / 取消，
与 ⌘W、× 按钮同一条确认流），MUST NOT 新造确认界面。批量路径（Close Other Tabs / Close Tabs to the
Right / Close All Tabs）SHALL 逐个提交关闭：同一时刻 MUST NOT 出现两条确认浮条；用户取消、放弃出口
之外的关闭失败、或直接点掉确认浮条时 SHALL 停手，尚未处理的标签 MUST NOT 被关闭（MUST NOT 因为
「用户已经在批量动作里点过一次」就静默丢弃它们的修改）；已经成功关闭的标签 MUST NOT 回滚。没有
可关的标签时四项 SHALL 是空动作（不报错、不提示）。

Close All Tabs 全部关完之后，该 pane MUST NOT 留下任何标签，前台 SHALL 回到空工作区
（modeline「无当前文件」、单 pane 时标签区隐藏；空工作区的正文不是焦点落点）。

Close All Tabs 的批量收尾（全部关完**或**中途停手）SHALL 归还一次焦点：确认浮条的动作钮在
答复那一刻随浮条从 DOM 移除，焦点 MUST NOT 留在 `body`。落点按该 pane 的当前前台分三种：该 pane
还有带路径标签 ⇒ 焦点 SHALL 交给前台标签的编辑器正文；该 pane 已无带路径标签（空工作区）⇒
焦点 SHALL 交给该 pane 的命名静态 region；前台是图片会话（编辑器是哨兵只读面）⇒ 焦点
SHALL 交给那一条标签的按钮。焦点 MUST NOT 跨到另一个 pane。
保存冲突与写失败的提示是非模态浮条，**既有合同是不夺焦**（与 ⌘S 触发的同一条提示一致）——
停手时它们保持可见，焦点仍按上一句归还该 pane 的入口，MUST NOT 声称已删除的浮条或它的按钮持焦。

vault 外只读会话与图片会话沿用 `closeTab` 的既有语义（恒无未保存内容，直接关闭、不弹确认）。

#### Scenario: 右键标签弹出菜单且不改上下文

- **WHEN** 标签栏里有三个 vault 内标签、前台是第二个，右键第一个标签
- **THEN** 菜单出现，含「Reveal in File Tree / Close / Close Other Tabs / Close Tabs to the Right /
  Close All Tabs」五项且顺序如上；前台仍是第二个标签（右键不改上下文），标签总数不变

#### Scenario: 定位项把标签的文件在左栏里显现出来

- **WHEN** 前台是标签 A，标签 B 指向 `a/b/c.md`（树里 `a`、`b` 折叠），右键 B 并选 Reveal in File Tree
  定位项
- **THEN** 树展开 `a`、`b` 并列出 `a/b/c.md`，该行滚进可视区且成为当前行；前台仍是 A，标签总数不变

#### Scenario: vault 外只读标签的首项是切换并定位

- **WHEN** 标签栏里有一个 vault 内标签与一个 vault 外只读标签，前台是那个内部标签；右键外部标签
- **THEN** 菜单首项是 `Switch to Its Vault and Reveal…`（不是 `Reveal in File Tree`），其余四项
  仍是三条关闭路径 + Close All Tabs；前台仍是那个内部标签（右键不改上下文），标签总数不变

#### Scenario: 无已注册归属时只提示、不切走

- **WHEN** 对 vault 外只读标签执行首项，而它的绝对路径不属于任何已注册 vault
- **THEN** 只出现一条人话提示（D1117）；当前 vault、标签集合与树都原样保留，MUST NOT 新增 vault、
  MUST NOT 切换、MUST NOT 定位

#### Scenario: 关闭右键那一个标签

- **WHEN** 有三个标签，右键中间那一个并选 Close
- **THEN** 只关掉它，其余两个标签按原顺序留下；被关掉的不是前台标签时，前台标签不变

#### Scenario: 关闭其他标签（Close Other Tabs）

- **WHEN** 有三个标签，右键第一个并选 Close Other Tabs
- **THEN** 只剩第一个标签（它成为前台；右键时它并不在前台也可以）

#### Scenario: 关闭右侧标签（Close Tabs to the Right）

- **WHEN** 有四个标签，右键第二个并选 Close Tabs to the Right
- **THEN** 前两个标签留下；第三个、第四个被关掉；前台若是第三个，则前台落到留下的标签上

#### Scenario: 关闭全部标签（全 clean）

- **WHEN** 某 pane 有三个干净标签，右键其中任意一条并选 Close All Tabs
- **THEN** 三条全部关闭（包括右键那一条），该 pane 回到空工作区：modeline 显示「无当前文件」、
  单 pane 时标签区隐藏、标题栏与正文区的位置不因关完标签而移动；焦点落在该 pane 的静态 region，
  MUST NOT 落在正文或 `body`

#### Scenario: 关闭全部标签：多个 dirty 逐个确认，取消即停手

- **WHEN** 某 pane 有三个标签，第二条与第三条有未保存修改，右键第一条（干净）并选 Close All Tabs，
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

- **WHEN** 某 pane 有普通标签、vault 外只读标签与图片标签，执行 Close All Tabs
- **THEN** 三类标签都直接关闭，不出现「有未保存修改」的确认（它们恒无未保存内容）

#### Scenario: 关闭全部标签：作用域是右键所在的 pane

- **WHEN** 双 pane，左 pane 有标签 A、B，右 pane 有标签 C、D，右键右 pane 的 C 并选 Close All Tabs
- **THEN** 只关闭 C、D；A、B 原样保留；右 pane 回到空工作区，焦点落在右 pane 的静态 region
  （MUST NOT 跨到左 pane 的正文或标签）

#### Scenario: 脏标签先确认

- **WHEN** Close Tabs to the Right 的目标里有未保存修改的标签
- **THEN** 出现既有的三出口确认（保存并关闭 / 放弃修改并关闭 / 取消），其间不出现第二条确认浮条；选「保存并关闭」时先落盘再关，保存未闭环则该标签不关、批量动作停手

#### Scenario: 取消即停手

- **WHEN** 上一步的确认里选「取消」（或直接点掉浮条）
- **THEN** 该标签与它右侧尚未处理的标签都还在，MUST NOT 出现任何静默关闭

#### Scenario: 键盘打开与关闭

- **WHEN** 菜单打开后按 ↓ 或 ⌃N，再按 Enter
- **THEN** 游标移到第二项（Close）并执行它；按 Esc 时菜单收起、不执行任何动作，焦点回到产生菜单的那个标签

### Requirement: vault 外只读标签的可见标记

vault 外只读标签（`session.external`）的可见标记 SHALL 是一枚小型锁形图标，MUST NOT 用文字后缀
（如「· 只读」）：图标取既有细线 SVG 工艺（10×10、`currentColor`、1.3px 描边），带 `aria-hidden`，
排在文件名之前；可见标签文字 SHALL 只有文件名。只读语义对读屏用户 SHALL 由按钮的可访问名承担
（`{名称}（vault 外只读）`），MUST NOT 依赖图标传达——图形不会自动进入可访问名。判据 SHALL 是
`session.external`：vault 内标签 MUST NOT 出现该图标。图标 MUST NOT 引入新 token / 色值 / 字号
（颜色取既有 `--text-2`，三主题由 token 体系覆盖）。

#### Scenario: 只读标签的可见标记

- **WHEN** 通过快速打开打开一个 vault 外绝对路径
- **THEN** 该标签可见文字只有文件名，文件名前有一枚 `aria-hidden` 的锁形图标；按钮的可访问名仍是 `{名称}（vault 外只读）`，悬停提示 SHALL 是完整的绝对路径，并在其后追加一句明确原因（D1115「文件不在当前 vault，因此只读」）；这句原因 MUST NOT 改变可访问名

#### Scenario: vault 内标签没有该图标

- **WHEN** 打开一个 vault 内文件
- **THEN** 它的标签不出现锁形图标（负向对照：判据不是「所有标签」）
