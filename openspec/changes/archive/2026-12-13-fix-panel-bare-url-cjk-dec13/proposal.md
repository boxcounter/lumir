# Proposal: harness 面板里裸 URL 后紧跟的中文不进入链接（与编辑器同一判据）

- Change ID: `fix-panel-bare-url-cjk-dec13`
- 日期: 2026-12-13
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 前置：已归档 change `fix-bare-url-cjk-boundary-nov21`（编辑器侧同一边界）与 `fix-harness-bracket-link-dec12`（面板的方括号文本，刚改过同一个渲染函数）。本 change 只依赖它们已并入 master 的结果，不依赖任何活跃 change。

## 节点 1：提案评审

Alex 2026-12-13 裁决：确定 bug，安排处理；节点 1 视为已通过（编排方转述）。

## Why

harness 面板渲染裸 URL 时（`src/harness-panel.ts` 的 `appendLiteralUrl`）直接取 GFM `URL` 节点整段原文作锚的文本与 `href`。GFM 的路径段是 `[^\s<]*`，紧跟的中文与全角字符被吞进节点：
`见 https://example.invalid/abc中文说明` 渲染成 `<a href="…/abc中文说明">…/abc中文说明</a>`，点开的是带中文的整串。编辑器侧 2026-11-21 已用 `src/preview/links.ts` 修过同一边界，面板没有复用，是同一语义的第二份真源（REVIEW.md「同一语义两处真源」条）。

## 根因复核

- **现象复现（修复前面板，`example.invalid` 合成输入，探针在证据目录）**：`见 https://example.invalid/abc中文说明`、`…abc中文，后续 end`、粗体 / 斜体 / 删除线内、表格 cell、方括号文本 `[甲 …abc中文 乙]`、`www.example.invalid/abc中文`、`https://example.invalid/%E4%B8%AD中文`、`…/café中` 的锚文本与 `href` 全部含紧随字符。
- **机制**：与编辑器同源——lezer GFM `Autolink` 的路径段 `[^\s<]*` 吞入 CJK / 全角；没有路径段的形态（仅主机、邮箱）节点止于域名，其后的 `https://…` 是另一个独立的 `URL` 节点。面板的 `URL` 分支与 `renderBracketText` 都经 `appendLiteralUrl`，所以一处修。
- **面板里其它链接化逻辑的核对**：`createLinkEl`（唯一出锚点）恰有三个调用点——`appendLiteralUrl`（裸 URL，本缺陷）、`Autolink` 分支（角括号，定界符明确，不应收窄）、`Link` 标准链接分支（目标取 `(` 之后，不应收窄）。
  **路径候选**（`src/harness-path-link.ts` 的 `findPathCandidates`）**没有同类吞字问题**：它只扫面板已落地的**正文文本段**，不碰 `URL` 节点；`PATH_CHAR` 故意含 CJK（文件名可含中文），但可点范围只取「命中文件索引 / 目录模型」的那一段，且先从两端剥掉 CJK 与句末点号再试——中文连接两条路径时不拆，是该模块头注释已登记的已知边界，与「URL 吞字」不同类（判据是索引存在性，不是词法）。结论：不改路径候选。本 change 与它的唯一交点是：裸 URL 收窄后的**尾部**按正文落地，会像任何正文一样被路径候选扫描（见 What Changes 第 3 条）。
- **GFM 尾随标点规则核对**：GFM spec 扩展自动链接一节规定 URL 末尾的 `? ! . , : * _ ~` 不属于链接、不配对的 `)` 不属于链接、形如实体引用的 `&…;` 不属于链接。`@lezer/markdown` 1.8.1 的 `autolinkURLEnd`（`node_modules/@lezer/markdown/dist/index.js`）在 `urlRE` 匹配之后循环做这一步，**只对匹配到的整段节点的末尾**；节点被 CJK 延长后它看不见中间的标点。因此补做是**对收窄后前缀**重复同一个循环，不与 lezer 重复（未收窄时不补做）；两者一致由单测「与 GFM 自身尾随标点规则对拍」守住（lezer 升级后规则漂移，那条先红）。
- **复用判断**：边界判据 `CJK_BOUNDARY` 与 `bareUrlTarget` 原是 `links.ts` 的模块私有函数，「显式（`Autolink` / `LinkReference`）不裁、其余裁」的判别写在 `literalLinkOfNode` 里。把这两步抽成导出的 `urlNodeTarget(url, raw)`（只依赖 lezer 节点的父名，不碰 `EditorState` / 视图 / 装饰；`literalLinkOfNode` 改为经它取目标，抽取本身是等价重构、编辑器行为逐字不变；之后加的「收窄后补剔尾随标点」才是编辑器侧的行为变化，见 What Changes 第 4 条），面板直接 import。`harness-panel.ts` 本就依赖 `./preview/links`（`inlineTargetOf`，上一个 change 引入），不增加新的依赖方向。

