# Design: show-list-leading-whitespace-dec12

## 0. 给 Alex 的两段话

改什么：列表项下面的续行（内容属于某个列表项、但本行没有 `-` / `1.` 的行）如果行首有空格或 tab，今天编辑器把它们藏起来、再把文字推到该项的正文列。改后这些空白一律显示，编辑器只把每个空白画得宽一点或窄一点，让「源码里第几列」对应到「屏幕上的哪个位置」：写在项正文起点那一列的文字仍和项正文对齐，写得靠左的就落在左边，写得靠右的就落在右边。

你会看到的不同：标准写法（包括按 Enter 续行时编辑器自己写的缩进）看起来与今天完全一样；只有手写或删改出来的「不标准」缩进，从「被吸到正文列」变成「如实显示」。光标在这些行首时画在行的最左边，Ctrl-F 一格一格走过空白，删一个空格文字就左移一格，选中时空白一起高亮。引用 / callout 里的列表、列表项里的代码块这次都不动。

## 1. 根因与探针证据

- 现行判定：`src/preview/lists.ts` 的 `listLineInfo` 给出 `rendered = first || (body && indentAfterQuotePrefix(line.text) > 0)`（第 72 行）。`rendered` 为真的非首行由 `listLineRender` 返回 `hidden = [line.from, line.from + offset)`（第 350 行），`build()` 对它加 `Decoration.replace({})` 并挂 `cm-lp-list-line` + `--lp-list-body`（第 1421–1437 行）。行首空白因此不进 DOM，光标在第 0 列与第 c 列画在同一 x。
- `lists.md` 的 L1 / L2 正是按「行首有没有源码空白」分叉；已知边界第 1 条登记了 1–3 空格的 lazy 行落进 L2。
- 探针（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/list-whitespace-grid-probe-dec12/README.md`，全部读数来自 WKWebView，窗口 1200×800，devicePixelRatio 2）：
  - 现状构建：3 空格行第 0 列与第 3 列的光标 x 为 407.1 / 406.9px，Ctrl-F 从第 0 列一步跳到第 3 列；行首 Ctrl-D 后文字 x 不变（407.17 → 407.17）。
  - 方案 A 构建：45 个停靠点 head 全对；绘制光标与元素矩形的偏差 −1.04 ～ −0.09px（44/45 ≤ 1px），偏差来自 WKWebView 对 `coordsAtPos` 的整数截断，现状构建同样存在；134 次真实单击全部落在最近列边界；三档深度标准缩进偏差 0.00 / −0.01 / −0.01px；软折行第 2、3 屏行 = 本项正文 444.69px。
  - 坑：canvas `measureText(" ")` = 3.984px，页面实测 3.7875px（每个空格差 0.2px）；`tab-size:0` 下 tab 仍有约 3.98px 自然宽；WKWebView `coordsAtPos` 整数截断；`run.mjs --keep-app` 的 dev server 在 runner 退出后死亡。
  - 探针没测：IME、引用 / callout 内的续行、极窄窗口下的空白内折行。

## 2. 几何合同（方案 A）

### 2.1 适用行与记号

**项内段落行**：md 模式下同时满足：(1) 不是项首行；(2) 行首到首个非空白字符之间没有 `>`，且语法树祖先链上没有 `Blockquote`；(3) 首个非空白字符经 `resolveInner` 向上先遇到 `Paragraph` / `Task`、再遇到 `ListItem`，途中没有 `FencedCode` / `CodeBlock` / `HTMLBlock` / `Table`（与现行 `listLineInfo` 的上溯同一份）。包括真续行、任意缩进的 lazy 续行（c = 0 也算，由公式自然落在行首）、项内第二段及以后的段落行。

| 记号 | 定义 |
|---|---|
| I | 所属项：上溯遇到的最内层 `ListItem` |
| c | 本行行首空白的列数，tab 从行首按 4 列制表位展开（CommonMark §2.2） |
| k | I 的 marker 行正文起点列：该行被 marker widget 替换的源码区间（行首缩进 + marker + 任务框 + 其后全部空白，即现行 `listLineRender` 的 `hidden.to`）的列宽；marker 行没有正文时取 marker（含任务框）终点列 + 1 |
| B | I 所属组的 `group.body × u`：I 的 marker 行正文首字符相对正文左缘的 x |
| u | 该组深度档的网格单位（`lists.ts` 第 884–887 行测的「0」宽；深度 > 3 取第 3 档） |
| X(j) | j ≤ k：j × B / k；j > k：B + (j − k) × u |

k 的取法与上游命令写出的缩进逐一核对过（本机用仓内 `@codemirror/lang-markdown` 实测，脚本 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/ws-proposal-dec12/tree-probe*.mjs`）：续行行尾按 Enter，上游写出的新行缩进 `1. ` → 3、`- ` → 2、`- [ ] ` → 6、`1.  ` → 4、`10. ` → 4，都等于 k；Backspace 把新任务项转成续行写 6 个空格。因此编辑器自己产出的续行恒为 c = k。

### 2.2 数值（WKWebView 实测单位，正文 15px：u1 = 8.391、u2 = 8.112、u3 = 7.837px）

| 所属项 | k | B | c = 0 | c = 1 | c = k − 1 | c = k | c = k + 1 | 一个 tab 起首 |
|---|---|---|---|---|---|---|---|---|
| 深度 1 ol `1. ` | 3 | 3u1 = 25.17 | 0 | 8.39 | 16.78 | 25.17 | 33.56 | 4 列 = 33.56 |
| 深度 1 ul `- ` | 2 | 2u1 = 16.78 | 0 | 8.39 | 8.39 | 16.78 | 25.17 | 4 列 = 33.56 |
| 深度 2 ul（`  - `） | 4 | 5u2 = 40.56 | 0 | 10.14 | 30.42 | 40.56 | 48.67 | 4 列 = 40.56 |
| 深度 2 ol（`   2. `，Alex 现场的 `bb`） | 6 | 7u2 = 56.78 | 0 | 9.46 | 47.32 | 56.78 | 64.89 | 4 列 = 37.85 |
| 深度 3 ul（`    - `） | 6 | 8u3 = 62.70 | 0 | 10.45 | 52.25 | 62.70 | 70.54 | 4 列 = 41.80 |

