# Proposal: harness 新增 Anthropic Messages wire（`anthropic_messages`）与 `anthropic` 预设

- Change ID: `add-harness-anthropic-messages-dec08`
- 日期: 2026-12-08
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## Why

Alex 的目标（编排方转述）：让 harness 能接 Anthropic 兼容端点——既包括 Claude 模型（如 `claude-opus-5-5`），也包括以 Anthropic 兼容 API 为主推接口的厂商（如 MiniMax M4）。

现状：provider 预设是闭集合 `kimi` / `deepseek` / `generic` / `mock`，wire 方言只有 `responses` 与 `chat_completions` 两档（`src-tauri/src/config.rs` 的 `ProviderPreset` / `WireApi`）。两档都是 OpenAI 系形态，没有任何一档能对 Anthropic Messages API 说话，所以 Claude 模型完全接不进来。

事实依据（本轮抓取并存档于 `.local/reviews/propose-anthropic-wire-dec08/sources/`，逐条出处见 design.md §1）：
- Anthropic 的模型总览把 `claude-opus-5-5` 列为当前主力型号，上下文窗口 1M tokens、最大输出 128K tokens（[Models overview](https://platform.claude.com/docs/en/models/overview)）。
- MiniMax 的文本生成指南把「Anthropic 兼容」标为「推荐」接口，并说明它「支持 thinking 块、interleaved thinking 等高级特性，是默认推荐路径」；MiniMax 文档给出的 M4 Anthropic 兼容 base_url 是 `https://api.minimax.cn/anthropic`（[MiniMax 文本生成指南](https://platform.minimax.cn/docs/guides/text-generation.md)）；**2026-12-09 真实探针实测**：Alex 的中国站账号可用的是 `https://api.minimaxi.com/anthropic`（200），同一把 Key 打 `https://api.minimax.cn/anthropic` 返回 401，`api.minimax.com` 不解析（后两条是 Alex 的回报，未落证据文件）；国际站域名（如 `api.minimax.io`）本轮未验证。结论：MiniMax 的 base 因账号所在站点而异，必须由用户按自己账号填，不能内置。
- Anthropic Messages 与既有两档在四处结构性不同：①鉴权用 `x-api-key` + `anthropic-version` 头，不是 `Authorization: Bearer`；②assistant 回合是**有序的内容块列表**（thinking / text / tool_use），不是 Responses 的平铺 item，也不是 chat 的 `reasoning_content` 字符串；③思考块带不可解析的 `signature`，回放时必须原样带回；④缓存要靠请求字段显式开启。这四点决定了它不能靠给 `chat_completions` 加方言字段糊过去，必须是第三档 wire。

先例：已归档的 `add-harness-chat-completions-dialect` 走的是同一条路——会话内部仍存 Responses 形态 item，翻译只发生在发送边界的单一构造点，恢复路径零改动。本 change 沿用该架构，并吸取它的一条教训：归档时 MODIFIED 块漏抄既有正文会静默丢段（`docs/process/openspec-workflow.md`「MODIFIED 是整块替换」一节），本 change 的 MODIFIED 块均由脚本从 living spec 逐字复制再做定点替换，并以 `scripts/docs-check.sh` 的对账门禁兜底。

## 已裁决事项

以下均为 Alex 2026-12-08 的裁决（经编排方转述），本 change 按已裁决处理，不再列为待裁点。

**一、Prompt 缓存方案（原话「采纳你的建议。请你安排。」）**：

1. `anthropic` 预设（官方端点）：请求**恒带**顶层自动缓存字段 `cache_control: {"type":"ephemeral"}`。
2. 自定义 Base URL 的 Anthropic 兼容端点（`generic` + `anthropic_messages`，如 MiniMax）：缓存字段由 **provider 级配置开关 `prompt_cache`** 控制。该开关的缺省值见下面「二」。
3. 显式的内容块级缓存断点（`cache_control` 挂在具体块上）**不在 v1 范围**。
4. 缓存读 / 写 tokens 仍要上屏统计：`cache_read_input_tokens` 进既有 cache% 读数，`cache_creation_input_tokens` 进既有 `cache_write_tokens` 留存字段（见 design D8）。

**二、`generic` 端点的 `prompt_cache` 缺省值：开（`auto`）（原话「默认开。」）**。这条取代编排方此前「缺省值由探针结果决定」的口径，也取代我在草稿里加的「只有探针证明接受且有收益才缺省开」的收紧——缺省就是开。MiniMax 探针 P7（两次完全相同的请求，比较 `cache_read_input_tokens`）保留为**证据任务**（tasks 8.7），只记录事实，不再决定缺省值。

配套兜底（与「不做自动重试」一致）：端点拒绝请求且错误指向 `cache_control` 时，面向用户的错误文案**必须点名配置键并给出关闭方法**——`harness.providers.<id>.prompt_cache = "off"`；不自动重试、不自动关闭（design D7，spec 有对应 Scenario）。

**三、v1 不冻结会话内的工具列表（原话「采纳你的推荐。」）**：沿用 design D10 的丢弃重发兜底；探针 P4 保留，作为 Opus 5.5 真实表现的证据留档。

**四、`prompt_cache` 与 `max_tokens` 只在 `config.json` 里手写，且都是可选键、都有缺省值**：缺省分别是 `auto` 与 32000。**从不打开 `config.json` 的用户，在设置面板里添加 provider 就能得到可用的缺省行为**——`anthropic` 预设缓存恒开，`generic` 端点缓存缺省开，`max_tokens` 缺省 32000；只有碰到端点拒绝缓存字段或拒绝 32000 这类个别情形，才需要手写这两个键，错误文案会直接告诉用户写什么。

## What Changes

每条对应 `specs/` 增量里的一个 requirement。

1. **新增 wire 档位 `anthropic_messages`**（`harness` 增量，ADDED「Anthropic Messages 方言」）：`POST {base_url}/v1/messages`，流式 SSE，tool_use / tool_result 配对（含并行调用）、图片、自适应思考（adaptive thinking）与 `output_config.effort`、思考块 `signature` 与 `redacted_thinking` 的跨轮原样回放、`stop_reason` 与错误 / 过载 / 限流映射、usage 映射、steer 抢占兼容、压缩与命名调用兼容。
2. **新增预设 `anthropic`**（`harness` 增量，MODIFIED「provider 条目与预设」「配置节 [harness]」；`settings` 增量，MODIFIED「provider 的增删改与稳定 id」）：官方 Base URL `https://api.anthropic.com`、要求 API Key、唯一支持 `anthropic_messages`、缓存字段恒发。预设顺序变为 `kimi` → `deepseek` → `anthropic` → `generic`。
3. **`generic` 预设可选 `anthropic_messages`**（同上 MODIFIED）：自定义 Base URL，缺省 wire 仍是 `chat_completions`，不变。
4. **两个 provider 级可选配置键**（同上 MODIFIED）：`prompt_cache`（`auto` / `off`，缺省 `auto`；已裁决，见「已裁决事项」二）与 `max_tokens`（Anthropic Messages 要求每个请求必带 `max_tokens`，没有跨厂商通用的合理值，缺省 32000）。**两键都是可选的、都有缺省值**：不写它们，行为就是缺省，用户从设置面板添加 provider 即可使用，不需要碰 `config.json`。需要改时才在 `config.json` 手写；设置面板不新增控件（保存时按既有「未知子键原样保留」口径保留它们）。
5. **思考回放项的 additive 扩展**（design D6）：canonical reasoning 项增加一个不透明的 `anthropic` 载荷字段，承载有序的 thinking / redacted_thinking 块；`normalize_reasoning_item` 白名单随之放行该键；Responses 与 chat 两个方言在发送边界剥掉该键。这是对内部 item 模型的**加法**，不是重构，判断过程见下「影响面升级判断」。
6. **留存**：`session_open.wire_api` 可取 `anthropic_messages`；`llm_response` 增记 `stop_reason`；新增 `wire_diagnostic` code（`foreign_reasoning_dropped` / `thinking_prefix_mismatch_dropped` / `dangling_tool_use`）。`llm_request` / `llm_response` 的既有字段形态不变。

## 影响面升级判断（AGENTS.md「影响面升级线」）

**结论：不触发「推倒重来」线，但命中两处既有设定的隐含假设，须 Alex 知悉。** 规划期举证如下。

**A. 内部 Responses 式 item 模型能否承载 Anthropic 回合——能，用加法。**

- thinking 块带 `signature`，且同一响应里可有多个 thinking / redacted_thinking 块，位置可穿插在 text 与 tool_use 之间（[Thinking](https://platform.claude.com/docs/en/build-with-claude/thinking) 的「Progress updates between tool calls」一节：每个 tool_use 之前最多一个进度更新块，各自带独立 `signature`）。canonical 的 `TurnOutput.reasoning` 是单个 `Option<Value>`，`normalize_reasoning_item` 又是白名单（只留 `summary` / `content` / `encrypted_content`），直接放进去 `signature` 会被静默剥掉。
- 处置：reasoning 项增加不透明字段 `anthropic: {blocks: [...]}`，每块带 `at`（它之前的非思考块个数）以便翻译层把思考块插回原位；白名单放行该键。`TurnOutput` 结构、`turn.rs` 的入队顺序（reasoning → 正文 → 调用）、JSONL 的 `llm_response.reasoning` 记录路径都不用改。「tool_result 内容形状无法往返」不成立：canonical 的 `function_call_output.output` 是字符串，Anthropic `tool_result.content` 接受字符串（[Handle tool calls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls)），无损。
- 代价：Responses 与 chat 两个方言的发送边界多一道「剥 `anthropic` 键」；Anthropic 方言翻译时丢弃非 Anthropic 来源的 reasoning 项（它们没有 `signature`，原样发过去会 400）。这意味着**会话中途换 provider 时，旧思考不跨 provider 带走**——与既有硬性条款「不跨 provider 重写回放项」一致（留存项不被改写，丢弃只发生在发送体里）。

**B. 隐含假设一：Anthropic 的思考块带「前缀指纹」，要求 `system` 与 `tools` 在一个会话里不变。**

依据（[Prefix checks on thinking blocks](https://platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks)）：支持保留思考的模型（含 Claude Opus 5.5）会校验每个思考块的前缀——`system`、`tools` 或更早的消息在思考块产出之后变了，校验失败；失败的结果是 400（`...The block is bound to a different conversation`）或「可能 400、可能不报错而把失效块照常喂给模型」，取决于型号，Opus 5.5 属后者（表中「Possible 400 error」）。文档把「`system` 与 `tools` 每个会话只构造一次」列为三条必须习惯之一。

Lumir 现状：`system` 在会话建立时装配、之后固定（`Session::system()`），满足；但 `tools` 每轮由 `RunContext::tool_definitions()` 现算，输入包括实时配置（`subagents.enabled`、`web_access`）与子代理定义目录（`src-tauri/src/harness/run.rs:571-585`），会话中途改设置或增删子代理定义，工具列表就变了。恢复旧会话时若工具描述随版本升级变过，同样会触发。

v1 处置（design D10）：不改工具注册表语义；遇到 400 `bound to a different conversation` 时，客户端丢弃该会话已有的全部 Anthropic 思考块重发一次，并在会话上记一个「思考下限」让后续请求同样不再带旧思考块；落 `wire_diagnostic`。代价是丢失旧推理上下文并使缓存前缀变化一次。**Alex 已裁决「采纳你的推荐。」（2026-12-08）：v1 不冻结工具列表**——冻结会改变「设置改动即刻对当前会话生效」这一既有行为，属于影响既有设定，故不采用；探针 P4 保留，把 Opus 5.5 的真实表现留档，若 P4 显示失效块静默喂给模型且明显伤推理质量，再另立 change 重议。

**C. 隐含假设二：Opus 5.5 一类模型的思考不可关闭。** [Thinking](https://platform.claude.com/docs/en/build-with-claude/thinking) 的配置表显示 Opus 5.5 对 `thinking: {type:"disabled"}` 与手动 `enabled` 都返回 400，且不写 `thinking` 字段时默认就是自适应思考；MiniMax M4 同样强制开启（[MiniMax Anthropic SDK](https://platform.minimax.cn/docs/api-reference/text-anthropic-api.md) 兼容性说明）。Lumir 现有「思考程度」chip 只有 Low / High / Max 三档，不含「关」，与之相容；但命名调用（`session_naming`、图片命名，各有 20 秒超时）若配在 Opus 5.5 上，每次调用都会带思考，耗时未验证。处置：文档提示命名目标应配便宜快速型号，并在探针 P9 里实测耗时。

## Non-goals

- 不做服务端工具（server tools）、Message Batches、Files API、citations、MCP connector、token counting API、PDF / 文档块、视频块、URL 形态的图片源（图片一律 base64）。
- 不做显式内容块级 `cache_control` 断点与 1 小时 TTL（Alex 2026-12-08 裁决：不在 v1）。
- 不做手动扩展思考（`thinking.type="enabled"` + `budget_tokens`）：Opus 5.5 及 4.7 以上型号对它返回 400，只对 Opus 4.5 / Sonnet 4.5 / Haiku 4.5 这类旧型号有效（[Extended thinking](https://platform.claude.com/docs/en/build-with-claude/extended-thinking)「Migrating to adaptive thinking」一节）。旧型号在 v1 可以用，但配置里不要声明 `effort: true`（不声明则不发 `thinking` 字段，这些型号默认不思考）。
- 不用 `thinking-binding-controls-2026-08-01` beta（`prefix_mismatch_behavior`）；v1 用客户端侧的丢弃重发兜底，原因与取舍见 design D10。
- 不引入外部 LLM SDK，沿用既有 D2 论证与 revisit 条件。
- 不动其它两个方言的行为（仅发送边界新增「剥 `anthropic` 键」，无该键的既有项逐字节不变）；不动压缩语义、权限模型、UI 视觉。
- 设置面板不新增 `prompt_cache` / `max_tokens` 控件；不做自动重试 / `retry-after` 退避（沿用既有「失败轮次显式重试」）；端点拒绝缓存字段时不自动关闭缓存，只在错误文案里告诉用户怎么关。
- 不对 MiniMax 之外的第三方 Anthropic 兼容端点做兼容承诺：除 MiniMax 外，没有指名的消费者，其余端点行为一律未验证。

## 待裁决点（给 Alex）

无。节点 1 的全部裁决点已关闭（见上「已裁决事项」）：旧型号（Opus 4.5 / Haiku 4.5 等仅支持手动扩展思考的型号）v1 无思考使用，Alex 2026-12-08 原话「可以。」。

## 节点 1 记录

提案于 2026-12-08 随 merge `d588b4ba` 并入 master，批准依据即上「已裁决事项」逐条原话：缓存方案「采纳你的建议。请你安排。」、`generic` 缓存缺省「默认开。」、不冻结工具列表「采纳你的推荐。」、旧型号无思考「可以。」。实现期没有静默扩 scope；设计细节上有一处与 design D10 / tasks 4.3 的字面不同（思考下限由 `LlmClient::set_thinking_floor` 传给 client，而不是放进 `Request` 结构，避免改 20 余处 `Request` 构造点），语义不变，已记在 tasks 4.3。

## Impact

- 影响的 specs：`harness`（ADDED 1 条、MODIFIED 2 条）、`settings`（MODIFIED 1 条）。
- 影响的代码/系统：`src-tauri/src/config.rs`（`WireApi` / `ProviderPreset` / 两个新键与校验，ts-rs 重导出 `src/bindings/**`）、`src-tauri/src/harness/llm.rs`（新客户端、预设表、发送边界剥键）、`src-tauri/src/harness/thinking.rs` 与 `session.rs`（`normalize_reasoning_item` 白名单、思考下限）、`src-tauri/src/harness/turn.rs`（`llm_response.stop_reason`、诊断落盘、思考下限回写）、`src/settings-panel.ts` 与 `src/copy-data.ts`（预设与 wire 选项、zh / en 文案）、`docs/specs/config-reference.md`、验收套件（本地桩端点场景）。
- 关联约束：ADR 0007 Decision 3（运行时抽象边界，沿用不修改）；ADR 0002 §5 配置即数据（新键走既有校验模板）；REVIEW.md「同一语义两处真源」（翻译单一构造点、预设表单一写值处）与「假绿」条（反向必红，见 tasks §10）。
- 配置迁移：无。既有配置不含新键，行为逐字节不变；用户在设置面板新增 provider 即可使用。
- 回退路径：删除对应 provider 条目即可；既有两个方言一行不动（发送边界剥键对无 `anthropic` 键的项是恒等）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；
五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 实现提交 `d129d15f`（主体）…`48e64301`（分支 impl-anthropic-messages-dec08），合并 `625688ca`（集成第二轮）；tasks §8 真实端点探针 P1–P10 已由 Alex 本人执行并回填 |
| released | 否 | 本批不打包 |
| machine PASS | 是（quick）/ 部分（visual） | `scripts/gate.sh quick`：`GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0；`scripts/gate.sh visual`：`GATE RESULT: 14/15 PASS（SKIP 0）`，exit 1——唯一 FAIL `visual-regression` 内 2 条与本 change 无关的既有 flake（基线提交的 git archive 副本上同一组合命令同样失败）；证据 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/add-harness-anthropic-messages-dec08/`（`gate/`、`reverse-red-*.txt`、`crosscheck-*`） |
| native PASS | 是（部分） | 914 / 915 真机 PASS（lead 2026-12-09 11:39 / 11:43，DSH driver，dev flavour；`.local/acceptance/2026-12-09/{914-harness-anthropic-reasoning-roundtrip,915-harness-anthropic-wire-stub}/status.txt` = PASS，9 / 15 断言、0 FAIL）；设置面板场景（7.3）真机 WKWebView 版未跑（无对应 native 场景，以 Playwright 结构测试 m734 为准）。真实端点探针 P1–P10 由 Alex 本人执行并回填 tasks §8（P10 硬判据两端 200、U8/U13 成立；U9 前缀校验与直连 api.anthropic.com 行为仍未验证） |
| archived | 是 | 归档提交 `c49c911f`；`--archived` PASS（3 条 MODIFIED / 77 段 / 人工恢复 0 / 声明认领 0）；归档后 `validate --all --strict` `Totals: 34 passed, 0 failed (34 items)` |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。

**归档前（五要件）** — 2026-12-09：

1. **方案已批准**：节点 1 Alex 2026-12-08 四项裁决（缓存「采纳你的建议」、generic 缓存「默认开。」、不冻结工具列表「采纳你的推荐。」、旧型号无思考「可以。」）；实现期未静默扩 scope（一处实现偏离见 tasks 4.3）。
2. **独立 reviewer**：r1/r2 changes-requested → r3 clean / merge 绑 tip `be2196c4`（`.local/reviews/add-harness-anthropic-messages-dec08/review-r{1,2,3}.md`）；合并 `625688ca`。
3. **tasks**：全部勾选（§8 P1–P10 已回填；7.1/7.2 的 914/915 真机 PASS 本批改准）。
4. **门禁与真机证据**：machine PASS 见上表；native 914 / 915 真机 PASS（指针见上表 native PASS 行）；设置面板 7.3 以 Playwright 结构测试 m734 为准（WKWebView 未跑）。
5. **规格对账**：harness 1 ADDED + 2 MODIFIED、settings 1 MODIFIED；`validate --all --strict` PASS；`openspec-archive-check` 门禁模式 PASS；归档队列条目唯一。

**归档后** — 2026-12-09：

- 归档提交：`c49c911f`。
- 包装器输出：`node scripts/openspec-archive.mjs add-harness-anthropic-messages-dec08` → `Task status: ✓ Complete`（Proposal 有非阻塞 warning：Why 段超 1000 字符）；`harness: update`（`+ 1 added` / `~ 2 modified`）、`settings: update`（`~ 1 modified`），`Totals: + 1, ~ 3, - 0, → 0`；`Change 'add-harness-anthropic-messages-dec08' archived as '2026-12-09-add-harness-anthropic-messages-dec08'`。
- 修链读数：`归档后修链 0 处（扫过 5 篇 Markdown / 2 条相对链接）`；`openspec-links: PASS（校验 743 条相对链接，全部可达）`。
- `--archived`：`node scripts/openspec-archive-check.mjs --archived add-harness-anthropic-messages-dec08` → `PASS（3 条 MODIFIED，对比 77 段；人工恢复 0 段，声明认领 0 段）`。
- 归档后 `validate --all --strict` → `Totals: 34 passed, 0 failed (34 items)`。
