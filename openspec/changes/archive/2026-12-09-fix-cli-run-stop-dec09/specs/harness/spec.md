# harness 增量规格

> 起草注记（非规格正文）：本 change 只 MODIFIED 一条 requirement——把「停止」接进 `cli_run` 的进程组清理。
> 采用整块复制现行 living spec 的「cli_run 的超时覆盖整次调用并清理整个进程组」再改（openspec-workflow
> 「MODIFIED 是整块替换」条）：停止与超时共用同一条清理路径，触发条件不同、回送错误码不同。范围依据 Alex
> 2026-12-09 裁决（见 [proposal.md](../../proposal.md)）；方案 B（后台进程握管道时提前返回）不在范围内。

## MODIFIED Requirements

### Requirement: cli_run 的超时覆盖整次调用并清理整个进程组

系统 SHALL 把 `cli_run` 的超时（默认 60 秒）作为**整次调用**的截止时间：从子进程 spawn 起算，同时约束
「直接子进程退出」与「stdout / stderr 两条管道读到 EOF」。调用 MUST 在截止时间附近返回，MUST NOT
因任何后代进程握着输出管道而超出——无论直接子进程已正常退出，还是仍在运行。

在 unix 平台，系统 SHALL 让每个 `cli_run` 子进程运行在自己的进程组里；超时时 SHALL 对**整个进程组**发送
SIGKILL（直接子进程与留在该组内的后代一并清理）并回收直接子进程，MUST NOT 只终止直接子进程。已脱离该进程组
（`setsid` 或自行改组）的后代不在清理范围内。非 unix 平台没有进程组语义，超时只终止直接子进程，但调用仍
MUST NOT 被后代拖过截止时间。

直接子进程已退出而后代仍握着输出管道时，系统 SHALL 继续读取管道直到 EOF 或截止时间，先到者决定结果：
截止时间前读到 EOF（后代自行退出或关闭了管道）时按正常结果返回；到截止时间仍未 EOF 时按超时处理——清理
整个进程组，回送 `cli_timeout` 错误，且 message SHALL 说明「主进程已退出、后台进程仍占着输出管道」并提示把
后台进程的 stdout / stderr 重定向走。此时 MUST NOT 把已读到的部分输出当作成功结果回送。后台进程已把
stdout / stderr 重定向走（不握管道）时，它不拖住调用：调用在截止时间内正常返回（直接子进程已退出、没有后代
握着管道）时，系统 MUST NOT 对进程组发送信号，这类后台进程照常运行；调用走超时清理时，仍在该进程组内的
进程（包括这类已重定向 stdio 的后台进程）同样会被终止。

结果信封 SHALL 保持向后兼容：成功结果的字段集合（`command` / `args` / `exit_code` / `stdout` / `stderr` /
`truncated`）、退出码口径（被信号终止时为 null）与单侧 10,000 字符的截断口径（超出补 `…[截断]` 并置
`truncated: true`）MUST NOT 改变；超时 SHALL 仍以 `{ok: false, code: "cli_timeout", message}` 回送。

用户在 harness 回合进行中按下停止（`aborted()` 翻真）时，系统 SHALL 让正在执行的 `cli_run` **立即终止**
而不是等到超时：按与超时循环相同的节奏探测停止标志（同一轮询点），翻真即对**整个进程组**发送 SIGKILL 并回收
直接子进程——与超时共用同一条清理路径——回送 `{ok: false, code: "turn_aborted", message}`（与其它工具被
停止时的回送形态一致），message SHALL 说明命令已随整个进程组被终止。已脱离该进程组的后代同样不在清理范围内。
命令已在停止标志翻真之前自然完成（直接子进程已退出且两条管道都已 EOF）时 SHALL 照常返回成功结果，MUST NOT
因随后到达的停止标志改写结果。超时行为 MUST NOT 因新增停止检查而改变：截止时间、`cli_timeout` 信封与整组
清理语义逐字不变。

#### Scenario: 孙进程握着管道、直接子进程已退出

- **WHEN** 模型调用的命令正常退出，但它启动的后台进程继承了 stdout / stderr 管道且在截止时间内不退出
- **THEN** 调用在截止时间附近返回 `cli_timeout`（不是等后台进程退出），message 说明主进程已退出、后台进程占着输出管道
- **AND** 该后台进程随进程组被终止，调用返回后不再存活

#### Scenario: 孙进程握着管道、直接子进程仍在运行

- **WHEN** 命令自身超过截止时间仍在运行，且它启动的后台进程也握着输出管道
- **THEN** 调用在截止时间附近返回 `cli_timeout`，直接子进程与后台进程都被终止

#### Scenario: 正常调用的结果信封不变

- **WHEN** 命令在截止时间内退出，且没有后代握着管道（例如退出码 3、stdout 与 stderr 各有输出）
- **THEN** 回送 `{ok: true, command, args, exit_code: 3, stdout, stderr, truncated}`，字段与取值与本条之前一致；
  被信号终止的命令 `exit_code` 为 null

#### Scenario: 输出截断口径不变

- **WHEN** 命令向 stdout 输出超过 10,000 字符（含远大于管道缓冲的体量），或向 stderr 输出超过 10,000 字符
- **THEN** 该侧文本为前 10,000 字符加 `…[截断]`，`truncated` 为 true；恰好 10,000 字符时不截断、`truncated` 为 false

#### Scenario: 已重定向 stdio 的后台进程在正常返回时不被清理

- **WHEN** 命令在后台启动一个已把 stdout / stderr 重定向走的进程后正常退出，且没有任何后代握着管道
- **THEN** 调用立即返回正常结果，该后台进程继续运行，系统不对它发送信号

#### Scenario: 超时清理连同已重定向 stdio 的后台进程一并终止

- **WHEN** 同一次调用里既有已重定向 stdio 的后台进程，也有握着管道且超过截止时间的后台进程
- **THEN** 调用返回 `cli_timeout`，整个进程组被终止，两个后台进程都不再存活

#### Scenario: 停止终止正在运行的长命令

- **WHEN** 模型调用的命令仍在运行（例如 `sleep 30`），用户在回合进行中按下停止
- **THEN** 该调用立即返回 `turn_aborted`（不是等到 60 秒超时），message 说明命令已随整个进程组被终止
- **AND** 该命令及其进程组被终止，调用返回后不再存活

#### Scenario: 停止终止握着管道的后台孙进程

- **WHEN** 命令启动了一个握着输出管道的后台进程后仍在运行，用户在回合进行中按下停止
- **THEN** 该调用立即返回 `turn_aborted`，直接子进程与后台进程都随进程组被终止、不再存活

#### Scenario: 忽略停止时超时行为不变

- **WHEN** 没有停止请求，命令运行到超时
- **THEN** 调用照旧在截止时间附近返回 `cli_timeout`，清理整个进程组
