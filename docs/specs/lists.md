# 列表渲染归属合同（list rendering attribution）

> 状态：新增（M421，2026-10-10）。本文档是**列表行在 live preview 里的渲染归属**的质量合同：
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
- **该行的行首**：文档第 1 列即非空白（无源码缩进）vs 行首有 1–3 个空格 / 更深缩进；
- **语法树归属**：该行被解析为**列表项内的段落**（CommonMark lazy continuation）vs 顶层段落。

## 术语

- **项首行**：携带列表标记（marker）的那一行。
- **真续行**：与项之间无空行、且**行首带源码缩进**（文档第 1 列是空白）的项内段落行，
  如 `- a\n  x` 的第二行。
- **lazy continuation 行**：与**上一个列表项行**之间无空行、**行首无源码空白**
  （该行第一个字符即非空白，位于文档第 1 列）、且语法树把它解析进该列表项内段落的那一行
  （CommonMark 的 lazy continuation）。`- a\nx` 的第二行即此形态。

## 不变量

### L1 — lazy continuation 行按顶层段落渲染在行首

**任意** lazy continuation 行，live preview SHALL 把它按**顶层段落**渲染：该行文本的第一个
字符与光标 MUST 出现在**正文左缘**（与该文档里任一顶层段落行文本的左缘相同 x），MUST NOT
继承列表项的正文缩进（即 MUST NOT 施加 `--lp-list-body` 的 `padding-inline-start`）。

**容器内**（change fix-quote-nesting-layout-dec08）：L1 / L2 平移进引用 / callout / 列表项内的引用——
「行首无源码空白」读作「**容器前缀**（每层 `>` 加一列分隔符）之后无缩进」——`>` 后的 tab 按 CommonMark §2.2 展开到 4 列制表位，其中 1 列是分隔符、其余列算缩进（`> - a` 下一行 `>\tb` 因此是真续行），「正文左缘」
读作「该容器的内容左缘」（同一容器内段落首字符的 x）。`> - a` 下一行 `> b` 的第二行是容器内的
lazy 行，SHALL 落在引用段落列；`> - a` 下一行 `>   b` 是真续行，按 L2 落在正文列。不在引用里时
容器前缀为空，判据与顶层逐值相同。几何判据的居所是 `openspec/specs/editor-live-preview`「Markdown
渲染保真」的容器平移不变量（属性测试 `tests/visual/scenes/quote-list-geometry.spec.ts` 的 N4）。

### L2 — 真续行与项首行的渲染不变

- **任意**真续行（行首带源码缩进、解析进列表项内段落），SHALL 保持项内渲染：行首源码空白
  SHALL 被隐藏、文本左缘 SHALL 落在**项正文起点**（正文左缘 + 该项组的 `--lp-list-body`），
  MUST NOT 按顶层段落渲染。
- **任意**项首行（marker 行），SHALL 保持标记渲染（marker 换 glyph / 有序编号、悬挂缩进），
  MUST NOT 因其项内段落的归属而落到 L1。

### L3 — 判定与光标位置无关

L1/L2 的渲染归属 MUST NOT 依赖光标 / 选区是否在该行上：同一文档在「光标在该 lazy 行上」
与「光标在别处」两种状态下，该行的文本左缘 MUST 相同。

### L4 — 渲染归属不改写文档

L1/L3 的实现 MUST NOT 改写文档源码（ADR 0003 §3 铁律）：上文各行的源码形态（含 lazy 行
第 1 列的字符）在渲染前后逐字节相同，「行归属变普通段落」只是渲染层事件。

## 裸 marker 行条款（M461，2026-10-12）

