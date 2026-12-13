> 归档对账声明：删除「- **WHEN** 在裸 marker 行（如段落下一行的」
> 归档对账声明：删除「- **WHEN** 在带内容但语法树不接管的有序行（如段落」

## MODIFIED Requirements

### Requirement: Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）

md 模式 SHALL 在基础装饰之外渲染下列三类结构（M138 落地），三者均 MUST NOT 改写文档内容（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3 铁律）：

1. **分隔线**：`---` / `***` / `___` 主题行 SHALL 渲染为一条横线（replace widget，读屏名「分隔线」），渲染态 MUST NOT 露出源码标记。**文档首部 frontmatter 块内的 `---` 定界符 MUST NOT 被当作分隔线**（frontmatter 判定复用既有唯一实现，toc 与装饰层不得各写一份）。横线的宽度 SHALL 取阅读栏宽，本体 SHALL 不参与行高计算；光标或选区触及该行时 SHALL 显露源码（否则作者既看不到光标也看不到刚敲入的字符）。
2. **围栏代码块着色**：带 info string 且语言在收录表内的围栏代码块 SHALL 按该语言着色，token 色值 MUST 取自 design tokens 的语法高亮 token（`--tk-k` keyword / `--tk-s` string / `--tk-n` number / `--tk-c` comment，三主题各一份值；MUST NOT 在 token 层之外引入字面色值，MUST NOT 再借用 callout 色或正文层级色充当高亮色）；同一段代码经围栏渲染与整文件（code 模式）打开时 SHALL 得到同一套 tag 与配色，MUST NOT 出现两侧漂移。**该一致性 SHALL 由两侧共用同一张语言表（`src/preview/code.ts` 的 `LANGUAGES`）保证，MUST NOT 由两侧各自维护一份语言或配色表。** 语言相关的键名口径按各自 capability 条目处置：json 见「JSON 键名与值分色」，yaml 见「YAML 代码块的键名配色」。info string 缺失、语言不在收录表内时 SHALL 保持纯文本（源码逐字保留，MUST NOT 用近似 parser 冒充着色）。块级 mermaid 走自身的 widget 渲染路径，不适用本条。围栏代码块的分隔行与源码 SHALL 保持可选中的原文，装饰 MUST NOT 吞掉字符。着色 SHALL 受单一代码块长度上限约束（超过即回落纯文本，MUST NOT 因语言不同而放宽）。**已知例外（如实记录，缺陷在案）**：toml 的表头 `[x]` 与 `true` / `false`、日期共用 legacy mode 的同一个 `atom` token（`@codemirror/legacy-modes` 的 `mode/toml.js:44,57,59`），tokenTable 按 token 名映射、分不开三者，因此表头取的是字面量色（与数字、布尔同色）——两侧口径一致（不构成漂移），修它需要改 vendored mode 的词法，本 capability 记为接受现状，记 `docs/backlog.md`。
3. **引用内列表**：引用块（含嵌套引用 `> >`）内的有序 / 无序 / 任务列表 SHALL 与正文里的列表走同一套标记装饰与正文对齐——行首连续的 `>` 与紧随空格、以及列表标记 SHALL 在渲染态被隐藏；callout 内的列表与普通引用内的列表同一口径（callout 本就是 blockquote）。嵌套层级与任务状态 SHALL 保留；源码里的列表编号 MUST NOT 被改写，显示编号 SHALL 按「有序列表显示编号遵循 CommonMark」requirement 由各有序组自己的首项源码数字起算（不是复合多级编号）。

   **容器平移不变量**（change fix-quote-list-indent-dec08；容器链、列表项内的容器与容器内 lazy 行由 change fix-quote-nesting-layout-dec08 补入）：引用（`>`）、callout（`> [!type]`）与列表项是**容器**，可任意嵌套；一行所在的容器由外到内构成**容器链**（如「列表项 > 引用 > callout」）。每个容器的内容区 SHALL 按顶层文档的同一套横向几何排版，再整体平移到该容器的**内容左缘**：引用 / callout 的内容左缘 = 它的竖线左缘 + 竖线宽 + 该类容器内距；列表项的内容左缘 = 项正文列（与该项 marker 行正文首字符 x、以及缩进恰为项内容列的真续行首字符 x 相同）；引用 / callout 的竖线左缘 = 包住它的上一层容器的内容左缘（链的最外层即正文左缘）。在任意容器链内的段落行、列表行（无序 / 有序 / 多位编号 / 嵌套 / 任务项的项首行与真续行）与 lazy continuation 行上，逐项 SHALL 成立：(a) `marker 盒左缘 − 链内容左缘` == 顶层同项的 `marker 盒左缘 − 顶层内容左缘`；(b) `正文首字符 x − marker 盒左缘` 与顶层同项相等（悬挂宽度不随容器变）；(c) 软折行的续行左缘 == 本项正文首字符 x；(d) 引用 / callout 内段落首字符 x == 它的竖线左缘 + 竖线宽 + 容器内距；(e) 链里每一层引用 / callout SHALL 画且只画一条竖线，第 i 层竖线的左缘落在第 i−1 层的内容左缘上——嵌套引用 `> >` 是两条竖线、两份内距，MUST NOT 共用一条竖线一份内距；(f) 容器里的 lazy continuation 行（容器前缀——每层 `>` 加一列分隔符（tab 口径见下）——之后没有缩进，语法树把它解析进列表项段落，如 `> - a` 下一行 `> b`）SHALL 落在该容器的内容左缘，与顶层无缩进 lazy 行（`docs/specs/lists.md` L1 的 X(0) = 0）平移进容器同位（MUST NOT 落在列表正文列）；(g) 引用 / callout 是列表嵌套的边界：引用里的列表从深度 1 起算（marker glyph、字号档、内容列都按顶层列表），即使该引用本身嵌在列表项里；(h) 引用 / callout 起于列表项的**项首行**（`- > 引文`、`1. > 引文`、`- > [!tip] 标题`）时，该项 marker SHALL 留在兄弟项的 marker 列（MUST NOT 被推进竖线之后），竖线落在项正文列，首行正文与 callout 类型标签落在该容器的内容左缘、与后续行对齐；(i) 最内层引用段落的 lazy 续行（省掉最内层 `>`，或连外层前缀与项缩进一起省掉，如 `- a` / `  > b` / `  c`）SHALL 落在该引用的内容左缘。(j) 容器里的围栏代码块、表格与块级公式 SHALL 以该容器的内容左缘为块左缘——块的 wrapper / widget（`.cm-lp-codeblock-scroll` / `.cm-lp-table` / `.cm-lp-math-block`）SHALL 随容器整体平移，MUST NOT 停在文档内容列（缺陷形态：块左缘 == 顶层左缘，比容器内容左缘少一份「竖线 + 内距」之和）；只在列表项里的块（链里没有引用）同样 SHALL 以项正文列为块左缘；链里每一层的竖线 SHALL 沿块的行连续画出，与同一容器段落行上的竖线同 x、同色，选区跨过块时 MUST 与段落行的竖线一样可见；块盒右缘 MUST NOT 越过阅读栏，代码块 / 表格的横向滚动 SHALL 发生在块内（可用宽度随容器内距收窄），MUST NOT 变成整窗横滚；块内源码 MUST NOT 带容器前缀——代码行在渲染态隐藏每行的容器前缀（光标驻留该行时与 `>` 同口径显露），块级公式交给公式渲染的源码 SHALL 先逐行剥掉容器前缀（`> x = y` MUST NOT 渲染出 `>` 运算符），剥离口径与本条的容器链判定是同一份（每层 `>` 加一列分隔符、列表项缩进到项内容列）。列表项内的容器行，其每个 `>` 之前的源码缩进、以及段落 lazy 续行前缀之后的缩进 SHALL 在渲染态隐藏（光标或选区驻留该行时与 `>` 同口径显露，显露态下在缩进里键入只插入所键入的字符），MUST NOT 以可见空白的形式出现在竖线之后。判 lazy 时 `>` 之后的 tab 按 CommonMark §2.2 展开到 4 列制表位，其中 1 列是分隔符、其余列算缩进（`> - a` 下一行 `>\tb` 是真续行）。竖线宽、每类容器内距与 callout 各族的色条 / 底色 SHALL 各只有一处写值，最内层行盒与外层竖线 MUST 读同一份值；列表行的内容列 MUST NOT 覆盖掉容器内距（缺陷形态：容器内 marker 贴着竖线、与顶层 marker 同 x）。外层竖线取与最内层相同的颜色还是减淡一档属观感参数，不在本条判据内（本条钉条数与位置）；但容器链相同的各行上，同一层竖线 MUST 同色，项首行与其后续行 MUST 同色——普通引用竖线的颜色只按「是否为本行容器链的最内层」取，MUST NOT 因本行是项首行（竖线画在行盒边框还是另一层）而变；同一层在不同容器链的行上（如 `> 甲` 下接 `> > 乙` 的第 1 层）可因最内层与否而取不同颜色。不变量在每个字号档都成立：容器内距是固定像素值、不随字号变，marker 单位随档缩放，平移关系不变。本条 MUST NOT 改写文档字节；单层、且不在列表项里的引用 / callout 的竖线、内距值与配色 MUST 与修订前逐值相同。

   **已知边界（不在本条判据内，如实记录）**：其一，容器内（引用 / callout 前缀之后）的列表续行仍按本条既有口径隐藏行首缩进：带 1–3 个空格缩进的 lazy 行、缩进多于或少于项内容列的真续行都渲染在列表正文列。顶层（不在引用 / callout 里）的同形行自 change `show-list-leading-whitespace-dec12` 起按「列表项段落行的行首空白可见与列映射几何」requirement 显示为可见空白并按列映射定位，两者不再一致；容器内这一档由后续的引用 / callout 空白 change 统一处理（`docs/specs/lists.md` 的已知边界「容器内的列表续行」）。其二，判据覆盖容器内的段落行、列表行、lazy 行与块级结构（围栏代码块、表格、块级公式）；容器里的 mermaid 图的横向几何不在本条判据内。其三，callout 起于列表项首行时，这一行保持列表行的字号（callout 正文的小一档字号不施加在 marker 行上）。其四，callout 套 callout 时内层底色直接画在正文面上、不与外层底色叠合（浅色主题下两层 tint 都是实色，观感与叠合一致；暗色主题的半透明 tint 不叠合），属观感取舍，不在判据内。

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

