# Spec: 性能测量方法学（perf-measurement）

- 状态: accepted（随 OpenSpec 首个全循环归档生效；change-id `add-perf-measurement-methodology`，capability `perf-measurement`）
- 日期: 2026-09-05
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上游依据: ADR 0002 第 6 条（性能合同四个数字，测量方法学委托 M0 定义）、ADR 0004 第 1 条（M0 出口：四项指标全部在 CI 被测量并产出数值）与第 4 条（本 spec 为 OpenSpec 首个全循环验证对象）、评审 finding `.tower/comms/findings/20260904-reviewer-executability-bug-ci.md`（四数字测量缺口清单）

## 总约定

### 门禁口径与校准条款

- ADR 0002 第 6 条只锁定数字与阈值：冷启动 <300ms、keypress-to-paint <16ms、打开 1MB Markdown <100ms、常驻内存 phys_footprint 合计 <150MB（常驻内存一项 2027-01-01 经 [ADR 0019](../adr/0019-resident-memory-footprint-contract.md) 由未写口径的 <200MB 改定）。本 spec 定义这四个数字的**测量端点、工具链、采样口径、fixture 规格**。
- **空壳 app 阶段（M0）的绝对值不代表达标**：keypress-to-paint 以 headless 注入近似测量，是下界；打开 1MB 文件以占位 fixture 计时。M0 末的一次性校准已于 2026-09-05 使用（修订 ADR 0002，仅此一次，额度已用尽），校准结论见下条。
- **CI 门禁分两种模式**（校准结论，ADR 0002 第 6 条）：
  - **相对回归**（冷启动、keypress-to-paint）：CI runner 对这两项重指标的实测噪声达 3-4 倍（两次全量实测冷启动 p95 284ms vs 809ms、keypress-to-paint p95 70ms vs 255ms），绝对阈值在 CI 上不可执行。CI 门禁用滚动基线相对回归（口径见「相对回归门禁」一节）；绝对合同值（<300ms、<16ms）保留，在标准化环境（裁决者本机）按 ADR 0002 第 6 条既有口径裁决。
  - **绝对阈值**（打开 1MB 文件 <100ms、常驻内存 phys_footprint 合计 <150MB）：两项轻指标 CI 两次实测几乎一致（约 2.6ms、约 110MB；后者是 2026-09-05 的 RSS 空白页读数，不可作基线，见 §4「2026-12-31 拆账结论」），噪声未淹没信号，保持 CI 绝对阈值门禁，超阈即拒合。**常驻内存的合同值与门禁阈值已合一（2027-01-01）**：门禁 2027-01-01 改用 phys_footprint 口径、阈值 150MB（`tests/perf/thresholds.json`，change `resident-memory-footprint-jan01`）；同日 Alex 把合同值也改为 phys_footprint 合计 <150MB（[ADR 0019](../adr/0019-resident-memory-footprint-contract.md)）。历史：2026-09-18 M174 曾把 RSS 口径的门禁阈值改为 250MB（当时 9 次 master run 稳定落在 206.50–215.28MB），当时合同（200MB）与门禁分叉。依据、余量与性质声明见 §4。
- **门禁已启用拒合**：`tests/perf/thresholds.json` 的 `enforce` 为 `true`；超阈（绝对模式）或回退超**该指标容忍线**（相对模式；默认 40%、`keypress-to-paint` 60%，并随基线窗口实测散布浮动，见「相对回归门禁」一节）即 CI 红。enforce 后任一指标的本次结果文件缺失或不可读同样拒合（exit 1，缺数据即红，不得静默跳过）。
- **性质声明（2026-09-18 M174）——与 2026-09-05 口径修正的范式对照，须分清两类**：
  - **同类**（沿用第 41 行的范式，仅改 CI 判据口径、不动 ADR 0002 合同数字，不占用 ADR 0002 的一次性校准额度）：相对回归的容忍线逐指标化与随窗口散布浮动、基线样本下限 `minRuns`、基线推进逐指标解耦。
  - **不同类**（M174 新增，如实标注；**历史，分叉已于 2027-01-01 由 ADR 0019 消除**）：常驻内存的 CI 门禁阈值 200→250MB **改动了 ADR 0002 §6 的数字之一**。它是按实测稳态做的阈值修订（不是重新校准：未做标准化环境测量、未改 ADR 文件），但 **ADR 0002 §6 的文本因此需要修订**。本 spec 与 `thresholds.json` 已标出该分叉，ADR 文本修订登记为 follow-up；在修订落地前，常驻内存一项上「ADR 0002 合同值（200MB）」≠「CI 门禁阈值（M174 时为 RSS 口径 250MB；2027-01-01 起为 phys_footprint 口径 150MB，量纲已不同，见 §4）」，且 artifact 的 `contract` 字段仍记 200MB、门禁阈值记在 `.local/perf/gate-status.json`。（以上为当时状态。2027-01-01 起合同值与门禁同为 phys_footprint 合计 150MB，`contract` 字段记 150。）
  - **另一类（2027-01-01）**：常驻内存门禁由 RSS 合计改为 phys_footprint 合计、阈值 250→150MB，属**测量方法学修订**（§4「口径缺陷声明」预授权），不是合同校准，不占一次性校准额度；该修订本身没有动合同值。
  - **合同值改定（2027-01-01，[ADR 0019](../adr/0019-resident-memory-footprint-contract.md)）**：Alex 原话「好，目标改成Footprint 150MB」。常驻内存合同值由未写口径的 <200MB（历史按 RSS 合计测量）改为 phys_footprint 合计 <150MB，与门禁阈值合为一个数、一把尺子。性质：裁决者直接改合同数字，经 supersede ADR 落地；不是一次性校准（额度仍为已用尽），也不属 §4 预授权的测量方法学修订。其余三项合同值不动。
- 判定口径（门禁比较值的统计量，按模式区分）：
  - **绝对模式**（打开 1MB 文件）：该次运行的 **p95**；常驻内存取 max（样本值为 phys_footprint 合计，见 §4）。
  - **相对回归模式**（冷启动、keypress-to-paint）：该次运行的 **median**（2026-09-05 口径修正，修正前为 p95；证据与声明见「相对回归门禁」一节）。
  - 其余统计量随 artifact 全量上报，用于观察分布。ADR 0002 合同值在标准化环境（裁决者本机）的裁决口径不受此修正影响。

### 运行环境

- CI runner：`macos-15`（Apple Silicon，arm64）。四个数字仅在此环境定义；本地或其他机型的读数不可直接对阈值。
- 前端构建：release 口径（`pnpm build` 产物 + `cargo build --release`）。
- 本地 `scripts/gate.sh all` 只在两段构建均成功后测量。冷启动和内存共用 Cargo 本轮报告的唯一主程序绝对路径（`--binary`）；没有明确产物时构建检查失败，不读取旧程序或旧读数。单独执行测量脚本及 CI 未传参时仍使用 `src-tauri/target/release/lumir`。
- Node：>= 22.4（脚本使用内置全局 `WebSocket`，无新增 npm 依赖）。
- **Lumir app 启动隔离（本地与 CI 同一缺省口径）**：`cold-start.mjs` 与 `memory.mjs` 经 `lib/app-isolation.mjs` 为每次脚本运行创建唯一的临时 `HOME` / `XDG_CONFIG_HOME`，写入固定合成配置（`version=1`、`editor.mode=md`、无 `last_vault`），缺省不创建也不恢复任何 vault。两者不得继承宿主 `~/.config/lumir`、真实 vault 或调用方预设的 `XDG_CONFIG_HOME`；结束后清理临时目录。CI 不再依赖「hosted runner 恰好无历史」这一隐式前提，本地 `gate all` 与独立脚本调用也走同一入口。`memory.mjs` 的显式 `PERF_MEM_PANES=0|1|2` 变体保留，结果仍写独立的 `resident-memory-pane{0,1,2}.json`；1/2 只恢复合成 vault。
- **不启动 Lumir app 的两项**：keypress 只加载 `dist/` 且使用一次性 Chrome profile；open-file 只读入库的 1 MiB 合成 fixture，均不读取 Lumir 配置或 vault。

### 采样统计口径

- 每项指标产出 `.local/perf/<metric>.json`，schema：
  `{"metric": string, "unit": "ms"|"MB", "contract": number, "samples": number[], "median": number, "p95": number, "max": number, "min": number, "mean": number, "meta": object}`。
  `samples` 保留全部原始样本，供校准期复核分布形状；统计量由 `scripts/perf/lib/stats.mjs` 统一计算，各脚本不得自造。
