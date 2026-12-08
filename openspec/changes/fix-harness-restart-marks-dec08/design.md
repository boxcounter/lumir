# Design: 中断标注跨全应用重启的恢复投影

## 1. 问题边界

恢复路径（`harness.rs::resume_session`）从留存文件重建面板：灌回的 wire 条目来自源文件**最后
一条会话 `llm_request` 的 messages**，再折叠锚点请求之后那条 `llm_response`（若有）。修前
`restored_panel_messages` 产出 assistant 行时 `status` 恒为 `None`，因此 live 面两种中断标注
（`stopped` / `steer_interrupted`）在重启后消失。

本 change 改恢复投影，另改**一处 live 收口规则**（停止不覆写已被 steer 转向的行，评审 r1
P2-1 / Alex 裁决乙），并新增一条 `panel_marks_seed` 记录承载恢复派生文件的继承标注
（§6）。既有 `llm_request` / `llm_response` 的记录格式与记录时机不变。

## 2. 为什么本文件内的 sidecar 已经够用（跨链另加种子，见 §6）

`turn_aborted` 由 `turn::abort_turn` 写、`turn_steer_interrupted` 由 `turn::steer_interrupt_turn`
写，二者都在**本轮响应已经 `record_llm_response` 落盘之后**立刻写（`turn.rs` 的响应落盘点在
停止 / 抢占检查点之前）。因此 sidecar 在文件顺序里可以唯一定位到「它描述的那条响应」——
取它之前最近的一条 `llm_response` 记录即可。文件名 / 位置天然就是行身份，不需要给记录补
request id 或 call id。

旧留存没有这两类 sidecar ⇒ 不产出标注（与「旧快照空正文轮不渲染」同口径），不需要迁移。
跨文件（恢复派生文件）无法复用这个「最近前序响应」键——派生文件不复制旧响应记录，故另加一条
位置键控的种子记录（§6），sidecar 本身不补行身份。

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
| `turn_aborted`，响应有**可见** `text` | 产出该响应的 assistant 项 | `has_visible_text` 为真（与 live `abort_turn` 落停止行同一判据）；只有空白字符视为没有可见正文被切断 |
| `turn_aborted`，响应**没有可见** `text`（空或只有空白字符） | 被中断轮**最后一条可见、且未被 steer 标注**的 assistant 项 | 按「该响应无正文」回落；无候选则不标；若最后一条可见行已被 steer 转向，**不回退**到更早的行（与 live 同规则） |

「被中断轮」的边界由一个纯函数 `turn_start_request_index` 推出：轮次在新一轮首条用户消息处
开始，而「下一个请求是否同一轮」只能由上一响应的收口形态判定——

- 响应带 error / 之后记了 `turn_aborted` / `loop_max_reached` ⇒ 轮次已收口；
- 响应带 tool call ⇒ 循环本来就会继续同一轮；
- 响应不带 tool call 却还有下一个请求 ⇒ 只有 `turn_steer_interrupted` 能解释成「抢占后
  continue」，否则就是新一轮。

这条规则让「中断落在工具执行段」的回落标注**不会**回到上一轮的 assistant 行（REVIEW.md
「多响应轮必须落对行」的直接判据；用例 `stopped_mark_falls_back_to_last_assistant_of_the_aborted_turn_only`
用前一基础轮 + 同轮前一段正文构造，前置轮的行必须保持 `None`）。

**与 live 的两处对齐（评审 r1 P2-1 / Alex 裁决乙）**：

1. **停止不覆写 steer 标注**：live 的 `Session::mark_last_assistant_stopped` 找到本轮最后一条
   assistant 行后，若它已是 `steer_interrupted`，直接返回 false、不写 `stopped`（停止段没有
   可见正文时没有切断任何可见正文；steer requirement 明令被抢占的半截回答 MUST NOT 标注
   「已停止」）。恢复面同规则：被抢占行保持转向标注，且**不回退**到更早的可见行。
