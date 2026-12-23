# Design: add-cron-cross-vault-run-dec21

行号口径：除单独标注外，代码行号以 `master@6429d100` 为准（调查备忘录
`/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/cross-vault-run-dec21.md` 的口径；
打开：`open /Users/boxcounter/Code/Boxcounter/lumir/.local/reports/cross-vault-run-dec21.md`）。
本 design 只做设计，不改代码。

## 1. 现状：三道闸与装配链

一次无人值守运行今天这样落地：守护线程判定到点 → 交接通道要求主窗口在场并向前端 emit `cron:run` → 前端
`handleCronRun` 调 `ensureCronVault`（目标与已装载不同就切用户当前 vault）→ `invoke("harness_cron_run")` → 后端
校验「目标必须等于当前 vault」→ 起跑。终态回执同样经前端：`cron:run_finished` 事件 → 前端 → `invoke("cron_run_result")`
→ `CronMessage::RunResult` → 守护线程 `finish`。

三道闸：

| 闸 | 位置 | 今天的行为 |
|---|---|---|
| 判定闸 | `src-tauri/src/cron.rs:287-316`（`plan`） | `!frontend_ready` ⇒ `not_ready`；无当前 vault ⇒ `not_ready`；目标 ≠ 当前 ⇒ `vault_not_current`；已有在途 ⇒ `busy` |
| 前端闸 | `src/main.ts:4318` + `src/cron-vault.ts:23-32` | 交接落地前切换用户当前 vault（脏则抛错不切） |
| 后端闸 | `src-tauri/src/harness.rs:3900-3912` | `vault_scope(&vault)` 取当前 vault；目标 ≠ 当前 ⇒ `vault_not_open` |

另有两处与本 change 直接相关：交接通道要求主窗口在场（`src-tauri/src/lib.rs:1702-1705`，不在场即 `not_ready`），
以及 `plan` 的在途互斥只在「当前 == 目标」分支里判（`cron.rs:311`）。

装配链上真正读「当前打开的 vault」的只有 command 层的 `vault_scope` / `vault_scope_for`（`harness.rs:3165-3185`）与
上面这条交接通道；其余环节（上下文、策略、判定、审查、沙箱、工具解析、留存、槽位）都已经按 `scope.root` 参数化
（备忘录 87–92 行）。这是方案 A 成立的结构前提。

## 2. 方案 A：运行槽位自带 vault 根，后端直接起跑

无人值守运行（`run-then-notify` / `silent-run` 的到点触发）不再 emit `cron:run`，改由守护线程在进程内构造目标 vault 的
`VaultScope` 并用 `Runtime::isolated()` + `start_turn` 起跑；终态回执由 completion 闭包直接投给守护线程。
**点击与手动发起的运行（点击 `notify-then-run` 通知、面板「现在运行」/「立即运行」）保持现状**：仍经前端、仍在交互
会话槽位、仍允许切到目标 vault。

### 2.1 `VaultScope` 的构造点

`VaultScope` 今天只有四个字段（`root` / `policy` / `vault_id` / `session`，`harness.rs:82-108`）。新增一个不读
`VaultState` 的构造点：

- `root` = 目标 vault 的规范化路径（`cron.rs:709-712` 已算好 `vault_root`）；
- `policy` = `fs_io::IgnorePolicy::load(root, &config.vault.rule_files, &config.vault.ignore)`（现成范式
  `commands.rs:499-502`）；
- `vault_id` = 注册表的**只读**查找结果（今天 `find_by_path` 是私有、`is_registered` 只回 bool，
  `vault_registry.rs:272-291`、`:313-318`；实现期补一个只读入口，**MUST NOT** 走 `reconcile_vault`——它带 sweep 与
  注册写盘副作用）。

### 2.2 未注册 vault 的处置（D2）

注册表里查不到稳定 id 时不构造 scope：跳过 + 落诊断 + 面板一句人话，不写注册表、不写 `last_fired`。该 vault 之后被
用户打开一次即获得稳定 id，同日内的下一次拉取触发重新评估并照常运行（`plan` 对「当日已跳过」只在定时器路径上
抑制，拉取触发照常评估，`cron.rs:297-299`）。

