## MODIFIED Requirements

### Requirement: 应用骨架布局

应用骨架 SHALL 为：标题栏 42px（全宽，左缘 traffic 灯区宽**恒等于侧栏当前宽度**并与侧栏对齐，**产品标识块位于 traffic 灯区内、系统按钮旁**——见「产品名与版本号常显」；标签位于标题栏内——单 pane 常态；双 pane 时标签区左右分区为两槽，左槽 = 左 pane 标签、右槽 = 右 pane 标签，槽宽比例随分隔条，见 `multi-tabs` 的「标签栏的显示与形态」）/ 主行（侧栏 + **内容区（pane 容器）**）/ modeline 25px（全宽）。**右栏 dock 列随本 change 移除**（harness 归位 pane，`--layout-dock-w` 与 `.dock-open` 机制一并清扫）。内容区 SHALL 是 pane 容器（v1 上限两个横向 pane，见 `pane-layout` 的「pane 容器模型」与「harness pane」）：未分栏时它承载单个文档 pane，**几何与 pane 化之前的正文栏逐像素一致**；分栏时两个 pane 以分隔条相隔，分隔条是容器级 hairline 元素（`--border` 档，平铺表面不吃 elevation），其位置可拖拽调整（拖拽重排实时生效，松手后位置经会话持久化通道落盘，per-vault，见 `vault-workspace` 的「按 vault 持久化 pane 布局」）。

**侧栏宽度与收起**（change add-sidebar-resize-hide-and-root-create）：侧栏宽度 SHALL 是**可调**的——出厂默认 236px，用户 SHALL 能经侧栏与内容区之间的分隔条拖拽调整，合法区间 `[180, 480]`，窗口过窄时 SHALL 按窗口宽度的四成再钳一次（显示口径，不影响落盘值）。拖拽 SHALL 实时重排（rAF 合并，拖拽期 MUST NOT 产生 IPC），松手且值有变化时 SHALL 经既有合并写通道持久化（配置键 `ui.sidebar_width`），写失败 SHALL 只提示、MUST NOT 回滚运行期宽度。侧栏右缘与标题栏 traffic 区 SHALL 继续像素对齐（两者读同一宽度真源，MUST NOT 各存一份宽度）。

侧栏 SHALL 可收起与展开，且**同一命令往返**（`view.toggle-sidebar`，默认 ⌘B，见 `keymap-commands`）：收起时侧栏列宽 SHALL 归 0、侧栏内容不显示（树模型与展开态 MUST NOT 被销毁或重建）、标题栏 traffic 区 SHALL 回到「原生交通灯 + 产品标识块」的最小宽（MUST NOT 留出 236px 空位）；展开时 SHALL 回到收起前的宽度。收起 SHALL 先收掉左栏内的在手交互（右键菜单关闭、进行中的行内重命名 / 新建按取消处理），焦点在左栏内时 SHALL 先把焦点交还活跃文档 pane——MUST NOT 留下焦点在不可见元素上的状态。收起状态 MUST NOT 跨启动持久化（每次启动显示侧栏）。

**标题栏 harness 段**：harness 在场时，标题栏的标签区之后 SHALL 出现 harness 段（会话名下拉 + 新建会话钮，行为见 `harness` 的「会话边界」），与标签段同构；段宽 SHALL 与 pane 实际宽度像素对齐（实现机制：分栏态标题栏弹性区与内容区容器同宽——padding 归零 / toggle 隐藏 / spinner 绝对定位——标签槽与 harness 段挂同一份 splitRatio 分宽；这是几何构造的对齐，MUST NOT 用与 pane 宽度脱节的固定比例近似）。标题栏右端动作钮区保留 harness toggle 钮（尺寸吃既有 `--layout-tb-btn-w/h` token，与 `harness.toggle` 命令同一路径）。双 pane（含 harness pane 在场）时标题栏右簇 SHALL 退让——harness 开关钮隐藏（`⌘⇧A` 照走）；产品标识块已在最左，不再是退让对象；单 pane 且无 harness 时右簇全量在场、逐像素不变（chrome 只在空间紧张时退让）。

