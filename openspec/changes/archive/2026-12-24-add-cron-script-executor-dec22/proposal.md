# Proposal: cron 脚本执行者——按能力清单授权，脚本放 `.lumir/scripts/`，运行期不再逐次送审

- Change ID: add-cron-script-executor-dec22
- 日期: 2026-12-22
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: [ADR 0015](../../../../docs/adr/0015-cron-task-delegation.md) 第 4 条；落地拆分第 4 项的一半（脚本执行者）；例外口径见 [ADR 0016](../../../../docs/adr/0016-script-executor-approval-dec22.md)（accepted）
- 依据调查: 本机只读调查备忘录 `.local/reports/script-executor-landing-dec22.md`（261 行，git 外）
- 依赖: [add-cron-task-visibility-dec20](../../archive/2026-12-23-add-cron-task-visibility-dec20/proposal.md) 已于 2026-12-23 归档（本 change 的 delta 正文已按归档后的 living 核对，无需重做；`add-cron-run-landing-dec22`（提交 f1f2bf86）与 `add-cron-hourly-schedule-dec21`（提交 cd158d82）归档后已按含落地与小时级内容的 living 重做）；跨 vault 后台运行已在 `eab7d8c4` 归档，运行记录的 MODIFIED 同步保留跨库显示名。
- 裁决: Alex 2026-12-22 四项裁决与 2026-12-24 网络口径裁决已并入（脚本放 `.lumir/scripts/` + 写保护名单；批准卡改成批准能力清单、脚本全文折叠、运行时由沙箱按声明强制；脚本任务只在严格沙箱档位下运行；`.lumir/scripts/` 不在文件树里隐藏；脚本能联网、`net_hosts` 非空仅声明用途不是白名单）

## 先看这里

定时任务今天只能由 agent 执行：到点起一个无人值守的模型回合，按 `prompt` 干活。
ADR 0015 第 4 条要的是另一条路：**规则固定的工作交给脚本，不调模型**——每小时拉外部数据写进 vault，成本不随频率线性增长。

本 change 落这条路的执行者一半（落地动作——运行结果回报位置、点击通知打开并定位——按 ADR 0015 拆分另立 change）：

- 脚本放在目标 vault 的 `.lumir/scripts/`，由 Lumir 在用户确认后写入；agent 的写类工具 MUST NOT 写它。
- 任务创建时脚本 MUST 声明**能力**：可写目录（vault 相对路径，必须在目标 vault 内）与可访问的网络主机。
- 批准卡是**批准能力清单**：能力清单 + agent 写的一段人话说明（标注仅供理解、不是保证）+ 必审清单静态扫描标出的敏感命令（仅提示）+ 脚本全文默认折叠可展开。
- 运行期不再逐次送 ask / review 判定；**运行时由沙箱按声明强制**：写入范围收窄到声明目录，越界写入失败并作为失败出现在面板「今天」时间线的失败行（带「看原因」）与 modeline 指示钮的红色数字；网络只有两档——非空 `net_hosts` 网络不受限制（仅声明用途），空 `net_hosts` 网络关闭。
- 沙箱、deny 清单、策略文件保护、命令规则 `forbid` 一律不变；内容指纹只用于运行时比对，不是授权。

## Why

事实与行号来自上面的调查备忘录（除单独标注外，代码行号以 `master@22c58550` 为准）：

1. **同一个脚本、三种 argv 形态得到三种判定结论**（备忘录 15、65–68 行）：`bash <文件>` 整条按无法切段处理（越界动作）；`bash -c "<≤4KB 且可切段的脚本>"` 逐段匹配必审清单；`python3 <文件>` / `./x.sh` 不命中任何规则、免审直接执行。
2. **后果让脚本任务在多数 vault 里不成立**（备忘录 66 行）：`review` 档每次运行花一次审查模型调用；`ask` 档无人值守必然被拒，脚本永远不跑；`full` 档直接执行。
3. **审查模型看不到脚本体**（备忘录 16、69 行；`review_gate.rs:1-11`、`:123-137`）：它能看到的只有「要跑一个脚本」，`review` 档的代批对脚本没有实质把关——与 ADR 0015 第 4 条「不调模型、成本不随频率线性增长」直接冲突。
4. **必审清单对脚本内部命令完全失效**（备忘录 68 行；living spec `openspec/specs/harness/spec.md:6822` 已写成已知限制）：清单只看 argv，看不到脚本体。
5. **脚本绕开 vault 内写重定向与读账本 / revision CAS**（备忘录 17、70 行）：脚本对 vault 的写入只受沙箱边界约束。
6. **存放位置**：Lumir 配置目录对沙箱读写都拒（备忘录 18、71 行）；`.lumir/` 对沙箱只读（`sandbox_spec.rs:325`）。Alex 裁决把脚本放在 `.lumir/scripts/`：解释器可读可执行、脚本不能改写自己；agent 写类工具今天只被 `is_policy_file_or_ancestor` 拦住 `.lumir/permissions.json` 与 `.lumir` 本身（`policy.rs:1107`），`.lumir/agents/` 仍可写，**scripts 不能沿用 agents 的口径**。
7. **「让人读脚本全文」不是一个可靠的把关点**：批准卡展示全文、靠人读完再确认，在脚本变长或用户赶时间时会退化成盲批。Alex 裁决把批准对象改成**能力清单**，并要求运行时由沙箱按声明强制——用户批准的是边界，边界由机器守住。
8. **授权面现成**：定时任务的创建与删除在任何档位都进人的批准闸（`permissions.rs:257-267`），批准卡是天然的确认面；脚本正文随工具参数提交，采纳后由 Lumir 进程写入 `.lumir/scripts/`（与 `permissions_update` 同一类人确认通道）。

