# Design: harness 同一 vault 内多会话并行

行号是起草时 worktree（基于 master `9b654153`）的读数，实现时以文件实际内容为准。本文只定设计，不含实现。

## 1. 现状与根因

| 面 | 现状（锚点） | 为什么挡住多会话 |
|---|---|---|
| 会话表 | `RuntimeInner.sessions: Mutex<HashMap<String, Session>>`，键 = vault（`harness.rs:107` 附近） | 一个 vault 一个槽，resume 铸新 id 替换槽位 |
| 在途闸 | `acquire_turn`（`harness.rs:328`）、`begin_retry`（约 `:400`）见 `is_busy()` 返回 `harness_busy`；`new_session`（`:623`）、`resume_session`（`:703`）同样 | 闸按 vault 判，切换 / 新建被在途轮次整体拦下 |
| 命令寻址 | `request_abort(scope)`（`:456`）、`with_session(scope, …)`（`:172` / `:523`）、`harness_send` / `harness_abort` / `harness_approve` 等（`:3133` 起）只取 `VaultScope` | 没有会话 id，无法指定「停 A 的那一轮」 |
| 事件信封 | `ScopedSink` / `stamp_scope`（`events.rs:77-100`）只盖 vault + `session_token` | 信封其实已带令牌，前端却只用它「丢旧事件」 |
| 前端令牌 | `sessionTokens.retire`（`src/harness-session-tokens.ts`；`harness-panel.ts` 约 13396–13420 行）切走即作废 | 把「切走」当成「会话结束」，迟到事件被丢 |
| 活动记账 | `createVaultActivityStore`（`src/harness-activity.ts`）键 = vault，记录 `{ phase, unread }` | 同 vault 两个会话共用一条记录 |
| 视图世代 | `viewGeneration`（`harness-panel.ts:5512`）单计数 | 这条本身可以保留：一份视图只绑定一个会话 |
| spec | `openspec/specs/harness/spec.md:521`「busy 下也成功」、`:525`「需要真正切换时的 busy … 失败」、场景「busy 下只允许当前项直切」；归档 change `avoid-session-restore-duplicates-nov24` 是这些条款的来源 | 需要 MODIFIED |

REVIEW.md「现状断言只读了 requirement 的一句话」条的防线已执行：「会话边界」整条读过，并核对了 `harness-sessions-per-vault`（M433）之后的现状——盘上已按 vault 并存多份历史 JSONL，内存态是「一个 vault 一个活跃会话」。

## 2. 关键设计决策

### D1 会话身份 = 逻辑会话令牌，命令显式寻址

后端已有进程内单调的 `Session::subagent_token`（`session.rs:1058`、`next_subagent_token`），事件信封已携带。本 change 把它升格为**唯一**会话身份（不另造 id，避免 REVIEW.md「同一语义两处真源」）。`sessions` 表改为 `HashMap<(vault, token), Session>` 加每 vault 一个「当前令牌」指针。会话级命令增加 `session_token` 参数；未知 / 已作废 / 跨 vault 的令牌返回 `harness_session_unknown`，不回落到当前会话。

「新会话」仍是懒建立（重置本身不建会话，沿用 `pending_open`）：当前指针可以指向「空槽」，空槽没有令牌。`harness_send` 的 `session_token` 允许 `None`，仅当当前指针为空槽时合法，语义是「为空槽建立会话并返回令牌」；其余命令不接受 `None`。这保持现有的懒建立与 JSONL 开文件时机不变。

备选：每次「新会话」立即建会话并铸令牌。否决：会改变 JSONL 开文件时机（旧文件封闭 + 新文件首行 `opened_from=reset` 的口径）与「新会话幂等」场景，面更大。

### D2 驻留集：只驻留必要会话

