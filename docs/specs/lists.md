# 列表渲染归属合同（list rendering attribution）

> 状态：新增（M421，2026-10-10）；L1 / L2 合并、L5 / L6 改写（change show-list-leading-whitespace-dec12，2026-12-12）；裸 marker 行条款 B1–B4 撤销、改为「显露与非结构行」S1–S4（change retire-bare-marker-editing-state，2026-12-13，ADR 0012）；引用 / callout 容器链里的行首空白
> 改为可见、L1 的列映射平移进容器（change show-quote-leading-whitespace-dec13，2026-12-13；合同住 `editor-live-preview`「引用与
> callout 容器链里的行首空白可见与列带几何」）。本文档是**列表行在 live preview 里的渲染归属**的质量合同：
> 可被测试证伪的不变量条款。渲染/交互缺陷修复的「合同先行」规则见
> [../process/rendering-defect-contract-first.md](../process/rendering-defect-contract-first.md)——
> 定位到本文件某一条、配不变量级属性测试，两者与修复同 PR。
> 列表的**标记外观**（glyph / 字号档 / 悬挂缩进像素 / 颜色）不在本文件，见
> `src/preview/lists.ts` 与 `src/preview/theme.ts` 的 `.cm-lp-list-*` 规则；
> 有序列表**显示编号的数值口径**是行为不变量，见下文 N1。
> 列表的**解析语义**（CommonMark 归属）不在本文件——本文件只约束**渲染归属**。
> **L7 与 L10 是例外**：L7 约束「原生删除跨过 replace 装饰边界」时的源码保真；L10 约束
> `Enter` 结构命令必须把结果写成合法 CommonMark（列表不能因拆出空首项而降成段落）。两者
> 按行为类别收在此处，判据本身不限于渲染。
> 相关 living spec（requirement 层）：`openspec/specs/editor-live-preview/spec.md`
> 「Markdown 渲染保真」（引用内列表）与 M399 的「空行渲染不变量」。

## 适用范围

输入分布是**文档里紧邻列表项的行**（条款引用分布，不引用具体案例）：

- **列表类型**：无序（`-` / `*` / `+`）、有序（`1.` / `2)`）、任务列表（`- [ ]`）；
- **嵌套深度**：1 层及更深，父项可以是 ul 或 ol；
- **该行与项之间**：紧邻（无空行）vs 隔一个空行；
- **该行的行首**：行首空白列数 c 从 0 到 ≥ k + n（k 见术语），含纯空格、单个 tab 与空格 / tab 混排
  （tab 按 CommonMark §2.2 从行首展开到 4 列制表位）；
- **容器**：顶层 vs 引用 / callout 内（后者按 `openspec/specs/editor-live-preview`「引用与 callout 容器链里的行首空白
  可见与列带几何」：同一份 k、B、u 与 X(j)，原点平移到引用内容左缘；见已知边界 1）；
- **行长**：单屏行 vs 软折行；
- **语法树归属**：该行被解析为**列表项内的段落**（CommonMark lazy continuation）vs 顶层段落。

## 术语

- **项首行**：携带列表标记（marker）的那一行。
- **项内段落行**：不是项首行、行首到首个非空白字符之间没有 `>` 且语法树祖先链上没有 `Blockquote`、
  首个非空白字符被语法树解析进某个 `ListItem` 的 `Paragraph` / `Task` 的行。所属项 I = 最内层的那个
  `ListItem`。按 CommonMark，它包括真续行、lazy 续行（缩进不足项内容列、接续上一行段落的行，
  c = 0 也算，如 `- a\nx` 的第二行）与项内第二段及以后的段落行。真续行与 lazy 续行的区分只剩语法
  意义，L1 的几何不按它分叉。
- **行首空白**：只指 U+0020 与 tab（CommonMark §2.1）；U+3000 全角空格、NBSP 等是正文字符，按自然宽显示、
  不计入 c（评审 r1 P2-1）。
- **c / k / B / u / X(j)**：c = 本行行首空白列数；k = I 的 marker 行正文起点列（marker widget 替换的
  源码区间——行首缩进 + marker + 任务框 + 其后全部空白——的列宽；marker 行无正文时取 marker 终点列 + 1）；
  B = I 所属组的 `group.body × u`；u = 该组深度档的「0」宽（深度 > 3 取第 3 档）；
  X(j) = j × B / k（j ≤ k），B + (j − k) × u（j > k）。

## 不变量

### L1 — 项内段落行的行首空白可见，按列映射显示（change show-list-leading-whitespace-dec12）

**任意**项内段落行（列表类型 × 嵌套深度 × c × 是否与项隔空行 × 是否软折行），live preview SHALL：

- (a) **可见**：行首空白的每个字符作为可编辑文本渲染，MUST NOT 被 replace 装饰覆盖，所占列宽 MUST NOT 为 0；
  第 0..c 列的每个列边界都是一个光标停靠点，点击落到最近的列边界（列中点 ±1px 内落到任一侧都算：CM 在空白字形内按
  字形口径取舍，实测偏向左边界 ≤ 1px，编排方 2026-12-12 代裁接受现状）。
- (b) **列几何**：第 j 列边界（0 ≤ j ≤ c）相对正文左缘的 x = X(j)，正文首字符 x = X(c)；一个 tab 占据
  它展开的全部列。容差：元素矩形读数 ≤ 0.5px。
- (c) **软折行**：该行第 2 个及以后屏行的左缘 = X(c)（≤ 1px）。
- (d) **回归**：c = k 与 c = 0 的正文首字符 x 与修订前逐值相同（≤ 0.1px）。c = k 覆盖上游 Enter 续行
  写出的全部缩进（`1. ` → 3、`- ` → 2、`- [ ] ` → 6、`10. ` → 4）；c = 0 即修订前 L1 的 lazy 行。
- (e) **手段**：对齐 MUST 只通过调整这些空白字符各自所占的列宽实现——列宽 = 字符自然宽 + 字符两侧
  不可编辑、无文本的定宽间隙（tab 先以 `tab-size: 0` 归零自身宽度），加行级悬挂缩进；MUST NOT 给字符本身加
  字距等宽度样式（新键入 / IME 候选会落进带样式的文本节点被拉宽，评审 r1 P2-2），MUST NOT 依赖 CSS tab 停位
  （停位从块容器内容边量，悬挂缩进把内容边推到 X(c)，tab 后还有空白时必然错位，评审 r1 P1-1），MUST NOT
  用「隐藏字符 + `--lp-list-body` 内距」平移文本。
- (f) **输入**：新键入的字符、IME 组合期的候选与提交的字符按自然宽显示，MUST NOT 继承列宽调整；在正文起点
  组合时候选从 X(c) 起、其后字符只随候选自然宽后移，提交后不跳动；在行首空白内部组合时，提交后按新的行首
  空白重排（行首空白列数改变是源码语义变化）。
- (g) **行首空白内部的 Enter / Backspace**：沿用上游 Markdown 命令（Backspace 在光标前至少 2 列空白时一次删到
  上一级缩进、只剩 1 列时删 1 个字符；Enter 在其前插一个空行并把本行重写为续行缩进），结果由单测钉住
  （`tests/unit/list-leading-whitespace-dec12.test.ts`）；改变它们属另一项行为裁决。

所属项为空的行（不在任何列表项里的普通段落）不是列表行，不在本条内，按普通段落渲染、行首空白保持
自然宽度（Alex 2026-12-12 裁决）。

