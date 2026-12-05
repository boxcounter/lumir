## MODIFIED Requirements

### Requirement: 有序列表 Enter 的结构连续性与稳定终态

md 模式下，空光标位于已有 `OrderedList` 项内并按 Enter 时，除既有「空列表项退出」行为外，命令 SHALL 在编辑后保留被拆分正文与原有兄弟项的有序列表归属，并保持操作前的 `Blockquote` 与外层列表容器身份。一次普通的列表拆分／续行 MUST NOT 仅因新首项为空而使原列表整体降级为普通段落。该不变量 SHALL 由操作后的真 lezer 语法树验证，MUST NOT 仅以 marker 字符串或 widget 数量代替；非空选区上的 Enter 仍按统一选区替换合同处理，不在本条内。

当列表原本以非空 `1.` 或 `1)` 项打断前导段落，且空光标位于该首项正文起点时，Enter SHALL 新建空首项并把原正文下移为下一项；为保持新空首项能够合法打断前导段落，命令 SHALL 插入能维持全部祖先容器的最短逻辑空行。无引用祖先时，顶层与嵌套列表的空行 SHALL 是不含空格或 tab 的物理空行，MUST NOT 为维持列表缩进而写出纯空白行。只要存在任一 `Blockquote` 祖先，空行 SHALL 包含维持所有祖先容器所需的外层列表缩进与各层完整引用前缀，且不得含其他内容；引用前缀规则优先于「嵌套列表用原始空行」，MUST NOT 在「引用 × 外层列表」组合中拆出第二个 `Blockquote`。该规则 SHALL 同构覆盖 `.`／`)`、顶层／引用／嵌套及其组合容器，MUST NOT 只修顶层点号形态。必要空行、列表拆分与既有编号重排 MUST 合并在同一编辑事务中：一次 Enter = 一次撤销步，一次 undo 逐字恢复操作前文档与选区；除这一个必要空行与本次列表编辑外，文档其他字节 MUST NOT 改变。

任意已有有序项在首个非空 Paragraph 内容起点拆分、且原项正文全部移至新 item 时，命令 SHALL 在原项 marker 后保留拆分前的分隔空白（普通空格 / tab / 多空白），MUST NOT 因上游删除光标前尾随空白而把旧空项留成无分隔空白的 `1.` / `1)`。该规则 SHALL 同构适用于文档首部、空行后、段落后、非首项、引用、嵌套及组合容器；旧空项与新 item 的分隔空白 MUST 各有单一补丁入口，首项合法化路径 MUST NOT 与通用补丁重复插入。保留分隔空白 SHALL 与该次拆分在同一事务完成，一次 undo 逐字恢复；实现 MUST NOT 在打开、保存或空闲后台格式化存量无空格空项。

渲染稳定后，操作产生的每个可见真列表项 SHALL 恰有一个列表 marker widget，源码 `ListMark` MUST NOT 以原文形式混入同一可见真列表；视口外项目继续遵守视口增量构建，不要求不可见 widget 预先存在。相同文档与选区的稳定呈现 MUST NOT 依赖到达该状态的输入路径、既往装饰或缓存历史。后台解析与组扫描可以分片完成，但 MUST 收敛到同一终态，MUST NOT 把不同历史状态拼在同一个列表块内。按本条保留分隔空白的旧空项在 caret 进入时 SHALL 继续使用既有 marker 与悬挂缩进，不得命中无空格真空项的原文例外。

本 requirement MUST NOT 改变既有空项 Enter 退出、CommonMark 显示编号、后代缩进同步或 `editor.auto_indent` 的作用面，MUST NOT 引入保存时格式化或解析器分叉。目标 `OrderedList` 内部既有 item 间的松紧 MUST NOT 被额外改写；但为新建合法空首项而在嵌套列表前插入必要空行时，祖先列表 SHALL 按 CommonMark 自然计算松紧，可能由 tight 变为 loose，这是本 change 明示接受的局部结构后果，MUST NOT 通过移动空行位置或全局重排去伪装保持祖先 tight。直接装载的存量无空格空项仍按既有活动原文例外处理，MUST NOT 因本条被自动改写。