驻留 = 当前会话 ∪ 持有排队 / 在途 / 等待批准轮次的会话 ∪ 已终态但未读的会话。其余（空闲且已查看）切走即退出内存，再次点击走现有恢复路径（查看零写盘、首次真实请求发布恢复文件）。这样「运行中切走再切回」不 fork，而空闲会话的行为与今天逐字一致，「源行与恢复行独立」「A→B→A 零新增」等既有场景不用改。

备选：所有会话常驻。否决：内存随浏览的历史线性增长，并把「切回空闲会话」从 fork 变成原地续写，改写 spec 里整套恢复 / 分支语义，超出本诉求。

代价：未读会话在被查看前一直驻留；上界是用户自己发起的会话数，不加上限（YAGNI），在风险表里登记。

### D3 前端一份视图 + 按令牌路由

transcript DOM 只有一份，绑定当前会话；切换 = 取目标会话快照重建 + `viewGeneration++`（沿用现有「切回在途 vault」的对账路径，作用域从 vault 细化到会话）。事件按 `(vault, token)` 路由：当前会话 → 渲染；其余 → 只更新活动记录。`sessionTokens` 的 retire 只在「新会话 / 撤回 fork / 删除 / 关闭 vault」时调用，切走不再 retire。活动 store 键改为 `(vault, token)`，vault 级读数（标题栏钮、切换器行）是聚合函数，**不新增第二套相位机**（`reduceSendPhase` 仍是唯一转移规则）。

### D3b 会话键与收养规则（实现期定稿，评审后修订）

- 会话表键是结构化的 `SessionKey { root, token: Option<u64> }`：`None` = 该 vault 的当前会话，`Some` = 后台会话。不拼 `root#令牌` 字符串前缀——字符串形态会让「以 `#` 结尾的另一个 vault 根」与后台键混淆。
- 换入后台会话（`live-<令牌>` 行 / 后台持有的文件）会让出当前会话，因此与「新会话 / 恢复历史」同走未发布批次守卫（`guard_unpublished_replacement`），在取 sessions 锁之前执行。
- 前端**收养**（视图改认一个账本里没见过的令牌）只在视图自己发起的动作窗口（`adoptWindow`：空槽首发 / 发送 / 恢复 / 新会话 / 撤回 / cron 点击运行在途）内、且令牌比视图令牌更新时发生。窗口外的未知令牌一律按后台会话处理；重载 / 切 vault 后先用驻留清单（`harness_list_sessions` 带 `session_token` / `busy` / `waiting`）填满账本（`seedSessionBook`），后台会话因此「已知」，不会被收养、其在途 / 待批读数也能在重载后找回。
- `viewToken` 只有一个写点（`setViewToken`）：令牌变了，入口条的「非当前」口径随之变，必须重画。
- 读账本的 hash 与返回给模型的内容取自同一次读到的字节；已被停止的 `resume` 不宣告排队、不占名额（`TurnSlot` 的 Drop 只释放仍持有的名额）。

### D4 并发上限：全局常量 2，等待批准释放名额

实现位置放在 `scheduler.rs` 旁新增一个进程内单例计数闸（FIFO、`Condvar`），名字区别于 `ProviderGate`（按 provider、给子请求用）和 `ConcurrencyGate`（会话级子代理许可）：三者关心的资源不同，不合并。轮次线程在 `begin_turn` 之后、首次 `llm_request` 之前取名额，终态释放；批准闸 park 前释放、被批准后以「续跑优先」重新取。

备选 A：待批期间持有名额。优点是实现最简；缺点是用户不处理批准就会让名额被占满，且原型「待批 + 排队」场景的信息（A、B 待批时 C 能跑）无法成立。备选 B：上限做成配置键。否决：原型称其演示值，但抬高它直接抬高同时烧配额的上界，沿用 `AUTO_WAKE_CHAIN_MAX` 的安全绳口径。

排队状态由后端事件 `turn_queued` / `turn_dequeued`（名称实现期定）告知前端；排队轮次尚未 `llm_request`，故停止 / 删除不留恢复文件。

