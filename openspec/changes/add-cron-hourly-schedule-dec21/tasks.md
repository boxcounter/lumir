# Tasks: add-cron-hourly-schedule-dec21

> 依赖 `add-cron-task-visibility-dec20` 先归档——它已于 2026-12-23 归档。本 change 的 MODIFIED 以归档后的 living 现行正文为底稿。

## 1. 配置与时刻模型

- [x] 1.1 `CronTask` 增加可选 `every_hours: Option<u16>`；单条校验加字段口径（整数 1..=23，非法丢弃 + `field = every_hours`，
      与 `at` 同口径）；ts-rs 重导出 `src/bindings/**`
- [x] 1.2 应触发时刻集合派生函数（以 `at` 为相位、`at + k × every_hours` 的连续均匀网格，跨日连续）与 `latest_due_moment`
      （满足 `last_fired < f ≤ now` 且 weekday ∈ `days` 的最晚一个 `f`）；`decide` / `next_fire` / `plan_reload` 种子全部改用它，
      不各写一份
- [x] 1.3 单测：每日任务退化为单时刻、`every_hours=1` 逐整点、跨日连续网格（`at=22:00,every_hours=4` 落在 02:00/06:00/…）、
      `days` 过滤、`latest_due_moment` 的未到点 / 已过点 / 跨日取最晚一个
- [x] 1.4 `every_hours` 非法形态（`0` / 负数 / `2.5` / `24` / 非整数）在装载期与 `cron_task_create` 两侧各丢项 + 同一文案
      （反向必红：`every_hours=24` 判红、`23` 判绿）——变异「上界放宽到 24」后两条用例转红，读数见实现报告

## 2. 去重状态升版

- [x] 2.1 `CronTaskRecord.last_fired` 改时刻键 `YYYY-MM-DD HH:MM`；`STATE_VERSION` 升 2；`mark_fired` 收时刻串
- [x] 2.2 `load_state` 保持「版本不符 ⇒ 无状态 + warning」：旧档（version 1）自动落入该分支，零迁移代码；单测断言旧档读作
      无状态且 warning 含版本不符文案（反向必红：改 version 为 2 时该 warning 消失）——变异「旧档 version 改成 2」后用例转红
- [x] 2.3 `plan_reload` 种子 / 恢复种子改为 `latest_due_moment`：注册/恢复时已过点把「现在及之前的所有应触发时刻」视为
      已播种（写最晚一个 ≤ 现在的时刻），未过点不写；单测覆盖小时级注册种子（15:30 注册 `at=09:00,every_hours=1` ⇒ 种子 15:00）

## 3. 触达与重载口径

- [x] 3.1 `decide` 收窄为 `NotDue` / `Fire` 两档；「同一应触发时刻至多一次」「错过多个只补最晚一个（跨日也如此）」
      由 `latest_due_moment` 自然成立，单测钉死（含错过 6 个时刻只补第 6 个、跨日只补最晚一个）
- [x] 3.2 「三档触达策略」的「当日已触发」口径改「该时刻已触发」；「同一本地日期内不自动重试」改「同一应触发时刻内」；
      单测断言失败后下一时刻照常派发（skip 去重与投递退避的键同步由日期改为应触发时刻）

## 4. 运行记录与 token 成本

- [x] 4.1 `RunRecord` 加可选 `usage {input_tokens, output_tokens}` 与 `missed`；运行终态回执由 lib.rs 读会话用量差（`new` 取
      总量、`dedicated` 取相对上次终态的增量）；`notified` / 未到模型即失败缺省；写者仍只有守护线程
      ——实现口径：用量累加器按**运行**新建（每轮往返与压缩调用累加进本次运行），终态时交给守护线程写进运行记录；
      `new` 会话即会话总量，`dedicated` 会话跨次累计时天然只记本次增量，不重复计数
- [x] 4.2 只读查询派生「今日 token 用量」（当日记录求和）与运行记录回显 `usage`/`missed`，不另存累计字段；
      `cron_task_list` 回执加这两项
- [x] 4.3 单测：`usage` 落盘与缺省、`dedicated` 取差不重复计数、今日求和、`missed` 只在 scheduled 且 >0 时落盘、损坏文件读作
      空记录（反向必红：把 `usage` 移到 `notified` 记录上判红）——变异「notified 记录写 usage」后用例转红

## 5. 前端：列表小时级与 token

- [x] 5.1 任务列表行：小时级调度摘要「每 N 小时（自 HH:MM 起）」、今日 token 用量列、展开记录的每次用量与「补跑，错过 N 次」
- [x] 5.2 文案表新增（中 / 英）：调度摘要、今日 token 用量、「补跑，错过 N 次」（D1467–D1470，另加单次用量 D1470）
- [x] 5.3 视觉场景（断言先行）：小时级摘要、今日 token 列、补跑标记、560 / 700 / 1200 宽 modeline 无溢出；基线 `--update`
      前截图交 Alex 过目
      —— 2026-12-23 完成：结构断言在 `tests/visual/scenes/cron-modeline.spec.ts`（小时级调度摘要、今日 token 用量、补跑标记与
      单次用量、三种宽度下 modeline 与面板均无横向溢出、成本读数分段不换行）；Alex 过目重拍截图后回复「基线通过。」，像素基线
      已补（三种宽度 × modeline / 面板共 6 张，提交 `7b7ac1b7`；既有 11 张逐字节未动，评审终核 clean）

## 6. AI 入口

- [x] 6.1 `cron_task_create` 加可选 `every_hours`；工具说明与「定时任务」固定段加「每小时 / 每隔几小时用 `every_hours`」；
      `cron_task_list` 回执加 `every_hours` / 今日 token 用量
- [x] 6.2 重新生成 `lumir` skill（`scripts/gen-lumir-skill.mjs`）并 `--check`；固定段正文与 `cron-reference.md` 同步

## 7. 验收

- [x] 7.1 新增或更新验收场景：小时级到点触发、错过多次只补最晚一个（含跨日）、注册/恢复种子为最晚一个 ≤ 现在的时刻、
      今日 token 求和与列表回显；
      场景文件随实现同 PR
      —— 新增 1329 / 1330 / 1331 三条；「含跨日」只在单测层钉死（真机上跨日要等一天），场景正文已写明这条边界
- [x] 7.2 回扫既有「当日去重」相关场景的期望（当日 → 应触发时刻），逐条改准（169 / 174 / 207 / 208）
- [x] 7.3 `scripts/gate.sh all` 全绿；`node scripts/acceptance/run.mjs` 新场景 PASS；冷启动读数对照 <300ms 未退化
      —— 2026-12-23：`gate.sh all` → `GATE RESULT: 26/27 PASS（SKIP 0，沿用 1）`（退出码 1），唯一 FAIL 是既有 resident-memory
      超阈（269.28MB vs 门禁阈值 250MB），Alex 裁决按既有红灯处理；真机 1329 / 1330 / 1331 PASS（12:40）；冷启动 median 142.65ms
- [x] 7.4 在 `proposal.md` 节点 2 块记录归档前五要件读数

## 8. 验证

- [x] 8.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（37 passed, 0 failed）
- [x] 8.2 新增 / 修改的断言逐条做**反向必红**实测（见 1.4 / 2.2 / 4.3），两次读数记进证据
- [x] 8.3 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS /
      archived），失败项按「失败与 finding 归类」四类归因
