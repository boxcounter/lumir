# keymap-commands Specification

## Purpose
全应用键位的单一事实来源与分发合同：唯一一张 key → command 表（`src/keys.ts`）驱动所有编辑、文档与 widget 焦点键，口径为「⌘ 系归 macOS 惯例、⌃ 系归 Emacs 惯例」，覆盖移动 / 扩选 / 删除 / kill-yank / 撤销与配置层（`[keys]` 重绑与解绑）。由 change `toc-popover-emacs-keys-and-max-height` 归档并入的增量（2026-09-18，实现 M160）：`大纲开关——⌘⇧O 与 toc.toggle` 的浮层就地键枚举由三个（`↑↓` / `Enter` / `Esc`）扩为五个（新增 `⌃N` / `⌃P`），并写明这两键不进本表的理由。由 change `typography-and-zoom` 归档并入的增量（2026-09-24，实现 M195）：字号步进命令 `view.text-scale-up` / `-down` / `-reset` 与其默认键位（`⌘=` / `⌘−` / `⌘0`，全局面作用域）。由 change `pane-system-split-view` 归档并入的增量（2026-10-05，实现 M315–M322）：编辑器命令分发改为按活跃 pane 解析（`isEditorEvent` 泛化为「任一编辑器 pane 的 contentDOM 内」，作用域边界不放宽到 chrome 焦点），并新增 pane 命令族 `pane.split` / `pane.other` / `pane.close`（默认键位 ⌥S / ⌥O / ⌥W）。M627（交互缺陷批次，Alex 2026-10-23 三条报告）并入的增量：`text` 面命令族加入全选 `editor.select-all`，Edit 菜单的预置 Select All 让出 `⌘A` 加速键（新增「⌘A 归文本面」requirement）；标签命令族新增 `⌘⇧,` → `tab.prev` / `⌘⇧.` → `tab.next`（token 是 `Cmd-<` / `Cmd->`，方向为待 Alex 验收确认的假设）；字号步进三条命令的绑定与命令 id 不变，作用面改为「一套字号、编辑器与 harness 面板一起变」（条款住 typography 的「字号步进的运行期口径」）。

## Requirements

### Requirement: 统一键位分发表

全应用的键位绑定 SHALL 收敛为唯一一张 key → command 表（`src/keys.ts` 的 `KEY_BINDINGS`），每条绑定 SHALL
标注作用域与归属命令，并 SHALL 附一句来由说明（表即文档）。作用域取值有**三种**：`global`（任意焦点都生效）、
`editor`（事件目标落在编辑器内容区内才生效，含其中的 widget）与 **`text`（文本面：事件目标落在编辑器内容区内
**或** harness 面板的 composer 输入区内才生效）**。作用域 SHALL 由命令归属**机械派生**，且派生 SHALL 只有一处
实现（默认表的对账、装配期校验、配置覆盖三处共用同一函数）——`text` 面的命令族 SHALL 恰为「在 composer 内同
样成立的文本编辑命令」那一族（Emacs 文本导航族，见 harness 的「composer 的 Emacs 文本导航族」，加上全选
`editor.select-all`——M627：composer 是混排 contenteditable，引擎原生 selectAll 选不到全文，⌘A 必须由本层
按面分派，见 harness 的「composer 的全选」），其余编辑器命令仍派生为 `editor`，其余命令仍派生为 `global`。
`text` 面里另有**一条附加面**（change fix-text-input-select-all-nov26）：`editor.select-all` 的绑定 SHALL 由命令清单
`NATIVE_INPUT_HOST_COMMAND_IDS` 派生一个 `inputHosts` 标记（MUST NOT 在绑定表里手写；清单与绑定表由单测双向
对账），分发器对带该标记的 `text` 绑定 SHALL 在**支持整值选中的**原生输入宿主（文本类 `input` /
`textarea` / contenteditable）内同样命中
——⌘A 是平台级全选动作，落面是「当前聚焦的那个输入面」，与它是不是 CM 面无关。族内其余命令 MUST NOT 因这条
附加面放宽到原生宿主（它们的实现作用于编辑器文档）。附加面不改派生结果：`scopeOfCommand` 仍是三值，
`editor.select-all` 仍派生为 `text`。`text` 作用域的命令实现 SHALL 按事件目标所属的**面**分派
（编辑器内容区内 → 编辑器侧实现；composer 内 → composer 侧实现），分派 SHALL 收口在**一处**装配层包装——
MUST NOT 每条命令各写一份面判定。`editor.select-all` 是同一收口的另一形态：它的落面比两处 CM 面宽（含原生
输入宿主），由装配层的 `selectAllAt` 一处分派（键盘按事件目标、菜单按当前焦点），MUST NOT 在浮层 / 输入框里
各写一份就地分支。`editor` 作用域的命令 MUST NOT 因本增量放宽：焦点在 composer 内时它们照旧
不命中（越界边界不放宽到 composer）。绑定 SHALL 全平台无条件生效（表内不做平台门）：当前运行目标只有 macOS
（Tauri 桌面），跨平台日期未定，无测试覆盖的平台分支只会成为死代码；迁移前的两处平台门因此消失且 SHALL 被
如实记录——⌃N/P/F/B/E 原为 mac-only（`{ mac: "Ctrl-n" }`）现对全部平台生效（⌃N 在部分桌面环境是系统级
「新建」惯例），`Mod-Enter` 迁为 `⌘Enter` 后非 mac 的 Ctrl-Enter 变体不再存在。将来引入跨平台目标时 SHALL
重新引入平台门（给 ⌃ 系绑定加平台维度，或把 ⌃N 一类让回系统惯例）。命令实现 SHALL 按归属留在各自模块
（编辑器侧命令在 `src/editor.ts`，文本面在 composer 内的实现由 harness 面板提供，文档与链接命令在装配层
`src/main.ts`），并 SHALL 由装配处注入分发器。

分发 SHALL 只有一条路径：一个挂在 window 上的 keydown 分发器。MUST NOT 存在并列的键位旁路——编辑器 keymap、
`domEventHandlers`、裸 window 监听各注册一份同一物理组合，是同一组合多处漂移的成因（⌘A/⌃A 曾都当全选、
⌘S/⌃S 曾都当保存）。`text` 作用域**不构成例外的旁路**：同一物理键在编辑器与 composer 两处 SHALL 共用**同一条
绑定**（作用域覆盖两个面、实现在面内分派），MUST NOT 为 composer 另立第二条同 token 绑定。浮层 / 内联编辑 /
设置里的原生输入框同样 MUST NOT 各自就地处理 ⌘A（本地 `case "Cmd-A"` 或 `input.select()` 副本）——它 SHALL 由
本表这一条绑定按输入面统一分派（合同 `docs/specs/text-input-faces.md` 的 T1–T3）；新增原生文本输入面因此
MUST NOT 需要新增分派分支。每条绑定 SHALL 有
归属命令；每条命令 SHALL 要么至少有一条绑定，要么登记在默认不绑键清单里（`src/keys.ts` 的
`KEYLESS_COMMAND_IDS`）——两者皆不占的命令即孤儿命令，SHALL 由装配期校验拦下。这份清单是「默认不绑键」的
**显式出口**，不是判据的放松：清单项 MUST NOT 同时出现在 `KEY_BINDINGS` 里（否则清单在说谎），清单 MUST NOT
含 `COMMAND_IDS` 之外的 id，且「有实现但既不绑键也没登记」的命令 MUST NOT 通过校验——M131 要消灭的正是
「命令实现了但没人绑」那种静默状态，本版把它的反面（有意的默认不绑键）变成要签字的决定。归一化后重复的绑定
SHALL 在装配期直接失败（MUST NOT 让后注册者静默覆盖前者，也 MUST NOT 让缺实现的绑定静默失效）——这条对
`text` 作用域同样成立：作用域是**命令的属性**，不是给同一 token 开第二条绑定的口子。

分发器 SHALL 对已经消费的事件让路（`defaultPrevented` 直接返回且不改 chord 状态），SHALL 在输入法组合期
（`isComposing` 或 keyCode 229）不接管，并 SHALL 在命中绑定时吞掉默认行为——命令本身无事可做时同样吞掉
（例如撤销栈为空时的 ⌘Z），MUST NOT 把按键放回原生 contenteditable 路径。

配置与面板的覆盖面 SHALL 随作用域机械生长：`[keys]` 的覆盖（重绑 / 解绑）对 `text` 面命令与其余命令一视同仁
（作用域按命令派生，重绑后不变），键位查看面板 SHALL 列出生效表里的 `text` 面命令（分组仍是**功能族**这一
呈现层概念，MUST NOT 因新增作用域而改变作用域语义）。

#### Scenario: 表的不变量

- **WHEN** 装配应用（构造分发器并注入命令实现）
- **THEN** 表内无重复绑定、每条绑定都有归属命令与来由、清单里没有孤儿命令（每条命令都有绑定或已在默认不绑键
  清单里登记），装配不抛错；每条绑定的作用域与它的命令归属一致（由同一个派生函数判定）

#### Scenario: 默认不绑键的命令是显式登记

- **WHEN** 对账 `COMMAND_IDS`、`KEY_BINDINGS` 与 `KEYLESS_COMMAND_IDS` 三者
- **THEN** 每条命令恰好满足「有绑定」或「在清单里」之一；清单里没有 `COMMAND_IDS` 之外的 id；清单与绑定表无
  交集（同一命令不会既声明默认不绑键又带着默认绑定）；把这两类对账任一处破坏，校验即失败（判据 MUST NOT
  退化成「只要没崩就算过」）

#### Scenario: editor 作用域不越界

- **WHEN** 焦点不在编辑器内（例如焦点在页面其它区域、或 harness 面板的 composer 输入区内）时按下 `editor`
  作用域的键（如 ⌥G）
- **THEN** 编辑器状态（选区与文档）保持不变，该按键不由本层接管

#### Scenario: text 作用域在两个文本面上各归其位

- **WHEN** 光标在编辑器里按 ⌃A，随后把焦点移进 harness composer 再按 ⌃A
- **THEN** 第一次落点是编辑器当前行的行首（编辑器行为与本增量之前逐条一致）；第二次落点是 composer 内当前
  逻辑行的行首，**编辑器状态同时保持不变**（面内分派互不串台）

#### Scenario: 同一 token 不因作用域而变成两条绑定

- **WHEN** 对账 `KEY_BINDINGS` 里归一到同一序列的绑定（前缀拼写、大小写、Shift 隐含符都归一后）
- **THEN** 每条 token 仍只有一条绑定；给 `text` 面命令另加一条同 token 的 composer 绑定会被装配期以「重复
  绑定」拦下（MUST NOT 静默保留其一）

#### Scenario: ⌘A 在原生输入宿主上由同一分派接管

- **WHEN** 焦点在浮层筛选框 / 文件树内联编辑框 / 设置文本框等原生输入宿主内按下 ⌘A，随后把焦点移回编辑器再按 ⌘A
- **THEN** 第一次选中该输入宿主的全部输入内容（`defaultPrevented` 为真，编辑器文档与选区不变）；第二次选中整篇
  文档；两处都不存在第二份就地实现（静态对账：除两个只读全屏遮罩外，源码里没有本地 `Cmd-A` 处理）

#### Scenario: global 作用域不受焦点影响

- **WHEN** 焦点不在编辑器内时按下 ⌘S
- **THEN** 保存照常按保存链路执行（作用域为 global 的绑定与焦点无关）

#### Scenario: widget 焦点委托同一命令层

- **WHEN** 焦点落在编辑器内的 widget（表格滚动容器）上时按下 editor 作用域的键（如 ⌃A）
- **THEN** 命令经同一分发器执行、作用于 CM 的当前选区；widget 自己的焦点作用域键（Escape / Home / End /
  左右方向键）同样经统一键位表分发——`Escape` / `Home` / `End` 以 `when` 条件限定在 widget 焦点时命中，
  `←` / `→` 自 M795 起绑在水平移动命令上、容器滚动作为该命令的焦点分支（一条 token 一条绑定；
  可观察行为不变：容器持焦时滚动、文本里移光标）

### Requirement: ⌘ 与 ⌃ 分离

键位 token SHALL 逐修饰键记录（Cmd / Ctrl / Alt / Shift），MUST NOT 把 ⌘（metaKey）与 ⌃（ctrlKey）合并为同一修饰。⌘ 系绑定 SHALL 遵循 macOS 惯例，⌃ 系 SHALL 遵循 Emacs 惯例。归一化 SHALL 与运行期事件同源：表内写法与事件 token 走同一归一化函数，修饰前缀顺序与大小写无关。两类字符陷阱 SHALL 有明确口径：US 布局上需 Shift 才能打出的符号（如 `_`）按「Shift 已隐含在字符里」归一（⌃_ 在 mac 键盘上物理是 ⌃⇧-，表内写 `Ctrl-_` 即可匹配）；含 Alt 的组合 SHALL 按物理键（`KeyboardEvent.code`）判定——macOS 的 Alt 层会替换字符（⌥⇧- 给的是 `—`、⌥a 给的是 `å`），`e.key` 判别不了用户按的键，⌃⌥_ 这类别名因此以物理键名入表（`Ctrl-Alt-Minus`）。纯修饰键 SHALL NOT 参与键位判定。

绑定裁决：`⌘A` = 全选（D2；M627 起在**编辑器与 harness composer 两个文本面**都成立，作用域 `text`——见统一的键位分发表的 `text` 面命令族）；`⌃A` = 行首（D2，Emacs `C-a`，与 ⌃E 行尾对称）；`⌘S` = 保存唯一键（D3）；`⌃S` SHALL 解绑（预留给 isearch），MUST NOT 触发保存。

#### Scenario: ⌃A 到行首、⌘A 全选

- **WHEN** 光标停在某正文行中段，按下 ⌃A
- **THEN** 光标折叠到该行行首（不形成选区、不全选）；随后按下 ⌘A 才选中整篇文档

#### Scenario: ⌘S 与 ⌃S

- **WHEN** 文档 dirty 时按下 ⌃S，再按下 ⌘S
- **THEN** ⌃S 不产生任何写入、dirty 不变、无保存反馈；⌘S 走保存链路落盘并清除 dirty

### Requirement: 编辑器光标命令的硬化底座

所有光标移动命令 SHALL 建在既有 widget 硬化原语上：caret 与滚动按可见侧取 assoc、`scrollIntoView` 传 SelectionRange 而非裸位置、坐标测量退化时回退、跨块级原子 widget 时钳制落点。MUST NOT 换用 CM stock 光标命令，也 MUST NOT 把按键留给原生 contenteditable 路径（M103 垂直移动、M110/M111 水平移动、M113/M118 表格与公式边界的缺陷族同根因）。键位来源变更（从 CM keymap 迁入统一表）MUST NOT 改变既有移动语义。

水平移动 SHALL 把**隐藏的 inline replace 源码区间**（列表 marker 与续行缩进，见
`docs/specs/editor-caret.md` 的 C6 与 `docs/specs/lists.md` 的 L5）当作**一个原子步**：落点 MUST NOT 停在
区间内部（那里没有可见字形，原生路径上还会停在 CM 给不可编辑 widget 插的 `cm-widgetBuffer` 上），
MUST 钳到移动方向一侧的可见边界（前进 → 区间右端 = 正文起点，后退 → 区间左端 = 可见行首）。区间是否
隐藏以渲染层的同一份判定为准（`src/preview/lists.ts` 的 `listLineRender`），MUST NOT 在键位层另判一遍。

行首命令 SHALL 与行尾命令对称：同取文本行边界（硬边界，段落语义，不受软换行截断），落点紧贴隐藏 replace（表格管道符、块级公式边界）时按可见侧测量，避免揭示滚动把整窗内容拉偏。两个方向共用同一个**落点硬化判据**（见下一条 requirement 的「可停靠」）：落点必须是 caret 有位置的地方。两者的**边界单位**在 grid 表格 row 内不同——⌃E 的边界单位是当前 cell（cell 是表格里的编辑原子单位，与 ⌃D/⌃H/⌃K/⌃T 的「不跨隐藏管道符」纪律同源），⌃A 仍是文本行边界（行的可见行首即首 cell 内容起点，本身就可停靠，无需改口径）。cell 作为编辑原子单位的口径同样约束**扩选**（change propose-table-selection-shape-dec09）：扩选的 head 一旦越过当前 cell 的内容边缘进入同表另一 cell，选区形状即为 cell 矩形（「shift-extend 扩选」与 editor-live-preview 的「选区形状：线性范围与 cell 矩形」），编辑按整格内容执行，MUST NOT 当作一段跨隐藏管道符的源码区间来删改。形状含 cell 矩形时，非扩选的移动键先把选区折叠到 head 所在 cell：`→` / `⌃F` 折叠到该 cell 内容右缘的可停靠位（无可停靠位时按「表格 cell 内的行尾落点与「可停靠」判据」回退），`←` / `⌃B` 折叠到该 cell 内容起点；`⌃E` / `⌃A` / `⌃N` / `⌃P` / `↑` / `↓` 从该 cell 内容起点出发按各自既有语义移动（裸 `⌥F` / `⌥B` 不在此列：按「shift-extend 扩选」的已知限制，它们归一到按词扩选的 token，是扩选键）——落点 MUST NOT 停在隐藏管道符旁的不可停靠位（M168 现场同族）。

#### Scenario: 既有 6 键行为不变

- **WHEN** 在表格围绕的文档中用 ⌃N/⌃P/⌃F/⌃B/⌃E 与 ArrowUp/ArrowDown 移动光标
- **THEN** 落点、跨表格路由、列位保持与滚动揭示与迁移前逐场景一致（既有视觉场景全绿、零基线更新）。M168 对 grid 表格 cell 内 ⌃E 落点的修订（见下一条 requirement）是这条「不变」之外的显式契约变更，其余键与本场景逐条照旧

#### Scenario: ⌃A 落点在隐藏内容邻接位

- **WHEN** 光标在 grid 表格行内，按下 ⌃A
- **THEN** 光标落在该表格行的可见行首（行内第一个可测量位置：隐藏管道符零宽，视觉位置即首 cell 起点），坐标不退化且不出现整窗内容下挫。M168 后此口径不变：行的可见行首本身可停靠，不需要并入 ⌃E 的 cell 级边界单位

### Requirement: 表格 cell 内的行尾落点与「可停靠」判据

**可停靠（dockable）**：位置 `p` 可停靠当且仅当 `coordsAtPos(p, 1)` 既非 null 也非全零 rect。取前侧（+1）不是随意选择：光标回读后 `assoc` 归 0，caret 的绘制与后续测量都按 `assoc || 1` 取侧，因此**前侧可测**才等于「这里画得出光标」。隐藏 replace（表格管道符、标题尾部标记）在 DOM 里是 `display:none` 元素，其左缘位置的 DOM 选区解析退化为行元素级位置，浏览器随后把 caret 画到下一条被绘制的行上——**M168 报告的缺陷现场**：⌃E 落在这里时「光标进入下面一行的 cell」（真实桌面实测：原生 caret 矩形 0×0，落到下一 row 的 cell 上）。M118 修的是同一族缺陷的另一半：当时的回退判据看的是**后侧**（`assoc -1`），而 caret 画在前侧，隐藏管道符边界因此被判成「可停靠」、落点停在无 caret 的边界位上，缺陷漏了下来。

**⌃E 在 grid 表格 row 内的落点**：SHALL 是**当前 cell 内容区**（表格模型给出的 slot，去掉尾部对齐空白）内**最右的可停靠位置**；按字素簇回退（不拆代理对与组合序列），回退下界是该 cell 内容的左缘。MUST NOT 越过隐藏管道符落到同 row 的其它 cell，MUST NOT 落到相邻 row（起点落在 cell 右边界位、按下方 M185 归属口径顺延到下一 cell 的情形除外——那种起点的可见 caret 本就在下一 cell）。不是整个表格行的行尾（那是末 cell），也不是文本行行尾（那里是隐藏管道符边界）。

**⌃E 的 cell 归属（M185）**：落点所属的「当前 cell」SHALL 按 caret 的**可见位置**判定。cell 内容区包含 caret 时归属该 cell；caret 停在 cell 右边界位（slot 的 `to`，即紧随其后的隐藏管道符左缘）且**已越过本 cell 内容右缘**（本 cell 有尾部对齐空白）时，SHALL 归属同一 row 的**下一 cell**——该边界位的原生 caret 矩形退化为 0×0（M185 chromium 实测：`coordsAtPos(pos, ±1)` 两侧都退化、DOM 选区矩形 0×0），浏览器把它画在管道符之后第一个被绘制的内容上，即下一 cell 内容的左缘，用户看到的光标在下一 cell 里。**不变量**：⌃E MUST NOT 因归属判定把光标跨 cell 往回送——停在 cell i 右边界位时，本 cell 的内容右缘在起点**之前**（已越过它），按本 cell 解析会先倒退一格再跨回 cell i（M185 缺陷现场：⌃E→⌃F→⌃E 的第二次 ⌃E「回到刚才那个 cell 的尾部」）。以下三种形态 SHALL NOT 顺延，各自保持本条款既有的落点口径（落点仍是归属 cell 内容内的最右可停靠位）：① 本 cell 内容紧贴管道符（无尾部对齐空白，右边界位本身就是内容右缘）；② 下一 cell 无内容（空 cell / 短行补空列——它的内容右缘不存在，唯一候选位不可停靠，顺延会把落点送进 M168 的缺陷现场）；③ 本 cell 是 row 的末 cell（右侧是尾管道 / 行尾，跨 row 归属被上一条 MUST NOT 禁止）。

**已知边界（如实记录，缺陷在案）**：cell 内容紧贴管道符（`|alpha|tax|` 这类无对齐空白的表）时，cell 内容右缘本身即管道符左缘、不可停靠，而它左侧没有可跳过的对齐空白——此时落点是该 cell 内容内最右的可停靠位，即内容右缘**左侧一个字素簇**的位置。**操作后果要说清**：这一形态下 ⌃E 后的插入点不在内容右缘，接着打字会落在末字素之前（用户可以看见，可撤销）；换来的是 caret 在该形态下也有位置（不再被画到下一 row 的 cell 上）。表格行里带对齐空白的形态在用户 vault 实测占 3445/3825，紧贴形态 380/3825。根因是隐藏管道符用 `display:none` 承载（整个「隐藏 replace 邻接位测量退化」缺陷族的共同结构，M110/M111/M113/M118/M132 同源），修它要动装饰层 DOM 结构，不在本条款范围内。

#### Scenario: cell 内 ⌃E 落在当前 cell 的内容右缘

- **WHEN** 光标停在 grid 表格某一行的非末尾 cell 内（该 cell 内容两侧有对齐空白），按下 ⌃E
- **THEN** 光标落在该 cell 内容的右缘位置（去掉尾部对齐空白后的末端），MUST NOT 跳到同 row 的末 cell、MUST NOT 落到相邻 row；原生 caret 有可视位置（矩形高度非 0），且落在出发的那个 cell 内

#### Scenario: cell 内 ⌃E→⌃F→⌃E 的第二次 ⌃E 留在下一个 cell

- **WHEN** 光标在 grid 表格某 cell 内（该 cell 有尾部对齐空白，右侧还有内容非空的 cell）：按 ⌃E 落在该 cell 内容右缘，再按 ⌃F（落点是紧随其后的隐藏管道符左缘，即该 cell 的右边界位），再按 ⌃E
- **THEN** 第二次 ⌃E 的落点是**下一个 cell** 内容区内的最右可停靠位（该 cell 内容右缘，或紧贴管道符形态下的次右可停靠位）；MUST NOT 回到前一个 cell 的尾部；落点归属下一个 cell（原生 caret 矩形高度非 0，可停靠）

#### Scenario: 边界位归属不回退：空 cell / 短行补空列 / 末 cell 三种形态

- **WHEN** 对 下一 cell 为空 cell × 下一 cell 为零宽补空列 × 本 cell 为 row 末 cell 三种形态，各自把光标停在 cell 右边界位后按 ⌃E
- **THEN** 光标不跨回上一个 cell、不落到相邻 row：落点回到**本 cell** 内容右缘（末 cell 形态下光标从边界位退回一个位置，仍是本 cell 内容区内可停靠的右缘），文档逐字节不变

#### Scenario: ⌃E 取 cell 内最右可停靠位，重复按不漂移

- **WHEN** 在 cell 内按下 ⌃E，再按一次
- **THEN** 第一次落点到该 cell 内容右缘之间不存在可停靠位置（即已取最右）；第二次落点与第一次相同

#### Scenario: 表格形态矩阵下的 ⌃E 落点

- **WHEN** 对 列数 × 是否有对齐空白 × 是否有收尾管道符 × 是否短行补空列 的形态矩阵逐格按 ⌃E
- **THEN** 每一形态都满足：仍在该行、落点在该 cell 内容区内、caret 有可视位置且归属该 cell、重复按不漂移；各形态下 `EditorState.doc` 逐字节不变

### Requirement: 撤销与重做

编辑器 SHALL 提供撤销与重做能力，撤销栈由 CM 的 history 扩展持有（线性双栈 `done` / `undone`，暂不提供 Emacs 链式 undo）。绑定：`⌘Z` = 撤销、`⌘⇧Z` = 重做、`⌃/` = 撤销（Emacs 规范绑定）、`⌃_` = 撤销（Emacs 别名）、`⌃⌥_` = 重做（Emacs 系别名）。同一命令 SHALL 既是键盘路径也是菜单路径的落点。

文档装载事务（打开文件、外部重载、vault 复位产生的整篇替换）SHALL NOT 进入撤销史，且 SHALL 使被替换掉的旧撤销事件失效——撤销 MUST NOT 跨文档把上一个文档的内容搬进当前文档。撤销 / 重做产生的文档变化 SHALL 与保存链路保持一致：dirty SHALL 仍以「当前文本与已保存基线比较」判定，因此撤销回到已保存内容时 dirty SHALL 收窄为 false；撤销 / 重做 SHALL 照常参与 dirty 守卫与崩溃备份的 debounce——撤销回到已保存基线时，该路径的崩溃备份同时作废（备份随 dirty 生命周期，见 `fs-io` 的「崩溃备份与恢复入口」）。本 change 之前这里的约束对象还包含自动保存的 debounce 参与，该参与随自动保存整条移除。

撤销 / 重做命令 SHALL 跳过「应用后不改变文档」的历史条目：栈顶条目的改动为空 ChangeSet 时（WKWebView 拼音提交在 `deleteCompositionText` 之后把组合事件变空产生的空事件即此类），命令 SHALL 继续弹下一条，直到找到真正改变文档的条目或栈耗尽。每次 ⌘Z / ⌘⇧Z SHALL 要么产生可见的文档变化、要么无事发生（无可撤的真实改动），MUST NOT 出现「按了但文档不变」的空步；撤销栈里可以残留空条目，合同只按可观察行为写、不写栈深度。纯选区条目（事件不带文档改动）SHALL NOT 作为可撤销步骤：CM 的常规 undo 对这类条目返回 false，与原生 macOS 编辑器「选区变化不进撤销栈」一致，本命令沿用。该规则 SHALL 同时作用于 md 与 code 两种模式（二者共享同一个 history 扩展）。

#### Scenario: 撤销回到已保存内容

- **WHEN** 打开一个已保存文件，输入若干字符使文档 dirty，然后按下 ⌘Z
- **THEN** 文档回到打开时的内容，dirty 收窄为 false（masthead 未保存标记与后端 dirty 镜像一并复位）；若该路径此前已留下崩溃备份，该备份同时被清除（下次启动不再出现恢复提示）

#### Scenario: Emacs 别名与重做

- **WHEN** 输入后依次按下 ⌃/（撤销）、⌃⌥_（重做）
- **THEN** 文档先回到输入前，再恢复到输入后；⌃_ 与 ⌘⇧Z 同样分别产生撤销与重做

#### Scenario: 撤销不跨文档

- **WHEN** 在文件 A 中编辑并保存后切换到文件 B，然后按下 ⌘Z（或 ⌘⇧Z）
- **THEN** 文件 B 的内容保持不变，不出现文件 A 的内容被"撤"进 B 的情况

#### Scenario: 只读模式下撤销无事发生

- **WHEN** 当前文档以只读 code 模式打开（M130 方向 A）时按下 ⌘Z
- **THEN** 文档内容不变（只读保证不因撤销能力而放宽）

#### Scenario: 拼音提交后的空撤销步被跳过

- **WHEN** 在普通段落先键入 `abc`，再用中文输入法（拼音）组合输入并提交 `是`，然后连续按两次 ⌘Z
- **THEN** 第一次 ⌘Z 回到 `abc`（删掉 `是`），第二次 ⌘Z 回到键入前；两次之间 MUST NOT 出现「⌘Z 但文档不变」的空步

#### Scenario: 取消后撤销与重做都不空步

- **WHEN** 组合输入 `s`、`h`、`i` 后按 Esc 取消（未提交），随后依次按 ⌘Z、⌘⇧Z
- **THEN** ⌘Z 撤销的是组合前的那一步用户编辑（文档可见变化），⌘⇧Z 恢复它（文档可见变化）；两者都 MUST NOT 是「文档不变」的空步

#### Scenario: md 与 code 两种模式统一

- **WHEN** 在 md 模式与可编辑 code 模式（dotfile / JSONC）各自产生一个空撤销步（IME 组合提交）后按 ⌘Z
- **THEN** 两种模式都跳过空步、一次 ⌘Z 回到组合前（撤销分组与渲染模式无关）

### Requirement: 菜单与命令层一致

macOS 原生菜单 MUST NOT 提供第二套撤销：Edit 子菜单 MUST NOT 保留直连原生 responder chain 撤销栈的预置 Undo/Redo 项（Lumir 的文档由编辑器内核持有，撤销栈只有一份）。菜单的撤销 / 重做入口 SHALL 经事件交回前端同一命令层执行，MUST NOT 自带 accelerator——⌘Z / ⌘⇧Z SHALL 留给 webview 的 keydown 路径由统一键位层接管，使键盘与菜单两条路进同一个命令实现。

全选项同理（M627）：Edit 子菜单的预置 Select All SHALL 让出加速键，`⌘A` 由统一键位层按
`text` 作用域分发——条款见下方「⌘A 归文本面」requirement（单一居所，此处只留指针）。

菜单改造 SHALL 对 tauri 默认菜单结构做校验：结构假设不成立时 SHALL 保持默认菜单不改动并留下可诊断的告警，MUST NOT 静默产生半改造的菜单（例如改了撤销项却丢掉退出守卫）。

#### Scenario: 菜单不占 ⌘Z

- **WHEN** 应用启动完成（macOS）
- **THEN** Edit 子菜单的撤销 / 重做项为自定义项且不带 accelerator；⌘Z / ⌘⇧Z 由统一键位层处理，菜单点击经事件通道落到同一命令实现

#### Scenario: 结构假设不成立时的降级

- **WHEN** tauri 升级改动了默认菜单结构（app 子菜单、Edit 子菜单或预置项文案不匹配）
- **THEN** 对应改造整体跳过、保留默认菜单，并输出告警；退出守卫与撤销项之间不出现互相覆盖

### Requirement: Emacs 编辑键（档 1 与档 2）

编辑器 SHALL 提供下列 Emacs 编辑命令，且全部经统一键位表（M131 的 `KEY_BINDINGS` + 分发器）分发：`⌃V` / `⌥V` 视口翻屏、`⌃L` 居中（recenter）、`⌃D` 前删、`⌃H` 后删、`⌃T` 转置、`⌥D` 前删词、`⌥⌫` 后删词、`⌃K` kill 行、`⌃Y` yank、`⌃G` keyboard-quit。MUST NOT 换用 CM stock 命令，MUST NOT 把这些键留给原生 contenteditable 路径（M103/M110/M111/M113/M118 缺陷族同根因：原生 caret 与滚动在 widget / 隐藏 replace 边界上不可控）。

命令 SHALL 建在既有硬化原语上：落点按可见侧取 assoc、`scrollIntoView` 传 SelectionRange 而非裸位置、坐标测量退化时回退可见侧、跨块级原子 widget 时钳制落点。命令 MUST NOT 把揭示滚动做成整窗内容偏移（隐藏 replace 邻接位的退化测量是同一缺陷族的机制）。

编辑命令在只读模式（非 md 打开的文件为只读 code，M130 方向 A）SHALL 一律不动文档，MUST NOT 因新增编辑能力而放宽只读保证。

删除 / 转置命令 SHALL 以字素簇为步长（不拆开代理对与组合序列）。`⌃K` SHALL 遵循 Emacs C-k 的两段语义：光标在行内时 kill 到行尾；光标已在行尾时 kill 掉换行（两行合并）。`⌃D` / `⌃H` / `⌥D` / `⌥⌫` SHALL 在有选区时删除整个选区；选区按形状计（editor-live-preview「选区形状：线性范围与 cell 矩形」）——形状含 cell 矩形时清空被覆盖 cell 的内容、不删管道符（见「表格 cell 的删除边界」），线性形状按（归一后的）线性选区源码删除（端点在表格行边缘时 `state.selection` 已归一为钳进 cell 的区间，见同一 requirement）。`⌃T` SHALL 转置光标两侧字素并把光标移到两者之后；光标在行尾时 SHALL 转置前两个字素且光标原地。`⌃G` SHALL 撤下进行中的选择（折叠为光标，点不回退；cell 矩形同样折叠为 head 处的光标），MUST NOT 改动文档。`⌃V` / `⌥V` SHALL 只滚动视口（翻一屏减去两行）且不移动光标。`⌃L` SHALL 把光标行滚到视口居中（本版不做 Emacs 的居中 / 页首 / 页尾三段循环）。

#### Scenario: 字符删除与转置

- **WHEN** 光标停在 `abcdef` 的 `b` 与 `c` 之间，依次按下 `⌃D`、`⌃H`
- **THEN** 文档先变为 `abdef`（删掉 `c`）、再变为 `adef`（删掉光标前的 `b`）；随后选中一段再按 `⌃D`，该选区被删除

#### Scenario: 词删除

- **WHEN** 光标停在 `alpha beta gamma end` 的 `beta` 中间按下 `⌥D`，再在空格处按下 `⌥D`，再在 `gamma` 前按下 `⌥⌫`
- **THEN** 依次得到 `alpha be gamma end`（杀到词尾）、`alpha gamma end`（跳过非词字符并杀掉下一个词）、`gamma end`（杀回词首）

#### Scenario: 转置

- **WHEN** 光标停在 `abcd` 的 `b` 与 `c` 之间按下 `⌃T`，随后把光标移到行尾再按 `⌃T`
- **THEN** 文档先变为 `acbd` 且光标落在 `c` 之后（位置 3），再变为 `acdb` 且光标停在行尾

