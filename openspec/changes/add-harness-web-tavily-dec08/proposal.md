# Proposal: Web 访问可选 Tavily 后端（搜索与抓取同走 Tavily）

- Change ID: add-harness-web-tavily-dec08
- 日期: 2026-12-08
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-08）**：Alex 选定**选项 A**——Tavily 成为可选的 Web 后端，用户在设置里选 DeepSeek 或 Tavily；
> 选中 Tavily 时 `web_search` **与** `web_fetch` 都走 Tavily（抓取走 Tavily Extract）；Web 访问不再要求 DeepSeek Key。
> 本条按派发记录转述，非逐字原话。
## 节点 1：提案评审记录

- 日期：2026-12-08
- 裁决：**通过**。Alex 原话「采纳你的推荐。」（同批三份提案的裁决点一并采纳；本 change 对应其中的 Tavily / Web 后端一项）。
- 提案提交：已合并到 master `7463c081`（merge: propose-web-image-dec08）。
- 落点：按本 proposal 实现，裁决点 1–5 全部取推荐项——独立 `web_access` 小表、缺省 `deepseek` 且不自动回落、Tavily 声明 `[full, selected_chunks]`、只做静态计费口径、`search_depth` 固定 `basic`。
- 本记录按派发记录转述，非逐字原话以外的内容不追加承诺。

## Why

当前 Web 阅读能力与 DeepSeek 绑死：provider 解析只认 `HarnessConfig` 里的 DeepSeek 条目（`src-tauri/src/harness/web/config.rs` 的 `resolve_web_provider`），
请求形状只认 `POST https://api.deepseek.com/v1/tools/{search,fetch}`（`provider.rs`）；没有 DeepSeek Key 时 `web_search` / `web_fetch` 直接 `web_provider_unconfigured`。
用户若用 Kimi 或别的模型、或不想为 Web 阅读承担 DeepSeek 依赖，就没有可用的网页阅读通道。