- p95 采用 nearest-rank 法：`sort(samples)[ceil(0.95 * N) - 1]`。

### 相对回归门禁（冷启动、keypress-to-paint）

- **基线来源**：仅 master 分支 push 触发的 perf workflow 写基线（PR 与 workflow_dispatch 只读不写）。写回条件是 `if: always() && push && master`（2026-09-18 M174 由 `success()` 改），**是否推进逐指标裁决**：`check-thresholds.mjs` 把逐指标判据落盘到 `.local/perf/gate-status.json`（`pass`/`fail`/`skip` + 判据明细），`update-baseline.mjs` 只把「该指标判据非 `fail` 且本次读数可读」的条目追加进滚动基线文件 `.local/perf/baseline/baseline.json`，再经 `actions/cache` 持久化（cache key `perf-baseline-<run_id>`，`restore-keys: perf-baseline-` 前缀匹配取最近一次）。判据文件缺失或该指标在判据里没有条目 → fail-closed：一条都不推进。
- **比较方法**（2026-09-05 统计口径修正 + 2026-09-18 M174 修正）：对相对模式指标，本次门禁值取当次运行的 **median**（keypress-to-paint 自 2026-12-15 取快模态中位数 `fastMedian`，口径见 §2「采样口径」；快模态塌缩先于本节所有基线路径判 `fail`）；基线值取基线文件该指标**最近 10 次**（滚动窗口）master 门禁值的 **median**——历史条目存的本身就是各次 master 运行的 median，基线值即 median of medians。回退幅度 = `(value - baseline) / baseline`，**超过该指标容忍线即拒合**。容忍线（M174）= `max(该指标 maxRegressionPct, 窗口高侧散布 × spreadHeadroom)`，「窗口高侧散布」= `(窗口 max − 窗口 median) / 窗口 median`：
  - `maxRegressionPct` 默认 40%（M37 依据见下条），`keypress-to-paint` 逐指标取 60%（M174 依据见其证据链）；`spreadHeadroom` 默认 1.2。
  - 浮动项只松不紧，且**只在窗口自身已含高端读数时生效**：按同一子集穷举法，k≥minRuns=5 的窗口高侧散布上界是 **57.9%**（窗口 22.35/26.75/33.70/33.90/53.20，median 33.70）×1.2 = **69.4% > 60%**，该窗口下容忍线会被抬到配置值以上；而完整 9 条窗口是 33.7%×1.2 = 40.4%、S3b 那个低端紧致角落窗口是 18.1%×1.2 = 21.7%，两者低于 60%、浮动项在那两处惰性。它是针对 runner 抖动量级的护栏：抖动变大时容忍线自动抬高、稳定后回落到配置值——静态常数在「噪 runner」与「稳 runner」两种状态下必错一边。
  - **基线样本下限 `minRuns`（默认 5）**：基线历史条数不足时，该指标本次判据**降级为 `::warning::`、不拒合**（判据记 `skip/baseline-thin`，读数照常进基线以走出重建期）。理由见 M174 证据链第 2 条：k 条窗口 median 自身就是散布里的抽样，k=1 时其可能范围等于整条散布。唯一例外：读数超基线 median `outlierMultiplier` 倍（默认 3）时仍拒合且不进基线——稀薄的是精度，不是量级判断力。
  - median + 滚动窗口是为抗 runner 整轮漂移与右尾噪声：3-4 倍噪声表现为整轮漂移和 p95 尾部爆量，median 对两者都稳健；窗口 median 跟随 runner 真实水平漂移，只拒合"显著差于近期常态"的运行。
- **口径修正证据链（M37 调查，17 次 CI run 回放）**：修正前口径为"当次 p95 vs 基线窗口 p95 的 median、容忍 20%"，是结构性误报源——①基线窗口内 4 次绿 run 的 cold-start p95 自身散布 152.4–218.0ms（43%），已超 20% 容忍线；②两次代码逐字节相同（ea9e9e9 与 eac37a0 空 diff）的背靠背 run，cold-start p95 284.4 vs 808.9ms（2.8x 纯 runner 方差）；③连续两次红 run（33955998214、33957248396）的 cold-start median（180.9/195.0ms）≤ 基线 median 199.4ms，仅 p95 尾部越线；④keypress-to-paint 在 9 次 run 中 8 次红，同病因（p95 尾部噪声 vs median 基线混用）；⑤17 次 run 的 runner 镜像完全相同（macos-15-arm64 20260828.587），排除镜像漂移。本机双点同口径测量（M3 Pro，各 30 样本）确认基线绿代码到 master 之间零代码回归（Δmedian +1.7ms）。median 口径 + 40% 容忍线覆盖观测到的 runner 噪声幅度，同时仍能捕获真实回退（构造的 +100% 劣化在回放中仍被拒合）。
- **M174 判据修正证据链（2026-09-18，抽样 9 次 master perf run + 子集穷举）**：① **主因是基线冻结，不是容忍线太紧**——9 次 keypress-to-paint 门禁值 22.35/26.75/33.70/33.90/39.80/42.10/43.55/46.65/53.20ms（median 39.80ms），而当时基线是**单样本** 28.15ms（比 9 次的 median 低 29%），40% 判红线（28.15×1.4 = 39.4ms）因此落在实测散布内部。② 对上述读数穷举「k 条子集的 median」（子集穷举给出的是连续窗口可能范围的**上界**）：k=1 时窗口 median 的可能范围就是整条散布（22.35–53.20ms，2.38 倍），k=3 为 26.75–46.65ms，k=5 起收窄到 33.70–43.55ms——即**单样本「基线」不是水平值，而是散布里的一次抽样**；k<5 时「低端窗口 median + 实测最高读数」可造出 +138%(k=1)/+117%(k=2)/+99%(k=3)/+76%(k=4) 的假回退，这是 `minRuns=5` 的依据。③ **60% 容忍线的算术**：`minRuns=5` 下窗口 median 的最差组合是 33.70ms，与实测最高读数 53.20ms 相距 **+57.9%**，取大于它的最小整十档 60%（静态 40% 在该角落必误报）。④ **灵敏性未被牺牲**：+100% 量级真实劣化（keypress 70ms vs 窗口 median 36.85ms）在 60% 容忍线下仍拒合。⑤ 同期 cold-start 9/9 通过（115–225ms vs 冻结基线 278.54ms）、open-1mb-file 9/9 通过（0.82–5.42ms），故本轮**不动**这两项的阈值与判据。
- **性质声明：本条是门禁实现的统计口径修正，不是 ADR 0002 的合同校准**——合同数字（冷启动 <300ms、keypress-to-paint <16ms）不动，2026-09-05 一次性校准额度已用尽的状态不变，合同值在标准化环境的裁决口径不变；变更的仅是 CI 相对回归门禁用哪个统计量与多大容忍线判断"回退"，以及基线推进的触发条件与逐指标粒度（M174）。常驻内存门禁阈值 200→250MB 属**另一类**（改动了 ADR 0002 §6 的数字之一），声明见总约定「性质声明（2026-09-18 M174）」；2027-01-01 的 phys_footprint 口径修订同样见该节。
- **基线更新规则**：只进不出地追加、按窗口裁剪到最近 10 次；**逐指标独立推进**（M174 起）：某指标判 `fail`（超阈、回退超容忍线、结果缺失、判据缺失）只冻结它自己的历史，不再连带冻结其它指标的基线。2026-09-18 前的口径是「整轮全绿才更新」，而 resident-memory 确定性超阈（M172 抽样 9/9）会让整轮永不 success ⇒ 全部相对基线永久冻结，keypress-to-paint 长期对着单样本基线比较（CI 日志「最近 1 次 master」即此）。`skip`（基线缺失、窗口未满 `minRuns`、统计口径迁移）的读数**照常进基线**——否则窗口永远攒不满、薄基线降级会把自己锁死；只有 `fail` 不进（`enforce: false` 的 warn-only 档不拒合任何读数，故该档下 `fail` 也照常进——进基线的准绳与拒合的准绳是同一条，不在两处各判一次）。cache 因 GitHub 7 天未访问清理而丢失时，由下一次 master run 重建。**统计口径迁移**：基线条目的 `gate` 字段记录历史值的统计口径；与当前门禁 gate 不一致时（如 2026-09-05 修正前遗留的 p95 口径 cache），`check-thresholds.mjs` 跳过相对比较（warning，不拒合），`update-baseline.mjs` 丢弃旧口径历史、以新口径重建——旧条目存的是另一种统计量，混用会让窗口 median 系统性偏离（p95 历史配 median 当前值必出假阴性，反之必出假阳性）。
- **基线缺失处理**：基线文件不存在或该指标无历史（首次运行、cache 丢失重建期）→ `::warning::` 并跳过该项的相对比较，**不拒合**（否则永远无法建立/重建基线）。注意区分：本次**测量结果**缺失（`.local/perf/<metric>.json` 不存在或不可读）在 enforce 下是 exit 1 拒合；基线缺失只是无法比较。
- **基线文件 schema**：`{"metrics": {"<metric>": {"unit": string, "gate": "p95"|"median"|"max", "history": [{"run_id": number, "ts": string, "value": number}, ...]}}}`，`history` 按时间升序、长度 ≤ 窗口；`gate` 必须与 thresholds.json 该指标当前 gate 一致（不一致的处理见「基线更新规则」的口径迁移），`value` 为该次运行的 gate 统计量（相对回归模式即 median）。
- **存储选型 trade-off**：候选二选其一是仓库内 baseline 文件（随 master 提交）。放弃理由：需要 bot identity 提交回 master，引入写权限与并发冲突复杂度，且每次 perf run 污染 git 历史；`actions/cache` 天然跨 run 共享、branch 可读默认分支 cache、无需写权限，代价是 7 天未访问会被清理（可接受，重建成本为一次 master run）与不做强一致并发控制（master 串行 push 下无实际问题）。

