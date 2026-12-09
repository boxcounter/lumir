# Proposal: 表格选区按形状编辑——跨 cell 选区升级为 cell 矩形，线性内容不变

- Change ID: propose-table-selection-shape-dec09
- 日期: 2026-12-09
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 关联 ADR: [ADR 0009](../../../docs/adr/0009-selection-shape-principle.md)（proposed，随本提案一并送裁）

## Why

2026-12-09 Alex 在安装版上用真实键盘复现：表格行 `| cx | d |`，光标在 `c` 前按三次 `⇧→`，整个编辑区被涂成选中色；接着键入 `Q`，文件里写成 `| Q d |`——一根隐藏的管道符被删，这一行少了一列。

同一现象已在本机用 Playwright 复现（合成 fixture，chromium 与真机同款 UA 的 WebKit 各跑一遍，读数见 [design.md](design.md) §1）：

- WebKit 下第三次 `⇧→` 让选区变成 `[67,71)` = `cx |`（跨过隐藏管道符），CodeMirror 选区层画出一块 716 × 33,554,428 px 的选中带；键入 `Q` 后该行为 `| Q d | 甲 |`。
- chromium 与 `⌃⇧F`（Lumir 自己的扩选命令）在第四次按键时落到同一位置，同样画出 33,554,428 px 高的选中带。缺陷不是 WebKit 专属，也不是原生 `⇧→` 专属。

根因是现行合同彼此冲突，而不是某一处实现写错：

- 折叠光标在 cell 里时，键入与删除保护管道符（「表格 cell 内的原生键入与单字符删除」，`openspec/specs/editor-live-preview/spec.md:1986`；keymap-commands「表格 cell 的删除边界」，`openspec/specs/keymap-commands/spec.md:282`）。
- 非空选区一律按源码字节精确编辑（「跨渲染隐藏区的非空选区编辑」，`editor-live-preview/spec.md:1951`），它的两条表格场景（`:1959`、`:1973`）明文要求跨 cell 选区删掉管道符：前者期望 `| |\n`，后者期望 `| Qd |`。
- 选中呈现由 CodeMirror 的选区层按「文本行」测量（「live preview 装饰层」的选区可见范围合同，`editor-live-preview/spec.md:28`），而 grid 表格行是二维的：端点落在隐藏管道符旁的零宽位时坐标退化（`coordsAtPos` 返回全零矩形，本仓 keymap-commands `:150` 已登记这一现象），选中带于是铺满整窗。

两条规则在 cell 边界上相撞：同一个「删掉一个字符」，光标在 cell 里时不许删管道符，选区跨 cell 时又必须删。用户看见的是两个格子，合同处理的是一段源码字节。

Alex 要求「写方案。」，并点名两个问题：这个原则是统一还是碎片化；会不会破坏段落、列表、引用。两个问题的回答在 [design.md](design.md) §2，结论先写在这里：

