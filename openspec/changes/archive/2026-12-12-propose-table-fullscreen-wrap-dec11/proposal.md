# Proposal: 表格全屏查看增加可选的「智能折行」

- Change ID: `propose-table-fullscreen-wrap-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

宽表在全屏查看里仍要左右滑动：表格按内容自然宽呈现，放不下时由面板横向滚动承载（`docs/specs/table-reading.md` §3、`openspec/specs/editor-live-preview/spec.md`「表格放大全屏查看」）。这是有意的默认行为，本 change 不动它。

Alex 2026-12-11 的诉求是：全屏里给一个可选的折行，启用后按内容智能折行，不再横向滑动。他最担心的是简单实现会让列宽和内容脱节：列 A 多数格子只有 2 到 3 个字，只因为有一格 20 个字，列 A 就比「多数格子 10 个字」的列 B 还宽。

事实依据（调研备忘 `.local/reviews/dogfood-dec11/memo-05c-table-wrap.md`，模拟与浏览器探针在 `.local/probes/table-wrap-dec11/`）：

- 最简单的做法（沿用现有 grid 声明，只把表宽改成可用宽）在真实浏览器引擎（Chromium 与 WebKit）里得到近似等宽的列：2 到 3 字的列 151px，10 字的列 149px。列宽与内容脱节，正是 Alex 担心的形态。
- 浏览器自动表格布局、LaTeX tabulary、Rich 都以「列内最长格」为输入，离群值会直接撑宽整列；用分位数抗离群值只在 SwiftDataTables 的列宽文档里见到先例（带采样与最大最小钳制）。
- 全屏快照只含打开那一刻已渲染的行（既有口径，长表只看到视口附近的行），所以折行的输入规模天然有界。

Alex 2026-12-11 的补充裁决（本 change 的范围来源）：

1. 开关只放在表格全屏查看里，是一个小按钮；默认保持不折行，点了才折行；编辑器内的表格不变。
2. 「尽可能使用阅读栏宽，而不是留空，这是做全屏显示的初衷」：窄表（全屏里本来放得下）不折行、保持原宽度、不刻意拉伸；只有自然宽超过全屏可用宽度才折行，折行后整表填满可用宽度。
3. 折行打开后所有列都允许折行，含现在强制不折行的第一列；内容放得下的列宽度尽量不变。
4. 表在全屏里本来放得下时按钮不显示。
5. 折行开关不记住：每次进全屏都是不折行。
6. 倒推思路：全屏可用宽度固定，问题是「把宽度分给各列」，而且分配要避免上面那个列宽不合理的问题。
7. 对话面板（harness 面板）里的表格全屏也要有折行（Alex 2026-12-11 21:40「同意并入」）。依据：面板表格的全屏走同一个单实例遮罩，harness 规格「对话里的代码块与表格全屏查看」要求形态与 content pane 一致、MUST NOT 另立一套呈现。因此折行钮、出现条件、默认态、不记忆、eink 样式与求解函数是同一份；只有「读取单元格文本」与「写回列宽」按 DOM 形态各有一个适配（编辑器来源是 CSS grid 的 span 单元格，面板来源是真 `<table>` 的 th/td）。

## What Changes

1. `editor-live-preview`「表格放大全屏查看」MODIFIED：增加折行钮的出现条件、默认态、不记忆、折行态的不变量（填满、保序、可读下限、文本逐字节不变）、窗口宽度变化时重算、测量只在点击时发生。既有场景逐条保留，另增场景。
2. `harness`「对话里的代码块与表格全屏查看」MODIFIED（整块复制现行正文，既有 6 个场景逐条保留）：补面板表格的折行态——共用同一份能力，只定义面板来源的两个适配（读 th/td 文本；写 `<colgroup>` + `table-layout: fixed`）与 4 个场景。
3. `keymap-commands` ADDED：命令 `table.toggle-fullscreen-wrap`（键盘入口），全局作用域、默认不绑键、仅在遮罩打开且折行钮存在时命中。
4. 文案：新增三条词条（钮读屏名、打开态提示、命令名），中英各一，在 `文案-Copy.md` 登记（编号实现时取下一个空闲号）。

规格里只固定**不变量**。「怎么把宽度分给各列」的具体填满规则写在 `design.md`，那是本 change 唯一需要 Alex 裁决的一点（见下）。

## 填满规则（节点 1 唯一的裁决点，已裁决：采纳 F1）

问题的根源是三个愿望不能在所有表上同时成立：

- (a) 折行后整表填满可用宽度；
- (b) 列宽按「典型内容宽度」保序：多数内容很短的列不得比多数内容较长的列更宽；
- (c) 已经放得下的列保持自然宽度，不额外留白。

在「只有一列因个别离群长值而特别宽、表整体只是略微超宽」这类表上，三者只能取其二。我在合成表上量过：

| 规则 | 保 (a) 填满 | 保 (b) 保序 | 保 (c) 无列内留白 | 两列示例（2–3 字列 + 10 字列放大版，窗口 1728）各列宽 | 总行数 |
|---|---|---|---|---|---|
| F0 不填满（只取典型宽度） | 否（表宽 865，右侧空 733） | 是 | 是 | 284 / 581 | 32 |
| F1 保序填满，贪心（推荐） | 是 | 是 | 否（列内留白 389px） | 601 / 997 | 26 |
| F4 保序回归（自上而下最小高度） | 是 | 是（相邻违序列并成等宽块） | 否（留白 191px） | 799 / 799 | 26 |
| F2 典型宽度等比放大 | 是 | 是 | 否（留白 465px） | 525 / 1073 | 27 |
| F3 空余全给仍在折行的列 | 是 | 否（2–3 字列 992px，宽于 10 字列 606px） | 是 | 992 / 606 | 28 |

怎么读：F3 就是 Alex 最初担心的结果，列 A 因为一个离群值占了近 1000px。F1 与 F4 都保序并填满，代价是列内有留白；F4 把 2–3 字列和 10 字列拉成一样宽（799 对 799），F1 让 2–3 字列只有 601px。留白落在 10 字列的右侧，视觉上是行尾空白，不是列间大空隙。

**推荐 F1，Alex 已采纳（见下方节点 1）。** 理由：

1. 在 11 个「按钮会显示」的组合（7 张合成表 × 2 个窗口宽度，放得下的组合不计）里，F1 与 F4 的列宽差在 6 个组合里不超过 5% 的可用宽度，在另外 4 个组合里为 8% 到 16%，只有 1 个组合达 25%（两列示例，窗口 1728）。
2. 差异集中在同一类表：整表只略微超宽，并且某一列的自然宽几乎全部来自个别离群格。在这类表上，F4 会把短内容的列并成与长内容列等宽（两列示例 799 对 799；四列示例中列 A 与列 C 并成 494 对 494，而列 A 的典型宽度只有 82）。F1 让离群列更窄（601 对 799；368 对 494）。这与 Alex 最初的担心同向。
3. F4 在总行数上略好（11 个组合里不比 F1 差，最多少 4 行，发生在窗口 1280 的五列表；其余组合持平或差 1 到 2 行），列内留白更少。这些都是次要指标。
4. F1 更简单也更快：模拟里 200 行 × 5 列耗时 5ms 对 21ms，1000 行 98ms 对 22ms（Node，不含字体测量）。F4 需要先做一遍「总高度最小」的逐步收窄搜索，再做保序回归。

F4 的取舍：更看重总行数最少、不在乎等宽块时可选；规格里的不变量不变，只改 `design.md` 的求解步骤。F3 放弃保序，等于回到最初的担心；F0 放弃填满，与 Alex 2026-12-11 的补充裁决冲突。三者均作为「考虑过的方案」留在 `design.md` §3.3。

规格取舍次序（写进增量）：保序 > 填满 > 已放得下的列保持自然宽度。即三者冲突时，宁可让一列有行尾留白，也不让短内容的列比长内容的列更宽。

## Non-goals

- 不改编辑器内的表格：编辑器内表格的宽度合同（`docs/specs/table-reading.md` §3 的「表框宽度等于内容自然宽、超宽横滚」）、渲染结构、选区与输入法行为全部不变。折行态只存在于全屏快照里。
- 不做「每张表」的持久开关，不写配置项，不写文档：Markdown 源文件不能写元数据（Lumir 永不改写源文件格式），折行开关也不记忆。
- 不改对话面板 transcript 里的表格：harness 规格「对话表格的固有宽与局部横滚」（固有宽、局部横滚容器、层级结构、transcript 不横向溢出、「MUST NOT 用 JS 测量回写宽度」）只管 transcript，本 change 不动它。折行只发生在遮罩里的克隆上。
- 不改全屏的打开、关闭、焦点、选区、复制、滚动原点等既有口径。
- 不新增 design token、不新增组件级色值。

## Impact

- 影响的 specs：`editor-live-preview`（1 个 MODIFIED requirement）、`harness`（1 个 MODIFIED requirement）、`keymap-commands`（1 个 ADDED requirement）。
- 影响的代码/系统：`src/table-fullscreen.ts`（折行钮、折行态切换、两个 DOM 形态的适配入口）、新增一个纯函数模块（列宽求解，Node 可测）、`src/style.css`（钮样式、编辑器来源折行态的轨道）、`src/harness-panel.css`（面板来源折行态：与 `.lumir-hp-table` 的固有宽声明同处一地）、`src/keys.ts` / `src/command-meta.ts` / `src/main.ts`（命令登记与实现）、`文案-Copy.md`。纯前端，不动 Rust。
- 关联约束：ADR 0002 §6 性能合同（测量只在点击时发生，打开路径与键入路径零新增）；ADR 0003 §3（不改写源文件）；`docs/specs/table-reading.md` §3（编辑器内合同不变）。
- 与「外观如实」原则（`.local/reviews/dogfood-dec11/adr/0010-activatable-elements-principle.md`，状态 proposed，未接受）的关系：该原则管「内容里可激活的元素」，不管普通按钮；本 change 的折行钮属于普通 UI 控件，不在其范围内。但本 change 遵循同一精神：钮只在「点下去真的会改变呈现」时出现（放得下时不显示）；打开态用 `aria-pressed` 如实表达；快照内的文本、链接外观与不可点语义不变，折行不新增任何手形或 hover 外观。若该 ADR 被接受，快照面的声明不需要因本 change 修改。
- 依赖：**有序 change 链**。`harness` 那条 requirement 当前没有其他活跃 change 的增量（已 `rg` 核对）；`fix-fullscreen-scroll-origin-dec11` 同样 MODIFIED「表格放大全屏查看」（补「每次打开初始滚动位置为原点」一段与一个场景）。本增量的基线是它的 MODIFIED 全文，已把那一段与那个场景原样带入。归档 MUST 串行：先归档 `fix-fullscreen-scroll-origin-dec11`，取得 `--archived` PASS 后再归档本 change；乱序会把对方的增量静默抹掉。

## 节点 1：提案评审（2026-12-11 已裁决）

Alex 原话（2026-12-11 21:37）：「采纳 F1。」

裁决内容：填满规则取 F1（保序填满，贪心版）。规格取舍次序 保序 > 填满 > 已放得下的列保持自然宽度，按提案推荐成立。无其他未决裁决点。

Alex 原话（2026-12-11 21:40）：「同意并入。」——对话面板表格全屏的折行并入本 change（范围扩展已按上文第 7 条与 What Changes 第 2 条写入；该扩展不引入新的裁决点，填满规则与全部不变量沿用）。

Alex 原话（2026-12-11 22:00，对修订后的提案文本）：「批准。」

依 AGENTS.md「已裁决事项不等开工口令」，实现随本 change 立项（排在 `fix-fullscreen-scroll-origin-dec11` 之后归档）。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `ca5217b2`；分支 `impl-table-fullscreen-wrap-dec11`） | 实现面评审 r1-delta clean 绑 `e0a4796f`；`bf825fd6` 为 P3-a 收口 |
| released | 否：本批不打包（dogfood 批次，发布另起） | — |
| machine PASS | 是（整档 visual 17/17） | 整档 visual `GATE RESULT: 17/17 PASS（SKIP 0）` exit 0（`.local/missions/impl-table-fullscreen-wrap-dec11/gate-visual-final.txt`，跑在 `bf825fd6`） |
| native PASS | 是：40w PASS（bf825fd6，wrap-r3）+ 首轮 40w/40/40o/223 PASS（wrap） | `.local/acceptance/2026-12-12/wrap-r3/40w-table-fullscreen-wrap/status.txt` = PASS；`.local/acceptance/2026-12-12/wrap/` 首轮 4 场景 = PASS；Alex 看过真机列宽截图「合适。」 |
| archived | 是（归档提交 `de54f348`；`--archived` PASS） | `--archived` PASS（2 条 MODIFIED / 38 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-11「采纳 F1。」「同意并入。」「批准。」，记录于 proposal「节点 1」节。实现期无静默扩 scope——diff 只含求解模块 `src/table-wrap-widths.ts`、全屏遮罩折行钮、命令 `table.toggle-fullscreen-wrap`、场景与文档，与「What Changes / Non-goals」一致（独立评审 r1 / r1-delta 逐项核对）。
2. **独立 reviewer**：非作者 reviewer，r1 needs-fix（`.local/reviews/dogfood-dec11/review-wrap-r1.md`）→ r1-delta clean / merge（无 P1/P2，3 条 P3 不阻塞，`.local/reviews/dogfood-dec11/review-wrap-r1-delta.md`），绑定 tip `e0a4796f`。tip 之后 `bf825fd6`（lead 要求的 P3-a 收口：短列下限取默认真实宽 + M7 反向必红，纯求解逻辑收口）。
3. **tasks 完成**：tasks.md 全勾（4.4 真机耗时 / 画布一致率无读数通道，写明放弃理由——需另写 dev-only 探针，不阻塞；5.2 归档前核对完成；6.4 节点 2 记录已填）。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。基线零变化（新增视觉断言全是结构 / 计算属性 / 几何断言，未执行 `--update`）。
5. **规格对账（归档前读数）**：editor-live-preview 1 条 MODIFIED、harness 1 条 MODIFIED、keymap-commands 1 条 ADDED；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`scripts/docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS（无静默丢段，editor-live-preview MODIFIED 含 fs-scroll 增量）；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。本 change 是有序链第 2 环：前一环 `fix-fullscreen-scroll-origin-dec11` 已归档，本环 MODIFIED 以其全文为底稿。

