# Design: 普通文本 IME 组合的撤销分组

## 1. 现场与根因

撤销分组由 CM history 的事件合并决定（`@codemirror/commands` 6.11.1 dist `addChanges`，L500–510）。合并判据是一条 `if`：

```
lastEvent && lastEvent.changes && !lastEvent.changes.empty && event.changes &&
  (!userEvent || joinableUserEvent.test(userEvent)) &&
  ((!lastEvent.selectionsAfter.length && time - this.prevTime < newGroupDelay &&
      config.joinToEvent(tr, isAdjacent(lastEvent.changes, event.changes))) ||
      // For compose (but not compose.start) events, always join with previous event
      userEvent == "input.type.compose")
```

两个缺陷各由一个子判据造成：

### 1.1 空撤销步（L501 前置判据）

普通拼音提交的事务序（native trace `rect-ime-p1-commit.jsonl` 同序，普通段落实验 E 复现）：

```
insertCompositionText "s" → compose.start，起事件 3
insertCompositionText "h"、"i" → compose，L507 并入事件 3
deleteCompositionText [45,48,""] → compose，L507 并入事件 3，事件 3 的 ChangeSet 合成为空
insertFromComposition "是" → compose，但 L501 的 !lastEvent.changes.empty 为假，起事件 4
```

即组合事件在 `deleteCompositionText` 之后变空，`insertFromComposition` 无法并入，只能另起事件。真机 t=17449 的 undo 事务 `doc:false, changes:[]` 就是那个空事件——第二次 ⌘Z 是空操作。

### 1.2 组合并入无关步骤（L507 无条件并入）

组合的首拍回读若落在 compositionend 之后（`compositionFirstChange` 已被 view L5334 置空），userEvent 是精确的 `input.type.compose`（不带 `.start`）。L507 对这种情况**无条件并入**前一个事件，不查时间、不查相邻、不查 joinToEvent。实验 F：`abc` 之后 10 分钟来一条这种提交回读，被并入 `abc`，一次 ⌘Z 同时撤掉两者。该路径在 WKWebView 上是否出现未经原生验证。

Lumir 自己的 `joinToEvent`（master `src/editor.ts:2676-2677`，来自 329fda90）对 `input.type.compose.start` 一律返回 false，只影响首拍（`.start`）的并入；它管不到 L507 这条「精确 `.compose` 无条件并入」的旁路，也管不到 L501 的「前事件为空即短路」。所以两缺陷都要在 history 层用会话机制收口，而不是只改 joinToEvent。

## 2. 复用 table-selection change 的会话机制

`impl-table-selection-shape-dec10` 分支（change `propose-table-selection-shape-dec09`）已构建好一套在 history 层解决撤销分组的机制，见其 design.md §14 与 `src/ime-collapse-session.ts`。本 change **直接复用**，不另建第二套：

- **会话 StateField** `imeCollapseSessionField`：会话 = 「compositionstart → 组合回读 → 结算」生命周期，由收拢事务的 effect 开启，`setState` 换文档天然清掉。会话里维护「收拢之后的组合净改动」逐拍 compose，改名对账（`appRewrite` + `addToHistory:false`）不结束会话、用 `ChangeSet.map` 变基。
- **会话感知 joinToEvent** `sessionJoinToEvent`：会话事务（收拢 + 组合回读）恒并组；普通事务保留 329fda90 语义（`adjacent && userEvent !== "input.type.compose.start"`）。
- **per-session marker** `imeSessionMarker` + `imeSessionMarkerInvertedEffects`：会话内 beat / rename 事务打 marker，结算只数/撤当前会话 id 的事件。
- **结算** `settleImeCollapse`：先判取消（净改动为空）→ 撤带 marker 的事件；再判提交（栈顶恰好一个带 marker 的事件 = 单事件覆盖整个会话）；否则退路 ChangeSet 合成重放。
- **结算调度** `composition-settle.ts`（consumer `rect-ime`）：等 pending MutationRecord 清空后只跑一次判定；blur / 切标签 / 结算超时都回调结算。

这套机制已把「收拢 + 组合提交合成一个撤销步、取消撤回」在 cell 矩形上打通。本 change 把它的**会话开启条件**从「非线性选区」放宽到「全部组合」，并补线性会话特有的一处改标（§3.2）。

## 3. 线性组合的会话化

### 3.1 开启会话（compositionstart，无收拢）

矩形会话的锚是「收拢」（清空被覆盖 cell 的非空改动），它让组合事件始终非空、提交拍得以并入。线性文本没有收拢，所以：

- 在 compositionstart handler 里，对**线性**选区也开启会话：dispatch 一条**不改文档**的事务，带 `openImeCollapseSession` effect（`collapseChange` 为空、`preDoc` 为当前文档、`preSelection` 为当前选区）与 `isolateHistory.of("before")`。
- `isolateHistory.of("before")` 让 history 的 `prevTime` 归零（CM dist L237-239 `state.isolate()`），切断与前一事件的时间并组——这正是「组合不并入更早无关步骤」与「列表 marker 规则保持」共同的边界。
- 会话期间的组合回读（`input.type.compose*` / `input.type` / `input.delete` / `delete`）照旧由 `imeCollapseSessionField` 记作 beat，并由 `imeSessionMarkerExtender` 打 marker。

### 3.2 精确 `input.type.compose` 回读改标（修 F）

