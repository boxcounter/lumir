# Proposal: 父项与子项同选时，列表缩进保持父子层级

- Change ID: `fix-parent-child-list-indent-nov30`
- 日期: 2026-11-30
- 角色: Alex Lee（评审 / 裁决），AI agent（起草）

> 节点 1（提案评审）：**已于 2026-11-30 经 Alex 批准，四项均按推荐口径**。Alex 原话：「四项都按
> 推荐」。批准范围含本提案全部口径，特别是 `What Changes` 第 2 条——父项在行集内但没有可动位移
> 时子项**不单独凸排**（改变一个现存角落行为）。批准后按 `tasks.md` 顺序实现。
>
> 本提案要裁决两处现行合同的改动，均写在同一份 `keymap-commands` 的 MODIFIED delta 里：
> ① 现行「没有上一同级项或插入量 ≤ 0 时该行 MUST NOT 写」增加例外——父项 marker 行也在行集内时，
> 首子项按父项移动后的内容列写；② 凸排时子项跟随父项**实际位移**，父项没有可动位移（如顶层项）
> 时子项不再单独凸排。第 ② 条会改变一个现存角落行为（见「What Changes」第 2 条），请一并裁决。

## Why

**现场**：多行选区同时包含一个父项和它的子项时按 TAB，父项右移一层，子项却留在旧列——
首子项完全不动，后续子项按旧树里的列落位，父子层级被压平（首子项变成父项的同级项，后续子项
改挂到首子项之下）。有序列表的父项 marker 更宽（`10. ` 的内容列宽 4）时更明显：首子项直接不动。

**根因**（`src/list-indent.ts:153-174` 的 `lineDelta`）：逐行判定只读按键前的旧树，项首行的
目标列取「上一同级项的内容列」或「祖先项的 marker 列」，都不含**参照项本次的位移**：

- 项首行的 TAB 取 `previousSiblingItem`；家族首子项没有上一同级项 ⇒ 返回 `null`（MUST NOT 写）。
- 其余子项取上一同级项的**旧**内容列；上一同级项若也在选区里右移，这个旧列已经失效。
- SHIFT+TAB 取祖先项的**旧** marker 列；祖先项自身也左移时同样失效。

因此父项一旦移动，所有以它为参照的子项都按旧坐标落位。行模型（change
`rework-list-tab-line-model-nov27`）的「逐行独立判定」在这里缺了一项输入：参照项的实际位移。

**探针读数**（真 `EditorState` + 真 lezer markdown 解析器，worktree 基于 master `d6f1d77d`；
输出存 `.local/probes/fix-parent-child-list-indent-nov30/current-behavior.txt`）：

| fixture（选中第 2–4 / 2–3 行） | TAB 后的现状 |
|---|---|
| `- a` / `- b` / `  - b1` / `  - b2` | `- a` / `  - b` / `  - b1` / `    - b2`：`b1` 留旧列成为 `b` 的同级项，`b2` 改挂 `b1` |
| `9. a` / `10. b` / `    - b1` | `9. a` / `   10. b` / `    - b1`：`b1` 完全不动（首子项 no-op），层级压平 |
| `1. a` / `2. b` / `   1. b1` / `   1. b2` | 父项右移 3 格，`b1` 留旧列、`b2` 挂到 `b1` 之下 |
| `- a` / `- b` / `  - b1` / `    - b11` | 三层只动了父项，两层子项都留在旧列 |
| `> - a` / `> - b` / `>   - b1` | 引用内同形态：首子项不动，层级压平 |
| `9. a` / `10. b` / `    - b1`，先 TAB 再 SHIFT+TAB | 落到 `9. a` / `10. b` / `- b1`：`b1` 被捋到 0 列，缩进与凸排不互逆 |

**为什么不是「再补一个案例」**：这是行模型的参照列定义缺项，影响所有「父项与任意连续子项同选」
的 TAB / SHIFT+TAB；有序 / 无序、引用、多层嵌套全中。只给首子项补步长会把层级压平换成另一种
错误落位（见 Non-goals 里的两个被否方案）。

## What Changes

对应 `specs/keymap-commands/spec.md` 的 1 条 MODIFIED（整条复制现行 requirement 后改两段正文、
把「撤销一次还原整次编辑」场景的 WHEN 写宽以覆盖整族形态，并补 10 个场景）。行模型、命令 id、
默认键位、单次 dispatch、写回区间与禁区都不变。

1. **父项联动（TAB / SHIFT+TAB 同一规则）**：项首行的父项（最近的祖先列表项）的 marker 行也在
   行集内时，目标列 = **父项移动后的内容列** = 父项本行 marker 列 + 父项本次实际位移 + 父项内容
   列宽（父项本次无编辑时位移记 0）。TAB 按「目标列 − 本行 marker 列」插入，SHIFT+TAB 按「本行
   marker 列 − 目标列」删除；步长 ≤ 0 时仍不写。这给现行「没有上一同级项则 MUST NOT 写」开一个
   有界例外：首子项可写，前提是父项确实在行集内。