深度 1 的标准 marker 恰好 B / k = u（显示宽 = 源码宽），所以深度 1 上方案 A 与「每列 1 单位」重合；深度 ≥ 2 时显示正文列比源码正文列多 1 个单位（2026-12-02 的嵌套增量裁决），B / k > u，前 k 列每列宽一些。探针在深度 3 量到 B / k = 10.45px、u = 7.84px（README 第 13 行），与上表一致。

### 2.3 连续性核对（对应方向第 4 条）

**事实更正**：方向第 4 条把 lazy 行描述为「不属于任何列表项的段落续行」。CommonMark 的 lazy 续行属于它所接续段落所在的列表项。lezer 实测：Alex 现场 `1. A` / `   1. a` / `2. B` / `   1. b` / `   2. bb` / ` C` / `4. D` 的第 6 行解析链为 `Paragraph < ListItem(2. bb) < OrderedList < ListItem(2. B) < OrderedList < Document`；`- a` 下接 `x`（c = 0）同样在 `ListItem` 里。所以 lazy 行有所属项，按该项的映射走：

- 同一所属项内，X 对 c 是**一条连续、严格递增**的函数：c = 0 落在行首（与修订前 L1 相同），0 < c < k 按 B / k 每列，c = k 恰为 B，c > k 每列 u。lazy 行（c < k）与真续行（c ≥ k）之间没有分支、没有跳变，在 c = k 处连续。
- Alex 现场的 ` C`：所属项 `bb`，X(1) = 56.78 / 6 = 9.46px。探针方案 A 构建实测 391.45 − 382 = 9.45px。「列数 × 顶层单位」给出 8.39px，两者差 1.07px，肉眼基本不可分。
- 「所属项为空」的行只剩**不在任何列表项里的普通段落**，例如 `- a` 下隔一个空行写 ` x`（c = 1 < k = 2，CommonMark 下它离开了列表，lezer 实测解析链 `Paragraph < Document`）。这类行不是列表行，今天按普通段落渲染、空白按自然宽可见（3.79px / 列），原则已满足。它与 lazy 行之间的差别是结构差别：

| 源码 | 所属项 | 今天 x | 改后 x（裁决 1 = A） | 裁决 1 选项 B（列数 × u1） |
|---|---|---|---|---|
| `- a` / `x` | a（lazy） | 0 | 0 | 0 |
| `- a` / ` x` | a（lazy） | 16.78 | 8.39 | 8.39 |
| `- a` / `  x` | a（真续行） | 16.78 | 16.78 | 16.78 |
| `- a` / 空行 / ` x` | 无（普通段落） | 3.79 | 3.79 | 8.39 |
| `- a` / 空行 / `  x` | a（第二段） | 16.78 | 16.78 | 16.78 |
| `- a` / `  - b` / `  x` | b（lazy，c = 2 < k = 4） | 40.56 | 20.28 | 20.28 |
| `- a` / `  - b` / 空行 / `  x` | a（第二段，c = k = 2） | 16.78 | 16.78 | 16.78 |

结论：lazy 行与项内续行连续、合理；需要裁的只剩表中第 4 行这类「普通段落」，见 裁决 1。最后两行说明同形源码会因有无空行落在不同的项上，x 差 3.5px——这是语法树归属的真实差异，今天的差异更大（40.56 vs 16.78）。

### 2.4 任务项的 k（裁决 2）

已采纳 T1：k 取任务框之后（`- [x] ` = 6，`100. [x] ` = 9），与 2.1 的上游实测一致，也是探针实现（`lists.ts` 探针分支第 1462–1465 行）的口径。T1 下按 CommonMark 内容列手写的任务续行会左移：`- [x] Bullet completed` 下接 2 空格续行，B = 5.5u1 = 46.15px，X(2) = 15.38px（今天 46.15px）。

### 2.5 tab

tab 占它在 4 列制表位上展开的全部列，跨越 [X(j), X(j + n)]，n = 4 − (j mod 4)。tab 可能跨过 k（例如 `- a` 下的 `\tcont`：j = 0、n = 4、k = 2，tab 宽 = X(4) − X(0) = B + 2u）。实现上一个 tab 是一个字符，宽度一次设定，不拆分。

### 2.6 边界（本 change 不动，保持修订前渲染）

- **引用 / callout 相关行**（Non-goal a）：行首有 `>` 前缀，或祖先链上有 `Blockquote` 的列表行；以及列表项里的引用 / callout 行（`  > q` 的 `>` 之前缩进）。判断依据：这些行的空白隐藏受「Markdown 渲染保真」(j) 的容器前缀口径约束，`>` 前后的空白在同一行上耦合（`>` 后哪个空格算标记要先由引用 change 定）；只放开 `>` 前或只放开列表缩进，会在同一行上出现「一半可见、一半隐藏」。边界判据只读行文本与语法树，与光标无关。
- **列表项里的非段落块**（Non-goal c）：`listLineInfo` 上溯在 `FencedCode` / `CodeBlock` / `HTMLBlock` / `Table` 处停止的行，以及上溯不经 `Paragraph` / `Task` 的标题等行。它们今天要么由块包装器按容器前缀隐藏（光标驻留时显露），要么按自然宽显示。
- **只含空白的行**（Non-goal d）：`listLineInfo` 给 `offset = -1`，今天不装饰；lezer 对这类行不给 `ListItem` 归属（实测 `1. a\n   cont\n   ` 的末行解析为 `Document`），没有可用的所属项。
- **所属项为空的普通段落**：见裁决 1（已裁 A），不动。

