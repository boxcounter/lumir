# Tasks: fix-cli-run-timeout-whole-call-dec08

## 1. 实现（src-tauri/src/harness/tools.rs、src-tauri/Cargo.toml）

- [x] 1.1 `cfg(unix)` 直接依赖 `libc`（Cargo.lock 已有，仅增加 lumir 的依赖边）
- [x] 1.2 `cli_run` 拆出 `cli_run_within(args, ctx, timeout_ms)`；生产恒传 `CLI_TIMEOUT_MS`，参数只服务测试
- [x] 1.3 unix 上子进程 `process_group(0)` 自成进程组
- [x] 1.4 读线程改为经 mpsc 通道回传数据块与 EOF 标记；主路径不再 `join`，截止时间同时约束「子进程退出」与「两条管道 EOF」
- [x] 1.5 `kill_cli_process_group`：unix `killpg(SIGKILL)` + `child.kill()` + `child.wait()`；非 unix 只杀直接子进程
- [x] 1.6 超时 message 按「子进程仍在运行 / 已退出但后台进程占着管道」区分；信封形态不变
- [x] 1.7 模块头补一段 `cli_run` 超时合同说明

## 2. 测试与验证

- [x] 2.1 单测 6 项（design §5）：现场 a、现场 b、无后代超时、结果信封、截断口径、已释放管道的后台进程不被清理
- [x] 2.2 `cargo fmt --check`、`cargo clippy -- -D warnings`、`cargo test --lib harness::tools` 通过
- [x] 2.3 新增断言逐条**反向必红**实测：旧实现整体回放（a、b 红）；仅去掉 killpg（a、b 的「孙进程消失」红）；
      丢 stderr（信封、截断红）；退出码强置 0（信封红）；截断少一字符（截断红）；截断边界 `>` 改 `>=`（截断红）；
      正常返回路径也 killpg（已释放管道测试红）。读数：`.local/probes/cli-timeout-dec08/`
- [ ] 2.4 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（编排方跑 `scripts/gate.sh quick` 时覆盖）

## 3. 真机验收场景

- [ ] 3.1 新增验收场景：mock fixture 发 `cli_run python3 -c 'subprocess.Popen(["sleep","300"])'`（`read_only` 档 + allow
      `cli(python3 *)`），等 transcript 出现 `cli_timeout`。**未做**：需要真机且等满生产超时 60 秒以上，本任务单明令
      不起真实 app，写而不跑属「覆盖声明超出真实验证」。下一动作：编排方在真机时段决定补或放弃（放弃须在此写理由）

## 4. 节点 2 记录

- [ ] 4.1 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS /
      native PASS / archived）；失败项按「失败与 finding 归类」四类归因，不混算
- [ ] 4.2 `docs/backlog.md` 归档跟踪队列落一条记录（tasks 全勾后；判据见 openspec-workflow「归档队列的机器判据」）。
      本 change 无对应的 backlog 待修条目需要同批删除（已 `rg` 核对）
