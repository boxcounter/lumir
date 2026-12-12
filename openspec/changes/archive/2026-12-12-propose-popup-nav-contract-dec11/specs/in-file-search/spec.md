# in-file-search 增量规格

> 起草注记（非规格正文）：MODIFIED 各块整块取自 master 现行 living spec，只做注记里列出的句子级替换，其余正文与既有场景逐字保留；
> 个别块末尾追加新场景。每块的替换点写在 `proposal.md`「Impact」的对账表里。ADDED 的统一合同只落在 `keymap-commands`。

## MODIFIED Requirements

### Requirement: 面板关闭与焦点归还

面板 SHALL 由三条路径关闭：`Escape`、`⌃G`、面板内的关闭按钮。关闭 SHALL 把焦点交还编辑器（不依赖官方面板对焦点时序的隐式判断），保证「关掉后手不离键盘继续编辑」。

面板自己的键位 SHALL 就地消费（`Escape` / `⌃G` 关闭，输入框内 `Enter` = 下一个、`⇧Enter` = 上一个，按钮聚焦时让原生激活生效），MUST NOT 在统一键位表里为同一物理组合注册第二条绑定——`Escape` 与 `⌃G` 已被 `editor` 作用域的既有绑定占用，面板持有焦点时那两条不命中，就地消费与表内分发互斥。键位匹配 SHALL 复用键位层的 token 归一化（`keyToken`），MUST NOT 另写一套匹配口径。就地键的 IME 准入 SHALL 走 `src/ime-keys.ts` 的共享谓词与确认窗（合同 `docs/specs/text-input-faces.md` 的 T4），MUST NOT 在 `LumirSearchPanel` 里另写一份 `isComposing` 判断：组合期与 IME 确认拍（`compositionend` 后确认窗内的无修饰 Enter）的 `Enter` MUST NOT 触发下一个 / 上一个匹配，MUST NOT 被本层 `preventDefault`；`Escape` / `⌃G` 的组合期让路归 `escapeRouter` 的同一份准入（`keymap-commands` 的「浮层的统一导航合同」，登记名 `search`）。

#### Scenario: 三条关闭路径都归还焦点

- **WHEN** 面板打开时依次触发 `Escape`、重新打开后 `⌃G`、重新打开后点关闭按钮
- **THEN** 三条路径都关闭面板并把焦点交还编辑器；随后直接输入字符会进入文档

#### Scenario: 面板内 Enter 导航

- **WHEN** 焦点在面板输入框内、匹配存在，按 `Enter` 与 `⇧Enter`
- **THEN** 分别移动到下一个与上一个匹配；焦点仍在输入框内（不跳走）

#### Scenario: 关闭键不产生第二条分发映射

- **WHEN** 查阅 `KEY_BINDINGS`
- **THEN** 表内没有为 `Escape` / `⌃G` 新增指向搜索的绑定（面板的关闭键是就地消费，不构成同一物理组合的第二条分发映射）

#### Scenario: 组合期与确认拍 Enter 不导航

- **WHEN** 搜索框处于输入法组合期，或在 `compositionend` 后的确认窗内送达无修饰 Enter
- **THEN** 文档选区与匹配序号不变（没有 `findNext`），面板保持打开、查询串逐字保留；
  该 keydown 的 `defaultPrevented` 为 `false`

#### Scenario: 普通 Enter 仍导航

- **WHEN** 没有组合、也不在确认窗内，焦点在搜索框、匹配存在，用户按 `Enter`
- **THEN** 移到下一个匹配，`defaultPrevented` 为 `true`；`⇧Enter` 同样移到上一个匹配
