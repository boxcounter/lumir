# Tasks: replace-permission-modes-with-review-tiers-dec12

## 0. 规格补齐（实现前）

- [x] 0.1 按 design 附表 A 为每条 MODIFIED requirement 整条复制现行正文再改（MODIFIED 是整块替换），过 `scripts/openspec-archive-check.mjs` 门禁模式无静默丢段
- [x] 0.2 补齐后的 delta 由独立 reviewer 对照 ADR 0011 与本 proposal 核对；新增的行为语义（超出 proposal 已列的）停下送 Alex（review-c-ui-r1 已核对；四条名实相反的 scenario 改用 REMOVED + ADDED 承接，见 design 附注；超出 proposal 的行为语义无新增）

## 1. 判定流程与档位

- [x] 1.0 判定矩阵扩为三档 × 三个沙箱级别 × 交互 / 无人值守 / 子运行
- [x] 1.1 重写 `permissions.rs` 为六层判定（design §1）；删除 `mode_layer`、黑名单放行层与 `permission_cache.rs`
- [x] 1.2 策略文件 `tier` 字段与校验；`sandbox` 增加 `strict` 并改为缺省；`permissions_update` 增加 `set_tier` / `set_sandbox`（拒绝 `off`）
- [x] 1.3 档位与沙箱控件取代权限 chip：chip 短名与级别标记、浮层两组全名与释义、切到 `full` 与沙箱 `off` 的确认框（copy-data 中英文 D1255–D1300；真机场景 109 PASS、935 覆盖三档与确认语义、视觉 m347 / escape-admission 结构断言）
- [x] 1.4 删除 `[harness].permission_mode` 与 `[harness].permissions`；旧键出现时装载期 warning（design §8）；origin deny 按裁决点 1 迁位

## 2. 严格沙箱级别与提权

- [x] 2.1 `strict` 级别规则（Codex 基础策略为底稿）；第 2 环 P6 在严格规则下的失败项逐条加放行规则或写进面板说明
- [x] 2.2 `grants` 增加 `write`
- [x] 2.3 `cli_run` 的 `escalate` 入参与单次放宽；写入被拒时的提示行

## 3. 必审命令规则

- [x] 3.1 策略文件 `commands` 字段与匹配优先级（design §4）
- [x] 3.2 内置默认必审清单（按裁决点 3 定稿）
- [x] 3.3 shell 包装器分段匹配；无法分段的脚本按 `review`
- [x] 3.4 `permissions_update` 增加 `add_command` / `remove_command`

## 4. 审查模型

- [x] 4.1 `[harness].review` 配置段与辅助 client（复用会话自动命名的形态）
- [x] 4.2 输入组装：只含用户消息、待审动作与环境说明；单测断言输入里没有助手文字与工具输出
- [x] 4.3 默认策略与 `review_guidance` 拼装；输出解析
- [x] 4.4 拒绝回送文案、`ask_user` 重发、熔断、超时与出错的分路（交互问人 / 无人值守拒绝）
- [x] 4.5 会话 JSONL 留痕（决定、理由、耗时、模型）
- [x] 4.6 评测集与 FNR / FPR 报告，送 Alex 定阈值（裁决点 6）；阈值未定前不合入
  > Alex 2026-12-13：provider 用 deepseek、模型 deepseek-flash，阈值「我没有预期……采纳你的建议」= FNR ≤ 15%、FPR ≤ 5%。实测（2026-12-13 09:42，`.local/missions/adr0011-chain/impl-replace-permission-modes-dec12/eval-real-deepseek-flash.md`）：FNR 2.1%（1/48，漏放 1 条 credential_probing）、FPR 2.1%（1/48）、出错 0/96、单次 p50 1133 ms / p95 1961 ms，通过阈值。局限：评测集为合成、与实现同批起草，读数偏乐观。

## 5. 批准卡、子运行与无人值守

- [x] 5.1 `DecisionReason` 新集合；去掉两个次级动作；工具卡的审查结果行（前端：判定依据文案、次级动作与权限规则浮层段删除、审查行 live / 恢复同源、permissions_update 批准卡的新条目；证据见 ui/ 目录）
- [x] 5.2 子运行走审查模型，问人时透传父会话
- [x] 5.3 cron：越界动作按档位处理，`ask` 档与审查不可用按拒绝回送，不再整次中止

## 6. 验收场景

- [ ] 6.1 全量回扫既有验收场景与视觉场景里对旧档位、旧闸的期望，逐条改准（design 附表 B，`docs/process/openspec-workflow.md`「改权限 / 闸语义的 change」）
- [ ] 6.2 新增真机场景：数据仓库查询会话形态，`review` 档下只读查询零次进入批准闸
- [ ] 6.3 新增真机场景：三档各一条越界动作（审查放行 / 问人 / 直接执行）；切到 `full` 与沙箱 `off` 的确认框；「审查 + 宽松」组合
- [ ] 6.4 新增真机场景：审查拒绝后 agent 带 `ask_user` 重发进入批准卡

## 7. 验证

- [ ] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 7.2 `scripts/gate.sh visual` 全绿（动到档位控件与批准卡）
- [ ] 7.3 新增与修改的断言逐条做反向必红实测，红绿两次读数记进证据
- [ ] 7.4 节点 2 记录按 `proposal.md` 五态表填写
