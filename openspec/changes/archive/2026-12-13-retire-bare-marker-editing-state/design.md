# Design: retire-bare-marker-editing-state

上位依据：[ADR 0012](../../../../docs/adr/0012-editing-reveal-only.md)（Alex 2026-12-13「我批准。」）。本文只写落地口径；「为什么不预演」见 ADR，不复述。

## 1. 现状：唯一的预演点与它的消费者

裸 marker 编辑态由一份文本形态判定 `bareListMarkerLine`（`src/preview/lists.ts`）驱动，它的消费者（2026-12-13，tip `8a60710d` 读码）：

| 消费者 | 位置 | 本 change 的处置 |
|---|---|---|
| 渲染：编辑态补画 marker、隐藏 `1. ` 与行首缩进、`cm-lp-bare` 行类与悬挂 | `listLineRender` 的裸行分支、`ListLayout.build()` 的 `render.bare` 分支 | 删除 |
| 多行候选块整块降级 | `bareMarkerBlockDegraded`、`markerLineText` | 删除（非结构行一律字面显示，B4 成为通则，不再需要判定） |
| 水平原子步 | `listHiddenRangeAt`（读 `listLineRender.hidden`） | 不改代码；裸行不再有 hidden，自然消失 |
| 输入法内容起点闸门（L6） | `listContentStartAt`（读 `listLineRender.hidden.to`） | 不改代码；同上 |
| Enter 两态分派 | `enterBareMarkerLine`（`src/enter-indent.ts`），在上游续行之前 | 删除 |
| 内容起点 Backspace | `backspaceBareMarkerLine`，`src/editor.ts` markupKeymap 的 `Backspace` 条 | 删除该函数与键位条目 |
| 渲染诊断 | `readTarget` 的 `kind: "bare"` | 删去该取值 |

保留、且只作「树已认定结构内部的辅助」（ADR 0012 第 2 条允许）的文本级 marker 识别 `markerTextAt`：

- `src/list-marker-reindent.ts`（L9）：读**树已认定的有序项**行上的字面编号；
- `setextCandidateShield` 与 `listContentStartAt` 的 setext 分支：先由树判定 `SetextHeading2`，再取 `- ` 的文本区间；
- `targetExpectsList`（compositionend 恢复链）：只用来判断「旧树是否可能过期、要不要等对照解析」，不会在树不认时补画结构（`treeForSource` 只在对照树也判 list 时才保留 marker）。

`markerTextAt` 的注释与 `BARE_MARKER_RE` 的名字随之改写，去掉「裸候选」语义。

复现读数（沿用 change 起草时的单测 `tests/unit/bare-marker-true-continuation-dec13.test.ts`）：3,182 行样本里，c ≥ 1 的项内段落行 578 行中 482 行渲染与按键分叉；c = 0、列表项外与真列表首行零分叉——那是因为两边都按裸候选处理，正是本 change 要撤销的预演。

## 2. 撤销后的单一判定

一行「是不是列表项首行、属于哪个容器」只问 `listLineInfo`（语法树）。`listLineRender` 去掉 `editing` 对裸行的意义后，`editing` 只剩一个用途：真列表无空格空项的活动呈现（显露，ADR 0012 第 5 条保留）。Enter / Backspace 的分派链变为：

- **Enter**（`enterWithAutoIndent`，md）：只读守卫 → grid 表格 → 上游续行（`continueMarkupWithReindent`，树驱动）→ 自动缩进开关 → `enterMarkdownNewline`（段落 / 代码块回落）。删掉的只是裸行一环。
- **Backspace**（md）：上游 `deleteMarkupBackward`（树驱动，只在容器标记之后接管）→ 应用的字素步长删除（M860「折叠光标的字素步长前删」）/ 原生路径。删掉的只是裸行一环。

## 3. 非结构行上的 Enter / Backspace（ADR 0012 Consequences 第 2 条要求逐条定义）

**非结构行**：行首（容器前缀与行首空白之后）是列表 marker 形文本（`\d{1,9}[.)]` 或 `-` / `+` / `*` 后接空格 / tab，或行尾的 `1.` / `1)`），而语法树把该行判为某个段落的一行（列表项外的段落、列表项里的段落、引用里的段落）。setext 下线 `para\n- ` 不在此类（树判为 `SetextHeading2`，见 §3.4）。

