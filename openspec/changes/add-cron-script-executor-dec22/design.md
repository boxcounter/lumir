# Design: add-cron-script-executor-dec22

## 1. 数据形状

任务配置（`[cron].tasks[]`）新增七个字段，只在 `executor = script` 时有意义（脚本内容指纹不在配置里，见 §2 的独立授权记录）：

| 字段 | 形状 | 缺省 | 说明 |
|---|---|---|---|
| `executor` | `"agent"` / `"script"` | `agent` | 执行者；闭集合外回落缺省 + warning |
| `script` | 文件名（扁平） | 无（`script` 时必填） | 落在 `.lumir/scripts/` 下；非空、最多 128 个 UTF-8 字节、不以 `.` 开头、不含空白、控制字符、路径分隔符或 `..`；任务表内唯一 |
| `interpreter` | `bash` / `sh` / `zsh` / `python3` / `node` | `bash` | 闭集合外回落缺省 + warning |
| `script_args` | 字符串数组 | `[]` | 传给脚本的参数 |
| `timeout` | 整数秒，1–1800 | `60` | 整次调用截止时间 |
| `write_dirs` | vault 相对路径数组 | 无（`script` 时必填，可为空数组） | 能力清单：可写目录（意图），必须在目标 vault 内 |
| `net_hosts` | 主机名数组 | 无（`script` 时必填，可为空数组） | 能力清单：可访问的网络主机（意图） |

`prompt` 在 `executor = script` 时不必填（给了也不解析、不送模型）。脚本正文**不进配置**：它随工具参数 `script_body` 提交，采纳后由 Lumir 写到 `.lumir/scripts/<script>`。配置只承载**意图**（可被用户手改）；确认过的权限（脚本内容指纹、实际可写根、实际网络档、批准卡授权版本）只在 §2 的独立授权记录里。

校验仍只有一处实现：装载期与 `cron_task_create` 共用同一套单条任务校验与同一套原因文案（living spec `cron`「任务定义与配置校验」既有口径）。

## 2. 脚本的存放与写入通道

- 位置：`<目标 vault>/.lumir/scripts/<script>`。`.lumir` 不在缺省忽略名单里（`src-tauri/src/config.rs:238-253`），脚本文件会出现在文件树与 `vault_list` / `vault_search` 结果里。**按 Alex 2026-12-22 17:39 裁决：照常可见、不隐藏**——MUST NOT 为 `.lumir/scripts/` 新增缺省忽略规则或隐藏开关；隐藏开关不列入本 change（也不进 backlog）。
- **写入通道只有一条**：用户采纳批准卡后，由 Lumir 进程以「读—改—写 + 临时文件原子替换」写入（与 `permissions_update` 同一类人确认通道）；同时由 Lumir 计算 `script_sha256 = sha256(script_body)` 写入**独立授权记录** `cron-script-approvals.json`（见下）——授权凭据只经此确认通道落盘，MUST NOT 由模型提交或当作全局开关。
- **独立授权记录** `cron-script-approvals.json`（Lumir 隔离配置根下，与 `cron-state.json` 同级；沙箱对 Lumir 配置目录读写皆拒、agent 写类工具不触及）：仅由宿主确认 / 撤销通道原子写入，MUST NOT 由 agent、脚本或手改任务配置生成。正文指纹不是授权、不是签名、不是模型参数，MUST NOT 与可手改的任务配置混在一起。每条记录以任务 id 为键，只存必要确认字段：任务 id、目标 vault 稳定 id 与规范化根、脚本相对文件名及正文指纹、解释器与参数、实际可写根、实际网络档（`offline` / `outbound_unrestricted`）、批准卡授权版本；MUST NOT 存脚本正文或模型输出。
- **撤销与防继承**：删除任务或替换任务（`remove` + `create`）时 MUST 撤销旧授权，防同 id 继承；无效配置（任务被装载期丢弃）⇒ 该任务授权记录失效。任务写入与授权写入若无法在同一原子事务内完成，任何不一致状态 MUST 不运行；调度与运行前校验 MUST NOT 与重载交错恢复旧权限。
- **威胁边界**：本记录不防同一 OS 用户有意同时直接篡改宿主私有记录，MUST NOT 声称防篡改；它挡的是 agent、脚本与运行时的无意 / 越权路径。
- **agent 写类工具 MUST NOT 写它**：`policy::is_policy_file_or_ancestor`（`src-tauri/src/policy.rs:1107`）今天只匹配 `POLICY_REL`（`.lumir/permissions.json`）与 `POLICY_DIR_REL`（`.lumir`），`.lumir/agents/**` 仍可写；本 change 把 `.lumir/scripts/` 追加进写保护名单（判定复用同一个 `policy_file_protected` 错误码），覆盖 `vault_patch` / `vault_create` / `vault_move` / `vault_delete` 的目标与目的地。
- **沙箱内命令对整个 `.lumir/` 只读**（`sandbox_spec.rs:325` 把 `.lumir` 放进 `policy_dirs`；`review.rs:204` 的写边界文案同源）⇒ 解释器可读可执行，脚本不能改写自己或别的脚本。
- **读取不受限**：agent 读类工具与沙箱内命令都可读 `.lumir/scripts/**`（命中 `deny` 时除外）。
- 删除：`cron_task_remove` 删除任务时一并删除 `.lumir/scripts/<script>`（一个脚本文件只被一条任务引用，见 proposal D9）。

