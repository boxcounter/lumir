# AGENTS.md — agent 入口

本文件是任何 AI agent 会话的仓库入口（人的入口是 [README.md](README.md)）。
原则：本文件只做**地图**和**无其他居所的规则**，不复制有 canonical 居所的内容——防漂移。
session 级进度在 `HANDOFF.md`（git 外）；新会话第一句：「读 HANDOFF.md，继续 Lumir 的工作。」

## 项目

Lumir：本地文本工作台，当前阶段定位为 Emacs keybinding PKM（[ADR 0006](docs/adr/0006-agent-positioning-deferred.md)）。Tauri（Rust core + 系统 webview）+ CodeMirror 6（ADR 0002）。开发模式 AI-only（[ADR 0004](docs/adr/0004-development-and-openness-strategy.md)）：agent 起草与实现一切制品，Alex 只做裁决，不看代码、不 review 代码。

## 文档地图

| 位置 | 内容 |
|---|---|
| [docs/adr/](docs/adr/) | 跨切面架构决策（为什么） |
| [openspec/](openspec/) | 功能规格：living specs + change proposals（做什么）；流程见 [openspec-workflow.md](docs/process/openspec-workflow.md) |
| [docs/specs/](docs/specs/) | 专项规格（性能测量方法学等） |
| [docs/process/](docs/process/) | 制品流程约定 |
| [docs/process/harness/](docs/process/harness/) | 各 harness 的专有操作附录（编排命令、等待原语、模型 alias、配额 runbook、computer use 能力入口）——主干只留中性口径与指针 |
| [docs/backlog.md](docs/backlog.md) | 暂不修 / 待裁决的 findings 队列——确定性问题直接处理，未决取舍才提请裁决（见硬规则），这里只收暂不修的；不再积在 HANDOFF.md |
| [REVIEW.md](REVIEW.md) | 反复踩过的坑与开工前检查清单（症状/根因/证据/防线）——**worker 动工前、reviewer 出 verdict 前必读** |
| `.local/`（git 外） | 本地证据与材料根：按使用场景分层（`acceptance` / `missions` / `probes` / `reviews` / `releases` / `design` / `reports`）；新证据落哪个桶的判据与 `test-results/` 旧路径对照见 `.local/README.md` |
| [scripts/acceptance/](scripts/acceptance/) | 真机验收套件（用法与场景格式见其 [README](scripts/acceptance/README.md)） |
| [tests/visual/README.md](tests/visual/README.md) | 视觉门禁口径与基线更新纪律 |
| `HANDOFF.md`（git 外） | 当前 session 状态、桌面复验现场；配额 / 恢复 runbook 的 harness 专有细节见 [docs/process/harness/](docs/process/harness/) |

关键约束（性能合同、不改写源文件铁律、非目标、配置即数据）以 [openspec/project.md](openspec/project.md) 为准，不在这里复制。

## 门禁（自验入口）

统一入口：[scripts/gate.sh](scripts/gate.sh)，输出机器可读（`GATE PASS|FAIL|SKIP` 逐行 + `GATE RESULT` 汇总），任一 FAIL 退出码 1。三档（`quick` / `visual` / `all`）的逐项内容与端口隔离参数以 `scripts/gate.sh` 头部注释为准（canonical 居所），此处不复刻。

与 CI 对应：`rust.yml` / `visual.yml` / `perf.yml` / `docs-check.yml`（PR 与 master push 强制）。远端 CI 只跑便宜的确定性检查：`visual.yml` 不跑 Playwright、`perf.yml` 阈值比较不判红（[ADR 0014](docs/adr/0014-ci-slimming.md)）；视觉断言与性能判定以本地 `scripts/gate.sh` 为准。

`visual` 档的跑道（并行 / 串行分段）与整档结果沿用（构建输入指纹相同即不重跑）以 `scripts/gate.sh` 头部注释与 [tests/visual/README.md](tests/visual/README.md)「跑道」节为准。本地全绿才允许提交合并请求；基线数字（测试数、场景数）以最近一次全绿输出为准，不背口头值。

