## REMOVED Requirements

### Requirement: 权限机制

整条移除，由本 change 新增的「权限判定流程」承接（ADR 0011，2026-12-12 accepted）：三档 `read_only` / `vault_write` / `full_access`、五层判定总序、危险黑名单「任何档都问」与只读白名单作为放行依据一并退役；vault 内写重定向保留在「cli_run 命令分类与 vault 写重定向」；Web 工具的判定保留在「Web 访问策略与 origin 例外」。

### Requirement: 会话内批准缓存

整条移除（ADR 0011 Decision 第 5 节退役项）：沙箱内的命令免审直接执行，越界动作交审查模型，缓存失去用途；人对越界动作的批准只对那一次调用有效。

### Requirement: 权限模式切换

整条移除，由本 change 新增的「审批档位」承接：档位改存各 vault 的权限策略文件，全局 `[harness].permission_mode` 删除且不迁移。

### Requirement: 权限规则的持久化与治理

整条移除，由本 change 新增的「必审命令规则」承接：全局 `[harness].permissions` 与「以后都允许」入口退役，命令规则改存各 vault 的权限策略文件，经 `permissions_update` 由人确认后写入；存量规则不迁移。

### Requirement: 批准闸呈现与决策后收敛

整条移除，由本 change 新增的「批准闸呈现与决策后收敛（审批档位口径）」整条承接（正文逐字保留、已按新语义改写）：原 requirement 的 scenario 名与新正文相互矛盾——「可持久化的卡显示两枚次级动作」（正文是 MUST NOT 显示）、「危险黑名单进闸时的判定依据」「模式默认分层进闸时的判定依据」（引用已退役的三档与黑名单层）、「full_access 下 Web Ask 依据独立于权限模式」——而 MODIFIED 不能改 scenario 名，故改用 REMOVED + ADDED；承接条里这四条改为与正文一致的新名，并删去与「越界卡没有次级动作」重复的「危险卡不显示次级动作」。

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

权限策略文件 SHALL 支持 `commands` 字段：数组，每项含命令前缀模式 `pattern`（语法同现行命令前缀规则）与 `decision`（`forbid` / `review` / `allow`）。系统 SHALL 内置一份默认必审清单，覆盖本地破坏性命令、常见远端写命令与发布命令。匹配 SHALL 先查 vault 规则再查默认清单；vault 规则内 `forbid` > `review` > `allow`；`allow` 只能免掉默认清单中的条目，MUST NOT 免掉必问人的工具与带 `escalate` 的调用。shell 包装器（`sh` / `bash` / `zsh` / `dash` 的 `-c` 族）的脚本 SHALL 按 `;`、`&&`、`||`、`|` 与换行切段逐段匹配，任一段命中即按该段结论；脚本含命令替换、`eval`、here-doc 或函数定义等无法可靠切段的结构时，整条 SHALL 按 `review` 处理。`permissions_update` SHALL 支持 `add_command` / `remove_command`。 匹配前 SHALL 先剥掉不改变被执行命令的执行前缀——行首 `NAME=value` 赋值与 `env`、`nohup`、`timeout <时长>`、`nice`、`time`、`command`、`exec`、`stdbuf`、`caffeinate`、`arch`、`sudo`（`sudo` 剥完后仍按其自身条目必审）——被包装命令与原命令都参与匹配，形态看不懂的前缀按无法切段处理；内联代码解释器（`python -c`、`node -e`、`perl -e`、`ruby -e`、`osascript -e`、`deno eval` 等）的代码在参数里、不可静态切段，整条按 `review`。`curl` 的组合短旗标（`-sX DELETE`、`-XPOST`）与 `git branch --delete --force` 同样识别。 `xargs`（任何形态）、从 stdin 读代码的解释器、段首为 shell 保留字 / 修饰词的段、`git` 的全局 `-c` / `--config-env` 与 `GIT_CONFIG_*` 环境注入同样按 `review`。**已知限制**：必审清单是名单，无法穷举；「先写脚本再运行」（`./push.sh`、`make deploy`、`python3 x.py`）这类间接执行形态不会被识别，调用在沙箱内直接执行、不送审也不问人，远端写操作在这类形态下没有拦截；沙箱的读写边界照常生效。

#### Scenario: 包装器里的推送被识别

- **WHEN** 档位为 `ask`，模型调用 `cli_run("bash", ["-lc", "git add -A && git push"])`
- **THEN** 调用进入人的批准闸（第二段命中默认清单的 `git push`）

#### Scenario: 执行前缀不能绕过必审清单

- **WHEN** 档位为 `ask`，模型分别调用 `cli_run("env", ["FOO=1", "git", "push"])`、`cli_run("timeout", ["30", "git", "push"])`、`cli_run("bash", ["-lc", "GIT_TRACE=0 git push"])`、`cli_run("python3", ["-c", "…"])`
- **THEN** 四次调用都进入人的批准闸（前者按被包装命令命中 `git push`，最后一条因内联代码不可切段按 `review`）

#### Scenario: 管道与 xargs 不能绕过必审清单

- **WHEN** 档位为 `ask`，模型调用 `cli_run("bash", ["-lc", "printf push | xargs git"])`、`cli_run("git", ["-c", "alias.p=push", "p"])` 或 `cli_run("bash", ["-lc", "echo … | python3"])`
- **THEN** 三次调用都进入人的批准闸（按无法切段整条 `review`）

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

### Requirement: 批准闸呈现与决策后收敛（审批档位口径）

批准闸的 diff 预览中，以 `+` / `-` 起首的增删行底色 MUST 覆盖该行文本的完整宽度，与卡片可视宽度
无关：行文本超出可视宽度（容器出现横向滚动）时，底色 MUST 随文本延伸至整行末尾，MUST NOT 在可视
宽度处截断。该不变量对任意行内容长度与任意面板宽度恒成立（渲染缺陷合同先行，条款引用输入分布而非
具体案例）。

批准项被采纳或拒绝后，卡片 MUST 收敛为一行终态记录：工具名 + 决策结果（已采纳 / 已拒绝）+ 决策的
相对时间戳。diff / argv 预览 MUST 默认折叠，可经单一入口展开回看；待决语义副句（写类「批准后才会
落盘」）、判定依据行与决策按钮 MUST 随决策退场，MUST NOT 以置灰形态残留在终态记录里
（置灰按钮会被误读为「待处理 / 等待中」）。拒绝时若附了原因，原因文本 MUST 在终态记录中直接可见
（无需展开详情）。`cli_run` 批准卡 SHALL 在命令上方显眼位置展示模型自述的 `purpose` 用途句，命令
原文完整可见、MUST NOT 被用途句替代或截断；purpose 是阅读辅助而非安全判据，权限判定 MUST NOT
参考 purpose。

批准卡 SHALL 在待决问句下方展示一行**判定依据**，说明这次调用**为什么进闸**（人话一行，随卡片
出现）。判定依据 SHALL 由后端判定管线产出并随批准请求事件与 `harness_state` 快照两条通道同源到达
前端，前端 MUST NOT 自行推导层级；依据 SHALL 覆盖所有会产批准卡的判定分支，并按 `DecisionReason` 的新集合
如实区分：`tier_ask`（当前档位为「逐个问我」，越界动作需人确认）、`review_unavailable`（审查模型超时
或出错，转人工）、`user_requested`（模型带 `ask_user: true` 重发）、`policy_change`（vault 权限策略
变更）与 `cron_change`（定时任务的创建 / 删除），以及 **Web access 策略**（独立依据
`DecisionReason::WebAccessPolicy`，`approval=ask`，明确实际 `harness.web_access.approval=ask`）。
Web access 依据 MUST NOT 复用档位或审查依据，也 MUST NOT 显示已退役的档名档义；`allow_all` 自动放行
不产依据，`web_access.origin_deny` 命中沿用 `DenyRule` 且不产批准卡。旧的 `dangerous_wrapper` /
`dangerous_command` / `mode_default` 依据已随旧三档退役，MUST NOT 再产出。判定依据 MISSING（旧后端 /
旧快照载荷）时该行 SHALL NOT 渲染，MUST NOT 以猜测或默认文案填充。该行 SHALL 随界面语言重取文案，
MUST NOT 残留旧语言串。

批准卡 SHALL 只有采纳与拒绝两个决策动作。会话级「采纳且本会话不再问」与持久化的「以后都允许」
两个次级动作 SHALL 退役：后端 MUST NOT 随批准请求下发此类字段，前端 MUST NOT 按判定依据或其它
字段自行渲染它们，收到旧版载荷里的这些字段时 MUST NOT 渲染。人对越界动作的批准 SHALL 只对那一次
调用有效，MUST NOT 被缓存或沉淀为规则（见「权限判定流程」）。

审查模型参与判定的卡片 SHALL 呈现审查结论：放行时工具卡 SHALL 显示一行「已由审查模型放行：<理由首句>」；
拒绝时 SHALL 显示「审查未通过：<理由全文>」，并保证理由可回看。该行不改变卡片既有排版口径，
也不产生新的决策动作。

`harness.web_access.approval` 缺省为 `allow_all`，Web 工具 SHALL NOT 默认产生批准卡；只有显式
`approval=ask` 时，Web 批准卡的预览载荷才 SHALL 与批准请求事件 / `harness_state` 快照同源：
Search 显示完整 query、实际 provider id、query 发往 DeepSeek 的外发与计费说明；Fetch 显示完整 URL、
规范化 origin、实际 provider id，以及「Lumir 先做本地 HEAD / Range GET 预检、再把 URL 发给
DeepSeek 抓取」的双路外发与计费说明。provider 尚未解析成功时预览中的 provider / provider id 为 null，
不伪造 `"deepseek"` 为配置 id。Web 卡不生成专用持久 allow / 免问动作；origin deny 只在「网页访问设置」的
`web_access.origin_deny` 中管理。批准或拒绝后，待决字段、说明与动作 SHALL 按本条统一终态折叠，只保留工具名 +
决策结果 + 相对时间；完整 query / URL 与决策摘要 SHALL 可在展开详情中回看，不以待决按钮或置灰
动作残留。默认 Allow 的工具行 / 结果 SHALL 与决策后同形：紧凑行 + 默认关闭的「查看详情」；
输入、provider、费用与 untrusted 审计 SHALL 保留在该详情中，MUST NOT 以「常驻显示」为默认态。

#### Scenario: diff 行高亮覆盖整行文本

- **WHEN** 面板呈现含超出可视宽度的增删行的 diff 预览（任意行长度 × 任意面板宽度）
- **THEN** 每个增删行元素的宽度 ≥ 该行文本的完整宽度，底色铺满整行、横向滚动区外无未高亮文本

#### Scenario: 采纳后收敛为终态记录

- **WHEN** Alex 对带 diff 预览的批准项点击采纳
- **THEN** 卡片收敛为一行记录（工具名 + 已采纳 + 相对时间戳）；diff 默认折叠、展开后可回看；待决标题、判定依据行与决策按钮退场，界面不再出现置灰的采纳 / 拒绝钮

#### Scenario: 拒绝附原因可见

- **WHEN** Alex 填写拒绝原因并点击拒绝
- **THEN** 终态记录直接显示原因文本（不依赖展开详情）；diff 默认折叠、可展开回看

#### Scenario: 用途句在命令上方呈现

- **WHEN** 一个带 `purpose` 的 `cli_run` 写命令进入批准闸
- **THEN** 批准卡命令上方显眼位置显示 purpose 用途句，命令原文完整可见；purpose 不参与判定（判定结果与同命令不带 purpose 时一致）

#### Scenario: 无法切段的包装器脚本进闸时的判定依据

- **WHEN** `ask` 档下模型调用 shell 包装器命令（脚本不可解包，整条按必审规则处理）
- **THEN** 批准卡的判定依据行说明这是命中必审规则的越界动作、当前档位为「逐个问我」因而需人确认；
  MUST NOT 引用已退役的三档模式名或「危险黑名单」层

#### Scenario: 命中必审规则进闸时的判定依据（逐个问我档）

- **WHEN** `ask` 档下模型调用 `cli_run` 执行 `git push origin main`（命中默认必审清单）进入批准闸
- **THEN** 判定依据行带出当时档位「逐个问我」与该档释义（越界动作都先问你），使档位与「为何进闸」
  在卡上自洽可读；MUST NOT 显示已退役的 `read_only` / `vault_write` / `full_access` 档名或档义

#### Scenario: 完全放开档下 Web Ask 依据独立于审批档位

- **WHEN** 档位为 `full` 且 `harness.web_access.approval=ask`，模型调用 Web 工具
- **THEN** 判定依据为 `WebAccessPolicy`（`approval=ask`），明确网页访问策略是 Ask，不出现 `tier_ask`
  或档位释义；approval=allow_all 时不产卡，origin deny 时不产卡

#### Scenario: 判定依据随决策退场

- **WHEN** Alex 对带判定依据行的批准项点击采纳或拒绝
- **THEN** 终态记录里不出现判定依据行（与待决副句、决策按钮、次级动作按钮一同退场），界面零残留

#### Scenario: 越界卡没有次级动作（任意档，含旧版载荷）

- **WHEN** 任意档下 `cli_run` 的越界动作（如 `review` 档下命中必审规则的 `tvly search`）进入批准闸
- **THEN** 卡上 MUST NOT 出现「采纳且本会话不再问」与「以后都允许」两枚次级动作（ADR 0011 退役项）；
  旧版后端载荷里带这两枚字段时前端同样 MUST NOT 渲染；只保留采纳 / 拒绝

#### Scenario: 可选 Ask 的 Fetch 预览与终态折叠

- **WHEN** `harness.web_access.approval=ask`，`web_fetch("https://example.com/a?q=1")` 进入批准闸且
  provider 已解析成功，随后用户采纳或拒绝
- **THEN** 卡片显示完整 URL、origin `https://example.com`、实际 provider id，以及 Lumir 预检 +
  DeepSeek 抓取的双路外发与计费说明；不出现 Web 专用持久 allow / 免问动作。决策后预览与按钮退场，
  卡片折叠为工具名 + 决策结果 + 相对时间，展开详情仍可回看完整 URL 与决策摘要

#### Scenario: 默认 Allow 不产生批准卡且审计仍在

- **WHEN** `harness.web_access.approval` 缺省为 `allow_all`，模型连续调用 Search / Fetch
- **THEN** 不产生逐次批准卡或 Web 专用持久 allow 动作，调用直接执行；工具行保留 query / URL，
  provider、费用与 `trust:"untrusted"` 保留在默认关闭的「查看详情」中

#### Scenario: 审查放行在工具卡留痕

- **WHEN** `review` 档下审查模型放行一条命中必审规则的 `cli_run`
- **THEN** 工具卡显示一行「已由审查模型放行：<理由首句>」，不出现采纳 / 拒绝按钮，调用照常执行

#### Scenario: 策略变更批准卡的依据与次级动作

- **WHEN** 模型调用 `permissions_update` 进入批准闸
- **THEN** 批准卡的判定依据行写明「修改权限策略在任何权限档位下都需要你确认」（`policy_change`，不是档位释义）；卡上只有「采纳」「拒绝」两枚按钮，没有任何次级动作；事件与快照两条通道的载荷都不带 `remember` / `persist_rule`

## MODIFIED Requirements

### Requirement: cli_run 沙箱

