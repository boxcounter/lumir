## MODIFIED Requirements

### Requirement: Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）

md 模式 SHALL 在基础装饰之外渲染下列三类结构（M138 落地），三者均 MUST NOT 改写文档内容（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3 铁律）：

1. **分隔线**：`---` / `***` / `___` 主题行 SHALL 渲染为一条横线（replace widget，读屏名「分隔线」），渲染态 MUST NOT 露出源码标记。**文档首部 frontmatter 块内的 `---` 定界符 MUST NOT 被当作分隔线**（frontmatter 判定复用既有唯一实现，toc 与装饰层不得各写一份）。横线的宽度 SHALL 取阅读栏宽，本体 SHALL 不参与行高计算；光标或选区触及该行时 SHALL 显露源码（否则作者既看不到光标也看不到刚敲入的字符）。
2. **围栏代码块着色**：带 info string 且语言在收录表内的围栏代码块 SHALL 按该语言着色，token 色值 MUST 取自 design tokens 的语法高亮 token（`--tk-k` keyword / `--tk-s` string / `--tk-n` number / `--tk-c` comment，三主题各一份值；MUST NOT 在 token 层之外引入字面色值，MUST NOT 再借用 callout 色或正文层级色充当高亮色）；同一段代码经围栏渲染与整文件（code 模式）打开时 SHALL 得到同一套 tag 与配色，MUST NOT 出现两侧漂移。**该一致性 SHALL 由两侧共用同一张语言表（`src/preview/code.ts` 的 `LANGUAGES`）保证，MUST NOT 由两侧各自维护一份语言或配色表。** 语言相关的键名口径按各自 capability 条目处置：json 见「JSON 键名与值分色」，yaml 见「YAML 代码块的键名配色」。info string 缺失、语言不在收录表内时 SHALL 保持纯文本（源码逐字保留，MUST NOT 用近似 parser 冒充着色）。块级 mermaid 走自身的 widget 渲染路径，不适用本条。围栏代码块的分隔行与源码 SHALL 保持可选中的原文，装饰 MUST NOT 吞掉字符。着色 SHALL 受单一代码块长度上限约束（超过即回落纯文本，MUST NOT 因语言不同而放宽）。**已知例外（如实记录，缺陷在案）**：toml 的表头 `[x]` 与 `true` / `false`、日期共用 legacy mode 的同一个 `atom` token（`@codemirror/legacy-modes` 的 `mode/toml.js:44,57,59`），tokenTable 按 token 名映射、分不开三者，因此表头取的是字面量色（与数字、布尔同色）——两侧口径一致（不构成漂移），修它需要改 vendored mode 的词法，本 capability 记为接受现状，记 `docs/backlog.md`。
3. **引用内列表**：引用块（含嵌套引用 `> >`）内的有序 / 无序 / 任务列表 SHALL 与正文里的列表走同一套标记装饰与正文对齐——行首连续的 `>` 与紧随空格、以及列表标记 SHALL 在渲染态被隐藏；callout 内的列表与普通引用内的列表同一口径（callout 本就是 blockquote）。嵌套层级与任务状态 SHALL 保留；源码里的列表编号 MUST NOT 被改写，显示编号 SHALL 按「有序列表显示编号遵循 CommonMark」requirement 由各有序组自己的首项源码数字起算（不是复合多级编号）。

   **容器平移不变量**（change fix-quote-list-indent-dec08）：引用、callout、嵌套引用与引用内 callout 是列表的**容器**。本条的输入面是**从文档第 1 列起头**的容器（引用 `> `、嵌套引用 `> > `、callout `> [!type]`、引用内 callout `> > [!type]`）；在这些容器内的任意列表行（无序 / 有序 / 多位编号 / 嵌套 / 任务项的项首行与真续行，以及光标驻留时的裸 marker 候选行），其横向几何 SHALL 等于顶层同形列表的横向几何平移该容器的**内容左缘**——内容左缘定义为同一容器内段落行的首字符 x（= 行盒左缘 + 竖线宽 + 容器内距）。逐项 SHALL 成立：(a) `marker 盒左缘 − 容器内容左缘` == 顶层同项的 `marker 盒左缘 − 顶层内容左缘`；(b) `正文首字符 x − marker 盒左缘` 与顶层同项相等（悬挂宽度不随容器变）；(c) 软折行的续行左缘 == 本项正文首字符 x；(d) 容器内段落首字符 x == 行盒左缘 + 竖线宽 + 容器内距。容器内距 SHALL 只有一处写值（每类容器一个值），容器行自身的内距与容器内列表行的内容列 MUST 读同一份值；列表行的内容列 MUST NOT 覆盖掉容器内距（缺陷形态：容器内 marker 贴着竖线、与顶层 marker 同 x），裸 marker 行的前缀列 MUST NOT 再把引用前缀 `>` 折算进去（否则内距重复计入）。不变量在每个字号档都成立：容器内距是固定像素值、不随字号变，marker 单位随档缩放，平移关系不变。本条 MUST NOT 改写文档字节，也 MUST NOT 改变容器本身的竖线、内距值与嵌套引用的现有呈现。

   **已知边界（既有缺陷，如实记录，不在本条判据内，另行立项）**：其一，嵌在列表项内的引用 / callout（如 `- outer` 下一行 `  > para`、再下一行 `  > - inner`）的竖线不随列表项缩进、行首两个空格原样可见，容器内容左缘因此不在列表项的内容列上，本条的平移关系在该形态下不成立（修复前后都不成立）。其二，容器内的 lazy continuation 行（`> - item` 下一行 `> lazy`）按真续行渲染在列表正文列，而顶层同形行按段落渲染在段落左缘——lazy 判据按「文档第 1 列非空白」定义，引用行首恒为 `>`，见 `docs/specs/lists.md` 的已知边界「引用块内的 lazy continuation」。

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
