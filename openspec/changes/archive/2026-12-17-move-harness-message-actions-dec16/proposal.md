# Proposal: harness 消息操作行移到消息底部

- Change ID: `move-harness-message-actions-dec16`
- 日期: 2026-12-16
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 分支: `harness-message-action-row-dec16`

## Why

**现状。** harness transcript 的消息动作散在两个角上：复制钮悬在消息右上角、只在消息 hover 或按钮 `:focus-visible` 时显形（`src/harness-panel.css` 约 2031–2080 行）；撤回钮（只挂最后一条用户消息）同样绝对定位在复制钮左侧、只在 hover / 焦点时显形（约 2100–2142 行）；时间读数则常驻在消息顶部的 `who` 行（`src/harness-panel.ts` 的 `createWhoLine` 约 8528–8566 行，每 30s 刷新）。assistant 的复制钮要等一轮结束才挂上（`finalizeStreamingMessage` 约 10713–10714 行），而「已停止」标注（`attachStoppedMark` 约 12020、10732 行）另起一行挂在正文末尾。

用户在一屏要同时读两处 meta（顶部角色 / 时间 + 右上角按钮），更早消息的按钮只能靠 hover 发现，键盘用户看不到「这条消息能不能复制」；「这一轮是不是已经结束」在流式期间与结束时也缺少一处稳定、可读的落点。

**Alex 2026-12-16 已裁决的设计（经 lead 转述）**：

- 操作行在消息底部：assistant 消息 = 时间 + 复制；最后一条用户消息 = 时间 + 复制 + 撤回；其它用户消息 = 时间 + 复制。时间从顶部 who 行移走。
- 只有最新一轮（最后一条用户消息及其后 assistant 回复）常驻显示；更早消息 hover 或键盘聚焦才显示；隐藏用 visibility/opacity 且预留高度，避免 hover 时布局抖动。
- 流式输出中不渲染该轮操作行；只在终态（完成 / 停止 / 出错）出现，所以操作行出现即为结束信号。停止、出错要在同一行写明（把现有已停止标注 `attachStoppedMark` 并入此行）；一轮只调工具没有正文时也保留时间。
- 键盘可达、命中盒沿用现有 `tests/visual/scenes/harness-action-targets-nov27.spec.ts` 场景口径。
- 另一个 worker 在分支 `fix-eink-focus-shift-dec16` 修 `.lumir-hp-withdraw:disabled` 的透明度问题：本 change 不改那条规则（`src/harness-panel.css` 的 `.lumir-hp-withdraw:disabled` 块原样保留），避免冲突。

## What Changes

1. **新增 harness requirement「消息底部操作行」**：消息底部出现一条操作行，包含时间读数 + 复制钮（+ 最后一条用户消息的撤回钮）；顶部 who 行只保留角色名。最新一轮常驻，更早消息 hover 或键盘聚焦才显示（用 opacity 隐藏并预留高度，隐藏态 pointer-events: none，按钮仍在 Tab 序内）。流式期间不渲染该轮操作行，只在完成 / 停止 / 出错终态出现；「已停止」「未完成」「已按你的消息转向」并入同一行；只有工具调用、没有正文的一轮仍保留时间（无源可复制时不渲染复制钮）。键盘可达与命中区沿用既有 28×28 实际命中区口径。
2. **MODIFIED「消息呈现」**：角色与时间不再同行——顶部 who 行只显示角色，时间读数移到消息底部操作行（live / restored 两档形态、时间戳、30s 刷新、语言切换重绘口径不变；无 ts 不伪造读数）。场景文本同步改准。
3. **MODIFIED「复制消息」**：复制钮从「hover 时浮现（消息右上角）」改为「位于消息底部操作行」（显隐按「消息底部操作行」条）；无正文的 agent 消息不渲染复制钮；复制源与成功反馈不变。
4. **MODIFIED「撤回最近一条用户消息」**：撤回入口仍为小型图标钮，挂在最后一条用户消息底部操作行的时间 + 复制之后——最后一条用户消息属于最新一轮，其操作行常驻，故撤回入口随之常驻（不再是「只在 hover / 焦点时显形」）。撤回的双激活源预览、尾部通知不预览、确认条与后端语义不变。
5. **MODIFIED「Harness 次级动作的视觉与指针命中区」**：删除与本次裁决矛盾的「复制 / 撤回只在 hover / focus 显现、MUST NOT 变为常驻动作条」句，显隐改指「消息底部操作行」条；28×28 命中区、图标尺寸、可访问名与 composer 卡片口径不变。
6. **MODIFIED「消息摘录序列化协议」**：说明句「transcript who 行显示角色与相对时间」改为「消息顶部显示角色、底部操作行显示相对时间」（协议本体不变）。
7. **实现与验收**：修改 `src/harness-panel.ts`（消息构建 / 终态收口 / 撤回宿主 / 时间刷新 / 消息摘录取 `at`）与 `src/harness-panel.css`（操作行、复制 / 撤回定位、显隐）；`src/message-quote-gesture.ts` 的 `metaOf` 改读新位置的时间戳；新增结构 / 几何 / 键盘可达的视觉 spec 并改准既有断言；新增真机验收场景；任何视觉基线变化须 Alex 过目后才 `--update`。

