# Tasks: fix-harness-restart-marks-dec08

## 1. 规格与提案

- [x] 1.1 `proposal.md`：Why（sidecar 已持久化、恢复面板 `status` 恒 `None` 的缺口）/ What / Non-goals /
      Impact；写明本 change 是有序链 `fix-steer-mark-dec08` → 本 change 的第二环；记录 Alex 同日
      追加裁决「采纳你的推荐方案 A。」（跨任意跳数）
- [x] 1.2 `design.md`：行定位（sidecar → 最近前序 `llm_response` → 恢复项产出响应）、落位 / 可见性 /
      轮次边界规则、跨链种子（方案 A：`panel_marks_seed` 位置键 / 合并 / 撤回 fail-closed / 压缩边界）、
      单一真源、已知边界与测试计划
- [x] 1.3 `specs/harness/spec.md` 写 MODIFIED ×2：「发送与停止」（停止标注跨重启 / 恢复链）与
      「运行中消息注入（steer）」（转向标注跨重启 / 恢复链）；后者以 `fix-steer-mark-dec08` 的活跃
      delta 为基线整块复制；两条各含 2 跳以上链式恢复 scenario

## 2. 实现（恢复投影）

- [x] 2.1 `harness.rs`：`restored_messages_ts` 的归属遍历扩展为 `restored_item_origins`（逐项同时给
      `ts` 与产出它的 `llm_response` 下标），折叠末尾响应项记 `request_index + 1`；ts 视图由同一遍历派生
- [x] 2.2 `harness.rs`：`restored_panel_marks` 把 `turn_aborted` → `stopped`、
      `turn_steer_interrupted` → `steer_interrupted` 投影到恢复项；开始 / 无正文回落 / 可见性 / 轮次
      边界逐条对齐 live（`turn_start_request_index` + `response_ends_turn`）
- [x] 2.3 `harness.rs::resume_session` 接入：计算 origins 与 marks，`restored_panel_messages_with_users`
      只在 assistant 行消费 marks；恢复路径注释同步
- [x] 2.4 `turn.rs`：`has_visible_text` 提升为 `pub(crate)` 并更新文档（三处消费者：live 落行 /
      `steer_consumed.has_text` / 恢复投影），判据本体不变

## 3. 跨链持久化（Alex 2026-12-08 方案 A：任意跳数）

- [x] 3.1 `jsonl.rs`：新增 `panel_marks_seed` 记录 kind 与写 / 读（`panel_marks_seed_payload` /
      `panel_marks_seed`，按位置去重、后写覆盖）；模块头的 sidecar kind 清单同步
- [x] 3.2 `harness.rs`：恢复时 `seeded_panel_marks` 读出种子（位置在 `restored` 范围内 + assistant 行 +
      已知 status 才落地，否则忽略），`merged_panel_marks` 合并「种子 ∪ 本文件 sidecar 投影」（sidecar 优先）
- [x] 3.3 `harness.rs::resume_session`：发布恢复派生文件时把合并结果写成 `panel_marks_seed`（随
      `create_restore` 的 initial_records），逐跳重写形成并集
- [x] 3.4 `harness.rs` 撤回路径：`withdraw_seed_marks` 把撤回点之前的面板 status 反查回前缀项位置
      （重建面与 live 面板逐行同 role 才接回；对不齐 fail closed），随 B 的 initial_records 落种子
- [x] 3.5 压缩边界：被压缩历史的标注随压缩丢弃（不写进 compact 文件的种子）；本文件新发生的停止仍由
      本文件 sidecar 投影

## 4. Rust 测试（真实 JSONL 夹具）

- [x] 4.1 停止轮：末条 `llm_response` 后追加 `turn_aborted`，恢复后该 assistant 行 `status = stopped`
      （`stopped_mark_is_restored_from_turn_aborted_sidecar`）
- [x] 4.2 steer 有可见正文：抢占行 `steer_interrupted`，同轮续跑行与基础轮行不误标
      （`steer_mark_is_restored_on_the_preempted_row_not_the_turn_tail`）
- [x] 4.3 steer 只有空白字符：不挂标注，且空白正文行在场（避免空过）
      （`whitespace_only_steer_response_gets_no_restored_mark`）
