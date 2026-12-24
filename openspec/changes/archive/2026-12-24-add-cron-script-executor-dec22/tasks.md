# Tasks: add-cron-script-executor-dec22

> 节点 1：Alex 2026-12-22 的两项裁决与 2026-12-24 网络口径裁决已并入（脚本放 `.lumir/scripts/` + 写保护名单；批准卡改成批准能力清单、运行时由沙箱按声明强制；脚本能联网、`net_hosts` 非空仅声明用途不是白名单）。
> 依赖 `add-cron-task-visibility-dec20` 先归档——它已于 2026-12-23 归档（对 cron 四条 requirement 的 MODIFIED 以归档后的 living 现行正文为基）；
> 跨 vault 后台运行已归档，脚本任务直接复用该能力；运行记录保留跨库显示名和场景。

## 0. 实现前探针（已于 2026-12-23 完成，结论已写回设计 / ADR / 本 tasks）

- [x] 0.1 探针一（可写根收窄）：**已核实可行**。`(allow file-write* (subpath 声明目录))` 且不追加临时目录即可（`render_strict` 加「不放开临时目录」开关）；声明目录之外（含 `/tmp`、`/var/tmp`、`$TMPDIR`、vault 根下其他目录、其他 vault、vault 外）的写入全部以权限错误失败；`.git` 只读、`.lumir/` 只读与 deny 块在收窄后仍盖过可写根。探针报告 `.local/probes/cron-script-policy-dec23/report.md`
- [x] 0.2 探针二（按主机限制联网）：**已核实不可行，且更强**——Seatbelt 网络过滤器主机段只接受 `*` 或 `localhost`、port 必填，任意 IP / CIDR / 主机名都被编译拒绝，不存在 `(remote host ...)` 键。第一版口径：非空 `net_hosts` 仅主动出站、不受限制（仅声明用途、不是白名单、批准卡醒目风险确认），空 `net_hosts` 网络关闭。探针报告 `.local/probes/cron-script-policy-dec23/report.md`；离线 loopback 与仅出站已在实现分支实测（`script_offline_cannot_reach_loopback_but_approved_can` 等，66 passed/0 failed，证据 `.local/missions/cron-script-network-dec24/report.md`），真实网站外联、TLS 握手与真实入站监听仍未实测。
- [x] 0.3 两项探针结论已写回 `design.md` §5 / §11、ADR 0016 第 6 节与本 tasks；第一版口径取「网络两档」（见 3.3），不取「按主机白名单」

> **2026-12-24 本地整合读数（非归档）**：实现与单测勾选不代表已发布或原生场景通过。证据在主仓 `.local/missions/cron-rejoin-dec24/`。
> 合入主线补验前（`9169cadc`）的 `approval-final-quick.log`：`GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`，退出码 0。`ui-integrated-recheck.log`：28 条 headless 行为检查通过。
> `turn-approval-replay.log` 另验真实批准流程转交 revision（替身端口）；`script-loopback.log` 与 `script-folder-green.log` 含真实沙箱下脚本创建、回环联网、改为离线和重载后重新扩权拒发。未以回环代替公网或真实用户数据。
> 启动器成功创建时登记在途，定时运行写入去重水位；若启动器明确报告脚本未能发起，则恢复该次运行之前的水位。未发起时只在后续拉取重新评估，同一时刻不反复发相同拒绝通知。
> 新增验收场景已通过静态检查，已完成本批保留的两项真人批准实测，其他组合不声明套件 PASS。批准卡和任务面板排版已确认，状态图标按工具调用配色调整，见 5.5。

## 1. 配置与校验

