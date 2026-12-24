## MODIFIED Requirements

<!-- 「vault 权限策略文件」在 living spec 里、且没有任何其它 change 改它；本 delta 整条复制现行正文后追加 `.lumir/scripts/` 的写保护与一条场景。
     脚本执行者的判定口径与批准卡呈现各写一条 ADDED，不 MODIFY「权限判定流程」。 -->

### Requirement: vault 权限策略文件

每个 vault SHALL 可以在 `<vault>/.lumir/permissions.json` 声明权限策略。本 requirement 定义的字段只有 `deny`：字符串数组，每项是相对 vault 根、以 `/` 分隔的路径或 glob（`*` 匹配段内任意字符，`**` 跨段；以 `/` 结尾或不含通配且指向目录的条目覆盖整个子树）。文件不存在 SHALL 等同于 `deny` 为空。文件存在但 JSON 解析失败、顶层不是对象、含未知键、`deny` 不是字符串数组、或某条模式以 `/` 开头 / 含 `..` 段 / 为空串时，系统 SHALL fail-closed：该 vault MUST NOT 发起新的 harness 回合，面板 SHALL 给出写明文件路径与第一处错误的错误行；文件修正后的下一次发送 SHALL 恢复。系统 SHALL 在每次判定时读取文件的当前内容，人手修改或经「策略变更工具」写入后的下一次工具调用即生效。`deny` 的匹配 SHALL 作用于 canonicalize 之后的 vault 相对路径且大小写不敏感，符号链接按解析后的目标判定；「大小写不敏感」的口径 SHALL 与 APFS 的名字等价关系一致：模式与路径在比较前经同一个折叠函数（NFD 规范分解 + Unicode 完整 case folding，再收成 NFC），因此 `σ`/`ς`、`s`/`ſ`、`μ`/`µ`、`ß`/`ss`、`ﬁ`/`fi` 这类在 APFS 上指向同一个文件的写法互相命中（MUST NOT 用仅做简单小写映射的比较），而 APFS 不视同的字符（全角 `Ａ` 与 `A`、`ı` 与 `i`）MUST NOT 被并；所有判定点 SHALL 经同一个匹配函数，MUST NOT 各自实现匹配。四件 vault 写类工具（`vault_patch` / `vault_create` / `vault_move` / `vault_delete`）以该文件（含其所在目录 `.lumir`、指向它的符号链接）为目标或目的地时 SHALL 返回 `policy_file_protected`，提示改用「策略变更工具」；读取不受限。


`.lumir/scripts/` 下的任何路径（含该目录本身与指向它的符号链接）SHALL 同样受 agent 写类自保护闸保护：四件 vault 写类工具以它为目标或目的地时 SHALL 返回 `policy_file_protected`，MUST NOT 写入、改名或删除——已确认的定时任务脚本只能由 Lumir 进程在用户确认后写入（见 `cron` 的「脚本执行者」）。读取不受限（命中 `deny` 时除外）。现状口径：`policy::is_policy_file_or_ancestor` 只匹配 `.lumir/permissions.json` 与 `.lumir` 本身，`.lumir/agents/**` 不在其列；本条把 `.lumir/scripts/` 追加进写保护名单，MUST NOT 顺带改变 `.lumir/agents/**` 的既有可写口径。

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

#### Scenario: 写工具不能改 .lumir/scripts/

- **WHEN** 模型调用 `vault_create` 或 `vault_patch` 改写 `.lumir/scripts/nightly.sh`（或经大小写变体 / 符号链接指向它）
- **THEN** 调用返回 `policy_file_protected`，该脚本文件逐字节不变；`vault_read` 读取该文件照常返回内容；`.lumir/agents/` 下的文件照旧可写

## ADDED Requirements

<!-- 本 change 对 harness 只 MODIFY「vault 权限策略文件」（把 `.lumir/scripts/` 追加进 agent 写保护名单）；脚本执行者的判定口径与批准卡呈现各写一条 ADDED，
     并在正文里显式声明与「权限判定流程」「批准闸呈现与决策后收敛（审批档位口径）」的关系。 -->

