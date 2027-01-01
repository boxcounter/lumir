# ui-design-system 增量规格（add-external-change-marks-jan01）

<!-- 有序 change 链：本条以 slim-modeline-path-jan01 → fix-titlebar-slot-align-jan01 依次归档后的 living 正文为基线（即 fix-titlebar-slot-align-jan01 delta 的同名块），只追加「N 处改动」一句与一条场景；MUST 排在这两环之后归档。 -->

## MODIFIED Requirements

### Requirement: 应用骨架布局

应用骨架 SHALL 为：标题栏 42px（全宽，左缘 traffic 灯区宽**恒等于侧栏当前宽度**并与侧栏对齐，**产品标识块位于 traffic 灯区内、系统按钮旁**——见「产品名与版本号常显」；标签位于标题栏内——单 pane 常态；双 pane 时标签区左右分区为两槽，左槽 = 左 pane 标签、右槽 = 右 pane 标签，两槽分界随分隔条，见 `multi-tabs` 的「标签栏的显示与形态」）/ 主行（侧栏 + **内容区（pane 容器）**）/ modeline 25px（全宽）。**右栏 dock 列随本 change 移除**（harness 归位 pane，`--layout-dock-w` 与 `.dock-open` 机制一并清扫）。内容区 SHALL 是 pane 容器（v1 上限两个横向 pane，见 `pane-layout` 的「pane 容器模型」与「harness pane」）：未分栏时它承载单个文档 pane，**几何与 pane 化之前的正文栏逐像素一致**；分栏时两个 pane 以分隔条相隔，分隔条是容器级 hairline 元素（`--border` 档，平铺表面不吃 elevation），其位置可拖拽调整（拖拽重排实时生效，松手后位置经会话持久化通道落盘，per-vault，见 `vault-workspace` 的「按 vault 持久化 pane 布局」）。

**侧栏宽度与收起**（change add-sidebar-resize-hide-and-root-create）：侧栏宽度 SHALL 是**可调**的——出厂默认 236px，用户 SHALL 能经侧栏与内容区之间的分隔条拖拽调整，合法区间 `[180, 480]`，窗口过窄时 SHALL 按窗口宽度的四成再钳一次（显示口径，不影响落盘值）。拖拽 SHALL 实时重排（rAF 合并，拖拽期 MUST NOT 产生 IPC），松手且值有变化时 SHALL 经既有合并写通道持久化（配置键 `ui.sidebar_width`），写失败 SHALL 只提示、MUST NOT 回滚运行期宽度。侧栏右缘与标题栏 traffic 区 SHALL 继续像素对齐（两者读同一宽度真源，MUST NOT 各存一份宽度）。

侧栏 SHALL 可收起与展开，且**同一命令往返**（`view.toggle-sidebar`，默认 ⌘B，见 `keymap-commands`）：收起时侧栏列宽 SHALL 归 0、侧栏内容不显示（树模型与展开态 MUST NOT 被销毁或重建）、标题栏 traffic 区 SHALL 回到「原生交通灯 + 产品标识块」的最小宽（MUST NOT 留出 236px 空位）；展开时 SHALL 回到收起前的宽度。收起 SHALL 先收掉左栏内的在手交互（右键菜单关闭、进行中的行内重命名 / 新建按取消处理），焦点在左栏内时 SHALL 先把焦点交还活跃文档 pane——MUST NOT 留下焦点在不可见元素上的状态。收起状态 MUST NOT 跨启动持久化（每次启动显示侧栏）。

**标题栏 harness 段**：harness 在场时，标题栏的标签区之后 SHALL 出现 harness 段（会话名下拉 + 新建会话钮，行为见 `harness` 的「会话边界」），与标签段同构；分栏态（文档 + harness，或文档 + 文档）下，右槽（harness 段 / 右 pane 标签条）的左缘 SHALL 与 pane 分隔条 hairline 的中线对齐，偏差 ≤ 1px，且对任意窗口宽度、显示密度（DPR）、分隔条比例（`[0.2, 0.8]`）、侧栏宽度与侧栏收起态恒成立；右槽右缘与窗口右缘对齐（标题栏 padding-right 归零、toggle 隐藏、spinner 绝对定位，不占流内宽度）。两槽分界 SHALL 取分隔条的**实测位置**（左槽宽 = 分隔条中线 − traffic 区右缘），MUST NOT 按比例在标题栏里另算一份几何——标题栏与 pane 行的参与者不同（分隔条净占宽、槽的内边距、侧栏收起时 traffic 区按内容取宽而网格首列归 0），按同一比例推算会随比例和侧栏状态偏离。窗口、侧栏宽度或 traffic 区宽度变化后 SHALL 重新对齐。分隔条距 traffic 区右缘不足左槽的左内边距（6px）时（只在侧栏收起且窗口很窄时出现），左槽不能再窄，该域不保证对齐。标题栏右端动作钮区保留 harness toggle 钮（尺寸吃既有 `--layout-tb-btn-w/h` token，与 `harness.toggle` 命令同一路径）。双 pane（含 harness pane 在场）时标题栏右簇 SHALL 退让——harness 开关钮隐藏（`⌘⇧A` 照走）；产品标识块已在最左，不再是退让对象；单 pane 且无 harness 时右簇全量在场、逐像素不变（chrome 只在空间紧张时退让）。

