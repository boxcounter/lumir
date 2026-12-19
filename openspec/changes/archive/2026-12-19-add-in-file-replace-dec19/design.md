# Design: add-in-file-replace-dec19

本设计覆盖「在现有文件内搜索面板加入替换」的技术取向与取舍，供实现与评审使用；
行为合同以 `specs/in-file-search/spec.md` 为准。本次只写制品，不改实现。

## 1. 现状与约束（读源码核对）

- 面板与能力在 [`src/search.ts`](../../../../src/search.ts)：`LumirSearchPanel` 是单行 bar（查找输入框 +
  计数 + 上一个 / 下一个 + 大小写 + 关闭），能力底座是 `@codemirror/search` 的 `search()` 扩展；
  面板的 `SearchQuery` 已经带 `replace` 字段（`commit` / `toggleCase` 都原样透传它，只是没有 UI）。
- 匹配计数 `tallyMatches` 全文档扫描并在 1000 处截断；高亮由官方 `searchHighlighter` 按视口画；
  `findNext` / `findPrevious` 用官方语义（含环绕）。「当前匹配」的既有判据是选区恰等于一个匹配。
- 键位通过 [`src/keys.ts`](../../../../src/keys.ts) 的统一表分发：`⌘F` → `app.search-open`（global）；
  面板内的 Enter / ⇧Enter / Esc / ⌃G 是就地消费，**不进** `KEY_BINDINGS`（一个 token 一条绑定）。
- 焦点关闭走 `focusPreservingReadingPosition`；`Escape` / `⌃G` 走 `escapeRouter`（登记名 `search`）。
- IME 就地键准入在 [`src/ime-keys.ts`](../../../../src/ime-keys.ts)（`imeEnterAdmission` / `bindImeLifecycle`），
  合同是 [`docs/specs/text-input-faces.md`](../../../../docs/specs/text-input-faces.md) 的 T4；
  现有面板已经把 `ime` 实例挂在 `onKeydown` 的第一行。
- 可编辑性：`editable === false` 的会话（vault 外只读、结构性只读等）在视图层摘掉 contenteditable，
  并有 `EditorState.changeFilter` 兜底挡住程序化 dispatch 改文档（[`src/editor.ts`](../../../../src/editor.ts) 的
  `baseExtensions`）。dirty 是 `updateListener` 比较 `doc.toString()` 与 `cleanDoc` 得出的，保存链路由
  `⌘S` / 保存全部触发；没有第二条写盘路径。
- 归档的 `register-replace-widget-contracts-nov27` 是 live preview 的 `Decoration.replace` 责任登记，
  与本设计的字符串替换无关，实现不得把两者混用。

## 2. 交互形态与状态模型

### 2.1 同一个面板、两条行

扩展现有 `LumirSearchPanel`，不新建面板 / 浮层 / 路由。结构示意（非像素稿）：

```
[ 查找  ______________________ ]   0/3   ↑  ↓  Aa  ×
[ 替换  ______________________ ]   [替换]  [全部替换]
```

- 实现按节点 1 裁决 R2：**面板打开即显示替换行**（查找行 + 替换行两行常驻；折叠行备选未采纳）。
- 视觉沿用现有 editorial token 与类名族（label 大写小标签、input 下划线、按钮灰字无框、hover 反馈），
  不新增颜色。第二行与第一行同 padding / gap，整体高度自然增长；eink 下沿用既有 token（无新规则）。
  无原型，不产生「视觉保真」合同。若整体高度变化触及视觉基线，按 AGENTS.md 的人肉裁决点先给 Alex 过目再更新。
- **现有选择器不能破**：`.lumir-search-input` 是既有验收场景 892 的定位器（且 `[main-field]` 是官方
  `openSearchPanel` 找回焦点的接口，只能留在查找输入框上）。替换输入框用独立类名
  （建议 `.lumir-search-replace-input`），与查找输入框共享样式类时 MUST NOT 让 `.lumir-search-input` 同时
  命中两个 input；否则既有的 `892` / `881` 场景与 `mount()` 的 `input.select()` 都会失焦到模糊目标。
- 新加文字（「替换」「全部替换」、替换输入框的读屏名、aria-label、新命令标签与来由）全部走文案表
  （`src/copy-data.ts` + `文案-Copy.md` 中英双列，编号按实现时的当前最大号续排，不在提案里写死）。
  按钮沿用 `makeButton` 的 `mousedown` preventDefault（点击不让焦点离开输入框）。

### 2.2 状态：复用 `SearchQuery.replace`