- [x] 1.1 `CronTask` 增加 `executor` / `script` / `interpreter` / `script_args` / `timeout` / `write_dirs` / `net_hosts` 七字段；`prompt` 在 `executor = script` 时改为可选；ts-rs 重导出 `src/bindings/**`（脚本内容指纹不在任务配置里，进独立授权记录 `cron-script-approvals.json`）
- [x] 1.2 单条任务校验加脚本字段口径（与装载期同一实现、同一文案）：`script` 必须是扁平文件名（非空、最多 128 个 UTF-8 字节、不以 `.` 开头、不含空白、控制字符、路径分隔符或 `..`）、任务表内唯一（重名丢弃后项 + warning）；`write_dirs` 与 `net_hosts` 必填（缺任一丢项 + warning）、`write_dirs` 每项必须是目标 vault 内的相对路径（不以 `/` 开头、不含 `..`、非空串），形状非法丢项；`interpreter` 与 `timeout` 闭集合外回落缺省 + warning；agent 任务带脚本字段丢项
- [x] 1.3 单测：七字段各自的口径各一条；`write_dirs` / `net_hosts` 缺失丢项；agent 任务带脚本字段丢项且 warning 点名；`prompt` 在脚本任务下缺省不丢项；`script` 重名丢后项

## 2. 脚本存放、写入通道与写保护名单

- [x] 2.1 脚本写入通道：`cron_task_create`（脚本任务）与 `cron_task_confirm_script` 采纳后，由 Lumir 进程以「读—改—写 + 临时文件原子替换」写入 `<目标 vault>/.lumir/scripts/<script>`（目录不存在时创建），并由 Lumir 计算 `script_sha256` 写入独立授权记录 `cron-script-approvals.json`；并发写与既有配置写锁同源
- [x] 2.2 `.lumir/scripts/` 加入 agent 写保护名单：扩展 `policy::is_policy_file_or_ancestor`（`policy.rs:1107`，今天只匹配 `.lumir/permissions.json` 与 `.lumir` 本身）或在 `fs_io::gate_policy_file_for_agent` 处加同一判定，四件写类工具的目标与目的地都返回 `policy_file_protected`；读类工具不受影响
- [x] 2.3 `cron_task_remove` 删除任务时一并删除 `.lumir/scripts/<script>` 并撤销 `cron-script-approvals.json` 里该任务的授权记录（防同 id 继承）；任务被装载期丢弃时不动脚本文件，但使该任务的授权记录失效（防同 id 重新添加时继承旧授权）
- [x] 2.4 单测：四件写类工具对 `.lumir/scripts/x.sh`（含大小写变体与符号链接形态）全部返回 `policy_file_protected`、文件不变；`vault_read` 照常可读；删除任务后脚本文件消失
- [x] 2.5 不为 `.lumir/scripts/` 新增缺省忽略规则、也不做隐藏开关（Alex 2026-12-22 裁决：脚本文件照常出现在文件树、`vault_list` 与 `vault_search` 里）；单测或验收场景断言脚本文件在 `vault_list` 结果里可见
- [x] 2.6 独立授权记录 `cron-script-approvals.json`（Lumir 隔离配置根下，与 `cron-state.json` 同级）：仅由宿主确认 / 撤销通道原子写入，MUST NOT 由 agent、脚本或手改任务配置生成；每条记录以任务 id 为键，只存必要确认字段（任务 id、目标 vault 稳定 id 与规范化根、脚本相对文件名及正文指纹、解释器与参数、实际可写根、实际网络档 `offline` / `outbound_unrestricted`、批准卡授权版本），MUST NOT 存脚本正文或模型输出；授权记录及其字段 MUST NOT 出现在 `cron-state.json`、日志或通知里

## 3. 脚本执行者

