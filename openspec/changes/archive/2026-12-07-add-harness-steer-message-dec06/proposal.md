# Proposal: harness 运行中消息注入（steer message）

- Change ID: add-harness-steer-message-dec06
- 日期: 2026-12-06
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-06，Alex 在 `/align` 对齐中逐项选定）**
>
> - 投递语义：**下一拍注入**，不打断在途步骤。备选「立即打断」「排队到本轮结束」不选。
> - 允许发送的在途状态：**tool call 执行中 / thinking 生成中 / 等待批准 / 后台 subagent 在跑 / stopping**，五种全选。
> - 发送入口：**Enter / 发送键发 steer，停止另起一颗钮**。
> - 内容能力：**与普通消息同能力**（附件、skill refs、引用摘录）。
> - 竞态：消息到达时本轮已结束 → **自动转为新一轮**。
>
> **追加裁决（2026-12-06，Alex 在主流 harness 调研后回话）**
>
> - 裁决点 6（最后一轮）：**B —— 最后一轮打断**。模型正在写最终回答时发 steer，中止流式输出、
>   保留已产出内容、消息立刻送回模型并在同一轮继续；tool call 执行中仍不打断。
> - 档位：**只做 steer 一档**，不做 queue 键位。
> - 折入提案：收件箱里的消息可撤回、待注入消息有明确可见态、自动压缩进行中不注入、两条负向断言。
> - 裁决点 1 / 3 / 4 未显式回话，按推荐默认写进规格。
>
> **节点 1 批准（2026-12-06，Alex 原话）**：「对于 proposal 我没有异议」。
> 裁决点 1 / 3 / 4 的推荐默认随之生效；实现按 `tasks.md` 开工。

## Why

用户在长回合里无法纠偏。回合一旦在跑（工具循环、thinking、等待批准），面板没有任何发送入口：
话只能写进 composer 等回合结束，方向错了只能等，或者停掉重来。

现状三处证据：

- 前端把发送闸在相位上：`send()` 在非 `idle` 相位直接返回（`src/harness-panel.ts:11284`），
  Enter 与发送钮点击都走它（`:11446`、`:11395`）；运行中发送钮翻成停止钮（`applySendPhase`，`:6826`）。
- 后端 busy 协议独立再拒一次：运行中 `harness_send` 回 `harness_busy`
  （`src-tauri/src/harness/events.rs:555`），前端据此回滚乐观气泡并上一条错误行（`src/harness-panel.ts:11371`）。
- 合同层面没有位置：living spec「发送与停止」把处理中态定义成「发送钮 SHALL 呈现为停止钮」
  （`openspec/specs/harness/spec.md:1137`）。运行中消息在规格里不存在，所以这不是补一个 case，而是要写一条新合同。

## What Changes

逐条对应 `specs/harness/spec.md` 的增量：

1. **ADDED「运行中消息注入（steer）」**：会话在途时发出的消息 SHALL 进入本轮收件箱，并在**下一个轮首**
   （下一轮 provider 往返开始之前）作为新的用户项注入同一轮。注入 MUST NOT 中止或回滚在途的 tool call
   与已产出内容。
   轮首是唯一合法的注入点：同一轮的 `function_call` 项必须成组排在输出项之前，交错即被 provider 以 400 拒绝
   （`src-tauri/src/harness/session.rs:1685`），而成组压栈只在轮末发生（`src-tauri/src/harness/turn.rs:1318`）。
   因此消息**不会**在当前这批 tool call 之间进入模型——它要等这批调用全部执行完、结果回填之后。
   最后一轮没有下一个轮首：本轮响应不带 tool call 时循环直接结束（`src-tauri/src/harness/turn.rs:1274`）。
   该档 SHALL 中止当前流式输出、保留已产出内容、把消息作为新的用户项送回模型并在同一轮继续
   （裁决点 6 取 B）。被打断的半截回答在 transcript 里的标注口径见 `design.md`。