会话留存目录 `sessions/<vault 稳定 id>/`（`jsonl.rs:7-8`、`:109-132`）要求目录名合法，未注册时没有 id，因此也不能
先跑再补身份。

### 2.3 后端起跑入口与终态回执

- 起跑：新增一个进程内入口（不是 tauri command），接 `cron::handoff` 产出的运行契约（`SessionTarget::Unattended` +
  `ApprovalPolicy::RejectUnavailable` + 9 件工具白名单 + 轮次预算，`cron.rs:636-682`），用 `Runtime::isolated()` 起跑，
  仍走 `start_turn`（`harness.rs:3656-3707`）这一条运行实现，MUST NOT 另写一套发送 / 装配逻辑。
- 终态回执：completion 闭包直接 `app.state::<CronRuntime>().send(CronMessage::RunResult(..))`（`lib.rs:1108-1127`、
  `:1304-1318`），不再 emit `cron:run_finished` 给前端。守护线程 `finish` 仍是 `cron_run_finished` 的**唯一**产出点
  （`lib.rs:2897-2915` 有测试钉住），`cron_run_started` 仍在交接被接受的那一刻产出一次。
- 「交接被接受」的判据随之从「emit 成功」改为「起跑入口返回成功」（`acquire_turn` 成功 + 线程已起），`last_fired` 在
  这一刻写。

### 2.4 `plan` 的输入与 `SkipReason` 闭集合

`plan` 保持纯函数，但输入与闭集合收窄 / 扩展：

- **去掉**：`PlanInput.current_vault`、`PlanInput.frontend_ready`（D5）；`SkipReason::VaultNotCurrent` 与由
  「无当前 vault / 前端未就绪」产生的 `not_ready` 一并消失。
- **保留**：`SkipReason::Busy`（同一任务至多一个在途），并把它从「当前 == 目标」分支里提出来，对所有无人值守运行
  一律判。
- **新增**：可派发性原因——目标 vault 未登记（`vault_unregistered`）、目标目录不存在或不可读（`vault_unavailable`）、
  目标 vault 策略文件不可读或非法（`policy_invalid`）。这些原因**不在** `plan` 里判：`plan` 不读文件系统。
- **新增一步「可派发性检查」**（交接前，独立于触发判定）：读注册表、目标目录与目标 vault 的策略文件；MUST NOT 写盘、
  MUST NOT 写 `last_fired`、MUST NOT 改变任务集。living spec「运行时定时守护」原本写「判定 MUST NOT 读文件系统」，
  本 change 把它拆成「触发判定不读盘」+「可派发性检查可读盘」，spec 增量已按此改写。

### 2.5 失败收口矩阵

| 情形 | 终态 | `last_fired` | 面板 |
|---|---|---|---|
| 目标 vault 未登记 | `cron_run_skipped(vault_unregistered)` | 不写 | 一句人话（D2） |
| 目标目录不存在 / 不可读 | `cron_run_skipped(vault_unavailable)` | 不写 | 失败可见面 |
| 目标 vault 策略非法 | `cron_run_skipped(policy_invalid)`（fail-closed，与交互发送同口径 `harness.rs:3150-3161`） | 不写 | 失败可见面 |
| 起跑入口拒绝（busy / 配置缺失） | `cron_run_skipped(busy)` 或既有拒绝码 | 不写 | — |
| 排队等 provider 许可超时（上限 10 分钟） | `cron_run_skipped(provider_queue_timeout)` | 不写 | 失败可见面 |
| 排队期间任务已删 / 暂停 / 换配置 / 换目标 vault | `cron_run_skipped(task_changed)` | 不写 | 失败可见面 |
| 运行失败 | `cron_run_finished(ok=false, error=…)` | 保持交接时写入的值 | 失败可见面；`run-then-notify` 照旧通知，`silent-run` 静默 |

每任务每日至多落一条 `cron_run_skipped`（`lib.rs:2189-2196`、`logging.rs:139`）的口径不变；新原因进同一个闭集合。
运行到达终态后 MUST NOT 在同一本地日期内自动重试（既有口径）。

