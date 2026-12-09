# Proposal: 全应用重启后恢复「已停止」与「已按你的消息转向」两种中断标注

- Change ID: fix-harness-restart-marks-dec08
- 日期: 2026-12-08
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录：
> 节点 1（提案评审）：**Alex 2026-12-08 已裁决**，原话：「好，采纳你的建议。」——
> 另立一个小的 change，让两种 assistant meta 标注（「已停止 / Stopped」D383、
> 「已按你的消息转向 / Steered by your message」D1131）在**全应用重启**后都存活。
> **追加裁决（同日，原话「采纳你的推荐方案 A。」）**：标注必须跨**任意次数的重启 / 恢复跳数**
> 存活——恢复派生文件以位置键控的标注种子把并集接力下去（方案 A）。
> 范围恰为本 proposal 的 What Changes；范围之外见 Non-goals。
> 节点 2（归档评审）：见文末「节点 2：归档记录」（由编排方在归档前填写）。

> **有序 change 链**：`fix-steer-mark-dec08` 仍是活跃 change，同样 MODIFIED「运行中消息注入
> （steer）」requirement。本 change 是它之后的**下一环**：本 delta 的 steer 块以前者的活跃
> delta 文本为基线（含「已按你的消息转向」新文案与「只在可见正文时出现」判据），归档时
> **必须先归档 `fix-steer-mark-dec08`、再归档本 change**（乱序归档会用更早的基线整块覆盖
> living，静默抹掉前一环的增量——见 `docs/process/openspec-workflow.md`「有序 change 链」）。

## Why

两种中断标注的**事实已经在留存里**，缺的只是恢复时的投影：

- 用户停止：`src-tauri/src/harness/turn.rs` 的 `abort_turn`（约 L1742-1772）在响应落盘之后写
  `turn_aborted` sidecar（可选 reason code），面板消息标 `status = "stopped"`；
- steer 抢占：同文件 `steer_interrupt_turn`（约 L1881）写 `turn_steer_interrupted` sidecar，
  面板消息标 `status = "steer_interrupted"`（`fix-steer-mark-dec08` 起只在被抢占响应有可见
  正文时落这条面板行）。

同一次 app run 内，标注随内存面板快照存活；**全应用重启后**面板由 JSONL 重建
（`harness.rs::resume_session` → `restored_panel_messages`），重建出的 assistant 行 `status`
恒为 `None`，两种标注因此消失。这与「标注是已发生事实的呈现」矛盾：同一份留存，重启前看得见、
重启后看不见。Alex 2026-12-08 采纳「单独立项修掉」的建议（原话「好，采纳你的建议。」）。

## What Changes

逐条对应 `specs/harness/spec.md` 的两条 MODIFIED requirement（均整块替换）：

1. **停止标注跨重启（「发送与停止」）**：恢复路径从 `turn_aborted` sidecar 投影 `stopped`——
   标注落在**产出该被停止响应**的 assistant 行；该响应无正文（中断落在工具执行段）时落在
   **被中断轮**最后一条 assistant 行（D383 live 口径的逐字复刻），MUST NOT 越过轮次边界误标
   此前轮次。
2. **转向标注跨重启（「运行中消息注入（steer）」）**：从 `turn_steer_interrupted` sidecar 投影
   `steer_interrupted`，可见性判据与 live 同源——只在该被抢占响应产出了可见正文
   （`turn::has_visible_text`，`trim` 后非空）时出现；只有思考 / 只有空白字符的抢占轮不出现。
3. **停止标注的可见行规则（评审 r1 P2-1 + r2 P2-3 + r3 P2-4，Alex 裁决乙）**：被停止段
   有**可见**正文时标注它自己的行；只有空白字符时按「该响应无正文」处理、回落到本轮最后
   一条可见 assistant 行——live 的 `abort_turn` 只为可见正文落停止行，
   `Session::mark_last_assistant_stopped` 只取本轮最后一条可见行（普通工具轮的空白正文行
   不承接），且不覆写已标 `steer_interrupted` 的行、最后一条可见行被转向时不回退到更早行；
   恢复路径用同一 `has_visible_text` 判据（自己那行与回落都只认可见行）。本轮没有可见行、
   或最后一条可见行已被 steer 转向时，恰好零条停止标注。
4. **本文件内的行定位**：sidecar 都是**响应落盘后立刻写**的，恢复时用文件顺序里最近一条
   `llm_response` 定位它描述的那条响应；恢复面板重建同一次遍历里已经知道每个 wire 项的产出
   响应（既有 ts 归属机制扩展为 `restored_item_origins`），据此把标注贴到正确的行——
   多响应轮不会贴到「整轮最后一行」。
