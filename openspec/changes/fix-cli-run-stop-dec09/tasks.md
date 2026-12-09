# Tasks: fix-cli-run-stop-dec09

## 1. 实现（src-tauri/src/harness/tools.rs）

- [x] 1.1 `execute_with_revision` 把 `_aborted` 改为 `aborted` 并透传给 `cli_run`
- [x] 1.2 `cli_run` / `cli_run_within` 增加 `aborted: &dyn Fn() -> bool` 参数；生产 `execute` 路径透传，
      测试路径传 `&|| false`（或 `run_sh_with_aborted` 的翻转判据）
- [x] 1.3 等待循环在完成判据之后、超时判据之前加停止检查：`aborted()` 翻真即 `kill_cli_process_group` +
      回送 `{ok:false, code:"turn_aborted", message}`；message 点明命令已随整个进程组被终止
- [x] 1.4 模块头补一段 `cli_run` 停止合同说明

## 2. 测试与验证

- [x] 2.1 单测 3 项：长命令停止、握管道的后台孙进程停止、忽略 aborted 照旧超时（反向必红）
- [x] 2.2 `cargo test --lib cli_run` 通过（17 项，含既有 8 项超时测试与 3 项新停止测试）
- [x] 2.3 新增断言逐条**反向必红**实测：`cli_run_ignored_abort_still_times_out`（aborted 恒假 ⇒ 照旧
      `cli_timeout`，证明「立即返回」由 aborted 判据驱动，不是实现里别的副作用）；真机场景 916 的反向必红是
      「旧实现忽略 aborted ⇒ 回合等满 30 秒、3 秒上界必红」（lead 跑 native 前先在旧实现上判红）
- [x] 2.4 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 2.5 `scripts/gate.sh quick` 通过（GATE RESULT 原文行 + 退出码进 proposal 节点 2 记录）

## 3. 真机验收场景

- [x] 3.1 新增场景 `916-harness-cli-run-stop` + fixture `harness-mock-cli-run-stop.json`：mock 调
      `cli_run sleep 30`，点停止，断言回合快速收口（3 秒上界）+ 工具行读 `sleep` + `turn_aborted` 落盘
- [x] 3.2 `node scripts/acceptance/run.mjs --check` 静态校验通过

## 4. 节点 2 记录

- [x] 4.1 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS /
      native PASS / archived）；失败项按「失败与 finding 归类」四类归因，不混算
- [x] 4.2 `docs/backlog.md` 归档跟踪队列落一条记录（tasks 全勾后；判据见 openspec-workflow「归档队列的机器判据」）。
      本 change 无对应的 backlog 待修条目需要同批删除（已 `rg` 核对）
