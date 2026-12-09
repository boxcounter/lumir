# Proposal: steer 标注改为「已按你的消息转向」，且只在产出可见正文时出现

- Change ID: fix-steer-mark-dec08
- 日期: 2026-12-08
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录：
> 节点 1（提案评审）：**Alex 2026-12-08 已裁决**，原话：「1、2、5，都采纳你的推进选项。」
> 本条对应的 5A：标注文案统一改成「已按你的消息转向 / Steered by your message」，并修掉
> live 与恢复路径的不一致（标注只在被抢占响应产出了可见正文时出现）。
> 裁决范围恰为本 proposal 的 What Changes；范围之外的行为见 Non-goals。
> 节点 2（归档评审）：见文末「节点 2：归档记录」（由编排方在归档前填写）。

## Why

两件互相关联的事，都发生在 harness 的「运行中消息注入（steer）」标注上。

**① 文案把 steer 说成了「中断」。** D1131 现值 `被你的消息打断 / Interrupted by your message`。
steer 的语义是用户中途改向、本轮在同一轮内继续——不是中断用户动作，也不是「已停止」
（D383，用户主动停止）。Alex 2026-12-08 裁决 5A：统一改成 `已按你的消息转向 / Steered by your message`。

**② live 与恢复路径的标注判据不一致。** 修前：

- live（`src/harness-panel.ts` 的 `steer_consumed` 分支）只看 `event.preempted === true`，
  只要这一轮流式被抢占就挂标注——即使被抢占的响应**没有任何可见正文**（只有思考，或该轮
  之前已完成 tool call、抢占轮本身零正文）。
- 恢复（`src-tauri/src/harness/turn.rs` 的 `steer_interrupt_turn`）只在
  `assistant_text` 非空时才落面板 assistant 行（status = `steer_interrupted`），恢复渲染
  （`harness-panel.ts` 的 `appendSnapshotMessage`）也只为这一行挂标注。

结果：同一现场在 live 上标注出现在已完成工具行下方，快照恢复（webview 重载 / 中途接管）
后标注消失。两处各判一次同一语义，且 live 侧没有「这一轮到底产出了正文没有」的输入。

## What Changes

逐条对应 `specs/harness/spec.md` 的 MODIFIED requirement（1 条，整块替换）：

1. **文案（D1131）**：`已按你的消息转向 / Steered by your message`；deck
   （`文案-Copy.md`）与 `src/copy-data.ts` 同改，注释不再把 steer 描述成对用户动作的中断。
   `stopped`（D383）仍 MUST NOT 用于 steer。
2. **标注判据（单一真源）**：`steer_consumed` 事件新增布尔判别键 `has_text`，取值就是
   恢复渲染的「可见正文」判据（被抢占响应的 `output.text` **`trim` 后非空**；只有空白字符
   不算）。后端两处（`has_text` 与 `steer_interrupt_turn` 落面板行）共用 `has_visible_text`
   一个 helper。live 只在 `preempted === true && has_text === true` 时挂标注；恢复路径行为
   不变（只为可见正文的抢占面板行挂）。两处因此由同一事实驱动，不再各判一次。
3. **落位**：live 的标注插在最后一个正文段之后、其后的工具块之前——与恢复面板序
   「assistant 行（正文 + 标注）→ 工具行」一致；修前一律 append 到消息尾，带 tool block
   的现场会落到已完成工具行下方。
4. **测试与证据**：Rust 单测覆盖「有正文 → has_text=true」与三种无可见正文形态
   （只有思考 / 之前有已完成工具调用 / 只有空白字符）→ has_text=false 且面板不落标注行；
   前端单测钉判据与文案，并用最小 DOM 替身对标注落位做**行为**断言（最后一个正文段之后、
   其后的工具块之前；评审 r1 P3-1）；验收场景 904 / 908 的文案与判据随改，新增 909
   （thinking-only 抢占不挂标注）。

## Non-goals

- **不改 D1134**（`未执行：被你的消息打断`）：它描述的是被抢占轮里**未执行的工具调用**
  （「这一条为什么没跑」），语义与半截回答的转向标注不同，不在 5A 的范围里。
- **不改 steer 的抢占机制、收件箱语义、轮次计数、tool call 保留/配对口径**。
- **不改「已停止」（D383）的语义与样式**；两类标注仍共用同一处 meta 行位与样式，只换文案。
- **不改全应用重启后的状态重建**：面板 `status` 本来就不落 JSONL（`restored_panel_messages`
  重建的 assistant 行 `status` 恒 `None`），重启后「已停止」/steer 标注同样缺席——这是既有
  行为，不是本 change 引入的差异；若要让标注跨重启保留，需另立 change 设计状态持久化。
