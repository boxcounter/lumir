# Proposal: cron 小时级调度——按应触发时刻去重、只补最近一次、token 成本可见

- Change ID: add-cron-hourly-schedule-dec21
- 日期: 2026-12-21
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: [ADR 0015](../../../../docs/adr/0015-cron-task-delegation.md) 第 6 条；落地拆分第 2 项

> **节点 1 裁决（2026-12-22 17:51，Alex）**：原话「add-cron-hourly-schedule-dec21这个提案我没有异议，采纳」。按现稿采纳，无否决项。

## 先看这里

现在定时任务只有「每天 HH:MM + 可选星期」，一天只能触发一次。ADR 0015 把 cron 从「到点提醒」转为「任务委托」，
第 6 条要求支持小时级：去重从「每个本地日期一次」改为「每个应触发时刻一次」，错过多次只补最近一次。本 change 落地
这一条，并接住从 change 1（`add-cron-task-visibility-dec20`）挪过来的「小时级 agent 任务的 token 成本在任务列表里可见」。

## Why

ADR 0015 Context 的结论：机制本身通用，差距在「调度只有每天一次」。每小时拉外部数据写入 vault 这类任务做不了——
一天 24 次模型调用又使成本不可控、不可见。外部对照（Claude Code Desktop 最小间隔 1 小时、ChatGPT/Codex 付费档每小时
一次）都提供小时级，见 ADR 0015。

本 change 不引入 cron 表达式、秒级或任意间隔：小时级由 `at`（相位与分钟对齐）+ `every_hours`（整小时间隔）表达，
这是「每个应触发时刻去重」能干净落地的**最小**调度扩展。

## What Changes

逐条对应 `specs/cron/spec.md` 的增量（11 个 MODIFIED + 1 个 ADDED）：

1. **任务形状加 `every_hours`**（MODIFIED「通用定时任务机制」）：`{id, name, vault, at, days?, every_hours?, prompt, …}`；
   `every_hours` 只表达「以 `at` 为相位、每隔整数小时」，机制 MUST NOT 从中解析任何任务知识。
2. **判定与去重改为「每个应触发时刻一次」**（MODIFIED「运行时定时守护」「拉取式兜底与判定函数共享」）：应触发时刻集合 =
   以 `at` 为相位、每隔 `every_hours` 小时的连续均匀网格（`at + k × every_hours` 小时，跨日连续）；同一时刻至多触发一次；
   错过多个时刻只补最晚一个，被跳过的更早时刻不回补。
3. **去重状态改为时刻粒度 + schema 升版**（MODIFIED「触发去重状态与持久化」）：`last_fired` 从 `YYYY-MM-DD` 改为
   `YYYY-MM-DD HH:MM`，schema 版本 1→2；旧档按版本不符视为无状态（最多重复触发一次），不做迁移。`last_fired` 语义改为
   「最近一次已派发或已播种的应触发时刻」；种子把「现在及之前的所有应触发时刻」视为已播种，统一适用于注册与恢复
   （含「任务暂停」的恢复）。
4. **配置校验与工具参数**（MODIFIED「任务定义与配置校验」「对话式任务注册」）：`every_hours` 可选，整数 1..=23，非法丢弃；
   `cron_task_create` 加 `every_hours`；`list` 回执与诊断事件带 `every_hours`。
5. **触达策略的「当日」口径改为「应触发时刻」**（MODIFIED「三档触达策略」）：「记录当日已触发」→「记录该时刻已触发」，
   「同一本地日期内不自动重试」→「同一应触发时刻内不自动重试」。
6. **注册 / 恢复种子改为时刻粒度**（MODIFIED「运行时任务集重载」）：注册时已过点写「最近一个已过点的应触发时刻」种子。
7. **token 成本与错过留痕**（MODIFIED「运行记录」+ MODIFIED「modeline cron 指示器与任务面板」+ ADDED「运行成本与错过留痕」）：
   运行记录加 `usage`（input/output tokens）与 `missed`（只补最近一次时被跳过的时刻数）——落成对「运行记录」的 MODIFIED；
   列表每行显示「今日 token 用量」、展开记录显示每次用量与「补跑，错过 N 次」、小时级任务调度摘要显示「每 N 小时」——
   落成对「modeline cron 指示器与任务面板」的 MODIFIED；ADDED「运行成本与错过留痕」只留 living 里没有的那条规则
   （今日 token 用量由当日记录求和派生、MUST NOT 另存累计字段）。见「依赖」。