## 3. 实现方案（评审 r1 后重做；探针的字距手段只保留几何口径）

1. **判定**：`listLineRender` 对项内段落行不再返回 `hidden`，改返回 `indent`（行首**ASCII** 空白区间：只认 U+0020 与 tab，U+3000 / NBSP 是正文，评审 r1 P2-1）。判定仍只在 `lists.ts` 一处；`listHiddenRangeAt` 与 `listContentStartAt` 读 `hidden`，自动不在这些行上命中，`src/editor.ts` 不改代码。引用边界：行首扫描越过了 `>` 或所属项祖先有 `Blockquote` 的行走原 `hidden` 路径不变。
2. **k 的计算**：取所属项 marker 行跑同一份 `listLineRender`，用其 `hidden.to` 的列宽（`itemBodyColumn`）；marker 行没有正文时按 2.1 补 1。
3. **装饰（评审 r1 后的手段）**：行首空白字符本身**不加任何宽度样式**，按自然宽排版；每个字符两侧各插一个零长度、不可编辑、无文本的定宽间隙 widget（`WhitespaceGap`，`display: inline-block; height: 0`），两半之和 = 该字符目标列宽 − 实测自然宽；tab 另加 `tab-size: 0` 把自身宽度归零（chromium 0、WebKit 约 4px，实测扣除）。间隙宽度按布局单位 1/64px 量化、按累计目标边界求差，列边界误差不随字符数累计（量化前 chromium 在 k = 4–8 时累计偏 0.11–0.16px）。间隙的 `coordsAt` 横向取对应边、纵向取本行正文文本盒（C1，与 `ListMarker.coordsAt` 同一口径）；`ignoreEvent` 返回 false，点击左半间隙落到左边界、右半落到右边界。行装饰 `cm-lp-list-ws` 写 `--lp-ws-indent = X(c)`，`padding-inline-start: X(c); text-indent: −X(c)` 悬挂，软折行屏行落在 X(c)；这些行**不**挂 `cm-lp-list-line`。
   - **为什么不用字距（探针口径）**：字距加在文本节点上，浏览器把光标处的新键入 / IME 候选写进光标前的文本节点（chromium 与 WebKit 的编辑规范化都取上游位置），候选继承字距被拉宽（评审 r1 P2-2 的 chromium 复现：`shi` 36.13px vs 自然 19.69px）。不可编辑的间隙挡在每个列边界上，上游规范化越不过它，候选落进其后的无样式文本节点（chromium CDP 组合与两引擎 `execCommand('insertText')` 对照实验，`.local/missions/show-list-leading-whitespace-dec12/`）。
   - **为什么不用长度型 `tab-size`（第一版的错误论断，已改正）**：第一版写「tab 停位从行盒起点量、悬挂缩进不改变停位」——不成立。CSS 的 tab 停位从块容器的**内容边**量，悬挂缩进把内容边推到 X(c)，停位落在 X(c) + m·T；只在 tab 是最后一个行首空白时碰巧正确，tab 后还有空白（`\t `、tab 缩进嵌套下 c = k 的 `\t  `）时必然错位（评审 r1 P1-1，两引擎复现）。第一版的对照实验只测了 tab 在末位的形态，所以没有暴露。
4. **测量**：量具在构造时挂到 `scrollDOM` 下（不在 `contentDOM` 里），内容是 20 组「零宽 inline-block + 空格」与 20 组「零宽 inline-block + `tab-size: 0` 的 tab」，量的是与渲染同一上下文、逐盒取整后的自然宽。`requestMeasure` 的 read 段只读；量具字体与正文不一致时由 write 段同步并重测（评审 r1 P3-4）。
5. **首帧**：`units` 未就绪时 `build()` 整行跳过，与修订前一致。
6. **IME**：组合期列表装饰冻结（L6）照旧覆盖间隙 widget。正文起点组合：候选从 X(c) 起、按自然宽（chromium CDP 已证）；行首空白内部组合：候选写进其后一个空白字符的文本节点，起点在该列前半间隙之后，提交后按新的行首空白重排（lists.md 已知边界 7）。WKWebView 原生 IME 的读数归 tasks 2.1 人工现场。
   - **WKWebView 系统拼音真实顺序（2026-12-13，tasks 2.1，P2 行首空白第 1 列，`editorWitness` 记录，`.local/acceptance/2026-12-13/999n-ime-manual-p2-tmp/editor-witness/`）**：记录到的——组合期每个字母一次 `compositionupdate` + `insertCompositionText`，事务 `input.type.compose.start` / `input.type.compose` 逐字符增文，选区覆盖候选；提交是 `deleteCompositionText`（删空整段候选）→ `insertFromComposition`「是」→ `compositionend`，其后事务无文档改动；候选按自然宽、提交后「是」从 X(1) 起。P1 正文起点的组合 / 提交 / 一次撤销只有 `layoutProbe` 与 AX 读数留存（事务序报告未留存），其事务序按同路径**推断**与 P2 相同。
7. **性能**：每个行首空白字符 2 个 widget（加 CM 的 widgetBuffer），只在可见区构建（ADR 0002 §6）。
8. 不改 `src/enter-indent.ts`、`src/editor.ts` 的命令层与 `src/keys.ts`。

## 4. 行为变化面与风险（每条附验证方式）