**排队 / 准入 / 过期决定（2026-12-23 返修补）**：无人值守运行的发起走两段——

1. **准入线程**：`begin_unattended` 登记 `admitting` 后，交接前的可派发性检查（只读注册表 / 目标目录 / 策略文件）与
   provider 许可准入（`acquire_provider_request_until`，上限 [`crate::cron::UNATTENDED_PROVIDER_WAIT`] = 10 分钟）
   都在**准入线程**上，不占守护线程（tick / 点击 / 回执照常处理）。等待超时返回 `None` → `provider_queue_timeout`，
   **不建会话、不起线程、不写 `last_fired`**；被拒 / 超时前取得的许可随 `RequestPermit` 的 `Drop` 归还，不阻塞新任务
   与「立即运行」。
2. **过期上下文闸**：provider 许可等待期间任务可能被移除 / 暂停 / 换配置，起跑前（拿到许可之后、建会话之前）由
   `ensure_task_current` 重读配置、把当前任务与发起时刻登记在 `Handoff.task` 的**整份 `CronTask` 逐字段比对**
   （`PartialEq`）——prompt / model / delivery / session / at / days / every_hours / 暂停 / 目标 vault / name 任一
   变化都判 `task_changed`、不按过期上下文起跑。同 id 同库改配置同样取消，不只 id / 暂停 / 目标。

两种取消路径都**不产生副作用**：不建会话、不写 `last_fired`、不写注册表、不重复执行已有副作用的运行。

**原子分界（2026-12-23 返修二）**：等待取消与授权启动之间用 [`crate::cron::AdmissionGate`] 做单次 CAS——
准入线程在取得许可、`ensure_task_current` 重核之后、任何会话副作用（`new_session` / `start_turn`）之前
`Waiting → Starting`；守护线程重载发现任务被移除 / 暂停 / 换配置时 `Waiting → Cancelled`。两个 CAS 只有一个能赢：
取消赢则准入线程绝不启动（无副作用）；启动赢则 `admitting` 登记保留到终态 / 起跑失败（`accept_run` / `finish` /
`reject_run` 照常收口），重载不再取消它。消除「重载在 `ensure_task_current` 成功后、`Admission(Ok)` 被处理前
移除登记、导致真实启动那轮无人跟踪」的窗口——单靠多读一次取消位不能闭合，CAS 才是分界。

### 2.6 并发（D4）

- 同一任务至多一个在途（`cron.rs:311`、`lib.rs:1645`）；不同任务可同时在途。
- 后台运行用 `Runtime::isolated()`：不占交互 `TurnSlot`（`turn.rs:383-385`）、不发 `harness:event`（`turn.rs:342-350`）、
  不做会话自动命名、不参与 steer 收口、留存健康不上报面板。
- provider 并发闸是进程级共享（`scheduler.rs`），照常生效；不新增后台运行总数上限。

### 2.7 沙箱与策略来源（D3）

后台运行以目标 vault B 为根时：

- 上下文按 B 装配（`context::assemble_system(&scope.root)`，`harness.rs:3051`）：B 的三层指令、B 的 Skill 索引；
- 判定按 B 的策略（`permissions::decide_for_vault(&scope.root, …)`，`run.rs:645-655`）；
- 审查环境按 B（`review_gate::environment_of(ctx.vault_root())`，`review_gate.rs:94-114`）；
- 沙箱规格按 B（`sandbox_spec::prepare(ctx.root)`，`tools.rs:2603`）：B 的 deny 进规则、B 的 `.lumir/` 只读；
  **其他已登记 vault 的根整体拒读拒写**（`sandbox_spec.rs:288-400`）——用户正打开的 A 自动落进这一档，除非 B 的
  `grants` 显式授权；
- vault 工具相对 `ctx.root` 解析（`tools.rs:57-77`），写类闸与 deny 全部按 B。

因此「绝不碰当前 vault」是结构性的：运行不读 `VaultState`，沙箱把 A 当「其他已登记 vault」。不需要新写隔离代码。