### D5 清单行的来源：已发布文件 ∪ 驻留的排队 / 在途会话

既有规则「待发布恢复不占清单行」的前提是「行身份 = 一份文件」。排队中的首次发送没有 `llm_request`，文件未发布，用户切走后就没有行可点回。因此给驻留且持有排队 / 在途轮次的会话开一个例外：行身份用令牌，文件发布前按轮次开始时刻落位，发布后回到按链上活动时间落位（已写进「会话边界」条）。排序仍只由后端产生，前端不重排。

### D6 写冲突：读时 hash，写时比对

`fs_io::file_revision` 本身就是内容 SHA-256（`fs_io.rs:1459`），`vault_read` 的读结果已带 revision；`vault_patch` 已有 `expected_revision` 的批准窗 CAS（`tools.rs:1886`），但放行档传 `None` 时取「执行时刻当前值」（等于没比对）。本 change 在会话上加 `read_hashes: HashMap<path, revision>`：`vault_read` / 读类工具成功时记录，写工具比对：有记录用记录，无记录回落预览时刻 revision，自己写成功后更新记录。不符统一 `document_conflict`，不写入。放行档不再走「取当前值」。这一处要覆盖 `vault_patch`、覆盖式 `vault_create`、`vault_move` 的目标文件检查；具体清单实现期以 `tools.rs` 的写工具表为准。

冲突后的「重读 + 重新审批」不新增机制：错误回给模型，模型重读再提新调用，新调用走正常审批。MUST NOT 做自动重试。

### D7 通知：复用 cron 的平台层

仓库已有 macOS 通知平台层（`src-tauri/src/notify.rs`、`cron.rs` 的 `notify_permission_notice` 等，change `add-cron-notification-relaunch`）与点击唤起路径。新增一个「会话事件」通知种类，点击唤起后经事件把 `(vault, token, kind)` 交给前端做切换 + 定位。去重键 `(token, kind)`；触发判据在后端终态 / 批准请求发射点判（应用是否前台由前端上报或后端查窗口焦点，实现期选择，下列 §4 列出）。

### D8 入口条 / 通知 / 列表只跳转

三者都只发「切到会话 X 并定位」这一个动作，由前端一个函数实现，避免三份跳转逻辑漂移。

## 3. 对单活动会话依赖的重核

下面每一项都是对源码重新读过之后的结论；实现时逐条回归。

### 3.1 会话表与命令（`harness.rs`）

`acquire_turn` / `begin_retry` / `request_abort` / `with_session` / `harness_*` 命令改为 `(vault, token)` 寻址。`with_session` 持 `sessions` 互斥锁的全部调用点需要核对锁序，尤其 `request_abort` 里「释放锁之后再广播停止给子运行」那段（已有注释说明自锁风险），多会话下仍成立。

### 3.2 事件（`events.rs`）

`ScopedSink` 已盖令牌，不改。`TauriEventSink` 之外还有 `persistence_forward`（留存健康跃迁出口，挂在 Runtime 而非轮次）：健康是**按会话**的（每个会话各有 JSONL 句柄），事件信封要保证带令牌，前端按令牌准入（`persistenceEventAdmitted` 已按 vault 分账，改为按 `(vault, token)` 水位）。

### 3.3 批准（`approval.rs`）

现状「一次一轮至多一个挂起请求」是**会话内**约束，多会话下仍成立（每会话至多一个，所以跨会话最多同时有 N 个待批）。`harness_approve` 需要 `(token, approval_id)`；`harness_approve` 若命中别的会话的 id 必须失败。批准 id 序号 `approval_seq` 是进程内唯一，不必改。`request_abort` 收回待决项的通道（`Withdrawn`）按会话。

### 3.4 审查闸（`review_gate.rs`）

审查调用本身无会话状态，按 vault 取策略、按目标取环境说明；只有测试钩子 `AFTER_REVIEW_HOOKS` 按 vault id 触发，同 vault 并行测试需要按令牌区分（仅测试代码）。结论：生产路径无需改，实现时核对钩子竞争。

