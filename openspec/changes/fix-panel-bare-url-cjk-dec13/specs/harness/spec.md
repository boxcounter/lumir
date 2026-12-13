# harness 增量规格

> 起草注记（非规格正文）：本 change 修「harness 面板把裸 URL 后紧跟的中文 / 全角字符吞进锚」缺陷。编辑器侧同一边界已在 change `fix-bare-url-cjk-boundary-nov21` 修过，
> 判据单点在 `src/preview/links.ts`（本 change 把它抽成导出的 `urlNodeTarget`，编辑器行为不变），面板改为复用它。新条款以 ADDED 落一条独立 requirement，写成输入分布级不变量；
> 同时 MODIFIED 两条既有 requirement 里的措辞：「对话面板」（裸 URL「以 URL 原文为上屏文本 / 菜单首行为 URL 原文」）与「harness 面板里的方括号文本不构成链接」——它原先写「裸 URL 的文本边界……均照旧」，本 change 之后「照旧」不再成立
> （边界由新 requirement 定义），不改就是 living spec 里新旧并存（REVIEW.md「设定类现状断言只读了 requirement 的一句话」条）。MODIFIED 块整条复制现行正文，只改这两处。

## ADDED Requirements

### Requirement: harness 面板里裸 URL 的文本边界

面板的 Markdown 渲染里，**裸 URL**（GFM 直接产出 `URL` 节点的三种字面形态：`https://…`、无 scheme 的 `www.…`、邮箱字面量；位置不限：段落、列表项、引用、标题、表格 cell、强调内、方括号文本 `[S]` / `![S]` / 引用点之内）的**锚**——可见文本与 `href`——SHALL 止于该 `URL` 节点原文里**首个 CJK / 全角字符之前**。CJK 字符（Han / 平假名 / 片假名 / 谚文）与全角字符（CJK 符号与标点 `U+3000–303F`、全角兼容形式 `U+FF00–FFEF`、竖排兼容标点 `U+FE30–FE6F`）MUST NOT 进入锚的文本、`href` 与 `title`；该字符与同一 `URL` 节点里它之后的全部字符是**紧随的正文**，SHALL 紧接在锚之后按正文渲染：原文可见，不另成锚（含其中的 ASCII 路径字符与另一个 `https://…`），路径候选与正文同口径。GFM 的路径段 `[^\s<]*` 会把紧跟的 CJK / 全角字符吞进 `URL` 节点，这条边界是对该词法的收窄，不是对 URL 合法字符集的重新定义。

**判据与编辑器是同一份实现**：「裸 URL 到哪结束」的唯一判据是 `src/preview/links.ts` 的 `urlNodeTarget`（编辑器的 `literalLinkOfNode` 同样经它取目标，见 `editor-live-preview`「标准 Markdown 链接的形态分类与 live preview 渲染」的「裸 URL 的文本边界」段），面板 MUST NOT 另写一套 CJK / 全角字符类或「显式 / 裸」判别（REVIEW.md「同一语义两处真源」条）。对编辑器入选为字面链接的裸 URL（带白名单 scheme 的 `http` / `https` / `mailto` 形态），面板锚的 `href` 与文本 SHALL 等于编辑器 `literalLinkOfNode` 的目标。编辑器不入选、面板照旧出锚的三种位置是**有意的例外**，它们的边界仍取自同一个 `urlNodeTarget`：`www.…` 与邮箱字面量（编辑器要求白名单 scheme；面板既有口径是它们也上屏为锚）、`[[https://…]]` wikilink 区间内（编辑器的 wikilink 层排除；面板没有 wikilink 语义）、标准链接显示文本内的 URL（编辑器归标准链接；面板整段按文本落地、不成锚）。

