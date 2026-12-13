# Proposal: 列表续行的行首空白始终可见，按源码列显示宽度对齐（方案 A）

- Change ID: `show-list-leading-whitespace-dec12`
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 一句话先看懂

现在，列表项下面的续行（不带 `-` / `1.` 的那几行）如果行首有空格，编辑器会把这些空格藏起来，再把文字整体推到该项正文的位置。藏起来的空格光标照样会经过、删除照样会删，但屏幕上看不出任何变化。Alex 报告的现场就是它：`3. C` 删掉 `3.` 之后只剩 ` C`，这 1 个空格被藏掉，`C` 被推到上一个二级项 `bb` 的正文列；此时在行首按 Ctrl-D 删的是一个看不见的字符。

改完以后，这些行首空白一律显示出来，编辑器只调整每个空白的显示宽度来对齐：缩进恰好等于该项正文起点列（标准写法，也是按 Enter 续行时编辑器自己写出的缩进）的行，文字位置与今天完全相同；缩进少的行按比例落在正文左侧，缩进多的行往右多出几格。Alex 会看到的不同：非标准缩进的续行不再被「吸」到正文列；光标停在这些行的行首时画在行的左缘，按 Ctrl-F 会一格一格走过空白（今天一步跳过）；删掉一个行首空格，文字就往左挪一格。

## Why

- **缺陷**：`docs/specs/lists.md` 的 L1 / L2 按「行首有没有空白」分叉。L2 对带缩进的续行用 `Decoration.replace` 隐藏行首空白并施加 `--lp-list-body`（`src/preview/lists.ts` 的 `listLineRender` 第 350 行与 `build()` 第 1435–1437 行）。隐藏区间没有显露路径，光标停在行首时画在文字起点，与「光标在正文起点」画在同一 x。WKWebView 探针实测：3 空格续行第 0 列与第 3 列的光标 x 分别为 407.1 / 406.9px；在 ` C` 行首按 Ctrl-D，`C` 的 x 从 438.79px 直接跳到 382px，删前删后屏幕上的空白数量都看不见（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/list-whitespace-grid-probe-dec12/README.md` 的 2c、2d 节）。`lists.md` 已知边界第 1 条早已把「lazy 行带 1–3 个空格缩进」登记为未覆盖。
- **Alex 已裁决的原则（2026-12-12，采纳方案 A）**：编辑层里语法字符可以被渲染替换（光标触及时显露），非语法字符始终可见；列表项内非 marker 行的行首空白是非语法字符，MUST NOT 隐藏；对齐只能通过改变可见字符的显示宽度实现。
- **方案 A 已经过真机探针**（分支 `probe-list-whitespace-grid-dec12`，永不合并）：45 个光标停靠点 head 全部落在目标列；134 次真实单击全部落在最近的列边界；Ctrl-F / Ctrl-B 逐格移动、无跳步；三档深度的标准缩进续行与本项正文的偏差为 0.00 / −0.01 / −0.01px；软折行第二屏行落在本项正文列，满足现有合同。对照图：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/list-whitespace-grid-probe-dec12/zoom-depths.png`、`zoom-caret.png`。
- 按渲染缺陷合同先行规则（`docs/process/rendering-defect-contract-first.md`），本 change 先改合同（L1 / L2 合并为一条按方案 A 的不变量，L5 / L6 改写），再配不变量级属性测试。

## What Changes