### 2.8 索引 / 文件树不另载

harness 工具今天不消费 `LinkGraph` 与文件树（`VaultState.graph` 只服务编辑器，`commands.rs:192-193`、`:347-360`；
`index.rs:1-25` 是空骨架；`vault_search` / `vault_list` 每次现扫，`tools.rs:1653`、`:1792`）。因此后台运行不装载索引与
文件树，代价是每次 list / search 一次全量枚举（与今天在当前 vault 上相同）。

## 3. 可见面

- **面板点名 vault（D6）**：任务行与运行记录在目标 vault ≠ 当前 vault 时以次要文字显示该 vault 的显示名。显示名取注册表
  的 `name` 字段（vault 目录名，`vault_registry.rs:427-428`），MUST NOT 是绝对路径。运行记录（`cron-state.json` 的 `runs`
  段）因此增加一个字段；归属与派发判据不使用它。两处落点已改写成对 living「运行记录」与「modeline cron 指示器与
  任务面板」两条 requirement 的 MODIFIED（见 §4）。
- **切换器行与标题栏活动标记**：不因后台运行改变（隔离 runtime 不发面板事件）；living spec `harness` 里
  「后端结构上拒绝跨 vault 派发」这句已不成立，spec 增量已改写。
- **通知**：`run-then-notify` 的结果通知照旧；`silent-run` 仍静默；点击结果通知恢复会话时仍会切到目标 vault（既有行为）。
- **失败**：不额外弹提示，落在既有的失败可见面——modeline 指示钮的红色数字与任务面板「今天」时间线的失败行（D7）。

## 4. 与在途 change 的衔接

- `add-cron-task-visibility-dec20` 已于 2026-12-23 归档：它对「运行时定时守护」的 MODIFIED 与它 ADDED 的「运行记录」
  「modeline cron 指示器与任务面板」都已并入 living spec。本 change 对「运行时定时守护」的 MODIFIED **以归档后的 living
  现行正文为基**，正文已按归档后的 living 核对；归档顺序 MUST 是它先、本 change 后（已满足）。对「运行记录」与「modeline cron
  指示器与任务面板」的两条 MODIFIED 以 `add-cron-run-landing-dec22` 归档后的 living 为基（含它并入的落地目标段与「带落地目标的运行行」
  段与两条 Scenario），正文已按该 living 重做。三条 MODIFIED 另以 `add-cron-hourly-schedule-dec21` 归档后的 living 为基（含它并入的应触发
  时刻判据段、`usage` / `missed` 段与对应 Scenario），正文已按该 living 重做。
- 另外两条现在已在 living 里，`scripts/openspec-archive-check.mjs` 判「MODIFIED 指向的 requirement 不在 living spec 里」
  为红这条约束不再适用；跨 vault 的记录字段与面板行点名已按归档后的 living 改写成对那两条的 MODIFIED（正文 = 现行正文 +
  本 change 的改动），不再用「增量例外」声明。
- 归档后的 living 已含任务面板的 v2 条款（「等你处理」色块 /「今天」时间线 /「接下来」/「近 7 天」/「全部任务」/
  失败详情）。D6 的面板 MODIFIED 整条复制现行正文后追加点名段落；D7 的失败可见面已按归档后的 living 改写为「指示钮的
  红色数字 +『今天』时间线的失败行（带『看原因』）」。
- `fix-cron-rejection-notice-dec21` 已于 2026-12-23 归档，只 ADDED「被拒点击提示的归属与呈现」，与本 change 无 requirement 交叠。

## 5. 视觉保真

D6 是对 Alex 已确认原型（2026-12-21 确认的 cron 面板 v2「今日动态」方向）的增量，原型未覆盖这个元素。口径：

- **位置**：任务行内，名称之后、调度摘要之前；运行记录条目内，时间之后。两者都是次要文字，不新增行、不换行、不占
  独立列。