| # | 面 | 变化 | 验证 |
|---|---|---|---|
| 1 | 非标准缩进续行的位置 | 从「吸到正文列」改为 X(c) | chromium 属性测试（§5.2）；WKWebView 几何读数（§5.4） |
| 2 | 光标停靠 | 行首空白每列一个停靠点；光标在行首画在左缘 | `cursor-motion.spec.ts` 改写；真机新场景（§5.4） |
| 3 | 水平移动原子步（L5） | 这些行上取消；Ctrl-F / → 逐字符 | 单测 `listHiddenRangeAt` 在这些行恒 null；`cursor-motion.spec.ts`；真机 Ctrl-F / B 逐格读数 |
| 4 | 行首删除 | Ctrl-D / Delete / ⌃H 删一个空白，文字可见地左移一格 | chromium 断言 X(c) → X(c − 1)；真机场景读数 + 落盘字节 + 一次撤销 |
| 5a | 行首空白内部的 Enter / Backspace（评审 r1 P3-2，新可达位置） | 沿用上游：Backspace 在光标前 ≥ 2 列空白时一次删到上一级缩进（看得见一次删几个）、1 列时删 1 个；Enter 在其前插空行并把本行重写为续行缩进 | 单测钉住实测结果（`list-leading-whitespace-dec12.test.ts`），写进 lists.md L1 (g) |
| 5 | 文字起点的 Backspace | 不变：上游 `deleteMarkupBackward` 一次删到上一层内容列（实测 `1. a` / `   cont` → `cont`；`- a` / `      cont` → 2 空格；嵌套 6 → 3；c < k 的 lazy 行不接管、删一个字符） | 单测钉住上游结果；chromium 断言删后 x = X(新 c) |
| 6 | Enter 续行 | 不变：写 k 个空格，新行键入后正文 x = B | 单测（真 lezer + 上游命令）；chromium；回扫真机 59 / 269 |
| 7 | L6 输入闸门 | 这些行不再是列表内容起点；普通输入与 IME 走普通文本路径 | 单测 `listContentStartAt` 在这些行恒 false；chromium CDP 组合矩阵（§5.2）；**真机真实输入法探针先行**（REVIEW.md「输入法（IME）相关设计从合成事件出发」条），回扫真机 271 |
| 8 | IME 候选宽度 | 评审 r1 在 chromium 复现了第一版的候选被拉宽；改为间隙 widget 后候选按自然宽，正文起点组合从 X(c) 起；行首空白内部组合时起点在前半间隙之后、提交后重排（已知边界 7） | chromium CDP 组合断言（组合中宽度、起点、其后字符紧接）+ 反向必红；WKWebView 原生归 tasks 2.1 人工 |
| 9 | 选区与复制 | 行首空白进入选区高亮（行首第一个字符前的半个间隙不着色，观感边界）；复制内容不变（今天复制也取源码，含空格） | chromium：选区矩形覆盖 [0, X(c)]、剪贴板文本 = 源码切片 |
| 10 | 鼠标点击 | 落到最近列边界 | 探针 134/134；chromium 点击 1/4、3/4 格；真机新场景抽样 |
| 11 | DOM / AX 文本 | 续行的 `AXTextArea.value` 与 DOM 文本含行首空白 | 回扫全部 `editor: has/not` 断言里含续行的真机场景（§5.4） |
| 12 | tab 缩进 | tab 按 4 列；depth 1 ul 下 `\tcont` 右移 2u；tab 缩进的嵌套列表 c = k 写法（`\t  `）对齐项正文 | 属性测试的 tab 维度（tab 非末位 / 多 tab / 交错 / tab 嵌套，chromium + webkit-realua）；真机 120w 第 33–34 行 |
| 13 | 任务项 | 按 裁决 2 | 属性测试的任务维度；`lists.spec.ts` 对 mixed.md 的对齐断言改写 |
| 14 | 软折行 / 窄栏 | 屏行落在 X(c)；`white-space: break-spaces` 让行首空白本身是折行机会，极窄栏可能出现只含空白的首屏行 | chromium 1280 / 640 / 320px；320px 下若首屏行只有空白，记为已知边界（今天隐藏时不会出现） |
| 15 | 引用 / callout 内列表 | 不变 | `quote-list-geometry.spec.ts`、`render-quote-list.spec.ts` 原样全绿（回归） |
| 16 | 字号 / 字体切换 | 空格自然宽随字体变，必须重测 | chromium：32px 档与改 `font_family` 后重读 X(j)；反向：固定用初次测量值 ⇒ 断言红 |
| 17 | undo / dirty / 保存 | 不变（只改渲染） | 现有 L6 / L7 测试原样绿；新场景落盘字节 |

## 5. 测试计划

### 5.1 单测（真 lezer）

- `tests/unit/list-lazy-continuation.test.ts`：输入分布 = 列表类型 {ul `-*+`, ol `.` `)`, 任务} × 深度 {1, 2, 3, 4} × c ∈ {0, 1, k − 1, k, k + 1, k + 3, tab, 空格 + tab} × {紧邻, 隔空行（第二段）} × {顶层, 引用内}。断言：顶层项内段落行 `hidden === null`、`indent` 端点 = 行首空白；引用内同形行 `hidden` 与修订前逐值相同；项首行 `hidden` 矩阵（现有 `HIDDEN_CASES`）不变，删去「真续行整段藏」一格并改为反向断言。k 的计算对拍一个独立模型（只读文本 + 树，按 2.1 算列宽），不从生产输出反抄。
- `tests/unit/list-content-start.test.ts`：项内段落行任意位置 `listContentStartAt` 为 false；项首行、裸 marker、setext 候选不变。
- 上游命令钉住：Enter 续行写 k 个空格、Backspace 在文字起点的删除结果（§4 第 5、6 行的实测值）。