8. **能力告知**（MODIFIED「定时任务能力告知与外部调度器禁令」）：告知「每小时 / 每隔几小时」用 `every_hours` 表达，禁令不变。

## 依赖


本 change 是 ADR 0015 落地拆分的**第 2 项**；第 1 项 `add-cron-task-visibility-dec20` 已于 2026-12-23 归档。
第 1 项 MODIFIED 了「通用定时任务机制」「运行时定时守护」「任务定义与配置校验」「对话式任务注册」「定时任务能力告知」，
本 change 对它们五个的 MODIFIED 以归档后的 living 现行正文为底稿（正文已按归档后的 living 核对）；对「运行记录」与
「modeline cron 指示器与任务面板」的两条 MODIFIED 以 `add-cron-run-landing-dec22` 归档后的 living 为基（含它并入的落地目标段、
「带落地目标的运行行」段与两条 Scenario），正文已按该 living 重做。此后若又有 change 改这些 requirement 并归档，本 change 的
MODIFIED 需按新文本重做。

**对第 1 项 ADDED 的 requirement 的处理**：第 1 项 ADDED 了「任务暂停」「立即运行」「运行记录」「modeline cron 指示器与
任务面板」，四条都已随它归档进 living spec。起草时的门禁约束（`docs-check.sh` 的归档对账门禁拒绝「MODIFIED 指向尚未并入
living 的 requirement」）已解除，本 change 的 token 成本 / 错过留痕 / 列表展示已按归档后的 living 改写成对「运行记录」与
「modeline cron 指示器与任务面板」的两条 MODIFIED（正文 = 现行正文 + 本 change 的改动），ADDED「运行成本与错过留痕」只留
living 里没有的派生规则。「任务暂停」「立即运行」里的「当日种子 / 当日的定时触发」字样不逐字改写，按「触发去重状态与持久化」
的种子新定义（最近一个已过点的应触发时刻）理解。
跨 vault 后台运行（第 3 项）、脚本执行者与落地动作（第 4 项）不在本 change；本 change 的「目标 vault 未打开时延后」语义
沿用现状，留给第 3 项改写。

**归档顺序（有序链，串行）**：add-cron-run-landing-dec22 → add-cron-hourly-schedule-dec21 → add-cron-cross-vault-run-dec21 → add-cron-script-executor-dec22；后一环归档前按前一环归档后的 living 重做底稿。本 change 在这条链里排第 2：
`add-cron-run-landing-dec22` 已于 2026-12-23 归档（提交 f1f2bf86），本 change 对「运行记录」「modeline cron 指示器与任务面板」
「对话式任务注册」的 MODIFIED 已按含落地内容的 living 重做底稿。

## Non-goals

- cron 表达式、秒级触发、分钟级触发、非整小时的任意间隔（`every 90 分钟`、`every 2.5 小时`）。
- 跨 vault 后台运行：目标 vault 未打开时仍延后（ADR 0015 拆分第 3 项，另立 change）。
- 脚本执行者：本 change 所有任务仍是 agent 任务；token 字段为未来脚本任务留空（缺省）。
- 落地动作（点击后打开文件定位）：ADR 0015 拆分第 4 项。
- 任务列表里新建 / 编辑 / 删除任务的界面入口：仍经对话或手改配置（沿用第 1 项的只读列表 + 三操作）。
- 运行记录的长期历史与检索：仍只保留每任务最近 10 条。
- 通知正文、权限流程、三档触达策略的**行为**语义：除「当日 → 时刻」口径外不变。
- 任务名称、暂停、立即运行、运行记录本身：这些是第 1 项的产物，本 change 只在其上叠「小时级」与「token 成本」。

## 需要裁决的事项（附推荐默认值，spec 增量按推荐写就）

> **代裁留痕（编排方代裁，非 Alex 逐条批准）**：Alex 在本会话提出小时级需求并说「请你安排」，以下四项由编排方按各自推荐
> 代裁，不是 Alex 逐条看过后批准的。Alex 在节点 1 可否决其中任一条；否决哪条，实现前改哪条的 spec 增量即可。

