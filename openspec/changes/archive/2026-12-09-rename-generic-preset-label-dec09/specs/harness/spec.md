# harness 增量规格

> 起草注记（非规格正文）：本 change 把 `generic` 预设的用户可见标签从「OpenAI 兼容」/「OpenAI-compatible」
> 改名「兼容端点（OpenAI / Anthropic）」/「Compatible endpoint (OpenAI / Anthropic)」（Alex 2026-12-09「改。」），
> 并在这条 requirement 里修正两处随之过时的表述：①api_key 为空不发送头的理由把 `generic` 覆盖面写成
> 「本地 OpenAI 兼容端点」，改为兼容端点（OpenAI / Anthropic）；②`base_url` 空串回落的预设枚举漏了 `anthropic`
> （它同样自带官方地址）。整块复制现行 living spec 的「provider 条目与预设」再改（openspec-workflow
> 「MODIFIED 是整块替换」条）。预设 id `generic` 与配置语义逐字不变，见 [proposal.md](../../proposal.md)。

## MODIFIED Requirements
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
Authorization 头」，MUST NOT 因此把条目判为未配置（本地兼容端点（OpenAI / Anthropic）通常不需要 Key）。

`anthropic` 预设的 `prompt_cache` SHALL 恒为 `auto`（请求恒带顶层自动缓存字段），写成 `off` SHALL 回落 `auto` 并给人话 warning；`generic` 预设选用 `anthropic_messages` 时 `prompt_cache` 是可选键，缺省 `auto`（Alex 2026-12-08「默认开。」），详见「Anthropic Messages 方言」条。

`mock` 是保留 id：`preset = "mock"` SHALL 只允许 id 恰好为 `mock`；其它 id 声明 mock 预设时
条目 SHALL 被忽略并给一条人话 warning。设置面板 MUST NOT 呈现或允许新增 / 删除 `mock`。

条目里的 `base_url` 为空串 SHALL 视同缺省 + warning：kimi / deepseek / anthropic 落到官方地址，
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
