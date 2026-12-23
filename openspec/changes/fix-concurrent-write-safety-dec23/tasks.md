# Tasks: fix-concurrent-write-safety-dec23

> 节点 1 不送 Alex：属 [AGENTS.md](../../../AGENTS.md)「可自决清单」的确定性缺陷，由编排方直接立项（见 [proposal.md](proposal.md) 头部）。

## 1. 注册表读一致性（缺陷一）

- [x] 1.1 `vault_registry`：tmp 名唯一化（pid + 进程内序号 + 随机段）、`create_new` 独占创建、撞名换名重试且不删残留；旧固定名 `<id>.json.tmp` 不再被使用
- [x] 1.2 `vault_registry`：进程内写锁把 `vault_register` / `mark_opened_at` / `sweep_registry` / `restore_entry_at` / `remove_entry_at` 的「读 → 改 → 落盘」整段串行；持锁路径调 `write_entry_unlocked`
- [x] 1.3 `vault_registry`：`read_entry_file` 解析失败时 1ms 短退避重试一次；读不到不重试
- [x] 1.4 回归测试：4 写者 × 5000 次写 + 2 读者压力（读者零不可解析、零「未登记」误判、写者零失败）；tmp 名唯一性单测；旧固定 tmp 名不被截断 / 不被删的单测
- [ ] 1.5 变异判红：临时改回「固定 tmp 名 + `fs::write` 截断 + 无写锁 + 无读侧重试」，压力测试必须判红；恢复后判绿。两次读数记进证据

## 2. CAS 写互斥（缺陷二）

- [x] 2.1 `fs_io`：新增 `CAS_WRITE_LOCK`，包住 `save_document` / `fs_patch_file` / `rename_entry` / `fs_move_entry` 的整段（含落盘后回读 revision）；`write_bytes_atomic` / `write_document_atomic` 不取锁（既有并发写测试语义不变）
- [x] 2.2 回归测试：`fs_patch_file` 两线程同基准并发 1000 轮、`save_document` 200 轮，恰好一方成功、零双成功、落败方 `document_conflict`；改名同目标 200 轮恰好一方成功、落败方 `fs_already_exists`
- [ ] 2.3 变异判红：临时去掉互斥（`cas_write_guard` 换成不互斥的占位），并发测试必须判红；恢复后判绿。两次读数记进证据

## 3. 读账本键（缺陷三）

- [x] 3.1 `harness/tools.rs`：`ledger_key` 改用 `fs_io::resolve_in_vault_for_agent` 解析后的规范化 vault 内绝对路径；`gate_existing_target` 返回解析结果（`vault_read` 复用 deny 闸的同一次解析）；既有账本用例改按新键断言
- [x] 3.2 回归测试：读 `notes/a.md` 后外部改写，再用 `notes//a.md` / `notes/./a.md` / `./notes/a.md` /（大小写不敏感文件系统上的）`Notes/A.md` patch，全部判 `document_conflict` 且一个字节都不写
- [ ] 3.3 变异判红：临时把 `ledger_key` 改回 `path.trim_start_matches("./")`，三种写法必须判红；恢复后判绿。两次读数记进证据

## 4. 验证

- [ ] 4.1 `cargo fmt --check` / `cargo clippy --all-targets -- -D warnings` / `cargo test` 全绿
- [ ] 4.2 `node tests/unit/run.mjs` 与 `node scripts/acceptance/run.mjs --check` 全绿
- [ ] 4.3 `scripts/gate.sh quick` 全绿（照抄 `GATE RESULT` 原文行与退出码）
- [ ] 4.4 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS
- [ ] 4.5 新增断言的**反向必红**实测（1.5 / 2.3 / 3.3 三处变异）读数进证据
- [ ] 4.6 节点 2 记录按 `proposal.md`「节点 2：归档记录」五态表填写（口径见 `docs/process/openspec-workflow.md`「状态分列」）；失败项按「失败与 finding 归类」四类归因

## 5. AI 入口

- [x] 5.1 不涉及：本 change 只修三处确定性缺陷，不新增 / 不改任何 capability 的模型可达途径（工具集、系统上下文、skill 正文均无变化），不重新生成 lumir skill。豁免理由：无新 capability、无新工具、无用户可见行为变化；`document_conflict` / `fs_already_exists` 的错误码与文案逐字沿用。