`isolateHistory` 只重置 `prevTime`，管不到 L507——L507 不看时间。要防住「精确 `input.type.compose` 回读并入任意前一个事件」，需在**线性会话活跃**时把这类回读的 userEvent 从精确 `input.type.compose` 改标为带前缀的会话专用标签（如 `input.type.compose.session`），使它走普通合并路径（L501 + 时间 + joinToEvent）而不是 L507 旁路。改标在 transactionFilter 里做（filter 在 history field update 之前运行，可整体改写 userEvent；transactionExtender 只能追加 annotation，`annotation()` 取第一个、盖不掉原始值）。

改标必须保住 `input.type.compose` 前缀：`selection-normalize.ts` 与 `imeCollapseSessionField` 都用 `isUserEvent("input.type.compose")` / `isUserEvent("input.type")` 前缀判据，`input.type.compose.session` 仍命中，组合标志与 beat 记拍不受影响。改标后普通路径下 `sessionJoinToEvent` 返回 true，配合会话边界（isolate + prevTime 归零）把回读收进本会话，而不是并入无关旧事件。

### 3.3 结算复用（修 E / 取消不留步）

线性会话直接复用 `settleImeCollapse`，三条路径都成立：

- **取消**（净改动为空，如打 `s h i` 后 Esc）：`undoMarked` 撤掉带 marker 的会话事件（那个变空的事件），撤销栈深度回到组合前；随后按 `cancelRestoreSelection` 恢复选区。
- **提交且单事件**：若组合最终只有一个带 marker 的事件（例如直接输入族整句插入），调 `recordSelectionAfterEdit` 收尾即可。
- **退路**（E 的空事件分裂：`s h i delMarked` 合成为一个空事件 + `是` 另起一个事件，栈顶两个带 marker 事件）：`undoMarked` 撤掉两者，用 `fallbackReplayChanges`（collapse + 净改动合成单条 ChangeSet，不用字符串差异）重放成一个事件，带 `isolateHistory.of("full")` + `userEvent: "input.type"`，一次 ⌘Z 回到组合前、选区正确。

净改动为空事件的空操作 ⌘Z 由此被消除——E 的复现（第二次 undo 空操作）不再出现。

## 4. 结束条件（穷举，两类分开）

沿用 table-selection change §14.2 的穷举，本 change 不改口径：

- **仍需结算判定**：blur、切标签 / 关标签 / `setState`、结算超时——在 pending 回读清空后只跑一次提交 / 取消判定；时限从 compositionend 起算、`view.composing` 为真时不计时。
- **直接放弃、不判定**：外来改文档事务（trustedLoad、backupRestore、undo / redo、Lumir 命令）——field update 置 null 并落诊断。

线性会话没有收拢，因此不存在「收拢只改选区、全空矩形」那一族退化为空事件的额外分支——线性取消的净改动恒为空（marked text 插入后删回），取消算法更简单，但复用同一份 `settleImeCollapse` 即可。

## 5. 不改的面（合同第 4、5 条）

- **拉丁键入分组不变**：会话只在 compositionstart 开启，普通 `insertText`（非组合）不触发 compositionstart、不进会话，分组粒度与现状逐值相同。
- **列表 marker 规则保持**：`sessionJoinToEvent` 的非会话分支仍是 `adjacent && userEvent !== "input.type.compose.start"`（329fda90）；线性会话开启时的 `isolateHistory.of("before")` 额外把首拍与前一笔普通输入隔开，两者叠加保证组合不与刚键入的列表 marker 并组。

## 6. 风险与已知缺口

- **F 未经原生验证**：改标修的是实验 F 的 EditorState 复现，WKWebView 上该路径是否出现、改标后组合是否继续正常未验证。以 EditorState 单测 + 原生 Pinyin / Chatterfly 验收覆盖；原生验收若见不到该路径，在验收记录里如实写「未观察到」而非断言已修。
- **会话生命周期**：会话必须放 StateField 并穷举结束条件（§4），否则 joinToEvent 与改标的影响面从一次组合扩到整篇文档——该防线由 table-selection change 建立，本 change 只是把会话开启条件放宽，不削弱它。
- **改标的覆盖范围**：改标只作用于「线性会话活跃」的精确 `input.type.compose` 回读；矩形 / 组合形状会话由 table-selection change 的收拢锚 + L507 收口，本 change 不动。
- **依赖顺序**：本 change 依赖 `propose-table-selection-shape-dec09` 先落地（共享 `src/ime-collapse-session.ts`、`sessionJoinToEvent`、`composition-settle.ts`）；对方未合并前本 change 不能实现。

## 7. 测试与验收

- **EditorState 单测**（复用 `zz-ds14-history-exp` 的派发法，显式 `Transaction.time`）：普通段落拼音提交一次撤销、无空撤销步（实验 E 反向必红：去掉会话机制即出现空事件）；普通段落取消不留步；精确 compose 回读不并入更早无关事件（实验 F 反向必红：去掉改标即并入）；拉丁键入分组不变；列表 marker 规则保持（`compose.start` 不与 marker 并组，反向必红：去掉会话门控即红）。
- **原生验收**：Alex 日常输入法——原生 Pinyin 与 Chatterfly，各验证「一次提交一次 ⌘Z、无空步、取消不留步、拉丁混打分组不变」；机器通道可行的项用验收套件 type_text / 组合模拟，无机器通道的项登记为人工观察项。