2. **凸排跟随父项的实际位移**：父项在行集内但本次没有可动位移（如顶层父项凸排、或父项自身也是
   父项未选中的家族首项）时，子项目标列等于它当前所在的列 ⇒ 子项及其后代整条不动，**子项本来
   就行内多缩进时也不单独收敛到父项内容列**。现状是父项不动、子项单独凸排到更外层；本 change
   起改成整族跟随。这是为了让「先缩进再凸排」逐字节互逆，也是「不整族首项一律给步长」的直接
   推论。
3. **保留现行边界**：父项 marker 行不在行集内时，首子项 TAB 仍 no-op（不可见 dirty diff 裁决
   不变）；扁平兄弟（父项是列表容器、不是 `ListItem`）仍按上一同级项逐行判定，`- a\n- b\n- c`
   多行 TAB 的既有期望不变；续行仍按所属项内容列宽；标记 / 任务标记 / 有序编号不改写；代码块、
   表格、HTML 块、纯空白行、非列表行照旧不写；仍未选中的行逐字节不动。
4. **验证**：单测覆盖上述全部形态（含反向选区、引用、嵌套、有序 / 无序、混合 marker 宽度、
   互逆、未触及行不变、单事务一次 undo）；chromium 真键场景补「父项 + 子项同选」的 TAB /
   SHIFT+TAB；真机场景 888 增加「整族缩进 → 落盘 → 整族凸排 → 逐字节回到原样」的步骤与 fixture。

## Non-goals

- **不采用统一 head delta**：把光标 / head 所在项的步长套给全部选中行，会忽略逐行 marker 宽度
  （`10.` 项需要 4 格、`- ` 项 2 格）；head 落在首项或无编辑的续行时，整段还会被错误地判成
  no-op 或按错误基准平移。
- **不整族首项一律给步长**：没有父项可跟随的首项（列表首项、父项未选中的首子项）不凭空写空白。
- **不做整族自动扩张**：未选中的行仍逐字节不动；未选中的子项可能因此留在旧列、改变归属，这是行
  模型「不带子树」的既定代价，本 change 不修。
- 不把行模型改回项 / 子树模型，不带子树；不改渲染层、不改列表编号与 marker、不更新视觉基线。
- 不新增配置开关、双模式或兼容层（零外部消费者）。
- 不处理列表之外的结构（段落、标题、引用正文）。

## Impact

- 影响的 specs：`keymap-commands`（MODIFIED「列表行缩进键（TAB / SHIFT+TAB）」）。
- 影响的代码：`src/list-indent.ts`（纯判定：按文档序记录各 `ListItem` 的实际位移，项首行读父项
  位移）；`src/copy-data.ts` 的 `D299` / `D300` 命令帮助文案（文案 deck `文案-Copy.md` 同步，
  `tests/unit/copy.test.ts` 的漂移门禁钉住两处一致）与 `src/keys.ts` 的绑定来由注释；
  `src/editor.ts` 的 runner / dispatch 形态不变。
- 影响的测试：`tests/unit/list-indent.test.ts`、`tests/visual/scenes/m239-list-tab-indent.spec.ts`、
  `scripts/acceptance/scenarios/888-list-line-indent.md` 及其 fixture。
- 关联约束：ADR 0003 §3（最小写回，仍只改行首空白）；行模型裁决（change
  `rework-list-tab-line-model-nov27`）不回退。性能面无新增解析，一次按键仍是单次 dispatch。
- 视觉基线：预期无变化（只改源码行首空白，渲染态由 live preview 消费）；若像素门禁报警按
  `tests/visual/README.md` 的人肉裁决点处理，不在本提案默认更新基线。


## 节点 2：归档记录

