# Proposal: 表格选区按形状编辑——跨 cell 选区升级为 cell 矩形，线性内容不变

- Change ID: propose-table-selection-shape-dec09
- 日期: 2026-12-09
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 关联 ADR: [ADR 0009](../../../../docs/adr/0009-selection-shape-principle.md)（accepted）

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

- **新增「选区形状：线性范围与 cell 矩形」**：形状只从源码结构派生（不读 DOM），且是全函数——行首 / 行尾管道之外与 `> ` 前缀上的端点先钳进该行首格 / 末格，钳后两端在同一行、同一格、都落在格内时是线性（例如格内 `⌘⇧→` 选到这一格文字末尾），钳后区间随即归一进编辑器选区，既有线性路径因此无需逐个接管，其余（分隔行上的端点、不同格、不同行）都是 cell 矩形（可为 1×1）；跨表格边界是「线性 + 整行」组合，完整包住整张表仍是线性（被包住的表整格着色）；选中呈现等于形状（整格着色，任何形状的选中呈现都落在被覆盖盒子之内，不再有整窗选中带）；容器链（引用 / 列表里的表）与只读会话同一口径。
- **新增「cell 矩形选区上的编辑」**：键入进左上格、其余格清空；删除只清空内容；Enter 只消费；粘贴一段文字写进每个被覆盖的格，粘贴 TSV / HTML 表格从左上角写、块比选中范围大则整次拒绝，管道符自动转义；图片粘贴拒绝、URL 当作格值；复制 / 剪切写 TSV + HTML 表格；IME 组合先收拢再交回输入法；未列出的原生输入一律拒绝；向短行补出的空列写入时追加缺失的 cell；dispatch 前用同一 lezer GFM 解析器做结构后置校验，首尾无竖线的行被清空首格 / 末格时只给该行补竖线（裁决点 10），校验不过整次拒绝；事务层 `transactionFilter` 拒收碰到所涉表、又不带矩形编辑标记的写入（兜住 CodeMirror 自己的拖放、剪切、粘贴路径；表外写入照常落地；豁免按 `trustedLoad` / 新增的 `backupRestore` 点名，撤销重做以 `filter: false` 天然绕过），矩形上禁止拖走；每个动作一个撤销步。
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

- 不做表格结构命令：加删行列、移动行列、合并单元格不在本 change。选区编辑不改被部分覆盖的表的行数与列数，做不到时整次拒绝（被完整包住的表随选区整表删除，与今天相同）。
- 不改 harness 的摘录：摘录原文仍取选区的源码切片——「摘录失锚降级」的第二层靠原文在文档里做全文搜索，TSV 文本搜不到（`openspec/specs/harness/spec.md:1073`）。已知缺口：列矩形的源码切片会带上矩形外的格（design.md §12），提议另立 change。
- 不改全屏遮罩里的选区（遮罩是只读快照上的原生选区，「全屏遮罩内的文本可选中可复制」不变）。
- 不改块级复制（`block.copy` 与复制钮仍复制整张表的源码）。
- 不改 `⌘A`（仍选整篇文档，形状为线性范围）。
- 不引入多光标（`EditorState.allowMultipleSelections` 保持关闭；矩形不是多区间选区）。
- 不处理 cell 内对齐空白的去留：cell 内线性选区包含对齐空白时按源码精确删除（今天 chromium 下 `cx ` 被替换成 `Q` 得 `| Q| d |`），结构不受影响，本 change 不改。

## Impact

- 影响的 specs：`editor-live-preview`（新增 2、修改 6）、`keymap-commands`（修改 5）。url-paste、clipboard-image-paste、harness 的相邻条款核对后不改（design.md §3.3）。
- 影响的代码 / 系统（概述）：新增纯函数模块派生选区形状（与 `src/cell-geometry.ts` 同层、同一份表格模型）；选区绘制改由形状驱动（表格行不再用 CodeMirror 的线性选中带）；`src/editor.ts` 的原生输入闸门、粘贴 / 复制 / 剪切处理、扩选命令；`src/keys.ts` 新增四条命令与四条 `⇧` 方向键绑定（命中条件在 `src/main.ts` 的 `commandGate`）与对应文案条目；独立对照模型、视觉场景、真机场景 266 / 266p 的期望迁移（design.md §9）。
- 关联约束：ADR 0003 §3（不改写源文件格式：编辑只改被覆盖 cell 的内容区间，对齐空白与管道符逐字节保留）；ADR 0002 §6（形状判定只看选区两端所在的表，不扫全文档）；合同先行规则（[rendering-defect-contract-first.md](../../../../docs/process/rendering-defect-contract-first.md)：绘制与编辑各有不变量与属性测试，见 design.md §6）。
- ADR：需要（选区的产生者与消费者横跨 keymap-commands、editor-live-preview、url-paste、clipboard-image-paste、harness 五个 capability，并改变「部件无关」这条跨切面不变量的含义），见 design.md §10。本提案附 [ADR 0009](../../../../docs/adr/0009-selection-shape-principle.md)（accepted）。