## 已定方案（代裁）

以下各条是编排方依据 ADR 0015 / ADR 0016 / Alex 2026-12-22 两项裁决做的代裁，spec 增量已按此写就。**Alex 可在节点 1 逐条否决**；否决哪条，改哪条对应的 spec 增量即可，其余不受影响。D1–D6 直接落 Alex 2026-12-22 的前两项裁决（D4 是核心例外）；D7（独立授权记录 + 运行时比对，其中指纹比对源自裁决一保留的兜底）是编排方技术取舍、不是 Alex 原话；D8 与 D15 落 Alex 同日 17:39 的两项裁决；D9–D14 是编排方代裁的配套取舍。

### D1 脚本放 `.lumir/scripts/`，由 Lumir 在用户确认后写入

- **内容**：脚本文件位于 `<目标 vault>/.lumir/scripts/<script>`；脚本正文随 `cron_task_create` / `cron_task_confirm_script` 的 `script_body` 参数提交，用户采纳后由 Lumir 进程以「读—改—写 + 临时文件原子替换」写入。agent 的写类工具（`vault_patch` / `vault_create` / `vault_move` / `vault_delete`）以 `.lumir/scripts/` 下任何路径为目标或目的地时返回 `policy_file_protected`。沙箱内命令对整个 `.lumir/` 只读 ⇒ 解释器可读可执行，脚本不能改写自己或别的脚本。
- **依据**：Alex 裁决一（「我倾向于选A」「scripts子目录加入版保护名单，我没有异议」）；`policy.rs:1107`（现状只拦 `permissions.json` 与 `.lumir` 本身）；`sandbox_spec.rs:325`（`.lumir/` 进 `policy_dirs` ⇒ 沙箱只读）；`review.rs:204`（写边界文案同源）。
- **被否备选**：① 放 vault 普通目录（起草期方案）——agent 用 `vault_create` 就能免审改脚本，运行期指纹是唯一拦截点；② 放 Lumir 配置目录——沙箱读写都拒，且要在 ADR 0011 的配置目录整体保护上开例外；③ 沿用 `.lumir/agents/` 的口径让 agent 可写——等于把「已确认的脚本」交回给 agent 改。

### D2 任务创建时 MUST 声明能力：可写目录 + 可访问的网络主机

- **内容**：脚本任务 MUST 带 `write_dirs`（vault 相对路径数组，必须在目标 vault 内：不以 `/` 开头、不含 `..` 段、非空串）与 `net_hosts`（主机名数组）。两个字段都必须出现；空数组表示「不写 vault 内任何文件」/「不访问任何主机」。`net_hosts` 非空**仅声明用途、不是白名单**（第一版网络不受限制，见 D5 与 ADR 0016 第 6 节）。缺任一字段按非法项丢弃 + warning。
- **依据**：Alex 裁决二（「批准卡改成批准能力清单，脚本全部折叠」）；能力清单是批准对象，必须先存在。
- **被否备选**：能力可留空 / 缺省为「整个 vault + 任意主机」——那等于没有清单，批准卡也无从展示。

### D3 批准卡是「批准能力清单」，脚本全文默认折叠

- **内容**：批准卡 MUST 展示四项：① 能力清单（可写目录 + 网络主机，逐项标注运行时是否被强制；`net_hosts` 非空时 MUST 醒目写明「网络不受限制：脚本可访问任意主机」与「对可读数据的外发风险」，用户按任务明确确认实际联网能力）；② agent 写的一段人话说明，卡片上 MUST 标注「仅供理解，不是保证」；③ 必审清单静态扫描标出的敏感命令（仅提示，不阻断、不改判定）；④ 脚本全文，默认折叠、可展开。卡上只有采纳 / 拒绝两枚动作，无次级动作。
- **依据**：Alex 裁决二；ADR 0016 第 1 节第 3 条。
- **被否备选**：批准卡以脚本全文为主体、由用户通读后确认（起草期方案）——长脚本下会退化成盲批，且清单失效后没有任何机器提示。

### D4 运行期不再逐次送审（例外核心）

- **内容**：脚本运行 MUST NOT 调审查模型、MUST NOT 进批准闸、不因审批档位（`review` / `ask` / `full`）产生差别。仍然生效的只有：命令规则 `forbid`（确定性拒绝）、deny、沙箱、策略文件保护、`.git` 只读、祖先链保护、委托通道拦截、沙箱不可用时 fail-closed。脚本执行者 MUST NOT 使用 `escalate`。
- **依据**：Alex 裁决（「核心例外按两项裁决视为接受，前提是能力清单 + 运行时强制」）；ADR 0016 第 1 节第 4 条；`permissions.rs:238-245`（第 1 层 forbid）。
- **被否备选**：① 原样判定（`ask` 档永不运行、`review` 档每次花一次无信息量的模型调用）；② 运行期把脚本全文交审查模型（改 ADR 0011 第 7 节的输入组成，且每天 N 次调用）。

