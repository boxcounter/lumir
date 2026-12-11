# Tasks: fix-ime-undo-grouping-dec11

## 1. 会话机制接入（依赖 propose-table-selection-shape-dec09 先落地）

- [ ] 1.1 在 compositionstart 路径上对**线性**选区也开启 IME 收拢会话：dispatch 一条不改文档、带 `openImeCollapseSession` effect（`collapseChange` 为空）与 `isolateHistory.of("before")` 的事务；线性只读 / 无 compositionstart 不开启。
- [ ] 1.2 在 transactionFilter 里对「线性会话活跃」的精确 `input.type.compose` 回读改标为带 `input.type.compose` 前缀的会话专用标签，绕开 CM L507 无条件并入；前缀保持使 `isUserEvent("input.type.compose")` / `isUserEvent("input.type")` 仍命中。
- [ ] 1.3 复用 `settleImeCollapse` 结算线性会话（取消 / 提交 / 退路），不改动 `sessionJoinToEvent` 的非会话分支（保留 329fda90 列表 marker 语义）。
- [ ] 1.4 确认会话结束条件（blur / 切标签 / setState / 结算超时 / 外来改文档）对线性会话与矩形会话同一份口径，无新增静默放弃路径。

## 2. 规格与文档

- [ ] 2.1 specs 增量（editor-live-preview 的 ADDED requirement）与本 change 的实现合同逐条一致。
- [ ] 2.2 proposal.md / design.md 的事实性断言逐一核对信源（trace 行号、实验编号、L501/L507 行号、329fda90 提交）。

## 3. 验证

- [ ] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 3.2 `scripts/docs-check.sh` 通过（相对链接、backlog 归档跟踪队列、spec 对账门禁）。
- [ ] 3.3 EditorState 单测：普通段落拼音提交一次撤销且无空撤销步；普通段落取消不留步；精确 compose 回读不并入更早无关事件；拉丁键入分组不变；列表 marker 规则保持。
- [ ] 3.4 反向必红逐条实测：实验 E（去掉会话机制即出现空事件）、实验 F（去掉改标即并入旧事件）、列表 marker 规则（去掉会话门控即与 marker 并组）——构造必红输入实测判红、恢复后判绿，两次读数记进证据。
- [ ] 3.5 原生验收：原生 Pinyin 与 Chatterfly（Alex 日常输入法）各验证「一次提交一次 ⌘Z、无空步、取消不留步、拉丁混打分组不变」；无机器通道的项登记为人工观察项。
- [ ] 3.6 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived），失败项按四类归因。