#### Scenario: 容器内列表几何等于顶层列表几何平移容器内距

- **WHEN** 打开一份同时含顶层列表与引用 / 嵌套引用 `> >` / callout / 引用内 callout 的 Markdown，各容器内放与顶层同形的无序、有序、两位编号有序、嵌套 ul→ol 与任务列表（每组首项长到软折行），以及段落后紧跟的非 1 起号有序行（语法树判为段落）
- **THEN** 每个容器内每一项的「marker 盒左缘 − 容器内段落首字符 x」与顶层同项的「marker 盒左缘 − 顶层段落首字符 x」相差不超过 0.5px，「正文首字符 x − marker 盒左缘」与顶层同项相差不超过 0.5px，长项续行左缘与正文首字符 x 相差不超过 1px；各容器里段落后的非 1 起号有序行按段落文字显示，首字符 x 与该容器段落首字符 x 相差不超过 0.5px，光标驻留时不变；把编辑器字号提高一档后以上关系仍成立；文档内容逐字节不变

#### Scenario: 嵌套引用每层一条竖线、一份内距

- **WHEN** 打开含 `> 甲`、`> > 乙`、`> > > 丙` 三层引用，以及引用内 callout `> > [!tip]`、callout 内引用、callout 套 callout 的 Markdown
- **THEN** 每一行左侧的竖线条数等于它所在的引用 / callout 层数，第 i 层竖线左缘与第 i−1 层内容左缘相差不超过 1.5px，各层段落首字符 x 等于顶层段落 x 加各层「竖线 + 内距」之和（偏差不超过 0.5px）；单层引用与单层 callout 的几何与修订前逐值相同；文档内容逐字节不变

#### Scenario: 列表项内的引用 / callout 平移到项正文列

- **WHEN** 打开含 `- outer` 下接 `  > para`、`  > - inner`，以及 `- item` 下接 `  > [!tip] title`、`  > body` 的 Markdown
- **THEN** 引用 / callout 的竖线左缘落在 `outer` / `item` 的项正文列上（与该项真续行首字符 x 相差不超过 1.5px），`>` 之前的两个空格在渲染态不可见，引用段落首字符 x = 竖线左缘 + 竖线宽 + 内距；`inner` 的 marker 与引用段落首字符同 x，glyph 与悬挂宽度同顶层第 1 层列表；文档内容逐字节不变

#### Scenario: 容器内的 lazy continuation 行落在容器内容左缘

- **WHEN** 打开含 `> - item` 下接 `> lazy`（以及嵌套引用、callout、列表项内引用里的同形两行）的 Markdown
- **THEN** `lazy` 行首字符 x 等于同一容器内段落首字符 x（偏差不超过 0.5px），MUST NOT 落在 `item` 的正文列；`> - item` 下接 `>   cont`（前缀后带缩进）的行仍按真续行落在正文列；顶层 `- item` 下接 `lazy` 的渲染与修订前逐值相同

#### Scenario: 引用起于列表项首行时 marker 留在 marker 列

- **WHEN** 打开含 `- 兄弟项`、`- > 首行引文`、`  > 第二行`，以及 `1. > 有序项引文`、`- > [!tip] 标题` 的 Markdown
- **THEN** 每个起引用的项的 marker 与兄弟项 marker 同 x（偏差不超过 0.5px），竖线落在项正文列，首行正文（或 callout 类型标签）与下一行引用正文同 x（偏差不超过 1px）；文档内容逐字节不变

#### Scenario: 列表项内引用的缩进随光标显露

- **WHEN** 光标或选区落在 `- outer` 下的 `  > 引文` 行上，随后离开；再把光标放在该行行首缩进的第 2 列键入一个字符
- **THEN** 驻留时该行显示 `  > 引文` 原文（缩进与 `>` 可见），离开后缩进与 `>` 隐藏；键入后文档只在该位置多出所键入的字符

#### Scenario: 容器内块级结构左缘落在容器内容左缘

- **WHEN** 打开一份同时含顶层与引用 / 嵌套引用 / callout / 列表项内引用 / 无序 / 有序 / 嵌套列表项的 Markdown，各容器（含任意容器链）内放一段落与围栏代码块、表格、块级公式各一个，再让选区跨过全文
- **THEN** 每个容器里每个块级结构的块左缘与同一容器内段落首字符 x 相差不超过 1px；块旁的竖线与该容器段落行上的竖线条数、x（偏差不超过 1.5px）与颜色都相同；块盒右缘不越过段落行盒右缘，超长代码行在块内横滚、编辑区不出现整窗横滚；代码行首字符是代码本身，公式渲染源码不含 `>` 与项缩进；选中态下块旁竖线仍与段落行同色；把编辑器字号提高一档后以上关系仍成立；文档内容逐字节不变

#### Scenario: 容器里的块源码随光标显露

- **WHEN** 光标落在 `- outer` 下 `  > ` 引用里的代码行上，随后离开；再把选区放进同一引用里的块级公式
- **THEN** 驻留时代码行显示 `  > ` 容器前缀，离开后隐藏；选区进入公式时公式退回源码行，源码行照旧带容器竖线、与引用段落行的行盒左缘相同；离开后公式恢复渲染；文档内容逐字节不变

### Requirement: Enter 换行与自动缩进

`Enter` 在可编辑会话中的换行行为 SHALL 按**光标所在的结构上下文**分派，逐条口径如下
（各条的实测依据与来源见 `openspec/changes/archive/2026-09-28-enter-auto-indent/design.md`
§1 / §4；本次回落收窄的边界与对照见 `openspec/changes/fix-list-enter-indent-nov21/proposal.md`）：

- **md 模式的非结构行**（行首是列表 marker 形文本、语法树却判为段落一行的行，如 `para\n1. `、
  `para\n2. x`、`- a` 下的 `  1. `；定义见「Markdown 结构的显示与按键共用语法树判定」）：`Enter` SHALL 与
  同一位置的普通文字同判，按下列各条中该行所在容器的规则处理（列表项 / 引用内由上游续行，其外
  按段落平换行），MUST NOT 按 marker 形态另行分派——MUST NOT 删去 marker 退出、MUST NOT 续出下一
  序号。只读会话 MUST NOT 产生文档变更（含真实列表 / 引用的上游续行路径，守卫在命令入口统一生效）。