### 3.5 调度（`scheduler.rs`）

`ProviderGate`（每 provider 一个信号量，父会话往返优先）与 `ConcurrencyGate`（会话级 `max_concurrent`）不改。两条需要核对：① 多个交互会话同时占用同一 provider 的许可，父会话优先级是「会话自己的往返优先于其子请求」，跨会话是 FIFO，属可接受；② 新增的全局轮次闸与 `ProviderGate` 是两层，取序固定为「轮次闸 → provider 闸」，避免反向等待。`AUTO_WAKE_CHAIN_MAX` 链计数按会话。

### 3.6 子代理（`subagents.rs`，spec `harness-subagents`）

`parent_busy()`（`subagents.rs:527`）经 `runtime.with_session(&scope, |s| s.is_busy())` 判父会话是否忙，`on_background_finished` 用它决定唤醒时机（`:836`）。多会话下 `scope` 必须带令牌，否则 A 的子代理完成时会读到 B 的忙闲而误唤醒 / 误推迟。`hub` 已是 `Session::subagent_hub()` 的会话私有对象，改动集中在 `scope` 的构造处。`harness-subagents` 的 requirement 文字不改：它们讲的是「父会话」，本来就是会话级概念。

### 3.7 恢复占用栅栏与撤回 fork（`session.rs:857-902`、`harness.rs:1068`）

`RESUME_FENCE` 与 `claim_resume(source)` 按**源文件**键控、进程全局，与「活动会话个数」无关：撤回持栅栏检查「是否有恢复占用派生」再删除 A，恢复在读源之前登记占用。多会话新增的风险是**驻留会话持有的文件**：撤回 fork 删除源文件 A 之前，需要确认没有别的驻留会话（后台）正以 A 为 `restored_from` 祖先或正是 A 本身——后者在现状里被「当前会话」独占，现在要把「驻留表里是否有会话持有该文件」纳入同一把栅栏的检查。D2 还保证「同一份已发布文件在内存里不会有两个会话」，这条是栅栏判据的前提。

### 3.8 其余按 vault 键控的状态

`pending_open`（重置后的 `opened_from`）：仍按 vault（空槽语义）。`tool_policies`（cron 交接契约的工具白名单，`start_turn` 在拿到 busy 之后写入）：改键为令牌，交互路径无条目。`Runtime::isolated()` 的无人值守实例不参与。

## 4. 通知触发点（实现期定的两个选择）

- 「应用是否失焦」由谁判：优先前端 `document.hasFocus()` / 窗口事件上报给后端缓存一个布尔，后端在发射点读缓存；备选后端直接查窗口。选前者，避免平台差异。
- 非 macOS 的降级：本仓现有通知层只覆盖 macOS 打包实例与 tauri 通用通知；平台不可用时静默跳过，pane 内入口条与列表状态是权威。

## 5. 视觉保真（原型：`design/prototypes/harness-multisession/index.html`）

口径是原型 HTML 的观感，不追求逐像素；并排截图对照（原型 52 张截图 vs 实现），出 verdict 前必做。取值逐项来自原型 CSS，实现时 token 名按 `src/style.css` 现有三主题。

**布局节奏**

- 会话浮层：宽 312px（pane 346 / 481 下均为 `max-width: calc(100% - 16px)`），内边距 4px，圆角 `--r8`，行间距 2px，列表最大高 320px 纵向滚动（细条 4px，沿用 REVIEW.md「新增 overflow 容器先定档」的细条档，右缘 12px 内的常驻删除钮归隐藏条档，实现时按 `tests/unit/scrollbar-registry.test.ts` 登记）。
- 行：`padding 4px 6px`，图标 14×14、间距 6px，会话名撑满并省略，状态词 `--fs-label-s`，时间 `--fs-micro`，删除钮 20×20。
- 入口条「N 个会话等你」：整宽、`padding 7px 12px`，底边 1px 边框，位于标题栏下、transcript 上。
- 列表脚注（排队时）：顶边 1px 浅边框，`padding 5px 6px 3px`，`--fs-micro`、`--text-3`。
- 排队说明（transcript 内）：`margin-top 4px`，`padding 4px 6px`，左条 2px `--pending`，`--fs-meta`、行高 1.5。