边界之内不截断：非 CJK 的 Unicode 路径字符（café、naïve、西里尔、希腊字母等）、ASCII 路径与查询字符（`_ - . ~ / ? = & # %`，只要不是下面「尾随标点」规则剔除的收窄后末尾字符）、**百分号编码**（`%E4%B8%AD`，ASCII）SHALL 完整留在锚里，百分号编码 MUST NOT 被解码或重新编码——本条不是「裸 URL 仅支持 ASCII」。收窄处的**尾随标点**：锚 SHALL 再按 GFM 扩展自动链接的规则剔除收窄后前缀末尾的 `? ! . , : * _ ~`、不配对的 `)`、形如实体引用的 `&…;`（循环剔除，直到末字符不再命中），被剔除的字符与其后的 CJK 同为紧随的正文。`@lezer/markdown` 只在 `URL` 节点**末尾**做这一步；节点被 CJK 延长后，紧贴 CJK 之前的标点（`abc.中文`、`abc)中文`）不在末尾，所以收窄时 SHALL 补做同一步，使「后面是中文」与「后面没有中文」两种写法得到同一个锚（`https://example.invalid/abc.中文` 的锚是 `https://example.invalid/abc`，`.中文` 是正文）。配对的括号（`https://example.invalid/a(b)中文` 的锚含 `(b)`）与其它 ASCII 字符（`- = / # %41`）MUST NOT 被剔除。该规则只在**真的发生收窄时**补做，且 MUST NOT 另造——它与 lezer 自身的规则是同一套，由 `urlNodeTarget` 单点实现，编辑器与面板共用。

**收窄只作用于裸 URL**：角括号自动链接 `<https://…/中文>`（`Autolink`）、标准链接 `[S](target)` 的目标、标准链接的显示文本（整段原样落地，不成锚）、标准图片 `![alt](target)` 的转义原文、行内代码与围栏代码里的 URL 保持现状——这些位置的 URL 有显式定界或本就不是裸 URL，中文可以是 URL 的一部分，MUST NOT 被截。引用定义行 `[ref]: https://…/中文` 面板照旧整段不上屏。

输入分布：URL 形态（带路径 / 仅主机 / 带端口 / 带查询与片段 / `www.` / 邮箱）× 紧随字符类别（无 / Han / 平假名 / 片假名 / 谚文 / 全角标点 / 全角字母数字 / 非 CJK Unicode / ASCII 标点后接 CJK（含会被剔除的 `? ! . , : * _ ~`、不配对与配对的括号、实体引用，与不会被剔除的 `- = / # %41`）/ 百分号编码，及 CJK 之后再接 ASCII 路径字符或另一个 URL）× 所在块（段落、列表项、引用、标题、表格 cell）× 外层强调（无 / 粗体 / 删除线 / 斜体，含紧贴强调闭合定界符）× 方括号文本（`[S]` / `[S][r]` / `![S]`）。渲染 MUST NOT 改写消息原文，MUST NOT 引入 `innerHTML` 一类的非转义注入路径（既有的零 HTML 直插纪律不变）。

#### Scenario: 裸 URL 后紧跟中文，中文是锚后的正文

- **WHEN** 模型输出 `见 https://example.invalid/abc中文说明 尾`（段落、列表项、引用、标题、表格 cell 与粗体 / 删除线 / 斜体内各一份）
- **THEN** 只有 `https://example.invalid/abc` 是锚，锚的文本与 `href` 都是它；`中文说明` 紧接在锚之后作为正文可见，不在锚内、不在 `title` 里

#### Scenario: 各类紧随字符都在首个 CJK / 全角字符处截止

- **WHEN** `https://example.invalid/abc` 之后紧跟假名 `かな`、谚文 `한국어`、全角逗号 `，`、全角句号 `。`、全角字母 `ＡＢＣ`、全角数字 `１２３`，或 `中文说明abc/def.html`、`中文https://example.invalid/other`
- **THEN** 每一种的锚都止于 `abc`；其后的全部字符（含 `abc/def.html` 与另一个 URL 的文字）是正文，不另成锚；仅主机或邮箱形态之后再出现的独立 `https://…` 是语法树里另一个裸 URL，照常成锚

#### Scenario: 非 CJK Unicode 与百分号编码留在锚里

