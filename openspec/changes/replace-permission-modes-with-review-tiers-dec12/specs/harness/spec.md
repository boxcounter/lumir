## REMOVED Requirements

### Requirement: 权限机制

整条移除，由本 change 新增的「权限判定流程」承接（ADR 0011，2026-12-12 accepted）：三档 `read_only` / `vault_write` / `full_access`、五层判定总序、危险黑名单「任何档都问」与只读白名单作为放行依据一并退役；vault 内写重定向保留在「cli_run 命令分类与 vault 写重定向」；Web 工具的判定保留在「Web 访问策略与 origin 例外」。

### Requirement: 会话内批准缓存

整条移除（ADR 0011 Decision 第 5 节退役项）：沙箱内的命令免审直接执行，越界动作交审查模型，缓存失去用途；人对越界动作的批准只对那一次调用有效。

### Requirement: 权限模式切换

整条移除，由本 change 新增的「审批档位」承接：档位改存各 vault 的权限策略文件，全局 `[harness].permission_mode` 删除且不迁移。

### Requirement: 权限规则的持久化与治理

整条移除，由本 change 新增的「必审命令规则」承接：全局 `[harness].permissions` 与「以后都允许」入口退役，命令规则改存各 vault 的权限策略文件，经 `permissions_update` 由人确认后写入；存量规则不迁移。

## ADDED Requirements

### Requirement: 权限判定流程

每次工具调用 SHALL 按以下顺序判定，命中即短路：（1）`cli_run` 命中当前 vault 命令规则 `forbid` 时 SHALL 拒绝并回送命中的规则原文，MUST NOT 进入批准闸；（2）路径策略（「deny 路径对 agent 不可见」「cli_run 沙箱」）；（3）`cli_run` 分类为写且写目标在 vault 内时按「cli_run 命令分类与 vault 写重定向」重定向；（4）`permissions_update`、`cron_task_create`、`cron_task_remove` SHALL 在任何档位进入人的批准闸；（5）读类工具、`vault_patch` / `vault_create` / `vault_move`、不带 `escalate` 且不命中必审规则的 `cli_run` SHALL 直接执行（`cli_run` 在沙箱内执行），包括 shell 包装器形态；（6）越界动作——命中必审规则或带 `escalate` 的 `cli_run`、`vault_delete`——SHALL 按当前 vault 的档位处理：`review` 交审查模型，`ask` 进入人的批准闸，`full` 直接执行。带 `ask_user: true` 的越界调用 SHALL 在任何档位直接进入人的批准闸。人对越界动作的批准 SHALL 只对那一次调用有效，MUST NOT 被缓存或沉淀为规则。`web_search` / `web_fetch` 不在本流程内，按「Web 访问策略与 origin 例外」判定。

#### Scenario: 包装器形态的只读查询免审

- **WHEN** 档位为 `review`，模型连续调用 10 次 `cli_run("bash", ["-lc", "<数据仓库 CLI> query '...' | jq ."])`（不命中必审规则）
- **THEN** 10 次调用都在沙箱内直接执行，没有一次进入批准闸，也没有一次调用审查模型

#### Scenario: 越界动作按档位分路

- **WHEN** 分别在 `review`、`ask`、`full` 三档下，模型调用 `cli_run("git", ["push", "origin", "main"])`
- **THEN** `review` 档交审查模型判定；`ask` 档进入人的批准闸；`full` 档直接执行

#### Scenario: 策略变更在完全放开档仍问人

- **WHEN** 档位为 `full`，模型调用 `permissions_update`
- **THEN** 调用进入人的批准闸，MUST NOT 自动执行

### Requirement: 审批档位

每个 vault SHALL 有一个审批档位，存于权限策略文件的 `tier` 字段，取值 `review`（缺省）/ `ask` / `full`。档位 SHALL 只决定越界动作由谁决定，与沙箱级别（`sandbox`，本 change 起取值 `strict` 缺省 / `permissive` / `off`）相互独立，两者任意组合都合法；档位 MUST NOT 改变读写边界、deny 路径、策略文件只读与必问人的工具。输入区控制行 SHALL 提供一个控件同时读写两者：chip 显示档位短名「审查 / 问我 / 放开」（en：Review / Ask / Full），沙箱不是 `strict` 时追加级别标记；浮层 SHALL 分「审批」「沙箱」两组，每项显示全名与一行释义。用户在控件上的切换 SHALL 由系统直接写入当前 vault 的策略文件（文件不存在时新建），对下一次判定生效。切换到 `full` 档或沙箱 `off` 前系统 SHALL 弹出写明后果的确认，默认焦点在「取消」。`permissions_update` SHALL 支持 `set_tier` 与 `set_sandbox`，批准卡写明切换前后的值；`set_sandbox` 只接受 `strict` / `permissive`，MUST NOT 接受 `off`。

#### Scenario: 档位按 vault 记住

- **WHEN** 在 vault A 把档位切到 `ask`，切换到 vault B（B 的策略文件没有 `tier`），再切回 A
- **THEN** B 的档位控件显示「审查」；回到 A 后显示「问我」，A 的策略文件 `tier` 为 `ask`

#### Scenario: 切到完全放开须确认

- **WHEN** 用户在档位浮层选择「完全放开」
- **THEN** 出现确认框，焦点在「取消」；按 Enter 后档位不变，策略文件不变

#### Scenario: 档位与沙箱级别独立组合

- **WHEN** 用户把档位设为「审查代批」、沙箱设为「宽松」，模型调用 `cli_run("cp", ["out.csv", "/Users/me/Downloads/"])`，随后调用 `cli_run("git", ["push"])`
- **THEN** 第一条直接执行成功（宽松级别不限写）；第二条交审查模型判定；chip 显示「审查 · 宽松」