### 3.1 规则

- **F1（形态无关）**：非结构行上的 Enter 与 Backspace，结果 SHALL 等于把该行的 marker 形文本换成同长普通字母（`2.` → `ab`）后、在同一位置按同一键的结果（换回字母后再逐字节对应）。marker 形文本 MUST NOT 让按键走另一条分派。唯一的已知例外见 §3.3。
- **F2（结果）**，由 F1 与现有分派链推出：
  - Enter：列表项外的段落按 `enterMarkdownNewline` 平换行（新行不带缩进、光标右侧空白并入删除区间、光标左侧空白保留）；列表项里的段落与引用里的段落由上游续行命令续写容器前缀（列表项续写项内容列缩进、引用续写 `> `），并删去光标左侧的行尾空白——与该容器里任何一行普通文字按 Enter 相同。
  - Backspace：光标紧跟容器标记（引用 `> `、项内缩进）时按上游 `deleteMarkupBackward` 删一级标记；其余位置删光标前一个字素。marker 形文本里的空格、`.`、数字都是普通字符，一次删一个。
- **F3（不补字节）**：MUST NOT 为了让结构成立而插入用户没敲的字节（如段落下敲 `1. ` 时自动插空行），也 MUST NOT 按 marker 形态猜测「用户想退出列表」而一次删掉 marker（ADR 0012 第 8 条与 [ADR 0009](../../../../docs/adr/0009-selection-shape-principle.md) 第 8 条）。

### 3.2 逐形态期望终态（`|` 为光标；实测：关掉裸行分派后跑生产 `enterWithAutoIndent` 与「`deleteMarkupBackward` → 单字符删除」，2026-12-13）

| 本行（父行） | 今天 Enter | 改后 Enter | 今天 Backspace | 改后 Backspace | 同位置普通字母（对照，改后） |
|---|---|---|---|---|---|
| `1. \|`（`para`） | `para\n\|`（退出） | `para\n1. \n\|` | `para\n\|`（删 marker） | `para\n1.\|` | `ab \|` → `ab \n\|`；BS `ab\|` |
| `2. x\|`（`para`） | `2. x\n3. \|`（续号） | `2. x\n\|` | `2. \|` | `2. \|` | 同形 |
| `2. \|x`（`para`） | `2. \n3. \|x`（续号） | `2. \n\|x` | `para\n\|x`（删 marker） | `2.\|x` | 同形 |
| `+ \|`（`para`） | `para\n\|`（退出） | `+ \n\|` | `para\n\|` | `+\|` | 同形 |
| `  1. \|`（`para`） | `para\n\|`（连缩进删） | `  1. \n\|` | `para\n  \|` | `  1.\|` | 同形 |
| `  1. \|`（`- a`，c = W 空项） | `- a\n\|`（连缩进删） | `- a\n  1.\n  \|` | `- a\n  \|` | `- a\n  1.\|` | `  ab \|` → `- a\n  ab\n  \|`；BS `  ab\|` |
| `  2. x\|`（`- a`） | `  2. x\n  3. \|`（续号） | `- a\n  2. x\n  \|` | `  2. \|` | `  2. \|` | 同形 |
| `  2. \|x`（`- a`） | `  2. \n  3. \|x` | `- a\n  2.\n  \|x` | `- a\n  \|x` | `  2.\|x` | 同形 |
| `  2. \|`（`- a\n  b` 之后） | `- a\n  b\n\|` | `  2.\n  \|` | `  \|` | `  2.\|` | 同形 |
| `  1. \|`（`- [ ] a`） | `- [ ] a\n\|` | `- [ ] a\n  1. \n\|` | `  \|` | `  1.\|` | 同形（任务项段落上游不续写） |
| `> 1. \|`（`> para`） | `> para\n> \|` | `> 1.\n> \|` | `> \|` | `> 1.\|` | 同形 |
| `>   1. \|`（`> - a`） | `> - a\n> \|` | `>   1.\n>   \|` | `>   \|` | `>   1.\|` | 同形 |
| ` 2. x\|`（`- a`，0 < c < W） | ` 2. x\n 3. \|` | `- a\n 2. x\n  \|` | ` 2. \|` | ` 2. \|` | **不同形**：` ab x\|` → `- a\n ab x\n\|`（§3.3） |
| `2. x\|`（`- a`，c = 0 lazy） | `2. x\n3. \|` | `- a\n2. x\n  \|` | `2. \|` | `2. \|` | **不同形**：`ab x\|` → `- a\nab x\n\|`（§3.3） |

