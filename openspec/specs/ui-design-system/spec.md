# ui-design-system Specification

## Purpose
定义 UI 设计系统的落地口径：视觉决策全部经单层 CSS 自定义属性（token 层）表达，其分层 / 命名 /
值与收敛纪律以 [design-tokens-v1.md](../../../docs/specs/design-tokens-v1.md) 为唯一权威文本；
三主题（light / dark / eink）的取值、选择与运行期切换来源；eink 降级规则 9 条（色彩退场、线宽与
字重强调）；应用骨架布局（标题栏 / 侧栏 / modeline / 内容区的几何与层级）；chrome 表面与动效纪律
（阴影两档、浮层壳、过渡时长）；以及视觉基线处置（整页基线重建属人肉裁决点，逐张过目后才提交）。
由 change `restyle-ui-tokens-v1` 归档并入（2026-09-27，实现 M210–M213 + 收口修复 M217–M222）。由 change `pane-system-split-view` 归档并入的增量（2026-10-05，实现 M315–M322）：正文栏泛化为 pane 容器（v1 上限两个横向 pane，分栏时容器级 hairline 分隔条可拖拽、位置按 vault 持久化），双 pane 时标题栏右簇退让（产品标识块退 modeline、harness 开关钮隐藏），单 pane 逐像素不变。

## Requirements

### Requirement: 设计 token 层

系统 SHALL 以单层 CSS 自定义属性承载全部视觉决策，token 的分层、命名、值与收敛纪律以
[design-tokens-v1.md](../../../docs/specs/design-tokens-v1.md) 为权威文本（色彩 32 × 三主题、
字体 29、间距 14、圆角 8、布局 16、动效 4，共 103 个）。界面样式 SHALL 经 token 引用取值，
MUST NOT 在 token 层之外新增字面色值、字号或间距；仅有的例外是 tokens 文档点名的组件常量
（行内补偿与已调优组件内边距）与 eink 规则的组件级覆盖（见「eink 降级规则」）。

旧 editorial token（`--bg` / `--bg-nav` / `--bg-2` / `--bg-3` / `--bd-1..3` / `--dim` /
`--sel` / `--selection-ink` / `--radius` / `--measure` / `--nav-width` / `--font-display` /
`--line-height`）SHALL 按 tokens 文档 §与现行实现的差距 的映射表替换或删除，MUST NOT 以别名
形式保留双名（同一语义两处真源）。

阴影 SHALL 只有两档、各自专用：`--shadow-pop`（active tab，「同平面相连」）与
`--shadow-raise`（浮层专用：popover / modal 面板 / toast，「悬空」；v1.1 增补，三主题值
与推导见 tokens 文档 §浮层 elevation 与遮罩）；全屏遮罩 SHALL 取 `--scrim`（它不是第三档
阴影）。浮层壳 SHALL 为 `--preview-bg` + 1px `--border` + `--shadow-raise`（eink：白底 +
实心黑框、modal 类 1.4px 线宽，无阴影）；`--shadow-raise` MUST NOT 用在任何平铺表面。
两档之外新增阴影 SHALL 走裁决。平铺表面的界面层次 SHALL 继续靠两档 hairline
（`--border` 结构档 / `--border-soft` 层次档）与底色差承担。

周边表面（toc 大纲浮层、vault 切换浮层、搜索面板、lightbox、键位面板、toast、空态）
SHALL 按本 change design §2.7 的类推映射表组装（换皮不改交互）；浮层壳与遮罩没有类推
依据的部分 SHALL 取 `--shadow-raise` / `--scrim`。

#### Scenario: token 层是取值的唯一来源

- **WHEN** 抽查界面任一表面的计算样式（底色 / 文字色 / 边线 / 圆角 / 间距）
- **THEN** 其值可回溯到 tokens 文档登记的某个 token；`rg` 全仓不出现旧 token 名的存活引用

#### Scenario: 阴影两档、浮层专用

- **WHEN** 审查全仓 `box-shadow` 声明
- **THEN** 非 `none` 的投影只出现在 active tab（`--shadow-pop`）与浮层（`--shadow-raise`）
  两处；任一平铺表面（侧栏 / 面板 / 卡片 / 按钮）带投影即违规

#### Scenario: callout 语义收敛

- **WHEN** 渲染 13 类 callout（note/abstract/info/todo/tip/success/question/warning/failure/danger/bug/example/quote）
- **THEN** 每类的色条与底色只取自五族语义 token——蓝 `--accent`+`--accent-tint`、
  绿 `--ok`+`--ok-tint`、琥珀 `--pending`+`--pending-tint`、红 `--danger`+`--danger-tint`、
  灰 `--text-3`+`--agent-bg`（逐类映射以 tokens 文档 §callout 语义收敛 为准）；
  不出现逐类独立色值与 `color-mix` 现混底色；同族类型的区分只靠标题行文字，不引入图标；
  eink 下全部色条为实心黑、底色回落到 `--content-bg`（eink 即白——tint token 在全黑档取
  `transparent`，行底因此由内容面承担）

### Requirement: 三主题与主题选择

系统 SHALL 提供 light / dark / eink 三个主题，同一套 token 名经 `data-theme` 属性切换取值；
三主题 SHALL 共享同一套非色 token（字体阶梯 / 间距 / 圆角 / 布局 / 动效）——「共享结构与排版
基因，只分档对比度」。主题选择 SHALL 走配置：`[ui]` 配置表的 `theme` 字段（`light` / `dark` /
`eink`，默认 `light`）是**启动真源**，启动装载时读一次并施加；非法值 SHALL 回落 `light` 并附
一条人话 warning（配置即数据 + schema 校验，ADR 0002 §5）。MUST NOT 引入跟随系统
（`prefers-color-scheme`）通道。

主题 SHALL 支持**运行期切换**（本 change 修订 restyle-ui-tokens-v1 节点 1 裁决 D3 的「重启
生效」部分）：切换入口为命令 `view.theme-cycle`（循环 light → dark → eink，键位口径见
`keymap-commands` 的「主题切换命令」）与 modeline 右段的主题指示钮——钮文案 SHALL 为当前
主题名（常驻的「这是哪个主题」归因出口），点击 SHALL 与命令走同一条切换路径。切换 SHALL
即时生效：改写 `<html data-theme>` 后 token 层、chrome 表面、CM 编辑器主题、两路语法高亮、
KaTeX 全部经 CSS 变量跟随，MUST NOT 要求重启或整窗 reload。启动施加与运行期切换 SHALL
共用同一施加点（同一函数写 `data-theme`），MUST NOT 出现第二处主题写入者。

mermaid 已渲染 SVG SHALL 在主题切换时按新主题重渲染（颜色烧进 SVG 内联样式，CSS 变量无法
事后跟随）：切换时使渲染缓存与 initialize 态失效、经 `previewRefresh` 触发装饰重建，重建期间
各块回落既有 pending 占位，重渲经既有串行队列与有限 settle；切换前已发出的渲染（in-flight）
settle 时 SHALL 按主题世代号丢弃，旧主题色 SVG MUST NOT 落地为新缓存。

运行期切换 SHALL 在切换时把新主题写回 `config.json` 的 `[ui] theme`（合并既有内容、原子写），
让启动真源跟上运行态；写回失败 SHALL NOT 阻塞或回滚运行期切换——主题保持已切换状态，并以
toast 告知「重启后将回到配置文件值」。主题指示钮与相关 chrome 样式 SHALL 只取 token 层取值
（eink 下适用 chip 描边化规则），MUST NOT 引入新色值。

#### Scenario: 配置驱动主题

- **WHEN** 配置 `ui.theme` 为 `dark`（或 `eink`）并启动
- **THEN** 首帧即为对应主题：底色、文字、边线、语法高亮取该主题的 token 值；未配置时与
  `light` 逐项一致

#### Scenario: 非法值回落

- **WHEN** 配置 `ui.theme` 为取值表之外的字符串
- **THEN** 记一条 warning、主题为 `light`，界面无其他可见变化

#### Scenario: 运行期切换即时生效

- **WHEN** 在运行期经 `view.theme-cycle` 命令（或点击 modeline 主题指示钮）切换主题
- **THEN** `data-theme` 立即改写，chrome 表面与编辑器（含语法高亮）的计算样式同步跟随到新
  主题取值，全程不重启、不整窗 reload；modeline 指示钮文案同步更新为新主题名；三档循环
  顺序为 light → dark → eink → light

#### Scenario: mermaid 按新主题重渲染

- **WHEN** 含已渲染 mermaid 图的文档在运行期切换主题
- **THEN** 各 mermaid 块先回落「渲染中…」占位，随后以新主题的 token 取值重渲染并 settle；
  切换前发出的渲染结果不得落地（旧色 SVG 不出现在切换后的界面上）

#### Scenario: 切换写回与失败降级

- **WHEN** 运行期切换主题成功
- **THEN** `config.json` 的 `[ui] theme` 被写回为新主题（文件中其他字段保持不变），下次启动
  首帧即为该主题；写回失败时界面保持新主题、弹出 toast 告知重启后回落，应用其他行为不受
  影响

### Requirement: eink 降级规则