旧 masthead SHALL 移除，其信息迁移：vault 名 → 侧栏头（切换器入口形态不变）；当前文件路径 → modeline 左侧；当前位置指示 → modeline（toc 语义不变，只迁承载面）；语法（文件类型）与编码 MUST NOT 再在 modeline 右侧呈现，总行数与图片读数仍由 modeline 右段承载（只读派生自**活跃 pane 的前台**编辑器状态，MUST NOT 为此引入全文档遍历或新状态源，ADR 0002 §6）；「vault 外 · 只读」后缀 MUST NOT 再在 modeline 右段呈现（标签的锁形图标与可访问名承担该标记，见 `multi-tabs` 的「vault 外只读标签的可见标记」）。modeline 右段 SHALL 保留 `.modeline-meta`（文本文档显示总行数、图片显示图片读数）、版本号退让段（窄窗）、栏宽入口、行号指示钮与主题指示钮，MUST NOT 再有语法 / 编码或语言指示钮。无打开文件（当前会话没有文件路径）时 `.modeline-meta` SHALL 为空，MUST NOT 显示行数读数（Alex 2026-12-19 裁决）。macOS 标题栏 SHALL 为 overlay 形态（traffic 灯保持原生绘制，标题文字隐藏，栏区可拖拽）。

#### Scenario: 骨架几何与信息落位

- **WHEN** 打开任意 md 文件（单 pane 常态、无 harness）
- **THEN** 侧栏宽 236、标题栏高 42、modeline 高 25、正文列按既有阅读宽口径居中、**无 dock 列**；内容区、标签区、modeline 与 pane 化之前**逐像素一致**；modeline 左侧显示当前文件的 vault 相对路径，右侧保留 `.modeline-meta`（文本文档只有总行数，不含语法 / 编码）、版本号退让段（窄窗）、栏宽入口、行号指示钮与主题指示钮（`.modeline-language` 不在 DOM；不出现「vault 外 · 只读」后缀）

#### Scenario: 分栏后的容器几何

- **WHEN** 执行 `pane.split`（双 pane）
- **THEN** 内容区内出现两个横向 pane，各占容器约一半（默认 0.5），以一条 hairline 分隔条相隔；侧栏 236px、标题栏 42px、modeline 25px 均不受影响；标题栏标签区同步左右分区为两槽（槽宽比例与分隔条一致），右簇退让（harness 开关钮隐藏），顶部恒为一条横带；拖拽分隔条至 0.7 后两 pane 宽度与两槽宽度按新比例重排（实时），松手后位置被持久化

#### Scenario: harness 的打开与收起

- **WHEN** 经标题栏 toggle 钮或 `harness.toggle` 命令唤起 / 收起 harness 面板
- **THEN** harness 在旁侧 pane 打开（无第二 pane 时自动分栏，默认宽度比 harness:文档 pane = **1:1**，canonical 定义见 `pane-layout` 的「harness pane」）或收起回到单 pane；切换不改变正文阅读宽居中的既有口径；harness 在场时标题栏出现 harness 段且段缘与 pane 分隔条对齐

#### Scenario: dock 展开与收起

- **WHEN** 检查应用骨架（本 change 落地后）
- **THEN** 右栏 dock 列不复存在——`--layout-dock-w` 与 `.dock-open` 机制已随本 change 移除；原 dock 承载的 harness 面板改在旁侧 pane 打开（见「harness 的打开与收起」）

#### Scenario: 空态的标题栏

- **WHEN** 没有任何文件打开（单 pane、空标签列表）
- **THEN** 标题栏为 traffic 灯区（含产品标识块）+ 右端动作钮区（harness toggle）（标签区隐藏），modeline 与侧栏骨架不变；modeline 左段为「无当前文件」，右段 `.modeline-meta` 为空（不显示行数）；pane 容器呈空态（无分隔条、无第二 pane）

#### Scenario: 拖拽分隔条调整侧栏宽度

- **WHEN** 用户在侧栏与内容区之间的分隔条上按下并向右拖动 80px
- **THEN** 侧栏实时变宽（拖拽过程逐帧跟随），标题栏 traffic 区宽度同步跟随；松手后新宽度经配置写通道
  落盘一次；正文区左缘随之右移，pane 容器内部几何（标签条、正文栏）按既有口径重排

#### Scenario: 宽度在重启后保持

