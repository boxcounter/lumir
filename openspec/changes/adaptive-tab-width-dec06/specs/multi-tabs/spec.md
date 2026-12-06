# multi-tabs 增量规格

## ADDED Requirements

### Requirement: 标签在空间不足时的自适应收缩

标签栏空间足够时，每个标签 SHALL 保持现有静止态宽度：`flex-basis: auto` 取内容宽，MUST NOT 因本能力改变 padding、gap、字号、高度、关闭钮、图标或 `max-width: 230px`。空间不足时标签 SHALL 允许收缩，但 MUST NOT 低于当前状态的最小宽度：

- clean：`calc(49px + 2.5em)`；
- dirty：`calc(62px + 2.5em)`；
- vault 外只读（lock）：`calc(66px + 2.5em)`；
- dirty 与 lock 当前互斥；若未来同时出现，最小宽度 SHALL 取两者 chrome 之和 `calc(79px + 2.5em)`，不得被 dirty 规则错误覆盖。

收缩时 `.tab-name` SHALL 保持 `min-width: 0` 与 ellipsis；dirty 点、只读锁图标与关闭钮 MUST 完整可见且不得相互压叠。实现 MUST 使用 CSS flex 与 min-width，MUST NOT 引入 JS 量宽、容器查询或新断点；MUST NOT 削 padding / gap / 字号 / 高度 / 关闭钮 / 图标或降低 `max-width: 230px`（Stage 2 不在本 change）。

#### Scenario: 静止态宽度不变

- **WHEN** 1200px 窗口下打开单个 / 两个长名标签，或让某标签 dirty / vault 外只读
- **THEN** 标签宽度与关闭 min-width 前的自然内容宽逐项一致（不因 min-width 被撑宽）

#### Scenario: 空间不足时收缩到状态下限

- **WHEN** 长名标签数量使标签栏溢出
- **THEN** 标签按 flex 收缩，宽度不低于该状态 min-width；clean / dirty / lock 各自的下限生效

#### Scenario: 长名 ellipsis 且关闭钮可见

- **WHEN** 收缩后的标签文件名超长
- **THEN** 文件名以 ellipsis 截断，name 右缘不压 close，dirty 点 / 锁图标 / close 均完整可见

#### Scenario: ⌘ 动态序号不错位

- **WHEN** 标签处于收缩态并按住 Command
- **THEN** 1–9 的绝对定位序号仍落在左内边距槽内，不覆盖文件名或关闭钮

#### Scenario: 窄窗与双 pane 可用

- **WHEN** 窗口变窄或分栏为双 pane，每个标签槽变窄
- **THEN** 标签按同一 min-width 规则收缩，close / dirty / lock 仍可见，活跃标签 reveal 不回归

#### Scenario: 容量边界与横向滚动不回归

- **WHEN** 依次打开 10 / 11 / 12 / 14 个长名标签
- **THEN** 10 个可在槽内收缩容纳；11 / 12 / 14 溢出量单调增加，横向滚动仍承载溢出，键盘切换与关闭后的活跃标签仍完整可见
