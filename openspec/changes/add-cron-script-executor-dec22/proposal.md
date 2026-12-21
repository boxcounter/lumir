# Proposal: cron 脚本执行者——任务可声明由脚本执行，运行期按指纹放行

- Change ID: add-cron-script-executor-dec22
- 日期: 2026-12-22
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: [ADR 0015](../../../docs/adr/0015-cron-task-delegation.md) 第 4 条；落地拆分第 4 项的一半（脚本执行者）；例外口径见 [ADR 0016](../../../docs/adr/0016-script-executor-approval-dec22.md)（proposed）
- 依据调查: 本机只读调查备忘录 `.local/reports/script-executor-landing-dec22.md`（261 行，git 外）
- 依赖: 在途 change [add-cron-task-visibility-dec20](../add-cron-task-visibility-dec20/proposal.md) 必须先归档；跨 vault 后台运行（`add-cron-cross-vault-run-dec21`，另分支在途）落地后脚本任务才在目标 vault 未打开时运行

## 先看这里

定时任务今天只能由 agent 执行：到点起一个无人值守的模型回合，按 `prompt` 干活。
ADR 0015 第 4 条要的是另一条路：**规则固定的工作交给脚本，不调模型**——每小时拉外部数据写进 vault，成本不随频率线性增长。

本 change 落这条路的执行者一半（落地动作——运行结果回报位置、点击通知打开并定位——按 ADR 0015 拆分另立 change）：

- 任务可声明执行者为脚本：脚本是目标 vault 内的普通文件，创建任务时由 agent 代写。
- 用户在批准卡上看到脚本全文、路径与内容指纹并确认；**这次确认即授权**。
- 运行期不再逐次送 ask / review 判定，改为**每次运行前校验脚本内容指纹**：改动过就拒绝运行并给一句人话，重新确认走同一张批准卡。
- 沙箱、deny 清单、策略文件保护、命令规则 `forbid` 一律不变；脚本的写入范围就是目标 vault 策略生成的沙箱可写根。

## Why

事实与行号来自上面的调查备忘录（除单独标注外，代码行号以 `master@22c58550` 为准）：

1. **同一个脚本、三种 argv 形态得到三种判定结论**（备忘录 15、65–68 行）：`bash <文件>` 整条按无法切段处理（越界动作）；`bash -c "<≤4KB 且可切段的脚本>"` 逐段匹配必审清单；`python3 <文件>` / `./x.sh` 不命中任何规则、免审直接执行。
2. **后果让脚本任务在多数 vault 里不成立**（备忘录 66 行）：`review` 档每次运行花一次审查模型调用；`ask` 档无人值守必然被拒，脚本永远不跑；`full` 档直接执行。三档对同一个脚本给出三种行为。
3. **审查模型看不到脚本体**（备忘录 16、69 行；`review_gate.rs:1-11`、`:123-137`）：输入只有用户消息与待审动作，它能看到的只有「要跑一个脚本」。`review` 档的代批对脚本没有实质把关，只花模型调用——与 ADR 0015 第 4 条「不调模型、成本不随频率线性增长」的初衷直接冲突。
4. **必审清单对脚本内部命令完全失效**（备忘录 68 行；living spec `openspec/specs/harness/spec.md:6822` 已写成已知限制）：`rm`、`git push`、`curl -X POST` 写在脚本里不会触发任何送审。
5. **脚本绕开 vault 内写重定向与读账本 / revision CAS**（备忘录 17、70 行）：脚本对 vault 的写入只受沙箱边界约束。
6. **存放位置有硬约束**（备忘录 18、71 行）：Lumir 配置目录对沙箱读写都拒；`.lumir/` 对写类工具与沙箱都只读。⇒ 脚本放目标 vault 内的普通文件。
7. **授权面现成**：定时任务的创建与删除在任何档位都进人的批准闸（`permissions.rs:257-267`），批准卡是天然的确认面；而 agent 用 `vault_create` 写脚本本身免审（`permissions.rs:274-314`），所以**运行期指纹是唯一拦截点**。
8. **ADR 0016 已给出例外口径**（本 change 的上位决策）：运行期不再逐次送审，改为运行前指纹校验；不变量一律不变。

