# Design: add-harness-web-tavily-dec08

## 1. 目标与边界

在**不改工具名、不改统一结果信封、不改权限 / 批准语义**的前提下，让 `web_search` / `web_fetch` 多一个 Tavily 后端。
DeepSeek 路径逐字保持，Tavily 是并列适配器而非代理层；不引入第二套工具合同。裁决与取舍见 [proposal.md](proposal.md)。

## 2. 配置形状

~~~json
{
  "harness": {
    "web_access": {
      "enabled": true,
      "approval": "allow_all",
      "backend": "tavily",
      "tavily": { "api_key": "tvly-…" }
    }
  }
}
~~~

- `backend`：闭集合 `deepseek` | `tavily`；键缺席 = `deepseek`（现行为），不告警。非法值走既有 `web_access_config_invalid` 局部
  fail-closed 路径（安全读数 `enabled=false, approval=ask`），不清空 `providers` / `permissions` / origin deny / 另一后端 Key。
- `tavily.api_key`：字符串，空串 = 未配置。沿用既有 provider `api_key` 的明文存储约定（`src-tauri/src/config.rs` 模块头「API Key 明文」
  与 Alex 裁决点 2）；设置面只回 `set|unset + hint`，不回完整值。
- **为什么不放 `providers`**：`providers` 条目的语义是「LLM 连接」（models / base_url / wire_api / configured），Tavily 不参与任何
  LLM 调用；放进去会让「模型接入」出现一个没有 models 的条目并牵动 `configured` 派生与命名目标候选。独立小节只对 Web 生效，
  语义边界清楚（裁决点 1）。

## 3. 解析与身份

| `backend` | 解析输入 | 成功身份 | 未配置 / 缺 Key |
|---|---|---|---|
| `deepseek`（缺省） | 既有 `HarnessConfig` 的 DeepSeek 条目（active 优先、否则唯一候选、官方 base URL） | `provider="deepseek"`、`provider_id=<配置键>` | `web_provider_unconfigured`，零请求 |
| `tavily` | `web_access.tavily.api_key` 非空 | `provider="tavily"`、`provider_id="tavily"` | `web_provider_unconfigured`，零请求；**不回落 DeepSeek** |

Tavily 没有用户自定义 provider id，`provider_id` 取固定常量 `"tavily"`；它是后端标识，不是配置映射键（spec 已写明）。
`WebProviderStatus` 的 `Ambiguous` / `CustomBaseUrl` 只属于 DeepSeek；Tavily 只有 `Ready` / `MissingKey` / `NotEvaluated`（设置面文案据此两态化）。

## 4. 请求映射

### 4.1 Search

~~~json
{
  "query": "<web_search.query>",
  "max_results": "<web_search.count, 1–10>",
  "include_raw_content": "markdown",
  "search_depth": "basic",
  "include_answer": false,
  "include_images": false,
  "include_published_date": true
}
~~~