沙箱级别（见「沙箱级别与关闭出口」）不是 `off` 时，每次 `cli_run` SHALL 在 macOS Seatbelt 沙箱内执行：系统 SHALL 按当前 vault 的权限策略生成规则，经 `/usr/bin/sandbox-exec` 启动命令，限制 SHALL 覆盖命令派生的整棵进程树。规则 SHALL 拒绝读取：当前 vault 的 `deny` 路径；其他已登记 vault 的根目录（被 `grants` 授权者除外）；被授权 vault 自己策略文件里的 `deny` 路径。规则 SHALL 拒绝写入当前 vault 的 `.lumir/` 目录与**其他每个已登记 vault 的整个根目录**（含只读授权者：「互不可见」= 不可读也不可写；否则一个 vault 的命令能把另一个 vault 的沙箱关掉、把它的 deny 删掉、往里植入文件。例外：`grants` 以 `write` 授权的范围内（沙箱级别非 `off` 时），普通文件可写，但该 vault 的 `.lumir/` 与它自己的 deny 路径仍拒绝读写；当前 vault 嵌在某个已登记 vault 里时，对后者只拒写其 `.lumir/`）；SHALL 拒绝读取与写入 Lumir 的配置目录（注册表、其他 vault 的会话留存与 provider 密钥都在里面），并对它同样做祖先目录保护；SHALL 拒绝以祖先目录为源的 `clonefile`（它只检查源目录本身，克隆 vault 根或其父目录会把整棵子树带到规则覆盖不到的新路径下）。规则 SHALL 拒绝改名或删除每条 deny 路径、每个其他已登记 vault 的根、每个被授权 vault 的 deny 路径的各级祖先目录（一直到 `/`），使 deny 内容与 vault 之间的隔离不能经移动祖先目录（含 vault 的父目录与更高层目录）换到按旧路径生成的规则覆盖不到的位置下，同一次命令里也不行。规则 SHALL 拦截借助沙箱外程序代为执行的通道（至少包括向其他应用发送 Apple Events、经 LaunchServices 打开应用、提交 launchd 任务）。沙箱外已在运行、经 unix socket 或 TCP 接受命令的服务，以及宽松级别下写入以后会在沙箱外运行的位置，不在本 requirement 的拦截范围内，是已知限制（Alex 2026-12-13 裁决）。路径 SHALL 以参数形式传入规则，MUST NOT 拼接进规则文本。`cli_run` 的工作目录、环境变量处理、登录 shell PATH 注入、进程组与整体超时保持既有口径。沙箱无法建立时（`sandbox-exec` 不存在、规则生成失败、非 macOS 平台），`cli_run` SHALL 返回 `cli_sandbox_unavailable` 且 MUST NOT 执行命令，错误文案 SHALL 提示可由人把沙箱级别设为 `off`；任何批准、规则或档位都 MUST NOT 让命令在级别不是 `off` 时无沙箱执行。网络访问与上述拒绝项以外的读写不在本 requirement 限制之内。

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
- **THEN** 调用返回 `cli_sandbox_unavailable`，命令未被执行；即使审批档位为 `full` 或有 vault 命令规则 `allow` 命中，也不例外

### Requirement: cli_run 用途说明（purpose 字段）

`cli_run` 工具的参数 schema SHALL 包含必填字符串字段 `purpose`：模型发起调用时 SHALL 用一句人话说明该命令的用途（Claude Code 的 Bash description 同款——描述是调用的一部分）。purpose 缺失或 trim 后为空白串时，调用 MUST NOT 执行：系统 SHALL 在工具调用入口（判定管线之前）按统一错误信封结构化回送（人话 message 指明需补填用途说明），模型补填后重发。purpose 是模型自述的阅读辅助，MUST NOT 参与权限判定的任何一层（命令规则 `forbid` / 必审匹配、vault 写重定向、档位分路与审查模型的判定输入均只看 argv 本身；审查模型的输入里 purpose 只作为待审动作的附带说明）。批准卡 SHALL 在 CLI 命令上方显眼位置展示 purpose，命令原文完整可见、MUST NOT 被 purpose 替代或截断。

#### Scenario: purpose 随调用到达批准卡

- **WHEN** 模型发起带 `purpose: "安装依赖以跑测试"`、命中必审规则的 `cli_run` 命令（审批档位 `ask`）
- **THEN** 批准卡命令上方显眼位置显示该用途句；命令原文完整可见；权限判定结果与不带 purpose 的同一命令完全相同

#### Scenario: 空 purpose 拒绝补填

- **WHEN** 模型发起的 `cli_run` 调用缺 `purpose` 字段（或 purpose trim 后为空白串）
- **THEN** 调用不执行，回送指明需补填用途的错误信封；模型补填 purpose 重发后正常进入判定与执行

### Requirement: 策略变更工具

策略工具 `permissions_update` SHALL 是 agent 改写 vault 权限策略文件的唯一通道。入参 SHALL 含 `add_deny` / `remove_deny`（字符串数组，至少一项非空，模式按「vault 权限策略文件」校验）与必填的 `reason`（模型自述的变更理由，是阅读辅助不是判据）；`remove_deny` 含现行列表里没有的条目时 SHALL 报错，MUST NOT 静默忽略。任何审批档位与沙箱级别下，该工具 SHALL 进入人的批准闸，vault 命令规则与审查模型 MUST NOT 放行它（它不交给审查模型）。授权、档位、沙箱级别与命令规则的变更入参见「策略变更工具的授权操作」「审批档位」「必审命令规则」。批准卡 SHALL 以「修改权限策略」为标题，逐条一行列出变更与其效果（新增 deny 写明当前匹配的文件数，匹配数为 0 时附「当前没有匹配的文件，请确认拼写」；移除 deny 写明移除后将对 agent 可见的文件数），并显示 `reason`；批准卡 MUST NOT 提供「本会话不再问」与「以后都允许」次级动作。采纳后系统 SHALL 以读—改—写加临时文件原子替换写入策略文件；写入前若文件内容已与生成批准卡时不同，SHALL 放弃写入并回送 `policy_changed_concurrently`。拒绝时文件 MUST NOT 改变，理由回送模型。

#### Scenario: 经对话新增 deny

- **WHEN** 用户说「以后不要读 finance 目录」，模型调用 `permissions_update`，`add_deny` 为 `["finance/"]`
- **THEN** 面板出现「修改权限策略」批准卡，写明「新增 deny：finance/」与当前匹配的文件数，且没有「本会话不再问」「以后都允许」；用户采纳后策略文件的 `deny` 含 `finance/`，下一次 `vault_read("finance/q3.md")` 返回 `fs_not_found`

#### Scenario: 完全访问档仍问人

- **WHEN** 审批档位为 `full`，且 vault 命令规则含 `{"pattern": "permissions_update", "decision": "allow"}`，模型调用 `permissions_update`
- **THEN** 调用仍进入人的批准闸，MUST NOT 自动放行

#### Scenario: 并发修改冲突

- **WHEN** 批准卡挂起期间用户手工编辑了策略文件，随后采纳该卡
- **THEN** 系统不写入，回送 `policy_changed_concurrently`；文件保持用户手工编辑后的内容

### Requirement: 沙箱级别与关闭出口

vault 权限策略文件 SHALL 支持 `sandbox` 字段，取值 `strict`（缺省）、`permissive` 或 `off`；非法值按「vault 权限策略文件」的 fail-closed 口径处理。`strict` 时 `cli_run` 按「严格沙箱级别与提权」执行，`permissive` 时按「cli_run 沙箱」执行。`off` 时 `cli_run` SHALL 不经沙箱执行；vault 工具与提示词装配对 `deny` 的拦截、vault 写工具对策略文件的保护 SHALL 保持不变。`off` SHALL 只能由人设置，`permissions_update` 的 `set_sandbox` 只接受 `strict` / `permissive`，MUST NOT 接受将其设为 `off` 的入参。级别为 `off` 期间，harness 面板 SHALL 常驻提示「沙箱已关闭：命令能读到 deny 路径，隐私不保证」，每张 `cli_run` 工具卡 SHALL 标「无沙箱」；级别改回后提示 SHALL 消失。

#### Scenario: 关闭后命令不再受沙箱约束、vault 工具仍拦

- **WHEN** 策略文件 `sandbox` 为 `off`、`deny` 含 `finance/`，模型先调用 `cli_run("cat", ["finance/q3.md"])`，再调用 `vault_read("finance/q3.md")`
- **THEN** `cli_run` 输出文件内容且工具卡标「无沙箱」，面板常驻隐私不保证的提示；`vault_read` 仍返回 `fs_not_found`

#### Scenario: agent 不能关闭沙箱

- **WHEN** 模型调用 `permissions_update` 试图把 `sandbox` 设为 `off`
- **THEN** 调用被拒绝，不出批准卡，策略文件不变

### Requirement: 跨 vault 只读授权

vault 权限策略文件 SHALL 支持 `grants` 字段：数组，每项含绝对路径 `path`（MUST NOT 含 `..`）与 `access`（`read` 或 `write`；`write` 授权让被授权范围内的普通文件可写，严格级别下另见「严格沙箱级别与提权」；requirement 名沿用第 2 环的「只读授权」，以免改名牵动引用它的其他 requirement）。被授权的路径对当前 vault 的 `cli_run` SHALL 可读。授权指向或位于一个已登记 vault 时，该 vault 自己策略文件里的 `deny` SHALL 仍然生效；该 vault 的策略文件非法时，被授权的 vault SHALL 整体不可读，面板 SHALL 给出警告，当前 vault 的回合不受阻断。`grants` 非法时按「vault 权限策略文件」的 fail-closed 口径处理。vault 工具（`vault_*`）的作用范围 SHALL 仍只限当前 vault。

#### Scenario: 授权后可读、对方的 deny 仍拦

- **WHEN** 当前 vault A 的 `grants` 含 vault B 的绝对根（`read`），B 的 `deny` 含 `people/`，模型先后调用 `cli_run("cat", ["<B>/notes/a.md"])` 与 `cli_run("cat", ["<B>/people/x.md"])`
- **THEN** 第一条输出 `a.md` 的内容；第二条因权限错误失败


### Requirement: 配置节 [harness]

`config.json` SHALL 支持 `[harness]` 节：`provider`（当前使用项的 provider id 字符串；键可省，
缺省 / 空串 / 悬空时按本条的回退规则解析，空串额外给一条 warning）、`providers` 表（**以 provider id 为键的对象映射**，每个值
是 provider 条目：`preset`（`kimi` / `deepseek` / `anthropic` / `generic` / `mock`；缺键按 `generic` 处理
并给一条 warning，旧三档由迁移补齐，见「provider 配置迁移」条）、`api_key`、`model`、可选
`base_url`、`models` 模型清单（元素 schema 见本文件「模型清单声明」条）、可选 `wire_api`——
闭集合 `responses` / `chat_completions` / `anthropic_messages`，缺省随预设；可选 `prompt_cache`（闭集合 `auto` / `off`）与可选 `max_tokens`（正整数），这两键只被 `anthropic_messages` 方言消费，口径见「Anthropic Messages 方言」条；`mock` 预设为 `fixture` 路径）、
`review` 表（审查模型：`provider` / `model` 两键都可省，缺省取会话的 provider 与生效模型；解析、
回落与告警口径同 `session_naming`，悬空 `provider` SHALL 回落当前使用项并给一条人话 warning）、
`loop_max`、`warn_ctx_pct`、
`auto_compact`（默认 `true`）、`session_naming` 表（会话自动命名，三键都可省：`enabled`——
默认 `true`，关闭后不发起任何命名调用、不写标题记录；`provider`——可选 provider id，缺省
`null` = 命名调用发往当前使用的 provider，非空但不在 `providers` 表内（或对应条目被装载期忽略）时 SHALL 回落当前使用项
并给一条人话 warning；`model`——可选模型 id，缺省 `null` = 选定 provider 的生效模型，非空须在
选定 provider 的 `models` 清单内声明，未声明 SHALL 回落 `null` 并给一条人话 warning；mock
provider 无模型清单，`model` 只能为 `null`）、`attachment_naming` 表（与会话命名同形，另有
`vision` 资格闸，见 change `add-semantic-image-naming`）、`subagents` 表、`web_access` 表
（`enabled` 缺省 `true`，显式 `false` 才不注册 Web 工具；`approval` 缺省 `allow_all`，可选 `ask`；
`origin_deny` 为规范的 `web_fetch(origin)` 数组，缺省空；关闭不删除 provider、origin deny 或历史）。命名调用的 provider / 模型 / wire 方言 / `api_key` /
`base_url` SHALL 同出一个 provider 条目。

`web_access.enabled` 缺省为 `true`，因此两件 Web 工具默认注册；显式 false 时不注册且不解析 Web
provider。`web_access.approval` 缺省为 `allow_all`，因此默认直接执行；`ask` 才进入批准闸。
设置快照 / patch / revision SHALL 覆盖两键，恢复默认 = 删键；provider 增删 / 切换 MUST NOT 重置它们。
origin deny SHALL 存在 `web_access.origin_deny`（裁决点 1：Web 访问是全局设置），MUST NOT 复制进各 vault 的权限策略文件。

只有 `web_access` 表 / 键缺失才使用上述批准默认值。整表错形状、`enabled` 非布尔、`approval`
非字符串或未知枚举 SHALL 进入局部 Invalid 状态：安全读数为 `enabled=false, approval=ask`，并产生
稳定 `web_access_config_invalid`。Invalid SHALL NOT 注册工具，直接调用也返回该错误且不解析 provider、
零网络请求。该校验 MUST NOT 触发整文件回落，provider、其它配置与 `web_access.origin_deny` 原样保留；
设置修复写不得顺手清空 origin deny。

`providers` 表 SHALL 是动态映射：provider id 由用户定义（`mock` 为验收专用保留 id），任何满足
`^[a-z0-9][a-z0-9_-]{0,31}$` 的 id 都可出现；条目数量 MUST NOT 被限制为固定值。每个条目的行为
SHALL 由 `preset` 决定，MUST NOT 由 id 字面量推断（id 叫 `kimi` 不构成任何协议保证）。同一预设
SHALL 可被多个条目复用（例如工作 / 个人两把 Key 各建一条）。

provider 当前使用项的解析 SHALL 按以下顺序：① `provider` 是合法 id、在映射内且该条目未被装载期忽略 → 用它（即使
其 `configured` 为 `false`，MUST NOT 自动替换用户显式选择；显式 `"mock"` 同样生效）；②
`provider` 缺省 → 按预设顺序 `kimi` → `deepseek` → `anthropic` → `generic`（同组内按 id 字典序）取第一个
`configured` 为 `true` 的**非 `mock`** 条目；③ 没有 `configured` 条目 → 按同一顺序取第一个
合法**非 `mock`** 条目；④ 映射为空（或只剩 `mock`）→ 无当前使用项；⑤ `provider` 非空但不在
映射内 → 按 ②/③ 回退并给一条人话 warning，点名原值与落点。`mock` 是验收专用保留档，MUST NOT
被缺省回退自动选中——否则一份只剩 mock 的配置会让应用在用户不知情时进入 fixture 驱动模式。
`configured` SHALL 由后端派生（不落盘）：`mock` 预设为 `fixture` 非空；`generic` 预设为模型
清单非空且 Base URL 非空；`kimi` / `deepseek` / `anthropic` 预设为 `api_key` 去空白后非空且模型清单非空。
`provider` 写成非字符串时 SHALL 整文件回落（ADR 0002 §5 既有模板）。

单个 provider 条目的校验 SHALL 逐条进行：条目不是对象、`preset` 非法、字段类型不符时 SHALL
只丢弃该条目并给一条点名 id 的 warning，MUST NOT 拖垮整份配置或其它条目（与
`vault.ignore` 地图的逐项口径同族）。条目里设置面不认识的子键
SHALL 在运行期忽略；经设置面板保存时 SHALL 原样保留（见 `settings` 的「设置写通道」条）。
未知字段 MUST NOT 被静默删除。`preset` 决定官方 Base URL、是否发送 `store:false`、超限特征串
与缺省 wire 方言，逐预设口径见本文件「provider 条目与预设」条。

