# Design: blank-line-whitespace-markers-dec19

## 0. 给 Alex 的两段话

改什么：光标停在一行「非空、且整行只有空格 / Tab」的行上时，把这一行的每个空格画成淡色 `·`、每个 Tab 画成淡色 `→`，让人能看见一次 Backspace 删掉了多少空白。光标离开该行、该行出现非空白字符、或者出现非空选区时，标记消失。

不会变什么：文档、光标位置、选区、复制、保存、撤销和 Backspace 的删除步长全部不变——标记只是 CodeMirror 的装饰，不是文本。md live preview 与 code 两模式都显示（现行 living spec 的「非 md 即只读」已翻转，code 模式对文本类文件可编辑；只在 vault 外只读会话等 `editable=false` 会话里仍只读，那里也按同一判据显示）。视觉上三主题按推荐取 `--text-3`（淡一档），仍须实现后先出三主题截图给 Alex 过目再定稿与更新基线。

## 1. 现状与已核实事实

- 物理 Backspace 的删除链：`src/editor.ts:827-844` 的 `absorbGraphemeBackspace` 只处理无修饰 `deleteContentBackward` + 单个折叠光标，转给 `deleteCharBackward`（`src/editor.ts:789-805`，`prevCluster` 步长，一次删一个空白字素）；md 入口在 `src/editor.ts:1092-1093`，code 入口在 `src/editor.ts:1429-1434`。本 change 不改这条链，所以「一个空格删完看不到」的现状保持不变，只是把它画出来。
- 扩展装配：全应用只有一个 `EditorView`（`src/editor.ts:158-160`），md / code 是 `modeExtensions` 的两个返回数组（`src/editor.ts:2856-2899`）；两边今天都没有空白标记装饰。`@codemirror/view` 的 `highlightWhitespace()` 按官方文档是「给空格段加 `cm-highlightSpace`、给单个 tab 加 `cm-highlightTab`」的全量空白标记（[官方文档](https://codemirror.net/docs/ref/#view.highlightWhitespace)），没有光标 / 选区概念，也不按行限定；本 change 不装它，另写一个只处理光标行的 ViewPlugin（先例：`src/preview/lists.ts:1744` 的 `ViewPlugin.fromClass` + decorations provider）。
- 两编辑面与可编辑性：living spec `openspec/specs/editor-live-preview/spec.md:855` 写明 md 恒可编辑、code 模式对注册表文本类文件**可编辑**（`editable-non-md-files`，M231/M241）；`src/editor.ts:3303`（以及 `:4019`、`:4132`）按同一个 `!external && isEditablePath(path)` 规则算 `editable`；view / state 层在 `src/editor.ts:2832-2835` 按 `editable` 拒收。M130 时代「非 md 即只读的 code」已不是现状，只剩 vault 外会话等 `editable=false` 会话仍只读（它们仍保留选区 / 光标）。同一份 living spec 在 `:853` / `:855` 又写着「code 模式无装饰层」「code 模式 MUST NOT 引入 live preview 装饰层」，因此本 change 必须 MODIFIED「单内核双模式与可编辑性落地」，给这项两模式共用的纯呈现装饰写明例外。
- 既有空白口径：行首空白只认 U+0020 与 tab（`openspec/specs/editor-live-preview/spec.md:2878`）；「只含空白的行」在「列表项段落行的行首空白可见与列映射几何」的排除列表里（`:2886`）。本 change 在其上叠一个仅光标行的纯视觉标记，不改列映射、行首空白可见性或任何语法树判定。
- 既有合同「空行渲染不变量」（`openspec/specs/editor-live-preview/spec.md:1166-1193`）：trim 后为空的行仍须正常行高；本装饰 MUST NOT 改变行高 / 折行 / 几何（§2.5）。「Markdown 结构的显示与按键共用语法树判定」约束的是语法结构的呈现，本装饰不呈现 Markdown 结构、不改变结构集合，故不属于那条的「结构随光标进出出现 / 消失」；这两点均无需改既有 requirement。
- 性能：ADR 0002 §6 的 keypress-to-paint <16ms（`docs/adr/0002-technical-route.md:38`）。成本论证见 §4。

## 2. 行为合同

### 2.1 判定谓词（纯词法，唯一一处）

```text
eligible(state):
  if state.selection.ranges.length !== 1: return null    // 多选区不显示
  main = state.selection.main
  if !main.empty: return null                            // 非空选区不显示（节点 1 已按推荐确认，见 proposal 1）
  line = state.doc.lineAt(main.head)                     // 源文档逻辑行，不是软折行屏行
  if line.length === 0: return null                      // 空行不是「非空」
  if !/^[ \t]+$/.test(line.text): return null            // 只认 U+0020 与 U+0009
  return line
```

- 只读 `EditorState`，不读 `syntaxTree`、不读 `editable` / `readOnly`、`external`，不读焦点（节点 1 已按推荐确认）。因此 md 与 code 同一判据，只读会话同样显示；frontmatter、围栏代码块、引用、列表续行内只要整行是空格 / Tab 就同样显示。
- `head` 落在 `line.from`..`line.to`（含 `line.to` 与 `line.from`）都属于该行；行尾在 `line.to` 时光标仍在同一行（不是下一行的 `from`）。
- 非空选区（含同一空白行内的选择、跨行选区、cell 矩形与整行吸附选区）一律不显示（节点 1 2026-12-19 已按推荐确认 proposal 落位口径 1）。

### 2.2 标记映射与 DOM 钩子

- 每个 U+0020 → 一个 `·`（U+00B7）；每个 U+0009 → 一个 `→`（U+2192）。一个源字符一个标记：`"  "` 是 2 个 `·`，`"\t "` 是 1 个 `→` 加 1 个 `·`；一个 Tab 不按 4 列拆成多个标记，连续空格不合并成一个标记。
- 用 `Decoration.mark` 包住每个源字符（不改文档），在每个标记元素上带 `.cm-ws-mark` 与 `data-ws="space" | "tab"`，测试与基线以此为稳定钩子（`getComputedStyle(el, "::before").content` 或等价字形载体的实测）。实际元素名 / 字形绘制方式（伪元素覆盖层 vs 等价零占宽方案）是实现细节，只要满足 §2.5 的几何与无文本约束。
- 标记不成为可编辑文本：用覆盖层 / 伪元素绘制，`textContent` 仍只是源码空白；`pointer-events: none`，点击仍落到编辑器原坐标。

### 2.3 生命周期

- 触发重算的仅：`docChanged`、`selectionSet`、组合结束（若采用冻结，见 §2.6）；视图滚动 / 重绘不需要重建（装饰集合不依赖视口；本插件自己只给一行建装饰）。
- 光标从纯空白行 x 移到纯空白行 y：x 的标记清 0，y 的标记出现；移到普通行 / 空行：0；在行内左右移动不重建（缓存 `line.from` / `line.text`）。
- 行文本变化（键入、删除、粘贴）后按新行文本重算：出现非空白 → 0；删到只剩空格 / Tab → 恢复；删到空 → 0。
- 选区非空 → 0；收拢为空光标 → 恢复。切标签 / 切模式后，ViewPlugin 随新的 EditorState / Compartment 重算，不残留上一个文档的标记。
- 焦距不改变标记（节点 1 已按推荐确认：判据只看 `EditorState.selection`，不按 `view.hasFocus` 门控）。

### 2.4 两编辑面与只读会话

- `src/editor.ts` 的 md 数组与 code 数组都挂同一扩展；code 模式不再只有 `codeTokenTheme` 等装饰。由于这修订了 living spec「code 模式 MUST NOT 引入 live preview 装饰层」的字面，MODIFIED「单内核双模式与可编辑性落地」写明「两模式共用的『光标所在纯空白行的空白字符标记』纯呈现装饰除外」。
- 只读会话（vault 外 `external` 等 `editable=false`）也有 `EditorState.selection` 与可见选区 / 光标，装饰只读、不提供编辑能力；同样显示（节点 1 已按推荐确认）。`EditorState.readOnly` 不进入谓词（节点 1 已按推荐确认 md 与 code 两模式及只读会话同判）。

### 2.5 不变式

- **文档 / 历史**：装饰不写入 `EditorState.doc`，不产生事务，不改 dirty / 撤销栈 / 剪贴板 / 保存字节。文档 ↔ 磁盘逐字节不变。
- **复制**：CM 从 `EditorState` 取出选区文本；选中 3 空格行按 ⌘C 得到 3 个 U+0020，不含 `·` / `→`。
- **删除**：不改 `deleteCharBackward` / `absorbGraphemeBackspace` / `markupBackspace`；每个 Backspace 仍删一个空白字素（空格或 Tab），一次按键仍是一个删除事务；CM history 对 500ms 内相邻删除并组（既有行为，本 change 不改撤销分组——非目标）：连按 3 次后一次 ⌘Z 恢复原 3 空格，单独一次 Backspace 是一步撤销。标记数随源码空白数同步减一。
- **几何平衡**：标记覆盖层不占布局：行高、软折行屏行数、列宽、`caret` / 选区几何与无标记时逐值相同（≤0.1px）；仍是正常行高（空行渲染不变量）。不用 `display:inline-block` 增宽等手段；绝对定位 / 伪元素覆盖在 WKWebView 实测后定稿（布局影响归零是验收前提）。
- **不改变结构可见性**：不改语法树、不触发别的装饰重建；本装饰是仅光标行的纯呈现层，不是 Markdown 结构、不改变「Markdown 结构的显示与按键共用语法树判定」里的结构集合；也不是显露（reveal）装饰，不需要 reveal-gate 快照。

### 2.6 IME

- 插件不注册任何 `beforeinput` / `keydown` / composition 事件处理器，不 dispatch，不改选区与事务；仅随 CM 的 `update` 重算装饰。既有 IME 路径（`absorbGraphemeBackspace` 的 `view.compositionStarted` 提前返回等）不动。
- 组合风险与应对：组合进行中若重算会增删包含 marked text 附近的 mark span，WKWebView 可能重建 marked text 节点（REVIEW.md「输入法（IME）相关设计从合成事件出发」条）。实现优先采用最小风险口径：`update.view.compositionStarted` 为真时冻结装饰集合，只用 `decorations.map(update.changes)` 随变更映射位置，不新建 / 不删除；`compositionStarted` 由真变假的那次 update 按 §2.1 重算。若两引擎实测重算不影响组合，可省掉冻结，但合同（§2.6 的断言）不变。
  - **实现事实（2026-12-19，Chromium CDP 实测）**：提交那次 update 里 `view.compositionStarted` 仍为 true，随后它变 false 时**不再有 update**（md 有 compositionend 收口 dispatch，code 没有）。只观测 update 的冻结会把旧装饰留在 DOM 上（提交出「是」后仍有 3 个标记）。因此实现改为每次 docChanged / selectionSet 都按 `update.state` 重算：不注册任何输入 / 组合事件处理器、不 dispatch、不改选区与事务；行含组合文字时按 §2.1 退回空装饰。CDP 逐步组合 s→sh→shi→提交、取消、撤销断言在 `blank-line-whitespace-markers-dec19.spec.ts`（A8）；WKWebView 真机 IME 仍归验收场景 / Alex 排期复验。
- 合同：组合 / 提交 / 取消 / 撤销的输入事件、事务序（CDP 记录）与撤销分组同无本装饰时一致；提交出非空白 → 标记消失；取消回纯空白 → 恢复。

## 3. 实现方案（建议，细节以验收为准）

1. 新模块 `src/preview/whitespace-markers.ts`：导出 `whitespaceMarkers(): Extension`。内部一个 `ViewPlugin.fromClass(WhitespaceMarkers, { decorations: (p) => p.decorations })`；`WhitespaceMarkers.update` 按 §2.3 决定是否重算，命中 §2.1 时对 `line.text` 逐字符生成 `Decoration.mark`；否则 `Decoration.none`。用 `Decoration.set`（或 `RangeSetBuilder`）生成 RangeSet，缓存 `lastKey`（`line.from` + `line.text` + selection 状态）避免行内移动重建。
2. 接线：`src/editor.ts` 的 md 与 code 两个 `modeExtensions` 返回数组（`:2856-2899`）都加同一份 `whitespaceMarkers()`（例如紧跟 `baseTheme`）；不改 `baseExtensions`、不改 `markupKeymap`、不改 `deleteCharBackward`、不改 `codeGraphemeBackspaceGate`、不改 `src/keys.ts`。
3. 样式：在 `src/style.css` 或 `EditorView.theme` 的共用段写 `.cm-ws-mark` / `.cm-ws-mark[data-ws="tab"]` 的覆盖层伪元素：`content: "·"` / `"→"`，绝对定位居中于该字符占位盒，`color: var(--text-3)`，`pointer-events: none`，无背景 / 边框 / 过渡 / 动画。字形沿用编辑器字族与 `--editor-font-size`（md 走 `--editor-font-family`，code 走 `--editor-mono-family`，不新增字号档）。实现期需在 chromium、`webkit-realua`、WKWebView 三处确认绝对居中不改变行盒 / 折行 / caret 几何（必要时微调，但不引入占宽元素）。
4. 成本约束落到代码结构：update 不出现 `state.doc.toString()` / `iterLines` / `syntaxTree` / `visibleRanges` 循环；不调用 `requestMeasure`；不 dispatch；不装 `highlightWhitespace()`。执行 `rg 'highlightWhitespace|highlightTrailingWhitespace' src` 恒为空。
5. 清理旧措辞：`src/editor.ts:154` 附近的「code = 仅高亮」注释改为「code = 高亮 + 两模式共用的光标行空白标记（纯呈现）」；全仓 `rg` 同口径注释 / 文档（活件只改实现相关注释与 living spec delta，不改 living）。
6. 不做编辑命令 / 配置 / 工具 / 文案表改动；不动 `openspec/specs/**` 的 living spec。

## 4. 性能与成本论证（ADR 0002 §6）

- **每次 update 的工作量**：只取 `doc.lineAt(head)`（CM 的文本树定位）+ 一次该行 `line.text` 判定的 O(L)（L = 光标行字符数）；命中时生成 ≤ L 个 mark 装饰。不循环整个文档的行 / 视口，不构建 `syntaxTree`，不做 DOM / 布局读数，不调用 `requestMeasure`，不额外 dispatch。L 只含一行；同一行内移动光标不重建（`line.from` / `line.text` 缓存命中）。热路径上新增的成本因此只有「一次 `lineAt` + 该行 O(L) 判定 / 建 ≤ L 个 mark」，没有全文档 / 全视口级的额外工作进入 keypress-to-paint。
- **与 `highlightWhitespace()` 的差别**：后者在视口内对所有空白建装饰（每段空格 / 每个 tab），没有选区 / 光标行输入；它会随每次文档 / 视口变化处理视口内全部空白，且无法表达「只装饰光标行」。本实现是 `ViewPlugin` 且 decorations 只包含光标行，装饰数量 ≤ L，随光标行变化而增减。
- **最坏情形**：文档只有一整行且全是空格 / Tab 时，L 等于该行长度（如 1MB 全空格），装饰数 = L；这是「只装饰光标所在的一行」同阶的最坏情形，不做截断（proposal 落位口径 6）。正常文档（一行 ≤ 数百字符）成本可忽略。
- **测量限制（如实）**：现有 `scripts/perf/keypress-to-paint.mjs:3-6` 是 headless 注入，被测页面是无 Tauri 的降级态（编辑器存在但不持焦），按键只走「事件 → 帧调度」，不进编辑器文本写入路径；它的读数只是下界，不能证明这条编辑路径的成本。因此本 change 不把该读数当主证据，而以：① 代码结构约束（update 只碰一行、无文档级遍历）；② 1.9 的 1MB 多行 / 5 空格行结构断言（只有该行有 5 个标记，其余 0）；③ `scripts/gate.sh all` 的 perf 档回归（照抄 `GATE RESULT`，带下界声明）三条一起守。
- ADR 0002 §6 的 keypress-to-paint 16ms 是合同上限；本装饰在每次按键路径增加的量是单行 O(L) 的建装饰，不触发全文档解析 / 重排；不达标或有回归即修，不靠只调容忍线。

## 5. 验收断言矩阵与测试落点

### 5.1 断言矩阵

| # | 必须为真的断言 | 落点 / 怎么判 | 反向必红（示例） |
|---|---|---|---|
| A1 | 只有「单空光标 + 光标行非空 + 整行 `[ \t]` 一字符以上」才出现标记；空行、含 U+3000/NBSP/字母的行、多选区、非空选区 → 0；md / code 同判 | `blank-line-whitespace-markers-dec19.spec.ts`（chromium + webkit-realua） | 谓词改恒真 / 让 U+3000 亦算空白 / code 分支漏挂 → 判红 |
| A2 | 空格 → `·`、Tab → `→`，一个源字符一个标记；`"  "` 2 个 space，`"\t "` 1 tab + 1 space；字形与 `data-ws` 逐值正确 | 同上，读 `.cm-ws-mark[data-ws]` 与 computed `::before.content` | 把 Tab 也画成 `·` / 把连续空格合成一个 → 判红 |
| A3 | 生命周期：移行、键入非空白、删空、选区非空 → 0；返回 / 收拢 / 删回纯空白 → 恢复；切标签 / 切模式重算不残留 | 同上，键盘与点击双向 | 不清理旧行 / 不屏蔽选区 → 判红 |
| A4 | 装饰不改写文档、剪贴板、保存、dirty、撤销栈；复制得源码空格 | 同上 + `state.doc` / 剪贴板 / 保存字节 / undo 深度 | 把标记文本写进 state 或剪贴板 → 判红 |
| A5 | 行高、软折行数、列边界 caret / 选区几何与无标记时逐值相同（≤0.1px）；不溢出 | 同上，三主题 × 两模式读元素矩形 | 给标记加占宽 / font-size → A5 红 |
| A6 | Backspace 逐字素删（3→2→1→0）、Tab 一次删完、撤销一步一格；`⌃H` 同形；无新键位 / 命令 | 同上 + 既有删除相关断言 | 把删除步长改成一次删整行 / 拦截事件 → 判红 |
| A7 | 1MB 多行文档光标在 5 空格行 → 全文档仅 5 个标记；其它空白行 0；无 `highlightWhitespace` 引用；不读 `syntaxTree` / 不 dispatch / 不 measure | 同上（结构断言）+ `rg` + 代码审查 | 装 `highlightWhitespace()` 或遍历全文档 → 计数断言红 |
| A8 | IME：CDP 组合 / 提交 / 取消 / 撤销的事务序、结果守恒、撤销分组不变；提交后标记消失、取消恢复；不拦截 | `blank-line-whitespace-markers-dec19.spec.ts`（chromium CDP）+ 真机场景（4.1）+ 回扫既有 IME 场景 | 把组合期更新改坏（或在 composition 中丢 marked text）→ 判红 |
| A9 | 三主题标记颜色 = 当主题 `--text-3` 解析值（#a9a79b / #62615b / #6e6e6e）；无新 token / 字面色值 / `--text-2`；eink 无色相 | 视觉 spec 的计算样式 + 三主题 screenshot 基线（先给 Alex 过目） | 换为字面色或 `--text-2` → 计算样式 / 基线红 |
| A10 | 无新增文案键 / 无 D 编号 / 无新 `t()`；`copy.test.ts` 绿 | 单测 + 审查 | 若实现引入新文案而不按节点 1 指示从 D1370 起连续取号 → 检查红 |

### 5.2 反向必红与证据

- 所有新增 / 修改断言逐条在 `scripts/visual/mutation-check.sh`（构建必成功、变异前后主包哈希不同、恢复后哈希复原）下测一次：每条变异必须有「红」读数，恢复后「绿」；记录在 `.local/missions/blank-line-whitespace-markers-dec19/mutations.md`，并在 `tasks.md` 1.12 引用。
- 变异列表至少覆盖：谓词恒真 / 恒假、排除 U+3000、非空选区仍显示、Tab 画成 `·`、空格合并、code 分支漏挂、用 `highlightWhitespace()` 全文装饰、装饰写文档、改 Backspace 步长、颜色字面值、占宽元素。
- 真机：`scripts/acceptance/` 新场景（只读 `layoutProbe` 读 `.cm-ws-mark` 计数 / 类型 / 颜色 / 位置），对修订前构建必须判红（0 个标记 / 计数不符）；修复构建 PASS；证据落 `.local/acceptance/<日期>/<场景>/status.txt`。
- 视觉：先出三主题新旧截图到 `.local/reviews/blank-line-whitespace-markers-dec19/`，Alex 过目并确认 token 后才 `--update` / `--update-all`；证据与批准原话记入提交 / 节点 2。

## 6. 视觉保真（节点 1 已按推荐通过 `--text-3`；实现后三主题截图仍须 Alex 过目）

**表面**：编辑器内容区，md live preview 与 code 两模式同一表面；三主题（light / dark / eink）各自取值。无原型 / 无新增面板。

| 项 | 口径 |
|---|---|
| 字形 | 每个 U+0020 画 `·`（U+00B7，middle dot）；每个 U+0009 画 `→`（U+2192，rightwards arrow）。一个源字符恰一个 glyph；不合并连续空格、不把一个 Tab 拆成多个；不换行、不换字族、不加粗。 |
| 字号 / 字族 | 随编辑器当前 `--editor-font-size` 与所在模式字族（md `--editor-font-family`，code `--editor-mono-family`）；不另设字号阶梯、不加 `font-weight`、不改变字距；不新增排版 token。 |
| 颜色（已按推荐裁决） | 三主题统一取既有提示档 token `--text-3`：light `#a9a79b` / dark `#62615b` / eink `#6e6e6e`（`docs/specs/design-tokens-v1.md:59`）。不新增 token / 字面色值，不叠加 opacity / 滤镜；eink 无色相、以明度差承担（eink 规则 2）。若实现后三主题截图中 Alex 认为 `--text-3` 太淡，再按过目意见改选 `--text-2`。 |
| 对齐 / 占位 | 居中于该源码字符所占的列宽（Tab 占其 tab-stop 宽度整段，多个列；一个 space 占其自然宽）；垂直与正文行基线居中对齐 / 行盒中心对齐；glyph 画在绝对定位的覆盖层 / 伪元素上，**不占额外宽**，不推出后续内容、不改变行盒高度、不改变折行与 caret 几何。 |
| 状态 | 只有「显示 / 不显示」两态：判据成立显示、否则不显示（见 §2）；无 hover / focus / active / disabled 变体；无 transition / animation / 阴影 / 背景 / 边框；非空选区时不显示（§2.1 已确认口径）。 |
| 边界 / 上下文 | 与 Markdown 结构无关：frontmatter、围栏代码块、引用 / callout、列表续行内的纯空白行同一外观；行首缩进等既有空白可见规则不改；标记不替换源码、不改变选中 / 复制。 |
| 截图门禁 | 实现后先出 light / dark / eink 三主题截图（合成 fixture 含 3 空格行、`\t ` 行、光标停在空白行）→ `.local/reviews/blank-line-whitespace-markers-dec19/` → **Alex 过目确认档位后才定稿**；之后才 `--update` / `--update-all` 更新基线（tasks §5）。 |

## 7. 风险、边界与其它合同的相容性

- **不违反既有空白几何**：现行「列表项段落行的行首空白可见与列映射几何」明确把「只含空白的行」排除在其范围外（`:2886`）；本装饰不调整这些行的任何字符宽度、只叠加覆盖层，不新增第二份列映射。
- **不违反「空行渲染不变量」**：标记不占宽、不改行高，纯空白行仍与普通正文同高（§5 A5 断言）。
- **不违反「Markdown 结构…语法树判定」**：本装饰是光标驱动的纯视觉层，不渲染、隐藏或重排任何语法结构，不改变同一文档的结构集合；「结构不随光标进出出现 / 消失」的约束针对语法结构，不适用于这条非结构装饰（§2.5）。
- **不改变删除与选区语义**：Backspace 链原样（`src/editor.ts:789-805`、`:827-844`）；标记不拦截事件、不成为选区文本、不写入剪贴板。
- **WKWebView 风险**：伪元素 / 绝对定位在 WebKit 的 inline 盒上可能带来基线 / 行高差异（历史现场见 `docs/specs/design-tokens-v1.md:145-149` 的纵向稳定原则）。要求三引擎实测几何不变量（§5 A5）；若 WKWebView 下绝对定位改变行高，改用不占宽的零宽内联覆盖方案，仍不改文档。
- **IME 风险**：详见 §2.6；若组合期更新影响 marked text，采用冻结 + 映射；既有 REVIEW 条要求按真实事件顺序验证，任务 1.10 / 4.1 覆盖 CDP 与真机场景。
- **性能风险**：不引入全文档 / 视口遍历；最坏整行空白超大时 O(L) 与装饰数 L（节点 1 已按推荐确认 proposal 落位口径 6：不设截断 / 上限）。
- **Purpose 概述的旧措辞**：living spec 的 Purpose 段（`openspec/specs/editor-live-preview/spec.md:5`）仍写「code 模式 = 仅高亮」；它不属于 requirement，delta 不能改，也不是本 change 的合同文本。归档并入后如要统一概述措辞，另按文案修订处理（本 change 不在活跃期改 living spec）。
- **信息卫生**：所有 fixture / 截图 / 文档只用合成路径 `notes/x/y/a.md`、`notes/x/y/a.txt` 与合成正文，不写任何真实 vault 内容。

## 8. 节点 1 已确认的落位口径（Alex 2026-12-19 按推荐通过）

见 `proposal.md`「节点 1 已确认的落位口径」1–6（非空选区 / 两编辑面与只读 / 空白字符集 / 焦点 / 视觉 token / 极长行成本上限）；Alex 2026-12-19 节点 1 原话「其他的我没有异议，请你安排」，6 条均按推荐通过：非空选区不显示、md 与 code 且与只读无关、只认 U+0020 / U+0009、焦点不参与、`--text-3`、不截断。视觉档位仍须实现后三主题截图给 Alex 过目再定稿与更新基线（tasks §5）；实现期如确需新文案键，按节点 1 指示从 D1370 起连续取号。