## 节点 1：提案评审（2026-12-10 已裁决）

**裁决日期**：2026-12-10 07:34。

**裁决原话**：「全按推荐。」（十个裁决点）；「修。」（存量缺陷：无首尾竖线的表里折叠光标逐字删空首格会错列）。

十个裁决点均取推荐项，逐点与全文理由见 [design.md](design.md) §11：

1. 打字进哪一格 → 左上角那一格（推荐）。
2. 粘贴一段文字到多格 → 每格都填同一段（推荐）。
3. 从表格外选进表格 → 被选到的整行内容清空、表格保留（推荐）。
4. 复制多格的格式 → Tab 分格、换行分行（推荐）。
5. 粘贴的格子比选中范围大 → 整次拒绝并提示（推荐）。
6. 删除之后 → 几个空格子仍然选中（推荐）。
7. 在格子里三击 → 选中这一格的文字（推荐）。
8. 在格子里打 `|` → 自动写成 `\|`（推荐）。
9. ADR 0009 是否接受 → 接受（推荐）；ADR 0009 状态由 proposed 转 accepted，docs/adr/README.md 索引同步。
10. 首尾没有竖线的表清空首格或整行 → 只给受影响的那一行补一根竖线（推荐；ADR 0003 §3 之下的显式例外）。

**复议（2026-12-10 09:18–09:38）**：Alex 提出「可逆的格式问题不替用户纠正、简短告知、由用户决定」，lead 对照同类产品（Obsidian 1.7 表格编辑器处理竖线转义、mori 只改编辑过的那一行、Typora 整理源码须用户手动触发）后给出 A / B 两案。Alex 原话「我选择 A」：十个裁决点维持原裁决，并确立编辑意图原则——意图能从用户看到的东西里明确看出时准确执行（裁决点 8、10），看不出时不猜、告知、由用户决定（裁决点 5），用户没碰的内容永远不动。原则写入 ADR 0009 Decision 8；ADR 0003 第 3 条加例外注记（tasks 0.6，Alex 已过目）。

**再议（2026-12-10 09:40 后）**：Alex 收回「告知用户」：「不猜，照写。但不提示了。我想了想，每次提示其实有些干扰用户的。我撤回之前说的告知用户的观点。」据此：意图看不出时按字面操作执行、不提示（例：行尾管道之外键入照写，维持现状，不立项）；编辑结果一律不另加提示。lead 指出裁决点 5（粘贴块大于选区）无法照写、去掉提示会像失灵，给出 A 保留该处提示 / B 静默裁剪 / C 静默加行加列，Alex 原话「采纳你推荐的 A」：裁决点 5 维持「整次拒绝 + 一句话说明两边行列数」。ADR 0009 Decision 8 同步改写。

