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
| implemented | 是 | 实现提交 `073b7af4`（命令层跳过空步 + 组合首拍改标 + 非空选区取消恢复）、`ea87dbaf`（评审 r1）、`eaa39810`（评审 r1-delta：复位移到 domEventObservers + 改标跳过已知注解），收口 `5e18c3a2`（验收场景 992）、`a1204508`（design 事实核对）；已并入 master（`3fcae1de` merge）；未合并（本 worktree tip） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0；单测 2610 条全绿（含新增 13 条）；visual 两引擎（评审同款 10 spec）577 passed / 11 skipped（含像素层）+ 多行取消 spec 两引擎 2 passed；openspec validate 43 passed |
| native PASS | 否：待真机 | 场景 992（`node scripts/acceptance/run.mjs 992`）已写好并过 `--check`，待 Alex 真机拼音 / Chatterfly 执行后补 `.local/acceptance/.../status.txt` |
| archived | 否：待归档 | 〔归档提交 hash + --archived PASS 读数；归档前写「否：待归档」〕 |

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节。