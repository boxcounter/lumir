# Proposal: 常驻内存合同值改为 phys_footprint 合计 <150MB，与门禁合一

- Change ID: resident-memory-contract-footprint-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：批准依据

Alex 2027-01-01 原话：「好，目标改成Footprint 150MB」。

适用范围：ADR 0002 §6 的常驻内存合同值由「<200MB（未写口径，历史按 RSS 合计测量）」改为「phys_footprint 合计 <150MB」，与现行 CI 门禁（footprint 合计 150MB，change `resident-memory-footprint-jan01` 已归档）合为一个数、一把尺子。其余三项合同值（冷启动 <300ms、keypress-to-paint <16ms、打开 1MB Markdown <100ms）不动。

落地形式：按 [ADR 生命周期流程](../../../../docs/process/adr-lifecycle.md)「改变 Decision 仍须另立 supersede ADR」，新立 [ADR 0019](../../../../docs/adr/0019-resident-memory-footprint-contract.md)，只取代 ADR 0002 §6 的常驻内存一项；ADR 0002 保持 accepted，§6 该条就地加注（先例：同节 2026-10-03 ADR 0008 加注）。

## Why

- **200MB 没有可靠依据**：2026-09-05 的「约 110MB 校准值」是空白页读数。那次 perf 构建没带 `custom-protocol`，窗口没加载页面（[perf-measurement 方法学](../../../../docs/specs/perf-measurement.md) §4「2026-12-31 拆账结论」）。
- **合同与门禁是两把尺子**：合同按 RSS 口径写 200MB，门禁按 phys_footprint 判 150MB。RSS 同版本跨次差 10–13MB，footprint ≤1MB。
- **读数**：本机 master footprint 合计 max 约 127–131MB；CI runner（`macos-15`）82.68MB（perf run 53078070687）。

## What Changes

- **ADR**：新增 ADR 0019；ADR 0002 §6 常驻内存一条加注；`docs/adr/README.md` 索引加 0019 行，0002 状态列写「accepted（§6 常驻内存一项经 0019 取代）」。
- **perf-measurement living spec**（MODIFIED ×3）：「性能测量总约定」「常驻内存测量」「门禁模式与一次性校准」里凡写 200MB 合同或「合同值不动」处改为合同与门禁合一（150MB）。场景名都不含 200MB，不需换名。
- **Purpose**：Purpose 不是 requirement，不进 delta。按既有做法（例如 change `add-cron-conversational-registration` 的「Purpose 工具集手改」）在归档提交里手改 Purpose 第 5 行的「常驻内存 <200MB」，并记入归档记录。
- **测量脚本**：`scripts/perf/memory.mjs` 结果的 `contract` 字段 200 → 150（导出常量 `CONTRACT_MB`），测量逻辑不变。
- **引用面**：把「常驻内存 <200MB」当现行合同引用的文档与注释改为新值；历史叙述保留并标历史。

## Non-goals

- 不改其余三项合同值，不改门禁阈值 150MB，不改测量逻辑、归因与污染护栏。
- 不改历史记录：ADR 0008 的实测叙述、`docs/design-parity-contract/**`、`openspec/changes/archive/**`。
- 不占用、也不恢复 ADR 0002 的一次性校准额度（已于 2026-09-05 用尽）。这次是裁决者直接改合同数字，也不属 perf-measurement §4 预授权的测量方法学修订。

## Impact

- 影响的 specs：perf-measurement（MODIFIED ×3；Purpose 归档时手改）。零产品行为变化。
- 影响的代码：`scripts/perf/memory.mjs`、`scripts/perf/memory.test.mjs`、`scripts/perf/check-thresholds.test.mjs`；注释 `tests/perf/thresholds.json`、`.github/workflows/perf.yml`、`src/image-viewer.ts`。
- 影响的文档：ADR 0002 / 0005 / 0019 / README、`openspec/project.md`、`docs/specs/perf-measurement.md`、`docs/specs/foundation-markdown.md`、`docs/specs/harness-composer.md`、`docs/process/openspec-workflow.md`、`docs/backlog.md`。
- 内存读数不变：只改 `contract` 字段与文档，门禁比较的是 `threshold` 与 max，因此本 change 不跑 gate all。

## 节点 2：归档记录

机器 + 独立评审放行（openspec-workflow「节点 2」五要件）。

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01「好，目标改成Footprint 150MB」。ADR 写法按 `docs/process/adr-lifecycle.md` 第 21、23 行由编排方裁定：新立 ADR 0019，只取代 ADR 0002 §6 常驻内存一项。
2. 独立 reviewer：非作者两轮，r1、r2 均 clean / merge，末轮绑定 tip 68db9d5f（主仓 `.local/reviews/resident-memory-contract-footprint-jan01-r1.md`、`-r2.md`）。
3. tasks：全部勾选（1.6 在归档提交内完成）。
4. 门禁：见下表。
5. 规格对账：archive-check 门禁模式 PASS（3 条 MODIFIED，对比 31 段）；`validate --all --strict` PASS；归档跟踪队列恰一条。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 806829f6（分支 tip 68db9d5f） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | e96a52ba 工作区 quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0（`gate-quick-lead.log`）；合并后 master quick 同结果、退出码 0（`gate-quick-master-merged.log`）；日志在主仓 `.local/missions/memory-contract-footprint-jan01/` |
| native PASS | 不适用 | 只改文档与测量脚本 contract 字段，无真机行为项 |
| archived | 是 | 归档提交 0f683ae7；`--archived` PASS（2027-01-01） |

**归档后**

- 归档提交：0f683ae7（含 living spec Purpose 第 5 行手改：新合同值，并给 250MB 门禁 follow-up 句加历史标注）。
- 包装器输出：`perf-measurement` `~ 3 modified`；`归档后修链 3 处`（proposal 内三条链接加深一层）；`openspec-links: PASS`；`openspec-archive: lumir skill 无变化`。
- `--archived`：PASS，2027-01-01。