**卡片 / 块样式**

- 写冲突块：左缩进 17px（与工具行同轴），`padding 6px 8px 7px 10px`，左条 3px `--danger`，底 `--danger-tint`；头行 600 字重 `--danger`，`document_conflict` 码用 mono `--fs-micro`；hash 键值对用两列网格、值 mono。
- 重读结果块：1px 边框、`--r6`、底 `--content-bg`，mono `--fs-label-s`、行高 1.65；变更行用 `--accent-tint` 底（eink 用 `--sel`）并带右侧「你刚改的 / 新增」标签。
- 批准卡沿用现有 `.lumir-hp-approval*`，不改样式；定位描边 2px `--accent`。
- 错误行沿用 `.lumir-hp-error`（`--danger-tint` 底、3px 左条、✕ 前缀、600 字重）。

**字层级**：会话名 `--fs-meta`（当前行 600）、状态词 `--fs-label-s`、时间与脚注 `--fs-micro`、入口条标题 `--fs-ui-s` 600、副行 `--fs-label-s`、go 文案 `--fs-label-s` accent。

**各状态样式**

- 运行中：旋转环，状态词 `--text-2`（`prefers-reduced-motion` 下停转）。
- 待批：图标与状态词 `--accent`、状态词 600，行底 `--accent-tint`（当前行除外，当前行用 `--sel`）；eink 无 tint，用 `inset 0 0 0 1px var(--border)` 内框。
- 完成未读：6×6 `--accent` 实心圆点 + 状态词 `--accent`；查看后改 ✓ + `--text-3`「已完成」。
- 失败：图标与状态词 `--danger`。排队：图标与状态词 `--pending` 500 字重，eink 下状态词 `--text-2`。
- 当前行：`--sel` 底 + 会话名 600 + `aria-current=true`；hover `--hover`。
- 三主题（light / dark / eink）与 346 / 481 两档宽度都要出图；eink 不依赖彩色与中间调。
- 系统通知横幅在原型里是页面内模拟，**不入产品**；真实通知用系统样式，标题 = 会话名，正文 = 事件摘要。

手感类（浮层开合节奏、旋转环速度、滚动定位动效）归 Alex 手感裁决，不进机器判据。

## 6. 实现分段（建议提交序，每段可独立 review）

1. 后端寻址：令牌化 `sessions` 表与全部会话命令、`harness_session_unknown`、bindings 重导出；前端先接令牌参数、保持单会话行为（此时仍可 `harness_busy` 拦切换，验证回归）。
2. 前端多会话：活动 store 键细化、事件路由、切换不 retire、驻留集；解除切换 / 新建 / 恢复的 busy 拦截。
3. 会话列表状态、入口条、文案、删除口径。
4. 全局并发闸与排队事件、等待批准释放名额。
5. 写冲突检测。
6. 系统通知。
7. 验收场景、视觉场景、lumir skill、基线截图（交 Alex 过目后再 `--update`）。

## 7. 与在途 change 的交叠

本 change 在两个在途 change 合入前不开始实现，合入后 rebase 再做。

**`harness-plan-progress-dec16`**（改 Session、加 `update_plan` 工具与进展条）：

