# Proposal: 让 agent 侧工具链与流程文档 harness 无关

- Change ID: harness-agnostic-docs-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-06，Alex 在 `/align` 对齐中回话）**：五个问题全部采纳推荐——驱动层形态 A、
> 顺序 A、harness 无关上升为长期口径、文档范围 A、验收判据 A。
> 本 change 只做文档口径；验收套件驱动层解耦是**另一个 change**，等 DSH 能否把 CUA 暴露给外部进程的研究结论。

## Why

2026-12-06 把 Lumir 的开发从 Kimi Code 换到 DeepSeek Harness 时，仓库的 agent 侧约定有三处直接失效：

- 真机验收套件的驱动层写死 KimiCU 的 MCP 客户端（`scripts/acceptance/lib/cu.mjs:10`），机器上没有 `kimi-cu`
  就整套跑不起来（`scripts/acceptance/run.mjs:453`）。
- `AGENTS.md` 的「操作流程」以 tower 模式为前提（tower 操作、worker 等待纪律、TowerSend 升级），DSH 没有 tower 模式。
- 「子代理模型调度」的 alias（`k3.1-pro` / `deepseek/deepseek-flash`）是 Kimi Code 的模型名，DSH 下不存在。

后果：换 harness 的第一天，agent 要么被卡住，要么绕过约定。文档口径绑定在某一个 harness 上，等于把
「换 harness」变成一次返工。

## What Changes

1. `AGENTS.md` 硬规则新增一条「harness 无关」（原文见下，**须 Alex 过目**）。
2. `AGENTS.md` 的 harness 专有表述改中性：tower 操作 → 当前 harness 的编排能力与 mission 记账；
   KimiCU 真机复验 → 当前 harness 的 GUI 驱动；子代理模型调度表 → 以当前 harness 的可用模型为准 + 示例；
   配额 runbook → 标注为 Kimi Code 专属并给中性替代。
3. `docs/process/openspec-workflow.md`：节点 2 五要件与批次收尾里的「tower」主语改中性，并注明 tower 是
   Kimi Code 下的实现。
4. `docs/process/real-machine-acceptance.md`：KimiCU 改成「当前 harness 的 GUI 驱动」；历史记录段不改。
5. `scripts/acceptance/README.md`：**只改规范性段落**（依赖、用法、驱动层说明），历史现场记录逐字保留。
6. `README.md`：1 处 harness 专有表述。
7. `docs/specs/standing-decisions.md`：新增一条长期口径。

### 硬规则草案（须 Alex 过目）

> **harness 无关**：仓库的 agent 侧流程与工具链，主干（判定、断言、契约）MUST NOT 依赖某一个 harness 特有的
> 能力（特定的 GUI 驱动、特定的编排模式、特定的模型 alias）。harness 特有能力 SHALL 只出现在按 harness
> 显式分支的适配层里（`if harness == X … else if …` 可接受，不要求统一抽象），且每个受支持的 harness MUST
> 有可用分支或显式降级路径。判据：换一个 harness 时 MUST NOT 出现「缺某个工具 / 某个模式不存在」这类阻塞；
> 新增 harness 接入时 SHALL 只需补一个分支，MUST NOT 重写判定逻辑。新增或修订文档 MUST NOT 引入新的
> harness 专有名词。

## Non-goals

- **不改验收套件代码**：`lib/cu.mjs`、`run.mjs`、场景文件都不动——那是解耦 change 的范围。
- **不重写历史记录**：changelog、现场证据、`.tower/comms/**` 引用里的 KimiCU / tower 字样逐字保留。
- **不动 `.tower/`**：git 外，且是 Kimi Code tower 的状态。
- **不引入机器判据**守这条规则：白名单维护成本高于收益，先靠 review。
- **不为其它 harness 预写适配层**。

## Impact

- 影响的 specs：无（零产品行为变更，`skip_specs: true`）。
- 影响的文件：`AGENTS.md`、`README.md`、`docs/process/openspec-workflow.md`、
  `docs/process/real-machine-acceptance.md`、`scripts/acceptance/README.md`、`docs/specs/standing-decisions.md`。
- 合并顺序：本 change 不改场景文件与套件代码，可先合；steer mission 与解耦 change 各自在其后。
- 关联约束：`AGENTS.md` 硬规则节的修订须 Alex 过目；历史记录不追溯改写。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔待实现〕 |
| released | 不适用 | 本批不打包 |
| machine PASS | 否 | 〔待跑门禁〕 |
| native PASS | 不适用 | 纯文档 change，无真机项 |
| archived | 否：待归档 | 〔待归档〕 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。
