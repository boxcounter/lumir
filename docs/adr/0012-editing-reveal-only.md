# ADR 0012: 编辑层只显露、不预演——屏幕上的结构与按键判定都以解析树为准

- 状态: accepted
- 日期: 2026-12-13
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 修订: 2026-12-13（accepted 后勘误：Consequences「非结构行上的按键」一条原称撤掉裸行分派后的上游结果「不合格」、要求逐条重新定义；按后续 change `retire-bare-marker-editing-state` 的裁决点 1（Alex 采纳选项 P）更正为「与同位置普通字母逐字节相同，是上游续行对所有列表 / 引用正文的既有行为，定为期望终态」；「先看这里」末句同步。Decision 各条不变）；2026-12-14（accepted 后勘误：第 6 条表第 1 行原称 What Changes 第 4 条的 `insertOrderedList` 输入入口拦截「保留」，核对源码该拦截已随 `6a510a78`（2026-10-28）移除，改为如实表述；依据 Alex 2026-12-14 对编辑区总体盘点报告的采纳及其第六节 6.4 表第 5 条。Decision 各条不变）

## 先看这里：改了什么，你会看到什么不同

Lumir 的 md 模式是实时预览：`**`、`#`、列表编号这类 Markdown 记号平时被渲染掉，光标碰到时露出源码。本 ADR 定一条上位规则：屏幕上显示成什么结构，必须是解析器已经认出的结构。光标碰到时只能把已有的源码露出来，不能把解析器还没认的结构提前画出来。Enter、Backspace、自动编号、续行这些按键命令，也看同一棵语法树来判断「这一行是不是列表」。

今天违反这条规则的地方是「裸 marker 行编辑态」：段落下面紧接着敲 `1. `，按 CommonMark 这一行仍是上一段的普通文字（空列表项不能打断段落），但光标停在这行时 Lumir 先把它画成列表，Enter 也按列表处理。改后你会看到三处不同：

- 段落下敲 `1. `：这行保持普通文字，敲下第一个字（如 `1. 苹`）的那一刻才变成列表。
- 段落下敲 `2. x`（不是从 1 起号）：始终是普通文字，Enter 也不再续出 `3. `。要列表就先空一行，或从 `1.` 起号。
- bullet 项下敲 `  1. `：同上，敲出首字才变成嵌套有序列表。今天这一行画面是原文、Enter 却按列表退出，这个对不上的缺陷随之消失。

光标进出这些行时，它们的样子不再变化。标题、强调、围栏、表格、引用、链接今天已经按语法树显示，看不到变化；本 ADR 把它写成原则，以后新增的渲染与按键行为不得破例。代价是键入时有一次「转换时刻」，以及不再是列表的那些行上 Enter / Backspace 改按普通文字处理，见 Consequences。

## 裁决记录

- 2026-12-13 Alex 确认方向「编辑层只显露、不预演」，本文是该方向的成文稿。
- 2026-12-13 Alex 评审本文后原话：「我批准。」状态由 proposed 改为 accepted。
- 2026-12-13 Alex 评审后续 change `retire-bare-marker-editing-state` 的提案原话：「那我对提案没有异议，通过，采纳选项 P。」据此勘误 Consequences「非结构行上的按键」一条（见头部「修订」）。
- 2026-12-14 Alex 采纳编辑区总体盘点报告（含第六节 6.4 表第 5 条：本文第 6 条表第 1 行「保留」一句与源码不符）原话：「采纳，请你安排。」据此勘误该句（见头部「修订」）。

## Context

### 两个缺陷，同一个形状

两个缺陷都是「同一行被两套规则判断」：画面按一套，光标或按键按另一套。

