# Tasks: add-harness-anthropic-messages-dec08

> 本 change 处于节点 1（提案评审）。以下任务在节点 1 通过后才开工；§8 的真实端点探针需要 Alex 提供 Key（见 design §4.4），拿不到 Key 时 §8 整节标「证据缺口」并停手上报，不得用合成数据冒充。

## 1. 配置 schema

- [x] 1.1 `WireApi` 增加第三档 `AnthropicMessages`（`anthropic_messages`）；`WireApi::parse` / `as_str` 同步；ts-rs 重导出 `src/bindings/**`，先 `git add` 再跑门禁（bindings-drift 纪律）
- [x] 1.2 `ProviderPreset` 增加 `Anthropic`（位置在 `Deepseek` 与 `Generic` 之间，变体顺序即规范顺序，同步 `as_str` / `parse` / `official_base_url`（`https://api.anthropic.com`）/ `default_wire_api` / `supports_wire_api` / `requires_api_key` / `store_false`）
- [x] 1.3 `supports_wire_api` 矩阵：`anthropic` 只支持 `anthropic_messages`；`generic` 支持三档；`kimi` / `deepseek` / `mock` 不支持 `anthropic_messages`；不支持档位装载期回落缺省 + 人话 warning（沿用 `validate_wire_api` 模板）
- [x] 1.4 provider 条目新增两个可选键：`prompt_cache`（`auto` / `off`；`anthropic` 预设写 `off` 回落 `auto` + warning；非 `anthropic_messages` 方言写它给 warning 并忽略）与 `max_tokens`（`1..=128000`，缺省 32000，越界 / 非整数回落缺省 + warning）；`prompt_cache` 对 `generic` 的缺省为 `auto`（Alex 2026-12-08「默认开。」），常量 `DEFAULT_GENERIC_PROMPT_CACHE = auto` 单一写值处；两键均可选、不写即缺省
- [x] 1.5 核对预设顺序变化对 `settings` 快照 revision、provider 列表顺序、active 回退（`kimi → deepseek → anthropic → generic`）的影响；既有配置（无 anthropic 条目）revision 与回退结果逐字节不变，单测钉死。**读数**：`revision_of` 只读 raw JSON（与预设枚举序无关），`preset_rank` / `provider_order` 只影响列表展示序与 active 回退；既有无 anthropic 条目的配置的快照与回退结果不变（`settings` 全量单测 101+ 通过，含新增 `anthropic_preset_in_capabilities_and_optional_keys_survive_updates`）
- [x] 1.6 装载期对 `anthropic_messages` 方言的 `base_url` 以 `/v1` 结尾给人话 warning（不自动改写）
- [x] 1.7 设置面能力矩阵下发新预设与新 wire 档（官方 Base URL / 支持档 / 要求 Key / 缺省档）；前端不复制常量

## 2. AnthropicMessagesClient（`src-tauri/src/harness/llm.rs`）

