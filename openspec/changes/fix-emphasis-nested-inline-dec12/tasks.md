# Tasks: fix-emphasis-nested-inline-dec12

证据目录（git 外，worktree 内）：`.local/missions/fix-emphasis-nested-inline-dec12/`——worktree 清理前须由编排方复制到主仓 `.local/missions/` 下（REVIEW.md「证据只在终端跑过」条）。

## 1. 合同

- [x] 1.1 定位合同条款：living spec 无「强调 × 行内构造」组合条款；以 ADDED 落「强调系祖先内的行内构造渲染不变量」（`specs/editor-live-preview/spec.md`），输入分布写成「强调链（任意组合 / 深度）× 内层构造 × 块上下文」，不引用案例；MODIFIED / ADDED 取舍理由见 proposal「Impact」。
- [x] 1.2 根因复核：`collectSyntaxDecorations` 强调分支渲染态 `return false` 剪掉子树（lezer 实测 `**[x](u)**` = `StrongEmphasis > EmphasisMark, Link, EmphasisMark`，`***x***` = `Emphasis > StrongEmphasis`）；显露态两处 `return false` 有意保留。

## 2. 实现

- [x] 2.1 `src/preview/livePreview.ts`：强调分支渲染态改为 `return`（继续进入子树），显露态两处不动；就地注释写明缘由与口径。
- [x] 2.2 内层强调的定界符隐藏：`emphasisEnvelope` 只取直接子节点的 `*Mark`，内外层各隐藏各自的定界符（属性测试的「内层粗体 / 内层斜体」与深度 2–3 链覆盖）。
- [x] 2.3 表格 cell 路径：开头的行内白名单对子节点照常生效（cell 内图片保持原文、链接 / URL / 行内代码照常渲染），属性测试以「同一 cell 内不在强调里」为对照覆盖。
- [x] 2.4 链接激活：`standardLinkAt` / `literalLinkAt` 沿父链找节点，与强调祖先无关；chromium 场景验 ⌘-点击（含两层嵌套）与 ⌘⏎（强调里的裸 URL）。
- [x] 2.5 语法包裹外扩：嵌套形态由内向外逐轮扩（先链接、再外层强调；强调里还有别的文字时只扩到链接），补单测。
- [x] 2.6 指针落点修正：`src/preview/hidden-tail-caret.ts` 在链接尾修正之后再按强调链外推一轮（M539「嵌套取最外层」对新可达形态的照章适用），补单测。
- [x] 2.7 wikilink 核对：`**[[x]]**` 由独立词法扫描装饰，修前修后不受强调分支影响；进入子树后 `Link` 分支对无 `URL` 的 `[x]` 原样返回。属性测试含 wikilink 一类。

## 3. 测试与反向必红