- **缺陷一（2026-12-12，已修）**：`3. C` 删掉 `3.` 后只剩 ` C`，这个行首空格被渲染层藏掉，`C` 被推到上一级正文列，跳了两级缩进；光标和删除却照样经过这个看不见的空格。change `show-list-leading-whitespace-dec12` 修复，Alex 当时裁决的原则是「编辑层里语法字符可以被渲染替换（光标触及时显露），非语法字符始终可见」（[proposal.md](../../openspec/changes/archive/2026-12-13-show-list-leading-whitespace-dec12/proposal.md) 第 16 行；合同落在 [lists.md](../specs/lists.md) 的 L1 条）。
- **缺陷二（2026-12-13，待修）**：`- a` 下面写 `  2. x` 或空项 `  1. `，画面按「列表项里的一段普通文字」显示（`2.` 原样、行首空格可见），Enter 却按列表续出 `  3. `、空项上 Enter 当列表退出把整行连缩进删掉，Backspace 一次删掉 `2. `。在途 change `fix-bare-marker-true-continuation-dec13`（同名分支，未合并）用真 lezer + 生产函数复现：578 个「行首有空白的列表项段落行」样本中 482 行渲染与按键分叉。

缺陷二的根源是 2026-10-12 dogfood 裁决引入的裸 marker 行编辑态（[editor-ordered-list-auto-mode-on-marker 提案](../../openspec/changes/archive/2026-10-15-editor-ordered-list-auto-mode-on-marker/proposal.md)）。它的机制是：解析器不认的行，用一个文本形态判定 `bareListMarkerLine`（`src/preview/lists.ts`）在光标驻留时补画成列表，并让 Enter / Backspace 按列表处理。这就是本文所说的「预演」：把解析器尚未认出的结构提前显示出来。预演需要第二份判定，第二份判定迟早与语法树在某些行上分叉。[lists.md](../specs/lists.md) 的 B1 条早已写明「候选识别、Enter 空项退出、内容起点 Backspace……MUST 共用同一份 marker 判定」，缺陷二仍然发生：分叉不来自哪条条款，来自渲染层 `listLineRender` 的分支顺序（dec13 提案 Why 节）。此后两次 change 都在补这套第二判定：`stabilize-list-editing-semantics-dec05` 补多行块的混排与无空格候选，`require-list-marker-separator-dec05` 又撤回无空格候选（「编辑器先显示了不应过早出现的列表反馈」，[该提案](../../openspec/changes/archive/2026-12-05-require-list-marker-separator-dec05/proposal.md) Why 节）。

### 解析器与规范

