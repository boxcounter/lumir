# 编辑器光标（质量合同）

> 状态：**accepted**（2026-10-23 Alex 裁决 D3「按倾向」，即按
> [proposal](../../openspec/changes/archive/2026-10-24-cursor-visibility-oct23/proposal.md) 与
> [design](../../openspec/changes/archive/2026-10-24-cursor-visibility-oct23/design.md) §2 的条款原文落地）。
> 来历：两条用户痛点——「当点击 frontmatter 时，光标特别高」「光标太细，不容易快速一眼扫到」。
> 前者是渲染缺陷，按 [渲染缺陷合同先行规则](../process/rendering-defect-contract-first.md)
> 处置：先定位不变量条款与属性测试，禁止只做案例级补丁；后者是视觉决策（宽度取 CM 默认
> 1.2px、1.2s 闪烁；原裁决 A「2px 常亮」于 2026-10-24 按 Alex 反馈 #6 改判为 B「恢复闪烁」，
> 2px 宽度于 2026-11-23 被推翻、恢复 CM 默认，见下方「光标视觉」段的三次改裁记录）。
>
> 本文件是**不变量条款**的居所。条款不引用具体案例，实现与测试按条款的输入分布扫维度。

## C1 — 光标矩形的高度 = 所在可见文本行的行盒高度

对**任意** md 文档、选区、主题与字号档：若 `drawSelection()` 画出了光标矩形，该矩形 SHALL
落在一条**可见文本行**的几何范围内，其高度 MUST 等于该行行盒的高度（同一字形度量下，容差
±1px）。光标矩形 MUST NOT 取任何**被块级 replace 装饰覆盖的源范围**的总高度（该范围可跨
多行，其替换面高度与行高没有对应关系）。若某光标位置没有任何可见文本行承载（位置落在渲染态
的替换块内或边界），系统 SHALL 在绘制前二选一：**显露该块的源码**、使光标所在源行可见，或
**把光标移到相邻的可见文本位置**；MUST NOT 在替换块的渲染面上绘制光标。

## C2 — 替换块的指针入口

渲染态的块级 replace 面（frontmatter properties、块级公式、mermaid 图表）MUST 消费
`mousedown`（`preventDefault`，MUST NOT 让原生选区滞留在 `contenteditable=false` 岛边缘）。
有对应源码的渲染面（frontmatter properties 盒、块级公式、mermaid 图表）SHALL 显露该块源码，
并把空光标放在点击位置对应的源行内；frontmatter 内没有对应源码的合成面（折叠的 doc-title、
纯装饰 padding）SHALL 只把焦点交给编辑器，光标按 C3 规范化到可见位置。任何入口 MUST NOT
改写文档。

## C3 — 装载与聚焦的初始光标

以 frontmatter 开头的 md 文档装载后，初始空光标 SHALL 位于该块之后的第一条可见文本行行首
（存在时）；不存在正文行时，编辑器获得焦点后 SHALL 显露 frontmatter 源码并把光标放到块内
可见源行。编辑器获得焦点时，若当前空光标位于已渲染 frontmatter 块的边界上，系统 SHALL 按
本条的规则规范化（有正文行 → 正文首行；无 → 显露源码）；MUST NOT 在聚焦后留下覆盖替换块
高度的光标矩形。除上述入口外，任何事务（含 `editor.goto-line` 的行首落点、程序化选区）把
空光标放到已渲染 frontmatter 块的边界上时，系统 SHALL 同样按本条的规则规范化（有正文行 →
正文首行；无 → 块内显露）；垂直移动事务归 C4 处理；装载事务除外——它由装载路径显式处理。

## C4 — 键盘垂直移动不落在替换块渲染面

垂直移动（↑↓ / ⌃P⌃N，含扩选）跨越块级 replace 时，落点 SHALL 是行进方向上的**最近可见
源码行**（钳制进块内并显露出该块），MUST NOT 停在渲染态替换块的边界上；同时 MUST NOT 一次
跨过整块（M110 的既有意图保留：块不被一步跳过）。

## C5 — 显露与光标规范化不改写文档

C1–C4 的显露、光标移动与装饰重建 MUST NOT 改写文档：`EditorState.doc` 与磁盘文件在操作前后
逐字节不变（ADR 0003 §3）。这条是既有铁律在本合同的复述，作为属性测试的公共断言。

