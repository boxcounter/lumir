# Tasks: protect-lumir-config-read

## 1. 核查与复现
- [x] 1.1 核查 `cli_run` 配置目录保护现状（master `e5865655`：`aacecab8` 已入库，strict / permissive 共用，off 跳过）
- [x] 1.2 复现真缺口 A（vault_read 读到 vault 内的配置目录）与真缺口 B（XDG 指向别处时默认目录可读）

## 2. 实现（只收紧）
- [x] 2.1 `policy::in_lumir_config_dir`：与沙箱同源取配置目录，当前 vault 在其内时不拦
- [x] 2.3 `sandbox_config_dirs()`：`config_dir()` 解析结果 + `$HOME/.config/lumir`，去重，HOME 不可解析跳过；沙箱与 vault 闸共用
- [x] 2.2 `fs_io::resolve_in_vault_for_agent` 与 `vault_search` / `vault_list` 的 `DenyFilter` 接入，命中回 `fs_not_found`

## 3. 测试
- [x] 3.1 `sandbox_escape_tests`：cat / ls / 符号链接 / `..` / 大小写 / 只读白名单命令 / cp / 嵌套 shell，strict 与 permissive 两级
- [x] 3.2 XDG 分支、off 档无保护、白名单命令分类为只读（只有沙箱在守）
- [x] 3.3 默认目录缺口：先以 `known_gap_…` 复现，lead 代裁后翻转为 `default_home_config_dir_is_denied_even_when_xdg_points_elsewhere`；集合去重与 HOME 不可解析用例 `config_dir_set_dedups_and_skips_an_unresolvable_home`；vault 工具侧 `vault_read_denies_the_default_home_config_dir_inside_the_vault`
- [x] 3.4 `tools.rs`：vault_read / search / list 在配置目录落进 vault（可见与隐藏两种落点）时都不泄露
- [x] 3.5 反向必红：关掉 `in_lumir_config_dir` 的命中、关掉 `sandbox_spec` 的配置目录装配，对应用例判红；恢复后判绿

## 4. 验收场景
- [x] 4.1 新增场景 943（mock provider：cli_run cat 配置文件被拒，strict 与 permissive）并重新生成 COVERAGE.md
- [x] 4.2 真机执行场景 943：1/1 PASS，证据 /Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-15-protect-lumir-config-read/943-cli-run-config-dir-denied-dec15

## 5. AI 入口
- [x] 5.1 更新 lumir skill 运行环境节（`scripts/gen-lumir-skill.mjs` → `SKILL.md`）：配置只能经 `settings_read` 读，配置目录对 cli_run 与 vault 工具不可读，off 无此保护

## 6. 验证
- [ ] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 6.2 `scripts/gate.sh quick` 全绿，附 `GATE RESULT` 原文与退出码
- [ ] 6.3 节点 2 记录按 `proposal.md` 的五态表填写