### 5.2 chromium 属性测试（新 spec，结构断言，无像素基线）

- 生成器扫：ul / ol（1 位、2 位、3 位编号）/ 任务 × 深度 1–3 × c ∈ {0, 1, k − 1, k, k + 1, k + 3, 1 tab, 空格 + tab} × {紧邻, 第二段} × {短行, 软折行长行} × 栏宽 {1280, 640}；另含 Alex 现场整段、裁决 1 的普通段落对照行、引用内同形行。
- 几何读法：每个间隙 widget 的元素矩形（前半左缘 / 后半右缘 = 列边界）、首个正文字符的 Range 矩形左缘、行内各屏行左缘（逐屏行取首字符矩形，含折到行首的空格），全部减正文左缘。断言 |读数 − X(j)| ≤ 0.5px；c = k 的「修订前读数」以同一渲染里的项正文列 B（marker 盒右缘）**代理**（修订前 c = k 的正文就落在 B，原理等价），**未**另在 master 构建上对拍读数（评审 r1 P3-1，如实写明）；c = 0 对拍顶层段落首字符。320px 栏宽用同一生成器的子集文档（ul / tab 嵌套 / 任务，深度 ≤ 2、短填充；整篇文档在 320px 下折到 7 万多像素高，超出可渲染视口）。
- 结构断言：行首空白在 DOM 中可见（文本节点存在、每个字符两侧各一个间隙 widget、列号连续）；这些行无 `cm-lp-list-line`、有 `cm-lp-list-ws`；光标放到该行任意位置后几何不变（L3）。
- 交互：Ctrl-F / Ctrl-B 逐格、Ctrl-D 行首、点击 1/4 与 3/4 格、选区矩形、剪贴板文本；CDP `Input.imeSetComposition` 在 c = k 的正文起点与行首空白内部各组合一次，断言文档、选区、提交后正文首字符 advance 等于自然宽。

### 5.3 反向必红（每条两次读数进证据）

- 把项内段落行退回 `hidden` 路径 ⇒ 非标准缩进行的几何断言与「空白可见」断言红。
- 空格自然宽偏 0.2px（WKWebView 上 canvas 与 DOM 的实测差）⇒ 6 空格行累计偏差约 1.2px，几何断言红。直接改用 canvas 值在 chromium 与 Playwright WebKit 上测不出差（两者 canvas 与 DOM 的空格宽一致），该差异只在真机 WKWebView 上，归真机几何读数。
- tab 停位算错（不按 4 列制表位求跨列）、不扣 tab 自然宽（WebKit）、宽度不量化、退回第一版实现（字距 + 长度型 tab-size）、给空白字符加回字距（组合候选被拉宽）⇒ 对应断言红（读数见 tasks 4.5 / 8.x）。
- 去掉负 `text-indent` ⇒ 软折行屏行断言红。
- k 改用 CommonMark 内容列（或反之，视 裁决 2 结果）⇒ 任务维度红。
- 恢复续行的原子步（让 `listHiddenRangeAt` 对这些行返回区间）⇒ Ctrl-F 逐格断言红。
- 字体切换后不重测 ⇒ 32px 档几何红。
- 变异实验一律走 `scripts/visual/mutation-check.sh`（REVIEW.md「断言等价于子串」条的 2026-12-12 证据）。

### 5.4 真机验收（WKWebView）

- **新增场景**（建议编号沿 12x 族，如 `12f-list-leading-whitespace-dec12`）+ 合成 fixture（复用探针 fixture 的形态：Alex 现场、0 / 1 / 3 / 6 空格与 tab、第二段、三档深度、软折行长行、中文续行）。步骤：Ctrl-F 逐格（每步读 head 与绘制光标）、行首 Ctrl-D 后读正文 x 并 ⌘S 判落盘字节、⌘Z 判复原、Enter 续行后键入判 c = k、Alex 现场两次 Ctrl-D 复现路径。
- **几何读数通道**（实现期落地为既有 `layoutProbe` 的可选 `indent` 参数，复用其注入与端点；光标取元素矩形中线——CM 光标 margin-left −0.6px）：原计划新增一个只读探针（照 `layoutProbe` / `editorWitness` 的模式：只在验收实例的 Vite dev server 注入，`LUMIR_ACCEPTANCE_PORT` + 专用开关，`apply: "serve"`，不 dispatch、不改选区与文档），读法移植探针分支的 `scripts/acceptance/driver/probe-grid-driver.mjs`：**取 `cm-lp-ws` 元素矩形与首字符 Range 矩形，不用 `coordsAtPos`**（WKWebView 对多数文本 run 的 `coordsAtPos` 做整数截断，探针实测 407 vs 元素矩形 407.17）。绘制光标的判据放宽到 ≤ 1.1px（与现状同源的截断误差，探针 44/45 ≤ 1px、最大 −1.04px）。
- **回扫既有场景**（改 L5 / L6 语义，按 workflow「改权限 / 闸语义」同理逐条核对期望，不只新增）：`120-list-lazy-continuation-indent`（c = 0 路径，预期不变）、`255-list-caret-navigation-oct29`（L5）、`271-ime-list-composition-wkwebview`（L6）、`888-list-line-indent`、`893-list-marker-renumber-indent`、`894-list-edit-continuity-dec05`、`895-list-marker-separator-dec05`、`153-ordered-list-auto-mode`、`158-ordered-list-enter-no-duplicate-marker`、`269-list-enter-indent`、`43-list-tab-indent`、`59-enter-auto-indent`、`100-empty-line-editing`、`261-native-widget-deletion`；凡 `editor: has/not` 断言覆盖续行文本的，按第 11 行（AX 文本含行首空白）改准。

