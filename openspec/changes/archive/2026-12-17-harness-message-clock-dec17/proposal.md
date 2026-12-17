# Proposal: 消息操作行改绝对时刻读数、复制 / 撤回钮去常驻底板

- Change ID: harness-message-clock-dec17
- 日期: 2026-12-17
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-17，Alex）**：时间改为 `MM-DD hh:mm`；复制和撤回按钮默认不要底色（参照 DSH）。
> 方案（24 小时制、跨年加年份、hover 才显底板）回复「采纳。」

## Why

消息底部操作行的相对读数（「刚刚 / N 分钟前 / 昨天」）看不出具体时刻；复制 / 撤回钮的常驻 `--agent-bg` 底板在操作行里抢眼。

## What Changes

- 操作行时间读数统一为 `MM-DD HH:mm`（24 小时制、本地时区），跨年前缀年份；live / restored 两种来源同一形态。
- 复制 / 撤回的可见底板默认透明，hover 按钮时才显出 `--hover` 底板。
- 不改：批准决策记录行的相对时间戳、会话选择器时间、命中区几何、显隐规则。

## Impact

- 代码：`src/harness-panel.ts`（`messageClock`）、`src/harness-panel.css`。
- 测试：单测 `messageClock`；视觉场景 m351 / m460 / dec16 操作行断言、nov27 底板透明断言；含操作行的像素基线需重截（人肉裁决点）。