校验 SHALL 沿用既有模板：缺字段回落默认不告警；预设的闭集合取值非法按条目丢弃 + 人话 warning；
类型不符整文件回落（ADR 0002 §5）。运行期写回 SHALL 经泛化的 `config_set_value(section, key,
value)`，`ui` 表既有行为不变；设置面板的 provider / 当前使用项 / 模型 / 命名目标 / 自动化写回
SHALL 走 `settings_apply`（见 `settings` capability 的「设置写通道」条），MUST NOT 复用本命令。
命名目标的两个覆盖键仍是本节的 `session_naming` / `attachment_naming` 表，设置面板只是它们的
编辑面：面板写入的 provider 必须是本节的合法条目、model 必须在目标清单内，解析与回落规则
MUST NOT 因编辑面而改变；开关关闭时这两个键 MUST NOT 被自动删除（关闭表达「不调用」，不表达
「忘掉目标」）。

旧权限键 SHALL 退役且不迁移：`config.json` 里出现 `[harness].permission_mode` 或 `[harness].permissions` 时，
装载期 SHALL 各给一条人话 warning（例如「`harness.permission_mode` 已退役，档位改在各 vault 的权限策略里设置」），
取值 SHALL 被忽略，MUST NOT 报错、MUST NOT 迁移进 vault 的策略文件。

`[harness].review` 表 SHALL 独立于 `session_naming`：`provider` / `model` 两键都可省，缺省取会话的 provider
与生效模型；`provider` 悬空（不在 `providers` 表内或对应条目被装载期忽略）时 SHALL 回落当前使用项并给一条
人话 warning，`model` 不在选定 provider 的 `models` 清单内时 SHALL 回落该 provider 的生效模型并给一条人话
warning。审查调用的独立 client、无工具、低推理档与独立超时口径见「审查模型」条。

#### Scenario: 非法 provider 回落

- **WHEN** 配置里 `provider` 为 `providers` 表外的值（如 `"openai"`，而表里只有 `kimi` 与
  `deepseek`）
- **THEN** 启动不失败；按预设顺序回退到第一个 `configured` 的条目（没有则第一个合法条目），
  并产生一条人话 warning，点名原值与实际落点

#### Scenario: 非法 permission_mode 回落

- **WHEN** 配置里出现已退役的 `permission_mode`（任意值，含闭集合外的值与类型不符）
- **THEN** 启动不失败；产生一条人话 warning 说明该键已退役、值被忽略，MUST NOT 迁移进 vault 权限策略文件；
  不因该键整文件回落

#### Scenario: 非法 wire_api 回落

- **WHEN** 某 provider 的 `wire_api` 为闭集合外的值，或是该预设不支持的档位（`deepseek` 配
  `chat_completions`、`kimi` 配 `anthropic_messages`、`anthropic` 配 `responses`）
- **THEN** 启动不失败，该 provider 的方言回落该预设的缺省值并产生一条人话 warning

#### Scenario: 非法 prompt_cache 与 max_tokens 回落

- **WHEN** 某 provider 的 `prompt_cache` 为闭集合外的值，或 `max_tokens` 不是 `1..=128000` 内的整数
- **THEN** 启动不失败，该键回落缺省值并产生一条点名的人话 warning；该条目其它字段与其它 provider 不受影响

#### Scenario: session_naming.model 未声明回落

- **WHEN** `session_naming.model` 非空、但不在选定 provider 的 `models` 清单内（或 mock
  provider 下非空）
- **THEN** 启动不失败，命名调用回落该 provider 的生效模型并产生一条人话 warning；
  `session_naming.model` 类型不符时整文件回落

#### Scenario: session_naming.provider 指向其他 provider

- **WHEN** `session_naming = { "provider": "deepseek-personal", "model": "deepseek-flash" }`，
  而当前使用项为 `kimi-work`，且 `deepseek-personal` 条目已配置 `api_key` / `base_url` 并
  声明了该模型
- **THEN** 命名调用按 `deepseek-personal` 条目的 `api_key` / `base_url` / wire 方言发出，模型取
  该条目的 `deepseek-flash`；会话本身的请求仍走 `kimi-work`，两类调用的 provider 不混用

#### Scenario: 非法 session_naming.provider 回落

- **WHEN** `session_naming.provider` 为 `providers` 表外的值（如 `"openai"`，表里没有该 id；或指向一个被装载期忽略的条目），
  或该表把 provider 写成非字符串值
- **THEN** 悬空取值时启动不失败，命名调用回落当前使用项并产生一条人话 warning；类型不符时整
  文件回落（ADR 0002 §5 既有模板），回落后的 `session_naming.provider` 缺省（`null` = 当前
  使用项）

#### Scenario: session_naming.enabled 缺省与类型不符

- **WHEN** 配置未写 `session_naming`（或未写其中的 `enabled`），或把 `enabled` 写成非布尔值
- **THEN** 未写时按默认 `true` 生效、不告警；类型不符时整文件回落（ADR 0002 §5 既有模板），
  回落后的 `enabled` 为 `true`

#### Scenario: 旧命名键静默忽略

- **WHEN** 配置里只写了旧键 `auto_title` / `title_provider` / `providers.<id>.title_model`
  （未写 `session_naming`）
- **THEN** 旧键按未知键口径静默忽略（无 warning、无兼容读取），自动命名按 `session_naming`
  缺省值运行（开、provider 跟随当前使用项、模型取生效模型）

#### Scenario: 切换写回持久化

- **WHEN** 在档位与沙箱控件里把档位从「审查」切到「逐个问我」
- **THEN** 下一次判定按 `ask` 执行；当前 vault 的权限策略文件 `tier` 被写回为 `ask`，重启后保持；全局
  `config.json` MUST NOT 出现档位键

#### Scenario: 当前使用项缺省时的默认回退

- **WHEN** `provider` 键缺省，`providers` 表里有 `kimi`（未配置 Key）、`deepseek`（Key 与模型
  齐全）与 `local-lab`（generic，配置齐全）
- **THEN** 当前使用项为 `deepseek`（第一个 `configured` 的条目）；不会因为 `deepseek` 的 id
  字典序在后而选 `kimi`；没有 warning

#### Scenario: mock 不被缺省回退自动选中

- **WHEN** `provider` 键缺省，`providers` 表里只有 `mock`（fixture 齐全）与一个未配置的
  `kimi`
- **THEN** 当前使用项为未配置的 `kimi`（无可用普通 provider 时取第一个合法非 mock 条目），
  MUST NOT 静默切到 `mock`；只有显式 `provider: "mock"` 才走 fixture 驱动

#### Scenario: 非法 provider 条目只丢自己

- **WHEN** `providers` 表里有三个条目：`kimi`（合法）、`broken`（`preset` 为 `"openai-x"`）、
  `local-lab`（合法），且 `last_vault` 已配置
- **THEN** 启动不失败；`kimi` 与 `local-lab` 照常生效；`broken` 被忽略并产生一条点名
  `harness.providers.broken` 的人话 warning；`last_vault` 不丢；文件里 `broken` 条目原样保留

#### Scenario: 悬空命名目标回落到当前使用项

- **WHEN** `attachment_naming.provider = "deleted-one"`，而 `providers` 表里已没有该 id
- **THEN** 启动不失败，图片命名的目标回落当前使用项并给一条人话 warning；自动化设置页显示
  「已回落到当前 provider」；不会因此阻断开机或发送

#### Scenario: 网页访问默认启用且配置键受 revision 保护

- **WHEN** `harness.web_access.enabled` 与 `.approval` 缺省，随后用户关闭 Web、改为 Ask、切 provider
  并恢复默认
- **THEN** 缺省为 `enabled=true, approval=allow_all`，两件工具默认注册并直接执行；关闭后不注册，
  Ask 时进批准闸；切 provider 不重置两键；恢复默认删除两键且不复制或清空 `web_access.origin_deny`
  中的 origin 例外

#### Scenario: 显式非法 Web 配置 fail closed 且不清 deny

- **WHEN** 文件已有合法 provider 与 `web_fetch(https://example.com)` deny，随后分别出现
  `web_access: "on"`、`enabled: "yes"`、`approval: true`、`approval: "always"`
- **THEN** 每种都产生 `web_access_config_invalid`，安全读数为 enabled=false / ask，不注册、零网络请求；
  不得变成 enabled=true / allow_all，provider、origin deny 与其它配置保持不变；用显式合法值修复后
  才按新配置恢复

#### Scenario: 旧权限键退役只告警

- **WHEN** `config.json` 里仍有 `harness.permission_mode` 与 `harness.permissions`
- **THEN** 启动不失败；两条键各产生一条人话 warning 并被忽略，值 MUST NOT 迁移进任何 vault 的策略文件；
  当前档位与命令规则按各 vault 的策略文件（缺省 `review` / `strict`）生效

#### Scenario: 审查模型目标悬空回落

- **WHEN** `harness.review.provider` 指向一个已不存在的 provider id，或 `harness.review.model` 不在选定
  provider 的 `models` 清单内
- **THEN** 启动不失败；审查调用分别回落当前使用项与该 provider 的生效模型，并各产生一条点名的人话
  warning；审查的判定行为不因回落改变

### Requirement: 浮层可访问性

harness 的**菜单型浮层**（模型 chip 的 provider 浮层、权限浮层、合并选择器浮层、标题栏 harness 段的会话浮层）SHALL 对辅助技术可达：浮层 MUST NOT 嵌在 `<button>` 元素内（WKWebView 将嵌套按钮当叶子、不暴露其内容）；浮层 SHALL 以 `role="menu"` 及菜单项角色（provider 项 `menuitemradio` + `aria-checked`）呈现，触发钮 SHALL 带 `aria-haspopup="menu"` 与随开合翻转的 `aria-expanded`。harness 面板的**全部可关闭层**（上列菜单型浮层，以及 Context hover 泡、effort 提示与面板本体）打开时，Escape SHALL 先收**最上层**那一层（「最上层」的判据与「什么算关闭意图」的准入见 `keymap-commands` 的「Escape 的顶层关闭语义与窗口隔离」条），无层打开时 Escape 才收面板；Escape 收层 MUST NOT 关闭窗口或退出应用。hover 泡与 effort 提示不持焦，不属于上文的 `role="menu"` 口径——本条不改变它们的既有呈现形态。effort 提示（effort 读数悬停时出现）打开时按 Escape SHALL 只收起该提示，焦点 MUST NOT 移动，面板与窗口保持。

浮层因用户动作重建自身内容时（点选审批档位或沙箱级别、切换 provider / model / effort 后按新值重绘列表），若重建前焦点在该浮层内，重建后焦点 SHALL 留在浮层内的**同一语义项**上——语义键 SHALL 为「段 + 该项 id」（provider 段取 provider id、model 段取当前 provider 的 model id、effort 段取 effort id），且 MUST 按**重建时的当前状态**取键，MUST NOT 取点击目标：写回失败回滚后的重建要落回回滚后的当前项，而不是失败的新项。焦点 MUST NOT 落到 `body` / `documentElement` 或浮层之外；该层没有可回落的对应项时 SHALL 把焦点交给触发钮。重建 MUST NOT 改变浮层的开合状态（开-闭跃迁与「自身重建不得改变可见态」的通用口径见 `docs/specs/overlay-visibility.md` 的 O6，本条补的是重建后的**焦点位置**与它关闭时的窗口隔离面）。

#### Scenario: 浮层项读屏可达

- **WHEN** 打开模型 chip 的 provider 浮层或会话名浮层
- **THEN** 浮层项在 WKWebView 的 AX 树中逐个暴露（可经辅助技术定位并激活）

#### Scenario: Escape 分层

- **WHEN** 任一浮层打开时按 Escape
- **THEN** 只收起浮层，面板保持打开；浮层全关时再按 Escape 才收起面板

#### Scenario: 选择档位后 Escape 只收浮层

- **WHEN** 打开档位与沙箱浮层、点选「完全放开」（浮层保持打开并按新档重建内容），随后按 Escape
- **THEN** 只收起浮层，焦点回到档位 chip，harness 面板与窗口仍在、Lumir 进程不退出；文档内容与 dirty 状态逐字节不变

#### Scenario: 重建后焦点仍在浮层内

- **WHEN** 打开合并选择器，分别选择另一个 provider、另一个 model、另一档 effort（浮层保持打开并重建列表）
- **THEN** 每种选择后焦点都停在刚选中的那一项上（同一段 + 同一 id），不是 `body`；随后的 ↑↓ / Enter / Escape 仍在该浮层内生效

#### Scenario: 写回失败回滚后焦点落在回滚项

- **WHEN** 选择另一个 provider（或 model / effort）而配置写回失败，浮层按回滚后的值重建内容
- **THEN** 焦点落在回滚后的当前项上（不是失败的新项、不是 `body`）；错误行可见，浮层保持打开

#### Scenario: effort 提示按 Escape 只收提示

- **WHEN** 悬停 effort 读数使提示打开，按 Escape
- **THEN** 只收起该提示，焦点与面板状态不变，窗口与应用保持

### Requirement: cli_run 命令分类与 vault 写重定向

系统 SHALL 在权限判定前对每次 `cli_run` 调用做命令分类：按命令名白名单与参数形态判定为**只读**（如 `ls` / `cat` / `rg` / `git` 的只读子命令族 / 静态度量后可证明不含写与执行命令的 `sed` / `jq` 等；白名单成员的具体清单与每成员的可接受形态以本条下方「只读分类的能力断言」为准）、**危险**（静态不可证明只读：rm / shutdown·reboot·halt·poweroff / mkfs 系 / dd / `git reset --hard` / `git clean` / shell 包装器类，以及白名单成员的可执行参数形态，见本条下方「只读分类的能力断言」）或**写**（其余一切，含未知命令——保守默认）。本分类 SHALL 只服务两件事：**vault 内写重定向**（只对「写」成立，见本条末段）与**必审命令规则**的匹配口径；它 MUST NOT 再作为放行依据——三类调用都在沙箱内执行（沙箱级别为 `off` 时按「沙箱级别与关闭出口」处理），是否进入批准闸由「权限判定流程」的第 1 层（`forbid`）与第 6 层（命中必审规则 / 越界动作）决定。shell 包装器命令（`sh` / `bash` / `zsh` / `dash` / `fish` / `csh` / `ksh` / `cmd` / `powershell` / `pwsh` / `osascript` / `eval` / `exec` 等）SHALL 默认归为危险——内容不可静态判定，既不按只读、也不按写处理（不触发 vault 内写重定向）；其脚本内命令的必审匹配按「必审命令规则」条的分段口径执行，MUST NOT 由本条另定一套（2026-10-23 Alex 裁决 D1 的「受限解包是唯一例外」口径保留为下述分类用途）。`sh` / `bash` / `zsh` / `dash` 的 `-c` / `-lc` / `-cl` 形态（恰好一个脚本参数、无其它参数）SHALL 做受限解包：脚本只由 `;` / `&&` / `||` / `|` 分隔的线性子命令组成、参数为字面量（单 / 双引号内不发散）、只允许 `2>/dev/null` / `>/dev/null` / `1>/dev/null` / `2>&1` 四种整 token 的无害重定向，且**每一个**子命令经本条既有分类判定为只读时，整条调用 SHALL 按只读处理；否则 MUST 维持危险。以下任一形态 MUST 解包失败并维持危险：脚本含变量 / 反引号 / `$( )` / `${ }` / `<` / `>`（白名单外）/ `&`（后台）/ `( )` / `{ }` / here-doc / 换行 / 反斜杠转义；子命令数超过 16、脚本超过 4096 字节；包装器嵌套超过 2 层；`bash script.sh`（脚本文件）形态、多重 flag 形态、裸包装器。解包失败时 MUST NOT 降为「写」——否则其不可静态解析的写目标会被 vault 内写重定向误判为可重定向目标；子命令分类 MUST 复用本条的分类判定，MUST NOT 引入第二套分类语义。解包形态下，下述 shell 元字符保守归写规则 MUST NOT 先行适用（由逐子命令判定取代）；非解包形态下该规则不变。任一参数含 shell 元字符（`|` `;` `&&` `||` `>` `>>` `<` 等）的调用 SHALL 保守归为写。三类调用均 MUST NOT 按命令名白名单自动放行。

