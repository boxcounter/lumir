# wikilink-suggestion 增量规格

> 起草注记（非规格正文）：MODIFIED 各块整块取自 master 现行 living spec，只做注记里列出的句子级替换，其余正文与既有场景逐字保留；
> 个别块末尾追加新场景。每块的替换点写在 `proposal.md`「Impact」的对账表里。ADDED 的统一合同只落在 `keymap-commands`。

## MODIFIED Requirements

### Requirement: 候选的键鼠、焦点与 IME 语义

浮层打开且有活动候选时，Enter SHALL 经既有 `markupKeymap` 分支接受；↓ / ↑ 与 ⌃N / ⌃P SHALL 在既有垂直光标命令内分派为候选导航（移动实现与钳制口径是`keymap-commands` 的「浮层的统一导航合同」的共用 `moveCursor`；本浮层登记为候选类，「⌃N / ⌃P 无活动候选时归还光标移动」是该合同登记的显式例外）；Escape 与 ⌃G SHALL 经 escape-router 关闭栈顶浮层（无候选时 ⌃G 仍归 `editor.keyboard-quit`）。浮层关闭或无活动候选时这些键 SHALL 完全恢复既有语义。Tab MUST NOT 被候选层接管，MUST NOT 新增物理键绑定。

候选行主键 `mousedown` SHALL `preventDefault`，且仅在证书仍有效时接受该行；编辑器始终保持焦点。点击浮层外 SHALL 关闭但不拦截点击的默认行为。浮层 MUST NOT 使用持焦 input、`aria-modal` 或独立焦点状态机。

IME 组合期 SHALL 保留已打开浮层但冻结候选刷新，组合期文档变化不得重算列表。`compositionend` handler MUST NOT 同步按 `EditorState` 重建候选或 dispatch；系统 SHALL 复用列表的 composition settle 保护，等 CM observer 的 pending MutationRecord 清空且 `view.compositionStarted === false` 后，重读最终文档与 head，只补一次候选刷新。pending flush 前不得消费或丢弃记录，不得使用 compositionend 时缓存的旧 query。`event.isComposing` 或 `keyCode === 229` 时，Enter 与候选导航键 MUST 让 IME 处理，不得接受、移动候选或 `preventDefault`。

#### Scenario: 键盘接受与既有键位恢复

- **WHEN** 浮层打开时依次使用 ↓ / ↑、⌃N / ⌃P 和 Enter，随后关闭浮层再按这些键及 Tab
- **THEN** 打开时只移动候选并由 Enter 接受；关闭后方向键恢复光标移动、Enter 恢复既有换行逻辑、Tab 保持既有列表缩进，编辑器焦点不迁移到浮层

#### Scenario: 鼠标接受不抢焦点

- **WHEN** 用户主键点击某一候选行，随后再次打开候选并点击浮层外正文
- **THEN** 证书有效的点击行接受所选 target 且编辑器始终持焦；点击外部只关闭浮层并保留正文点击的既有落点行为

#### Scenario: IME 组合不刷新不吞确认

- **WHEN** 候选已打开，用户开始 IME 组合、用 Enter 确认候选文本并结束组合
- **THEN** 组合期间候选列表不刷新，确认 Enter 不被 Lumir 候选接受或消费；pending flush 后只按最终查询补一次刷新，文档只包含 IME 实际提交内容

#### Scenario: compositionend 时 state 暂旧不得按旧 query 刷新

- **WHEN** compositionend 到达时 DOM 已是最终候选，但 CM 尚有 pending MutationRecord 且 `EditorState` 仍是旧 query
- **THEN** handler 不同步刷新或 dispatch，pending flush 前候选保持冻结；flush 且组合标志清除后重读最终 state，只按最终 query 刷新一次

#### Scenario: ⌃G 关闭候选且不折叠选区

- **WHEN** 文档里已有一段选区，随后在另一处输入 `[[al` 使候选浮层打开，按 `⌃G`
- **THEN** 候选浮层关闭，焦点与光标留在编辑器；`⌃G` 不再额外折叠选区；候选关闭后再按 `⌃G` 恢复 `editor.keyboard-quit`（折叠选区）