#### Scenario: 段落后首项正文起点 Enter 保持列表合法

- **WHEN** 文档为 `aaaa\n1. bbbbbbb\n2. ccccccc`，光标位于首项正文起点（`bbbbbbb` 之前），按 Enter
- **THEN** 文档逐字为 `aaaa\n\n1. \n2. bbbbbbb\n3. ccccccc`，光标位于新 `2.` 项正文起点；操作后的语法树包含一个三个 item 的 `OrderedList`，前导 `aaaa` 是独立段落

#### Scenario: 连续正文起点拆分保留旧空项分隔空白

- **WHEN** 文档为 `1. alpha`，光标位于 `alpha` 起点，连续按三次 Enter
- **THEN** 文档逐字为 `1. \n2. \n3. \n4. alpha`，语法树为一个四个 item 的 `OrderedList`，光标位于 `4.` 项正文起点；三个旧空项均保留原分隔空白
- **AND** caret 移到任一旧空项时，该行继续显示既有 marker 与悬挂缩进，不显露无空格原文；每次 Enter 各只需一次 undo 即逐字恢复该次按键前文档与选区

#### Scenario: 分隔符与语法容器同构保持

- **WHEN** 分别在 `aaaa\n1) bbbbbbb\n2) ccccccc`、`> aaaa\n> 1. bbbbbbb\n> 2. ccccccc`、`- parent\n   continuation\n   1. bbbbbbb\n   2. ccccccc` 与 `- parent\n   > aaaa\n   > 1. bbbbbbb\n   > 2. ccccccc` 的首个有序项正文起点按 Enter
- **THEN** `)` 形态的列表前增加一个物理空行；引用形态在原 `Blockquote` 内增加仅含 `>` 的空行；嵌套形态在原外层列表项内增加不含空白字符的物理空行；「引用 × 外层列表」组合增加仅含必要外层缩进与 `>` 的空行
- **AND** 四种结果的有序列表均保留三个 item，引用的 `Blockquote` 数量与嵌套项的外层列表归属均不因合法化空行改变，所有空行均无行尾空格或 tab，变空的旧 item 均保留其拆分前的 marker 分隔空白且只保留一段

#### Scenario: 嵌套合法化的祖先松紧副作用有界

- **WHEN** 在原本 tight 的外层列表项内，前导段落与目标有序列表之间因首项正文起点 Enter 插入必要空行
- **THEN** 目标有序列表内部既有 item 之间不被插入额外空行；祖先列表按 CommonMark 因该块间空行计算为 loose 是可接受结果，实现 MUST NOT 为保持祖先 tight 而改写其他项或移动必要空行

#### Scenario: 列表终态无原文与 marker 混排

- **WHEN** 上一条 Enter 的装饰与后台解析全部稳定
- **THEN** 三个可见列表项分别恰有一个 `1.` / `2.` / `3.` marker widget，任一可见列表行均不显示源码 marker 原文；后台分片完成后的终态 MUST NOT 保留操作瞬间的列表语义混排

#### Scenario: 一次撤销完整还原

- **WHEN** 在上述 Enter 后执行一次 undo，再执行一次 redo
- **THEN** undo 逐字恢复 `aaaa\n1. bbbbbbb\n2. ccccccc` 及按键前选区，redo 逐字恢复目标文档与选区；空行、拆分与编号重排不形成第二个撤销步

#### Scenario: 普通续行与空项退出不受影响

- **WHEN** 在已有列表的正文中间、行尾或既有空列表项上按 Enter
- **THEN** 既有续行、编号、松紧列表与空项退出行为按各自合同执行；只有「非空首项因正文起点拆分而变空、并因此失去段落打断资格」的形态插入本 requirement 规定的必要空行

#### Scenario: 存量无空格空项不被迁移

- **WHEN** 直接装载已有列表中的无空格空项 `1. alpha\n2.\n3. omega`，未执行显式编辑
- **THEN** 文档逐字不变；caret 进入 `2.` 时仍按既有活动无空格真空项规则显示原文，MUST NOT 自动补空格或改写文件
