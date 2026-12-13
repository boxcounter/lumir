# Design: show-quote-leading-whitespace-dec13

## 0. 给 Alex 的两段话

改什么：引用（`>`）、callout 和多层引用里，有几类行首空白今天被藏起来。藏法与 2026-12-12 修掉的列表续行一样：空白不画出来，文字被推到「标准位置」。改后这些空白一律画出来。每层 `>` 和紧跟它的那一个空格仍然被竖线替换。被藏的有三处：引用里列表项的续行（`> - a` 下面一行 `>    b`，不管缩进几格，文字都落在 `a` 的正文列）；列表项里的引用行（`- a` 下面一行 `  > q`，竖线左边那两格只在光标进入这一行时才出现）；以及省掉 `>` 的 lazy 续行里的空白。

你会看到的不同：标准写法完全不变，包括编辑器按 Enter 自己写出的缩进。手写的非标准缩进按源码列如实显示。引用里列表续行的规则与 12-12 的顶层列表续行相同，只是起点从正文左缘移到引用内容左缘。列表项里引用行前面的缩进始终画在竖线左边，竖线不再随光标进出而让文字跳动约 21px。光标会一格一格走过这些空白，删一个空白文字就挪一格。竖线、callout 色条与内距的位置都不变。普通引用段落里 `>` 后多打的空格今天已经可见，不受影响。

## 1. 现状盘点（真 lezer + 生产构建，chromium）

### 1.1 探针