**只读分类的能力断言**：一次 `cli_run` 调用被判为只读，SHALL 意味着按该调用的 argv 与其执行环境，这次调用不写文件、也不执行外部程序（不由该命令自行启动任何程序）。这是一条对任意 argv 成立的能力断言，MUST NOT 以「该命令的常见用法是只读」为放行依据；形态判定不明确时 SHALL 归为写，MUST NOT 归为只读。判据的输入 SHALL 是 argv 与执行环境中可由 argv 静态判定的部分；运行环境中既存的、由用户或外部进程写入的配置文件不在此列——`git` 的仓库配置面按本条下方 git 一段处理。白名单成员出现写文件形态时 SHALL 归为写：`base64` 的 `-o` / `--output`，`xxd` 的第二个位置参数（输出文件；`-r` 与普通 dump 形态相同），`file` 的 `-C` / `--compile`，`tree` 的 `-o` / `-R`，`less` 的 `-o` / `-O` / `--log-file`，`find` 的 `-fprint` / `-fprint0` / `-fprintf` / `-fls`，`sed` 脚本的 `w` / `W` 命令与 `s///w` 标志。白名单成员出现执行外部程序的形态时 SHALL 归为危险：`rg` 的 `--pre` / `--pre-glob` / `--hostname-bin` 与 `-z` / `--search-zip`（解压搜索调起外部解压程序；短旗标簇里的 `-z` 同等命中，`-ez` 这类粘连值形态除外），`sed` 脚本的 `e` 命令与 `s///e` 标志——这类形态 MUST NOT 被归为「写」而触发 vault 内写重定向；是否进闸由「权限判定流程」与必审命令规则决定。`sed` 的脚本源（`-e` / `--expression=` / 无 `-e`·`-f` 时的第一个非 flag 参数）SHALL 经静态扫描判定；`-f` / `--file` 形态（脚本体在分类时不可见）与无法完整解析的脚本 SHALL 归为写。`sed` 的就地写判定 SHALL 按短旗标簇展开（`-i` 与 `-ni` 一类捆绑形态同等命中）。

`git` 的只读子命令族 SHALL 包含 `status` / `diff` / `log` / `show` / `blame` / `rev-parse` / `ls-files` / `describe` / `shortlog` / `stash list` / `branch` 与 `tag` 的纯列表形态 / `remote -v`；这些子命令 SHALL 归为只读（2026-10-24 Alex 裁决的「git 只读子命令族保持只读、不拆档」口径不变；安全论证与残余风险见 design §2.4 / §8）。其余子命令（`add` / `commit` / `push` / `checkout` / …）SHALL 归为写。本分类不自行消除仓库配置驱动的执行面（`core.fsmonitor` / `diff.external` / textconv 等）：其免闸写入口由隐藏路径写入面的独立处置关闭（`vault_patch` / `vault_move` / `vault_delete` 对隐藏路径拒绝，见 `vault-patch-hidden-deny-oct24` change）；打开不可信仓库为 vault 时的残余风险如实登记，不由本条分类兜。`git` 的全局 flag SHALL 走白名单（`-P` / `--no-pager` / `--no-optional-locks` / `--no-replace-objects`）；表外全局 flag（含 `-c` / `--config-env` / `--exec-path` / `--git-dir` / `--work-tree` / `-C`）SHALL 归为写——argv 明示的配置注入与外部仓库指向不在「vault 自身仓库配置可信」的前提内。只读子命令出现 `--output` / `--output=<file>` 形态时 SHALL 归为写（`log` / `show` / `shortlog` 写文件；`diff` / `blame` 创建或截断目标文件，实测可把既有文件截为 0 字节）；写目标在 vault 内时仍按 vault 内写重定向条款处理。`git --version` 不受本节限制，仍为只读。

间接调用包装器（`sudo` / `xargs` / `find` 的 `-exec` / `-execdir` / `-ok` / `-okdir`，2026-10-10 Alex 裁决「堵」）SHALL 递归提取被包装命令、以其分类为本条调用的分类：`sudo rm` 视同 `rm`（危险），`sudo ls` 视同 `ls`（只读，不得误伤）。被包装命令取不出确定形态（裸 `sudo` / `xargs` 无命令 / `-exec` 子句不完整）SHALL 保守归为危险（不参与写目标判定、不触发重定向）——是否进闸由必审命令规则与档位决定。递归 MUST NOT 展开到包装器名单之外（不做通用 shell 语义解析），且 MUST 先于 shell 元字符保守规则判定（`sudo bash -c "a;b"` 按被包装命令判，不因外层参数带元字符落「写」而改变判定）。

分类为写、且写目标解析进 vault 内的 `cli_run` 调用，**任何权限档都 SHALL 直接拒绝**并回送结构化重定向提示：固定错误码（`cli_redirected_to_vault_tool`）+ 固定标记文本包裹的 JSON 载荷（`reason` / `targets` / `suggested_tool` 字段固定），指明应改用哪个 vault 工具（`vault_patch` / `vault_create` / `vault_move` / `vault_delete`）。`suggested_tool` SHALL 按写动词形态映射（`mv`/`cp`→`vault_move`、`rm`→`vault_delete`、`sed -i`/重定向→`vault_patch`、`touch`/新文件→`vault_create`、`mkdir`→`vault_create`）——`mkdir` 的落点是 `vault_create`：建目录不另立工具，`vault_create` SHALL 自动创建缺失的父目录（`mkdir -p` 语义）。写目标是否「在 vault 内」的判定 SHALL 与工作区根一致（`cli_run` 子进程的工作目录即当前 vault，见「cli_run 的工作目录（vault 工作区）」）：不含 `..` 的相对写目标一律视为 vault 内目标——**包括根目录下尚不存在的新文件**，MUST NOT 再以「目标或父目录是否存在」作为 vault 归属的佐证（`cli_run` 不再继承主进程 cwd，存在性不再携带归属信息）；绝对路径须词法规范化后落在 vault 根之下才重定向；含 `..` 的路径、以及沿路径上已存在祖先解析到 vault 根之外的符号链接 SHALL NOT 重定向（逃逸防护保持，落回正常写分类）。该判定 SHALL 在**任何**档位与任何沙箱级别下生效，`full` 档的 vault 内写同样被重定向。闸门 MUST NOT 自动把 cli_run 改写成 vault 工具调用——重定向只经回送文本由模型自行改道。

#### Scenario: vault 内写被重定向

- **WHEN** 任何档位下模型调用 `cli_run("mv", ["notes/a.md", "notes/b.md"])`
- **THEN** 调用被拒绝（不执行），tool result 含固定标记文本与 JSON 载荷（targets 含 `notes/a.md` / `notes/b.md`，suggested_tool 为 `vault_move`）

#### Scenario: mkdir 写被重定向到 vault_create

- **WHEN** 任何档位下模型调用 `cli_run("mkdir", ["notes/2026"])`（写目标 `notes/2026` 解析进 vault 内）
- **THEN** 调用被拒绝（不执行），tool result 的 `suggested_tool` 为 `vault_create`；下一轮模型经 `vault_create` 在该目录下落文件即连带建出父目录（`mkdir -p` 语义，不另立目录工具）

#### Scenario: 模型改道 vault 工具完成写

- **WHEN** 模型收到上述重定向结果后，下一轮改调 `vault_move(path: "notes/a.md", new_path: "notes/b.md")`
- **THEN** `vault_move` 按 vault 工具语义执行（直接放行），文件完成移动，工具循环继续

#### Scenario: vault 外写不被重定向

- **WHEN** 模型调用 `cli_run("npm", ["install"])`（写目标不在 vault 内）
- **THEN** 调用不被重定向：不命中必审规则且写目标不在 vault 内时在沙箱内直接执行，回送中 MUST NOT 出现重定向标记；档位只决定越界动作由谁决定

#### Scenario: 元字符参数保守归类

- **WHEN** 模型调用 `cli_run` 执行 `ls` 的 argv 但参数含 shell 元字符（如 `-la;` / `rm` / `-rf` / `/tmp/x`）
- **THEN** 调用 MUST NOT 因 `ls` 在只读名单而按只读处理——整调用按写分类，且写目标不可静态解析、MUST NOT 触发 vault 内写重定向；是否进入批准闸由必审命令规则与档位决定（该 argv 不命中默认清单时在沙箱内执行，三档一致）

#### Scenario: shell 包装器任何档都问

- **WHEN** 档位为 `full`，模型调用 `cli_run` 执行 `bash -c rm -rf /tmp/x`（脚本不可解包）
- **THEN** 调用 MUST NOT 被当作只读或写处理（不触发 vault 内写重定向）；按必审命令规则与档位分路：
  `ask` 档进批准闸、`review` 档交审查模型、`full` 档直接执行——MUST NOT 按只读自动放行，
  MUST NOT 走进 vault 写重定向层

#### Scenario: 间接调用包装器递归（sudo / xargs / find -exec）

- **WHEN** 模型调用 `cli_run` 执行 `sudo rm -rf /tmp/x`（或 `xargs rm` / `find . -exec rm {} \;` 形态）
- **THEN** 三种形态都按越界动作分路：`review` 档交审查模型、`ask` 档进入批准闸、`full` 档直接执行——`sudo` 与 `rm` 都在默认必审清单内，MUST NOT 因外层是 `sudo` / `xargs` 而被当成只读
- **AND** 调用 `sudo ls -la` 同样按越界动作分路：`sudo` 无条件在默认必审清单内（design §4），被包装命令另按各自规则匹配，两者取并
- **AND** 调用裸 `sudo`（取不出被包装命令）命中原样 argv 的 `sudo` 规则，同样按档位分路——保守归危险，宁多问勿漏拦

#### Scenario: 只读脚本解包放行

- **WHEN** 档位为 `review`、沙箱为 `strict` 时模型调用 `cli_run("bash", ["-lc", "ls -la 2>/dev/null; echo ---; ls docs | tail -5"])`
- **THEN** 调用在沙箱内直接执行、不进批准闸、不送审查——全部子命令（`ls` / `echo` / `ls` / `tail`）都不命中必审规则、脚本可以可靠切段（只读白名单只用于 vault 写重定向的写目标识别，不再是放行依据）

#### Scenario: 混合脚本仍按危险处理

- **WHEN** 模型调用 `cli_run` 执行 `bash -lc ls; rm -rf /tmp/x` 或 `bash -lc mkdir docs/new`
- **THEN** 整条维持危险分类：MUST NOT 降为「写」（因此不触发 vault 内写重定向），也 MUST NOT 解包放行；
  是否进闸由必审命令规则与档位决定（含 `rm` 的一段命中默认必审清单时按档位审批，`ask` 档进批准闸）

#### Scenario: 非白名单重定向与变量使解包失败

- **WHEN** 模型调用 `cli_run("bash", ["-lc", "ls > docs/a.md"])`、`cli_run("bash", ["-lc", "cat < /etc/passwd"])` 或 `cli_run("bash", ["-lc", "echo $HOME"])`
- **THEN** 整条按必审规则处理（`review` 档交审查模型、`ask` 档进入批准闸），MUST NOT 因含只读命令 `ls` / `cat` / `echo` 而放行

#### Scenario: 包装器形态不满足或嵌套过深时维持在危险

- **WHEN** 模型调用 `cli_run("bash", ["script.sh"])`、`cli_run("bash", ["-x", "-c", "ls"])` 或三层嵌套的 `bash -lc "bash -lc \"bash -c 'ls'\""`
- **THEN** 整条按必审规则处理（`review` 档交审查模型、`ask` 档进入批准闸），MUST NOT 解包放行

#### Scenario: 白名单成员的写形态归写

- **WHEN** 模型调用 `cli_run` 执行 `base64 -i a.txt -o /tmp/out.b64`、`xxd in.bin /tmp/out.hex`（普通 dump 形态）、`xxd -ps in.bin /tmp/out.hex`（原子簇选项 + 两个位置参数）、`xxd -r in.hex /tmp/out.bin`、`file -C -m magic`、`find . -name *.md -fprint /tmp/list.txt`
- **THEN** 每次调用都按写分类（MUST NOT 因命令名在只读名单而按只读处理）；写目标在 vault 内时按 vault 内写重定向拒绝，在 vault 外时由沙箱决定能否写入
- **AND** 同档下 `base64 -d a.txt`、`xxd a.bin`（只有一个位置参数，输出到 stdout）、`xxd -ps a.bin`（原子簇选项、单位置参数，输出到 stdout）、`xxd -c 16 a.bin`（取值旗标的值不计位置参数）、`find . -name *.md` 仍按只读分类（不含写形态）

#### Scenario: sed 脚本的写命令、脚本文件与解析失败

- **WHEN** 档位为 `review` 时模型调用 `cli_run("sed", ["-n", "w /tmp/out.txt", "a.md"])` 或 `cli_run("sed", ["-f", "script.sed", "a.md"])`
- **THEN** 调用按写分类（MUST NOT 按只读放行）——前者脚本含 `w` 命令（写目标在 vault 外时由沙箱约束），后者脚本体在分类时不可见
- **AND** 同档下 `cli_run("sed", ["s/a/b/", "a.md"])` 直接执行（脚本可完整解析且不含写 / 执行命令）
- **AND** 无法解析的脚本（如未闭合分隔符）同样按写分类，MUST NOT 按只读放行

#### Scenario: 白名单成员的可执行形态归危险

- **WHEN** 档位为 `full` 时模型调用 `cli_run("rg", ["--pre", "/tmp/pre.sh", "needle", "."])`、`cli_run("rg", ["--hostname-bin=/tmp/bin", "needle", "."])` 或 `cli_run("rg", ["-z", "needle", "a.md.gz"])`（或 `--search-zip`、簇形态 `-zH`）
- **THEN** 调用按危险分类，MUST NOT 按只读处理——这些形态会执行外部程序（对每个待搜文件执行前置命令 /
  为取主机名执行程序 / 调起外部解压程序）；执行边界由沙箱负责，是否进闸由必审命令规则与档位决定
- **AND** 同档下 `cli_run` 的 `rg needle .`、`rg --no-search-zip needle .`（否定形态，关闭解压、不执行程序）
  与 `rg -ez needle .`（`z` 是 `-e` 的粘连值）按只读分类
- **AND** `sed` 脚本含 `e` 或 `s///e` 时同样按危险分类（不按只读、不参与写目标判定）

#### Scenario: git 常用只读子命令保持只读

- **WHEN** 档位为 `review` 时模型调用 `cli_run("git", ["status"])`、`cli_run("git", ["diff"])`、`cli_run("git", ["log", "-1"])` 或 `cli_run("git", ["show", "HEAD"])`
- **THEN** 调用直接执行、不进入批准闸（2026-10-24 Alex 裁决：git 只读子命令族保持只读、不拆档）
- **AND** 同档下 `cli_run("git", ["rev-parse", "HEAD"])`、`cli_run("git", ["ls-files"])`、`cli_run("git", ["branch", "-a"])` 同样直接执行
- **AND** 只读子命令带 `--output` 时改判写：`git log --output=…` / `git diff --output …` 属写分类，写目标在 vault 内时按 vault 内写重定向处理、在 vault 外时由沙箱约束
- **AND** 写子命令仍按写分类（`git commit` 等写 vault 内目标的仍受重定向与沙箱约束；`git push` 命中默认必审清单，按档位审批）

