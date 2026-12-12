# Tasks: fix-bracket-bare-url-link-dec12

证据目录（git 外，worktree 内）：`.local/missions/fix-bracket-bare-url-link-dec12/`——worktree 清理前须由编排方复制到主仓
`.local/missions/` 下（REVIEW.md「证据只在终端跑过」条）。

## 1. 合同

- [x] 1.1 根因复核：lezer 探针（`probe-tree.ts`）实测 `[甲 https://… 乙]` / `[https://…]` / `[https://…][r]` / `[[https://…]]` 的内层都是
  `Link > LinkMark, URL, LinkMark(, LinkLabel)`，`[https://a](https://b)` 有两个 `URL` 子节点；未闭合 / 空格隔开 / 转义括号都不产出 `(` LinkMark。
  线索「要求 `](` 这对 LinkMark」成立，并补出 wikilink 区间这一处（判据收紧后 `[[https://…]]` 内层会落进字面入口）。
- [x] 1.2 合同：ADDED「方括号文本不构成链接」（输入分布：内容 × 后缀 × 外层强调 × 块上下文；渲染、激活、落点、外扩四处同源）；
  MODIFIED「标准 Markdown 链接的形态分类与 live preview 渲染」只改依赖旧判据的四句定义并补「标签是 URL」场景，整块复制现行正文。
- [x] 1.3 上一个 change 的指针：proposal Non-goals 改为指向本 change；delta 里「无 URL 的方括号文本」款的定义改为同一判据（评审 r1 P3-1 后款名也改为「方括号文本」，见 6.2）；
  `emphasis-nested-inline-dec12.spec.ts` 方括号维度的注释改为指向本 change 的属性测试。

## 2. 实现

- [x] 2.1 `src/preview/links.ts`：新增 `inlineTargetOf`（`]` 紧跟 `(`、目标取 `(` 之后的 `URL`），`standardLinkParts` 改调它。
- [x] 2.2 同源核对：装饰层 Link 分支、`standardLinkEnvelope`、`inLinkTail`、`prunedByAncestors`、`standardLinkAt`、
  `literalLinkOfNode` 全部经 `standardLinkParts`；激活的 ⌘⏎ / ⌘-点击 / ⌥⏎ 菜单 / 快照激活都经 `link-follow.ts` 的 `linkTargetAt`。
  更正（评审 r1 P2-1）：首版说「零处另写判据」不成立——`standardLinkAt` 的 `linkOfNode` 仍对一切 `Image` 截断（旧口径），标准链接标签里的无目标
  `![S]` 渲染为标签文字、激活却是死区（修前同样存在，不是回归，但违反本 change 的「图片同一判据」款）。已改为只在标准图片上截断，见 6.1。
- [x] 2.3 `literalLinkOfNode` 排除 wikilink 词法区间；`withinWikilinkSpan`（含按行缓存）从 `inline-render-state.ts` 移到 `wikilinks.ts`，装饰层剪枝与字面入口共用。
- [x] 2.4 注释改准：`livePreview.ts` Link / URL 分支、`inline-render-state.ts` 文件头、`syntax-envelope.ts`、`link-follow.ts`。
- [x] 2.5 图片同一判据（第二个提交）：`standardImageTarget`（经 `inlineTargetOf`）；装饰层 Image 分支、`literalLinkOfNode` 的图片祖先、
  `inline-render-state` 的 `imagePrunesSubtree`（装饰层与落点修正共用）、`attachments.ts` 的 `collectImageRefs` / `countExcerptImageRefs` 改调它。
- [x] 2.6 回扫既有场景（openspec-workflow「回扫既有场景」条）：`scripts/acceptance`、`tests/visual`、`demo` 的 fixture 里没有 `![url]` / `![url](x)` / 方括号含 URL 的写法，既有期望无需改。

## 3. 测试与反向必红

