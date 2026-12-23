# Design: add-cron-run-landing-dec22

本文只写「怎么做」；做不做与取舍在 [proposal.md](proposal.md)。行号除标注外以 `master@22c58550` 为准。

## 1. 数据流总览

```
运行中（工具调用）          运行终态（守护线程）                     用户动作（前端）
run_report_landing ──► 接收端（进程内，按 run_id）
      │                     │
      │ 校验 + 算 revision    ├─► 台账条目 / 进程内上下文表条目（供点击，含跨进程）
      │                     ├─► 运行记录（供任务列表行）
      │                     └─► cron:landing 事件（仅点击发起 / 立即运行）──► 提示 + 「打开」
      ▼                                                                │
  丢弃则回执错误 + 诊断          点击结果通知（进程内 / 跨进程）──► cron:landing 事件（直接落地）
                                                                       │
                                              任务列表行 ───────────────┤
                                                                       ▼
                                        landAt(target)：vault 就绪 → 读快照 → 三档降级 → 打开 + 落点
```

三个关键点：

- **一份落地实现**。三个入口（终态提示的动作、结果通知点击、任务列表行）都调同一个 `landAt`；差异只在
  「是否先给提示」。
- **两处同源快照**。终态回执里的那一份回报派生出两份快照，MUST NOT 各自重新推导（REVIEW.md「同一语义
  两处真源」条）。
- **点击上下文是投递时刻的快照**。落地目标与 `session_id` 一样挂在 `ClickContext` 上，不读最新
  （`src-tauri/src/cron.rs` 第 1229–1245 行的既有纪律）。

## 2. 回报值与校验（Rust）

### 2.1 形状

```rust
pub struct LandingReport {
    pub path: String,            // vault 相对路径
    pub heading: Option<String>, // 单段标题文本（精确匹配、区分大小写）
    pub line: Option<u32>,       // 1-based
    pub revision: String,        // 回报时刻的文件内容 sha256
}
```

### 2.2 校验顺序（每一步失败都整笔丢弃 + 回执结构化错误 + 落诊断）

1. `path` 非空、长度 ≤ 1024（与前端 `isWellFormedVaultPath` 的上限同口径）。
2. vault 边界：`fs_io::resolve_in_vault_for_agent(ctx.root, path)`——拒绝绝对路径、`..` 穿越、符号链接逃逸，
   并过 deny 闸（deny 命中与「不存在」同形，`src-tauri/src/fs_io.rs` 第 902–969 行）。目标 vault 根取
   `ToolContext::root`（本次运行的 vault），MUST NOT 用模型给的任何根。
3. 目标必须是可读文件：`fs_io::file_revision(ctx.root, path)`（第 1459–1463 行）读字节算 sha256；读不到即拒。
   这一步同时产出 `revision`。
4. `heading` 可选：给出时 trim 后非空、不含换行、≤ 200 字符。
5. `line` 可选：给出时 ≥ 1。

错误码（工具回执）：`landing_path_invalid`（形状）/ `landing_path_escape`（逃逸）/
`landing_target_unreadable`（不存在、deny、非文件）。诊断事件 `cron_landing_rejected` 只记任务 id、run id
与错误码，MUST NOT 记路径（相对或绝对）与文件内容。

### 2.3 revision 由后端算

模型不提供 `revision`（它算不出 sha256，提供即不可信）。`revision` 与 `fs_io::file_revision` 同口径，
与保存链路的 CAS 基准、以及前端 `fs_read_snapshot` 返回的 `revision` 都是同一个值（`src/ipc.ts`
第 127–130 行、`src-tauri/src/commands.rs` 第 924–933 行）。

### 2.4 多次回报

同一次运行多次回报以**最后一次**为准（覆盖），每次覆盖落一条 `cron_landing_reported`（只记任务 id、run id、
是否带 heading / line 的布尔，MUST NOT 记路径与内容）。

## 3. 接收端、工具与白名单

### 3.1 接收端

新增一个端口 trait（形态照 `cron::CronPort`，`src-tauri/src/cron.rs` 第 1657–1666 行：契约在 `cron.rs`，
实现落在 `lib.rs`，单测用替身）：

```rust
pub trait LandingPort: Send + Sync {
    fn report(&self, report: LandingReport) -> Result<(), LandingToolError>;
}
```

实现持有守护线程状态里的进程内表（`HashMap<run_id, LandingReport>`，随 `inflight` 在终态时取走）。

### 3.2 每一次 cron 运行都有接收端

接收端在**每一次 cron 运行**里注入：定时触发、三个拉取兜底触发、点击到点通知发起、任务列表「立即运行」
发起（`Trigger::Manual` 由已归档 change `add-cron-task-visibility-dec20` 提供，已在 master）。无人值守运行同样有。