### D5 运行时由沙箱按声明强制

- **内容**：脚本运行时的可写根 = 任务声明的 `write_dirs`；越界写入由沙箱拒绝，该次运行按失败收口并出现在面板「今天」时间线的失败行（带「看原因」）与 modeline 指示钮的红色数字。网络只有两档：`net_hosts` 非空 ⇒ 按最小权限发射 `(allow network-outbound)`（仅主动出站、不受限制，`net_hosts` 仅声明用途、不是白名单，MUST NOT 引入对外监听）；`net_hosts` 空 ⇒ 网络关闭（无法强制时复用 `sandbox_unavailable` 并给清晰原因）。**能力清单只收窄写与网络，不收窄读**——读仍按 ADR 0011 的沙箱边界（deny 不可读、其他 vault 不可见、配置目录不可读）。
- **依据**：Alex 裁决二；Alex 2026-12-24 裁决五（网络口径——原话只表达「需要联网」，第一版口径是技术取舍）；ADR 0016 第 1 节第 5 条、第 3 节与第 6 节。
- **被否备选**：只在批准卡上展示能力、运行时不强制——清单变成空话，等于回到「读全文」的把关方式。

### D6 重新确认规则

- **内容**：脚本内容变了但能力清单不变 ⇒ **一次确认**（卡片的批准对象是内容变更）；能力清单扩了 ⇒ **重新批准新增的能力**（卡片以新增的那几项为批准对象）；**纯收窄不需要重新确认**——宿主在加载或重载观察到纯收窄（同任务 id、同脚本、解释器与参数不变，写目录按真实规范化子目录覆盖收窄、网络按 `offline` ⊂ `outbound_unrestricted` 收窄，非空换非空不变）时，SHALL 先在写锁内把授权记录原子收窄并持久化，持久化失败 ⇒ 不运行，收窄已持久化后重启不可恢复更宽权限。`net_hosts` 从空变非空时批准的是「离线 → 不受限出站」及外发风险，不是「新增主机」；非空换内容但实际网络能力没变时不当作新增主机白名单权限；混合扩缩（一维扩另一维缩）不是纯收窄，不能放行。
- **依据**：Alex 裁决二原文。
- **被否备选**：任何改动都重新批准全部能力——把「我改了一行注释」表达成重新授权。

### D7 独立授权记录 + 运行时比对（正文指纹不是授权）

- **内容**：授权不写在可手改的任务配置里。脚本任务的授权记录落独立的 `cron-script-approvals.json`（Lumir 隔离配置根下，与 `cron-state.json` 同级），仅由宿主确认 / 撤销通道原子写入，MUST NOT 由 agent、脚本或手改任务配置生成。每条记录以任务 id 为键，只存必要确认字段：任务 id、目标 vault 稳定 id 与规范化根、脚本相对文件名及正文指纹（`script_sha256`，由 Lumir 从确认正文计算）、解释器与参数、实际可写根、实际网络档（`offline` / `outbound_unrestricted`）、批准卡授权版本；MUST NOT 存脚本正文或模型输出。删除 / 替换任务 MUST 撤销旧授权、防同 id 继承；任务写入与授权写入非原子事务时任何不一致 MUST 不运行。运行时比对：授权记录缺失 / 损坏 / 或当前意图相对授权记录扩 / 混合扩缩（写根、网络档、解释器、参数、vault 任一扩或变更）⇒ `approval_required_for_script`，与正文变化（`fingerprint_mismatch`）区别；纯收窄由宿主原子收窄授权记录（见 D6）；两者都不发起、不写 `last_fired`。MUST NOT 仅凭脚本指纹或 `net_hosts` 推断网络授权。威胁边界：不防同一 OS 用户有意直接篡改宿主私有记录，MUST NOT 声称防篡改。
- **依据**：ADR 0016 第 1 节第 7 / 9 条；`fs_io.rs:1459-1463`。正文指纹不是授权、不是签名，只用于运行时比对。
- **边界**：指纹只覆盖脚本文件本身；文件超过 `ATTACHMENT_MAX_BYTES`（`fs_io.rs:466`，50 MB）读不出时按脚本不可读跳过。

### D8 脚本任务只在沙箱级别 `strict` 下运行（Alex 已裁）

- **内容**：目标 vault 的沙箱级别是 `permissive`（写不限）或 `off`（不经沙箱）时，脚本任务不发起运行，落一条可区分的跳过记录，并给一句人话（「当前沙箱级别无法按能力清单限制写入范围」）；不写 `last_fired`。
- **依据**：Alex 2026-12-22 17:39 原话：「可以在严格沙箱档位下运行。」技术依据：`permissive` 忽略 `write_roots`（`sandbox_spec.rs:326-336` 只在 strict 时装配可写根）、`off` 不进沙箱 ⇒ 声明的写入范围无法强制。
- **被否备选**：照常运行但不强制——那等于让能力清单变成空话。

### D9 一个脚本文件只被一条任务引用

- **内容**：`script` 在任务表内唯一，重名按非法项丢弃 + warning；`cron_task_remove` 删除任务时一并删除 `.lumir/scripts/<script>`。
- **依据**：共用同一文件时，一条任务重新确认脚本内容会让另一条任务的指纹静默失配、那条任务无声停跑。
- **被否备选**：允许多条任务共用同一脚本文件 + 引用计数删除——多一份状态，且「改一条、另一条停跑」需要额外提示。