2. **允许注入的在途状态**（同一条 requirement，逐条带场景）：tool call 执行中、thinking / 生成中、等待批准、
   后台 subagent 在跑、stopping。
   「后台 subagent 在跑」这一档不需要新行为：父会话的 busy 只由父轮次相位决定
   （`src-tauri/src/harness/session.rs:1268`），后台子运行跑在自己的线程里
   （`src-tauri/src/harness/subagents.rs:1870`），父轮次已结束时就按普通发送处理。
3. **MODIFIED「发送与停止」**：运行中 Enter 与发送键 SHALL 发 steer 消息；停止 SHALL 由独立钮承担。
   停止的既有语义不变（中断 = 不再继续、已产出内容保留并标注「已停止」、待决批准收回、JSONL 记中断事件）。
4. **内容能力与普通消息一致**：steer 消息走同一份投递投影（`parts_json` / `context_json` / `skills_json`），
   图片能力闸等既有拒绝照旧生效。
5. **竞态**：注入请求到达时本轮已结束，SHALL 自动按普通发送转为新一轮，MUST NOT 让用户重发。
6. **留存与呈现**：注入的用户项 SHALL 如实进 transcript 与 JSONL，并带机器字段标明「运行中注入」。
   来源 MUST NOT 由正文文本推断。
7. **待注入可见态与撤回**：被轮首消费之前，消息 SHALL 以「待注入」态可见（区别于已被模型读到的用户气泡），
   并 SHALL 可撤回——撤回只从收件箱移除，不进 `input`、不触碰撤回守卫。

## Non-goals

- **不做全档打断**：steer 不中止在途 tool call，不改停止语义（最后一轮是否打断见裁决点 6）。
- **不做「一律排队到本轮结束」的假 steer**：那等于只解除发送限制，消息进不了本轮。
  唯一例外是 stopping 一档（见裁决点 1）：那里本轮本来就要收口。
- **不改 cron / 子运行 / 自动唤醒路径**：steer 只存在于交互会话。
- **不引入第二套运行循环或第二套投递载荷**：`运行公共层` 的单循环、单契约约束照旧
  （`openspec/specs/harness/spec.md:2717`）。
- **不改撤回「在途先停止」的既有拒绝**（`openspec/specs/harness/spec.md:5610`），除非下面裁决点 3 另裁。
- **不做轮内注入**：不在同一批 tool call 之间插入用户项（会破坏 provider 项序合同，见 What Changes 第 1 条）。
- **不做「撤销停止」**：不在 stopping 期间清除中断标志（理由见裁决点 1）。
- **不做 queue 档位**：运行中发的消息一律 steer；想等本轮说完，不发送即可。
- **自动压缩进行中不注入**：压缩期间到达的 steer 留在收件箱，等本轮收口后按竞态口径转新一轮
  （对照 Codex 在 `/review` 与手动 `/compact` 的 turn 拒绝 steer）。

## 需要裁决的最小事项（附推荐默认值）

裁决点 6 已裁决（见下）。裁决点 1 / 3 / 4 未显式裁决，按推荐默认写进规格；节点 1 评审时可否决。

1. **stopping 期间发 steer**：推荐 **不撤销停止，消息进收件箱，轮次收口后自动转新一轮**。
   理由（读代码确认）：`request_abort` 置位中断标志的同时已经把待决批准项发 `Withdrawn` 收回
   （`src-tauri/src/harness/session.rs:1554`），清标志无法把已收回的批准项还回去；「撤销停止」会恢复一个
   批准决策已被销毁的轮次。备选：撤销停止并注入（需要另定「已被收回的批准项」如何处置）。
2. **等待批准期间发 steer**：推荐 **进收件箱，批准卡保持待决**，消息在批准决策之后的下一个轮首进入模型。
   后端读数支持这条：待批期间会话仍 busy，但等待线程不持会话锁（`src-tauri/src/harness/run.rs:648`），
   注入写入不会被挡。
   备选：把消息当作批准卡的补充说明一并回送（会改批准闸呈现，触及 `批准闸呈现与决策后收敛`）。
