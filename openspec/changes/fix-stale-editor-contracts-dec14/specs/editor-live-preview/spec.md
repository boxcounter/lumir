## MODIFIED Requirements

### Requirement: live preview 装饰层

md 模式下系统 SHALL 用 CM6 decoration 实现 live preview：标题按级别呈现字号/字重、加粗/斜体/删除线隐藏标记符并渲染字形、列表符号美化、引用块样式、行内代码与代码块背景。装饰层 SHALL 采用视口增量构建（⚠ 裁决点 D，推荐项：只为可见区域构建 decoration，滚动时增量更新），MUST NOT 在打开文档时全量构建——打开 1MB Markdown <100ms 是 CI 绝对阈值（ADR 0002 §6）。该视口增量义务不含 frontmatter properties 区块——跨行 replace 装饰受 CM6 视口插件硬限制，其构建策略见 frontmatter-properties spec（StateField + 文档变更时重算 + 首部扫描有界）。**编辑态口径**（M1 只读期已结束，md 模式可编辑）：光标或选区触及的结构 SHALL 显露源码——callout 行（含其内容行的行内标记）、**标题行（Headings 的 `#` 定界符，M297）**、**强调范围（`**加粗**` / `*斜体*` / `~~删除线~~`，M168）**、标准 Markdown 链接（整条）、frontmatter 块、公式与 mermaid widget、分隔线行、**图片引用（渲染成图片 widget 的 `![alt](path)` 与 `![[file]]`；显露原文的同时图片保留、排在原文下一视觉行，口径见「图片引用的原文与图片并显」，change add-image-reveal-and-cmd-enter-dec12）**；显露 SHALL 由选区驱动的装饰重建实现，MUST NOT 改写文档。选区触及与否 SHALL 按选区的**形状**判定（「选区形状：线性范围与 cell 矩形」requirement，change propose-table-selection-shape-dec09）：线性部分照本条口径显露；cell 矩形与整行吸附部分覆盖的 cell MUST NOT 因被选中而显露 cell 内构造的源码——矩形的编辑单位是整格内容，显露只会让格宽在选中瞬间跳变。装饰 MUST NOT 改变文档源码（ADR 0003 §3 铁律）。

显露的**判定单位**分两级，两条口径 MUST 同时成立且互不替代：

1. **节点范围级**（强调范围、标准链接、图片引用）：选区与该节点的源码区间相接即显露该节点。两条命令的**相接口径不同，各有其由**：强调范围取**含端点相接**（`sel.from <= to && sel.to >= from`）——范围两端邻接位的两侧都是隐藏定界符，空光标停在那里既测不到 caret 坐标、也够不到定界符，一并显露才能让「光标所在范围」始终有可编辑的原文；标准链接保持既有的**严格重叠**（`sel.from < to && sel.to > from`，M145 口径未动）；图片引用与标准链接同取**严格重叠**——图片显露时不撤掉图片，空光标停在引用两端没有「够不到定界符」的问题（两端紧邻的是可见的正文或行首 / 行尾），而 `↑` / `↓` 经过图片行时光标恰好只停在两端，严格重叠让纵向移动不引起图片行跳动。
2. **行级**（callout 内容行、标题行）：选区触及该行即显露该行的行内 / 定界标记。callout 内容行按 M119 既有口径（**严格重叠**，空光标落在行首不触发）；标题行取**含端点相接**（`sel.from <= to && sel.to >= from`，M297）——标题的 `#` 定界符贴在行首，空光标落在行首（该行第一位）时严格重叠为假，而「把光标移到行首改 `#`」正是最自然的编辑入口，含端点才不漏判；带缩进的 ATX 标题（`  # 标题`）按**整行**取判据范围（不是节点范围——那种标题的节点起点在 `#` 上、不在行首）。行级显露是节点范围级的超集，不因本条收窄。

标题行的显露只撤下 `#` 定界符的隐藏：字号 / 字重 / 字距等层级样式在显露态照常保留（编辑时仍看得出这是几级标题），且同一标题行里未被触及的强调范围仍保持渲染态。这与强调范围「显露时同时撤下样式与标记隐藏」的差别是刻意的：标题的层级样式不遮蔽任何字符，撤下它只会让编辑态失去层级线索。

「不是行级」是节点范围级口径的要害：同一行里未被触及的另一个强调范围 MUST 保持渲染态；光标在范围外紧邻的字符位上（`from - 1`）该范围同样保持渲染态。

强调范围的显露 SHALL 同时撤下该范围的样式装饰与标记隐藏（编辑态下作者看到的是一段原文，不是「有样式的源码」）。行内代码不在本口径内：装饰层只给它加样式、不隐藏反引号，其标记在渲染态本就可见可编辑（cell 内 inline code 的断言见 tests/visual/scenes/table-foundation-v2.spec.ts），故它没有「进入范围才显露」这回事。

**按压期间的落点判定 MUST NOT 跨布局**（M259，真实桌面缺陷）：显露一落地就改变布局——被隐藏的定界符重新占宽（`**` 约 12px 量级）。而从指针按下（`mousedown`）到抬起（`mouseup`）之间，同一屏幕坐标 SHALL 始终映射到同一文档位置：判据选区在这段窗口内 MUST 取**按下瞬间的选区快照**，MUST NOT 取按压期间指针落下的活选区。否则按下时按当时布局算出的落点与之后每次指针移动按新布局重算的落点会落在不同位置，两个落点被当作一次拖拽，在一次点击（指针抖动即足以触发）上产生「误选中一个字符」的幻影选区，落点也不再是用户瞄准的那一个。适用面是**全部选区驱动的显露**（本节的节点范围级与行级、以及 frontmatter 块的显露），不是只修强调范围。快照窗口的关闭路径 MUST 覆盖抬起、失焦与文档变化三条——缺任一条，判据会永久停在被冻住的那一帧（静默失效）。

**指针落在渲染内容末字之后时，光标 MUST 落在隐藏尾标之后**（M539，Alex 2026-10-16 裁决：点击粗体最后一个字后面，光标置于 `**` 之后而不是之前）：渲染态下行内构造的收尾标记零占宽（强调范围的闭合 `*`/`_`/`~`、标准链接的 `](target)`），「末字之后」的点击坐标在几何上同时对应收尾标记**之前**与**之后**两个文档位置，而引擎的坐标→位置映射只回可见文本内的位置——落点稳定地停在收尾标记之前，随后的端点相接口径（强调范围）或严格重叠口径（链接）又让该构造显露源码，作者就看到光标停在闭合 `**` 之前。修正规则：指针产生的**空光标**落点映射进某渲染态行内构造的收尾隐藏段时，系统 SHALL 把光标修正到该构造收尾标记之后——强调范围到闭合标记之后（嵌套强调取**最外层**收尾标记之后）；标准链接到 `](target)` 之后；链接标签内强调范围的落点归强调范围自己的收尾标记管（光标落在闭合 `**` 之后、仍在标签内），MUST NOT 跳到链接尾。本条 MUST NOT 作用于键盘移动产生的光标与拖拽 / 双击 / 三击产生的非空选区（否则方向键在尾标边界被顶死）；「渲染态与否」的判定 MUST 取 M259 的按压快照（用户瞄准的那一帧）——显露态下标记可见，落点是合法精确位，一律不动。判定口径与装饰层的隐藏判据逐字同源（强调范围含端点相接、链接严格重叠 + blocked 保持原文），MUST NOT 另立一套。行内 code 的反引号渲染态可见、行内公式整体替换为有宽度的 widget，均无零宽隐藏尾标，不在本条范围。坐标→落点的映射本身需要真实布局，本条的可机判部分是修正判定与落点结果（单测），手感归 dogfood。