## What Changes

1. **面板裸 URL 的文本边界**（`harness` ADDED，新 requirement「harness 面板里裸 URL 的文本边界」）：输入分布 = URL 形态 × 紧随字符类别（CJK / 全角 / 非 CJK Unicode / ASCII 标点 / 百分号编码）× 所在块（段落、列表项、引用、标题、表格 cell）× 外层强调 × 方括号文本。锚（文本与 `href`）止于首个 CJK / 全角字符之前，与编辑器同一判据。
2. **收窄只作用于裸 URL**（同一 requirement 的一款）：角括号自动链接、标准链接目标与显示文本、标准图片原文、代码里的 URL 不变；非 CJK Unicode 与百分号编码留在锚里。
3. **尾部按正文落地**（同一 requirement 的一款）：节点里边界之后的字符紧接在锚后渲染为正文（原文可见、不另成锚、路径候选与正文同口径）。
4. **收窄处的尾随标点按 GFM 规则剔除**（编排方 2026-12-13 代裁并入，理由：Alex「确定 bug 直接修」、同一函数；评审 r1 把「紧贴 CJK 之前的 ASCII 标点」列为两侧共有的边缘缺陷）：lezer 只在 `URL` 节点**末尾**修剪 `? ! . , : * _ ~`、不配对的 `)`、实体引用 `&…;`；节点被 CJK 延长后紧贴 CJK 之前的标点不在末尾，修复前后版本的锚都含它（`https://example.invalid/abc.中文` 的锚是 `…/abc.`）。`urlNodeTarget` 在**真的发生收窄时**对收窄后的前缀补做同一步（规则按 `@lezer/markdown` 1.8.1 的 `autolinkURLEnd` 逐条复刻，核对结论见「根因复核」），编辑器与面板同时生效。配对括号与 `- = / # %41` 等不剔除。`harness` 的 ADDED 与 `editor-live-preview`「标准 Markdown 链接的形态分类与 live preview 渲染」的「裸 URL 的文本边界」段（MODIFIED）同步写入，各加一条 Scenario。
5. **MODIFIED「对话面板」**（评审 r1 P3-1，选「整块改准」而非在 ADDED 里写「细化」：后者会让 living spec 里新旧并存）：裸 URL「以 URL 原文为上屏文本」「菜单首行为该 URL 原文」「把 URL 原文交给外链打开命令」改为指向新 requirement 的取值边界；其余正文逐字复制。
6. **MODIFIED「harness 面板里的方括号文本不构成链接」**：只改两处措辞——原文「裸 URL 的文本边界……均照旧」在本 change 之后不再成立，改为指向新 requirement；「该 URL 原文」改为「该 URL」。其余正文逐字复制。
7. **「与编辑器同判据」写窄**（评审 r1 P3-2）：对编辑器入选为字面链接的裸 URL（带白名单 scheme），面板锚等于编辑器目标；`www.` / 邮箱字面量、`[[https://…]]` 内、标准链接显示文本内三种编辑器不入选的位置是有意例外，边界仍取自同一个 `urlNodeTarget`。
8. **实现**：`src/preview/links.ts` 导出 `urlNodeTarget` 并补 `trimTrailingPunctuation`；`src/harness-panel.ts` 的 `appendLiteralUrl` 经它取目标并把尾部交给 `appendText`。不改 `src/style.css`、不改视觉场景与基线。

## Non-goals

- 编辑器侧只改「裸 URL 收窄后的尾随标点」这一件事（What Changes 第 4 条，lead 代裁并入）：抽出 `urlNodeTarget` 本身是等价重构（评审 r1 对拍 1287 份文档逐字节相同），除尾随标点外，`literalLinkOfNode` 的输入输出不变。
- 不改字面 URL 的其它口径：面板里 `www.` / 邮箱字面量上屏为锚、`href` 白名单交后端判定，均不动。
- 不对**未被收窄**的节点另做修剪：节点末尾的尾随标点 lezer 已经剔除过，补剔只在收窄时发生。
- 不引入「悬空查询也删掉」一类 GFM 没有的规则：`https://x/p?q=中文` 的目标是 `https://x/p?q=`（`=` 不在剔除集合里；`https://x/p?中文` 的 `?` 在集合里，目标是 `https://x/p`）。
- 不动路径候选的规则、链接菜单与手势表、锚样式（零新 class、零新色值）、块全屏与表格矩形性。
- 不处理 `_https://…_` 这类下划线紧贴 URL 起点时 GFM 不产 `URL` 节点的现象：与 CJK 无关，修复前后一致，编辑器侧同样。

