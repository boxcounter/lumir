# Change: tab-shift-preserves-columns-dec14

- 状态: 已合并并归档（节点 1 Alex 2026-12-14 选 A；合并 `9df0ef41`）

## 依据

已归档 change fix-tab-sibling-follow-dec14 的「待裁决的后续」：缺陷 (1)——TAB 在行首插空格后，marker 后那个 tab 的展开宽度随之改变，项的内容列跟着动，例如 `\t- \tb` 右移后首行正文变成缩进代码块。⚠ 裁决点 1 的选项 A 是「必要时把 marker 后的空白重写为等宽空格」。

Alex 2026-12-14 裁决原话：「选 A。」

按 lead 向 Alex 讲解的口径落地：不写成「tab 会变宽时换成空格」的条件特例，而是重新定义 Tab / Shift-Tab：把这一行（及跟随移动的续行）的内容整体移动 N 列；移动后，行首到正文之间每个字符的屏幕位置恰好是原位置 ± N。合同里「只改行首空白」这条限制由该定义取代。

## Why

合同只允许写行首空白时，marker 后的 tab 会随起始列改变展开宽度（4 列制表位）。属性测试里这一类共 3264 例（同级联动测试）被记为「待裁决」、不判失败；内容列测试里同类样本被排除在定义域外。用户可见症状是 TAB 后首行正文变成缩进代码，或续行脱离、SHIFT+TAB 回不到原结构。

## What Changes

- 合同：keymap-commands「列表行缩进键与有序编号重排」MODIFIED。新增「列位移定义」与不变量；最小写回增加「marker 后空白段等宽重写」一类；同级联动场景的期望输出更新；新增三个场景（tab 变宽、编号重排宽度变化、只有空格的写法逐字节不变）。
- 代码：`src/list-indent.ts` 新增 `preserveColumns`，在已有 changes 之后补写 marker / 任务框之后含 tab 且展开宽度会变的空白段。步长逻辑不变。
- 测试：两份属性测试撤掉「待裁决」与定义域外排除，全分布严格断言，并加「marker 列到内容列宽度不变」断言。
- ADR 0013 第 4 条让步次序新增一档（显示与结构都不变时允许改写空白字符的写法），本 change 是首个实例。

## 不变量

TAB / SHIFT+TAB 把一行（及跟随移动的续行）的内容整体移动 N 列：写入点到正文第一个字符之间每个字符的屏幕列 SHALL 恰好是原列 ± N，写入点之前不动。推论：项自身「marker 列到内容列」宽度不变；TAB → SHIFT+TAB 后结构（每行 ListItem 链、是否缩进代码块）与正文列还原，文件不要求逐字节还原。

属性测试：
- `tests/unit/list-tab-sibling-follow-dec14.test.ts`：全组合 14256 例中满足前置的 10548 例全部严格断言（此前 7284 判定 + 3264 待裁决）。
- `tests/unit/list-tab-content-column-dec14.test.ts`「行首缩进含 tab × 续行」：此前宽度变化样本 `cases--; continue`，现计入并断言宽度不变，13002 例。

反向必红（去掉 `preserveColumns` 补写，证据 `.local/missions/tab-shift-preserves-columns-dec14/reverse-red.log`）：同级联动全组合 7020 / 10548 条违反；内容列 × 续行全组合 5639 / 13002 条违反；两处定点用例红。修订后全部 0 违反。

常规写法逐字节不变：评审 fix-list-tab-offset-dec14 r1 的差分探针（`zz-diff.mts`，前 2000 例为常规写法）对 origin/master 与本分支：`REG {"n":2000,"same":2000}`。全分布 2632 例里 TAB 结果不同 84 例，均为含 tab 写法；SHIFT+TAB 结构与正文列还原失败数修订前后同为 75。

## Impact