- **md 模式的列表项 / 引用内**：`Enter` SHALL 续写同级标记并保持该项的嵌套层级（无序项续标记、
  有序项续下一个序号、引用续 `> `）。这条是**既有行为**（编辑器内核所装 markdown 语言支持包
  自带的键位），本 change MUST NOT 改变它。**例外（M399，Alex 裁决的主流模式）**：空列表项
  （marker 之后只有空白）上的 `Enter` SHALL 删去一级列表标记——顶层空项变为普通空行（该行保留、
  光标留在该行行首、MUST NOT 额外新增行），嵌套空项凸一级（仍是列表项，逐层退出）。实现取上游
  同一命令的 `nonTightLists: false` 配置版；上游默认配置对「tight 两
  item 列表的空第二项」的「插空行把列表变松、marker 保留」分支 MUST NOT 再出现。该退出行为 MUST NOT 随
  `editor.auto_indent` 开关分叉（列表语义与缩进开关无关）。
- **md 模式的有序列表自动编号重排**：`Enter` 使上游续行命令的自动编号重排
  （`renumberList`）改动**已有**有序项的字面序号、并因此改变该项的内容列时（如 `9.` → `10.`、
  `99.` → `100.`），该受影响项的后代行缩进 SHALL 同步平移**相同列数**，保持重排前后的解析
  嵌套深度与文本语义（后代列表项仍嵌在该项内、代码块 / 引用 / 段落的相对缩进不变）。内容列
  未变的项（如 `8.` → `9.`）与其后代 MUST NOT 被改写；其它列表组与文档其余部分 MUST 逐字节
  不变。平移 SHALL 按 CommonMark 的 4 列制表位语义计算：含 tab 的缩进 MUST NOT 因平移改变
  既有 tab 的停位含义，后代 marker 的解析列 MUST 恰等于「新内容列 + 原相对偏移」；引用前缀
  按 CommonMark 允许每层 `>` 前有 0–3 个空格识别（` > 1.` 合法），并与渲染层共用同一份
  marker 判定。调整 MUST 与该次 `Enter` 在同一编辑事务内完成（一次撤销即还原到按键前），
  MUST NOT 在保存链路修补，MUST NOT 全局格式化，MUST NOT 改写 Lumir 的复合显示编号。
  新插入的 marker 行不是「已有项的内容列变化」，不在本条内。
- **code 模式**：`Enter` SHALL 插入换行，且新行的缩进 SHALL 取该文件语言的**语法缩进**（由编辑器
  内核的缩进服务按语法树判定）；该语言没有缩进规则时（如 `shell` / `toml` / `yaml` / 未收录扩展的
  纯文本），SHALL 沿用光标所在行的行首空白。
- **md 模式的围栏代码块与缩进代码块内**：`Enter` SHALL 插入换行并沿用光标所在行的行首空白。
  MUST NOT 在该上下文里续写列表标记（围栏内的 `- x` 是代码文本，不是列表项）。本 change MUST NOT 为围栏内容引入语法级缩进——围栏内容在编辑器的语法树里没有子语言，本 change 如实登记这条能力
  边界，MUST NOT 假装已覆盖。
- **md 模式的矩形且未降级 grid 表格内**：`Enter` 与 `Shift-Enter` MUST NOT 向文档插入换行，
  不得拆散 grid 或让 cell 数据错位。判据 SHALL 复用表格模型的 `rectangular && !degraded`
  （`findTables` / `tableAt` 与既有渲染同一份过滤），MUST NOT 另写 pipe 正则；表块判定
  SHALL 取 caret 所在行与 `Table` 范围相交（引用前缀行不能漏）。折叠 caret 位于 cell 内容区
  时，按键 SHALL 把 caret 移到下一数据行同列 cell 的内容起点：表头 → 第一数据行，数据行 →
  紧随其后的数据行；内容起点复用 `cellContentRange` 的左侧对齐空白之后（空 cell 取 cell
  左缘）。已是最后数据行、分隔行、管道 / 空隙 / 行首尾与块内其他位置时，按键 SHALL 只消费，
  caret 与文档逐字节不变。与 grid 表块相交的非空选区（含 cell 矩形与跨表格边界的选区，形状口径见「选区形状：线性范围与
  cell 矩形」）按 `Enter` / `Shift-Enter` SHALL 只消费，文档与选区（含其形状与整格高亮）MUST
  逐字节不变。上述导航 SHALL 与 `editor.auto_indent` 无关；纯选区
  事务 MUST NOT 新增撤销步；只读会话 MUST NOT 产生文档变更。降级表与非矩形表 MUST NOT 进入
  本条，继续按原生源码换行编辑；grid 外的 `Enter` / `Shift-Enter` 不变。本条 MUST NOT 插入
  `<br>`、新增 / 删除行列、引入多行 cell，也 MUST NOT 改动渲染 / DOM 回读闸门 / `Tab`。
- **md 模式的正文段落与列表续行的回落**（上游续行命令不接管的行：普通段落、行首带空白的段落、
  setext 下线之后的行）：`Enter` SHALL 平换行，MUST NOT 照抄当前行的行首空白——行首空白在
  这两类行里不是结构，复制给新行会造出只含空白的行或让新行落在与顶层段落不同的列上。
  空光标在行首 / 行首空白内时，换行 SHALL 归一到整段空白之前：被下移的内容行保留自己的
  行首空白、新行为空，MUST NOT 拆出 `" \n prose"` 这类中间态或只含空白的行。光标所在行
  行首无空白时本行为呈现与既有实现一致（平换行）。
- **多光标（仅限本 change 的换行回落）**：md 的普通段落 / 代码块换行回落 SHALL 按**每个
  range** 各自的结构上下文分派（主光标 MUST NOT 决定其他 range 的换行模式）；普通段落与
  代码行同时选中时，各按自己的规则换行，且为一次事务。列表 / 引用续行的混合
  多光标不在本 change 内（相关实现未改），其行为以既有 requirement / 合同为准。

缩进的写入单位 SHALL 是编辑器内核算法的出厂缩进单位（两个空格），与仓内既有 2 空格惯例一致；
本 change MUST NOT 为某门语言单设 4 空格。一次 `Enter` SHALL 是一次撤销步（MUST NOT 产生两步撤销）。
只读会话（`EditorState.readOnly`）里 `Enter` MUST NOT 产生任何文档变更。

**配置键 `editor.auto_indent`**（`[editor]` 表，布尔，**默认 `true`**）：`false` 时上列「code 模式」
与「md 的围栏 / 缩进代码块内」两条 SHALL 回到本 change 之前的行为（裸换行）；md 的列表 / 引用续行
MUST NOT 受本键影响（本键的作用面只有本 change 新增的两处，这条不对称是本 change 的显式口径，
不是漏实现）。键缺席 = 出厂 `true`，MUST NOT 跟随任何别的键。该键 SHALL 与 `editor.mode` 及三个
折行键走同一条装配链（各类型 `impl Default`、宽容解析镜像上的 `#[serde(default)]`、`validate()`
逐字段回落、ts-rs 导出、启动时装载一次）；类型不符 MUST 走既有的整文件回落（与 `line_wrap` 同路），
本 change MUST NOT 引入逐字段类型容忍。

`Enter` MUST NOT 被登记进统一键位表（`src/keys.ts` 的 `KEY_BINDINGS`）：它的分派点在编辑器内核内
（由 markdown 语言支持包自带的 `Enter` 键位优先，未命中才自动缩进）。代价如实登记：`Enter` 不进
`[keys]` 的重绑面、不进键位查看面板——理由与备选见
`openspec/changes/archive/2026-09-28-enter-auto-indent/proposal.md` 的裁决项 D1 与同目录
`design.md` §1.3。本 change MUST NOT 新增命令 id。

`Shift-Enter` 在矩形且未降级的 grid 表格内 SHALL 与 `Enter` 同判据（同列下移 / 原位 /
选区只消费），由 `editor.ts` 的 markupKeymap 单独委托同一命令体；其余上下文 `Shift-Enter`
MUST NOT 被本 change 改变：它维持现状（裸换行）。因此 code 模式下两个键的行为从此不同——这是
知情的不对称（`Shift-Enter` 成为「插一个不缩进的裸换行」的逃生口），也是本 change 的显式
Non-goal。

#### Scenario: 裸 marker 行空项 Enter 退出（M461，Obsidian 惯例）

（历史场景名，OpenSpec 1.12 的 MODIFIED 不允许删除或更名场景，仅为对账保留；正文是 change retire-bare-marker-editing-state 之后的合同：这类行不再是列表，Enter 不退出。）

