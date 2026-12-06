# Design: add-harness-steer-message-dec06

本文只写「怎么实现」与可直接对账的口径；「为什么改 / 改什么 / 不做什么」在 [proposal.md](proposal.md)。

## 1. 已裁决的范围

- 运行中发的消息一律 **steer**，不做 queue 档位。
- 注入点 = **下一个轮首**（下一轮 provider 往返之前）。同一批 tool call 之间 MUST NOT 插入。
- **最后一轮打断**（裁决点 6 取 B）：本轮响应不带 tool call 时，steer 中止流式输出、保留已产出内容、
  消息送回模型并在同一轮继续。tool call 执行中 MUST NOT 打断。
- stopping 期间不撤销停止（裁决点 1 默认）：消息进收件箱，本轮收口后转新一轮。
- 撤回分两段：未消费（收件箱）可撤回；已消费随本轮一并移除（裁决点 3 默认）。
- 轮首注入不加 `loop_max` 计数；最后一轮抢占后的续跑轮照常计数并受 `loop_max` 约束，触顶时收件箱转新一轮
  （裁决点 4，Alex 2026-12-06 采纳 A）。
- 自动压缩进行中不注入。

## 2. 后端

### 2.1 收件箱

`Session` 新增 `pending_steer: Vec<PendingSteer>`，每项带：`steer_id`（进程内单调）、`request_id`（幂等键）、
入队载荷（parts / context / skills，与普通发送同一份投递投影）、到达时刻、交互来源标记。
写入走既有 `Runtime::with_session` 短临界区（`src-tauri/src/harness.rs:549`）。busy 期间写会话已有先例：
`harness_approve` 在待批期间写会话与 JSONL（`src-tauri/src/harness.rs:2935`）。

收件箱 MUST NOT 写 `input`、MUST NOT 写 `panel`、MUST NOT 落 JSONL——消费之前它只是内存里的待办。

### 2.2 命令 `harness_steer`

新命令 `harness_steer(parts_json, context_json, skills_json, request_id)`。`harness_send` 的 busy 语义**保持不变**，
MUST NOT 让普通发送悄悄变成注入。

- 预检与 `harness_send` 共用同一份实现（`send_preflight`、图片能力闸、Skill 解析）：抽成共用函数，
  MUST NOT 出现第二套预检。
- 会话不 busy（`!is_busy()`）→ 走普通发送路径，回执 `disposition = started_new_turn`。
- 会话 busy → 写入收件箱，回执 `disposition = queued` 与 `steer_id`。
- 幂等：同一 `request_id` 已在收件箱或已消费 → 不重复入队，返回既有回执。
- stopping 期间照常入队（不碰 `abort_requested`）。

### 2.3 轮首消费

消费点在 `src-tauri/src/harness/turn.rs:1051` 的循环头、`build_request`（`:1071`）之前：
drain 收件箱，按到达顺序逐条按**既有入队口径**压入（`turn.rs:965`–`:1017` 的 `push_input` / `push_panel` /
交互来源标记 / Skill 痕迹行）。`build_request` 每轮整体克隆 `session.input()`（`turn.rs:1540`），
所以消费后的项自动进下一轮请求。

- 消费 MUST NOT 改 `withdraw_target`（撤回目标仍是本轮那条交互用户消息）。
- 消费 MUST NOT 增加 `rounds` 计数。
- drain 时若 `aborted()` 已置 → 不消费，留给 §2.5。
- 消费点 MUST NOT 出现在 `flush_call_items`（`turn.rs:1318`）之前——见 §7 的项序断言。

### 2.4 最后一轮打断式注入

现状流式只有一种中断：`ctx.aborted()`（用户停止）。新增**与 `abort_requested` 独立的第二个
抢占判据** `steer_requested`——实现上由**收件箱派生**（`Session::steer_requested()` = 收件箱非空），
MUST NOT 另存一份布尔：撤回一条之后标志与可见态会漂移（REVIEW.md「同一语义两处真源」条）。
它与 `aborted()` **共用同一处轮询点**（`TurnStreamSink` 的 `StreamSink::aborted`）：

- 检查点复用既有的 `aborted()` 轮询点（`TurnStreamSink`，`turn.rs:1510`；SSE 读循环 `llm.rs:1236`），
  在同一处加查 `steer_requested`，MUST NOT 新增第二套轮询或第二条收流路径。
