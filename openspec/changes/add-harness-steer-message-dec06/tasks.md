# Tasks: add-harness-steer-message-dec06

## 1. 后端：收件箱、命令与消费点

- [x] 1.1 `Session` 增 `pending_steer`（`steer_id` / `request_id` / 投递载荷 / 到达时刻 / 交互来源标记）；
      消费之前 MUST NOT 写 `input`、面板或 JSONL。
- [x] 1.2 抽出 `harness_send` 的预检（`send_preflight` / 图片能力闸 / Skill 解析）为共用函数；新增
      `harness_steer(parts_json, context_json, skills_json, request_id)`：不 busy → 走普通发送（回执
      `started_new_turn`），busy → 入收件箱（回执 `queued` + `steer_id`）。`harness_send` 的 busy 语义不变。
- [x] 1.3 幂等：同一 `request_id` 重复到达只入队一次，返回既有回执。
- [x] 1.4 轮首消费：`turn.rs` 循环头、`build_request` 之前 drain 收件箱，按到达顺序走既有入队口径
      （`turn.rs:965`–`:1017`）；不改 `withdraw_target`、不加 `rounds` 计数；`aborted()` 已置时不消费。
- [x] 1.5 最后一轮打断：新增 `steer_requested` 标志，复用既有 `aborted()` 轮询点（`TurnStreamSink` 与
      SSE 读循环），MUST NOT 新增第二套轮询或第二条收流路径；抢占时收流保留已产出、不发 `aborted` 终态、
      不 `finish_turn`、标注「被你的消息打断」、drain 收件箱、`continue` 进下一轮；`execute_calls` 期间不抢占；
      `abort_requested` 已置时不抢占。
- [x] 1.6 收口转新一轮：`done` / `aborted` / `error` / 触顶 / 压缩收口时收件箱非空 → 复用 `acquire_turn` +
      `start_turn` 起普通交互轮，逐条按到达顺序入队为连续 user 项，MUST NOT 合并成一条。
- [x] 1.7 事件 `steer_queued` / `steer_consumed`（只带元数据，正文不进事件）与快照 `pending_steer` 字段；
      两个事件 MUST NOT 进 `GATED_EVENT_TYPES`。
- [x] 1.8 撤回两段：`harness_steer_cancel(steer_id)` 只从收件箱移除；撤回守卫从「目标之后存在任何 user 项
      即拒绝」放宽为「存在**非交互来源**的 user 项即拒绝」（`src-tauri/src/harness.rs:1144`），通知项仍拒绝。

## 2. 前端

- [x] 2.1 `send()` 去掉相位早退，按相位选命令（`idle` → `harnessSend`；`running` / `stopping` →
      `harnessSteer`）；回执 `started_new_turn` 走既有普通发送路径；预检类拒绝沿用 `rollbackRejectedSend`。
- [x] 2.2 独立停止钮（`.lumir-hp-stop`）插在发送钮左侧：点击走既有 `stop_clicked` + `stopHandler`；
      `idle` 隐藏、`stopping` 禁用；发送钮不再切 ■ 态、不再加 `is-busy` 脉冲，脉冲移到停止钮。
      尺寸 / 描边 / glyph / 三主题取值按 `design.md` §5。
- [x] 2.3 待注入态：乐观气泡 + 「待注入」meta 行 + 撤回钮；收到 `steer_consumed` 后转普通用户气泡；
      webview 重载与中途接管从快照 `pending_steer` 重放。
- [x] 2.4 被打断的半截回答标「被你的消息打断」（复用「已停止」的 meta 行位与样式，只换文案）；新增文案 D 码。
- [x] 2.5 `src/ipc.ts` 与 `src/bindings/**` 接线：`harness_steer` / `harness_steer_cancel` 与回执类型。

## 3. 验收场景与视觉

- [x] 3.1 新增真机场景：工具循环中注入、thinking 中注入、等待批准中注入、stopping 中注入、
      最后一轮打断式注入、竞态转新一轮、注入后停止、收件箱撤回。
- [x] 3.2 全量回扫既有发送 / 停止 / 撤回场景的期望并逐条改准（发送钮不再是停止钮；撤回守卫语义有改动）。
- [x] 3.3 动过 `src/harness-panel.css` 与面板结构：本地跑 `scripts/gate.sh visual`（像素层），
      并同步更新结构层断言。

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 `scripts/gate.sh quick` 绿：`GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0（tip `e9219c5a`）；
      `scripts/gate.sh visual` → `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0（tip `b2a68258`；其后 K / L 批只改场景文件与 `COVERAGE.md`）。
- [x] 4.3 新增 / 修改的断言逐条做**反向必红**实测，两次读数记进证据。至少两条：
      注入项 MUST NOT 出现在 `function_call` 与其 `function_call_output` 之间；
      同一 `request_id` 重复到达只入队一次。
- [x] 4.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见
      `docs/process/openspec-workflow.md`「状态分列」）；失败项按四类归因，不混算。

## 5. 抢占语义（Alex 2026-12-06 裁决 (b)）

- [x] 5.1 抢占时该响应里**已完整解析但尚未执行**的 tool call 保留调用项，并为每个合成一条**配对**的
      `function_call_output`（「未执行：被你的消息打断」）；成组压栈（调用项在前、输出项在后），
      steer 项在其后；下一条 `llm_request` MUST NOT 出现悬空 `function_call`。
- [x] 5.2 参数不完整（无法解析成合法 JSON）的调用不进 `input`、不产生面板行；`design.md` 登记已知边界。
- [x] 5.3 可见性：面板「未执行」工具行（live `tool_call` 事件 `status=not_run` 与快照恢复
      `status=not_run` 共用同一处渲染）；新增文案 D1134，同步 `src/copy-data.ts` 与 `文案-Copy.md`。
- [x] 5.4 `steer_consumed` 的 `preempted` 判别键不变；`tool_call` 事件新增 `not_run` 状态（仍只带元数据）；
      两个 steer type 仍不进 `GATED_EVENT_TYPES`。
- [x] 5.5 delta 把 E8 登记的「抢占丢弃尚未执行的 tool call」scenario 替换为「保留调用项并合成配对输出」
      + 新增「参数不完整的调用不进 input」scenario；`design.md` §2.4 同步。
- [x] 5.6 场景 908 判据改写（配对 / 未执行口径 / 无悬空对），保留区分度自证。
