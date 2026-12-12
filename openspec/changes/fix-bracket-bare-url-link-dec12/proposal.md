# Proposal: 方括号文本不构成链接（方括号里的裸 URL 不再被渲染成标准链接）

- Change ID: `fix-bracket-bare-url-link-dec12`
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 依赖：叠在 change `fix-emphasis-nested-inline-dec12` 之上（该 change 尚未合并 master；本 change 的实现与条款以它的
  「方括号文本继续下钻」「字面 URL 只排除标准链接祖先」为前提），两者按链序串行归档。

## Why

`[甲 https://example.invalid/bare 乙]` 与 `[https://example.invalid/x]`（方括号之后没有 `(target)`）在 md 模式的渲染态被当成
标准链接：两个方括号被隐藏，整段渲染成链接样式，尾标落在整段末尾（chromium 实测上屏 `甲 https://example.invalid/bare 乙↗︎`）。
按 CommonMark 这两种都不是链接：方括号是正文字面，里面的裸 URL 应按字面 URL（GFM autolink）装饰。

根因（lezer `markdownLanguage` + GFM 实测，探针 `.local/missions/fix-bracket-bare-url-link-dec12/probe-tree.ts`）：

- lezer 把方括号文本里的裸 URL 挂成该 `Link` 的 `URL` 子节点：`[甲 https://… 乙]` = `Link > LinkMark"[", URL, LinkMark"]"`；
  引用点 `[https://…][r]` = `Link > LinkMark"[", URL, LinkMark"]", LinkLabel`；`[[https://…]]` 的内层同形。
- `src/preview/links.ts` 的 `standardLinkParts` 判「是不是标准链接」只看「有 `URL` 子节点 + 至少两个 `LinkMark`」，于是上面三种
  全被判成标准链接（显示文本 = 方括号之间的全部内容，目标 = 那个裸 URL）。装饰、语法包裹外扩、指针落点修正、链接激活与
  上一个 change 新增的共享判据（`src/preview/inline-render-state.ts`）都经这一处，五个面同时出错。
- 图片分支同根（编排方 2026-12-12 按 Alex「确定 bug 直接修」口径并入本 change）：`![https://example.invalid/x]` = `Image > LinkMark"![", URL, LinkMark"]"`，
  装饰层 Image 分支与 `src/preview/attachments.ts` 的两处图片枚举只看 `getChild("URL")`，于是它被渲染成远程图片占位（CommonMark 下不是图片）；
  `![www.example.invalid/a.png]` 还会被当成 vault 内图片去读附件、计入摘录图片数；`![https://a](b.png)` 取标签里的 `a` 当图片源。
- 同一判据的第二个症状：`[https://example.invalid/label](https://example.invalid/target)` 有两个 `URL` 子节点，
  `getChild("URL")` 取到的是标签里的那个，目标被当成 `label`（`title`、⌘-点击 / ⌘⏎ 打开的都是标签 URL）。

评审给的修法线索是「要求 `](` 这对 LinkMark」。复核成立：标准行内链接的 `]` 与 `(` 是两个首尾相接的直接子 `LinkMark`；
未闭合 `[x](u`、空格隔开 `[x] (u)`、转义 `[x]\(u)` 都不产出 `(` 这个 LinkMark；引用点有 `LinkLabel` 而无 `(`。上一个
change 已把 `literalLinkOfNode` 改为只排除标准链接祖先，判据收紧后方括号里的裸 URL 确实自动落到字面链接路径（装饰与激活）。
复核中补出的一处：`[[https://…]]` 与别名形态 `[[笔记|https://…]]` 的内层此前因「是标准链接」而被字面入口排除，判据收紧后
它们会落进字面入口——装饰层在 wikilink 区间剪枝看不到，但字面入口要同样排除 wikilink 区间，否则行为改变（见 What Changes 2）。