#### Scenario: 翻屏与 recenter

- **WHEN** 在长文档中按下 `⌃V`（再按 `⌥V`），或在光标行不在视口中央时按下 `⌃L`
- **THEN** `⌃V` / `⌥V` 只把视口前后翻一屏且光标位置不变；`⌃L` 把光标行滚到视口中部附近（`scrollIntoView` 的 `y:"center"` 口径，与 wikilink 锚点跳转同款）

#### Scenario: 只读模式下的编辑键

- **WHEN** 以只读 code 模式（非 md 文件）打开文档，按下 `⌃D` / `⌃H` / `⌃K` / `⌃Y` / `⌃T` / `⌥D` / `⌥⌫`
- **THEN** 文档内容与之前逐字节相同（只读保证不因编辑键而放宽）

### Requirement: kill 与 yank（单槽）

编辑器 SHALL 维护**单一** kill 槽：连续同向 kill 相接（上一次 kill 结束后的光标位置就是本次 kill 的起点）时 SHALL 合并进同一槽（Emacs 的连续 kill 合并口径，`⌃K ⌃K` 先杀行内容再杀换行即一次合并），否则 SHALL 覆盖该槽。`⌃Y` SHALL 把槽内容插入光标处（有选区时替换（归一后的）线性选区；选区形状含 cell 矩形时按粘贴口径写入，见 editor-live-preview「cell 矩形选区上的编辑」）并把光标落在插入内容之后；槽为空时 SHALL 什么都不做。本版 MUST NOT 提供多槽 kill ring。

#### Scenario: 连续 kill 合并后 yank 还原

- **WHEN** 在 `one\ntwo\nthree` 的行首依次按下 `⌃K`、`⌃K`、`⌃Y`
- **THEN** 前两次 kill 把 `one` 与随后的换行合并进同一槽（文档变为 `two\nthree`），`⌃Y` 插回 `one\n`，文档恢复原状且光标落在插入内容之后

#### Scenario: 后向连续 kill 同样合并

- **WHEN** 在 `alpha beta gamma end` 的 `gamma` 之后依次按下 `⌥⌫`、`⌥⌫`、`⌃Y`
- **THEN** 两次后向 kill 合并进同一槽（后杀的词在前、先杀的词在后），`⌃Y` 一次插回即恢复原文档——后向的相接端是本次 kill 的右端（= 上次 kill 后的光标位置），相接判定 MUST NOT 只对前向成立

#### Scenario: 在文档末尾 yank 长槽内容

- **WHEN** 槽内容比光标之后的剩余文档更长（例如先 `⌃K` 杀掉一整行、撤销回原状、再把光标移到文档末尾按下 `⌃Y`）
- **THEN** 槽内容完整插入（文档长度增加槽内容长度），光标落在插入内容之后；MUST NOT 因插入目标位置越出**当前**文档长度而静默失败（实现不得在插入前的文档上测量插入后的光标坐标）

### Requirement: 表格 cell 的删除边界

删除 / 转置 / kill 命令 SHALL 把删除起点与步长钳制在光标所在 grid 表格 cell 的可见内容区间内，MUST NOT 删除隐藏管道符——隐藏管道符是零宽 replace 且承担表格结构，跨过去删除即破坏表格（M129 survey 实证：表格随即降级为原始 Markdown 呈现）。非矩形 / 降级表按原始 Markdown 渲染（管道符可见），不参与钳制。

光标落在表格行内但不在 cell 内容区（管道符区：cell 间隙、行首尾）时，命令 SHALL 不动文档（前进方向可钳到最近的 cell 内容起点，但 MUST NOT 越过管道符）。

**cell 矩形上的删除命令**（change propose-table-selection-shape-dec09）：选区形状含 cell 矩形（或跨表格边界的整行吸附）时，`⌃D` / `⌃H` / `⌃K` / `⌥D` / `⌥⌫` SHALL 与 Backspace / Delete 同一结果——清空被覆盖 cell 的内容区间（editor-live-preview「cell 矩形选区上的编辑」），MUST NOT 删除任何管道符、对齐空白或分隔行；是否写入 kill 槽沿用这些命令在线性非空选区上的既有行为，写入时槽内容取该形状的复制口径序列化。`⌃T` 在 cell 矩形上 SHALL 不动文档。一次命令 = 一个撤销步；只读会话不动文档。

#### Scenario: cell 内 kill 到 cell 尾

- **WHEN** 光标在 grid 表格某 cell 内容中按下 `⌃K`
- **THEN** 只 kill 到该 cell 的可见内容右缘，行内管道符一个不少，表格仍以 grid 呈现

#### Scenario: cell 边界不删管道符

- **WHEN** 光标停在末 cell 内容右缘（其后即隐藏管道符）按下 `⌃D` 或 `⌃K`；或光标停在行首管道符与首个 cell 之间按下 `⌃H`
- **THEN** 文档逐字节不变；在 cell 内部按 `⌃H` 只可能吃掉 cell 内的对齐空白，MUST NOT 删除行首管道符

#### Scenario: cell 矩形上的删除命令只清空内容

- **WHEN** 在 `| a | b |\n| --- | --- |\n| c | d |\n` 里选中 `c`、`d` 两格，分别按 `⌃D`、`⌃H`、`⌃K`、`⌥D`、`⌥⌫`（每次之前撤销回原文），再按一次 `⌃T`
- **THEN** 前五次都得到 `| a | b |\n| --- | --- |\n|  |  |\n`，表格仍是两列 grid、两格仍整格着色，一次 undo 即还原；`⌃T` 不改文档

### Requirement: shift-extend 扩选

编辑器 SHALL 提供保持 anchor、只移动 head 的扩选命令：`⌃⇧F` / `⌃⇧B`（字符）、`⌃⇧N` / `⌃⇧P`（逐行）、`⌃⇧A` / `⌃⇧E`（行首 / 行尾）、`⌥⇧F` / `⌥⇧B`（词）。除 `⌃⇧N` / `⌃⇧P` 的竖向步长由下文另行规定外，落点 SHALL 复用对应移动命令的硬化落点（数学原子跨入钳制、跨块级原子 widget 钳制、表格行路由与 cell 吸附、隐藏 replace 退化回退），MUST NOT 为这些硬化面另写一套并行判定（原子块钳制、表格路由与吸附、隐藏 replace 回退 MUST 复用既有实现）。扩选 SHALL 揭示滚动（`scrollIntoView` 传 SelectionRange）。本版 MUST NOT 引入 mark mode：选区仍只有 anchor / head 两端。

`⌃⇧N` / `⌃⇧P` 的步长单位 SHALL 是源文档逻辑行（硬换行分隔），软折行产生的屏行 MUST NOT 成为停靠点；普通 `⌃N` / `⌃P` 与 `↑` / `↓` 继续逐视觉行，MUST NOT 随本 change 改判。普通文本与列表行上，head MUST 落在逻辑行边界、MUST NOT 落在软折行的中间停靠位；从逻辑行边界起，每按一次 SHALL 恰好把一个完整逻辑行纳入 / 移出选区（anchor 所在行同样按 anchor 到 head 的普通字符区间计算，不越过 anchor 补齐；anchor 停在行尾向下 / 行首向上时，本次纳入的是相邻行而不是 anchor 行），从行中起点起第一次按键先补齐 head 一侧的本行剩余部分、此后每次一个完整逻辑行。向下：head 之后仍有未选内容时本次先补齐 head 所在行（选区扩到本行行尾，head 落到本行之后的逻辑行行首；本行是文档末行时落到本行行尾），否则纳入下一逻辑行（head 落到再下一逻辑行行首；新纳入行是文档末行时落到其行尾）。向上：head 之前仍有未选内容时本次先补齐 head 所在行（head 落到本行行首），否则纳入上一逻辑行（head 落到该行行首）。反向按键逐行收缩，MUST NOT 要求回到行中起点。文档首 / 末行没有可纳入的相邻逻辑行时沿用既有边界回落（首行向上到行首、末行向下到行尾），MUST NOT 越出文档。

grid 表格行与跨块级 replace widget 是两条显式例外：表格行不采用行边界落点，仍按 `⌃N` 的表格行路由与 cell 吸附逐行推进（表格行不参与列表缩进行集），两端分属同表不同 cell 时选区形状即为 cell 矩形（每步一行、列不变；离开表格那一步起按跨表格边界选区处置）；跨块级 replace widget 时仍钳到行进方向上最近的可见源码行、揭示该块、MUST NOT 停在渲染态块边界、MUST NOT 一次跨过整块。隐藏 replace 邻接位的展示侧 assoc、坐标退化回退与 `scrollIntoView` 传 SelectionRange 的口径不变；列表项的隐藏 marker / 续行缩进位于行首时，落点仍是该逻辑行行首，展示侧 assoc 按可见侧判定，MUST NOT 为规避坐标退化把落点推进目标行内——普通行一旦推进目标行内，该行就会进入 TAB 行集。

线性形状的选区呈现 SHALL 只由 `drawSelection()` 按 `EditorState.selection` 绘制：band SHALL 逐字符等于 state 选区，MUST NOT 扩到整行、MUST NOT 在选区外出现底色、MUST NOT 由扩选命令补画。含 cell 矩形或整行吸附的形状按 editor-live-preview「选区形状：线性范围与 cell 矩形」的绘制合同呈现（表格行上整格着色、不画线性 band），着色同样只由形状驱动的绘制层产出，MUST NOT 由扩选命令补画（change propose-table-selection-shape-dec09）。被选区完整覆盖的逻辑行（含其全部软折行）SHALL 整行上色，MUST NOT 只覆盖首屏行；anchor 所在行按 anchor 到 head 的普通字符区间只覆盖这一段，MUST NOT 为「对齐 TAB」而越过 anchor 补齐整行。

从逻辑行**行首**起按 k 次（方向任意，文档首 / 末行无相邻行时除外），选区 SHALL 恰好覆盖 k 个完整逻辑行；列表行缩进的操作行集从 state 选区按既有 `touchedLines` 规则导出，SHALL 恰好等于这 k 行——其中可写的列表行按既有行模型各缩进一次（代码块 / 表格 / 非列表行不写），软折行只计一行，MUST NOT 多取或少取一行；一次撤销 SHALL 还原。从行尾 / 行中起点起，anchor 所在行仍按既有 `touchedLines` 规则计入行集，其 band 只覆盖 anchor 到 head 的一段——这是既有选区与行模型口径，本 change MUST NOT 通过扩 band 或改行集来「对齐」。

**grid 表格里的水平扩选**（change propose-table-selection-shape-dec09）：head 在 grid 表格 cell 内时，`⌃⇧F` / `⌃⇧B` SHALL 在本 cell 内容区内逐字素推进；head 已在本 cell 内容边缘（或已在边缘之外的对齐空白里）、再按一次时 SHALL 一步越过对齐空白与隐藏管道符，落到相邻 cell 内容的近端（前进 → 下一 cell 内容起点，后退 → 上一 cell 内容末端），选区形状随之成为 cell 矩形；矩形形状下每按一次 head 移一个 cell，行首 / 行末 cell 再按不动，MUST NOT 折到相邻行。`⌃⇧A` / `⌃⇧E` 在矩形形状下把 head 移到所在行的首 / 末 cell；`⌥⇧F` / `⌥⇧B` 在 cell 内按词推进（不跨管道符），head 已在 cell 内容边缘时与 `⌃⇧F` / `⌃⇧B` 同一越界规则，在矩形形状下与 `⌃⇧F` / `⌃⇧B` 同步长。线性形状下 head 的落点 SHALL 是可停靠位（「表格 cell 内的行尾落点与「可停靠」判据」）；矩形形状下 head 只标识所在 cell（紧贴管道符的表里相邻 cell 的内容起点本身就是管道符旁的零宽位），选中呈现与揭示滚动 MUST 取被覆盖 cell 的盒子、MUST NOT 取 head 的坐标——端点在隐藏管道符两侧时按文本行测量的选中带与坐标会退化，是 2026-12-09 整窗涂色现场的机理。

**从对齐空白起步的扩选**（2026-12-10 真机现场：引用里的表 `> | qc | qd |`，`⌃A` 落在首格内容起点之前的对齐空白，`⇧→` ×3 只扩到 `qc` 末尾、键入 `Q` 吃掉对齐空格得 `> |Q | qd |`）：折叠光标停在 cell 的对齐空白里（例如 `⌃A` 的落点是行的可见行首、即首格内容起点之前的对齐空白）时，第一次水平扩选 SHALL 先把起点归到这一格内容的近端——向前扩选归到内容起点，向后扩选归到内容末端——再按本条的步长推进；对齐空白 MUST NOT 单独成为一步扩选的落点，也 MUST NOT 被这次扩选选进选区（它不是用户看得见的内容，ADR 0009 Decision 8 的「按看到的意图」）。空 cell 与已在内容边缘的落点不受影响。

**`⇧` 方向键进统一键位表**：`Shift-ArrowLeft` / `Shift-ArrowRight` / `Shift-ArrowUp` / `Shift-ArrowDown` SHALL 各有一条绑定，分别归四条**新命令** `editor.table-extend-backward` / `editor.table-extend-forward` / `editor.table-extend-up` / `editor.table-extend-down`；它们在表格里的落点与 `⌃⇧B` / `⌃⇧F` / `⌃⇧P` / `⌃⇧N` 逐值相同（同一份实现）。为什么是新命令而不是给既有扩选命令多绑一个键：命中条件需要编辑器状态，只能走命令级命中条件（`KeymapContext.commandGate`，M240 先例，`[keys]` 重绑后的绑定没有 `when`），而命令级条件按命令生效——挂在 `editor.extend-char-forward` 上会让 `⌃⇧F` 在段落里一并失效。命中条件 SHALL 是：md 模式、可编辑或只读会话均可、且 head 所在的逻辑行是矩形且未降级的 grid 表格行（判据复用 `src/cell-geometry.ts` 的表格模型，与 grid Enter 同一份行相交规则）；条件不满足时 MUST NOT 消费，交回原生——段落、列表、引用、callout 与 code 模式里的 `⇧` 方向键行为逐字节不变，从表格外按 `⇧` 方向键进入表格的那一步同样走原生（落点可能是管道符旁的零宽位，形状仍按 `cellClamp` 的归属判定，绘制不依赖该落点的坐标）。这是本 change 对线性内容「不改判」的承诺面。命中时 `⇧↑` / `⇧↓` 与 `⌃⇧P` / `⌃⇧N` 同一表格行路由；从表格末行 / 首行离开的那一步按逻辑行落点（表格行本身不软折）。四条命令的作用域 SHALL 是 `editor`：它们 MUST NOT 进 `COMPOSER_TEXT_COMMAND_IDS`（既有扩选命令在那张清单里、派生为 `text`），因为命中条件读的是编辑器的 head、不看事件目标，派生成 `text` 会让焦点在 composer 时的 `⇧→` 被编辑器劫持。四条命令 SHALL 进键位查看面板与 `[keys]` 覆盖面，命中条件在面板详情里以一句人话说明（文案进 `文案-Copy.md`）。

本 requirement 的编辑器逻辑行口径 MUST NOT 施加到 harness composer：composer 的 `⇧⌃N` / `⇧⌃P` 与 `⌃N` / `⌃P` 仍按 `harness` 的「composer 竖直移动的同列位口径」在渲染行之间移动 / 扩选（含软折行逐屏行），本 change MUST NOT 改变它。

本版已知限制 SHALL 如实记录：M131 定下的 token 口径对含 Alt 的组合只按物理键（`KeyboardEvent.code`）判定、忽略 Shift，故 `⌥⇧F/B` 与 `⌥F/B` 归一到同一 token。绑定 `Alt-KeyF` / `Alt-KeyB` 之后，bare `⌥F` / `⌥B` 也会触发按词扩选；且本版 MUST NOT 再绑 bare `⌥F` / `⌥B` 的单词移动（会与扩选绑定归一到同一 token，装配期以重复绑定失败）。要让二者分开，须先修订 token 口径（含 Alt 的组合纳入 Shift 判定；同时把 `⌃⌥_` 重做别名拆成 `Ctrl-Alt-Minus` 与 `Ctrl-Alt-Shift-Minus` 两条绑定，以同时容纳真机形状与不带 shiftKey 的合成事件），属后续 change 的范围。

#### Scenario: 各方向扩选端点

- **WHEN** 在 `alpha beta gamma\nsecond line` 中，光标停在 `beta` 词首依次按下 `⌃⇧F`、`⌃⇧E`、`⌃⇧A`、`⌃⇧B`、`⌥⇧F`、`⌥⇧B`
- **THEN** anchor 保持不变、head 依次落到：词首 +1 字符、行尾、行首、词首 −1 字符、`beta` 词尾、`gamma` 词首

#### Scenario: 竖向扩选按逻辑行边界

- **WHEN** 在 `alpha beta gamma\nsecond line` 中，光标停在 `beta` 词首依次按下 `⌃⇧N`、`⌃⇧P`、`⌃⇧P`
- **THEN** 第一次 head 落到第 2 行行首（第 1 行被完整纳入选区）；第二次 head 落到第 1 行行首；第三次停在原处（已无上一逻辑行，选区不越出文档）。anchor 全程不变，选区始终是单区间

#### Scenario: 行边界起点每次一整行

- **WHEN** 文档为 `L1`、`L2`、`L3` 三条逻辑行，光标停在 `L1` 行尾按 `⌃⇧N`；另在 `L3` 行首按 `⌃⇧P`
- **THEN** 前者 head 落到 `L3` 行首（`L2` 被完整纳入选区），后者 head 落到 `L2` 行首（`L2` 被完整纳入）；两个方向都不需要先空走一步，软折行只计一行，文档与撤销栈不变

#### Scenario: 软折行中间行一次整行

- **WHEN** 逻辑行 `L2` 在窗口内软折成三屏，光标停在 `L1` 行首，依次按下 `⌃⇧N`、`⌃⇧N`
- **THEN** 第一次 head 落到 `L2` 行首（`L1` 被完整纳入）；第二次 head 落到 `L3` 行首（`L2` 被完整纳入）。`L2` 的三屏视觉行全部显示选中底色，band MUST NOT 只覆盖首屏；选区终点停在 `L3` 行首，`L3` 自身不显示选中底色

#### Scenario: 末行折行一次纳入整行

- **WHEN** 文档最后一条逻辑行 `Llast` 软折成多屏，光标停在 `Llast` 行首，按下 `⌃⇧N`
- **THEN** head 落到 `Llast` 的行尾（文档末行边界回落），`Llast` 的全部视觉行显示选中底色；再按一次 `⌃⇧N` 不再改变选区；文档内容与撤销栈不变

#### Scenario: 行中起点先补齐本行

- **WHEN** 光标停在 `L1` 行中（行首之后），按下 `⌃⇧N`；随后按下 `⌃⇧P`
- **THEN** 第一次 head 落到 `L2` 行首，选区覆盖 `L1` 从原起点到行尾这一段；第二次 head 回到 `L1` 行首，选区只覆盖 `L1` 从行首到原起点（不回行中原列位）。两次按键都不改动文档；band 逐字符等于该选区，MUST NOT 为补齐整行而扩到 `L1` 行首之前

#### Scenario: 扩选跨表格行

- **WHEN** 光标在 grid 表格行内按下 `⌃⇧N`
- **THEN** head 落到下一表格行的可停靠位置（与 `⌃N` 同一路由与吸附口径），anchor 仍留在原处；两端分属上下两行的 cell，选区形状为一列两行的 cell 矩形（两格整格着色，表格行上没有线性选中带）

#### Scenario: 跨块级 widget 的硬化落点

- **WHEN** 光标在紧邻块级公式 / mermaid / frontmatter 的正文行按下 `⌃⇧N`（或从块下方按 `⌃⇧P`）
- **THEN** 该块显露为源码，head 落在行进方向上最近的可见源码行（块内、不是渲染态块边界），MUST NOT 一次跨过整块；anchor 留在原处，文档逐字节不变

#### Scenario: band 逐字符等于 state

- **WHEN** 用 `⌃⇧N` 从 `L1` 行首连按三次，使软折成三屏的 `L2` 成为选区内部的中间行
- **THEN** `L2` 的每一屏视觉行都有选中底色，且底色范围与 `EditorState.selection` 逐字符一致；选区外（含停在行首的 head 行、以及选区终点之后）MUST NOT 出现选中底色；不出现第二套自绘 band

#### Scenario: TAB 端到端按逻辑行

- **WHEN** 文档为「前置列表项 Z」「软折行的列表项 A」「列表项 B」「列表项 C」（A、B 均有可嵌套的上一同级项），光标停在 A 行首，按两次 `⌃⇧N` 后按 `TAB`
- **THEN** 选区恰好覆盖 A、B 两条完整逻辑行；TAB 恰好缩进 A、B 各一次（A 的软折行只计一行），C 逐字节不变；按一次 `⌘Z` 还原到缩进前。反向再验：先按同一配方把 A、B 缩进一次，再让光标停在 C 行首按两次 `⌃⇧P` 后按 `SHIFT+TAB`，恰好凸排 A、B、文档回到缩进前

#### Scenario: 普通移动与 composer 不随本 change 改判

- **WHEN** 在一条软折行的正文行上按 `⌃N` / `⌃P`；在 composer 的一条软折行文本上按 `⇧⌃N` / `⇧⌃P`
- **THEN** 编辑器内普通 `⌃N` / `⌃P` 仍逐视觉行移动（一次一屏行，不跳到下一逻辑行）；composer 内的 `⇧⌃N` / `⇧⌃P` 仍逐渲染行扩选（含软折行逐屏行，MUST NOT 一步跨到下一逻辑行）。两条路径的文档、撤销栈与卡片相对顺序不变

#### Scenario: 从对齐空白起步的扩选先归到内容近端

- **WHEN** 文档含引用里的表 `> | qa | qb |\n> | --- | --- |\n> | qc | qd |\n`，光标点进数据行后按 `⌃A`（落在首格内容起点之前的对齐空白），依次按 `⇧→` 三次，再键入 `Q`
- **THEN** 三次扩选的 head 依次落在 `q` 之后、`qc` 之后、`qd` 的内容起点（第三次越过隐藏管道符成为两格矩形），选区起点在 `qc` 的内容起点（不含对齐空格）；键入后该行为 `> | Q |  |`
- **AND** 顶层表 `| c | d |` 上同一序列只按一次 `⇧→` 再键入 `Q`，得 `| Q | d |`（选中的是 `c` 本身，两侧对齐空格逐字节保留）

#### Scenario: cell 内容边缘的下一次扩选升级为 cell 矩形

- **WHEN** 在 `| cx | d | 甲 |` 所在的 grid 表格里，光标停在 `c` 之前，依次按 `⇧→` 五次（另一组输入用 `⌃⇧F`）
- **THEN** 前两次 head 依次落在 `c` 之后、`x` 之后（线性范围 `cx`）；第三次 head 越过对齐空白与隐藏管道符落到 `d` 的内容起点，形状为 `cx`、`d` 两格的 cell 矩形；第四次扩到 `甲` 所在 cell；第五次不动（已是行末 cell）。每一步的选中呈现都落在被覆盖字形 / cell 的盒子并集之内（不出现整窗选中带），`EditorState.doc` 逐字节不变
- **AND** 两组输入的每一步落点逐值相同；随后按 `⇧←` 逐格收缩，回到 `cx` 所在 cell 后按字素收缩

#### Scenario: 表格外的 ⇧ 方向键仍走原生

- **WHEN** 光标在段落、列表项、引用或 callout 里（不在 grid 表格内、当前选区形状不含 cell 矩形），按 `⇧→` / `⇧←` / `⇧↑` / `⇧↓`
- **THEN** 统一键位表不消费这些按键（`defaultPrevented` 为假），选区由原生路径给出，结果与本 change 之前逐值相同；`⌃⇧F` / `⌃⇧B` / `⌃⇧N` / `⌃⇧P` 在这些位置照旧由扩选命令接管（命中条件只挂在四条新命令上）
- **AND** 光标在表格上方段落行尾按 `⇧↓` 进入表格的那一步同样不被消费；随后 head 已在表格行内，再按 `⇧↓` 由 `editor.table-extend-down` 接管

### Requirement: 轨道 D 的 widget 滚动键纳入统一键位表

块级横滚容器（livePreview 的 grid 表格 widget、以及围栏 / 缩进代码块的横滚容器，`tabindex=0`）的
焦点作用域键——`←`、`→`、`Home`、`End`、`Escape`——SHALL 由统一键位表分发，MUST NOT 在
`livePreview.ts` 保留并列的 keydown 手柄（同一物理组合两处各写一份即 M131 要消灭的旁路形态）。

这些物理键在文本编辑中另有语义（原生 caret / 行首尾 / 取消），故绑定 SHALL 带**命中条件**；条件
不满足时 SHALL NOT 消费事件（不 `preventDefault`），文本编辑中的同名键 SHALL 照旧走原生路径。
命中条件 SHALL 表达「容器自身持有这次按键的焦点」，且 SHALL 只此一处实现、由所有块级横滚容器共用
（判据的 class 集合与 `closest(...)` 判定 SHALL 单一来源于 `src/keys.ts`）：新增一种容器时 MUST NOT
各写一份判定——同语义两处真源正是归档后会漂移的那种缺口。命令 SHALL 接收触发事件以定位事件目标，
MUST NOT 依赖全局焦点猜测。行为 SHALL 与迁移前一致：左右各 120px 步进、`Home` 横向回最左、`End`
横向到最右、`Escape` 把焦点交还编辑器。

**焦点入口（M474 起）**：编辑器内容区里的 `Tab` 已被列表缩进命令 `editor.list-indent` 接管
（见本 spec 的「列表行缩进键与有序编号重排（TAB / SHIFT+TAB）」requirement，Alex 裁决 D1a）⇒ 从编辑器按 `Tab`
走原生焦点遍历这条入口不再存在。M474 因此新增**有默认绑定**的编辑器命令 `editor.focus-block-scroll`
（`⌃⌥S`）：它把焦点交给**当前光标所在块的块级横滚容器**（表格容器与围栏 / 缩进代码块的横滚容器同
判据）；光标不在任何块内、或所在块没有容器（`editor.code_block_wrap = true` 的折行档）时 SHALL 静默
无操作——不报错、不动文档。命令 SHALL 由统一键位表分发（与五条滚动键同一条通路），MUST NOT 另加
`keydown` 路径。容器本身仍是 `tabindex=0`、键位分发与命中条件**均不变**；场景 21 实测 `AXPress`
点容器节点（`role=region` → AXGroup）不改变焦点（`focused=AXTextArea`，证据
`test-results/acceptance/2026-09-26-m239-21/21-wrap-default/`），AX 里该节点既无 bbox 也无
`AXPress` 动作，故点选不构成入口——焦点入口只由本键提供。

M795 的一次改判只落在 `←` / `→` 上（理由与证据见下面「文本中的方向键走硬化水平移动」scenario）：
这两条不再以 `when` 直接绑 widget 滚动命令，而是绑水平移动命令、由命令实现按同一判据
（`isWidgetKeyTarget`）分派容器滚动；`Escape` / `Home` / `End` 的绑定形态与会话一字不动。

本 requirement 取代 change `keymap-unify` 增量中「widget 自己的焦点作用域键（Escape / Home / End /
左右方向键）仍由该 widget 现有手柄先消费，本层对已消费事件让路」一句——该句描述的是收编前的分工，
已不再成立，归档时已按本 requirement 修订（原句见
`openspec/changes/archive/2026-09-13-keymap-unify`）。本 change 修订本 requirement 的两种情形：其一，
容器从「表格滚动容器」泛化为「块级横滚容器」，把围栏 / 缩进代码块新引入的横滚容器纳入同一判据
（该容器由 `editor-live-preview` 的「折行渲染与代码块横滚容器」要求产生，命令侧不再各写一份）；
其二，命中条件的语义由「事件目标落在容器内」明确为「容器自身持有焦点」——后者才能把光标落在块内
文本时的方向键留给 caret 路径，与前一条 requirement 的「文本中的方向键不受影响」自洽。

#### Scenario: 容器焦点内的滚动键

- **WHEN** 焦点落在超宽表格的滚动容器上，依次按下 `→` 与 `End`
- **THEN** 容器横向滚动 120px、随后滚到最右（右缘覆盖表格自然宽）；按 `Home` 回到最左；按 `Escape`
  后焦点回到编辑器内容区。`←` / `→` 的绑定指向水平移动命令（M795），容器滚动是这条命令在
  「容器自身持焦」时的焦点分支——可观察行为与收编时（`editor.widget-scroll-left/right` 直接绑在
  `←` / `→` 上）逐值相同，MUST NOT 出现「容器焦点了但方向键无反应」的第三种状态

#### Scenario: 代码块容器与表格容器同判据同行为

- **WHEN** 默认折行口径下打开含超长代码行的 Markdown，把光标放进该代码块、按 `⌃⌥S`
  （`editor.focus-block-scroll`）把焦点交给代码块横滚容器，依次按下 `→`、`End`、`Home`、`Escape`
- **THEN** 与表格容器完全同形的结果：横向滚动 120px、滚到最右、回到最左，`Escape` 把焦点交还编辑器
  内容区；全程文档内容逐字节不变。MUST NOT 出现「容器焦点了但方向键无反应」的第三种状态

#### Scenario: 文本中的方向键走硬化水平移动

- **WHEN** 焦点在编辑器文本中（不在块级横滚容器里）按下 `←` / `→`
- **THEN** 光标由统一表的水平移动命令（与 `⌃B` / `⌃F` 同一条实现）移动一个**字素簇**，事件被本层消费、
  MUST NOT 留给原生 contenteditable 路径。可见行为与 `⌃B` / `⌃F` 逐条相同：隐藏的 inline 源码区间
  （列表 marker、续行缩进）是**一个原子步**，可见行首按 `→` 一次到正文起点、再一次前移一个字素簇，
  反向对称（合同的条款见 `docs/specs/editor-caret.md` 的 C6 与 `docs/specs/lists.md` 的 L5）。
  M795（Alex 2026-10-29 报告）改判：原「按原生路径左移一个字符（事件未被消费）」不再成立——原生路径
  在不可编辑 inline widget 两侧各有一个 `cm-widgetBuffer` 停止位，从行首进正文要按两次，且 `⌃F` 与 `→`
  的可见行为不一致；「事件是否走原生路径」不是需要保留的产品语义，可观察行为才是。

#### Scenario: 光标落在块内文本时方向键仍归 caret

- **WHEN** 在 md 模式里把光标点进代码块的源码文本（焦点在编辑器内容区，容器未成为活动元素），按 `←`
- **THEN** 光标由水平移动命令前移一个字素簇，容器不横向滚动；命令的命中条件 MUST NOT 把「光标在某
  容器内的文本里」误读成「该容器持有焦点」

### Requirement: 键位配置覆盖（[keys]）

配置 SHALL 支持 `keys` 表：键位写法 → 命令 id，值为 `null` 表示解绑，实现单键重绑与解绑。覆盖 SHALL 只替换「键 → 命令」的对应；作用域 SHALL 由命令归属决定（编辑器组命令 → `editor`，其余 → `global`），MUST NOT 允许配置指定作用域。缺 `keys` 字段或字段为空 SHALL 落回默认键位表。

命令 id 的合法性 SHALL 由前端键位层判定（命令清单的单一来源是 `src/keys.ts` 的 `COMMAND_IDS`；Rust 侧 MUST NOT 复制该清单——两份并列清单必然漂移，是 M131 的整个动因）：未知命令 SHALL 产生人话 warning、忽略该条覆盖、保留默认绑定，MUST NOT 抛错或阻止应用启动。

非法键位 SHALL 被忽略并 warning：键位为空、或含空白（多段 chord，本版不支持）。配置 warning SHALL 记入 `ConfigSnapshot.warnings` 或前端 console（沿用既有口径：本 change 不新增 UI 面）。

配置的解析与测试 MUST NOT 读写真实的 `~/.config/lumir/`：Rust 侧单元测试一律用临时路径，前端场景用桩注入配置。

#### Scenario: 单键重绑生效

- **WHEN** 配置 `{"keys": {"Ctrl-s": "document.save"}}`（把 D3 预留的 ⌃S 接上保存）后启动应用，编辑文档并按下 `⌃S`
- **THEN** 执行保存链路：落盘内容为当前缓冲、dirty 清除、出现保存成功提示；未配置时 `⌃S` 不保存

#### Scenario: 解绑生效

- **WHEN** 配置 `{"keys": {"Cmd-s": null}}` 后启动应用，编辑文档并按下 `⌘S`
- **THEN** 不产生保存链路的任何动作（无写入、无保存提示、dirty 保持）；该键落回原生路径

解绑的语义边界 SHALL 如实记录：解绑只解除**本应用**的绑定，不保证该键"I 不再做这件事"——macOS 文本系统自带一批 Emacs 惯例键位（自证阶段实测：`⌃K` 解绑后，按 `⌃K` 仍由原生 `deleteToEndOfLine:` 杀掉行内容），故解绑 `⌃` 系键的实际效果可能是「交给系统文本系统」。要真正禁用某能力，须把该键重绑到别的命令。

#### Scenario: 未知命令不崩

- **WHEN** 配置 `{"keys": {"Ctrl-j": "editor.nope"}}` 后启动应用
- **THEN** 应用照常启动并可编辑；console 出现含 `editor.nope` 的 warning；该条覆盖被忽略，默认键位表照常分发（`⌘S` 仍保存）

#### Scenario: 多段 chord 被拒绝

- **WHEN** 配置里的键位含空白（如 `"Ctrl-x u"`）
- **THEN** 该项被忽略并产生 warning 提示本版不支持多段 chord；其余配置项照常生效

### Requirement: 鼠标路径的 ⌘ / ⌃ 拆分

`⌘`-Click SHALL 跟随光标处（点击位置）的**链接**——wikilink、外链、相对路径 md 与 vault 内资产都算——命中链接时阻止选区落点并激活链接；`⌃`-Click SHALL NOT 被当作链接激活——`⌃`-Click 在 macOS 是系统级次级点击（右键等价手势），MUST 让回系统；无修饰的普通点击 SHALL 执行该链接类别的主动作（应用内笔记与纯锚点跟随、外链与 vault 内资产弹出链接菜单，见本 capability 的「链接跟随——⌘⏎ 与 ⌘-Click 同一命令」与 `activatable-elements` 的「主动作与手势表」，ADR 0010）；`⇧` / `⌥` 的普通点击与拖拽 SHALL 不拦截，选区与原生手势照常（链接文本经这些路径与键盘落点编辑）。该拆分与 D1 的键盘拆分同源：`⌘` 系归 mac 惯例、`⌃` 系归 Emacs / 系统手势。

