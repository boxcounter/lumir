# Tasks: fix-quote-nesting-layout-dec08

## 1. 合同与属性测试（先行）

- [x] 1.1 `editor-live-preview`「Markdown 渲染保真」MODIFIED：以前一环 delta 的同名 requirement 为基线整块复制，改写容器平移不变量（容器链、(e)(f)(g)、单一写值）与已知边界，新增三条 Scenario
- [x] 1.2 `tests/visual/scenes/quote-list-geometry.spec.ts`：容器链用例（N1–N4，24 条链分 4 批）+ 单层矩阵加列表项内的引用 / callout；master 构建上判红
- [x] 1.3 `tests/unit/list-lazy-continuation.test.ts`：容器内 L1 / L2 归属用例；master 源码上 L1 判红、L2 绿

## 2. 实现

- [x] 2.1 `src/preview/lists.ts`：lazy 判据改为「容器前缀之后无缩进」（单独提交）
- [x] 2.2 `src/preview/containers.ts`：容器链单一判定
- [x] 2.3 `src/preview/livePreview.ts`：最外层引用统一写行装饰（最内层行盒 + 外层竖线层 + margin）、列表项内引用的 `>` 前缩进隐藏
- [x] 2.4 `src/preview/lists.ts`：`--lp-ctx<k>` 项正文列像素、父列表在引用处截断
- [x] 2.5 `src/preview/theme.ts`：竖线宽 / 内距 / callout 族色单一写值，`.cm-lp-quote-nest` 与 `::before` 层

## 3. 文档

- [x] 3.1 `docs/specs/lists.md`：L1 平移进容器，删除已知边界「引用块内的 lazy continuation」
- [x] 3.2 `docs/backlog.md`：lazy 条目只留 1–3 空格一档
- [x] 3.3 `docs/specs/replace-widget-contracts.md` 与 `tests/unit/replace-widget-registry.test.ts`：登记 `quote-indent` 站点

## 4. 评审 r1 返修

- [x] 4.1 P2-1：项首行起引用的 marker 行（`livePreview.ts` quoteLineDecoration 的项首行模式 + `theme.ts` `.cm-lp-quote-markerline`、callout 标签 text-indent 归零）；生成器加 M / O 层与 N6，ae7e4056 构建上判红
- [x] 4.2 P3-1：段落 lazy 续行的前缀缩进隐藏；生成器加 N5（省最内层 `>` / 无前缀两种），ae7e4056 构建上判红
- [x] 4.3 P3-2：`indentAfterQuotePrefix` 按 4 列制表位展开 tab；单测改为真续行并加对照
- [x] 4.4 P3-3：`quote-indent` 显露 / 键入字节用例，变异体（去掉 touchesSelection 门控）判红；登记表指针更新
- [x] 4.5 送裁材料：引用内列表 glyph 重置 vs 沿用第 2 层的并排图

## 5. 评审 r2 返修

- [x] 5.0 P3-1：普通引用竖线颜色统一由 `barColor` 按「是否最内层」取（项首行模式的最内层与自层不再各自写色），theme 加 `--lp-inner-bar-quote`；属性测试加 N7（外层色覆盖为探针红，逐条竖线比段落行与第二段行同色、探针色条数 == 非最内层普通引用层数），ccf69070 构建上判红

## 6. 验证

- [x] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 6.2 新增 / 修改的断言反向必红：master 构建（或源码）上判红、修复后判绿；另做变异体（见完工报告的证据目录）
- [x] 6.3 `scripts/gate.sh quick` 与 `scripts/gate.sh visual`，`GATE RESULT` 原文与退出码记入完工报告（评审 r1 返修后 914e5d85：visual 15/15 PASS、退出码 0）；无预期变化的基线（既有基线没有嵌套 / 列表项内引用输入），候选观感对照落 `.local/reviews/fix-quote-nesting-layout-dec08/`
- [x] 6.4 Alex 裁决候选观感：Alex 2026-12-09 看不出 A / B 差异，lead 保留 A（推荐项），Alex「其他的我没有异议。」——故不改 `--lp-outer-bar-quote`、无需基线 `--update`
- [x] 6.5 节点 2 记录已按 `proposal.md` 五态表填写（见 proposal.md；reviewer r3 clean / merge 绑 `24857d7c`，观感 A/B 已裁保留 A）
