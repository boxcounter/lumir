# Proposal: 光标所在纯空白行把空格 / Tab 画成淡色标记（Backspace 行为不变）

- Change ID: blank-line-whitespace-markers-dec19
- 日期: 2026-12-19
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：提案评审（Alex 2026-12-19 通过）

Alex 2026-12-19 节点 1 裁决原话：「其他的我没有异议，请你安排」。本 change 按推荐通过：

- 下方「节点 1 已确认的落位口径」1–6 均按推荐项裁决。
- 视觉档位按推荐取 `--text-3`；**实现后仍须先出三主题截图给 Alex 过目再定稿与更新基线**（审美判断点，tasks §5）。
- 若实现期确需新文案键，按节点 1 指示从 **D1370 起连续取号**。

## Why

Alex 在 2026-12-19 提出并裁决的问题：光标停在一行只含空格 / Tab 的非空行上按 Backspace 时，屏幕上看不出空白何时删完——每按一次 Backspace 只删一个空格，只有几像素横向位移。需要把这些空白画成淡色标记，让「还剩几个空白字符」可见。

现状代码事实（已核对）：

- 无修饰物理 Backspace 在 md 与 code 两个编辑面走同一份字素步长判定：`src/editor.ts:827-844` 的 `absorbGraphemeBackspace` 只在 `deleteContentBackward` / 单个折叠光标时拦下，转给 `deleteCharBackward`（`src/editor.ts:789-805`，按 `prevCluster` 步长删一个整簇；一次按键一个删除事务；CM history 对 500ms 内相邻删除并组（既有行为，本 change 不改撤销分组））。md 入口 `src/editor.ts:1092-1093`，code 入口 `src/editor.ts:1429-1434`。本 change 不改这条链。
- 编辑器只有一个 `EditorView`（`src/editor.ts:158-160`）；md / code 的扩展装配分别是 `modeExtensions` 的两个返回数组（`src/editor.ts:2856-2899`）。两边目前都没有空白标记装饰（`src/` 没有 `highlightWhitespace` / `cm-highlightSpace` / `cm-ws-mark` 引用）。`@codemirror/view` 的 `highlightWhitespace()` 按「空白本身」给全文的空格段 / 单个 tab 加 `cm-highlightSpace` / `cm-highlightTab` 类（默认淡点 / 箭头），不按光标行限定，也不读选区，不能表达本需求（[官方文档](https://codemirror.net/docs/ref/#view.highlightWhitespace)）；仓内已有 `ViewPlugin` 产出 decorations 的先例（`src/preview/lists.ts:1744`）。依赖版本 `@codemirror/view ^6.43.15`（`package.json:21`）。
- living spec 把 code 模式写成「仅语法高亮（纯文本形态，无装饰层）」「code 模式 MUST NOT 引入 live preview 装饰层」（`openspec/specs/editor-live-preview/spec.md:853-855`）；同一份 spec 的「单内核双模式与可编辑性落地」同时写明 code 模式对注册表文本类文件是可编辑的（`:855`；`src/editor.ts:3303` 的 `editable = !external && !emptyWorkspace && isEditablePath(path)`）。所以「非 md 即只读」在现行实现里已翻转：code 模式可编辑；只读只剩 vault 外只读会话等 `editable=false` 的会话（`src/editor.ts:2832-2835` 把可编辑性挂在 view / state 层）。本提案给 code 模式一个明确例外并把该条 MODIFIED，否则规格会自相矛盾。
- 性能合同：ADR 0002 §6 的 keypress-to-paint <16ms（`docs/adr/0002-technical-route.md:38`）。本装饰每次更新只读光标一行 `line.text`、只给这一行建 mark 装饰，不遍历全文档 / 视口、不读语法树、不做测量、不额外 dispatch，成本与该行字符数同阶。既有 keypress-to-paint 测量脚本的读数只是无 Tauri 降级态下的下界、不进编辑器文本写入路径（`scripts/perf/keypress-to-paint.mjs:3-6`），因此这条成本由设计约束 + 结构断言守住（design §4）。
- 既有空白口径：行首空白只认 U+0020 与 tab（`openspec/specs/editor-live-preview/spec.md:2878`）；「只含空白的行」本来不在「列表项段落行的行首空白可见与列映射几何」的范围内（`:2886`）。本 change 在其上补一个仅光标行的呈现层，不改那些列映射几何。

## 已裁决输入（Alex 2026-12-19；本提案不重新设计）

1. **问题与方向**：光标在一行只含空格 / Tab 的非空行上按 Backspace 时，看不出空白何时删完（Backspace 逐字素删除，见 `src/editor.ts:827` 的 M860）。方案是只在「光标所在行且该行非空且全部是空格/Tab」时，把这些空白画成淡色标记：空格 `·`、Tab `→`。
2. **只是装饰，不改删除行为**：不改文档文本、选区、剪贴板、保存；光标离开该行或该行出现非空白字符即消失。Backspace 继续走既有字素删除链，不拦截、不改步长、不改撤销分组、不新增命令 / 键位。
3. **范围**：md live preview 与 code 两个编辑面都核实并提议（倾向两者都适用；见落位口径 2）。不采用 `highlightWhitespace()`（全文生效）；用只装饰光标行的小 ViewPlugin；说明不进 keypress-to-paint 热路径的成本（ADR 0002，每次只装饰一行）；IME 组合期行为不受影响。
4. **视觉**：三主题各取设计系统一档淡色 token，design.md 写「视觉保真」口径；先出三主题截图给 Alex 过目，再定稿与更新基线（审美判断点，tasks §5）。

## What Changes

### 1. 新增「光标所在纯空白行的空白字符标记」（`editor-live-preview` ADDED）

- **判定**（纯词法、不读语法树）：当 `state.selection.ranges.length === 1` 且主选区为空光标，且光标所在的**源文档逻辑行**（`doc.lineAt(head)`）非空并只含 U+0020 与 U+0009 时，在该行显示标记；否则不显示。空行（长度为 0）没有标记；含任何其他字符（包括 U+3000 全角空格、NBSP）的行没有标记；与 `editable` / `readOnly` 无关；md 与 code 两模式同一判据。
- **标记内容**：每个 U+0020 显示 `·`（U+00B7），每个 U+0009 显示 `→`（U+2192）；**一个源码字符一个标记**（两个连续空格 = 两个 `·`，一个 Tab = 一个 `→`，不合并、不按列展开成多个）。
- **生命周期**：光标离开该行、该行出现非空白字符、行变为空、或选区变为非空时，标记在当次渲染消失；条件再次成立即恢复。本提案建议判据只看 `EditorState.selection`，不另加焦点门控（落位口径 4）。
- **只是装饰**：装饰不写入 `EditorState.doc`，不进入剪贴板 / 保存 / dirty / 撤销栈，不改变行高、折行、列宽或光标 / 选区几何；标记不作为可编辑文本参与输入 / 删除；点选 / 拖选仍落到原坐标。Backspace 命令不变：删一个空白，标记数就减一；行清空后标记归零。
- **视觉**：标记以 decoration 呈现，字形与编辑器当前字族 / 字号一致，居于该源码字符所占宽度内，不额外占宽；颜色取既有 token `--text-3`（三主题值：light `#a9a79b` / dark `#62615b` / eink `#6e6e6e`，见 `docs/specs/design-tokens-v1.md:59`），不新增 token 或字面色值。完整视觉口径（字形、对齐、状态、三主题截图门禁）见 design.md「视觉保真」。
- **性能**：一个只读的 `ViewPlugin`；每次更新只取光标行并只为这一行构造 mark 装饰；不遍历全文档 / 视口、不读语法树、不读取布局 / 不做 `requestMeasure`、不额外 dispatch。`highlightWhitespace()` 不采用。成本分析与断言见 design §4 / §5。
- 涉及 requirement：`editor-live-preview` 的「光标所在纯空白行的空白字符标记」**ADDED**；「单内核双模式与可编辑性落地」**MODIFIED**（为 code 模式「无 live preview 装饰层」的既有禁则注明这条两模式共用的纯呈现装饰是例外；整条复制现行正文再改，未删段）。

### 2. 实现装配（不新增能力面）

- 新增一个小装饰模块（建议 `src/preview/whitespace-markers.ts`），被 `src/editor.ts` 的 md 与 code 两个 `modeExtensions` 返回数组**同时**接入（`src/editor.ts:2856-2899`）；模式切换仍经既有 Compartment，MUST NOT 重建 EditorView；不新增配置键 / 命令 / 键位 / 工具 / 保存路径。
- 样式（`src/style.css` 或 `EditorView.theme`）只引用 token；标记元素以 `.cm-ws-mark` + `data-ws="space"|"tab"` 供测试与基线识别；字形以不改变布局的覆盖方式绘制（见 design §3）。
- code 模式挂上本装饰后，修正 living spec 的两处「无装饰层」措辞（MODIFIED「单内核双模式与可编辑性落地」）与代码里同口径的旧注释（如 `src/editor.ts:154`），不留新旧并存（REVIEW.md「设定类现状断言只读了 requirement 的一句话」条）。

### 机器可判定的验收断言（摘要；完整矩阵见 design.md §5）

| 项 | 必须为真的断言（可机械判定） |
|---|---|
| 适用谓词 | 单个空光标且光标行非空、整行只含 `[ \t]` 时才亮标记；空行 → 0；含任意其他字符（U+3000 / NBSP / 字母 / 标点）→ 0；多个选区或非空选区 → 0；只在该源文档行有 `.cm-ws-mark`，同文档其他空白行 → 0；md 与 code 两模式同判 |
| 标记映射与字形 | 每个 U+0020 一个 `.cm-ws-mark[data-ws="space"]`（字形 `·`），每个 U+0009 一个 `[data-ws="tab"]`（字形 `→`）；`"  "` → 2 个 space 标记；`"\t "` → 1 个 tab + 1 个 space；不合并、不按列拆 |
| 生命周期 | 移出该行、键入非空白、整行删空、建立非空选区：当次更新后标记数 0；回到该行 / 收拢光标 / 删回纯空白：恢复计数；切主题 / 重绘不改变计数 |
| 不改文档 / 复制 / 保存 | 移动光标前后 `state.doc` 逐字节相同；选中空白行复制得到的剪贴板文本 = 源码空格 / Tab（不含 `·` `→`）；保存落盘字节、dirty 状态、撤销栈长度不因光标移动或标记变化而变；标记不进 `state.doc` |
| 几何不变 | 有 / 无标记时同一行 `getBoundingClientRect().height`、软折行行数、每个列边界的 caret x（或 `coordsAtPos`）逐值相同（≤0.1px）；标记不占额外宽；行高仍等于既有「空行渲染不变量」的正常行高 |
| Backspace 不变 | 行 `"   "` 光标在行尾连按 3 次 Backspace：每次文档恰少 1 个空格、标记从 3→2→1→0（每次一帧）、每次一个撤销步，撤销恢复；行 `"\t"` 一次 Backspace 删整个 tab 且标记 1→0；md / code 同判；`⌃H` 与物理 Backspace 既有语义不变 |
| 性能 / 只装饰一行 | 1MB 多行文档、光标在一行 5 个空格上：`.cm-ws-mark` 总数 = 5 且全部落在该行；其余任何行 0 个；无全文档 / 视口扫描、无 `syntaxTree`、无 `highlightWhitespace` 引用；一次更新成本 ≤ 该行长度量级；不动 `requestMeasure` / 布局 |
| IME | 在纯空白行上用 CDP 发起组合、提交 / 取消 / 撤销：与无本装饰时的事务顺序、候选提交结果、撤销分组相同；不拦截事件、不取消候选、不额外 dispatch；提交出非空白后标记消失、取消回纯空白后恢复 |
| 视觉 token | light / dark / eink 下标记的计算颜色分别等于当主题 `--text-3` 的解析值（#a9a79b / #62615b / #6e6e6e）；无新 token / 无新字面色值；eink 无色相；三主题截图经 Alex 过目后才定稿 |
| i18n | 无新增文案键（无 D 编号）：`·` / `→` 是字形不是文案；不新增 `t()` 调用；`copy.test` 不变。如实现期确需新增任何可见文字，按节点 1 指示从 D1370 起连续取号，并在文案表给出 zh/en 两列 |

每条新增 / 修改断言先做**反向必红**实测（把谓词恢复为真空白、去掉非空选区限制、把 tab 也画成 `·`、把 U+3000 算作空白、加回 `highlightWhitespace()` 全文装饰、让插件写文档 / 改 Backspace 步长、把 code 分支漏挂、把颜色换成字面值或 `--text-2` 等），实测判红后恢复判绿；红绿两次读数落 `.local/missions/blank-line-whitespace-markers-dec19/`。

## 节点 1 已确认的落位口径（Alex 2026-12-19 按推荐通过）

1. **有非空选区时的口径**（已按推荐裁决：仅在单个空光标、非空选区不显示）：裁决为**不显示**——判据要求 `ranges.length === 1 && main.empty`；非空线性选区、跨行选区、cell 矩形与整行吸附选区一律不出标记，选区收拢为空光标后立刻恢复。理由：标记针对「光标所在行」的删除反馈，非空选区时没有单一光标位，且拖选时要看清原文。备选：按主选区 `head` 所在行仍显示（`·` 叠在选中带里，可能干扰阅读与选区高亮判断）。
2. **两编辑面 / 「只读 code」现状**（已按推荐裁决：md 与 code 都适用，与 `editable` / `readOnly` 无关）：核实后，现行 living spec 已把「非 md 即只读」翻转——code 模式对注册表文本类文件可编辑（`openspec/specs/editor-live-preview/spec.md:855`；`src/editor.ts:3303`）；只读只剩 vault 外只读会话等 `editable=false` 的会话。裁决为 **md 与 code 两个编辑面都适用，且与 `editable` / `readOnly` 无关**（只读会话也有选区 / 光标，装饰只读、不提供编辑能力）；因此给 code 模式「无 live preview 装饰层」的既有禁则加一条 MODIFIED 例外。备选：仅在 `editable=true` 时显示（只读会话看不到标记；判据多读一个可编辑性开关）。
3. **空白字符集**（已按推荐裁决：只认 U+0020 与 U+0009）：裁决为只认 **U+0020 与 U+0009**（与既有行首空白口径同源，`openspec/specs/editor-live-preview/spec.md:2878`）：U+3000 全角空格、NBSP 等是正文字符，不算「全部是空白」，存在它们时不显示标记。备选：所有 Unicode 空白都算（改变既有「空白」语义，需要在多处一致）。
4. **焦点不参与判据**（已按推荐裁决：只看 `EditorState.selection`，不按焦点门控）：裁决为只看 `EditorState.selection`（CM 失焦后仍保留选区，标记随之保留），不做 `view.hasFocus` 门控。备选（未采纳）：仅编辑器持焦时显示（多 pane 切走后另一 pane 的标记消失）。据此验收断言：失焦后标记仍在、不按焦点清空。
5. **视觉档位（审美判断点）**（已按推荐裁决：取 `--text-3`；实现后三主题截图仍须 Alex 过目）：裁决为三主题统一取 `--text-3`（现有「提示档」，用于占位、时间戳、列表 marker，`docs/specs/design-tokens-v1.md:97`）：light `#a9a79b` / dark `#62615b` / eink `#6e6e6e`（`:59`）。字形：空格 `·`、Tab `→`，随编辑器字族 / 字号，不另设字号，不叠加透明度 / 不新增色值。若 `--text-3` 在 dark 太淡，备选是 `--text-2`（更强一档、仍属既有淡色层级），需与三主题截图一并看完再定。**截图须 Alex 过目后才定稿与更新基线**（tasks §5）。
6. **极长纯空白行的成本上限**（已按推荐裁决：不设上限 / 截断）：裁决为**不设行长上限 / 截断**（每个空白都要有标记；成本与光标行长度同阶，最坏退化是一整行都是空白的超长行）；不做后台计算 / 分页 / 虚拟化。备选：对超长行设阈值（例如超过 N 字符不显示），但会出现「同一行前半有标记后半没有」的不一致。以上 1–6 已由 Alex 2026-12-19 节点 1 按推荐通过；视觉档位按推荐取 `--text-3`，仍须实现后三主题截图过目（tasks §5）。

## Non-goals

- 不改删除行为：不改 `deleteCharBackward` / `absorbGraphemeBackspace` / `markupBackspace` 或任何键位；不新增「一键删整行空白」类命令；不把 Backspace 改成按词 / 按列 / 删整段空白。
- 不改文档与数据：不向文档写 `·` / `→` 或任何标记文本；不改复制 / 粘贴 / 保存 / dirty / 撤销 / 同步 / 冲突恢复；不新增配置项、会话留存字段、工具或 wire schema。
- 不显示其他位置的空白：不开启全文空白可视化（MUST NOT 装 `highlightWhitespace()` / `highlightTrailingWhitespace()` 或等价全文装饰）；不在非光标行、空行、含非空白字符的行、非空选区上显示；不把行首缩进、列表中缀、行尾空格的可见性规则改成另一套（既有「列表项段落行的行首空白可见与列映射几何」等不变）。
- 不改 md 结构渲染 / 语法树判定 / 显露规则 / IME 逻辑 / 虚拟化 / 布局测量；不改字体、字号、行高、主题 token 值、设计系统。
- 不新增文案键（无 D 编号）；不改 AI 入口、harness 工具、lumir skill 能力索引或豁免清单。
- 不顺手处理与本 change 无关的编辑器缺陷 / backlog 条目；不改 `openspec/specs/` 的 living spec（只在 change 内写 delta）。

## Impact

- 影响的 specs：`editor-live-preview`（ADDED「光标所在纯空白行的空白字符标记」；MODIFIED「单内核双模式与可编辑性落地」）。
- 影响的代码 / 系统：新增空白标记 ViewPlugin 模块；`src/editor.ts` 的 md / code 两 `modeExtensions` 返回数组接线；样式（`src/style.css` 或 `EditorView.theme`）。不涉及 Rust / 配置 / 持久化 / bindings / 文案表。
- 影响的测试：新增 `tests/visual/scenes/blank-line-whitespace-markers-dec19.spec.ts`（chromium + `webkit-realua` 结构 / 几何 / 行为，含三主题视觉基线）；回扫既有光标 / 空行 / 空白相关视觉 spec 的 DOM 结构假设；`scripts/acceptance/scenarios/` 新增真机场景 + 只读 `layoutProbe` 扩展 + `COVERAGE.md` 重生成；反向必红读数落 `.local/`。
- 视觉：三主题各有新增标记截图；既有整页基线中若有光标停在纯空白行的画面会变化，须列出并送 Alex 过目后更新（基线更新是人肉裁决点，见 tasks §5）。
- 关联约束：ADR 0002 §6（keypress-to-paint <16ms；每次更新只装饰一行，无全文档 / 视口扫描）；ADR 0003 §3（装饰不改写源文档）；`ui-design-system` token 层（只引用 `--text-3`，不新增字面色值 / token）；`REVIEW.md`「输入法（IME）相关设计从合成事件出发」条（本次不改 IME 逻辑，仍做 CDP + 真机验证）；「基线更新是人肉裁决点」；「仓库信息卫生」（fixture / 截图只用合成 `notes/x/y/a.md` 与合成正文）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 tip `2f0f82fb`；合并 master `259aa275`（合并时验收场景由 1308 改号 1310，避让 master 的 in-file-replace 1308 系列） |
| released | 否 | 本批不打包（Alex 2026-12-19：另开会话专门打包） |
| machine PASS | 是（附归因） | master `259aa275`：`scripts/gate.sh quick` `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0；`scripts/gate.sh visual` `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）` 退出码 0；分支 gate all `GATE RESULT: 23/26 PASS（SKIP 0，沿用 0）` 退出码 1——resident-memory 超阈为 master 既有（267.11MB），两条 flake 复跑绿（见 tasks 7.3）；CI docs-check / visual / perf 均 success（runs 50444705128 / 50444705081 / 50444705190）；日志副本 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/blank-line-whitespace-markers-dec19-evidence/` |
| native PASS | 是（IME 人工项移交） | 1310（原 1308）PASS、120q / 120w / 263 / 266r / 946 PASS，status.txt 副本在 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/blank-line-whitespace-markers-dec19-evidence/acceptance/2026-12-19/`；992 环境 INVALID（需人工拼音）；WKWebView 原生 IME 复核移交 Alex（tasks 4.5） |
| archived | 是 | 归档提交 `06eba8f8`；`--archived` PASS（1 条 MODIFIED，对比 6 段） |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

归档前五要件：
1. 方案已批准：Alex 2026-12-19 节点 1（见本文件顶部）；视觉档位 `--text-3` 经 Alex「可以更新视觉基线。」批准；实现期无扩 scope（撤销措辞按既有行为改准，非行为变更）。
2. 独立评审：强档 reviewer，绑定 tip `2f0f82fb`，第一轮 clean / hold（缺 7.2 / 7.3 证据），补证后复核改为 clean / merge；评审文件副本 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/blank-line-whitespace-markers-dec19-evidence/reviews/blank-line-whitespace-markers-dec19/reviewer-verdict.md`。
3. tasks：除 4.5 外全部勾选；4.5 就地写明放弃理由（Alex 2026-12-19 裁决移交日常使用复核）。
4. 门禁与真机：见上表；反向必红 13 + 1 条变异，`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/blank-line-whitespace-markers-dec19-evidence/missions/blank-line-whitespace-markers-dec19/mutations.md`。
5. 规格对账：归档前在 master 跑 openspec-archive-check 门禁模式与 validate --all --strict（读数见归档后段）。

归档后：归档提交 `06eba8f8`；包装器输出「Specs updated successfully.」（Totals: + 1, ~ 1, - 0, → 0）；归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接；openspec-links PASS 786 条）；lumir skill 无变化；`--archived blank-line-whitespace-markers-dec19` PASS（2026-12-19，1 条 MODIFIED，对比 6 段，人工恢复 0 段，声明认领 0 段）。归档前读数：validate --all --strict `Totals: 37 passed, 0 failed (37 items)`；openspec-archive-check 门禁模式 PASS；docs-check PASS。放行依据：机器 + 独立评审放行（本节五要件），4.5 按 Alex 2026-12-19 裁决移交。
