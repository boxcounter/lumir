## MODIFIED Requirements

### Requirement: 性能测量总约定

CI SHALL 为 ADR 0002 第 6 条性能合同的四个数字（冷启动 <300ms、keypress-to-paint <16ms、打开 1MB Markdown <100ms、常驻内存 phys_footprint 合计 <150MB；常驻内存一项 2027-01-01 经 ADR 0019 由 <200MB 改定）各自测量并产出数值，测量环境固定为 `macos-15` runner（Apple Silicon）上的 release 构建；其他环境的读数 MUST NOT 直接对阈值。每项指标 SHALL 产出含全部原始样本的 JSON artifact（schema 见 docs/specs/perf-measurement.md「总约定 · 采样统计口径」），统计量由统一的统计库计算，各测量脚本 MUST NOT 自造统计口径。相对回归模式（冷启动、keypress-to-paint）的门禁比较值 SHALL 取 median；绝对模式的打开 1MB Markdown SHALL 取 nearest-rank p95，常驻内存例外取 max（理由见「常驻内存测量」requirement）。

#### Scenario: CI 产出四项指标数值

- **WHEN** 触发 `perf.yml` 工作流（`src/**`、`src-tauri/**`、`scripts/perf/**`、`tests/perf/**` 变更或手动 dispatch）
- **THEN** 四项指标各自产出 `.local/perf/<metric>.json`，含全部原始样本与 median/p95/max/min/mean，整目录作为 artifact 上传保留 30 天

#### Scenario: 本地读数不对阈值

- **WHEN** 在开发机本地运行任一测量脚本
- **THEN** 读数可用于观察与调试，但不得作为性能合同达标与否的判定依据

### Requirement: 常驻内存测量

常驻内存 SHALL 定义为 app 全进程树的 **phys_footprint 合计**（含按基线差集规则归因的 `com.apple.WebKit.*` XPC 进程；每个样本对同一组被归因进程逐 pid 取 `footprint` 读数求和，2027-01-01 由 RSS 合计改为此口径），「常驻」为 ready 信号后 idle 10 秒进入采样窗口，取 5 个样本，细节见 docs/specs/perf-measurement.md 第 4 节。**外来 WKWebView 客户端判别（2026-11-28）**：差集候选只有同时满足「`lstart` 晚于 app 启动 + max(3s, ready+1s)」与「kill app 后 5s 仍存活」才判为外来，从门禁合计、RSS 诊断合计与 helper 计数中剔除并落 `foreignHelperPids` / `foreignHelpers` 诊断；早到但存活判污染（不洗绿），late 但随 app 退出照常计数；分类/扣减/stale 等待 MUST 按 `pid + lstart` 身份对匹配（pid 复用不得误扣/误等），`lstart` 解析失败 MUST 无条件判污染；`maxHelpers=3` 与门禁阈值 MUST NOT 因此放宽。门禁比较值 SHALL 取 max（内存是峰值敏感指标，p95 会漏掉单调爬升——这是 p95 总约定的唯一例外）。RSS 合计 SHALL 照常计算并落进结果 meta（`rssSamples` 与逐进程 `rssKB` / `footprintBytes`），只作诊断、MUST NOT 参与门禁：RSS 含 shared pages 重复计数、读数系统性偏高，且同版本跨次差 10–13MB，而 phys_footprint 同版本跨次差 ≤1MB。任一被归因进程取不到 footprint 读数（`footprint` 命令不可用、失败或漏报该 pid）时，该样本 SHALL 判不可测（`footprint-unavailable`），与 0 读数同路径整轮丢弃、重测，连续两轮不可测则不写结果文件；MUST NOT 静默回退为 RSS 读数或把缺失进程按 0 计入门禁值。本口径修订属测量方法学修订（docs/specs/perf-measurement.md 第 4 节预授权），MUST NOT 占用 ADR 0002 的一次性数字校准额度。**CI 门禁阈值（2027-01-01）SHALL 为 150MB**（`tests/perf/thresholds.json` 的 `resident-memory.threshold`，footprint 口径），依据为本机 master footprint 合计 max 约 127–128MB。**合同值与门禁阈值 SHALL 为同一个数、同一口径**：ADR 0002 §6 的常驻内存合同值 2027-01-01 经 ADR 0019 改为 phys_footprint 合计 <150MB，artifact 的 `contract` 字段 SHALL 记 150，门禁判据记在 `.local/perf/gate-status.json`；二者 MUST NOT 再分叉，改其一须同批改另一。

#### Scenario: WebKit XPC 进程归因

- **WHEN** 采样常驻内存
- **THEN** 被归因进程 = app 的 ppid 子孙进程 ∪（当前 `com.apple.WebKit.*` 进程 − 启动前基线快照），门禁样本值为这组进程的 phys_footprint 合计

#### Scenario: 外部 WKWebView 客户端在测量窗口内启动

