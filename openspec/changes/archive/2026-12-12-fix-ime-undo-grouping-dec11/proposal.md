# Proposal: 修复普通文本 IME 组合的撤销分组（空撤销步 + 组合并入无关步骤）

- Change ID: `fix-ime-undo-grouping-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

WKWebView 下每次普通拼音提交都会在撤销栈里留下一个**空撤销步**：组合事件在 `deleteCompositionText` 之后变空（首拍 marked text 被删回零），随后 `insertFromComposition` 因 `@codemirror/commands` 6.11.1 dist L501 的 `!lastEvent.changes.empty` 前置判据而另起一个新事件。于是打中文后每隔一次 ⌘Z 都不做事。真机 trace `rect-ime-p1-commit.jsonl` t=17449 的 undo 事务 `doc:false, changes:[]` 就是这个空步；评审实验 E 在 EditorState 层按同序复现普通段落（`abc:2 s:3 … delMarked:3(空) 是:4`）。

另有一个潜在缺陷 F：组合回读若恰好落在 compositionend 之后（`compositionFirstChange` 已被 view L5334 清空），被标成精确的 `input.type.compose`（不带 `.start`），CM dist L507 对此**无视时间与相邻性**并入任意前一个事件——实验 F 里 10 分钟前的 `abc` 被一次 ⌘Z 一起撤掉。此路径在 WKWebView 上是否出现尚未原生验证。

Alex 2026-12-11 裁决「修」此 master 缺陷。评审 r1 否掉「复用矩形会话」的实现路线（每词退路重放、compositionstart 派发撞 wikilink 合同），本修订改为命令层 + 组合首拍改标，见 design.md。

## What Changes

1. **撤销 / 重做跳过空步**（`keymap-commands`「撤销与重做」MODIFIED）：撤销 / 重做命令遇到「应用后不改变文档」的历史条目（空 ChangeSet）时继续弹下一条，直到真正改变文档或栈耗尽。每次 ⌘Z / ⌘⇧Z 必有可见变化，MUST NOT 出现空步；纯选区条目仍不可撤（与原生 macOS 一致）。作用于 md 与 code 两种模式，每击零开销（只在 ⌘Z / ⌘⇧Z 时执行）。这一条直接消掉 E，也消掉取消后 ⌘⇧Z 的空步。
2. **组合不并入无关步骤**（`editor-live-preview` ADDED）：组合首拍若以精确 `input.type.compose`（无 `.start`）到达，改标为 `.start`，由 329fda90 规则另起事件，不再被 L507 并入早于本次组合的无关步骤。改标只作用于「本次组合还没有任何 `.start` 回读」的那一拍，并保留原事务的 effects / annotations。
3. **非空选区上组合后取消恢复被替换文本**（`editor-live-preview` ADDED，⚠ 裁决点，见下）：选中一个词再打拼音、按 Esc 取消时，文档与选区回到组合前（词恢复）。判据按**结果**判（结算后的文档等于组合前删去被替换区间、且无插入），不用「组合净改动为空」、也不用 `compositionend.data`。
4. **中文之后紧接拉丁键入的分组**（`editor-live-preview` ADDED）：与现状相同，以原生 macOS TextEdit 对照为准（不写死「并组为一步」）。
5. **不经组合的整句插入**（`editor-live-preview` ADDED）：`insertText` / `insertReplacementText`（听写、Chatterfly 整句上屏）是一个撤销步，不开启组合会话，分组与现状相同。

**不再复用** `propose-table-selection-shape-dec09` 的会话机制（session / joinToEvent / settle / marker），也不在 compositionstart 派发任何事务。

## Non-goals

- 不改撤销/重做的键位绑定、菜单路径与 dirty/保存链路（键位与菜单落点沿用「撤销与重做」既有条款，只改命令内部的弹栈行为）。
- 不改 cell 矩形 / 组合形状上的组合撤销分组——那是 `propose-table-selection-shape-dec09` 的范围。
- 不做 Emacs 链式 undo，不动 CM history 的 `minDepth` / `newGroupDelay` 全局参数，不改 L501 / L507（它们是 dist 内建行为）。
- 不新增第二套会话机制，不改写源文件格式（ADR 0003 §3）。

## Impact

- 影响的 specs：`keymap-commands`（MODIFIED「撤销与重做」）、`editor-live-preview`（ADDED「IME 组合与键入的撤销分组」）。
- 影响的代码/系统：撤销 / 重做命令实现（`keymap-commands` 落点与菜单共用同一命令）；组合首拍改标（编辑器组合生命周期 + 一个 transactionFilter）；非空选区取消恢复（组合结算回调）。
- 关联约束：ADR 0002（history 扩展、性能合同——命令层方案对每次按键零开销）；ADR 0003 §3（不改写源文件）。
- 依赖：**无代码依赖**（不复用 table-selection change 的 session / joinToEvent / settle；F 改标只依赖 master 已有的 329fda90 `joinToEvent`，`src/editor.ts:2674-2677`，不改写）。有一条**语义交叠**：F 改标与矩形会话（`imeCollapseSession`，`src/ime-collapse-session.ts`）对精确 `input.type.compose` 的处理交叠，改标在矩形会话活跃时 MUST 不生效，无论哪一个 change 后合并、后合并方负责补一条两者共存的单测。另有 `composition-settle.ts` 的 consumer 类型联合是文件级接触点（见 design.md §9）。

## 节点 1：提案评审（2026-12-11 已裁决）

Alex 原话：「修。」（2026-12-11 12:58，立项修 master 上打中文后撤回多出空步的问题）；裁决点选「A。」（2026-12-11 18:00 前后，取消时恢复被替换的词）。方案要点（命令层跳过空步、首拍改标、取消恢复的机制与代价、兜底与重做语义）已由 lead 向 Alex 讲解；独立评审 r1 → r1-delta → r1-delta2 clean（`ready-for-alex: yes`）。依 AGENTS.md「已裁决事项不等开工口令」，实现排在 `propose-table-selection-shape-dec09` 归档之后。

**裁决点：选区替换后取消，被替换的文本恢复与否**（产品取舍，偏离 WKWebView 现状；**已裁决：A**）：

- 现象：选中一个词 → 打拼音 → 按 Esc 取消。WKWebView 现状（评审 r1 探针）是词被删掉、算一个撤销步；本 change 的目标行为是「取消 = 文档回到组合前（词恢复）」。原生 macOS 编辑器在这种情况下恢复与否**未经实测验证**（属经验推测）。
- 选项 A（推荐，若 TextEdit 实测恢复则采纳）：取消时恢复被替换的词——`editor-live-preview` 增量按「取消 = 文档回到组合前」写（spec 已标 ⚠ 裁决点）。
- 选项 B：保持今日 WKWebView 行为——词保持被删、一次 ⌘Z 恢复（删除选区算一个撤销步）。若选 B，spec 增量把「恢复被替换文本」场景改为「删除选区算一个撤销步」，恢复机制不写。
- 证据步骤（约 30 秒，纯人工）：在 macOS TextEdit 里选中一个词，用任一中文输入法打几个拼音字母，按 Esc，看词是否恢复。请 Alex 实测后二选一。

中文接拉丁键入的分组不是裁决点：口径写成「与现状相同，以原生 TextEdit 对照为准」（送节点 1 时说明），原生侧做一次 TextEdit 对照复核。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支 `impl-ime-undo-grouping-dec11`） | 实现提交 `073b7af4`（命令层跳过空步 + 组合首拍改标 + 非空选区取消恢复）、`ea87dbaf`（评审 r1：多行取消恢复 + 公开注解重建）、`eaa39810`（评审 r1-delta：复位移到 domEventObservers + 改标跳过已知注解）；已并入 master（`87b0a8c4` merge 3fcae1de、`2dc527d8` merge master） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | `GATE RESULT: 15/15 PASS（SKIP 0）` 退出码 0（`.local/probes/impl-ime-undo-grouping-dec11/gate-quick-after-master.log`，2dc527d8）；单测 2610 条全绿；visual 两引擎（评审同款 10 spec）577 passed / 11 skipped + 多行取消 spec 两引擎 2 passed；openspec validate 43 passed |
| native PASS | 是 | 真实 WKWebView（2026-12-12 04:13–04:36，tip 2dc527d8）：992 run1 的 commit / z1 / z2 各 PASS（`.local/acceptance/2026-12-12-ime-undo-992/`，仅第一窗有效）；拆分单窗 b 取消恢复（doc 恢复、选区 0–6 非空）/ c 中文接拉丁（是xyz）/ d Chatterfly（正常组合）/ e 多行取消（恢复、选区 3–11）各 PASS（`.local/acceptance/2026-12-12-ime-undo-992-split/`）；native auto 19/19（`.local/acceptance/2026-12-12-ime-undo-native-auto/`） |
| archived | 是 | 归档提交见「归档后」；`--archived` PASS |

### 五要件（归档前）

1. **方案已批准**：节点 1 Alex 2026-12-11「修。」（立项修 master 打中文后撤回多出空步）+ 裁决点「A。」（选区替换后取消恢复被替换的词，见 proposal「节点 1」）。实现期无静默扩 scope——diff 只含命令层空步跳过 / 组合首拍改标 / 非空选区（含多行）取消恢复 / 验收场景 992 / 单测，与「What Changes / Non-goals」一致（独立评审 r1 / r1-delta / r1-delta2 逐项核对）。
2. **独立 reviewer**：非作者 reviewer，r1 changes-requested（IUG-P2-1 多行取消未恢复 + P3 两项）→ r1-delta changes-requested（IUG-D-P2-1 事件顺序、IUG-D-P3-1 改标守卫）→ r1-delta2 clean / merge（无 P1/P2，`.local/reviews/impl-ime-undo-grouping-dec11/review-r1.md`），评审 tip `b5588880`。tip 之后 `2dc527d8` 只 merge master（1551bf33 修 m454 文案键调用点），无本 change 行为改动。
3. **tasks 完成**：tasks.md 20 项全勾；无未勾项。
4. **门禁与真机证据**：见上表 machine PASS / native PASS 两行。基线零更新（本 change 不动视觉像素面）。
5. **规格对账（归档前读数）**：keymap-commands 1 条 MODIFIED（「撤销与重做」）、editor-live-preview 1 条 ADDED（「IME 组合与键入的撤销分组」）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` `Totals: 43 passed, 0 failed`；`scripts/docs-check.sh` `docs-check: PASS`；`openspec-archive-check` 门禁模式 PASS；归档跟踪队列 `docs/backlog.md` 已落本 change 一条（唯一）。

本表只覆盖五态；workflow「归档记录要求」的两段（归档前五要件事实与指针 / 归档后归档提交 hash、包装器输出、修链读数、`--archived` 读数）已写入本节，只填表不等于完成归档记录。

### 归档后 — 2026-12-12：

- 归档提交：`e597ea32`（父提交 `b2b3968e`）；归档目录 `openspec/changes/archive/2026-12-12-fix-ime-undo-grouping-dec11/`，并入后的 living spec `openspec/specs/editor-live-preview/spec.md`（+1 ADDED）与 `openspec/specs/keymap-commands/spec.md`（~1 MODIFIED）一并提交；`docs/backlog.md` 归档跟踪条目随归档核销（改记「已归档」+ hash）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-ime-undo-grouping-dec11`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 1 added`）、`keymap-commands: update`（`~ 1 modified`）；`Totals: + 1, ~ 1, - 0, → 0`；`Change 'fix-ime-undo-grouping-dec11' archived as '2026-12-12-fix-ime-undo-grouping-dec11'`；`openspec-links: PASS（校验 762 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 5 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-fix-ime-undo-grouping-dec11：1 条 MODIFIED，对比 10 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12）。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview` / `keymap-commands`，无新建 living spec）。