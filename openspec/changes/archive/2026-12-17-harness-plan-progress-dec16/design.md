# Design

## 数据模型
- `PlanItem { content: String, active_form: String, status: PlanStatus }`，`PlanStatus = pending | in_progress | completed`；会话持有 `Vec<PlanItem>`。
- `update_plan` 在 `tools.rs` 的 `definitions()` 与派发处登记，校验后写会话并经 `events.rs` 新增 `plan(items)` 事件发出；快照结构新增 `plan` 字段，ts-rs 导出。
- 权限：只读元工具，permissions 里按零副作用、免批准登记；子代理默认工具集不含。

## 前端
- 新增 `progressBar` 渲染函数取代旧任务控制区；可见集沿用 `taskAreaRuns` 的待批/未确认失败判据，另加「本轮在跑」与「live run」。
- 折叠行为：待批或未确认失败自动展开；展开态 max-height 40% pane。
- 对话流 `task` 行去掉停止钮，点击滚动并聚焦进展条对应行。
- 窄宽：状态词与停止 `flex: none`，description `min-width:0` 截断。

## 视觉保真
线框以研究报告方案 A 为准（`.local/probes/task-status-research/`）；像素观感交 Alex 过目。

## 备选
- 方案：把计划放对话流内。弃：随滚动消失，状态不常驻。
