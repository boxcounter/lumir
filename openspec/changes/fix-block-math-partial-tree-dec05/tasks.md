# Tasks: fix-block-math-partial-tree-dec05

## 1. 部分树判定与块公式收敛

- [x] 1.1 新增 spec delta：代码上下文区分 inside / outside / unknown；未知不误装饰；树推进时重算；合法公式、文档与既有围栏词法不变。
- [x] 1.2 在 `code-context.ts` 收敛部分树判定并直接更新相关调用方；在 `math.ts` / `livePreview.ts` 让块级数学随树推进重算，无需额外 doc / selection 事件。
- [x] 1.3 新增单元与 Chromium 覆盖：未覆盖的缩进代码 / HTML 块不发布、覆盖后收敛、合法块公式保留、篇首已覆盖对照、inline / wikilink 共享路径不回归、文档不变。
- [x] 1.4 将 `.local/probes/partial-tree-dec05/` 的临时驱动与 990 / 991 场景转成可维护的真机回归（或等价永久场景），使用生成器 / 合成 fixture 与隔离阅读位置，保留深层、篇首和持续状态判据；不把大文档正文硬编码进 YAML。

## 2. 验证与收尾

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 2.2 `pnpm test`、`scripts/gate.sh quick` 与本地完整 `scripts/gate.sh visual` 通过；不更新视觉基线。
  - 已跑：`pnpm test` 2388/2388、`scripts/gate.sh quick` GATE RESULT 13/13 PASS（SKIP 0）、相关 Chromium scene 2/2、`pnpm build`；完整 visual 按本批指示未跑。
- [x] 2.3 新增 / 修改断言逐条反向必红：至少分别破坏 unknown 门控与树推进重算，并对真机 990 / 991 做修前红 / 修后绿；证据落 `.local/`。
  - 证据：`.local/missions/fix-block-math-partial-tree-dec05/red-unknown-gate/`、`red-tree-update/`、`green-990/`、`green-991/`（红：990 FAIL / Chromium 2 失败；树推进红：990 FAIL / Chromium 1 失败；绿：990+991 PASS）。
- [ ] 2.4 真机 990 / 991 与 02 公式回归 PASS，证据落 `.local/acceptance/`。
  - 已跑：990 / 991 真机 PASS；02 公式回归按本批指示留给主会话。
- [ ] 2.5 节点 2 五态、五要件与失败归因完成；独立 reviewer clean/merge、归档前对账与队列唯一性齐全。
- [ ] 2.6 归档提交后执行 `node scripts/openspec-archive-check.mjs --archived fix-block-math-partial-tree-dec05`，记录归档提交、审计、合并与 CI 终态。（归档时执行）
