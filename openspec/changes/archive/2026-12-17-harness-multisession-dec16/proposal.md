# Proposal: harness 同一 vault 内多会话并行

- Change ID: `harness-multisession-dec16`
- 日期: 2026-12-16
- 角色: Alex Lee（评审/裁决），AI agent（起草）
- 分支: `harness-multisession-dec16`
- 原型: `design/prototypes/harness-multisession/`（分支 `proto-multisession-dec16`，提交 `9f4affb9`；交互原型 HTML 即视觉与交互口径，NOTES.md 为场景清单）
- 节点 1: Alex 已看原型并无异议（经 lead 转述）；原话待 lead 补录。原型 NOTES 里 12 个待裁决点一律按原型现样落地，见下文「已按原型落定的裁决」。

## Why

现状：一个 vault 同一时刻只有一个会话可以在跑。后端 `RuntimeInner.sessions` 是 `HashMap<vault, Session>`（`src-tauri/src/harness.rs:107`），会话命令（`acquire_turn`、`request_abort`、`with_session`、`harness_send`、`harness_abort`）都按 vault 寻址、没有会话 id；`resume_session`（`harness.rs:703`）与 `new_session`（`harness.rs:623`）在 busy 时返回 `harness_busy`。用户在会话 A 运行中点会话 B，得到一行「错误：对话正在处理中，请稍后再试」，B 打不开；要做第二件事只能等 A 跑完或停掉它。

前端同样按单会话设计：`sessionTokens.retire`（`src/harness-session-tokens.ts`、`src/harness-panel.ts` 约 13396–13420 行）在切走时丢弃旧会话的迟到事件，`createVaultActivityStore`（`src/harness-activity.ts`）按 vault 记账，`viewGeneration` 只有一个世代。Alex 的诉求是：A 运行中可切到 B，A 在后台继续跑，可随时切回，并能知道后台会话有没有在等批准、完成或失败。

## What Changes

1. **多会话并存（harness，ADDED「同一 vault 内多会话并行」）**：会话命令全部以逻辑会话令牌显式寻址，`harness_busy` 收窄为同一会话内互斥；切走不中断、不作废令牌；后台事件按令牌路由到活动记录，只有当前会话渲染 transcript；批准卡只在所属会话渲染；后端只驻留在途 / 排队 / 待批 / 未读会话。
2. **会话列表与入口（ADDED「会话列表的后台状态与入口」）**：列表行加状态（运行中 / 待批 N / 完成未读 / 失败 / 排队中）与状态词，当前行用 `--sel` + 600 + `aria-current`；顶部「N 个会话等你」只数非当前；待批不置顶；失败不自动重试。
3. **全局并发上限 2 与排队（ADDED「会话并发上限与排队」）**：超出排队，显示「排队中 · 限速等待中」；等待批准释放名额；无人值守 cron 与子代理不占额度。
4. **写冲突检测（ADDED「写冲突检测与重新审批」）**：读时内容 hash、写时比对，不符 `document_conflict` 且不写入，agent 重读后重新提出审批；批准档与放行档同一规则。
5. **系统通知（ADDED「后台会话事件的系统通知」）**：待批 / 完成 / 失败在「应用失焦 或 非当前会话」时通知，只跳转不放动作，复用 cron 的通知层。
6. **MODIFIED「会话边界」**（以腾名 + ADDED 整条替换，因为场景换名）：内存态由「一个 vault 一个活跃会话」改为多会话并存；新建 / 恢复 / 切换在 busy 下不再失败；列表可显示驻留中的未发布会话与当前行标记；打开期间状态读数可就地更新。对应 `openspec/specs/harness/spec.md` 的 521 / 525 行及归档 change `avoid-session-restore-duplicates-nov24` 带来的「busy 下失败」条款。
7. **MODIFIED「面板收起与跨 vault 的活动在场」**：活动记录由 vault 键细化为 vault + 会话令牌键，vault 级读数（标题栏钮、切换器行）改为该 vault 全部会话的聚合。
8. **AI 入口**：见 tasks 5.x。该能力是用户对会话的并行操作，不新增模型可调工具；重新生成 `lumir` skill 正文并补多会话说明，让模型能回答「能不能同时开两个会话」。

### 已按原型落定的裁决（lead 转述，实现不再回问）

