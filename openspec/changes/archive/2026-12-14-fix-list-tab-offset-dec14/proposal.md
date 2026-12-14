# Proposal: 列表 TAB 缩进的写入列按 CommonMark 内容列

- Change ID: fix-list-tab-offset-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（评审/裁决），AI agent（起草与实现）
- 状态: 已实现（分支 fix-list-tab-offset-dec14），待节点 1 评审

## 依据

Markdown 编辑盘点（2026-12-14，Alex 原话「采纳，请你安排。」）的后续：重复判定收拢（change unify-container-predicates-dec14）的独立评审 r1 在「(6)」节复现了本缺陷，确认是既有行为、建议另立处理。按「确定 bug 直接修」口径修复，合同先行（docs/process/rendering-defect-contract-first.md）。

## Why

`src/list-indent.ts` 的 TAB 目标列（上一同级项的内容列）只数 marker 后的空格，不展开 tab，也不按 CommonMark「marker 后空白超过 4 列取 marker 后一列」封顶。结果 TAB 的产物与解析器的判定不一致：

| 源码（光标在第 2 行按 Tab） | 修订前 | 修订后 |
|---|---|---|
| `-      a` / `- b`（`-` 后 6 空格） | `       - b`（7 空格），`- b` 被解析成 `a` 内的缩进代码块 | `  - b`（2 空格），`b` 是 `a` 的子项 |
| `-\ta` / `- b` | ` - b`（1 空格），两项仍同级 | `    - b`（4 空格），`b` 是 `a` 的子项 |
| `- a` / `- b`、`1. a` / `2. b` 等常规写法 | 2 / 3 空格 | 不变 |

## What Changes

- TAB 的目标列改取 `src/preview/containers.ts` 的 `commonMarkItemContentColumn`（解析器同口径的 CommonMark 内容列）；marker 列改为按制表位展开的视觉列。
- 合同：keymap-commands「列表行缩进键与有序编号重排」MODIFIED，内容列定义改为 CommonMark 内容列并写入不变量，新增两个场景。
- 只影响 marker 后有 tab 或空白超过 4 列的项（以及 marker 前有 tab 的行）；常规写法逐字节不变（既有 55 条单测原样通过）。

## 不变量

Tab 后被缩进的项 SHALL 成为上一项的子项（解析树 ListItem 父子关系），且缩进写入不越过 CommonMark 内容列 + 3（不变成缩进代码块）；紧接着 Shift-Tab SHALL 逐字节还原。

属性测试 `tests/unit/list-tab-content-column-dec14.test.ts`：marker（- * + 1. 1) 任务框）× marker 后空白（1–7 空格、tab、空格 + tab 混合，11 种）× 嵌套深度 0–2 × 引用前缀有无，全组合穷举，定义域内 396 例。修订前 186 / 396 违反（反向必红），修订后 0。

## 评审 r1 返修（列 / 字节混用）

修订后的位移量是视觉列，但 SHIFT+TAB 与续行的删除原先按字节截：行首空白含 tab 时删多、层级跳级。

| 源码与操作 | r1 前 | 返修后 |
|---|---|---|
| `- a` / `  - b` / ` \t- c`，第 3 行 Shift-Tab | `- c`（跳两级到顶层） | `  - c`（回到 `b` 同级） |
| `  - a` / `    -\tb` / `\t  c`，选第 2–3 行 Shift-Tab | 续行 `c` 被删到第 0 列 | `\tc`（跟随 marker 左移 2 列） |

- 删除改为「删到目标列」：末尾空格够删时只删空格，否则整段可删空白重写为空格（写入侧仍不产 tab）。
- 续行在所属项 marker 行本次有实际位移时跟随该位移，不再按内容列宽（marker 后是 tab 时，移动前后内容列宽不同，TAB → Shift-Tab 回不到原样）。
- 属性测试补「行首缩进含 tab」「续行」两维与「直接 Shift-Tab」一组；差分探针（2632 例）按结构口径对拍修前，三项均无新增失败。

## Impact