- **WHEN** 分别在 `para\n1. `、`- a\n  1. ` 与 `> para\n> 1. `（形似空列表项、语法树判为段落的行）的行尾按 `Enter`
- **THEN** 文档分别为 `para\n1. \n`、`- a\n  1.\n  ` 与 `> para\n> 1.\n> `，光标在新行末；把 `1.` 换成 `ab` 后按同一键，结果逐字节同形
- **AND** MUST NOT 删去 marker 或退出列表；一次 `Enter` 是一次撤销步

#### Scenario: 裸 marker 行有内容 Enter 续行（M461）

（历史场景名，仅为对账保留；正文是 change retire-bare-marker-editing-state 之后的合同：这类行不再续出下一序号。）

- **WHEN** 在 `para\n2. abc`、`> para\n> 2. abc` 与 `- a\n  2. abc`（非 1 起号不能打断段落，语法树判为段落）的行尾按 `Enter`
- **THEN** 文档分别为 `para\n2. abc\n`、`> para\n> 2. abc\n> ` 与 `- a\n  2. abc\n  `，光标在新行末，MUST NOT 续出 `3. `；与把 `2.` 换成 `ab` 后的结果逐字节同形

#### Scenario: code 模式继承语法缩进

- **WHEN** 打开一份 `.js` 文件，光标移到 `const alpha = () => {` 的行尾并按下 `Enter`
- **THEN** 新行缩进两个空格（该语言的语法缩进，缩进单位为编辑器出厂值）
- **AND** 一次撤销即回到按键前的文档（一步撤销），磁盘文件在显式保存（`⌘S`）后逐字节等于编辑器内容

#### Scenario: 语言无缩进规则时沿用当前行

- **WHEN** 打开一份 `.toml`（或 `.sh` / `.yaml` / 未收录扩展的纯文本）文件，光标移到 `  [a]` 的
  行尾并按下 `Enter`
- **THEN** 新行沿用该行的两个空格（MUST NOT 退化成行首，也 MUST NOT 凭空增加一层）

#### Scenario: md 围栏代码块内沿用当前行缩进且不续列表标记

