# Design: add-harness-anthropic-messages-dec08

> 读者假设：不看代码也能评审。所有外部 API 事实都来自本轮实际抓取的官方文档（原文存档：`.local/reviews/propose-anthropic-wire-dec08/sources/{anthropic,minimax}/`），行内给出处；没有被文档或探针钉死的一律标「**未验证**」并挂到 §3 的未验证清单与 tasks §8 的探针。文档里出现的型号名（`claude-opus-5-5` 等）与 `anthropic-version: 2026-10-21` 均以抓取到的文档为准，本文不另行推断。

## 1. 外部事实（带出处与状态）

| # | 事实 | 出处 | 状态 |
|---|---|---|---|
| F1 | 官方端点 `POST https://api.anthropic.com/v1/messages`，头 `x-api-key`、`anthropic-version: 2026-10-21`、`content-type: application/json`；`anthropic-version` 必须发送 | [Migrating to API version 2026-10-21](https://platform.claude.com/docs/en/api/migration-2026-10-21)（cURL 示例）、[API versions](https://platform.claude.com/docs/en/api/versioning) | 文档已证；**实测（2026-12-09，经 Alex 的中转网关，不是直连 api.anthropic.com）**：`anthropic-version: 2026-10-21` + `x-api-key` ⇒ 200（P1）；对 MiniMax：`x-api-key` 与 `Authorization: Bearer` 都 200，`anthropic-version` 可省（P5，U2 已解决） |
| F2 | 版本 `2026-10-21` 起请求带 `temperature` / `top_p` / `top_k` 任一即 400；`2023-06-01` 是上一版 | [API versions](https://platform.claude.com/docs/en/api/versioning) | 文档已证；本 change 一概不发这三个参数 |
| F3 | 流事件顺序：`message_start` → 若干（`content_block_start` / `content_block_delta`* / `content_block_stop`）→ `message_delta`+ → `message_stop`；可夹 `ping`；未知事件类型应容忍；流内错误是 `event: error`，如 `overloaded_error` | [Streaming messages](https://platform.claude.com/docs/en/build-with-claude/streaming) | 文档已证 |
| F4 | delta 类型：`text_delta`、`input_json_delta`（`partial_json` 累加后在 `content_block_stop` 解析，最终 `tool_use.input` 恒为对象）、`thinking_delta`、`signature_delta`（在 `content_block_stop` 之前）；`redacted_thinking` 整块到达、无 delta；`display:"omitted"` 时 `thinking_delta` 的文本为空串但 `signature_delta` 仍到 | 同上；[Thinking](https://platform.claude.com/docs/en/build-with-claude/thinking)「Streaming thinking」 | 文档已证 |
| F5 | `message_start.message.usage` 带 `input_tokens`、`cache_creation_input_tokens`、`cache_read_input_tokens`、`output_tokens`；`message_delta.usage` 的计数是**累计值** | [Streaming messages](https://platform.claude.com/docs/en/build-with-claude/streaming)（示例流与「cumulative」注） | 文档已证（示例里不带 cache 字段的流也存在，缺键按 0） |
| F6 | `total_input_tokens = cache_read_input_tokens + cache_creation_input_tokens + input_tokens`，其中 `input_tokens` 只含最后一个缓存断点之后的部分 | [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) 与 MiniMax [Anthropic 主动缓存](https://platform.minimax.cn/docs/api-reference/anthropic-api-compatible-cache)「缓存性能」 | 文档已证（两家同口径） |
| F7 | Claude Opus 5.5：不写 `thinking` = 自适应思考；`adaptive` 合法；`enabled`+`budget_tokens`、`between_tools`、`disabled` 均 400；`display` 缺省 `omitted`（`thinking` 字段为空串，`signature` 仍在），`summarized` 才返回摘要文本 | [Thinking](https://platform.claude.com/docs/en/build-with-claude/thinking)「Configuring thinking」表与「Controlling thinking display」；[Extended thinking](https://platform.claude.com/docs/en/build-with-claude/extended-thinking)「Migrating to adaptive thinking」 | 文档已证 |
| F8 | 思考深度用 `output_config: {effort}`，取值 `low` / `medium` / `high` / `xhigh` / `max`（按型号可用）；Opus 5.5 缺省 `medium`；显式写缺省值等同省略；改 effort 会使消息级缓存失效 | [Effort](https://platform.claude.com/docs/en/build-with-claude/effort)、[Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)「What invalidates the cache」 | 文档已证 |
| F9 | tool_result 规则：必须紧跟对应 tool_use 的 assistant 消息；同一轮并行调用的全部 `tool_result` 放在**同一条** user 消息里；`tool_result` 块必须排在该消息内容数组的最前、文本只能在其后；`content` 可为字符串或块列表，`content` 可省略；工具名须匹配 `^[a-zA-Z0-9_-]{1,128}$` | [Handle tool calls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)、[Parallel tool use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/parallel-tool-use)、[Define tools](https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools) | 文档已证 |
| F10 | 相邻同角色消息会被合并为一轮；响应预填（最后一条是 assistant）在 4.6 及以后型号返回 400 | [Messages API 参考](https://platform.claude.com/docs/en/api/messages)、[Thinking](https://platform.claude.com/docs/en/build-with-claude/thinking)「Response prefill and forced tool use」 | 文档已证 |
| F11 | 思考块回放：工具调用回合内必须原样带回；跨回合建议带回；块内容与相邻顺序不得改写 / 重排 / 漏掉中间项；`redacted_thinking` 同理；`signature` 不透明；Opus 5.5 / Sonnet 5.5 / Haiku 5.5 每次请求会做**前缀校验**——`system`、`tools` 或更早消息在思考块产出后改变则校验失败，失败时是否 400 因型号而异（Opus 5.5：可能 400、可能不报错） | [Thinking](https://platform.claude.com/docs/en/build-with-claude/thinking)「Preserving thinking blocks」「Thinking encryption」「Redacted thinking blocks」；[Prefix checks](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks) | 文档已证；Opus 5.5 的真实表现**未验证**（U9） |
| F12 | 前缀校验失败的 400 文案含「Invalid `signature` in `thinking` block. The block is bound to a different conversation.」；官方建议的处置之一是移除该块 | [Fix a thinking block bound to a different conversation](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/fix-bound-to-a-different-conversation) | 文档已证 |
| F13 | `stop_reason`：`end_turn` / `max_tokens` / `stop_sequence` / `tool_use` / `pause_turn`（仅服务端工具）/ `refusal`（带 `stop_details`）/ `model_context_window_exceeded`（4.5 及以后型号） | [Handling stop reasons](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons) | 文档已证 |
| F14 | HTTP 错误：400 `invalid_request_error`、401 `authentication_error`、402 `billing_error`、403 `permission_error`、404 `not_found_error`、409 `conflict_error`、413 `request_too_large`、429 `rate_limit_error`、500 `api_error`、504 `timeout_error`、529 `overloaded_error`；错误体 `{type:"error", error:{type,message,details?.error_code}, request_id}`；响应头 `request-id`；429 可因额度上限而持续失败（`details.error_code`） | [Claude API errors](https://platform.claude.com/docs/en/api/errors) | 文档已证 |
| F15 | 输入本身超窗：400 `invalid_request_error`「prompt is too long」 | [Context windows](https://platform.claude.com/docs/en/build-with-claude/context-windows) | 文档已证 |
| F16 | 图片：base64 源 `{type:"image", source:{type:"base64", media_type, data}}`；格式 JPEG / PNG / GIF / WebP；单张最大 10 MB（base64 后，Claude API）、请求最大 128 MB；200K 窗口型号每请求最多 100 张、其余 600 张 | [Vision](https://platform.claude.com/docs/en/build-with-claude/vision)「Image limits and costs」 | 文档已证 |
| F17 | 自动缓存：顶层 `cache_control:{"type":"ephemeral"}`，断点自动落在最后一个可缓存块并随对话前移；不带该字段不缓存；Opus 5.5 最小可缓存长度 512 tokens，不足不报错只是不缓存；回看窗口 20 块；思考块不能直接挂 `cache_control` 但随历史一起被缓存 | [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)「Automatic caching」「Cache limitations」「What cannot be cached」 | 文档已证 |
| F18 | 型号：`claude-opus-5-5`，窗口 1M tokens，最大输出 128K tokens | [Models overview](https://platform.claude.com/docs/en/models/overview) | 文档已证 |
| F19 | MiniMax：Anthropic 兼容 base_url **因账号所在站点而异**——文档给 `https://api.minimax.cn/anthropic`；2026-12-09 实测 Alex 的中国站账号用 `https://api.minimaxi.com/anthropic` 得 200，同一把 Key 打 `api.minimax.cn/anthropic` 得 401、`api.minimax.com` 不解析（后两条为 Alex 回报，未落证据文件；国际站域名如 `api.minimax.io` 未验证）；端点 `{base}/v1/messages`；支持模型 `MiniMax-M4`（1M 窗口）、`MiniMax-M3.1-Flash`、`MiniMax-M3` | [Anthropic SDK](https://platform.minimax.cn/docs/api-reference/text-anthropic-api.md)、[模型调用](https://platform.minimax.cn/docs/guides/text-generation.md) | 文档已证；base 以账号站点为准，见左（探针 P5 / P7 / P8，`.local/probes/anthropic-wire-dec08/`） |
| F20 | MiniMax 鉴权：`Authorization: Bearer` 与 `x-api-key` 都受支持，同时出现时优先 Bearer，文档「推荐 Bearer」 | [消息生成（OpenAPI）](https://platform.minimax.cn/docs/api-reference/text-chat-anthropic.md) 的 securitySchemes | 文档已证；**实测 P5**：四种组合（x-api-key / Bearer × 带 / 不带 `anthropic-version`）全部 200，本 change 选 `x-api-key` + `anthropic-version` 的组合已验证可用 |
| F21 | MiniMax 参数：`tool_choice` 只支持 `auto`；`temperature` / `top_p` / `top_k` / `stop_sequences` 被忽略；M4 与 M3.1-Flash 强制开启思考，`thinking:{type:"disabled"}` 返回 400（错误码 2013）；`thinking:{type:"adaptive"}` 合法；`output_config.effort` 取 `low`…`max`，省略默认 `max`；响应内容块类型只有 `text` / `tool_use` / `thinking`，思考块带 `signature`，多轮必须原样回带；简单工具调用时可以没有 `thinking` 块 | [Anthropic SDK](https://platform.minimax.cn/docs/api-reference/text-anthropic-api.md)、[消息生成](https://platform.minimax.cn/docs/api-reference/text-chat-anthropic.md)、[工具使用 & 交错思维链](https://platform.minimax.cn/docs/guides/text-m3-function-call.md) | 文档已证；**实测**：`max_tokens: 32000` 被接受（P8）；`thinking:{type:"adaptive"}` + `output_config.effort` 被接受，M4 **按需思考**——P5 的 4 次请求只有 1 次带思考块（P5）、P6 工具回合无思考块，与文档「简单工具调用时可以没有 thinking 块」一致 |
| F22 | MiniMax 缓存（**文档彼此不一致**）：①OpenAPI 的 `cache_control` 字段说明写「MiniMax-M3、MiniMax-M3.1-Flash 和 MiniMax-M4 不支持」；②[Prompt 缓存](https://platform.minimax.cn/docs/api-reference/text-prompt-caching.md) 页以 `MiniMax-M4` + Anthropic SDK 为例，**不写任何缓存参数**，第二次相同请求返回 `cache_read_input_tokens:14813`，称「自动缓存……无需更改接口调用方式」；③同一主题的另一份拷贝只列 M3.1-Flash 与 M3 为支持模型；④[Anthropic 主动缓存](https://platform.minimax.cn/docs/api-reference/anthropic-api-compatible-cache) 页的显式 `cache_control` 用法只列 M2.x 型号 | 上述各页 | **实测（P7，2026-12-09，`api.minimaxi.com/anthropic`）已解决 U4 / U5**：①顶层 `cache_control:{"type":"ephemeral"}` 被接受（200，无报错）；②被动缓存在不带字段时已生效（A1 `cache_read_input_tokens` 180，A2 2624）；③带字段的 B1 / B2 读数同为 2624，**字段没有额外效果**；④MiniMax **从不报告 `cache_creation_input_tokens`**（所有响应恒 0）。结论：generic 缺省开（Alex「默认开。」）对 MiniMax 无害，cache% 读数靠 `cache_read_input_tokens` 即可 |
| F23 | MiniMax 错误体沿用 Anthropic 形状（`{type:"error", request_id, error:{type,message}}`；429 `rate_limit_error`、529 `overloaded_error`、413 `request_too_large`），另有 MiniMax 自有错误码表（如 1002 请求频率超限、1008 余额不足、1039 Token 限制「请调整 max_tokens」、2013 参数错误） | [消息生成](https://platform.minimax.cn/docs/api-reference/text-chat-anthropic.md)、[错误码查询](https://platform.minimax.cn/docs/api-reference/errorcode.md) | 文档已证；**实测 P8**：401 `{"type":"error","error":{"type":"authentication_error","message":"login fail: …"},"request_id":"…"}`，响应头 request id 是 `trace-id`（不是 `request-id`）；400 `invalid_request_error`，message 含 MiniMax 码 `(2013)`；超窗文案**未验证**（U10，未探） |
| F24 | MiniMax 图片：base64 或 URL，JPEG / PNG / GIF / WEBP，单张最大 10 MB，每请求最多 200 张图；请求体最大 128 MB | [Anthropic SDK](https://platform.minimax.cn/docs/api-reference/text-anthropic-api.md)「输入限制」 | 文档已证 |
| F25 | **Anthropic 侧读数经 Alex 的 one-api 风格中转网关**（host 记录在 `.local/probes/anthropic-wire-dec08/P*/*.request.json`，不入库），**不是直连 api.anthropic.com**：响应头 `x-oneapi-request-id`、`message_start.message.model` 被规整成 `claude-opus-5.5`、`usage` 多出 `credit_unit` / `credit_unit_plural` / `credit_usage`（以及带缓存写入时的 `cache_creation:{ephemeral_5m_input_tokens}`）；SSE 事件名与块形态（`thinking_delta` / `signature_delta` / `tool_use` 的 `input_json_delta`）与官方文档一致，`signature` 在 `content_block_stop` 之前以 `signature_delta` 到达，`content_block_start` 的 thinking 块不带 `signature` 键 | 探针 P1–P4、P8（Anthropic 部分）、P9 的原始响应 | **实测**；直连官方端点的行为仍**未验证**——网关可能放过官方会拒的请求，也可能改写响应 |
| F26 | **网关的 `message_start.usage` 只是估算**：P3 里带 / 不带 `cache_control` 的两个请求 `message_start` 都报 `input_tokens: 2539`，而终态 `message_delta.usage` 才是真值（不带字段 `input_tokens: 5750`；带字段 `cache_creation_input_tokens: 5732` + `input_tokens: 18`）；P1 同理（25 → 1949） | P1 / P3 原始 SSE | **实测**；印证 design D8「`message_delta` 累计值以最新非空覆盖 `message_start` 初值」是必须的，不是可选优化 |
| F27 | **网关的错误体不是 Anthropic 形状**：`{"error":{"code":"","message":"Invalid token (request id: …)","type":"new_api_error"}}`——没有顶层 `type:"error"`、没有 `request_id` 键，request id 只出现在 `message` 文本里与响应头 `x-oneapi-request-id`（P8 `anthropic-bad-key`，401） | P8 | **实测**；Lumir 的映射结论见 §4.5 |
| F28 | MiniMax 流式 usage 形态：`message_start.usage = {input_tokens, output_tokens:0, cache_creation_input_tokens:0, cache_read_input_tokens:N}`，`message_delta.usage = {input_tokens, output_tokens, cache_read_input_tokens, [output_tokens_details:{thinking_tokens}]}`（**没有** `cache_creation_input_tokens` 键）；`input_tokens` 是未命中缓存的新增部分（如 P7 B1：`input_tokens:1` + `cache_read 2624`）；`max_tokens` 把思考截断时的 thinking 块**没有 signature**，`stop_reason:"max_tokens"`（P8） | P5 / P7 / P8 原始 SSE | **实测**；与 D6「无 signature 的思考块不回放」、D8「input 把 cache_read 加回」一致 |

来源可信度：全部是一手官方文档（Anthropic 与 MiniMax 各自平台文档）。MiniMax 文档对缓存的说法互相矛盾（F22），按「官方文档内部冲突、以真实探针为准」处理，不在文档层面采信任何一边。

## 2. 决策点

### D1 wire 命名、预设与端点拼接

- 第三档 wire：`anthropic_messages`（`WireApi::AnthropicMessages`，序列化 `anthropic_messages`，沿用 `snake_case` 闭集合）。
- 新预设 `anthropic`（`ProviderPreset::Anthropic`）：官方 Base URL `https://api.anthropic.com`，要求 API Key，**只**支持 `anthropic_messages`，缺省亦为它；缓存字段恒发（D7）。预设变体顺序 `Kimi → Deepseek → Anthropic → Generic → Mock`——`ProviderPreset` 的派生 `Ord` 承载列表展示 / active 回退 / revision 遍历顺序，插入位置须在实现里核对 `settings` 快照 revision 对既有条目不漂移（tasks 1.5）。
- `generic` 预设支持三档 wire，缺省仍是 `chat_completions`（不变）；`kimi`、`deepseek`、`mock` 不支持 `anthropic_messages`（装载期回落缺省 + 人话 warning，同既有「deepseek 配 chat」模板）。
- 端点 = `{base_url}/v1/messages`。Anthropic 与 MiniMax 的文档里 base_url 都**不含** `/v1`（F1、F19），这与 OpenAI 系 provider（base 含 `/v1`）相反。装载期对该方言的 base_url 以 `/v1` 结尾给一条人话 warning（点名会拼成 `/v1/v1/messages`），不自动改写。

### D2 手写适配层，不引入外部 SDK

沿用已归档 change 的 D2：Lumir 的流式分片转发、在途停止保留产出、错误诊断落盘、留存重建才是体量所在，SDK 覆盖不到；Anthropic 方言字段（`signature`、`output_config`、顶层 `cache_control`）又要求精确控制请求体。是否存在官方 Rust SDK：**未验证**（本轮没有检索，也不影响决策）。Revisit 触发条件同既有 D2。

### D3 鉴权头与版本头

- 请求头：`x-api-key: <key>`、`anthropic-version: 2026-10-21`、`content-type: application/json`。`anthropic-version` 是代码常量（单一写值处），不进配置。
- `x-api-key` 对 `anthropic` 预设是官方形态（F1）；对 MiniMax，文档说两种头都受支持、同时出现优先 Bearer（F20）。选 `x-api-key` 的理由：①两家都文档化；②与官方 SDK 默认行为一致，MiniMax 的全部示例都经 SDK 发请求；③只发一个头，不把密钥双份发往自定义地址。若探针 P5 显示 MiniMax 拒绝 `x-api-key` 或拒绝 `anthropic-version` 头，改为按预设选头（实现层，不改本 change 的 spec 外形）。其它厂商要求仅 Bearer 的情形：没有指名消费者，不做（AGENTS.md「变更默认直接切断」）。
- `generic` 的 `api_key` 为空时 SHALL 不发 `x-api-key`（同既有「空 Key 不发 Authorization」口径）。
- 版本取值：官方文档称应发送 `anthropic-version`、推荐最新版（F1），故取 `2026-10-21`；若 P1 在官方端点上证明被拒，回落 `2023-06-01`（F2 的两个版本对本 change 发送的字段集无差别）。

### D4 请求体

```json
{
  "model": "claude-opus-5-5",
  "max_tokens": 32000,
  "stream": true,
  "system": "…",
  "messages": [ … ],
  "tools": [ {"name":"vault_read","description":"…","input_schema":{…}} ],
  "thinking": {"type":"adaptive","display":"summarized"},
  "output_config": {"effort":"high"},
  "cache_control": {"type":"ephemeral"}
}
```

- `system`：字符串；空串不发。`tools`：由 canonical 工具定义（Responses 形态 `{type:"function", name, description, parameters}`）改键为 `{name, description, input_schema}`；**工具集为空（压缩 / 命名调用）时整个 `tools` 字段省略**（空数组是否被接受：未验证，省略最保守）。`tool_choice` 一律不发（缺省即 auto，MiniMax 也只支持 auto，F21）。
- 不发：`temperature` / `top_p` / `top_k`（F2、F21）、`stop_sequences`、`metadata`、`service_tier`、任何 beta 头。
- `thinking` / `output_config`：仅当该模型在 `models` 清单里声明 `effort: true`（既有 `HarnessConfig::effort_supported`）时发送。`anthropic` 预设发 `thinking:{type:"adaptive", display:"summarized"}`（`summarized` 才有可展示的思考文本，F7；Anthropic 文档说明省略显示只省延迟不省钱，展示与否不影响计费）；`generic` 发 `thinking:{type:"adaptive"}`（MiniMax 文档示例的形态，F21；不带 `display`，该字段 MiniMax 是否接受**未验证**，因此不发）。`output_config.effort` 取既有三档（`low` / `high` / `max`）原样映射——不新增 `medium` / `xhigh` 档，沿用 Alex 2026-10-06 裁决的 Low / High / Max。未声明 `effort` 的模型不发这两个字段（Opus 5.5 此时仍会自适应思考，只是 `display` 缺省 `omitted`，面板看不到思考文本，签名照常回放）。
- `max_tokens`：见 D12。
- `cache_control`：见 D7。

### D5 items → messages 翻译（发送边界的单一构造点）

与既有两方言同纪律：`Session.input` 保持 canonical Responses 形态，**翻译只发生在 `AnthropicMessagesClient::build_wire_body`**，`wire_body_bytes` 与发送共用它；留存项不被改写。翻译以「响应段」为单位：canonical 里连续的 `[reasoning?, assistant message?, function_call*]` 是模型一次响应，其后紧随的 `function_call_output*` 是它的工具结果。

| canonical | Anthropic | 规则 |
|---|---|---|
| `Request.system` | 顶层 `system` | 空串不发 |
| user 消息 | `{role:"user", content:[…]}` | `input_text` → `{type:"text"}`（空文本块丢弃，空文本会被拒）；`input_image`（`expand_image_refs` 之后是 data URL）→ `{type:"image", source:{type:"base64", media_type, data}}`，data URL 解析失败按附件错误收口（不静默缺图） |
| 响应段（reasoning + 正文 + N 个 function_call） | **一条** `{role:"assistant", content:[…]}` | 内容 = 思考块（按 `at` 插回，见 D6）+ 一个 `text` 块（正文非空时）+ N 个 `tool_use{id=call_id, name, input}`；`arguments` 字符串解析为对象，`""` 视为 `{}`，解析失败发 `{}` 并落诊断 `invalid_tool_arguments` |
| 紧随的 function_call_output 组 | 一条 `{role:"user"}`，内容以 N 个 `tool_result{tool_use_id, content}` 开头 | 按调用顺序；`output` 为空串时省略 `content`（可选字段，F9）；tool_result 在前是硬规则（F9） |
| 输出组之后的连续 user 项（steer 注入等） | **并入同一条 user 消息、排在 tool_result 之后** | API 本会合并相邻同角色消息（F10），这里显式合并，让「tool_result 在前」可由本地断言判定 |
| 悬空 function_call（恢复边界：有调用无输出） | 丢弃该 `tool_use` + 诊断 `dangling_tool_use` | 否则整条请求被「tool_use ids were found without tool_result blocks immediately after」拒掉（F9 同页）；丢弃后若该 assistant 消息一无所有则整条省略 |
| 孤立 function_call_output | 丢弃 + 诊断 `orphan_function_call_output`（既有 code） | |
| 非 Anthropic 来源的 reasoning 项（无 `anthropic` 载荷） | 丢弃，一次请求聚合一条诊断 `foreign_reasoning_dropped` | 它们没有 `signature`，原样发会 400；留存项不改写 |
| 其余角色（canonical 现不产生 mid-history `system` 项） | 防御性按 user 文本块处理 | 单测覆盖，不上屏 |

不变量（单测断言）：①每个 `tool_use.id` 都有紧随其后的 `tool_result`；②user 消息里 `tool_result` 恒在 text / image 之前；③请求最后一条消息是 user（4.6+ 型号拒绝预填，F10），否则本地报错而不是发出；④无空文本块；⑤工具名匹配 F9 的正则（不匹配的工具名在**注册期**暴露，不是发送期——现有工具名均为 `vault_read` 类下划线形态，实现任务 2.9 核对全表与子代理 / 定时 / Web 工具）。

### D6 思考块：回放项的 additive 扩展

**流解析**：每个 `thinking` 块累加 `thinking_delta` 文本（同时即时 `sink.reasoning_delta`，展示通道不变）与 `signature_delta`；`content_block_stop` 时若 signature 非空则成块 `{type:"thinking", thinking, signature, at}`；`redacted_thinking` 整块 `{type:"redacted_thinking", data, at}`。**没有 signature 的思考块（在途停止切在块中间）丢弃，不回放**——无签名块回放必 400。`at` = 该块之前已出现的「canonical 非思考块」个数（连续 text 块折叠计 1 块，每个 tool_use 计 1 块）。文本块出现在 tool_use 之后的少见形态会被 canonical 提到调用之前（正文本就不带签名，文本重排不违反 F11），`at` 以 canonical 序列计，保证翻译确定。

**canonical 形态**（一次响应至多一个 reasoning 项，与 `TurnOutput.reasoning: Option<Value>` 的既有形状一致）：

```json
{"type":"reasoning",
 "summary":[{"type":"summary_text","text":"各 thinking 块文本按序拼接（可空）"}],
 "anthropic":{"blocks":[
   {"type":"thinking","thinking":"…","signature":"…","at":0},
   {"type":"redacted_thinking","data":"…","at":1}]}}
```

- `summary` 只为展示与跨方言折叠（`thinking::reasoning_text` 读它；chat 方言折成 `reasoning_content`，Responses 方言作 summary 回放）；全是空串（`display:"omitted"`）时省略该键。
- `normalize_reasoning_item` 白名单增加 `anthropic` 一键（原样保留，不解析）；`session.rs` 的 `assistant_item` 与恢复时的归一都经它，**签名因此不会被静默剥掉**。
- **回放**：翻译层按 `at` 把块插回 `[text?, tool_use…]` 序列；块内容（含 `thinking:""` 的空文本块）一字不改。
- **跨方言**：Responses 与 chat 方言在发送边界对 reasoning 项剥掉 `anthropic` 键（chat 本就只读 `summary` / `content`，只需断言；Responses 方言是逐项直发，需新增一道纯函数过滤——这是本 change 对既有方言代码的唯一触碰，无该键的项是恒等，既有 fixture 逐字节不变）；剥完既无 summary / content / encrypted_content 的 reasoning 项直接不发。反向（Responses / chat 来源项发往 Anthropic）见 D5 表。
- **留存**：`llm_response.reasoning` 本就原样落 `output.reasoning`，含新键；恢复靠 `llm_request` 的 input，不需新增记录形态。`reasoning_encrypted` 读数仅在 client 声明请求密文时落（Anthropic 方言恒不声明）。

**为什么不是重构**：①不改 `TurnOutput` 结构与 `turn.rs` 入队顺序；②「工具调用回合内思考块必须回放」靠同一 reasoning 项随 canonical 历史自然带回；③多块 / 穿插位置靠 `at` 承载；④最坏情形（API 对位置校验比 `at` 能表达的更严）由探针 P2 暴露，那时才需要把 canonical 升级为有序块列表，届时作为升级项另行上报（见 proposal「影响面升级判断」A）。

### D7 Prompt 缓存（Alex 2026-12-08 已裁决）

裁决原话：缓存方案「采纳你的建议。请你安排。」；`generic` 端点的缺省值「默认开。」。落点：

| 端点 | 请求字段 | 依据 |
|---|---|---|
| `anthropic` 预设 | **恒**带顶层 `"cache_control":{"type":"ephemeral"}`（自动缓存，默认 5 分钟 TTL） | 缓存方案第 1 条；[Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) 称不带该字段就不缓存（F17）。预设不支持 `prompt_cache = "off"`：写了回落 `auto` + 人话 warning（同「预设不支持的 wire 档」模板） |
| `generic` + `anthropic_messages` | 由 provider 级可选键 `prompt_cache`（`auto` / `off`）决定，**缺省 `auto`**；`auto` = 发同一顶层字段，`off` = 不发 | 缓存方案第 2 条 + 「默认开。」 |
| 任意端点的块级断点 | 不发 | 缓存方案第 3 条：不在 v1 |

`prompt_cache` 是**可选键、有缺省值**：不写它，`generic` 端点就是 `auto`，用户不需要编辑 `config.json`。

**探针 P7 的角色（已变）**：它不再决定缺省值。tasks 8.7 保留它作证据任务：对 MiniMax-M4 做四次请求（A 组两次完全相同、不带字段；B 组两次完全相同、带顶层字段），记录是否接受 / 忽略 / 拒绝该字段、以及 `cache_read_input_tokens` / `cache_creation_input_tokens`，写入 `.local/probes/anthropic-wire-dec08/P7/` 与 SUMMARY。若 P7 显示 MiniMax **拒绝**该字段，则缺省开会让该端点的所有请求失败——这与「默认开」的裁决直接冲突，实现者 MUST 停下上报 Alex，不得自行把缺省改回 `off`。

**P7 实测（2026-12-09，MiniMax-M4，`api.minimaxi.com/anthropic`）**：顶层 `cache_control` 被接受（200），停手规则未触发；M4 的被动缓存本就生效，字段无额外效果但无害；MiniMax 从不报告 `cache_creation_input_tokens`。Opus 5.5（经 Alex 的网关）上该字段有效：首次 `cache_creation 5732`、第二次 `cache_read 5732`（P3）。详见 §3 / §4.5。

**拒绝兜底（与「不做自动重试」一致）**：`generic` 端点（`prompt_cache = auto`，即请求体确实带了顶层 `cache_control`）返回 4xx 且错误指向 `cache_control`（错误 message 或 raw body 的小写形态含 `cache_control` 子串）时，客户端 SHALL 把该错误改写为面向用户的人话文案，**点名配置键并说明关闭方法**，例如：「端点拒绝了请求里的缓存字段（cache_control）。请在 config.json 里把 `harness.providers.<provider id>.prompt_cache` 设为 `"off"` 后重试（缺省为 `auto`）。端点原始错误：…」。要点：①不自动重试、不自动改成 `off`（缓存开关的变更必须由用户做，且会使缓存前缀变化）；②仅 `generic` 适用——`anthropic` 预设没有 `off` 可选，原错误原样上屏；③错误类别沿用 HTTP 非 2xx（4xx 不可重试），`raw_body` / `request_id` 等诊断字段照落；④provider id 取自 `network_client` 已持有的 `provider` 参数，不另查。该判据是文本子串匹配，端点若用别的措辞拒绝（例如只报「unknown field」而不提 `cache_control`）识别不到，此时用户看到的是端点原文；这一局限接受，不为它扩大匹配面。

缓存读 / 写 tokens 的上屏口径见 D8。已知缓存失效因子（文档，F8 / F17）：改思考档位（effort）与改 `tools` 都使消息级缓存失效；不足 512 tokens（Opus 5.5）不缓存且不报错。思考档位 chip 会话内切换因此会造成一次缓存重建，属预期。

### D8 usage 映射（meter 零改动的前提）

| 既有 `Usage` 字段 | Anthropic 来源 | 说明 |
|---|---|---|
| `input_tokens` | `input_tokens + cache_read_input_tokens + cache_creation_input_tokens` | **与既有两方言口径对齐**：既有 `input_tokens` 是含缓存命中的总输入（ctx% 分子、cache% 分母都吃它）；Anthropic 的 `input_tokens` 只含断点之后部分（F6），不加回去 ctx% 会严重偏低 |
| `cached_tokens` | `cache_read_input_tokens` | cache% = `cached ÷ input`，口径不变 |
| `cache_write_tokens` | `cache_creation_input_tokens` | 既有字段（M443，Kimi K3 缓存写单独计费），随 `llm_response.usage` 留存；气泡不上屏（M533 的既有裁决），本 change 不改 |
| `output_tokens` | `output_tokens` | 含思考 tokens（F7 文档：思考按输出计费、计入 `max_tokens`） |

取数：`message_start.message.usage` 给初值，`message_delta.usage` 是累计值（F5），逐字段取**最新非空**覆盖；缺键按 0。流在 `message_stop` 前断了：用已收到的最新值（与既有「无终态 EOF」处置一致，错误由 `apply_stream_end` 标注）。MiniMax 流里 `message_start` / `message_delta` 是否带 cache 字段：非流式响应文档已证（F22 ②示例、`text-m3-function-call.md` 响应），流式形态**未验证**（U7，P5 录原始 SSE）。

### D9 stop_reason、错误与超限

| 信号 | 映射 |
|---|---|
| `stop_reason: end_turn` / `tool_use` / `stop_sequence` / 缺省 | 正常；`tool_use` 以收集到的 `tool_use` 块为准 |
| `max_tokens` | 正常完成（与既有 `response.incomplete` 一视同仁，不报错）；`stop_reason` 落 `llm_response`；工具调用 JSON 被截断的调用沿用既有「参数非合法 JSON 不执行」过滤 |
| `model_context_window_exceeded` | 正常完成 + 落 `stop_reason`；此时 ctx% 必然逼近 100%，既有自动压缩在本轮结束后触发（不新增错误流） |
| `refusal` | `TurnError`（permanent，code `harness_refusal`，message 带 `stop_details.category`） |
| `pause_turn` | `TurnError`（`FailureKind::Protocol`）：只有服务端工具会产生，v1 不启用 |
| HTTP 非 2xx | 沿用 `http_error_turn_error`，但错误体解析认 Anthropic 形状（`error.type` 作 code，`request_id` 取头 `request-id` 优先、体内顶层 `request_id` 兜底，F14）。可重试性走既有 `retryable()`：408 / 425 / 429 / 5xx（含 529）可重试，其余 4xx 不可 |
| 流内 `event: error` | `error.type` ∈ {`overloaded_error`, `api_error`, `timeout_error`} ⇒ transient；`rate_limit_error` ⇒ transient，但带 `details.error_code`（额度上限，F14）⇒ permanent；其余 ⇒ permanent |
| 无 `message_stop` 的 EOF / 读错误 | 既有 `StreamMissingTerminal` / `StreamTransport` 归一，已收内容保留 |
| 上下文超限 | 预设特征串（小写子串）：`prompt is too long`（F15）、`request_too_large`（F14，体量过大——压缩把历史压成文本后可解）；`generic` 预设并集表同步增补这两条。MiniMax 超窗文案**未验证**（U10，探针成本过高不做，沿用并集表 + 通用 HTTP 错误诊断落盘，首次真实遇到时补特征串） |
| 4xx 且指向 `cache_control`（`generic` + `prompt_cache = auto`） | 改写为点名 `harness.providers.<id>.prompt_cache` 与关闭方法的人话错误，不自动重试（D7） |
| 前缀校验 400 | 见 D10 |

### D10 思考块前缀校验与 append-only

F11 / F12 对 Lumir 的含义（proposal「影响面升级判断」B）：`system` 在会话内固定，满足；`tools` 每轮现算，会随设置改动 / 子代理定义增删变化，也可能随应用升级变化。

v1 兜底（不用 beta 的 `prefix_mismatch_behavior`，理由：它要 beta 头且 MiniMax 无对应物，客户端兜底两家通用）：

1. 客户端收到 HTTP 400 且 message 含 `bound to a different conversation`（F12 的稳定片段）时，**同一次 `complete` 内**重建请求体——丢弃全部 reasoning 项的 `anthropic` 载荷（仅丢思考块，正文与工具调用照发）——重发一次；
2. 重发成功则 `take_wire_diagnostics` 带出 `thinking_prefix_mismatch_dropped`；`turn.rs` 据此在 `Session` 上记「思考下限」`anthropic_thinking_floor = 当前 input 长度`，其后请求对下限之前的项一律不带思考块（于是不会每次请求都先 400 一次）；下限不入 JSONL 的新记录形态——恢复后丢失它，首个请求会再触发一次兜底，成本一次重发；**压缩 / 恢复（`Session::replace_input` 整体替换历史）时下限清零**，因为旧下标不再指向原项（见 §7）；
3. 重发仍 400 ⇒ 按通用错误上屏。

代价：丢掉旧推理上下文并使缓存前缀变化一次。文档允许的合法操作是「去掉最旧 / 全部 / 最新的思考块，但不能去掉中间的」（[Prefix checks](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks)「The thinking you send must be an unbroken run」）——全部丢弃合法；下限之后新产出的块与当时的 `tools` 一致，保持有效。

Opus 5.5 属「可能 400、可能不报错而把失效块喂给模型」（F11），后一种情形客户端**无从察觉**——这正是探针 P4 要量化的东西（tasks 8.4），结果只作证据留档（Alex 2026-12-08「采纳你的推荐。」：v1 不冻结工具列表）；若它显示静默放行明显伤推理质量，再另立 change 重议冻结。

### D11 与既有机制的兼容面

- **steer 抢占**：抢占收口产出的是 canonical 的「调用组 + 「未执行」输出组 + 随后连续 user 项」（`turn.rs` steer 收口），D5 的「输出组之后的连续 user 项并入同一条 user 消息」恰好承接；tasks 6.4 用 `steer_tests.rs` 里同形的 canonical 序列做黄金测试。
- **压缩**：压缩请求是 `tools: []`、单条 user 消息、`system = COMPACT_INSTRUCTION`，不含任何思考块；D4 的「空工具省略 `tools`」覆盖它。压缩后新会话的历史不含旧思考，无前缀校验问题。
- **命名调用（会话标题 / 图片语义命名）**：走同一客户端、`tools` 为空、各自 20 秒超时。Opus 5.5 的思考不可关（F7），命名目标若指向它，每次调用都会思考，20 秒是否够：**未验证**（U11，P9 实测）；文档提示命名目标选便宜快速型号（如 Haiku 5.5），不为此新增特判。
- **撤回最近一条用户消息**：只删尾部，其前的思考块前缀不变，仍有效。
- **子运行**：各自独立 Session，`tools` 按定义白名单固定，与父会话互不影响。
- **会话恢复**：`session_open.wire_api` 记 `anthropic_messages`；留存的 canonical input 含 `anthropic` 载荷，直接灌回；换 provider 恢复的会话按 D5 / D6 的丢弃规则处理。

### D12 `max_tokens`

Anthropic Messages 的 `max_tokens` 是必填项（Messages API 参考），思考 tokens 计入它（F7），MiniMax 文档同样警告「设置过小会导致 `stop_reason` 为 `max_tokens` 且无文本输出」（F21）。既有两方言刻意不发 `max_tokens`（既有 D8），此处必须发。取值：provider 级可选键 `max_tokens`（正整数，上限校验 `1..=128000`，F18 的最大输出），缺省 **32000**——低于 Claude 5.5 系 128K 与 Haiku 4.5 的 64K 上限，且给「自适应思考 + 正文」留足余量。MiniMax-M4 的最大输出上限**未验证**（U6，P8）；若 32000 被拒，用户写该键调小，探针结果回填缺省值的注释。SDK 在 `max_tokens` 过大时强制流式只是客户端校验（Thinking 页「Long requests」），本客户端恒流式，不受影响。

### D13 配置与设置面

- 新键只有两个，均为 provider 条目级、可省：`prompt_cache`（`auto` / `off`，非法值回落缺省 + warning，非 `anthropic_messages` 方言写它给 warning 并忽略）、`max_tokens`（越界 / 非整数回落缺省 + warning）。两键缺省值：`prompt_cache` 对 `generic` 为 `auto`、对 `anthropic` 恒 `auto`；`max_tokens` 为 32000。同时消费者在 client 构造点（REVIEW.md「值或开关声明了却没有消费者」条：声明与消费同 PR）。
- 设置面板 v1 只做：添加表单的预设选项加 `anthropic`、Wire 方言下拉加 `anthropic_messages`（可选项仍由后端能力矩阵下发，前端不复制常量）、zh / en 文案、`anthropic` 预设的缺省说明。两个新键不进面板（Alex 2026-12-08 裁决：只在 `config.json` 手写、可选、有缺省值——`prompt_cache` 缺省 `auto`、`max_tokens` 缺省 32000，不碰 `config.json` 的用户开箱可用）；面板保存时按既有口径原样保留它们。
- `docs/specs/config-reference.md` 的 `[harness]` 表补两键与第三档 wire，注明「`base_url` 不含 `/v1`」。

### D14 留存形态

`session_open.wire_api` 取值扩展；`llm_response` 增记 `stop_reason`（可选键，缺席 = 非 Anthropic 方言或流未给出）；新增 `wire_diagnostic` code：`foreign_reasoning_dropped`、`thinking_prefix_mismatch_dropped`、`dangling_tool_use`、`invalid_tool_arguments`。其余记录形态不变；「恢复充分性」判据（仅凭 JSONL 重建请求）在本方言下成立——canonical input 是唯一事实源，翻译确定。

## 3. 未验证清单（每项对应探针；2026-12-09 探针结果回填）

> 探针由 Alex 本人用自己的 Key 跑（agent 未接触 Key），读数已脱敏，证据目录 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/P1…P9/`（`result.json` + 每次请求的 `*.request.json` / `*.response.txt` / `*.meta.json`）；汇总 `SUMMARY.md` 同目录。**Anthropic 侧读数全部经 Alex 的中转网关（F25），不是直连官方端点。**

| # | 事项 | 状态 | 观测（探针） |
|---|---|---|---|
| U1 | `anthropic-version: 2026-10-21` 被接受 | **已解决（经网关）** | P1 / P3 等全部 200；直连 api.anthropic.com 未验证（网关可能不校验该头） |
| U2 | MiniMax 接受 `x-api-key` 与 `anthropic-version` 头 | **已解决** | P5：x-api-key / Bearer × 带 / 不带版本头，四种组合全 200，`anthropic-version` 可省 |
| U3 | MiniMax 对 `thinking.display` 的态度 | 不需要 | 本 change 对 generic 不发该字段 |
| U4 | MiniMax-M4 对顶层 `cache_control` 接受 / 忽略 / 拒绝 | **已解决：接受（200）** | P7：B1 / B2 均 200；读数与 A2 相同 ⇒ 字段无额外效果但无害，**缺省开不冲突**（停手规则未触发） |
| U5 | MiniMax-M4 是否被动缓存 | **已解决：是** | P7：A1 `cache_read` 180、A2 2624（不带字段）；B1 / B2 2624；P5 / P8 短前缀也有 128 / 192。MiniMax **从不报告** `cache_creation_input_tokens` |
| U6 | M4 的 `max_tokens` 上限，32000 是否被拒 | **已解决：32000 被接受** | P8 `max32000` 200；D12 缺省 32000 保持 |
| U7 | MiniMax 流式 usage 字段形态 | **已解决** | F28；P5 / P7 / P8 原始 SSE |
| U8 | MiniMax 多轮 thinking 签名回放被接受 | **未验证（探针没有走到）** | P6 turn1 无思考块（M4 按需思考，只发了两个并行 `tool_use`），turn2 / turn3 回带的是无思考块的历史 ⇒ 200 只证明「并行工具往返 + 无思考块」可用。M4 的思考块**带 signature**（P5 的 Bearer 无版本头那次有 `signature_delta`），回放是否被接受仍待一个能诱发思考的补跑（tasks 8.11） |
| U9 | Opus 5.5 前缀校验失败是 400 还是静默放行 | **未验证（探针没有走到）** | P4 turn1 无思考块（只有一个 `tool_use`），前缀校验只作用于思考块 ⇒ 「改 tools 后 200」**不回答 U9**；且结果来自网关。只能当作「无思考块的历史上改 tools 不被拒」的证据 |
| U10 | MiniMax 超窗错误文案 | 未验证（未探） | 沿用并集表 + 诊断落盘，首次真实遇到时补特征串 |
| U11 | 命名调用耗时（20 秒超时是否够） | **已解决：远低于 20 秒** | P9（各 3 次，带 adaptive thinking + effort）：Opus 5.5 1.66–2.43 s（首字节 1.50–2.23 s）、Haiku 5.5 1.31–1.48 s（1.10–1.28 s）、M4 0.70–0.98 s（0.49–0.83 s）；Opus 5.5 的数据经网关 |
| U12 | 空 `tools` / 空 `tool_result.content` / 仅含思考块的 assistant 消息 | **部分解决** | P2：空 `tool_result.content` ⇒ 200（经网关）；空 `tools` 本方案省略；仅思考块的 assistant 消息 n/a（turn1 无思考块），本方案整条省略，不依赖 |
| U13 | `at` 位置模型能否通过 Opus 5.5 的顺序校验 | **未验证（探针没有走到）** | P2 turn1 只有两个并行 `tool_use`、没有思考块 ⇒ turn2 回带等于无思考块往返 ⇒ 200 不构成证据；P1 有思考块但只做了单轮 |

**其余已确认的事实**（不在原 U 清单）：官方 SSE 形态经网关一致（F25）；`message_start.usage` 在网关上只是估算、终态 `message_delta` 才是真值（F26，印证 D8）；网关错误体非 Anthropic 形状（F27，映射核对见 §4.5）；顶层 `cache_control` 在 Opus 5.5（网关）上有效——P3：不带 ⇒ `cache_creation 0 / cache_read 0`，带 ⇒ 首次 `cache_creation 5732`、第二次 `cache_read 5732`（Alex 缓存裁决第 1 条的字段形态得到验证）；`stop_reason: "max_tokens"` 形态（P8，M4）：流里 `message_delta.delta.stop_reason` 为 `max_tokens`，被截断的 thinking 块无 signature。

## 4. 测试与证据计划

**原则**：判定层全是纯函数，用合成 fixture 钉死；端到端用本地合成桩端点；真实端点只做冒烟（烧配额、要 Key）。所有 fixture 为合成内容，不含真实 vault 内容。

### 4.1 wire 翻译与解析单测（cargo，不起 HTTP）

fixture 放 `src-tauri/tests/fixtures/anthropic/`，形状按 F3 / F4 / F5 的文档示例手写（标注「合成，依 Anthropic 文档示例形状」），每个解析 fixture 是一段 SSE 字节流：纯文本；`thinking`+`signature`（含 `display:"omitted"` 的空文本块）；`redacted_thinking`；思考块穿插在 text 与多个 `tool_use` 之间；并行 `tool_use` + `input_json_delta` 分片（含空参数）；带 cache 字段的 usage 与 `message_delta` 累计覆盖；`ping` 与未知事件类型；`event: error`（`overloaded_error` / `rate_limit_error` 含 `details.error_code`）；在途停止切在 thinking 块中间（无 signature 块被丢弃）；无 `message_stop` 的 EOF；各 `stop_reason`。翻译黄金测试：canonical items → 期望 `messages` JSON，覆盖 D5 表每一行（含 steer 抢占形态、悬空 / 孤立、foreign reasoning、图片、`at` 插回、tool_result 在前、结尾为 user）。跨方言：`anthropic` 载荷经 Responses / chat 翻译后被剥掉；无该键的既有项逐字节不变（复用既有 fixture 做恒等断言）。

### 4.2 本地桩端点验收（无需 Key，进验收套件）

一个 node 桩 `scripts/acceptance/stubs/anthropic-stub.mjs`（合成内容，监听套件分配的空闲本地端口，不占用 `LUMIR_ACCEPTANCE_PORT`）：按文档规则校验请求（F9：tool_result 在前且同一条消息；F11：回带的 thinking 块与上一响应逐字节一致，否则回 400 并给 F12 的文案；F10：末条为 user），并回放脚本化 SSE（含 thinking+signature、并行 tool_use、`overloaded_error`、cache usage：请求带顶层 `cache_control` 时回非零 `cache_read_input_tokens`）。验收场景以 `generic` + `anthropic_messages` + 桩 Base URL 起真 app：①思考 + 工具往返，桩断言签名原样回带；②并行工具调用；③529 后手动重试成功；④桩注入 F12 的 400，断言客户端丢弃思考块重发并落诊断；⑤cache usage 上屏（会话累计 cache%）；⑥steer 抢占后的请求形状合法。桩的每条断言按 openspec-workflow「新断言的反向必红」各做一次红 / 绿实测。

### 4.3 mock 预设验收（既有 fixture 通道）

mock 在 client 之上，不走翻译层，只能验 canonical 形态：fixture 给出带 `anthropic.blocks` 的 reasoning 项，断言它进 `llm_response.reasoning`、随后续 `llm_request.input` 原样出现、经压缩 / 撤回 / 恢复后不被白名单剥掉；`usage.cache_write_tokens` 读数口径不变。另加一条设置面板场景：添加 `anthropic` 预设 provider、Wire 方言下拉含 `anthropic_messages` 且对 kimi / deepseek 置灰（真机 WKWebView）。同时回扫既有场景里对 wire 形状 / 预设枚举的断言（先例 tasks 6.3 的做法）。

### 4.4 真实端点冒烟（需要 Alex 提供 Key，烧配额）

探针脚本**不入库**（要读密钥环境变量），放 `.local/probes/anthropic-wire-dec08/scripts/`，证据 `.local/probes/anthropic-wire-dec08/<Pn>/`（请求体 / 原始 SSE / 响应头，密钥与 `Authorization` / `x-api-key` 值一律脱敏后落盘）。清单见 tasks §8，逐条对应 §3 的未验证项。

**Alex 必须提供**（脚本只读环境变量，不写盘、不进仓库、不进日志）：

1. `LUMIR_PROBE_ANTHROPIC_KEY`：Anthropic Console 的 API Key，所属工作区能调用 `claude-opus-5-5`；P9 另需 `claude-haiku-5-5`（对照命名调用耗时）。按模型总览的单价（Opus 5.5 输入 $4 / 输出 $20 每 MTok，[Models overview](https://platform.claude.com/docs/en/models/overview)）估算，P1–P4、P8、P9 合计在数万 tokens 量级，成本上界 **未验证**，建议给该 Key 设 ≤ 5 美元的额度上限。
2. `LUMIR_PROBE_MINIMAX_KEY` 与 `LUMIR_PROBE_MINIMAX_BASE`：MiniMax 的 API Key（能调用 `MiniMax-M4`）与它所属平台的 Anthropic 兼容 Base URL（文档给的是 `https://api.minimax.cn/anthropic`；**2026-12-09 实测** Alex 的中国站账号可用 `https://api.minimaxi.com/anthropic`，同一把 Key 打 `api.minimax.cn/anthropic` 返回 401，故以账号所在站点为准；国际站域名如 `api.minimax.io` 未验证）。P5–P8 合计成本未验证（M4 单价本轮未抓到），同样建议设额度上限。
3. 真机 dogfood 阶段（实现之后，不属于探针）：在设置面板添加两条 provider——`anthropic` 预设（Key + 模型清单 `claude-opus-5-5`，声明 `effort: true`、`vision: true`、`window: 1000000`）与 `generic` 预设（Base URL = 上面的 MiniMax 地址、Wire 方言 = `anthropic_messages`、模型 `MiniMax-M4` 同样声明）。改 `~/.config/lumir` 前按惯例先备份；探针本身不碰该目录。

### 4.5 2026-12-09 真实端点探针读数（Alex 本人执行；Anthropic 侧经中转网关）

证据：`/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/`（`P1`…`P9` 各含 `result.json`、`*.request.json`（密钥已脱敏）、`*.response.txt`、`*.meta.json`；`SUMMARY.md` 为逐项汇总）。执行者：Alex（agent 全程没有接触 Key）。

| 探针 | 目标端点 | 读数 |
|---|---|---|
| P1 | Opus 5.5（**网关**） | 200；SSE 事件 `message_start` / `ping` / `content_block_*` / `message_delta` / `message_stop`；thinking 块带 `signature`（`signature_delta`）；终态 usage `input_tokens 1949 / output_tokens 19`（`message_start` 估算为 25）；`stop_reason: end_turn` |
| P2 | Opus 5.5（网关） | turn1 两个并行 `tool_use`（**无思考块**）；turn2 原样回带 200；空 `tool_result.content` 200；仅思考块的 assistant 消息 n/a |
| P3 | Opus 5.5（网关） | 不带 `cache_control`：两次 `cache_creation 0 / cache_read 0`（`input_tokens 5750`）；带顶层 `cache_control`：首次 `cache_creation 5732 + input 18`，第二次 `cache_read 5732 + input 18`（`cache_creation:{ephemeral_5m_input_tokens}` 子对象在场） |
| P4 | Opus 5.5（网关） | turn1 单个 `tool_use`（**无思考块**）；tools 不变 200；改一个 tool 描述词后仍 200，无报错。**不回答 U9**（历史里没有思考块，前缀校验没有对象） |
| P5 | MiniMax-M4（`api.minimaxi.com/anthropic`） | `x-api-key` / Bearer × 带 / 不带 `anthropic-version` 四种组合全 200；四次里只有一次带 thinking 块（带 signature） |
| P6 | M4 | turn1 两个并行 `tool_use`（无思考块）；turn2 / turn3 回带 200 |
| P7 | M4 | 顶层 `cache_control` 被接受（200）；被动缓存已生效；`cache_creation` 恒 0。首次运行脚本退出码 4 是**探针脚本的误报**（当时两组都 401，前提不成立）；lead 已修 `P7.mjs`（加前提检查：不带字段的 A1 失败即退出 1，不判停手），修后重跑结果见上，**停手规则未真正触发** |
| P8 | M4 + 网关 | `max_tokens 32000` 200；base64 图片 200；`max_tokens 16` ⇒ `stop_reason: max_tokens`、被截断的 thinking 块无 signature；MiniMax 401 / 400 错误体形状见 F23 行；网关 401 错误体见 F27 |
| P9 | Opus 5.5（网关）/ Haiku 5.5（网关）/ M4 | 3 次总耗时：Opus 1.66–2.43 s、Haiku 1.31–1.48 s、M4 0.70–0.98 s，全部远低于命名调用 20 秒超时 |

**网关错误体与 Lumir 映射的核对**（读 `anthropic.rs::anthropic_http_error` + 临时单测实跑，临时测试已撤回，代码未改）：
- 网关 401 `{"error":{"code":"","message":"Invalid token (request id: …)","type":"new_api_error"}}`：解析出 `code = new_api_error`、`message = "Invalid token (request id: …)"`，`HttpNon2xx(401)`、不可重试、非超限。`new_api_error` 不在 ERROR_COPY ⇒ 面板按既有口径回落显示后端 message，**文案可读、不破**（英文原文，zh 界面也是英文，且不含「检查 API Key」类提示——与官方 `authentication_error` 同样没有专门文案，属既有行为）。
- 小缺口（P3）：网关的请求 id 在响应头 `x-oneapi-request-id`，不在 `REQUEST_ID_HEADERS` 里（该表目前有 `x-request-id` / `request-id` / `x-msh-request-id` / `x-trace-id` / `trace-id`），体内也没有 `request_id` 键 ⇒ `TurnError.request_id = None`。id 仍在 `message` 文本与 `raw_body` 里，用户看得到、留存也有，只是结构化字段为空。一行即可补（把 `x-oneapi-request-id` 加进表），本次任务按约定不改代码，已上报 lead。
- MiniMax 401 / 400：`code = authentication_error / invalid_request_error`，message 原文，`request_id` 取头 `trace-id`（在候选表里）或体内 `request_id`，映射正常。

## 5. 风险

| 风险 | 等级 | 对冲 |
|---|---|---|
| Opus 5.5 前缀校验静默放行失效块，推理质量悄悄下降而不报错 | 中 | P4 量化留档；v1 不冻结（Alex 已裁）；诊断落盘只覆盖能察觉的 400 |
| `at` 位置模型不足以通过顺序校验 | 低中 | P2 暴露；失败即升级 canonical 为有序块列表（升级项，另上报） |
| `generic` 缺省开而某端点拒绝 `cache_control` | 低中 | D7 拒绝兜底：错误文案点名 `prompt_cache = "off"`；P7 先在 MiniMax 上取证，被拒则停下上报 |
| 流式 usage 字段在 MiniMax 上缺失，cache% 恒 0 | 低 | U7 / P5；缺键按 0，不报错（既有「无 usage 不更新 meter」纪律） |
| 命名调用在 Opus 5.5 上超时 | 低 | P9；文档提示；失败静默（既有 `harness_title_failed` 口径） |
| 对既有 Responses 方言的发送边界新增过滤引入回归 | 低 | 恒等断言复用既有 fixture；无该键的项逐字节不变 |
| 视觉基线因设置面板新增选项而变 | 低 | 基线更新是人肉裁决点：变动时停下报告 Alex，不自行 `--update` |

## 6. 回退路径

删除 provider 条目即回到原有方言；既有两个方言一行不动（发送边界剥键对无 `anthropic` 键的项恒等）。思考下限只在内存里。

## 7. 已知边界（实现期补记）

- **429 额度上限在 HTTP 路径与流内路径的可重试判定不一致**（评审 r1 P3-5）：流内 `error` 事件里带 `details.error_code` 的 `rate_limit_error`（额度上限，官方文档称「keeps failing until access resumes」）判 permanent（D9）；HTTP 非 2xx 的 429 沿用既有 `retryable()`，一律可重试——与 spec「429 可重试」一致。重试是用户手动点「重试」，危害小；后续可把 HTTP 路径也读 `details.error_code` 收口为同一判据（同一语义两处真源，REVIEW.md），本 change 不动。
- **压缩 / 恢复清零思考下限**（评审 r1 P2-1）：`Session::replace_input` 整体替换历史时同时把 `thinking_floor` 清零（旧下标不再指向原项）；不清零会在压缩后静默丢掉新历史里工具回合内的思考块。
- **缓存拒绝文案经事件 params 带具体 provider id 与端点原文**（评审 r2 P2-2，取代 r1 时「固定文案写 `<provider id>`」的做法）：`TurnError` 增可选 `params`，`events::error_for_turn` 只在其非空时给 error 事件附 `params` 键（目前仅 `harness_cache_control_rejected` 的 `provider` / `detail`，`detail` 限长 300 字符、抹掉 API Key 原文）；前端 `errorText` 以 D1144 模板（`{provider}` / `{detail}`）插值。其它 code 的事件形态逐字节不变（单测 `error_for_turn` 对照 `error`）。
- **探针覆盖面的缺口（2026-12-09）**：Opus 5.5 与 MiniMax-M4 在 P2 / P4 / P6 的 turn1 都**没有产出思考块**（模型按需思考，简单的工具调用直接发 `tool_use`），所以「带 signature 的思考块原样回放」「`at` 位置模型」「前缀校验」三件事在真实端点上**都没有被探针走到**（U8 / U9 / U13）。已通过的是：单轮思考块 + signature 的流式形态（P1）、无思考块的并行工具往返（P2 / P6）、空 `tool_result`。补跑需要一个能诱发思考的提示（先要求推理再调用工具），见 tasks 8.11。
- **经网关的 Anthropic 读数不等于官方端点读数**：网关可能不校验 `anthropic-version`、不执行官方的前缀校验，也改写了 `model` 与 `usage`（F25）。因此 U1 / U12 对官方端点仍是「经网关已通过」。