- [x] 3.1 脚本运行器：构造目标 vault 的运行上下文 + argv `[interpreter, .lumir/scripts/<script>, ...script_args]` + 任务声明的 `timeout` + **按 `write_dirs` 收窄过的沙箱 spec**，直接调 `cli_run_sandboxed_notify`（不经 turn 的工具调度）；与模型复用同一目标根与可派发性检查，脚本不装配模型会话（见 design「与跨 vault change 的关系」）
- [x] 3.2 判定短路：运行前只跑 `command_rules::evaluate` 的 `forbid` 判定（命中即拒绝），不调用 `decide_layers`、不调审查模型、不进批准闸；MUST NOT 接受 `escalate`
- [x] 3.3 能力清单强制：可写根 = `write_dirs`（canonicalize 后必须在目标 vault 内，越界声明按非法项已在装载期丢弃）；网络两档——非空 `net_hosts` 按最小权限发射 `(allow network-outbound)`（仅主动出站、不受限制、仅声明用途，不发射 `(allow network-inbound)`），空 `net_hosts` 不发射网络放行规则、网络关闭；离线 loopback 与仅出站已在实现分支实测（见 0.2），真实网站外联 / TLS / 入站仍未实测；网络关闭时 MUST NOT 静默放行，无法强制时复用 `sandbox_unavailable` 并给清晰原因；授权凭据落在独立授权记录 `cron-script-approvals.json`（`script_sha256` 由 Lumir 从确认的 `script_body` 计算），仅由宿主确认通道写入，`net_hosts` 非空但无有效确认不得发起、禁止据主机名自动加权；沙箱级别非 `strict` 时不发起运行（跳过 + 归类 `sandbox_level_unsupported` + 人话）
- [x] 3.4 运行时授权校验：先按任务 id 取授权记录并与当前配置意图逐项比对——授权记录缺失 / 损坏 / 当前意图相对授权记录扩或混合扩缩（vault 稳定 id / 脚本文件名 / 解释器 / 参数 / 写根 / 网络档任一扩或变更）⇒ `approval_required_for_script`；纯收窄（同任务 id、同脚本、解释器与参数不变，写目录按真实规范化子目录覆盖、网络按 `offline` ⊂ `outbound_unrestricted`）在加载 / 重载时由宿主先在写锁内原子收窄授权记录并持久化，持久化失败 ⇒ 不运行、重启不可恢复更宽权限；正文变化用 `fs_io::file_revision` 与授权记录里的确认指纹比对 ⇒ `fingerprint_mismatch`（两者分开）。不一致 ⇒ 不发起、不写 `last_fired`；脚本不存在 / 不可读各一条归类
- [x] 3.5 单测（`cargo test`）：三档下脚本运行零审查调用、零批准请求；`forbid` 命中拒绝；指纹不符跳过且不写 `last_fired`；重新确认后恢复运行；非 `strict` 级别跳过
- [x] 3.6 沙箱用例（macOS 真实 `sandbox-exec`，进 `cargo test`）：脚本读 deny 路径、写 `.lumir/`（含写自己的脚本文件）、写其他已登记 vault、写 Lumir 配置目录、写 `write_dirs` 之外的 vault 目录、写临时目录，全部以权限错误失败；沙箱不可用时命令不执行
      → 沙箱真实用例 `script_sandbox_writes_only_declared_dirs_and_keeps_protections`、运行器 `runner_protects_the_config_directory_and_requires_a_working_sandbox` 等。配置拒写 / 未装配时禁止启动的反例与恢复读数：`script-config-control.log`、`script-launch-control.log`、`sandbox-config-post-control.log`。

## 4. 记录、超时与失败收口

