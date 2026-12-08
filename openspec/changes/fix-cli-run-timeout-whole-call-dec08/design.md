# Design: cli_run 的超时管整次调用，超时清理整个进程组

## 1. 现状与合同

living spec 对 `cli_run` 的输出 / 超时合同只有工具描述一句话：「默认 60 秒超时，输出截断会标注」。
代码里的实际合同（`src-tauri/src/harness/tools.rs`）：

| 项 | 现状 |
|---|---|
| 成功信封 | `{ok:true, command, args, exit_code, stdout, stderr, truncated}`；`exit_code` 被信号杀死时为 null |
| 截断 | stdout / stderr 各自 10,000 字符（`CLI_MAX_CHARS`），超出补 `…[截断]`，`truncated` 取两侧或 |
| 超时 | `CLI_TIMEOUT_MS = 60_000`，`{ok:false, code:"cli_timeout", message:"<cmd> 超时（60 秒），已终止"}` |
| 管道读取 | 两个线程 `read_to_end`，主路径在直接子进程退出后 `join` |

问题在最后一行：`join` 等的是「管道写端全部关闭」，而写端被后代继承了。

## 2. 方案选择

核心问题：**直接子进程退出了，管道还被后代握着，这次调用该怎么办？**

| 方案 | 行为 | 评价 |
|---|---|---|
| A（采用）| 读管道的等待也受整次调用截止时间约束：到 EOF 或到截止时间，先到者决定；到点仍未 EOF 就清理整组并回 `cli_timeout` | 正好是裁决范围：「超时管整次调用、超时清理整组」。正常返回路径与成功信封**零变化**；只有今天会「无限挂住」的调用变成「60 秒后报超时」 |
| B | 直接子进程退出后给一个短宽限期（如 1 秒），宽限期满仍未 EOF 就提前返回已收到的输出并带标记（如 `background_pipes_held: true`），同时清理整组 | 体验更好（秒回、保留输出），但**改变了一次「直接子进程正常退出」的调用的返回形态**（新字段、提前返回、杀掉后台进程），超出了「超时」的语义。属于需要 Alex 另行裁决的行为变更，本 change 不做 |
| C | 直接子进程一退出就立刻 `killpg` | 会杀掉所有「有意后台运行」的进程，包括已重定向 stdio 的；与既有行为差距最大，否 |

**为什么 A 在功能上说得通**：握着管道的后台进程对模型没有价值（输出读不到、命令永不返回），
超时报错的 message 里直接告诉模型出路——「先把后台进程的 stdout / stderr 重定向到文件或 /dev/null」，
模型重发后调用立即正常返回。代价是**这类调用要等满 60 秒**才报错，并丢掉直接子进程已产出的输出；
这是 A 相对 B 的真实缺点，写在这里让 Alex 能在需要时另立 B。

> A 的「丢掉已产出的输出」是刻意的：超时错误的信封只有 `code` / `message`，把部分输出塞进 message 会
> 引入一个没有被裁决的新形态；已收到的字节在主路径丢弃通道时一并丢弃。

## 3. 实现

### 3.1 进程组

unix 上 spawn 前 `CommandExt::process_group(0)`：子进程成为新进程组的组长（pgid = 它的 pid）。
它启动的后台进程默认继承该组（`nohup x &`、`subprocess.Popen`、shell 的 `&` 在非交互 shell 里都不改组）。
超时时 `libc::killpg(pid, SIGKILL)` 带走整组，再 `child.kill()`（兜底）+ `child.wait()`（回收）。

`libc` 作为 `cfg(unix)` 直接依赖：std 没有 `killpg`，`libc` 已在 `Cargo.lock`（经 tauri 等 transitive），
升为直接依赖零新增版本。非 unix 平台编译走 `child.kill()` 单杀，不引入 `libc`（保持可编译，不承诺整组语义）。

### 3.2 读线程不再被 join

读线程改为「读一块、经 mpsc 通道回传一块、读到 EOF 回传空块作结束标记」。主路径：

```text
loop:
  try_wait 更新 exit_status
  recv_timeout(20ms) 收通道里的数据块 / EOF 标记，累积到 stdout_buf / stderr_buf
  if exit_status 已有 且 两条流都 EOF:  break → 照常组装成功信封
  if 距 spawn 超过 timeout:           kill_cli_process_group → 返回 cli_timeout
```

主路径**从不 join** 读线程。超时返回时直接丢弃通道，线程在整组被杀、管道关闭后自行读到 EOF 退出。
这与 `resolve_path_via_shell` 已用的「线程读 + 通道回传 + 只等到截止时间」是同一形态。

完成判据是「直接子进程已退出 **且** 两条管道 EOF」，截止时间同时约束这两件事，所以现场 (a)（子进程已退出）
与现场 (b)（子进程超时被杀）走的是同一个超时分支，message 按 `exit_status` 有无区分文案。

`timeout_ms` 参数化为 `cli_run_within`：生产恒为 `CLI_TIMEOUT_MS`，参数只服务测试用短超时，不对模型暴露。

### 3.3 信封与 message