### D10 失败收口：越界写入作为失败出现在时间线失败行

- **内容**：运行被发起（交接被接受）即写 `last_fired`；非零退出码、超时与**越界写入被沙箱拒绝**是终态 `failed`，当日不重试。运行未被发起（脚本不存在 / 不可读、指纹不符、`forbid` 命中、沙箱不可用、策略非法、沙箱级别不支持、目标 vault 不可派发）时记一条终态为 `failed` 的运行记录（步骤「未发起」、带对应原因码，`vault_unavailable` 复用现行原因码 `vault`），不写 `last_fired`，MUST NOT 新增第五种终态。三档触达策略照旧收口。
- **依据**：Alex 裁决二（越界写入失败并作为失败出现在面板的失败可见面）；living spec `cron` 的「三档触达策略」「触发去重状态与持久化」「运行记录」「modeline cron 指示器与任务面板」条。
- **被否备选**：把越界写入当普通非零退出码、不单独归类——用户看不出「脚本想写它不该写的地方」。

### D11 运行记录：退出码、耗时、失败归类、指纹、能力清单快照；不落脚本输出

- **内容**：脚本运行记入 living「运行记录」条的同一 `runs` 段（本 change 对该条写 MODIFIED），会话标识字段为空（脚本运行没有会话），失败归类并入该条已有的「失败归类」字段（两级：步骤 + 原因），额外记退出码、耗时、确认时的脚本指纹与**当次生效的能力清单**（vault 相对可写目录与实际网络档，不含绝对路径；用途声明不冒充运行限制）。MUST NOT 记脚本 stdout / stderr、脚本全文、vault 绝对路径。
- **依据**：备忘录 87 行；ADR 0016「已定口径」第 3 条（不落输出）。
- **被否备选**：留一段尾部输出（最多 2,000 字符、只取 stderr 尾部、落盘前脱敏）——状态文件多一处可能含 vault 正文的内容，且脱敏规则要长期维护。

### D12 超时：缺省 60 秒，任务可声明 1–1800 秒

- **内容**：脚本运行沿用「整次调用截止时间 + 进程组清理」，缺省 60 秒；任务可声明 `timeout`（整数秒，闭区间 1–1800），形状非法回落缺省并保留任务 + warning。
- **依据**：缺省与 `cli_run` 一致（`tools.rs:2337-2342` 的 `CLI_TIMEOUT_MS`），不新增第二个默认值；`cli_run_within` 的 `timeout_ms` 已参数化（`tools.rs:2589-2599`）。
- **被否备选**：缺省 300 秒——忘记写 `timeout` 的慢脚本会占住进程组更久，且与既有工具默认值不一致。

### D13 解释器由任务显式声明（闭集合，缺省 bash）

- **内容**：任务声明 `interpreter`，闭集合 `bash` / `sh` / `zsh` / `python3` / `node`，缺省 `bash`，闭集合外回落缺省并保留任务 + warning；运行 argv 固定为 `[interpreter, .lumir/scripts/<script>, ...script_args]`。
- **依据**：闭集合避免把任意可执行路径交给配置；缺省 `bash` 覆盖绝大多数脚本；显式声明让「用哪个解释器跑」在批准卡上可见。
- **被否备选**：固定 `bash`——会把「拉数据后处理」这类脚本排除在外。


### D14 与已归档 change 的三处交叠改写成 MODIFIED

- **内容**：「运行记录」「立即运行」「通知的投递与点击唤起」三条已随 `add-cron-task-visibility-dec20` 归档进 living spec；本 change 对它们写 MODIFIED（正文 = 现行正文 + 本 change 的改动）：记录字段增量（会话标识为空、失败归类并入该条字段并扩展其闭集合、额外的退出码 / 耗时 / 脚本指纹 / 当次生效的能力清单）、无会话的立即运行、无会话的结果通知点击。不再用「增量例外」声明。
- **依据**：起草时的门禁约束（`scripts/openspec-archive-check.mjs` 判「MODIFIED 指向的 requirement 不在 living spec 里」为红）随该 change 归档而解除；归档后的 living 已是这三条的现行正文。
### D15 `.lumir/scripts/` 不在文件树里隐藏（Alex 已裁）

- **内容**：脚本文件照常出现在文件树、`vault_list` 与 `vault_search` 的结果里；MUST NOT 为 `.lumir/scripts/` 新增缺省忽略规则，也 MUST NOT 在本 change 里提供隐藏开关。隐藏开关不列入本 change，也不在 `docs/backlog.md` 立条目。
- **依据**：Alex 2026-12-22 17:39 原话：「不用在文件树里隐藏。将来也许我们会做一个开关，但是现在不用管。」事实依据：`.lumir` 不在缺省忽略名单里（`config.rs:238-253` 的 14 个名字），现状即照常可见。
- **被否备选**：① 把 `.lumir/scripts` 加进缺省忽略名单——那会让用户看不到自己确认过的脚本；② 本 change 顺手做一个隐藏开关——Alex 明确说现在不用管。

## What Changes

逐条对应 `specs/cron/spec.md` 与 `specs/harness/spec.md` 的增量：