- `count` 的本地 1–10 合同不变；`max_results` 不放大上限（工具 schema 与校验都不变）；`need_content=false` 时 `include_raw_content` 为 `false`。
- `include_raw_content:"markdown"` 对应 `WebContentFormat::Markdown`。
- `search_depth` 固定 `basic`（1 credit / 次；`advanced` 2 credits，[Credits & Pricing](https://docs.tavily.com/documentation/api-credits)）。
- `include_published_date` 当前文档标注 beta（[openapi.json](https://docs.tavily.com/documentation/api-reference/openapi.json) 的字段说明）；
  本 change 用它保留 `date`。**未验证**：beta 行为在 Tavily 侧的长期稳定性；若某次响应缺该字段，`date` 落 null，不伪造。
- 响应 `results[]` → `WebSource`：`title→title`、`url→url`、`content→snippet`、`raw_content→content`（仅 need_content）、
  `published_date→date`；`summary` / `authority` null；`site` 取 URL host；`score` / `favicon` / `images` / `id` 丢弃。
- 空 `results` = `ok:true, results:[]`（与 DeepSeek 同口径）。

### 4.2 Fetch / Extract

~~~json
// mode=full
{ "urls": ["<url>"], "format": "markdown", "extract_depth": "basic", "timeout": 40 }

// mode=selected_chunks
{ "urls": ["<url>"], "format": "markdown", "extract_depth": "basic", "timeout": 40,
  "query": "<query>", "chunks_per_source": 3 }
~~~

- `timeout` 官方范围 1.0–60.0 秒（[Extract API](https://docs.tavily.com/documentation/api-reference/endpoint/extract)）；
  取 **40**：比本地 attempt 超时 45s 小 5 秒，让慢页面先由 Tavily 自己超时并回 `failed_results`
  （映射为 `web_empty_content` + provider message），而不是撞本地不可重试的 `web_timeout`（评审 r1 P3-3）。
- `chunks_per_source` 官方范围 1–5，且「仅在提供 `query` 时可用」；固定 3（官方默认值）。
- `extract_depth=basic`：每 5 个成功 URL 提取 1 credit，失败不计费；`advanced` 2 credits（同定价页）。
- 响应 `results[0]`：`raw_content→source.content`（`content_format=markdown`）、`url→source.url`；**Extract 响应没有 title 字段**
  （schema 只有 `url` / `raw_content` / `images` / `favicon` / `published_date`），所以 `source.title=""`（既有 Fetch 空标题合同）。
- `source.url` SHALL 是提交给 Tavily 的 URL，不是「final URL」；Tavily 内部 redirect 不可见，`final_url=null`、`binding=url_submitted`。
- 失败：HTTP 200 + `results[].raw_content` 空 → `web_empty_content`；只有 `failed_results` → `web_empty_content`
  （`failed_results[].error` 脱敏后进 `provider_message`，限 1,000 字符）；形状非法 → `web_provider_protocol_error`。
- `selected_chunks` 的 `coverage` 恒 `unknown`：Tavily 不声明截断；文档说明分块数不超过 `chunks_per_source` 时返回全文
  （schema 字段说明），但这不构成「provider 声明 bounded」的证据，不改写 `coverage`。

## 5. 能力声明与证据形态

- 生产适配器声明：DeepSeek `[full]`（不变），Tavily `[full, selected_chunks]`。
- 生产 provenance 新增一个生产者：Tavily `mode=selected_chunks` 成功 → `content_scope=selected_chunks` + `coverage=unknown`。
  `FetchProvenance` 增加一个生产构造入口（仅 provider 模块可用），收口 `execute_until` 继续是五字段唯一写入点。
- 既有「本阶段生产路径只有四个生产者值」的段落随之改为五值；`coverage=bounded` / `fetched_by=local` / `address_pinned` /
  非空 `final_url` 仍无生产入口（测试生产者不变）。

## 6. 错误、重试、计费

| Tavily 状态 | 映射 | 重试 |
|---|---|---|
| 408 / 429 / 5xx | `web_http_error`（429 可带 `Retry-After`） | 初次 + 2 次，退避上限 2s |
| 432（套餐上限）/ 433（Pay-As-You-Go 上限） | `web_http_error`，保留 status + 脱敏 provider message | 否 |
| 400 / 401 / 403 / 404 等其它 4xx | `web_http_error` | 否 |
| 3xx | `web_provider_protocol_error`（不跟随） | 否 |
| 200 后形状非法 / 空正文 / 超 2 / 4 MiB | `web_provider_protocol_error` / `web_empty_content` / `web_response_too_large` | 否 |

状态与错误分类依据官方 OpenAPI（`429` 带 `Retry-After` header；`432` / `433` 的语义）与错误说明页
（[Errors Code](https://help.tavily.com/articles/8645538886-understanding-http-errors)）。
计费口径只做静态说明：免费 1,000 credits/月、PAYG $0.008/credit（[Credits & Pricing](https://docs.tavily.com/documentation/api-credits)）；
本版不读响应 `usage`（裁决点 4）。

## 7. 设置面

- 网页访问区结构：`enabled` 行、`approval` 行、**后端单选**、状态 / 跳转行、Tavily Key 行、origin deny 列表。
- 后端单选是 `web_access` 的字段，不写 `providers`；切回 DeepSeek 不删 Tavily Key，反之亦然。
- DeepSeek 状态：复用 `resolve_web_provider` 的既有四态与「前往模型接入」；Tavily 状态：`Key 已配置 / 未配置`，就地编辑。
- 计费口径文案放该区说明与「查看详情」的静态说明，不随每次调用变化。
- 关闭 Web 只隐藏工具；后端选择、Key、deny、历史都保留（与 `enabled` 现有语义一致）。

## 8. 验收装配

- `LUMIR_ACCEPTANCE_WEB_ENDPOINTS` 可同时给出 `deepseek` / `tavily` 两个合成 endpoint；**后端只由
  `config.web_access.backend` 选择**（env 若显式写 `backend` 必须与配置一致，否则响亮失败，评审 r1 P2-1）；
  缺所选后端的端点时**响亮失败**，不回落另一后端。
- 测试 provider 复用生产参数校验、DNS 全集、地址固定、redirect、预算、重试与错误分类；生产构造器仍只接受官方常量。
- 真实 socket 记录断言：method / path / body（尤其 `full` 与 `selected_chunks` 的差异）、请求次数、`Authorization` 位置；
  切后端时另一后端请求数为 0。
- 真机场景 909 覆盖 UI 面：切后端、无 DeepSeek provider 时仍可用、`approval=ask` 预览与工具结果的后端名。

## 9. 风险与缓解

- **Tavily 响应形状变动**（beta 字段、Extract 无 title）：解析严格、缺字段落 null / 协议错误，不猜测；beta 行为标「未验证」。
- **计划 / 配额上限**：432 / 433 不重试并显示人话原因，避免把「套餐用完」伪装成网络故障。
- **Key 泄漏面**：只加 `Authorization` 头；复用既有 redact + 1,000 字符限长；单测用 canary。
- **后端切换的隐性行为差**：Extract 没有 title / 只返回正文，UI 的标题为空串而非伪造；计费口径不同在设置区明示。
- **工具合同漂移**：所有映射都落在同一信封与同一 `WebSource`；不新增工具名、字段或第二套错误码。

## 10. 已知边界（评审 r1 P3-5 / P3-6，不阻塞）

- **非法 backend 的「同值点选」不构成修复**：文件里 backend 非法时装载期回落 deepseek 且 explicit=true；
  点 DeepSeek 单选与草稿现值相同，webFieldTouched 判未改、不发 patch——这与既有 enabled / approval 是**同一模式**，
  不是本 change 引入的分叉。修复路径是点 Tavily 或「恢复默认」；`tests/unit/settings-panel.test.ts` 的
  「非法 backend 在文件里」用例钉住同值不写 / 选 Tavily 写 / 恢复默认删键三态。若未来要允许同值修复，
  应同时改 enabled / approval 三处，不在本 change 单独开特例。
- **Tavily 434（Flex tier capacity exceeded）**：官方错误页把它与 432 / 433 并列；本实现按「其它 4xx」
  处理（`web_http_error`、保留 status + 脱敏 provider message、不重试），不单列重试/文案（评审 r1 文档核对项）。
- **页级还原删除 Tavily Key，但不删除 DeepSeek provider 的 Key**：Tavily Key 属于 `web_access` 页内键，
  provider Key 属于「模型接入」页；本实现与 settings delta「页级还原同样删键」一致。产品语义上是否要对齐
  留给 Alex 裁决，本 change 不改。
