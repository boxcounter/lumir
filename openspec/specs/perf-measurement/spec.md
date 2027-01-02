# perf-measurement Specification

## Purpose

为 ADR 0002 第 6 条性能合同的四个数字（冷启动 <300ms、keypress-to-paint <16ms、打开 1MB Markdown <100ms、常驻内存 phys_footprint 合计 <150MB，该项 2027-01-01 经 [ADR 0019](../../../docs/adr/0019-resident-memory-footprint-contract.md) 由 <200MB 改定）定义测量方法学与 CI 门禁口径。各 requirement 的完整方法学定义（端点、工具链、采样口径、fixture 规格的逐条细节）以 [docs/specs/perf-measurement.md](../../../docs/specs/perf-measurement.md) 为权威文本；本 spec 在 requirement 级别引用对应小节，不复制全文。首个 capability 基线，由 change `add-perf-measurement-methodology` 归档并入（2026-09-05，归档时含 M13 一次性校准后的门禁口径）。**2026-11-28 外来 helper 判别修正**（Alex 裁决的内存测量修复；未走 change 提案，与 M174 同例）：常驻内存的差集归因新增「late + app 退出后存活」双证据剔除外部 WKWebView 客户端，`maxHelpers=3` 与门禁阈值不动，详见「常驻内存测量」requirement。**2026-09-18 M174 判据修正**（未走 change 提案，与 2026-09-05 的 M37/M38 口径修正同例）：相对回归的容忍线逐指标化并随窗口散布浮动、新增 `minRuns` 薄基线降级、基线改逐指标推进（修掉「整轮全绿才写」的冻结死锁）；其中常驻内存的 **CI 门禁阈值**由 200MB 改为 **250MB**（见「常驻内存测量」requirement），该条改动了 ADR 0002 §6 的数字之一，ADR 文本修订登记为 follow-up（历史：此 follow-up 已于 2027-01-01 由 ADR 0019 办完，门禁与合同同为 phys_footprint 合计 150MB）。

## Requirements

### Requirement: 性能测量总约定

CI SHALL 为 ADR 0002 第 6 条性能合同的四个数字（冷启动 <300ms、keypress-to-paint <16ms、打开 1MB Markdown <100ms、常驻内存 phys_footprint 合计 <150MB；常驻内存一项 2027-01-01 经 ADR 0019 由 <200MB 改定）各自测量并产出数值，测量环境固定为 `macos-15` runner（Apple Silicon）上的 release 构建；本地 `scripts/gate.sh all` 用独立本机历史判定回归，其他环境的读数 MUST NOT 混入该历史或直接作为产品合同达标证明。每项指标 SHALL 产出含全部原始样本的 JSON artifact（schema 见 docs/specs/perf-measurement.md「总约定」），统计量由统一的统计库计算，各测量脚本 MUST NOT 自造统计口径。相对回归模式（冷启动、keypress-to-paint）的门禁比较值 SHALL 分别取 median 与 fastMedian；绝对模式的打开 1MB Markdown SHALL 取 nearest-rank p95，常驻内存例外取 max（理由见「常驻内存测量」requirement）。

#### Scenario: CI 产出四项指标数值

- **WHEN** 触发 `perf.yml` 工作流（每夜定时或手动 dispatch；推送与 PR 的适用夹具由 `rust.yml` 承接）
- **THEN** 四项指标各自产出 `.local/perf/<metric>.json`，含全部原始样本与 median/p95/max/min/mean，整目录作为 artifact 上传保留 30 天

#### Scenario: 本地诊断读数不证明合同达标

- **WHEN** 在开发机上单独运行诊断采样脚本
- **THEN** 读数可用于观察与调试，但不得作为性能合同达标与否的判定依据

### Requirement: 冷启动测量

冷启动 SHALL 以 harness wall time 为主口径（门禁用）：从 spawn app 二进制之前到 stdout 出现 `LUMIR_READY ` 前缀行；app 自报的 setup 耗时为辅助口径（归因用），端点细节见 docs/specs/perf-measurement.md 第 1 节。采样 SHALL 为 1 次 warm-up（丢弃）+ N=20 次正式样本，每次均为全新进程；N MUST NOT 小于 20（nearest-rank p95 在 N=20 时截去最高 1 个样本，N=10 时退化为 max）。CI 门禁为相对回归模式，比较值取正式样本的 median（见「门禁模式与一次性校准」requirement）；绝对合同值 <300ms 保留，在标准化环境（裁决者本机）按 ADR 0002 第 6 条裁决。

#### Scenario: 正式样本排除首轮一次性开销

- **WHEN** 冷启动测量运行
- **THEN** 首轮（含 dyld 绑定、TCC 授权检查等一次性开销）仅作 warm-up 丢弃，CI 相对回归门禁取后续 20 次全新进程样本的 median；p95 仍随 artifact 上报并用于标准化环境的合同裁决与分布观察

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

### Requirement: 打开 1MB Markdown 文件测量