5. **跨任意跳数的恢复链（Alex 方案 A）**：恢复派生文件发布时，把已恢复历史的标注写成一条
   `panel_marks_seed` 记录，位置键 = **恢复项在派生文件重建面上的位置**（首条真实请求
   messages 的前缀），不是旧文件的 `llm_response` 下标；下次恢复把种子与本文件 sidecar 投影
   合并，逐跳重写种子 → 标注跨任意次重启 / 恢复存活。撤回派生文件在前缀历史原样保留时沿用
   同一种子（面板与前缀重建面对不齐时 fail closed，不携带标注）。
6. **旧留存兼容**：没有这些 sidecar / 种子的旧 JSONL 恢复时无标注、无错误（不推断、不迁移）；
   格式漂移的种子位置在落地前校验（越界 / 非 assistant 行 / 未知 status 一律忽略）。
7. **压缩边界**：压缩把历史并入摘要后，被压缩历史的标注可随压缩丢弃（Alex 方案 A 的既有边界）。
8. **测试与验收**：Rust 单测用真实 JSONL 夹具覆盖停止 / steer 有正文 / steer 只有思考 /
   steer 只有空白 / 多响应轮落位与轮次边界 / 旧留存无 sidecar / 2 跳与 3 跳恢复链 / 种子与
   文件内 sidecar 合并 / 非法种子 / 撤回派生文件种子，并逐条做反向必红；验收场景 910 覆盖
   「两种现场 → 重启 → 恢复 → 再重启 → 再恢复」的真机链路（本批不跑，native 待真机批）。

## Non-goals

- **不改 live 路径**：两种标注的 live 判据、文案、DOM 落位与样式逐字不变；本 change 只补
  恢复路径（`status` 在恢复面板上的投影）。
- **不改 D1134**「未执行：被你的消息打断」（被抢占轮里未执行的工具调用），也不改其它 sidecar
  （approval / llm_error / loop_max_reached / subrun 等）的恢复语义。
- **不复制旧文件的 sidecar**：跨链只用一条位置键控的 `panel_marks_seed` 种子（方案 A 已由
  Alex 裁决）；不给 `llm_response` / 中断 sidecar 补行身份或 call id，也不改写旧文件。
- **压缩后历史标注不保留**：压缩把历史并入摘要后，被压缩历史的标注可丢弃（已裁决边界）。
- **不改空白 assistant 行的渲染**：普通工具轮仍可能留下 body 为空的 assistant 行；本 change
  只保证它不承接停止标注，行本身的渲染边界（前端 trim）不变。

## Impact

- **影响的 specs**：`harness`（MODIFIED ×2：「发送与停止」+「运行中消息注入（steer）」）。
- **影响的代码/系统**：
  - `src-tauri/src/harness.rs`：`resume_session` 的恢复面板重建；`restored_item_origins`（原
    `restored_messages_ts` 的时间归属扩展为「ts + 产出响应」）、`restored_panel_marks`（本文件
    sidecar → 行）、`seeded_panel_marks` / `merged_panel_marks`（跨链种子 ∪ 本文件投影）、
    `withdraw_seed_marks`（撤回派生文件的种子，面板对不齐时 fail closed）。
  - `src-tauri/src/harness/jsonl.rs`：`panel_marks_seed` 记录 kind 的写 / 读（`panel_marks_seed_payload` /
    `panel_marks_seed`），随 `create_restore` 的 initial_records 落盘。
  - `src-tauri/src/harness/turn.rs`：`has_visible_text` 提升为 `pub(crate)` 并更新文档（新增
    第三个消费者：恢复投影），判据本身不变。
  - `src-tauri/src/harness/lazy_restore_tests.rs` / `withdraw_tests.rs`：真实 JSONL 夹具的恢复 /
    链式恢复 / 撤回种子断言。
  - `scripts/acceptance/scenarios/910-harness-restart-marks.md` + 对应 fixture + `COVERAGE.md`。
- **不影响的既有行为**：live 面板的其余行为（除 P2-1 修复的「停止覆写转向标注」争用外）、
  快照（webview 重载 / 中途接管）恢复、既有 `llm_request` / `llm_response` 的记录格式与记录
  时机、会话列举 / 撤回 / 压缩 / 子运行。**新增一条 `panel_marks_seed` 记录 kind**（恢复派生
  文件的继承标注种子，见 What Changes 5）；旧代码不认识该 kind，读路径按未知记录忽略。
- **关联约束**：REVIEW.md「同一语义两处真源」条（可见性判据只有 `has_visible_text` 一个来源）、
  「断言等价于子串，没有区分度」条（新断言逐条反向必红）；openspec-workflow 的 MODIFIED
  整块替换 / 有序 change 链 / 反向必红；AGENTS.md 真机验收套件节（新行为附带验收场景）。