living spec 的「标准 Markdown 链接的形态分类与 live preview 渲染」正是用这条已失效的判据下定义的（形态 1 =「`Link` 节点的
`URL` 子节点」、形态 2 =「父节点既不是 `Link` 也不是 `Image`」），没有任何条款规定「方括号文本」——渲染缺陷合同先行规则
（`docs/process/rendering-defect-contract-first.md`）要求先补不变量。

## What Changes

1. **方括号文本不构成链接**（`editor-live-preview` ADDED，同名 requirement）：方括号文本 = 不构成标准链接（`]` 之后没有
   紧跟 `(target)`）、不落在 wikilink 词法区间内的 `Link` 节点，输入分布写成「任意内容 S × 后缀（无 / 引用标签 / 不相接
   的括号 / 未闭合 / 转义）× 外层强调链 × 块上下文」。其中的字符按正文渲染、方括号可见；S 与它不在方括号里时逐字符渲染相同，
   S 里的裸 URL / 角括号自动链接按字面 URL 口径装饰与激活（⌘-点击、⌘⏎、⌥⏎ 菜单、表格全屏快照）；落点修正与外扩不把它当
   链接；四处判定同源。标准链接 `[x](u)`（含 `(<u>)`、`( u )`、空标签、带 title）与引用点本身的行为不变。
2. **判据实现**（`src/preview/links.ts`）：新增 `inlineTargetOf`——`]` 与 `(` 两个直接子 `LinkMark` 首尾相接、目标取 `(`
   之后的 `URL`；`standardLinkParts` 改为调用它。装饰层 Link 分支、`syntax-envelope` 的 `standardLinkEnvelope`、
   `hidden-tail-caret` 的链接尾判定、`inline-render-state` 的祖先剪枝、`standardLinkAt` / `literalLinkOfNode`（激活与 URL
   装饰）全部经 `standardLinkParts`，零处另写判据，判据收紧在五处同源生效。`literalLinkOfNode` 额外排除 wikilink 词法区间，
   用与装饰层同一份 `withinWikilinkSpan`（从 `inline-render-state.ts` 移到 `wikilinks.ts`，两处共用）。
3. **标签是 URL 的标准链接取 `(` 之后的目标**（MODIFIED「标准 Markdown 链接的形态分类与 live preview 渲染」，补一个场景）：
   同一判据的直接结果，`[https://a](https://b)` 的 `title` 与激活目标改为 `b`。MODIFIED 同时改准该 requirement 里依赖旧判据的
   四句定义（形态 1、形态 2、引用点、wikilink），整块复制现行正文，其余逐字不变。

4. **图片同一判据**（同一 ADDED requirement 的「图片同一判据」款 + 场景）：新增 `standardImageTarget`（同样经 `inlineTargetOf`），
   装饰层 Image 分支、`literalLinkOfNode` 的图片祖先排除、`inline-render-state` 的图片剪枝（新函数 `imagePrunesSubtree`，装饰层与落点修正
   共用）、`attachments.ts` 的 `collectImageRefs`（图片引用钮 / 引用进对话）与 `countExcerptImageRefs`（摘录图片计数）都改调它。
   无 `(target)` 的 `![S]` 不渲染为图片，`!` 与方括号是正文，S 按方括号文本继续下钻；`![[…]]` 嵌入按 wikilink 区间照旧剪枝。
   回扫既有场景：`scripts/acceptance`、`tests/visual`、`demo` 的 fixture 里没有 `![url]` / `![url](x)` / 方括号含 URL 的写法，既有期望无需改。

核对过、行为不变的面（单测与 chromium 场景都有对照组）：`[x](u)`、`[x](<u>)`、`[x]( u )`、`[](u)`、带 title、
`[x](note.md)`、未闭合 `[x](u`（本来就不是 `Link` 的完整形态，括号后的裸 URL 照旧是字面链接）、`[x]()`（空目标，修前修后都
不是标准链接）、引用点 `[x][r]`；图片 `![x](u)`、`![](u)`、`![x](<u>)`、带 title、表格 cell 内图片保持原文（cell 白名单）、`![[…]]` 嵌入。

## Non-goals