**门禁结果的报告口径**：照抄 `GATE RESULT` 原文行并附退出码，不用「X/Y PASS」式复述——分母含不含 SKIP 只在 `scripts/gate.sh` 里定义，复述会丢掉这个口径（SKIP 必须单列，不得并进 PASS 数）。

`bindings-drift` 与提交纪律：改过 ts-rs 导出面的 change 会重导出 `src/bindings/**`，「先 `git add` / commit 这些重导出产物、再跑 `quick`」是**预期行为**——未进索引的漂移照旧报红并提示先 `git add`，已 `git add` 未 commit 只打一条 INFO，不再是一条假 FAIL（判据与来历见 `scripts/gate.sh` 头部注释）。

视觉门禁**分层**（依据 [tests/visual/README.md](tests/visual/README.md)）：
CI 的 `visual.yml` 只跑前端单测（`pnpm test`）、套件隔离断言与 `tests/visual` 的 tsc，不跑任何 Playwright 场景（ADR 0014）；
结构 / 计算属性断言与整页 / 元素像素对比都归本地 `scripts/gate.sh visual`。动过前端或视觉相关代码（`src/**`、
`tests/visual/scenes/**`）后必须本地跑一次，**CI 绿不代表视觉层没回归**。

## 真机验收套件（agent 执行，不进 CI）

行为判定的下沉通道：`node scripts/acceptance/run.mjs`（用法、场景格式、证据布局、已知边界见
[scripts/acceptance/README.md](scripts/acceptance/README.md)）。与视觉门禁分工：`tests/visual`
守布局/配色/间距（chromium 近似；结构与像素都在本地跑，见 ADR 0014），本套件守
**真实 WKWebView 下的行为正确性**（本地 agent 执行）。

- **执行时机**：dogfood 批次每次合并后、Alex 验收前，由 agent 先跑一遍；Alex 只看 FAIL 项与手感项。
- **维护权**：新功能 mission 的 tasks 必须附带「新增/更新验收场景」一项（随实现同 PR），否则套件会腐烂。
- **AI 入口**：新增或修改用户可见功能的 OpenSpec change，其 `tasks.md` 必须包含「AI 入口」一项：harness 里的模型能用上该功能的途径——工具，或重新生成 `lumir` skill 正文（`scripts/gen-lumir-skill.mjs`）；与用户无关的 capability 进豁免清单并写理由。文档门禁判「capability 无条目且未豁免」为 FAIL。
- **手感/审美不下沉**：表头双击选中手感、表格宽度观感、WKWebView 翻屏节奏等仍归 Alex，套件只留截图证据。
- **证据不入 git**：`.local/acceptance/`，与 perf 读数 `.local/perf/` 同惯例，Alex 抽审靠本地目录。
- **环境隔离**：套件自带 `XDG_CONFIG_HOME` 与合成验收 vault（`/tmp/lumir-m102-acceptance`），
  绝不读写用户的 `~/.config/lumir` 与真实 vault；dev 端口用 `LUMIR_ACCEPTANCE_PORT`（默认 1430）
  与 Alex 手头的 1420 隔离。

## 硬规则（无其他居所）

本节条目均经 Alex 裁决或在 Alex 监督下沉淀：修订、删除、降级均须 Alex 过目；诞生时间与出处靠 git 历史与 REVIEW.md 追溯，不在正文标注。**出口判据**：某条的防线被门禁脚本 / 工具完全机器化（不靠人读也能拦住）后，该条降级为指针并入相关流程文档，不再单列——降级同样须 Alex 过目。

### 纪律（长期有效的裁决级约束）

