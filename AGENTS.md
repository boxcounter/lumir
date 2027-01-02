# AGENTS.md — agent 入口

AI agent 会话的仓库入口（人的入口是 [README.md](README.md)）。本文件只放地图和无其他居所的规则；有居所的内容只给指针，不复制。
session 进度在 `HANDOFF.md`（git 外）。新会话第一句：「读 HANDOFF.md，继续 Lumir 的工作。」

## 项目

Lumir：本地文本工作台，当前定位 Emacs keybinding PKM（[ADR 0006](docs/adr/0006-agent-positioning-deferred.md)）。Tauri + CodeMirror 6（ADR 0002）。开发模式 AI-only（[ADR 0004](docs/adr/0004-development-and-openness-strategy.md)）：agent 起草并实现一切制品，Alex 只做裁决，不看代码。关键产品约束（性能合同、不改写源文件、非目标、配置即数据）以 [openspec/project.md](openspec/project.md) 为准。

## 按任务查规则

| 要做的事 | 先读 |
|---|---|
| 功能变更：提案、实现、归档 | [openspec-workflow.md](docs/process/openspec-workflow.md)（模板在 `docs/process/templates/`） |
| 修渲染 / 交互缺陷 | [rendering-defect-contract-first.md](docs/process/rendering-defect-contract-first.md) |
| 跨切面决策 | [docs/adr/](docs/adr/)、[adr-lifecycle.md](docs/process/adr-lifecycle.md) |
| 写断言、做评审 | [REVIEW.md](REVIEW.md)（worker 动工前、reviewer 出 verdict 前读） |
| 动前端或视觉场景、更新基线、起浏览器探针 | [tests/visual/README.md](tests/visual/README.md) |
| 真机验收、起 app、处理挡路实例、测试版、独占桌面 | [scripts/acceptance/README.md](scripts/acceptance/README.md) |
| push 后跟 CI | [ADR 0017](docs/adr/0017-ci-observation.md) |
| 编排、派子代理、选模型、配额耗尽 | [subagent-routing.md](docs/process/subagent-routing.md)、[docs/process/harness/](docs/process/harness/) 当前 harness 附录 |
| 打包、发布 | [release.md](docs/process/release.md) |
| 暂不修的问题 | [docs/backlog.md](docs/backlog.md)；已裁暂缓见 [standing-decisions.md](docs/specs/standing-decisions.md) |
| 基建准入、退出和周检 | [基建健康原则](docs/adr/0020-infra-health-principles.md)；`node scripts/infra-health.mjs` |
| 查历史决策 | [否决和撤回索引](docs/specs/rejected-changes.md)；归档默认不搜，需显式指定 `openspec/changes/archive/` |
| 放本地证据 | `.local/`（git 外），分桶见 `.local/README.md` |

## 门禁

入口 [scripts/gate.sh](scripts/gate.sh)（`quick` / `visual` / `all`，内容以其头部注释为准）。本地全绿才可提交合并请求；远端 CI 只跑便宜的确定性检查，视觉与性能以本地为准（[ADR 0017](docs/adr/0017-ci-observation.md)）。动过 `src/**` 或 `tests/visual/scenes/**` 必须本地跑 `visual` 档。
报告门禁结果：照抄 `GATE RESULT` 原文行并附退出码，SKIP 单列，不写「X/Y PASS」式复述。

## 何时找 Alex

只在下列情形事前找 Alex，其余一律先做，做完在报告里按批告知：

- **单向门**：改磁盘数据格式；写真实 vault 的语义；对外发布；删用户数据；推翻既有产品设定（Alex 的需求会推倒既有设定 / 逻辑 / 实现时，先讨论再动）。
- **价值、行为、审美取舍**：新行为与产品语义在实现前经节点 1（提案评审）；大 UX 改动先出可交互原型让 Alex 体验。
- **只有他能做的事**：本人操作、系统授权、凭据；新增模型服务商或改变成本、隐私、信任边界的路由调整。

