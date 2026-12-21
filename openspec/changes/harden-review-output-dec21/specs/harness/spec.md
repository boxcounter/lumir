## MODIFIED Requirements

### Requirement: 模型清单声明

`config.json` 的 `[harness].providers.<id>.models` SHALL 是模型能力与上下文窗口的**唯一**声明
源；系统 MUST NOT 内置任何模型 id、能力或窗口数值，MUST NOT 出厂回落内置模型表，MUST NOT 提供
「可用模型目录 / 推荐模型」这类第二来源。`<id>` 是任意用户定义的 provider id；provider 集合是
动态映射（见「provider 条目与预设」条），本 requirement MUST NOT 被理解为限制 provider 数量或
名称。清单每项 SHALL 是对象，字段与处置如下：

| 字段 | 类型 | 缺省 | 非法处置 |
|---|---|---|---|
| `id` | 非空字符串，清单内唯一 | 无（必需） | 丢弃该项 + 人话 warning，其余项照常生效 |
| `effort` | 布尔 | `false` + warning | 丢弃该项 + warning |
| `vision` | 布尔 | `false` + warning | 丢弃该项 + warning |
| `window` | 整数，`1..=10_000_000` tokens | `131072` + warning | 丢弃该项 + warning |
| `json_object` | 布尔 | `false`，未声明按不支持处理，不告警 | 非布尔值按 `false` 处理 + warning，保留该项 |

清单 SHALL 按原顺序保留合法项；一项写坏 MUST NOT 拖垮整份配置或清单的其余项。未知子键 SHALL
在运行期忽略；经设置面板保存时 SHALL 按 `id` 保留（见 `settings` capability 的「设置写通道」
条）。

生效模型 SHALL 按以下顺序解析：显式 `providers.<id>.model`（须在清单内；不在清单内时保留该
值、窗口按 `131072` 保守估算、`effort`、`vision` 与 `json_object` 均按不支持处理，并给 warning）→ 缺省 /
空串取清单首项 `id` → 清单为空时为空串（不伪造，发送期返回人话错误
`harness_model_missing`）。上下文窗口、effort 能力、vision 能力与 JSON 对象输出能力 SHALL 都从本清单读取，
MUST NOT 另立第二套表。

#### Scenario: 合法清单生效

- **WHEN** `kimi-work.models` 声明
  `[{id: "k3-256k", effort: true, vision: true, window: 262144}]` 且 `model` 键缺省
- **THEN** 生效模型为 `k3-256k`；上下文窗口为 262144；effort 与 vision 都按支持处理；模型
  选择器列出该模型

#### Scenario: 缺省字段按保守值并告警

- **WHEN** 某项只写 `{id: "m1"}`，缺 `effort` / `vision` / `window` / `json_object`
- **THEN** 该项保留并生效，`effort` 与 `vision` 按不支持，`window` 按 131072；这三项缺失分别告警；`json_object` 未声明按不支持处理但不告警

#### Scenario: 坏项只丢自己

- **WHEN** 清单含三项：一条合法项、一条 `window: 0`、一条重复 `id`
- **THEN** 只有合法项生效；另外两项各产生一条点名序号的 warning；配置不回落、其余项不受影响

#### Scenario: 空清单不伪造模型

- **WHEN** provider 节已配置（有 `api_key`）但 `models` 为空
- **THEN** 生效模型为空串；模型选择器显示空态；发送时返回 `harness_model_missing`；MUST NOT
  回落到任何内置模型

#### Scenario: JSON 能力值类型非法时保留模型

- **WHEN** 某模型行写入 `json_object: "yes"`
- **THEN** 该行保留，JSON 能力按 `false` 处理，产生定位到该模型行的 warning，其它字段与其它模型不受影响

### Requirement: 审查模型