eink 主题 SHALL 按 tokens 文档 §eink 规则 的 9 条系统性降级（不是换一套色板）：
①色彩全退场（accent 与语义色 = `#000`，全部 tint = `transparent`）；②对比改由字重与明度
承担（语法高亮 keyword 700 纯黑、comment 降灰）；③hairline 结构档实心黑、层次档保留灰；
④选中态取**明度带 + 黑字**（M291 起「黑底反白」整条退场，见 docs/specs/design-tokens-v1.md §选区族），组件内次级元素（badge / chip / ghost 项）SHALL 同步取选中前景 `--sel-text`；⑤浅底区块
（代码块 / frontmatter 区）翻转为白底黑框；⑥chip 描边化；⑦阴影全退场；⑧强调档改由线宽
承担（1.2–1.6px）；状态切换（`:focus` / `:focus-within` / `:hover` / `:active`）的强调
SHALL 用不占盒尺寸的描边（`box-shadow` / `outline`）表达，MUST NOT 改 `border-width` 等
布局属性（WebKit DPR2 取整会让布局移动）；⑨wikilink 从药丸降级为下划线。eink 下组件内的字面色值 SHALL 只出现在
这套选中/降级规则里，MUST NOT 散落成各组件自造的灰。

#### Scenario: eink 下信息不依赖色相

- **WHEN** 以 eink 主题打开含代码块、frontmatter、wikilink、选中树行的文档
- **THEN** 代码注释与代码凭明度区分（灰 vs 黑）、keyword 凭字重区分（700）；fm 区与代码块
  为白底黑框；选中树行为明度带 + 黑字；wikilink 以下划线标识；全屏无任何彩色像素

#### Scenario: eink 的强调档是线宽

- **WHEN** eink 主题下查看 active tab 与 focus 态输入框
- **THEN** 其边线粗于常规 hairline（1.4px / 1.6px），且 elevation 阴影不存在；状态强调可经
  不占布局的 box-shadow 描边呈现，但 border-width 在状态前后保持不变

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

### Requirement: chrome 表面与动效纪律

全部 chrome 表面（文件树 / 标签 / 搜索面板 / 键位面板 / 大纲浮层 / toast / vault 切换浮层）
SHALL 改吃 token 层取值，且 MUST NOT 因此改变任何行为语义（显示判据、键位、焦点流、读屏名
逐项不变）。文件树行 SHALL 为：行高 25px、层级缩进 `8px + 14px × 层深`、选中态底色
`--sel`（eink = 明度带 `#b9b9b9` + 黑字）、hover 底色 `--hover`。hover 与过渡 SHALL 收敛为 0.1s / 0.12s 两档
（`--dur-hover` / `--dur-ui`，统一 `ease`），全仓 MUST NOT 出现第三个过渡时长；动效只有
hover 过渡与（随 agent 特性启用的）pulse 呼吸，MUST NOT 新增入场动画或弹性曲线。

#### Scenario: 行为零改动

- **WHEN** 跑既有 chrome 表面的行为断言（标签显示判据、树的行为场景、面板键位与焦点归还）
- **THEN** 全部原样通过（断言本身不改一字）；变化只在视觉层

#### Scenario: 动效两档

- **WHEN** 审查全仓 `transition` 声明
- **THEN** 时长值只有 0.1s 与 0.12s 两种（动画 `pulse 1.6s` 除外），缓动统一

### Requirement: 视觉基线处置

本 change 使既有全部整页 / 元素基线失效（底色、字体、栏宽、骨架全换），基线 SHALL 以
**独立批次动作**全量重建：实现收敛后一次性重建，重建出的截图 SHALL 经 Alex 逐张过目后才
生效（人肉裁决点），MUST NOT 在实现过程中零碎 `--update`。删除 / 移动的 UI 元素
（masthead、旧标签栏行）出现过的所有整页基线 SHALL 逐张核对时间戳随本次重建刷新，未刷新的
逐张给出原因（视觉门禁卫生）；重建后 SHALL 做一次「人为删除可见元素确认门禁 FAIL」的反向
验证，防比例容差吞掉真实变化。

#### Scenario: 批次重建而非零碎更新

- **WHEN** 实现收敛、结构层断言全绿后
- **THEN** 一次性重建全部基线；全部基线文件的时间戳同属该批次；逐张核对表（张名 / 变化原因 /
  对应定稿图 / 结论）落档可 `ls`

#### Scenario: 删除元素核对与假绿防线

- **WHEN** 基线重建完成后，人为删除一个可见元素再跑门禁
- **THEN** 门禁如实 FAIL（证明容差没有吞掉真实变化）；还原后全绿；删除元素涉及的所有整页
  基线时间戳均有核对记录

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

### Requirement: 编辑器光标视觉（粗细 / 颜色 / 闪烁）

编辑器光标 SHALL 以**实心竖线**呈现，材质沿用 CodeMirror 基础主题的默认值：宽度 `1.2px`、以
`marginLeft: -0.6px` 相对插入点居中（两者都取 CM 基础主题的既有值——`border-left: 1.2px` 与
`margin-left: -0.6px`；本仓 MUST NOT 再写宽度或居中覆盖）。颜色 SHALL 取 `--text`（三主题取值以
`docs/specs/design-tokens-v1.md` 的 `--text` 行为准）——颜色是唯一保留的覆盖项，MUST NOT 跟随
CM 默认的 `black`（dark 主题下黑线不可见）。光标层 SHALL 以约 `1.2s` 周期闪烁（CM 原生
`steps(1)` 动画，半程 `opacity: 0`；周期取 `EditorView.cursorBlinkRate` 的默认值）；闪烁是
光标可发现性的核心信号——光标 MUST NOT 在聚焦期间常亮不动。选区变化 MUST 重启动画相位：
光标移动后 MUST 立即可见，MUST NOT 停在「灭」相位直到下一个周期。该口径 SHALL 对 md 与
code 两种模式、三个主题一致；eink 下同为 1.2px 黑色并同样闪烁（eink 没有颜色，可发现性由
闪烁承担，线宽回到 2026-10-23 之前的默认档；1.2px 与 1px hairline 的 0.2px 宽度差 MUST NOT
被当作 eink 的可辨识判据）。光标 MUST NOT 改变文字排版、行盒高度或容器几何
（`drawSelection` 的绝对定位层不参与布局）；编辑器未聚焦时光标 MUST NOT 显示。

> 改裁记录（三次，按时间序）：
> ① 2026-10-23（change `cursor-visibility-oct23`，D2）：Alex 反馈光标太细，应用从「只覆盖颜色」
> 改为 2px 宽度 + `-1px` 居中，该档保留至 2026-11-23。
> ② 2026-10-24：Alex 反馈 #6 原话「光标可见性调地有些过头了 —— 现在光标不闪了，也不容易一眼
> 扫到」⇒ D2 改判为 B：保留 2px 宽度与 `--text` 颜色，恢复 1.2s 闪烁。
> ③ 2026-11-23（本 change）：Alex 裁决「按推荐」——**推翻 2026-10-23 的 2px 加粗**，light /
> dark / eink 三档统一恢复 CM 默认的 1.2px 宽度与 `-0.6px` 居中；颜色 `--text` 与 1.2s 闪烁
> 两项增益保留。宽度不是新的组件常量，`docs/specs/design-tokens-v1.md` 的组件常量登记随之撤销。
> 后续 MUST NOT 以「再粗一点更显眼」为由回改 2px；确需变更时走新的裁决并同时改本条与本记录。

#### Scenario: 三主题下的光标计算样式

- **WHEN** 编辑器聚焦、光标停在正文行，分别取 light / dark / eink 三主题的
  `getComputedStyle(.cm-cursor-primary)`、匹配该元素的 CSSOM 声明与 `.cm-cursorLayer` 的动画读数
- **THEN** 级联里匹配光标的 `border-left-width` 声明恰好一条、值为 `1.2px`（CM 基础主题；
  本仓主题规则不声明宽度或居中）、`marginLeft` 计算值为 `-0.6px`、颜色等于该主题 `--text` 的
  计算值；`borderLeftWidth` 的计算值落在 `1px` / `1.2px` 档（渲染引擎按整数 CSS 像素取整，
  Chromium DPR=1 下读回 `1px`）且 MUST NOT 为 `2px`；`.cm-cursorLayer` 的 `animationName`
  为 `cm-blink` / `cm-blink2`（CM 原生闪烁，不是 `none`）、`animation-duration` 为 `1.2s`
  且无限循环、动画处于运行态；三主题的宽度与闪烁口径一致

#### Scenario: 宽度覆盖已移除（反向判据）

- **WHEN** 读取任一主题下匹配 `.cm-cursor-primary` 的 `border-left-width` 声明、`marginLeft`
  计算值与 `borderLeftWidth` 计算值
- **THEN** 声明列表恰为 `["1.2px"]`、`marginLeft` 为 `-0.6px`；`borderLeftWidth` 的计算值
  MUST NOT 为 `2px`、`marginLeft` MUST NOT 为 `-1px`——这两个值一旦回潮，本场景必红
  （区分度对照：2026-10-23 至 2026-11-23 的实现正是这两个值，且其 2px 声明会出现在声明列表里）

#### Scenario: 闪烁的亮 / 灭相位真实交替

- **WHEN** 编辑器聚焦后把光标层的动画暂停在周期起点（0ms）与中点之后（700ms），分别读
  `getComputedStyle(.cm-cursorLayer).opacity`
