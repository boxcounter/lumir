# harness 增量规格

> 起草注记（非规格正文）：本 change 修「harness 面板把方括号文本渲染成链接」缺陷。lezer 把方括号文本里的裸 URL 挂成 `Link` / `Image` 的 `URL` 子节点，
> 而面板的 `Link` 分支只看 `getChild("URL")`。判据与编辑器同一份（`src/preview/links.ts` 的 `inlineTargetOf`，由 `fix-bracket-bare-url-link-dec12` 引入）。
> living spec 的「对话面板」requirement 对 `[文字](url)`、`<url>`、裸 URL 的口径不变（本 change 与它相容，不 MODIFIED），
> 新条款以 ADDED 落一条独立 requirement，写成输入分布级不变量（内容 × 后缀 × 外层强调 × 块上下文）。

## ADDED Requirements

### Requirement: harness 面板里的方括号文本不构成链接

面板的 Markdown 渲染里，「是不是标准链接 / 标准图片」SHALL 只由 `]` 之后是否紧跟 `(target)` 判定：`Link` / `Image` 节点的 `]` 与 `(` 是两个首尾相接的直接子 `LinkMark`，目标是 `(` 之后的那个 `URL` 子节点。
该判据 SHALL 与编辑器是同一份实现（`src/preview/links.ts` 的 `inlineTargetOf`），MUST NOT 在面板里另写一套。「有没有 `URL` 子节点」MUST NOT 作为判据：lezer 把方括号文本里的裸 URL 也挂成
该节点的 `URL` 子节点（`[甲 https://… 乙]`、`[https://…]`、引用点 `[https://…][r]`、`![https://…]`），`[https://a](https://b)` 则有两个 `URL` 子节点、第一个在标签里。

**方括号文本**是不满足上述判据的 `Link` 节点：`[S]` 之后没有 `(target)`——包括引用点（`[S][ref]`、`[S][]`）、与 `]` 不相接的括号（`[S] (x)`）、未闭合的 `(x`、转义的 `\(x)`、空目标 `[S]()`，以及 `[[S]]` 一类 wikilink 形态的内层（面板没有 wikilink 语义，不特殊处理）。
输入分布：任意内容 S × 上述后缀 × 任意外层强调链 × 所在块（段落、列表项、引用、标题、表格 cell）。lezer 是否把 S 里的裸 URL 挂成该 `Link` 的 `URL` 子节点，不影响本条。

方括号文本 SHALL 按正文渲染：两个方括号与后缀 SHALL 以原文可见，MUST NOT 被隐藏，MUST NOT 渲染成锚（含 `href` 为空的锚）。S SHALL 按它不在方括号里时同样的规则渲染：S 里的裸 URL（`https://…`、`www.…`、邮箱字面量）
与角括号自动链接 SHALL 按「对话面板」requirement 的既有口径渲染成一个**只含 URL 的锚**（锚的可见文本与 `href` 都是该 URL 原文，不含方括号与 S 的其余文字），S 的其余字符与强调样式不受影响；
路径候选 SHALL 与正文同口径。本条不新增面板语义：裸 URL 的文本边界、`href` 白名单交后端判定均照旧。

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
