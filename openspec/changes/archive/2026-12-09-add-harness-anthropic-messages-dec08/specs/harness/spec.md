# harness 增量规格

> 起草注记（非规格正文）：本 change 给 harness 增加 Anthropic Messages wire 与 `anthropic` 预设。决策与外部事实出处见 [design.md](../../design.md)。
> 两条 MODIFIED 的基线正文来自 `openspec/specs/harness/spec.md`（配置节 [harness] / provider 条目与预设），整块逐字复制后只做定点替换：
> 预设闭集合与顺序加入 `anthropic`、`wire_api` 闭集合加入 `anthropic_messages`、新增 `prompt_cache` / `max_tokens` 两键、表格新增 `anthropic` 行与 `generic` 支持档、新增相关 Scenario；其余段落一字不动。

## ADDED Requirements

### Requirement: Anthropic Messages 方言

provider 的 `wire_api = "anthropic_messages"`（`anthropic` 预设的唯一档；`generic` 预设可选）SHALL 走 Anthropic Messages 形态：`POST {base_url}/v1/messages`，流式（`stream:true`），请求头 SHALL 为 `x-api-key`（Key 为空时 MUST NOT 发送）、`anthropic-version`（单一代码常量）与 `content-type: application/json`，MUST NOT 发 `Authorization`。请求体 SHALL 为 `{model, max_tokens, stream:true, system?, messages, tools?, thinking?, output_config?, cache_control?}`：`system` 为空串、`tools` 为空（压缩与命名调用）时 SHALL 省略对应字段；MUST NOT 发 `tool_choice`、`temperature`、`top_p`、`top_k`、`stop_sequences`、`metadata` 与任何 beta 头。`max_tokens` SHALL 取 provider 级 `max_tokens` 键（缺省 32000）。会话内部历史（`Session.input`）SHALL 保持既有 Responses item 形态不变，items → messages 的翻译 SHALL 发生在发送边界的单一构造点（`wire_body_bytes` 与发送共用），MUST NOT 改写留存项。

翻译规则：canonical 里连续的「reasoning 项、assistant 消息、function_call 组」SHALL 合成**一条** assistant 消息，内容依次含思考块（按其 `at` 插回）、至多一个 `text` 块、N 个 `tool_use`（`id` 取 `call_id`，`input` 为 `arguments` 解析出的对象，空串视为 `{}`）；紧随的 function_call_output 组 SHALL 合成**一条** user 消息，以 N 个 `tool_result`（按调用顺序）开头，输出组之后的连续 user 项 SHALL 并入同一条 user 消息、排在全部 `tool_result` 之后；`tool_result` MUST 排在该消息所有 text / image 块之前。空文本块 MUST NOT 发送；`input_image` 附件 SHALL 译为 base64 图片源块。悬空 function_call（无配对输出）与孤立 function_call_output SHALL 在翻译时丢弃并落诊断记录；发往 provider 的最后一条消息 MUST 是 user。

思考：模型在 `models` 清单声明 `effort: true` 时，请求 SHALL 带 `thinking:{type:"adaptive"}` 与 `output_config:{effort}`（档位沿用既有 Low / High / Max 三档的原名，MUST NOT 新增档位）；`anthropic` 预设另带 `display:"summarized"`，`generic` MUST NOT 带 `display`；未声明时 MUST NOT 发这两个字段。响应里的 `thinking` 与 `redacted_thinking` 块 SHALL 连同 `signature` / `data` 原样进入会话的 reasoning 回放项（载荷字段 `anthropic.blocks`，每块带 `at`＝其前非思考块个数），并 SHALL 在其后的每次请求里按原位置、原内容回放；没有 `signature` 的思考块（在途停止切断）MUST NOT 进入回放项。其它方言的 reasoning 项 MUST NOT 发往本方言（丢弃并落诊断 `foreign_reasoning_dropped`），本方言的 `anthropic` 载荷 MUST NOT 发往 Responses 与 chat 方言（发送边界剥除）；上述丢弃与剥除只作用于发送体，留存项 MUST NOT 被改写。

