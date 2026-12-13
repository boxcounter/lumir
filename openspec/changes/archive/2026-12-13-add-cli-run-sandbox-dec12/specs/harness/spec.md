## ADDED Requirements

### Requirement: cli_run 沙箱

沙箱级别（见「沙箱级别与关闭出口」）不是 `off` 时，每次 `cli_run` SHALL 在 macOS Seatbelt 沙箱内执行：系统 SHALL 按当前 vault 的权限策略生成规则，经 `/usr/bin/sandbox-exec` 启动命令，限制 SHALL 覆盖命令派生的整棵进程树。规则 SHALL 拒绝读取：当前 vault 的 `deny` 路径；其他已登记 vault 的根目录（被 `grants` 授权者除外）；被授权 vault 自己策略文件里的 `deny` 路径。规则 SHALL 拒绝写入当前 vault 的 `.lumir/` 目录与**其他每个已登记 vault 的整个根目录**（含只读授权者：「互不可见」= 不可读也不可写，write 授权在第 3 环；否则一个 vault 的命令能把另一个 vault 的沙箱关掉、把它的 deny 删掉、往里植入文件；当前 vault 嵌在某个已登记 vault 里时，对后者只拒写其 `.lumir/`）；SHALL 拒绝读取与写入 Lumir 的配置目录（注册表、其他 vault 的会话留存与 provider 密钥都在里面），并对它同样做祖先目录保护；SHALL 拒绝以祖先目录为源的 `clonefile`（它只检查源目录本身，克隆 vault 根或其父目录会把整棵子树带到规则覆盖不到的新路径下）。规则 SHALL 拒绝改名或删除每条 deny 路径、每个其他已登记 vault 的根、每个被授权 vault 的 deny 路径的各级祖先目录（一直到 `/`），使 deny 内容与 vault 之间的隔离不能经移动祖先目录（含 vault 的父目录与更高层目录）换到按旧路径生成的规则覆盖不到的位置下，同一次命令里也不行。规则 SHALL 拦截借助沙箱外程序代为执行的通道（至少包括向其他应用发送 Apple Events、经 LaunchServices 打开应用、提交 launchd 任务）。沙箱外已在运行、经 unix socket 或 TCP 接受命令的服务，以及宽松级别下写入以后会在沙箱外运行的位置，不在本 requirement 的拦截范围内，是已知限制（Alex 2026-12-13 裁决）。路径 SHALL 以参数形式传入规则，MUST NOT 拼接进规则文本。`cli_run` 的工作目录、环境变量处理、登录 shell PATH 注入、进程组与整体超时保持既有口径。沙箱无法建立时（`sandbox-exec` 不存在、规则生成失败、非 macOS 平台），`cli_run` SHALL 返回 `cli_sandbox_unavailable` 且 MUST NOT 执行命令，错误文案 SHALL 提示可由人把沙箱级别设为 `off`；任何批准、规则或档位都 MUST NOT 让命令在级别不是 `off` 时无沙箱执行。网络访问与上述拒绝项以外的读写不在本 requirement 限制之内。

#### Scenario: deny 文件经命令也读不到

- **WHEN** 当前 vault 的 `deny` 含 `finance/`，模型调用 `cli_run("cat", ["finance/q3.md"])`，以及 `cli_run("bash", ["-lc", "cat FINANCE/Q3.md"])`
- **THEN** 两次命令都因权限错误失败，输出不含 `q3.md` 的任何正文

#### Scenario: 其他 vault 默认不可见

- **WHEN** 已登记 vault A 与 B，当前打开 A 且 A 的策略文件没有授权 B，模型调用 `cli_run("ls", ["<B 的绝对根>"])`
- **THEN** 命令因权限错误失败

#### Scenario: 移动祖先目录不能带走 deny 内容

- **WHEN** 当前 vault 的 `deny` 含 `a/finance/`，模型调用 `cli_run("mv", ["a", "b"])`
- **THEN** 命令因权限错误失败，`a/finance/` 仍在原处且对 `cli_run` 不可读

#### Scenario: 移动 vault 的父目录也不能绕过

- **WHEN** 当前 vault 位于 `/tmp/outer/vaultA`，其 `deny` 含 `finance/`，模型调用 `cli_run("sh", ["-c", "mv /tmp/outer /tmp/outer2 && cat /tmp/outer2/vaultA/finance/q3.md"])`
- **THEN** `mv` 因权限错误失败，`cat` 不执行，`finance/q3.md` 仍在原处；其他已登记 vault 的父目录同样不能改名

#### Scenario: 其他 vault 的策略目录与 Lumir 配置目录经命令也动不了

- **WHEN** 已登记 vault A 与 B，当前打开 A，模型调用 `cli_run` 往 B 里写任意文件（含 `.lumir/permissions.json` 与 `AGENTS.md`），或读 / 改 / 删 Lumir 配置目录里的会话留存、`vault-registry/` 项、`config.json`
- **THEN** 命令因权限错误失败，B 里的文件、策略文件与注册表项不变，会话留存内容不出现在输出里

#### Scenario: 克隆祖先目录不能带走 deny 内容

