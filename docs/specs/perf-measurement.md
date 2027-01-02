# 性能测量方法学

现行规格见 [OpenSpec](../../openspec/specs/perf-measurement/spec.md)。合同按 ADR 0002 §6 和 [ADR 0019](../adr/0019-resident-memory-footprint-contract.md)；一次性校准额度已用完。参数由 [thresholds.json](../../tests/perf/thresholds.json) 提供。

## 总约定

| 产品合同 | 当前端点 | 本地判据 |
|---|---|---|
| 冷启动 <300ms | 启动进程至收到 ready | 每轮 median 相对回退 |
| 按键上屏 <16ms | 无头 Chrome 事件至双帧回调 | 每轮 fastMedian 相对回退和快样本下限 |
| 打开 1MB Markdown <100ms | 热缓存读文件和解码 | p95 <100ms；本地另有观察提示 |
| 常驻内存 <150MB | 首启画面进程组 phys_footprint 合计 | max <150MB |

本地 `scripts/gate.sh all` 判定回退。**相对通过不证明绝对达标，代理端点通过不证明产品体验达标。** 冷启动和按键的 300ms、16ms 不是当前自动拒合线。裁决绝对表现须在裁决者本机用对应的真实产品路径复测，报告机器、版本、负载和原始样本。没有测到的端点不得报达标。

使用 Node ≥22.4、release 前端和启用 `custom-protocol` 的 release 应用。本地两段构建成功后才测应用；冷启动和内存用 `--binary` 指定本轮 Cargo 报告的唯一主程序，不回退旧产物。二者通过 `lib/app-isolation.mjs` 创建临时 HOME/XDG 和无 `last_vault` 的合成配置，不访问用户资料。

每项结果为 `.local/perf/<metric>.json`，包含 metric、unit、contract、samples、median、p95、min、max、mean 和 meta（时间、运行环境、端点诊断）。中位数为排序后中间值，偶数取中间两项均值；p95 取第 `ceil(0.95 × n)` 项，从 1 开始。`contract` 是参照值，不代表该值已被检验。

### 相对回归门禁

冷启动和按键各保留最近 10 个合格轮次。先比较、后追加。设 B 为历史门禁值的中位数，回退为 `(本次值 − B) / B`，高侧散布为 `(窗口最大值 − B) / B`。

- 无历史或统计量变更：告警并跳过相对比较，用本轮有效读数起建新窗口。
- 历史 1–4 条：打印比较结果；仅本次值 >3B 时拒合。
- 历史至少 5 条：回退超过 `max(配置容忍度, 1.2 × 高侧散布)` 拒合。冷启动配置 40%，按键 60%。
- 快样本塌缩、无效值、缺结果不受上述豁免。判据按指标独立推进，一个指标失败不得冻结另一个，也不得把失败值写进自己的窗口。

## 1. 冷启动

`scripts/perf/cold-start.mjs`：先预热一次并丢弃，再启动 20 次。每次计时从 spawn 前到标准输出出现 `LUMIR_READY ` 行，超时 15s。使用外部墙钟时间而非应用自报的 setup 时长；后者只记入 `meta.appElapsedMsSamples`。这是新进程启动，不清系统缓存，也不测恢复用户文件。

## 2. 按键上屏

`scripts/perf/keypress-to-paint.mjs`：一次性 Chrome profile，加载 `dist/`。导航前安装探针；等 `lumir:app-ready` 和编辑器挂载（上限 15s），仅 `readyState=complete` 不够。再等两帧（上限 2s），安装采样钩子。通过 Chrome DevTools Protocol 注入 50 次按键，间隔 100ms，末尾再留两个间隔。每次从捕获阶段 keydown 到第二次 `requestAnimationFrame` 回调；收集不足 45 个样本即测量失败。

快样本为 ≤45ms 的部分；至少 5 个才计算其中位数 `fastMedian`，否则判 `fast-mode-collapsed`。全量统计、`fastCount`、`slowFraction` 同报，慢样本比例本身不拒合。

**引用读数须注明下界**：纯 Chrome 无 Tauri 后端，IPC 不通，编辑器不持焦，不走文本写入。测的是事件到帧调度，不含系统输入管道、合成器和真实屏幕呈现；Blink 不是 WKWebView。

## 3. 打开 1MB Markdown 文件

`scripts/perf/open-file.mjs` 先预读并校验 `tests/perf/fixtures/markdown-1mb.md` 恰好 1,048,576 字节（1 MiB），再测 50 次 `fs.readFile` 至 UTF-8 解码完成。合成文件只能由同目录 `gen-fixture.mjs` 确定性再生成。