- **字层级**：复用面板既有的 meta 档（与调度摘要、触达策略标签同一档字号 / 字重 / 行高），不引入新字号。
- **颜色**：跟随既有 meta 文字色族（随主题切换），MUST NOT 用强调色、MUST NOT 用彩色区分 vault。
- **内容**：vault 显示名（目录名）；超长时按既有省略口径截断，不换行；MUST NOT 显示绝对路径。
- **各状态**：当前 vault 的任务不显示（零像素变化）；目标 vault 不可读 / 未登记时显示名仍取注册表值，取不到时显示既有
  空态口径，不留占位。
- **判据**：结构断言（该行存在该显示名文本、当前 vault 的任务行不存在）+ 整页像素基线；**基线 `--update` 前的截图须
  Alex 过目**（原型未覆盖的视觉变化）。手感 / 审美不下沉机器判据。

## 6. 实现期探针结论（2026-12-23 实测）

四条原「未验证 / 推测项」已实测。探针代码与原始读数在 git 外：
`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/cross-vault-dec23/`（`src/p1.rs`、`src/p1b.rs`、`src/p2.rs`、
`src/p3.rs`、`src/p4.rs`；读数 `out/p1.txt`、`out/p1b.txt`、`out/p2.txt`、`out/p3.txt`、`out/p4.txt`、
`out/p4-race-bytes.txt`、`out/p4-summary.txt`（`out/p4.txt` 的降噪版：原文含 7 万行 `mark_opened` 失败提示）；
跑法 `run-p3.sh` / `run-p4.sh`）。探针是独立 cargo 程序，只调 `lumir_lib` 的公开 API
（`harness::tools::execute*`、`fs_io`、`harness::scheduler`、`vault_registry`），不启 app、不碰 GUI；合成数据在
`/tmp/lumir-probe-cross-vault-dec23/`（跑完已删）。代码基线 `master@293b1d65`（本 design 其余部分的行号口径仍是
`master@6429d100`）。耗时类读数 5 次取中位数与最坏值；并发类读数按轮计数。

### ① 两个独立 Runtime 同持一个 vault 时的 `vault_patch` revision CAS 与会话级读账本：有条件成立

顺序交错成立；并发同窗**不成立**。

- 成立面（`out/p1.txt`）：读账本是会话私有的（`ToolContext::reads` 每会话一份），跨会话写入靠**磁盘 revision** 检出。
  A 读 → B 读 → A 写 → B 写，B 拿到 `document_conflict`（E1）；无读记录但带批准窗预览基准（ask 档）同样判
  `document_conflict`（E3）；冲突后重读再写放行（E8）；ABA（被改走又改回原字节）放行且无害（E7）。
- 不成立面（`out/p1b.txt`）：写核心 `fs_io::fs_patch_file` 的 CAS 是「读字节 → 比 hash → 写 tmp → `sync_all` →
  rename 前重取 stat 比对」，守卫只**收窄**窗口、不提供互斥。两个会话各自读过、同一基准、同时起跑：1000 轮里
  89 轮（8.9%）两个都返回 ok，后写者静默覆盖先写者（F2 jitter=0）；抖动 ≤200µs 36/1000；≤2ms 3/1000。8 写者
  200 轮：工具层 623 次成功 / 423 次被静默覆盖（`out/p1.txt` E4），直调写核心 642 次成功 / 442 次被静默覆盖
  （`out/p1b.txt` F1）——归因在写核心、不在工具层。落盘内容始终是某个胜者的完整结果（torn=0），被覆盖的写入
  **没有任何冲突信号**。
- 编辑器方向（F3，≤2ms 抖动 1000 轮）：718 轮编辑器胜、281 轮后台胜、1 轮（0.1%）双成功；两侧失败码都是
  `document_conflict`。前端收口（`src/save-controller.ts`）：后台写入命中已打开文档时，dirty 走 sticky「检测到外部
  修改」浮条、clean 自动重载；用户随后保存则 CAS 失败弹冲突处置。
- 账本键的写法漏洞（**本轮新发现**，`out/p1.txt` E6）：`ledger_key` 只去掉前导 `./`。同一文件换写法（`notes//a.md`、
  `notes/./a.md`、`Notes/A.md`——macOS 默认大小写不敏感）时账本查不到，allow 档回落「执行时刻当前值」，本会话
  读后被外部改写的冲突信号丢失：三种写法 patch 均返回 ok。ask 档仍由批准窗预览基准兜住（预览基准按解析后的路径算）。