**存量缺陷「修。」**：无首尾竖线的表里，折叠光标逐字删除首格字符会把该行读错列——不再另立 change，并入本 change：
折叠光标在无首尾竖线表 cell 内的 Backspace / Delete / ⌃H / ⌃D 单字符删除路径 SHALL 过同一结构后置校验（tasks 6.1c）与
同一逐行补竖线（tasks 6.1e；delta「表格 cell 内的原生键入与单字符删除」新增场景）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支 `impl-table-selection-shape-dec10`，tip `7f23f368`（含 master）；实现面评审 `b328bafa`） | 提交序列见 tasks.md 各条；s14-code-r7 clean 绑 `b328bafa`；`7f23f368` 为与 master 的合并提交（见要件 2） |
| released | 否：本批不打包 | — |
| machine PASS | 是（视觉档唯一红项为存量 oracle 时序 flake；perf 经 standing decision 豁免） | gate quick `GATE RESULT: 14/14 PASS（SKIP 0）` exit 0（tip `7f23f368`，合并 master 后由编排方复跑；日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/gate-quick-final.log`）；gate visual `GATE RESULT: 15/16 PASS（SKIP 0）` exit 1（tip b4e77b44；唯一红 `editing-oracle.spec.ts:1099` webkit IME settle 64ms>60，master 存量 flake：master 2/20 vs 分支 1/20，方法见 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/ime-oracle-dec11/report.md`）；IME / 表格 13 spec 在 b328bafa 上 `283 passed / 1 skipped`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/ime-specs-b328bafa.log`）；像素层其余 `2465 passed`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/gate-visual-6.log`） |
| native PASS | 是：8/8 自动场景 PASS；266g 系统拼音、266i Chatterfly、266h 全空 + 两行矩形 PASS；提交后光标在 b328bafa 上由 266h run5 复核 PASS | `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-11-table-selection-native-3/run.log`（18:54–18:58，8/8 PASS）；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-11-table-selection-native-3/266h-run5/`（2026-12-11 22:58 起，tip `b328bafa`：全空矩形提交 head/anchor 65、一次 ⌘Z、Esc 取消；两行矩形提交 + 一次 ⌘Z）；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-11-table-selection-native-3/266h-run4/266h.log`（21:33）；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-11-table-selection-native-3/266g-pinyin/266g.log`、`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-11-table-selection-native-3/266i/266i.log` |
| archived | 是 | 归档提交 `2ec295f6`；`--archived` PASS（11 条 MODIFIED / 193 段 / 0 丢段），读数见下「归档后」 |

**五要件（归档前）**

1. **方案已批准**：节点 1 Alex 2026-12-10 07:34「全按推荐。」（十个裁决点全取推荐）+「修。」（无首尾竖线表里折叠光标删空首格错列的存量缺陷并入本 change）；复议「我选择 A」；再议「不提示了」「采纳你推荐的 A」。实现期裁决原话：2026-12-10 m133 基线「更新。」；2026-12-11 11:20「IME 矩形一次撤销 / Esc 恢复为必须」（Alex）；2026-12-11 12:58 改名对账不进撤销史「同意。」（同轮 master 普通组合 E/F「修」→ 另立 `fix-ime-undo-grouping-dec11`）；2026-12-11 17:50「继续前进」（表格 change 范围冻结，URL 取标题推迟保留并标「范围外顺手修复」）。实现期未静默扩 scope；唯一的范围外代码见下「范围外顺手修复」。
2. **独立 reviewer**：
   - 实现评审 `review-r1.md`：r1 changes-requested @ `f71703d8` → r1-delta clean @ `c77799d6` → r1-delta2 changes-requested @ `3480d5b9` → r1-delta3 clean @ `0c466237` → r1-delta4 changes-requested @ `eea30541` → r1-delta5 changes-requested @ `f43e6d77`（两条 P1：多行矩形 / 组合形状缺组合起点会被按源码删表、左上格为空时 IME 提交被判成取消）——据此回设计，见下。
   - 设计评审 `design-review-s14.md`：r1 revise @ `2b135922` → r2 revise @ `afaa3298` → r3 revise @ `020862f2`；r3 唯一阻塞项 DS14-R3-P1-1（取消规则在改写中被删，design.md:601 一处文字修订）+ P3-1（先判取消再判提交），评审注明「修完（连同 DS14-R3-P3-1）可以直接按 approve 处理，不需要再派整轮复审」；`8c17af9a` 按此修订（先判取消、撤到 depthBefore、恢复矩形选区）。
   - 代码评审 `review-s14-code.md`：r1 changes-requested @ `b8a588f9` → r2 changes-requested @ `2fc13ebe` → r3 changes-requested @ `6901c21f` → r4 changes-requested @ `690dd835` → **r5 clean @ `7df9eff7`**（合并条件：266h P3 两行矩形原生通过）→ **r6 clean @ `b4e77b44`**（合并条件同上；266h P3 原生已 PASS）→ **r7 clean @ `b328bafa`**（关闭 tip 偏差：评审原文「重放预校验放在 `undoMarked` 之前，抛错与不一致都在撤销之前放弃并保留提交态…结合编排方报告的 266h 原生全 PASS，可以归档」；IME 三文件 31/31、PROBE-5e 反向必红成立）。
   - 评审文件与复跑日志：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/impl-table-selection-shape-dec10/`。
   - **tip 收口**：s14-code-r7 clean 绑实现 tip `b328bafa`（上一条），评审原文写明「可以归档」；分支 tip `7f23f368` 是与 master 的合并提交（无实现面改动），合并后机器读数见 machine PASS 行（gate quick `14/14 PASS`，日志 `group9/gate-quick-final.log`）。
