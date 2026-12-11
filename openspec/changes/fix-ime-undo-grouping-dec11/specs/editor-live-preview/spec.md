# editor-live-preview 增量规格

> 起草注记（非规格正文）：本 change 修 WKWebView 下普通文本 IME 组合的撤销分组缺陷。撤销命令本身
> 的空步跳过条款见 keymap-commands 的同名 delta；本文件放组合侧的合同——组合不并入无关步骤、
> 非空选区上组合后取消恢复、中文接拉丁键入的分组、不经组合的整句插入，以及列表 marker 规则的保持。
> 机制不再复用 table-selection change 的会话（见 design.md §2），无 compositionstart 派发。

## ADDED Requirements

### Requirement: IME 组合与键入的撤销分组

组合的首拍回读若在 compositionend 之后到达、被标为精确的 `input.type.compose`（不带 `.start`，即 CM 在 compositionend 清掉 `compositionFirstChange` 后、50ms 窗口内回读的首拍），系统 SHALL 把它改标为组合首拍（`input.type.compose.start`），使其按「`compose.start` 不与前一普通输入并组」的既有规则（329fda90）另起事件，MUST NOT 因 `@codemirror/commands` 6.11.1 dist L507 对精确 `input.type.compose` 的无条件并入而合并进早于本次组合的无关撤销步。改标 MUST 只作用于「本次组合还没有任何 `.start` 回读」的那一拍，其余组合拍保留既有组内合并；改标 MUST 保留原事务的 effects 与 annotations（含 `Transaction.time` 与组合标志 `setComposing`）。

在非空线性选区上开始组合（选区被替换为 marked text）、随后取消（Esc）时，文档与选区 SHALL 回到组合前——被替换的选区文本 SHALL 恢复（⚠ 裁决点：恢复原文 vs 删除选区算一步，推荐恢复，见 proposal「待 Alex 裁决」）。判据 SHALL 按**结果**判：结算后的文档恰好等于「组合前文档删去被替换区间」且该处无插入，MUST NOT 用 `compositionend.data`（Safari 取消时把 marked text 当 data 送来）；不用「组合净改动为空」（后者把选区替换本身也算进净改动、会把取消误判为提交）。

IME 组合提交后紧接的拉丁键入的分组 SHALL 与现状（master）相同：CM 在分组窗口内、位置相邻、且无纯选区回读打断时并组为一步，有光标移动 / 选区变化等离散动作打断时为两步；口径以原生 TextEdit 对照为准（不写死「并组」，避免原生验收撞上 WebKit 选区回读打断的做不到的断言）。

不经 composition 的整句插入（`insertText` / `insertReplacementText`，如听写、整句上屏输入法）SHALL 是一个撤销步，不开启组合会话，分组与现状相同。

`input.type.compose.start` MUST NOT 因与前一笔普通输入时间相邻而并入同一历史事件（列表 marker 规则，329fda90；本 requirement 不改写该规则，普通组合仍不与刚键入的列表 marker 并组，条款仍由「列表内容起点输入的跨层一致性」requirement 持有）。

#### Scenario: 组合不并入更早的无关步骤

- **WHEN** 键入一段普通文本并停顿（超过 CM 分组窗口），随后开始一次提交（其间没有带 `.start` 的 marked text 回读、最终文本回读落在 compositionend 之后），再按一次 ⌘Z
- **THEN** 该次组合是独立的一个撤销步：一次 ⌘Z 只撤掉本次组合、MUST NOT 连同更早那段无关文本一起撤掉

#### Scenario: 非空选区上组合后取消恢复被替换文本

- **WHEN** 选中一个词后开始中文组合输入，随后按 Esc 取消（未提交任何候选）
- **THEN** 文档与选区回到组合前：被替换的词 SHALL 恢复（MUST NOT 被静默删掉）——⚠ 裁决点：若 Alex 选「保持 WKWebView 现状」，本条改为「词保持被删、一次 ⌘Z 恢复」

#### Scenario: 中文之后紧接拉丁键入的分组

- **WHEN** 中文组合提交一个词后，立即（分组窗口内、无光标移动）键入拉丁字符
- **THEN** 该拉丁键入与前面提交的分组与现状（master）相同：无打断时并组为一步、有光标移动 / 选区变化时为两步，一次 ⌘Z 的粒度以原生 TextEdit 对照为准

#### Scenario: 不经组合的整句插入是一个撤销步

- **WHEN** 输入法 / 听写以整句 `insertText`（非 composition）插入一段文本
- **THEN** 该插入是一个撤销步（一次 ⌘Z 撤掉整句），分组与本 change 之前逐值相同，不开启组合会话

#### Scenario: 列表 marker 规则保持

- **WHEN** 在列表项键入后立即开始 IME 组合（组合与刚键入的 marker 时间相邻）
- **THEN** 组合的首拍 `input.type.compose.start` 不与刚键入的列表 marker 并进同一历史事件——一次 ⌘Z 回到该段组合之前，不连列表 marker 一起撤掉；行为与本 change 之前逐值相同