## 3. 运行通道：复用 `cli_run` 的同一 spawn 点

脚本运行 MUST NOT 另起一套执行实现。现状（`src-tauri/src/harness/tools.rs`）：

- `cli_run_sandboxed`（`pub(crate)`）是唯一 spawn 点：argv 直传不经 shell 字符串、cwd = 本次运行的 vault 根、进程组清理、单侧 10,000 字符截断；
- `cli_run_within(args, ctx, timeout_ms, aborted)` 的 `timeout_ms` 已参数化（生产恒为 `CLI_TIMEOUT_MS`，注释写明不对模型暴露）——脚本执行者从这里传任务声明的 `timeout`，不改工具面。

脚本执行者因此是「构造一个运行上下文（目标 vault 根）+ argv `[interpreter, .lumir/scripts/<script>, ...script_args]` + 一个 `timeout` + **一份按能力清单收窄过的沙箱 spec**，直接调 `cli_run_sandboxed`」的薄封装，**不经过 turn 的工具调度**（`run.rs` 的批准闸与审查都挂在 turn 上）。

## 4. 判定入口：运行器在判定之前短路

今天判定入口是 `permissions::decide_layers(tool, subject, judge)`（`src-tauri/src/harness/permissions.rs:226-328`），六层：1 命令规则 `forbid`；2 路径策略；3 vault 内写硬重定向；4 必问人的工具；5 免审直接执行；6 越界动作按档位分路。

脚本执行者**不走第 3、4、6 层**：它不是模型工具调用。落法是运行器先做一次 `command_rules::evaluate(argv, commands)`，命中 `Forbid` 即拒绝（保留第 1 层），其余一律直接执行——**不调用 `decide_layers`，也就不可能顺带触发审查或批准闸**。deny 与沙箱在执行处（`sandbox_spec::prepare` / `fs_io` 的 agent 专用闸 / Seatbelt 规则）照常生效。

选「运行器短路」而不是「给 `Judge` 加一个已确认字段」的理由：后者会让第 6 层多一条分支，判定语义要在同一个函数里同时表达「模型调用」与「脚本运行」两种主体；前者把例外挡在判定管线之外，判定管线本身一行不改。

## 5. 能力清单与运行时强制

### 5.1 写入范围

