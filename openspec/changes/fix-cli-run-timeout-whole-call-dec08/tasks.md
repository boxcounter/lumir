# Tasks: fix-cli-run-timeout-whole-call-dec08

## 1. 实现（src-tauri/src/harness/tools.rs、src-tauri/Cargo.toml）

- [x] 1.1 `cfg(unix)` 直接依赖 `libc`（Cargo.lock 已有，仅增加 lumir 的依赖边）
- [x] 1.2 `cli_run` 拆出 `cli_run_within(args, ctx, timeout_ms)`；生产恒传 `CLI_TIMEOUT_MS`，参数只服务测试
- [x] 1.3 unix 上子进程 `process_group(0)` 自成进程组
- [x] 1.4 读线程改为经 mpsc 通道回传数据块与 EOF 标记；主路径不再 `join`，截止时间同时约束「子进程退出」与「两条管道 EOF」
- [x] 1.5 `kill_cli_process_group`：unix `killpg(SIGKILL)` + `child.kill()` + `child.wait()`（返回退出状态）；非 unix 只杀直接子进程
- [x] 1.5a 评审 r1 P3-1：直接子进程退出用 `waitid(WNOWAIT)` 只探测、不回收，僵尸保持到 `killpg` 之后才回收
      （`poll_cli_child_exited`；非 unix 退化为 `try_wait`）
- [x] 1.6 超时 message 按「子进程仍在运行 / 已退出但后台进程占着管道」区分；信封形态不变
- [x] 1.7 模块头补一段 `cli_run` 超时合同说明
- [x] 1.8 评审 r1：spec 把「不发信号」限定到正常返回路径（P2-1）；Ctrl-C / 读终端的说明改为 dev 专有限制（P3-2）

## 2. 测试与验证

- [x] 2.1 单测 9 项（design §5）：现场 a、现场 b、无后代超时、结果信封、截断口径、已释放管道的后台进程不被清理、
      僵尸保持到 killpg 之后、直接子进程关掉管道后继续运行（r2 P3-1）、超时清理连同已重定向后台进程（r2 P3-3）；现场 a、b 另断言超时后直接子进程已回收（P3-3）；`KillOnDrop` 在孙进程已死断言通过后解除（P3-4）
- [x] 2.2 `cargo fmt --check`、`cargo clippy -- -D warnings`、`cargo test --lib harness::tools` 通过
- [x] 2.3 新增断言逐条**反向必红**实测：旧实现整体回放（a、b 红）；仅去掉 killpg（a、b 的「孙进程消失」红）；
      丢 stderr（信封、截断红）；退出码强置 0（信封红）；截断少一字符（截断红）；截断边界 `>` 改 `>=`（截断红）；
      正常返回路径也 killpg（已释放管道测试红）；评审 r1 补：超时后不 wait（现场 a、b 与僵尸窗口测试红）、探测时提前
      try_wait 回收（僵尸窗口测试红）；评审 r2 补：waitid 返回 0 即当已退出（m5，关管道测试红）、去掉 killpg（混合后台进程测试红）。读数：`.local/probes/cli-timeout-dec08/`
- [x] 2.4 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（作者自跑；`scripts/gate.sh quick` 由编排方另跑）

## 3. 真机验收场景

- [ ] 3.1 **放弃**新增真机验收场景（编排方 2026-12-08 裁决：不需要）。理由：改动全在 `cli_run_within` 这一个 Rust
      函数内；单测用真实子进程走与 app 完全相同的 `cli_run` 代码路径，现场 a、b 与窗口测试都已覆盖；真机场景
      只会多出一次 60 秒等待，可观测的结果与单测相同（`cli_timeout` 从工具输出到 transcript 的链路本 change 未动）

## 4. 节点 2 记录

- [ ] 4.1 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS /
      native PASS / archived）；失败项按「失败与 finding 归类」四类归因，不混算
- [ ] 4.2 `docs/backlog.md` 归档跟踪队列落一条记录（tasks 全勾后；判据见 openspec-workflow「归档队列的机器判据」）。
      本 change 无对应的 backlog 待修条目需要同批删除（已 `rg` 核对）
