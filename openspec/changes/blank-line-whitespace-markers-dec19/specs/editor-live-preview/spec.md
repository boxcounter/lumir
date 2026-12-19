## ADDED Requirements

### Requirement: 光标所在纯空白行的空白字符标记

当编辑器的选区恰有一个且为空光标（`state.selection.ranges.length === 1 && state.selection.main.empty`）、并且光标所在的源文档逻辑行（`doc.lineAt(state.selection.main.head)`）非空且整行只由 U+0020 空格与 U+0009 Tab 组成时，编辑器 SHALL 把该行的每个空白字符画成淡色标记：每个 U+0020 显示 `·`（U+00B7），每个 U+0009 显示 `→`（U+2192）；每个源码字符恰一个标记，MUST NOT 合并相邻空格或把一个 Tab 拆成多个标记。判定 MUST 只依赖选区与行文本，不做语法树 / Markdown 结构判定；md 模式与 code 模式（含可编辑会话与只读会话，含 frontmatter、围栏代码块、引用、列表续行等一切上下文）适用同一判据。空白只认 U+0020 与 U+0009：U+3000 全角空格、NBSP 等是正文字符，含它们的行 MUST NOT 显示标记。

上述条件之一不成立时（空光标但行为空 / 行含其他字符、非空选区（线性、跨行、cell 矩形、整行吸附）、多个选区、光标离开该行）该行 MUST NOT 出现标记；条件再次成立时 SHALL 恢复。存在非空选区时 MUST NOT 在任何位置显示标记。

标记 SHALL 只是呈现装饰（CodeMirror Decoration）：MUST NOT 改写 `EditorState.doc` / 磁盘 / 剪贴板 / dirty / 撤销历史；选中空白行复制得到的 SHALL 是源码字符（空格 / Tab），MUST NOT 是 `·` / `→`；标记字符 MUST NOT 进入可编辑文本或作为文档内容被删除 / 保存。标记 MUST NOT 改变行高、折行、列宽、光标或选区几何——有标记时与无标记时逐值相同（几何容差 ≤0.1px）。标记 MUST NOT 拦截指针 / 输入事件；点击、拖选、光标移动与 Backspace 仍按原语义命中。无修饰物理 Backspace 与 `⌃H` 的字素步长 MUST 保持不变（`src/editor.ts:827-844`）：在纯空白行上每删一个空白，标记数相应减一；整行删空后标记为 0；一次按键仍是一个删除事务；撤销分组沿用既有 CM history 口径（500ms 内相邻删除并组），本 change MUST NOT 改变撤销分组。

标记的字形 SHALL 与编辑器当前字族 / 字号一致，居于对应源码字符所占宽度内且不额外占宽；颜色 SHALL 取当前主题的既有 token `--text-3`（light `#a9a79b`、dark `#62615b`、eink `#6e6e6e`），MUST NOT 新增 token / 字面色值 / 透明度分层，eink 下无色相。字形、对齐与状态的完整视觉口径见 design.md「视觉保真」。

实现 SHALL 经一个 ViewPlugin 只装饰光标所在的一行，每次更新 MUST 只读取该行文本与选区：MUST NOT 遍历全文档或视口、MUST NOT 读语法树、MUST NOT 做布局测量 / `requestMeasure` / 额外 dispatch、MUST NOT 使用全文生效的 `highlightWhitespace()`（或等价地给所有空白加装饰的 API）；一次更新的工作量 SHALL 与该行字符数同阶（ADR 0002 §6 keypress-to-paint <16ms）。装饰 MUST NOT 改变 IME 组合：不拦截、不取消、不改写 composition 事件 / 事务 / 撤销分组，组合期间的标记更新不得破坏 marked text，提交 / 取消后的文档与撤销结果同无本装饰时一致。

#### Scenario: 只装饰光标所在纯空白行（md 与 code 同判）