- **WHEN** md 文档里有 ```js 围栏代码块，光标在块内 `  if (x) {` 的行尾按 `Enter`
- **THEN** 新行缩进两个空格
- **AND** 块内的 `- x` 行按 `Enter` MUST NOT 被续写成 `- `（围栏内是代码文本，不是列表项）

#### Scenario: md 列表与引用的续行不变

- **WHEN** 在 md 的 `- alpha`（或嵌套的 `  - bravo`、有序的 `2. dos`、`> quoted`）行尾按 `Enter`，
  或在项内段落续行（`- a\n  text`）、能打断段落的真列表项（`alpha\n  * a`）行尾按 `Enter`
- **THEN** 续写同级标记并保持层级（无序 → `- `、嵌套 → `  - `、有序 → 下一个序号、引用 → `> `），
  与本次变更之前逐字节一致；项内段落续行与真列表项的缩进是结构（项正文列），MUST NOT 被本条削去

#### Scenario: Enter 自动重排使有序 marker 变宽时后代保持嵌套

- **WHEN** 文档为 `8. alpha\n9. bravo\n   1. charlie\n10. delta`，光标在 `8. alpha` 行尾按 `Enter`
- **THEN** 上游把 `9. bravo` 重排为 `10. bravo`（内容列 3 → 4），`1. charlie` 的行首缩进同步
  从 3 个空格变为 4 个空格，解析树里它仍是 `10. bravo` 的子项（嵌套深度不变）；`11. delta`
  等未被内容列变化影响的项缩进不动
- **AND** `99.` → `100.`、`999.` → `1000.` 与多层后代同样成立；已有不同合法缩进的后代按相同
  列数平移，不收敛到唯一缩进；未受影响的其它列表组逐字节不变
- **AND** 该次 `Enter` 仍是一次撤销步，一次 undo 恢复按键前的完整文档与选区；源码字面编号的
  变化只来自上游重排，Lumir 复合显示编号不改

#### Scenario: 空列表项上的 Enter 退出列表（M399 裁决）

- **WHEN** 光标在空列表项（`- ` / `2. ` 等 marker 之后只有空白的行，含 tight 两 item 列表的空
  第二项）上按 `Enter`
- **THEN** 该行的列表标记被删去、该行保留为普通空行、光标留在该行行首，文档行数不变
  （MUST NOT 额外新增行、MUST NOT 把列表变松）
- **AND** 嵌套空项（如 `  - `）按 `Enter` 凸一级（变为上一层级的空列表项），逐层退出

#### Scenario: md 正文段落平换行

- **WHEN** 在 md 的普通段落（行首无空白）行尾按 `Enter`
- **THEN** 新行不带任何缩进——呈现与本次变更之前一致，MUST NOT 凭空加缩进

#### Scenario: 段首 marker 与带缩进的段落行 Enter 不复制行首空白

- **WHEN** 在 `alpha\n  + `（形似空 bullet、语法树判为段落的行）、`alpha\n  - `（setext 下线）或 `  prose`（行首带空白的段落）
  行尾按 `Enter`
- **THEN** 新行不带任何行首空白：三例都在行尾之后插入换行，`  + ` 原样留在上一行（它是段落文字，
  MUST NOT 被当作空项删去）；光标落在新行行首
- **AND** 围栏与缩进代码块内仍沿用当前行行首空白（代码语义），MUST NOT 被本条牵连

#### Scenario: 行首空白内的 Enter 归一化到空白之前

- **WHEN** 光标在 `  prose` 的行首 / 两个空格之间 / 行首空白末端按 `Enter`
- **THEN** 文档为 `\n  prose`——换行落在整段空白之前，被下移的内容行保留自己的行首空白，
  光标落在内容行行首空白之后；MUST NOT 出现 `" \n prose"` 或只含空白的行
- **AND** 缩进代码块 / 围栏内的行首、缩进内、正文起点、行尾同样按代码块沿用该行行首空白
- **AND** 多光标同时覆盖普通段落与代码行时，两条 range 各按自己的上下文换行（一次事务），
  主光标顺序不改变结果

#### Scenario: 关闭自动缩进

- **WHEN** 配置 `{"editor": {"auto_indent": false}}` 后启动，在 code 模式的文件里按 `Enter`
- **THEN** 新行为裸换行（退回本次变更之前的行为）
- **AND** 同样配置下，md 的 `- alpha` 行按 `Enter` 仍续写 `- `（本键 MUST NOT 关掉既有的续行行为）

#### Scenario: grid 表格 cell 内 Enter 移到同列下一数据行

- **WHEN** 文档为 `| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n| d1 | d2 |`，光标位于表头第二个
  cell 的 `h2` 内容区，按 `Enter`（或 `Shift-Enter`）
- **THEN** 文档逐字节不变，光标位于第一数据行同列 cell 的 `c2` 内容起点；再按一次落到 `d2`；
  末数据行再按后光标原位、文档仍不变
- **AND** 两个键在 grid 内走同一判据；`)` / 引用内表 / 无首尾 pipe 与转义 pipe 形态同构

#### Scenario: grid 表格的边界位置与降级表对照

- **WHEN** 光标分别位于分隔行、行首 / 尾管道空隙、引用前缀（如 `> | h1 | h2 |` 的表头行）
  与最后数据行，按 `Enter`；随后在非矩形 / 降级表的 cell 内按同一键
- **THEN** 前四种位置只消费、caret 与文档逐字节不变；降级表仍插入原生源码换行（可由显式
  保存载荷复核盘上字节），不进入 grid 导航
- **AND** grid 外的 `Enter` / `Shift-Enter` 与既有段落行为逐字节一致

#### Scenario: grid 表格选区、配置与只读边界

- **WHEN** 在 grid cell 内选中跨 cell 的非空选区（cell 矩形）、或从表格上方段落选进表格（整行吸附）后按
  `Enter` / `Shift-Enter`；在
  `editor.auto_indent = false` 下重复 cell 内 Enter；在只读会话中重复同一按键
- **THEN** 非空选区只消费按键，文档与选区逐字节不变、整格高亮保持原样且不新增撤销步；`auto_indent = false`
  仍执行同列下移；只读会话不产生任何文档变更

#### Scenario: 缺字段时的默认与类型边界

- **WHEN** `config.json` 的 `[editor]` 表里没有 `auto_indent`（旧配置原样启动）
- **THEN** 取出厂 `true`（code 模式与 md 的围栏 / 缩进代码块内均自动缩进），不产生任何 config warning
- **AND** `"auto_indent": "yes"` 这类类型不符 SHALL 走既有的整文件回落（全部默认 + warning，与
  `line_wrap` 同路），该边界 SHALL 由单测钉住；本 change MUST NOT 引入逐字段类型容忍

### Requirement: 列表内容起点输入的跨层一致性

在未被用户单字符键位覆盖的默认文本输入路径，任意列表项内容起点（语法树已认定的真列表 / 嵌套项的 `listLineRender.hidden.to`）SHALL 接受普通 `insertText`、IME 组合更新、组合中删除与组合提交。提交文本 MUST 只插入当前空光标或替换当前选区；marker 源码、尾随空白及其他列表项 MUST 逐字节不变，空光标场景的 `selection.main.head` MUST 落在提交文本末尾。

渲染稳定后，每个可见列表项 MUST 恰有一个 marker widget；其显示 glyph / 有序编号、计算样式与正文起点 x MUST 保持输入前同合同，普通输入、组合更新 / 删除与组合提交 MUST NOT 造成 marker 丢失、重复、相邻行 DOM 清空或正文悬挂位置漂移。marker widget 与正文在 DOM/AX 中可序列化为无空格的拼接文本（例如源码 `7. a` 呈现为 `7.a`）；该形状是渲染结果，MUST NOT 被用作改写文档、拒收输入或恢复旧吞弃护栏的依据。专项不变量与证伪口径见 `docs/specs/lists.md` L6。

组合中 Backspace SHALL 只删除组合起点之后、光标之前的一个完整字素；marked text 已空时 MUST 消费事件且不改文档，MUST NOT 删除组合前正文、marker 或相邻行。组合期判定 SHALL 使用覆盖完整组合窗口的 `view.compositionStarted`，MUST NOT 只依赖会在组合中删除时错报 false 的 `event.isComposing`；删除类型 SHALL 覆盖 Chromium 的 `deleteContentBackward` 与 WKWebView 实测的 `deleteCompositionText`。该接管 MUST 只发生在上述列表内容起点（含段落后 `- ` 的 setext 候选）；普通段落、表格 cell、代码块等非列表位置的组合删除 SHALL 交回原生 IME。**任意位置**的输入法组合删空时，组合起点之前的源码 MUST 逐字节不变：WebKit 的 pending composition 删除不可取消，可能在删掉 marked text 之后连带删掉组合前紧邻的可编辑文本（2026-12-13 真机实测：段落或列表项里的 marker 形文本 `1. ` 被吞，普通文字不被吞）；编辑器 SHALL 在状态层把组合期删到组合起点之前的纯删除收窄到起点之后，并保证 DOM 与 state 一致（被删掉的 DOM 文字重绘回来），MUST NOT 为此改变渲染（不得重新隐藏这类行的源码）。从 compositionstart 到 compositionend，列表装饰 SHALL 保持组合前的 DOM 形态，不得在输入法持有原始文本节点时插入或替换 marker widget；组合结束后 MUST 最终恢复为当前源码对应形态。到达 compositionend 时若 DOM 已有最终候选而 `EditorState` 尚未更新，MUST 等 CM 的 pending MutationRecord flush 后再唤醒重建，MUST NOT 在事件 handler 内同步 dispatch。恢复链 SHALL 以有界工作分片推进，解析未覆盖提交行时以有界重试 / 低频重试继续，MUST NOT 以同步解析整篇文档作为刷新前提，也 MUST NOT 在截止后放弃目标或依赖下一次用户编辑。

单次普通输入或一段完整组合（含更新、删除与提交）SHALL 是一个可撤销编辑：一次 undo 恢复精确输入前文档与选区，一次 redo 恢复精确输入后文档与选区。`input.type.compose.start` MUST NOT 因与前一笔普通输入时间相邻而并入同一历史事件。dirty MUST 继续按当前文档与 `cleanDoc` 逐字比较；显式保存的内容 MUST 逐字等于当前 `EditorState.doc`，保存后该文档成为 dirty 比较基线。语法树判为段落的列表 marker 形文本行（非结构行，见「Markdown 结构的显示与按键共用语法树判定」）不是列表内容起点，其上的普通输入与 IME 走普通文本路径。本 requirement MUST NOT 改变 Enter/Backspace 的既有分派、L5 原子导航或 C1 光标几何。

#### Scenario: 连续空有序项点击后在内容起点输入

- **GIVEN** 文档含连续 7 个空有序项，每项恰一个 marker，且已记录各项计算样式与正文起点 x
- **WHEN** 点击第 7 项内容起点并输入 `a`
- **THEN** 文档仅由该空项的 `7. ` 变为 `7. a`，其他项与所有尾随空白逐字不变，选区头从该项内容起点移到 `a` 后
- **AND** DOM/AX 可显示 `7.a`，但保存载荷仍是含 marker 尾随空格的 `7. a`
- **AND** 每项仍恰一个 marker，显示序号、计算样式与正文起点 x 不变；一次 undo/redo 分别恢复精确输入前后文档与选区

#### Scenario: 模型选区与组合提交走同一默认输入合同

- **GIVEN** 光标由 CodeMirror 模型选区置于空有序项、bullet 或嵌套项的内容起点
- **WHEN** 通过无 `keydown` 的 `insertText` 通道提交普通字符或 IME 组合文本
- **THEN** 仅目标选区被提交文本替换，其他源码逐字不变，选区头落在提交文本末尾
- **AND** marker 数量、显示样式与正文 x 保持稳定，undo/redo、dirty 和显式保存遵循同一跨层合同

#### Scenario: 真实组合过程中的首字符、删空与候选提交

- **GIVEN** 光标位于真 bullet / 有序 / 嵌套的内容起点，或段落后 `- ` 触发 setext 与列表解析切换的位置
- **WHEN** 通过浏览器引擎组合输入 `s`，按 Backspace 删空，在组合起点再按一次 Backspace，随后组合输入并提交候选 `是`
- **THEN** 首字符后只新增 `s`；删空后精确恢复组合前文档与选区；组合起点的额外 Backspace 为 no-op，marker、组合前正文与相邻行源码逐字不变，相邻行 DOM 文本 MUST NOT 被清空
- **AND** 候选提交后文档只新增 `是`，显式保存载荷逐字等于该文档；一次 undo 恢复完整组合前的文档与选区

#### Scenario: 组合删空不越过组合起点

- **GIVEN** 光标在 `- a` 下的 `  1. `、`  ab `，段落后的 `1. `，或引用内 `> 1. ` 的行尾
- **WHEN** 用输入法组合 `pingguo` 后逐个退格删空，WebKit 在删掉最后一个 marked 字符后又删掉了组合前的可编辑文本
- **THEN** 组合结束后文档逐字节等于组合前，光标在组合起点，该行 DOM 文本与源码一致；之后普通键入落在组合起点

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

### Requirement: 光标与焦点切换时的行盒稳定

同一文档在同一主题下，光标、选区或焦点进入 / 离开标准 Markdown 链接与段落后的列表 marker 形文本行时，装饰重建 MUST NOT 改变该行的 `.cm-line` 高度、可见正文文本的字形高度或基线位置，也 MUST NOT 改变后续行的 top。链接尾标与列表 marker 的颜色、字号、符号、宽度及既有交互语义 SHALL 保留；稳定性 MUST 由这些装饰自身的静态排版几何保证，MUST NOT 依赖运行时测量补偿或按光标状态选择另一套行高。

链接源码显露仍 SHALL 按既有判据发生，其横向排版可随可见源码变化；段落后的列表 marker 形文本行没有显露态（「Markdown 结构的显示与按键共用语法树判定」），光标进出时外观不变。其他构造的合法源码显露换行仍按既有有界重排合同处理；本 requirement MUST NOT 把所有 Markdown 构造统一成同一行高，也 MUST NOT 禁止内容编辑或合法换行造成的必要高度变化。

#### Scenario: 链接尾标不撑高渲染态行盒

- **GIVEN** 文档含标准 Markdown 链接及后续正文，光标初始在链接外
- **WHEN** 光标反复移入 / 移出链接，并在链接内失焦后重新聚焦
- **THEN** 链接整条源码按既有合同显露 / 恢复，尾标在渲染态保留既有符号与链接激活路径
- **AND** 两态下行高、正文基线与后续行 top 的差异均不超过 0.5px，文档字节不变

#### Scenario: 裸 marker 切换 widget 不推动后续行

（历史场景名，仅为对账保留；正文是 change retire-bare-marker-editing-state 之后的合同：段落后的 marker 形文本行不再切换 widget。）

- **GIVEN** 段落后紧跟 `1. ` 的行（语法树判为段落）及后续正文，光标初始在该行外
- **WHEN** 在 light 或 eink 主题下反复移入 / 移出该行，并在该行失焦后重新聚焦
- **THEN** 两态都显示字面 `1. `，不出现列表 marker widget
- **AND** 两态下行高与后续行 top 的差异均不超过 0.5px；有正文可测时基线同样稳定，文档字节不变

#### Scenario: 合法源码显露与内容换行不被误禁

- **GIVEN** 文档含标题、强调或行内公式等既有源码显露构造，以及会因内容长度合法换行的正文
- **WHEN** 光标触及这些构造或编辑内容导致合法换行
- **THEN** 既有显露行为与本行有界重排照常发生，后续行只随前序行实际高度变化位移
- **AND** 本 requirement 不对这些构造施加全局固定行高

### Requirement: 嵌套列表悬挂缩进的内容列递推

md 模式下，解析树归属为列表项（`ListItem`）的任意行（项首行与续行）所属项的内容列（`--lp-list-body`：项首行的正文起点，
也是项内段落行列映射里的 B，见「列表项段落行的行首空白可见与列映射几何」）SHALL 按
单位数递推：顶层项的内容列 = 本组 marker 宽；嵌套项的内容列 = **父项所属组的内容列 + 1 个
marker 宽度单位 + 本组 marker 宽**。marker 宽度单位 SHALL 是当前层标记字号下数字 `0` 的宽度
（组模型与 canvas 测量见 `src/preview/lists.ts`）。该嵌套增量 SHALL 恒为 1 个单位——MUST NOT
随嵌套深度、列表类型（ul / ol / task）、显示 marker 的位数（`-` / `9.` / `10.` / `100.`）、
字号或主题改变，MUST NOT 由新增配置项调整。

同一列表组的内容列 SHALL 按组内最大显示 marker 预分配（组内各项内容列一致）；marker 盒的
右缘 SHALL 与同一行的内容列对齐，项首行的正文文本左缘 SHALL 落在内容列（悬挂）。本 requirement
MUST NOT 改写文档字节（源码缩进、marker 字符与空白逐字节不变，ADR 0003 §3 铁律），MUST NOT
改变解析树中的嵌套深度，也 MUST NOT 改变 TAB / SHIFT+TAB、Enter 续行等源码缩进规则。

#### Scenario: 四层嵌套逐层一个单位

- **WHEN** 打开四层嵌套的无序列表（`- L1` / 2 空格 `- L2` / 4 空格 `- L3` / 6 空格 `- L4`）
- **THEN** 每层内容列 = 父层内容列 + 1 个 marker 宽度单位 + 本层 marker 宽；四层的嵌套深度
  保持 1 / 2 / 3 / 4，源码与渲染前逐字节相同

#### Scenario: 多位 marker 与任务项不改变系数

- **WHEN** 打开 `100.` → `10.` → `9.` → `- [x]` 的四层嵌套，或同一组内 `9.` / `10.` / `100.`
  混排
- **THEN** 每一层仍只增加 1 个 marker 宽度单位（组内混排时该组内容列按组内最大**显示** marker
  宽预分配，后续项的源码数字不参与，组内各项一致）；marker 右缘与正文左缘落在同一内容列，
  文档逐字节不变

#### Scenario: 主题与字号只缩放单位、不改系数

- **WHEN** 在 light / dark / eink 三个主题下，以及把编辑器字号提高一档后，打开同一份嵌套列表
- **THEN** 内容列递推仍成立：单位像素随字号变化，但「父内容列 + 1 个单位 + 本层 marker 宽」
  的系数恒为 1；主题切换不改变任何横向几何

### Requirement: 列表项段落行的行首空白可见与列映射几何

md 模式下，**项内段落行**——不是项首行（marker 行）、行首到首个非空白字符之间没有 `>` 容器前缀且语法树祖先链上没有 `Blockquote`、首个非空白字符被语法树解析进某个列表项（`ListItem`）的 `Paragraph` 或 `Task` 的行，包括真续行、任意缩进的 lazy 续行与项内第二段及以后的段落行——的行首空白是非语法字符，SHALL 始终作为可编辑文本可见，MUST NOT 被 replace 装饰隐藏，每个字符所占列宽 MUST NOT 为零；第 0..c 列的每个列边界都是光标停靠点，点击 SHALL 落到最近的列边界（列中点 ±1px 内落到任一侧都算）。行首空白只指 U+0020 与 tab（CommonMark §2.1）；U+3000 全角空格、NBSP 等是正文字符，按自然宽显示，MUST NOT 计入下文的 c、MUST NOT 被调整宽度。对齐 SHALL 只通过调整这些空白字符各自所占的列宽实现（列宽 = 字符自然宽 + 字符两侧不可编辑、无文本的定宽间隙），MUST NOT 给字符本身加字距等宽度样式，MUST NOT 用「隐藏字符 + 行级内距」平移文本。

记所属项 I 为该行最内层的列表项。c 为该行行首空白的列数；k 为 I 的 marker 行的正文起点列，即该行被 marker widget 替换的源码区间（行首缩进、marker、任务框与其后全部空白）的列宽，marker 行没有正文时取 marker（含任务框）终点列 + 1；c 与 k 都按 CommonMark §2.2 把 tab 从行首展开到 4 列制表位。B 为 I 所属组的内容列像素（`group.body × u`，等于 I 的 marker 行正文首字符相对正文左缘的 x）；u 为该组深度档的 marker 宽度单位（深度大于 3 取第 3 档）。第 j 列边界（0 ≤ j ≤ c）相对正文左缘的 x SHALL 等于 X(j)：j ≤ k 时 X(j) = j × B / k，j > k 时 X(j) = B + (j − k) × u。正文首字符 x = X(c)；一个 tab 占据它展开的全部列。该行软折行的第 2 个及以后屏行左缘 SHALL 等于 X(c)。

由此 c = k（标准缩进，含上游 Enter 续行写出的缩进）与 c = 0（无缩进的 lazy 行）的正文首字符 x SHALL 与本 requirement 落地前逐值相同；项首行的 marker、正文与折行几何 MUST NOT 改变。几何 SHALL 只由源码列与所属项决定，MUST NOT 依赖光标或选区位置；本 requirement MUST NOT 改写文档字节。

项内段落行没有隐藏源码区间：水平移动（`←` / `→`、`⌃B` / `⌃F`）SHALL 每步跨过一个字符（一个空格或一个 tab），MUST NOT 有跨过行首空白的原子步；这些行上的任何位置（含正文起点）都不是列表内容起点，普通输入与 IME 组合的更新、删除、提交 SHALL 走普通文本路径，MUST NOT 被「列表内容起点输入的跨层一致性」的输入闸门接管；新键入的字符、IME 组合期的候选与组合提交的字符 SHALL 按自然宽显示，MUST NOT 继承行首空白的列宽调整；在正文起点组合时候选 SHALL 从 X(c) 起，行内其余字符只随候选的自然宽后移，提交后 MUST NOT 跳动；在行首空白内部组合时，提交后该行按新的行首空白重排（行首空白列数改变是源码语义变化）。Enter 续行与内容起点 Backspace 的命令语义不变；行首空白之后是列表 marker 形文本的项内段落行（如 `- a` 下一行 `  2. x`、`  1. `）同样适用本 requirement 的全部条款，按字面显示、光标驻留时不变，其上 Enter / Backspace 见「Markdown 结构的显示与按键共用语法树判定」；行首空白内部的 Enter / Backspace 沿用上游 Markdown 命令（Backspace 在光标前至少 2 列空白时一次删到上一级缩进，只剩 1 列时删 1 个字符；Enter 在其前插一个空行并把本行重写为续行缩进）。

不在本 requirement 内、保持修订前渲染的行：引用 / callout 里的列表行与列表项里的引用 / callout 行；列表项内围栏 / 缩进代码块、表格、块级公式、HTML 块、标题等非段落块的行；只含空白的行；不属于任何列表项的段落行（按普通段落渲染，行首空白保持自然宽度）。

#### Scenario: 标准缩进与无缩进 lazy 行逐值不变

- **WHEN** 打开 ul（`-`）、ol（`1.` / `10.` / `100.`）与任务项（`- [ ]`）各三层嵌套的列表，每项下接缩进恰为 k 的续行、项内第二段（隔一个空行、缩进为 k）与无缩进的 lazy 行
- **THEN** 每条续行与第二段的正文首字符 x 与该项 marker 行正文首字符 x 相差不超过 0.1px，lazy 行正文首字符 x 与顶层段落相同（不超过 0.1px），两类读数与修订前构建逐值相同（不超过 0.1px）；项首行的 marker 盒与正文 x 不变；文档内容逐字节不变

#### Scenario: 非标准缩进按列映射显示

- **WHEN** 同一份列表里，各深度的续行行首分别为 0、1、k − 1、k + 1、k + 3 个空格、一个 tab 与「空格 + tab」混排
- **THEN** 每行每个列边界的 x（取行首空白装饰元素与首字符的元素矩形）与 X(j) 相差不超过 0.5px：少于 k 列的行正文落在该项正文列左侧、按 B / k 每列，多于 k 列的部分每列 u；tab 占它展开的列数；行首空白在渲染态可见、可被选中

#### Scenario: Alex 现场的 lazy 行

- **WHEN** 打开 `1. A` / `   1. a` / `2. B` / `   1. b` / `   2. bb` / ` C` / `4. D`（第 6 行行首 1 个空格，语法树把它解析为二级项 `bb` 段落的 lazy 续行）
- **THEN** `C` 的 x = X(1) = 二级项 `bb` 的 B / 6（与该值相差不超过 0.5px），MUST NOT 落在 `bb` 的正文列；行首的 1 个空格可见，光标在行首时画在正文左缘、在第 1 列时画在 `C` 之前

#### Scenario: 软折行屏行落在本行正文起点

- **WHEN** 在 640px 与 1280px 两种栏宽下打开深度 1–3、行首 c ∈ {0, k − 1, k, k + 2} 的超长续行
- **THEN** 每行第 2 个及以后屏行的左缘与 X(c) 相差不超过 1px；c = k 时与修订前相同

#### Scenario: 光标逐列经过行首空白

- **WHEN** 光标从缩进为 k 的续行行首按 `⌃F` 前进 k 次，再按 `⌃B` 后退 k 次；随后在行首按一次 `⌃D`，再撤销
- **THEN** 每次按键 head 恰好移动一个文档位置，绘制的光标 x 单调移动一格（深度 1 约 u、深度 ≥ 2 约 B / k）；`⌃D` 删除行首一个空格，正文首字符 x 从 X(k) 变为 X(k − 1)；一次撤销恢复文档与正文 x

#### Scenario: tab 缩进与 tab 在非末位

- **WHEN** 打开子项用 tab 缩进的嵌套列表（marker 行 `\t- ` / `\t1. `）与其续行（`\t` + 空格写成 c = k、两个 tab），以及顶层列表下 `\t `、`\t  `、`\t\t `、`  \t `、`\t \t` 开头的续行
- **THEN** 每个列边界与 X(j) 相差不超过 0.5px，tab 跨它在 4 列制表位上展开的全部列；c = k 的 tab 写法与项正文列相差不超过 0.1px；chromium 与 WebKit 两个引擎同判

#### Scenario: 全角空格不是行首空白

- **WHEN** 列表项续行写成 3 个空格 + 2 个 U+3000，或只有 2 个 U+3000
- **THEN** 前者只有 3 个 ASCII 空格进列映射，U+3000 从 X(3) 起按自然宽显示；后者不装饰、按普通文本显示

#### Scenario: 组合期候选按自然宽显示

- **WHEN** 在缩进为 k 的续行正文起点与行首空白内部分别开始 IME 组合（候选 `shi`），再提交候选
- **THEN** 组合中候选的宽度与同字体自然宽相差不超过 0.5px，正文起点组合时候选从 X(k) 起、其后字符紧接候选；提交后字符不在任何宽度调整节点里，一次撤销恢复文档

#### Scenario: 引用与容器行保持修订前渲染

- **WHEN** 打开 `> - a` 下接 `>   b` 与 `>  b`、`- outer` 下接 `  > para`，以及列表项里的围栏代码块
- **THEN** 这些行的渲染、隐藏区间与水平导航与修订前构建逐值相同

## ADDED Requirements

### Requirement: Markdown 结构的显示与按键共用语法树判定

md 模式下，屏幕上呈现的任何 Markdown 结构（列表项与编号、标题、强调、行内代码、围栏与缩进代码、表格、引用与 callout、链接与图片、wikilink、公式）SHALL 对应**结构判定源**中一个已成立的结构。结构判定源指 `@lezer/markdown`（CommonMark + GFM）产出的语法树，加上 Lumir 对树外语法（wikilink、公式、callout、frontmatter）的识别函数（ADR 0012）。结构判定源不认的文本 SHALL 按字面文本显示。光标或选区触及时 MAY 显露已成立结构的源码，MUST NOT 把结构判定源不认的结构提前显示出来，MUST NOT 让结构随光标进出而出现或消失。`Enter`、`Backspace`、自动编号、续行、列表内容起点的输入法闸门与水平原子步判断「当前行是什么结构」时 SHALL 读同一份结构判定源，MUST NOT 另设文本形态判定来认定一行是列表；文本级 marker 识别只允许用在树已认定的结构内部（如重编号读字面编号）。

**非结构行**：行首（容器前缀与行首空白之后）是列表 marker 形文本，语法树却把该行判为某个段落的一行——如 `para\n1. `（空列表项不能打断段落）、`para\n2. x`（只有以 1 起号的列表能打断段落）、`para\n+ `、列表项里的 `  1. ` / `  2. x`、引用里的 `> 1. `。这类行 SHALL 按字面显示：MUST NOT 创建 marker widget、隐藏源码、施加列表悬挂缩进或提供 marker 原子导航区间，其上任何位置都不是列表内容起点；显示 MUST NOT 随光标是否驻留而变。其上的 `Enter` 与 `Backspace` SHALL 与「把该行 marker 形文本换成同长普通字母后、在同一位置按同一键」的结果逐字节同形：`Enter` 在列表项外的段落里平换行，在列表项与引用里由上游续行命令续写容器前缀并删去光标左侧的行尾空白；`Backspace` 在紧跟容器标记处删一级标记，其余位置删光标前一个字素。MUST NOT 按 marker 形态删去整个 marker、续出下一序号或退出列表；MUST NOT 为让结构成立而插入用户没敲的字节。已知例外：列表项里行首空白不足上游认定的项标记宽的非结构行（任务项含 `[ ] `；引用内同理），上游续行命令把 marker 形字符计入行首前缀，`Enter` 写出的新行行首前缀（空白，引用内含 `>`）可能与普通字母时不同；两种新行 SHALL 都留在同一列表项的段落里。

**转换时刻**：非结构行因编辑成为真列表（如 `para\n1. ` 键入首字）或真列表项因编辑变回非结构行（删到只剩 `1. `）时，显示 SHALL 在语法树变化后的第一次装饰重建时随之改变，MUST NOT 停留在旧结构。输入法组合期间列表装饰保持组合前形态（「列表内容起点输入的跨层一致性」），转换在组合结束后的恢复链里发生。

语法树已认定的真列表（含空行后 / 文档首部的空项与以 1 起号打断段落的列表）的渲染与按键语义 MUST NOT 因本 requirement 改变；setext 标题下线 `para\n- ` 不是非结构行（语法树判为 `SetextHeading2`），其源码隔离与输入法接管不变。

本 requirement SHALL 由一条属性测试守住并进门禁：输入分布为半成品与成品构造（列表 marker 各形态 × 前一行是文档首部 / 空行 / 段落 / 列表项 / 引用 × 行首空白列数 × 空项或带正文；`**` / `*` / `~~` / `` ` `` 闭合与未闭合；`#` 后有无空格；围栏闭合与未闭合；表格有无分隔行；`[a](b)` / `[a](` / `[a]`；`[[a` / `[[a]]`；`$a` / `$a$`）× 选区位置（该行每个字符边界，以及不在该行）。断言：每个结构装饰都能指名结构判定源里的一个节点或识别区间，隐藏区间落在该结构的语法字符内；同一文档在不同选区下的结构集合相同，随选区变化的只有显露；`Enter` / `Backspace` 的分派只由结构判定源决定并与该行显示一致。期望值 SHALL 由只读语法树的独立模型算出，MUST NOT 从生产输出反抄。

