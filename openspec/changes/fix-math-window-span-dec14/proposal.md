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

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支 `fix-math-window-span-dec14`，代码 tip `fd31df46`，未合并） | 本提案 What Changes |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | tip `fd31df46`：quick `GATE RESULT: 15/15 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 为 tsc-visual 依赖未装，之后已装）；整档 visual `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`，退出码 0；证据 `.local/missions/fix-math-window-span-dec14/` |
| native PASS | 是 | 真机验收 `02-math-click`、`261-native-widget-deletion` 2/2 PASS（`.local/missions/fix-math-window-span-dec14/acceptance.log`） |
| 独立评审 | 待安排 | 无 |
| archived | 否 | 无 |