- [x] 4.4 steer 只有思考：无 assistant 行可标、不得伪造
      （`thinking_only_steer_response_gets_no_restored_mark`）
- [x] 4.5 多响应轮 + 被停止响应有正文：只标被停止响应自己的行，不标同轮前一段
      （`stopped_mark_attaches_to_the_aborted_response_row_in_multi_response_turn`）
- [x] 4.6 多响应轮 + 被停止响应无正文：标本轮最后一条 assistant 行，轮次边界外的行不误标
      （`stopped_mark_falls_back_to_last_assistant_of_the_aborted_turn_only`）
- [x] 4.7 被停止轮从未产出 assistant 正文：不标、也不回头误标上一轮
      （`stop_with_no_assistant_row_in_turn_gets_no_mark`）
- [x] 4.8 旧留存无 sidecar：无标注、恢复不报错
      （`legacy_file_without_sidecar_restores_without_marks_or_error`）
- [x] 4.9 2 跳恢复链：恢复 → 发一轮 → 重启 → 恢复派生文件，标注仍在
      （`interrupted_marks_survive_a_second_restore_hop`）
- [x] 4.10 3 跳恢复链逐跳断言（`interrupted_marks_survive_three_restore_hops`）
- [x] 4.11 继承种子 + 派生文件新停止 sidecar 合并成两条标注
      （`inherited_seed_marks_merge_with_file_local_sidecar_marks`）
- [x] 4.12 非法种子（越界 / 非 assistant / 未知 status）忽略且不误标
      （`malformed_seed_marks_are_ignored_fail_closed`）
- [x] 4.13 撤回派生文件（`withdraw_seed` + `panel_marks_seed`，无 llm_request）恢复出标注
      （`withdraw_derived_seed_marks_are_restored`）
- [x] 4.14 撤回写侧：对齐时接回、对不齐 fail closed
      （`withdraw_carries_interrupted_marks_into_the_restored_seed` /
      `withdraw_seed_marks_fail_closed_when_the_panel_does_not_align`）
- [x] 4.15 新断言逐条反向必红实测（记录红 / 绿读数到
      `.local/missions/fix-harness-restart-marks-dec08/`：`rust-red-*.log` 九组 + 绿基线日志）

## 5. 验收场景（真机待跑）

- [x] 5.1 场景 910 `910-harness-restart-marks` + fixture：同一会话先 steer 抢占再停止，重启 app 后
      从会话浮层恢复、断言两条标注按序落各自半截回答；再发一轮 → 二次重启 → 恢复派生文件，断言
      标注仍在（≥2 跳）
- [x] 5.2 `node scripts/acceptance/coverage.mjs` 重生成 `COVERAGE.md`，`--check` 通过
- [x] 5.3 场景 910 真机 PASS（lead 2026-12-09 11:39，DSH driver，dev flavour；安装版未运行、无需暂停）：
      证据 `.local/acceptance/2026-12-09/910-harness-restart-marks/status.txt` = PASS（28 断言，0 FAIL；
      日志 `.local/missions/batch-dec08/native-run-1.log`）

## 6. 门禁与记录

- [x] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 6.2 `scripts/gate.sh quick` 通过（结果与退出码写进 mission 报告，不在此勾选里复述）
- [x] 6.3 `docs/backlog.md` 归档跟踪队列落一条记录（tasks 全勾后 machine 判据要求；本批补条目）
- [x] 6.4 节点 2 记录已按「节点 2：归档记录」五态表填写（见 proposal.md；native 910 真机 PASS、
      reviewer r4 clean 绑 `eb2616b0`）

## 7. 评审 r1 处置（changes-requested，tip a8a672ea）

- [x] 7.1 P2-1（产品缺陷，Alex 裁决乙）：live `Session::mark_last_assistant_stopped` 不再覆写
      已标 `steer_interrupted` 的行；恢复回落只认可见行、最后可见行被转向时不回退。live 单测
      （session 两条 + steer_tests 两条真 turn 循环）与恢复单测（现场 1 / 现场 2 / 不回退）覆盖，
      反向必红见 `rust-red-live-stop-overwrite.log` / `rust-red-restore-{stop-overwrite,invisible-target}.log`