- **THEN** 0ms 处为 `1`（光标可见）、700ms 处为 `0`（光标不可见）；恢复播放后闪烁照常继续。
  区分度对照：M654 的「常亮」实现没有可暂停的动画（`animationName = none`），本场景的
  相位读数无从取得，判 FAIL

#### Scenario: eink 下闪烁且宽度可辨

- **WHEN** eink 主题下聚焦编辑器
- **THEN** 光标为 1.2px 纯黑实心竖线，并以约 1.2s 周期闪烁；不引入灰度档或彩色。「可辨」
  在本档由闪烁承担：线宽与 1px hairline（结构线）只差 0.2px，本场景 MUST NOT 以「肉眼可分辨
  宽度」为断言——线宽观感归真机 dogfood 手感项

#### Scenario: 非聚焦不显示光标

- **WHEN** 编辑器失去焦点（焦点在文件树 / 浮层 / composer）
- **THEN** `.cm-cursor` 不显示（`display: none` 的既有口径）；闪烁口径 MUST NOT 让失焦状态
  出现残留光标

### Requirement: 滚动条分档与滚动容器注册表

凡在任一轴声明 `overflow: auto` / `overflow: scroll` 的滚动容器（含 chrome、浮层、编辑器与预览的横滚面）
SHALL 归入且仅归入下列三档之一，MUST NOT 留在未登记的默认形态。档位按**容器**分配，MUST NOT 按轴分配：
WebKit 一旦为某容器自绘 `::-webkit-scrollbar`，就把它两条轴一起从 overlay 切成占位经典条——只写
`height` 时纵向仍变占位条（实测 17px）、只写 `width` 时横向同理；逐轴的 `::-webkit-scrollbar:horizontal`
在 WKWebView 上是死规则（与不写声明逐字节相同）；`scrollbar-width` 不改变 WKWebView 的 overlay 条。
因此「同一容器一轴细条、一轴 overlay」在实现上不可达，判据的分配单位只能是容器整体。

- **细条档**：`scrollbar-width: thin` + `::-webkit-scrollbar { width: 4px; height: 4px }` + thumb 取
  `--border`、轨道 `transparent`。两条声明都要——标准通道管标准渲染，`::-webkit-scrollbar` 管
  WKWebView 与 chromium（只写前者时 WKWebView 仍是系统默认条）。配方 SHALL 由**一份共用选择器组**承担，
  消费者 MUST NOT 各自再写一份值。现行消费者：harness transcript 的代码块 / diff / argv（M406 起，
  M628 把代码块并入同一份声明）、harness 对话表格的横滚容器 `.lumir-hp-table-scroll`（M703）、
  编辑器预览的块级横滚容器——代码块 `.cm-lp-block-scroll`、宽表 `.cm-lp-table-scroll`、
  公式 `.cm-lp-math-block`、mermaid 图 `.cm-lp-mermaid`（M663）。
- **隐藏档**：`scrollbar-width: none` + `::-webkit-scrollbar { display: none }`。滚动能力保留（触控板手势 /
  程序化对齐），只是不占位、不上屏。现行消费者：标签栏（M257，与浏览器标签条同形态）、右缘 0 留白且
  逐行有常驻钮的两处浮层列表——vault 切换浮层 `.vault-list`、harness 会话浮层 `.lumir-hp-sesspop-list`。
- **原生 overlay 豁免档（白名单，逐条枚举）**：保留平台 overlay 条，MUST NOT 为该容器声明
  `scrollbar-width`（含 `thin` / `auto`），MUST NOT 为它写任何 `::-webkit-scrollbar` 规则——写了就把该
  容器翻成占位经典条，与本档的「不占宽」前提相悖。准入判据（三条同时成立）：静止态不占宽、右缘 8px 以上
  是留白或空轨道、改档会让像素基线全量失效而收益只是「滚动瞬间看着细」。现行白名单：编辑器主滚动
  `.cm-scroller`（两轴；正文列两侧是 `1fr` 空轨道，纵向条不压任何正文或可点件——且自绘即双轴占位，见上）、
  文件树 `.tree-pane`、键位面板体 `.lumir-bindings-body`、表格全屏壳 `.lumir-table-fs-panel`、
  代码块全屏壳 `.lumir-codeblock-fs-panel`、大纲浮层列表 `.lumir-toc-list` 与快速打开列表
  `.lumir-qo-list`（行右 padding 8 + 列表 padding 4 = 12px 净留白）、harness transcript
  `.lumir-hp-transcript`、composer `.lumir-hp-composer`，以及 `.pane`（备而不用：编辑器撑满高度时
  实际不滚动）。白名单之外的容器 MUST NOT 使用本档。

归挡结果 SHALL 登记在可执行注册表（`tests/unit/scrollbar-registry.test.ts`）里，注册表是本条的机器判据，
MUST 与源码**双向**对齐：`src/style.css` / `src/harness-panel.css` / `src/preview/theme.ts` 里凡声明
`overflow(-x|-y): auto|scroll` 的选择器，未登记即判红（拦新增容器）；注册表条目在源码里已不存在
（选择器改名或删除）同样判红（拦僵尸条目）。同一判据 SHALL 按档位核验声明本身：细条与隐藏档消费者
MUST 实际持有该档的声明且全档共用一份选择器组，豁免档消费者 MUST NOT 持有任何 `scrollbar-width` /
`::-webkit-scrollbar` 声明。新增滚动容器时 SHALL 在同一变更内先定档、再写 `overflow`，MUST NOT 先写
`overflow` 等评审发现。

滚动容器右缘 12px 内 MUST NOT 放常驻可交互件（逐行删除钮、复制钮、浮动操作钮），除非该容器归隐藏档：
overlay 条不占布局、直接画在内容上，条与钮占同一条带时滚动期间钮会被压住。第二解是给容器右缘留出
≥12px 净留白把 overlay 条吸收进 padding；两种做法都 SHALL 在实现处写明取舍，MUST NOT 只调细条尺寸
了事（4px 条仍会盖住 0 留白容器的钮右缘）。**横向单轴细条容器**（`overflow-y: hidden`）的条只占容器
**底带**，不进入右上角动作钮的判据：`.lumir-hp-table-scroll` 的定位容器在横滚容器之外、全屏钮在右上角
6px，与正文 `.cm-lp-table-scroll` + `.cm-lp-table-slot` 的既有组合同构。

横向细条容器 MUST NOT 声明 `scrollbar-gutter`：其纵向已显式 `overflow-y: hidden`，不存在「纵向条出现
导致抖宽」的场景，该声明只在 classic 滚动条环境换来常驻沟槽（M177 实测 `offsetWidth − clientWidth = 15`，
overlay 环境为 0）。浮层 / 列表类滚动容器的验收场景 SHALL 先断言容器确实溢出
（`scrollWidth > clientWidth` 或 `scrollHeight > clientHeight`），再断言滚动条形态——在不溢出的容器上
量滚动条是空测量（同 m628 注释里的「区分度输入」口径）。

#### Scenario: 代码块横向溢出是细条

- **WHEN** harness transcript 里出现横向溢出的代码块（超长代码行）
- **THEN** 其滚动条为 4px 细条（`scrollbar-width: thin` + `::-webkit-scrollbar` 的 4px 声明，与工具详情的 diff / argv 同一份声明逐值一致），系统默认粗条不出现

#### Scenario: harness 对话表格横向溢出是细条

- **WHEN** harness transcript 里出现宽于正文栏的 Markdown 表格（表格按固有宽布局，溢出由
  `.lumir-hp-table-scroll` 承载）
- **THEN** 该容器先满足 `scrollWidth − clientWidth > 0`（区分度输入），再取到与代码块 / diff / argv
  逐值一致的 `scrollbar-width: thin` 与 `::-webkit-scrollbar` 4px 声明；`scrollbar-gutter` 计算值为 `auto`

#### Scenario: 预览横向滚动面是细条，且断言前先证明溢出

- **WHEN** md 文档里同时出现「默认不折行」的超长代码行、宽于正文列的表、宽于正文列的块级公式
- **THEN** 三个块级横滚容器（`.cm-lp-block-scroll` / `.cm-lp-table-scroll` / `.cm-lp-math-block`）各自先满足
  `scrollWidth − clientWidth > 0`（本场景的区分度输入），再各自取到 `scrollbar-width: thin` 的计算值与
  `::-webkit-scrollbar` 的 4px 声明；宽表容器的 `scrollbar-gutter` 计算值为 `auto`（其声明已删除）。
  `.cm-lp-mermaid` 同样取到细条声明，但它的横向溢出**在当前渲染链上不可达**——mermaid 自己的
  `useMaxWidth` 把 svg 钳在容器宽内（实测 `scrollWidth === clientWidth`），验收只断言声明层并钉住
  「当前不溢出」这个事实，换渲染器时该断言会红并提醒重做判据

#### Scenario: 编辑器主滚动保留平台 overlay 条

- **WHEN** 检查编辑器主滚动容器 `.cm-scroller`（md 与 code 两种模式、三主题）
- **THEN** 它不持有任何 `scrollbar-width` 声明，也没有 `.cm-scroller::-webkit-scrollbar` 规则（`scrollbar-width`
  的计算值为 `auto`），两条轴的滚动条仍是平台 overlay 条；正文列宽与行盒高度逐值不变

#### Scenario: 标签栏不出滚动条