- [x] 3.1 属性测试 `tests/visual/scenes/emphasis-nested-inline-dec12.spec.ts`（结构断言，无像素基线）：生成器扫 外层强调种类 {粗体, 斜体, 删除线} × 深度 {1, 2, 3} × 内层节点 {外链, 内链, 裸 URL, 角括号自动链接, 行内代码, 图片, 内层粗体, 内层斜体, wikilink} × 块 {段落, 列表项, 引用, 标题, 表格 cell}；深度 ≤ 2 全组合 × 五类块，深度 3 全组合在段落，共 693 个用例（评审 r1 后块维度加 callout 内容行，现为 792，见 5.4）。判据是逐字符渲染模型：去掉强调类后裸行与包裹行逐项相等，且包裹行每个非空白字符的强调类 = 裸行同位 ∪ 外层链。放在视觉结构层而不是单测层：`livePreview.ts` 需要真 `EditorView`，单测层无法运行时 import（`tests/unit/doc-title-placement.test.ts` 的既有说明）。
- [x] 3.2 生成器自检：Node 侧用同一份 lezer 语法核对每个用例 N 的强调祖先链 = 生成的链（裸行为空）。
- [x] 3.3 显露口径用例（光标进外层强调 → 整段显露含内层链接源码）与激活用例（⌘-点击 / ⌘⏎）。
- [x] 3.4 反向必红（每条两次读数，日志在证据目录）：
  - 不变量用例：强调分支恢复 `return false` → `共 675 / 693 个用例违反不变量` 判红（`reverse-red-visual.log`，同轮显露用例因前提「链接已渲染」失败亦红）；恢复修复 → 4 passed（`green-visual.log`）。
  - 强调类叠加判据：只在段落直属强调上推 mark（变异）→ `共 560 / 693` 判红，首条违例「第 2 个字符「内」强调类 cm-lp-strong ≠ cm-lp-em,cm-lp-strong」（`reverse-red-emphasis-class.log`）；恢复 → 绿。
  - 生成器自检：把 `__` 换写法去掉（同字符相邻）→ 自检判红「em>em>strong … 包裹行链 Emphasis>StrongEmphasis>Emphasis ≠ …」（`reverse-red-generator.log`）；恢复 → 绿。
  - 显露口径：显露态改为继续进入子树 → 判红「Received string: "**甲 显示文本↗︎ 乙**"」（`reverse-red-reveal.log`）；恢复 → 绿。
  - 激活：恢复 `return false` → `.cm-lp-link` 期望 3 实得 0 判红（`reverse-red-activate.log`）；恢复 → 绿。
  - 落点单测：去掉链接尾后的外推 → `pass 15 / fail 1`（`reverse-red-caret-unit.log`）；恢复 → `pass 16 / fail 0`（`green-caret-unit.log`）。
  - 外扩单测：去掉 `Link` 的 envelope → 新用例判红（`pass 18 / fail 3`，`reverse-red-envelope-unit.log`）；恢复 → `pass 21 / fail 0`（`green-envelope-unit.log`）。

## 4. 验收场景与门禁