**裸 marker 行** = 行首是合法列表标记（有序 `\d{1,9}[.)]`、无序 `-` / `+` / `*`）、
标记后**有首个 ASCII 空格或 tab**，且语法树未把该行认作列表项首行——典型
`para\n1. `（空列表项按 CommonMark 不能打断段落，行是 lazy continuation）。判定
`bareListMarkerLine` 与 L1–L4 共用一个文件、一份 `listLineInfo` 真源（补集关系，
树已接管的形态一律让回既有路径）。行尾无分隔空白的 `1.` / `1)` 不再是裸候选（change
require-list-marker-separator-dec05）：活动行显示原文，命令走普通文本路径；`markerTextAt`
仍在文本级识别它给真列表空项 / 重编号消费者。

### B1 — 列表编辑态门控与光标相接即算

**任意**裸 marker 行，live preview SHALL 仅在**判据选区**（reveal-gate 的按压快照
口径）与该行范围相接（含端点）时按列表项首行渲染（藏源码标记、marker widget、
悬挂缩进）；光标在上一行行尾（= 本行行首前一字符）MUST NOT 触发，光标在本行行首
（marker 之前）MUST 触发（与 M110 行级显露同取向）。这是**刻意例外于 L3** 的新
条款：L3 约束「归属判定」与光标无关，B1 约束的是其上的「编辑态门控」——后者本就
是光标驱动的渲染事件。

候选资格以 **marker 后的首个 ASCII 空格或 tab** 为门槛（change
require-list-marker-separator-dec05）：只有存在该分隔空白时，裸 marker 行才 SHALL 按
列表项首行渲染；首个 `[ \t]` 即构成入口，后续空白逐字保留，NBSP、全角空格等 Unicode
空白 MUST NOT 触发。`1.s` 这类形态 MUST NOT 自动补入空白字节。

行尾无分隔空白的 `1.` / `1)` 曾作为候选（change stabilize-list-editing-semantics-dec05），
现已**撤回候选资格**：段落后无空格形态保持普通原文与普通文本命令，MUST NOT 触发整 marker
Backspace、空项 Enter 退出、marker 原子步或列表 IME 内容起点闸门。撤回的是候选资格，不是
全局无空格 marker 识别：真列表空项由语法树接管，重编号等文本级消费者继续识别行尾
`1.` / `1)` 形态（`markerTextAt` 的已知窄面，`2.` 等由树判定）。

**真空列表无空格空项的活动呈现（唯一例外）**：当判据选区与真列表空项
`\d{1,9}[.)]` 行相接且 marker 后没有 ASCII 空格 / tab 时，该行 SHALL 显示完整原文：
MUST NOT 隐藏源码、创建 marker widget、施加列表悬挂缩进或提供 marker 原子导航区间。
该规则只改变呈现，文档与真列表结构命令不变；光标离开后恢复正常列表渲染。它是「每个
可见列表项恰有一个 marker widget」与悬挂缩进要求的**唯一例外**：活动无空格真空项没有
`hidden.to`，普通输入与 IME 走普通文本路径，不属于列表内容起点；Enter、真列表
Backspace、编号等结构命令仍按真列表处理。

候选识别、Enter 空项退出、内容起点 Backspace、水平原子步与 IME 内容起点判定 MUST
共用同一份 marker 判定，MUST NOT 只改装饰而让命令仍按普通段落处理；带分隔空白的候选
继续走既有命令语义。

### 证伪方式（B1）

1. **独立模型 + 矩阵**（`tests/unit/list-marker-separator-dec05.test.ts`）：`1.` / `1)` /
   `2.` / `9)` × 普通字符 / CJK / 空格 / tab / 多空格 × 文档首部 / 空行后 / 段落后 /
   已有列表 / 引用 / 嵌套，逐键断言精确文档、选区、`bare` / `info` / `emptyMarkerReveal`、
   隐藏区间与 L6 归属；期望值由只读文本 + 语法树的独立模型算出，不从生产输出反抄。
   `tests/unit/bare-marker-block.test.ts` 另钉命令分流（无空格 Enter 普通换行 / 真列表
   空项仍退出 / 无空格 Backspace 不接管 / 带分隔空白候选仍接管）。