### 3.3 工具进白名单（9 → 10）

- 工具定义与执行都进 cron 交接的 `tool_policy.allow`：白名单由 9 件 vault 工具加本工具共 10 件，仍是
  闭集合（`src-tauri/src/harness/run.rs` 第 1036–1057 行的 `filter_tool_definitions`）。
- 交互发送路径（没有交接契约，暴露完整注册表）与子运行 MUST NOT 拿到它：实现上工具定义**不进**
  `tools::definitions_with_subagents` 的交互注册表，只在交接契约的白名单里出现；`ToolContext` 增
  `landing: Option<&dyn LandingPort>`，`None` 时该工具名对本次运行就是清单外的工具（回执 `tool_unknown`）。
- **实现期必须核对的一处**：`TOOL_NAMES`（`src-tauri/src/harness/tools.rs` 第 165–183 行）同时是
  「execute 的 match 清单」与「子运行定义白名单的界」。把工具加进 `TOOL_NAMES` 会让子运行的界一起变宽，
  因此实现要么给 cron 交接单独拼 10 件白名单、要么显式把该工具挡在子运行定义白名单之外——两种做法都
  必须有一条单测断言「子运行的工具清单里没有它」。
- 既有断言要回扫：`src-tauri/src/cron.rs` 第 2386 行附近的「cron 交接白名单 9 件」用例与
  `src-tauri/src/harness/run.rs` 的白名单用例逐条改准。

## 4. 终态：两处同源快照与提示事件

终态的唯一收口点是守护线程的 `finish()`（`src-tauri/src/lib.rs` 第 1740–1805 行），它已经知道 `run_id`、
`trigger` 与本次通知的投递结果。在这里：

1. 从进程内表取走该 `run_id` 的回报（没有即什么都不写）。
2. **运行记录快照**：该次运行的记录带上这份落地目标，与终态在同一次落盘里写出。
3. **点击快照**：结果 / 失败通知的投递点 `register_notice()`（`src-tauri/src/lib.rs` 第 1807–1827 行）
   把同一份落地目标写进 `ClickContext`；台账条目与当时的完整状态在**同一次原子替换**里落盘（既有判据，
   `openspec/specs/cron/spec.md` 第 409–414 行）。到点通知（`notify-then-run` 的派发）在投递时还没有回报，
   MUST NOT 带落地目标，也 MUST NOT 被后续运行回填。
4. **提示事件**：触发源是点击发起或「立即运行」时，发一条 `cron:landing` 事件（`mode: prompt`），载荷
   `{run_id, vault, path, heading?, line?, revision}`；`vault` 用目标 vault 的**规范化根**
   （`ScheduledTask::wire_vault`，与 `cron:open_session` / `cron:run` 载荷同形、同一个取值点）。
   原稿写的是「配置里的目标 vault 原值」，2026-12-23 真机复验改成规范化根：前端 `ensureCronVault` 拿它与
   已装载的 vault 根做字符串比较，软链拼写（macOS `/tmp` → `/private/tmp`）下给原值会被判成另一个 vault，
   点击时多做一次整库重载，把落地的在途打开作废。无人值守运行不发提示事件——它的入口是
   结果通知点击与任务列表行。

快照内容只有 vault 相对 `path` + 可选 `heading` + 可选 `line` + `revision`；MUST NOT 落任何绝对路径。
台账裁剪与运行记录挤出都**整条**进行，落地目标随条目一起消失。

## 5. 点击路径

### 5.1 进程内与跨进程走同一段处置

两条通道交出同一形状的已校验点击上下文（`openspec/specs/cron/spec.md` 第 230–241、750–754 行），
`ClickContext` 因此多带一份可选的落地目标快照。处置层按通知种类分：

- **结果 / 失败通知**：恢复该次运行的会话（沿用快照会话标识）+ 上下文带落地目标时发一条 `cron:landing`
  事件（`mode: immediate`），前端落地。
- **到点通知**：按既有同日幂等判据处置，不落地（它的上下文在投递时没有落地目标）。
- **被判拒的点击**（`notice_unknown` / `task_unknown` / `notice_stale`）：不落地，行为逐字不变。

### 5.2 焦点分叉

- 上下文带落地目标：harness pane 展开并恢复会话（`openHarnessPane(false)`，不抢焦点，
  `src/main.ts` 第 4370–4402 行），同时落地，落地后焦点交给目标编辑器。
- 上下文不带落地目标：现行行为逐字不变（焦点留在正文、阅读位置不变）。
- 落地失败（文件不存在、vault 切换被拒等）给一句人话，会话恢复照常，MUST NOT 因此把点击变成拒绝。

## 6. 前端：一份落地实现

### 6.1 提示（仅点击发起 / 立即运行）

