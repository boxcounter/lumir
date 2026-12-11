# Proposal: 修复普通文本 IME 组合的撤销分组（空撤销步 + 组合并入无关步骤）

- Change ID: `fix-ime-undo-grouping-dec11`
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

WKWebView 下每次普通拼音提交都会在撤销栈里留下一个**空撤销步**：组合事件在 `deleteCompositionText` 之后变空（首拍 marked text 被删回零），随后 `insertFromComposition` 因 `@codemirror/commands` 6.11.1 dist L501 的 `!lastEvent.changes.empty` 前置判据而另起一个新事件。于是打中文后每隔一次 ⌘Z 都不做事——第二次 ⌘Z 是不改文档的空操作。

真机 trace 证据：`rect-ime-p1-commit.jsonl` 里 t=17449 的 undo 事务 `doc:false, changes:[]` 就是这个空撤销步（矩形组合提交后的现场；同一合并机理在普通段落同样成立）。评审实验 E 在 EditorState + history 层按 trace 事务序复现普通段落：`abc:2 s:3 … delMarked:3(空) 是:4`，undo 序列第二步是空操作。

另有一个相关潜在缺陷 F：组合回读若恰好落在 compositionend 之后（`compositionFirstChange` 已被 view 清空），会被标成精确的 `input.type.compose`（不带 `.start`），CM dist L507 对此**无视时间与相邻性**并入任意前一个事件——实验 F 里 10 分钟前的 `abc` 被一次 ⌘Z 一起撤掉。此路径在 WKWebView 上是否出现尚未原生验证（评审记为 run F）。

Alex 2026-12-11 裁决「修」此 master 缺陷。相关机制正在 `impl-table-selection-shape-dec10` 分支上构建（会话感知 joinToEvent / per-session marker / composition settle），本 change 复用该机制而不是另造一套。

证据索引：native trace `…/.local/acceptance/2026-12-11-table-selection-native/266g-run2/traces/rect-ime-p1-commit.jsonl`；实验 E/F `…/.local/reviews/impl-table-selection-shape-dec10/probes/zz-ds14-history-exp.mjs` 与 `.out.txt`；设计评审 `…/.local/reviews/impl-table-selection-shape-dec10/design-review-s14.md`（DS14-P2-4 把 E/F 划为该 change 范围外并建议另立项）。

## What Changes

把「一段 IME 组合 = 一个撤销步」的收口从 cell 矩形扩展到**全部线性文本**（普通段落、列表、代码、单 cell），合同逐条如下（对应 specs 增量的一条 ADDED requirement）：

1. **一次提交一个撤销步，无空撤销步**：一段完整组合（含组合更新、组合中删除与组合提交）SHALL 是一个撤销步；一次 ⌘Z 恢复组合前文档与选区，MUST NOT 产生「本次 ⌘Z 不改文档」的空撤销步。
2. **取消不留步**：组合以空串结束（取消）时 SHALL 不留撤销步，撤销栈深度与文档、选区都回到组合前。
3. **组合不并入更早的无关步骤**：组合回读 MUST NOT 因 userEvent 恰为精确的 `input.type.compose` 而无视时间与相邻性并入任意前一个事件。
4. **普通拉丁键入分组不变**：非组合的 `insertText` 键入 SHALL 保持既有分组粒度，MUST NOT 因新增组合会话机制而改变。
5. **列表 marker 规则保持**（commit 329fda90）：`input.type.compose.start` MUST NOT 因与前一笔普通输入时间相邻而并入同一历史事件——普通组合仍不与刚键入的列表 marker 并组。

实现上**复用** `propose-table-selection-shape-dec09` 的会话感知机制（`src/ime-collapse-session.ts` 的会话 StateField、`sessionJoinToEvent`、`settleImeCollapse`、per-session marker、`composition-settle.ts`），只把会话开启条件从「非线性选区」放宽到「全部组合」，并把线性会话（无收拢垫底）的精确 `input.type.compose` 回读改标以绕开 L507 的无条件并入。**本 change 依赖该 change 先落地**（共享 joinToEvent / settle / marker 代码），不另建第二套机制。

## Non-goals

- 不改撤销/重做的键位绑定、菜单路径与 dirty/保存链路（那是 `keymap-commands`「撤销与重做」requirement 既有内容）。
- 不改 cell 矩形 / 组合形状上的组合撤销分组——那是 `propose-table-selection-shape-dec09` 的范围，本 change 只接线性文本。
- 不做 Emacs 链式 undo，不动 CM history 的 `minDepth` / `newGroupDelay` 全局参数。
- 不新增第二套 session / joinToEvent / settle 机制，不改写源文件格式（ADR 0003 §3）。

## Impact

- 影响的 specs：`editor-live-preview`（新增一条 requirement；列表 marker 规则仍由「列表内容起点输入的跨层一致性」requirement 持有，本 change 不改写它）。
- 影响的代码/系统：`src/editor.ts` 的组合会话开启挂点与 `sessionJoinToEvent`、`src/ime-collapse-session.ts` 的 settle / 取消判定（复用并放宽会话开启条件）、组合回读的 userEvent 改标。
- 关联约束：ADR 0002（history 扩展、性能合同）；ADR 0003 §3（不改写源文件）。
- 依赖：`propose-table-selection-shape-dec09` 先落地（共享 joinToEvent / settle / marker 代码）。

## 待 Alex 裁决

无。两个近裁决点都已由既有裁决覆盖：F（组合并入无关步骤）为「潜在、未经原生验证」的缺陷，Alex 2026-12-11 已裁决「修」且写进本 change 合同，不另设取舍；取消后 ⌘⇧Z 的语义沿用 table-selection change 已批准的「取消等价于撤销收拢」口径（线性取消无收拢，⌘⇧Z 只是 no-op，更无害）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔commit hash；已合并写 merge hash〕 |
| released | 否 | 〔版本号 + release index；本批不打包写原因〕 |
| machine PASS | 否 | 〔GATE RESULT 原文行 + 退出码；或命令 + 计数 + 日志〕 |
| native PASS | 否 | 〔场景 id + .local/acceptance/... 的 status.txt；无真机项写原因〕 |
| archived | 否：待归档 | 〔归档提交 hash + --archived PASS 读数；归档前写「否：待归档」〕 |

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节。