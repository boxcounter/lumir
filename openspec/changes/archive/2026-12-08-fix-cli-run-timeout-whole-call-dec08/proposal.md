# Proposal: cli_run 的超时管整次调用，超时清理整个进程组

- Change ID: fix-cli-run-timeout-whole-call-dec08
- 日期: 2026-12-08
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录：
> 节点 1（提案评审）：**Alex 2026-12-08 已裁决**，原话：「采纳你的建议，cli_run 修，rg 不修。」
> 裁决范围恰为：**超时管整次调用；超时时清理整个进程组**。本 change 只实现这一范围；
> 范围之外的行为（见下「Non-goals」与 design「被否决的方案」）不在该裁决内。
> 节点 2（归档评审）：见文末「节点 2：归档记录」。

## Why

实验 B 的偏离记录第 20 项（`.local/experiments/harness-output-recovery-oct29/b-deviations.md`）：
`cli_run` 读 stdout / stderr 到 EOF 才返回；被测命令留下的后台孙进程若握着管道，这次调用会被拖到孙进程
退出为止，60 秒超时只管直接子进程。实验里只能把探针的后台进程改成 stdio 接 `/dev/null` 绕开。

**问题结构**（`src-tauri/src/harness/tools.rs` 的 `cli_run`，改前）：

1. spawn 时 stdout / stderr 是管道，各由一个线程 `read_to_end` 读到 EOF。
2. 主路径只轮询 `try_wait`；超过 `CLI_TIMEOUT_MS`（60 秒）时只 `child.kill()` 直接子进程。
3. 直接子进程一退出（无论正常退出还是被 kill），主路径就 `join` 两个读线程。孙进程继承了管道写端时，
   EOF 要等孙进程也退出才来，`join` 因此阻塞。

两种现场：

- (a) 直接子进程**正常退出**，孙进程（`python3 -c 'subprocess.Popen(["sleep","300"])'`、允许名单包装器里的
  `nohup x &`、dev server）仍握着管道：调用在孙进程退出前不返回，**60 秒超时根本不生效**。
- (b) 直接子进程**超时被 kill**，孙进程仍握着管道：kill 之后的 `join` 照样阻塞，超时「已终止」的承诺落空。

后果是整个回合挂住：harness 循环在等这一次工具调用，用户看到的是工具行一直转圈，停止之外没有出路。

## What Changes

逐条对应 `specs/harness/spec.md` 增量的 requirement（ADDED ×1）：

1. **cli_run 的超时覆盖整次调用并清理整个进程组**（harness，ADDED）：
   - 60 秒从 spawn 起算，约束「直接子进程退出」与「两条管道读到 EOF」两件事；任何后代握着管道都不能让调用
     超出截止时间（现场 a 与 b 同时覆盖）。
   - unix 上子进程放进**独立进程组**；超时对整组 `SIGKILL`，直接子进程与留在同组的后台进程一并清理，
     不再只杀直接子进程。
   - **直接子进程已退出、后代仍握着管道**：继续读到 EOF 或截止时间，先到者决定结果——EOF 先到则照常返回
     正常结果；截止时间先到则按超时处理（清理整组、回送 `cli_timeout`，message 点明「主进程已退出，
     后台进程占着输出管道」与出路）。
   - **结果信封向后兼容**：成功结果的字段集合与截断口径不变；超时仍是 `{ok:false, code:"cli_timeout", message}`，
     只改 message 文案。
   - 已把 stdout / stderr 重定向走的后台进程不握管道、不拖调用，**正常返回时照常返回、不清理它**；若同一次调用
     因别的后代握管道而走到超时，整组被杀，它也在其中。
   - 直接子进程退出后保持僵尸、不提前回收，直到 `killpg` 之后（组号在清理前不可能被复用）。

一句话：**超时从「只管直接子进程」改成「管整次调用」，超时时清理的对象从「直接子进程」改成「它的整个进程组」。**

