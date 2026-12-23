# Proposal: 被拒点击提示改「归属定时任务」——图标 + 前缀、锚 cron 指示钮、8 秒

- Change ID: fix-cron-rejection-notice-dec21
- 日期: 2026-12-21
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **授权代裁留痕（2026-12-21）**
>
> 2026-12-21 真机复跑「退出后点击」时 Alex 反馈：被拒提示（任务已删除 / 已过期）浮在正文区底部，读起来像正文出了问题，联想不到与定时任务或 Harness 会话有关；并反馈 3.5 秒不够看清。同日 Alex 原话「我没有其他的意见。请你安排」，把位置、措辞、时长交由编排方决定。
>
> 本 change 的「已定方案」是**编排方在 Alex 授权下的代裁**，不是 Alex 逐条看过方案后的批准——Alex 只拍了「要改」的方向，没有逐条过目「改成什么样」。若要在实现前收回代裁、改为逐条确认，请在节点 1 提出。

## 先看这里

「退出后点击一条已删除 / 已过期任务的系统通知」时，应用被拉起、点击被拒，界面上给一句提示。现在这句提示有两个问题：

- 它锚在正文区右下角，长得像「正文出了错」，联想不到与定时任务有关；
- 它是中性语气、3.5 秒就消失，冷启动场景下看不清。

本 change 把这两条提示改成**归属定时任务**的形态：加定时任务图标与「定时任务」前缀、锚到 modeline 右下（有 cron 指示钮时锚钮上方、无有效任务时锚 modeline 右端，都不压正文）、有有效任务时带「打开定时任务」动作按钮（8 秒）或回退为常驻可关闭、措辞补上「定时任务」归属。改的只是**呈现**，不碰「点击被拒」的判定语义，也不碰「就绪前暂存、就绪后补发」的机制。

## Why

事实来源：

- Alex 2026-12-21 真机反馈（见上方留痕）：位置误读为正文出错、3.5 秒不够看清。
- 诊断 `.local/reports/diag-toast-dec21.md`（git 外）（2026-12-21）确认：这两条提示现在是中性语气（3500 ms），挂在 `harnessPaneMount()`（冷启动无 harness pane 时回落到正文区右下角的 `.editor-pane`），所以「浮在正文区底部」是现状；时长映射在 `src/toast-stack.ts` 的 `LIFETIME_MS` 唯一表里，neutral 带动作按钮才是 8000 ms。
- 真机验收场景 [`scripts/acceptance/scenarios/252-cron-click-after-exit.md`](../../../../scripts/acceptance/scenarios/252-cron-click-after-exit.md) 已用 `ax.has "这条提醒对应的任务已删除"` / `ax.not "这条提醒已过期"` 锁住现有文案，改动措辞须同步回扫。

（诊断里的「冷启动提示丢失」主因已由 `add-cron-notification-relaunch` 的 `reject_notice` + `pending_notices.route` 修掉——拒绝提示与放行点击同样受 `bridge_ready` 约束、就绪前暂存、就绪后补发。本 change 不碰这一机制，只改提示的**归属 / 位置 / 时长 / 措辞**。）

## What Changes

逐条对应 `specs/cron/spec.md` 的增量（ADDED「被拒点击提示的归属与呈现」）：

1. **归属**：被拒提示加一条定时任务图标（与 modeline cron 指示钮同源）+ 文案前缀「定时任务」。
   - 取舍：图标让不读文案也能认出是定时任务，前缀让读屏与可见文本都点名归属；两者都加，不二选一。
   - 被否掉的备选：只加图标（读屏念不到归属）、只加前缀（无视觉锚）、把任务 `name` 写进提示（`task_unknown` 时任务已删除、台账只存任务 id 不存 name，拿不到名字；且通知标题经 `add-cron-task-visibility-dec20` 已用 `name`，提示无需重复）。