- 成功信封：字段、顺序、截断口径逐字不变（`truncate_cli_output` 一行未动）。
- 超时信封：`code` 仍是 `cli_timeout`，形态仍是 `{ok:false, code, message}`。
  - 直接子进程仍在运行：`<cmd> 超时（N 秒），已终止（含它启动的整个进程组）`。
  - 直接子进程已退出：`<cmd> 的主进程已退出（退出码 X），但它启动的后台进程仍握着输出管道，等满 N 秒仍未结束，已终止整个进程组；本次输出未返回。需要后台运行时，请先把后台进程的 stdout / stderr 重定向到文件或 /dev/null。`
- 前端 / 面板摘要对 `cli_timeout` 的消费只按 `code` 与通用 message 展示（全仓 `rg cli_timeout` 只有 `tools.rs` 一处），文案变化无消费者。

## 4. 已知边界与风险

| 项 | 说明 | 处置 |
|---|---|---|
| 逃出进程组的后代 | `setsid` / `setpgid` 后的进程不在 `killpg` 范围，仍握着管道时 `cli_run` 按截止时间返回，但这个后代不会被杀；它的读线程也会一直阻塞到它退出（每次一个线程，不随调用累积 CPU） | 接受：不做 session 级清理（需要平台特有的进程树遍历，且会误伤）；在 spec 里写明「不在清理范围」 |
| 非 unix | 无进程组语义，超时只杀直接子进程；仍保证不 join 读线程，因此调用不会被拖过截止时间 | 保持可编译即可；Lumir 当前只发 macOS |
| pgid 复用 | 超时时直接子进程可能已被回收（现场 a）。组内还有后代时 pgid 不会被内核分给别的进程；组已空时 `killpg` 返回 ESRCH | 无需处理；极端情况（组空 + pid 在 60 秒内被复用且恰好成为组长）概率可忽略 |
| 终端 Ctrl-C | 子进程不再属于 app 终端的前台进程组：从终端起的 `pnpm tauri dev` 里按 Ctrl-C 不再顺手带走它 | GUI 启动的 app 无控制终端不受影响；开发态由 60 秒超时兜底 |
| 读控制终端 | 从终端起的 dev 实例里，读 tty stdin 的子进程在后台进程组里会收到 SIGTTIN 被挂起，而不是读到终端输入 | 两者原先都是等到超时；`SIGKILL` 能杀停止态进程，不影响清理 |
| 已重定向 stdio 的后台进程 | 不握管道、不拖调用，调用秒回，**不清理**它 | 测试固化（`cli_run_leaves_descendant_that_released_the_pipes_alone`）；这是 Non-goals 的一条 |

## 5. 测试策略

全部在 `src-tauri/src/harness/tools.rs` 的 `tests` 模块，`cfg(unix)`（用 `sh` / `sleep` / `libc::kill`）：

| 测试 | 判什么 |
|---|---|
| `cli_run_timeout_covers_pipe_holding_descendant_after_direct_child_exit` | 现场 (a)：直接子进程已退出、孙进程握管道 ⇒ `cli_timeout`、耗时 ∈ [超时, 超时 + 3 秒)、孙进程消失 |
| `cli_run_timeout_kills_whole_process_group_while_direct_child_still_running` | 现场 (b)：同上，直接子进程也在跑 |
| `cli_run_timeout_without_descendants_still_times_out` | 无后代的普通超时行为照旧 |
| `cli_run_normal_result_envelope_is_unchanged` | 退出码 / stdout / stderr / 字段集合；被信号杀死时 `exit_code` 为 null |
| `cli_run_truncation_is_unchanged` | 单侧 10,000 字符、`…[截断]`、恰好上限不截；200 KB 输出读全不死锁 |
| `cli_run_leaves_descendant_that_released_the_pipes_alone` | 已释放管道的后台进程：调用秒回、进程仍活着 |

**防挂住**：孙进程是 `sleep 9`，远长于测试超时（1.5 秒）+ 余量；回退到旧实现时调用在 ~9 秒后返回，
耗时断言红，不会挂住套件。孙进程 pid 由 shell 写进 vault 根下的 `gc.pid`，`KillOnDrop` 在断言失败时补杀，不留残余进程。

**反向必红**（逐条，读数见 tasks 2.3 与 `.local/probes/cli-timeout-dec08/`）：
旧实现整体回放（红：现场 a、b 两条）；仅去掉 `killpg`（红：a、b 的「孙进程消失」）；丢弃 stderr、退出码强置 0、
截断少一字符、截断边界 `>` 改 `>=`、正常返回路径也 `killpg`（各自红对应那一条）。

## 6. 真机场景

可行形态：mock provider fixture 发一条 `cli_run`（`python3 -c 'subprocess.Popen(["sleep","300"])'`，
`read_only` 档 + allow 规则 `cli(python3 *)` 绕开批准卡），场景等待 transcript 出现 `cli_timeout`。
**本 change 没有写它**：① 需要起真实 app 并等满生产超时 60 秒以上，任务单明令不跑真实 app，写了不跑就是
REVIEW.md「覆盖声明超出真实验证」条要防的未验场景；② 超时是常量不是配置，无法用短超时缩短场景。
是否在后续真机时段补这个场景，由编排方决定；下一步动作见 tasks 3.1。
