# Tasks: fix-ime-undo-grouping-dec11

## 1. 撤销 / 重做命令跳过空步（keymap-commands）

- [ ] 1.1 撤销 / 重做命令实现改为「循环弹栈，跳过改动为空 ChangeSet 的条目，直到真正改变文档或栈耗尽」，单次 ⌘Z / ⌘⇧Z 只 dispatch 一次；键盘绑定与菜单入口共用同一命令实现。
- [ ] 1.2 纯选区条目沿用 CM 常规 undo 的「返回 false」语义（选区变化不进撤销栈），不另写跳过逻辑。
- [ ] 1.3 确认 md 与 code（dotfile / JSONC）两种模式都走同一命令、共享同一 history 扩展，空步跳过在两模式生效。

## 2. 组合首拍改标（editor-live-preview，修 F）

- [ ] 2.1 组合标志 StateField 追踪「本次组合是否已有 `.start` 回读」：组合回读到达时置位、compositionend 结算后复位；写入挂在回读事务上，不在 compositionstart 派发。
- [ ] 2.2 transactionFilter 把「无 `.start` 回读」时到达的精确 `input.type.compose` 首拍改标为 `input.type.compose.start`；改标返回替换 spec，保留原事务 effects（`setComposing`）与 annotations（`Transaction.time` 等）。
- [ ] 2.3 只改首拍：已有 `.start` 的组合其余 `.compose` 回读保持 L507 组内合并，不改标。

## 3. 非空选区组合取消恢复（editor-live-preview）

- [ ] 3.1 在替换选区的首拍回读上捕获被替换区间原文与选区；compositionend 结算时判「本次组合未提交任何文本」则恢复被替换文本与选区。
- [ ] 3.2 判据用「未提交文本」，不用「组合净改动为空」（后者把选区替换算进净改动、会把取消误判成提交）。

## 4. 规格与文档

- [ ] 4.1 specs 增量（keymap-commands MODIFIED「撤销与重做」、editor-live-preview ADDED「IME 组合与键入的撤销分组」）与实现合同逐条一致；列表 marker 规则不重复定义、只留指针。
- [ ] 4.2 proposal.md / design.md 事实断言逐条核对信源（L501 / L507 / view L5334 / 329fda90 `src/editor.ts:2674-2677` / 实验 E/F / 评审 r1）。

## 5. 验证

- [ ] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 5.2 `scripts/docs-check.sh` 通过（相对链接、backlog 归档跟踪队列、spec 对账门禁）。
- [ ] 5.3 EditorState 单测：拼音提交两次 ⌘Z 无空步；取消后 ⌘Z / ⌘⇧Z 都不空步；精确 compose 首拍改标后不并入更早无关事件；非空选区组合后取消恢复被替换文本；列表 marker 规则保持。
- [ ] 5.4 反向必红逐条实测：命令层跳过（去掉跳过即出现空步）、F 改标（去掉改标即并入旧事件）、选区取消判据（改用「净改动为空」即误判提交）、列表 marker（去掉 329fda90 即并组）——构造必红输入实测判红、恢复后判绿，两次读数记进证据。
- [ ] 5.5 视图回归：`wikilink-suggestion`、`list-semantics-dec05`、`markdown-editing-stability` 等 IME spec 在两引擎全绿（compositionstart 零派发）。
- [ ] 5.6 原生验收：先采一条 Chatterfly / 听写的原生 trace 定事件路径；原生 Pinyin 与 Chatterfly 各验「一次提交一次 ⌘Z、无空步、取消不留步、拉丁混打分组」；中文接拉丁分组以一次原生 TextEdit 对照复核；无机器通道的项登记为人工观察项。
- [ ] 5.7 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived），失败项按四类归因。