### 5.5 视觉基线预判

- 扫描（`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/ws-proposal-dec12/scan-all.mjs`：对 `tests/visual/scenes` 的字符串字面量与 `tests/visual/fixtures` 的 `.md` 用真 lezer 列出项内段落行的 c 与 k）结果：带 c ≠ k 的项内段落行只出现在 `tests/visual/fixtures/lists/mixed.md` 第 6 行（c = 5, k = 9，任务）与第 18 行（c = 2, k = 6，任务），消费者 `lists.spec.ts` 与 `markdown-editing-stability.spec.ts` 都没有 PNG 基线——变的是 `lists.spec.ts` 第 52 行的对齐断言（裁决 2 决定改法）。
- 有 PNG 基线、含 c = k 项内段落行的：`render-codeblock.spec.ts`；其余 PNG 基线 spec 的 fixture 里没扫到项内段落行。按合同这些像素应不变（标准缩进逐值相同；间隙宽度按 1/64px 量化后列边界误差 ≤ 1/128px）。
- 字符串拼接生成的 fixture 扫描不到，因此 tasks 要求：对**所有**含列表的 PNG 基线 spec 跑 `scripts/visual/run.sh --stale-check <spec>`（零容差只读），非零退出逐张看差异图；任何差异都不 `--update`，截图交 Alex 过目（基线更新是人肉裁决点）。

## 6. `docs/specs/lists.md` 修订稿（随实现提交，逐条说明）

> 已落地：以 `docs/specs/lists.md` 现文为准。下面是提案期草稿；评审 r1 后 L1 (a)(e) 改写、新增 (f)（输入 / IME）与 (g)（行首空白内部 Enter / Backspace）、术语补「行首空白只认空格与 tab」、L6 组合期装饰款与已知边界 5–7 已在文件里改，草稿不再逐字同步。

仓库惯例是 `lists.md` 随实现 PR 一起改，这里给出替换后的原文。未列出的条款（L4、B1–B4、L7、L8、L9、L10、N1）不改。

### 6.1 「适用范围」：把「该行的行首」一条换成下面三条

```
- **该行的行首**：行首空白列数 c 从 0 到 ≥ k + n（k 见术语），含纯空格、单个 tab 与空格 / tab 混排
  （tab 按 CommonMark §2.2 从行首展开到 4 列制表位）；
- **容器**：顶层 vs 引用 / callout 内（后者不在 L1 内，见已知边界）；
- **行长**：单屏行 vs 软折行。
```

### 6.2 「术语」：保留「项首行」，其余替换为

```
- **项内段落行**：不是项首行、行首到首个非空白字符之间没有 `>` 且语法树祖先链上没有 `Blockquote`、
  首个非空白字符被语法树解析进某个 `ListItem` 的 `Paragraph` / `Task` 的行。所属项 I = 最内层的那个
  `ListItem`。按 CommonMark，它包括真续行、lazy 续行（缩进不足项内容列、接续上一行段落的行，
  c = 0 也算）与项内第二段及以后的段落行。真续行与 lazy 续行的区分只剩语法意义，L1 的几何不按它分叉。
- **c / k / B / u / X(j)**：c = 本行行首空白列数；k = I 的 marker 行正文起点列（marker widget 替换的
  源码区间——行首缩进 + marker + 任务框 + 其后全部空白——的列宽；marker 行无正文时取 marker 终点列 + 1）；
  B = I 所属组的 `group.body × u`；u = 该组深度档的「0」宽（深度 > 3 取第 3 档）；
  X(j) = j × B / k（j ≤ k），B + (j − k) × u（j > k）。
```

### 6.3 L1 / L2 → 合并后的 L1，L2 只留项首行一款

旧 L1（lazy 行落在正文左缘）与旧 L2 第一款（真续行藏空白、落在项正文起点）合并为下面的 L1；旧 L1 的「容器内」段落改由已知边界承接。旧 L2 第二款（项首行不变）保留为 L2。

```
### L1 — 项内段落行的行首空白可见，按列映射显示（change show-list-leading-whitespace-dec12）

**任意**项内段落行（列表类型 × 嵌套深度 × c × 是否与项隔空行 × 是否软折行），live preview SHALL：

- (a) **可见**：行首空白的每个字符作为可编辑文本渲染，MUST NOT 被 replace 装饰覆盖，MUST NOT 宽度为 0；
  第 0..c 列的每个列边界都是一个光标停靠点。
- (b) **列几何**：第 j 列边界（0 ≤ j ≤ c）相对正文左缘的 x = X(j)，正文首字符 x = X(c)；一个 tab 占据
  它展开的全部列。容差：元素矩形读数 ≤ 0.5px。
- (c) **软折行**：该行第 2 个及以后屏行的左缘 = X(c)（≤ 1px）。
- (d) **回归**：c = k 与 c = 0 的正文首字符 x 与修订前逐值相同（≤ 0.1px）。c = k 覆盖上游 Enter 续行
  写出的全部缩进（`1. ` → 3、`- ` → 2、`- [ ] ` → 6、`10. ` → 4）；c = 0 即修订前 L1 的 lazy 行。
- (e) **手段**：对齐 MUST 只通过改变这些空白字符自身的显示宽度实现（字距、tab 宽、行级悬挂缩进），
  MUST NOT 用「隐藏字符 + `--lp-list-body` 内距」平移文本。

所属项为空的行（不在任何列表项里的普通段落）不是列表行，不在本条内，按普通段落渲染、行首空白保持
自然宽度（Alex 2026-12-12 裁决 1 = A）。

### L2 — 项首行的渲染不变

**任意**项首行（marker 行）SHALL 保持标记渲染（marker 换 glyph / 有序编号、悬挂缩进、marker 前的行首
缩进与 marker 后的空白一并替换），其 marker 盒、正文与折行几何 MUST NOT 因 L1 改变。
```