### L2 — 项首行的渲染不变

**任意**项首行（marker 行）SHALL 保持标记渲染（marker 换 glyph / 有序编号、悬挂缩进、marker 前的行首
缩进与 marker 后的空白一并替换），其 marker 盒、正文与折行几何 MUST NOT 因 L1 改变。

### L3 — 几何与光标位置无关

L1 / L2 的几何 MUST NOT 依赖光标 / 选区是否在该行上：同一文档在「光标在该行上（含行首空白内部）」与
「光标在别处」两种状态下，该行每个列边界与正文首字符的 x MUST 相同。项内段落行没有显露态，装饰
只由源码列与所属项决定，本条在 L1 下自然成立；仍须属性测试钉住（光标进入该行后复测）。

### L4 — 渲染归属不改写文档

L1–L3 的实现 MUST NOT 改写文档源码（ADR 0003 §3 铁律）：上文各行的源码形态（含行首空白与 lazy 行
第 1 列的字符）在渲染前后逐字节相同，列映射只是渲染层事件。

## 显露与非结构行（change retire-bare-marker-editing-state；上位依据 ADR 0012）

上位原则见 [ADR 0012](../adr/0012-editing-reveal-only.md)「编辑层只显露、不预演」：屏幕上的列表结构 SHALL 是
语法树已认定的结构，按键判定读同一棵树。本节取代 2026-10-12 起的「裸 marker 行条款」（原 B1–B4：
光标驻留时把语法树不认的 marker 行补画成列表、Enter 两态分派、内容起点 Backspace 一次删 marker、多行
候选块整块降级）；旧条款全文见 git 历史与归档 change `stabilize-list-editing-semantics-dec05`、
`require-list-marker-separator-dec05`。

**非结构行** = 行首（容器前缀与行首空白之后）是列表 marker 形文本（有序 `\d{1,9}[.)]` 或无序
`-` / `+` / `*` 后接 ASCII 空格 / tab，或行尾的 `1.` / `1)`），语法树却把该行判为某个段落的一行：
`para\n1. `（空列表项不能打断段落，CommonMark §5.2）、`para\n2. x`（只有以 1 起号的列表能打断段落，
§5.3）、`para\n+ `、列表项里的 `  1. ` / `  2. x`（项内段落行，适用 L1）、引用里的 `> 1. `。setext
下线 `para\n- ` 不是非结构行（树判为 `SetextHeading2`，见 S2 末段）。

### S1 — 真列表无空格空项的活动呈现（显露）

当判据选区（reveal-gate 的按压快照口径）与**语法树已认定的**真列表空项 `\d{1,9}[.)]` 行相接（含端点）
且 marker 后没有 ASCII 空格 / tab 时，该行 SHALL 显示完整原文：MUST NOT 隐藏源码、创建 marker widget、
施加列表悬挂缩进或提供 marker 原子导航区间。这是显露：只改变呈现，结构归属、文档与真列表结构命令
（Enter、真列表 Backspace、编号）不变；光标离开后恢复正常列表渲染。marker 后输入首个 ASCII 空格或
tab 即恢复既有 marker widget 与悬挂缩进（NBSP、全角空格不算），MUST NOT 自动补入空白字节。它是「每个
可见列表项恰有一个 marker widget」与悬挂缩进要求的**唯一例外**：活动无空格真空项没有 `hidden.to`，
普通输入与 IME 走普通文本路径，不属于列表内容起点。

### S2 — 非结构行按字面显示，与光标无关

**任意**非结构行（marker 种类 × 编号 × 行首空白列数 × 前一行是段落 / 列表项 / 引用 × 有无引用前缀 ×
光标是否驻留），live preview SHALL 按字面显示：MUST NOT 创建 marker widget、隐藏源码、施加
`cm-lp-list-line` 悬挂缩进或提供原子导航区间（`listLineRender` 对它不返回项首行判定；引用里的这类行只隐藏
容器前缀的语法字符 `prefix`，见已知边界 1），其上任何位置都不是 L6 的列表内容起点。该行若是项内段落行，按 L1
显示行首空白。同一容器内相邻多行的非结构行同样逐行字面显示（原 B4 的「整块字面降级」成为通则，不再
需要单独判定）。setext 候选 `para\n- ` 的源码隔离 widget 只把 `- ` 换成同样字形的非可编辑字面文本
（为挡住 WebKit 组合期删除，见 L6），不呈现任何结构，保留不变。

### S3 — 非结构行的 Enter / Backspace 形态无关

- **F1（形态无关）**：非结构行上的 `Enter` 与 `Backspace`，结果 SHALL 等于把该行 marker 形文本换成同长普通
  字母（`2.` → `ab`）后、在同一位置按同一键的结果（逐字节，换回字母位置后对应）。marker 形文本 MUST NOT
  让按键走另一条分派。唯一例外见已知边界 8（新行的行首空白可能不同，结构相同）。
- **F2（由此推出的结果）**：`Enter` 在列表项外的段落里平换行（`src/enter-indent.ts` 的 `enterMarkdownNewline`：
  新行不带缩进、光标右侧空白并入删除区间、左侧空白保留）；在列表项与引用的段落里由上游续行命令续写容器
  前缀（项内容列缩进 / `> `）并删去光标左侧的行尾空白。`Backspace` 紧跟容器标记时由上游 `deleteMarkupBackward`
  删一级标记，其余位置删光标前一个字素（`editor-live-preview`「折叠光标的字素步长前删」）。例：
  `- a\n  1. |` + Enter → `- a\n  1.\n  |`；`- a\n  2. |x` + Backspace → `- a\n  2.|x`；`para\n1. |` + Enter →
  `para\n1. \n|`（Alex 2026-12-13 采纳选项 P，ADR 0012 勘误）。
- **F3（不补字节、不猜意图）**：MUST NOT 为了让结构成立而插入用户没敲的字节，MUST NOT 按 marker 形态一次删
  去 marker、续出下一序号或「退出列表」。

### S4 — 转换时刻

非结构行因编辑成为真列表（`para\n1. ` 键入首字）或真列表项变回非结构行（删到只剩 `1. `）时，显示 SHALL
在语法树变化后的第一次装饰重建时随之改变，MUST NOT 停留在旧结构。输入法组合期间列表装饰保持组合前
形态（L6「组合期装饰稳定」，`ListLayout.update()` 在 `view.compositionStarted` 时不重建），转换在组合
结束后的恢复链里发生，即在提交候选时。

### 证伪方式（S1–S4）

1. **守门单元层**（`tests/unit/reveal-only-guard.test.ts`）：分布 = 父行（文档首部 / 段落 / 列表项各类 /
   引用）× 中间行（紧邻 / 真续行 / 空行 / 同缩进有序 marker 文本）× 本行 marker 各形态 × 空项 / 带正文 ×
   c ∈ 0..W+1 × 有无引用前缀 × 选区（本行每个字符边界与不在本行）。期望值由只读 lezer 节点的独立模型
   算出。断言 G1 显示不越过树（项首行判定只出现在模型判为 `ListItem` 首行的行，`hidden` 落在该行的
   语法字符内）、G2 结构与光标无关（只有 S1 随选区变）、G3 按键同判（`listContentStartAt` /
   `listHiddenRangeAt` 只在 G1 允许的区间命中）与 F1（Enter / Backspace 与字母对照逐字节同形；已知边界
   8 的格只断言新行仍在同一列表项段落）。