- 查找串、大小写与替换串存在同一个 `SearchQuery` 里（`SearchQuery.replace` 已经存在）。面板的 `sync()`
  同时同步两个 input（只在值不同时写 value，避免把光标推到末尾）；替换输入框的 input 事件走同一个 `commit()`
  把 `replace` 写回 `setSearchQuery`。这样「替换串」像查找串一样随该编辑视图的 state 存活，关闭 / 重新打开
  面板不丢、不写 config、不落盘；切换标签时各视图各自持有自己的 state（与查找串同口径）。
- 不新建第二个 state field 或模块级全局串：两处真源会让「面板显示的替换串」与「实际用的替换串」漂移。
- 新命令只改变焦点：`⌘F` 仍复用 `openSearchPanel(view)`（官方会聚焦并选中主输入框）；`⌥⌘F` 打开面板后
  把焦点与选区交给替换输入框（同一 DOM 内取 `.lumir-search-replace-input`，不重建 panel）。
  面板已打开时再触发 `⌘F` / `⌥⌘F` 分别回到查找 / 替换输入框——不新开第二个 panel。

## 3. 替换算法与「当前匹配」

### 3.1 单次「替换」

- 目标永远是**面板打开时绑定的这个 `EditorView`**（`this.view`）；MUST NOT 在执行时按 `editor.view` /
  当前活跃 pane 另取目标（与现有搜索的目标绑定一致，避免焦点漂移换文档）。
- 「当前匹配」沿用 `tallyMatches` 的判据：`state.selection.main` 的 `from`/`to` 恰等于一个匹配。
  「替换」按节点 1 裁决 R3：选区是匹配就换它；否则从当前选区起按 `findNext` 同样的口径（含环绕）取第一处匹配
  并替换它。MUST NOT 出现「只选中、不改文档」的一拍。
- 一次「替换」只 `dispatch` **一个**事务；所有替换区间与替换后的选区按当前 `view.state` 当场算定
  （无异步、无跨事件缓存的 offset），避免文档被并发修改 / 撤销后的陈旧索引。
- 替换后选区移到「被替换文本末尾之后」的下一处匹配（从替换文本末尾开始找，而不是从替换起点；
  所以 `a` → `aa` 不会追着刚插入的 `a` 打转）。无下一处时选区停在替换文本末尾，计数按新文档重算。
- 替换串是字面插入：直接作为 `changes.insert` 使用，MUST NOT 走 `String.replace` 的 `$&` / `$1` 模板展开，
  MUST NOT 走 `RegExp` 替换。查询匹配仍只用现有 `SearchQuery`（`regexp` / `literal` 维持默认值，不新增开关），
  保证与计数同一套匹配集合。

### 3.2 「全部替换」

- 用 `SearchQuery.getCursor(state.doc)` 遍历**全文档**全部匹配（不受 `MATCH_COUNT_LIMIT` 的 1000 截断影响；
  截断只属于「按键即算」的显示计数）。在替换前文档上一次收集全部非重叠区间，一次性构造 `changes` 数组
  并单次 `dispatch`（一次事务、一个历史事件）。
- 新插入的替换文本不参与本轮匹配（无级联）；用「区间一次算定 + 单次 changes」天然保证，MUST NOT 用循环逐个
  dispatch 或先改文档再重扫。
- 替换串为空串时就是删除所有匹配区间（合法，不特判）；查询为空 / 无匹配 / 只读时按钮已禁用，函数入口也要早退。
- 「全部替换」之后的选区交给事务默认映射（不额外强行挪到文首 / 文末）；计数由新 state 重算：无匹配即 `0/0`；
  若替换文本含查询串，剩余匹配照常计数，两个替换按钮仍按「有匹配」启用（由用户决定是否继续，不自动循环）。

## 4. 撤销、dirty、保存与只读

### 4.1 事务与撤销

- 「全部替换」必须**一次** `view.dispatch({ changes })`，不能循环多次 dispatch；每个 changes 元素与最终选区
  都来自同一份替换前状态。单次「替换」同样各是一个事务。
- 用 `@codemirror/commands` 的 `isolateHistory.of("full")` 标注每个替换事务（仓库已有同款用法：`src/editor.ts`
  的 paste-url / 异步改名等）。理由：CodeMirror 的 history 会把同一 userEvent 的相邻事务合并成一步撤销；
  不隔离时，快速连按「替换」或刚编辑完马上「全部替换」可能被并成一个撤销事件，违反「单个撤销步」「不连带
  撤销之前的编辑」。隔离后一次 `⌘Z` 只回退这一批，重做同样整体重新施加。
- 撤销 / 重做走的是既有 history 扩展（`⌘Z`、`⇧⌘Z` 等），不新增撤销命令；`updateListener` 在撤销后同样
  触发 `updateDirty` 与 `docChangedListeners`，所以 dirty 与计数自然回到对应状态。