「今天」列用当前生产命令实测（含裸行分派）；「改后」列关掉裸行分派后跑同一条生产链。Backspace 列的光标与 Enter 列相同。

ADR 0012 Consequences 初稿把两种结果称为「不合格」（已随本 change 勘误）：空项 `- a\n  1. ` 上 Enter 写出 `- a\n  1.\n  `、`- a\n  2. x` 在 `x` 前 Backspace 得到 `- a\n  2.x`。本设计把它们定为期望终态，依据：

- 这一行在改后按字面显示（`1. ` / `2. ` 原样可见），按键结果与看到的一致：Backspace 删掉的是光标前那个看得见的空格；Enter 换出一行新行。
- 同位置的普通字母得到逐字节同形的结果（上表最后一列）。删光标左侧的行尾空白是上游续行命令对列表 / 引用里**每一行**的既有行为（`- a\n  ab ` → `- a\n  ab\n  `）；新行只有项内容列缩进、在键入首字前是纯空白行，同样是项内每一行 Enter 的既有行为（`- a\n  b` → `- a\n  b\n  `，lists.md 已知边界第 3 条已登记）。
- 若要「不吞分隔空格」或「Backspace 一次删 marker」，只有两条路：给 marker 形文本单开分派（ADR 0012 第 2 条禁止的第二份判定），或改上游续行在所有容器行上的行尾空白处理（影响面是全部列表 / 引用正文，且会让行尾两空格的硬换行越过 Enter 保留下来）。这是裁决点 1（proposal），Alex 2026-12-13 采纳选项 P：上表「改后」列即期望终态。

### 3.3 已知例外：上游的「是否缩进不足」启发式

上游 `insertNewlineContinueMarkupCommand`（`@codemirror/lang-markdown` 6.5.2，`dist/index.cjs` 第 267 行）判断续行是否缩进不足时，用 `/^[\s\d.)\-+*>]*/` 量行首长度——把 marker 形字符也算作前缀。于是列表项里 0 ≤ c < W 的非结构行（`- a\n 2. x`、lazy 的 `- a\n2. x`；W 按上游口径，任务项含 `[ ] `，即 6；引用内 `> - a\n> 2. x` 同理）按 Enter 得到带项内容列前缀的新行（引用内是 `>   `），而同位置的普通字母得到无前缀的新行。两种新行都留在同一项的段落里（结构相同），差别只在新行的行首前缀。实现期守门单测 F1 实测：这一格在 3,468 行（其中非结构行 962）分布里覆盖顶层、任务项与引用三种形态。

处置（编排方 2026-12-13 代裁）：沿用上游，不修；登记 `docs/specs/lists.md` 已知边界；F1 的属性测试对这一格只断言「新行属于同一列表项段落」。理由：分派类别与结构判定都来自语法树，差异只是上游命令写出的新行缩进；修它要在 Lumir 侧复写上游续行的上下文计算或对掩码文档重跑上游命令，代价与风险大于收益。F1 的属性测试对这一格只断言「新行属于同一列表项段落」，在 lists.md 已知边界登记。

### 3.4 不变的相邻形态

- 真列表（含空行后 / 文档首部的 `1. `、`- a\n  1. x` 这类以 1 起号打断段落的嵌套列表）：渲染与 Enter / Backspace 全部不变（M399 空项退出、L9、L10）。
- 真列表无空格空项的活动呈现（`1.` 在文档首部，光标在该行时显示原文）：保留，它是显露。
- setext 下线 `para\n- `：树判为 `SetextHeading2`，不是非结构行；Lumir 今天不按标题渲染 setext（ADR 0012 登记），`- ` 的源码隔离 widget（`list-setext-shield`，字面文本、只为挡住 WebKit 组合期删除）与 L6 对它的接管保留不变。它显示的就是 `- ` 原文，不画任何结构。

## 4. 转换时刻（ADR 0012 取舍 2）

