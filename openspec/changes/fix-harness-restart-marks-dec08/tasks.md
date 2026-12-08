# Tasks: fix-harness-restart-marks-dec08

## 1. 规格与提案

- [x] 1.1 `proposal.md`：Why（sidecar 已持久化、恢复面板 `status` 恒 `None` 的缺口）/ What / Non-goals /
      Impact；写明本 change 是有序链 `fix-steer-mark-dec08` → 本 change 的第二环
- [x] 1.2 `design.md`：行定位（sidecar → 最近前序 `llm_response` → 恢复项产出响应）、落位 / 可见性 /
      轮次边界规则、单一真源、已知边界与测试计划
- [x] 1.3 `specs/harness/spec.md` 写 MODIFIED ×2：「发送与停止」（停止标注跨重启）与「运行中消息
      注入（steer）」（转向标注跨重启）；后者以 `fix-steer-mark-dec08` 的活跃 delta 为基线整块复制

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

## 3. Rust 测试（真实 JSONL 夹具）

- [x] 3.1 停止轮：末条 `llm_response` 后追加 `turn_aborted`，恢复后该 assistant 行 `status = stopped`
      （`stopped_mark_is_restored_from_turn_aborted_sidecar`）
- [x] 3.2 steer 有可见正文：抢占行 `steer_interrupted`，同轮续跑行与基础轮行不误标
      （`steer_mark_is_restored_on_the_preempted_row_not_the_turn_tail`）
- [x] 3.3 steer 只有空白字符：不挂标注，且空白正文行在场（避免空过）
      （`whitespace_only_steer_response_gets_no_restored_mark`）
- [x] 3.4 steer 只有思考：无 assistant 行可标、不得伪造
      （`thinking_only_steer_response_gets_no_restored_mark`）
- [x] 3.5 多响应轮 + 被停止响应有正文：只标被停止响应自己的行，不标同轮前一段
      （`stopped_mark_attaches_to_the_aborted_response_row_in_multi_response_turn`）
- [x] 3.6 多响应轮 + 被停止响应无正文：标本轮最后一条 assistant 行，轮次边界外的行不误标
      （`stopped_mark_falls_back_to_last_assistant_of_the_aborted_turn_only`）
- [x] 3.7 旧留存无 sidecar：无标注、恢复不报错
      （`legacy_file_without_sidecar_restores_without_marks_or_error`）
- [x] 3.8 新断言逐条反向必红实测（构造必须让它 FAIL 的输入，记录红 / 绿两次读数到
      `.local/missions/fix-harness-restart-marks-dec08/`：`rust-red-*.log` 四组 + `rust-lazy-restore-green.log`）

## 4. 验收场景（真机待跑）

- [x] 4.1 新增场景 910 `910-harness-restart-marks` + fixture `harness-mock-restart-marks-910.json`：
      同一会话先 steer 抢占再停止，重启 app 后从会话浮层恢复，断言两条标注按序落各自半截回答
- [x] 4.2 `node scripts/acceptance/coverage.mjs` 重生成 `COVERAGE.md`，`--check` 通过
- [ ] 4.3 **待真机执行**：场景 910 在真实 WKWebView 下跑一遍（本 worker 不跑真机套件；编排方排真机
      批跑，证据落 `.local/acceptance/`、native PASS 待补）

## 5. 门禁与记录

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 5.2 `scripts/gate.sh quick` 通过（结果与退出码写进 mission 报告，不在此勾选里复述）
- [ ] 5.3 `docs/backlog.md` 归档跟踪队列落一条记录（tasks 全勾的 change 的机器判据；本 change 的
      native 项未勾，故 machine 判据不要求；归档前由编排方在 backlog 卫生腾行后补条目并复跑 docs-check）
- [ ] 5.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released /
      machine PASS / native PASS / archived）；失败项按「失败与 finding 归类」四类归因，不混算