- `Session` 新增 `plan` 字段、事件与快照新增计划形状：计划是**会话级**状态，随令牌路由；`harness_state(token)` 的快照要带上它，切换会话时进展条跟着重建。进展条的「待批数」只统计当前会话，不与入口条「N 个会话等你」混用。
- 文件冲突面：`src-tauri/src/harness/{session,events,tools,turn}.rs`、`src/harness-panel.ts` 任务区、`src/bindings/**`、`scripts/gen-lumir-skill.mjs`。本 change 的令牌化会改 `session.rs` / `events.rs` / `turn.rs` 的同一批函数签名，rebase 时以对方合入后的结构体为准，再叠令牌参数。
- spec 面：对方 ADDED 2 条 harness requirement 并 MODIFIED `harness-subagents`「任务面板与子代理可见面」；本 change 不改这几条，两者不构成有序链，归档顺序无约束。lumir skill 生成物两边都会动，归档提交以后合并者重新生成为准。

**`move-harness-message-actions-dec16`**（分支 `harness-message-action-row-dec16`，改 `harness-panel.ts` 消息底部操作行）：

- 代码面：消息构建 / 终态收口（`finalizeStreamingMessage`、`attachStoppedMark`、`createWhoLine`）与本 change 的「切换会话时从快照重建 transcript」走同一批函数。操作行「最新一轮常驻、更早 hover 才显示、流式期间不渲染」是对**当前视图**的渲染规则，重建时必须沿用同一个构建函数，不能另写一份。
- 撤回钮挂在当前会话的最后一条用户消息上，随会话切换重建；后台会话没有撤回入口。
- spec 面：对方 MODIFIED「消息呈现」「复制消息」「撤回最近一条用户消息」等，与本 change 的 requirement 不重叠；本 change 的「撤回只作用于当前会话」场景写在新增 requirement 里，不改对方的条。
- `fix-eink-focus-shift-dec16` 修 `.lumir-hp-withdraw:disabled`，本 change 不碰该规则。

rebase 后动手前先在这两处对账一次（`git diff --name-only` 交集），把读数记进 tasks 1.1。

## 8. 验收场景清单

机器层（Rust 单测 / 前端单测 / `tests/visual`）与真机层（`scripts/acceptance`）各写一部分，新断言逐条做反向必红。

1. 运行中切到另一会话不报 `harness_busy`，原会话继续跑，切回是跑到一半的样子且无重复消息。
2. 不同会话并行发送互不阻塞；同一会话第二次发送仍 `harness_busy`。
3. 未知 / 已作废 / 跨 vault 令牌的命令返回 `harness_session_unknown`，不影响任何会话。
4. 后台会话审批挂起：入口条「1 个会话等你」、列表「待批 N」、系统通知三处同时出现；当前会话自己待批时入口条不含它。
5. 点入口条 / 通知：切到所属会话，第一张待批卡滚入视口并有 2px 描边；采纳 / 拒绝（含拒绝原因）后收敛，待批清零入口条消失。
6. 批准卡不在非所属会话里渲染；错令牌批准失败。
7. 后台完成：列表「完成未读」→ 查看后「已完成」；通知点击清未读；停止不产生未读也不清既有未读。
8. 后台失败：列表「失败」、不自动重试（无新 `llm_request`）、切过去走既有重试入口；通知只发一次。
9. 并发上限 2：第三个会话排队并显示「排队中 · 限速等待中」与脚注；名额释放后自动接上；停止排队轮次不留恢复文件。
10. 等待批准释放名额：A、B 都待批时 C 可跑；A 被批准后重新排队续跑。
11. 无人值守 cron 与子代理不占名额。
12. 写冲突：读后文件被外部改 → 批准后写入被拒、文件不变、冲突块文案正确；放行档同样被拒；重读后新审批卡必须再次采纳；自己连续两次写不误报；无读记录回落批准窗 CAS。
13. 并行会话改同一文件：A、B 都读 F，A 写成功，B 写被拒。
14. 新会话在途时触发：新空会话成为当前，原会话后台继续；空闲会话的「新会话」行为与今天一致。
15. 空闲已查看会话切走后再点：走既有恢复路径，零新增文件，首发才发布；驻留会话再点不 fork、不新增文件。
16. 撤回只作用于当前会话，A 在后台运行不受影响；恢复占用栅栏在驻留会话持有源文件时拒绝删除。
17. 后台会话的子代理完成通知与自动唤醒归属正确，`parent_busy` 不串。
18. 删除口径：运行中 / 待批 / 排队 / 当前拒删，空闲两步确认。
19. 通知触发矩阵：失焦 × 当前 / 非当前 × 三种事件；同 sid + kind 去重；停止不通知；点击后撤销。
20. vault 级聚合：同 vault 两会话在切换器行只呈一枚标记；切 vault 不停会话，关闭 vault 停并丢弃。
21. 三主题 × 346 / 481 宽度的视觉场景（四态列表、入口条、排队、冲突块、重读块），无横向溢出；eink 靠形状 + 文字。
22. 键盘 / 可访问性：浮层 ↓ ↑ Home End Esc 与还焦不变，`aria-current`、`aria-expanded`、状态词在 AX 树可读（真机层用 `title` / AX `help` 读数）。
23. 回扫：既有验收场景与单测里对「切换 / 新建 / 恢复 busy 失败」「活动按 vault 键控」的期望逐条改准。

