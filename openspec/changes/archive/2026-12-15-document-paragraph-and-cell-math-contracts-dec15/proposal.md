# Change: document-paragraph-and-cell-math-contracts-dec15

- 状态: 节点 1 通过（lead 代裁，依据 Alex 2026-12-15「这个你是否能代劳？」的委托 + 独立评审 `.local/reviews/propose-spec-gaps-ktp-dec15/node1-review.md` clean；Alex 同日已同意「把两条既有行为写进 living spec」，原话「要」）

## Why

两条已上线的产品行为只有视觉测试守着，living spec 里没有条款：测试文件头的 Guards 声明只能写 `unmapped:`。后续 change 改到相关代码时，reviewer 没有合同可对，只能去翻归档或设计文档。本 change 把它们写进 `editor-live-preview`，**不改任何产品行为**。

- 普通段落取消首行缩进：2026-09-06 用户裁决，记录在 `docs/design-parity-contract/README.md` 第 9–16 行；后续又按设计定稿把段落改回左对齐（ragged right，测试注释引 C9 / M218）。守护测试 `tests/visual/scenes/paragraph.spec.ts`。
- 表格 cell 内 `$$...$$`：2026-09-11 修复「cell 内 `$$y$$` 裸露原文」的缺陷时引入（提交 04367b94，`src/preview/math.ts` 对 cell 内同行 `$$` 用 `displayMode:false`）。守护测试 `tests/visual/scenes/m119-table-math.spec.ts`（3 项）。

## What Changes

- living spec `editor-live-preview` ADDED 两条 requirement：「普通段落首行不缩进且左对齐」「表格 cell 内同行 $$ 渲染为行内公式」。场景只写测试真实断言的内容。
- 两份视觉 spec 的 Guards 行由 `unmapped:` 改为指向新 requirement。
- 现有 living spec 里没有段落排版或 cell 内公式的条款（检索「公式」「cell」「表格」「段落」），故用 ADDED，不 MODIFY。

## 不在范围内

- 首字下沉（4.35 比例、float、内距）：设计文档记录过这些断言，但当前 `paragraph.spec.ts` 已不再断言，本 change 不写进合同。
- 两端对齐：lead 派发口径写的是「两端对齐不变」，但测试实际断言 `text-align: start`（左对齐）。合同按测试写左对齐。
- 主题（light/dark/eink）维度：当前测试只跑两档视口，不分主题。
- 公式渲染的字形与 KaTeX 版式本身。

## 需 Alex 裁决

无。唯一与派发口径不符的是对齐方式（左对齐而非两端对齐），合同按现行行为与测试写，不改行为。

## Impact

- 只改规格与两行测试注释；无代码、无基线、无配置变化。