需要 vault 上下文的类别（wikilink 与 vault 内路径类链接——解析基准是当前文件）在没有打开中的 md 文件时 `⌘`-Click 不跟随；外链与纯锚点不需要 vault 上下文，`⌘`-Click 照常生效。

#### Scenario: ⌃-Click 不跳转、⌘-Click 跳转

- **WHEN** 在含 `[[target]]` 的文档里先 `⌃`-Click 该链接，再 `⌘`-Click 该链接
- **THEN** 第一次不跳转（仍在原文件、无提示，选区正常落点）；第二次跟随链接打开目标文件

#### Scenario: 无 vault 上下文时外链仍可开

- **WHEN** 没有打开中的 md 文件（无 vault 上下文），在文档里 `⌘`-Click 一条外链
- **THEN** 外链照常交给系统默认应用打开（外链打开不依赖 vault 上下文）

#### Scenario: ⌃-Click 外链既不打开也不弹菜单

- **WHEN** 在含 `[站点](https://example.invalid/a)` 的文档里 `⌃`-Click 该链接
- **THEN** 不产生 `open_external_url`、不出现链接菜单；`⌃`-Click 让回系统次级点击

### Requirement: IPC 与事件通道单一入口

前端所有 `invoke` 调用与后端事件订阅 SHALL 经 `src/ipc.ts` 进出；MUST NOT 在装配层或其它模块直连 `listen`。崩溃备份链路的 `recovery_*` 封装与菜单命令事件（`app:menu_command`）SHALL 属 `src/ipc.ts`（M127 / M131 遗留的两处例外在本次收编）。模块划分调整 MUST NOT 改变任何调用语义：菜单项的撤销 / 重做仍落到统一命令层的同一实现。

#### Scenario: 菜单点击落到同一命令层

- **WHEN** 后端发出 `app:menu_command` 事件（原生菜单的撤销项被点击），此前刚输入过文字
- **THEN** 文档回退到输入前的内容——与按 `⌘Z` 走的是同一个 `editor.undo` 实现

### Requirement: 键位查看面板（app.describe-bindings）

应用 SHALL 提供命令 `app.describe-bindings`，作用域 `global`，默认绑定 `⌘/`，实现落在装配层（`src/main.ts`）。该命令 SHALL 进 `KEY_BINDINGS` 与 `GLOBAL_COMMAND_IDS`，因此 `[keys]` 配置 SHALL 能像其余命令一样对它重绑或解绑；其 `doc` 字段 SHALL 写明 `⌘/` 的来由（macOS 的「帮助」菜单 accelerator 实为 `⇧⌘?`＝`Cmd-?`，该键在本应用的原生菜单下会先被系统 Help 菜单截获，故取 `⌘/`；Emacs 的 `C-h b` 不可用——`⌃H` 已被后删字符占用）。

面板 SHALL 列出**生效中**的键位表——即分发器真正在用的那份（默认表经 `applyKeyOverrides` 处理后的产物），MUST NOT 只渲染静态默认表。面板 SHALL 以**命令**为行单位：每条命令一行，同一命令的多条生效键 SHALL 合并显示在该行的键位区，MUST NOT 因多键而拆成多行；每行 SHALL 显示该命令的人类标签、键位字形、作用域徽标与（有 `when` 时）条件短徽标。维护者来由、原始 token 与命令 id SHALL 移入该行的详情，MUST NOT 占据速查行。MUST NOT 出现「命令从视野里消失」的静默遗漏。

面板 SHALL 按功能族分组渲染（移动与选择 / 扩选 / 删除 / kill-yank / 翻屏 / 撤销 / 列表缩进 / 块 / widget / 标签 / 全局 / 其他），组序 SHALL 沿用既有分组表；组头 SHALL 可折叠，默认展开，查询时匹配组 SHALL 自动展开。**有命令实现但当前无任何键位指向它**（被 `[keys]` 解绑、或该命令默认不绑键）时，该命令 SHALL 仍被列出一行并标注「未绑定」，且该行 SHALL 说清**成因与下一步**——「默认不占键位」与「已被配置解绑」两种成因都要能被读到，并指明可用 `[keys]` 配置绑定；MUST NOT 让用户只能猜「这个命令是不是坏了」。解绑或默认不绑键 MUST NOT 让命令从视野里消失。分组是呈现层概念，MUST NOT 改变作用域语义（作用域仍由命令归属决定）。

（本 requirement 由 change `improve-keybindings-lookup-oct24` 重写：行单位由「一条绑定一行」改为「一条命令一行」，分组枚举与实现对齐为 11 组 + 兜底「其他」；归档后以本块为准。）

面板 SHALL 打开即见、关掉即走：按 `app.describe-bindings` 的当前生效键（默认 `⌘/`）打开（打开态再按即关）；`Escape`、`⌃G` 与点击遮罩三条路径 SHALL 均可关闭；关闭后焦点 SHALL 交还编辑器。面板打开期间焦点 SHALL 落在查询输入框，编辑器作用域的键 MUST NOT 穿透到文档（不改文档内容、不移动光标）。`Tab` / `⇧Tab` SHALL 在面板控件之间循环并留在面板内——输入框、捕获按钮、作用域选中项与结果列表；空态动作钮可见时追加在末尾；放行 `Tab` 会让焦点落进编辑器内容区，那之后穿透保证即失效。

面板的关闭键（`Escape` / `⌃G`）SHALL 由面板在模态遮罩上就地消费，MUST NOT 为同一物理组合在统一键位表之外注册**第二条分发绑定**：表的不变量是「一个 token 一条绑定」，这两个 token 已被占用（`Escape` 归 `editor.widget-escape`（带 `when` 条件）、`⌃G` 归 `editor.keyboard-quit`），面板打开时那两条绑定因作用域与条件均不命中——就地消费与表内分发互斥，不构成同一物理组合的两份分发映射。关闭键的匹配 SHALL 复用键位层的 token 归一化口径（`keyToken`），MUST NOT 另写一套匹配。**捕获等待态是唯一例外**：`⌃G` SHALL 作为待查询的键被捕获而 MUST NOT 关闭面板，该状态只由 `Escape` 或取消按钮退出；已捕获态与其余状态 `⌃G` 与 `Escape` 同样逐级（清捕获 → 清查询 → 关闭面板）。本版 SHALL NOT 为这两个键改动「一个 token 一条绑定」的装配期不变量。面板的导航键与关闭键口径归`keymap-commands` 的「浮层的统一导航合同」（登记名 `bindings-panel`）；本条只保留面板自己的三处差异：捕获等待态的 `⌃G` 例外、`Tab` 在面板内循环、`Enter` 展开详情而非关闭面板。

视觉 SHALL 沿用既有遮罩、面板壳、680px 宽度与三主题样式变量，MUST NOT 引入新的色值、字号、圆角或动效语言；行模型、分组头与详情是呈现层重排，MUST NOT 削弱调试信息（原始 token / 命令 id / 来由全部保留在详情），也 MUST NOT 新增第二个滚动容器。

#### Scenario: 打开面板看到生效表

- **WHEN** 不在任何 `[keys]` 覆盖下打开应用，按 `⌘/`
- **THEN** 面板可见并按功能族分组列出全部命令（每命令一行；多键合并到键位区，键位区显示字形）；每条命令恰出现一次；面板行数 SHALL 等于 `COMMAND_IDS` 的条数（默认不绑键的命令同样成行，键位区显示「未绑定」），MUST NOT 出现「命令从视野里消失」的静默遗漏

#### Scenario: 未绑定行说清成因与下一步

- **WHEN** 不在任何 `[keys]` 覆盖下按 `⌘/`，读默认不绑键命令（如 `view.toggle-line-wrap`）那一行；
  再用 `[keys]` 把 `document.save` 解绑（值写 `null`）后重开面板，读该行
- **THEN** 两行都标注「未绑定」，说明文本都能读出成因（前者是「默认不占键位」，后者是「已被配置
  解绑」）并指明可用 `[keys]` 配置绑定；两行 MUST NOT 只给一个「未绑定」字样而让人猜原因

#### Scenario: 配置重绑 / 解绑后按生效表渲染

- **WHEN** 配置 `{"keys": {"Ctrl-j": "editor.undo"}}` 后按 `⌘/`；或配置 `{"keys": {"Cmd-s": null}}` 后按 `⌘/`
- **THEN** 前者在 `editor.undo` 一行的键位区看到 `⌃J` 与默认的 `⌘Z` 并列（来由移入详情，显示「用户配置重绑」），命令仍只有一行；后者 `document.save` 仍被列出、标注「未绑定」，其余命令行数不变

#### Scenario: 面板打开期间编辑键不穿透

- **WHEN** 光标停在文档中，按 `⌘/` 打开面板，随后依次按 `⌃D`（后删）、`⌃K`（kill 行）、`⌃A`（行首）、`⌃⇧F`（扩选）、`Tab` 并在查询框输入若干字符
- **THEN** 文档内容逐字节不变、光标位置不变、焦点仍在面板内（面板持有焦点，`editor` 作用域不命中；`Tab` 只在面板控件之间循环，不把焦点送出面板）；按 `Escape` 先清查询、再按 `Escape`（或按 `⌃G`）关闭后焦点回到编辑器，再按 `⌃D` 恢复删除字符

#### Scenario: 三条关闭路径

- **WHEN** 面板打开时按 `Escape`（查询已清空）；再次打开后按 `⌃G`；再次打开后点击遮罩（面板之外的区域）
- **THEN** 三种操作都关闭面板；点击面板本体不关闭；面板打开态再按 `app.describe-bindings` 的当前生效键（未重绑时即 `⌘/`）也关闭

### Requirement: 大纲开关——⌘⇧O 与 toc.toggle

系统 SHALL 提供命令 `toc.toggle` 承担「展开 / 收起大纲浮层」，命令 id SHALL 为 `toc.toggle`，
作用域 SHALL 为 `global`，默认绑定 SHALL 为 `⌘⇧O`，实现 SHALL 落在装配层（`src/main.ts`），能力与
浮层本体 SHALL 在 `src/toc.ts`。

该命令 SHALL 进 `KEY_BINDINGS` 与 `GLOBAL_COMMAND_IDS`，因此 `[keys]` 配置 SHALL 能像其余命令
一样对它重绑或解绑，`app.describe-bindings` 面板 SHALL 自动列出它（面板渲染的是生效表与
`COMMAND_IDS`，新增命令不需要改面板代码）；其 `doc` 字段 SHALL 写明取 `⌘⇧O` 的来由与作用域理由。

作用域取 `global` 而非 `editor` 的理由 SHALL 记录在绑定来由里：浮层打开时焦点在浮层内（不在编辑器
内容区内），`editor` 作用域会让「已打开时再按同一个键收起」失效；空标题文档也要能在任意焦点下走到
提示。注册前 SHALL 核对该组合与既有绑定及原生菜单零冲突：表内 `⌘⇧` 系当前只有 `⇧⌘Z`（重做），
macOS 原生菜单的 accelerator 集合里 `⌘⇧` 系同样只有 `⇧⌘Z`。

浮层自己的导航键（`↑↓` / `⌃N` / `⌃P` / `Enter` / `Esc`）SHALL NOT 进本表：表的不变量是「一个
token 一条绑定」，而其中 `↑↓` / `⌃N` / `⌃P` 已被 `editor.cursor-up/down` 占用、`Esc` 已被
`editor.widget-escape`（带 `when` 条件）占用——同 token 的第二条绑定会被分发器构造期的重复绑定
检查直接拒绝。浮层内就地消费 + 阻止默认行为，使 window 上的分发器对已消费事件让路——不构成同一
物理键的第二条分发映射。

#### Scenario: 表的不变量在新增绑定后仍成立

- **WHEN** 装配应用（构造分发器并注入命令实现）
- **THEN** 新增绑定后表内仍无重复绑定、每条绑定都有归属命令与来由、清单里没有孤儿命令，装配不抛错

#### Scenario: 零冲突的核对留痕

- **WHEN** 查阅 `KEY_BINDINGS` 里 `toc.toggle` 那一条
- **THEN** `doc` 字段写明：作用域取 `global` 的理由、与既有 `⌘⇧` 系绑定（`⇧⌘Z`）的零冲突结论，以及
  原生菜单 accelerator 集合同样只有 `⇧⌘Z` 这一核对结果

#### Scenario: 面板与配置都能看到它

- **WHEN** 按 `⌘/` 打开键位面板；另一轮用 `[keys]` 把 `⌘⇧O` 重绑为 `⌃J` 后按 `⌘/`；再一轮用
  `[keys]` 把 `⌘⇧O` 解绑（值写 `null`）后按 `⌘/`
- **THEN** 第一轮面板里有 `⌘⇧O → toc.toggle` 一行（含来由）；第二轮该命令对应的键位显示为 `⌃J`；
  第三轮 `toc.toggle` 仍被列出并标注「未绑定」——命令不因重绑 / 解绑从视野里消失

### Requirement: 标签命令族——关闭 / 循环切换 / 序号直达

系统 SHALL 提供标签命令族，命令 id SHALL 为 `tab.close`、`tab.next`、`tab.prev` 与
`tab.goto-1` … `tab.goto-9`（九条各一个 id：命令层没有参数通道，序号只能落在 id 上，
这样 `[keys]` 配置重绑与键位面板都能如实显示「⌘3 → tab.goto-3」）。作用域一律 SHALL 为
`global`（标签是窗口级对象，焦点在文件树 / 搜索框 / 大纲浮层里时同样要能切，与 ⌘F / ⌘⇧O
同一理由），实现 SHALL 落在装配层（`src/main.ts`），能力 SHALL 在 `src/editor.ts`
（会话 API）与 `src/tabs.ts`（标签栏与切换 / 循环，M151 从装配层抽出）。

默认绑定 SHALL 为：`⌘W` → `tab.close`、`⌃⇥` → `tab.next`、`⌃⇧⇥` → `tab.prev`、
`⌘}` → `tab.next`、`⌘{` → `tab.prev`、`⌘⇧,` → `tab.prev`、`⌘⇧.` → `tab.next`、
`⌘1`…`⌘9` → `tab.goto-1` … `tab.goto-9`。
`⌘}` / `⌘{` 物理上是 `⇧⌘]` / `⇧⌘[`（US 布局上 `}` / `{` 必须按 Shift；方向映射按
macOS 惯例：`}` 侧 = 下一个、`{` 侧 = 上一个），键位表内的 token 形态 SHALL 是
`Cmd-}` / `Cmd-{`（`{` / `}` ∈ SHIFT_IMPLIED_KEYS，Shift 已隐含在字符里）。
**同一物理键的两种事件形态 SHALL 归一到同一 token**（change fix-tab-cycle-shift-symbols-nov27）：
WKWebView 实测给出 `key="]"` / `key="["` + `shiftKey`（合成注入通道；NSEvent `characters` 是未 Shift 的字符；
WebKit `keyForKeyEvent` 在无 Control 时取 `[event characters]`），归一层 SHALL 按 US 布局的
「未 Shift 字符 → Shift 后字符」表（`SHIFTED_SYMBOLS`，与键位面板字形同一来源）把它折成
`Cmd-}` / `Cmd-{`；表内 MUST 仍只写一条绑定，MUST NOT 为同一物理键再写
`Cmd-Shift-]` / `Cmd-Shift-[` 的第二条绑定（`Keymap` 的重复绑定检查会拒绝）。
`⌘⇧,` / `⌘⇧.`（M627）同理：物理键的 Shift 形态是 `<` / `>`，token SHALL 是 `Cmd-<` / `Cmd->`，
未 Shift 字符形态（`key=","` / `key="."` + `shiftKey`）SHALL 归一到同一 token；方向映射取
「`,` 在 `.` 左侧」的直觉（`⌘⇧,` = 上一个、
`⌘⇧.` = 下一个，tower 拟定的假设，待 Alex 验收确认）。同一命令多条绑定（`⌃⇥` / `⌘}` /
`⌘⇧.` 同指 `tab.next`，`⌃⇧⇥` / `⌘{` / `⌘⇧,` 同指 `tab.prev`）SHALL 走同一个命令实现，
MUST NOT 因触发键不同而行为分叉。全部 SHALL 进 `KEY_BINDINGS` 与
`GLOBAL_COMMAND_IDS`，因此 `[keys]` 配置 SHALL 能像其余命令一样对它们重绑或解绑，
`app.describe-bindings` 面板 SHALL 自动列出它们（面板渲染的是生效表与 `COMMAND_IDS`）；
每条绑定的 `doc` 字段 SHALL 写明取该键的来由与作用域理由。

序号越界（标签数少于序号）SHALL 为无操作——MUST NOT 退化为「跳到最后一个」这类隐式兜底。
`⌃⇥` / `⌃⇧⇥` / `⌘}` / `⌘{` / `⌘⇧,` / `⌘⇧.` 在标签数少于 2 时 SHALL 为无操作；循环切换在
首 / 尾标签处 SHALL 环绕（末端回卷到第一个、首端回卷到最后一个）。

标签的序号与循环次序 SHALL 以**标签栏的当前显示顺序**为准（`multi-tabs` 的「pin 标签的固定位置与生命周期」：pinned 组按 pin 顺序在前、未 pin 组按打开顺序在后）：「第 N 个标签」是显示顺序的第 N 个，`tab.next` / `tab.prev` 在显示顺序上首尾环绕。pin / unpin 引起的显示顺序变化 SHALL 立即作用于 `tab.goto-1`…`tab.goto-9` 与 `tab.next` / `tab.prev`；pin 状态 MUST NOT 改变命令 id 或键位绑定。

#### Scenario: 表的不变量在新增绑定后仍成立

- **WHEN** 装配应用（构造分发器并注入命令实现）
- **THEN** 新增绑定后表内仍无重复绑定、每条绑定都有归属命令与来由、清单里没有孤儿命令，装配不抛错

#### Scenario: 序号直达与循环切换在边界上不越界

- **WHEN** 打开的标签数少于按下的序号（如只有 2 个标签时按 ⌘5），或标签数少于 2 时按 ⌃⇥
- **THEN** 前台标签不变，不出现任何隐式兜底跳转

#### Scenario: ⌘} / ⌘{ 与 ⌃⇥ 系同命令同语义

- **WHEN** 打开三个标签且前台是第二个，按 `⌘}`（物理 `⇧⌘]`）一次，再按 `⌘{`（物理 `⇧⌘[`）两次
- **THEN** 第一次后前台切到第三个标签；随后两次依次切到第二个、再回卷到第一个
  （与 `⌃⇥` / `⌃⇧⇥` 走同一条 `tab.next` / `tab.prev` 实现，环绕口径逐字相同）

#### Scenario: 同一物理键的两种事件形态命中同一命令

- **WHEN** 打开三个标签且前台是第一个，依次派发两种形态的 `⌘⇧]` 键按下事件：`key="}"` + `shiftKey`
  （Shift 后形态），以及 `key="]"` + `shiftKey`（WKWebView 实测形态）
- **THEN** 两次都 MUST 归一到 `Cmd-}` 并触发 `tab.next`（前台依次切到第二个、第三个标签）；
  两次之间不得出现「一次命中、一次静默」的差异，也不得因为第二种形态改变 `[keys]` 的重绑口径

#### Scenario: ⌘⇧, / ⌘⇧. 与既有循环键同命令同语义（M627）

- **WHEN** 打开三个标签且前台是第二个，按 `⌘⇧.`（物理 `⇧⌘>`）一次，再按 `⌘⇧,`（物理 `⇧⌘<`）两次
- **THEN** 第一次后前台切到第三个标签；随后两次依次切到第二个、再回卷到第一个
  （与 `⌃⇥` / `⌘}` / `⌃⇧⇥` / `⌘{` 走同一条 `tab.next` / `tab.prev` 实现，环绕口径逐字相同）；
  焦点在 harness composer 内时同样成立（作用域 `global`）

#### Scenario: 键位冲突核对的留痕

- **WHEN** 新增绑定前核对与既有绑定及原生菜单 accelerator 的冲突
- **THEN** 核对结论 SHALL 记在绑定的 `doc` 字段与 change 的 proposal 里，逐键给出三条独立来源（表内 / 原生菜单 accelerator / 系统级）的结论；`⌘W` 的冲突与处置（在 `src-tauri/src/lib.rs` 让出该键）SHALL 一并留痕

#### Scenario: pin 后的序号直达与循环按显示顺序

- **WHEN** 某 pane 按打开顺序有 A、B、C，pin C、pin B 后按 `⌘1`；再按 `⌃⇥` 两次
- **THEN** `⌘1` 切到显示顺序第一位 C；两次 `⌃⇥` 依次切到 B、A（按显示顺序 C、B、A 循环）

### Requirement: ⌘W 归标签——原生菜单关闭项让出该加速键

macOS 原生 `Menu::default()` 在 File 与 Window 两个子菜单里的**预置** Close 项自带 `⌘W`
key equivalent，菜单键等价在 NSApplication 分发阶段就被截获，webview 的 keydown 收不到该键。
系统 SHALL 在 `src-tauri/src/lib.rs` 把这两个预置项换成**不带加速键**的自定义菜单项（按 M131
让出 `⌘Z` / `⇧⌘Z` 的同一先例），点击经 `app:menu_command` 交回前端，由前端映射到 `tab.close`
命令——菜单与键盘 SHALL 走同一个命令实现，MUST NOT 产生第二套关闭逻辑。

菜单里的关闭项 SHALL 保留（只是不再有加速键）。`⌘W` 的语义 SHALL 为「关闭当前标签」，
MUST NOT 关窗；零标签时 `⌘W` SHALL 为无操作。退出仍走 `⌘Q`（有 dirty 守卫）与窗口红灯按钮。

菜单手术的**结构性假设** SHALL 在替换前校验（子菜单存在、末位项确为预置 Close、文案匹配），
校验失败时 SHALL 保留默认菜单不改动并打 stderr 警告——MUST NOT 在结构变化时盲目删项。

#### Scenario: 结构假设不成立时不动菜单

- **WHEN** 默认菜单里找不到 File / Window 子菜单，或其末位项不是文案为 `Close` 的预置项
- **THEN** 该子菜单不被改动、打一条 stderr 警告，其余两处菜单改造（退出守卫 / 撤销重做）照常进行

#### Scenario: 菜单事件的转发载荷

- **WHEN** 菜单里任意一个自定义关闭项被点击
- **THEN** 经 `app:menu_command` 发出的载荷 SHALL 是平台术语 `close`（不是前端命令 id），File 与 Window 两处映射到同一个载荷；前端把它映射到 `tab.close`

### Requirement: ⌘A 归文本面——原生菜单全选项让出该加速键（M627）

macOS 原生 `Menu::default()` 的 Edit 子菜单里的**预置** Select All 项自带 `⌘A`
key equivalent，菜单键等价在 NSApplication 分发阶段就被截获，webview 的 keydown 收不到该键。
系统 SHALL 在 `src-tauri/src/lib.rs` 把该预置项换成**不带加速键**的自定义菜单项（与 ⌘Z / ⌘W
的让位同一先例），点击经 `app:menu_command` 交回前端，由前端落到同一个全选命令。

`⌘A` SHALL 由统一键位层按**输入面**分发（change fix-text-input-select-all-nov26）：焦点在编辑器内容区内 →
编辑器全选；焦点在 harness composer 内 → composer 全选（见 harness 的「composer 的全选」）；焦点在原生输入
宿主（支持整值选中的文本类 `input` / `textarea` / contenteditable）内 → 选中该宿主的全部内容（调用宿主自身的全选并 `preventDefault`
显式接管）；焦点不在任何可编辑文本宿主内 → 不消费该键。落面判定 SHALL 只有一处装配层实现（`selectAllAt`），
键盘按事件目标、菜单按当前焦点走同一个函数；输入面 MUST NOT 各自就地处理该键（合同
`docs/specs/text-input-faces.md` 的 T1–T3）。菜单点击没有键盘事件可判面，SHALL 按**当前焦点**路由到
同一个命令——焦点在原生输入宿主时选中其内容，composer 持焦时选 composer 全文，其余情况选编辑器全文
（与让位前的原生行为等价）。
菜单手术的结构性假设（Edit 子菜单存在、末位项确为预置 Select All、文案匹配）SHALL 在替换前
校验，校验失败时保留默认菜单不改动并打 stderr 警告。

#### Scenario: 键盘与菜单两条路进同一个命令

- **WHEN** 焦点在 composer 内，分别按 `⌘A` 与点击 Edit 菜单的 Select All
- **THEN** 两条路都选中 composer 的全部块（含原子卡片）；焦点在编辑器内时两条路都选中整篇文档

#### Scenario: 原生输入宿主里的 ⌘A 不被编辑器截走

- **WHEN** 文件树内联重命名的输入框持焦（已有输入串），按 `⌘A` 或点击 Edit 菜单的 Select All
- **THEN** 两条路都选中输入框内的全部输入内容，编辑器文档与选区不变；键盘路径的 `defaultPrevented` 为真

#### Scenario: 焦点不在文本面时不抢焦点

- **WHEN** 焦点在文件树行 / 按钮等非可编辑元素上按下 `⌘A`
- **THEN** 本层不消费该键、不改变任何面的选区（`defaultPrevented` 为假）

#### Scenario: 结构假设不成立时不动菜单

- **WHEN** 默认菜单里找不到 Edit 子菜单，或其末位项不是文案为 `Select All` 的预置项
- **THEN** 该子菜单不被改动、打一条 stderr 警告，其余菜单改造照常进行

### Requirement: 链接跟随——⌘⏎ 与 ⌘-Click 同一命令

系统 SHALL 提供一个链接跟随命令承担「激活光标/点击处的链接」，命令 id SHALL 为 `link.follow`，作用域 SHALL 为 `global`，默认绑定 SHALL 为 `⌘⏎`。该 id 取代 `wikilink.follow`（命令跟随的已经是**链接**这件事本身，不再只管 wikilink；旧 id 不再使用，`[keys]` 配置里引用旧 id 会按既有口径产生未知命令 warning 并忽略该条）。鼠标路径 SHALL 与键盘路径共用同一条命令实现：普通点击、⌘-点击与 ⌘⏎ 都落到同一份链接判定与打开链路，MUST NOT 衍生第二套跟随逻辑。

**图片**（change add-image-reveal-and-cmd-enter-dec12，Alex 2026-12-12 采纳）：`⌘⏎` 时光标处不是链接、而是编辑器里一张已渲染出终态 `<img>` 的图片引用（起点或内部）时，本命令 SHALL 打开这张图的放大遮罩（`attachment-display` 的「编辑器图片的键盘查看（⌘⏎）」，与单击同一个遮罩、同一图像源）。判定次序 SHALL 为**链接先于图片**：图片套在链接里时（`[![alt](path)](target)`）光标在图片部分同样判到外层链接、按链接跟随——标准链接判定向上找链接节点时 MUST NOT 在图片节点处停下。命令标签 SHALL 为「打开链接 / 查看图片」（D632，键位查看面板随之显示）。鼠标路径对图片的单击放大由 `attachment-display` 定义，不经本命令。

指针落点 SHALL 按手势区分（与文件树同一套口径，见 `multi-tabs` 的打开语义）：

- **普通点击**（无修饰主键）：应用内笔记（wikilink / 相对路径 md）落到**当前标签**；当前标签有未保存修改时退回新标签（复用文件树的 dirty 规则）。纯锚点与 ⌘-点击同结果（见下方第 5 条）。外链 / vault 内资产 SHALL 弹出链接菜单（`activatable-elements` 的「链接菜单」），MUST NOT 在普通点击上直接产生打开请求；普通点击对这些形态消费事件（不放光标、不显露源码）。手势分派依据 ADR 0010；打开许可只由下文的 Rust 侧校验判定，与手势无关。
- **⌘-点击**：应用内笔记落到**新标签**并激活；外链 / vault 内资产 / 纯锚点照旧激活。
- **⌘⏎**：与 ⌘-点击同落点（应用内笔记新标签），外链 / 资产 / 锚点的行为不变。
- **⌥⏎**（命令 `link.actions`）：光标处是外链或 vault 内资产时弹出同一个链接菜单；其余位置不消费（见「链接菜单命令——link.actions」）。

普通点击的激活判定（导航或弹出链接菜单）SHALL 在**抬起时**完成：按下只记录按压位置与命中的链接（MUST NOT `preventDefault`、MUST NOT 预导航），抬起时指针位移不超过点击抖动才算点击；拖拽 MUST 保留原生选段与「第一次 drag 只进入源码」的既有口径，不导航、不弹菜单。弹出链接菜单的点击抬起时 SHALL 把选区恢复为按下前的选区，按压期间的显露判据取按压快照，链接 MUST NOT 在这次点击里显露源码。**抬起时 SHALL 重新检查修饰键**：按下之后才按下的 Shift / Alt / Ctrl / Meta 任一键 MUST 让本次手势不导航（MUST NOT 只看按下那一刻的修饰状态）。**抬起时 SHALL 重新检查源会话身份**：按下之后前台会话或它的路径发生变化（键盘切标签、另一命令换文档）MUST 让本次手势作废。**任何 mouseup（含落在编辑器外的抬起）SHALL 清理按压记录**；过期记录 MUST NOT 参与下一次手势。双击的第二下 MUST NOT 再次导航。导航之后紧邻的 `click` SHALL 被吞掉，MUST NOT 落到新文档的同坐标链接上。普通点击同样 SHALL 落下 `link_open` 诊断事件（与 ⌘ 手势同一组字段，`outcome` 反映实际结果）；弹出链接菜单本身不是打开，不落该事件，执行菜单的打开项时才落。

跟随 SHALL 按键盘路径的当前选区（head）或鼠标路径的点击位置判定，按链接类别分流（分类口径见 `editor-live-preview` 的链接形态矩阵）：

1. **wikilink**：SHALL 走既有跳转链路（Rust `link_graph` 解析 → 打开目标文件 → 锚点定位），MUST NOT 新建第二套解析或打开路径。未解析（`unresolved`）时 SHALL 只给提示，MUST NOT 创建文件——自动创建是作者没做过的动作，提示里既有的「创建并打开」显式入口不变。
2. **外链**：SHALL 交给系统默认应用打开（见下）。
3. **应用内笔记**（相对路径 md）：SHALL 按**相对当前文件所在目录**的路径语义解析（`./` `..` 归一、以 `/` 开头按 vault 根相对、`#fragment` 忽略）后走与 wikilink 同一条「打开一篇笔记」链路（同一 `openFile`），MUST NOT 新建第二套打开路径。MUST NOT 复用 wikilink 的名称匹配语义（`[x](note.md)` 与 `[[note]]` 可能指向不同文件）。解析不到时 SHALL 只给「链接目标不存在」提示，MUST NOT 创建文件、MUST NOT 跳转。
4. **vault 内资产**（非 md 文件 / 目录）：SHALL 交给系统默认应用打开；目标 MUST 先经 vault 内路径校验（拒绝绝对路径、`..` 穿越与符号链接逃逸，且目标必须存在），校验不通过 SHALL 拒绝并给提示，MUST NOT 交给系统。
5. **纯锚点**：SHALL 给出「暂不支持锚点跳转」提示，MUST NOT 做文档内滚动跳转（当前没有锚点→行号的文档内链路，不做半个实现）。
6. **不可用形态**（白名单外 scheme）：SHALL 无操作——不产生任何打开请求、不移动选区、不给提示；该形态在渲染层就是原文，没有"看起来能开"的外观，因此无操作与外观自洽。光标既不在链接上、也不在可查看的图片上时同样无操作。

外链打开的 scheme 白名单（`http` / `https` / `mailto`，大小写不敏感）SHALL 在 Rust 侧校验并作为**打开许可**的唯一权威判定：前端可以按同一白名单决定"是否渲染成外链、是否发起打开请求"这类呈现层判断，但 MUST NOT 以自身判断代替校验；scheme 不在白名单内、或目标还原后含空白 / 控制字符时，后端 SHALL 拒绝并返回 `open_url_rejected` 错误信封（前端按人话 toast 展示），MUST NOT 交给系统打开。

vault 内资产的路径校验同理 MUST 在 Rust 侧（`link_open_path`）：前端只把「在哪个文件里、目标原文是什么」递过去，MUST NOT 自行拼绝对路径，也 MUST NOT 以自身判断代替校验。

打开链路 SHALL 只有一条：webview MUST NOT 被授予 `opener` 插件的任何直接调用权限（capabilities MUST NOT 新增 `opener:*` 条目），唯一入口是本仓的 `open_external_url`（外链）与 `link_open_path`（vault 内资产）两个 command；插件自身注入的「点击 `<a target=_blank>` 直接开浏览器」脚本 SHALL 关闭——那是绕开校验的第二条打开路径。

链接激活 SHALL 落下 `link_open` 诊断事件（`LogEventName` 成员），字段 SHALL 只有 `category`（链接类别：`external` / `internal-md` / `asset` / `anchor` / `blocked-scheme`）、`outcome`（`opened` / `unresolved` / `unsupported` / `rejected` / `failed`）与 `scheme`（可选，仅外链路径上有值：归一后的协议名，白名单外与无 scheme 归 `other`）。系统打开类（`external` / `asset`）由 Rust 侧记录（判定与调用都在那一侧），其余类别由前端记录（分类只在前端）。URL / 目标原文与文档内容 MUST NOT 写入日志——那是文档内容，`logging` 的隐私边界（负载里没有文档正文与键入内容）优先于排查便利。

#### Scenario: ⌘⏎ 打开光标处的外链

- **WHEN** 光标落在 `[示例站点](https://example.invalid/site)` 的显示文本内，按下 `⌘⏎`
- **THEN** 系统默认应用打开 `https://example.invalid/site`；诊断日志出现 `link_open`（`category=external`、`scheme=https`、`outcome=opened`），日志中没有该 URL 原文

#### Scenario: ⌘-Click 与 ⌘⏎ 同一路径

- **WHEN** 在 `[写邮件](mailto:someone@example.invalid)` 上 `⌘-Click`，随后在 `[包裹形式](<https://example.invalid/wrapped>)` 上把光标移入并按下 `⌘⏎`
- **THEN** 两次打开的目标分别是 `mailto:someone@example.invalid` 与 `https://example.invalid/wrapped`（尖括号包裹形式开的是里面的目标），走的是同一条命令实现

#### Scenario: 相对路径 md 跳进 vault 内的笔记

