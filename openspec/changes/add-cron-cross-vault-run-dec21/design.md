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
| 运行失败 | `cron_run_finished(ok=false, error=…)` | 保持交接时写入的值 | 失败可见面；`run-then-notify` 照旧通知，`silent-run` 静默 |

每任务每日至多落一条 `cron_run_skipped`（`lib.rs:2189-2196`、`logging.rs:139`）的口径不变；新原因进同一个闭集合。
运行到达终态后 MUST NOT 在同一本地日期内自动重试（既有口径）。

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
  现行正文为基**，正文已按归档后的 living 核对；归档顺序 MUST 是它先、本 change 后（已满足）。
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

## 6. 未验证 / 推测项（实现期先探针）

- 两个独立 Runtime（后台 isolated + 交互）同时持有同一 vault 的会话时，`vault_patch` 的 revision CAS 与会话级读账本
  是否等价（备忘录 238 行）。若用户随后打开 B 并同时编辑，后台运行与交互会话写同一文件时的冲突收口未验证。
- provider 闸在多个后台运行并发时的排队体验（备忘录 240 行）。
- 后台运行首次 `vault_list` / `vault_search` 的全量枚举在超大 vault 上的耗时（备忘录 239 行）。
- 注册表只读查找与两个既有写者（command 通道、启动恢复线程）并发时的读数一致性：读到的永远是某个完整版本
  （`vault_registry.rs` 模块头），但「读到未登记」与「刚被打开链路注册」之间的窗口未验证。

## 7. 被否的备选方案

- **方案 B（harness 层的后台 vault 上下文注册表）**：把今天唯一的真源「scope 从 `VaultState` 推导」改成两条来源，直接
  命中 REVIEW.md「同一语义两处真源」条；且今天只有 cron 一个消费者，按「变更默认直接切断」不建抽象。
- **方案 C（后台影子打开索引 / 文件树）**：注册表写盘会让该 vault 出现在用户列表里，watch 回调今天直接写 `VaultState`，
  另写一套回调成本高；harness 工具不消费索引与文件树，收益接近零，内存与冷启动是双份。