2. **守门 chromium 层**（`tests/visual/scenes/reveal-only-guard.spec.ts`）：全部构造 × 每个光标位置，见
   `editor-live-preview`「Markdown 结构的显示与按键共用语法树判定」。
3. **转换时刻**：`tests/visual/scenes/list-semantics-dec05.spec.ts` 的真键盘首字转换与 CDP 真引擎组合；
   真机系统拼音探针见 change retire-bare-marker-editing-state 的 tasks 4.1。
4. **反向验证**：把裸 marker 编辑态装回去（`listLineRender` 的裸行分支 + Enter / Backspace 两个裸行命令）后
   G1、G2、G3、F1 与 chromium 层断言 MUST 各自变红；恢复后 MUST 全绿。证据落
   `.local/missions/retire-bare-marker-editing-state/`。

## L5 — 列表的隐藏源码区间是水平导航的一个原子步（M795；change show-list-leading-whitespace-dec12 改写）

**任意**带隐藏源码区间的列表行——项首行（行首缩进 + marker + 任务框 + 尾随空白）、引用 / callout 内的项内段落行（容器前缀的
语法字符：每层 `>` 与其分隔空格，`listLineRender` 的 `prefix`；其后的空白可见、逐字符通行，change show-quote-leading-whitespace-dec13）——渲染层隐藏的
源码区间 MUST 恰好是水平导航当作**原子步**跨过的区间，两者 MUST 取自同一份判定（`src/preview/lists.ts`
的 `listLineRender`）。活动无空格真空项是 S1 的原文例外：没有 hidden 区间，也没有原子步。

- 区间端点 = 渲染层 `Decoration.replace` 覆盖的范围。多藏一个字符会让光标落在看不见的源码上，少藏一个
  字符会让「一步跨过」停在可见字形中间——两种都违反本条。
- 水平移动（`←` / `→`、`⌃B` / `⌃F`）的落点 MUST NOT 停在区间内部；落在内部时钳到移动方向一侧的
  可见边界（前进 → 正文起点，后退 → 可见行首）。
- **项内段落行（L1）没有隐藏区间**，MUST NOT 有原子步：每次水平移动跨过一个字符（一个空格或一个 tab），
  从行首到正文起点要按 c 次（tab 计 1 次），反向对称；非结构行（S2）、活动无空格真空项同理——
  那里每个字符都是可见的。
- 由此：项首行从可见行首按一次 `→` 或 `⌃F` 到正文起点，再一次前进一个字素簇；反向对称。任意列表类型、
  嵌套深度、marker 宽度与正文字素下成立。文档字节不变（L4 照旧）。

**边界归 C1**：列表行上的光标矩形高度 = 该行正文文本的行盒，这支条款住
`docs/specs/editor-caret.md` 的 C1（本条只约束导航单位，不另立几何口径）。

## L6 — 列表项内容起点输入的跨层一致性（M830）

**适用范围**：未被用户单字符键位覆盖的默认文本输入路径；空光标位于项首行的 `listLineRender.hidden.to`，或段落后 `- ` 触发 setext 与列表解析切换时的内容起点。
显式例外：活动无空格真空项（S1）与全部非结构行（S2，change retire-bare-marker-editing-state）；
**项内段落行（L1）上的任何位置，含正文起点 X(c)**（change show-list-leading-whitespace-dec12：这些行
没有隐藏源码，与普通段落同为普通文本，普通输入与 IME 组合的更新 / 删除 / 提交 MUST 走原生 / 普通文本
路径，MUST NOT 被本闸门接管）。普通 `insertText`、IME 组合更新、组合中删除与组合提交走同一合同，不按
列表类型、项序号、字符或 DOM/AX 形状分叉。

- **文档与选区**：提交文本 SHALL 只插入当前空光标或替换当前选区；marker 源码、尾随空白与
  其他项文本 MUST 逐字节不变。空光标输入后 `selection.main.head` MUST 位于提交文本末尾。
  例如第 7 个空有序项 `7. ` 输入 `a` 后，源码 MUST 是 `7. a`，不是 `7.a`，也不是吞掉 `a`。
- **组合中删除的边界**：一次 Backspace SHALL 只删除组合起点之后、光标之前的一个完整字素；
  marked text 已空时 MUST 是 no-op，MUST NOT 删除 marker、组合前正文或相邻行，也 MUST NOT
  清空相邻行的渲染文本。组合期判定 SHALL 使用覆盖完整事件窗口的 `view.compositionStarted`，
  MUST NOT 只信会在组合中删除时错报 false 的 `event.isComposing`；删除类型 SHALL 覆盖
  Chromium 的 `deleteContentBackward` 与 WKWebView 实测的 `deleteCompositionText`。
  本闸门 MUST 只在上述列表内容起点接管；普通段落、表格 cell、代码块等非列表位置的组合删除
  MUST 交回原生 IME，不得按「任意 Markdown 正文」扩大接管面。
- **组合删除不越过组合起点**（change retire-bare-marker-editing-state）：**任意**位置的输入法组合删空时，组合起点之前的
  源码 MUST 逐字节不变。WebKit 的 pending composition 删除不可取消，删掉 marked text 后可能连带删掉组合前紧邻的可编辑文本
  （2026-12-13 真机 999r / 999t：列表项或段落里的 marker 形文本 `1. ` 被吞成空，普通文字 `ab ` 不被吞；撤销裸 marker
  编辑态前这类行的 `1. ` 被不可编辑的 marker widget 替换，吞不到）。防线在状态层（`src/composition-prefix-guard.ts`）：
  组合期把删到组合起点之前的纯删除收窄到起点之后，CM 的回读脏标记把 DOM 重绘回 state；MUST NOT 为此重新隐藏源码
  （S2）。证伪：`tests/unit/composition-prefix-guard.test.ts`（按真机事务序重放，形态 × 组合长度 × 被吞字符数 × 回读次数）与
  `tests/visual/scenes/composition-prefix-guard.spec.ts`（真 EditorView 回读，chromium + WebKit）；去掉收窄后两层 MUST 判红。
