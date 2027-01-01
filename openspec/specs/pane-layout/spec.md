# pane-layout Specification

## Purpose

定义内容区 pane 容器（split view）的落地口径：内容区泛化为 pane 容器（v1 上限两个横向 pane，
每个 pane 承载一组文档标签、各带标签条）；活跃编辑器 pane 与焦点解耦（Emacs selected-window
语义）；会话所有权为「移动标签非复制」（一份文件同一时刻至多在一个 pane 打开，`killSlot` 保持
全局单例）；pane 命令族（`pane.split` / `pane.close` / `pane.other`）。能力边界以
[ADR 0008](../../../docs/adr/0008-pane-system-split-view-and-harness.md) 的 Phase 1 为准——
harness 归位 pane 属 Phase 2，不在本 capability。由 change `pane-system-split-view` 归档并入
（2026-10-05，实现 M315–M322）。

## Requirements

### Requirement: pane 容器模型

系统 SHALL 将内容区泛化为 **pane 容器**：v1 上限**两个**横向 pane，每个 pane 承载「一组文档标签（各带标签条）」**或「harness 面板」**之一（ADR 0008 Decision 1；harness pane 的行为见「harness pane」条款）。不做 Emacs 式任意递归分窗，MUST NOT 提供三 pane 及以上，MUST NOT 提供纵向分栏。界面的内容层布局上限因此恒为：树 | pane | pane——harness 在场时文档 pane 至多一个。

pane 的分栏与收起 SHALL 只经 `pane.split` / `pane.close` / `harness.toggle` 命令与标签的跨 pane 移动（见「会话所有权」）发生；MUST NOT 存在第二条分栏 / 收起通道。常态（未分栏、无 harness）时界面 SHALL 与 pane 化之前逐像素一致：骨架几何、标签条位置、正文呈现均不变。

空 pane（无标签）是合法状态：移动标签使某文档 pane 变空时该 pane SHALL 保持在场，MUST NOT 自动收起。

#### Scenario: 分栏后出现两个文档 pane

- **WHEN** 已打开一个文档，执行 `pane.split`
- **THEN** 内容区出现两个横向 pane：原 pane 保持其标签与前台文档，新 pane 为空态（标签条在场、正文区为空 pane 引导）；新 pane 成为活跃 pane

#### Scenario: 单 pane 常态与现状一致

- **WHEN** 未分栏（全程单 pane、无 harness）时打开、编辑、切换文档
- **THEN** 骨架几何、标签条位置与正文呈现与 pane 化之前逐像素一致；不出现任何 pane 相关的新视觉元素（无分隔条、无第二标签条）

#### Scenario: 上限二——再分栏无操作

- **WHEN** 已是双 pane（含 harness pane 在场）时再执行 `pane.split`
- **THEN** 无操作：布局不变、无报错、无提示（v1 上限二是有意约束，不是待填能力）

#### Scenario: 移动标签致空 pane 不自动收起

- **WHEN** 双 pane 中 pane B 只有一个标签，把它移到 pane A
- **THEN** pane B 变空但保持在场（空态引导），MUST NOT 自动收起；执行 `pane.close` 才收起

### Requirement: 活跃编辑器 pane 与焦点解耦

系统 SHALL 维护**活跃编辑器 pane** 概念，与「焦点所在」解耦（Emacs selected-window 语义）：
焦点进入某 pane 的 contentDOM SHALL 使该 pane 成为活跃 pane；焦点移出内容区到 chrome
（文件树、modeline、浮层、搜索框、键位面板、harness 面板输入框）MUST NOT 改变活跃 pane。
只有一个 pane 时活跃 pane SHALL 恒为该 pane。

编辑器命令、modeline（位置 / 行数）、文件树高亮、toc 浮层内容源的跟随对象
SHALL 一律是活跃 pane 的前台标签；活跃 pane 切换后这些跟随面 SHALL 在同一帧内换源。

#### Scenario: 焦点在 pane B 时命令打到 B

- **WHEN** 双 pane（A | B），焦点在 B 的 contentDOM 里，按 ⌃A（行首）
- **THEN** 光标折叠到 B 前台文档所在行的行首；A 的文档与选区不受影响

