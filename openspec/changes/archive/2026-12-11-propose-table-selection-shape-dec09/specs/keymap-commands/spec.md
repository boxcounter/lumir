# keymap-commands 增量规格

> 起草注记（非规格正文）：扩选命令与 `⇧` 方向键在 grid 表格里的步长、删除 / kill / yank 命令在
> cell 矩形上的口径，随 editor-live-preview 的「选区形状：线性范围与 cell 矩形」一并修订（ADR 0009，
> accepted）。五条既有 requirement 整块复制现行正文后改写；逐条对账见 design.md §3 审计表。

## MODIFIED Requirements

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
