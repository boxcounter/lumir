# Proposal: 公式与 mermaid 的显露接入按压快照闸门

- Change ID: fix-reveal-press-snapshot-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（评审/裁决），AI agent（起草与实现）
- 节点 1：**修复既有合同违例，依据 Alex 2026-12-14 采纳的盘点报告**（`.local/reviews/markdown-editing-overview-dec14/report.md` 第六节 C1，Alex 原话「采纳，请你安排。」）。行为合同（M259「按压期间的落点判定 MUST NOT 跨布局」，适用面是全部选区驱动的显露）早已成文，本 change 不新增行为，只让实现跟上合同、补全适用面引用与机器防线。是否需要送 Alex 过目由编排方判断。

## Why

living spec「live preview 装饰层」的 M259 段要求：从指针按下到抬起，同一屏幕坐标始终映射到同一文档位置，判据选区取按下瞬间的快照，适用面是全部选区驱动的显露。三处实现不满足：

- 块级公式（`src/preview/math.ts` 的 `mathBlockSet`）直接读 `state.selection`；
- mermaid（`src/preview/mermaid.ts` 的 `isMermaidDiagram`，同时决定显露与块钮）直接读 `state.selection`；
- 行内公式（`collectInlineMath`）读 `reveal-gate.ts` 的 `shapeRevealSelection`：只剪选区形状、不取快照。

用户可见形态：从正文拖选经过公式或 mermaid 图，鼠标还按着时构造就翻成源码，下方内容跳动，同一屏幕坐标改映射到别的文档位置。chromium 实测（修前源码跑本 change 的属性测试）三类构造都在拖动第 3–4 步判红。

合同文本本身有矛盾：Purpose 列了公式 / mermaid / 分隔线，M259 段的适用面括号枚举却只写了节点范围级、行级与 frontmatter。枚举漏项让偏离没人拦住（报告推断），`docs/backlog.md` 的 `#check` 条「math / mermaid 显露判定是否已接 pointerPressFrame」挂着没人闭环——答案是没接。

## What Changes

- 实现：三类构造改走 reveal-gate 唯一入口（行内公式 `revealSelection`，块级公式与 mermaid `touchesSource`）；删 `shapeRevealSelection`；公式与 mermaid 的 StateField 补监听 `pointerPressFrame`（抬起解冻不改选区，不监听则抬起后不补显露）。
- 机器防线（两层）：
  1. replace 责任登记表（`tests/unit/replace-widget-registry.test.ts`）新增 `pressSnapshot` 栏：选区驱动的显露 MUST 标 `reveal-gate` 且显露锚点 MUST 落在闸门入口（`revealSelection` / `touchesSource` / `rangeRevealsSource` / 转调入口 `lineTouchesSelection`，后者由单测核实自身经 `revealSelection`）；恒渲染的标 `not-applicable`。
  2. 源码扫描守卫 `tests/unit/reveal-press-snapshot-guard.test.ts`：`src/preview/**` 每一处选区读取（任意接收者的 `.selection` / `.newSelection`、下标字面量 `["selection"]`、对象解构 `{ selection }`；别名因此也被认出，计算下标不在判据内）的位置（文件 + 所属函数 + 次数）MUST 登记为「不决定显露」并写理由；新增未登记直读、僵尸登记、次数漂移判红；`reveal-gate.ts` 自身只许在 `revealSelection` 与 `beginPointerPress` 读活选区（拦住再出一个 `shapeRevealSelection` 式后门）。
- 合同：MODIFIED「live preview 装饰层」——M259 段的适用面改为引用登记表与守卫，不再手写枚举；补一个场景（拖选经过公式、mermaid、分隔线）。
- 属性测试 `tests/visual/scenes/fix-reveal-press-snapshot-dec14.spec.ts`：构造（行内公式 / 块级公式 / mermaid / 分隔线）× 起拖点 × 终点矩阵，逐步断言同坐标映射不变、构造保持渲染态，抬起后显露、文档不变。
- 核销 `docs/backlog.md` 的 `#check` math / mermaid 条。

## 盘点：选区驱动的显露消费者

清单由 grep 与 `code-inventory.md` 交叉得出，现由守卫测试与登记表机器维持：

| 消费者 | 判据入口 | 修前 | 修后 |
|---|---|---|---|
| 强调 / 标题 / callout 行 / 引用 `>` / 容器前缀 / 链接 / 图片 / wikilink（livePreview.ts、inline-render-state.ts、image-activation.ts） | touchesSource / rangeRevealsSource | 快照 | 不变 |
| frontmatter 块（livePreview.ts frontmatterSet） | touchesSource | 快照 | 不变 |
| 分隔线（collectSyntaxDecorations HorizontalRule） | touchesSource | 快照 | 不变（属性测试作对照） |
| 列表行 / setext 隔离（lists.ts lineTouchesSelection） | revealSelection | 快照 | 不变 |
| 隐藏尾标落点修正（hidden-tail-caret.ts） | revealSelection | 快照 | 不变 |
| 行内公式（math.ts collectInlineMath） | shapeRevealSelection | **无快照** | revealSelection |
| 块级公式（math.ts mathBlockSet） | state.selection 直读 | **无快照、无形状** | touchesSource |
| mermaid 图表态 / 块钮（mermaid.ts isMermaidDiagram） | state.selection 直读 | **无快照** | touchesSource |

不决定显露、合法直读选区的 16 处（含 3 处 StateField 重建触发 `tr.selection`、hidden-tail-caret / frontmatter 过滤器的 `tr.newSelection`）（命令目标、只读还原、抬起时外扩、行内代码药丸换底色 M295 等）逐条登记在守卫测试的 `ALLOWED`，附理由。