- **WHEN** 模型输出 `https://example.invalid/café中文`、`https://example.invalid/путь中文`、`https://example.invalid/%E4%B8%AD中文`
- **THEN** 锚分别是 `https://example.invalid/café`、`https://example.invalid/путь`、`https://example.invalid/%E4%B8%AD`（百分号编码保持原样，不解码）；`中文` 是锚后的正文

#### Scenario: 紧贴中文之前的尾随标点不进入锚

- **WHEN** 模型输出 `见 https://example.invalid/abc.中文`、`https://example.invalid/abc)中文`、`https://example.invalid/a(b)中文`、`https://example.invalid/abc?!中文`
- **THEN** 锚分别是 `https://example.invalid/abc`、`https://example.invalid/abc`、`https://example.invalid/a(b)`、`https://example.invalid/abc`；被剔除的标点（`.`、`)`、`?!`）与中文一样紧接在锚之后作为正文；同样的后缀后面没有中文时（`https://example.invalid/abc. 后`）锚与上面相同

#### Scenario: 方括号文本与强调里的裸 URL 同一条边界

- **WHEN** 模型输出 `[甲 https://example.invalid/abc中文 乙]`、`![https://example.invalid/abc中文]` 与 `**https://example.invalid/abc中文**`
- **THEN** 方括号与 `!` 仍按「方括号文本不构成链接」原文可见；三处的锚都止于 `abc`，`中文` 在锚后作为正文，仍处在原来的方括号 / 粗体里

#### Scenario: 收窄不作用于显式语法

- **WHEN** 模型输出 `<https://example.invalid/abc中文>`、`[文字](https://example.invalid/abc中文)`、`[甲 https://example.invalid/abc中文 乙](https://example.invalid/target)`、`![alt](https://example.invalid/abc中文)` 与行内代码里的 `https://example.invalid/abc中文`
- **THEN** 角括号自动链接的文本与 `href` 是完整的 `https://example.invalid/abc中文`；标准链接的 `href` 是完整目标，第二条的显示文本 `甲 https://example.invalid/abc中文 乙` 整段落地且不嵌套成锚；标准图片按转义原文展示、不产锚；行内代码保持代码原文

#### Scenario: 收窄之后的尾部按正文渲染

- **WHEN** 文件索引里有 `src/a.md`，模型输出里有 `见 https://example.invalid/abc中文src/a.md 后`
- **THEN** 锚止于 `abc`；`中文` 与其后的 `src/a.md` 按与「同一段文字不接在 URL 后面」时相同的规则渲染（`src/a.md` 与正文里一样成为路径链接）

#### Scenario: 与编辑器同判据

- **WHEN** 同一文本 `前 https://example.invalid/abc中文 后` 分别在编辑器与对话面板里渲染
- **THEN** 编辑器链接层给出的目标与面板锚的 `href` 是同一个字符串 `https://example.invalid/abc`

## MODIFIED Requirements

### Requirement: 对话面板

系统 SHALL 提供对话面板，位于**旁侧 pane**（pane 容器的内容件，见 `pane-layout` 的「harness pane」；不再位于骨架右栏 dock 列——dock 列随 `move-harness-to-pane-chat-frame` 移除），可经 `harness.toggle` 命令（⌘⇧A）与标题栏 toggle 钮唤起与收起。面板 SHALL 支持多轮对话并以流式增量呈现模型输出；模型输出 SHALL 按 Markdown 渲染（GFM 基本面含代码块高亮），一切模型输出 MUST 经转义后注入（零 HTML 直插）。全部可见文案 SHALL 走文案表（zh/en 双档），样式 SHALL 只消费 token 层取值。流式渲染与网络处理 MUST NOT 进入编辑器 keypress-to-paint 路径（ADR 0002 §6）。