- [x] 2.1 `network_client` 增加 `AnthropicMessages` 分支：端点 `{base}/v1/messages`；头 `x-api-key`（空 Key 不发）/ `anthropic-version`（代码常量 `2026-10-21`）/ `content-type`
- [x] 2.2 `build_wire_body` 单一构造点（`wire_body_bytes` 与发送共用）：design D4 的字段集；空 `system` / 空 `tools` 省略；不发 `tool_choice` / 采样参数 / `stop_sequences`；`thinking` + `output_config.effort` 仅 `effort_supported` 时发（`anthropic` 预设带 `display:"summarized"`，`generic` 不带）；顶层 `cache_control` 按 design D7 表
- [x] 2.3 items → messages 翻译按 design D5 表全覆盖（响应段合并、tool_result 在前、相邻 user 并入、悬空 / 孤立 / foreign reasoning 丢弃 + 诊断、空文本块丢弃、图片 data URL → base64 源、`arguments` 解析规则、末条为 user 的不变量）
- [x] 2.4 SSE 解析（design F3 / F4）：按事件名分流；text / thinking 增量即时 `sink` 转发；`input_json_delta` 累加、`content_block_stop` 定稿（空 → `{}`）；`ping` 与未知事件忽略；`message_stop` 置终态；在途停止保留已产出且丢弃无签名思考块
- [x] 2.5 思考块捕获：`thinking` / `redacted_thinking` 成块带 `at`，组装 canonical reasoning 项（design D6）；`summary` 为各块文本拼接
- [x] 2.6 usage 映射（design D8）：`message_start` 初值 + `message_delta` 累计覆盖；`input_tokens` 加回两项缓存读数；缺键按 0
- [x] 2.7 `stop_reason` / 错误映射（design D9）：Anthropic 形状错误体解析、`request-id` 头、流内 `error` 事件归一、`refusal` / `pause_turn` 处置、预设超限特征串（`prompt is too long` / `request_too_large`；`generic` 并集表同步）
- [x] 2.8 前缀校验兜底（design D10）：识别 400 + `bound to a different conversation`，同次 `complete` 内丢思考块重发一次，`take_wire_diagnostics` 带出 `thinking_prefix_mismatch_dropped`
- [x] 2.9 核对全部注册工具名（含子代理 / 定时 / Web 工具）匹配 `^[a-zA-Z0-9_-]{1,128}$`；不匹配者在注册期暴露
- [x] 2.11 缓存拒绝兜底（design D7）：`generic` + `prompt_cache = auto` 且 4xx 错误 message / raw body（小写）含 `cache_control` 时，把用户可见错误改写为点名 `harness.providers.<provider id>.prompt_cache = "off"` 的人话文案（保留端点原文与全部诊断字段）；不自动重试、不自动关闭；`anthropic` 预设不改写
- [x] 2.10 `title_client` / `naming_client` / 压缩调用经 `network_client` 自然获得该方言，无另起装配路径（REVIEW.md「同一语义两处真源」）

## 3. 思考回放项（additive 扩展）

- [x] 3.1 `normalize_reasoning_item` 白名单放行 `anthropic` 键（原样保留）；`session.rs` 的 `assistant_item` 与恢复归一都经它，单测：带 `signature` 的块经入队 / 恢复 / 再入请求后逐字节不变
- [x] 3.2 Responses 方言发送边界新增纯函数过滤：reasoning 项剥 `anthropic` 键，剥后无 summary / content / encrypted_content 的项不发；chat 方言断言同一行为；既有 fixture 做恒等断言（无该键的项逐字节不变）
- [x] 3.3 `thinking::reasoning_text` 对带 `anthropic` 载荷的项仍只读 `summary` / `content`，密文 / 签名永不进展示通道（单测）

## 4. turn / 会话集成（最小触碰）

- [x] 4.1 `llm_response` 增记可选键 `stop_reason`；`session_open.wire_api` 记 `anthropic_messages`
- [x] 4.2 `wire_diagnostic` 新 code（`foreign_reasoning_dropped` / `thinking_prefix_mismatch_dropped` / `dangling_tool_use` / `invalid_tool_arguments`）经既有 sidecar 路径落盘
- [x] 4.3 `Session` 增「思考下限」内存字段；`turn.rs` 每次请求前经 `LlmClient::set_thinking_floor` 写给 client（**实现偏离**：design / 本条原文写「`Request` 携带它」，改用 trait 方法以免改动 20 余处 `Request` 构造点，语义不变），收到 `thinking_prefix_mismatch_dropped` 诊断后回写会话；翻译层对下限之前的项不带思考块
- [x] 4.4 其余 `turn.rs` 流程（入队顺序、steer 收口、压缩、撤回）一行不改；单测证明 canonical 序列与改动前逐字节相同

## 5. 前端与设置面

- [x] 5.1 `src/settings-panel.ts`：添加表单预设选项含 `anthropic`；Wire 方言下拉含 `anthropic_messages`，不支持的档位按能力矩阵置灰并给原因；provider 列表预设标签与排序（Wire 下拉对 kimi / deepseek 置灰 `anthropic_messages` 由能力矩阵驱动）
- [x] 5.2 `src/copy-data.ts`：zh / en 文案（预设说明、Wire 说明含 `{base}/v1/messages`、`wire_api` 非法值提示的可选集合同步）
- [x] 5.3 `tests/unit/settings-panel.test.ts` 与 `tests/unit/first-run-error-copy.test.ts` 同步；`tests/visual/scenes/provider-config.ts` 等 fixture 如需新增预设样例，用合成数据
- [x] 5.4 若设置面板截图基线因新增选项变化：**停下并向 Alex 报告，不自行 `--update`**（基线更新是人肉裁决点）；视觉门禁动过相关代码须本地 `scripts/gate.sh visual` 跑一次。**读数**：本 change 未新增任何视觉基线，也没有基线因它变化；`gate.sh visual` 的 `visual-regression` 里 2 条失败（`list-semantics-dec05.spec.ts:175` 与 `render-link.spec.ts:66`）与本 change 无关——前者在**基线提交 `d588b4ba` 的 `git archive` 副本上同一组合命令同样失败**、单跑通过（顺序相关的既有 flake），后者单跑通过（见证据目录），不是基线更新问题，未执行任何 `--update`

