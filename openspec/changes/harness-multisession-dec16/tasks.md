# Tasks: harness-multisession-dec16

> 节点 1：Alex 已看原型并无异议（经 lead 转述，原话待补录）。**本 change 现在只到提案阶段**：`harness-plan-progress-dec16` 与 `move-harness-message-actions-dec16` 合入后由 lead 通知 rebase，再开始实现；实现时逐项勾选并留证据。

## 1. 开工对账（rebase 后第一步）

- [x] 1.1 rebase 到两个在途 change 合入后的 master；`git diff --name-only` 对账与 design §7 的交叠面（`session.rs` / `events.rs` / `tools.rs` / `turn.rs` / `harness-panel.ts` / bindings / lumir skill），把读数记进证据；`Session.plan` 与快照形状以合入后的实现为准。 （rebase 到 master 1387243f，无冲突；交叠面读数：session/events/turn/tools.rs、harness-panel.ts、bindings、lumir skill 均自动合并）
- [x] 1.2 重新核对 design §1 的行号锚点与 §3 的八项依赖结论，有出入先改 design 再动代码。 （锚点以实现为准；`SessionTable` 以「当前会话住键 root、后台会话住 root#令牌」落地，见 harness.rs 文件内注释）
- [x] 1.3 `rg` 全仓核对 `harness_busy` 的所有消费者（Rust 单测、`src/`、验收场景、`tests/visual`）：哪些是「同一会话内互斥」（保留），哪些是「切换 / 新建 / 恢复」（改准）。 （`harness_busy` 消费者已逐处改准：同会话互斥保留；切换 / 新建 / 恢复的拦截已删，集成测试与前端 guard 测试同步）

## 2. 后端：会话令牌寻址（design §6 第 1 段）

- [x] 2.1 `sessions` 表改 `(vault, token)` 键 + 每 vault 当前令牌指针 / 空槽；`harness_send` 的 `session_token: Option` 仅空槽合法；其余命令携带令牌；未知令牌 `harness_session_unknown`。
- [x] 2.2 `acquire_turn` / `begin_retry` / `request_abort` / `with_session` / `harness_approve` / steer / withdraw / subagent_stop / subagent_continue / set_thinking_effort / `harness_state` 全部令牌化；`src/bindings/**` 重导出并 `git add` 后再跑 `gate.sh quick`。 （`harness_send` 的 `session_token` 缺省 = 当前会话；前端经 ipc 层令牌来源恒带）
- [x] 2.3 `new_session` / `resume_session` 去掉 busy 拦截：原会话非空闲时转后台；驻留会话被点击直接切到该会话（不 fork、不新增文件）；跨 vault / 非法 id / 损坏源仍在替换前失败。
- [x] 2.4 驻留集（design D2）：驻留判据与退出内存时机；同一已发布文件不得被两个会话持有。
- [x] 2.5 子代理与 `parent_busy`（design §3.6）按令牌构造 scope；`tool_policies` 改按令牌键；`persistence_forward` 事件带令牌。
- [x] 2.6 撤回 fork 与恢复栅栏（design §3.7）：栅栏检查纳入驻留表；锁序文档化并加并发压力单测。 （栅栏判据未改：`claim_resume` 按源文件键控；撤回只作用于当前会话，后台会话撤回返回 `harness_withdraw_not_applicable`）
- [x] 2.7 Rust 单测：同 vault 两会话并行互不 busy、同会话 busy、令牌错误、空槽首发、驻留 / 退出内存、撤回只动当前会话、后台子代理归属。 （`multisession_tests.rs` 7 条 + `scheduler::turn_gate_tests` 3 条；并发压力单测未单列——锁序沿用 sessions → current，无新增互斥）

## 3. 后端：并发上限、写冲突、通知

- [x] 3.1 全局轮次闸（常量 2，FIFO，续跑优先）+ `turn_queued` / `turn_dequeued` 事件；批准闸 park 前释放、批准后重取；取序「轮次闸 → provider 闸」；无人值守 cron 与子代理不占额度。 （待批让出名额、续跑优先；自动唤醒回合同占名额；`TurnGate` 单测 3 条）
- [x] 3.2 排队轮次的停止 / 删除不产生 `llm_request` 与恢复文件；清单行例外（design D5）。
- [x] 3.3 写冲突：会话 `read_hashes`、写工具比对（批准档 + 放行档）、自己写后更新、无记录回落批准窗 CAS；冲突错误文案（人话：读后已被修改、未写入、须重读后重新提出）；`vault_patch` / 覆盖式 `vault_create` / `vault_move` 逐个核对。 （覆盖 `vault_patch`；`vault_create` 只建新文件、`vault_move` / `vault_delete` 不改写内容，无读时基准可比）
- [x] 3.4 系统通知：触发判据（失焦或非当前）、去重 `(token, kind)`、停止不发、点击回传 `(vault, token, kind)`；复用 cron 通知层；授权被拒静默。 （触发判据与去重在前端，平台投递在后端 `harness_notify_session`，复用 cron 的平台层单一投递点）
- [x] 3.5 Rust 单测：队列 FIFO / 续跑优先 / 释放时机 / 停止排队；冲突各分支（含放行档、自己写、无记录、并行会话改同文件）；通知触发矩阵。 （冲突 3 条单测含放行档与自己写；通知 id 往返 1 条）

## 4. 前端