### 归档后 — 2026-12-12：

- 合并提交：`ca5217b2`（`git merge --no-ff`，五要件指针见提交信息）。
- 归档提交：`de54f348`（父提交 `ca5217b2`）；归档目录 `openspec/changes/archive/2026-12-12-propose-table-fullscreen-wrap-dec11/`，并入后的 living spec `openspec/specs/{editor-live-preview,harness,keymap-commands}/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs propose-table-fullscreen-wrap-dec11`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`~ 1 modified`）、`harness: update`（`~ 1 modified`）、`keymap-commands: update`（`+ 1 added`）；`Totals: + 1, ~ 2, - 0, → 0`；`Change 'propose-table-fullscreen-wrap-dec11' archived as '2026-12-12-propose-table-fullscreen-wrap-dec11'`；`openspec-links: PASS（校验 762 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 6 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-propose-table-fullscreen-wrap-dec11：2 条 MODIFIED，对比 38 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12）。
- 合并 master 的冲突解决：`src/copy-data.ts` / `文案-Copy.md` 的 D 编号（wrap D1195–D1197 与 eink D1183–D1186 无碰撞，合并为 D1183–D1186 → D1195–D1197）；`tests/visual/playwright.config.ts` 的 webkit-realua testMatch 合并（wrap 两 spec + ime-undo-grouping spec）；`scripts/acceptance/COVERAGE.md` 重生成（359 场景 / 311 item）。单元测试 2662 pass / 0 fail 复核 D 编号漂移门禁。
- 归档后门禁：`CARGO_TARGET_DIR=/tmp/lumir-target-archivist scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（2026-12-12）。
- 有序链第 2 环完成：下一环 `align-snapshot-link-activation-dec11`（以本 change 终稿为底稿）可据此归档。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview` / `harness` / `keymap-commands`，无新建 living spec）。
