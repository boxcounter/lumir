# Tasks: fix-steer-mark-dec08

## 1. 文案（Alex 2026-12-08 裁决 5A）

- [x] 1.1 `src/copy-data.ts` 的 D1131 改为 `已按你的消息转向 / Steered by your message`；相邻注释不再把
      steer 描述成对用户动作的中断，保留「`stopped`（D383）MUST NOT 用于 steer」
- [x] 1.2 `文案-Copy.md` 的 D1131 行（含设计意图与末位说明）同改；deck ↔ 表漂移门禁随 `copy.test.ts` 跑

## 2. 标注判据：live 与恢复同源（后端）

- [x] 2.1 `steer_consumed` 事件新增布尔判别键 `has_text` = 被抢占响应 `output.text` 是否非空
      （与 `steer_interrupt_turn` 落面板行、快照恢复的判据同一事实）：`events.rs` 签名 + 文档
- [x] 2.2 `turn.rs` 的 `drain_pending_steer` 透传 `has_text`；抢占分支传 `!output.text.is_empty()`，
      轮首消费 / 收口转新一轮批次恒 `false`；注释同步
- [x] 2.3 `src/ipc.ts` 的 `steer_consumed` 联合新增 `has_text: boolean`（事件载荷仍不带正文）

## 3. 前端：判据与落位

- [x] 3.1 live 分支只在 `preempted === true && has_text === true && sealed !== null` 时挂标注
- [x] 3.2 `attachSteerInterruptedMark` 插在最后一个正文段之后（其后的工具块之前），与恢复面板序
      「assistant 行（正文 + 标注）→ 工具行」一致；无正文段时退回消息尾
- [x] 3.3 样式注释与恢复路径注释同步新文案 / 新判据

## 4. 测试

- [x] 4.1 Rust 单测：抢占轮有正文 → `steer_consumed.has_text = true`（既有用例补断言）
- [x] 4.2 Rust 单测：只有思考的抢占轮 → `has_text = false`、面板不落 `steer_interrupted` 行
      （`preempted_thinking_only_response_leaves_no_steer_mark`）
- [x] 4.2a 评审 r1 P2-1：只有**空白字符**的被抢占正文（`"\n\n"`）不算可见正文 —— `has_text = false`、
      `steer_interrupt_turn` 不落面板行；后端两处判据收敛到 `has_visible_text`（`trim` 后非空，
      与恢复渲染 `restoredAssistantText` 同口径）
      （`preempted_whitespace_only_text_is_not_visible_and_gets_no_steer_mark`）
- [x] 4.3 Rust 单测：抢占前已完成 tool call、抢占轮零正文 → 同样不落标注行
      （`preempted_response_after_completed_tools_leaves_no_steer_mark`，同时断言已完成工具行 /
      第一轮正文在场，避免空过）
- [x] 4.4 前端单测（`tests/unit/harness-steer-wiring.test.ts`）：新判据、D1131 新文案、
      IPC `has_text` 字段；每条新断言做反向必红（去掉 `has_text` 合取项 / 去掉联合字段，判据必须判红）
- [x] 4.7 评审 r1 P3-1：落位加行为判据 —— `steerMarkAnchor` 抽成模块级纯函数，用最小 DOM 替身
      构建「第 1 轮正文 → 已完成工具块 → 被抢占轮正文 → 未执行工具块」真实结构形态，断言标注插在
      最后一个正文段之后、其后的工具块之前；反向必红（把落点改成消息尾 / 工具块，判据必须判红）
- [x] 4.5 `cargo fmt --check`、`cargo clippy -- -D warnings`、`cargo test --lib harness::steer` 通过；
      新 Rust 断言做反向必红（把 `has_text` 改成恒真，无正文用例必须判红）
- [x] 4.6 `tests/unit/copy.test.ts` 的 deck ↔ 表漂移门禁通过

## 5. 真机验收场景（待真机执行）

- [x] 5.1 场景 904 / 908 的文案与判据随改（`被你的消息打断` → `已按你的消息转向`；D1134 的
      `未执行：被你的消息打断` 保持不变）；908 的判别键说明补 `has_text`
- [x] 5.2 新增场景 909 `909-harness-steer-preempt-thinking-only` + fixture
      `harness-mock-steer-preempt-thinking-only.json`：思考中被抢占且无正文 ⇒ 不挂标注，并有
      `turn_steer_interrupted` / `text:""` / `thinking` 三条区分度自证
- [x] 5.3 `node scripts/acceptance/coverage.mjs` 重生成 `COVERAGE.md`（904 标题随改、909 新增），
      `--check` 通过
- [x] 5.4 904 / 908 / 909 真机 PASS（lead 2026-12-09 11:37–11:38，DSH driver，dev flavour；安装版未运行、无需暂停）：
      证据 `.local/acceptance/2026-12-09/{904-harness-steer-preempt,908-harness-steer-preempt-with-tool-calls,909-harness-steer-preempt-thinking-only}/status.txt` 均 PASS（14 / 22 / 11 断言，0 FAIL；日志 `.local/missions/batch-dec08/native-run-1.log`）

## 6. 规格与门禁

- [x] 6.1 `specs/harness/spec.md` 写 MODIFIED delta：整条复制 living 的「运行中消息注入（steer）」
      requirement 再改（新文案、标注只在有可见正文时出现、live 与恢复同判据、新增两条 Scenario）
- [x] 6.2 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 6.3 `scripts/gate.sh quick` 通过（结果与退出码写进报告，不在此勾选里复述）
- [x] 6.4 `docs/backlog.md` 归档跟踪队列落一条记录（tasks 全勾的 change 的机器判据）

## 7. 节点 2 记录

- [x] 7.1 节点 2 记录已按「节点 2 五要件」补全（见 proposal.md「节点 2：归档记录」；native 904 / 908 / 909 真机 PASS、reviewer r2 clean / merge 绑 `66706268`）