- **WHEN** 在 `notes/index.md` 里对 `[指南](../docs/guide.md)` 按下 `⌘⏎`，且 vault 里有 `docs/guide.md`
- **THEN** 编辑器切到 `docs/guide.md` 的内容（与 wikilink 跳转同一条打开链路）；诊断日志出现 `link_open`（`category=internal-md`、`outcome=opened`）

#### Scenario: 相对路径 md 解析不到

- **WHEN** 在 `[不存在的笔记](missing.md)` 上按下 `⌘⏎`，且 vault 里没有 `missing.md`
- **THEN** 弹出「链接目标不存在：missing.md」提示，跳到 `missing.md` 的动作 MUST NOT 发生，vault 里 MUST NOT 出现新文件（一键创建是 wikilink 的显式动作）；诊断日志出现 `category=internal-md`、`outcome=unresolved`

#### Scenario: vault 内非 md 资产交系统默认应用

- **WHEN** 对 `[说明书](docs/manual.pdf)` 按下 `⌘⏎`，且 vault 里有 `docs/manual.pdf`
- **THEN** 系统默认应用打开该文件；诊断日志出现 `category=asset`、`outcome=opened`

#### Scenario: 资产目标越出 vault 被拒

- **WHEN** 对 `[越界](../outside.pdf)` 按下 `⌘⏎`（归一后越出 vault 根）
- **THEN** 后端拒绝并返回 `link_path_rejected` 错误信封（带 `params.target`），前端 toast 展示「打不开这个目标：../outside.pdf」（成因措辞只在日志 `message` 里，不上屏）；MUST NOT 有任何文件被系统打开

#### Scenario: 纯锚点只给提示

- **WHEN** 对 `[去标题](#小节)` 按下 `⌘⏎`
- **THEN** 弹出「暂不支持锚点跳转」提示；文档不做滚动跳转、选区与文档内容都不变

#### Scenario: wikilink 两态

- **WHEN** 光标落在一条已解析的 `[[note]]` 上按下 `⌘⏎`；随后落在一条未创建的 `[[missing]]` 上按下 `⌘⏎`
- **THEN** 前者打开 `note.md` 并按锚点定位（既有链路，行为不变）；后者只弹出未创建提示，vault 里 MUST NOT 出现新文件——除非作者在提示里点了「创建并打开」

#### Scenario: 非白名单 scheme 被拒

- **WHEN** 光标落在 `[别开我](javascript:alert(1))` 上按下 `⌘⏎`
- **THEN** 不产生任何打开请求、不弹提示（该形态在渲染层就是原文，跟随命令判定为"不可用形态"）；即使前端判断失误把非法目标递到后端，`open_external_url` 也 SHALL 独立拒绝并返回 `open_url_rejected`

#### Scenario: 光标不在链接上无操作

- **WHEN** 光标停在普通正文里按下 `⌘⏎`
- **THEN** 不打开任何 URL、不弹提示、文档与选区都不变

#### Scenario: 普通点击外链弹菜单、不打开

- **WHEN** 在 `[示例站点](https://example.invalid/site)` 上普通点击（无位移、无修饰）
- **THEN** 出现链接菜单；`open_external_url` 调用 0 次、无 `link_open` 事件；选区与点击前相同，链接保持渲染态

#### Scenario: 普通点击纯锚点给提示

- **WHEN** 在 `[去标题](#小节)` 上普通点击
- **THEN** 弹出「暂不支持锚点跳转」提示（与 `⌘⏎` 同一结果）；文档与选区不变

#### Scenario: ⌘⏎ 查看光标处的图片

- **WHEN** 光标停在已渲染的 `![示例图](assets/sample.svg)` 的内部按下 `⌘⏎`
- **THEN** 打开该图的放大遮罩；不产生任何 `open_external_url` / `link_open_path` 调用，文档与选区不变

#### Scenario: 套在链接里的图片由外层链接接管

- **WHEN** 光标停在 `[![徽章](assets/sample.svg)](https://example.invalid/x)` 的图片部分按下 `⌘⏎`
- **THEN** 产生一次 `open_external_url`（目标 `https://example.invalid/x`），不出现大图遮罩

### Requirement: 折行开关命令（view.toggle-line-wrap / view.toggle-code-block-wrap）

系统 SHALL 提供两条命令承担「翻转折行开关」：`view.toggle-line-wrap` 与 `view.toggle-code-block-wrap`。
两条命令的作用域 SHALL 为 `global`，实现 SHALL 落在装配层（`src/main.ts`），折行的能力与状态归属 SHALL 在
`src/editor.ts`；翻转的语义与作用面 SHALL 按 `editor-live-preview` 的「折行开关的瞬态口径」与「折行口径与
配置来源」两条 requirement（应用运行期的瞬态口径、立即生效、全体会话一致、不落盘、不持久化）。

两条命令 SHALL 默认**不绑键**，并 SHALL 登记进默认不绑键清单（`src/keys.ts` 的 `KEYLESS_COMMAND_IDS`，见
「统一键位分发表」）。它们 MUST NOT 出现在 `KEY_BINDINGS` 里——本版不为折行占用任何物理键位。`[keys]` 配置
SHALL 能像其余命令一样把它们绑上键：两条 id 都在 `COMMAND_IDS` 里，故不会走到「未知命令」的拒绝路径；
`Keymap.attach` 的校验是「绑定 → 有实现」，绑定后即生效。

作用域取 `global` 而非 `editor` 的理由 SHALL 记录在实现处（命令记录的注释）与 `doc` 语义里：命令作用于
应用运行期的显示口径（窗口级对象，与 `tab.*`、`toc.toggle` 同族），焦点在文件树 / 搜索框 / 浮层里时同样应能
切换。命令 id 前缀因此取 `view.` 而不是 `editor.`——本仓的既有约定是 `editor.` 前缀属于编辑器作用域命令
（作用域由命令清单派生，`applyKeyOverrides` 只认清单不认前缀），前缀与作用域 MUST NOT 互相矛盾。由此带来
的边界 SHALL 如实记录：`global` 作用域意味着模态面板 / 浮层持有焦点时这两条命令同样命中——这不与「面板
打开期间编辑键不穿透」的保证冲突，那条保证针对会改文档的 `editor` 命令，而这两条只改显示状态、MUST NOT
碰文档（对应 scenario 见 `editor-live-preview` 的「折行开关的瞬态口径」）。

本项目没有「按命令 id 取 doc」的通用通道：`doc` 只存在于**绑定**对象上（`KeyBinding.doc`，
`src/keys.ts:187-202`），默认不绑键的命令因此在 `KEY_BINDINGS` 里没有可读的 doc。面板对未绑定行显示的是
面板自带的通用说明串（`src/bindings-panel.ts:93-103`），故本 requirement MUST NOT 依赖「命令的 doc 字段」
来让未绑定行自解释，而是要求该通用串覆盖「默认不占键位」这一成因（见「键位查看面板」）。两条命令 SHALL
落进既有「全局」分组，MUST NOT 新增分组（分组标题是文案交付物；不新增分组即不动既有分组标题条目）。

已知边界（如实记录）：未配置 `[keys]` 时这两条命令没有可触发路径——本仓键位层不支持多段 chord（含空白的
键位被拒），也没有 Emacs `M-x` 那样的通用命令入口，而 Lumir 现在还没有 `M-x`。因此本 requirement 的验收面
是「能绑上并真的生效」，而「不配置也能用到」不在本版范围内。另：本版不为翻转提供 toast 播报或常驻指示
（理由与替代落点见 change `line-wrap-options` 的 proposal 与 design），因此验收断言 MUST NOT 依赖任何
提示文本，只能看文档呈现与配置文件的字节。

#### Scenario: 装配期对账不因新增命令而失效

- **WHEN** 装配应用（构造分发器并注入命令实现）
- **THEN** 表内仍无重复绑定、每条绑定都有归属命令与来由；两条折行命令在默认不绑键清单里、不在绑定表里；
  清单无幻影 id、与绑定表无交集；装配不抛错

#### Scenario: 配置绑定后真的能触发

- **WHEN** 配置 `{"keys": {"Ctrl-j": "view.toggle-line-wrap"}}` 后启动应用（⌃J 是默认表里的空位），在打开的
  文件上按下该键
- **THEN** 触发的是折行翻转——不出「未知命令」warning、不是无反应：折行呈现立即变化（**全部标签页**
  同步，含当时不在前台的那些；文件级与代码块级各按自己的口径，见 `editor-live-preview` 的「折行渲染与
  代码块横滚容器」）；MUST NOT 依赖 toast 或指示文本判断（本版没有它们）

#### Scenario: 面板列出两条命令并标注未绑定

- **WHEN** 不在任何 `[keys]` 覆盖下按 `⌘/` 打开键位面板
- **THEN** 「全局」分组里出现 `view.toggle-line-wrap` 与 `view.toggle-code-block-wrap` 两行，键位列显示
  「未绑定」，说明列能读出成因（默认不占键位、可用 `[keys]` 绑定）；面板不新增分组

### Requirement: 字号步进命令与默认键位

字号步进 SHALL 由统一键位表分发三条全局命令：`view.text-scale-up`、`view.text-scale-down`、
`view.text-scale-reset`。三者 SHALL 进 `NON_TAB_GLOBAL_COMMAND_IDS`（作用域因此机械派生为 `global`——
焦点在左栏 / 搜索框 / 浮层 / 面板里时同样命中），MUST NOT 取 `editor.` 前缀（本仓 `editor.` 前缀 =
编辑器作用域命令，前缀与作用域 MUST NOT 互相打脸）。命令实现 SHALL 落在装配层，能力（运行期字号真源
与施加）SHALL 落在编辑器模块。

默认键位 SHALL 是 mac 惯例的一组：`⌘=` 与 `⌘+`（同一物理键的两种字符形态）→ `view.text-scale-up`、
`⌘−` → `view.text-scale-down`、`⌘0` → `view.text-scale-reset`。四条绑定 SHALL 各自附来由说明（表即
文档）；同一命令有多条绑定是表内既有形态（撤销命令既有两条别名），不构成冲突。三条命令默认都有绑定，
因此 `KEYLESS_COMMAND_IDS` SHALL 保持不变（MUST NOT 把它们登记为「默认不绑键」）。

键位占用 SHALL 由三条独立来源核实并写进实现说明：① 表内（`src/keys.ts` 即真源，无 `Cmd-=` /
`Cmd-+` / `Cmd--` / `Cmd-0`）；② 原生菜单 accelerator 集合（muda 的预置项 = ⌘C / ⌘X / ⌘V / ⌘Z / ⇧⌘Z /
⌘A / ⌘M / ⌃⌘F / ⌘H / ⌥⌘H / ⌘W / ⌘Q，不含这三个键）；③ 系统级（三者不是 macOS 的预置菜单键）。

**键位通路唯一性**：MUST NOT 启用 Tauri 的 webview 缩放热键（`zoom_hotkeys_enabled`）——它在表外
自注册一条 keydown 通路、接管同一批键（`⌘=` / `⌘+` / `⌘−` / `⌘0`），且不出现在生效表与键位面板里、
不可由 `[keys]` 重绑。任何整体缩放能力（若将来立项）SHALL 经统一键位表的命令实现，MUST NOT 走该开关。

绑定写法 SHALL 与运行期事件 token 同源，并 SHALL 有单测钉住静默失配风险：减号键的 token 形态是
`Cmd--`（MUST NOT 写 `Cmd-Minus`——只有含 Alt 的组合才按物理键判定，写错形态不会报错、只会永远不命中）；
`⌘⇧=` 在真机上的字符形态归一到 `Cmd-+`。四条绑定 SHALL 都是单段、无空白，因此用户可用 `[keys]`
重绑 / 解绑（MUST NOT 采用含空白的多段 chord 作默认键位——那会让用户无法重绑）。

#### Scenario: 默认键位命中

- **WHEN** 焦点在编辑器内按 `⌘=`（或 `⌘+`）、按 `⌘−`、按 `⌘0`
- **THEN** 分别触发放大一档、缩小一档、回到配置字号——三条命令经统一分发器执行，行为与
  `typography` 的「字号步进的运行期口径」逐条一致

#### Scenario: 焦点不在编辑器内同样命中

- **WHEN** 焦点在左栏文件树（或键位面板 / 搜索框）上按 `⌘=`
- **THEN** 字号同样放大一档（作用域为 `global` 的绑定与焦点无关）

#### Scenario: 可重绑与解绑

- **WHEN** 在 `[keys]` 里把 `⌘=` 重绑到别的键、或把 `⌘0` 解绑
- **THEN** 重绑后新键生效、原键不再触发放大；解绑后该命令在键位面板里显示为未绑定并给出成因说明
  （既有面板口径），其余两条命令不受影响

#### Scenario: 键位通路唯一

- **WHEN** 在默认配置下检查生效表与运行期按键通路
- **THEN** `⌘=` / `⌘+` / `⌘−` / `⌘0` 各只有一条归属（统一键位表），页面上不存在第二处消费同一批键的
  监听（Tauri 的 webview 缩放热键未启用）；键位面板如实列出这四条绑定

#### Scenario: 无孤儿命令对账不变

- **WHEN** 对账 `COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` 三者
- **THEN** 三条新命令都有默认绑定、不在默认不绑键清单里；清单内容与新增前一致（三项对账的判据不放松）

### Requirement: 主题切换命令（view.theme-cycle）

主题切换 SHALL 由统一键位表分发一条全局命令：`view.theme-cycle`（循环 light → dark → eink →
light，行为定义见 `ui-design-system` 的「三主题与主题选择」）。它 SHALL 进
`NON_TAB_GLOBAL_COMMAND_IDS`（作用域因此机械派生为 `global`——焦点在左栏 / 搜索框 / 浮层 /
面板里时同样命中），MUST NOT 取 `editor.` 前缀（本仓 `editor.` 前缀 = 编辑器作用域命令，
前缀与作用域 MUST NOT 互相打脸）。命令实现 SHALL 落在装配层（`src/main.ts`）。

默认键位 SHALL 是 `⌘⇧T`（语义取「T = Theme」；⌘ 系归 mac 惯例），绑定 SHALL 附来由说明
（表即文档）。键位占用 SHALL 由三条独立来源核实并写进实现说明：① 表内（`src/keys.ts` 即
真源，⌘⇧ 系现有 ⇧⌘Z（重做）与 ⇧⌘O（toc.toggle）两条，⌘⇧T 不在其中）；② 原生菜单 accelerator 集合（muda 的预置项 = ⌘C / ⌘X /
⌘V / ⌘Z / ⇧⌘Z / ⌘A / ⌘M / ⌃⌘F / ⌘H / ⌥⌘H / ⌘W / ⌘Q，不含 ⌘⇧T）；③ 系统级（⌘⇧T 不是
macOS 的预置菜单键；浏览器「重开标签页」语义不适用于本应用）。该命令默认有绑定，因此
`KEYLESS_COMMAND_IDS` SHALL 保持不变（MUST NOT 把它登记为「默认不绑键」）。

绑定写法 SHALL 与运行期事件 token 同源（`Cmd-Shift-T`），且 SHALL 是单段、无空白——用户可
用 `[keys]` 重绑 / 解绑（MUST NOT 采用含空白的多段 chord 作默认键位，那会让用户无法重绑）。

#### Scenario: 默认键位命中

- **WHEN** 焦点在编辑器内按 `⌘⇧T`
- **THEN** 主题按 light → dark → eink 循环切到下一档，经统一分发器执行，行为与
  `ui-design-system` 的「运行期切换即时生效」一致

#### Scenario: 焦点不在编辑器内同样命中

- **WHEN** 焦点在左栏文件树（或键位面板 / 搜索框）上按 `⌘⇧T`
- **THEN** 主题同样切换一档（作用域为 `global` 的绑定与焦点无关）

#### Scenario: 可重绑与解绑

- **WHEN** 在 `[keys]` 里把 `⌘⇧T` 重绑到别的键、或把 `view.theme-cycle` 解绑
- **THEN** 重绑后新键生效、原键不再触发切换；解绑后该命令在键位面板里显示为未绑定并给出
  成因说明（既有面板口径）

#### Scenario: 无孤儿命令对账不变

- **WHEN** 对账 `COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` 三者
- **THEN** 新命令有默认绑定、不在默认不绑键清单里；清单内容与新增前一致（三项对账的判据
  不放松）

### Requirement: 表格全屏查看命令——table.toggle-fullscreen

系统 SHALL 提供命令 `table.toggle-fullscreen` 承担「打开 / 关闭当前表格的全屏遮罩」，命令 id SHALL 为
`table.toggle-fullscreen`，作用域 SHALL 为 `global`，**默认不绑键**并 SHALL 登记进默认不绑键清单
（`src/keys.ts` 的 `KEYLESS_COMMAND_IDS`）——「默认不占键位」是要签字的决定：本版没有证据表明它是
高频动作，用户按需经 `[keys]` 绑定（M180 折行开关先例）。实现 SHALL 落在装配层（`src/main.ts`），
遮罩能力本体 SHALL 在自己的模块（`src/table-fullscreen.ts`）。

命令 SHALL 带命中条件（`when`）：遮罩已打开时命中（此时命令 = 关闭，toggle）；否则 caret 落在一张
当前渲染为 grid 的表内、或该表的滚动容器持有焦点时命中（打开）。命中条件不满足时 SHALL NOT 消费
事件（不 `preventDefault`），同名按键在别处照旧走原生路径。条件 SHALL 由**命令级门**
（`KeymapContext.commandGate`，`src/keys.ts`）承担：绑定层的 `when` 只拿得到事件、拿不到编辑器
状态（「caret 在不在某张渲染为 grid 的表内」需要 EditorState），而 `[keys]` 覆盖产出的绑定也没有
`when` 字段（`applyKeyOverrides` 只换「键 → 命令」的对应）——条件是命令实现方的判定位，键位层只
留一个可选的钩子。作用域取 `global` 而非 `editor` 的理由
SHALL 记录在绑定来由里：遮罩打开时焦点在遮罩内（不在编辑器内容区内），`editor` 作用域会让
「再执行一次同一命令关闭」失效（`toc.toggle` 同款理由）。

该命令 SHALL 进 `COMMAND_IDS` 与 `GLOBAL_COMMAND_IDS`，因此 `[keys]` 配置 SHALL 能像其余命令一样
对它绑定 / 重绑 / 解绑，`app.describe-bindings` 面板 SHALL 自动列出它——默认不绑键时该行显示
「未绑定」并说清成因与下一步（既有 D66 口径：默认不占键位 → 可用 `[keys]` 绑定），MUST NOT 让
命令从视野里消失。

遮罩自己的就地键（`Esc` 关闭、`Tab` 留驻）SHALL NOT 进本表：表的不变量是「一个 token 一条绑定」，
`Esc` 已被 `editor.widget-escape`（带 `when` 条件）占用；遮罩内就地消费 + 阻止默认行为，使 window
上的分发器对已消费事件让路——不构成同一物理键的第二条分发映射。

#### Scenario: 表的不变量在新命令登记后仍成立

- **WHEN** 装配应用（构造分发器并注入命令实现），并对账 `COMMAND_IDS`、`KEY_BINDINGS` 与
  `KEYLESS_COMMAND_IDS` 三者
- **THEN** 表内无重复绑定、每条命令恰好满足「有绑定」或「在默认不绑键清单里」之一、清单里没有
  `COMMAND_IDS` 之外的 id、清单与绑定表无交集，装配不抛错

#### Scenario: 默认不绑键时面板与配置都能看到它

- **WHEN** 不在任何 `[keys]` 覆盖下按 `⌘/` 打开键位面板；另一轮用 `[keys]` 给
  `table.toggle-fullscreen` 绑一个组合后再按 `⌘/`
- **THEN** 第一轮面板里有该命令一行、键位列显示「未绑定」并注明「默认不占键位，可经 `[keys]`
  绑定」；第二轮该命令对应的键位显示为新绑定，且绑定后命令在表内命中条件满足时生效

#### Scenario: 命中条件不满足时不消费事件

- **WHEN** caret 在表外（普通段落）时执行该命令对应的键位
- **THEN** 事件不被消费（原样留给原生路径），文档与选区不变，遮罩不出现

### Requirement: 块级复制命令——block.copy

系统 SHALL 提供命令 `block.copy` 承担「复制 caret 所在的块（表格或代码块）的内容到剪贴板」，
命令 id SHALL 为 `block.copy`，作用域 SHALL 为 `editor`，**默认不绑键**并 SHALL 登记进默认不绑键清单
（`src/keys.ts` 的 `KEYLESS_COMMAND_IDS`）——「默认不占键位」是要签字的决定：用户按需经 `[keys]` 绑定
（M180 折行开关 / M240 表格全屏同一先例）。

作用域取 `editor` 而非 `global`：与 `table.toggle-fullscreen` 取 `global` 的理由不同——那条命令要在
遮罩持焦（焦点不在编辑器内容区）时仍能关闭，复制没有第二种焦点状态，且命中判据本身要求 caret 在编辑器里，
故 MUST NOT 放权到 `global`。

命令 SHALL 带命中条件：caret 落在一张**当前渲染为 grid** 的 pipe table 内，或落在一个围栏 / 缩进代码块内时
命中；命中条件不满足时 SHALL NOT 消费事件（不 `preventDefault`），同名按键在别处照旧走原生路径。
条件 SHALL 由命令级门（`KeymapContext.commandGate`）承担——理由与 `table.toggle-fullscreen` 逐条相同
（绑定层的 `when` 拿不到编辑器状态，`[keys]` 覆盖产出的绑定也没有 `when` 字段）。
两条判据 SHALL 都取自语法树与表格模型（MUST NOT 读 DOM），复制内容口径 SHALL 与触发钮逐字相同
（表格 = 源码切片含表头分隔行；代码块 = 纯内容不含围栏行与语法缩进）。

该命令 SHALL 进 `COMMAND_IDS`，因此 `[keys]` 配置 SHALL 能像其余命令一样对它绑定 / 重绑 / 解绑，
`app.describe-bindings` 面板 SHALL 自动列出它——默认不绑键时该行显示「未绑定」并说清成因与下一步
（既有 D66 口径），MUST NOT 让命令从视野里消失。

#### Scenario: 表的不变量在新命令登记后仍成立

- **WHEN** 装配应用（构造分发器并注入命令实现），并对账 `COMMAND_IDS`、`KEY_BINDINGS` 与
  `KEYLESS_COMMAND_IDS` 三者
- **THEN** 表内无重复绑定、每条命令恰好满足「有绑定」或「在默认不绑键清单里」之一、清单里没有
  `COMMAND_IDS` 之外的 id、清单与绑定表无交集，装配不抛错

#### Scenario: 命中条件不满足时不消费事件，且不复制任何东西

- **WHEN** caret 在普通段落里执行该命令对应的键位（同一会话里此前已成功复制过一次块）
- **THEN** 事件不被消费（原样留给原生路径）、文档与选区不变、剪贴板保持上一次的内容、
  不出现成功 toast；随后在同一份文档的表格内执行同一键位，剪贴板变为该表的源码——
  后一步是前一步的反面证据，保证前一步的「无变化」不是「键没送到」的同义反复

#### Scenario: 默认不绑键时面板与配置都能看到它

- **WHEN** 不在任何 `[keys]` 覆盖下按 `⌘/` 打开键位面板；另一轮用 `[keys]` 给 `block.copy`
  绑一个组合后再按 `⌘/`
- **THEN** 第一轮面板里有该命令一行、键位列显示「未绑定」并注明「默认不占键位，可经 `[keys]` 绑定」；
  第二轮该命令对应的键位显示为新绑定，且绑定后在命中条件满足时真的复制成功（剪贴板变化 + 成功 toast）

### Requirement: 代码块全屏查看命令——code-block.toggle-fullscreen

系统 SHALL 提供命令 `code-block.toggle-fullscreen` 承担「打开 / 关闭当前代码块的全屏遮罩」，
命令 id SHALL 为 `code-block.toggle-fullscreen`，作用域 SHALL 为 `global`，**默认不绑键**并 SHALL
登记进默认不绑键清单（`src/keys.ts` 的 `KEYLESS_COMMAND_IDS`）——「默认不占键位」是要签字的决定：
本版没有证据表明它是高频动作，用户按需经 `[keys]` 绑定（M180 折行开关先例）。
实现 SHALL 落在装配层（`src/main.ts`），遮罩能力本体 SHALL 在自己的模块
（`src/code-block-fullscreen.ts`）；鼠标入口（代码块 hover 触发钮）SHALL 由渲染层承担，
命令入口与它 MUST NOT 各写一份命中判定。

命令 SHALL 带命中条件（`when`）：遮罩已打开时命中（此时命令 = 关闭，toggle）；否则编辑器 caret
落在一块代码块内、或该块的块级横滚容器持有焦点时命中（打开）。命中条件不满足时 SHALL NOT 消费
事件（不 `preventDefault`），同名按键在别处照旧走原生路径。条件 SHALL 由**命令级门**
（`KeymapContext.commandGate`，`src/keys.ts`）承担——绑定层的 `when` 只拿得到事件、拿不到编辑器
状态（「caret 在不在代码块内」「折行口径下容器存不存在」都需要 `EditorState`），而 `[keys]` 覆盖
产出的绑定也没有 `when` 字段。作用域取 `global` 而非 `editor` 的理由 SHALL 记录在绑定来由里：
遮罩打开时焦点在遮罩内（不在编辑器内容区内），`editor` 作用域会让「再执行一次同一命令关闭」失效
（`toc.toggle` / `table.toggle-fullscreen` 同款理由）。

该命令 SHALL 进 `COMMAND_IDS` 与 `GLOBAL_COMMAND_IDS`，因此 `[keys]` 配置 SHALL 能像其余命令一样
对它绑定 / 重绑 / 解绑，`app.describe-bindings` 面板 SHALL 自动列出它——默认不绑键时该行显示
「未绑定」并说清成因与下一步（既有 D66 口径），MUST NOT 让命令从视野里消失。

遮罩自己的就地键（`Esc` 关闭、`Tab` 留驻）SHALL NOT 进本表：表的不变量是「一个 token 一条绑定」，
`Esc` 已被 `editor.widget-escape`（带 `when` 条件）占用；遮罩内就地消费 + 阻止默认行为，使 window
上的分发器对已消费事件让路——不构成同一物理键的第二条分发映射。浮层内的滚动 SHALL 走原生路径，
MUST NOT 为它新增绑定。

#### Scenario: 表的不变量在新命令登记后仍成立

- **WHEN** 装配应用（构造分发器并注入命令实现），并对账 `COMMAND_IDS`、`KEY_BINDINGS` 与
  `KEYLESS_COMMAND_IDS` 三者
- **THEN** 表内无重复绑定、每条命令恰好满足「有绑定」或「在默认不绑键清单里」之一、清单里没有
  `COMMAND_IDS` 之外的 id、清单与绑定表无交集，装配不抛错

#### Scenario: 默认不绑键时面板与配置都能看到它

- **WHEN** 不在任何 `[keys]` 覆盖下按 `⌘/` 打开键位面板；另一轮用 `[keys]` 给
  `code-block.toggle-fullscreen` 绑一个组合后再按 `⌘/`
- **THEN** 第一轮面板里有该命令一行、键位列显示「未绑定」并注明「默认不占键位，可经 `[keys]`
  绑定」；第二轮该命令对应的键位显示为新绑定，且绑定后命令在表内命中条件满足时生效

#### Scenario: 命中条件不满足时不消费事件

- **WHEN** caret 在代码块外（普通段落）时执行该命令对应的键位；另在 code 模式（非 md 文件）内
  执行同一次
- **THEN** 两种情形下事件都不被消费（原样留给原生路径），文档与选区不变，遮罩不出现

### Requirement: 界面语言切换命令（view.language-cycle）

界面语言切换 SHALL 由统一键位表分发一条全局命令：`view.language-cycle`（在 `zh` / `en` 两档之间切换，行为定义见 `ui-language` 的「运行期语言切换与单一施加点」与「语言切换入口与指示钮」）。它 SHALL 进 `NON_TAB_GLOBAL_COMMAND_IDS`（作用域因此机械派生为 `global`——焦点在左栏 / 搜索框 / 浮层 / 面板里时同样命中），MUST NOT 取 `editor.` 前缀（本仓 `editor.` 前缀 = 编辑器作用域命令，前缀与作用域 MUST NOT 互相打脸）。命令实现 SHALL 落在装配层（`src/main.ts`），并与设置页的界面语言设置项共用同一条切换路径；本 change 保留该命令与默认键位 ⌘⇧L（删除的只是 modeline 的语言指示钮）。

默认键位 SHALL 是 `⌘⇧L`（语义取「L = Language」；⌘ 系归 mac 惯例），绑定 SHALL 有一条来由说明——`doc` 字段指向文案表的键，文本本身归文案表（节点 1 裁决后键位来由纳入语言面，见 `ui-language` 的「文案真源与运行时文案表」）。键位占用 SHALL 由三条独立来源核实并写进实现说明：① 表内（`src/keys.ts` 即真源，⌘⇧ 系现有 `Cmd-Shift-z`（重做）、`Cmd-Shift-o`（`toc.toggle`）与 `Cmd-Shift-T`（`view.theme-cycle`）三条，`Cmd-Shift-L` 不在其中）；② 原生菜单 accelerator 集合（muda 预置项 = ⌘C / ⌘X / ⌘V / ⌘Z / ⇧⌘Z / ⌘A / ⌘M / ⌃⌘F / ⌘H / ⌥⌘H / ⌘W / ⌘Q，不含 ⌘⇧L）；③ 系统级（⌘⇧L 不是 macOS 预置菜单键）。该命令默认有绑定，因此 `KEYLESS_COMMAND_IDS` SHALL 保持不变（MUST NOT 把它登记为「默认不绑键」）。

绑定写法 SHALL 与运行期事件 token 同源（`Cmd-Shift-L`），且 SHALL 是单段、无空白——用户可用 `[keys]` 重绑 / 解绑（MUST NOT 采用含空白的多段 chord 作默认键位，那会让用户无法重绑）。

#### Scenario: 默认键位命中

- **WHEN** 焦点在编辑器内按 `⌘⇧L`
- **THEN** 语言在 `zh` / `en` 之间切换，经统一分发器执行，行为与 `ui-language` 的「运行期语言切换与单一施加点」一致

#### Scenario: 焦点不在编辑器内同样命中

- **WHEN** 焦点在左栏文件树（或键位面板 / 搜索框 / 浮层）上按 `⌘⇧L`
- **THEN** 语言同样切换（作用域为 `global` 的绑定与焦点无关）

#### Scenario: 可重绑与解绑

- **WHEN** 在 `[keys]` 里把 `⌘⇧L` 重绑到别的键、或把 `view.language-cycle` 解绑
- **THEN** 重绑后新键生效、原键不再触发切换；解绑后该命令在键位面板里显示为未绑定并给出成因说明（既有面板口径）；设置页的界面语言设置项仍然可用（它是另一条同源入口）

#### Scenario: 无孤儿命令对账不变

- **WHEN** 对账 `COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` 三者
- **THEN** 新命令有默认绑定、不在默认不绑键清单里；清单内容除新增这一条外与新增前一致（三项对账的判据不放松）

### Requirement: 对话面板唤起命令（harness.toggle）

harness 对话面板的唤起 / 收起 SHALL 由统一键位表分发一条全局命令：`harness.toggle`（**在旁侧 pane 打开 / 收起 harness**——无第二 pane 时自动分栏、默认宽度比 harness:文档 pane = **1:1**（canonical 定义见 `pane-layout` 的「harness pane」）；已有第二 pane 时其文档标签并入另一 pane 后换位；行为定义见 `harness` 的「对话面板」、`pane-layout` 的「harness pane」与 `ui-design-system` 的「应用骨架布局」）。它 SHALL 进 `NON_TAB_GLOBAL_COMMAND_IDS`（作用域因此机械派生为 `global`——焦点在左栏 / 搜索框 / 浮层里时同样要能唤起；面板打开时焦点在面板输入框里，不在 contentDOM 内，再按 SHALL 能收起），MUST NOT 取 `editor.` 前缀（本仓 `editor.` 前缀 = 编辑器作用域命令，前缀与作用域 MUST NOT 互相打脸）。命令实现 SHALL 落在装配层（`src/main.ts`），并与标题栏的面板 toggle 钮共用同一条 toggle 路径。

默认键位 SHALL 是 `⌘⇧A`（语义取「A = Agent」；⌘ 系归 mac 惯例），绑定 SHALL 有一条来由说明——`docKey` 指向文案表 D345，文本本身归文案表。键位占用 SHALL 由三条独立来源核实并写进 D345 正文：① 表内（`src/keys.ts` 即真源，⌘⇧ 系现有 `Cmd-Shift-z`（重做）、`Cmd-Shift-o`（`toc.toggle`）、`Cmd-Shift-T`（`view.theme-cycle`）、`Cmd-Shift-L`（`view.language-cycle`）四条，`⌘⇧A` 不在其中）；② 原生菜单 accelerator 集合（muda 预置项，清单见 `src/keys.ts` 文件头 M149 段）不含 ⌘⇧A；③ 系统级（macOS 不预置 ⌘⇧A，Finder 的「应用程序」快捷键只在 Finder 窗口作用域）。该命令默认有绑定，因此 `KEYLESS_COMMAND_IDS` SHALL 保持不变（MUST NOT 把它登记为「默认不绑键」）。

绑定写法 SHALL 与运行期事件 token 同源（`Cmd-Shift-A`），且 SHALL 是单段、无空白——用户可用 `[keys]` 重绑 / 解绑（MUST NOT 采用含空白的多段 chord 作默认键位，那会让用户无法重绑）。

#### Scenario: 默认键位命中

- **WHEN** 焦点在编辑器内按 `⌘⇧A`
- **THEN** harness 在旁侧 pane 打开或收起（无第二 pane 时自动分栏），经统一分发器执行

#### Scenario: 焦点不在编辑器内同样命中

- **WHEN** 焦点在左栏文件树（或键位面板 / 搜索框 / 浮层 / 面板输入框）上按 `⌘⇧A`
- **THEN** 面板同样唤起 / 收起（作用域为 `global` 的绑定与焦点无关）

#### Scenario: 可重绑与解绑

- **WHEN** 在 `[keys]` 里把 `⌘⇧A` 重绑到别的键、或把 `harness.toggle` 解绑
- **THEN** 重绑后新键生效、原键不再触发切换；解绑后该命令在键位面板里显示为未绑定并给出成因说明（既有面板口径）；标题栏的面板 toggle 钮仍然可用（它是另一条同源入口）

#### Scenario: 无孤儿命令对账不变