**作者选区可见范围 MUST 等于编辑器选区范围**（M277 报告 §6 的合同落点，M285 落地）：任意引擎下，作者选区覆盖的每一个渲染态字符 SHALL 显示选中底色；显露（reveal）与由此产生的 DOM 重建 MUST NOT 让选区覆盖范围内的任何一段失去选中呈现，也 MUST NOT 让选区外出现选中呈现。判据是「**逐字符的选中底色覆盖 = 作者 `EditorState.selection`**」，MUST NOT 取「复制内容正确」——复制走 CM6 自己的状态，在这类缺陷里照常正确（M277 报告 §1 的现场）。选中呈现 SHALL 由编辑器自己的选中层绘制（`drawSelection()` 的 `.cm-selectionLayer`，底色取 `--sel-band`——**编辑器选区带的真源**；`--sel` 自 M291 起只服务 chrome 的选中态，见 docs/specs/design-tokens-v1.md §选区族），MUST NOT 只依赖浏览器原生选区：原生选区的绘制与「解冻那一拍的装饰重建」落在同一帧，WebKit 下不把重建出来的文本节点画进选中层（M273 survey 的缺陷机理）。本条适用面是**全部渲染态范围类型**（粗体 / 斜体 / 删除线 / 行内 code / 纯文本）；判据层 MUST 同时有 chromium 结构层与真机层——**chromium 的像素层对本条是假绿**（无头引擎会把原生选区重新同步到新建的文本节点，M285 实测 4 条交互路径 × 3 主题的逐字符底色全绿），真机 WKWebView 的逐像素取色才是终审（验收场景 64；结构层用例 `tests/visual/scenes/m285-selection-layer.spec.ts`）。**选区按形状读**（change propose-table-selection-shape-dec09）：「作者选区覆盖的范围」= 形状覆盖的范围——线性部分逐字符着色；cell 矩形、整行吸附部分与被完整包住的表逐 cell 整格着色（grid 表格行上不画逐字符的线性带），形状之外 MUST NOT 出现选中底色；任意形状的选中呈现 MUST 落在被覆盖字符 / cell 的盒子并集之内，MUST NOT 出现跨越整窗的选中带。绘制合同、几何判据与属性测试见「选区形状：线性范围与 cell 矩形」。**唯一例外是 IME 为跟踪 marked text 而持有的内部组合范围：它不是作者选区，呈现与消费者判据依「IME 组合范围与作者选区分离」requirement；组合结束后本合同原样恢复。**

#### Scenario: 标记符隐藏

- **WHEN** md 模式打开含 `**加粗**` 与 `# 标题` 的文档，光标停在既不在强调范围内、也不在标题行上的位置
- **THEN** 加粗文本以粗体呈现且不显示 `**`，标题按级别样式呈现且 `#` 不出现（两处的标记隐藏都以「光标不在其显露位置」为前提——光标落在标题行上时 `#` 显露，口径见「光标触及即显露源码」）

#### Scenario: 大文件视口增量

- **WHEN** 打开 1MB Markdown 文件
- **THEN** 只为可见区域构建 decoration，打开路径不超性能合同阈值；滚动到任意位置时该区域装饰即时生效

#### Scenario: 光标触及即显露源码

- **WHEN** 文档含 `# 标题`、`**加粗**`、callout 与一条标准 Markdown 链接，光标先停在正文里（不在任何标题行、也不在任何强调范围内）、再移入加粗文本中、再移入 callout 首行、再移入链接的显示文本、最后移到标题行上（图片引用的显露另见「图片引用的原文与图片并显」的场景）
- **THEN** 第一步标题与加粗都为渲染态（`#` 与 `**` 都不出现）；移入加粗文本时该 `**加粗**` 显露为含标记的原文；移入 callout 首行时该行显露 `>` 与 `[!type]` 原文；移入链接时该链接整条（含 `]` 与 `(target)`）显露；移到标题行上时该行显露 `#` 原文（行内任一位都显露，含空光标落在**行首**这一位——它是 `#` 紧邻的编辑入口；字号等层级样式保留，只 `#` 定界符显现），光标移开后恢复渲染态；各状态下 `EditorState.doc` 逐字节不变

#### Scenario: 同一行内只显露被触及的强调范围

- **WHEN** 同一段落里有 `**甲**` 与 `**乙**` 两个强调范围，光标移入 `**甲**` 的内容
- **THEN** `**甲**` 显露为原文，`**乙**` 仍以粗体渲染且其 `**` 不出现（判定单位是节点范围，不是行）；光标移入 `**乙**` 时两者互换，光标移开后两者都恢复渲染态

#### Scenario: 强调范围的端点相接同样显露

- **WHEN** 文档含 `**加粗**`，光标分别停在范围起点（开头的 `**` 之前）与终点（收尾的 `**` 之后）这两个空光标位
- **THEN** 两次都显露该范围为原文（端点邻接位的两侧都是隐藏定界符，caret 在那里没有可测位置，显露才可编辑）；光标停在范围起点**前一个字符位**（与该范围不相接）时保持渲染态、`**` 不出现——这一对输入互为区分度对照

#### Scenario: callout 的行级显露不因节点范围口径收窄

- **WHEN** callout 内容行含加粗、行内代码与斜体，光标落在该行的任一处（含加粗范围之外的位置）
- **THEN** 该行整行显露（`>`、`**`、反引号、`*` 一并可见），行为与 M119 落地时一致

#### Scenario: 按压期间的落点判定不跨布局

- **WHEN** 文档含被隐藏定界符的强调范围（渲染态），指针在该范围内的任意横向落点按下，并在按住期间作一次小于一个字符宽度的位移（点击抖动量级）后抬起
- **THEN** 结果选区与「同一落点、无位移按下」的结果逐值相同——光标落在按下坐标对应的文档位置上、MUST NOT 产生非空选区；同一屏幕坐标的文档落点映射在按下与抬起之间逐值不变；抬起后显露照常跟随（光标落在范围内时该范围显露为原文）。区分度对照：位移达到真实拖拽量级时仍按拖拽语义产生选区；同一落点双击仍选整个词；指针窗口关闭后（抬起 / 失焦 / 文档变化）显露即刻跟随活选区

#### Scenario: 点击渲染内容末字之后光标落在隐藏尾标之后

- **WHEN** 文档含行中档与行末档各一处 `**加粗**`、一处 `*斜体*`、一处 `~~删除线~~`、一处标准链接 `[标签](target)`，光标先停在所有这些范围之外（渲染态），指针分别点击各渲染内容的最后一个字形之后
- **THEN** 空光标落在闭合标记之后（粗体 / 斜体 / 删除线为各自的收尾标记之后，链接为 `](target)` 之后），被点击的强调范围（粗体 / 斜体 / 删除线）照常显露源码；标准链接取严格重叠口径，空光标落在 `](target)` 之后就是链接末端、与链接不严格重叠，链接保持渲染态、不显露；`EditorState.doc` 逐字节不变。区分度对照：点击落在内容**内部**、按下前快照已在该构造内（显露态）、键盘方向键移动、拖拽 / 双击 / 三击产生的非空选区——这些输入的落点逐值不变；blocked 链接（保持原文）与非粗体行的落点也不变

#### Scenario: 选区可见范围等于编辑器选区范围

- **WHEN** 非 IME 组合状态下，文档含 `**加粗**`、`*斜体*`、`~~删除线~~`、行内 code 与纯文本五种范围，在三种主题下分别经「范围外正向拖拽 / 范围内按下 / 反向拖拽 / 程序化设选区」建立跨越这些范围的作者选区（含解冻那一拍触发的装饰重建）
- **THEN** 作者选区覆盖的每一个渲染态字符都显示选中底色、选区外的字符都不显示——逐字符的底色覆盖与作者 `EditorState.selection` 逐值相等，MUST NOT 出现「某一段没有选中呈现」的洞；三种主题下底色与 `--sel-band` 的取值关系同真