#### Scenario: 焦点移到 chrome 后活跃 pane 不变

- **WHEN** 焦点在 pane B 的 contentDOM，随后点进文件树或打开大纲浮层（焦点离开内容区），
  再按经 `[keys]` 绑定到某编辑动作的键
- **THEN** 活跃 pane 仍是 B：modeline 读数仍来自 B 的前台文档、树高亮仍跟随 B、toc 内容源仍是
  B 的文档；MUST NOT 因为焦点在 chrome 而把跟随面漂到 pane A

#### Scenario: 活跃 pane 切换后跟随面同帧换源

- **WHEN** 双 pane，焦点在 A，随后点击 B 的 contentDOM
- **THEN** B 成为活跃 pane；modeline、文件树高亮、toc 内容源在同一帧内切到 B 的前台标签，
  A 的文档状态（选区 / 滚动 / 撤销史）原样保留

### Requirement: 标签条交互的活跃 pane 落点

用户与某 pane 标签条的交互——点击标签（切换前台）与点击关闭钮（关标签）——SHALL 先使**该标签
条所属 pane** 成为活跃 pane，再跑表现层同步点（`syncActiveDocument`）。落点对象是被交互标签条
所属的 pane，与交互时哪个 pane 活跃无关。

该次序 MUST NOT 颠倒：会话内容的按需装载挂在同步点上、按活跃 pane 的前台文档解析；pane 未先
翻过去时，同步点解到的是另一个 pane 的会话，被操作标签的文档因此不会被装载（表现为「点了标签
但正文不加载、要先点一下正文区把它激活才加载」）。

窗口级命令（⌘W / ⌃⇥ / ⌘1–9）作用于活跃 pane 的标签条，其落点由「活跃 pane」唯一确定，本条款
对它们不产生额外约束。

#### Scenario: 点非活跃 pane 的标签立即装载其文档

- **WHEN** 双 pane（A | B），活跃 pane 是 A；B 的标签条上有一条内容尚未装载的标签，点击它
- **THEN** B 成为活跃 pane 且该标签成为 B 的前台，其文档随即装载并呈现在 B 的正文区；
  MUST NOT 出现「标签已选中但正文为空、需再点一次正文区才装载」的形态

#### Scenario: 点非活跃 pane 的关闭钮，该 pane 成为活跃 pane

- **WHEN** 双 pane（A | B），活跃 pane 是 A；点击 B 标签条上某条标签的关闭钮
- **THEN** B 先成为活跃 pane，再按既有关闭口径关闭该标签（脏标签先经关标签确认，MUST NOT
  跳过确认）；关闭后跟随面（modeline / 文件树高亮 / toc 内容源）显示 B 的前台标签，B 变空时
  文件树无高亮、modeline 右段读数清空

### Requirement: 会话所有权——移动标签，非复制

系统 SHALL 保证一份文件同一时刻至多在**一个** pane 打开：在 pane B 里「打开」已在 pane A
打开的文件时，SHALL 执行**移动标签**（标签带其 `EditorState`——撤销史、语法树、选区——、
滚动位置与 pin 状态整体迁到 pane B 并成为其前台），MUST NOT 在 B 里复制第二个标签，MUST NOT 为该文件
创建第二个 `EditorState`。移动 MUST NOT 重建 `EditorState`、MUST NOT 重新解析文档、MUST NOT
制造撤销事件（装载事务 `addToHistory(false)` 口径随移动复用）。

跨 pane 移动 SHALL 连同 pin 状态迁移：标签从源 pane 的 pin 顺序移除；若它 pinned，目标 pane
的 pin 顺序 SHALL 把它追加在末尾（成为目标 pane 最后一个 pin）；若它未 pin，则按既有打开顺序
落在目标 pane 未 pin 组。`pane.close` / `harness.toggle` 合并两个文档 pane 时：**左 pane（root）**的
pin 标签保持原顺序在前，并进来的（右 pane 的）pin 标签保持相对 pin 顺序追加在后；未 pin 标签按既有
「左 pane（root）在前、并入的在后」的顺序排列（与被收起的是哪一个 pane 无关，合并后的标签都落在 root 的标签条里）；pin 状态 MUST NOT 丢失，也 MUST NOT 改变移动 /
收起不关闭标签、不弹确认的既有语义。pin 的显示与关闭规则见 `multi-tabs` 的「pin 标签的固定
位置与生命周期」。