2. **Chromium 真编辑器**（`tests/visual/scenes/list-semantics-dec05.spec.ts`）：真键盘逐键
   `1` → `.` → 普通字符 / 空格、真列表 `1.` 的 caret 往返、Backspace、undo / redo、直接装载
   与 IME 组合生命周期；断言可见 marker 数、列表行 class（悬挂缩进）、隐藏区间对应的
   原子步与稳定终态。
3. **反向验证**：把无空格候选资格装回去（`bareListMarkerLine` 不看 `spaced`）后
   「`1.` 原文 / 无 marker」断言 MUST 变红；去掉真空项 reveal（或只让裸候选撤回）后
   「真列表活动行原文 / 无悬挂缩进」断言 MUST 变红；破坏首个分隔空白触发或真列表离开
   恢复后对应断言 MUST 变红。恢复后 MUST 全绿。证据落
   `.local/missions/require-list-marker-separator-dec05/`。

### B2 — 编辑态不改写文档

B1 的进入 / 离开 MUST NOT 改写文档源码：裸行在编辑态与字面态两种渲染下，行内
源码逐字节相同（ADR 0003 §3 铁律同 L4）。Enter 在裸行上的退出（删空标记）与续行
（插下一序号）、Backspace 在内容起点删除 marker 都是**显式编辑动作**，不属于本条禁止的
「渲染事件」。退出时 marker 前的行首缩进是纯空白、随 marker 一并删去（合法 `>` 引用前缀
保留）；续行复用行首前缀原文（引用 / 缩进），与 `src/enter-indent.ts` 同源。

### B3 — 内容起点 Backspace 第一次按键即删标记

**带分隔空白**的裸 marker 行（候选）的空光标位于内容起点时，Backspace SHALL 单次删除
marker 与其后空白，保留引用前缀 / 行首缩进，光标落在删除起点。第一次按键 MUST 生效；
真列表、非空选区、正文其他位置与只读会话 MUST NOT 被这条裸行分派接管。无空格 EOL 形态
不再是候选，Backspace 走普通文本 / 真列表既有命令（change require-list-marker-separator-dec05）。

### B4 — 多行候选块的整块字面降级（change stabilize-list-editing-semantics-dec05）

候选反馈 MUST 有块级一致性：候选块 SHALL 以语法树容器与空行划界，MUST NOT 由光标或
DOM 形状划界。同一段落容器内、无空行分隔的**相邻**有序 marker 文本属于同一个降级观察块；
编号与 `.`／`)` 分隔符不得把相邻行拆成可混排的独立块，不同引用或外层列表容器 MUST 分块。
无空格的 `1.` 虽已不是候选（change require-list-marker-separator-dec05），仍是观察块里的
有序 marker 文本：相邻的带分隔空白候选行不得越过它单独出 widget。

若一个观察块内两行以上有序 marker 文本均未形成真列表，系统 SHALL 把整个候选块统一按
字面文本呈现（不建 marker widget、不隐藏源码），MUST NOT 只给光标所在行补 widget、而让
相邻行显示原文；初版 MUST NOT 把语义上不成立的候选块伪装成列表。单行创建候选仍按 B1
反馈。降级只改呈现：Enter / 内容起点 Backspace 仍是显式编辑动作，文档字节不被渲染事件
改写（B2 照旧）。

### 证伪方式（B4）

1. **单元判定**（`tests/unit/bare-marker-block.test.ts`、`tests/unit/list-marker-separator-dec05.test.ts`）：
   直接装载 `aaaa\n1.\n2. bbbbbbb\n3. ccccccc`，逐行断言 `listLineRender` 不给 bare /
   hidden（整块原文；无空格的 `1.` 仍参与划界）；直接装载 `para\n2. abc` 并经生产 Enter
   形成 `para\n2. abc\n3. ` 后同样整块降级；单行 `para\n2. abc` 仍是候选；跨容器
   （`para\n2. abc\n- x`）的单行候选不受影响。另断言降级块**活动行**（光标驻留行）的
   marker 内部没有水平原子步——探针必须落在该行 marker 内部；别行的换行位不在判据选区内，
   关掉降级时也恒为 null，没有区分度。IME 内容起点在降级块内不接管。