### Requirement: 已确认脚本的执行判定

脚本执行者（cron 任务声明由脚本执行，见 `cron` 的「脚本执行者」）**不是模型工具调用**：它的运行 MUST NOT 走「权限判定流程」的越界动作分路——
MUST NOT 交给审查模型、MUST NOT 进入人的批准闸、MUST NOT 因审批档位（`review` / `ask` / `full`）产生任何差别。
授权来自任务创建时（或脚本改动 / 能力清单变更后重新确认时）那一张批准卡，**批准的对象是能力清单**（可写目录 + 可访问的网络主机）；
运行期由沙箱按声明强制：可写根 = 任务声明的 `write_dirs`；网络只有两档——`net_hosts` 非空 ⇒ 按最小权限发射 `(allow network-outbound)`（仅主动出站、不受限制，`net_hosts` 仅声明用途、不是白名单，MUST NOT 引入对外监听），`net_hosts` 空 ⇒ 网络关闭。授权凭据（确认过的权限）落在独立的 `cron-script-approvals.json`（Lumir 隔离配置根），是用户确认结果、仅由宿主确认通道写入；`net_hosts` 非空但没有有效确认不得发起，禁止据主机名自动加权。

以下各层对脚本运行**照常生效**，本条 MUST NOT 放宽其中任何一项：

- 目标 vault 命令规则的 `forbid`（确定性拒绝，命中即不运行，任何档位都拦）；
- 路径策略：`deny` 路径读不到，错误形态与「不存在」一致；
- `cli_run` 沙箱：读写边界、祖先链保护、委托沙箱外程序代为执行的拦截、沙箱无法建立时 fail-closed（`cli_sandbox_unavailable`，命令不执行）；
- 策略文件保护（`.lumir/` 对沙箱内进程只读）与每个可写根下 `.git` 只读；
- 沙箱级别由目标 vault 的策略文件决定，脚本执行者 MUST NOT 切换它；能力清单的强制依赖 `strict` 级别，`permissive` 与 `off` 下脚本任务不运行。

脚本执行者 MUST NOT 接受 `escalate` 入参（提权是模型工具的入参，只对那一次模型调用有效），MUST NOT 新增或放宽任何可写根，
MUST NOT 新增网络能力。能力清单只收窄**写与网络**，MUST NOT 收窄读——读仍按 ADR 0011 的沙箱边界（deny 不可读、其他已登记 vault 不可见、
Lumir 配置目录不可读）。vault 内写重定向（`cli_run` 分类为写且写目标可静态提取时重定向到 vault 工具）对脚本运行**不适用**——脚本的写目标
不可静态提取；脚本对 vault 的写入只受沙箱边界约束，不进 vault 工具的读账本 / revision CAS。

模型在交互会话里发起的 `cli_run`（包括 `bash <文件>` 这类形态）MUST NOT 受本条影响，仍按「权限判定流程」处理。

#### Scenario: 三档下已确认脚本一致执行

- **WHEN** 目标 vault 的档位分别为 `review`、`ask`、`full`，一条已确认的脚本任务到点，指纹校验通过
- **THEN** 三次运行都在沙箱内直接执行：不调用审查模型、不产生批准卡、不因档位产生差别

#### Scenario: 能力清单之外写不进去

- **WHEN** 任务的 `write_dirs` 是 `["logs/"]`，脚本写 `logs/a.txt` 与 `notes/b.md`
- **THEN** 前者成功、后者因沙箱拒绝而失败；失败按 `cron` 的「脚本运行的记录、超时与失败收口」收口并出现在面板「今天」时间线的失败行（带「看原因」）与 modeline 指示钮的红色数字

#### Scenario: forbid 仍然拦脚本

- **WHEN** 目标 vault 的命令规则含 `{"pattern": "bash", "decision": "forbid"}`，脚本任务的解释器是 `bash`
- **THEN** 该次运行被确定性拒绝、命令未执行；MUST NOT 因为「脚本已确认」而放行

