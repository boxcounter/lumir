## ADDED Requirements

### Requirement: 进程内 CAS 写互斥

所有「读当前字节 → 比对 → 落盘」的 CAS 写路径 SHALL 共用**一把进程内互斥**，把整段（取 stat 快照 → 读字节 → 比对 → 写 tmp → `sync_all` → rename → 回读 revision）串行化，使同进程内的第二个写者必然看到第一个写者造成的变化并拿到冲突信号，MUST NOT 静默覆盖先写者。覆盖路径 SHALL 至少含编辑器保存（`save_document`）、局部 patch（`fs_patch_file`，`vault_patch` 用它）与两条「检查目标是否已存在 → rename」的路径（`rename_entry` / `fs_move_entry`）；冲突信号沿用既有错误码与文案（CAS 路径 `document_conflict`，改名 / 移动路径 `fs_already_exists`），MUST NOT 新增错误码或改写提示文案。

落盘后回读的 revision SHALL 在同一段互斥内完成，返回值因此描述的是本次写入自己的结果。

**已知边界**：该互斥是**进程内**的。两个 Lumir 实例同时写同一文件时仍只有 rename 前重取 stat 的守卫（窗口收窄到微秒级、不为零），本能力 MUST NOT 被读成跨进程保证；平台原子排他改名不在本批范围。附件内容寻址写入（靠 `RejectExisting` 去重，同名即同内容）与新建路径（`create_new` / `create_dir` 的内核原子语义）SHALL NOT 被纳入这把锁——它们没有「后写者覆盖先写者」的丢失面。

#### Scenario: 同基准并发写恰好一方成功

- **WHEN** 进程内两个写者以同一 revision 基准同时对同一文件发起保存或局部 patch
- **THEN** 恰好一方成功并返回新 revision，另一方拿到 `document_conflict` 且一个字节都不写；落盘内容是胜者的完整结果

#### Scenario: 落败方不静默覆盖

- **WHEN** 两个写者的写入窗口重叠（后写者在先写者落盘前已通过自己的校验）
- **THEN** 后写者因为整段互斥而必然读到先写者造成的新内容，冲突信号 MUST 交回调用方，MUST NOT 出现「两边都返回成功、后写者静默覆盖先写者」

#### Scenario: 同目标改名恰好一方成功

- **WHEN** 进程内两个写者把不同源改名 / 移动到同一个目标名
- **THEN** 恰好一方成功，另一方拿到 `fs_already_exists`，目标内容是胜者的完整内容，落败方的源文件原样保留
