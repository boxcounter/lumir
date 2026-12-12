# Proposal: 修复强调系祖先内的行内构造不渲染（加粗里的链接显示为原文）

- Change ID: `fix-emphasis-nested-inline-dec12`
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

`**[显示文本](https://example.invalid/x)**`（链接嵌在加粗里）在 md 模式的渲染态不显示为链接：`[`、`](url)` 原文全部可见，也没有链接样式与尾标。

根因在装饰层 `src/preview/livePreview.ts` 的 `collectSyntaxDecorations`：强调系分支（`StrongEmphasis` / `Emphasis` / `Strikethrough`）推完样式 mark 与定界符隐藏后 `return false`，剪掉了该节点的子树遍历。语法树里链接是强调节点的子节点（lezer `markdownLanguage` + GFM 实测：`StrongEmphasis > EmphasisMark, Link, EmphasisMark`），于是 `Link`、`URL`（裸 URL / 角括号自动链接）、`InlineCode`、`Image` 与内层强调分支都拿不到这个节点。缺陷面因此不止「加粗里的链接」，而是「强调范围内的任意行内构造」：`***粗斜***` 的内层 `**` 同样原文可见。

同一分支里另外两处 `return false`（选区触及强调范围、callout 内容行选区显露）是有意的显露态：整段显露源码时内层构造一并显露，与标准链接「显露连同显示文本内的强调标记」同口径，本 change 保留。

living spec 对此没有条款：「live preview 装饰层」只写强调隐藏标记与显露口径，「标准 Markdown 链接的形态分类与 live preview 渲染」只写链接自身的形态，两者叠在一起时的行为无人规定——这正是渲染缺陷合同先行规则（`docs/process/rendering-defect-contract-first.md`）要求先补的不变量。

## What Changes

1. **强调系祖先内的行内构造渲染不变量**（`editor-live-preview` ADDED，同名 requirement）：封闭列表内的行内构造 N（标准链接、裸 URL、角括号自动链接、行内代码、图片、wikilink、内层强调）出现在任意强调系祖先链内（任意组合与嵌套深度）、外层强调处于渲染态时，N 的渲染态与它在同一块上下文里不在强调内时相同，外层强调样式叠加。外层强调显露（含端点相接，或 callout 内容行被触及，M168 / M119 既有口径）时整段显露、无混合态；wikilink 与行内公式由独立词法层按自身口径显露，从该子句显式排除。N 为链接时 ⌘-点击 / ⌘⏎ 照常激活；指针落点修正与装饰层用同一份「是否处于渲染态」判据。
2. **实现**：强调分支在渲染态改为继续进入子树（`return false` → `return`），两处显露态的 `return false` 不动。定界符隐藏的单一出处 `emphasisEnvelope` 只取直接子节点的 `*Mark`，内外层各隐藏各自的定界符，不重复隐藏；表格 cell 的行内白名单对子节点照常生效。
3. **指针落点修正的嵌套形态**（实现 What Changes 1 的落点子句，`src/preview/hidden-tail-caret.ts`）：链接自此在强调里渲染后，「点击强调里链接的末字之后」会先被修正到链接尾 `)` 之后，而该位置仍在外层强调的零宽收尾段里。修正在链接尾之后再按强调链外推一轮，落到最外层收尾标记之后——这是既有 M539 条款「嵌套强调取最外层」对新可达形态的照章适用，不新增口径。
4. **「是否处于渲染态」的单一判据**（评审 r1 P2-1 / P3-3，新模块 `src/preview/inline-render-state.ts`）：装饰层与落点修正此前各判一次，落点修正对链接只判「自身未被触及」、对强调只判「自身未相接」，漏了「强调祖先显露 ⇒ 子树整段显露」与 callout 内容行行级显露（M119）。后果是强调显露态下点击其中链接的末字之后，光标被甩过可见的 `](url)`；callout 内容行被触及时点 `**` 之前也会被推过 `**`（后者早于本 change 存在）。两处改为调用同一组函数：强调「自身相接或 callout 内容行被触及」即显露、显露的强调整棵子树显露，链接「自身未被严格触及且强调祖先都处于渲染态」才算渲染态。这只是把落点修正对齐到 living spec 既有的「判定口径与装饰层的隐藏判据逐字同源」「显露态一律不动」，装饰层的渲染输出不变（下钻剪枝本就等价于祖先检查）。评审 r1-delta P2-1 指出判据只覆盖了强调祖先：判据随后写全装饰层的全部剪枝点，逐一用落点修正的纯函数探针构造反例核对（`.local/missions/fix-emphasis-nested-inline-dec12/probe-prune-points.ts`）：
   - 标准链接祖先被触及（整条显露，含标签内的 `**`）：可达，修前点 `**` 之前会被推过 `**`，纳入；blocked 链接被触及时装饰层同样剪枝，纳入；未被触及时装饰层继续下钻，不剪。
   - frontmatter 块：显露态下块内源码可见、装饰层不进入，修前点 `**` 之前会被推过，可达，纳入（未显露时是整块 widget，点不进去）。
   - 降级表格：整块原文、装饰层不进入，修前同样会被推过，可达，纳入。
   - 图片：alt 被 widget 整体替换，指针落不进去，不可达；为保持判据与装饰层剪枝面一致仍纳入。顺带修正一处渲染输出：表格 cell 内图片保持原文（cell 白名单不渲染图片），master 上遍历仍会下钻进 `Image`，于是 `| 甲 ![**xy**](u) 乙 |` 的图片原文里 `**` 被隐藏、alt 加粗，形态自相矛盾；装饰层改调共享判据后按图片祖先剪枝，cell 内图片 alt 里的强调改为整段保持原文（落点也不修正）。
   - wikilink 词法区间：装饰层不进入（见第 5 条），纳入。