1. **新增不变量「列表项段落行的行首空白可见与列映射几何」**（`editor-live-preview` ADDED，同名 requirement；专项合同 `docs/specs/lists.md` 的 L1 合并重写，修订稿见 design §6）。适用行：不在引用 / callout 里、不是项首行、内容被语法树解析进某个列表项段落的行（真续行、任意缩进的 lazy 续行、项内第二段）。设 k = 所属项 marker 行的正文起点列，B = 该项正文的显示 x，u = 该深度的网格单位；第 c 列的 x：c ≤ k 时 c × B / k，c > k 时 B + (c − k) × u。行首空白全部可见、每列一个光标停靠点；软折行屏行落在本行文字起点。
2. **回归保证**：缩进恰为 k 的续行、无缩进的 lazy 行、项首行（marker 行），文字 x 与修订前逐值相同（容差 0.1px）。
3. **导航与输入改写**（`lists.md` L5 / L6 改写）：这些行不再有隐藏区间，水平移动逐字符走过行首空白，不再有原子步；这些行上的位置不再是「列表内容起点」，普通输入与 IME 走普通文本路径。
4. **living spec 同步**：MODIFIED「Markdown 渲染保真」（已知边界「其一」改写：顶层已修，容器内仍按旧口径，两者不再一致）与「嵌套列表悬挂缩进的内容列递推」（内容列 B 的角色改述：项首行正文起点，也是续行列映射的锚点）。`docs/specs/editor-caret.md` C6 删去「续行行首缩进」一类（修订稿见 design §7）。
5. **实现手段**（design §3，评审 r1 后重做）：行首空白字符按自然宽排版，每个字符两侧各插一个不可编辑、无文本的定宽间隙，两半之和 = 目标列宽 − 页面实测自然宽（canvas 读数偏 0.2px，不能用）；tab 先以 `tab-size: 0` 归零再由间隙补足；宽度按 1/64px 布局单位量化；行上 `padding-inline-start` 加负 `text-indent` 做悬挂。探针的字距手段被放弃：字距会让光标处的新键入与输入法候选一起被拉宽。行首空白只认空格与 tab。`src/enter-indent.ts` 不改。

## Non-goals

- **(a) 引用 / callout 相关行的空白**：列表在引用里（`> - a` 下接 `>   b`）、引用在列表项里（`- a` 下接 `  > q`）的行首空白，本 change 一律不动，仍按今天的隐藏口径。`>` 后一个分隔空格属标记、其余为非语法字符，同一原则适用，另立 change。Alex 报告的现象在引用内的同形列表上仍会出现，直到那个 change 落地。
- **(b) 裸 marker 判定分叉**：`- a` 下一行 `  2. x`（缩进恰等于项内容列）渲染按真续行、Enter / Backspace 却按裸 marker 处理，违反 `lists.md` B1。不在本 change，另立 change。
- **(c) 列表项里的非段落块**：围栏 / 缩进代码块、表格、块级公式、HTML 块、标题行的项缩进，由「Markdown 渲染保真」(j) 的容器前缀口径管（隐藏，光标驻留时显露），本 change 不动；同一原则是否也适用，建议与 (a) 同批立项。
- **(d) 只含空白的行**：今天与改后都按自然宽显示。已知后果：在续行末尾按 Enter，新行先只有 k 个空格，光标停在自然宽位置（深度 1 有序项约 11.4px），键入第一个字后才落到正文列（25.2px）——这是今天就有的跳动，本 change 不改，建议另立 finding 处理。
- 不改项首行（marker 行）的任何几何，不改嵌套增量 = 1 个单位的裁决（方案 B 推翻该裁决，不做）。
- 不改 Enter / Backspace / Tab / Shift-Tab 的命令语义，不改 `src/enter-indent.ts`。
- 不改写源文件（ADR 0003 §3），不改视口增量构建（ADR 0002 §6）。

## 行为变化（Alex 会注意到的）

| 场景 | 今天 | 改后 |
|---|---|---|
| 缩进恰为项正文列的续行（含 Enter 续行写出的） | 文字在正文列 | 不变（逐值相同） |
| 缩进少于项正文列（如 Alex 现场的 ` C`） | 文字被推到所属项正文列 | 按比例落在正文左侧，空白可见（` C` 约 9.5px，见 design §2.3） |
| 缩进多于项正文列 | 文字被拉回正文列 | 多出的每列往右 1 个单位（深度 1 约 8.4px） |
| tab 缩进的续行 | 文字在正文列 | tab 按 4 列算；`- a` 下的 `\tcont` 比正文右 2 个单位 |
| 任务项按 CommonMark 写的 2 空格续行 | 文字在任务正文列 | 落在任务框下方（裁决 2 = T1） |
| 光标在续行行首 | 画在文字起点，看不出在行首 | 画在行左缘 |
| Ctrl-F / → 经过行首空白 | 一步跳过 | 一格一格走 |
| 行首 Ctrl-D / Delete / ⌃H | 屏幕无变化 | 文字左移一格 |
| 文字起点按 Backspace | 上游命令删掉整段缩进（文字跳到上一层） | 不变；改后能看见一次删了几个空格 |
| 光标停在行首空白中间按 Backspace / Enter | 到不了这些位置（原子步） | 沿用上游命令：Backspace 可能一次删 2 个以上空格，Enter 插空行并重写本行缩进 |
| 在续行正文起点用输入法打中文 | — | 候选按正常宽度显示、从正文起点开始，提交后文字不跳 |
| 全角空格（U+3000）开头的续行 | 被当作缩进隐藏 | 是正文字符，按自然宽显示 |
| 选中续行行首 | 行首无高亮 | 行首空白一起高亮；复制内容与今天相同（本就含空格） |
| 辅助功能 / 编辑器 AX 文本 | 续行不含行首空格 | 含行首空格 |
| 引用 / callout 里的列表、列表项里的代码块 | — | 不变 |

