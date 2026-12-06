# Proposal: 让 agent 侧工具链与流程文档 harness 无关

- Change ID: harness-agnostic-docs-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-06，Alex 在 `/align` 对齐中回话）**：五个问题全部采纳推荐——驱动层形态 A、
> 顺序 A、harness 无关上升为长期口径、文档范围 A、验收判据 A。
> 本 change 只做文档口径；验收套件驱动层解耦是**另一个 change**。
>
> **追加裁决（2026-12-06）**：采纳「能力端口 + 每个 harness 一个驱动实现 + 文档附录化」；
> 硬规则用**结果导向**措辞（不把「按 harness 分支」写成手段）。DSH 侧研究结论：DSH 自带
> `dsh --profile cua-mcp`（stdio MCP，暴露 `cua_run_code`），套件可经一层 shim 不改代码运行。
>
> **节点 1 通过（2026-12-06，Alex 原话）**：「该 proposal 我没有其他疑问」。
> 唯一修订是术语：harness 侧能力叫 **computer use 能力**，套件侧适配层叫**驱动**（见 What Changes 第 9 条）。
>
> **追加裁决（2026-12-06，Alex 过目接受）**：硬规则节 6 条未点名条目的中性化经 Alex 2026-12-06 过目接受
> （影响面升级线 / 已裁决事项不等开工口令 / 给 Alex 的路径必须当下可开 / CI 观察者 / worktree 即合即清 /
> worker 等待纪律）；硬规则正文一个字未动。
>
> **追加裁决（2026-12-06，Alex 裁「扩面修」）**：`scripts/acceptance/README.md` 三处现行指令里的
> 「经 tower / 问 tower」改「编排方」（原 P2-3）。提案第 5 条括号里的三项（依赖、用法、驱动层说明）按**描述性**读，
> 因此本次扩面不需要重走节点 1。

## Why

2026-12-06 把 Lumir 的开发从 Kimi Code 换到 DeepSeek Harness 时，仓库的 agent 侧约定有三处直接失效：

- 真机验收套件的驱动层写死 KimiCU 的 MCP 客户端（`scripts/acceptance/lib/cu.mjs:10`），机器上没有 `kimi-cu`
  就整套跑不起来（`scripts/acceptance/run.mjs:453`）。
- `AGENTS.md` 的「操作流程」以 tower 模式为前提（tower 操作、worker 等待纪律、TowerSend 升级），DSH 没有 tower 模式。
- 「子代理模型调度」的 alias（`k3.1-pro` / `deepseek/deepseek-flash`）是 Kimi Code 的模型名，DSH 下不存在。

后果：换 harness 的第一天，agent 要么被卡住，要么绕过约定。文档口径绑定在某一个 harness 上，等于把
「换 harness」变成一次返工。

## What Changes

1. `AGENTS.md` 硬规则新增一条「harness 无关」（原文见下，Alex 2026-12-06 已采纳）。
2. `AGENTS.md` 的 harness 专有表述改中性：tower 操作 → 当前 harness 的编排能力与 mission 记账；
   KimiCU 真机复验 → 当前 harness 的 computer use 能力；子代理模型调度表 → 以当前 harness 的可用模型为准 + 示例；
   配额 runbook → 标注为 Kimi Code 专属并给中性替代。
3. `docs/process/openspec-workflow.md`：节点 2 五要件与批次收尾里的「tower」主语改中性，并注明 tower 是
   Kimi Code 下的实现。
4. `docs/process/real-machine-acceptance.md`：KimiCU 改成「当前 harness 的 computer use 能力」；历史记录段不改。
5. `scripts/acceptance/README.md`：**只改规范性段落**（依赖、用法、驱动层说明），历史现场记录逐字保留。
6. `README.md`：1 处 harness 专有表述。
7. `docs/specs/standing-decisions.md`：新增一条长期口径。
8. **抽附录**：harness 专有的操作细节（tower 命令、TowerSend、`WaitFor`、`kimi-cu` 安装、模型 alias、
   配额 runbook）从 `AGENTS.md` 移到 `docs/process/harness/<name>.md`，每个 harness 一份；本 change 先落
   `kimi-code.md` 与 `dsh.md`，`AGENTS.md` 只留中性口径与指针。
