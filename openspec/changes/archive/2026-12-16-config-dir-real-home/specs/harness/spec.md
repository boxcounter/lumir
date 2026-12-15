# harness 增量规格（change config-dir-real-home）

## ADDED Requirements

### Requirement: 系统账户家目录下的配置目录同样受保护

受保护的配置目录集合（`sandbox_config_dirs()`）SHALL 还包含经系统账户数据库取得的家目录下的 `.config/lumir`（Unix 含 macOS 用 `getpwuid_r(getuid())`），使进程环境变量 `HOME` 被改写时用户真实的配置目录仍受保护。该目录规范化后与 `config::config_dir()` 的解析结果、`HOME` 推导的 `$HOME/.config/lumir` 相同的只算一个；账户库查询失败、家目录为空或非绝对路径时 SHALL 跳过，MUST NOT 因此让沙箱装配失败或 deny 整个家目录。沙箱与 vault 工具 SHALL 继续共用这一个集合。测试 MUST 经可注入的账户家目录 seam 验证，MUST NOT 读写真实 `~/.config/lumir`。

#### Scenario: HOME 被改写时账户家目录下的配置目录仍被拒

- **WHEN** 进程 `HOME` 指向某临时目录，账户数据库里的家目录下存在 `.config/lumir/config.json`，沙箱级别为 `strict`（或 `permissive`），模型调用 `cli_run("cat", ["<账户家目录>/.config/lumir/config.json"])` 或 `cli_run("ls", ["<账户家目录>/.config/lumir"])`
- **THEN** 命令因权限错误失败，输出不含配置正文

#### Scenario: 三个来源指向同一目录时只算一个

- **WHEN** 账户家目录推导、`HOME` 推导与 `config_dir()` 解析出同一目录（含经符号链接的写法）
- **THEN** `sandbox_config_dirs()` 只含该目录一次

#### Scenario: 账户库取不到家目录时跳过

- **WHEN** 账户数据库查询失败，或家目录为空或非绝对路径
- **THEN** 账户家目录来源被跳过，其余来源照常受保护，沙箱装配不失败