- 「N 个会话等你」只数非当前会话；列表待批不置顶；通知只跳转，不放审批动作。
- 全局并发上限 2，超出排队，显示排队中 / 限速等待中。
- 写冲突靠读时内容 hash 写时比对拒绝，agent 重读后重提审批。
- 失败不自动重试。
- 后台待批 / 完成在应用失焦或非当前会话时发系统通知。
- 审批卡只在所属会话渲染。
- 原型 NOTES 其余倾向（未读只挂列表 + 通知、「完成未读 / 已完成」分词、通知去重 sid + kind、删除口径沿用 D420、未决批准不超时）同样按原型。

### 起草期补充的取舍（请 lead / Alex 过目，都有默认值）

- **等待批准是否占名额**：默认**释放**（见 design D4）。不释放的话，两个未处理的批准卡就能把名额占满，第三个会话永远排队；代价是批准后要重新排队。
- **并发上限是代码常量不是配置键**：沿用 `scheduler.rs` 安全绳先例；原型把 2 称为演示值，此处按常量 2 落地。
- **后端只驻留必要会话**（design D2）：空闲且已查看的会话切走后仍退出内存，再点走既有恢复路径（会 fork 新文件，与今天一致），不做「所有会话常驻」。
- **排队中的首次发送会话需要出现在列表里**（design D5）：它还没有 `llm_request`，文件未发布，要给「驻留会话」开一个清单行例外，否则切走后无法切回。

## Non-goals

- 不做会话重命名 / 搜索 / 分组（沿用探针期禁令）。
- 不做通知上的采纳 / 拒绝按钮，不做通知授权 / 静音开关，不做同会话多事件合并。
- 不做跨 vault 差异化额度，不做排队优先级与超时重试，不做自动合并写冲突，也不在批准卡上叠「期间谁改了什么」。
- 不改持久化格式（JSONL 记录与文件名不变）、不改子代理自身的并发配置、不改无人值守 cron。
- 不为每个会话常驻一棵 transcript DOM（切换仍以快照重建）。
- 不保留 `harness_busy` 对「切换 / 新建 / 恢复」的兼容分支：这三处没有读者（单用户应用，错误行是唯一消费者），直接切断。

## Impact

- 影响的 specs：`harness`（MODIFIED 1 条、RENAMED→REMOVED→ADDED 替换 1 条、ADDED 5 条）。`harness-subagents` 不改 requirement 文字，实现时按会话令牌核对（design §3.6）。
- 影响的代码：后端 `src-tauri/src/harness.rs`、`harness/{session,events,turn,tools,approval,scheduler,subagents,review_gate}.rs`、`src-tauri/src/commands` 与通知层 `src-tauri/src/notify.rs` / `cron.rs` 的接入点、`src/bindings/**`；前端 `src/harness-panel.ts`、`src/harness-session-tokens.ts`、`src/harness-activity.ts`、`src/harness-panel.css`、`src/copy-data.ts`；`scripts/gen-lumir-skill.mjs` 与生成物。
- 关联约束：ADR 0004（Alex 只做裁决）、REVIEW.md「同一语义两处真源」「现状断言只读一句话」等条（design §8）。
- 视觉基线：harness 面板相关整页基线会变；`--update` 前截图交 Alex 过目。
- 与在途 change 的交叠见 design §7（`harness-plan-progress-dec16`、`move-harness-message-actions-dec16`）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并 `30a6d927`（分支 tip `f8681de9`）；独立评审 review-ms r1 merge-with-fixups → r2 增量 merge（绑 `e72c555d`；`f8681de9` 仅场景 724 对账 + 诊断 warn + 回归单测） |
| released | 否 | 〔本批不打包〕 |
| machine PASS | 是 | tip `f8681de9`：gate quick「GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）」退出码 0；gate visual「GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）」退出码 0 |
| native PASS | 是 | lead 2026-12-17 复跑 994 106 108 124 714 724 183 993：8/8 PASS（`.local/acceptance/2026-12-16/summary.md`，worktree harness-multisession-dec16）；首轮 4/7 的三条 FAIL：994 为产品缺陷已修（入口条重画），108/724 为场景针过时（当前会话 × 改为直接拒删，design 第 18 条）已对账 |
| archived | 是 | 2026-12-17，归档提交与 `--archived` 读数见 docs/backlog.md 归档跟踪队列条目 |