- 代码：`src/list-indent.ts`（`itemMarkerColumn` / `itemMarkerContentOffset`）、`src/preview/containers.ts`（注释）。
- 无配置、无数据迁移。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `56e80cbb`；分支 `fix-list-tab-offset-dec14`，tip `e948198f`，合入 origin/master `36f56a90` 于 `90feed5e`） | 实现 `351cb865`；评审 r1 返修 `462690e6` / `adca2930` / `19a0af83`；r1-delta P3-2 `e948198f`（只改单测） |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | 分支 tip `e948198f`：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`，整档 visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`（`19a0af83`），退出码均 0（`.local/missions/fix-list-tab-offset-dec14/`，lead 提供读数）。合并 tip `90feed5e`（合入 origin/master `36f56a90`，无冲突）：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`，退出码 0（`gate-quick-merge-90feed5e.log`）；整档 visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`，退出码 0（`gate-visual-merge-90feed5e.log`，`GATE PASS visual-regression 1559s`，按队列取锁，零基线差异、零 `--update`）。合并 tip 重跑 visual 的理由：origin/master 新增的 `fix-math-window-span-dec14` 触及 `src/preview/math-lex.ts` / `math.ts` 渲染面 |
| native PASS | 是 | 真机 `43-list-tab-indent`、`888-list-line-indent`、`890-logical-line-selection-tab` 3/3 PASS（另跑 `53b-drag-through-constructs-dec14` PASS），在 `e948198f` 上，Alex 批准的 2026-12-14 16:01–16:04 时段；run 目录 `.local/acceptance/2026-12-14-fix-list-tab-offset-runs/`（各场景 `status.txt` = PASS）。合并后未再跑真机（Alex 只批准了该时段，且合并带入的 master 改动不碰列表缩进） |
| 独立评审 | 是：r1 needs-changes 绑 `81aca188`（P2-1 凸排按字节截、P2-2 backlog 条目缺失、P3-1 属性测试缺维度）→ r1-delta clean-with-nits 绑 `19a0af83` | `.local/reviews/fix-list-tab-offset-dec14-r1.md`、`…-r1-delta.md`；其后 `e948198f` 只改 `tests/unit/list-tab-content-column-dec14.test.ts`（r1-delta P3-2：行首 tab × 续行组加 marker 后空白含 tab 维度与「续行回到原列」断言），lead 核过 diff stat |
| archived | 是（归档提交 `f94fdb33`；`--archived` PASS） | `--archived` PASS（1 条 MODIFIED / 79 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 由 lead 代裁、不送 Alex（只改变原本出错的两类结果，常规写法逐字节不变），依据 Alex 2026-12-14「采纳，请你安排。」+「确定 bug 直接修」；见「依据」。TAB→Shift-Tab 判据用解析树结构签名也是 lead 代裁，评审核实 47 例文本差异全部来自 `10.` 重排。
2. **独立 reviewer**：r1 needs-changes 绑 `81aca188` → r1-delta clean-with-nits 绑 `19a0af83`（见上表）。
3. **tasks**：全勾。
4. **门禁与真机证据**：见上表，machine 与 native 分列。
5. **规格对账（归档前读数，合并后的 master）**：见「归档前读数（合并后）」。

### 已知边界

marker 后紧跟 tab 的两类既有缺陷已另立项；属性测试按定义域排除并有注释。

### 归档前读数（合并后）

合并后的 master（`56e80cbb` 之上）：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 3 份 delta，3 条 MODIFIED，对比 115 段，无静默丢段；…）`（合计含其他活跃 delta，本 change 为 1 MODIFIED）；`validate --all --strict` `Totals: 35 passed, 0 failed (35 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`；归档跟踪队列有且仅有一条本 change 条目。

### 归档后（归档时填写）
- 合并提交：`56e80cbb`（`git merge --no-ff`；分支已含 origin/master `36f56a90`，合并时 origin/master 未前进，无冲突）。
- 归档提交：`f94fdb33`（父提交为归档前记录）；并入后的 living spec `openspec/specs/keymap-commands/spec.md`（+31 / −6 行）；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-list-tab-offset-dec14`，exit 0）：`Task status: ✓ Complete`；`keymap-commands: update`（`~ 1 modified`）；`Totals: + 0, ~ 1, - 0, → 0`；`Specs updated successfully.`；`Change 'fix-list-tab-offset-dec14' archived as '2026-12-14-fix-list-tab-offset-dec14'.`；`openspec-links: PASS（校验 778 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-14-fix-list-tab-offset-dec14：1 条 MODIFIED，对比 79 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-14 16:38）。
- 归档后 `validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `keymap-commands`）。