- 抢占发生时：按既有收流路径收流、保留已产出 `output`；**不**发 `aborted` 终态、**不** `finish_turn`；
  把半截 assistant 产出按既有口径入 `input` / `panel` 并标注「被你的消息打断」；
  drain 收件箱按 §2.3 入队；`continue` 进下一轮（`rounds` 照常 +1，受 `loop_max` 与预算闸约束）。
- 抢占只挂在**流式接收路径**上：`execute_calls` 期间 MUST NOT 抢占，期间到达的 steer 等轮首。
- 优先级：`abort_requested` 已置时 steer 不再抢占（用户已要求停止），照 §2.5 处理。
- 触顶：抢占后若 `loop_max` 或预算闸不再放行 → 不发请求，收件箱按 §2.5 转新一轮，面板照既有触顶提示。
- **抢占时保留未执行的 tool call 并合成配对输出**（Alex 2026-12-06 裁决 (b)）：抢占中止流式输出时，
  该响应里**已完整解析但尚未执行**的 tool call **保留调用项**，并为每个合成一条**配对**的
  `function_call_output`（内容口径照 Codex 的「aborted before dispatch」：一句明确的
  「未执行：被你的消息打断」），成组压栈（全部调用项在前、全部输出项在后，沿用 `flush_call_items`
  的分组纪律），steer 用户项在其后。下一条 `llm_request` MUST NOT 出现悬空 `function_call`——
  丢弃方案当初的动机（避免悬空）改由**配对**来满足。
  调研依据：主流没有一家在抢占时静默丢弃已宣布的调用（Codex 保留 call 项并合成配对输出；
  Gemini CLI 整条回滚该 model turn，注释写明「leaving it unpaired corrupts every subsequent request」；
  Claude Code 把「unpaired tool_use block left in the transcript」当 bug 修过，UI 有 `Not run` 标记）。
  delta 保护的是「**执行中**的调用」（`execute_calls` 期间不抢占），与本条相容。
  真机判据见场景 `908-harness-steer-preempt-with-tool-calls`。

> **已知边界（参数不完整的调用）**：流被抢占时某个 tool call 的参数可能只流了一半。只有
> `arguments` 能解析成合法 JSON 的调用才记录调用项 + 配对输出；**参数不完整的调用不进 `input`**
> （避免 provider 拒非法 JSON），也不产生面板行。判据见 Rust 单测
> `preempted_call_with_incomplete_arguments_is_not_recorded`。
>
> **过滤判据是「能否解析成合法 JSON」，因此空串与「完整但非法 JSON」（模型自己写坏的参数）
> 走同一分支**——同样不进 `input`、不产生面板行。**正常路径对同一形态是容忍的**
> （`turn.rs` 的 `parsed.unwrap_or_default()` ⇒ 仍执行并回送输出），两条路径因此不对称：
> 抢占路径保守丢弃，正常路径宽容执行。这是刻意的取舍：抢占路径**不执行**这些调用，没有
> 「执行并回送输出」这个选项；而把非法 JSON 的 `arguments` 压进 `input` 会让下一条请求被
> provider 以 400 拒掉（与 `turn.rs` 的代码注释同一判据）。登记在此以免下一位读者以为只有
> 「半截参数」会被丢。

### 2.5 收口时收件箱非空 → 转新一轮

> **已知边界**：`run_turn_inner`（线程体）目前**没有直接单测**——所有集成测试都驱动
> `run_turn_for*`（循环本体）。收口块因此靠等价覆盖：判空 + 取票抽成
> [`acquire_steer_handover`]（`harness.rs`），由单测直接驱动并断言「空收件箱不碰
> `failed` / `turn_seq`、非空收件箱照常起轮」。起线程本身（需 `AppHandle`）仍无单测。


turn 收口（`done` / `aborted` / `error`）时若收件箱非空，SHALL 以收件箱内容起一次**普通交互轮**：
复用 `harness_send` 的 `acquire_turn` + `start_turn` 路径，MUST NOT 新增触发源、MUST NOT 在循环内按来源分叉
（`运行公共层` 的单循环约束，`openspec/specs/harness/spec.md:2717`）。

