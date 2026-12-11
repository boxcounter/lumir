# Design: 表格选区按形状编辑

> 本文是 change `propose-table-selection-shape-dec09` 的设计说明，配套 [proposal.md](proposal.md)、[tasks.md](tasks.md)、
> 两份 spec delta 与 [ADR 0009](../../../docs/adr/0009-selection-shape-principle.md)。行号指本文写作时的 living spec
> （`openspec/specs/**`，基线 `1097adc6`）与本 change 的 delta（`specs/**`）。外部资料只引用本轮实际用 curl 读过的原文；
> 没读到原文的写「未验证」。

## 1. 现场与复现读数

Alex 的现场（2026-12-09，安装版，真实键盘）：表格行 `| cx | d |`，光标在 `c` 前按三次 `⇧→`，整个编辑区被涂成选中色；
再键入 `Q`，文件里写成 `| Q d |`，一根隐藏管道符被删，这一行少了一列。

合成 fixture 的 Playwright 复现（基线 `1097adc6` 的构建，chromium 与真机同款 UA 的 WebKit；fixture 行为
`| cx | d | 甲 |`，起点是 `c` 之前的位置 67）。证据目录：`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/propose-table-selection-shape-dec09/`（`probe.spec.ts`、`trace-*.json`、`before-*.json/png`）。

| 引擎 | 按键 | 每步 head（1→6） | 第一次越过管道符的那一步 | 该步选中带最大高度 | 按三次后键入 `Q` 的该行 |
|---|---|---|---|---|---|
| chromium | `⇧→` | 68 69 70 71 72 73 | 第 4 步，选区 `cx \|` | 33,554,428 px | `\| Q\| d \| 甲 \|` |
| chromium | `⌃⇧F` | 68 69 70 71 72 73 | 第 4 步 | 33,554,428 px | `\| Q\| d \| 甲 \|` |
| WebKit（真机 UA） | `⇧→` | 68 69 71 72 73 74 | 第 3 步，选区 `cx \|` | 33,554,428 px（716 px 宽） | `\| Q d \| 甲 \|` |
| WebKit（真机 UA） | `⌃⇧F` | 68 69 70 71 72 73 | 第 4 步 | 33,554,428 px | `\| Q\| d \| 甲 \|` |

读法：

- 整窗涂色只在选区越过隐藏管道符的那一步出现，越过之后（第 5、6 步）带高回到 16 px。chromium 第 3 步 head = 70（管道符左侧位）时
  `coordsAtPos(70)` 是全零矩形（`before-chromium-*.json` 的 `coords`）。WebKit 原生 `⇧→` 在第 3 步一次跳过两位（69 → 71），
  所以 Alex 在第 3 次就看到了涂色，chromium 要到第 4 次。
- Lumir 自己的 `⌃⇧F` 在两个引擎上都会走到同一位置。缺陷不在某个引擎，也不只在原生 `⇧→`。
- 键入结果的差别来自选区停在哪：停在管道符左侧（`cx `，同一 cell 内）时按源码精确替换得 `| Q| d |`（结构无损，只吃了一个对齐空格）；
  停在管道符右侧（`cx |`，跨 cell）时按源码精确替换得 `| Q d |`（管道符被删，少一列）——后者正是现行合同
  「跨渲染隐藏区的非空选区编辑」的期望值（living `openspec/specs/editor-live-preview/spec.md:1973` 的场景要求 `| Qd |`）。
- 从段落按 `⇧↓` 选进表格（`trace-*-outside-inside.json`）：两个引擎都没有整窗涂色（最大带高 38–39 px），选区是
  `用来对照段落里的选区。\n\n| 名称 | 数量 `。这类选区今天按源码精确编辑；本轮没有实测键入结果，按合同推算键入会删掉表头行的
  首管道与前两格，表头 cell 数随之少于分隔行，整张表不再被识别（推断，未实测）。
- `after-mock-1-cell-rectangle.png` 是提案效果的示意（只改 CSS 与 class，不是实现）：两格整格着色，段落、列表、引用不着色。

根因是三条合同互相打架，不是某处实现写错（逐条引用见 proposal.md「Why」）：折叠光标在 cell 里时保护管道符；非空选区一律按源码
字节编辑，它的两条表格场景明文要求删管道符；选中呈现按文本行测量，grid 表格行是二维的。

## 2. Alex 的两个问题

### 2.1 这个原则是统一，还是又多了一套碎片规则

判据不复用提案自己的说法，而是从「规则集合是否良构」独立检验：任何一个（选区 × 动作）输入，是否恰好落进一条规则。

- **今天**：cell 边界上的输入同时落进两条规则且答案相反。光标在 `d` 前按 Backspace，按「表格 cell 内的原生键入与单字符删除」
  不许删管道符；先 `⇧←` 选中这根管道符再按 Backspace，按「跨渲染隐藏区的非空选区编辑」必须删。两条规则都是「对的」，
  但它们的作用域在 cell 边界重叠。选中呈现那一条又默认选区是一维的，与两者都不对齐。
- **改后**：一个纯函数把所有选区分成两类形状（线性范围、cell 矩形）及二者的组合，分类是全的（每个选区都有形状）也是互斥的
  （没有选区同时属于两类）。每个动作对每类形状恰有一条规则；跨 cell 的选区不再归源码精确规则管，重叠消失。
- **代价如实写**：表格确实成为一类单独的形状，选区的每个消费者（编辑入口、剪贴板、绘制、显露、Enter、Emacs 删除命令、
  将来新增的命令）都要先问形状。漏接一个，它就会按跨管道符的源码区间执行。防线有三层：DOM 入口拒绝未接管的原生输入；
  事务层的 `transactionFilter` 拒收会碰到所涉表、又不带矩形编辑标记的写入（兜住 CodeMirror 内部的拖放、剪切、粘贴路径与 Lumir 自己的命令，
  照只读会话「DOM 入口拒收 + 事务层兜底」的先例）；迁移矩阵新增第 ⑦ 高风险族逐个展开。r1 评审指出只有 DOM 入口一层时
  拦不住 CodeMirror 自己 dispatch 的 `move.drop`，第二层因此是必需的。
- **反证检验**：更「统一」的方案是全文一条源码精确规则，删掉 cell 保护。它只有一条规则，但用户看见的格子与被改动的字节
  永远对不上，cell 保护当初就是为此加的（M842 现场）。二分是让「看见什么、改什么」成立所需的最小拆分。
- **外部印证**：本轮读到的三个独立实现都做了同一种二分——prosemirror-tables 的 `TextSelection` / `CellSelection`，
  Emacs 的 region / region-rectangle，Google Docs 文档模型里「cell 内容可删、cell 本身不可删」（§8）。

结论：统一。统一的是「规则的来源」与「规则之间没有重叠」，不是「所有内容一种编辑语义」。

### 2.2 会不会破坏段落、列表、引用

不会，边界如下。

- **不变（编辑逐字节）**：选区两端都不在 grid 表格里、也没有只包住半张表时，形状恒为线性范围，编辑走现行源码精确口径。
  选中呈现在不含表格的范围上走现行逐字符口径；被完整包住的表改为整格着色（绘制变了，编辑字节没变）。delta 新增场景
  「线性内容的选区编辑不随形状原则改变」与属性测试 P6（§6）钉住这一条。
- **不变（键位）**：`⇧` 方向键只在 head 所在行是 grid 表格行时由 Lumir 接管，表格外不消费（delta 场景「表格外的 ⇧ 方向键仍走原生」）。
  `⌃⇧F` 等既有扩选命令在表格外的落点逐值不变。
- **不变（整表）**：选区把整张表完整包进来时仍是线性范围，删除照旧删掉整张表的源码。
- **会变的只有这几处**，都与表格相交：
  - 从段落 / 列表 / 引用选进表格（只包住半张表）：表里被选到的行整行清空、表格保留（裁决点 3）；线性部分照旧按源码删，
    但不会吃掉段落与表格之间的空行。
  - 引用 / 列表里的表：与顶层表同一口径，`>` 与项缩进逐字节保留。
  - 在 cell 里粘贴多行文字：换行写成空格（今天的合同没有规定这一条）；在 cell 里键入 `|` 自动写成 `\|`（裁决点 8）。
  - 首尾没有管道符的表上清空首格或整行：受影响的那一行补一根竖线（裁决点 10）。
- **整表删除仍会发生**：选区把整张表完整包进来（含 `⌘A`）时按 Delete，整张表的源码随选区删除，和今天一样。

## 3. 审计表：每条被触及的 requirement 与 scenario

去向的取值：**新增**；**替换**（期望值被推翻，旧期望删去）；**改写**（措辞或适用范围收窄，原期望仍成立）；**并入**（同一结果改由另一条承载）；
**不变**（整块复制、逐字相同）。L 列是 living 行号，D 列是 delta 行号。`ELP` = `openspec/specs/editor-live-preview/spec.md`，
`KC` = `openspec/specs/keymap-commands/spec.md`；delta 文件同名放在本 change 的 `specs/` 下。

### 3.1 editor-live-preview

