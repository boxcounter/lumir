# Proposal: cron 跨 vault 后台运行——目标 vault 未打开也照常运行

- Change ID: add-cron-cross-vault-run-dec21
- 日期: 2026-12-21
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: [ADR 0015](../../../../docs/adr/0015-cron-task-delegation.md) 第 7 条；落地拆分第 3 项
- 依据调查: 本机只读调查备忘录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reports/cross-vault-run-dec21.md`（241 行，git 外；打开：`open /Users/boxcounter/Code/Boxcounter/lumir/.local/reports/cross-vault-run-dec21.md`）
- 依赖: [add-cron-task-visibility-dec20](../../archive/2026-12-23-add-cron-task-visibility-dec20/proposal.md) 已于 2026-12-23 归档（见「与在途 change 的衔接」；本 change 的 delta 正文已按归档后的 living 核对）；`add-cron-run-landing-dec22`（提交 f1f2bf86）与 `add-cron-hourly-schedule-dec21`（提交 cd158d82）亦已于 2026-12-23 归档，本 change 的 MODIFIED 底稿含它们并入的内容

## 先看这里

今天一条定时任务的目标 vault 没打开，到点就不跑：运行被延后到当日下一次拉取触发，当日始终没打开就当日跳过，
跨日不补。挡住它的是三道闸：判定函数判「目标不是当前 vault」就跳过、前端交接通道会切换用户当前 vault、后端
运行入口要求「目标必须等于当前 vault」。

本 change 按 ADR 0015 第 7 条放开无人值守运行（`run-then-notify` / `silent-run` 的到点触发）：目标 vault 没打开也
照常在后台运行，按目标 vault 装配上下文与权限，**绝不切换用户当前 vault**。做法是让运行槽位自带目标 vault 根、
由后端直接起跑，不再经前端交接。

## Why

事实与行号来自上面的调查备忘录（除单独标注外，行号以 `master@6429d100` 为准）：

1. **装配链已经按 vault 根参数化，只差两处。** 一次 harness 运行里真正读「当前打开的 vault」的只有两处：command 层
   把 `VaultState` 变成 `VaultScope`（备忘录 26–29 行），以及 cron 的前端交接通道加后端「目标必须等于当前」校验
   （备忘录 79–83、104 行）。上下文装配、权限策略、判定、审查模型、沙箱规格、工具路径解析、会话留存、无人值守槽位
   全部已经按 `scope.root` 取值（备忘录 31–77 行、87–92 行）。
2. **三道闸挡着，去掉一道不够。** 判定闸（`cron::plan` 的 `vault_not_current` / `not_ready`，备忘录 100 行）、前端闸
   （`ensureCronVault` 会切换用户当前 vault，备忘录 103 行）、后端闸（`harness_cron_run` 的 `vault_not_open`，备忘录
   104 行）。
3. **ADR 已经裁决。** ADR 0015 第 7 条：目标 vault 未打开时照常在后台运行，按目标 vault 装配上下文与权限，按目标
   vault 自己的权限档位处理越界动作，MUST NOT 切换用户当前 vault；用户点击 `notify-then-run` 通知时仍可切换。
   该 ADR 的「落地拆分」第 3 项明写这一项各自走 OpenSpec（[ADR 0015](../../../../docs/adr/0015-cron-task-delegation.md) 第 47、67–74 行），
   因此本 change 不新写 ADR。
4. **安全性由既有机制给出，不需要新写隔离代码。** 沙箱把「其他已登记 vault 的根」整体拒读拒写（备忘录 56–58 行；
   living spec `harness` 的「cli_run 沙箱」条）。后台运行以目标 vault 为根时，用户正打开的 vault 自动落进这一档。

## 已定方案（代裁）

以下七条是编排方依据 ADR 0015 / ADR 0011 / 既有裁决做的代裁，spec 增量已按此写就。**Alex 可在节点 1 逐条否决**；
否决哪条，改哪条对应的 spec 增量即可，其余不受影响。

### D1 用户在场发起的运行一律允许切换到目标 vault

- **内容**：点击 `notify-then-run` 通知、面板「现在运行」、面板「立即运行」都切到目标 vault。目标 vault 有未保存
  修改时不自动丢弃，走既有切换前置门；用户未选择继续时该次运行不落地并给人话提示。
- **依据**：既有裁决「立即运行总落在交互会话槽位、用户看见运行过程」（已归档 change `add-cron-task-visibility-dec20` 的
  「立即运行」条与它的 proposal「需要裁决的事项」第 1 条）；ADR 0015 第 7 条的 MUST NOT 只约束无人值守运行
  （`run-then-notify` / `silent-run` 的到点触发），后者绝不切换。
- **被否备选**：① 面板按钮也不切、改后台跑——点按钮的人就在场，看不到过程，且与既有裁决冲突；② 只允许点击通知切、
  面板按钮不切——两条入口语义分叉，用户在场却看不到运行发生在哪个 vault。

### D2 目标 vault 从未在 Lumir 打开过（无稳定 id）：跳过 + 诊断 + 面板一句人话，不后台替它注册

- **内容**：跳过并落诊断；任务面板给一句人话「这个 vault 还没在 Lumir 里打开过，打开一次后任务才会运行」。该 vault
  之后被用户打开一次即获得稳定 id，同日内的下一次拉取触发重新评估并照常运行。
- **依据**：注册表写入会让该 vault 出现在用户的 vault 列表里，是用户没要求的副作用（备忘录 111 行）；仓内「变更默认
  直接切断」纪律——没有第二个消费者就不建后台注册这条路径。
- **被否备选**：① 后台替它注册（改用户的 vault 列表，且注册带 sweep 等写盘副作用）；② 只跳过不提示（用户只会看到
  任务永远不跑）。

### D3 可见性：后台跨 vault 运行对用户当前 vault 默认不可见

- **内容**：要读用户当前 vault，须目标 vault 的策略显式 `grants` 授权；授权后被授权 vault 自己的 `deny` 与 `.lumir/`
  只读保护照常生效。
- **依据**：ADR 0011 第 4 节沙箱表「其他已登记 vault 的根目录（被 `grants` 授权者除外）」，与 Alex 2026-12-12 裁决采纳的
  「vault 之间默认互不可见」（[ADR 0011](../../../../docs/adr/0011-harness-sandbox-and-auto-review.md) 第 120 行）；
  备忘录 56–58、129–130 行。
- **被否备选**：① 让后台运行可读当前 vault（要新写跨 vault 授权逻辑，且推翻 ADR 0011 已裁决口径）；② 每次运行弹授权
  （无人值守不能挂起等批准）。

### D4 并发：每任务仍至多一个在途；不同任务可同时在途；不新增后台运行总数上限

- **内容**：沿用既有 provider 级并发闸。
- **依据**：living spec `cron`「同一任务同一时刻 MUST NOT 有多个在途运行」；provider 闸是进程级共享（备忘录 77 行）；
  ADR 0015 第 2 条（只在 Lumir 进程运行时评估与执行，不升级系统级守护）。
- **被否备选**：新增后台运行总数上限——今天没有第二个消费者，按「变更默认直接切断」不建。

### D5 前提：无人值守运行不再要求前端接线层就绪 / 主窗口在场 / 当前 vault 已打开

- **内容**：仍要求应用进程在运行（进程内守护的定义不变）。`plan` 的 `not_ready` 语义相应收窄：不再因这三者缺席而落
  `not_ready`。
- **依据**：ADR 0015 第 2 条与第 7 条；今天交接通道要求主窗口在场（备忘录 81 行），后端直接起跑后这个前提自然消失。
- **被否备选**：保留前端交接通道——跨 vault 落不了地，且必然要求切换用户当前 vault。
- **边界**：守护线程「在主窗口就绪之后启动」是冷启动合同（ADR 0002 第 6 条），本 change 不动；收窄的只是单次运行的
  发起前提。

### D6 可见面点名 vault：面板任务行与运行记录显示非当前 vault 的名称

- **内容**：任务的目标 vault 不是当前打开的 vault 时，面板任务行与运行记录以次要文字显示该 vault 的显示名（vault
  目录名，不是绝对路径）；目标 vault 是当前 vault 时不显示。
- **依据**：跨 vault 运行的结果落在另一个 vault 里，不点名会让随后的切换显得莫名其妙；备忘录 117、133 行。
- **被否备选**：① 不显示（用户看到「已完成」却不知道发生在哪）；② 显示绝对路径（泄露路径，且与运行记录「MUST NOT
  记录 vault 路径」冲突）；③ 所有任务常驻显示 vault 名（当前 vault 的任务是噪音）。
- **注**：这是对 Alex 已确认原型（2026-12-21 确认的 cron 面板 v2「今日动态」方向）的**增量**，原型未覆盖这个元素。
  视觉口径见 `design.md` 的「视觉保真」；按仓内纪律，没有原型核对过的视觉变化，基线 `--update` 前的截图仍须 Alex 过目。

### D7 失败上屏：跨 vault 无人值守失败不额外弹提示

- **内容**：失败出现在既有的失败可见面——modeline 指示钮的红色数字（未解决的失败次数）与任务面板「今天」时间线的失败行
  （带「看原因」）；「等你处理」色块只放待处理提醒，失败已在时间线里时不在那里重复失败详情；`run-then-notify`
  的结果通知照旧；`silent-run` 仍静默。
- **依据**：living spec `cron` 的三档触达策略与已归档 change 的「modeline cron 指示器与任务面板」条（失败可见面）；不新增打扰面。
- **被否备选**：跨 vault 失败额外弹提示——无人值守失败可能天天发生，额外提示会变噪音，且会破坏 `silent-run` 的静默语义。

## What Changes

逐条对应三处 spec 增量：

1. **`specs/cron/spec.md` · MODIFIED「运行装配与会话形态」**：把「目标 vault 不是当前打开的 vault 时延后、当日未打开则
   当日不运行」改写为「按目标 vault 装配上下文与权限并照常后台运行，MUST NOT 切换用户当前 vault、MUST NOT 打开目标
   vault」；对应场景换名为「目标 vault 未打开时照常后台运行」。（该 requirement 走 RENAMED → REMOVED → ADDED 桥接，
   因为 OpenSpec 1.12 的 validate 不许 MODIFIED 更名场景。）
2. **`specs/cron/spec.md` · MODIFIED「运行时定时守护」**：触发判定保持纯函数（不读文件系统、不写盘）；新增独立的一步
   **可派发性检查**（目标 vault 是否已登记、目标目录是否可读、策略文件是否可读且合法），它 MAY 读注册表与策略文件，
   MUST NOT 写盘、MUST NOT 写 `last_fired`；无人值守运行的发起前提收窄为「应用进程在运行」。
3. **`specs/cron/spec.md` · ADDED「跨 vault 无人值守后台运行」**：不切换 / 不打开当前 vault、按目标 vault 装配、可见性
   （D3）、可派发性与未注册处置（D2）、失败收口（D7）、并发（D4）、用户在场发起的运行不受约束（D1）。
4. **`specs/cron/spec.md` · MODIFIED「运行记录」**（D6 的记录落点）：在归档后 living 的现行字段闭集合之上，跨 vault 运行的
   记录额外带目标 vault 的显示名（vault 目录名，MUST NOT 记绝对路径；显示名不参与会话归属与派发判定）。
5. **`specs/cron/spec.md` · MODIFIED「modeline cron 指示器与任务面板」**（D6 的面板落点）：任务行与它展开的每条运行记录，
   在目标 vault 不是当前打开的 vault 时以次要文字显示该 vault 的显示名；不改变该行的匹配对象、游标空间与既有操作语义。
6. **`specs/harness/spec.md` · MODIFIED「面板收起与跨 vault 的活动在场」**：场景「无人值守 cron 不参与跨 vault 记录」
   里「后端结构上拒绝跨 vault 派发」这句已不成立，改为「后台按目标 vault 装配并运行，隔离 runtime 不发面板事件」；
   结论（任何 vault 的行与标题栏钮都不因这次运行改变）不变。
7. **`specs/harness/spec.md` · MODIFIED「harness 工作区（vault 绝对根与路径边界）」**：把「绑定一个当前 vault」改写为
   「绑定一个 vault 根」，并按运行来源取值（交互与子代理 = 用户当前打开的 vault；无人值守定时 = 任务配置的目标 vault）；
   同时声明本 capability 其余 requirement 里的「当前 vault」按本条解释为该次运行绑定的根。
8. **`specs/harness/spec.md` · MODIFIED「cli_run 沙箱」**：新增「后台跨 vault 运行」段——沙箱规则以该次运行绑定的 vault
   为「当前 vault」，用户界面上当前打开的另一个 vault 落进「其他已登记 vault」而整体拒读拒写。
9. **`specs/vault-workspace/spec.md` · MODIFIED「vault 打开」**：后台运行不构成打开（不写 `VaultState`、不启动 watch、不做
   全量枚举与建图、不写 `last_vault`）；「同一时刻只有一个打开的 vault」在有后台运行时仍成立。
10. **`specs/vault-workspace/spec.md` · MODIFIED「vault 注册表与显式重映射」**：后台运行 MUST NOT 写注册表（不注册、不
    `sweep`、不改 `last_opened_at`、不写治理标记）；未登记的目标 vault 按不可派发处理。

## Non-goals

- **不把「任意 vault 的后台运行上下文」推广到子代理或手动运行**：那要先写 ADR（备忘录 189 行）。本 change 只放开 cron 的
  无人值守运行这一条路径；`task` 工具仍没有 `vault` 参数。
- **不引入系统级守护**：仍只在 Lumir 进程运行时评估与执行（ADR 0015 第 2 条）。
- **不碰脚本执行者与落地动作**：ADR 0015 落地拆分第 4 项，另立 change。
- **不新增命令面板 / 全局键位 / 常驻角标**：可见面只加一行次要文字。
- **不改沙箱模型、策略文件格式、审批档位**：全部沿用 ADR 0011 既有口径。
- **不改小时级调度与按触发时刻去重**：ADR 0015 落地拆分第 2 项，另立 change。
- **不改 vault 打开链路、切换链路与前端切换逻辑**：点击与手动运行沿用现状。

## Impact

- **影响的 specs**：`cron`（2 条 ADDED + 3 条 MODIFIED，其中一条 ADDED 走 RENAMED/REMOVED 桥接）、`harness`（3 MODIFIED）、
  `vault-workspace`（2 MODIFIED）。
- **影响的代码**（实现期，不在本 change 的起草范围）：`src-tauri/src/cron.rs`（`plan` 输入与 `SkipReason` 闭集合、可派发性
  检查）、`src-tauri/src/harness.rs`（不经 `VaultState` 的 `VaultScope` 构造点、后端起跑入口、终态回执不经前端）、
  `src-tauri/src/vault_registry.rs`（只读查找稳定 id 的入口）、`src-tauri/src/lib.rs`（守护线程不再为无人值守运行 emit
  `cron:run`、回执直接投 `CronMessage::RunResult`）、`src-tauri/src/logging.rs`（新 skip 原因）、前端面板行与文案表、
  `src/bindings/**`（ts-rs 重导出，若类型面变化）。
- **验收面**：`cargo test`（纯函数层 + 沙箱逃逸用例）、`scripts/acceptance/scenarios/`（跨 vault `silent-run` /
  `run-then-notify` 各一条，含「用户正在 A 里编辑未保存内容」）、既有 cron 场景回扫、视觉门禁（面板行新增次要文字）。
- **关联约束**：冷启动 <300ms 不受影响（可派发性检查只在交接前做，不进启动路径）；不改写源文件铁律不受影响（本 change
  不碰 vault 内容）；信息卫生——显示名是 vault 目录名，不落绝对路径。

## 验收判据（外部信号，不靠自评）

照调查备忘录 §4.4（211–220 行）：

1. **纯函数层（`cargo test`）**：目标 vault 非当前 / 无当前 vault 时 `Plan::Handoff`（替换钉住旧行为的单测）；每个新 skip
   原因一条。
2. **沙箱逃逸用例（macOS 真实 `sandbox-exec`，进 `cargo test`）**：以 B 为根的后台运行读 A 的文件、写 A 的文件、写 A 的
   `.lumir/` 全部以权限错误失败；B 的 deny 路径读不到（错误与「不存在」同形）。
3. **绝不切换当前 vault**：一次跨 vault 后台运行前后，`VaultState` 的 root / 世代号 / watcher / graph 不变，前端
   `loadedRoot` 不变，A 的文件树与标签不变。
4. **策略来源**：B 的 `.lumir/permissions.json` 生效——`tier=ask` 时越界动作按拒绝回送且运行继续；`tier=full` 时直接执行；
   B 的 deny 命中返回与不存在同形的错误。
5. **留存与可见面**：会话文件落在 `sessions/<B 的 id>/`；A 的会话列表不出现该会话；结果通知点击后切到 B 并恢复该会话。
6. **失败收口**：目标不存在 / 未注册 / 策略非法 / 目录不可读各落一条明确终态（`cron_run_skipped` 或
   `cron_run_finished(ok=false, error=…)`），且不写 `last_fired`。
7. **并发**：同一任务两个触发只有一个在途；后台运行不占交互 `TurnSlot`（交互仍可并发 2 轮）。
8. **真机验收场景**：跨 vault `silent-run` / `run-then-notify` 各一条，含「用户正在 A 里编辑未保存内容」的情形。

新增判据（本 change 特有）：

9. **面板点名 vault**：目标 vault 非当前时，任务行与运行记录出现该 vault 的显示名（目录名）；当前 vault 的任务不出现；
   行内无绝对路径。
10. **未注册不写注册表**：一次未注册目标 vault 的到点触发前后，注册表目录逐字节不变；面板出现那一句人话。

## AI 入口

- **`cron_task_*` 工具参数不变**：`cron_task_create` / `list` / `remove` / `pause` 的参数与校验口径不动（`vault` 仍是绝对
  路径，缺省取会话当前 vault）。本 change 不新增工具、不改参数。
- **工具说明与「定时任务」固定段**（`src-tauri/src/harness/prompts/cron-reference.md`）需补一句：任务的目标 vault 从未在
  Lumir 里打开过时，任务不会运行；让用户先打开一次。这条要写进 tasks，否则模型会以为「配了就一定跑」。
- **`lumir` skill**：生成器只读 living spec（`openspec/specs/*/spec.md`），本 change 归档时由归档包装器重新生成并
  `--check`；起草期不需要重新生成。

## 与在途 change 的衔接

- **归档顺序**：`add-cron-task-visibility-dec20` 已于 2026-12-23 归档，它对 cron「运行时定时守护」的 MODIFIED 已并入
  living spec。本 change 的 delta 正文已按归档后的 living 核对（现行正文 + 本 change 自己的改动）。对「运行记录」与
  「modeline cron 指示器与任务面板」的两条 MODIFIED 以 `add-cron-run-landing-dec22` 归档后的 living 为基（含它并入的落地目标段、
  「带落地目标的运行行」段与两条 Scenario），正文已按该 living 重做。三条 MODIFIED 另以 `add-cron-hourly-schedule-dec21`
  归档后的 living 为基（含它并入的应触发时刻判据段、`usage` / `missed` 段与对应 Scenario），正文已按该 living 重做。此后若又有
  change 改这几条并归档，本 delta 需按新文本重做。
- **门禁约束已解除，两处落点已改写成 MODIFIED**：`add-cron-task-visibility-dec20` 的「运行记录」与「modeline cron 指示器
  与任务面板」已随它归档进 living spec，`scripts/openspec-archive-check.mjs` 判「MODIFIED 指向的 requirement 不在 living
  spec 里」为红这条约束不再适用。D6 的两处落点已按归档后的 living 改写成对这两条 requirement 的 MODIFIED（正文 = 现行
  正文 + 本 change 的改动），不再用「增量例外」声明。
- **v2 面板条款已进 living**：归档后的 living 已含任务面板的 v2 条款（「等你处理」色块 /「今天」时间线 /「接下来」/
  「近 7 天」/「全部任务」/ 失败详情）。D6 的面板 MODIFIED 整条复制现行正文后追加点名段落；D7 的失败可见面已按归档后的
  living 改写为「指示钮的红色数字 +『今天』时间线的失败行（带『看原因』）」。
- **另一处交叠**：`fix-cron-rejection-notice-dec21` 已于 2026-12-23 归档，只 ADDED 一条「被拒点击提示的归属与呈现」，
  与本 change 无 requirement 交叠。
- **归档顺序（有序链，串行）**：add-cron-run-landing-dec22 → add-cron-hourly-schedule-dec21 → add-cron-cross-vault-run-dec21 → add-cron-script-executor-dec22；后一环归档前按前一环归档后的 living 重做底稿。本 change 在这条链里排第 3：
  `add-cron-run-landing-dec22`（第 1 环）已归档，本 change 对「运行记录」与「modeline cron 指示器与任务面板」的 MODIFIED 已按含
  落地内容的 living 重做；`add-cron-hourly-schedule-dec21`（第 2 环）已于 2026-12-23 归档（提交 cd158d82），本 change 的三条 MODIFIED 已按含小时级内容的
  living 重做；本 change 现在是这条链上待归档的下一环。

## 需要 Alex 裁决的点

> **节点 1 裁决（2026-12-22，Alex）**：对 D2 原话「接受」；对整份提案原话「add-cron-cross-vault-run-dec21 这个提案我没有异议了」。
> 下列三项的处置：第 1 项不在节点 1 裁，实现期出截图、基线更新前交 Alex 过目；第 2 项是技术取舍，编排方按现稿采纳；第 3 项按 tasks 在实现前先探针。

1. **D6 的视觉口径没有原型覆盖**：面板行的次要文字用哪一档字号 / 颜色族，我按既有 meta 档给了默认（见 `design.md` 的
   「视觉保真」）。这是原型之外的增量，基线更新前的截图须你过目。
2. **触发判定的纯度被拆成两步**：living spec 要求判定不读文件系统，而「目标 vault 是否已登记 / 策略是否可读」必须读盘。
   我把它拆成「触发判定（纯）+ 交接前可派发性检查（可读盘、不写盘）」，并改写了「运行时定时守护」的那一句。
3. **未验证项**（承接备忘录附录 236–241 行）：两个独立 Runtime 同时持有同一 vault 的会话时，`vault_patch` 的 revision CAS
   与会话级读账本是否等价；provider 闸在多个后台运行并发时的排队体验；超大 vault 上后台运行首次 `vault_list` /
   `vault_search` 的全量枚举耗时。三项都未测，实现期须先探针。

## 节点 2 · 归档前（2026-12-24）

本批有序链第 3 环，前为小时级调度，后为脚本执行者。**仅本批的验收例外**：Alex 原话「B」，即接受三项跨库独立原生观测、自动回归和隔离验证，不再重复未变的系统点击路径；未跑的非关键组合如实登记豁免。该选择不替代任何授权，不改长期规则。脚本执行者仍须另验离线写入、本机回环出站两个真实批准闭环。

1. 节点 1：见上方 2026-12-22 的原话。目标库名排版后来已确认。四项探针与写安全收尾见 design 和 tasks。
2. 独立评审：`xproof-review` 复核至 `6db15dc3`，建议 merge；`xassert-check` 另核文件判据。证据索引及本次增量复核见主仓 `.local/missions/cron-rejoin-dec24/close-review.md`。
3. 清单 32 项均有处置；4.4、5.4、6.1 接受直接观测；6.2、6.3 仅部分真机复跑或反向实测，剩余部分按 B 豁免，不追认通过。
4. 测量和真机分列如下。常驻内存沿用 2026-12-23 Alex 原话「1」的既有红灯处理，不上调阈值。该例外和 B 分开记录。
5. 归档前 `node scripts/openspec-archive-check.mjs`、`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 和 `bash scripts/docs-check.sh` 读数见主仓 `.local/missions/cron-rejoin-dec24/before-archive.log`，归档队列唯一。