模型输出里的链接 SHALL 上屏为可点锚元素：`[文字](url)` 按显示文本呈现、`<url>` 自动链接按 URL 呈现，**裸 URL**（GFM 直接产 `URL` 节点的三种形态：`https://…`、无 scheme 的 `www.…`、邮箱字面量）SHALL 以该 URL（裸 URL 的取值边界见「harness 面板里裸 URL 的文本边界」：止于首个 CJK / 全角字符之前，边界之后是锚后的正文）为上屏文本渲染为同一形态的锚——**MUST NOT 整段跳过**（跳过 = URL 在面板里隐身；表格 cell 里的裸 URL 同样在列）。锚的 `href` 只作展示与 `title`，浏览器默认导航 SHALL 一律被拦下；激活手势 SHALL 按 `activatable-elements` 的「主动作与手势表」：普通点击与焦点所在时的 `Enter` 弹出链接菜单（只读面，无「编辑链接」项），`⌘`-点击与焦点所在时的 `⌘⏎` 直接交给既有的外链打开命令，`⌃`-点击显式让开；菜单的打开项同样交给该命令（scheme 白名单在 Rust 侧判定，前端 MUST NOT 自行判定能不能开）。锚 SHALL 显式可聚焦（`tabIndex = 0`）；`[文字](url)` 的 URL 部分 MUST NOT 作为可见文本二次上屏。代码块与行内代码里的 URL SHALL 保持代码原文（不产锚）。

composer（输入区）与控制行 SHALL 收进同一个圆角卡片容器（内容底色 + 边框 + focus-within 强调框）；控制行位于容器底部，自左向右为模型 chip、ctx 读数、弹性间隔、发送钮。发送钮 SHALL 为图标钮（↑ / ■ 两态 glyph），配色 SHALL 按原型中性实心取值（浅色深灰近黑 + 白 glyph、深色浅灰 + 深 glyph、eink 纯黑，经组件级变量落账，不改全局 accent 一族）；处理中（busy）态 SHALL 显示脉冲环（box-shadow 呼吸动画，环色为与按钮同族的中性 tint；eink 下环不可见、状态由 glyph 承担；prefers-reduced-motion 下不脉冲）。其可读名称与悬停提示 SHALL 沿用文案表两态文案（发送 / 停止），行为口径（Enter 发送、处理中点击停止、stopping 幂等）不变。

模型输出里的 GFM 表格 SHALL 按**源码槽位矩形呈现**：每格的列位由它落在第几个与第几个分隔符之间决定，空槽占住自己的列位（补一个空 `th`/`td`），MUST NOT 让后续格子左移；格数少于 delimiter 行的行在尾部补空 cell；整表每行的格数相同，且以 delimiter 行的列数为下界。**MUST NOT 以「语法树里有没有 cell 节点」判空槽**——解析器对空单元格不产 cell 节点、只产相邻的两个分隔符，按节点缺失判空槽会把空格吃掉并把后续格子整体左移（三列渲染成两列）。某行的格数多于 delimiter 行时整表按更宽的那个列数呈现，MUST NOT 静默丢格。矩形性口径与编辑器侧 Foundation Table Reading 质量合同（`docs/specs/table-reading.md` §2）同源，差异只在「多于 delimiter 行」这一侧：编辑器整块降级为源码，面板是无源码可降的只读呈现，故取「不丢格」。

#### Scenario: 唤起与流式对话

- **WHEN** 面板经命令唤起并发送一条提问
- **THEN** 面板出现在旁侧 pane（无第二 pane 时自动分栏，默认宽度比 harness:文档 pane = **1:1**，canonical 定义见 `pane-layout` 的「harness pane」）；模型输出以增量方式逐段呈现并按 Markdown 渲染；期间编辑器键入响应不受影响

#### Scenario: composer 容器形态

- **WHEN** 面板打开且输入区获得焦点
- **THEN** 输入区与控制行在同一个圆角卡片容器内，容器呈 focus-within 强调框；发送钮为图标钮且读屏名为「发送」（处理中为「停止」）

#### Scenario: 文案与 token 纪律

- **WHEN** 界面语言切换（zh ↔ en）
- **THEN** 面板全部长驻文案经 `onRelabel` 重绘为对应语言；面板样式全部取值自 token 层

#### Scenario: 裸 URL 上屏为链接