1. **`specs/cron/spec.md` · MODIFIED「通用定时任务机制」**：任务可声明执行者（`executor`：`agent` 缺省 / `script`）；脚本任务的载荷是 `.lumir/scripts/` 下的脚本文件与它的能力清单，不送入任何模型回合。
2. **`specs/cron/spec.md` · MODIFIED「任务定义与配置校验」**：新增 `executor` / `script` / `interpreter` / `script_args` / `timeout` / `write_dirs` / `net_hosts` 七个字段的口径与非法处置（脚本内容指纹移出配置，进独立授权记录）。
3. **`specs/cron/spec.md` · MODIFIED「对话式任务注册」**：`cron_task_create` 接受执行者、脚本正文（`script_body`）与能力声明；新增 `cron_task_confirm_script`（重新确认脚本内容与能力清单，仍走人的批准闸）；脚本文件由 Lumir 在采纳后写入 `.lumir/scripts/`。
4. **`specs/cron/spec.md` · MODIFIED「定时任务能力告知与外部调度器禁令」**：「定时任务」固定段补脚本任务的告知（何时用脚本、脚本必须自包含、能力清单是批准对象、批准卡会折叠展示全文、改动后需重新确认、脚本不调模型、`net_hosts` 非空即网络不受限制）。
5. **`specs/cron/spec.md` · ADDED「脚本执行者」**：存放位置与写入通道、运行通道、判定口径、能力清单与运行时强制、独立授权记录与运行时比对、沙箱级别限制、跨 vault 依赖、不调模型。
6. **`specs/cron/spec.md` · ADDED「脚本运行的记录、超时与失败收口」**：记录字段与闭集合例外、越界写入的失败归类、超时、失败归类闭集合、跳过与终态的 `last_fired` 口径、触达策略收口、无会话的立即运行与结果通知点击。
7. **`specs/harness/spec.md` · MODIFIED「vault 权限策略文件」**：`.lumir/scripts/` 加入 agent 写保护名单（写类工具以它为目标或目的地时返回 `policy_file_protected`）。
8. **`specs/harness/spec.md` · ADDED「已确认脚本的执行判定」**：脚本执行者不是模型工具调用，不走越界动作的档位分路；能力清单由沙箱在运行时强制；`forbid`、deny、沙箱、策略文件保护仍然生效；不使用 `escalate`；沙箱不可用 fail-closed。
9. **`specs/harness/spec.md` · ADDED「脚本任务的批准卡呈现」**：批准卡以能力清单为批准对象的四项内容、重新确认时的批准对象、无次级动作、判定依据行、无人值守不出现。

## Non-goals

- **落地动作**（运行结果回报位置、点击通知打开文件并定位、编辑器「打开文件并定位」入口）：ADR 0015 拆分第 4 项的另一半，另立 change。脚本任务的结果通知点击在本 change 里只唤起窗口并打开任务列表。
- **系统级守护**：仍只在 Lumir 进程运行时评估与执行（ADR 0015 第 2 条）。
- **脚本的版本管理、分享、跨 vault 复用**：脚本随目标 vault 走，不做版本历史、不做分享；一个脚本文件只被一条任务引用。
- **任意 vault 的通用后台上下文**：只放开 cron 脚本任务这一条路径。
- **小时级调度与按触发时刻去重**：ADR 0015 拆分第 2 项，另立 change。
- **不改沙箱模型、策略文件格式、审批档位、审查模型输入**：全部沿用 ADR 0011 既有口径。
- **不收窄读**：能力清单只管写与网络；读仍按 ADR 0011 的沙箱边界。
- **不隐藏 `.lumir/scripts/`，也不做隐藏开关**（Alex 2026-12-22 17:39：「不用在文件树里隐藏。将来也许我们会做一个开关，但是现在不用管。」）：脚本文件照常出现在文件树、`vault_list` 与 `vault_search` 里；隐藏开关不列入本 change，也不在 `docs/backlog.md` 立条目。
- **不给脚本执行者网络开关、`escalate` 或独立权限系统**。

## Impact

- **影响的 specs**：`cron`（2 ADDED + 7 MODIFIED）、`harness`（2 ADDED + 1 MODIFIED）。
- **影响的代码**（实现期，不在本 change 的起草范围）：`src-tauri/src/config.rs`（任务字段校验）、`src-tauri/src/cron.rs`（脚本运行的发起、跳过与终态归类、`runs` 写入）、`src-tauri/src/policy.rs` 与 `src-tauri/src/fs_io.rs`（`.lumir/scripts/` 写保护名单扩展）、`src-tauri/src/harness/tools.rs`（`cron_task_create` 参数、`cron_task_confirm_script`、脚本正文写入 `.lumir/scripts/`、脚本执行入口复用 `cli_run_sandboxed`）、`src-tauri/src/harness/sandbox_spec.rs` 与 `src-tauri/src/harness/sandbox.rs`（按任务声明收窄可写根、网络两档发射——探针 1 已核实收窄可行、探针 2 已核实按主机白名单不可行）、`src-tauri/src/harness/prompts/cron-reference.md`（固定段）、前端任务面板与批准卡文案、`src/bindings/**`（ts-rs 重导出）、`lumir` skill 重新生成。
- **验收面**：`cargo test`（字段校验、写保护名单、指纹、能力清单收窄、失败归类、沙箱逃逸用例）、`scripts/acceptance/scenarios/`（脚本任务 `run-then-notify` / `silent-run` 各一条、指纹不符一条、越界写入一条）、既有 cron 与权限场景回扫（改判定口径必须回扫闸期望）。
- **关联约束**：冷启动 <300ms 不受影响（脚本运行不进启动路径）；不改写源文件铁律不受影响（本 change 不碰 vault 内容）；信息卫生——运行记录不落脚本输出、脚本全文与 vault 绝对路径；`.lumir` 不在缺省忽略名单里（`config.rs:238-253`），脚本文件照常出现在文件树与搜索结果里（Alex 裁决不隐藏，见 D15）。

