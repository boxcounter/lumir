## MODIFIED Requirements

### Requirement: 写冲突检测与重新审批

多个会话 MAY 并行修改同一 vault，写工具（`vault_patch`、`vault_create` 覆盖、`vault_move` 等会改写既有文件的工具）因此 SHALL 以**读时内容 hash 写时比对**拒绝过期写入：每个会话 SHALL 记录自己最近一次读到每个路径时的内容 hash（即既有 `file_revision` 的 SHA-256）；写入落盘前 SHALL 把该路径当前内容的 hash 与会话记录的读时 hash 比对，不一致即返回 `document_conflict`，**不写入任何内容**。会话没有该路径的读记录（例如模型凭搜索结果直接改）时，基准取预览时刻的 revision（既有批准窗 CAS），两者同一错误码。该规则同时适用于批准档与放行档：放行档 MUST NOT 以「取执行时刻当前 revision」绕过比对。会话自己成功写入后 SHALL 把该路径的读记录更新为写后 hash。

读记录的键 SHALL 是**解析后的规范化 vault 内绝对路径**，由既有的 vault 内路径解析（agent 读类闸）给出，MUST NOT 另写一份路径规范化：同一个文件的不同写法（`notes//a.md`、`notes/./a.md`、以及大小写不敏感文件系统上的 `Notes/A.md`）SHALL 落到同一个键，MUST NOT 因写法不同而查不到读记录、进而回落「执行时刻当前值」把读后被外部改写的冲突信号丢掉。

冲突结果 SHALL 作为工具错误回给模型，错误信息写明：文件在读取后已被修改（读时 hash 与当前 hash）、未写入任何内容、须重新读取后基于新内容重新提出修改。**重新提出的修改 MUST 重新走审批**：此前已采纳的批准只对那一次调用有效，不得沿用；transcript 里 SHALL 以冲突块呈现（「写入被拒 · 文件已被外部修改」+ `document_conflict` + 读时 / 当前两个 hash 与「未写入任何内容」），重读结果与新的审批卡随后出现在同一会话。编辑器保存冲突沿用既有 `document_conflict` 与 D41 文案，不因本条改变。系统 MUST NOT 自动合并、MUST NOT 自动重读后直接写入、MUST NOT 在批准卡上叠加「期间谁改了什么」的冲突详情。

#### Scenario: 读后文件被改，批准后写入被拒

- **WHEN** 会话 A 读取文件 F 后，用户或另一会话改写 F；A 提出 `vault_patch` 并被采纳
- **THEN** 落盘前比对发现 hash 不符，返回 `document_conflict`，F 不被写入；transcript 出现冲突块，列出读时与当前 hash 并写明未写入任何内容

#### Scenario: 冲突后须重读并重新审批

- **WHEN** 冲突结果回给模型后，模型重新读取 F 并提出新的 `vault_patch`
- **THEN** 新的修改生成新的审批卡（diff 基于新内容），必须再次采纳才落盘；前一次的采纳不沿用

#### Scenario: 放行档同样比对

- **WHEN** 权限档位对该写工具自动放行，且 F 在会话读取后被另一会话改写
- **THEN** 写入照样因 hash 不符被拒；放行档 MUST NOT 以执行时刻的 revision 通过

#### Scenario: 自己的写入更新读记录

- **WHEN** 会话 A 读取 F、成功 patch 一次，随后基于同一读结果再 patch 一次且其间无外部修改
- **THEN** 第二次写入通过比对（读记录已更新为第一次写后 hash），不误报冲突

#### Scenario: 无读记录回落批准窗 CAS

- **WHEN** 会话没有 F 的读记录而直接提出 `vault_patch`，批准期间 F 被改
- **THEN** 以预览时刻 revision 比对，不符即 `document_conflict`，与既有批准窗 CAS 一致

#### Scenario: 换写法仍命中读记录

- **WHEN** 会话 A 读 `notes/a.md` 之后该文件被外部改写，A 用 `notes//a.md`、`notes/./a.md` 或大小写变体 `Notes/A.md` 提出 `vault_patch`
- **THEN** 读记录按解析后的同一路径命中，写入因 hash 不符被拒并返回 `document_conflict`，文件一个字节都不写
