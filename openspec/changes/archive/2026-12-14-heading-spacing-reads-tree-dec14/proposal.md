# Proposal: 标题间距的「什么算标题」改读语法树（冲突 C2）

- Change ID: heading-spacing-reads-tree-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：批准依据

Markdown 编辑盘点报告（`.local/reviews/markdown-editing-overview-dec14/report.md`）第六节 6.1 列了冲突 C2「标题间距读文本正则，不读解析树」，收拢方向是「纵向几何改读同一份语法树分类」。Alex 2026-12-14 对该报告的原话：「采纳，请你安排。」本 change 只实现 C2 的这条收拢方向，不扩大范围。

## Why

纵向几何（`src/preview/block-geometry.ts`）用正则 `^ {0,3}(#{1,6})(?:[ \t]|$)` 判断一行是不是标题，装饰层判标题读的是语法树。ADR 0012 第 2 条与第 4 条要求结构判定读树。两份判定在这类输入上分叉：

```markdown
10. a
    # h
```

语法树认定第二行是列表项里的一级标题，字号按标题渲染；正则只认 0 到 3 个空格，这里是 4 个，所以标题前后的间距缺失。现行合同「块边界纵向几何的源码同步稳定性」只写了「标题各级间距 SHALL 保持既有数值」，没写什么算标题，旧正则与读树实现都能声称符合，合同对这个缺陷没有区分度。

## What Changes

- MODIFIED「块边界纵向几何的源码同步稳定性」：加一句「什么算标题 SHALL 读语法树」——从本行首个非空白字符向上的祖先链上有 ATXHeading 节点即取该级标题间距，含列表项里缩进 ≥4 列的标题；MUST NOT 以行首文本正则判定。新增一条场景。
- 实现：`block-geometry.ts` 删去 `ATX_RE` 与列表 marker 正则 `MARKER_RE`，标题 / 列表项 / 引用分类读语法树（分支 `unify-container-predicates-dec14` 提交 a4aa3ba3，随盘点报告 6.3 的判定收拢一起落地）。

## Non-goals

- `> # h`（引用里的标题）与 `- # h`（与 marker 同行的标题）仍不取标题间距。判定点是本行首个非空白字符，与修订前一致：这两种行的首字符是 `>` 与 marker，不在标题节点上。它们该不该取标题间距是另一个产品问题，不在本 change 里改。
- setext 标题（`标题\n===`）照旧不取 ATX 那套标题间距，与修订前一致。
- 不改任何标题间距数值，不改非标题行（它们的纵向 padding 恒为 0）。

## Impact

- 影响的 specs：`editor-live-preview`（MODIFIED 一条 requirement）。
- 影响的代码：`src/preview/block-geometry.ts`。
- 用户可见变化：只有列表项里缩进 ≥4 列的 ATX 标题获得标题间距。

## 等价性读数（仓内记账，评审 r1 P3-1）

本 change 随分支 `unify-container-predicates-dec14` 的判定收拢一起落地。该分支其余部分是行为不变的重构，由等价性属性测试 `tests/unit/single-predicate-equivalence.test.ts` 证明：收拢前的手写实现逐字冻结为 oracle，与收拢后的导出函数对拍。

