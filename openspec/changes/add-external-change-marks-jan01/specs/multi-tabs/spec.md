## MODIFIED Requirements

### Requirement: 标签的紧凑静止态与空间不足时的自适应收缩

标签 SHALL 采用 Stage 1 + Stage 2 的紧凑静止态：左内边距 12px（保留按住 Command 的序号槽位）、
右内边距 8px、标签与关闭钮之间的 gap 5px、`.tab-open` 内图标 / dirty 点与文件名之间的 gap 5px。
MUST NOT 缩小字号、29px 高度、16×16 关闭钮、dirty 点 / 只读锁图标 / pin 图标 / 未看改动圈或 `max-width: 230px`；
MUST NOT 缩小标签之间的 4px 间隔（保留标签间辨识）。

空间足够时 `flex-basis: auto` 取内容宽；空间不足时标签 SHALL 用 flex 收缩，但 MUST NOT 低于
当前状态的最小宽度：

- clean：`calc(43px + 2.5em)`（左 padding 12 + 右 padding 8 + 上下边框 2 + tab↔close gap 5 +
  关闭钮 16）；
- dirty：`calc(54px + 2.5em)`（clean 基数 + 圆点 6 + `.tab-open` 内 gap 5）；
- vault 外只读（lock）：`calc(58px + 2.5em)`（clean 基数 + 锁图标 10 + `.tab-open` 内 gap 5）；
- pin（vault 内标签可 pin，与 dirty 可叠加；lock 是 vault 外只读标签、不能 pin）：每叠加一枚
  pin 图标 SHALL 加 15px（10px 图标 + `.tab-open` 内 gap 5）——clean + pin
  `calc(58px + 2.5em)`、dirty + pin `calc(69px + 2.5em)`；
- 未看改动圈（见 `external-change-marks` 的「标签上的未看改动标记」）：每叠加一枚圈 SHALL 加 13px
  （8px 圈 + `.tab-open` 内 gap 5）——clean + 圈 `calc(56px + 2.5em)`、pin + 圈 `calc(71px + 2.5em)`。
  圈只出现在干净的非前台 vault 内标签上，因此与 dirty 点、只读锁当前互斥；若未来同时出现，最小宽度
  SHALL 取各项 chrome 之和；
- dirty 与 lock 当前互斥；若未来同时出现，最小宽度 SHALL 取两者 chrome 之和
  `calc(69px + 2.5em)`，不得被 dirty 规则错误覆盖。

收缩时 `.tab-name` SHALL 保持 `min-width: 0` 与 ellipsis；dirty 点、只读锁图标、pin 图标、未看改动圈与关闭钮 MUST
完整可见、不得相互压叠，关闭钮 MUST 仍是可点击的真实目标。实现 MUST 使用 CSS flex 与
min-width，MUST NOT 引入 JS 量宽、容器查询或新断点。

#### Scenario: 静止态比 Stage 1 收紧且几何不重叠

- **WHEN** 1200px 窗口下打开单个 / 两个长名标签，或让某标签 dirty / vault 外只读 / pin
- **THEN** 清洁标签宽度比 Stage 1 chrome（右 padding 12 / 两个 gap 7）窄 6px，dirty 与 lock
  标签窄 8px；左 padding 仍为 12px，右 padding 8px，两个 gap 均为 5px；字号、29px 高度、
  16×16 关闭钮、dirty 点 / 锁图标 / pin 图标与 `max-width: 230px` 不变；name 不压关闭钮、图标不越界

#### Scenario: 空间不足时收缩到状态下限

- **WHEN** 长名标签数量使标签栏溢出
- **THEN** 标签按 flex 收缩，宽度不低于该状态 min-width；clean / dirty / lock 以及各状态叠加 pin 的下限生效

#### Scenario: 长名 ellipsis 且关闭钮可见

- **WHEN** 收缩后的标签文件名超长
- **THEN** 文件名以 ellipsis 截断，name 右缘不压 close，dirty 点 / 锁图标 / pin 图标 / close 均完整可见

#### Scenario: ⌘ 动态序号不错位

- **WHEN** 标签处于收缩态并按住 Command
- **THEN** 1–9 的绝对定位序号仍落在 12px 左内边距槽内，不覆盖文件名或关闭钮

#### Scenario: 窄窗与双 pane 可用

- **WHEN** 窗口变窄或分栏为双 pane，每个标签槽变窄
- **THEN** 标签按同一 min-width 规则收缩，close / dirty / lock / pin 仍可见，活跃标签 reveal 不回归

#### Scenario: 容量边界与横向滚动

- **WHEN** 依次打开 10 / 11 / 12 / 14 个长名标签
- **THEN** 10 / 11 个可在槽内收缩容纳；12 个开始溢出，14 个留出稳定溢出带且横向滚动仍承载溢出；
  键盘切换与关闭后的活跃标签仍完整可见

#### Scenario: 收缩态的真实关闭点击

- **WHEN** 标签处于收缩态，用户点击某个标签的关闭钮
- **THEN** 关闭的是该标签本身；剩余标签不低于状态下限、name / 图标 / close 互不压叠，活跃标签
  仍完整可见

#### Scenario: pin 标签不缩成图标且按同一宽度规则收缩

- **WHEN** 一个长文件名标签被 pin 且标签栏空间不足
- **THEN** 它仍显示文件名（超长时 ellipsis）与 pin 图标，`max-width: 230px` 不变，宽度按同一 flex
  规则收缩但不低于 clean + pin 的 min-width；MUST NOT 变成仅图标或首字的窄槽；pin 图标、文件名、
  dirty 点 / 锁图标、关闭钮互不压叠

#### Scenario: 未看改动圈按同一宽度规则收缩

- **WHEN** 一个长文件名的后台标签出现未看改动圈（单独出现，或叠加在 pin 标签上），且标签栏空间不足
- **THEN** 它仍显示文件名（超长时 ellipsis）与圈，宽度不低于 clean + 圈 `calc(56px + 2.5em)` 或 pin + 圈
  `calc(71px + 2.5em)`；圈、pin 图标、文件名、关闭钮互不压叠，关闭钮仍是可点击的真实目标