缓存（Alex 2026-12-08 裁决，原话「采纳你的建议。请你安排。」与「默认开。」）：`anthropic` 预设的请求 SHALL 恒带顶层 `cache_control:{"type":"ephemeral"}`；`generic` 预设 SHALL 按 provider 级可选键 `prompt_cache` 决定（`auto` 发同一顶层字段，`off` 不发），**缺省为 `auto`**；请求体 MUST NOT 含任何内容块级 `cache_control`。`generic` 端点在 `prompt_cache = auto` 时若以 4xx 拒绝请求且错误（message 或 body）指向 `cache_control`，面向用户的错误 SHALL 点名配置键 `harness.providers.<id>.prompt_cache` 并说明设为 `"off"` 即可关闭，MUST NOT 自动重试或自动关闭缓存。usage SHALL 映射到既有读数结构：`input_tokens` ＝ 响应 `input_tokens` + `cache_read_input_tokens` + `cache_creation_input_tokens`，`cached_tokens` ＝ `cache_read_input_tokens`，`cache_write_tokens` ＝ `cache_creation_input_tokens`，`output_tokens` ＝ `output_tokens`；流内 `message_delta` 的计数是累计值，SHALL 以最新非空值覆盖 `message_start` 的初值；ctx% / cache% 读数口径与其它方言一致。

终态与错误：`stop_reason` SHALL 落 `llm_response`（可选键）；`end_turn` / `tool_use` / `max_tokens` / `model_context_window_exceeded` / `stop_sequence` 按正常完成处理（后者使 ctx% 逼近 100%，由既有自动压缩接续），`refusal` SHALL 产生不可重试错误，`pause_turn` SHALL 产生协议错误。HTTP 错误 SHALL 复用既有诊断落盘（`http_status` / `raw_body` / `request_id`，`request_id` 取响应头 `request-id`、体内顶层 `request_id` 兜底），错误体按 Anthropic 形状解析（`error.type` 作 code）；可重试性沿用既有分类（408 / 425 / 429 / 5xx 含 529 可重试）；流内 `error` 事件按 `error.type` 归一（`overloaded_error` / `api_error` / `timeout_error` 为 transient，带 `details.error_code` 的 `rate_limit_error` 与其余类型为 permanent）；无 `message_stop` 的 EOF 沿用既有 `StreamMissingTerminal` 归一。超限判定 SHALL 命中 `prompt is too long` 与 `request_too_large`，触发与其它方言同一套「自动压缩 + 重试一次」兜底。

思考块前缀校验兜底：当 provider 以 400 且 message 含 `bound to a different conversation` 拒绝请求时，客户端 SHALL 丢弃全部 `anthropic` 思考块重发一次并落诊断 `thinking_prefix_mismatch_dropped`，会话 SHALL 记住「思考下限」使后续请求不再带下限之前的思考块；会话历史被整体替换（自动压缩、从历史恢复）时 SHALL 把下限清零，MUST NOT 让旧下标作用于新历史；重发仍失败才向面板报错。

#### Scenario: 官方端点的发送形状

- **WHEN** `anthropic` 预设的 provider 声明 `effort: true`，完成一轮对话
- **THEN** 请求发往 `https://api.anthropic.com/v1/messages`，头含 `x-api-key` 与 `anthropic-version`、不含 `Authorization`；body 含 `max_tokens`、`thinking:{type:"adaptive",display:"summarized"}`、`output_config.effort`、顶层 `cache_control:{"type":"ephemeral"}`，不含 `tool_choice` / `temperature` / 块级 `cache_control`

#### Scenario: generic 端点的缓存与思考字段

- **WHEN** `generic` + `anthropic_messages` 的 provider 声明 `effort: true`，未写 `prompt_cache`
- **THEN** body 含 `thinking:{type:"adaptive"}` 与 `output_config.effort`，不含 `display`，且带顶层 `cache_control`（缺省 `auto`）；把 `prompt_cache` 写成 `off` 后下一轮请求不再带该字段

