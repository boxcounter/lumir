---
id: "915-harness-anthropic-wire-stub"
item: 915
tier: full
title: anthropic_messages 方言端到端（本地桩端点）：思考块 + 并行工具往返、stop_reason 与 cache usage 留存、cache_control 被拒时的用户文案点名 prompt_cache
open: harness-note.md
marker: "HNL-ALPHA"
# 前置：先起桩端点（不需要任何 Key）：node scripts/acceptance/stubs/anthropic-stub.mjs（缺省端口 4631，避开 LUMIR_ACCEPTANCE_PORT；
# 改端口须同步改下面 rawProviders.base_url——front-matter 没有端口占位符）
# 桩按 Anthropic 官方文档规则校验请求（tool_result 在前 / 思考块逐字节回带 / 末条为 user / 无本地字段泄漏），违规即回 400，
# 因此「STUB-FINAL 出现」本身就是客户端发送体合法的正观测。
config:
  harness:
    provider: stub
    rawProviders:
      stub:
        preset: generic
        base_url: "http://127.0.0.1:4631"
        wire_api: anthropic_messages
        api_key: "synthetic-acceptance-key"
        model: claude-synthetic
        models:
          - { id: claude-synthetic, effort: true, vision: false, window: 200000 }
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位（发送钮在场是本次 AX 读取活着的正观测）
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 第一轮：触发思考块 + 并行工具调用（桩关键字 STUB-TOOLS）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|STUB-TOOLS" }
    text: "STUB-TOOLS 列目录"
  - name: 发送
    do: key
    key: enter
  - name: 等工具循环跑完（首轮 tool_use → 工具执行 → 带思考块回带 → 终答）
    do: waitFor
    waitFor:
      has: ["STUB-FINAL 两个目录都看过了。"]
    timeoutMs: 40000
    expect:
      - label: 终答渲染——桩验证过「思考块逐字节回带 + tool_result 在前」，违规则只会看到错误行
        ax: { has: "STUB-FINAL 两个目录都看过了。" }
      - label: 首轮正文一并渲染（正文与工具调用同一响应）
        ax: { has: "STUB-TOOL-INTRO" }
      - label: llm_response 落 stop_reason=tool_use（新增可选键）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"stop_reason":"tool_use"' }
      - label: 终答的 llm_response 落 stop_reason=end_turn
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"stop_reason":"end_turn"' }
      # 签名按**块身份**固定（桩的 thinkingBlock：STUB-THINK-A → SIG-STUB-A==），不随桩进程服务过的
      # run 数漂移；此前写死 SIG-STUB-0001==，桩进程跨 run 复用时会变成 0002+（2026-12-10 sweep 的 915）。
      - label: 思考块签名原样进入留存（桩为 STUB-THINK-A 发出的固定签名）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*"kind":"llm_response".*"signature":"SIG-STUB-A==".*$/' }
      - label: 第二次 llm_request 的 input 带回该思考块（canonical 形态，载荷在 reasoning 项里）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*"kind":"llm_request".*"anthropic":\{"blocks":.*"signature":"SIG-STUB-A==".*$/' }
      - label: generic 缺省缓存开（Alex 2026-12-08「默认开。」）：桩因此回非零缓存写读数，usage 留存 cache_write_tokens 非零
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*"kind":"llm_response".*"cache_write_tokens":[1-9][0-9]*.*$/' }

  - name: 等回合收口
    do: waitFor
    waitFor:
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 15000

  - name: 第二轮：历史里已有思考块时遇前缀校验失败（STUB-MISMATCH：桩见思考块即回官方文案的 400）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|STUB-MISMATCH" }
    text: "STUB-MISMATCH"
  - name: 发送
    do: key
    key: enter
  - name: 等兜底重发后的回答（客户端丢弃全部思考块重发一次，design D10）
    do: waitFor
    waitFor:
      has: ["STUB-ANSWER STUB-MISMATCH"]
    timeoutMs: 30000
    expect:
      - label: 重发成功：回答渲染，面板没有错误行
        ax: { has: "STUB-ANSWER STUB-MISMATCH" }
      - label: 兜底诊断 thinking_prefix_mismatch_dropped 落 sidecar 留存
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"code":"thinking_prefix_mismatch_dropped"' }

  - name: 等回合收口
    do: waitFor
    waitFor:
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 15000

  - name: 第三轮：桩拒绝缓存字段（STUB-CACHE-REJECT：带顶层 cache_control 即 400）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|STUB-CACHE" }
    text: "STUB-CACHE-REJECT"
  - name: 发送
    do: key
    key: enter
  - name: 等错误行出现
    do: waitFor
    waitFor:
      has: ["harness.providers.stub.prompt_cache"]
    timeoutMs: 30000
    expect:
      - label: 用户可见错误点名**具体**配置键 harness.providers.stub.prompt_cache（拒绝兜底 D1144，design D7；error 事件对该 code 附 params {provider, detail}）
        ax: { has: "harness.providers.stub.prompt_cache" }
      - label: 并附端点原始错误（桩回的原文含 Extra inputs are not permitted；与只看到字面 provider id 占位的实现区分）
        ax: { has: "cache_control: Extra inputs are not permitted" }
      - label: 并说明设为 off 即可关闭
        ax: { has: "off" }
      - label: 本轮被拒的请求只发了一次、没有自动重试：留存里 STUB-CACHE-REJECT 的 llm_request 只有一条
        file: { path: "env:harness/sessions/*/*.jsonl", count: { pattern: '/"kind":"llm_request".*STUB-CACHE-REJECT/', exact: 1 } }
---

# 915-harness-anthropic-wire-stub —— anthropic_messages 方言端到端（本地桩端点；change add-harness-anthropic-messages-dec08）

## 本场景在验什么

真实 app 的发送链（会话 → `AnthropicMessagesClient` → HTTP → SSE 解析 → 工具循环 → 留存）对着一个按 Anthropic 官方文档规则
校验请求的合成桩跑通，不需要 Key、不烧配额：

1. 思考块（带 signature）+ 并行 `tool_use` 的往返：桩对「思考块是否与它发出的逐字节相同、`tool_result` 是否排在前、末条是否为 user、
   有没有泄漏本地 `at` 字段」逐项判定，任一违规即 400——所以终答 `STUB-FINAL` 出现就是客户端发送体合法的正观测。
2. `stop_reason` 与带缓存字段的 usage 进留存；`generic` 端点的 `prompt_cache` 缺省开。
3. 端点拒绝缓存字段时，用户看到的错误点名 `harness.providers.<id>.prompt_cache` 与关闭方法，且不自动重试。

## 运行方式与已知边界

- **覆盖范围（如实）**：本场景覆盖 design §4.2 的 ① 思考 + 并行工具往返、④ 前缀校验兜底、⑤ 的留存一半（`cache_write_tokens` 非零，未断言上屏 cache%）、⑦ 的前一半（被拒文案点名配置键且只发一次）。② 并行配对由 ① 一并覆盖；**③ 529 显式重试、⑥ steer 抢占、⑦ 的「改 off 后桩不再见到字段」未入本场景**，由 `src-tauri/tests/anthropic_stub.rs` 的 `client_satisfies_the_node_acceptance_stub_rules`（真实 Rust 客户端 ↔ 本桩，`-- --ignored`）与单测 `steer_text_merges_after_tool_results_and_last_message_is_user` 承担。

- 先起桩：`node scripts/acceptance/stubs/anthropic-stub.mjs`（缺省端口 4631，可用 `--port` 或环境变量 `LUMIR_ANTHROPIC_STUB_PORT` 改；套件不托管它；场景用的端口写死在 `rawProviders.base_url` 里——front-matter 没有端口占位符，改端口须同步改场景）。
  桩的规则本身由 `node --test scripts/acceptance/stubs/anthropic-stub.test.mjs` 钉死，每条「违规 ⇒ 400」都是反向必红。
- 桩按文档规则判请求，**不证明**真实端点（Anthropic 官方 / MiniMax）接受同样的请求——那归 tasks §8 的真实端点冒烟（需要 Alex 提供 Key）。
- 缓存拒绝的错误文案取 ERROR_COPY 的 D1144（zh / en 都有）。error 事件对这一个 code 附可选 `params`（`provider` = 实际 id、`detail` = 端点原文，后端限长 300 字符并抹掉 Key），面板经 `errorText` 插值，所以能点名具体键并附原文（评审 r2 P2-2；事件形态对其它 code 不变）。
- **跨 run / 跨场景的桩状态**（2026-12-10）：思考块签名按块身份固定（STUB-THINK-A → `SIG-STUB-A==`），
  不随桩进程服务过几次 run 漂移；缓存写读数与 STUB-OVERLOAD 计数仍是进程级的，由 runner 在场景起 app
  之前经 `GET /__stub` 认身份后 `POST /__reset` 复位（不是桩的端口不写）。手动重启桩仍可，但不是前提。
  现场：2026-12-10 全量 sweep 里桩已服务过上一轮，签名变成 0002+、缓存写读数为 0，三条断言同形判红。

## 环境与副作用

- 只访问本机 127.0.0.1 上的桩；不写 vault 文件、不碰剪贴板；合成 vault + 隔离 XDG_CONFIG_HOME，真实 `~/.config/lumir` 与真实 vault 全程不读写。
