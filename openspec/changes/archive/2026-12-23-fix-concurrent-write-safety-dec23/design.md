# Design: fix-concurrent-write-safety-dec23

三处缺陷的修法、影响面与边界。事实来源是 2026-12-23 的探针读数（路径见 [proposal.md](proposal.md) 头部）与 `master` 上的实现。

## 1. 缺陷一：vault 注册表读一致性

### 1.1 现状与根因

`write_entry` 用 `path.with_extension("json.tmp")` 生成**固定** tmp 名，`fs::write` 会截断已有同名文件。进程内两个写者——command 通道（`vault_register` / `sweep_registry`）与启动恢复线程（`mark_opened`）——写同一项时互相截断对方的 tmp，随后的 rename 可能把空文件或半截内容发布到最终路径。读侧 `read_entry_file` 把「解析失败」与「不存在」都收敛成 `None`，于是读者既可能拿到不可解析的字节，也可能把已登记的 vault 读成「未登记」。

### 1.2 修法（三层）

- **tmp 名唯一化**：`tmp_path_for` 生成 `<目标文件名>.tmp-{pid}-{进程内序号}-{随机段}`，同目录（rename 原子）。用 `OpenOptions::create_new(true)` 独占创建；撞名只可能是崩溃残留（pid 被回收 + 随机段相同），此时换名重试、MUST NOT 截断或删除它。注册项 id 只允许 `[A-Za-z0-9_-]`（`valid_id`），带 `.tmp-` 段的名字不可能与注册项文件同名。
- **枚举入口按名字跳过 tmp**（独立评审 P3 收口）：落盘在 `write_all` 成功后、`rename` 之前崩溃会留下**内容完整、合法**的 tmp（不只是半截），`read_entry_file` 会把它解析成合法条目——靠「解析失败」兜不住。于是五个枚举入口（`list_vaults` / `find_by_path` / `sweep_registry` / `registered_vault_paths` / `remap_candidates`）MUST 过**同一个**判据 `is_registry_tmp_name`（含 `.tmp-` 段或以 `.json.tmp` 结尾；MUST NOT 各写一份）。旧实现的固定名残留会被下一次成功写截断复用（自清理），新实现 `create_new` + 永不复用，残留只增不减，所以旧式 `<id>.json.tmp` 一并跳过。
- **移除顺带清残留**：`remove_entry_at` 删掉 `<id>.json` 之后清掉该 id 的残留 tmp（`<id>.json.tmp` 与 `<id>.json.tmp-*`，best-effort）；注册项文件已不在时（幂等 `None`）也清。前缀匹配安全：id 不含 `.`，别的 id 的条目 / 残留不可能以 `<本 id>.json.tmp` 开头。跨进程在途写入的 tmp 被删时那次写入的 rename 失败并如实报错——该 id 正在被移除，那次写入本来也不该再落地。
- **进程内写锁**：`REGISTRY_WRITE_LOCK` 把「读注册项 → 改 → 落盘」整段串行。持有范围是 `vault_register`（读上一版 `last_opened_at` → 写整项）、`mark_opened_at`、`sweep_registry`、`restore_entry_at`（目标已存在则不覆盖 → 落盘）、`remove_entry_at`（读原值 → 删文件）。锁不可重入：持锁路径一律调 `write_entry_unlocked`；`write_entry` 是带锁外壳，只给不涉及读-改-写的独立落盘（测试夹具）用。
  - 顺带关掉一条同形态的丢失面：移除与 `mark_opened` 并发时，后者可能凭旧值把用户刚移除的注册项写回（复活）。整段持锁后两者互斥。
- **读侧重试一次**：`read_entry_file` 读到字节却解析不了时，1ms 短退避后重读一次再判 `None`；读不到（不存在 / 不可读）是确定态，不重试。

### 1.3 影响面与边界

- 唯一 tmp 名 + 写锁下，最终路径上的内容任何时刻都是某个写者的完整版本；读者零不可解析、零「未登记」误判。
- 完整残留 tmp 不再被枚举成注册项（同名重复 / 幽灵项 / 已移除 vault 的复活都因此关掉）；残留本身由 `remove_entry_at` 顺手清掉，长期残留只可能来自「从未被移除过」的 id。
- **跨进程边界**：唯一 tmp 名让两个 Lumir 实例不共用 tmp 路径（不再互相截断），但读-改-写仍可能丢更新（后写者覆盖先写者），由下次 `sweep_registry` / 重新注册自愈；跨实例互斥本批不做。
- 时序：写者之间串行，`sweep_registry` 在 5000 项注册表上原本就要 ~98ms（探针 ④ E3），持锁期间并发的 `mark_opened` / `vault_register` 排队等待；读者不取锁，不受影响。