- **WHEN** 对账 `COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` 三者
- **THEN** `harness.toggle` 有默认绑定、不在默认不绑键清单里；三项对账的判据不放松

### Requirement: 编辑器命令按活跃 pane 解析

编辑器命令的分发 SHALL 从「装配期把单例 `editor.commands` 摊平进全局命令表」改为
「分发时按**活跃 pane** 解析该 pane 的 `editor.commands`」——每个编辑器命令的实现
MUST NOT 在装配期绑定到某一个 pane 的闭包，活跃 pane 切换后同一命令 SHALL 作用于新的
活跃 pane。活跃 pane 的定义与跟随面见 `pane-layout` 的「活跃编辑器 pane 与焦点解耦」。

editor 作用域的判定（`isEditorEvent`）SHALL 泛化为「事件目标落在**任一**编辑器 pane 的
contentDOM 内（含其中的 widget）」；MUST NOT 保留「等于唯一编辑器 contentDOM」的单例判定。
本次泛化 MUST NOT 放宽 editor 作用域到任意焦点：焦点落在内容区之外的 chrome 上时，
editor 作用域的键 SHALL 照旧不命中（「活跃 pane 不随 chrome 焦点漂移」由活跃 pane 语义承担，
不由作用域放宽承担）。

统一键位分发表的不变量 SHALL 逐条不因本改造而改变：分发仍只有 window keydown 一条路径、
一个 token 一条绑定、每条绑定有归属命令与来由、`COMMAND_IDS` / `KEY_BINDINGS` /
`KEYLESS_COMMAND_IDS` 三者对账、归一化后重复绑定装配期失败、孤儿命令装配期拦下。
对本 requirement 而言「不变」的含义 SHALL 如实记录：单 pane 下全部键位行为与 pane 化之前
逐语义一致（活跃 pane 恒为唯一 pane，解析结果与单例闭包等价）。

#### Scenario: 焦点在哪个 pane，editor 命令就作用于哪个 pane

- **WHEN** 双 pane（A | B），焦点在 B 的 contentDOM，依次按 ⌃A（行首）、⌃K（kill 行）、
  ⌘Z（撤销）
- **THEN** 三个命令都作用于 B 的前台文档；A 的文档、选区、撤销栈逐字节不变

#### Scenario: 活跃 pane 切换后同一键作用于新 pane

- **WHEN** 双 pane，焦点在 A 按 ⌃K 杀掉一行；随后点击 B 的 contentDOM，再按 ⌃K
- **THEN** 第一次 ⌃K 作用于 A 的文档，第二次作用于 B 的文档；kill 槽按 `pane-layout`
  「会话所有权」的全局单例口径跨 pane 生效

#### Scenario: editor 作用域判定落在任一 pane 的 contentDOM

- **WHEN** 双 pane，焦点在 B 的 contentDOM 内的一个块级横滚 widget 上，按 editor 作用域的键
  （如 ⌃A）
- **THEN** 命令经同一分发器执行并作用于 B（widget 焦点委托同一命令层的既有口径不变）；
  A 的 contentDOM 同样在该作用域判定内——焦点在 A 的等价 widget 上按同一键 SHALL 作用于 A

#### Scenario: 焦点在 chrome 上 editor 作用域照旧不命中

- **WHEN** 双 pane，焦点在文件树（或大纲浮层 / 搜索框）里，按 ⌃A
- **THEN** 编辑器状态（两个 pane 的选区与文档）都保持不变，该按键不由本层接管
  （editor 作用域的边界与 pane 化之前一致）

#### Scenario: 单 pane 下行为与现状逐语义一致

- **WHEN** 单 pane 下打开文档，对全部既有 editor 作用域键逐一操作（移动 / 删除 / kill-yank /
  撤销 / 扩选 / 列表缩进 / goto-line）
- **THEN** 每个命令的行为与 pane 化之前逐语义一致（视觉场景与单测照绿，零基线更新）

#### Scenario: 装配期对账不因路由改造而放松

- **WHEN** 装配应用（构造分发器并注入命令实现），并对账 `COMMAND_IDS` / `KEY_BINDINGS` /
  `KEYLESS_COMMAND_IDS` 三者
- **THEN** 表内无重复绑定、每条命令恰好满足「有绑定」或「在默认不绑键清单里」之一、无孤儿
  命令；对账判据与 pane 化之前逐字相同（MUST NOT 因「实现改为运行时解析」而放松）

### Requirement: 侧栏开关命令与默认键位

侧栏的收起与展开 SHALL 由统一键位表分发**同一条**命令 `view.toggle-sidebar`（一次按下 = 切换当前
状态：可见则收起、收起则展开），MUST NOT 拆成「显示」「隐藏」两条命令。该命令 SHALL 进
`NON_TAB_GLOBAL_COMMAND_IDS`（作用域因此机械派生为 `global`——焦点在编辑器、文件树、搜索框、浮层
或 harness composer 内时同样命中），MUST NOT 取 `editor.` 前缀。命令实现 SHALL 落在装配层，收起 /
展开的几何与焦点语义见 `ui-design-system` 的「应用骨架布局」（本增量不重复定义）。

默认键位 SHALL 是 `⌘B`。该命令有默认绑定，因此 SHALL NOT 登记进 `KEYLESS_COMMAND_IDS`；绑定 SHALL
附来由说明（表即文档）。键位占用 SHALL 由三条独立来源核实并写进实现说明：① 表内（`src/keys.ts`
即真源，现表无 `Cmd-b`；`Ctrl-b` 是 `editor.cursor-backward`，作用域 `text`，与 ⌘ 系不构成同一物理
组合）；② 原生菜单 accelerator 集合（`Menu::default()` 的预置项里唯一被截获的 ⌘ 系项是 `CloseWindow`
的 ⌘W，自建项只有 ⌘Q）；③ 系统级（macOS 不给 ⌘B 预置系统菜单项）。

绑定写法 SHALL 与运行期事件 token 同源（`Cmd-b`：单段、无空白，无 Alt，因此按字符判定即可，
MUST NOT 写成需要物理键判定的形态），用户 SHALL 能用 `[keys]` 重绑 / 解绑；重绑后原键 MUST NOT
再触发切换，解绑后键位面板 SHALL 显示该命令未绑定并给出成因说明。

#### Scenario: 默认键位在任意焦点下往返切换

- **WHEN** 侧栏可见时按 ⌘B（焦点分别在编辑器、文件树条目、harness composer 内各测一次）
- **THEN** 侧栏收起；再按一次 ⌘B 侧栏展开并回到收起前的宽度——三处焦点下行为一致（`global` 作用域）

#### Scenario: 可重绑与解绑

- **WHEN** 在 `[keys]` 里把 `view.toggle-sidebar` 重绑到另一组合，或把它解绑
- **THEN** 重绑后新组合生效、⌘B 不再切换；解绑后 ⌘B 无操作，键位面板里该命令显示未绑定并给出成因
  说明

#### Scenario: 不产生第二条分发通路

- **WHEN** 检查键位表与装配层
- **THEN** 侧栏切换只经 `view.toggle-sidebar` 一条命令分发；MUST NOT 存在裸 window 监听、原生菜单项
  或 Tauri 预置开关承担同一动作（同一物理键只有一条绑定是表的不变量）

### Requirement: 快速打开命令与默认键位

按路径快速打开文件 SHALL 由统一键位表分发**同一条**全局命令 `app.quick-open`（能力与输入面见
`quick-open` 的「快速打开的唤起与输入面」），MUST NOT 拆成「打开输入面」「打开文件」两条命令，
也 MUST NOT 存在第二条唤起通路（裸 window 监听、编辑器 keymap、原生菜单项）。该命令 SHALL 进
`NON_TAB_GLOBAL_COMMAND_IDS`（作用域因此机械派生为 `global`——焦点在编辑器、文件树、搜索框、
浮层或 harness composer 内时同样命中），MUST NOT 取 `editor.` 前缀。命令实现 SHALL 落在装配层。

默认键位 SHALL 是 `⌘P`。该命令有默认绑定，因此 SHALL NOT 登记进 `KEYLESS_COMMAND_IDS`；绑定
SHALL 附来由说明（表即文档）。键位占用 SHALL 由三条独立来源核实并写进实现说明：① 表内
（`src/keys.ts` 即真源，现表无 `Cmd-p`；`⌘O` 已归 `vault.switcher`、`⌘F` 已归 `app.search-open`、
`⌘⇧O` 已归 `toc.toggle`）；② 原生菜单 accelerator 集合（tauri 2.12.4 的 `Menu::default()` 在
macOS 上 File 子菜单只有 `CloseWindow`，muda 0.20.0 的预置加速键表里没有 `KeyP`；本应用自建菜单项
只有 `⌘Q`）；③ 系统级 / webview 层（macOS 不把 ⌘P 预置为系统菜单键；打印是应用自建的菜单项，本
应用没有打印能力）——第 ③ 条的 webview 层结论 SHALL 由真机按键断言复核，MUST NOT 只凭推理落章。

绑定写法 SHALL 与运行期事件 token 同源（`Cmd-p`：单段、无空白、无 Alt，按字符判定即可），用户
SHALL 能用 `[keys]` 重绑 / 解绑；重绑后原键 MUST NOT 再唤起，解绑后键位面板 SHALL 显示该命令未
绑定并给出成因说明。MUST NOT 采用含空白的多段 chord 作默认键位（那会让用户无法重绑——`[keys]`
的覆盖层至今拒绝多段 chord，见本 capability「键位配置覆盖」与「界面语言切换命令」的同款判词）。

输入面自己的键（`Enter` / `Escape` / `⌃G` / `↑` / `↓` / `⌃N` / `⌃P`）MUST NOT 进 `KEY_BINDINGS`：
表内一个 token 只能有一条绑定，且输入框持焦时事件目标在浮层里（不在编辑器内容区内），`editor` /
`text` 作用域的绑定不命中；这些键由输入面就地消费，两处不构成同一物理键的第二条分发路径。
`⌘P` 本身是 chord，分发器的可编辑宿主守卫只拦无修饰键的打字键，因此输入面打开期间再按 `⌘P`
仍会到达命令层——命令实现 SHALL 把这一态处理成「收起输入面」。

#### Scenario: 默认键位在三处焦点下命中

- **WHEN** 焦点分别在编辑器内容区、文件树条目、harness composer 内各按一次 `⌘P`
- **THEN** 三处都打开快速打开的输入面（`global` 作用域与焦点无关）；输入面打开时再按一次
  `⌘P` 收起

#### Scenario: 可重绑与解绑

- **WHEN** 在 `[keys]` 里把 `app.quick-open` 重绑到另一组合，或把它解绑
- **THEN** 重绑后新组合生效、`⌘P` 不再唤起；解绑后 `⌘P` 无操作，键位面板里该命令显示未绑定并
  给出成因说明

#### Scenario: 三项对账不放松

- **WHEN** 对账 `COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` 三者
- **THEN** 新命令有默认绑定、不在默认不绑键清单里；清单内容除既有条目外与新增前一致（无孤儿
  命令、清单与绑定表无交集）

#### Scenario: 无第二条分发通路

- **WHEN** 检查键位表与装配层
- **THEN** 快速打开只经 `app.quick-open` 一条命令分发；MUST NOT 存在裸 window 监听、原生菜单项或
  Tauri 预置项承担同一动作

### Requirement: 设置面板入口（app.settings-open）

应用 SHALL 提供命令 `app.settings-open`，作用域 `global`，默认绑定 `⌘,`。该命令 SHALL 进
`KEY_BINDINGS` 与 `GLOBAL_COMMAND_IDS`，因此 `[keys]` 配置 SHALL 能像其余命令一样对它重绑或
解绑；其 `doc` 字段 SHALL 写明默认键位的来由与冲突核对。键位占用 SHALL 由三条独立来源核实并
写进实现说明：① 表内（`src/keys.ts` 为真源，现表无 `Cmd-,`；`Ctrl-,` 亦未占用，二者是不同
token）；② 原生菜单 accelerator 集合（tauri `Menu::default()` 的 app 子菜单只含 About /
Services / Hide / HideOthers / ShowAll / Quit，无 Preferences 项；自建项只有 `CmdOrCtrl+Q`）；
③ 系统级（`⌘,` 是 macOS 的「设置」约定键，不是被系统菜单预占的组合）。

命令实现 SHALL 落在装配层（`src/main.ts`），打开 / 关闭同一个设置面板（打开态再触发即关闭，
与 `app.describe-bindings` 同一条开合语义）。

应用菜单 SHALL 增加「设置…」项，点击 SHALL 经既有 `MENU_COMMAND_EVENT` 交回前端同一命令层
执行。该菜单项 MUST NOT 自带 accelerator：菜单若占 `⌘,`，`[keys]` 重绑之后原键仍会经菜单
触发，等于第二套键位——与 Undo / Redo 菜单项让出 `⌘Z` 同一条纪律。菜单结构假设不成立时
SHALL 整体跳过该项并留下可诊断的告警，MUST NOT 静默产生半改造的菜单。

面板的关闭键（`Escape`）SHALL 由面板在模态遮罩上就地消费，MUST NOT 为同一物理组合在统一
键位表之外注册第二条分发绑定（与键位查看面板同一纪律）。

#### Scenario: 默认键位开合

- **WHEN** 设置面板关闭时按 `⌘,`，再按一次 `⌘,`
- **THEN** 第一次打开面板，第二次关闭面板；关闭后焦点回到打开前的元素

#### Scenario: 可重绑与解绑

- **WHEN** 在 `[keys]` 里把 `app.settings-open` 重绑到另一组合，或把它解绑
- **THEN** 重绑后新组合生效、`⌘,` 不再打开设置；解绑后 `⌘,` 无操作，键位面板（`⌘/`）里该
  命令显示「未绑定」并给出成因；菜单项仍在，点击照常打开面板（菜单不承担键位语义）

#### Scenario: 菜单与命令层同源

- **WHEN** 点击应用菜单「设置…」
- **THEN** 打开同一个设置面板（与 `⌘,` 同一命令实现）；菜单项本身没有 accelerator，
  `[keys]` 重绑后菜单点击行为不变、原键不再触发

#### Scenario: 菜单结构变化时降级

- **WHEN** tauri 升级后 app 子菜单结构不再匹配既有假设
- **THEN** 「设置…」项整体跳过、菜单保持默认结构，并输出可诊断告警；`⌘,` 与命令仍可用

### Requirement: 跳转到指定行与行号可见面（editor.goto-line）

编辑器 SHALL 提供「按行号定位」的能力，命令 id 为 `editor.goto-line`，实现 SHALL 落在编辑器内核（`src/editor.ts` 的 commands 记录），并 SHALL 经统一键位表（`src/keys.ts` 的 `KEY_BINDINGS` + 分发器）分发——MUST NOT 另开旁路（编辑器 keymap、`domEventHandlers`、裸 window 监听各注册一份同一物理组合，是「统一键位分发表」点名的漂移形态）。

默认键位 SHALL 是 `⌥G`，token MUST 写 `Alt-KeyG`：含 Alt 的组合按物理键（`KeyboardEvent.code`）判定——macOS 的 Alt 层替换字符（⌥G 的 `event.key` 是 `©`），`e.key` 判不出用户按的是哪个键（与既有的 `Alt-KeyV` / `Alt-KeyD` / `Alt-KeyB` / `Alt-KeyF` 同款口径）。键位占用 SHALL 按三条独立来源核实（表内 / 原生菜单 accelerator / macOS 系统级），结论 SHALL 写在绑定对象的 `doc` 与实现处注释里（表即文档）。作用域 SHALL 随命令归属机械派生为 `editor`（命令 id 属编辑器内核组，前缀与作用域 MUST NOT 互相打脸）：`⌥G` 是「⌥ 系 Emacs 键位集」（M132）的成员，与 ⌃N/⌃P/⌃F/⌃B/⌃E、⌥V、⌥D、⌥⌫ 同族。绑定 SHALL 可经 `[keys]` 重绑 / 解绑：默认键位是单段、无空白，配置层的形态校验因此放行（含空白的 chord 会被拒，见本 requirement 末尾的已知边界）。

行号口径 SHALL 在 md 与只读 code 模式下是**同一条**：计数单位是 `view.state.doc` 的**源文档逻辑行**（硬换行分隔、1 基、总行数 = `doc.lines`），软换行（视觉行）MUST NOT 参与计数——因此两个模式跳到的行号都与各自 gutter 显示的行号一致。**两个模式的行号 gutter 在场 SHALL 由同一个开关决定**：`[ui] line_numbers` 的 `"on"` / `"off"` 两档（默认 `"off"`；启动真源、运行期切换与持久化的口径见「行号开关命令（view.toggle-line-numbers）」条），取值由 Rust 侧闭集合校验；md 与只读 code MUST NOT 各自再判一套档位，也 MUST NOT 存在「code 恒常显」的例外。**上述两档与 ⌥G 临时档都只在「该文档 pane 有带路径标签」时才成立**（change fix-no-tab-empty-state-nov27）：任一文档 pane 没有带路径标签（含单 pane 与分栏的无标签 pane，即空工作区）时 MUST NOT 显示行号 gutter，`"on"` 档与 ⌥G 打开期间都不例外；有带路径标签进入后按本档恢复。**空工作区没有可跳转的文档：`⌥G` MUST NOT 打开跳转输入条（焦点在空态 region 上时不打开），焦点留在原处；有路径文档——含只读 / 尚未装载等异常会话——行为不变。**判据 SHALL 是 per-pane 的 `hasTabs`（与标签条 / 空工作区同一定义），并与两个开关合成在**同一个纯函数**里（`src/line-numbers.ts` 的 `gutterVisible`），`src/editor.ts` 的 `gutterExtensions()` 是唯一消费者——别处 MUST NOT 另写一份「无标签 ⇒ 无 gutter」的表达式。`"on"` 下 gutter SHALL 常驻在场、与跳转输入条无关；`"off"` 下 gutter SHALL 在文档打开时不在场，唯一例外是**跳转输入条打开期间 SHALL 临时在场**（md 与 code 一致），输入条收起（Enter / Escape / `⌃G` / `focusout` 到浮层之外 / 前台会话切换）时 SHALL 卸除。gutter 在场时装的是同一套 `lineNumbers()`（行号即源文档逻辑行号），当前行的行号 SHALL 有高亮（`highlightActiveLineGutter`，只给行号加底、MUST NOT 改正文行的底色）。**装 / 卸 gutter 的几何 SHALL 按窗口分两档**：① md 的任意窗口宽度、以及 code 左侧余量足以容纳 gutter 的窗口（判据取 1200px 定窗）——正文列仍居中、行号贴正文列左缘且不被裁切，开关瞬间 `.cm-content` 的实测 rect 逐值不变；② code 左侧余量不足的窗口——允许正文列左移一个 gutter 宽，但 MUST NOT 出现横向滚动、MUST NOT 裁切行号，正文从 gutter 右缘起排（边界见 design §4.2）。触发命令 SHALL 呈现一个小浮层输入条：输入框 SHALL 预填当前行号（1 基）并全选，SHALL 只接受数字字符（其余按键在输入框内不产生字符），并 SHALL 显示文档总行数（`共 M 行`）——输入条与 gutter 是行号可见面的两处；modeline 的 meta 段仍只给总行数，行号开关的指示钮是新增的独立 requirement（`ui-design-system` 的「行号指示钮」），MUST NOT 把行号读数塞进 meta。

确认（Enter）SHALL 把光标移到第 n 行行首并把该行滚到视口居中：落点 SHALL 复用编辑器既有的 1-based 行定位原语（`revealLine`，其滚动口径与 `editor.recenter`、wikilink 锚点跳转同为 `scrollIntoView` 的 `y:"center"`），MUST NOT 另写一套落点算式。完成后焦点 SHALL 交还编辑器（后续按键落回文本上下文）。整条路径 MUST NOT 改动文档（ADR 0003 §3）、MUST NOT 进撤销栈、MUST NOT 改 dirty、MUST NOT 触发写盘。

数字的解释与钳制 SHALL 只有一条规则：输入的数字按 `[1, 总行数]` 钳制后的值即落点（Emacs `goto-line` 的 `(forward-line (1- line))` 到头即停口径：越界不报错、停在文档边界）；解析不出数字（空串）时 SHALL 按预填值解释，因此空输入 + Enter 是「停在当前行」。取消（Escape 或 `⌃G`）SHALL 收起输入条且不动光标、不动选区、不动文档；焦点离开输入条（focusout 到浮层之外）与前台会话发生切换（切标签 / 被外部打开请求置换）SHALL 同样收起且**不跳转**——落点行号只对打开时的那份文档有意义，MUST NOT 跨会话跳转。输入条打开期间再按同键 SHALL 就地消费为无操作（不重复打开、不清空已输入内容、不把 Alt 层字符打进输入框）。

输入条自己的键（Enter / Escape / `⌃G` / `⌥G`）MUST NOT 进 `KEY_BINDINGS`：表内一个 token 只能有一条绑定，Escape 已归 `editor.widget-escape`（带 `when` 条件），这些键由输入条就地消费——理由与既有的搜索面板 / 大纲浮层 / vault 切换器同款（作用域判定看事件目标是否在 contentDOM 内，而输入条持有焦点时事件目标在浮层里，表内绑定不命中，两处不构成同一物理键的第二条分发路径）。

已知边界（如实记录，MUST NOT 当成缺陷回头修）：① 焦点不在编辑器内容区时 `⌥G` 不命中（`editor` 作用域的既有边界，与 ⌃N 一族相同）；② 不做 Emacs 的 `goto-line-history`（行号历史）与 `goto-line` 的 `push-mark` 回跳（本仓 v0 无 mark ring）；③ 不做 `M-g` 家族的其它成员（`M-g c` 按字符位置、`M-g TAB` 按列）；④ 输入面只有行号一种语法，不做百分比 / 字符位置 / 列的输入形式；⑤ md 的 gutter 在**被块级替换覆盖的源行**上没有行号（frontmatter 区块恒缺——它始终是一个块级 replace widget；块级数学 / mermaid 在该块因光标落进其内部而回退为源码时补上）——这是 CM 的 gutter 对 widget 行块的默认行为，本 change 不为它新增 `lineNumberWidgetMarker` 提供者；⑥ 行号开关可在运行期切换（`view.toggle-line-numbers`，见该条），但切换只改 gutter 的在场，不改本命令的落点 / 钳制 / 取消语义；`"off"` 下只有跳转输入条能临时带出 gutter，除此之外没有第三个行号可见面。

IME 确认拍（WebKit end-first）SHALL 走 `src/ime-keys.ts` 的共享确认窗：`compositionend` 之后确认窗内的无修饰 `Enter` MUST NOT 确认跳转、MUST NOT 收起输入条，MUST NOT `preventDefault`；确认窗外的 `Enter` SHALL 保持本条既有的确认与落点行为。

#### Scenario: 表的不变量与三条来源的冲突核对

- **WHEN** 装配应用（构造分发器并注入命令实现），并对 `⌥G` 的三条来源逐条复核
- **THEN** 表内无重复绑定、`editor.goto-line` 既有实现也不在默认不绑键清单里，装配不抛错；`Alt-KeyG` 是表内新 token（与 ⌥V / ⌥D / ⌥B / ⌥F 的既有 token 不同）；原生菜单 accelerator 集合里没有 ⌥G（预置项里唯一的 ⌥ 系是 ⌥⌘H）；macOS 系统级不占用 ⌥G——三条结论各自在绑定对象的 `doc` 里可读

#### Scenario: md 模式跳到指定行

- **WHEN** 打开一个 md 文档，按 `⌥G`，在输入条里键入 `n`（`n` 在 `[1, 总行数]` 内）后按 Enter
- **THEN** 光标落在第 `n` 行的行首（不是第 `n` 个视觉行、不是第 `n` 个字符），该行滚到视口居中，且第 `n` 行在 gutter 里的行号就是 `n`（`"off"` 档下 gutter 因输入条在场而临时在场，见「行号 gutter 的两档与跳转临时档」）；文档逐字节不变、dirty 不变、没有写盘；随后按键落在编辑器上（焦点已交还）

#### Scenario: 行号 gutter 的两档与跳转临时档

- **WHEN** 以 `[ui] line_numbers` 的 `"on"` / `"off"` 分别启动应用，各自打开同一份 md 文档（含 frontmatter 区块）与一个只读 code 文件，并在每份文档上按一次 `⌥G` 再收起
- **THEN** `"on"`：md 与 code 的 gutter 都常驻在场，行号 = 源文档逻辑行号（1 基、与 `doc.lines` 同口径）、当前行的行号有高亮而正文行底色不变，输入条的开 / 关不改变在场；`"off"`（默认）：md 与 code 在文档打开时都没有 gutter，按 `⌥G` 后两种模式的 gutter 都临时在场，输入条收起后都重新消失；几何按窗口分两档（与本条 P3 的 `⌥G` 命令口径一致）：md 任意宽度与 code 左侧余量充足的宽窗下正文列仍居中、行号贴正文列左缘且不被裁切、开关瞬间 `.cm-content` 的实测 rect 逐值不变；code 左侧余量不足的窄窗允许正文列左移一个 gutter 宽，但 MUST NOT 出现横向滚动、MUST NOT 裁切行号（边界见 design §4.2 / §10.1）；frontmatter 区块覆盖的源行没有行号（块级替换折成 widget 行块的既有边界）

#### Scenario: 无带路径标签的文档 pane 没有行号（含 ⌥G 临时档）

- **WHEN** `[ui] line_numbers = "on"`，依次观察：① 单 pane 的无标签空工作区；② 分栏后无标签的空 pane；随后在空 pane 打开一份带路径文档
- **THEN** ① 与 ② 都没有行号 gutter（`on` 档不覆盖 per-pane 的「无标签」条件）；空工作区没有可跳转的文档，`⌥G` MUST NOT 打开跳转输入条（焦点在空态 region 上时不打开，输入条总会显示的「共 N 行」因此不在场）；打开文档后，该 pane 立即按 `"on"` 档恢复行号，行号与源文档逻辑行号一致；全程 MUST NOT 改动文档、dirty、选区或阅读位置

#### Scenario: 取值由配置装载、非法值回落、旧键退场

- **WHEN** 配置文件里 `[ui] line_numbers` 缺失 / 取 `"on"` / 取 `"off"` / 取档外值（如 `"toggle"`）；另一轮写入已退场的 `[ui] markdown_line_numbers`
- **THEN** 缺失时按默认 `"off"` 生效且不产生 warning；取两档内任一值时按该档生效；取档外值时回落 `"off"` 并产生一条人话 warning（与 `ui.theme` 同款）；旧键不参与生效值、不迁移、不双读，携带**非 `null` 值**时只产生一条「该键已退场」的 warning，显式 `null` 与缺席同义、不产生 warning。运行期切换归「行号开关命令（view.toggle-line-numbers）」条：切换即时生效并回写本键，不再是「装载时读一次」的瞬态口径

#### Scenario: code 模式与 md 模式同一行号口径

- **WHEN** 以只读 code 模式打开一个非 md 文件，按 `⌥G` 键入 `n` 后按 Enter；随后把同一份内容以 md 模式打开，重复同一动作（分别在 `"on"` 与 `"off"` 两档下各跑一轮）
- **THEN** 每轮两次落点都是同一行的同一位置（第 `n` 行行首），且与各自模式 gutter 里该行的行号一致（`"on"` 下两模式 gutter 常驻；`"off"` 下两模式的 gutter 在输入条打开期间临时在场，见「行号 gutter 的两档与跳转临时档」）；文档逐字节不变（只读保证不因本命令放宽）；模式只改呈现，不改行号口径

#### Scenario: 输入条预填当前行号与总行数

- **WHEN** 光标停在第 `k` 行时按 `⌥G`
- **THEN** 输入框已预填 `k`（全选态，键入即替换）、提示行显示 `共 M 行`（`M` = `doc.lines`）；输入框只接受数字字符（键入字母不产生字符，输入串仍是原值）

#### Scenario: 越界与零值的钳制

- **WHEN** 在总行数为 `M` 的文档里分别输入 `M + 10` 与 `0`（或直接清空后输入 `0`）后按 Enter
- **THEN** 前者的落点是第 `M` 行（最后一行）的行首、后者是第 1 行的行首；两次都不报错、不加提示、不阻塞，文档逐字节不变

#### Scenario: 空输入、取消与失效路径

- **WHEN** 打开输入条后分别：① 直接按 Enter；② 按 Escape；③ 再打开一次按 `⌃G`；④ 再打开后点浮层之外的区域；⑤ 再打开后按 `⌘1` 切到另一个标签
- **THEN** ① 落在打开时的当前行（无位移，预填值的含义）；② ③ ④ 收起输入条、光标与选区与文档全部不变；⑤ 收起且**不跳转**（前台文档已换，落点行号对它无意义）

#### Scenario: 打开期间再按同键无操作

- **WHEN** 输入条已打开、输入框里已有内容时按下 `⌥G`
- **THEN** 输入条不重复打开、已输入内容不被清空、也没有 Alt 层字符（`©`）被打进输入框；随后仍可正常键入数字并按 Enter 完成跳转

#### Scenario: [keys] 重绑与解绑

- **WHEN** 配置 `{"keys": {"Ctrl-j": "editor.goto-line"}}` 后启动并按 `⌃J`；再以 `{"keys": {"Alt-KeyG": null}}` 启动并按 `⌥G`
- **THEN** 前者照常打开输入条（重绑生效）；后者不打开输入条、该按键落回原生路径（解绑生效）；其余默认绑定逐条不变

#### Scenario: 键位面板与命令清单一致

- **WHEN** 按 `⌘/` 打开键位查看面板
- **THEN** 生效表里出现 `⌥G → editor.goto-line` 一行（带绑定对象的来由说明）；经 `[keys]` 重绑后该行显示用户配置的键位与「用户配置重绑」来由；命令不在「未绑定」行里（它有默认绑定）

### Requirement: 行号 gutter 的右键复制（`{path}:{line}`，随行号开关在场）

在 md 与只读 code 模式下，当行号 gutter（`lineNumbers()`）实际安装且可见时，用户在 gutter 的
可见面上右键，系统 SHALL 在指针位置弹出**复制菜单**，MUST NOT 在右键时直接写剪贴板。菜单项的
输出都是精确形式 `{path}:{line}`：花括号是占位说明，输出 MUST NOT 含字面花括号；路径与行号之间
只有一个 `:`，冒号两侧 MUST NOT 有空格或其它字符。行号 SHALL 在右键那一刻锁定，菜单打开期间
指针移动 MUST NOT 改变它；菜单所属文档在菜单开着时发生任何变化（键入编辑、外部改盘后的重载、harness 写入），菜单 SHALL 立即关闭（不执行任何项、不写剪贴板、不出反馈），锁定的行号因此不会被用于一份已经变了的文档。

菜单项 SHALL 按会话类型给出：

- **vault 内文档**有两项，顺序固定：「复制相对路径」输出 `{rel}:{line}`，`rel` 是会话的 `path`
  原样（vault 相对路径，与标签悬停提示 / 快速打开 / harness 路径链接同一份语义）；「复制绝对路径」
  输出 `{abs}:{line}`，`abs` SHALL 由文件树「复制完整路径」已有的唯一拼法（`vaultAbsolutePath`）
  从当前 vault 根与 `rel` 得到，MUST NOT 另拼一份。
- **vault 外只读文档**的会话 `path` 已是绝对路径，菜单 SHALL 只有「复制绝对路径」一项，输出
  `{path}:{line}`；MUST NOT 显示置灰或不可用的相对路径项，MUST NOT 把它改写成 vault 相对路径。

实现 MUST NOT 重写、补全、规范化会话 `path`；MUST NOT 为无路径文档编造路径。
无路径的空工作区没有 gutter、也没有本手势（见下面「无标签 pane 没有 gutter」Scenario）；实现的
失败兜底 MUST NOT 为无路径编造路径——该分支是防再犯的兜底，正常产品路径不可达。

行号口径 SHALL 与 gutter 显示的行号一致：计数单位是 `view.state.doc` 的**源文档逻辑行**（硬换行
分隔、1 基、总行数 = `doc.lines`），软换行（视觉行）MUST NOT 参与计数。右键落在 gutter 的某个
行号元素上时取该行；落在 gutter 的空白处（块级 widget 覆盖的源行没有渲染数字、首行上方或末行
下方的留白）时，按该垂直位置对应的源行处理，边界处自然钳到首行 / 末行。这是 gutter 的
`BlockInfo` 语义，MUST NOT 为它新增第二份「行号 → 位置」映射。

菜单 SHALL 遵循浮层统一键盘合同：打开即持焦、首项为游标；↑↓ 与 ⌃N / ⌃P 移动游标（到端钳制、
不环绕），Enter 执行游标项，Esc 与 ⌃G 关闭；点击项执行；点击菜单外或焦点移出时被动关闭。执行任一项
或关闭后菜单 SHALL 消失，焦点 SHALL 归还右键前的归属。菜单 SHALL 登记进浮层登记表与 Escape 层栈。

**作用行标记**：菜单开着期间，被右键的那一格行号（gutter 里该源行的行号元素）SHALL 换底色，让人看出菜单作用于哪一行；
底色 SHALL 取设计 token 层已有的编辑器选区带（`--sel-band`），文字取正文色（`--text`），MUST NOT 新增色值。
该底色 MUST 与普通行号格、以及当前行行号格（`--hover` 底）在 light / dark / eink 三主题下都可辨；右键的正好是
当前行时 SHALL 显示作用行底色。标记的在场期 SHALL 严格等于「菜单开着」：菜单确实弹出后才出现（无路径不弹菜单时
也不出现）；菜单以任一路径关闭——执行菜单项、Esc / ⌃G、点击菜单外、焦点移出（含窗口失焦后焦点落到别处）、
被下一次右键弹出的新菜单替换、菜单所属文档发生变化——SHALL 立即恢复，不残留；菜单开着时切到别的标签后再关闭菜单，切回时也 MUST NOT 残留。同一时刻至多一格带标记。标记只改颜色，MUST NOT 改变行号格
及相邻元素的盒几何（ui-design-system「状态切换不改变盒几何」）。gutter 滚动或重排（行号元素被复用）期间，标记
SHALL 保持在同一源行上；标记 MUST NOT 随文档改动挪到别的行。