### 目录与制品

| 路径 | 内容 |
|---|---|
| `scripts/perf/cold-start.mjs` | 冷启动测量 |
| `scripts/perf/keypress-to-paint.mjs` | keypress-to-paint 测量（headless 注入近似；产品挂载门禁 + 双帧稳定期，纯函数可被机器测试 import，直接执行才跑测量） |
| `scripts/perf/keypress-startup.test.mjs` | 注入起点的机器测试（假页面时序 + `node:vm` 跑页面侧探针：`node --test scripts/perf/keypress-startup.test.mjs`） |
| `scripts/perf/open-file.mjs` | 打开 1MB 文件测量（占位口径） |
| `scripts/perf/memory.mjs` | 常驻内存测量（含归因污染护栏、有界重测与诊断落盘；纯函数可被夹具测试 import，直接执行才跑测量） |
| `scripts/perf/memory.test.mjs` | 常驻内存污染护栏与不可测读数判据的纯函数夹具测试（`node --test scripts/perf/memory.test.mjs`） |
| `scripts/perf/check-thresholds.mjs` | 阈值比较（绝对模式 + 相对回归模式） |
| `scripts/perf/check-thresholds.test.mjs` | 阈值比较读数有效性的黑盒测试（零 / 缺失读数必须 `fail`/`invalid-reading` 且 exit 1，正常读数 pass 且 exit 0） |
| `scripts/perf/lib/stats.mjs` | 统计与结果落盘 |
| `scripts/perf/lib/app-isolation.mjs` | cold-start / memory 共用的每次运行独立 HOME/XDG 与合成配置、可选合成 vault；退出清理 |
| `scripts/perf/isolation.test.mjs` | Lumir 启动环境黑盒隔离测试：假 app 实际读写配置/vault，宿主 canary 被触碰即红 |
| `scripts/perf/update-baseline.mjs` | 滚动基线追加与裁剪（仅 master push 调用，判据取 `gate-status.json`；逐指标推进；无效读数任何 enforce 档都不追加） |
| `scripts/perf/update-baseline.test.mjs` | 基线追加读数有效性的黑盒测试（零 / 缺字段读数不进基线；有效读数在 pass 与 warn-only fail 下照常追加） |
| `tests/perf/fixtures/markdown-1mb.md` | 1MB Markdown fixture（提交入库） |
| `tests/perf/fixtures/gen-fixture.mjs` | fixture 确定性再生成器 |
| `tests/perf/fixtures/memory-contamination-cases.json` | 常驻内存污染判定夹具：11 次 CI 异常形态 + 正常 2/3 helper + 窗口内新增/退出/换人 |
| `tests/perf/thresholds.json` | 阈值、门禁模式、相对回归参数与 enforce 开关 |
| `scripts/perf/dense-list.mjs` | 100k 密集有序列表回调预算的入口（§6）：等负载、端口检查、单 worker 串行调 Playwright |
| `scripts/perf/load-wait.env` | 负载等待常量的唯一真源（阈值 / 采样间隔 / 最长等待），gate.sh 的 IME settle 复核与 §6 共用 |
| `scripts/perf/lib/load-wait.mjs` | 读 `load-wait.env`（读不懂即抛错，不回退默认值） |
| `scripts/perf/load-wait.test.mjs` | 两边取值同一的判据与反向必红（直接列在 gate quick 的 `perf-fixture-tests` 与 perf workflow 夹具 step 的命令行上） |
| `tests/visual/perf/dense-list-callbacks.spec.ts` | §6 的端点本体（采样、落盘、预算与三条正确性判定） |
| `tests/visual/playwright.perf.config.ts` | §6 专用 Playwright 配置（`testDir: ./perf`，与视觉档配置分开） |
| `.local/perf/`（CI artifact） | 四项指标 JSON + 原始样本 + `gate-status.json`（逐指标判据）+ `resident-memory-contaminated.json` / `resident-memory-unmeasurable.json`（连续污染 / 连续不可测时的诊断件，`gateEligible: false`） |
| `.local/perf/gate-status.json`（CI artifact） | `check-thresholds.mjs` 落盘的逐指标判据（`pass`/`fail`/`skip` + 门禁值、基线值、回退%、容忍线、基线条数、理由），供 `update-baseline.mjs` 逐指标裁决 |
| `.local/perf/baseline/baseline.json`（CI cache） | 滚动基线（相对回归模式用，不入库） |

## 1. 冷启动 <300ms

### 端点定义

- **主口径（门禁用）**：harness wall time——从 harness `spawn` app 二进制之前打点时间戳，到 stdout 出现 `LUMIR_READY ` 前缀行的时间戳。
- **辅口径（归因用）**：app 自报的 `elapsed_ms`（`src-tauri/src/ready.rs`：从 `run()` 入口到 Tauri setup 完成，即 webview 创建后、事件循环接管前）。两者之差 ≈ exec/动态链接/harness 调度开销，校准期用于判断瓶颈在进程装载还是 Tauri 初始化。
- ready 信号契约见 `src-tauri/src/ready.rs` 文档注释：`LUMIR_READY {"event":"ready","elapsed_ms":<f64>,"pid":<u32>,"ts_unix_ms":<u64>}`，同时写 `$TMPDIR/lumir-ready-<pid>`。harness 匹配 stdout 行首 `LUMIR_READY ` 前缀。
- 明确排除：前端首屏挂载（webview 侧 `performance.now()` 打点，见 `src/main.ts`）暂不入端点——headless CI 无法可靠读 webview console。首屏挂载纳入端点是校准期的候选修订项。
- **ready 不含也不等待 `last_vault` 自动恢复**（M159 裁决，change startup-restore-off-main-thread）：该端点的语义是「事件循环可接管」，不是「用户首帧」——`LUMIR_READY` 在恢复任务启动**之前**打印（`src-tauri/src/lib.rs` 的 setup：`emit_ready` → `start_restore`），恢复耗时（真实 vault ~125ms、4× 规模 ~770ms）不经此端点，也 **MUST NOT** 用「把该标记移到恢复之后」的方式让门禁覆盖它——那是拿指标换真实体验：延迟一分不减，只把延迟记进数里。恢复耗时若需要可见性，走诊断事件（独立 change），不搭在合同端点上。

### 工具链

- `scripts/perf/cold-start.mjs`：启动本轮选定的 release 程序，逐行读 stdout，命中 ready 行后记录两端时间戳并 kill 进程。单次运行 15s 未出现 ready 行记为失败样本并中止该轮。所有 warm-up 与正式样本均显式传入同一份本次运行独立的合成 `HOME` / `XDG_CONFIG_HOME`（无 `last_vault`），结果 meta 记录隔离路径；结束后清理。

### 采样口径

