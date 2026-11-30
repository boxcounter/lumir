# Proposal: 编辑器 ⌃⇧N / ⌃⇧P 改为逐逻辑行扩选

- Change ID: `fix-logical-line-selection-nov30`
- 日期: 2026-11-30
- 角色: Alex Lee（评审 / 裁决），AI agent（起草与实现）

> 节点 1（提案评审）：**Alex 2026-11-30 批准**。原话：「四项都按推荐」——即「节点 1 需确认的
> 口径变化」四条全部按推荐项落地（行边界落点、表格例外、首末行回落、行中 / 行尾起点）。
> 推荐方向 A 与 proposal 全文口径同时生效；批准即修改 keymap 现行「扩选复用对应移动命令落点」
>（`openspec/specs/keymap-commands/spec.md:300`）与 D288「同 ⌃N」（`src/copy-data.ts:615`）的口径。
> 节点 1 通过，进入实现。

## Why

**现象**：在软折行的逻辑行上按 ⌃⇧N / ⌃⇧P，一次按键只走到相邻**视觉行**——一个折成三屏的逻辑行要按
多次才能跨过；未跨过时选区带（band）只盖住该逻辑行的一部分，而 TAB 的行缩进按**逻辑行**处理，会把
整行缩进，band 与操作行集因此对不上。M670 的真机配方还记录了更硬的现场：从折行续行的行首往下按
⌃⇧N 推不动、选区完全不增长（`scripts/acceptance/scenarios/222-image-quote-to-chat.md:116-120`）。

**根因**：两条命令的行单位不一致。⌃⇧N / ⌃⇧P 的落点走 `extendVertically` → `verticalTarget` →
CM `moveVertically`（逐视觉行，`src/editor.ts:325`、`src/editor.ts:1094`）；TAB 的
`listIndentChange` 用 `touchedLines` 按源文档逻辑行取行集（`src/list-indent.ts:76`）。软折行只改变
视觉行数、不改变逻辑行数，于是「按几次」与「缩进几行」在折行文档上必然分叉。

**为什么不能改绘制**：选区带是 `drawSelection()` 按 `EditorState.selection` 画的唯一真源（M285；
`openspec/specs/editor-live-preview/spec.md:28` 要求逐字符的选中底色覆盖 = state）。改
`drawSelection`、把 band 扩到整行或另画一层，都会让「看得见的选中」与 state 分叉，违反该合同，
也会掩盖真正的命令层缺陷。修法只能是让扩选命令产出的 state 与 TAB 的行单位一致。

**为什么是方向 A**：只改 `⌃⇧N` / `⌃⇧P` 的步长单位，普通 ⌃N / ⌃P（及 ↑↓）继续逐视觉行，composer 的
⇧⌃N / ⇧⌃P 继续逐渲染行（`openspec/specs/harness/spec.md:3790` 已规定）。影响面限于两个扩选命令，
不动移动命令、不动 composer、不动绘制层。代价是 keymap 现行「扩选落点复用对应移动命令」的整句
口径需要改写：竖向扩选不再复用移动命令的视觉行步长，只复用它的硬化判定；D288 / D289 的「同 ⌃N」
文案同步改为逻辑行口径。

## What Changes

1. **步长单位**：编辑器内 `⌃⇧N` / `⌃⇧P` 的步长单位是**源文档逻辑行**（硬换行分隔），每次按键
   把一个逻辑行纳入 / 移出选区，head 落在逻辑行边界；软折行产生的屏行 MUST NOT 成为停靠点。
   普通 ⌃N / ⌃P 与 ↑↓ 的逐视觉行行为不变。