2. **停止只认可见行（live + 恢复，评审 r2 P2-3）**：live 面板里除了 steer 抢占，普通工具轮
   也会落只有空白字符的 assistant 行（正文非空即落行，不 trim），它在前端不渲染。三处因此
   统一到 `has_visible_text`：`abort_turn` 只为可见正文落停止行；`mark_last_assistant_stopped`
   只取本轮最后一条可见行；恢复的「响应自己那行」分支同样只在响应正文可见时标自己的行、
   否则走回落。本轮没有任何可见行时**不落停止标注**（恰好零条）；已被 steer 转向的最后一条
   可见行仍按「不覆写、不回退」处理。

## 5. 单一真源

- 可见正文判据只有 `turn.rs::has_visible_text` 一处：live 落面板行、`steer_consumed.has_text`、
  本 change 的恢复投影三处共用（本 change 只把它提升为 `pub(crate)` 并更新注释）。
- 面板 `status` 取值沿用 `stopped` / `PANEL_STATUS_STEER_INTERRUPTED` 既有字符串，不新增枚举。
- 侧车 kind 只在这一处映射成 status（`restored_panel_marks`），前端 `appendSnapshotMessage`
  继续按 `record.status` 渲染，两侧不各判一次。

## 6. 跨链持久化：恢复派生文件的标注种子（Alex 2026-12-08 方案 A）

**要求**：标注必须跨任意次数的重启 / 恢复跳数存活（Alex 原话「采纳你的推荐方案 A。」）。

**为什么不用旧文件的 `llm_response` 下标做键**：恢复派生文件（`opened_from=restore`）**不复制**
旧文件的 `llm_response` 记录——它的历史是首条真实请求 messages 里的前缀。旧文件的下标在派生
文件里没有对应记录，直接搬过来无法定位任何行。

**键 = 恢复项位置**：派生文件发布时（`jsonl::JsonlWriter::create_restore` 的 initial_records）
写一条 `{"kind":"panel_marks_seed","marks":[{"position":N,"status":"..."}]}`。位置 N 是恢复项
在这次恢复重建面（`restored` 数组）里的下标；派生文件首条真实请求的 messages 与这份
`restored` 逐位相同（通知项追加在末尾、不移动已有下标），因此下一跳恢复读到的 `restored`
前缀位置不变——2 跳、3 跳乃至任意跳都可逐位接力。

**读取与合并**：
- 恢复时先用 `jsonl::panel_marks_seed(records)` 读出种子里继承历史的标注；
- 再叠加本文件 `turn_aborted` / `turn_steer_interrupted` sidecar 的投影（本文件发生的轮次）；
- 同一位置两边都有时以 sidecar 为准，结果按位置升序；
- 落地前 fail closed 校验：位置在 `restored` 范围内、该项是 assistant 行、status 属于
  {`stopped`, `steer_interrupted`}——链上格式漂移宁可丢标注，不误标；
- 新派生文件重写种子 = 本次合并结果，逐跳形成并集（幂等、可重复）。

**撤回派生文件**：撤回保留 `input[..i]` 原样前缀（`withdraw_seed` 是同一段），位置因此沿用。
写侧 `withdraw_seed_marks` 把撤回点之前的面板 status 反查回前缀位置：用同一个重建函数产出
前缀面板并返回「面板行 → 输入项」映射，与 live 面板**逐行同 role** 才接回；行数 / 角色对不上
（live 侧 error / compact / notice 行等恢复面不重建的行）时 fail closed，不携带标注。

**压缩**：压缩把历史并入摘要后，被压缩历史不在重建面上，其标注可丢弃（Alex 方案 A 的既有
边界）。

## 7. 已知边界（如实登记）

- **压缩后历史的标注不保留**：压缩轮换文件后，被压缩进摘要的轮次没有行可挂，标注随压缩
  丢弃（已裁决边界）。压缩才发生的那条停止仍按本文件 sidecar 投影。
- **撤回种子依赖面板与前缀重建面逐行对齐**：对不齐时 fail closed（不携带标注）——宁可丢，
  MUST NOT 按错位下标误标。
