# Proposal: 并发写安全三处确定性缺陷修复——注册表读一致性、CAS 写互斥、读账本键

- Change ID: fix-concurrent-write-safety-dec23
- 日期: 2026-12-23
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 依据探针：`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/cross-vault-dec23/`（git 外；读数 `out/p1.txt`、`out/p1b.txt`、`out/p4-summary.txt`、`out/p4-race-bytes.txt`，探针源码 `src/p1.rs` / `src/p1b.rs` / `src/p4.rs`）
- 承接：已合入 master 的 change `add-cron-cross-vault-run-dec21` 的 design 第 6 节「实现期探针结论（2026-12-23 实测）」——该节把「是否加固」留给实现期裁决，本 change 就是那份裁决的落地

> **节点 1 不送 Alex（2026-12-23）**：本 change 属 [AGENTS.md](../../../../AGENTS.md)「可自决清单」第一条——三处都是**可复现、违背现行 spec / 模块既有保证、修法不改产品设定**的确定性缺陷，由编排方直接立项修，不作为裁决点抛给 Alex。本 change 只修缺陷：不新增能力、不改任何提示文案与界面、不改产品设定。

## Why

三处缺陷都由 2026-12-23 的探针实测坐实（探针只调 `lumir_lib` 的公开 API，不启 app、不碰 GUI）。每处各自违背了一条**既有**保证：

1. **vault 注册表的读一致性**（探针 ④，`out/p4-summary.txt` / `out/p4-race-bytes.txt`）：`vault_registry::write_entry` 的临时文件名固定为 `<id>.json.tmp`（`path.with_extension("json.tmp")`），进程内两个写者（command 通道的 `vault_register` / `sweep_registry` 与启动恢复线程的 `mark_opened`）互相截断对方的 tmp，rename 可能把**空文件或半截内容**发布到最终路径。实测 4 写者 × 2 万次写下，读者 159891 次读最终路径里 1797 次（1.12%）不可解析、`is_registered` 1689 次（1.06%）读成「未登记」；8 写者时 11.2% / 10.4%。**违背的既有保证**：`vault-workspace` living spec「vault 注册表与显式重映射」的「注册表项的写入 SHALL 采用临时文件 + rename 原子替换」，以及 `vault_registry` 模块头「每项都是整文件原子替换，读到的永远是某个完整版本、不会撕裂」。
2. **同瞬写覆盖**（探针 ①，`out/p1b.txt`）：`fs_io` 的 CAS 写核心是「读字节 → 比 hash → 写 tmp → `sync_all` → rename 前重取 stat」，rename 前的 stat 守卫只**收窄**窗口、不提供互斥。两个进程内写者以同一基准在同一窗口起跑时，1000 轮里 89 轮两边都返回 ok，后写者静默覆盖先写者（8 写者 200 轮：工具层 623 次成功 / 423 次被静默覆盖）。落盘内容始终完整（torn = 0），但**被覆盖的写入没有任何冲突信号**。**违背的既有保证**：`fs-io` living spec「文档保存与冲突恢复」与「局部 patch 写入」的 revision CAS「不一致时 SHALL 返回 `document_conflict` 并拒绝写入，MUST NOT 静默覆盖外部修改」——同进程内的并发写者之间这条保证不成立。
3. **读账本键**（探针 ①，`out/p1.txt` E6）：`harness/tools.rs` 的 `ledger_key` 只去掉前导 `./`。同一文件换写法（`notes//a.md`、`notes/./a.md`、大小写不同的 `Notes/A.md`——macOS 默认大小写不敏感）时账本查不到，allow 档回落「执行时刻当前值」，本会话读后被外部改写的冲突信号丢失：三种写法 patch 均返回 ok。**违背的既有保证**：`harness` living spec「写冲突检测与重新审批」的「放行档 MUST NOT 以『取执行时刻当前 revision』绕过比对」——换一种路径写法就等于绕过了比对。

## What Changes

逐条对应 `specs/` 增量（`fs-io` / `vault-workspace` 各一条 ADDED，`harness` 一条 MODIFIED）：

1. **注册表写入**：临时文件名唯一化（pid + 进程内序号 + 随机段，`create_new` 独占创建、撞名换名重试且不删残留）；进程内写锁把「读注册项 → 改 → 落盘」整段串行（`vault_register` / `mark_opened` / `sweep_registry` / `restore_entry_at` / `remove_entry_at`）；读侧解析失败时重试一次（1ms 短退避）；五个枚举入口按**同一个**名字判据跳过写入临时文件（独立评审 P3：落盘在 `write_all` 成功后、`rename` 之前崩溃会留下**内容完整**的 tmp，靠「解析失败」兜不住）；`remove_entry_at` 顺带清掉该 id 的残留 tmp。
2. **CAS 写路径**：新增一把进程内互斥，包住 `save_document`（编辑器保存）、`fs_patch_file`（`vault_patch`）、`rename_entry` / `fs_move_entry`（检查-写）的「读当前字节 → 比对 → 落盘 → 回读 revision」整段；同进程内第二个写者必然看到变化并拿到 `document_conflict`（改名 / 移动路径拿 `fs_already_exists`）。
3. **读账本键**：改用 `fs_io::resolve_in_vault_for_agent` 解析后的规范化 vault 内绝对路径，MUST NOT 另写一份路径规范化。

