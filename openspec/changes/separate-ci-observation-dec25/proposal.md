# Proposal: 分离 CI 观察责任与非阻塞等待

- Change ID: separate-ci-observation-dec25
- 日期: 2026-12-25
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 节点 1：Alex 第一次先采纳「保留观察责任，解除不必要的等待依赖」的原则，具体口径留待综合诊断；第三阶段汇报后回复「采纳你的建议。」。收尾按动作分层试行，不建新平台。

## Why

现行入口规则与批次收尾清单要求看到每条 workflow 的终态才算批次完成。`perf` 的排队与重试因此挡住无关工作。2026-12-16 至 12-25 的 225 次 push 工作流（104 个提交）里，51 组可配对提交中 46 组 `perf` 较晚结束；51 组相对最后一条非 `perf` 检查的非负额外等待，中位为 2 分 34 秒，第 90 百分位晚 18 分 36 秒；15 个最终失败里 9 个没有分到运行器。按工作流名称归类会同时错判构建失败与排队故障。

## What Changes

零行为流程变更，不改产品代码、workflow、门禁脚本。

- 新增 `docs/adr/0017-ci-observation.md`，取代 ADR 0014：全量承接其 Decision 1–4，只改原第 5 条收尾口径；0014 状态改为 superseded，README 索引补 0017。
- `AGENTS.md`：只改「CI 观察者」条。
- `docs/process/openspec-workflow.md`：只改批次收尾清单里的 CI 一项。
- `tests/visual/README.md`：把仍写着「CI 跑结构断言、上传 diff 制品」的句子改准为 ADR 0014 之后的事实，历史口径显式标注。

## Non-goals

不改 workflow；不新建运行服务或定时器；不放宽本地门禁、独立评审、正式发布条件（`release.md` 不动）和实质检查；只在有可靠接手者时异步，没有则保持待确认。不改 `release.md` 与 `perf-measurement.md`。

## Impact

无 capability 的 spec 增量，因此没有 `specs/` 目录。仅文档与流程口径。

## 节点 2：归档记录

**试行中，未归档。** 2026-12-26 核对。以下证据位置均相对主仓。

| 状态 | 结论与证据 |
|---|---|
| implemented | 是。观察责任和等待分界以 ADR 0017 为准；`f60e9390` 引入，统计分母修订见 `72442e33`，裁决经过与回放记录修订见 `ea8972d4`。评审记录：`.local/reports/data-safety-20261225.irbYtI/独立评审与反例.md`。 |
| released | 不适用，流程规则不是产品功能。 |
| machine PASS | 是，限本地。主线快照只叠加独立的文档与检查修复及观察规则，`bash scripts/docs-check.sh` 与严格规格校验均退出 0，35 项规格与变更通过。见 `.local/reports/governance-gates-20261226.FpjPPi/release.log`。 |
| native PASS | 不适用，此变更不改变产品行为。 |
| archived | 否，本次不归档。 |

历史与模拟回放：`.local/reports/data-safety-20261225.irbYtI/CI回放.md` 记录六类情形及一次明确接手。仅证明该次会话内有回执、能送达；没有据此声称真实新推送运行过、跨会话有常驻接手者或已节省固定时长。后续推送仍由推送方逐项核终态，缺证保持待确认，正式发布标准不变。