### 6.4 L3：保留，补一句为什么在新规则下自然成立

```
### L3 — 几何与光标位置无关

L1 / L2 的几何 MUST NOT 依赖光标 / 选区是否在该行上：同一文档在「光标在该行上（含行首空白内部）」与
「光标在别处」两种状态下，该行每个列边界与正文首字符的 x MUST 相同。项内段落行没有显露态，装饰
只由源码列与所属项决定，本条在 L1 下自然成立；仍须属性测试钉住（光标进入该行后复测）。
```

### 6.5 L5：改写适用面

```
## L5 — 列表的隐藏源码区间是水平导航的一个原子步（M795；change show-list-leading-whitespace-dec12 改写）

**任意**带隐藏源码区间的列表行——项首行（行首缩进 + marker + 任务框 + 尾随空白）、带分隔空白的裸
marker 行编辑态（标记段）、引用 / callout 内的列表行（容器前缀与其后缩进，见已知边界）——渲染层隐藏的
源码区间 MUST 恰好是水平导航当作**原子步**跨过的区间，两者 MUST 取自同一份判定（`listLineRender`）。
活动无空格真空项是 B1 的原文例外：没有 hidden 区间，也没有原子步。

- 区间端点 = 渲染层 `Decoration.replace` 覆盖的范围；多藏或少藏一个字符都违反本条。
- 水平移动（`←` / `→`、`⌃B` / `⌃F`）的落点 MUST NOT 停在区间内部；落在内部时钳到移动方向一侧的可见边界。
- **项内段落行（L1）没有隐藏区间**，MUST NOT 有原子步：每次水平移动跨过一个字符（一个空格或一个 tab），
  从行首到正文起点要按 c 次（tab 计 1 次），反向对称；裸 marker 行不在编辑态、活动无空格真空项同理。
- 文档字节不变（L4 照旧）。

**边界归 C1**：列表行上的光标矩形高度 = 该行正文文本的行盒（`docs/specs/editor-caret.md` C1）。
```

### 6.6 L6：改写「适用范围」段与「组合期装饰稳定」款的首句，其余各款不变

```
**适用范围**：未被用户单字符键位覆盖的默认文本输入路径；空光标位于项首行的 `listLineRender.hidden.to`、
**带分隔空白**的裸 marker 行编辑态的内容起点，或段落后 `- ` 触发 setext 与列表解析切换时的内容起点。
显式例外：活动无空格真空项与段落后无空格 marker 行（change require-list-marker-separator-dec05）；
**项内段落行（L1）上的任何位置，含正文起点 X(c)**（change show-list-leading-whitespace-dec12：这些行
没有隐藏源码，与普通段落同为普通文本，普通输入与 IME 组合的更新 / 删除 / 提交 MUST 走原生 / 普通文本
路径，MUST NOT 被本闸门接管）。普通 `insertText`、IME 组合更新、组合中删除与组合提交走同一合同，不按
列表类型、项序号、字符或 DOM/AX 形状分叉。
```

「组合期装饰稳定」款首句改为：

```
- **组合期装饰稳定**：从 compositionstart 到 compositionend，列表装饰（含 L1 的行首空白字距装饰与
  行级悬挂）SHALL 保持组合前的 DOM 形态，……（以下原文不变）；组合提交后新正文字符 MUST NOT 带
  行首空白的字距。
```

### 6.7 「证伪方式（L1–L6 属性测试口径）」：替换第 1–4 条

```
对「列表类型 × 嵌套深度 1–3+ × 行首列数 c（0 / 1 / k − 1 / k / k + 1 / k + 3 / tab / 混排）× 是否隔空行 ×
是否软折行 × 顶层 / 引用内」逐个取样：

1. **几何**（chromium，新属性测试 spec）：取每个行首空白装饰段的元素矩形与首字符 Range 矩形，
   断言 L1 (b)(c)(d)；把光标移进该行行首空白与正文起点复测，断言 L3。几何读数一律用元素 / Range
   矩形，不用 `coordsAtPos`（WKWebView 会把后者截成整数）。
2. **归属与区间**（单元，`tests/unit/list-lazy-continuation.test.ts`）：真 lezer 解析同一分布，断言项内
   段落行 `hidden === null`、`indent` = 行首空白区间、k 与独立模型一致；引用内同形行与项首行的
   `hidden` 与修订前逐值相同。
3. **反向验证**：把项内段落行退回 `hidden` + `--lp-list-body` 路径，几何与可见性断言 MUST 变红；把
   空格自然宽改用 canvas 读数，6 空格行 MUST 变红；恢复后全绿。
4. **L5 区间与导航**：单元断言 `listLineRender` 的隐藏区间矩阵（项首行 / 裸行 / 引用内）与
   `listHiddenRangeAt` 在项内段落行恒 null；`tests/visual/scenes/cursor-motion.spec.ts` 用真实按键
   断言项首行「一次到位」与项内段落行「逐字符」两种形态。反向：给项内段落行恢复区间后逐字符断言红。
```

第 5 条（L6）补一句：「另断言项内段落行任意位置 `listContentStartAt` 为 false，组合提交后正文首字符
advance 等于自然宽」。

### 6.8 「与实现的关系」：第 3 条改写

```
- 真机行为层（`scripts/acceptance/scenarios/120-*.md` 与 change show-list-leading-whitespace-dec12
  新增的场景）判**文档终态**与**屏幕几何**：精确 x 由只读几何探针取元素矩形（不用 `coordsAtPos`），
  绘制光标允许 ≤ 1.1px 的 WKWebView 整数截断误差（修订前同样存在）。
```