- **HANDOFF.md 永不入 git**。
- **发现问题先判断处理权，不默认排入 backlog**：已批准目标内、按现行合同可判定的缺陷直接立项修复和验证。只有涉及产品取舍、超出批准范围或需要调整已定优先级时才向 Alex 提议；普通排期由 agent 自决。backlog 只收已裁决暂不修、确需等人或客观上无法立即处理的事项。
- **影响面升级线**：Alex 提的需求若对既有产品设定 / 逻辑 / 实现有重大影响乃至推倒重做，**先告知 Alex 并讨论，不得蛮干**。判定与举证责任在编排方 / agent：规划期发现即升级；worker 实施期发现按当前 harness 的 agent 间消息通道升级给编排方，由编排方报 Alex（通道见 [docs/process/harness/](docs/process/harness/)）。
- **已裁决事项不等开工口令**：批准过的方案（含明确的同类批量授权）在范围内直接实施、验证并接续下一批；不因涉多个文件、重建、换批而反复询问。经确认的范围、排除项和最新暂停指令优先；新意图、生产影响、不可逆操作或实质扩权必须另有明确批准。只停依赖该决定的操作。
- **可自决清单（不问 Alex，做完在报告里知会）**：下列事项由 agent / 编排方直接决定并执行，MUST NOT 作为裁决点抛给 Alex——
  - 确定性缺陷（可复现、违背现行 spec / CommonMark 等已定标准、修法不改产品设定）直接立项修；
  - 流程内的默认动作：派 reviewer、节点 2 归档（按 [openspec-workflow.md](docs/process/openspec-workflow.md) 默认不送裁）、重跑门禁、偶发失败的重跑与归因记录、机器忙时的 perf 闲时重测；
  - 已有裁决明确覆盖的同类事项（例如同安全边界内扩展验收场景）。先例用于判断做法，不是新授权；仍逐项核对技术准入与原断言；
  - 自己会话产物的清理（分支、worktree、端口与进程）；
  - 低影响、易回滚的小取舍（数值微调、措辞、排期先后）。
  只有这些才找 Alex：价值 / 行为 / 审美裁决、影响面升级线、硬规则命中的人肉裁决点（如无原型核对的基线变化）、需要他本人操作或凭据的事。拿不准时先自问「我的信息缺口是什么、Alex 能补什么」，答不出 Alex 独有的信息就自决。
