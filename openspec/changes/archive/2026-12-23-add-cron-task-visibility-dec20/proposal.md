# Proposal: cron 任务可见——modeline 指示器、任务列表、运行记录与人话名称

- Change ID: add-cron-task-visibility-dec20
- 日期: 2026-12-20
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 上位决策: [ADR 0015](../../../../docs/adr/0015-cron-task-delegation.md) 第 8、9 条；落地拆分第 1 项

> **裁决留痕（2026-12-20，Alex 逐字）**
>
> 「1到6按推荐，第7同意改为直接切断」
>
> 落法：「需要裁决的事项」第 1–6 条采纳推荐默认值，spec 增量按推荐写就、无需改动；第 7 点（无名称任务的兼容层）改为直接切断：`name` 在配置与工具两侧一律必填，不保留回落到 `id` 的路径，存量无名任务在实现时一次性迁移（见 tasks 1.5）。

> **裁决留痕（2026-12-21，v2 面板改版）**
>
> Alex 对 v1 的任务面板不满意（像配置表、机器语言、9 颗同权重按钮），按用户问题重做原型后确认方向 A「今日动态」。
> 落法：指示钮只显示时钟图标（失败加红色数字、待处理提醒加空心环、全部正常只有图标、无任务整颗隐藏）；面板改为
> 「标题 + 一句汇总 / 等你处理 / 今天时间线 / 接下来 / 近 7 天 / 全部任务（行尾菜单）」；失败详情给时间、卡在哪一步、
> 原因、已重试几次与两个动作；三种触达方式统一为「到点先提醒你 / 跑完通知你 / 跑完不提醒你」；没有任务时不显示
> 任何入口（无空态面板、无命令）；「现在写」是原型演示标签，实现里待处理提醒的主动作是「现在运行」（等同点击那条
> 通知）。未裁决的取舍按「可自决清单」处理并在 design §5 记录。

## 先看这里

现在设好的定时任务在界面上看不到：任务只存在于配置文件里，自动运行的结果只躺在会话历史里，通知标题是任务 `id`，看到时要想一会才明白。本 change 让任务成为看得见、管得了的东西：

- modeline 右段常驻一个 cron 指示钮，只显示时钟图标：今天有尚未解决的失败时加红色数字，有等你处理的提醒时加空心环，全部正常只有图标；没有任务时整颗隐藏。
- 点开是「今日动态」面板：标题加一句汇总、「等你处理」、「今天」时间线（每行一个结果与一个主动作）、「接下来」、「近 7 天」按天汇总、「全部任务」（暂停 / 恢复、立即运行、打开会话收在行尾菜单里）。
- 失败可以「看原因」（时间、卡在哪一步、原因、已重试几次）并「再试一次」；待处理的提醒可以「现在运行」（等同点击那条通知）。
- 任务有给人看的名称，用作通知标题和面板里的任务名；经对话新建任务时，agent 先起草几个候选名称让你选。

## Why

ADR 0015 的诊断：cron 的触发机制合格，缺的是任务与运行记录这一层可见面。现场证据是 Alex 提需求时把已经存在的「自动运行」（`run-then-notify` / `silent-run`）当成缺失功能，以及通知标题为 `id` 造成的理解延迟。外部对照（Claude Code Desktop、ChatGPT / Codex 计划任务）都有独立的任务页面与运行记录，见 ADR 0015 Context。

## What Changes

逐条对应 `specs/cron/spec.md` 的增量：

1. **任务名称**（MODIFIED「通用定时任务机制」「任务定义与配置校验」「通知的投递与点击唤起」）：任务新增必填 `name`，trim 后非空、无换行、不超过 40 字符；通知标题与列表标题用 `name`。配置装载遇到缺 `name` 的任务按非法项丢弃并给人话 warning，提示补名称。
2. **对话注册带名称**（MODIFIED「对话式任务注册」「定时任务能力告知与外部调度器禁令」）：`cron_task_create` 的 `name` 必填；模型在调用前先起草 2–3 个候选名称请用户选。候选与选择在对话里完成，不新增界面。
3. **暂停**（ADDED「任务暂停」，MODIFIED「运行时定时守护」）：任务新增可选 `paused`，存在配置里。暂停的任务不派发；恢复时若当日已过点，写当日种子、当日不补触发。新增工具 `cron_task_pause`。
4. **立即运行**（ADDED「立即运行」）：不论触达档，一律在交互会话槽位运行，用户能看见过程；不读写 `last_fired`，不影响当日定时触发；已有在途运行时只打开该会话。
5. **运行记录**（ADDED「运行记录」）：`cron-state.json` 新增 `runs` 段，每任务最近 10 条，只含开始时间、来源、终态、会话标识；`notify-then-run` 的「已提醒、未点击」也记一条。写者仍只有守护线程。
6. **modeline 指示钮与任务面板**（ADDED「modeline cron 指示器与任务面板」）：指示钮只显示时钟图标，按今天两个计数
   （未解决的失败 / 待处理的提醒）呈现红色数字、空心环或只有图标；面板是「标题 + 一句汇总 / 等你处理 / 今天时间线 /
   接下来 / 近 7 天 / 全部任务（行尾菜单）」；失败详情给时间、卡在哪一步、原因、已重试几次与「再试一次」「打开会话看过程」；
   没有任务时不显示任何入口。浮层沿用栏宽浮层的非模态焦点纪律；数据只来自配置与 `cron-state.json`，前端不另存。