- [x] 7.2 P2-1 规格与设计：`发送与停止` + steer 两条 delta 各补「停止不覆写转向标注」「空白
      抢占不承接停止标注」scenario 与正文；design §4 补 live 两处对齐规则
- [x] 7.3 P2-2（测试 oracle）：场景 910 第二跳按「恢复后 mock 游标归 0」重写——第二跳发送后等
      `responses[0]` 的三片收口（末片「后面还有。」），派生会话用该末片识别；fixture 去掉未消费
      的第 4 条响应；场景头写明游标规则（不改产品行为）
- [x] 7.4 P3-1（测试 oracle）：新增 `seeded_marks_validate_position_role_and_status`，越界 /
      非 assistant / 未知 status 三个子条件各自可判红；补齐缺失红读数（thinking-only、legacy、
      malformed、撤回派生、用例 11 合并）——红日志见 `.local/missions/fix-harness-restart-marks-dec08/rust-red-*.log`
- [x] 7.5 P3-2（制品口径）：design §1/§2 旧表述改准（改 live 一处 + 新增种子记录）、proposal
      「不影响的既有行为」去掉「不改 JSONL 记录格式」、harness.rs 的 design §9→§6 与
      `resume_session` 文档补种子
- [x] 7.6 复审前复跑：`scripts/gate.sh quick` + `lazy_restore_tests`（28 passed）+ `withdraw_tests`（35 passed）（新 tip `5f614a46`；读数见 mission 证据目录）
- [x] 7.7 P2-3（产品缺陷）：live `abort_turn` 只为可见正文落停止行、`mark_last_assistant_stopped`
      只取本轮最后一条可见行；恢复的「响应自己那行」分支改用 `has_visible_text`；本轮无可见行
      时恰好零条停止标注。live（真 turn 循环 2 条）+ 恢复（2 条）用例，红日志
      `rust-red-live-whitespace-stop-row.log` / `rust-red-abort-whitespace-panel-row.log` /
      `rust-red-restore-whitespace-primary.log`；design §4/§7/§8 与 delta 同步
- [x] 7.8 P3-3（测试 oracle）：场景 910 的「已停止」落位加负向前瞻（两串之间不得出现
      `q910-CHAIN`），错贴到第二跳末尾回答必红；body 记录反向必红理由
- [x] 7.9 复审前复跑：`scripts/gate.sh quick`（`GATE RESULT: 13/13 PASS（SKIP 0）` exit 0）+ `lazy_restore_tests`（30 passed）+ `withdraw_tests`（35 passed）+ `steer_tests`（24 passed）（新 tip `ef7299d0`；首跑 cargo-test 的 withdraw 隔离偶发红与复跑读数见 proposal 节点 2 的门禁重跑说明）
- [x] 7.10 P2-4（规格条文与实现矛盾，wordonly）：把「被停止段只有空白字符 ⇒ MUST NOT 落
      停止标注」改成与实现一致的口径——按「该响应无正文」回落到本轮最后一条可见行；仅当本轮
      无可见行 / 最后一条可见行已被 steer 转向时不落。同步 spec 正文 + scenario、design §4/§7、
      proposal What Changes 3；新增 live + 恢复探针现场用例
      `live_whitespace_stop_segment_falls_back_to_visible_row` /
      `restore_whitespace_stop_segment_falls_back_to_visible_row`；红日志
      `rust-red-{live,restore}-whitespace-stop-no-fallback.log`
- [x] 7.11 proposal 节点 2 的门禁重跑说明改准：withdraw 偶发 = **测试 oracle 缺陷（既有夹具析构
      顺序：`_lock` 先于 `_env` 释放，XDG 被复原成旧值；lead 另立修复，本分支不改夹具）**；
      docs-check 偶发 = **待归因，无日志**（当时只在终端）
- [x] 7.12 复审前复跑：`scripts/gate.sh quick`（`GATE RESULT: 13/13 PASS（SKIP 0）` exit 0）+ `lazy_restore_tests`（31 passed）+ `withdraw_tests`（35 passed）+ `steer_tests`（25 passed）（新 tip `65f18719`；读数与红日志见 mission 证据目录）