- **组合期装饰稳定**：从 compositionstart 到 compositionend，列表装饰（含 L1 的行首空白间隙 widget 与
  行级悬挂）SHALL 保持组合前的 DOM 形态；候选与提交的字符按自然宽显示（L1 (f)）；不得在输入法持有原始文本节点时插入或替换 marker widget；组合结束后 MUST 最终
  恢复为当前源码对应的形态。到达 compositionend 时若 DOM 已有最终候选而 `EditorState` 尚未
  更新，MUST 等 CM 的 pending MutationRecord flush 后再唤醒重建，MUST NOT 在事件 handler
  内同步 dispatch（会清掉 pending 记录、丢候选）。恢复链 SHALL 以有界工作分片推进，解析未
  覆盖提交行时以有界重试 / 低频重试继续，MUST NOT 把同步解析整篇文档当作刷新前提，也 MUST
  NOT 在截止后放弃目标或依赖下一次用户编辑。恢复链的树判定 MUST 反映当前源码：旧 parse
  context 自认已完成时 MUST 用独立对照解析复核（跨拍推进；每拍只设工作预算，不是硬耗时上限，
  也不设 32KB 之类的长度边界），MUST NOT 凭旧树的 list 判定直接收束，
  也 MUST NOT 按行文本形态一刀切隐藏 marker（空列表项仍由树决定）。最后一拍重建 MUST 以一次
  view update 发布到 DOM（插件的装饰集合变化不会自行触发重绘）；MUST NOT 只改插件状态并等
  下一次用户编辑——解析树已同步、组合 flush 无残留时不会再有 update，旧 marker 会永久残留。
  单个不可分割的超长解析块受上游解析器限制，属已知边界。段落后 `- ` 的 setext 候选在
  编辑态 MUST 把 `- ` 以**字面文本的非可编辑原子节点**隔离（MUST NOT 渲染成列表 marker /
  横线）：WebKit 的 pending composition 删除不可取消（`isBeforeInputEventCancelable` 为
  false），只有让标记不在可编辑文本流里才能阻止默认删除吞掉它；组合结束按当前树恢复正常
  形态。段落后 `- ` 变为列表时，组合中 MUST NOT 同时出现原始 marker 与新 widget。
  候选以 `insertText`（`isComposing:false`）提交而原生 `compositionend` 未到达时，
  MUST 把这次提交视为组合结束：补一次等价的 end 信号并走既有恢复链，MUST NOT 让
  组合冻结永久保留 shield；持续拼音（`insertCompositionText` / `isComposing:true`）
  MUST NOT 触发该补 end。
- **marker 与几何**：渲染稳定后，每个可见列表项 MUST 恰有一个 marker widget；显示 glyph /
  有序编号、计算样式与正文起点 x MUST 保持输入前同合同。普通输入、组合更新 / 删除与组合提交
  MUST NOT 造成 marker 丢失、重复、样式退化或正文悬挂位置漂移。唯一例外是活动无空格真空项
  （S1）：它显示完整原文，没有 widget / 悬挂缩进，输入走普通文本路径。
- **DOM/AX 不是文档真源**：marker widget 与正文可在 DOM/AX 中序列化为无空格拼接（源码
  `7. a` 呈现为 `7.a`）。该形状本身 MUST NOT 作为改写文档、拒收输入或恢复旧吞弃护栏的依据；
  行为判定的文档真源是 CodeMirror `EditorState.doc`，落盘真源是显式保存载荷 / 文件字节。
- **历史、dirty 与保存**：一次普通输入或一段完整组合（含更新、删除与提交）SHALL 一次 undo
  恢复精确输入前文档与选区，一次 redo 恢复精确输入后文档与选区；`input.type.compose.start`
  MUST NOT 因紧邻前一笔普通输入而与之并组。dirty 继续按当前文档与
  `cleanDoc` 逐字比较；显式保存载荷 MUST 逐字等于当前 `EditorState.doc`，保存后以该文档为
  dirty 基线。因此保存后 undo 到不同文档 MUST 标 dirty，redo 回保存文档 MUST 清除 dirty。
- **既有编辑行为不动**：本条 MUST NOT 改变上游 / Emacs 的精确 range 删除、
  Enter/Backspace 的既有分派、L5 原子导航或 C1 光标几何；不得新增按 DOM 形状猜测编辑意图的生产分支。

## L8 — 列表项纵向几何与组扫描解耦

**任意**列表项首行（真列表、嵌套与任务项）与普通正文、空行的纵向 padding SHALL 恒为 0，
共用相同的基础行盒；MUST NOT 因列表 marker 的源码形态增加上距。几何 SHALL 由源码行形态同步决定，MUST NOT
等待列表组扫描、标记宽度测量或光标 / 选区状态。包括当前编辑行在内，所有行的纵向 padding、行盒高度与文本基线
MUST NOT 随 marker 前缀（首字符 / 尾随空白 / 首个正文字符）变化；块成立前没有前一正文块的空行对照组 MUST 保持
空行 0/0 的纵向 padding。段落之间的纵向间隔只由空行行高与各块自身的间距承担。

新列表组的横向几何 SHALL 在首个可用帧按与后台扫描相同的显示标记公式估算；对单一项新组，估算的
`width / body / labels` MUST 与扫描结果逐项相等，嵌套有序组 SHALL 按 N1 由自身首项源码数字起算
（MUST NOT 拼接父项编号）。已有组的宽度增长、树未就绪时的标签回退可以异步修正，但这些修正
MUST NOT 写入纵向 padding 或改变行高。IME 组合期 SHALL
沿用 L6 的冻结与恢复窗口；几何恢复不得提前于 `compositionSettled` 重建列表 DOM。

### 证伪方式

1. `tests/unit/block-geometry.test.ts` 用真 lezer 扫前序行类型、marker 前缀、文档首尾与空行对照，断言
   块边界单调性、包括当前编辑行在内的逐项稳定、列表项与普通行均为 0 纵向 padding；`markerTextAt` 命中的普通上下文
   MUST 命中同一 marker 形态，避免两条文本判据分叉。
2. `tests/unit/list-group-estimate.test.ts` 对同一文档状态比较新组估算与扫描的 `width / body / labels`，
   覆盖 ul / ol / 任务项、start>1 与多层嵌套（子组按 N1 由自身首项起算）。
3. `tests/unit/list-ordered-numbering.test.ts` 对「start>1 × 源码数字不连续 × 重复 1 × 多层 ×
   混合 ul / ol」的输入分布断言每组显示编号逐项等于 `start + k − 1`（N1）。
4. `tests/visual/scenes/markdown-editing-stability.spec.ts` 在每帧读取行高、padding、正文左缘与光标矩形，
   覆盖 `Enter → - → 空格 → 中文`、`+` 族、有序 `1` → `1.` → `1. ` → 内容及反向删除、
   空行对照和嵌套有序列表。反向恢复「新组等待扫描」、列表项 2px 上距或
   「树决定段落下距」时，对应断言 MUST 变红。

## L9 — Enter 自动编号重排后后代缩进同步（2026-12-02）

**适用范围**：md 模式下按 `Enter` 续行有序列表时，上游续行命令的自动编号重排
（`renumberList`）改动了**已有**有序项的字面编号，并因此改变该项的**内容列**（marker 起始列
+ marker 宽 + 其后空白）。输入分布：编号变宽（`9.`→`10.`、`99.`→`100.`、`999.`→`1000.`）
与变窄（空项退出 / 凸排时的编号回退），后代深度 ≥ 1，后代缩进取「恰为内容列」「内容列 +
1 / 2 格」「带引用前缀（`>` 前 0–3 个空格）」「含 tab 的缩进」「围栏代码块内容」
「loose list 的空行」等形态。

**不变量**：对任一受影响的已有项——

- 其后代每一个非空白行的缩进 SHALL 平移与该项内容列变化量**相同的列数**。重排前后，后代
  列表项相对该父项的解析嵌套深度 MUST 相等；代码块 / 引用 / 段落的相对缩进与渲染出的文本
  语义 MUST 不变。
- 缩进平移 SHALL 按 CommonMark 的 **4 列制表位**语义计算：含 tab 的缩进 MUST NOT 因平移
  改变既有 tab 的停位含义，后代 marker 的解析列 MUST 恰等于「新内容列 + 原相对偏移」，
  正向与负向平移同。MUST NOT 用「遇到 tab 就停」或直接把 tab 当一列来回避这条。
