# harness 增量规格（change protect-lumir-config-read）

> 起草注记（非规格正文）：本 delta 只新增一条 requirement，不改任何既有 requirement 的正文（不用 MODIFIED，避免整块替换丢段）。
> 「cli_run 沙箱」requirement 里「拒绝读取与写入 Lumir 的配置目录」一句保持不变，本条是它的读侧补充与 vault 工具侧的延伸。

## ADDED Requirements

### Requirement: Lumir 配置目录对命令与 vault 工具不可读

Lumir 配置目录（`config::config_dir()` 的解析结果：设置了 `XDG_CONFIG_HOME` 时为 `$XDG_CONFIG_HOME/lumir`，否则为 `$HOME/.config/lumir`；其中 `config.json` 含全部 provider 的 `api_key`）SHALL 对 harness 的工具不可读；默认位置 `$HOME/.config/lumir` 在 `XDG_CONFIG_HOME` 指向别处时仍是用户真实的配置目录，SHALL 同样受保护（两者规范化后相同只算一个；`HOME` 不可解析时跳过默认位置；MUST NOT 因此 deny 整个 `$HOME/.config`）。沙箱级别为 `strict` 或 `permissive` 时，`cli_run` SHALL 拒绝读取该目录及其全部子项，覆盖 `cat` / `ls` / 符号链接 / `..` 绕行 / 大小写变体 / 嵌套 shell 与只读白名单内的全部命令（白名单命令不经批准执行，所以拒绝 MUST 来自沙箱规则，MUST NOT 依赖批准流程）；该目录 SHALL 与其祖先目录一起受不可改名 / 删除 / 克隆保护（复用「cli_run 沙箱」的 `deny_read` 机制）。配置目录的取值 SHALL 取自 `sandbox_config_dirs()` 这一个集合（`config::config_dir()` 的解析结果加默认的 `$HOME/.config/lumir`），沙箱与 vault 工具 MUST NOT 各算一份；非绝对路径的候选 SHALL 被过滤并留一条诊断，MUST NOT 让整个 vault 因此不可读。

`vault_read` / `vault_search` / `vault_list` 以及写类 vault 工具的既有目标闸 SHALL 同样不读到它：配置目录落在 vault 内时（vault 开在 `$HOME` 上，或 `XDG_CONFIG_HOME` 指进 vault，含隐藏目录与经符号链接的访问），命中 SHALL 返回与目标不存在相同的 `fs_not_found`，列表与搜索结果 SHALL NOT 出现其条目或内容。vault 内预先存在的、与**当前** `config.json` 同 (dev, ino) 的硬链接 SHALL 同样返回 `fs_not_found`（只针对含密钥的 `config.json`）；`config.json` 经原子替换（写临时文件再 rename）后，旧硬链接指向旧 inode、保留旧内容，不在本保护范围内。当前 vault 恰在配置目录内时 SHALL NOT 拦截（否则整个 vault 不可读）。

读取配置的唯一通道 SHALL 是 `settings_read`（密钥只回末 4 位），lumir skill 的运行环境节 SHALL 写明这一点与「被拒时如实告知、不换路径重试」。沙箱级别为 `off` 时命令无沙箱执行，`cli_run` 侧**不提供**本保护，规格与 skill 如实写明；`off` 的行为不因本条而改变。vault 工具侧的拦截不看沙箱级别，`off` 下同样生效。

#### Scenario: strict 与 permissive 下 cat 配置文件被拒

- **WHEN** 沙箱级别为 `strict`（或 `permissive`），模型调用 `cli_run("cat", ["<配置目录>/config.json"])`，或 `cli_run("head", ["-c", "20", "<配置目录>/config.json"])`
- **THEN** 两次命令都因权限错误失败（stderr 为 `Operation not permitted`），输出不含 `config.json` 的任何正文，且全程没有批准卡

#### Scenario: 绕行形态同样被拒

- **WHEN** 模型经 `ls` 列配置目录，或经 vault 内指向配置文件的符号链接、`../` 相对路径、绝对路径里的 `..` 绕行、大小写变体路径读取其中的文件
- **THEN** 每一种都因权限错误失败，配置内容不出现在输出里

#### Scenario: XDG_CONFIG_HOME 指定的配置目录被保护

- **WHEN** `XDG_CONFIG_HOME` 指向某目录，模型调用 `cli_run("cat", ["$XDG_CONFIG_HOME/lumir/config.json"])`
- **THEN** 命令因权限错误失败

#### Scenario: XDG 指向别处时默认配置目录同样被保护

- **WHEN** `XDG_CONFIG_HOME` 指向某隔离目录，模型调用 `cli_run("cat", ["$HOME/.config/lumir/config.json"])`，或在 vault 开在 `$HOME` 上时调用 `vault_read` 读 `.config/lumir/config.json`
- **THEN** 命令因权限错误失败、`vault_read` 返回 `fs_not_found`；`$HOME/.config` 下其他工具的配置照常可读

#### Scenario: vault 工具读不到落在 vault 内的配置目录

- **WHEN** 配置目录位于当前 vault 内（含 `.config/lumir` 这样的隐藏目录），模型调用 `vault_read` 读其中的 `config.json`、经 vault 内符号链接读它、`vault_list` 列该目录或递归列 vault、`vault_search` 搜其中的字符串
- **THEN** 读取与列目录返回 `fs_not_found`，递归列表与搜索结果不含该目录的任何条目或内容，vault 内其他文件照常可读

#### Scenario: off 档不提供该保护

- **WHEN** 沙箱级别为 `off`，模型调用 `cli_run("cat", ["<配置目录>/config.json"])`
- **THEN** 命令照常执行（无沙箱）；规格与 lumir skill 如实写明这一点，`off` 的行为不改变；同一 vault 下 `vault_read` 读配置目录内文件仍返回 `fs_not_found`
