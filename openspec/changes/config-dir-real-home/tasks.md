# Tasks: config-dir-real-home

## 1. 实现（只收紧）
- [x] 1.1 `sandbox_spec::account_home_config_dir()`：`getpwuid_r(getuid())` 家目录下的 `.config/lumir`，取不到跳过；测试 seam `set_test_account_home_config_dir`
- [x] 1.2 `sandbox_config_dirs()` 并入该目录，与 `config_dir()` 解析结果、HOME 推导去重

## 2. 测试
- [x] 2.1 `account_home_config_dir_is_denied_even_when_process_home_is_rewritten`：HOME 指向临时目录，账户家目录配置在 strict 与 permissive 下 `cat` / `ls` 均被拒
- [x] 2.2 `account_home_config_dir_dedups_and_is_skipped_when_unavailable`：三方去重（含符号链接写法）；取不到时跳过

## 3. AI 入口
- [x] 3.1 无变化：lumir skill 运行环境节已写明配置目录对 `cli_run` 与 vault 工具不可读，本 change 不改模型可见的工具或行为描述，无新 capability；不重新生成 `SKILL.md`

## 4. 验证
- [ ] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 4.2 `scripts/gate.sh quick` 全绿，附 `GATE RESULT` 原文与退出码
- [ ] 4.3 节点 2 记录按 `proposal.md` 的五态表填写