- **GIVEN** 合成文档 `notes/x/y/a.md`（md）与 `notes/x/y/a.txt`（code）含 `alpha`、`   `（3 空格）、`\t `（Tab + 空格）、空行、`\u3000`（全角空格）、`x` 等行
- **WHEN** 分别在两模式把空光标放到 3 空格行内任一位置、再到 `\t ` 行、再到空行、`\u3000` 行、`alpha` 行
- **THEN** 在 3 空格行恰有 3 个 `.cm-ws-mark[data-ws="space"]`（字形 `·`）且其余行 0 个；在 `\t ` 行恰有 1 个 `[data-ws="tab"]`（字形 `→`）与 1 个 `[data-ws="space"]`；空行、含 U+3000 的行、含字母的行都 0 个；光标移走后原行标记清 0、新行按判据出现；两模式结果逐项相同；`EditorState.doc` 逐字节不变

#### Scenario: 非空选区不显示、收拢即恢复

- **WHEN** 在 3 空格行上依次建立同一行内的非空选区、跨行线性选区、cell 矩形选区（表格内）与整行吸附选区；再把选区收拢回该行的空光标
- **THEN** 全部非空选区状态下 `.cm-ws-mark` 为 0（包括光标 / 选框所在行）；收拢后 3 个 `[data-ws="space"]` 立即恢复；文档与选区字符范围逐值不变

#### Scenario: 标记不改写文档、复制与保存

- **WHEN** 光标停在 3 空格行并移入移出；随后选中该行按 ⌘C；再保存文件（合成 fixture）
- **THEN** 每步之后 `EditorState.doc` 与该行源码（3 个 U+0020）逐字节不变；剪贴板文本等于 3 个空格、不含 `·` / `→`；落盘文件字节与保存前源文件逐字节相同；光标移动不产生 dirty、不增加撤销栈条数；标记元素不是可编辑文本、不被 `state.sliceDoc` 或保存链路看到

#### Scenario: 行高与光标几何不变

- **WHEN** 在同一份合成文档里，分别以「光标在该 6 字符空白行」与「光标在另一普通行」两态，测量该行的元素盒、行高、软折行屏行数与每个列边界处的 caret 坐标（md 与 code、light / dark / eink）
- **THEN** 两态下该行的 `getBoundingClientRect().height`、折行屏行数、每个列边界的 caret x 相同（≤0.1px）；行高等于同文档普通正文行高（既有「空行渲染不变量」）；标记不使内容右移、不产生横向溢出

#### Scenario: Backspace 逐空白反馈、命令语义不变（两模式）

- **WHEN** md 与 code 模式下在 3 空格行行尾连按 3 次物理 Backspace，再撤销一次；另在 `\t` 行行尾按一次 Backspace；另在中间位置用 `⌃H`
- **THEN** 每次 Backspace 删除前一个空白字素（一个空格 / 一个 Tab），该行 `.cm-ws-mark` 从 3→2→1→0（每次按键后当帧可见），整行清空后 0 个；撤销沿用既有 CM history 分组（500ms 内相邻删除并组，一次 ⌘Z 恢复原 3 个空格、文档与 3 个标记同时恢复；单独一次 Backspace 是一步撤销）；`\t` 一次删完且标记 1→0；`⌃H` 走同一删除链、结果逐字节同形；每次按键仍是一个删除事务；不出现新命令 / 键位 / 拦截路径

#### Scenario: 只装饰一行、成本有界（大文档）

- **GIVEN** 合成大文档（约 1MB，含数百行纯空白行），把光标放到其中一行 5 个空格的行上
- **WHEN** 读该文档渲染后的 `.cm-ws-mark` 元素与编辑器状态
- **THEN** `.cm-ws-mark` 总数恰为 5 且全部属于光标所在行；其他纯空白行 0 个；把光标移到 1 个空格行后总数恰为 1、上一行 0 个；`src/` 中无 `highlightWhitespace` / `highlightTrailingWhitespace` 引用；实现不读 `syntaxTree`、不调用 `requestMeasure` / 测量 / 额外 dispatch；1MB 文件打开不新增长任务

#### Scenario: 三主题标记颜色取 --text-3