- 分布：6000 篇生成文档（1–8 行，前缀含 tab、` \t`、`>\t`、多层 `>`、4 / 6 空格；marker 含 `-\t`、`-      `、任务框、多位序号、无空格 marker；正文含标题、围栏、表格、HTML、分隔线、公式），另加 40000 条随机行文本。每类判定都有出现次数下限，防止空真。
- 结果：节点集合（a1）、引用前缀（a2）、tab 列（a3）、项内容列（a4）、公式窗口（a6）、mermaid 判定（a7）、`listItemAt`（a9）逐行 / 逐位置同值，零差异。
- 纵向几何（本 change）：标题判定差异 40 行，全部是「列表项里缩进 ≥4 列的 ATX 标题」（有意修正）。非标题行只有类别标签改判：list-item→quote 2193 行、text→quote 851 行、list-item→text 503 行、quote→text 2 行；这些行的 padding 恒为 0，`build` 对 0/0 不产出装饰，DOM 不变。
- 反向必红：标题判定退回正则后，C2 属性测试与单例回归都判红（证据 `.local/missions/unify-container-predicates-dec14/reverse-red.log`）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `4e253966`；分支 `unify-container-predicates-dec14`，最终 tip `b04d32e7`，已合入 origin/master `62da1936`） | 实现 `a4aa3ba3`；评审 r1 返修 `435eb1a5`；守卫补强 `22517cd1`；合并 w1（`fix-reveal-press-snapshot-dec14`）`b04d32e7`（math.ts / mermaid.ts 只解 import 冲突，src 里 `shapeRevealSelection` 0 处，lead 核过） |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | 最终 tip `b04d32e7`：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`，退出码 0（`.local/missions/heading-spacing-reads-tree-dec14/gate-quick-merge-b04d32e7.log`，EXIT=0）；整档 visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`，退出码 0（`.local/reviews/unify-container-predicates-dec14/gate-visual-final.log`，lead 提供读数；master 在合并时仍是 `62da1936`，与该 tip 的基线一致，无需重跑）。等价性与反向必红读数见上文「等价性读数」 |
| native PASS | 不适用 | 只改标题纵向间距，由视觉门禁覆盖（无真机项） |
| 独立评审 | 是：r1 needs-changes 绑 `f004174e`（P2 × 2：C2 行为改变缺 change 记录与合同条款、单一真源守卫极易绕开；P3 × 1）→ r1-delta clean-with-nits 绑 `435eb1a5`（P3 × 1：守卫两种写法未覆盖） | `.local/reviews/unify-container-predicates-dec14-r1.md`、`…-r1-delta.md`；其后 `22517cd1`（只改 `tests/unit/single-predicate-guard.test.ts`，补 switch case 与正则交替两种写法，收评审 P3）与 merge `b04d32e7`，lead 已核 |
| archived | 是（归档提交 `98300f89`；`--archived` PASS） | `--archived` PASS（1 条 MODIFIED / 18 段 / 0 丢段），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 = Alex 2026-12-14「采纳，请你安排。」（采纳盘点报告第六节 C2）；见本文件开头。
2. **独立 reviewer**：r1 needs-changes 绑 `f004174e` → r1-delta clean-with-nits 绑 `435eb1a5`（见上表）。
3. **tasks**：全勾（2.4、2.5 随本记录勾选）。
4. **门禁证据**：见上表；native 不适用（视觉门禁覆盖）。整档 visual 在合并 w1 之后的最终 tip 上取得。
5. **规格对账（归档前读数，合并后的 master）**：见「归档前读数（合并后）」。

### 同分支的其余内容

- 分支 `unify-container-predicates-dec14` 的 A 段其余部分是行为不变的重构（等价性读数见上），随同一次合并进 master，不单独归档。
- `unify-quote-prefix-reveal-dec14`（引用前缀显露规则）是等 Alex 节点 1 裁决的提案，未实现，**随分支进 master 保持 active，不在本次归档范围**。

### 归档前读数（合并后）

合并后的 master（`4e253966` 之上）：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 3 份 delta，3 条 MODIFIED，对比 54 段，无静默丢段；…）`（合计含另两份活跃 delta，本 change 为 1 MODIFIED）；`validate --all --strict` `Totals: 35 passed, 0 failed (35 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`；归档跟踪队列有且仅有一条本 change 条目。

### 归档后（归档时填写）
- 合并提交：`4e253966`（`git merge --no-ff`；分支已含 origin/master `62da1936`，合并时 origin/master 未前进，无冲突）。
- 归档提交：`98300f89`（父提交为归档前记录）；并入后的 living spec `openspec/specs/editor-live-preview/spec.md`（+12 / −1 行）；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。只归档本 change；`unify-quote-prefix-reveal-dec14` 保持 active。
- 包装器输出（`node scripts/openspec-archive.mjs heading-spacing-reads-tree-dec14`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`~ 1 modified`）；`Totals: + 0, ~ 1, - 0, → 0`；`Specs updated successfully.`；`Change 'heading-spacing-reads-tree-dec14' archived as '2026-12-14-heading-spacing-reads-tree-dec14'.`；`openspec-links: PASS（校验 778 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-14-heading-spacing-reads-tree-dec14：1 条 MODIFIED，对比 18 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-14 13:05）。
- 归档后 `validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`）。