- 引用前缀 SHALL 按 CommonMark 允许每层 `>` 前有 0–3 个空格（` > 1.` 合法）；该识别 MUST
  与渲染层共用同一份 marker 判定。4 个及以上前导空格的 `>` 按缩进代码处理，不按引用。
- 内容列未变的项（如 `8.`→`9.`）与其后代 MUST 逐字节不变；未受影响的兄弟项、其它列表组与
  文档其余部分 MUST 逐字节不变。
- 平移 MUST 发生在触发它的编辑事务内：一次 `Enter` = 一个事务，一次 undo 完整还原文档与
  选区。MUST NOT 在保存链路修补、MUST NOT 全局格式化、MUST NOT 引入新的缩进单位、MUST NOT
  改写 Lumir 的 CommonMark 显示编号（各组按自身首项源码数字起算，见 N1；源码字面编号的变化
  只来自上游重排）。
- 后代里的空白行 MUST NOT 被写入行尾空白。新插入的 marker 行不是「已有项的内容列变化」，
  不在本条内。

**已知边界**：引用前缀前以 tab 达到 ≤ 3 列缩进的形态不在本条判据内（`markerTextAt` 只接受
空格前缀）；10 位以上编号超出 CommonMark 的列表起始编号范围，按不识别处理。

### 证伪方式

1. **单元矩阵**（`tests/unit/list-marker-width.test.ts`）：真 `EditorState` + 真 markdown
   解析器驱动生产 `Enter` 命令体，覆盖 `9→10` / `99→100` / `999→1000`、多层后代、已有不同
   合法缩进、内容列未变的兄弟项、未受影响列表组、引用 / 围栏代码块后代、空白行与一次 undo；
   另含 **tab 正向 / 负向平移**（末尾有 / 无空格）与 **`>` 前 1–3 个空格**（含逐行不同前缀）。
   断言**解析树嵌套深度**（按唯一文本 token 定位）与**完整源文档字节**，不只查显示编号。
2. **键位链路**（`tests/visual/scenes/list-enter-renumber.spec.ts`）：真 CM view、真键位
   分发与真 History 扩展上按 `Enter`，判源码与一次 undo；像素层不改基线。
3. **反向验证**：临时关闭后代同步（判定返回 null）后，矩阵中「后代缩进 / 嵌套深度」断言
   MUST 变红；恢复后 MUST 全绿。不变红说明断言对该缺陷没有区分度，不算覆盖。
## L10 — 有序列表 Enter 的结构连续性（change stabilize-list-editing-semantics-dec05）

**适用范围**：md 模式，**任意**已有 `OrderedList` 项的首个非空 `Paragraph` 内容起点按
`Enter`（非空选区的 Enter 按统一选区替换合同处理，不在本条内）。输入分布矩阵：位置
（文档首部／空行后／段落后／非首项）× 分隔空白（普通空格／tab／四空格／多空格）× 容器
（顶层／引用／嵌套／「引用 × 外层列表」）；高风险组合全覆盖，其余代表 pairwise（32 个
定向用例，不为凑数做全笛卡尔）。引用前缀的 `>` 后分隔空白覆盖 space/tab（`>\t1.` 与
`> 1.` 同属引用内列表，不是 L9 的「`>` 前 tab」已知边界）。只有**首项 + 紧邻前导段落 +
起始 1** 才是必要空行的触发形态；其他位置不插空行。拆分的旧空项分隔空白规则对**所有**
这些位置与容器生效（change preserve-list-split-separator-dec05）。

**不变量**：

- **空项 Enter 退一级（M399，2026-10-09，Alex 裁决的主流模式；本款适用所有列表项，不限有序列表）**：空列表项（marker 之后只有空白）上按 `Enter` SHALL 删去一级列表标记，MUST NOT 续出新项，也 MUST NOT 把紧凑列表变松散：顶层空项变为普通空行（该行保留、光标留在该行行首、MUST NOT 额外新增行），嵌套空项凸一级（仍是列表项，逐层退出）。实现取上游续行命令的 `nonTightLists: false` 配置版（`src/enter-indent.ts` 的 `continueMarkupExitEmptyItem`）；上游默认配置对「tight 两 item 列表的空第二项」会插空行、保留 marker 并把列表变松，那一分支 MUST NOT 再出现。该行为 MUST NOT 随 `editor.auto_indent` 开关分叉。这是 Alex 对空项 Enter 的产品裁决，覆盖上游默认；living spec 条款在 `openspec/specs/editor-live-preview`「Enter 换行与自动缩进」的 M399 例外。Alex 当时的原话没有留在仓内（提交 `926182c8` 只写「按裁决」），本款以 living spec 的转述为准。
- **结构连续性**：除上一条的空项退出外，操作后被拆分的正文与原有兄弟项 SHALL 仍留在该
  `OrderedList` 内，原 `Blockquote` 与外层列表容器身份 MUST 保持。MUST NOT 因新首项为空、
  失去打断段落的资格而让整棵列表降级为普通段落；该不变量 SHALL 由操作后的真 lezer 语法树
  验证，MUST NOT 只以 marker 字符串或 widget 数量代替。通用层对所有项生效，不依赖首项 /
  前导段落条件。
- **新 item 的结构前缀与 marker 分隔（所有项）**：任何单空光标拆分事务产出的新 item 行
  SHALL 使用原项 `line.from → mark.from` 的完整结构前缀（外层列表缩进 + 引用前缀），
  MUST NOT 沿用上游在嵌套 / 引用组合里可能写出的顶层前缀；编号 SHALL 沿用上游生成的
  文本（不按本层重算）。新 marker 后缺 space/tab 时 SHALL 补回原项的分隔风格（普通空格 /
  tab / 四空格），保证移动正文仍是该项的合法列表项。**loose list 的上游 loose 分隔行
  （顶层 `\n\n`、引用 `\n>\n`、嵌套缩进空行）MUST 原样保留**；本层只定位实际新 item
  行，MUST NOT 把其前的 loose 空行计入新行前缀并被前缀替换删除。普通空格路径的新 item
  前缀与分隔离上游原样已有，MUST 逐字节不变；旧空项分隔补回见下一条。本层 MUST NOT
  插空行。
- **旧空项的 marker 分隔（所有项）**：任意已有有序项在首个非空 Paragraph 内容起点拆分、
  且原项正文全部移至新 item 时，命令 SHALL 在原项 marker 后保留拆分前的分隔空白（普通
  空格 / tab / 多空白），普通形态 `1. \n2. alpha`；上游把该空白随拆分换走时由通用层补回，
  MUST NOT 把旧空项留成无分隔的 `1.` / `1)`。该规则 SHALL 同构适用于文档首部、空行后、
  段落后、非首项、引用、嵌套及组合容器。旧空项与新 item 的分隔空白 MUST 各有单一补丁
  入口，合法化路径 MUST NOT 与通用补丁重复插入；保留分隔空白 SHALL 与该次拆分在同一
  事务完成，一次 undo 逐字恢复。该规则只作用于显式编辑事务，MUST NOT 迁移存量无空格空项。