- **WHEN** 把侧栏拖到 320px 并落盘成功，随后退出并重新启动应用
- **THEN** 启动后的侧栏宽度为 320px（配置值即启动真源）；越界或类型不符的配置值按 `ui.content_width`
  同口径回落默认 236 并给配置 warning

#### Scenario: ⌘B 收起与展开侧栏

- **WHEN** 用户按 ⌘B（焦点可在编辑器、文件树或 harness composer 内）
- **THEN** 侧栏收起：侧栏列宽为 0、侧栏内容不可见、标题栏 traffic 区回到「交通灯 + 产品标识块」的最小宽、
  正文左缘贴窗口左缘；再按一次 ⌘B，侧栏展开并回到收起前的宽度与展开态；两次切换都不重建树模型

#### Scenario: 收起时收掉在手交互并留住焦点

- **WHEN** 用户在文件树里正在行内重命名某条目（或右键菜单开着）时按 ⌘B
- **THEN** 该次重命名按取消处理（磁盘与树都不出现半截改动）、菜单关闭；焦点交还活跃文档 pane 的编辑器，
  随即键入的字符落在文档里而不是不可见元素上

### Requirement: 产品名与版本号常显

标题栏 SHALL 在**最左 traffic 灯区内（系统按钮旁）**常显产品标识块「产品名 · 版本号」（当前为「Lumir · 0.0.0」），产品名与版本号 SHALL 取自应用元信息真源（tauri.conf.json 的 `productName` / `version`，前端经 Tauri 内置 app 通道 `getName()` / `getVersion()` 读取），前端 MUST NOT 硬编码第二份产品名 / 版本号副本。标识块 SHALL 在启动装配时读取一次并写入，运行期不刷新；读取失败 SHALL 使标识块整体隐藏并记一条诊断日志，MUST NOT 显示占位串或半截版本号。

标识块是纯展示信息位，MUST NOT 带点击语义或伪装成按钮。标识块 SHALL 不参与收缩、MUST NOT 截断。窄窗退让（D2 裁决备选，2026-09-25）：窗口宽 < 640px 时版本号（连同分隔符）SHALL 从标题栏退入 modeline 右段尾部（拼在 `.modeline-meta` 的总行数文本之后），产品名 SHALL 留在标题栏最左；窗口回到 ≥ 640px 时版本号 SHALL 回到标题栏。退让判定 SHALL 只看窗口宽度（纯阈值规则，不数标签个数）。标识块样式 SHALL 只取 token 层现行值（字号 / 字色 / 间距），MUST NOT 引入新色值或组件级主题覆盖；三主题（light / dark / eink）下 SHALL 同构成立。

#### Scenario: 常显与真源一致

- **WHEN** 应用启动完成（有或无打开的文件）
- **THEN** 标题栏最左（系统按钮旁）显示「产品名 · 版本号」，且版本号与 src-tauri/tauri.conf.json 的 `version` 字段逐字节一致；空态（无标签）下标识块仍在

#### Scenario: 窄窗退让（D2 裁决备选）

- **WHEN** 窗口宽度收窄到 640px 以下（如约 520px）
- **THEN** 版本号从标题栏退入 modeline 右段尾部（「{N} 行 · 版本号」），标题栏最左只留产品名；标识块不收缩、不截断

#### Scenario: 退让恢复

- **WHEN** 窗口从 640px 以下重新拉宽到 640px 及以上
- **THEN** 版本号回到标题栏标识块（产品名 · 版本号），modeline 右段恢复仅总行数（不含版本号段），保留栏宽入口、行号钮与主题钮

#### Scenario: 读取失败降级

- **WHEN** 产品名 / 版本号的读取在启动时失败（ACL 未授权或非 Tauri 环境）
- **THEN** 标识块整体隐藏、记一条诊断日志；界面不出现任何占位版本号

#### Scenario: 拖拽区共存

- **WHEN** 在标识块上按下并拖拽
- **THEN** 窗口照常拖动（标题栏 drag region 行为不被标识块阻断）

### Requirement: 行号指示钮