- **WHEN** 打开的标签多到标签栏横向溢出
- **THEN** 标签栏没有可见滚动条（`scrollbar-width: none` + `::-webkit-scrollbar { display: none }`），横向滚动能力保留，标签宽度与正文列宽不受影响

#### Scenario: 右缘带常驻钮的浮层列表归隐藏档

- **WHEN** vault 切换浮层 / harness 会话浮层的列表长到纵向溢出（每行右侧有 20×20 常驻钮）
- **THEN** 两个列表先满足 `scrollHeight > clientHeight`，且都不显示滚动条（隐藏档），滚动期间行尾的 ✕ / × / 删除钮始终完整可点

#### Scenario: 新增滚动容器未登记即红

- **WHEN** 往 `src/style.css`、`src/harness-panel.css` 或 `src/preview/theme.ts` 里新增一个声明
  `overflow: auto`（或 `overflow-x` / `overflow-y`）的选择器，而未在注册表登记
- **THEN** `pnpm test` 的 `scrollbar-registry` 用例判红并指名未登记的选择器；把它登记进任一档后转绿。
  反向同样成立：注册表里的条目在源码里查不到（改名 / 删除）时判红并指名僵尸条目

#### Scenario: 豁免档不许持有滚动条声明

- **WHEN** 为白名单里的某个容器（如 `.cm-scroller` / `.lumir-hp-transcript`）加上 `scrollbar-width: thin`
  或任意 `::-webkit-scrollbar` 规则
- **THEN** `scrollbar-registry` 用例判红——豁免档的判据是「一条声明都没有」，写了就翻成占位经典条，
  与该档「不占宽」的前提相悖；要改档必须先把容器从白名单移出并写明取舍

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

- **WHEN** 点击行号钮；随后按 `[keys]` 绑定到 `view.toggle-line-numbers` 的键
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

### Requirement: CSS token 引用链的静态防线

`src/**/*.css` 里的每条 `var(--x, …)` 引用 SHALL 落到下列归宿之一：`--x` 在该 CSS 文件集内有
定义；`--x` 在运行期由 TS 显式写入（白名单）；或引用带**有效回退**——回退是字面量，或是一条
每个 `var()` 都能解析到底的回退链。回退 SHALL 被求值：主引用未定义时，回退里的每个 `var()` 都
MUST 解析成功；以另一个未定义 token 作回退 MUST NOT 被视为有效回退（该声明在 computed-value
阶段失效，背景 / 字色等属性回落初始值或继承值）。主引用已定义时，回退是死代码，MUST NOT 因其
内容未定义而判红。

该判据 SHALL 由 `tests/unit/css-token-references.test.ts` 承担，覆盖 `src/**/*.css` 全量（新文件
自动进入），MUST 报告违规的文件与行号。运行时赋值白名单 MUST 只含**真实有赋值点**的 token
（现行：`--lumir-hp-scale` / `--toc-depth` / `--cm-lp-table-columns`），且每条 MUST 同时满足
「`src/**/*.ts` 里有赋值点」与「被至少一条 CSS 引用」——缺任一侧即判红。新增运行期 token MUST
在同一变更内同时落赋值点与白名单条目，MUST NOT 借白名单放行没有赋值点的名字。

判据边界 SHALL 明确：只覆盖 CSS 文件里的 `var()` 文本与 TS 里的运行时写入点，MUST NOT 被表述为
覆盖 TS 内联样式（CodeMirror theme 对象、inline style 串）的引用面，也不做主题作用域 / 级联
分析——本条是「引用有归宿」判据，不是「该主题下一定生效」判据。

#### Scenario: 未定义的 bare 引用判红

- **WHEN** 某 CSS 声明引用一个既无 CSS 定义、又无运行时赋值、又没有回退的 token
- **THEN** 判据 FAIL，并给出违规文件与行号（现场：`.lumir-hp-skill-name { color: var(--text-1) }`）

#### Scenario: 回退链本身未定义判红

- **WHEN** 引用写成 `var(--a, var(--b))`，而 `--a` 与 `--b` 都没有定义或运行时赋值
- **THEN** 判据 FAIL（现场：`.lumir-hp-skill-menu { background: var(--bg-raise, var(--bg)) }`）

#### Scenario: 有效回退与运行时 token 判绿

- **WHEN** 引用写成 `var(--border-strong, var(--border))` 且 `--border` 有定义，或回退是字面量，
  或引用的 token 是白名单里的运行时赋值 token
- **THEN** 判据 PASS；主引用已定义时，回退里的未定义名字不误报

#### Scenario: 白名单双向核对

- **WHEN** 白名单新增一个在 `src/**/*.ts` 里没有赋值点、或没有被任何 CSS 引用的 token
- **THEN** 判据 FAIL（白名单不能靠加名字放行）

### Requirement: 无标签时标题栏动作钮贴右缘

标题栏在**没有任何标签**时（标签段 `hidden`、不占宽度），右端动作钮区（harness toggle）
SHALL 贴标题栏右缘：钮的右缘 SHALL 等于标题栏右缘（即视口右缘）减去钮自身既有的右缘留白
（`--sp-6`），与有标签时的右缘位置逐值相同。MUST NOT 停在 traffic 灯区右缘（左栏宽处）——
那里是 Content pane 左缘的上方，钮会被读成「浮在内容区左上角」，而不是标题栏右端的动作钮。

有标签时既有落位 MUST NOT 改变：标签段仍弹性占满剩余宽度，动作钮紧随标签段之后贴同一右缘。
标题栏的子节点顺序与结构口径 MUST NOT 改变——空态仍只有 traffic 灯区（含产品标识块）与动作钮
两枚可见子节点，标签段保持 `hidden` 且不占宽度；本条只约束既有动作钮在弹性行里的对齐，
MUST NOT 为它新增占位元素或改变 DOM 结构。

分栏退让（harness 在场时动作钮 `hidden`）与其它标题栏元素 MUST NOT 受本条影响；侧栏收起 /
展开时 traffic 区宽度的既有条款照旧成立。

#### Scenario: 空态动作钮贴右缘

- **WHEN** 应用启动后没有任何标签（未打开 vault 的空态，或 vault 已装载但没有打开任何文件）
- **THEN** 标签段隐藏；harness toggle 位于标题栏最右端——钮右缘 = 视口右缘 − 钮自身
  `--sp-6` 留白（±2px），钮整体落在视口右半区，MUST NOT 贴在左栏宽度处

#### Scenario: 有标签时落位不变

- **WHEN** 打开一个或多个文件、标签段可见
- **THEN** 动作钮仍在标题栏右端且右缘与空态逐值相同；标签段在它左侧弹性占满，标签与钮
  之间维持既有留白（MUST NOT 因本 change 挪位或换边）

#### Scenario: 分栏退让不受影响

- **WHEN** harness pane 在场（分栏态）或文档分栏
- **THEN** 动作钮按既有退让条款隐藏，标题栏不出现新的空位或位移；harness 段与标签槽的分宽
  几何不受本条影响

### Requirement: 浮层宽度分档与可读宽度注册表

浮层类弹出物（`docs/specs/overlay-visibility.md` 的适用面）的宽度 SHALL 由**内容**决定，并归入且仅归入下列三档之一：
C 紧凑档（单行定长内容）、L 单行列表档（逐行单行、放不下才截断）、P 说明折行档（多行文字换行而不截断）。
档位按**内容类别**分配，MUST NOT 按组件分配。宽度公式 SHALL 是
`clamp(内容固有宽, 档位下限, min(档位上限, 宿主可用宽 − 2×inset))`：内容短时 MUST NOT 被拉伸到超过
`max(内容固有宽, 下限)`，内容长时 MUST NOT 用与内容无关的定值把它挤窄。**列表类浮层**例外：宽度 SHALL 取
约定宽（em 上限 + 视口 / pane 夹取），MUST NOT 随逐帧内容抖动。

宽度上限 SHALL 用 `em`（相对浮层自身 font-size）表达的前提是**该浮层的文字随字号缩放**（本仓即
`--lumir-hp-scale`，由编辑器字号驱动）：这类浮层 MUST NOT 用写死的 px 同时承载「短内容不空旷」与
「放大档不折行」两个目标。不随字号缩放的浮层（编辑器 chrome 的输入面 / 菜单）SHALL 用
`min(<约定宽>, <视口或宿主相对宽>)` 或 `clamp(<em 下限>, <视口比例>, <em 上限>)` +
`max-width: <视口相对宽>` 这类相对形式，MUST NOT 只写一个裸 px 宽。

「可用区」SHALL 是浮层**所属 pane** 的矩形（harness 浮层）或视口（`position: fixed` 且包含块不落在裁切
祖先里的浮层），统一扣两侧 inset（8px）。浮层需要横向移位时，SHALL 在「左缘对锚点左缘」与「右缘对锚点
右缘」两侧里选**位移最小**者（换边优先于长距平移）；组件的默认锚定边只在位移相同时生效。收窄、换边、平移
MUST 收敛在一处实现，消费者 MUST NOT 各写一份。

单行截断 SHALL 保住内容的身份主体：路径 MUST 保持**文件名完整**（目录前缀可中段省略），标题保开头，
模型 / 会话名保全名；被截断的条目 MUST 提供 `title`（或等价的可达全文通道）。路径类文本 MUST 采用
仓内既有的「文件名恒完整、中间目录折叠」口径（M606），MUST NOT 另写一套「从尾部截断整串」的实现；
列表行需要同名文件消歧时 MAY 保留目录前缀的可见能力（目录前缀先于文件名收缩），文件名 MUST NOT 被
先裁。带动作提示的行（如快速打开的直接打开行）MUST 让**动作前缀 / 模板尾串先于文件名收缩**：正常
可用宽度下文件名完整，动作提示 MAY 出省略号。