## C6 — 水平移动在隐藏 inline 源码区间保持可见落点

对任意 md 文档、任意由 live preview 隐藏的 inline replace 源码区间，水平移动（`←` / `→`、
`⌃F` / `⌃B` 及其扩选变体）SHALL 按该构造是否有选区显露判据分流：

- **有显露判据的构造**（强调、标准链接、公式、普通 wikilink）：落点进入源码区间时 SHALL 触发该构造
  既有显露判据，完整源码 MUST 上屏；随后移动 SHALL 按字素簇在源码内逐位进行，MUST NOT 钳到区间边界，
  MUST NOT 把整条构造作为一个原子步。反向移动对称，跨行不跳字。
- **无显露判据的构造**（列表 marker 及其尾随空白；所有引用 / callout 行——含普通引用、嵌套引用、callout、引用里的列表行、
  列表里的引用——的容器前缀语法字符：每层 `>` 与其分隔空格，容器里非段落块行的 `>` 前缩进与引用里代码行的容器前缀，
  change unify-quote-prefix-reveal-dec14；其后的缩进可见、逐字符通行，change show-quote-leading-whitespace-dec13；范围见
  `docs/specs/lists.md` L5）。相邻的隐藏区间（`- > a` 的 marker 与 `>`）合并为一个原子步：落点 SHALL NOT 停在区间内部；前进落到区间右端，后退落到区间左端。
  两个边界本身 MUST 保持可达，从可见行首一次前进恰好落到正文起点，再一次前进一个字素簇，反向对称。
- 区间是否隐藏、是否有显露判据 SHALL 以渲染层同一份判定为准，MUST NOT 在移动层另建一份构造分类或
  隐藏状态真源。
- 本条的移动、显露与钳制 MUST NOT 改写文档（C5 照旧）。

## C7 — 移动层的公式 span 与全文扫描一致

光标移动的启发式（C4 的块级 widget 边界、C6 的跨公式水平移动）只取光标附近一段窗口里的公式 span。
对**任意** md 文档、任意窗口中心与窗宽：窗口版返回的公式 span 集合 SHALL 等于**全文扫描**的公式 span
中与该窗口相交的那些（整条 span、坐标与 `display` 形态逐值相同），因而恒为全文结果的子集。窗口
MUST 只决定「取哪一段」，MUST NOT 决定「怎么配对」：不得把窗口文本单独再扫描一遍——窗口起点可能切进
任意长度的 `$$…$$` 中间，窗口外的开启 `$$` 看不见，配对会整体错位（多出不存在的块级 span、丢掉
真实的行内 span）。满足本条 MUST NOT 以每次按键全文重扫为代价：全文结果按不可变 `Text` 缓存，有
`$$` 的文档与块级公式装饰共用同一份缓存条目（change fix-math-window-span-dec14；属性测试
`tests/unit/math-window-spans.test.ts`）。

## C8 — 选区层不进入行号 gutter

行号开启时，对任意视口宽度 × 行号位数（1..3 位）× 选区（起点为空行或非空行、跨 1..N 行）× 主题：每个 `.cm-selectionBackground` 矩形的左缘 MUST >= `.cm-gutters` 右缘且 >= `.cm-content` 左缘。左侧轨道最小 24px 的列模板（正文居中合同）不变，故窄视口下 gutter 盒可溢出到正文列左缘，由选区层按 gutter 实测右缘裁剪（`src/selection-paint.ts` 的 `clampToGutter`）。属性测试：`tests/visual/scenes/selection-gutter-overlap-dec17.spec.ts`。

## 条款的输入分布（属性测试口径）

条款不引用具体案例，测试 fixture 必须扫这些维度：