### 状态分列（归档前，2026-11-30）

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是：原分支 `fix-parent-child-list-indent-nov30` tip `e6d16325`（实现 `6676882d` + K3 P2-1 修复 `e6d16325`），集成 merge `8c3b42b5`，master 合并 `fa56dbbe`；改动面 `src/list-indent.ts`（按文档序记录项首行实际位移 + `lineDelta` 父项联动分支）、`src/copy-data.ts` D299/D300、`src/keys.ts` 来由注释、`文案-Copy.md`、`tests/unit/list-indent.test.ts`、`tests/visual/scenes/m239-list-tab-indent.spec.ts`、验收场景 888 与 fixture、`scripts/acceptance/COVERAGE.md` | `fa56dbbe` / `8c3b42b5` / `e6d16325` / `6676882d`（master 历史）；集成记录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/integration-selection-indent-nov30/integration-notes.md` |
| released | 否：本批不打包 | 无发布产物 |
| machine PASS | 是：主线集成批 `bash scripts/gate.sh quick` → `GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0；`LUMIR_VISUAL_PORT=4290 bash scripts/gate.sh visual` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（playwright 2033 passed / 13 skipped / 0 failed，24.8m；单测 2227 pass / 0 fail）；m239 真键场景 18 ✓；`openspec validate --all --strict` 40 passed / 0 failed；未更新任何视觉基线。本档读数取代分支期「修复前 `6676882d` 全量视觉 2016 passed」的历史读数 | `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/integration-selection-indent-nov30/gate-quick.log`、`gate-visual.log`、`gate-visual-regression-detail.log`、`gate-unit-tests-detail.log` |
| native PASS | 是：888 PASS 96 断言（父子同选整族缩进 / 凸排、`10.` 混合 marker 宽度、零位移父项不单独凸排、6 行多选、一次撤销、收尾逐字节还原）；场景配方（六次 ⌃⇧P）由 `86273ccb` 固化，PASS 运行在该提交前的工作区（提交内容即运行所用场景文件） | `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-11-30/888-list-line-indent/status.txt`；运行日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/integration-selection-indent-nov30/native-oracles.log`、`oracle-84-check-final.log` |
| archived | 是：归档提交 `cbb804ea`，`--archived` PASS | 审计读数见下方归档后记录 |

### 五要件（归档前）

1. **方案已批准**：节点 1 已于 2026-11-30 获 Alex「四项都按推荐」批准（见本文件头部），含「父项无可动位移时子项不单独凸排」这一现存角落行为变更；实现期 K3 P2-1 的修复在该批准口径内，未静默扩 scope。
2. **独立 reviewer clean / merge**：K3 对分支 tip `e6d16325` 给出 clean / merge，P1 / P2 / P3 = 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/fix-parent-child-list-indent-nov30/k3-verdict.md`）。tip 之后的改动只有真机场景 888 的配方修正 `86273ccb`（六次 ⌃⇧P），由独立复核给出 clean / merge、P1 / P2 / P3 = 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/fix-logical-line-selection-nov30/native-oracle-verdict.md`）；888 的 PASS 运行发生在该提交前的工作区，提交内容即运行所用场景文件（复核已核对）。两段评审合起来覆盖当前实际内容。
3. **tasks 完成**：`tasks.md` 全部勾选（25/25），无放弃项。
4. **门禁与真机证据通过**：quick 13/13、visual 15/15、单测 2227、真机 888 PASS，指针见上表；无像素基线改动，不触人肉基线裁决点。
5. **规格对账无丢段（归档前读数）**：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS（MODIFIED「列表行缩进键（TAB / SHIFT+TAB）」无静默删段）。原文读数：`openspec-archive-check: PASS（扫过 10 份 delta，9 条 MODIFIED，对比 145 段，无静默丢段；归档队列 2 项已完成 change 均有唯一条目）`，退出码 0；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS（`Totals: 40 passed, 0 failed (40 items)`）；`docs/backlog.md` 归档跟踪队列有且仅有一条本 change 条目。读数日志：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/archive-selection-indent-prep-nov30/`（`archive-check-gate.log`、`openspec-validate.log`、`docs-check.log`）。

### 归档顺序备注

本 change 与本批 `fix-logical-line-selection-nov30` 改的是 `keymap-commands` 下**两条不同 requirement**（「列表行缩进键（TAB / SHIFT+TAB）」与「shift-extend 扩选」），delta 不叠成前后基线，**不构成同 requirement 有序链**；两者归档可独立进行，不存在「后落者用旧基线抹掉先落者增量」的串行约束。归档先后仍由 tower 排期决定。

### CI 观察（批次收尾，非五要件）

- `docs-check`：fa56 push `46355848256` **success**；oracle 修正 push `46357486750` **success**。
- `perf`：fa56 push `46355848277` **failure**——`keypress-to-paint` median 73.40ms vs 基线 median-of-medians 45.85ms，回退 60.1% 超 60.0% 容忍线拒合；当前 master 手动重跑 `46357553262` **success**。两条分列，不以重跑覆盖 push run 的 failure。
- `visual`：fa56 push `46355848231` **success**（结构 / 计算属性断言通过，34m44s），终态日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/integration-selection-indent-nov30/ci-visual-final.log`。

### 归档后记录

- 归档提交：`cbb804ea6ad9871c8333eca37ca2772216f2c407`（2026-11-30）。
- 包装器：`keymap-commands ~ 1 modified`，`Totals: +0, ~1, -0, →0`；归档目录
  `openspec/changes/archive/2026-11-30-fix-parent-child-list-indent-nov30/`；`归档后修链 0 处`
  （扫过 3 篇 Markdown / 0 条相对链接），`openspec-links: PASS（720 条相对链接全部可达）`。
- `node scripts/openspec-archive-check.mjs --archived fix-parent-child-list-indent-nov30`：
  `PASS（1 条 MODIFIED，对比 30 段；人工恢复 0 段，声明认领 0 段）`，退出码 0。
- 原始日志：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/archive-selection-indent-prep-nov30/`
  的 `archive-indent.log`、`docs-indent-archive.log`、`audit-indent.log`。
