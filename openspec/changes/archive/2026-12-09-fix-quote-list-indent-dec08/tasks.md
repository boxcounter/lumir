# Tasks: fix-quote-list-indent-dec08

## 1. 合同与属性测试（先行）

- [x] 1.1 `editor-live-preview`「Markdown 渲染保真」第 3 项 MODIFIED：容器平移不变量（整条 requirement 复制后改）
- [x] 1.2 新增属性测试 `tests/visual/scenes/quote-list-geometry.spec.ts`：容器 × 列表形态矩阵（G1–G4，默认字号 + ⌘= 一档）与容器 × 裸 marker 候选行；修复前实测判红
- [x] 1.3 `render-quote-list.spec.ts` 的弱判据（「引用内正文 > 顶层正文」）改为同一不变量的单案回归

## 2. 实现

- [x] 2.1 `src/preview/theme.ts`：容器内距经 `--lp-quote-inset` 单一写值，列表行内容列 = 容器内距 + `--lp-list-body`
- [x] 2.2 `src/preview/lists.ts`：裸 marker 行前缀列只数引用前缀之后的缩进

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 3.2 新增 / 修改的断言反向必红：修复前构建（CSS + 裸行公式都未改）矩阵用例判红、修复后判绿；只回退裸行公式时裸行用例判红、矩阵用例仍绿（读数见 `.local/reviews/fix-quote-list-indent-dec08/`）
- [x] 3.3 `scripts/gate.sh quick` 与 `scripts/gate.sh visual` 跑过，`GATE RESULT` 原文与退出码记入完工报告；像素层的预期变化基线逐张列出、前后对照落 `.local/reviews/fix-quote-list-indent-dec08/`
- [x] 3.4 Alex 过目预期变化基线（2026-12-08 原话「更新。」）后只对 `render-quote-list.spec.ts` / `callout.spec.ts` 执行 chromium `--update-snapshots=all`，`git status` 仅三张 PNG 变化；之后复跑 `scripts/gate.sh visual` / `quick`（读数见 `.local/reviews/fix-quote-list-indent-dec08/r3/`）
- [x] 3.5 节点 2 记录已按 `proposal.md` 五态表填写（见 proposal.md；reviewer r3 clean / merge 绑 `144ceeec`，native 不适用：纯渲染几何）
