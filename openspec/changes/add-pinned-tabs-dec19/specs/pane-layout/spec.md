## MODIFIED Requirements

### Requirement: 会话所有权——移动标签，非复制

系统 SHALL 保证一份文件同一时刻至多在**一个** pane 打开：在 pane B 里「打开」已在 pane A
打开的文件时，SHALL 执行**移动标签**（标签带其 `EditorState`——撤销史、语法树、选区——、
滚动位置与 pin 状态整体迁到 pane B 并成为其前台），MUST NOT 在 B 里复制第二个标签，MUST NOT 为该文件
创建第二个 `EditorState`。移动 MUST NOT 重建 `EditorState`、MUST NOT 重新解析文档、MUST NOT
制造撤销事件（装载事务 `addToHistory(false)` 口径随移动复用）。

跨 pane 移动 SHALL 连同 pin 状态迁移：标签从源 pane 的 pin 顺序移除；若它 pinned，目标 pane
的 pin 顺序 SHALL 把它追加在末尾（成为目标 pane 最后一个 pin）；若它未 pin，则按既有打开顺序
落在目标 pane 未 pin 组。`pane.close` / `harness.toggle` 合并两个文档 pane 时：**左 pane（root）**的
pin 标签保持原顺序在前，并进来的（右 pane 的）pin 标签保持相对 pin 顺序追加在后；未 pin 标签按既有
「左 pane（root）在前、并入的在后」的顺序排列（与被收起的是哪一个 pane 无关，合并后的标签都落在 root 的标签条里）；pin 状态 MUST NOT 丢失，也 MUST NOT 改变移动 /
收起不关闭标签、不弹确认的既有语义。pin 的显示与关闭规则见 `multi-tabs` 的「pin 标签的固定
位置与生命周期」。

「打开」意图落在**活跃 pane**：一切打开动作（文件树单击 / 双击 / ⌘-点击、文档内链接跟随、
序号直达）的目标 pane SHALL 是活跃 pane；命中他 pane 已开的同文件时按移动处理。

`killSlot`（kill 槽）SHALL 保持全局单例：`⌃K` 在 pane A 杀的槽，活跃 pane 切到 B 后 `⌃Y`
SHALL 插入 B 的文档（kill ring 在 Emacs 本就是全局的）。本版 MUST NOT 提供同文件双 pane
对照（共享 buffer 的「单 `EditorState` 双 `EditorView`」不在 v1）。

#### Scenario: 跨 pane 打开已开文件是移动不是复制

- **WHEN** 双 pane，A 开着 `x.md`（已编辑、有撤销史、滚到中部），焦点在 B，从文件树打开 `x.md`
- **THEN** `x.md` 的标签从 A 移到 B 并成为 B 的前台：标签总数不变，A 不再有 `x.md`；
  移动后 `x.md` 的撤销史、选区、滚动位置原样保留，MUST NOT 停在篇首，MUST NOT 出现第二个
  `x.md` 标签

#### Scenario: 移动不制造撤销事件

- **WHEN** 在 A 的 `x.md` 里输入若干字符（未保存），把 `x.md` 移到 B，在 B 里按 ⌘Z
- **THEN** 撤回的是刚才输入的字符（撤销栈随标签迁移）；MUST NOT 出现「移动」本身成为一次
  可撤销操作的形态

#### Scenario: kill-yank 跨 pane 同槽

- **WHEN** 焦点在 A，按 ⌃K 杀掉一行；随后点击 B 的 contentDOM 把活跃 pane 切到 B，按 ⌃Y
- **THEN** B 的文档插入 A 杀掉的行（全局单槽生效）；A 的文档不含被插回的内容

#### Scenario: 跨 pane 移动保留 pin 状态

- **WHEN** 双 pane：左 pane 的 P 是 pin 标签，右 pane 已有 pin 标签 Q；在右 pane 打开已开的 P
- **THEN** P 从左 pane 移到右 pane 并成为其前台，仍为 pin 标签且排在右 pane pin 组末尾（Q、P）；
  P 的 EditorState、滚动位置与 pin 状态都随标签迁移，MUST NOT 新开第二个标签

#### Scenario: 收起 pane 合并后 pin 顺序不丢

- **WHEN** 双 pane：左 pane 的 pin 顺序是 P1、P2，右 pane 是 Q1、Q2（另有未 pin 标签），
  执行 `pane.close`
- **THEN** 合并后的 pinned 组顺序为 P1、P2、Q1、Q2，随后按左 pane（root）在前、并入的在后的未 pin 顺序；
  四个标签都保留 pin 状态，MUST NOT 触发关标签确认