## 2. 缺陷二：同瞬写覆盖（CAS 写路径）

### 2.1 现状与根因

`fs_io` 的 CAS 写核心是「取 stat 快照 → 读字节 → 比 hash → 写 tmp → `sync_all` → rename 前重取 stat 比对」。rename 前的 stat 守卫只**收窄**窗口（微秒级），不提供互斥：两个进程内写者以同一基准同时起跑时，双方的校验都通过，双方的 rename 都落地，后写者静默覆盖先写者（探针 ① F2：1000 轮里 89 轮双成功）。落盘内容始终完整，被覆盖的写入拿不到任何冲突信号。

### 2.2 修法

`CAS_WRITE_LOCK`（进程内互斥）包住四条「读-比-写」路径的整个函数体：

- `save_document`（编辑器保存）：取快照 → 读 revision → 比对 → 落盘 → 回读 revision；
- `fs_patch_file`（`vault_patch`）：取快照 → 读字节 → 比 hash → 应用编辑 → 落盘 → 回读 revision；
- `rename_entry` / `fs_move_entry`：目标存在性探测 → 写路径复查 → rename。

锁持有到函数返回，因此落盘后回读的 revision 描述的一定是自己这次写入。`write_bytes_atomic` / `write_document_atomic` 本身**不取锁**（既有的「并发写同一目标各自成功」测试语义不变），锁不可重入。

### 2.3 影响面与边界

- **同进程内第二个写者必然看到变化**：CAS 路径拿到 `document_conflict`，改名 / 移动路径拿到 `fs_already_exists`；不存在「双成功」。
- **无关文件的写入也被串行**（一把全局锁）：文档保存 / patch / 改名 / 移动都是低频动作，代价可接受；不按路径分片是为了不引入「同一文件两条锁」的错配面。
- **跨进程边界（已知）**：锁是进程内的。两个 Lumir 实例同时写同一文件时，仍只有 rename 前的 stat 守卫，窗口收窄到微秒级但不为零；平台原子排他改名（`renameatx_np`）本批不做。
- 附件内容寻址写入（`write_attachment` / `write_attachment_atomic`）不纳入：它靠 `RejectExisting` 去重，同名即同内容，没有「后写者覆盖先写者」的丢失面。
- 新建路径（`vault_create_file` / `create_file_entry` / `create_dir_entry`）不纳入：保证来自 `create_new` / `create_dir` 的内核原子语义，不存在检查-创建窗口。

## 3. 缺陷三：读账本键

### 3.1 现状与根因

`ledger_key` 只做 `path.trim_start_matches("./")`。模型在 `vault_read` 与 `vault_patch` 里写同一个文件但换一种写法（`notes//a.md`、`notes/./a.md`、大小写不同的 `Notes/A.md`）时，两侧的键不同，账本查不到；allow 档于是回落「执行时刻当前值」，本会话读后被外部改写的冲突信号丢失（探针 ① E6：三种写法 patch 均返回 ok）。

### 3.2 修法

账本键改用 `fs_io::resolve_in_vault_for_agent` 解析后的**规范化 vault 内绝对路径**。`vault_read` 的 deny 闸与 `vault_patch` 的 `gate_existing_target` 本来就调这个函数，现在把它的返回值留下来当键（`gate_existing_target` 因此返回解析结果），不重复解析。

**MUST NOT 另写一份路径规范化**（[REVIEW.md](../../../../REVIEW.md)「同一语义两处真源」条）：键由既有解析真源给出，`notes//a.md` / `notes/./a.md` / `Notes/A.md` 与 `notes/a.md` 因此落到同一个键（macOS 的 `canonicalize` 把大小写变体收敛到盘上的真实名字，已实测）。

### 3.3 影响面与边界

- 账本从「按模型写的字符串记账」变成「按文件记账」：同一文件的不同写法共用一条记录；被改名 / 移走的文件不再命中旧记录（那时它已是另一个文件，回落「无读记录」的批准窗 CAS，与既有口径一致）。
- 账本键是绝对路径，仅在进程内、随会话存亡，不落盘、不进任何契约。

## 4. 验证口径

- 缺陷一：多写者（`vault_register` + `mark_opened`）× 多读者压力下读者零不可解析、零「未登记」误判、写者零失败；tmp 名唯一性单测 + 「旧固定 tmp 名不被踩」单测。
- 缺陷二：两线程同基准并发 1000 轮（`fs_patch_file`）/ 200 轮（`save_document`），恰好一方成功、零双成功；改名同目标 200 轮恰好一方成功。变异（去掉互斥）必须判红。
- 缺陷三：读 `notes/a.md` 后外部改写，再用三种写法 patch，全部判 `document_conflict` 且一个字节都不写。变异（改回旧键）必须判红。