| requirement / scenario | L | D | 去向 | 说明 |
|---|---|---|---|---|
| **选区形状：线性范围与 cell 矩形**（新增 requirement） | — | 11 | 新增 | 形状定义（cell 内线性的全函数判据）、完整包住、跨边界组合、部件无关、性能、绘制合同（含被包住的表）、键盘与指针、容器链、只读 |
| ↳ 同一 cell 内的选区是线性范围 | — | 32 | 新增 | |
| ↳ 越过 cell 内容边缘即成为 cell 矩形（2026-12-09 现场） | — | 38 | 新增 | Alex 现场的合同化：`\| Q \|  \| 甲 \|`，MUST NOT `\| Q d \| 甲 \|` |
| ↳ 选中呈现恒不超出形状（属性判据） | — | 45 | 新增 | §6 的 P1–P4，含反向必红 |
| ↳ 从段落选进表格吸附整行 | — | 50 | 新增 | 裁决点 3 |
| ↳ 完整包住整张表的选区是线性范围（含 `⌘A`） | — | 56 | 新增 | 包住按区间判定；被包住的表整格着色 |
| ↳ 表格行边缘与容器前缀上的端点钳进 cell，分隔行上的端点成为矩形 | — | 62 | 新增 | r1 P1-2、r1-delta D-P3-1、r1-delta2：按行取表后先钳后判，钳后线性归一进 `state.selection`；线性区间不含结构字节的属性判据；`⌘⇧→`、顶层缩进、拖拽松开后归一与「剪切 / 拖动 / IME / ⌃D 后管道符逐字节保留」 |
| ↳ 容器里的表同一口径 | — | 70 | 新增 | |
| ↳ 只读会话可选可复制、不可改 | — | 76 | 新增 | |
| **cell 矩形选区上的编辑**（新增 requirement） | — | 82 | 新增 | 键入 / 删除 / Enter / 粘贴 / 复制剪切 / IME / DOM 入口拒绝 / 拖放 / 事务层兜底 / 撤销；结构后置校验与补竖线；短行补列；空 cell 落点 |
| ↳ 键入进左上格、其余格清空 | — | 100 | 新增 | 裁决点 1 |
| ↳ Delete 清空内容、保留结构 | — | 107 | 新增 | 裁决点 6 |
| ↳ 粘贴一段文字与粘贴格子块 | — | 113 | 新增 | 裁决点 2、5 |
| ↳ 向短行补出的空列写入 | — | 120 | 新增 | |
| ↳ 无首尾管道符的表上清空首格 | — | 127 | 新增 | r1 P1-1，裁决点 10 |
| ↳ 绕过 DOM 入口的写入被事务层拦下 | — | 134 | 新增 | r1 P1-3 |
| ↳ 复制得到 TSV 与同形 HTML 表格 | — | 141 | 新增 | 裁决点 4 |
| ↳ 从段落选进表格后键入 | — | 147 | 新增 | 裁决点 3 |
| ↳ 矩形上开始 IME 组合 | — | 153 | 新增 | 实现前先过探针 1.1；退路见 §12 |
| ↳ 未列出的原生输入被拒绝 | — | 159 | 新增 | DOM 入口 |
| **live preview 装饰层**（正文第 1 段） | 11 | 169 | 改写 | 「选区触及」按形状判；矩形覆盖的 cell 不显露 cell 内源码 |
| live preview 装饰层（「作者选区可见范围 MUST 等于编辑器选区范围」段） | 28 | 186 | 改写 | 「选区覆盖的范围」= 形状覆盖的范围；线性部分逐字符（表格行除外）、矩形 / 吸附 / 被包住的表整格；几何包含判据 |
| live preview 装饰层：其余 8 段（判定单位两级、M259、M539 等） | 13–26 | — | 不变 | |
| ↳ 标记符隐藏 / 大文件视口增量 / 光标触及即显露源码 / 同一行内只显露被触及的强调范围 / 强调范围的端点相接同样显露 / callout 的行级显露 / 按压期间的落点判定不跨布局 / 点击末字之后落在隐藏尾标之后 / 选区可见范围等于编辑器选区范围 | 30 / 35 / 40 / 45 / 50 / 55 / 60 / 65 / 70 | 188–232 | 不变 | 9 条逐字相同 |
| ↳ 跨 cell 选区按整格绘制、不铺满整窗 | — | 233 | 新增 | |
| **Enter 换行与自动缩进**（grid 条第 8–9 行「与 grid 表块相交的非空选区…只消费」） | 1128–1129 | 286–288 | 改写 | 行为不变：非空选区（含矩形与跨边界）只消费，补「形状与整格高亮不变」 |
| Enter 换行与自动缩进：其余正文 | 1082–1166 | — | 不变 | |
| ↳ 15 条场景（裸 marker 行空项 / 有内容、code 模式、语言无缩进规则、围栏、列表引用续行、重排、空列表项、段落平换行、段首 marker、行首空白归一、关闭自动缩进、grid 同列下移、grid 边界与降级表、缺字段默认） | 1168–1260、1275 | 327–425、435 | 不变 | |
| ↳ grid 表格选区、配置与只读边界 | 1268 | 427 | 改写 | WHEN 补「从段落选进表格」；THEN 补「整格高亮保持」 |
| **指针选区的语法包裹外扩**（「三击…空操作」段） | 1782–1787 | 471–478 | 改写 | cell 内三击只选该 cell 内容（裁决点 7）；跨 cell 指针选区不进外扩 |
| 指针选区的语法包裹外扩：其余正文 | 1756–1780 | — | 不变 | |
| ↳ 拖选整个标题 / 拖选粗体斜体删除线 / 嵌套外扩 / 部分覆盖 / 拖拽中不外扩 / 封闭集合之外 / wikilink 两次手势 / widget 首次 drag / 键盘与程序化不外扩 | 1789–1817、1830–1848 | 480–512、523–546 | 不变 | 9 条 |
| ↳ 双击与三击的口径 | 1824 | 515 | 改写 | 原 THEN 保留，补一条 AND：cell 内三击选 cell 内容 |
| **跨渲染隐藏区的非空选区编辑**（第 1 段） | 1953 | 550–552 | 改写 | 新增首段把本条限定为线性形状；原正文保留在「线性形状下」之后，措辞改为「按（归一后的）线性选区」（端点在表格行边缘时 `state.selection` 已归一为钳后区间，r1-delta D-P3-1 与 r1-delta2 D2-P1-1） |
| 跨渲染隐藏区的非空选区编辑（接管判据段） | 1955 | 554 | 改写 | 部件无关条款改写，见 §7 |
| 跨渲染隐藏区的非空选区编辑（撤销段） | 1957 | — | 不变 | |
| ↳ 表格跨行选区删除 | 1959 | 558 | 替换 | 旧期望 `\| \|\n`（删管道符）→ 新期望四格清空、结构保留；结果并入「cell 矩形选区上的编辑」 |
| ↳ 混合列表与 marker 内部端点 | 1966 | 565 | 不变 | 线性内容零改判的锚点 |
| ↳ 表格跨 cell 选区键入替换（M855 finding） | 1973 | 572 | 替换 | 旧期望 `\| Qd \|`（少一列）→ 新期望 `\| Q \|  \|`；保留「不得吃掉对齐空白」的旧负向判据 |
| ↳ 普通选区、只读与 IME 不受影响 | 1980 | 579 | 不变 | |
| ↳ 线性内容的选区编辑不随形状原则改变 | — | 585 | 新增 | 回答 Alex 的第二个问题；只覆盖「不含表、也不包住表」的输入，包住整表的情形见 D56 |
| **表格 cell 内的原生键入与单字符删除**（正文第 1、2 段） | 1988、1990 | — | 不变 | 折叠光标的 cell 保护原样保留 |
| 表格 cell 内的原生键入与单字符删除（撤销段末句「非空选区归…」） | 1992 | 597 | 改写 | 归属改指线性规则与矩形规则两条 |
| ↳ （新段）管道符转义 | — | 599 | 新增 | 裁决点 8；「已转义」按结果源码判 |
| ↳ （新段）cell 内粘贴 | — | 601 | 新增 | 一个格的值压平换行；格子块从本 cell 起整格覆盖；超出拒绝 |
| ↳ 数据 cell 内容尾缘键入 / 首缘 Backspace / 尾缘 Delete / 表头与数据同合同 / 保存与撤销 | 1994–2022 | 603–636 | 不变 | 5 条，真机场景 265 的合同 |
| ↳ 无首尾竖线表内折叠光标逐字删除首格（结构后置校验与逐行补竖线） | — | 652 | 新增 | Alex「修。」；Backspace / Delete / ⌃H / ⌃D 路径并入 6.1c 校验与逐行补竖线 |
| ↳ cell 内粘贴多行文字与格子块 | — | 645 | 新增 | |
| ↳ cell 内键入管道符被转义 | — | 651 | 新增 | |
| **编辑状态迁移矩阵与独立对照模型**（选区维） | 2231 | 664 | 改写 | 选区维加 cell 矩形与跨边界选区 |
| 迁移矩阵（不变量 2「选区」） | 2238 | 671 | 改写 | 加「形状与覆盖 cell 集合」 |
| 迁移矩阵（高风险族） | 2252 | 685–686 | 改写 | 加第 ⑦ 族（含拖放与不带 annotation 的直接 dispatch、无首尾管道的表） |
| 迁移矩阵（接管判据段） | 2257–2259 | 691–696 | 改写 | 部件无关条款改写；模型自带最小表格切分、不 import 生产判定，见 §7 |
| 迁移矩阵：其余正文 | 2227–2250 | — | 不变 | |
| ↳ 只读会话空转 / 组合中的删除 / 组合结算窗口 / 矩阵规模机器可判 | 2261、2272、2286、2292 | 699、710、725、731 | 不变 | |
| ↳ 非空选区跨渲染隐藏区 | 2279 | 717 | 改写 | THEN 分线性与矩形两种期望 |

### 3.2 keymap-commands

| requirement / scenario | L | D | 去向 | 说明 |
|---|---|---|---|---|
| **编辑器光标命令的硬化底座**（行首行尾段） | 136 | 19 | 改写 | 末尾追加：cell 是编辑原子的口径同样约束扩选；矩形上普通移动键先折叠到 head 格的可停靠位 |
| ↳ 既有 6 键行为不变 / ⌃A 落点在隐藏内容邻接位 | 138、143 | 21、26 | 不变 | |
| **Emacs 编辑键**（命令语义段） | 236 | 39 | 改写 | `⌃D/⌃H/⌥D/⌥⌫` 有选区时按形状；`⌃G` 折叠矩形 |
| ↳ 字符删除与转置 / 词删除 / 转置 / 翻屏与 recenter / 只读模式下的编辑键 | 238–258 | 41–61 | 不变 | |
| **kill 与 yank（单槽）** | 265 | 68 | 改写 | `⌃Y` 在矩形上按粘贴口径（槽内容按 TSV 解析） |
| ↳ 3 条场景 | 267–277 | 70–80 | 不变 | |
| **表格 cell 的删除边界** | 284–286 | 87–89 | 不变 | 折叠光标的钳制原样 |
| ↳ （新段）cell 矩形上的删除命令 | — | 91 | 新增 | 五个删除命令与 Backspace 同一结果（并入矩形编辑规则）；`⌃T` 不动 |
| ↳ cell 内 kill 到 cell 尾 / cell 边界不删管道符 | 288、293 | 93、98 | 不变 | |
| ↳ cell 矩形上的删除命令只清空内容 | — | 103 | 新增 | |
| **shift-extend 扩选**（表格行例外段） | 304 | 114 | 改写 | 两端分属不同 cell 即为矩形 |
| shift-extend 扩选（「选区呈现 SHALL 只由 drawSelection() 绘制」段） | 306 | 116 | 改写 | 限定为线性形状；矩形按形状绘制合同 |
| ↳ （新段）grid 表格里的水平扩选 | — | 120 | 新增 | 内容边缘一步越过管道符；矩形态每步一格；词扩选同一越界规则 |
| ↳ （新段）`⇧` 方向键进统一键位表 | — | 122 | 新增 | 四条新命令 `editor.table-extend-*`，命令级命中条件，作用域写死为 `editor`（不进 composer 文本面），见 §5.1 |
| shift-extend 扩选：其余 5 段 | 300、302、308、310、312 | — | 不变 | |
| ↳ 各方向扩选端点 / 竖向按逻辑行 / 行边界起点 / 软折行中间行 / 末行折行 / 行中起点 / 跨块级 widget / band 逐字符等于 state / TAB 端到端 / 普通移动与 composer | 314–339、349–364 | 128–153、163–178 | 不变 | 10 条 |
| ↳ 扩选跨表格行 | 344 | 158 | 改写 | THEN 补形状（一列两行的矩形） |
| ↳ cell 内容边缘的下一次扩选升级为 cell 矩形 | — | 183 | 新增 | |
| ↳ 表格外的 ⇧ 方向键仍走原生 | — | 189 | 新增 | 含「进入表格那一步也走原生」 |

### 3.3 核对过、不改的相邻合同

| 位置 | 为什么不改 |
|---|---|
| ELP「GFM 短行表格尾部补空列与多列整块降级」L118 | 形状把补出的空列当作列；向补列写入时追加 cell，追加后 cell 数不超过表头，不触发多列降级 |
| ELP「表格放大全屏查看」L976、「全屏遮罩内的文本可选中可复制」L1695 | 遮罩是只读快照上的原生选区（Non-goal） |
| ELP「块级复制触发钮」L1311、「块级复制的内容与反馈」L1361；KC「块级复制命令」L982 | 块级复制整张表源码，与选区无关（Non-goal） |
| ELP「光标可见位置与替换块指针入口」L1552 | 管折叠光标几何；矩形形状不画独立光标 |
| ELP「跨 replace 装饰的跨行删除」L1922、「折叠光标的字素步长前删」L2056 | 只管折叠光标 |
| ELP「IME 组合范围与作者选区分离」L2599 | 矩形在组合**开始前**收拢，组合期内部范围照旧不当作者选区；该条「MUST NOT 仅为视觉目的强制折叠」不受影响（收拢是编辑语义，不是视觉修补） |
| KC「统一键位分发表」L8 | 四条新命令各有绑定，满足「每条命令有绑定或在默认不绑键清单」 |
| KC「表格 cell 内的行尾落点与「可停靠」判据」L148 | 线性形状下 head 落点沿用本条的可停靠判据 |
| KC「撤销与重做」L183 | 撤销恢复 `state.selection`，形状由同一函数重新派生，不需要额外存形状 |
| KC「⌘A 归文本面」L672 | `⌘A` 恒为线性（完整包住规则保证文档以表格开头 / 结尾时也成立） |
| KC「列表行缩进键与有序编号重排」L1587 | TAB 行集本来就不写表格行；矩形上 TAB 不改文档 |
| harness「摘录失锚降级」`openspec/specs/harness/spec.md:1073` | 摘录原文仍取选区源码切片（Non-goal）；已知缺口：列矩形的源码切片会带上矩形外的格，见 §12 |
| url-paste「粘贴 URL 取标题的接管边界」`openspec/specs/url-paste/spec.md:79` | 只接管空选区；非空选区本来交给 CodeMirror 默认，矩形形状上默认的 `pasteURLAsLink` 被本 change 的粘贴口径先行接管 |
| clipboard-image-paste「非图片剪贴板降级」`openspec/specs/clipboard-image-paste/spec.md:137` | 严格空操作口径被引用；矩形上的图片粘贴由本 change 拒绝 |
| content-width「Markdown 不折行时的阅读栏可见窗口」`openspec/specs/content-width/spec.md:150`（第 3 段「caret、选区…同一公开 CM 扩展路径…揭示」） | 条款不改；实现约束：矩形的揭示改取 head 格的盒子，但仍走同一条公开 CM 揭示路径（`scrollIntoView` 传 head 格内容区间），不另写横向揭示（tasks 3.4） |
| harness「摘录引用卡片」`openspec/specs/harness/spec.md:1059`（浮动钮「就近取选区末端（光标侧）附近」） | 条款不改；实现约束：矩形与组合形状上「选区末端」取 head 格的盒子，不取 head 位置的坐标（零宽位会退化）（tasks 3.4） |
| `docs/specs/table-reading.md:78` | 那是历史 change 的范围声明（「专用可视 cell 编辑…不在本 change」），不是不变量；本 change 不改 cell 呈现与结构命令 |

