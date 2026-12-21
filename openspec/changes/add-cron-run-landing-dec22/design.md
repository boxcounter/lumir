# Design: add-cron-run-landing-dec22

本文只写「怎么做」；做不做与取舍在 [proposal.md](proposal.md)。行号除标注外以 `master@22c58550` 为准。

## 1. 数据流总览

```
运行中（工具调用）        终态（守护线程）              用户点击动作（前端）
run_report_landing ──► 接收端（进程内，按 run_id）──► cron:landing 事件 ──► 提示 + 「打开并定位」
      │                        │                                              │
      │ 校验 + 算 revision      │ 只在用户在场发起的运行里存在                    │ ensureCronVault → 读快照 → 打开 → 三档降级 → 落点
      ▼                        ▼                                              ▼
  丢弃则回执错误 + 诊断      MUST NOT 落盘                                 只移动光标与视口，零字节改动
```

三个关键点：

- 回报**不落盘**。接收端是进程内表，键是本次运行的 `run_id`；进程退出即无（与「不写台账」同源）。
- 提示**在终态时**产生，不在回报时产生。运行中途回报只是写进接收端，用户看不到；终态回执到达时一次性
  决定有没有提示。
- 落地**在前端**发生，复用既有唯一打开链路与落点实现，后端不再参与定位。

## 2. 回报值与校验（Rust）

### 2.1 形状

```rust
pub struct LandingReport {
    pub path: String,        // vault 相对路径
    pub heading: Option<String>, // 单段标题文本（精确匹配、区分大小写）
    pub line: Option<u32>,   // 1-based
    pub revision: String,    // 回报时刻的文件内容 sha256
}
```

### 2.2 校验顺序（每一步失败都整笔丢弃 + 回执结构化错误 + 落诊断）

1. `path` 非空、长度 ≤ 1024（与前端 `isWellFormedVaultPath` 的上限同口径）。
2. vault 边界：`fs_io::resolve_in_vault_for_agent(ctx.root, path)`——拒绝绝对路径、`..` 穿越、符号链接逃逸，
   并过 deny 闸（deny 命中与「不存在」同形，`src-tauri/src/fs_io.rs` 第 902–969 行）。目标 vault 根取
   `ToolContext::root`（本次运行的 vault），MUST NOT 用模型给的任何根。
3. 目标必须是可读文件：`fs_io::file_revision(ctx.root, path)`（第 1459–1463 行）读字节算 sha256；读不到
   （不存在 / 是目录 / 超上限 / 非 UTF-8 之外的原因）即拒。这一步同时产出 `revision`。
4. `heading` 可选：给出时 trim 后非空、不含换行、≤ 200 字符。
5. `line` 可选：给出时 ≥ 1。

校验失败的错误码（工具回执）：`landing_path_invalid`（形状）/ `landing_path_escape`（逃逸）/ 
`landing_target_unreadable`（不存在、deny、非文件）。诊断事件 `cron_landing_rejected` 只记任务 id、
run id 与错误码，MUST NOT 记路径（相对或绝对）与文件内容。

### 2.3 revision 由后端算

模型不提供 `revision`（它算不出 sha256，提供即不可信）。`revision` 与 `fs_io::file_revision` 同口径，
与保存链路的 CAS 基准、以及前端 `fs_read_snapshot` 返回的 `revision` 都是同一个值（`src/ipc.ts`
第 127–130 行、`src-tauri/src/commands.rs` 第 924–933 行）。

### 2.4 多次回报

同一次运行多次回报以**最后一次**为准（覆盖），每次覆盖落一条 `cron_landing_reported`（只记任务 id、
run id、是否带 heading / line 的布尔，MUST NOT 记路径与内容）。

## 3. 接收端与注入

### 3.1 接收端

新增一个端口 trait（形态照 `cron::CronPort`，`src-tauri/src/cron.rs` 第 1657–1666 行：契约在 `cron.rs`，
实现落在 `lib.rs`，单测用替身）：

```rust
pub trait LandingPort: Send + Sync {
    fn report(&self, report: LandingReport) -> Result<(), LandingToolError>;
}
```

实现持有守护线程状态里的进程内表（`HashMap<run_id, LandingReport>`，随 `inflight` 一起在终态时取走）。

### 3.2 只在用户在场发起的运行里存在

接收端只在「用户在场发起的运行」里注入：点击到点通知发起的那次运行（`Trigger::Click`）与面板
「立即运行」发起的那次运行（`Trigger::Manual`，由在途 change `add-cron-task-visibility-dec20` 提供；
master 上尚无该枚举值，见 `src-tauri/src/cron.rs` 第 70–82 行）。无人值守运行 MUST NOT 注入。

### 3.3 工具的可见面与可执行面