- **1 次 warm-up 轮（丢弃）+ N=20 次正式样本**，每次均为全新进程，连续执行。warm-up 的理由：首轮启动含 dyld 绑定、TCC 授权弹窗检查等一次性开销，是系统性离群值（实测首轮可达后续轮的 5 倍）；丢弃后正式样本反映"热缓存冷启动"——不清 OS page cache，与真实用户首次启动仍有系统性正偏差，校准时按分布解读。
- N=20 与总约定 nearest-rank p95 的配合：`ceil(0.95×20)-1 = 19`，即 p95 截去最高的 1 个样本——抗单次抖动但不掩盖分布右尾。N 若降至 10，p95 退化为 max（`ceil(9.5)-1 = 9`），任何一轮离群值都会成为 p95 读数；p95 仍是合同裁决与分布观察口径，故 N 不得小于 20 的硬约束不变（CI 门禁比较值已改为 median，不受影响）。
- 上报全部 20 个正式样本；CI 相对回归门禁取 **median**（口径见总约定「相对回归门禁」；2026-09-05 修正前为 p95，p95 只截 1 个最高样本、在 runner 右尾噪声下必然抖动）。绝对合同值 <300ms 在标准化环境（裁决者本机）按 ADR 0002 第 6 条裁决。

### Fixture

- 合成空配置，无 vault、无 `last_vault`。每次脚本运行使用唯一临时 `HOME` / `XDG_CONFIG_HOME`；warm-up 与正式样本共享这份隔离 fixture，但均为全新进程。缺省常驻态为固定窗口 + 空白未命名文档，不得恢复宿主 vault。

## 2. keypress-to-paint <16ms（headless 注入近似，下界）

### 端点定义

- **定义**：从页面内 `keydown` 事件派发时刻（`performance.now()`，capture 阶段记录），到其后**第二帧**渲染完成的时刻（双重 `requestAnimationFrame` 回调内再打点）。取差值为一次样本。
- **注入方式**：CDP `Input.dispatchKeyEvent`（`rawKeyDown`，key=`a`）驱动 headless Chrome 加载 release 前端产物（`dist/`，由 harness 内嵌静态服务器提供）。
- **下界声明（必须随读数一起引用）**：
  1. 不含 OS 输入管道（IOHID → WindowServer → app 事件队列）与合成器/vsync 开销——真实按键路径在 macOS 上另有数毫秒到一帧的延迟；
  2. CI 用 Chrome/Blink 测量，产品运行时是 WKWebView/WebKit，引擎差异不归零；
  3. 被测页面是 release 前端产物在**纯 Chrome、无 Tauri 后端**下的降级态（`invoke` 全失败、编辑器存在但不持焦），按键只走「事件 → 帧调度」，不进编辑器文本写入路径，测得的是结构下界；真实文档的写入与重绘开销**不在本端点内**，读数不能当作端到端按键延迟。
- 以上即评审 finding 第 2 条要求的"CDP 注入近似并注明是下界"。

### 注入起点：产品挂载门禁 + 短暂稳定期（2026-10-25 M737）

- **起点不是页面加载完成**。`document.readyState === "complete"` 只表示文档与子资源就绪；产品此刻还没挂载——启动层（`src/boot.ts`）在它之后才读配置、画启动面、`await import("./main")`（release 主 chunk 1.72MB），此刻 window 上 **0 个 `keydown` 监听器**（探针实测，见下条证据链第 3 点）。在旧起点注入，前若干样本量的是主 chunk 的装载与执行，不是按键 → 帧。
- **门禁三条件**（顺序即实现顺序）：
  1. `document.readyState === "complete"`——只作诊断基线，单独不再构成注入许可；
  2. 收到产品自报的 `lumir:app-ready`（`src/main.ts:4201` 的 `emitReadiness("app-ready")`，在 `main.ts` 顶层执行完后发出：窗口键位表 `Keymap.attach` 与窗口级 Escape 兜底都在它之前装好）；
  3. 编辑器在 DOM（`.cm-editor`）——app-ready 到了而编辑器缺失说明被测页面形态已变，harness 报错退出，不继续量一个本 spec 不再描述的东西。
- **短暂稳定期**：门禁通过后再等**两个渲染帧**（与指标自身同一套双 rAF 原语，不是固定 sleep），让挂载那一帧的绘制落地。帧源不派发时以 2000ms 上界收口并打 `::warning::`，随后由样本数下限校验（<90% 即失败）报缺样本——「等帧」不会变成无限等待。
- **fail-closed**：`lumir:app-ready` 15s 内不出现即非零退出、**不写** `<metric>.json`；`check-thresholds.mjs` 因此把本次判为「结果缺失」而不是「超阈」，测量问题不伪装成产品回归（同 §4 污染轮的口径）。
- **本次不动的东西**：指标定义（keydown → 第二帧）、样本数 N=50、按键间隔 100ms、CI 判据的 median 统计量与 60% 容忍线、ADR 0002 的 <16ms 合同值。只移动注入起点。
- **（2026-12-15 已由 change stabilize-keypress-to-paint-ci-dec15 收掉，门禁改取快模态中位数 + 慢占比单列上报，见「采样口径」）原未修的部分**：median 在双峰混合分布上是「模态开关」而不是位置估计——慢样本占比跨过 50% 时读数会在两个模态之间跳变（M736 按历史 10 次窗口估计 P ≈ 14%/run）。把门禁统计量换成「快模态中位 + 慢占比单列上报」属结构性修复，**不在本条范围内**（R2，待 Alex 裁决；候选与依据见 `.local/reports/escape-keypress-perf-oct25/README.md` §4–§5）。本次只消除启动污染这一段。
- **启动污染证据链（M737 的来历；原始数据 `.local/reports/escape-keypress-perf-oct25/`，本机复跑证据 `.local/reports/keypress-startup-sampling-oct25/`，均在 git 外）**：
  1. 11 次 master run 的原始采样是**双峰**（快模态 18–28ms / 慢模态 60–120ms，两模态中心不随代码变化），而门禁取整批 median：慢占比 12%–48%（历史 10 次）时 median 落在快模态，本次 56% 就跳到慢模态（82.25ms = 第 25/26 位的两个慢样本均值）。
  2. 判红的 82.25ms **不是产品回退**：Esc 改动在测量路径上净增 1 个 window `keydown` 监听器，其非 Escape 分支是一行 `key === "Escape"` 比较；产品处理器链实测 0.0–0.1ms（Chrome `performance.now()` 的粗化粒度）；同机同工具链交替 A/B（各 8 轮 × 50 样本）run-median 10.67 vs 10.75ms = **+0.5%**。
  3. 启动污染的现场：`readyState=complete` + 1ms 时页面只有启动面、window 上 0 个监听器；同批采样里首样本可达 **1005.1ms**、前 10 条有 9 条落进慢模态。切掉前 10 条后该次稳态 median 是 34.80ms（比历史 10 次里 5 次还低）、稳态慢占比 47.5%。
  4. 修复后本机实测 `readyState complete → app-ready` **107.4 / 111.8 / 116.9 / 131.2ms**（4 次 × 50 样本）：即旧起点把约 0.1s 的主 chunk 装载算进了按键读数。稳定期选 2 帧而不是更长，依据是一次性 8 帧实验——首样本 31.4 / 31.2ms 与 2 帧的 30.5 / 31.2 / 30.8 / 30.8ms 完全同量级，加长等待不改变读数。读数与分布见 `.local/reports/keypress-startup-sampling-oct25/README.md`（同机同 dist 交替 A/B，新门禁 4 轮 / 旧门禁 2 轮）。
  5. 单次 82.25ms **不得**当作产品回退的证据引用；本项读数只在与同一统计量、同一窗口的历史值比较时有意义。

### 工具链