- 对本 change 的收口含义：无人值守运行是 `ApprovalPolicy::RejectUnavailable`——ask 档 vault 上后台运行**写不进去**
  （冲突后重读再写仍需批准，批准被直接拒绝回送模型、运行继续）；只有 full 档 vault 上后台运行写得动，那时冲突收口
  只剩上面这条磁盘 CAS 窗口。**本条不改动本 design 的方案**；是否加固（写核心加进程内互斥 / 账本键按解析后的路径
  规范化）留给实现期裁决。

> **2026-12-23 返修修正（区分原始实测与之后修复）**：上段「ask 档 vault 上后台运行写不进去、只有 full 档写得动」
> 是**原探针的错误推断**，已被 `permissions.rs` 第 5 层免审表推翻：`vault_patch` / `vault_create` / `vault_move`
> 三类在 `ask` 档也**免审直接执行**（`permissions.rs:283`），无人值守 ask 档运行的写类 vault 工具照常落地；
> 按拒绝回送、不执行的只有**需要用户确认的操作**（`vault_delete`、命中 review 规则的 `cli_run`）。上段的冲突收口
> 观察只说明 `fs_io::fs_patch_file` 的磁盘 CAS 窗口，与「ask 档写不进」无关。面板提示 D1474 因此改为「后台运行时，
> 需要你确认的操作不会执行」，且只对无人值守运行（`silent-run` / `run-then-notify`）显示，`notify-then-run` 的
> 点击交互运行不提示（用户在场、批准照常生效）。

### ② provider 闸在多个后台运行并发时的排队体验：成立（无饿死），但排队无超时、无取消

- 许可数 = `max_concurrent + 1`；配置合法区间 `[1, 16]`、出厂 4 ⇒ 许可 5；交互轮次上限 2（`TURN_GATE_LIMIT`）。
  许可被打满才可能排队。
- 子请求之间 FIFO：6 个子请求的取许可顺序 = 到达顺序（`out/p2.txt` E1）。
- 父请求可越过排队中的子请求（E3：child2 早已入队，父请求在 child1 释放的同一刻拿到许可，child2 晚 55ms）。
- 未观察到饿死：许可 2 + 2 个父请求（空档 0 / 5 / 50ms）、许可 5 + 2 个父请求 + 4 个后台运行、许可 2 + 5 个排队的
  后台运行，各 5 轮、窗口 2000ms，全部在窗口内被服务（首个子请求读数 67–87ms，其中 60ms 是探针的布置时间），
  `trials_with_zero_served=0`。
- 排队**没有超时也没有取消**：`acquire_provider_request` 阻塞到取到许可为止（E4：持有者占 1500ms，排队者等 1500ms）。
  许可在 `turn.rs` 紧贴 `client.complete()` 取、返回后立刻 drop，HTTP client（300s `SESSION_TIMEOUT`）在更早构造 ⇒
  **排队时间不计入请求超时**，被挡住的运行总时长没有上界；停止信号（`aborted()`）在取到许可之后才被检查。
- 辅助调用不过闸：标题 / 审查 / 图片命名三类 client 不调 `acquire_provider_request`（无调用点），闸因此不约束进程内
  并发 provider 请求的总数。

### ③ 后台运行首次 `vault_list` / `vault_search` 的全量枚举耗时：成立，量级如下

合成 vault（文件名与内容全合成，每目录 100 个 `.md`，含根与嵌套 `.gitignore`、一个被忽略目录）；每格 = 中位数 / 最坏值：

