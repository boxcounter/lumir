# Tasks: fix-ime-undo-grouping-dec11

## 1. 撤销 / 重做命令跳过空步（keymap-commands）

- [ ] 1.1 只用公开 API：`undo({ state, dispatch })` 试算拿到撤销事务，`!tr.docChanged` 时从 `tr.state` 续试算下一条，直到改文档或返回 false；把整串用 `view.dispatch(trs: Transaction[])` 一次交付（view 只更新一次）；链上找不到改文档的则什么都不派发、返回 false。重做对称。与 table-selection 的 `countMarkedEventsOnTop` 试算写法同构，可抽成小函数。
- [ ] 1.2 纯选区条目沿用 CM 常规 undo 的「返回 false」语义（选区变化不进撤销栈），不另写跳过逻辑。
- [ ] 1.3 确认 md 与 code（dotfile / JSONC）两种模式都走同一命令、共享同一 history 扩展，空步跳过在两模式生效。
- [ ] 1.4 `historyUndo` / `historyRedo` 入口：用更高优先级 beforeinput 手柄把这两个 inputType 导向新命令，或证明该路径在 Lumir 不可达（菜单已接 `editor.undo` / `editor.redo`，见 `src-tauri/src/lib.rs:790-802`、`src/main.ts:4673`）。

## 2. 组合首拍改标（editor-live-preview，修 F）

- [ ] 2.1 组合计数放在 `createEditor` 闭包里，compositionstart 的 DOM handler 自增（不派发）；过滤器读闭包判断「本次组合是否已有 `.start`」，不做「结算后复位」的派发（`composition-settle.ts` 超重试上限会静默 return）。
- [ ] 2.2 transactionFilter 把「无 `.start` 回读」时到达的精确 `input.type.compose` 首拍改标为 `input.type.compose.start`；改标返回替换 spec，保留原事务 effects（`setComposing`）与 annotations（`Transaction.time` 等）。
- [ ] 2.3 只改首拍：已有 `.start` 的组合其余 `.compose` 回读保持 L507 组内合并，不改标。
- [ ] 2.4 改标在 `imeCollapseSession` 活跃时不生效（读 `imeCollapseSessionField`，`src/ime-collapse-session.ts`）；与 table-selection change 无论哪个后合并，后合并方补一条两者共存的单测。

## 3. 非空选区组合取消恢复（editor-live-preview；口径待 Alex 裁决）

- [ ] 3.1 在替换选区的首拍回读上捕获组合前文档与选区（`tr.startState`）。
- [ ] 3.2 结算按**结果**判「未提交文本」：结算后的文档恰好等于「组合前文档删去被替换区间」且该处无插入；MUST NOT 用 `compositionend.data`（Safari 取消时把 marked text 当 data 送来）。
- [ ] 3.3 判为取消时，用 §1.1 的试算拿到撤销事务，确认 `tr.state.doc` 等于捕获文档、选区等于捕获选区后派发——撤销组合自己的（非空）事件，不新增撤销步；不一致则不动并落诊断。

## 4. 规格与文档

- [ ] 4.1 specs 增量（keymap-commands MODIFIED「撤销与重做」、editor-live-preview ADDED「IME 组合与键入的撤销分组」）与实现合同逐条一致；选区替换后取消标 ⚠ 裁决点；列表 marker 规则不重复定义、只留指针。
- [ ] 4.2 proposal.md / design.md 事实断言逐条核对信源（L501 / L507 / view L5334 / 329fda90 `src/editor.ts:2674-2677` / 实验 E/F / 评审 r1 与 r1-delta）。

## 5. 验证

- [ ] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 5.2 `scripts/docs-check.sh` 通过（相对链接、backlog 归档跟踪队列、spec 对账门禁）。
- [ ] 5.3 EditorState 单测：拼音提交两次 ⌘Z 无空步；取消后 ⌘Z / ⌘⇧Z 都不空步；精确 compose 首拍改标后不并入更早无关事件；非空选区组合后取消用撤销恢复、取消后一次 ⌘Z 撤的是组合前那一步；列表 marker 规则保持。
- [ ] 5.4 反向必红逐条实测：命令层跳过（去掉跳过即出现空步）、F 改标（去掉改标即并入旧事件）、选区取消（改「新派发恢复事务」即多一个撤销步、改用 `compositionend.data` 即被 Safari 取消变体骗过）、列表 marker（去掉 329fda90 即并组）——构造必红输入实测判红、恢复后判绿，两次读数记进证据。
- [ ] 5.5 视图回归：`wikilink-suggestion`、`list-semantics-dec05`、`markdown-editing-stability` 等 IME spec 在两引擎全绿（compositionstart 零派发）。
- [ ] 5.6 原生验收：先采一条 Chatterfly / 听写的原生 trace 定事件路径；原生 Pinyin 与 Chatterfly 各验「一次提交一次 ⌘Z、无空步、取消不留步、拉丁混打分组」；中文接拉丁分组以一次原生 TextEdit 对照复核；选区替换后取消按 Alex 裁决选项 + Alex 的 30 秒 TextEdit 对照结果定；无机器通道的项登记为人工观察项。
- [ ] 5.7 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived），失败项按四类归因。