#### Scenario: 端点拒绝缓存字段时的用户文案

- **WHEN** `generic` + `anthropic_messages` 的 provider 未写 `prompt_cache`，端点对该请求返回 HTTP 400，错误 message 提到 `cache_control`
- **THEN** 面板错误文案点名 `harness.providers.<该 provider id>.prompt_cache` 并说明设为 `"off"` 可关闭，附端点原始错误；请求只发送一次，缓存开关不被自动改动；同样的 400 若发生在 `anthropic` 预设上，错误原样上屏

#### Scenario: 压缩与命名调用不带 tools

- **WHEN** 触发自动压缩或会话自动命名（工具集为空）
- **THEN** 请求体不含 `tools` 字段，`messages` 以单条 user 消息收尾

#### Scenario: 思考块签名跨轮原样回放

- **WHEN** 一轮响应含带 `signature` 的 `thinking` 块与一个 `tool_use`，工具执行后发起下一轮请求
- **THEN** 下一轮的 assistant 消息以同一 `thinking` 块（`thinking` 与 `signature` 逐字节相同）开头，随后是 `tool_use`；`redacted_thinking` 块同样原样回放；`thinking` 为空串（`display:"omitted"`）的块也不被丢弃

#### Scenario: 思考块位置还原

- **WHEN** 一轮响应依次含 `thinking`、`tool_use`、`thinking`、`tool_use`
- **THEN** 会话 reasoning 项的两块分别记 `at` 为 0 与 1，回放时 assistant 消息的块顺序与原响应一致

#### Scenario: 无签名思考块不回放

- **WHEN** 用户在思考块流到一半（尚未收到 `signature_delta`）时点停止
- **THEN** 已收的正文照既有中断收口保留，该半截思考块不进入 reasoning 回放项

#### Scenario: 并行工具调用的配对顺序

- **WHEN** 一轮响应含 N 个 `tool_use`，执行后发起下一轮
- **THEN** 请求历史里是一条含 N 个 `tool_use` 的 assistant 消息，紧随一条 user 消息，其内容以 N 个 `tool_result`（`tool_use_id` 一一对应）开头；`tool_result` 之前没有任何 text 块

#### Scenario: steer 抢占后的请求合法

- **WHEN** 工具批次被 steer 抢占（调用被标「未执行」），随后注入用户消息并起新一轮
- **THEN** 请求里 `tool_result`（含「未执行」文案）仍在 user 消息最前，注入的用户文本排在它们之后；最后一条消息是 user

#### Scenario: 悬空调用与外来 reasoning 的丢弃

- **WHEN** 恢复一份会话，其历史含无配对输出的 function_call，以及 Responses 方言产生的 reasoning 项，随后以 `anthropic_messages` 续聊
- **THEN** 发送体里没有悬空的 `tool_use`、没有外来 reasoning 项，诊断各落一条；留存 JSONL 字节不变

#### Scenario: 跨方言发送边界剥除

- **WHEN** 含 `anthropic` 载荷的会话换用 Responses 或 chat 方言续聊
- **THEN** 发送体里 reasoning 项不含 `anthropic` 键（chat 方言只折叠 `summary` 文本）；不含该键的既有 reasoning 项发送体与改动前逐字节相同

#### Scenario: usage 读数映射

- **WHEN** 一轮响应 `message_start` 报 `input_tokens:100, cache_read_input_tokens:900, cache_creation_input_tokens:50`，`message_delta` 报累计 `output_tokens:40`
- **THEN** 该轮读数 `input_tokens=1050`、`cached_tokens=900`、`cache_write_tokens=50`、`output_tokens=40`；控制行 cache% 取会话累计 `Σcached ÷ Σinput`

#### Scenario: 过载与限流映射

- **WHEN** 请求返回 HTTP 529（`overloaded_error`）或 429，或流内收到 `overloaded_error` 事件
- **THEN** 轮次以可重试错误终态，面板提供既有「失败轮次显式重试」；`request_id` 取自响应头 `request-id`

