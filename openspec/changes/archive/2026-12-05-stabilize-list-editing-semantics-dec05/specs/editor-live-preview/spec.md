## MODIFIED Requirements

### Requirement: 裸 marker 行的列表编辑态（文本模式特判）

行首为合法列表标记（有序 `\d{1,9}[.)]`、无序 `-` / `+` / `*`）、标记后为空白至行尾（空项）或带内容但**语法树未把该行认作列表项首行**的形态（典型：`para\n1. `——空列表项按 CommonMark 不能打断段落，行是 lazy continuation），SHALL 在光标驻留时按列表项首行进入候选列表编辑态：源码标记（含引用前缀与行首缩进）隐藏、显示既有列表 marker widget、悬挂缩进按字面标记宽与前缀列计算。可升级为打断段落列表的有序起始 marker `1.` / `1)` 在行尾且无尾随空格时，SHALL 与 `1. ` / `1) ` 一样构成活动行候选，消除同一输入序列仅因上文是否存在段落而产生的首帧差异；其他编号的候选仍要求既有尾随空白。判定是纯文本 + 语法树的纯函数（`bareListMarkerLine`），与 `listLineInfo` 同文件同源；树已接管的形态（真列表、空行后的 `1. `、列表自身的空续项、引用内 `> 1. `）MUST 由既有路径接管，裸行判定 MUST NOT 抢（同语义不得两处真源）。

排除面（MUST NOT 进入列表编辑态）：setext 标题下线（`para\n- ` 的 `- `，标题语义优先，与 Obsidian 同口径）、围栏 / 缩进代码块、HTMLBlock、表格内的 marker 形文本。

门控 SHALL 取判据选区（reveal-gate 的按压快照口径）与行范围**相接即算**（含端点）：光标在该行任何位置（含行首）即为驻留；光标在上一行行尾（= 本行行首前一字符）MUST NOT 触发。光标离开该行且语法树仍未接管时即回到字面文本渲染。门控与渲染 MUST NOT 改写文档（行内源码逐字节不变，ADR 0003 §3 铁律）。

候选反馈 MUST 有块级一致性：候选块 SHALL 以语法树容器与空行划界，MUST NOT 由光标或 DOM 形状划界；同一容器内无空行分隔的相邻有序 marker 行属于同一降级观察块，编号与 `.`／`)` 分隔符不得把相邻行拆成可混排的独立块，不同引用或外层列表容器 MUST 分块。若相邻多行有序 marker 文本均未形成真列表，系统 SHALL 把整个候选块统一按字面文本降级，MUST NOT 只给光标所在行补 marker widget、而让相邻行显示原文。初版 MUST NOT 把整个语义上不成立的候选块伪装成列表；单行创建候选仍按本条前几段渲染。

无空格 `1.` / `1)` 候选被识别时，其 Enter 空项退出、内容起点 Backspace 删除 marker、水平导航原子步与 IME 内容起点判定 SHALL 与有尾随空格的同类候选一致。候选识别 MUST NOT 只改变装饰而让命令仍按普通段落处理。

#### Scenario: 段落后输入「1. 」进入列表编辑态

- **WHEN** 在一段正文之后的新行行首输入 `1. `（无空行间隔），光标驻留该行
- **THEN** 该行按列表项首行渲染（源码 `1. ` 隐藏、列表 marker widget 在场、悬挂缩进生效）；文档内容逐字节不变

#### Scenario: 段落后输入无尾随空格的「1.」与「1)」获得同形候选反馈

- **WHEN** 在一段正文之后的新行行首分别只输入 `1.` 或 `1)`，光标驻留该行，语法树仍将该行判为段落
- **THEN** 两行都与文档首部的同形空有序项一样显示列表 marker widget；文档分别为 `para\n1.` 与 `para\n1)`，候选装饰不改写任何字节

#### Scenario: 无空格候选的装饰与命令语义一致

- **WHEN** 光标驻留在段落后无空格 `1.` / `1)` 候选的内容起点，分别执行水平移动、Backspace、Enter 与 IME 输入
- **THEN** 各路径使用与有尾随空格候选相同的隐藏区间和命令判定：水平移动跨过完整 marker，Backspace 删除 marker，空项 Enter 退出，IME 不吞字或重复 marker；各路径均不暴露「渲染是列表、命令是普通段落」的分叉

#### Scenario: 光标离开裸 marker 行回到字面文本

- **WHEN** 把光标从该候选 `1.` 或 `1. ` 行移到其他行，且语法树未把该行接管为真列表
- **THEN** 该行回到字面文本渲染（原文可见）；两种状态下文档内容相同

#### Scenario: 多行裸 marker 块不逐行混排

- **WHEN** 相邻两行以上有序 marker 文本位于同一候选块、并因任何编辑路径被语法树统一判为普通段落，光标位于其中一行
- **THEN** 整个候选块统一显示字面文本，MUST NOT 出现「部分行有 marker widget、部分行显示 marker 原文」的混合态

