# keymap-commands 增量规格（slim-modeline-path-jan01）

## MODIFIED Requirements

### Requirement: 行号 gutter 的右键复制（`{path}:{line}`，随行号开关在场）

在 md 与只读 code 模式下，当行号 gutter（`lineNumbers()`）实际安装且可见时，用户在 gutter 的
可见面上右键，系统 SHALL 在指针位置弹出**复制菜单**，MUST NOT 在右键时直接写剪贴板。菜单项的
输出都是精确形式 `{path}:{line}`：花括号是占位说明，输出 MUST NOT 含字面花括号；路径与行号之间
只有一个 `:`，冒号两侧 MUST NOT 有空格或其它字符。行号 SHALL 在右键那一刻锁定，菜单打开期间
指针移动或文档变化 MUST NOT 改变它。

菜单项 SHALL 按会话类型给出：

- **vault 内文档**有两项，顺序固定：「复制相对路径」输出 `{rel}:{line}`，`rel` 是会话的 `path`
  原样（vault 相对路径，与标签悬停提示 / 快速打开 / harness 路径链接同一份语义）；「复制绝对路径」
  输出 `{abs}:{line}`，`abs` SHALL 由文件树「复制完整路径」已有的唯一拼法（`vaultAbsolutePath`）
  从当前 vault 根与 `rel` 得到，MUST NOT 另拼一份。
- **vault 外只读文档**的会话 `path` 已是绝对路径，菜单 SHALL 只有「复制绝对路径」一项，输出
  `{path}:{line}`；MUST NOT 显示置灰或不可用的相对路径项，MUST NOT 把它改写成 vault 相对路径。

实现 MUST NOT 重写、补全、规范化会话 `path`；MUST NOT 为无路径文档编造路径。
无路径的空工作区没有 gutter、也没有本手势（见下面「无标签 pane 没有 gutter」Scenario）；实现的
失败兜底 MUST NOT 为无路径编造路径——该分支是防再犯的兜底，正常产品路径不可达。

行号口径 SHALL 与 gutter 显示的行号一致：计数单位是 `view.state.doc` 的**源文档逻辑行**（硬换行
分隔、1 基、总行数 = `doc.lines`），软换行（视觉行）MUST NOT 参与计数。右键落在 gutter 的某个
行号元素上时取该行；落在 gutter 的空白处（块级 widget 覆盖的源行没有渲染数字、首行上方或末行
下方的留白）时，按该垂直位置对应的源行处理，边界处自然钳到首行 / 末行。这是 gutter 的
`BlockInfo` 语义，MUST NOT 为它新增第二份「行号 → 位置」映射。

菜单 SHALL 遵循浮层统一键盘合同：打开即持焦、首项为游标；↑↓ 与 ⌃N / ⌃P 移动游标（到端钳制、
不环绕），Enter 执行游标项，Esc 与 ⌃G 关闭；点击项执行；点击菜单外或焦点移出时被动关闭。执行任一项
或关闭后菜单 SHALL 消失，焦点 SHALL 归还右键前的归属。菜单 SHALL 登记进浮层登记表与 Escape 层栈。

右键、打开菜单、选择或取消 MUST NOT 修改文档内容、选区、dirty、撤销栈、模式、行号开关或阅读位置
（滚动位置与滚动快照）；MUST NOT 派发文档事务。右键的 `mousedown` 默认行为（辅助键抢焦点）SHALL
被消费：`"off"` 档下由跳转输入条带出的临时 gutter 因此 MUST NOT 在菜单打开、移动游标、选择或
取消的过程中被卸除，跳转输入条 SHALL 保持打开，菜单关闭后焦点 SHALL 回到输入条（直到用户按
Escape 收起输入条）。原生的 `contextmenu` 默认行为 SHALL 被消费（不弹出浏览器 / 系统菜单）。

选择菜单项后，成功时 SHALL 复用既有 toast 机制（success tone）并逐字显示复制出去的串。剪贴板
不可用或写入被拒（权限拒绝）时，SHALL 给失败 toast 与一条 console 诊断线索；
MUST NOT 显示成功提示，MUST NOT 静默吞掉失败。成功与失败 MUST NOT 同时出现。仅打开菜单或取消
菜单 MUST NOT 写剪贴板、MUST NOT 出现成功 / 失败反馈。

本要求 MUST NOT 改变行号 gutter 的在场合同：`[ui] line_numbers` 的 `"on"` / `"off"` 两档语义与
`⌥G` 的跳转临时 gutter MUST 逐字不变（见「跳转到指定行与行号可见面」与「行号开关命令」两条），开关的
读取 / 回写时机也不变。右键能力只在 `lineNumbers()` 实际安装时存在；`"off"` 档且跳转输入条
未打开时没有 gutter，也就没有本手势（不弹菜单、不复制、不反馈）。**没有带路径标签的文档 pane 本来
就没有 gutter**（per-pane `hasTabs` 条件，见同两条），因此其原位置右键同样没有本手势——本要求不新增
第二处「无标签」判断。本要求 MUST NOT 新增命令、键位、配置项或持久化状态；菜单项 MUST NOT 超出
上述复制项；行号开关命令是另一条 requirement，不属本手势。

#### Scenario: md 模式首行 / 末行复制 vault 相对路径