## 6. 单测（cargo / vitest，合成 fixture）

- [x] 6.1 解析 fixture（design §4.1 清单；fixture 放 `src-tauri/tests/harness-fixtures/anthropic/`，沿用该目录既有惯例而非原文的 `tests/fixtures/anthropic/`）：每个 SSE 字节流断言 text / reasoning 分片、calls、reasoning 项（含 `at`）、usage、error kind、终态
- [x] 6.2 翻译黄金测试：D5 表每一行至少一条，含 `at` 插回的多种位置、foreign reasoning 丢弃、悬空 / 孤立调用、图片、末条 user 不变量
- [x] 6.3 usage 映射：带 / 不带 cache 字段、`message_delta` 累计覆盖、ctx% 与 cache% 的端到端算例（`UsageSnapshot` 同键同值不变量不动）
- [x] 6.4 steer 抢占 canonical 序列（取自 `steer_tests.rs` 同形）翻译后：tool_result 在前、并入 user 文本
- [x] 6.5 配置校验：新键缺省 / 合法 / 非法 / 预设不支持、`anthropic` 预设写 `prompt_cache: "off"` 回落、`/v1` 结尾 warning、`wire_api` 三档 × 五预设矩阵
- [x] 6.6 缓存字段：`anthropic` 预设恒带；`generic` 未写 `prompt_cache` 时带（缺省 `auto`），写 `off` 时不带；块级断点一律不出现在请求体
- [x] 6.8 缓存拒绝兜底：构造 400 响应体（含 `cache_control` 字样 / 不含该字样 / `anthropic` 预设）→ 前者改写且文案含 `prompt_cache` 与 `"off"` 与 provider id，后两者原样；断言发送次数为 1（无自动重试）
- [x] 6.7 前缀校验兜底：构造 400 响应体 → 重发体不含任何 `anthropic` 思考块、正文与调用完整；仍 400 则按通用错误上屏

## 7. 验收套件

- [x] 7.1 本地桩端点 `scripts/acceptance/stubs/anthropic-stub.mjs` + 场景（**覆盖范围如实**：场景 915 覆盖 design §4.2 的 ① 思考 + 并行工具往返、④ 前缀校验兜底、⑤ 的留存一半、⑦ 的前一半（桩对带顶层 `cache_control` 的请求回 400，断言面板错误点名 `prompt_cache`、请求只发一次）；③ 529 重试、⑥ steer 抢占、⑦ 的「改 off 后桩不再见字段」由 `src-tauri/tests/anthropic_stub.rs` 交叉验证与单测承担，不在场景内），断言对象与反向必红见 §10。**落地形态**：桩 `scripts/acceptance/stubs/anthropic-stub.mjs` + 自测 `anthropic-stub.test.mjs`（挂 `check-suite.sh`）+ 场景 915（写成并过 `run.mjs --check`）；**915 真机 native PASS**（lead 2026-12-09 11:43，DSH driver，dev flavour；`.local/acceptance/2026-12-09/915-harness-anthropic-wire-stub/status.txt` = PASS，15 断言、0 FAIL；日志 `.local/missions/batch-dec08/native-run-2.log`）。端到端交叉验证改由 `src-tauri/tests/anthropic_stub.rs` 的 `client_satisfies_the_node_acceptance_stub_rules`（真实 Rust 客户端 ↔ node 桩，`-- --ignored`）承担，读数见证据目录
- [x] 7.2 mock 预设场景：`anthropic.blocks` 经 `llm_response` → `llm_request` → 压缩 / 撤回 / 恢复的往返（design §4.3）。场景 914 同上：写成并过 `--check`；**914 真机 native PASS**（`.local/acceptance/2026-12-09/914-harness-anthropic-reasoning-roundtrip/status.txt` = PASS，9 断言、0 FAIL；日志 `.local/missions/batch-dec08/native-run-1.log`）
- [x] 7.3 设置面板场景（真机）：添加 `anthropic` 预设 provider；Wire 下拉对 kimi / deepseek 置灰 `anthropic_messages`。**落地形态**：以 Playwright 结构测试（`tests/visual/scenes/m734-settings-panel.spec.ts`，chromium）落地；真机 WKWebView 设置面板运行未做（本 change 无对应 native 场景），以 Playwright 结构证据为准。反向必红：把 wire 下拉源码改回两档后该用例红、恢复后绿（读数见证据目录）
- [x] 7.4 回扫既有验收场景里对 wire 形状、预设枚举、`wire_api` 取值的断言；发现泄漏随本 PR 改准，结论写进本条（先例：已归档 change 的 tasks 6.3）。**结论**：既有场景里没有对预设枚举 / wire 选项集 / `wire_api` 取值的断言（仅 264 提到 generic 预设落盘字面量，不受影响），mock 层零改动；`COVERAGE.md` 已重新生成
- [x] 7.5 新增 / 更新场景登记覆盖表（`scripts/acceptance/scenarios/COVERAGE.md` 口径）（`node scripts/acceptance/coverage.mjs` 重生成：338 个场景 / 304 个 item）

