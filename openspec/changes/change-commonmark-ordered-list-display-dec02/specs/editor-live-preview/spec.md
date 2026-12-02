## ADDED Requirements

### Requirement: 有序列表显示编号遵循 CommonMark

md 模式的有序列表 marker SHALL 显示 CommonMark 口径的编号：每组（`OrderedList` 节点）的起始编号
SHALL 取该组**首项**的源码数字（`1.` → 1、`5.` → 5、`3)` → 3），组内第 k 项（1 基）SHALL 显示
`起始 + k − 1` 加尾点。后续项的源码数字 MUST NOT 参与显示编号（`1. / 1. / 1.` 的组显示
`1. / 2. / 3.`，不显示 `1. / 1. / 1.`）；嵌套组的编号 MUST NOT 拼接父项编号（`1.` 下的子组显示
`1. / 2.`，不显示 `1.1 / 1.2`），每一层只由自己的首项源码数字起算。ul 父项、任务标记与 ul glyph
不受本条影响。

显示编号只是渲染结果：本 requirement MUST NOT 改写文档（源码编号、marker 字符与空白逐字节不变，
ADR 0003 §3 铁律），MUST NOT 引入保存时重排；编辑后的陈旧组重扫 MUST 最终归位到上述口径，MUST NOT
永久停留在旧编号。

#### Scenario: 组起始编号取首项源码数字

- **WHEN** 打开 `5. alpha\n6. beta\n7. gamma` 或 `3) alpha\n9) beta`
- **THEN** 三项显示为 `5. / 6. / 7.`（`)` 分隔符归一见既有显示口径，显示 `3. / 4.`）

#### Scenario: 后续项源码数字不参与

- **WHEN** 打开 `7. alpha\n1. beta\n3. gamma` 或 `1. alpha\n1. beta\n1. gamma`
- **THEN** 显示为 `7. / 8. / 9.` 与 `1. / 2. / 3.`：只有组首项的源码数字参与起号

#### Scenario: 嵌套组不拼父项编号

- **WHEN** 打开 `1. parent\n   1. child\n   2. child two` 或 `5. parent\n   3. child\n   9. child two`
- **THEN** 两个子组分别显示 `1. / 2.` 与 `3. / 4.`，父组显示 `1.` 与 `5.`；MUST NOT 出现
  `1.1` / `5.3` 这类复合编号

#### Scenario: 渲染不改写文档

- **WHEN** 任意有序列表（含 start>1、重复源码 1、多层嵌套、混合 ul / ol）渲染完成
- **THEN** `EditorState.doc` 与保存载荷逐字节保持源码，渲染前后文档相同

#### Scenario: 编辑首项数字后编号归位

- **WHEN** 在 `1. uno\n2. dos\n3. tres` 的首项行首插入 `7`（源码首项变为 `71.`）
- **THEN** 重扫发布后显示编号为 `71. / 72. / 73.`，文档只含用户键入的那一笔；此后把第二项源码
  改成 `92.` MUST NOT 改变任何显示编号

## MODIFIED Requirements

### Requirement: Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）

md 模式 SHALL 在基础装饰之外渲染下列三类结构（M138 落地），三者均 MUST NOT 改写文档内容（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3 铁律）：