- **种子键是位置不是内容**：若将来恢复重建的项序发生格式变更（新消息形态 / 项序调整），
  旧种子可能对不上；落地前的位置 + role 校验保证「对不上就不标」，不会误标到别的行。
- **压缩轮之后的停止**：sidecar 最近的前序响应可能是压缩调用的内部响应（system 不同、不进
  恢复面板）。此时「有非空正文」分支找不到对应行，自动回落到轮次边界内的最后一条 assistant
  行——与 live 的 `abort_turn(default output)` 口径一致。
- **只有空白字符的停止**：按「该响应无正文」处理——回落到被中断轮最后一条可见 assistant
  行；本轮没有可见行、或最后一条可见行已被 steer 转向时才不落停止标注（评审 r2 P2-3 的
  既有裁决：只有空白字符的行不承接停止标注）。live 与恢复一致；普通工具轮仍可能留下空白
  assistant 行（body 为空），它既不渲染也不承接标注——这是既有渲染边界，不是标注分叉。
- **`turn_aborted` 的 reason code**（程序性中止）仍只用于留存 / 诊断，不参与标注文案。

## 8. 测试与证据

- **Rust 单测**（`harness/lazy_restore_tests.rs`，真实 JSONL 夹具 + `harness_resume_session`）：
  1. 停止轮 → 该 assistant 行 `stopped`；
  2. steer 有可见正文 → 被抢占行 `steer_interrupted`、续跑行与基础行不误标（多响应落位）；
  3. steer 只有空白字符 → 不挂标注（空白行仍在，避免空过）；
  4. steer 只有思考 → 无 assistant 行可标、不得伪造（行数 = 基础轮 + 续跑轮）；
  5. 多响应轮 + 被停止响应有正文 → 只标被停止响应自己的行；
  6. 多响应轮 + 被停止响应无正文 → 标本轮前一段正文，基础轮不被误标（轮次边界）；
  7. 被停止轮**从未产出 assistant 正文** → 不标、也不回头误标上一轮（轮次边界的负向判据）；
  8. 旧留存无 sidecar → 无标注、恢复不报错；
  9. 2 跳恢复链（恢复 → 发一轮 → 重启 → 恢复派生文件）→ 标注仍在、新轮不误标；
  10. 3 跳恢复链逐跳断言 → 标注每跳都在（种子逐跳重写）；
  11. 继承种子 + 派生文件新停止 sidecar → 两条标注按各自行合并；
  12. 非法种子（越界 / 非 assistant 位置 / 未知 status）→ 忽略、恢复不报错、不误标；
       三个子条件各自有区分度（`seeded_marks_validate_position_role_and_status`）；
  13. 撤回派生文件（`withdraw_seed` + `panel_marks_seed`，无 llm_request）→ 标注接回；
  14. 撤回写侧：前缀面板与重建面逐行对齐时按位置接回；对不齐时 fail closed（`withdraw_tests`）；
  15. **停止不覆写转向（评审 r1 P2-1）**：live（session 单测 + 真 turn 循环）与恢复两条通道：
      现场 1 被抢占行为本轮最后一条可见行 → 停止保持转向、不落停止标注；现场 2 只有空白字符的
      抢占行不落 live 面板 / 恢复回落跳过它 → 停止标最后一条可见行；另有「不得回退到更早可见行」
      的恢复用例（`stop_does_not_reach_back_past_a_steer_marked_tail`）；
  16. **空白工具行不承接停止（评审 r2 P2-3）**：live 与恢复各两条——(a) R1 可见正文 + tool、
      R2 只有空白字符 + tool、R3 被停止 ⇒ 标 R1、空白行不标、恰好一条；(b) 全空白轮被停止
      ⇒ 恰好零条；(c) **被停止段本身只有空白字符、前面有可见正文** ⇒ 按无正文回落、标在前
      面那条可见行（评审 r3 P2-4）。用例：`live_stop_skips_whitespace_only_tool_round_rows` /
      `live_whitespace_only_stop_turn_has_no_stop_mark` /
      `live_whitespace_stop_segment_falls_back_to_visible_row` /
      `restore_stop_skips_whitespace_only_tool_round_rows` /
      `restore_whitespace_only_stop_turn_has_no_mark` /
      `restore_whitespace_stop_segment_falls_back_to_visible_row`。
