# editor-live-preview 增量规格

> 起草注记（非规格正文）：本 change 复用 `propose-table-selection-shape-dec09` 的会话感知机制（session-aware
> joinToEvent / per-session marker / composition settle），把「一段 IME 组合 = 一个撤销步」的收口从 cell 矩形
> 扩展到全部线性文本。列表 marker 规则（329fda90）不改写，仍由「列表内容起点输入的跨层一致性」requirement 持有；
> 本 requirement 只陈述可观察的撤销分组合同，机制复用与依赖见 design.md。

## ADDED Requirements

### Requirement: 普通文本的 IME 组合撤销分组

任意可编辑线性文本上下文（普通段落、列表、代码、表格单 cell）中，一段完整 IME 组合（含组合更新、组合中删除与组合提交）SHALL 是**一个**撤销步：一次 ⌘Z 恢复组合前文档与选区，一次 ⌘⇧Z 恢复组合后状态。组合提交 MUST NOT 产生空撤销步——撤销栈 MUST NOT 出现「本次 ⌘Z 不改文档」的空事件（WKWebView 拼音提交的既有缺陷：组合事件在 `deleteCompositionText` 之后变空，`insertFromComposition` 因此另起事件）。

组合以空串结束（取消）时 SHALL 不留撤销步：撤销栈深度回到组合前，文档与选区回到组合前，随后的 ⌘Z 撤的是组合前的那一步用户编辑。

组合 MUST NOT 并入早于本次组合的无关撤销步：组合回读 MUST NOT 因 userEvent 恰好是精确的 `input.type.compose`（compositionend 之后到达、不带 `.start`）而无视时间与相邻性并入任意前一个事件。

普通拉丁键入（非组合的 `insertText`）的撤销分组 SHALL 不变：本次组合会话 MUST NOT 影响不含组合事件的普通键入的分组粒度。

`input.type.compose.start` MUST NOT 因与前一笔普通输入时间相邻而并入同一历史事件（列表 marker 规则，329fda90）。本 requirement 复用同一会话机制但 MUST NOT 改写该规则：普通组合仍不与刚键入的列表 marker 并组。

#### Scenario: 普通段落拼音提交一次撤销

- **WHEN** 在普通段落先键入 `abc`，再用中文输入法（拼音）组合输入并提交 `是`
- **THEN** `abc` 与 `是` 各是一个撤销步：第一次 ⌘Z 回到 `abc`（删掉 `是`），第二次 ⌘Z 回到键入前；中间 MUST NOT 出现「⌘Z 但文档不变」的空撤销步

#### Scenario: 取消不留撤销步

- **WHEN** 在普通段落组合输入 `s`、`h`、`i` 后按 Esc 取消（未提交）
- **THEN** 文档与选区回到组合前，撤销栈深度与组合前相同（取消不新增撤销步）；随后的 ⌘Z 撤的是组合前的那一步用户编辑，不是本次取消

#### Scenario: 组合不并入更早的无关步骤

- **WHEN** 键入一段普通文本后间隔较长时间（超过 CM 分组窗口），开始一次只产生最终提交回读的组合——其首拍回读落在 compositionend 之后、被标为精确 `input.type.compose`——并提交
- **THEN** 该组合是独立的一个撤销步：一次 ⌘Z 只撤掉本次组合，MUST NOT 连同更早那段无关文本一起撤掉

#### Scenario: 普通拉丁键入分组不变

- **WHEN** 在普通段落用拉丁字符连续键入一段文本（非 IME 组合路径）
- **THEN** 撤销分组粒度与本 change 之前逐值相同（同一段连续键入在 CM 分组窗口内并成一组、间隔超过窗口则分开），MUST NOT 因新增组合会话机制而改变

#### Scenario: 列表 marker 规则保持

- **WHEN** 在列表项键入后立即开始 IME 组合（组合与刚键入的 marker 时间相邻）
- **THEN** 组合的首拍 `input.type.compose.start` 不与刚键入的列表 marker 并进同一历史事件——一次 ⌘Z 回到该段组合之前，不连列表 marker 一起撤掉；行为与本 change 之前逐值相同