| 维度 | 取值 |
|---|---|
| frontmatter 形状 | 无 fm（对照）· 1 行 · 3 行 · 20 行 · 512 行（`MAX_FRONTMATTER_LINES` 上限）· 空 fm（`---\n---`）· 非法 YAML 回退 · 只有 fm 无正文 · fm + 正文 |
| doc-title | 有文件路径（折叠标题 + meta）· 无路径（无标题） |
| 入口 | 点击 properties 上 / 中 / 下三分之一 · 点击 doc-title 标题行 / meta 行 · 点击 outer padding · 点击正文（对照）· Tab 聚焦 · 装载后聚焦 · 浮层关闭交还焦点（程序化 `focus()`）· ↑ / ⌃P 从正文首行 · ↓ / ⌃N 从末段进入正文 · Shift+↑ 扩选 · 拖拽覆盖块的一部分 · ⌘A |
| 主题 | light · dark · eink |
| 字号 | 15px（出厂）· 32px（配置上限） |
| 文档位置 | fm 在文档首（唯一合法位置）；长文档滚动到中段后回到篇首；只有 fm 的短文档 |
| 列表行（C6） | 列表类型：ul（`-` / `*` / `+`）· ol（`1.` / `2)`）· 任务项（`- [ ]` / `- [x]`）；嵌套深度 1–3；marker 宽度 1 位 / 2 位 / 6 位编号与任务框；行形态：项首行 · 项内段落行（行首空白逐字符，无原子步；c ∈ {0, 1, k, k + 1, tab}，change show-list-leading-whitespace-dec12）· 非结构行（形似 marker、语法树判为段落，无原子步；`docs/specs/lists.md` S2）· 引用内列表（`> -`；项内段落行只有 `> ` 一个原子步，其后空白逐字符）· 空项行（`- `）；正文字素：ASCII · CJK · emoji ZWJ 组合序列 |
| 入口（C6） | 可见行首（marker 之前）· 隐藏区间内部（程序化落点）· 正文起点 · 正文第 2 字；`←` / `→` 与 `⌃B` / `⌃F` 两组键各一遍 |
| wikilink（C6） | resolved · ambiguous · unresolved；`[[target]]` · `[[target\|alias]]` · `[[target#heading]]`；ASCII · CJK · 组合字符 · emoji ZWJ；从左 `→` / `⌃F` 与从右 `←` / `⌃B` 及 Shift 扩选；首个内部落点显露完整源码，之后逐字素，移出后恢复三态，文档不变 |

## 实现落点（条款 ↔ 代码的单向指针）

| 条款 | 落点 |
|---|---|
| C1 | `src/editor.ts` 的 `baseTheme`（光标颜色 / 闪烁；宽度与居中取 CM 基础主题的默认值，本仓不写）；边界光标消除见 C2–C4。列表行上的行盒对齐：`src/preview/lists.ts` 的 `ListMarker.coordsAt`（marker 是 13.5px 的 inline-flex widget，CM 默认取它自己的矩形当光标高度） |
| C2 | `src/preview/replaced-source.ts`（三类块共用的指针入口）；`FrontmatterWidget` 的 mousedown 路由（`src/preview/frontmatter.ts`） |
| C3 | `firstBodyLineStart` / `normalizeFrontmatterCaret` / `frontmatterCaretSpecs`（`src/preview/frontmatter.ts`）；装载路径 `initialCaretState` / `normalizeInitialCaret`（`src/editor.ts`）；focus 处理器（`src/preview/livePreview.ts`） |
| C4 | `clampAcrossBlockWidgets`（`src/editor.ts`）与 `frontmatterCaretSpecs` 的垂直移动分支 |
| C5 | 全链路只 dispatch 选区，不改文档 |
| C6 | 无显露区间：`src/editor.ts` 的 `horizontalTarget`（钳制点）+ `src/preview/lists.ts` 的 `listHiddenRangeAt` / `listLineRender`（区间判定，与渲染共用一份）；普通 wikilink：`src/preview/livePreview.ts` 的 `collectWikilinks` 复用 `touchesSource`，widget 复用 `enterReplacedSource`；键位见 `src/keys.ts` 的 `KEY_BINDINGS`（`←` / `→` 与 `⌃B` / `⌃F` 同一条命令） |