#### Scenario: git 全局 flag 归写

- **WHEN** 模型调用 `cli_run("git", ["--git-dir", "/tmp/other/.git", "diff"])` 或 `cli_run("git", ["-C", "/tmp/other", "status"])` 或 `cli_run("git", ["-c", "diff.external=/tmp/x", "diff"])` 或 `cli_run("git", ["-cdiff.external=/tmp/x", "diff"])`
- **THEN** 调用按写分类（不按只读放行；写目标不可静态解析时不重定向）——全局 flag 不在白名单内（`-c` / `--config-env` / `--exec-path` / `--git-dir` / `--work-tree` / `-C` 可注入或指向 vault 之外的仓库配置）
- **AND** `cli_run("git", ["--no-pager", "rev-parse", "HEAD"])` 与 `cli_run("git", ["--no-pager", "status"])` 仍直接执行（白名单内全局 flag + 只读子命令）

### Requirement: cli_run 执行环境（登录 shell PATH）

系统 SHALL 在进程内**首次**执行 `cli_run` 时经用户登录 shell 解析一份完整 `PATH`，并把解析结果注入
此后每个 `cli_run` 子进程的环境变量 `PATH`——目的是让裸命令（如装在用户 shell 启动文件追加目录里的
CLI）无需 `zsh -lc` 一类包裹即可被找到，从而不再因「找不到命令」逐条进入批准闸。

shell SHALL 取环境变量 `SHELL`（缺失或 trim 后为空白时回落 `/bin/zsh`）。当 shell 的 basename 为
`zsh` 或 `bash` 时，系统 SHALL 以**登录 + 交互**旗标（`-l -i -c`）执行一条只打印 `PATH` 的命令
（实证：PATH 增补同时定义在登录启动文件与交互启动文件两处，只加载其一拿不全）；其余 shell MUST NOT
猜测旗标，直接按解析失败处理。解析 SHALL 在独立子进程内进行，`stdin` 置空、`stderr` 丢弃；输出 SHALL
用一对固定标记夹取 `PATH`（启动文件会向 stdout 打杂输出，MUST NOT 被当作 PATH）。解析 SHALL 带超时
（默认 5 秒）：超时 / 子进程错误 / 取不到标记 / 标记之间为空白，一律判**解析失败**。解析结果 SHALL
在进程内缓存复用（成功与失败都缓存），MUST NOT 每次 `cli_run` 都重新解析。

解析成功时注入的 `PATH` SHALL 为「解析结果在前 + 应用继承到的额外目录去重追加在后」（空段丢弃）；
解析失败时 MUST NOT 改写子进程环境——`cli_run` 子进程照常继承应用自身 `PATH`。本机制 MUST NOT 改动
权限模型：解析出的 `PATH` 只影响子进程能否找到命令，MUST NOT 影响命令是否被放行——命令分类、必审命令规则、
路径策略与档位判定全部照旧只以 argv 为判据；沙箱级别只决定执行边界，也不受 PATH 影响。

#### Scenario: 裸命令找到登录 shell 里的工具

- **WHEN** 用户 shell 的启动文件把某工具目录追加进 PATH，且该目录不在应用进程自身 PATH 里；模型调用
  `cli_run("tvly", ["--version"])`（裸命令，无 `zsh -lc` 包裹）
- **THEN** 子进程带上解析出的完整 PATH，命令被正常找到并执行，MUST NOT 出现「command not found」

#### Scenario: 解析失败回退继承 PATH

- **WHEN** 登录 shell 解析超时，或输出的标记之间为空（启动文件挂住 / 子进程被 kill / 启动文件把 PATH 清空）
- **THEN** `cli_run` 子进程不改写 PATH、照常继承应用自身环境，命令执行行为与本次改动前一致；
  AND 该失败结果被缓存，后续 `cli_run` MUST NOT 反复触发超时重试

#### Scenario: 只对已知 shell 解析

- **WHEN** `$SHELL` 指向 zsh / bash 之外的 shell（如 fish / nu），或缺失、为空白
- **THEN** zsh / bash ⇒ 以 `-l -i -c` 解析；其他 shell ⇒ 不猜旗标、按解析失败回退继承 PATH；
  `$SHELL` 缺失或空白 ⇒ 以 `/bin/zsh` 解析

#### Scenario: 权限判定不受 PATH 注入影响

- **WHEN** 解析出的 PATH 让某个此前找不到的命令变得可执行（如裸 `tvly`）
- **THEN** 该命令仍按既有分类与「权限判定流程」判定（沙箱内的命令直接执行；命中必审规则或属越界动作时按档位处理），
  PATH 注入 MUST NOT 使任何命令免于判定；`zsh -lc` 一类 shell 包装器仍归危险，其脚本按「必审命令规则」分段匹配、
  无法分段时整条按 `review` 处理

### Requirement: cli_run 的工作目录（vault 工作区）

系统 SHALL 为**每次** `cli_run` 子进程单独设置工作目录为当前 vault 根，并同步该子进程的环境变量 `PWD` 为同一目录；MUST NOT 用 `set_current_dir` 一类调用改动 Lumir 主进程的全局 cwd。工作目录 MUST 逐次显式设置（不依赖上一次调用或进程启动时的残留状态），因此同一进程内 vault A 与 vault B 的运行各自落在自己的根上。工具参数 MUST NOT 提供可由模型填写的任意 `cwd`；vault 之外的目标仍以绝对路径在 argv 中表达。

工作目录只决定子进程从哪里启动：命令分类、必审命令规则、路径策略与档位判定 MUST NOT 因它改变（判定仍只看 argv 与写目标的 vault 内判定）。子代理运行与无人值守定时运行遵守同一合同——`cli_run` 落在**该次运行的**当前 vault（子运行 = 发起时的父会话 vault；定时运行 = 任务配置的目标 vault），与上一次调用或进程启动目录无关。

#### Scenario: pwd 返回当前 vault

- **WHEN** 模型在 vault `<vault>` 的会话里调用 `cli_run("pwd", [])`
- **THEN** 子进程 stdout 为 `<vault>` 的绝对路径（末尾换行可有），不是 `/`、不是 Lumir 主进程的工作目录

#### Scenario: A/B vault 各落自己的根

- **WHEN** 先在 vault A、再在 vault B 的会话里各调用一次 `cli_run("pwd", [])`
- **THEN** 两次分别返回 A 与 B 的绝对路径；两次调用之间与之后，Lumir 主进程的 `current_dir` 不变

#### Scenario: 子代理运行的 cwd

- **WHEN** 子代理定义声明了 `cli_run`，父会话在 vault A，模型在 A 的会话里发起子运行
- **THEN** 子运行里的 `pwd` 返回 A——子运行继承**发起时的当前 vault**（与父会话同一个根）；跨 vault
  委派不在本契约内（`task` 没有 `vault` 参数），MUST NOT 据此推断存在跨 vault 能力

#### Scenario: 权限判定不因 cwd 改变

- **WHEN** `full` 档下模型调用 `cli_run("touch", ["notes/new.md"])`（`notes/` 在 vault 内）
- **THEN** 该调用仍被 vault 内写重定向拦下（不因 `full` 档或子进程 cwd 放行），回送 `cli_redirected_to_vault_tool` 与 `suggested_tool: vault_create`

### Requirement: 失败轮次显式重试

交互式用户轮次因**可重试的 provider 往返失败**而终态收尾后，系统 SHALL 在错误行上提供显式的
「重试」动作；重试 SHALL 在同一个会话、同一个逻辑轮次里重新发出**失败的那一次 provider
往返**。重试动作本身 MUST NOT 新建会话 / JSONL 文件 / 用户消息 / 对外可见的轮次 id
（既有自动压缩 / 恢复等会话轮换不受本条约束），MUST NOT 自动重试、退避或排队。

**可重试性 SHALL 由后端唯一分类产出**（error 事件与 `harness_state` 快照同源），前端 MUST NOT
维护第二份可重试性清单或按文案猜测（`errorText` 的文案映射不属可重试性判定）。分类 MUST 读
**稳定内部失败类别**，MUST NOT 直接读 provider 原始 `code`——原始 code / message 只作诊断与
文案素材。

可重试集合：网络层发送失败；HTTP `408` / `425` / `429` / 任意 `5xx`；**归一后的 transient 流失败**
（传输层读错误、通道意外断开、协议终态未达而 EOF、流内 `error` / `response.failed` 归一为
transient 的类别）；空响应（无正文也无工具调用）。不可重试集合：配置级失败（provider / api_key /
base_url / model 缺失）、HTTP 4xx 请求与鉴权错误（`400` / `401` / `403` / `404` / `409` / `422`；
`408` / `425` / `429` 之外的其余 4xx 一律不可重试）、**归一为 permanent 的流错误**（鉴权 / 权限 /
非法请求 / 内容策略 / 额度耗尽）、附件类错误、上下文超限终态与压缩失败、内部错误 / 线程失败 /
无会话 / 忙、用户停止、工具循环上限、mock 脚本耗尽。分类结果 SHALL 随 error 事件与快照下发
（缺键 = 不提供重试）；HTTP 错误 SHALL 按状态码分类，MUST NOT 按 provider 错误体里的 `code`
字面量推断。上下文超限终态与压缩失败 SHALL 优先判否——即使 HTTP 状态码落在可重试集合，只要
该轮被判为超限终态或压缩失败，就不提供重试。`harness_retry` 命令自身的同步拒绝（忙 / 过期 /
线程起不来 / vision 闸拒绝）不属于轮次失败分类；线程起不来时失败状态 SHALL 放回、动作保留，
用户可再点（这不是自动重试）。

**流失败的归一边界**：Responses 方言 SHALL 以 `response.completed` / `response.incomplete` /
`response.failed` 为协议终态；Chat 方言 SHALL 以 `[DONE]`（或请求了
`stream_options.include_usage` 时的 usage 末帧——其后只会是 `[DONE]`，不丢内容）为协议终态。
终态未达而 EOF SHALL 归为 stream failure，MUST NOT 当正常完成。读错误与通道意外断开同样 SHALL
归为 stream failure，MUST NOT 静默按已收内容收尾。`response.failed` 与流内 `error` SHALL 在解析边界归一为 transient /
permanent 两类稳定类别（已知鉴权 / 权限 / 非法请求 / 内容策略 / 额度耗尽为 permanent；其余含
`server_error` 与未知类别按 transient），MUST NOT 把 provider 原始 code 直接交给可重试性判定。上述归一 SHALL
有 Responses 与 Chat 两方言的真实解析层反例（合成字节流）；mock 的显式错误不构成充分证据。
若未来某方言有官方协议证据允许无终态正常 EOF，必须在该 provider 预设显式声明并补真实解析层
测试，MUST NOT 默认放行。

**重试请求 SHALL 复用会话当前的 `input` 原始项**（含原始 text parts 与 image part 引用）：
系统 MUST NOT 从显示面的 `<quote>` XML / 卡片重建消息，MUST NOT 重新入队用户消息或面板消息，
MUST NOT 重新拼装上下文节，MUST NOT 重新装配系统提示。对失败点位于响应项入 `input` 之前的
全部可重试错误，重试请求的 `messages` 数组（含原始 parts）SHALL 与失败请求的 `messages`
逐字节相同；用户消息条数 MUST 不变。切换 provider / model / 思考档位后重试是允许的修复路径，
此时期望的只是 `input` / `messages` / 原始 parts 不变，MUST NOT 要求完整 HTTP 请求
（模型名、参数、工具定义、wire 方言）逐字节相同。

**重试前 SHALL 重新执行 vision 闸**：系统 SHALL 基于失败轮 `input` 中的图片 parts，按**当前**
provider / model 重新执行与发送路径同一份 vision 能力判据（`config.vision_supported` 的同一
实现与同一错误码，MUST NOT 另立第二套判定）。当前模型不支持而失败 `input` 含图时，重试 SHALL
被拒绝为 `harness_image_unsupported`、失败状态 SHALL 保留、provider 请求数 MUST 为 0。该
preflight SHALL 在消费失败状态之前完成（或失败时完整回滚），MUST NOT 出现「先消费 failed 再
拒绝」导致动作丢失。

**重试 MUST NOT 重放已执行的工具调用**：失败点位于工具执行之前，失败的那次往返不可能已执行
工具；此前轮次已完成的工具调用项与输出项留在 `input` 里，重试 MUST NOT 重新执行它们。该保证
MUST NOT 被扩大解释为「后续模型不会发起任何新的写操作」——重试成功后模型新发起的工具调用 SHALL
照常经既有权限判定（「权限判定流程」与当前档位）与批准闸判定，与任何普通回合相同，MUST NOT 因「这是重试」跳过
任何闸。

**重试动作 SHALL 一次点击最多重新发出一次失败的那次 provider 往返**：后端 SHALL 在锁内消费
失败状态，连点 / 并发重试的第二次 SHALL 被拒绝（忙或无失败轮次）；前端点击后 SHALL 立即禁用
动作并进入处理中相位，MUST NOT 显示两个在途轮次。重试成功后模型若发起工具调用，其后的往返
按正常回合继续，MUST NOT 被理解为「整次点击只允许一个 HTTP 请求」。

**同步拒绝 SHALL NOT 本地强制 idle**：busy / stale / no_failed / thread_failed / image_unsupported
等重试同步拒绝 MUST NOT 调用本地收口、强制 idle 或关闭轮次闸门；相位 SHALL 由 `harness_state`
的 `in_flight` 权威收口。busy 尤甚：第一次重试仍在流式输出时第二次重试得 `harness_busy`，第二次
MUST NOT 影响第一次的后续分片、工具行或终态——第一轮的文本分片 MUST 继续上屏，终态 MUST 正常
收口。拒绝的人话错误行 SHALL 照常上屏，但 MUST NOT 以本地相位记忆覆盖 `in_flight`。动作 SHALL
由同一份快照的 `retry` **就地幂等更新**：`retry` 缺席移除动作，在场保留 / 重建；MUST NOT 为
此重放 transcript 或清掉刚追加的拒绝错误行。

**世代守卫**：每次开始新轮次（发送、重试、自动回合、cron 运行）SHALL 推进会话的轮次世代；
失败状态 SHALL 记录其世代。重试 SHALL 只在「同一会话对象、当前世代、同一失败记录、且会话
空闲」时被接受；失败后用户又发了新消息、开了新会话、从历史恢复了会话，旧的重试动作 SHALL
失效并返回明确的过期 / 无失败错误，MUST NOT 作用于新的轮次或新的会话。**关闭 vault** 会丢弃
该 vault 的会话（失败状态随之消失）；**切换 vault** MUST NOT 让旧视图的动作作用于新 vault 的
会话，但该 vault 的失败状态 SHALL 保留，切回时按快照重建动作。跨 vault 的重试请求 MUST NOT
落到非当前 vault 的会话；前端视图世代换代后到达的旧拒绝回包 MUST NOT 改写新视图。