#### Scenario: 超限兜底

- **WHEN** 请求返回 HTTP 400 `invalid_request_error`，message 含 `prompt is too long`
- **THEN** 系统自动压缩并重试该轮一次；仍失败才向面板报错

#### Scenario: 前缀校验失败兜底

- **WHEN** provider 返回 400，message 含 `bound to a different conversation`
- **THEN** 客户端丢弃全部思考块重发一次并落 `thinking_prefix_mismatch_dropped`；其后请求不再带下限之前的思考块；重发成功则该轮正常完成

#### Scenario: 压缩后思考下限清零

- **WHEN** 前缀校验兜底已把思考下限抬高，随后自动压缩把会话历史替换为摘要加新一轮
- **THEN** 压缩后新历史里的思考块照常进入发送体（下限为 0），不被旧下限静默丢弃

#### Scenario: 缺省行为不变

- **WHEN** 配置里没有任何 `anthropic` 预设或 `anthropic_messages` 方言的 provider
- **THEN** 既有 Responses 与 chat 方言的请求形状、字段集与行为与改动前逐字节一致

## MODIFIED Requirements

### Requirement: 配置节 [harness]

`config.json` SHALL 支持 `[harness]` 节：`provider`（当前使用项的 provider id 字符串；键可省，
缺省 / 空串 / 悬空时按本条的回退规则解析，空串额外给一条 warning）、`providers` 表（**以 provider id 为键的对象映射**，每个值
是 provider 条目：`preset`（`kimi` / `deepseek` / `anthropic` / `generic` / `mock`；缺键按 `generic` 处理
并给一条 warning，旧三档由迁移补齐，见「provider 配置迁移」条）、`api_key`、`model`、可选
`base_url`、`models` 模型清单（元素 schema 见本文件「模型清单声明」条）、可选 `wire_api`——
闭集合 `responses` / `chat_completions` / `anthropic_messages`，缺省随预设；可选 `prompt_cache`（闭集合 `auto` / `off`）与可选 `max_tokens`（正整数），这两键只被 `anthropic_messages` 方言消费，口径见「Anthropic Messages 方言」条；`mock` 预设为 `fixture` 路径）、
`permissions`（`allow` / `deny` 规则表）、`permission_mode`（闭集合 `read_only` /
`vault_write` / `full_access`，默认 `vault_write`）、`loop_max`、`warn_ctx_pct`、
`auto_compact`（默认 `true`）、`session_naming` 表（会话自动命名，三键都可省：`enabled`——
默认 `true`，关闭后不发起任何命名调用、不写标题记录；`provider`——可选 provider id，缺省
`null` = 命名调用发往当前使用的 provider，非空但不在 `providers` 表内（或对应条目被装载期忽略）时 SHALL 回落当前使用项
并给一条人话 warning；`model`——可选模型 id，缺省 `null` = 选定 provider 的生效模型，非空须在
选定 provider 的 `models` 清单内声明，未声明 SHALL 回落 `null` 并给一条人话 warning；mock
provider 无模型清单，`model` 只能为 `null`）、`attachment_naming` 表（与会话命名同形，另有
`vision` 资格闸，见 change `add-semantic-image-naming`）、`subagents` 表、`web_access` 表
（`enabled` 缺省 `true`，显式 `false` 才不注册 Web 工具；`approval` 缺省 `allow_all`，可选 `ask`；
关闭不删除 provider、origin deny 或历史）。命名调用的 provider / 模型 / wire 方言 / `api_key` /
`base_url` SHALL 同出一个 provider 条目。

`web_access.enabled` 缺省为 `true`，因此两件 Web 工具默认注册；显式 false 时不注册且不解析 Web
provider。`web_access.approval` 缺省为 `allow_all`，因此默认直接执行；`ask` 才进入批准闸。
设置快照 / patch / revision SHALL 覆盖两键，恢复默认 = 删键；provider 增删 / 切换 MUST NOT 重置它们。
origin deny 仍归 `permissions.deny`，MUST NOT 复制进 `web_access`。