- 不改字面 URL 的装饰与激活形态（仍是 M272 / `fix-bare-url-cjk-boundary-nov21` 的口径），只让方括号里的 URL 进入这条既有路径。
- 不改引用式链接引用点的口径（引用点本身保持原文、不解析定义处的 URL）。
- 不改 wikilink 的定位、显示与激活（wikilink 区间内的 URL 维持「不是字面链接」）。
- 不改视觉样式与 token（零新 class、零新色值）；不改写源文件（ADR 0003 §3）；不动装饰层的视口增量纪律（ADR 0002 §6）。
- **跨 capability finding，不在本 change 修**：harness 面板的 markdown 渲染（`src/harness-panel.ts:2492` 的 `Link` 分支）同样只看
  `getChild("URL")`，`[甲 https://… 乙]` 在 agent 面板里会被渲染成一个锚、`[https://a](https://b)` 的 href 取 `a`。它属于
  harness capability，由编排方向 Alex 提议另行立项。

## Impact

- 影响的 specs：`editor-live-preview`（ADDED「方括号文本不构成链接」；MODIFIED「标准 Markdown 链接的形态分类与 live preview 渲染」）。
- 影响的代码：`src/preview/links.ts`（`inlineTargetOf` + `standardLinkParts` 改调它；`literalLinkOfNode` 排除 wikilink 区间）、
  `src/preview/wikilinks.ts`（接收 `withinWikilinkSpan`）、`src/preview/inline-render-state.ts`（改为从 wikilinks.ts 引用；新增 `imagePrunesSubtree`）、
  `src/preview/attachments.ts`（两处图片枚举改调 `standardImageTarget`）、`src/preview/livePreview.ts`（Image 分支）；
  `livePreview.ts` / `syntax-envelope.ts` / `link-follow.ts` 只改注释。
- 影响的测试：新增 `tests/unit/bracket-link-shape.test.ts`（判定层属性测试，四个消费面 + 图片维度）、`tests/unit/excerpt-image-refs.test.ts` 与
  `tests/unit/image-quote-collect.test.ts` 各补一条、
  `tests/visual/scenes/bracket-bare-url-dec12.spec.ts`（结构断言，无像素基线：渲染属性测试含图片维度 + 链接 / 图片对照组 + 激活 + 快照激活）；
  新增真机验收场景 `scripts/acceptance/scenarios/12b-bracket-bare-url-dec12.md` 与 fixture `links-bracket.md`。
- 叠加的上一个 change：`fix-emphasis-nested-inline-dec12` 的 proposal Non-goals 改为指向本 change；其 delta 里原名「无 URL 的方括号文本」的那一款
  的定义由「没有 `URL` 子节点的 `Link`」改为「不构成标准链接（`]` 之后没有紧跟 `(target)`）的 `Link`」——不改是新旧判据并存。
- 产品可见变化：上述方括号文本的方括号重新可见、链接样式与尾标只落在 URL 上；标签是 URL 的标准链接打开 `(` 之后的目标；
  `![url]`（无目标）不再显示为图片占位、不再被引用钮枚举或计入摘录图片数；`![url](path)` 显示 `path` 那张图。
  既有视觉基线里若含这类形态会出现像素差，按基线更新的人肉裁决点处理（本 change 不更新基线）。
- 关联约束：ADR 0003 §3（不改写文档）；ADR 0002 §6（判据只多看两个相邻子节点，量级不变）。

## 节点 1：提案评审

Alex 2026-12-12 裁决：确定 bug，直接立项开修。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否：待合并 | 实现分支 `impl-fix-bracket-link-dec12`（提交见 tasks.md） |
| released | 否 | 本批不打包 |
| machine PASS | 待填 | 见 tasks.md 门禁读数；合并后由编排方按 tip 复跑并填写 |
| native PASS | 否：待真机 | 场景 `12b-bracket-bare-url-dec12`，真机时段由编排方协调 |
| archived | 否：待归档 | 须在 `fix-emphasis-nested-inline-dec12` 归档并 `--archived` PASS 之后 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。