「打开」意图落在**活跃 pane**：一切打开动作（文件树单击 / 双击 / ⌘-点击、文档内链接跟随、
序号直达）的目标 pane SHALL 是活跃 pane；命中他 pane 已开的同文件时按移动处理。

`killSlot`（kill 槽）SHALL 保持全局单例：`⌃K` 在 pane A 杀的槽，活跃 pane 切到 B 后 `⌃Y`
SHALL 插入 B 的文档（kill ring 在 Emacs 本就是全局的）。本版 MUST NOT 提供同文件双 pane
对照（共享 buffer 的「单 `EditorState` 双 `EditorView`」不在 v1）。

#### Scenario: 跨 pane 打开已开文件是移动不是复制

- **WHEN** 双 pane，A 开着 `x.md`（已编辑、有撤销史、滚到中部），焦点在 B，从文件树打开 `x.md`
- **THEN** `x.md` 的标签从 A 移到 B 并成为 B 的前台：标签总数不变，A 不再有 `x.md`；
  移动后 `x.md` 的撤销史、选区、滚动位置原样保留，MUST NOT 停在篇首，MUST NOT 出现第二个
  `x.md` 标签

#### Scenario: 移动不制造撤销事件

- **WHEN** 在 A 的 `x.md` 里输入若干字符（未保存），把 `x.md` 移到 B，在 B 里按 ⌘Z
- **THEN** 撤回的是刚才输入的字符（撤销栈随标签迁移）；MUST NOT 出现「移动」本身成为一次
  可撤销操作的形态

#### Scenario: kill-yank 跨 pane 同槽

- **WHEN** 焦点在 A，按 ⌃K 杀掉一行；随后点击 B 的 contentDOM 把活跃 pane 切到 B，按 ⌃Y
- **THEN** B 的文档插入 A 杀掉的行（全局单槽生效）；A 的文档不含被插回的内容

#### Scenario: 跨 pane 移动保留 pin 状态

- **WHEN** 双 pane：左 pane 的 P 是 pin 标签，右 pane 已有 pin 标签 Q；在右 pane 打开已开的 P
- **THEN** P 从左 pane 移到右 pane 并成为其前台，仍为 pin 标签且排在右 pane pin 组末尾（Q、P）；
  P 的 EditorState、滚动位置与 pin 状态都随标签迁移，MUST NOT 新开第二个标签

#### Scenario: 收起 pane 合并后 pin 顺序不丢

- **WHEN** 双 pane：左 pane 的 pin 顺序是 P1、P2，右 pane 是 Q1、Q2（另有未 pin 标签），
  执行 `pane.close`
- **THEN** 合并后的 pinned 组顺序为 P1、P2、Q1、Q2，随后按左 pane（root）在前、并入的在后的未 pin 顺序；
  四个标签都保留 pin 状态，MUST NOT 触发关标签确认

### Requirement: pane 命令族——分栏 / 收起 / 切换活跃

系统 SHALL 提供 pane 命令族，命令 id SHALL 为 `pane.split`、`pane.close`、`pane.other`，
作用域一律 SHALL 为 `global`（pane 是窗口级对象，焦点在 chrome 上时同样要能操作，与
`tab.*` 同族理由），实现 SHALL 落在装配层（`src/main.ts`），能力 SHALL 在 pane 容器模块。

默认键位 SHALL 取单段 ⌥ 系（v1 不引入 `C-x` 前缀；⌥G 代 `M-g M-g` 的既有先例）：起草倾向
⌥S → `pane.split`、⌥O → `pane.other`、⌥W → `pane.close`（裁决点，具体值以节点 1 落槌为准；
无论落槌何值，绑定 SHALL 是单段、无空白，`[keys]` 可重绑 / 解绑，键位占用按三条独立来源
——表内 / 原生菜单 accelerator / 系统级——核对零冲突并写入绑定 `doc`）。三条命令 SHALL 进
`KEY_BINDINGS` 与 `GLOBAL_COMMAND_IDS`，`app.describe-bindings` 面板 SHALL 自动列出它们，
`COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` 三者对账的不变量 SHALL 逐条保持。