1. **分隔线**：`---` / `***` / `___` 主题行 SHALL 渲染为一条横线（replace widget，读屏名「分隔线」），渲染态 MUST NOT 露出源码标记。**文档首部 frontmatter 块内的 `---` 定界符 MUST NOT 被当作分隔线**（frontmatter 判定复用既有唯一实现，toc 与装饰层不得各写一份）。横线的宽度 SHALL 取阅读栏宽，本体 SHALL 不参与行高计算；光标或选区触及该行时 SHALL 显露源码（否则作者既看不到光标也看不到刚敲入的字符）。
2. **围栏代码块着色**：带 info string 且语言在收录表内的围栏代码块 SHALL 按该语言着色，token 色值 MUST 取自 design tokens 的语法高亮 token（`--tk-k` keyword / `--tk-s` string / `--tk-n` number / `--tk-c` comment，三主题各一份值；MUST NOT 在 token 层之外引入字面色值，MUST NOT 再借用 callout 色或正文层级色充当高亮色）；同一段代码经围栏渲染与整文件（code 模式）打开时 SHALL 得到同一套 tag 与配色，MUST NOT 出现两侧漂移。**该一致性 SHALL 由两侧共用同一张语言表（`src/preview/code.ts` 的 `LANGUAGES`）保证，MUST NOT 由两侧各自维护一份语言或配色表。** 语言相关的键名口径按各自 capability 条目处置：json 见「JSON 键名与值分色」，yaml 见「YAML 代码块的键名配色」。info string 缺失、语言不在收录表内时 SHALL 保持纯文本（源码逐字保留，MUST NOT 用近似 parser 冒充着色）。块级 mermaid 走自身的 widget 渲染路径，不适用本条。围栏代码块的分隔行与源码 SHALL 保持可选中的原文，装饰 MUST NOT 吞掉字符。着色 SHALL 受单一代码块长度上限约束（超过即回落纯文本，MUST NOT 因语言不同而放宽）。**已知例外（如实记录，缺陷在案）**：toml 的表头 `[x]` 与 `true` / `false`、日期共用 legacy mode 的同一个 `atom` token（`@codemirror/legacy-modes` 的 `mode/toml.js:44,57,59`），tokenTable 按 token 名映射、分不开三者，因此表头取的是字面量色（与数字、布尔同色）——两侧口径一致（不构成漂移），修它需要改 vendored mode 的词法，本 capability 记为接受现状，记 `docs/backlog.md`。
3. **引用内列表**：引用块（含嵌套引用 `> >`）内的有序 / 无序 / 任务列表 SHALL 与正文里的列表走同一套标记装饰与正文对齐——行首连续的 `>` 与紧随空格、以及列表标记 SHALL 在渲染态被隐藏；callout 内的列表与普通引用内的列表同一口径（callout 本就是 blockquote）。嵌套层级与任务状态 SHALL 保留；源码里的列表编号 MUST NOT 被改写，显示编号 SHALL 按「有序列表显示编号遵循 CommonMark」requirement 由各有序组自己的首项源码数字起算（不是复合多级编号）。

三项装饰 SHALL 遵守本 spec 的视口增量纪律（`live preview 装饰层` requirement）：只为可见区域构建，MUST NOT 因这三项在打开文档时引入全量构建。

#### Scenario: 分隔线渲染且 frontmatter 不误渲

- **WHEN** 打开一份首部含 frontmatter（`---` 定界符）且正文另有一行 `---` 的 Markdown
- **THEN** 正文那行渲染为一条横线（宽度取栏宽、本体不占行高、读屏名为「分隔线」），源码 `---` 在渲染态不可见；frontmatter 的定界符 MUST NOT 被渲染为横线（frontmatter 区按自身口径呈现）

#### Scenario: 光标落在分隔线行显露源码

- **WHEN** 把光标移到渲染为横线的那一行
- **THEN** 该行显露 `---` 原文、横线让位；光标移开后恢复横线渲染，两种状态下文档内容不变

#### Scenario: 收录语言着色、未收录语言保持纯文本

- **WHEN** md 文档里有两个围栏代码块，一个 info string 为 `python`、另一个为 `brainfuck`（不在收录表内）
- **THEN** python 块按语言取色（色值取自 `--tk-*` 语法高亮 token），brainfuck 块按纯文本显示且源码逐字可读可选中；同一段 python 代码在只读 `.py` 文件（code 模式）里取到同一套配色

#### Scenario: 两侧语言与配色表同源

- **WHEN** 任何一门收录语言在只读文件（code 模式）与 md 围栏代码块里渲染同一段代码
- **THEN** 两侧取到同一套 tag 与同一组色值；系统 MUST NOT 存在第二份语言表或配色表可供两侧分别取用（语言表的增删在两侧同时生效）

#### Scenario: 着色受长度上限约束且与语言无关

- **WHEN** 任一收录语言的围栏代码块长度超过单一代码块的长度上限（回落阈值）
- **THEN** 该块回落为纯文本、不产出任何 token 装饰；该上限对收录语言一律适用，MUST NOT 因语言不同而放宽（MUST NOT 只对部分语言生效）