打开态的浮层在所属 pane 或视口尺寸变化后（拖分隔条 / 窗口缩放）SHALL 重夹到新的可用区，MUST NOT 停在
越界位置。

归挡结果 SHALL 登记在可执行注册表（`tests/unit/overlay-width-registry.test.ts`）里，注册表是本条的机器
判据，MUST 与源码**双向**对齐：`src/style.css` / `src/harness-panel.css` 里凡同时声明 `position:
absolute|fixed` 与浮层 elevation 配方（`box-shadow: var(--shadow-raise)`）的选择器，未登记即判红；注册表
条目在源码里已不存在同样判红。同一判据 SHALL 按档位核验声明本身：L / P 档 MUST NOT 持有裸 px 的 `width`；
文字随字号缩放的条目 MUST 持有 `em` 上限；每条目 MUST 持有至少一条宽度声明（`width` / `min-width` /
`max-width`）。新增浮层 SHALL 在同一变更内先归挡、再写宽度，MUST NOT 先给定值等评审发现。

已健康的既有反例（指针菜单的内容驱动 160–280、删除确认的 `min(440px, 100%)`、键位面板的 `100%` +
`max-width: 680px`、代码块全屏内容的 `max-content` + `max-width: 100%`）归登记表的豁免档，本要求 MUST NOT
迫使它们改形态；但它们的宽度声明形式同样受注册表守护（漂移即红）。

#### Scenario: 长路径在 ⌘P 列表里保住文件名

- **WHEN** vault 里存在一条 60 字符以上的深层路径（`areas/work/clients/acme/2026/q4/meetings/…-final-v2.md`），
  用户在快速打开浮层里输入能命中它的查询串
- **THEN** 行的目录前缀在放不下时中段省略，**文件名整段可见**（不被尾部省略号吃掉），行元素带
  `title` 全路径；⌘P 浮层宽度按 `quick-open` 的现行合同 `clamp(26em,50vw,56em)` +
  `max-width: calc(100vw − 28px)` 取值且不随输入抖动（2026-11-25 起；本 change 原定的 26em 约定宽
  已由 `add-quick-open-directory-stable-nov25` 取代）；同一 `.lumir-toc` 元素（大纲）仍不超过
  `min(26em, 视口 − 28px)`

#### Scenario: 说明浮层按内容长到可读上限

- **WHEN** harness Context 读数出现长读数（如「已用 112.7k / 131k tokens（86%）」）或越线警示句，用户
  hover 读数；或把编辑器字号放大到 2.13 倍后重复同一动作
- **THEN** 气泡宽度取内容固有宽（不折行），不超过 `34em`（该浮层自身 font-size 的 34 倍）与所属 pane
  可用宽；窄 pane 下先换锚定边、再平移到 pane 内，MUST NOT 越出 pane 被祖先裁掉

#### Scenario: 选择器浮层在放大档与窄 pane 下不越界

- **WHEN** 编辑器字号为 2.13 倍（`--lumir-hp-scale` = 2.13）、harness pane 宽 320px，用户打开合并选择器浮层
- **THEN** 浮层包围盒完整落在 pane 内（左右各留 8px inset），宽度收敛到可用宽；MUST NOT 出现「包围盒越出
  pane、右缘被 `.lumir-harness` 的 `overflow: hidden` 裁掉」的形态

#### Scenario: 分栏拖拽后仍打开的浮层重新夹取

- **WHEN** harness 浮层处于打开态，用户拖动分隔条把 pane 收窄（或放大窗口）
- **THEN** 浮层的宽度与横向位置在同一个交互内重算，包围盒仍完整落在新的 pane / 视口可用区内

#### Scenario: 新增浮层未登记即红

- **WHEN** 往 `src/style.css` 或 `src/harness-panel.css` 新增一个 `position: absolute` + `box-shadow:
  var(--shadow-raise)` 的浮层选择器，而未在宽度注册表登记
- **THEN** `pnpm test` 的 `overlay-width-registry` 用例判红并指名未登记的选择器；把它归挡并按档位写宽度后
  转绿。反向同样成立：注册表条目的选择器在源码里查不到（改名 / 删除）时判红并指名僵尸条目

#### Scenario: 定值宽度回潮判红

- **WHEN** 把某个 L / P 档浮层的宽度改回裸 px 定值（如把 Context 气泡改回 `width: 224px`），或删掉随字号
  缩放条目的 `em` 上限
- **THEN** `overlay-width-registry` 用例判红并指名该选择器与缺失的声明形态——「定值 + 越长越挤」的原始缺陷
  形态不得重新进入源码

### Requirement: 壳层滚动边界与 modeline 贴底

应用壳（`html` / `body` / `#app` / `.app-shell`）SHALL NOT 参与滚动：任一窗口尺寸、任一 pane 配置下，
根滚动器的可滚动范围 MUST 为 0（`document.scrollingElement.scrollHeight - clientHeight === 0`，
即无真实溢出），根滚动位置 MUST 恒为 0（`window.scrollY === 0`、
`document.scrollingElement.scrollTop === 0`）。
modeline SHALL 恒贴视口底缘——静止、内层滚动中、上下越界期间与松手之后，其 `bottom` 与视口底的偏差
MUST NOT 超过 1 CSS px，MUST NOT 被抬高、压低或部分移出视口。

内容区的滚动 SHALL 由最内层滚动容器消费（编辑器主滚动 `.cm-scroller`、预览的块级横滚容器、harness
transcript、文件树等）。到达边界后继续输入的滚动量 SHALL 在「最内层滚动容器 → pane → 根」这条链上被
阻断，MUST NOT 传到根滚动器、MUST NOT 表现为整个壳的位移。

阻断 SHALL 由根层与内层共同成立。根层：`html` 与 `body` 的 `overscroll-behavior` 计算值 MUST 为
`none`，它是**任一滚动链的最后防线**。内层：`.pane` 与编辑器滚动器 SHALL 保留
`overscroll-behavior: contain`，在有滚动范围时于手势附近消费越界量，保留内层滚动的手感与可达范围。
判定 MUST 覆盖内层可滚动范围为 0 的路径：短文档下 `.cm-scroller` 与 `.pane` 仍在 wheel 事件路径上，
但没有可消费的滚动量，越界量 MUST 由根层 `none` 兜住。MUST NOT 以「内层已声明 `contain`」推定零范围
路径已阻断；MUST NOT 以「某条 CSS 声明在场」推定其在当前引擎下实测有效——某条声明在场只是必要条件，
是否真的阻断 MUST 由当前引擎下的实测读数判定（WKWebView 用手势保持期的窗口像素，见下）。链条上
MUST NOT 存在绕过根层 `none` 的第二条传播路径；判定按每个容器的 `overscroll-behavior-x` /
`overscroll-behavior-y` 计算值逐条核对，MUST NOT 只凭「已给某一层加了一条声明」推定全链成立。
阻断方案 MUST NOT 改以 `position: fixed` 承载 modeline、MUST NOT 给根或 `.app-shell` 加
`overflow: hidden`、MUST NOT 用过渡或动画掩盖位移；根层 `overscroll-behavior: none` 不是
`overflow: hidden`，它 MUST NOT 裁切内容或改变可滚动范围。

阻断 MUST NOT 改变内层滚动本身：滚动方向、速度、惯性与可达范围不变；长文档的首行与末行仍可滚到；
块级横滚容器（代码块 / 宽表 / 公式 / mermaid）的横向滚动、harness transcript 的跟随滚动、浮层内列表
的滚动行为均不变。`overscroll-behavior` 声明不属于滚动条分档判据：`.cm-scroller` 仍归「原生 overlay
豁免」档，MUST NOT 因此获得 `scrollbar-width` 或 `::-webkit-scrollbar` 声明；`.pane` 的档位不变。

判定面 SHALL 覆盖：单 pane 与双 pane（doc+doc、doc+harness）；长文档（可滚动）与短文档（零滚动范围）；
窗口从最小可用宽度到工作区尺寸；向上越界与向下越界；侧栏 pane；三主题（几何与像素判据逐主题成立）；
浮层（大纲 / 快速打开 / 查找 / vault 切换）开合不改变上述不变量。验证分层 SHALL 明确：Chromium 结构
断言只能证明声明值与几何不变量，MUST NOT 被当作 WKWebView 回弹行为的证据；WKWebView 的合成层回弹
MUST 由**手势保持期的像素读数**判定（DOM `getBoundingClientRect` 与 AX bbox 对合成层位移不可见，
2026-11-30 实测），MUST NOT 只凭 AX 几何断言宣称回弹已消除。读数通道无效（截图尺寸不一致、
modeline 边界不可读、探针退出码 2）时，该次判定 MUST NOT 记为通过。

#### Scenario: 长文档到底后继续滚动（单 pane）