3. **tasks 完成**：全部勾选。第 8 组 8.4 的反向必红已跑（A / C / D / E 判红、恢复后绿；B-paint 在真机无区分度、只在视觉层判红，已知）；「提交后光标落在提交文本末尾」（S14C-R5-P3-2）于 2026-12-11 22:58 起在 tip `b328bafa` 上由 266h run5 复核 PASS（全空矩形提交 head/anchor 65、一次 ⌘Z、Esc 取消；两行矩形提交 + 一次 ⌘Z）。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。perf resident-memory 254.66MB 经 Alex 2026-12-10「不排。因为偏差并不大，< 20MB，< 10ms」的 standing decision（`docs/specs/standing-decisions.md`）覆盖；视觉唯一红项按「失败与 finding 归类」计**测试 oracle 缺陷 / 环境 INVALID**（负载敏感阈值），不计产品 FAIL。native 证据目录：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-1[01]-table-selection-native*/`；提交后光标复核 `.../2026-12-11-table-selection-native-3/266h-run5/`（`b328bafa`，1/1 PASS）。
5. **规格对账（归档前读数）**：editor-live-preview 2 条 ADDED + 6 条 MODIFIED、keymap-commands 5 条 MODIFIED；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 输出 `Totals: 44 passed, 0 failed (44 items)`、退出码 0（tip `7f23f368`，合并 master 后；`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/openspec-validate-final.log`）；`scripts/docs-check.sh` 输出 `docs-check: PASS（…）`、退出码 0，其中 `openspec-archive-check: PASS（扫过 29 份 delta，43 条 MODIFIED，对比 910 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/docs-check-final.log`）；归档跟踪队列：`docs/backlog.md` 已落本 change 一条（唯一）。

**范围外顺手修复（保留并标注）**：URL 取标题推迟扩到任意组合期（提交 `402e94a5`，普通段落组合也覆盖）——修的是 master 既有缺陷（design §14.4 G 条 / S14C-P3-1 的「扩推迟条件」选项），不在本 change 的承诺面内；Alex 2026-12-11 17:50「继续前进」批准保留。master 普通组合的撤销分组缺陷（设计实验 E / F）另由 change `fix-ime-undo-grouping-dec11` 承接，不混入本 change 的验收面。

**已知限制**

- IME 组合提交的半角 `|` 不转义（tasks 6.2 已知边界；组合期不改写事务）。
- 零宽空 cell（`||`）仍保留插入点 `EmptyTableCellWidget`；非零宽空 cell 已改为格内真实文本位置（tasks 6.5a）。
- 真机反向必红 B-paint（绘制回落为线性带）在 WKWebView 上无区分度，只在视觉层判红（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-10-table-selection-native-2/red-B-paint.log` mutant exit=0，期望非 0）。
- `editing-oracle.spec.ts:1099`（webkit IME settle 64ms>60）是 master 存量 flake，负载下复现（master 2/20 vs 分支 1/20），不归因本 change；判据与方法 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/ime-oracle-dec11/report.md`。
- `.local` 证据随清理轮换；本记录指针在写作时（2026-12-11）可 `ls`，清理后按 workflow「证据可复核性」加「原证据已清理，当前不可复核」限定语。

**归档后** — 2026-12-11：

- 归档提交：`2ec295f6`（父提交 `06665c36`）；归档目录 `openspec/changes/archive/2026-12-11-propose-table-selection-shape-dec09/`，并入后的 living spec `openspec/specs/editor-live-preview/spec.md` / `openspec/specs/keymap-commands/spec.md` 一并提交。
- 包装器输出（`node scripts/openspec-archive.mjs propose-table-selection-shape-dec09`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 2 added`、`~ 6 modified`）；`keymap-commands: update`（`~ 5 modified`）；`Totals: + 2, ~ 11, - 0, → 0`；`Change 'propose-table-selection-shape-dec09' archived as '2026-12-11-propose-table-selection-shape-dec09'`；`openspec-links: PASS（校验 762 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/archive-wrapper.log`。
- 修链读数：`归档后修链 5 处（扫过 5 篇 Markdown / 11 条相对链接）`——`design.md:4`、`design.md:371`、`proposal.md:6`、`proposal.md:64`、`proposal.md:65` 的 `../../../docs/…` → `../../../../docs/…`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-11-propose-table-selection-shape-dec09：11 条 MODIFIED，对比 193 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-11；日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/archived-audit.log`）。
- 归档后门禁：`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 43 passed, 0 failed (43 items)`，退出码 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/openspec-validate-archived.log`）；`scripts/docs-check.sh` → `docs-check: PASS`，退出码 0，归档对账 `扫过 27 份 delta，32 条 MODIFIED，对比 717 段，无静默丢段`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/impl-table-selection-shape-dec10/group9/docs-check-archived.log`）。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview` / `keymap-commands`，无新建 living spec）。