1. **小时级怎么表达**：推荐「`at` 作相位与分钟对齐 + `every_hours: N`（整小时，1..=23）」，缺省 `every_hours` = 每日
   一次（只有 `at`），向后兼容现有任务。得到：字段最少、校验与下一次触发计算最简单、`days`/`paused`/立即运行/种子全部直接
   复用。代价：表达不了「09:00、12:30、18:00」这类不规则多时刻——那正是不引入 cron 表达式的边界，由多条任务表达。
   备选「`times: ["09:00", …]` 一天多个时刻列表」：得到任意不规则时刻；代价是与 `at` 并存要定冲突规则、`at` 退化为锚点
   噪音、「每小时」要模型枚举 24 个字符串、校验与去重键都要列表成员判断，实质是向 cron 表达式滑半步。
2. **旧 cron-state.json 怎么过渡**：推荐「按『变更默认直接切断』升 schema 版本 1→2、旧档视为无状态、不做迁移」。
   得到：零迁移代码、`load_state` 保持配置无关。代价：升级当天，旧档已记为「当日已触发」的任务最多按新判据再触发一次
   （最近一个已过点的应触发时刻，不是 24 次）；随后恢复正常。备选「把日期种子换算成时刻做一次性迁移」：能省掉这一次重复
   触发，但要求 `load_state` 读配置（耦合），且旧值只有日期粒度、无法唯一确定当时触发的是哪个时刻（对小时级任务根本无法
   换算），收益仅一次触发。
3. **只补最晚一个时被跳过的时刻要不要留痕**：推荐「留痕——运行记录加 `missed`（被跳过的时刻数），列表显示『补跑，错过 N 次』」。
   得到：用户能看到漏了多少次，这正是 ADR 0015 说的「需要连续数据的任务由脚本自行补抓」的判断输入。代价：运行记录多一个
   可选字段、列表多一句文案。备选「不留痕」：状态与列表都最简，但用户对漏跑频率无感、无从决定要不要配脚本补抓。
4. **token 成本在列表里显示什么粒度**：推荐「运行记录存每次用量（`usage`），列表每行显示**今日累计**，展开记录显示每次」。
   得到：直接回答「每小时任务一天 24 次调用花了多少」的成本顾虑；每次用量仍可按记录看。代价：前端多做一次当日求和（后端
   派生，不落盘）。备选「只显示最近一次用量」：实现最简，但看不到一天的累计成本，对小时级任务没有意义。

> **补充边界（连续网格后新出现）**：`every_hours` 不整除 24（如 5、7、9、10、11）时，连续网格的每日触发时刻会逐日漂移
> （`at=00:00`、`every_hours=5` ⇒ 次日 05:00、再次日 10:00…）；常见取值 1/2/3/4/6/8/12 都整除 24、每日时刻固定。
> **已考虑「收紧到整除 24 的取值」，决定不采纳**：理由——「每隔 N 小时」的字面语义就是漂移的；常见取值 1/2/3/4/6/8/12
> 每天固定，5/7/9/10/11 漂移是用户主动选的结果；列表与通知里显示的「下一次触发时刻」足以让人知道下次何时。本 spec 保持
> `every_hours` 为 1..=23 任意整数；Alex 可在节点 1 否决。

## Impact

- 影响的 specs：`cron`（11 个 MODIFIED + 1 个 ADDED，无 REMOVED）。
- 影响的代码：`src-tauri/src/cron.rs`（`every_hours` 解析与校验、应触发时刻计算、`decide`/`next_fire`/`plan_reload` 改时刻
  粒度、`last_fired` 改时刻键、`runs` 加 `usage`/`missed`、schema 升 2）、`src-tauri/src/config.rs`（`CronTask.every_hours`）、
  `src-tauri/src/harness/tools.rs`（`cron_task_create` 加 `every_hours`、`list` 回执加 token 用量）、`src-tauri/src/lib.rs`
  （运行终态回执捕获会话 usage 差值）、前端 modeline 列表（调度摘要 + 今日 token + 补跑标记）、`src/bindings/**`（ts-rs 重导出）、
  文案表、`lumir` skill 重新生成。
- 验收面：视觉门禁新增「小时级调度摘要 + 今日 token + 补跑标记」场景；真机验收新增「小时级触发 / 只补最近一次 / 今日 token
  求和」场景；既有通知标题场景的回扫由第 1 项承担，本 change 回扫「当日去重 → 时刻去重」相关既有场景期望。