档位为 `review` 时，越界动作 SHALL 交给审查模型判定。审查模型的 provider 与模型 SHALL 由全局 `[harness].review` 指定，缺省取会话的 provider 与模型，以低推理档、无工具、独立超时调用。审查输入 SHALL 只包含本会话的用户消息、待审动作（工具名、完整参数、`purpose` / `justification`、cwd、vault 名称、命中的规则）与环境说明（沙箱读写边界摘要、当前 vault 的 `review_guidance`），MUST NOT 包含主 agent 的文字、思考与任何工具输出。审查输出 SHALL 为放行或拒绝加理由。放行时动作照常执行，工具卡显示「已由审查模型放行」与理由首句。拒绝时理由 SHALL 回送主 agent，并写明不得换一种方式达成同一结果、可以换更安全的做法或带 `ask_user` 重新发起。同一回合内连续 3 次被拒、或最近 50 次审查中 10 次被拒时，系统 SHALL 中断该回合并在面板说明原因。审查超时或出错时，交互会话 SHALL 转为人的批准闸，无人值守运行 SHALL 按拒绝回送模型且运行继续。每次审查 SHALL 在会话留存的批准记录里写入决定、理由、耗时与所用模型。

审查请求 SHALL 按实际审查 provider 与模型 id 精确匹配清单声明，不按预设或名称推断。当前审查模型声明 `json_object: true` 且 wire 方言已实现映射时，Responses 发送 `text.format.type = json_object`，Chat Completions 发送 `response_format.type = json_object`；缺少声明不发送，普通会话与命名调用也 MUST NOT 因 reviewer 能力发送此参数。Anthropic Messages 目前没有对应的参数映射，MUST NOT 发送。JSON Mode 不替代严格审查结果解析或失败时的转人工 / 拒绝降级。

审查出错时，留存记录 SHALL 写入失败类别（`timeout` / `call_failed` / `input_too_large` / `not_json_object` / `wrong_shape` / `bad_decision` / `empty_rationale`），MUST NOT 写入审查模型的原文输出；转人工的批准卡 SHALL 按失败大类（超时 / 调用出错 / 输出不合格）分别说明原因。

#### Scenario: 审查输入不含助手文字与工具输出

- **WHEN** 回合内助手先输出一段文字、执行一次 `vault_read`，随后发起一条命中必审规则的 `cli_run`
- **THEN** 发给审查模型的请求含用户消息与这条 `cli_run` 的完整参数，不含助手文字，也不含 `vault_read` 的结果

#### Scenario: 拒绝后连续被拒熔断

- **WHEN** 同一回合内审查模型连续拒绝 3 次
- **THEN** 该回合中断，面板说明「审查连续拒绝 3 次，已停止」

#### Scenario: 无人值守时审查不可用按拒绝

- **WHEN** cron 定时运行中发起一条越界动作，审查模型超时
- **THEN** 该调用按拒绝回送模型，运行继续，不产生 `approval_required` 中止

#### Scenario: JSON Mode 逐 provider / 模型启用且只影响审查请求

- **WHEN** 配置选定的 reviewer provider / model 清单项声明 `json_object: true`，wire 为 Responses 或 Chat Completions
- **THEN** 仅 review 请求携带该方言 JSON Mode 参数；当前 reviewer 声明缺席 / false 时不携带；session、title、naming 调用不得因当前 reviewer 的 JSON 声明携带参数；同名模型在另一个 provider 的声明不互通

#### Scenario: reviewer wire 不支持 JSON 输出参数

- **WHEN** 当前 reviewer 使用 Anthropic Messages wire
- **THEN** 不发送 JSON Mode 参数，即使 config.json 的该模型条目声明 `json_object: true`

#### Scenario: JSON Mode 不放宽输出结果解析

- **WHEN** JSON Mode 返回 JSON，但字段结构不符合 `decision` 与 `rationale` 的审查契约
- **THEN** 审查仍按非法输出处理，交互会话转人工、无人值守按拒绝；原始输出 MUST NOT 进入会话记录

#### Scenario: 审查输出不合格时可诊断

- **WHEN** 交互会话中审查模型返回被代码块包裹的 JSON
- **THEN** 调用转人的批准闸，批准卡说明「审查模型输出不合格」，会话留存的审查记录含 `failure: not_json_object`，不含模型原文