语义：`pane.split` SHALL 在活跃 pane 旁侧新开空 pane（已达上限二时为无操作）；
`pane.close` SHALL 收起活跃 pane 并将其全部标签按序并入另一 pane（各带状态，该 pane 的原
前台标签成为目标 pane 前台）——收起 MUST NOT 丢标签、MUST NOT 触发关标签确认（移动不丢
内容）；`pane.other` SHALL 把活跃 pane 切到另一个 pane（单 pane 时为无操作）。

#### Scenario: 分栏、切换、收起全流程

- **WHEN** 单 pane 开着 `a.md`，执行 `pane.split`；随后执行 `pane.other` 两次；随后在活跃 pane
  打开 `b.md`，再执行 `pane.close`
- **THEN** 第一次 split 后出现双栏且新 pane 活跃；两次 `pane.other` 在 A、B 间往返切活跃；
  `b.md` 落在当时的活跃 pane；最后 `pane.close` 收起活跃 pane，其全部标签并入另一 pane，
  回到单 pane 常态且无任何标签丢失

#### Scenario: 单 pane 时 other 无操作、close 无操作

- **WHEN** 单 pane 时执行 `pane.other` 或 `pane.close`
- **THEN** 无操作：布局、活跃 pane、标签全部不变，无报错、无提示

#### Scenario: 表的不变量与键位核对留痕

- **WHEN** 装配应用并对账 `COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` 三者；
  查阅 pane 命令绑定的 `doc` 字段
- **THEN** 三条新命令都有默认绑定、不在默认不绑键清单里、表内无重复绑定、无孤儿命令；
  每条绑定的 `doc` 写明默认键位的来由（⌥ 系单段先例）与三条来源的零冲突核对结论

### Requirement: harness pane

harness 对话面板 SHALL 作为 pane 容器的一种内容件存在：一个 pane 要么承载一组文档标签，要么是 harness pane，二者必居其一。harness pane SHALL NOT 承载标签条与文档会话；「分栏态空 pane 不接受文本输入」条款 SHALL NOT 适用于 harness pane（它不是空 pane，其可编辑性是面板自身的输入区）。pane 命令族对 harness pane 的语义：`pane.close` 于 harness pane SHALL 等价于关闭 harness（同 `harness.toggle` 收起路径）；`pane.other` SHALL 可在文档 pane 与 harness pane 之间切换活跃；harness 在场时 `pane.split` SHALL 为无操作（上限二）。harness pane 的打开 SHALL 由 `harness.toggle` 承担：无第二 pane 时自动分栏（默认宽度比 harness:文档 pane = **1:1**——本值是本仓该默认值的 canonical 定义，其他 spec 只引用不重述），已有第二 pane 时该 pane 的文档标签并入另一 pane 后换位为 harness（沿用「移动标签非复制」口径，MUST NOT 丢标签）。

首启引导的初始布局是本条的唯一例外：真正首次启动的首个 vault 无标签时，首启引导 SHALL 以与 `harness.toggle` 相同的打开实现、`focusComposer = false` 施加一次 harness pane（机械条款见 `first-run-onboarding` 的「首启工作区初始构成」）。该次施加 SHALL NOT 抢焦点、SHALL NOT 新建 harness 会话 / JSONL、SHALL NOT 发送 preflight；既有 `harness_pane` 布局位 SHALL 照常落盘。它只发生在装载后的初始布局里一次，MUST NOT 构成用户可触发的第二开合通道；用户收起 harness 后，后续启动 MUST NOT 自动展开。

#### Scenario: 无第二 pane 时自动分栏打开

- **WHEN** 单 pane 开着文档，执行 `harness.toggle`
- **THEN** 自动分栏：文档 pane 与 harness pane 按 1:1 宽度出现（各占内容区一半）；文档标签与活跃 pane 归属不受影响

