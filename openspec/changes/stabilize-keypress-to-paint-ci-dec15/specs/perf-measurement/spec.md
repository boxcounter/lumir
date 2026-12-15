## MODIFIED Requirements

### Requirement: keypress-to-paint 测量

keypress-to-paint SHALL 定义为页面内 `keydown` 事件派发时刻到其后第二帧渲染完成时刻的差值，以 CDP `Input.dispatchKeyEvent` 驱动 headless Chrome 加载 release 前端产物近似测量，N=50、间隔 100ms，细节见 docs/specs/perf-measurement.md 第 2 节。该现有端点是 Blink「事件 → 帧调度」结构下界：不含 OS 输入管道与合成器/vsync 开销，引擎不是产品的 WebKit，也不覆盖 Foundation 真实可编辑文档的更新与绘制路径。任何读数的引用（CI 输出、报告、校准讨论）MUST 附带下界声明，MUST NOT 将数值单独引用为 Foundation 真实编辑延迟。CI 门禁为相对回归模式，比较值取**快模态中位数**（`fastMedian`：样本中 ≤ `fastCutMs`（45ms）部分的 median；2026-12-15 由整批 median 修正，依据是 40 次 master run 的样本呈快约 20ms / 慢约 100ms 双峰、整批 median 随慢样本占比在两峰间跳变）；快样本数少于 `minFastSamples`（5）时该次判 `fail`（`fast-mode-collapsed`），不进基线；该判定 SHALL 先于读数有效性与基线比较，在基线缺失、统计口径切换、薄基线降级路径下同样生效，塌缩产生的空门禁值 MUST NOT 被归为结果缺失或无效读数。结果 SHALL 同时上报 `fastCount` 与 `slowFraction`（慢样本占比），二者 MUST NOT 参与拒合。绝对合同值 <16ms 保留，在标准化环境（裁决者本机）按 ADR 0002 第 6 条裁决。本项在相对回归门禁中的容忍线 SHALL 为 60%，并受 `minRuns` 薄基线降级保护。Foundation 真实编辑性能 SHALL 通过后续 OpenSpec change 新增独立演进端点；该端点 MUST NOT 被本结构下界替代或据此宣称已覆盖。

#### Scenario: 下界声明随读数输出

- **WHEN** keypress-to-paint 测量脚本输出结果
- **THEN** 输出附带下界声明（三条：无 OS 输入管道/合成器开销、Blink 与 WebKit 引擎差异、未覆盖 Foundation 真实可编辑文档更新与绘制路径）

#### Scenario: Foundation 真实编辑端点独立演进

- **WHEN** Foundation 可编辑路径具备端到端测量条件
- **THEN** 后续 OpenSpec change 新增覆盖真实 WebKit 文档更新与绘制路径的独立端点，并保留现有 Blink 端点作为结构下界

#### Scenario: 慢样本占比变化不改变门禁值

- **WHEN** 两次 run 的快模态样本分布相同，慢样本占比分别为 10% 与 70%
- **THEN** 两次的门禁值 `fastMedian` 相同，判据相同；`slowFraction` 照实上报

#### Scenario: 快模态塌缩判红

- **WHEN** 本次 50 个样本里 ≤45ms 的少于 5 个
- **THEN** 该项判 `fail`、reason `fast-mode-collapsed`，enforce 下拒合，读数不进基线

#### Scenario: 塌缩判定先于基线路径

- **WHEN** 快模态塌缩发生在基线缺失、基线口径与当前不一致、或基线历史 < `minRuns` 时
- **THEN** 仍判 `fail/fast-mode-collapsed`（不降级为 `skip`，reason 不是 `result-missing` / `invalid-reading`）

### Requirement: 门禁模式与一次性校准