2. **Chromium 真编辑器**（`tests/visual/scenes/list-semantics-dec05.spec.ts`）：直接装载
   多行 fixture 与 `para\n2. abc` 续行，断言每个可见行都显示源码字面文本、无 marker
   widget、光标所在行也不例外。
3. **反向验证**：关掉块级降级判定（`bareMarkerBlockDegraded` 恒 false）后，上述「整块
   原文 / 活动行无原子步」断言 MUST 变红；恢复后 MUST 全绿。

## L5 — 列表 marker 的隐藏源码区间是水平导航的一个原子步（M795）

**任意**列表行（项首行 / 真续行 / 带分隔空白的裸 marker 行编辑态），渲染层隐藏的源码区间
MUST 恰好是水平导航当作**原子步**跨过的区间，两者 MUST 取自同一份判定
（`src/preview/lists.ts` 的 `listLineRender`）。活动无空格真空项是 B1 的原文例外：没有
hidden 区间，也没有 marker 原子步（行首缩进隐藏属于 L2 的结构缩进，不属于 marker 反馈）：

- 区间端点 = 渲染层 `Decoration.replace` 覆盖的范围（marker + 尾随空白、引用前缀、续行行首缩进、
  裸行的标记段）。多藏一个字符会让光标落在看不见的源码上，少藏一个字符会让「一步跨过」停在可见字形
  中间——两种都违反本条。
- 水平移动（`←` / `→`、`⌃B` / `⌃F`）的落点 MUST NOT 停在区间内部；落在内部时钳到移动方向一侧的
  可见边界（前进 → 正文起点，后退 → 可见行首）。区间**不隐藏**时（裸 marker 行不在编辑态、
  lazy continuation 行按顶层段落渲染）MUST NOT 有原子步——那里每个字符都是可见的。
- 由此：从可见行首按一次 `→` 或 `⌃F` 到正文起点，再一次前进一个字素簇；反向对称。任意列表类型、
  嵌套深度、marker 宽度与正文字素下成立。文档字节不变（L4 照旧）。

**边界归 C1**：列表行上的光标矩形高度 = 该行正文文本的行盒，这支条款住
`docs/specs/editor-caret.md` 的 C1（本条只约束导航单位，不另立几何口径）。

## L6 — 列表项内容起点输入的跨层一致性（M830）

**适用范围**：未被用户单字符键位覆盖的默认文本输入路径；空光标位于真列表 / 嵌套项
`listLineRender.hidden.to`、**带分隔空白**的裸 marker 行编辑态的内容起点，或段落后 `- `
触发 setext 与列表解析切换时的内容起点。活动无空格真空项与段落后无空格 marker 行是显式
例外：它们没有 `hidden.to`，显示完整原文，普通输入与 IME 走普通文本路径（change
require-list-marker-separator-dec05）。普通 `insertText`、IME 组合更新、组合中删除与组合
提交走同一合同，不按列表类型、项序号、字符或 DOM/AX 形状分叉。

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
- **组合期装饰稳定**：从 compositionstart 到 compositionend，列表装饰 SHALL 保持组合前的
  DOM 形态，不得在输入法持有原始文本节点时插入或替换 marker widget；组合结束后 MUST 最终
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
  （B1）：它显示完整原文，没有 widget / 悬挂缩进，输入走普通文本路径。
- **DOM/AX 不是文档真源**：marker widget 与正文可在 DOM/AX 中序列化为无空格拼接（源码
  `7. a` 呈现为 `7.a`）。该形状本身 MUST NOT 作为改写文档、拒收输入或恢复旧吞弃护栏的依据；
  行为判定的文档真源是 CodeMirror `EditorState.doc`，落盘真源是显式保存载荷 / 文件字节。