Tavily 是面向 LLM 的 Web 检索 / 提取 API（官方 OpenAPI 自述“optimized for LLMs”，[openapi.json](https://docs.tavily.com/documentation/api-reference/openapi.json)），官方文档给出与现有工具合同高度同构的能力：Search 支持 `max_results` / `include_raw_content`，
Extract 支持单 URL 正文提取、`format`、按 `query` 选段的 `chunks_per_source`（1–5）与 `timeout`
（[Search API](https://docs.tavily.com/documentation/api-reference/endpoint/search)、[Extract API](https://docs.tavily.com/documentation/api-reference/endpoint/extract)）。
因此它能在**不改工具名、不改结果信封形状**的前提下作为第二后端接入（living spec「统一 Web 搜索与抓取工具」已规定后续
provider MUST 并入同一工具合同）。

## What Changes

逐条对应 `specs/harness/spec.md` 与 `specs/settings/spec.md` 的增量：

1. **配置形状与后端选择**（ADDED「Web 后端选择与 Tavily 适配」）：`harness.web_access.backend`（闭集合 `deepseek` / `tavily`，缺省 `deepseek`）+
   `harness.web_access.tavily.api_key`。Tavily Key 沿用既有 provider Key 的明文存储与「已设置 / 未设置 + 提示串」回显约定；
   Key 只进 `Authorization: Bearer`，不进 URL / body / 日志 / panel / JSONL / wire / 错误。`backend=tavily` 时
   **不要求、不读取任何 DeepSeek 条目**；缺 Tavily Key 时 fail closed（`web_provider_unconfigured`、零请求），不暗回落。
2. **provider 解析与身份**（MODIFIED「DeepSeek Web provider 与隐私」）：该条的 DeepSeek 解析只在 `backend=deepseek` 下生效；
   `backend=tavily` 的解析、身份（`provider="tavily"` / `provider_id="tavily"`）与隐私规则写进第 1 条。
3. **请求 / 响应映射**（ADDED 第 1 条 + MODIFIED「统一 Web 搜索与抓取工具」）：Search `count→max_results`、
   `need_content→include_raw_content`；Fetch `url→urls:[url]`、`mode=selected_chunks` → `query` + `chunks_per_source:3`；
   响应字段映射到既有 `WebSource`（Extract 无标题 → `title=""`；空正文 → `web_empty_content`）。
4. **抓取证据与能力声明**（MODIFIED「Web 抓取证据形态与归属」「Web 请求可靠性与计费边界」「Web 真实 HTTP 验收装配边界」）：
   Tavily 生产适配器声明 `fetch_modes=[full, selected_chunks]`，生产路径新增 `content_scope=selected_chunks` 生产者；
   重试只覆盖 408 / 429 / 5xx（432 套餐上限 / 433 Pay-As-You-Go 上限不可重试），错误归既有 `WebErrorCode`。
5. **设置面**（MODIFIED `settings`「网页访问设置」）：网页访问区加后端单选与 Tavily Key 编辑；DeepSeek 后端保留「前往模型接入」，
   Tavily 后端就地填 Key、不新建 LLM provider 条目；快照 / patch / revision 覆盖新键，关闭 Web 不删 Key / deny / 历史。
6. **权限 / 批准 parity**（MODIFIED「Web 访问策略与 origin 例外」）：工具名、subject、判定顺序（deny > 硬层 > approval）、
   持久 allow 语义全部不变；Ask 预览显示所选后端名与对应计费口径，不新增第二套权限规则。
7. **验收装配**：`acceptance-web` 增加 Tavily 合成 endpoint，真实 socket 断言两种后端的 method / path / body / 次数 / Key 位置，
   并证明后端切换不会串发到另一后端。

## Non-goals

- 不新增 Tavily 的 crawl / map / research / answer 能力，不新增工具名、别名或第二套结果形状。
- 不做自动后端探测或自动回落：`backend` 由用户显式选择；缺 Key 时保持 `web_provider_unconfigured`，不改投另一后端。
- 不暴露 Tavily 的 `search_depth` / 域过滤 / 时间范围等高级参数（工具 schema 不变；`search_depth` 固定 `basic`）。
- 本版不回读响应 `usage.credits`、不在信封加字段；费用只给静态计费口径（见裁决点 4）。
- 不做配置迁移 / 双写 / 过渡期：新键缺席即现行为；Tavily 是新能力，没有旧读者需要兼容。
- 不改 `web_fetch` 的本地预检、URL / DNS / redirect / 内容类型校验或 origin deny 语义。

## Impact

- 影响的 specs：`harness`（6 条 MODIFIED + 1 条 ADDED）、`settings`（1 条 MODIFIED）。
- 影响的代码 / 系统：`src-tauri/src/harness/web/{config,provider,output,mod,acceptance}.rs`、`src-tauri/src/config.rs`、
  `src-tauri/src/settings.rs`、`src/settings-panel.ts` + `settings-panel.css` + deck 文案、`src/bindings/**` 重导出、
  `docs/specs/config-reference.md`、`scripts/acceptance/` 的 Web 场景与 `src-tauri/tests/web_acceptance.rs`。
- 关联约束：ADR 0002 第 5 条（配置即数据、schema 校验）、ADR 0007（工具清单扩张须裁决——本 change 不扩张工具清单，
  只增加同一工具的后端实现）、AGENTS.md「变更默认直接切断」（不保留 DeepSeek-only 的第二条路径）。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `impl-web-tavily-dec08`：`64526e8d`（实现）+ `a48b73ac`（夹具与 failed_results 修复） |
| released | 否 | 本批不打包 |
| machine PASS | 是（quick 全绿）；visual 14/15（唯一失败归环境） | `GATE RESULT: 13/13 PASS（SKIP 0）`，退出码 0（`gate-quick.log`）；`gate.sh visual` → `GATE RESULT: 14/15 PASS（SKIP 0）`、退出码 1，唯一失败为 `editing-oracle.spec.ts:1099` 的 < 60ms 性能断言（60.1 / 61ms，环境 INVALID：同机并行视觉批，load ≈ 9；本 change 未改编辑器代码）；`cargo test --features acceptance-web --test web_acceptance` 22 passed；`web-production-check.sh` EXIT:0；`openspec validate` 36 passed；`docs-check` PASS |
| native PASS | 否：待 lead 真机批 | 场景文件 `scripts/acceptance/scenarios/912-harness-web-tavily-backend.md` 已写入（909 已占用，顺延 912）；原生 WKWebView 执行项 tasks 5.5 / 5.6 保持未勾 |
| archived | 否：待归档 | 否：待归档 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。本表只覆盖五态；
workflow「归档记录要求」的两段仍须写进本节：归档前列五要件事实与指针，归档后列归档提交 hash、包装器输出、
修链读数与 `--archived` 读数。
**归档前列五要件事实与指针（2026-12-08）**：

1. **实现已提交**：`64526e8d`（实现）+ `a48b73ac`（夹具与 failed_results / 脱敏修复），分支 `impl-web-tavily-dec08`。
2. **tasks 对账**：tasks 1.x–4.x、6.x 全部完成；5.5 / 5.6 是原生 WKWebView 项，保持未勾（场景文件已写入，等 lead 真机批）。
   因此本 change **不满足**「tasks 全勾」，节点 2 归档放行不适用（留待真机批完成后另办）。
3. **spec delta 与实现一致**：`harness` 6 MODIFIED + 1 ADDED、`settings` 1 MODIFIED 逐条落在 `harness/web/{config,provider,tavily,output,mod,acceptance}.rs`、
   `settings.rs`、`src/settings-panel.ts`、`src/harness-panel.ts`、`src/copy-data.ts`；`docs/specs/config-reference.md` §1.10 同步。
4. **机器门禁**：见上表 machine PASS 行；证据目录 `.local/reviews/add-harness-web-tavily-dec08/`（`ls` 可列）。
5. **独立评审**：未开始（本 change 未进入节点 2，缺评审 verdict）。

**失败归因**（四类口径）：首轮 `gate.sh quick` 的 `harness::subagents` 单条失败 = 环境 INVALID（单独复跑与整批复跑均通过）；
首轮 `gate.sh visual` 的 3 条 IME 场景 = 测试 oracle 缺陷（夹具缺新字段，已修后 15/15 通过）；
第二轮 visual 的 `editing-oracle` 断言 = 环境 INVALID（机器负载，非产品缺陷、非本 change 面）。

**归档后**：否：待归档（未执行 `node scripts/openspec-archive.mjs`；无归档提交 hash / `--archived` 读数）。

## 裁决点（按推荐优先）

1. **配置形状**：推荐 `harness.web_access.backend` + `harness.web_access.tavily.api_key`（独立小表，语义只对 Web 生效，
   不污染 LLM provider 列表）；备选是把 Tavily 做成 `providers` 里的新 preset——会让「模型接入」出现一个没有 models 的条目，
   并牵动 `configured` 派生，不建议。
2. **缺省与回落**：推荐缺省 `deepseek`、切到 Tavily 后缺 Key 即 fail closed、不自动回落；备选是「只有 Tavily Key 时自动选 Tavily」——
   会让同一份配置在不同机器上走不同后端，违背配置即数据，不建议。
3. **`selected_chunks` 支持**：推荐 Tavily 生产适配器声明 `[full, selected_chunks]`（Extract 的 `query` + `chunks_per_source` 原生支持）；
   备选是 v1 只声明 `[full]`、`selected_chunks` 仍返回 `web_mode_unsupported`——实现更小，但换后端会丢一个已有模式。
4. **费用读数**：推荐本版只呈现静态计费口径（搜索 1 credit、Extract 每 5 个成功 URL 1 credit、免费 1,000 / 月、PAYG $0.008 / credit），
   不回读 `usage.credits`；备选是 `include_usage:true` 并在「查看详情」显示本次 credits——需要扩信封字段与旧留存降级口径。
5. **搜索深度**：推荐固定 `basic`（1 credit，延迟与成本可预期）；备选是暴露 `advanced`（2 credits）——会改工具 schema 或加设置键，
   超出本 change 的「同一合同」范围。