- 构建：本分支 tip 用主仓 `node_modules` 的 vite 构建到 `/tmp/lumir-probe-quote-ws-dec13/dist`，`vite preview` 起在 4391 端口，Playwright chromium，视口 1200×900，浅色主题，正文 15px。
- 读法（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/quote-ws-dec13/inventory.spec.ts`）：遍历行 DOM 的文本节点（跳过 `contenteditable=false` 的 widget），用 `posAtDOM` 求出哪些源码位置在 DOM 里可见。行首区（行首到首个正文字符）里没有被任何文本节点覆盖的字符记为隐藏。正文首字符 x 取 Range 矩形左缘，减去 `.cm-content` 的内容左缘。每个形态读两次：光标在文档首，以及光标严格落在该行内（`touchesSource` 要求严格重叠，光标落在行首或行尾不触发显露）。
- 语法树（`tree-probe.mjs`，主仓 `@lezer/markdown` 1.8.1 + GFM）给出每个形态的归属链。读数原文：`geometry-1200.json`、`tree-probe.mjs` 输出。fixture 是 `fixture.md` 与 `forms.json`（全部合成）。
- 本机 chromium 的常数：空格自然宽 3.98px；引用带（竖线 2px + 内距 14px）16px；callout 带 14px；深度 1 网格单位 u₁ = 8.39px；`- ` 项 B = 16.78px，`1. ` 项 B = 25.17px。WKWebView 的空格自然宽是 3.79px（12-12 探针），绝对值会略有不同，相对关系相同。

### 1.2 形态 × 现状 × 按原则应显示

记号：`_` 空格、`→` tab。「隐藏」列是行首区里被藏的字符数（不在行 / 在行）。x 都相对正文左缘。

| # | 容器链与形态 | 例（只列被测行） | 语法树归属 | 现状隐藏 | 现状正文 x | 按原则应显示 | 改后正文 x |
|---|---|---|---|---|---|---|---|
| 1 | 引用段落，`>` 后 s = 0–3 个多余空格（含续行、callout 正文、`> >_`_` 内层、`>__> x` 两层之间） | `>___q` | Paragraph < Blockquote | 2（`>` + 分隔符）/ 0 | 16 + 3.98·s | 已满足：多余空格按自然宽可见 | 不变 |
| 2 | `>` 后 4 个以上空格 | `>_____q` | CodeBlock < Blockquote | 2 / 0 | 代码块路径 | 不在范围（容器里的代码块） | 不变 |
| 3 | `>` 后紧跟 tab | `>→q`、`>_→q` | Paragraph < Blockquote | 1–2 / 0 | 32.88 | 已满足：tab 可见 | 不变 |
| 4 | 顶层引用 `>` 前 1–3 个空格 | `_>_q`、`___>_q` | Paragraph < Blockquote | 2 / 0 | 19.98、27.95 | 已满足：空格可见，画在竖线右侧（见 §2.3） | 不变 |
| 5 | 引用段落的 lazy 续行带空白 | `> a` / `__q` | Paragraph < Blockquote | **2** / 0 | 16 | 空白可见，自然宽 | 23.97 |
| 6 | 嵌套引用省掉内层 `>` 的 lazy 行带空白 | `> > a` / `>___q` | Paragraph < Blockquote < Blockquote | **4**（含 2 个非语法空格）/ 0 | 32 | 多余 2 格可见，自然宽 | 39.97 |
| 7 | 引用里的列表项段落行，c ≥ 1（c 从分隔符之后量） | `> - a` / `>__q`（c = 1）、`>___q`（2）、`>____q`（3）、`>→q`（2） | Paragraph < ListItem < BulletList < Blockquote | **3–5 / 3–5**（光标在行也不显露） | 一律 32.78（`a` 的正文列） | 空白可见，按 X(c) 映射 | 24.39、32.78、41.17、32.78 |
| 7b | 同上，有序项 | `> 1. a` / `>_____q`（c = 4，k = 3） | Paragraph < ListItem < OrderedList < Blockquote | **6 / 6** | 41.17 | 同上 | 49.56 |
| 7c | 同上，c = 0 | `> - a` / `>_q` | 同上 | 2 / 0 | 16 | 已满足 | 不变 |
| 8 | 引用里的项首行，marker 前有空白 | `>___- q` | ListItem < BulletList < Blockquote | 6 / 6 | 32.78 | 与顶层项首行同口径（L2：marker 前空白随 marker widget 替换） | 不变 |
| 9 | 列表项里的引用行，缩进 = k | `- a` / `__> q`、`1. a` / `___> q` | Paragraph < Blockquote < ListItem | **4–5** / 0（光标进入后文字从 32.78 跳到 53.94） | 32.78、41.17 | 缩进可见，画在竖线左侧 | 不变 |
| 9b | 同上，缩进 > k | `- a` / `___> q` | 同上 | **5** / 0 | 32.78 | 第 3 格是 `>` 前的多余空格，画在竖线右侧 | 36.76 |
| 9c | 同上，tab 缩进 | `- a` / `→> q` | 同上 | **3** / 0 | 32.78 | tab 可见，整个落在列表项带里 | 不变 |
| 9d | 同上，`>` 后还有多余空格 | `- a` / `__>___q`、callout `__>__q` | 同上 | 4 / 0（`>` 后的多余空格今天已可见） | 40.75、34.36 | 缩进也可见 | 不变 |
| 10 | 列表项里引用的 lazy 续行 | `- a` / `__> b` / `__q` | Paragraph < Blockquote < ListItem | **2** / 0 | 32.78 | 空白可见，画在竖线左侧 | 不变 |
| 10b | 同上，无缩进 | `- a` / `__> b` / `q` | 同上 | 0 / 0 | 32.78 | 已满足 | 不变 |
| 11 | 列表项里的引用里的列表段落行 | `- a` / `__> - b` / `__>___q` | Paragraph < ListItem < … < Blockquote < ListItem | **6 / 6** | 49.56 | 两段空白都可见 | 不变（c = k） |
| 12 | 软折行 | 形态 1 的长行；形态 7 c = 3 的长行 | — | — | 第 2 屏行落在 16、32.78 | 形态 1 落在内容左缘（与顶层段落同）；形态 7 落在内容左缘 + X(c) | 16、41.17 |

盘点结论：

- 被藏的非语法空白集中在三条代码路径：`src/preview/lists.ts` `listLineRender` 的引用内续行分支（第 313 行，隐藏 `[行首, offset)`，不看光标）；`src/preview/livePreview.ts` 的 `hideQuoteIndent`（第 1482 行，列表项里的引用行与 lazy 行，光标严格进入该行时显露）；以及 lazy 行走的同一个 `hideQuoteIndent`（`trailing` 分支）。
- 普通引用 / callout 段落行 `>` 后多出的空白今天就是可见文本（`hideMark` 只吃 `>` 后一个空格），原则已经满足。12-12 裁决 1 = A 规定「不属于任何列表项的段落行，行首空白按自然宽」，这些行与之同口径，不改。
- 现状里有一个与原则无关、但会被本 change 消除的跳动：形态 9 光标进入时缩进与 `>` 一起显露，文字右移约 21px。改后缩进常驻，只有 `> ` 显露，文字右移约 13px，与普通引用行显露 `> ` 的位移相同。

## 2. 合同设计

### 2.1 语法字符与非语法字符（CommonMark 0.31.2）

