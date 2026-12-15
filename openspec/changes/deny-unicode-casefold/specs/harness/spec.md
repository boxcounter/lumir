## MODIFIED Requirements

### Requirement: vault 权限策略文件

每个 vault SHALL 可以在 `<vault>/.lumir/permissions.json` 声明权限策略。本 requirement 定义的字段只有 `deny`：字符串数组，每项是相对 vault 根、以 `/` 分隔的路径或 glob（`*` 匹配段内任意字符，`**` 跨段；以 `/` 结尾或不含通配且指向目录的条目覆盖整个子树）。文件不存在 SHALL 等同于 `deny` 为空。文件存在但 JSON 解析失败、顶层不是对象、含未知键、`deny` 不是字符串数组、或某条模式以 `/` 开头 / 含 `..` 段 / 为空串时，系统 SHALL fail-closed：该 vault MUST NOT 发起新的 harness 回合，面板 SHALL 给出写明文件路径与第一处错误的错误行；文件修正后的下一次发送 SHALL 恢复。系统 SHALL 在每次判定时读取文件的当前内容，人手修改或经「策略变更工具」写入后的下一次工具调用即生效。`deny` 的匹配 SHALL 作用于 canonicalize 之后的 vault 相对路径且大小写不敏感，符号链接按解析后的目标判定；「大小写不敏感」的口径 SHALL 与 APFS 的名字等价关系一致：模式与路径在比较前经同一个折叠函数（NFD 规范分解 + Unicode 完整 case folding，再收成 NFC），因此 `σ`/`ς`、`s`/`ſ`、`μ`/`µ`、`ß`/`ss`、`ﬁ`/`fi` 这类在 APFS 上指向同一个文件的写法互相命中（MUST NOT 用仅做简单小写映射的比较），而 APFS 不视同的字符（全角 `Ａ` 与 `A`、`ı` 与 `i`）MUST NOT 被并；所有判定点 SHALL 经同一个匹配函数，MUST NOT 各自实现匹配。四件 vault 写类工具（`vault_patch` / `vault_create` / `vault_move` / `vault_delete`）以该文件（含其所在目录 `.lumir`、指向它的符号链接）为目标或目的地时 SHALL 返回 `policy_file_protected`，提示改用「策略变更工具」；读取不受限。

#### Scenario: 缺省无 deny

- **WHEN** vault 内不存在 `.lumir/permissions.json`，模型调用 `vault_read` 读取任一 vault 内文件
- **THEN** 读取按既有口径执行，不因策略文件缺失产生错误或告警

#### Scenario: 非法策略 fail-closed

- **WHEN** `.lumir/permissions.json` 含未知键 `deyn`，用户发送一条消息
- **THEN** 该回合不发起，面板错误行写明 `.lumir/permissions.json` 与「未知字段 deyn」；改正文件后再次发送，回合正常发起

#### Scenario: 写工具不能改策略文件

- **WHEN** 模型调用 `vault_patch` 修改 `.lumir/permissions.json`
- **THEN** 调用返回 `policy_file_protected`，文件不变；`vault_read` 读取该文件照常返回内容

#### Scenario: Unicode 大小写等价名同样被拒

- **WHEN** `deny` 含 `σ/`，磁盘上的真名是 `ς/x.md`（`σ` 与 `ς` 在 APFS 上是同一个名字），模型对 `ς/x.md` 调用 `vault_read`、`vault_list`、`vault_search`，并对位于 `.agents/skills/su/ς/notes.md`（deny 含 `.agents/skills/su/σ/`）的资源调用 `skill_load`
- **THEN** `vault_read` 与 `skill_load` 返回 `fs_not_found` / `skill_file_missing`，`vault_list` 与 `vault_search` 不出现该路径或其正文；`s`/`ſ`、`μ`/`µ`、`ß`/`ss`、`ﬁ`/`fi` 及模式与真名互换的写法同样如此

#### Scenario: ASCII 与中文路径的 deny 行为不变

- **WHEN** `deny` 含 `secret/` 与 `私密/`，模型读取 `SECRET/x.md`、`私密/x.md`、`public/x.md`、`公开/x.md`
- **THEN** 前两者返回 `fs_not_found`，后两者正常返回正文