#### Scenario: 段落后的 marker 形文本按原样显示

- **WHEN** 打开 `para\n1. `、`para\n2. x`、`para\n+ ` 与 `para\n  1. `，光标先在第二行行首、行尾与 marker 中间，再移到第一行
- **THEN** 第二行在每个光标位置都显示完整原文，没有 marker widget、隐藏区间或列表悬挂缩进，水平移动逐字符经过 `1. `；文档内容逐字节不变

#### Scenario: 列表项与引用里的 marker 形文本与按键同判

- **WHEN** 打开 `- a` 下一行为 `  2. x`、` 2. x`、`  1. `，以及 `> para` 下一行为 `> 2. x`、`> - a` 下一行为 `>   2. x` 的文档，光标驻留第二行
- **THEN** 第二行按所属段落的规则显示（项内段落行的行首空白可见、`2.` 原样），在行尾按 `Enter` 不续出 `3. `、在 `x` 前按 `Backspace` 只删一个空格；显示与按键对该行的判定相同

#### Scenario: 非结构行的 Enter 与 Backspace

- **WHEN** 在 `para\n1. ` 行尾、`- a\n  1. ` 行尾、`- a\n  2. x` 的 `x` 前分别按 `Enter` 与 `Backspace`
- **THEN** `Enter` 分别得到 `para\n1. \n`、`- a\n  1.\n  `、`- a\n  2.\n  x`；`Backspace` 分别得到 `para\n1.`、`- a\n  1.`、`- a\n  2.x`；把 `1.` / `2.` 换成 `ab` 后按同一键，结果逐字节同形
- **AND** 每次按键是一次撤销步；只读会话里文档不变