modeline 右段 SHALL 增加一个行号指示钮（`.modeline-line-numbers`），它是**常驻的「当前行号
开关是什么」归因出口**，同时是切换入口：点击 SHALL 与命令 `view.toggle-line-numbers` 走同一条
实现路径（切换、持久化与失败降级的口径见 `keymap-commands` 的「行号开关命令」条，MUST NOT 在
本钮上另写一套切换逻辑）。

钮的可见文本 SHALL 是当前开关的读数 `on` / `off`（与 `[ui] line_numbers` 的取值逐字一致，属
读数、不译文，与 `light` / `dark` / `eink`、`en` / `zh` 同族）。悬停提示与读屏名 SHALL 由文案表
给出（含当前状态），并 SHALL 随界面语言切换重新取值（`onRelabel` 的重绘面）；MUST NOT 使用
裸文本拼接绕过文案表。

钮 SHALL 与既有的主题指示钮同族：复用同一套 pill 规则（micro 字号、semibold、pill 圆角、微底、
`--sp-6` 左外边距、1px 透明边框占位），取色只走 token 层，MUST NOT 引入新色值或组件级主题覆盖。
eink 下 SHALL 走同一套 chip 描边化规则（边框取 `--border`），线宽与内边距不变。钮 SHALL 排在
`.modeline-content-width` 与 `.modeline-theme` 之间（`.modeline-meta`、版本号退让段与栏宽入口之后、主题钮之前）；
主题钮继续占右段最右。

钮 SHALL 在初始态隐藏，仅在行号开关已施加后才显示（与主题钮同口径：宁可不显示，也不
显示一个尚未生效的状态）。`on` / `off` 两种读数 SHALL 占用**相同宽度**（`min-width` 覆盖较长
的 `off` + 居中），切换时 MUST NOT 让右段的其它元素（meta / 版本号段 / 栏宽入口 / 主题钮）发生
位移——行号开关是状态切换，不是布局事件。

窄窗 SHALL 不因本钮溢出：在 520px 窗口下，右段的 meta、版本号退让段（若在场）、栏宽入口、行号钮、主题钮
SHALL 全部在场且不互相遮挡、不越出窗口右缘；MUST NOT 用隐藏主题钮的方式给行号钮让位。

#### Scenario: 三主题下的形态

- **WHEN** 分别在 light / dark / eink 下检查 modeline 右段的行号钮
- **THEN** 三档的字号 / 字重 / 圆角 / 内边距 / 左外边距逐项一致（同一套 pill 规则）；底色、文字色与
  边框取各自主题的 token 值；eink 下边框显形为 `--border`（#000）、底色透明；不出现新色值，
  也不出现阴影

#### Scenario: 初始隐藏、施加后显示

- **WHEN** 配置尚未施加（启动早期）与施加完成（`applyLineNumbers` 已运行）两个时刻分别检查
- **THEN** 施加前钮带 `hidden`、不占位；施加后钮显示，可见文本与 `<html data-line-numbers>` 一致

#### Scenario: 点击与命令同源、文本同步

- **WHEN** 点击行号钮；随后按 `⌘⇧N`
- **THEN** 两次切换的效果逐项相同：`<html data-line-numbers>`、两种模式的 gutter、钮文本、配置回写
  全部同步；钮文本在 `on` / `off` 之间切换，不出现中间态或空文本

#### Scenario: 切换不产生右段位移

- **WHEN** 在 1200px 与 520px 两个窗口宽度下，把开关从 `off` 切到 `on` 再切回
- **THEN** 右段其它元素（meta、版本号退让段、栏宽入口、主题钮）的实测 rect 逐值不变；行号钮自身的
  rect 宽度在两种读数下相同；整段不出现横向溢出或换行

#### Scenario: 窄窗不溢出

- **WHEN** 窗口收窄到 520px（版本号退让段在场）
- **THEN** meta、版本号退让段（若在场）、栏宽入口、行号钮、主题钮全部可见且不互相遮挡，右缘不越出窗口；
  主题钮不被隐藏、不被行号钮挤出

#### Scenario: 语言切换后重取文案

- **WHEN** 界面语言在 `zh` / `en` 之间切换
- **THEN** 钮的悬停提示与读屏名按新语言重取（文案表取值），可见文本仍是 `on` / `off` 读数；
  切换语言不改变开关状态、不重配编辑器、不引起右段布局位移