## 裁决点（2026-12-12 已裁，均采纳推荐）

详细背景、数值与代价见 design §8。

- **裁决 1 不属于任何列表项的带缩进行怎么显示（已裁：A）**。起因：方向第 4 条按「lazy 行不属于任何列表项」给了「所属项为空时 x = 列数 × 顶层单位」。核对语法树后这个前提不成立：CommonMark 的 lazy 续行**属于**它接续的那个项（lezer 实测 ` C` 落在 `ListItem(2. bb)` 的段落里），因此 lazy 行按所属项的同一条映射走，c = 0 落在行首、c ≥ 1 按该项比例，与项内续行是同一条连续单调的函数，不需要另一条规则。真正「所属项为空」的只剩不在列表里的普通段落（例如列表后隔一个空行、缩进不够进项的 ` x`）。选项：**A 保持普通段落渲染，行首空白按自然宽（推荐）**；B 所有普通段落行首空白按列数 × 顶层单位；C 只对紧跟列表的普通段落按列数 × 顶层单位。推荐 A：这些行不是列表行、空白今天已经可见，原则已满足；B 会改动全部文档里的缩进段落，超出「范围只限列表」；C 没有语法树依据，同形段落会因为前面是不是列表而显示不同。A 的代价：`- a` 下隔一个空行写 ` x`（离开了列表）显示在 3.8px，不隔空行写 ` x`（lazy，仍在项里）显示在 8.4px。
- **裁决 2 任务项的 k 取哪一列（已裁：T1）**。`- [x] 完成` 的正文起点列有两种读法：任务框之后（第 6 列）或 CommonMark 的项内容列（`- ` 之后，第 2 列）。选项：**T1 任务框之后（推荐，探针即此口径）**；T2 `- ` 之后。推荐 T1：编辑器自己写出的任务续行都是 6 空格（上游 Enter 在任务续行上写 6 个空格，Backspace 把新任务项转成续行也写 6 个空格，均为本机实测），T1 下它们与任务正文对齐；T2 下它们全部比正文右 4 个单位（约 33px），等于每次编辑都制造一条不对齐的行。T1 的代价：按 CommonMark 写的 2 空格任务续行从对齐任务正文改为落在任务框下方（深度 1 约 15px 而不是 46px）；视觉测试 fixture `tests/visual/fixtures/lists/mixed.md` 第 6、18 行就是这种写法，需要改写。

## Impact

- 影响的 specs：`editor-live-preview`（ADDED「列表项段落行的行首空白可见与列映射几何」；MODIFIED「Markdown 渲染保真（分隔线 / 围栏代码着色 / 引用内列表）」「嵌套列表悬挂缩进的内容列递推」）。专项合同 `docs/specs/lists.md`（L1 / L2 合并、L5 / L6 改写、已知边界改写）与 `docs/specs/editor-caret.md` C6 按仓库惯例随实现提交，修订稿在 design §6、§7。
- 影响的代码：`src/preview/lists.ts`（`listLineRender` 对适用行不再给 `hidden`，改给行首空白区间；`build()` 产出逐段字距装饰与行级悬挂；测量增加空格 / tab 自然宽的页面实测）、`src/preview/theme.ts`（新增行首空白行的悬挂样式）。`src/editor.ts` 的 `horizontalTarget` 与 IME 闸门不改代码，判定随 `listLineRender` 变化。
- 影响的测试：`tests/unit/list-lazy-continuation.test.ts`、`tests/unit/list-content-start.test.ts`；`tests/visual/scenes/lists.spec.ts`、`cursor-motion.spec.ts`、`logical-line-selection-nov30.spec.ts`、`editing-oracle.spec.ts` 中依赖「续行隐藏缩进」的断言；新增属性测试与真机场景。视觉像素基线预计不变（design §5.5），以 `scripts/visual/run.sh --stale-check` 证实。
- 关联约束：ADR 0003 §3（不改写文档）、ADR 0002 §6（视口增量构建）、AGENTS.md「基线更新是人肉裁决点」。

