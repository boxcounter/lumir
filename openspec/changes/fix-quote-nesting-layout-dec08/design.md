# Design: fix-quote-nesting-layout-dec08

## 1. 容器链的单一判定

`src/preview/containers.ts` 的 `containerChainAt(tree, line)`：取行尾位置向上走祖先，收集 Blockquote 与 ListItem，按外 → 内整理为 `quotes[k]`（第 k 层引用）与 `items[k]`（第 k 层竖线之前、上一层内容区里最内的列表项）。livePreview 与 ListLayout 都只读这一份，层号 k 因此在两边一致。

## 2. 几何落点

- **最内层**：仍是行盒自己——竖线 = `border-left`，内距 = `padding-left: var(--lp-quote-inset)`。单层、且不在列表项里的引用不带新类、没有 inline style，DOM 与修订前逐字节相同。
- **外层**：行带 `cm-lp-quote-nest`，`margin-left = --lp-quote-margin`（= 最内层竖线的 x）。外层每条竖线与外层 callout 底色是 `::before` 的背景层，画在 margin 让出的区域里（`::before` 的 left 再退一条竖线宽：绝对定位的包含块是 padding 盒）。
- **x 的合成**（livePreview 的 `quoteLineDecoration`，只引用变量名）：第 k 层竖线 x = Σ_{j≤k} `--lp-ctx<j>`（列表项正文列）+ Σ_{j<k}（`--lp-quote-bar` + 第 j 层内距）。`--lp-ctx<j>` 的像素值由 ListLayout 写（该项所在组 `body × unit`，与该项真续行的内容列同一份写值）。
- **项首行起引用**（评审 r1 P2-1，`- > 引文`）：行盒不能整体平移过 marker。「自层」退到该项所在容器（项在顶层时没有自层竖线），项内各层的竖线 / 底色由 `::before` 画在行盒里（`isolation: isolate` + `z-index: -1`：在行底色之上、正文之下）；列表行内距 + `--lp-quote-after-marker` 合成首行正文起点，`text-indent` 与 marker 右侧让出同样宽度，marker 留在兄弟项的 marker 列，软折行续行与下一行引用正文同列。callout 类型标签是 inline-flex、会继承负 text-indent，标签 text-indent 归零。
- **段落 lazy 续行**（评审 r1 P3-1）：本行 `>` 个数少于所在引用层数时，前缀之后的缩进也隐藏。
- **单一写值**：`theme.ts` 的 `.cm-content` 上写 `--lp-quote-bar`、`--lp-inset-quote`、`--lp-inset-callout`、`--lp-inner-bar-quote` / `--lp-outer-bar-quote` 与五族 `--lp-callout-{bar,tint}-<族>`（eink 档另写一份）；最内层行盒的 fam 类与外层竖线都读它们。
- **列表嵌套边界**：`lists.ts` 的 `parentList` 遇到 Blockquote 截断——引用里的列表从深度 1 起算。
- **缩进隐藏**：列表项内的引用行，每个 `>` 之前的空白用 `hideQuoteIndent` 隐藏（与 QuoteMark 同一条 touchesSelection 显露判据），登记为 replace 站点 `quote-indent`。
- **lazy**：`listLineInfo` 的 rendered 判据从「行首 offset > 0」改为「容器前缀（每层 `>` 加至多一个分隔空白）之后的缩进 > 0」；不在引用里时两者逐值相同。

## 3. 视觉保真（候选观感，归 Alex 审美裁决）

几何（条数、位置、内距）由不变量钉死，两个候选只差外层普通引用竖线的颜色：

| 候选 | 外层竖线 | 最内层竖线 | 说明 |
|---|---|---|---|
| A（推荐，已实现） | 2px `--border` | 2px `--border` | 每层同一条线，与 HTML 嵌套 blockquote、harness pane 的 `blockquote` 样式同口径 |
| B | 2px `--border-soft` | 2px `--border` | 外层退后，最内层突出；浅色主题下外层线对比度偏低 |

切换：`src/preview/theme.ts` 的 `"--lp-outer-bar-quote"` 一个值（A = `var(--border)`，B = `var(--border-soft)`）。普通引用竖线取色的唯一取值点是 `livePreview.ts` quoteLineDecoration 的 `barColor`（最内层 → `--lp-inner-bar-quote`，其余 → `--lp-outer-bar-quote`），行盒边框（普通行恒为最内层）读 `--lp-inner-bar-quote`；项首行模式下竖线画在边框还是 `::before` 层都走同一取值，容器链相同的各行上同一条竖线同色、项首行与其后续行同色（属性测试 N7；颜色按「是否为本行最内层」逐行取，故 B 下 `> 甲` / `> > 乙` 的第 1 层在两行上颜色不同，这是 B 的设计，测试里把 `--lp-outer-bar-quote` 覆盖成探针红以获得区分度）。外层 callout 的竖线与底色两候选相同（族色）。

前后对照（合成 fixture，git 外）：`.local/reviews/fix-quote-nesting-layout-dec08/sbs-looks-light.png`、`sbs-looks-dark.png`（左修复前 / 中 A / 右 B），原图 `looks-*.png`。

已知观感取舍（不在判据内）：callout 套 callout 时内层底色直接画在正文面上、不叠合外层底色；callout 的末行是内层引用行时，末行补白与圆角落在那条引用行上（外层底色随 `::before` 延伸）。