非结构行在键入首字后变成真列表（`para\n1. ` + `x` → 树判 `OrderedList`），删回空项时变回段落。改后显示随树走，转换发生在树变化的那一拍：

- **普通键入**：敲下 `x` 的同一次 update 重建装饰，`1. ` 换成 marker widget、正文落到项正文列；删掉 `x` 时同一拍换回字面 `1. `。
- **输入法组合**：`ListLayout.update()` 在 `view.compositionStarted` 为真时整体跳过 `build()`（`src/preview/lists.ts` 第 1159 行），组合结束后由 compositionend 恢复链按当前树重建（L6「组合期装饰稳定」）。因此 `para\n1. ` 上用拼音敲「苹果」，组合期间该行保持字面 `1. p…`，**提交候选时**才变成列表。这是由代码路径推出的结论（推断）；同一机制在 chromium 下已有 CDP 真引擎用例佐证：段落后 `- ` 在组合 `s` 期间 marker 数恒 0、提交「是」后为 1（`tests/visual/scenes/editing-oracle.spec.ts`「IME 组合期间冻结列表装饰，提交后再刷新」，现行门禁内）。本 change 对新形态补 chromium CDP 用例，并按 REVIEW.md「输入法（IME）相关设计从合成事件出发」条在真机 + 系统拼音上跑一次带 `editorWitness` 事务序记录的探针，把真实顺序写回本节，标明哪些是记录到的。
- **真机记录（2026-12-13，Alex，系统拼音，999r）**：段落后 `1. ` 上组合期间该行保持原文 `1. ping'guo`、marker 0；提交「苹果」的同一次更新后成为列表项；一次撤销回到原文 `1. `。以上为记录到的事实（layoutProbe `marker_count` / `composing_now` + editorWitness 事务序），与上文推断一致。
- 组合中途取消（Esc）回到 `1. `：没有发生过结构变化，无需恢复。
- 组合起点前再按 Backspace（marked text 已空）：该位置不是列表内容起点，走原生 / 普通文本路径，删的是 `1. ` 里那个看得见的空格（与 §3 的 Backspace 一致）。
- 实现期读数（2026-12-13）：chromium CDP 真引擎组合在 `para\n1. `、`para\n+ `、`- a\n  1. ` 上组合 `s` 期间目标行 marker 数恒 0、`Input.insertText` 提交「是」后为 1、一次撤销回 0（`tests/visual/scenes/list-semantics-dec05.spec.ts`，PASS）。验收套件的合成序列驱动 `imeDrive` 在同形上 INVALID：插入首字后语法树从段落变成列表，CM 重绘该行，驱动手里的合成文本节点被换掉（合成事件不受 CM 的组合期 DOM 保护，不是产品判据）；因此 WKWebView 侧只能靠真机系统拼音人工探针（tasks 4.1）确认。

### 4.1 实现期发现：WebKit 吞掉组合前的 marker 形文本（2026-12-13）

- **现场**：真机 999r P2（Alex，系统拼音）——`- a` 下的 `  1. ` 行尾组合 pingguo 后逐个退格删空，只按了一次退格删最后的 p，`1. ` 一起没了（`  1. ` → `  `）。witness 事务序：`beforeinput deleteCompositionText` → 回读 tx 删 p → `input` → 回读 tx 删 `[16,19]`（`1. `）→ `compositionend` → 尾随 `keydown Backspace keyCode 229`（无文档变更）。两条删除都是组合期内 CM 的 DOM 回读（`input.type.compose`），不是任何按键命令。
- **对照**（999t，同一构建）：`- a` 下的 `  ab ` 删空后逐字节不变；`  1. ` 被吞。WebKit 只吞 marker 形可编辑文本。撤销编辑态之前这类行光标驻留时 `1. ` 是不可编辑的 marker widget，吞不到——本 change 暴露的回归，并入修复（编排方 2026-12-13 定 B：状态层修，不动渲染）。
- **修法**：`src/composition-prefix-guard.ts`，compositionstart 记组合起点；组合期（到 compositionend 之后同一任务）任何把删除延伸到起点之前的纯删除，由 transaction filter 收窄到起点之后；带插入的变更不改写；`compositionStarted` 为假时兜底清空起点。chromium 探针证实 CM 的回读脏标记会把 DOM 重绘回 state（state 行与 DOM 行逐字相同），无需额外恢复事务。
- **已知边界（未验证，评审 r1 P3-4 登记）**：
  - 输入法**重转换**（如日文「再変換」）若把「删除组合前文字」与「插入 marked text」拆成两次回读，删除那次会被收窄，文字会重复（推断，未在真机或 chromium 复现）。同一 change 里既删到起点之前又带插入时不改写（`mixed`），只覆盖了合在一次回读里的情形。
  - WebKit 原生下 CM `findDiff` 的删除位置归因（`lastKey` 为 229 时 preferredPos 取 `sel.from`）未验证：chromium CDP 下六种「起点前文字与组合文字重叠」形态守卫开 / 关逐项相同（评审 r1 探针），WebKit 原生只验了 999t 的两种形态。
  - 改写只保留 changes、主选区、effects、`scrollIntoView`、`userEvent`（前提写在 `clampCompositionPrefix` 注释里）。
