# Tasks: deny-unicode-casefold

> 节点 1：纯收紧（经新旧折叠并集保证），lead 代裁（依据 Alex 2026-12-15「可以。额度不设上限。」）。

## 1. 折叠函数与比较点

- [x] 1.1 `policy.rs` `fold()`：NFD + 逐字符「大写→小写」近似完整 case folding，迭代到不动点，`ı` 原样保留，收尾 NFC；ASCII 走快路径
- [x] 1.2 `is_policy_file_or_ancestor` 的 `to_lowercase()` 改用 `fold`
- [x] 1.3 新增 `policy::names_equivalent`，`tools.rs` 两处 `.lumir` 段的 `eq_ignore_ascii_case` 改用它
- [x] 1.4 全仓清点路径比较点并写入 design「比较点清单」（不属于权限判定的 `to_lowercase` 逐条说明不改的理由）

- [x] 1.5 `fs_io.rs` hidden 写入口匹配器改为折叠后比较（`build_matcher_folded` / `policy::fold_name`），design §5

- [x] 1.6 评审 r1 P1-1：新增 `fold_legacy`，`Policy::matches` / `is_policy_file_or_ancestor` / `names_equivalent` / hidden 写闸取新旧折叠并集（design §2.1.1）；`fs_io.rs` 注释写明字符类折叠边界（P3-1）

## 2. 测试

- [x] 2.1 `Policy::matches`：五类等价对（外加 `ẞ`/`Σ`）、模式与路径互换两个方向、字面 / 通配 / 词内；ASCII 与中文正对照；`Ａ`、`ı` 不被并
- [x] 2.2 `vault_read` / `vault_list` / `vault_search` / `skill_load` 端到端：五类等价对、两个方向都被拒；ASCII 与中文路径行为不变
- [x] 2.3 沙箱一致性（真实 `sandbox-exec`）`glob_translation_agrees_with_policy_matches` 追加 Unicode 行（字面、通配、NFC/NFD 叠加、`ı` 反例）
- [x] 2.4 新断言反向必红：把 `fold` 临时换回旧实现（NFC + `to_lowercase()`），`names_equivalent_uses_the_deny_fold`、`unicode_case_fold_pairs_match_in_both_directions`、`deny_covers_unicode_case_fold_equivalents`、`glob_translation_agrees_with_policy_matches` 四条判红；恢复后判绿（读数见 design「验证读数」）。`unicode_case_fold_keeps_ascii_cjk_and_does_not_overmerge` 与 `deny_unicode_fold_keeps_ascii_and_cjk_behaviour` 是正对照 / 反例，旧实现下同样通过，属预期

- [x] 2.5 hidden 写入口：`hidden_write_gate_follows_unicode_case_folding`（`.DS_ſtore` 等命中、`ı` 与近似名不命中）；反向必红：换回 `case_insensitive(true)` 判红，恢复判绿

- [x] 2.6 评审 r1 四组反例 + 固定种子随机对拍（并集对旧折叠零放宽）；反向必红：去掉并集旧路径两条判红，恢复判绿

## 3. AI 入口

- [x] 3.1 AI 入口：无变化。本 change 不新增或改变用户可见功能，harness 的工具集合与参数不变，只是 `deny` 的匹配更严；`lumir` skill 正文只索引 capability，不描述折叠细节（`grep 大小写` 无相关条目），无需重新生成

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 `scripts/gate.sh quick` 全绿：`GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，退出码 0（日志 /tmp/gate-quick-casefold2.log；SKIP 为 tsc-visual 依赖未装）
- [x] 4.3 验收场景：无新增 / 更新（无 UI 与真机行为变化；回扫既有场景的闸期望：本 change 只收紧等价名，既有场景用 ASCII / 中文路径，期望不变）
- [ ] 4.4 节点 2 记录按 `proposal.md` 五态表填写（待提交与归档）