- **容器感知的必要空行**：当列表原本以非空 `1.`／`1)` 首项打断**紧邻段落**，且空光标位于
  首项正文起点时，命令 SHALL 在列表首行前插入能维持全部祖先容器的最短逻辑空行：
  无 `Blockquote` 祖先时是不含空格或 tab 的物理空行（MUST NOT 为嵌套写出纯空白行）；
  只要存在任一 `Blockquote` 祖先，空行 SHALL 只含维持所有祖先所需的外层列表缩进与各层完整
  引用前缀、无行尾空白（如 `>` / `   >` / `> >`），该规则优先于「嵌套用原始空行」——
  「引用 × 外层列表」组合里原始空行会拆出第二个 `Blockquote`。文档首部、空行之后、非首项、
  首项拆分后仍非空的形态 MUST NOT 插空行；除必要空行与本次列表编辑外，文档其他字节
  MUST NOT 改变。
- **首项 + 紧邻前导段落 + 起始 1 的合法化空行（仅此形态）**：当列表原本以非空 `1.`／`1)`
  首项打断**紧邻段落**，且空光标位于首项正文起点时，命令 SHALL 在列表首行前插入容器感知
  的最短必要空行（见上一条）。文档首部、空行之后、非首项等**不插必要空行**的 `1.` / `1)`
  真列表空项不属于本款（空行触发面），其旧空项分隔空白仍由上一条通用规则保留（规范形态
  `1. `）；本款 MUST NOT 被读成对旧空项分隔的全称要求——那是通用层的职责。合法化层
  MUST NOT 成为新 item 分隔或旧空项分隔修复的入口，避免与通用层重复插入。
- **同事务**：通用旧空项分隔 / 新 item 前缀与分隔、必要空行、列表拆分与既有编号重排
  MUST 合并在同一编辑事务：一次 Enter = 一次撤销步，一次 undo 逐字恢复操作前文档与选区，
  一次 redo 逐字恢复编辑后状态。
- **渲染终态**：装饰与后台解析稳定后，目标列表每个可见真列表项 SHALL 恰有一个 marker
  widget，源码 `ListMark` MUST NOT 以原文形式混入同一可见真列表；相同文档与选区的稳定
  呈现 MUST NOT 依赖到达该状态的输入路径、既往装饰或缓存历史。按本条保留分隔空白的
  旧空项不命中活动无空格真空项的原文例外（S1）：caret 进入时仍显示既有 marker 与悬挂
  缩进。直接装载的存量无空格空项继续按 S1 处理，本条 MUST NOT 改写它们。视口外项目继续
  遵守视口增量构建。
- **明示代价与既有行为**：目标 `OrderedList` 内部既有 item 间的松紧 MUST NOT 被额外改写；
  为新建合法空首项而插入的块间空行可能使嵌套祖先列表按 CommonMark 由 tight 变 loose，
  这是本 change 明示接受的代价，MUST NOT 通过移动空行位置或全局重排去伪装保持祖先 tight。
  既有空项 Enter 退出、CommonMark 显示编号（N1）、后代缩进同步（L9）与
  `editor.auto_indent` 的作用面不变。

### 证伪方式

1. **单元矩阵**（`tests/unit/list-structure-continuity.test.ts`）：真 `EditorState` + 真
   lezer 解析器驱动生产 `Enter` 命令体，覆盖 32 个定向形态（位置 × 分隔 × 容器 + loose；
   高风险组合全覆盖，其余代表 pairwise）：顶层 × 文档首部 / 空行后 / 段落后 / 非首项 ×
   普通空格 / tab / 四空格 / 多空格；引用 × 段落后 / 非首项 × 普通空格 / tab / 多空格；
   嵌套 × 段落后 × 普通空格 / tab；引用 × 外层列表 × 段落后 × 普通空格 / tab；另有顶层 /
   引用 / 嵌套 loose list（普通空格）、双层引用、正文中间、多空白分隔、首项续行、硬换行
   与单项列表。断言逐字节文档与选区、旧空项分隔空白（只保留一段且与原项逐字相同）、真
   语法树里的目标列表 item 数 / 祖先容器链 / `ListMark` 文本、必要空行的精确原文（无行尾
   空白）、目标列表内部无空行、一次 undo / redo；另验连续三次正文起点 Enter 的逐次文档 /
   选区 / 四 item 单列表与逐步 undo / redo。引用前缀 `>\t` 的真列表与引用内非结构行的分流另由
   `tests/unit/reveal-only-guard.test.ts` 的 `listLineInfo` 断言覆盖。
2. **独立模型**（`tests/unit/editing-oracle.test.ts`）：同一形态对拍
   `BodyOracle.enter()` 与生产命令，期望值由模型算出；文档首部 / 空行后 / 非首项 ×
   tab / 四空格 / 多空格与单项列表均纳入对拍，单项另有精确 doc / selection / 真 lezer
   结构 / 一次 undo / redo 的定向对拍；`tests/unit/editor-transition-matrix.test.ts` 另用真 lezer
   判矩阵 list-marker 格的正文起点 Enter 仍产出「段落 + 三 item 的 OrderedList」。
3. **Chromium 真编辑器**（`tests/visual/scenes/list-semantics-dec05.spec.ts`）：真实键盘
   执行两条 dogfood 路径、组合容器路径与连续三次正文起点 Enter，断言文档、选区、逐行
   可见 marker 数量、旧空项活动行的 marker / 悬挂缩进 / 隐藏区间原子步、无源码 marker
   混排、行高 / padding 几何与一次 undo / redo；并直接装载多行 marker 形段落 fixture 与
   `para\n2. abc` 验证非结构行逐行字面显示（S2），以及存量无空格空项直接装载仍 reveal、零改写。
4. **反向验证**：关闭通用新 item 规范化（`splitNewItemChanges` 恒 null）后文档首部 /
   空行后 / 非首项 / 嵌套 / 引用 × 外层列表的 tab、四空格断言 MUST 变红；只沿用上游前缀
   而不校正原项前缀时引用 × 外层列表与 `>\t` 用例 MUST 变红；把新 item 行起点退回「首个
   换行之后」时 loose list 的顶层 / 引用 / 嵌套用例 MUST 变红；去掉新 marker 后的分隔补丁时
   tab / 四空格用例 MUST 变红；去掉旧空项分隔补丁后文档首部 / 空行后 / 非首项 / 引用 /
   嵌套 / 组合容器与 loose list 的 `1. ` / tab / 多空白断言 MUST 变红；让通用层与合法化层
   同时补旧空项分隔时同行出现两段空白、断言 MUST 变红；关闭合法化层
   （`listSplitContinuityChanges` 恒 null）后首项 + 紧邻前导段落的空行断言 MUST 变红；把
   引用扫描退回「只跳空格」后 `>\t` 用例与 `listLineInfo` 分流断言 MUST 变红；把引用形态
   改成原始空行后 Blockquote 数量断言 MUST 变红；把空行拆成第二个事务后一次 undo 断言
   MUST 变红；恢复后 MUST 全绿。

## N1 — 有序列表显示编号遵循 CommonMark（change change-commonmark-ordered-list-display-dec02）

**任意**有序列表组（`OrderedList` 节点），显示编号 SHALL 是：该组**首项**的源码数字 + 组内位置 − 1
（1 基、恒带尾点）。后续项的源码数字 MUST NOT 参与（`1. / 1. / 1.` 的组显示 `1. / 2. / 3.`）；
嵌套组的编号 MUST NOT 拼接父项编号——每一层只由自己的首项源码数字起算（父 `1.` 下的子组显示
`1. / 2.`，不是 `1.1 / 1.2`）。ul glyph、任务标记与组外行不受本条影响。