## AI 入口

- **`cron_task_create`**：`executor = script` 时新增 `script`（`.lumir/scripts/` 下的文件名）、`script_body`（脚本正文）、`interpreter` / `script_args` / `timeout`，以及**能力声明** `write_dirs`（可写目录）与 `net_hosts`（可访问的网络主机）；此时 `prompt` 不必填。`script_sha256` 由 Lumir 从确认的 `script_body` 计算并写入独立授权记录 `cron-script-approvals.json`，MUST NOT 由模型提交、MUST NOT 写进任务配置。
- **`cron_task_confirm_script`**：新增工具，取 `id`，可带新的 `script_body` 与新的能力清单；只更新该任务的脚本文件、指纹与能力清单，不改其他字段；仍走人的批准闸（任何档位），卡片以「新增的能力」为批准对象（能力清单变了时）。
- **批准卡**：`cron_task_create`（脚本任务）与 `cron_task_confirm_script` 的批准卡以能力清单为批准对象，另展示 agent 的人话说明（标注不是保证）、必审清单静态扫描提示与默认折叠的脚本全文。
- **「定时任务」固定段**（`src-tauri/src/harness/prompts/cron-reference.md`）：补脚本任务的使用纪律（见 What Changes 第 4 条）。
- **`lumir` skill**：生成器只读 living spec，本 change 归档时由归档包装器重新生成并 `--check`；起草期不需要重新生成。

## 验收判据（外部信号，不靠自评）

照备忘录 §4.3（226–235 行）并按本 change 的范围调整：

1. **正文指纹（正文变化，与授权不符分开）**：改动脚本一个字节后（用户在编辑器里手改），下一次到点运行不执行、记一条终态为 `failed` 的运行记录（步骤「未发起」+ 原因 `fingerprint_mismatch`）、不写 `last_fired`、面板失败行（带「看原因」）出现人话提示；重新确认后当日下一次拉取触发恢复运行。
2. **写保护名单**：agent 的四件写类工具以 `.lumir/scripts/x.sh` 为目标或目的地时全部返回 `policy_file_protected`、文件不变；`vault_read` 照常可读；沙箱内命令写 `.lumir/scripts/x.sh` 以权限错误失败。
3. **能力清单强制**：脚本写声明目录之外的文件（含 vault 根下的其他目录、临时目录、其他 vault、配置目录）全部以权限错误失败；该次运行以失败收口并出现在面板「今天」时间线的失败行（带「看原因」）与 modeline 指示钮的红色数字；声明目录内的写入照常成功。
4. **沙箱边界**（macOS 真实 `sandbox-exec`，进 `cargo test`）：脚本读 deny 路径、写 `.lumir/`、写其他已登记 vault、写配置目录全部以权限错误失败。
5. **判定口径**：三种 argv 形态（`bash <文件>` / `bash -c` / `python3 <文件>`）在 `review` / `ask` / `full` 三档下的处置各一条断言——脚本执行者一律直接执行、不调审查模型、不进批准闸；`forbid` 命中一律拒绝。
6. **失败收口**：非零退出码、超时、越界写入、沙箱不可用、策略非法、脚本不存在、脚本不可读、指纹不符（`fingerprint_mismatch`）、授权缺失 / 扩或混合扩缩（`approval_required_for_script`）、`forbid` 命中、沙箱级别不支持各落一条明确终态（终态一律 `failed`，步骤区分「脚本执行」/「未发起」，原因用脚本失败码集合），且未发起类不写 `last_fired`。
7. **不落敏感输出**：`cron-state.json` 与诊断日志里 grep 不到脚本 stdout / stderr / 脚本全文 / vault 绝对路径。
8. **不调模型**：一次脚本运行前后没有任何模型请求、没有会话建立、没有会话留存写入。
9. **批准卡**：创建与重新确认两张卡都以能力清单为批准对象；agent 的人话说明带「仅供理解，不是保证」标注；敏感命令被标出（仅提示，不阻断确认）；脚本全文默认折叠、可展开；卡上没有次级动作；`net_hosts` 非空时能力清单处醒目写明「网络不受限制：脚本可访问任意主机」与数据外发风险；`net_hosts` 从空变非空时以「离线 → 不受限出站及外发风险」为批准对象、不是「新增主机」。
10. **真机验收场景**：脚本任务 `run-then-notify` 一条、`silent-run` 一条、指纹不符一条、越界写入一条。
11. **独立授权记录**：`cron_task_create` / `cron_task_confirm_script` 被采纳后，`cron-script-approvals.json` 出现以该任务 id 为键的授权快照（含正文指纹、写根、网络档、授权版本）；`cron_task_remove` 删除任务或 `remove` + `create` 替换任务后，旧授权记录被撤销（同 id 不继承）；agent 写类工具与沙箱内命令写不了该文件。
12. **运行时比对（端到端正反场景）**：脚本内容不变、手改配置把 `net_hosts` `[]` → `[x]` ⇒ 扩网、`approval_required_for_script`、不发起；旧任务无授权记录 ⇒ 未确认、不发起、不写 `last_fired`；复用 id（`remove` + `create`）⇒ 旧授权撤销、新任务需重新确认；目标 vault 切换 ⇒ vault 稳定 id 不符、不发起；仅改 `interpreter` / `script_args` 或扩大 `write_dirs` ⇒ 扩、不发起；纯收窄（缩目录、`outbound_unrestricted` → `offline`）⇒ 宿主原子收窄授权记录并持久化、无需重新确认；缩目录后再放大 ⇒ 已撤回范围不可借旧值恢复、`approval_required_for_script`；收窄持久化失败 ⇒ 不运行；重启后收窄仍生效（不可恢复更宽权限）。
13. **不一致不运行**：`cron-script-approvals.json` 缺失、损坏、或与任务配置扩 / 混合扩缩时，脚本任务不发起、不写 `last_fired`（纯收窄按 D6 原子收窄、不属此列）；任务写入与授权写入非原子事务产生的任何不一致状态 MUST 不运行。

