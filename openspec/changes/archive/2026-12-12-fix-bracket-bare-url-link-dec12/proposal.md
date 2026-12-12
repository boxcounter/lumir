# Proposal: 方括号文本不构成链接（方括号里的裸 URL 不再被渲染成标准链接）

- Change ID: `fix-bracket-bare-url-link-dec12`
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 依赖：叠在 change `fix-emphasis-nested-inline-dec12` 之上（本 change 的实现与条款以它的
  「方括号文本继续下钻」「字面 URL 只排除标准链接祖先」为前提；它先合并 master，合并 `d0b4f2a1`，本 change 后合并，合并 `7a0beb76`）。
  **归档顺序 MUST 是：`fix-emphasis-nested-inline-dec12` 合并 → 本 change 合并 → `fix-emphasis-nested-inline-dec12` 归档并取得
  `--archived` PASS → 本 change 归档并 `--archived` PASS**（评审 r1-delta P3-a：本 change 改写了前者 delta 的措辞，
  前者先归档才能让 living spec 描述的行为与 master 一致，且归档件不回改）。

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
| implemented | 是（合并 `7a0beb76`；分支 `impl-fix-bracket-link-dec12`） | 实现 `b050b85c` / `2f5cc20f`、评审 r1 返修 `4fd31bb9` / `920f049e` / `194201fd` / `aa06ef53`、分支 tip `12b03549`、合并 `fix-emphasis-nested-inline-dec12` + master `423c5eea` / `c2cee606` |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | quick：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0——代码 tip `9f1d7e21`（`.local/missions/fix-bracket-bare-url-link-dec12/gate-quick.log`；首跑 14/15、退出码 1 是新单测 `stateOf` 的类型错误，测试代码缺陷，修后复跑全绿）、r1 返修 `aa06ef53`（`r1-gate-quick.log`）、合并 tip `423c5eea`（`gate-quick-merge-423c5eea.log`）、最终分支 tip `c2cee606`（`gate-quick-final-c2cee606.log`，EXIT=0）。visual：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0——`023f63fa`（`gate-visual.log`，2634 passed / 14 skipped）与合并 tip `423c5eea`（`gate-visual-merge-423c5eea.log`，`GATE PASS visual-regression 2769s`，含 master `88120b36` 的 127 个文件与前一个 change），均零基线差异、零 `--update` |
| native PASS | 是：12b 修复后 PASS（20/20 断言），修复前 FAIL（5/20 方括号渲染面断言判红，`863bc4f9`） | `.local/acceptance/2026-12-12/12b-bracket-bare-url-dec12/status.txt` = PASS；`.local/acceptance/2026-12-12-prefix-863bc4f9/12b-bracket-bare-url-dec12/status.txt` = FAIL；oracle 修正史 `.local/acceptance/2026-12-12/12b-run-history/notes.md`。**读数取于评审 r1 返修之前**（`0cc01cea` + 场景 oracle 修正 `02ac36aa`）；其后 `src/` 只改了 `linkOfNode`（只影响标准链接标签内无目标 `![S]` 的激活，12b 不覆盖，由单测 `bracket-link-shape` 守）与注释，评审 r1-delta 已核 |
| archived | 是（归档提交 `3ac4cfca`；`--archived` PASS） | `--archived` PASS（1 条 MODIFIED / 41 段 / 0 丢段，1 条 ADDED 已并入），读数见「归档后」；前一环 `fix-emphasis-nested-inline-dec12` 归档提交 `1fdaaf10` 先取得 `--archived` PASS |

### 五要件（归档前）

1. **方案已批准**：节点 1 = Alex 2026-12-12「确定 bug，直接立项开修」（该缺陷由 `fix-emphasis-nested-inline-dec12` Non-goals 提议立项，Alex 同意立项）；实现期没有静默扩 scope。
2. **独立 reviewer**：review-bracket，r1 needs-changes（`.local/reviews/fix-bracket-bare-url-link-dec12-r1.md`，绑 `0cc01cea`，一条 P2 + 三条 P3）→ r1-delta clean-with-nits（`…-r1-delta.md`，**绑分支 tip `12b03549`**，无 P1 / P2；P3-a 的归档顺序约束已写入本 proposal 依赖行与 backlog 条目）。合并 master 与前一个 change 后的 tip（`c2cee606`）相对 `12b03549` 只多 merge 提交与 `COVERAGE.md` 重生成，本 change 的 `src/` 零改动。
3. **tasks**：24 项全勾（23 项已勾 + 5.1 随本记录勾选）。
4. **门禁与真机证据**：见上表，machine 与 native 分列；动过视觉相关代码（`src/preview/**`），整档 visual 在合并后的 tip 上绿。
5. **规格对账（归档前读数）**：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 3 份 delta，3 条 MODIFIED，对比 77 段，无静默丢段）`（合并后 master 读数）；`validate --all --strict` `Totals: 35 passed, 0 failed (35 items)`；归档跟踪队列有且仅有一条条目（docs-check 门禁）。

### 节点 2 告知项（不阻塞）

- 归档顺序见依赖行：`fix-emphasis-nested-inline-dec12` 先归档并 `--archived` PASS，本 change 后归档。
- r1 P3-2（`links.ts` / `inline-render-state.ts` 两处 Image 层 wikilink 排除）保留为防御性冗余，已由单测钉住语法形状，tasks 6.3 明说不算已验判据面。

### 失败与归类

- quick 首跑 `tsc-unit` 红：测试代码类型错误（不计产品 FAIL），修后复跑全绿。
- 12b 真机首跑两次 FAIL：测试 oracle 缺陷（回前台未落编辑器焦点、编辑器基线跨渲染态），只修前置与证据时刻、判据未放宽（`12b-run-history/notes.md`）。
- r1 P2-1：产品缺陷（激活面 `linkOfNode` 沿用旧「凡 Image 即屏障」口径），已修（tasks 6.1）。

### 归档后 — 2026-12-12：

- 合并提交：`7a0beb76`（`git merge --no-ff`，在前一环 `d0b4f2a1` 之后；分支已先合入前一环 tip 与 master，仅 `COVERAGE.md` 冲突，用 `node scripts/acceptance/coverage.mjs --write` 重生成）。
- 链序：前一环 `fix-emphasis-nested-inline-dec12` 归档提交 `1fdaaf10`、`--archived` PASS（0 条 MODIFIED，1 条 ADDED 已并入）之后才归档本 change，满足评审 r1-delta P3-a。
- 归档提交：`3ac4cfca`（父提交为前一环归档后记录）；归档目录 `openspec/changes/archive/2026-12-12-fix-bracket-bare-url-link-dec12/`，并入后的 living spec `openspec/specs/editor-live-preview/spec.md`（+53 / −4 行）一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-bracket-bare-url-link-dec12`，exit 0）：`Proposal warnings in proposal.md (non-blocking): ⚠ Why section should not exceed 1000 characters`；`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 1 added`、`~ 1 modified`）；`Totals: + 1, ~ 1, - 0, → 0`；`Specs updated successfully.`；`Change 'fix-bracket-bare-url-link-dec12' archived as '2026-12-12-fix-bracket-bare-url-link-dec12'.`；`openspec-links: PASS（校验 767 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-12-fix-bracket-bare-url-link-dec12：1 条 MODIFIED，对比 41 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-12 20:14）。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`）。
