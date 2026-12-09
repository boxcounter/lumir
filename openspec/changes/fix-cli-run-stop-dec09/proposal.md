# Proposal: cli_run 停止时立即终止整个进程组

- Change ID: fix-cli-run-stop-dec09
- 日期: 2026-12-09
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录：
> 节点 1（提案评审）：**Alex 2026-12-09 已裁决**，原话：「采纳你的建议。」
> 裁决范围恰为：在 harness 回合进行中点停止时，正在运行的 cli_run MUST 立即终止（复用
> fix-cli-run-timeout-whole-call-dec08 的整组清理路径），而不是等到 60 秒超时。方案 B（后台进程握管道时
> 提前返回）明确不在本次范围内（见 Non-goals）。

## Why

`src-tauri/src/harness/tools.rs` 的 `cli_run` 入口收到 `aborted: &dyn Fn() -> bool`（`execute` /
`execute_with_revision` 透传的「本轮已停止」判据），但 `cli_run` 忽略它——`execute_with_revision` 里参数
写的是 `_aborted`（下划线 = 未用），`cli_run` 的等待循环只轮询超时（20ms 一次），从不问 `aborted()`。

后果：用户在一个长 `cli_run`（如 `sleep 300`、卡住的构建）进行中按下停止，harness 回合要等到 60 秒超时
才收口——工具行一直转圈，停止没有即时生效。其它长时工具（写工具的批准闸、Web 工作单元）都已把 `aborted()`
接进执行路径，只有 `cli_run` 这一件漏了。

## What Changes

逐条对应 `specs/harness/spec.md` 增量的 requirement（MODIFIED ×1）：

1. **cli_run 停止时立即终止整个进程组**（harness，MODIFIED「cli_run 的超时覆盖整次调用并清理整个进程组」）：
   - `cli_run` 的等待循环在每个 20ms 轮询里加一次 `aborted()` 探测（与超时循环同节奏、同一轮询点）。
   - `aborted()` 翻真即复用 `kill_cli_process_group`（killpg 整组 + 回收直接子进程），立即回送
     `{ok: false, code: "turn_aborted", message}`——与其它工具被停止时的回送形态一致。
   - 命令已在停止标志翻真之前自然完成（直接子进程已退出且两条管道 EOF）时，照常返回成功结果，MUST NOT
     被随后到达的停止标志改写。
   - 超时行为逐字不变：截止时间、`cli_timeout` 信封、整组清理语义都不因新增停止检查而改变。

## Non-goals

- **不做方案 B（后台进程握管道时提前返回）**：直接子进程已退出、后台进程握着输出管道时，不在短宽限期后
  提前返回并带标记。该方案改变一次正常调用的返回形态，Alex 2026-12-09 明确不在本次范围内；如需要，另立 change。
- **不改超时行为**：60 秒截止时间、`cli_timeout` 信封与 message 文案逐字不变。
- **不改成功结果信封**：字段集合、退出码口径、截断口径逐字不变。
- **不新增会话级进程清理**：逃出进程组（`setsid` / 自行改组）的后代仍不在 `killpg` 范围内，与超时路径同一边界。
- **不改权限模型、批准闸、命令分类、工具 schema**：本 change 只动 `cli_run` 子进程生命周期里的停止探测。

## Impact

- 影响的 specs：`harness`（MODIFIED ×1）。
- 影响的代码：
  - `src-tauri/src/harness/tools.rs`：`execute_with_revision` 把 `aborted` 透传给 `cli_run`；
    `cli_run` / `cli_run_within` 增加 `aborted` 参数并在等待循环里加停止检查；测试新增 3 项。
  - `scripts/acceptance/scenarios/916-harness-cli-run-stop.md` + `fixtures/harness-mock-cli-run-stop.json`：
    真机验收场景（mock fixture 调 `cli_run sleep 30`，点停止，断言回合快速收口 + 工具行标「已停止」）。
- 关联约束：REVIEW.md「断言等价于子串，没有区分度」条（新断言逐条反向必红）；ADR 0007 工具集边界（不新增工具）。
- 不影响的既有行为：超时清理、成功信封、截断、argv 直传、工作目录、PATH 注入、权限判定。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现提交 `e6fe5cee`（工作分支 `fix-cli-run-stop-dec09`） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（工作分支 `e6fe5cee`，`CARGO_TARGET_DIR` 复用主仓 target） |
| native PASS | 否：待真机 | 场景 916 已写并 `--check` 静态校验通过；真机由 lead 跑，`.local/acceptance/.../916-harness-cli-run-stop/status.txt` 待落 |
| archived | 否：待归档 | — |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。