不找 Alex：确定性缺陷（可复现、违背现行 spec 或既定标准、修法只有一种合理做法且不改产品设定）直接修，不走节点 1；已批准范围内不等开工口令；流程默认动作（派 reviewer、归档、重跑门禁、偶发失败归因）；基线更新；测试与门禁只换跑道或重跑；低影响、易回滚的小取舍；本会话产物的清理。经确认的范围、排除项和最新暂停指令优先。拿不准时问自己「Alex 能补什么我没有的信息」，答不出就自决。同一类题第二次想送裁，就把判据写成规则或断言。

## 给 Alex 的消息与路径

- 中文；不用内部编号（change slug、commit、场景号、评审条目号等）单独指代事物，必须提时就地说明。请求裁决时一条消息说清：发现了什么、为什么现在定、每个选项得失（含保持现状）、推荐与理由。视觉或交互取舍给可点原型或截图。
- 给 Alex 看的文件：写下时真实存在的绝对路径，不附 `open` 命令（Alex 在 Lumir 里用 quick open 打开）；不给仓内相对路径或「合并后才存在」的路径。文件在 worktree 里时，Alex 看完前不清理它；要清先复制到主仓 `.local/reviews/`。

## 安全底线（任何任务都适用）

- **信息卫生**：入库制品（原型 HTML、fixture、基线与截图、文档）不得含真实 vault 内容（人名、项目 / 目录 / 文件名、正文），一律合成；截图同理，只能重截清除。规则文本也不引用真实字符串。提交前对改动面做一次 text grep；改过原型 HTML 必须重截对应截图。
- **真实 vault 与 `~/.config/lumir` 只读**：测试只用合成 vault（`/tmp/lumir-m102-acceptance`）与隔离的 `XDG_CONFIG_HOME`；真实路径不落库，需要时由编排方在会话内提供。
- **不强退**：禁止 SIGKILL、`pkill -f` 这类模式匹配，禁止改代码或环境变量绕过 `assertNoForeignLumir`。只可正常退出确认不属于在途任务的 dev 实例；遇未保存修改、归属不明或可能有人在用，立即停手保留现场。
- **不接管日常实例**：测试版授权不含抢占输入、操作日常版或访问真实资料；不放宽目标闸口；系统要求本人批准时不代答。
- **浏览器不碰真实凭据**：不挂真实 profile / Cookie / Keychain；出现凭据授权框（如 `Chromium Safe Storage`）一律 Deny 并结束进程，不输密码、不点 Always Allow。

## 跨任务约定

- **变更默认直接切断**：方案里出现兼容、迁移、过渡、双写、保留旧路径时，先写出具体消费者（外部用户、已发布契约、不可逆数据）；写不出就直接切断，存量按孤儿处理并在代码注释写明；要迁移就一次迁干净。
- **harness 无关**：主干（判定、断言、契约）不依赖某个 harness 的专有能力，也不出现 harness 专有名词；专有细节放 [docs/process/harness/](docs/process/harness/) 对应附录。换 harness 时不得出现缺工具的阻塞，新增 harness 只加一个适配实现。
- **等待**：等自己的后台任务用当前 harness 的挂起等待原语或结束 turn，不在前台分钟级 `sleep` 轮询；无事件源的外部状态可 ≤60s 采样，须带诊断输出。

## 已移走的规则（去向）

- 基线更新、删改 UI 后核对、Chromium 隔离：`tests/visual/README.md`「更新基线」「浏览器启动口径与 Chromium 隔离」
- 起实例与白屏、代为退出、无人值守与窗口申报、测试版身份：`scripts/acceptance/README.md`「起实例前的环境纪律」「被挡住的非在途实例」「单机无人值守验收」「实例 flavour」
- 编排操作、worktree 即合即清、原型控制面板、AI 入口：`docs/process/openspec-workflow.md`「AI agent 操作与批次收尾」「有原型时的设计合同」「制品清单与轻流程」
- 模型调度、配额 runbook：`docs/process/subagent-routing.md`

## 本文件的维护

- 准入：能由门禁、测试或脚本判定的，写成断言，不写成文字；判不了且没有更近的居所才进这里，并写一句为什么判不了。来历留 git 与 ADR，不写进正文。
- 删除、合并、降级由 agent 直接做，按批告知 Alex；改「何时找 Alex」与「安全底线」两节须 Alex 先过目。
- 上限 8 KB（`wc -c`），超了先删后加。
