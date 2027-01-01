## ADDED Requirements

### Requirement: 新建会话的键盘入口

系统 SHALL 提供全局命令 `harness.new-session`，默认绑定 ⌘⇧N（token `Cmd-Shift-N`，单段、无空白），作用域 global（焦点在编辑器、左栏、搜索框、浮层或 harness composer 内都命中）。触发时：harness pane 未打开 SHALL 先打开 pane（打开这一步 MUST NOT 抢 composer 焦点），再新建会话；新建 SHALL 调用标题栏 harness 段「新会话」钮的**同一个函数**，MUST NOT 另写一份新建逻辑——成功后焦点交给 composer、composer 内容保留、仍在运行的原会话转后台、失败 / 迟到回包不抢焦点，这些口径全部沿用「Harness 空态 tips 与显式新建会话焦点」与「同一 vault 内多会话并行」。命令 SHALL 进 `COMMAND_META`（标签与别名），绑定来由（语义、作用域、表内 / 原生菜单 / macOS 三条冲突来源）SHALL 写在绑定的 `docKey` 文案里；用户 SHALL 可经 `[keys]` 重绑 / 解绑。原占 ⌘⇧N 的 `view.toggle-line-numbers` 改为默认不绑键（见 `keymap-commands` 的「行号开关命令」）。

#### Scenario: pane 未打开时按 ⌘⇧N

- **WHEN** harness pane 未打开，焦点在编辑器，用户按 ⌘⇧N
- **THEN** pane 打开，新建会话被调用一次，transcript 为新会话空态，焦点在 composer；编辑器正文不插入任何字符

#### Scenario: composer 持焦时按 ⌘⇧N

- **WHEN** harness pane 已打开、transcript 有旧对话，composer 持焦且已有文字，用户按 ⌘⇧N
- **THEN** transcript 清空为新会话，composer 文字原样保留、不插入字符、仍持焦——与点「新会话」钮的效果逐项相同

#### Scenario: 新建失败不抢焦点

- **WHEN** 焦点在编辑器，按 ⌘⇧N 而 `harness_new_session` 失败
- **THEN** 面板出现错误行，旧对话仍在，焦点 MUST NOT 被交给 composer

#### Scenario: ⌘⇧N 不再切行号

- **WHEN** 默认配置下按 ⌘⇧N
- **THEN** 行号开关不变（`<html data-line-numbers>` 与 modeline 行号钮读数不变）；键位面板里新建会话一行显示 ⌘⇧N，行号开关一行标「未绑定」