## 9. 风险与回退

| 风险 | 影响 | 缓解 |
|---|---|---|
| 命令签名全量改（bindings 漂移、前后端同时改） | 一次性大 diff，漏改一处就是静默回落到当前会话 | 后端不提供回落；`harness_session_unknown` 让漏改变成可见错误；分段 1 先接令牌、保持单会话行为，回归通过再放开 |
| 事件路由 / 迟到事件准入改动 | 切 vault、撤回、恢复的既有场景回归（令牌水位按 vault 分账的修复史见 `add-harness-message-withdraw-nov26`） | 水位改为按 `(vault, token)`；既有撤回 / 恢复 / 跨 vault 单测与场景全量回扫 |
| 锁序 / 死锁（`sessions`、wake、resume fence、新轮次闸） | 卡死整个 harness | design §3.1 / §3.5 / §3.7 列了锁序；取序固定：栅栏 → sessions → wake；轮次闸只在无锁时等待；加并发压力单测 |
| 待批占用 / 释放名额的续跑饥饿 | 已批准调用迟迟不续跑 | 续跑优先于新轮次；单测覆盖 |
| 读 hash 记录的误报 | 用户在编辑器里正常编辑同一文件后，agent 写入被拒 | 这是预期行为（文件确实在读后变过）；错误文案说明原因，agent 重读后重新审批 |
| 未读驻留累积 | 内存随未读会话增长 | 上界是用户自己发起的会话数；查看后释放；不加上限（YAGNI），观察 dogfood |
| 与两个在途 change 在 `harness-panel.ts` 冲突 | rebase 成本 | §7 的交叠清单；合入后再实现，先对账 |
| 通知噪音 / 授权被拒 | 打扰或无声 | 去重 + 停止不发；授权被拒时静默，入口条与列表是权威 |

**回退**：不改持久化格式（JSONL、文件名、`session_open` 字段都不变），没有不可逆数据，因此回退 = `git revert` 实现提交序列；按 §6 分段提交使每段可单独回退。不引入特性开关：开关会让「切换在 busy 下是否失败」出现两套行为，等于保留旧路径，而旧路径没有读者（单用户应用）。

## 10. AI 入口

该能力是用户对会话的并行操作，不是模型可调用的动作：模型没有、也不应有「切换 / 新建会话」的工具（模型要并行工作已有子代理 `task`）。因此 AI 入口是**重新生成 `lumir` skill 正文**：在 harness 条目里补多会话说明（可同时开多个会话、后台继续跑、列表状态词、并发上限 2 与排队、写冲突后须重读并重新审批），使模型能回答用户关于多会话的问题，并在遇到 `document_conflict` 时知道该重读。`scripts/lumir-skill-exempt.json` 不新增豁免：`harness` capability 本就有索引行。