3. **撤回语义**：分两段。**未消费**（还在收件箱）的 steer 可撤回，只从收件箱移除，不进 `input`、
   不触碰撤回守卫。**已消费**（已进 `input`）的 steer 是同一轮里的第二个 user 项，而现行撤回要求
   「该轮之后混入任何其它 user 项时撤回 MUST 被拒绝」（`openspec/specs/harness/spec.md:5618`）：
   推荐 **撤回目标仍是本轮那条交互用户消息，steer 项随该轮一并移除**；后台通知项仍触发拒绝。
   备选：含已消费 steer 的轮次拒绝撤回并说明原因。
4. **循环上限与用量**（Alex 2026-12-06 采纳 A）：轮首注入不占轮次；最后一轮抢占后的续跑轮照常计入轮次并受
   `loop_max` 约束，触顶时收件箱转新一轮。理由：不让 steer 成为绕过循环上限的后门。注入项照常计入上下文用量。
5. **「后台 subagent 在跑」的落点**：**已由后端读数解决，无需裁决**——父轮次已结束、只有后台子运行在跑时
   会话不 busy，今天就能普通发送；steer 只在父轮次在途时生效。

6. **最后一轮（模型正在写最终回答）时发 steer**：**已裁决取 B**（2026-12-06）。本轮响应不带 tool call、
   循环直接结束（`src-tauri/src/harness/turn.rs:1274`），没有轮首可注入；该档 SHALL 中止当前流式输出、
   保留已产出内容、把消息送回模型并在同一轮继续。tool call 执行中 MUST NOT 打断。
   被打断的半截回答在 transcript 里的标注口径在 `design.md` 定稿。

停止钮的形态与位置不在裁决点里：位置、尺寸、状态样式在 `design.md` 的「视觉保真」定稿，
手感类项标注归 Alex 裁决。

## Impact

- 影响的 specs：`harness`（一个 ADDED + 「发送与停止」MODIFIED + 「撤回最近一条用户消息」MODIFIED）。
- 影响的代码/系统：
  - 后端：新命令（`harness_send` 的 busy 语义保持不变，在途注入走独立命令）、会话上的收件箱、轮首消费点
    （`src-tauri/src/harness/turn.rs:1051` 循环头，在 `build_request` 之前）、注入事件。
  - 前端：`src/harness-panel.ts`（发送闸、停止钮、注入消息渲染）、`src/ipc.ts`、`src/bindings/**`。
  - 注入事件 MUST NOT 进 `GATED_EVENT_TYPES`（`src/harness-panel.ts:9423`）：消息可能在轮次闸门关闭的窗口到达。
  - 落盘边界：注入项在被轮首消费之前只在收件箱里，不进 panel、不进 input、不进 JSONL；消费时按普通入队口径
    同时进 input 与 panel，并出现在那一条 `llm_request.messages` 里——与既有 user 消息的落盘时机一致
    （`src-tauri/src/harness/turn.rs:1016`）。
- 验收面：新增真机场景（工具循环中注入、thinking 中注入、等待批准中注入、stopping 中注入、
  最后一轮打断式注入、竞态转新一轮、注入后停止、收件箱撤回），并回扫既有发送 / 停止 / 撤回场景的期望
  （撤回语义有改动）。
- 两条负向断言（落 `tasks.md`）：注入项 MUST NOT 出现在 `function_call` 与其 `function_call_output` 之间；
  同一 steer 请求重复到达只入队一次（幂等）。
