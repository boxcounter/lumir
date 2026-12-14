# Proposal: 移动层的公式 span 窗口改读全文扫描结果

- Change ID: fix-math-window-span-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：批准依据

Markdown 编辑盘点报告（`.local/reviews/markdown-editing-overview-dec14/report.md`）6.3 的 a6 把公式窗口收拢为唯一入口 `mathSpansInWindow`；该收拢的独立评审 r1（`.local/reviews/unify-container-predicates-dec14-r1.md` 的 (6) 节）复现了一个收拢前就存在的缺陷（见 Why）。Alex 2026-12-14 对盘点报告的原话：「采纳，请你安排。」本 change 按该批准下「确定 bug 直接修」的口径落地，只修这一条缺陷，不扩大范围。

## Why

`src/editor.ts` 的两处光标移动启发式（块级 widget 边界 `blockWidgetBoundaries`、跨公式水平移动 `mathSpanCrossed`）经 `mathSpansInWindow` 取光标 ±4096 / 8192 字符窗口里的公式 span。旧实现把窗口文本单独再扫描一遍。窗口起点切进一个 >4KB 的 `$$…$$` 中间时，窗口外的开启 `$$` 看不见，配对整体错位。评审复现：`$$` + 5000 个 `a` + `$$ b $x$ c $$ d $$`，光标在 x 上，窗口版多出一条不存在的块级 span、丢了行内 `$x$`。装饰层（`mathBlockSet`）读全文扫描，所以移动层与渲染层在这类文档上看到的公式不是同一批。

## What Changes

- 新增合同条款 `docs/specs/editor-caret.md` C7：窗口版公式 span SHALL 等于全文扫描结果与窗口相交的部分。
- ADDED requirement「移动层的公式 span 与全文扫描一致」（editor-live-preview）。
- 实现：`mathSpansInWindow` 改为从 `documentMathSpans(doc)` 取全文 span，二分截取与窗口相交的整条 span。`analyzeMathDocument` 从 `math.ts` 移到 `math-lex.ts`，移动层与 `mathBlockSet` 经 `math-lex-cache` 共用同一份按 `Text` 缓存的条目。

## 性能

- 有 `$$` 的文档：全文 span 已由 `mathBlockSet` 在每份新 `Text` 上算过一次，移动层命中同一缓存，零额外扫描；窗口截取是二分 + 线性收集。
- 没有 `$$` 的文档：`mathLexFacts` 不保存 span，移动层按 `Text` 惰性全文扫描一次并缓存。本机 1MB 文档（15874 个行内 span）读数 2.4–3.8ms（5 次），每份 `Text` 至多一次，且只在编辑后的第一次移动命令上发生，打字本身不触发。性能合同 keypress-to-paint <16ms（ADR 0002 §6）内。
- 打开 1MB <100ms 不受影响：移动层只在移动命令里调用。

## Non-goals

- 不改公式的词法规则（Pandoc 口径、货币排除、反引号 run）。
- 不改窗口宽度（±4096 / 8192）与两处调用点的移动逻辑。

## Impact