- **WHEN** 模型输出的正文（含表格 cell 内）出现裸 URL（`https://…`、`www.…`、邮箱字面量）
- **THEN** 该 URL（取值边界见「harness 面板里裸 URL 的文本边界」）以其文字为上屏文本渲染为可点锚元素（与 `[文字](url)` 同一个样式与同一个打开入口），MUST NOT 在面板里缺席；普通点击弹出链接菜单、菜单首行为该 URL，执行打开项（或直接 `⌘`-点击）把该 URL 交给外链打开命令（能不能开由后端 scheme 白名单判定），导航被拦下

#### Scenario: 标准链接的 URL 不二次上屏

- **WHEN** 模型输出的正文出现 `[文字](https://…)`
- **THEN** 面板显示的链接文本是「文字」，URL 部分只作为锚的 `href` 与悬停提示，MUST NOT 作为可见文本再上屏一次

#### Scenario: 表格列数守恒（空单元格占列位）

- **WHEN** 模型输出的 GFM 表格里有空单元格（`| a |  | c |`、`| a || c |`，或表头首列 / 末列为空），或某一行的格数少于 delimiter 行的列数
- **THEN** 空槽占住自己的列位（渲染为一个空 `th`/`td`）、后续格子不左移，短行在尾部补空 cell；整表每行格数相同且不低于 delimiter 行的列数，MUST NOT 出现「源码三列渲染成两列」

### Requirement: harness 面板里的方括号文本不构成链接

面板的 Markdown 渲染里，「是不是标准链接 / 标准图片」SHALL 只由 `]` 之后是否紧跟 `(target)` 判定：`Link` / `Image` 节点的 `]` 与 `(` 是两个首尾相接的直接子 `LinkMark`，目标是 `(` 之后的那个 `URL` 子节点。
该判据 SHALL 与编辑器是同一份实现（`src/preview/links.ts` 的 `inlineTargetOf`），MUST NOT 在面板里另写一套。「有没有 `URL` 子节点」MUST NOT 作为判据：lezer 把方括号文本里的裸 URL 也挂成
该节点的 `URL` 子节点（`[甲 https://… 乙]`、`[https://…]`、引用点 `[https://…][r]`、`![https://…]`），`[https://a](https://b)` 则有两个 `URL` 子节点、第一个在标签里。

**方括号文本**是不满足上述判据的 `Link` 节点：`[S]` 之后没有 `(target)`——包括引用点（`[S][ref]`、`[S][]`）、与 `]` 不相接的括号（`[S] (x)`）、未闭合的 `(x`、转义的 `\(x)`、空目标 `[S]()`，以及 `[[S]]` 一类 wikilink 形态的内层（面板没有 wikilink 语义，不特殊处理）。
输入分布：任意内容 S × 上述后缀 × 任意外层强调链 × 所在块（段落、列表项、引用、标题、表格 cell）。lezer 是否把 S 里的裸 URL 挂成该 `Link` 的 `URL` 子节点，不影响本条。

方括号文本 SHALL 按正文渲染：两个方括号与后缀 SHALL 以原文可见，MUST NOT 被隐藏，MUST NOT 渲染成锚（含 `href` 为空的锚）。S SHALL 按它不在方括号里时同样的规则渲染：S 里的裸 URL（`https://…`、`www.…`、邮箱字面量）
与角括号自动链接 SHALL 按「对话面板」requirement 的既有口径渲染成一个**只含 URL 的锚**（锚的可见文本与 `href` 都是该 URL，不含方括号与 S 的其余文字；裸 URL 的取值边界见「harness 面板里裸 URL 的文本边界」），S 的其余字符与强调样式不受影响；
路径候选 SHALL 与正文同口径。本条不新增面板语义：裸 URL 的文本边界按「harness 面板里裸 URL 的文本边界」requirement 判定（方括号文本里的裸 URL 与正文同一条边界），`href` 白名单交后端判定照旧。

