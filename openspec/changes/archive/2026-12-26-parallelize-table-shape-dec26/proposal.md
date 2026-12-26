# Proposal: 只并行表格选区的独立生成样本

- 日期：2026-12-26
- 节点 1：Alex 对先减少重复验证、再核对复用边界、最后优化浏览器调度的安排回复「好，我赞同你的判断，请你按照你设想的这个优先级来安排，谢谢」。只调整本地测试调度，不调整产品和放行标准。

## Why

四次历史整档中，并行段的末尾均是同一份表格选区文件的 WebKit 样本。该组每个用例独立构造文档、页面和预期值，不用截图或耗时作通过依据。按文件串行时，末尾其他工作进程没有可领取的样本。

## What Changes

仅在现有 parallel 段让这组属性样本独立排队。两个浏览器各自保留原来的测试、取样步长、帧等待、断言和超时。其余组、单跑、串行回退和并发上限不变。

## Non-goals

不更改指纹判定、缓存、像素基线、重试策略、CI 触发路径、产品代码或原生验收范围。不能仅以局部速度推算整档收益。

## Impact

开发工具，零产品行为变更。主仓证据目录 `.local/reports/visual-reuse-20261226.cIXfhk/`：`tails.json`、`pair-results.log`、`pilot-diff.log`。两引擎各 35 项，隔离试验通过项目及名称逐项对照。整档独立验证后再决定保留。

## 节点 2：归档记录

### 归档前对账

机器 + 独立评审放行。批准范围见节点 1；非作者评审在 `1d3e93f863f71226ab97eb9d99fe8dbefbdc5643` 给出 clean / merge。五项任务完成。证据根为主仓 `.local/reports/visual-reuse-20261226.cIXfhk/`，独立评审摘要见 `review.md`。

| 状态 | 值 | 依据 |
|---|---|---|
| implemented | 是 | `1d3e93f863f71226ab97eb9d99fe8dbefbdc5643`，只改变既有并行段的生成样本调度及相应说明 |
| released | 否 | 本批不打包 |
| machine PASS | 是 | `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0（`gate-verified.log`）。原中断不计。 |
| native PASS | 不适用 | 仅测试调度，未更改产品或原生执行 |
| archived | 是（仅本地） | `26e1d21a0df985da8802220735ec643defe10afb`，`--archived` 审计 PASS |

前后完整浏览器记录按跑道、引擎、文件、标题、状态逐条相同，含 3,701 项实际通过和 23 个原有跳过项。视觉回归步骤由 1,782 秒降至 1,646 秒（`case-parity.json`、`steps/visual-regression.log`）。不改变复用或重试判据。

本项无规格增量。`queue.log`：全库检查了其他 4 份增量、1 条 MODIFIED 和 51 段，没有静默丢段；本项在队列中唯一，严格校验 39 项全部通过。

### 归档后审计

- 本地提交 `26e1d21a0df985da8802220735ec643defe10afb`：`Change 'parallelize-table-shape-dec26' archived as '2026-12-26-parallelize-table-shape-dec26'.`。
- `openspec-archive: 归档后修链 0 处（扫过 2 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 842 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 2026-12-26 17:20:23 +0800，`openspec-archive-check: PASS（openspec/changes/archive/2026-12-26-parallelize-table-shape-dec26 没有 specs/ 增量，无需对账）`，退出码 0。日志见上述目录的 `move.log` 与 `audit.log`。未合并、推送或发布。