### 6.9 「已知边界」：整节替换

```
1. **容器内的列表续行**：引用 / callout 里的列表行与列表项里的引用 / callout 行仍按修订前口径隐藏
   行首缩进（带 1–3 个空格的 lazy 行、缩进不等于项内容列的真续行都落在正文列），不满足 L1。原因：
   `>` 前后的空白在同一行上耦合，`>` 后哪一列算标记由后续引用 / callout 空白 change 统一定义。
2. **列表项里的非段落块**：围栏 / 缩进代码块、表格、块级公式、HTML 块、标题行的项缩进按
   「Markdown 渲染保真」(j) 的容器前缀口径处理，不在 L1 内。
3. **只含空白的行**：没有所属项（lezer 不把它归进 `ListItem`），按自然宽显示。续行行尾 Enter 后的新行
   在键入第一个字符前光标停在自然宽位置，键入后落到 X(k)；修订前同样如此。
4. **所属项为空的普通段落**：见 L1 末段。
5. **极窄栏**：`white-space: break-spaces` 下行首空白本身是折行机会，栏宽小于 X(c) + 首词宽时首屏行可能
   只含空白。
```

## 7. `docs/specs/editor-caret.md` 修订稿

- C6「无显露判据的构造」括号里删去「续行行首缩进」，改为「列表 marker 及其尾随空白、裸 marker 行的编辑态标记、引用 / callout 内列表行的容器前缀与缩进；范围见 `docs/specs/lists.md` L5」。
- 「条款的输入分布」表「列表行（C6）」一格：「真续行（带源码缩进）」改为「项内段落行（行首空白逐字符，无原子步；c ∈ {0, 1, k, k + 1, tab}）」。

## 8. 裁决点（Alex 2026-12-12 已裁：裁决 1 = A，裁决 2 = T1）

### 裁决 1 不属于任何列表项的带缩进行（已裁：A）

- **为什么现在要定**：方向第 4 条给了「所属项为空时 x = 列数 × 顶层单位」，前提是 lazy 行没有所属项。§2.3 核对后该前提不成立，lazy 行已由所属项的映射覆盖；剩下「所属项为空」的只有列表外的普通段落，规则作用在它们身上会越出列表范围，需要 Alex 明确。
- **A 保持普通段落渲染（已采纳）**：得到——范围严格只限列表，零额外改动，原则已满足（空白今天就可见）。代价——列表后隔一个空行、缩进不够进项的 ` x` 显示在 3.79px，同样的 ` x` 不隔空行（lazy，仍在项里）显示在 8.39px。
- **B 所有普通段落的行首空白按列数 × 顶层单位**：得到——上表两种 ` x` 都是 8.39px，深度 1 上与列表映射连续。代价——全部文档里所有带 1–3 个空格缩进的段落都变宽（每列 3.79 → 8.39px），超出「范围只限列表」；CommonMark 渲染本会剥掉段落的 1–3 个空格，B 反而把它放大。
- **C 只对紧跟列表的普通段落按列数 × 顶层单位**：得到——列表附近连续。代价——没有语法树依据（「紧跟列表」要另写一条判据），同形段落会因前面是不是列表而显示不同，违反「同一语义一处判定」。
- **保持现状**不是可选项：现状就是 L2 隐藏，正是要修的缺陷。

### 裁决 2 任务项的 k（已裁：T1）

- **为什么现在要定**：方向里「marker 行的源码正文列」对任务项有两种读法，它决定所有任务续行的位置，并决定一个现有视觉断言（`lists.spec.ts` 第 52 行对 `mixed.md` 第 6、18 行的对齐断言）怎么改。
- **T1 任务框之后（已采纳）**：得到——编辑器自己写出的任务续行（Enter 续行、Backspace 把新任务项转成续行，都是 6 空格）与任务正文对齐，与探针实测口径一致。代价——按 CommonMark 内容列写的 2 空格任务续行落到任务框下方（深度 1 约 15px，而不是 46px）；`mixed.md` 两行改写为 6 / 9 空格以保持「对齐」用例，另在属性测试里覆盖 2 空格形态。
- **T2 marker 之后（CommonMark 内容列）**：得到——手写的 2 空格任务续行对齐任务正文，`mixed.md` 不用改。代价——编辑器自己写出的 6 空格续行全部比任务正文右 4 个单位（约 33px），每次编辑都产出一条不对齐的行；要对齐就得同时改上游续行的缩进（超出本 change）。

## 9. 证据索引

- 探针报告：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/list-whitespace-grid-probe-dec12/README.md`；逐项读数 `raw/geom-{mapped,masterreal}.json`、`raw/clicks-mapped.json`、`raw/steps-{mapped,masterreal}.json`、`raw/ctrl-d.json`；对照图 `zoom-depths.png`、`zoom-caret.png`、`compare-3way-*.jpg`。
- 探针代码：分支 `probe-list-whitespace-grid-dec12`（worktree `/Users/boxcounter/Code/Boxcounter/lumir/.wt/probe-list-whitespace-grid-dec12`，永不合并），`src/preview/lists.ts` 的 `render.indent` 分支与测量段、`src/preview/theme.ts` 的 `.cm-lp-ws-line`。
- 本提案的核对脚本（git 外）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/ws-proposal-dec12/`——`tree-probe.mjs`（lazy 行归属、Enter 续行缩进）、`tree-probe2.mjs`（只含空白行的归属、Backspace 删除标记）、`tree-probe3.mjs` / `tree-probe4.mjs`（任务项续行缩进）、`scan-all.mjs`（视觉 fixture 的项内段落行扫描）。脚本须复制到主仓根目录运行（借用主仓 `node_modules`）。