订阅 `cron:landing`（与既有四条订阅同批装好，`src/main.ts` 第 4404–4429 行）。`mode: prompt` 时：

- 文案取文案表（后端只发结构化载荷，MUST NOT 持有可见文案，与 `cron:notice` 同口径）；
- 动作按钮「打开」（D1471；Alex 2026-12-23 裁决「按钮折行很难看，改为『打开』」——任务列表行的主动作
  仍是 D1438「打开并定位」，那一行里「打开」= 恢复会话，两者 MUST NOT 混用），点击进入 `landAt`；
- 整条提示不换行（文案含路径 + 动作按钮都 `white-space: nowrap`，提示条随文案变宽）：窄面板里按钮文字被
  拆成两行、路径在中间断开很难看，且折行后 AX 暴露的文本不是连续串（真机 2026-12-23 现场）；
- 锚点沿用 `harnessPaneMount()`（`src/main.ts` 第 2116–2122 行），时长沿用 `src/toast-stack.ts` 的
  `LIFETIME_MS`（带动作的 neutral = 8000ms，第 21–33 行），MUST NOT 新增第二套锚点或时长。

运行结束时 MUST NOT 自动打开、不移动光标、不抢焦点（D1）：提示本身是 passive 的。`mode: immediate` 时
不显示提示，直接 `landAt`。

### 6.2 `landAt(target)`

1. `ensureCronVault(target.vault)`（`src/cron-vault.ts` 第 23–32 行）：目标 vault 不是当前 vault 时切换；
   当前有未保存修改时它抛错 ⇒ 给提示、不落地。
2. 读当前盘上 revision：`fsReadSnapshot(path)`。失败（`fs_not_found` 等）⇒ 提示「运行结果指向的文件已
   不存在」，不落地。
3. 目标会话已打开且 dirty（走既有 `isDirty()` / `session.dirty` 判据，`src/main.ts` 第 1307 行、
   `src/editor.ts` 第 1775–1778 行）⇒ 只打开不定位 + 一句人话，MUST NOT 碰未保存内容。
4. 三档降级：
   - revision 一致且带 `line` ⇒ 判界后落点（越界 ⇒ 只打开 + 提示，MUST NOT 静默钳到末行）；
   - 带 `heading`（一致但无 `line`，或已不一致）⇒ 走 6.3；
   - 其余 ⇒ 只打开 + 一句人话。
5. 落点与打开：`openPathAtLine(jumpPlanFor(handle, path, line), path, line)`——`jumpPlanFor` 是唯一装配点
   （`src/main.ts` 第 4120–4160 行），`openPathAtLine` 是唯一编排（`src/harness-path-link.ts` 第 405–422 行）。
   MUST NOT 传 `lineEnd`（不产生瞬态行高亮，见 6.4）。
6. 焦点：落地是用户动作的结果 ⇒ 焦点交给目标编辑器，走 `jumpToLine`（focus + reveal 同一份算式，
   `src/editor.ts` 第 2163–2168 行），MUST NOT 裸 `view.focus()`（REVIEW.md「浮层 / 菜单关闭后交还焦点」条）。
   实现上给 `jumpPlanFor` 加一个焦点开关，MUST NOT 新写第二个装配点。

### 6.3 标题重算

打开成功后用**既有**标题解析：`toc.ts` 的 `extractHeadings(state, true)`（`src/toc.ts` 第 219–241 行），
按 `text === heading` 精确匹配（区分大小写，与 wikilink 锚点同口径）。

- 唯一匹配 ⇒ 落点到该标题行；
- 零匹配 ⇒ 只打开 + 提示「标题未找到」（与 wikilink 锚点缺失的既有提示同族，`src/link-follow.ts`
  第 206–210 行）；
- 多匹配 ⇒ 只打开 + 提示「有多个同名标题，无法确定位置」，MUST NOT 猜第一个。

MUST NOT 新写第三份标题解析（ADR 0013 第 3 条）。已知边界：Rust `link_graph::extract_headings` 与前端
`extractHeadings` 在 frontmatter / 围栏代码 / setext 上的口径差异未逐条对拍（备忘录第 259 行）；本 change
只用前端这一份，因为落地发生在前端、文档已在编辑器里。

### 6.4 复用清单与禁令