| 规模 | `scan_workspace` | `vault_list` 默认 | `vault_list` 子目录 + limit=10 | `vault_list` recursive + limit=1000 | `vault_search` 未命中 | `vault_search` 早命中 | `vault_search` 晚命中 | 峰值 RSS |
|---|---|---|---|---|---|---|---|---|
| 2 万文件 / 156MB | 85.6 / 103.9 ms | 80.9 / 84.8 ms | 79.1 / 83.1 ms | 250.6 / 254.9 ms | 690 / 946 ms | 79.2 / 83.2 ms | 692 / 696 ms | ≤ 17.9MB |
| 5 万文件 / 391MB | 199.5 / 205.2 ms | 203.6 / 209.0 ms | 200.4 / 205.6 ms | 631 / 638.6 ms | 1814 / 1884 ms | 199 / 207 ms | 1846 / 1861 ms | ≤ 25.2MB |

`IgnorePolicy::load` 冷启 2.9ms、热 0.5ms（`out/p3.txt`）。

- `vault_list` 的代价恒等于一次全量枚举，**与 `path` / `limit` 无关**（指定子目录 + limit=10 与默认同价）。
- `vault_search` 的代价 = 全量枚举 + 读每个非 lazy 文件全文；未命中或命中在末尾时 5 万文件 ≈ 1.8s。
- §2.8「不另载索引 / 文件树、每次现扫」的代价量级成立：不需要为后台运行另载索引。

### ④ 注册表只读查找与两个既有写者并发时的读数一致性：不成立（模块头「读到的永远是某个完整版本」被实测推翻）

- 写者共用**同一个 tmp 名**：`write_entry` 用 `path.with_extension("json.tmp")`（即 `<id>.json.tmp`），不带 pid / 序号；
  `fs::write` 会截断，command 通道（`vault_register` / `sweep_registry`）与启动恢复线程（`mark_opened`）写同一项时互相
  截断对方的 tmp，rename 可能把**空文件或半截内容**发布到最终路径。
- 实测（`out/p4.txt`、`out/p4-race-bytes.txt`）：4 写者 × 20000 次写 + 2 个读者，读者 159891 次读最终路径，其中 1797 次
  （1.12%）不可解析、`is_registered` 返回「未登记」1689 次（1.06%）；8 写者时 11.2% / 10.4%。不可解析样本里既有 0 字节
  （截断后被 rename）也有 148 字节（与完整条目等长的混合内容）。写者侧 29%–43% 的写入以 `workspace_write` 失败
  （`mark_opened` 只打 eprintln）。四次运行结束时条目均可解析（未观察到持久损坏）。
- 「读到未登记 vs 刚被打开链路注册」的窗口（`out/p4.txt` E2，200 轮）：`reconcile_vault` 中位 2.77ms / 最坏 5.82ms；
  只读查找首次看到已登记中位 4.88ms / 最坏 9.73ms；200 轮里有 2 轮查找在**只有 tmp、最终 `.json` 尚未落地**时就返回
  已登记。
- 只读查找与打开链路都是 O(注册项数) 且逐项解析 JSON（`out/p4.txt` E3）：`is_registered` 100 项 0.12ms、1000 项 2.0ms、
  5000 项 46.8ms；`reconcile_vault`（含 sweep）100 项 2.0ms、1000 项 18.4ms、5000 项 98.5ms。
- 对本 change 的含义：§2.2 的「未登记 ⇒ 跳过」在有并发写者时可能**把已登记的 vault 读成未登记**，落一条
  `cron_run_skipped(vault_unregistered)`；按 §2.2 / §3.4 的口径同日下一次拉取触发会重新评估，所以不会永久丢运行，
  但面板上的原因会是错的。**本条不改动本 design 的方案**；是否加固（tmp 名唯一化 / 进程内写锁 / 读侧重试）留给
  实现期裁决。

## 7. 被否的备选方案

- **方案 B（harness 层的后台 vault 上下文注册表）**：把今天唯一的真源「scope 从 `VaultState` 推导」改成两条来源，直接
  命中 REVIEW.md「同一语义两处真源」条；且今天只有 cron 一个消费者，按「变更默认直接切断」不建抽象。
- **方案 C（后台影子打开索引 / 文件树）**：注册表写盘会让该 vault 出现在用户列表里，watch 回调今天直接写 `VaultState`，
  另写一套回调成本高；harness 工具不消费索引与文件树，收益接近零，内存与冷启动是双份。