2. **行边界语义（普通文本与列表行）**：从逻辑行边界（行首或行尾）起，每按一次恰好纳入 / 移出一个
   完整逻辑行（anchor 所在行按 anchor 到 head 的普通字符区间计算，不越过 anchor 补齐）；从行中
   起点起，第一次先补齐 head 一侧的本行部分，此后每次一个完整逻辑行。向下：head 之后
   仍有未选内容时先补齐本行（选区扩到本行行尾，head 落到本行之后的逻辑行行首；本行是末行时
   落到本行行尾），否则纳入下一逻辑行（head 落到再下一逻辑行行首；新纳入行是末行时到其行尾）。
   向上对称：head 之前仍有未选内容时先补齐本行（head 落到本行行首），
   否则纳入上一逻辑行（head 到该行行首）。反向逐行收缩，不要求回到行中起点。从逻辑行边界起按
   k 次（方向任意，文档首 / 末行无相邻行时除外）恰好得到 k 个完整逻辑行。
3. **band 与 state 一致**：band 仍只由 `drawSelection()` 按 state 绘制，MUST NOT 改绘制、MUST NOT
   扩到整行、MUST NOT 在选区外出现底色。被选区完整覆盖的逻辑行（含其全部软折行）整行上色，不允许
   「TAB 会整行缩进、band 只盖一屏」的形态出现在行边界起点的选择上；anchor 所在行按 anchor 到
   head 的普通字符区间只覆盖这一段，不为「对齐 TAB」而越过 anchor 补齐。
4. **硬化落点不丢**：普通行仍复用隐藏 replace 的可见侧 assoc、坐标退化回退；grid 表格行保留与
   ⌃N 相同的表格行路由与 cell 吸附（表格行不参与列表缩进行集）；跨块级 replace widget 仍钳到
   行进方向上最近的可见源码行、揭示该块、不整块跳过；滚动揭示仍用 `scrollIntoView` 传
   SelectionRange。MUST NOT 为这些硬化面另写一套并行判定（原子块钳制、表格路由与吸附、隐藏
   replace 回退复用既有实现）。
5. **TAB 端到端**：从逻辑行行首起按 k 次（文档首 / 末行无相邻行时除外），选区的 `touchedLines`
   行集恰好是这 k 个逻辑行；TAB / SHIFT+TAB 按既有行模型对这 k 行中可写的列表行各缩进一次
   （代码块 / 表格 / 非列表行不写），软折行只计一行；一次撤销还原。MUST NOT 多取或少取一行。
   从行尾 / 行中起点起，anchor 所在行仍按既有 `touchedLines` 规则计入行集、其 band 只覆盖
   anchor 到 head 的一段；本 change 不扩 band、不改行集来「对齐」。
6. **反向护栏**：composer 的 ⇧⌃N / ⇧⌃P 与 ⌃N / ⌃P 继续按 `harness` 的「composer 竖直移动的同列位
   口径」在渲染行之间移动（含软折行逐屏行），本 change MUST NOT 改变它；普通编辑器 ⌃N / ⌃P 也
   MUST NOT 改判。
7. **文案与绑定**：键位表与命令 id 不变；`D288` / `D289` 的命令说明从「同 ⌃N」改为「逐逻辑行扩选
   （保留硬化的行路由与钳制）」。不新增命令、不改默认键位。

## Non-goals

- 不改 `drawSelection()`、选区底色、band 绘制或任何自绘选区层；不伪造 band。
- 不改普通 ⌃N / ⌃P、↑↓、⌃⇧A / ⌃⇧E、⌃⇧F / ⌃⇧B、⌥⇧F / ⌥⇧B 的语义。
- 不改 composer 的视觉行 / 渲染行移动与列位口径（含软折行逐屏行）。
- 不改 TAB / SHIFT+TAB 的行模型、缩进步长、列表项判定与编号规则。
- 不改表格渲染、块级 replace widget 的显现规则与 `editor-live-preview` 的垂直移动合同。
- 不引入 mark mode、多选区、逐行整行选择的新命令或新键位。
- 不为旧视觉行扩选保留配置开关 / 双路径 / 过渡期；该行为没有外部消费者，直接切断。
- 不顺手修其它缺陷；视觉基线不机械更新（若 band 覆盖变化影响基线，先交 Alex 过目）。
- 不打包发布。

## Impact