- `scripts/perf/keypress-to-paint.mjs`：启动 Chrome（`--headless=new --remote-debugging-port=0`，二进制路径取 `$CHROME_PATH`，默认 `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`），带一次性 `--user-data-dir`（`mkdtemp` 临时目录，退出即删）与 `--use-mock-keychain --password-store=basic` 两项 Chromium 隔离开关——不读写用户浏览器的 profile / Cookie / Keychain（启动口径见 [tests/visual/README.md](../../tests/visual/README.md)「浏览器启动口径与 Chromium 隔离」）；经 DevToolsActivePort 文件发现 CDP 端口，用 Node 内置 `WebSocket` 直连 CDP。
- **启动探针的装法（顺序是硬约束）**：先 `Target.createTarget` 开 `about:blank`、`Page.addScriptToEvaluateOnNewDocument` 注入探针、再 `Page.navigate` 到被测页。探针注册在 document 创建时、页面任何脚本之前，所以 `lumir:app-ready` 不会漏；反过来先导航再补探针会丢掉这次导航里的事件。探针只读状态（不包 `addEventListener`、不写 DOM），唯一副作用是把状态挂到 `window.__ktpStartup`。
- 门禁通过后才 `Runtime.evaluate` 注入采样 hook，随后 `Input.dispatchKeyEvent` 逐键派发，取回 `window.__ktp` 样本数组；`result.meta.startupGate` 落盘门禁诊断（轮询次数、`readyState complete → app-ready` 时长、编辑器是否在 DOM、稳定期走了帧还是超时），CI artifact 里可复核门禁确实生效、没有回退成「加载完就测」。
- `scripts/perf/keypress-startup.test.mjs`：注入起点的机器测试（`node --test scripts/perf/keypress-startup.test.mjs`，零新增依赖；与常驻内存夹具同一条命令接入 gate quick 的 `perf-fixture-tests` 与 perf workflow 的夹具 step，接线口径见 §5「纯函数夹具测试」）。用假页面复现「readyState 已 complete、产品未挂载」的三段时序，断言那个窗口里不装 hook、不发键，app-ready 之后才计时；反向验证同一套假页面下旧门禁会在产品挂载前开门；fail-closed 路径（app-ready 等不到 / 编辑器缺失 / 探针未装上 / 导航竞态）断言零采样；页面侧探针在 `node:vm` 里跑与页面同一份源码，证明它不把 readyState 当挂载信号。

### 采样口径

- N=50 次按键，间隔 100ms（避免事件合并与帧堆积）。上报全部样本；CI 相对回归门禁取 **快模态中位数 `fastMedian`**（2026-12-15 起，见下文；此前取整批 median，口径见总约定「相对回归门禁」；2026-09-05 修正前为 p95——p95 在绿 run 间即有 3 倍以上散布，是 9 次 run 8 次红的结构性误报源）。绝对合同值 <16ms 在标准化环境（裁决者本机）按 ADR 0002 第 6 条裁决。
- **注入起点**见上节「注入起点：产品挂载门禁 + 短暂稳定期」：N、间隔、容忍线都未变，只把「从哪一刻开始发第一个键」推到产品挂载且绘制落定之后。**不设 warm-up 样本**：任何「丢弃前 k 条」的写法都会改动样本集与 n，属另一条口径修订，不在本次范围。
- **门禁统计量：快模态中位数（2026-12-15 change stabilize-keypress-to-paint-ci-dec15）**：门禁值 `fastMedian` = 本次 50 个样本中 ≤ `fastCutMs`（45ms）部分的 median，由 `scripts/perf/lib/stats.mjs` 的 `fastModeSummary` 计算，分界与塌缩下限只在 `tests/perf/thresholds.json` 定义。结果文件另写 `fastCount`、`slowFraction`、`fastCutMs`；原有 `median` 等字段保留。
  - **依据**：master 最近 40 次 perf run（2026-12-08 至 2026-12-14，2000 个样本）呈快约 20ms / 慢约 100ms 双峰，慢占比 4%–74%。整批 median 17.35–92.40ms 随慢占比在两峰间跳，按现行窗口规则回放 3 次假红；快模态中位数 16.0–29.3ms，回放 0 次假红。前 10 / 后 10 个样本的慢占比无趋势，runner 镜像相同，均不是原因。慢模态中心约等于按键间隔 100ms，推测与 headless 出帧时机有关（未验证）。
  - **快模态塌缩**：快样本少于 `minFastSamples`（5）时判 `fail`、reason `fast-mode-collapsed`。该判定**先于**读数有效性与一切基线路径：基线缺失、口径切换（gate-mismatch）、薄基线期同样判 `fail`、读数不进基线；`fastMedian=null` 不得被归为 `invalid-reading` 或 `result-missing`。
  - **慢占比只上报**：`slowFraction` / `fastCount` 进日志与 `gate-status.json` 判据明细，不参与拒合。已知盲区：只让更多按键掉进慢帧的回退不拦；+10～+25ms 的回退会把部分快样本推过分界而使快模态中位数偏低；45ms 随分布形状复核。
  - **灵敏度**（方法：第 11–40 次 run 每样本加 d ms，窗口固定取前 10 次 run 的未加值，容忍线 = max(60%, 窗口高侧散布×1.2)，不计薄基线期，快模态塌缩计为抓住）：d = 10 / 15 / 20 / 30ms 时快模态判据抓住 2 / 7 / 21 / 30 次（共 30），整批 median 判据为 2 / 3 / 4 / 8 次。
  - 机器夹具：`scripts/perf/keypress-fast-mode.test.mjs`（经 `check-thresholds.test.mjs` 导入，随同一条命令执行），含 40 次 run 的回放夹具 `tests/perf/fixtures/ktp-replay-dec15.json`（只含数字）。
- **本项 CI 判据（2026-09-18 M174 修正；统计量 2026-12-15 改为快模态中位数，见上条）**：把「本次 `fastMedian`」与「最近 10 次 master 门禁值（同为 `fastMedian`）的 median」比较，容忍线 **60%**（总约定「相对回归门禁」的逐指标 `maxRegressionPct`；60% 的算术见该节 M174 证据链第 3 条），并受 `minRuns=5` 的薄基线降级保护（历史不足 5 条时 `::warning::` 不拒合）。**修正前的病根不在这条容忍线**：基线被冻结成单样本 28.15ms（9 次实测的 median 是 39.80ms），40% 判红线随之落在实测散布内部；容忍线 40%→60% 是为覆盖「窗口 median 落在低端（33.70ms）而本次读数落在高端（53.20ms）」这一角落，同时保留对 +100% 量级真实劣化的拒合能力。

### Fixture

- 无独立 fixture；负载即 release 前端产物的内置示例文档。

## 3. 打开 1MB Markdown 文件 <100ms（占位口径）

### 端点定义

- **占位口径（M0）**：从 `fs.readFile` 开始，到文件内容完成 UTF-8 解码并可作为字符串使用。即纯磁盘 IO + 解码，**不含解析、不含渲染**。
- 占位理由：M0 空壳尚无"打开文件"功能路径；ADR 0004 第 1 条明确此阶段"打开 1MB 文件以占位 fixture 计时"，绝对值仅用于校准。
- 演进条款：M1 实现真实打开路径（Rust core `fs_io` 读文件 → webview 装载进 CodeMirror）后，本节端点修订为"打开请求发出 → 文档在编辑器完成首帧渲染"，修订走 OpenSpec 正常循环。

### 工具链

- `scripts/perf/open-file.mjs`：Node `fs/promises.readFile` + `TextDecoder`，先完整读一遍预热 page cache，再正式采样。

### 采样口径

- N=50 次，page cache 热。磁盘 IO 的真实冷读不在此口径内（CI runner 无办法可复现地制造冷缓存）；门禁取 p95。

### Fixture 规格

- `tests/perf/fixtures/markdown-1mb.md`：**恰好 1,048,576 字节**（ADR 0002 的"1MB"在此钉死为 1 MiB，避免 SI/IEC 歧义），UTF-8 纯 ASCII，确定性内容：循环节包含标题、列表、代码围栏、wikilink、frontmatter 片段，覆盖真实 Markdown 的混合结构；末段以注释行填充至精确字节数。
- fixture 提交入库；内容变更只能通过 `tests/perf/fixtures/gen-fixture.mjs` 再生成（输出字节级确定），保证历史读数可比较。

## 4. 常驻内存 <150MB（phys_footprint 合计）

### 端点定义