- 关联约束：冷启动 <300ms（应触发时刻集合懒算，不进启动路径）；不改写源文件铁律不受影响（本 change 不碰 vault）；
  变更默认直接切断（schema 升版不做迁移）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现分支 `impl-cron-hourly-dec22` 合入 master `dd83780f`（像素基线 `7b7ac1b7`）；tasks 全部勾选 |
| released | 不适用 | 本批不打包 |
| machine PASS | 是（`all` 档一项既有红灯，见归档前第 4 条） | 读数见归档前第 4 条；证据 `.local/reports/gate-all-2026-12-23/` |
| native PASS | 是 | 1329 / 1330 / 1331 PASS（2026-12-23 12:40，机器驱动、无人工点击）；证据 `.local/acceptance/2026-12-23/` |
| archived | 是 | 归档提交 `cd158d82` + `--archived` PASS（见归档后段） |

### 归档前 — 2026-12-23：

1. **方案已批准**：Alex 2026-12-22 原话「add-cron-hourly-schedule-dec21这个提案我没有异议，采纳」。实现期没有静默扩 scope：验收场景 1331 的真机首跑修正（点完「立即运行」面板仍开着）是场景缺陷修正。
2. **独立 reviewer**：非作者独立评审两轮——首轮 revise（文案 D1465 / D1466 与验收项 1327 / 1328 与并行分支撞号、规格两处 Scenario 前提没写全），修复后第二轮 merge（绑定 `45bad526`）；评审之后的两个提交经同一评审终核 clean（绑定 `7b7ac1b7`：规格措辞一行按评审自己的 P3 建议、6 张新增像素基线且既有 11 张逐字节未动）。落地归档后的 delta 底稿重做另由独立文档层评审核对（见该轮评审记录）。
3. **tasks 完成**：全部勾选。5.3 的像素基线经 Alex 过目后补上；7.3 的 `gate.sh all` 一项按 Alex 2026-12-23 裁决按既有红灯处理。
4. **门禁与真机**：machine —— `scripts/gate.sh quick` → `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`、`scripts/gate.sh visual` → `GATE RESULT: 20/20 PASS（SKIP 0，沿用 0）`（`45bad526`，退出码均为 0）。最终树 `4b341260` 上 `scripts/gate.sh all` → `GATE RESULT: 26/27 PASS（SKIP 0，沿用 1）`（退出码 1；沿用 1 = visual-regression，构建输入未变），唯一 FAIL 是 `perf-thresholds` 的 resident-memory（269.28MB vs 门禁阈值 250MB）；该失败在 master 上已存在（`917698c7` 同日实测 267.47MB；主仓 `.local/perf/gate-status.json` 2026-12-03 记录 266.91MB 已 fail）。Alex 2026-12-23 裁决按既有红灯处理（原话「1。」）。冷启动 median 142.65ms（合同 <300ms）。证据 `.local/reports/gate-all-2026-12-23/`（git 外，可 `ls`）。native —— 1329 PASS（71.5s）、1330 PASS（65.6s）、1331 PASS（54.9s），2026-12-23 12:40；证据 `.local/acceptance/2026-12-23/`。
5. **规格对账（归档前读数）**：`bash scripts/docs-check.sh` PASS（含 `scripts/openspec-archive-check.mjs` 门禁模式）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`；归档跟踪队列有且仅有一条本 change 的条目。

### 归档后 — 2026-12-23：

- 归档提交：`cd158d82`；归档目录 `openspec/changes/archive/2026-12-23-add-cron-hourly-schedule-dec21/`，并入后的 living spec `openspec/specs/cron/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs add-cron-hourly-schedule-dec21`，exit 0）：`cron: update`（`+ 1 added`、`~ 11 modified`）；`Totals: + 1, ~ 11, - 0, → 0`；`Change 'add-cron-hourly-schedule-dec21' archived as '2026-12-23-add-cron-hourly-schedule-dec21'.`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 1 处（扫过 4 篇 Markdown / 1 条相对链接）`。
- lumir skill 读数：`openspec-archive: lumir skill 无变化`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-23-add-cron-hourly-schedule-dec21：11 条 MODIFIED，对比 191 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-23）。
- 依赖交接：链上后两环 `add-cron-cross-vault-run-dec21` → `add-cron-script-executor-dec22` 对 `cron` 的 MODIFIED（运行记录 / modeline cron 指示器与任务面板 / 对话式任务注册等）需按归档后的 living 文本重做底稿。