## Non-goals

- **不新增「宽限返回」语义**：直接子进程退出后，不在短宽限期后提前返回并带标记。该方案会改变一次正常调用
  的返回形态（见 design「被否决的方案」B），不在 Alex 2026-12-08 的裁决范围内；如需要，另立 change 单独裁决。
- **不杀「有意后台运行」的进程**：把 stdio 重定向走的后台进程（`cmd >/dev/null 2>&1 &`）不握管道、不拖调用，
  正常返回路径上 **MUST NOT** 对进程组发信号。
- **不改成功结果信封**：`command` / `args` / `exit_code` / `stdout` / `stderr` / `truncated` 的字段与截断口径逐字不变。
- **不改 rg 相关行为**：裁决原话明示「rg 不修」。
- **不改权限模型、批准闸、命令分类、工具 schema**：本 change 只动 `cli_run` 子进程的生命周期。
- **不处理逃出进程组的后代**：`setsid` / 自行 `setpgid` 的后代不在 `killpg` 范围内（design「已知边界」）。
- **不改登录 shell PATH 解析器**（`resolve_path_via_shell`）：它自带截止时间与 `recv_timeout`，不是本问题的受害面。

## Impact

- **影响的 specs**：`harness`（ADDED ×1）。living spec 目前没有 `cli_run` 超时 / 输出合同的 requirement，
  只有工具描述里的「默认 60 秒超时，输出截断会标注」，所以是 ADDED 而非 MODIFIED。
- **影响的代码**：
  - `src-tauri/src/harness/tools.rs`：`cli_run` 的等待循环、读线程回传、超时清理；新增 `kill_cli_process_group`；
    测试 9 项。
  - `src-tauri/Cargo.toml` / `Cargo.lock`：`libc` 作为 unix 直接依赖（锁文件里已有，零新增版本）。
- **关联约束**：ADR 0007 工具集边界（不新增工具）；REVIEW.md「断言等价于子串，没有区分度」条（测试逐条反向必红）。
- **不影响的既有行为**：正常调用的退出码、stdout / stderr、截断标注、argv 直传、工作目录与 PATH 注入、
  权限判定。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 快进合并入 master：`c269a6e8`（修复）、`24bf70d7`（评审 r1）、`0da3ceaa`（评审 r2）、`6c90ab6f`（文档） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | master `6c90ab6f` 上 `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/cli-timeout-dec08-gate-quick-master.log`）；单测与反向必红读数 `.local/probes/cli-timeout-dec08/` |
| native PASS | 不适用：放弃真机场景（编排方 2026-12-08 裁决） | 理由见 tasks 3.1 |
| archived | 是 | 归档提交 `4f33908d`；`--archived` PASS（2026-12-08）；归档后 `validate --all --strict` `Totals: 32 passed, 0 failed (32 items)` |

**归档前（五要件）** — 2026-12-08：

1. **方案已批准**：节点 1 Alex 原话见文首；实现选方案 A（截止时间到即清理整组、返回 `cli_timeout`），评审 r1 确认在批准范围内；方案 B（短宽限期提前返回）列 Non-goals。
2. **独立 reviewer**：r1 hold（P2：spec「不发信号」措辞过宽）→ r2 merge-ready（4 条 P3 已修）→ r3 clean / merge-ready 绑 `0da3ceaa`（`.tower/comms/reviews/review-fix-cli-run-timeout-whole-call-dec08-r{1,2,3}.md`）；`6c90ab6f` 只删 design 表格中一处空行。
3. **tasks**：全部勾选；3.1 放弃理由就地写明。
4. **门禁与真机证据**：见上表 machine PASS；native 不适用（tasks 3.1）。非 unix 分支只做静态核对、Linux `si_pid` 分支只做类型检查（评审 r2），Lumir 只发 macOS。
5. **规格对账**：harness 1 条 ADDED；`validate --all --strict` 与 archive-check 读数见归档提交。