## 8. 真实端点冒烟探针（需要 Alex 的 Key，合成内容）

**状态（2026-12-09 更新）：P1–P9 已由 Alex 本人用自己的 Key 执行（agent 全程未接触 Key），读数已脱敏回填到下面各条与 design §3 / §4.5。重要限定：①Anthropic 侧（P1–P4、P8 的 `anthropic-bad-key`、P9 的 Opus / Haiku）**全部经 Alex 的 one-api 风格中转网关**，不是直连 api.anthropic.com（响应头 `x-oneapi-request-id`、错误体 `type:"new_api_error"`、usage 多 `credit_*` 字段）；②P2 / P4 / P6 的 turn1 模型都**没有产出思考块**，所以「思考块 + signature 原样回放」「`at` 位置模型」「前缀校验」在真实端点上**没有被走到**（U8 / U9 / U13 保持未验证，补跑见 8.11）。**

前置（已满足）：design §4.4 列出的环境变量就位。脚本放 `.local/probes/anthropic-wire-dec08/scripts/`，证据落 `.local/probes/anthropic-wire-dec08/P<n>/`（请求体 / 原始 SSE / 响应头；密钥脱敏）。每项探针先写「预期」再跑，结果与预期不符按 finding 归类处理。

- [x] 8.1 P1：官方端点最小流式请求（`claude-opus-5-5`，`anthropic-version: 2026-10-21`，`x-api-key`）。验 U1；录 SSE 与 usage 字段形态；带 `thinking:{adaptive, display:"summarized"}` + `output_config.effort`。**读数（经网关，2026-12-09）**：200；SSE `message_start` / `ping` / `content_block_*` / `message_delta` / `message_stop`；thinking 块带 signature（`signature_delta` 在 `content_block_stop` 前）；终态 usage `input_tokens 1949 / output_tokens 19`（`message_start` 里只是估算 25，见 design F26）；`stop_reason end_turn`；U1 已解决（经网关）。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/P1/`
- [x] 8.2 P2：官方端点工具往返：并行两个 `tool_use` + 思考块（期望出现穿插 / 进度更新块）；第二轮原样回带，断言 200；变体：空 `tool_result.content`、丢弃悬空调用后仅剩思考块的 assistant 消息。验 U12、U13、`at` 模型。**读数（经网关）**：turn1 两个并行 `tool_use`，**无思考块**；turn2 原样回带 200；空 `tool_result.content` 200；仅思考块的 assistant 消息 n/a。U12 部分解决；**U13 未验证**（没有思考块可回放）。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/P2/`
- [x] 8.3 P3：官方端点缓存：同一 ≥ 512 tokens 的合成前缀连发两次，各一组带 / 不带顶层 `cache_control`；预期带字段者第二次 `cache_read_input_tokens > 0`、不带者为 0。证实 Alex 裁决第 1 条的字段形态。**读数（经网关，Opus 5.5）**：不带 `cache_control` 两次 `cache_creation 0 / cache_read 0`（`input_tokens 5750`）；带顶层 `cache_control:{"type":"ephemeral"}`：首次 `cache_creation 5732`（`input_tokens 18`，带 `cache_creation:{ephemeral_5m_input_tokens:5732}`），第二次 `cache_read 5732`——Alex 裁决第 1 条的字段形态得到验证。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/P3/`
- [x] 8.4 P4：官方端点前缀校验：两轮工具往返后改动 `tools`（改一个描述词）再发第三轮；记录 400 / 200、文案、`usage`。验 U9，结果**只作证据留档**（Alex 2026-12-08「采纳你的推荐。」：v1 不冻结工具列表）；若显示静默放行明显伤推理质量，上报 Alex 另议。**读数（经网关）**：turn1 单个 `tool_use`、**无思考块**；tools 不变 200；改一个 tool 描述词后仍 **200、无报错**。**仅作证据**：历史里没有思考块，前缀校验没有对象，所以这条**不回答 U9**，也不能据此说 Opus 5.5 对改 tools 不敏感；v1 不冻结工具列表的裁决不变。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/P4/`
- [x] 8.5 P5：MiniMax 最小流式请求，分别用 `x-api-key` / `Authorization: Bearer` 两种头、带 / 不带 `anthropic-version`；`thinking:{type:"adaptive"}` + `output_config.effort`；录原始 SSE 的 usage 帧。验 U2、U7。**读数（MiniMax-M4，`https://api.minimaxi.com/anthropic`）**：`x-api-key` / `Authorization: Bearer` × 带 / 不带 `anthropic-version` 四种组合全部 200（U2 已解决，版本头可省）；usage 形态见 design F28（`message_start` 含 `cache_creation_input_tokens:0` + `cache_read_input_tokens`，`message_delta` 无 `cache_creation` 键，U7 已解决）；四次里仅一次出现 thinking 块（带 signature）。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/P5/`
- [x] 8.6 P6：MiniMax 工具 + 思考往返（多轮回带 `signature`）。验 U8；录是否出现多个思考块。**读数（M4）**：turn1 两个并行 `tool_use`、**无思考块**；turn2 / turn3 回带 200。并行工具往返可用；**U8（带 signature 的多轮回放）未验证**。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/P6/`
- [x] 8.7 P7：MiniMax 缓存（**仅作证据，不再决定缺省值**——缺省已由 Alex 2026-12-08「默认开。」裁定为 `auto`）：合成前缀 ≥ 2K tokens；A 组两次相同请求不带字段、B 组两次相同请求带顶层 `cache_control`；记录四次的 `cache_read_input_tokens` / `cache_creation_input_tokens` 与该字段被接受 / 忽略 / 拒绝。验 U4、U5。**若 B 组被拒（4xx），停下上报 Alex**：缺省开会让 MiniMax 全部请求失败，与裁决冲突，不得自行把缺省改回 `off`。**读数（M4）**：顶层 `cache_control` **被接受（200）**，停手规则**未触发**；被动缓存已生效——不带字段的 A1 `cache_read 180`、A2 `2624`，带字段的 B1 / B2 同为 `2624`（字段无额外效果但无害，generic 缺省开不冲突）；MiniMax **从不报告 `cache_creation_input_tokens`**（恒 0）。U4 / U5 已解决。**首次运行退出码 4 是脚本误报**：当时两组都 401（脚本缺省 base 是 `api.minimax.cn/anthropic`，与账号站点不符，推断为 401 的原因），前提不成立却被判成「被拒」；lead 已修 `P7.mjs`（前提检查：不带字段的 A1 失败即退出 1 并说明、不判停手），用正确 base 重跑得到上述读数。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/P7/`
- [x] 8.8 P8：MiniMax 补充：`max_tokens` 32000 是否被接受（U6）；base64 图片；故意错 Key / 错请求体的错误形状（两家各一次，验 `error.type` 与 `request-id`）；`stop_reason: max_tokens` 的形态。**读数**：M4 `max_tokens 32000` 200（U6 已解决）；base64 图片 200；`max_tokens 16` ⇒ `stop_reason: max_tokens`，被截断的 thinking 块无 signature；MiniMax 错误体：401 `{"type":"error","error":{"type":"authentication_error",…},"request_id":"…"}`（头 `trace-id`）、400 `invalid_request_error` 含码 `(2013)`；**网关**错误体非 Anthropic 形状 `{"error":{"code":"","message":"Invalid token (request id: …)","type":"new_api_error"}}`（头 `x-oneapi-request-id`，design F27；Lumir 映射核对见 design §4.5：message 可读不破，仅结构化 `request_id` 为空，已上报）。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/P8/`
- [x] 8.9 P9：命名调用耗时：同一标题类请求（单条 user、无工具）在 `claude-opus-5-5` 与 `claude-haiku-5-5` 上各测若干次，记录首字节与总耗时对比 20 秒超时。验 U11。**读数（3 次，带 adaptive thinking + effort）**：Opus 5.5（经网关）总耗时 1.66–2.43 s（首字节 1.50–2.23 s）；Haiku 5.5（经网关）1.31–1.48 s（1.10–1.28 s）；M4 0.70–0.98 s（0.49–0.83 s）；全部远低于命名调用 20 秒超时，U11 已解决，命名目标选便宜型号的提示保留但不是必需。证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/P9/`
- [x] 8.10 探针汇总 `.local/probes/anthropic-wire-dec08/SUMMARY.md`（逐项：预期 / 实测 / 是否改动 design），并回填 §1 事实表的「未验证」状态；若 P2 / P4 否定 design D6 / D10 的假设，停下按「影响面升级」上报，不自行扩 scope。汇总 `/Users/boxcounter/Code/Boxcounter/lumir/.local/probes/anthropic-wire-dec08/SUMMARY.md` 已写；§1 事实表（F1 / F19 / F20 / F21 / F22 / F23 + 新增 F25–F28）与 §3 清单已回填。**没有结果否定 D6 / D10 的假设**，但 P2 / P4 / P6 没有走到思考块回放（U8 / U9 / U13），不构成肯定证据，故不触发「影响面升级」，也不能当作已验证
- [x] 8.11 「带思考块回放」探针 P10（`.local/probes/anthropic-wire-dec08/scripts/P10.mjs`，Alex 2026-12-09 本人运行、agent 未接触 Key；证据 `.local/probes/anthropic-wire-dec08/P10/`，首跑被拒的一轮留档在 `P10-run1-refusal/`）。首跑的提示要求「先逐步推理再调工具」，Opus 5.5 三次均以 `stop_reason: refusal`、`stop_details.category: reasoning_extraction` 拒绝（HTTP 200，拒绝落在终态 `message_delta`——与 design 的 refusal 映射同形）；改为「先计算再决定调用哪个工具」的提示后两端都产出 thinking（带 signature）+ `tool_use`。**硬判据成立**：①原样回带（含 `at` 位置）Opus 5.5（经网关）与 M4 均 200、`stop_reason: tool_use`（U8 / U13 在两端成立）。②签名改一字符、③改 `tools`、④去掉思考块：两端**都**返回 200——M4 不校验签名；Opus 侧经 Alex 的 one-api 风格网关，这三种变体耗时 8–10 s（原样回带 1.7 s）且重新产出思考，推测网关或上游在校验失败时静默丢弃思考后重算，未验证。因此 U9（前缀校验）与「签名被篡改时端点报错」**只在网关与 M4 上确认「不报错」**，直连 api.anthropic.com 的行为仍未验证；design D10 的「收到前缀校验 400 即丢思考重发一次」兜底保留不变。

## 9. 文档

- [x] 9.1 `docs/specs/config-reference.md`：`[harness]` 表补 `anthropic` 预设、第三档 wire、`prompt_cache`、`max_tokens`，说明 `base_url` 不含 `/v1`、两键只在 `config.json` 手写
- [x] 9.2 `docs/process/harness/dsh.md` 不改（本 change 与 harness 编排无关）；`docs/backlog.md` 归档跟踪队列在任务全勾时按 openspec-workflow 落条目
- [x] 9.3 命名调用选便宜快速型号的提示写进 `docs/specs/config-reference.md`（§1.7，中文文档）；**不进设置面板 zh / en 文案**（评审 r1 P3-3：该提示只对 `anthropic_messages` 方言有意义，进面板要条件显隐，属 UI 改动，v1 不做）；同一文档另补「4.5 系旧型号不要声明 `effort: true`」

## 10. 验证

- [x] 10.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。**读数**：`validate --all --strict` exit 0，`Totals: 33 passed, 0 failed (33 items)`（gate quick 内的 `GATE PASS openspec-validate`）
- [x] 10.2 `scripts/docs-check.sh` 通过（含 MODIFIED 对账门禁）。**读数**：`bash scripts/docs-check.sh` exit 0（gate quick 内的 `GATE PASS docs-check`）
- [x] 10.3 `cargo test`、`pnpm test` 全绿；`scripts/gate.sh quick` 全绿，照抄 `GATE RESULT` 原文行并附退出码；动过视觉相关代码者另跑 `scripts/gate.sh visual`。**读数**：`GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0（`scripts/gate.sh quick`）；`gate.sh visual`：`GATE RESULT: 14/15 PASS（SKIP 0）`，exit 1——唯一 FAIL 是 `visual-regression` 里 2 条与本 change 无关的既有 flake（5.4 与证据目录 `reverse-red-playwright-and-flakes.txt` 有归因）。`cargo test` 全绿（lib 1379 条含 29 条 anthropic 新测 + `anthropic_stub` 8 + `anthropic_turn` 2）、`node tests/unit/run.mjs` 2454 条全绿
- [x] 10.4 新增 / 修改的断言逐条做**反向必红**实测：桩端点的校验规则（把 tool_result 挪到 text 之后、改一字节 signature、末条改为 assistant）必须判红；翻译黄金测试（改 `at`、删 tool_result）必须判红；剥键过滤（让它漏剥）必须判红。红 / 绿两次读数记进证据。**读数**：Rust 断言 11 个变异体各自判红、恢复后绿（`reverse-red-rust.txt`）；设置面板结构测试把 wire 下拉改回两档判红、恢复判绿；桩的每条「违规 ⇒ 400」本身即反向必红（`anthropic-stub.test.mjs`）；场景 914 / 915 的断言未做真机反向实测（未跑 native），不得写成「已验」
- [x] 10.5 信息卫生：提交前对改动面做 text 级 grep 清扫，fixture 与文档只含合成内容，不含真实 vault 内容或真实密钥。**读数**：对本 change 全部改动文件做 `sk-` / `AKIA` / `/Users/boxcounter` 的 text 级 grep，零命中；fixture 与桩全为合成内容，探针脚本与证据在 `.local/`（git 外）且脱敏
- [x] 10.7 评审 r1 返修（tip `be8fba3c`）：P2-1 `Session::replace_input` 清零思考下限（测试 `compaction_resets_thinking_floor_so_new_history_keeps_its_thinking_blocks`，反向必红读数 `reverse-red-r1-p2-1.txt`）；P3-1 桩缺省端口 4631（`--port` / `LUMIR_ANTHROPIC_STUB_PORT`）+ 场景 915 补 ④、7.1 改准；P3-2 桩校验思考块顺序（`reverse-red-r1-p3-2-stub-order.txt`）；P3-3 config-reference 补 4.5 系不声明 `effort`、9.3 改准；P3-4 `harness_cache_control_rejected` 入 ERROR_COPY（D1144，`reverse-red-r1-p3-4-error-copy.txt`）；P3-5 记入 design §7；P3-6 `run-all.mjs` 遇退出码 4 停止并以 4 退出（`reverse-red-r1-p3-6-run-all.txt`）
- [x] 10.8 评审 r2 返修：P2-2 缓存拒绝文案恢复为含具体 provider id 与端点原文——`TurnError.params` + `events::error_for_turn`（仅该 code 附 `params`，其余事件形态不变）+ 前端 `errorParamsOf` → `errorText` + D1144 改为带 `{provider}` / `{detail}` 的模板（zh / en）；`detail` 限长 300 字符并抹掉 Key；error-text 门禁新增 `EVENT_PARAM_CODES` 白名单与专项判据；场景 915 断言恢复为具体键 `harness.providers.stub.prompt_cache` 并加端点原文断言。spec 场景措辞未改。读数见证据目录 `reverse-red-r2-p2-2.txt`
- [x] 10.6 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived）；真实端点探针证据与桩端点场景证据分列，不互相替代；失败项按四类归因，不混算。见 proposal 节点 2 记录