- 影响的 specs：`keymap-commands`（MODIFIED「shift-extend 扩选」）。
- 影响的代码 / 文档：`src/editor.ts` 的扩选 target 与命令接线；`src/copy-data.ts` 的 D288 / D289
  文案；`src/keys.ts` / `src/editor.ts` 中仍把竖向扩选写成「按视觉行」的现役注释。
- 影响的验证：编辑器竖向移动 / 扩选的单测与视觉场景、真机验收套件（新增逻辑行扩选场景）；
  既有真机场景 222、84、66 的「按视觉行」注释与按次配方需要回扫并复跑。
- 关联约束：ADR 0002（CM6 单内核）、M285 的 band 单一真源、`editor-live-preview` 的块级 widget
  垂直移动合同、M103 / M110 / M113 / M118 / M670 的既有现场。

## 节点 1 需确认的口径变化

1. **行边界落点**：普通行上 head 不再落到下一行同列位，而是落到被纳入行之后的逻辑行边界（行首，
   末行则行尾）；行中起点的第一次按键先把 head 一侧的本行部分补齐。若要求保留同列落点，则行中
   起点无法同时满足「整行 band」与「TAB 行集 = band」（行首起点在列位为 0 时两者可重合）；本提案
   推荐行边界落点。
2. **表格例外**：表格行保留与 ⌃N 相同的 cell 同列吸附（不改成行首边界），因为表格行不参与列表
   缩进行集，不存在 band / TAB 失配。
3. **首末行**：沿用既有边界回落（首行向上到行首、末行向下到行尾），不改成严格 no-op。
4. **行中 / 行尾起点**：anchor 所在行按 anchor 到 head 的普通字符区间计算，并仍按既有
   `touchedLines` 规则计入 TAB 行集；band 只覆盖这一段，不扩到整行。反向逐行收缩、不保证回到
   原行中列位。


## 节点 2：归档记录

### 状态分列（归档前，2026-11-30）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：原分支 `fix-logical-line-selection-nov30` tip `8e7c4169`，集成 merge `2c3817f6`，master 合并 `fa56dbbe`；改动面 `src/logical-line.ts`（逻辑行步长纯函数）、`src/editor.ts`（`extendVertically` 逻辑行 target + 表格委托 + 块级钳制 `includeLanding`）、`src/copy-data.ts` D288/D289 与 `文案-Copy.md`、`tests/unit/logical-line.test.ts`、`tests/unit/quote-gesture.test.ts`、`tests/visual/scenes/logical-line-selection-nov30.spec.ts`、验收套件 `layoutProbe`（`lib/layout-probe*.mjs`、`driver/layout-probe-driver.mjs`、`lib/execute.mjs`、`run.mjs`、`check-suite.sh`、`README.md`）、场景 890 与回扫 222 / 66 / 84、`scripts/acceptance/COVERAGE.md`（完整清单 `git diff --name-only d6f1d77d..8e7c4169`） | `fa56dbbe` / `2c3817f6` / `8e7c4169`（master 历史）；集成记录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/integration-selection-indent-nov30/integration-notes.md` |
| released | 否：本批不打包 | 无发布产物 |
| machine PASS | 是：主线集成批 `bash scripts/gate.sh quick` → `GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0；`LUMIR_VISUAL_PORT=4290 bash scripts/gate.sh visual` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（playwright 2033 passed / 13 skipped / 0 failed，24.8m；单测 2227 pass / 0 fail）；`openspec validate --all --strict` 40 passed / 0 failed；未更新任何视觉基线 | `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/integration-selection-indent-nov30/gate-quick.log`、`gate-visual.log`、`gate-visual-regression-detail.log`、`gate-unit-tests-detail.log` |
| native PASS | 是：890 PASS 29 断言、222 PASS 33、66 PASS 33、84 PASS 17；890 / 222 / 66 在 `fa56dbbe` 上跑；84 的 PASS 使用 `86273ccb` 固化的修正口径（运行发生在该提交前的工作区；该提交只改 84 / 888 两个场景文件、未动产品实现，内容经独立复核与最终证据逐项核对一致） | `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-11-30/890-logical-line-selection-tab/status.txt`（`222-image-quote-to-chat` / `66-code-block-selection` / `84-quote-card-anchor-loss` 同目录），批次汇总同目录 `summary.md`；运行日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/integration-selection-indent-nov30/native-master.log`、`native-84-wait.log` |
| archived | 是：归档提交 `82aa2ea0`，`--archived` PASS | 审计读数见下方归档后记录 |