5. **无 URL 方括号文本里的行内构造**（评审 r1-delta P3-1，同一类剪枝缺陷，按 Alex「确定 bug 直接立项开修」并入）：`[甲 **粗体** 乙]` 这类方括号在语法树里是没有 `URL` 子节点的 `Link`，链接分支 `if (!parts) return false` 把里面的强调 / 行内代码 / 图片 / 自动链接全部剪成原文。改为继续下钻（方括号本身仍是原文）；`[[x]]` 的内层也是这种节点，用与 `collectWikilinks` 同一份 span 定位（`findWikilinkSpans`）判出 wikilink 区间、照旧不进入，避免同一区间两层装饰。同一类排除还在 `src/preview/links.ts` 的 `literalLinkOfNode`：它此前排除一切 `Link` 祖先，方括号里的角括号自动链接因此不装饰、也不可 ⌘⏎；改为只排除标准链接（`standardLinkParts` 非空的 `Link`），装饰与激活共用这一处，一并修正。

核对过、不需要改的面：链接激活（`src/preview/links.ts` 的 `standardLinkAt` / `literalLinkAt` 从命中节点沿父链找 `Link` / `URL`，与强调祖先无关，⌘-点击与 ⌘⏎ 两条路径照常命中）；语法包裹外扩（`src/preview/syntax-envelope.ts` 逐轮由内向外扩，强调里的链接先扩链接、再扩外层强调）；wikilink（`[[x]]` 由独立的词法扫描 `collectWikilinks` 装饰，渲染态修前修后都不受强调分支影响；它在语法树里是不带 `URL` 的 `Link`，进入子树后 `Link` 分支对它原样返回。显露态下它只按自身严格重叠显露，外层强调显露时它保持 widget——这是既有行为，条款将其显式排除在「无混合态」之外，不在本 change 改）。

## Non-goals