标准链接 `[S](target)`（含 `[S](<target>)`、`[S]( target )`、空标签 `[](target)`、带 title 的写法）的 `href` SHALL 取 `(` 之后的目标；锚的可见文本 SHALL 是 `[` 与 `]` 之间的全部内容，
其中的 URL、角括号自动链接与强调内的 URL 按文本落地（MUST NOT 从可见文本里丢失，MUST NOT 在锚内再嵌一个锚）；`(target)` 部分 MUST NOT 作为可见文本二次上屏。

**图片同一判据**：`]` 之后紧跟 `(target)` 的 `Image` 是标准图片 `![alt](target)`，面板 SHALL 照旧按转义原文展示它（不加载、不产锚，隐私口径不变）；没有 `(target)` 的 `![S]` 按 CommonMark 不是图片，
`!` 与方括号 SHALL 是正文，S SHALL 按上面的方括号文本规则渲染（其中的 URL 是只含 URL 的锚）。

渲染 MUST NOT 改写消息原文，MUST NOT 引入 `innerHTML` 一类的非转义注入路径（既有的零 HTML 直插纪律不变）。

#### Scenario: 方括号里的裸 URL 是只含 URL 的锚，方括号可见

- **WHEN** 模型输出的段落、列表项、引用、标题与表格 cell 里各有 `前 [甲 https://example.invalid/bare 乙] 后`，外层可再套粗体、删除线或斜体
- **THEN** 渲染出的文本是 `前 [甲 https://example.invalid/bare 乙] 后`（方括号与 `甲` / `乙` 是正文），其中只有 URL 是一个锚，锚的文本与 `href` 都是 `https://example.invalid/bare`；与不带方括号的同一行相比，多出的只有两个方括号

#### Scenario: 只有 URL 的方括号与非链接后缀

- **WHEN** 模型输出里有 `[https://example.invalid/x]`、引用点 `[https://example.invalid/x][r]` 与 `[https://example.invalid/x][]`、`[https://example.invalid/x] (note.md)`、未闭合的 `[https://example.invalid/x](note.md`、转义的 `[https://example.invalid/x]\(note.md)`
- **THEN** 每一处的方括号与后缀都是原文可见的正文，URL 是一个只含 URL 的锚；没有一处渲染成「文本为 URL、`href` 为 URL」且吞掉方括号的整段锚

#### Scenario: 没有 URL 的方括号文本不产生死锚

- **WHEN** 模型输出里有 `[甲]`、引用点 `[甲][ref]`、空目标 `[甲]()` 与 wikilink 形态 `[[笔记]]`、`![[a.png]]`
- **THEN** 它们按原文显示（含全部方括号与后缀），页面里没有任何由它们产生的锚；`[ref]: https://…` 定义行照旧不上屏

#### Scenario: 标签是 URL 的标准链接取 `(` 之后的目标

- **WHEN** 模型输出里有 `[https://example.invalid/label](https://example.invalid/target)` 与 `[甲 https://example.invalid/label 乙](note.md)`
- **THEN** 两条都是锚：可见文本分别是 `https://example.invalid/label` 与 `甲 https://example.invalid/label 乙`，`href` 分别是 `https://example.invalid/target` 与 `note.md`；标签里的 URL 不另成嵌套锚

#### Scenario: 无 `(target)` 的 `![…]` 不是图片，标准图片照旧

- **WHEN** 模型输出里有 `前 ![甲 https://example.invalid/x 乙] 后`、`![alt](assets/b.png)` 与 `![https://example.invalid/label](assets/b.png)`
- **THEN** 第一处的 `!` 与方括号是正文、其中的 URL 是一个只含 URL 的锚；后两处仍按转义原文展示、不产生锚、不加载图片

#### Scenario: 方括号文本里的路径候选与正文同口径

- **WHEN** 文件索引里有 `src/a.md`，模型输出里有 `见 [src/a.md] 后` 与 `见 src/a.md 后`
- **THEN** 两处的 `src/a.md` 都渲染成路径链接，方括号在前一处是正文；标准链接的显示文本里不链接化（既有口径：锚内部不产可点元素）