#### Scenario: 已有双文档 pane 时换位打开

- **WHEN** 已是双文档 pane（A | B），执行 `harness.toggle`
- **THEN** 其中一个 pane 换位为 harness pane，其文档标签按移动口径并入另一 pane——标签总数不变、无标签丢失、不触发关标签确认

#### Scenario: pane.close 于 harness pane

- **WHEN** harness pane 活跃时执行 `pane.close`
- **THEN** harness 收起（等价 `harness.toggle`），回到单文档 pane；无确认、无报错

#### Scenario: 首启空 vault 默认展开 harness pane

- **WHEN** 真正首次启动的首个 vault 装载完成且没有任何带路径的标签
- **THEN** harness pane 按 1:1 与文档 pane 并列在场；焦点不在 composer；没有新增 harness JSONL、没有发送 preflight；`vault-sessions/<id>.json` 的 `harness_pane` 为 `true`

### Requirement: 无标签文档 pane 的空工作区

任一文档 pane 没有**带路径标签**（`hasTabs=false`，与标签条 `visibleTabsOf` 同一定义）时，该 pane
SHALL 呈**空工作区**，MUST NOT 呈一份可编辑文档：

- **无隐式文档**：空工作区 MUST NOT 有可编辑正文，MUST NOT 接受键入、粘贴、输入法合成与拖放文本，
  MUST NOT 产生未保存修改或保存落点。无路径会话只作为内部占位，SHALL 结构性只读：
  `editable=false`（视图层与 changeFilter 双层拒收）且不画 CM 插入光标。被空态覆盖的编辑器宿主
  SHALL 为 `inert`，同时移出 Tab 序、程序焦点与辅助技术树；有文档后同一同步点恢复。
- **共享呈现**：首启、普通无 Tab、空 vault 与双 pane SHALL 使用同一块 `workspace-tips` 内容，顺序
  固定为 Outline、Quick open、File tree、View shortcuts（「查看快捷键」），各有一句说明；只允许这四条。
  Outline、Quick open、File tree 与 View shortcuts 的键位 SHALL 从默认绑定表派生：
  File tree（「文件树」）的快捷键取自 `view.toggle-sidebar` 的默认绑定（⌘B，`src/keys.ts:940`），
  View shortcuts（「查看快捷键」）取自 `app.describe-bindings` 的默认绑定（⌘/，`src/keys.ts:880`）。
  MUST NOT 出现 Open note / New note 按钮，MUST NOT 出现文件内查找、设置、vault 切换等
  系统通用提示，也不以右键新建提示凑数。`⌘/` 查看快捷键不属系统通用提示——它绑定 Lumir 自有命令
  `app.describe-bindings`，是允许项（Alex 2026-12-19 裁决；11-28「只保留 Lumir 特有功能」原则不变）。
  表面内 MUST NOT 有按钮、输入框或可编辑元素；布局可按 pane 容量退让，但内容、顺序和中英文语义不变。
- **读屏与焦点语义**：共享表面 SHALL 是由可见 `h2` 命名的 `role=region`，四条为列表项、标题为
  `h3`。region 仅 `tabindex=-1` 以承接程序焦点，MUST NOT 进入 Tab 序，MUST NOT 冒充按钮或新增
  键盘动作。需要交还焦点时（关闭最后一个标签、Close All、分栏 / 切 pane、浮层取消或关闭）
  SHALL 聚焦该 region；有带路径标签时仍交给正文。
- **行号**：空工作区 MUST NOT 显示行号 gutter，包括 `[ui] line_numbers = "on"` 与 `⌥G` 临时档。
- **pane 归属**：非活跃空 pane 的点击 / 聚焦 SHALL 先使所属 pane 成为活跃 pane；随后经既有全局
  命令打开 Quick Open 时 MUST NOT 把打开落点或焦点串到另一个 pane。取消 / 关闭浮层 SHALL 把焦点
  交还该 pane 的 region；成功打开文档后才按既有打开语义交给正文。