- 目标：脚本运行时的可写根 = 任务的 `write_dirs`（vault 相对路径，canonicalize 后落在目标 vault 内）。**探针 1 已核实可行**（`.local/probes/cron-script-policy-dec23/report.md`）：`(allow file-write* (subpath 声明目录))` 且不追加临时目录即可，声明目录之外的写入全部被拒绝。
- 现状机制：`SandboxSpec.write_roots` 是 per-spec 的（`src-tauri/src/harness/sandbox.rs:77-98`），`render_strict` 把每个根渲染成 `(allow file-write* (subpath (param "WRITE_ROOT")))`；`cli_run_sandboxed` 接受调用方传入的 spec ⇒ 运行器可以构造只含声明目录的 spec。
- **必须改渲染器**：`render_strict` 无条件把 `/tmp`、`/var/tmp`、`std::env::temp_dir()` 追加进可写根（`sandbox.rs:483-489`）。要真正做到「只写声明目录」，必须给 spec 加一个「不放开临时目录」的开关（或把临时目录也纳入声明——但声明必须是目标 vault 内的路径，所以只能是前者）。
- **只在 `strict` 下可行**：`permissive` 忽略 `write_roots`（`sandbox_spec.rs:326-336` 只在 strict 时装配可写根）、`off` 不进沙箱 ⇒ 非 `strict` 级别无法强制，脚本任务在这两级下不运行（proposal D8）。
- `.git` 只读规则按 `write_roots` 逐根生成（`sandbox.rs:503-511`），收窄后覆盖面随之收窄；`.lumir/` 只读与 deny 块照常盖过可写根。
- **越界写入**：由沙箱拒绝（命令以权限错误失败）。运行器采集结果里已有的「被拒路径」提示，识别到时把该次运行归类为 `write_out_of_scope`（步骤「脚本执行」）并在面板「今天」时间线的失败行（带「看原因」）显示被拒路径（vault 内显示相对路径，vault 外只显示「目标 vault 之外」，MUST NOT 落绝对路径）；识别不出时按退出码收口。

### 5.2 网络

- **探针 2 已核实：按主机 / IP 白名单在 Seatbelt 层不可实现**（`.local/probes/cron-script-policy-dec23/report.md`）。Seatbelt 网络过滤器的主机段只接受 `*`（任意主机）或 `localhost`（loopback），port 必填；任意 IP、CIDR、主机名都被编译拒绝，也不存在 `(remote host ...)` 键。
- 现状：profile 里是 `(allow network-outbound)` / `(allow network-inbound)` 全开（`sandbox.rs:455-469`），基础策略（Codex 底稿）里没有任何 `remote` 过滤。
- **第一版口径（Alex 2026-12-24 裁决：脚本能联网，拒绝禁网；原话只表达「需要联网」，以下为技术取舍）**：网络只有两档，`net_hosts` **不是白名单**、仅声明用途——
  - `net_hosts` 非空 ⇒ 按最小权限发射 `(allow network-outbound)`（仅主动出站，可访问任意主机；MUST NOT 发射 `(allow network-inbound)` 引入对外监听）。批准卡 MUST 在确认前**醒目**写明「可访问任意主机」与「对可读数据的外发风险」，用户按任务明确确认实际联网能力，MUST NOT 从非空列表本身推断授权、禁止据主机名自动加权、MUST NOT 把列表呈现为白名单或已强制的边界。
  - `net_hosts` 空 ⇒ 不发射网络放行规则，网络**关闭**（已定语义「不访问任何主机」）；网络关闭时 MUST NOT 静默放行，无法强制时复用 `sandbox_unavailable` 并给清晰原因、不运行。离线 loopback 已实测（见 §11 第 2 条）。
  - 授权凭据（确认过的权限）只经 §2 的宿主确认通道落盘到独立授权记录 `cron-script-approvals.json`；`net_hosts` 非空但没有有效确认不得发起，MUST NOT 仅凭脚本指纹或 `net_hosts` 推断网络授权。`net_hosts` 从空变非空时批准的是「离线 → 不受限出站」及其外发风险，不是「新增主机」；非空换内容但网络能力没变时不当作新增白名单权限；纯收窄（网络按 `offline` ⊂ `outbound_unrestricted`、写目录按真实规范化子目录覆盖）由宿主在加载/重载时原子收窄授权记录并持久化，持久化失败 ⇒ 不运行、重启不可恢复更宽权限，混合扩缩不能放行。
  - 不改系统策略、不引入代理、不另造网络开关；主机白名单列为后续（需 Seatbelt 之外的机制）。

### 5.3 读不收窄

能力清单只管写与网络。读仍按 ADR 0011 的沙箱边界：全盘可读，扣除当前 vault 的 `deny`、其他已登记 vault 的根（被 `grants` 授权者除外）、Lumir 配置目录。⇒ 脚本仍能读到目标 vault 里非 deny 的全部内容；`net_hosts` 非空时网络不受限制，脚本可把它发到任意主机。