工具定义与执行都挂在同一个判据上（与 `ToolContext::cron` / `SessionContext::cron_port` 同形态，
`src-tauri/src/harness/tools.rs` 第 56–77 行、`src-tauri/src/harness/run.rs` 第 593–617 行）：

- `ToolContext` 增一个 `landing: Option<&dyn LandingPort>`；`None` 时该工具名对本次运行就是清单外的工具
  （回执 `tool_unknown`）。
- `SessionContext` 增 `with_landing_port(...)`；定义在**白名单闸之后**追加（`run.rs` 第 1042–1057 行的
  `filter_tool_definitions` 是闭集合，本工具是它之后唯一追加项，判据是「本次运行有接收端」）。
  `RunSpec.tool_policy.allow` 保持 9 件 vault 工具不变（`src-tauri/src/cron.rs` 第 657–659 行）。
- 注入点：`harness_cron_run` 起的运行经既有交接链路把接收端带进本次回合的 `SessionContext`。

## 4. 终态收口与事件

终态的唯一收口点是守护线程的 `finish()`（`src-tauri/src/lib.rs` 第 1740–1805 行），它已经知道
`run_id` 与 `trigger`。在这里：

1. 从进程内表取走该 `run_id` 的回报（没有即无提示）。
2. `trigger` 属于「用户在场发起」且回报在场 ⇒ 发一条 `cron:landing` 事件，载荷
   `{run_id, vault, path, heading?, line?, revision}`。`vault` 用配置里的目标 vault 原值（与既有
   `cron:open_session` 载荷同形，`src/main.ts` 第 4409–4411 行）；载荷里的 `path` 是 vault 相对路径。
3. 回报不在场、或触发源不是用户在场发起 ⇒ 不发事件，接收端条目随取走而消失。

MUST NOT 在这里写 `cron-state.json`、MUST NOT 改结果通知的投递与点击处置。

## 5. 前端：提示与落地

### 5.1 提示

订阅 `cron:landing`（与既有四条订阅同批装好，`src/main.ts` 第 4404–4429 行）。有回报时：

- 文案取文案表（后端只发结构化载荷，MUST NOT 持有可见文案，与 `cron:notice` 同口径）；
- 动作按钮「打开并定位」，点击进入 5.2；
- 锚点沿用 `harnessPaneMount()`（`src/main.ts` 第 2116–2122 行）——该次运行落在交互会话槽位，提示归属
  发起它的面板；MUST NOT 新增第二套锚点解析；
- 时长沿用 `src/toast-stack.ts` 的 `LIFETIME_MS`（带动作的 neutral = 8000ms，第 21–33 行），MUST NOT
  写第二个时长字面量。

运行结束时 MUST NOT 自动打开、不移动光标、不抢焦点（D1）：提示本身是 passive 的。

### 5.2 落地（用户点了动作才走）

1. `ensureCronVault(payload.vault)`（`src/cron-vault.ts` 第 23–32 行）：目标 vault 不是当前 vault 时切换；
   当前有未保存修改时它抛错 ⇒ 给提示、不落地。
2. 读当前盘上 revision：`fsReadSnapshot(path)`。失败（`fs_not_found` 等）⇒ 提示「运行结果指向的文件已
   不存在」，不落地。
3. 目标会话已打开且 dirty（走既有 `isDirty()` / `session.dirty` 判据，`src/main.ts` 第 1307 行、
   `src/editor.ts` 第 1775–1778 行）⇒ 只打开不定位 + 一句人话，MUST NOT 碰未保存内容。
4. 三档降级：
   - `revision` 一致：有 `line` ⇒ 判界后落点（越界 ⇒ 只打开 + 提示，MUST NOT 静默钳到末行）；
     无 `line` 有 `heading` ⇒ 走 5.3；两者都无 ⇒ 只打开（这是合法回报：只想让你打开这个文件）。
   - `revision` 不一致：有 `heading` ⇒ 走 5.3；无 `heading` ⇒ 只打开 + 提示「文件在运行后被改动，
     无法定位到原位置」。
5. 落点与打开：`openPathAtLine(jumpPlanFor(handle, path, line), path, line)`——`jumpPlanFor` 是唯一
   装配点（`src/main.ts` 第 4120–4160 行），`openPathAtLine` 是唯一编排（`src/harness-path-link.ts`
   第 405–422 行）。MUST NOT 传 `lineEnd`（不产生瞬态行高亮，见 5.4）。
6. 焦点：用户点了动作，是显式动作 ⇒ 焦点交给目标编辑器，走 `jumpToLine`（focus + reveal 同一份算式，
   `src/editor.ts` 第 2163–2168 行），MUST NOT 裸 `view.focus()`（REVIEW.md「浮层 / 菜单关闭后交还焦点」
   条）。实现上给 `jumpPlanFor` 加一个焦点开关，MUST NOT 新写第二个装配点。

### 5.3 标题重算

