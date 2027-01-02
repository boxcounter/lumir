## ADDED Requirements

### Requirement: 100k 密集有序列表后台回调预算测量

列表后台组扫描的负载预算 SHALL 作为本地性能端点测量，端点细节见 docs/specs/perf-measurement.md 第 6 节。它不是 ADR 0002 §6 的合同数字，MUST NOT 占用或恢复一次性校准额度；只在本地 `scripts/gate.sh all` 判定，MUST NOT 进 `tests/perf/thresholds.json` 与 `check-thresholds.mjs`（判据只在端点本身判一次）。fixture SHALL 为端点内确定性生成的 10 万行紧凑有序列表（`1. z` … `99999. z`，末行源码字面 `999999999. [x] z`）。端点 SHALL 在 release 前端产物 + Playwright chromium + `tauri-stub` 下打开该 fixture 3 轮，每轮记录每个 `delay === 16` 的 `setTimeout` 回调自身的执行耗时；3 轮样本合并后的 nearest-rank p95 MUST < 60ms（2026-09-16 Alex 裁决的预算，迁入性能档时数值与语义不变）。同一次运行内 SHALL 另判三条正确性：每轮样本数 > 190；滚到文末后末项显示编号为 `100000.[x]`（按 docs/specs/lists.md N1，源码字面不参与）；编辑器文档与 fixture 逐字一致。任一不满足即判红。入口 SHALL 先等 1 分钟负载低于 3.0（最长 20 分钟，等不到照样测量并记录负载），单 worker 串行执行，排在其余性能测量之后；端口被占 SHALL 拒跑。读数 SHALL 先落盘 `.local/perf/dense-list-100k-callbacks.json`（总约定 schema，`contract` 记 60，meta 含负载读数）再判预算，开跑前 SHALL 删除上一次的结果文件。读数是 Blink 下的后台切片开销下界，MUST NOT 当作打开 10 万行文档的端到端耗时引用。

#### Scenario: 预算内且末端编号正确判绿

- **WHEN** 3 轮 16ms 回调样本合并 p95 < 60ms，每轮样本数 > 190，末项显示 `100000.[x]`，文档逐字一致
- **THEN** `perf-dense-list` 判 PASS，读数与负载写进 `.local/perf/dense-list-100k-callbacks.json`

#### Scenario: 超预算判红且读数留档

- **WHEN** 合并 p95 ≥ 60ms
- **THEN** `perf-dense-list` 判 FAIL，结果文件照常写出本次样本

#### Scenario: 负载等不下来照样测量

- **WHEN** 20 分钟内 1 分钟负载始终 ≥ 3.0
- **THEN** 端点打 `::warning::` 后照样测量，跑前跑后的 1/5/15 分钟负载记进日志与结果 meta，判据不变
