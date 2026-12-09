# Design: cli_run 停止时立即终止整个进程组

## 1. 现状

`cli_run` 的等待循环（`src-tauri/src/harness/tools.rs` 的 `cli_run_within`）已经按 20ms 节奏轮询：
每圈 `rx.recv_timeout(CLI_POLL_INTERVAL)` 收读线程回传的数据 / EOF 标记，再判「直接子进程已退出且两条管道 EOF」
（完成）与「距 spawn 超过 `timeout_ms`」（超时 → `kill_cli_process_group` → `cli_timeout`）。

停止判据 `aborted: &dyn Fn() -> bool` 已经一路透传到 `execute_with_revision`，但参数名写成 `_aborted`，
没有传给 `cli_run`——`cli_run` 的循环里没有停止检查。

## 2. 方案

在既有循环里、完成判据之后、超时判据之前，加一次停止检查：

```text
loop:
  poll_cli_child_exited / recv_timeout(20ms) 收数据
  if 直接子进程已退出 且 两条管道 EOF:  break → 成功信封
  if aborted():  kill_cli_process_group → return {ok:false, code:"turn_aborted", message}
  if 距 spawn 超过 timeout:  kill_cli_process_group → return cli_timeout
```

顺序即优先级：**完成 > 停止 > 超时**。命令已在停止标志翻真之前自然完成时返回成功，不被随后到达的停止改写；
停止优先于超时——用户明确表态「不再继续」，回送的 `code` 应是 `turn_aborted` 而不是 `cli_timeout`。

清理复用 `kill_cli_process_group`（unix `killpg(SIGKILL)` + `child.kill()` + `child.wait()` 回收），
与超时是同一条路径；`aborted()` 轮询节奏与超时循环同源（同一个 20ms 主循环，`rx.recv_timeout` 每圈只等一个
`CLI_POLL_INTERVAL`），停止因此亚秒级生效。

## 3. 回送形态

停止回送 `ToolOutput::err("turn_aborted", "本轮已停止，已终止 {command}（含它启动的整个进程组）")`——
`code` 用 `turn_aborted`（`turn.rs` 的 `gated_execute` 批准收回分支、`subagents.rs` 的子运行中止分支同款 code），
message 点明命令已随进程组被终止。工具行在 `finish_call` 里按通用失败形态展示（`tool_status_of` → error，
摘要 `error · turn_aborted: …`）；随后 `turn` 循环的停止检查点 ③ 收口发 `aborted` 终态、面板挂「已停止」。

## 4. 测试策略

`src-tauri/src/harness/tools.rs` 的 `tests` 模块，`cfg(unix)`，沿用超时测试的 `sh` / `sleep` / `gc.pid` / `child.pid` 夹具：

| 测试 | 判什么 |
|---|---|
| `cli_run_stop_kills_long_running_command_promptly` | `exec sleep 30`、`aborted` 在 200ms 翻真 ⇒ `turn_aborted`、耗时 < 2s、直接子进程已回收 |
| `cli_run_stop_kills_whole_group_with_pipe_holding_descendant` | 直接子进程 + 握管道的后台孙进程、`aborted` 在 200ms 翻真 ⇒ `turn_aborted`、耗时 < 2s、孙进程与直接子进程都不再存活 |
| `cli_run_ignored_abort_still_times_out` | 反向必红：同一命令但 `aborted` 恒假 ⇒ 照旧跑到超时返回 `cli_timeout`（证明「立即返回」由 aborted 判据驱动） |

真机场景 `916-harness-cli-run-stop`（mock provider）：fixture 第 1 条响应带正文 + `cli_run sleep 30`，
`allow: ["cli_run(sleep *)"]` 免批准闸；等正文与 `sleep` 工具行出现后点停止，断言 3 秒上界内「已停止」上屏、
工具行读 `sleep`、`turn_aborted` 落盘。反向必红：旧实现（忽略 aborted）会让回合等满 30 秒，3 秒上界必红。

## 5. 已知边界

- **逃出进程组的后代**：与超时路径同一边界——`setsid` / 自行改组的后代不在 `killpg` 范围内。
- **非 unix**：`kill_cli_process_group` 退化为 `child.kill()` 单杀，停止仍立即返回 `turn_aborted`；Lumir 只发 macOS。
- **完成与停止的竞态**：完成判据在前，命令恰在停止翻真前完成时返回成功——这是刻意的优先级（见 §2）。
