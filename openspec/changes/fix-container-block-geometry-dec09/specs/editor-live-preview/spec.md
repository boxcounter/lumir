# editor-live-preview 增量规格（change fix-container-block-geometry-dec09）

> 起草注记（非规格正文）：本 delta 只改「Markdown 渲染保真」第 3 项的「容器平移不变量」段（补 (j)）
> 与「已知边界」其二（收窄到只剩 mermaid），并新增一条 Scenario。**MODIFIED 块的基线**按当前
> living spec（`openspec/specs/editor-live-preview/spec.md`）的整块正文复制再改——`openspec archive` 对
> MODIFIED 是整块替换，少抄的段落会在归档时静默消失。

## MODIFIED Requirements

### Requirement: Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）

md 模式 SHALL 在基础装饰之外渲染下列三类结构（M138 落地），三者均 MUST NOT 改写文档内容（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3 铁律）：

1. **分隔线**：`---` / `***` / `___` 主题行 SHALL 渲染为一条横线（replace widget，读屏名「分隔线」），渲染态 MUST NOT 露出源码标记。**文档首部 frontmatter 块内的 `---` 定界符 MUST NOT 被当作分隔线**（frontmatter 判定复用既有唯一实现，toc 与装饰层不得各写一份）。横线的宽度 SHALL 取阅读栏宽，本体 SHALL 不参与行高计算；光标或选区触及该行时 SHALL 显露源码（否则作者既看不到光标也看不到刚敲入的字符）。
2. **围栏代码块着色**：带 info string 且语言在收录表内的围栏代码块 SHALL 按该语言着色，token 色值 MUST 取自 design tokens 的语法高亮 token（`--tk-k` keyword / `--tk-s` string / `--tk-n` number / `--tk-c` comment，三主题各一份值；MUST NOT 在 token 层之外引入字面色值，MUST NOT 再借用 callout 色或正文层级色充当高亮色）；同一段代码经围栏渲染与整文件（code 模式）打开时 SHALL 得到同一套 tag 与配色，MUST NOT 出现两侧漂移。**该一致性 SHALL 由两侧共用同一张语言表（`src/preview/code.ts` 的 `LANGUAGES`）保证，MUST NOT 由两侧各自维护一份语言或配色表。** 语言相关的键名口径按各自 capability 条目处置：json 见「JSON 键名与值分色」，yaml 见「YAML 代码块的键名配色」。info string 缺失、语言不在收录表内时 SHALL 保持纯文本（源码逐字保留，MUST NOT 用近似 parser 冒充着色）。块级 mermaid 走自身的 widget 渲染路径，不适用本条。围栏代码块的分隔行与源码 SHALL 保持可选中的原文，装饰 MUST NOT 吞掉字符。着色 SHALL 受单一代码块长度上限约束（超过即回落纯文本，MUST NOT 因语言不同而放宽）。**已知例外（如实记录，缺陷在案）**：toml 的表头 `[x]` 与 `true` / `false`、日期共用 legacy mode 的同一个 `atom` token（`@codemirror/legacy-modes` 的 `mode/toml.js:44,57,59`），tokenTable 按 token 名映射、分不开三者，因此表头取的是字面量色（与数字、布尔同色）——两侧口径一致（不构成漂移），修它需要改 vendored mode 的词法，本 capability 记为接受现状，记 `docs/backlog.md`。
3. **引用内列表**：引用块（含嵌套引用 `> >`）内的有序 / 无序 / 任务列表 SHALL 与正文里的列表走同一套标记装饰与正文对齐——行首连续的 `>` 与紧随空格、以及列表标记 SHALL 在渲染态被隐藏；callout 内的列表与普通引用内的列表同一口径（callout 本就是 blockquote）。嵌套层级与任务状态 SHALL 保留；源码里的列表编号 MUST NOT 被改写，显示编号 SHALL 按「有序列表显示编号遵循 CommonMark」requirement 由各有序组自己的首项源码数字起算（不是复合多级编号）。

   **容器平移不变量**（change fix-quote-list-indent-dec08；容器链、列表项内的容器与容器内 lazy 行由 change fix-quote-nesting-layout-dec08 补入）：引用（`>`）、callout（`> [!type]`）与列表项是**容器**，可任意嵌套；一行所在的容器由外到内构成**容器链**（如「列表项 > 引用 > callout」）。每个容器的内容区 SHALL 按顶层文档的同一套横向几何排版，再整体平移到该容器的**内容左缘**：引用 / callout 的内容左缘 = 它的竖线左缘 + 竖线宽 + 该类容器内距；列表项的内容左缘 = 项正文列（与该项真续行首字符 x 相同）；引用 / callout 的竖线左缘 = 包住它的上一层容器的内容左缘（链的最外层即正文左缘）。在任意容器链内的段落行、列表行（无序 / 有序 / 多位编号 / 嵌套 / 任务项的项首行与真续行，以及光标驻留时的裸 marker 候选行）与 lazy continuation 行上，逐项 SHALL 成立：(a) `marker 盒左缘 − 链内容左缘` == 顶层同项的 `marker 盒左缘 − 顶层内容左缘`；(b) `正文首字符 x − marker 盒左缘` 与顶层同项相等（悬挂宽度不随容器变）；(c) 软折行的续行左缘 == 本项正文首字符 x；(d) 引用 / callout 内段落首字符 x == 它的竖线左缘 + 竖线宽 + 容器内距；(e) 链里每一层引用 / callout SHALL 画且只画一条竖线，第 i 层竖线的左缘落在第 i−1 层的内容左缘上——嵌套引用 `> >` 是两条竖线、两份内距，MUST NOT 共用一条竖线一份内距；(f) 容器里的 lazy continuation 行（容器前缀——每层 `>` 加一列分隔符（tab 口径见下）——之后没有缩进，语法树把它解析进列表项段落，如 `> - a` 下一行 `> b`）SHALL 落在该容器的内容左缘，即 `docs/specs/lists.md` 的 L1 平移进容器（MUST NOT 落在列表正文列）；(g) 引用 / callout 是列表嵌套的边界：引用里的列表从深度 1 起算（marker glyph、字号档、内容列都按顶层列表），即使该引用本身嵌在列表项里；(h) 引用 / callout 起于列表项的**项首行**（`- > 引文`、`1. > 引文`、`- > [!tip] 标题`）时，该项 marker SHALL 留在兄弟项的 marker 列（MUST NOT 被推进竖线之后），竖线落在项正文列，首行正文与 callout 类型标签落在该容器的内容左缘、与后续行对齐；(i) 最内层引用段落的 lazy 续行（省掉最内层 `>`，或连外层前缀与项缩进一起省掉，如 `- a` / `  > b` / `  c`）SHALL 落在该引用的内容左缘。(j) 容器里的围栏代码块、表格与块级公式 SHALL 以该容器的内容左缘为块左缘——块的 wrapper / widget（`.cm-lp-codeblock-scroll` / `.cm-lp-table` / `.cm-lp-math-block`）SHALL 随容器整体平移，MUST NOT 停在文档内容列（缺陷形态：块左缘 == 顶层左缘，比容器内容左缘少一份「竖线 + 内距」之和）。列表项内的容器行，其每个 `>` 之前的源码缩进、以及段落 lazy 续行前缀之后的缩进 SHALL 在渲染态隐藏（光标或选区驻留该行时与 `>` 同口径显露，显露态下在缩进里键入只插入所键入的字符），MUST NOT 以可见空白的形式出现在竖线之后。判 lazy 时 `>` 之后的 tab 按 CommonMark §2.2 展开到 4 列制表位，其中 1 列是分隔符、其余列算缩进（`> - a` 下一行 `>\tb` 是真续行）。竖线宽、每类容器内距与 callout 各族的色条 / 底色 SHALL 各只有一处写值，最内层行盒与外层竖线 MUST 读同一份值；列表行的内容列 MUST NOT 覆盖掉容器内距（缺陷形态：容器内 marker 贴着竖线、与顶层 marker 同 x），裸 marker 行的前缀列 MUST NOT 再把引用前缀 `>` 折算进去（否则内距重复计入）。外层竖线取与最内层相同的颜色还是减淡一档属观感参数，不在本条判据内（本条钉条数与位置）；但容器链相同的各行上，同一层竖线 MUST 同色，项首行与其后续行 MUST 同色——普通引用竖线的颜色只按「是否为本行容器链的最内层」取，MUST NOT 因本行是项首行（竖线画在行盒边框还是另一层）而变；同一层在不同容器链的行上（如 `> 甲` 下接 `> > 乙` 的第 1 层）可因最内层与否而取不同颜色。不变量在每个字号档都成立：容器内距是固定像素值、不随字号变，marker 单位随档缩放，平移关系不变。本条 MUST NOT 改写文档字节；单层、且不在列表项里的引用 / callout 的竖线、内距值与配色 MUST 与修订前逐值相同。

   **已知边界（不在本条判据内，如实记录）**：其一，lazy 行带 1–3 个空格缩进（`docs/specs/lists.md` 的已知边界「lazy 行带 1–3 个空格缩进」）在容器内同样按真续行渲染在列表正文列，与顶层同形行一致。其二，判据覆盖容器内的段落行、列表行、lazy 行与块级结构（围栏代码块、表格、块级公式）；容器里的 mermaid 图的横向几何不在本条判据内。其三，callout 起于列表项首行时，这一行保持列表行的字号（callout 正文的小一档字号不施加在 marker 行上）。其四，callout 套 callout 时内层底色直接画在正文面上、不与外层底色叠合（浅色主题下两层 tint 都是实色，观感与叠合一致；暗色主题的半透明 tint 不叠合），属观感取舍，不在判据内。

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

- **WHEN** 打开一份同时含顶层列表与引用 / 嵌套引用 `> >` / callout / 引用内 callout 的 Markdown，各容器内放与顶层同形的无序、有序、两位编号有序、嵌套 ul→ol 与任务列表（每组首项长到软折行），以及段落后紧跟非 1 起号有序行的裸 marker 候选行
- **THEN** 每个容器内每一项的「marker 盒左缘 − 容器内段落首字符 x」与顶层同项的「marker 盒左缘 − 顶层段落首字符 x」相差不超过 0.5px，「正文首字符 x − marker 盒左缘」与顶层同项相差不超过 0.5px，长项续行左缘与正文首字符 x 相差不超过 1px；光标驻留在各容器的裸 marker 候选行时同一偏移关系成立；把编辑器字号提高一档后以上关系仍成立；文档内容逐字节不变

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

- **WHEN** 打开一份同时含顶层与引用 / 嵌套引用 / callout / 列表项内引用的 Markdown，各容器（含任意容器链）内放一段落与围栏代码块、表格、块级公式各一个
- **THEN** 每个容器里每个块级结构的块左缘与同一容器内段落首字符 x 相差不超过 1px；把编辑器字号提高一档后以上关系仍成立；文档内容逐字节不变