- [x] 4.1 脚本运行写进 living「运行记录」条的同一 `runs` 段（本 change 对该条写 MODIFIED）：会话标识为空，失败归类并入该条已有的「失败归类」字段（两级：步骤 `start` / `run` + 原因码），额外记退出码、耗时、脚本指纹与当次生效的能力清单（vault 相对路径）；MUST NOT 记 stdout / stderr、脚本全文、vault 绝对路径
- [x] 4.2 失败归类两级映射（步骤 `run`「脚本执行」：`exit_nonzero` / `timeout` / `write_out_of_scope`；步骤 `start`「未发起」：`sandbox_unavailable` / `policy_invalid` / `script_missing` / `script_unreadable` / `fingerprint_mismatch`（正文变化）/ `approval_required_for_script`（授权缺失 / 扩或混合扩缩）/ `forbidden` / `sandbox_level_unsupported` / `vault_unavailable`→复用现行原因码 `vault`）与 `last_fired` 口径（定时运行到达终态写、当日不自动重试；未发起类不写、下一次拉取重新评估，同一时刻同一拒绝不反复投递）；终态一律 `failed`，不新增终态档
- [x] 4.3 越界写入：从 `cli_run` 结果里已有的「被拒路径」提示识别写越界，归类 `write_out_of_scope` 并在面板「今天」时间线的失败行（带「看原因」）显示被拒路径（vault 内显示相对路径，vault 外只显示「目标 vault 之外」，不落绝对路径）；识别不出时按退出码收口
- [x] 4.4 超时：沿用整次调用截止时间 + 进程组清理，缺省 60 秒，任务可声明 1–1800 秒；超时按 `timeout` 归类收口
- [x] 4.5 输出只进诊断通道：不落 `cron-state.json`、不落会话留存、不进模型上下文
- [x] 4.6 无会话口径（写进本 change 对「立即运行」与「通知的投递与点击唤起」的 MODIFIED）：`run-then-notify` 结果通知点击只唤起窗口并打开任务列表（不恢复会话、不重新运行）；面板「立即运行」对脚本任务直接执行脚本（守在途互斥、不读写 `last_fired`、来源记 `manual`）
- [x] 4.7 单测：每条归类各一条终态断言（终态一律 `failed`，步骤 / 原因按两级映射）；未发起类不写 `last_fired`；记录里 grep 不到脚本输出 / 全文 / 绝对路径

## 5. 批准卡与面板

- [x] 5.1 批准卡四项：能力清单（可写目录 + 网络主机，逐项标注运行时是否被强制；`net_hosts` 非空时醒目写明「网络不受限制：脚本可访问任意主机」与「对可读数据的外发风险」）、agent 的人话说明（带固定标注「仅供理解，不是保证」）、必审清单静态扫描标出的敏感命令（仅提示，不阻断确认）、脚本全文默认折叠可展开；无次级动作；判定依据用 `cron_change` 并写明「批准的是能力清单」；`net_hosts` 从空变非空时以「离线 → 不受限出站及外发风险」为批准对象、不是「新增主机」
- [x] 5.2 重新确认的批准对象：能力清单不变 ⇒ 批准对象是内容变更（一次确认）；实际权限扩大（含混合扩缩）⇒ 批准对象是新增的能力；纯收窄时宿主先原子收窄并持久化授权记录，失败则不运行，无需重新批准
- [x] 5.3 批准请求事件与 `harness_state` 快照同源下发能力清单、agent 说明、扫描结果与脚本全文；前端不自己读盘；决策后按既有口径收敛为终态记录（预览默认折叠、可展开回看）
- [x] 5.4 任务面板：脚本任务的行与运行记录显示「脚本」标记、退出码、耗时与失败归类的人话标签；越界写入进入「今天」时间线的失败行（带「看原因」）；文案表补中 / 英条目（含脚本原因码的人话）
- [x] 5.5 若卡片或任务行排版有变化：补视觉场景并按仓内纪律处理基线（没有原型核对过的视觉变化，`--update` 前截图交 Alex 过目）
      → 2026-12-24 Alex 过目排版，要求勾叉沿用 harness 工具调用的主题配色。浅色 / 深色使用各自的成功与失败色，墨水屏同为黑色。
      三主题下直接比较两处实际 SVG 路径的描边色和形状；修前断言判红，修后通过。新增批准卡、确认预览、任务详情和菜单四张元素基线；更新八张含勾叉的既有截图。

## 6. AI 入口

- [x] 6.1 `cron_task_create` 增加 `executor` / `script` / `script_body` / `interpreter` / `script_args` / `timeout` 与能力声明 `write_dirs` / `net_hosts`；`executor = script` 时 `prompt` 不必填、`script` / `script_body` / `write_dirs` / `net_hosts` 必填；`script_sha256` 由 Lumir 从确认的 `script_body` 计算并写入独立授权记录 `cron-script-approvals.json`，MUST NOT 由模型提交、MUST NOT 写进任务配置
- [x] 6.2 新增 `cron_task_confirm_script`（取 `id`，可带新的 `script_body` 与新的能力清单；只更新脚本文件、指纹与能力清单，不改其他字段；仍走人的批准闸）
- [x] 6.3 `cron_task_list` 回执补执行者、脚本与能力清单摘要；五件调度工具的交互路径注册与无人值守拒绝口径同步
- [x] 6.4 「定时任务」固定段（`src-tauri/src/harness/prompts/cron-reference.md`）补脚本任务的使用纪律：能力清单是批准对象、脚本必须自包含、批准卡折叠展示全文、改动后需重新确认、脚本不调模型、`net_hosts` 非空即网络不受限制（仅主动出站、可访问任意主机、仅声明用途不是白名单、禁止据主机名自动加权）
- [x] 6.5 重新生成 `lumir` skill（`scripts/gen-lumir-skill.mjs`）并 `--check`