#### Scenario: 引用内的列表按常规列表渲染

- **WHEN** 打开含 `> - 甲` `> - 乙` 以及嵌套 `> > 1. 丙` 的 Markdown
- **THEN** 引用内的列表以常规列表呈现（标记换列表符号、正文缩进对齐、层级保留），`>` 与 `-` / `1.` 等标记在渲染态不可见；文档内容逐字节不变

### Requirement: 列表内容起点输入的跨层一致性

在未被用户单字符键位覆盖的默认文本输入路径，任意列表项内容起点（真列表/嵌套项的 `listLineRender.hidden.to`，或裸 marker 行编辑态的内容起点）SHALL 接受普通 `insertText`、IME 组合更新、组合中删除与组合提交。提交文本 MUST 只插入当前空光标或替换当前选区；marker 源码、尾随空白及其他列表项 MUST 逐字节不变，空光标场景的 `selection.main.head` MUST 落在提交文本末尾。

渲染稳定后，每个可见列表项 MUST 恰有一个 marker widget；其显示 glyph / 有序编号、计算样式与正文起点 x MUST 保持输入前同合同，普通输入、组合更新 / 删除与组合提交 MUST NOT 造成 marker 丢失、重复、相邻行 DOM 清空或正文悬挂位置漂移。marker widget 与正文在 DOM/AX 中可序列化为无空格的拼接文本（例如源码 `7. a` 呈现为 `7.a`）；该形状是渲染结果，MUST NOT 被用作改写文档、拒收输入或恢复旧吞弃护栏的依据。专项不变量与证伪口径见 `docs/specs/lists.md` L6。

组合中 Backspace SHALL 只删除组合起点之后、光标之前的一个完整字素；marked text 已空时 MUST 消费事件且不改文档，MUST NOT 删除组合前正文、marker 或相邻行。组合期判定 SHALL 使用覆盖完整组合窗口的 `view.compositionStarted`，MUST NOT 只依赖会在组合中删除时错报 false 的 `event.isComposing`；删除类型 SHALL 覆盖 Chromium 的 `deleteContentBackward` 与 WKWebView 实测的 `deleteCompositionText`。该接管 MUST 只发生在上述列表内容起点（含段落后 `- ` 的 setext 候选）；普通段落、表格 cell、代码块等非列表位置的组合删除 SHALL 交回原生 IME。从 compositionstart 到 compositionend，列表装饰 SHALL 保持组合前的 DOM 形态，不得在输入法持有原始文本节点时插入或替换 marker widget；组合结束后 MUST 最终恢复为当前源码对应形态。到达 compositionend 时若 DOM 已有最终候选而 `EditorState` 尚未更新，MUST 等 CM 的 pending MutationRecord flush 后再唤醒重建，MUST NOT 在事件 handler 内同步 dispatch。恢复链 SHALL 以有界工作分片推进，解析未覆盖提交行时以有界重试 / 低频重试继续，MUST NOT 以同步解析整篇文档作为刷新前提，也 MUST NOT 在截止后放弃目标或依赖下一次用户编辑。

单次普通输入或一段完整组合（含更新、删除与提交）SHALL 是一个可撤销编辑：一次 undo 恢复精确输入前文档与选区，一次 redo 恢复精确输入后文档与选区。`input.type.compose.start` MUST NOT 因与前一笔普通输入时间相邻而并入同一历史事件。dirty MUST 继续按当前文档与 `cleanDoc` 逐字比较；显式保存的内容 MUST 逐字等于当前 `EditorState.doc`，保存后该文档成为 dirty 比较基线。本 requirement MUST NOT 改变裸 marker Enter/Backspace、L5 原子导航或 C1 光标几何。

#### Scenario: 连续空有序项点击后在内容起点输入

- **GIVEN** 文档含连续 7 个空有序项，每项恰一个 marker，且已记录各项计算样式与正文起点 x
- **WHEN** 点击第 7 项内容起点并输入 `a`
- **THEN** 文档仅由该空项的 `7. ` 变为 `7. a`，其他项与所有尾随空白逐字不变，选区头从该项内容起点移到 `a` 后
- **AND** DOM/AX 可显示 `7.a`，但保存载荷仍是含 marker 尾随空格的 `7. a`
- **AND** 每项仍恰一个 marker，显示序号、计算样式与正文起点 x 不变；一次 undo/redo 分别恢复精确输入前后文档与选区