## Non-goals

- 不改复制源、复制成功反馈与约 1.5s 消退、撤回的双激活源预览 / tail notice 不预览 / `title` 后果说明 / 可用性与后端语义。
- 不改 `.lumir-hp-withdraw:disabled` 的样式（另一 worker 在 `fix-eink-focus-shift-dec16` 修）。
- 不改撤回确认条（`.lumir-hp-withdraw-confirm`）与 composer 卡片 / 图片 `@` / `×` 的动作槽口径。
- 不改状态标注的文案与判定语义（「已停止」「未完成」「已按你的消息转向」仍是同一判定、同一文案，只改落位）。
- 不改字体 / 字号阶梯 / 颜色 token / 动画时长；不新增 token、色值、图标。
- 不改流式 Markdown 渲染、消息摘录序列化协议本体、工具行 / 思考块排版、滚动跟随语义。
- 不新增 harness 模型可调用的工具，不新增用户可经对话触发的能力。

## Impact

- **影响的 specs**：仅 `harness`。`## ADDED Requirements` 一条「消息底部操作行」；`## MODIFIED Requirements` 五条：「消息呈现」「复制消息」「撤回最近一条用户消息」「Harness 次级动作的视觉与指针命中区」「消息摘录序列化协议」。不提前改 `openspec/specs/harness/spec.md`。
- **与其他 change 的关系**：与 `fix-eink-focus-shift-dec16` 在 `src/harness-panel.css` 的 `.lumir-hp-withdraw:disabled` 块可能有文本相邻，本 change 原地不动该规则（不重排、不改值）；其余改动无可预见的文件冲突。无 requirement 基线重叠，不构成有序链。
- **影响的代码**：`src/harness-panel.ts`（who 行 / 时间读数 / 操作行 / 撤回宿主 / 终态标注 / 消息摘录锚点 / 显隐同步）、`src/harness-panel.css`（who 行、复制钮、撤回钮、中断标注、操作行显隐）、`src/message-quote-gesture.ts`（消息 `at` 读取）。
- **影响的测试**：新增 `tests/visual/scenes/harness-message-action-row-dec16.spec.ts`（结构 / 几何 / 显隐 / 键盘可达 / 流式与终态）；改准 `tests/visual/scenes/m351-harness-visual-fidelity.spec.ts`、`harness-typography-nov23.spec.ts`、`m460-harness-transcript-link-and-time.spec.ts`、`m383-harness-thinking-order.spec.ts`、`tests/unit/harness-steer-wiring.test.ts` 等依赖旧「时间在 who 行 / 复制钮是消息直接子节点」形态的既有断言；新增真机验收场景（`scripts/acceptance`）并同步 `COVERAGE.md`。
- **视觉基线**：移动 / 新增消息底部操作行与时间读数会改变含消息区的整页 / 元素基线与多张 message 场景基线；按 `tests/visual/README.md`，`--update` 前先出旧 / 新截图交 Alex 过目，过目后才更新。
- **关联约束**：`tests/visual/README.md` 的 Guards 与基线纪律、`REVIEW.md`「同一语义两处真源」「设定类现状断言只读一句话」、`scripts/acceptance/README.md` 的断言反向必红口径。不触及性能合同与不改写源文件铁律。

## 节点 1：提案评审（2026-12-16 已裁决）

Alex 2026-12-16 已裁决设计（经 lead 转述），原话要点见上「Why」引文：操作行在消息底部、最新一轮常驻、流式不渲染终态才出现、停止 / 出错并入同一行、只调工具无正文仍保留时间、键盘可达、命中区沿用 harness-action-targets 口径。本 proposal 按裁决把落地口径写清；不再等待「开始」口令（AGENTS.md「已裁决事项不等开工口令」）。

## 节点 2：归档记录

待实现完成后按 `docs/process/openspec-workflow.md`「节点 2」五要件填写（implemented / released / machine PASS / native PASS / archived）。