编号只是渲染结果：本条 MUST NOT 改写文档（L4 同口径），MUST NOT 引入保存时重排；编辑后的陈旧组
重扫 MUST 最终归位到上述口径，MUST NOT 永久停留在旧编号。

### 证伪方式

1. **纯判定 / 组扫描**（`tests/unit/list-ordered-numbering.test.ts`）：对「start>1 × 源码数字
   不连续 × 重复 1 × 多层 × 混合 ul / ol」的输入分布逐个取样，断言每组 labels 逐项等于
   `start + k − 1`；`tests/unit/list-group-estimate.test.ts` 另断言单组首帧估算与扫描同式。
2. **渲染层**（chromium，`tests/visual/scenes/lists.spec.ts`）：逐行比较渲染出的 marker 文本
   （`9./10./100.` → `9./10./11.`；`98./99./100.` 组正文左缘一致），并断言文档逐字节不变；
   编辑首项数字后编号归位、改后续项数字不改变任何显示编号。`tests/visual/scenes/markdown-editing-stability.spec.ts`
   钉嵌套新组的 marker 文本（`1.`，不是 `1.1`）。
3. **反向验证**：把编号公式改回「组内序号」或「逐项读源码数字」，对应断言 MUST 变红；恢复后
   MUST 全绿。

## 证伪方式（L1–L6 属性测试口径）

对「列表类型 × 嵌套深度 1–3+ × 行首列数 c（0 / 1 / k − 1 / k / k + 1 / k + 3 / tab / 混排）× 是否隔空行 ×
是否软折行 × 顶层 / 引用内」逐个取样：

1. **几何**（chromium + webkit-realua，`tests/visual/scenes/list-leading-whitespace-dec12.spec.ts`）：
   取每个行首空白字符两侧间隙 widget `.cm-lp-ws-gap` 的元素矩形（列边界）、marker 盒右缘（= B）与首字符
   Range 矩形，断言 L1 (b)(c)(d)，CDP 组合断言 (f)；把光标移进该行行首空白与正文起点复测，断言 L3。精确判据一律用元素矩形，不用
   `coordsAtPos`；WebKit 会把文本 run 的 Range 矩形与 `coordsAtPos` 截成整数，逐字符读数在 WebKit 下
   容差 1.05px。
2. **归属与区间**（单元，`tests/unit/list-leading-whitespace-dec12.test.ts` 与
   `tests/unit/list-lazy-continuation.test.ts`）：真 lezer 解析同一分布，断言项内段落行 `hidden === null`、
   `indent` = 行首空白区间、k（`itemBodyColumn`）与只读文本的独立模型一致；引用内同形行与项首行的
   `hidden` 与修订前逐值相同；U+3000 / NBSP 不进 `indent`；行首空白内部 Enter / Backspace 的上游结果（L1 (g)）。
3. **反向验证**：把项内段落行退回 `hidden` + `--lp-list-body` 路径，几何与可见性断言 MUST 变红；空格
   自然宽偏 0.2px（canvas 与 DOM 的实测差）、去掉负首行缩进、tab 停位算错、不扣 tab 自然宽（WebKit）、
   宽度不按布局单位量化、退回字符字距方案（组合候选被拉宽）时对应断言 MUST 变红；恢复后全绿。
4. **L5 区间与导航**：单元断言 `listLineRender` 的隐藏区间矩阵（项首行 / 非结构行恒无 / 引用内）与
   `listHiddenRangeAt` 在项内段落行恒 null；`tests/visual/scenes/cursor-motion.spec.ts` 用真实按键断言
   项首行「一次到位」，`list-leading-whitespace-dec12.spec.ts` 断言项内段落行「逐字符、光标 x 逐格」。
   反向：给项内段落行恢复区间后逐字符断言红。
5. **L6 输入跨层一致性**（chromium，`tests/visual/scenes/lists.spec.ts`）：对连续空有序项分别
   走真实点击与模型选区，再覆盖 bullet / 嵌套 / 组合提交代表样本。每路独立读取
   `EditorState.doc` 与 `selection.main`、逐行 marker 数量和计算样式、各内容起点的
   行盒左缘 + 计算后 `padding-inline-start`（空项正文 body x）、`document_save` 载荷、
   DOM `7.a` 与源码 `7. a` 的分层差异。反向验证至少分别破坏输入落点、marker 数量 / 几何和
   保存 / 历史语义，对应断言 MUST 变红；全部恢复后目标测试 MUST 全绿。
   `tests/visual/scenes/editing-oracle.spec.ts` 另用 CDP `Input.imeSetComposition` 驱动真引擎组合，
   对真 bullet / 有序 / 嵌套 / 段落后 setext 切换逐项执行「首字符 → 删空 → 起点再退格
   → 候选提交 → 保存 → 一次撤销」，并断言相邻行 DOM 不清空；主矩阵在提交与 undo/redo 稳定后
   逐行比较 marker 数量、glyph / 序号、计算样式与正文 x，真列表目标行提交前后逐项比较，
   setext 新建列表与同文档同字体顶层参考 bullet 逐项数值比较。另以合成 beforeinput 覆盖
   WKWebView
   实测的 `deleteCompositionText`、非列表位置不接管、组合中 timer 到期的冻结、取消组合恢复，
   以及 1MB+ 文档解析未完成时的最终恢复（记录同步切片与总恢复耗时）。判定本体
   （`listContentStartAt`）由 `tests/unit/list-content-start.test.ts` 用真 lezer 解析器覆盖
   正反两侧，并断言项内段落行任意位置为 false；`list-leading-whitespace-dec12.spec.ts` 另用 CDP 组合断言
   这些行上的组合候选按自然宽、提交的字符不进行首空白的装饰节点。真机场景 153 用不点击的注入通道复核连续空项输入、文件精确字节与撤销。

## L7 — 跨 replace 装饰的跨行删除（M836）

**适用范围**：所有落到浏览器原生删除路径的**跨行合并**——空光标在行尾按 forward Delete
（吸收下一行），或在行首按 Backspace / `⌘⌫`（吸收本行）。列表项只是最常见的一格：
wikilink、行内公式、链接尾标、任务项以及隐藏的源码标记（`**`、`#`、`>`）吸收时同属这一类。
行内删除（删除范围不跨行）与组合期（IME）删除不在本条内；组合期行内删除归 L6，
本条只约束非组合的跨行合并，不再沿用「组合删除不改写 DOM」这一已被反例推翻的假设。
其中**折叠光标的无修饰物理 Backspace** 的字素步长另归 `openspec/specs/editor-live-preview` 的
「折叠光标的字素步长前删」（M860，change `unify-grapheme-backspace-nov19`：md / code 同判，
按 `quote-card.clusterBackward` 删一个整簇）；本条只约束跨行合并，不重复该口径。
**非空选区**上的删除与普通键入替换不属于「跨行合并」这一格，由 M854 的统一选区事务接管
（判据见 `openspec/specs/editor-live-preview` 的「跨渲染隐藏区的非空选区编辑」与 change
`fix-selection-delete-across-widgets-nov19`；本条不重复）。

- **只改预期源 range**：一次跨行删除 SHALL 只删除两端之间**那一个换行**；被吸收行的其他
  源码 MUST 逐字节保留，包括 widget 覆盖的源片段（`[[x]]`、`$x$`、`- `）与隐藏标记
  （`**`）。MUST NOT 把渲染层显示文本（marker glyph `–` / `◦`、wikilink label、公式渲染
  文本、链接尾标 `→`）写进文档，MUST NOT 因浏览器重建行 DOM 而拆行或增删换行。