## 已定方案（代裁）

以下各条是编排方依据 ADR 0015 / ADR 0016 / 既有裁决做的代裁，spec 增量已按此写就。**Alex 可在节点 1 逐条否决**；否决哪条，改哪条对应的 spec 增量即可，其余不受影响。

### D1 脚本放在目标 vault 内，作为普通文件

- **内容**：任务配置只存 vault 相对路径、解释器、参数与确认时的内容指纹；脚本由用户或 agent 经既有 vault 写工具写入 vault（`.lumir/` 之外、deny 路径之外）。
- **依据**：备忘录 98–102、119 行（方案 S2）；配置目录沙箱读不到、`.lumir/` 写不了（备忘录 18、71 行）。
- **被否备选**：① 内联在任务配置里——代码进 `config.json`，与「配置即数据」有张力，用户在 Lumir 里看不到也改不了（备忘录 92–96 行）；② 放 Lumir 配置目录——要在 ADR 0011 的配置目录整体保护上开例外（备忘录 104–108 行）。

### D2 创建时的批准卡确认即授权，运行期不再逐次送审

- **内容**：`cron_task_create` 创建脚本任务时，批准卡展示脚本全文、vault 相对路径、内容指纹、解释器与参数、当前沙箱级别与可写范围摘要、网络与外传说明；用户采纳即授权。运行期 MUST NOT 调审查模型、MUST NOT 进批准闸、不因审批档位产生差别。
- **依据**：ADR 0016 第 1 节第 2、3 条；备忘录 213 行（推荐 J2）。
- **被否备选**：① 原样判定（备忘录 J1）——`ask` 档脚本永不运行、`review` 档每次花一次无信息量的模型调用；② 运行期把脚本全文交审查模型（备忘录 J3）——改 ADR 0011 第 7 节的输入组成，且每天 N 次调用。

### D3 运行前强制校验内容指纹

- **内容**：每次运行前用 `fs_io::file_revision`（内容 sha256）比对脚本当前内容与任务配置里确认时的指纹。不一致 ⇒ 拒绝运行（按「运行被跳过」处理，不写 `last_fired`），落诊断，给一句人话「脚本已改动，确认后才会再运行」。重新确认走同一张批准卡，只更新指纹。
- **依据**：ADR 0016 第 1 节第 4 条；`fs_io.rs:1459-1463`；备忘录 81 行。
- **边界**：指纹只覆盖脚本文件本身，不覆盖脚本读到的其他文件与外部状态。

### D4 判定口径：只有 `forbid` 仍然拦

- **内容**：脚本运行 MUST NOT 走越界动作的档位分路；vault 命令规则的 `forbid` 命中解释器或脚本路径时仍然确定性拒绝（不运行）；deny、沙箱、策略文件保护、`.git` 只读、祖先链保护、委托通道拦截一律不变；脚本执行者 MUST NOT 使用 `escalate`；沙箱无法建立时 fail-closed。
- **依据**：ADR 0016 第 2 节；`permissions.rs:238-245`（第 1 层 forbid）、living spec `harness` 的「cli_run 沙箱」「必审命令规则」条。

### D5 写入范围与网络：不新增、不放宽

- **内容**：脚本的写入范围 = 目标 vault 策略生成的沙箱可写根（严格级别：目标 vault 根 + 该 vault 策略里已有的 `write` 授权 + 临时目录；`.lumir/` 与 `.git/` 只读）。网络按目标 vault 的沙箱策略——今天全开，拉外部数据不需要任何额外授权；反之把 vault 里非 deny 的内容发出去也不需要。批准卡 MUST 写明这两点。
- **依据**：ADR 0016 第 2 节与「网络今天是怎么放行的」；`sandbox.rs:455-469`；`sandbox_spec.rs:326-341`；备忘录 47、50、82、83 行。

### D6 失败收口按触达策略，跳过与终态分开