#### Scenario: 键入首字时转换为列表，删回空项时转换回原文

- **WHEN** 在 `para\n1. ` 行尾键入 `x`，再按一次 `Backspace`
- **THEN** 键入 `x` 后该行按列表项首行渲染（marker widget 在场、`1. ` 隐藏、正文落到项正文列）；`Backspace` 删去 `x` 后该行变回字面 `1. `，光标仍驻留该行时也不显示 marker

#### Scenario: 输入法组合在提交时转换

- **WHEN** 在 `para\n1. ` 与 `- a\n  1. ` 行尾用输入法组合输入并提交一个汉字
- **THEN** 组合期间该行保持字面原文、不出现 marker widget；提交后该行按列表项首行渲染，文档只新增所提交的汉字，一次撤销恢复组合前文档

#### Scenario: 真列表不受影响

- **WHEN** 在文档首部或空行后的 `1. `、`- a\n  1. x` 这类以 1 起号打断段落的嵌套列表上，光标驻留并按 `Enter` / `Backspace`
- **THEN** 渲染与按键结果与本 requirement 之前逐字节相同（空项 `Enter` 删一级标记、带正文 `Enter` 续下一项）

#### Scenario: 守门属性测试

- **WHEN** 对上述输入分布中的每个文档与每个选区位置读取装饰与按键结果
- **THEN** 每个结构装饰都能指名结构判定源里的节点或识别区间，同一文档在不同选区下的结构集合相同，`Enter` / `Backspace` 的分派与该行显示一致；恢复裸 marker 编辑态时这三条断言 MUST 各自判红

