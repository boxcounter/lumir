# ADR 0009: 选区形状原则——选区必须有可见形状，编辑只作用于形状覆盖的内容

- 状态: accepted
- 日期: 2026-12-09
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Context

- Lumir 的 md 模式是 live preview：源码是一维字节流，渲染结果里有一部分是二维的（grid 表格）。选区在 CodeMirror 里只有一种表示——源码区间 `[anchor, head)`（ADR 0002：单一 CodeMirror 内核）。
- 现行合同按「输入状态」分派编辑语义：折叠光标在 grid cell 里时保护隐藏管道符（editor-live-preview「表格 cell 内的原生键入与单字符删除」、keymap-commands「表格 cell 的删除边界」）；非空选区一律按源码字节精确编辑（editor-live-preview「跨渲染隐藏区的非空选区编辑」，M854 / M855）。两条规则分别正确，但在 cell 边界上相撞：选区一跨 cell，源码精确规则就要求删掉隐藏管道符，表格行随之少一列。
- 2026-12-09 真机现场：`| cx | d |` 里 `⇧→` ×3 后整个编辑区被涂成选中色，键入 `Q` 写成 `| Q d |`。合成 fixture 的 Playwright 复现（chromium + 真机 UA 的 WebKit）：选区层画出 716 × 33,554,428 px 的选中带；chromium 与 Lumir 自己的 `⌃⇧F` 第四步落到同一个零宽位，同样涂满整窗（证据与读数见 change `propose-table-selection-shape-dec09` 的 design.md §1）。
- 这个决定横跨两个 capability 的结构关系：选区的**产生者**分在 keymap-commands（扩选命令、`⇧` 方向键）与 editor-live-preview（指针、双击三击），选区的**消费者**（键入、删除、粘贴、复制、绘制、显露判据）分在两处，此前没有一个两边共同遵守的「选区是什么」的定义。
- 外部参照：ProseMirror 的表格插件把选区分成两类——文本选区与 `CellSelection`（每个被选 cell 一个区间、以 `selectedCell` 节点装饰整格绘制、`visible = false` 关掉文本选区绘制），跨 cell 的 `⇧` 方向键在 cell 边缘升级为 `CellSelection`（[cellselection.ts](https://github.com/ProseMirror/prosemirror-tables/blob/master/src/cellselection.ts)、[input.ts](https://github.com/ProseMirror/prosemirror-tables/blob/master/src/input.ts)，2025-12-24 的 master `eb522f2`，本轮 curl 读过）。Obsidian 1.5.0 引入 Markdown 表格编辑器（「select, copy, and paste」，[v1.5.0 发布说明](https://github.com/obsidianmd/obsidian-help/blob/master/Release%20notes/v1.5.0.md)），1.7.0 的修复项提到「table cell selections」（[v1.7.0 发布说明](https://github.com/obsidianmd/obsidian-help/blob/master/Release%20notes/v1.7.0.md)），其键入 / 删除语义未从一手来源核实。Typora 文档写明表格选区复制为 TSV、粘贴单值填满每个被选格（[Copy and Paste](https://docs.typora.io/guide/copy-and-paste)）；Google Docs API 把「只删表格的开头或结尾」「删单个行或 cell」列为非法删除、「删 cell 内容」合法（[DeleteContentRangeRequest](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request)）；Emacs 有独立的 region-rectangle 与 `clear-rectangle` / `string-rectangle`（[Rectangles](https://www.gnu.org/software/emacs/manual/html_node/emacs/Rectangles.html)）。逐项对照见 change 的 design.md §8。

## Decision

1. **原则**：md 模式下作者选区 SHALL 有一个可见形状；编辑 SHALL 只作用于这个形状覆盖的内容；选中呈现 SHALL 等于这个形状。
2. **形状只有两类，判定是全函数**：线性范围（源码区间，段落 / 列表 / 引用等线性内容，以及两端在同一行、同一格且都落在格内的选区；行首 / 行尾管道之外与容器前缀上的端点先钳进该行首格 / 末格再判，非空选区钳后的线性范围随即归一进编辑器选区——指针拖拽与 IME 组合期间除外，事后以单独的只改选区事务补做，撤销 / 重做后若出现未归一选区同样补做；同事务归一不改原事务的历史与滚动标志；归一幂等）与 cell 矩形（两端在同一张 grid 表内的其余一切情形，可为 1×1）。跨表格边界的选区是二者的组合（表外线性 + 表内整行）；完整包住整张表的选区（`from ≤ table.from` 且 `to ≥ table.to`，先于端点归属判定）是线性范围。
3. **单一来源、只读源码结构**：形状由一个纯函数从 `EditorState`（选区 + 文档 + 语法树经表格模型）派生，不另存第二份选区模型，不读 DOM / AX 形状。产生者（键盘、指针）与消费者（编辑入口、剪贴板、绘制、显露、测试断言）共用这一函数。
4. **编辑语义按形状分派，不按输入状态分派**：线性范围沿用源码精确编辑（M854 / M855 的合同不变）；cell 矩形只改被覆盖 cell 的内容区间，既有的管道符、对齐空白与分隔行不动；新增字节只有两种：向短行补出的空列写值时追加缺失的 cell，以及首尾无竖线的行被清空首格 / 末格时给该行补竖线（后者是 ADR 0003 §3 之下的显式例外，Alex 2026-12-10 裁决「全按推荐」）。编辑结果在 dispatch 前用与渲染同一份解析器做结构后置校验，表格的行数、列数与未覆盖格的位置不变才写入，否则整次拒绝。矩形形状下的写入有两道闸：DOM 入口拒绝未接管的原生输入；事务层拒收用户直接输入（键入 / 删除 / 粘贴 / 拖放 / 剪切）中改动区间与所涉表相交、又不带矩形编辑标记的写入（照只读会话「DOM 入口 + 事务层兜底」的先例；表外写入照常落地；应用自己发起的改写与程序化写入不经此闸，豁免按 annotation 点名：`appRewrite`、`trustedLoad`、`backupRestore`，撤销 / 重做以 `filter: false` 天然绕过），因为矩形对应的源码区间跨着隐藏管道符，任何未接管的路径都会按这段区间执行。
5. **绘制按形状**：线性部分逐字符着色，矩形部分整格着色；任何形状的选中呈现都不得越出被覆盖字符 / cell 的盒子并集。
6. **线性内容零改判**：选区两端都不在 grid 表格里、也没有只包住半张表时，编辑结果与本 ADR 之前逐字节相同；绘制在不含表格的范围上逐字符相同，被完整包住的表改为整格着色；`⇧` 方向键只在 head 所在行是 grid 表格行时由 Lumir 接管（四条新命令走命令级命中条件），表格外与进入表格的那一步交回原生。
7. **「部件无关」的准确含义**：同一份源码与同一选区，无论 replace 装饰是否在场、DOM 如何呈现，编辑结果逐字节相同；它不等于「表格与段落给出同一结果」——源码结构不同，形状不同，结果按形状不同。独立对照模型按同一形状口径自行算期望，不与生产判定同源。
8. **编辑意图原则**（Alex 2026-12-10「我选择 A」，同日收回「告知用户」一条）：用户的意图能从他**看到的东西**里明确看出来时，编辑 SHALL 准确执行这个意图（例：在格子里键入 `|` 写成 `\|`；清空首尾无竖线行的首格 / 末格时给该行补竖线，见第 4 条）；意图看不出来时 MUST NOT 猜，SHALL 按用户的字面操作执行（例：折叠光标停在行尾管道之外键入，字照写在管道之后，表格因此降级）；两种情况都 MUST NOT 为编辑结果另加提示（提示会干扰用户）。唯一例外是操作**根本没有执行**的情形：粘贴的格子块比选中范围大、无处可放时整次拒绝，并用一句话说明两边各是几行几列（Alex「采纳你推荐的 A」），否则用户会以为软件失灵。用户没碰的内容 MUST NOT 改动（ADR 0003 第 3 条）。
9. **扩展口**：将来新增的二维渲染结构以「提供同形的源码结构模型（行、格、内容区间）」进入本原则，不在编辑入口按部件类型加分支。
10. **备择方案（已考虑并排除）**：① 保留源码精确规则、只修绘制——用户看见两个格子、删掉的是一根看不见的管道符，「形状 ≠ 效果」的根因不变；② 把跨 cell 选区钳回 anchor 所在 cell——安全但无法选中多格，复制 / 清空多格的需求被堵死；③ 用 CodeMirror 多区间选区表示矩形——`replaceSelection` 会把键入文本插进每一个区间（CodeMirror 6.7.6 `EditorState.replaceSelection` 的文档：「replaces every selection range」），与「只进一格」冲突，且要全局打开多光标。

## Consequences

### 正面

- cell 边界上的规则冲突消失：管道符只能被结构性操作改动，任何选区编辑都改不到它。
- 绘制与编辑同源：用户看见的高亮就是会被改动的内容；整窗涂色这一类缺陷在合同层被几何不变量禁止，并由属性测试钉住。
- 线性内容的既有合同与测试原样保留，迁移面只在表格。

### 代价与风险

- 表格成为一类单独的形状，选区的每个消费者都要按形状处理（编辑入口、剪贴板、绘制、显露判据、Enter、Emacs 删除命令）；漏接一个消费者，它就会试图按跨管道符的源码区间执行；兜底是事务层拒收（用户直接输入的写入碰到所涉表、又不带矩形编辑标记时不落地，并按 Decision 8 说一句「没执行」；应用自己发起的改写与程序化写入不经此闸，只改表外的写入不受影响），DOM 入口的 default-deny 只能拦浏览器原生 inputType、拦不住 CodeMirror 自己 dispatch 的拖放 / 剪切 / 粘贴路径，两层缺一不可，再加矩阵测试第 ⑦ 族逐格覆盖。
- 首尾无竖线的 GFM 表在清空首格后会错列或整表失效（合成探针 36 个样本中 20 个），结构后置校验与补竖线是必需的；补竖线与 ADR 0003 §3 的铁律有张力，已由 Alex 2026-12-10 裁决「全按推荐」成为显式例外。
- IME 在矩形上开始组合时需要先收拢再交回输入法，WKWebView 上的可行性未验证；拒绝组合的退路同样未验证，低风险备选是只把选区收到左上格（其余格不清空，与键入结果不一致）。实施前三条路径一起做探针。
- 既有两条表格场景（M854 / M855 的源码精确期望）与真机场景 266 的 W2 期望要改写——它们写的正是本 ADR 要推翻的行为。

## Revisit 条件

- 引入新的二维渲染结构（如可编辑的属性表格、看板）而它的源码结构无法表达为「行、格、内容区间」时。
- CodeMirror 的选区层原生支持非线性形状，或 Lumir 改用别的编辑内核时。
- Alex 在 dogfood 中裁定矩形选区的手感不可接受、需要换回「钳在单 cell」或其他形态时。