## 4. 形状函数

新模块与 `src/cell-geometry.ts` 同层（strip-only 语法，单测层可直接加载），复用 `verifiedGridTables` / `cellClamp` /
`cellContentRange`，不读 DOM。输出三种之一：

```text
linear { from, to }                                   // 含空选区
rect   { table, rowTop, rowBottom, colLeft, colRight, anchorCell, headCell }
combo  { linear: [{from,to}], rowBlocks: [{table, rowTop, rowBottom}] }   // 吸附行取全部列
```

判定顺序（只看两端所在行的表，不扫全文档，ADR 0002 §6）：

1. 空选区 → linear。`allowMultipleSelections` 保持关闭，只看 `selection.main`。
2. 取两端所在**行**上的矩形且未降级 grid 表（与 grid Enter 同一份行相交规则 `gridTableOnLine`，引用前缀、列表缩进与顶层前导缩进都不漏）。
3. **完整包住先判**：`from ≤ T.from && to ≥ T.to` 的表从「端点所在的表」里剔除。`⌘A` 在文档以表格开头时起点 0 恰是
   `T.from`，先判包住才不会被 `cellClamp` 归进首 cell。
4. 两端在同一张表（表按行取，见第 2 步）：**先钳**——该行 `row.from` 之前的一切位置（容器前缀 `> `、项缩进、顶层 0–3 个空格的前导缩进、
   行首管道左侧）钳到该行首格的内容起点，行尾管道之外（`row.to` 一侧，含行尾空白）的位置钳到末格的内容末端；钳后的线性范围随即
   归一进 `state.selection`（§5.1 末）。**再判**——钳后两端在同一行、同一 slot、
   且两端的 `cellClamp(...).inside` 都为真 → linear，区间取钳后的区间；其余（分隔行上的端点、不同 slot、不同行）一律 rect（可为 1×1）。
   这条判据是全的，也不会再出现「同一 slot 却跨着管道符或分隔行」的线性区间（r1 P1-2 的四个反例：前两个与第四个钳后成为不含结构字节的
   线性区间，第三个成为 1×1 rect）。为什么钳而不是判成 1×1，见 §5.1 末的取舍。
   端点归属在 `cellClamp` 之外补两类：`row.from` 之前的位置按上面的钳规则进入该行首格（`cellClamp` 按点查表，`src/cell-geometry.ts:53-54`，
   对这些位置给 null——r1-delta2 评审用仓内 lezer 实测：顶层前导缩进与引用前缀一样在 `Table` / `TableRow` 节点之外，所以形状函数必须按行取表，
   复用 `gridTableOnLine` 的行相交规则，`src/cell-geometry.ts:82-86`）；
   分隔行上的端点只参与行归属（归表头行），列取另一端的列，两端都在分隔行上时取表头行全部列——表格模型的 `rows` 只收
   `TableHeader` / `TableRow`，分隔行没有列切分（`src/preview/table.ts:110-114`）。草稿写的「容器前缀是唯一补的一处」不准确，已改。
5. 其余情形（一端在表内、或两端在两张表内）→ combo。吸附行：从端点所在行到朝向另一端的表格边缘。线性部分的边界收进相邻
   非空行：从上方选入时止于表格前最后一个非空行的行尾，从下方选入时起于表格后第一个非空行的行首；表格前后的空行与引用里的
   `>` 空行不进线性部分。表外端点本身就在这段空行上时线性部分为空，形状只剩吸附行。
6. 被完整包住的表记进 linear 的 `enclosedTables`，只供绘制整格着色（P2-1），编辑仍按线性源码精确执行。

**编辑的两道后置防线**（r1 P1-1、P1-3）：