#### Scenario: 模型选区与组合提交走同一默认输入合同

- **GIVEN** 光标由 CodeMirror 模型选区置于空有序项、bullet、嵌套项或裸 marker 行的内容起点
- **WHEN** 通过无 `keydown` 的 `insertText` 通道提交普通字符或 IME 组合文本
- **THEN** 仅目标选区被提交文本替换，其他源码逐字不变，选区头落在提交文本末尾
- **AND** marker 数量、显示样式与正文 x 保持稳定，undo/redo、dirty 和显式保存遵循同一跨层合同

#### Scenario: 真实组合过程中的首字符、删空与候选提交

- **GIVEN** 光标位于真 bullet / 有序 / 嵌套 / 裸 marker 的内容起点，或段落后 `- ` 触发 setext 与列表解析切换的位置
- **WHEN** 通过浏览器引擎组合输入 `s`，按 Backspace 删空，在组合起点再按一次 Backspace，随后组合输入并提交候选 `是`
- **THEN** 首字符后只新增 `s`；删空后精确恢复组合前文档与选区；组合起点的额外 Backspace 为 no-op，marker、组合前正文与相邻行源码逐字不变，相邻行 DOM 文本 MUST NOT 被清空
- **AND** 候选提交后文档只新增 `是`，显式保存载荷逐字等于该文档；一次 undo 恢复完整组合前的文档与选区

#### Scenario: 组合期列表装饰不提前重建

- **GIVEN** 段落后 `- ` 尚未渲染列表 marker，光标位于内容起点并进入 IME 组合
- **WHEN** 组合文本使 Markdown 解析结果在 setext 与列表之间切换
- **THEN** 组合期间 marker widget 数量不增加，原始 `- ` 与新 widget MUST NOT 同时出现；组合提交或取消后装饰统一刷新为当前源码对应形态
- **AND** WKWebView 的 `deleteCompositionText` 在即将删空时与 Chromium 的 `deleteContentBackward` 遵循同一组合起点合同

#### Scenario: 保存后的历史与 dirty 基线一致

- **GIVEN** 列表内容起点输入已显式保存，保存载荷等于输入后文档且 dirty 已清除
- **WHEN** 依次执行一次 undo 与一次 redo
- **THEN** undo 恢复输入前文档和选区并因不同于保存基线而标 dirty，redo 恢复输入后文档和选区并重新清除 dirty
- **AND** 整个过程中 marker 数量、计算样式与正文起点 x 不漂移

### Requirement: 块边界纵向几何的源码同步稳定性

md 模式 live preview 下，普通正文、标题与列表项的纵向 padding SHALL 由同步的块边界几何入口统一写入。
该入口 SHALL 只依赖当前源码行形态、既有语法树的块上下文与 frontmatter 范围，MUST NOT 依赖光标 / 选区、
DOM 测量或列表组异步扫描结果。**普通正文行、空行与列表项首行的纵向 padding SHALL 恒为 0**；标题
各级间距 SHALL 保持既有数值；引用、代码、表格与横线 MUST NOT 因该入口获得新的纵向间距。段落之间的纵向
间隔 SHALL 只由空行行高与各块自身的间距承担，MUST NOT 由前一正文行的下距或列表项首行的上距承担。

对于紧邻正文的 bullet / 有序 marker 或 setext 下划线输入前缀，前一正文行的纵向 padding SHALL 恒为 0、
MUST NOT 随 marker 前缀变化；从 marker 首字符到空白再到正文内容的中间状态，**包括当前编辑行在内的所有行**，
其纵向 padding、行盒高度与文本基线 MUST 保持不变。普通正文与列表项 SHALL 共用相同的基础行盒，MUST NOT
以列表 marker 的源码形态、widget 替换或光标驻留为由增加纵向间距。列表组的异步扫描 MAY 修正横向标记宽度或
编号，但 MUST NOT 改变任何行的 padding、行高或光标纵向坐标。几何装饰 MUST NOT 仅因 selection 变化而重建；
IME 组合期 SHALL 沿用列表装饰的冻结与恢复窗口。

