# ADR 0019: 常驻内存合同改为 phys_footprint 合计 <150MB

- 状态: accepted（Alex Lee 2027-01-01 批准，原话见 Context；只取代 ADR 0002 §6 的常驻内存一项）
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Context

[ADR 0002](0002-technical-route.md) §6 锁定四个性能合同数字，其中常驻内存为「<200MB」。这一条有两个问题：

- **没写口径**。历史上按全进程树 RSS 合计测量。RSS 把多进程共享的页面各算一次，读数偏高；同一版本跨次差 10–13MB。
- **200MB 没有可靠依据**。2026-09-05 一次性校准时记下的「约 110MB」是空白页读数：那次 perf 构建没带 `custom-protocol` feature（后续提交才加上），窗口没加载页面。拆账记录见 [perf-measurement 方法学](../specs/perf-measurement.md) §4「2026-12-31 拆账结论」。

2027-01-01，常驻内存的 CI 门禁已按测量方法学修订改为 phys_footprint 合计、阈值 150MB（OpenSpec change `resident-memory-footprint-jan01`，已归档）。于是合同（RSS 口径 200MB）与门禁（footprint 口径 150MB）用的是两把尺子、两个数。

读数（phys_footprint 合计的 max）：

| 环境 | 读数 | 出处 |
|---|---|---|
| 裁决者本机，master | 约 127–131MB | perf-measurement §4「口径修订（2027-01-01）」 |
| CI `macos-15` runner | 82.68MB | perf 工作流 run 53078070687 |

同一版本 phys_footprint 合计跨次差 ≤1MB。

Alex 2027-01-01 原话：「好，目标改成Footprint 150MB」。

## Decision

1. ADR 0002 §6 的常驻内存合同值改为 **app 全进程树 phys_footprint 合计 <150MB**。测量端点、进程归因与采样口径以 [perf-measurement 方法学](../specs/perf-measurement.md) §4 为准。
2. 合同值与 CI 门禁阈值（`tests/perf/thresholds.json` 的 `resident-memory.threshold`）是同一个数、同一把尺子。perf 结果文件的 `contract` 字段记 150。
3. 只改这一项。冷启动 <300ms、keypress-to-paint <16ms、打开 1MB Markdown <100ms 三项不变，ADR 0002 其余条款不变。

## Consequences

### 正面

- 合同可直接对账门禁：CI 判红即违约，不再有「合同 ≠ 门禁」的分叉说明。
- 口径写进合同。phys_footprint 跨次噪声 ≤1MB，150MB 相对本机约 131MB 的读数留约 15% 余量。

### 代价与风险

- 本机余量只有约 19MB。再加一个常驻的 CodeMirror 实例或急加载的大依赖，就可能越线。
- **性质**：这是裁决者直接改合同数字，Alex 原话即批准依据。它不是 ADR 0002 的一次性校准（额度已于 2026-09-05 用尽），也不属 perf-measurement §4 预授权的测量方法学修订。它不恢复、也不占用校准额度。
- CI runner 的 footprint 读数（82.68MB）比本机（131MB）低约 48MB，原因是机器差异（本机多一个 WebKit GPU 进程，见 perf-measurement §4 拆账结论；那里的「约 40MB」是 RSS 口径）。所以 CI 绿不代表本机也在 150MB 内。

## Revisit 条件

- 产品形态变化使单窗口单 webview 的前提不再成立（多窗口 / 多 webview，对应 perf-measurement §4 的 `maxHelpers` 不变量）→ 重新论证合同值。
- 本机读数持续逼近 150MB，且拆账证明增长来自必需功能而非可省项 → 提交拆账与取舍，由 Alex 再裁。
- macOS 的 `footprint` 工具不再可用或口径变化 → 按 perf-measurement 方法学修订取数，并复核本合同的数值。
