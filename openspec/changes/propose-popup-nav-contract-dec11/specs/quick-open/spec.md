# quick-open 增量规格

> 起草注记（非规格正文）：MODIFIED 各块整块取自 master 现行 living spec，只做注记里列出的句子级替换，其余正文与既有场景逐字保留；
> 个别块末尾追加新场景。每块的替换点写在 `proposal.md`「Impact」的对账表里。ADDED 的统一合同只落在 `keymap-commands`。

## MODIFIED Requirements

### Requirement: 快速打开的唤起与输入面

快速打开 SHALL 由统一键位表分发的**一条**全局命令 `app.quick-open` 唤起，MUST NOT 存在第二条
分发通路（裸 window 监听、编辑器 keymap、原生菜单项一律不得承担同一动作）。命令实现 SHALL 落在
装配层。命令被触发时：

- 未装载 vault ⇒ SHALL 给人话提示且 MUST NOT 打开输入面（没有候选可言，空浮层只会误导）；
- 输入面已打开 ⇒ SHALL 收起（同一条命令承担开与关，与既有 `toc.toggle` 同款）；
- 否则 ⇒ SHALL 打开输入面。

输入面 SHALL 挂在 modeline 上沿并向上展开（与既有 `.lumir-toc` / `.lumir-goto` 同一挂点与同一
几何手法），SHALL 含一个单行输入框、一份候选列表与一行提示。输入框 SHALL 在打开时持有焦点；
输入框 SHALL 是真实的可编辑宿主（`input` 元素）——输入法组合事件只投向这类宿主，用 `div` 冒充
会让中文查询串打不进来（既有浮层的同款判据）。列表 SHALL 声明 `listbox` 语义，游标经持焦元素上的
`aria-activedescendant` 报出，MUST NOT 把该属性留在列表上。

输入面自己的键（`Enter` / `Escape` / `⌃G` / `↑` / `↓` / `⌃N` / `⌃P`；口径统一见`keymap-commands` 的「浮层的统一导航合同」，登记名 `quick-open`）MUST NOT 进统一键位表：
输入框持焦时事件目标在浮层里，`editor` / `text` 作用域的绑定不命中，这些键 SHALL 由输入面就地
消费（`preventDefault` 同时是分发表让路的信号）。MUST NOT 因此新增旁路绑定。

关闭 SHALL 覆盖四条路径：`Escape` / `⌃G`、焦点离开输入面、点击输入面之外的区域、成功打开之后。
全部关闭路径 MUST NOT 改变打开前后的阅读位置；把焦点交还编辑器时 SHALL 走既有的「交还焦点且
保持阅读位置」入口（MUST NOT 裸调 `view.focus()`，见
`docs/design-parity-contract/overlay-close-reading-position.md`
的 CL-1）。前台会话发生切换（切标签 / 被外部打开请求置换）时输入面 SHALL 收起且 MUST NOT 打开
任何文件——输入串指向的是切换前那一刻的上下文。

打开输入面 MUST NOT 改动任何文档、撤销栈、dirty 状态或写盘。

输入框 SHALL 位于浮层最下方并靠近 modeline，候选/空态 SHALL 占同一结果区域，提示 SHALL 位于输入框
上方。任意空查询、0/1/多候选、pending、异步补帧与长提示状态下，同一 viewport 与字号上的输入框
`x/y/width/height` MUST 逐值不变；内容更新只许向上改变浮层高度。可用高度允许时候选区 SHALL 至少容纳
6 行，超出只滚候选列表；短窗口只压缩结果区。总高 MUST 同时受 80vh 与 modeline 上方实际可用高度约束，
浮层不得越出视口。

Quick Open 的宽度 SHALL 为 `clamp(26em,50vw,56em)`，并以 `max-width:calc(100vw - 28px)` 夹取；
宽度 MUST 只随 viewport 或字号变化，MUST NOT 随查询、候选或提示变化。本宽度只适用于 Quick Open，
MUST NOT 改写 TOC 的宽度。

#### Scenario: 快捷键打开与再按收起

- **WHEN** 焦点在编辑器内按 `⌘P`
- **THEN** 输入面出现在 modeline 上沿、输入框持焦且为空；再按一次 `⌘P` 输入面收起，阅读位置与
  选区逐值不变

#### Scenario: 焦点在三处时都能唤起

- **WHEN** 焦点分别在编辑器内容区、文件树条目、harness composer 内各按一次 `⌘P`
- **THEN** 三处都打开输入面（命令作用域为 `global`，与焦点无关）

#### Scenario: 未装载 vault 时不打开空浮层

- **WHEN** 应用尚未装载任何 vault 时按 `⌘P`
- **THEN** 出现一句人话提示，输入面不出现

#### Scenario: 取消与焦点交还

- **WHEN** 输入面已打开、输入框里有内容，分别按 `Escape`、按 `⌃G`、点击编辑器区域
- **THEN** 三次都收起输入面、不打开任何文件；焦点回到编辑器，且正文阅读位置与打开前逐值相同
  （CL-1）

#### Scenario: 前台会话切换时收起

- **WHEN** 输入面打开期间按 `⌘1` 切到另一个标签
- **THEN** 输入面收起且不打开任何文件

#### Scenario: 内容与异步状态不移动输入框

- **WHEN** 同一 viewport、主题与字号下，输入依次产生空查询、0/1/多候选、目录 pending、异步补帧、
  空态与长提示
- **THEN** 输入框 bbox 的 `x/y/width/height` 逐值不变；可用高度允许时候选区至少 6 行，只有列表滚动，
  短窗口不越视口

#### Scenario: 宽度只随视口与字号变化

- **WHEN** 在同一视口改变查询与候选数量，随后运行中 resize 到窄窗口
- **THEN** 前一阶段浮层宽度不变；resize 后符合 `clamp(26em,50vw,56em)` 与 `100vw - 28px` 的较小值，
  TOC 宽度不变