- **证伪**：单元 `tests/unit/composition-prefix-guard.test.ts`（14 种行形态 × 3 种组合文本 × 被吞 1..行内可编辑字符数 × 一条 / 两条回读，按真机事务序重放）；chromium + WebKit `tests/visual/scenes/composition-prefix-guard.spec.ts`（8 种形态 × 真回读 + 之后普通键入）。反向必红：让 `clampCompositionPrefix` 恒不改写（`mutation-check.sh` 主包 DUjEy84V → BZaw8PJO → DUjEy84V）⇒ 单元 3 条红、chromium 8/8 红。原生终判：修复后请 Alex 重跑 999t。

## 5. 守门测试（ADR 0012 第 7 条）

两层，期望值都由只读 `@lezer/markdown`（+ GFM）语法树的独立模型算出，不 import 生产判定。

### 5.1 单元层（列表与按键，`tests/unit/`）

沿用起草期的复现单测与分布并扩到 ADR 的列表维度：本行 marker 各形态（`-` / `+` / `*` / `1.` / `2.` / `1)` / `9)` / `10.` / 行尾 `1.`）× 前一行（文档首部 / 空行 / 段落 / 列表项首行 / 项内真续行 / 引用段落 / 引用内列表）× 行首空白列数 0..W+1 × 空项 / 带正文 × 有无引用前缀 × 选区（该行每个字符边界，以及不在该行）。断言：

- **G1 显示不越过树**：`listLineRender` 返回的 marker（项首行判定）只出现在模型判为 `ListItem` 首行的行；`hidden` 区间落在该项的「行首缩进 + `ListMark` + 任务框 + 尾随空白」或引用续行的容器前缀内。
- **G2 结构与光标无关**：同一行在全部选区下的 `info`（item / first）相同；随选区变化的只有「真列表无空格空项的活动呈现」这一项显露。
- **F1-D（F1 对照的区分度，原 I1）**：真列表项首行上行尾 Enter 与字母对照必不同、非结构行必相同；撤销前它叫 I1「渲染与命令同判」，撤销后裸行分派不复存在，实际检验的是 F1 的区分度。
- **G3 按键同判**：`listContentStartAt` 与 `listHiddenRangeAt` 只在 G1 允许的区间命中；非结构行上 Enter / Backspace 满足 F1（与字母对照逐字节同形；§3.3 的格只断言新行仍在同一项段落）。
- 反向必红：把裸 marker 编辑态装回去（恢复 `listLineRender` 的裸行分支与两个裸行命令），G1、G2、G3 MUST 各自变红。

### 5.2 Chromium 层（全部构造，`tests/visual/scenes/reveal-only-guard.spec.ts`）

Node 层不能 import `src/preview/livePreview.ts`（参数属性，见 `src/enter-indent.ts` 文件头），标题 / 强调 / 链接 / 表格 / wikilink / 公式的装饰只能在真 EditorView 上读。输入分布取 ADR 0012 第 7 条：列表各形态 × 前一行；`**` / `*` / `~~` / `` ` `` 闭合与未闭合；`#` 后有无空格；围栏闭合与未闭合；表格有无分隔行；`[a](b)` / `[a](` / `[a]`；`[[a` / `[[a]]`；`$a` / `$a$`；每个文档对目标行的每个字符边界与「不在该行」各放一次光标。读法：