| 复用 | 位置 | 禁令 |
|---|---|---|
| `openPathAtLine` | `src/harness-path-link.ts:405` | MUST NOT 另写「打开 → 落点 → 下一帧复核」编排 |
| `jumpPlanFor` | `src/main.ts:4130` | MUST NOT 新写第二个装配点（要焦点就加开关） |
| `revealLineAt` | `src/editor.ts:3873` | MUST NOT 另写「行号 → 位置 → 滚动」算式 |
| `extractHeadings` | `src/toc.ts:219` | MUST NOT 新写第三份标题解析 |
| `ensureCronVaultWith` | `src/cron-vault.ts:23` | MUST NOT 另写 vault 切换与 dirty 门 |
| `handleCronOpenSession` | `src/main.ts:4375` | MUST NOT 另写会话恢复；点击路径在它之后追加落地 |
| `highlightLineRange` | `src/editor.ts:2156` | **本 change MUST NOT 用**：瞬态行高亮只由 harness 面板正文路径链接触发（`openspec/specs/harness/spec.md` 第 1661–1663 行） |

落地全程零字节改动：只 dispatch 选区与滚动，不产生 `docChanged`，撤销栈不变（ADR 0003 第 3 条、ADR 0012）。
两段 reveal 都在既有 `duringViewportTransition` 窗口内（阅读位置合同 CL-2、ADR 0013 第 1 条）。

### 6.5 任务列表行

带落地目标的运行记录，行内主动作改为「打开并定位」（调 `landAt`），「打开会话」收进该行「…」菜单；
无落地目标的行维持「打开」= 恢复会话。数据来自后端读出的运行记录，前端 MUST NOT 另存一份。

## 7. 诊断与信息卫生

- 事件：`cron_landing_reported`（成功）、`cron_landing_rejected`（丢弃）。字段只有任务 id、run id、错误码、
  是否带 heading / line 的布尔。
- MUST NOT 记：绝对路径、vault 相对路径、文件内容、回报的 heading 文本。
- `cron-state.json` 只落 vault 相对路径（落地目标），MUST NOT 落绝对路径；系统通知与配置文件不出现落地
  目标（ADR 0015 第 5 条「任务配置 MUST NOT 写死落地位置」）。
- 进程内事件 `cron:landing` 带目标 vault 根（与既有 `cron:open_session` 同形），它是进程内 IPC 载荷，
  不是持久化状态。

## 8. 测试点

- **Rust 单测**：校验各类失败各一条（形状 / 逃逸 / 不可读 / 字段非法）；`revision` 与 `fs_io::file_revision`
  逐字相同；多次回报覆盖；无人值守运行有接收端；终态两处快照逐字相同且只含 vault 相对路径；到点通知不带
  也不回填；裁剪整条；点击上下文带 / 不带目标两条；白名单 10 件且子运行清单里没有该工具；诊断事件不含路径。
- **前端单测**（纯函数抽出）：三档降级判定表、`line` 越界、标题零匹配与多匹配、dirty 目标；
  `mode` 两种取值各一条（提示 / 直接落地）。
- **视觉场景**：终态提示与动作在场；任务列表行主动作分叉；落地后目标行进入视口。
- **真机场景**：点击到点通知 → 运行 → 提示 → 点动作 → 文件打开且光标在当天标题下；点击结果通知 → 会话
  恢复且落地；跨进程点击结果通知落地；`silent-run` 经任务列表行落地；三条收口（文件不存在 / dirty /
  vault 切换被拒）。
- **反向必红**：每条新断言先构造必须让它 FAIL 的输入实测判红，再恢复判绿。

## 9. 已知边界与未验证项

- 落地动作读 revision 与打开之间文件再变：不追（用户可感知为「没定位到」，再点一次即可）。
- 目标文件在回报后被改名 / 移动：落地按 `fs_not_found` 收口，不做模糊匹配。
- 多级标题路径不支持（proposal「事实冲突」第 3 条）。
- 到点通知的幂等重复点击不落地（台账条目是投递时刻快照）。
- 台账写入原子性与裁剪对落地目标的影响未验证（备忘录第 260 行）；本 change 的对策是同一次原子落盘与整条
  裁剪，实现期须逐条回扫「台账写失败后同进程点击照常」这类既有分支。
- `Trigger::Manual` 与 `cron_run_now` 已随 `add-cron-task-visibility-dec20` 归档进入 master；实现期以归档后的实际
  形态对齐。
- 提示锚点与时长依赖既有 toast 归属解析；与已归档 change `fix-cron-rejection-notice-dec21` 都动 cron 的
  app 内提示，两者都落地时按归档后的既有口径对齐，MUST NOT 各写一套。
- 落地接收端的生产注入点（src-tauri/src/harness.rs 的 harness_cron_run）没有用例直接覆盖：单测走
  手工注入的替身（run_turn_for_with_landing），生产装配的注入路径由代码审查与整体回归兜底。
- 落地进程内表的清理只在终态取走与 stale-inflight 回收两处：被回收的运行若之后迟到回报，条目仍会留下
  （终态取走因该 run_id 已不在册而早退）；只有 run_id 被新运行复用时旧条目才会被覆盖。6 小时阈值下
  这两种情况实际不可达，属防御性边界。