## 节点 1：提案评审

Alex 2026-12-12 裁决（经 lead 转达）：两个裁决点都采纳推荐——裁决 1 选 A（不属于任何列表项的段落按自然空格宽），裁决 2 选 T1（任务项 k 从勾选框之后算）。按「已裁决事项不等开工口令」进入实现。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `17f495bc`；分支 `propose-list-visible-leading-ws-dec12`） | 首版实现 `afd00697`、评审 r1 返修 `fef518ff` / `766ab5ee` / `c450295f` / `786fbc02`、r1-delta 收尾 `e118d662`、分支 tip `cff05c81`；合并 origin/master / master `03b767b2` / `cf28f578` / `3ae34d6a`（冲突仅 `COVERAGE.md` 重生成与 `playwright.config.ts` 的 webkit testMatch 并集） |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | quick：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0——`e118d662`（`.local/missions/show-list-leading-whitespace-dec12/gate-quick-r4.log`）、合并 tip `03b767b2`（`gate-quick-merge-03b767b2.log`，EXIT=0）、合并 tip `cf28f578`（`gate-quick-merge-cf28f578.log`，EXIT=0）。visual：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0——`e118d662`（`gate-visual-r3.log`，`GATE PASS visual-regression 2950s`，2979 passed / 15 skipped）与合并 tip `03b767b2`（`gate-visual-merge-03b767b2.log`，`GATE PASS visual-regression 3234s`），零基线差异、零 `--update`。`03b767b2` 之后 master 只新增 harness 沙箱 / 授权卡（`src-tauri/**`、`src/harness-panel.*`）与一处单测修复，不碰 `src/preview/**`、`src/style.css`、列表视觉场景，合并 tip `cf28f578` / `3ae34d6a` 上 visual 未重跑（偏差，理由：无文件重叠，且整档 visual 一轮 54 分钟、master 并行推进）。单测 `pass 2803 / fail 0`（`unit-r2-2.log`）。tasks 6.1 的 18 个 PNG 基线零容差比对：本机 23 条既有漂移，与修订前 master 逐条相同，非本 change 引入 |
| native PASS | 是 | 真机 120w：实现构建 `PASS 29.8s`（`.local/missions/show-list-leading-whitespace-dec12/acceptance/120w-fixed-r2/status.txt` = PASS）；修订前 master 构建 `FAIL`、17 条判红（`acceptance/120w-master-reverse-red/`）；评审 r1 前的第一版实现（`6e0fc171`）`FAIL`、14 条判红（`acceptance/120w-prevtip-reverse-red/`）。回扫既有场景 14/14 PASS（`acceptance/rescan-r2/`，tasks 5.4）。人工输入法（tasks 2.1，WKWebView 系统拼音）：P1 正文起点组合 / 提交 / 一次撤销全 PASS（run2，`.local/acceptance/2026-12-13/999m-ime-manual-tmp-run2-p1pass-p2-late/`），P2 行首空白第 1 列组合 / 提交 PASS（run3，`.local/acceptance/2026-12-13/999n-ime-manual-p2-tmp/status.txt` = PASS）；run1 与 run2 的 P2 提交窗口为环境 INVALID（Alex 操作时序），不计产品 FAIL |
| 独立评审 | 是：r1 needs-changes（绑 `6e0fc171`）→ r1-delta clean-with-nits（绑 `f3e1e4d7`）→ r1-delta2 clean-with-nits（绑 `cff05c81`） | `.local/reviews/show-list-leading-whitespace-dec12-r1.md`（P1 × 1、P2 × 2、P3 × 5，已返修，见 tasks §8）、`…-r1-delta.md`（P3 × 3 已收口，tasks §9）、`…-r1-delta2.md`（无 P1 / P2；3 条 P3 文字残留不要求修）；review-ws。`cff05c81` 之后分支只多 merge master 提交，不改本 change 文件 |
| archived | 是（归档提交 `d1ddea48`；`--archived` PASS） | `--archived` PASS（2 条 MODIFIED / 41 段 / 0 丢段，1 条 ADDED 已并入），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 = Alex 2026-12-12 两个裁决点采纳推荐（裁决 1 = A、裁决 2 = T1，经 lead 转达）；实现期的代裁（行首空白只认空格与 tab、点击容差、组合期候选自然宽等）都写进 tasks §8 / §9 与合同，评审 r1 / r1-delta 逐项核过。
2. **独立 reviewer**：review-ws，评审链见上表，最终 r1-delta2 clean-with-nits 绑 `cff05c81`，无 P1 / P2。
3. **tasks**：全勾（2.1 人工输入法 2026-12-13 完成，7.4 随本记录勾选）。
4. **门禁与真机证据**：见上表，machine 与 native 分列；改了 `src/preview/**` 与 `theme.ts`，整档像素层 visual 在合并 tip 上绿。
5. **规格对账（归档前读数，合并后的 master）**：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 9 份 delta，28 条 MODIFIED，对比 641 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`；`validate --all --strict` `Totals: 35 passed, 0 failed (35 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`；归档跟踪队列有且仅有一条条目。

### 节点 2 告知项（不阻塞）

- r1-delta2 的 3 条 P3 文字残留不要求修（修了会改变评审绑定的 tip）：`list-leading-whitespace-dec12.spec.ts:220-221` 的断言文案仍写「不挂 cm-lp-ws」（实际计数 `.cm-lp-ws-gap`）、同文件 `:270` 的 `caretX` 死代码、`design.md` 第 148 行「原计划」一段的 `cm-lp-ws` 旧口径（历史描述）。
- tasks 9.4：`tests/unit/ime-collapse-settle.test.ts` 负载下偶发红，评审 r1-delta 归因既有 flaky、不归本 change，建议另立 finding（评审 r1-delta 已提）。
- tasks 6.1：本机零容差比对 23 条既有漂移，与修订前 master 逐条相同，未 `--update`；基线更新是人肉裁决点，本 change 无。
- 探针分支 `probe-list-whitespace-grid-dec12`（永不合并）随本批清理，证据在 `.local/probes/list-whitespace-grid-dec12/`。

### 失败与归类

- 120w 前三轮 FAIL（正则多写 `/m`、vite 中间件丢 indent、光标取左缘）与 r1 后两轮 FAIL（fixture 列表连组）：测试 oracle 缺陷，不计产品 FAIL（tasks 5.3 / 8.7）。
- 评审 r1 P1-1（tab 非末位停位错）/ P2-2（候选被拉宽）：产品缺陷，已修（tasks 8.1 / 8.3）。
- 人工输入法 run1、run2 的 P2 提交窗口：环境 INVALID（操作时序），不计产品 FAIL；run3 补跑 PASS。
- tasks 6.1 的 23 条零容差漂移、tasks 9.4 的 flaky 单测：既有，与本 change 无关。

### 归档后 — 2026-12-13：

- 合并提交：`17f495bc`（`git merge --no-ff`，五要件指针见提交信息；分支先后三次合入 origin/master / master，仅 `COVERAGE.md` 重生成与 `playwright.config.ts` 的 webkit testMatch 并集两处冲突）。
- 归档提交：`d1ddea48`（父提交为归档前记录）；归档目录 `openspec/changes/archive/2026-12-13-show-list-leading-whitespace-dec12/`，并入后的 living spec `openspec/specs/editor-live-preview/spec.md`（+63 / −5 行）一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs show-list-leading-whitespace-dec12`，exit 0）：`Proposal warnings in proposal.md (non-blocking): ⚠ Why section should not exceed 1000 characters`；`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 1 added`、`~ 2 modified`）；`Totals: + 1, ~ 2, - 0, → 0`；`Specs updated successfully.`；`Change 'show-list-leading-whitespace-dec12' archived as '2026-12-13-show-list-leading-whitespace-dec12'.`；`openspec-links: PASS（校验 772 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-13-show-list-leading-whitespace-dec12：2 条 MODIFIED，对比 41 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-13 10:12）。
- 归档后 `validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`）。