- 代码：`src/list-indent.ts`。无配置、无数据迁移。
- 视觉 / 真机：m239-list-tab-indent 视觉 spec；真机场景 43 / 888 / 890 回扫需 lead 申请时段。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `9df0ef41`；分支 `tab-shift-preserves-columns-dec14`，tip `ad2a40c6`，合入 origin/master `de774e81` 于 `e6f634e8`） | 实现 `77003237`；ADR 0013 定稿 `25c142c8`；提案 `87bdb9cf`；评审 r1 返修 `d8a4328f`；tasks / backlog `06091603`、`ad2a40c6` |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | 分支：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`（`d8a4328f`），整档 visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`（`87bdb9cf`），退出码均 0（`.local/missions/tab-shift-preserves-columns-dec14/`，lead 提供读数）。合并 tip `e6f634e8`：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`，退出码 0（`gate-quick-merge-e6f634e8.log`）。合并后 visual 沿用 `87bdb9cf`：`87bdb9cf` 起 src 未改（`git diff --quiet 87bdb9cf ad2a40c6 -- src` exit 0，lead 核过）；合入的 origin/master 新增提交（open-file-on-vault-reveal-dec14）只触 `src/main.ts`、`src-tauri/tauri.conf.json`、验收场景 898 与归档文档，不触 `src/list-indent.ts`、`src/preview/**`、`style.css`，与本 change 无文件重叠 |
| native PASS | 是 | 真机 `43-list-tab-indent`、`888-list-line-indent`、`890-logical-line-selection-tab` 3/3 PASS，在 `87bdb9cf` 上；run 目录 `.local/acceptance/2026-12-14-tab-shift-runs/`（各场景 `status.txt` = PASS）。本次未再跑真机 |
| 独立评审 | 是：r1 needs-changes 绑 `87bdb9cf`（P2-1 / P3-1 / P3-2，由 `d8a4328f` 收）→ r1-delta clean 绑 `ad2a40c6`（src 自 `87bdb9cf` 未改） | `.local/reviews/tab-shift-preserves-columns-dec14-r1.md`、`…-r1-delta.md` |
| archived | 是（归档提交 `d1bf38ac`；`--archived` PASS） | `--archived` PASS（1 条 MODIFIED / 88 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 = Alex 2026-12-14「选 A。」（见「依据」）；ADR 0013 定稿 accepted 的 Alex 原话「通过。而且不需要发给我再审最终版。」，lead 授权的三处改动，评审已核未越界。
2. **独立 reviewer**：r1 needs-changes 绑 `87bdb9cf` → r1-delta clean 绑 `ad2a40c6`（见上表）。
3. **tasks**：全勾。
4. **门禁与真机证据**：见上表，machine 与 native 分列。
5. **规格对账（归档前读数，合并后的 master）**：见「归档前读数（合并后）」。

### 归档前读数（合并后）

合并后的 master（`9df0ef41` 之上）：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 3 份 delta，3 条 MODIFIED，对比 124 段，无静默丢段；…）`（合计含其他活跃 delta，本 change 为 1 MODIFIED）；`validate --all --strict` `Totals: 35 passed, 0 failed (35 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`；归档跟踪队列有且仅有一条本 change 条目。

### 归档后（归档时填写）
- 合并提交：`9df0ef41`（`git merge --no-ff`；分支先合入 origin/master `de774e81` 于 `e6f634e8`，无冲突，合并时 origin/master 未再前进）。
- 归档提交：`d1bf38ac`（父提交为归档前记录）；并入后的 living spec `openspec/specs/keymap-commands/spec.md`（+35 / −7 行）；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs tab-shift-preserves-columns-dec14`，exit 0）：`Task status: ✓ Complete`；`keymap-commands: update`（`~ 1 modified`）；`Totals: + 0, ~ 1, - 0, → 0`；`Specs updated successfully.`；`Change 'tab-shift-preserves-columns-dec14' archived as '2026-12-14-tab-shift-preserves-columns-dec14'.`；`openspec-links: PASS（校验 778 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-14-tab-shift-preserves-columns-dec14：1 条 MODIFIED，对比 88 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-14 20:22）。
- 归档后 `validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `keymap-commands`）。
