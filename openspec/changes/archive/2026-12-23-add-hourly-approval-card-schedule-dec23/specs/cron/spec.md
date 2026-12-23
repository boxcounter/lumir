## ADDED Requirements

### Requirement: 小时级任务批准卡的调度与注册提示

系统 SHALL 在 `cron_task_create` 的批准卡上呈现小时级调度信息：任务带 `every_hours` 时，批准卡的「时间」行 SHALL 显示
小时级调度摘要——中文与英文复数显示「每 N 小时（自 HH:MM 起）」（D1467），英文单数（N = 1）显示「Every hour
(from HH:MM)」（D1479）——MUST NOT 只显示相位时刻 `HH:MM`；不带 `every_hours` 的每日任务 SHALL 维持只显示时刻，
MUST NOT 改变。星期、触达、会话与目标 vault 行 SHALL 不因 `every_hours` 在场与否而改变。

批准卡的注册提示 SHALL 按 `every_hours` 区分口径：任务带 `every_hours` 且 `skip_today` 有布尔值时，SHALL 显示
「创建前错过的不会补跑，从下一个计划时间开始」，MUST NOT 显示每日口径的「今天已过点，注册后今天不再触发」或
「今天照常触发」；每日任务与删除任务的口径 SHALL 维持不变。

批准卡所在工具行与决策后终态记录的参数格（行内摘要）SHALL 与批准卡内频率同源：任务带 `every_hours` 时显示任务 id 与
小时级调度摘要（与卡内「时间」行同一取值点），每日任务仍显示任务 id 与时刻 `HH:MM`。

小时级创建批准卡 SHALL 按卡的可用宽度（而非整个窗口宽度）自适应窄列：标题中的长工具名 SHALL 可折行，键值在窄列
SHALL 改为上下排，采纳 / 拒绝按钮 SHALL 整词不拆、整颗换行，时刻 `HH:MM` MUST NOT 被拆成两半；在 1200 / 700 / 560
CSS px 三种视口宽下，整卡（含标题、按钮、时间行）SHALL 无横向溢出。每日与删除批准卡 SHALL 不改变。

#### Scenario: 小时级批准卡显示调度间隔

- **WHEN** 模型调用 `cron_task_create`（`at = "09:00"`、`every_hours = 1`、`prompt` 在场）进入批准闸
- **THEN** 批准卡「时间」行显示「每 1 小时（自 09:00 起）」（en 显示「Every hour (from 09:00)」）而非「09:00」；
  星期 / 触达 / 会话 / 目标 vault 行照旧；行内摘要显示任务 id 与该小时级调度摘要

#### Scenario: 小时级英文单数不带数字

- **WHEN** 界面语言为 en，模型调用 `cron_task_create`（`at = "09:00"`、`every_hours = 1`）进入批准闸
- **THEN** 批准卡「时间」行显示「Every hour (from 09:00)」；`every_hours = 4` 时显示「Every 4 hours (from 09:00)」；
  中文界面两者都显示「每 1 小时（自 09:00 起）」/「每 4 小时（自 09:00 起）」

#### Scenario: 每日批准卡文案不变

- **WHEN** 模型调用 `cron_task_create`（`at = "21:00"`、无 `every_hours`、`prompt` 在场）进入批准闸
- **THEN** 批准卡「时间」行只显示「21:00」；注册提示按 `skip_today` 显示「今天已过点，注册后今天不再触发」或
  「今天照常触发」，与本次改动前逐字一致

#### Scenario: 小时级注册提示不以「今天」为粒度

- **WHEN** 15:30 注册一条 `at = "09:00"`、`every_hours = 1` 的任务，批准卡在场
- **THEN** 注册提示显示「创建前错过的不会补跑，从下一个计划时间开始」，MUST NOT 显示「今天不再触发」；
  该任务 16:00 仍按正常判定触发（见「运行时任务集重载」）

#### Scenario: 窄列下整卡无横向溢出

- **WHEN** 在 1200、700 与 560 CSS px 视口宽下渲染一条小时级创建批准卡（`every_hours = 1`）
- **THEN** 整卡（含标题、按钮、时间行）无横向溢出；标题长工具名折行；时刻 `HH:MM` 不被拆成两半；
  每日与删除批准卡的布局与文案不变