- **解析器**：[ADR 0002](0002-technical-route.md) 定了 CodeMirror 6 单内核与官方扩展路线，md 解析因此是 `@codemirror/lang-markdown` 所用的 `@lezer/markdown`（本机 `node_modules` 为 1.8.1），Lumir 选定的扩展只有 GFM（`src/editor.ts` 的 `createEditor` 默认 `extensions: [GFM]`）。wikilink、公式、callout、frontmatter 不在语法树里，由各自的识别函数（`findWikilinkSpans`、`findMathSpans` 等，`src/preview/`）给出。
- **lezer 自述的偏差**：README 写明，为了单遍与增量解析，它不校验链接引用，`[a][b]` 即使没有 `[b]` 的定义也解析为链接。本机实测 `[a]` 与 `[a](` 都产出 `Link` 节点；Lumir 已在渲染侧收窄，只认 `]` 后紧跟 `(target)` 的标准链接（`src/preview/links.ts` 文件头）。lezer 的测试取自 CommonMark spec 0.29 的示例，「机械转换后人工核对语法树是否符合测试意图」（[test-markdown.ts 文件头](https://raw.githubusercontent.com/lezer-parser/markdown/main/test/test-markdown.ts)，本轮抓取）；当前 CommonMark 是 0.31.2，二者之间的差异没有被 lezer 的测试覆盖。
- **CommonMark 0.31.2 的相关规则**（[spec.txt](https://raw.githubusercontent.com/commonmark/commonmark-spec/0.31.2/spec.txt)，本轮读本机副本）：
  - §5.2 List items：「an empty list item cannot interrupt a paragraph」，示例 `foo\n*` 与 `foo\n1.` 都输出一个段落。
  - §5.3 Lists：列表可以打断段落，理由之一是「principle of uniformity」（一段文本放进列表项或引用这类容器后应保持同一含义）。为避免硬折行里的数字被误判成列表（Markdown.pl 的顾虑，例句 `14.  The number of doors is 6.`），只允许以 `1` 起号的列表打断段落。
  - 本机用 lezer + GFM 实测同判：`para\n1. ` → `Paragraph`；`para\n1. x` → `Paragraph` + `OrderedList`；`para\n2. x` → `Paragraph`；`- a\n  1. ` 与 `- a\n  2. x` → 列表项内的 `Paragraph`；`- a\n  1. x` → 嵌套 `OrderedList`；`**粗` → `Paragraph`；`| a | b |` 单行 → `Paragraph`；未闭合围栏 → `FencedCode` 延续到文末；`para\n- ` → `SetextHeading2`（探针脚本本机 `.local/probes/adr-lezer-probe-dec13.mjs`，不入库）。

### 同类产品怎么做（本机实测与文档）

实测报告在本机 `.local/probes/obsidian-intermediate-dec13/report.md` 与 `.local/probes/editor-intermediate-web-dec13/report.md`（不入库，含截图）。

| 产品 | 路线 | 半成品语法的表现 |
|---|---|---|
| Obsidian 1.15.1（编排方实测） | 源码 + 实时预览，按自己的方言解析 | 段落下空 `1. ` 显示为列表项，光标离开后仍是；未闭合 `**粗` 显示为粗体，离开后 `**` 隐藏、仍显示粗体；只有表头的表格按 GFM 是普通文字 |
| HyperMD 0.3.11（本机复刻官方 demo 实测） | 源码 + CodeMirror 5 着色 | 未闭合 `**粗` 离开后显示为加粗（源码并无闭合标记）；未闭合围栏把下方已有段落全部染成代码；表头行按 Enter 自动补分隔行与空表体 |
| Milkdown 7.25.0（playground 实测） | 所见即所得，输入规则 | 规则末尾字符到达时一次转换（`1. ` 的空格、收尾 `**`、围栏后的 Enter），之前是普通文字，没有中间态；列表项内不再识别新的 `1. ` |
| Tiptap（官方示例实测，版本未知） | 所见即所得，输入规则 | 与 Milkdown 基本同构 |
| Typora（只读文档，未实测） | 所见即所得 | 文档称行内样式「输完即渲染」，标题、围栏、表格按 Return 触发 |

可见两类：源码系（Obsidian、HyperMD）预演，且光标离开后不撤回；所见即所得系（Milkdown、Tiptap、Typora）在触发字符到达时转换、没有中间态。没有一家采用 Lumir 今天的形态：只在光标行预演、离开即回规范。

### 为什么写成 ADR

这条规则横跨渲染（editor-live-preview）、按键命令（`src/enter-indent.ts` 与 keymap）、输入法闸门与导航，管全部 Markdown 构造的结构关系，并推翻 2026-10-12 的一项 Alex 裁决与两个已归档 change 的部分合同。按仓库分工属 ADR。

## Decision

1. **上位原则：编辑层只显露、不预演**。「结构判定源」指 `@lezer/markdown`（CommonMark + GFM）产出的语法树，加上 Lumir 对树外语法（wikilink、公式、callout、frontmatter）的识别函数。屏幕上的任何结构呈现 SHALL 对应结构判定源里一个已成立的结构；结构判定源不认的文本 SHALL 按字面文本显示。光标触及时 MAY 显露已成立结构的源码（`**`、`#`、链接目标等，现有显露规则不变），MUST NOT 把结构判定源不认的结构提前显示出来。
2. **三条规则**：
   - **显示看解析树**：块与行内结构（列表项与编号、标题、强调、代码、表格、引用、链接、callout 等）是否成立、属于哪个容器，只由结构判定源决定。收窄方向允许：结构判定源认而 CommonMark 不认的形态（lezer 偏差，如未定义的 `[a][b]`），Lumir MAY 按字面显示，`src/preview/links.ts` 今天就是这样。放宽方向禁止：MUST NOT 显示结构判定源不认的结构。
   - **按键看解析树**：Enter、Backspace、自动编号、续行、列表内容起点的输入法闸门与水平原子步，判断「当前行是什么结构」时 SHALL 读同一份结构判定源，与该行的显示同判。MUST NOT 另设文本形态判定来认定一行是列表（`bareListMarkerLine` 这一类）。文本级 marker 识别只允许作为树已认定结构内部的辅助（如重编号读字面编号）。
   - **编辑层只显露**：显露只做一件事：在光标触及时让已成立结构的语法字符重新可见，或把渲染件换回源码。显露 MUST NOT 改变结构归属与按键判定，MUST NOT 让结构随光标进出而出现或消失。
3. **与「非语法字符始终可见」的关系**：两条原则合起来是一条：可以被替换或隐藏的字符，只能是结构判定源里已成立结构的语法字符；其余字符（包括非语法字符，以及不成立结构里形似记号的文本，如段落下的 `1. `）一律按字面可见。2026-12-12 的原则管「哪些字符算语法」，本 ADR 管「结构成立与否由谁说了算」。裸 marker 编辑态同时违反两条：它隐藏了不成立结构的 marker，dec13 提案的推荐取向还要连行首空白一起隐藏。
4. **适用面**：全部 Markdown 构造，含列表、标题、强调、行内代码、围栏与缩进代码、表格、引用与 callout、链接与图片、wikilink、公式。新增构造或新增按键命令 SHALL 先说明它读哪份结构判定，不得自带一份文本判定。本轮读码（`src/preview/livePreview.ts`、`lists.ts`、`links.ts`、`table.ts` 的入口）只发现裸 marker 编辑态一处预演；守门测试（第 7 条）负责证实没有别处。
5. **不在范围**：
   - 排版几何。结构归属相同时一行画在哪里，是文档层几何的取舍，由各 capability 的合同约定，本 ADR 不管。例：lazy 续行（缩进不足、接续上一行段落的行）在 CommonMark 里属于列表项，Lumir 把它画在顶层左边距（[lists.md](../specs/lists.md)「与实现的关系」）；列表项段落行的行首空白按列映射对齐（L1 条）。
   - 按键命令写出合法 CommonMark 的规则（如有序列表 Enter 的结构连续性，[lists.md](../specs/lists.md) L10 条）。它们是显式编辑动作，与本 ADR 同向，保留。
   - 源码保真铁律（[ADR 0003](0003-obsidian-compatibility-scope.md) 第 3 条）不变。本 ADR 不授权为了「让结构成立」而改写用户没写的字节。
   - 真列表上光标触及时显露 marker 原文的既有规则（「真空列表无空格空项的活动呈现」：文档首部的 `1.` 是真列表，光标在该行时显示 `1.` 原文）属于显露，保留；它不改变结构归属，Enter 等命令仍按真列表处理。
6. **被取代或需改写的既有裁决与合同**（统一由后续 change `retire-bare-marker-editing-state`（占位名）处理，范围见下文）：

   | 出处 | 内容 | 处置 |
   |---|---|---|
   | 2026-10-12 dogfood 裁决，[editor-ordered-list-auto-mode-on-marker 提案](../../openspec/changes/archive/2026-10-15-editor-ordered-list-auto-mode-on-marker/proposal.md) 裁决点 1、3 与 What Changes 第 1–3 条 | 段落后敲 `1. `（带空格）即进入列表编辑态；裸行 Enter 两态分派（空项退出、有内容续行） | 被本 ADR 取代。What Changes 第 4 条（输入入口拦截 WebKit 原生 `insertOrderedList`）不是预演；该拦截已随 `6a510a78`（2026-10-28，「移除误报列表护栏」）移除，起草时源码里已不存在，没有可保留的对象 |
   | [lists.md](../specs/lists.md)「裸 marker 行条款」B1–B4（第 90–192 行） | 裸行判定、光标门控、编辑态不改写文档、内容起点 Backspace、多行候选块整块降级 | 删除。B4 的「无法成立的多行候选按字面显示」成为所有非结构行的通则，不再单列；B1 中「真空列表无空格空项的活动呈现」一段按第 5 条保留，移出裸行条款 |
   | [lists.md](../specs/lists.md) L5、L6、L7、L8 中涉及「裸 marker 行编辑态」的句子（第 196–199、216–218、267–268、272、524 行） | 编辑态的隐藏区间、内容起点、纵向几何、删除路径 | 删去裸行分支 |
   | [editor-live-preview](../../openspec/specs/editor-live-preview/spec.md) Requirement「有序空 marker 与裸 marker 行的列表编辑态（分隔空白门控）」（第 2709 行） | 裸候选的渲染与分隔空白门控 | 删除裸候选部分；保留真列表无空格空项的活动呈现与「语法树已接管的形态不受影响」 |
   | [editor-live-preview](../../openspec/specs/editor-live-preview/spec.md) Requirement「裸 marker 行的 Backspace 删除」（第 2009 行） | 裸行内容起点 Backspace 一次删 marker | 删除，由非结构行的 Backspace 定义替代 |
   | [editor-live-preview](../../openspec/specs/editor-live-preview/spec.md)「Enter 换行与自动缩进」中「md 模式的裸 marker 行」一条（第 1226–1235 行）及两条 Scenario（第 1309–1319 行） | 裸行 Enter 两态分派 | 删除，由非结构行的 Enter 定义替代 |
   | 同一 living spec 里引用裸候选的其余句子（第 292–293、1282、2032、2050、2057、2227–2229、2238、2621 行附近） | 容器平移、输入一致性、widget 切换的裸行情形 | 随之清扫 |
   | [stabilize-list-editing-semantics-dec05 提案](../../openspec/changes/archive/2026-12-05-stabilize-list-editing-semantics-dec05/proposal.md) Why 末段的「三层分工」、What Changes 第 1、3 条、裁决点 1、2、4 | 「输入意图管活动行的临时反馈」这一层及其多行降级 | 被取代。What Changes 第 2 条（已有列表 Enter 的结构连续性，即 L10 条）保留 |
   | [require-list-marker-separator-dec05 提案](../../openspec/changes/archive/2026-12-05-require-list-marker-separator-dec05/proposal.md) What Changes 第 2–3 条中裸候选的「首个分隔空白触发反馈」 | 裸候选的入口门槛 | 随裸候选撤销。第 1 条（真列表无空格空项活动行显示原文）保留；第 4 条「命令与呈现同源」保留并推广为第 2 条的「按键看解析树」 |
   | 在途 change `fix-bare-marker-true-continuation-dec13`（同名分支，未合并） | 推荐取向 A：把裸候选扩到列表项内的行 | 方向与本 ADR 相反，不再推进；并入后续 change，复现单测与属性测试骨架可沿用 |
   | `tests/unit/bare-marker-block.test.ts`、`tests/unit/list-marker-separator-dec05.test.ts`、`tests/visual/scenes/list-semantics-dec05.spec.ts`、`scripts/acceptance/scenarios/153-ordered-list-auto-mode.md` | 钉住裸候选行为的断言 | 改写；它们写的正是本 ADR 推翻的行为 |

   后续 change `retire-bare-marker-editing-state` 的范围：撤销裸 marker 编辑态（渲染、Enter、Backspace、水平原子步、输入法内容起点闸门）；统一显示与按键判定，命令层改读语法树分类；逐条定义非结构行（形似列表 marker、但语法树判为段落的行）上的 Enter 与 Backspace；落地第 7 条的守门测试；清扫上表各项合同与测试。它是 OpenSpec change，节点 1 照常送 Alex。
7. **验证与出口**：后续 change SHALL 带一条属性测试「显示结构 = 解析树」作为守门，进门禁。
   - 输入分布：半成品与成品构造（列表 marker 各形态 × 前一行是文档首部 / 空行 / 段落 / 列表项 / 引用 × 行首空白列数 × 空项或带正文；`**` / `*` / `~~` / `` ` `` 闭合与未闭合；`#` 后有无空格；围栏闭合与未闭合；表格有无分隔行；`[a](b)` / `[a](` / `[a]`；`[[a` / `[[a]]`；`$a` / `$a$`）× 选区位置（该行每个字符边界，以及不在该行）。
   - 断言一（显示不越过树）：每个结构装饰（marker widget、隐藏区间、标题 / 强调 / 代码 / 表格 / 引用的样式）都能指名结构判定源里的一个节点或识别区间，隐藏区间落在该结构的语法字符内。
   - 断言二（结构与光标无关）：同一文档在不同选区下的结构集合相同；随选区变化的只有显露。
   - 断言三（按键同判）：Enter / Backspace 的分派类别只由结构判定源决定，并与该行的显示类别一致。
   - 期望值由只读语法树的独立模型算出，不从生产输出反抄。反向必红：把裸 marker 编辑态装回去，三条断言 MUST 变红。
   - 可选后续（建议，不在本 ADR 决定）：用参考实现（commonmark.js 或 micromark）当测试裁判，对同一输入分布对拍 lezer，找出影响 Lumir 的偏差。
8. **被否决的备选**：
   - **可预演但受约束**。设计：允许预演，但只在光标所在行；显示与按键共用同一份预演判定；光标离开即回到规范显示。这正是今天裸 marker 编辑态的设计，B1 条也写了「共用同一份判定」。不选的理由：
     - 同类产品没有先例。源码系预演且离开不撤，所见即所得系在触发字符到达时转换（见 Context 的表）。
     - 每种半成品状态都要单独设计：空项、非 1 起号、列表项内、无分隔空白、多行候选块、输入法组合期，各需一套规则。列表一项已经用掉三个 change（2026-10-15、两个 12-05）外加在途的 dec13，强调、围栏、表格还没开始。
     - 「共用同一份判定」写进条款也拦不住分叉。缺陷二的 482 行分叉发生在 B1 已有这条要求之后，原因是渲染分支顺序；只要存在第二份判定，每新增一个渲染分支或命令都是一个新的分叉点。
   - **按键时补字节让结构成立**（Milkdown 式输入规则的源码版，例如段落下敲 `1. ` 时自动插一个空行）。不选：它写入了用户没敲的字节（ADR 0003 第 3 条的精神）；段落下的 `1. ` 可能就是硬折行里的数字（CommonMark 例句的顾虑），按 [ADR 0009](0009-selection-shape-principle.md) 第 8 条「意图看不出来时不猜」也不该替用户决定。
   - **彻底不要编辑层**不是备选。实时预览本身就是编辑层：隐藏 `**`、画 marker widget、把表格画成网格都是编辑层行为，[ADR 0002](0002-technical-route.md) 第 2 条把 md 模式定为「高亮 + live preview 装饰层」。去掉它等于退回纯源码编辑器，与本 ADR 要解决的问题无关。

## Consequences

### 正面

- 「同一行两套规则」这类缺陷在结构层面消失：只有一份判定，就没有第二份可以分叉。守门测试把这一点从约定变成门禁。
- 显示与外部 CommonMark 渲染一致：在 Lumir 里看到的结构，换到其他 CommonMark 工具里也成立。
- 光标进出一行时结构不再闪变，与 [ADR 0010](0010-activatable-elements-principle.md) 的「外观如实」同向：看到的样子就是按键会按的样子。
- 列表的编辑合同变小：B1–B4 与三条 living 条款删除，新增构造不再需要逐个设计半成品状态。

### 代价与风险

- **键入时有一次转换时刻**。段落下的空 `1. ` 敲下首字时才变成列表，比 Milkdown（敲下空格即转换）晚一个字符。敲 `2. x` 直接接在段落下永远不会成为列表，这是 CommonMark 的规则，对习惯 Obsidian 的手感是可感知的变化。中文输入法下，列表装饰在组合期冻结（[lists.md](../specs/lists.md) L6 条），转换大概率落在组合提交时而非首个拼音字母；这一点是推断，未实测，后续 change 须真机验证。
- **非结构行上的按键改按普通文字处理**（2026-12-13 勘误，见头部「修订」与裁决记录）。撤掉裸行分派后，这些行回落上游命令：`- a\n  1. ` 上按 Enter 写出 `- a\n  1.\n  `，`- a\n  2. x` 在 `x` 前按 Backspace 得到 `- a\n  2.x`。这些结果与同一位置换成普通字母后的结果逐字节相同（`- a\n  ab ` 按 Enter 同样得到 `- a\n  ab\n  `），是上游续行命令对所有列表 / 引用正文的既有行为：光标左侧的行尾空白在换行时删除（`@codemirror/lang-markdown` 6.5.2 `dist/index.cjs` 第 274–275 行），项内换行后新行先缩进到项正文列（[lists.md](../specs/lists.md) 已知边界第 3 条）。本文初稿称其「不合格」，与「看到的样子就是按键会按的样子」相矛盾，已更正：后续 change 把它们定为期望终态（「形态无关」：结果等于把 marker 形文本换成同长普通字母后的结果），只配测试，不另设分派。代价：段落下敲了 `1. ` 又不想要时，要逐字符删掉，不再一次删完。
- **未闭合围栏按 CommonMark 延续到文末，不美化**。在文档中间敲下三个反引号，下方全部内容立即显示为代码，直到补上闭合围栏。HyperMD 同此；Milkdown、Tiptap 靠按 Enter 时一次写出闭合围栏来避免，在 Lumir 里那等于补字节，本 ADR 不选。
- **严格度的上限是 lezer 与 CommonMark 的偏差**。已知的偏差是链接引用不校验（Lumir 已收窄）。lezer 的测试基于 CommonMark 0.29，0.29 到 0.31.2 之间的差异有没有偏差，本轮未核实。发现偏差时只能往字面方向收窄，不能借此预演。
- **推翻一项 Alex 已表达的预期**。2026-10-12 Alex 在 dogfood 中说段落后敲 `1. ` 应当进入列表编辑模式；本 ADR 改为敲出首字才进入。Obsidian 1.15.1 的实测行为与 10-12 的预期一致，与本 ADR 不一致。[ADR 0003](0003-obsidian-compatibility-scope.md) 的兼容范围是阅读与导航语义，不含编辑层手感，所以这里不构成与 ADR 0003 的冲突，但存量 Obsidian 使用习惯会受影响。
- **将来渲染 setext 标题时的副作用**。lezer 把 `para\n- ` 判为二级 setext 标题。Lumir 今天不按标题渲染 setext（`src/preview/livePreview.ts` 只装饰 `ATXHeading`），所以看不到；一旦开始渲染，段落下敲 `- ` 起列表时，上一行会在敲下 `-` 到敲下首字之间显示为标题。届时由该 change 处理，本 ADR 只登记。
- 迁移面：上表所列合同、测试与真机场景 153 要改写，属于后续 change 的工作量；没有存量文档需要迁移，本 ADR 不改任何源文件字节。

## Revisit 条件

- 更换 md 解析器、给 lezer 加 Lumir 自己的块级语法扩展，或 lezer 升级改变了列表打断段落、空项、setext 的判定时。
- 参考实现对拍发现 lezer 与 CommonMark 的偏差落在列表、强调等高频写法上，需要在「跟 lezer」与「跟 CommonMark」之间选择时。
- Alex 在 dogfood 中裁定某一构造的转换时刻不可接受（例如中文输入法下的列表转换），且无法用显式按键命令解决时。只就该构造重议，不整体放开预演。
- Lumir 增加与编辑层分开的阅读视图，编辑层与阅读层的分工改变时。