**非语义迁移稳定**：空行 ↔ 有字、普通正文内容编辑、光标 / 选区 / 焦点变化等不改变语法块类型的迁移，所有
行的纵向 padding 与行盒高度 SHALL 保持不变；正文末尾标记（END）的位置、CM heightmap 与 gutter 高度 SHALL
同步稳定。滚动出视口再滚回 MUST 得到同一几何。该条款 SHALL 同时有纯函数层与 DOM 层判据——只判 DOM 会
漏掉陈旧 heightmap。

**语义 reflow 有界**：标题、列表、Setext 等块类型成立或消失时，只有受影响语法块内的行 MAY 改变高度；
块外行的高度 MUST 保持不变，其纵向位移 SHALL 等于前面已获批的高度变化之和。MUST NOT 把该条款收窄成
「只许被编辑的那一行变化」——块类型变化本来就会改变块内行的高度。块自身的静态间距不得凌驾于输入期稳定：
普通正文与列表项这类共用正文行高的块，不得在 marker 中间态引入纵向跳变；其他块确有独立台阶时，重排
SHALL 在语义成立后保持局部，MUST NOT 用过渡动画掩盖输入期几何变化。

#### Scenario: 段落后逐键建立 bullet

- **WHEN** 光标在非空正文行末，依次输入 Enter、`-`、空格与中文字符
- **THEN** Enter 后的每个绘制帧中，前一正文行的 padding-bottom 都是 0、行盒等于正常行高；marker 行
  从首个可用帧起纵向 padding 为 0、行盒等于同一正常行高，后续语法树或列表组扫描不得再改变两行高度、
  文本基线或其纵向位置

#### Scenario: 段落后逐键建立有序列表及反向删除

- **WHEN** 光标在非空正文行末，依次输入 Enter、`1`、`.`、空格与正文字符，再逐字删除至空行
- **THEN** 包括 `1`、`.` 与尾随空格等歧义中间态在内的每个绘制帧中，当前行和前一正文行的纵向 padding
  均为 0、行盒均等于正常行高，正在编辑文本的基线不得因列表几何发生变化；marker 成立后的既有字号档
  与字形替换 SHALL 保留，不构成纵向间距例外
- **AND** 后续行只随自然行数变化，不得因列表项上距出现或消失而额外位移

#### Scenario: 空行分隔与嵌套对照

- **WHEN** 同一 marker 输入序列出现在空行之后，或在嵌套有序列表中建立按自身首项源码数字起算的新组
- **THEN** 空行及前序块保持既有几何（空行与普通正文行均为 0 纵向 padding、正常行高）；新组首帧的显示编号
  与正文左缘等于扫描同式结果，列表项与嵌套项的纵向 padding 均为 0，后续横向复核不改变任何纵向几何

#### Scenario: 光标移动与异步扫描不是纵向几何输入

- **WHEN** 同一文档仅发生 selection 变化，或列表后台扫描发布宽度 / 编号结果
- **THEN** 块边界几何入口不依赖这些事件改变判定，所有受影响行的 padding-top / padding-bottom 保持原值

#### Scenario: 文档末尾空行输入首字

- **WHEN** 光标停在文档末尾的空行上，输入第一个字符
- **THEN** 该行的行盒、active gutter 高度、正文末尾标记的位置与文档总高都不变（±1px）；其后无空行可落
  的 8px 下距 MUST NOT 出现在该行

#### Scenario: 非语义迁移不改变未编辑行

- **WHEN** 在段落之间的空行落字（或在 EOF、连续空行、57 行同族的同类形态上落字）后删除该字符
- **THEN** 全篇每一行的纵向 padding 与行盒高度保持不变；文档总高只随自然行数变化

#### Scenario: 语义 reflow 的边界

- **WHEN** 标题的 `## ` 前缀被删除（heading→text），或普通正文行被加上 `## `（text→heading）
- **THEN** 未编辑的前一行行盒 MUST 保持不变；标题行自身按标题台阶改变高度；其后的行只整体位移，位移量
  等于标题行的高度变化（±1px）