- **WHEN** 在单 pane 打开一份可滚动的长 md 文档，滚到末行后继续用触控板 / 滚轮向下滚动
- **THEN** `.cm-scroller` 的 `scrollTop` 停在其上限、内容不再前进；`window.scrollY` 与根 `scrollTop`
  保持 0；`.app-shell` 的 top / bottom 与静止时逐值相同；modeline 底缘与视口底偏差 ≤ 1 CSS px；
  松手后不出现任何位移回弹

#### Scenario: 长文档到顶后继续滚动（单 pane）

- **WHEN** 同一文档滚到首行后继续向上滚动
- **THEN** `.cm-scroller` 的 `scrollTop` 停在 0；根滚动位置保持 0；modeline 与 `.app-shell` 的几何
  与静止时逐值相同；标题栏、侧栏与浮层定位基准均不移动

#### Scenario: 短文档不足一屏时越界滚动（零滚动范围路径）

- **WHEN** 打开一份不足一屏、`.cm-scroller` 与 `.pane` 的 `scrollHeight === clientHeight`（零滚动
  范围）的短文档，向上与向下各继续滚动一段
- **THEN** 内层滚动器无位移；`html` 与 `body` 的 `overscroll-behavior` 计算值为 `none`，越界量在根层
  被消费；根滚动位置保持 0；modeline 与 `.app-shell` 几何不变，手势保持期与松手后都不出现整页竖向
  位移（内层 `contain` 仍在路径上，但 MUST NOT 被当作该路径的阻断依据）

#### Scenario: 零范围路径回归到只靠内层 contain

- **WHEN** 根层 `overscroll-behavior` 被改回 `auto`（等价于只保留 `.pane` / `.cm-scroller` 的
  `contain` 的旧实现），在短文档上执行同一连续越界手势
- **THEN** 该配置 MUST 被判为不满足本条要求：手势保持期 modeline 出现整页位移（2026-11-30 实测
  126 设备像素 = 63 CSS px），即使内层 `contain` 仍在事件路径上；该反例用于证明根层断言有区分度

#### Scenario: 双 pane 任一侧越界

- **WHEN** 分栏为两个文档 pane，分别在左 pane 与右 pane 里把文档滚到底后继续滚动
- **THEN** 两侧各自的 `.cm-scroller` 停在上限；另一侧 pane 的滚动位置不变；modeline、标题栏与分隔条
  几何都不移动，根滚动位置保持 0

#### Scenario: doc + harness pane 越界

- **WHEN** 右侧为 harness pane，把 transcript 滚到底后继续滚动（另在 composer 内滚到边界后继续输入滚轮）
- **THEN** transcript 的滚动位置停在上限，跟随 / 未读状态不因越界输入改变；modeline 与文档 pane 的
  几何都不移动，根滚动位置保持 0

#### Scenario: 侧栏滚动不带动壳层

- **WHEN** 文件树长到纵向溢出，滚到底后继续滚动
- **THEN** 文件树的滚动位置停在上限；modeline、标题栏与正文 pane 几何不变；根滚动位置保持 0

#### Scenario: 窗口尺寸跨度下不变量成立

- **WHEN** 把窗口从最小可用宽度逐步调到工作区尺寸（含窄窗下版本号退入 modeline 的档位），在每个尺寸
  重复一次「到底继续滚」
- **THEN** 每个尺寸下根都无真实溢出、`window.scrollY === 0`、modeline 底缘贴视口底（偏差 ≤ 1 CSS px）；
  窗口重排不引入可滚动的根

#### Scenario: 内层滚动与横向滚动不受影响

- **WHEN** 在同一文档里正常向下滚动若干屏、把光标移到首行 / 末行用键盘滚动，再横向滚动一个超宽代码块与
  一张宽表
- **THEN** 纵向滚动按原方向与惯性前进、可到达首行与末行；代码块与宽表的横向滚动照常、可到两端；
  上述滚动过程中 modeline 与壳层几何始终不变

#### Scenario: 浮层开合与浮层内滚动

- **WHEN** 依次打开大纲浮层、快速打开、查找面板与 vault 切换浮层，在各自列表内滚动到底后继续滚动，
  再逐层关闭
- **THEN** 各浮层内滚动正常、越界不带动壳层；浮层相对 modeline / 标题栏的定位不发生偏移；关闭后
  modeline 贴底与根滚动位置为 0 的状态保持不变

#### Scenario: 三主题与滚动条档位不变

- **WHEN** 在 light / dark / eink 三主题下重复「到底继续滚」，并检查 `html` / `body` / `.cm-scroller` /
  `.pane` 的滚动相关计算样式
- **THEN** 三主题的手势保持期 modeline 像素位移均为 0（各主题分别与自己的静止图比较，不能只验一个
  主题）；几何读数逐值相同；`html` 与 `body` 的 `overscroll-behavior` 计算值为 `none`；`.cm-scroller`
  仍无 `scrollbar-width` 与 `::-webkit-scrollbar` 声明（原生 overlay 豁免档），`.pane` 档位与声明未被
  本 change 改写；新增的只有越界阻断声明

### Requirement: 提示条的纵向堆叠、同文本合并与瞬态数量上限

同一个 pane 里同时在场的提示条 SHALL 纵向堆叠在该 pane 右下角的一个容器中，互相不遮盖：新出现的提示条在最下方，贴着单条提示条原来所在的角落，已有的依次向上排列，相邻两条的间距为 `--sp-4`。任意两条同时在场的提示条的几何矩形 MUST NOT 相交。容器 MUST 属于发起提示条的那个 pane（沿用「提示条画在发起它的 pane 内」的既有口径，见 `docs/specs/overlay-visibility.md` 的 O4），MUST NOT 跨 pane；每个 pane 各自一个堆叠，数量上限与合并只在本 pane 的堆叠内计算。容器自身 MUST NOT 拦截鼠标事件（只有提示条本身接收点击），宽度上限仍是所属 pane 宽度的 70%。只有一条提示条时，它的位置与尺寸 MUST 与本条生效之前完全相同。

提示条按下列三类处置：

- **常驻型**：没有自动消失计时的提示条（不论语气，含无动作按钮与带动作按钮两种）。常驻型 MUST NOT 有数量上限，MUST NOT 被任何规则提前收起、折叠或隐藏；它只因用户处置（点击或其动作按钮、关闭钮）或其所属流程撤下而消失。
- **带动作按钮的自动消失提示**（现状 8 秒档，例如带「撤销」的提示）：不计入瞬态上限，MUST NOT 被提前收起——撤销类动作的可用窗口就是该提示条的可见期。
- **瞬态**：会自动消失且没有动作按钮的提示条（现状 3.5 秒档；自动消失时长由「语气与有无动作按钮」唯一的一处映射决定，合并重置计时与淘汰时的剩余时间都读这一处）。同一个堆叠里瞬态提示条同时最多 3 条；第 4 条出现时，同一堆叠里的一条既有瞬态提示条 SHALL 被提前收起，并取消它的自动消失计时。收起次序：先在语气为 neutral 或 success 的瞬态提示条里取剩余可见时间最短的一条；只有现有瞬态提示条没有 neutral / success 语气时，才在其余语气的瞬态提示条里取剩余可见时间最短的一条（即承载错误等更需要被读到的语气的提示条后于普通提示条被收起）。

同文本合并：无动作按钮的提示条，在同一堆叠里已有**文案与语气都相同、且同为常驻型或同为瞬态**的提示条时，SHALL NOT 新建一条（常驻提示不能并进一条会自己消失的瞬态，反之亦然），而是在既有那条上显示重复次数 `×N`（N 从 2 起，纯文本，不依赖颜色）；瞬态提示条同时 SHALL 把它的自动消失计时重置为一个完整周期。合并命中时对调用方的既有契约保持不变：返回既有的提示条元素，并仍然就地调用本次调用传入的 `onDismiss`（关标签批量流程靠它得知「没有答复」）。带动作按钮的提示条 SHALL NOT 合并：常驻且带动作按钮的提示条沿用既有的「同文案复用既有提示条、不显示计数」去重，其余带动作按钮的提示条每次各自成条。

#### Scenario: 三条不同的常驻提示不再互相遮盖

- **WHEN** 同一个 pane 里依次出现「检测到外部修改」「保存冲突」「文件已被外部删除」三条常驻提示
- **THEN** 三条的矩形两两不相交，从上到下依次是先出现的到后出现的，最后出现的贴着原来单条提示条所在的角落；每条的动作按钮中心点命中的都是它自己；相邻两条的间距为 8 像素

#### Scenario: 单条提示条的位置与尺寸不变

- **WHEN** 同一个 pane 里只有一条提示条（瞬态、带动作的、常驻的各取一例）
- **THEN** 它的几何矩形（左上角坐标与宽高）与本条生效之前逐像素相同

#### Scenario: 同文本瞬态提示合并并重置计时

- **WHEN** 同一个 pane 里相同文案、相同语气、无动作按钮的瞬态提示在其消失之前再触发 2 次
- **THEN** 堆叠里仍只有一条，显示 `×3`；它的自动消失计时从最近一次触发起重新计满一个周期

#### Scenario: 第 4 条瞬态提示把最早的那条提前收起

- **WHEN** 同一个 pane 里先后出现 4 条互不相同的瞬态提示
- **THEN** 第 4 条出现时只剩后 3 条；被收起的是剩余可见时间最短的那条；计时器不再触发对已收起元素的操作

#### Scenario: 其它语气的瞬态提示后于普通提示被收起