- **结构后置校验**：矩形编辑模块在 dispatch 之前，用与渲染同一份 lezer GFM 解析器重新解析结果源码里该表所在的块，逐格比对行数、
  列数与未覆盖 cell 的行列位置。合成探针（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/propose-table-selection-shape-dec09/structure-probe.ts`，
  读数 `structure-probe-out.json`）：6 种表形态（首尾管道、无首尾管道、紧贴、无首尾且紧贴、引用里无首尾、列表里无首尾）× 6 种清空方式
  （数据行首格 / 末格 / 整行、表头首格 / 整行、全部）= 36 个样本，直接清空内容区间时 20 个失效（全部是无行首管道的形态：数据错列、
  整行变 0 格而降级、表头失效后整张表变成段落）；按裁决点 10 推荐项给受影响的行补首 / 尾竖线后 36 个全部通过。补后仍不通过则整次拒绝。本校验同时覆盖折叠光标的单字符删除路径（Backspace / Delete / ⌃H / ⌃D）：无首尾竖线表里折叠光标逐字删空首格 / 末格会同样错列或整表降级（存量缺陷，Alex 2026-12-10 裁决「修。」，并入本 change），这些路径在 dispatch 前过同一校验与同一逐行补竖线。
- **事务层兜底**：`EditorState.transactionFilter` 在起点形状含矩形或组合时，拒收**改动区间与所涉表相交**、且不带矩形编辑 annotation 的事务
  （所涉表 = 矩形所在的表与组合里被吸附行的表；判据取第一张的 `from` 到最后一张的 `to`）。与表格无关的写入照常落地、不给说明——
  r1-delta 评审逐条核过的反例是「粘贴 URL 后异步返回的标题升级」（`src/editor.ts:2614-2621` 一条不带 annotation、只改那段 URL 的事务），
  如果按「一切写入」拒收，用户在等待期间进表格选几格，URL 就不升级还弹一条无关说明。豁免按判据点名：`trustedLoad`（打开与外部重载，
  `src/editor.ts:2042`）；新增的 `backupRestore`（崩溃备份恢复，`src/save-controller.ts:1124` 今天以一条不带 annotation 的整篇替换写入，
  随后无条件提示「已恢复」，不加标记会被拦下而提示照弹）；撤销 / 重做由 `@codemirror/commands` 以 `filter: false` dispatch
  （`node_modules/@codemirror/commands/dist/index.js:553`），天然不经过本闸，不另写豁免。
- **已知竞态**：图片粘贴是「先落盘、后按当时选区插入」（`src/editor.ts:2556-2563`）。落盘与插入之间用户建了矩形时，插入会被本闸拦下
  （结果是对的，不删管道符），但图片文件已经写盘，与「矩形上的图片粘贴不落盘」只在这个竞态上不一致；实现期在插入被拒时给出说明，文件留作附件。

**为什么形状不存进 state**：形状是 `selection + doc + tree` 的纯函数，撤销 / 重做恢复选区就等于恢复形状；另存一份会出现
「选区和形状不一致」这一类新缺陷（REVIEW.md「同一语义两处真源」条）。prosemirror-tables 需要 `CellSelection` 类与
`CellBookmark`（[cellselection.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/cellselection.ts#L363-L387)）来跨撤销保存形状，Lumir 不需要。

**矩形对应的 `state.selection`**：仍是 anchor → head 的单区间，它的源码切片跨着管道符，也可能跨着矩形之外的格（列矩形）。
所以每个读 `state.selection` 的消费者都必须先问形状——这是 §2.1 写的代价，§5.3 列出全部消费者。

## 5. 逐输入行为

### 5.1 产生选区的输入

| 输入 | 线性（含 cell 内） | 跨 cell 后 | 备注 |
|---|---|---|---|
| `⇧→` / `⇧←`（head 在表格行内） | cell 内逐字素；head 在内容边缘再按一次，一步越过对齐空白与管道符到相邻 cell 内容近端，形状变矩形 | 每按一次 head 移一格；行首 / 行末格再按不动，不折到相邻行 | 新命令 `editor.table-extend-forward/backward`，落点与 `⌃⇧F/B` 同一实现 |
| `⇧↓` / `⇧↑`（head 在表格行内） | 与 `⌃⇧N/P` 同一表格行路由，列不变 | 每步一行；离开表格那一步按逻辑行落点，形状变 combo | 新命令 `editor.table-extend-down/up` |
| `⇧` 方向键（head 不在表格行） | 不消费，原生 | — | 从表外进入表格的那一步也走原生，落点可能在管道符旁；形状照常按归属判，绘制不读该落点坐标 |
| `⌃⇧F` / `⌃⇧B` | 表格外不变；表格内同 `⇧→/⇧←` | 同上 | |
| `⌃⇧N` / `⌃⇧P` | 不变 | 形状随两端所在 cell | |
| `⌃⇧E` / `⌃⇧A` | cell 内：`⌃⇧E` 到本 cell 内容右缘（沿用 `⌃E` 的 cell 单位）；`⌃⇧A` 到行的可见行首（首 cell 内容起点，anchor 在别的格时即成矩形） | head 到所在行的末 / 首格 | |
| `⌥⇧F` / `⌥⇧B` | cell 内按词，不跨管道符；在内容边缘时与 `⌃⇧F/B` 同一越界规则 | 每步一格 | |
| `⌘A` | 整篇线性 | — | 完整包住规则保证 |
| `⌥⇧→`、`⌘⇧→` 等 macOS 原生扩选 | 不接管 | 落点可能在管道符旁 | 形状与编辑都由形状函数决定，不依赖落点；只在 §12 列为「可能的视觉小瑕疵」 |
| 鼠标拖选 | 原生 / CM 鼠标选区 | 跨过 cell 即整格着色、实时跟随；拖出表格即 combo | prosemirror-tables 拖出表格时把选区留在表内最后一格（[input.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/input.ts#L208-L214)），这是裁决点 3 的第三个选项 |
| `⇧` 点击 | CM 默认扩选 | 同上 | |
| 双击 | cell 内原生选词，不变 | — | |
| 三击 | cell 内只选该 cell 的内容区间（裁决点 7） | — | prosemirror-tables 三击选中整格（[input.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/input.ts#L118-L124)），编辑效果等价 |
| `⌃G` | 折叠为光标 | 折叠到 head 处 | 不改文档 |
| 端点在行首 / 行尾管道之外、`> ` 前缀上 | 先钳进该行首格 / 末格的内容边缘，再判；同一格内时保持线性（钳后区间） | 不同格时成矩形 | 形状全函数（§4 第 4 步），取舍见本节末 |
| 端点在分隔行上 | — | 只参与行归属，成矩形（可为 1×1） | |
| 原生 `⌘⇧→` / `⌘⇧←`（head 落到行尾管道之后 / 行首管道之前） | 钳后是「从起点到这一格文字末尾 / 开头」的线性范围，同一事务里归一进 `state.selection` | — | `⌘⇧→` 的原生落点在 WebKit 上未实测，钳规则不依赖它落在哪；再按一次仍落到行尾、再次归一到同一区间 |
| 矩形上按普通移动键 | — | `→` / `⌃F` 折叠到 head 格内容右缘的可停靠位，`←` / `⌃B` 折叠到 head 格内容起点；`⌃E` `⌃A` `⌃N` `⌃P` `↑` `↓` 从 head 格内容起点按既有语义移动（裸 `⌥F` / `⌥B` 归一为按词扩选，不在此列） | 不落在管道符旁的不可停靠位（prosemirror-tables 同样从 head 格出发，[input.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/input.ts#L62-L72)） |

**行边缘端点的取舍（r1-delta D-P3-1，编排方在授权范围内裁定）**：行首 / 行尾管道之外与容器前缀上的端点**钳进 cell**，同一格内保持线性。
被否的备选是「这类端点一律判成 1×1 矩形」：它结构上同样安全、实现更简单（线性编辑可以直接用 `state.selection`），但「选到行尾」
（`⌘⇧→`、`⇧End`）会变成整格高亮，随后键入把整格文字（含光标前那段）一起替换掉，与用户按键时的意图不符。钳过的线性范围与原始 `state.selection` 不相等，r1-delta2 评审指出它不在两道闸的任何一道之内，而剪切 / 复制、IME 回读、拖动、
`⌃D` / `⌃H` / `⌥D` / `⌥⌫` / `⌃Y`、默认粘贴与 `pasteURLAsLink` 都直接读 `state.selection`，会带走或删掉尾管道。

**钳后区间归一进 `state.selection`（r1-delta2 D2-P1-1，编排方在授权范围内裁定；r1-delta3 补时机约束）**：形状是钳过的线性时，把
`state.selection` 改成钳后区间。之后形状与 `state.selection` 逐值相等，上面这些既有线性路径全都只碰钳后区间，不必逐个接管，也不依赖
清单完整。适用面：只对**非空**选区、只对 `selection.main`（折叠光标的形状恒为光标本身，与 §4 第 1 步一致；将来打开多光标也只归一 main 区间）。
三条路径，约束各不相同：

- **同事务路径**（键盘、原生扩选与程序化的选区变化）：在 `transactionFilter` 里给原事务追加一个 `sequential` 的选区规格，不另发 dispatch
  （CodeMirror 不允许在 update 回调里再 dispatch，也避免一次按键两次重绘）。这条路径 MUST NOT 增删原事务的 annotation、`userEvent` 与
  `scrollIntoView`：如果把 `addToHistory: false` 附在带文档改动的原事务上，history 只记映射、不记改动（`node_modules/@codemirror/commands/dist/index.js:240-241`），
  用户这次编辑就撤销不了。原事务若带 `scrollIntoView`，滚动目标变成归一后的 head，仍在同一表格行内。带文档改动的事务要按新文档算形状
  （`tr.state` 或映射后重解析；`tr.startState` 只对纯选区事务有效）。
- **单独的归一事务**：只改选区、不带 `scrollIntoView`、带 `addToHistory: false`，排在本次更新之后 dispatch。用于三种情形：
  - 按压窗口（M259）关闭时（抬起 / 失焦 / 文档变化），与窗口关闭同一时刻；
  - IME 组合结算完成后，若形状与选区仍不相等；
  - 绕过本过滤器的事务（撤销 / 重做与其他 `filter: false` 的事务）落地后，若形状与选区仍不相等。来由：撤销恢复的是该次改动起点记下的选区
    （`HistEvent.fromTransaction` 的 `startSelection`，`node_modules/@codemirror/commands/dist/index.js:242-247`）；如果那次改动发生在按压窗口内
    （例如拖选期间粘贴 URL 的异步标题升级落地，窗口因文档变化关闭），记下的起点选区是未归一的，撤销后会还原出含尾管道的选区。
- **不归一的时段**：
  - 指针拖拽进行中（按压窗口内）：只在形状上钳，不改选区，避免和鼠标抢落点。窗口内若发生编辑（按住鼠标同时键入、按压期间触发编辑命令），
    先关闭窗口并归一、再执行编辑，与 M259「文档变化即关闭窗口」的既有口径一致。
  - IME 组合期间（`compositionstart` 到组合结算完成）：不归一、不改写任何事务的选区。最危险的形态是折叠光标停在行尾管道之外后开始中文输入——
    组合回读事务（`input.type.compose`）的选区落在 marked text 末尾、仍在管道符之外；本 change 已规定折叠光标不钳，组合结束前选区一直非空也不归一。
    组合标志写进一个 StateField 供过滤器读——过滤器拿不到 view，只看 `userEvent` 会漏掉组合期间的纯选区事务。置位两处：`compositionstart` 只在
    选区非空时写（折叠光标起步不写，避免多一次 dispatch 撞上 wikilink 候选「DOM 已是最终候选」时 compositionend 零 dispatch 的既有合同）；组合期间的
    `input.type.compose` 回读事务由 `transactionFilter` **在同一事务里**补写——日文输入法的分节选中把非空选区经 `input.type.compose` 回读进
    `state.selection`、而组合起点若是折叠光标没写标志时，这一补写防止归一把分节选中当作者选区改写；清除由组合结算回调置假。探针 1.1 观测
    「组合期间选区事务是否被过滤器改写」。
- **不成环**：归一后两端都在 slot 内，形状函数对它给出同一区间，判据「钳后区间 ≠ `state.selection`」为假，不再触发；形状函数是纯函数、
  不 dispatch，所以不存在「形状 → 归一 → 形状」的回调链。单独的归一事务只在判据为真时发出，发出后判据即为假。
- **不和揭示 / 滚动打架**：单独的归一事务不带 `scrollIntoView`；同事务路径沿用原事务的滚动标志。head 只在同一表格行内从管道符外移到末格（或首格）
  的内容边缘，不跨行，不触发块级揭示；显露判据按新选区重算，但矩形与 cell 内线性都不显露 cell 外的源码，cell 宽度不跳。单独的归一事务不进撤销历史，
  撤销不会停在「归一前 / 归一后」两个只差选区的状态上。宽表在横滚容器里时，归一后 head 仍在末格内，揭示走既有 content-width 路径、只做最小必要横移。
- 测试：在归一后的钳过线性选区上分别执行剪切、拖动、IME 起始、`⌃D`，每次之后文档里的每一根管道符逐字节保留；组合期间选区不被改写；
  撤销到一个记录了未归一选区的历史点后，形状与 `state.selection` 仍相等；同事务归一过的编辑仍可一次撤销；按压窗口内的编辑先归一（delta 场景 D62
  的 AND 条、tasks 2.2c / 3.5）。

被否的备选是「**扩闸**」：把 DOM 入口与事务层两道闸的生效条件从「矩形 / 组合」扩到「形状与 `state.selection` 不相等」，并在 §5.2 线性列为
复制、剪切、拖动、IME、Emacs 删除命令与粘贴逐条写明按形状区间执行。否决理由：消费者清单更长，且它的安全依赖清单完整——这正是兜底要消除的
假设；IME 回读一旦被事务层拒收，还会撞上探针 1.1 的 DOM 发散观测项（屏幕有字、文档没有）。归一把问题收在一处：只要 `state.selection`
里不含结构字节，任何读它的路径都安全。

按压窗口（M259）：拖拽进行中形状随活选区实时重算、整格着色实时跟随；显露判据仍取按下瞬间的快照；矩形覆盖的 cell 不显露 cell 内源码，
所以按压期间 cell 宽度不会跳变（P5）。

### 5.2 消费选区的输入

| 输入 | cell 矩形 | 跨表格边界（combo） | 线性 |
|---|---|---|---|
| 键入 | 左上格内容换成键入文本，其余格清空，光标在键入文本后（裁决点 1） | 键入文本替换线性部分，吸附行清空 | 源码精确（不变） |
| Backspace / Delete 及词、行变体（`⌥⌫`、`⌘⌫`） | 被覆盖格清空，形状保持（裁决点 6） | 线性部分源码精确删除，吸附行清空 | 不变 |
| `⌃D` `⌃H` `⌃K` `⌥D` `⌥⌫` | 同 Delete；写入 kill 槽时槽内容取 TSV | 同左 | 不变 |
| `⌃T` | 不动 | 不动 | 不变 |
| `⌃Y` | 槽内容按粘贴口径解析写入（TSV 槽还原成格子块） | 同粘贴 | 不变 |
| Enter / Shift-Enter | 只消费 | 只消费 | 表格外不变；与 grid 表相交的线性非空选区也只消费（现行） |
| TAB / Shift-TAB | 不改文档（TAB 行集本不写表格行，现行） | 只缩进线性部分里的列表行 | 不变 |
| IME | 主路径：组合开始前收拢为「全部清空、光标在左上格内容起点」，再交回输入法；收拢 + 提交一个撤销步；取消则撤回收拢（探针 1.1 不通过时按 §12 的备选回节点 1） | 同理收拢为「线性部分删除、吸附行清空、光标在线性部分起点」 | 不变 |
| 粘贴：一个格的值 | 写进每个被覆盖的格（裁决点 2） | 按键入口径 | 不变 |
| 粘贴：格子块（TSV / HTML 表格） | 从左上角写；块比矩形小则其余格清空；块比矩形大则整次拒绝（裁决点 5） | 整次拒绝 | cell 内（光标或 cell 内选区）从该 cell 起整格覆盖，超出表格拒绝；表格外不变 |
| 粘贴：图片 | 拒绝，不落盘文件 | 拒绝 | 既有通道 |
| 粘贴：URL | 当作一个格的值；CodeMirror 的 `pasteURLAsLink` 不作用于矩形 | 按键入口径 | 不变 |
| 复制 | `text/plain` = TSV（格值取 cell 内容源码，源码里「反斜杠 + 管道符」的转义还原为单个管道符，格值里的字面 Tab 换成空格）；`text/html` 每格是同一格值经 HTML 转义的纯文本；同形 `<table>`（裁决点 4） | `text/plain` = 形状覆盖的源码按文档顺序拼接（线性部分 + 吸附行整行源码，含表头时连分隔行一起） | 不变 |
| 剪切 | 复制 + 清空，一个撤销步 | 复制 + 删除，一个撤销步 | 不变 |
| 拼写替换、格式化类 inputType | DOM 入口拒绝 | 同左 | 不变 |
| 拖动选区（`dragstart`） | 阻止，不能拖走一块格子 | 阻止 | 不变 |
| 拖入（`drop`） | 落点在 grid cell 内时按 cell 内粘贴口径（压平换行、转义管道符） | 同左 | 表格外不变 |
| 其他不带矩形编辑标记、且改动区间与所涉表相交的写入（CodeMirror 内部路径、Lumir 命令、将来新增的命令） | 事务层拒收并提示 | 同左 | 不受影响（只在起点形状非线性时生效） |
| 不带标记、但只改表格之外的写入（如粘贴 URL 后的异步标题升级） | 照常落地、不给说明 | 同左 | 不变 |
| 撤销 / 重做 | 每个动作一步；撤销恢复选区即恢复形状 | 同左 | 不变 |
| 只读会话 | 可选、可复制、整格着色；一切编辑不改文档 | 同左 | 不变 |
| 摘录到对话（harness） | 仍取源码切片（Non-goal，缺口见 §12） | 同左 | 不变 |

cell 值的写入细节：只改内容区间（去掉两侧对齐空白的那一段），对齐空白与管道符逐字节保留；写入空 cell 时插入点是 slot 起点之后一位，
所以 `|  |` 写入 `Q` 得 `| Q |`；向短行补出的空列写入非空值时在行尾按列序追加缺失的 cell，这是唯一新增字节的情形；写入的值里
未转义的 `|` 写成 `\|`（「已转义」按结果源码判：紧挨在 `|` 前面的连续反斜杠为奇数个时不再加，先键入 `\` 再键入 `|` 得到 `\|`），换行与 Tab 换成空格（GFM：「Block-level elements cannot be inserted in a table」，Example 200 的转义写法，
[GFM spec](https://github.github.com/gfm/)）。写入后 cell 内容变宽，源码列不再对齐——这只是源码观感，GFM 不要求对齐，ADR 0003 §3
禁止改写对齐空白，因此不补齐。

**表格里的嵌套构造**：矩形以整格为单位，cell 里的 wikilink、行内代码、强调随整格清空或整格替换，不存在「选到半个构造」。

### 5.3 消费者清单（实现期逐个接管，漏一个即按跨管道符的源码区间执行）

`src/editor.ts` 的原生输入闸门（`beforeinput`：`insertText`、删除类、`insertParagraph`、`insertFromPaste`、`insertReplacementText`、
格式化类）、CodeMirror 自己 dispatch 的 DOM 处理器（`dragstart` 写源码切片进 dataTransfer、`drop` 的 `move.drop` 删除原区间、
`cut`、`paste` → `doPaste`，均在 `@codemirror/view` 6.43.15 的 `dist/index.js` 里直接 `view.dispatch`、不经过 `beforeinput`）、
Emacs 删除 / kill / yank 命令、grid Enter、组合开始处理（挂在编辑器自己的 `compositionstart` / `domEventHandlers.keydown`，
分发器在 IME keydown 上整体放行，`src/keys.ts:1304`）、显露判据、选区绘制层、揭示滚动、摘录浮动钮的锚点、键位查看面板对新命令的说明。
实现第一步是 `rg` 全部读 `state.selection` 的生产代码，逐处判定「是否需要问形状」并在 tasks 里登记（tasks 6.0）。清单之外漏掉的
写入路径只要碰到所涉的表，就由事务层兜底拦下（§4），所以「漏接」的后果是「拒收并提示」，不是「按跨管道符的源码区间执行」；只改表格之外的写入不受影响。

## 6. 绘制合同与属性测试

合同先行（[rendering-defect-contract-first.md](../../../docs/process/rendering-defect-contract-first.md)）：整窗涂色违反的是
「live preview 装饰层」的「作者选区可见范围 MUST 等于编辑器选区范围」——那条只按逐字符写，没有覆盖二维表格行，因此先补条款
（delta「选区形状」的绘制合同段与装饰层段的改写），再配属性测试。

不变量（任意满足条件的输入恒成立）：

- **P1 包含**：全部选中呈现的矩形 ⊆ 被覆盖字符盒 ∪ 被覆盖 cell 盒（容差 1px）。
- **P2 高度**：选中呈现的总高度 ≤ 被触及行的行盒高度之和。
- **P3 集合相等**：被整格着色的 cell 集合 = 形状函数给出的 cell 集合，含被线性范围完整包住的表的全部 cell（按 cell 的行列序号对账，不按文本）。
- **P4 无洞**：被覆盖的每个可见字符 / 每个 cell 都有选中底色；形状之外没有。
- **P5 几何不变**：同一张表的全部 cell 盒在「无选区 / 矩形选中 / 按压期间 / 松开后 / 撤销后」五个时刻逐值相同。
- **P6 线性零改判**：不含 grid 表格的样本上，逐字符着色结果与 M285 合同的现行判据逐值相同（`tests/visual/scenes/m285-selection-layer.spec.ts` 原样全绿）；
  含表格但两端都在表外的样本（含包住整表与 `⌘A`）只判编辑字节与修订前逐字节相同——这类样本的绘制按 P3 改为整格着色，不判逐字符。
- **P7 线性不跨结构**：端点在表格内的线性形状，其源码区间不含管道符、换行、分隔行字节或容器前缀字节（r1 P1-2）。

生成器维度：容器（顶层 / 引用 / callout / 列表项 / 列表项里的引用）× 列数 1–6 × 有无对齐空白（含 `|cx|d|` 紧贴形态）× 有无首尾管道 ×
短行补空列 × 转义管道 × CJK 与组合字素 × 端点位置（cell 内容内、内容边缘、管道符左侧位、管道符右侧位、分隔行、行首尾管道之外、容器前缀、
表格外的段落 / 列表 / 引用、表格前后的空行）× 方向 × 三主题，另加 `⌘A`（含文档以表格开头 / 结尾）与跨整表两类样本。chromium 与真机 UA 的 WebKit 跑结构层（读 DOM 盒子），真机 WKWebView 用验收场景截图取色做终审
（M285 已证明 chromium 像素层对选区呈现是假绿）。

反向必红：把绘制层回退为「按 `state.selection` 画线性带」，P1 / P2 必须在「端点在管道符右侧位」的样本上判红（本轮复现读数即这一形态：
33,554,428 px），恢复后判绿，两次读数进证据。P3 的反例：少画一格；P5 的反例：整格着色改用改边框宽度的样式。

**探针 1.3 读数（2026-12-10，chromium + webkit-realua 一致；证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/out/1.3*-*.json`）**：
原未验证项已实测。今天文档以表格开头 / 结尾时 `⌘A` 只画 1 条带、高 33,554,428 px，`coordsAtPos(0, +1)` 是全零矩形——整窗涂色在 `⌘A` 上是**存量现象**，
不只出现在跨 cell 扩选；本节的绘制合同（线性部分剔除表格行、被包住的表整格着色）一并消除它：原型层剔除表格行后最大带高 33 px、与表格行 0 重叠。

