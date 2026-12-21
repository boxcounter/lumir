## MODIFIED Requirements

### Requirement: 审查模型

档位为 `review` 时，越界动作 SHALL 交给审查模型判定。审查模型的 provider 与模型 SHALL 由全局 `[harness].review` 指定，缺省取会话的 provider 与模型，以低推理档、无工具、独立超时调用。审查输入 SHALL 只包含本会话的用户消息、待审动作（工具名、完整参数、`purpose` / `justification`、cwd、vault 名称、命中的规则）与环境说明（沙箱读写边界摘要、当前 vault 的 `review_guidance`），MUST NOT 包含主 agent 的文字、思考与任何工具输出。审查输出 SHALL 为放行或拒绝加理由。放行时动作照常执行，工具卡显示「已由审查模型放行」与理由首句。拒绝时理由 SHALL 回送主 agent，并写明不得换一种方式达成同一结果、可以换更安全的做法或带 `ask_user` 重新发起。同一回合内连续 3 次被拒、或最近 50 次审查中 10 次被拒时，系统 SHALL 中断该回合并在面板说明原因。审查超时或出错时，交互会话 SHALL 转为人的批准闸，无人值守运行 SHALL 按拒绝回送模型且运行继续。每次审查 SHALL 在会话留存的批准记录里写入决定、理由、耗时与所用模型。 审查请求 SHALL 在 provider 官方文档确认支持 JSON 输出模式时带上该方言的 JSON 输出参数（`json_object`；当前仅 DeepSeek），未确认的 provider MUST NOT 发送该参数；开启 JSON 输出模式不放宽输出的严格解析。审查出错时，留存记录 SHALL 写入失败类别（`timeout` / `call_failed` / `input_too_large` / `not_json_object` / `wrong_shape` / `bad_decision` / `empty_rationale`），MUST NOT 写入审查模型的原文输出；转人工的批准卡 SHALL 按失败大类（超时 / 调用出错 / 输出不合格）分别说明原因。

#### Scenario: 审查输入不含助手文字与工具输出

- **WHEN** 回合内助手先输出一段文字、执行一次 `vault_read`，随后发起一条命中必审规则的 `cli_run`
- **THEN** 发给审查模型的请求含用户消息与这条 `cli_run` 的完整参数，不含助手文字，也不含 `vault_read` 的结果

#### Scenario: 拒绝后连续被拒熔断

- **WHEN** 同一回合内审查模型连续拒绝 3 次
- **THEN** 该回合中断，面板说明「审查连续拒绝 3 次，已停止」

#### Scenario: 无人值守时审查不可用按拒绝

- **WHEN** cron 定时运行中发起一条越界动作，审查模型超时
- **THEN** 该调用按拒绝回送模型，运行继续，不产生 `approval_required` 中止


#### Scenario: 审查输出不合格时可诊断

- **WHEN** 交互会话中审查模型返回被代码块包裹的 JSON
- **THEN** 调用转人的批准闸，批准卡说明「审查模型输出不合格」，会话留存的审查记录含 `failure: not_json_object`，不含模型原文

#### Scenario: DeepSeek 审查请求启用 JSON 输出模式

- **WHEN** 审查模型使用 DeepSeek 预设的 Responses 方言
- **THEN** 审查请求带 `text.format`，其 `type` 为 `json_object`；generic 预设以及普通会话和命名请求不带该参数