- **内容**：运行被发起（交接被接受）即写 `last_fired`；非零退出码与超时是终态 `failed`，当日不重试。运行未被发起（脚本不存在 / 不可读、指纹不符、`forbid` 命中、沙箱不可用、策略非法、目标 vault 不可派发）按「运行被跳过」处理，不写 `last_fired`。三档触达策略照旧收口。
- **依据**：living spec `cron` 的「三档触达策略」「触发去重状态与持久化」条（运行失败、运行被跳过、通知投递失败 MUST NOT 写入 `last_fired`）；备忘录 86 行。

### D7 运行记录：退出码、耗时、失败归类、指纹；不落脚本输出

- **内容**：脚本运行记入在途 change 的同一 `runs` 段，额外记退出码、耗时、失败归类码与确认时的脚本指纹；会话标识字段为空（脚本运行没有会话）。MUST NOT 记脚本 stdout / stderr、脚本全文、脚本路径、vault 绝对路径。
- **依据**：备忘录 87 行；输出不落（不设尾部上限、不做脱敏）的取舍见 D9。

### D8 与在途 change 的三处交叠用「增量例外」表达

- **内容**：「运行记录」「立即运行」「通知的投递与点击唤起」三条由在途 change `add-cron-task-visibility-dec20` 以 ADDED 定义或 MODIFIED 改写；本 change 不对它们写 MODIFIED，而是在本 change ADDED 的两条 requirement 里显式声明脚本运行的例外（记录字段增量、无会话的立即运行、无会话的结果通知点击）。
- **依据**：`scripts/openspec-archive-check.mjs` 判「MODIFIED 指向的 requirement 不在 living spec 里」为红；跨 vault change 的同一处置（其 proposal「与在途 change 的衔接」）。

### D9 运行记录不落脚本输出的尾部

- **内容**：运行记录只留退出码、耗时、失败归类码与确认时的脚本指纹；MUST NOT 落脚本 stdout / stderr 的任何片段（不设尾部上限、不做脱敏）。要排查就让脚本自己把日志写进 vault。
- **依据**：退出码 + 失败归类 + 指纹已足够定位「哪一次、哪一版脚本、怎么失败的」；脚本输出可能含 vault 正文，落进 `cron-state.json` 就多一处私密内容的落点。
- **被否备选**：留尾部 N 字符（原推荐口径：最多 2,000 字符、只取 stderr 尾部、落盘前脱敏去掉绝对路径与疑似凭据赋值行）——代价是状态文件多一处可能含正文的内容，且脱敏规则本身要长期维护。

### D10 超时：缺省 60 秒，任务可声明 1–1800 秒

- **内容**：脚本运行沿用「整次调用截止时间 + 进程组清理」，缺省 60 秒；任务可声明 `timeout`（整数秒，闭区间 1–1800），缺省与闭集合外回落见「任务定义与配置校验」。
- **依据**：缺省与 `cli_run` 一致（`tools.rs:2337-2342` 的 `CLI_TIMEOUT_MS`），不新增第二个默认值；`cli_run_within` 的 `timeout_ms` 已参数化（`tools.rs:2589-2599`），拉外部数据的任务显式写 `timeout`。
- **被否备选**：缺省 300 秒——代价是忘记写 `timeout` 的慢脚本会占住进程组更久，且与既有工具的默认值不一致。

### D11 解释器由任务显式声明（闭集合，缺省 bash）

- **内容**：任务声明 `interpreter`，闭集合 `bash` / `sh` / `zsh` / `python3` / `node`，缺省 `bash`，闭集合外回落缺省并保留任务 + warning；运行 argv 固定为 `[interpreter, <script>, ...script_args]`。
- **依据**：闭集合避免把任意可执行路径交给配置；缺省 `bash` 覆盖绝大多数脚本；显式声明让「用哪个解释器跑」在批准卡上可见。
- **被否备选**：固定 `bash`——会把「拉数据后处理」这类脚本排除在外。

### D12 重新确认走只更新指纹的入口，不沿用删除 + 新建

- **内容**：新增面板按钮与工具 `cron_task_confirm_script`（取 `id`，只更新该任务的 `script_sha256`，不改任何其他字段，仍走人的批准闸、同一张卡）。
- **依据**：「我只想确认这次改动」不该表达成「删掉再排一次」；删除 + 新建会丢掉运行记录、任务 id 与已选定的名称，还要求重走一遍名称选择。
- **被否备选**：沿用 `remove` + `create`——代价如上，且用户会以为任务被换掉了。