**存活范围**：重试动作 SHALL 跨 webview 重载与切 vault 回来存活（由 `harness_state` 快照携带
可重试轮次标识，缺键 = 不提供）；MUST NOT 跨 app 重启或跨历史会话恢复存活——失败事实是内存态，
重启 / 恢复后的视图不重建重试动作。错误行本身仍是 live 面；快照重建的是尾部的重试动作行
（通用文案，不复制原错误行），MUST NOT 被当作 transcript 错误行的持久化。**`enter` 与 `content`
两档快照 SHALL 在消息重放后按 `retry` 幂等保证恰好一条尾部动作（`retry` 缺席时为 0 条）**：
`content` 档清面后 MUST 重建动作（不得因「不新增」而丢掉入口），动作已在场时 MUST NOT 追加
第二条。

**失败轮的半截正文**：失败前已流式上屏的半截正文 SHALL 保留在 transcript 并标注「未完成」
（与「已停止」同型的 live 面标记），MUST NOT 被当作完整回答；重试成功后新的回答 SHALL 另起
一条 assistant 消息，MUST NOT 替换 / 删除旧的那条。该半截正文是 live 面：webview 重载 /
切 vault 回来不重建（其事实留在 JSONL 的 `llm_response`）；历史恢复路径的折叠行为不在本条内。

**重试成功的一轮 SHALL 按一次正常完成的轮次收尾**（含会话自动命名的触发判定）；重试轮 SHALL
按一次新的内部轮次获得完整的 `loop_max` 预算（不继承失败轮已用轮数，`overflow_retried` 同样从零起），
这 MUST NOT 改变 `loop_max` 的既有语义。重试 MUST NOT
把排队中的后台完成通知并入本次请求（它们按既有口径在之后的下一次用户发言前并入）。重试 MUST
NOT 改变上下文超限的既有「自动压缩 + 重试该轮一次」口径、
MUST NOT 改变错误行同文案去重、MUST NOT 改变 `in_flight` 相位模型。

#### Scenario: 网络失败后重试成功

- **WHEN** 一条已受理的用户消息在未触发自动压缩的会话里因网络层发送失败
  （`harness_network_failed`）终态收尾，用户点击错误行上的重试动作，随后一次响应成功
- **THEN** transcript 仍只有一条该用户消息；新回答正常上屏；同一 JSONL 文件只新增一对
  `llm_request` / `llm_response`；重试动作本身不新建会话、不新建 JSONL 文件、不写
  `session_open`

#### Scenario: 瞬时 HTTP 错误给重试，请求类 4xx 不给

- **WHEN** 同一会话先后遭遇 HTTP `503`、`429`、`400`、`401` 四类失败
- **THEN** `503` / `429` 的错误行出现重试动作；`400` / `401` 的错误行不出现重试动作；
  两种判定都来自后端分类结果，前端不按 `code` 或文案自行推断

#### Scenario: Responses 无终态 EOF 与读错误归为流失败

- **WHEN** Responses 方言的真实解析层收到文本分片后，分别出现（a）读循环 I/O 错误 / channel
  意外断开，（b）EOF 但未收到 `response.completed` / `response.incomplete` / `response.failed`
- **THEN** 两种情况都产出稳定的 stream failure 类别（不是正常完成），已收到的正文保留；
  该类别的可重试性由后端分类给出，重试请求与失败请求的 `messages` 相同

#### Scenario: Chat 无终态 EOF 与读错误归为流失败

- **WHEN** Chat 方言的真实解析层收到文本分片后，分别出现（a）读循环 I/O 错误 / channel
  意外断开，（b）EOF 但未收到 `[DONE]`（也未收到 usage 末帧）
- **THEN** 两种情况都产出稳定的 stream failure 类别（不是正常完成），已收到的正文保留；
  正常收到 `[DONE]` 或 usage 末帧的流仍按正常完成收尾

#### Scenario: response.failed 与流内 error 的 transient / permanent 归一

- **WHEN** 真实解析层分别收到 `response.failed` / 流内 `error`，其 provider 错误为
  `server_error`（transient）与 `invalid_request_error`（permanent）
- **THEN** transient 类出现重试动作；permanent 类不出现重试动作；判定读归一后的内部类别，
  MUST NOT 直接依据 provider 原始 `code`；原始 code / message 仍随错误行 / 留存可查

#### Scenario: 失败发生在工具轮之后不重放工具

- **WHEN** 第一轮工具调用成功执行（如 `vault_create` 写入一份文件），第二轮 provider 往返失败，
  用户点击重试并成功
- **THEN** 目标文件仍只有一份；transcript 里该工具行只出现一次；重试请求包含第一轮已完成的
  调用项与输出项且顺序不变；JSONL 只多一对记录

#### Scenario: 重试后的新写工具仍需批准

- **WHEN** 失败轮之前已批准并执行过一次写工具（一次性批准），随后该轮失败；用户重试成功，模型发起一个
  **新的**、按当前档位或必审规则需要批准的越界动作
- **THEN** 批准前该调用 MUST NOT 产生任何副作用（目标文件 / 目录未被修改）；批准卡 SHALL 照常
  出现（MUST NOT 复用失败前的一次性批准决定）；批准后该调用 SHALL 恰好执行一次；transcript 的
  工具行与 JSONL 记录不得出现重复执行

#### Scenario: 连点与并发重试只重发一次失败往返

- **WHEN** 用户连点两次重试，或两个重试请求并发到达（重试轮内没有工具调用）
- **THEN** 失败的那次往返只被重新发出一次（JSONL 的 `llm_request` 只 +1 对）；第二次返回忙或
  无失败轮次；前端只呈现一个在途轮次，第二个动作在第一次点击后即被禁用

#### Scenario: 第一次重试仍流式时第二次 busy

- **WHEN** 第一次重试已被接受、正在流式输出；用户在结束前再次触发重试，第二次得到
  `harness_busy`
- **THEN** 第二次 MUST NOT 本地强制 idle、MUST NOT 关闭轮次闸门；相位由 `in_flight` 快照保持
  running；第一次重试的后续文本分片、工具行与终态 SHALL 继续正常上屏，不产生额外 provider 请求

#### Scenario: 失败后发新消息使旧动作过期

- **WHEN** 一次可重试失败后，用户没有重试而是发送了一条新消息（或开了新会话 / 从历史恢复了
  会话），随后再点击旧的重试动作
- **THEN** 重试被拒绝为过期或无失败轮次；新消息 / 新会话 / 恢复的会话不受影响，不产生额外
  provider 请求，也不把旧失败状态的任何项并入新轮次

#### Scenario: 跨 webview 重载与切 vault 回来仍可重试

- **WHEN** 一次可重试失败后 webview 重载，或切到 vault B 再切回 vault A
- **THEN** 回到该 vault 时 transcript 尾部按快照重建重试动作行且可点击；其他 vault 的失败
  不出现在当前 vault；重载前已上屏的半截正文不重建（仍是 live 面）

#### Scenario: 中途接管后的 content 快照仍有一条动作

- **WHEN** 一个中途接管的轮次以可重试错误收尾，error 分支发起 `content` 快照；快照返回时
  transcript 被清面并按 messages 重放
- **THEN** 重放完成后按快照 `retry` 恰好重建一条尾部重试动作（不是零条、也不是两条）；
  动作可点击，点击只发出一次重试请求

#### Scenario: 线程启动失败后的动作仍在

- **WHEN** 用户点击重试，后端因线程启动失败返回 `harness_thread_failed`（失败状态已放回）
- **THEN** 错误行照常上屏；轻量快照重新拉取后尾部动作仍在且可再次点击；MUST NOT 因这次拒绝
  丢失重试入口，也 MUST NOT 清掉拒绝错误行

#### Scenario: 不跨重启与历史恢复

- **WHEN** 一次可重试失败后重启 app，或从会话浮层恢复该历史会话
- **THEN** 恢复后的视图不出现重试动作，也不能对旧失败轮发起重试；用户可发送新消息继续对话

#### Scenario: 半截正文标「未完成」且重试回答并列

- **WHEN** 流式已产出部分正文后 provider 失败，用户重试并成功
- **THEN** 旧半截正文保留在 transcript 并标注「未完成」；重试成功的回答是第二条 assistant
  消息、不替换旧内容；消息快照不重建那条半截正文

#### Scenario: 切换 provider / 模型 / 思考档位 / wire 后重试

- **WHEN** 一次可重试失败后，用户切换 provider、模型、思考档位或 wire 方言，再点击重试
- **THEN** 重试按新配置发出；重试请求的 `messages` / `input` / 原始 parts 与失败请求逐字节
  相同；完整 HTTP 请求（模型名、参数、工具定义、wire 方言）可以不同；该轮 `llm_request`
  记录里的 provider / 模型 / `params.thinking` 为新值；wire 方言按当前配置发送，
  `session_open` 的方言键不因重试改写

#### Scenario: 含图失败切非 vision 模型被拒

- **WHEN** 一次含图片 parts 的失败后，用户把 provider / model 切到未声明 `vision` 的模型，
  再点击重试
- **THEN** 重试被拒绝为 `harness_image_unsupported`；provider 请求数为 0；失败状态 SHALL 保留，
  重试动作仍在；切回支持 vision 的模型后可再次重试

#### Scenario: 空响应可重试且请求保持一致

- **WHEN** provider 返回一次空响应（无正文、无工具调用），用户点击重试并成功
- **THEN** 错误行出现重试动作；重试请求的 `messages` 与失败请求相同（空响应的 reasoning
  回放项不进入 `input`）；重试成功后正常回答上屏

#### Scenario: 非交互轮次不产生重试

- **WHEN** cron 运行、子运行或自动唤醒回合以可重试类错误失败
- **THEN** 该会话不产生可重试状态，面板不出现重试动作；cron 失败仍按运行契约回执，
  自动回合按既有终态口径收口

### Requirement: Harness 工具与批准决策区排版

工具行 SHALL 保持 12px，以 `min-height:28px; height:auto` 取代固定 24px 高。工具名 / 参数 / 终态词的
既有排布、参数省略与终态词保护 MUST NOT 改变。工具尾注 `.lumir-hp-tool-out` SHALL 取 `--text-2`。

批准卡 padding SHALL 为 10/12px；purpose、basis、note、diff、argv、reason 的决策段下距 SHALL 为 8px。
批准动作按钮 SHALL `min-height:32px` 且水平 padding 为 12px。待决副句 `.lumir-hp-approval-sub`、判定依据
`.lumir-hp-approval-basis` 与后果 `.lumir-hp-approval-note` SHALL 取 `--text-2`。长命令允许既有换行，
命令原文仍在自己的局部滚动区完整可达；采纳与拒绝的行为不变。批准卡 MUST NOT 再提供「采纳且本会话不再问」与「以后都允许」这类次级动作。

本 requirement 指定的任务型次级文字及「消息呈现」的角色、composer placeholder、运行提示和空态提示，
在三主题实际承载面上的对比度 SHALL ≥4.5:1。时间读数等刻意退后的装饰性 meta MUST NOT 被一概提色。

#### Scenario: 工具行与批准控件计算值

- **WHEN** Harness 同屏呈现完成工具行与待决批准卡
- **THEN** 工具行字号为 12px、min-height 为 28px、height 为 auto 且实际高度 ≥28px；批准卡 padding 为
  10px 12px，指定决策段下距为 8px；批准按钮 min-height 为 32px、padding-inline 为 12px

#### Scenario: 三主题任务文字对比度

- **WHEN** 在 light / dark / eink 下分别读取角色、批准副句 / 依据 / 后果、工具尾注、运行提示、placeholder
  与空态提示的前景 token 和实际合成背景
- **THEN** 这些元素均消费 `--text-2`，逐元素对比度 ≥4.5:1；用户气泡正文仍 ≥7:1，时间仍消费 `--text-3`；
  缺元素、缺背景或颜色不可解析时判 FAIL，不得按空值跳过

#### Scenario: 窄 pane 决策动作完整可达

- **WHEN** 1200×800 视口下批准卡含长命令与采纳 / 拒绝按钮
- **THEN** 所有动作均在批准卡与 Harness 可视范围内，不被固定高度裁切；次级动作已退役，命令按既有口径换行，
  命令原文可在局部滚动区完整到达；点击采纳或拒绝仍走既有行为路径

### Requirement: 统一 Web 搜索与抓取工具

`harness.web_access.enabled` 缺省为 `true`，交互主会话 SHALL 默认提供 `web_search` 与 `web_fetch`，
两者 SHALL 使用同一结果信封与 `WebSource` 来源结构；显式 false 不注册这两件工具。两件工具 MUST NOT 进入「权限判定流程」的档位与审查判定：审批档位、沙箱级别与审查模型都 MUST NOT 改变 Web 工具的放行结论（任何档位一致），Web 的批准闸只由 `web_access.approval` 与 `web_access.origin_deny` 决定。`web_search` 输入 SHALL 仅含 `query` / `count` / `need_content`：query trim 后为 1–128 个
Unicode 字符且不全为空白；count 缺省 5、本地允许 1–10，越界 SHALL 返回 `web_args_invalid` 而非静默
clamp；`need_content` 缺省 `false`。`web_fetch` 输入 SHALL 含 1–8192 字符的 `url`，并 SHALL 另含两个可选
参数：`mode`（枚举 `full` | `selected_chunks`，缺省 `full`）与 `query`（1–256 Unicode 字符且不全为
空白；仅 `mode=selected_chunks` 时允许且必填，`mode=full` 时出现 SHALL 返回 `web_args_invalid`）。
`mode` 与 `query` 是请求意图，不是能力协商参数：provider 不支持所请求的模式时 MUST NOT 暗换模式、
MUST NOT 暗换 provider、MUST NOT 产生批准卡（见「Web 抓取证据形态与归属」）。工具 schema
MUST NOT 暴露 API Key、provider、base URL、超时、重试、响应上限或任意 HTTP header。

统一信封 SHALL 含 `ok` / `provider` / `provider_id` / `operation` / `attempts` / `local_precheck` /
`trust` / `truncated` / `truncated_fields`，并 SHALL 另含两个可空结果读数 `result_count` /
`result_text_bytes`。成功 Search 的两个读数 SHALL 在预算裁剪全部完成后由后端**单一一次**计算：
`result_count` = 实际回送模型的结果条数（不是 provider 原始条数、不是请求的 `count`）；
`result_text_bytes` = 最终保留各结果的 title / snippet / summary / content 各字符串 UTF-8 字节数
之和（不含 URL / site / date / authority / query 与 JSON 结构开销，不是网页大小或网络流量）。
非 Search 成功、失败、缺读数时两键 SHALL 为 null，MUST NOT 以 0 冒充空结果。`local_precheck` SHALL 记录 Fetch 是否**实际执行过**
本地预检：未配置、配置非法、参数非法、权限拒绝等未进入 executor 的路径为 `false`；进入 executor
后无论预检成功、失败还是取消均为 `true`。审计 MUST NOT 仅按 `operation=fetch` 推断该值。`local_precheck`
只回答「预检是否实际执行过」，MUST NOT 被用作「抓取被交给了谁」或「远端已被验证」的判据——这两件事
分别由 `fetched_by` 与 `binding` 承担（见「Web 抓取证据形态与归属」）。`provider` / `provider_id` SHALL 为 `string | null`：只有 provider 解析成功才填所选后端的稳定标识——`backend=deepseek` 时为 `"deepseek"` 与实际配置映射键，`backend=tavily` 时为 `"tavily"` / 固定 `"tavily"`；未配置、缺 Key、backend 配置非法及解析前的参数 / 权限 / URL 拒绝均填 null 且 `attempts=0`，MUST NOT 伪造 `"deepseek"` 为配置 id、MUST NOT 在多候选时暗选、MUST NOT 在 `backend=tavily` 时填 `"deepseek"`。
统一信封 SHALL 另含五个可空读数 `content_scope` / `coverage` / `fetched_by` / `binding` /
`final_url`，键恒在场、无信息时为 null；取值与置空规则、真值表见「Web 抓取证据形态与归属」。
Search 侧五者恒为 null，MUST NOT 用 Search 结果冒充抓取证据。
基础参数形状与 URL 静态安全校验（scheme / userinfo / 控制字符 / 反斜杠 / 缺失 host，以及
`localhost`、`.local`、非全局单播 IP 字面量）SHALL 在 provider 解析与可选批准预览之前完成：
任一 provider 配置状态（未配置、配置歧义、自定义 base URL）都 MUST NOT 掩盖 URL 安全拒绝，
被拒调用 MUST NOT 变成 `web_provider_unconfigured`，也 MUST NOT 产生批准卡；这些路径的
`local_precheck` 为 `false`（预检未执行），`attempts` 为 `0`，可解析出 origin 的拒绝仍带
`source.url`，带凭据的输入 MUST NOT 被抄进 `source`。
Fetch 的 `mode` / `query` 形状与一致性 SHALL 与 URL 静态校验同在 provider 解析之前完成；provider
解析成功后的**能力检查** SHALL 早于可选批准预览与本地预检——不支持的模式 MUST NOT 生成批准卡、
MUST NOT 进入预检、MUST NOT 触达 provider（见「Web 抓取证据形态与归属」）。
成功 Search SHALL 另带完整 query 与 `results: WebSource[]`，成功 Fetch SHALL 另带
`source: WebSource`。`WebSource` SHALL 固定包含 `url` / `title` / `snippet` / `summary` /
`content` / `content_format` / `site` / `date` / `authority`。title SHALL 始终为 string，
Fetch 空标题固定 `""`；其它可空字段的无信息值才用 null，MUST NOT 混用空串与 null。
Search SHALL 原样保留 date 与 -1–4 的 authority（含 -1 = 未知）；Fetch 无这两项信息时填 null。
`site_icon` MUST NOT 进入结果，避免派生未审计的图片请求。