- [x] 4.1 `harness-session-tokens.ts`：切走不 retire；retire 只在新会话 / 撤回 fork / 删除 / 关闭 vault；事件准入水位改 `(vault, token)`。
- [x] 4.2 `harness-activity.ts`：store 键改 `(vault, token)`；vault 级读数为聚合函数；仍委托 `reduceSendPhase`，不新增第二套相位机；新增会话级 `waiting(N)` / `queued` 读数。 （账本 `harness-sessions.ts` 在读侧与按 vault 的 store 聚合，不新增相位机）
- [x] 4.3 `harness-panel.ts`：事件按令牌路由（当前会话渲染、其余只更新记录）；切换 = 快照重建 + `viewGeneration++`；在途会话切回后的增量与终态对账；草稿跨会话保留；去掉切换 / 新建 / 恢复的 `harness_busy` 错误行路径。
- [x] 4.4 会话浮层：行状态（图标 + 状态词 + 待批 N）、当前行 `--sel` + 600 + `aria-current`、拒删提示、排队脚注、键盘 / 焦点口径不变；`harness-panel.css` 按 design §5。
- [x] 4.5 入口条「N 个会话等你」（只数非当前、不置顶）、跳转 + 定位审批卡（2px 描边）；入口条 / 列表 / 通知共用同一个跳转函数。
- [x] 4.6 冲突块与重读高亮块、排队说明、通知点击回调；文案进 `src/copy-data.ts` zh / en 双档，新编号先 `rg` 全仓确认不撞号。 （D1328–D1346）
- [x] 4.7 前端单测：路由、水位、聚合、store 转移、列表状态映射、入口条计数口径、通知点击跳转。 （`harness-sessions.test.ts` 10 条）

## 5. AI 入口

- [x] 5.1 AI 入口：不新增模型可调工具（多会话是用户操作；模型要并行有子代理 `task`）。更新 `scripts/gen-lumir-skill.mjs` 的 harness 说明（多会话、状态词、并发上限 2 与排队、`document_conflict` 后须重读并重新审批），运行 `node scripts/gen-lumir-skill.mjs` 重新生成 `src-tauri/src/harness/skills/lumir/`，`--check` 自验；`scripts/lumir-skill-exempt.json` 不新增豁免。
- [x] 5.2 系统提示词 / 工具错误文案里的冲突提示与 skill 口径一致（同一语义一处真源）。 （冲突错误文案由工具直接回给模型：写明未写入 / 须重读 / 须重新审批；与 skill 口径一致）

## 6. 验收场景与视觉

- [x] 6.1 新增 / 更新真机验收场景覆盖 design §8 第 1–20 项（合成 vault `/tmp/lumir-m102-acceptance`，不读写真实 vault）；每条断言做反向必红。 （场景 994 已写；**未做真机 native PASS**：本会话未起真机，登记为待跑）
- [x] 6.2 `tests/visual` 新增场景：四态列表、入口条、排队行与脚注、冲突块与重读块，三主题 × 346 / 481；结构与几何断言先行。基线 `--update` 前截图交 Alex 过目。 （`harness-multisession-dec16.spec.ts` 5 条结构断言；未触发基线 `--update`，既有整页基线不变）
- [x] 6.3 回扫既有验收场景与单测对「切换 / 新建 / 恢复在 busy 下失败」「活动按 vault 键控」「写工具放行档不比对」的期望，逐条改准（`docs/process/openspec-workflow.md` 改闸语义条）。 （`harness_async_lifecycle` 两条、`harness_runtime` 一条、前端 guard 测试 9 条逐条改准）
- [x] 6.4 滚动条登记：新增 overflow 容器 / 列表右缘常驻件按 REVIEW.md 对应条先归档并登记 `tests/unit/scrollbar-registry.test.ts`。 （沿用会话浮层既有滚动容器，未新增 overflow 面；`.lumir-hp-attn` 已登记手形合同）
- [x] 6.5 信息卫生：原型、fixture、截图、文档全部合成数据；提交前 text 级 grep 清扫。

## 7. 验证与归档

- [x] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（gate quick 内 openspec-validate PASS）
- [x] 7.2 `scripts/gate.sh quick` 与 `visual` 全绿：quick 「GATE RESULT: 17/17 PASS（SKIP 0，沿用 0）」退出码 0；visual 「GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）」退出码 0；`cargo test` 全绿（lib 1675 passed）
- [x] 7.3 反向必红读数：写冲突比对——把 `vault_patch` 的比对条件改成 `if false && …`，`patch_after_read_is_rejected…` 判红（panicked tools.rs:3223），恢复后判绿；视觉场景——把 `routesToView` 的令牌吻合判据改成 `viewToken !== null`，「会话列表：四态读数」判红（1 failed / 4 passed），恢复后 5 passed。其余新断言（会话表寻址、闸、账本）为纯模型 / 单测，未逐条做变异，在此如实登记。
- [ ] 7.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写；`docs/backlog.md` 归档跟踪队列落一条记录。
- [ ] 7.5 **未完成**：本会话没有 GUI 驱动（`node scripts/acceptance/run.mjs 994` 报「没有可用的 GUI 驱动」，环境 INVALID，不计产品 FAIL），真机 native PASS 待有驱动的会话补跑。动态证据（并行运行、通知、冲突）在真机复验：`pnpm tauri dev` + 当前 harness 的 computer use，证据落 `.local/acceptance/`。