## 与在途 change 的衔接

- **归档顺序**：`add-cron-task-visibility-dec20` 已于 2026-12-23 归档（它 MODIFIED 了同样四条 requirement，已并入 living spec）。本 change 对 cron 七条 requirement 的 MODIFIED 以归档后的 living 现行正文为基，正文已按归档后的 living 核对；其中「运行记录」「对话式任务注册」「通知的投递与点击唤起」三条以 `add-cron-run-landing-dec22` 归档后的 living 为基（含它并入的落地目标段、10 件工具白名单段、通知点击焦点条款与对应 Scenario），正文已按该 living 重做；其中「通用定时任务机制」「任务定义与配置校验」「对话式任务注册」「定时任务能力告知与外部调度器禁令」「运行记录」五条另以 `add-cron-hourly-schedule-dec21` 归档后的 living 为基（含它并入的 `every_hours` 字段口径、应触发时刻判据、`usage` / `missed` 段与对应 Scenario），正文已按该 living 重做；此后若又有 change 改这几条并归档，本 delta 需按新文本重做。
- **三处交叠已改写成 MODIFIED**：「运行记录」「立即运行」「通知的投递与点击唤起」已随该 change 归档进 living spec，`scripts/openspec-archive-check.mjs` 判「MODIFIED 指向的 requirement 不在 living spec 里」为红这条约束不再适用；脚本运行对「运行记录」字段的增量、对「立即运行」交互槽位的例外、对结果通知点击的例外，已按归档后的 living 改写成对这三条的 MODIFIED（正文 = 现行正文 + 本 change 的改动），不再用「增量例外」声明。
- **harness 侧新增一条 MODIFIED**：「vault 权限策略文件」在 living 里、且没有任何在途 change 改它，本 change 对它写 MODIFIED（整条复制现行正文 + 追加 `.lumir/scripts/` 写保护与一条场景）。
- **与跨 vault change 的关系**：目标 vault 未打开时复用其作用域构造与可派发性检查。两份变更均修改「运行记录」，已按归档后的正文合并两组新增内容。
- **另一处交叠**：`fix-cron-rejection-notice-dec21` 已于 2026-12-23 归档，只 ADDED 一条「被拒点击提示的归属与呈现」，与本 change 无 requirement 交叠。
- **归档顺序（有序链，串行）**：add-cron-run-landing-dec22 → add-cron-hourly-schedule-dec21 → add-cron-cross-vault-run-dec21 → add-cron-script-executor-dec22；后一环归档前按前一环归档后的 living 重做底稿。本 change 是这条链的最后一环：
  `add-cron-run-landing-dec22`（第 1 环）已归档，本 change 对「运行记录」「对话式任务注册」「通知的投递与点击唤起」的 MODIFIED 已按含
  落地内容的 living 重做；`add-cron-hourly-schedule-dec21`（第 2 环）已于 2026-12-23 归档（提交 cd158d82），本 change 的五条 MODIFIED 已按含小时级内容的 living 重做；`add-cron-cross-vault-run-dec21`（第 3 环）已于 2026-12-24 归档，现保留「运行记录」中的跨库显示名正文与对应场景。

## 需要 Alex 裁决的点

**无待裁项。** Alex 2026-12-22 的四项裁决已并入 D1–D8 与 D15，Alex 2026-12-24 的网络口径裁决已并入 D2 / D5（脚本能联网、`net_hosts` 非空仅声明用途不是白名单），核心例外按「能力清单 + 运行时强制」的前提接受；其余各条为编排方代裁（D9–D14），Alex 可在节点 1 逐条否决。

两项**事实性探针**已于 2026-12-23 完成，结论与第一版口径写在 [ADR 0016](../../../../docs/adr/0016-script-executor-approval-dec22.md) 第 6 节（探针报告 `.local/probes/cron-script-policy-dec23/report.md`）：

