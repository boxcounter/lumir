# Tasks: fix-script-denied-path-relative-dec29

## 1. 修复

- [x] 1.1 先写红测：真实沙箱下跑 `../<file>`（vault 之外）与 `logs/../notes/<file>`（落回 vault 内）两种含 `..` 段的目标，
      确认修复前均被判 `exit_nonzero`、无 `denied_path`，并记下真实 stderr 形态。
- [x] 1.2 `absolutize_stderr` 把含 `..` 段的相对记号还原成 vault 下的绝对路径；其余形态不动。
- [x] 1.3 反例与记号级单测：stderr 无被拒路径仍 `exit_nonzero`；绝对路径、文件名含 `..` 但无 `..` 段的记号、非拒绝行不动。

## 2. 验证

- [x] 2.1 `cargo test --manifest-path src-tauri/Cargo.toml script_runner` 全绿；`cargo fmt --check` 干净。
- [x] 2.2 新增断言逐条反向必红：把修复条件临时还原后重跑，三条 `..` 形态断言判红、其余全绿；恢复后判绿。两次读数见下方记录。
- [x] 2.3 AI 入口：豁免——只修正既有失败归类对 `..` 形态的漏判，不新增模型可用能力；无 spec 增量，`lumir` skill 正文无需重新生成。
- [x] 2.4 `scripts/gate.sh` 对应档全绿（合并前由编排方跑）。
- [x] 2.5 独立 reviewer 评审 clean / merge。
- [x] 2.6 真机验收场景 1347（脚本越界写入 vault 之外）复跑 PASS，证据落 `.local/acceptance/`。
- [x] 2.7 `openspec validate --all --strict` 通过。
- [x] 2.8 节点 2 记录按 `proposal.md` 的五态表填写。

## 记录

2026-12-29（worker，未提交）：

- 修复前（临时还原修复条件，`cargo test --manifest-path src-tauri/Cargo.toml script_runner`）：
  `test result: FAILED. 24 passed; 3 failed`——失败的恰是三条新断言：
  `relative_parent_dir_target_outside_vault_is_write_out_of_scope`、`relative_parent_dir_target_inside_vault_reports_vault_relative_path`、
  `absolutize_stderr_rewrites_only_relative_path_tokens_on_denied_lines`；既有断言与「无被拒路径仍 exit_nonzero」反例全绿。
- 真实 stderr 形态（修复前临时打印，已删除该打印）：`.lumir/scripts/a.sh: line 2: ../acc-outside-<pid>: Operation not permitted`。
- 修复后：`test result: ok. 27 passed; 0 failed; 0 ignored; 0 measured; 1907 filtered out`，退出码 0。
- 过程中一次测试 oracle 缺陷：记号级单测的期望串漏算了「去尾部冒号后以空格拼接」的既有行为，修正期望串后判绿（产品代码未动）。
- `cargo test --manifest-path src-tauri/Cargo.toml cron::`：`test result: ok. 179 passed; 0 failed`。
- 读数已落 `.local/`：`/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/script-denied-path-20261229/`
  （该目录 `README.md` 记明：红基线那次跑的原始日志缺失，只有绿跑 / `cron::` / clippy / fmt / 打包重建五份）。