打开 1MB 文件的现有端点 SHALL 保持占位口径：从 `fs.readFile` 开始到文件内容完成 UTF-8 解码，纯磁盘 IO + 解码，不含 Rust core 文件读取、Markdown 解析、CodeMirror 装载或首帧渲染；N=50、page cache 热，细节见 docs/specs/perf-measurement.md 第 3 节。该读数只是 IO/解码结构下界，MUST NOT 单独引用为 Foundation 真实首屏打开性能。fixture SHALL 为恰好 1,048,576 字节（1 MiB）的确定性 Markdown 文件并提交入库，内容 MUST 只能通过确定性再生成器变更，以保证历史读数可比较。Foundation 真实首屏性能 SHALL 通过后续 OpenSpec change 新增独立演进端点「打开请求发出 → 文档在编辑器完成首帧渲染」；现有端点继续保留为 IO/解码下界，不以未来端点替换。

#### Scenario: fixture 确定性

- **WHEN** 运行 fixture 再生成器
- **THEN** 输出与库内 `tests/perf/fixtures/markdown-1mb.md` 字节级一致，恰好 1,048,576 字节

#### Scenario: Foundation 真实首屏端点独立演进

- **WHEN** Foundation 真实打开路径具备端到端测量条件
- **THEN** 后续 OpenSpec change 新增含 Rust core 读取、解析、CodeMirror 装载与首帧渲染的独立端点，并保留现有 open-file 端点作为 IO/解码结构下界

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

阈值脚本 SHALL 按 `tests/perf/thresholds.json` 的 `enforce: true` 返回失败，由本地 `all` 档阻塞放行；远端阈值步骤仅观察，不阻塞推送。比较 SHALL 分两种模式（2026-09-05 一次性校准结论 + 2026-09-18 M174 判据修正，ADR 0002 第 6 条）：**绝对模式**（打开 1MB 文件、常驻内存）超阈即 本地阈值门禁失败、拒合；**相对回归模式**（冷启动、keypress-to-paint）以滚动基线比较——本次门禁值与基线值取同一指标的同一统计量（冷启动为 median，keypress-to-paint 为快模态中位数 `fastMedian`，见「keypress-to-paint 测量」），基线取该指标最近 10 次 master 门禁值的 median（经 `actions/cache` 持久化），回退超**该指标容忍线**即 本地阈值门禁失败、拒合。容忍线 SHALL 为 `max(该指标 maxRegressionPct, 窗口高侧散布 × spreadHeadroom)`（默认 40% 与 1.2，`keypress-to-paint` 为 60%）；基线历史条数不足 `minRuns`（默认 5）时该指标 SHALL 降级为 `::warning::` 不拒合，仅超 `outlierMultiplier` 倍（默认 3）的量级异常仍拒合。基线 SHALL 逐指标独立推进：判据取 `check-thresholds.mjs` 落盘的 `.local/perf/gate-status.json`，该指标判 `fail` 且 `enforce: true` 时其历史不动（warn-only 档不拒合任何读数，该档下照常推进），且写回条件 MUST NOT 以「整体 run 是否全绿」为准（M174 修掉该冻结死锁）；PR 与 workflow_dispatch 只读基线。基线历史的统计口径与当前门禁口径不一致时 SHALL 跳过比较（`::warning::`，不拒合）并以新口径重建。基线缺失时 SHALL 输出 `::warning::` 并跳过该项相对比较、不拒合；enforce 下任一指标本次结果文件缺失或不可读 SHALL exit 1 拒合（缺数据即红）。口径细节见 docs/specs/perf-measurement.md「相对回归门禁」一节。一次性校准额度已于 2026-09-05 使用（依据：CI 两次全量实测重指标噪声 3-4 倍、轻指标几乎一致），此后 MUST NOT 再次使用；M174 与 2026-12-15 keypress-to-paint 统计量修正均属门禁统计口径修正，2027-01-01 常驻内存改 phys_footprint 口径属测量方法学修订，均不占用校准额度；同日 ADR 0019 把常驻内存合同值改为 phys_footprint 合计 <150MB，属裁决者经 supersede ADR 直接改合同数字，同样不占用、也不恢复校准额度。**合同数字与门禁阈值的关系**：冷启动 <300ms、keypress-to-paint <16ms、打开 1MB 文件 <100ms 三项合同值未改动；常驻内存的合同值与门禁阈值已合一，同为 phys_footprint 合计 150MB（ADR 0019 取代 ADR 0002 §6 的 200MB；见「常驻内存测量」）。M0 空壳阶段的绝对值 MUST NOT 作为达标判定，仅用于该次校准。

#### Scenario: 绝对模式超阈拒合

- **WHEN** `enforce: true` 下绝对模式指标（打开 1MB 文件、常驻内存）门禁值超阈
- **THEN** 本地阈值门禁失败、拒合，与 ADR 0002 第 6 条「回归即拒合」一致

#### Scenario: 相对回归超容忍线拒合

- **WHEN** 相对回归模式指标的门禁值（冷启动 median、keypress-to-paint `fastMedian`）相对基线窗口 median 的回退超过该指标容忍线（默认 40%，keypress-to-paint 60%，并随窗口实测高侧散布浮动），且基线历史条数 ≥ `minRuns`
- **THEN** 本地阈值门禁失败、拒合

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
- **THEN** CI 输出 `::warning::` 并跳过该项相对比较，不阻塞合并，由下一次主线有效测量 重建基线

#### Scenario: 结果缺失拒合

- **WHEN** `enforce: true` 下任一指标的本次结果文件缺失或不可读
- **THEN** `check-thresholds.mjs` exit 1，本地门禁失败（缺数据即红，不得静默跳过）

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