## 已知边界

- 点击公式 / mermaid widget 本身的入口（`enterReplacedSource`，M111）在 mousedown 上主动把光标送入块内并立即显露，随后 preventDefault；CM 的鼠标选区与按压窗口都不启动，此后没有按压期间的落点映射，不属本不变量的适用面（与修前一致）。
- 守卫的扫描面是 `src/preview/**`（显露装饰的全部居所）；`src/` 其他目录不产生显露装饰，replace 构造另由登记表全仓覆盖。

## Non-goals

- 不改显露口径本身（严格重叠 / 含端点相接各条不变）。
- 不处理盘点里其他条目（标题间距读文本正则 C2 等）。

## Impact

- specs：`editor-live-preview`（MODIFIED「live preview 装饰层」）。
- 代码：`src/preview/math.ts`、`src/preview/mermaid.ts`、`src/preview/reveal-gate.ts`、`src/preview/livePreview.ts`。
- 测试：`tests/unit/replace-widget-registry.test.ts`、`tests/unit/reveal-press-snapshot-guard.test.ts`（新）、`tests/visual/scenes/fix-reveal-press-snapshot-dec14.spec.ts`（新）。
- 文档：`docs/backlog.md`、`docs/specs/replace-widget-contracts.md`（如涉及）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `dfa96bcf`；分支 `fix-reveal-press-snapshot-dec14`，tip `f46618f4`，基于 master `21d9c9c1`，合并 origin/master `c833bdd6` 于 `c13ab08b`） | 修复 `5de6af20`、守卫补强（评审 r1 P3-1）`f46618f4` |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | 分支 tip `f46618f4`：quick `GATE RESULT: 15/15 PASS（SKIP 0）`，整档 visual `GATE RESULT: 17/17 PASS（SKIP 0）`，退出码均 0（`.local/missions/fix-reveal-press-snapshot-dec14/gate-quick-2.log`、`gate-visual.log`，lead 提供读数）。合并 tip `c13ab08b`（合入 origin/master `c833bdd6`，无冲突）：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`，退出码 0（`gate-quick-merge-c13ab08b.log`）。合并后 visual 沿用 `f46618f4` 的读数：origin/master 新增提交在 `src/` 只有 `code-identifiers.ts` / `code-structure.ts` 两处注释，`tests/visual` 只有 README / node-env.d.ts / playwright.config.ts（视觉门禁效率基建），不触渲染面，也与本 change 无文件重叠 |
| native PASS | 是（既有场景回扫）；真机缺口：无既有公式 / mermaid 拖选场景 | 合并 tip `c13ab08b` 上，DSH 驱动，非沙箱，起跑前无跑批锁与在场 dev 实例，安装版在跑故用 `--pause-installed`：`01-mermaid-click`、`02-math-click`、`261-native-widget-deletion`、`61-block-copy` 共 `结论：4/4 PASS`（`.local/missions/fix-reveal-press-snapshot-dec14/acceptance-rescan-c13ab08b.log`，各场景 `acceptance/native-rescan-c13ab08b/<id>/status.txt` = PASS；STRAY-SCAN none）。**缺口**：`scripts/acceptance/scenarios` 里没有任何场景拖选经过公式或 mermaid，本 change 守的「拖选期间不显露」只由两引擎属性测试覆盖（`tests/visual/scenes/fix-reveal-press-snapshot-dec14.spec.ts`，反向必红见 tasks 3.3），真机层无证据，已报编排方 |
| 独立评审 | 是：r1 clean-with-nits 绑 `5de6af20` → r1-delta clean 绑 `f46618f4` | `.local/reviews/fix-reveal-press-snapshot-dec14-r1.md`、`…-r1-delta.md` |
| archived | 是（归档提交 `6bd72da9`；`--archived` PASS） | `--archived` PASS（1 条 MODIFIED / 29 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 由编排方代裁、不送 Alex（修复既有合同违例），依据 Alex 2026-12-14「采纳，请你安排。」，写在本文件开头。
2. **独立 reviewer**：r1 clean-with-nits 绑 `5de6af20` → r1-delta clean 绑 `f46618f4`；其后分支只多 merge origin/master 提交。
3. **tasks**：全勾（4.2、4.3 随本记录与归档勾选）。
4. **门禁与真机证据**：见上表，machine 与 native 分列；真机缺口如实登记。
5. **规格对账（归档前读数，合并后的 master）**：见「归档前读数（合并后）」。

### 归档前读数（合并后）

合并后的 master（`dfa96bcf` 之上）：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 2 份 delta，3 条 MODIFIED，对比 65 段，无静默丢段；…）`（合计含另一份活跃 delta，本 change 为 1 MODIFIED）；`validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`；归档跟踪队列有且仅有一条本 change 条目。

### 归档后（归档时填写）
- 合并提交：`dfa96bcf`（`git merge --no-ff`；分支先合入 origin/master `c833bdd6` 于 `c13ab08b`，无冲突，合并时 origin/master 未再前进）。
- 归档提交：`6bd72da9`（父提交为归档前记录）；并入后的 living spec `openspec/specs/editor-live-preview/spec.md`（+7 / −2 行）；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-reveal-press-snapshot-dec14`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`~ 1 modified`）；`Totals: + 0, ~ 1, - 0, → 0`；`Specs updated successfully.`；`Change 'fix-reveal-press-snapshot-dec14' archived as '2026-12-14-fix-reveal-press-snapshot-dec14'.`；`openspec-links: PASS（校验 778 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-14-fix-reveal-press-snapshot-dec14：1 条 MODIFIED，对比 29 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-14 12:27）。
- 归档后 `validate --all --strict` `Totals: 33 passed, 0 failed (33 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`）。