7. **失败归类与两个动作**（MODIFIED「运行记录」「立即运行」）：运行记录新增失败归类（闭集合码，不记错误码原文）与
   「由再试一次发起」标记；「再试一次」与「立即运行」同一段发起实现；「现在运行」走点击到点通知的同一段处置。

## 依赖

本 change **依赖在途 change `add-cron-notification-relaunch` 先归档**。该 change 的非目标写了「不改通知内容：标题（任务 id）……逐字不变」，并 MODIFIED 了「通知的投递与点击唤起」。本 change 对该 requirement 的 MODIFIED 以它的增量文本（`openspec/changes/add-cron-notification-relaunch/specs/cron/spec.md` 第 189 行起）为底稿，只改标题两处。它归档前本 change 不进入实现；它在收尾期若再改该段，本 change 的 MODIFIED 需按新文本重做。

另一处交叠：在途 change 也 MODIFIED 了「触发去重状态与持久化」（加通知台账）。本 change 不改该 requirement，`runs` 段以 ADDED「运行记录」单独定义，避免两份 MODIFIED 叠在同一段上。

## 存量任务：一次迁干净，不留兼容层

按仓库「变更默认直接切断」纪律，`name` 两侧一律必填，不保留回落到 `id` 的路径。用户配置里已有的无名任务在实现时做一次性迁移：agent 为每条无名任务起草名称，经用户确认后写入配置（tasks 1.5）。迁移完成前升级会让这些任务被装载期丢弃，所以迁移必须与实现同批完成、先于用户日常使用的版本发布。

## Non-goals

- 小时级调度、跨 vault 后台运行、脚本执行者、点击后打开文件并定位：ADR 0015 拆分第 2–4 项，各自另立 change。
- 在界面上新建或编辑任务：仍经对话或手改配置。列表只读加三个操作（暂停 / 恢复、立即运行、打开会话）。
- 删除任务的界面入口：仍经 `cron_task_remove` 或手改配置。
- 运行记录的长期历史与检索：只保留每任务最近 10 条。
- 通知正文、权限流程、三档触达策略的语义：不变。
- token 用量展示：ADR 0015 提到 agent 任务成本需在列表里可见，归入拆分第 2 项（小时级才使成本成为问题）。

## 需要裁决的事项（附推荐默认值，spec 增量按推荐写就）

1. **立即运行落在哪**：推荐「一律在交互会话槽位，用户看着跑」。理由：点按钮的人就在场，看得见过程最直观；且复用点击通知的发起实现。备选：按任务的 `delivery` 档运行（`silent-run` 在后台跑），代价是点了按钮看不到任何动静。
2. **立即运行与当日去重**：推荐「不读写 `last_fired`」，手动运行不吃掉当天的定时触发。备选：手动运行视为当日已触发，代价是上午试跑一次，晚上就不提醒了。
3. **过点恢复**：推荐「写当日种子、当日不补触发」，与注册时已过点的既有规则一致。备选：恢复后立即补触发，代价是恢复动作会立刻弹通知或开跑。
4. **运行记录条数**：推荐每任务 10 条。备选：只留最近 1 条（实现最小，但看不到「连续几天失败」）。
5. **暂停是否给模型**：推荐新增 `cron_task_pause`，否则模型只能用删除 + 新建模拟暂停，会丢掉运行记录。备选：只在界面上提供暂停。
6. **「已提醒、未点击」是否进运行记录**：推荐进，终态 `notified`。这正是「设了就看不到」的盲区。备选：只记真正发生的运行。

## Impact