实现路线（探针 1.3 定）：线性部分用 `layer()` + `RectangleMarker.forRange` 按形状给出的线性区间画（两个 API 在仓内
`@codemirror/view` 6.43.15 的类型声明里在场：`dist/index.d.ts:1773`、`:1813`），cell 部分用 cell 装饰 class 整格着色；表格行上不让
`drawSelection()` 画线性带（探针 1.3：原型层在段落选区上与 `drawSelection` 逐值相同）。**cell 着色的落点（探针 1.3 收窄）**：选中 class MUST 并进
`src/preview/livePreview.ts` 里 cell 自己的 mark attrs，非零宽空 cell 自 2026-12-10 起同样是 cell 自己的 mark（slot 空白作为可编辑文本留在格内，见 delta「空 cell 的编辑位置」），只有零宽 slot 的插入点 `EmptyTableCellWidget` 自带选中态；MUST NOT 另挂一层独立 mark 装饰——实测另挂一层时
class 落在 `.cm-lp-table-cell` 的内层 span，只涂到字形框，空 cell（replace widget）完全不渲染；加在 cell 元素自身时两格整格着色、cell 盒逐值不变。
底色取 `--sel-band`（三主题同一 token 族，`docs/specs/design-tokens-v1.md` §选区族），描边只用内阴影，
不改边框、内边距与字形（P5）。视觉口径：着色效果见示意截图 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/propose-table-selection-shape-dec09/after-mock-1-cell-rectangle.png`；最终观感归 Alex 手感裁决，
基线更新前截图先给 Alex 过目。

## 7. 部件无关条款的改写

现行两处写法：

- 「跨渲染隐藏区的非空选区编辑」L1955：接管判据「MUST NOT 检测 widget 类型…也 MUST NOT 按渲染形状猜删除粒度」。
- 「编辑状态迁移矩阵与独立对照模型」L2257–2258：「MUST NOT 按 widget 类型、DOM 或 AX 的文本形状分支；因此上下文不改变期望值」。

本 change 之后，表格里的删除粒度确实随上下文变了（按格），按字面读，两句都会被误读成「矩形语义违规」。问题出在两句把两件事揉在一起：
「不读渲染层」（应当保留）与「所有上下文同一结果」（从来不成立，只是此前恰好只有线性形状）。改写后的口径（D528、D658–D663）：

- 删除粒度只由**选区形状**决定，形状只读源码结构（表格模型的行、slot、内容区间），不读 widget、DOM、AX。
- **准确含义**：同一份源码、同一 `state.selection`，replace 装饰在不在场、DOM 长什么样，结果都逐字节相同；它不等于「表格与段落
  给出同一结果」。
- 对照模型按同一形状口径**独立**算期望值，自带一份只覆盖矩阵 fixture 形态的最小表格切分，不 import 生产的表格解析。今天的模型
  注释写着「本模型 MUST NOT 复制第二份表格解析」（`tests/unit/editing-oracle-model.ts:425-426`），这条随本 change 反转：
  独立对照模型的价值正在于它与生产判定不同源，矩形语义的期望值必须由模型自己算。

## 8. 一手资料对照

本轮用 curl 读过的原文：prosemirror-tables master `eb522f2`（2025-12-24，release 1.8.5）的 `src/input.ts`、`src/cellselection.ts`、
`src/commands.ts`、`src/copypaste.ts`、`src/index.ts`；prosemirror-view master `ca4c78e`（2026-04-01）的 `src/clipboard.ts`；
Typora 文档 [Copy and Paste](https://docs.typora.io/guide/copy-and-paste) 与 [Tables](https://docs.typora.io/guide/tables)（站点标注 Typora 2.0 beta）；
[Google Docs API 的 `DeleteContentRangeRequest`](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request)；
[Emacs 手册 Rectangles](https://www.gnu.org/software/emacs/manual/html_node/emacs/Rectangles.html)；Obsidian 帮助仓库的
[v1.5.0](https://github.com/obsidianmd/obsidian-help/blob/master/Release%20notes/v1.5.0.md) / [v1.7.0](https://github.com/obsidianmd/obsidian-help/blob/master/Release%20notes/v1.7.0.md) 发布说明与
[Advanced formatting syntax](https://github.com/obsidianmd/obsidian-help/blob/master/en/Editing%20and%20formatting/Advanced%20formatting%20syntax.md)。
Notion 帮助中心只找到数据库表格视图的多行选择说明，没有找到 simple table 多格编辑语义的官方说明，整列标「未验证」。

| 行为 | Lumir 提案 | prosemirror-tables | Typora | Google Docs | Emacs | Obsidian / Notion |
|---|---|---|---|---|---|---|
| 选区分两类 | 线性 / cell 矩形（纯函数派生） | `TextSelection` / `CellSelection`，后者 `visible = false` 关掉文本选区绘制、用 `selectedCell` 节点装饰整格绘制（[cellselection.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/cellselection.ts#L357) 、[#L389-L398](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/cellselection.ts#L389-L398)） | 「Drag across cells to select rows and columns」 | 文档模型里 cell 内容可删、cell 本身不可删（见下） | region 与 region-rectangle，后者在 `rectangle-mark-mode` 下高亮 | Obsidian 1.5.0「select, copy, and paste」、1.7.0 修过「table cell selections」，语义未验证；Notion 未验证 |
| `⇧` 方向键在 cell 边缘 | 下一次按键升级为矩形 | 光标在 cell 末端（`atEndOfCell` + `endOfTextblock`）时 `Shift-Arrow` 升级为 `CellSelection`（[input.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/input.ts#L95-L116)、[#L253-L272](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/input.ts#L253-L272)） | 未验证 | 未验证 | — | 未验证 |
| 键入落在哪一格 | 左上格（裁决点 1） | `CellSelection.replace` 把内容写进第一个区间、其余区间清空（[#L183-L200](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/cellselection.ts#L183-L200)），而第一个区间是 **head 格**（构造函数把 head 放在首位，[#L64-L68](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/cellselection.ts#L64-L68)）；键入是否走这条路径本轮没读 prosemirror-view 的输入代码，未验证 | 未验证 | 未验证 | `string-rectangle` 把同一串写进矩形的每一行 | 未验证 |
| 删除 | 清空内容、保留结构、仍选中（裁决点 6） | `deleteCellSelection` 把每格换成空内容，不设新选区（[commands.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/commands.ts#L867-L888)） | 选中整行 / 整列后 Delete 删掉该行 / 列 | API 明列「Deleting individual rows or cells of a table」为非法删除，「Deleting the content within a table cell is allowed」 | `clear-rectangle` 用空格替换矩形内容 | 未验证 |
| 粘贴一个值到多格 | 每格都填（裁决点 2） | 非表格内容先做成 1×1，再 `clipCells` 平铺到矩形大小（[input.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/input.ts#L129-L171)、[copypaste.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/copypaste.ts#L116-L122)） | 「A single cell fills every selected cell」 | 未验证 | — | 未验证 |
| 粘贴的格子块大于选区 | 整次拒绝（裁决点 5） | 有 `CellSelection` 时裁到矩形大小（多出的丢掉）；光标在 cell 里时 `insertCells` 调 `growTable` 加行加列（[copypaste.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/copypaste.ts#L324-L384)） | 「Overwrites cells starting at the top-left; the table grows if needed」「Data is never clipped or repeated to fit」 | 未验证 | — | 未验证 |
| 复制的纯文本 | TSV + HTML 表格（裁决点 4） | 插件没有设 `clipboardTextSerializer`，prosemirror-view 默认用 `textBetween(…, "\n\n")`，各格之间是空行（[clipboard.ts](https://github.com/ProseMirror/prosemirror-view/blob/ca4c78e9b56f1b164c0b3758b59d8748f11b7534/src/clipboard.ts#L36-L37)）；HTML 是表格行 | 「Table selections become tab-separated values」 | 未验证 | — | 未验证 |
| 三击 | 选该 cell 内容 | 选中整格的 `CellSelection`（[input.ts](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/input.ts#L118-L124)） | 未验证 | 未验证 | — | 未验证 |
| 从表外选进表格 | 吸附整行（裁决点 3） | 进行中的格选区拖出表格时保持在表内（[#L208-L214](https://github.com/ProseMirror/prosemirror-tables/blob/eb522f25959a1e4515a4ff5ce7e3a939f19c55e9/src/input.ts#L208-L214)）；文本选区跨出表格的删除语义本轮未读到 | 未验证 | 删除范围不得只删表格的开头或结尾、不得只删表格前的换行（同一 API 文档的非法删除列表） | — | 未验证 |
| cell 里的管道符 | 自动转义（裁决点 8） | 不适用（富文本模型） | 未验证 | 不适用 | — | Obsidian 帮助要求用户手写 `\|` |

读法：

- 一致的部分：二分本身、`⇧` 方向键在 cell 边缘升级、删除只清内容、复制成 TSV（Typora）、粘贴一个值填满多格（prosemirror-tables 与 Typora）。
  裁决点 2 的推荐项据此从草稿的「只进第一格」改为「每格都填」；另一个理由是能力不对称：「每格都填」做不到的效果（只填一格）可以先删除再
  粘贴到单格得到，反过来不行。
- 不一致的部分与理由：
  - 键入进哪一格：prosemirror-tables 是 head 格。Lumir 的矩形不画光标，head 在屏幕上不可见，按 head 走等于按看不见的信息决定写到哪；
    左上格只由形状本身决定。
  - 块大于选区：参照里一个裁剪、一个加行加列。Lumir 选「拒绝」，因为写到矩形之外违背「编辑只作用于形状覆盖的内容」，加行加列又是
    本 change 的 Non-goal（结构命令）。代价：用户要先选够大的范围再粘贴。
  - 删除整行整列：Typora 会删掉行列结构；Lumir 不提供结构命令，选区编辑永不改行列数。

## 9. 既有测试与验收场景的迁移

它们写的正是本 change 推翻的期望，必须逐条改准，不得只新增场景（openspec-workflow「回扫既有验收场景」同一纪律）。

| 位置 | 现期望 | 新期望 |
|---|---|---|
| `tests/visual/scenes/markdown-editing-stability.spec.ts:727`、`:728`、`:729`、`:748`、`:749`（`[2,32)` 跨行 Backspace / Delete / 反向 / undo / ⌘S） | `\| \|\n` | `\|  \|  \|\n\| --- \| --- \|\n\|  \|  \|\n`，选区仍覆盖两行两列，anchor / head 落在两角 cell 的空 cell 落点 |
| 同文件 `:730`（`[26,30)` Backspace） | `\| a \| b \|\n\| --- \| --- \|\n\| d \|\n` | `\| a \| b \|\n\| --- \| --- \|\n\|  \|  \|\n` |
| 同文件 `:740`、`:741`、`:745`、`:746`（跨 cell 键入正反向 / undo / ⌘S） | `\| Qd \|`，caret 27 | `\| Q \|  \|`，caret 27 |
| 同文件 `:742`「表格跨行键入替换」（`anchor: 2, head: 32`） | `\| Q\|\n` | `\| Q \|  \|\n\| --- \| --- \|\n\|  \|  \|\n`，caret 在 `Q` 之后 |
| 同文件 `:800–808`（在 `[26,30)` 上合成 `compositionstart`，断言组合期文档与选区原样） | 原样 | 反转：按探针 1.1 选定的路径——主路径下组合开始即收拢（两格清空、光标在左上格内容起点）；若落到 §12 的低风险备选，则文档原样、选区收到左上格内容 |
| 同文件 `:815`、`:826`（组合结束后键入与 redo，`\| Qd \|`） | `\| Qd \|`，anchor / head 27 | `\| Q \|  \|`，anchor / head 27（期望随 `:800–808` 的路径一起定） |
| `tests/unit/editor-transition-matrix.ts:145`（`range` = `c` 到 `d`） | 源码精确 | 期望改由模型按矩形算出 |
| `tests/unit/editor-transition-matrix.ts:261`（`M854-selection-hidden-range` 族排除了「paste × table-cell」） | 排除 | 撤销排除；第 ⑦ 族含粘贴、拖放与直接 dispatch |
| `tests/unit/editing-oracle-model.ts:425-436`（非空选区 Enter 与「不复制第二份表格解析」注释） | 非空选区 Enter 用换行替换选区 | 与 grid 表相交的非空选区只消费；模型加最小表格切分（§7） |
| `tests/visual/scenes/logical-line-selection-nov30.spec.ts:305` 起（表格行扩选） | 落点 | 落点保留，补形状断言 |
| `tests/visual/scenes/m285-selection-layer.spec.ts` | 线性逐字符合同 | 原样保留（P6），补「表格行上没有线性带」 |
| 真机场景 265 `scripts/acceptance/scenarios/265-table-cell-webkit-editing.md` | 折叠光标的 cell 内编辑 | 不变，复跑一次确认未回归 |
| 真机场景 266 `scripts/acceptance/scenarios/266-selection-delete-widgets.md` W1（`:95`） | `\|  \| d \|\n` | 不变（单格选区是 cell 内线性范围） |
| 场景 266 W2（`:158`，双击 `c` + `⇧→` ×3 + `Q`） | `\| a \| b \|\n\| --- \| --- \|\n\| Q \|\n` | `\| a \| b \|\n\| --- \| --- \|\n\| Q \|  \|\n`；三次 `⇧→` 的第一次就从 `c` 越到 `d`，后两次在行末格不动，比原来更不依赖真机落点 |
| 场景 266 头注释与正文（`:1-16`、`:178-196` 的「非空选区编辑 = 源码精确编辑」） | 源码精确口径 | 改写为按形状 |
| 场景 266p `266p-editor-witness-divergence`（已随 `fix-acceptance-save-waits-dec09` 进 master） | W2 ×3 轮 `\| Q \|\n` 与 CM doc 见证 | 同 266 W2 的新期望；本 change 后合并，由本 change 改 |
| 新增 W3（Alex 现场） | — | `\| cx \| d \| 甲 \|`：`⇧→` ×3 → 截图取色判段落 / 列表 / 引用无选中色、两格有 → 键入 `Q` → `file.exact` 该行 `\| Q \|  \| 甲 \|` |

## 10. 是否需要 ADR

需要。AGENTS.md 的分工是「只影响一个 capability 走 OpenSpec；影响多个 capability 的结构关系走 ADR」。本 change 的原则同时约束：

- 选区的**产生者**分在两个 capability：keymap-commands（扩选命令、新增的四条 `⇧` 方向键命令）与 editor-live-preview（指针、双击三击）。
- 选区的**消费者**分在四个 capability：editor-live-preview（键入、删除、Enter、显露、绘制）、keymap-commands（Emacs 删除 / kill / yank）、
  url-paste 与 clipboard-image-paste（粘贴通道）、harness（摘录）。
- 它改变了一个跨切面不变量的含义（「部件无关」，§7），并给将来的二维渲染结构定了进入方式（提供行、格、内容区间的源码结构模型）。

这些都不是单条 requirement 能承载的「为什么」。反向检验：如果不写 ADR，下一个二维结构（例如可编辑的属性表）的起草者只能从两份 spec
的散句里拼出这条原则，REVIEW.md「设定类现状断言只读了一句话」条的坑会重演。ADR 状态为 accepted（Alex 2026-12-10 裁决「全按推荐」）。

## 11. 裁决点（2026-12-10 已裁决：全按推荐）

每点给推荐项；delta 按推荐项起草，Alex 选别的选项时只改对应句子与场景。

1. **选中多格后打字，字进哪一格**。选项：左上角那一格（推荐）/ 开始选的那一格 / 最后选到的那一格。理由：矩形里不画光标，
   「开始」和「最后」在屏幕上看不出来；左上角只看形状就知道。参照：prosemirror-tables 写进最后选到的那一格。
2. **选中多格后粘贴一段文字**。选项：每格都填同一段（推荐）/ 只进第一格、其余清空。理由：prosemirror-tables、Typora 都是每格都填，
   Emacs 也有「把同一串写进矩形每一行」的命令；而且「只填一格」可以先删再粘贴到一格得到，反过来做不到。草稿原推荐「只进第一格」，
   本轮读到参照后改了推荐。
3. **从表格外选进表格（只包住半张表）后编辑**。选项：被选到的表格行整行清空、表格保留（推荐）/ 整张表一起删 / 选区停在表格边上
   （prosemirror-tables 拖选时的做法）。理由：Google Docs 的文档模型同样禁止只删表格的一部分；整表删除会让一次小范围选择删掉大片内容；
   停在表格边上则无法一次复制「段落 + 半张表」。
4. **复制多格得到什么文字**。选项：Tab 分格、换行分行（推荐，可直接贴进表格软件；Typora 同此）/ Markdown 表格源码。同时附 HTML 表格。
5. **粘贴的格子比选中的范围（或光标所在格往右下的剩余部分）大**。选项：整次拒绝并说明尺寸（推荐）/ 截掉多出的部分并提示 / 自动加行加列
   （Typora 与 prosemirror-tables 光标在单格时的做法）。理由：写到选中范围外违背「只改看得见的那块」，加行加列不在本次范围。
6. **删除多格内容之后**。选项：几个空格子仍然选中（推荐，prosemirror-tables 同此，可以接着粘贴）/ 光标回到第一格。
7. **在格子里三击**。选项：选中这一格的文字（推荐；prosemirror-tables 选中整格，效果相同）/ 选中整行源码（现状，随后打字会删掉管道符）。
8. **在格子里打 `|`**。选项：自动写成 `\|`（推荐；GFM 规定格内管道符要转义，原样写入会让这一行多一列、整张表退回源码显示）/ 原样写入（现状）。
9. **ADR 0009 是否接受**（选区形状原则成为长期约束）。推荐接受，理由见 §10。
10. **首尾没有竖线的表，清空首格或整行时怎么办**（r1 评审 P1-1 新增）。这类表在 GFM 里合法，但清空首格后剩下的第一根竖线会被读成
   行首竖线，数据错到左边一列；清空表头整行时整张表变回普通段落。选项：
   - **给受影响的那一行补一根竖线（推荐）**：首格被清空就在行首补，末格被清空就在行尾补，只补这一行，补完重新解析确认表格结构
     不变才写入，确认不了就拒绝。理由：用户看到的结果正是他要的（几格变空、表格不变）；补的是 GFM 本来就允许的写法（同一张表各行首尾
     竖线可以不一致，Example 199）；改动只落在被编辑的那一行。代价：这是 ADR 0003 §3「永不改写源文件格式」之下的一个例外，
     文件里会多出用户没亲手打的竖线，所以要 Alex 拍板。
   - **拒绝并提示**：不碰格式，但这类表上的多格清空就做不成了；今天在格子里逐字删到空同样会错列（存量问题），用户只能手动去源码里补竖线。
   - **整张表先补齐首尾竖线再编辑**：结果同推荐项，但改动扩到整张表的每一行，比推荐项更违背 ADR 0003 §3。
   - **允许表格降级或错列**：不推荐，数据会静默移位或整表变成段落。
   哪个最不意外：用户的预期是「看见的几格变空」。推荐项与「整表补齐」都兑现这个预期，前者改动面最小；「拒绝」让一个看起来
   平常的操作没有效果，且没有不改源码的绕行办法；「允许降级」违背预期最严重。

**Alex 2026-12-10 07:34 裁决，原话「全按推荐。」**：十个裁决点均取推荐项，delta 按推荐项定稿，无需改写。另就存量缺陷「无首尾竖线的表里折叠光标逐字删空首格会错列」原话「修。」——折叠光标 Backspace / Delete / ⌃H / ⌃D 路径并入同一结构后置校验与逐行补竖线（tasks 6.1e；delta「表格 cell 内的原生键入与单字符删除」新增场景）。裁决点 1–9 Alex 已看过，本轮评审修订没有改变它们的选项与推荐；第 10 点是新增。

## 12. 风险、探针与已知缺口

- **IME（最高风险）**：矩形上开始组合时要先收拢再交回输入法。WKWebView 上能否在 `keydown`（keyCode 229）/ `compositionstart` 时
  同步改文档并让输入法在新位置组合，未验证。挂点：分发器对 IME keydown 整体放行（`src/keys.ts:1304`），收拢只能放在编辑器自己的
  `domEventHandlers.keydown` 或 `compositionstart`（`src/editor.ts:961-966` 已有 `compositionstart` 挂点；cell 内组合的既有路径在
  `src/editor.ts:877` 一带）。探针 1.1 同时测三条路径，按可行性与一致性排序：
  1. **主路径**：收拢 = 清空全部被覆盖格 + 光标到左上格内容起点，再交回输入法；与键入同一结果。
  2. **低风险备选**：在 keyCode 229 的 keydown 上只 dispatch **选区**（选中左上格的内容），不改文档，交回 cell 内既有组合路径。
     改选区比改文档对输入法的干扰小，更可能在 WebKit 上成立。代价：其余格不清空，组合输入与直接键入的结果不一致（键入清空其余格，
     中文输入不清），要 Alex 知情。
  3. **拒绝**：组合整次拒绝并提示「请先删除，或点进某一格再输入」。WebKit 的输入法在 DOM keydown 之前已接手按键，`compositionstart`
     可能拦不住，这条退路本身也未验证，探针必须实测它，不能默认它可行。
  每条路径都要额外观测一项（r1-delta D-P3-3）：如果 WebKit 在 `compositionstart` 之前就改了 DOM，而随后的组合回读事务被事务层兜底拒收
  （state 未变、DOM 已被输入法改动），CodeMirror 是否把 DOM 重新同步回 state——不同步就会出现「屏幕上有字、文档里没有」的视图 / 源码发散。
  主路径不可行时，带三条路径的读数回节点 1，由 Alex 在 2 与 3 之间选。
  **探针 1.1 读数（2026-12-10）**：原型 `scripts/acceptance/driver/ime-rect-probe.mjs` 经 dev-only 场景 `266r-table-rect-ime-probe` 在 chromium、真机 UA 的 WebKit 与
  真机 WKWebView（266r PASS 65.2s）三层跑同一组合成序列，逐字段一致（证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/`
  的 `out/1.1-*.json` 与 `native-1.1/`）：
  - 挂点：`compositionstart` 与 keydown 229 都在 marked text 回读之前完成收拢 dispatch，组合标志不受影响；
  - 先改 DOM 再被兜底拒收的四种形态 DOM 都重新同步回 state（`dom_state_divergent=false`），r1-delta D-P3-3 担心的视图 / 源码发散未出现；
  - 组合期选区事务被归一过滤器改写 0 次（组合标志写进 StateField 的门控成立；r1-delta2 起折叠光标起步时标志改由 `input.type.compose` 回读事务在过滤器里补写，同一门控仍成立）；
  - 判不了：对照组（今天的 cell 内折叠光标组合，无矩形）在合成层同样保不住 marked text 节点，提交位置、取消撤回、「收拢 + 提交一个撤销步」只能由真实输入法判；
    合成的 `preventDefault` 不阻止组合开始，拒绝路径能否拦下原生输入法也未判。
  编排方 2026-12-10 裁定：没有读数推翻主路径，按主路径实现（tasks 6.5 标「待原生终判」），266r 人工段 N1–N4 在实现完成后与 Alex 用真实输入法做一次验收。