- **反向必红**（逐条实测，读数落 `.local/missions/fix-harness-restart-marks-dec08/`）：
  - 去掉「sidecar → 响应」的投影（直接返回空 marks）⇒ 用例 1/2/5/6 必红；
  - 把 steer 的可见性判据从 `has_visible_text` 改成恒真 ⇒ 用例 3 必红；
  - 把「产出该响应的行」换成「整轮最后一条 assistant 行」⇒ 用例 2（多响应）必红；
  - 把轮次边界检查去掉 ⇒ 用例 7 的前置轮行被误标、必红；
  - 发布恢复派生文件时不写种子 ⇒ 用例 9/10 第 2 跳起必红（`rust-red-chain-seed-not-written.log`）；
  - 恢复时忽略种子 ⇒ 用例 9/10/11/13 与种子校验必红（`rust-red-chain-seed-not-read.log`）；
  - 合并时丢掉本文件 sidecar 投影 ⇒ 用例 11 必红（`rust-red-merge-drops-sidecar.log`）；
  - 撤回时不写种子 ⇒ 撤回种子用例必红；撤回对齐检查去掉 ⇒ 用例 14 的对不齐分支必红；
  - 种子校验三个子条件分别删掉 ⇒ 对应用例 12 子用例必红（`rust-red-seed-{role,range,status}-check.log`）；
  - 去掉 live 的「停止不覆写转向」守卫 ⇒ live 两用例必红（`rust-red-live-stop-overwrite.log`）；
  - 去掉恢复的「转向行不回退」规则 ⇒ 现场 1 与不回退用例必红
    （`rust-red-restore-stop-overwrite.log`）；
  - 去掉恢复回落的可见行过滤 ⇒ 空白现场 2 必红（`rust-red-restore-invisible-target.log`）；
  - 让只有思考的被抢占轮回退到可见行 ⇒ 用例 4 必红（`rust-red-thinking-only-fallback.log`）；
  - 无 sidecar 时凭空造一个停止标注 ⇒ 用例 8 必红（`rust-red-legacy-fabricated-mark.log`）；
  - 去掉 live 的可见行过滤 ⇒ 用例 16(a) 必红（`rust-red-live-whitespace-stop-row.log`）；
  - `abort_turn` 恢复「正文非空即落停止行」⇒ 用例 16(b) 必红
    （`rust-red-abort-whitespace-panel-row.log`）；
  - 恢复的「自己那行」分支改回「正文非空即标」⇒ 用例 16(b) 恢复侧必红
    （`rust-red-restore-whitespace-primary.log`）；
  - 让空白停止段恒不回落（live / 恢复各一处）⇒ 用例 16(c) 两侧必红
    （`rust-red-live-whitespace-stop-no-fallback.log` /
    `rust-red-restore-whitespace-stop-no-fallback.log`）。
- **验收场景 910**：同一会话先制造 steer 抢占（`turn_steer_interrupted`）再制造停止
  （`turn_aborted`），重启 app 后从会话浮层恢复、断言两条标注都在且按序落各自的半截回答；
  再发一轮 → 二次重启 → 恢复**派生文件**，断言两条标注仍在（≥2 跳）。本批**未跑真机**，
  native PASS 待真机批（tasks 4.3）。

## 9. 回滚

回滚 = 还原 `harness.rs` / `jsonl.rs` / `turn.rs` 的改动，不需要数据迁移：旧代码不认识
`panel_marks_seed` 记录，`read_session_file` 与恢复选择只按 `llm_request` / `llm_response`
取历史，未知 kind 自然被忽略；已含种子的文件在旧代码下只是「标注不显示」，不会损坏或报错。