- **WHEN** 同一个 pane 的堆叠里有 3 条瞬态提示，其中一条语气不是 neutral 或 success（单测用任意第三种语气代表）且它剩余可见时间最短，随后第 4 条瞬态提示出现
- **THEN** 被收起的是 neutral / success 语气的瞬态提示里剩余可见时间最短的那条，那条其它语气的提示保留；若现有 3 条全是其它语气，则收起其中剩余可见时间最短的一条，堆叠里的瞬态提示仍不超过 3 条

#### Scenario: 常驻提示不被收起，也不计入上限

- **WHEN** 同一个 pane 里已有 2 条常驻提示，随后依次出现 4 条互不相同的瞬态提示
- **THEN** 2 条常驻提示始终在场；瞬态提示按上限只保留最后 3 条；堆叠里同时可见 5 条

#### Scenario: 带动作按钮的自动消失提示不合并也不被收起

- **WHEN** 同一个 pane 里先出现一条带「撤销」按钮的提示，再依次出现 4 条互不相同的瞬态提示，并再触发一次同文案的带「撤销」提示
- **THEN** 带按钮的提示在其 8 秒可见期内不被提前收起；第二条同文案的带按钮提示另成一条，不显示计数

#### Scenario: 分栏时各 pane 各自堆叠

- **WHEN** 分栏态下左 pane 与 harness pane 各自触发提示条
- **THEN** 每条提示条的矩形落在发起它的 pane 内，不落在另一个 pane 内；两个 pane 的数量上限与合并各自计算

#### Scenario: eink 下条与条之间边界可辨

- **WHEN** eink 主题下同一个 pane 里同时有 3 条提示条
- **THEN** 相邻两条之间有 8 像素的空隙，三块深色底块的边界各自完整可辨；不依赖颜色或阴影

### Requirement: 提示条的读屏语义

每个 pane 的提示条堆叠容器 SHALL 是 live region：`role="status"` 且 `aria-atomic="false"`，使新加入的一条提示条被播报、已在场的提示条不被整体重念。容器 MUST 在 pane 装配时就存在于 DOM 中，MUST NOT 在第一条提示条出现的同一个同步步骤里才创建（live region 要先于消息存在，消息才会被播报）。容器 MUST NOT 阻止子提示条自带更高档的 role（例如某种语气的提示条自带 `role="alert"`）。本条不改变提示条的点击、关闭、Escape、焦点归还与动作按钮的既有行为。

#### Scenario: 堆叠容器先于提示条成为 live region

- **WHEN** 一个 pane 刚装配完成、还没有任何提示条，读取它的提示条堆叠容器
- **THEN** 容器已在 DOM 中，且 `role="status"`、`aria-atomic="false"`；随后加入的提示条是容器的子元素

#### Scenario: 提示条的既有交互不变

- **WHEN** 用户点击常驻提示条本体、点击其动作按钮或关闭钮、在关闭钮上按 Escape
- **THEN** 关闭、动作回调、`onDismiss` 通知与焦点归还的结果与本条生效之前相同

### Requirement: 错误态的非色彩标记

三个主题（light / dark / eink）下，界面错误呈现面 SHALL 以**颜色之外的手段**与普通文字区分，MUST NOT 只靠颜色。错误呈现面包括：设置面板的字段错误句、行级错误句、错态输入框、顶部错误横幅与底栏错误状态；harness transcript 的错误行；文件树重命名的行内错误；崩溃备份失败横幅；错误提示条。具体口径：

- 错误句 SHALL 带前缀字形「✕」（对辅助技术隐藏，可见文本不依赖它）与 `--fw-semibold` 字重。
- 块级错误（字段错误句、行级错误句、harness 错误行）SHALL 带 3px 实心 `--danger` 左条。
- 错态输入框的边线 SHALL 为视觉线宽 2px 的实心 `--danger`，可由 1px 边框加 1px inset 描边构成（状态切换不得改变布局线宽），粗于同页普通输入框的 1px。
- 错误横幅 SHALL 带 5px `--danger` 左条，其余边 1px；底栏错误状态 SHALL 带字形与半粗字重。
- 线宽 SHALL 取整数像素；MUST NOT 依赖 1.4px 与 1px 的差别表达错误。

标记 SHALL 在三个主题里同构出现。light 与 dark SHALL 保留各自的红色（`--danger`、`--danger-tint`）作为增强；eink 的 `--danger` 为 `#000000`、`--danger-tint` 为 `transparent`，标记承担全部区分作用。本 requirement MUST NOT 引入新的色值或灰度。

#### Scenario: 三主题下字段错误句与提示句可区分

- **WHEN** 分别以 light、dark、eink 主题打开设置面板，新增一条 provider 并把 id 填成含大写字母与空格的值，保存被后端拒绝
- **THEN** 三个主题下字段错误句的计算样式都带 3px 左条、字重 600、前缀「✕」；紧邻的提示句 `.lumir-set-hint` 不带任何一项；错态输入框边线为 2px、同页其他输入框为 1px；light 与 dark 下错误句文字色仍是各自的 `--danger`

#### Scenario: eink 下错误呈现不依赖色相

- **WHEN** eink 下渲染上述全部错误呈现面
- **THEN** 渲染结果中没有任何彩色像素，且除既有灰档外不出现新灰值；错误仍可由字形、字重、左条与边线宽度辨认

#### Scenario: 横幅标记不破坏既有对比度

- **WHEN** 三个主题下渲染崩溃备份失败横幅
- **THEN** 横幅前景与背景的对比度仍满足既有断言（light 横幅前景例外 `#b33d32` 保持），左条与字形不改变文字区的前景 / 背景取值

### Requirement: 错误提示条的语气与停留

提示条 SHALL 提供 `error` 语气，与 `neutral`、`success` 并列。error 提示条 SHALL 带前缀字形「✕」与提示条内的竖条（竖条 MUST 画在提示条内部，MUST NOT 用外缘 `border`，也 MUST NOT 用 `box-shadow`），并 SHALL 带关闭钮，关闭钮 SHALL 带读屏名（取自文案表）。error 提示条 SHALL 停留 8 秒后自动消失（与带动作按钮的提示条同档）；用户 MAY 通过关闭钮，或焦点在提示条内时按 Escape，提前关闭；提前关闭 MUST 取消该条的自动消失计时。

后端失败的提示条（后端命令拒绝、返回错误信封或后端事件携带的失败码，无论文案经 `errorText` 取文案表还是套模板）SHALL 使用 error 语气。前端本地判定的轻提示（含浏览器剪贴板失败）SHALL 保持原语气与原停留（无动作按钮 3.5 秒、带动作按钮 8 秒）。

#### Scenario: error 提示条停留 8 秒并可提前关闭

- **WHEN** 触发一次失败出口（如会话清单读取失败）
- **THEN** 出现带「✕」与竖条的 error 提示条，7 秒时仍在场、8 秒后移除；在移除前点击关闭钮，该条立即移除且之后不再触发计时回调

#### Scenario: 普通提示条的停留不变

- **WHEN** 触发一条无动作按钮的普通提示与一条带动作按钮的提示
- **THEN** 前者 3.5 秒后消失，后者 8 秒后消失；二者都不带「✕」与竖条

#### Scenario: error 提示条在三主题下同构

- **WHEN** 分别在 light、dark、eink 下触发同一条 error 提示
- **THEN** 三个主题下都有前缀字形、提示条内竖条与关闭钮；竖条取该主题提示条的前景色，在提示条内部可见

### Requirement: 列表游标行的统一视觉与单一来源

所有列表浮层里表示键盘游标所在行的游标行 SHALL 由同一份共用样式来源给出同一种视觉：底色为 `var(--sel)`，原位内描边为 `box-shadow: inset 0 0 0 1px currentColor`。eink 主题下游标行的文本前景 SHALL 为该来源给出的 `var(--sel-text)`。共用来源 SHALL 覆盖下列游标面，各面 MUST NOT 再保留一份自己的游标底色、内描边或 eink 前景声明：大纲 `.lumir-toc-item.is-active`、快速打开 `.lumir-qo-item.is-active`、vault 切换 `.vault-row.is-active`、文件树菜单 `.ft-menu-item.is-active`、标签菜单 `.tab-menu-item.is-active`、wikilink 候选 `.lumir-link-suggest-item.is-active`、键位面板 `.lumir-bindings-row.is-active`、harness 会话浮层持焦行 `.lumir-hp-sesspop-history:focus`，以及同属「焦点即游标」持焦列表类的 harness 模型选择浮层与权限浮层的持焦项（`.lumir-hp-selpop-item:focus`、`.lumir-hp-permpop-item:focus`）。

同一行同时是常驻当前项（`.is-current`）与游标行时，游标行的底色与内描边 SHALL 生效，当前项既有的勾选 / 字重标记 SHALL 保留；`.is-current` 单独出现时的既有视觉 MUST NOT 被本条改写。破坏性菜单项的游标行（`.ft-menu-item.is-danger.is-active`）SHALL 保留既有 `--danger-tint` 底色例外，它的描边与 eink 前景仍取自同一来源、danger 前景色不变。游标行由底色与内描边表达位置，MUST NOT 再叠加「可聚焦控件的输入来源感知焦点框」条的默认焦点框。本条只定义游标行的视觉，悬停与游标的关系由各浮层规格与 `keymap-commands` 统一导航合同管辖。

