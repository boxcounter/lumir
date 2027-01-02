# Kimi Code 附录（已停用・历史留档）

> 状态：Kimi Code 与 tower 已停用（Alex 2027-01-02 确认不再使用）。本文件仅作历史留档，不构成现行主干规则。

术语口径：harness 侧能力 = computer use 能力；套件侧适配层 = 驱动（driver）。

本附录只收 **Kimi Code 下才成立**的操作细节；主干口径（判定、断言、契约）见 [AGENTS.md](../../../AGENTS.md)
的硬规则与「子代理模型调度」。换 harness 时本附录整体不适用，主干不改。

## 编排（tower）

- **tower** 是 Kimi Code 下的编排角色实现：持有 mission 记账、spawn / resume worker、合并与批次收尾。
  主干里的「编排方」在 Kimi Code 下就是 tower。
- **TowerPlan**：立项并写 mission（scope / 分支 slug / 派发 prompt）。分支 slug 须与历史分支（含 abandoned）逐一核对。
- **worker 分支纪律**：worker 必须在 mission 分支提交。
- **TowerMerge**：合并前清 `.review-worktree` 残留（`git worktree remove --force`）。
- **resume reviewer**：resume 时核对 assigned reviewer 是否正确。
- **TowerTeardown**：批次收尾的兜底通道（worktree 正常情况下即合即清）。
- **批次收尾**：顺带 `git push origin master` 保持两端同步。
- **worktree 根**：`.tower/worktrees/*`；磁盘占用自查 `du -sh .tower/worktrees/*`。
- **通信与证据**：`.tower/comms/**`（inbox / findings / reviews / log）不入 git；finding 落账率对账读
  `.tower/comms/findings/` 的新增文件数。

## worker → 编排方升级通道：TowerSend

worker 实施期命中「影响面升级线」时走 `TowerSend` 把问题升级给 tower，由 tower 报 Alex；不自行扩 scope。

## 等待后台任务：WaitFor

等自己的后台任务用 `WaitFor`（挂起零 LLM 请求、完成即唤醒），或结束 turn（回复经 resume 送达）；
禁止前台分钟级 `sleep` 盲等轮询。

## computer use 能力：KimiCU

- **安装**：KimiCU.app（`/Applications/KimiCU.app`），需授予**辅助功能 + 屏幕录制**。
- **套件驱动层入口**：`kimi-cu mcp`（stdio JSON-RPC）。2026-12-06 起套件**不再内置默认路径**，要用它就显式配：
  `LUMIR_CU_BIN=/Applications/KimiCU.app/Contents/MacOS/kimi-cu`（套件会把它以 `<命令> mcp` 拉起）。
  旧环境变量名 `KIMICU_BIN` 已直接切断，不留别名。
- **套件经驱动层用到的 8 个工具**：`list_apps` / `get_app_state` / `press_key` / `click` / `type_text` /
  `set_value` / `scroll` / `perform_secondary_action`。
- **服务老化与重注册**：`ps -Ao pid,etime,time,command | grep -i kimi-cu` 看龄期与 CPU；龄期 >1 天或 CPU 十几小时
  先重注册 `/Applications/KimiCU.app/Contents/MacOS/kimi-cu install`。
- 依赖、预检与已知边界见 [scripts/acceptance/README.md](../../../scripts/acceptance/README.md)。
- **坐标越界现在原样判 FAIL（收窄前是静默自愈）**：KimiCU 对「坐标落在最近截图之外」拒发（错误原文
  `screenshot coordinate is outside the last get_app_state image`，可证未投递）。套件 `clickWithRetry` 收窄后
  只重试「动作未发送」族（`isStaleIndexError`，要求 `AX target index` + `no action was sent` 两段同时出现），
  该族只对索引点击成立；坐标点击没有 index、产不出这一族，因此坐标越界不再重读再点、直接判 FAIL。
  不要把坐标越界伪造索引措辞去蹭这一族（那会把 triage 引向不存在的「索引失效」问题）。

## 升级后必做

KimiCU 升级后：若该驱动实现了 `<命令> info`（驱动名 + 工具版本），按主干口径重跑能力探针并提交新清单
（入口与口径见 [scripts/acceptance/README.md](../../../scripts/acceptance/README.md)「输入投递」节；DSH 附录同名节是完整范例，
见 [dsh.md](dsh.md)）。当前 KimiCU 驱动没有清单，视为「全部仅前台」，行为与引入跑道机制前一致。

## 模型 alias

| 档位 | 候选 alias（按优先级） |
|---|---|
| 低成本档（执行层默认） | `deepseek/deepseek-flash` |
| 强档（判断层 / 像素表现本身的改动） | `k3.1-pro`（provider 无关的稳定 alias；Agent 工具里也可用 alias `primary`） |

显式指定 alias，不依赖默认值。

## 配额全瘫 runbook

tower 主模型与 K3.1 Pro 子智能体都解析 `k3.1-pro` alias，provider 额度耗尽即全瘫。恢复（按序）：
① 把 `~/.kimi-code/config.toml` 的 `[models."k3.1-pro"]` 里 `provider` 切到另一个 provider，重启 Kimi Code 后
resume 原会话；② 两个 provider 都不可用时改顶层 `default_model = "deepseek/deepseek-flash"`
（或 `kimi -m deepseek/deepseek-flash` 起新会话）→ resume 原会话 → tower 从 `.tower/comms/` + `HANDOFF.md`
恢复上下文。
- **scope `dir/**` 不覆盖同级单文件（picomatch 语义，原 REVIEW #25）**：TowerPlan 写 `foo/**` 时不同步匹配同级 `foo.rs` / `foo.ts`，须显式并列同级单文件。