- **存量现象（本 change 不处理）**：折叠光标停在行尾管道之外时开始组合（或直接键入），文字写到行尾管道之后（探针读数 `| cx | d | 甲 |是`，三层一致）。
  本 change 已规定折叠光标不钳（§5.1「不归一的时段」），该形态不在 scope 内；作为新 finding 交编排方提议处理。
- **结构校验的覆盖面**：探针只覆盖两列表格的 36 个样本；补竖线规则在更多列、短行补列、转义管道与引用 / 列表嵌套上的表现，实现期按 §6
  的生成器维度扩成属性测试（tasks 1.4）。今天折叠光标在无首尾竖线的表里逐字删空首格同样会错列，这是存量缺陷；Alex 2026-12-10 裁决「修。」，
  把它并入本 change——折叠光标 Backspace / Delete / ⌃H / ⌃D 路径在 dispatch 前过同一结构后置校验与同一逐行补竖线（tasks 6.1e、8.2a；delta「表格 cell 内的原生键入与单字符删除」新增场景）。
- **绘制路线**：表格行上关掉 `drawSelection()` 的线性带、同时不影响线性内容的逐字符着色，具体做法未验证（探针 1.3）。
- **分发器与原生扩选**：`⇧` 方向键在 window keydown 分发器里 `preventDefault` 后，WebKit 是否仍改原生选区，需探针 1.2 确认。
- **清空表头**：带首尾管道的 `|  |  |\n| --- | --- |` 在本轮探针里仍是矩形且未降级的表；无首尾管道时依赖裁决点 10。
- **原生扩选落点**：不接管的原生扩选（`⌥⇧→`、`⌘⇧→`、从表外进入表格的那一步）可能把 head 停在管道符旁。形状与编辑不受影响；
  若出现视觉瑕疵（例如揭示滚动跳动），按发现即提议修复处理，不在本 change 预先扩 scope。