- **判据只读 EditorState**：接管判据 SHALL 只读 `EditorState`（空光标、行边界、被吸收
  一侧有行），MUST NOT 检测 widget 类型 / replace 装饰数量 / DOM 或 AX 的文本形状，也
  MUST NOT 按显示字形猜意图（与 L6「DOM/AX 不是文档真源」同源）。因此新增 widget 类型
  自然落在类内，不需要逐类登记。
- **历史、dirty 与保存**：一次跨行删除 MUST 是一个撤销步：一次 undo 恢复删除前文档与
  选区，一次 redo 恢复删除后状态。dirty 继续按 `cleanDoc` 逐字比较；显式保存载荷 MUST
  逐字等于当前 `EditorState.doc`。
- **既有路径不动**：本条 MUST NOT 改变行内删除、Enter / Backspace 的既有分派、L5 原子导航或
  L6 输入合同（组合期行内删除按 L6 的组合起点与最后一字素边界处理）；行内折叠光标 Backspace
  的字素步长按「适用范围」的 M860 指针另归 `editor-live-preview`，本条只约束跨行合并；
  非空选区编辑按统一选区事务的合同处理（见上）。
  `⌥⌫` / `⌥⌦` 在默认键位表已由应用命令接管；若被解绑，落到原生的词删除变体同样按本条
  接管的同一口径处理。
- **不接管的变体（如实登记）**：`deleteSoftLineForward` / `deleteHardLineForward` 在行尾
  两引擎实测为 no-op，且默认键位表没有绑定——不进入接管集；多区间选区（应用不提供多光标）
  由统一选区编辑合同按 `state.selection` 逐区间处理（见上）。

### 证伪方式

1. **有向矩阵**（chromium + 真机同款 UA 的 WebKit，`tests/visual/scenes/editing-oracle.spec.ts`）：
   对 `-` / `+` / `*` / 有序 / 任务 / 嵌套与 wikilink、行内公式、隐藏标记（`**`）逐格执行
   Delete（行尾）、Backspace（行首）、`⌘⌫`（行首），与独立模型对拍 `doc` 与选区，并验
   一次 undo 复原与 `⌘S` 落盘全文。每格**先断言被吸收行确实渲染了 replace 装饰**（widget
   不存在时该格对缺陷没有区分度）；普通行与 lazy continuation 作同形对照。
2. **反向验证**：临时移除闸门（不 dispatch 显式事务、放行原生删除）后，矩阵中的列表 /
   wikilink / 公式 / `**` 格 MUST 变红（Chromium 写 `–` 并拆行，WebKit 写 `–` 拼接）；
   恢复后 MUST 全绿。
3. **真机**：`scripts/acceptance/scenarios/261-native-widget-deletion.md` 用真 WKWebView
   复核列表 / wikilink / 公式三格与精确落盘、一次撤销；未跑不得记 PASS。

## 与实现的关系

- 判定的**单一真源**是 `src/preview/lists.ts` 的 `listLineInfo`（纯函数，不碰 view、不碰坐标）；
  `ListLayout.build()` 与单元测试共用它（REVIEW.md 「同一语义两处真源」条：同语义不得两处写值）。
- 渲染归属不改文档语义：lazy 行在 CommonMark 意义上**仍属**该列表项（渲染层与解析层在此
  分道）。Lumir 当前无独立 reading view，因此该行不会有任何视图按 CommonMark 缩进呈现——
  这是「与 Obsidian live preview 编辑层一致」的**知情取舍**（对照口径见上文「适用范围」的
  来源：Obsidian 1.14.4 live preview 把 `- a\nx` 渲染在顶层左边距，其 reading view 才缩进）。
- 真机行为层（`scripts/acceptance/scenarios/120-*.md` 与 change show-list-leading-whitespace-dec12
  新增的场景）判**文档终态**与**屏幕几何**：精确 x 由只读几何探针取元素矩形（不用 `coordsAtPos`），
  绘制光标允许 ≤ 1.1px 的 WKWebView 整数截断误差（修订前同样存在）。

## 已知边界（如实登记）

1. **容器内的列表行**（change show-quote-leading-whitespace-dec13 起不再是缺口，条目号保留作引用锚）：引用 / callout 里的项内段落行与
   列表项里的引用 / callout 行，行首空白可见、按列带几何显示，合同住 `openspec/specs/editor-live-preview`「引用与 callout 容器链里的
   行首空白可见与列带几何」（属性测试 `tests/visual/scenes/quote-leading-whitespace-dec13.spec.ts` 与
   `tests/unit/quote-leading-whitespace-dec13.test.ts`）。容器平移几何仍住「Markdown 渲染保真」（`tests/visual/scenes/quote-list-geometry.spec.ts`）。
   余下的边界：容器里只含前缀与空白的续行沿用旧隐藏；项首行 marker 之前的空白（含 `>   - a`）同 L2 随 marker widget 替换。
2. **列表项里的非段落块**：围栏 / 缩进代码块、表格、块级公式、HTML 块、标题行的项缩进按
   「Markdown 渲染保真」(j) 的容器前缀口径处理，不在 L1 内；引用 / callout 里的同类块（含分隔线）同属此条，判据是
   `src/preview/containers.ts` 的 `isContainerBlockLine`（渲染层保留隐藏与列表层跳过列带读同一份）。
3. **只含空白的行**：没有所属项（lezer 不把它归进 `ListItem`），按自然宽显示。续行行尾 Enter 后的新行
   在键入第一个字符前光标停在自然宽位置，键入后落到 X(k)；修订前同样如此。
4. **所属项为空的普通段落**：见 L1 末段。
5. **极窄栏**：`white-space: break-spaces` 下行首空白本身是折行机会，栏宽小于 X(c) + 首词宽时首屏行可能
   只含空白；折到下一屏行的空格占在屏行行首（与普通段落同一排版）。
6. **选区高亮**：CM 选区层按文本 Range 画，行首第一个空白字符前的半个间隙（≤ 半列）不着色，属观感边界。
7. **行首空白内部的 IME 组合**：候选写进其后一个空白字符的文本节点，起点落在该列前半间隙之后（≤ 半列），
   提交后按新的行首空白重排（L1 (f)）。
8. **上游续行的缩进启发式**（change retire-bare-marker-editing-state，编排方 2026-12-13 代裁）：上游
   `insertNewlineContinueMarkupCommand`（`@codemirror/lang-markdown` 6.5.2，`dist/index.cjs` 第 267 行）判断续行是否
   缩进不足时用 `/^[\s\d.)\-+*>]*/` 量行首，marker 形字符被算进前缀。于是列表项里 0 ≤ c < W（W = 项内容列）
   的非结构行（`- a\n 2. x`、lazy 的 `- a\n2. x`、引用内的 `> - a\n> 2. x`；任务项按上游口径 W 含 `[ ] `）按 Enter，
   新行带项内容列前缀（引用内含 `>`），而同位置的普通字母得到无前缀的新行。两种新行都留在同一列表项的段落里，
   只差新行的行首前缀；沿用上游，S3 F1 对这一格只断言「去掉新行行首的空白与 `>` 后两侧相同」。
