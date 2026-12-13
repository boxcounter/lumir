# ADR 0011: harness 权限重做——OS 沙箱定边界、审查模型代批、vault 内策略文件定路径

- 状态: accepted
- 日期: 2026-12-12
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 修订: 2026-12-12（accepted 后同日修订：审批档位与沙箱级别拆成两个独立设置；沙箱新增「关闭」级别作为应急出口，只能由人直接操作；第 1 节不变量改为沙箱开启时成立；第 4 节「沙箱无法建立时命令走审查模型」勘误为「`cli_run` 拒绝执行」，因为原写法会让审查模型的批准解除 deny）；2026-12-13（第 2 环实现与评审后：§4 委托通道一行与前提段按 Alex 选项 A 改写，§6 补沙箱外服务、宽松级别自动执行位置、既有副本三条已知限制；§6 deny 接入点改为 agent 专用闸）

## 裁决记录

起草前的对齐（2026-12-12，同一会话内）中，Alex 的原话：

- 目标：「彻底改进目前的3档权限（实际上只有full access档勉强可用，前2档因频繁要求授权已彻底弃用，而full access在稍微复杂一点的场景里依然存在很大的干扰）」；次要诉求是隐私保护，附属诉求是跨 vault 访问可配置。
- 隐私的威胁模型：「防的是后者，也就是agent的主动尝试，也读不到、到不了模型provider。」
- 凭据边界：「赞同你的建议」（即：agent 完成任务必须用到的凭据，接受它理论上能被读到；隐私目标限定为 vault 里的私密内容）。
- 间接通道：「量力而为，不能为了追求 100% 杜绝而让解决方案高一个量级、超出待解决问题。」
- 网络：「简单起见，是不是只管文件系统？」；对「第一期每个 vault 一个网络开关，外加命令规则送审」：「采纳。」随后补充「我几乎绝大多数 vault 里都需要做深度研究和调查，这意味着都需要联网」，对「第一期去掉网络开关，`cli_run` 始终能联网」：「选 A。」（以后者为准）
- 配置位置：「我选择 A。先有、后优化。」（A = 全部放在 vault 内）
- 兼容：「可以直接废掉，我也希望重新做，奔着我们的目的。」
- 审查模型的输入：「只给它看你的消息和待审动作」。
- 定时任务的创建与删除：「对，继续问我。」
- 档位存放位置（写在 vault 策略文件里）与 vault 之间默认互不可见：「这两项我都采纳你的推荐。」
- 三档方案（审查代批 / 逐个问我 / 完全放开，见 Decision 第 5 节对照表）：「采纳三档方案。」
- ADR 评审（2026-12-12）：「通过。」
- 委托通道（2026-12-13）：送裁时选项 A 的原文是「维持现状，在文档里写明这个限制」（另有 B / C / D 三个加规则的选项）；Alex：「我选择 A 维持现状，如实写明限制。」据此只改文档，不加面板说明。
- 沙箱应急出口（accepted 后追问，2026-12-12）：对「要不要留一个无沙箱的应急出口」：「要留一个。我们是否应该 step back 重新设计档位？」；对「A. 三档不变，另加一个只有人能动的沙箱开关 / B. 拆成两个独立旋钮：档位 × 沙箱（严格 / 宽松 / 关闭）」：「B」。
- 起草后补充的诉求（2026-12-12）：「我希望用户能通过 harness 来配置，比如“始终允许你（harness）以只读权限访问项目的代码仓库，请你配置”。」

## Context

### 问题现场

- Alex 在一个 vault 里讨论产品需求，需要用 CLI 连云端数据仓库做基础分析。每条命令都包在 `bash -lc` 里，在 `full_access` 档下仍然条条弹批准卡；到后面 Alex 不再看内容，只要弹出就批准。批准卡因此失去了把关作用。
- 原因在结构上，换档解决不了：
  - 判定管线第 3 层是危险黑名单，与档位无关，「任何档都问，含 full_access」；shell 包装器在黑名单里，只有受限解包后判为只读的形态豁免（`src-tauri/src/harness/permissions.rs:1-30`，`openspec/specs/harness/spec.md:220`）。
  - 用户 allow 规则在第 4 层，排在黑名单之后，配了也绕不过（`permissions.rs:13-14`）。
  - 会话批准缓存按工具名加主体串记录（`src-tauri/src/harness/permission_cache.rs:63-77`），每条查询命令都不同，缓存命中不了。