- **WHEN** 测量窗口内出现非本 app 的 WebKit helper（晚于 earlyWindow 创建、且 app 被杀后仍存活）
- **THEN** 其 footprint、RSS 与 helper 计数被剔除，pid/lstart/comm 落进 `foreignHelpers` 诊断；本 app 的 helper 计数与集合稳定性照常判定，`maxHelpers=3` 不变
- **AND** 若外来 helper 在 earlyWindow 内出现且存活（无法判别归属），整轮 SHALL 判污染（`helper-survived-app`），不得静默剔除
- **AND** 若 helper 的 `lstart` 解析失败（时间证据不可用），无论其是否存活，整轮 SHALL 判污染（`helper-lstart-unparsable`），不得静默剔除

#### Scenario: 取不到 footprint 读数判不可测

- **WHEN** 某个样本里有被归因进程取不到 phys_footprint 读数（`footprint` 命令缺失、失败或漏报该 pid）
- **THEN** 该样本判 `footprint-unavailable`，整轮丢弃并重测；连续两轮不可测以 `reason=unmeasurable` 非零退出、不写 `resident-memory.json`，读数 MUST NOT 回退为 RSS

#### Scenario: 峰值敏感指标取 max

- **WHEN** 内存采样窗口内 5 个样本存在单调爬升
- **THEN** 门禁取 max 而非 p95，爬升不被分位数掩盖

### Requirement: 门禁模式与一次性校准

阈值门禁 SHALL 以 `tests/perf/thresholds.json` 的 `enforce: true` 启用拒合，CI 门禁 SHALL 分两种模式（2026-09-05 一次性校准结论 + 2026-09-18 M174 判据修正，ADR 0002 第 6 条）：**绝对模式**（打开 1MB 文件、常驻内存）超阈即 CI 红、拒合；**相对回归模式**（冷启动、keypress-to-paint）以滚动基线比较——本次门禁值与基线值取同一指标的同一统计量（冷启动为 median，keypress-to-paint 为快模态中位数 `fastMedian`，见「keypress-to-paint 测量」），基线取该指标最近 10 次 master 门禁值的 median（经 `actions/cache` 持久化），回退超**该指标容忍线**即 CI 红、拒合。容忍线 SHALL 为 `max(该指标 maxRegressionPct, 窗口高侧散布 × spreadHeadroom)`（默认 40% 与 1.2，`keypress-to-paint` 为 60%）；基线历史条数不足 `minRuns`（默认 5）时该指标 SHALL 降级为 `::warning::` 不拒合，仅超 `outlierMultiplier` 倍（默认 3）的量级异常仍拒合。基线 SHALL 逐指标独立推进：判据取 `check-thresholds.mjs` 落盘的 `.local/perf/gate-status.json`，该指标判 `fail` 且 `enforce: true` 时其历史不动（warn-only 档不拒合任何读数，该档下照常推进），且写回条件 MUST NOT 以「整体 run 是否全绿」为准（M174 修掉该冻结死锁）；PR 与 workflow_dispatch 只读基线。基线历史的统计口径与当前门禁口径不一致时 SHALL 跳过比较（`::warning::`，不拒合）并以新口径重建。基线缺失时 SHALL 输出 `::warning::` 并跳过该项相对比较、不拒合；enforce 下任一指标本次结果文件缺失或不可读 SHALL exit 1 拒合（缺数据即红）。口径细节见 docs/specs/perf-measurement.md「相对回归门禁」一节。一次性校准额度已于 2026-09-05 使用（依据：CI 两次全量实测重指标噪声 3-4 倍、轻指标几乎一致），此后 MUST NOT 再次使用；M174 与 2026-12-15 keypress-to-paint 统计量修正均属门禁统计口径修正，2027-01-01 常驻内存改 phys_footprint 口径属测量方法学修订，均不占用校准额度；同日 ADR 0019 把常驻内存合同值改为 phys_footprint 合计 <150MB，属裁决者经 supersede ADR 直接改合同数字，同样不占用、也不恢复校准额度。**合同数字与门禁阈值的关系**：冷启动 <300ms、keypress-to-paint <16ms、打开 1MB 文件 <100ms 三项合同值未改动；常驻内存的合同值与门禁阈值已合一，同为 phys_footprint 合计 150MB（ADR 0019 取代 ADR 0002 §6 的 200MB；见「常驻内存测量」）。M0 空壳阶段的绝对值 MUST NOT 作为达标判定，仅用于该次校准。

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

#### Scenario: 常驻内存门禁阈值 150MB（footprint 口径）

- **WHEN** `resident-memory` 的 max 读数（phys_footprint 合计）< 150MB
- **THEN** 该项通过；≥ 150MB 即超阈拒合，RSS 合计再高也不参与判定

#### Scenario: 基线缺失不拒合

- **WHEN** 基线文件不存在或该指标无历史（首次运行、cache 丢失重建期）
- **THEN** CI 输出 `::warning::` 并跳过该项相对比较，不阻塞合并，由下一次 master 成功 run 重建基线

#### Scenario: 结果缺失拒合

- **WHEN** `enforce: true` 下任一指标的本次结果文件缺失或不可读
- **THEN** `check-thresholds.mjs` exit 1，CI 红（缺数据即红，不得静默跳过）