- **摘录缺口**：「摘录到对话」仍取 `state.selection` 的源码切片。列矩形（例如只选第一列的两格）的切片会带上矩形外的格。改摘录口径
  会牵动「摘录失锚降级」的全文搜索层，提议另立 change 处理。
- **性能**：形状只为两端所在的表建模型；`⌘A` 在 1MB 文档上的判定耗时进证据（tasks 2.3），不得引入全文档扫描。

## 13. 考虑过并排除的方案

- **只修绘制，保留源码精确编辑**：整窗涂色会消失，但用户看见两个格子、删掉的是一根看不见的管道符，「看见的 ≠ 改动的」不变。
- **把跨 cell 选区钳回 anchor 所在 cell**：安全，但多格复制、清空、粘贴全被堵死。
- **用 CodeMirror 多区间选区表示矩形**：`EditorState.replaceSelection` 会把键入文本写进每一个区间（仓内 `@codemirror/state` 6.7.6
  类型声明：「replaces every selection range with the given content」），与「键入只进一格」冲突，还要全局打开多光标。
- **事后归一原生选区**（transaction filter 把落在管道符旁的 head 挪开）：需要猜按键意图，且两个引擎的原生步长不同（§1 的读数：
  WebKit 一步跳两位），结果仍随引擎漂移。键位层接管是确定性的。
- **给既有扩选命令多绑 `⇧` 方向键**：命中条件只能挂在命令上，会让 `⌃⇧F` 在段落里一并失效；因此新增四条命令（delta「shift-extend 扩选」）。

## 14. IME 收拢会话：在 history 层解决撤销分组（评审 r1-delta5 重设计 · 设计评审已 revise）

### 14.1 现场与根因（native trace）

真机 trace（f43e6d77 上 Alex 实跑）两件事分开说：

**提交路径重放在真机上已经通过**：`rect-ime-p1-commit.jsonl` 里 f43e6d77 的整段重放（t=17447–17452 撤三步后重放）让 `rect-ime-p1-undo1` 一次 ⌘Z 就回到原文与矩形 `[45,50]`，steps.md 该项 PASS。§14.4 讨论的「原始 history 有 4 个事件、要 3 次 ⌘Z」是重放前的底账，不是 f43e6d77 的用户可见结果。换方案的理由是 R6-P2-1（字符串差异整段替换挤走位置映射）、混入改写被并进用户步、R6-P3-1（redo 选区回到映射矩形），不是「真机上重放失败」。

**取消 FAIL 的根因不是 history 分组，而是 keydown-229 挂点**：`rect-ime-p2-cancel.jsonl` 里取消本身成功了——t=30741 撤掉空事件、t=30742 撤回收拢，文档与 `[45,50]` 都恢复。之后 t=35201 有一次 `keydown 229 key=Shift`（isComposing=false，真人切中英文按到），t=35202 的 keydown-229 挂点又收拢一次，验收在这之后取证才 FAIL。(e) 删掉 keydown-229 挂点即解决，与 history 分组无关。trace 也说明这个挂点可以删：第一键的 keydown 229 在 t=14844 才到，晚于 compositionstart（14819）、收拢（14826）、首拍（14832）——WKWebView 拼音下收拢时机完全由 compositionstart 给出。

**提交的 4 个事件由两处独立原因造成**（源码行号已核对）：

1. **2→3（首拍 s 没并进收拢）**：不是 CM 的问题，是 Lumir 自己的 joinToEvent。`src/editor.ts:3175-3179` 的 `joinToEvent: (tr, adjacent) => adjacent && tr.annotation(Transaction.userEvent) !== "input.type.compose.start"`（来自 329fda90「列表 IME 组合删除与提交后装饰重建」，用意是普通组合不与刚键入的列表 marker 并组）。它对 `input.type.compose.start` 一律返回 false，所以首拍回读（也是 compose.start）永远并不进收拢。实验 A3：同一事务序换回默认 joinToEvent，就成一个事件。收拢在生产代码里只带 `isolateHistory.of("before")`，只隔前不隔后，所以这一条 joinToEvent 就是 2→3 的全部原因。
2. **3→4（「是」另起事件）**：前一事件变空。`@codemirror/commands` 6.11.1 dist L501 先判 `!lastEvent.changes.empty`，后判 L507 的 compose 无条件合并；首拍 s、h、i 与 deleteCompositionText `[45,48,""]` 合成后 ChangeSet 为空，「是」只能另起事件。真机第二次 ⌘Z 是空操作有直接证据：trace t=17449 的 undo 事务 `doc:false, changes:[]`。

其余引用（已核对）：commands L240（`addToHistory:false` 只 addMapping 不记事件）、L246-247（select-only → `addSelection` 记 selectionsAfter）、L416-426（isAdjacent 区间相交判据）、L501-507（合并条件）；state L2246-2247（未给 `Transaction.time` 自动补 Date.now()）；view L4468-4477（组合回读 userEvent 的推导：首拍 compose.start、其后 compose）。

### 14.2 方案：在 history 层解决（不用 undo-and-replay）