## 6. 批准卡

批准卡由 harness 渲染，内容四项见 `specs/harness/spec.md` 的「脚本任务的批准卡呈现」。实现要点：

- 能力清单、agent 的人话说明、静态扫描结果与脚本全文随批准请求事件与 `harness_state` 快照**同源**下发（与既有预览载荷同一条通道），前端不自己读盘；
- 能力清单逐项标注「运行时是否被强制」（写入范围：强制；网络主机：按 §5.2 的实际情况标注）；`net_hosts` 非空时 MUST 在能力清单处**醒目**写明「网络不受限制：脚本可访问任意主机」与「对可读数据的外发风险」，用户按任务明确确认实际联网能力；
- agent 的人话说明旁 MUST 带固定标注「仅供理解，不是保证」；
- 静态扫描复用 `command_rules` 的切段与匹配，对脚本正文跑一次，标出命中的命令；仅提示，不阻断确认、不改判定；扫描不出结果或脚本无法切段时照常出卡、照常可确认；
- 脚本全文默认折叠、可展开；决策后卡片按既有口径收敛为一行终态记录（预览默认折叠、可展开回看）；
- 无次级动作；判定依据行用既有 `DecisionReason::CronChange`，并写明「批准的是能力清单」；
- 重新确认时：能力清单不变 ⇒ 批准对象是内容变更；实际权限扩大（含混合扩缩）⇒ 批准对象是**新增的能力**；只收窄不需要重新批准，由宿主先在锁内原子收窄并持久化授权记录，失败则不运行。`net_hosts` 从空变非空时，卡片以「离线 → 不受限出站（可访问任意主机 + 外发风险）」为批准对象，不是「新增某台主机」；非空换内容但网络能力没变时不当作新增白名单权限。

## 7. 授权记录与运行时比对

- **授权记录是主要防线**：运行时先按任务 id 取授权记录，缺失 / 损坏 / 字段扩或混合扩缩（纯收窄不在此列）一律按「未确认」处理——不发起、不写 `last_fired`，用 `approval_required_for_script`（或等价独立失败原因）收口。
- **正文指纹比对（正文变化）**：计算 `fs_io::file_revision(root, ".lumir/scripts/<script>")`（`src-tauri/src/fs_io.rs:1459-1463`）并与授权记录里的确认指纹逐字比对；不一致 ⇒ 按「运行被跳过」处理（不写 `last_fired`），落 `fingerprint_mismatch`，给一句人话「脚本已改动，确认后才会再运行」。与能力不符（`approval_required_for_script`）分开。
- **能力比对（扩 / 混合扩缩 vs 纯收窄）**：把当前配置意图（`script` 文件名、`interpreter`、`script_args`、`write_dirs`、`net_hosts` 及目标 vault）与授权记录逐项比对。任一扩 / 混合扩缩（含手改配置把 `net_hosts` `[]` → `[x]`、目标 vault 切换、仅改解释器 / 参数、扩大写目录）⇒ `approval_required_for_script`，不发起。纯收窄（同任务 id、同脚本、解释器与参数不变，写目录按真实规范化子目录覆盖收窄、网络按 `offline` ⊂ `outbound_unrestricted`）由宿主在加载 / 重载时原子收窄授权记录并持久化，持久化失败 ⇒ 不运行、重启不可恢复更宽权限；已撤回的范围 MUST NOT 借旧值恢复。
- **重新确认**：`cron_task_confirm_script` 带新的 `script_body` 与能力清单，采纳后由 Lumir 原子替换脚本文件、重算指纹并更新授权记录。
- **边界**：指纹只覆盖脚本文件本身；文件超过 `ATTACHMENT_MAX_BYTES`（`fs_io.rs:466`，50 MB）时读不出，按 `script_unreadable` 跳过。正文指纹不是授权、不是签名，只用于运行时比对。

## 8. 运行记录与失败收口