- **不改「打断式注入」这个机制名**：文档里描述抢占机制时仍用「抢占 / 流式中止」，只有**标注
  文案**改成「已按你的消息转向」——裁决针对的是用户可见的标注文字与判据一致性。

## Impact

- **影响的 specs**：`harness`（MODIFIED ×1：运行中消息注入（steer））。
- **影响的代码**：
  - `src/copy-data.ts`（D1131）、`文案-Copy.md`（deck 同改）。
  - `src/harness-panel.ts`（live 判据、标注落位、恢复路径注释）、`src/harness-panel.css`（注释）。
  - `src/ipc.ts`（`steer_consumed` 联合新增 `has_text: boolean`）。
  - `src-tauri/src/harness/events.rs`（事件字段）、`src-tauri/src/harness/turn.rs`
    （`drain_pending_steer` 传 `has_text`；注释）。
  - `src-tauri/src/harness/steer_tests.rs`（新增 3 个用例 + 2 处断言）。
- **不影响的既有行为**：steer 的入队 / 消费 / 抢占 / 配对输出 / 轮次与预算，`stopped` 标注，
  未执行工具行（D1134）。
- **关联约束**：REVIEW.md「同一语义两处真源」条（事件携带终态字段，两端不各判一次）、
  「断言等价于子串，没有区分度」条（新断言做反向必红）；AGENTS.md 真机验收套件节
  （新行为附带验收场景）；openspec-workflow 的 MODIFIED 整块替换与归档队列判据。

## 节点 2：归档记录（实现完成后由编排方填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `fix-steer-mark-dec08`：实现 `dbcb56f8`、评审 r1 返修 `8034ea86`（基线 master `0f3c138b`） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（返修树 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-steer-mark-dec08/gate-quick-r1-fix.log`；最终 tip 复跑 `gate-quick-final.log`）；反向必红读数同目录 `rust-red-whitespace-visible-empty.log` / `ui-red-placement-message-tail.log` / `rust-red-has_text-always-true.log` / `ui-red-remove-has_text.log` / `copy-red-old-string.log` |
| native PASS | 是 | 904 / 908 / 909 真机 PASS（lead 2026-12-09 11:37–11:38，DSH driver，dev flavour；`.local/acceptance/2026-12-09/{904-harness-steer-preempt,908-harness-steer-preempt-with-tool-calls,909-harness-steer-preempt-thinking-only}/status.txt` 均 PASS = 14 / 22 / 11 断言、0 FAIL；日志 `.local/missions/batch-dec08/native-run-1.log`） |
| archived | 是 | 归档提交 `0ee7f95e`；`--archived` PASS（1 条 MODIFIED / 36 段 / 人工恢复 0 / 声明认领 0）；归档后 `validate --all --strict` `Totals: 40 passed, 0 failed (40 items)` |

**归档前（五要件）** — 2026-12-09：

1. **方案已批准**：节点 1 Alex 2026-12-08 原话见文首（「1、2、5，都采纳你的推进选项。」，本条对应 5A）；实现 `dbcb56f8` + 返修 `8034ea86` + 文档 `66706268` 均在批准范围内，实现期未扩 scope。
2. **独立 reviewer**：r1 changes-requested（tip `dbcb56f8`；P2-1 / P3-1 / P3-2）→ r2 clean / merge 绑 tip `66706268`（`.local/reviews/fix-steer-mark-dec08/review-r{1,2}.md`）；合并 `6ade44e9`。
3. **tasks**：全部勾选（5.4 真机、7.1 节点 2 记录本批勾选）。
4. **门禁与真机证据**：machine PASS 见上表（`GATE RESULT: 13/13 PASS（SKIP 0）` exit 0）；native 904 / 908 / 909 真机 PASS（指针见上表 native PASS 行）。
5. **规格对账**：harness 1 条 MODIFIED；`validate --all --strict` PASS；`openspec-archive-check` 门禁模式 PASS；归档队列条目唯一。

**归档后** — 2026-12-09：

- 归档提交：`0ee7f95e`。
- 包装器输出：`node scripts/openspec-archive.mjs fix-steer-mark-dec08` → `Task status: ✓ Complete`；`harness: update`，`~ 1 modified`（`Totals: + 0, ~ 1, - 0, → 0`）；`Change 'fix-steer-mark-dec08' archived as '2026-12-09-fix-steer-mark-dec08'`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 1 条相对链接）`；`openspec-links: PASS（校验 743 条相对链接，全部可达）`。
- `--archived`：`node scripts/openspec-archive-check.mjs --archived fix-steer-mark-dec08` → `PASS（1 条 MODIFIED，对比 36 段；人工恢复 0 段，声明认领 0 段）`。
- 归档后 `validate --all --strict` → `Totals: 40 passed, 0 failed (40 items)`。