核心：让一次矩形 IME 会话的「收拢 + 组合提交」在 history 里并成 ONE 事件；取消 = 撤销这一个事件；改名对账永不进用户撤销步；URL 取标题在会话结束后 flush。

- **(e) 安全层即 history 锚点**：收拢在 **compositionstart 时**发生、早于任何 marked text——单行矩形走现有的 compositionstart handler（真机验证过的路径，trace t=14826）；多行矩形 / 组合形状在 `transactionFilter` 里把 CM compositionstart observer 派发的那条 `userEvent:"input"` 删除改写为收拢计划（也是 compositionstart 时）。改写带 rectEdit、isolateHistory "before"；首拍回读改写只作兜底、命中即落诊断；改写的组合拍保留原 userEvent（`selection-normalize.ts:58` 靠 compose 前缀补组合标志，`rect-guard` 靠 rectEdit 豁免）。收拢与首拍之间的间隔（实验 C）交给会话感知 joinToEvent（<500ms）与结算不变量校验 + ChangeSet 合成重放（≥500ms），不靠「同一事务」去消除。keydown-229 挂点删除。会话状态放进 `StateField`（transactionExtender 与 joinToEvent 只拿得到 state），由收拢事务的 effect 开启，`setState` 换文档天然清掉。
- **(a) 只挡「收拢之后、首拍并入之前」的 select 回读**：`transactionExtender` 对 `!tr.docChanged && tr.effects.length === 0 && tr.selection !== undefined` 的事务加 `Transaction.addToHistory.of(false)`（L240）。要防的只是 L503 的 `!lastEvent.selectionsAfter.length` 在收拢与首拍之间被一个选区记录破坏；作用面收到这个窗口，不再覆盖整会话（避免把将来带 invertedEffects 的 effect 事务挡在 history 外）。
- **(b) joinToEvent 会话感知**：把 `src/editor.ts:3175-3179` 的规则改成「普通事务仍 `adjacent && userEvent !== compose.start`，会话事务（收拢 + 组合回读）返回 true」。保留 329fda90 的语义：普通组合仍不与刚键入的列表 marker 并组。
- **(c) 取消 / 提交按结果判，不盲调 undo()**：会话维护「收拢之后的组合净改动」——一个 ChangeSet 逐拍 compose；遇到带 appRewrite 且 addToHistory:false 的改写（改名对账）不结束会话，用 `ChangeSet.map` 把净改动变基到改写之后。结算时按序判定：

1. **先判取消**：取消 ⇔ 会话净改动（经任何 appRewrite 变基后）为空。
2. **取消算法**：`while (undoDepth(state) > depthBefore) undo()`（绝不撤到 depthBefore 之下；安全——只有会话事件能压在其上，因为外来改文档事务直接放弃会话、改名对账是 addToHistory:false）。之后若选区不是「记录在案的矩形经改名映射后的结果」，派发一条只改选区、带 `addToHistory:false` 的事务恢复。覆盖全空矩形（收拢只改选区、depth +0 或 +1）与 >500ms 分裂（depth +2）。
3. **否则提交**：`undoDepth - depthBefore == 1` 即单个事件覆盖整个会话（去掉 `!doc.eq(preDoc)` 子句）；否则走退路 **ChangeSet 合成重放**（用变基后的净改动拼收拢，不用字符串差异；带 isolateHistory "full" + `recordSelectionAfterEdit`），并落诊断日志。
- **(d) 分两类改写**：改名对账（`applySessionChanges`，appRewrite）**不推迟**，前台与后台会话分支（`src/editor.ts:4025`）都改带 `Transaction.addToHistory.of(false)`——它让内存与已改过的磁盘保持一致，用户的 ⌘Z 绝不能撤它（撤掉正是把旧名字写回磁盘，r1 P1-1 同源）；这同时消除了「改写被推迟而 revision 已推进」的卡会话保存风险。URL 取标题升级**推迟**（纯装饰、异步、延迟安全），组合结算后 flush，用 `pendingUrlTitles` 现取挂起项再算、不缓存 change；flush 落在提交拍入栈之后、带 isolateHistory "full"；文档在等待期已不兼容变化则安全丢弃；保存 / 退出前尽力冲刷一次，失败只落诊断、照常保存。
- 会话结束条件（穷举，两类分开）：**仍需结算判定**——blur、切标签 / 关标签 / `setState`、结算超时，都在 pending 回读清空后只跑一次提交 / 取消判定；**直接放弃、不判定**——外来改文档事务（trustedLoad、backupRestore、undo / redo、Lumir 命令），落诊断日志。兜底时限从 compositionend 起算、`view.composing` 为真时不计时；`composition-settle.ts` 的放弃分支回调会话，不得静默 return。

### 14.3 备选与取舍

- **现状 replay（f43e6d77）**：字符串差异 `singleReplace` 整段替换 + 撤销重放。R6-P2-1 位置映射被整段挤到区间边缘、混入改写被并进用户步、R6-P3-1 redo 选区回到映射矩形。**废弃，不保留**（退路统一是 ChangeSet 合成重放，R6-P2-1 不能从退路回来）。
- **ChangeSet 合成 replay**：精确，但要在 undo 栈上面对齐坐标，复杂且仍在 undo/redo 层绕。作为退路保留。
- **history 层（本方案）**：不动 undo/redo，直接在事件合并处对齐，撤销时选区自然回到矩形（事件 startSelection）。改动面最小；代价是 joinToEvent / addToHistory / 会话生命周期的语义边界要靠实验钉死（14.4 / 14.5）。
- **改名对账 addToHistory:false（同层更简）**：history 只记映射不记事件，compose 拍根本并不进来，不需要推迟、不需要冲刷屏障、没有过期坐标。代价：改名对账不再是一个可撤销步骤（行为变化，进 spec delta，报 Alex）。URL 取标题是用户可能想撤的升级，仍按 (d) 推迟。

### 14.4 实验（设计评审 A–G，EditorState + history）

评审实验 `probes/zz-ds14-history-exp.mjs / .out.txt`（只 EditorState + history，按 trace 事务序派发，显式 `Transaction.time` 控间隔，分别装现行 joinToEvent / 默认 / (a)(b) 模型）：

- **A**（现行配置复现 trace）：`collapse:2 s:3 … delMarked:3(空) 是:4`，逐拍与真机一致；第二次 undo 是空操作。
- **A2**（现行取消）：两次 undo 才回原文（先空事件再收拢）。
- **A3**（同序、默认 joinToEvent）：一个事件，一次 undo 回原文与矩形——证明 2→3 根因是 Lumir L3178 规则。
- **B**（(a)(b) 模型）：一个事件，一次 undo 回原文与矩形 `[45,50]`；redo 落 `46-49`（不是提交后光标 46，见 DS14-P2-2）。
- **B2**（(a)(b) 取消）：一次 undo 回原文与矩形；redo 会再清空一次（`45-48`）。
- **C**（首拍晚于收拢 600ms）：退回 `collapse:2 s:3 … 是:4`——`time - prevTime < newGroupDelay` 在 L505 joinToEvent 之前判，joinToEvent 返回 true 也绕不过。间隔 ≥500ms 时收拢与首拍并不成一个事件，由 (c) 的结算不变量校验 + ChangeSet 合成重放接住。
- **D / D2**（全空矩形，收拢只改选区）：收拢不产生事件，`s:2 … 是:3`；提交按两次 ⌘Z 且不回矩形，取消一次 undo 撤错事件。这是 (c) 的不变量校验 + 退路要接住的。
- **E**（master 普通段落先 abc 再拼音提交）：`abc:2 s:3 … 是:4`——普通组合没有非空收拢垫底，每次提交多一个空事件（第二次 ⌘Z 空操作）。**本 change 范围外**。
- **F**（组合结束后的提交拍回读，10 分钟后）：标成精确 `input.type.compose`，无视时间并进旧事件，一次 undo 撤掉两者。**本 change 范围外**。
- **G**（组合中混入 `input.rewrite`）：compose 拍并进改写事件，一次 undo 留下 marked text 残片 sh——master 普通组合今天就有的缺陷，由 (d) 的 addToHistory:false 与 URL 推迟分别覆盖。

### 14.5 风险

- **会话生命周期**（DS14-P1-1）：会话必须放 StateField 并穷举结束条件（14.2）；否则 (a)(b) 的影响面从一次组合扩到整篇文档。改名对账已改 addToHistory:false、不再推迟；被推迟的只剩 URL 取标题（纯装饰），其冲刷失败只落诊断、不拒保存。
- **会话事件变空**（DS14-P1-2）：全空矩形（收拢无字节）与 500ms 间隔都会退回空事件分裂；(c) 已改为「结算时校验 depth+1 且非空，破则不变量走 ChangeSet 合成重放退路」，不再盲调 undo()。
- **joinToEvent 放行过宽**（DS14-P2-1）：(b) 必须只对会话事务豁免 compose.start 规则，保留 329fda90 的列表 marker 语义；配一条反向必红（去掉会话门控即红）。
- **redo 落点**（DS14-P2-2）：提交后 redo 要落在提交后折叠光标——结算提交后调 `recordSelectionAfterEdit`；取消后 ⌘⇧Z 会恢复收拢态（CM 语义：`pop()` 把事件推进 undone，公开 API 无法清空 undone 而不新增撤销步，实验 B2 即此行为），写进 spec delta 作为指定行为。
- **改名对账 addToHistory:false**（DS14-P2-3）：行为变化（⌘Z 不再撤改名），进 spec delta、报 Alex；URL 取标题推迟的 flush 要晚于提交拍入栈、现取挂起项重算、不兼容变化安全丢弃。
- **master 普通组合缺陷（E / F）**：存在、本 change 范围外。14.6 登记，lead 另立项报 Alex（不默认落 backlog）。

### 14.6 测试（A–G 转 EditorState 单测；A3 与 E 反向必红）

- **A3 反向必红**：去掉 Lumir L3178 规则后，trace 事务序并成一个事件（undo 恒 1）。
- **E 反向必红**：master 普通组合提交后存在一个空事件（第二次 undo 空操作），作为那个独立 change 的复现。
- 多行矩形 / 组合形状、不带 keydown 229 的 compositionstart：transactionFilter 在 CM `"input"` 删除落地前改写为收拢（R6-P1-1），两引擎。
- 修饰键 keydown 229 无组合：文档与矩形不变（keydown 挂点已删），两引擎，反向必红。
- 空左上格 `|  | d | 甲 |` 提交 "是" → `| 是 |  | 甲 |` + 折叠光标（P1-2）；全空矩形提交 / 取消、无拍即 Esc（断言会话前那一步仍在栈里）。
- 提交后一次 ⌘Z 回原文与矩形、一次 ⌘⇧Z 回提交且选区是折叠光标（P2-2 / P3）。
- 取消三种情形各测一条：全空矩形先输入再 Esc；全空矩形 Esc 前无任何组合文本（会话前那一步用户编辑必须存活）；首拍间隔 ≥500ms 后 Esc（depth +2，取消算法撤到 depthBefore）。取消后文档与矩形回组合前、撤销栈深度与收拢前相同；redo 恢复收拢态（CM 语义，spec 指定行为）。
- 组合中混入改名对账：⌘Z 不回退改名（addToHistory:false）；混入后 Esc 取消（净改动为空、撤销后原文加改名、矩形是映射结果）；混入后提交触发退路（净改动变基正确、合成重放不抛错）。
- 组合中混入 URL 取标题：flush 后标题升级在、且不与组合同一步撤销。
- 会话结束：结算放弃、组合中 blur、组合中切标签——断言会话已结束、改写已落地、选区重新进 history。
- 原生探针（非机器通道登记为人工观察项）：(1) 矩形上不经输入法 insertText 整句；(2) macOS 听写一句；(3) 不带组合的 keydown 229 后接 insertText。每条断言一次 ⌘Z 回原文与矩形、表结构不变。
