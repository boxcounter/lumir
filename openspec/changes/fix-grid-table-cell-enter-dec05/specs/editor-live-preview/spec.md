## MODIFIED Requirements

### Requirement: Enter 换行与自动缩进

`Enter` 在可编辑会话中的换行行为 SHALL 按**光标所在的结构上下文**分派，逐条口径如下
（各条的实测依据与来源见 `openspec/changes/archive/2026-09-28-enter-auto-indent/design.md`
§1 / §4；本次回落收窄的边界与对照见 `openspec/changes/fix-list-enter-indent-nov21/proposal.md`）：

- **md 模式的裸 marker 行**（M461，`para\n1. ` 等语法树不接管形态，判定见「有序空 marker 与裸
  marker 行的列表编辑态（分隔空白门控）」requirement）：光标在 marker 之后时，`Enter` 两态分派——**空项**
  （marker 后只有空白）SHALL 删去 marker 与其后空白：该行保留为空行、光标留在删后
  位置（合法 `>` 引用前缀保留；行首缩进随 marker 一并删去——纯空白缩进不是结构）、
  MUST NOT 额外新增行（Obsidian 惯例的退出语义）；
  **有内容** SHALL 插入换行 + 前缀原文 + 下一 marker（有序 = 字面序号 + 1、分隔符
  沿用；无序 = 同标记）。两态 MUST 各为单次事务（一次 Enter = 一次撤销步）。光标在
  marker 之前（行首结构前缀内）时本键 MUST NOT 接管（落回行首 Enter 的默认行为）。
  该分派在树驱动的续行命令之前检查；只读会话 MUST NOT 产生文档变更（含真实列表 / 引用的
  上游续行路径，守卫在命令入口统一生效）。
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
  caret 与文档逐字节不变。与 grid 表块相交的非空选区按 `Enter` / `Shift-Enter` SHALL 只
  消费，文档与选区 MUST 逐字节不变。上述导航 SHALL 与 `editor.auto_indent` 无关；纯选区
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
  代码行同时选中时，各按自己的规则换行，且为一次事务。列表 / 引用续行与裸 marker 行的混合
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

- **WHEN** 在裸 marker 行（如段落下一行的 `1. `，语法树不接管形态；光标在 marker 之后）按 `Enter`
- **THEN** 该行的 marker 与无意义行首缩进被删去、合法 `>` 引用前缀保留、该行保留为空行、光标留在删后位置，文档行数不变（MUST NOT 额外新增行）
- **AND** 退出是单次事务（一次撤销即回到按键前）

#### Scenario: 裸 marker 行有内容 Enter 续行（M461）

- **WHEN** 在带内容但语法树不接管的有序行（如段落下一行的 `2. abc`，非 1 起号不能打断段落）或引用内同形态（`> 2. abc`）行尾按 `Enter`
- **THEN** 插入换行 + 前缀原文 + 下一 marker（有序 = 字面序号 + 1、分隔符沿用；无序 = 同标记），光标落在新 marker 之后
- **AND** 续行是单次事务；光标在 marker 之前（行首结构前缀内）时本键不接管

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

- **WHEN** 在 `alpha\n  + `（裸空项）、`alpha\n  - `（setext 下线）或 `  prose`（行首带空白的段落）
  行尾按 `Enter`
- **THEN** 新行不带任何行首空白：`alpha\n  + ` 的 marker 与缩进一并删去（行变成空行）、
  其余两例在列 0 插入换行；光标落在新行行首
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

- **WHEN** 在 grid cell 内选中跨 cell 的非空选区后按 `Enter` / `Shift-Enter`；在
  `editor.auto_indent = false` 下重复 cell 内 Enter；在只读会话中重复同一按键
- **THEN** 非空选区只消费按键，文档与选区逐字节不变且不新增撤销步；`auto_indent = false`
  仍执行同列下移；只读会话不产生任何文档变更

#### Scenario: 缺字段时的默认与类型边界

- **WHEN** `config.json` 的 `[editor]` 表里没有 `auto_indent`（旧配置原样启动）
- **THEN** 取出厂 `true`（code 模式与 md 的围栏 / 缩进代码块内均自动缩进），不产生任何 config warning
- **AND** `"auto_indent": "yes"` 这类类型不符 SHALL 走既有的整文件回落（全部默认 + warning，与
  `line_wrap` 同路），该边界 SHALL 由单测钉住；本 change MUST NOT 引入逐字段类型容忍