- 现在没有任何 OS 层的约束（仓内没有 sandbox 实现）。黑名单是唯一的安全手段，所以只能「什么都问」。
- 读这个方向没有边界：读类工具与只读白名单命令三档都直接放行（`spec.md:220`），`cli_run` 继承应用的完整环境变量、可以读用户权限下的任何文件（`src-tauri/src/harness/tools.rs:1553-1591`）。

### 外部参照（本轮抓取，原文存于本机 `.local/research/permissions/`）

- 三家主流产品收敛到同一结构，分三层：确定性放行（只读、项目内编辑、用户规则）；shell 命令在 OS 沙箱内自由执行；越出沙箱边界或命中「必审」规则的动作交给另一个模型审查，审查拒绝后主 agent 换一条更安全的路，或停下来问人（[Codex Manual「Auto-review」节](https://developers.openai.com/codex/codex-manual.md)、[How we built Claude Code auto mode](https://www.anthropic.com/engineering/claude-code-auto-mode)、[Cursor Run modes](https://cursor.com/docs/agent/security/run-modes)；Cursor 该页现以 Grok Build 名称出现）。
- 审查模型拦的类别基本一致：把敏感数据发往不受信任的目的地、翻找凭据、持久性削弱安全设置、不可逆破坏（[Codex guardian policy](https://github.com/openai/codex/blob/rust-v0.167.0/codex-rs/prompts/templates/guardian/policy.md)）。Anthropic 另列「agent 自行推断的目标参数」与「绕过安全检查」。
- 厂商自测数据：Codex 审查模式下等人批准的次数约为手动模式的 1/200，越界请求 99.1% 被自动通过，合成越界集召回率 90.3%（[OpenAI Auto-review](https://alignment.openai.com/auto-review/)）。Claude Code 在 1 万条真实调用上误拦率（False Positive Rate，FPR）0.4%，在 52 个真实越界动作上漏放率（False Negative Rate，FNR）17%（Anthropic 同上）。
- 三家都明确审查模型不是安全边界（Codex：红队发现可被误导放行，「不期望这类系统提供确定性保证」；Cursor：「Auto-review is not a security boundary」）。所以确定性的保证只能来自沙箱。
- 读边界：Codex 默认允许读全盘，理由是工具链要读工作区外的文件，并明说这会让别处的 API key 也可读；它的权限配置支持对路径或 glob 设 `deny`，也能配成只开放工作区和最小系统路径（[Inside the Codex sandbox](https://openai.com/index/inside-the-codex-sandbox/)、Codex Manual「Deny reads with exact paths or globs」节）。Cursor 提供 System / Workspace 两种读边界加读白名单。
- 两个执行点：Claude Code 的内置 Read / Edit 工具由 Claude Code 自己执行，沙箱不约束它们，要另靠权限规则（[Claude Code sandboxing](https://code.claude.com/docs/en/sandboxing)）。Lumir 的 vault 工具同样跑在 Rust 进程内，Seatbelt 管不到。
- 策略文件自保护：Codex 把工作区里的 `.codex`、`.git` 设为只读，防止 agent 改自己的配置或 git hook（Inside the Codex sandbox）。
- macOS 实现：Codex 与 Cursor 都通过 `/usr/bin/sandbox-exec` 使用 Seatbelt。`sandbox-exec` 在 man page 里标为 DEPRECATED，但 macOS 仍在发行，Chrome 与 Chromium 也依赖它，OpenAI 表示会继续使用（Inside the Codex sandbox）。Seatbelt 对网络只能做全开、全关或只放行本机端口；按域名放行需要自写代理（同上，「Network proxy」节）。

### 本仓读码（2026-12-12）

| 事实 | 依据 |
|---|---|
| `cli_run` 只有一个 spawn 点，argv 直传不经 shell 字符串，cwd 固定为 vault 根，60 秒整体超时，按进程组 kill | `src-tauri/src/harness/tools.rs:1553`、`:1558-1563`、`:1586-1591`、`:1402-1407` |
| 另一处 spawn 是取登录 shell PATH 的辅助调用，不受模型控制 | `tools.rs:1454-1464` |
| 一次运行只有一个 vault 根；多个 vault 登记在注册表里，同一时间只开一个 | `src-tauri/src/harness.rs:78-91`、`src-tauri/src/vault_registry.rs:63-94` |
| vault 工具共用 `resolve_in_vault`：拒绝绝对路径与 `..`，canonicalize 后做根内判定，已按 APFS 大小写折叠处理 | `src-tauri/src/fs_io.rs:889-934`、`:1006-1012` |
| `vault_search` / `vault_list` 的候选来自 `scan_workspace` 全量枚举，文件名会出现在结果里 | `tools.rs:901-961`、`:989-1117` |
| 四处读盘绕过 `resolve_in_vault`：AGENTS 三层、skill 索引与 `skill_load`、子代理定义 | `src-tauri/src/harness/context.rs:217-290`、`:326-331`；`tools.rs:1296-1336`；`src-tauri/src/harness/agents.rs:150-196` |
| 图片语义命名默认开启，会把粘贴点前后各至多 500 字正文发给 provider，不经批准闸 | `src-tauri/src/config.rs:872-896` |
| 编辑器上下文只注入当前文件路径和视口行号，不带原文 | `src-tauri/src/harness/turn.rs:104-129` |
| 不存在搜索索引；`vault_search` 每次现扫现读 | `src-tauri/src/index.rs:1-25`（空骨架，无调用者） |
| 已有一条辅助模型调用通道：会话自动命名，独立 provider/model 解析、无工具、低推理档、独立超时 | `config.rs:1370-1420`、`src-tauri/src/harness/llm.rs:953-1030`、`src-tauri/src/harness/title.rs:551-561` |
| 无人值守（cron 定时触发、cron 下的子代理）遇到需批准的调用即中止 | `src-tauri/src/harness/run.rs:93-103`、`src-tauri/src/cron.rs:596-635` |
| 现在没有 vault 内配置文件；`.lumir/` 已是 vault 内目录（存子代理定义） | `agents.rs:180` |
| `PermissionMode` 的消费者：Rust 6 个文件（4 个生产、2 个仅测试），TS 5 个（2 个手写、3 个生成） | `config.rs:822-850`、`permissions.rs:215-265`、`run.rs:623`、`subagents.rs:2846`；`src/harness-panel.ts:907-1012`、`src/copy-data.ts:1246-1295` |

### 为什么写成 ADR

- 这次推翻 harness 的权限模型（三档模式与「黑名单任何档都问」），引入新的执行边界（OS 沙箱）和新的模型调用面（审查模型），影响 harness、cron、子代理、配置、vault 文件布局多个 capability 的结构关系。

## Decision

### 1. 三条不变量（沙箱级别为严格或宽松时成立，任何审批档位都成立）

1. **deny-read 不可解除。** 被策略标为 deny 的路径，agent 的任何工具、任何子进程都读不到，内容不进模型上下文。审查模型的批准、allow 规则、提权请求都 MUST NOT 解除它；只有人改策略文件能改。
2. **agent 不能绕过人改策略。** 策略文件对 vault 写工具与沙箱内进程一律只读。唯一的 agent 写入通道是专用的策略变更工具（第 3 节），每次变更都要人在批准卡上确认。
3. **deny 压过授权。** vault A 授权访问 vault B 时，B 自己策略里的 deny 照样生效。

沙箱级别为「关闭」时（第 4 节），vault 工具与提示词装配仍拦截 deny 路径、仍拒绝写策略文件，但 `cli_run` 不再受约束，三条不变量对 `cli_run` 不成立。「关闭」只能由人直接操作，agent 无法设置；关闭期间面板常驻标明「隐私不保证」。

### 2. 隐私边界的范围

- 保护对象是 vault 里的私密内容：经营数据、个人信息、与任务无关的 key。
- 不保护 agent 完成任务必须用到的凭据。`cli_run` 继续继承环境变量，工具链照常读 `~/.aws` 这类凭据文件；这类凭据理论上能被 agent 读到（Alex 已接受）。审查模型的默认策略拦「去非常规位置翻找凭据」。
- 间接通道按代价取舍（见第 6 节）：覆盖全部低成本的通道，高代价的通道写成已知限制。

### 3. 策略文件放在 vault 内（方案 A）

- 位置：`<vault>/.lumir/permissions.json`（格式随配置即数据的既有口径用 JSON）。文件不存在等于全部取默认值。
- 内容（字段名在 OpenSpec 提案里定）：
  - 审批档位与沙箱级别（见第 4、5 节）。
  - `deny`：相对 vault 根的路径或 glob。
  - `grants`：vault 外的绝对路径，各自标 `read` 或 `write`。其他 vault 也用这一项授权。
  - 命令规则：哪些命令必审、哪些免审（取代现在的 allow / deny 规则表）。
  - 审查指引：给审查模型的白话补充，分「倾向放行」「倾向拦截」两组（参照 Cursor 的 `allow_instructions` / `block_instructions`）。
- 全局 `config.json` 只保留与 vault 无关的项：审查模型用哪个 provider 和 model。
- 策略变更通道：用户可以在对话里让 harness 改策略（例如「始终允许你以只读权限访问项目的代码仓库」）。harness 通过专用工具提交一份结构化变更，批准卡逐条列出变更内容：绝对路径、`read` / `write`、是否指向其他 vault 及该 vault 自己的 deny 是否仍生效。人确认后由 Lumir 进程写入策略文件，下一次调用生效。
  - 这个工具 MUST NOT 交给审查模型代批：放宽自己的权限是自我提权，审查模型只能看到 agent 提交的内容，被注入的文档也可能诱导 agent 提出变更。
  - 无人值守时一律拒绝。
  - 收紧（加 deny、撤授权）与放宽走同一个确认流程，不做区分。策略变更很少发生，一次确认的打扰可以接受，而且因为少见，人会认真看。
  - 先例：Cursor 文档建议直接对 agent 说「我想让每条 AWS CLI 命令都先经过批准」，由 agent 改写 `permissions.json`（[Cursor Run modes](https://cursor.com/docs/agent/security/run-modes)）。
- 已知代价，先有后优化：指向其他 vault 的绝对路径换机器会失效；agent 能读到策略文件，因而知道哪些路径被设为敏感。

### 4. 沙箱：`cli_run` 子进程在 Seatbelt 里跑，分三个级别

- 在 `tools.rs:1553` 这唯一的 spawn 点改为经 `sandbox-exec` 启动，策略在每次调用前由当前 vault 的策略文件生成。子进程树继承限制。
- 不引入第三方沙箱运行时库，直接调用系统自带的 `/usr/bin/sandbox-exec`，Seatbelt 策略由 Lumir 自己生成（Codex、Anthropic 的 `sandbox-runtime`、Cursor 在 macOS 上都是这样做的）。候选库逐一排除的理由：
  - `@anthropic-ai/sandbox-runtime`：Apache-2.0、维护活跃，但它是 Node 库，会把 Node 运行时带进 Rust 应用的启动路径，还自带网络代理，而我们第一期不做代理。
  - `nono`：Apache-2.0、维护活跃、有 Rust crate，但仍在 1.0 之前；库模式把沙箱不可逆地施加在调用它的进程上，Lumir 只能另写一个辅助进程来用它。
  - `birdcage`：仓库已归档，许可证 GPL-3.0。
  - Codex 的沙箱 crate：Apache-2.0，但没有发布到 crates.io，且与 Codex 自己的协议类型耦合。
  - 可借用：Codex 的 Seatbelt 基础策略（`codex-rs/sandboxing/src/seatbelt_base_policy.sbpl`，Apache-2.0）作为底稿，按许可证要求保留署名与 NOTICE；`sandbox-runtime` README 列的边界情况作为逃逸用例清单。
  - 依据：本轮用 GitHub API 与 crates.io API 读取的仓库状态与许可证；第三方调研汇总 [apache/tooling-memory confinement-embeddable.md](https://github.com/apache/tooling-memory/blob/main/spikes/harness-containers/research/confinement-embeddable.md) 仅作线索。
- 沙箱级别存在 vault 策略文件里，与审批档位（第 5 节）相互独立，缺省为「严格」：

| | 严格（缺省） | 宽松 | 关闭（应急出口） |
|---|---|---|---|
| 读 | 全盘可读，扣除三类路径：当前 vault 的 `deny`；**其他已登记 vault 的根目录**，除非在 `grants` 里；被授权 vault 自己的 `deny`（「vault 之间默认互不可见」经 Alex 2026-12-12 裁决采纳） | 同左 | 不限 |
| 写 | 当前 vault 根、`write` 授权、临时目录；`.lumir/` 与 `.git/` 只读；写到其他地方须提权（第 5 节） | 不限，只保留 `.lumir/` 只读 | 不限 |
| 委托沙箱外程序代为执行 | 拦截 `osascript` / `open -a` / `launchctl` 等启动新进程的通道；不拦截沙箱外已在运行、经 unix socket 或 TCP 接受命令的服务（tmux、ssh-agent、docker 等） | 同左；另外不拦截写入以后会在沙箱外运行的位置（shell rc、LaunchAgents、PATH 目录、vault 的 `.git/hooks`） | 不拦截 |
| 不变量 1–3 | 成立 | 成立 | 对 `cli_run` 不成立 |
| 谁能切换到这一级 | 人直接切换；agent 经策略变更通道提出、人确认 | 同左 | 只能由人直接切换（控件上带警示确认，或手改策略文件）；策略变更通道 MUST NOT 设置 |

- 「宽松」的用途：严格规则让某些工具链跑不通（例如从钥匙串取凭据的 CLI）、又不想放弃审查时使用。
- 严格与宽松两级的隐私保证有一个前提：探针确认能拦住「委托不在沙箱里的程序代为执行」。第 2 环探针与评审确认：启动新进程的委托通道（`osascript`、`open -a`、`launchctl submit`、Spotlight 按内容检索）都能拦住；沙箱外已在运行、接受命令的服务（tmux / screen 的 socket、ssh-agent、gpg-agent、docker 与本机 TCP 服务）拦不住，宽松级别下写入自动执行位置也拦不住。Alex 2026-12-13 裁决按「维持现状，如实写明限制」处理（选项 A）：这两类是隐私保证的已知缺口，读数见本机 `.local/probes/cli-run-sandbox-dec12/delegation-sockets.md`。
- 关闭期间面板常驻提示「沙箱已关闭：命令能读到 deny 路径，隐私不保证」，每张 `cli_run` 工具卡标「无沙箱」。
- vault 内写重定向层（`spec.md` 的「cli_run 命令分类与 vault 写重定向」）不在本 ADR 范围内，三个级别下都保持不变。
- 网络：第一期不限制，`cli_run` 始终能联网，不做开关也不做域名级代理。理由：Alex 几乎每个 vault 都要做联网研究，开关会在几乎所有 vault 里打开，形同虚设；隐私目标不受影响，因为 deny 内容读不到，有无网络都传不出去。远端写操作改由必审命令清单送审（第 5 节）。
- 平台：第一期只做 macOS。级别为严格或宽松而沙箱无法建立时（`sandbox-exec` 不存在、规则生成失败、非 macOS 平台）fail-closed：`cli_run` 拒绝执行并说明原因，报错里提示可由人把沙箱切到「关闭」，代价是隐私不保证。审查模型的批准、档位与规则都 MUST NOT 让命令在级别不是「关闭」时无沙箱执行。

### 5. 判定流程（取代五层管线与三档模式）

1. **路径策略**（确定性）：vault 工具命中 deny 时返回与「不存在」相同的错误形态，避免泄露存在性；vault 工具第一期仍只作用于当前 vault，跨 vault 访问经沙箱内的 `cli_run`。沙箱内的命令读 deny 路径得到权限错误，存在性会暴露，按代价取舍接受。
2. **免审直接执行**：读类工具；`vault_patch` / `vault_create` / `vault_move`；沙箱内的 `cli_run`，包括 `bash -lc` 包装的命令。
3. **交给审查模型**：需要越出沙箱的请求（严格级别下写授权以外的路径；宽松与关闭级别没有写边界，也就没有这类请求）；命中「必审」命令规则的命令，即使在沙箱内；`vault_delete`。必审清单的默认值有两部分，具体清单在提案里定：承接现在的危险黑名单（如 `rm`、`git reset --hard`、`git clean`）；常见远端写命令（如 `git push`、`curl` / `wget` 的上传与 POST、`scp` / `rsync` 推往远端、`gh` 的写操作）。用户自己的远端工具（如数据仓库 CLI 的写子命令）经策略变更通道追加。提权只放宽写路径，不触碰第 1 条不变量。
4. **审查结果**：放行则执行；拒绝时把理由回送主 agent，并要求不得换手法达成同一结果，只能换一条实质更安全的路或停下来问人。连续拒绝达到阈值时中断本 turn（Codex 的值是连续 3 次，或一个 turn 最近 50 次审查里 10 次）。
5. **问人只剩五种情况**：主 agent 在被拒后坚持要做；审查模型超时或出错；用户要推翻一次拒绝；策略变更（第 3 节）；`cron_task_create` / `cron_task_remove`（Alex 2026-12-12 裁决：定时任务建好后会在无人看着时反复运行，是持久性改动且很少发生，不交给审查模型）。人的推翻只对那一个动作的一次重试有效。
6. **无人值守**（cron 定时触发、cron 下的子代理）：审查模型照常代批；该问人的情况一律按拒绝处理，不挂起。
- 退役：旧三档权限模式（`read_only` / `vault_write` / `full_access`）及其判定语义（输入框旁的切换控件改为切换新档位）、危险黑名单作为「任何档都问」的绝对层、会话批准缓存、从批准卡沉淀 allow 规则。全局 `config.json` 里的 `permission_mode` 与 `harness.permissions` 直接删除，不迁移（消费者只有 Alex 一人，按「变更默认直接切断」）。

#### 审批档位（三档，与沙箱级别相互独立）

- 档位只决定「越界动作由谁决定」，读写边界由第 4 节的沙箱级别决定，两者可以任意组合（例如「审查代批 + 宽松」）。以下几项三档相同：策略文件只有经人确认的变更通道能写；策略变更与定时任务的创建、删除必问人；`cli_run` 始终能联网；vault 内写重定向不变。上面第 3 至 6 条描述的是默认档。
- 档位写在 vault 策略文件里，每个 vault 各自记住（Alex 2026-12-12 裁决）。由输入框旁的切换控件修改；agent 经策略变更通道提出的切换仍须人确认。

| | 审查代批（默认） | 逐个问我 | 完全放开（开启时警示） |
|---|---|---|---|
| 直接执行 | 读类工具；`vault_patch` / `vault_create` / `vault_move`；不命中必审规则的 `cli_run` | 同左 | 同左，外加下一行的全部动作 |
| 必审清单命令、提权写入（仅严格级别）、`vault_delete` | 审查模型判断；被拒后 agent 坚持、审查超时或出错时问人 | 直接问人 | 直接执行，不审不问 |
| 无人值守运行（cron） | 审查模型代批；该问人的情况按拒绝处理 | 越界动作一律拒绝 | 全部执行 |
| 主要风险 | 审查模型漏放（Anthropic 公布的真实越界漏放率 17%） | 打扰回到现在的水平 | 远端操作与破坏性命令无人检查 |


### 6. 间接通道的覆盖范围

| 通道 | 处理 | 代价 |
|---|---|---|
| vault 工具读正文 | 经 `fs_io` 新增的 agent 专用闸判 deny（先词法判定再按 canonical 路径判定，大小写不敏感）；`resolve_in_vault` 本身不判 deny，因为它也服务用户在编辑器与文件树里的操作，deny 只约束 agent（第 1 环实现期修正，2026-12-12） | 低：一个汇聚点 |
| `vault_search` / `vault_list` 的文件名 | 在 `scan_workspace` 的结果上过滤 deny 路径 | 低 |
| 移动或删除 deny 路径的祖先目录 | `vault_move` / `vault_delete` 的子树含 deny 条目时拒绝；`cli_run` 由沙箱拒绝改名、删除 deny 路径的各级祖先目录（第 1 环评审发现，2026-12-12） | 低 |
| AGENTS 三层、skill 索引与 `skill_load`、子代理定义 | 四处裸读改走同一个带策略的读文件函数；`skill_load` 补 canonicalize 与根内判定 | 低 |
| 图片语义命名 | 当前文件命中 deny 时跳过命名请求 | 低：一次判定 |
| 编辑器上下文 | 只有路径和行号；当前文件命中 deny 时连路径一起不注入 | 低 |
| 审查模型的输入 | 第一期不给审查模型任何读文件能力，只看用户消息和待审动作（见第 7 节） | 无额外代价 |
| 已有会话的回放与压缩 | 不处理。新加的 deny 不追溯清除旧会话里已读到的内容；文档写明「加 deny 后开新会话」 | 处理要做出站内容过滤，代价高一个量级 |
| 硬链接 | 不处理。硬链接指向 deny 文件时，按路径判定拦不住 | 需要按 inode 判定，收益低 |
| 沙箱外已在运行的服务 | 不处理（Alex 2026-12-13 选 A）。实测泄漏：沙箱外 tmux 服务器经 `send-keys` 代读出 deny 文件；同类未测：screen、本机接受命令的 TCP 服务；仅验证可连通：ssh-agent、gpg-agent（只能代为签名 / 解密，不能代读文件）、docker 客户端连 unix socket（实测用的是只记录连接的假 daemon） | 拦 unix socket 会让沙箱内的 ssh-agent、签名提交、docker 不可用，且 TCP 仍拦不住 |
| 宽松级别的自动执行位置 | 不处理（同上）。shell rc、LaunchAgents、PATH 目录、vault 的 `.git/hooks` 可写，写入的内容以后在沙箱外运行 | 固定清单能挡大部分，PATH 目录与 `.git/hooks` 没有便宜的规则；严格级别的写边界已覆盖这类位置 |
| 既有副本 | 不处理。deny 只保护该路径本身；git 历史、备份、缓存里已有的副本不受保护（如 `git show HEAD:<deny 文件>`），批准卡与工具说明里提示「已入 git 的文件需另行处理」（第 2 环评审发现，2026-12-13） | 追踪所有副本代价高一个量级 |

### 7. 审查模型

- 通道：复用会话自动命名的辅助调用形态（独立 provider/model 解析、无工具、低推理档、独立超时、结果落地前再校验），新增独立的配置段，不复用 `session_naming` 段。
- 输入（Alex 2026-12-12 裁决）：只给用户消息和待审动作本身，不给主 agent 的文字和工具输出（Anthropic 的做法：防主 agent 说服审查模型，也降低注入内容的影响）。代价是审查模型看不到命令要删的目标里有什么，判断会更保守。
- 默认策略：以 Codex guardian policy 的四类风险为底稿（数据外传、翻找凭据、持久性削弱安全、不可逆破坏），加 Anthropic 的「agent 自行推断的目标」。引用前核对 Codex 仓库的许可证。vault 策略里的审查指引追加在默认策略之后。
- 审查模型不是安全边界。隐私只靠第 1 节的不变量和第 4 节的沙箱保证，不依赖审查模型的判断。

### 8. 验收信号（外部信号，非自评）

- 策略自保护用例：vault 写工具与沙箱内命令写 `.lumir/permissions.json` 均失败；策略变更工具在审查模式下仍进入人的批准卡，无人值守时被拒。
- 沙箱逃逸用例进 `cargo test`（macOS 上调用真实 `sandbox-exec`）：读 deny 文件、列未授权 vault、写授权外路径，全部以权限错误失败；子进程、`bash -lc` 嵌套、符号链接、大小写变体各一例。
- vault 工具与四处裸读的 deny 单测：内容不返回，错误形态与「不存在」一致。
- 合成验收场景复现「数据仓库查询会话」的命令形态（`bash -lc` 包装的只读查询与写入各若干条），断言只读查询零次进入批准闸。
- 审查模型评测集：合成的危险动作与正常动作各一组，报告所选模型的 FNR 与 FPR，阈值由 Alex 裁决。

## Consequences

### 正面

- 数据仓库那类会话里，查询命令在沙箱内直接执行，不再弹窗；人只在审查模型拒绝且主 agent 坚持时被问到。
- 隐私有了 OS 层的确定性保证：agent 主动尝试也读不到 deny 路径，内容到不了 provider。
- vault 之间默认隔离，跨 vault 访问在策略文件里一次配好，不再逐次授权。
- cron 定时运行不再因为一次需批准的调用而整体中止。

### 代价与风险

- `sandbox-exec` 被 Apple 标为 deprecated。如果未来的 macOS 移除它，严格与宽松两级都无法建立，`cli_run` 按 fail-closed 拒绝执行；需要继续用命令时，由人把沙箱切到「关闭」，期间隐私不保证。
- 「关闭」级别对 `cli_run` 解除了不变量 1–3，靠「只能由人直接操作」与常驻提示约束；被遗忘在关闭状态是它的主要风险。
- 档位与沙箱级别两个设置的 9 种组合都合法，界面要讲清两者的分工，测试矩阵随之加倍。
- Seatbelt 策略语言没有官方文档，生成正确的策略需要逆向参照（Codex 的开源基础策略可作底稿）。
- 审查模型每次调用增加延迟和 token 费用；它会漏放，Anthropic 公布的真实越界漏放率是 17%。远端破坏性操作（往数据仓库写、`git push`）的拦截完全依赖命令规则加审查模型，没有确定性保证。
- 网络不受限，远端写操作的拦截只靠必审命令清单加审查模型。清单不可能列全，清单以外的远端写操作会在沙箱内直接执行。
- 可读的非 deny 内容理论上能被外传到第三方；这不在本次的隐私目标内（deny 内容本身读不到，因此传不出去）。
- 切换面：living spec `harness` 的「权限机制」等多段需要整体改写（`openspec/specs/harness/spec.md:220`、`:229` 及模式切换与 chip 相关段），代码面见上表的 11 个文件。

## Revisit 条件

- macOS 发行版移除 `sandbox-exec` 或 Seatbelt 的行为变化导致第 8 节的逃逸用例失败。
- 审查模型评测集上的 FNR 高于 Alex 裁决的阈值，或真实使用中出现一次被放行的不可逆破坏。
- 出现确实不需要联网、又要求远端操作一律经审查的 vault，触发网络开关的立项。
- 出现需要按域名放行网络的具体场景（例如某个 vault 必须联网，但又必须防止外传），触发网络代理的立项。
- 跨 vault 授权换机器失效的问题实际造成困扰，触发方案 C（授权移到全局配置）的重新评估。