2. **位置**：从正文区底部改为锚在 modeline 右下 cron 指示钮上方，不压正文；指示钮不在（无任何有效任务）时回退锚到 modeline 右端（始终存在），MUST NOT 回落正文区。
   - 取舍：cron 指示钮与提示同属定时任务，锚同一点让「这条提示在说定时任务」一目了然；钮由 `add-cron-task-visibility-dec20` 提供（有有效任务时常驻）。**回退分支**：`task_unknown` 的典型场景恰恰是用户把唯一一条任务删了——「无任何有效任务 + 点击被拒」真实存在，此时指示钮隐藏、面板无入口，故锚点回退到 modeline 右端（不回落正文区）。
   - 与 cron 面板同源锚定：面板打开时提示**让位**——两者自 cron 指示钮向上纵向堆叠、互不遮盖（见 design.md）。被否掉的备选：叠在面板上（8 秒的提示会盖住面板里的暂停 / 立即运行按钮）。
   - 被否掉的备选：继续锚 harness pane（冷启动无 pane、回落到正文区，正是本次要修的误读）、回退到正文区（同样的误读问题、无归属感）、新做一个「定时任务通知中心」（非目标：不引入命令面板 / 通知中心）。
3. **时长与收口**：8 秒，保持 neutral 语气 + 带一个动作按钮「打开定时任务」（打开 cron 面板）；无有效任务时**不加动作按钮、改常驻可关闭**（sticky + dismissible，用户点关闭钮或 Esc 才消失）。
   - 取舍：被拒点击是信息性回执、不是错误，保留 `add-eink-error-markers-dec11` 的「信息性回执」口径（neutral 不带 ✕ / 竖条 / `role="alert"` / 关闭钮）。有有效任务时，8 秒靠 toast-stack 既有规则「neutral × 有动作 = 8000ms」直接拿到，动作按钮是合理的下一步：任务被删 → 打开面板看还剩什么；已过期 → 看今天什么时候再提醒。无有效任务时没有面板可开、动作按钮无处可去；去掉动作按钮会落到 neutral 3.5s（正是 Alex 抱怨的时长），故改常驻可关闭（toast-stack 既有 `isClosable` 的 `sticky && dismissible` 分支），不新增时长档。
   - 被否掉的备选：error 档（连带 ✕ 与关闭钮、推翻既有「信息性回执」口径，且 ✕ 与 cron 图标并排观感嘈杂）、单独加时长（`LIFETIME_MS` 是时长唯一映射，不为两条文案开例外）、5 秒新档（要改时长唯一映射、多一档语气语义，代价大于收益）、无有效任务时仍给 3.5 秒瞬态（回到 Alex 抱怨的时长）。
4. **措辞**：「定时任务：这条提醒对应的任务已删除」「定时任务：这条提醒已过期，今天到点会再提醒」（即现有两条文案前加「定时任务：」前缀，正文语义不变；英文随既有 "Scheduled task" 术语改为 "Scheduled task: …"）。

## 依赖

本 change 依赖在途 change `add-cron-task-visibility-dec20` 先合入 master：本 change 的锚点是它提供的 modeline cron 指示钮（`.modeline-cron`），动作按钮「打开定时任务」的落点是它提供的 cron 面板打开路径。无有效任务时指示钮隐藏、面板无入口，本 change 按回退分支收口（锚 modeline 右端 + 无动作钮 + 常驻可关闭），该分支不依赖面板，但「有无有效任务」的判定来自指示钮的在场，仍须在它合入后实现。它合入前本 change 不进入实现（写进 tasks.md）。

## Non-goals

- 不改「现在写」等正文相关提示（Alex 已确认没问题）。
- 台账外点击（`notice_unknown`）仍静默、不上屏（旧版本遗留 / 被裁剪的通知属正常噪声）。
- 不改提示的暂存 / 就绪补发机制（`reject_notice` / `pending_notices`，已由 `add-cron-notification-relaunch` 落地）。
- 不引入命令面板 / 通知中心；只把这两条提示挪到已有的 cron 指示钮上。
- 不改「投递连续失败的可见提示」（`cron_notify_delivery_failed*`）的归属、位置与语气——那是另一条通道、另一种失败，本次不动（仍走 `harnessPaneMount()`、仍 error 语气）。

## Impact

- 影响的 specs：`cron`（1 个 ADDED「被拒点击提示的归属与呈现」）。
- 影响的代码：`src/copy-data.ts`（D873 / D874 文案加前缀 + 新增「打开定时任务」动作钮文案）、`src/main.ts`（新增 cron 锚点解析 + `cron:notice` 监听按 code 分流 + 给两条点击被拒提示按「有无有效任务」加动作钮或改常驻可关闭 + 归属图标渲染）、`src/style.css`（提示锚点 / 面板让位的定位）、视觉场景与真机场景 252 回扫。不碰 Rust 侧（后端只发 `code`，文案与呈现全在前端）；不改 `src/copy.ts` 的 `cronNoticeTone`（两条点击被拒 code 保持 neutral）。
- 关联约束：冷启动 <300ms 不受影响（提示在点击处置路径，不进启动测量）；不改写源文件铁律不受影响（不碰 vault）；「定时任务」英文沿用既有 "Scheduled task" 术语。