#### Scenario: 各游标面的计算样式同值

- **WHEN** 依次打开大纲、快速打开、vault 切换器、文件树菜单、标签菜单、wikilink 候选、键位面板与 harness 会话浮层（以及 harness 模型选择 / 权限浮层），并把键盘游标移到任一行上
- **THEN** 每个游标行的计算 `background-color` 等于 `var(--sel)` 的解析值（破坏性菜单项当前行按其 `--danger-tint` 底色例外），计算 `box-shadow` 等于 `inset 0 0 0 1px currentColor` 的解析值，逐面同值；eink 主题下游标行的计算 `color` 等于 `var(--sel-text)` 的解析值

#### Scenario: 键位面板与只有底色的面补上描边

- **WHEN** 键盘游标停在键位面板的一行上（改动前该面只有 `--sel` 底色、没有描边）
- **THEN** 该行同时有 `--sel` 底色与 `inset 0 0 0 1px currentColor` 内描边，与其余游标面同值

#### Scenario: 游标行不叠加默认焦点框

- **WHEN** 用键盘打开 harness 会话浮层，焦点落在游标行（`.lumir-hp-sesspop-history`）上
- **THEN** 该行只显示列表游标行的底色与内描边；计算 `outline-style` 为 `none`，没有额外的按钮焦点框

### Requirement: 可聚焦控件的输入来源感知焦点框

应用 SHALL 在根元素上记录最近一次输入来源：捕获阶段的 `keydown` 记为 `keyboard`（只按修饰键 Meta / Control / Alt / Shift 的 `keydown` 不改变来源），捕获阶段的 `pointerdown` 记为 `pointer`，写到 `:root` 的 `data-input-source` 属性；启动时尚未发生输入前 SHALL 视为 `pointer`。该记录 MUST NOT 改变焦点落点、选区或任何键盘命令的行为。`pointer` 来源下默认焦点框 MUST 由该输入来源决定，MUST NOT 依赖引擎的 `:focus-visible` 启发式来判定程序化聚焦（引擎可能把指针之后的程序化聚焦判成 `:focus-visible`）。

对可聚焦按钮类控件（不含 `input`、`textarea`、`select`、`[contenteditable]` 与编辑器正文）：`data-input-source` 为 `keyboard` 时，组件自定的 `:focus-visible` 样式（例如 2px `--accent` 描边）SHALL 原样生效，未自定的控件 SHALL 由低特异性 `:where(...)` 选择器兜底显示 `outline: 1px solid currentColor`、`outline-offset: 1px`——该兜底只作用于按钮类交互控件（`button`、`a[href]`、`summary`、交互 role、非 `-1` 的 `tabindex`）的 `:focus-visible`；`tabindex="-1"` 的非交互持焦容器（程序化焦点目标、面板根）在两种来源下都 MUST NOT 显示默认焦点框；`data-input-source` 为 `pointer` 时，所有可聚焦按钮类控件——包括已有组件自定 `:focus-visible` 样式的控件，以及浮层经鼠标关闭后由程序化把焦点交还的触发钮——MUST NOT 显示任何焦点框（`outline: none`），既有自定焦点框 MUST 被压掉。pointer 来源的压制 SHALL 由一条特异性高于既有组件 `.x:focus-visible` 规则的全局规则完成（不逐条改写那些声明），且只在 pointer 来源下生效；`keyboard` 来源下既有自定样式 MUST 保持原值。仅用于显形 / 提色、不声明 `outline` 的非轮廓 `:focus-visible` 声明不属本条的压制对象。文本输入类控件与编辑器正文的焦点样式 MUST NOT 被本条改变。

#### Scenario: 鼠标关闭会话浮层后触发钮无焦点框

- **WHEN** 用鼠标点击会话名钮打开 harness 会话浮层，再用鼠标关闭它（再点会话名钮、点击浮层外或选中一项）
- **THEN** 无论焦点留在会话名钮（`.lumir-hp-session`）上、随后被程序化交还到会话名钮、还是不在任何元素上，会话名钮都不显示焦点框（在其上时计算 `outline-style` 为 `none`）

#### Scenario: 键盘关闭会话浮层后触发钮为 1px currentColor 细描边

- **WHEN** 用键盘打开 harness 会话浮层（焦点进入浮层并落在游标行），按 `Esc` 关闭，焦点交还会话名钮
- **THEN** 焦点在会话名钮上；其计算 `outline-style` 为 `solid`、`outline-width` 为 `1px`、`outline-color` 等于该钮的计算 `color`（currentColor）、`outline-offset` 为 `1px`

#### Scenario: pointer 来源下既有自定焦点样式也被压掉

- **WHEN** 在指针操作之后，把焦点放到原本有自定 `:focus-visible` 样式的按钮上（如 `.lumir-hp-link`，键盘态为 2px `--accent` 描边），且引擎让 `:focus-visible` 命中
- **THEN** 该按钮的计算 `outline-style` 为 `none`，自定 2px 描边不生效；同一次指针操作后的未自定按钮也无焦点框

#### Scenario: keyboard 来源下既有自定样式保持原值

- **WHEN** 用键盘把焦点移到有自定 `:focus-visible` 样式的控件（如 `.lumir-hp-link`）与未自定样式的按钮上
- **THEN** 前者的焦点框保持其自定原值（如 `2px solid var(--accent)`），后者的焦点框为 `1px solid currentColor`、`outline-offset: 1px`

#### Scenario: 输入来源切换即时改变焦点框

- **WHEN** 同一个未自定焦点样式的可聚焦按钮先经键盘聚焦、再被 `pointerdown` 操作、随后按 `Tab` 重新以键盘聚焦
- **THEN** 第一次有 `1px solid currentColor` 焦点框；`pointerdown` 后焦点框消失（`outline-style` 为 `none`）；再次键盘聚焦时恢复 `1px solid currentColor`；`:root` 的 `data-input-source` 相应为 `keyboard` / `pointer`

#### Scenario: 非交互持焦容器不画默认焦点框

- **WHEN** 键盘操作之后，焦点被程序化放到一个 `tabindex="-1"` 的非交互容器（如空态 tips 区、面板根）上
- **THEN** 该容器的计算 `outline-style` 为 `none`；指针操作之后同样为 `none`

#### Scenario: 只按修饰键不切换输入来源

- **WHEN** 指针操作之后只按下修饰键（Meta / Control / Alt / Shift）
- **THEN** `:root` 的 `data-input-source` 仍为 `pointer`，已持焦按钮不出现焦点框；随后按下普通键（含带修饰的组合，如 ⇧Tab）则记为 `keyboard`

#### Scenario: 启动初始态不画焦点框

- **WHEN** 应用启动后尚未发生任何键盘或指针输入，由程序把焦点放到一个可聚焦按钮上
- **THEN** 该钮的计算 `outline-style` 为 `none`；`:root` 的 `data-input-source` 初始为 `pointer`

#### Scenario: 文本输入与编辑器正文不受兜底与压制改写

- **WHEN** 分别以键盘与指针聚焦任一文本输入控件（`input` / `textarea` / `select` / `contenteditable`）或编辑器正文
- **THEN** 它们的焦点样式与该 change 生效前相同：既不被改成 `1px currentColor` 描边，也不被 pointer 全局压制改成 `outline: none`；既有的自定 `:focus-visible` 样式（如 `.cm-lp-block-scroll`、`.lumir-set-input` 的 2px `--accent`）保持原值

### Requirement: 状态切换不改变盒几何

在亮、暗和电子墨水主题下，仅用于强调的状态切换 MUST NOT 改变目标及同一排布内相邻元素的位置和尺寸。按相同视口、滚动位置、内容与字号比较切换前后的布局盒。状态强调 SHALL 用不占布局尺寸的描边、颜色或预留尺寸表达，不得通过限制文字内容或关闭截断来换取稳定。

状态伪类（悬停、焦点、按下）、`.is-*`、`aria-pressed` / `aria-selected` / `aria-checked` / `aria-expanded` / `aria-current` 及 `data-activity` 的样式受静态检查约束。折叠展开、显隐、换行模式、行内编辑与内容替换等有意改变布局的操作不在限制之内。静态检查的例外 SHALL 逐项登记选择器、属性与理由。

存量例外仅限以下四组既有表现：复制后改为反馈文字、当前库名称加粗、电子墨水主题键位作用域按钮选中强调、计划步骤进行中加粗。它们的尺寸、截断和换行表现暂不受本条约束，不得将例外延伸到其他选择器或属性。

#### Scenario: 切换激活标签不推动邻居

- **WHEN** 在同一排标签间切换激活项，名称包含不同长度的西文、中文与混排文字，含需截断的长名称
- **THEN** 各标签及关闭按钮的位置和尺寸保持不变；激活状态仍有视觉强调，溢出时允许滚动揭示目标

#### Scenario: 捕获和错误强调不挤压输入区域

- **WHEN** 进入或退出键位捕获，或输入框中同一张图片卡原位切换为错误态
- **THEN** 捕获按钮与相邻搜索框、图片卡与输入区域各自的位置和尺寸不变，电子墨水主题保留可辨的加粗描边

#### Scenario: 未登记的状态布局声明被拦截

- **WHEN** 新增状态样式直接修改 `border-width`、`font-weight`、`padding` 等影响布局的属性且未登记例外
- **THEN** 样式检查指出对应选择器及属性并失败
