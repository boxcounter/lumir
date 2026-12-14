# Proposal: 同选的同级列表项一起 TAB 后保持同级；marker 后 tab 的宽度漂移（待裁决）

- Change ID: fix-tab-sibling-follow-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（评审/裁决），AI agent（起草与实现）
- 状态: 缺陷 (2) 已实现（分支 fix-tab-after-marker-dec14），节点 1 由 lead 代裁为合同精化（不扩写回面）；缺陷 (1) 移到「待裁决的后续」，已送 Alex

## 依据

上一个 change fix-list-tab-offset-dec14（已归档）的「已知边界」：marker 后紧跟 tab 的两类既有缺陷另立项。两者都是修订前就有的行为，按 Alex「确定 bug 直接修」口径处理；合同先行（docs/process/rendering-defect-contract-first.md）。

## Why

### 缺陷 (2)：同选的同级项一起 TAB，后一项多缩一层

合同原文：项首行 TAB 的目标列 = 上一同级项的内容列。上一同级项也在本次选区里、刚被右移时，这条取的是它**移动前**的内容列。常规写法下「上一项移动前的内容列」恰好等于「它移动后的 marker 列」，所以两项仍同级；这个等式只是巧合。marker 后是 tab 时，上一项右移后 tab 变窄、内容列不动，后一项落到它的内容列，成了它的子项：

| 源码（全选后按 Tab） | 修订前 | 修订后 |
|---|---|---|
| `- p` / `-\ta` / `\tac` / `-\tb` / `\tbc` | `b` 写 4 空格，成为 `a` 的子项（缩了两级）；再按 Shift-Tab 回不到原结构 | `b` 写 2 空格，与 `a` 同为 `p` 的子项 |
| `- p` / `- a` / `- b` 等常规写法 | `a`、`b` 各 2 空格 | 不变 |

## What Changes

- 合同：keymap-commands「列表行缩进键与有序编号重排」MODIFIED。项首行增加**同级联动**：上一同级项的 marker 行在行集内且本次实际右移时，目标列 = 它移动后的 marker 列；位移 0（首项无嵌套目标）时照旧按它的内容列。新增一个场景。写回面不变（仍只写行首空白）。
- 代码：`src/list-indent.ts` 的 `lineDelta` 一个分支。
- 缺陷 (1) 不在本 change 的 tasks 与 spec delta 里，见文末「待裁决的后续」。

## 不变量

原本同级的相邻项 a、b 与其上一同级项 p 同在行集内按 TAB 后，a 与 b SHALL 都成为 p 的子项且互为同级（解析树 ListItem 父子关系），各自续行仍属所属项；紧接着对 a 到末行按 SHIFT+TAB SHALL 回到原结构（每行 ListItem 链与是否缩进代码块相同），a、b 回到原 marker 列。

属性测试 `tests/unit/list-tab-sibling-follow-dec14.test.ts`：marker 6 种 × a 的 marker 后空白 11 种 × b 的 marker 后空白 3 种（空格 / tab / 空格 + tab）× 行首缩进 4 种（含 tab）× a、b 续行各 3 种（无 / tab / 4 空格）× 引用前缀有无，全组合 14256 例。父子 / 同级关系对全部满足前置条件的用例严格断言；只有缺陷 (1) 的可见症状（定义域外，等 Alex 裁决点 1）（a 或 b 的首行正文在 TAB 后落进缩进代码块，或其宽度变化引起的续行 / 还原失败）记为待裁决、不判失败。

| 读数 | 定义域内 | 待裁决（缺陷 (1)） | 违反 |
|---|---|---|---|
| 修订前（反向必红） | 7824 | 2724 | 756 |
| 修订后 | 7284 | 3264 | 0 |

## Impact