只有 `web_access` 表 / 键缺失才使用上述批准默认值。整表错形状、`enabled` 非布尔、`approval`
非字符串或未知枚举 SHALL 进入局部 Invalid 状态：安全读数为 `enabled=false, approval=ask`，并产生
稳定 `web_access_config_invalid`。Invalid SHALL NOT 注册工具，直接调用也返回该错误且不解析 provider、
零网络请求。该校验 MUST NOT 触发整文件回落，provider、permissions.allow / deny 与其它配置原样保留；
设置修复写不得顺手清空 origin deny。

`providers` 表 SHALL 是动态映射：provider id 由用户定义（`mock` 为验收专用保留 id），任何满足
`^[a-z0-9][a-z0-9_-]{0,31}$` 的 id 都可出现；条目数量 MUST NOT 被限制为固定值。每个条目的行为
SHALL 由 `preset` 决定，MUST NOT 由 id 字面量推断（id 叫 `kimi` 不构成任何协议保证）。同一预设
SHALL 可被多个条目复用（例如工作 / 个人两把 Key 各建一条）。

provider 当前使用项的解析 SHALL 按以下顺序：① `provider` 是合法 id、在映射内且该条目未被装载期忽略 → 用它（即使
其 `configured` 为 `false`，MUST NOT 自动替换用户显式选择；显式 `"mock"` 同样生效）；②
`provider` 缺省 → 按预设顺序 `kimi` → `deepseek` → `anthropic` → `generic`（同组内按 id 字典序）取第一个
`configured` 为 `true` 的**非 `mock`** 条目；③ 没有 `configured` 条目 → 按同一顺序取第一个
合法**非 `mock`** 条目；④ 映射为空（或只剩 `mock`）→ 无当前使用项；⑤ `provider` 非空但不在
映射内 → 按 ②/③ 回退并给一条人话 warning，点名原值与落点。`mock` 是验收专用保留档，MUST NOT
被缺省回退自动选中——否则一份只剩 mock 的配置会让应用在用户不知情时进入 fixture 驱动模式。
`configured` SHALL 由后端派生（不落盘）：`mock` 预设为 `fixture` 非空；`generic` 预设为模型
清单非空且 Base URL 非空；`kimi` / `deepseek` / `anthropic` 预设为 `api_key` 去空白后非空且模型清单非空。
`provider` 写成非字符串时 SHALL 整文件回落（ADR 0002 §5 既有模板）。

单个 provider 条目的校验 SHALL 逐条进行：条目不是对象、`preset` 非法、字段类型不符时 SHALL
只丢弃该条目并给一条点名 id 的 warning，MUST NOT 拖垮整份配置或其它条目（与
`vault.ignore` 地图、`permissions.allow` 清单的逐项口径同族）。条目里设置面不认识的子键
SHALL 在运行期忽略；经设置面板保存时 SHALL 原样保留（见 `settings` 的「设置写通道」条）。
未知字段 MUST NOT 被静默删除。`preset` 决定官方 Base URL、是否发送 `store:false`、超限特征串
与缺省 wire 方言，逐预设口径见本文件「provider 条目与预设」条。

校验 SHALL 沿用既有模板：缺字段回落默认不告警；预设的闭集合取值非法按条目丢弃 + 人话 warning；
类型不符整文件回落（ADR 0002 §5）。运行期写回 SHALL 经泛化的 `config_set_value(section, key,
value)`，`ui` 表既有行为不变；设置面板的 provider / 当前使用项 / 模型 / 命名目标 / 自动化写回
SHALL 走 `settings_apply`（见 `settings` capability 的「设置写通道」条），MUST NOT 复用本命令。
命名目标的两个覆盖键仍是本节的 `session_naming` / `attachment_naming` 表，设置面板只是它们的
编辑面：面板写入的 provider 必须是本节的合法条目、model 必须在目标清单内，解析与回落规则
MUST NOT 因编辑面而改变；开关关闭时这两个键 MUST NOT 被自动删除（关闭表达「不调用」，不表达
「忘掉目标」）。