### D13 批准卡对脚本正文做既有必审清单的静态扫描并标出命中命令

- **内容**：批准卡在展示脚本全文的同时，对脚本正文做一次既有必审清单（`command_rules` 的切段与匹配）的静态扫描，标出命中的命令（如 `rm -rf`、`git push`、`curl -X POST`）。**仅提示**：不阻断、不改判定、不影响运行期口径，扫描不出结果时也不阻断确认。
- **依据**：本例外之后必审清单对脚本内部命令完全失效（清单只看 argv，看不到脚本体）；扫描让「脚本里有 `rm -rf`」在确认那一刻就摆在人眼前，代价只是批准卡多一段与一次静态扫描。
- **被否备选**：不做（批准卡只展示全文）——代价是清单失效后没有任何机器提示，全靠人读脚本。

### D14 ADR 0016 是有边界例外，不把 ADR 0011 标 superseded

- **内容**：新增 ADR 0016 记录例外边界，ADR 0011 的状态保持 `accepted`，正文不改。
- **依据**：`docs/process/adr-lifecycle.md` 的「变更既有决策」针对的是推翻原决策；本例外只对「用户已在批准卡确认过的脚本」这一条路径放宽运行期判定，ADR 0011 的沙箱、deny、策略文件保护、`forbid`、必问人的工具全部照旧，标 superseded 会让读者以为整套权限模型被替换。
- **被否备选**：把 ADR 0011 标为 `superseded by ADR-0016` 并改写其正文——代价是掩盖「其余条款仍然生效」这件事。

## What Changes

逐条对应 `specs/cron/spec.md` 与 `specs/harness/spec.md` 的增量：

1. **`specs/cron/spec.md` · MODIFIED「通用定时任务机制」**：任务可声明执行者（`executor`：`agent` 缺省 / `script`）；脚本任务的载荷是 vault 内的脚本文件，不送入任何模型回合。
2. **`specs/cron/spec.md` · MODIFIED「任务定义与配置校验」**：新增 `executor` / `script` / `script_sha256` / `interpreter` / `script_args` / `timeout` 六个字段的口径与非法处置。
3. **`specs/cron/spec.md` · MODIFIED「对话式任务注册」**：`cron_task_create` 接受执行者与脚本参数（脚本任务的 `prompt` 不必填）；新增 `cron_task_confirm_script`（只更新指纹，仍走人的批准闸）；批准卡呈现指向 harness 的新条。
4. **`specs/cron/spec.md` · MODIFIED「定时任务能力告知与外部调度器禁令」**：「定时任务」固定段补脚本任务的告知（何时用脚本、脚本必须自包含、批准卡会展示全文与指纹、改动后需重新确认、脚本不调模型）。
5. **`specs/cron/spec.md` · ADDED「脚本执行者」**：存放位置、运行通道、判定口径、指纹校验、写入范围、网络、跨 vault 依赖、不调模型。
6. **`specs/cron/spec.md` · ADDED「脚本运行的记录、超时与失败收口」**：记录字段与闭集合例外、超时默认值与可配置性、失败归类闭集合、跳过与终态的 `last_fired` 口径、触达策略收口、无会话的立即运行与结果通知点击。
7. **`specs/harness/spec.md` · ADDED「已确认脚本的执行判定」**：脚本执行者不是模型工具调用，不走越界动作的档位分路；`forbid`、deny、沙箱、策略文件保护仍然生效；不使用 `escalate`；沙箱不可用 fail-closed。
8. **`specs/harness/spec.md` · ADDED「脚本任务的批准卡呈现」**：批准卡必须展示的六项内容、脚本正文的必审清单静态扫描提示、无次级动作、判定依据行、无人值守不出现。

## Non-goals