## 代裁事项（已裁）与说明

1. **已裁**（lead 2026-12-13 代裁，依据 Alex「确定 bug 直接修」口径，并已当面知会 Alex）：紧贴 CJK 之前的 ASCII 标点。本稿初版选「与编辑器逐字一致、留在锚里」并列为待裁；评审 r1 指出这是两侧共有的边缘缺陷，改为**并入本 change**，在 `urlNodeTarget` 单点两侧同修（What Changes 第 4 条）。编辑器行为变化（`https://x/abc.中文` 的装饰区间、`title` 与 ⌘⏎ 打开目标不再含 `.`）保留在 Impact 的行为变化清单里。
2. 没有路径段的形态（仅主机、邮箱）之后的「中文 + `https://…`」里，第二个 `https://…` 是语法树里独立的 `URL` 节点，照常成锚（带路径形态则整段并入同一节点、作为正文）。这是 lezer 的节点划分决定的，不是本 change 的取舍，已写进 spec scenario。

## Impact

- 影响的 specs：`harness`（ADDED「harness 面板里裸 URL 的文本边界」；MODIFIED「对话面板」与「harness 面板里的方括号文本不构成链接」的措辞）；`editor-live-preview`（MODIFIED「标准 Markdown 链接的形态分类与 live preview 渲染」的「裸 URL 的文本边界」段 + 1 条 Scenario）。
- 影响的代码：`src/preview/links.ts`（抽出并导出 `urlNodeTarget`，`literalLinkOfNode` 改经它取目标；新增收窄处的尾随标点剔除）、`src/harness-panel.ts`（`appendLiteralUrl`）。
- 影响的测试：新增 `tests/unit/harness-bare-url-cjk.test.ts`（URL 形态 × 紧随字符 × 强调 × 块 × 方括号写法的属性测试，另含尾随标点维度、与 lezer 自身规则的对拍、绝对判据、生成器自检、编辑器同判据对照与单一真源守卫）；`tests/unit/literal-link.test.ts` 新增编辑器侧尾随标点用例；新增真机场景 `scripts/acceptance/scenarios/152c-harness-bare-url-cjk-dec13.md` 与 mock fixture `harness-mock-bare-url-cjk.json`（合成内容，`example.invalid`）。
  回扫既有面板链接相关期望：`tests/unit/harness-transcript-render.test.ts`、`tests/unit/harness-bracket-link.test.ts`、场景 152 / 152b / 152t、`m460-harness-transcript-link-and-time` 等视觉 spec——它们的面板输入里没有「裸 URL 紧跟 CJK / 全角」，期望不变（见 tasks 2.3）。