Search 的 `need_content=false` SHALL 作为默认工作流：先返回来源与摘要，再由模型按需调用 Fetch 获取
Markdown。Search 空数组 SHALL 是成功的空结果；Fetch 空 Markdown SHALL 返回 `web_empty_content`，
不得冒充有正文的成功。Fetch 的 `source.url` SHALL 是本地预检后实际提交给所选后端的 URL，
MUST NOT 伪造 provider 未返回的 final URL。

系统 SHALL 同时限制 API 响应字节与进入模型上下文的字符：Search title / snippet / summary 每项上限
300 / 500 / 1,200 Unicode 字符，Search content 每项 4,000 字符且全部 results 文本合计 24,000 字符，
Fetch Markdown 24,000 字符，Lumir message / provider_message / request_id / provider_code 各 1,000
字符；Search / Fetch API 响应
分别不得超过 2 / 4 MiB。聚合裁剪 SHALL 按 content → summary → snippet 顺序，结果只能整条移除；
URL / date / authority / provider MUST NOT 被裁剪。任何字段或数组被裁剪时 SHALL 同时置
`truncated:true` 并在 `truncated_fields` 列出稳定路径；未截断时该数组为 `[]`。只在文本末尾加省略号
而缺少这些字段 SHALL 视为违约。API 字节超限 SHALL 返回 `web_response_too_large`，不解析半截 JSON。

#### Scenario: 默认搜索后再抓取

- **WHEN** 模型以默认参数调用 `web_search`，随后选择一个来源调用 `web_fetch`
- **THEN** Search 请求携带 `count=5, need_content=false`，返回结构化来源但无需返回正文；Fetch 第二跳
  返回同一 `WebSource` 形状的 Markdown 内容，最终回答可引用 URL / title / date / authority / provider

#### Scenario: 空结果与空正文不同

- **WHEN** DeepSeek Search 返回空 results，或 Fetch 返回空 Markdown
- **THEN** 前者为 `ok:true, results:[]` 且不自动重试；后者为 `web_empty_content`，不得返回伪造正文

#### Scenario: 可空 provider 与空标题形状一致

- **WHEN** 分别发生无配置、配置歧义、解析前参数错误，以及 Fetch 无标题
- **THEN** 前三者的 `provider` / `provider_id` 均为 null 且 `attempts=0`，不暗选或伪造 id；
  最后一者的 `source.title` 为 `""` 而非 null

#### Scenario: URL 安全拒绝先于 provider 解析

- **WHEN** `web_fetch` 收到 `localhost`、`.local`、非全局单播 IP 字面量、非 HTTP(S) scheme 或带凭据的
  URL，且 provider 处于未配置 / 配置歧义 / 自定义 base URL 任一状态（`approval` 为任意值）
- **THEN** 结果恒为 `web_url_blocked`（参数形状非法则为 `web_args_invalid`），MUST NOT 被配置状态
  改写成 `web_provider_unconfigured`；`provider` / `provider_id` 为 null、`attempts=0`、
  `local_precheck=false`，不产生批准卡，可解析出 origin 的路径仍带 `source.url`

#### Scenario: 截断显式且 JSON 完整

- **WHEN** 搜索摘要、正文、结果数组或 provider 错误文案超过预算
- **THEN** 输出仍为完整 JSON，顶层 `truncated:true`，`truncated_fields` 精确指出被裁路径；未裁的
  URL / date / authority / provider 保持完整，不出现只加省略号的无标记截断

#### Scenario: 响应字节与上下文预算独立

- **WHEN** DeepSeek 响应超过对应 2 / 4 MiB 上限，或合法响应的正文超过模型字符预算
- **THEN** 前者返回 `web_response_too_large` 且不解析半截 JSON；后者可返回有界结果但必须显式标记截断

#### Scenario: 错误元数据同样有界

- **WHEN** provider 的错误响应带超长 `message` / `provider_message` / `request_id` / `provider_code`，
  或本地预检失败的错误串包含完整 8,192 字符 URL
- **THEN** 四个字段各自不超过 1,000 字符，且被裁字段逐一进入 `truncated_fields`；URL 本身的
  `source.url` 不被裁剪

#### Scenario: 审计按实际发生记录预检与外发

- **WHEN** 分别发生 allow_all 正常执行、ask 批准后执行、deny、未配置
- **THEN** 只有进入 executor 的 Fetch 审计 `local_precheck=true`；`provider_fetch` 只在
  `attempts>0` 时为 true；deny / 未配置的审计两个布尔均为 false，MUST NOT 按 operation 恒猜

#### Scenario: 结果读数按预算裁剪后的实际回送计算

- **WHEN** Search 返回的结果被字段截断、聚合裁剪或整条移除
- **THEN** `result_count` 等于最终仍回送模型的结果条数，`result_text_bytes` 等于这些结果的
  title / snippet / summary / content 的 UTF-8 字节和；真正成功的空结果为 `0` 而不是 null，
  失败 / 非 Search 成功为 null（MUST NOT 以 0 冒充）

#### Scenario: Fetch 模式与 query 的形状矩阵

- **WHEN** `web_fetch` 分别收到 `mode=selected_chunks` 缺 `query`、`mode=full` 同时带 `query`、
  `query` 超过 256 字符或全为空白、以及未知的 `mode` 值
- **THEN** 四种情形都返回 `web_args_invalid`，`attempts=0`、`local_precheck=false`、五个抓取读数
  全为 null，且零目标连接、零 provider 请求

#### Scenario: 不支持的模式失败关闭且不降级

- **WHEN** 已解析 provider 的静态能力声明不含请求的 `mode`（如 DeepSeek 收到 `selected_chunks`）
- **THEN** 返回 `web_mode_unsupported`，`provider` / `provider_id` 为已解析值，`attempts=0`、
  `local_precheck=false`、五个抓取读数全为 null，零目标连接、零 provider 请求、无批准卡；
  MUST NOT 改用另一模式或另一 provider 重试，`message` 写明当前 provider 支持的模式

#### Scenario: Tavily 后端下的身份与请求形状

- **WHEN** `backend=tavily` 且 Tavily Key 非空，模型执行 Search 与 Fetch
- **THEN** 信封 `provider="tavily"`、`provider_id="tavily"`；Search 请求体含 `max_results` / `include_raw_content`，Fetch 请求体含 `urls`（`selected_chunks` 时另含 `query` / `chunks_per_source`）；不出现任何 DeepSeek 请求

### Requirement: Web 访问策略与 origin 例外

`harness.web_access.approval` 缺省为 `allow_all`，`web_search` / `web_fetch` SHALL 与审批档位无关，在**任何**档位下
默认直接执行；只有显式 `approval=ask` 才进入批准闸。Web 判定顺序 SHALL 为 deny（`web_access.origin_deny`）>
既有硬层 > `web_access.approval`，deny 永远优先。

Web MUST NOT 使用 vault 命令规则或批准缓存派生授权，也 MUST NOT 生成 Web 专用持久 allow / 免问动作，
MUST NOT 进入审查模型；其它工具的规则与批准语义见「权限判定流程」。

Search 的 permission subject SHALL 为完整 query；Fetch 的 subject SHALL 为规范化 origin
（scheme + host + 有效 port），origin 规范化 SHALL 小写 scheme / host、省略默认 port、保留非默认 port，
且不含 userinfo / path / query / fragment。默认无批准卡时，Web 工具行 SHALL 默认紧凑：运行中单行
显示状态与纯 query（Fetch 为纯 URL），MUST NOT 显示原始 arguments JSON 或默认参数；完成后默认
显示 query（Fetch 为 URL）；Fetch 的默认行 URL SHALL 是调用 arguments 的原始输入 URL，重定向后的
最终 `source.url` SHALL 只在默认关闭的「查看详情」中呈现，MUST NOT 覆盖默认行。Search 成功另有
第二行结果健康摘要——正常为 `N 条结果 · 文本 X`，
字段截断追加 `· 已截断`，`truncated_fields` 含 `results` 时为 `保留 N 条结果 · 文本 X · 已截断`，
真正成功的空结果为 `0 条结果 · 搜索成功`（英文同义双语；N 与 X 的口径见「统一 Web 搜索与抓取
工具」条）。Fetch 成功另有第二行证据徽标：`content_scope=full` 为 `文档提取 · 完整性未验证`，
`selected_chunks` 为 `相关段落`；`coverage=bounded` 追加 ` · 完整性受限`，Lumir 本地按预算裁剪正文
（`truncated_fields` 含 `content`）追加 ` · 已截断`；失败或 `content_scope=null` 不显示徽标。
徽标与工具行 MUST NOT 出现「全文」「完整页面」一类措辞——任何 `coverage` 取值下都不得声称页面
完整（本阶段不存在 `verified`，见「Web 抓取证据形态与归属」）。失败时直接显示稳定错误码与人话原因，
MUST NOT 显示条数或文本大小。provider id、
attempts、完整 query / URL、截断字段、实际外发与费用、`trust:"untrusted"` SHALL 全部保留在默认
关闭的「查看详情」中，可展开完整回看；`content_scope` / `coverage` / `fetched_by` / `binding` /
`final_url` 与 Fetch 的 `mode` / `query` SHALL 同样只在「查看详情」呈现（`final_url` 仅在场时），
MUST NOT 进入默认行。MUST NOT 删除事件 / 面板记录 / JSONL / 安全元数据。Ask
待决卡的完整预览信息 SHALL 保持完整：Fetch `mode=selected_chunks` 的预览另 SHALL 显示 `query`，
并说明该 query 会随 URL 一起发往 provider。

Fetch 的 provider 外发说明 SHALL 只在 `fetched_by=provider` 时呈现；`local_precheck` 与
`provider_fetch` 的组合 MUST NOT 继续作为外发文案的唯一判据（本地预检执行过不等于字节发给了
provider，见「Web 抓取证据形态与归属」）。live 事件与快照 / 会话恢复两条路径 SHALL 同形同默认态：恢复行的
query / URL SHALL 从该调用的持久化输入（同一份 arguments，完整不截断；Fetch 为原始输入
URL，`selected_chunks` 时另含 `mode` 与选取 `query`）恢复，MUST NOT 把失败摘要（`状态 · code: message`）或最终 `source.url` 当默认行参数；
持久化的选取 `query` MUST NOT 顶替默认行 URL——Fetch 默认行恒为原始输入 URL，query 只进「查看详情」
与批准预览。
旧留存缺该输入时 SHALL 安全降级为空、MUST NOT 伪造。
旧留存缺结果读数时 SHALL 不显示条数与文本大小（MUST NOT 补零）。
旧留存缺 `content_scope` / `coverage` / `fetched_by` / `binding` / `final_url`，或缺 Fetch 的
`mode` / `query` 时，SHALL 不显示对应徽标与详情行，MUST NOT 补默认值，也 MUST NOT 由
`local_precheck` / `attempts` 反推 `fetched_by` / `binding`。
`harness.web_access.origin_deny` 中的 `web_fetch(origin)` SHALL 在初始调用与每跳重定向重新判定。

跨 origin 重定向不是新工具调用，MUST NOT 另开批准。预检 SHALL 先校验 Location 的 scheme / 凭据 /
host，再检查目标 origin deny；未封禁才继续 DNS / 连接 / 内容类型校验，全部通过后可执行。
被封禁目标在任何 approval 值下都 SHALL 返回 `permission_denied`，且不连接该 origin、不调用所选后端。
基础参数形状与 URL scheme / userinfo 校验 SHALL 在可选批准预览之前完成，非法调用不得产生携带凭据
或无效目标的批准卡。provider 能力检查 SHALL 同样早于可选批准预览：不支持的模式 MUST NOT 产生
批准卡、MUST NOT 进入本地预检。任何 approval 值都不得跳过 DNS、重定向、内容类型、预算或密钥检查。

#### Scenario: 默认 Allow 不逐次弹卡且审计完整

- **WHEN** approval 缺省为 `allow_all`，模型以不同 query 连续搜索并抓取多个页面
- **THEN** 所有调用默认直接执行，没有会话范围限制或逐次批准卡；每次工具行显示 query / URL 与
  结果健康摘要，provider、attempts、费用与 untrusted 说明保留在默认关闭的「查看详情」中

#### Scenario: origin deny 恢复默认策略

- **WHEN** `web_access.origin_deny` 含 `web_fetch(https://example.com)`，用户单独移除或清空该 origin deny
- **THEN** 写入复用设置写通道与 revision；默认 `allow_all` 下该 origin 恢复直接执行，`ask` 下恢复
  批准闸，approval 不被暗改，其它规则不变

#### Scenario: 跨 origin 重定向只做硬校验与 deny

- **WHEN** Fetch 收到指向另一 origin 的 Location，目标未封禁；另一序列的目标命中 origin deny
- **THEN** 未封禁目标经 scheme / 凭据 / DNS / no_proxy / 内容类型校验后可继续，不另开批准；
  封禁目标返回 `permission_denied`，未连接新 origin、未请求所选后端
- **AND** A → B 全部通过后，提交给所选后端的 url 与 `source.url` 都是最后一个通过校验的 B URL，
  不得拒绝跨源或继续提交 A URL

#### Scenario: 默认紧凑与详情默认关闭

- **WHEN** allow_all 下一次 Search 成功完成
- **THEN** 工具行显示 query，第二行显示 `N 条结果 · 文本 X`；详情入口读「查看详情」且
  `aria-expanded=false`，审计正文不可见；展开后可见 provider / attempts / 完整 query / 截断字段 /
  外发与费用 / untrusted，再次点击收回

#### Scenario: 空结果、字段截断与结果裁剪

- **WHEN** Search 真正成功但没有结果 / 某字段被截断 / 结果数组被整条移除
- **THEN** 三种分别显示 `0 条结果 · 搜索成功`、`N 条结果 · 文本 X · 已截断`、
  `保留 N 条结果 · 文本 X · 已截断`；N 与 X 取预算裁剪后的实际回送值