### Requirement: 真列表无空格空项的活动呈现

当判据选区（reveal-gate 的按压快照口径）与语法树已认定的真列表空项 `\d{1,9}[.)]` 行相接（含端点）且 marker 后没有 ASCII 空格或 tab 时，该行 SHALL 显示完整原文，MUST NOT 隐藏源码、创建 marker widget、施加列表悬挂缩进或提供 marker 原子导航区间。这是显露：只改变呈现，文档、结构归属与真列表结构命令不变；光标离开后恢复正常列表渲染。marker 后输入首个 ASCII 空格或 tab 即恢复既有 marker widget 与悬挂缩进，后续空白逐字保留；NBSP、全角空格等 Unicode 空白不算；MUST NOT 自动补入空白字节。

本条是「列表内容起点输入的跨层一致性」中“每个可见列表项恰有一个 marker widget”、「嵌套列表悬挂缩进的内容列递推」以及「有序列表 Enter 的结构连续性与稳定终态」中 marker widget 与悬挂缩进要求的**唯一例外**：活动无空格真空项没有 `hidden.to`，普通输入与 IME 走普通文本路径，不属于列表内容起点；Enter、真列表 Backspace、编号等结构命令仍按真列表处理。上述其它要求在非活动无空格真空项及其它全部上下文继续成立。

#### Scenario: 无空格空 marker 的活动行始终显示原文

- **WHEN** 在文档首部、空行后或段落后分别输入 `1.`、`1)`、`2.` 或 `9)`，光标驻留该行，尚未输入空格或 tab
- **THEN** 各行均显示完整原文，不创建 marker widget、不施加悬挂缩进、没有 marker 原子导航区间；继续输入普通字符或 CJK 后仍无 marker，文档未被自动补入任何空白

#### Scenario: 真列表空项输入首个分隔空白后恢复列表反馈

- **WHEN** 在文档首部或空行后的无空格空 marker 行输入第一个 ASCII 空格或 tab，再继续输入普通字符
- **THEN** 输入分隔空白后恢复既有 marker widget 与悬挂缩进，后续字符按列表正文处理；后续空白逐字保留，NBSP / 全角空格不触发该反馈；段落后的同形行仍是非结构行，按字面显示

#### Scenario: 真空列表离开恢复渲染

- **WHEN** 光标离开文档首部或空行后的真空 `1.` / `1)` / `2.` / `9)` 项
- **THEN** 该行恢复正常列表渲染；文档不被改写

#### Scenario: 语法树已接管的形态不受影响

- **WHEN** 文档首行或空行后输入 `1. `（语法树解析为真列表空项），或列表项行上按 Enter 续行
- **THEN** 既有渲染与 M399 空项退出行为逐字节不变

## REMOVED Requirements

### Requirement: 裸 marker 行的 Backspace 删除

**Reason**: ADR 0012「编辑层只显露、不预演」（Alex 2026-12-13 批准）取代 2026-10-12 的裸 marker 行编辑态裁决：语法树判为段落的 marker 形文本行不再是列表，Backspace 不得按 marker 形态一次删去 marker。

**Migration**: 由 ADDED「Markdown 结构的显示与按键共用语法树判定」的非结构行条款替代——Backspace 与同位置普通文字同形（紧跟容器标记处删一级标记，其余位置删一个字素）。旧块里「真列表 / 引用、非空选区、正文其他位置与只读会话不被接管」的要求在新条款下自然成立（没有裸行分派可接管）。无数据迁移。

### Requirement: 有序空 marker 与裸 marker 行的列表编辑态（分隔空白门控）

**Reason**: 同上（ADR 0012 第 6 条的取代清单）。裸候选的渲染、分隔空白门控、多行候选块整块降级与命令分流整体撤销；名字里的「裸 marker 行的列表编辑态」随之失真。仓内对账门禁按名字配对 MODIFIED，不认「RENAMED + 以新名 MODIFIED」（先例：change fix-editor-image-click-dec12），故以 ADDED 新块整块取代。

**Migration**: 保留的段落移入 ADDED「真列表无空格空项的活动呈现」：真列表无空格空项的活动呈现、它作为 marker widget / 悬挂缩进要求的唯一例外、场景「无空格空 marker 的活动行始终显示原文」（原样）、「真空列表离开恢复渲染」（去掉裸候选半句）、「语法树已接管的形态不受影响」（去掉裸行判定括注）、「首个分隔空白触发列表反馈」（限定为真列表空项）。撤销的段落：裸候选的入口与门控、排除面、块级一致性与整块降级、无空格裸行的命令分流，以及场景「段落后输入「1. 」进入列表编辑态」「多行裸 marker 块不逐行混排」「无空格裸行与真空列表的命令分流」——它们由 ADDED「Markdown 结构的显示与按键共用语法树判定」的非结构行条款取代（段落后的 marker 形文本一律字面显示、按普通文字按键；多行块不再需要单独降级）。无数据迁移。
