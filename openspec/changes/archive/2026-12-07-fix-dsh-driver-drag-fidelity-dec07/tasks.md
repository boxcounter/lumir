# Tasks: fix-dsh-driver-drag-fidelity-dec07

## 1. 诊断探针（真机窗口 11:32–13:25 内）

- [x] 1.1 在 DSH 驱动下逐步重放 39 的拖拽步骤，每步取 AX + 截图；记录拖拽落点处的 AX 元素、窗口 `AXMain` / focused 读数、
      拖拽前后 `window_bounds`。证据 `.local/acceptance/2026-12-07-dsh-drag-probe/`。
- [x] 1.2 逐一证伪候选假设：H1 落点 / H2 窗口 key / H3 shim 前序状态 / H4 CGEvent 相位 **全部不成立**；
      追加的「DSH CUA helper 拦截」假设也**不成立**（停 helper 后 Phase A 仍 Δ=(0,0)）。
- [x] 1.3 结论写进 `design.md`：不是 shim 缺陷、不是 helper（两条均已证伪且读数落盘）；**产品侧在本环境无法判定——无证据指向产品缺陷，但未排除**；
      不是 `lib/**` 判定语义；是本机当前环境下合成鼠标拖拽不触发原生窗口拖拽，**是否全局现象未验证**（Safari 对照未落盘），根因未定。

## 2. 修法

- [ ] 2.1 按 1.3 的结论修 shim——**放弃理由**：1.3 的结论是「不是 shim 缺陷」，无可修对象。
- [ ] 2.2 `WINDOW_CHANGED` 有界重试 + 反向必红——**放弃理由**：本轮时间全部用在坐实根因上，未做；
      建议另立项（与 AX 读 `-25201` 同档：4 次 × 400ms），见 `design.md`「后续」第 4 条。

## 3. 验证

- [ ] 3.1 39 与 159 各复跑 3 次——**放弃理由**：本环境 39 恒 Δ=(0,0)，复跑不能作为验收读数；159 的重试方案未实施，无可验对象。
- [ ] 3.2 core 批复跑——**放弃理由**：本 change 无代码改动，core 批读数与 `fix-stale-acceptance-oracles-dec06` 的 35 PASS + 2 FAIL 相同，不因本 change 变化。证据 `.local/acceptance/2026-12-07-stale-oracles/run2/core-batch/summary.md`。
- [x] 3.3 轻量校验全绿（见 `proposal.md` 五态表的 machine PASS 行）。
- [x] 3.4 节点 2 记录按 `proposal.md` 五态表填写。