| 状态 | 结果与证据（路径相对主仓） |
|---|---|
| implemented | 是，主线 `6db15dc3`；后端定向复跑 8 项、文件断言与前端单测 219 + 21 项，见 `.local/missions/cron-rejoin-dec24/` 下 `cross-back-integrator.log` 和 `cross-front-integrator.log`。 |
| released | 否，本批不打包发布。 |
| machine PASS | 非全绿。`cross-final-visual.log`：`GATE RESULT: 20/20 PASS（SKIP 0，沿用 1）`，退出码 0。`cross-all-local-target.log`：`GATE RESULT: 26/27 PASS（SKIP 0，沿用 0）`，退出码 1。冷启动中位数 133.21 ms；唯一超阈项常驻内存 258.67 MB（门禁 250 MB）。此前主线推送的 Rust 和性能检查各两次未获 macOS 运行机、零步骤，见同目录 `remote-checks.json`，不视为通过。 |
| native PASS | 不声明套件 PASS。隔离验收副本使用合成库与模拟模型，分开核验静默运行、完成通知和未登记库。两次运行均仅在目标库留存会话，前台未保存文字、磁盘、标签、选区与焦点前后一致，未登记库未运行。见 `.local/acceptance/cron-20261224-1940/验收报告.md` 及三个场景目录的 `direct-checks.json`。未执行的系统点击、需人审批和前台切换不算通过。 |
| archived | 归档前：否。归档后以文末实际审计为准。 |