### 4.2 dirty / 保存链路

- 替换代码只 `dispatch` 文档事务，不 import / 调用任何 `save()`、fs 命令或后端写盘接口；MUST NOT 为了
  「马上落盘」而顺带调保存。
- `updateListener` 的既有判据 `doc.toString() !== cleanDoc` 决定 dirty：替换后变 dirty（标签出现点），
  撤销回基准时按既有行为会自动回 clean。保存仍由用户按 `⌘S` / 保存全部走既有链路落盘。
- 替换事务沿用普通 `userEvent`（如 `input.replace` / `input.replace.all`）而不是 `trustedLoad`，不绕过
  `changeFilter`；不动 `source file format`（只替换命中的源文本区间，周边字节逐字节保留，ADR 0003 §3）。

### 4.3 只读会话

- 两层防线：UI 用 `view.state.readOnly`（视图层随会话 `editable` 重配）禁用「替换」「全部替换」；
  动作者（含 Enter 就地键与任何程序化路径）在执行前再次检查 `view.state.readOnly` 并早退，MUST NOT 依赖
  「按钮点不到」这一层。既有的 `changeFilter`（`editable === false` 时拒收 `docChanged`）继续兜底，
  确保即使绕过 UI 也不可能改只读文档。
- 只读时查找、导航、计数、切换大小写仍可用；按钮保持可见但 disabled（读屏可读出），不把整个面板藏掉。

## 5. 键位、IME 与焦点

### 5.1 新命令与 token

- 新命令 `app.search-replace-open` 放 `NON_TAB_GLOBAL_COMMAND_IDS`（`scopeOfCommand` 由此派生为 `global`），
  同步进 `COMMAND_IDS` / `GLOBAL_COMMAND_IDS`、`KEY_BINDINGS`、`COMMAND_META` 与文案表；默认绑定
  `{ key: "Cmd-Alt-KeyF", command: "app.search-replace-open", scope: "global", docKey: <新 D 编号> }`。
- **token 必须是 `Cmd-Alt-KeyF`**：`keyToken` 对含 Alt 的组合按 `event.code` 判定（macOS 的 Option 层会
  把 `event.key` 变成别的字符），写 `Cmd-Alt-f` 永不命中；这与表内既有 `Alt-KeyF` 等条目同款。
- 冲突核对（按表内 `doc` 惯例，实现时逐条核完并写进来由）：(a) 表内 `Cmd-Alt-KeyF` 无占用；`Alt-KeyF` 是
  不同 token（`editor.extend-word-forward`），不互相抢占；(b) 原生菜单 accelerator 集合（Muda 预置 + 本仓
  `src-tauri/src/lib.rs` 的自建菜单项）需核对不含 `⌥⌘F`；(c) macOS 系统预置按既有条目的口径核对。
  `⌘F`（`app.search-open`）不变。
- `doc` 的正文按既有惯例写清：macOS 的 Find and Replace 惯例；Emacs 的 `M-%` / `C-M-%` 在 macOS 上
  落在 Option 字符层（且含 Alt 的键被 `code` 判定、⌥F 已归扩选），故取 `⌥⌘F`。中英双列在 `文案-Copy.md`，
  不让 `keys.ts` 出现字面量文案（`docKey` 同族）。
- 不进 `KEYLESS_COMMAND_IDS`（它有默认绑定）；若 Alex 选「不设默认键位」备选则反过来进该清单。
- 命令实现：`src/main.ts` 的 `commands` 映射新增一条，调用 `src/search.ts` 导出的替换入口（例如
  `openReplace(editor.view)`），与 `app.search-open` 共用同一个 `openSearch` / 面板。

### 5.2 面板就地键与 IME

- 沿用现有 `onKeydown` 的顺序：**先** `this.ime.blocks(event)`（组合期 / 确认拍归输入法，不 `preventDefault`），
  再 `escapeRouter.handle(event)`（Esc / ⌃G 的同一份准入与关闭），再 `keyToken(event)`；只有事件目标是两个
  输入框之一时才处理 Enter / ⇧Enter：
  - 查找输入框：`Enter` = `findNext`、`Shift-Enter` = `findPrevious`（现状不变）；
  - 替换输入框：`Enter` = 单次「替换」、`Shift-Enter` = `findPrevious`（与查找同向导航）；
  - 按钮聚焦：不拦，走原生激活（`click`）。
- `LumirSearchPanel` 只建**一个** `imeEnterAdmission`（`this.ime`），`bindImeLifecycle` 对两个输入框都绑（或
  绑到冒泡的 panel 根）；MUST NOT 给替换输入框另建一份 `isComposing` 判断 / 第二个确认窗。组合期与
  `compositionend` 后 250ms 确认窗内的无修饰 Enter：不替换、不导航、不关闭、不 `preventDefault`。