#### Scenario: 跨 cell 选区按整格绘制、不铺满整窗

- **WHEN** 文档含段落、grid 表格 `| cx | d | 甲 |` 所在的表、列表与引用，光标停在 `c` 之前，按三次 `⇧→`（或 `⌃⇧F`）
- **THEN** `cx` 与 `d` 两个 cell 整格显示选中底色（底色取 `--sel-band`），表格之外的段落、列表、引用与表格其余 cell 都不显示选中底色；全部选中呈现的盒子落在这两个 cell 盒的并集之内（容差 1px），MUST NOT 出现宽或高超过表格盒的选中带；`EditorState.doc` 逐字节不变

### Requirement: JSON 键名与值分色

json 文档里的**对象键** SHALL 以属性名配色（`--callout-note`）呈现，MUST NOT 与字符串值同色；字符串值 SHALL 保持字符串配色（`--callout-tip`），数字、布尔与 null 值 SHALL 保持字面量配色（`--callout-warning`）。该口径 SHALL 对任意键形态恒成立——顶层、嵌套对象与数组内对象里的键，纯数字键、非 ASCII 键、含点/冒号/空格/转义引号的键——MUST NOT 只对某一类键生效。键同时带 string 与 propertyName 两个 tag 时命中属性名规则；配色 MUST 只取自既有 editorial token，MUST NOT 为本次修复新增颜色。同一段 json 在 code 模式（只读 `.json` 文件）与 md 围栏 ```json 代码块里的配色 SHALL 一致。装饰 MUST NOT 改写文档内容，`EditorState.doc` 与磁盘文件逐字节不变（ADR 0003 §3 铁律）。

#### Scenario: .json 文件键与值分色

- **WHEN** 用户打开内容为 `{"name": "lumir", "count": 3}` 的 `.json` 文件（code 模式）
- **THEN** `"name"` 以属性名色呈现、`"lumir"` 以字符串色呈现、`3` 以字面量色呈现，三者互不相同

#### Scenario: 围栏 json 代码块同口径

- **WHEN** md 文档里有 ```json 围栏代码块 `{"name": "lumir", "count": 3}`
- **THEN** 块内键取属性名色、字符串值取字符串色，与打开 `.json` 文件时一致，且用色不越出既有 editorial token

#### Scenario: 键形态不影响判定

- **WHEN** json 文档的键是纯数字（`"123"`）、非 ASCII（`"中文键"`）、含点/冒号/空格或转义引号，或位于嵌套对象与数组内
- **THEN** 每个键都以属性名色呈现、每个字符串值都以字符串色呈现、字面量值都以字面量色呈现

#### Scenario: 其它语言的字符串键不跟着变