- 从 `.cm-content` 的 `cmTile.root.view` 取 view（既有场景同口径），逐个 `.cm-line` 用 `view.posAtDOM` 把每个可见可编辑文本字符映射回源码位置，得到「被隐藏的源码字符」；同时记每行的结构行类（`cm-lp-list-line`、标题、引用、代码块、表格包装）、列表 marker widget 数与加粗字形。（实现期改为读 DOM，没有遍历 `EditorView.decorations` facet：DOM 读法同时覆盖 replace 装饰与 widget，且不依赖装饰集的内部结构。）
- **断言一**：每个结构行类与每个 marker / 表格 / 分隔线 widget 都能在模型树里指名对应节点（`ListItem` 首行、`ATXHeading`、`Blockquote`、`FencedCode` / `CodeBlock`、`Table`、`HorizontalRule`）或树外识别区间（wikilink、公式、callout、frontmatter 的生产识别函数输出由场景另读，不在模型里重写）；每个隐藏区间落在对应节点的语法字符内（`ListMark` 段、`HeaderMark`、`EmphasisMark`、`CodeMark`、`LinkMark` / `URL`、`QuoteMark`）。
- **断言二**：同一文档在不同选区下的「结构行类 + 结构 widget」集合相同；随选区变化的只有 `docs/specs/replace-widget-contracts.md` 登记为显露的项（源码显露 / 并显）。
- 断言三（按键同判）：全分布由 5.1 承担；本层另有「守门 F1（真键盘）」一格——7 种非结构行（已知边界 8 之外）× 行尾 / 内容起点 × Enter / Backspace，走真 keymap 分派链，与字母对照逐字节相同。单元层的 Backspace 链是手工拼的上游命令，keymap 里若重新加回按 marker 分派的条目，只有这一格拦得住（反向必红见 tasks 3.5）。
- 反向必红走 `scripts/visual/mutation-check.sh`：恢复裸 marker 编辑态 ⇒ 断言一、二红；另造一处「未闭合 `**` 也加粗」的变异 ⇒ 断言一红。

守门两层进 `scripts/gate.sh quick`（单元）与 visual 档（chromium），不另开开关。

## 6. 合同与测试的清扫面

- `docs/specs/lists.md`：删「裸 marker 行条款」B1–B4 与其证伪方式；「真空列表无空格空项的活动呈现」一段移到新节（显露）；L5 / L6 / L7 / L8 / L10 中裸行句子删去；新增「非结构行」一节写 F1–F3 与 §3.3 的已知边界；文件头状态行补本 change。
- `docs/specs/editor-caret.md` C6 的「裸 marker 行的编辑态标记」与纯判定表的「裸行编辑态门控」；`docs/specs/replace-widget-contracts.md` 删 `list-marker-bare` 行，`list-marker-first` 的「唯一例外」指针改到新节；`tests/unit/replace-widget-registry.test.ts` 同步。
- living spec `editor-live-preview`：见本 change 的 spec 增量（REMOVED 两条、ADDED 两条、MODIFIED 六条）。
- 代码注释：`src/enter-indent.ts` 文件头第 0 条与尾部 M461 一节、`src/keys.ts` 第 98 行、`src/editor.ts` 第 984 行与 2638 行、`src/preview/lists.ts` 的裸行注释。
- 测试改写（它们钉的正是被推翻的行为）：`tests/unit/bare-marker-block.test.ts`、`list-marker-separator-dec05.test.ts`、`ordered-list-auto-mode.test.ts`、`list-content-start.test.ts`、`list-lazy-continuation.test.ts`、`list-marker-width.test.ts`、`editing-oracle-model.ts` / `editing-oracle.test.ts` 的裸行模型；`tests/visual/scenes/list-semantics-dec05.spec.ts`、`lists.spec.ts`（M461 用例）、`editing-oracle.spec.ts`（裸 marker Backspace 与 IME 裸 marker 格）、`markdown-editing-stability.spec.ts`（裸 marker 行盒格）、`quote-list-geometry.spec.ts`（容器内裸候选格）。原则：断言改成「按字面显示 + F1 按键」，不删覆盖面。
- 真机场景：`153-ordered-list-auto-mode` 改写为改后语义；回扫 `100`、`120`、`120w`、`153`、`255`、`260`、`271`、`272`、`894`、`895`。