- 代码：`src/list-indent.ts`。无配置、无数据迁移。
- 视觉 / 真机：m239-list-tab-indent 视觉 spec；真机场景 43 / 888 / 890 回扫（待 lead 申请时段）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `c469d2e8`；分支 `fix-tab-after-marker-dec14`，tip `7a3007f2`，已含 origin/master `63959a3f`） | 实现 `73e6233f`；评审 r1 P3 返修 `4443befa`；tasks / backlog `152e9c2b`、`7a3007f2` |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | 分支 tip `4443befa`：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`；`a3549ccf`：整档 visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`，退出码均 0（`.local/missions/fix-tab-sibling-follow-dec14/`，lead 提供读数）。合并 tip `7a3007f2`：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`，退出码 0（`gate-quick-merge-7a3007f2.log`）。合并后 visual 沿用 `a3549ccf`：合并时 origin/master 无新增提交（分支已含 `63959a3f`），`4443befa` 之后只改注释 / 测试 / delta 文字 / tasks / backlog（lead 核过 src 非注释改动 0） |
| native PASS | 是 | 真机 `43-list-tab-indent`、`888-list-line-indent`、`890-logical-line-selection-tab` 3/3 PASS，在 `4443befa` 上，Alex 2026-12-14 18:49 批准时段；run 目录 `.local/acceptance/2026-12-14-fix-tab-sibling-follow-runs/`（各场景 `status.txt` = PASS）。本次未再跑真机 |
| 独立评审 | 是：r1 clean-with-nits，绑 `a3549ccf` | `.local/reviews/fix-tab-sibling-follow-dec14-r1.md`；其后 `4443befa`（更正「空白更宽多缩一层」说法、待裁决样本保留 marker 列相同断言，反向必红 1008/2724；src 非注释改动 0，lead 核过）、`152e9c2b` 与 `7a3007f2`（tasks、backlog） |
| archived | 是（归档提交 `56b3213d`；`--archived` PASS） | `--archived` PASS（1 条 MODIFIED / 86 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 由 lead 代裁、不送 Alex（合同精化，只写行首空白），依据 Alex 2026-12-14「采纳，请你安排。」+「确定 bug 直接修」；见「依据」。缺陷 (1) 不在本 change，等 Alex 裁决点 1。
2. **独立 reviewer**：r1 clean-with-nits 绑 `a3549ccf`（见上表）。
3. **tasks**：全勾。
4. **门禁与真机证据**：见上表，machine 与 native 分列。
5. **规格对账（归档前读数，合并后的 master）**：见「归档前读数（合并后）」。

### 归档前读数（合并后）

合并后的 master（`c469d2e8` 之上）：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 3 份 delta，3 条 MODIFIED，对比 122 段，无静默丢段；…）`（合计含其他活跃 delta，本 change 为 1 MODIFIED）；`validate --all --strict` `Totals: 35 passed, 0 failed (35 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`；归档跟踪队列有且仅有一条本 change 条目。

### 归档后（归档时填写）


## 待裁决的后续（不在本 change 范围）

### 缺陷 (1)：行首插空格改变 marker 后 tab 的展开宽度（未修，待裁决）

tab 按 4 列制表位展开。TAB 在 marker 前插 N 个空格后，marker 后那个 tab 的展开宽度随之改变，项自身的「marker 列到内容列」宽度跟着变。例：`\t- \tb` 右移 2 列后，`-` 后空白从 3 列变成 5 列；超过 4 列时 CommonMark 把内容列定为 marker 后一列，首行正文变成缩进代码块。属性测试里这一类 3264 例（见下）。

### ⚠ 裁决点 1：缺陷 (1) 是否扩展写回面

背景：合同现在规定一次 TAB / SHIFT+TAB 的写回只能是行首空白、受影响有序项的 marker 数字段与后代宽度补偿。缺陷 (1) 的根因在 marker **之后**的那个 tab，只改行首空白无法让它的展开宽度不变。

- **A（推荐）扩展写回面：必要时把 marker 后的空白重写为等宽空格。** 只在本次位移会改变该段空白的展开宽度时触发（段内含 tab），重写为与移动前同宽的空格，内容列随 marker 一起平移。得到：缺陷 (1) 全部消失，属性测试撤掉待裁决分类；TAB → SHIFT+TAB 后结构还原。代价：合同的「最小写回」多一类写回面；源码里那个 tab 被换成空格，逐字节还原不再成立（结构与列还原成立）；编号重排的 marker 宽度变化（`9.` → `10.`）同样会改变其后 tab 的宽度，需一并覆盖。
- **B 只写行首空白，改选插入量**：把插入量凑成不改变 tab 宽度的值（4 的倍数）。代价：目标列不再是上一项的内容列，常有多缩一层或缩进不足，破坏已裁决的结构目标。不推荐。
- **C 保持现状**：记为已知边界。代价：`\t- \tb` 这类源码 TAB 后首行正文变成缩进代码，用户看得到；只影响「marker 前与后都有 tab」或「marker 后 tab 的位置跨制表位」的写法，常规写法不受影响。

推荐 A：写回面扩展限定在「marker 后、内容前」的空白段，且只在宽度会变时触发，不碰 marker 与正文字符；这是让 TAB 的结果与解析器一致的最小改动。

状态：已由 lead 送 Alex；裁决后另立 change 实现，届时撤掉属性测试的「待裁决」分类。

### 归档后 — 2026-12-14：

- 合并提交：`c469d2e8`（`git merge --no-ff`；分支已含 origin/master `63959a3f`，合并时 origin/master 未前进，无冲突）。
- 归档提交：`56b3213d`（父提交为归档前记录）；并入后的 living spec `openspec/specs/keymap-commands/spec.md`（+11 / −1 行）；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。上文「待裁决的后续」（缺陷 (1) 与 ⚠ 裁决点 1）保留为本归档件里的文字记录，不实现；Alex 裁决后另立 change。
- 包装器输出（`node scripts/openspec-archive.mjs fix-tab-sibling-follow-dec14`，exit 0）：`Task status: ✓ Complete`；`keymap-commands: update`（`~ 1 modified`）；`Totals: + 0, ~ 1, - 0, → 0`；`Specs updated successfully.`；`Change 'fix-tab-sibling-follow-dec14' archived as '2026-12-14-fix-tab-sibling-follow-dec14'.`；`openspec-links: PASS（校验 778 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-14-fix-tab-sibling-follow-dec14：1 条 MODIFIED，对比 86 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-14 18:59）。
- 归档后 `validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `keymap-commands`）。