- 记录写进 living「运行记录」条的同一 `runs` 段（写者仍只有守护线程，本 change 对该条写 MODIFIED）；脚本运行的会话标识为空，失败归类并入该条已有的「失败归类」字段（两级：步骤 + 原因），额外记退出码、耗时、脚本指纹与当次生效的能力清单（vault 相对路径，不含绝对路径）。
- 失败归类闭集合与 `last_fired` 口径见 `specs/cron/spec.md` 的「脚本运行的记录、超时与失败收口」。
- 输出只进诊断通道：MUST NOT 落 `cron-state.json`、MUST NOT 落会话留存、MUST NOT 进模型上下文。授权记录及其字段 MUST NOT 出现在 `cron-state.json`、日志或通知里；运行记录里的能力清单仍只落 vault 相对路径、MUST NOT 落绝对路径。


## 9. 与在途 change 的衔接

- **归档顺序**：`add-cron-task-visibility-dec20`、`add-cron-run-landing-dec22`（提交 f1f2bf86）与 `add-cron-hourly-schedule-dec21`（提交 cd158d82）均已于 2026-12-23 归档；对 cron 七条 requirement 的 MODIFIED 以归档后的 living 现行正文为基，正文已按该 living 重做。
- **三处交叠已改写成 MODIFIED**：「运行记录」「立即运行」「通知的投递与点击唤起」已随该 change 归档进 living spec；脚本运行的记录字段、立即运行的无会话例外、结果通知点击的无会话例外已按归档后的 living 改写成对这三条的 MODIFIED（正文 = 现行正文 + 本 change 的改动），不再用「增量例外」声明。
- **harness 侧一条 MODIFIED**：「vault 权限策略文件」在 living 里且无在途 change 改动，本 change 整条复制现行正文后追加 `.lumir/scripts/` 写保护与一条场景。
- **与跨 vault change 的关系**：目标 vault 未打开时依赖它的 vault 作用域构造与可派发性检查；本 change 不重复定义；「运行记录」在保留跨库显示名的基础上扩展脚本字段。脚本执行者与它**共用同一个 vault 作用域构造点**（否则撞 REVIEW.md「同一语义两处真源」条）——实现期硬约束。
- **与小时级调度的关系**：脚本任务是小时级调度的主要受益者；本 change 不改调度粒度。

## 10. 视觉

本 change 不新增界面元素：任务面板的既有行与运行记录展示由已归档 change 定义，脚本运行只在既有行上多出「脚本」标记与归类文案；批准卡是在既有卡片上多出能力清单与折叠的脚本全文。若实现改变了卡片或任务行的排版（行高、换行、溢出），按仓内纪律须补视觉场景，且没有原型核对过的视觉变化在 `--update` 前须 Alex 过目。

## 11. 探针结论与剩余未验证项

前两项探针已于 2026-12-23 完成（`.local/probes/cron-script-policy-dec23/report.md`）：

1. **沙箱按任务收窄可写根：已核实可行**。`(allow file-write* (subpath 声明目录))` 且不追加临时目录即可（`render_strict` 加「不放开临时目录」开关）；声明目录之外的写入（含 `/tmp`、`/var/tmp`、`$TMPDIR`）全部被拒绝，`.git` 只读、`.lumir/` 只读与 deny 块仍盖过可写根。
2. **按主机限制联网：已核实不可行**（Seatbelt 无按主机 / IP 白名单）。第一版按 §5.2：非空 `net_hosts` 仅主动出站、不受限制（仅声明用途）、空 `net_hosts` 网络关闭。离线 loopback 与仅出站已在实现分支实测（`script_offline_cannot_reach_loopback_but_approved_can`，66 passed / 0 failed，证据 `.local/missions/cron-script-network-dec24/report.md`）；**真实网站外联、TLS 握手与真实入站监听仍未实测**；网络关闭时 MUST NOT 静默放行，无法强制时复用 `sandbox_unavailable` 并给清晰原因。
3. **批准卡载荷**：能力清单 + agent 说明 + 扫描结果 + 脚本全文的载荷大小上限与面板渲染性能（脚本可能很大）。
4. **`fs_io::file_revision` 读 `.lumir/scripts/...`**：它按 `root` + `rel` 读文件、不依赖 `VaultState`；但要确认它不走 agent 专用闸（脚本指纹是运行器算的，不是 agent 工具调用）。
5. **越界写入的识别**：从 `cli_run` 结果里已有的「被拒路径」提示可靠识别「写越界」并归类，未实测；识别不出时按退出码收口。