旧 masthead SHALL 移除，其信息迁移：vault 名 → 侧栏头（切换器入口形态不变）；当前位置指示 → modeline 左段（toc 语义不变，只迁承载面）；当前文件路径 MUST NOT 在 modeline 呈现，modeline 也 MUST NOT 呈现「（未保存）」后缀或「无当前文件」之类的占位字样（change `slim-modeline-path-jan01`，Alex 2027-01-01：当前文件由活跃 pane 的选中态标签与文件树高亮表达，未保存只由标签上的 dirty 点表达，完整路径在标签的悬停提示里）——位置指示段是 modeline 左段唯一的内容，前面 MUST NOT 有分隔符；语法（文件类型）与编码 MUST NOT 再在 modeline 右侧呈现，总行数与图片读数仍由 modeline 右段承载（只读派生自**活跃 pane 的前台**编辑器状态，MUST NOT 为此引入全文档遍历或新状态源，ADR 0002 §6）；「vault 外 · 只读」后缀 MUST NOT 再在 modeline 右段呈现（标签的锁形图标与可访问名承担该标记，见 `multi-tabs` 的「vault 外只读标签的可见标记」）。modeline 右段 SHALL 保留 `.modeline-meta`（文本文档显示总行数、图片显示图片读数）、版本号退让段（窄窗）、栏宽入口、行号指示钮与主题指示钮，MUST NOT 再有语法 / 编码或语言指示钮。前台文档有外部改动标记时，右段最前 SHALL 另有一段「N 处改动」（`.modeline-changes`，字色 `--accent`；见 `external-change-marks` 的「改动条与跳转」），无标记时该段 MUST NOT 出现。无打开文件（当前会话没有文件路径）时 `.modeline-meta` SHALL 为空，MUST NOT 显示行数读数（Alex 2026-12-19 裁决）。macOS 标题栏 SHALL 为 overlay 形态（traffic 灯保持原生绘制，标题文字隐藏，栏区可拖拽）。

#### Scenario: 骨架几何与信息落位

- **WHEN** 打开任意 md 文件（单 pane 常态、无 harness）
- **THEN** 侧栏宽 236、标题栏高 42、modeline 高 25、正文列按既有阅读宽口径居中、**无 dock 列**；内容区、标签区、modeline 与 pane 化之前**逐像素一致**；modeline 左段只有当前位置指示段（不出现文件路径，段首没有分隔符），右侧保留 `.modeline-meta`（文本文档只有总行数，不含语法 / 编码）、版本号退让段（窄窗）、栏宽入口、行号指示钮与主题指示钮（`.modeline-language` 不在 DOM；不出现「vault 外 · 只读」后缀）

#### Scenario: 未保存只在标签上表达

- **WHEN** 在当前文档里键入，使它有未保存修改；随后按 ⌘S 保存
- **THEN** 键入后该标签显示 dirty 点、读屏名带「（未保存）」，modeline 任何一段都不出现文件路径或「（未保存）」字样；保存后 dirty 点消失，modeline 不变

#### Scenario: 分栏后的容器几何

- **WHEN** 执行 `pane.split`（双 pane）
- **THEN** 内容区内出现两个横向 pane，各占容器约一半（默认 0.5），以一条 hairline 分隔条相隔；侧栏 236px、标题栏 42px、modeline 25px 均不受影响；标题栏标签区同步左右分区为两槽（两槽分界跟随分隔条），右簇退让（harness 开关钮隐藏），顶部恒为一条横带；拖拽分隔条至 0.7 后两 pane 宽度按新比例重排、两槽分界跟随分隔条（实时），松手后位置被持久化

#### Scenario: harness 的打开与收起

- **WHEN** 经标题栏 toggle 钮或 `harness.toggle` 命令唤起 / 收起 harness 面板
- **THEN** harness 在旁侧 pane 打开（无第二 pane 时自动分栏，默认宽度比 harness:文档 pane = **1:1**，canonical 定义见 `pane-layout` 的「harness pane」）或收起回到单 pane；切换不改变正文阅读宽居中的既有口径；harness 在场时标题栏出现 harness 段且段缘与 pane 分隔条对齐

#### Scenario: 大窗口与非默认比例下 harness 段仍与分隔条对齐

- **WHEN** 窗口宽 2560（27 寸 5K 近乎全屏的逻辑宽，DPR 2），harness pane 在场，分隔条拖到 0.3 或 0.72，或按 ⌘B 收起侧栏
- **THEN** 标题栏 harness 段左缘与分隔条 hairline 中线偏差 ≤ 1px；窗口缩回 1200 或展开侧栏后仍 ≤ 1px；双文档 pane 的右槽同一口径

#### Scenario: dock 展开与收起

- **WHEN** 检查应用骨架（本 change 落地后）
- **THEN** 右栏 dock 列不复存在——`--layout-dock-w` 与 `.dock-open` 机制已随本 change 移除；原 dock 承载的 harness 面板改在旁侧 pane 打开（见「harness 的打开与收起」）

#### Scenario: 空态的标题栏

- **WHEN** 没有任何文件打开（单 pane、空标签列表）
- **THEN** 标题栏为 traffic 灯区（含产品标识块）+ 右端动作钮区（harness toggle）（标签区隐藏），modeline 与侧栏骨架不变；modeline 左段为空（位置指示段隐藏，不出现「无当前文件」字样），右段 `.modeline-meta` 为空（不显示行数）；pane 容器呈空态（无分隔条、无第二 pane）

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

#### Scenario: 有改动标记时 modeline 右段最前显示处数

- **WHEN** 前台文档被外部改动并留下 3 处改动标记
- **THEN** modeline 右段最前出现「3 处改动」（`--accent` 字色），其后依次是 `.modeline-meta`、栏宽入口、行号指示钮与主题指示钮；modeline 左段仍只有位置指示段；点「看过了」后该段消失