#### Scenario: 非法 provider 回落

- **WHEN** 配置里 `provider` 为 `providers` 表外的值（如 `"openai"`，而表里只有 `kimi` 与
  `deepseek`）
- **THEN** 启动不失败；按预设顺序回退到第一个 `configured` 的条目（没有则第一个合法条目），
  并产生一条人话 warning，点名原值与实际落点

#### Scenario: 非法 permission_mode 回落

- **WHEN** 配置里 `permission_mode` 为闭集合外的值（或类型不符）
- **THEN** 启动不失败，模式回落 `vault_write` 并产生一条人话 warning（类型不符时整文件回落）

#### Scenario: 非法 wire_api 回落

- **WHEN** 某 provider 的 `wire_api` 为闭集合外的值，或是该预设不支持的档位（`deepseek` 配
  `chat_completions`、`kimi` 配 `anthropic_messages`、`anthropic` 配 `responses`）
- **THEN** 启动不失败，该 provider 的方言回落该预设的缺省值并产生一条人话 warning

#### Scenario: 非法 prompt_cache 与 max_tokens 回落

- **WHEN** 某 provider 的 `prompt_cache` 为闭集合外的值，或 `max_tokens` 不是 `1..=128000` 内的整数
- **THEN** 启动不失败，该键回落缺省值并产生一条点名的人话 warning；该条目其它字段与其它 provider 不受影响

#### Scenario: session_naming.model 未声明回落

- **WHEN** `session_naming.model` 非空、但不在选定 provider 的 `models` 清单内（或 mock
  provider 下非空）
- **THEN** 启动不失败，命名调用回落该 provider 的生效模型并产生一条人话 warning；
  `session_naming.model` 类型不符时整文件回落

#### Scenario: session_naming.provider 指向其他 provider

- **WHEN** `session_naming = { "provider": "deepseek-personal", "model": "deepseek-flash" }`，
  而当前使用项为 `kimi-work`，且 `deepseek-personal` 条目已配置 `api_key` / `base_url` 并
  声明了该模型
- **THEN** 命名调用按 `deepseek-personal` 条目的 `api_key` / `base_url` / wire 方言发出，模型取
  该条目的 `deepseek-flash`；会话本身的请求仍走 `kimi-work`，两类调用的 provider 不混用

#### Scenario: 非法 session_naming.provider 回落

- **WHEN** `session_naming.provider` 为 `providers` 表外的值（如 `"openai"`，表里没有该 id；或指向一个被装载期忽略的条目），
  或该表把 provider 写成非字符串值
- **THEN** 悬空取值时启动不失败，命名调用回落当前使用项并产生一条人话 warning；类型不符时整
  文件回落（ADR 0002 §5 既有模板），回落后的 `session_naming.provider` 缺省（`null` = 当前
  使用项）

#### Scenario: session_naming.enabled 缺省与类型不符

- **WHEN** 配置未写 `session_naming`（或未写其中的 `enabled`），或把 `enabled` 写成非布尔值
- **THEN** 未写时按默认 `true` 生效、不告警；类型不符时整文件回落（ADR 0002 §5 既有模板），
  回落后的 `enabled` 为 `true`

#### Scenario: 旧命名键静默忽略

- **WHEN** 配置里只写了旧键 `auto_title` / `title_provider` / `providers.<id>.title_model`
  （未写 `session_naming`）
- **THEN** 旧键按未知键口径静默忽略（无 warning、无兼容读取），自动命名按 `session_naming`
  缺省值运行（开、provider 跟随当前使用项、模型取生效模型）

#### Scenario: 切换写回持久化

- **WHEN** 在面板权限 chip 把模式从 `vault_write` 切到 `read_only`
- **THEN** 下一个判定按 `read_only` 执行；`config.json` 的 `[harness].permission_mode` 被写回
  为 `read_only`，重启后保持