9. **术语口径**：harness 侧提供的能力统一叫 **computer use 能力**（Kimi Computer Use、DSH Computer Use 属同一类）；
   套件侧把它翻译成 8 个工具的那层叫**驱动**（driver）。两者不混用。

### 硬规则（Alex 2026-12-06 采纳，落盘时逐字使用）

> **harness 无关**：仓库的 agent 侧流程与工具链，主干（判定、断言、契约）MUST NOT 依赖某一个 harness 特有的
> 能力。harness 特有能力 SHALL 隔离在适配层里，实现手段不限（能力端口加发现、显式分支、会话内 agent 执行等）。
> 判据：换一个 harness 时 MUST NOT 出现「缺某个工具 / 某个模式不存在」这类阻塞；新增 harness 接入时 SHALL
> 只需提供一个适配实现，MUST NOT 改主干。新增或修订文档 MUST NOT 在主干里引入 harness 专有名词，
> harness 专有细节 SHALL 落在该 harness 的附录里。

## Non-goals

- **不改验收套件代码**：`lib/cu.mjs`、`run.mjs`、场景文件都不动——那是解耦 change 的范围。
- **不重写历史记录**：changelog、现场证据、`.tower/comms/**` 引用里的 KimiCU / tower 字样逐字保留。
- **不动 `.tower/`**：git 外，且是 Kimi Code tower 的状态。
- **不引入机器判据**守这条规则：白名单维护成本高于收益，先靠 review。
- **不为其它 harness 预写适配层**。

## Impact

- 影响的 specs：无（零产品行为变更，`skip_specs: true`）。
- 影响的文件：`AGENTS.md`、`README.md`、`docs/process/openspec-workflow.md`、
  `docs/process/real-machine-acceptance.md`、`scripts/acceptance/README.md`、`docs/specs/standing-decisions.md`、
  新增 `docs/process/harness/kimi-code.md` 与 `docs/process/harness/dsh.md`。
- 合并顺序：本 change 不改场景文件与套件代码，可先合；steer mission 与解耦 change 各自在其后。
- 关联约束：`AGENTS.md` 硬规则节的修订须 Alex 过目；历史记录不追溯改写。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `docs/harness-agnostic-dec06`：实现提交 `94c354b5` + 记录提交 `ba0de520` + 独立评审返修提交（P1-1 / P2-1 / P2-2 / P2-4 / INFO-1 / INFO-2 / INFO-3 / INFO-4 / P2-3 扩面，hash 见本分支 `git log`）；分支 tip `ac5f46ef`，已合并进 master（合并提交 `727db939`，已 push 到 `origin/master`） |
| released | 不适用 | 本批不打包 |
| machine PASS | 是 | `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 39 passed, 0 failed (39 items)`，退出码 0；`bash scripts/docs-check.sh` → `docs-check: PASS（ADR 8 份结构合法 + … + 验收套件语法与自测通过）`，退出码 0 |
| native PASS | 不适用 | 纯文档 change，无真机项 |
| archived | 是 | 归档提交 `58bc3c2c`；`node scripts/openspec-archive-check.mjs --archived harness-agnostic-docs-dec06` → `openspec-archive-check: PASS（openspec/changes/archive/2026-12-06-harness-agnostic-docs-dec06 没有 specs/ 增量，无需对账）`，退出码 0（2026-12-06）；详见本节「归档后记录」 |

**任务 2.4 的 grep 计数证据**（case-sensitive 出现次数，改前 → 改后；`kimi-cu` / `KimiCU` / `tower` / `k3.1` / `deepseek-flash`）：

| 文件 | kimi-cu | KimiCU | tower | k3.1 | deepseek-flash |
|---|---|---|---|---|---|
| `AGENTS.md` | 0 → 0 | 1 → 0 | 16 → 0 | 3 → 1 | 6 → 4 |
| `README.md` | 0 → 0 | 0 → 0 | 1 → 0 | 0 → 0 | 0 → 0 |
| `docs/process/openspec-workflow.md` | 0 → 0 | 0 → 0 | 16 → 6 | 0 → 0 | 0 → 0 |
| `docs/process/real-machine-acceptance.md` | 1 → 1 | 6 → 4 | 2 → 2 | 0 → 0 | 0 → 0 |
| `scripts/acceptance/README.md` | 4 → 2 | 85 → 76 | 19 → 16 | 0 → 0 | 0 → 0 |
| `docs/specs/standing-decisions.md` | 0 → 0 | 0 → 0 | 6 → 6 | 0 → 0 | 0 → 0 |