- 影响的 specs：`editor-live-preview`（ADDED 一条 requirement）；专项合同 `docs/specs/editor-caret.md`（新增 C7）。
- 影响的代码：`src/preview/math-lex.ts`、`src/preview/math.ts`。
- 用户可见变化：只有 >4KB 块级公式附近的光标移动（Ctrl-N/P 跨块级公式、Ctrl-F/B 跨行内公式）改正。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 `6e930577`；分支 `fix-math-window-span-dec14`，tip `89a29740`，代码 tip `fd31df46`，合入 origin/master `91db549d` 于 `28761fee`） | 实现 `fd31df46`；评审 r1 返修（单测 / 文档 / 注释）`89a29740` |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | 代码 tip `fd31df46`：整档 visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`，退出码 0（`.local/missions/fix-math-window-span-dec14/gate-visual-final.log`，lead 提供读数）。分支 tip `89a29740`：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`（`gate-quick-r1fix.log`）。合并 tip `28761fee`：quick `GATE RESULT: 16/16 PASS（SKIP 0，沿用 0）`，退出码 0（`gate-quick-merge-28761fee.log`，EXIT=0）。合并后 visual 沿用 `fd31df46`：`89a29740` 相对 `fd31df46` 只改单测 / 文档 / 注释（lead 核过 src 非注释改动行 0）；合入的 origin/master 新增提交只有验收套件文件与 `vite.config.ts` 的验收中间件（场景 53b 一批），不触渲染面，与本 change 无文件重叠 |
| native PASS | 是 | 真机验收 `02-math-click`、`261-native-widget-deletion` 2/2 PASS（`.local/missions/fix-math-window-span-dec14/acceptance.log`；各场景 run 目录已复制到 `.local/acceptance/2026-12-14-fix-math-window-runs/`，`status.txt` = PASS） |
| 独立评审 | 是：r1 clean-with-nits，绑 `6ab84d1a` | `.local/reviews/fix-math-window-span-dec14-r1.md`；其后 `89a29740` 只改 `tests/unit/math-window-spans.test.ts`（命中词法缓存的计数测试，反向必红）、文档与注释，lead 核过 src 非注释改动行为 0 |
| archived | 是（归档提交 `e0b92e6a`；`--archived` PASS） | `--archived` PASS（0 条 MODIFIED / 0 段对比，1 条 ADDED 已并入），读数见「归档后」 |

### 五要件（归档前）

1. **方案已批准**：节点 1 由 lead 代裁、不送 Alex（新增的 C7 条款只是缺陷修复后的正确性约束），依据 Alex 2026-12-14「采纳，请你安排。」+「确定 bug 直接修」；见「节点 1：批准依据」。
2. **独立 reviewer**：r1 clean-with-nits 绑 `6ab84d1a`（见上表）。
3. **tasks**：全勾（2.4、2.5 随本记录勾选）。
4. **门禁与真机证据**：见上表，machine 与 native 分列。
5. **规格对账（归档前读数，合并后的 master）**：见「归档前读数（合并后）」。

### 归档前读数（合并后）

合并后的 master（`6e930577` 之上）：`node scripts/openspec-archive-check.mjs` 门禁模式 `PASS（扫过 3 份 delta，2 条 MODIFIED，对比 36 段，无静默丢段；…）`（合计含其他活跃 delta，本 change 为 1 ADDED）；`validate --all --strict` `Totals: 35 passed, 0 failed (35 items)`；`bash scripts/docs-check.sh` `docs-check: PASS`；归档跟踪队列有且仅有一条本 change 条目。

### 归档后（归档时填写）
- 合并提交：`6e930577`（`git merge --no-ff`；分支已含 origin/master `91db549d`，合并时 origin/master 未前进，无冲突）。
- 归档提交：`e0b92e6a`（父提交为归档前记录）；并入后的 living spec `openspec/specs/editor-live-preview/spec.md`（+10 行）；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-math-window-span-dec14`，exit 0）：`Task status: ✓ Complete`；`editor-live-preview: update`（`+ 1 added`）；`Totals: + 1, ~ 0, - 0, → 0`；`Specs updated successfully.`；`Change 'fix-math-window-span-dec14' archived as '2026-12-14-fix-math-window-span-dec14'.`；`openspec-links: PASS（校验 778 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 0 条相对链接）`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-14-fix-math-window-span-dec14：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-14 14:01）；delta 只有 ADDED，living spec 已含「移动层的公式 span 与全文扫描一致」1 条。
- 归档后 `validate --all --strict` `Totals: 34 passed, 0 failed (34 items)`，`docs-check: PASS`。
- 新建 capability Purpose 核对：不适用（只改既有 `editor-live-preview`）。