#### Scenario: 当前使用项缺省时的默认回退

- **WHEN** `provider` 键缺省，`providers` 表里有 `kimi`（未配置 Key）、`deepseek`（Key 与模型
  齐全）与 `local-lab`（generic，配置齐全）
- **THEN** 当前使用项为 `deepseek`（第一个 `configured` 的条目）；不会因为 `deepseek` 的 id
  字典序在后而选 `kimi`；没有 warning

#### Scenario: mock 不被缺省回退自动选中

- **WHEN** `provider` 键缺省，`providers` 表里只有 `mock`（fixture 齐全）与一个未配置的
  `kimi`
- **THEN** 当前使用项为未配置的 `kimi`（无可用普通 provider 时取第一个合法非 mock 条目），
  MUST NOT 静默切到 `mock`；只有显式 `provider: "mock"` 才走 fixture 驱动

#### Scenario: 非法 provider 条目只丢自己

- **WHEN** `providers` 表里有三个条目：`kimi`（合法）、`broken`（`preset` 为 `"openai-x"`）、
  `local-lab`（合法），且 `last_vault` 已配置
- **THEN** 启动不失败；`kimi` 与 `local-lab` 照常生效；`broken` 被忽略并产生一条点名
  `harness.providers.broken` 的人话 warning；`last_vault` 不丢；文件里 `broken` 条目原样保留

#### Scenario: 悬空命名目标回落到当前使用项

- **WHEN** `attachment_naming.provider = "deleted-one"`，而 `providers` 表里已没有该 id
- **THEN** 启动不失败，图片命名的目标回落当前使用项并给一条人话 warning；自动化设置页显示
  「已回落到当前 provider」；不会因此阻断开机或发送

#### Scenario: 网页访问默认启用且配置键受 revision 保护

- **WHEN** `harness.web_access.enabled` 与 `.approval` 缺省，随后用户关闭 Web、改为 Ask、切 provider
  并恢复默认
- **THEN** 缺省为 `enabled=true, approval=allow_all`，两件工具默认注册并直接执行；关闭后不注册，
  Ask 时进批准闸；切 provider 不重置两键；恢复默认删除两键且不复制或清空 `permissions.deny`
  中的 origin 例外

#### Scenario: 显式非法 Web 配置 fail closed 且不清 deny

- **WHEN** 文件已有合法 provider 与 `web_fetch(https://example.com)` deny，随后分别出现
  `web_access: "on"`、`enabled: "yes"`、`approval: true`、`approval: "always"`
- **THEN** 每种都产生 `web_access_config_invalid`，安全读数为 enabled=false / ask，不注册、零网络请求；
  不得变成 enabled=true / allow_all，provider、origin deny 与其它配置保持不变；用显式合法值修复后
  才按新配置恢复

### Requirement: provider 条目与预设

`harness.providers` 的每个条目 SHALL 由 `preset` 决定协议行为。预设的取值与语义：

| 预设 | 官方 Base URL | Responses 的 `store:false` | 超限特征串 | 支持 wire | 缺省 wire | 要求 api_key |
|---|---|---|---|---|---|---|
| `kimi` | `https://api.moonshot.cn/v1` | 发送 | kimi 预设表 | `responses` / `chat_completions` | `responses` | 是 |
| `deepseek` | `https://api.deepseek.com` | 不发送 | deepseek 预设表 | `responses`（v1；chat 档未实现） | `responses` | 是 |
| `anthropic` | `https://api.anthropic.com`（端点 `{base_url}/v1/messages`，Base URL 不含 `/v1`） | 不适用 | anthropic 预设表 | `anthropic_messages`（唯一） | `anthropic_messages` | 是 |
| `generic` | 无 | 不发送 | 已知话术并集（保守识别） | `chat_completions` / `responses` / `anthropic_messages` | `chat_completions` | 否 |
| `mock` | 无 | 不经过 HTTP | 并集 | 不消费 | `responses` | 否 |