- 产品可见变化：面板里裸 URL 后紧跟的中文 / 全角字符不再是链接的一部分，点开的是不含中文的 URL；紧贴中文之前的尾随标点（`abc.中文` 的 `.`、`abc)中文` 的 `)`）同样不在链接里——**编辑器侧同步**（装饰区间、`title`、⌘⏎ 打开目标）。
- 关联约束：ADR 0003 §3（不改写文档）；REVIEW.md「同一语义两处真源」；`docs/process/rendering-defect-contract-first.md`（合同先行：不变量写进 spec、属性测试 + 反向必红）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `8fdc5c58`；分支 `fix-panel-bare-url-cjk-dec13`） | 代码 tip `f193eca4`（实现 `dd3fc3dc`、尾随标点补剔与 spec 返修 `f193eca4`）；其后只改文档，文档 tip `ffb0e461`；合并 origin/master `3145fe7d` / `5f95d197`（冲突仅 `COVERAGE.md` 重生成） |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | quick：`GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（代码 tip `f193eca4`，`.local/missions/fix-panel-bare-url-cjk-dec13/gate-quick-r2.log`；首轮 `dd3fc3dc` 同读数 `gate-quick.log`；合并 tip `3145fe7d` 同读数，`gate-quick-merge-3145fe7d.log`，EXIT=0）。合并后整档 visual（合并 tip `3145fe7d`，按队列，`gate-visual-merge-3145fe7d.log`）：`GATE RESULT: 17/17 PASS（SKIP 0）`，退出码 0，`GATE PASS visual-regression 3208s`，零基线差异、零 `--update`。代码 tip 上的两次整档见下。visual：第一次 `GATE RESULT: 16/17 PASS（SKIP 0）` 退出码 1（唯一红 `wikilink-suggestion.spec.ts:865` 负载 flake，环境类、不计产品 FAIL，归因见 tasks 3.3；`gate-visual-run1.log`）→ 第二次整档 `GATE RESULT: 17/17 PASS（SKIP 0）` 退出码 0（`3020 passed / 16 skipped`，`gate-visual-run2.log`）。单测：面板 `harness-bare-url-cjk` 14 条、编辑器 `literal-link` 20 条，反向必红读数见 tasks 2.5 |
| native PASS | 是 | 场景 `152c-harness-bare-url-cjk-dec13`：修复后 run4 `PASS`（20 条 PASS = 前置 2 + settle 17 + 截图 1）；修复前（面板与 `links.ts` 还原为 `e50ae3a8`）run3 `FAIL`，settle 12 条断言里 8 条判红；只收窄 CJK 不补剔尾随标点的变异 run5 `FAIL`，新增 3 条判红。证据 `.local/missions/fix-panel-bare-url-cjk-dec13/native/`（各 run 的 `status.txt`、`steps.md`、`ax/`、`shots/`）；首跑 run1 的 1 条 FAIL 是测试 oracle 缺陷（裸 URL 锚无 `help`），不计产品 FAIL |
| 独立评审 | 是：r1 clean-with-nits（绑 `21845b78`，条件 visual PASS 已满足）→ r1-delta needs-changes（绑 `27ceb72e`，findings 均为文档）→ r1-delta2 clean-with-nits（绑 `ffb0e461`） | `.local/reviews/fix-panel-bare-url-cjk-dec13-r1.md`、`…-r1-delta.md`、`…-r1-delta2.md`；r1-delta 评审的是 `f193eca4` 的代码改动（尾随标点剔除），结论 needs-changes 只因 findings 全在文档；`ffb0e461` 之后分支只多 merge origin/master 提交 |
| archived | 是（归档提交 `ff9da29f`；`--archived` PASS） | `--archived` PASS（3 条 MODIFIED / 77 段 / 0 丢段，1 条 ADDED 已并入），读数见「归档后」 |

未发生项写「否」/「不适用」+ 原因；失败项按四类归因，不混算（本 change：首跑真机 1 条 = 测试 oracle 缺陷；visual 第一次 1 条 = 环境负载 flake；均非产品缺陷）。

### 五要件（归档前）

1. **方案已批准**：节点 1 = Alex 2026-12-13「确定 bug，安排处理」（编排方转述）。实现期新增的**一项编辑器行为变化**——收窄后补剔 GFM 尾随标点（What Changes 第 4 条）——由 lead 依据 Alex「确定 bug 直接修」口径**代裁并入，并已当面知会 Alex**；其余无静默扩 scope。
2. **独立 reviewer**：r1 clean-with-nits 绑 `21845b78`（visual 条件已满足；`.local/reviews/fix-panel-bare-url-cjk-dec13-r1.md`）→ r1-delta needs-changes 绑 `27ceb72e`（评审对象含 `f193eca4` 的代码改动，findings 均为文档，已按 tasks 2.8 返修；`…-r1-delta.md`）→ r1-delta2 clean-with-nits 绑 `ffb0e461`（`…-r1-delta2.md`，无 P1 / P2）。`ffb0e461` 之后分支只多 merge origin/master 提交。
3. **tasks**：全部勾选（`grep -c '^- \[x\]'` 与总数一致，无放弃项）。
4. **门禁与真机证据**：见上表，machine 与 native 分列。
5. **规格对账（归档前读数，合并后的 master）**：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 3 份 delta，5 条 MODIFIED，对比 113 段，无静默丢段；归档队列 1 项已完成 change 均有唯一条目）`；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`；归档跟踪队列有且仅有一条本 change 条目（`docs/backlog.md`）。

### 归档后 — 2026-12-13：

- 合并提交：`8fdc5c58`（`git merge --no-ff`，五要件指针见提交信息；分支先后两次合入 origin/master，仅 `COVERAGE.md` 一次冲突，用 `node scripts/acceptance/coverage.mjs --write` 重生成）。
- 归档提交：`ff9da29f`（父提交为归档前记录）；归档目录 `openspec/changes/archive/2026-12-13-fix-panel-bare-url-cjk-dec13/`，并入后的 living spec `openspec/specs/{harness,editor-live-preview}/spec.md`（+62 / −5 行）一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-panel-bare-url-cjk-dec13`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`~ 1 modified`）、`harness: update`（`+ 1 added`、`~ 2 modified`）；`Totals: + 1, ~ 3, - 0, → 0`；`Specs updated successfully.`；`Change 'fix-panel-bare-url-cjk-dec13' archived as '2026-12-13-fix-panel-bare-url-cjk-dec13'.`；`openspec-links: PASS（校验 772 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-13-fix-panel-bare-url-cjk-dec13：3 条 MODIFIED，对比 77 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-13 16:30）。
- 归档后 `validate --all --strict` `Totals: 33 passed, 0 failed (33 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `harness` / `editor-live-preview`）。