1. 沙箱能否按单个任务把可写根收窄到声明的目录：**已核实可行**（`render_strict` 加「不放开临时目录」开关，声明目录之外含 `/tmp` 的写入被拒）。
2. 能否按主机限制联网：**已核实不可行**（Seatbelt 无按主机 / IP 白名单）。第一版（技术取舍，Alex 原话只表达「需要联网」）：非空 `net_hosts` 仅主动出站、不受限制（仅声明用途、批准卡醒目风险确认），空 `net_hosts` 网络关闭（离线 loopback 与仅出站已在实现分支实测，`script_offline_cannot_reach_loopback_but_approved_can`，66 passed / 0 failed，证据 `.local/missions/cron-script-network-dec24/report.md`；真实网站外联、TLS 握手与真实入站监听仍未实测）。

## 节点 2 · 归档前（2026-12-24）

**验收裁决**：2026-12-24 Alex 原话「B」。仅本批采用分层验收：重复组合按自动化与直接观察分别列证；原生保留本人实际批准离线和本机回环两项。没有改变运行时权限、系统审批或长期规则。

1. 节点 1：Alex 采纳脚本提案、严格沙箱和能力清单；2026-12-24 明确「我需要脚本能联网」。联网表示不受限主动出站，不承诺白名单。
2. 独立评审：运行、存储、批准转交、界面及验收修订均已复核；`candidate-review-b` 接受 `25c50158`。详见主仓 `.local/missions/cron-rejoin-dec24/script-close-review.md`。
3. 清单 42 项均有处置。13 组批准前预览与无批准拒发见 `.local/acceptance/cron-20261224-1940/验收报告.md`。脚本更新、重确认、越界、超时、撤销、权限收窄与重复系统点击的未跑组合按 B 豁免原生重跑，不记作通过。
4. 验收副本分别注册两条静默任务，时刻设为过去，用户分别采纳后用菜单「立即运行」验证，未将手动执行冒充真实定时器到点。脚本执行阶段无模型会话、通知或额外确认，授权记录与定时水位未变。
5. 有序链第 4 环，跨库归档 `eab7d8c4` 已经审计。运行记录新增内容与前一环叠加后保留八个不同场景。归档前增量审计、严格校验、单一队列与文档检查见主仓 `.local/missions/cron-rejoin-dec24/script-prearchive.log`。

| 状态 | 结果与证据（路径相对主仓） |
|---|---|
| implemented | 是，`25c50158` 含已复核候选。合成验收副本的产品代码与它一致。 |
| released | 否，本批不发布安装版。 |
| machine PASS | 非全绿。`GATE RESULT: 26/27 PASS（SKIP 0，沿用 0）`，退出码 1。`.local/missions/cron-rejoin-dec24/b-script-all.log`：冷启动中位数 129.40 ms，缺相对滚动基线；视觉两跑道 2398 + 1205 通过。常驻内存 282.03 MB 超 250 MB；按 Alex 2026-12-23「1」的既有红灯处理，不修改阈值。同机交错重测四轮均无污染，主线峰值 269.98 / 269.39 MB，候选 267.84 / 270.58 MB；见同目录 `paired-memory/`。 |
| native PASS | B 要求的两项实机直接验证通过，非完整套件 PASS。本人采纳后，离线写出标记（22 ms），联网脚本收到本机固定回复（27 ms），桩恰好收到一次连接；均退出 0。见 `.local/acceptance/cron-live-b-2152/验收报告.md` 及 `b-result.json`。未测试公网或入站。 |
| archived | 归档前：否。以归档后正式 `--archived` 结果为准。 |

## 节点 2 · 归档后（2026-12-24）

- archived：是，归档提交 `6accfbb8`。归档前最终实机与文档证据由 `review-real-consent` 对 `afde4030` 独立复核为 clean / merge。最后视觉档 `GATE RESULT: 20/20 PASS（SKIP 0，沿用 1）`，退出码 0，见主仓 `.local/missions/cron-rejoin-dec24/final-accepted-visual.log`。
- `Totals: + 4, ~ 8, - 0, → 0`；`Specs updated successfully.`。归档后修链 4 处，校验 783 条相对链接全部可达，内置 skill 无变化并通过自验。
  - `6：../../../docs/adr/0015-cron-task-delegation.md → ../../../../docs/adr/0015-cron-task-delegation.md`（本提案行号）。
  - `6：../../../docs/adr/0016-script-executor-approval-dec22.md → ../../../../docs/adr/0016-script-executor-approval-dec22.md`（本提案行号）。
  - `8：../archive/2026-12-23-add-cron-task-visibility-dec20/proposal.md → ../../archive/2026-12-23-add-cron-task-visibility-dec20/proposal.md`（本提案行号）。
  - `204：../../../docs/adr/0016-script-executor-approval-dec22.md → ../../../../docs/adr/0016-script-executor-approval-dec22.md`（本提案行号）。
- `--archived` 审计 PASS：8 条 MODIFIED、154 段，人工恢复 0 段、声明认领 0 段。12 条新增或修改的 requirement 归档前后逐条对照，11 条逐字相同，另一条仅空行数量变化；「运行记录」8 个场景均在且无重复。输出见同目录 `script-archive-run.log`、`script-parity-after.json` 和 `script-final-docs.log`。