## Non-goals

- **跨进程（两个 Lumir 实例）不加锁**：进程内互斥不覆盖跨实例；跨实例仍只有 rename 前的 stat 守卫（窗口收窄到微秒级、不为零）与唯一 tmp 名。本批不做平台原子排他改名。
- **不改任何提示文案与界面**：`document_conflict` / `fs_already_exists` 的错误码与文案逐字沿用；本 change 不新增错误码。
- **不碰** settings-panel / harness-panel / review 相关文件。
- 不改附件内容寻址写入（`write_attachment` / `write_attachment_atomic` 靠 `RejectExisting` 去重，没有「后写者覆盖先写者」的丢失面，不纳入这把锁）。
- 不改注册表的失效治理语义、归档宽限期、移除 / 撤销语义。

## Impact

- 影响的 specs：`fs-io`（ADDED）、`vault-workspace`（ADDED）、`harness`（MODIFIED「写冲突检测与重新审批」）。
- 影响的代码：`src-tauri/src/vault_registry.rs`、`src-tauri/src/fs_io.rs`、`src-tauri/src/harness/tools.rs`。
- 关联约束：写盘路径多了一把进程内锁（时序影响与跨进程边界见 [design.md](design.md)）；不改产品设定、不改文案与界面。

## 节点 2：归档记录（实现完成后填写）

口径见 [docs/process/openspec-workflow.md](../../../../docs/process/openspec-workflow.md)「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `fix-concurrent-write-safety-dec23`（worktree `/Users/boxcounter/Code/Boxcounter/lumir/.agents/worktrees/fix-concurrent-write-safety-dec23`）；实现提交 `8f328f6c`，读数与队列提交 `c557429b`，队列条目格式修正 `9868b38f`，节点 2 记录 `c8f46a66`，独立评审 P3 收口 `6d1edbe7`；未合 master、未 push |
| released | 不适用 | 本批不打包 |
| machine PASS | 是 | `scripts/gate.sh quick`：`GATE RESULT: 17/17 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 1 = `tsc-visual`，`tests/visual` 依赖未装）；另 `node scripts/acceptance/run.mjs --check` 退出码 0（419 个场景静态校验通过）。本 change 不动 `src/**`，按门禁口径不跑 visual 档。P3 收口后复跑同一条 quick，读数相同 |
| native PASS | 不适用 | 本 change 不改用户可见行为，无真机验收场景；回归由 cargo test 内的并发 / 变异双读数承担 |
| archived | 是 | 归档提交 `71354ca7` + `--archived` PASS（见归档后段） |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

### 归档前 — 2026-12-23：

1. **方案已批准**：节点 1 按「可自决清单」第一条（确定性缺陷：可复现、违背既有保证、修法不改产品设定）不送 Alex，proposal 头部已写明。三处缺陷的实测证据见 `.local/probes/cross-vault-dec23/`（git 外）。
2. **独立 reviewer**：非作者独立评审 clean / merge，绑定 tip `5338ede4`（实现评审一轮 clean 附 P3，P3 收口后增量确认 clean，并补跑 `cargo test --lib` 1780 passed 与四处变异判红）。合入时 rebase 到 master `82f04206`，只带入与本 change 无关的落地归档前收尾提交，本 change 文件内容与评审版本一致。
3. **tasks 完成**：全部勾选（含评审 P3 收口一节）。
4. **门禁与真机**：machine —— `scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 1 = `tsc-visual`，`tests/visual` 依赖未装）。native —— 不适用：本 change 不改用户可见行为，无真机验收场景；回归由 cargo test 内的并发测试与变异双读数承担。
5. **规格对账（归档前读数）**：`bash scripts/docs-check.sh` PASS（含 `scripts/openspec-archive-check.mjs` 门禁模式）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；归档跟踪队列有且仅有一条本 change 的条目。

### 归档后 — 2026-12-23：

- 归档提交：`71354ca7`；归档目录 `openspec/changes/archive/2026-12-23-fix-concurrent-write-safety-dec23/`，并入后的 living spec `openspec/specs/fs-io/spec.md`、`openspec/specs/harness/spec.md`、`openspec/specs/vault-workspace/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-concurrent-write-safety-dec23`，exit 0）：`Totals: + 2, ~ 1, - 0, → 0`；`Change 'fix-concurrent-write-safety-dec23' archived as '2026-12-23-fix-concurrent-write-safety-dec23'.`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 4 处（扫过 6 篇 Markdown / 9 条相对链接）`。
- lumir skill 读数：`openspec-archive: lumir skill 无变化`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-23-fix-concurrent-write-safety-dec23：1 条 MODIFIED，对比 12 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-23）。