- **首启**：首启 tips 只覆盖 root doc pane，普通空工作区副本在该宿主隐藏；首启收起 harness 再
  分栏时，右 pane SHALL 直接显示同一共享内容。首启资格与打开首文档即撤下的生命周期不变。
- **既有链路**：Quick Open、文件树打开与 vault 右键内联新建继续可用；tips 不复制这些通用入口。
  harness pane 不受本条约束；有路径 dirty 的保护、vault 外只读会话行为不变。

#### Scenario: 关闭最后一个标签回到空工作区

- **WHEN** 单 pane 打开着一份文档，执行 `⌘W`（或点该标签的关闭钮），且它没有未保存修改
- **THEN** 标签区隐藏、文件树无高亮、modeline 右段读数清空；该 pane 显示同一组四条 tips，无按钮、无通用
  提示、无行号 gutter、没有插入光标；焦点落在命名 region 而不是正文或 `body`；按任意字符键与
  `⌘S` 都不产生内容、dirty 或提示

#### Scenario: 分栏空 pane 与单 pane 同一条只读规则

- **WHEN** `ui.line_numbers = "on"`，单 pane 开着 `a.md`，执行 `pane.split` 得到空的右 pane
- **THEN** 右 pane 显示同一组四条 tips（无 gutter、无插入光标、`contenteditable=false`），编辑器
  宿主 inert；在右 pane 打开 `b.md` 后正文恢复可编辑与光标

#### Scenario: 非活跃空 pane 的动作先激活所属 pane

- **WHEN** 双 pane：左 pane 开着 `a.md`，右 pane 为空工作区；聚焦右 pane 后经既有命令打开 Quick Open
- **THEN** 右 pane 成为活跃 pane 后才打开浮层；取消后焦点回到右 pane 的命名 region；左 pane 的
  前台文档、焦点与阅读位置都不变

#### Scenario: 新建笔记走既有命名链路

- **WHEN** 空工作区在场，用户从既有 vault 右键菜单选择新建文件
- **THEN** 文件树出现内联命名输入框（预填默认名、整段选中），此时磁盘 MUST NOT 出现新文件；
  提交合法名字后才创建文件并自动打开，空工作区随标签出现而离场；取消不创建任何文件

#### Scenario: 首启 tips 在场时空工作区动作让位

- **WHEN** 真正首次启动的首个空 vault 装载完成
- **THEN** root doc pane 显示共享 tips，普通空工作区副本隐藏，harness composer 可见、可聚焦、
  可输入；首启与普通 / 双 pane 的四条内容、顺序与读屏语义逐项相同

#### Scenario: 打开文档后同一同步点恢复

- **WHEN** 空工作区在场时从文件树打开 `a.md`
- **THEN** 空工作区离场，标签出现，`a.md` 的正文可编辑、光标可见，编辑器宿主不再 inert，行号按
  当前 `line_numbers` 档恢复；焦点落在正文
#### Scenario: Tips 列表新增文件树快捷键条目

- **WHEN** 分别在有普通空工作区、空 vault、双 pane 空 pane 与首启空工作区时查看共享 tips
- **THEN** 每处 `.workspace-tips-item` 都为四条，顺序为 Outline、Quick open、File tree、View shortcuts；
  第 3 条的标题为「文件树」/「File tree」、带一句说明，右侧快捷键为从默认绑定表派生的 `⌘ B`（命令 `view.toggle-sidebar`），
  按该快捷键可收起 / 展开文件树；第 4 条的标题为「查看快捷键」/「View shortcuts」、带一句说明，
  右侧快捷键为从默认绑定表派生的 `⌘ /`（命令 `app.describe-bindings`），按该快捷键可打开键位速查面板

#### Scenario: 查看快捷键是 Lumir 特有功能而非系统通用提示

- **WHEN** 分别在有普通空工作区、空 vault、双 pane 空 pane 与首启空工作区时查看共享 tips
- **THEN** 「查看快捷键」条目在场，右侧 token 由 `glyphForCommand('app.describe-bindings', true)` 派生（默认 `⌘ /`）；
  `⌘/` 被视为 Lumir 自有命令的入口而放行；文件内查找、设置、vault 切换等其它系统通用快捷键仍 MUST NOT 出现
