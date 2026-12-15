## ADDED Requirements

### Requirement: 会话浮层的键盘入口

系统 SHALL 提供全局命令 `harness.sessions`，默认绑定 ⌘⇧H，作用域 global。触发时：harness pane 未打开 SHALL 先打开 pane；会话浮层未展开 SHALL 展开并把焦点交给浮层的当前会话项（无当前项时取第一项，即浮层既有的打开即持焦合同）；会话浮层已展开 SHALL 收起，焦点回到会话段（与点击会话段同一条 toggle 路径）。展开后的导航、恢复与关闭 SHALL 沿用会话浮层既有的键盘合同，MUST NOT 另写一套。键位字形 SHALL 从默认绑定表派生。

#### Scenario: pane 未打开时按 ⌘⇧H

- **WHEN** harness pane 未打开，焦点在编辑器，用户按 ⌘⇧H
- **THEN** pane 打开，会话浮层展开，焦点在当前会话项（无当前项时为第一项）；按 ↓ / Enter 可选中并恢复历史会话

#### Scenario: 浮层已展开时再按

- **WHEN** 会话浮层已展开，用户再按 ⌘⇧H
- **THEN** 浮层收起，焦点回到会话段；文档与 composer 内容不变

#### Scenario: composer 持焦时可用

- **WHEN** 焦点在 harness composer 内，用户按 ⌘⇧H
- **THEN** 会话浮层展开，composer 文字不插入任何字符

## MODIFIED Requirements

### Requirement: Harness 空态 tips 与显式新建会话焦点

Harness 面板在空 transcript 时 SHALL 显示紧凑的动作 tips，至少包含「⌘⇧A 展开 / 收起 Harness 面板」、
「⌘⇧H 切换会话」与「Quote to chat」三条；键位字形 SHALL 从产品默认绑定表派生（tips 展示档可用修饰键间距），
MUST NOT 在面板源码硬编码字形。tips SHALL 复用既有 `.lumir-hp-empty` 容器、字号 / 颜色 token 与
空态几何，MUST NOT 引入大卡片、营销式空态、按钮或输入框；旧的长提示文案 MUST NOT 再上屏。
tips 文案 SHALL 随界面语言重取，MUST NOT 保留旧语言快照。

用户通过标题栏 harness 段显式新建会话时，在 `harness_new_session` 成功、发起时的 view 世代与
vault 仍匹配、且既有 `preserveComposerAcrossSessionSwitch` 执行后，系统 SHALL 把焦点交给 composer。
该焦点移交 MUST NOT 清空或重建 composer 的文字、引用 / 图片 / 消息摘录卡片、Skill 引用、光标或
撤销历史；下一次发送仍进入新会话。失败回包、迟到回包（view 世代已前进）、切 vault、恢复 / 切换
历史会话与面板销毁路径 MUST NOT 抢焦点。

#### Scenario: Harness 空态显示紧凑 tips

- **WHEN** 打开 Harness 面板且 transcript 为空
- **THEN** 空态容器内显示 ⌘⇧A 展开 / 收起 Harness 面板、⌘⇧H 切换会话与 Quote to chat 三条紧凑 tips，
  键位字形由默认绑定表派生；旧长提示文字不在场；没有按钮、输入框或大卡片

#### Scenario: 显式新建成功后 composer 获得焦点

- **WHEN** composer 已有文字 / 卡片 / Skill 引用 / 撤销历史，用户点击「新会话」并等到成功回包
- **THEN** transcript 清空，composer 的内容与 history 原样保留，焦点落在 composer；下一次发送进入
  新会话

#### Scenario: 失败 / 迟到 / 历史恢复不抢焦点

- **WHEN** `harness_new_session` 失败，或回包到达前已切 vault / 恢复历史会话，或在历史会话浮层
  选择一项恢复
- **THEN** 焦点留在触发控件或当前视图，MUST NOT 被交回 composer；文档、composer 内容与草稿不变