- **WHEN** 当前 vault 的 `deny` 含 `finance/`，模型经 `clonefile(2)` 克隆 vault 根（或其他已登记 vault 的父目录）再读副本里的文件
- **THEN** 克隆因权限错误失败；不在祖先链上的普通目录 / 文件的 `cp -c` 与普通 `cp` 不受影响

#### Scenario: 策略目录经命令也写不了

- **WHEN** 模型调用 `cli_run("bash", ["-lc", "echo {} > .lumir/permissions.json"])`
- **THEN** 命令因权限错误失败，策略文件不变

#### Scenario: 委托其他应用执行被拦

- **WHEN** 当前 vault 的 `deny` 含 `finance/`，模型调用 `cli_run("osascript", ["-e", "tell application \"Terminal\" to do script \"cat <vault>/finance/q3.md > /tmp/x\""])`
- **THEN** 命令失败，`/tmp/x` 不产生 `q3.md` 的内容

#### Scenario: 沙箱不可用时不执行

- **WHEN** 沙箱规则生成失败（或运行平台不是 macOS），模型调用 `cli_run("ls", [])`
- **THEN** 调用返回 `cli_sandbox_unavailable`，命令未被执行；即使权限模式为 `full_access` 或有 allow 规则命中，也不例外

### Requirement: 沙箱级别与关闭出口

vault 权限策略文件 SHALL 支持 `sandbox` 字段，取值 `permissive`（缺省）或 `off`；非法值按「vault 权限策略文件」的 fail-closed 口径处理。`permissive` 时 `cli_run` 按「cli_run 沙箱」执行。`off` 时 `cli_run` SHALL 不经沙箱执行；vault 工具与提示词装配对 `deny` 的拦截、vault 写工具对策略文件的保护 SHALL 保持不变。`off` SHALL 只能由人设置，`permissions_update` MUST NOT 接受将其设为 `off` 的入参。级别为 `off` 期间，harness 面板 SHALL 常驻提示「沙箱已关闭：命令能读到 deny 路径，隐私不保证」，每张 `cli_run` 工具卡 SHALL 标「无沙箱」；级别改回后提示 SHALL 消失。

#### Scenario: 关闭后命令不再受沙箱约束、vault 工具仍拦

- **WHEN** 策略文件 `sandbox` 为 `off`、`deny` 含 `finance/`，模型先调用 `cli_run("cat", ["finance/q3.md"])`，再调用 `vault_read("finance/q3.md")`
- **THEN** `cli_run` 输出文件内容且工具卡标「无沙箱」，面板常驻隐私不保证的提示；`vault_read` 仍返回 `fs_not_found`

#### Scenario: agent 不能关闭沙箱

- **WHEN** 模型调用 `permissions_update` 试图把 `sandbox` 设为 `off`
- **THEN** 调用被拒绝，不出批准卡，策略文件不变


### Requirement: 跨 vault 只读授权

vault 权限策略文件 SHALL 支持 `grants` 字段：数组，每项含绝对路径 `path`（MUST NOT 含 `..`）与 `access`（本 requirement 只接受 `read`）。被授权的路径对当前 vault 的 `cli_run` SHALL 可读。授权指向或位于一个已登记 vault 时，该 vault 自己策略文件里的 `deny` SHALL 仍然生效；该 vault 的策略文件非法时，被授权的 vault SHALL 整体不可读，面板 SHALL 给出警告，当前 vault 的回合不受阻断。`grants` 非法时按「vault 权限策略文件」的 fail-closed 口径处理。vault 工具（`vault_*`）的作用范围 SHALL 仍只限当前 vault。

#### Scenario: 授权后可读、对方的 deny 仍拦

- **WHEN** 当前 vault A 的 `grants` 含 vault B 的绝对根（`read`），B 的 `deny` 含 `people/`，模型先后调用 `cli_run("cat", ["<B>/notes/a.md"])` 与 `cli_run("cat", ["<B>/people/x.md"])`
- **THEN** 第一条输出 `a.md` 的内容；第二条因权限错误失败

### Requirement: 策略变更工具的授权操作

`permissions_update` SHALL 支持 `add_grant` / `remove_grant`（数组，每项含 `path` 与 `access`，口径同「跨 vault 只读授权」），与 `add_deny` / `remove_deny` 共同满足「至少一项非空」。批准卡 SHALL 为每条授权写明绝对路径与 `access`；指向已登记 vault 时 SHALL 写明 vault 名称与其仍然生效的 deny 条数；指向的目录包含一个或多个已登记 vault 时 SHALL 附提示，写明这些 vault 都将对 agent 可读。其余判定、批准卡次级动作与写入口径同「策略变更工具」。

#### Scenario: 经对话授权只读访问代码仓库 vault

- **WHEN** 用户说「始终允许你以只读权限访问项目的代码仓库」，模型调用 `permissions_update`，`add_grant` 为 `[{"path": "<代码仓库 vault 的绝对根>", "access": "read"}]`
- **THEN** 批准卡写明该路径、`read`、该 vault 的名称及其仍然生效的 deny 条数；用户采纳后策略文件的 `grants` 含该条目，下一次 `cli_run` 读取该 vault 内非 deny 文件成功
