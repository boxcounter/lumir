# editor-live-preview Specification

## Purpose

定义编辑器单内核双模式（ADR 0002 §2）的落地口径：md 模式 = 高亮 + live preview 装饰层且可编辑、code 模式 = 仅高亮、可编辑（editable-non-md-files，M231 / M241 起；M130「非 md 即只读」的只读部分已翻转，按文件类型选模式的裁决语义保留）、按文件类型选模式、配置 `editor.mode` 仅作无类型线索时的默认；装饰层视口增量构建以满足打开 1MB <100ms 性能合同（ADR 0002 §6）。**编辑态口径**：md 模式下光标/选区触及的结构显露源码（callout 行、标题行、标准 Markdown 链接、frontmatter 块、公式与 mermaid widget、分隔线行），显露由选区驱动的装饰重建实现、不改文档——M1 期的只读口径已随编辑能力落地而作废。由 change `add-editor-live-preview` 归档并入（2026-09-05，实现 M19 + M20 接线；真实打开路径 perf 端点的演进义务见 perf-measurement spec），并由 `align-editor-live-preview-spec` 对齐到现状（2026-09-17，同时补记 M138 渲染保真三件套），由 change `code-outline` 归档并入（2026-09-24，实现 M197——代码文件的结构解析（语言分层注册表）与解析缓存），由 change `code-variable-highlight` 归档并入（2026-09-24，实现 M198——双击标识符高亮同一变量及其呈现与生命周期），并由 change `document-end-marker` 归档并入（2026-09-25，实现 M189——正文末尾的「到底了」结束标记：静态显示判据、与作者分隔线可区分的形态，以及「非文档性与几何稳定」两条新增 requirement），M259（2026-09-27，缺陷修复）补记显露的隐含前提：按压期间的落点判定 MUST NOT 跨布局；M297（2026-10-01，缺陷修复）把标题行纳入显露口径——`#` 定界符不再被无条件隐藏，光标触及标题行（含行首）即显露；M399（2026-10-09，缺陷修复 + Alex 裁决）新增「空行渲染不变量」——顶层空段落行恒以正常行高渲染、光标可见，推翻 M218 C1 的 0 高分隔模型，并把「空列表项 Enter 退出列表」收进「Enter 换行与自动缩进」，M529（2026-10-16，缺陷修复）为「IME 组合期不重复插入列表 marker」补第二层拦截——DOM 读回入口（inputHandler）拒收 WebKit 裸 DOM 变更形态的重复 marker（Alex 现场「2. 3.」逃逸形态，探针证据 `.local/probes/m529-probe/readings.md`），M753（2026-10-27，缺陷修复）把该层判据改为**按结果行判**——列表 marker 在 DOM 里被 live preview 的 widget 整段替换（连尾随空白），裸插入落在 widget 邻位时读回成 marker 区内插入或覆盖该区的替换，老判据「纯插入、插入点恰在内容起点」漏掉了这些形状（同形态复发，主现场仍是「2. 3.」）；M539（2026-10-16，缺陷修复 + Alex 裁决）新增「指针落点修正」——点击渲染内容末字之后（含行末档）时空标 MUST 落在隐藏尾标之后（强调范围闭合标记之后、标准链接 `](target)` 之后），修正仅限指针产生的空光标、以 M259 按压快照判渲染态。

## Requirements

### Requirement: 模式配置来源

初始编辑器模式 SHALL 来自配置 `editor.mode`（config.rs 既有字段，ts-rs 导出）；该配置 SHALL 只作用于没有文件上下文的文档（空态 / 新建 / reset）。打开文件时的模式 SHALL 由扩展名注册表唯一裁决：`.md`/`.markdown` → md 模式；其余一切已打开的文件（含未收录扩展、dotfile 与 basename 无点的文件）→ code 模式，**MUST NOT 回落 `editor.mode`**。该裁决 MUST NOT 随 `editor.mode` 的取值漂移：把配置在 `md` 与 `code` 之间切换不改变任何已打开文件的模式。

#### Scenario: 配置默认与文件类型优先

- **WHEN** `editor.mode = code` 且用户打开 `.md` 文件
- **THEN** 该文件仍以 md 模式打开（可编辑 + live preview）；配置值只对空态 / 新建文档生效

#### Scenario: 未收录扩展不回落配置默认

- **WHEN** `editor.mode = md` 且用户打开 `.log`、`.csv` 或 `.xyz` 这类未收录扩展的文件
- **THEN** 文件以 code 模式打开（可编辑；无语言包时按纯文本显示原文），MUST NOT 进入 md 模式或套用其装饰层

#### Scenario: 无扩展名文件一并不回落配置默认

- **WHEN** 用户打开 basename 无点的文件（如 `LICENSE`、`Makefile`）
- **THEN** 文件以 code 模式打开（可编辑），MUST NOT 按 `editor.mode` 进入 md 模式（M130 评审裁决的模式语义保留：非 md 不走 md 模式；editable-non-md-files 解除的只是只读）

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

### Requirement: GFM 短行表格尾部补空列与多列整块降级

