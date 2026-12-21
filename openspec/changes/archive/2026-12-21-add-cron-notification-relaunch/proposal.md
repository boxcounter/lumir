# Proposal: 支持「应用退出后点击通知」——常驻通知 delegate + 通知台账 + 无主响应恢复

- Change ID: add-cron-notification-relaunch
- 日期: 2026-10-28
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-10-28，Alex 逐字）**
>
> 「理解了，那我对『进程退出后点击旧通知的诊断』没有异议，请你安排处理。」
>
> 该句话在三条候选里的落法：**A 支持进程退出后的旧通知点击**已被选定；**C 改成到点静默运行**
> 明确不选；**B 放弃跨进程点击**不作方向。本 change 只做 A，触点不改触达策略本身
> （`notify-then-run` 仍是「到点先通知、点击才运行」）。
>
> **诊断依据**：`.local/reports/m752-cron-click-diagnosis.md`（M752 现场读数 + crate 源码机制）。

## Why

**事故形态**：`notify-then-run` 任务到点投递了「到点」通知，用户在应用**已退出**后点它——系统把
应用拉起来了，但没有任何运行发生。诊断报告的读数（非敏感字段）：2026-10-27 投递
`cron_notified{kind: trigger}` 之后，点击时所在的进程日志里**零 `cron_click` 行**，而 08:51 有一次
新进程启动；对照 2026-10-26 同一任务（投递与点击都落在同一进程内）链路完整
（`cron_click → cron_run_started → cron_run_finished`）。用户可见的后果是「点了通知，只弹出一个空
窗口」。

**机制成因（读源码坐实，非推测）**：

- 点击响应按 request id 查一张**进程内**映射（`mac-usernotifications 0.3.1` 的
  `delegate.rs`：`HashMap<request_id, oneshot::Sender>`），查不到只打一条 debug 日志然后丢弃——
  响应通道的生命周期就是进程生命周期。
- 该映射与 delegate 的安装都是**库内私有**（`register_response_sender` / `install` 均为
  `pub(crate)`），外部无法补挂「无主响应」的接收者；delegate 本身还只在首次 UN 调用时**懒装**。