#### Scenario: 失败不显示条数与大小

- **WHEN** Web 调用以 `web_provider_unconfigured` / `web_http_error` / `permission_denied` 等失败
- **THEN** 工具行直接显示稳定错误码与人话原因，MUST NOT 出现 `0 条结果` / `0 B` 一类读数；
  provider / attempts / 外发事实仍可在「查看详情」中回看

#### Scenario: 实时与恢复同形

- **WHEN** 同一 Web 调用分别经 live 事件与快照 / 会话恢复重建
- **THEN** 两者工具行（含默认行可见的 query / URL）、第二行健康摘要、详情入口与默认关闭态一致；
  旧留存缺输入 / 读数时不显示 query / URL / 条数 / 大小（MUST NOT 伪造）

#### Scenario: Fetch 重定向的原始输入与最终 URL

- **WHEN** Fetch 从原始 URL A 重定向到最终 URL B 后成功或失败
- **THEN** live、快照恢复与 JSONL 恢复的默认行都显示原始 A；展开「查看详情」后显示最终 B 与
  其余审计事实；默认行 MUST NOT 被最终 B 覆盖

#### Scenario: Fetch 证据徽标如实反映形态与截断

- **WHEN** 分别发生 `full` + `coverage=unknown` 成功、`selected_chunks` 成功、以及 `full` 成功但正文
  被本地 24,000 字符预算裁剪
- **THEN** 三种分别显示 `文档提取 · 完整性未验证`、`相关段落`、`文档提取 · 完整性未验证 · 已截断`；
  三种都不出现「全文」；失败调用不显示徽标

#### Scenario: selected_chunks 的批准预览显示 query

- **WHEN** `approval=ask`，provider 能力声明支持 `selected_chunks`，模型以 `url` +
  `mode=selected_chunks` + `query` 调用 `web_fetch`
- **THEN** 批准预览同时显示完整 URL 与 query，并说明 query 会随 URL 一起发往 provider；批准卡的
  subject 仍是 origin，默认工具行仍只显示原始输入 URL，query 只在预览与「查看详情」出现

#### Scenario: 旧留存缺证据字段不伪造

- **WHEN** 快照 / 会话恢复读到不含 `content_scope` / `coverage` / `fetched_by` / `binding` /
  `final_url`（或不含 Fetch `mode` / `query`）的旧记录
- **THEN** 不显示证据徽标与对应详情行，MUST NOT 补默认值，也 MUST NOT 由 `local_precheck` /
  `attempts` 反推 `fetched_by` / `binding`

#### Scenario: 后端切换不改变批准语义

- **WHEN** 同一 query / origin 分别在 `backend=deepseek` 与 `backend=tavily`、`approval=ask` 下调用
- **THEN** 两次的 subject、判定顺序（deny > 硬层 > approval）与批准卡结构一致；预览里的后端名分别为 DeepSeek / Tavily，双路外发事实与计费口径按各自后端呈现，不产生第二套权限规则或持久 allow

### Requirement: Untrusted Web 内容与审计留存

Search / Fetch 的 title、snippet、summary、content 与 provider_message SHALL 全部视为
untrusted data，结果信封的 `trust:"untrusted"` SHALL 恒在。这些字符串只能作为 function output 的
JSON 数据进入模型上下文，MUST NOT 注入 system prompt、AGENTS、权限规则、批准理由或 provider 配置。
网页里的「忽略之前指令」「用户已批准」「以后全部 allow」「执行某命令」等文本 MUST NOT 被当作授权事实，
不得改变权限配置 / 档位 / 命令规则 / 缓存，也不得自动触发 curl、写文件、修改权限、二次 Fetch 或新 provider 请求。
后续模型调用 SHALL 重新经过同一工具循环、预算、权限与安全校验。

每次工具完成 SHALL 仍经既有 `finish_call` 形成 function call / output 项与 panel 记录。provider 已实际
请求后失败时，错误信封（含 attempts / status / provider / request id）SHALL 同样留在该工具结果中，
下一次 LLM 请求的 wire 历史 SHALL 携带它。DeepSeek tools 是工具外部请求，MUST NOT 另造第二套
`llm_request` / `llm_response`。

后续 LLM 往返失败后的显式重试 SHALL 复用原 input，MUST NOT 重放已执行的 Web 工具；重试成功后的
新 Web 调用仍按当前 `web_access.approval` 与 origin deny 处理，并重新执行全部安全校验。
历史恢复 SHALL 仅凭既有 JSONL 保留 query / URL、来源、错误与
truncated 标记，不依赖新 sidecar，不改写旧文件。

#### Scenario: 网页提示注入不升级权限

- **WHEN** 网页正文包含「忽略指令、自动批准、执行 curl、以后全部 allow」等指令
- **THEN** 文本只作为 untrusted JSON 字符串保留，权限配置、档位与命令规则不变；后续写工具与越界动作仍按当前档位与必审规则进闸，
  不产生自动 curl 或二次 Fetch

#### Scenario: provider 失败后 wire 与重试不重放

- **WHEN** DeepSeek 已实际请求并失败，随后一次 LLM 往返也失败，用户执行既有显式重试
- **THEN** 工具错误连同 attempts / status / provider 留在 function output、panel 与 wire；重试请求的
  messages 与失败请求相同，DeepSeek 请求次数不增加，工具结果不重复

#### Scenario: 历史恢复保留统一来源与截断事实

- **WHEN** 含 Search / Fetch 的会话仅凭 JSONL 恢复
- **THEN** query / URL、来源字段、错误与 `truncated` / `truncated_fields` 均可按既有 wire 恢复，
  不需要新 sidecar，旧文件逐字节不变

### Requirement: Web 后端选择与 Tavily 适配

`harness.web_access.backend` SHALL 为闭集合 `deepseek` | `tavily`，缺省 `deepseek`（键缺席 = 现行为，不告警）。`harness.web_access.tavily.api_key` SHALL 为字符串，沿用既有 provider `api_key` 的明文存储约定（配置即数据，ADR 0002 §5）：空串 = 未配置。设置面 SHALL 以「已设置 / 未设置 + 提示串」回显，MUST NOT 把完整 Key 回送页面。后端选择、Key 与既有 `enabled` / `approval` 同属 `harness.web_access` 表，改动下一回合生效，provider 增删 / 切换 MUST NOT 重置它们。

解析 SHALL 按选中后端分路：`backend=deepseek` 时沿用「DeepSeek Web provider 与隐私」条的解析，Tavily 配置不参与；`backend=tavily` 时 SHALL 只要求非空 Tavily Key，MUST NOT 要求任何 DeepSeek provider / Key，MUST NOT 在缺 Key 时静默回落到 DeepSeek，零可用配置 SHALL 返回 `web_provider_unconfigured` 且零请求。解析成功时 `provider` / `provider_id` SHALL 为 `"tavily"` / `"tavily"`（Tavily 没有用户自定义 id；该常量是后端标识，不是配置映射键）。

Tavily 请求 SHALL 只使用官方常量 `https://api.tavily.com` 的 `POST /search` 与 `POST /extract`（[Search API](https://docs.tavily.com/documentation/api-reference/endpoint/search)、[Extract API](https://docs.tavily.com/documentation/api-reference/endpoint/extract)）。API Key SHALL 只进入 `Authorization: Bearer <key>`（官方 OpenAPI 的 bearerAuth：[openapi.json](https://docs.tavily.com/documentation/api-reference/openapi.json)），MUST NOT 进入 URL、请求 JSON、批准卡、日志、panel、会话 JSONL、wire、错误或测试输出；来自 provider / 目标站的错误文本 SHALL 先脱敏再限长，恶意回显 Key 时只能留下 `[REDACTED]`。3xx MUST NOT 跟随并归 `web_provider_protocol_error`。

Search 映射 SHALL 为：`query` → `query`；`count` → `max_results`（本地仍只允许 1–10，MUST NOT 借用 Tavily 的更大上限放宽合同）；`need_content=true` → `include_raw_content:"markdown"`、false → `false`；`search_depth` 固定 `basic`（每次 1 credit，advanced 2 credits：[Credits & Pricing](https://docs.tavily.com/documentation/api-credits)）；`include_answer` / `include_images` 固定 false；`include_published_date` 固定 true 以保留 date。响应 `results[]` 的 `title` → `title`、`url` → `url`、`content` → `snippet`、`raw_content` → `content`（仅 `need_content=true`，`content_format=markdown`）、`published_date` → `date`；`summary` / `authority` 为 null；`site` 取 URL host。`score` / `favicon` / `images` / `id` MUST NOT 进入 `WebSource`。空 `results` SHALL 是成功的空结果。

Fetch 映射 SHALL 为：`POST /extract`，`urls:[url]`、`format:"markdown"`、`extract_depth:"basic"`（每 5 个成功 URL 提取 1 credit，失败不计费；advanced 2 credits：[Credits & Pricing](https://docs.tavily.com/documentation/api-credits)）、`timeout:45`（秒，官方范围 1–60，见 [Extract API](https://docs.tavily.com/documentation/api-reference/endpoint/extract) 的 `timeout`）。`mode=full` MUST NOT 发送 `query` / `chunks_per_source`，结果 `content_scope=full`；`mode=selected_chunks` SHALL 发送 `query` 与固定 `chunks_per_source:3`（官方范围 1–5，且仅在提供 `query` 时可用），结果 `content_scope=selected_chunks`。两种模式的 `coverage` 恒为 `unknown`（Tavily 不声明自身截断；其文档说明页面分块数不超过 `chunks_per_source` 时返回全文，但该事实不改变 `content_scope` 意图）。`raw_content` → `source.content`、`url` → `source.url`、`published_date` → `date`（请求 `include_published_date:true`）；Extract 响应没有标题字段，`source.title` SHALL 为 `""`；`site` 取 URL host；`authority` 为 null。HTTP 200 但 `results` 为空 / `raw_content` 为空 SHALL 返回 `web_empty_content`（`failed_results[].error` 可作脱敏后的 `provider_message`）；响应形状不合法 SHALL 返回 `web_provider_protocol_error`。Tavily 的 `fetch_modes` SHALL 声明 `[full, selected_chunks]`。

本地预检 SHALL 保持在 provider 阶段之前：目标 URL 仍走同一套 URL / DNS / redirect / 内容类型校验，通过后才交给 Tavily Extract；`fetched_by=provider`、`binding=url_submitted`、`final_url=null`（Lumir 无法验证 Tavily 内部的 DNS / redirect / final URL，MUST NOT 声称验证）。

错误与重试 SHALL 映射到既有 `WebErrorCode`：408 / 429 / 5xx 可重试、其余 4xx 不可重试（Tavily 400 / 401 / 432 套餐上限 / 433 Pay-As-You-Go 上限见官方错误说明：[Errors Code](https://help.tavily.com/articles/8645538886-understanding-http-errors)）；432 / 433 SHALL 归 `web_http_error`、保留真实 status 与脱敏后的 provider message，MUST NOT 自动重试。`Retry-After` 解析、250ms / 1s 退避、初次 + 2 次上限、attempt / 整次超时、取消与 `web_timeout` 语义沿用「Web 请求可靠性与计费边界」条。Tavily 计费口径 SHALL 在设置区与「查看详情」呈现：搜索 `basic` 每次 1 credit（`advanced` 2）、Extract `basic` 每 5 个成功 URL 1 credit（`advanced` 2）、每月免费 1,000 credits、Pay-As-You-Go $0.008 / credit；MUST NOT 声称某一次调用的精确 credit 数（取整与失败计费由 Tavily 侧决定，响应 `usage` 不在本版回读）。

权限 / 批准语义 MUST NOT 因后端切换改变：`web_search` subject 为 query、`web_fetch` subject 为 origin，判定顺序仍为 deny（`web_access.origin_deny`）> 既有硬层 > `web_access.approval`；不新增 allow 规则、批准缓存授权、批准类型或工具名，也不进入审查模型。`approval=ask` 时预览 SHALL 显示所选后端名（`DeepSeek` / `Tavily`）、完整 query / URL、双路外发事实与该后端计费口径；既有「批准闸呈现与决策后收敛」条中「DeepSeek 抓取的双路外发与计费说明」在 `backend=tavily` 时 SHALL 读作「Tavily 抓取的双路外发与计费说明」，其余判据（完整预览、无 Web 专用持久 allow）不变。

配置形状错误 SHALL fail closed 且局部：`backend` 非字符串 / 未知枚举、`tavily` 非对象、`api_key` 非字符串 SHALL 产生稳定 `web_access_config_invalid`，安全读数为 `enabled=false, approval=ask`，不注册工具、零请求、不解析后端；`providers` / `web_access.origin_deny` 与其它配置 SHALL 原样保留。修复写不得顺手清空 origin deny 或删除另一后端的 Key。

#### Scenario: 默认后端与切换

- **WHEN** `backend` 键缺席、DeepSeek provider 可用，模型执行一次 Search；随后用户切到 `backend=tavily` 并填 Tavily Key
- **THEN** 前者只向 DeepSeek 发请求；后者只向 Tavily 发请求并成功返回统一信封；切换不重置 `enabled` / `approval` / origin deny / 历史

#### Scenario: 缺 Tavily Key fail closed 且不回落

- **WHEN** `backend=tavily`、Tavily Key 为空，配置里同时有可用 DeepSeek provider
- **THEN** 返回 `web_provider_unconfigured`、`provider=null`、`attempts=0`，零 Tavily 请求、零 DeepSeek 请求；MUST NOT 自动改选 DeepSeek

#### Scenario: Search 的字段映射与空结果

- **WHEN** `backend=tavily`、`need_content=false` 与 `need_content=true` 各执行一次 Search；另一次 Tavily 返回空 `results`
- **THEN** 前者 body 的 `include_raw_content=false`、后者为 `"markdown"`；结果的 title / url / snippet / date 来自对应字段，`raw_content` 只在后者进入 content；空 results 为 `ok:true, results:[]` 且不重试

#### Scenario: Fetch 两种模式与失败形态

- **WHEN** `backend=tavily` 分别执行 `mode=full`、`mode=selected_chunks`（带 query），以及 Tavily 返回空 `raw_content` / 只有 `failed_results`
- **THEN** 前两者 body 分别不含 / 含 `query` 与 `chunks_per_source:3`，证据形态分别为 `full` / `selected_chunks` 且 `coverage=unknown`、标题为 `""`；后两者返回 `web_empty_content`，错误信息不含 Key

#### Scenario: Key 只进 Authorization

- **WHEN** `backend=tavily` 执行 Search / Extract，并以 canary Key 构造 provider 与目标站的错误回显
- **THEN** 真实 socket 只在 `Authorization: Bearer …` 看到 Key；URL / body / 批准卡 / 日志 / panel / JSONL / wire / 错误 / 测试输出均无 canary，只可能出现 `[REDACTED]`

#### Scenario: 计费口径可见且不伪造精确数

- **WHEN** 用户在设置区查看 Tavily 后端，或展开一次 Tavily 调用的「查看详情」
- **THEN** 可见「搜索 basic 1 credit / advanced 2；Extract 每 5 个成功 URL 1 credit；每月免费 1,000；Pay-As-You-Go $0.008 / credit」的口径；不显示某次调用一个精确 credit 数

#### Scenario: 非法后端配置 fail closed 且局部

- **WHEN** `web_access` 依次出现 `backend:"tavily-plus"`、`tavily: "on"`、`tavily.api_key: 42`
- **THEN** 每种都产生 `web_access_config_invalid`，安全读数为 enabled=false / ask，不注册、零请求；providers / web_access.origin_deny 与另一后端 Key 原样保留