md 模式 SHALL 按 [GFM spec §4.10](https://github.github.com/gfm/#tables-extension-) 处理数据行 cell 数与表头不同的 pipe table：数据行 cell 数**少于**表头列数时，系统 SHALL 在尾部补空 cell 并把整表按矩形呈现，MUST NOT 因这一行整块回退为源码。补出的空 cell SHALL 与源文件里的空格空槽、`||` 零宽空槽同形——不填占位符、不加「缺列」之类的标记，列边界 SHALL 与表头列对齐；装饰 MUST NOT 改写文档内容，`EditorState.doc` 与磁盘文件逐字节不变。数据行 cell 数**多于**表头列数时，系统 SHALL 维持整块源码降级（GFM 对多列是 excess ignored，静默丢列与「不猜测修复」冲突）；表头与分隔行列数不一致、槽位不能安全映射、范围不完整同样 MUST 整块降级。降级文案 SHALL 继续指认首个与表头列数不符的数据行的文档行号与表头列数。

#### Scenario: 短行尾部补空列

- **WHEN** 用户打开一份表头声明 6 列、其中若干数据行只有 5 格的 Markdown 文件（M137 实测的 `outline.md` 形态）
- **THEN** 该表按 6 列矩形呈现，缺列行的末格是空白 cell，各列边界与表头列对齐；屏幕上不出现表格降级提示，文档与磁盘文件逐字节不变

#### Scenario: 多列表整块降级

- **WHEN** parser 识别的 Table 中有数据行 cell 数多于表头列数
- **THEN** 该表整块显示可读源码，并给出指认出错行文档行号与表头列数的降级文案；系统 MUST NOT 静默丢弃多余 cell，也 MUST NOT 只丢多出的列后照常渲染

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

### Requirement: Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）

md 模式 SHALL 在基础装饰之外渲染下列三类结构（M138 落地），三者均 MUST NOT 改写文档内容（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3 铁律）：

1. **分隔线**：`---` / `***` / `___` 主题行 SHALL 渲染为一条横线（replace widget，读屏名「分隔线」），渲染态 MUST NOT 露出源码标记。**文档首部 frontmatter 块内的 `---` 定界符 MUST NOT 被当作分隔线**（frontmatter 判定复用既有唯一实现，toc 与装饰层不得各写一份）。横线的宽度 SHALL 取阅读栏宽，本体 SHALL 不参与行高计算；光标或选区触及该行时 SHALL 显露源码（否则作者既看不到光标也看不到刚敲入的字符）。
2. **围栏代码块着色**：带 info string 且语言在收录表内的围栏代码块 SHALL 按该语言着色，token 色值 MUST 取自 design tokens 的语法高亮 token（`--tk-k` keyword / `--tk-s` string / `--tk-n` number / `--tk-c` comment，三主题各一份值；MUST NOT 在 token 层之外引入字面色值，MUST NOT 再借用 callout 色或正文层级色充当高亮色）；同一段代码经围栏渲染与整文件（code 模式）打开时 SHALL 得到同一套 tag 与配色，MUST NOT 出现两侧漂移。**该一致性 SHALL 由两侧共用同一张语言表（`src/preview/code.ts` 的 `LANGUAGES`）保证，MUST NOT 由两侧各自维护一份语言或配色表。** 语言相关的键名口径按各自 capability 条目处置：json 见「JSON 键名与值分色」，yaml 见「YAML 代码块的键名配色」。info string 缺失、语言不在收录表内时 SHALL 保持纯文本（源码逐字保留，MUST NOT 用近似 parser 冒充着色）。块级 mermaid 走自身的 widget 渲染路径，不适用本条。围栏代码块的分隔行与源码 SHALL 保持可选中的原文，装饰 MUST NOT 吞掉字符。着色 SHALL 受单一代码块长度上限约束（超过即回落纯文本，MUST NOT 因语言不同而放宽）。**已知例外（如实记录，缺陷在案）**：toml 的表头 `[x]` 与 `true` / `false`、日期共用 legacy mode 的同一个 `atom` token（`@codemirror/legacy-modes` 的 `mode/toml.js:44,57,59`），tokenTable 按 token 名映射、分不开三者，因此表头取的是字面量色（与数字、布尔同色）——两侧口径一致（不构成漂移），修它需要改 vendored mode 的词法，本 capability 记为接受现状，记 `docs/backlog.md`。
3. **引用内列表**：引用块（含嵌套引用 `> >`）内的有序 / 无序 / 任务列表 SHALL 与正文里的列表走同一套标记装饰与正文对齐——行首连续的 `>` 与紧随空格、以及列表标记 SHALL 在渲染态被隐藏；callout 内的列表与普通引用内的列表同一口径（callout 本就是 blockquote）。嵌套层级与任务状态 SHALL 保留；源码里的列表编号 MUST NOT 被改写，显示编号 SHALL 按「有序列表显示编号遵循 CommonMark」requirement 由各有序组自己的首项源码数字起算（不是复合多级编号）。

   **容器平移不变量**（change fix-quote-list-indent-dec08；容器链、列表项内的容器与容器内 lazy 行由 change fix-quote-nesting-layout-dec08 补入）：引用（`>`）、callout（`> [!type]`）与列表项是**容器**，可任意嵌套；一行所在的容器由外到内构成**容器链**（如「列表项 > 引用 > callout」）。每个容器的内容区 SHALL 按顶层文档的同一套横向几何排版，再整体平移到该容器的**内容左缘**：引用 / callout 的内容左缘 = 它的竖线左缘 + 竖线宽 + 该类容器内距；列表项的内容左缘 = 项正文列（与该项 marker 行正文首字符 x、以及缩进恰为项内容列的真续行首字符 x 相同）；引用 / callout 的竖线左缘 = 包住它的上一层容器的内容左缘（链的最外层即正文左缘）。在任意容器链内的段落行、列表行（无序 / 有序 / 多位编号 / 嵌套 / 任务项的项首行与真续行）与 lazy continuation 行上，逐项 SHALL 成立：(a) `marker 盒左缘 − 链内容左缘` == 顶层同项的 `marker 盒左缘 − 顶层内容左缘`；(b) `正文首字符 x − marker 盒左缘` 与顶层同项相等（悬挂宽度不随容器变）；(c) 软折行的续行左缘 == 本项正文首字符 x；(d) 引用 / callout 内段落首字符 x == 它的竖线左缘 + 竖线宽 + 容器内距；(e) 链里每一层引用 / callout SHALL 画且只画一条竖线，第 i 层竖线的左缘落在第 i−1 层的内容左缘上——嵌套引用 `> >` 是两条竖线、两份内距，MUST NOT 共用一条竖线一份内距；(f) 容器里的 lazy continuation 行（容器前缀——每层 `>` 加一列分隔符（tab 口径见下）——之后没有缩进，语法树把它解析进列表项段落，如 `> - a` 下一行 `> b`）SHALL 落在该容器的内容左缘，与顶层无缩进 lazy 行（`docs/specs/lists.md` L1 的 X(0) = 0）平移进容器同位（MUST NOT 落在列表正文列）；(g) 引用 / callout 是列表嵌套的边界：引用里的列表从深度 1 起算（marker glyph、字号档、内容列都按顶层列表），即使该引用本身嵌在列表项里；(h) 引用 / callout 起于列表项的**项首行**（`- > 引文`、`1. > 引文`、`- > [!tip] 标题`）时，该项 marker SHALL 留在兄弟项的 marker 列（MUST NOT 被推进竖线之后），竖线落在项正文列，首行正文与 callout 类型标签落在该容器的内容左缘、与后续行对齐；(i) 最内层引用段落的 lazy 续行（省掉最内层 `>`，或连外层前缀与项缩进一起省掉，如 `- a` / `  > b` / `  c`）SHALL 落在该引用的内容左缘；该行若带非语法行首空白，空白的可见口径与正文首字符 x 按「引用与 callout 容器链里的行首空白可见与列带几何」requirement（无空白，或空白恰好补齐外层列表项的正文起点列时，正文首字符仍落在内容左缘）。(j) 容器里的围栏代码块、表格与块级公式 SHALL 以该容器的内容左缘为块左缘——块的 wrapper / widget（`.cm-lp-codeblock-scroll` / `.cm-lp-table` / `.cm-lp-math-block`）SHALL 随容器整体平移，MUST NOT 停在文档内容列（缺陷形态：块左缘 == 顶层左缘，比容器内容左缘少一份「竖线 + 内距」之和）；只在列表项里的块（链里没有引用）同样 SHALL 以项正文列为块左缘；链里每一层的竖线 SHALL 沿块的行连续画出，与同一容器段落行上的竖线同 x、同色，选区跨过块时 MUST 与段落行的竖线一样可见；块盒右缘 MUST NOT 越过阅读栏，代码块 / 表格的横向滚动 SHALL 发生在块内（可用宽度随容器内距收窄），MUST NOT 变成整窗横滚；块内源码 MUST NOT 带容器前缀——代码行在渲染态隐藏每行的容器前缀（光标驻留该行时与 `>` 同口径显露），块级公式交给公式渲染的源码 SHALL 先逐行剥掉容器前缀（`> x = y` MUST NOT 渲染出 `>` 运算符），剥离口径与本条的容器链判定是同一份（每层 `>` 加一列分隔符、列表项缩进到项内容列）。列表项内的容器行，其每个 `>` 之前的源码缩进、以及段落 lazy 续行前缀之后的空白是非语法字符（change show-quote-leading-whitespace-dec13），SHALL 始终作为可编辑文本可见，MUST NOT 被 replace 装饰隐藏；它们的列宽与落点、以及只有每层 `>` 与其后一列分隔符可在渲染态隐藏的口径，见「引用与 callout 容器链里的行首空白可见与列带几何」requirement。判 lazy 时 `>` 之后的 tab 按 CommonMark §2.2 展开到 4 列制表位，其中 1 列是分隔符、其余列算缩进（`> - a` 下一行 `>\tb` 是真续行）。竖线宽、每类容器内距与 callout 各族的色条 / 底色 SHALL 各只有一处写值，最内层行盒与外层竖线 MUST 读同一份值；列表行的内容列 MUST NOT 覆盖掉容器内距（缺陷形态：容器内 marker 贴着竖线、与顶层 marker 同 x）。外层竖线取与最内层相同的颜色还是减淡一档属观感参数，不在本条判据内（本条钉条数与位置）；但容器链相同的各行上，同一层竖线 MUST 同色，项首行与其后续行 MUST 同色——普通引用竖线的颜色只按「是否为本行容器链的最内层」取，MUST NOT 因本行是项首行（竖线画在行盒边框还是另一层）而变；同一层在不同容器链的行上（如 `> 甲` 下接 `> > 乙` 的第 1 层）可因最内层与否而取不同颜色。不变量在每个字号档都成立：容器内距是固定像素值、不随字号变，marker 单位随档缩放，平移关系不变。本条 MUST NOT 改写文档字节；单层、且不在列表项里的引用 / callout 的竖线、内距值与配色 MUST 与修订前逐值相同。

   **已知边界（不在本条判据内，如实记录）**：其一，容器里的非段落块（围栏 / 缩进代码块、表格、块级公式）的行仍按 (j) 隐藏每行的项缩进、光标驻留时显露（每层的 `>` 与分隔符恒隐藏，见「引用前缀 `>` 与 callout 内容行的显露口径」），不适用「引用与 callout 容器链里的行首空白可见与列带几何」requirement；与列表项里的非段落块同属后续 change（`docs/specs/lists.md` 已知边界「列表项里的非段落块」）。其二，判据覆盖容器内的段落行、列表行、lazy 行与块级结构（围栏代码块、表格、块级公式）；容器里的 mermaid 图的横向几何不在本条判据内。其三，callout 起于列表项首行时，这一行保持列表行的字号（callout 正文的小一档字号不施加在 marker 行上）。其四，callout 套 callout 时内层底色直接画在正文面上、不与外层底色叠合（浅色主题下两层 tint 都是实色，观感与叠合一致；暗色主题的半透明 tint 不叠合），属观感取舍，不在判据内。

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
- **THEN** 引用 / callout 的竖线左缘落在 `outer` / `item` 的项正文列上（与该项真续行首字符 x 相差不超过 1.5px），`>` 之前的两个空格在渲染态可见、画在竖线左侧并恰好填满到项正文列，引用段落首字符 x = 竖线左缘 + 竖线宽 + 内距；`inner` 的 marker 与引用段落首字符同 x，glyph 与悬挂宽度同顶层第 1 层列表；文档内容逐字节不变

#### Scenario: 容器内的 lazy continuation 行落在容器内容左缘

- **WHEN** 打开含 `> - item` 下接 `> lazy`（以及嵌套引用、callout、列表项内引用里的同形两行）的 Markdown
- **THEN** `lazy` 行首字符 x 等于同一容器内段落首字符 x（偏差不超过 0.5px），MUST NOT 落在 `item` 的正文列；`> - item` 下接 `>   cont`（前缀后带缩进）的行仍按真续行落在正文列；顶层 `- item` 下接 `lazy` 的渲染与修订前逐值相同

#### Scenario: 引用起于列表项首行时 marker 留在 marker 列

- **WHEN** 打开含 `- 兄弟项`、`- > 首行引文`、`  > 第二行`，以及 `1. > 有序项引文`、`- > [!tip] 标题` 的 Markdown
- **THEN** 每个起引用的项的 marker 与兄弟项 marker 同 x（偏差不超过 0.5px），竖线落在项正文列，首行正文（或 callout 类型标签）与下一行引用正文同 x（偏差不超过 1px）；文档内容逐字节不变

#### Scenario: 列表项内引用的缩进随光标显露

- **WHEN** 光标或选区落在 `- outer` 下的 `  > 引文` 行上，随后离开；再把光标放在该行行首缩进的第 2 列键入一个字符
- **THEN** 随光标显露的只有 `>` 与其后空格：驻留时显示二者原文，离开后二者隐藏；行首两个空格在两种状态下都可见（change show-quote-leading-whitespace-dec13 起不再随光标出现 / 消失），它们的列边界与竖线的 x 在两种状态下相差不超过 0.5px；键入后文档只在该位置多出所键入的字符

#### Scenario: 容器内块级结构左缘落在容器内容左缘

- **WHEN** 打开一份同时含顶层与引用 / 嵌套引用 / callout / 列表项内引用 / 无序 / 有序 / 嵌套列表项的 Markdown，各容器（含任意容器链）内放一段落与围栏代码块、表格、块级公式各一个，再让选区跨过全文
- **THEN** 每个容器里每个块级结构的块左缘与同一容器内段落首字符 x 相差不超过 1px；块旁的竖线与该容器段落行上的竖线条数、x（偏差不超过 1.5px）与颜色都相同；块盒右缘不越过段落行盒右缘，超长代码行在块内横滚、编辑区不出现整窗横滚；代码行首字符是代码本身，公式渲染源码不含 `>` 与项缩进；选中态下块旁竖线仍与段落行同色；把编辑器字号提高一档后以上关系仍成立；文档内容逐字节不变

#### Scenario: 容器里的块源码随光标显露

- **WHEN** 光标落在 `- outer` 下 `  > ` 引用里的代码行上，随后离开；再把选区放进同一引用里的块级公式
- **THEN** 驻留时代码行显示 `  > ` 容器前缀，离开后隐藏；选区进入公式时公式退回源码行，源码行照旧带容器竖线、与引用段落行的行盒左缘相同；离开后公式恢复渲染；文档内容逐字节不变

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

### Requirement: 折行口径与配置来源

`~/.config/lumir/config.json` 的 `[editor]` 表 SHALL 支持三个**折行**布尔项，键名与 Rust 字段名逐字一致
（沿用 `EditorConfig` 无 `serde(rename)` 的既有口径，`src-tauri/src/config.rs`）：

- `editor.line_wrap`：**md 模式**的正文行折行，`true`（默认）/ `false`。`true` 时正文行在阅读栏内折行，
  `false` 时长行不折、由编辑区横向平移呈现。
- `editor.code_block_wrap`：代码块折行，`false`（默认）/ `true`。作用对象只有 md live preview 里的
  围栏与缩进代码块（代码块**不是 widget**，是行装饰：`src/preview/livePreview.ts`）。
- `editor.code_mode_line_wrap`（本 change 新增）：**code 模式**的正文行折行，`false`（默认）/ `true`。

`[editor]` 表的第四个布尔键 `editor.auto_indent`（Enter 自动缩进）不在本 requirement 的作用面内，
它的口径见「Enter 换行与自动缩进」；本 requirement 只管折行三键，MUST NOT 被读成「`[editor]` 表
只有三个布尔键」。

**出厂口径是分叉的**：`line_wrap` 默认 `true`、`code_mode_line_wrap` 默认 `false`——同一份出厂配置下
md 折行、code 不折行。`code_mode_line_wrap` MUST NOT 跟随 `line_wrap`：键缺席 = 上列的出厂 `false`，
显式写 `true` 才把 code 模式也折起来。跟随口径被明确否决——它会让缺省值随用户改 `line_wrap` 漂移，
出厂分叉随之失效。两键的作用面互不重叠（各管各的模式），MUST NOT 互相改写。

三个折行项（连同 `editor.auto_indent`）SHALL 与既有 `editor.mode` 走同一条装配链——各类型
`impl Default`（`src-tauri/src/config.rs` 的 `impl Default for EditorConfig`）、宽容解析镜像上的
`#[serde(default)]`、`validate()` 逐字段回落到默认——MUST NOT 为它们另开一条装载路径。取值不合法时
MUST 走既有 config warning 语义、不得导致启动失败（ADR 0002 §5）：warning 出口沿用现状（console +
诊断日志的 `config_warning` 事件，`src/main.ts`），本 change MUST NOT 新增 UI 面。

**已知边界（如实记录）**：类型不符（如 `"line_wrap": "yes"` 或 `"code_mode_line_wrap": "yes"`）会在
解析期让整份宽容结构失败、走整文件回落（全部默认 + warning），与 `editor.mode` 给错类型时同路。
本 change MUST NOT 引入「逐字段类型容忍」——那是解析模型的变更，不应附带在新增字段里；实现 SHALL 用
单测把这条边界逐键钉住，MUST NOT 把它读成「配置项没问题」。

装载时点 SHALL 与现状一致：只在启动装载（`src/main.ts` 是全仓唯一的 `config_get` 消费点，无 watcher、
无第二次读取），改配置需重启；运行期的口径变更由「折行开关的瞬态口径」承担。配置格式随现状
（config.rs 的「JSON 而非 TOML」选型），本 change 不做格式迁移。新增字段 SHALL 经 ts-rs 导出到
`src/bindings/` 并受 bindings 漂移门禁约束（`scripts/gate.sh`）。

折行三个配置项是**输入面**：应用 MUST NOT 因运行期的折行翻转回写 `config.json`，MUST NOT 做 per-file 的
折行状态持久化（对比 Emacs：`toggle-truncate-lines` 只做 buffer-local 翻转、不落盘
[Line Truncation](https://www.gnu.org/software/emacs/manual/html_node/emacs/Line-Truncation.html)）。

#### Scenario: 缺字段时取默认

- **WHEN** `config.json` 的 `[editor]` 表里没有这三个折行字段（旧配置原样启动）
- **THEN** md 模式的正文行折行、md 的代码块不折行、code 模式的正文行不折行
  （`line_wrap = true`、`code_block_wrap = false`、`code_mode_line_wrap = false`）；不产生任何 config warning
- **AND** 键缺席时取到的就是**出厂分叉**（md 折 / code 不折）——本 change 的出厂口径即上列三项默认值，
  不需要用户配置任何东西

#### Scenario: code 模式缺字段时不跟随 line_wrap

- **WHEN** 配置 `{"editor": {"line_wrap": true}}`（显式打开 md 折行）后打开一个非 md 文件，其某行长于栏宽
- **THEN** 该行**不折行**——code 模式读的是 `code_mode_line_wrap`（缺席即出厂 `false`），
  `line_wrap` 的取值对它无可观测效果

#### Scenario: 显式关闭文件级折行

- **WHEN** 配置 `{"editor": {"line_wrap": false}}` 后启动，打开一份含超长正文行的 Markdown
- **THEN** 该行不折行；光标可移到行尾，超宽部分可在编辑区（`.cm-scroller`）横向到达，MUST NOT 被
  裁掉且无法到达；文档内容逐字节不变

#### Scenario: 代码块折行可显式打开

- **WHEN** 配置 `{"editor": {"code_block_wrap": true}}` 后启动，打开一份含超长代码行的 Markdown
- **THEN** 代码块的长行在阅读栏内折行（与 M138 以来的现状一致），MUST NOT 出现块内横向滚动容器

#### Scenario: 显式打开 code 模式折行

- **WHEN** 配置 `{"editor": {"code_mode_line_wrap": true}}` 后打开一个非 md 文件，其某行长于栏宽
- **THEN** 该行在阅读栏内折行；md 文档的呈现不受影响（`line_wrap` / `code_block_wrap` 各按自己的值生效）

#### Scenario: 类型不符走整文件回落

- **WHEN** 配置 `{"editor": {"code_mode_line_wrap": "yes", "mode": "md"}, "keys": {"Cmd-s": null}}` 后启动
- **THEN** 产生 warning（console 与诊断日志的 `config_warning` 事件），整份配置按默认解释（这是本
  requirement 如实记录的既有边界，与 `editor.mode` 给错类型同路）；应用照常启动、可编辑
- **AND** 该边界 SHALL 由单测钉住（断言此时 `code_mode_line_wrap`、`mode` 与同文件里的合法字段**一起**
  回到默认，MUST NOT 出现「部分字段按配置、部分按默认」的混合态）

### Requirement: 折行渲染与代码块横滚容器

折行的判定 SHALL 是「一元素一条规则」：代码块行（围栏 / 缩进代码块）由 `editor.code_block_wrap` 裁决，
**正文行由该模式自己的折行键**裁决——md 模式的正文行由 `editor.line_wrap`、code 模式的正文行由
`editor.code_mode_line_wrap`（本 change 新增的分叉）；任一轴 MUST NOT 改写另一轴。两个模式各自的生效路径
SHALL 为：

| 模式 | 正文行 | 代码块层 |
|---|---|---|
| md | `editor.line_wrap`：`true`（默认）栏内折行；`false` 不折、编辑区横向平移 | `editor.code_block_wrap`：`false`（默认）不折、块级横滚容器；`true` 栏内折行 |
| code | `editor.code_mode_line_wrap`：`false`（默认）不折、编辑区横向平移；`true` 栏内折行 | 无作用对象：非 md 没有围栏渲染，MUST NOT 装内容级 class、MUST NOT 产生容器 |

md 模式内部的两轴四组合（既有口径，本 change 不改）：

| `editor.line_wrap` | `editor.code_block_wrap` | md 正文行 | md 代码块 |
|---|---|---|---|
| `true` | `false` | 栏内折行 | 不折行，块内横向滚动 |
| `true` | `true` | 栏内折行 | 栏内折行 |
| `false` | `false` | 不折行，编辑区横向平移 | 不折行，块内横向滚动 |
| `false` | `true` | 不折行，编辑区横向平移 | 栏内折行 |

任一模式的文件级口径为「不折行」时，编辑区 MUST NOT 折行（`.cm-content` 落回 `white-space: pre`），超长行
SHALL 由 `.cm-scroller` 的横向滚动到达——「Horizontal scrolling automatically causes line
truncation」是本条的对齐口径（[Line Truncation](https://www.gnu.org/software/emacs/manual/html_node/emacs/Line-Truncation.html)），
MUST NOT 使用会让内容不可达的方案（如 `overflow: hidden` 式的静默裁切）。**「不折行」的两个模式走的是同一条
呈现路径**（同一份 `.cm-content` 口径与同一个 `.cm-scroller`）：本 change MUST NOT 为 code 模式另造一套横向
平移机制。

代码块口径为「不折行」时，块内每行 SHALL 不折行（行级 `white-space` 压回 `pre`、`overflow-wrap`
回到 `normal`），且该块 SHALL 由一个**块级横滚容器**承载，使超长行在容器内横向滚动。容器 SHALL：

- 复用 CM6 的 `BlockWrapper` 机制（与表格容器同一机制，`src/preview/livePreview.ts`）；
  MUST NOT 把代码块替换为 replace widget——源码 SHALL 保持可选中的原文、md 模式下仍可编辑；
- 可聚焦（`tabindex=0`）并带 `region` 角色与读屏可读的名字（与表格容器既有形态一致）；
- 与表格滚动容器**共用同一「块级横滚容器」判据**，使既有五条 widget 滚动键（`←` `→` `Home` `End`
  `Escape`）对代码块同样生效；判据的 class 单一来源 SHALL 在 `src/keys.ts`。MUST NOT 为实现横滚另加一条
  `keydown` 路径（键位通路仍只有统一键位表一条）；
- 提供代码块底板：横向滚到右侧时 MUST NOT 露出无底色的空白（底色仍取自既有 token）；
- MUST NOT 引入额外的纵向内外边距：翻转开关带来的几何变化 SHALL 只来自折行本身。任何必要的间距
  SHALL 用 padding 表达、MUST NOT 用 margin（CM 按 border-box 量行高，margin 对高度图不可见）；表格容器的
  `padding-block` MUST NOT 被照抄（它会把代码块下方所有行推走）。

两项口径 SHALL 遵守本 spec 的视口增量纪律（「live preview 装饰层」requirement）：块发现与装饰构建
MUST NOT 因本 change 变成全文档扫描。任何一项 MUST NOT 改写文档（`EditorState.doc` 与磁盘文件逐字节
不变，ADR 0003 §3）。

既有例外原样保留：表格 cell 有自己的 `white-space: pre-wrap`、块级公式与 mermaid 走自身 widget 渲染
路径、表格容器自己的 `overflow-x: auto`——三者 MUST NOT 被本 change 改变。

#### Scenario: 默认口径下代码块不折行且块内可滚

- **WHEN** 默认配置下打开一份含超长代码行（长度超过阅读栏宽）的 Markdown
- **THEN** 该代码行不折行（不产生第二个视觉行），代码块在自己的容器内横向滚动；同一文档里的超长
  正文行仍照常折行（一元素一条规则）

#### Scenario: 文件级不折行 + 代码块折行

- **WHEN** 配置 `{"editor": {"line_wrap": false, "code_block_wrap": true}}` 后打开同一份文档
- **THEN** 代码块的长行在阅读栏内折行（无块内滚动容器），而正文的超长行不折行、由编辑区横向平移
  呈现——两级配置各自作用于各自的对象，互不改写

#### Scenario: 代码块容器的键盘可达性

- **WHEN** 默认配置下打开含超长代码行的 Markdown，把光标放进该代码块、按 `⌃⌥S`
  （`editor.focus-block-scroll`，M474）把焦点交给代码块横滚容器，依次按 `→`、`End`、`Home`、`Escape`
- **THEN** 容器横向滚动、滚到最右、回到最左，`Escape` 把焦点交还编辑器内容区（行为与表格滚动
  容器一致）；全程文档内容逐字节不变、编辑器光标位置不变

#### Scenario: 横滚到右端不露白底

- **WHEN** 把代码块容器横向滚到最右端，读该区域的计算背景色
- **THEN** 代码块底板覆盖整块可见区域（与未滚动时同一色值），MUST NOT 出现无底色的空白条

#### Scenario: 容器不改变代码块的纵向节奏与文档内容

- **WHEN** 打开一份代码行都不超栏宽的 Markdown（默认配置），与 `code_block_wrap = true` 下同一份
  文档对照
- **THEN** 代码块的纵向占位与文字位置一致（容器不引入额外垂直位移）；两种配置下文档内容逐字节
  相同、dirty 状态不变

#### Scenario: 只读 code 模式的正文行走文件级口径

> scenario 名沿用改动前的写法（「文件级口径」在 M180 时代指 `editor.line_wrap`）：本 change 起 code 模式
> 的正文行改由 `editor.code_mode_line_wrap` 裁决，名字保留是为了让归档对账逐条可追，**语义以本条正文为准**。

- **WHEN** 默认配置下打开一个非 md 文件（code 模式），其某行长于栏宽
- **THEN** 该行不折行（`code_mode_line_wrap` 出厂 `false`），超宽部分由编辑区（`.cm-scroller`）横向
  滚动到达、MUST NOT 被裁掉且无法到达；`editor.code_block_wrap` 对 code 模式没有作用对象，MUST NOT
  产生容器、MUST NOT 报错或提示
- **AND** 在同一份配置下打开一份 Markdown 时，其超长正文行仍照常折行（分叉的两半同框可判）
- **AND** 显式写 `{"editor": {"code_mode_line_wrap": true}}` 时该行改为在阅读栏内折行（覆盖键生效）

### Requirement: 折行开关的瞬态口径

折行的运行期翻转 SHALL 由两条命令承担，命令的 id、作用域、默认不绑键与面板口径见 `keymap-commands`
的「折行开关命令」requirement；本 requirement 只定**状态语义**。

`view.toggle-line-wrap` 翻的是**前台会话模式对应的那一个正文行轴**（本 change 明确的口径）：
前台是 md 会话时翻 `line_wrap`、前台是 code 会话时翻 `code_mode_line_wrap`。理由：code 模式的正文行已
只读 `code_mode_line_wrap`，若该命令恒翻 `line_wrap`，它在 code 模式下按下去将没有任何可见效果——
与 `keymap-commands` 的「配置绑定后真的能触发」正面冲突（该 scenario 要求「折行呈现立即变化、不是
无反应」）。`view.toggle-code-block-wrap` 的作用面不变（md 的围栏 / 缩进代码块），对 code 模式无可观测
效果。两条命令的 id、作用域（`global`）、默认不绑键状态 MUST NOT 因本 change 改变。

折行口径的**运行期真源是应用运行期的一组值**（D1 裁决，2026-09-18；本 change 起是三个轴）：两条命令的
翻转 SHALL 作用于**全部会话**，翻转后所有标签页（含当时不在前台的）SHALL 立即呈现同一口径，MUST NOT
出现「前台变了、后台标签页还是旧口径」的错位。三个轴各自独立：翻转 code 模式的轴 MUST NOT 改写 md
模式的两个轴（反之亦然）——分叉在运行期同样成立，命令只改「你眼前那个折行」。翻转 SHALL 立即生效，
且 MUST NOT 改写文档（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3）、MUST NOT 进撤销栈、
MUST NOT 改变 dirty、MUST NOT 落盘（`config.json` 的内容与 mtime 在翻转前后逐字节不变）、MUST NOT
做 per-file 持久化。

粒度上本 change 与既有口径一致（M180 的 D1，自 Emacs 的对应物 `toggle-truncate-lines` 有意偏离：
后者只把 `truncate-lines` 在**当前 buffer** 内变成局部值
[Line Truncation](https://www.gnu.org/software/emacs/manual/html_node/emacs/Line-Truncation.html)）：
翻转是应用运行期的显示口径。由此两条推论 SHALL 成立：一，切标签页 SHALL NOT 改变折行口径；二，新标签页
SHALL 取**当前应用态**而不是配置默认——配置项给的是启动时的起点，命令给的是运行期口径，重载/新建会话
都不得退回配置值。重启后 SHALL 回到配置值（运行期值不持久化）。

本版 MUST NOT 为翻转提供 toast 播报或常驻指示（无 mode line）：翻转的可见结果即反馈。**已知观测
缺口（如实记录）**：当文档里没有超长行 / 没有代码块时，翻转没有可见效果，用户与 agent 都无法从界面上
读出当前状态。这是本版的自觉取舍（理由与替代落点见既有 change 的非目标）；若 dogfood 后确认为真实
痛点，按手感证据另提 change。

#### Scenario: 翻转立即生效、全体标签页一致且不落盘

- **WHEN** 通过 `[keys]` 绑定的键触发折行翻转（前台标签页有超长行与超长代码行，另有至少一个后台
  标签页打开着同类文档），随后比对 `config.json` 的内容与 mtime，并读文档内容与 dirty 状态
- **THEN** 折行口径立即变化（正文行与代码块按各自口径重新呈现）；切到那个后台标签页看到的同样是
  新口径；`config.json` 逐字节不变、mtime 不变；文档内容逐字节不变、dirty 不变、撤销栈不含本次
  翻转带来的条目

#### Scenario: code 模式下翻转的是 code 模式的轴

- **WHEN** 前台是 code 会话（非 md 文件，某行长于栏宽），通过 `[keys]` 触发 `view.toggle-line-wrap`
- **THEN** 该长行立即变为折行（再按一次回到不折行）——命令在 code 模式下 MUST NOT 是「按了没反应」；
- **AND** 切到任一 md 会话，其正文行的折行口径 MUST NOT 因这次翻转改变（三轴独立：翻 code 那一轴
  不改写 md 的两个轴）

#### Scenario: 切标签页不改变折行口径

- **WHEN** 触发翻转（与配置默认相反），切到另一个标签页观察，再切回
- **THEN** 两次观察都是**翻转后**的口径——折行是应用运行期的显示口径，MUST NOT 随标签页切换退回
  配置值，也 MUST NOT 出现「某个标签页还停在旧口径」的第三种状态

#### Scenario: 新标签页取当前应用态

- **WHEN** 用与配置默认相反的配置启动，触发折行翻转，随后新建 / 打开另一个标签页
- **THEN** 新标签页按**当前应用态**呈现（而不是回到配置默认）；重启应用后所有标签页回到配置值

#### Scenario: 重启回到配置值

- **WHEN** 翻转后退出应用、重新启动，打开同一份文档
- **THEN** 呈现与配置一致（翻转是瞬态的，不持久化）；`config.json` 的内容与翻转前逐字节相同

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

### Requirement: 双击标识符高亮同一变量

在code 模式（见「单内核双模式与可编辑性落地」）下，双击一个标识符后，系统 SHALL 高亮该标识符在**当前文件**
里语法上属于**同一变量**的全部出现位置。判据 SHALL 全部落在结构解析树（见「代码文件的结构解析（语言
分层注册表）」）上，MUST NOT 使用正则、子串 / 全词匹配、或任何以选区文本为判据的文本匹配。

**触发判据 SHALL 是**：选区非空、单区间，且**完整包含于**选区起点处**最内层的一个「变量类位置」的
标识符节点之内**（`node.from ≤ sel.from && sel.to ≤ node.to`）；否则 MUST NOT 高亮。由此：

- **判据不依赖选区的完整性**：选区只覆盖标识符的一部分（例如 `$price` 在 `wordChars` 不含 `$` 的语言里
  只选中 `price`）时 SHALL 仍算命中，因为它是**包含于**节点，而不是等于节点。
- **匹配用的名字 SHALL 取节点原文，MUST NOT 取选区文本**：否则 `$price` 会退化成匹配 `price`（子串
  匹配）。
- 选区跨多个节点（拖选、含运算符的选区）时 MUST NOT 高亮。

**「同一变量」SHALL 由三层判据共同决定，任一层拿不到证据即 MUST NOT 点亮该候选**：

1. **位置类别**：源与候选都 MUST 落在「变量类位置」。变量类位置 SHALL 按语言逐一定义（节点名 + 父链，
   实现依据是 change 的 evidence 里逐语言的父链实测），至少覆盖：局部变量、函数 / 方法参数、模块 / 顶层
   变量与常量、`for` 一类绑定目标。**MUST NOT 收录为变量类**：成员 / 属性 / 字段名、类与方法 / 函数名、
   类型名、对象键、导入名。
2. **名字**：候选节点原文与源节点原文逐字节相同；MUST NOT 做大小写折叠或词法归一。
3. **可见域**：候选 MUST NOT 被更内层的同名声明隔开，且方向 MUST 合理——源所在声明容器是候选所在容器的
   祖先（或同容器、或候选在源的祖先链上），分属两个互不包含的容器（两个函数各自一个同名局部变量）
   MUST NOT 互相点亮。

**保守方向 SHALL 写死在实现口径里**：位置类别判不出来时 SHALL 按「可能是声明位」处理（少亮），源位置
判不出来时 SHALL 按「不是变量类」处理（不亮）——两个方向的落点都是「宁可漏、不可错」。

本能力 SHALL 只在分层注册表里「符号大纲 + 变量高亮」档的语言上生效（javascript / typescript / python /
rust / go / c / cpp / java）。其余语言（含 yaml、shell、sql、ruby、swift、kotlin、lua、json、html、xml）
双击后 MUST NOT 高亮，且 MUST NOT 给任何提示或 toast（这不是错误态）；MUST NOT 退回字符匹配。

**已知边界 SHALL 如实记录（MUST NOT 被读成已支持）**：变量提升与块作用域差异、闭包捕获时点、`global` /
`nonlocal` 一类显式跨层声明、动态名字（`eval` / `getattr` / 宏 / 反射）、跨文件（`import` 的来源）、
类型与重载——这些都需要语言语义，本能力不处理。因此本条 MUST NOT 被表述为「引用查找」或「精确的同
binding」：它是**语法位置 + 名字 + 容器链**的近似。

本能力 MUST NOT 改变选区、MUST NOT 抢焦点、MUST NOT 阻止鼠标默认行为；MUST NOT 新增键位、命令或配置项
（触发就是既有的原生双击）。

#### Scenario: 同一变量的多处出现被点亮

- **WHEN** 打开一份只读 `.py` 文件，内容含顶层 `LIMIT = 42`、函数体内的 `return LIMIT`（函数内无同名
  局部变量），双击任意一处 `LIMIT`
- **THEN** 两处 `LIMIT` 都被高亮（装饰出现），选区不变、文档内容逐字节不变

#### Scenario: 字符串与注释里的同名文本不点亮

- **WHEN** 文档里同名的文本同时出现在变量声明、字符串字面量（`"LIMIT"`）与注释（`// LIMIT`）里，双击
  变量声明
- **THEN** 只有变量与引用位置被高亮；字符串内部与注释内部的同名文本 MUST NOT 出现任何装饰

#### Scenario: 同名但不同类别不点亮

- **WHEN** 双击 `obj.count` 里的 `count`（成员名），或双击类名 / 方法名 / 类型名
- **THEN** 不发生高亮（这些位置不在变量类）；把实现放宽到「所有标识符类节点」时该断言 MUST 变红
  （反向验证口径见 change 的 design）

#### Scenario: 被更内层同名声明遮蔽时不点亮

- **WHEN** 顶层 `const LIMIT = 42` 与某函数体内的 `const LIMIT = 3`、两者各自的引用都在同一份 `.js` 文件里，
  双击顶层那条 `LIMIT`
- **THEN** 该函数体内的 `LIMIT` MUST NOT 被点亮（被更内层的同名声明隔开）；顶层那条与其它未被隔开的引用
  被点亮

#### Scenario: 分属两个函数的同名局部变量不互相点亮

- **WHEN** 同一文件里两个函数各有一个同名局部变量，双击其中一个
- **THEN** 只点亮该函数内的出现；另一个函数里的同名变量 MUST NOT 被点亮

#### Scenario: 选不全仍命中，且匹配取节点原文

- **WHEN** 语言含 `$` 前缀标识符（如 `$price`），双击时选区只覆盖 `price` 一部分
- **THEN** 仍按节点原文 `$price` 判定并点亮其它 `$price`；MUST NOT 退化成匹配 `price`（子串匹配的反向
  验证：把匹配文本改成选区文本，该断言 MUST 变红）

#### Scenario: 不受支持的语言静默

- **WHEN** 在一份 `.lua` 或 `.yaml` 文件里双击一个标识符
- **THEN** 不发生任何高亮，也 MUST NOT 出现 toast 或其它提示；MUST NOT 出现文本匹配式的高亮

#### Scenario: md 模式不受影响

- **WHEN** 在 md 模式的文档（含围栏代码块，内容与上述用例相同）里双击一个标识符
- **THEN** 本能力 MUST NOT 产生任何装饰；md 的既有选区显露口径逐字不变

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

### Requirement: 结束标记的非文档性与几何稳定

标记 SHALL 是应用渲染出来的装饰，MUST NOT 是文档内容：它 MUST NOT 出现在 `EditorState.doc` 里、MUST NOT
出现在保存到磁盘的字节里（ADR 0003 §3 铁律）、MUST NOT 被全选复制带出、MUST NOT 被文件内搜索命中。

标记 MUST NOT 使文档的滚动高度随滚动位置变化——在文档的任意滚动位置上，滚动容器的可滚动高度 SHALL
逐像素相同（防的是「接近底部时标记才参与布局、滚动条突然变长」这一类几何跳变，同族缺陷见
`src/preview/theme.ts:163-166` 记过的 heightmap 失配）。标记的高度 SHALL 固定；它的纵向间距 SHALL 用
`padding` 表达，MUST NOT 用 `margin`（CM 测量的高度不含 margin）。

标记 MUST NOT 在文档打开路径与键入路径上新增解析或测量工作：打开 1MB Markdown < 100ms 与
keypress-to-paint < 16ms 的绝对阈值（ADR 0002 §6）不因本能力放宽。

已知边界（如实记录）：在场判据只读一个既有布局数——滚动容器的可用高度（常量级读取，不含逐帧监听、
不读滚动位置），且只判它是否大于 0；标记不在内容盒内，不存在「标记自身高度计入判据」的自我指涉。
标记的定位 MAY 读取 `scrollTop` / `scrollLeft` 把正文盒矩形换算成**滚动无关的内容坐标**；该读数
MUST NOT 参与在场判据，也不改变标记在内容坐标里的落点。
判据是否会与编辑器自身的尺寸观察机制互相干扰，已实测为**无反应**（标记落在内容盒之外，编辑器的三处
观察面都看不到它，读数与机制依据见归档件 `openspec/changes/archive/2026-09-25-document-end-marker/design.md`
的 §7 第 1 条）。

#### Scenario: 标记不是文档内容

- **WHEN** 在一份超过一屏的 md 文档上，全选并复制正文、用文件内搜索查标记的文案、再保存该文档
- **THEN** 复制得到的文本里没有标记的文案；搜索无命中；保存后磁盘文件的字节与打开时逐字节相同

#### Scenario: 滚动高度在所有滚动位置恒定

- **WHEN** 在一份超过一屏的文档里分别停在顶部、中部与底部，各读一次滚动容器的可滚动高度与可用高度
- **THEN** 三次读出的可滚动高度逐像素相同（标记的高度贡献与滚动位置无关）

#### Scenario: 标记的内容坐标不随滚动位置变化

- **WHEN** 在同一份长文档的顶部、中部与底部读取标记写入的纵向落点（内容坐标，不是视口坐标）
- **THEN** 三次读数相同（滚动只改变视口坐标；定位不把滚动位置当作输入）

#### Scenario: 短文档显示标记且不产生额外滚动余量

- **WHEN** 打开一份「内容自然末尾加上标记后仍装得下」的 md 文档，读取标记与滚动容器
- **THEN** 标记整体落在视口内；滚动容器的可滚动高度等于可用高度（标记不把一屏装得下的文档推成可滚动）；
  标记底部与视口底边之间保留空白，MUST NOT 贴底

#### Scenario: 标记与作者手写的分隔线同时在场且可区分

- **WHEN** 打开一份同时在正文里含作者手写分隔线、且内容超过一屏的文档，读两类元素的几何与配色
- **THEN** 两类元素都在场；分隔线的横线撑满阅读栏宽，标记的横线总宽小于阅读栏宽的一半且夹着文本；
  标记文字色为弱化色、线段色为发丝线色，两者的朱红通道均未被使用

### Requirement: 标题层级阶梯（H1–H6）

md 模式渲染态的标题 SHALL 按六级阶梯呈现，层级辨识度 SHALL 由字号单变量承担
（2026-09-25 Alex 裁决；三稿对比原型已随历史方向原型退役删除，设计已落地）。
相对编辑器内容字号（`--editor-font-size`，出厂 15px）的字号比值 SHALL 逐档为
H1 `21/15`、H2 `18/15`、H3 `16/15`、H4 `1`、H5 `14/15`、H6 `13/15`（出厂基准读数
21/18/16/15/14/13px）；字重 SHALL 全档统一 `650`——字重 MUST NOT 承担层级区分；
字距 SHALL 取标题负字距档 `-0.009 / -0.007 / -0.005 / -0.004 / -0.002 / 0` em
（H1–H6 随字号递减）。

任何级别 MUST NOT 使用装饰手段承担层级（底线、竖杠、斜体、颜色变化）；H6 的
`italic` 与次级文字色（`--text-2`）旧形态 SHALL 退场。阶梯值 SHALL 经 token 层
（`--fs-h1`–`--fs-h6` = 21/18/16/15/14/13）取值，渲染层 MUST NOT 写字面值；
H4/H6 与正文档/UI 档同值时 SHALL 用独立命名的语义 token（`--fs-h4`/`--fs-h6`），
MUST NOT 跨语义引用 `--fs-body`/`--fs-ui`。三主题 SHALL 共享同一套阶梯值
（排版基因共享，只分档对比度）。

标题块距（上/下）SHALL 为 H1 `24px/9px`、H2 `20px/6px`、H3 `16px/5px`（定稿出处
沿用）、H4 `14px/5px`、H5 `12px/4px`、H6 `10px/4px`（补档，间距阶梯内取值）；
H4–H6 MUST NOT 再取零块距。H4 与正文同字号（15px）是裁决知情接受的代价，其与正文的
区分 SHALL 由 `650` vs `400` 的字重差与块距承担。

编辑器内容字号变化（配置或字号步进命令）时，六级标题 SHALL 按上表同一比值随动，
MUST NOT 出现「正文变了标题不变」的脱钩。本条 SHALL 由计算属性断言钉住（逐档读
`cm-lp-h1..h6`），MUST NOT 靠截图目测充当判据。

#### Scenario: 六级逐档取值

- **WHEN** 以出厂默认（内容字号 15px）打开含 `#` 到 `######` 六级标题的 Markdown
- **THEN** `.cm-lp-h1..h6` 的计算字号逐档为 21/18/16/15/14/13px、字重全为 650、
  字距逐档为 -0.009/-0.007/-0.005/-0.004/-0.002/0em；H2 与 H3 的字号差为 2px——
  辨识度全部由字号承担

#### Scenario: 零装饰

- **WHEN** 查看任一 H6 标题行
- **THEN** 无 italic、颜色取 `--text`（与正文同色 token）；旧形态（italic + `--text-2`）
  的计算样式读数不在场

#### Scenario: 阶梯随字号步进随动

- **WHEN** 出厂默认下按一次 `⌘=`（内容字号 15→17）
- **THEN** 六级标题按同一比值随动（如 H1 渲染为 17×21/15 对应的计算字号），
  六级间的相对关系不变

#### Scenario: 三主题同值

- **WHEN** 分别以 light / dark / eink 主题打开同一份含六级标题的文档
- **THEN** 六档的字号、字重、字距、块距逐项一致；eink 下不出现额外的层级色或装饰线

### Requirement: 单内核双模式与可编辑性落地

编辑器 SHALL 保持单一 CM6 内核、两种模式（ADR 0002 §2）：md 模式 = 语法高亮 + live preview 装饰层；code 模式 = 仅语法高亮（纯文本形态，无 live preview 装饰层；两模式共用的「光标所在纯空白行的空白字符标记」纯呈现装饰除外）。模式切换 SHALL 经既有 Compartment 热切换完成，MUST NOT 重建 EditorView、MUST NOT 丢失文档状态。打开文件时的模式 SHALL 由扩展名注册表（`src/preview/attachments.ts` 的单一事实源）裁决，裁决规则只在「模式配置来源」一条里成文（`.md`/`.markdown` 用 md 模式，其余一切已打开的文件用 code 模式，含未收录扩展、dotfile 与 basename 无点的文件，MUST NOT 回落 `editor.mode`；只有没有文件上下文的文档才用配置 `editor.mode`），本条不重复该规则；code 模式有语言包则高亮、无则纯文本。

可编辑性 SHALL 按文件类裁决（editable-non-md-files，M130「非 md 即只读」的只读部分自此翻转，模式裁决语义保留）：md 模式恒可编辑；code 模式对注册表文本类（`fileClass` 为 `code` 或 `text`）文件**可编辑**——纯文本编辑 + 语法高亮，undo/redo、dirty、保存链路与 md 同口径；image/binary 类 MUST NOT 进入编辑器（分流与提示见 file-tree spec）。code 模式 MUST NOT 引入 live preview 装饰层（两模式共用的「光标所在纯空白行的空白字符标记」纯呈现装饰除外）。初始模式由配置 `editor.mode` 决定（既有接线保留）。

#### Scenario: 按文件类型选模式

- **WHEN** 用户在文件树点击一个 `.rs` 文件后又点击一个 `.md` 文件
- **THEN** 前者以 code 模式（语法高亮 + 两模式共用的光标行空白标记）打开，后者以 md 模式（高亮 + 装饰层）打开，切换不重建编辑器视图

#### Scenario: 非 md 文本文件可编辑打开

- **WHEN** 用户在配置 `editor.mode = md`（出厂值）下点击一个 `.php`、`.svelte`、`.txt`、未知扩展文件，或 `LICENSE`/`Makefile` 这类 basename 无点的文件
- **THEN** 该文件以可编辑 code 模式打开：视图层可编辑（`contenteditable` 在场、无 `aria-readonly` 只读态），键入/撤销生效并产生 dirty，Cmd+S 进入保存链路；无语言包时按纯文本显示原文

### Requirement: dotfile 与 JSONC 文件的语法高亮

打开 `.gitignore`、`.gitattributes`（按 basename **精确、大小写敏感**匹配）与
`.jsonc`（按扩展名）文件时，编辑器 SHALL 以 code 模式按对应语言着色：gitignore 的
`#` 注释、行首 `!` 取反标记与行尾 `/` 目录标记、gitattributes 的属性名与
`attr=value` 值、jsonc 的 `//` 与 `/* */` 注释、对象键、字符串、数字与布尔各归其
语义配色。文件名匹配 SHALL 优先于扩展名匹配（basename 约定是比扩展名更具体的信号）；
两个匹配表的键集 MUST 不重叠。未收录的 dotfile 与未收录扩展名 SHALL 保持纯文本
（MUST NOT 用近似 parser 冒充着色——既有口径不变）。配色 MUST 只取自既有 editorial
token，MUST NOT 为本次新增颜色。着色 MUST NOT 改写文档内容，`EditorState.doc` 与
磁盘文件逐字节不变（ADR 0003 §3 铁律）。同一段内容在围栏代码块（`gitignore` /
`gitattributes` / `jsonc` 三个 info string）与整文件打开时 SHALL 得到同一套 tag 与
配色——该一致性
SHALL 由两侧共用同一张语言表（`src/preview/code.ts` 的 `LANGUAGES`）保证，MUST NOT
由两侧各自维护。

#### Scenario: .gitignore 的注释与取反着色

- **WHEN** 用户打开内容为 `# comment`、`!keep.txt`、`build/` 三行的 `.gitignore`
  文件（code 模式）
- **THEN** `#` 至行尾取注释配色、行首 `!` 与行尾 `/` 取关键字配色，模式本体保持
  正文色，文档逐字节不变

#### Scenario: .gitattributes 的属性与值着色

- **WHEN** 用户打开内容为 `*.md text eol=lf` 的 `.gitattributes` 文件
- **THEN** `text` / `eol` 取属性名配色、`lf` 取字符串配色、`#` 注释行取注释配色，
  行首 pattern 保持正文色

#### Scenario: .jsonc 的注释与尾逗号

- **WHEN** 用户打开含 `//` 行注释、`/* */` 块注释与对象尾逗号的 `.jsonc` 文件
- **THEN** 注释取注释配色、对象键取属性名配色、字符串值与数字各归其配色，尾逗号
  不产生 error 着色；同一段内容在 md 围栏 `jsonc` 代码块里取到同一套配色

#### Scenario: 未收录 dotfile 保持纯文本

- **WHEN** 用户打开 `.secret`、`.env.local` 等未收录的 dotfile
- **THEN** 文件仍以 code 模式打开但按纯文本显示原文，不着色

#### Scenario: 文件名匹配优先于扩展名

- **WHEN** 某 basename 同时能命中文件名表与扩展名表（构造用例）
- **THEN** 按文件名表的条目裁决分类与语言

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

### Requirement: 表格放大全屏查看

md 模式下经 live preview 渲染为 grid 的 pipe table SHALL 支持经命令 `table.toggle-fullscreen`
打开应用内全屏遮罩查看。命令的命中条件 SHALL 为下列之一：① 遮罩已打开（此时命令 = 关闭，
toggle）；② 编辑器 caret 落在一张**当前渲染为 grid** 的表内；③ 该表的滚动容器持有焦点。
命中条件不满足时命令 MUST NOT 消费事件（事件原样留给原生路径）。**降级表与非矩形表没有任何
打开路径**——它们没有 grid DOM（>64 KiB 源码或非矩形整块回退为源码的既有口径），「无入口」
SHALL 是「该表当前渲染为 grid」这一事实的结构性结果，MUST NOT 用降级提示或「强制放大」旁路模拟。

打开路径 SHALL 有两条（裁决点 3 的 D3 裁决：命令 + 表格 hover 触发钮双入口）：① 上面的命令；
② 表格右上角内侧的 hover 触发钮——四角框字形、`aria-label` 取 `src/copy-data.ts` D124，零新 token、
无阴影、eink 白底黑框 + 热态**硬编码**黑底白字（独立于 `--sel` 族：M291 起 eink 的选中态是明度带 + 黑字，本钮热态不在该族面内），静止态零足迹。触发钮 SHALL 锚定在**表格可视盒**的坐标系
（表格内容横滚时钮不动），且 SHALL 只对渲染为 grid 的表存在——降级表没有 `.cm-lp-table` 子树，
钮无处可挂，因此「降级表没有钮」与「降级表没有命令入口」是同一个结构性事实的两面。

全屏内容 SHALL 是该表打开那一刻渲染态 grid 的**只读快照副本**（含 cell 内已渲染的链接 / 行内代码 /
图片等 inline 形态），SHALL 由深克隆既有渲染 DOM 得到，MUST NOT 搬动 CM 管理的原 DOM 节点，
MUST NOT 从源码切片重建第二套呈现口径（那会丢掉全部 inline 渲染）。快照只读 SHALL 是结构性的
（克隆不带事件监听、不在编辑器 contenteditable 子树内），MUST NOT 以开关模拟。快照内表格 SHALL 按
自然尺寸呈现、不缩放不压缩，超出遮罩可视区的部分由遮罩内容器双向滚动承载。

**快照里的可激活元素**（ADR 0010）：快照是没有可编辑落点的只读面，它的所在标签是遮罩下方的编辑器标签。快照里的链接与图片引用 SHALL 与编辑器正文里的同类元素同义（`activatable-elements` 的「主动作与手势表」）：应用内笔记（wikilink、相对路径 md）普通点击 SHALL 先经遮罩既有的同一个关闭实现收起遮罩，再在该标签就地跟随（dirty 退回新标签），`⌘`-点击与 `⌘⏎` 同样先收起遮罩、再新开标签——这是导航的收尾，不是上面四条关闭路径之一，焦点随跟随交给目标文档的编辑器；外链与 vault 内资产普通点击与焦点所在时的 `Enter` SHALL 弹出链接菜单（只读面，无「编辑链接」），菜单叠在遮罩之上、`Esc` 先关菜单，执行打开项后遮罩保持打开；`⌘`-点击直达；纯锚点与编辑器同结果；图片引用单击 SHALL 打开既有放大遮罩（`attachment-display` 的同一实现），关闭后焦点回到全屏遮罩。（cell 里目前只有方言嵌入 `![[…]]` 渲染成图片 widget；`![](…)` 在 cell 里保持源码、快照里没有可点的图——既有已知边界，不在本条款内改变。）判定 SHALL 复用编辑器的同一份链接判定与跟随（`src/link-follow.ts` 的 `linkTargetAt` / 跟随函数）：克隆时把每个可激活元素在源文档里的位置写到克隆元素的数据属性上，点击由**遮罩根**上的委托监听映射回源视图判定，MUST NOT 在快照侧再分类一次（REVIEW.md「同一语义两处真源」条）；克隆里 MUST NOT 挂监听，上一段的结构性只读不变。遮罩打开期间文档代际变化即关闭遮罩（见下），因此记录的位置不会失效。快照里的可激活元素 SHALL 可聚焦（`tabIndex = 0`），手形与 hover 态按「可激活元素的外观如实」：可激活的显示手形，选中文本的拖拽照「全屏遮罩内的文本可选中可复制」口径进行、不激活（判据取按下与抬起之间的位移与**本次按下期间新产生**的选区；按下之前就存在的选区不阻止激活）。

**叠层与窗口失活**：链接菜单与放大层叠在遮罩之上，焦点移进它们不算「焦点离开遮罩」；它们主动关闭（`Esc` / 执行项）时焦点回到发起元素。放大层被动关闭（窗口内另开了面板、焦点被抢走）而焦点没回到遮罩内时，遮罩 SHALL 按 `blur` 口径一并关闭，MUST NOT 停在「遮罩可见、焦点却在被它遮住的文档上」的状态（那会让键入穿透改写文档）。窗口失活（`document.hasFocus()` 为假，典型：执行打开项或 `⌘`-点击外链后系统浏览器夺走焦点）不算焦点离开遮罩：遮罩 SHALL 保持打开，窗口重新激活时焦点仍在原元素，即回到原来的全屏阅读位置；窗口内的焦点离开仍按 `blur` 关闭。

**折行（可选，只作用于全屏快照）。** 快照内表格的自然宽**超过**遮罩内容区可用宽度（面板内容盒宽，
即面板宽减去左右内边距）时，遮罩 SHALL 提供一个折行钮；自然宽不超过可用宽度时，钮 MUST NOT 存在
（不渲染、不进读屏树、不可聚焦，与触发钮「静止态零足迹」同口径），表格保持自然宽度，MUST NOT 为
填满而拉伸。钮 SHALL 与既有块级动作钮同族（共享形态类 `.lumir-block-trigger` 的 26×24、`--preview-bg`
底、1px `--border`、圆角 r6、无阴影、零新 token；eink 白底黑框，打开态取 `--sel` 明度带 + `--sel-text`，
与既有触发钮热态同族），锚定在面板可视盒外沿的右上方、不随内容滚动、不覆盖表格内容；读屏名取
`src/copy-data.ts` 新登记的词条（草案：「智能折行」，打开态提示「恢复不折行」），SHALL 带 `aria-pressed`
如实表达当前态。钮 MUST NOT 进入 `Tab` 序（遮罩内 `Tab` 只在快照里的可激活元素之间循环、不出遮罩，没有可激活元素时就地消费，见下方「快照里的可激活元素」段与「遮罩持焦期间编辑键不
穿透」场景）；键盘入口是命令 `table.toggle-fullscreen-wrap`。点击钮 MUST NOT 令遮罩失焦或触发
「焦点离开遮罩」的 `blur` 关闭路径，也 MUST NOT 被当作「点击遮罩（表格以外的区域）」关闭。

默认态 SHALL 为不折行，几何与本条款引入前逐值一致。**每次打开遮罩 SHALL 回到不折行，MUST NOT 记忆**
上一次的开关态——不跨次打开、不跨表格、不写配置、不写文档。

点击钮或执行 `table.toggle-fullscreen-wrap` SHALL 在**同一份快照 DOM** 上切换折行态：MUST NOT 重新克隆、
MUST NOT 改变任何文本节点、MUST NOT 清除遮罩内的文本选区（折行只改布局，不改内容）。折行态下：

1. **所有列允许折行**，含默认态下被强制不折行的第一列。
2. **填满**：表格宽度 SHALL 等于可用宽度（容差 1px），遮罩内容器 MUST NOT 出现横向滚动。
3. **可读下限**：任一列宽 MUST NOT 低于「4 个 CJK 字宽 + 单元格右内边距」与「该列自然宽」中较小者。
4. **保序**：对任意两列，若 A 列的典型宽度（该列数据行自然宽的第 80 百分位；数据行不足 3 行时取最大值，
   3 行及以上至少排除最大的一行）比 B 列小 20% 以上，则 A 列宽度 MUST NOT 大于 B 列宽度（容差 1px）。
   这条保证个别离群长值不会把「多数内容很短」的列撑得比「多数内容较长」的列更宽。
5. **已放得下的列**：一列的全部格子在其自然宽下都不折行时，该列宽度 SHOULD 保持自然宽度。该条与第 2、
   4 条冲突时（典型情形：整表只略微超宽，且某列的自然宽几乎全部来自个别离群格，填满与保序合起来迫使
   其余列加宽），取舍次序 SHALL 为 保序 > 填满 > 已放得下的列保持自然宽度；即允许该列出现列内（行尾）
   留白，MUST NOT 为消除留白而违反保序或放弃填满。
6. **文本不变**：折行态下可见文本与 DOM 文本顺序 MUST 与不折行态逐字节一致。
7. 在满足上述约束的前提下，表格总行数 SHOULD 尽量少；具体求解规则（F1，Alex 2026-12-11 裁决）不在本条款固定，见本 change 的 design.md，
   本条款只固定上述可测不变量。

折行所需的文本宽度测量与求解 SHALL **只在用户点击钮或执行命令时发生**，一次完成；打开遮罩、关闭遮罩与
键入路径 MUST NOT 因本能力新增测量。输入 SHALL 取自快照克隆里的单元格文本（画布文本度量），MUST NOT
逐格读取布局；规模由快照只含已渲染行这一既有口径天然有界。遮罩打开且处于折行态时，可用宽度变化（窗口
调整）SHALL 触发重新求解；变化后若表格变得放得下，钮 SHALL 消失且表格回到自然宽度。

编辑器内的表格（`.cm-lp-table`）、其横向滚动口径与 `docs/specs/table-reading.md` §3 的宽度合同 MUST NOT
因本能力改变；折行态只存在于全屏快照。对话面板（harness 面板）里的表格全屏与本遮罩是**同一个单实例遮罩**，快照源是面板里的真 `<table>`：它 SHALL 共用同一个折行钮、同一出现条件、同一默认态与不记忆口径、同一求解函数与同一组不变量（第 1 条的「首列」对该来源不适用——面板表格的首列本无强制不折行）；只有「读取单元格文本」与「写回列宽」两处按 DOM 形态各有一个适配，面板来源的适配与场景见 harness capability 的「对话里的代码块与表格全屏查看」。

每次打开遮罩时，遮罩内容器的初始滚动位置 SHALL 为原点（`scrollTop` 与 `scrollLeft` 均为 0），MUST NOT 继承上一次打开或此前任何一次滚动留下的位置——表格 A 滚到中间后关闭，随后打开的表格（含另一张宽表）MUST 从最左、最上开始。

遮罩 SHALL 覆盖窗口内容区并定位在文档流之外（打开与关闭 MUST NOT 引起文档区几何变化），SHALL 是
模态层：`role="dialog"` + `aria-modal="true"`，打开即持有焦点，持焦期间 `editor` 作用域的键
MUST NOT 穿透到文档，`Tab` SHALL 留在遮罩内（快照里有可激活元素时 `Tab` / `⇧Tab` 在它们之间循环，没有时就地消费）；读屏名 SHALL 复用表格容器既有标签的同一来源
（`Markdown 表格 N`），MUST NOT 另写一份字面量。关闭路径 SHALL 有四条：`Esc`（遮罩上就地消费，
复用键位层 token 归一化，MUST NOT 为同一物理组合在统一键位表注册第二条绑定）、点击遮罩
（表格以外的区域）、再次执行 `table.toggle-fullscreen`（toggle）、窗口内的焦点离开遮罩（`blur` 兜底，
MUST NOT 抢焦点；叠层与窗口失活不算离开，见「快照里的可激活元素」段末）；四条 SHALL 回到同一个关闭实现，前三条关闭后焦点 SHALL 交还编辑器。
打开与关闭 SHALL NOT 改写文档（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3）、
SHALL NOT 改变选区或光标落点；表格的选区显露口径本 change 不加不减。文档代际变化（外部修改
重载）时遮罩 SHALL 关闭且 MUST NOT 抢焦点（视同 `blur` 兜底）——MUST NOT 留下「遮罩里是旧表、
文档里已是新表」的状态。

遮罩与快照的样式 MUST 只取既有 design token（`--scrim` / `--preview-bg` / `--border` /
`--shadow-raise` / `--r10` 等），MUST NOT 新增 token 与组件级色值；三主题（light / dark / eink）
SHALL 由 token 体系自然成立，eink 按既有浮层规则（无阴影、实心黑框升级线宽）。

#### Scenario: 打开、快照与四条关闭路径

- **WHEN** caret 在一张已渲染 grid 的表内，执行 `table.toggle-fullscreen`；随后依次按四组动作验证：
  按 `Esc`、再次打开后点击表格以外的遮罩区域、再次打开后再执行一次同一命令、再次打开后把焦点移到
  遮罩之外
- **THEN** 每次打开时遮罩可见且其中的表格快照渲染盒宽高非零、内容与文档内表格可见文本逐字节一致；
  四条路径都让遮罩从可见变为不可见；前三条关闭后焦点回到编辑器（随后的 `⌃D` 真的删掉一个字符）；
  `blur` 路径关闭且不抢焦点；全程文档内容与选区逐字节 / 逐值不变

#### Scenario: 降级表与非矩形表没有打开路径

- **WHEN** 在同一份文档里，caret 先后落在一张降级表（>64 KiB 源码）与一张非矩形表内，分别执行
  `table.toggle-fullscreen`；随后 caret 移进同文档里一张正常渲染的表再执行一次
- **THEN** 前两次都不出现遮罩、事件不被消费（原样留给原生路径）、不出现任何提示；最后一次正常
  打开遮罩——正观测保证「不出现」不是恒真

#### Scenario: 触发钮只对渲染为 grid 的表存在，且静止态零足迹

- **WHEN** 打开一份含正常表与非矩形（降级）表的文档，在静止态读 DOM、读屏树与表格几何；随后把
  指针移到正常表的可视盒上
- **THEN** 静止态：正常表的触发钮不可见（定位/绘制层面不存在，不进读屏树、不接收指针），表格的
  渲染盒与不含它时逐值相同；hover 后钮出现在表格可视盒右上角内侧、压在首行之上；降级表没有钮
  （没有 `.cm-lp-table` 子树可挂）

#### Scenario: 遮罩持焦期间编辑键不穿透

- **WHEN** 打开遮罩后依次按 `⌃D`、`⌃K`、`⌃A`、`Tab` 与若干字符键
- **THEN** 文档内容与光标位置逐字节不变（编辑键不穿透，`Tab` 不把焦点送出遮罩），遮罩仍持有焦点

#### Scenario: 快照保真——inline 形态与自然尺寸

- **WHEN** 打开一张 cell 内含行内代码、链接与图片引用的表的全屏遮罩；再对一张自然宽超过遮罩可用
  宽度的宽表打开遮罩
- **THEN** 前者的快照里行内代码 / 链接标记 / 图片保持渲染形态（不退回源码）；后者的快照按自然尺寸
  呈现且遮罩内容器横向可滚（不缩放、不压缩）

#### Scenario: 文档代际变化时遮罩退场

- **WHEN** 遮罩打开期间文档因外部修改重载（文档代际推进）
- **THEN** 遮罩关闭且不抢焦点（焦点去向由重载链路自身决定），不留「遮罩里是旧表」的状态

#### Scenario: 每次打开的初始滚动位置为原点

- **WHEN** 打开一张内容器横向可滚的宽表，把内容器横向与纵向都滚到非原点位置后关闭；再打开同一张或另一张宽表
- **THEN** 每次打开时内容器的初始 `scrollTop` 与 `scrollLeft` 均为 0，MUST NOT 继承上一次打开时的滚动位置

#### Scenario: 折行钮只在放不下时出现，默认不折行

- **WHEN** 在同一份文档里依次对一张自然宽小于遮罩可用宽的窄表和一张自然宽超过可用宽的宽表打开全屏遮罩，读钮的存在性、`aria-pressed` 与表格几何
- **THEN** 窄表：没有折行钮（不在 DOM 的可见布局里、不进读屏树、不可聚焦），表格宽度等于其自然宽；宽表：有折行钮且 `aria-pressed="false"`，表格几何与本条款引入前逐值一致（横向可滚、自然宽、首列不折行）

#### Scenario: 点击折行后填满、保序、文本不变

- **WHEN** 对一张「列 A 多数 2 到 3 个字、仅一格 80 字；列 B 每格约 40 字」且自然宽超过可用宽的表打开遮罩并点击折行钮
- **THEN** 表格宽度等于可用宽度（差 ≤1px），内容器 `scrollWidth` 不大于 `clientWidth`（无横向滚动）；列 A 宽度不大于列 B 宽度（保序，容差 1px）且不低于可读下限；折行前后快照可见文本逐字节相同；`aria-pressed="true"`

#### Scenario: 首列也折行

- **WHEN** 对一张第 1 列含超长内容且自然宽超过可用宽的表点击折行钮
- **THEN** 该首列格子折成多行（渲染高度大于单行高度），`white-space` 不再是 `nowrap`；折行钮关闭后（再点一次）首列恢复不折行

#### Scenario: 折行开关不记忆

- **WHEN** 打开宽表 A 并点击折行钮使其为折行态，关闭遮罩；再打开同一张表，随后关闭再打开另一张宽表
- **THEN** 每次打开时折行钮 `aria-pressed="false"`、表格为不折行的自然宽几何，MUST NOT 继承上一次的折行态；配置与文档无任何改动

#### Scenario: 命令入口与命中条件

- **WHEN** 遮罩已打开且折行钮存在时执行 `table.toggle-fullscreen-wrap`；随后在遮罩已打开但表格放得下（无钮）时、以及遮罩未打开时各执行一次
- **THEN** 第一次切换折行态（等价于点击钮）；后两次不消费事件、不改变任何状态

#### Scenario: 点击钮不关闭遮罩也不丢选区

- **WHEN** 在快照里选中一段文本后点击折行钮，再切回
- **THEN** 遮罩保持打开且持焦，文本选区保持（折行前后选区文本相同），文档与编辑器选区逐字节 / 逐值不变

#### Scenario: 窗口宽度变化时重新求解

- **WHEN** 遮罩处于折行态，窗口被缩窄后再放宽到使该表自然宽小于可用宽
- **THEN** 缩窄过程中表格宽度始终等于当时的可用宽度（容差 1px）；放宽到放得下时折行钮消失、表格回到自然宽度

#### Scenario: 测量只在点击时发生

- **WHEN** 打开表格遮罩并停留、关闭，随后再打开；全程在折行求解入口计数，之后点击折行钮一次
- **THEN** 打开与关闭期间求解入口的计数为 0；点击后为 1；键入路径与文档打开路径零新增测量

#### Scenario: 编辑器内表格不受折行影响

- **WHEN** 在编辑器里记录一张宽表的渲染盒与横向滚动状态，打开遮罩、点击折行钮、关闭遮罩，再次记录
- **THEN** 编辑器内表格的渲染盒、列轨道与滚动状态逐值不变，`EditorState.doc` 与磁盘文件逐字节不变

#### Scenario: eink 下折行钮与既有触发钮同族

- **WHEN** 在 eink 主题下打开宽表遮罩，读折行钮在不折行态与折行态的计算样式
- **THEN** 不折行态为 `--preview-bg` 底 + `--border` 描边 + `--text` 前景；折行态为 `--sel` 底 + `--sel-text` 前景；无阴影；light / dark 下折行态前景与描边取 `--accent`，无新增色值

#### Scenario: 快照里的内部链接就地跟随

- **WHEN** 一张 cell 内含 `[[示例笔记二]]` 的表打开全屏，普通点击快照里的该链接
- **THEN** 遮罩关闭，遮罩下方的标签就地换到目标文档（标签数不变）；不出现第二份打开请求

#### Scenario: 快照里的外链弹菜单、⌘-点击直达

- **WHEN** 对快照里的 `[外链](https://example.com/a)` 普通点击，按 `Esc`，再 `⌘`-点击
- **THEN** 普通点击弹出链接菜单（首行为完整 URL、无「编辑链接」）且 `open_external_url` 0 次；`Esc` 只关菜单、遮罩仍开；`⌘`-点击产生一次 `open_external_url`，遮罩仍开

#### Scenario: 快照里的链接可用键盘到达

- **WHEN** 遮罩打开后按 `Tab` 直到焦点落在快照里的外链上，按 `Enter`
- **THEN** 焦点始终在遮罩内；`Enter` 弹出链接菜单；文档与选区不变

#### Scenario: 外观与行为一致

- **WHEN** 打开全屏后读取快照里每个计算 `cursor` 为 `pointer` 的元素，并逐个普通点击
- **THEN** 每个手形元素都产生了它所属类别的主动作（菜单、跟随或放大），没有点击无反应的手形元素

#### Scenario: 放大层被动关闭后遮罩一并关闭

- **WHEN** 从快照里的图片打开放大层，随后放大层被动关闭（失焦、焦点没有回到遮罩内）
- **THEN** 全屏遮罩随之关闭，不留下「遮罩可见、焦点在被遮住的文档上」的状态

#### Scenario: 窗口失活时遮罩保持打开

- **WHEN** 在快照里 `⌘`-点击外链后窗口失活（`document.hasFocus()` 为假、持焦元素失焦且无接收者），随后窗口重新激活，焦点回到原元素
- **THEN** 遮罩全程保持打开，重新激活后键入不穿透、`Esc` 照常关闭并把焦点交还编辑器；窗口仍在前台时把焦点移到遮罩之外则照旧关闭遮罩

### Requirement: 全屏查看的快照与性能边界

全屏遮罩的 DOM SHALL 惰性建立（首次打开时建，MUST NOT 在文档打开路径上预建）；打开与关闭
MUST NOT 在键入路径与文档打开路径上新增解析或测量工作（ADR 0002 §6 的性能合同不因本能力放宽）。
打开动作 MUST NOT 触发全文档扫描——表格发现保持视口有界（既有 `tableDiscoveryRange` 纪律），
命令的表格定位 SHALL 复用缓存的表格模型。快照 MUST NOT 新增任何字节读取路径（不调附件读取、
不动 Rust 侧）；快照成本由「可渲染表源码 ≤64 KiB」的既有降级阈值天然有界，本 change 不设新上限。

已知边界（如实记录，本版不做）：键盘入口只有命令、默认不绑键（用户经 `[keys]` 绑定后生效），
鼠标入口是 hover 触发钮（裁决点 3 的 D3 双入口）；快照 = 打开那一刻**已渲染**的那部分表格
——CM 的 DOM 随视口有界（实测：700 行 / 60,764 B 的表只渲染 49 行），长表在全屏里只看到视口附近
的行，完整快照需要另一条渲染路径，是另一个 change；快照内的图片不响应双击再放大（快照只读语义
的应有之义；cell 内的图片引用今天不渲染为 widget 附件）；无文档内多表导航；遮罩内表格双向滚动的
手感归 dogfood 验收。

#### Scenario: 文档打开路径零新增

- **WHEN** 打开一份含多张表格的文档但一次都不执行 `table.toggle-fullscreen`，读 DOM
- **THEN** 文档的 DOM 里不存在全屏遮罩节点（惰性建立）；打开路径的解析与测量工作与本能力引入前
  一致

#### Scenario: 定位不触发全文档扫描

- **WHEN** 在一份大文档中部的一张表内执行 `table.toggle-fullscreen`
- **THEN** 表格定位经既有视口有界的缓存模型完成（无全文档表格扫描），遮罩正常打开

### Requirement: 空行渲染不变量

md 模式 live preview 下，任何**语法上属于正文顶层**的空行（trim 后为空的段落行，不含
frontmatter 内行）SHALL 以**正常正文行高**渲染——与一条普通正文行等高（±1px 容差），
MUST NOT 被压缩为 0 高或任何小于正常行高的分隔缝。光标落在空行上时 caret SHALL 可见
（坐标高度非零）。本不变量 SHALL 在所有上下文恒成立：段落之间、紧邻列表 / 标题 /
围栏或缩进代码块 / callout 的空行、文档首尾的空行、连续多个空行——无一例外。

本条款是 M399 的 Alex 裁决（2026-10-09），**推翻** M218 C1 的「0 高分隔行」间距模型
（空行曾以 `cm-lp-block-separator` 类压成 0 高、由 callout / 代码块邻接补高规则承担
块间距）。推翻的代价如实登记：段落与块之间的纵向间隔随空行恢复正常行高而变大
（段末 padding 与块 padding 照旧叠加，M399 不做间距补偿、不调其他间距常量；是否
retune 间距阶梯待 Alex 看过效果后另行裁决）。缺陷史：0 高压制导致「有内容行行首
Enter 看似无效（新空行不可见）/ 空列表项退出后该行与光标消失 / 删空项 marker 后行
消失」三连缺陷，三者命令层文档变更均正确，不可见纯属渲染层。

#### Scenario: 空行在全部上下文以正常行高渲染

- **WHEN** 打开一份含空行的 md 文档，空行分布在：段落之间、列表之后、标题之后、
  围栏代码块之后、文档末尾、连续两行
- **THEN** 每一条空行的渲染高度都等于一条普通正文行的高度（±1px），无一条为 0 高
- **AND** 光标移到任一空行上时，caret 坐标高度非零（光标可见）

#### Scenario: 行首 Enter 的新空行立即可见

- **WHEN** 光标在有内容的一行的行首按 `Enter`
- **THEN** 一个新空行插入在该行之前、以正常行高渲染（该行与其后内容整体下移一整行），
  光标随内容行下移且保持可见

### Requirement: 块级复制触发钮（表格与代码块）

md 模式下，**渲染为 grid 的 pipe table** 与**围栏 / 缩进代码块** SHALL 各带一个「复制」触发钮。
触发钮 SHALL 与既有全屏（放大）触发钮同族：壳 = `--preview-bg` + 1px `--border`、圆角 r6、
尺寸 26×24、图标色 `--text-2` → 热态 `--text`、无阴影、过渡 `--dur-hover`、eink 白底黑框 /
热态为**硬编码**黑底白字（独立于 `--sel` 族，同上一节），MUST NOT 新增 token 或组件级色值。

两个钮 SHALL 构成**一个右锚定的横向按钮群**：放大钮 SHALL 位于块可视盒右上角内侧
（`top: 6px; right: 6px`），复制钮 SHALL 贴其左侧（间隙 4px ⇒ `top: 6px; right: 36px`），
组内自左至右 SHALL 为「复制 → 放大」。放大钮的位置与形态在本 change 中 MUST NOT 改变。
组的锚点 SHALL 是块的**可视盒**坐标系（表格 = 横滚容器的可视区，代码块 = 其容器）——
块内容横向滚动时钮 MUST NOT 随之移动，因此钮的定位包含块 SHALL 落在横滚容器之外
（沿用既有的块级 slot 层，rank 20）。

出现时机 SHALL 为 hover 块的可视盒（或钮自身 `focus-visible`）：静止态钮 SHALL 零足迹——
不可见、不占位、不进读屏树、不可聚焦、不接收指针，MUST NOT 出现在任何静止态整页基线里。

代码块侧 SHALL 有独立的零足迹 slot 层（`position: relative`，无 padding / margin / 背景 / 边框 /
overflow），且 SHALL 在 md 模式下**不依赖折行设置**存在——「代码块折行」打开时块内 MUST NOT 出现
横向滚动容器（既有口径不变），但复制钮 SHALL 仍然存在。

复制钮 SHALL 有 `aria-label`（`src/copy-data.ts` D153：「复制表格」/「复制代码块」），块编号
MUST NOT 下沉到按钮文案——上下文由容器既有的 `Markdown 表格 N` / `Markdown 代码块 N` 标签提供。

点击复制钮 SHALL NOT 改写文档（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3）、
SHALL NOT 改变选区或光标落点。**降级表与非矩形表 MUST NOT 有复制钮**（它们没有 grid DOM）；
**被 widget 整块替换的围栏块（mermaid 图表态）MUST NOT 有复制钮**（块内没有源码行可挂）——
两处「没有钮」SHALL 是结构性结果，MUST NOT 用降级提示或旁路入口模拟。

#### Scenario: 静止态零足迹，hover 浮现两钮

- **WHEN** 打开一份含渲染为 grid 的表与围栏代码块的文档，在静止态读 DOM、读屏树与块几何；
  随后把指针移到表格的可视盒上，再移到代码块的可视盒上
- **THEN** 静止态：复制钮与放大钮都不可见（不在读屏树、不可聚焦、不接收指针），块的渲染盒
  与不含钮时逐值相同；hover 表格后**两个钮同时**出现在可视盒右上角内侧，复制钮在放大钮左侧、
  间隙 4px、两钮尺寸相同；hover 代码块后同样两个钮出现（代码块折行开 / 关两种口径下都在）

#### Scenario: 结构性边界——降级表、非矩形表与 mermaid 图表态没有复制钮

- **WHEN** 在同一份文档里依次查看一张降级表（>64 KiB 源码）、一张非矩形表、一个渲染为图表的
  mermaid 围栏块与一个普通围栏代码块，各自 hover 其可视盒
- **THEN** 前三者都没有复制钮（没有可挂载的子树 / 块内没有源码行）、也不出现任何提示；
  普通围栏代码块的复制钮正常出现——正观测保证「没有钮」不是恒真的空断言

#### Scenario: 内容横滚时钮不动，点击不改文档

- **WHEN** 对一张自然宽超过栏宽的宽表：横向滚动其内容到最右，再点一次复制钮
- **THEN** 钮在横滚前后相对可视盒的位置逐值不变、始终完整可见；点击后文档内容、选区与光标落点
  逐字节 / 逐值不变，且该表仍是同一张 grid 表（未被折叠成源码）

### Requirement: 块级复制的内容与反馈

复制内容 SHALL 取自**文档模型**（`EditorState` 的文本），MUST NOT 从渲染态 DOM 取文本
（渲染态里表头分隔行不存在、cell 内是渲染后的 inline 形态、被 widget 替换的块里没有源码行）。
切片 SHALL 在触发那一刻现取，MUST NOT 缓存跨帧的文本或元素引用。

- **表格**：复制内容 SHALL 是该表在文档里的**源码切片**（`Table` 语法节点范围）——含表头分隔行、
  含用户原有的对齐填充与短行写法；前后 MUST NOT 补空行，MUST NOT 追加尾换行。
- **代码块**：复制内容 SHALL 是**纯内容**——围栏块 SHALL 不含围栏行与语言标记（取 `CodeText` 子节点
  文本）；缩进代码块 SHALL 不含「它是代码块」的那层语法缩进、SHALL 保留内容自身的相对缩进
  （按序拼接块内 `CodeText` 子节点文本，节点之间的间隙即语法缩进，MUST NOT 计入）；
  MUST NOT 追加尾换行（空块复制空串）。
- 同一份内容口径 SHALL 同时适用于触发钮与命令入口（`block.copy`），MUST NOT 两处各写一套。

剪贴板写入 SHALL 复用既有纯前端通道（`navigator.clipboard.writeText`，M244 先例），
MUST NOT 引入剪贴板插件、MUST NOT 新增后端命令或 capabilities。

成功反馈 SHALL 走既有 toast 机制、成功 tone（✓ 前缀），文案取 `src/copy-data.ts` D154
（「已复制表格」/「已复制代码块」，与触发钮读屏名同词）；写入失败（剪贴板不可用 / 权限被拒）
SHALL 给 D155（「复制失败：{原因}」）的 toast 并另记一条 console 线索，MUST NOT 静默、
MUST NOT 报成功。

本 change MUST NOT 新增配置项与 token，`src-tauri/**` MUST NOT 改动。

#### Scenario: 表格复制 = 文档里的源码，不是屏幕上的样子

- **WHEN** 对一张写在文档里的表（表头分隔行在渲染态被隐藏、末列表头带用户自己写的对齐填充）
  触发复制，随后读系统剪贴板
- **THEN** 剪贴板内容与该表在文档里的源码逐字节相同——含表头分隔行、含原有对齐填充，
  不含首尾多余空行、不含尾换行

#### Scenario: 代码块复制 = 纯内容（围栏与缩进两种形态）

- **WHEN** 对一个内容自带相对缩进的围栏代码块、一个含更深缩进行的缩进代码块、一个空围栏块
  各触发一次复制，随后读系统剪贴板
- **THEN** 围栏块的结果不含围栏行与语言标记、无尾换行；缩进块的结果不含 4 空格那层语法缩进、
  保留更深那行的相对缩进；空块的结果是空串；三者的结果都不是「屏幕上的 DOM 文本」

#### Scenario: 剪贴板不可用时不谎报成功

- **WHEN** 让剪贴板写入失败（测试注入拒绝 / 权限被拒）后触发一次复制
- **THEN** 出现 D155 的失败 toast、不出现 D154 的成功 toast，文档与剪贴板均不变

### Requirement: 代码块放大全屏查看

md 模式下经 live preview 渲染的**围栏代码块与缩进代码块** SHALL 支持经命令
`code-block.toggle-fullscreen` 打开应用内全屏遮罩查看。命令的命中条件 SHALL 为下列之一：
① 遮罩已打开（此时命令 = 关闭，toggle）；② 编辑器 caret 落在某块代码块内；③ 该块的块级横滚容器
持有焦点。命中条件不满足时命令 MUST NOT 消费事件（事件原样留给原生路径）。

**code 模式（非 md 文件）没有任何打开路径**——code 模式没有 live preview 装饰层、没有围栏渲染、
没有「块」这个对象，也没有块级容器（本 capability 的「单内核双模式与可编辑性落地」与
「折行渲染与代码块横滚容器」两条既有条款）。「code 模式无入口」SHALL 是该结构性事实的结果，
MUST NOT 用开关、提示或「整份文件放大」的旁路模拟；本 capability MUST NOT 因本能力在 code 模式
产生任何容器、入口或提示。**折行口径下 ③ 同样为假**（`editor.code_block_wrap = true` 时
MUST NOT 存在块内横滚容器），这也是结构性结果；② 在两种折行口径下都成立。

打开路径 SHALL 有两条（与表格全屏同一裁决形态：命令 + 内容区 hover 触发钮）：
① 上面的命令；② 代码块右上角内侧的 hover 触发钮——四角框字形、`aria-label` 取 `src/copy-data.ts`
D152、零新 token、无阴影、eink 白底黑框 + 热态**硬编码**黑底白字（独立于 `--sel` 族），静止态零足迹（`visibility: hidden`：
不绘制、不占位、不进读屏树、不接收指针）。触发钮 SHALL 锚定在**块可视盒**的坐标系
（块内容横滚时钮不动），且 SHALL 只对代码块存在——它挂在**无条件存在**的块级 slot 包装层上，
因此「折行口径下没有块内容器」不构成第二条规则。

全屏内容 SHALL 是该代码块的**整块源码**——`EditorState` 里该块的全部行，MUST NOT 随编辑器视口
截断（CM 只渲染视口附近的行，截断会让长块在全屏里读到一半而无路可走）。内容的呈现 SHALL 复用
文档内代码块的**同一份呈现口径**：行与头部条取既有 class（`cm-lp-codeblock-line` /
`cm-lp-codeblock-head`）、着色取既有着色实现的同一函数（`highlightCode`）与既有 token class
（`cm-lp-tok-*`），块的**首行**在该块带 `CodeMark`（即围栏块的起始围栏）时 SHALL 以头部条形态呈现
（既有口径：围栏行即头部条，尾围栏是普通代码行；缩进代码块没有围栏行，因此没有头部条）。浮层 MUST NOT 另写语言表、色值映射或行样式，MUST NOT 出现行号、
编辑入口或第三套文本布局。只读 SHALL 是结构性的（内容不在编辑器的 `contenteditable` 子树内、
不带事件监听），MUST NOT 以开关模拟；文本 SHALL 保持原生可选可复制（MUST NOT `user-select: none`）。

浮层内容 SHALL 按**当前** `editor.code_block_wrap` 口径呈现，MUST NOT 在浮层内引入第二个折行开关
或第三份折行状态：`false`（默认）时行不折行、超长行由浮层容器横向滚动到达；`true` 时行在浮层
栏内折行、MUST NOT 出现横向滚动。浮层容器 SHALL 由浮层自己的滚动容器承载双向滚动，滚动走**原生**
路径（滚轮 / 触控板 / 方向键），MUST NOT 为此新增统一键位表条目；浮层容器 MUST NOT 复用块级横滚
容器的 class 判据（`cm-lp-block-scroll`），以免浮层内的方向键被 widget 键路径接管。

每次打开遮罩时，浮层容器的初始滚动位置 SHALL 为原点（`scrollTop` 与 `scrollLeft` 均为 0），MUST NOT 继承上一次打开或此前任何一次滚动留下的位置——代码块 A 滚到中间后关闭，随后打开的代码块（含另一块含超长行的代码块）MUST 从最左、最上开始。

遮罩 SHALL 覆盖窗口内容区并定位在文档流之外（打开与关闭 MUST NOT 引起文档区几何变化），SHALL 是
模态层：`role="dialog"` + `aria-modal="true"`，打开即持有焦点，持焦期间 `editor` 作用域的键
MUST NOT 穿透到文档，`Tab` SHALL 留在遮罩内；读屏名 SHALL 由与文档内容器**同一份生成处**产出
（`Markdown 代码块 N`），MUST NOT 另写一份字面量。关闭路径 SHALL 有四条：`Esc`（遮罩上就地消费，
复用键位层 token 归一化，MUST NOT 为同一物理组合在统一键位表注册第二条绑定）、点击遮罩
（面板以外的区域）、再次执行 `code-block.toggle-fullscreen`（toggle）、焦点离开遮罩（`blur` 兜底，
MUST NOT 抢焦点）；四条 SHALL 回到同一个关闭实现，前三条关闭后焦点 SHALL 交还编辑器，
**且该交还 MUST NOT 改变编辑器的阅读位置**：关闭前后编辑器滚动容器的 `scrollTop` / `scrollLeft`
与当前渲染的行的文档位置 SHALL 逐值不变。交还 SHALL 走编辑器自身的滚动通道
（`readScrollPosition()` / `applyScrollPosition()`），本能力 MUST NOT 直接写滚动容器的滚动量。
`blur` 兜底路径 MUST NOT 写回位置——焦点去向由触发它的一方决定，本能力 MUST NOT 用旧位置把视口
拽回去。打开与关闭 SHALL NOT 改写文档（`EditorState.doc` 与磁盘文件逐字节不变，ADR 0003 §3），
SHALL NOT 改变选区或光标落点。文档代际变化（外部修改重载）时遮罩 SHALL 关闭且 MUST NOT 抢焦点
（视同 `blur` 兜底）——MUST NOT 留下「遮罩里是旧代码、文档里已是新代码」的状态。

遮罩与内容的样式 MUST 只取既有 design token（`--scrim` / `--preview-bg` / `--border` /
`--shadow-raise` / `--r10` / `--code-bg` / `--r8` 等），MUST NOT 新增 token 与组件级色值；
三主题（light / dark / eink）SHALL 由 token 体系自然成立，eink 按既有浮层规则（无阴影、
实心黑框升级线宽）。

#### Scenario: 打开、整块内容与四条关闭路径

- **WHEN** caret 在一块渲染态代码块内，执行 `code-block.toggle-fullscreen`；随后依次按四组动作验证：
  按 `Esc`、再次打开后点击面板以外的遮罩区域、再次打开后再执行一次同一命令、再次打开后把焦点移到
  遮罩之外
- **THEN** 每次打开时遮罩可见且内容渲染盒宽高非零；内容文本与**该块源码**逐字节一致，**包括位于
  文档视口之外的那些行**（长块尤其要判这一条）；四条路径都让遮罩从可见变为不可见；前三条关闭后
  焦点回到编辑器（随后的 `⌃D` 真的删掉一个字符）且阅读位置逐值不变（下一条 scenario）；
  `blur` 路径关闭且不抢焦点；全程文档内容与选区逐字节 / 逐值不变

#### Scenario: 关闭交还焦点不改变阅读位置

- **WHEN** 把编辑器滚到离文档顶超过一屏的位置、caret 留在视口之外，打开遮罩，再依次经 `Esc`、
  点击遮罩与再次执行同一命令三条路径各关闭一次
- **THEN** 每次关闭前后编辑器滚动容器的 `scrollTop` 与 `scrollLeft` 逐值相同，当前渲染的行的
  文档位置逐值相同（焦点回到编辑器不以移动视口为代价）；`blur` 兜底关闭不回写位置、也不把视口
  拽回旧位置

#### Scenario: 块外与 code 模式没有打开路径，块内与容器持焦有

- **WHEN** caret 落在正文段落里执行该命令；再打开一个非 md 文件（code 模式）执行同一命令；
  再把 caret 移进同一份 md 文档里的一块代码块执行一次；最后让该块的横滚容器持有焦点再执行一次
- **THEN** 前两次都不出现遮罩、事件不被消费（原样留给原生路径）、不出现任何提示；后两次都正常
  打开遮罩——正观测保证「不出现」不是恒真

#### Scenario: 折行两口径下的内容与横滚

- **WHEN** 默认配置（`editor.code_block_wrap = false`）下对一块含超长行的代码块打开遮罩，读内容
  容器的滚动几何；再以 `code_block_wrap = true` 打开同一块，读同一读数
- **THEN** 前者行不折行且内容容器横向可滚（`scrollWidth > clientWidth`，滚动后 `scrollLeft` 变化）；
  后者的行在浮层内折行且不出现横向滚动；两次的呈现口径与该配置下文档内的折行行为一致；浮层内
  不存在任何折行开关

#### Scenario: 遮罩持焦期间编辑键不穿透，文本仍可选

- **WHEN** 打开遮罩后依次按 `⌃D`、`⌃K`、`⌃A`、`Tab` 与若干字符键；随后在浮层内容上做一次文本选中
- **THEN** 文档内容与光标位置逐字节不变（编辑键不穿透，`Tab` 不把焦点送出遮罩），遮罩仍持有焦点；
  文本可被原生选中（只读是结构性的，不是「不可选」）

#### Scenario: 触发钮只对代码块存在，且静止态零足迹

- **WHEN** 打开一份含代码块与普通正文段落的 md 文档，在静止态读 DOM、读屏树与块几何；随后把指针
  移到该块的可视盒上；再对一份 `code_block_wrap = true` 的同一文档重复一次
- **THEN** 静止态：钮不可见（定位/绘制层面不存在，不进读屏树、不接收指针），块的渲染盒与不含它时
  逐值相同；hover 后钮出现在块可视盒右上角内侧；两种折行口径下钮都在（slot 层无条件存在）；
  块内容横滚时钮的位置不动

#### Scenario: 文档代际变化时遮罩退场

- **WHEN** 遮罩打开期间文档因外部修改重载（文档代际推进）
- **THEN** 遮罩关闭且不抢焦点（焦点去向由重载链路自身决定），不留「遮罩里是旧代码」的状态

#### Scenario: 每次打开的初始滚动位置为原点

- **WHEN** 在 `code_block_wrap = false` 下打开一块含超长行的代码块，把浮层容器横向与纵向都滚到非原点位置后关闭；再打开同一块或另一块含超长行的代码块
- **THEN** 每次打开时浮层容器的初始 `scrollTop` 与 `scrollLeft` 均为 0，MUST NOT 继承上一次打开时的滚动位置

### Requirement: 全屏内容的重建与性能边界

全屏内容的呈现 SHALL 来自该块的源码文本与既有着色实现，SHALL NOT 依赖编辑器当前已渲染的那部分
DOM（视口语义），因此 MUST NOT 出现「只显示文档视口内那几行」的截断。着色 SHALL 复用文档内
代码块使用的同一份实现与同一份语言表（单一来源），MUST NOT 为浮层另立第二份语言表或色值映射
（REVIEW.md 「同一语义两处真源」条）。

遮罩的 DOM SHALL 惰性建立（首次打开时建，MUST NOT 在文档打开路径上预建）；打开与关闭 MUST NOT
在键入路径与文档打开路径上新增解析或测量工作（ADR 0002 §6 的性能合同不因本能力放宽）。
打开动作 MUST NOT 触发全文档扫描——块定位 SHALL 复用与装饰层**同一发现范围**（视口有界）的
同一遍历；命令的块查找复用既有的「某位置是否属于代码块」判定，MUST NOT 另写一份语法树遍历。
打开成本 SHALL 与块源码长度成线性关系；本 change MUST NOT 新增任何字节读取路径（不调附件读取、
不动 Rust 侧）。

**内容规模 SHALL 以既有的单块着色上限（64 KiB）为界**（MUST NOT 为全屏另立新阈值）：
不超过上限的块以「行 + token」呈现；超过上限的块 SHALL 以**单块纯文本**呈现整块源码
（同一份源码、逐字节一致；不逐行建 DOM、不着色，行样式由浮层容器承担）。两种呈现都必须覆盖整块。

已知边界（如实记录，本版不做）：键盘入口只有命令、默认不绑键（用户经 `[keys]` 绑定后生效），
鼠标入口是 hover 触发钮；**超过 64 KiB 的块在浮层里的观感与文档内不同**（文档内仍是逐行排版、
只是不着色，浮层退化为单块纯文本）；浮层内没有行号、搜索、跳转与多块导航（「上一块 / 下一块」）；
浮层内的滚动手感与长块观感归 dogfood 验收。

#### Scenario: 文档打开路径零新增

- **WHEN** 打开一份含多块代码块的文档但一次都不执行 `code-block.toggle-fullscreen`，读 DOM
- **THEN** 文档的 DOM 里不存在全屏遮罩节点（惰性建立）；打开路径的解析与测量工作与本能力引入前
  一致

#### Scenario: 定位不触发全文档扫描

- **WHEN** 在一份大文档中部的一块代码块内执行 `code-block.toggle-fullscreen`
- **THEN** 块定位经与装饰层同一份视口有界的遍历完成（无全文档扫描），遮罩正常打开

#### Scenario: 超限块以单块纯文本呈现整块

- **WHEN** 对一块源码超过单块着色上限（64 KiB）的代码块执行该命令，读浮层内容的文本与其节点数
- **THEN** 文本与整块源码逐字节一致（含超出文档视口的行）；内容节点数有界、不随行数线性增长
  （未逐行建 DOM）；该块在文档内的既有呈现与折行口径不受影响

### Requirement: 光标可见位置与替换块指针入口

本条把既有「光标或选区触及的结构 SHALL 显露源码」口径落到 frontmatter，并补齐一直缺失的
**光标几何**不变量——它是 `docs/specs/editor-caret.md` 的 C1–C5 在 md 模式下的可验证表述。

md 模式下，编辑器自绘的光标矩形（`drawSelection()` 的 `.cm-cursor`）SHALL 落在一条**可见
文本行**的几何范围内，其高度 MUST 等于该行行盒的高度（同一字形度量下，容差 ±1px）。光标
矩形 MUST NOT 取任何被块级 replace 装饰覆盖的源范围的总高度——该范围可跨多行，其替换面
（frontmatter properties、块级公式、mermaid 图表）的高度与行高没有对应关系。若光标位置没有
任何可见文本行承载（位置落在渲染态替换块的内部或边界），系统 SHALL 在绘制前二选一：显露该
块的源码、使光标所在源行可见，或把光标移到相邻的可见文本位置；MUST NOT 在替换块的渲染面上
绘制光标。

渲染态的块级 replace 面 MUST 消费指针按下事件（MUST NOT 让原生选区滞留在
`contenteditable=false` 岛边缘），并按点击面是否有对应源码分流：有对应源码的渲染面
（frontmatter 的 properties 盒）SHALL 显露该块源码，并把空光标放在点击位置对应的源行内；
没有对应源码的合成面（折叠进 frontmatter 的 doc-title、纯装饰 padding）SHALL 只把焦点交给
编辑器，并按本条的初始光标规则把光标规范化到可见位置。任何入口 MUST NOT 改写文档
（ADR 0003 §3）。

frontmatter 块的显露判据 SHALL 与 callout 行 / 标准链接同族：选区与块源码范围**严格重叠**
即显露（`touchesSource` 口径），判据选区 MUST 取 M259 的按压快照（按压期间用按下瞬间的选区，
MUST NOT 取按压中的活选区）。空光标停在块边界、与块范围相接但无重叠时，系统 SHALL 先按本条
的初始光标规则把它规范化到可见文本位置（有正文行 → 正文首行；无 → 块内），规范化后落在
块内时按严格重叠显露；边界本身 MUST NOT 成为停留在渲染态替换块上的光标。随该口径落地，
frontmatter「选中整块时只换底色」的 selected 态 SHALL 退场（严格重叠一旦成立 widget 就
撤下，该态不可达）。

以 frontmatter 开头的 md 文档装载后，初始空光标 SHALL 位于该块之后的第一条可见文本行行首
（存在时）；不存在正文行时，编辑器获得焦点后 SHALL 显露 frontmatter 源码并把光标放到块内
可见源行。编辑器获得焦点、或已聚焦时装载新文档之后，若当前空光标位于已渲染 frontmatter 块的
边界上，系统 SHALL 按本条的规则把光标规范化到可见文本位置（有正文行 → 正文首行；无 → 块内
显露）；MUST NOT 在聚焦后留下覆盖替换块高度的光标矩形。

除上述入口外，任何事务（含 `editor.goto-line` 的行首落点、程序化选区）把空光标放到已渲染
frontmatter 块的边界上时，系统 SHALL 同样按本条的规则规范化（有正文行 → 正文首行；无 →
块内显露；垂直移动事务按下一步处理）；装载事务除外——它由装载路径显式处理。MUST NOT 让
边界光标停留在渲染态替换块上。

垂直移动（↑↓ / ⌃P⌃N，含扩选）跨越块级 replace 时，落点 SHALL 是行进方向上的**最近可见
源码行**（钳制进块内并显露出该块），MUST NOT 停在渲染态替换块的边界上；同时 MUST NOT 一次
跨过整块（M110 的既有意图保留：块不被一步跳过）。

#### Scenario: 点击 properties 盒显露源码且光标为正常行高

- **WHEN** md 文档以含多个字段的 frontmatter 开头、正文另有内容，光标先在正文中（渲染态），
  指针点击 properties 盒的上 / 中 / 下任意位置
- **THEN** properties 盒与折叠的 doc-title 一起让位、frontmatter 原文上屏，空光标落在点击
  位置对应的 YAML 源行内；`.cm-cursor` 的高度等于该源行行盒的高度（±1px），不等于点击前
  properties 盒 + doc-title 的总高度；`EditorState.doc` 与磁盘文件逐字节不变

#### Scenario: 点击 doc-title / padding 只聚焦

- **WHEN** 同上文档带 doc-title（有文件路径）、且空光标停在 frontmatter 块的边界上（`fm.from` /
  `fm.to`——装载复位或程序化落点的结果），指针点击 doc-title 的标题行、meta 行或
  frontmatter 块 outer 的纯装饰 padding
- **THEN** properties 盒与 doc-title 保持渲染，空光标规范化到 frontmatter 之后第一条可见
  正文行行首（没有正文行时显露 frontmatter 源码并把光标放到块内）；`.cm-cursor` 高度等于
  所在可见行的行盒高度（±1px）；MUST NOT 出现覆盖替换块高度的光标矩形；文档逐字节不变。
  光标本来就在别的可见行上时，合成面点击 MUST NOT 挪动它（规范化只针对边界光标）

#### Scenario: 装载与聚焦不留下替换块光标

- **WHEN** 打开一份以 frontmatter 开头的 md 文件（含只有 frontmatter、没有正文的文档），
  随后使编辑器获得焦点（点击正文 / Tab / 浮层关闭交还焦点），编辑器已聚焦时装载新文档，
  或已聚焦时切标签到一份只有 frontmatter 的文档
- **THEN** 有正文行时空光标在最前的可见正文行行首，无正文行时 frontmatter 显露为源码、
  光标落在块内可见源行；两种形态下 `.cm-cursor` 的高度都只等于所在可见源行的行盒高度，
  MUST NOT 等于 properties 盒 / doc-title 的总高度；文档逐字节不变

#### Scenario: 选区触及 frontmatter 即显露

- **WHEN** 选区经拖拽、键盘扩选或程序化设置覆盖 frontmatter 块的一部分或全部（含只有部分
  重叠）
- **THEN** 该块显露为源码（properties 盒与折叠的 doc-title 一起让位），选区底色按既有选区
  口径覆盖；选区折叠回正文、不再与块范围重叠后恢复 properties 渲染；两种状态下
  `EditorState.doc` 与磁盘文件逐字节不变

#### Scenario: 键盘垂直移动进入替换块落在可见源码行

- **WHEN** 光标位于 frontmatter 之后的第一条正文行（或块级公式 / mermaid 图表之后的正文行），
  按 ↑ / ⌃P（以及光标在块上方时按 ↓ / ⌃N 进入该块）
- **THEN** 光标不落在渲染态替换块的边界上：该块显露为源码，光标落在行进方向上最近的可见
  源码行；`.cm-cursor` 高度等于该行行盒的高度（±1px）；MUST NOT 一次跨过整块；文档逐字节
  不变

### Requirement: 全屏浮层窄内容的水平居中

代码块全屏遮罩的内容容器在其自然宽**小于**浮层可用宽时 SHALL 水平居中（内容盒相对面板内边距盒的
左右余量相等），MUST NOT 贴左；自然宽不小于可用宽时行为 MUST NOT 改变（宽度钳到可用宽、左余量为 0，
超长行仍由壳横向滚动到达）。折行口径（`editor.code_block_wrap = true`，内容宽 100%）MUST NOT 因居中
改变行宽或引入横向滚动。表格全屏由「面板壳按内容收缩 + 遮罩 flex 居中」承担同一视觉结果，本条款
MUST NOT 改变其面板几何。实现 SHALL 只取既有布局手段（`margin-inline: auto` 一类），MUST NOT 新增
token、内边距或第二套宽度规则。

#### Scenario: 窄代码块居中

- **WHEN** 打开一个自然宽明显窄于浮层可用宽的代码块全屏遮罩（例如缩进代码块的两行短文本）
- **THEN** 内容盒两侧余量相等（差 ≤1px），内容的底板 / 圆角 / 字体形态不变

#### Scenario: 宽代码块与折行档行为不变

- **WHEN** 打开一个含超长行的代码块（不折行档）；随后在折行档打开同一块
- **THEN** 前者内容宽度不缩、左余量为 0、壳横向可滚（`scrollWidth > clientWidth`）；后者内容按壳宽折行、无横向滚动

### Requirement: 图片引用钮的可见性双向跟随指针

对任意已渲染出 `<img>` 的图片引用（标准 Markdown `![alt](target)` 与 Obsidian 方言
`![[target]]` 两种形态），图片引用钮的可见性 SHALL 双向跟随指针：

- 指针进入该图片的**挂载盒**（贴住图片自身宽度的 `.cm-lp-image-box`）时，钮 SHALL 在该盒处于
  悬停态的同一拍内变为可见（`opacity: 1`、`visibility: visible`）；
- 指针离开该盒时，钮 SHALL 在淡出过渡结束后回到静止态——不可见、不占位、不进读屏树、
  不可聚焦、不接收指针。

可见性 SHALL 由指针的**当前命中**决定，MUST NOT 依赖「指针曾经到过」的历史状态：指针在盒外时，
钮 MUST NOT 仍处于可见态或仍在读屏树里。

判据 SHALL 分三态读（静止态 / 悬停态 / 指针移开后），MUST NOT 只读悬停态——只读悬停态无法
区分「本次悬停让钮出现」与「钮从更早的悬停一直亮着」（后者在指针的移动事件整批不投递时成立，
是实测过的假绿形态，见 change `image-hover-quote-btn-oct24` 的 design D2）。

本条款不改变既有形态口径：静止态零足迹、形态来自共享类 `.lumir-block-trigger`、位置 class 只承担
偏移（`.lumir-image-quote-trigger` 贴图片右下角内侧），均由既有条款与视觉场景负责。

#### Scenario: 位图的三态读数

- **WHEN** 打开一份含已渲染位图引用的文档，依次读取静止态、指针进入图片挂载盒后、指针离开该盒后
  三个时点的钮状态（计算样式 + 读屏树在场性）
- **THEN** 静止态钮不可见且不在读屏树；指针进入后钮可见且带读屏名（「摘录到对话」D370）；
  指针离开后钮重新不可见、不在读屏树

#### Scenario: svg 的三态读数

- **WHEN** 对文档里一张渲染为 `<img>` 的 svg 引用重复同一组三个时点的读数
- **THEN** 三个时点的读数与位图那张逐项同形（svg 与位图在预览层是同一条渲染路径，钮的形态与
  出现时机 MUST NOT 按扩展名分叉）

#### Scenario: 占位与加载态的负向（既有条款的配对正观测）

- **WHEN** 同一文档里另有一张读取失败的引用（占位块，没有 `<img>`），指针悬停该占位
- **THEN** 它没有引用钮；同文档里三张终态图片各有一颗钮——「没有钮」不是选择器写错的结果

### Requirement: 全屏遮罩内的文本可选中可复制

表格全屏与代码块全屏的遮罩内容 SHALL 是**原生可选文本**：遮罩、内容容器与其中全部后代的计算
`user-select` MUST NOT 为 `none`；内容容器 SHALL 显式声明 `user-select: text`（MUST NOT 依赖从祖先
继承来的默认值——那会让「可选」在任意祖先加上 `user-select: none` 时静默失效）。鼠标拖选 SHALL 在
遮罩内容内建立 DOM 选区，跨 cell、跨行的拖选同样成立；选中后经系统的复制动作 SHALL 得到该选区文本，
口径是**浏览器原生纯文本**（本能力 MUST NOT 为全屏另立 Markdown / TSV 之类的序列化格式）。

**选中的视觉反馈 SHALL 可辨**：遮罩内的选区带与遮罩底色的对比 MUST NOT 弱于编辑器内既有选区带
（`--sel-band`）与正文底色的对比；取值 SHALL 来自既有 design token，MUST NOT 新增色值。这一条与上一段
是两件事——「选区建立了」不等于「用户看得见」：应用里编辑器那段看得见的选中是 CM 自绘的
（`.cm-selectionBackground`），而遮罩只能靠原生 `::selection` 显示，两处的对比口径必须对齐。

遮罩持有焦点期间，`⌘A` SHALL 选中遮罩内容（表格 = 快照容器，代码块 = 内容容器）；选区 MUST NOT
落到遮罩之外（应用 chrome 与蒙层之后的编辑器正文 MUST NOT 进入选区），MUST NOT 移动焦点，MUST NOT
改变编辑器的选区状态。该键 MUST NOT 写进统一键位表——表的不变量是「一个 token 一条绑定」，同 token
的第二条绑定会被构造期拒绝（`Cmd-a` 已归 `editor.select-all`）；由遮罩就地消费，与既有 `Esc` 同一
先例（`Esc` 同被 `editor.widget-escape` 占用，遮罩仍就地消费）。遮罩内的就地键不参与 `[keys]` 重绑，
与 `Esc` 同款，是既有先例的延续。

Edit 菜单的「全选」项（原生加速键已让出，点击经菜单事件回到前端）在遮罩持焦时 SHALL 与 `⌘A`
**同一落面**——MUST NOT 出现「键盘选遮罩内容、菜单选蒙层后正文」的两套结果。

既有四条关闭路径（`Esc`、点击遮罩、再次执行同一 toggle、焦点离开的 `blur` 兜底）在存在选区时 SHALL
逐条不变；关闭之后 MUST NOT 残留可被复制动作取到的遮罩文本。打开、选中与复制 MUST NOT 改写文档
（`EditorState.doc` 与磁盘文件逐字节不变）与会话留存（ADR 0003 §3）。

#### Scenario: 键盘全选落在遮罩内

- **WHEN** 打开一张表（或一个代码块）的全屏遮罩，随后按 `⌘A`
- **THEN** 选区非空且锚点落在遮罩的内容容器内；焦点仍在遮罩上；选区**不含**遮罩之外的应用 chrome
  与编辑器正文（这条负向判据与该场景同批断言：只判「非空」会在「选中整页」上假绿）

#### Scenario: 复制得到遮罩内的文本

- **WHEN** 在遮罩内用鼠标跨 cell 选中一段表格文本，随后执行系统的复制动作
- **THEN** 复制结果与遮罩内可见的选中文本一致；文档内容与磁盘文件逐字节不变

#### Scenario: 选中态在遮罩底色上可辨

- **WHEN** 在遮罩内拖选一段表格文本（light / dark / eink 三主题各一次）
- **THEN** 选中区域出现与遮罩底色可辨的选区带，其对比不低于编辑器内既有选区带与正文底色的对比；
  选中区内的文字仍可辨；不新增任何色值（取既有 token）

#### Scenario: 菜单「全选」与键盘同一落面

- **WHEN** 遮罩打开且持焦时，从 Edit 菜单点击「全选」
- **THEN** 选区落在遮罩内容上（与 `⌘A` 的结果同形），MUST NOT 选中蒙层之后的编辑器正文

#### Scenario: 选中之后退出路径不变

- **WHEN** 遮罩内已有选区时，依次验证 `Esc`、点击遮罩、再次执行同一 toggle
- **THEN** 三条路径都关闭遮罩，焦点按既有口径交还编辑器；关闭后执行复制 MUST NOT 取到遮罩里的旧文本

#### Scenario: 只读不改文档

- **WHEN** 在遮罩内全选并复制
- **THEN** `EditorState.doc` 与磁盘文件逐字节不变、会话留存无写入、不触发任何保存或投递

### Requirement: 指针选区的语法包裹外扩

md 模式下，指针（主键）产生的**非空选区在指针手势结束时**（拖选松开、双击完成），系统 SHALL
把该选区外扩到被完整覆盖的渲染态构造的**源码范围**（节点范围：标题的 `#` 定界串与其文字、
强调系的两侧定界符与其内容、链接的 `[label](target)` 整条）：当且仅当选区完整覆盖该构造的
**全部渲染文本**（首尾空白不计——判据取该构造第一个 / 最后一个可见非空白字符）、而该构造的
语法定界字符不全在选区内时，选区 SHALL 外扩到这个源码范围；渲染文本只被部分覆盖时 MUST NOT
外扩。外扩 SHALL 逐层进行至不动点（嵌套构造由内向外）；选区已包含全部定界字符时 MUST NOT
改变（幂等）。

外扩后该源码范围 MUST 全部上屏并全部落在选区内：这一条由既有显露判据的前置条件送出——标题行被
选区触及（M297 的行级口径）、强调节点与选区相接（M168 的含端点口径）、链接与选区严格重叠
（M145），三者在「选区覆盖节点可见文本」时必然命中。外扩目标 MUST NOT 取显露判据的**扫描范围**
（标题的行级判据是整行）——撤下装饰后上屏的只有该构造节点的字符，行首缩进与引用前缀 `> ` 属于
别的构造，MUST NOT 被本条吞进选区。

本条覆盖的构造是**封闭集合**：ATX 标题（`#`…`######` 定界串与紧随的一个空格、闭合 `#` 串）、
强调系（`**` / `__` / `*` / `_` / `~~`，含 `***` 与嵌套）、标准 Markdown 链接
（`[label](target)` 与角括号字面链接）。行内代码、列表标记、引用前缀与 callout 标记、wikilink、
图片与附件、块级公式、mermaid、frontmatter、分隔线 MUST NOT 被外扩覆盖：它们的标记在渲染态要么
本就可见（行内代码的反引号），要么没有与本条相同的「完整源码上屏且全部进入选区」前置条件，要么
没有可拖选的渲染文本。普通 wikilink 按 wikilink-navigation 的编辑态合同显露源码，但**显露不等于外扩**：
其指针选区 MUST 保持用户实际拖选的范围，`[[` / `]]` 不得因源码显露而被并入。

外扩 MUST NOT 改写文档（ADR 0003 §3）。外扩 SHALL 与按压窗口的关闭落在同一事务、同一绘制帧：
被显露出来的语法字符 MUST 同时显示选中底色（兑现「选区可见范围 MUST 等于编辑器选区范围」）；
按压窗口内（拖拽进行中）MUST NOT 外扩——拖拽期间的落点判定不得跨布局（M259）。

外扩只适用于指针产生的选区：键盘扩选、程序化设置选区与装载事务 MUST NOT 被隐式外扩。三击产生
的整行选区已经是整行源码范围，外扩在本条下是空操作；grid 表格 cell 内的三击是例外：只选中该 cell 的内容区间（⚠ 裁决点 7，推荐项；
不是整行源码——整行源码含隐藏管道符，随后的键入会让该行少一列）。跨 cell 的指针选区（拖选、⇧点击）的
形状是 cell 矩形（「选区形状：线性范围与 cell 矩形」），MUST NOT 进入本条外扩：矩形以整格为单位，
不存在「渲染文本完整覆盖、定界符不在选区内」的部分态。code 模式没有 live preview 装饰层，本条
不适用。只读会话（`EditorState.readOnly`，含 vault 外只读打开）MUST NOT 外扩：只读面不承载
「选中后要编辑」的语义，外扩只会把用户没有选择的定界符带进复制 / 摘录；门控在指针接线的
`view.state.readOnly` 一处。M539 的隐藏尾标光标修正只作用于空光标，与本条的非空选区互不相交，
两条判据 MUST NOT 合并或互相替代。

#### Scenario: 拖选整个标题后松开

- **WHEN** md 文档含一行 `## Why the Order Is Fixed`（渲染态只显示标题文字、`##` 隐藏），
  指针从标题文字的第一个字拖到最后一个字、松开
- **THEN** 松开后 `EditorState.selection` 覆盖该标题节点的源码范围（含 `##` 与紧随的空格）：
  `##` 上屏且带选中底色；`doc.sliceString(selection)` 以 `## ` 开头；`EditorState.doc` 与
  磁盘文件逐字节不变

#### Scenario: 拖选粗体 / 斜体 / 删除线的全部文字

- **WHEN** 文档含 `**粗体**`、`*斜体*`、`~~删除线~~`，指针分别拖选每处渲染文本的全部字符后松开
- **THEN** 三次松开后选区都覆盖对应构造的完整源码（含两侧定界符）；摘录到对话时卡片原文分别以
  `**`、`*`、`~~` 包裹；上屏的定界符全部带选中底色；文档逐字节不变

#### Scenario: 嵌套构造由内向外外扩到最外层

- **WHEN** 文档含 `***粗斜体***`（或链接 label 内含粗体 `[**粗体**](u)`），指针拖选最内层渲染
  文本的全部字符后松开
- **THEN** 选区外扩到最外层构造的源码范围（`***…***` 整段；链接则整条 `[**粗体**](u)`），
  中间层不被遗漏；文档逐字节不变

#### Scenario: 只覆盖一部分时保持原样

- **WHEN** 文档含 `## 一个较长的标题`，指针只拖选「一个较长的」这几字后松开；另一组输入里
  指针只拖选 `**粗体**` 中的第一个字
- **THEN** 两种情况下选区都保持用户拖出的范围、不外扩；复制 / 摘录得到的就是这几字的纯文本；
  `##` 与 `**` 因显露规则上屏但不在选区内；文档逐字节不变

#### Scenario: 拖拽过程中不外扩，松开同一帧完成外扩与显露

- **WHEN** 指针在标题文字上按下并拖动，尚未松开；随后松开
- **THEN** 松开前：选区只覆盖渲染文本、`##` 仍隐藏（按压期间的布局不变）；
  松开后：同一绘制帧内选区覆盖 `##` 且 `##` 上屏并被选中底色覆盖——MUST NOT 出现
  「标记已上屏、但尚未进入选区」的稳定中间态；文档逐字节不变

#### Scenario: 双击与三击的口径

- **WHEN** 双击 `**粗体词**` 中的词；另一组输入里三击同一行
- **THEN** 双击后选区外扩到 `**粗体词**`（词恰好是全部渲染文本时）；三击后选区就是整行源码
  （本来就含该行的定界符），不发生变化；两种输入下文档逐字节不变
- **AND** 在 grid 表格 cell 内三击时，选区是该 cell 的内容区间（不含两侧对齐空白与隐藏管道符），
  形状为线性范围；文档逐字节不变

#### Scenario: 封闭集合之外的构造不外扩

- **WHEN** 分别拖选行内代码 `` `code` `` 的全部文字与列表项 `- 条目` 的渲染文字，松开
- **THEN** 两次选区都保持用户拖出的范围：不把反引号或 `- ` 并入；文档逐字节不变

#### Scenario: wikilink 第一次点击显露、第二次拖选但不外扩

- **WHEN** 指针先用无修饰主键点击 wikilink `[[note|显示名]]` 使完整源码显露，再在第二次手势中
  拖选全部显示名后松开
- **THEN** 第二次选区保持显示名对应的源码范围，不把 `[[note|` 或 `]]` 并入；完整 wikilink 源码因选区触及而持续上屏，
  只有实际选中的显示名带选中底色；文档逐字节不变

#### Scenario: 渲染 widget 上的首次 drag 不冒充 alias 拖选

- **WHEN** 指针在尚未显露的 wikilink widget 上按下、拖过显示名并松开
- **THEN** 该手势只进入源码并在 mouseup 后保持空光标，不把首次 drag 当成已成立的 alias 选区；
  只有随后在已显露源码上的第二次拖选才产生精确选区；文档逐字节不变

#### Scenario: 键盘与程序化选区不被隐式外扩

- **WHEN** 用键盘扩选（shift+方向键 / ⌃⇧N 一类）把选区扩到恰好覆盖 `**粗体**` 的全部渲染文本；
  另一组输入里程序化把选区设为同一范围
- **THEN** 两种情况下选区都不自动外扩（保持用户 / 程序给出的范围）；只有指针手势结束时才触发
  外扩；文档逐字节不变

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

### Requirement: 跨 replace 装饰的跨行删除

任意落到浏览器原生路径的**跨行合并**删除——空光标在行尾的 forward Delete（吸收下一行），或在行首的 Backspace / `⌘⌫`（吸收本行）——SHALL 只删除两端之间那一个换行。被吸收行的其他源码 MUST 逐字节保留，包括 replace widget 覆盖的源片段（列表 marker、`[[wikilink]]`、行内 `$公式$`、链接尾标）与隐藏的源码标记（`**`、`#`、`>`）；MUST NOT 把渲染层显示文本（marker glyph `–` / `◦`、wikilink label、公式渲染文本、链接尾标 `→`）写进文档，MUST NOT 因浏览器重建行 DOM 而拆行或增删换行。

接管判据 SHALL 只读 `EditorState`（空光标、恰在行边界、被吸收一侧确有行），MUST NOT 检测 widget 类型、replace 装饰数量或 DOM/AX 的文本形状，也 MUST NOT 按显示字形猜编辑意图（与「DOM/AX 不是文档真源」同源）。因此纯文本行的事务结果 MUST 与原生删除逐字节相同，新增 widget 类型自然落在类内、不需要逐类登记。

一次跨行删除 MUST 是一个撤销步：一次 undo 恢复删除前文档与选区，一次 redo 恢复删除后状态。dirty MUST 继续按当前文档与 `cleanDoc` 逐字比较；显式保存载荷 MUST 逐字等于当前 `EditorState.doc`。IME 组合期删除、只读会话与多区间选区 MUST NOT 被本接管改变；**行内（不跨行）折叠光标的无修饰 Backspace** 改由「折叠光标的字素步长前删」接管（M860：与 `⌃H` / `⌃D` 同一份字素核），**非空选区删除**与普通键入替换改由「跨渲染隐藏区的非空选区编辑」接管。跨行删除的专项不变量见 `docs/specs/lists.md` L7；**非空选区删除**与普通键入替换的判据见本 requirement 与 `src/editor.ts` 的闸门注释（L7 的适用范围段已同步指向本条）。

#### Scenario: 列表 marker 行被吸收

- **GIVEN** 文档为 `alpha\n- item\n`（或 `+` / `*` / 有序 / 任务项 / 嵌套项的同类形态），且下一行渲染了列表 marker widget
- **WHEN** 光标在 `alpha` 行尾按 forward Delete（或在本行行首按 Backspace / `⌘⌫`）
- **THEN** 文档变为 `alpha- item\n`（源码逐字节合并），MUST NOT 出现 `–` / `◦` 字形或额外换行
- **AND** 一次 undo 精确恢复删除前文档与选区；`⌘S` 的落盘全文等于当前 `EditorState.doc`

#### Scenario: wikilink 与行内公式行被吸收

- **GIVEN** 文档为 `alpha\nb [[x]] c\n` 或 `alpha\n$x$\n`，且 wikilink / 行内公式以 replace widget 渲染
- **WHEN** 在同一行边界按 Delete / Backspace / `⌘⌫` 合并两行
- **THEN** 文档分别变为 `alphab [[x]] c\n` 与 `alpha$x$\n`——widget 的源片段保留，显示文本不进入源码
- **AND** 一次 undo 恢复原文档；保存载荷逐字等于 `EditorState.doc`

#### Scenario: 普通行与行内删除不受影响

- **GIVEN** 相邻两行都是无 replace 装饰的普通文本（或 lazy continuation 行）
- **WHEN** 在行边界执行 Delete / Backspace / `⌘⌫`
- **THEN** 结果与浏览器原生删除逐字节相同（只少一个换行）
- **AND** 行内（不跨行）折叠光标 Backspace 的字素步长见「折叠光标的字素步长前删」；IME 组合期删除与修饰键变体保持既有路径；非空选区删除见「跨渲染隐藏区的非空选区编辑」

### Requirement: 跨渲染隐藏区的非空选区编辑

本 requirement 管**线性形状**的非空选区（形状判定见「选区形状：线性范围与 cell 矩形」：段落、列表、引用等线性内容里的选区，grid 表格同一 cell 内的选区，以及把整张表完整包进来的选区）。选区两端落在同一 grid 表的不同 cell、或跨过 grid 表格边界时，形状含 cell 矩形，编辑归「cell 矩形选区上的编辑」，MUST NOT 按本条做源码精确删除——那会把隐藏管道符一并删掉、让该行少一列（2026-12-09 真机现场：`| cx | d |` 里 `⇧→` ×3 后键入 `Q` 写成 `| Q d |`）。

线性形状下，任意删除类输入（Backspace / Delete、词删除、行删除变体）**与普通键入（`insertText`）**在 `EditorState` 存在**非空选区**时 SHALL NOT 落到浏览器原生编辑路径。编辑器 MUST `preventDefault` 并按**（归一后的）线性选区**dispatch 一个显式事务——端点落在 grid 表格行首 / 行尾管道之外或行首缩进 / 容器前缀上时，`state.selection` 已按「选区形状：线性范围与 cell 矩形」归一为钳进 cell 之后的区间，因此这个区间就是 `state.selection`。下文的 `from` / `to` 指这个区间：删除时文档结果 MUST 恰好等于 `doc.slice(0, from) + doc.slice(to)`（多区间时为各区间依次删除）；键入替换时 MUST 恰好等于 `doc.slice(0, from) + text + doc.slice(to)`，光标落在插入文本之后。MUST NOT 把 replace 装饰的渲染文本（表格 cell 文本、列表 marker glyph、wikilink label、公式渲染文本）写进文档，MUST NOT 因选区端点落在隐藏区间而拆行、吞管道符、吃掉选区前的对齐空白或删掉选区之外的源码。IME 组合（`insertCompositionText`）、粘贴（`insertFromPaste`）与拼写替换不在此列，语义保持既有路径。

接管判据 SHALL 只读 `EditorState`（选区非空、删除类 inputType 或 `insertText`，以及由源码结构派生的选区形状），MUST NOT 检测 widget 类型、replace 装饰数量或 DOM/AX 的文本形状，也 MUST NOT 按渲染形状猜删除粒度——删除粒度只由选区形状决定（线性形状按源码字节，cell 矩形按 cell 内容区间，见「选区形状：线性范围与 cell 矩形」），形状只读表格模型的行、slot 与内容区间，不读渲染层。**部件无关的准确含义**：同一份源码与同一 `state.selection`，无论 replace 装饰是否在场、以何种 DOM 呈现，编辑结果 MUST 逐字节相同；它不等于「表格与段落给出同一结果」——两者的源码结构不同，形状不同，结果按形状不同；**组合期 MUST NOT 被本接管**：从 `compositionstart` 到 `compositionend`（含尚未产生组合改动的窗口，编辑器实现判据为 `view.compositionStarted`）与 `event.isComposing` 为真的输入一律交回编辑器的组合处理；方向（正向 / 反向选区）与输入类型（Delete / Backspace / 词 / 行删除）MUST 不改变合同。普通单区间选区的字节结果 MUST 与原生删除 / 键入相同；IME 组合期、只读会话与多区间选区 MUST 保持既有语义（只读不生效、组合期交还输入法、多区间按 state 逐区间编辑）。

一次选区编辑 MUST 是一个撤销步：一次 undo 恢复编辑前文档（与选区），一次 redo 恢复编辑后状态。dirty MUST 按当前文档与 `cleanDoc` 逐字比较；显式保存载荷 MUST 逐字等于当前 `EditorState.doc`。

#### Scenario: 表格跨行选区删除

- **GIVEN** 文档为 `| a | b |\n| --- | --- |\n| c | d |\n`，且表格以 grid 渲染、分隔行整行被 replace 覆盖
- **WHEN** 选区覆盖 `[2,32)`（表头 cell 内容到数据行末管道）并按 Backspace 或 Delete
- **THEN** 选区形状是覆盖表头行与数据行、两列的 cell 矩形，编辑归「cell 矩形选区上的编辑」：文档变为 `|  |  |\n| --- | --- |\n|  |  |\n`——四个 cell 的内容被清空，管道符、对齐空白、分隔行与列数逐字节保留；MUST NOT 按源码区间删成 `| |\n`（本 requirement 旧口径），也 MUST NOT 出现 `| \n|\n` 一类被重建的表格行
- **AND** 一次 undo 恢复原文；`⌘S` 的落盘全文等于当前 `EditorState.doc`

#### Scenario: 混合列表与 marker 内部端点

- **GIVEN** 文档为 `- a\n- b\n\n1. c\n`，有序项 marker 以 replace widget 隐藏
- **WHEN** 选区为 `[3,9)`（bullet 内容中间到有序项行首）或 `[2,10)`（终点落在 marker 内部）并按 Backspace
- **THEN** 文档分别变为 `- a1. c\n` 与 `- . c\n`（源码精确删除，MUST NOT 多出换行或丢空格）
- **AND** 反向选区（head < anchor）得到同一文档结果与同一落点

#### Scenario: 表格跨 cell 选区键入替换（M855 finding）

- **GIVEN** 文档为 `| a | b |\n| --- | --- |\n| c | d |\n`，数据行选区为 `[26,30)`（`c` + 空格 + 隐藏管道 + 空格，head 落在 `d` 所在 cell）
- **WHEN** 直接键入 `Q`
- **THEN** 选区形状是 `c`、`d` 两格的 cell 矩形：文档变为 `| a | b |\n| --- | --- |\n| Q |  |\n`——左上格内容换成 `Q`、另一格清空，管道符与列数不变；MUST NOT 得到 `| Qd |`（本 requirement 旧口径，行少一列），也 MUST NOT 吃掉 cell 对齐空白（WebKit 原生路径会得到 `|Qd |`）
- **AND** 光标落在 `Q` 之后；一次 undo 恢复原文与选区；`⌘S` 的落盘全文等于当前 `EditorState.doc`

#### Scenario: 普通选区、只读与 IME 不受影响

- **GIVEN** 无 replace 装饰的普通文本，或外部只读会话，或 IME 组合期
- **WHEN** 执行删除类输入
- **THEN** 普通选区的字节结果与原生删除相同；只读会话不产生文档变更；组合期删除交还输入法既有路径

#### Scenario: 线性内容的选区编辑不随形状原则改变

- **GIVEN** 文档含段落、无序 / 有序 / 嵌套列表、引用与 callout（含引用里的列表），且不含 grid 表格；另一组输入是同一份内容加一张表，但选区两端都在表格之外、也不包住表格
- **WHEN** 在这些内容上建立任意非空选区（含端点落在列表 marker、引用前缀、wikilink 等隐藏区间内部的选区）并键入或删除
- **THEN** 文档结果与本 requirement 的源码精确口径逐字节相同（`doc.slice(0, from) + text + doc.slice(to)`），选中呈现与修订前逐字符相同；形状判定对这些输入恒为线性范围，不产生 cell 矩形

### Requirement: 表格 cell 内的原生键入与单字符删除

折叠光标落在 grid 表格 cell 的 slot 内时，浏览器原生路径的键入与单字符删除 SHALL 只改被点中的源字节：键入在光标处插入且 MUST NOT 改到相邻源字节（包括 cell 首尾的对齐空白与隐藏管道符）；Backspace MUST 只删光标前的一个源字节、Delete MUST 只删光标后的一个源字节，字素簇口径与 `⌃H` / `⌃D` 相同。MUST NOT 跨过隐藏管道符、换行或分隔行，MUST NOT 把渲染态 cell 文本 / 对齐空白 / 表格结构写回源码。

接管判据 SHALL 只读 `EditorState`（单折叠光标 + cell 归属），MUST NOT 检测 DOM / AX 的文本形状、MUST NOT 按字符类型或渲染字形猜编辑意图，也 MUST NOT 引入第二套 caret 模型——cell 归属、slot 与内容区间 MUST 复用 `src/cell-geometry.ts` 的既有纯位置判定（与 ⌃E / 删除命令同一份）。因此结果在两引擎上 SHALL 逐字节一致：chromium 的原生路径本来就正确，WebKit 的原生 target range 会跨过零宽 replace 覆盖的隐藏源码（M842 现场），接管后两者同合同。

一次键入或删除 MUST 是一个撤销步：一次 undo 恢复编辑前文档与选区，一次 redo 恢复编辑后状态。dirty MUST 继续按当前文档与 `cleanDoc` 逐字比较；显式保存载荷 MUST 逐字等于当前 `EditorState.doc`。非空选区（同一 cell 内的选区归「跨渲染隐藏区的非空选区编辑」的线性口径，跨 cell 与跨表格边界的选区归「cell 矩形选区上的编辑」）、IME 组合期、只读会话与多区间选区 MUST NOT 被本接管改变。

**管道符转义**（change propose-table-selection-shape-dec09，⚠ 裁决点 8，推荐项）：键入（含 IME 组合提交与粘贴进 cell）的文本里每个未转义的 `|` SHALL 写成 `\|`（GFM §4.10：cell 内容里的管道符须转义）。原样写入的 `|` 会把该 cell 切成两格、该行多出一列，整表随即降级为原始 Markdown；转义后渲染照常显示为 `|`。「已转义」按**结果源码**判定：插入后紧挨在这个 `|` 前面的连续反斜杠个数为奇数时视为已转义、不再加——先键入 `\` 再键入 `|` 得到 `\|`，不会变成 `\\|`。已是 `\|` 的序列、行内代码里的 `|`（GFM 同样要求转义）一律按同一规则处理，MUST NOT 另立例外。

**转义管道符的呈现与 caret**（评审 r1 P2-2，裁决点 8「显示仍是竖线、表格不变形」）：grid cell 里未转义判定下的 `\|` 序列 SHALL 渲染为**一个**可见的 `|`（反斜杠不显示），且这一序列是一个 caret 步长——水平移动 MUST NOT 停在反斜杠与管道符之间。折叠光标在它后面按 Backspace（或 `⌃H`）、在它前面按 Delete（或 `⌃D`）SHALL 删掉整个 `\|`，MUST NOT 只删掉反斜杠（管道符失去转义、cell 被切开）或只删掉管道符（留下孤立的反斜杠）。复制 / 剪切的格值按「cell 矩形选区上的编辑」的复制口径还原为 `|`；源码里仍是 `\|`。

**cell 内粘贴**（change propose-table-selection-shape-dec09）：折叠光标或同一 cell 内的线性选区上粘贴时，剪贴板 SHALL 按「cell 矩形选区上的编辑」的同一解析得到格子块。一个格的值 SHALL 按键入口径插入光标处或替换（归一后的）线性选区（`|` 转义、换行与 Tab 换成空格），MUST NOT 把换行写进表格行——换行会把该行拆成两段源码、表格随即降级。多于一格的块 SHALL 以光标所在 cell 为左上角逐格**整格**覆盖（该 cell 原内容一并被替换）；块超出表格现有的行或列时 SHALL 整次拒绝、文档不变并给出说明（⚠ 裁决点 5，推荐项），MUST NOT 自动加行加列。一次粘贴 = 一个撤销步。

#### Scenario: 数据 cell 内容尾缘键入

- **GIVEN** 文档为 `| a | b |\n| --- | --- |\n| c | d |\n`，表格渲染为 grid，光标在数据 cell 内容右缘（`c` 之后、尾部对齐空白之前）
- **WHEN** 键入 `Q`
- **THEN** 文档变为 `| cQ | d |`——插入只在光标处发生，尾部对齐空白与管道符逐字节保留
- **AND** 选区落在插入字符之后；一次 undo 恢复原文与编辑前选区

#### Scenario: 数据 cell 内容首缘 Backspace

- **GIVEN** 同一文档，光标在数据 cell 内容左缘（`c` 之前、首部对齐空白之后）
- **WHEN** 按 Backspace
- **THEN** 文档变为 `|c | d |`——只删光标前的那一个源空白，MUST NOT 跨过隐藏管道符、换行或分隔行
- **AND** 表格仍渲染为 grid（未降级为原始 Markdown）；一次 undo 恢复原文

#### Scenario: 数据 cell 内容尾缘 Delete

- **GIVEN** 同一文档，光标在数据 cell 内容右缘
- **WHEN** 按 forward Delete
- **THEN** 文档变为 `| c| d |`——只删光标后的那一个源空白，MUST NOT 跨进下一 cell 删掉隐藏管道
- **AND** 一次 undo 恢复原文

#### Scenario: 表头 cell 与数据 cell 同合同

- **GIVEN** 同一文档，光标在表头 cell `a` 的内容右缘
- **WHEN** 键入 `Q`
- **THEN** 文档变为 `| aQ | b |\n| --- | --- |\n| c | d |\n`，与数据 cell 的契约逐字节一致
- **AND** 表头 cell 的 Backspace / Delete 同样只改相邻一个源字节

#### Scenario: 保存与撤销

- **GIVEN** 上述任一编辑完成且文档已标脏
- **WHEN** 按 `⌘S` 保存
- **THEN** 盘上全文逐字节等于当前 `EditorState.doc`
- **AND** 一次 undo 后盘上内容不变（撤销不写盘）

#### Scenario: 无首尾竖线表内折叠光标逐字删除首格（结构后置校验与逐行补竖线）

- **GIVEN** 文档为 `a | b\n--- | ---\nc | d\n`（无首尾竖线的 GFM 表），光标在数据行首格 `c` 之后
- **WHEN** 按 Backspace（或 `⌃H`）删掉 `c`——首格内容清空；另一组输入把光标移到 `c` 之前按 Delete（或 `⌃D`）删掉 `c`
- **THEN** 数据行变为 `|  | d`：只给这一行补行首竖线（容器前缀之后），`d` 留在第二列，表头行与分隔行逐字节不变；表格仍是两列 grid，未被触及的格留在原列
- **AND** 补竖线后结构后置校验判出仍不成立的输入时（由测试注入的变异体），整次拒绝、文档与撤销栈不变并给出说明；`⌘S` 的落盘全文等于当前 `EditorState.doc`
- **AND** 同一现场的其他入口同样过这道校验与逐行补竖线（评审 r1 P3-2）：在 `c` 上建立 cell 内线性选区后 `⌘X`、粘贴纯空白替换 `c`、把 `c` 拖到表外段落——数据行都成为行首带竖线、`d` 留在第二列的形态

#### Scenario: cell 内粘贴多行文字与格子块

- **GIVEN** 文档为 `| a | b |\n| --- | --- |\n| c | d |\n`，光标在数据 cell `c` 的内容右缘
- **WHEN** 剪贴板为 `x\ny` 时粘贴；另一组输入里剪贴板为 `1\t2`；第三组为 `1\t2\t3`
- **THEN** 第一组数据行为 `| cx y | d |`（换行换成空格，表格仍是两列 grid）；第二组为 `| 1 | 2 |`（从光标所在 cell 起整格覆盖）；第三组整次拒绝，文档与撤销栈不变并给出说明

#### Scenario: cell 里的 \| 渲染为一个可见的 | 并按一个字删除

- **GIVEN** 文档为 `| a | b |\n| --- | --- |\n| x\|y | d |\n`，表格渲染为 grid
- **WHEN** 读取该 cell 的呈现；把光标放在反斜杠之前按一次 `→`；把光标放在管道符之后按 Backspace；另一组输入把光标放在反斜杠之前按 Delete
- **THEN** 该 cell 呈现为 `x|y`（不显示反斜杠）；`→` 一次就落到管道符之后；Backspace 与 Delete 都得到 `| xy | d |`，表格仍是两列 grid、不给说明
- **AND** 一次 undo 恢复原文

#### Scenario: cell 内键入管道符被转义

- **GIVEN** 文档为 `| a | b |\n| --- | --- |\n| c | d |\n`，光标在数据 cell `c` 的内容右缘
- **WHEN** 键入 `|`
- **THEN** 文档变为 `| a | b |\n| --- | --- |\n| c\| | d |\n`，表格仍是两列的 grid，该 cell 渲染为 `c|`
- **AND** 一次 undo 恢复原文与选区

### Requirement: 折叠光标的字素步长前删

折叠光标上的**无修饰物理 Backspace**（`beforeinput` 的 `inputType` 为 `deleteContentBackward`）在 md 与 code 两种正文模式下 SHALL 只删除光标前的一个完整字素簇，步长 MUST 与 `⌃H` / `⌃D` 共用同一份扫描核（`src/quote-card.ts` 的 `clusterBackward`，`includeExtending=true`）；删除结果 MUST 等于 `doc.slice(0, prevCluster) + doc.slice(caret)`，光标 MUST 落在删除起点。MUST NOT 按渲染形状、widget 类型或字符类型猜删除粒度；MUST NOT 在本接管里维护第二份字素判定表。

一次删除 MUST 是一个撤销步：一次 undo 恢复删除前文档与选区，一次 redo 恢复删除后状态。dirty MUST 继续按当前文档与 `cleanDoc` 逐字比较；显式保存载荷 MUST 逐字等于当前 `EditorState.doc`。

IME 组合期（`view.compositionStarted` 与 `event.isComposing`）、只读会话与非空选区 MUST NOT 被本接管改变。**修饰键变体 MUST NOT 被本接管**：`⌥⌫` / `⌘⌫` 等以 `deleteWordBackward` / `deleteHardLineBackward` / `deleteSoftLineBackward` 等不同 `inputType` 到达，行为保持各引擎既有路径；forward Delete 与词删除变体不在本 requirement 内。

#### Scenario: RTL 附标与组合标记整簇删除

- **GIVEN** 文档为 `A مَ B` 或 `A שָׁ B`（阿拉伯文 / 希伯来文附标），或 `xe\u0301\u0323y`（重音 + 下点）
- **WHEN** 光标在簇之后按一次无修饰 Backspace
- **THEN** 文档分别变为 `A  B` 与 `xy`——base 与全部附标一起删除，MUST NOT 留下孤立附标
- **AND** 一次 undo 精确恢复原文；`⌘S` 的落盘全文等于当前 `EditorState.doc`

#### Scenario: emoji 修饰与 ZWJ 整簇删除

- **GIVEN** 文档为 `x👍🏽y`、`x👩🏽‍🚀y` 或 `a👨‍👩‍👧‍👦b`
- **WHEN** 光标在簇之后按一次无修饰 Backspace
- **THEN** 文档分别变为 `xy`、`xy`、`ab`——MUST NOT 只剩 base emoji 或半个 ZWJ 序列
- **AND** 一次 undo 复原；结果不得出现孤立代理项

#### Scenario: code 模式同判

- **GIVEN** 同一簇文档以非 md 扩展名打开（code 模式，无 replace 装饰）
- **WHEN** 光标在簇之后按一次无修饰 Backspace
- **THEN** 文档结果与 md 模式逐字节相同；一次 undo 复原
- **AND** code 模式不因本接管获得 M836 / M854 的选区或回读语义——那些仍只属 md 模式

#### Scenario: 修饰键变体、IME、只读与选区不受影响

- **GIVEN** `⌥⌫` / `⌘⌫` 输入、IME 组合期、只读会话或非空选区
- **WHEN** 执行删除输入
- **THEN** 既有路径与字节结果不变：`⌥⌫` / `⌘⌫` 不被本闸门消费（保持各引擎既有语义）、组合期删除交还输入法、只读会话不产生文档变更、非空选区删除见「跨渲染隐藏区的非空选区编辑」

### Requirement: 块边界纵向几何的源码同步稳定性

md 模式 live preview 下，普通正文、标题与列表项的纵向 padding SHALL 由同步的块边界几何入口统一写入。
该入口 SHALL 只依赖当前源码行形态、既有语法树的块上下文与 frontmatter 范围，MUST NOT 依赖光标 / 选区、
DOM 测量或列表组异步扫描结果。**普通正文行、空行与列表项首行的纵向 padding SHALL 恒为 0**；标题
各级间距 SHALL 保持既有数值；**什么算标题 SHALL 读语法树**：一行取标题间距，当且仅当从该行首个非空白字符
向上的语法树祖先链上有 `ATXHeading1`–`ATXHeading6` 节点，级别取节点名，含列表项里缩进 4 列及以上的 ATX 标题
（如 `10. a` 之下的 `    # h`）；MUST NOT 以行首文本正则判定；引用、代码、表格与横线 MUST NOT 因该入口获得新的纵向间距。段落之间的纵向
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

#### Scenario: 列表项里缩进 4 列以上的 ATX 标题取标题间距

- **GIVEN** 文档为 `a\n\n10. a\n    # h`（第 4 行是 `10. ` 项里的一级标题，行首 4 个空格）
- **WHEN** 计算块边界纵向几何
- **THEN** 第 4 行按一级标题取间距（padding-top 24px、padding-bottom 9px）
- **AND** 属性测试：`tests/unit/single-predicate-equivalence.test.ts` 的 C2 断言在 6000 篇生成文档上逐行判定，
  读树版与修订前正则版的 padding 只在「列表项里缩进 ≥4 列的 ATX 标题」上不同；单例回归在
  `tests/unit/block-geometry.test.ts` 的 C2 用例

### Requirement: replace 装饰构造的责任登记

凡在 `src/**/*.ts` 中创建 `Decoration.replace(...)`（含纯隐藏 `{}`、带 `widget` 的替换、
`block: true` 的块级替换、`widget` 为工厂调用或简写属性的形态）的构造，SHALL 先在
`tests/unit/replace-widget-registry.test.ts` 的 `REGISTRY` 中登记为一条责任，并同时声明：

- **span**：`inline` 或 `block`（MUST 与调用处的 `block: true` 相符）；
- **显露策略**：渲染态何时撤下替换、显示源码，或明确声明「恒渲染、不显露」；
- **指针 / 只读策略**：点击落在 widget 上时进入源码、跟随链接、打开图片，还是不消费；
  只读会话下的行为（同样进入 / 恢复原选区 / 不消费）；
- **原生编辑策略**：MUST 指向共享 state 闸门（`src/editor.ts` 的 `absorbNativeEdit`），
  MUST NOT 声明某个 replace 构造自己的 `beforeinput` / DOM 回读实现；
- **几何写入者**：承担该构造纵向 / 横向几何的模块或样式规则；
- **IME 策略**：组合期由共享组合生命周期收口，还是交给编辑器的原生组合路径；
- **测试指针**：至少一个当下存在的单测 / 视觉场景 / 真机验收场景路径。

注册表 SHALL 与源码**双向**对齐：静态扫描到的每个 replace 站点 MUST 恰好对应一条登记；
登记条目在源码中找不到对应站点（改名 / 删除 / 同组内换序后的僵尸条目）同样 MUST 判红。
站点定位 MUST 使用「文件 + 所属函数 + widget 类（纯隐藏为 null）+ inline/block + 同组出现
序号」，MUST NOT 使用行号——行号会随无关改动漂移，序号只在同一构造组内变化，变化即要求
重新登记。登记字段的策略值 SHALL 取自受控词表；每个字段的锚点（代码符号、CSS 选择器、
测试路径）MUST 在仓库里当下可解析，锚点失效即判红。

注册表只分配责任，MUST NOT 成为第二套运行时实现：它 MUST NOT 提供显露判定、指针分派、
原生编辑接管或 IME 收口的可执行替代；运行时行为仍只由 `reveal-gate.ts`、各构造的既有监听、
`absorbNativeEdit` 与共享组合生命周期承担。新增 replace 构造 SHALL 在同一变更内先登记、
再实现；MUST NOT 先加构造等评审发现问题。`Decoration.replace` MUST NOT 被别名引用
（`const replace = Decoration.replace` / 解构 / `Decoration["replace"]` 字面量元素访问等），否则
静态扫描失明，判据随之失效；`Decoration[method]` 这类计算动态属性访问不在静态判据内。

本条不证明运行时行为正确——它只保证每个构造的七项责任被显式分配、且「新构造」不能再绕过
准入面；行为正确性由各条目的测试指针与既有门禁承担。

#### Scenario: 新增未登记的 replace 构造判红

- **WHEN** 在 `src/preview/` 新增一个 `Decoration.replace({ widget: new TagWidget() })`（或纯隐藏
  `Decoration.replace({})`），未在注册表登记
- **THEN** `pnpm test` 的 `replace-widget-registry` 用例判红，指名该站点的文件、所属函数、
  widget 类与 span；把它登记并写清七项责任后转绿

#### Scenario: 删除 / 改名后的僵尸条目判红

- **WHEN** 删除一个 replace 构造，或把 `widget` 类改名 / 把纯隐藏改成 widget 替换，而注册表
  仍保留原条目
- **THEN** 用例判红并指名僵尸条目的 id 与它在源码里已不存在的定位键

#### Scenario: 同组站点序号漂移判红

- **WHEN** 在 `collectSyntaxDecorations` 的隐藏站点之间插入一个新的 `Decoration.replace({})`
  （同一文件、同一函数、同一 widget 类、同一 span）
- **THEN** 后续站点的序号整体后移，用例判红并指出哪些登记条目对不上；重新登记（含新条目）
  后转绿。MUST NOT 用行号定位来消除这条红——序号变化正是「新构造进入准入面」的信号

#### Scenario: 责任字段或测试指针失效判红

- **WHEN** 登记条目的显露锚点函数被改名、几何选择器被删除，或测试指针指向的文件已不存在
- **THEN** 用例判红并指名该条目的字段与失效锚点；更新锚点 / 指针后转绿

#### Scenario: 单实现防线

- **WHEN** 给某个 replace widget 单独加 `beforeinput` 监听（或把 `Decoration.replace` 赋给
  局部别名以绕开扫描），或某条登记把原生编辑策略写成共享闸门之外的实现
- **THEN** 用例判红：`src/preview/**` MUST NOT 出现 `beforeinput`；所有条目的原生编辑策略
  MUST 指向 `absorbNativeEdit`；`Decoration.replace` MUST NOT 出现在非调用位置

### Requirement: 编辑状态迁移矩阵与独立对照模型

正文编辑行为 SHALL 由一个**独立对照模型**（不 import 生产代码，期望值全部由模型算出）按
「状态 × 选区形态 × 上下文 × 动作」四维给出期望值，并由机器在真实 `EditorView` 上跑同一矩阵。
状态维 MUST 至少含 `idle`、`composing`（`compositionstart` 到 `compositionend`，含尚未产生
组合改动的窗口）、`settling`（`compositionend` 之后、组合结算回调之前）、`readOnly`；选区维
MUST 含折叠光标、线性非空选区、cell 矩形选区与跨表格边界选区（形状口径见「选区形状：线性范围与 cell 矩形」）；上下文维 MUST 至少含纯文本、行内 replace 装饰（wikilink / 行内公式 /
强调隐藏标记）、块级 replace 装饰（块级公式 / mermaid 图表）、列表 marker、表格 cell；动作维
MUST 至少含键入、删除（前删 / 后删）、Enter、粘贴、指针。

矩阵的每一格 SHALL 统一断言五条不变量，缺一不可：

1. **源码**：动作后的 `EditorState.doc` 逐字节等于模型期望；
2. **选区**：`state.selection.main` 的 anchor / head 等于模型期望，且选区形状（线性 / cell 矩形 / 组合，以及覆盖的 cell 集合）等于模型期望；
3. **一次撤销**：一次 undo 恢复动作前的源码与选区，一次 redo 恢复动作后的状态。组合期的撤销语义归 IME
   提交事件（CodeMirror 把 `input.type.compose` 并入上一笔 changes），合成通道无法忠实复现该粒度；
   模型对该状态给 `steps: null`（不判），矩阵 MUST 在 N/A 口径里写明理由，MUST NOT 记为通过；
4. **非目标行不变**：动作未触及的源码行逐字节不变——删除与键入只改其目标源码区间；
5. **渲染字形不落盘**：`⌘S` 的保存载荷逐字节等于当前 `EditorState.doc`，且源码 MUST NOT 出现
   只存在于渲染层的字形（列表 marker glyph `–` / `◦`、链接尾标 `→`）。

**区分度前提**：每格在动作前 SHALL 断言该上下文的 replace 装饰确实在场；装饰缺席即 FAIL——
没有装饰的格对 DOM 回写类缺陷没有区分度，MUST NOT 以「无事发生」记为通过。纯文本格作为对照组，
SHALL 断言目标行不含上述任何 replace 装饰。

覆盖策略 SHALL 是「高风险组合全覆盖 + 其余 pairwise」：高风险族——① 非空选区跨渲染隐藏区的
删除与键入替换；② 折叠光标在 replace 装饰边界上的跨行合并；③ 表格 cell 内的原生键入与单字符
删除；④ 组合中的删除与提交；⑤ 组合结算窗口内的编辑；⑥ 只读会话的全部编辑动作；⑦ cell 矩形与跨表格边界
选区上的键入、删除、粘贴、剪切、拖动矩形选区与拖入表格 cell、不带 annotation 的直接 dispatch（含引用 / 列表容器里的表与无首尾管道的表）——MUST 逐个取
值展开；其余组合 MUST 用 pairwise 覆盖全部**可行**取值对。矩阵 MUST NOT 全笛卡尔展开，规模与
可行性 MUST 由测试机器判定：每个取值对都至少出现在一格中，出现不可行组合（无合同条款 /
无法在真实引擎上驱动）MUST 在矩阵定义里写明理由，MUST NOT 静默丢弃。

接管判据 MUST 只读 `EditorState` 与输入事件类型，MUST NOT 按 widget 类型、DOM 或 AX 的文本
形状分支；因此 replace 装饰在场与否不改变期望值，只改变缺陷是否可观察。上下文对期望值的唯一影响
经由选区形状（由源码结构派生，见「选区形状：线性范围与 cell 矩形」）：模型 SHALL 按同一形状口径
**独立**算出 cell 矩形与跨表格边界选区的期望值——模型自带一份只覆盖矩阵 fixture 形态的最小表格
切分（行、slot、内容区间），MUST NOT import `src/cell-geometry.ts` 或 `src/preview/table.ts`；
这份重复是有意的，独立对照模型的价值正在于它不与生产判定同源。矩阵 MUST NOT 从生产常量或生产判定
反推期望值，MUST NOT 用生产代码计算「期望」。

#### Scenario: 只读会话的全部编辑动作空转

- **GIVEN** vault 外只读会话（`state.readOnly` 为真、`contenteditable=false`），文档含列表
  marker / 表格 / wikilink
- **WHEN** 依次键入、Backspace、Delete、Enter、粘贴
- **THEN** 每一拍后 `EditorState.doc` 逐字节不变，且 MUST NOT 产生可撤销的编辑或保存调用；选区在
  `readOnly` 下的编辑动作上 MUST 保持不动——唯一例外是上游 markdown 键位在列表内容起点算出的
  「删 marker」事务：其文档改动被 `changeFilter` 拒收后只落下一条选区事务（光标移到 marker
  起点），文档与历史仍 MUST 不变；该例外 MUST 由机器用例按位置与动作显式圈定，MUST NOT 扩成
  「只读允许移动选区」

#### Scenario: 组合中的删除只吃 marked 区

- **GIVEN** 列表内容起点上的 IME 组合（`view.compositionStarted` 为真），marked 文本非空
- **WHEN** 组合中按一次 Backspace
- **THEN** 只删 marked 区的最后一个字素簇，已提交文本与 marker 源码逐字节保留；marked 区已空时
  起点处再按 Backspace MUST NOT 改动文档

#### Scenario: 非空选区跨渲染隐藏区

- **GIVEN** 文档含 wikilink / 块级公式 / 表格 grid / 有序列表，选区端点落在隐藏源码区间内部
- **WHEN** 键入替换 / 删除 / 粘贴
- **THEN** 线性形状时文档恰好等于线性形状区间（端点在表格行边缘时为钳后区间）的源码字节被替换后的结果；选区两端落在表格不同 cell 或跨表格
  边界时，文档恰好等于模型按 cell 矩形算出的结果（只改被覆盖 cell 的内容区间，管道符、分隔行与列数
  不变）；MUST NOT 出现重建的表格行、被吞的 marker 或被写进源码的渲染字形；一次 undo 恢复原文与选区

#### Scenario: 组合结算窗口内的编辑按同一判据落点

- **GIVEN** 真实 `compositionend` 之后、列表异步结算回调之前
- **WHEN** 在同一同步拍内执行删除或键入
- **THEN** 源码结果与 `idle` 态同一格逐字节相等；结算回调完成后源码与选区 MUST NOT 再变化

#### Scenario: 矩阵规模与覆盖机器可判

- **WHEN** 跑矩阵覆盖契约测试
- **THEN** 打印状态 / 选区 / 上下文 / 动作四维的取值数、矩阵格数、可行取值对总数与覆盖数；
  任一可行取值对未被覆盖、任一高风险族缺格、任一格缺预期值或缺 case 即 FAIL
- **AND** 格数 MUST 小于全笛卡尔积（含不可行组合的四维乘积），证明没有退化成暴力穷举

### Requirement: 正文末尾的结束标记（所有已完成布局的 md 文档）

md 模式下，正文末尾 SHALL 出现一个装饰标记，表明「正文到此结束、下面没有更多内容」。标记 SHALL 落在
最后一行之下、随内容滚动，并水平居中于阅读栏。

标记的出现判据 SHALL 只由**布局是否完成**决定：可用视口高度大于 0 时，标记 SHALL 在所有 md 文档中
在场，MUST NOT 再以「文档内容高度是否超过可用视口高度」为条件，MUST NOT 依赖文档长度、滚动位置或光标
位置。可用视口高度为零（尚未布局）时 MUST NOT 显示。窗口高度变化（视口高度仍大于 0 时）MUST NOT 改变
标记的在场与否。

标记的纵向位置 SHALL 由正文内容自然高度决定：标记 SHALL 位于正文自然末尾之下（最后一行 + 正文下内边距
之后），MUST NOT 被内容盒的 `min-height` / 行高拉伸推到视口底部；短文档与长文档同判。标记 MUST NOT 固定
于窗口底部。视口高度变化 MUST NOT 改变标记的纵向位置；内容编辑与异步图片到达时，标记 SHALL 随内容自然
末尾移动。

标记 MUST NOT 改变正文下方空白的 CodeMirror 指针行为：正文盒 SHALL 保持铺满可用视口（正文行
`minmax(max-content, 1fr)` + CM 基础主题的 `min-height: 100%`），正文自然末尾之下的空白仍属于
`.cm-content`；单击 SHALL 聚焦编辑器并把光标放到文档末尾，双击与拖选 SHALL 继续走 CodeMirror 自己的
手势路径。标记元素 MUST NOT 吞掉指针事件（`pointer-events: none`），点在其自身上也 SHALL 穿透到正文盒。

标记的形态 SHALL 与作者书写的正文结构可区分：MUST NOT 与作者手写的分隔线同形（分隔线是**通栏**发丝线，
`src/preview/theme.ts:139-146` 的既有形态）——标记的横线 SHALL 短于阅读栏宽的一半，且 SHALL 夹着文字。
文字 SHALL 取弱化色（`--dim`）、线段 SHALL 取发丝线色（`--bd-2`），MUST NOT 使用朱红（`--accent` 留给
链接与错误态）。标记的可见文字 SHALL 与 `src/copy-data.ts` 的条目逐字一致（单一来源，不得在实现里
另写一份串）。

标记 SHALL 只出现在 md 模式（live preview 装饰层）；code 模式（只读源码视图）MUST NOT 出现标记。
标记 MUST NOT 从属「光标或选区触及即显露源码」这条显露口径——它不隐藏任何源码，因此光标落在文档末尾
时标记照常显示。

**结构性空态不是文档**：分栏空 pane / 首启 tips 这类结构只读的空态 chrome MUST NOT 出现标记（它们没有
文档可标记，与同批「空态无行号 / 无插入光标」的呈现口径一致）；打开带路径文档、结构只读撤下后，标记按
本 requirement 恢复。

已知边界（如实记录，本版不做）：标记的观感（线段长短、留白多少）归裁决者，门禁只判几何与语义；
标记只回答「正文到此结束」，不回答「你滚到哪了」（不做阅读进度读数，见 change 的 proposal 之 Non-goals）。

#### Scenario: 滚到长文档末尾看到标记

- **WHEN** 打开一份内容高度超过视口高度的 md 文档并滚动到底部
- **THEN** 正文最后一行之下出现标记，其渲染盒宽高均非零、水平居中于阅读栏；标记的横线总宽小于阅读栏
  宽的一半，且标记内存在文本节点（形态与作者手写的通栏分隔线可区分）

#### Scenario: 短文档也显示标记且不贴窗口底

- **WHEN** 打开一份内容高度小于可用视口高度的 md 文档，读取标记与正文末行的几何
- **THEN** 标记在场；标记顶边与正文自然末尾（最后一行 + 正文下内边距）对齐（±1px），末行到标记的
  纵向间距等于正文下内边距与标记上内边距之和；标记整体落在视口内，MUST NOT 贴住窗口底部；随后把
  视口放高或压矮，标记顶边 MUST NOT 随视口高度移动（±1px）

#### Scenario: 正文下方空白保留 CodeMirror 指针行为

- **WHEN** 打开一份内容装得下的 md 文档，分别点正文自然末尾下方的空白、点标记自身、双击下方空白
  （fixture 无尾随换行）、再从下方空白拖回正文
- **THEN** 单击空白与单击标记都聚焦编辑器且光标落在文档末尾；双击空白选中末词（非空选区）；从空白
  拖回正文产生非空选区；以上手势都不改文档字节

#### Scenario: 视口为零时不显示标记

- **WHEN** 在 md 文档中把可用视口高度变为 0（编辑器尚未布局），随后恢复布局
- **THEN** 视口为 0 期间标记不存在；恢复后标记回到正文末尾（负向断言配正向回场，证明「不存在」不是
  恒真）

#### Scenario: 判据不随滚动位置变化

- **WHEN** 在一份超过一屏的文档里分别停在顶部、中部与底部，各读一次标记的显隐与几何
- **THEN** 三次读数相同（同一份文档、同一视口下，标记的在场只由布局是否完成决定）

#### Scenario: code 模式没有标记、文末光标不影响显示

- **WHEN** 打开一份非 md 文本文件（code 模式）；再打开一份 md 文档并把光标放到文档最后一行
- **THEN** 前者没有标记；后者标记照常显示（不从属显露口径），且 `EditorState.doc` 逐字节不变

#### Scenario: 结构性空态没有标记

- **WHEN** 在分栏态打开一个空白 pane（结构调整为只读），再在该 pane 打开一份带路径的 md 文档
- **THEN** 空白 pane 没有标记；打开文档后结构只读撤下，标记出现在正文末尾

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

### Requirement: 有序列表 Enter 的结构连续性与稳定终态

md 模式下，空光标位于已有 `OrderedList` 项内并按 Enter 时，除既有「空列表项退出」行为外，命令 SHALL 在编辑后保留被拆分正文与原有兄弟项的有序列表归属，并保持操作前的 `Blockquote` 与外层列表容器身份。一次普通的列表拆分／续行 MUST NOT 仅因新首项为空而使原列表整体降级为普通段落。该不变量 SHALL 由操作后的真 lezer 语法树验证，MUST NOT 仅以 marker 字符串或 widget 数量代替；非空选区上的 Enter 仍按统一选区替换合同处理，不在本条内。

当列表原本以非空 `1.` 或 `1)` 项打断前导段落，且空光标位于该首项正文起点时，Enter SHALL 新建空首项并把原正文下移为下一项；为保持新空首项能够合法打断前导段落，命令 SHALL 插入能维持全部祖先容器的最短逻辑空行。无引用祖先时，顶层与嵌套列表的空行 SHALL 是不含空格或 tab 的物理空行，MUST NOT 为维持列表缩进而写出纯空白行。只要存在任一 `Blockquote` 祖先，空行 SHALL 包含维持所有祖先容器所需的外层列表缩进与各层完整引用前缀，且不得含其他内容；引用前缀规则优先于「嵌套列表用原始空行」，MUST NOT 在「引用 × 外层列表」组合中拆出第二个 `Blockquote`。该规则 SHALL 同构覆盖 `.`／`)`、顶层／引用／嵌套及其组合容器，MUST NOT 只修顶层点号形态。必要空行、列表拆分与既有编号重排 MUST 合并在同一编辑事务中：一次 Enter = 一次撤销步，一次 undo 逐字恢复操作前文档与选区；除这一个必要空行与本次列表编辑外，文档其他字节 MUST NOT 改变。

任意已有有序项在首个非空 Paragraph 内容起点拆分、且原项正文全部移至新 item 时，命令 SHALL 在原项 marker 后保留拆分前的分隔空白（普通空格 / tab / 多空白），MUST NOT 因上游删除光标前尾随空白而把旧空项留成无分隔空白的 `1.` / `1)`。该规则 SHALL 同构适用于文档首部、空行后、段落后、非首项、引用、嵌套及组合容器；旧空项与新 item 的分隔空白 MUST 各有单一补丁入口，首项合法化路径 MUST NOT 与通用补丁重复插入。保留分隔空白 SHALL 与该次拆分在同一事务完成，一次 undo 逐字恢复；实现 MUST NOT 在打开、保存或空闲后台格式化存量无空格空项。

渲染稳定后，操作产生的每个可见真列表项 SHALL 恰有一个列表 marker widget，源码 `ListMark` MUST NOT 以原文形式混入同一可见真列表；视口外项目继续遵守视口增量构建，不要求不可见 widget 预先存在。相同文档与选区的稳定呈现 MUST NOT 依赖到达该状态的输入路径、既往装饰或缓存历史。后台解析与组扫描可以分片完成，但 MUST 收敛到同一终态，MUST NOT 把不同历史状态拼在同一个列表块内。按本条保留分隔空白的旧空项在 caret 进入时 SHALL 继续使用既有 marker 与悬挂缩进，不得命中无空格真空项的原文例外。

本 requirement MUST NOT 改变既有空项 Enter 退出、CommonMark 显示编号、后代缩进同步或 `editor.auto_indent` 的作用面，MUST NOT 引入保存时格式化或解析器分叉。目标 `OrderedList` 内部既有 item 间的松紧 MUST NOT 被额外改写；但为新建合法空首项而在嵌套列表前插入必要空行时，祖先列表 SHALL 按 CommonMark 自然计算松紧，可能由 tight 变为 loose，这是本 change 明示接受的局部结构后果，MUST NOT 通过移动空行位置或全局重排去伪装保持祖先 tight。直接装载的存量无空格空项仍按既有活动原文例外处理，MUST NOT 因本条被自动改写。

#### Scenario: 段落后首项正文起点 Enter 保持列表合法

- **WHEN** 文档为 `aaaa\n1. bbbbbbb\n2. ccccccc`，光标位于首项正文起点（`bbbbbbb` 之前），按 Enter
- **THEN** 文档逐字为 `aaaa\n\n1. \n2. bbbbbbb\n3. ccccccc`，光标位于新 `2.` 项正文起点；操作后的语法树包含一个三个 item 的 `OrderedList`，前导 `aaaa` 是独立段落

#### Scenario: 连续正文起点拆分保留旧空项分隔空白

- **WHEN** 文档为 `1. alpha`，光标位于 `alpha` 起点，连续按三次 Enter
- **THEN** 文档逐字为 `1. \n2. \n3. \n4. alpha`，语法树为一个四个 item 的 `OrderedList`，光标位于 `4.` 项正文起点；三个旧空项均保留原分隔空白
- **AND** caret 移到任一旧空项时，该行继续显示既有 marker 与悬挂缩进，不显露无空格原文；每次 Enter 各只需一次 undo 即逐字恢复该次按键前文档与选区

#### Scenario: 分隔符与语法容器同构保持

- **WHEN** 分别在 `aaaa\n1) bbbbbbb\n2) ccccccc`、`> aaaa\n> 1. bbbbbbb\n> 2. ccccccc`、`- parent\n   continuation\n   1. bbbbbbb\n   2. ccccccc` 与 `- parent\n   > aaaa\n   > 1. bbbbbbb\n   > 2. ccccccc` 的首个有序项正文起点按 Enter
- **THEN** `)` 形态的列表前增加一个物理空行；引用形态在原 `Blockquote` 内增加仅含 `>` 的空行；嵌套形态在原外层列表项内增加不含空白字符的物理空行；「引用 × 外层列表」组合增加仅含必要外层缩进与 `>` 的空行
- **AND** 四种结果的有序列表均保留三个 item，引用的 `Blockquote` 数量与嵌套项的外层列表归属均不因合法化空行改变，所有空行均无行尾空格或 tab，变空的旧 item 均保留其拆分前的 marker 分隔空白且只保留一段

#### Scenario: 嵌套合法化的祖先松紧副作用有界

- **WHEN** 在原本 tight 的外层列表项内，前导段落与目标有序列表之间因首项正文起点 Enter 插入必要空行
- **THEN** 目标有序列表内部既有 item 之间不被插入额外空行；祖先列表按 CommonMark 因该块间空行计算为 loose 是可接受结果，实现 MUST NOT 为保持祖先 tight 而改写其他项或移动必要空行

#### Scenario: 列表终态无原文与 marker 混排

- **WHEN** 上一条 Enter 的装饰与后台解析全部稳定
- **THEN** 三个可见列表项分别恰有一个 `1.` / `2.` / `3.` marker widget，任一可见列表行均不显示源码 marker 原文；后台分片完成后的终态 MUST NOT 保留操作瞬间的列表语义混排

#### Scenario: 一次撤销完整还原

- **WHEN** 在上述 Enter 后执行一次 undo，再执行一次 redo
- **THEN** undo 逐字恢复 `aaaa\n1. bbbbbbb\n2. ccccccc` 及按键前选区，redo 逐字恢复目标文档与选区；空行、拆分与编号重排不形成第二个撤销步

#### Scenario: 普通续行与空项退出不受影响

- **WHEN** 在已有列表的正文中间、行尾或既有空列表项上按 Enter
- **THEN** 既有续行、编号、松紧列表与空项退出行为按各自合同执行；只有「非空首项因正文起点拆分而变空、并因此失去段落打断资格」的形态插入本 requirement 规定的必要空行

#### Scenario: 存量无空格空项不被迁移

- **WHEN** 直接装载已有列表中的无空格空项 `1. alpha\n2.\n3. omega`，未执行显式编辑
- **THEN** 文档逐字不变；caret 进入 `2.` 时仍按既有活动无空格真空项规则显示原文，MUST NOT 自动补空格或改写文件

### Requirement: 部分语法树的代码上下文判定

代码上下文判定 SHALL 区分「代码内（inside）」「确定代码外（outside）」与「当前 state 快照树未覆盖（unknown）」三态。快照树未覆盖的位置 MUST NOT 被当作确定 outside；未知位置的数学公式与 wikilink 装饰 SHALL 暂不发布，待语法树推进后的重算再决定。判定 MUST 基于 state 的快照树（`syntaxTree(state)`），MUST NOT 把 `syntaxTreeAvailable` 的 live context 值当作快照已覆盖的证据。`isInsideCodeContext` 的节点集合（fenced / indented / inline code、HTML block）与 `findMathSpans` 的围栏词法保持不变。

#### Scenario: 未覆盖的缩进代码块不误装饰

- **WHEN** 1MB 级文档恢复到深层位置，目标位于缩进代码块内的 `$$...$$`，且首次 load 事务的快照树尚未覆盖该位置
- **THEN** 该位置不被判定为 outside，块级公式 widget 不发布；文档与选区不变

#### Scenario: 未覆盖的 HTML 块不误装饰

- **WHEN** 同一文档的 HTML 块内 `$$...$$` 位于快照树未覆盖的位置
- **THEN** 该位置不被判定为 outside，块级公式 widget 不发布

#### Scenario: 覆盖后未知转为确定

- **WHEN** 后台解析推进，快照树覆盖到目标位置，且文档与选区没有变化
- **THEN** 判定改为 inside 或 outside；代码上下文内的目标仍不发布，确定在代码外的合法公式可以发布

### Requirement: 块级数学随语法树推进重算

块级数学 StateField SHALL 在语法树推进时重算，即使文档与选区不变。覆盖后，代码块 / HTML 块内的误装饰 MUST 消失，合法块公式 MUST 保留；不得要求额外编辑、选择或显式事件。重算 MUST 使用与 inline 装饰相同的 state 树比较口径，不得新增统一 timer 或全局异步状态机。

#### Scenario: 树推进发布合法公式

- **WHEN** 首次 load 时围栏外合法 `$$...$$` 因快照未覆盖而暂不发布，随后解析推进覆盖到它
- **THEN** 无需文档或选区变化，块级公式 widget 发布

#### Scenario: 树推进清除误装饰

- **WHEN** 首次 load 时缩进代码块 / HTML 块内的 `$$...$$` 被误装饰（修复前的形态），随后快照树覆盖到它们
- **THEN** 重算按 inside 处理，误装饰消失；文档与选区不变

### Requirement: 围栏词法与源文件不变

`findMathSpans` 的围栏跳过词法 MUST NOT 因本 change 改变；围栏内 `$$` 继续不进候选。修复 MUST NOT 改写文档文本、保存载荷、合法公式的呈现或既有显露行为。

#### Scenario: 围栏内块公式保持源码

- **WHEN** 文档含围栏内的 `$$...$$`
- **THEN** 该行保持源码（词法层跳过），围栏外的合法 `$$...$$` 仍按既有行为渲染

### Requirement: IME 组合范围与作者选区分离

任意可编辑文本上下文中，IME 组合期间 CodeMirror 为跟踪 marked text 而持有的非空内部范围
SHALL NOT 被当作作者主动选区呈现或消费。`drawSelection()` 的作者选区层在该组合范围内
MUST NOT 显示选中底色；原生 marked text 样式 SHALL 保留。实现 MUST NOT 仅为视觉目的强制
折叠或改写组合期内部选区，MUST NOT 改变文档、列表装饰、组合删除与候选提交语义。组合结束后，
真实作者选区 SHALL 按既有「选区可见范围等于编辑器选区范围」合同恢复。

摘录等选区消费者 SHALL 独立使用组合状态判据拒绝内部组合范围；呈现层修复 MUST NOT 取代
这一消费者侧防线。

#### Scenario: 各文本上下文中的组合范围不显示为作者选区

- **WHEN** 在普通段落、无序列表、有序列表或嵌套列表中进行 IME 组合输入，且 CodeMirror
  为 marked text 持有非空内部范围
- **THEN** 作者选区层不显示该范围的选中底色，原生 marked text 保持可见；组合只改动目标
  marked range，其余文档字节、列表 marker 与相邻内容不变

#### Scenario: 取消或提交后恢复正常选区语义

- **WHEN** 用户取消组合或提交候选，随后建立真实鼠标 / 键盘选区
- **THEN** 取消或提交本身不产生作者选区呈现或摘录手势；后续真实选区按既有合同显示选中
  底色并允许显式摘录

### Requirement: 选区形状：线性范围与 cell 矩形

md 模式下，作者选区 SHALL 有一个**形状**，编辑 SHALL 只作用于形状覆盖的内容，选中呈现 SHALL 等于形状（原则见 ADR 0009：选区必须有可见形状，编辑只作用于这个形状覆盖的东西）。形状 SHALL 由**一个纯函数**从 `EditorState` 派生——输入只有 `state.selection`、文档文本与语法树经 `src/cell-geometry.ts` 得到的表格模型（只有矩形且未降级的 grid 表参与）；MUST NOT 另存第二份选区模型，MUST NOT 引入第二套 caret 模型。形状只有两类：

1. **线性范围**：源码区间 `[from, to)`。段落、标题、列表、引用、callout、代码块等线性内容里的选区，grid 表格同一 cell 内的选区，以及把整张表完整包进来的选区，一律是线性范围；编辑按源码字节精确执行（「跨渲染隐藏区的非空选区编辑」）。**先钳后判，判据是全的**：端点所在的表 SHALL **按行**取（复用 `gridTableOnLine` 的「行区间与 `Table` 区间相交」规则，`src/cell-geometry.ts`），不按点取——顶层表格行的前导缩进（0–3 个空格）与容器前缀一样落在 `Table` / `TableRow` 节点之外，按点查表会把它当成表外。落在该行 `row.from` 之前的一切位置（容器前缀 `> `、列表项缩进、顶层前导缩进、行首管道左侧）SHALL 先钳到该行首格的内容起点，落在行尾管道之外的位置（`row.to` 一侧，含行尾空白）钳到该行末格的内容末端（空 cell 取下文的空 cell 落点）。钳后两端在同一表格行、同一 slot，且两端都满足 `cellClamp(...).inside`（落在 slot 的闭区间内）时，形状是线性，区间取**钳后的区间**——例如最后一格里从 `hello` 中间按原生的 `⌘⇧→`（head 落到行尾管道之后）得到的是「从起点到这一格文字末尾」的线性范围，不是整格；其余一切情形（分隔行上的端点、不同 slot、不同行）一律成为 cell 矩形（可为 1×1，例如一端在表头格、另一端在分隔行同一列）。因此端点在表内的线性形状，其区间 MUST NOT 含任何管道符、换行、分隔行字节或容器前缀字节。**完整包住**按区间判定、先于端点归属：选区的 `from ≤ table.from` 且 `to ≥ table.to` 时该表被完整包住，无论端点是否恰好落在表格首行行首或末行行尾——否则文档以表格开头时 `⌘A` 的起点 0 会被 `cellClamp` 归进首 cell，全选退化成整行吸附。
2. **cell 矩形**：两端在同一张 grid 表内、且不满足上一条的 cell 内线性判据时，形状 SHALL 是以两端所在 cell 为对角的矩形（两端同一 cell 时为 1×1）——行取两端所在行之间的全部行（表头行与数据行），列取两端所在列之间的全部列（含短行补出的空列）。端点归属：按行取表之后，落在管道符、cell 间隙或行首尾时按 `cellClamp` 的既有归属（行首管道之外归首格、行尾管道之外归末格）；以下位置 `cellClamp` 不给归属，形状函数 SHALL 补齐：该行 `row.from` 之前的一切位置——**容器前缀**（`> `、列表项缩进）与**顶层前导缩进**（0–3 个空格）——归该行首格；**分隔行**上的端点只参与行归属（归表头行），列取另一端的列，两端都在分隔行上时取表头行全部列（表格模型的 `rows` 只含表头行与数据行，分隔行没有列切分，见 `src/preview/table.ts`）。这些端点 MUST NOT 被当作表外端点。矩形覆盖的单位是**整格内容**：cell 的内容区间 = slot 去掉两侧对齐空白（`cellContentRange`），空 cell 的内容区间为空。

**钳后的线性范围 SHALL 归一进 `state.selection`**：钳与归一只作用于**非空**选区，且只作用于 `selection.main`。折叠光标的形状恒为光标本身，不钳、不归一（唯一例外是位置不变的关联方向，见「空 cell 的编辑位置」）；折叠光标落在行尾管道之外时键入会写到管道符之后，那是另一个既有缺陷，不在本条范围。今天 `allowMultipleSelections` 关闭，CodeMirror 在该 facet 关闭时把新选区收成单区间；将来打开多光标时，本条仍只对 main 区间归一，其余区间的语义另立 change 规定。钳后形状是线性、且钳后区间与 `state.selection` 不相等时，系统 SHALL 把 `state.selection` 改成钳后区间（anchor、head 各自钳，方向不变）。此后形状与 `state.selection` 逐值相等，剪切 / 复制、IME 回读、拖动、Emacs 删除与 yank、粘贴与 `pasteURLAsLink` 等一切按 `state.selection` 执行的既有线性路径都只碰钳后区间，不需要逐个接管。归一走三条路径，约束各不相同：

- **同事务路径**（键盘、原生扩选与程序化的选区变化）：`transactionFilter` 只给原事务追加一个 `sequential` 的选区规格，MUST NOT 增删原事务的任何 annotation、`userEvent` 或 `scrollIntoView` 标志。尤其 MUST NOT 加 `Transaction.addToHistory.of(false)`：history 对这种事务只记映射、不记改动（`@codemirror/commands` 的 history 实现），带文档改动的事务被这样标记后，用户这次编辑就再也撤销不了。原事务若带 `scrollIntoView`，滚动目标随之变成归一后的 head，仍在同一表格行内。带文档改动的事务按新文档算形状（实现注：用 `tr.state` 或映射后重解析，`tr.startState` 只对纯选区事务有效）。
- **单独的归一事务**，用于三种情形：M259 按压窗口关闭时；IME 组合结算完成后；绕过本过滤器的事务（撤销 / 重做以及其他 `filter: false` 的事务）落地后形状与 `state.selection` 仍不相等时。撤销那一条的来由：撤销恢复的是该次改动起点记下的选区，若起点恰在按压窗口内（尚未归一），撤销会还原出含管道符的选区，而撤销本身不经过过滤器。单独的归一事务 SHALL 排在本次更新之后 dispatch（CodeMirror 不允许在 update 回调里同步 dispatch），MUST 只改选区、不带 `scrollIntoView`、带 `Transaction.addToHistory.of(false)`、不触发揭示滚动——这几条约束只属于这一条路径。
- **不归一的时段**：指针拖拽进行中（M259 按压窗口内）只在形状上钳、不改选区，避免和鼠标抢落点；窗口内若发生编辑（按住鼠标同时键入，或按压期间触发编辑命令），系统 SHALL 先关闭窗口并归一、再执行编辑，与 M259「文档变化即关闭窗口」的既有口径一致。IME 组合期间（`compositionstart` 起到组合结算完成）MUST NOT 归一，MUST NOT 改写任何事务的选区——组合期的内部范围不是作者选区（「IME 组合范围与作者选区分离」），WebKit 的输入法在组合中选区被改写时可能中断或错位。组合标志 SHALL 写进一个 StateField，过滤器读这个 StateField；MUST NOT 只凭 `userEvent` 是否为 `input.type.compose` 判断，那会漏掉组合期间的纯选区事务。置位有两条路径：`compositionstart` 时**只在选区非空**才写（折叠光标上的组合归一本就不会发生；且避免多一次 dispatch 撞上 wikilink 候选「DOM 已是最终候选」时 compositionend 零 dispatch 的既有合同）；组合期间的 `input.type.compose` 回读事务由 `transactionFilter` **在同一事务里**补写——日文输入法在组合中做分节选中时把非空选区经 `input.type.compose` 回读进 `state.selection`，而组合起点若是折叠光标、`compositionstart` 没写标志，这一补写防止把分节选中当作者选区归一改写。清除仍由 `compositionend` 之后的组合结算回调置假。已知边界：折叠光标起步的组合，在第一次 `input.type.compose` 回读落地前，归一只作用于非空选区、对折叠光标本就不钳，故无窗口。

归一是幂等的：归一后两端都在 slot 内，形状函数对它给出同一区间，不再触发归一；形状函数是纯函数、不 dispatch，MUST NOT 与形状函数或揭示 / 滚动互相触发成环。只读会话同样归一（只改选区）。

**跨表格边界的选区**（一端在 grid 表内、另一端在表外，或两端分在两张表内；被完整包住的表不算「端点所在的表」）SHALL 是两类形状的组合：表外部分是线性范围；表内部分 SHALL 吸附为**整行**——从端点所在行到朝向另一端的表格边缘的全部行、全部列（⚠ 裁决点 3，推荐项）。线性部分 MUST NOT 吃掉表格与相邻内容之间的换行与空行：从表上方选入时线性部分止于表格之前最后一个非空行的行尾，从表下方选入时起于表格之后第一个非空行的行首——否则编辑后表格会贴上相邻段落、被解析成段落文本。表外端点本身落在这段空行上（或按上述规则得到的线性区间为空或倒置）时，线性部分为空，形状只剩吸附行。

**部件无关**：形状判定 SHALL 只读源码结构（表格模型的行、slot、内容区间与矩形 / 降级判定），MUST NOT 检测 widget 类型、cell DOM 元素、bbox、计算样式或 AX 文本，MUST NOT 按渲染字形猜形状；同一份判定 SHALL 被键盘扩选、指针、编辑入口、复制 / 剪切 / 粘贴、绘制层与测试断言共用，只此一处实现。绘制层可以为定位而测量 DOM，但测量 MUST 由形状驱动（形状给出要画的字符区间与 cell 集合），MUST NOT 反过来从 DOM 推形状。降级表与非矩形表按原始 Markdown 渲染（管道符可见），MUST NOT 产生 cell 矩形。将来新增的二维渲染结构 SHALL 通过提供同形的源码结构模型（行、格、内容区间）进入本合同，MUST NOT 在编辑入口按部件类型加分支。

**性能**：形状判定的工作量 SHALL 只与选区两端所在的表有关——被完整包进选区的表只按区间判定、编辑时不建模型，绘制时只给视口内已渲染的表整格着色；MUST NOT 引入全文档扫描，选区变化到绘制完成 MUST 留在 keypress-to-paint <16ms 合同内（ADR 0002 §6）。

**绘制合同**：线性部分 SHALL 按「live preview 装饰层」的「作者选区可见范围 MUST 等于编辑器选区范围」逐字符着色，grid 表格行上的字符除外；cell 矩形、整行吸附部分与**被线性范围完整包住的表**（含 `⌘A` 覆盖的表）SHALL 把被覆盖的每个 cell（含空 cell 与短行补出的空列）整格着色——被完整包住的表的全部 cell 都计入「被覆盖 cell 集合」，底色取编辑器选区带的真源 `--sel-band`（三主题同一 token 族）。表格行上 MUST NOT 绘制线性选中带；形状之外 MUST NOT 出现选中底色；cell 内线性范围的着色 MUST 只覆盖它选中的可见字符，MUST NOT 越出该 cell 的盒子。几何不变量：任意形状的全部选中呈现 MUST 落在被覆盖字符盒与被覆盖 cell 盒的并集之内（容差 1px），总高度 MUST NOT 超过被触及行的行盒高度之和——2026-12-09 的整窗涂色（选中带 716 × 33,554,428 px：CodeMirror 的选区层按文本行测量 grid 行，端点落在隐藏管道符旁的零宽位时坐标退化）即违反本条。整格着色 MUST NOT 改变任何 cell 的几何（只用底色与内描边，不改边框宽度、内边距与字形），按压期间（M259 窗口）、松开后与撤销后 cell 盒逐值相同；矩形形状下 MUST NOT 另画一个独立光标。

**键盘与指针**：扩选命令与 `⇧` 方向键在 grid 表格里的步长见 keymap-commands 的「shift-extend 扩选」。线性形状下 head 的落点 SHALL 是可停靠位（keymap-commands「可停靠」判据）；含 cell 矩形或整行吸附的形状下，head 只标识它所在的 cell，选中呈现与揭示滚动 MUST 取被覆盖 cell 的盒子，MUST NOT 取 head 位置的坐标——端点落在隐藏管道符两侧时，按文本行测量的选中带与坐标会退化（2026-12-09 合成复现：head 停在管道符右侧时 CodeMirror 选中带高 33,554,428 px，管道符左侧位的 `coordsAtPos` 是全零矩形），紧贴管道符的表（`|cx|d|`）里相邻 cell 的内容起点正好就在管道符旁；指针拖选、`⇧` 点击跨过 cell 时形状即为 cell 矩形，拖拽进行中整格着色实时跟随；cell 内双击选词沿用既有的原生选词（本 change 不改）；cell 内三击只选中该 cell 的内容（「指针选区的语法包裹外扩」）。**空 cell 上不带 `⇧` 的指针单击 / 双击 SHALL 把折叠光标落在该空 cell 的空 cell 落点**（slot 起点之后一位，零宽 slot 取起点；口径与「cell 矩形选区上的编辑」的键入落点同源），随后键入 SHALL 落进该 cell、MUST NOT 选中整张表；单击的落点 SHALL 在松开时补正（按下交给编辑器自己的指针选区，松开时选区仍为折叠光标才挪到落点），因此**从空 cell 起步的拖选**与**`⇧` 点击空 cell** SHALL 照上句「指针拖选、`⇧` 点击跨过 cell 时形状即为 cell 矩形」处置——拖到另一格成矩形，`⇧` 点击从原 anchor 扩选（评审 r1-delta4 R5-P2-1：按下即接管曾把这两种手势吃成一个折叠光标）——原生点击在空 cell 上没有可选中的词，WKWebView 曾把它扩成整张表（Alex 2026-12-10 现场），系统 SHALL 在 live preview 的 mousedown 处理器里接管空 cell 上单击 / 双击的落点。

**空 cell 的编辑位置**（Alex 2026-12-10 真机现场：清空一格后光标画成整行高、停在空 cell 与下一格的分界上；在空 cell 里用中文输入法组合，marked text 进了相邻 cell 的 DOM、字母重复）：非零宽的空 cell（slot 只含对齐空白，如 `|  |`、`| |`）SHALL 把 slot 的源码空白作为可编辑文本保留在该 cell 元素之内，空态只由 cell 元素自身的 class 与属性表达（读屏名「空单元格」、最小高度不变）；MUST NOT 用原子 widget 替换整个 slot——widget 里没有可编辑的文本位置，CodeMirror 只能把光标与原生 DOM 选区放在 widget 外缘，于是光标按 grid 行盒测量、输入法把 marked text 写进相邻节点。不变量（对任意非零宽空 cell：表头行或数据行 × 列位置首 / 中 / 末 × 对齐空白 1–3 个 × 有无首尾管道 × 有无容器前缀）：折叠光标落在该 cell 的空 cell 落点时，（a）原生 DOM 选区的焦点 SHALL 是该 cell 元素之内的文本节点；（b）编辑器绘制的光标矩形 SHALL 落在该 cell 盒之内（容差 1px），高度 SHALL 不超过该 cell 的计算行高（容差 1px），MUST NOT 取 grid 行盒的高度；（c）在此处开始的 IME 组合，marked text 的 DOM SHALL 留在该 cell 元素之内，组合提交后文字 SHALL 落进该 cell 的 slot，相邻 cell、管道符与对齐空白逐字节不变。**关联方向**：slot 两端紧挨着被隐藏的管道符，CodeMirror 按光标的关联方向（`assoc`）挑 DOM 落点，朝向隐藏管道符的一侧会把原生 DOM 选区放到行元素层级（`| |` 这类单空白空 cell 的落点恰是 slot 末端）。因此折叠光标停在任一非零宽 slot 的末端时 SHALL 关联前一个字符（`assoc = -1`），停在 slot 起点时 SHALL 关联后一个字符（`assoc ≠ -1`），位置不变；改写走「钳后的线性范围 SHALL 归一进 `state.selection`」的同事务与单独事务两条路径，组合标志在场时与组合回读事务 MUST NOT 改写。这是对编辑器原生关联方向的归一，不是第二套 caret 模型；它对非空 cell 的 slot 两端同样成立（紧贴管道的 `|cx|` 在 `x` 之后的光标同理）。零宽 slot（短行补出的空列、紧贴的 `||`）没有源码字节承载文本位置，仍以插入点 widget 呈现，不在本不变量之内（已知边界）。空 cell 的落点、整格着色、结构后置校验、管道规则、读屏名与复制语义不随呈现方式改变。

**容器链**：表格在引用、callout、列表项（任意容器链，见「Markdown 渲染保真」的容器平移不变量）里时，形状判定与表外同一口径；编辑 MUST NOT 触碰容器前缀（`>`、项缩进）——它们在 cell 内容区间之外；整格着色随容器平移，容器竖线在选中态下照常可见。

**只读会话**（`EditorState.readOnly`）：形状判定与绘制照常（可选中、可复制），一切编辑动作不改文档（既有只读合同）。IME 组合期由 CodeMirror 持有的内部范围按「IME 组合范围与作者选区分离」处置，不是作者选区，不进本合同。

#### Scenario: 同一 cell 内的选区是线性范围

- **GIVEN** 文档含 grid 表格行 `| cx | d | 甲 |`，光标停在 `c` 之前
- **WHEN** 按两次 `⇧→`（或 `⌃⇧F`）
- **THEN** 选区为 `cx`，形状是线性范围，着色只覆盖 `c`、`x` 两个字形、不越出该 cell 的盒子；键入 `Q` 后该行为 `| Q | d | 甲 |`

#### Scenario: 空 cell 上的单击 / 双击落折叠光标到空 cell 落点

- **GIVEN** 文档为 `| a | b |\n| --- | --- |\n|  | d |\n`（数据行首格是空 cell）
- **WHEN** 指针分别单击、双击该空 cell
- **THEN** 两种情况折叠光标都落在该空 cell 的空 cell 落点（slot 起点之后一位），MUST NOT 选中整张表、MUST NOT 留下非空选区
- **AND** 随后键入 `Q` 得 `| Q | d |`，`a`、`b`、`d` 与管道符、对齐空白逐字节不变

#### Scenario: 空 cell 里的光标与 IME 组合留在该格（2026-12-10 真机现场）

- **GIVEN** 生成器给出的含非零宽空 cell 的 grid 表（表头行 / 数据行 × 首 / 中 / 末列 × 对齐空白 1–3 个 × 有无首尾管道 × 顶层 / 引用里），以及清空一格后得到的空 cell
- **WHEN** 折叠光标落在空 cell 落点（单击该空 cell，或程序化设选区）
- **THEN** 原生 DOM 选区的焦点是该 cell 元素之内的文本节点；光标矩形落在该 cell 盒之内（容差 1px），高度不超过该 cell 的计算行高（容差 1px）
- **AND** 在此开始一次 IME 组合（marked text `shi`，随后提交 `是`）：组合期间 marked text 的 DOM 在该 cell 元素之内；提交后该 cell 的 slot 含 `是`，同行其余 cell 与管道符逐字节不变
- **AND** 反向必红：以原子 widget 替换空 cell 的 slot 时，上述（a）（b）（c）至少一条判红

#### Scenario: 越过 cell 内容边缘即成为 cell 矩形（2026-12-09 现场）

- **GIVEN** 同一文档，光标停在 `c` 之前
- **WHEN** 按三次 `⇧→`（或 `⌃⇧F`）
- **THEN** 第三次按键让 head 越过隐藏管道符落到 `d` 所在 cell 的内容起点，形状是 `cx`、`d` 两格的 cell 矩形：两格整格着色，同行的 `甲`、其它行与表格外内容都不着色，选中呈现落在两格盒的并集之内（MUST NOT 出现整窗选中带）；`EditorState.doc` 逐字节不变
- **AND** 随后键入 `Q`，该行变为 `| Q |  | 甲 |`（列数不变），MUST NOT 写成 `| Q d | 甲 |`

#### Scenario: 选中呈现恒不超出形状（属性判据）

- **WHEN** 对生成器给出的文档（段落 / 列表 / 引用 / callout / 容器里的表 × 列数 1–6 × 有无对齐空白 × 有无首尾管道 × 短行补空列 × CJK 与组合字素）与选区端点对（含落在隐藏管道符两侧、分隔行、行首尾、容器前缀上的端点；正反两个方向）逐一建立选区，并在三种主题下读选中呈现的全部矩形与被覆盖字符 / cell 的盒子
- **THEN** 每个样本都满足：选中呈现 ⊆ 被覆盖盒子并集（容差 1px）、总高度 ≤ 被触及行盒高度之和、被覆盖 cell 集合与形状函数给出的集合逐一相等、被覆盖的可见字符无洞；把绘制层回退为「按源码区间画线性带」的变体时，判据 MUST 在含隐藏管道符端点的样本上判红

#### Scenario: 从段落选进表格吸附整行

- **GIVEN** 文档为一段落、空行、三行数据的 grid 表格、空行、一段落
- **WHEN** 从上方段落中间起拖选（或按 `⇧↓`）到表格第二数据行的某个 cell 内
- **THEN** 形状是「段落从起点到行尾的线性范围」+「表头行到第二数据行的整行」：段落那一段逐字符着色，被吸附的行全部 cell 整格着色，第三数据行与下方段落不着色；段落与表格之间的空行不在线性部分内；文档逐字节不变

#### Scenario: 完整包住整张表的选区是线性范围

- **WHEN** 选区两端分别在表格上方与下方的段落里
- **THEN** 形状是一个线性范围，整张表的源码都在其中：段落部分逐字符着色，表格的全部 cell 整格着色，表格行上没有线性选中带；按 Delete 后整张表的源码随选区一起删除，不残留半张表
- **AND** 文档以 grid 表格开头或结尾时按 `⌘A`，形状同样是一个线性范围（起点 0 与终点 `doc.length` 恰在表格边缘也算完整包住）；键入 `Q` 后文档为 `Q`

#### Scenario: 表格行边缘与容器前缀上的端点钳进 cell，分隔行上的端点成为矩形

- **GIVEN** 文档为 `> | a | b |\n> | --- | --- |\n> | c | d |\n`（引用里的表）
- **WHEN** 分别建立下列选区：anchor 在数据行行首管道之前、head 在 `c` 之后；anchor 在 `d` 之前、head 在数据行行尾管道之后；anchor 在数据行的 `> ` 上、head 在 `c` 之后；anchor 在表头 `a` 之前、head 在分隔行第一列的 `---` 中间
- **THEN** 前三个选区的形状是钳后的线性范围（分别是 `c`、`d`、`c`），且 `state.selection` 已被归一为同一区间；第四个是表头行第一列的 1×1 cell 矩形（`state.selection` 不变）；随后键入 `Q`，各自只把 `c` / `d` / `c` / `a` 换成 `Q`，管道符、对齐空白、分隔行与 `> ` 逐字节保留
- **AND** 文档为 `| x | hello |\n| --- | --- |\n`，光标在 `he` 之后按 `⌘⇧→`（head 落到行尾管道之后）再键入 `Q`：形状是 `llo` 的线性范围，表头行变为 `| x | heQ |`
- **AND** 属性判据：任意端点组合下，端点在表格内的线性形状，其区间 MUST NOT 含管道符、换行、分隔行字节或容器前缀字节
- **AND** 在 `| x | hello |` 的 `⌘⇧→` 选区（归一后为 `llo`）上分别执行 `⌘X`、拖动这块选区到段落里、开始一次 IME 组合、`⌃D`：每一次之后文档里的每一根管道符都逐字节保留
- **AND** 顶层表格行带前导缩进（`  | a | b |`）时，anchor 在缩进上、head 在 `a` 之后：形状是钳后的线性范围 `a`，MUST NOT 被当成跨表格边界的组合
- **AND** 指针从 `hello` 中间拖到行尾之外：按住期间 `state.selection` 不被改写（只在形状上钳），松开后以一个只改选区、不滚动、不进撤销历史的事务归一；再按一次 `⌘⇧→` 后形状与选区不变（幂等）
- **AND** 折叠光标停在数据行行尾管道之外并开始一次 IME 组合：组合期间任何事务的选区都不被改写（形状函数不对折叠光标钳；折叠光标起步时 `compositionstart` 不写标志，第一次 `input.type.compose` 回读由过滤器补写、此后过滤器不归一——分节选中的非空选区回读也不被改写）；组合结算后若形状与选区不等，以一个单独的只改选区事务补做
- **AND** 拖拽按压期间一条与表格无关的文档改动落地（关闭按压窗口，其起点选区未归一并被记进历史），随后撤销这次改动：撤销还原出的含尾管道选区在本次更新之后被单独归一，此后按 `⌘X` 管道符逐字节保留
- **AND** 按压窗口内发生键入：先关闭窗口并归一、再按归一后的选区编辑；同事务路径归一过的编辑仍可一次撤销（同事务路径不加 `addToHistory: false`）

#### Scenario: 容器里的表同一口径

- **GIVEN** 表格位于 `> ` 引用里，或列表项里的引用里（`- 项` 下接 `  > | a | b |` 一类）
- **WHEN** 在表内建立跨 cell 选区并键入，或从引用里的段落选进表格后删除
- **THEN** 形状与表外同形的输入相同；编辑只改被覆盖 cell 的内容区间，每行的 `>` 与项缩进逐字节保留；整格着色随容器平移，竖线在选中态下照常可见

#### Scenario: 只读会话可选可复制、不可改

- **GIVEN** vault 外只读会话打开含 grid 表格的文档
- **WHEN** 跨 cell 拖选，随后复制、键入、按 Delete、粘贴
- **THEN** 两格整格着色，复制得到该矩形的序列化文本（「cell 矩形选区上的编辑」的复制口径）；键入、Delete、粘贴都不改文档、不产生撤销步与保存调用

### Requirement: cell 矩形选区上的编辑

选区形状含 cell 矩形（含跨表格边界选区的整行吸附部分，形状口径见「选区形状：线性范围与 cell 矩形」）时，编辑 SHALL 只改被覆盖 cell 的**内容区间**，MUST NOT 改动内容区间之外的任何既有表格字节（管道符、对齐空白、分隔行、容器前缀）。会新增字节的情形只有两种。其一是向短行补出的空列写入非空值：该列在源码里没有 slot，系统 SHALL 在该行末尾按列序追加缺失的 cell（以 ` | ` 分隔；该行原有收尾管道时新 cell 之后同样补收尾管道），追加后该行 cell 数仍不超过表头列数，列数不变；写入空值（清空）时 MUST NOT 追加任何字节。其二是下一段的补竖线。

**结构后置校验**：部分覆盖的表在编辑后 MUST 仍被解析为同一张矩形且未降级的 grid 表，行数、列数与每个未被覆盖 cell 的行列位置都不变。系统 SHALL 在 dispatch 之前，用与渲染同一份 lezer GFM 解析器重新解析结果源码里该表所在的块，并逐格比对；MUST NOT 只凭「没删管道符」推定结构完好。原因：首尾无管道符的行被清空首格（或整行）后，GFM 会把剩下的第一根管道符读成行首管道，数据错列，表头行被清空时整张表不再是表（本 change 的合成探针：6 种表形态 × 6 种清空方式共 36 个样本，20 个失效，全部是无行首管道的形态；证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/propose-table-selection-shape-dec09/structure-probe-out.json`）。此时系统 SHALL 只给受影响的那一行补竖线——该行首格被清空且没有行首管道时补行首竖线（容器前缀之后），末格被清空且没有行尾管道时补行尾竖线——再校验一次（⚠ 裁决点 10，推荐项；GFM 允许同一张表各行的首尾管道不一致，「use of leading and trailing pipes may be inconsistent」，Example 199；同一探针里补竖线后 36 个样本全部通过）。这是 ADR 0003 §3「永不改写源文件格式」之下的一个显式例外：补的字符只服务于执行用户发起的这次编辑、只落在被编辑的行上，MUST NOT 顺带规范化同表的其他行。补后仍不通过时 SHALL 整次拒绝、文档与选区不变并给出说明；任何情况下 MUST NOT 让表格降级、错列或变成段落。只有被线性范围完整包住的表才会随选区整表删除。逐动作口径：

- **键入**（`insertText`，含 IME 组合提交）：矩形**左上角**的 cell（阅读序第一格，与拖选方向无关；⚠ 裁决点 1，推荐项）的内容 SHALL 替换为键入文本，其余被覆盖 cell 清空；光标落在键入文本之后，形状回到线性。**落点口径**：写入空 cell 时插入点 SHALL 是 slot 起点之后一位（左侧对齐空白之后；slot 为零宽时取 slot 起点），因此清空后的 `|  |` 再写入得到 `| Q |`。非零宽空 cell 的 slot 空白在 DOM 里是该 cell 之内的文本（「选区形状：线性范围与 cell 矩形」的「空 cell 的编辑位置」），这个落点是真实的文本位置；零宽 slot 的落点在插入点 widget 旁。DOM 回读把光标落在 slot 闭区间内任何一处（含 slot 两端），按 `cellClamp` 的闭区间归属仍是同一 cell，形状 MUST 不变（单测钉住）。跨表格边界时：键入文本替换线性部分，被吸附的整行全部清空，光标落在线性部分的键入文本之后。键入文本里未转义的 `|` 按「表格 cell 内的原生键入与单字符删除」的转义口径写成 `\|`。
- **删除**（Backspace / Delete 及词、行删除变体，以及 `⌃D` / `⌃H` / `⌃K` / `⌥D` / `⌥⌫`，见 keymap-commands「表格 cell 的删除边界」）：被覆盖 cell 的内容区间 SHALL 替换为空串，对齐空白与管道符保留（`| cx | d |` → `|  |  |`）；跨边界时线性部分按源码精确删除、吸附行清空。删除后形状保持，被清空的格仍整格着色（⚠ 裁决点 6，推荐项）：anchor / head 分别落在原 anchor cell 与原 head cell 的内容起点（空 cell 按上一条的落点口径）。
- **Enter / Shift-Enter**：只消费，文档与形状不变（「Enter 换行与自动缩进」的 grid 条）。
- **粘贴**：剪贴板内容 SHALL 先解析为格子块——带 `text/html` 表格时取表格，`text/plain` 含 Tab 时按 TSV（Tab 分格、换行分行）；不含 Tab 的单行或多行纯文本是**一个格的值**，多行以空格连接（GFM §4.10：「Block-level elements cannot be inserted in a table」）。一个格的值（1×1 块）SHALL 写进矩形覆盖的**每一个** cell（⚠ 裁决点 2，推荐项；与 prosemirror-tables 的 `clipCells` 平铺、Typora「A single cell fills every selected cell」同向）。w×h（多于一格）的格子块 SHALL 以矩形左上角为起点逐格写入，矩形内没被写到的格清空；块在任一方向上超出矩形时 SHALL 整次拒绝、文档与选区不变并给出说明（写明块与矩形的行列数；⚠ 裁决点 5，推荐项），MUST NOT 写到矩形之外，MUST NOT 自动加行加列，MUST NOT 静默截断或平铺。跨表格边界的形状上粘贴格子块同样整次拒绝；粘贴一个格的值时按键入口径处置（替换线性部分、吸附行清空）。写入的每个格值 SHALL 把未转义的 `|` 写成 `\|`、把换行与 Tab 换成空格。剪贴板没有可插入文本时按既有的严格空操作处置（clipboard-image-paste「无可插入文本时是严格空操作」口径）。剪贴板是图片时，矩形与跨表格边界形状上 SHALL 整次拒绝并给出说明：不落盘图片文件、不改文档（把同一个图片引用写进多个格不是可预期的结果）；折叠光标与 cell 内线性选区上的图片粘贴沿用 clipboard-image-paste 既有通道。粘贴 URL 时由本条的格值口径处置，CodeMirror 默认的 `pasteURLAsLink`（把选区源码包成链接）MUST NOT 作用于含 cell 矩形的形状——那会把隐藏管道符包进链接标签。
- **复制 / 剪切**：cell 矩形的 `text/plain` SHALL 是 TSV——格间 Tab、行间换行，格值取 cell 内容源码，`\|` 还原为 `|`，格值里的字面 Tab 换成空格（否则 TSV 会错格）（⚠ 裁决点 4，推荐项）；`text/html` SHALL 是同形的 `<table>`，每格内容是同一格值经 HTML 转义后的纯文本（不渲染行内标记，贴回 Lumir 时源码逐字还原）。跨表格边界的选区：`text/plain` 是线性部分的源码与吸附行的源码行，按文档顺序拼接（与线性复制同口径）。剪切 = 复制 + 删除，是一个撤销步。
- **IME**：在矩形形状上开始组合时，系统 SHALL 在输入法取得插入点之前把形状收拢为「被覆盖 cell 全部清空、光标在左上格内容起点」，随后的组合按 cell 内组合的既有路径进行（交回原生 IME）——收拢后的光标在左上格的空 cell 落点，按「空 cell 的编辑位置」是该格之内的真实文本位置，marked text 与提交的文字 SHALL 留在左上格；收拢与组合提交 MUST 合成一个撤销步；组合以空串结束（取消）时 SHALL 撤回这次收拢，文档与形状回到组合前。**判据只看结果、不看事件序**（Alex 2026-12-11 真机现场：提交正确，但要按三次 ⌘Z 才回到原文——第一次清掉「是」、第二次只挪了光标、第三次才还原；按 Esc 取消后两格停在清空态）：从收拢起到这次组合**结算完成**（`compositionend` 之后、CM 回读完最终文本，即共享组合生命周期 `scheduleCompositionSettle`）为一个组合会话。结算时：（a）文档不等于收拢后的文档（有提交）——会话内的全部文档改动 SHALL 恰好占一个撤销步：撤销栈深度 = 收拢前深度 + 1，一次 undo 恢复收拢前的文档与矩形选区，一次 redo 恢复提交后的文档；提交结算后（无论单事件路径还是退路 ChangeSet 合成重放）折叠光标 SHALL 是一个落在提交文本之后的光标（左上格提交文本末尾），redo 恢复同一折叠光标——2026-12-11 真机现场退路重放曾把光标落在提交文本之前；（b）文档等于收拢后的文档（取消：无论输入法以 `deleteCompositionText`、空 `insertCompositionText`、`compositionend` 先于删除 marked text 到达，还是 `compositionend.data` 非空）——SHALL 撤回收拢，文档与矩形选区回到组合前、撤销栈深度回到收拢前。两条都 MUST NOT 依赖输入法给的 `userEvent` 标签、事件间隔或 `compositionend.data`。会话内与结算后的纯选区修正（关联方向、钳后归一）MUST 带 `addToHistory: false`，MUST NOT 自成一个撤销步或把选区记进撤销史。会话结束条件穷举为两类：仍需结算判定（blur、切标签 / 关标签 / `setState`、结算超时，都在 pending 回读清空后只跑一次判定）；直接放弃、不判定（外来改文档事务：`trustedLoad`、`backupRestore`、undo / redo、Lumir 命令），放弃时落诊断。
- **组合会话与改名对账 / URL 取标题**（design.md §14.2 (d)，行为变化，报 Alex）：改名对账（`applySessionChanges`，`appRewrite` annotation）SHALL 带 `Transaction.addToHistory.of(false)`——它让内存与已改过的磁盘保持一致，MUST NOT 成为一个可撤销步骤，⌘Z MUST NOT 撤销它（撤销即把已改过的旧名写回磁盘，评审 r1 P1-1 同源）；前台与后台会话分支同口径。改名对账在组合会话期间落地时不结束会话，会话维护的「组合净改动」用 `ChangeSet.map` 把后续组合拍变基到改名之后。粘贴 URL 后异步返回的标题升级（纯装饰、异步、延迟安全）在组合会话期间 SHALL 推迟、结算后 flush——现取挂起项重算、不缓存 change，落在提交拍入栈之后、带 `isolateHistory.of("full")`（标题升级仍是一个独立的撤销步）；文档在等待期已不兼容变化则安全丢弃；保存 / 退出前尽力冲刷一次，失败只落诊断、照常保存。
- **其余原生输入一律拒绝（DOM 入口）**：矩形形状下，上面没有列出、会改文档的原生输入（拼写替换 `insertReplacementText`、格式化类 inputType 等）SHALL 在 `beforeinput` 被消费且不改文档，MUST NOT 落到浏览器原生路径——矩形对应的 `state.selection` 仍是一段跨隐藏管道符的源码区间，任何未接管的原生编辑都会按这段区间执行。
- **拖放**：CodeMirror 自己处理 `dragstart` / `drop` 并直接 dispatch（`@codemirror/view` 6.43.15 的 `handlers.dragstart` 把选区源码切片写进 dataTransfer，同编辑器内拖放以 `move.drop` 删除原区间），不经过 `beforeinput`。形状含 cell 矩形或组合时 `dragstart` SHALL 被阻止（不能拖走一块格子）；落点在 grid 表格 cell 内的 `drop` SHALL 按「表格 cell 内的原生键入与单字符删除」的 cell 内粘贴口径处置（压平换行、转义管道符）。
- **事务层兜底**：照只读会话「DOM 入口拒收 + 事务层兜底，两层同判据」的先例（`src/editor.ts` 的可编辑性 Compartment 注释），系统 SHALL 装一个 `EditorState.transactionFilter`：起点状态的形状含 cell 矩形或组合，且事务的某个改动区间（按起点文档计）与「当前形状涉及的表」的源码区间相交时——判据取第一张涉及的表的 `from` 到最后一张的 `to`；涉及的表 = 矩形所在的表与组合里被吸附行的表——不带矩形编辑模块 annotation 的这次事务 SHALL 整次拒收（文档与选区不变）。本闸只管**用户直接输入**的写入——事务的 userEvent 属于键入 / 删除 / 粘贴 / 拖放 / 剪切族（`input.type`、`input.delete`、`delete`、`input.paste`、`input.drop`、`move.drop`、`input.cut`，按 CodeMirror `isUserEvent` 的前缀口径），这些入口按跨隐藏管道符的源码区间执行才会伤表；被拒的是用户这一刻的操作、而它没有执行，SHALL 给一句说明（ADR 0009 Decision 8）。不属于直接输入族的写入（应用自己发起的改写、不带 userEvent 的程序化写入）MUST NOT 被本闸拦下——「带 userEvent」不等于「用户这一刻发起」：改名对账以 `input.rewrite` 写入，拦下它会静默丢掉磁盘上已改过的引用（评审 r1 P1-1）。改动区间全部落在该范围之外的写入 MUST 照常落地、MUST NOT 给说明。豁免点名如下，MUST NOT 用「装载类事务」之类的描述代替判据：带 `appRewrite` annotation 的应用改写（改名对账 `applySessionChanges`，经 `src/main.ts` 的 `retargetSession`；粘贴 URL 后异步返回的标题升级——它带 `input.paste`，不点名会在用户取标题等待期间框选了表格多格时被拦下）；带 `trustedLoad` annotation 的事务（打开文件与外部重载，`src/editor.ts` 的 `dispatchTrusted`）；带新增的 `backupRestore` annotation 的崩溃备份恢复（`src/save-controller.ts` 的恢复路径今天以一条不带 annotation 的整篇替换写入备份，随后无条件提示「已恢复」——不加 annotation 它会被本闸拦下而提示照弹）；撤销 / 重做由 `@codemirror/commands` 以 `filter: false` dispatch，本就不经过 `transactionFilter`，无需也不得另写豁免。带矩形编辑 annotation 的事务在 dispatch 前已过结构后置校验。这一层兜住 DOM 入口之外、以直接输入族 userEvent 派发并碰到表格的写入路径——CodeMirror 内部的 cut / paste / drop，以及 Lumir 自己以这些 userEvent 派发的命令；不带直接输入族 userEvent 的写入不在本层保护之内（评审 r1-delta）。因此今后新增的任何**带 userEvent 的**会改文档命令 MUST 二选一：先问形状（形状含 cell 矩形或组合时交给矩形编辑模块），或以直接输入族 userEvent 派发（从而受本层约束）；带 userEvent、但既不问形状、也不用直接输入族的改文档事务 MUST 在 `tests/unit/user-event-vocabulary.test.ts` 的允许清单里逐条登记理由（为什么不会按跨隐藏管道符的源码区间改表），未登记即判红。**不带 userEvent 的改文档事务**（`view.dispatch({ changes })`）不经本闸的 userEvent 判定、词表测试也扫不到（无事件名可扫），MUST 带 `rectEdit` / `appRewrite` annotation（被豁免点名），或在允许清单里登记理由——否则矩形形状下仍会按跨隐藏管道符的源码区间改表。

每个动作 MUST 是一个撤销步：一次 undo 恢复动作前的文档与选区（形状随之恢复），一次 redo 恢复动作后状态。dirty MUST 按当前文档与 `cleanDoc` 逐字比较；显式保存载荷 MUST 逐字等于当前 `EditorState.doc`。只读会话里所有编辑动作 MUST NOT 改文档，复制照常。接管判据 SHALL 只读 `EditorState`（形状函数）与输入事件类型，MUST NOT 读 DOM / AX 的文本形状。

#### Scenario: 键入进左上格、其余格清空

- **GIVEN** 文档为 `| a | b |\n| --- | --- |\n| c | d |\n| e | f |\n`，选区从 `f` 拖到 `c`（反向）
- **WHEN** 键入 `Q`
- **THEN** 文档变为 `| a | b |\n| --- | --- |\n| Q |  |\n|  |  |\n`，光标在 `Q` 之后；表格仍是两列、三行的 grid
- **AND** 一次 undo 恢复原文与原选区（两行两列整格着色），一次 redo 恢复键入后状态

#### Scenario: Delete 清空内容、保留结构

- **GIVEN** 同一文档，选区覆盖 `c` 到 `f` 的四格
- **WHEN** 按 Delete（或 Backspace、`⌃D`、`⌃K`）
- **THEN** 文档变为 `| a | b |\n| --- | --- |\n|  |  |\n|  |  |\n`，四格仍整格着色；`⌘S` 的落盘全文等于当前 `EditorState.doc`

#### Scenario: 粘贴一段文字与粘贴格子块

- **GIVEN** 同一文档（`| a | b |\n| --- | --- |\n| c | d |\n| e | f |\n`）
- **WHEN** 选区覆盖 `c`、`d` 两格时粘贴 `x|y`；选区覆盖 `c` 到 `f` 四格时粘贴 `1\t2\n3\t4`；同一四格选区粘贴 `1\t2`；选区覆盖 `c`、`d` 两格时粘贴 `1\t2\n3\t4`
- **THEN** 第一组数据行变为 `| x\|y | x\|y |`（一个格的值写进每个被覆盖的格，管道符转义）；第二组两行数据变为 `| 1 | 2 |` 与 `| 3 | 4 |`；第三组变为 `| 1 | 2 |` 与 `|  |  |`（块没写到的格清空）
- **AND** 第四组的块（2 行）比矩形（1 行）大：整次拒绝，文档、选区与撤销栈不变，说明里写出 2×2 与 1×2；每个成功的粘贴都是一个撤销步

#### Scenario: 向短行补出的空列写入

- **GIVEN** 文档为 `| a | b |\n| --- | --- |\n| c |\n`（数据行短一格，按 GFM 补出空列），选区覆盖 `c` 与补出的空格
- **WHEN** 键入 `Q`；另一组输入里粘贴 `1\t2`；第三组按 Delete
- **THEN** 第一组数据行为 `| Q |`（左上格写入，补出的空列仍为空、不追加字节）；第二组为 `| 1 | 2 |`（在行尾按列序追加缺失的 cell，列数仍是 2）；第三组为 `|  |`，MUST NOT 追加任何字节
- **AND** 三组结果都仍是两列的 grid 表，一次 undo 恢复原文

#### Scenario: 无首尾管道符的表上清空首格

- **GIVEN** 文档为 `a | b\n--- | ---\nc | d\n`（无首尾管道符的 GFM 表）
- **WHEN** 选中 `c`、`d` 两格按 Delete；另一组输入选中表头 `a`、`b` 两格按 Delete；第三组选中 `d` 一格（1×1）按 Delete
- **THEN** 第一组数据行变为 `|  |  |`（只给这一行补首尾竖线，表头行与分隔行逐字节不变）；第二组表头行变为 `|  |  |`；第三组数据行变为 `c | `（清空末格不需要补竖线）；三组结果都仍是两列 grid、未覆盖的格留在原列
- **AND** 结构后置校验判出补竖线后仍不成立的输入时（由测试注入的变异体），整次拒绝，文档与撤销栈不变并给出说明

#### Scenario: 绕过 DOM 入口的写入被事务层拦下

- **GIVEN** 选区覆盖 `c`、`d` 两格（`| a | b |\n| --- | --- |\n| c | d |\n`）
- **WHEN** 尝试拖动这块选区；另一组输入里由测试直接 dispatch 一个不带矩形编辑 annotation、带用户删除事件（`delete.selection`）、删除 `[26,31)` 的事务；第三组在矩形形状上执行一次撤销
- **THEN** 拖动不开始；未标记的用户删除被整次拒收，文档逐字节不变并给出一次说明；撤销照常执行（`filter: false`）
- **AND** 同一矩形选区下，改名对账（`input.rewrite` + `appRewrite`）改写段落与 cell 里的两处 `[[old]]` 照常落地、不给说明；不带 userEvent 的程序化写入照常落地、不给说明
- **AND** 同一矩形选区下，一个只改表格之外段落的未标记事务（模拟粘贴 URL 后的标题升级）照常落地、不给说明；带 `trustedLoad` 的整篇重载与带 `backupRestore` 的备份恢复照常落地

#### Scenario: 复制得到 TSV 与同形 HTML 表格

- **GIVEN** 文档为 `| a | b |\n| --- | --- |\n| c\| | d |\n`，选区覆盖两行两列
- **WHEN** 复制
- **THEN** `text/plain` 为 `a\tb\nc|\td`，`text/html` 为两行两列的 `<table>`；剪切得到同一剪贴板内容，并与 Delete 同一文档结果、一个撤销步

#### Scenario: 从段落选进表格后键入

- **GIVEN** 文档为 `前文甲乙\n\n| a | b |\n| --- | --- |\n| c | d |\n`，选区从 `乙` 之前到 `c` 所在 cell
- **WHEN** 键入 `Q`
- **THEN** 文档变为 `前文甲Q\n\n|  |  |\n| --- | --- |\n|  |  |\n`：线性部分 `乙` 被替换，段落与表格之间的空行保留，被吸附的表头行与第一数据行清空，表格仍是两列 grid

#### Scenario: 矩形上开始 IME 组合

- **GIVEN** 选区覆盖 `c`、`d` 两格
- **WHEN** 用中文输入法组合输入并提交 `是`；另一组输入里组合开始后取消
- **THEN** 提交后数据行为 `| 是 |  |`，一次 undo 恢复原文与两格选区；取消后文档与两格选区都回到组合前
- **AND** 输入法的事件序不同（marked text 的首次回读不带 `input.type.compose`、组合中夹着纯选区回读、提交与组合相隔超过撤销并组间隔；取消以 `deleteCompositionText` 或 `compositionend` 先到、随后才删 marked text 的次序到达）时，结果同上：提交后撤销栈只比收拢前多一步，取消后撤销栈深度与收拢前相同

#### Scenario: 组合中混入改名对账，⌘Z 不撤销改名

- **GIVEN** 选区覆盖 `c`、`d` 两格，组合会话活跃，组合中一条改名对账（`appRewrite` + `addToHistory:false`）把段落里的一处引用改成新名
- **WHEN** 组合提交；另一组输入里组合取消
- **THEN** 提交后一次 ⌘Z 只撤销收拢与组合提交，MUST NOT 撤销改名对账；取消后文档 = 组合前原文 + 改名结果，矩形选区是改名映射后的结果，撤销栈深度与收拢前相同

#### Scenario: 未列出的原生输入被拒绝

- **GIVEN** 选区覆盖 `c`、`d` 两格
- **WHEN** 触发拼写替换，或把一段文字拖放进该选区
- **THEN** 文档逐字节不变，选区不变，不产生撤销步

### Requirement: IME 组合与键入的撤销分组

组合的首拍回读若在 compositionend 之后到达、被标为精确的 `input.type.compose`（不带 `.start`，即 CM 在 compositionend 清掉 `compositionFirstChange` 后、50ms 窗口内回读的首拍），系统 SHALL 把它改标为组合首拍（`input.type.compose.start`），使其按「`compose.start` 不与前一普通输入并组」的既有规则（329fda90）另起事件，MUST NOT 因 `@codemirror/commands` 6.11.1 dist L507 对精确 `input.type.compose` 的无条件并入而合并进早于本次组合的无关撤销步。改标 MUST 只作用于「本次组合还没有任何 `.start` 回读」的那一拍，其余组合拍保留既有组内合并；改标 MUST 保留原事务的 effects 与 annotations（含 `Transaction.time` 与组合标志 `setComposing`）。

在非空线性选区上开始组合（选区被替换为 marked text）、随后取消（Esc）时，文档与选区 SHALL 回到组合前——被替换的选区文本 SHALL 恢复（Alex 2026-12-11 裁决「A。」）。判据 SHALL 按**结果**判：结算后的文档恰好等于「组合前文档删去被替换区间」且该处无插入，MUST NOT 用 `compositionend.data`（Safari 取消时把 marked text 当 data 送来）；不用「组合净改动为空」（后者把选区替换本身也算进净改动、会把取消误判为提交）。

IME 组合提交后紧接的拉丁键入的分组 SHALL 与现状（master）相同：CM 在分组窗口内、位置相邻、且无纯选区回读打断时并组为一步，有光标移动 / 选区变化等离散动作打断时为两步；口径以原生 TextEdit 对照为准（不写死「并组」，避免原生验收撞上 WebKit 选区回读打断的做不到的断言）。

不经 composition 的整句插入（`insertText` / `insertReplacementText`，如听写、整句上屏输入法）SHALL 是一个撤销步，不开启组合会话，分组与现状相同。

`input.type.compose.start` MUST NOT 因与前一笔普通输入时间相邻而并入同一历史事件（列表 marker 规则，329fda90；本 requirement 不改写该规则，普通组合仍不与刚键入的列表 marker 并组，条款仍由「列表内容起点输入的跨层一致性」requirement 持有）。

#### Scenario: 组合不并入更早的无关步骤

- **WHEN** 键入一段普通文本并停顿（超过 CM 分组窗口），随后开始一次提交（其间没有带 `.start` 的 marked text 回读、最终文本回读落在 compositionend 之后），再按一次 ⌘Z
- **THEN** 该次组合是独立的一个撤销步：一次 ⌘Z 只撤掉本次组合、MUST NOT 连同更早那段无关文本一起撤掉

#### Scenario: 非空选区上组合后取消恢复被替换文本

- **WHEN** 选中一个词后开始中文组合输入，随后按 Esc 取消（未提交任何候选）
- **THEN** 文档与选区回到组合前：被替换的词 SHALL 恢复（MUST NOT 被静默删掉）

#### Scenario: 中文之后紧接拉丁键入的分组

- **WHEN** 中文组合提交一个词后，立即（分组窗口内、无光标移动）键入拉丁字符
- **THEN** 该拉丁键入与前面提交的分组与现状（master）相同：无打断时并组为一步、有光标移动 / 选区变化时为两步，一次 ⌘Z 的粒度以原生 TextEdit 对照为准

#### Scenario: 不经组合的整句插入是一个撤销步

- **WHEN** 输入法 / 听写以整句 `insertText`（非 composition）插入一段文本
- **THEN** 该插入是一个撤销步（一次 ⌘Z 撤掉整句），分组与本 change 之前逐值相同，不开启组合会话

#### Scenario: 列表 marker 规则保持

- **WHEN** 在列表项键入后立即开始 IME 组合（组合与刚键入的 marker 时间相邻）
- **THEN** 组合的首拍 `input.type.compose.start` 不与刚键入的列表 marker 并进同一历史事件——一次 ⌘Z 回到该段组合之前，不连列表 marker 一起撤掉；行为与本 change 之前逐值相同

### Requirement: 强调系祖先内的行内构造渲染不变量

本条的 N 是下列**封闭列表**中的一种行内构造：标准链接 `[title](target)`、裸 URL、角括号自动链接、行内代码、图片 `![alt](path)`、wikilink `[[…]]`、另一层强调范围（`Emphasis` / `StrongEmphasis` / `Strikethrough`）。列表之外的行内构造（如行内公式）不在本条范围内，按各自的 requirement。C 为 N 的任意强调系祖先链（`Emphasis` / `StrongEmphasis` / `Strikethrough` 的任意组合与任意嵌套深度），B 为 N 所在的块上下文（段落、列表项、引用、callout 内容行、标题、表格 cell）。

**C 的显露判据**：C 的某一层强调范围与选区含端点相接（「live preview 装饰层」的节点范围级口径，M168）——成立即 C 显露（callout 内容行与普通段落同判，没有行级口径；change unify-quote-prefix-reveal-dec14）；都不成立时 C 处于渲染态。外层显露时内层一并显露（显露的强调范围整段是源码）。

C 处于渲染态时，N 在渲染态的装饰 SHALL 与「同一个 N 在同一种块上下文 B 里、不在任何强调范围内」时相同：同一组可见字符、同一组装饰（链接样式与 `title`、尾标、行内代码样式、图片 widget、wikilink 显示形态）、同一组被隐藏的源码段；C 的每一层强调样式 SHALL 叠加在 N 的可见字符上，N 为强调范围时它自身的样式保留。C 的各层 SHALL 只隐藏各自的定界符，MUST NOT 让 N 的任何语法源码（链接的 `[` 与 `](target)`、角括号、内层强调的定界符）出现在渲染态，也 MUST NOT 重复隐藏或吞掉 N 的可见字符。

**方括号文本**：N 位于方括号文本内时——语法树里不构成标准链接（`]` 之后没有紧跟 `(target)`，判据见「方括号文本不构成链接」requirement，change `fix-bracket-bare-url-link-dec12`）的 `Link` 节点，即 `[甲 … 乙]` 这类普通方括号、引用式链接的引用点 `[正文][ref]` 与未闭合形态，方括号外可再有或没有强调链——方括号本身 SHALL 保持原文，N 与方括号内的强调链 SHALL 按「去掉这两个方括号」时的同一份规则渲染（N 不在任何强调内时即其普通渲染，在强调链内时即上段）。落在 wikilink 词法区间内的无 `(target)` 的 `Link`（`[[x]]` 的内层）不在本款：wikilink 由独立的词法层整体定位与装饰（wikilink-navigation「链接 span 定位与三态显示」），装饰层 MUST NOT 再进入其内部，避免同一区间被两层重复装饰。「标准 Markdown 链接的形态分类与 live preview 渲染」requirement 对引用式链接引用点的「保持原文」，指引用点本身不作为链接装饰、不产生打开入口；引用点内的行内构造按本款渲染与激活（例如其中的角括号自动链接照常带链接样式与尾标、可 ⌘⏎），两条不冲突。

块上下文自身的规则 SHALL 照旧作用于 N，强调链 MUST NOT 改变它：表格 cell 内只渲染行内白名单内的构造（cell 外渲染为 widget 的图片在 cell 内保持原文），N 在 cell 内的对照因此是「同一个 cell 里不在强调内的 N」。

**C 显露时整段显露、无混合态**：C 显露时，C 的最外层强调范围 SHALL 整段显露源码；N 为标准链接、裸 URL、角括号自动链接、行内代码、图片或内层强调时 SHALL 一并显露（不再有链接样式、尾标、行内代码样式或强调样式，源码逐字可见），MUST NOT 出现外层已显露而 N 仍是渲染态的混合态——与标准链接「显露连同显示文本内的强调标记」同一口径。**图片按「图片引用的原文与图片并显」**（change add-image-reveal-and-cmd-enter-dec12，Alex 2026-12-12 采纳 C；评审 r1 P2-1 编排方裁修法一）：图片引用原文同样逐字可见，图片 widget SHALL 保留、排在原文之后（在链接里的挂在链接原文之后），MUST NOT 撤掉——这不是混合态，引用原文已整段显露；表格 cell 里的标准图片本就保持原文，不受此句影响。**wikilink 不在本子句内**：它由独立的词法层定位与装饰，显露只按它自身与选区的严格重叠判定（wikilink-navigation 的「链接 span 定位与三态显示」），外层强调显露而 wikilink 未被触及时它保持自身的显示形态；行内公式同理（不在 N 内，由其自身的显露口径决定）。改成随外层强调一并显露是行为变化，须另行裁决。

激活不随强调链变化：N 为可激活的链接（标准链接、裸 URL、角括号自动链接、wikilink）时，⌘-点击与 ⌘⏎ SHALL 打开 N 自己的目标，判定只取语法树与链接层的同一份实现（`src/preview/links.ts`），MUST NOT 因 N 位于强调范围内而失效或改判。

**指针落点修正与装饰层同一判据**：「live preview 装饰层」的「指针落在渲染内容末字之后」条判定「某构造是否处于渲染态」时，MUST 与装饰层使用同一份判据，覆盖装饰层会让该构造保持原文的**全部**条件，任一成立即视为非渲染态：该构造完全落在 frontmatter 块内或降级表格内；强调范围自身按本条的显露判据显露（含端点相接）；任一强调祖先显露；有目标的链接祖先（标准链接，含 blocked 形态）被选区严格触及；标准图片祖先（有 `(target)` 的图片）；落在 wikilink 词法区间内。标准链接自身另需「未被严格触及」。方括号文本（含无 `(target)` 的 `![…]`，它不是图片）与未被触及的 blocked 链接不构成剪枝条件（装饰层照常进入其内部）。落点在渲染态 N 的收尾隐藏段内时修正到 N 之后；修正后的位置若仍落在 C 某一层的收尾隐藏段内，SHALL 继续修正到 C 最外层收尾标记之后。C 显露时（`](target)` 与定界符都可见）落点是合法精确位，MUST NOT 修正。

装饰 MUST NOT 改写文档（ADR 0003 §3）；本条不改变装饰层的视口增量纪律。

#### Scenario: 强调链内的行内构造与它不在强调内时渲染相同

- **WHEN** 在段落、列表项、引用、callout 内容行、标题与表格 cell 里各自放入一个封闭列表内的行内构造，再把同一个构造放进一条强调链（粗体 / 斜体 / 删除线的任意组合，嵌套一到三层）里，光标停在两者所在行之外
- **THEN** 两处的可见字符与装饰逐项相同（链接的显示文本、链接样式、`title`、尾标；行内代码样式；图片与 wikilink 的显示形态），强调链里那一处的每个可见字符额外带上链上每一层的强调样式；任何链接源码、角括号与定界符都不出现在渲染态，`EditorState.doc` 逐字节不变

#### Scenario: 方括号文本里的行内构造按普通文本渲染

- **WHEN** 在各类块上下文里放入 `[甲 N 乙]` 形态的方括号文本（N 为角括号自动链接、行内代码、图片或强调范围，方括号里可再套强调链），光标停在该行之外
- **THEN** 两个方括号保持原文，方括号之间的内容与去掉方括号后的同一段内容逐字符渲染相同（自动链接带链接样式与尾标、行内代码带样式、图片为 widget、强调定界符隐藏并带样式）；`[[…]]` wikilink 内部的强调不被装饰层另行装饰

#### Scenario: 外层强调显露时整段显露

- **WHEN** 强调链里含标准链接、裸 URL、角括号自动链接、行内代码、图片或内层强调，光标放在最外层强调范围的端点上，或放进其内容（链位于 callout 内容行时同判）
- **THEN** 最外层强调范围整段显露源码：强调定界符与内层构造的源码（链接的 `[`、`](target)`，角括号，反引号，图片引用原文）一并可见，链接、行内代码与强调的样式都撤下，图片引用原文可见且图片保留在原文之后（并显）；光标移开后整段恢复渲染态

#### Scenario: 强调里的链接可激活

- **WHEN** 对强调范围（含两层嵌套）里的标准链接按住 ⌘ 点击其显示文本，或把光标放进强调范围里的裸 URL 后按 ⌘⏎
- **THEN** 打开的是该链接自己的目标，与它不在强调里时同一条激活路径；文档不变

#### Scenario: 点击强调里链接的末字之后，光标落在最外层收尾标记之后

- **WHEN** 强调范围处于渲染态、其内容恰好以一条渲染态链接结尾，指针点在链接显示文本末字之后
- **THEN** 空光标落在最外层强调收尾标记之后，MUST NOT 停在链接尾 `)` 与收尾定界符之间

#### Scenario: 强调显露时点击其中链接的末字之后，光标不动

- **WHEN** 按下前的选区已使外层强调显露（光标在强调范围内或端点上），指针点在其中链接显示文本末字之后（紧挨可见的 `]`）
- **THEN** 空光标停在点击处，MUST NOT 被修正到 `](target)` 或收尾定界符之后（显露态下这些字符可见，落点是精确位）

#### Scenario: 装饰层保持原文的位置，落点不修正

- **WHEN** 按下前的选区已使某条标准链接整条显露（光标在链接内），或强调范围位于显露的 frontmatter 块内、降级表格内，指针点在其中强调范围末字之后（紧挨可见的收尾定界符）
- **THEN** 空光标停在点击处，MUST NOT 被修正到收尾定界符之后；同一文档里处于渲染态的强调范围照常修正

### Requirement: 方括号文本不构成链接

本条的**方括号文本**是语法树里不构成标准链接的 `Link` 节点——`]` 之后没有紧跟 `(target)`（判据见「标准 Markdown 链接的形态分类与 live preview 渲染」的形态 1）——且不落在 wikilink 词法区间内。输入分布：任意内容 S 的 `[S]`；方括号之后可以什么都没有，可以是引用式链接的标签（`[S][ref]`、`[S][]`），可以是与 `]` 不相接的括号（`[S] (x)`）、未闭合的 `(x` 或转义的 `\(x)`；所在块不限（段落、列表项、引用、callout 内容行、标题、表格 cell），外层可套任意强调链。lezer 是否把 S 里的裸 URL 挂成该 `Link` 的 `URL` 子节点，不影响本条。

方括号文本里的字符 SHALL 按正文渲染：两个方括号 SHALL 以原文可见，MUST NOT 被隐藏，MUST NOT 带链接样式、`title` 或尾标。S 的渲染 SHALL 与「同一个 S 在同一块上下文、同一外层强调链下、不在方括号里」时逐字符相同；特别地，S 里的裸 URL 与角括号自动链接 SHALL 按「标准 Markdown 链接的形态分类与 live preview 渲染」的形态 2 / 形态 4 装饰（链接样式与 `title` 只落在 URL 本身，尾标紧跟 URL、在 `]` 之前；角括号隐藏；裸 URL 的 CJK 文本边界照旧），S 里其余字符没有链接样式。方括号之后的后缀同样按正文。外层强调链的样式叠加在方括号与后缀上，与同一范围里的其余正文相同。

激活 SHALL 与渲染同源：S 里的字面 URL 经 ⌘-点击、⌘⏎、⌥⏎ 链接菜单、表格全屏快照里的点击激活时，打开目标与菜单首行 SHALL 是该 URL 自己，MUST NOT 是整段方括号；方括号正文与后缀上 MUST NOT 产生打开入口。指针落点修正 MUST NOT 把方括号文本当作带隐藏尾标的链接：`]` 前后的落点原样保留（落在外层强调自身的收尾隐藏段内时按强调的既有口径修正）。语法包裹外扩 MUST NOT 把方括号文本当作可外扩构造：完整覆盖 S 不把方括号吞进选区。装饰、激活、落点修正、外扩四处 MUST 取自同一份「是否标准链接」判据（`src/preview/links.ts`），MUST NOT 各判一次。

标准链接 `[S](target)`（含 `[S](<target>)`、`[S]( target )`、空标签 `[](target)`、带 title 的写法）的渲染、显露与激活 SHALL 不变；S 本身是或含 URL 时目标仍取 `(` 之后的那个。引用式链接的引用点本身保持原文（既有口径），引用点标签里的构造按本条渲染与激活。落在 wikilink 词法区间内的 `Link`（`[[…]]` 的内层，含 `[[https://…]]` 与别名形态）不在本条：归 wikilink 层整体处理，其中的 URL MUST NOT 作为字面 URL 装饰或激活。

**图片同一判据**：语法树里的 `Image` 节点 SHALL 按同一份判据区分——`]` 之后紧跟 `(target)` 的是标准图片 `![alt](target)`，其图片源 SHALL 取 `(` 之后的 `URL`（`![https://a](b.png)` 的源是 `b.png`，MUST NOT 取标签里的 URL）；没有 `(target)` 的 `![S]`（lezer 同样会把 S 里的裸 URL / 字面域名挂成它的 `URL` 子节点）按 CommonMark 不是图片：MUST NOT 渲染为图片 widget 或占位，`!` 与两个方括号 SHALL 是正文，S 按本条方括号文本的同一规则渲染与激活。落在 wikilink 词法区间内的 `![[…]]` 嵌入不在本款（attachment-display 的既有口径）。图片引用的派生面——选区图片枚举（图片引用钮、引用进对话）与摘录原文的图片引用计数——SHALL 用同一份判据，无 `(target)` 的 `![S]` MUST NOT 被枚举或计数。

装饰 MUST NOT 改写文档（ADR 0003 §3）；本条不改变装饰层的视口增量纪律。

#### Scenario: 方括号里的裸 URL 按字面 URL 装饰，方括号可见

- **WHEN** 在段落、列表项、引用、callout 内容行、标题与表格 cell 里各放入 `前 [甲 https://example.invalid/bare 乙] 后`（外层可再套粗体或删除线），光标停在该行之外
- **THEN** 上屏为 `前 [甲 https://example.invalid/bare↗︎ 乙] 后`：两个方括号与 `甲` / `乙` 是正文，只有 URL 带链接样式与 `title`，尾标紧跟 URL；与同一块里不带方括号的 `前 甲 https://example.invalid/bare 乙 后` 逐字符渲染相同（多出的只有两个方括号）；`EditorState.doc` 逐字节不变

#### Scenario: 只有 URL 的方括号与非链接后缀

- **WHEN** 文档里有 `[https://example.invalid/x]`、引用点 `[https://example.invalid/x][r]` 与 `[https://example.invalid/x][]`、`[https://example.invalid/x] (note.md)`、未闭合的 `[https://example.invalid/x](note.md`
- **THEN** 每处的方括号与后缀都是正文，方括号里的 URL 是字面链接（尾标在 `]` 之前）；没有一处被渲染成「显示文本为 URL」的标准链接

#### Scenario: 方括号里的字面 URL 可激活，方括号正文上没有入口

- **WHEN** 对 `[甲 https://example.invalid/bare 乙]` 里的 URL 按住 ⌘ 点击、把光标放进它后按 ⌘⏎ 或 ⌥⏎，或在表格全屏快照里点击 cell 中的同一形态；随后把光标放在 `甲` 上按 ⌘⏎
- **THEN** 前几种都打开 / 在菜单首行给出 `https://example.invalid/bare` 本身；光标在 `甲` 上时不产生打开请求；文档不变

#### Scenario: 方括号文本的落点与外扩

- **WHEN** 指针点在 `[甲 https://example.invalid/bare 乙]` 的 `乙` 之后（紧挨 `]`），或拖选完整覆盖方括号之间的全部内容后松开
- **THEN** 空光标停在点击处，MUST NOT 被推过 `]`；拖选的选区保持在方括号之内，MUST NOT 外扩到方括号

#### Scenario: wikilink 内的 URL 不是字面链接

- **WHEN** 文档里有 `[[https://example.invalid/w]]` 与 `[[笔记|https://example.invalid/alias]]`
- **THEN** 两处按 wikilink 层的口径显示与激活，其中的 URL 不带字面链接装饰，⌘⏎ 不经字面 URL 路径打开它们

#### Scenario: 无 `(target)` 的 `![…]` 不是图片，标签是 URL 的标准图片取 `(` 之后的源

- **WHEN** 文档里有 `前 ![甲 https://example.invalid/x 乙] 后`、`![www.example.invalid/a.png]` 与 `![https://example.invalid/label](assets/b.png)`，光标停在这些行之外
- **THEN** 前两处没有图片 widget 或占位：`!` 与方括号是正文，第一处的 URL 是字面链接（尾标在 `]` 之前）、可 ⌘⏎ 打开；第三处渲染为图片，读取的附件是 `assets/b.png`；选区图片枚举与摘录图片计数只算第三处

### Requirement: 图片引用的原文与图片并显

md 模式下渲染成**图片 widget**（`ImageWidget`）的引用——标准 Markdown `![alt](path)`（含外部 `http(s)` 目标落下的占位终态）与 `![[file.ext]]` 附件嵌入（含无 wikilink 解析器时的降级渲染）——在选区与引用源码区间**严格重叠**时（`touchesSource` 口径：判据选区取 M259 的按压快照，按选区形状裁剪，cell 矩形不显露）SHALL 显露原文，同时图片 SHALL 保留（Alex 2026-12-12 采纳 C）：替换装饰撤下，引用原文作为可见文本可编辑；同一个图片 widget 改挂在引用末尾（引用之后、行内其余文字之前）。图片盒占满栏宽（`.cm-lp-image` 的 `width: 100%`），因此显露态下图片 SHALL 排在原文的下一视觉行，宽度与渲染态相同。显露态 MUST NOT 撤掉图片（不得退化为「图片换成原文」），显露 MUST NOT 改写文档。

空光标停在引用两端（起点、终点）MUST NOT 显露（与标准链接同取严格重叠）。依据（探针读数，chromium 与真机同款 UA 的 WebKit 一致）：`↑` / `↓` 经过图片行时光标只落在引用两端——独占一段、紧贴段落、行中、方言嵌入四种形态都如此——所以纵向移动不引起图片行跳动；`←` / `→` 走进引用内部才显露，显露带来的高度变化只有一行文字（约 25px），不是一整张图。

进出显露态 MUST NOT 重建图片：同一个终态 `<img>` 节点保留、不再读一次附件字节。改原文时图片 SHALL 当场跟随：改路径即按新路径重建图片（解析或读取不到时落下既有占位终态）；只改替代文字时终态图片 SHALL 原地更新（alt 与激活定位随之更新），MUST NOT 重建、MUST NOT 重读字节——含 IME 组合输入期间（组合不被装饰重建打断）。加载中与占位态的文案也取自引用原文，这两种形态改替代文字时照旧重建。

图片套在链接里（`[![alt](path)](target)`）时：选区触及外层链接即按「标准 Markdown 链接的形态分类与 live preview 渲染」整条显露链接源码；链接里的每张图片 SHALL 按本条同时保留，排在链接原文之后的下一视觉行，复用本条的同一份并显实现。图片在强调范围里（`**![alt](path)**`、`*[![alt](path)](target)*` 等）时同理：强调范围显露源码（含端点相接）时，其中的每张图片 SHALL 同样保留，在链接里的挂在链接原文之后、否则挂在引用之后，复用同一份并显实现（评审 r1 P2-1：此前强调显露会剪掉整棵子树，图片随之消失）。表格 cell 里的标准图片保持既有的「源码、不渲染」口径（「表格放大全屏查看」的已知边界），本条不改。

提示类形态（`AttachmentNoticeWidget`：附件未接线、嵌入目标不存在、笔记嵌入不支持、块引用不支持）不是图片 widget，显露口径维持「恒渲染」，MUST NOT 因本条改变。

表格全屏快照里的图片 SHALL 保持渲染形态，MUST NOT 混入显露态的引用原文：光标停在 cell 里 `![[…]]` 的源码中时打开全屏，快照里只有图片、没有该引用的原文。显露出来的引用原文 SHALL 带 `cm-lp-image-source` 标记类，快照克隆的清理步骤 SHALL 摘掉它（与摘掉选区层、触发钮同一个清理函数）。

本条不引入自有组合（IME）生命周期：组合期间的装饰重建沿用编辑器既有路径；其他构造的选区显露口径不因本条改变。

#### Scenario: 光标走进引用：原文在上、图片在下

- **WHEN** 文档含独占一段的 `![示例图](assets/sample.svg)`，光标停在引用起点（渲染态），再按一次 `→`
- **THEN** 起点时引用原文不可见、图片在场；按 `→` 后引用原文 `![示例图](assets/sample.svg)` 作为可见文本出现，图片的终态 `<img>` 仍在场、宽度与显露前相差不超过 1px，图片顶边不高于原文所在行的底边（图片在原文下方）；`EditorState.doc` 逐字节不变；再按 `←` 回到起点后恢复渲染态

#### Scenario: ↑ / ↓ 经过图片行不显露

- **WHEN** 分别对独占一段的标准图片与 `![[sample.svg]]`，光标从图片上一行按 `↓` 直到越过图片行，再从下一行按 `↑` 直到越过
- **THEN** 每一步光标都不落在引用内部，引用原文始终不可见，图片行的高度不变

#### Scenario: 方言嵌入同口径

- **WHEN** 光标移入 `![[sample.svg]]` 的内部
- **THEN** 原文 `![[sample.svg]]` 可见，图片仍在场并排在原文下方；光标移出后恢复渲染态

#### Scenario: 显露态下改路径，图片当场跟随

- **WHEN** 显露态下把引用路径改成另一张存在的图片，再改成一个不存在的路径
- **THEN** 第一次改动后图片换成新路径的图（终态 `<img>` 的图像源随之改变）；第二次改动后图片位置落下既有的读取失败占位；引用原文始终可见，`EditorState.doc` 与键入一致

#### Scenario: 套在链接里的图片在链接显露时保留

- **WHEN** 文档含 `[![徽章](assets/sample.svg)](https://example.invalid/x)`，光标移入该链接内部（图片部分与链接目标部分各一次）
- **THEN** 两次都是整条链接原文可见、图片的终态 `<img>` 仍在场并排在原文下方；光标移出后恢复渲染态（原文不可见、图片在原处）

#### Scenario: 强调里的图片随强调显露并显

- **WHEN** 文档含 `**![示例图](assets/sample.svg)**` 与 `**[![徽章](assets/sample.svg)](https://example.invalid/x)**`，光标分别移入图片内部与链接目标
- **THEN** 两次都是原文可见、同一个终态 `<img>` 仍在场并排在原文下方，附件读取次数不增；光标移出后恢复渲染态

#### Scenario: 显露态下改替代文字不重建图片

- **WHEN** 显露态下在替代文字里组合输入两个字（组合开始到提交）
- **THEN** 组合期间与提交后都是同一个 `<img>` 节点、附件读取次数不增；提交后文档与输入一致，图片的 alt 等于新的引用原文

#### Scenario: 跨图片的非空选区

- **WHEN** 选区从图片上一段跨到下一段（盖住整条图片引用），随后复制
- **THEN** 引用原文显露、图片在场，引用原文所在行有选中底色；复制内容等于选区覆盖的原文

#### Scenario: 表格全屏快照不混入引用原文

- **WHEN** 表格某 cell 含 `![[sample.svg]]`，光标放进该引用的源码（编辑器里该 cell 显露原文、图片保留），随后打开该表的全屏遮罩
- **THEN** 编辑器里该 cell 的文本含 `![[sample.svg]]`（对照：显露确实发生）；快照里该 cell 有图片、文本不含 `![[sample.svg]]`

### Requirement: 列表项段落行的行首空白可见与列映射几何

md 模式下，**项内段落行**——不是项首行（marker 行）、行首到首个非空白字符之间没有 `>` 容器前缀且语法树祖先链上没有 `Blockquote`、首个非空白字符被语法树解析进某个列表项（`ListItem`）的 `Paragraph` 或 `Task` 的行，包括真续行、任意缩进的 lazy 续行与项内第二段及以后的段落行——的行首空白是非语法字符，SHALL 始终作为可编辑文本可见，MUST NOT 被 replace 装饰隐藏，每个字符所占列宽 MUST NOT 为零；第 0..c 列的每个列边界都是光标停靠点，点击 SHALL 落到最近的列边界（列中点 ±1px 内落到任一侧都算）。行首空白只指 U+0020 与 tab（CommonMark §2.1）；U+3000 全角空格、NBSP 等是正文字符，按自然宽显示，MUST NOT 计入下文的 c、MUST NOT 被调整宽度。对齐 SHALL 只通过调整这些空白字符各自所占的列宽实现（列宽 = 字符自然宽 + 字符两侧不可编辑、无文本的定宽间隙），MUST NOT 给字符本身加字距等宽度样式，MUST NOT 用「隐藏字符 + 行级内距」平移文本。

记所属项 I 为该行最内层的列表项。c 为该行行首空白的列数；k 为 I 的 marker 行的正文起点列，即该行被 marker widget 替换的源码区间（行首缩进、marker、任务框与其后全部空白）的列宽，marker 行没有正文时取 marker（含任务框）终点列 + 1；c 与 k 都按 CommonMark §2.2 把 tab 从行首展开到 4 列制表位。B 为 I 所属组的内容列像素（`group.body × u`，等于 I 的 marker 行正文首字符相对正文左缘的 x）；u 为该组深度档的 marker 宽度单位（深度大于 3 取第 3 档）。第 j 列边界（0 ≤ j ≤ c）相对正文左缘的 x SHALL 等于 X(j)：j ≤ k 时 X(j) = j × B / k，j > k 时 X(j) = B + (j − k) × u。正文首字符 x = X(c)；一个 tab 占据它展开的全部列。该行软折行的第 2 个及以后屏行左缘 SHALL 等于 X(c)。

由此 c = k（标准缩进，含上游 Enter 续行写出的缩进）与 c = 0（无缩进的 lazy 行）的正文首字符 x SHALL 与本 requirement 落地前逐值相同；项首行的 marker、正文与折行几何 MUST NOT 改变。几何 SHALL 只由源码列与所属项决定，MUST NOT 依赖光标或选区位置；本 requirement MUST NOT 改写文档字节。

项内段落行没有隐藏源码区间：水平移动（`←` / `→`、`⌃B` / `⌃F`）SHALL 每步跨过一个字符（一个空格或一个 tab），MUST NOT 有跨过行首空白的原子步；这些行上的任何位置（含正文起点）都不是列表内容起点，普通输入与 IME 组合的更新、删除、提交 SHALL 走普通文本路径，MUST NOT 被「列表内容起点输入的跨层一致性」的输入闸门接管；新键入的字符、IME 组合期的候选与组合提交的字符 SHALL 按自然宽显示，MUST NOT 继承行首空白的列宽调整；在正文起点组合时候选 SHALL 从 X(c) 起，行内其余字符只随候选的自然宽后移，提交后 MUST NOT 跳动；在行首空白内部组合时，提交后该行按新的行首空白重排（行首空白列数改变是源码语义变化）。Enter 续行与内容起点 Backspace 的命令语义不变；行首空白之后是列表 marker 形文本的项内段落行（如 `- a` 下一行 `  2. x`、`  1. `）同样适用本 requirement 的全部条款，按字面显示、光标驻留时不变，其上 Enter / Backspace 见「Markdown 结构的显示与按键共用语法树判定」；行首空白内部的 Enter / Backspace 沿用上游 Markdown 命令（Backspace 在光标前至少 2 列空白时一次删到上一级缩进，只剩 1 列时删 1 个字符；Enter 在其前插一个空行并把本行重写为续行缩进）。

不在本 requirement 内的行：引用 / callout 里的列表行与列表项里的引用 / callout 行由「引用与 callout 容器链里的行首空白可见与列带几何」requirement 管（同一份 k、B、u 与 X(j)，原点平移到容器内容左缘，change show-quote-leading-whitespace-dec13）；以下行保持修订前渲染：列表项内围栏 / 缩进代码块、表格、块级公式、HTML 块、标题等非段落块的行；只含空白的行；不属于任何列表项的段落行（按普通段落渲染，行首空白保持自然宽度）。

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
- **THEN** 保持修订前渲染的只有列表项里的围栏代码块（change show-quote-leading-whitespace-dec13 起其余三行归「引用与 callout 容器链里的行首空白可见与列带几何」）：`>   b` 的正文首字符与 `a` 的正文首字符同 x（不超过 0.1px），`>  b` 的正文首字符落在引用内容左缘 + X(1)，`  > para` 的两个缩进空格在竖线左侧可见；列表项里围栏代码块各行的渲染、隐藏区间与水平导航与修订前构建逐值相同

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

### Requirement: 引用与 callout 容器链里的行首空白可见与列带几何

md 模式下，**容器链行**——语法树把该行归入至少一层引用（`Blockquote`，callout 同属）、且该行不在围栏 / 缩进代码块、表格、块级公式、HTML 块、标题（ATX / setext）与分隔线里的行，包括引用、callout 与多层引用里的段落行及其 lazy 续行，引用里列表项的项内段落行，列表项里的引用 / callout 行及其 lazy 续行——的行首按 CommonMark 的容器匹配（§5.1、§5.2；tab 按 §2.2 从行首展开到 4 列制表位）沿容器链由外向内切分：每层列表项吃掉至多 k_I 列行首空白（k_I 为该项的正文起点列，取法同「列表项段落行的行首空白可见与列映射几何」的 k，从该段起点量起）；每层引用吃掉至多 3 个空格、`>` 与其后一列分隔符；某层的 `>` 缺席（lazy 续行）时切分到此为止。**语法字符**只有每层的 `>` 与其分隔符那一列；其余行首空白——列表项缩进、`>` 之前多出的空格、分隔符之后的空白、lazy 行的空白——是非语法字符。行首空白只指 U+0020 与 tab（CommonMark §2.1）。

非语法行首空白 SHALL 作为可编辑文本始终可见，MUST NOT 被 replace 装饰隐藏，与光标、选区是否在该行无关；每个字符所占列宽 MUST NOT 为零；每个列边界都是光标停靠点，水平移动（`←` / `→`、`⌃B` / `⌃F`）SHALL 每步跨过一个字符，MUST NOT 有跨过这些空白的原子步。语法字符（每层 `>` 与分隔符）SHALL 恒隐藏、MUST NOT 随光标或选区显露，所有容器链行同一口径——普通引用、callout、多层引用、引用里的列表行（项首行与项内段落行）与列表项里的引用行；隐藏区间是水平导航的一个原子步（「引用前缀 `>` 与 callout 内容行的显露口径」，change unify-quote-prefix-reveal-dec14）。分隔符列落在一个 tab 里时，该 tab 作为一个可见字符保留，只按分隔符之外的列计宽。对齐 SHALL 只通过调整这些空白字符各自所占的列宽实现（手段同「列表项段落行的行首空白可见与列映射几何」：字符自然宽 + 两侧不可编辑、无文本的定宽间隙），MUST NOT 给字符本身加字距等宽度样式。

几何按**列带**：链里每层容器在行上占一条宽度由该容器决定、与本行空白无关的带——列表项带宽为该项正文列像素 B_I（同 L1 的 B），引用 / callout 带宽为竖线宽 + 该类容器内距。各层竖线、内距与内容左缘的位置 SHALL 继续满足「Markdown 渲染保真」的容器平移不变量 (e)–(i)，MUST NOT 随本行的空白移动。在此之上逐项 SHALL 成立：

- (a) **列表项带内的空白**：被某层列表项 I 吃掉的 c 列空白（c ≤ k_I）占据 [O, O + X_I(c)]，O 为该带左缘，X_I 为 I 的列映射（j ≤ k 时 j × B / k，j > k 时 B + (j − k) × u，同 L1）。c = k_I 时恰好填满到下一层竖线左缘；c < k_I 时（lazy 续行，或任务项按 CommonMark 内容列写的缩进）其右侧到竖线之间留空，竖线不动。
- (b) **内容带内的空白**：未被列表项吃掉的非语法空白共 r 列，画在最内层内容左缘之后、按源码顺序。本行是最内层引用里某个列表项 T 的项内段落行时，第 j 列边界 = 内容左缘 + X_T(j)（列从最后一个分隔符之后量起），软折行第 2 个及以后屏行左缘 = 内容左缘 + X_T(r)；其余行（引用 / callout 的段落行与 lazy 续行）的这些空白按自然宽显示，软折行屏行落在内容左缘。
- (c) **正文首字符** x = 最内层内容左缘 + (b) 的空白宽度。容差：元素矩形读数不超过 0.5px。
- (d) **回归**：分隔符之后没有多余空白的引用 / callout 行、列表项里缩进恰为 k_I 的引用行、引用里缩进恰为 k_T 的项内段落行、无行首空白的 lazy 续行，其竖线 x、各层内容左缘与正文首字符 x SHALL 与本 requirement 落地前逐值相同（不超过 0.1px）；不在列表项里、也不是 lazy 续行的引用 / callout 段落行的渲染不变。
- (e) **tab**：一个 tab 占据它展开的全部列；跨过列表项带边界的 tab 整个落在该带内、宽度补到带边界，越过边界的列不另显示。

几何 SHALL 只由源码列与容器链决定：光标或选区进入该行时只允许语法字符显露，显露的 `>` 与分隔符出现在该层竖线与内距之后，其左侧空白与各层竖线的 x MUST NOT 改变。这些行上的任何位置都不是「列表内容起点输入的跨层一致性」的列表内容起点，普通输入与 IME 组合 SHALL 走普通文本路径；新键入的字符、组合期候选与组合提交的字符 SHALL 按自然宽显示，MUST NOT 继承列宽调整；组合期的删除 MUST NOT 越过组合起点。Enter 与 Backspace 的分派 SHALL 只读语法树（「Markdown 结构的显示与按键共用语法树判定」），本 requirement MUST NOT 改变任何按键命令的语义：空白内部新可达位置上的结果沿用上游 Markdown 命令。本 requirement MUST NOT 改写文档字节。

不在本 requirement 内：容器里的非段落块（围栏 / 缩进代码块、表格、块级公式、HTML 块、ATX 与 setext 标题、分隔线）的行——它们的项缩进 SHALL 按「Markdown 渲染保真」(j) 的口径隐藏、光标驻留时显露，与本 requirement 落地前逐值相同；其中每层的 `>` 与分隔符恒隐藏、不随光标显露（「引用前缀 `>` 与 callout 内容行的显露口径」）；判定这些行的判据 MUST 只有一份，渲染层的保留隐藏与列表层的列带排除读同一份；只含空白或只有容器前缀的行；callout 首行的 `[!type]` 标记段；列表项首行（marker 行）marker 之前的空白，含引用里 `>   - a` 的 marker 前空白（与顶层项首行同口径，一并被 marker widget 替换）。

#### Scenario: 引用段落的 lazy 续行露出行首空白

- **WHEN** 打开 `> a` 下接 `  q`、`> > a` 下接 `>   q`、`> [!note] T` / `> a` 下接 `  q`，光标先在别处、再进入各 `q` 行
- **THEN** 各 `q` 行的行首空白可见，`q` 的 x = 最内层引用内容左缘 + 两个空格的自然宽（不超过 0.5px）；光标进入与离开该行时，空白的列边界与竖线 x 不变

#### Scenario: 引用里的列表项段落行按列映射显示

- **WHEN** 打开 `> - a` 下接 `>  b`、`>   b`、`>    b`、`>\tb`，`> 1. a` 下接 `>     b`，`> > - a` 下接 `> >    b`，以及 `> [!tip] T` / `> - a` 下接 `>    b`；每行另有一份软折行的长版本
- **THEN** 每行每个列边界 = 最内层内容左缘 + X(j)（不超过 0.5px），缩进恰为 k 的行与修订前相同（不超过 0.1px）；软折行屏行左缘 = 内容左缘 + X(c)（不超过 1px）；`>` 与分隔符隐藏，光标驻留时不显露，`⌃F` 从行首一步跨过容器前缀、再逐格走过空白

#### Scenario: 列表项里的引用行，缩进画在竖线左侧

- **WHEN** 打开 `- a` 下接 `  > q`、`   > q`、`\t> q`，`1. a` 下接 `   > q`，`- [ ] a` 下接 `  > q`，以及 `- a` / `  > - b` 下接 `  >   q`
- **THEN** 行首缩进可见、画在竖线左侧；每条竖线的 x 与修订前相同（不超过 0.5px）；缩进恰为 k 的行正文首字符 x 与修订前相同（不超过 0.1px），`   > q` 的正文首字符 = 引用内容左缘 + 一个空格的自然宽，`- [ ] a` 下的 `  > q` 两个空格占 [0, X(2)]、竖线仍在任务正文列；光标进入与离开该行时缩进的列边界与竖线 x 不变

#### Scenario: 列表项里引用的 lazy 续行

- **WHEN** 打开 `- a` / `  > b` 下接 `  c`、`c`、` c`
- **THEN** 三行的 `c` 都落在引用内容左缘（不超过 0.5px）；`  c` 与 ` c` 的行首空白在竖线左侧可见；竖线在三行上与 `  > b` 行同 x、连续

#### Scenario: 光标逐格经过与删除

- **WHEN** 在 `> - a` 下的 `>    b` 行与 `- a` 下的 `  > q` 行，光标从行首按 `⌃F` 走到正文起点、再按 `⌃B` 回到行首；随后在第一个非语法空白前按一次 `⌃D`，再撤销
- **THEN** 跨过非语法空白时每次按键 head 移动一个文档位置、绘制的光标 x 单调移动一格；`⌃D` 删掉一个空白后正文首字符 x 按 (a)(b)(c) 重算（`>    b` 从内容左缘 + X(3) 变为 + X(2)）；一次撤销恢复文档与几何

#### Scenario: 新可达位置上的 Enter 与 Backspace 沿用上游命令

- **WHEN** 光标停在 `> - a` / `>   b` 第二行两个非语法空格之间（`>  | b`），或 `- a` / `  > q` 第二行的第 1 列（` | > q`），分别按 Enter 与 Backspace
- **THEN** 结果与上游 Markdown 命令逐字节相同：前者 Enter 得到 `> - a\n>\n>   | b`、Backspace 得到 `> - a\n> | b`；后者 Enter 得到 `- a\n\n  | > q`、Backspace 得到 `- a\n| > q`；任何一步都不因这些空白可见而走另一条分派

#### Scenario: 组合期候选按自然宽、不吞组合起点之前的空白

- **WHEN** 在 `> - a` / `>   b` 的正文起点与 `- a` / `  > q` 的行首空白内部分别开始 IME 组合（候选 `shi`），删空候选后再组合一次并提交
- **THEN** 组合中候选宽度与同字体自然宽相差不超过 0.5px；删空候选时组合起点之前的空白与 `>` 逐字节保留；提交后字符不在任何宽度调整节点里，一次撤销恢复文档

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

### Requirement: 光标与焦点切换时的行盒稳定

同一文档在同一主题下，光标、选区或焦点进入 / 离开标准 Markdown 链接与段落后的列表 marker 形文本行时，装饰重建 MUST NOT 改变该行的 `.cm-line` 高度、可见正文文本的字形高度或基线位置，也 MUST NOT 改变后续行的 top。链接尾标与列表 marker 的颜色、字号、符号、宽度及既有交互语义 SHALL 保留；稳定性 MUST 由这些装饰自身的静态排版几何保证，MUST NOT 依赖运行时测量补偿或按光标状态选择另一套行高。

链接源码显露仍 SHALL 按既有判据发生，其横向排版可随可见源码变化；段落后的列表 marker 形文本行没有显露态（「Markdown 结构的显示与按键共用语法树判定」），光标进出时外观不变。其他构造的合法源码显露换行仍按既有有界重排合同处理；本 requirement MUST NOT 把所有 Markdown 构造统一成同一行高，也 MUST NOT 禁止内容编辑或合法换行造成的必要高度变化。

#### Scenario: 链接尾标不撑高渲染态行盒

- **GIVEN** 文档含标准 Markdown 链接及后续正文，光标初始在链接外
- **WHEN** 光标反复移入 / 移出链接，并在链接内失焦后重新聚焦
- **THEN** 链接整条源码按既有合同显露 / 恢复，尾标在渲染态保留既有符号与链接激活路径
- **AND** 两态下行高、正文基线与后续行 top 的差异均不超过 0.5px，文档字节不变

#### Scenario: 段落后的 marker 形文本行进出不切换 widget、不推动后续行

- **GIVEN** 段落后紧跟 `1. ` 的行（语法树判为段落）及后续正文，光标初始在该行外
- **WHEN** 在 light 或 eink 主题下反复移入 / 移出该行，并在该行失焦后重新聚焦
- **THEN** 两态都显示字面 `1. `，不出现列表 marker widget
- **AND** 两态下行高与后续行 top 的差异均不超过 0.5px；有正文可测时基线同样稳定，文档字节不变

#### Scenario: 合法源码显露与内容换行不被误禁

- **GIVEN** 文档含标题、强调或行内公式等既有源码显露构造，以及会因内容长度合法换行的正文
- **WHEN** 光标触及这些构造或编辑内容导致合法换行
- **THEN** 既有显露行为与本行有界重排照常发生，后续行只随前序行实际高度变化位移
- **AND** 本 requirement 不对这些构造施加全局固定行高

### Requirement: 移动层的公式 span 与全文扫描一致

光标移动的启发式（垂直移动跨块级公式的边界钳制、水平移动跨公式的原子步判定）只取光标附近一段窗口里的公式 span。对任意 md 文档、任意窗口中心与窗宽，窗口版返回的公式 span 集合 SHALL 等于全文扫描的公式 span 中与该窗口相交的那些（整条 span、坐标与块级 / 行内形态逐值相同），因而恒为全文结果的子集。窗口 MUST NOT 决定配对：系统 MUST NOT 把窗口文本单独再扫描一遍。本条 MUST NOT 以每次按键全文重扫为代价：全文结果按不可变文档快照缓存，含 `$$` 的文档 SHALL 与块级公式装饰共用同一份缓存条目。合同原文见 `docs/specs/editor-caret.md` C7。

#### Scenario: 窗口起点切进 >4KB 的块级公式

- **GIVEN** 文档为 `$$` + 5000 个 `a` + `$$ b $x$ c $$ d $$`
- **WHEN** 光标位于 `$x$` 的 `x` 上，移动层按 ±4096 字符窗口取公式 span
- **THEN** 结果含行内 `$x$`，且每条 span 都出现在全文扫描结果里（MUST NOT 多出从 `$$ b` 开始的块级 span）

### Requirement: 引用前缀 `>` 与 callout 内容行的显露口径

md 模式下，**容器前缀的语法字符**——引用（含 callout）每层的 `>` 与其后紧邻的分隔空格，含容器里非段落块行（代码块、表格等）与引用里代码块首行之后各行上的 `>`——SHALL 在所有容器里恒渲染：MUST NOT 因光标或选区进入、触及或跨过该行而显露源码，与该行属于普通引用、callout、多层引用、引用里的列表或列表里的引用无关（Alex 2026-12-14 裁决 B）。`>` 之前的列表项缩进是空白、不是语法字符：容器里非段落块行上它照旧按「Markdown 渲染保真」(j) 隐藏、光标驻留时显露（评审 r1 P2-2），不在本条恒渲染之列。列表 marker 的渲染口径不变（无空格真空项的原文呈现与 setext 候选隔离仍是登记在案的例外）。水平移动（`←` / `→`、`⌃B` / `⌃F` 及其扩选变体）SHALL 把一行上相邻的隐藏前缀区间（含列表 marker）合并为一个原子步：落点 MUST NOT 停在区间内部，前进落到右端、后退落到左端，行首与内容起点两个边界保持可达。隐藏区间 SHALL 只有一份判定，渲染层与移动层共用。

向后删除（物理 Backspace 与 `⌃H` 同一条删除链）SHALL 依次取：上游 `deleteMarkupBackward`（`@codemirror/lang-markdown`，删最内一层容器标记：列表 marker 先于 `>`，多层引用先删最内层 `>`）；上游不处理时按字素删除，字素步长落进隐藏前缀区间时整段删到区间左端。两步的结果都 MUST 让屏幕产生可见变化（可见文本、引用层数或列表 marker 至少一项改变，或行数改变）；结果屏幕不变时（如引用续行删一层 `>` 后成为同一段落的 lazy 续行），SHALL 改为删掉 `←` 从当前位置逐步跨过的范围，直到屏幕产生变化——删除与水平移动读同一份隐藏区间判定，MUST NOT 另写按层的分派或「删到上一行行尾」的专门规则。删掉的范围 MUST ⊆ `←` 跨过的范围 ∪ 删除链原结果。已知边界（编排方 2026-12-14 裁 A 的后果，如实记录）：上游不处理的位置，删除按隐藏区间整段进行——引用里代码块内容行的行首 Backspace / `⌃H` 删掉整段 `> `、该行脱离引用（成为引用外的普通行，代码块因此在该行断开）；`- > q`、`- > > q` 的内容起点一次删光全部隐藏前缀（列表 marker 与每层 `>`），MUST NOT 只删一层。

callout 内容行里的行内构造 SHALL 与普通段落按同一节点范围级口径显露：只显露被选区触及的那个构造，MUST NOT 因光标在该行而整行显露（Alex 2026-12-14 裁决 2a）。callout 首行 `[!type]` 与标题的显露口径不在本条内，保持不变。

#### Scenario: 普通引用、嵌套引用、引用里的列表、callout 与列表里的引用同一口径

- **GIVEN** 文档依次含 `> 普通引用`、`> > 嵌套`、`> - 引用里的列表` 与其续段、`> [!note] 标题` 与其内容行、`- > 列表里的引用`
- **WHEN** 空光标停在任一行的任一位置，或选区跨过全部这些行
- **THEN** 渲染文本里不出现任何 `>`
- **AND** 属性测试：`tests/unit/quote-prefix-reveal-dec14.test.ts`（生成文档的每个 QuoteMark 在任一光标位置都落在恒隐藏区间内）与 `tests/visual/scenes/quote-prefix-reveal-dec14.spec.ts`（逐位置读渲染文本）

#### Scenario: 水平移动跨过隐藏前缀是一步

- **GIVEN** 光标在 `> 普通引用` 的行首
- **WHEN** 按 `⌃F`，再按 `⌃B`
- **THEN** 第一步落在「普通引用」之前（内容起点），第二步回到行首；`> > 嵌套` 与 `- > 列表里的引用` 同样各一步

#### Scenario: 引用续行行首 Backspace 与上一行并行

- **GIVEN** 文档为 `> abc\n> def`，光标在 def 之前（第二行的内容起点）
- **WHEN** 按 Backspace（或 `⌃H`）
- **THEN** 文档变为 `> abcdef`：只删一层 `>` 会让第二行成为同一引用段落的 lazy 续行、屏幕不变，于是删掉 `←` 从此处跨过的范围（隐藏的 `> ` 与换行）
- **AND** 属性测试：`tests/unit/quote-prefix-reveal-dec14.test.ts`「不变量 3」（任一内容起点删除后屏幕必有可见变化，删除范围 ⊆ ← 跨过的范围 ∪ 删除链原结果）

#### Scenario: 上游不处理时整段删隐藏前缀（已知边界）

- **GIVEN** 文档为 `> \`\`\`\n> q\n> \`\`\``，光标在第二行 q 之前
- **WHEN** 按 Backspace（或 `⌃H`）
- **THEN** 文档变为 `> \`\`\`\nq\n> \`\`\``：整段 `> ` 被删、该行脱离引用
- **AND** `- > q` 与 `- > > q` 的内容起点按 Backspace 都得到 `q`（一次删光 marker 与全部 `>`）

#### Scenario: 内容起点 Backspace 删一层 `>`

- **GIVEN** 文档行 `> > 嵌套`，光标在「嵌套」之前
- **WHEN** 按 Backspace
- **THEN** 该行变为 `> 嵌套`；再按一次变为 `嵌套`（引用解除）；`> - a` 的内容起点按 Backspace 先删列表 marker，得到 `> a`；`⌃H` 与 Backspace 结果相同；`- > q` 的内容起点（上游不处理）整段删掉隐藏的容器前缀

#### Scenario: callout 内容行只显露光标所在的构造

- **GIVEN** 文档为 `> [!note]\n> 这是 **粗体** 和 *斜体*`
- **WHEN** 空光标停在「粗体」中间
- **THEN** `**` 显露，`*斜体*` 保持渲染态，`>` 不显露

### Requirement: live preview 装饰层

md 模式下系统 SHALL 用 CM6 decoration 实现 live preview：标题按级别呈现字号/字重、加粗/斜体/删除线隐藏标记符并渲染字形、列表符号美化、引用块样式、行内代码与代码块背景。装饰层 SHALL 采用视口增量构建（⚠ 裁决点 D，推荐项：只为可见区域构建 decoration，滚动时增量更新），MUST NOT 在打开文档时全量构建——打开 1MB Markdown <100ms 是 CI 绝对阈值（ADR 0002 §6）。该视口增量义务不含 frontmatter properties 区块——跨行 replace 装饰受 CM6 视口插件硬限制，其构建策略见 frontmatter-properties spec（StateField + 文档变更时重算 + 首部扫描有界）。**编辑态口径**（M1 只读期已结束，md 模式可编辑）：光标或选区触及的结构 SHALL 显露源码——callout 行（含其内容行的行内标记）、**标题行（Headings 的 `#` 定界符，M297）**、**强调范围（`**加粗**` / `*斜体*` / `~~删除线~~`，M168）**、标准 Markdown 链接（整条）、frontmatter 块、公式与 mermaid widget、分隔线行、**图片引用（渲染成图片 widget 的 `![alt](path)` 与 `![[file]]`；显露原文的同时图片保留、排在原文下一视觉行，口径见「图片引用的原文与图片并显」，change add-image-reveal-and-cmd-enter-dec12）**；显露 SHALL 由选区驱动的装饰重建实现，MUST NOT 改写文档。选区触及与否 SHALL 按选区的**形状**判定（「选区形状：线性范围与 cell 矩形」requirement，change propose-table-selection-shape-dec09）：线性部分照本条口径显露；cell 矩形与整行吸附部分覆盖的 cell MUST NOT 因被选中而显露 cell 内构造的源码——矩形的编辑单位是整格内容，显露只会让格宽在选中瞬间跳变。装饰 MUST NOT 改变文档源码（ADR 0003 §3 铁律）。

显露的**判定单位**分两级，两条口径 MUST 同时成立且互不替代：

1. **节点范围级**（强调范围、标准链接、图片引用）：选区与该节点的源码区间相接即显露该节点。两条命令的**相接口径不同，各有其由**：强调范围取**含端点相接**（`sel.from <= to && sel.to >= from`）——范围两端邻接位的两侧都是隐藏定界符，空光标停在那里既测不到 caret 坐标、也够不到定界符，一并显露才能让「光标所在范围」始终有可编辑的原文；标准链接保持既有的**严格重叠**（`sel.from < to && sel.to > from`，M145 口径未动）；图片引用与标准链接同取**严格重叠**——图片显露时不撤掉图片，空光标停在引用两端没有「够不到定界符」的问题（两端紧邻的是可见的正文或行首 / 行尾），而 `↑` / `↓` 经过图片行时光标恰好只停在两端，严格重叠让纵向移动不引起图片行跳动。
2. **行级**（标题行）：选区触及该行即显露该行的行内 / 定界标记。callout 内容行**不是**行级：它与普通段落同判、按节点范围级显露（change unify-quote-prefix-reveal-dec14，Alex 2026-12-14 裁决 2a；M119 的行级显露退役）；引用 / callout 的容器前缀 `>` 恒渲染，见「引用前缀 `>` 与 callout 内容行的显露口径」。标题行取**含端点相接**（`sel.from <= to && sel.to >= from`，M297）——标题的 `#` 定界符贴在行首，空光标落在行首（该行第一位）时严格重叠为假，而「把光标移到行首改 `#`」正是最自然的编辑入口，含端点才不漏判；带缩进的 ATX 标题（`  # 标题`）按**整行**取判据范围（不是节点范围——那种标题的节点起点在 `#` 上、不在行首）。行级显露是节点范围级的超集，不因本条收窄。

标题行的显露只撤下 `#` 定界符的隐藏：字号 / 字重 / 字距等层级样式在显露态照常保留（编辑时仍看得出这是几级标题），且同一标题行里未被触及的强调范围仍保持渲染态。这与强调范围「显露时同时撤下样式与标记隐藏」的差别是刻意的：标题的层级样式不遮蔽任何字符，撤下它只会让编辑态失去层级线索。

「不是行级」是节点范围级口径的要害：同一行里未被触及的另一个强调范围 MUST 保持渲染态；光标在范围外紧邻的字符位上（`from - 1`）该范围同样保持渲染态。

强调范围的显露 SHALL 同时撤下该范围的样式装饰与标记隐藏（编辑态下作者看到的是一段原文，不是「有样式的源码」）。行内代码不在本口径内：装饰层只给它加样式、不隐藏反引号，其标记在渲染态本就可见可编辑（cell 内 inline code 的断言见 tests/visual/scenes/table-foundation-v2.spec.ts），故它没有「进入范围才显露」这回事。

**按压期间的落点判定 MUST NOT 跨布局**（M259，真实桌面缺陷）：显露一落地就改变布局——被隐藏的定界符重新占宽（`**` 约 12px 量级）。而从指针按下（`mousedown`）到抬起（`mouseup`）之间，同一屏幕坐标 SHALL 始终映射到同一文档位置：判据选区在这段窗口内 MUST 取**按下瞬间的选区快照**，MUST NOT 取按压期间指针落下的活选区。否则按下时按当时布局算出的落点与之后每次指针移动按新布局重算的落点会落在不同位置，两个落点被当作一次拖拽，在一次点击（指针抖动即足以触发）上产生「误选中一个字符」的幻影选区，落点也不再是用户瞄准的那一个。适用面是**全部选区驱动的显露**：凡由「选区是否触及」决定撤下装饰、显示源码的构造（本节的节点范围级与行级、frontmatter 块、行内与块级公式、mermaid 图表、分隔线、图片引用等），判据选区 MUST 经 `src/preview/reveal-gate.ts` 的入口取得（按压快照 + 选区形状），MUST NOT 直读活选区，不是只修强调范围。适用构造的清单 MUST 以 replace 责任登记表的 `pressSnapshot` 栏为准（`tests/unit/replace-widget-registry.test.ts`，见「replace 装饰构造的责任登记」：选区驱动显露的条目 MUST 标 `reveal-gate` 且显露锚点 MUST 落在闸门入口），本段不另列枚举；`src/preview/**` 里每一处不经闸门的活选区读取 MUST 在 `tests/unit/reveal-press-snapshot-guard.test.ts` 登记为「不决定显露」并写明理由，否则判红（change fix-reveal-press-snapshot-dec14）。快照窗口的关闭路径 MUST 覆盖抬起、失焦与文档变化三条——缺任一条，判据会永久停在被冻住的那一帧（静默失效）。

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
- **THEN** 第一步标题与加粗都为渲染态（`#` 与 `**` 都不出现）；移入加粗文本时该 `**加粗**` 显露为含标记的原文；移入 callout 首行时该行显露 `[!type]` 原文（`>` 恒不显露）；移入链接时该链接整条（含 `]` 与 `(target)`）显露；移到标题行上时该行显露 `#` 原文（行内任一位都显露，含空光标落在**行首**这一位——它是 `#` 紧邻的编辑入口；字号等层级样式保留，只 `#` 定界符显现），光标移开后恢复渲染态；各状态下 `EditorState.doc` 逐字节不变

#### Scenario: 同一行内只显露被触及的强调范围

- **WHEN** 同一段落里有 `**甲**` 与 `**乙**` 两个强调范围，光标移入 `**甲**` 的内容
- **THEN** `**甲**` 显露为原文，`**乙**` 仍以粗体渲染且其 `**` 不出现（判定单位是节点范围，不是行）；光标移入 `**乙**` 时两者互换，光标移开后两者都恢复渲染态

#### Scenario: 强调范围的端点相接同样显露

- **WHEN** 文档含 `**加粗**`，光标分别停在范围起点（开头的 `**` 之前）与终点（收尾的 `**` 之后）这两个空光标位
- **THEN** 两次都显露该范围为原文（端点邻接位的两侧都是隐藏定界符，caret 在那里没有可测位置，显露才可编辑）；光标停在范围起点**前一个字符位**（与该范围不相接）时保持渲染态、`**` 不出现——这一对输入互为区分度对照

#### Scenario: callout 内容行按节点范围级显露

- **WHEN** callout 内容行含加粗、行内代码与斜体，光标落在加粗范围内
- **THEN** 只有该加粗显露 `**`；同一行的斜体与行内代码保持渲染态，`>` 不显露；光标落在该行但不触及任何构造时，整行保持渲染态——与同一段内容放在普通段落里逐构造相同

#### Scenario: 按压期间的落点判定不跨布局

- **WHEN** 文档含被隐藏定界符的强调范围（渲染态），指针在该范围内的任意横向落点按下，并在按住期间作一次小于一个字符宽度的位移（点击抖动量级）后抬起
- **THEN** 结果选区与「同一落点、无位移按下」的结果逐值相同——光标落在按下坐标对应的文档位置上、MUST NOT 产生非空选区；同一屏幕坐标的文档落点映射在按下与抬起之间逐值不变；抬起后显露照常跟随（光标落在范围内时该范围显露为原文）。区分度对照：位移达到真实拖拽量级时仍按拖拽语义产生选区；同一落点双击仍选整个词；指针窗口关闭后（抬起 / 失焦 / 文档变化）显露即刻跟随活选区

#### Scenario: 点击渲染内容末字之后光标落在隐藏尾标之后

- **WHEN** 文档含行中档与行末档各一处 `**加粗**`、一处 `*斜体*`、一处 `~~删除线~~`、一处标准链接 `[标签](target)`，光标先停在所有这些范围之外（渲染态），指针分别点击各渲染内容的最后一个字形之后
- **THEN** 空光标落在闭合标记之后（粗体 / 斜体 / 删除线为各自的收尾标记之后，链接为 `](target)` 之后），被点击的构造照常显露源码、`EditorState.doc` 逐字节不变。区分度对照：点击落在内容**内部**、按下前快照已在该构造内（显露态）、键盘方向键移动、拖拽 / 双击 / 三击产生的非空选区——这些输入的落点逐值不变；blocked 链接（保持原文）与非粗体行的落点也不变

#### Scenario: 选区可见范围等于编辑器选区范围

- **WHEN** 非 IME 组合状态下，文档含 `**加粗**`、`*斜体*`、`~~删除线~~`、行内 code 与纯文本五种范围，在三种主题下分别经「范围外正向拖拽 / 范围内按下 / 反向拖拽 / 程序化设选区」建立跨越这些范围的作者选区（含解冻那一拍触发的装饰重建）
- **THEN** 作者选区覆盖的每一个渲染态字符都显示选中底色、选区外的字符都不显示——逐字符的底色覆盖与作者 `EditorState.selection` 逐值相等，MUST NOT 出现「某一段没有选中呈现」的洞；三种主题下底色与 `--sel-band` 的取值关系同真

#### Scenario: 跨 cell 选区按整格绘制、不铺满整窗

- **WHEN** 文档含段落、grid 表格 `| cx | d | 甲 |` 所在的表、列表与引用，光标停在 `c` 之前，按三次 `⇧→`（或 `⌃⇧F`）
- **THEN** `cx` 与 `d` 两个 cell 整格显示选中底色（底色取 `--sel-band`），表格之外的段落、列表、引用与表格其余 cell 都不显示选中底色；全部选中呈现的盒子落在这两个 cell 盒的并集之内（容差 1px），MUST NOT 出现宽或高超过表格盒的选中带；`EditorState.doc` 逐字节不变

#### Scenario: 拖选经过公式、mermaid 与分隔线时按压期间不显露

- **WHEN** 文档依次含行内公式 `$…$`、块级公式 `$$…$$`、```` ```mermaid ```` 围栏块与分隔线 `---`，各构造前后都有正文；指针在某构造之前的正文按下，拖过该构造到其后的正文，再抬起
- **THEN** 从按下到抬起的每一步，按下前在渲染布局里读出的、构造之后正文上的同一屏幕坐标都映射到同一文档位置（pos 与 assoc 逐值相同），被拖过的构造保持渲染态（widget 在场）；抬起后该构造显露源码；全程 `EditorState.doc` 逐字节不变（属性测试 `tests/visual/scenes/fix-reveal-press-snapshot-dec14.spec.ts`，构造 × 起拖点 × 终点矩阵）

### Requirement: 普通段落首行不缩进且左对齐

md 模式 live preview 下，普通正文段落（`.cm-lp-paragraph-start` 起始行）SHALL 无首行缩进（computed `text-indent` 为 `0px`），段落首字的横坐标 SHALL 落在段落内容左缘（行盒左缘 + `padding-left`）上，偏差小于 0.5px；段落 SHALL 左对齐（computed `text-align` 为 `start`，右侧不齐）。本条只是渲染，MUST NOT 改写 Markdown 源码：局部选区复制得到所选源码文本，整篇复制与 `state.doc` 逐字等于源文件。来由：2026-09-06 用户裁决取消 `2em` 首行缩进。首字下沉的尺寸与主题配色不在本条判据内。

#### Scenario: 段首与内容左缘对齐

- **GIVEN** 文档含标题、两个普通段落（其中一段由两条物理源码行组成）、短段与两级列表
- **WHEN** 在 1280×900 与 640×480 视口打开该文档，读第二段的首字 Range 横坐标与段落 computed style
- **THEN** `text-indent` 为 `0px`，`text-align` 为 `start`，首字横坐标与「段落左缘 + padding-left」相差小于 0.5px

#### Scenario: 复制得到源码

- **GIVEN** 同一文档，剪贴板先写入独立 sentinel
- **WHEN** 用 DOM Range 选中该段前 8 字后按 `⌘C`；再在段内点击后整篇复制
- **THEN** 前者剪贴板等于该段源码前 8 字；后者剪贴板与 `state.doc` 都逐字等于源文件（含空行、多物理行与列表缩进）

### Requirement: 表格 cell 内同行 $$ 渲染为行内公式

grid 表格里，完全落在**单个 cell slot** 内的同行 `$$...$$` SHALL 按行内公式渲染（`.cm-lp-math-inline` widget，KaTeX 非 display 模式），MUST NOT 产生 `.katex-display` 或块级 `.cm-lp-math-block`——display 样式是块级居中加外边距，与 cell 文本流冲突。光标进入该公式时 SHALL 显露含 `$$` 定界符的完整源码，离开 cell 后恢复渲染。词法上配成一对、但跨越 cell slot 边界（中间隔着隐藏的 `|`）的 `$$` MUST NOT 渲染，两侧 cell 保持原文，与单 `$` 的跨 slot 保护同口径；同一表格内其他单 slot 公式不受影响。表格之外的 `$$` SHALL 仍走块级公式路径。以上都 MUST NOT 改写文档。

#### Scenario: cell 内 $$ 渲染与编辑

- **GIVEN** 文档为 `| 公式 | 值 |` / `| --- | --- |` / `| $$y$$ | z |`
- **WHEN** 打开文档
- **THEN** 该 cell 内有 1 个 `.cm-lp-math-inline` 与 1 个 `.katex`，可见文本不含 `$$`，`.katex-html` 文本为 `y`；表格内 `.katex-display` 与 `.cm-lp-math-block` 都为 0 个
- **WHEN** 点击该公式
- **THEN** widget 消失，cell 显示 `$$y$$`，文档不变
- **WHEN** 点击 `z` 所在 cell
- **THEN** 行内公式恢复为 1 个，文档不变

#### Scenario: 跨 slot 的 $$ 不配对

- **GIVEN** 文档为 `| $$a | b$$ |` / `| --- | --- |` / `| $x+1$ | $$z$$ |`
- **WHEN** 打开文档
- **THEN** 表头行仍是 2 个 cell，分别含 `$$a` 与 `b$$`，表头行无 `.cm-lp-math-inline` 与 `.katex`；数据行有 2 个 `.cm-lp-math-inline` 与 2 个 `.katex`；文档不变

#### Scenario: 表外 $$ 仍为块级

- **GIVEN** 文档含标题、独行 `$$E=mc^2$$` 与一张 cell 内为 `$$y$$` 的表格
- **WHEN** 打开文档
- **THEN** 全文有 1 个 `.cm-lp-math-block`，其内 1 个 `.katex-display`；有 1 个 `.cm-lp-math-inline`，其内无 `.katex-display`；文档不变

### Requirement: 光标所在纯空白行的空白字符标记

当编辑器的选区恰有一个且为空光标（`state.selection.ranges.length === 1 && state.selection.main.empty`）、并且光标所在的源文档逻辑行（`doc.lineAt(state.selection.main.head)`）非空且整行只由 U+0020 空格与 U+0009 Tab 组成时，编辑器 SHALL 把该行的每个空白字符画成淡色标记：每个 U+0020 显示 `·`（U+00B7），每个 U+0009 显示 `→`（U+2192）；每个源码字符恰一个标记，MUST NOT 合并相邻空格或把一个 Tab 拆成多个标记。判定 MUST 只依赖选区与行文本，不做语法树 / Markdown 结构判定；md 模式与 code 模式（含可编辑会话与只读会话，含 frontmatter、围栏代码块、引用、列表续行等一切上下文）适用同一判据。空白只认 U+0020 与 U+0009：U+3000 全角空格、NBSP 等是正文字符，含它们的行 MUST NOT 显示标记。

上述条件之一不成立时（空光标但行为空 / 行含其他字符、非空选区（线性、跨行、cell 矩形、整行吸附）、多个选区、光标离开该行）该行 MUST NOT 出现标记；条件再次成立时 SHALL 恢复。存在非空选区时 MUST NOT 在任何位置显示标记。

标记 SHALL 只是呈现装饰（CodeMirror Decoration）：MUST NOT 改写 `EditorState.doc` / 磁盘 / 剪贴板 / dirty / 撤销历史；选中空白行复制得到的 SHALL 是源码字符（空格 / Tab），MUST NOT 是 `·` / `→`；标记字符 MUST NOT 进入可编辑文本或作为文档内容被删除 / 保存。标记 MUST NOT 改变行高、折行、列宽、光标或选区几何——有标记时与无标记时逐值相同（几何容差 ≤0.1px）。标记 MUST NOT 拦截指针 / 输入事件；点击、拖选、光标移动与 Backspace 仍按原语义命中。无修饰物理 Backspace 与 `⌃H` 的字素步长 MUST 保持不变（`src/editor.ts:827-844`）：在纯空白行上每删一个空白，标记数相应减一；整行删空后标记为 0；一次按键仍是一个删除事务；撤销分组沿用既有 CM history 口径（500ms 内相邻删除并组），本 change MUST NOT 改变撤销分组。

标记的字形 SHALL 与编辑器当前字族 / 字号一致，居于对应源码字符所占宽度内且不额外占宽；颜色 SHALL 取当前主题的既有 token `--text-3`（light `#a9a79b`、dark `#62615b`、eink `#6e6e6e`），MUST NOT 新增 token / 字面色值 / 透明度分层，eink 下无色相。字形、对齐与状态的完整视觉口径见 design.md「视觉保真」。

实现 SHALL 经一个 ViewPlugin 只装饰光标所在的一行，每次更新 MUST 只读取该行文本与选区：MUST NOT 遍历全文档或视口、MUST NOT 读语法树、MUST NOT 做布局测量 / `requestMeasure` / 额外 dispatch、MUST NOT 使用全文生效的 `highlightWhitespace()`（或等价地给所有空白加装饰的 API）；一次更新的工作量 SHALL 与该行字符数同阶（ADR 0002 §6 keypress-to-paint <16ms）。装饰 MUST NOT 改变 IME 组合：不拦截、不取消、不改写 composition 事件 / 事务 / 撤销分组，组合期间的标记更新不得破坏 marked text，提交 / 取消后的文档与撤销结果同无本装饰时一致。

#### Scenario: 只装饰光标所在纯空白行（md 与 code 同判）

- **GIVEN** 合成文档 `notes/x/y/a.md`（md）与 `notes/x/y/a.txt`（code）含 `alpha`、`   `（3 空格）、`\t `（Tab + 空格）、空行、`\u3000`（全角空格）、`x` 等行
- **WHEN** 分别在两模式把空光标放到 3 空格行内任一位置、再到 `\t ` 行、再到空行、`\u3000` 行、`alpha` 行
- **THEN** 在 3 空格行恰有 3 个 `.cm-ws-mark[data-ws="space"]`（字形 `·`）且其余行 0 个；在 `\t ` 行恰有 1 个 `[data-ws="tab"]`（字形 `→`）与 1 个 `[data-ws="space"]`；空行、含 U+3000 的行、含字母的行都 0 个；光标移走后原行标记清 0、新行按判据出现；两模式结果逐项相同；`EditorState.doc` 逐字节不变

#### Scenario: 非空选区不显示、收拢即恢复

- **WHEN** 在 3 空格行上依次建立同一行内的非空选区、跨行线性选区、cell 矩形选区（表格内）与整行吸附选区；再把选区收拢回该行的空光标
- **THEN** 全部非空选区状态下 `.cm-ws-mark` 为 0（包括光标 / 选框所在行）；收拢后 3 个 `[data-ws="space"]` 立即恢复；文档与选区字符范围逐值不变

#### Scenario: 标记不改写文档、复制与保存

- **WHEN** 光标停在 3 空格行并移入移出；随后选中该行按 ⌘C；再保存文件（合成 fixture）
- **THEN** 每步之后 `EditorState.doc` 与该行源码（3 个 U+0020）逐字节不变；剪贴板文本等于 3 个空格、不含 `·` / `→`；落盘文件字节与保存前源文件逐字节相同；光标移动不产生 dirty、不增加撤销栈条数；标记元素不是可编辑文本、不被 `state.sliceDoc` 或保存链路看到

#### Scenario: 行高与光标几何不变

- **WHEN** 在同一份合成文档里，分别以「光标在该 6 字符空白行」与「光标在另一普通行」两态，测量该行的元素盒、行高、软折行屏行数与每个列边界处的 caret 坐标（md 与 code、light / dark / eink）
- **THEN** 两态下该行的 `getBoundingClientRect().height`、折行屏行数、每个列边界的 caret x 相同（≤0.1px）；行高等于同文档普通正文行高（既有「空行渲染不变量」）；标记不使内容右移、不产生横向溢出

#### Scenario: Backspace 逐空白反馈、命令语义不变（两模式）

- **WHEN** md 与 code 模式下在 3 空格行行尾连按 3 次物理 Backspace，再撤销一次；另在 `\t` 行行尾按一次 Backspace；另在中间位置用 `⌃H`
- **THEN** 每次 Backspace 删除前一个空白字素（一个空格 / 一个 Tab），该行 `.cm-ws-mark` 从 3→2→1→0（每次按键后当帧可见），整行清空后 0 个；撤销沿用既有 CM history 分组（500ms 内相邻删除并组，一次 ⌘Z 恢复原 3 个空格、文档与 3 个标记同时恢复；单独一次 Backspace 是一步撤销）；`\t` 一次删完且标记 1→0；`⌃H` 走同一删除链、结果逐字节同形；每次按键仍是一个删除事务；不出现新命令 / 键位 / 拦截路径

#### Scenario: 只装饰一行、成本有界（大文档）

- **GIVEN** 合成大文档（约 1MB，含数百行纯空白行），把光标放到其中一行 5 个空格的行上
- **WHEN** 读该文档渲染后的 `.cm-ws-mark` 元素与编辑器状态
- **THEN** `.cm-ws-mark` 总数恰为 5 且全部属于光标所在行；其他纯空白行 0 个；把光标移到 1 个空格行后总数恰为 1、上一行 0 个；`src/` 中无 `highlightWhitespace` / `highlightTrailingWhitespace` 引用；实现不读 `syntaxTree`、不调用 `requestMeasure` / 测量 / 额外 dispatch；1MB 文件打开不新增长任务

#### Scenario: 三主题标记颜色取 --text-3

- **WHEN** 在 light / dark / eink 三主题下把光标放到纯空白行，读标记的 computed color 与 `--text-3` 的解析值
- **THEN** 三主题的标记颜色分别为 `#a9a79b` / `#62615b` / `#6e6e6e`，与同主题 `--text-3` 逐值相同；无新增 token / 字面色值；eink 下无色相；首版三主题截图按当时的过目流程验收，后续基线更新按现行视觉门禁执行

#### Scenario: IME 组合不受影响（CDP / 真机）

- **WHEN** 在纯空白行行尾以 CDP `Input.imeSetComposition` 发起组合（`shi`）→ `Input.insertText` 提交「是」；另一轮组合后取消；再撤销一次
- **THEN** 组合中不丢候选、不取消、事务序与无标记时相同；提交后该行含非空白 → 标记 0；取消后回纯空白 → 标记恢复；撤销一次恢复原空白与标记；`state.doc` 的字符与基线一致

#### Scenario: 真机 WKWebView 的只读布局探针

- **WHEN** 在验收实例打开合成 md 与 code 文件，用只读 `layoutProbe` 读取 `.cm-ws-mark` 的数量 / `data-ws` / 颜色 / 位置，再在空白行行尾按 Backspace 两次
- **THEN** 初始计数 = 该行字符数、逐字符类型正确、探针不 dispatch 不改选区；两次 Backspace 后计数依次减 1、文档对应少两个空格；程序化对照（无本装饰构建）计数 0，场景判红

### Requirement: GFM 脚注的识别与渲染

md 模式 SHALL 按 GitHub 脚注语法（micromark `gfm-footnote` 的 BNF）识别脚注**引用点** `[^label]` 与**定义** `[^label]: 正文`：标签为 `^` 之后 1–999 个不含空白与未转义方括号的码位；定义是容器块，后续行以 4 个空格或 Tab 缩进延续，空行与惰性续行不结束定义。识别 SHALL 由一个 lezer `MarkdownConfig` 扩展完成，并与 `GFM` 装配在同一份解析配置里；行内代码、围栏 / 缩进代码块、HTML 块与 frontmatter 内的同形文本 MUST NOT 被识别为脚注。Obsidian 行内脚注 `^[...]` MUST NOT 被识别。

引用点与定义 SHALL 按 CommonMark 标签规范化后相等匹配（大小写折叠、内部空白折叠）；同一规范化标签有多个定义时 SHALL 取文档中第一个。

渲染 SHALL 满足：有对应定义的引用点保留原文 `[^label]`，整段带链接样式（与既有 `.cm-lp-link` 同一样式，零新 token），MUST NOT 隐藏方括号、MUST NOT 渲染为上标编号、MUST NOT 追加尾标；定义的标签段 `[^label]:` 在文档内至少有一处匹配引用时带同一链接样式，定义正文按普通块内容渲染。没有对应定义的引用点与没有任何引用的定义标签 SHALL 保持原文，MUST NOT 带链接样式。脚注节点 MUST NOT 带 `tags.link` 高亮标签：链接样式只由装饰层按匹配结果给出。

光标或选区触及引用点或定义标签时 SHALL 按既有链接的显露口径撤下链接样式。装饰 MUST NOT 改写文档（ADR 0003 §3）。定义匹配所需的全文信息 MUST NOT 在按键路径上同步计算全文：视口外尚未解析时，引用点在补齐前 SHALL 按「无定义」显示原文。

#### Scenario: 有定义的引用点带链接样式且原文可见

- **WHEN** 打开一份含 `正文[^src-a]。` 与文末 `[^src-a]: 合成出处` 的 Markdown，光标停在这两行之外
- **THEN** `[^src-a]` 逐字可见并带链接样式、无尾标；定义行的 `[^src-a]:` 带链接样式，`合成出处` 是普通正文；`EditorState.doc` 逐字节不变

#### Scenario: 无定义的引用点与无引用的定义保持原文

- **WHEN** 文档含 `正文[^missing]` 但没有 `[^missing]:` 定义，另有一条 `[^unused]: 无人引用` 定义
- **THEN** `[^missing]` 与 `[^unused]:` 都没有链接样式，指针悬停不显示手形

#### Scenario: 代码里的同形文本不是脚注

- **WHEN** 行内代码 `` `[^src-a]` `` 与围栏代码块里出现 `[^src-a]: x`
- **THEN** 两处都按代码渲染，不参与匹配，不带链接样式

#### Scenario: 标签规范化匹配与重复定义

- **WHEN** 文档含引用 `[^Src-A]`、定义 `[^src-a]: 第一` 与后面的 `[^SRC-A]: 第二`
- **THEN** 引用点带链接样式并匹配到 `第一` 那条定义

### Requirement: 公式渲染库按需加载

KaTeX 的 JS 模块 SHALL 只在首个公式需要渲染时加载，MUST NOT 打进启动即执行的主模块：文档里没有公式时，页面 MUST NOT 加载 KaTeX 的 JS 代码（样式表仍随入口样式加载，不在本条范围）。加载完成前，行内与块级公式 SHALL 按完整原文显示，MUST NOT 带失败样式（`.cm-lp-math-fallback`）、MUST NOT 报渲染错误；加载完成后 SHALL 触发一次装饰重建，公式换成渲染结果，无需用户编辑或移动光标。加载中的结果 MUST NOT 写进渲染缓存。加载失败 SHALL 保持原文显示，记一条分类诊断（`render_error`，`kind=katex`、`stage=load`，同一次运行只记首次），MUST NOT 缓存失败态——下一次渲染重新尝试加载。公式的词法、显露、复制与降级口径不变。

#### Scenario: 加载失败保持原文并可重试

- **WHEN** KaTeX 模块加载失败
- **THEN** 公式保持原文、无失败样式，记一条 `stage=load` 诊断；下一次渲染重新发起加载

#### Scenario: 无公式文档不加载 KaTeX

- **WHEN** 启动并打开一篇不含公式的文档
- **THEN** KaTeX 模块未被加载

#### Scenario: 加载前显示原文，加载后渲染

- **WHEN** 打开含 `$E=mc^2$` 与块级 `$$` 公式的文档，KaTeX 尚未加载
- **THEN** 公式先按原文显示且没有失败样式；KaTeX 加载完成后，同一位置出现 `.katex` 渲染结果，文档不变