- 平台合同：Apple 要求 delegate 在应用**完成启动之前**设好，否则「导致应用被启动的通知」响应会
  丢；用户点击动作时系统会**在后台拉起应用并调用 delegate**（[UNUserNotificationCenter.delegate](https://developer.apple.com/documentation/usernotifications/unusernotificationcenter/delegate)、
  [Handling notifications and notification-related actions](https://developer.apple.com/documentation/usernotifications/handling-notifications-and-notification-related-actions)）。
  换句话说：系统已经按预期把我们拉起来了，**丢的是我们这一侧没有接收方**。

**合同缺口**：living spec 的「通知的投递与点击唤起」只写到「点击等待随每条通知在投递成功后登记」
——这条口径把「逐条一次性等待」写成了唯一接收通道，于是进程退出后的点击在合同层面**没有位置**；
去重状态也只记 `last_fired` / `session_id`，没有「这条通知是哪次派发」的可核对事实。所以修复不是
补一个 case，而是要把「点击如何被接收、如何被识别、被拒绝时说什么」写成合同。

## What Changes

逐条对应 `specs/cron/spec.md` 的增量：

1. **点击接收模型改为常驻 delegate**（MODIFIED「通知的投递与点击唤起」）：macOS 打包实例的点击由
   进程内**常驻** delegate 接收，不再把「逐条登记一次性等待」当作唯一通道；系统默认动作
   （`UNNotificationDefaultActionIdentifier`）SHALL 在平台层归一为内部 `tap`，dismiss / 自定义
   动作不进处置（这层转换原先由被替换的依赖库承担，自持后必须补上）。`tap` 之外的响应照旧防御性
   忽略。**两条通道交出同一形状的已校验点击上下文**（request id、任务、通知种类、快照会话标识、
   派发日期）并进入同一段处置实现（打开 vault、唤起窗口、发起运行 / 恢复会话）；来源与未就绪策略
   只是附加参数。上下文来源按通道不同而**不互为前提**：进程内通道由投递闭包携带（所有平台，
   **不依赖台账**），跨进程通道由台账校验（仅 macOS 打包实例）。
2. **通知台账**（MODIFIED「触发去重状态与持久化」）：`cron-state.json` 追加 `notices` 段——每条
   已投递通知记 `request id / 任务 / 种类 / 派发本地日期 / 会话标识`。投递端口改为返回 request id
   作为台账键；**两条写入路径各自的原子性判据不同**：到点通知与 `last_fired` 同一次落盘；结果 /
   失败通知在 `finish` 投递成功后与当时的完整状态一次落盘（该路径不写 `last_fired`，台账条目的
   会话标识必须等于同次落盘里 `tasks.<task>.session_id`）。台账是**跨进程点击**「这是不是我们
   发的、发给谁」的唯一核对依据；**同进程点击不以它为前提**——台账写失败只影响跨进程恢复，同进程
   仍由投递点登记的进程内上下文表校验与处置。进程内通道的上下文来自投递时登记的进程内上下文表
   （所有平台，不读台账）。
3. **进程退出后的点击恢复**（ADDED「进程退出后的通知点击恢复」）：启动期 delegate 收下的响应先
   落进程内缓冲（无主响应落点），由守护线程在装载完成后取走；校验通过即进入既有点击流程；
   校验不通过按分类原因拒绝并给人话反馈。
4. **七类语义写死**（同一条 ADDED 的 requirement，逐条带场景）：任务已删除、跨天、重复点击、
   并发点击、界面未就绪、dirty vault、运行失败——每条都写明「发生什么、留什么诊断、用户看到
   什么」。
5. **诊断可判**：`cron_click` 增加 `source` 字段（进程内 / 跨进程恢复），拒绝原因用闭集合小词表
   （`notice_unknown` / `notice_stale` / `task_unknown` / `not_ready` / `focus_failed` /
   `emit_failed`）；dirty vault 与运行失败按既有「运行未落地」回执
   （`cron_run_finished(error=vault_not_open)` 等）收尾，不新造点击级错误码。不记录通知正文、
   prompt、vault 路径。

## Non-goals

- **不做 C（到点静默运行）**：不引入「应用启动即补跑错过的触发」，不改三档触达策略的任何一档。
- **不改通知内容**：标题（任务 id）与正文（到点 / 已完成 / 运行失败）逐字不变，权限流程
  （申请时机、被拒措辞、连续失败提示）不变。
- **不引入系统级守护**：仍是进程内机制；MUST NOT 用 launchd / LaunchAgent / 登录项 / 系统 cron
  让应用在退出期间自己跑起来。
- **不改其它平台**：Linux / Windows 与 macOS dev flavour 维持既有的「逐条等待」通道与已知边界
  （dev 的点击响应路由给 Terminal，本就不可达）。它们**不写台账、不声称跨进程恢复**，但点击上下文
  与处置实现与本 change 共用同一形状——「没有台账」MUST NOT 让既有点击失效。
- **不做通知中心的额外能力**：不做通知分组、自定义动作按钮、点击后的通知清除、跨设备同步。

## 需要裁决的最小事项（附推荐默认值）

1. **跨天点击（通知是昨天派的，今天才点）**：推荐 **不运行 + 一句人话提示**（「这条提醒已过期，
   今天到点会再提醒」）。理由：去重与派发全部按「本地日期」记账，跨天补跑会与今天自己的那次
   触发叠加成两次运行；且 `last_fired` 在派发时已写，补跑会让「今天跑过没有」失去单一判据。
   备选：照跑（用户点击即意图），代价是同日可能两次运行。
2. **点击已删除任务的通知**：推荐 **落诊断 + 一句人话提示**（「这条提醒对应的任务已被删除」）。
   理由：用户刚刚主动点击，静默看起来像坏了；且现行合同「任一步失败 SHALL 给人话反馈，MUST NOT
   静默」本来就要求这样。备选：只落诊断不上屏（与现在的 `task_unknown` 行为一致）。
   本条对进程内点击同样生效——同一语义不按来源分叉。
3. **技术取向（可否决）**：macOS 打包实例的通知平台层由本仓自持（delegate、投递、授权查询、
   投递后自查），`notify-rust` 退回只承担 Linux / Windows。理由与两个被否决方案见
   [design.md](design.md) §2——核心约束是「delegate 与响应映射都在依赖库内部私有且懒装，外部补挂
   只能依赖它的内部时序」。影响面限于 cron capability 的通知实现，不改 ADR 0002 的分层，因此
   不另立 ADR。

**本 change 的 spec 增量按上面三条推荐默认值写就**：裁决取「同意默认」即无需改动；若在两条行为
裁决上取备选，改动面只在语义表的一行与对应场景的一条 THEN。

## Impact

- 影响的 specs：`cron`（两个 MODIFIED + 一个 ADDED）。
- 影响的代码/系统：`src-tauri/src` 的通知平台层（新增 macOS 实现、`deliver_notification` 与
  `spawn_notification_click_waiter` 的 macOS 分支）、`cron` 的状态存档与守护线程（台账、恢复
  流水线）、前端接线层（界面未就绪时的点击保留与重放）、`src/bindings/**`（`cron_click` 字段）。
- 验收面：新增 bundle 真机场景（投递 → 退出 → 点击拉起 → 运行全链路 + 负向控制），并回扫既有
  通知类场景（169 / 170 / 171 / 213）在新接收模型下的期望。**验收隔离按失败关闭设计**：由包装
  可执行文件在 `exec` 前导出隔离的 `XDG_CONFIG_HOME` 与 `HOME`，配任何拉起之前的静态前置门；
  拉起后的目录断言只作正向验证，不充当防线（拉起后再检查等于已经碰过真实配置）。
- 关联约束：ADR 0002 第 6 条冷启动 <300ms（delegate 安装 MUST NOT 在启动路径上做跨进程查询）；
  「不改写源文件」铁律不受影响（本 change 不碰 vault）；进程内机制、不装系统守护（cron living
  spec「运行时定时守护」）。
## 节点 2：归档记录（实现完成后填写）

> **归档前记录（2026-12-21）**：五要件与状态分列如下；archived 留待编排方归档后补「归档后」节。本 change 是有序链的后一环：先归档 `fix-acceptance-bundle-main-binary-dec20`（本 change 的 design §8.2 包装方案由它取代，6.4 的真机证据依赖它落地）。

### 状态分列

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（合并 master，`f42d92cd`（主实现）→ `0e500f0a` / `fa07ddb5` / `3af3cb9d` / `229dcd4b`（真机场景与 docs 收尾）） | 独立 reviewer clean / merge，tip 见「五要件 2」 |
| released | 是：随 0.31.0（`311f7d27`，父 `229dcd4b`） | `.local/releases/release-0.31.0/index.md`（「通知重启点击修复」在列） |
| machine PASS | 是（`scripts/gate.sh quick` 全绿） | 实现期（`fa07ddb5`）`GATE RESULT: 17/17 PASS（SKIP 1，沿用 0）`，退出码 0，`.local/acceptance/2026-12-20-relaunch-sign-fix/gate-quick-2.log`；归档后最终读数见「归档后」节 |
| native PASS | 是：252 30/31（1 项 Alex 裁决）+ 170 / 169 PASS + 213 判定项 PASS | `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-21-relaunch-final/`（README.txt + 252/170 steps.md + `alex-deleted-task-toast.png`）；`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-12-20-relaunch-sign-fix/selftest-213/` |
| archived | 否：待归档 | 归档提交后补 |

### 五要件（归档前）

1. **方案已批准**：节点 1 已通过（Alex 2026-10-28 逐字「理解了，那我对『进程退出后点击旧通知的诊断』没有异议，请你安排处理。」——三条候选里选定 A 支持进程退出后的旧通知点击，C 明确不选，B 不作方向；见 proposal「裁决留痕」）。实现期无静默扩 scope——diff 只在通知平台层（`src-tauri/src/notify/**`）、cron 状态与守护线程、前端接线层、`src/bindings/**` 与验收套件，与「What Changes / Non-goals」一致。
2. **独立 reviewer**：非作者 reviewer。主实现 `f42d92cd` 由 reviewer-cron-notification-relaunch-implementatio-r4 审，结论 clean / merge（`.tower/comms/reviews/review-feat-cron-notification-relaunch-implementatio-reviewer-cron-notification-rel-r1-4.md`，reviewed_commit `f42d92cd`）；后续真机场景与 docs 收尾提交 `0e500f0a`（场景 170 竞态）、`fa07ddb5`（重启点击装配抽出 state_session_today + 装配层单测）、`3af3cb9d`（ctx.pid 切新实例 + 252 count 判据正则形态）、`229dcd4b`（拒绝提示停留时长改为待真机手感判断）经独立 reviewer clean / merge 后合入 master。
3. **tasks 完成**：tasks.md 全勾；6.4（252）与 6.5（169/170/213）已验并就地写证据指针，6.6（节点 2 记录）已执行；171 未勾项就地写明放弃理由（点击段 macOS 27.3 不可自动驱动，跨进程同义面由 252 判据 9 覆盖）；「重复点击同一条的跨进程链路不可构造」由 `cron.rs` 单测守住，已就地写明。
4. **门禁与真机证据**：machine PASS 与 native PASS 见状态分列（不互相替代）。native 证据落在 `.local/`（git 外、可 `ls`）：252 跨进程点击 / 快照会话 / 四类拒绝，170 跨 vault 点击，213 冷启动投递；Alex 2026-12-21 裁决（原话「采纳 A。」）以真机截图 `alex-deleted-task-toast.png` 作 252「任务已删除给了一句人话提示」一项的证据（套件 FAIL 归因人工模式确认晚于 3.5s 提示消失，非产品缺陷）。
5. **规格对账（归档前读数）**：`cron` 两个 MODIFIED（通知的投递与点击唤起、触发去重状态与持久化）+ 一个 ADDED（进程退出后的通知点击恢复）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`bash scripts/docs-check.sh` 通过（含 `scripts/openspec-archive-check.mjs` 门禁模式无静默丢段）；`docs/backlog.md` 归档跟踪队列落本 change 一条（唯一）。
### 归档后 — 2026-12-21：

- 归档提交：`2aaa65fc`；归档目录 `openspec/changes/archive/2026-12-21-add-cron-notification-relaunch/`，并入后的 living spec `openspec/specs/cron/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs add-cron-notification-relaunch`，exit 0）：`Task status: ✓ Complete`（proposal Why 超 1000 字为 non-blocking warning）；`cron: update`（`+ 1 added`、`~ 2 modified`）；`Totals: + 1, ~ 2, - 0, → 0`；`Change 'add-cron-notification-relaunch' archived as '2026-12-21-add-cron-notification-relaunch'`；`openspec-links: PASS（校验 784 条相对链接，全部可达）`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 3 条相对链接）`。
- lumir skill 读数：`openspec-archive: lumir skill 无变化`（实现期已随本 change 重生成并入 master，归档时 living spec 并入未产生新差异）。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-21-add-cron-notification-relaunch：2 条 MODIFIED，对比 36 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-21）。
- 新建 capability Purpose 核对：不适用（只改既有 `cron`，无新建 living spec）。
- 依赖交接：`add-cron-task-visibility-dec20` 的 MODIFIED「通知的投递与点击唤起」以本 change 归档后的 living 文本为底稿（只改标题两处：`id` → `name`）；归档后按流程跑 validate / docs-check 核对无失配（见批次收尾）。
- 归档后门禁：两 change 归档完成后统一跑 `bash scripts/gate.sh quick` → `GATE RESULT: 17/17 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 为 tsc-visual，tests/visual 依赖未装）（2026-12-21）。