- 影响的 specs：`cron`（4 个 ADDED + 6 个 MODIFIED）。
- 影响的代码：`src-tauri/src/cron.rs`（`name` / `paused` 校验、判定加暂停条件、`runs` 写入、立即运行入口、列表读出）、`src-tauri/src/config.rs`、`src-tauri/src/harness/tools.rs`（`name` 参数、`cron_task_pause`、`list` 回执扩展）、`src-tauri/src/lib.rs`（列表与操作的 IPC 命令）、前端 modeline 与新浮层、`src/bindings/**`（ts-rs 重导出）、文案表、`lumir` skill 重新生成。
- 验收面：视觉门禁新增 modeline 指示钮与列表浮层场景；真机验收新增列表操作场景；既有 169 / 170 / 171 / 213 回扫通知标题期望。
- 关联约束：冷启动 <300ms（列表数据懒读，不进启动路径）；不改写源文件铁律不受影响（本 change 不碰 vault）。

## 节点 2：归档记录（实现完成后填写）

### 归档前 — 2026-12-23：

1. **方案已批准**：节点 1 两条裁决留痕见本文开头（2026-12-20 Alex 逐字「1到6按推荐，第7同意改为直接切断」；2026-12-21 确认 v2 面板方向 A「今日动态」）。实现期没有静默扩 scope：v2 改版是 Alex 确认原型后的照章落地，其余取舍按「可自决清单」记在 design §5。
2. **独立 reviewer**：非作者独立评审结论 clean / merge，绑定 tip `f1203efc`（合入 master 为 `1680614b`）；首轮 4 条 P3 全部修复，增量复评 clean。该 tip 之后，本 change 的实现文件被后续各自独立评审过的 change 改动过：`113c5e2b`（「近 7 天」口径）、`a7333512`（被拒提示）、`d5c4eeae`（被拒提示档位修复）。
3. **tasks 完成**：28 项全勾。6.3 的 `gate.sh all` 一项按 Alex 2026-12-23 裁决按既有红灯处理（见第 4 条），冷启动读数未退化；6.4 即本块。
4. **门禁与真机**：machine —— 评审在 tip 上复跑 `scripts/gate.sh quick` → `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`、`scripts/gate.sh visual` → `GATE RESULT: 20/20 PASS（SKIP 0，沿用 0）`（退出码均为 0）。最终树 `7d2a873e` 上 `scripts/gate.sh all` → `GATE RESULT: 26/27 PASS（SKIP 0，沿用 0）`，唯一 FAIL 是 `perf-thresholds` 的 resident-memory（269.27MB vs 门禁阈值 250MB）；该失败在 master 上已存在（`917698c7` 同日实测 267.47MB；主仓 `.local/perf/gate-status.json` 2026-12-03 记录 266.91MB 已 fail），机器空闲时测得。Alex 2026-12-23 裁决按既有红灯处理（原话「1。」）。冷启动 median 150.00ms（合同 <300ms）。证据 `.local/reports/gate-all-2026-12-23/`（git 外，可 `ls`）。native —— 验收场景 1321 PASS（2026-12-22 11:32，10.5s），证据 `.local/acceptance/2026-12-22/1321-cron-list-panel/`。
5. **规格对账（归档前读数）**：`bash scripts/docs-check.sh` PASS（含 `scripts/openspec-archive-check.mjs` 门禁模式）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 38 passed, 0 failed (38 items)`；归档跟踪队列有且仅有一条本 change 的条目。

### 归档后 — 2026-12-23：

- 归档提交：`40054ae8`；归档目录 `openspec/changes/archive/2026-12-23-add-cron-task-visibility-dec20/`，并入后的 living spec `openspec/specs/cron/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs add-cron-task-visibility-dec20`）：`Task status: ✓ Complete`；`cron: update`（`+ 4 added`、`~ 6 modified`）；`Totals: + 4, ~ 6, - 0, → 0`；`Change 'add-cron-task-visibility-dec20' archived as '2026-12-23-add-cron-task-visibility-dec20'.`。包装器退出码 1 的原因是归档后仓内相对链接门禁仍红（`add-cron-cross-vault-run-dec21/proposal.md` 指向本 change 的依赖链接未更新）；修链后复跑 `scripts/openspec-links.sh` → `openspec-links: PASS（校验 792 条相对链接，全部可达）`。
- 修链读数：`归档后修链 1 处（扫过 4 篇 Markdown / 1 条相对链接）`（本 proposal 的 ADR 0015 链接）；另手工修 1 处：cross-vault 提案的依赖链接改指归档目录。
- lumir skill 读数：`openspec-archive: lumir skill 无变化`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-23-add-cron-task-visibility-dec20：6 条 MODIFIED，对比 98 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-23）。
- 依赖交接：以本 change 的 delta 版本为基的在途 change（`add-cron-run-landing-dec22`、`add-cron-hourly-schedule-dec21`、`add-cron-cross-vault-run-dec21`、`add-cron-script-executor-dec22`）需按归档后的 living 文本重做各自对 `cron` 的 MODIFIED 段；按流程跑 validate / docs-check 核对（见批次收尾）。