#### Scenario: 语法树已接管的形态不受影响

- **WHEN** 文档首行或空行后输入 `1. `（语法树解析为真列表空项），或列表项行上按 Enter 续行
- **THEN** 既有渲染与 M399 空项退出行为逐字节不变（裸行判定对这些形态返回「不接管」）

## ADDED Requirements

### Requirement: 有序列表 Enter 的结构连续性与稳定终态

md 模式下，空光标位于已有 `OrderedList` 项内并按 Enter 时，除既有「空列表项退出」行为外，命令 SHALL 在编辑后保留被拆分正文与原有兄弟项的有序列表归属，并保持操作前的 `Blockquote` 与外层列表容器身份。一次普通的列表拆分／续行 MUST NOT 仅因新首项为空而使原列表整体降级为普通段落。该不变量 SHALL 由操作后的真 lezer 语法树验证，MUST NOT 仅以 marker 字符串或 widget 数量代替；非空选区上的 Enter 仍按统一选区替换合同处理，不在本条内。

当列表原本以非空 `1.` 或 `1)` 项打断前导段落，且空光标位于该首项正文起点时，Enter SHALL 新建空首项并把原正文下移为下一项；为保持新空首项能够合法打断前导段落，命令 SHALL 插入能维持全部祖先容器的最短逻辑空行。无引用祖先时，顶层与嵌套列表的空行 SHALL 是不含空格或 tab 的物理空行，MUST NOT 为维持列表缩进而写出纯空白行。只要存在任一 `Blockquote` 祖先，空行 SHALL 包含维持所有祖先容器所需的外层列表缩进与各层完整引用前缀，且不得含其他内容；引用前缀规则优先于「嵌套列表用原始空行」，MUST NOT 在「引用 × 外层列表」组合中拆出第二个 `Blockquote`。该规则 SHALL 同构覆盖 `.`／`)`、顶层／引用／嵌套及其组合容器，MUST NOT 只修顶层点号形态。必要空行、列表拆分与既有编号重排 MUST 合并在同一编辑事务中：一次 Enter = 一次撤销步，一次 undo 逐字恢复操作前文档与选区；除这一个必要空行与本次列表编辑外，文档其他字节 MUST NOT 改变。

渲染稳定后，操作产生的每个可见真列表项 SHALL 恰有一个列表 marker widget，源码 `ListMark` MUST NOT 以原文形式混入同一可见真列表；视口外项目继续遵守视口增量构建，不要求不可见 widget 预先存在。相同文档与选区的稳定呈现 MUST NOT 依赖到达该状态的输入路径、既往装饰或缓存历史。后台解析与组扫描可以分片完成，但 MUST 收敛到同一终态，MUST NOT 把不同历史状态拼在同一个列表块内。

本 requirement MUST NOT 改变既有空项 Enter 退出、CommonMark 显示编号、后代缩进同步或 `editor.auto_indent` 的作用面，MUST NOT 引入保存时格式化或解析器分叉。目标 `OrderedList` 内部既有 item 间的松紧 MUST NOT 被额外改写；但为新建合法空首项而在嵌套列表前插入必要空行时，祖先列表 SHALL 按 CommonMark 自然计算松紧，可能由 tight 变为 loose，这是本 change 明示接受的局部结构后果，MUST NOT 通过移动空行位置或全局重排去伪装保持祖先 tight。

#### Scenario: 段落后首项正文起点 Enter 保持列表合法

- **WHEN** 文档为 `aaaa\n1. bbbbbbb\n2. ccccccc`，光标位于首项正文起点（`bbbbbbb` 之前），按 Enter
- **THEN** 文档逐字为 `aaaa\n\n1. \n2. bbbbbbb\n3. ccccccc`，光标位于新 `2.` 项正文起点；操作后的语法树包含一个三个 item 的 `OrderedList`，前导 `aaaa` 是独立段落

#### Scenario: 分隔符与语法容器同构保持

- **WHEN** 分别在 `aaaa\n1) bbbbbbb\n2) ccccccc`、`> aaaa\n> 1. bbbbbbb\n> 2. ccccccc`、`- parent\n   continuation\n   1. bbbbbbb\n   2. ccccccc` 与 `- parent\n   > aaaa\n   > 1. bbbbbbb\n   > 2. ccccccc` 的首个有序项正文起点按 Enter
- **THEN** `)` 形态的列表前增加一个物理空行；引用形态在原 `Blockquote` 内增加仅含 `>` 的空行；嵌套形态在原外层列表项内增加不含空白字符的物理空行；「引用 × 外层列表」组合增加仅含必要外层缩进与 `>` 的空行
- **AND** 四种结果的有序列表均保留三个 item，引用的 `Blockquote` 数量与嵌套项的外层列表归属均不因合法化空行改变，所有空行均无行尾空格或 tab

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