- **WHEN** 打开一个 vault 内 md 文档（`ui.line_numbers = "on"`，路径含空格与中文），在行号 gutter 的第 1 行与末行上分别右键，各自在菜单里依次选择「复制相对路径」与「复制绝对路径」
- **THEN** 右键后只出现菜单（两项、顺序为相对在前），剪贴板此时不变、无 toast；选择后剪贴板分别是 `{rel}:1` / `{abs}:1` 与 `{rel}:{末行号}` / `{abs}:{末行号}`（`abs` 与文件树「复制完整路径」的输出逐字相同；路径逐字、1 基、无字面花括号）；每次选择出现 success tone 的成功提示且逐字包含复制出去的串；文档逐字节不变、dirty 不变、选区与滚动位置不变，原生右键菜单不出现

#### Scenario: code 模式首行 / 末行同一口径

- **WHEN** 打开一个只读 code 模式文本文件（`ui.line_numbers = "on"`），在行号 gutter 的首行与末行上右键并分别选择两项
- **THEN** 菜单项与输出口径同 md 场景（`{rel}:{n}` / `{abs}:{n}`），成功反馈与零副作用同 md 场景；行号与 gutter 显示的数字一致

#### Scenario: vault 外只读文档沿用绝对路径

- **WHEN** 通过快速打开打开一个 vault 外文件（只读会话，`ui.line_numbers = "on"`），在其行号 gutter 上右键
- **THEN** 菜单只有「复制绝对路径」一项（没有置灰的相对路径项）；选择后剪贴板以该文件的**绝对路径**起头并接 1-based 行号（`/…/name.md:1`），MUST NOT 改写成 vault 相对路径；文档仍只读、逐字节不变、不产生 dirty

#### Scenario: 剪贴板被拒时失败反馈、不假装成功

- **WHEN** 浏览器 / webview 拒绝 `navigator.clipboard.writeText`（权限被拒），用户在行号 gutter 上右键并选择任一菜单项
- **THEN** 出现失败 toast（含失败原因），MUST NOT 出现成功提示；剪贴板内容不变，文档、选区、dirty 与滚动位置均不变

#### Scenario: replace 块与软换行的源行号

- **WHEN** 文档含 frontmatter 块（块级 replace 覆盖的源行没有可见数字）与一条会折成多个视觉行的长行，分别在 frontmatter 的 gutter 空白处、后续正文的可见行号、长行的行号上右键并选择「复制相对路径」
- **THEN** frontmatter 空白处复制该块起始源行号（如 `{rel}:1`），后续正文复制实际源行号（如 `{rel}:5`），长行复制源逻辑行号（不是视觉行序号）；文档与选区不变

#### Scenario: 右键不产生撤销步，也不动阅读位置

- **WHEN** 在 code 模式文档上先键入一处修改（文档变 dirty），在行号 gutter 上右键并选择一项复制，随后按一次撤销；或文档已滚到非首屏位置时右键、用 Esc 取消菜单
- **THEN** 右键、选择与取消前后文档字节与 dirty 状态不变，剪贴板正确；一次撤销只撤销此前那次键入（回到键入前内容与 clean），不撤销右键（菜单没有制造历史步）；菜单不改变视口，切走再切回时非首屏位置按既有滚动快照恢复（不回篇首）

#### Scenario: `off` 档的临时 gutter 也能复制且不收起输入条

- **WHEN** `ui.line_numbers = "off"`（默认），打开 md 文档后按 `⌥G` 带出行号 gutter（跳转输入条持焦），在 gutter 第 1 行上右键，用 ↓ 与 Enter 选择「复制绝对路径」；再次右键后按 Esc 取消；对只读 code 文件重复同一动作
- **THEN** md 与 code 的剪贴板都是 `{abs}:1`（code 若在 vault 外则为其绝对路径 `:1`）并出现成功提示；整个过程跳转输入条保持打开，gutter 保持在场，菜单关闭后焦点回到输入条；取消菜单不写剪贴板、无 toast，且 Esc 只关菜单、不收起输入条；随后再按 `Escape` 输入条与 gutter 按既有合同收起

#### Scenario: 无标签 pane 没有 gutter、也没有本手势

- **WHEN** `ui.line_numbers = "on"`，关掉某文档 pane 的最后一个标签（或分栏得到一个空 pane），在原来的行号列位置右键；再在该 pane 打开一份带路径文档后重复
- **THEN** 空 pane 没有行号 gutter，原位置右键不弹复制菜单、不写剪贴板、不出现成功 / 失败反馈、不产生 console 诊断；打开文档后 gutter 按 `"on"` 档恢复，同一位置右键恢复复制菜单

#### Scenario: 开关关闭且输入条未打开时没有 gutter、也没有本手势

- **WHEN** `ui.line_numbers = "off"` 且跳转输入条未打开，打开 md 或 code 文档并在原 gutter 位置右键
- **THEN** 没有行号 gutter，也没有复制菜单、复制动作与成功 / 失败反馈；剪贴板不变；打开跳转输入条后临时 gutter 出现，此时右键复制菜单恢复可用

#### Scenario: 无路径文档不编造路径

- **WHEN** 某个 pane 的前台是空工作区（`path` 缺失、结构性只读），用户在原行号列位置右键（正常产品路径下没有 gutter，本 Scenario 只钉「不得编造路径」的兜底）
- **THEN** 没有本手势：不弹菜单、不写剪贴板、不出现成功 / 失败反馈、不产生 console 诊断；实现即使被防御性调用也 MUST NOT 输出 `undefined:{line}`、`: {line}` 或任何编造的路径