多条待注入消息按到达顺序入队为同一轮里连续的 user 项，MUST NOT 合并成一条（合并会丢卡片与附件结构；
连续 user 项已有先例：后台通知）。

### 2.6 事件与快照

- 新事件 `steer_queued`（入队可见面）与 `steer_consumed`（消费可见面），正文都不在事件里——
  正文真源是会话项 / 收件箱项，事件只带 `steer_id` / `request_id` / 到达时刻。
- 两个事件 MUST NOT 进 `GATED_EVENT_TYPES`（`src/harness-panel.ts:9423`）：消息可能在轮次闸门关闭的窗口到达。
- 快照 `harness_state` 新增 `pending_steer` 数组（每项带渲染所需的文本 / 卡片 / 附件字段与到达时刻），
  供中途接管与 webview 重载重放待注入气泡。MUST NOT 把它并进 `messages`。
- 事件走既有 `ScopedSink`（vault + `session_token` 信封）。

### 2.7 落盘边界

注入项在被消费之前不落盘；消费后与既有 user 消息同口径——逐字节出现在那一条 `llm_request.messages` 里
（`turn.rs:1016`）。这是既有边界，不是本 change 新引入的风险。

## 3. 撤回的两段语义

- **未消费**：新命令 `harness_steer_cancel(steer_id)`，只从收件箱移除，不碰 `input` / `panel` / 任何文件；
  原文回填 composer，合并口径沿用 `mergeRejectedComposerContent`（原文在前、当前输入在后）。
- **已消费**：撤回目标仍是本轮那条交互用户消息；steer 项随该轮一并移除。
  守卫从「目标之后存在任何 user 项即拒绝」放宽为「目标之后存在**非交互来源**的 user 项（后台通知）即拒绝」
  （`src-tauri/src/harness.rs:1144`）。通知项照旧拒绝，MUST NOT 被放宽波及。
- 在途（含待批）MUST 继续拒绝撤回（`harness_busy`），本 change 不改这条。

## 4. 前端

### 4.1 发送闸与命令选择

`send()` 不再按相位早退（`src/harness-panel.ts:11284`），改为按相位选命令：
`idle` → `harnessSend`；`running` / `stopping` → `harnessSteer`。Enter 与发送钮点击仍走 `send()`（`:11446`、`:11395`）。
回执 `started_new_turn` 按现有普通发送路径处理；`queued` 走 §4.3 的待注入态。
预检类同步拒绝（图片能力闸、缺 provider 等）沿用既有 `rollbackRejectedSend` 回滚。

### 4.2 停止钮

停止从发送钮里拆出来：发送钮恒为「发送 / steer」，新增独立停止钮，点击走既有停止路径
（`dispatchActivity({type:"stop_clicked"})` + `stopHandler`，`src/harness-panel.ts:7053`）。
连点幂等与 `stopping` 禁用沿用既有状态机。

### 4.3 待注入态

steer 发出后乐观上屏一条用户气泡（沿用 `appendUserMessage`），带「待注入」meta 行与撤回钮；
收到 `steer_consumed` 后去掉 meta 行与撤回钮，转为普通用户气泡。
webview 重载或中途接管时从快照 `pending_steer` 重放。

## 5. 视觉保真

无原型；口径按现行 harness 面板的既有取值逐项写死，实现与评审按这些值对账。

**控制行布局**：`.lumir-hp-ctl` 的 flex / `gap: var(--sp-2)` / `padding: var(--sp-1) var(--sp-2) var(--sp-2)` 不变。
子项顺序为 `modelWrap → permWrap → ctxWrap → ctlSpacer → 停止钮 → 发送钮`。停止钮在发送钮左侧，
与发送钮之间沿用行内 `gap`，MUST NOT 另设间距。

**发送钮**（`.lumir-hp-send`）：26×26、`border-radius: var(--r6)`、实心 fill 三主题取值不变
（light `#38372f` / dark `#c7c6bd` / eink `#000`，hover 各上调一档）。glyph 恒为 13×13 的 ↑ 箭头
（`M7 11.5v-9M3.5 6 7 2.5 10.5 6`），MUST NOT 再切 ■ 态。运行中 MUST NOT 加 `is-busy` 脉冲——
它仍可点，脉冲会读成「忙 / 不可点」。