## 节点 2：归档记录（实现完成后由编排方填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 方案 A（跨链种子）`bce060c6` + r1 `5f614a46` + r2 `ef7299d0` + r3 `65f18719`（基线 master `80914f7c`；单跳初版 `63c76bc4` 已被取代） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0 @ `65f18719`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-harness-restart-marks-dec08/gate-quick-r3-fix.log`；cargo test `1376 passed; 0 failed; 1 ignored`）；`lazy_restore_tests` `31 passed`、`withdraw_tests` `35 passed`、`steer_tests` `25 passed`（同目录 `rust-*-r3.log`）；反向必红日志 `rust-red-*.log`（含 P2-1 / P2-3 / P2-4 各现场与种子三个校验子条件） |
| native PASS | 是 | 场景 910 真机 PASS（lead 2026-12-09 11:39，DSH driver，dev flavour；`.local/acceptance/2026-12-09/910-harness-restart-marks/status.txt` = PASS，28 断言、0 FAIL；日志 `.local/missions/batch-dec08/native-run-1.log`） |
| archived | 是 | 归档提交 `55ebd94b`；`--archived` PASS（2 条 MODIFIED / 50 段 / 人工恢复 0 / 声明认领 0）；归档后 `validate --all --strict` `Totals: 39 passed, 0 failed (39 items)` |

**门禁重跑说明（失败归因）**：
- r2 实现 tip 的首次 `gate.sh quick` 在 cargo-test 一项红
  （`withdraw_tests::withdraw_with_tools_requires_confirmation_without_side_effects`「预览不得删除 A」，
  `GATE RESULT: 12/13`，`gate-quick-r2-fix.log`）。归类 = **测试 oracle 缺陷（既有夹具析构顺序）**：
  `withdraw_tests.rs:25-33` / `steer_tests.rs:31-38` 的 `Fixture` 字段顺序是 `_lock` 在 `_env` 之前，
  Rust 按声明序析构 ⇒ 先放 XDG 锁、后由 `XdgGuard` 复原 `XDG_CONFIG_HOME`，并发用例可落进真实
  `~/.config/lumir`。缺陷早于本 change 存在；**由 lead 另立 change 修复，本分支不改夹具**。复跑
  （单独 / 模块 / 全量 cargo test / 整个 gate）均 PASS：`cargo-test-r2-retry.log` /
  `gate-quick-r2-fix-retry.log`。不计本 change 的产品缺陷。
- 一次 `docs-check.sh` 的「验收场景契约」检查偶发红：**待归因，无日志**（当时只留在终端输出，
  未落盘；同 tip 复跑 `docs-check-r2-tip.log` 与最终 gate 的 docs-check 均 PASS）。

**归档前（五要件）** — 2026-12-09：

1. **方案已批准**：节点 1 Alex 2026-12-08 原话见文首（「好，采纳你的建议。」+ 同日追加「采纳你的推荐方案 A。」）；实现 `bce060c6` + r1–r3 返修 `5f614a46`/`ef7299d0`/`65f18719` 均在批准范围内，实现期未扩 scope。
2. **独立 reviewer**：r1–r3 changes-requested（P2-1/P2-2/P2-3/P2-4、P3 若干）→ r4 clean 绑 tip `eb2616b0`（merge hold 仅因 `scripts/acceptance/COVERAGE.md` 生成文件与 master 冲突，合并时重生成；`.local/reviews/fix-harness-restart-marks-dec08/review-r{1..4}.md`）；合并 `ad4b9226`。
3. **tasks**：全部勾选（5.3 真机、6.3 队列条目、6.4 节点 2 记录本批勾选）。
4. **门禁与真机证据**：machine PASS 见上表（`GATE RESULT: 13/13 PASS（SKIP 0）` exit 0）；native 910 真机 PASS（指针见上表 native PASS 行）。
5. **规格对账**：harness 2 条 MODIFIED；`validate --all --strict` PASS；`openspec-archive-check` 门禁模式 PASS；归档队列条目唯一。

**归档顺序**：本 change 是有序链 `fix-steer-mark-dec08` → `fix-harness-restart-marks-dec08` 的第二环；前一环已归档（提交 `0ee7f95e`、`--archived` PASS），本环据此归档。

**归档后** — 2026-12-09：

- 归档提交：`55ebd94b`。
- 包装器输出：`node scripts/openspec-archive.mjs fix-harness-restart-marks-dec08` → `Task status: ✓ Complete`；`harness: update`，`~ 2 modified`（`Totals: + 0, ~ 2, - 0, → 0`）；`Change 'fix-harness-restart-marks-dec08' archived as '2026-12-09-fix-harness-restart-marks-dec08'`。
- 修链读数：`归档后修链 0 处（扫过 4 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 743 条相对链接，全部可达）`。
- `--archived`：`node scripts/openspec-archive-check.mjs --archived fix-harness-restart-marks-dec08` → `PASS（2 条 MODIFIED，对比 50 段；人工恢复 0 段，声明认领 0 段）`。
- 归档后 `validate --all --strict` → `Totals: 39 passed, 0 failed (39 items)`。