`generic` 预设的条目 SHALL 要求非空 `base_url`；缺失时该条目不可用（`configured = false`）
并在校验期产生一条人话 warning。`generic` 的 `api_key` 为空 SHALL 表示「不发送
Authorization 头」，MUST NOT 因此把条目判为未配置（本地 OpenAI 兼容端点通常不需要 Key）。

`anthropic` 预设的 `prompt_cache` SHALL 恒为 `auto`（请求恒带顶层自动缓存字段），写成 `off` SHALL 回落 `auto` 并给人话 warning；`generic` 预设选用 `anthropic_messages` 时 `prompt_cache` 是可选键，缺省 `auto`（Alex 2026-12-08「默认开。」），详见「Anthropic Messages 方言」条。

`mock` 是保留 id：`preset = "mock"` SHALL 只允许 id 恰好为 `mock`；其它 id 声明 mock 预设时
条目 SHALL 被忽略并给一条人话 warning。设置面板 MUST NOT 呈现或允许新增 / 删除 `mock`。

条目里的 `base_url` 为空串 SHALL 视同缺省 + warning：kimi / deepseek 落到官方地址，
generic 视为未填；「使用官方地址」的规范写法是删除该键（见 `settings` 的「模型接入的编辑面」
条），MUST NOT 写空串。`wire_api` 的非法值 /
该预设不支持的档位 SHALL 回落该预设的缺省值 + 人话 warning，MUST NOT 静默忽略。

#### Scenario: 同预设多实例

- **WHEN** 配置里有 `kimi-work` 与 `kimi-personal` 两个条目，都是 `preset: "kimi"`，Key 与
  模型清单不同
- **THEN** 两者行为都走 kimi 预设（官方地址 / store / 超限特征串）；各自使用自己的 Key 与
  清单；切换当前使用项不改变另一个条目的任何字段

#### Scenario: generic 缺 Base URL 不可用

- **WHEN** 一个 `preset: "generic"` 的条目没有 `base_url`（或写成空串）
- **THEN** 该条目 `configured = false`，装载期给一条点名的人话 warning；发送时若它是当前使用项，
  返回 `harness_base_url_missing`；MUST NOT 回落到任何内置地址

#### Scenario: generic 空 Key 不发送 Authorization

- **WHEN** 一个 `preset: "generic"` 的条目 `api_key` 为空、Base URL 与模型清单齐全
- **THEN** 该条目 `configured = true`；请求不携带 Authorization 头；MUST NOT 报
  「api_key 未配置」

#### Scenario: anthropic 预设的缺省

- **WHEN** 配置里有一个 `preset: "anthropic"` 的条目，未写 `base_url` 与 `wire_api`，Key 与模型清单齐全
- **THEN** 该条目 `configured = true`；请求发往 `https://api.anthropic.com/v1/messages`；方言为 `anthropic_messages`；MUST NOT 要求或接受 `responses` / `chat_completions` 档（写了回落缺省 + warning）

#### Scenario: generic 选用 anthropic_messages

- **WHEN** 一个 `preset: "generic"` 的条目写 `wire_api: "anthropic_messages"` 与自定义 `base_url`
- **THEN** 请求发往 `{base_url}/v1/messages`，不带 Authorization 头（Key 非空时带 `x-api-key`）；`kimi` / `deepseek` 条目写同一取值则回落各自缺省并给 warning

#### Scenario: mock 是保留 id

- **WHEN** 配置里出现 id 为 `local-mock`、`preset: "mock"` 的条目
- **THEN** 该条目被忽略并给一条人话 warning；只有 id 恰好为 `mock` 的条目走 fixture 驱动

#### Scenario: 预设不按 id 推断

- **WHEN** 配置里有一个 id 为 `kimi` 但 `preset: "generic"`、`base_url` 指向
  `http://127.0.0.1:8080/v1` 的条目
- **THEN** 它按 generic 行为运行（不发 store、缺省 chat 方言、Base URL 用配置值），MUST NOT
  因为 id 叫 `kimi` 就使用 kimi 官方地址或 kimi 的 store 口径