- 关联约束：`运行公共层` 的单循环与单契约、`进度呈现` 的尾行与相位矩阵、ADR 0002 分层。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `feat/harness-steer-message-dec06`，tip `e9219c5a`（未合并）：后端 `1edf7136`（§1.1–1.8）+ 前端 `ae908879`（§2.1–2.5）+ 判别键 `4780c038` + 评审返修 E `66b78fdb` / F `227498fa` / G `ea9ceead` / H `987fb85e` / I `95ee772e` / J `b2a68258`（真机首跑返修）/ K `9ceca14f` / L `e9219c5a`；已 merge `origin/master`（`d3fbc028`，4 个 openspec 文件的 add/add 冲突取分支版本） |
| released | 不适用 | 本批不打包 |
| machine PASS | 是 | `scripts/gate.sh quick` → `GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0（**tip `e9219c5a`**，编排方跑；独立评审在同 tip 复跑同读数）；`scripts/gate.sh visual` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（**tip `b2a68258`**；其后的 K `9ceca14f` / L `e9219c5a` 只改 `scripts/acceptance/scenarios/**` 与 `COVERAGE.md`，未碰 CSS 与面板代码，故该读数对最终 tip 有效）。日志：`.local/missions/steer-dec06/gate-quick-steer-final.log`、`gate-visual-final-j.log` |
| native PASS | 是 | 9 条真机场景（item 900–908，DSH 驱动）全部 PASS：首跑 `4 PASS / 5 FAIL / 0 INVALID`（`.local/acceptance/2026-12-07-steer/`）→ r2 `8 PASS / 1 FAIL / 0 INVALID`（`-steer-r2/`）→ 901 单跑 `PASS 13/13`（`-steer-r3-901/`）。首跑暴露的两处产品缺陷（收口转新一轮不开轮次闸门、live 吞 `tool_call.status="not_run"`）与两处 oracle 缺陷（908 键序假设、901 恒红断言）已在 J / K / L 批修掉并被 r2 / r3 的机器读数证实 |
| archived | 是 | 归档提交 `ad8366b6`；`node scripts/openspec-archive-check.mjs --archived add-harness-steer-message-dec06` → `openspec-archive-check: PASS（… 2 条 MODIFIED，对比 69 段；人工恢复 0 段，声明认领 0 段）`，退出码 0（2026-12-07）；详见本节「归档后记录」 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

本表只覆盖五态；workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，
归档后列归档提交 hash、包装器输出、修链读数与 `--archived` 读数。只填表不等于完成归档记录。

### 归档后记录（2026-12-07）

- 合并与推送：分支 tip `f6158f87` 合并进 master（合并提交 `d2e784f0`），已 push 到 `origin/master`。
- 独立评审：clean / merge 绑 `f6158f87`（评审轮次记录 `.local/reviews/add-harness-steer-message-dec06/review-verdicts.md`，git 外）。
- 合并前门禁（master `d2e784f0`）：`GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0；日志 `.local/missions/steer-dec06/gate-quick-master-steer.log`。
  分支上的读数：quick `13/13 PASS（SKIP 0）`（tip `f6158f87`，评审与编排方均跑过）、visual `15/15 PASS（SKIP 0）`（tip `b2a68258`；其后只改场景文件与 `COVERAGE.md` / `docs/backlog.md`，未碰 CSS 与面板代码）。
- 归档提交：`ad8366b6`；包装器输出 `Totals: + 1, ~ 2, - 0, → 0`（`harness`：1 条 ADDED「运行中消息注入（steer）」+ 2 条 MODIFIED「发送与停止」「撤回最近一条用户消息」）；
  `Change 'add-harness-steer-message-dec06' archived as '2026-12-07-add-harness-steer-message-dec06'.`；修链 0 处（扫过 4 篇 Markdown / 3 条相对链接）；`openspec-links: PASS（校验 733 条相对链接，全部可达）`。
- `--archived` 审计：`openspec-archive-check: PASS（… 2 条 MODIFIED，对比 69 段；人工恢复 0 段，声明认领 0 段）`，退出码 0，2026-12-07。
- 归档跟踪队列条目已按 backlog 卫生核销删除。
- **真机证据**（DSH 驱动，git 外）：首跑 `.local/acceptance/2026-12-07-steer/`（4 PASS / 5 FAIL）、r2 `-steer-r2/`（8 PASS / 1 FAIL）、
  901 单跑 `-steer-r3-901/`（PASS 13/13）、**908 单跑 `-steer-r4-908/`（PASS 22/22，L 批之后当前断言集的端到端读数）**。