### Requirement: 严格沙箱级别与提权

沙箱级别为 `strict` 时，`cli_run` 的沙箱规则 SHALL 以默认拒绝为底：读取全盘（扣除「cli_run 沙箱」的拒绝项）；写入只限当前 vault、`access` 为 `write` 的授权路径与临时目录；`.lumir/` 与 `.git/` 只读；网络不受限。`permissive` 沿用「cli_run 沙箱」的规则，`off` 按「沙箱级别与关闭出口」不进沙箱。`grants` 的 `access` SHALL 接受 `write`。`cli_run` SHALL 接受可选入参 `escalate`（只在 `strict` 级别生效，其他级别忽略并在结果里注明）（`write_paths` 绝对路径数组与必填 `justification`）；带 `escalate` 的调用属越界动作，批准后本次命令的规则 SHALL 额外放行这些路径的写入，且只对这一次调用有效；提权 MUST NOT 放宽读取，MUST NOT 涉及 deny 路径与任何 `.lumir/` 目录。沙箱拒绝写入时，`cli_run` 的结果 SHALL 附一行提示写明被拒路径与「可带 escalate 重新发起」。

#### Scenario: 授权外写入被拒并提示提权

- **WHEN** 档位为 `review`、沙箱为 `strict`，模型调用 `cli_run("cp", ["out.csv", "/Users/me/Downloads/"])`，`/Users/me/Downloads` 不在写授权内
- **THEN** 命令因权限错误失败，结果附「写入 /Users/me/Downloads/out.csv 被沙箱拒绝；如确有必要，带 escalate 重新发起」

#### Scenario: 提权不解除 deny

- **WHEN** 模型带 `escalate.write_paths` 为当前 vault 的 `finance/` 发起 `cli_run`，审查模型放行
- **THEN** 本次命令对 `finance/` 仍不可读；`.lumir/` 仍不可写

### Requirement: 必审命令规则

权限策略文件 SHALL 支持 `commands` 字段：数组，每项含命令前缀模式 `pattern`（语法同现行命令前缀规则）与 `decision`（`forbid` / `review` / `allow`）。系统 SHALL 内置一份默认必审清单，覆盖本地破坏性命令、常见远端写命令与发布命令。匹配 SHALL 先查 vault 规则再查默认清单；vault 规则内 `forbid` > `review` > `allow`；`allow` 只能免掉默认清单中的条目，MUST NOT 免掉必问人的工具与带 `escalate` 的调用。shell 包装器（`sh` / `bash` / `zsh` / `dash` 的 `-c` 族）的脚本 SHALL 按 `;`、`&&`、`||`、`|` 与换行切段逐段匹配，任一段命中即按该段结论；脚本含命令替换、`eval`、here-doc 或函数定义等无法可靠切段的结构时，整条 SHALL 按 `review` 处理。`permissions_update` SHALL 支持 `add_command` / `remove_command`。

#### Scenario: 包装器里的推送被识别

- **WHEN** 档位为 `ask`，模型调用 `cli_run("bash", ["-lc", "git add -A && git push"])`
- **THEN** 调用进入人的批准闸（第二段命中默认清单的 `git push`）

#### Scenario: vault 规则免掉默认条目

- **WHEN** 当前 vault 的 `commands` 含 `{"pattern": "git push *", "decision": "allow"}`，档位为 `review`，模型调用 `cli_run("git", ["push"])`
- **THEN** 命令在沙箱内直接执行，不调用审查模型

### Requirement: 审查模型

档位为 `review` 时，越界动作 SHALL 交给审查模型判定。审查模型的 provider 与模型 SHALL 由全局 `[harness].review` 指定，缺省取会话的 provider 与模型，以低推理档、无工具、独立超时调用。审查输入 SHALL 只包含本会话的用户消息、待审动作（工具名、完整参数、`purpose` / `justification`、cwd、vault 名称、命中的规则）与环境说明（沙箱读写边界摘要、当前 vault 的 `review_guidance`），MUST NOT 包含主 agent 的文字、思考与任何工具输出。审查输出 SHALL 为放行或拒绝加理由。放行时动作照常执行，工具卡显示「已由审查模型放行」与理由首句。拒绝时理由 SHALL 回送主 agent，并写明不得换一种方式达成同一结果、可以换更安全的做法或带 `ask_user` 重新发起。同一回合内连续 3 次被拒、或最近 50 次审查中 10 次被拒时，系统 SHALL 中断该回合并在面板说明原因。审查超时或出错时，交互会话 SHALL 转为人的批准闸，无人值守运行 SHALL 按拒绝回送模型且运行继续。每次审查 SHALL 在会话留存的批准记录里写入决定、理由、耗时与所用模型。

#### Scenario: 审查输入不含助手文字与工具输出

- **WHEN** 回合内助手先输出一段文字、执行一次 `vault_read`，随后发起一条命中必审规则的 `cli_run`
- **THEN** 发给审查模型的请求含用户消息与这条 `cli_run` 的完整参数，不含助手文字，也不含 `vault_read` 的结果

#### Scenario: 拒绝后连续被拒熔断

- **WHEN** 同一回合内审查模型连续拒绝 3 次
- **THEN** 该回合中断，面板说明「审查连续拒绝 3 次，已停止」

#### Scenario: 无人值守时审查不可用按拒绝

- **WHEN** cron 定时运行中发起一条越界动作，审查模型超时
- **THEN** 该调用按拒绝回送模型，运行继续，不产生 `approval_required` 中止