- [x] 3.1 判定层属性测试 `tests/unit/bracket-link-shape.test.ts`：生成器扫 方括号内容 8 种 × 后缀 6 种（无 / `[r]` / `[]` / ` (note.md)` /
  `(note.md` / `\(note.md)`）× 外层强调 3 种 × 块 6 种 = 864 用例，断言形态判定、字面入口命中（目标逐字是 URL 自己）、落点不修正、
  外扩不吞方括号；对照组 8 种标准链接写法 + 未闭合 / 空目标；wikilink 区间内的 URL 不入选。生成器自检：除角括号外每个用例都挂着 `URL` 子节点（缺陷输入域）。
- [x] 3.2 渲染属性测试 `tests/visual/scenes/bracket-bare-url-dec12.spec.ts`（结构断言，无像素基线）：内容 7 种 × 后缀 5 种 × 外层强调 3 种 ×
  块 6 种 = 630 用例，逐字符渲染模型判「方括号行 = 裸行在 S 两侧插入正文方括号、`]` 后插入后缀正文」；对照组（5 种标准链接写法、空标签、未闭合）；
  激活（⌘-点击 / ⌘⏎ / ⌥⏎ 菜单首行 / 方括号正文上无入口 / 标签是 URL 的链接打开 `(` 之后的目标）；表格全屏快照里点击与 ⌘-点击。