- 替换输入框是新的原生输入面：在 `tests/unit/text-input-faces.test.ts` 的 `REGISTRY` 登记（`ime: enter-admission`、
  `select-all` 走 `selectAllAt`），并在 `docs/specs/text-input-faces.md` 的输入面清单补一行；`⌘A` 由统一键位层
  按 `SELECTABLE_INPUT_TYPES` 自动接管（`text` 类型），面板 MUST NOT 自己写 `.select()` 副本。
- `Tab`：`search` 属非列表类模态面板，既有合同要求 Tab 在面板内循环——实现时核对它的 Tab 循环把手动收集的
  可聚焦控件包含新 input 与两个按钮，并补测（含 `⇧Tab` 反向）。不得让焦点漏到正文。
- 焦点：执行替换后不关闭面板、不夺走当前控件的焦点；`openSearchPanel` 的 `[main-field]` 只标在查找输入框
  上，替换入口自己聚焦替换框。`⌘A` / 选区由各输入框原生自己持有（不要用编辑器选区替代 input 选区）。

## 6. 计数、高亮与边界

- 计数：`tallyMatches` 的算法、1000 上限与 `current/total` 显示口径不改；区别只是文档变更后由 state 重算
  自动走到新计数。若实现把「全部替换」的匹配数拿来当显示数，必须另起名字且不能用 1000 截断——显示计数沿用现有
  `tallyLabel`。
- 高亮：官方 searchHighlighter 随 state 变化重建，仍只画视口内。替换 / 撤销 / 重做后无需手动改装饰。
- 「匹配」的语义是源文档字面：live preview 的 `replace` widget 盖住源码时，搜索匹配 / 替换仍可能落在隐藏的
  源文本上（既有搜索的 known boundary，见 `src/search.ts` 文件头）；本 change 不改变这一点，也不实现渲染文本
  到源码的映射。若替换后导致某处不再被匹配 / 计数改变，按新文档自然是预期结果。
- 大文档：查找按键仍只算到 1000 就停；「全部替换」是用户显式的一次性 O(n) 扫描 + 单事务（与现有单次查找的
  全文档计数同量级），不为它做分批或进度 UI；不得把计数上限挪成替换范围上限。
- 冲突 / 外部重载 / 切标签：替换是同步基于 `this.view.state` 的一步操作，不跨 await；面板持的 `this.view`
  不随活跃 pane 漂移（见 3.1）。如果面板所指的文档状态被切换标签、重载改变，下一次动作读的是当时的 state。

## 7. 被否决的备选

- 另起一个替换面板 / modal：与查找状态双份，违背「同一个 ⌘F 面板」的既有交互与单一真源。
- 复用官方默认搜索 panel 的按钮布局：现有 panel 是自制的单行 bar（计数为自研），官方 UI 不呈现本项目
  的计数 / 键盘口径；能力可以复用官方 SearchQuery / 匹配器，但界面与替换事务须按本合同写。
- Emacs query-replace 逐确认 / 正则替换：Alex 已否决（范围与手感）。
- 逐个 dispatch 的 replaceAll：会变成多步撤销、多次重算，且中途可见；禁止。
- 把「全部替换」范围改成选区或视口：与现有全文档计数口径冲突，且选区会随点击丢失（否决）。

## 8. 验证与证据（实现期）

- 单测：替换集合（字面 `$1$&`、空替换串、大小写、无级联、>1000 匹配）、单次 / 全部替换后的选区与计数、
  `SearchQuery.replace` 状态同步、只读时早退；`text-input-faces` 的 REGISTRY 静态对账（新 input 没登记会红）。
- 验收阶段：新增替换真机场景（见 tasks「新增/更新验收场景」）；更新 892（IME 三种确认序 + 普通 Enter，替换框
  各自一跑）与 881（替换框 ⌘A 整串替换）的覆盖，不改它们对查找框的既有断言；跑 `node scripts/acceptance/run.mjs`
  取 `.local/acceptance/.../status.txt` 为 native PASS。
- 每个新断言做反向必红实测并落证据（`docs/process/openspec-workflow.md`「新断言的反向必红」）。
- 命中面的视觉基线若变化：先给 Alex 过目再 `scripts/visual/run.sh --update`（AGENTS.md 人肉裁决点）。
- `scripts/gate.sh quick` / `visual`、`node scripts/gen-lumir-skill.mjs --check`、
  `node scripts/acceptance/coverage.mjs --check`、`npx @fission-ai/openspec@1.12.0 validate --all --strict`、
  `bash scripts/docs-check.sh` 为收口读数。提案阶段只跑后两者。