本机七轮、每轮 50 次的热缓存 p95 为 0.40–0.76ms。为使远低于 100ms 的变化可见，本地 p95 ≥3ms 写 `watch: true` 并告警，**不判红**。该端点不含冷盘、Rust、解析、编辑器装载和渲染。真实首屏须另测打开请求到编辑器首帧，不能由本端点推断。

## 4. 常驻内存

`scripts/perf/memory.mjs`：默认 pane0，无 vault。ready 后空闲 10s，每隔 2s 采一次，共 5 次。pane1/2 为合成恢复诊断，不参与本门禁。每个样本以 `footprint -f bytes --noCategories` 取归属进程逐 PID 的 phys_footprint，求和后除以 2²⁰，记 MB。RSS 合计只作诊断，不得回退代用。

- 归属集合为应用进程树加启动前后差集中的 WebKit XPC。启动前快照按 PID 排除；之后外来判别、逐样本扣除和残留等待以 PID 与 `lstart` 共同标识进程。
- 仅在启动后晚于 `max(3s, ready 耗时 + 1s)` 创建且应用退出 5s 后仍存活的 helper 算外来，从两种合计和计数中剔除。早到却存活、创建时间不可解析，均判污染。晚到但随应用退出的仍计入。
- 剔除后任一样本 helper 超过 3 个、窗口内集合变化或上轮本应用 helper 等 15s 仍残留，整轮污染。无样本、未归因到应用、读数非正或非有限、任一归属进程缺 footprint 则不可测。整轮丢弃，重新拍基线，最多重测一次。仍失败则非零退出，不产出可用结果。
- 引用时附归属风险：晚建且长存的本应用 helper 可能误扣，快照 PID 复用可能漏算。用 `meta.attempts`、`attributed`、`excludedBaselineWebKit`、`foreignHelpers` 和 `rssSamples` 复核，不把诊断轮混入门禁。

## 5. 本地判定和 CI

本地四个采样脚本共用每轮新建的 `PERF_LOCAL_RUN_ID`。`node scripts/perf/check-thresholds.mjs --local` 核对本轮标识、非 CI 来源、指标、单位、合同、样本数量、有效性和摘要。冷启动核对预热和轮数，按键重算快样本，读取核对夹具大小和热缓存，内存核对 `phys_footprint`、窗格、稳定期与间隔。缺失或陈旧的结果判失败。

采样文件和 `.local/perf/gate-status.json` 均通过同目录临时文件原子替换。判据发布成功后，只用本轮内存中的判据原子更新 **Git 主工作树**的 `.local/perf/baseline/local.json`，不回读共享判据或样本。各工作树共用本机窗口，移除临时工作树不会丢历史；采样和判据仍在当前工作树。无法确认主工作树或默认基线路径含符号链接时拒绝读写。重复轮次、损坏历史或并发冲突拒写并报错。先保全损坏文件、查明原因，确认无写入者再移开损坏基线或残留的 `.lock` 目录；重建期不能当作完整比较。

隔离复验用 `PERF_RESULTS_DIR` 和 `PERF_BASELINE_FILE` 同时指定结果目录与基线文件。`node --test scripts/perf/local-baseline.test.mjs` 在临时目录回放六轮本机冷启动原始样本，其他指标为合成对照；第六轮比较前五轮，另注入回退与无效读数。回放不得写入日常基线。

CI 每夜或手动运行。无 `--local` 的比较只写判据；定时运行和 master 手动运行由 `update-baseline.mjs` 逐项写回独立缓存 `.local/perf/baseline/baseline.json`。CI 阈值为观察信号，不替代本地判定（ADR 0014）。

## 6. 本地浏览器预算

`scripts/perf/dense-list.mjs` 调度 `tests/visual/playwright.perf.config.ts`，不计入上述四项合同。仅用本轮 `dist/`，端口 `LUMIR_PERF_PORT` 默认 4373，已占用拒跑；Playwright 独立浏览器、单 worker 串行、无重试。跑前按 `scripts/perf/load-wait.env` 等 1 分钟平均负载低于 3，每 15s 采样，最多 1200s。超时仍运行，结合前后负载解读。

- **Chromium 密集列表**：3 轮各重新打开 10 万项紧凑有序列表。每轮 16ms 回调样本 >190，末项显示 `100000.[x]`，文档逐字不变。合并样本 p95 <60ms，结果见 `dense-list-100k-callbacks.json`。不含真实文件读取和 Tauri IPC。
- **输入法（IME）组合结束**：Chromium 和已安装的 WebKit。百万字符文档提交时语法树尚未覆盖末行，末行标记须恢复。入口 <50ms，必须采到收尾回调，链内 dispatch ≤1 次；扣除 dispatch 后至少一片 <15ms，最慢片 <30ms。合成事件不替代真机输入法验收，未运行的引擎不得报通过。