- [x] 3.3 反向必红（日志在证据目录）：
  - 恢复旧判据（`getChild("URL")` + ≥2 LinkMark）→ 单测 `pass 1 / fail 5`（形态判定 `共 6696 条违例 / 864 个用例`、落点 `共 1008 条`、外扩 `共 1512 条`、
    对照组与 wikilink 两条亦红，`reverse-red-unit-old-predicate.log`）；视觉 `4 failed / 1 passed`（属性测试 `共 540 / 630 个用例违反不变量`——恰为除角括号外的全部用例；
    对照组、激活、快照三条亦红，`reverse-red-visual-old-predicate.log`）。恢复后单测 `pass 6 / fail 0`（`green-unit.log`）、视觉 `5 passed`（`green-visual.log`）。
  - 去掉 `literalLinkOfNode` 的 wikilink 区间排除 → 单测 `pass 5 / fail 1`（wikilink 那条，`reverse-red-unit-wikilink-exclusion.log`）。
  - 生成器自检（单测）：把「URL独占」的内容改成无 scheme → 自检判红（`reverse-red-unit-generator.log`）。
  - 生成器自检（视觉）：把未闭合后缀 `(note.md` 改成闭合的 `(note.md)`（用例变成真链接）→ 判红「方括号后紧跟 ( LinkMark」（`reverse-red-visual-generator.log`）。
  - 测试 oracle 修正一次（不计产品 FAIL）：视觉自检首版按文本判「`]` 后紧跟 `(`」，把未闭合后缀误判为违例，改为看语法树的 `(` LinkMark（`visual-first.log`）。
- [x] 3.4 相关视觉 spec 结构模式（chromium）：本 spec + emphasis-nested-inline-dec12 + render-link + wikilink + wikilink-caret-reveal + activatable-link-menu-dec11 +
  m240-table-fullscreen-links + m687-semantic-selection → `144 passed`（`related-visual.log`）。
- [x] 3.5 图片维度：单测 288 个 `![S]X` 用例（形态判定 + 字面入口）、图片对照组 5 种写法 + 嵌入、落点修正（无目标 `![…]` 里的粗体修正、标准图片 alt 里不修正）；
  `excerpt-image-refs` / `image-quote-collect` 各补「无目标不算 / 标签是 URL 取 `(` 之后」；视觉属性测试加图片维度（210 用例，总 840）与图片对照组（附件读取记录）。
  反向必红：`standardImageTarget` 恢复旧判据 → 单测 `pass 26 / fail 4`（图片维度 `共 576 条违例 / 288 个用例`，`reverse-red-unit-image-predicate.log`）；视觉 `共 180 / 840`（恰为图片维度除角括号外的全部用例）+ 图片对照组红
  （`reverse-red-visual-image-predicate.log`）。装饰层 Image 分支无目标时恢复剪枝 → `共 175 / 840`（图片维度 210 例减去表格 cell 的 35 例——cell 白名单本就不进 Image 分支，对照成立，`reverse-red-visual-image-descend.log`）。
  `imagePrunesSubtree` 恒真 → 单测落点那条判红 `pass 8 / fail 1`（`reverse-red-unit-image-caret-prune.log`）。恢复后单测 `pass 9 / fail 0`（`c2-green-unit.log`）、视觉 `6 passed`（`c2-green-visual.log`）。
  事故登记（不计产品 FAIL）：一次变异用整文件读写还原 `livePreview.ts` 时读工具截断在 2000 行，文件被写短；已从提交 1 的版本还原并重放图片分支改动，`git diff --stat` 核对只剩预期的 19 行改动，随后重跑变异与绿读数。
  复跑：相关视觉 spec 结构模式（本 spec + emphasis-nested-inline-dec12 + render-link + m633-image-quote + m182 / m187 图片 + m629-image-tab-preview + m240-table-fullscreen-links + wikilink + activatable-link-menu-dec11）`100 passed`（`c2-related-visual.log`）；全量单测 `pass 2696 / fail 0`（`c2-unit-all.log`）。

## 4. 验收场景与门禁

- [x] 4.1 真机验收场景 `scripts/acceptance/scenarios/12b-bracket-bare-url-dec12.md` + fixture `links-bracket.md`（合成内容，`example.invalid`）：
  方括号可见、裸 URL 带尾标、引用点标签里的 URL、`![url]` 不是图片、标准链接对照组、⌘⏎ 打开方括号里的 URL、源文件不变；`coverage.mjs --write` 重生成、`run.mjs --check` 静态校验通过（365 个）。
- [x] 4.2 真机跑场景 12b（含对修复前构建的一次反向必红）：2026-12-12 DSH 驱动实测——修复后（0cc01cea + 场景 oracle 修正 02ac36aa）`PASS 17.3s`、20/20 断言；修复前（863bc4f9）`FAIL 40.0s`、5/20 方括号渲染面断言判红（标准链接对照组与 ⌘⏎ 链路修复前同样绿，缺陷面是装饰）。两处 oracle 缺陷（回前台未落编辑器焦点、编辑器基线跨渲染态）只修前置与证据时刻、判据未放宽，原始读数见 `.local/acceptance/2026-12-12/12b-run-history/notes.md`。证据：`.local/acceptance/2026-12-12/`、`.local/acceptance/2026-12-12-prefix-863bc4f9/`（worktree 内，git 外）。
- [x] 4.3 `scripts/gate.sh quick`（非沙箱，代码 tip `9f1d7e21`，日志 `gate-quick.log`）：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0。
  首跑 `GATE RESULT: 14/15 PASS（SKIP 0）`、退出码 1：`tsc-unit` 报新单测 `stateOf` 的选区参数类型（`EditorSelection` 传给推断出的 `SelectionRange`），修类型后提交 `9f1d7e21` 复跑全绿（测试代码类型错误，不计产品 FAIL）。
- [x] 4.4 `scripts/gate.sh visual`（非沙箱，tip `023f63fa`，按 `/tmp/lumir-visual-gate.queue` 排在 fix-editor-image-click-dec12 之后，18:01 取得锁、18:42 释放，日志 `gate-visual.log`）：
  `GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0；其中 `visual-regression` PASS（2634 passed / 14 skipped，39.8m，含整页像素，零基线差异、零 `--update`）。之后的提交只改本文件。

## 5. 收尾

- [x] 5.1 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived），失败项按四类归因。

## 6. 评审 r1 返修（报告 `.local/reviews/fix-bracket-bare-url-link-dec12-r1.md`）

- [x] 6.1 P2-1：`links.ts` 的 `linkOfNode` 只在标准图片（`standardImageTarget` 非空）上截断，与 `literalLinkOfNode` 的 Image 分支同口径。单测补维度「标准链接标签内含无目标 `![S]`」
  （S 取全部 8 种内容 × 前后有 / 无正文 = 16 例，`![S]` 每个位置断言 `standardLinkAt` 目标是 `(` 之后那个、`literalLinkAt` 为 null；生成器自检全部入列；对照：标签里是标准图片时图片段不归外层链接）。
  反向必红：恢复「对一切 `Image` 截断」→ `pass 9 / fail 1`（`共 654 条违例`，`r1-reverse-red-unit-label-image.log`）；恢复后 `pass 10 / fail 0`（`r1-green-unit-label-image.log`）。
  只影响激活（`standardLinkAt` 的唯一调用方是 `link-follow.ts` 的 `linkTargetAt`），渲染输出不变。
- [x] 6.2 P3-1：「无 URL 的方括号文本」统一改名为「方括号文本」（与本 change ADDED requirement 的定义同名）：上一个 change 的 delta 款名（:24）、Scenario 标题（:41）、
  落点修正款里的「无 URL 的方括号文本」与「图片祖先」（后者改为「标准图片祖先」，与本 change 的图片同一判据一致）、wikilink 款的「无 URL `Link`」；`inline-render-state.ts` 文件头「有 URL 的链接」；
  `hidden-tail-caret.test.ts` / `literal-link.test.ts` 用例名、`emphasis-nested-inline-dec12.spec.ts` 注释与用例名。起草注记（非规格正文）保留历史名并注明改名。只改文字，无行为变化。
- [x] 6.3 P3-2：两处 Image 层 wikilink 排除（`links.ts` 的 `literalLinkOfNode` Image 分支、`inline-render-state.ts` 的 `imagePrunesSubtree` 后半句）**保留并在注释写明防御性冗余**，不删。
  理由：现行语法树里 `![[x]]` = `Image > LinkMark, Link"[x]", LinkMark`，嵌入里的一切先被内层 `Link` 的 wikilink 区间判据截住，这两处不可达、不改变任何输出；删掉后「嵌入归 wikilink 层」
  就依赖一个没有断言的语法形状，parser 升级改形状时嵌入里的 URL 会静默叠一层字面链接。保留的代价是每个无目标图片一次带缓存的 span 查询。为不让它冒充已验判据，
  新增单测「`![[…]]` 嵌入的语法形状」钉住这个假设（4 种嵌入写法各有恰一个覆盖 `[…]` 的内层 `Link`）；tasks 不把这两处算作已验判据面。
  反向必红：喂入标准图片 `![图](assets/a.png)`（无内层 Link）→ 判红 `pass 10 / fail 1`（`r1-reverse-red-unit-embed-shape.log`）；恢复 → `pass 11 / fail 0`。只改注释与测试，无行为变化。
- [x] 6.4 P3-3：视觉渲染属性测试的后缀维度补转义 `\(note.md)`（合同声明的输入分布），用例 840 → 1008（链接维度 756 + 图片维度 252）。
  首跑绿 `6 passed`（`r1-green-visual.log`）：转义的反斜杠在渲染态可见、按正文，与模型一致。反向必红：`inlineTargetOf` 恢复旧判据（URL 子节点 + ≥2 LinkMark）→
  `共 864 / 1008 个用例违反不变量`（恰为除角括号外的全部链接 + 图片用例，含新增的转义后缀用例；快照激活那条同红，`r1-reverse-red-visual-old-predicate.log`）。
  测试操作登记（不计产品 FAIL）：第一次变异写法让后续代码不可达，tsc 报错、构建失败（退出码 2），改写变异后重跑。
- [x] 6.5 r1 返修复跑（代码 tip `aa06ef53`）：全量单测 `pass 2698 / fail 0`（`r1-unit-all.log`）；结构模式视觉（本 spec + emphasis-nested-inline-dec12 + render-link + activatable-link-menu-dec11 +
  m240-table-fullscreen-links + wikilink + m633-image-quote，chromium，`LUMIR_VISUAL_STRUCTURAL=1`）`88 passed`（`r1-related-visual.log`）；`validate --all --strict` `Totals: 37 passed, 0 failed (37 items)`；
  `bash scripts/docs-check.sh` `docs-check: PASS`，退出码 0；`scripts/gate.sh quick` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（`r1-gate-quick.log`）。
  整档 visual 不重跑：r1 的 `src/` 改动只有 `linkOfNode`（唯一调用方是激活路径 `linkTargetAt`，装饰层不调用）与两处注释，渲染输出不变；其余是测试与文档。上一轮整档 visual 读数见 4.4。
