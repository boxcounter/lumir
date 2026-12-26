# Proposal: 性能检查只启动本次成功构建的 Lumir

- 日期：2026-12-26
- 节点 1：沿用已裁决的产物归属与证据真实性原则；纠正本地门禁已复现的路径错配，不改变性能合同或正式放行标准。

## Why

本地完整门禁允许 Cargo 把 release 程序写在自定义目录，冷启动和内存脚本却只读默认目录。如果旧程序还在，就可能测到另一份构建。前端或后端构建失败后继续调用测量器也有同一风险。

## What Changes

本地完整门禁从 Cargo 本轮输出取本项目唯一的 Lumir 程序路径。构建成功后显式传给两个测量器；失败、无产物或归属不明则拒绝继续该轮性能测量，保留错误状态。直接调用测量脚本时仍默认使用标准目录。

## Non-goals

不启用共享构建、不引入服务或依赖。不改用户功能、采样方法、阈值、CI 通过标准、权限和真实桌面操作要求。

## Impact

本地完整门禁与原性能隔离测试。合成程序验证路径交接和失败传播，不代表当前 Lumir 完整性能通过。

## 节点 2：归档记录

本地合成证据（相对主仓 `.local/reports/perf-build-20261226.W6CQAs/`）：两个测量器在修前均选择旧程序（`old-consumers.log`），修后均进入指定路径（`new-consumers.log`）。`orchestration.log` 以真实 Cargo 和只记录参数的测量替身验证四种目标路径；前端失败、没有产物以及 Cargo 已输出路径后非零退出都未进入测量或阈值比较。

独立评审补查：若把路径选择器替换成“退出 0 但不输出路径”的故障副本，修前五项测量与比较全跳过却返回成功（`before-silent.log`）。门禁现在先核实产物路径非空。同一反例退出 1，四种正常路径和另三种失败条件的行为保持不变（`after.log`）。这是刻意注入的工具异常，不代表历史实测曾受影响。

本地实际 release 构建只验证了选出的路径，没有启动产品。正式性能、原生验收与放行不能由这些对照替代。

### 本地候选核对（2026-12-26）

| 状态 | 证据（路径相对主仓） |
|---|---|
| implemented | `424666cf` 和 `6906b8c1`，本地完整门禁取 Cargo 本次实际产物，路径为空时也失败。 |
| released | 否：本批不打包，不更改主线。 |
| machine PASS | `.local/reports/perf-build-20261226.W6CQAs/final-quick.log`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0。另有四条正常路径与四个中止条件的合成对照。 |
| native PASS | 不适用：本变更验证路径传递和失败传播，不修改采集合同；合成启动不属于真实产品测量。 |
| archived | 否：待本次放行与提交后审计。 |

### 归档前放行核对（2026-12-26）

- 机器 + 独立评审放行，限本地工具。方案依据见节点 1。本项在测试重编保护之后独立核对，消费的是本轮 release 构建返回的程序；不改变性能口径。两项均无产品规格增量或原生交互，不替其他活动提案放行。
- 节点 1 依据：`AGENTS.md`「可自决清单」允许修正有复现且不改产品设定的确定性缺陷；`docs/specs/perf-measurement.md`「前端构建」要求测量 release 产物。选择旧程序违背测量对象约定，本次只修正交接，不改阈值或授权。
- 独立评审：非作者 `assert-audit27` 在 `d71e77bb37bb2075e91a535fe36998f73018eb71` 的结论为 clean / merge。各自 5/5 个归档前任务已完成；提交后审计另记在下方，不计作前置证据。
- 主仓证据目录 `.local/reports/engineering-close-20261226.TpCUOU/`：`review.md`、`prearchive.log`（`bash scripts/gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）`，退出码 0）、`prearchive-steps/openspec-validate.log`（严格校验 40 项通过）。
- `snapshot-review.log`：全库归档前检查 PASS，4 份增量、1 条 MODIFIED、51 段无静默丢失；两项已完成变更在队列各有唯一条目。本项为零增量，不把其他提案的四份规格算到本项。

### 归档后审计

- 本地归档提交 `f755532d04982b4795fc2a0f6aead33413c69a8f`。包装器输出：`Task status: ✓ Complete`，`Change 'bind-perf-to-build-dec26' archived as '2026-12-26-bind-perf-to-build-dec26'.`。本项为无规格增量的开发工具，未更改现行产品规格。
- `openspec-archive: 归档后修链 0 处（扫过 2 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- archived：是，仅本地分支。2026-12-26 14:01:03 +0800，`openspec-archive-check: PASS（openspec/changes/archive/2026-12-26-bind-perf-to-build-dec26 没有 specs/ 增量，无需对账）`，退出码 0。日志见上列主仓证据目录的 `archive-1.log`、`audit-1.log`。未合并、推送或发布。