## 节点 2 · 归档后（2026-12-24）

- archived：是，归档提交 `eab7d8c4`。包装器：`Totals: + 2, ~ 8, - 1, → 1`；`Specs updated successfully.`。完整输出与审计分别见主仓 `.local/missions/cron-rejoin-dec24/cross-archive-run.log`、`after-archive-audit.log`。
- 归档后修链 4 处，校验 787 条链接全部可达；内置 skill 无变化。
  - `6：../../../docs/adr/0015-cron-task-delegation.md → ../../../../docs/adr/0015-cron-task-delegation.md`（本提案行号）。
  - `8：../archive/2026-12-23-add-cron-task-visibility-dec20/proposal.md → ../../archive/2026-12-23-add-cron-task-visibility-dec20/proposal.md`（本提案行号）。
  - `33：../../../docs/adr/0015-cron-task-delegation.md → ../../../../docs/adr/0015-cron-task-delegation.md`（本提案行号）。
  - `67：../../../docs/adr/0011-harness-sandbox-and-auto-review.md → ../../../../docs/adr/0011-harness-sandbox-and-auto-review.md`（本提案行号）。
- `--archived`：PASS，9 条 MODIFIED，对比 222 段，人工恢复 0 段、声明认领 0 段。已移除本项队列记录；后续脚本增量完整保留跨库显示名条款与场景。