- 不改强调范围的显露口径（含端点相接、整段显露），也不把显露粒度细化到「只显露被触及的内层链接」。
- 不改链接、裸 URL、行内代码、图片、wikilink 各自的渲染形态与激活语义；不改表格 cell 的行内白名单。
- 不改 wikilink 与行内公式的显露口径（它们按自身严格重叠显露，外层强调显露时可保持 widget）；改成随外层一并显露须另行裁决。
- 不修「方括号里含裸 URL」的形态（既有缺陷，Alex 2026-12-12 裁决立项，由叠在本 change 之上的 change `fix-bracket-bare-url-link-dec12` 修复）：lezer 把 `[甲 https://… 乙]` 里的裸 URL 挂成该 `Link` 的 `URL` 子节点，`standardLinkParts` 只要求「有 URL 子节点 + 至少两个 LinkMark」，于是把它判成显示文本为「甲 https://… 乙」、目标为该 URL 的标准链接——方括号这两个正文字符被当成定界符隐藏（chromium 实测上屏 `甲 https://example.invalid/bare 乙↗︎`；`[https://example.com]` 同理），而 CommonMark 下它根本不是链接。修法与条款见 `openspec/changes/fix-bracket-bare-url-link-dec12/`（判据收紧为「`]` 之后紧跟 `(target)`」）；本 change delta 里「无 URL 的方括号文本」款的定义随之改为同一判据。
- 不改视觉样式与 token（强调样式叠在链接上用既有的 `.cm-lp-strong` / `.cm-lp-em` / `.cm-lp-strike` 与 `.cm-lp-link`，零新 class、零新色值）。
- 不改写源文件（ADR 0003 §3）；不动装饰层的视口增量纪律（ADR 0002 §6）。

## Impact

- 影响的 specs：`editor-live-preview`（ADDED「强调系祖先内的行内构造渲染不变量」）。为什么不是 MODIFIED：两条相关的既有 requirement 的现行条款逐字不变，新条款只补两者组合时的不变量；MODIFIED 是整块替换（`docs/process/openspec-workflow.md`「MODIFIED 是整块替换」），要整块复制两条长 requirement 再插一段，归档丢段面更大而无收益。
- 影响的代码：`src/preview/livePreview.ts`（强调分支下钻；强调 / 链接 / 行内代码的显露判断改调共享判据）、`src/preview/hidden-tail-caret.ts`（落点修正在链接尾后再外推一轮；渲染态判据改调共享判据）、新增 `src/preview/inline-render-state.ts`（共享判据）、`src/preview/links.ts`（`literalLinkOfNode` 只排除标准链接祖先）。
- 影响的测试：新增 `tests/visual/scenes/emphasis-nested-inline-dec12.spec.ts`（结构断言，无像素基线；渲染态属性测试 + 显露矩阵 + 激活）；`tests/unit/hidden-tail-caret.test.ts`、`tests/unit/syntax-envelope.test.ts` 各补一条；新增真机验收场景 `scripts/acceptance/scenarios/12e-emphasis-link-dec12.md` 与 fixture `links-emphasis.md`。
- 产品可见变化：强调范围里的链接 / 裸 URL / 角括号自动链接 / 行内代码 / 图片 / 内层强调从「源码可见」变为正常渲染。既有视觉基线里若有这类组合会出现像素差，需按基线更新的人肉裁决点处理（本 change 不更新基线）。
- 关联约束：ADR 0002 §6（视口增量构建，本修复只让遍历多进入强调节点的子树，量级是强调范围内的子节点数）；ADR 0003 §3（不改写文档）。

## 节点 1：提案评审

Alex 2026-12-12 裁决：确定 bug 直接立项开修。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否：待提交 | 改动留在 worktree，由编排方统一提交 |
| released | 否 | 本批不打包 |
| machine PASS | 待填 | 见 tasks.md 第 4 节读数；提交后由编排方按 tip 复跑并填写 |
| native PASS | 否：待真机 | 场景 `12e-emphasis-link-dec12`，真机时段由编排方协调 |
| archived | 否：待归档 | — |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。