右键、打开菜单、选择或取消 MUST NOT 修改文档内容、选区、dirty、撤销栈、模式、行号开关或阅读位置
（滚动位置与滚动快照）；MUST NOT 派发改动文档或选区的事务。唯一允许的事务是下面「作用行标记」的装 / 卸：
它只携带标记状态，不改文档、不改选区、不滚动、不进撤销栈。右键的 `mousedown` 默认行为（辅助键抢焦点）SHALL
被消费：`"off"` 档下由跳转输入条带出的临时 gutter 因此 MUST NOT 在菜单打开、移动游标、选择或
取消的过程中被卸除，跳转输入条 SHALL 保持打开，菜单关闭后焦点 SHALL 回到输入条（直到用户按
Escape 收起输入条）。原生的 `contextmenu` 默认行为 SHALL 被消费（不弹出浏览器 / 系统菜单）。

选择菜单项后，成功时 SHALL 复用既有 toast 机制（success tone）并逐字显示复制出去的串。剪贴板
不可用或写入被拒（权限拒绝）时，SHALL 给失败 toast 与一条 console 诊断线索；
MUST NOT 显示成功提示，MUST NOT 静默吞掉失败。成功与失败 MUST NOT 同时出现。仅打开菜单或取消
菜单 MUST NOT 写剪贴板、MUST NOT 出现成功 / 失败反馈。

本要求 MUST NOT 改变行号 gutter 的在场合同：`[ui] line_numbers` 的 `"on"` / `"off"` 两档语义与
`⌥G` 的跳转临时 gutter MUST 逐字不变（见「跳转到指定行与行号可见面」与「行号开关命令」两条），开关的
读取 / 回写时机也不变。右键能力只在 `lineNumbers()` 实际安装时存在；`"off"` 档且跳转输入条
未打开时没有 gutter，也就没有本手势（不弹菜单、不复制、不反馈）。**没有带路径标签的文档 pane 本来
就没有 gutter**（per-pane `hasTabs` 条件，见同两条），因此其原位置右键同样没有本手势——本要求不新增
第二处「无标签」判断。本要求 MUST NOT 新增命令、键位、配置项或持久化状态；菜单项 MUST NOT 超出
上述复制项；行号开关命令是另一条 requirement，不属本手势。

#### Scenario: md 模式首行 / 末行复制 vault 相对路径

- **WHEN** 打开一个 vault 内 md 文档（`ui.line_numbers = "on"`，路径含空格与中文），在行号 gutter 的第 1 行与末行上分别右键，各自在菜单里依次选择「复制相对路径」与「复制绝对路径」
- **THEN** 右键后只出现菜单（两项、顺序为相对在前），剪贴板此时不变、无 toast；选择后剪贴板分别是 `{rel}:1` / `{abs}:1` 与 `{rel}:{末行号}` / `{abs}:{末行号}`（`abs` 与文件树「复制完整路径」的输出逐字相同；路径逐字、1 基、无字面花括号）；每次选择出现 success tone 的成功提示且逐字包含复制出去的串；文档逐字节不变、dirty 不变、选区与滚动位置不变，原生右键菜单不出现

#### Scenario: code 模式首行 / 末行同一口径

- **WHEN** 打开一个只读 code 模式文本文件（`ui.line_numbers = "on"`），在行号 gutter 的首行与末行上右键并分别选择两项
- **THEN** 菜单项与输出口径同 md 场景（`{rel}:{n}` / `{abs}:{n}`），成功反馈与零副作用同 md 场景；行号与 gutter 显示的数字一致

#### Scenario: vault 外只读文档沿用绝对路径

- **WHEN** 通过快速打开打开一个 vault 外文件（只读会话，`ui.line_numbers = "on"`），在其行号 gutter 上右键
- **THEN** 菜单只有「复制绝对路径」一项（没有置灰的相对路径项）；选择后剪贴板以该文件的**绝对路径**起头并接 1-based 行号（`/…/name.md:1`），MUST NOT 改写成 vault 相对路径；文档仍只读、逐字节不变、不产生 dirty

#### Scenario: 剪贴板被拒时失败反馈、不假装成功

- **WHEN** 浏览器 / webview 拒绝 `navigator.clipboard.writeText`（权限被拒），用户在行号 gutter 上右键并选择任一菜单项
- **THEN** 出现失败 toast（含失败原因），MUST NOT 出现成功提示；剪贴板内容不变，文档、选区、dirty 与滚动位置均不变

#### Scenario: replace 块与软换行的源行号

- **WHEN** 文档含 frontmatter 块（块级 replace 覆盖的源行没有可见数字）与一条会折成多个视觉行的长行，分别在 frontmatter 的 gutter 空白处、后续正文的可见行号、长行的行号上右键并选择「复制相对路径」
- **THEN** frontmatter 空白处复制该块起始源行号（如 `{rel}:1`），后续正文复制实际源行号（如 `{rel}:5`），长行复制源逻辑行号（不是视觉行序号）；文档与选区不变

#### Scenario: 右键不产生撤销步，也不动阅读位置

- **WHEN** 在 code 模式文档上先键入一处修改（文档变 dirty），在行号 gutter 上右键并选择一项复制，随后按一次撤销；或文档已滚到非首屏位置时右键、用 Esc 取消菜单
- **THEN** 右键、选择与取消前后文档字节与 dirty 状态不变，剪贴板正确；一次撤销只撤销此前那次键入（回到键入前内容与 clean），不撤销右键（菜单没有制造历史步）；菜单不改变视口，切走再切回时非首屏位置按既有滚动快照恢复（不回篇首）

#### Scenario: `off` 档的临时 gutter 也能复制且不收起输入条

- **WHEN** `ui.line_numbers = "off"`（默认），打开 md 文档后按 `⌥G` 带出行号 gutter（跳转输入条持焦），在 gutter 第 1 行上右键，用 ↓ 与 Enter 选择「复制绝对路径」；再次右键后按 Esc 取消；对只读 code 文件重复同一动作
- **THEN** md 与 code 的剪贴板都是 `{abs}:1`（code 若在 vault 外则为其绝对路径 `:1`）并出现成功提示；整个过程跳转输入条保持打开，gutter 保持在场，菜单关闭后焦点回到输入条；取消菜单不写剪贴板、无 toast，且 Esc 只关菜单、不收起输入条；随后再按 `Escape` 输入条与 gutter 按既有合同收起

#### Scenario: 无标签 pane 没有 gutter、也没有本手势

- **WHEN** `ui.line_numbers = "on"`，关掉某文档 pane 的最后一个标签（或分栏得到一个空 pane），在原来的行号列位置右键；再在该 pane 打开一份带路径文档后重复
- **THEN** 空 pane 没有行号 gutter，原位置右键不弹复制菜单、不写剪贴板、不出现成功 / 失败反馈、不产生 console 诊断；打开文档后 gutter 按 `"on"` 档恢复，同一位置右键恢复复制菜单

#### Scenario: 开关关闭且输入条未打开时没有 gutter、也没有本手势

- **WHEN** `ui.line_numbers = "off"` 且跳转输入条未打开，打开 md 或 code 文档并在原 gutter 位置右键
- **THEN** 没有行号 gutter，也没有复制菜单、复制动作与成功 / 失败反馈；剪贴板不变；打开跳转输入条后临时 gutter 出现，此时右键复制菜单恢复可用

#### Scenario: 无路径文档不编造路径

- **WHEN** 某个 pane 的前台是空工作区（`path` 缺失、结构性只读），用户在原行号列位置右键（正常产品路径下没有 gutter，本 Scenario 只钉「不得编造路径」的兜底）
- **THEN** 没有本手势：不弹菜单、不写剪贴板、不出现成功 / 失败反馈、不产生 console 诊断；实现即使被防御性调用也 MUST NOT 输出 `undefined:{line}`、`: {line}` 或任何编造的路径

#### Scenario: 菜单开着时被右键的行号换底色，关闭即恢复

- **WHEN** `ui.line_numbers = "on"`，光标在第 1 行（该格行号带当前行底色），在 md 文档 gutter 的第 3 行上右键；随后分别以「点菜单项」「Esc」「⌃G」「点击菜单外的正文」「焦点移到菜单外（Tab）」五种方式关闭菜单，每种之前都重新右键第 3 行；再右键当前行（第 1 行）
- **THEN** 菜单开着时第 3 行行号格的计算底色等于 `--sel-band` 的现值、与普通行号格和当前行行号格都不同，其余行号格底色不变；每种关闭方式之后第 3 行行号格恢复普通行号格的底色；右键当前行时该格显示作用行底色而不是当前行底色，关闭后回到当前行底色；全程文档、选区、dirty、撤销栈与滚动位置不变，行号格的位置与尺寸不变

#### Scenario: 三主题都看得清；换行右键与 code 模式同一口径

- **WHEN** 分别在 light / dark / eink 主题下右键 md 与只读 code 文档的某一行行号；菜单开着时再右键另一行
- **THEN** 三主题、两模式下作用行格的底色都是各自主题的 `--sel-band` 值、与同主题普通行号格和当前行行号格可辨；再右键另一行时旧菜单关闭、旧行恢复，只有新行带标记（同一时刻至多一格）

#### Scenario: 菜单开着时文档变化，菜单关闭、标记清除

- **WHEN** 在 md 文档 gutter 第 3 行上右键（第 3 行带作用行底色），菜单开着时文档在第 3 行上方插入一行；分别以「键入编辑」「外部改盘后的自动重载」两种来源各做一轮
- **THEN** 每一轮菜单都立即关闭，剪贴板不变、无成功 / 失败提示；任何行号格都不再带作用行底色（既不留在第 3 行，也不跟着内容挪到第 4 行）

#### Scenario: 菜单开着时切标签，再关闭菜单，不残留标记

- **WHEN** 打开两份文档，在前台文档 gutter 第 3 行上右键后按 `⌃Tab` 切到另一份文档，再按 Esc 关闭菜单，然后切回原文档
- **THEN** 两份文档的行号格都不带作用行底色

### Requirement: 行号开关命令（view.toggle-line-numbers）

行号 gutter 的全局开关 SHALL 由统一键位表分发一条全局命令：`view.toggle-line-numbers`。它 SHALL
进 `NON_TAB_GLOBAL_COMMAND_IDS`（作用域因此机械派生为 `global`——焦点在左栏 / 搜索框 / 浮层 /
harness composer 内时同样命中），MUST NOT 取 `editor.` 前缀（本仓 `editor.` 前缀 = 编辑器作用域
命令，前缀与作用域 MUST NOT 互相打脸）。命令实现 SHALL 落在装配层（`src/main.ts`），并与
modeline 右段的行号指示钮共用同一条实现路径（见 `ui-design-system` 的「行号指示钮」）。

**配置与启动真源**：`[ui] line_numbers` SHALL 取 `"on"` / `"off"`（默认 `"off"`）字符串枚举，
取值由 Rust 侧闭集合校验；非法值 SHALL 回落 `"off"` 并产生一条人话 warning（与 `ui.theme`
同款）。启动装载 SHALL 读一次并施加到全部文档 pane。**施加只在有带路径标签的文档 pane 上呈现**
（change fix-no-tab-empty-state-nov27）：没有带路径标签的 pane（单 pane 未命名 scratch、分栏空
pane）MUST NOT 显示行号，`"on"` 档与 ⌥G 临时档都不例外；该 pane 打开带路径文档后按当前开关值
同一帧恢复。判据与「跳转到指定行与行号可见面（editor.goto-line）」条共用同一个 per-pane
`hasTabs` 维度与同一个纯函数，本命令 MUST NOT 另写第二处「无标签」判断。已退场的 `[ui] markdown_line_numbers`
MUST NOT 被读取为生效值、MUST NOT 迁移、MUST NOT 双读；它携带**非 `null` 值**时 SHALL 只产生
一条「该键已退场、取值被忽略」的启动 warning；显式 `"markdown_line_numbers": null` 与键缺席
同义，MUST NOT 告警。

**运行期单一真源**：`<html data-line-numbers="on|off">` SHALL 是运行期唯一生效面，唯一写入者
SHALL 是同一个施加函数（启动施加与运行期切换共用它）。命令与指示钮 MUST 从该属性读当前值，
MUST NOT 另存第三份「当前开关」状态。切换 SHALL 即时生效到**全部文档 pane 的全部会话**（含
后台标签、后台 pane 与非活跃会话），MUST NOT 要求重启或整窗 reload；切换只改 gutter 的在场，
MUST NOT 改动文档、选区、dirty、撤销栈、模式或阅读位置。

**持久化与失败降级**：切换 SHALL 经通用合并写通道把新值回写 `config.json` 的 `[ui] line_numbers`
（`config_set_ui_value`，其余字段逐键保留）。写回失败 SHALL NOT 阻塞或回滚运行期切换——开关保持
已切换状态，并以 toast 告知「重启后将回到配置文件值」，另记一条诊断日志（与 `ui.theme` /
`ui.language` 同一条降级口径）。开关是全局持久偏好，MUST NOT 按 pane、MUST NOT 按 vault。

**默认键位**：本命令 SHALL **默认不绑键**（change add-harness-new-session-key-jan01，Alex 2027-01-01
裁决：原默认键 `⌘⇧N` 让给 `harness.new-session`，见 `harness` 的「新建会话的键盘入口」），SHALL 登记进
`KEYLESS_COMMAND_IDS`，`KEY_BINDINGS` 里 MUST NOT 有指向本命令的默认绑定。命令本身 SHALL 保留：
鼠标入口是 modeline 行号指示钮；用户 SHALL 可经 `[keys]` 把任一单段组合（含 `⌘⇧N` 本身）绑到本命令，
绑定后作用域仍机械派生为 `global`。键位面板（`⌘/`）里本命令 SHALL 成行并标注「未绑定」（默认不绑键
的成因）。

**命令元数据**：`COMMAND_META` SHALL 收录本命令的标签与别名（键位面板与查找共用同一份元数据，
`COMMAND_IDS` 与 `COMMAND_META` 的键集相等由单测守住）。命令标签与指示钮文案 SHALL 走界面文案
表（`ui-language` 的取值列），`on` / `off` 是读数、不译文。

#### Scenario: 默认 off，两个模式都没有 gutter

- **WHEN** 配置文件没有 `[ui] line_numbers`（或显式为 `"off"`）并启动，分别打开一个 md 文档与一个只读 code 文件
- **THEN** 两种模式都没有行号 gutter；`<html data-line-numbers>` 为 `"off"`；modeline 行号指示钮的可见文本为 `off`；`⌥G` 仍能打开跳转输入条（临时 gutter 归「跳转到指定行与行号可见面」条）

#### Scenario: 无标签 pane 切开关仍不出行号

- **WHEN** 单 pane 空态 scratch（或分栏空 pane）时执行本命令（经 `[keys]` 绑定的键或指示钮）从 `off` 切到 `on`，再切回 `off`；随后在该 pane 打开一份带路径文档
- **THEN** 两次切换的属性、指示钮文本与配置回写照常变化，但空 pane 始终没有行号 gutter（`on` 档不覆盖 per-pane 的「无标签」条件）；打开文档后 `on` 档的行号立即出现在该 pane，再切 `off` 时随之消失；切换全程不改文档、dirty、选区或滚动位置

#### Scenario: 命令切换即时生效

- **WHEN** `[keys]` 把某个单段组合绑到本命令，焦点在编辑器内按该键（当前为 `off`）
- **THEN** md 与 code 的 gutter 立即出现、行号 = 源文档逻辑行号；`<html data-line-numbers>` 变为 `"on"`；指示钮文本同步变为 `on`；再按一次，gutter 立即消失、属性与钮文本回到 `"off"`；两次切换都不重启、不整窗 reload，文档字节 / dirty / 选区 / 滚动位置不变

#### Scenario: 开关与跳转临时 gutter 的交叉态

- **WHEN** ① 当前 `"on"`，按 `⌥G` 打开输入条后按绑定键切到 `"off"`，再收起输入条；② 当前 `"off"`，按 `⌥G` 打开输入条后按绑定键切到 `"on"`，再收起输入条
- **THEN** ① 切到 `"off"` 的瞬间 gutter 仍在场（输入条还开着），收起输入条后卸除；② 切到 `"on"` 后 gutter 保持在场，收起输入条后仍常驻（不因收起而消失）；两种顺序都不改变文档字节、选区与滚动位置

#### Scenario: 焦点不在编辑器内同样命中

- **WHEN** 焦点在左栏文件树、搜索框、大纲浮层或 harness composer 内按 `[keys]` 绑定到本命令的键
- **THEN** 开关照常切换（作用域为 `global` 的绑定与焦点无关），当前文档 pane 的 gutter 随之变化

#### Scenario: 指示钮与命令同一条实现

- **WHEN** 点击 modeline 右段的行号指示钮
- **THEN** 与按绑定键执行本命令产生逐项相同的效果（属性、gutter、钮文本、配置回写都相同）；没有任何键位绑定时钮仍可用（它是默认入口）

#### Scenario: 全部 pane 与后台会话同步

- **WHEN** 双 pane（各有一个 md 或 code 前台会话）时执行本命令；或切到标签 A 执行本命令后再切到后台标签 B
- **THEN** 两个 pane 的前台会话同时变化；切回后台标签 B 时它已是新状态（后台会话经 state 重配，不是切回时才补）

#### Scenario: 新 pane 继承当前值

- **WHEN** 当前为 `"on"` 时执行 `pane.split` 新建一个文档 pane，随后在该 pane 打开一份带路径文档；另在空 pane 阶段按一次 `⌥G`
- **THEN** 新 pane 在没有带路径标签时 MUST NOT 显示行号 gutter（per-pane `hasTabs=false` 压过全局 `"on"`，`⌥G` 的临时档也不例外——「继承当前值」在空态只承接到开关本身，不产生可见行号）；打开文档后，从该同步点起按 `"on"` 档显示 gutter，行号与既有 pane 同口径；空 pane 阶段的开关值与配置回写不受影响

#### Scenario: 重启后保持

- **WHEN** 切到 `"on"` 并成功回写后退出应用、再启动
- **THEN** 首帧装配置后，**有带路径标签的文档 pane** 的 md 与 code 都有 gutter，指示钮文本为 `on`——`config.json` 的 `[ui] line_numbers` 是启动真源；无标签的文档 pane 仍不显示行号（per-pane 条件不因重启而放宽）

#### Scenario: 写回失败不回滚

- **WHEN** 配置写通道失败（磁盘只读 / 权限拒绝）时执行本命令切到 `"on"`
- **THEN** gutter 保持在场、指示钮保持 `on`、`<html data-line-numbers>` 为 `"on"`；出现 toast 说明「已生效、未写入配置、重启后回落到配置文件值」，并记一条诊断日志；应用其他行为不受影响；再次切换照常工作

#### Scenario: 可重绑与解绑

- **WHEN** 默认配置下按 `⌘⇧N`；另一轮在 `[keys]` 里把某个组合（例如 `⌘⇧N` 本身）绑到 `view.toggle-line-numbers`
- **THEN** 默认配置下 `⌘⇧N` 不切换行号（它归 `harness.new-session`），键位面板（`⌘/`）里本命令显示「未绑定」并给出「默认不占键位」成因；绑定后该组合切换行号、作用域为 `global`（绑回 `⌘⇧N` 时该键只指向本命令，`harness.new-session` 随之无默认键）；两轮里指示钮都可用

#### Scenario: 旧键退场与非法值回落

- **WHEN** 配置文件写入 `[ui] markdown_line_numbers = "always"` 且没有 `line_numbers`；另一轮写入 `[ui] line_numbers = "toggle"`；第三轮写入 `"markdown_line_numbers": null` 且没有 `line_numbers`
- **THEN** 第一轮的行号开关为 `"off"`（旧键不参与生效值），并出现一条「`ui.markdown_line_numbers` 已退场、取值被忽略」的 warning；第二轮回落 `"off"` 并出现一条「取值非法」的 warning；第三轮为 `"off"` 且**不产生**任何关于旧键的 warning（显式 `null` 与键缺席同义）；三种情形都不影响 `last_vault` / `[editor]` / `[keys]` 等其它配置

#### Scenario: 无孤儿命令对账不变

- **WHEN** 对账 `COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` / `COMMAND_META` 四者
- **THEN** 本命令在 `COMMAND_IDS` 里、在 `COMMAND_META` 里有标签与别名、登记在默认不绑键清单（`KEYLESS_COMMAND_IDS`）里，`KEY_BINDINGS` 里没有指向它的绑定；键位面板的「全局」组里恰有一行（经 `NON_TAB_GLOBAL_COMMAND_IDS` 自动收纳，没有落进兜底「其他」组）并标注「未绑定」

### Requirement: 列表行缩进键与有序编号重排（TAB / SHIFT+TAB）

编辑器 SHALL 提供列表缩进命令 `editor.list-indent` 与 `editor.list-outdent`，默认绑定
`Tab` 与 `Shift-Tab`，scope `editor`，经统一键位表分发（命令 id 入 `COMMAND_IDS`，
绑定入 `KEY_BINDINGS` 并附来由；[keys] 配置可重绑 / 解绑，describe-bindings 面板渲染
生效表时自动收录）。编辑器内 TAB 的原生焦点遍历 SHALL 被接管（D1 裁决的知情代价）；
`Ctrl-Tab` / `Ctrl-Shift-Tab` 的标签切换绑定归一化后是与 `Tab` / `Shift-Tab` 不同的
token，两者 MUST 互不干扰。

**操作对象 SHALL 是行，不是列表项或子树**。命令 SHALL 把 `state.selection` 的全部 range
展开为行集：空选区取 head 所在行；非空选区取与选区相交的每一行，其中起始位置恰等于选区
终点的行（选区尾落在行首）MUST NOT 计入；多 range 取并集、按文档序去重。命令 MUST NOT 以
`main.head` 所在列表项代替选区；缩进 / 凸排 MUST NOT 写任何不在行集内的行。有序列表的编号
重排 SHALL 只改写受影响组内不在行集内的项（见下文「有序编号重排」），这是行集之外唯一的
写回面。行集内每行 SHALL 独立
判定归宿：取行首结构前缀（引用标记之后）位置向上 `resolveInner`，先命中
`FencedCode` / `CodeBlock` / `Table` / `HTMLBlock` 的行 MUST NOT 写；未命中 `ListItem` 的行
（普通段落、标题、引用正文）MUST NOT 写。命中 `ListItem` 的行按其在该项中的位置取步长。
**父项联动**：本项首行的父项（最近的祖先列表项）的 marker 行也在行集内时，目标列 SHALL 等于
该父项移动后的内容列——父项本行 marker 列 + 父项本次实际位移 + 父项内容列宽（父项内容列 − 父项 marker
列）；位移按 TAB 的插入空格数取正、SHIFT+TAB 的删除空格数取负，父项本次无编辑时记 0。父项
本次实际位移为 0 时，目标列 SHALL 等于本行当前所在的列——本行及其后代 MUST NOT 被单独写，
无论本行当前是否比父项内容列缩进得更深（本就行内多缩进的子项同样整条不动）。TAB 的
插入量 = 目标列 − 本行 marker 列，SHIFT+TAB 的删除量 = 本行 marker 列 − 目标列，任一步长 ≤ 0 时
该行 MUST NOT 写。父项不在行集内时按下列结构目标判定——「没有上一同级项或插入量 ≤ 0 时 MUST NOT
写」的现行裁决只在这里对首项 / 首子项生效；父项联动 MUST NOT 推广为「全选区统一步长」，也 MUST NOT
对父项未在行集内的首项给步长：

- **项首行**：TAB 的插入量 = 上一同级项的内容列 − 本行
  marker 列；没有上一同级项或插入量 ≤ 0 时该行 MUST NOT 写。**同级联动**（change fix-tab-sibling-follow-dec14）：
  上一同级项的 marker 行也在行集内且本次实际右移（位移 > 0）时，目标列 SHALL 改为上一同级项**移动后的 marker 列**
  （= 它的 marker 列 + 本次位移），两者 MUST 仍是同级项，同选的同级项 MUST NOT 落到上一项移动前的内容列而多缩一层；
  marker 后空白宽于上一层内容列宽时层级本就不变，联动只让两者 marker 对齐。上一同级项本次位移为 0（首项无嵌套目标）时仍按它的内容列嵌套。SHIFT+TAB 的删除量 = 本行 marker
  列 − 最近祖先项的 marker 列（无祖先项时目标列为 0），再按本行可删空白取小。
- **项内续行**：所属项的 marker 行本次在行集内且有实际位移时，插入 / 删除量 SHALL 等于该位移
  （续行跟随 marker 行，与下文「列位移定义」同一个 N）；否则插入 / 删除量
  = 所属项的内容列宽（内容列 − marker 列）。删除时同样按本行可删空白取小。

**列口径（change fix-list-tab-offset-dec14）**：本节的「列」SHALL 是绝对视觉列（tab 按 4 列制表位展开）。
「内容列」SHALL 是该项的 CommonMark 内容列（CommonMark §5.2）：marker 之后 1–4 列空白（空格或 tab）之后的列；
marker 之后空白超过 4 列或该行 marker 后无内容时取 marker 之后一列。TAB 缩进后的项首行 SHALL 在解析树里成为
上一同级项的子 `ListItem`，其 marker 列 MUST NOT 超过上一同级项内容列 + 3（否则成为缩进代码块）。

插入点 SHALL 在行首结构前缀之后（`>` 链与其后空白之后）；删除 MUST NOT 越过最内层 `>` 之后的
强制分隔空白，MUST NOT 触及 marker / 正文的第一个非空白字符。写入侧 MUST NOT 出现 tab 字符
（删除量按视觉列计：可删空白末尾的空格够删时只删空格，否则把整段可删空白重写为到目标列的空格，
MUST NOT 按字节截——行首含 tab 时删 N 字节可能删掉多于 N 列，层级跳级）；纯空白行 MUST NOT 写（不留下行尾空白）。

**列位移定义（change tab-shift-preserves-columns-dec14，Alex 2026-12-14 裁决 A）**：TAB / SHIFT+TAB 对一行的作用 SHALL 是把这一行
（及跟随移动的续行）的内容整体移动 N 列（N 为上文步长，TAB 取正、SHIFT+TAB 取负；编号重排的 marker 宽度变化计入该行
marker 之后字符的位移）。**不变量**：移动后，该行写入点（行首结构前缀末端）到正文第一个字符之间的每个字符
（marker、任务框、它们之后的空白所占的列与正文起点）的屏幕列 SHALL 恰好等于原列 ± N；写入点之前的引用前缀与缩进 MUST
不动。只有空格的行据此只在行首增删空格，结果与本定义之前逐字节相同；marker 之后（含任务框之后）含 tab 的空白段，
若在新起始列展开宽度会变，SHALL 重写为与原展开宽度相同的空格，其余情况 MUST NOT 改写。推论：项自身「marker 列到
内容列」宽度 SHALL 不变，首行正文 MUST NOT 因移动变成缩进代码块；紧接着的反向命令 SHALL 还原结构（每行 ListItem 链、
是否缩进代码块）与每行正文起点的列，文件 MUST NOT 被要求逐字节还原（tab 已换成等宽空格）。

写回 SHALL 遵守最小写回（ADR 0003 §3 铁律的编辑态推论；改写空白写法是 ADR 0013 第 4 条让步次序 2 的实例）：一次命令的 changes MUST 只含行首
空白区间、受影响有序项的 marker 数字段、本节的「标记宽度变化的后代同步」补偿，以及「列位移定义」要求的 marker 后空白段等宽重写；列表标记
字符、任务标记、bullet 标记与**未受影响组的源码编号 MUST NOT 改写**。有序列表的显示编号由
渲染层按 CommonMark 计算（各组以自身首项源码数字起算、组内递增，见 editor-live-preview 的
「有序列表显示编号遵循 CommonMark」）。

**有序编号重排（本 change 恢复并改写 M239 D2c）**：TAB / SHIFT+TAB 改变项首行的组归属后，
命令 SHALL 在同一事务内重排**受影响的有序列表组**：

- **受影响组** SHALL 按移动后的**最终结构**判定：最终组与对应旧组成员集合不同，或该组是
  本次 `indent` 新建的子列表。**对应旧组 SHALL 是最终组首项在移动前所属的组**（不是成员
  多数：缩进并入既有子列表、凸排回祖先组时，移动项可能多于目标原成员）；首项在旧树中不可得
  时才退回成员多数。只重排 `OrderedList`；`BulletList` 与未受影响的组 MUST NOT 改写。行模型
  不搬子树，缩进父项时未选中的子项会被解析器重挂到新组——这些行属于受影响组，SHALL 一并
  重排（否则出现 `1 / 3 / 4` 跳号）。
- **start**：本次 `indent` 新建的子列表首项 SHALL 为 `1`。其余受影响组：组内存在未移动的
  旧成员时，start SHALL 取对应旧组首项的源码数字（顶层 start>1、既有子列表非 1 起均保留），
  首项离开后由新的首项承接；组内**全部**成员都是本次移动项（跨类型凸排新建的组）时，start
  SHALL 取首项移动前的源码数字。组内第 `k` 项的目标编号 = `start + k − 1`，分隔符 `.` / `)`
  不变；已是目标编号的项 MUST NOT 产生 change。
- **并入既有子列表**：缩进目标父项（旧树的上一同级项）的**最后一个**子节点是同型列表且其
  首项 marker 列等于目标列时，并入该列表（追加到末尾）；否则另起新列表（首项 start 1）。
- **标记宽度变化的后代同步**：重排使某项 marker 宽度变化（`9.` ↔ `10.`）时，该项旧结构里的
  **所有**后代非空白行（不受是否选中限制）SHALL 在同一事务内平移相同的列数（CommonMark 4 列
  制表位口径，含 tab；正向追加空格、负向按制表位重写缩进段）；多个祖先覆盖同一行时 delta
  累加后写一次。后代行的引用层数 SHALL 按语法树的 `Blockquote` 祖先进数确定；围栏 / 缩进
  代码块里的 `>` 是 CodeText，MUST NOT 当作引用前缀、MUST NOT 在 `>` 之后写补偿。
- 未被上述规则覆盖的组、非列表文本与引用前缀 MUST 逐字节不变；MUST NOT 在保存链路重排、
  MUST NOT 全篇格式化。

一次 TAB / SHIFT+TAB SHALL 是单次 dispatch（带 `userEvent`），缩进 / 凸排、编号重排与后代
补偿 MUST 在同一个 `ChangeSet` 内；MUST NOT 显式重设选区（由 change mapping 平移）；⌘Z 一次
撤销 SHALL 还原整次编辑。

收口行为：行集内没有任何可写行（父项不在行集内的首项 TAB、顶层项 SHIFT+TAB、非列表行、代码块 /
表格 / HTML 块内、纯空白行）时命令 SHALL 不 dispatch——文档逐字节不变、不进撤销栈、dirty 不变、
焦点不跳出编辑器（「命中即消费」沿用「统一键位分发表」的既有纪律，MUST NOT 把按键放回原生路径）。
只读模式（非 md 文件）下两条命令 SHALL 一律不动文档；键位层与 IME 组合态的既有边界 MUST NOT
改变。

#### Scenario: 多行选区的 SHIFT+TAB 逐行凸排

- **WHEN** 在 `- a\n  - b\n    - c\n  - d` 上把光标移到第 2 行行首，向下扩选到第 4 行行尾
  后按 SHIFT+TAB
- **THEN** 三行各按归属项的结构步长删前导空白，得 `- a\n- b\n  - c\n- d`：`b` 与 `d` 各
  凸回顶层、`c` 凸一层仍留在 `b` 之下；未选中的第 1 行 `- a` 逐字节不变

#### Scenario: 反向选区得到同一行集与同一结果

- **WHEN** 在同一文档上把光标移到第 4 行行尾、向上扩选到第 2 行行首后按 SHIFT+TAB
- **THEN** 结果与正向扩选逐字节相同（行集由归一后的 `from` / `to` 导出，anchor 方向不影响）

#### Scenario: 选区尾落在行首不计入

- **WHEN** 从第 2 行行首选到第 4 行行首（终点恰在第 4 行第 1 列）后按 SHIFT+TAB
- **THEN** 只有第 2、3 行被处理，第 4 行逐字节不变

#### Scenario: TAB 只缩进选中行、不带子树

- **WHEN** 在 `- a\n- b\n  - b1` 的第 2 行（`- b`）内按 TAB（第 3 行 `  - b1` 未被选中）
- **THEN** 源码变为 `- a\n  - b\n  - b1`——只有 `b` 这一行增加了 2 空格；未选中的子项 `b1`
  逐字节不变（它因此变成 `b` 的同级项，这是「不带子树」的直接后果）

#### Scenario: 新子列表首项从 1 起，顶层后续项按新序前移

- **WHEN** 在 `1. a\n2. b\n3. c\n4. d\n5. e\n6. f\n7. g\n8. h` 上选中第 3–4 行后按 TAB
- **THEN** 源码变为 `1. a\n2. b\n   1. c\n   2. d\n3. e\n4. f\n5. g\n6. h`：新建子列表
  从 `1.` 起，顶层剩余项按新归属连续为 `1.`–`6.`；未受影响组之外的行逐字节不变

#### Scenario: 缩进并入既有子列表时保留该组 start

- **WHEN** 在 `1. a\n   3. x\n   4. y\n2. b` 上把光标放在第 4 行（`2. b`）按 TAB
- **THEN** 源码变为 `1. a\n   3. x\n   4. y\n   5. b`：`b` 并入既有子列表，该组 start 仍是
  首项的 `3`，`b` 取组内第 3 项；顶层只剩 `1. a`，逐字节不变

#### Scenario: 顶层 start>1 保留

- **WHEN** 在 `5. a\n6. b\n7. c` 上把光标放在第 2 行按 TAB
- **THEN** 源码变为 `5. a\n   1. b\n6. c`：顶层组 start 仍是 `5`，剩余 `c` 前移为 `6.`；
  新子列表首项 `b` 为 `1.`

#### Scenario: 受影响组的重复编号规范化为连续序号

- **WHEN** 在 `1. a\n1. b\n1. c` 上把光标放在第 2 行按 TAB
- **THEN** 源码变为 `1. a\n   1. b\n2. c`：新子列表首项为 `1.`，顶层剩余 `c` 写为 `2.`；
  未受影响的组不规范化

#### Scenario: 缩进父项时未选中的子项按最终组重排，不留跳号

- **WHEN** 在 `1. a\n2. b\n   3. c\n   4. d` 上把光标放在第 2 行（`2. b`）按 TAB
- **THEN** 源码变为 `1. a\n   1. b\n   2. c\n   3. d`：`b` 新建子列表首项为 `1.`，未选中的
  `c` / `d` 因行模型不搬子树而被重挂到同一组，按新归属连续为 `2.` / `3.`；顶层只剩 `1. a`

#### Scenario: 并入既有子列表时 start 取目标组首项，不取成员多数