依据 CommonMark 0.31.2 §5.1（[spec.txt](https://raw.githubusercontent.com/commonmark/commonmark-spec/0.31.2/spec.txt)，本轮下载到 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/quote-ws-dec13/cm-spec-0.31.2.txt` 读）：「A block quote marker, optionally preceded by up to three spaces of indentation, consists of (a) the character `>` together with a following space of indentation, or (b) a single character `>` not followed by a space of indentation.」tab 的例子写明「`>` is followed by a tab, which is treated as if it were expanded into three spaces. Since one of these spaces is considered part of the delimiter …」。

按 12-12 原则逐类划分：

| 字符 | 归类 | 依据 |
|---|---|---|
| `>` 与其后一列分隔符（空格；或 tab 展开后的第一列） | 语法字符，可被竖线替换，光标触及时可显露 | §5.1 的 marker 定义 |
| `>` 之前的 0–3 个空格 | 非语法字符 | §5.1 写作「optionally preceded by … indentation」，不是 marker 的一部分 |
| 分隔符之后的空白 | 非语法字符 | 段落内容的行首空白（§4.8 剥掉后不进内容） |
| 列表项里容器行的项缩进 | 非语法字符 | 与 12-12 顶层项内段落行的行首空白同类（L1 已定） |
| lazy 续行的空白 | 非语法字符 | 段落续行文本的行首空白 |

### 2.2 列带模型

一行按 CommonMark 容器匹配沿容器链（`src/preview/containers.ts` 的 `containerChainAt`，外 → 内）切分，每层占一条**列带**：

- **列表项带**：宽度 = 该项正文列像素 B_I。该项吃掉本行至多 k_I 列行首空白，k_I 与 L1 的 k 同一份取法（`itemBodyColumn`：marker widget 替换区间的列宽，任务项取任务框之后，12-12 裁决 2 = T1），从该带起点的列量起。吃掉的 c 列按 X_I(c) 画在带内；c = k_I 时恰好填满，c < k_I 时右侧留空。
- **引用带**：宽度 = 竖线宽 + 该类内距（普通引用 16px、callout 14px）。吃掉 `>` 与分隔符，二者被这条带替换。
- **内容带**：最内层内容左缘之后。剩下的非语法空白（r 列）按源码顺序画在这里。最内层是某个列表项 T 的项内段落行时按 X_T 映射，这就是 12-12 的 L1 平移进容器；否则按自然宽，与普通段落同口径。
- **lazy 行**：缺席的 `>` 不占字符，引用带照样画（竖线按所属容器链画，即今天的 (f)(i)）。在 lazy 处停下的空白归下一条带：外层列表项还没吃满时归列表项带（形态 10），否则归内容带（形态 5、6）。

带宽只由容器决定，不随本行空白变。这条性质是「Markdown 渲染保真」容器平移不变量 (e) 的要求：第 i 层竖线左缘 = 第 i − 1 层内容左缘。各层竖线因此逐行同 x、连续，空白只影响本行正文落点。

### 2.3 为什么「`>` 前多出的空格」画在竖线右侧

形态 4（顶层 `_>_q`）与形态 9b（`- a` / `___> q` 的第 3 格）都是「`>` 前多出的空格」。有两种画法：

- **O1 原位**：画在竖线左侧，竖线随之右移。
- **O2 归内容带**：竖线不动，空格画在竖线之后、正文之前。

选 O2，不作为裁决点。理由是 O1 违反既有不变量 (e)：同一引用块里每行 `>` 前的空格数可以不同（0–3 个都合法），竖线会逐行错位，「每层一条竖线、落在上一层内容左缘」不再成立。O2 就是今天形态 4 的画法，顶层引用因此零变化。O2 的代价是源码顺序与视觉顺序在这一处不同：光标在第 0 列时画在竖线之后。今天的形态 4 已经如此。

### 2.4 引用里 k、B 怎么取

| 场景 | 映射 | 原点 | k | B / u |
|---|---|---|---|---|
| 引用里的列表项段落行（形态 7、11 的内层） | X_T(j) | 最内层引用的内容左缘 | T 的 marker 行上，最后一个分隔符之后到正文起点的列数（即 `itemBodyColumn` 减去该行容器前缀的列数） | 同顶层：引用里的列表从深度 1 起算（不变量 (g)），B = group.body × u |
| 列表项里的引用行与 lazy 行（形态 9、10、11 的外层） | X_I(j)，只用 j ≤ k_I 段 | 该项所在容器的内容左缘（顶层即正文左缘） | I 的 `itemBodyColumn` | I 所在组的 B（即今天写进 `--lp-ctx<k>` 的像素） |

c 按 CommonMark §2.2 从**行首**的绝对列展开 tab，再减去原点列。例：`>→q` 里 `>` 在第 0 列，tab 横跨第 1–3 列，第 1 列是分隔符，c = 2。这与今天 `indentAfterQuotePrefix` 的口径相同。

数值例（chromium）：`> 1. a` / `>_____q`：原点 16，k = 3，B = 25.17，c = 4 ⇒ q 在 16 + 25.17 + 8.39 = 49.56。`- [ ] a` / `__> q`：k_I = 6，c = 2 ⇒ 两个空格占 [0, 2 × 46.15 / 6] = [0, 15.38]，竖线仍在 46.15（任务正文列，今天也在这里），正文不变。

### 2.5 tab

一个 tab 是一个字符，不能拆到两条带里。规则如下：

- tab 横跨列表项带边界时（形态 9c：`- a` / `→> q`，tab 展开 4 列、k = 2），整个 tab 落在列表项带内，宽度补到带边界，越过边界的 2 列不另显示。这与 `containerPrefixLength` 的「tab 横跨边界时整个吃掉」同口径。
- 分隔符落在 tab 里时（`>→q`），tab 保留为可见字符，宽度按分隔符之外的列算，分隔符那一列的宽度由引用带承担。普通引用段落里的这种 tab 今天按自然 tab 宽显示，属形态 3，不改。

### 2.6 显露口径（语法字符）

`>` 与分隔符的显露口径保持原样，本 change 不新增也不撤销任何显露：

- 普通引用 / callout 行、列表项里的引用行：选区严格进入该行即显露 `>` 与分隔符（`QuoteMark` 的 `touchesSelection`）。显露的文本出现在该层竖线与内距之后。它左侧的空白和各层竖线不动。
- 引用里的列表行（项首行与项内段落行 c ≥ 1）：今天不显露（`lists.ts` 的隐藏区间不看光标），改后照旧不显露。隐藏区间从「容器前缀 + 缩进」收窄为「容器前缀的语法字符」，仍是 L5 的一个原子步。保持不显露的理由：同一个列表里项首行的 `>` 本来就不显露（被 marker widget 区间覆盖），段落行若改为显露，同一列表的两种行口径会不一致，也破坏 L3（列表行几何与光标无关）。
- 块级公式在光标驻留时退回源码：这时它的行不再是块级结构（`mathBlockDecorations` 为空），按容器链行显示——项缩进可见、按列带补宽，正文 x 与修订前相同（评审 r1 P3-2 实测 32.78px）。修订前这些行驻留时项缩进隐藏。这属于光标驻留时的显露范围，结构归属与按键都不变，接受。
- 已知不一致（现状，不在本 change 内）：引用里列表项的 c = 0 lazy 行（形态 7c）不归 `lists.ts` 渲染，今天随光标显露 `> `。本 change 不动它。

### 2.7 输入与命令（ADR 0012、选项 P）

- 显示结构不变：本 change 只改行首空白的可见性与宽度，不改任何结构归属。ADR 0012 的三条（显示看树、按键看树、只显露）照旧成立。
- 按键：Enter / Backspace 的分派已经只读语法树（retire-bare-marker-editing-state 落地后），本 change 不改 `src/enter-indent.ts`、`src/keys.ts`、`src/editor.ts` 的命令层。新可达位置上的结果就是上游 `@codemirror/lang-markdown` 命令的结果。本机探针实测（`cmd-probe.ts`）：

| 位置 | Enter | Backspace |
|---|---|---|
| `> - a` / `>__\|_b`（c = 2，两个非语法空格之间） | `> - a\n>\n>___\|_b` 上游在其前插一行并重写本行缩进 | `> - a\n>_\|_b` 一次删到上一级 |
| `> - a` / `>___\|b`（正文起点，今天可达） | `> - a\n>\n>___\|b` | `> - a\n>_\|b` |
| `- a` / `_\|_> q` | `- a\n\n__\|_> q` | `- a\n\|_> q` |
| `- a` / `___\|> q` | `- a\n\n__\|> q` | `- a\n__\|> q` |
| `> a` / `_\|_q`（lazy） | `> a\n\n>_\|_q` | `> a\n\|_q` |
| `> > a` / `>__\|_q`（lazy） | `> > a\n>\n> >_\|_q` | `> > a\n>_\|_q` |

  这些都是上游命令对任意正文的既有行为，与 12-12 L1 (g) 同类，由单测钉住，不另设分派。另记一个发现：今天 `> - a` / `>___b` 的正文起点被 `listContentStartAt` 判为列表内容起点（L6 闸门会接管），因为隐藏区间的终点恰好在那里。改后这些行与顶层项内段落行一样不是内容起点（L1 同款）。实现时须把「容器前缀隐藏区间」与「项首行的 `hidden.to`」分开，否则闸门会移到分隔符之后。
- 输入法：组合前缀守卫（`src/composition-prefix-guard.ts`）是一个按位置工作的 transaction filter，对任何行的组合都生效。它只约束 `input.type.compose` 回读事务，把删到组合起点之前的纯删除收窄到起点之后，不读行类型、不读装饰。所以它覆盖本 change 的全部新可达位置，包括 WebKit 在组合删空时连带吞掉组合起点前紧邻的可编辑空白这一类。需要补的是证据，不是逻辑：chromium 组合用例 + 真机系统拼音探针（REVIEW.md「输入法（IME）相关设计从合成事件出发」条）。组合期列表装饰冻结（L6「组合期装饰稳定」）照旧覆盖引用里的列表行。
  - **WKWebView 系统拼音真实顺序（2026-12-13，tasks 1.1，`editorWitness` 记录）**：记录到的——形态 9（项缩进第 1 列）、形态 7（引用里列表续行正文起点）、形态 5（lazy 行正文起点）三组同形：组合期逐字母 `compositionupdate` + `insertCompositionText`，事务 `input.type.compose.start` / `input.type.compose`；退格删空是逐字回删，最后一个字母 `deleteCompositionText` → `compositionend`，没有一笔删到组合起点之前；提交是 `deleteCompositionText` → `insertFromComposition`；一次撤销回原文。推断的——其他输入法（Alex 日常输入法未单独测）按同一事务序处理。`hideQuoteIndent` 撤掉后，列表项里的引用行在组合期不再有随光标出现的显露切换，组合期 DOM 变化反而更少。

### 2.8 不做的备选

- **只放开 `>` 前或只放开 `>` 后**：12-12 design §2.6 已指出，二者在同一行耦合，只放开一半会出现「一半可见、一半隐藏」。本 change 两边一起放开。
- **引用里的段落行也按网格单位映射**（多余空格每列 u 而不是自然宽）：违反 12-12 裁决 1 = A 的口径（非列表段落按自然宽），还会改动大量今天已可见的普通引用行。不选。
- **O1 原位**：见 §2.3。

## 3. 实现方案（实现期落地口径，几何以合同为准）

1. **判定（单一真源）**：`src/preview/containers.ts` 的纯函数 `containerLineSegments(doc, tree, line, bodyColumn)` 按 §2.2 返回逐段的源码区间（`item` / `pre` / `mark` / `content`）、每层引用带的落点 `bands` 与 lazy 层号。列表项吃多少列由调用方传入的 `bodyColumn` 给出（`lists.ts` 的 `itemBandColumn`：`itemBodyColumn` 减去 marker 行上该项之前最后一个 `>` 分隔符之后的列，读树里的 `QuoteMark`），所以 containers.ts 不反向依赖 lists.ts。`containerPrefixLength` 留给块级结构做源码切片（CommonMark 内容列，任务项不取 T1），两者语义不同，注释里写明分工。
   - 实现期发现：`itemBodyColumn` 原来借 marker 行的 `listLineRender` 取隐藏区间终点；同一行上有两个 marker（`1. > - a`：外层项的 marker 行同时是内层项的 marker 行）时它只认外层项，内层项的 k 因此算错（quote-list-geometry B 链第 8 批 O > Q > L 判红，差 5.59px）。改为：本项就是该行渲染的项时取渲染区间，否则按同一公式（`markerHiddenEnd`，项首行分支也改用它）就地算。
2. **`lists.ts`（引用里的列表行）**：引用里的项内段落行，`listLineRender` 返回 `hidden: null`、`prefix`（每层 `>` 与分隔空格，恒隐藏、L5 原子步）与内容带的 `indent` + `indentColumns`（起点绝对列、映射原点列）。`listHiddenRangeAt` 同时认 `prefix`；`listContentStartAt` 只认 `hidden.to`，这些行因此不再是内容起点（§2.7）。`build()` 对这些行按 X_T 产出间隙，行装饰仍是 `cm-lp-list-ws`（`padding-inline-start = 内距 + X(c)`，负首行缩进）。切分拿不到正文前空白的续行（只含前缀与空白）沿用旧隐藏，登记为 `list-continuation-indent` #2。
3. **列带装饰（列表项里的引用行与其 lazy 行）放在 ListLayout**（`containerBandDecorations`）：它持有空白自然宽的量具与各组的 B，就绪与否由它自己判。行盒几何（margin = 自层竖线 x、border、内距）完全不动；项缩进按 X_I 补宽到 B（不足 k 时补一个尾隙），每层引用带用一个定宽间隙（`calc(var(--lp-quote-bar) + var(--lp-inset-quote|callout))`，callout 判定读同一个 `detectCallout`）放在该层 `>` 之前（有 `>` 前多余空格时放在它们之前，§2.3 的 O2）；行级 `cm-lp-quote-pull` 的负首行缩进 = 本行 margin + 竖线 + 内距，把首屏行拉回容器左缘，软折行屏行仍落在内容左缘。只在本行有被列表项吃掉的空白时启用；项首行、只含空白的行、非段落块的行不进；任一层组未就绪整行不装饰。
4. **非段落块行的单一判据**（评审 r1 P2-1 后）：`containers.ts` 的 `isContainerBlockLine(state, tree, line)`，判定点是本行第一个既非空白也非 `>` 的字符：语法树把它归进围栏 / 缩进代码块、表格、HTML 块、ATX / setext 标题或分隔线，或 facet `containerBlockLine` 的提供方（livePreview 读同一份 `mathBlockDecorations`）认它是块级公式。`livePreview.ts` 只在这些行上保留 `hideQuoteIndent`（隐藏 + 光标驻留时显露，合同 (j)）；`lists.ts` 的列带装饰跳过这些行。首版里两边各写一份：列表层排除了 HTML 块，渲染层只认代码块首行与表格，于是列表项里引用中的 HTML 块行既不隐藏也不进列带，正文右移 7.97px（评审 r1 P2-1）。同一探针复核时又发现标题：标题按自己的字号排版，而列带扣的是正文字号的空白自然宽，进列带会让正文偏开 0.94px；标题与分隔线同属非段落块（lists.md 已知边界 2），一并归入。复核读数：`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/quote-ws-dec13/block-{base,tip2}.json`（base = master `85353fe6`）；HTML 块、围栏 / 缩进代码块、mermaid、表格、块级公式、ATX / setext 标题、分隔线在修订前后逐值相同；不成表的 `|` 行是段落，按本 change 显示。frontmatter 只在文档首部、不会在容器里，不适用。
5. **callout 字号**：callout 正文字号抽成编辑器根上的 `--lp-callout-font-size`（`calc(13em / 15)`，em 在使用处代换，与修订前逐值相同）；量具多两段按它量空格与 tab 的自然宽，callout 行的间隙扣的是 callout 字号下的自然宽。
6. **WebKit 取整**（实现期发现，属性测试与 quote-list-geometry webkit 项目判红后定位）：WebKit 把文本 run 相对行内容边的负偏移截成 −1px（字符 Range 与 `coordsAtPos` 都受影响）。两处让间隙之和略小于负首行缩进：`--lp-ctx<k>` 不在布局单位上（16.7827 vs 间隙和 16.78125），以及后半间隙不在格上时 inline-block 宽度被截短（callout 字号自然宽 3.580078px）。处理：`--lp-ctx<k>` 与 `--lp-ws-indent` 都写 1/64px 量化值；后半间隙向上取整、按实际累计修正下一个字符，末端至多比目标多 1/64px。
7. **IME**：不新增组合期逻辑。组合期装饰冻结与组合前缀守卫照旧（tasks 1.1 真机读数见 §2.7）。
8. **性能**：每个可见的非语法空白字符 2 个间隙 widget，加每层引用一个带间隙，只在视口内构建（ADR 0002 §6），与 12-12 同量级。

## 4. 风险面与验证方式

| # | 面 | 风险 | 验证 |
|---|---|---|---|
| 1 | 竖线 / callout 色条几何（容器平移不变量 (a)–(j)） | 列表项里的引用行从「margin + border」改为「背景层竖线 + 内容内悬挂」，竖线、底色、首末行圆角、选区下竖线可见性可能漂移 | `tests/visual/scenes/quote-list-geometry.spec.ts` 全部用例原样绿（G1–G4、N1–N4、块级 B 系列）；新属性测试逐行断言每层竖线 x = 上一层内容左缘（≤ 0.5px），且同一引用块各行竖线同 x；`callout.spec.ts` / `render-quote-list.spec.ts` 的 PNG 跑 `scripts/visual/run.sh --stale-check`；反向：把自层竖线 x 改成跟随本行空白（O1）⇒ 连续性断言红 |
| 2 | 光标逐格经过 | 新停靠点的光标 x、高度（C1）；隐藏区间收窄后 L5 原子步端点 | chromium + webkit-realua：⌃F / ⌃B 逐格、head 与绘制光标 x 单调；单测 `listHiddenRangeAt` 在这些行只命中容器前缀语法段；反向：恢复旧隐藏区间 ⇒ 逐格断言红 |
| 3 | Enter / Backspace | 新可达位置的上游结果意外；或有人为「可见空白」另加分派 | 单测钉住 §2.7 表的 12 个结果（真 lezer + 生产 `enterWithAutoIndent` + 上游 Backspace 链）；`tests/unit/reveal-only-guard.test.ts` 的分布补入容器链形态（列表项里的引用、引用里的列表 × c × lazy），G1 / G3 的期望从「容器前缀 + 缩进」改为「容器前缀语法段」 |
| 4 | 输入法组合 | WebKit 组合删空时吞掉组合起点前紧邻的可见空白；候选被拉宽 | `tests/visual/scenes/composition-prefix-guard.spec.ts` 补形态 7、9、10 的组合删空用例（CDP 真引擎），断言起点前字节不变 + 反向（关掉守卫 ⇒ 红）；候选宽度断言同 12-12；**真机系统拼音探针先行**（REVIEW.md 输入法条）：形态 7 正文起点、形态 9 缩进内部各做「首字 → 删空 → 起点再退格 → 提交 → 一次撤销」并录 `editorWitness` 事务序 |
| 5 | 视觉基线 | 列表项里的引用、引用里的非标准缩进列表出现在 PNG 基线里 | 扫描（`scan-fixtures.mjs`）：`tests/visual/fixtures` 的 .md 里只有 `render-quote-list/quote-list.md` 含引用里的列表，全是项首行与 c = 0 行（形态 8 / 7c，不变）；含列表项里引用行（形态 9，c = k）的只有结构断言 spec（`quote-list-geometry`、`list-semantics-dec05`），无 PNG。字符串拼接生成的 fixture 扫不全，所以对 `callout`、`render-quote-list`、`markdown-combo`、`block-boundary-geometry` 等含引用的 PNG spec 一律跑零容差 `--stale-check`，任何差异不 `--update`，截图交 Alex 过目 |
| 6 | 性能 | widget 数增加 | 每字符 2 个间隙只在视口内，量级同 12-12（该 change 的 perf 门禁无回归）；本 change 跑 `scripts/gate.sh all` 的 perf 项对照 |
| 7 | 块级结构 | 撤 `hideQuoteIndent` 误伤容器里的代码块首行（首行今天也调 `hideQuoteIndent`） | `quote-list-geometry.spec.ts` 的块级用例与「容器里的块源码随光标显露」场景原样绿；代码块首行的前缀改由 `hideCodeLinePrefix` 同一路径隐藏 |
| 8 | 与在途 change 的基线 | 本 delta 的两条 MODIFIED 以 retire-bare-marker-editing-state 的 delta 为底稿 | 有序链：retire 先归档；本 change 在其合并进 master 后 rebase，复跑 `openspec-archive-check` 门禁模式与 `validate --all --strict` |

## 5. 测试计划

- **单测**（真 lezer）：新 `tests/unit/quote-leading-whitespace-dec13.test.ts`。分布：容器链 {引用, callout, 两层引用, 引用里的列表（ul / ol / 任务）, 列表项里的引用（ul / ol / 任务）, 列表项里的引用里的列表} × `>` 后空白 0..k + 3（含 tab、空格 + tab）× `>` 前空白 0..3 × 是否 lazy（省掉最内层 / 全部 `>`）× 光标（不在行 / 行内每个字符边界）。断言：(1) `containerLineSegments` 与只读文本 + 树的独立模型逐带一致；(2) 隐藏区间只覆盖 `>` 与分隔符；(3) 非语法空白在任何选区下都不在隐藏区间里；(4) `listContentStartAt` 在这些行恒 false；(5) §2.7 的命令结果。期望值由独立模型算，不从生产输出反抄。
- **chromium + webkit-realua 属性测试**（结构 / 几何，无像素）：新 `tests/visual/scenes/quote-leading-whitespace-dec13.spec.ts`，同一分布 × 软折行长行 × 栏宽 {1280, 640}，几何读元素矩形（不用 `coordsAtPos`）。断言 spec delta 的 (a)–(e)、竖线连续、光标进出复测几何不变（只允许语法段显露）、⌃F / ⌃B / ⌃D、CDP 组合。
- **反向必红**（每条两次读数，变异走 `scripts/visual/mutation-check.sh`）：恢复 `hideQuoteIndent`；恢复 `lists.ts` 引用内续行的旧隐藏区间；内容带改用网格单位；k 改用 CommonMark 内容列；自层竖线跟随本行空白（O1）；去掉负 `text-indent`；`listContentStartAt` 仍认容器前缀终点。
- **真机**（WKWebView）：新场景 `12g-quote-leading-whitespace-dec13`（编号实现期核对不撞号），合成 fixture 覆盖形态 5–11，读 `layoutProbe` 的元素矩形与落盘字节；回扫 `120-list-lazy-continuation-indent`、`120w`（12-12 场景）、`271-ime-list-composition-wkwebview`、`261-native-widget-deletion` 及其他含引用的场景（`editor: has/not` 断言覆盖引用行 AX 文本的，按「AX 文本含行首空白」改准）。

## 6. 专项合同修订稿（随实现提交）

- `docs/specs/lists.md`：适用范围「容器」一条改为「顶层 / 引用 / callout 内（后者按 `editor-live-preview`「引用与 callout 容器链里的行首空白可见与列带几何」，同一份 X(j) 平移到容器内容左缘）」；L5 第一段「引用 / callout 内的列表续行（容器前缀与其后缩进）」改为「引用 / callout 内的列表行（容器前缀的语法字符：每层 `>` 与分隔符）」；证伪方式「顶层 / 引用内」一维改为引用内同样断言 L1 几何；已知边界 1 改为一句指针（条目号保留作引用锚，S3 F1 等处引用「已知边界 8」，不重新编号）；2「列表项里的非段落块」注明引用里的同类块同属。
- `docs/specs/editor-caret.md` C6：「引用 / callout 内列表续行的容器前缀与缩进」改为「引用 / callout 内列表行的容器前缀语法字符（每层 `>` 与分隔符）」。
- `docs/specs/replace-widget-contracts.md` 与 `tests/unit/replace-widget-registry.test.ts`：新增 `list-quote-prefix`（#1，引用里项内段落行的容器前缀语法段），`list-continuation-indent` 降为 #2 兜底；`quote-indent` 保留，改述为「只剩代码块首行与表格行」。
- `rg` 清扫旧表述：`src/preview/lists.ts` 第 30–36、210、221、306、1532–1533 行附近注释，`livePreview.ts` 第 1770–1777 行注释（REVIEW.md「设定类现状断言只读了一句话」条）。

## 7. 裁决点

无裁决点。下列取舍都由既有裁决或不变量推出，Alex 节点 1 一并认可（2026-12-13「看懂了。同意。」）：

- 普通引用 / callout 段落行（含 lazy 行）的多余空白按自然宽：12-12 裁决 1 = A。
- 引用里的列表按 L1 的 X(j)，k、B、u 同一份取法，任务项 k 取任务框之后：12-12 方案 A 与裁决 2 = T1。
- `>` 前多出的空格画在竖线右侧（O2）：既有不变量 (e)，见 §2.3。
- `>` 的显露口径不变（引用里的列表行不显露）：保持现状，见 §2.6。
- 不改任何按键命令：ADR 0012 与选项 P。

## 8. 证据索引（git 外）

- 探针目录：`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/quote-ws-dec13/`。`inventory.spec.ts` 与 `playwright.config.ts` 是几何盘点；`geometry-1200.json` 是读数；`tree-probe.mjs` 是语法树归属；`cmd-probe.ts` 是命令结果；`scan-fixtures.mjs` 是视觉 fixture 扫描；`fixture.md` 与 `forms.json` 是合成输入；`cm-spec-0.31.2.txt` 是 CommonMark 规范副本。
- 复跑：先 `vite build --outDir /tmp/lumir-probe-quote-ws-dec13/dist` 与 `vite preview --port 4391`（用主仓 `node_modules/.bin/vite`，cwd = 本 worktree），再在探针目录执行 `./node_modules/.bin/playwright test -c playwright.config.ts`。探针目录的 `node_modules` 是指向主仓 `tests/visual/node_modules` 的软链。