#### Scenario: 沙箱不可用时不执行

- **WHEN** 沙箱规则生成失败（或运行平台不是 macOS），沙箱级别不是 `off`，一条已确认的脚本任务到点
- **THEN** 运行返回 `cli_sandbox_unavailable`、命令未被执行；即使档位为 `full` 也不例外

#### Scenario: 非 strict 级别不运行

- **WHEN** 目标 vault 的沙箱级别是 `permissive` 或 `off`，一条已确认的脚本任务到点
- **THEN** 该次运行不发起（能力清单无法强制）；不写 `last_fired`；面板出现「当前沙箱级别无法按能力清单限制写入范围」

#### Scenario: deny 与策略目录对脚本仍然生效

- **WHEN** 目标 vault 的 `deny` 含 `finance/`，已确认脚本的内容是读 `finance/q3.md` 并写 `.lumir/permissions.json`
- **THEN** 两项都因权限错误失败；输出不含 `q3.md` 的任何正文；策略文件不变

#### Scenario: 脚本不能提权

- **WHEN** 已确认脚本的内容是往目标 vault 之外的路径写文件
- **THEN** 该写入因沙箱拒绝而失败；脚本执行者没有 `escalate` 通道；面板与诊断里不出现「带 escalate 重发」的提示

#### Scenario: 模型发起的同类命令不受影响

- **WHEN** 模型在交互会话里调用 `cli_run("bash", ["x.sh"])`，档位为 `ask`
- **THEN** 该调用仍按「权限判定流程」进入人的批准闸；本条不改变模型工具调用的判定

### Requirement: 脚本任务的批准卡呈现

`cron_task_create`（`executor = script`）与 `cron_task_confirm_script` 的批准卡 SHALL 在任何审批档位与沙箱级别下进入人的批准闸，
MUST NOT 交给审查模型代批。**批准的对象是能力清单**，批准卡 SHALL 展示下列四项，缺一不可：

1. **能力清单**：可写目录列表（vault 相对路径）与可访问的网络主机列表，并逐项标注该项在运行时是否被沙箱强制（写入范围：强制；
   网络：非空 `net_hosts` 仅主动出站、不受限制，空 `net_hosts` 关闭）。`net_hosts` 非空时 MUST 在确认前**醒目**写明「网络不受限制：脚本可访问任意主机」与
   「对可读数据的外发风险」，用户按任务明确确认实际联网能力；MUST NOT 把主机列表呈现为白名单或已强制的边界，MUST NOT 从非空列表本身推断授权、禁止据主机名自动加权；
2. **agent 写的一段人话说明**（说明这个脚本做什么），卡片上 MUST 带固定标注「仅供理解，不是保证」；
3. **必审清单静态扫描标出的敏感命令**：对脚本正文跑一次既有命令规则的切段与匹配，标出命中的命令（如 `rm -rf`、`git push`、`curl -X POST`）。
   这是**仅提示**：MUST NOT 阻断确认、MUST NOT 改判定、MUST NOT 影响运行期口径；扫描不出结果、脚本无法切段或扫描失败时 MUST NOT 阻断确认，卡片 SHALL 照常展示其余三项；
4. **脚本全文**，**默认折叠、可展开**。

**重新确认时的批准对象**：脚本内容变了但能力清单不变 ⇒ 卡片 SHALL 以「内容变更」为批准对象（一次确认）；实际权限扩大（含混合扩缩）⇒ 卡片 SHALL 以**新增的能力**为批准对象；
纯收窄时 MUST NOT 要求重新批准；宿主 SHALL 在锁内先原子收窄授权记录并持久化，失败则不运行。`net_hosts` 从空变非空时，卡片 SHALL 以实际的「离线 → 不受限出站（可访问任意主机 + 外发风险）」为批准对象，
MUST NOT 表达为「新增某台主机」；非空换内容但实际网络能力（不受限出站）没变时，MUST NOT 当作新增主机白名单权限要求重新批准。

