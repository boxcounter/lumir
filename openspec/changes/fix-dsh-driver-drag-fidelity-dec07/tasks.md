# Tasks: fix-dsh-driver-drag-fidelity-dec07

## 1. 诊断探针（真机窗口 11:32–13:25 内）

- [ ] 1.1 在 DSH 驱动下逐步重放 39 的拖拽步骤，每步取 AX + 截图；记录拖拽落点处的 AX 元素、窗口 `AXMain` / focused 读数、
      拖拽前后 `window_bounds`。证据落 `.local/acceptance/2026-12-07-dsh-drag-probe/`（git 外）。
- [ ] 1.2 逐一证伪候选假设（落点不在标题栏 drag region / 窗口非 key / shim 前序步骤留下的状态 / CGEvent 相位）；
      每条给「成立 / 不成立 + 证据」。**不改任何行为。**
- [ ] 1.3 结论写进 `design.md`（或本 change 的诊断记录）：根因、修法、是否需要改 `lib/**` 或产品代码。

## 2. 修法

- [ ] 2.1 按 1.3 的结论修 shim（仅当定位到 shim 缺陷）；若指向 `lib/**` 或产品代码，停下报告等裁决。
- [ ] 2.2 `WINDOW_CHANGED` 有界重试（与 AX 读 `-25201` 同档：4 次 × 400ms）+ 反向必红单测（去掉重试必须判红）。

## 3. 验证

- [ ] 3.1 39 与 159 各复跑 3 次（真机窗口内），39 应转 PASS、无新增 INVALID。
- [ ] 3.2 core 批复跑一次，给最终读数并与「35 PASS + 2 FAIL」的基线对差异。
- [ ] 3.3 `node --test scripts/acceptance/drivers/dsh/dsh.test.mjs`、`bash scripts/acceptance/check-suite.sh`、
      `node scripts/acceptance/run.mjs --check`、validate（钉 `@1.12.0`）+ docs-check 全绿。
- [ ] 3.4 节点 2 记录按 `proposal.md` 五态表填写。