- **"内存"（2027-01-01 起）**：app 全进程树的 **phys_footprint 合计**（主进程 + WebContent/GPU/Networking 等所有归属进程，逐 pid 取 macOS `footprint` 的 Footprint 读数求和），单位 MB（1 MB = 1,048,576 bytes）。修订前为 RSS 合计；RSS 合计现在照常计算，只作诊断（见「工具链」与「口径缺陷声明」）。
- **取不到读数即不可测**：任一被归因进程拿不到 footprint（`footprint` 命令不存在 / 失败 / 漏报该 pid）⇒ 该样本判 `footprint-unavailable`，归入下文「不可测读数」同一路径（整轮丢弃、重测 1 次、仍不可测则不写结果文件）。MUST NOT 回退为 RSS，也不得把缺失进程按 0 计入门禁值——两者都会让读数静默变形。
- **进程归属**：WKWebView 的 `com.apple.WebKit.*` XPC 进程由 launchd 托管（ppid=1），不出现在 app 的 ppid 子树里。归因规则 = app 的 ppid 子孙进程 ∪ （当前 `com.apple.WebKit.*` 进程 − 启动前的基线快照）。**差集归因不校验 helper 的归属**：测量窗口内任何其他 WKWebView 客户端拉起的 helper 都会被整段计入。此前「CI runner 为独占 VM、测量窗口内无其他 WebKit 消费者」的假设已被证伪——2026-09-16 → 10-24 的 122 次 perf run 中 11 次出现被归因进程 4–8 个、读数 306.7–356.6MB（干净 run 恒为 app 主进程 + 2 helper、203.8–250.1MB），进程数变化与读数跳变严格同步；受控注入第二个 WKWebView 客户端可逐项复现（+3 进程 / +121.0MB）。证据：`.local/reports/perf-memory-ci-oct24/report.md`（M721）。
- **外来 helper 判别（2026-11-28 修订，依据 `.local/reports/code-pane-perf-nov27/helper-attribution-investigation.md`）**：差集候选再经两条证据分流，**只有两条同时成立才判外来**：
  1. **创建时刻**：helper 的 `lstart` 晚于 app 进程启动 + `earlyWindow`（= `max(3s, ready + 1s)`；`ready` 是 spawn → `LUMIR_READY` 的实测耗时）。本 app 的 webview 在 `setup` 内创建、ready 之前，正常 helper 的 lstart 是 app 启动后 0–2s；`ready + 1s` 是慢 runner（app-ready 晚）的补偿边界，避免把晚就绪机器的本 app helper 误判为外来。
  2. **app 退出后存活**：kill app 主进程后等 **5s**，仍存活的 helper 属于另一个仍活着的客户端（本 app 的 helper 实测 <1s 随主进程退出；pid 复用按 `pid + lstart` 匹配排除）。
  - **判外来**（late && survived）：从该样本的门禁合计（footprint）、RSS 诊断合计与 helper 计数中剔除（各按自己口径的逐 pid 读数扣减）；`foreignHelperPids`（pid 列表）与 `foreignHelpers`（pid/lstart/comm/`startedAfterAppMs`/`survivedAfterAppExit`）、`survivedAfterAppExit` 落进结果 meta 与逐轮诊断；`attributed` 明细**照常保留**全部进程（含外来）供事后复核。
  - **不判外来**：早到但存活（归属无法判别）⇒ 整轮判污染（`helper-survived-app`），不扣 RSS、不洗绿；late 但随 app 退出 ⇒ 本 app 的晚建 helper（如 renderer 重启），照常计数（因此可能触发 `helper-count`）。
  - **时间证据不可用 = 无条件污染**：helper 的 `lstart` 解析失败时，无论其是否存活，整轮判污染（`helper-lstart-unparsable`）——fail-closed，不得当作早到放行。
  - **身份对贯穿**：分类、逐样本扣减、上一轮 stale 等待一律按 `pid + lstart` 匹配（pid 会被复用，同 pid 不同 lstart 是两个进程）；扣减只作用于该样本中身份完全匹配的进程。基线差集仍是 pid-only（既有残余：启动前存在的 pid 被复用给窗口内新进程时可能被误排除）。
- **污染护栏（M723；2026-11-28 起按「剔除外来后」判定）**：每一轮采样后按三条判据判定该轮是否被污染，任一命中即整轮作废：
  1. **helper 计数**：任一样本**剔除外来 helper 后**被归因的 WebKit helper 数 > 3。3 = 单窗口 app 的 WebContent/GPU/Networking 上限（本地同二进制实测 3 个）；CI 干净 run 恒为「主进程 + 2 helper」（推断为 custom-protocol 无 Networking，survey 已标注该点是从本地形态反推、非 CI 直接证据）。该不变量绑定「单窗口 app」——产品若引入多窗口 / 多 webview，本上限必须随实现重定（不是放宽，而是重新论证）。
  2. **集合稳定性**：首个样本（ready + settle 后）的 helper pid 集合必须与之后每个样本逐一相等。窗口内新增、退出、换人都算污染——「退出」方向尤其重要：它会让读数假低，而假低比虚高更危险。
  3. **残留 helper**：重测前上一轮**本 app 的** helper（已剔除外来）若在超时（15s）内仍未退出，记 `stale-helper` 污染——残留会进新一轮基线、让读数假低。外来客户端的残留不进这项检查：它们本来就会跨轮存活，新一轮的基线快照会把它们排除（这正是它们不再废掉重测的原因）。