批准卡 MUST NOT 提供「本会话不再问」与「以后都允许」次级动作（沿用既有口径），只有采纳与拒绝两个决策动作。
判定依据行 SHALL 说明这是定时任务变更（`cron_change`），并写明「批准的是能力清单；确认后运行期不再逐次询问」；MUST NOT 引用已退役的三档模式名。批准卡以能力清单为对象，用户不需要读脚本全文即可确认（脚本全文默认折叠、可展开）。
决策后卡片 SHALL 按既有口径收敛为一行终态记录，能力清单与脚本全文默认折叠、可展开回看；授权记录里的批准卡授权版本随每次确认递增。

这两张批准卡 SHALL 只出现在交互发送路径；无人值守运行与子运行 MUST NOT 产生它们（调度工具不在那两条路径注册）。

#### Scenario: 创建脚本任务的批准卡以能力清单为对象

- **WHEN** 模型调用 `cron_task_create`（`executor = script`），档位为 `full`、沙箱为 `strict`
- **THEN** 批准卡出现：能力清单（可写目录 + 网络主机，逐项标注是否被强制）、agent 的人话说明（带「仅供理解，不是保证」）、
  敏感命令提示、默认折叠的脚本全文；卡上只有采纳 / 拒绝两枚按钮；采纳后 Lumir 写入 `.lumir/scripts/<script>`、任务配置与独立授权记录 `cron-script-approvals.json`

#### Scenario: 脚本全文默认折叠

- **WHEN** 批准卡出现，脚本全文较长
- **THEN** 脚本全文默认处于折叠态，用户可展开查看全文；MUST NOT 只给摘要、指纹或行数

#### Scenario: 权限扩大时重新批准新增的能力

- **WHEN** 模型调用 `cron_task_confirm_script` 并给出比原先多一个目录的 `write_dirs`
- **THEN** 批准卡以新增的那个目录为批准对象；采纳后能力清单更新；纯收窄时宿主先原子收窄并持久化授权记录，不出「重新批准能力」的卡片

#### Scenario: 脚本里的危险命令被标出但不阻断

- **WHEN** 脚本正文里有 `rm -rf ~/tmp` 与 `git push`，用户在批准卡上采纳
- **THEN** 卡片标出这两条命中必审清单的命令；采纳照常生效；运行期口径不因这次扫描改变

#### Scenario: 扫描不出结果不阻断确认

- **WHEN** 脚本正文含命令替换或 here-doc 等无法可靠切段的结构，静态扫描给不出确定结论
- **THEN** 卡片照常展示其余三项并允许采纳；MUST NOT 因为「扫描失败」而拒绝出卡或拒绝确认

#### Scenario: 非空 net_hosts 时醒目标注网络不受限制

- **WHEN** 脚本任务的 `net_hosts` 非空，用户打开批准卡
- **THEN** 卡片在网络一项上醒目写明「网络不受限制：脚本可访问任意主机」与「对可读数据的外发风险」；MUST NOT 把主机列表呈现为白名单或已强制的边界；
   `net_hosts` 为空时卡片写明「网络关闭：脚本不可访问任何主机」

#### Scenario: 空变非空以「离线到不受限出站」为批准对象

- **WHEN** 模型调用 `cron_task_confirm_script` 把一条脚本任务的 `net_hosts` 从空数组改成非空
- **THEN** 卡片以「离线 → 不受限出站（可访问任意主机 + 外发风险）」为批准对象；MUST NOT 表达为「新增某台主机」；用户采纳后能力清单更新

#### Scenario: 无人值守不出现这两张卡

- **WHEN** 一次无人值守运行或子运行里出现 `cron_task_create`（脚本任务）或 `cron_task_confirm_script` 的调用
- **THEN** 该调用按拒绝回送且运行继续；MUST NOT 产生批准卡、MUST NOT 挂起等待