- [x] 4.1 真机验收场景 `scripts/acceptance/scenarios/12e-emphasis-link-dec12.md` + fixture `links-emphasis.md`（合成内容，`example.invalid`）：加粗里的链接渲染为链接、两层强调里的链接与内层强调渲染、⌘-点击与 ⌘⏎ 各落一条外链打开事件、源文件不变；`coverage.mjs` 重生成、`run.mjs --check` 静态校验通过。
- [x] 4.2 真机跑场景 12e（含对修复前构建的一次反向必红）：2026-12-12 DSH 驱动实测——修复后（863bc4f9）`PASS 49.3s`、20/20 断言；修复前（master 1944e4f8）`FAIL 63.1s`、6/20 渲染态断言判红（激活路径修复前同样可用，缺陷面是装饰）；⌘-点击沿用 899 标定首跑命中。证据：`.local/acceptance/2026-12-12/12e-emphasis-link-dec12/`、`.local/acceptance/2026-12-12-prefix-1944e4f8/12e-emphasis-link-dec12/`（worktree 内，git 外）。
- [x] 4.3 `scripts/gate.sh quick`（本会话沙箱内，日志 `gate-quick.log`）：`GATE RESULT: 13/15 PASS（SKIP 0）`，退出码 1。两条 FAIL 归类为**环境 INVALID**（不计产品 FAIL）：`cargo-test` 10 条失败全是沙箱拒绝（`ps: Operation not permitted`、进程组信号、setgid、废纸篓），`perf-fixture-tests` 3 条 memory.mjs 用例同样依赖 `ps` 进程表；本 change 不触及 `src-tauri/` 与 `scripts/perf/`。须由编排方在非沙箱环境复跑 quick 取全绿读数。其余 13 条（含 unit-tests、tsc-visual、docs-check、openspec-validate、acceptance-suite）PASS。
- [x] 4.4 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`：`Totals: 36 passed, 0 failed (36 items)`，退出码 0；`bash scripts/docs-check.sh`：`docs-check: PASS（…）`，退出码 0。
- [x] 4.5 `scripts/gate.sh visual`（按 `/tmp/lumir-visual-gate.queue` 排队，11:23 取得锁，日志 `gate-visual.log`）：`GATE RESULT: 15/17 PASS（SKIP 0）`，退出码 1；`visual-regression` PASS（2625 passed / 14 skipped，37.2m，含整页像素，零基线差异、零 `--update`），两条 FAIL 与 4.3 相同（cargo-test / perf-fixture-tests，环境 INVALID）。偏差如实登记：沙箱不许写 `~/Library/Caches/ms-playwright`，`run.sh` 的 `playwright install chromium` 会 EPERM，因此以 `LUMIR_VISUAL_SKIP_BUILD=1` 跑、事先手动 `pnpm build`（浏览器构建本机已在）。

## 5. 评审 r1 返修（报告 `.local/reviews/fix-emphasis-nested-inline-dec12-r1.md`）

- [x] 5.1 P2-1：新增 `src/preview/inline-render-state.ts`——「强调自身显露（含端点相接 M168 / callout 内容行被触及 M119）」「强调处于渲染态（自身与全部强调祖先都未显露）」「链接处于渲染态（自身未被严格触及且强调祖先都处于渲染态）」三个判据的唯一出处；`livePreview.ts` 的强调 / 行内代码 / 链接分支与 `hidden-tail-caret.ts` 的强调 / 链接分支都改调它（落点修正对显露的强调同样剪枝）。补显露态负向单测：评审给的两个形态（快照在外层收尾 `**` 之后、快照在强调内容 `a` 里），各配渲染态正向对照；另补「外层显露 ⇒ 内层强调一并显露」一条。
- [x] 5.2 P3-3：同一判据收掉 callout 内容行的落点修正（同行被触及时 `**` 与链接源码可见 ⇒ 不修正；快照在另一行时照常修正），补单测。产品语义核对：这是把落点修正对齐到 living spec 既有的「判定口径与装饰层逐字同源」「显露态一律不动」，不新增口径；装饰层渲染输出不变（7 个相关视觉 spec 像素全量 55 passed，见 5.5）。
- [x] 5.3 P2-2 + P3-1：条款修订（不改实现）——N 改为封闭列表（行内公式明示不在内）；显露判据补 callout 内容行行级口径（M119）与「祖先显露 ⇒ 子树显露」；wikilink 与行内公式从「整段显露、无混合态」子句显式排除并写明原因（独立词法层、按自身严格重叠显露，改成随外层显露须另裁）；落点修正子句写明「与装饰层同一判据、显露态不修正」，并补对应场景。proposal 的 What Changes / Non-goals / 核对面同步改准。
- [x] 5.4 显露子句的 N 维度矩阵：属性测试块维度加「callout 内容行」（渲染态 792 用例）；新增「显露矩阵」用例（标准链接 / 内链 / 裸 URL / 角括号 / 行内代码 / 图片 / 内层粗体 / 内层斜体 × 深度 ≤ 2 的链 × 六类块 = 528 用例，光标交替放在最外层强调起点（端点相接）与内容里，callout 内容行放在同行强调之外），断言整段源码可见且不残留链接 / 尾标 / 行内代码 / 图片 / 强调样式。P3-2：spec 文件头的合同指针改为指向新增 requirement 名。
- [x] 5.5 反向必红与复跑读数（证据目录同上，文件名 `r2-*`）：
  - 落点·链接判据：链接分支退回只判 `touchesSource` → `pass 17 / fail 2`（显露态链接用例、callout 用例判红，`r2-reverse-red-caret-link-predicate.log`）。
  - 落点·强调判据：强调分支退回只判自身 `rangeRevealsSource`、不剪枝 → `pass 17 / fail 2`（内层强调剪枝用例、callout 用例判红，`r2-reverse-red-caret-emphasis-predicate.log`）。恢复后 `pass 19 / fail 0`（`r2-green-caret-unit.log`）。
  - 显露矩阵·下钻：显露态改为继续进入子树 → `共 242 / 528 个显露用例违反「整段显露」`（裸 URL / 角括号 / 行内代码 / 图片 / 内层强调残留渲染；链接因共享判据仍显露，`r2-reverse-red-reveal-matrix-subtree.log`）。
  - 显露矩阵·callout 行级：判据去掉 callout 内容行口径 → `共 88 / 528`（恰为全部 callout 用例，`r2-reverse-red-reveal-matrix-callout.log`）。
  - 恢复后：该 spec 5 passed（`r2-green-visual.log`）；相关 9 个视觉 spec 结构模式 67 passed（`r2-related-visual.log`）；7 个视觉 spec 像素全量模式 55 passed（`r2-related-pixel.log`，render-link / callout / m119-callout-source / m168-emphasis-caret-source / m259-bold-click-selection / m687-semantic-selection / m110-interaction）；全量单测 `pass 2680 / fail 0`（`r2-unit-all.log`）。
  - 门禁：`scripts/gate.sh quick` → `GATE RESULT: 13/15 PASS（SKIP 0）`，退出码 1（`r2-gate-quick.log`；FAIL 仍是 cargo-test 同一组 10 条与 perf-fixture-tests，沙箱拒绝 `ps`，环境 INVALID）；`validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`，退出码 0；`bash scripts/docs-check.sh` → `docs-check: PASS`，退出码 0。visual 整档本轮未重跑：装饰层改动只是把显露判断换成共享判据，渲染输出不变（下钻剪枝与祖先检查等价），由上面 7 个相关 spec 的像素全量读数佐证。

## 6. 评审 r1-delta 返修（报告 `.local/reviews/fix-emphasis-nested-inline-dec12-r1-delta.md`）

- [x] 6.1 P2-1：`inline-render-state.ts` 的判据写全装饰层的剪枝面——块上下文（frontmatter 块内 / 降级表格内，`prunedByBlockContext`，装饰层第一句也改调它）、强调祖先显露、有目标的链接祖先被触及（含 blocked）、图片祖先、wikilink 词法区间；无 URL 的方括号文本与未被触及的 blocked 链接不剪。三处剪枝点逐一用纯函数探针构造反例核对（`probe-prune-points.ts`，修前 frontmatter 显露 17→19、降级表格 22→24、链接被触及 9→11、blocked 被触及 9→11 都把光标推过可见的 `**`；图片 alt 指针不可达，为与装饰层剪枝面一致仍纳入），结论写进 proposal What Changes 第 4 条。补单测：链接被触及、无 URL 方括号 / wikilink、frontmatter 显露 + 降级表格、blocked 被触及 / 未触及，各配渲染态正向对照。
- [x] 6.2 P3-1（并入）：`livePreview.ts` 链接分支对无 URL 的 `Link` 改为继续下钻（wikilink 区间照旧不进入，与 `collectWikilinks` 同一份 `findWikilinkSpans`）；`links.ts` 的 `literalLinkOfNode` 只排除标准链接祖先（方括号里的角括号自动链接照常装饰、可 ⌘⏎）。条款补「无 URL 的方括号文本」款与场景；属性测试加方括号维度（5 类内层 × 0 / 1 / 2 层强调 × 6 类块 = 90 用例，含生成器自检）与「wikilink 内层不重复装饰」用例。发现并登记一个不改的既有形态：`[甲 https://… 乙]` 的裸 URL 被 lezer 挂成 `Link` 的 `URL` 子节点，整段按标准链接渲染（proposal Non-goals）。
- [x] 6.3 反向必红（文件名 `r3-*`）：
  - 落点·链接祖先：去掉「有目标链接被触及即剪」→ `pass 21 / fail 2`（链接被触及、blocked 被触及两条判红）。
  - 落点·wikilink 区间：判据恒假 → `pass 22 / fail 1`。
  - 落点·无 URL 一律剪：→ `pass 22 / fail 1`（方括号按普通文本那条判红）。
  - 落点·块上下文：剪枝恒假 → `pass 22 / fail 1`（frontmatter + 降级表格那条判红）。恢复后 `pass 23 / fail 0`（`r3-green-caret-unit.log`）。
  - 字面 URL 单测：恢复「排除一切 `Link` 祖先」→ `pass 18 / fail 1`；恢复后 `pass 19 / fail 0`。
  - 视觉·方括号维度：链接分支恢复 `if (!parts) return false` → `共 89 / 90 个方括号用例违反不变量`（唯一不红的是 cell 内无强调的图片——cell 白名单本就不渲染图片，对照组成立）。
  - 视觉·wikilink 不重复装饰：wikilink 区间判据恒假 → 判红（显露态收到 `前 [[甲 粗 乙]] 后`，wikilink 里的 `**` 被隐藏）。
  - 恢复后：该 spec 7 passed（`r3-green-visual.log`）；含 render-link / wikilink×3 / activatable-link-menu / callout / m119 / m168×2 / m259 / m687 / m110 的 13 个 spec 结构模式 165 passed（`r3-related-visual.log`）；全量单测 `pass 2685 / fail 0`（`r3-unit-all.log`）。
  - 门禁（最终改动面）：`scripts/gate.sh quick` → `GATE RESULT: 13/15 PASS（SKIP 0）`，退出码 1（`r3-gate-quick.log`）；`scripts/gate.sh visual`（按队列 12:49 取得锁）→ `GATE RESULT: 15/17 PASS（SKIP 0）`，退出码 1（`r3-gate-visual.log`），其中 `visual-regression` PASS（2628 passed / 14 skipped，37.3m，含整页像素，零基线差异）。两档的 FAIL 都只有 cargo-test（同一组 10 条）与 perf-fixture-tests，沙箱拒绝 `ps`，环境 INVALID；`validate --all --strict` `Totals: 36 passed, 0 failed (36 items)` 与 `docs-check: PASS`，退出码均 0。
  - 测试 oracle 修正一次（不计产品 FAIL）：方括号维度首跑在列表项上读到尚未换成 marker widget 的 `- `（异步装饰），补与渲染态属性测试同款的三轮重读。

## 7. 评审 r1-delta2 nit（报告 `.local/reviews/fix-emphasis-nested-inline-dec12-r1-delta2.md`，clean-with-nits）

- [x] 7.1 P3-1：三处过期注释改准——`src/link-follow.ts`（字面 URL 只排除标准链接 / 图片祖先）、`src/preview/livePreview.ts` URL 分支注释（同上）、`src/preview/hidden-tail-caret.ts` 文件头改为指向 `inline-render-state.ts` 模块头的完整剪枝清单。
- [x] 7.2 P3-2：方括号维度加「方括号外 0 / 1 层强调」（用例 90 → 180；方括号字符的强调类须恰为外层那一层）。反向必红：仅在「无 URL `Link` 的父节点是强调」时剪枝（变异）→ `共 89 / 180 个方括号用例违反不变量`，恰为全部外层强调用例减去 cell 内图片那一例（`r4-reverse-red-bracket-outer.log`）；恢复后该 spec 7 passed（`r4-green-visual.log`）。另记一次判据修正（不计产品 FAIL）：首跑把方括号字符带外层强调类判成「不是原文」，改为「无链接类、强调类恰为外层」。说明：恢复强调分支 `return false` 的变异对本维度不敏感（裸行与方括号行同受影响），该缺陷由渲染态属性测试守。
- [x] 7.3 P3-3：delta 的方括号款补引用点澄清句（living 的「引用点保持原文」指引用点本身不作为链接装饰与激活，引用点内的行内构造按本款渲染与激活）；proposal What Changes 第 4 条补「cell 内图片 alt 里的强调改为整段保持原文」这一顺带修正。
- [x] 7.4 P3-4：`withinWikilinkSpan` 按 `Text` + 行起点缓存 `findWikilinkSpans` 结果（WeakMap，结果只取决于行文本，不改语义）。perf 夹具单测 `node --test scripts/perf/*.test.mjs`（gate 同款五个文件）→ `pass 53 / fail 3`，3 条 FAIL 是 memory.mjs 依赖 `ps`、被沙箱拒绝（环境 INVALID，与 quick 的 perf-fixture-tests 同源，`r4-perf-fixture.log`）。
- [x] 7.5 P3-5：Non-goal 措辞改为「既有缺陷，另行立项」，写明 `standardLinkParts` 的判据缺口与修法线索，由编排方作为 finding 向 Alex 提议立项。
- [x] 7.6 复跑：全量单测 `pass 2685 / fail 0`（`r4-unit-all.log`）；本 spec + render-link + wikilink×4 + activatable-link-menu 结构模式 164 passed（`r4-related-visual.log`）；`validate --all --strict` `Totals: 36 passed, 0 failed (36 items)` 退出码 0；`bash scripts/docs-check.sh` `docs-check: PASS` 退出码 0。整档 visual 未重跑：本轮的 `src/` 改动只有注释与一个不改结果的缓存，渲染输出不变。

## 8. 收尾

- [ ] 8.1 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived），失败项按四类归因。