- **有界重测与失败语义**：污染轮次的样本**整轮丢弃、不进任何统计**（尤其不进门禁的 max）。整轮最多重测 **1 次**（首测 + 1 次重测，禁止无界重试）；重测重新取基线快照。两轮都污染 ⇒ `memory.mjs` 以 `reason=contaminated` 非零退出、**不写** `resident-memory.json`（只写 `resident-memory-contaminated.json` 诊断件，`gateEligible: false`）。`check-thresholds.mjs` 因此把该项判为**结果缺失**（`result-missing`）而非**超阈**（`over-threshold`）——测量问题与产品回归在 CI 输出和 `gate-status.json` 里分得开，不让测量问题伪装成产品红。每次运行开始先删掉该 metric 的陈旧结果文件，防止上一轮读数在本轮无结果时被误读为本次读数（REVIEW.md「假绿」条）。
- **不可测读数（2026-12-10 假绿修复；2027-01-01 增 `footprint-unavailable`）**：样本门禁合计 ≤ 0 / 非有限（`zero-reading`）、被归因进程取不到 footprint（`footprint-unavailable`，见「"内存"」条）、样本里没有 app 主进程（`app-unattributed`：采样前已退出 / ps 表漏项）、或一个样本都没拿到（`no-samples`）一律视为不可测，与污染轮同路径整轮丢弃、重测，连续两次不写 `resident-memory.json`（check-thresholds 判结果缺失）。两轮都只有不可测理由时以 `reason=unmeasurable` 非零退出、诊断件为 `resident-memory-unmeasurable.json`；只要有一轮含污染理由，仍按 `reason=contaminated` / `resident-memory-contaminated.json` 报告——报告层把「没测到」与「测到但被污染」分开。`attribute()` 只在主进程真实存在于进程表时才把它计入 `appPids`，日志的 `N processes attributed` 不再把缺失进程报成 1。阈值比较侧另有最后一道防线：`check-thresholds.mjs` 对任何 ≤0 / 非有限的读数判 `fail`/`invalid-reading`（不判 pass、也不降级为 skip），避免 `0 < 阈值` 这类恒定假绿。
- **诊断落盘**：`result.meta` 记录每个被归因进程与基线排除进程的 `pid/ppid/lstart/comm`：`attributed`（被接受轮**全部样本的并集**，按 `pid+lstart` 去重——窗口中途出现、末样本前已退出的 helper 也保留四字段，**含被剔除的外来 helper**）、`excludedBaselineWebKit`（启动前就存在、被差集排除的 WebKit 进程）、`foreignHelperPids` / `foreignHelpers` / `survivedAfterAppExit` / `unparsableHelpers` / `earlyWindowMs`（外来判别的输入与结论）、`rawSamples`（剔除前 MB）与 `helperRssBySample`（逐样本、按 pid+lstart 键控的 helper RSS，可独立重算每个样本扣了多少）、`attempts[]`（每轮摘要：污染判据、逐样本 helper pid 集合与读数、该轮的 `attributed` 并集与 `excludedBaselineWebKit`，以及上述外来字段）。进程明细带 `rssKB`。成功结果与被丢弃轮、连续污染诊断件（`resident-memory-contaminated.json`）共用同一份摘要形状，被丢弃轮不丢字段。污染现场可直接从 `lstart` + `ppid` + `comm` 指名 helper 的 owner。
- **残余归属风险（必须随读数一起引用）**：用户态没有可靠的 helper→client 归属信号（`ps args` / `env` / `lsof` / `launchctl print` 均不携带；`launchctl procinfo` 需 root），外来判别依赖两条间接证据，仍有三种残余：① 本 app 的 helper 若在 app 退出后仍存活 >5s（罕见）会被误排除，读数偏低；② 外来 helper 若在 `earlyWindow` 内出现（早到），会走「无法判别」分支 ⇒ 整轮污染（保守，不洗绿）；③ 外来 helper 若在本 app 启动之前就存在，仍由基线快照排除。排除的每个 pid 都落在 `foreignHelpers` / `foreignHelperPids`，可复核是否误伤；本机制不声称能「精确归因」。
- **本护栏不改阈值、不改量纲**：外来 helper 判别（2026-11-28）当时不动门禁阈值、ADR 0002 §6 当时的 200MB 合同值（2027-01-01 经 ADR 0019 改为 footprint 合计 150MB）与计数口径；`maxHelpers=3` 也不动（外来 helper 靠证据剔除，不靠放宽上限）。量纲后来由 2027-01-01 的 phys_footprint 修订单独改过（见「口径修订（2027-01-01）」），护栏规则本身未变。
- **"常驻"（settle 条件）**：ready 信号出现后 idle 10 秒（无输入、无窗口操作），随后进入采样窗口。
- **口径缺陷声明（修订前的 RSS 口径）**：RSS 含 shared pages，多进程合计会重复计数共享区，读数系统性偏高（虚高方向，即偏保守）；`vmmap -summary` 的 Physical footprint 是更准的口径，但单进程采样耗时数秒、不适合 CI 高频采样。校准期若发现 RSS 口径把阈值顶死，允许以 OpenSpec 循环将口径修订为 phys_footprint——这属于测量方法学修订，不属于 ADR 0002 的一次性数字校准。（2027-01-01 已按本条修订，取数改用 `footprint` 而非 `vmmap`，见下条。）
- **口径修订（2027-01-01，change `resident-memory-footprint-jan01`，Alex 原话「同意换footprint，门禁设置为150M」）**：
  - **依据**：同一版本 RSS 合计跨次差 10–13MB，phys_footprint 合计跨次差 ≤1MB；RSS 把共享页面按进程各算一次，合计系统性偏高。证据 `.local/reports/resident-memory-dec31/`。
  - **取数**：`footprint -f bytes --noCategories -p <pid> -p <pid> …` 一次取全部被归因进程，逐进程段头的 `Footprint: N B` 即 phys_footprint；本机实测 4 个 pid 约 56ms。`footprint` 对找不到的 pid 只在 stderr 提示、其余照常输出（全部找不到时退出码 66），所以逐 pid 核对，缺一个即判不可测。
  - **修前修后读数**（本机，同一夹具，master 拆账修复后）：RSS 合计 max 约 226–229MB，footprint 合计 max 约 127–128MB（5 样本中第 1 个最高、之后回落）；修订后本机 gate all 读数：footprint 合计 max 131.08MB（门禁），同轮 RSS 合计 max 236.69MB（诊断）。
  - **阈值**：150MB，相对 128MB 留约 17% 余量。本修订当时未动 ADR 0002 §6 的 200MB 合同值、`contract` 字段仍记 200；同日合同值经 ADR 0019 改为 phys_footprint 合计 150MB，与本阈值合一，`contract` 字段改记 150（见总约定「合同值改定」）。
  - **性质**：测量方法学修订，不占 ADR 0002 一次性校准额度；不改归因、外来 helper 判别与污染护栏。
  - **CI 依赖与失败后果**：`macos-15` runner 须自带 `/usr/bin/footprint`。本机有该工具；**runner 上有无尚未在 CI 验证**，合并后第一次 perf run 即验证点（观察项）。缺失或取不到读数时：`memory.mjs` 两轮不可测，以 `reason=unmeasurable` 退出码 1、不写 `resident-memory.json`（只写 `resident-memory-unmeasurable.json` 诊断件）；`perf.yml` 的内存步骤没有 `continue-on-error`，**该步骤红、perf job 失败**；随后阈值比较步骤（`continue-on-error`）把该项记为 `result-missing`。
- **2026-12-31 拆账结论（change `trim-resident-memory-jan01`，证据 `.local/reports/resident-memory-dec31/`）**：
  - **9-05 的「约 110MB 校准值」不可作基线**：那次 perf 构建没带 `custom-protocol`（`a4918dd5` 才加），窗口加载的是 devUrl、页面空白；带 feature 的同提交本机复测 RSS 202–214MB。「稳态翻倍」大半是这次口径切换，不是产品增长。
  - **本机比 CI 高约 40MB 是机器差异**：本机多一个 WebKit GPU 进程（约 22MB RSS）、主进程 RSS 大约 24MB；WebContent 两边相近（133 vs 130MB）。
  - **夹具测的是首启画面**（无 `last_vault`）。11-26 首启引导后首启面以 `position: fixed` 常驻，WebContent graphics footprint 18 → 36MB；KaTeX 急加载另占约 19MB footprint / 45MB RSS。两处已由该 change 修掉：本机 gate 读数 262.06 → 226.56MB（max）。
  - **RSS 与 phys_footprint 对照**（同进程集，本机）：同一版本 RSS 跨次差 10–13MB，phys_footprint（第 5 样本）跨次差 ≤1MB；修前 145MB、修后 127MB。口径已于 2027-01-01 换成 footprint（见上条「口径修订」）。
- **CI 门禁阈值（2027-01-01 起）**：`tests/perf/thresholds.json` 的 `resident-memory.threshold` = **150MB**（phys_footprint 口径，依据见上条「口径修订」）。以下是 RSS 口径时期的历史记录。
- **历史：RSS 口径门禁阈值（2026-09-18 M174 提阈为 250MB，2027-01-01 停用）**：当时 `resident-memory.threshold` = **250MB**。依据：2026-09-16~18 抽样 9 次 master perf run，该项 **9/9 确定性超阈**、读数 206.50–215.28MB（非抖动；另见 backlog「承接残项」的「dogfood 性能专项」条——其中的「内存合同存量超标」记 2026-09-06 读数 218–222MB），而 2026-09-05 校准实测约 110MB——稳态相对校准值翻了一倍。250MB 相对实测最高读数 215.28MB 留 ≥16% 余量（稳态再涨 16% 即报警）。
- **提阈的性质（历史；如实标注，勿混同于本 spec 的其他口径修正）**：这是改到了 ADR 0002 §6 的**数字之一**（常驻内存 200MB），不是「只改 CI 判据、不动合同值」那一类（对照总约定「性质声明（2026-09-18 M174）」）。它按 Alex 2026-09-18 的裁决落地，**不占用** 2026-09-05 的一次性校准额度（未在标准化环境重新测量），但也**不解除**「稳态为何翻倍」这个产品问题——提阈只让 CI 重新可用；归因与治理（或按上条改用 phys_footprint 口径）是独立议题。artifact 的 `contract` 字段仍记 200MB（ADR 合同值），CI 实际使用的门禁阈值记在 `.local/perf/gate-status.json` 的 `threshold` 字段；ADR 0002 §6 的文本修订登记为 follow-up。（该 follow-up 已由 2027-01-01 的 ADR 0019 了结：合同值与门禁同为 phys_footprint 合计 150MB，`contract` 字段记 150。）

### 工具链

- `scripts/perf/memory.mjs`：经共享隔离 helper 准备合成环境后 spawn release 二进制，等 ready（读 stdout 前缀行），idle 10s 后每 2s 采样一次。每次采样用 `ps -axo pid=,ppid=,rss=,lstart=,comm=` 取全量进程表（`LC_ALL=C` 固定 `lstart` 格式），按「进程归属」的归因规则求被归因进程集合、RSS 合计与 helper 集合，再一次调用 `footprint -f bytes --noCategories -p …` 取这组进程的 phys_footprint 求和作为门禁样本值（RSS 合计与逐进程 `rssKB` / `footprintBytes` 落 meta：`rssSamples`、`attributed`、`helperRssBySample`），并逐样本打印 `[perf] memory sample i/N: <RSS>MB (<n> processes attributed) footprint <F>MB (gate)`（前半段是历史抓取口径、逐字节不变）、 `[perf] memory helpers i/N (attempt k): <n> webkit [pids]` 与 `[perf] memory foreign i/N (attempt k): <n> webkit [pids] 已剔除`。每轮结束按「外来 helper 判别」分流（kill 后等 5s 判存活），再按「污染护栏」判定；污染则在 1s 退避后整轮重测（重新取基线快照，见「有界重测与失败语义」），最多 2 轮。采样结束后 kill app 主进程并等到进程真正退出（已验证 WebKit XPC 进程随主进程退出；重测前只等上一轮**本 app 的** helper pid 消失，超时即判 `stale-helper`）。**任何主机（含 CI runner）上 pid 差集归因都可能被外来 WebKit helper 污染**：本地实测一次 409.7MB、CI 11/122 次 306.7–356.6MB；本地读数绝对值仍只作参考，但「污染」这件事不再假定只发生在本地——护栏在 CI 与本地同一条代码路径上生效。

