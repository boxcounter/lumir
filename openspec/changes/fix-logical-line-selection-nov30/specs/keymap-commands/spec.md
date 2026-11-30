## MODIFIED Requirements

### Requirement: shift-extend 扩选

编辑器 SHALL 提供保持 anchor、只移动 head 的扩选命令：`⌃⇧F` / `⌃⇧B`（字符）、`⌃⇧N` / `⌃⇧P`（逐行）、`⌃⇧A` / `⌃⇧E`（行首 / 行尾）、`⌥⇧F` / `⌥⇧B`（词）。除 `⌃⇧N` / `⌃⇧P` 的竖向步长由下文另行规定外，落点 SHALL 复用对应移动命令的硬化落点（数学原子跨入钳制、跨块级原子 widget 钳制、表格行路由与 cell 吸附、隐藏 replace 退化回退），MUST NOT 为这些硬化面另写一套并行判定（原子块钳制、表格路由与吸附、隐藏 replace 回退 MUST 复用既有实现）。扩选 SHALL 揭示滚动（`scrollIntoView` 传 SelectionRange）。本版 MUST NOT 引入 mark mode：选区仍只有 anchor / head 两端。

`⌃⇧N` / `⌃⇧P` 的步长单位 SHALL 是源文档逻辑行（硬换行分隔），软折行产生的屏行 MUST NOT 成为停靠点；普通 `⌃N` / `⌃P` 与 `↑` / `↓` 继续逐视觉行，MUST NOT 随本 change 改判。普通文本与列表行上，head MUST 落在逻辑行边界、MUST NOT 落在软折行的中间停靠位；从逻辑行边界起，每按一次 SHALL 恰好把一个完整逻辑行纳入 / 移出选区（anchor 所在行同样按 anchor 到 head 的普通字符区间计算，不越过 anchor 补齐；anchor 停在行尾向下 / 行首向上时，本次纳入的是相邻行而不是 anchor 行），从行中起点起第一次按键先补齐 head 一侧的本行剩余部分、此后每次一个完整逻辑行。向下：head 之后仍有未选内容时本次先补齐 head 所在行（选区扩到本行行尾，head 落到本行之后的逻辑行行首；本行是文档末行时落到本行行尾），否则纳入下一逻辑行（head 落到再下一逻辑行行首；新纳入行是文档末行时落到其行尾）。向上：head 之前仍有未选内容时本次先补齐 head 所在行（head 落到本行行首），否则纳入上一逻辑行（head 落到该行行首）。反向按键逐行收缩，MUST NOT 要求回到行中起点。文档首 / 末行没有可纳入的相邻逻辑行时沿用既有边界回落（首行向上到行首、末行向下到行尾），MUST NOT 越出文档。

grid 表格行与跨块级 replace widget 是两条显式例外：表格行不采用行边界落点，仍按 `⌃N` 的表格行路由与 cell 吸附逐行推进（表格行不参与列表缩进行集）；跨块级 replace widget 时仍钳到行进方向上最近的可见源码行、揭示该块、MUST NOT 停在渲染态块边界、MUST NOT 一次跨过整块。隐藏 replace 邻接位的展示侧 assoc、坐标退化回退与 `scrollIntoView` 传 SelectionRange 的口径不变；列表项的隐藏 marker / 续行缩进位于行首时，落点仍是该逻辑行行首，展示侧 assoc 按可见侧判定，MUST NOT 为规避坐标退化把落点推进目标行内——普通行一旦推进目标行内，该行就会进入 TAB 行集。

选区呈现 SHALL 只由 `drawSelection()` 按 `EditorState.selection` 绘制：band SHALL 逐字符等于 state 选区，MUST NOT 扩到整行、MUST NOT 在选区外出现底色、MUST NOT 由扩选命令补画。被选区完整覆盖的逻辑行（含其全部软折行）SHALL 整行上色，MUST NOT 只覆盖首屏行；anchor 所在行按 anchor 到 head 的普通字符区间只覆盖这一段，MUST NOT 为「对齐 TAB」而越过 anchor 补齐整行。

从逻辑行**行首**起按 k 次（方向任意，文档首 / 末行无相邻行时除外），选区 SHALL 恰好覆盖 k 个完整逻辑行；列表行缩进的操作行集从 state 选区按既有 `touchedLines` 规则导出，SHALL 恰好等于这 k 行——其中可写的列表行按既有行模型各缩进一次（代码块 / 表格 / 非列表行不写），软折行只计一行，MUST NOT 多取或少取一行；一次撤销 SHALL 还原。从行尾 / 行中起点起，anchor 所在行仍按既有 `touchedLines` 规则计入行集，其 band 只覆盖 anchor 到 head 的一段——这是既有选区与行模型口径，本 change MUST NOT 通过扩 band 或改行集来「对齐」。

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
- **THEN** head 落到下一表格行的可停靠位置（与 `⌃N` 同一路由与吸附口径），anchor 仍留在原处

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