- **WHEN** 在 `1. a\n   3. x\n2. b\n3. c\n4. d` 上选中第 3–5 行（`2. b` / `3. c` / `4. d`）按 TAB
- **THEN** 源码变为 `1. a\n   3. x\n   4. b\n   5. c\n   6. d`：三个移动项多于目标组原有
  成员（只有 `x`），对应旧组仍按最终组首项 `x` 取 start `3`，不得压成 `1` 起

#### Scenario: 整子组凸排回祖先组时 start 取祖先组首项

- **WHEN** 在 `1. a\n   7. x\n   8. y\n   9. z` 上选中第 2–4 行（整个子组）按 SHIFT+TAB
- **THEN** 源码变为 `1. a\n2. x\n3. y\n4. z`：最终组首项是祖先 `a`（顶层组 start `1`），
  三个移动项的原组不得把 start 拉成 `7`

#### Scenario: 跨类型凸排新建组保留被移动项的原编号

- **WHEN** 在 `- a\n   1. x\n   2. y` 上把第 3 行（`2. y`）凸排到 bullet 层
- **THEN** 源码变为 `- a\n   1. x\n2. y`：新 ordered 组全部成员都是本次移动项，start 取
  `y` 移动前的源码数字 `2`，MUST NOT 回退成旧子组的 start `1`

#### Scenario: 未选中的后代也随 marker 宽度平移

- **WHEN** 在 `9. a\n10. b\n    - child` 上只把光标放在第 2 行（`10. b`）按 TAB
- **THEN** 源码变为 `9. a\n   1. b\n   - child`：`b` 重排为 `1.`（宽度 −1），未选中的
  `child` MUST 在同一事务内左移 1 格（4 → 3）；「未选中」不豁免 L9 的宽度同步

#### Scenario: 围栏代码正文里的 `>` 不是引用前缀

- **WHEN** 在 `9. i` 的围栏代码块后代（正文行 `   > code`）上，因 `i` 由 `9.` 重排为 `10.`
  需要后代右移 1 格
- **THEN** 该行变为 `    > code`（缩进整体 +1），MUST NOT 把 CodeText 里的 `>` 当引用前缀、
  MUST NOT 写成 `   >  code`；围栏行同样只动真实缩进，代码正文逐字节保留

#### Scenario: 凸排并回祖先组时按祖先组 start 连续重排

- **WHEN** 在 `1. a\n   1. x\n   2. y\n2. b` 上把光标放在第 2 行（`   1. x`）按 SHIFT+TAB
- **THEN** 源码变为 `1. a\n2. x\n   1. y\n3. b`：`x` 插入祖先组第 2 位写 `2.`，`b` 前移为
  `3.`；`x` 离开后旧子列表由 `y` 承接 start `1`，写 `1.`

#### Scenario: 引用内列表的编号重排只改 marker 数字段

- **WHEN** 在 `> 1. a\n> 2. b\n> 3. c\n> 4. d` 上选中第 3–4 行按 TAB
- **THEN** 源码变为 `> 1. a\n> 2. b\n>    1. c\n>    2. d`：引用前缀逐字节不变，新子列表
  从 `1.` 起

#### Scenario: 标记宽度变化时后代缩进同步（同一事务）

- **WHEN** 在 `1. a\n   5. x\n2. b\n3. c\n4. d\n5. e\n6. f\n7. g\n8. h\n9. i\n    - child\n10. j`
  上把 `5. x` 凸排到顶层，使 `9. i` 前移为 `10. i`
- **THEN** `i` 的后代行 `    - child` 同步右移 1 列；一次 ⌘Z 同时还原编号与后代缩进

#### Scenario: 未受影响的有序组逐字节不动

- **WHEN** 在 `1. a\n2. b\n3. c\n\npara\n\n7. x\n9. y` 上把第 2 行缩进
- **THEN** 只有第一组的编号重排；第二组 `7. / 9.`（含其手写非连续编号）逐字节不变

#### Scenario: 缩进 / 凸排与编号重排一次撤销

- **WHEN** 对产生缩进、编号重排与后代缩进补偿的多行形态按 TAB，随后按一次 ⌘Z
- **THEN** 文档与按键前逐字节相同（三部分编辑在同一 `ChangeSet`，不产生多步撤销）

#### Scenario: 首项 TAB 无操作，其余选中行照常

- **WHEN** 选中 `- a\n- b` 的两行后按 TAB
- **THEN** 第一项 `- a` 无嵌套目标而逐字节不变，`- b` 变为 `  - b`（并入 `a` 之下）；若只把
  光标放在 `- a` 一行上按 TAB，则文档逐字节不变、不进撤销栈

#### Scenario: 同选的同级项一起缩进后仍是同级（marker 后是 tab）

- **WHEN** 在 `- p\n-\ta\n\tac\n-\tb\n\tbc` 上全选后按 TAB
- **THEN** 源码变为 `- p\n  -   a\n\t  ac\n  -   b\n\t  bc`：`a` 按 `p` 的内容列右移 2 列成为 `p` 的子项，
  `b` 落到 `a` 移动后的 marker 列、与 `a` 同级（MUST NOT 落到 `a` 移动前的内容列 4 而成为 `a` 的子项）；
  marker 后的 tab 右移后会从 3 列变成 1 列，按「列位移定义」重写为 3 个空格；两条续行各随所属项右移 2 列；选中第 2–5 行
  再按 SHIFT+TAB 得 `- p\n-   a\n\tac\n-   b\n\tbc`（结构与列还原，tab 不恢复）

#### Scenario: 父项与子项同选时整族缩进保持层级

- **WHEN** 在 `- a\n- b\n  - b1\n  - b2` 上选中第 2–4 行（父项 `b` 与两个子项）后按 TAB
- **THEN** 源码变为 `- a\n  - b\n    - b1\n    - b2`：`b` 按上一同级项 `a` 的内容列右移一层，
  两个子项都落到 `b` 移动后的内容列（同一列、仍是 `b` 的子项）；未选中的 `- a` 逐字节不变

#### Scenario: 父项 marker 更宽时子项跟随父项的新内容列

- **WHEN** 在 `9. a\n10. b\n    - b1` 上选中第 2–3 行（父项 `10. b` 与子项 `b1`）后按 TAB
- **THEN** 源码变为 `9. a\n   1. b\n      - b1`：`b` 按 `9. ` 的内容列右移 3 格并作为 `a`
  的新子列表首项写为 `1.`；`b1` 先跟随父项到 7 格，再按 marker 宽度变化（`10.`→`1.`，−1）
  同步到 6 格，仍是 `b` 的子项；`9. a` 逐字节不变

#### Scenario: 子项从非首项开始也跟随父项

- **WHEN** 在 `- a\n- b\n  - b1\n  - b2\n  - b3` 上选中 `b` 与第 4–5 行（`b2`、`b3`；`b1`
  未选中）后按 TAB
- **THEN** 源码变为 `- a\n  - b\n  - b1\n    - b2\n    - b3`：`b` 右移一层，`b2` / `b3` 都落到
  `b` 移动后的内容列（互相仍是同级项，MUST NOT 在前一项的新位置上再叠一层）；未选中的 `b1`
  逐字节不动（它因此留在旧列、成为 `b` 的同级项——行模型「未触及行不动」的既定后果）

#### Scenario: 反向选区与正向得到同一结果

- **WHEN** 在同一父项 / 子项文档上把选区从末行行尾反向扩到父项行行首后按 TAB
- **THEN** 结果与正向选区逐字节相同（行集与父项联动只由归一后的行序决定，anchor 方向不影响）

#### Scenario: 引用内的父项与子项同选

- **WHEN** 在 `> - a\n> - b\n>   - b1` 上选中第 2–3 行后按 TAB
- **THEN** 源码变为 `> - a\n>   - b\n>     - b1`：父子两层都只在最内层 `>` 与其分隔空白之后增加
  空格，引用标记逐字节不动

#### Scenario: 多层嵌套逐层跟随父项

- **WHEN** 在 `- a\n- b\n  - b1\n    - b11` 上选中第 2–4 行后按 TAB
- **THEN** 源码变为 `- a\n  - b\n    - b1\n      - b11`：每一层都按自己父项移动后的内容列落位，
  三层父子关系全部保持

#### Scenario: 缩进与凸排互逆（含不同 marker 宽度）

- **WHEN** 在 `9. a\n10. b\n    - b1` 上选中第 2–3 行按 TAB，再对同一批行按 SHIFT+TAB
- **THEN** 先得 `9. a\n   1. b\n      - b1`，再逐字节回到 `9. a\n10. b\n    - b1`：凸排时 `b`
  按祖先项回到顶层、编号由 `1.` 回到 `10.`（顶层组 start 9），`b1` 跟随父项位移并随宽度
  （`1.`→`10.`，+1）同步右移，仍留在 `b` 之下

#### Scenario: 父项未选中时首子项仍无操作

- **WHEN** 只把光标放在 `- a\n- b\n  - b1` 的第 3 行（`  - b1`）按 TAB
- **THEN** 文档逐字节不变、不进撤销栈：父项 `b` 的 marker 行不在行集内，首子项没有可跟随的
  位移，写入只会在源码里留下渲染态看不见的空白 diff（既有裁决不变）

#### Scenario: 父项没有可动位移时子项不单独凸排

- **WHEN** 在 `- a\n  - b` 上选中两行后按 SHIFT+TAB
- **THEN** 文档逐字节不变、不进撤销栈：`a` 已在顶层、SHIFT+TAB 无目标，`b` 跟随 `a` 的 0 位移
  （父项移动后的内容列就是 `b` 当前所在的列），MUST NOT 把 `b` 单独凸排到顶层——否则父子层级
  被拆开，「先缩进再凸排」也不再互逆

#### Scenario: 父项无位移时过缩进子项也不单独凸排

- **WHEN** 在 `- a\n    - b` 上选中两行后按 SHIFT+TAB（`b` 比 `a` 的内容列多缩进 2 格）
- **THEN** 文档逐字节不变、不进撤销栈：`a` 已在顶层、实际位移为 0，`b` 的目标列就是它当前所在
  的列——MUST NOT 把它单独收敛到 `a` 的内容列（否则同一按键会把 `b` 从 4 格挪到 2 格，父子
  相对缩进被悄悄改掉）；后代逐层同样不动

#### Scenario: 引用内列表的缩进落在引用标记之后

- **WHEN** 光标在 `> - a\n> - b` 的第二项 `> - b` 行内按下 TAB，随后按 SHIFT+TAB
- **THEN** 先得 `> - a\n>   - b`（一层步长的空格加在最内层 `>` 与其分隔空白之后），再回到
  `> - a\n> - b`；引用结构（`>` 与其后一个分隔空格）全程逐字节不动。单个 `> - a` 是该列表的
  首项，按「首项 TAB 无操作」处理（与正文首项同判）

#### Scenario: 混合列表 / 非列表选区只处理列表行

- **WHEN** 选区同时触及一段普通段落与一段列表行后按 TAB
- **THEN** 列表行按各自步长缩进，段落行逐字节不变；光标单独落在段落 / 标题 / 引用正文上时
  两条命令都不 dispatch（文档、撤销栈、dirty、焦点均不变）

#### Scenario: 代码块与纯空白行不写

- **WHEN** 选区同时触及列表行、一个围栏代码块内的行与一个纯空白行后按 TAB
- **THEN** 只有列表行增加空白；代码块行与纯空白行逐字节不变（空白行不产生行尾空格）

#### Scenario: 撤销一次还原整次编辑

- **WHEN** 对多行选区（含父项与子项同选、产出多条 changes 的形态）按下 TAB（或 SHIFT+TAB），
  随后按下 ⌘Z
- **THEN** 一次撤销即还原整次编辑（所有被触及行回到按键前），文档与按键前逐字节相同

#### Scenario: 只读模式下缩进键不动文档

- **WHEN** 以只读 code 模式打开含列表形态文本的非 md 文件，按下 TAB / SHIFT+TAB
- **THEN** 文档内容与之前逐字节相同（只读保证不因命令的模型调整而放宽）

#### Scenario: marker 后空白超过 4 列时按 CommonMark 内容列缩进（fix-list-tab-offset-dec14）

- **GIVEN** 源码 `-      a\n- b`（`-` 后 6 个空格），光标在第 2 行
- **WHEN** 按 `Tab`
- **THEN** 源码变为 `-      a\n  - b`：`b` 插入 2 个空格、成为 `a` 的子项（修订前插入 7 个空格，`- b` 成为缩进代码块）

#### Scenario: marker 后是 tab 时按制表位展开后的内容列缩进（fix-list-tab-offset-dec14）

- **GIVEN** 源码 `-\ta\n- b`，光标在第 2 行
- **WHEN** 按 `Tab`
- **THEN** 源码变为 `-\ta\n    - b`：`b` 插入 4 个空格、成为 `a` 的子项（修订前插入 1 个空格，两项仍同级）；紧接着按 `Shift-Tab` 源码逐字节还原

#### Scenario: 行首含 tab 的子项凸排按列删到目标列（fix-list-tab-offset-dec14 r1）

- **GIVEN** 源码 `- a\n  - b\n \t- c`（`c` 在第 4 列，是 `b` 的子项），光标在第 3 行
- **WHEN** 按 `Shift-Tab`
- **THEN** 源码变为 `- a\n  - b\n  - c`：`c` 回到 `b` 的同级（第 2 列）；MUST NOT 按字节删掉 ` \t`（4 列）而跳到顶层

#### Scenario: marker 后的 tab 移动后变宽时重写为等宽空格（tab-shift-preserves-columns-dec14）

- **GIVEN** 源码 `- x\n\t- a\n\t- \tb`（`b` 的 marker 在第 4 列，其后空格 + tab 共 2 列），光标在第 3 行
- **WHEN** 按 `Tab`
- **THEN** 源码变为 `- x\n\t- a\n\t  -   b`：`b` 右移 2 列成为 `a` 的子项，marker 后空白保持 2 列（tab 在新起始列会展开成 4 列，
  内容列超过 marker + 4，首行正文变成缩进代码块）；紧接着按 `Shift-Tab` 得 `- x\n\t- a\n\t-   b`，结构与正文列还原

#### Scenario: 编号重排改变 marker 宽度时其后的 tab 同样保持宽度

- **GIVEN** 源码 `8. a\n9. b\n10.\tc`，光标在第 2 行
- **WHEN** 按 `Tab`
- **THEN** 源码变为 `8. a\n   1. b\n9. c`：`c` 由 `10.` 重排为 `9.`，其后 tab 原占 1 列、在新位置会展开成 2 列，重写为 1 个空格

#### Scenario: 只有空格的写法逐字节不受列位移定义影响

- **WHEN** 在 marker 后只有空格的列表（如 `- a\n- b`、`> 1. a\n> 2. b`）上按 TAB / SHIFT+TAB
- **THEN** 结果与本定义引入前逐字节相同：只在行首增删空格（与编号数字段、后代宽度补偿），marker 后空白 MUST NOT 被改写

### Requirement: 文档访问历史键位

系统 SHALL 为每标签文档访问历史（见 `multi-tabs` 的「每标签的文档访问历史」）提供两条全局
命令：`nav.back` 与 `nav.forward`，作用域 SHALL 为 `global`（标签级对象，焦点在文件树 /
搜索框 / 浮层 / harness composer 内时同样要能按）。默认绑定 SHALL 为 `⌘[` → `nav.back`、
`⌘]` → `nav.forward`，token 形态 SHALL 为未 Shift 的 `Cmd-[` / `Cmd-]`。

`⌘⇧[` / `⌘⇧]` MUST NOT 被这两条命令占用：物理按键的未 Shift 字符形态经既有
`SHIFTED_SYMBOLS` 归一为 `Cmd-{` / `Cmd-}`，仍归 `tab.prev` / `tab.next`（见标签命令族）。
表内 MUST NOT 为 `Cmd-Shift-[` / `Cmd-Shift-]` 写第二条绑定；`⌘[` 与 `⌘⇧[` 是两个不同
token、两条互不抢占的绑定，单测 SHALL 逐对断言。两条命令 MUST NOT 使用 `⌥←` / `⌥→` 一类
方向键——那些键归文本面的既有移动 / 扩选语义。

两条命令 SHALL 进 `KEY_BINDINGS` 与 `GLOBAL_COMMAND_IDS`，`[keys]` 配置 SHALL 能重绑或解绑，
`app.describe-bindings` 面板 SHALL 自动列出它们并可看到各自来由（D1127 / D1128）。命令
MUST NOT 有可见的工具栏按钮——键盘与命令面板是唯一入口。绑定的 `doc` 字段 SHALL 写明取键
来由、与 `⇧⌘[` / `⇧⌘]` 的零冲突结论，以及「只操作当前标签文档栈」的边界。

#### Scenario: 按下后中途修饰键变化不导航

- **WHEN** 在内部链接上按下主键（未按修饰键），保持按住后依次按下 Shift / Alt / Ctrl / Meta，
  再抬起
- **THEN** 四次手势都不导航；当前标签、文档与后台打开请求都不变，原生选区结果保留

#### Scenario: 按下后源会话变化不导航

- **WHEN** 在标签 A 的链接上按下主键，保持按住并用键盘切到标签 C，随后抬起
- **THEN** 本次手势作废：不打开链接目标、不改变 A 或 C 的文档、不新开标签

#### Scenario: 编辑器外抬起清理过期按压

- **WHEN** 在链接上按下主键、把指针移到编辑器外抬起（mouseup 不在编辑器内），随后从编辑器外
  重新按下并移回原链接处抬起
- **THEN** 第二次抬起 MUST NOT 使用第一次残留的按压记录导航；文档与标签不变

#### Scenario: ⌘[ / ⌘] 与 ⌘⇧[ / ⌘⇧] 互不抢占

- **WHEN** 打开两个标签并各自导航过，先后派发 `⌘[`、`⌘⇧[`
- **THEN** `⌘[` 触发 `nav.back`（当前标签回到上一个文档，标签数不变）；`⌘⇧[` 仍触发
  `tab.prev`（前台切到上一个标签）；两条命令不因同一物理键的 Shift 形态互相命中

#### Scenario: 键位面板可见并可重绑

- **WHEN** 按 `⌘/` 打开键位面板；另一轮用 `[keys]` 把 `⌘[` 重绑为 `⌃[` 后按 `⌘/`
- **THEN** 第一轮面板里有 `⌘[ → nav.back` 与 `⌘] → nav.forward` 两行（含来由）；第二轮
  `nav.back` 的键位显示为 `⌃[`；解绑后仍被列出并标注「未绑定」

### Requirement: Escape 的顶层关闭语义与窗口隔离

系统 SHALL 把 `Escape` 的关闭动作收敛为「一次只关最上层」：任一可关闭层（浮层 / 菜单 / 输入条 /
hover 泡 / 全屏遮罩 / 面板，含 harness pane、搜索面板、键位面板、文件树与标签的右键菜单）打开时，
一次 `Escape` SHALL 只关闭当前**最上层**的那一层，MUST NOT 连带关闭下层；关闭后焦点 SHALL
回到该层的触发元素；层没有单一触发元素时（面板这类容器层）SHALL 回到它关闭前承接键盘的区域
（harness pane 与搜索 / 键位面板均回文档编辑器），hover 泡这类本就不持焦的层 MUST NOT 因关闭而
移动焦点；任何情形下 MUST NOT 把焦点交给 `body` / `documentElement`。「最上层」SHALL 只有一个
判据：层的打开序（后打开者在最上层），MUST NOT 由各层的处理器按各自的检查顺序各判一次。

没有可关闭层打开时，`Escape` SHALL 保持该焦点的既有归属：编辑器 widget 容器的
`editor.widget-escape`（焦点交还编辑器）、输入条的就地取消、面板的收起等；本要求 MUST NOT
新增任何**产品动作**（不关层、不移动焦点、不改状态、不退出）。在没有任何归属的焦点位置
（如 `body`）上，`Escape` MUST NOT 关闭窗口或退出应用：窗口级兜底 SHALL 消费该按键的默认行为
（`preventDefault`）以阻止原生默认关窗；该消费 MUST NOT 被理解或实现为新增产品行为——
MUST NOT 关层、MUST NOT 移动焦点、MUST NOT 改变既有归属、MUST NOT 改变 dirty / 文档内容。

`Escape` MUST NOT 关闭窗口、MUST NOT 触发应用退出——该不变量对**任何焦点位置**成立，含焦点落在
`body` 上、层内持焦件被内容重建摘除之后的情形。窗口关闭的用户入口 SHALL 仍只有红灯按钮与 `⌘Q`
（口径见「⌘W 归标签——原生菜单关闭项让出该加速键」条）；`Escape` MUST NOT 成为第三条退出路径。
为此关闭键的消费 SHALL 有一条**窗口级兜底**：未被下游处理器消费的 `Escape` MUST 在到达原生窗口
之前被消费（`preventDefault`），MUST NOT 依赖「焦点恰好落在某一层的容器内」这个前提。兜底 SHALL
挂在 `window` 的冒泡阶段并排在统一键位分发器之后；MUST NOT 在 `KEY_BINDINGS` 为 `Escape` 注册第
二条绑定（「一个 token 一条绑定」不变量不变）；MUST NOT 处理已消费（`defaultPrevented`）的事件。

「一次 `Escape` 是否归关闭路由」SHALL 由**同一份准入判断**决定，各层的就地键处理器与窗口级兜底
MUST 共用它，MUST NOT 各写一份：仅**无修饰**的 `Escape` 归关闭；输入法组合期（`isComposing` /
`keyCode === 229`）不归关闭、不消费、不关层；带修饰键的 `Escape`（⇧ / ⌘ / ⌃ / ⌥ 的组合）只消费
默认行为，MUST NOT 关闭任何层。就地键处理器先于兜底运行，因此它 MUST 执行同一份准入——MUST NOT
只看 `event.key === "Escape"` 就关层：否则带修饰键与组合期的按键在兜底看到之前就已经关了层，合同
在真实监听链上不成立（兜底只处理「没人要」的按键）。就地处理器同样 MUST 对已消费
（`defaultPrevented`）的事件让路。

每层的关闭与焦点回还 SHALL 只有一份实现：层自己的就地键处理器与窗口级兜底 MUST 调用同一个关闭
函数，MUST NOT 各写一份；层在打开 / 关闭时 SHALL 同步在层栈登记 / 注销，MUST NOT 出现「层已关闭
但仍在最上层」或反之。

#### Scenario: 浮层持焦时只收浮层

- **WHEN** harness 档位与沙箱浮层打开、焦点落在浮层内的档位项上，按 `Escape`
- **THEN** 只收起该浮层，面板保持打开，焦点回到档位 chip；窗口仍在、应用不退出

#### Scenario: 层内持焦件被重建摘除后仍只收浮层

- **WHEN** 浮层因点选动作重建自身内容、原先持焦的按钮被从 DOM 摘除（焦点落回 `body`），随后按 `Escape`
- **THEN** 窗口级兜底按层栈关闭该浮层并回还焦点；应用不退出，文档内容与 dirty 状态逐字节不变

#### Scenario: 无层时不新增产品动作且不退出

- **WHEN** 没有任何浮层 / 面板打开、焦点在 `body` 上（例如刚点过空白处），按 `Escape`
- **THEN** 不产生任何产品动作（无关闭、无焦点移动、无状态变化）；兜底仅为安全阻止原生默认关窗，窗口不关闭、应用不退出，文档内容与 dirty 状态逐字节不变

#### Scenario: 两层打开时一次只收最上层

- **WHEN** harness 面板与面板内的档位与沙箱浮层同时打开，连续按两次 `Escape`
- **THEN** 第一次只收起浮层、面板保持打开；第二次才收起面板；每次关闭后焦点分别回到档位 chip 与编辑器，窗口全程不关闭

#### Scenario: 编辑器 widget 的既有归属不被兜底改写

- **WHEN** 焦点在表格 / 代码块的块级横滚容器内按 `Escape`
- **THEN** 仍执行 `editor.widget-escape`（焦点交还编辑器），与兜底引入前逐键一致；应用不退出

#### Scenario: 就地处理器执行同一准入

- **WHEN** 档位与沙箱浮层打开、焦点在档位项上，依次按 `⇧Escape`、`⌘Escape`（或 ⌃ / ⌥ 组合）
- **THEN** 浮层保持打开、焦点不动、应用不退出；随后按无修饰的 `Escape` 才收起浮层——就地处理器与兜底对「什么算关闭意图」的判断一致

#### Scenario: 输入法组合期不关层

- **WHEN** 中文输入法组合期（`isComposing` 为真）按 `Escape`
- **THEN** 按键归输入法处理（取消组合）；就地处理器与兜底都不消费、不关层；应用不退出、当前层保持

#### Scenario: 退出路径不受影响

- **WHEN** 文档有未保存修改、且没有任何层打开时按 `Escape`；随后按 `⌘Q`；保存后再按 `⌘Q`
- **THEN** `Escape` 不改变任何界面状态、不退出；`⌘Q` 在未保存时仍被守卫拦下并提示、应用不退出；保存后 `⌘Q` 正常退出——两条既有语义一字不变

### Requirement: 键位面板的查找：文本查询、按键捕获与详情

应用 SHALL 在键位面板内提供一个带显式标签的文本输入框，空查询 SHALL 呈现全部命令。文本查询 SHALL
匹配命令的**人类标签（中文列与英文列都参与匹配）**、搜索别名与命令 id，匹配语义 SHALL 复用
`src/list-filter.ts` 的大小写折叠**子串**判定（MUST NOT 重排、打分或高亮）；维护者来由（绑定的
`doc` / `docKey` 文本）MUST NOT 进入主搜索语料，只在行详情里出现。查询结果为空时 SHALL 给出空态，
说明当前查询与下一步，并提供清除查询与进入按键捕获的出口。

面板 SHALL 提供显式的按键捕获模式：用户按下组合键后，系统 SHALL 用键位层同一套 token 归一化口径
（`keyToken` / `normalizeKey`，含 Alt 组合按 `event.code` 判定）得到 token，并定位到生效表中归一化后
相等的绑定；捕获结果 SHALL 显示该命令、作用域与 `when` 条件。**被捕获的按键 MUST NOT 执行任何命令**
（不移动光标、不修改文档、不切换主题、不打开其他面板）。捕获等待态 SHALL 由 `Escape` 或取消按钮退出；
该状态下 `⌃G` SHALL 作为待查询的键被捕获而 MUST NOT 关闭面板（否则 `⌃G` 无法被反查）。进入捕获时
作用域筛选 SHALL 重置为「全部」，以免当前筛选藏掉被查询键的归属。无绑定的 token SHALL 给「没有命令
使用这个键位」的空态。

每条命令 SHALL 只占列表中的一行：同一命令的多条生效键 SHALL 合并显示在该行的键位区；行 SHALL 显示
人类标签、作用域徽标与（有 `when` 时）条件短徽标。行详情 SHALL 就地展开（一次只开一个），承载来由、
原始 token、命令 id、作用域说明与 `when` 全文；详情 MUST NOT 引入第二个滚动容器。未绑定命令的详情
SHALL 说清成因并给出 `[keys]` 配置绑定方法。详情里的来由 MUST NOT 参与主搜索语料。

面板的键盘模型 SHALL 完整可用并遵循`keymap-commands` 的「浮层的统一导航合同」（登记名 `bindings-panel`）：打开时焦点落在查询输入框；`↑` / `↓` 与 `⌃P` / `⌃N` 等价地移动活动行；
`Enter` / `Space` 展开或收起活动行详情；`Tab` / `Shift+Tab` 在输入框、捕获按钮、作用域选中项与结果列表
之间循环（空态动作钮可见时追加），MUST NOT 让焦点逃出面板；`PageUp` / `PageDown` SHALL 真正滚动列表
（不是只移动焦点）；列表焦点下 `Home` / `End` 落到第一 / 最后一行、`←` / `→` 折叠或展开活动行所在组。
`Escape` SHALL 分层：捕获等待 → 取消捕获；已捕获 → 清除捕获；查询非空 → 清查询；否则关闭面板。
`⌃G` SHALL 与 `Esc` 走同一段逐级（已捕获态先清捕获、有查询先清查询，再关闭面板；捕获等待态除外，见上）。输入法组合期间 MUST NOT 刷新结果，组合结束后 SHALL 补一次；
关闭面板后 SHALL 经既有的焦点交还路径回到编辑器。

计数 SHALL 随状态变化：空查询显示**当前作用域筛选后**的命令数与组数；查询显示命中数 / **当前作用域
筛选后**的命令数（分母 MUST NOT 固定为全量命令数）；捕获显示被捕获键与命中数（进入捕获时作用域已重置
为全部）；计数更新 SHOULD 对屏幕阅读器去抖。空态 SHALL 按查询无命中、捕获无绑定、作用域无命令三种成因分别给
标题与下一步，MUST NOT 复用一句笼统的「没有结果」。

#### Scenario: 知道命令找键（where-is）

- **WHEN** 面板打开、焦点在查询框，用户键入命令标签中的一段（如「大纲」）
- **THEN** 结果只剩包含该标签的命令行（目标命令恰一行），该行的键位区显示全部生效键的字形（如 `⇧⌘O`），
  目标行出现在列表视口内且无需滚动；查询不匹配任何维护者来由里的词（如 `M447`）——那些输入给零命中

#### Scenario: 知道键找命令（describe-key）

- **WHEN** 用户点击「捕获按键」后在面板内按下 `Home`（真实带 `when` 的 `editor.widget-scroll-home`
  绑定）；随后按 `Esc` 取消捕获
- **THEN** 捕获态显示字形 `Home` 并只剩使用该 token 的命令 `editor.widget-scroll-home`，该行显示
  作用域「编辑器」与条件短徽标「仅块滚动」，详情显示 `when` 全文「仅在块级横滚容器自身持有焦点时生效」；
  文档内容与光标逐字节不变，主题与其他面板状态不变；`Esc` 只取消捕获，面板保持打开

#### Scenario: 捕获的键不执行命令（反向判据）

- **WHEN** 面板关闭时让块级横滚容器自身持焦后按 `Home`（`when` 成立，该键确实执行其命令）；再打开面板
  进入捕获态并按同一 `Home`；另对全局键 `⇧⌘T` 做正向 / 反向：面板关闭时按一次确认主题切换，再进入
  捕获态按一次
- **THEN** 面板关闭时 `Home` 与 `⇧⌘T` 都观察到真实命令效果（`when` 成立 / 全局键）；捕获态下两者都没有
  任何命令效果（文档、主题、其他面板状态不变），证明捕获路径真的消费了按键，而不是「反正不生效」

#### Scenario: 来由不进主搜索语料

- **WHEN** 在查询框输入只出现在维护者来由里的字符串（如 mission 编号 `M447` 或「已删除」），
  再输入命令标签里的「删除」
- **THEN** 前者零命中并显示查询空态；后者只命中标签/别名含「删除」的命令，MUST NOT 命中来由里写了
  「已删除」的 `toc.toggle`

#### Scenario: 键盘全程与焦点不逃出

- **WHEN** 只用键盘：`⌘/` 打开面板 → 输入查询 → `↓` → `Enter` 展开详情 → `Tab` 循环 → `PageDown`
  → `End` / `Home` → `Esc` 清查询 → `Esc` 关闭
- **THEN** 每一步焦点都留在面板内；`Tab` 的四停顺序为输入框 → 捕获按钮 → 作用域选中项 → 结果列表；
  `PageDown` 改变列表的 `scrollTop`；`Esc` 先清查询、再关闭；关闭后焦点回到编辑器；全程不触发任何
  键位命令

#### Scenario: 输入法组合期不刷新

- **WHEN** 查询框里用输入法输入中文（组合进行中），组合结束后确认候选
- **THEN** 组合期间结果列表不随中间串刷新；`compositionend` 后按最终查询串刷新一次

### Requirement: 键位面板的非自指入口

应用 SHALL 在原生菜单的 Help 子菜单提供一项 `Keyboard Shortcuts`，点击后经既有
`app:menu_command` 事件与**同一条** `app.describe-bindings` 命令层打开键位面板；MUST NOT 为它另开
分发路径、第二个面板实例或第二套开关逻辑。该菜单项 MUST NOT 设置 accelerator：菜单键等价会在
NSApplication 分发阶段截获物理键，既会让 `⌘/` 的 `[keys]` 重绑变成假开关，也会形成「一个 token 两条
分发映射」。菜单项文案 SHALL 取上屏列锁定的英文（与 macOS 原生 File / Edit / Help 菜单项一致）。
`app.describe-bindings` 被 `[keys]` 重绑或解绑后，菜单项 SHALL 仍能打开面板——菜单入口不依赖任何
具体键位；面板打开态再点菜单项 SHALL 收起（与命令的 toggle 语义一致）。

#### Scenario: 菜单入口打开面板

- **WHEN** 用户在 Help 菜单点击 `Keyboard Shortcuts`
- **THEN** 键位面板打开，焦点进入查询输入框；菜单收起；面板与按 `⌘/` 打开的是同一个实例、同一份生效表

#### Scenario: [keys] 重绑 / 解绑不影响菜单入口

- **WHEN** 用 `[keys]` 把 `app.describe-bindings` 重绑到另一组合，或把它解绑（值写 `null`），再点击菜单项
- **THEN** 菜单项仍打开面板；重绑后的新键同样能切换面板；解绑后原 `⌘/` 不再打开面板，但菜单入口不受影响

#### Scenario: 菜单项不带加速键

- **WHEN** 检查 Help 菜单项与键位表
- **THEN** 菜单项不显示也不注册 accelerator；`⌘/` 仍只由 `KEY_BINDINGS` 里的 `app.describe-bindings`
  一条绑定承担，菜单项没有在表外新增同一物理键的分发映射

### Requirement: 命令元数据与键位字形的单一来源

每条 `COMMAND_IDS` 中的命令 SHALL 恰有一个中英双列的人类标签，标签 SHALL 住文案表
（`文案-Copy.md` + `src/copy-data.ts`）并可由 `t()` 取值；MUST NOT 在面板、快捷键表或第二份映射表里
另写一份标签字面量。新增命令漏写标签时，单测 SHALL 在引入该命令的改动里报红（键集对账）。
搜索别名 MAY 按命令提供，别名只用于查询、MUST NOT 上屏，且 MUST NOT 是空串。别名 MAY 是含空格的
自然短语（如 `select all` / `quick open`），因为用户会按自己说命令的方式查询；实现与测试 MUST NOT 以
「不含空白」为由拒绝这类别名。