- **给 Alex 的消息：中文、无内部编号、可直接决策**：与 Alex 对话一律中文（代码、命令、专有名词保留原文），子代理产出的英文转述后再给。MUST NOT 用内部编号单独指代事物（文案 D 编号、验收场景号、commit hash、mission / change slug、评审条目号 P1-1 等）——必须提时就地一句话说明它是什么。请求裁决时一条消息说清：发现了什么、为什么现在要定、每个选项得到什么 / 代价什么（含保持现状）、推荐与理由；Alex 看不懂视觉或交互取舍时，给可点击的原型或截图，不给纯文字描述。
- **基线更新分两种**（[tests/visual/README.md](tests/visual/README.md#更新基线)）：有在先裁决的原型 / demo 且实现与之一致，或已证明只是技术调整、无视觉变化，由 agent 逐张核对、留证并直接处理。未覆盖的视觉变化（含原型外变化）仍须在更新前给 Alex 看截图；容差内通过不证明画面相同。
- **仓库信息卫生**：任何入库制品——原型 HTML、测试/视觉 fixture、视觉基线与原型截图、文档——MUST NOT 包含真实 vault 内容（真实人名、真实项目/目录/文件名、真实文档正文），一律用合成 fixture；含截图类二进制（内容以像素形式存在，只能靠重截清除）。纪律文本本身也不得引用真实字符串——检索针只活在当次会话，不落 git。提交前对改动面做一次 text 级 grep 清扫。动过原型 HTML 必须同步重截对应截图——HTML 清了而截图没重截等于没清。
- **原型控制面板**：交互原型 MUST 在页面内置可点击的控制面板（切屏 / 切主题等全部选项点击可达），不得要求人手改 URL query；query 参数（如 `?screen=` / `?theme=`）保留作深链，截图脚本用显式参数（如 `&panel=0`）关面板。
- **给 Alex 的路径必须当下可开，且在审阅期间不失效**：凡让 Alex 审阅/查看的文件，给出写下时真实存在的绝对路径，并附一条可整段运行的 `open` 命令；禁止仓内相对路径，也禁止「分支合并后才存在」的路径。路径位于 worktree 时，Alex 看完前不得清理该 worktree；如果必须提前清理，先把文件复制到 git 外、不随清理轮换的位置（如主仓 `.local/reviews/`），再给新路径。与用户级 AGENTS.md「给我的材料零前置知识」同源，仓内钉给编排方与所有 worker。
- **变更默认直接切断**：见到「兼容」「迁移」「过渡」「双写」「保留旧路径」这类方案字样，先回答「消费者是谁」——零读者 / 单用户场景一律直接切断（不双写、不留过渡期；存量制品按孤儿先例「不再续写、不做迁移」处理，并在代码注释就地写明），需要迁移就一次迁干净。只有能指名具体消费者（外部用户、已发布契约、不可逆数据）才允许兼容层，且必须在提案里写出该消费者作为举证——写不出来就等于没有。
- **harness 无关**：仓库的 agent 侧流程与工具链，主干（判定、断言、契约）MUST NOT 依赖某一个 harness 特有的
  能力。harness 特有能力 SHALL 隔离在适配层里，实现手段不限（能力端口加发现、显式分支、会话内 agent 执行等）。
  判据：换一个 harness 时 MUST NOT 出现「缺某个工具 / 某个模式不存在」这类阻塞；新增 harness 接入时 SHALL
  只需提供一个适配实现，MUST NOT 改主干。新增或修订文档 MUST NOT 在主干里引入 harness 专有名词，
  harness 专有细节 SHALL 落在该 harness 的附录里。

### 操作流程（机器 / 工具 / 协作通道的使用）

- **编排操作**：worker 必须在 mission 分支提交；合并前清 `.review-worktree` 残留（`git worktree remove --force`）；规划分支 slug 须与历史分支（含 abandoned）逐一核对；resume reviewer 时核对 assigned reviewer 是否正确；批次收尾顺带 `git push origin master` 保持两端同步。harness 专有的编排命令按 harness 分文件收在 [docs/process/harness/](docs/process/harness/)。
- **CI 观察者：推送方对每次 push 的远端终态负责，等待与批次完成分开**（Alex 2026-10-24 裁决 A；2026-12-25 按 [ADR 0017](docs/adr/0017-ci-observation.md) 改准收尾口径）：每次 `git push origin master` 后，推送方（编排方）必须用 `gh run list --branch master`（或等价渠道）把该次 push 触发的**每条 workflow** 与提交对应起来，跟进到终态——`success` / `failure` / `cancelled` / `timed_out` 都算终态，`queued` / `in_progress` 不算；应跑未触发记「缺证」，确实无需触发记「不适用」。推送后的无关工作不等远端，报告写「已合并，远端待确认」。结束普通功能批要求适用的确定性检查通过（`rust` / `docs-check` / `visual`，以及 `perf` 的夹具测试与构建步骤，按步骤级结果判断，不按工作流名称）；仅 `perf` 的读数采集、阈值比较、上传与基线写回这类纯观察项，在有可靠接手者（已接收且失败时能送达，仅留交接笔记不算）时可异步，报「功能已交付，仍有观察项」并附负责人与状态；没有可靠接手者就保持待确认、由推送方继续跟进。**宣称「所有远端检查通过」或「全绿」须已取得要求的全部终态**；检查缺失、构建未证实、失败未分类时不得报全绿。任一失败须继续处理（修复重推，或查明原因并记录），报告附 run 链接与原因；已知代码失败时停止依赖它的合并与交付，新的绿色提交不抹掉旧失败。分诊先定类别：日志里有具体断言 / 编译错误才是代码失败，直接分诊；无失败用例的中途结束、没有运行器属环境类，有证据时重跑一次并在报告注明，重试仍失败写「未获结果」，同一提交每次尝试都保留，取消 / 超时 / 没有运行器不得记为通过。正式安装包仍按 [release.md](docs/process/release.md)，被打包提交的 CI 须已全绿。本地门禁全绿（`scripts/gate.sh`）是提交合并请求的前置，远端 CI 是第二信号，两者分工不互替；Alex 不承担观察者职责。
- **worktree 即合即清**：mission 合并后立即清掉对应 worktree（`git worktree remove`，残留仅 gitignore 产物如 node_modules/target 时加 `--force`），不攒到批次 teardown；批次 teardown 只是兜底通道。磁盘占用自查按当前 harness 的 worktree 根目录（路径见 [docs/process/harness/](docs/process/harness/)）。
- **视觉门禁卫生**：删除/移动 UI 元素后，用 `git log -1 -- <png>` 核对该元素出现过的所有整页基线是否在本次提交里更新（worktree 检出会重置文件时间戳，不能用 mtime 判断）；拿不准时用 `scripts/visual/run.sh --stale-check <spec>` 做零容差核对——容差收紧到 0.001 之前，「删左栏 UI」级变化曾静默假绿。
- **真机复验**：`pnpm tauri dev` 起真实 app，用**当前 harness 的 computer use 能力**操作（按宿主许可核验目标身份）；桌面验收 vault：`/tmp/lumir-m102-acceptance`；用户真实 vault **只读**（真实路径按信息卫生纪律不落库，需要时由编排方在会话内提供）。该能力的入口与安装方式按 harness 分文件收在 [docs/process/harness/](docs/process/harness/)。**白屏陷阱**：`cargo test` 会把 `target/debug/lumir` 重编译为不带 `custom-protocol` 的 dev flavour，此后裸二进制起 app 会去加载 devUrl `http://127.0.0.1:1420` 而整窗白屏；起实例前须重新 `cargo build --features custom-protocol`（或直接用 `pnpm tauri dev`）。
- **阻挡验收的非在途 Lumir dev 实例可代为正常退出**（Alex 2026-10-24 裁决；**仅前台跑道**——只跑后台跑道与能力探针时外来实例在场不拒跑、也无需退出，口径见 [scripts/acceptance/README.md](scripts/acceptance/README.md)「输入投递」节「外来实例」一段，Alex 2026-12-20 裁决）：验收套件的**前台跑道**被**非本任务**的 Lumir dev 实例（`target/debug/lumir`）挡住（起跑自检 `assertNoForeignLumir` 拒跑、退出码 2）时，先确认该实例**不属于任何在途任务**（判据、核实与登记口径见 [scripts/acceptance/README.md](scripts/acceptance/README.md) 的「被挡住的非在途实例：可代为正常退出」节）；确认后 agent 可代为**正常退出**——⌘Q / 应用「退出」菜单，随后核实进程真的退出。禁止 SIGKILL、禁止 `pkill -f` 这类模式匹配、禁止改代码或环境变量绕过 `assertNoForeignLumir`。安装版不适用这条通用代退授权，使用下条受保护的暂停流程。**异常边界**：未保存修改、归属不明、正常退出失败或可能有人使用，立即停止该实例操作，保留现场，先只读查证。禁止强退、代选丢弃或替用户保存；仅缺 Alex 独有的信息、决定或操作时才问，其他工作继续。真实 vault 仍**只读**；代为退出必须登记进完工报告（pid / 二进制路径 / 起于何时 / 归属判据）。
- **单机无人值守验收由 agent 负责选路**（Alex 2026-12-26 裁决）：接手就检查必要的现场条件，不让 Alex 记睡前清单。先跑不依赖桌面和已验证可共存的工作。只有独占工作确实需要，且其他前置条件已经满足时，agent 才主动请求[安装版安全暂停](scripts/acceptance/README.md#单机无人值守验收)，不得要求 Alex 手动退出（下述驱动不提供暂停的情形除外）。当前驱动不提供暂停能力时（例如经会话转接、只放行测试版的驱动；Alex 2026-12-31 裁决不在其上补暂停），把需独占的队列一次申报，请 Alex 自行关闭日常版；不得为此放宽目标闸口或改道操作日常版。显式请求是编排方对工具的选择，不是逐次请示。必须保留全机互斥、身份复核、保存全部的本次成功证据、正常退出守卫、原进程消失确认及退出后复检；不自动重开。资格不足、锁屏、宿主拒绝、用户操作或保护失败即停止相关动作，不能改道绕过；只向 Alex 报告他才能解决的事项，不阻塞其余工作。新入口必须证明常驻时的合法完成路径和危险时的拒绝路径，不能只证明会拒绝。
- **专用测试版按需使用**：在正常工作会话中完成开发、测试、修复和回归。既定范围内启动、重建或重跑专用副本，不逐次请示、不要另开验收会话让 Alex 搬运结果。每次仍核实隔离、目标身份、现场与宿主许可；系统要求本人批准时不得代答，无法确认就停止相关操作。测试版授权不包括接管日常实例、抢占输入或访问真实资料。**测试版固定身份**：打包测试版只用包标识 `com.lumir.app.acceptance`，开发版只从已批的固定路径起；不用随机后缀标识，不从 worktree 路径直接起；该身份上的「总是允许」覆盖它的所有构建与副本（授权按包标识记、不核签名），所以该标识 MUST NOT 用于测试版以外的构建；测试版在进程最早期切到隔离 HOME / XDG；启动前比对构建指纹（[scripts/acceptance/README.md](scripts/acceptance/README.md)「实例 flavour」）。撤销：在当前 harness 的授权设置里撤掉该身份的总是允许。
- **Chromium 隔离**：浏览器探针 / 截图优先用 Playwright 默认 launcher；必须直接启动 Chrome 时，MUST 用独立临时 `--user-data-dir` 并带 `--use-mock-keychain`、`--password-store=basic`，MUST NOT 挂真实浏览器 profile / Cookie / Keychain。出现凭据授权框（如 `Chromium Safe Storage`）一律 Deny、结束进程并修正启动参数——不得输入密码或点 Always Allow。参数用途、授权框归因与处置见 [tests/visual/README.md](tests/visual/README.md)。
- **机器窗口申报口径**：先做不占用桌面的工作。确需协调独占时一次申报整个队列（含构建及核验），不按场次申请。已交接范围内预计时长增长，知会新的总时长后继续，不等再次批准。明确截止、用户收回或接管时停下；不把预计时长改写成新的用机许可。
- **配额 / 模型不可用 runbook**：主模型与子代理模型解析到同一个 provider alias 时，provider 额度耗尽即全瘫（判据：主模型与子代理同时不可用）。恢复顺序：先换 provider，仍不可用再降到低成本档模型，然后 resume 原会话、从当前 harness 的通信记录 + `HANDOFF.md` 恢复上下文。具体命令、配置路径与 alias 是该 harness 的专有细节，按 harness 分文件收在 [docs/process/harness/](docs/process/harness/)。
- **worker 等待纪律**：等自己的后台任务一律用当前 harness 的挂起等待原语（挂起零 LLM 请求、完成即唤醒；原语名按 harness 分文件收在 [docs/process/harness/](docs/process/harness/)）或结束 turn（回复经 resume 送达）；禁止前台分钟级 `sleep` 盲等轮询。只有无事件源的外部状态（锁文件、磁盘水位）允许 ≤60s 短采样，且采样须带诊断负载。编排方每次 spawn/resume worker 时在 instructions 里显式写入本条，不靠 worker 自觉。

## 子代理模型调度

动机：配额紧，执行层尽量压到不占配额的模型；安全网是机器验收（gate / 测试 / 验收套件）+ 强 review。分流标准**不是任务难度，而是「失败能否被机器立刻抓住」**；拿不准「有无机器验收」时按没有处理（升档）。

**模型档位以当前 harness 的可用模型为准**：分三档——「低成本档」（执行层默认）、「中档」（强推理，但仍由机器验收兜底）、「强档」（判断层）。档位是能力等级，不绑定具体模型：每档可以有多个同级模型，组成该档的候选池；同档模型能力视为等价，但候选池有优先级：编排方派发时取池中第一个可用的，不可用（配额耗尽、未授权）时按序换同档下一个，不降档。各 harness 每档的候选池、池内顺序与可用模型查询方式见 [docs/process/harness/](docs/process/harness/)，主干不写模型名。已批准候选池内按既定档位和顺序调度、故障切换不逐次请示。新增服务商或调整模型分档、路由政策若改变成本、隐私或信任边界，须 Alex 裁决；不得以调度为由自行扩权或降档。harness 只凑得出两档时，中档并入强档；只有一档时按低成本档用，判断层任务升到它。

| 任务类型 | 模型档位 |
|---|---|
| 有机器验收的开发（做完须过 gate / 测试 / 验收场景判定）；文案 / 文档 / 数值类、机械批量活；代码库探索定位（explore） | 低成本档 |
| 视觉机械改动：样式值替换、视觉场景断言 / 文案 / fixture 调整、基线重截执行、原型 HTML——派发前先要求把期望效果写成机器断言（断言先行） | 低成本档 |
| 机械核验与证据复跑：mission tasks 对账、门禁输出比对、scope 越界检查、gate / 验收套件复跑、截图归档 | 低成本档 |
| 无机器验收的判断类开发（交互手感、新功能设计、结构调整）；探针 / 探错类步骤（结果未知、需设计退路，探针通过后的照章实现段仍归低成本档） | 低成本档 |
| 复杂实现：推理要求高于执行层、但仍有机器验收兜底（跨模块重构、疑难缺陷定位、需要长链路推理的实现） | 中档 |
| 复杂任务、review 判断层、像素表现本身的改动（`src/style.css` 全局面、`src/preview/**` 渲染语义）——「看着对不对」是唯一判据的活 | 强档 |

执行规则：

- **显式指定模型**（alias 或 model id），不依赖默认值；**prompt 写窄**：已知路径 / 行号 / 测试命令直接写进派发 prompt，砍掉子代理的探索消耗。
- **worker 去留按上下文判断，不按「在途」**：优先 resume 现有 agent（新实例要重读仓库）。判据是两种代价的比较——原地换模型要付一次整段上下文重发，重开要付一次重读 + 重建；当前上下文（会话 `totalTokens`）明显低于重读成本时原地换更强模型继续，拿不准时以该 harness 预算的三分之一为界。上下文接近或超过压缩阈值 → 不再续用，从 durable 制品（分支、mission tasks、HANDOFF）起小的新 worker 接手。预算与具体数值见 [docs/process/harness/](docs/process/harness/)，随 harness 更新。
- **长活 worker 批次收尾即清**：不跨批次留大上下文 worker；不在一个步骤中途换模型（丢当前步骤，且吃一次缓存失效）。正在跑不可中断的验证（门禁 / 验收 / 长批处理）时，等这一步落地再收。要交接就让新 worker 读制品，不让旧 worker 写总结——总结按旧 worker 的上下文计价。
- **「UI 批次」不自动升档**：设计已裁决、照章落地、有验收场景 + 视觉门禁兜底的 UI mission 归低成本档；升档触发条件仍是「无机器验收的判断类」。
- **评审分层**：低成本档先做机械核验层并产出结构化核验报告（核验里需要更深推理的跨模块一致性 / 疑难复现用中档），强档只做判断层；代码类 mission 的评审判断层不降档——评审是低成本档 worker 的安全网；验收 oracle 全机器判定的 mission（如纯文档修订）可试行「低成本档审 + 强档抽审」。
- 编排方自身模型不降：路由错误代价高于配额节省。

## 工作流分工速查

- **开工前必读**：worker 动工前与 reviewer 给 verdict 前先过一遍 [REVIEW.md](REVIEW.md)，逐条对一眼自己的改动面；重复踩到表内某条时把新现场补进该条证据，不另起条目。
- 功能变更（新能力、行为修改）→ OpenSpec change（提案评审 → 实现 → 归档）。节点 1（提案评审）须有明确批准；范围内的同类扩展可引用已覆盖该项的批量裁决，不重复送审；节点 2（归档放行）默认不找 Alex——独立 reviewer clean/merge + 机器对账 + 要求的门禁与真机证据齐即由编排方归档，归档提交后还须 `--archived` 审计 PASS 才算完成；只有价值 / 行为裁决未决、审美手感、影响面升级、评审异常、证据缺口五类例外才送裁；有序 change 链批量裁决、小变更合并送裁、材料不构成阻塞、依赖按真实文件冲突——五要件与全部口径以 [openspec-workflow.md](docs/process/openspec-workflow.md) 为 canonical，此处不复刻。
- 跨切面架构决策 → ADR。
- 渲染/交互缺陷修复 → 合同先行（[rendering-defect-contract-first.md](docs/process/rendering-defect-contract-first.md)）：先定位不变量条款 + 属性测试，禁止只做案例级补丁。
- 拿不准归属：只影响一个 capability 走 OpenSpec；影响多个 capability 的结构关系或推翻技术选型走 ADR。