- **WHEN** 在 light / dark / eink 三主题下把光标放到纯空白行，读标记的 computed color 与 `--text-3` 的解析值
- **THEN** 三主题的标记颜色分别为 `#a9a79b` / `#62615b` / `#6e6e6e`，与同主题 `--text-3` 逐值相同；无新增 token / 字面色值；eink 下无色相；三主题截图经 Alex 过目后才作为基线

#### Scenario: IME 组合不受影响（CDP / 真机）

- **WHEN** 在纯空白行行尾以 CDP `Input.imeSetComposition` 发起组合（`shi`）→ `Input.insertText` 提交「是」；另一轮组合后取消；再撤销一次
- **THEN** 组合中不丢候选、不取消、事务序与无标记时相同；提交后该行含非空白 → 标记 0；取消后回纯空白 → 标记恢复；撤销一次恢复原空白与标记；`state.doc` 的字符与基线一致

#### Scenario: 真机 WKWebView 的只读布局探针

- **WHEN** 在验收实例打开合成 md 与 code 文件，用只读 `layoutProbe` 读取 `.cm-ws-mark` 的数量 / `data-ws` / 颜色 / 位置，再在空白行行尾按 Backspace 两次
- **THEN** 初始计数 = 该行字符数、逐字符类型正确、探针不 dispatch 不改选区；两次 Backspace 后计数依次减 1、文档对应少两个空格；程序化对照（无本装饰构建）计数 0，场景判红

## MODIFIED Requirements

### Requirement: 单内核双模式与可编辑性落地

编辑器 SHALL 保持单一 CM6 内核、两种模式（ADR 0002 §2）：md 模式 = 语法高亮 + live preview 装饰层；code 模式 = 仅语法高亮（纯文本形态，无 live preview 装饰层；两模式共用的「光标所在纯空白行的空白字符标记」纯呈现装饰除外）。模式切换 SHALL 经既有 Compartment 热切换完成，MUST NOT 重建 EditorView、MUST NOT 丢失文档状态。打开文件时的模式 SHALL 由扩展名注册表（`src/preview/attachments.ts` 的单一事实源）裁决，裁决规则只在「模式配置来源」一条里成文（`.md`/`.markdown` 用 md 模式，其余一切已打开的文件用 code 模式，含未收录扩展、dotfile 与 basename 无点的文件，MUST NOT 回落 `editor.mode`；只有没有文件上下文的文档才用配置 `editor.mode`），本条不重复该规则；code 模式有语言包则高亮、无则纯文本。

可编辑性 SHALL 按文件类裁决（editable-non-md-files，M130「非 md 即只读」的只读部分自此翻转，模式裁决语义保留）：md 模式恒可编辑；code 模式对注册表文本类（`fileClass` 为 `code` 或 `text`）文件**可编辑**——纯文本编辑 + 语法高亮，undo/redo、dirty、保存链路与 md 同口径；image/binary 类 MUST NOT 进入编辑器（分流与提示见 file-tree spec）。code 模式 MUST NOT 引入 live preview 装饰层（两模式共用的「光标所在纯空白行的空白字符标记」纯呈现装饰除外）。初始模式由配置 `editor.mode` 决定（既有接线保留）。

#### Scenario: 按文件类型选模式

- **WHEN** 用户在文件树点击一个 `.rs` 文件后又点击一个 `.md` 文件
- **THEN** 前者以 code 模式（语法高亮 + 两模式共用的光标行空白标记）打开，后者以 md 模式（高亮 + 装饰层）打开，切换不重建编辑器视图

#### Scenario: 非 md 文本文件可编辑打开

- **WHEN** 用户在配置 `editor.mode = md`（出厂值）下点击一个 `.php`、`.svelte`、`.txt`、未知扩展文件，或 `LICENSE`/`Makefile` 这类 basename 无点的文件
- **THEN** 该文件以可编辑 code 模式打开：视图层可编辑（`contenteditable` 在场、无 `aria-readonly` 只读态），键入/撤销生效并产生 dirty，Cmd+S 进入保存链路；无语言包时按纯文本显示原文