- **统一**。今天实际上有三套互相打架的规则（cell 内折叠光标、cell 内删除命令、非空选区）；改后只有一个原则——选区有形状，编辑只作用于形状覆盖的内容——由一个函数派生出两类形状，每类各一套编辑语义，冲突点（跨 cell）不再归源码精确规则管。代价如实写：表格成为一类单独的形状，这是真实的特例，理由是它渲染出来就是二维的；ProseMirror 的表格插件也是同一种二分（`TextSelection` 与 `CellSelection`，[源码](https://github.com/ProseMirror/prosemirror-tables/blob/master/src/cellselection.ts)）。
- **不破坏段落、列表、引用**。选区两端都不在 grid 表格里时，形状恒为线性范围，编辑结果与现行源码精确口径逐字节相同；`⇧` 方向键只在光标处于表格里时才由 Lumir 接管，表格外继续走原生。唯一会变的线性场景是「从段落选进表格」：今天这种选区按源码删除会把表格删坏，改后表格里被选到的整行只清空内容、表格保留（裁决点 3）。

## What Changes

editor-live-preview：

- **新增「选区形状：线性范围与 cell 矩形」**：形状只从源码结构派生（不读 DOM）；同一 cell 内是线性范围，跨 cell 是 cell 矩形，跨表格边界是「线性 + 整行」组合，完整包住整张表仍是线性；选中呈现等于形状（整格着色，任何形状的选中呈现都落在被覆盖盒子之内，不再有整窗选中带）；容器链（引用 / 列表里的表）与只读会话同一口径。
- **新增「cell 矩形选区上的编辑」**：键入进左上格、其余格清空；删除只清空内容；Enter 只消费；粘贴一段文字写进每个被覆盖的格，粘贴 TSV / HTML 表格从左上角写、块比选中范围大则整次拒绝，管道符自动转义；图片粘贴拒绝、URL 当作格值；复制 / 剪切写 TSV + HTML 表格；IME 组合先收拢再交回输入法；未列出的原生输入一律拒绝；向短行补出的空列写入时追加缺失的 cell（唯一新增字节的情形）；每个动作一个撤销步。
- **修改「跨渲染隐藏区的非空选区编辑」**：限定为线性形状；两条表格场景迁移为 cell 矩形期望；新增「线性内容不随形状原则改变」场景；「部件无关」条款改写为「删除粒度只由源码结构派生的形状决定」（design.md §7）。
- **修改「表格 cell 内的原生键入与单字符删除」**：非空选区的归属指向两条新规则；cell 里键入 `|` 写成 `\|`（裁决点 8）；cell 内粘贴多行文字把换行写成空格，粘贴格子块从该 cell 起整格覆盖。
- **修改「live preview 装饰层」**：选区触及与选区可见范围都按形状读；矩形覆盖的 cell 不显露源码。
- **修改「Enter 换行与自动缩进」**：grid 条的「非空选区只消费」覆盖 cell 矩形与跨边界选区（行为不变，措辞对齐）。
- **修改「指针选区的语法包裹外扩」**：cell 内三击只选该 cell 的内容（裁决点 7）；跨 cell 指针选区不进外扩。
- **修改「编辑状态迁移矩阵与独立对照模型」**：选区维加入 cell 矩形与跨边界选区，高风险族加第 ⑦ 族；对照模型自带最小表格切分独立算矩形期望。

keymap-commands：

- **修改「shift-extend 扩选」**：grid 表格里 `⌃⇧F/B` 越过 cell 内容边缘即升级为矩形、矩形态每步一格，`⌃⇧A/E`、`⌥⇧F/B`、`⌃⇧N/P` 的矩形态口径；`⇧` 方向键绑到四条新命令 `editor.table-extend-*`，只在 head 所在行是表格行时命中（命令级命中条件），表格外交回原生；「选区呈现只由 `drawSelection()` 绘制」限定为线性形状。
- **修改「编辑器光标命令的硬化底座」「Emacs 编辑键」「kill 与 yank」「表格 cell 的删除边界」**：cell 是编辑原子的口径延伸到扩选；`⌃D/⌃H/⌃K/⌥D/⌥⌫` 在矩形上清空内容、`⌃T` 不动、`⌃G` 折叠矩形、`⌃Y` 按粘贴口径。

逐条审计（每条 requirement / scenario 的去向与行号）见 [design.md](design.md) §3。

## Non-goals

- 不做表格结构命令：加删行列、移动行列、合并单元格不在本 change。选区编辑永远不改行数与列数。
- 不改 harness 的摘录：摘录原文仍取选区的源码切片——「摘录失锚降级」的第二层靠原文在文档里做全文搜索，TSV 文本搜不到（`openspec/specs/harness/spec.md:1073`）。已知缺口：列矩形的源码切片会带上矩形外的格（design.md §12），提议另立 change。
- 不改全屏遮罩里的选区（遮罩是只读快照上的原生选区，「全屏遮罩内的文本可选中可复制」不变）。
- 不改块级复制（`block.copy` 与复制钮仍复制整张表的源码）。
- 不改 `⌘A`（仍选整篇文档，形状为线性范围）。
- 不引入多光标（`EditorState.allowMultipleSelections` 保持关闭；矩形不是多区间选区）。
- 不处理 cell 内对齐空白的去留：cell 内线性选区包含对齐空白时按源码精确删除（今天 chromium 下 `cx ` 被替换成 `Q` 得 `| Q| d |`），结构不受影响，本 change 不改。

## Impact

- 影响的 specs：`editor-live-preview`（新增 2、修改 6）、`keymap-commands`（修改 5）。url-paste、clipboard-image-paste、harness 的相邻条款核对后不改（design.md §3.3）。
- 影响的代码 / 系统（概述）：新增纯函数模块派生选区形状（与 `src/cell-geometry.ts` 同层、同一份表格模型）；选区绘制改由形状驱动（表格行不再用 CodeMirror 的线性选中带）；`src/editor.ts` 的原生输入闸门、粘贴 / 复制 / 剪切处理、扩选命令；`src/keys.ts` 新增四条命令与四条 `⇧` 方向键绑定（命中条件在 `src/main.ts` 的 `commandGate`）与对应文案条目；独立对照模型、视觉场景、真机场景 266 / 266p 的期望迁移（design.md §9）。
- 关联约束：ADR 0003 §3（不改写源文件格式：编辑只改被覆盖 cell 的内容区间，对齐空白与管道符逐字节保留）；ADR 0002 §6（形状判定只看选区两端所在的表，不扫全文档）；合同先行规则（[rendering-defect-contract-first.md](../../../docs/process/rendering-defect-contract-first.md)：绘制与编辑各有不变量与属性测试，见 design.md §6）。
- ADR：需要（选区的产生者与消费者横跨 keymap-commands、editor-live-preview、url-paste、clipboard-image-paste、harness 五个 capability，并改变「部件无关」这条跨切面不变量的含义），见 design.md §10。本提案附 [ADR 0009](../../../docs/adr/0009-selection-shape-principle.md)（proposed）。

## 待 Alex 裁决

九个裁决点，每个都给了推荐项，全文与理由见 [design.md](design.md) §11；delta 按推荐项起草：

1. 打字进哪一格：左上角那一格（推荐）/ 开始选的那一格 / 最后选到的那一格（prosemirror-tables 的做法）。
2. 粘贴一段文字到多格：每格都填同一段（推荐；prosemirror-tables 与 Typora 同此，草稿原推荐「只进第一格」，读到参照后改了）/ 只进第一格、其余清空。
3. 从表格外选进表格：被选到的整行内容清空、表格保留（推荐）/ 整张表一起删 / 选区停在表格边上。
4. 复制多格的格式：Tab 分格、换行分行（推荐）/ Markdown 表格文本。
5. 粘贴的格子比选中范围（或光标格往右下的剩余部分）大：整次拒绝并提示（推荐）/ 截掉多出的部分并提示 / 自动加行加列。
6. 删除之后：几个空格子仍然选中（推荐）/ 光标回到第一格。
7. 在格子里三击：选中这一格的文字（推荐）/ 选中整行源码（现状）。
8. 在格子里打 `|`：自动写成 `\|`（推荐）/ 原样写入（现状，表格会变形）。
9. ADR 0009（选区形状原则）是否接受：接受（推荐）/ 不接受，只把规则留在两份 spec 里。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 提案阶段，未进入实现 |
| released | 否 | 提案阶段 |
| machine PASS | 否 | 提案阶段；本提案自身的 `openspec validate --all --strict` 与 docs-check 读数见 tasks.md 0.x |
| native PASS | 否 | 提案阶段 |
| archived | 否：待归档 | — |

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。