作用域的中英文案与一句解释 SHALL 各只有一份来源（`scopeOfCommand` 决定档位，文案表决定措辞）；
带命中条件（`when`）的绑定 SHALL 同时提供**两个**可本地化的条件说明键：`whenKey`（详情全文）与
`whenShortKey`（行内短徽标）；`when`、`whenKey`、`whenShortKey` MUST 三者同生同灭——单测 SHALL 对默认
键位表逐条对账，并断言两个键都在文案表里、短徽标渲染非空。面板 MUST NOT 读取函数体的字符串、从全文截断
出短徽标，或另写第三份条件描述。

token 到人类字形的转换 SHALL 只有一处实现，且 SHALL 复用键位层的 token 归一化口径。修饰键字形顺序
SHALL 取 `⌃⌥⇧⌘`（Control / Option / Shift / Command）；需要 Shift 才能打出的字符（如 `}`、`<`、`_`、
`+`）SHALL 反解为物理键并补 `⇧`（`Cmd-}` → `⇧⌘]`、`Cmd-<` → `⇧⌘,`、`Ctrl-_` → `⌃⇧-`），MUST NOT
把原始 token 或未反解的字符直接显示给人。字形的单测 SHALL 覆盖全部默认绑定 token，并断言输出不含
`Cmd-` / `Ctrl-` / `Alt-` / `Shift-` / `Key` / `Digit` 等 token 字面（防止泄漏）。

#### Scenario: 标签覆盖门禁

- **WHEN** 运行命令元数据单测
- **THEN** `COMMAND_META` 的键集与 `COMMAND_IDS` 逐项相等（无漏写、无幻影）；每个标签键在文案表里存在，
  中文与英文列都非空，带模板参数的标签能完整渲染；任一条件不满足即红

#### Scenario: 字形矩阵

- **WHEN** 对 `Ctrl-Alt-KeyS` / `Shift-Cmd-o` / `Cmd-}` / `Cmd-{` / `Cmd->` / `Cmd-<` / `Ctrl-_` /
  `Cmd-+` / `Cmd-=` / `Alt-Backspace` / `Ctrl-Shift-Tab` 调用字形转换
- **THEN** 依次得到 `⌃⌥S` / `⇧⌘O` / `⇧⌘]` / `⇧⌘[` / `⇧⌘.` / `⇧⌘,` / `⌃⇧-` / `⇧⌘=` / `⌘=` / `⌥⌫` /
  `⌃⇧⇥`；对全部默认绑定 token 的转换结果不含 token 字面

#### Scenario: whenKey / whenShortKey 不变量

- **WHEN** 对默认 `KEY_BINDINGS` 逐条检查
- **THEN** 每条带 `when` 的绑定都有 `whenKey` 与 `whenShortKey`，每条带其中任一键的绑定都有 `when`；
  两个键都在文案表里、渲染非空；面板显示的条件短徽标取 `whenShortKey`、详情取 `whenKey`，MUST NOT 来自
  函数体、截断规则或第二份字面量表

### Requirement: 表格全屏折行命令——table.toggle-fullscreen-wrap

系统 SHALL 提供命令 `table.toggle-fullscreen-wrap`，承担「切换表格全屏遮罩内的折行态」，命令 id SHALL 为
`table.toggle-fullscreen-wrap`，作用域 SHALL 为 `global`，**默认不绑键**并 SHALL 登记进默认不绑键清单
（`src/keys.ts` 的 `KEYLESS_COMMAND_IDS`）——「默认不占键位」是要签字的决定：折行是低频的阅读辅助，
用户按需经 `[keys]` 绑定。作用域取 `global` 的理由与 `table.toggle-fullscreen` 相同：遮罩打开时焦点在遮罩内
（不在编辑器内容区内），`editor` 作用域不会命中。实现 SHALL 落在装配层（`src/main.ts`），折行能力本体
SHALL 在表格全屏模块（`src/table-fullscreen.ts`）及其求解模块里。

命令 SHALL 带命中条件，由**命令级门**（`KeymapContext.commandGate`）承担：仅当表格全屏遮罩已打开
**且**折行钮当前存在（快照表格自然宽超过可用宽度）时命中并切换折行态；否则 SHALL NOT 消费事件
（不 `preventDefault`）。该命令 SHALL 进 `COMMAND_IDS` 与 `GLOBAL_COMMAND_IDS`，SHALL 在命令面板登记
（读屏名与别名取 `文案-Copy.md` 新词条），`[keys]` 配置 SHALL 能对它绑定 / 重绑 / 解绑，
`app.describe-bindings` 面板 SHALL 列出它：默认不绑键时显示「未绑定」并沿用既有说明口径，MUST NOT 让
命令从视野里消失。

#### Scenario: 表的不变量在新命令登记后仍成立

- **WHEN** 装配应用并对账 `COMMAND_IDS`、`KEY_BINDINGS` 与 `KEYLESS_COMMAND_IDS` 三者
- **THEN** 表内无重复绑定、每条命令恰好满足「有绑定」或「在默认不绑键清单里」之一、清单里没有
  `COMMAND_IDS` 之外的 id、清单与绑定表无交集，装配不抛错；新命令在默认不绑键清单里

#### Scenario: 默认不绑键时面板与配置都能看到它

- **WHEN** 不在任何 `[keys]` 覆盖下按 `⌘/` 打开键位面板；另一轮用 `[keys]` 给该命令绑一个组合后再按 `⌘/`
- **THEN** 第一轮面板里有该命令一行、键位列显示「未绑定」并注明「默认不占键位，可经 `[keys]` 绑定」；第二轮显示新绑定，且绑定后在遮罩打开且折行钮存在时生效

#### Scenario: 命中条件不满足时不消费事件

- **WHEN** 遮罩未打开时、或遮罩已打开但表格放得下（无折行钮）时，执行该命令对应的键位
- **THEN** 事件不被消费（原样留给原生路径），文档与选区不变，折行态不变

### Requirement: 链接菜单命令——link.actions

系统 SHALL 提供命令 `link.actions`，作用域 SHALL 为 `global`，默认绑定 SHALL 为 `⌥⏎`（键位表 token `Alt-Enter`），承担「对光标处或焦点所在的 `↗︎` 类链接弹出链接菜单」（菜单本体见 `activatable-elements` 的「链接菜单」）。命中条件 SHALL 为下列之一：编辑器光标（选区 head）落在外链或 vault 内资产上；焦点在只读面的外链元素上。命中条件不满足时命令 MUST NOT 消费事件（事件原样留给原生路径与其他绑定）。链接判定 SHALL 复用 `link.follow` 的同一份判定（`linkTargetAt` 一类的单一实现），MUST NOT 另写分类。命令的可读名与键位面板来由 SHALL 走文案表。

#### Scenario: ⌥⏎ 在外链上弹菜单

- **WHEN** 光标落在 `[示例站点](https://example.invalid/site)` 的显示文本内按 `⌥⏎`
- **THEN** 出现链接菜单且焦点在打开项；不产生打开请求

#### Scenario: ⌥⏎ 不在 ↗︎ 类链接上时不消费

- **WHEN** 光标停在普通正文或一条 `[[wikilink]]` 上按 `⌥⏎`
- **THEN** 不出现菜单，事件 `defaultPrevented` 为假，文档与选区不变

### Requirement: 浮层的统一导航合同（Emacs 键位、关闭、焦点与组合期）

系统里所有**浮层**（打开后覆盖或贴靠在内容之上、由用户用键盘导航或关闭的层）SHALL 遵循同一份键盘合同，并 SHALL 各在**浮层登记表**（`src/popup-registry.ts`）有一条登记；登记名就是该层在窗口级 Escape 层栈里的 id。登记按形态分四类，类别决定下面哪些条款适用：

- **持焦列表类**：打开即把焦点移进浮层、内含一个游标列表。当前成员：快速打开（`quick-open`）、键位面板（`bindings-panel`）、大纲（`toc`）、vault 切换器（`vault-switcher`）、标签右键菜单（`tab-menu`）、文件树右键菜单（`tree-menu`）、harness 的模型 / 思考程度浮层（`harness-sel-pop`）、档位与沙箱浮层（`harness-perm-pop`）、会话浮层（`harness-sess-pop`）。链接菜单（`link-menu`）属本类：它的 requirement「链接菜单」（capability `activatable-elements`，由未归档的 change `align-link-activation-dec11` 引入）已写出同一套键与焦点口径（`↑` / `↓` 与 `⌃N` / `⌃P` 移动、`Enter` 执行、`Esc` / `⌃G` / `Tab` / 焦点离开关闭、主动关闭后焦点回发起处），满足本合同；它 MUST 登记在浮层登记表里，实现时 MUST 使用共用 helper，本合同不改写那条 requirement。
- **候选类**：贴靠文本光标、焦点始终留在编辑器或 composer 的候选列表。当前成员：wikilink 候选（`link-suggest`）、harness 的 Skill 候选（`harness-skill-menu`）、harness 的 `@` 路径候选（`harness-path-mention`）。
- **非列表类**：输入条、面板、模态框、全屏遮罩、popover、hover 提示（`search`、`goto-line`、`settings-panel`、`content-width-popover`、`table-fullscreen`、`code-block-fullscreen`、`tree-confirm`、`lightbox`、`quit-save-all-dialog`、`harness-ctx-pop`、`harness-eff-hint`、`harness-withdraw-preview`）。只适用下文的「关闭」「焦点」「组合期」三节。
- **pane 层**：harness 面板本体（`harness-panel`）。它登记在同一层栈里（无浮层时 `Esc` 收面板），但它不是浮层：MUST NOT 响应 `⌃G`。

**导航键**（持焦列表类与候选类）：

- `↑` / `↓` 与 `⌃N` / `⌃P` SHALL 完全等价：同一个移动实现（`moveCursor`）、同一个边界口径——到端钳制，MUST NOT 环绕（Emacs 的 `C-n` 在末行同样是停止；与 `docs/specs/selector-contract.md` 的 C7 一致）；被禁用的项 SHALL 被跳过；列表为空时无操作。命中条件是无修饰的方向键与只带 `Ctrl` 的 `N` / `P`；带 `⇧` / `⌘` / `⌥` 的同名键 MUST NOT 被浮层消费。
- 被消费的键 SHALL `preventDefault`，MUST NOT 穿透到文档、移动编辑器光标或产生撤销步；未消费的键 MUST NOT 被吞。
- `Enter` SHALL 对游标项执行该浮层登记的主动作（登记表字段 `enter`）；候选类在没有可用项时 MUST NOT 消费 `Enter`。
- 游标初态由登记决定（首项或标记项，例如大纲取当前段）；列表非空时 SHALL 恒有一个游标（`docs/specs/selector-contract.md` 的 C1 / C4）。
- 这些键 MUST NOT 进 `KEY_BINDINGS`（「一个 token 一条绑定」不变量不变）；它们由共用 helper 在浮层就地消费，候选类经既有的 `editor.cursor-up` / `editor.cursor-down` 命令内分派。

**指针接管游标**（持焦列表类）：

- 指针**真实移动**到一条可作为游标的行上 SHALL 把游标移到指针所在的那一行，结果落在与键盘移动同一份游标状态上（`is-active` / `aria-selected` / `aria-activedescendant`；「焦点即游标」的菜单同时把 DOM 焦点移到该项）。指针移动只改游标：MUST NOT 触发点击 / 接受 / 关闭浮层，MUST NOT 移动编辑器光标或改动文档。指针落在不可作为游标的行（被禁用的项、分隔线、空态 / 标题等非 option 元素）或浮层内的非行区域（输入框、提示行等）上时 MUST NOT 改游标。vault 的失效行按既有口径仍属键盘游标空间，指针移到它上面 SHALL 照常接管。
- **真实移动** SHALL 以指针坐标（`clientX` / `clientY`）相对已知坐标的**变化**为判据；`mouseenter` / `mouseover` 与坐标没变的 `mousemove` MUST NOT 改游标（WKWebView 在滚动或重排后会对静止指针补发同坐标 `mousemove`）。浮层打开时已经静止在某行上的指针 MUST NOT 改变登记的游标初态（初态仍按登记的首项或标记项）；打开后发生坐标变化的指针移动才接管游标。没有已知坐标时，第一次观察到的坐标只建立基线，不改游标。
- 键盘导航或揭示滚动（`scrollTop` 改变 / 重排）把另一行搬到静止指针下面时 MUST NOT 改游标。列表行 MUST NOT 再用行级 `:hover` 底色标出第二个「悬停标记」：游标是列表里唯一的标记；行内可交互件（如 vault 行的删除钮、会话行的删除钮）保留各自的悬停反馈。
- 带筛选输入框的持焦列表类（`quick-open`、`bindings-panel`、`toc`、`vault-switcher`）在输入 / 查询变化后 SHALL 继续按各自 requirement 刷新结果并把游标摆到规定的起点（首条命中 / 全量态起点等）；这次摆放不是指针事件，静止指针 MUST NOT 覆盖它。指针真实移动到某条结果上才再次接管游标；之后的查询变化仍按查询规则重排游标。输入法组合期不刷新结果集，键盘导航仍按「组合期」条让路；指针真实移动不是输入法按键，仍按本条的坐标判据接管（不改变输入框内容或组合状态）；组合结束后的唯一一次刷新按最终查询串摆放游标。

**关闭**：

- `Esc` 与 `⌃G` SHALL 等价：同一份准入（仅无修饰；输入法组合期不关、不消费；已被消费的事件让路——即 `escapeDisposition` 的同一份判断，MUST NOT 为 `⌃G` 另写一份）、同一个层栈（一次只关最上层）、同一个关闭函数与焦点归还。`⌃G` **只作用于焦点所在 pane 的浮层**：每个层在登记表里有归属（`editor`：查找 / 跳转行 / wikilink 候选；`harness`：harness 面板内与标题栏段上的浮层 / 候选 / hover 提示；`global`：其余），焦点所在 pane 取自事件目标（在 harness 面板或其标题栏段里即 harness，否则即编辑器 / 全局面）；`⌃G` 关闭层栈里**最上面的、归属为焦点所在 pane 或 global 的非 pane 层**，永远不关别的 pane 的浮层（先开编辑器的查找、再开 harness 面板，焦点在 composer 里按 `⌃G` 不得关掉查找；焦点在查找输入框里按 `⌃G` 关查找，pane 层即使压在栈顶也被跳过）。pane 层（harness 面板本体）MUST NOT 响应 `⌃G`。没有符合条件的层时，`⌃G` MUST 保持它的既有归属（编辑器的 `editor.keyboard-quit` 折叠选区、composer 里无动作等），MUST NOT 被消费、MUST NOT 收起 harness 面板。编辑器作用域里的 `⌃G`（`editor.keyboard-quit`）同理：编辑器 pane 或 global 的最上面一层先被关、不折叠选区（与 `Esc` 在编辑器里让给层栈同一口径，但不含 harness 的浮层）；没有可关的层时才折叠选区。`Esc` 不看归属，仍只关栈顶。
- 其他条文对某个浮层关闭路径的枚举（如「四条关闭路径」）里的 `Esc` 一项同时指 `⌃G`；`⌃G` 不计入这些枚举的条数，那些条文不因此失效。
- 带筛选输入的浮层，`Esc` / `⌃G` 一步关闭并丢弃查询；浮层内有确认态时先撤确认（既有口径不变，见 `vault-workspace`）。键位面板的 `Esc` 本来就是逐级清除（清捕获 → 清查询 → 关面板），`⌃G` 与 `Esc` 走**同一段级联**，两个键逐级同样（评审 r1 P3-5：不为 `⌃G` 另写一条「一步关」，也不登记例外）。
- 持焦列表类的焦点移出浮层（`Tab` / `⇧Tab` 离开、点击别处、窗口失活）SHALL 关闭浮层，且这种被动关闭 MUST NOT 抢焦点（焦点归用户刚选的目标）。

**焦点**：

- 持焦列表类 SHALL 打开即持焦：有输入框时焦点在输入框，没有时在浮层容器或游标项；harness 的三个菜单类浮层采用「焦点即游标」，`↑` / `↓` / `⌃N` / `⌃P` 在项之间移动 DOM 焦点，既有的重建保焦规则（`harness`「浮层可访问性」）不变。
- 主动关闭（`Esc`、`⌃G`、`Enter` 执行完毕）后焦点 SHALL 归还发起处，走各面既有的归还入口（保持阅读位置）；发起元素已被移除时落到该面既有的回落目标；MUST NOT 落在 `body`。执行动作后工作区整体换了的情形（切换 vault）由该动作的装载流程决定焦点，登记为例外。
- 候选类焦点全程不动。`Tab` MUST NOT 被浮层接管（沿用原生焦点遍历）；候选类的 `Tab` 接受口径照各自规格。

**组合期**：输入法组合期（`isComposing` 为真或 `keyCode === 229`）内，`↑` / `↓` / `⌃N` / `⌃P` / `Enter` / `Esc` / `⌃G`（以及浮层登记的 `Delete` / `Backspace`）MUST NOT 移动游标、MUST NOT 接受、MUST NOT 关闭浮层，也 MUST NOT 被消费（不 `preventDefault`）。该准入在共用 helper 里，对没有输入框的菜单同样生效，MUST NOT 以「菜单里不会有组合」为由省略。

**键位提示**：持焦且带筛选输入框的列表类（`quick-open`、`bindings-panel`、`toc`、`vault-switcher`）SHALL 在浮层内常驻一行键位提示，覆盖该浮层实际消费的**全部**导航键（`↑↓`、`⌃N` / `⌃P`、`Enter`、`Esc`、`⌃G` 及该浮层自己的附加键），文案走文案表（zh / en），位置与大纲、键位面板既有的提示行同一口径（浮层内常驻一行）；新增就地键 SHALL 同步更新提示。右键菜单、harness 菜单类浮层与候选类不要求提示行，登记表里 `hint` 字段写 `exempt` 并注明理由。

**共用实现与机器强制**：

- 登记为持焦列表类或候选类的模块 SHALL 使用 `src/popup-nav.ts` 的共用 helper（键位识别含组合期准入的 `popupNavIntent`、钳制移动 `moveCursor`、指针真实移动的坐标判据；DOM 浮层用 `bindPopupNav` 装配 `keydown` 与指针接管），MUST NOT 在浮层模块里手写 `Ctrl-N` / `Ctrl-P` 判断、第二套下标逻辑或第二套指针坐标判据。持焦列表类模块 MUST NOT 自行用 `mousemove` / `mouseenter` / `mouseover` 改游标；`harness-skill-menu` 候选已有的同坐标守卫 SHALL 复用该共用判据（行为不变）。
- 登记表单测（`tests/unit/popup-nav-registry.test.ts`）SHALL 双向对账并在下列任一情形判红：源码里出现登记表没有的 `registerEscapeLayer` id；登记的 id 在源码里查不到；持焦列表类 / 候选类模块没有引用 helper 或含手写的 `Ctrl-N` / `Ctrl-P` 判断；持焦列表类模块没有接入指针接管 helper，或含手写的行级 `mousemove` / `mouseenter` / `mouseover` 游标改派；`hint` 字段既不是「提示行选择器」也不是带理由的 `exempt`；某条显式例外没有测试指针。
- 视觉矩阵场景（`tests/visual/scenes/popup-nav-matrix.spec.ts`）SHALL 遍历登记表，对每个登记浮层实测本合同适用的各项（`↑↓` ≡ `⌃N`/`⌃P`、到端钳制、`Enter`、`Esc` 与 `⌃G` 关闭并归还焦点、组合期让路、焦点离开即关闭、提示行覆盖、持焦列表类的指针列：真实指针移动接管游标、指针移动不触发主动作或关闭、打开时静止指针不跳初态、键盘 / 揭示滚动把另一行搬到静止指针下不改游标、带筛选输入框的浮层查询刷新后静止指针不夺回游标）；登记表里每条都 MUST 有对应的开场函数，缺一即判红。

**显式例外**（登记表逐条写明并带测试指针；除此之外 MUST NOT 有例外）：

1. 候选类（`link-suggest`、`harness-skill-menu`、`harness-path-mention`）：`⌃N` / `⌃P` 在没有可用候选时归还 `editor.cursor-down` / `editor.cursor-up`（composer 里是既有的渲染行移动）；`Enter` / `Tab` 在没有可用候选时保持各自的原语义；焦点不进浮层。
2. `bindings-panel`：`Enter` 展开详情而不是关闭面板；捕获等待态里 `⌃G` 作为待查询的键被捕获而不关闭（既有规格；`Esc` 在该态取消捕获）；面板是模态，`Tab` 在面板内循环而不是离开。`Esc` 与 `⌃G` 在其余状态下同样逐级（清捕获 → 清查询 → 关面板）。
3. `vault-switcher`：切换成功后焦点由新 vault 的装载流程决定，不归还发起处。
4. `search`、`settings-panel` 这类模态面板：`Tab` 在面板内循环，不触发「焦点离开即关闭」。

#### Scenario: ⌃N / ⌃P 与 ↑ / ↓ 在文件树右键菜单里完全等价并在到端钳制

- **WHEN** 右键一个文件树条目打开菜单（游标在首项），依次按 `⌃N`、`↓`、`⌃P`、`↑`，再连按 `⌃N` 直到越过末项一次，随后连按 `⌃P` 直到越过首项一次
- **THEN** 游标依次落在第 2、3、2、1 项，越过末项后停在末项、越过首项后停在首项，没有一步回卷；编辑器选区与文档逐字节不变

#### Scenario: ⌃G 与 Esc 对每类浮层同样关闭并归还焦点

- **WHEN** 分别对标签右键菜单、大纲浮层、vault 切换浮层、harness 档位与沙箱浮层、设置面板各自打开后按 `⌃G`，再各自重新打开后按 `Esc`
- **THEN** 十次操作每次都只收起该浮层，且 `⌃G` 与 `Esc` 的结果（浮层状态、焦点落点、选区、文档）逐项相同；焦点不在 `body`

#### Scenario: ⌃G 不收起 harness 面板

- **WHEN** harness 面板打开、焦点在 composer、没有任何浮层，按 `⌃G`；随后打开档位与沙箱浮层，按 `⌃G`
- **THEN** 第一次 `⌃G` 没有任何产品动作，面板保持打开；第二次只收起档位与沙箱浮层，面板保持打开，焦点回到档位 chip

#### Scenario: 候选类的 ⌃N / ⌃P 在无候选时归还光标移动

- **WHEN** wikilink 候选打开，按 `⌃N` 两次后按 `Esc` 关闭候选，在多行文本中再按 `⌃N`
- **THEN** 前两次只移动候选游标、编辑器光标不动；候选关闭后的 `⌃N` 恢复为编辑器光标下移一行，文档逐字节不变

#### Scenario: 无输入框的菜单也在组合期让路

- **WHEN** 标签右键菜单打开，向持焦元素派发 `isComposing` 为真的 `ArrowDown`、`⌃N`、`Enter`、`Escape`、`⌃G` 的 keydown，另派发一次 `keyCode === 229` 的 `ArrowDown`
- **THEN** 游标不动、菜单不关闭、没有菜单项被执行，这些事件的 `defaultPrevented` 均为 false

#### Scenario: 焦点离开持焦列表类浮层即关闭且不抢焦点

- **WHEN** 标签右键菜单打开后按 `Tab`
- **THEN** 菜单关闭；焦点落在 `Tab` 自然到达的下一个元素上，不被拽回编辑器或触发它的标签

#### Scenario: harness 菜单类浮层可用键盘移动并选定

- **WHEN** 打开档位与沙箱浮层（焦点进入当前档位项），依次按 `↓`、`⌃N`、`↑`、`⌃P`，再按 `Enter`
- **THEN** 焦点在各项之间按序移动、到端钳制；`Enter` 选定当前聚焦的档位，浮层保持打开（既有「选定不自动关」），`Esc` 或 `⌃G` 之后才关闭并回到档位 chip

#### Scenario: 键位提示覆盖实际消费的全部导航键

- **WHEN** 分别打开快速打开、键位面板、大纲与 vault 切换器，读各自的键位提示行
- **THEN** 每条提示都同时包含 `↑↓`、`⌃N` / `⌃P`、`Enter`、`Esc`、`⌃G`，以及该浮层自己的附加键（键位面板另有 `Tab`、`PageUp` / `PageDown`）

#### Scenario: 键位面板的 Esc 与 ⌃G 同样逐级

- **WHEN** 键位面板打开、输入框里有查询串，分别按 `Esc` 两次、再重新打开并输入查询后按 `⌃G` 两次
- **THEN** 两个键的结果逐项相同：第一下只清查询（面板仍开），第二下关闭面板并回到编辑器

#### Scenario: ⌃G 不关别的 pane 的浮层

- **WHEN** 先打开编辑器的查找面板、再打开 harness 面板，焦点在 composer 里按 `⌃G`；另在编辑器里持焦时让 harness 的 Context hover 提示打开，再按 `⌃G`
- **THEN** 两次 `⌃G` 都没有关闭任何浮层、没有收起 harness 面板（别的 pane 的浮层不被关；composer 里与编辑器里的 `⌃G` 回到各自既有归属）；`Esc` 不受归属约束，仍只关栈顶

#### Scenario: 查找面板先于 harness 面板打开时 ⌃G 仍关查找

- **WHEN** 先打开查找面板、再打开 harness 面板（栈顶是 pane 层），焦点在查找输入框里按 `⌃G`
- **THEN** 只关闭查找面板，harness 面板保持打开；再按一次 `⌃G`（栈里只剩 pane 层）没有任何产品动作

#### Scenario: 键位面板的捕获等待态保留 ⌃G 例外

- **WHEN** 键位面板进入「捕获等待态」后按 `⌃G`
- **THEN** `⌃G` 被当作待查询的键捕获、面板不关闭；退出捕获态后再按 `⌃G` 关闭面板

#### Scenario: 链接菜单按合同登记

- **WHEN** 链接菜单（`activatable-elements`「链接菜单」requirement）实现并接入
- **THEN** 登记表里有 `link-menu` 一条（持焦列表类），模块使用共用 helper、没有手写 `Ctrl-N` / `Ctrl-P`；矩阵场景对它与其他持焦列表类跑同一组断言（含 `⌃G` 关闭、组合期让路、焦点离开即关闭），`hint` 为带理由的 `exempt`

#### Scenario: 登记表对账——新浮层漏登记或不用 helper 即判红

- **WHEN** 在源码里新增一处 `registerEscapeLayer("some-new-popup", …)` 但不在浮层登记表登记；或把某个登记为持焦列表类的模块改成手写 `case "Ctrl-N"`
- **THEN** 登记表单测判红并指出该 id 或该模块；补上登记并改用共用 helper 后转绿；删去源码里的某个登记 id 但不改登记表同样判红

#### Scenario: 指针真实移动把游标移到指针所在行

- **WHEN** 打开浮层后把指针真实移动到另一条可进入游标的行上
- **THEN** 游标落到指针所在的那一行，游标的各个观测位（`aria-selected` / `aria-activedescendant`；「焦点即游标」的菜单是 DOM 焦点）指向同一项，至多一条 `aria-selected="true"`；浮层保持打开，没有执行该项的主动作，文档与编辑器选区不变

#### Scenario: 指针移到不可作为游标的行不改游标

- **WHEN** 指针从游标行真实移到一个被禁用的项、分隔线或空态行上，再移回一条可进入游标的行
- **THEN** 停在禁用项 / 分隔线 / 空态行上时游标仍在原行、仍是唯一一条 `aria-selected="true"`；移回可进入游标的行后游标才落到该行

#### Scenario: 浮层打开时已静止在行上的指针不改游标初态

- **WHEN** 指针先停在浮层将要覆盖的一行上，用键盘打开浮层（如大纲，游标初态为当前段），随后引擎在指针未动时补发一条同坐标 `mousemove`
- **THEN** 游标仍在登记的初态行，不跳到指针下的行；之后指针坐标真正变化才移到指针下的那一行

#### Scenario: 静止指针下滚动不改游标

- **WHEN** 长列表里指针停在一行上，用键盘 `↓` / `⌃N` 把游标移到别处并由揭示滚动把另一行搬到静止指针下（或用户滚轮滚动列表）；引擎补发同坐标 `mousemove`
- **THEN** 游标保持键盘所在的那一行；静止指针下的行不获得第二条标记，游标行仍是唯一 `aria-selected="true"` 的项

#### Scenario: 带筛选输入框的浮层输入时静止指针不夺回游标

- **WHEN** 指针静止在结果列表的某一行上，在大纲 / vault 切换器 / Quick Open / 键位面板的筛选框键入查询使结果集刷新，随后再按键盘移动游标；另在输入法组合期真实移动指针
- **THEN** 查询每次刷新都把游标按该浮层的既有规则摆放（首条命中或全量态起点），静止指针不改它；键盘仍按既有规则移动；组合期的键盘让路与结果集不刷新不变，指针真实移动按坐标判据接管，组合结束后的唯一一次刷新再按最终查询串摆放游标

### Requirement: 标签 pin 命令——tab.toggle-pin

系统 SHALL 提供命令 `tab.toggle-pin`，作用域 SHALL 为 `global`（标签是窗口级对象，与其它
`tab.*` 同族）。它 SHALL 切换活跃 pane 前台标签的 pin 状态（未 pin → pin、pin → unpin），
复用 `multi-tabs` 的「pin 标签的固定位置与生命周期」的同一份状态与切换实现，MUST NOT 另建
第二套 pin 状态，也 MUST NOT 与右键菜单的 Pin Tab / Unpin Tab 行为分叉；右键菜单路径按右键
目标切换，命令路径只作用活跃 pane 的前台标签，非活跃 pane 的标签 MUST NOT 受影响。活跃 pane
没有带路径标签（空工作区）时命令 SHALL 为无操作，不报错、不提示；图片标签是带路径标签，
命令照常切换其 pin 状态；**vault 外只读标签不能 pin**，当前台是它时命令 SHALL 为空动作（不报错、
不提示、不改顺序或状态；口径见 `multi-tabs` 的「pin 标签的固定位置与生命周期」）。

`tab.toggle-pin` SHALL 默认不绑键，并登记进 `KEYLESS_COMMAND_IDS`（`src/keys.ts`，见「统一键位
分发表」的默认不绑键出口）：本版不为它占用默认键位，用户可经 `[keys]` 自行绑定 / 解绑。它
SHALL 出现在 `COMMAND_IDS`、`GLOBAL_COMMAND_IDS`、`COMMAND_META` 与键位面板的标签功能族；`COMMAND_IDS` /
`KEY_BINDINGS` / `KEYLESS_COMMAND_IDS` 三者对账 SHALL 逐条保持（在清单里才可无默认绑定）。
命令的人类标签与别名 SHALL 走 `COMMAND_META` 的既有单一来源，MUST NOT 在键位面板另写字面量。

#### Scenario: tab.toggle-pin 切换活跃 pane 前台标签

- **WHEN** 活跃 pane 的标签 A、B 中 A 是前台；执行 `tab.toggle-pin`，再执行一次
- **THEN** 第一次 A 变 pin 并排到最左，第二次 A 取消 pin 并回到未 pin 组的打开顺序位置；两次的
  前台仍是 A，未 pin 的 B 不变；双 pane 时另一 pane 的标签不受影响

#### Scenario: 空工作区时 tab.toggle-pin 无操作

- **WHEN** 活跃 pane 没有任何带路径标签（空工作区），执行 `tab.toggle-pin`
- **THEN** 无操作：不报错、不提示、不产生标签或 dirty

#### Scenario: vault 外只读标签上 tab.toggle-pin 为空动作

- **WHEN** 活跃 pane 前台是一个 vault 外只读标签，执行 `tab.toggle-pin`
- **THEN** 无操作：不报错、不提示、不改变标签顺序，不出现 pin 图标，不产生 pin 状态

#### Scenario: 默认不绑键但可经 keys 重绑并列入键位面板

- **WHEN** 装配应用并对账 `COMMAND_IDS` / `KEY_BINDINGS` / `KEYLESS_COMMAND_IDS`；另在 `[keys]`
  里为 `tab.toggle-pin` 指定一个未占用键位并打开键位面板
- **THEN** `tab.toggle-pin` 在 `COMMAND_IDS` 与 `COMMAND_META` 中、恒在 `KEYLESS_COMMAND_IDS` 里且
  不在默认 `KEY_BINDINGS` 里，三者对账通过；面板列出该命令与生效键位（重绑后显示新键位），
  触发该键执行的是同一份 pin 切换

### Requirement: 链接跟随的脚注分支

`link.follow`（`⌘⏎`）与普通点击、`⌘`-点击的同一条跟随链路 SHALL 处理脚注：光标或点击处是**有对应定义**的引用点时，跳到该定义；是**至少有一处匹配引用**的定义标签时跳回引用：只有 1 处匹配引用时三种手势都直接跳到该处；2 处以上时普通点击弹出**引用列表**（见 activatable-elements 的「脚注的激活与外观」），`⌘`-点击与 `⌘⏎` 直达文档中第一处匹配引用。引用点上三种手势结果相同；都在当前文档内完成，MUST NOT 新开标签、MUST NOT 产生任何打开请求。

引用列表选中某项时跳到该引用，落点与直接跳回相同。跳转 SHALL 是一次只改选区的事务：引用 → 定义时光标落在定义正文起点（`]:` 之后首个非空白字符，正文为空时落在 `:` 之后）；定义 → 引用时光标落在该引用的 `[` 之前；目标行 SHALL 滚入视口。跳转 MUST NOT 改写文档、MUST NOT 进入撤销栈、MUST NOT 写文档访问历史（`multi-tabs` 的「每标签的文档访问历史」只记跨文档），MUST NOT 落 `link_open` 诊断事件。

无定义的引用点与无引用的定义标签 SHALL 无操作（不移动选区、不给提示），与其保持原文的外观一致。`⌥⏎`（`link.actions`）对脚注 MUST NOT 消费。判定 SHALL 只经脚注适配函数取得，MUST NOT 在跟随链路里另写一套脚注识别。

#### Scenario: ⌘⏎ 从引用跳到定义

- **WHEN** 光标在 `正文[^src-a]。` 的 `[^src-a]` 内，文末有 `[^src-a]: 合成出处`，按下 `⌘⏎`
- **THEN** 光标落在 `合成出处` 的起点，该行在视口内；文档、撤销栈与文档访问历史不变；诊断日志没有 `link_open`

#### Scenario: 普通点击定义标签跳回第一处引用

- **WHEN** 文档只有一处 `[^src-b]` 引用，普通点击定义行的 `[^src-b]:`
- **THEN** 光标落在该引用的 `[` 之前，不弹菜单，标签数不变

#### Scenario: ⌘⏎ 在多引用定义上直达第一处

- **WHEN** 文档有两处 `[^src-a]` 引用，光标在定义标签内按 `⌘⏎`
- **THEN** 不弹菜单，光标落在第一处引用的 `[` 之前