- **落地动作**（运行结果回报位置、点击通知打开文件并定位、编辑器「打开文件并定位」入口）：ADR 0015 拆分第 4 项的另一半，另立 change。备忘录 215 行建议先落它（对 agent 执行者也有用）；本 change 不依赖它，但脚本任务的结果通知点击在本 change 里只唤起窗口并打开任务列表。
- **系统级守护**：仍只在 Lumir 进程运行时评估与执行（ADR 0015 第 2 条）。
- **脚本的版本管理、分享、跨 vault 复用**：脚本随目标 vault 走，不做版本历史、不做分享。
- **任意 vault 的通用后台上下文**：只放开 cron 脚本任务这一条路径（与跨 vault change 的同一 non-goal）。
- **小时级调度与按触发时刻去重**：ADR 0015 拆分第 2 项，另立 change。
- **不改沙箱模型、策略文件格式、审批档位、审查模型输入**：全部沿用 ADR 0011 既有口径。
- **不给脚本执行者网络开关、`escalate` 或独立权限系统**。

## Impact

- **影响的 specs**：`cron`（2 ADDED + 4 MODIFIED）、`harness`（2 ADDED）。
- **影响的代码**（实现期，不在本 change 的起草范围）：`src-tauri/src/config.rs`（任务字段校验）、`src-tauri/src/cron.rs`（脚本运行的发起、跳过与终态归类、`runs` 写入）、`src-tauri/src/harness/tools.rs`（`cron_task_create` 参数、`cron_task_confirm_script`、脚本执行入口复用 `cli_run_sandboxed`）、`src-tauri/src/harness/permissions.rs`（脚本执行者的判定入口）、`src-tauri/src/harness/prompts/cron-reference.md`（固定段）、前端任务面板与批准卡文案、`src/bindings/**`（ts-rs 重导出）、`lumir` skill 重新生成。
- **验收面**：`cargo test`（字段校验、指纹、失败归类、沙箱逃逸用例）、`scripts/acceptance/scenarios/`（脚本任务 `run-then-notify` / `silent-run` 各一条、指纹不符一条）、既有 cron 与权限场景回扫（改判定口径必须回扫闸期望）。
- **关联约束**：冷启动 <300ms 不受影响（脚本运行不进启动路径）；不改写源文件铁律不受影响（本 change 不碰 vault 内容）；信息卫生——运行记录不落脚本输出、脚本全文与 vault 绝对路径。

## AI 入口

- **`cron_task_create`**：新增 `executor` / `script` / `script_sha256` / `interpreter` / `script_args` / `timeout`；`executor = script` 时 `prompt` 不必填，`script` 与 `script_sha256` 必填。
- **`cron_task_confirm_script`**：新增工具，取 `id`，只更新该任务的 `script_sha256`；仍走人的批准闸（任何档位）。
- **批准卡**：`cron_task_create`（脚本任务）与 `cron_task_confirm_script` 的批准卡展示脚本全文、路径、指纹、解释器与参数、沙箱级别与可写范围、网络与外传说明，以及脚本正文里命中必审清单的命令提示（仅提示）。
- **「定时任务」固定段**（`src-tauri/src/harness/prompts/cron-reference.md`）：补脚本任务的使用纪律（见 What Changes 第 4 条）。
- **`lumir` skill**：生成器只读 living spec，本 change 归档时由归档包装器重新生成并 `--check`；起草期不需要重新生成。

## 验收判据（外部信号，不靠自评）

照备忘录 §4.3（226–235 行）并按本 change 的范围收窄：

1. **指纹**：改动脚本一个字节后，下一次到点运行不执行、落一条明确终态（跳过 + 归类 `fingerprint_mismatch`）、不写 `last_fired`、面板出现人话提示；重新确认后当日下一次拉取触发恢复运行；改回原内容后同样恢复。
2. **沙箱边界**（macOS 真实 `sandbox-exec`，进 `cargo test`）：脚本运行读 deny 路径、写 `.lumir/`、写其他 vault、写配置目录全部以权限错误失败。
3. **判定口径**：三种 argv 形态（`bash <文件>` / `bash -c` / `python3 <文件>`）在 `review` / `ask` / `full` 三档下的处置各一条断言——脚本执行者一律直接执行、不调审查模型、不进批准闸；`forbid` 命中一律拒绝。
4. **失败收口**：非零退出码、超时、沙箱不可用、策略非法、脚本不存在、脚本不可读、指纹不符、`forbid` 命中各落一条明确终态，且跳过类不写 `last_fired`。
5. **不落敏感输出**：`cron-state.json` 与诊断日志里 grep 不到脚本 stdout / stderr / 脚本全文 / vault 绝对路径。
6. **不调模型**：一次脚本运行前后没有任何模型请求、没有会话建立、没有会话留存写入。
7. **批准卡**：创建与重新确认两张卡都展示脚本全文（不截断）、路径、指纹、沙箱级别与网络说明；脚本正文里命中必审清单的命令被标出（仅提示，不阻断确认）；卡上没有次级动作。
8. **真机验收场景**：脚本任务 `run-then-notify` 一条、`silent-run` 一条、指纹不符一条。