### 采样口径

- 采样窗口内取 5 个样本（ready+10s 起，每 2s 一次）。上报全部样本；门禁取 **max**（内存是峰值敏感指标，p95 会漏掉单调爬升）。本条是绝对模式"p95 判定口径"的唯一例外。**max 只在被接受的那一轮样本上取**：污染轮整轮丢弃（见「有界重测与失败语义」）；若无任何干净轮，则不产出 `resident-memory.json`，由 `check-thresholds.mjs` 判「结果缺失」，不得用任何一轮污染读数凑 max。

### Fixture

- `scripts/perf/memory.mjs`：缺省等价于 pane0 合成空配置（无 vault、无 `last_vault`），写 `resident-memory.json`；显式 `PERF_MEM_PANES=0|1|2` 保留独立变体结果文件。所有形态均使用每次运行唯一的临时 `HOME` / `XDG_CONFIG_HOME`，panes 1/2 的 `last_vault` 只指向同一临时根下的合成 vault；结束清理，meta 记录 `panes/home/xdgConfigHome`。

## 5. CI 集成与门禁状态

- **ADR 0014（2026-12-15）**：CI 上的阈值比较步骤置 `continue-on-error`，下文「CI 红 / 拒合」在 CI 侧只表现为 `::error::` 注解与 `gate-status.json` 判据，不阻塞 run；判据本身与基线写回不变，阻塞性判定以本地 `scripts/gate.sh` perf 档为准。

- 工作流 `.github/workflows/perf.yml`：`macos-15` runner，先经 `actions/cache/restore` 取回滚动基线（`.local/perf/baseline/`，`restore-keys: perf-baseline-`），release 构建后依次跑四项脚本，`.local/perf/` 整目录上传为 artifact（保留 30 天），随后 `check-thresholds.mjs` 对照 `tests/perf/thresholds.json` 比较。
- **现阶段（2026-09-05 校准 + 2026-09-18 M174 修正后）**：`thresholds.json` 的 `enforce` 为 `true`，门禁拒合已启用。绝对模式指标超阈即 CI 红（resident-memory 的门禁阈值为 150MB（phys_footprint 口径），见 §4）；相对模式指标回退超**该指标容忍线**（默认 40%、`keypress-to-paint` 60%，并随基线窗口实测散布浮动；基线历史不足 `minRuns=5` 时降级为 `::warning::` 不拒合）即 CI 红；任一指标的本次结果文件缺失或不可读亦 CI 红（exit 1，缺数据即红），读数 ≤0 / 非有限同样判 `fail` / `invalid-reading`（不得当作 0 参与阈值比较；本规则假设所有门禁指标都是**严格为正**的耗时 / 内存量——将来新增合法可为 0 的计数类指标时，须同时加 per-metric 豁免，否则会恒判无效）；基线缺失、薄基线、统计口径迁移只 warning 不拒合。`check-thresholds.mjs` 同时把逐指标判据落盘 `.local/perf/gate-status.json`（随 artifact 上传，可复核每次 run 用的是哪条基线、哪个容忍线）。

## 6. 100k 密集有序列表后台回调预算 p95 <60ms（本地 gate all，非 ADR 0002 合同数字）

来历：本端点原是视觉档用例 `tests/visual/scenes/lists.spec.ts`「100k密集项完整回调预算与最终标记」。它在低负载下单跑要 28.5–29.1s（读数 `.local/missions/jan01/integrate/100k-reruns.log`），视觉档的 test timeout 是 30s，整档负载一高就超时。2027-01-01 Alex 先问「10万行的列表听起来有点像是压力性能测试，是不是应该放到性能测试里面去？」，随后裁决「挪到性能档」。迁移只换入口与跑法，判据逐字不变（change `move-100k-list-to-perf-jan01`）。

**性质**：这是列表后台扫描的负载预算，**不是** ADR 0002 §6 的合同数字之一，不占、也不恢复一次性校准额度。预算值 60ms 是 2026-09-16 Alex 的裁决（放宽自 40ms；依据：master 间歇 p95 51.7ms，四方互证与代码改动无关）。它只在本地 `scripts/gate.sh all` 判定。CI 的 `perf.yml` 不跑浏览器端点，本端点也不进 `tests/perf/thresholds.json` 与 `check-thresholds.mjs`：判据只在端点本身判一次。总约定「本地读数不对阈值」对本端点不适用：它没有 CI 读数，本地是唯一的判定环境，这与视觉档时期相同。

### 端点定义

- **样本**：release 前端产物（`dist/`，`vite preview` 提供）在 Playwright chromium、无 Tauri 后端（`tauri-stub`）下打开 fixture。每个 `delay === 16` 的 `setTimeout` 回调，记录回调本身的执行耗时（回调前后 `performance.now()` 之差），不含排队等待。16ms 回调即 `src/preview/lists.ts` 后台组扫描的切片调度。
- **门禁值**：3 轮全部样本合并后的 nearest-rank **p95**，MUST < 60ms。
- **正确性判定（同一次运行内，缺一判红）**：
  1. 每轮 16ms 回调样本数 > 190（少于它说明后台扫描没按切片跑完，读数不可用）；
  2. 滚到文末后，末项的显示编号是 `100000.[x]`（`docs/specs/lists.md` N1：由组首项起算，源码字面 `999999999` 不参与）；
  3. 编辑器文档与 fixture 逐字一致（渲染不改写源码）。
- **下界声明**：引擎是 Blink，不是产品的 WebKit；不含 Tauri IPC 与真实文件读取。读数只说明列表后台扫描的单次切片开销，不是打开 10 万行文档的端到端耗时。

### 工具链

- `scripts/perf/dense-list.mjs`：前提是 `dist/` 已是本次构建（gate all 在 `vite-build` 之后调用）。先等 1 分钟负载 < 3.0（每 15s 采样，最长 20 分钟）。这三个常量复用 `scripts/gate.sh` 的 IME settle 复核那一组：唯一真源是 `scripts/perf/load-wait.env`，gate.sh `source` 它，本脚本经 `scripts/perf/lib/load-wait.mjs` 读它；单跑本脚本读的也是同一文件，没有内置缺省值，文件缺失或读不懂即拒跑。`scripts/perf/load-wait.test.mjs` 断言两边同值，改一边即红。等不到照样测量，并打 `::warning::`。跑前跑后的 1/5/15 分钟负载打进日志，并写进结果 meta。端口（`LUMIR_PERF_PORT`，缺省 4373）被占即拒跑，不复用来历不明的服务。随后用 `tests/visual/playwright.perf.config.ts`（workers 1、retries 0、单用例上限 300s 只防挂死）跑 `tests/visual/perf/dense-list-callbacks.spec.ts`，退出码即判定。
- 浏览器用 Playwright 默认 launcher（Chromium 隔离口径见 [tests/visual/README.md](../../tests/visual/README.md)）。
- 端点先落盘 `.local/perf/dense-list-100k-callbacks.json`（总约定 schema，`contract` 记 60），再判预算：超预算那次的读数同样留档。脚本开跑前删除上一次的结果文件，陈旧读数不能冒充本次。

### 采样口径

- 3 轮。每轮重新 `goto` 并打开 fixture，等首个列表 marker 可见（单轮上限 20s）后取回该轮样本；3 轮样本合并计算。统计量由 `scripts/perf/lib/stats.mjs` 的 `summarize` 计算（M128：单次 max 是负载敏感的 flake，改为多轮取 p95）。
- 串行：gate all 里排在冷启动、keypress、打开文件、内存、阈值比较之后单独跑，机器上只有这一个浏览器。

### Fixture

- 端点内确定性生成，不入库：10 万行紧凑有序列表 `1. z` … `99999. z`，末行 `999999999. [x] z`，以 `\n` 连接（无尾换行）；文件名 `dense.md`，经 `tauri-stub` 提供。