## 7. 验收

> **本批验收裁决（2026-12-24，Alex 原话「B」）**：不调整产品权限或长期验收规则。重复的人工组合改用自动化、实机批准前观察和非授权拒发对照，明确标注未验与例外，不能当作整场原生 PASS。
> 本批真实审批由用户在隔离副本中完成，不代批、不预写授权；未完成下列两项不得合入脚本。

- [x] 7.1 新增或更新验收场景：脚本任务 `run-then-notify` 一条（含结果通知点击只开任务列表）、`silent-run` 一条、指纹不符一条（含重新确认后恢复）、越界写入一条（失败出现在「今天」时间线的失败行）、授权不符一条（手改配置 `[]` → `[x]` 或改解释器 / 参数 / 写目录，`approval_required_for_script`）、纯收窄一条（缩目录 / 缩网络 → 宿主原子收窄授权记录并持久化、无需重新确认）、缩后再放大一条（已撤回范围不可借旧值恢复、`approval_required_for_script`）、收窄持久化失败一条（不运行）；场景文件随实现同 PR
- [x] 7.2 **全量回扫既有验收场景里对权限闸与档位的期望**：本 change 让脚本执行者绕过越界动作的档位分路，凡断言「命中必审规则的命令在 `ask` / `review` 档进闸或被拒」的场景逐条核对——模型发起的 `cli_run` 行为不变，脚本运行的场景期望按新口径改准；不得只新增场景
- [x] 7.3 回扫既有 cron 场景（通知标题、运行记录字段闭集合、立即运行落交互槽位）与既有「写工具不能改策略文件」类场景（`.lumir/scripts/` 的新保护不得让既有断言假绿或假红）
      → 7.2 / 7.3 逐类判据与保留旧期望的原因见 `scripts/acceptance/README.md`「脚本任务场景」的「既有场景回扫」。这是静态核对，并非原生复跑。
- [x] 7.4 `scripts/gate.sh all` 全绿；`node scripts/acceptance/run.mjs` 新场景 PASS；冷启动读数对照 <300ms 未退化
      → 全档非全绿：内存 282.03 MB 超 250 MB 按既有例外记录；冷启动 129.40 ms 满足 <300 ms，缺少历史基线不声明相对未退化。按本批 B，以 7.6 / 7.7 的真机验证与自动化证据结案，不声明整批套件 PASS。
      → 依上方 B，本批原生放行必须满足 7.6 与 7.7。其他用例按实际核实程度分列，不授予运行豁免。
- [x] 7.5 在 `proposal.md` 节点 2 块记录归档前五要件读数

- [x] 7.6 **真人批准 · 离线**：在隔离副本查看离线权限并由用户采纳。真实执行后核对声明目录中的合成文字、终态、退出码和授权网络档；不把仅有预览或点击当成运行成功。
      → 已核：退出 0、22 毫秒、标记文件内容正确。见主仓 `.local/acceptance/cron-live-b-2152/offline-evidence.json`。
- [x] 7.7 **真人批准 · 联网**：用户确认不受限出站风险后，脚本只连接本机回环测试服务。核对固定回复文件、服务端连接事件、任务终态和退出码；不以该证据声称真实公网、TLS 或逐站白名单已验证。
      → 已核：退出 0、27 毫秒、收到本机固定回复，服务端恰好一次连接。见同目录 `b-result.json` 与 `connections.jsonl`。
