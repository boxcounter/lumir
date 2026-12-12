# Proposal: 可激活元素的声明注册表与普查门禁——让 ADR 0010 由机器强制执行

- Change ID: add-activatable-registry-gate-dec11
- 日期: 2026-12-11
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 链位置：有序链第 3 环；前两环 `align-link-activation-dec11`、`align-snapshot-link-activation-dec11`。

> 节点 1：**通过**。Alex 2026-12-11 对三个对齐 change 逐个回「同意。」；对六个补充点：「同意。」并「其余 5 项我没有异议。」补充点取推荐项（门禁放在第 3 环，不设待修豁免名单）。批准范围为本 proposal 的 What Changes 与补充点的推荐项；不再等开工口令。

## Why

- Alex 2026-12-11 对 [ADR 0010](../../../docs/adr/0010-activatable-elements-principle.md)：「原则要强制执行。」编排方解读：注册表单测双向对账 + 视觉普查场景，都进门禁（ADR 0010 裁决记录）。
- 现状里外观与行为脱节的四处（编辑器外链、vault 外只读文档、两种全屏快照）都是「新面没有声明、或声明只写行为没写外观」的产物。只靠人读规格拦不住下一个新面；表格全屏就是在规格写明「克隆不带监听」之后照样漏掉的。
- 可行性证据：本轮 chromium 探针在两秒内读到了计算 `cursor` 与桩里的打开调用次数（ADR 0010 Context），普查层需要的读数都可得。

## What Changes

1. **`activatable-elements`** ADDED「可激活面的声明注册表与普查门禁」：注册表的字段与受控词表、空声明、两层判据、责任边界。
2. 新单测 `tests/unit/activatable-registry.test.ts`（进 `scripts/gate.sh quick` 的 `unit-tests` 与 CI 前端单测）。
3. 新视觉场景 `tests/visual/scenes/activatable-census.spec.ts`（结构层，CI `visual.yml` 与本地 `scripts/gate.sh visual` 都跑）。
4. 初始登记覆盖十个面，其中代码块全屏与 frontmatter 属性盒是空声明。

## Non-goals

- 不改任何产品行为；本环只加判据。第 1、2 环合规之后上线，所以首跑即绿，不设豁免名单。
- 不判 WKWebView 原生光标（chromium 看不到，AX 树没有光标形状）。
- 不把注册表做成运行时分派。

## Impact

- specs：`activatable-elements`。
- code：无产品代码；新增 `tests/unit/activatable-registry.test.ts`、`tests/visual/scenes/activatable-census.spec.ts` 与合成 fixture `tests/visual/fixtures/activatable-census/`。
- 门禁：`scripts/gate.sh` 的 quick 与 visual 档各多一项读数；CI 的 `visual.yml` 多一个结构层场景。
- 视觉基线：普查场景只做计算属性与桩记录断言，不截图，不产生基线。

## 需 Alex 确认的补充点

1. 门禁放在第 3 环（前两环落地后首跑即绿）。备选是先上门禁、用一份待修名单豁免现有四处缺陷；这是一种过渡期，与「变更默认直接切断」不合，不推荐。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支 impl-add-activatable-registry-gate-dec11，实现提交 86e7cfed，合并本地 master 24277339，tasks 对账提交 1bdc8b7a） | 分支 tip；合并进 master 后补 merge hash |
| released | 否：本批不打包 | 无 |
| machine PASS | 是（归档前读数，tip 1bdc8b7a） | `gate.sh quick`：`GATE RESULT: 15/15 PASS（SKIP 0）`，exit 0；`gate.sh visual`（队列放行后整档）：`GATE RESULT: 17/17 PASS（SKIP 0）`，exit 0，其中 `GATE PASS visual-regression 2413s`，Playwright 2653 passed / 14 skipped，含 activatable-census 32 条（chromium 16 + webkit-realua 16）全 ✓。证据目录 `.local/missions/impl-add-activatable-registry-gate-dec11/`：`gate-quick.log`、`gate-visual.log`、`gate-visual-regression-full.log`、`census-final.log`、`mutation-readings.log`（反向必红源码级读数）、`readings.md`。独立 reviewer 评审与规格对账（archive-check 门禁模式）由编排方在归档前补记。 |
| native PASS | 不适用 | 本环只加机器判据；WKWebView 原生光标（按住 ⌘ 变箭头）不在判定面内，归第 1 环真机探针与 Alex 手感验收。普查场景的 WebKit 分支是 Playwright webkit（真机同款 UA），不是真机 |
| archived | 否：待归档 | 〔待归档〕 |