打开成功后用**既有**标题解析：`toc.ts` 的 `extractHeadings(state, true)`（`src/toc.ts` 第 219–241 行），
按 `text === heading` 精确匹配（区分大小写，与 wikilink 锚点同口径）。

- 唯一匹配 ⇒ 落点到该标题行；
- 零匹配 ⇒ 只打开 + 提示「标题未找到」（与 wikilink 锚点缺失的既有提示同族，`src/link-follow.ts`
  第 206–210 行）；
- 多匹配 ⇒ 只打开 + 提示「有多个同名标题，无法确定位置」，MUST NOT 猜第一个。

MUST NOT 新写第三份标题解析（ADR 0013 第 3 条）。已知边界：Rust `link_graph::extract_headings` 与前端
`extractHeadings` 在 frontmatter / 围栏代码 / setext 上的口径差异未逐条对拍（备忘录第 259 行）；本 change
只用前端这一份，因为落地发生在前端、文档已在编辑器里。

### 5.4 复用清单与禁令

| 复用 | 位置 | 禁令 |
|---|---|---|
| `openPathAtLine` | `src/harness-path-link.ts:405` | MUST NOT 另写「打开 → 落点 → 下一帧复核」编排 |
| `jumpPlanFor` | `src/main.ts:4130` | MUST NOT 新写第二个装配点（要焦点就加开关） |
| `revealLineAt` | `src/editor.ts:3873` | MUST NOT 另写「行号 → 位置 → 滚动」算式 |
| `extractHeadings` | `src/toc.ts:219` | MUST NOT 新写第三份标题解析 |
| `ensureCronVaultWith` | `src/cron-vault.ts:23` | MUST NOT 另写 vault 切换与 dirty 门 |
| `highlightLineRange` | `src/editor.ts:2156` | **本 change MUST NOT 用**：瞬态行高亮只由 harness 面板正文路径链接触发（`openspec/specs/harness/spec.md` 第 1661–1663 行） |

落地全程零字节改动：只 dispatch 选区与滚动，不产生 `docChanged`，撤销栈不变（ADR 0003 第 3 条、
ADR 0012）。两段 reveal 都在既有 `duringViewportTransition` 窗口内（阅读位置合同 CL-2、ADR 0013 第 1 条）。

## 6. 诊断与信息卫生

- 事件：`cron_landing_reported`（成功）、`cron_landing_rejected`（丢弃）。字段只有任务 id、run id、
  错误码、是否带 heading / line 的布尔。
- MUST NOT 记：绝对路径、vault 相对路径、文件内容、回报的 heading 文本。
- `cron-state.json`、系统通知、配置文件 MUST NOT 出现落地目标（D3、ADR 0015 第 5 条「任务配置
  MUST NOT 写死落地位置」）。
- 进程内事件 `cron:landing` 带目标 vault 根（与既有 `cron:open_session` 同形），它是进程内 IPC 载荷，
  不是持久化状态。

## 7. 测试点

- **Rust 单测**：校验四类失败各一条（形状 / 逃逸 / 不可读 / 字段非法）；`revision` 与
  `fs_io::file_revision` 逐字相同；多次回报覆盖；无人值守运行没有接收端（工具不可见、调用回执
  `tool_unknown`）；终态只在用户在场发起的运行里发事件；诊断事件不含路径。
- **前端单测**（纯函数抽出）：三档降级判定表（revision 一致 / 不一致 × 有无 line / 有无 heading）、
  `line` 越界、标题零匹配与多匹配、dirty 目标。
- **视觉场景**：提示与动作在场；落地后目标行进入视口；提示不压正文、不抢焦点。
- **真机场景**：点击到点通知 → 运行 → 提示 → 点动作 → 文件打开且光标在当天标题下；外加三条收口
  （文件不存在 / 目标会话 dirty / vault 切换被拒）。
- **反向必红**：每条新断言先构造必须让它 FAIL 的输入实测判红，再恢复判绿。

## 8. 已知边界与未验证项

- 落地动作读 revision 与打开之间文件再变：不追（用户可感知为「没定位到」，再点一次即可）。
- 目标文件在回报后被改名 / 移动：落地按 `fs_not_found` 收口，不做模糊匹配。
- 多级标题路径不支持（proposal「事实冲突」第 3 条）。
- 无人值守运行没有接收端（proposal「事实冲突」第 6 条）；下一环的脚本执行者若按无人值守运行设计，
  需要重新裁决。
- `Trigger::Manual` 与 `cron_run_now` 只存在于在途 change 的实现分支，master 上没有；实现期以归档后的
  实际形态对齐。
- 提示锚点与时长依赖既有 toast 归属解析；与在途 change `fix-cron-rejection-notice-dec21` 都动 cron 的
  app 内提示，两者都落地时按归档后的既有口径对齐，MUST NOT 各写一套。
