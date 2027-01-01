# Proposal: 常驻内存门禁改用 phys_footprint 口径，阈值 150MB

- Change ID: resident-memory-footprint-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：批准依据

Alex 2027-01-01 原话：「同意换footprint，门禁设置为150M」。

适用范围只有一件：常驻内存门禁的样本值从「被归因进程的 RSS 合计」改为「同一组进程的 phys_footprint 合计」，门禁阈值 250MB → 150MB。ADR 0002 的 200MB 合同值不动，artifact 的 `contract` 字段照旧记 200。`docs/specs/perf-measurement.md` §4 已预授权此类修订（「允许以 OpenSpec 循环将口径修订为 phys_footprint——这属于测量方法学修订，不属于 ADR 0002 的一次性数字校准」）。

## Why

RSS 合计做门禁有两个问题，都有实测（证据目录 `.local/reports/resident-memory-dec31/`，探针逐进程同时记 RSS 与 phys_footprint）：

- **噪声大**：同一版本 RSS 合计跨次差 10–13MB；phys_footprint 合计跨次差 ≤1MB。
- **系统性偏高**：RSS 把多进程共享的页面各算一次。master（拆账修复合并后）本机 RSS 合计 max 约 226–229MB，同一组进程的 footprint 合计 max 约 127–128MB。

门禁用 footprint 后，同样的余量可以定得更紧：150MB 相对 128MB 留约 17% 余量，与 250MB 对当时 RSS 稳态的余量同量级。

## What Changes

- **门禁样本值**（perf-measurement「常驻内存测量」）：每个样本对同一组被归因进程（外来 helper 剔除规则不变，按 pid+lstart 身份）一次调用 `footprint -f bytes --noCategories -p …` 取 phys_footprint 求和，作为门禁样本值；max 照旧。
- **RSS 改为诊断**：RSS 合计照常算，落进结果 meta（`rssSamples`、逐进程 `rssKB` / `footprintBytes`），不参与门禁。日志的 `memory sample` 行原样保留 RSS 数与进程数，行尾追加 footprint 门禁值。
- **取不到读数 fail-closed**：任一被归因进程拿不到 footprint（命令不存在 / 失败 / 漏报 pid）⇒ 该样本判不可测（`footprint-unavailable`），走既有「不可测」路径（整轮丢弃、重测 1 次、仍不可测则不写结果文件），不回退 RSS。
- **阈值**（perf-measurement「门禁模式与一次性校准」）：`tests/perf/thresholds.json` 的 resident-memory 阈值 150，注明口径；check-thresholds 照旧读 max。该 requirement 的场景「常驻内存门禁阈值 250MB」换名为 150MB 版本。

## Non-goals

- 不改 ADR 0002（含 200MB 合同值）、不改 artifact 的 `contract` 字段。
- 不改其它三项指标、不改归因 / 外来 helper 判别 / 污染护栏的规则。
- 不改 `.github/workflows/perf.yml` 的逻辑。

## Impact

- 影响的 specs：perf-measurement（「常驻内存测量」MODIFIED；「门禁模式与一次性校准」因场景换名走 RENAMED → REMOVED → ADDED，正文只改 250MB 两处与一句性质声明）。零产品行为变化。
- 影响的代码：`scripts/perf/memory.mjs`、`scripts/perf/memory.test.mjs`、`tests/perf/thresholds.json`、`docs/specs/perf-measurement.md`。
- 关联约束：ADR 0002 §6 性能合同（常驻内存 200MB 不动）。
- 采样开销：footprint 一次取全部被归因进程，本机实测 4 个 pid 约 56ms，不改变 2s 采样节奏。
- CI：`macos-15` runner 需自带 `/usr/bin/footprint`（macOS 系统自带工具，本机有；**runner 上有无尚未在 CI 验证**）。若 runner 上缺失或取不到读数：`memory.mjs` 两轮不可测，以 `reason=unmeasurable` 退出码 1、不写 `resident-memory.json`；`perf.yml` 的内存步骤没有 `continue-on-error`，该步骤红、perf job 失败；随后阈值比较步骤（`continue-on-error`）记 `result-missing`。合并后第一次 perf run 即验证点（观察项）。

## 读数（本机，同一夹具）

| 版本 | 口径 | max |
|---|---|---|
| master（修前口径） | RSS 合计 | 226–229MB（既有证据） |
| master（修前口径） | footprint 合计 | 127–128MB（既有探针） |
| 本 change | footprint 合计（门禁） | 131.08MB（样本 131.08 / 126.03 / 118.89 / 118.88 / 118.88） |
| 本 change | RSS 合计（诊断） | 236.69MB |

## 节点 2：归档记录

机器 + 独立评审放行（openspec-workflow「节点 2」五要件）。

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01「同意换footprint，门禁设置为150M」。
2. 独立 reviewer：非作者 reviewer 两轮：r1 changes-requested → r2 clean / merge，绑定 tip f53ad916（主仓 `.local/reviews/resident-memory-footprint-jan01-r1.md`、`-r2.md`）。
3. tasks：全部勾选。
4. 门禁与真机：见下表 machine PASS / native PASS。
5. 规格对账：`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`validate --all --strict` PASS；归档跟踪队列恰一条（docs-check）。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 8d50ad09（分支 tip f53ad916） |
| released | 否 | 本批不打包 |
| machine PASS | 是 | gate all at 49a9b9c9：`GATE RESULT: 26/26 PASS（SKIP 0，沿用 0）` 退出码 0（主仓 `.local/reports/resident-memory-footprint-jan01/gate-all.log`）；f53ad916 quick `GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）` 退出码 0（`gate-quick-r2b.log`）；远端 perf success，CI runner 上 footprint 可用，读数 max 82.68MB < 150（run 53078070687），docs-check success（run 53078070744） |
| native PASS | 不适用 | 测量脚本口径修订，无真机行为项 |
| archived | 是 | 归档提交 0d41a7a0；`--archived` PASS（2027-01-01） |

**归档后**

- 归档提交：0d41a7a0。
- 包装器输出：`perf-measurement`：`+ 1 added` / `~ 1 modified` / `- 1 removed` / `→ 1 renamed`；`归档后修链 0 处`；`openspec-links: PASS`；`openspec-archive: lumir skill 无变化`。
- `--archived`：`openspec-archive-check: PASS（…：2 条 MODIFIED，对比 24 段；人工恢复 0 段，声明认领 0 段）`，2027-01-01。