- **WHEN** md 围栏 ```javascript 代码块里出现对象字面量 `const a = {"name": "lumir"}`
- **THEN** 该字符串键仍取字符串色（json 的复合 token 修正 MUST NOT 外溢到 javascript/typescript）

### Requirement: 标准 Markdown 链接的形态分类与 live preview 渲染

md 模式下的链接判定 SHALL 取自 lezer 语法树（`src/editor.ts` 的 `markdownConfig` = `markdownLanguage` + `GFM`）里的 `URL` 节点，判定面 SHALL 覆盖四种节点形态：

1. **标准链接** `[title](target)`：`Link` 节点里 `]` 之后**紧跟** `(` 的形态——两个直接子 `LinkMark` 首尾相接，目标是 `(` 之后的那个 `URL` 子节点（M144 / M145 落地；判据由 change `fix-bracket-bare-url-link-dec12` 收紧为「`]` 紧跟 `(target)`」）。「有没有 `URL` 子节点」MUST NOT 作为判据：lezer 把方括号文本里的裸 URL 也挂成该 `Link` 的 `URL` 子节点（`[甲 https://… 乙]`、引用点 `[https://…][ref]`），`[https://a](https://b)` 则有两个 `URL` 子节点、第一个在标签里。不满足本形态的 `Link` 节点是方括号文本，按「方括号文本不构成链接」requirement 处理。
2. **裸 URL**：正文流里的 `http:` / `https:` / `mailto:` 字面 URL——GFM 的 `Autolink` 扩展把它直接产出为一个 `URL` 节点（不在标准链接内、也不在图片内；方括号文本里的裸 URL 即便被挂成该 `Link` 的 `URL` 子节点，也属于本形态），段落、列表项与引用块内一视同仁；表格 cell 内同样装饰（change `bare-url-cmd-click` 裁决点 D4，Alex 2026-09-27 节点 1 原话「采纳建议。」，按推荐项落地，见 `openspec/changes/archive/2026-09-28-bare-url-cmd-click/proposal.md`）。
3. **链接定义行** `[tag]: url`：`LinkReference` 节点的 `URL` 子节点（`[tag]: ` 前缀是同一节点的 `LinkLabel` 与 `LinkMark`）。
4. **角括号自动链接** `<https://…>`：`Autolink` 节点的 `URL` 子节点（尖括号是同一节点的两个 `LinkMark`）。判据与形态 2 同一条——纳入本形态是 change `bare-url-cmd-click` 裁决点 D1 的裁决结果（Alex 2026-09-27「采纳建议。」，按推荐项落地）。

本 requirement 的名称沿用 M144 的标题，作为 requirement 的稳定身份（归档合并按标题匹配）——标题里的「标准 Markdown 链接」是 M144 引入时的措辞，本 change 后其判定面是上面四种形态，不再限于 `[title](target)` 一种。

分类 SHALL 仍只有前端一份实现（`src/preview/links.ts` 的 `classifyLinkTarget`），装饰层与激活路径共用同一个结果；下面五类分类与各款口径对本 requirement 的全部四种形态同等适用：

1. **外链**：目标带 `http` / `https` / `mailto` scheme（大小写不敏感）→ 渲染为显示文本 `title` 加尾部标记 `↗︎`（U+2197 后跟 U+FE0E 变体选择符 VS15，强制文字表现而非 emoji）。
2. **应用内笔记**：目标无 scheme 且路径段（丢掉 `#fragment` 后）末段以 `.md` 结尾**或没有扩展名** → 渲染为 `title` 加尾部标记 `→`（U+2192）。
3. **vault 内资产**：目标无 scheme 且路径段末段是其它扩展名，或路径段以 `/` 结尾（目录）→ 渲染为 `title` 加尾部标记 `↗︎`——语义是「这一下会离开本应用」。
4. **纯锚点**：目标以 `#` 开头 → 渲染为 `title` 加尾部标记 `→`。
5. **不可用**：schema 不在白名单内（`javascript:` / `file:` / 应用自定义协议）、目标为空、或目标解码后含控制字符 → SHALL 保持原文，MUST NOT 有任何装饰（没有链接样式、没有尾标、没有 `title` 属性）。

形态 1 的 `title` SHALL 取 `[` 与 `]` 之间的显示文本；`[`、`]` 与 `(target)` 三段源码 SHALL 被装饰隐藏，MUST NOT 出现在渲染态。隐藏与标记 SHALL 只存在于装饰层：`EditorState.doc` 与磁盘文件逐字节不变（ADR 0003 §3 铁律），装饰层的视口增量纪律不变。

**形态 2 / 3 / 4 的装饰形态**：目标区间 SHALL 被标记为链接（`src/preview/theme.ts:611` 的 `.cm-lp-link`，与标准链接的显示文本同一类，零新 token、零新色值），`title` 属性给出解码后的 URL，尾部 SHALL 追加 `↗︎` 标记 widget（与标准链接的外链尾标同一份实现、同一份可见文字）。这三种形态**没有可隐藏的链接源码**（URL 本身就是原文）——MUST NOT 为「看起来像标准链接」而额外隐藏任何字符；唯一的例外是形态 4 的两个尖括号，按标准链接的 `[` / `(` 同款隐藏（尖括号是语法定界符，不是目标的一部分）。形态 3 SHALL 只装饰 URL 部分：`[tag]: ` 前缀属定义行的语法，SHALL 保持原文（整行隐藏是另一个形态，见 `openspec/changes/archive/2026-09-28-bare-url-cmd-click/proposal.md` 的 Non-goals 与裁决点 D3）。

**形态 2 / 3 / 4 的可装饰前提是「节点原文带白名单 scheme」**（`http` / `https` / `mailto`，大小写不敏感）：GFM 的字面 URL 形态里 `www.example.com` 与裸邮箱 `a@b.example.com` **没有 scheme**，`classifyLinkTarget` 会把它们判成 vault 内资产（末段带 `.com` 一类的扩展名），而按资产处理意味着把这两个串当 vault 内相对路径交给 Rust 校验——那是错误的语义。因此这类无 scheme 的字面 URL SHALL 保持原文，MUST NOT 装饰、MUST NOT 产生打开入口（判据是「有没有 scheme」这条硬事实，不是「像不像 URL」的猜测）。

**裸 URL 的文本边界（change `fix-bare-url-cjk-boundary-nov21`）**：形态 2 的 `URL` 节点在 GFM 词法里没有定界符，其路径段 `[^\s<]*` 会把紧跟的中文与全角标点吞进节点。因此链接层 SHALL 把**裸 URL** 的目标区间收窄到**首个 CJK / 全角字符之前**：CJK 字符（Han / 假名 / 谚文等）与全角字符 SHALL 作为正文保留，MUST NOT 进入链接目标、装饰区间、`title` 属性或打开路径。café / 西里尔 / 希腊等其它 Unicode 路径字符 MUST NOT 触发截断——本条不是「裸 URL 仅支持 ASCII」。该收窄 MUST NOT 作用于显式定界语法（形态 3 定义行、形态 4 角括号自动链接）与形态 1 标准链接——那些位置的中文可以是 URL 的一部分。百分号编码的中文路径 / 查询是 ASCII，SHALL 完整保留；收窄处的**尾随标点** SHALL 再按 GFM 扩展自动链接的规则剔除（change `fix-panel-bare-url-cjk-dec13`）：收窄后前缀末尾的 `? ! . , : * _ ~`、不配对的 `)`、形如实体引用的 `&…;` 不属于目标，与其后的中文同为正文——`@lezer/markdown` 只在 `URL` 节点末尾修剪这些标点，节点被中文延长后紧贴中文之前的标点不在末尾，收窄时 SHALL 补做同一步，使「后面是中文」与「后面没有中文」得到同一个目标（`https://example.invalid/abc.中文` 的目标是 `https://example.invalid/abc`）；配对的括号与其它 ASCII 字符（`- = / # %41`）MUST NOT 被剔除，该规则只在真的发生收窄时补做且 MUST NOT 另造（与 lezer 自身是同一套）；收窄只决定「目标到哪结束」，MUST NOT 改写文档、MUST NOT 重新编码 URL。链接层是这条边界的唯一实现点（装饰与激活共用 `literalLinkOfNode`），MUST NOT 在装饰层与激活层各判一次。

**保持原文（不装饰、无打开入口、语法树上下文天然排除——前端 MUST NOT 另写一套上下文判定）的形态**（逐条为不变量）：引用式链接的**引用点** `[text][ref]` / `[ref]`（lezer 不把定义处的 URL 挂到引用点，拿不到目标就不该猜——本 change 只装饰定义行那一侧的 URL；引用点本身保持原文，引用点标签里的字面 URL 按「方括号文本不构成链接」requirement 作为字面 URL 装饰）；白名单外 scheme（`javascript:` / `file:` / 应用自定义协议，含 GFM 字面形态能产出的 `xmpp:`）；**大写字面的 scheme**（`HTTPS://…`——GFM 的字面自动链接只认小写 `http://` / `https://` / `mailto:`，那种写法根本不产出 `URL` 节点，因此同样保持原文；这是上游语法树的结论，不是本 change 的收窄，分类实现本身仍是大小写不敏感的，`[x](HTTPS://…)` 照旧可点）；行内代码、围栏代码块与缩进代码块（这些上下文里的节点是 `CodeText` / `InlineCode`，没有 `URL` 节点）；HTML 块与 HTML 注释（同样没有 `URL` 节点）；frontmatter 块（由既有的 frontmatter 剪枝排除——语法树本身不认识 frontmatter，这一条是剪枝顺序的产物，MUST NOT 依赖「语法树会排除它」）。

目标 SHALL 经被装饰的链接元素的 `title` 属性保留可取（悬停可见、读屏可取）——外链接解码后的 URL，其余类别给目标原文；源码里的目标被隐藏后，信息 MUST NOT 丢失。标记自身 SHALL 是装饰性元素（`aria-hidden`），MUST NOT 成为无名的可读内容。

**显示内容恰好是一张图片的链接：尾标贴在图片右下角外侧**（change `fix-linked-image-arrow-wrap-dec13`，Alex 2026-12-13 选 A）：形态 1 的显示文本区间与一个标准图片 `Image` 子节点（有 `(target)`）首尾逐位相同时——README 徽章 `[![徽章](b.svg)](https://…)` 即此形态——渲染态下该链接的尾标 SHALL 由图片 widget 画在图片右下角外侧：尾标底边与图片底边对齐、左缘紧贴图片右缘，与图片同一行框；链接 MUST NOT 再在末尾另出一个尾标 widget（图片包装盒占满栏宽，挂在链接末尾的尾标只能掉到图片下一行）。尾标的字符、类别、`aria-hidden` 与本节其余尾标同一份实现；图片加载中、远程图片与读取失败的占位同样带尾标，跟在占位之后同一行。为放下尾标，带尾标的图片宽度让出 1em（口径见 attachment-display「图片显示宽度的时序无关性」）。单击 / `⌘`-点击尾标与图片的结果与其余部分相同（按外层链接，见 activatable-elements 与 keymap-commands），尾标不进阅读顺序、图片 alt 不变。外层链接可激活时，链接里的**任何**图片（本款的形态，以及下文不在本款的文字 + 图片、多张图等形态）的指针 SHALL 取链接的手形（按住 `⌃` 时退为 default），MUST NOT 显示放大光标——单击与 `⌘`-点击都按外层链接、从不放大（activatable-elements 的「外观如实」）；外层链接不可激活（没有解析基准）时链接不拦截点击、单击照旧放大，图片保留放大光标。光标或选区触及该链接时照本节显露口径整条显露源码、图片按「图片引用的原文与图片并显」排在原文下一行且不带尾标，宽度回到不套链接时；显露态下单击图片仍按外层链接，图片的指针 SHALL 同样取链接手形（外层链接可激活时）；渲染态因此比显露态矮约一行字高，光标进入时下方内容下移约 25px，是已知代价。显示文本里除图片外还有文字、有多张图片、图片被强调包着时不在本款：尾标仍挂在链接末尾。

**分类判据只看目标原文，不看文件是否存在**（装饰与激活解耦）：解析得到吗、能不能打开，都是激活时才问的问题。因此「目标不存在」的链接照常装饰，代价由激活路径的人话提示承担，而不是让渲染层去猜。

光标或选区触及该链接时，系统 SHALL 显露整条链接的源码（含括号、目标与显示文本内的强调标记），显露口径与既有 callout 首行的源码显露一致：编辑态下作者看到的仍是原文，且长目标被隐藏后 MUST NOT 在链接中间产生「按键而光标不动」的死区。显露由选区驱动的装饰重建实现，MUST NOT 改写文档。对形态 2 / 3 / 4 而言「源码」就是 URL 原文本身（形态 4 含尖括号），显露的实际效果是撤下链接样式与尾标——判据与标准链接同款（严格重叠），MUST NOT 另立一套编辑态语义。

wikilink（`[[…]]`）不是本 requirement 的 `URL` 节点判定面：`[[x]]` 的内层在语法树里是一个没有 `(target)` 的 `Link` 节点（`[[https://…]]` 与别名形态里的 URL 也会被挂成它的 `URL` 子节点），形态 1 的判据不命中它；落在 wikilink 词法区间内的 `URL` 节点 MUST NOT 作为形态 2 装饰或激活。普通 wikilink 的编辑态显露与指针入口由 wikilink-navigation 的「链接 span 定位与三态显示」规定，本 requirement MUST NOT 复制其判据；`![[…]]` 的附件 / 嵌入分流不属于这两个 requirement 的本次变更。

标准链接（形态 1）的五类分类、`title` 属性、三段源码隐藏、尾标、光标 / 选区的源码显露、表格 cell 内照常渲染、未转义管道符处保持原文 SHALL 保持不变，并由既有断言（`tests/visual/scenes/render-link.spec.ts`、`scripts/acceptance/scenarios/12-links.md`）守。**指针激活语义**（普通点击 / ⌘-点击各落到哪个标签、普通点击是否导航）不在本 requirement 内定义：它归 `keymap-commands` 的「链接跟随——⌘⏎ 与 ⌘-Click 同一命令」与 `multi-tabs` 的「打开语义」。change unify-document-navigation-dec06 起，普通点击在应用内笔记上是「当前标签跟随」（dirty 退回新标签），与本段的渲染与显露口径互不影响。

#### Scenario: 外链与应用内链接各自渲染出正确的标记

- **WHEN** 打开一份含 `[示例站点](https://example.invalid/site)`、`[写邮件](mailto:someone@example.invalid)`、`[包裹形式](<https://example.invalid/wrapped>)`、`[本地笔记](note.md)`、`[上层笔记](../top.md)`、`[配置](配置)`、`[说明书](docs/manual.pdf)`、`[资料目录](docs/)` 与 `[去标题](#链接)` 的 Markdown
- **THEN** 前三条渲染为显示文本加尾部 `↗︎`，`[本地笔记]`、`[上层笔记]`、`[配置]`、`[去标题]` 渲染为显示文本加尾部 `→`，`[说明书]` 与 `[资料目录]` 渲染为显示文本加尾部 `↗︎`；所有目标源码在渲染态不可见，`title` 属性给出对应目标，文档内容逐字节不变

#### Scenario: 裸 URL 与链接定义行各自装饰为外链

- **WHEN** 打开一份含 `正文里的 https://example.invalid/bare 是裸 URL。` 与 `[homepage]: https://example.invalid/home` 两行的 Markdown
- **THEN** 第一个 URL 上屏为带链接样式的 `https://example.invalid/bare`（文本本身保持可见，因为它就是原文）并在其后出现 `↗︎`；第二行的 URL 部分同样带链接样式与 `↗︎`，而 `[homepage]: ` 前缀保持原文；两处的 `title` 属性分别是两个解码后的 URL；`EditorState.doc` 与磁盘文件逐字节不变

#### Scenario: 裸 URL 后紧邻中文时中文不进入链接

- **WHEN** 打开一份含 `正文里的 https://example.invalid/abc中文说明 是裸 URL。` 的 Markdown
- **THEN** `https://example.invalid/abc` 上屏为链接并带 `↗︎` 尾标，紧随的 `中文说明` 作为普通正文保留；该链接的 `title` 与 ⌘⏎ / ⌘-Click 的打开目标都是 ASCII 前缀，光标落在中文内部时 ⌘⏎ MUST NOT 打开该链接；`EditorState.doc` 与磁盘文件逐字节不变。对照：`<https://example.invalid/中文>` 与 `[home]: https://example.invalid/中文` 仍以完整中文目标装饰与打开；百分号编码的 `https://example.invalid/%E4%B8%AD` 完整保留

#### Scenario: 紧贴中文之前的尾随标点不进入链接

- **WHEN** 文档含 `正文 https://example.invalid/abc.中文说明`、`https://example.invalid/abc)中文`、`https://example.invalid/a(b)中文`
- **THEN** 链接目标分别是 `https://example.invalid/abc`、`https://example.invalid/abc`、`https://example.invalid/a(b)`；被剔除的标点与中文一样是正文，装饰区间、`title` 与打开路径都不含它们；同样的后缀后面没有中文时目标相同

#### Scenario: 非 CJK Unicode 路径不裁

- **WHEN** 打开一份含 `https://example.invalid/café` 与 `https://example.invalid/путь` 的 Markdown
- **THEN** 两条裸 URL 都以**完整**路径装饰与打开（`title` / ⌘⏎ / ⌘-Click 目标逐字相同）；边界规则 MUST NOT 把非 CJK 的 Unicode 路径误裁成 ASCII 前缀，也 MUST NOT 被实现成「裸 URL 仅支持 ASCII」

#### Scenario: 角括号自动链接装饰为外链

- **WHEN** 打开一份含 `<https://example.invalid/angle>` 的 Markdown
- **THEN** 上屏为 `https://example.invalid/angle` 加尾部 `↗︎`——两个尖括号被装饰隐藏，与标准链接隐藏 `[` / `(` 同款；光标触及该节点时尖括号随原文显露

#### Scenario: 无 scheme 的字面 URL 保持原文

- **WHEN** 同一份文档里含 `www.example.invalid`、裸邮箱 `someone@example.invalid` 与 `xmpp:someone@example.invalid`
- **THEN** 三处一律原样显示，没有链接样式、没有尾标、不产生任何打开入口（前两者没有 scheme，会被归类为 vault 内资产——那是错误的语义；后者 scheme 不在白名单内）；激活路径在同样位置上 SHALL 无操作，MUST NOT 产生任何打开请求

#### Scenario: 引用式链接的引用点保持原文

- **WHEN** 文档里有 `[正文][ref]` 与 `[ref]` 两个引用点，以及 `[ref]: https://example.invalid/ref` 定义行
- **THEN** 两个引用点一律原样显示、不产生打开入口（lezer 不把定义处的 URL 挂到引用点）；定义行的 URL 部分装饰为外链（本 change 的范围）；文档逐字节不变

#### Scenario: 不可用形态保持原文

- **WHEN** 同一份文档里含 `[别开我](javascript:alert(1))`、行内代码里的 `` `[代码里的](https://example.invalid/code)` ``、围栏代码块里的 `https://example.invalid/in-fence` 与 HTML 注释里的 `<!-- https://example.invalid/in-comment -->`
- **THEN** 这些位置一律原样显示 Markdown 源码，没有链接样式、没有尾标，也不产生任何打开入口（代码块与 HTML 上下文由语法树天然排除：那些位置的节点是 `CodeText` / `CommentBlock`，没有 `URL` 节点）

#### Scenario: 目标不存在的链接照常装饰

- **WHEN** 文档里含 `[不存在的笔记](missing.md)`，而 vault 里没有这个文件
- **THEN** 该链接照常渲染为 `不存在的笔记` + `→`（分类只看目标原文），vault 里 MUST NOT 因此出现新文件

#### Scenario: 光标落在链接上显露源码

- **WHEN** 把光标移到某条链接的显示文本内
- **THEN** 该链接整条显露源码（`[示例站点](https://example.invalid/site)`、`[本地笔记](note.md)` 同样），其余链接仍是渲染态；光标移开后又恢复渲染态，两种状态下 `EditorState.doc` 都不变

#### Scenario: 光标落在裸 URL 上撤下装饰

- **WHEN** 把光标移进 `正文里的 https://example.invalid/bare 是裸 URL。` 里的 URL 中间，随后把光标移开
- **THEN** 光标在 URL 内时该处的链接样式与 `↗︎` 尾标撤下（呈现为普通正文文本），移开后恢复；两种状态下 URL 原文都在场、`EditorState.doc` 逐字节不变；光标停在 URL 的**末位**时 MUST NOT 出现「按键而光标不动」的死区（尾标是插在正文流中的 widget，落点手感由实现期实测钉住）

#### Scenario: 表格 cell 内的链接

- **WHEN** 链接出现在 grid 表格的某个 cell 内，且整条链接落在该 cell 内
- **THEN** 该链接照常渲染为 `title` + 与其类别对应的标记，同一行其余 cell 的内容不受影响（表格仍是 grid）

#### Scenario: 链接标题里的未转义管道符

- **WHEN** 链接标题里出现**未转义**的管道符（`| [x | y](https://example.invalid) |`）
- **THEN** 该行被管道符切成两个 cell、该处不再是一个链接（词法层面即不成立），因此保持原文不装饰；系统 MUST NOT 猜测修复这条链接，表格自身按表格合同处置（cell 数多于表头 → 整块降级）

#### Scenario: 标签是 URL 的标准链接取 `(` 之后的目标

- **WHEN** 文档里有 `[https://example.invalid/label](https://example.invalid/target)` 与 `[甲 https://example.invalid/label 乙](note.md)`
- **THEN** 两条都是标准链接：显示文本分别是 `https://example.invalid/label` 与 `甲 https://example.invalid/label 乙`，`title`、尾标类别与 ⌘-点击 / ⌘⏎ 的打开目标取 `(` 之后的目标（`https://example.invalid/target` / `note.md`），MUST NOT 取标签里的 URL；标签里的 URL 不另叠一层字面链接装饰

#### Scenario: 显示内容恰好是一张图片的链接，尾标与图片同一行

- **WHEN** 文档含 `[![徽章](assets/badge.svg)](https://example.invalid/badge)`（固有 88×20）、同形态的中等宽度图（320×120）、宽于栏宽的图（2000×400）与固有尺寸不确定的图（`width="100%"` + `viewBox`），光标在文档别处
- **THEN** 每处的 `↗︎` 尾标底边与图片底边对齐、左缘紧贴图片右缘、右缘不越出栏宽，该行没有为尾标多出一行（行高不超过同一张图不套链接时）；宽于栏宽与固有尺寸不确定的两张图宽度为栏宽减去尾标位，窄的两张宽度不变；单击尾标弹出外层链接的菜单、`⌘`-点击尾标打开 `https://example.invalid/badge`；尾标 `aria-hidden`；四张图的指针都是手形（按住 `⌃` 时 default），不是放大光标；光标移进链接后链接原文整条可见、图片在原文下一行、不带尾标；`EditorState.doc` 逐字节不变

#### Scenario: 链接里的图片按外层链接显示指针

- **WHEN** 文档含 `[说明 ![图](assets/a.svg)](https://example.invalid/m)` 与 `[![甲](assets/a.svg)![乙](assets/b.svg)](https://example.invalid/t)`，另在一份 vault 外文档里含 `[![徽章](assets/badge.svg)](note.md)`（应用内笔记、没有解析基准）
- **THEN** 前两条链接里的每张图都显示链接手形（按住 `⌃` 时 default），单击弹出外层链接的菜单、不开大图，尾标仍挂在链接末尾；光标移进其中一条链接（显露态）后那几张图仍是链接手形、单击仍弹菜单；vault 外文档里那张图显示放大光标、单击打开大图、不弹菜单，`→` 尾标仍画在图片右下角外侧

### Requirement: YAML 代码块的键名配色

yaml 文档里的**映射键**（`key:` 与 `- key:` 两种形态的键）SHALL 以属性名配色（`--callout-note`）呈现，MUST NOT 与字面量（数字、布尔）同色——键的语义是属性名，与 json 的对象键同一口径（见「JSON 键名与值分色」）。该口径 SHALL 对**未加引号**的键形态恒成立——顶层键、嵌套键、序列项内的键、非 ASCII 键、含 `-` / `.` / `/` / `+` / 空格的键——MUST NOT 只对某一类键生效（带引号的键另见下一条 scenario）。字符串值 SHALL 保持字符串配色（`--callout-tip`），数字值 SHALL 保持字面量配色（`--callout-warning`），布尔值（`true` / `false` 等）SHALL 保持关键字配色（`--accent`），注释 SHALL 保持注释配色（`--dim`）；未加引号的标量值与结构符号（`-` / `:` / `,` 等）SHALL 维持正文色（本 capability 不对它们赋予颜色语义）。同一段 yaml 在 md 围栏（```yaml 与 ```yml 两个 info string）与只读 `.yml` / `.yaml` 文件（code 模式）里的配色 SHALL 一致——两侧共用同一张语言表，该一致性 MUST NOT 由两侧分别对齐。配色 MUST 只取自既有 editorial token，MUST NOT 为本次修复新增颜色。本口径 MUST NOT 外溢到其它语言——toml 的 `atom`（表头 / 日期 / 布尔）以及 json、javascript、typescript 的既有取色 SHALL 保持不变。装饰 MUST NOT 改写文档内容，`EditorState.doc` 与磁盘文件逐字节不变（ADR 0003 §3 铁律）。

#### Scenario: 围栏 yaml 代码块的键取属性名色

- **WHEN** md 文档里有 ```yaml 围栏代码块，内容为两层嵌套映射加一个序列（`dimensions:` → `- name: Goal` → `key: goal`）
- **THEN** 全部键名（`dimensions`、`name`、`key`）以属性名色呈现、MUST NOT 与数字或布尔同色；字符串值取字符串色；块内不再出现「整块只有一种颜色」的形态

#### Scenario: 别名 yml 与 yaml 同口径

- **WHEN** md 文档里两个围栏代码块内容逐字节相同，info string 分别为 `yaml` 与 `yml`
- **THEN** 两块取到逐 token 相同的类名与色值

#### Scenario: .yml 文件与围栏同色

- **WHEN** 打开内容与上述围栏块相同的 `.yml`（或 `.yaml`）文件
- **THEN** 键取属性名色、字符串值取字符串色，与围栏渲染逐 token 相同

#### Scenario: 键形态不影响判定

- **WHEN** yaml 的键是非 ASCII 键、含 `-` / `.` / `/` / `+` / 空格的键，或位于序列项内与任意嵌套层级
- **THEN** 每个键都以属性名色呈现，MUST NOT 只对该类键中的某一种生效

#### Scenario: 带引号的键取字符串色（已知边界，如实记录）

- **WHEN** yaml 的键写成 `"k": v` 或 `'k': v`
- **THEN** 该键取字符串色，与同段里的引号值同口径；系统 MUST NOT 把它读成属性名。原因是 vendored `mode/yaml.js` 的引号分支排在键判定之前、产出的是 `string` token（与引号值同一个 token 名），token 名层面分不开键与值——要分开须改 vendored parser 的词法，本 change 非目标。本 scenario 是上一条 requirement 的**边界说明**，不是它的失效面

#### Scenario: 其它语言的 atom 不跟着变

- **WHEN** md 围栏 ```toml 代码块里出现表头 `[[hooks]]`、布尔 `true` 与日期，或 ```json 代码块里出现对象键
- **THEN** toml 的表头 / 布尔 / 日期仍取字面量色、json 的键仍取属性名色（MUST NOT 因 yaml 的键名修正而改变）

### Requirement: 代码文件的结构解析（语言分层注册表）

code 模式（见「单内核双模式与可编辑性落地」）下的**结构信息** SHALL 由一张单一来源的**分层注册表**裁决：
「语言 → 是否有可用的结构解析器」。该表 SHALL 与既有的语言表（`src/preview/code.ts` 的 `LANGUAGES`，
键类型为 `preview/attachments.ts` 推导出的 `CodeLanguage`）同源、逐语言一一对应，MUST NOT 在消费者侧
（大纲、标识符高亮等）另写一份语言或能力清单。表的内容 SHALL 按下面两条判据裁决，两条都可逐门复核：

1. **有官方 `@lezer` 语法**（与既有依赖体系同源、随 CodeMirror 生态维护）。社区单维护者包 MUST NOT
   进入本表。
2. **该语法在普通代码上无阻断性缺陷**。`@lezer/yaml` SHALL NOT 进入本表：它在「文件以空行 + 注释行
   开头、其后是区块映射」时产出越界区间（`Document [65536, 11)`），使按位置取节点的消费者失效——这是
   实测复现的缺陷，不是推测。凡进入本表的语法都 SHALL 有实测证据支撑（探针读数与命令留档在 change
   的 evidence 目录）。

裁决结论 SHALL 至少区分三档并写进本条：**符号大纲 + 变量高亮**（javascript / typescript / python /
rust / go / c / cpp / java）、**只做大纲**（css / scss）、**不支持**（ruby / shell / toml / yaml / swift /
kotlin / lua / sql / json / html / xml）。不支持的档 SHALL 得到的处置是「没有结构可用」，MUST NOT
降级为文本级近似（正则、缩进、关键字扫描一律禁止）。

解析时机与缓存 SHALL 满足：① 结构解析 SHALL 只在**首次需要结构时**发生（每个消费者
各自定义「什么时候需要」——本 change 的消费者是「首次展开大纲」；同一份文档的解析结果在各消费者之间共用，
不重复解析），MUST NOT 在打开文件的路径上无条件解析，MUST NOT 在光标 / 滚动路径上解析；② 解析结果 SHALL
按「语言 + 文档内容」缓存复用（**缓存身份 = 文档内容**，MUST NOT 依赖文件路径、标签或编辑会话身份），
MUST NOT 在同一份内容上重复解析；③ 内容相同即命中缓存——换文件后若内容与已缓存的不同 SHALL 重新解析，
**切回内容相同的文件 SHALL 命中已有缓存、不重新解析**（外部重载与切换标签按同一口径判定）。
本条的缓存身份是 **(语言, 文档内容)**，与 code 模式是否可编辑无关：code 模式现已可编辑（见「单内核双模式与可编辑性落地」），
文档在打开期间会随键入、撤销 / 重做与外部重载而变，每次变更即产生新内容、新键，内容键口径因此逐字成立。缓存的淘汰口径
沿用实现现状：条数设上限，超出即整体清空、不做 LRU（`src/code-structure.ts`、`src/code-identifiers.ts`）。

**着色管线 MUST NOT 因本能力改变**：code 模式的着色来源 SHALL 仍是既有语言表上的 `StreamLanguage`
（`@codemirror/legacy-modes`），「Markdown 渲染保真」第 2 款的「同一段代码在围栏与整文件打开时得到同一
套 tag 与配色」SHALL 继续逐字成立。因此结构解析 MUST NOT 以占用 CM 语言位（`Language` facet）的方式
引入——同一 `EditorState` 里只有第一个 `Language` 生效；也不 MUST NOT 借语法包自带的 `styleTags` 去
改动着色。语法包在本条里**只贡献语法树本身**。

新增依赖 SHALL 限于结构解析所需的官方语法包，其清单、版本与体积 SHALL 记录在 change 的 design 与
实现 PR 里（逐包给 min / gzip 读数与许可核对结果）。性能与内存 SHALL 在实现期于**真机 / 产品端点**上
复测（大口径见 `perf-measurement`）：不在打开路径上新增全文解析是硬要求，而首次结构解析的耗时与解析
结果的常驻占用 SHALL 如实记录——不达标就写不达标，MUST NOT 用 headless 探针读数充当达标证据。

#### Scenario: 分档裁决逐语言可复核

- **WHEN** 在一份 `.py` 文件（受支持档）与一份 `.yaml` / `.lua` / `.sql` 文件（不支持档）里按 `⌘⇧O`
- **THEN** 前者列出符号条目；后者给「暂不支持大纲」的提示且不展开浮层；两侧都 MUST NOT 出现任何由文本
  匹配猜出来的条目

#### Scenario: 着色与围栏的一致性不受影响

- **WHEN** 同一段 javascript 分别在 `.js` 文件（code 模式）与 md 围栏 ```js 代码块里渲染
- **THEN** 两侧仍得到同一套 tag 与同一组色值（口径同「Markdown 渲染保真」第 2 款）；code 模式的着色来源
  仍是既有语言表上的 `StreamLanguage`，结构解析的引入 MUST NOT 改变任何 token 的取色

#### Scenario: 打开大文件不在打开路径上解析

- **WHEN** 打开一份 1MB 的代码文件（受支持语言）后不做任何操作
- **THEN** 没有发生全文结构解析（打开路径上没有该工作）；首次按 `⌘⇧O` 时才解析，且解析结果被缓存

#### Scenario: 解析结果缓存复用

- **WHEN** 在同一份文件上先按 `⌘⇧O`、关闭浮层、再按一次 `⌘⇧O`
- **THEN** 第二次不重新解析（复用缓存），条目与第一次逐条相同；切换文件后再切回，缓存按「缓存身份 =
  文档内容」的规则**命中**（内容未变，不重新解析；只有内容不同才解析）

#### Scenario: yaml 不因「有官方语法」而进入结构表

- **WHEN** 核对分层注册表里 yaml 的档位，并用最小复现（文件以空行 + 注释行开头，其后一行 `key: 1`）
  跑一次该语法的解析
- **THEN** yaml 在不支持档；复现证实该语法产出越界区间（`Document [65536, 11)`）从而使按位置取节点的
  消费者失效；MUST NOT 用「它是官方语法」为理由把它放进支持档

#### Scenario: 分层表只有一份

- **WHEN** 查阅代码模式的结构能力来源
- **THEN** 存在且只存在一份「语言 → 结构解析器 / 支持档」的表，内容与既有语言表的键一一对应；消费者
  （大纲、标识符高亮）只读它，MUST NOT 各自维护一份语言或能力清单（新增 / 删除语言时两侧同时生效）

### Requirement: 高亮呈现与生命周期

高亮 SHALL 以**装饰**（`Decoration.mark`）实现：MUST NOT 进入 `EditorState.doc`、MUST NOT 改变磁盘文件
的任何字节（ADR 0003 §3）、MUST NOT 改变字符与行高（几何稳定：装饰前后滚动高度逐像素相同）。

配色 MUST 只取既有 editorial token，MUST NOT 为本次功能新增颜色。高亮 SHALL 与同屏可能同时出现的
**原生选区**（源位置）与**文件内搜索的匹配高亮**（`.cm-searchMatch`，accent 淡底 + 当前项下划线）在计算
样式上**可区分**（三者互不相同），且 MUST NOT 复用搜索匹配的类名。

高亮的存在条件 SHALL 等于「触发判据成立」：选区清空、选区变为非标识符 / 跨节点选区、光标或点击移到
别处、切换标签或文件、文档重新装载时，高亮 SHALL 立即清除。重算 SHALL 只发生在**选区变化**、**文档变化**（code 模式可编辑，键入、撤销 / 重做与外部重载都改文档）与**文档
装载**三类事件上；MUST NOT 在每次选区变化时重走整棵树（SHALL 复用按文档缓存的
标识符索引）。

本条的高亮是**全文的**（一个变量在文件里的出现位置本身就是全文概念），与「文件内搜索只看视口」的既有
口径不同；这条差异是本条的明文口径，MUST NOT 被读成违反视口纪律。高亮 MUST NOT 产生可读文本、MUST NOT
触发 aria 播报（本次不引入任何文案）。

#### Scenario: 装饰不改文档也不改几何

- **WHEN** 双击一个多处出现的变量触发高亮，读取 `readDocument(page)` 与滚动容器 `scrollHeight`
- **THEN** 文档内容与 fixture 逐字节相同、`scrollHeight` 与触发前逐像素相同；键盘 `⌘A` 复制出的文本里
  不含任何附加内容

#### Scenario: 三层可区分

- **WHEN** 先 `⌘F` 搜索同一标识符（搜索命中在场），再双击该标识符触发高亮（选区与匹配同时在屏）
- **THEN** 原生选区、绑定匹配、搜索命中三者的计算样式互不相同（可直接比较 `getComputedStyle`）；把绑定
  匹配临时改成搜索匹配的样式表达式，该断言 MUST 变红

#### Scenario: 选区变化即清除

- **WHEN** 触发高亮后，把光标点到空白处（或按方向键移动光标、点击另一个标识符）
- **THEN** 上一次的高亮 SHALL 立即清除；点击另一个标识符时改为按新源判定（MUST NOT 残留旧装饰）

#### Scenario: 切换文件后不残留

- **WHEN** 在文件 A 里触发高亮，然后切到文件 B（再切回 A）
- **THEN** 文件 B 里 MUST NOT 出现任何来自 A 的装饰；切回 A 时装饰按当前选区重新判定（MUST NOT 复用
  上一文档的索引）

#### Scenario: 缓存复用而非重算

- **WHEN** 在同一份文件上先双击变量触发一次高亮，再清空选区、改双击另一个变量
- **THEN** 第二次 SHALL 复用已建好的标识符索引（MUST NOT 重新走整棵树）；该口径由实现期的读数或计数
  断言证明

### Requirement: 单内核双模式与可编辑性落地

编辑器 SHALL 保持单一 CM6 内核、两种模式（ADR 0002 §2）：md 模式 = 语法高亮 + live preview 装饰层；code 模式 = 仅语法高亮（纯文本形态，无装饰层）。模式切换 SHALL 经既有 Compartment 热切换完成，MUST NOT 重建 EditorView、MUST NOT 丢失文档状态。打开文件时的模式 SHALL 由扩展名注册表（`src/preview/attachments.ts` 的单一事实源）裁决，裁决规则只在「模式配置来源」一条里成文（`.md`/`.markdown` 用 md 模式，其余一切已打开的文件用 code 模式，含未收录扩展、dotfile 与 basename 无点的文件，MUST NOT 回落 `editor.mode`；只有没有文件上下文的文档才用配置 `editor.mode`），本条不重复该规则；code 模式有语言包则高亮、无则纯文本。

可编辑性 SHALL 按文件类裁决（editable-non-md-files，M130「非 md 即只读」的只读部分自此翻转，模式裁决语义保留）：md 模式恒可编辑；code 模式对注册表文本类（`fileClass` 为 `code` 或 `text`）文件**可编辑**——纯文本编辑 + 语法高亮，undo/redo、dirty、保存链路与 md 同口径；image/binary 类 MUST NOT 进入编辑器（分流与提示见 file-tree spec）。code 模式 MUST NOT 引入 live preview 装饰层。初始模式由配置 `editor.mode` 决定（既有接线保留）。

#### Scenario: 按文件类型选模式

- **WHEN** 用户在文件树点击一个 `.rs` 文件后又点击一个 `.md` 文件
- **THEN** 前者以 code 模式（仅高亮）打开，后者以 md 模式（高亮 + 装饰层）打开，切换不重建编辑器视图

#### Scenario: 非 md 文本文件可编辑打开

- **WHEN** 用户在配置 `editor.mode = md`（出厂值）下点击一个 `.php`、`.svelte`、`.txt`、未知扩展文件，或 `LICENSE`/`Makefile` 这类 basename 无点的文件
- **THEN** 该文件以可编辑 code 模式打开：视图层可编辑（`contenteditable` 在场、无 `aria-readonly` 只读态），键入/撤销生效并产生 dirty，Cmd+S 进入保存链路；无语言包时按纯文本显示原文

### Requirement: dotfile 与 JSONC 文件的可编辑性

`.gitignore`、`.gitattributes`、`.jsonc` 文件 SHALL 随注册表文件类（code 类）经
非 md 文本文件可编辑通道（change `editable-non-md-files`，M231）可编辑：编辑产生
dirty、Cmd+S、CAS 冲突恢复、崩溃备份、外部修改重载与 md 走同一保存链路。
可编辑性 SHALL 只由注册表文件类推导——本 capability MUST NOT 为这三类文件单设
可编辑开关或第二份白名单（REVIEW.md 「同一语义两处真源」条双表漂移防线）。可编辑通道已落地
（editable-non-md-files，M231 / M241），按文件类裁决（`fileClass` 为 `code` 或 `text`，见「单内核双模式与可编辑性落地」），
这三类文件是可编辑的 code 模式文件，着色不受影响。

（本 change 只把「自动保存」从保存链路的列举中删掉：自动保存整条移除后，这三类文件
与 md 的共同保存链路是 Cmd+S / CAS 冲突恢复 / 崩溃备份 / 外部修改重载。）

#### Scenario: 三类文件随可编辑通道可编辑

- **WHEN** 非 md 可编辑通道已落地，用户打开 `.gitignore`（或 `.gitattributes` /
  `.jsonc`）并编辑、保存
- **THEN** 编辑落盘成功，保存链路（Cmd+S / 冲突恢复 / 崩溃备份）与 md 同口径；
  可编辑性的来源是注册表文件类，不存在仅作用于这三类文件的独立开关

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
- **多光标（当前无适用状态；启用多光标后的换行回落）**：`allowMultipleSelections` 今天关闭（同「选区形状：线性范围与 cell 矩形」一条的说明），
  CodeMirror 把选区收成单区间，本款今天没有可触发的状态，不是现行行为的描述。将来启用多光标时，md 的普通段落 / 代码块换行回落 SHALL 按**每个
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

#### Scenario: 形似空列表项的非结构行 Enter 只平换行、不退出列表

- **WHEN** 分别在 `para\n1. `、`- a\n  1. ` 与 `> para\n> 1. `（形似空列表项、语法树判为段落的行）的行尾按 `Enter`
- **THEN** 文档分别为 `para\n1. \n`、`- a\n  1.\n  ` 与 `> para\n> 1.\n> `，光标在新行末；把 `1.` 换成 `ab` 后按同一键，结果逐字节同形
- **AND** MUST NOT 删去 marker 或退出列表；一次 `Enter` 是一次撤销步

#### Scenario: 形似列表项的非结构行 Enter 只平换行、不续出下一序号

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