改后仍留在主干里的命中分两类（逐条看过 diff 确认，不是按计数推断）：

- **历史记录 / 现场证据 / 机器判据里的路径引用**（本轮按纪律逐字保留）：`real-machine-acceptance.md` 的 Why（M116 实证）、「实现落地（M135）」偏差记录与「覆盖映射（实现态）」；`scripts/acceptance/README.md` 的「已知边界」实测记录、动作表里的 M 号现场与 `.tower/comms/**` finding 指针；`openspec-workflow.md` 的 `.tower/comms/findings/` 路径与新增的「tower 是 Kimi Code 下的实现」指针式注解（该注解按 INFO-1 补了一句口径说明：硬规则把主干定义为判定 / 断言 / 契约三类，指针式注解不属这三类）。
- **已按 Alex 2026-12-06「扩面修」裁决改中性的规范性指令**（不是历史记录）：`scripts/acceptance/README.md` 的「被挡住的非在途实例：可代为正常退出」与「安装版显式暂停」两节里三处「经 tower / 问 tower」（`:566` / `:573` / `:606`）已改成「编排方」，与 `AGENTS.md` 同口径；裁决依据与扩面不重走节点 1 的理由见节首「裁决留痕」与下文「已修 finding」。该文件里剩下的 tower 命中全是历史 attribution（`tower 定` / `tower 已批此口径` / `tower 纪律明令`）、`.tower/**` 路径与 finding 指针，逐字保留。

`AGENTS.md` 剩下的 `k3.1` / `deepseek-flash` 是模型调度表里按 proposal 第 2 条保留的**示例 alias**；强档行尾的 Kimi Code 专有细节「Agent 工具里也可用 alias `primary`」已按 P2-2 从主干删除，只留在 `docs/process/harness/kimi-code.md`。

harness 专有细节的落点：[docs/process/harness/kimi-code.md](../../../../docs/process/harness/kimi-code.md) 与 [docs/process/harness/dsh.md](../../../../docs/process/harness/dsh.md)。

**已修 finding（P2-3，独立评审提出）**：`scripts/acceptance/README.md:566` / `:573` / `:606` 三处现行指令的「经 tower / 问 tower」已改成「编排方」。裁决依据：Alex 2026-12-06 裁「扩面修」，并确认提案第 5 条括号里的三项（依赖、用法、驱动层说明）按**描述性**读，因此扩面不需要重走节点 1。本 change 至此没有未修 finding，`docs/backlog.md` 无需为此加条目。

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

### 归档后记录（2026-12-06）

- 合并与推送：分支 tip `ac5f46ef` 合并进 master（合并提交 `727db939`），已 push 到 `origin/master`。
- 合并前门禁（master `727db939`）：`GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0；日志 `.local/missions/steer-dec06/gate-quick-master-docs.log`。
- 归档提交：`58bc3c2c`（`chore(openspec): 归档 harness-agnostic-docs-dec06（零 delta；修链 2 处；链接门禁绿；backlog 队列条目核销）`）。
- 包装器输出：`Task status: ✓ Complete`；`Change 'harness-agnostic-docs-dec06' archived as '2026-12-06-harness-agnostic-docs-dec06'.`；零 delta，无 living spec 变更。
- 修链读数：`归档后修链 2 处（扫过 2 篇 Markdown / 2 条相对链接）`——`proposal.md:112` 的 `../../../docs/process/harness/kimi-code.md → ../../../../docs/process/harness/kimi-code.md` 与 `../../../docs/process/harness/dsh.md → ../../../../docs/process/harness/dsh.md`；`openspec-links: PASS（校验 733 条相对链接，全部可达）`。
- `--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-06-harness-agnostic-docs-dec06 没有 specs/ 增量，无需对账）`，退出码 0，2026-12-06。
- 归档后门禁：`validate --all --strict` → `Totals: 38 passed, 0 failed (38 items)`，退出码 0；`docs-check: PASS`，退出码 0。
- 归档跟踪队列条目已按 backlog 卫生核销删除。
