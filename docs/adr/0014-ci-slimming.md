# ADR 0014: 远端 CI 瘦身——只留便宜且确定的检查，visual 整库断言与 perf 判红归本地

- 状态: superseded by ADR-0017
- 日期: 2026-12-15
- 角色: Alex Lee（裁决），AI agent（起草）

## 先看这里：这份文档定什么

远端 CI 每个批次要多等约 60 分钟，红灯大多不是代码问题。本文把 CI 里最慢、最不可信的两块移走：`visual.yml` 不再跑整库 Playwright 结构断言，`perf.yml` 的阈值比较不再让 run 变红。完整视觉断言与性能判定只在本地 `scripts/gate.sh` 跑。

## 裁决记录

- 2026-12-15 Alex 阅读 CI 价值分析后选方案 A，原话：「采纳 A」。

## Context

依据：2026-12-07 至 2026-12-15 的 200 次 GitHub Actions run（`gh run list` 与失败 run 日志）。

- 时长：`visual` 成功 run 中位约 60 分钟，几乎全部花在单步「结构 / 计算属性断言」上。CI 不置 `LUMIR_VISUAL_LANE`，整库约 2100–2400 条用例以 1 个 worker 串行。`rust` 中位约 3.5 分钟，`perf` 约 6 分钟，`docs-check` 不到 1 分钟。
- 红灯构成（12 次非成功）：`visual` 3 次在第 1273 / 1489 条用例处中途结束，日志无任何 ✘、无 Playwright 汇总行，与代码无关；`perf` 4 次是 `keypress-to-paint` 在共享托管 runner 上读数翻倍判「相对回归」，属环境噪声；2 次为取消；2–3 次可能是真问题（12-13 两个 visual 用例重试后仍失败，之后由一次 fix 提交改写断言；12-09 docs-check 一条 node:test 失败）。
- 同期多次手动重跑 visual，说明 CI 红灯已不被信任。
- 本地 `scripts/gate.sh visual` 是 CI visual 的超集（并行跑道 + 像素比对）。

## Decision

1. `visual.yml` 只保留秒级到分钟级的确定性步骤：套件隔离断言与入口参数自测、前端构建、`pnpm test`、`tests/visual` 的 tsc。删除 Playwright 浏览器安装、浏览器构建自证、整库结构断言与失败制品上传。
2. `perf.yml` 照常测量、上传 artifact、推进滚动基线；阈值比较步骤置 `continue-on-error`，超阈只留 `::error::` 注解与 `gate-status.json`，不让 run 变红。夹具测试（node:test）照旧阻塞。
3. `rust.yml` 与 `docs-check.yml` 不变。`visual.yml` 的 runner 由 `macos-26` 改为 `ubuntu-latest`：不跑浏览器后不再需要 macOS 渲染环境，首轮实测 job 约 2.5 分钟、排队 macOS runner 约 10 分钟。
4. 远端 CI 的角色收窄为「干净 checkout 下可构建、确定性检查全绿」的第二信号；视觉行为与性能的判定以本地 `scripts/gate.sh` 为准。ADR 0004 中「人不 review 代码时唯一防线是 CI 硬门禁」一句，在视觉整库断言与性能判红两处由本地门禁承接。
5. CI 观察者纪律保留：仍须看到每条 workflow 终态。分诊时先判断红灯类别（代码失败 / 环境截断 / 取消），环境类重跑一次并在报告里注明，不当作代码失败修。

## Consequences

- 批次的远端等待从约 60 分钟降到约 10 分钟以内（以 `perf` 的 release 构建为上界）。
- 失去的覆盖：干净环境下的 Playwright 结构断言与 CI 侧性能拒合。若 agent 跳过本地 `gate.sh visual` / perf，远端不再兜底。
- `perf` 的超阈读数仍可在 artifact 与注解里追溯，但没人会被它挡住，需靠本地 perf 档发现回归。

## Revisit 条件

- 出现一次「本地 gate 全绿、合入后才发现的视觉结构回归或性能回归」，即重评是否把对应检查（可分片、可选 runner）放回 CI。
- 获得固定规格的自托管 runner 时，重评 perf 判红回到 CI。