- **历史、dirty 与保存**：一次普通输入或一段完整组合（含更新、删除与提交）SHALL 一次 undo
  恢复精确输入前文档与选区，一次 redo 恢复精确输入后文档与选区；`input.type.compose.start`
  MUST NOT 因紧邻前一笔普通输入而与之并组。dirty 继续按当前文档与
  `cleanDoc` 逐字比较；显式保存载荷 MUST 逐字等于当前 `EditorState.doc`，保存后以该文档为
  dirty 基线。因此保存后 undo 到不同文档 MUST 标 dirty，redo 回保存文档 MUST 清除 dirty。
- **既有编辑行为不动**：本条 MUST NOT 改变 B3 / 上游 / Emacs 的精确 range 删除、裸 marker
  Enter/Backspace、L5 原子导航或 C1 光标几何；不得新增按 DOM 形状猜测编辑意图的生产分支。

## L8 — 列表项纵向几何与组扫描解耦

**任意**列表项首行（真列表、裸 marker 编辑态、嵌套与任务项）与普通正文、空行的纵向 padding SHALL 恒为 0，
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

- **结构连续性**：除 M399 空项退出外，操作后被拆分的正文与原有兄弟项 SHALL 仍留在该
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
  旧空项不命中活动无空格真空项的原文例外（B1）：caret 进入时仍显示既有 marker 与悬挂
  缩进。直接装载的存量无空格空项继续按 B1 处理，本条 MUST NOT 改写它们。视口外项目继续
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
   选区 / 四 item 单列表与逐步 undo / redo。引用前缀 `>\t` 的真列表 / 裸候选分流另由
   `tests/unit/bare-marker-block.test.ts` 的 `listLineInfo` 断言覆盖。
2. **独立模型**（`tests/unit/editing-oracle.test.ts`）：同一形态对拍
   `BodyOracle.enter()` 与生产命令，期望值由模型算出；文档首部 / 空行后 / 非首项 ×
   tab / 四空格 / 多空格与单项列表均纳入对拍，单项另有精确 doc / selection / 真 lezer
   结构 / 一次 undo / redo 的定向对拍；`tests/unit/editor-transition-matrix.test.ts` 另用真 lezer
   判矩阵 list-marker 格的正文起点 Enter 仍产出「段落 + 三 item 的 OrderedList」。
3. **Chromium 真编辑器**（`tests/visual/scenes/list-semantics-dec05.spec.ts`）：真实键盘
   执行两条 dogfood 路径、组合容器路径与连续三次正文起点 Enter，断言文档、选区、逐行
   可见 marker 数量、旧空项活动行的 marker / 悬挂缩进 / 隐藏区间原子步、无源码 marker
   混排、行高 / padding 几何与一次 undo / redo；并直接装载多行裸 marker fixture 与
   `para\n2. abc` 续行验证 B4 的整块降级，以及存量无空格空项直接装载仍 reveal、零改写。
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

对「列表类型 × 嵌套深度 × 与项之间有无空行 × 行首缩进 × 语法树归属」的输入分布逐个取样：

1. **几何**（chromium，`tests/visual/scenes/lists.spec.ts`）：取目标行**文本第一个字符**的
   `getBoundingClientRect().x`，断言 L1 行与顶层段落行同 x、L2 行 = 正文左缘 +
   `--lp-list-body`；再在同一次渲染里把光标移到该行上复测，断言 L3（两次读数相同）。
2. **归属**（单元，`tests/unit/list-lazy-continuation.test.ts`）：用**真 lezer 解析器**对同一
   输入分布解析，断言渲染归属判定（`src/preview/lists.ts` 的 `listLineInfo`）对 lazy 行给出
   「按普通段落」、对真续行给出「项内」——反向用例（带缩进的续行 MUST 仍项内）与
   「语法树确实归属 ListItem」同在一处，防止判定退化成「无条件关掉续行缩进」。
