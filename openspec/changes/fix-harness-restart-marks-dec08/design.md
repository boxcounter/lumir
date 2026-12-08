# Design: 中断标注跨全应用重启的恢复投影

## 1. 问题边界

恢复路径（`harness.rs::resume_session`）从留存文件重建面板：灌回的 wire 条目来自源文件**最后
一条会话 `llm_request` 的 messages**，再折叠锚点请求之后那条 `llm_response`（若有）。修前
`restored_panel_messages` 产出 assistant 行时 `status` 恒为 `None`，因此 live 面两种中断标注
（`stopped` / `steer_interrupted`）在重启后消失。

本 change 只改恢复投影，不改 live、不改留存格式、不改记录时机。

## 2. 为什么现有 sidecar 已经够用（不需要新持久化格式）

`turn_aborted` 由 `turn::abort_turn` 写、`turn_steer_interrupted` 由 `turn::steer_interrupt_turn`
写，二者都在**本轮响应已经 `record_llm_response` 落盘之后**立刻写（`turn.rs` 的响应落盘点在
停止 / 抢占检查点之前）。因此 sidecar 在文件顺序里可以唯一定位到「它描述的那条响应」——
取它之前最近的一条 `llm_response` 记录即可。文件名 / 位置天然就是行身份，不需要给记录补
request id 或 call id。

旧留存没有这两类 sidecar ⇒ 不产出标注（与「旧快照空正文轮不渲染」同口径），不需要迁移。

## 3. 行定位：从「产出该响应的 wire 项」出发

`resume_session` 本来就要给灌回项逐项归属时间戳（M460 的 `restored_messages_ts`）。本 change
把这一次遍历扩展为 `restored_item_origins`：逐项同时给出

- `ts`：留存信封时间（既有行为，逐字节不变）；
- `response`：产出该项的那条 `llm_response` 在 `records` 里的下标。

归属规则与 M460 完全一致（messages 数组按轮累积、前缀逐位比对沿用上次归属、压缩调用按
system 排除）；唯一新增的是对「新出现的非 user 项」同时记下最近的前序响应下标。折叠进来的
末尾响应项直接记 `request_index + 1`（折叠前提就是紧贴一条 `llm_response`）。

于是「sidecar → 响应记录 → 恢复项」的三段映射全部由**已有数据**推出。

## 4. 落位与可见性规则（逐字对齐 live）

| sidecar | 目标行 | 可见性 |
|---|---|---|
| `turn_steer_interrupted` | 产出该响应的 assistant 项 | 该响应 `text` 经 `turn::has_visible_text`（`trim` 后非空）为真；否则不标 |
| `turn_aborted`，响应有非空 `text` | 产出该响应的 assistant 项 | 非空即标（**不 trim**，与 live `abort_turn` 的 `!assistant_text.is_empty()` 同口径） |
| `turn_aborted`，响应 `text` 为空 | 被中断轮**最后一条** assistant 项 | 无候选则不标（live `mark_last_assistant_stopped` 的 `base` 语义） |

「被中断轮」的边界由一个纯函数 `turn_start_request_index` 推出：轮次在新一轮首条用户消息处
开始，而「下一个请求是否同一轮」只能由上一响应的收口形态判定——

- 响应带 error / 之后记了 `turn_aborted` / `loop_max_reached` ⇒ 轮次已收口；
- 响应带 tool call ⇒ 循环本来就会继续同一轮；
- 响应不带 tool call 却还有下一个请求 ⇒ 只有 `turn_steer_interrupted` 能解释成「抢占后
  continue」，否则就是新一轮。

这条规则让「中断落在工具执行段」的回落标注**不会**回到上一轮的 assistant 行（REVIEW.md
「多响应轮必须落对行」的直接判据；用例 `stopped_mark_falls_back_to_last_assistant_of_the_aborted_turn_only`
用前一基础轮 + 同轮前一段正文构造，前置轮的行必须保持 `None`）。

## 5. 单一真源

- 可见正文判据只有 `turn.rs::has_visible_text` 一处：live 落面板行、`steer_consumed.has_text`、
  本 change 的恢复投影三处共用（本 change 只把它提升为 `pub(crate)` 并更新注释）。
- 面板 `status` 取值沿用 `stopped` / `PANEL_STATUS_STEER_INTERRUPTED` 既有字符串，不新增枚举。
- 侧车 kind 只在这一处映射成 status（`restored_panel_marks`），前端 `appendSnapshotMessage`
  继续按 `record.status` 渲染，两侧不各判一次。

## 6. 已知边界（如实登记）

- **恢复派生文件不复制 sidecar**：`session_open` 只带谱系与读数种子；sidecar 是「本文件里的
  决策记录」，复制到新文件会失去「前序 llm_response」这一行身份。因此对恢复派生文件再次
  重启 / 恢复时，标注不出现——与本 proposal 的「旧留存无 sidecar 不标」同口径；跨链持久化
  需要新格式，另立项（已写进 Non-goals）。
- **压缩轮之后的停止**：sidecar 最近的前序响应可能是压缩调用的内部响应（system 不同、不进
  恢复面板）。此时「有非空正文」分支找不到对应行，自动回落到轮次边界内的最后一条 assistant
  行——与 live 的 `abort_turn(default output)` 口径一致。
- **只有空白字符的停止轮**：live 会落一条空白正文 assistant 行并带「已停止」；恢复重建同样
  带该 status，但前端 `restoredAssistantText` 对空白串返回 `null`、不渲染该行（既有边界，
  本 change 不改）。
- **`turn_aborted` 的 reason code**（程序性中止）仍只用于留存 / 诊断，不参与标注文案。

## 7. 测试与证据

- **Rust 单测**（`harness/lazy_restore_tests.rs`，真实 JSONL 夹具 + `harness_resume_session`）：
  1. 停止轮 → 该 assistant 行 `stopped`；
  2. steer 有可见正文 → 被抢占行 `steer_interrupted`、续跑行与基础行不误标（多响应落位）；
  3. steer 只有空白字符 → 不挂标注（空白行仍在，避免空过）；
  4. steer 只有思考 → 无 assistant 行可标、不得伪造（行数 = 基础轮 + 续跑轮）；
  5. 多响应轮 + 被停止响应有正文 → 只标被停止响应自己的行；
  6. 多响应轮 + 被停止响应无正文 → 标本轮前一段正文，基础轮不被误标（轮次边界）；
  7. 被停止轮**从未产出 assistant 正文** → 不标、也不回头误标上一轮（轮次边界的负向判据）；
  8. 旧留存无 sidecar → 无标注、恢复不报错。
- **反向必红**（逐条实测，读数落 `.local/missions/fix-harness-restart-marks-dec08/`）：
  - 去掉「sidecar → 响应」的投影（直接返回空 marks）⇒ 用例 1/2/5/6 必红；
  - 把 steer 的可见性判据从 `has_visible_text` 改成恒真 ⇒ 用例 3 必红；
  - 把「产出该响应的行」换成「整轮最后一条 assistant 行」⇒ 用例 2（多响应）必红；
  - 把轮次边界检查去掉 ⇒ 用例 6 的前置轮行被误标、必红。
- **验收场景 910**：同一会话先制造 steer 抢占（`turn_steer_interrupted`）再制造停止
  （`turn_aborted`），重启 app 后从会话浮层恢复，断言两条标注都在、且按序落各自的半截回答；
  本批**未跑真机**，native PASS 待真机批（tasks 5.1）。

## 8. 回滚

回滚 = 还原 `harness.rs` / `turn.rs` 的改动；留存格式与既有文件零变化，不需要任何数据迁移。
