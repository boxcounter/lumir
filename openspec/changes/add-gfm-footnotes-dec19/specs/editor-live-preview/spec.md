## ADDED Requirements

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

- **WHEN** 文档含引用 `[^Src  A]`、定义 `[^src a]: 第一` 与后面的 `[^SRC A]: 第二`
- **THEN** 引用点带链接样式并匹配到 `第一` 那条定义