## 需要裁决的事项

无待裁项：本 change 的四项决定已由 Alex 授权代裁（见上方留痕）。若 Alex 对任一「已定方案」有异议，在节点 1 直接指出即可，无需另开会话。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `impl-rejection-notice-dec22` 合入 master `a7333512`；真机发现的档位缺陷修复合入 `d5c4eeae` |
| released | 否：本批不打包 | |
| machine PASS | 是（`all` 档一项既有红灯，见下） | `scripts/gate.sh quick` → `GATE RESULT: 18/18 PASS（SKIP 0，沿用 0）`；`scripts/gate.sh visual` → `GATE RESULT: 20/20 PASS（SKIP 0，沿用 0）`；最终树 `7d2a873e` 上 `scripts/gate.sh all` → `GATE RESULT: 26/27 PASS（SKIP 0，沿用 0）`，唯一 FAIL 是 `perf-thresholds` 的 resident-memory（既有超阈，Alex 2026-12-23 裁决按既有红灯处理）；证据 `.local/reports/gate-all-2026-12-23/` |
| native PASS | 是 | 252 PASS（2026-12-22 21:43，599.9s，33 断言，含两条档位断言）；证据 `.local/acceptance/2026-12-22/252-cron-click-after-exit/` |
| archived | 是 | 归档提交 `6fce6078` + `--archived` PASS（见归档后段） |

### 归档前 — 2026-12-23：

1. **方案已批准**：Alex 2026-12-21 原话「我没有其他的意见。请你安排」授权编排方代裁位置、措辞、时长；2026-12-22 过目原型截图后回复「通过。」（两条视觉基线据此入库）。实现期没有静默扩 scope。
2. **独立 reviewer**：非作者独立评审两轮——首轮 revise（5 条：文案编号撞号、位置同步、互遮、live region 懒建、制品不符），全部修复并 rebase 后第二轮 clean / merge，绑定 tip `e4f8d344`（合入 master 为 `a7333512`）。真机验收发现档位缺陷后，修复分支由另一位非作者独立评审 clean / merge，绑定 tip `4fd7a56a`（合入 master 为 `d5c4eeae`）。
3. **tasks 完成**：16 项全勾。4.3 的 `gate.sh all` 一项按 Alex 2026-12-23 裁决按既有红灯处理；4.4 即本块。
4. **门禁与真机**：见上表 machine / native 两行。
5. **规格对账（归档前读数）**：`bash scripts/docs-check.sh` PASS（含 `scripts/openspec-archive-check.mjs` 门禁模式）；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` → `Totals: 37 passed, 0 failed (37 items)`；归档跟踪队列有且仅有一条本 change 的条目。

### 归档后 — 2026-12-23：

- 归档提交：`6fce6078`；归档目录 `openspec/changes/archive/2026-12-23-fix-cron-rejection-notice-dec21/`，并入后的 living spec `openspec/specs/cron/spec.md` 一并提交；`docs/backlog.md` 归档跟踪条目随归档核销删除（git 历史即台账）。
- 包装器输出（`node scripts/openspec-archive.mjs fix-cron-rejection-notice-dec21`，exit 0）：`Task status: ✓ Complete`；`cron: update`（`+ 1 added`）；`Totals: + 1, ~ 0, - 0, → 0`；`Change 'fix-cron-rejection-notice-dec21' archived as '2026-12-23-fix-cron-rejection-notice-dec21'.`；`openspec-archive: PASS（归档完成，仓内相对链接门禁绿）`。
- 修链读数：`归档后修链 1 处（扫过 4 篇 Markdown / 1 条相对链接）`。
- lumir skill 读数：`openspec-archive: lumir skill 无变化`。
- `--archived`：`openspec-archive-check: PASS（openspec/changes/archive/2026-12-23-fix-cron-rejection-notice-dec21：0 条 MODIFIED，对比 0 段；人工恢复 0 段，声明认领 0 段）`（退出码 0，2026-12-23）。
- 新建 capability Purpose 核对：不适用（只改既有 `cron`，无新建 living spec）。