**停止钮**（新增 `.lumir-hp-stop`）：26×26、`border-radius: var(--r6)`、**描边非实心**
（`border: 1px solid var(--border)`、`background: transparent`），与实心发送钮分主次；
glyph 沿用现行 10×10 的 ■（`rect` 8×8、`rx 1.5`），颜色取次级文本色；hover 底 `var(--hover)`。
仅在相位非 `idle` 时可见（`idle` 时 `hidden`，零像素占位）；`stopping` 时 `:disabled`。
运行中的脉冲环移到停止钮：`box-shadow 0 → 3px`、`--pulse-cycle` 1.6s、环色沿用 `--lumir-hp-send-tint`
三主题取值（eink 为 transparent）；`prefers-reduced-motion` 下不脉冲，状态由 glyph 承担。

**待注入气泡**：与普通用户气泡同骨架，文字色降到次级（text-3 档），MUST NOT 加边框或底色
（避免与错误态混淆）；气泡下方一条 meta 行，文案「待注入 · 下一轮开始前送达」；
撤回入口沿用既有撤回钮形态（小型图标钮，悬停或键盘聚焦才显形），读屏名「撤回这条待注入的消息」。

**被 steer 打断的半截回答**：保留已产出正文，尾部 meta 行标「被你的消息打断」。
复用既有「已停止」标注的同一处 meta 行与样式位，只换文案——「已停止」是用户主动停止的语义，
MUST NOT 用在 steer 打断上。

手感类项（脉冲节奏、meta 行出现时机）标注**归 Alex 手感裁决，不进机器判据**。

## 6. 不照搬清单

- **Gemini CLI 把 hint `unshift` 到续跑请求最前面**（排在 tool 结果之前）：我们不能这样做。
  兼容层把 `function_call` 并进**相邻的** assistant 消息，中间插 user 项会落进同一类 400
  （`src-tauri/src/harness/turn.rs:1950`，M360 真 API 实测）。我们只能在 `flush_call_items` 之后追加。
- **Claude Code / Cursor / OpenCode 的 queue 档位**：本 change 只做 steer 一档。
- **Cursor 的队列拖拽排序**：收件箱按到达顺序消费，不提供重排。

## 7. 风险与负向断言

1. **项序合同**：注入项 MUST NOT 出现在 `function_call` 与其 `function_call_output` 之间。
   断言落点：消费点只在 `flush_call_items` 之后（`turn.rs:1318`）。对照现场：Claude Code 曾发出
   一条缺 tool result 的排队消息。
2. **幂等**：同一 `request_id` 重复到达只入队一次。对照现场：Cursor 的 steer 失败重试可能重复投递。
3. **abort 与 steer 的优先级**：`abort_requested` 已置时 steer 不抢占、不撤销停止。
4. **`loop_max` 与预算闸**：抢占后若不再放行，收件箱转新一轮并照既有触顶提示。
5. **自动压缩**：`compact_now` 期间不注入，压缩后本轮收口，收件箱转新一轮。
6. **快照对账**：前端相位只认 `in_flight`；`Finishing` 窗口里 busy 与界面相反，注入跨终态时按 §2.5 收口。
7. **锁**：`with_session` 是短临界区；`harness_steer` 与 `harness_send` 同为同步命令，
   MUST NOT 在命令里长持会话锁。

## 8. 验收场景（新增）

1. 工具循环中注入：steer 在下一轮首进入模型，模型据此改道。
2. thinking / 生成中注入：同上。
3. 等待批准中注入：批准卡保持待决，决策后的下一轮首消费。
4. stopping 中注入：不撤销停止，收口后转新一轮。
5. 最后一轮打断式注入：流式中止、已产出保留并标「被你的消息打断」、同轮继续。
6. 竞态：消息到达时本轮已结束 → 自动转新一轮。
7. 注入后停止：停止语义不变，steer 项按 §2.5 收口。
8. 收件箱撤回：原文回填 composer，不进 `input`、不产生文件变化。
9. 负向：注入项不出现在 `function_call` 与其输出之间；重复 `request_id` 只入队一次。

回扫既有场景：发送 / 停止 / 撤回三类（撤回守卫语义有改动）。