## 与在途 change 的衔接

- **归档顺序**：本 change 对 cron 四条 requirement 的 MODIFIED 以 `add-cron-task-visibility-dec20` 的 delta 版本为基（它 MODIFIED 了同样四条）。本 change MUST 在它归档之后归档；它若再改这几条，本 delta 需按新文本重做。
- **不对在途 ADDED 的 requirement 写 MODIFIED**：「运行记录」「立即运行」「modeline cron 指示器与任务列表」由在途 change 以 ADDED 定义，living 里尚不存在；`scripts/openspec-archive-check.mjs` 判「MODIFIED 指向的 requirement 不在 living spec 里」为红。脚本运行对「运行记录」字段闭集合的增量、对「立即运行」交互槽位的例外、对结果通知点击的例外，都写在本 change ADDED 的「脚本运行的记录、超时与失败收口」里，并显式声明是增量例外。
- **与跨 vault change 的关系**：目标 vault 未打开时脚本任务依赖 `add-cron-cross-vault-run-dec21` 的 vault 作用域构造与可派发性检查；本 change 不重复定义，只声明依赖与「第 3 环未落地时同样不运行」。该 change 的 delta 与本 change 无 requirement 交叠（它改「运行时定时守护」「运行装配与会话形态」「跨 vault 无人值守后台运行」与 harness 的三条，本 change 都不碰）。
- **另一处交叠**：在途 change `fix-cron-rejection-notice-dec21` 只 ADDED 一条「被拒点击提示的归属与呈现」，与本 change 无 requirement 交叠。

## 需要 Alex 裁决的点

本 change 只剩一条需要 Alex 裁决；其余各条已由编排方代裁写进上面的 D1–D14，Alex 可在节点 1 逐条否决。

1. **ADR 0016 的核心例外是否接受：创建时确认即授权、运行期不再逐次送审、每次运行前校验指纹。**
   - 接受：脚本任务按 D1–D14 落地，脚本执行者进实现。
   - 拒绝（改回原样判定，即脚本运行仍按 ADR 0011 第 5 节第 6 条处理）会有三条后果：
     1. **`ask` 档 vault 里脚本永远不跑**：无人值守遇到越界动作按拒绝回送，`bash <文件>` 这类形态恒为越界动作 ⇒ 脚本任务在 `ask` 档 vault 里永不运行。
     2. **`review` 档每次运行花一次没有信息量的审查模型调用**：审查模型看不到脚本体（输入只有用户消息与待审动作），它能看到的只有「要跑一个脚本」；小时级任务一天 24 次调用，直接抵消 ADR 0015 第 4 条「不调模型、成本不随频率线性增长」的收益。
     3. **脚本任务在多数 vault 里不成立**：只有 `full` 档能跑，而 `full` 档没有逐次把关也没有审查；同一个脚本在三种档位下三种行为（`bash <文件>` 越界、`bash -c` 逐段匹配、`python3 <文件>` 免审）。
   - 换句话说：拒绝即等于「不做脚本执行者」，除非同时接受 J3（运行期把脚本全文交审查模型）——那要改 ADR 0011 第 7 节的输入组成，且每天 N 次调用。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔实现后填 commit hash〕 |
| released | 不适用 | 〔本批不打包〕 |
| machine PASS | 否 | 〔实现后填 GATE RESULT 原文行 + 退出码〕 |
| native PASS | 否 | 〔实现后填场景 id + .local/acceptance/... 的 status.txt〕 |
| archived | 否：待归档 | 〔归档提交 hash + --archived PASS 读数〕 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。