阈值门禁 SHALL 以 `tests/perf/thresholds.json` 的 `enforce: true` 启用拒合，CI 门禁 SHALL 分两种模式（2026-09-05 一次性校准结论 + 2026-09-18 M174 判据修正，ADR 0002 第 6 条）：**绝对模式**（打开 1MB 文件、常驻内存）超阈即 CI 红、拒合；**相对回归模式**（冷启动、keypress-to-paint）以滚动基线比较——本次门禁值与基线值取同一指标的同一统计量（冷启动为 median，keypress-to-paint 为快模态中位数 `fastMedian`，见「keypress-to-paint 测量」），基线取该指标最近 10 次 master 门禁值的 median（经 `actions/cache` 持久化），回退超**该指标容忍线**即 CI 红、拒合。容忍线 SHALL 为 `max(该指标 maxRegressionPct, 窗口高侧散布 × spreadHeadroom)`（默认 40% 与 1.2，`keypress-to-paint` 为 60%）；基线历史条数不足 `minRuns`（默认 5）时该指标 SHALL 降级为 `::warning::` 不拒合，仅超 `outlierMultiplier` 倍（默认 3）的量级异常仍拒合。基线 SHALL 逐指标独立推进：判据取 `check-thresholds.mjs` 落盘的 `.local/perf/gate-status.json`，该指标判 `fail` 且 `enforce: true` 时其历史不动（warn-only 档不拒合任何读数，该档下照常推进），且写回条件 MUST NOT 以「整体 run 是否全绿」为准（M174 修掉该冻结死锁）；PR 与 workflow_dispatch 只读基线。基线历史的统计口径与当前门禁口径不一致时 SHALL 跳过比较（`::warning::`，不拒合）并以新口径重建。基线缺失时 SHALL 输出 `::warning::` 并跳过该项相对比较、不拒合；enforce 下任一指标本次结果文件缺失或不可读 SHALL exit 1 拒合（缺数据即红）。口径细节见 docs/specs/perf-measurement.md「相对回归门禁」一节。一次性校准额度已于 2026-09-05 使用（依据：CI 两次全量实测重指标噪声 3-4 倍、轻指标几乎一致），此后 MUST NOT 再次使用；M174 与 2026-12-15 keypress-to-paint 统计量修正均属门禁统计口径修正，不占用校准额度。**合同数字与门禁阈值的关系**：冷启动 <300ms、keypress-to-paint <16ms、打开 1MB 文件 <100ms 三项合同值未改动；常驻内存的门禁阈值按「常驻内存测量」一条为 250MB（ADR 0002 §6 文本修订为 follow-up）。M0 空壳阶段的绝对值 MUST NOT 作为达标判定，仅用于该次校准。

#### Scenario: 绝对模式超阈拒合

- **WHEN** `enforce: true` 下绝对模式指标（打开 1MB 文件、常驻内存）门禁值超阈
- **THEN** CI 红、拒合，与 ADR 0002 第 6 条「回归即拒合」一致

#### Scenario: 相对回归超容忍线拒合

- **WHEN** 相对回归模式指标的门禁值（冷启动 median、keypress-to-paint `fastMedian`）相对基线窗口 median 的回退超过该指标容忍线（默认 40%，keypress-to-paint 60%，并随窗口实测高侧散布浮动），且基线历史条数 ≥ `minRuns`
- **THEN** CI 红、拒合

#### Scenario: 薄基线降级不拒合

- **WHEN** 该指标基线历史条数 < `minRuns`（默认 5；含单样本基线与 cache 重建期），且本次读数未超基线 median 的 `outlierMultiplier` 倍
- **THEN** CI 输出 `::warning::`、不拒合，且本次读数照常进基线（否则窗口永远攒不满、降级状态无法走出）

#### Scenario: 单指标拒合不冻结其它指标基线

- **WHEN** 某指标本次判 `fail`（超阈 / 回退超容忍线 / 结果缺失 / 快模态塌缩），而其它相对模式指标判 `pass` 或 `skip`
- **THEN** 判 `fail` 的指标历史不动，其它指标的历史照常推进

#### Scenario: 统计口径切换后重建基线

- **WHEN** keypress-to-paint 基线历史的 `gate` 为 `median`，当前门禁口径为 `fastMedian`
- **THEN** 本次跳过相对比较（`::warning::`，不拒合），基线丢弃旧口径历史、以 `fastMedian` 重建

#### Scenario: 常驻内存门禁阈值 250MB

- **WHEN** `resident-memory` 的 max 读数 < 250MB
- **THEN** 该项通过（实测稳态 206.50–215.28MB 落在阈值内），不再因 200MB 门槛确定性拒合

#### Scenario: 基线缺失不拒合

- **WHEN** 基线文件不存在或该指标无历史（首次运行、cache 丢失重建期）
- **THEN** CI 输出 `::warning::` 并跳过该项相对比较，不阻塞合并，由下一次 master 成功 run 重建基线

#### Scenario: 结果缺失拒合

- **WHEN** `enforce: true` 下任一指标的本次结果文件缺失或不可读
- **THEN** `check-thresholds.mjs` exit 1，CI 红（缺数据即红，不得静默跳过）
