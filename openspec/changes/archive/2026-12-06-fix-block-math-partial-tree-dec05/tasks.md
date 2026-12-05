# Tasks: fix-block-math-partial-tree-dec05

## 1. 部分树判定与块公式收敛

- [x] 1.1 新增 spec delta：代码上下文区分 inside / outside / unknown；未知不误装饰；树推进时重算；合法公式、文档与既有围栏词法不变。
- [x] 1.2 在 `code-context.ts` 收敛部分树判定并直接更新相关调用方；在 `math.ts` / `livePreview.ts` 让块级数学随树推进重算，无需额外 doc / selection 事件。
- [x] 1.3 新增单元与 Chromium 覆盖：未覆盖的缩进代码 / HTML 块不发布、覆盖后收敛、合法块公式保留、篇首已覆盖对照、inline / wikilink 共享路径不回归、文档不变。
- [x] 1.4 将 `.local/probes/partial-tree-dec05/` 的临时驱动与 990 / 991 场景转成可维护的真机回归（或等价永久场景），使用生成器 / 合成 fixture 与隔离阅读位置，保留深层、篇首和持续状态判据；不把大文档正文硬编码进 YAML。
- [x] 1.5 性能返修：`mathBlockSet` 按不可变 `Text` 的 WeakMap 缓存词法事实（`hasDisplay` / 全文 / spans）；表格、代码上下文、选区与 Decoration 仍每次重算。无 `$$` 的 40 万行既有 IME 用例双引擎 `<60ms`；新增同 Text 只分析一次 / 新 Text 重新分析、覆盖未到文末即发布、表格分隔行、选区显露、增删 `$$` 的 Chromium 回归。

## 2. 验证与收尾

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [x] 2.2 `pnpm test`、`scripts/gate.sh quick` 与本地完整 `scripts/gate.sh visual` 通过；不更新视觉基线。
  - 最终：`pnpm test` 2392/2392；quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0；完整 visual `GATE RESULT: 15/15 PASS（SKIP 0）` exit 0。目标 IME 性能用例 Chromium / WebKit 分别为 44.6ms / 5ms，既有 60ms 预算不变。
- [x] 2.3 新增 / 修改断言逐条反向必红：至少分别破坏 unknown 门控与树推进重算，并对真机 990 / 991 做修前红 / 修后绿；证据落 `.local/`。
  - 证据：`.local/missions/fix-block-math-partial-tree-dec05/red-unknown-gate/`、`red-tree-update/`、`red-no-cache/`、`green-990/`、`green-991/`、`green-perf/`（红：990 FAIL / Chromium 2 失败；树推进红：990 FAIL / Chromium 1 失败；无 cache 性能红 Chromium 80.1ms；绿：990+991 PASS、双引擎性能 PASS）。WebKit 无 cache 单跑未红，不伪称双引擎反向红。
- [x] 2.4 真机 990 / 991 与 02 公式回归 PASS，证据落 `.local/acceptance/`。
  - 主会话复跑：990 19 断言、991 6 断言、02 8 断言，均 0 失败；证据 `.local/acceptance/2026-12-06-block-math-partial-tree-native-r2/`。
- [x] 2.5 节点 2 五态、五要件与失败归因完成；独立 reviewer clean/merge、归档前对账与队列唯一性齐全。（K3 clean/merge 绑 `50697d34`，报告 `.local/reviews/fix-block-math-partial-tree-dec05/k3-verdict.md`）
- [x] 2.6 归档提交 `0c34d60d` 后执行 `node scripts/openspec-archive-check.mjs --archived fix-block-math-partial-tree-dec05`，取得 `PASS（0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段；3 条 ADDED 已并入）`；实现合并 `8c706dba`，push / CI 终态由批次收尾记录。