光标视觉（**不是**组件常量）：宽度 / 居中取 CodeMirror 基础主题默认值——`border-left: 1.2px`、
`margin-left: -0.6px`，三主题同值（eink 同为 1.2px；可发现性由闪烁承担，与 1px hairline 的
0.2px 线宽差不是判据）。`src/editor.ts` **只覆盖颜色**（`borderLeftColor: var(--text)`；CM 默认
`black` 在 dark 下不可见），MUST NOT 再写 `borderLeft` 或 `marginLeft`——宽度随 CM 版本走，
本仓不钉值。闪烁直接用 CM 基础主题挂在 `.cm-cursorLayer` 上的 `steps(1) cm-blink 1.2s
infinite`（半程 `opacity: 0`，周期取 `EditorView.cursorBlinkRate` 的默认值），`src/editor.ts`
**不写**任何 animation 覆盖——`!important` 会压住 CM 在光标移动时写入内联 `animationName` 的
相位重启，让光标在「灭」相位移动后要等半程才可见。
三次改裁：① 2026-10-23（change `cursor-visibility-oct23` 的 D2）因「光标太细」加粗到 2px +
`-1px` 居中；② 2026-10-24 按 Alex 反馈 #6「光标不闪了，也不容易一眼扫到」恢复约 1.2s 周期
闪烁（宽度仍 2px，闪烁是光标可发现性的核心信号）；③ 2026-11-23（change
`restore-default-caret-width-nov23`）**推翻 2px 裁决**——light / dark / eink 统一恢复 CM 默认
宽度与居中，颜色 `--text` 与闪烁两项增益保留；后续 MUST NOT 以「再粗一点更显眼」为由回改 2px。
取值登记与理由见 [design-tokens-v1.md](design-tokens-v1.md) 的「阴影与 hairline」节。

## 属性测试与验证层

| 层 | 位置 | 判据 |
|---|---|---|
| 纯判定矩阵 | `tests/unit/frontmatter-caret.test.ts` | `firstBodyLineStart` 的输入网格；`frontmatterCaretSpecs` 的分流（边界 / 块内 / 块外 × 空 / 非空选区 × 垂直移动 / 普通事务 / 装载事务） |
| 几何 / 计算样式 | `tests/visual/scenes/m647-caret-geometry.spec.ts` | 光标矩形高度 = 所在可见行行盒 ±1px，且小于 `.cm-lp-frontmatter-outer` 高度（区分度对照）；宽度的级联声明 = CM 基础主题的 `1.2px`（`marginLeft` = -0.6px；计算样式在 Chromium DPR=1 下取整为 `1px`，故渲染读数只钉「非 2px」）、颜色 = `--text`、`animationName` ∈ {`cm-blink`, `cm-blink2`}、`animationDuration` = 1.2s 且动画运行中；暂停在 0ms / 700ms 时 `opacity` = 1 / 0（亮 / 灭相位） |
| 纯判定（C6） | `tests/unit/list-lazy-continuation.test.ts` | `listLineRender` 的隐藏区间端点矩阵（列表类型 × marker 宽度 × 嵌套 × 引用前缀 × 任务项）；`listHiddenRangeAt` 的钳制与边界不移动；非结构行恒无隐藏区间（另见 `tests/unit/reveal-only-guard.test.ts`） |
| 几何 / 按键落点（C1 列表行 + C6） | `tests/visual/scenes/m647-caret-geometry.spec.ts`、`tests/visual/scenes/cursor-motion.spec.ts` | m647：列表行四个光标入口的高度 = 正文文本行盒 ±1px（主题 × 类型 × 嵌套 × marker 宽度，含空项行与 32px 档），marker 盒高比行盒高 ≥ 2px（区分度）；cursor-motion：`←` / `→` 与 `⌃B` / `⌃F` 两组键的行首一次到位、再一次一个字素簇、反向对称、跨行不跳字、文档字节不变 |
| 显露 / 指针入口（C6 wikilink） | `tests/visual/scenes/wikilink-caret-reveal.spec.ts`、`tests/visual/scenes/wikilink.spec.ts`、`tests/visual/scenes/markdown-editing-stability.spec.ts` | 三态 × 左右方向与 Emacs 水平键的首个内部落点显露、之后逐字素；点击与两次拖选；Meta / Ctrl / Shift / Alt 不先经过编辑入口；pending 延迟迁移、只读、undo / save、离开恢复；选区与文档逐值断言 |
| 真机 | `scripts/acceptance/scenarios/228-caret-visibility.md`、`scripts/acceptance/scenarios/255-list-caret-navigation-oct29.md` | 228：点击 properties / doc-title 后 properties 撤下、标题让位、文档字节不变（光标高度归手感项）；255：列表行上 `→` 与 `⌃F` 的落点一致、文档字节不变（光标高度同样归手感项） |