### 五要件（归档前）

1. **方案已批准**：节点 1 已于 2026-11-30 获 Alex「四项都按推荐」批准（见本文件头部），四条口径变化全部按推荐落地；实现期 K3 r1 / r2 / r3 的收口均为测试、场景与文档修正，未新增未批行为。
2. **独立 reviewer clean / merge**：K3 r3 对分支 tip `8e7c4169` 给出 clean / merge，P1 / P2 / P3 = 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/fix-logical-line-selection-nov30/k3-verdict.md`）。tip 之后的改动只有真机场景口径修正 `86273ccb`（84 改用真实 AX 节点名 + 浮钮等待、888 六次 ⌃⇧P 配方），由独立复核对该提交给出 clean / merge、P1 / P2 / P3 = 0（同目录 `native-oracle-verdict.md`）；84 / 888 的两次 PASS 运行发生在该提交落地前的工作区，提交内容即运行所用场景文件（独立复核已逐项核对）。两段评审合起来覆盖当前实际内容，无未评审改动。
3. **tasks 完成**：`tasks.md` 全部勾选（11/11），无放弃项。
4. **门禁与真机证据通过**：quick 13/13、visual 15/15、单测 2227、真机 890 / 222 / 66 / 84 全 PASS，指针见上表；本 change 无像素基线改动，不触人肉基线裁决点。
5. **规格对账无丢段（归档前读数）**：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS（MODIFIED「shift-extend 扩选」无静默删段）。原文读数：`openspec-archive-check: PASS（扫过 10 份 delta，9 条 MODIFIED，对比 145 段，无静默丢段；归档队列 2 项已完成 change 均有唯一条目）`，退出码 0；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS（`Totals: 40 passed, 0 failed (40 items)`）；`docs/backlog.md` 归档跟踪队列有且仅有一条本 change 条目。读数日志：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/archive-selection-indent-prep-nov30/`（`archive-check-gate.log`、`openspec-validate.log`、`docs-check.log`）。

### CI 观察（批次收尾，非五要件）

- `docs-check`：fa56 push `46355848256` **success**；oracle 修正 push `46357486750` **success**。
- `perf`：fa56 push `46355848277` **failure**——`keypress-to-paint` median 73.40ms vs 基线 median-of-medians 45.85ms，回退 60.1% 超 60.0% 容忍线拒合；当前 master 手动重跑 `46357553262` **success**。两条分列，不以重跑覆盖 push run 的 failure。
- `visual`：fa56 push `46355848231` **success**（结构 / 计算属性断言通过，34m44s），终态日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/integration-selection-indent-nov30/ci-visual-final.log`。

### 归档后记录

- 归档提交：`82aa2ea0ab8a237fff2986be64a40e01eeb9f281`（2026-11-30）。
- 包装器：`keymap-commands ~ 1 modified`，`Totals: +0, ~1, -0, →0`；归档目录
  `openspec/changes/archive/2026-11-30-fix-logical-line-selection-nov30/`；`归档后修链 0 处`
  （扫过 3 篇 Markdown / 0 条相对链接），`openspec-links: PASS（720 条相对链接全部可达）`。
- `node scripts/openspec-archive-check.mjs --archived fix-logical-line-selection-nov30`：
  `PASS（1 条 MODIFIED，对比 6 段；人工恢复 0 段，声明认领 0 段）`，退出码 0。
- 原始日志：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/archive-selection-indent-prep-nov30/`
  的 `archive-logical.log`、`docs-logical-archive.log`、`audit-logical.log`。