3. **反向验证**：把判定条件临时改回缺陷形态（lazy 行也施 `--lp-list-body`），几何断言 MUST
   变红；不变红即说明该断言对该缺陷无区分度，不算覆盖。
4. **L5 区间与导航**（单元 + 键位层）：`tests/unit/list-lazy-continuation.test.ts` 断言
   `listLineRender` 的隐藏区间端点矩阵（列表类型 × marker 宽度 × 嵌套 × 引用前缀 × 任务项 ×
   裸行门控），以及 `listHiddenRangeAt` 在区间内部钳到可见边界、在边界位不动；
   `tests/visual/scenes/cursor-motion.spec.ts` 用真实按键断言 `←`/`→` 与 `⌃B`/`⌃F` 两组键的
   「一次到位 + 逐字素 + 反向对称 + 跨行不跳字 + 文档字节不变」。反向验证：去掉钳制调用
   （`horizontalTarget` 里的 `listHiddenRangeAt`）后逐条变红，恢复后全绿。
5. **L6 输入跨层一致性**（chromium，`tests/visual/scenes/lists.spec.ts`）：对连续空有序项分别
   走真实点击与模型选区，再覆盖 bullet / 嵌套 / 裸 marker / 组合提交代表样本。每路独立读取
   `EditorState.doc` 与 `selection.main`、逐行 marker 数量和计算样式、各内容起点的
   行盒左缘 + 计算后 `padding-inline-start`（空项正文 body x）、`document_save` 载荷、
   DOM `7.a` 与源码 `7. a` 的分层差异。反向验证至少分别破坏输入落点、marker 数量 / 几何和
   保存 / 历史语义，对应断言 MUST 变红；全部恢复后目标测试 MUST 全绿。
   `tests/visual/scenes/editing-oracle.spec.ts` 另用 CDP `Input.imeSetComposition` 驱动真引擎组合，
   对真 bullet / 有序 / 嵌套 / 裸 marker / 段落后 setext 切换逐项执行「首字符 → 删空 → 起点再退格
   → 候选提交 → 保存 → 一次撤销」，并断言相邻行 DOM 不清空；主矩阵在提交与 undo/redo 稳定后
   逐行比较 marker 数量、glyph / 序号、计算样式与正文 x，真列表目标行提交前后逐项比较，
   setext 新建列表与同文档同字体顶层参考 bullet 逐项数值比较。另以合成 beforeinput 覆盖
   WKWebView
   实测的 `deleteCompositionText`、非列表位置不接管、组合中 timer 到期的冻结、取消组合恢复，
   以及 1MB+ 文档解析未完成时的最终恢复（记录同步切片与总恢复耗时）。判定本体
   （`listContentStartAt`）由 `tests/unit/list-content-start.test.ts` 用真 lezer 解析器覆盖
   正反两侧。真机场景 153 用不点击的注入通道复核连续空项输入、文件精确字节与撤销。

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
- **既有路径不动**：本条 MUST NOT 改变行内删除、裸 marker 行 Backspace、L5 原子导航或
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
- 真机行为层（`scripts/acceptance/scenarios/120-*.md`）判**文档终态**（源码第 1 列、无补分隔
  空行）与**屏幕上的字符列**（`pixel.contrast` 在字符列采样，点与阈值由截图实测标定，带修前红
  对照）；精确的文本左缘 x 坐标归上面第 1 点的 chromium 场景（真机取色只到「这一列有没有字
  形」这一档，套件 AX 不暴露行级几何，见其 README「已知边界」）。

## 已知边界（v1 未覆盖，如实登记）

1. **lazy 行带 1–3 个空格缩进**（CommonMark 允许的 lazy 行缩进区间，如 `- a\n x`）不在 v1
   判据内：判据是「行首无源码空白」，带缩进的这一档落到 L2 的项内渲染（与既有行为一致）。
   这是「v1 只覆盖 Alex 报告的形态（退出后行首必无空白）」的知情收窄；容器内（引用前缀之后带
   1–3 个空格）同一档同样落到 L2。
