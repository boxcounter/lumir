---
id: "914-harness-anthropic-reasoning-roundtrip"
item: 914
tier: full
title: anthropic 思考块载荷（signature / redacted_thinking）经 mock 回合入队、留存、下一轮请求原样回放；cache 读写 usage 照既有口径留存
open: harness-note.md
marker: "HNL-ALPHA"
# fixture = 两条响应：第一条带 reasoning 回放项（载荷字段 anthropic.blocks：一个带 signature 的 thinking 块 +
# 一个 redacted_thinking 块）与 cache usage；第二条纯文本。mock 在 client 之上、不经翻译层，所以本场景守的是 canonical
# 形态：载荷在 llm_response.reasoning 里原样留存，并在第二轮 llm_request 的 input 里原样出现（normalize_reasoning_item
# 白名单放行 anthropic 键——放不过则签名在入队时被静默剥掉、下一轮回放必 400）。真实 wire 侧归 cargo 单测与本地桩端点。
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-anthropic-thinking.json"
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位（发送钮在场是本次 AX 读取活着的正观测）
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 第一轮：输入并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|anthprobe" }
    text: "anthprobe"
  - name: 发送
    do: key
    key: enter
  - name: 等第一轮回答到达
    do: waitFor
    waitFor:
      has: ["ANTH-ANSWER-ONE"]
    timeoutMs: 30000
    expect:
      - label: 第一轮回答渲染
        ax: { has: "ANTH-ANSWER-ONE" }
      - label: llm_response.reasoning 原样留存 anthropic 载荷里的 signature（思考块不被入队 / 留存路径剥掉）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*"kind":"llm_response".*"signature":"SIG-ACC-0914==".*$/' }
      - label: redacted_thinking 块的 data 同样留存
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*"kind":"llm_response".*"data":"RED-ACC-0914==".*$/' }
      - label: cache 写 / 读 usage 照既有口径留存（cache_write_tokens:50 / cached_tokens:900）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*"kind":"llm_response".*"cache_write_tokens":50.*"cached_tokens":900.*$/' }

  - name: 等回合收口（再发第二轮要求非 busy）
    do: waitFor
    waitFor:
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 15000

  - name: 第二轮：输入并发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|anthprobe2" }
    text: "anthprobe2"
  - name: 发送
    do: key
    key: enter
  - name: 等第二轮回答到达
    do: waitFor
    waitFor:
      has: ["ANTH-ANSWER-TWO"]
    timeoutMs: 30000
    expect:
      - label: 第二轮回答渲染（回合真的跑完，下面的 llm_request 断言不是空过）
        ax: { has: "ANTH-ANSWER-TWO" }
      - label: 第二轮 llm_request 的 input 里带第一轮的 reasoning 项，anthropic 载荷（signature）逐字原样回放
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*"kind":"llm_request".*"anthropic":\{"blocks":\[\{"at":0,"signature":"SIG-ACC-0914==","thinking":"ANTH-THINK-ALPHA 先想一想。","type":"thinking"\}.*$/' }
      - label: 同一项里 redacted_thinking 块按原位置（at:1）原样回放
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*"kind":"llm_request".*\{"at":1,"data":"RED-ACC-0914==","type":"redacted_thinking"\}.*$/' }
---

# 914-harness-anthropic-reasoning-roundtrip —— anthropic 思考块载荷的 canonical 往返（change add-harness-anthropic-messages-dec08）

## 本场景在验什么

Anthropic 的思考块带不可解析的 `signature`，回放必须逐字节原样（官方文档 Preserving thinking blocks）。Lumir 的会话
历史是 canonical Responses 形态，本 change 把思考块放进 reasoning 项的不透明字段 `anthropic.blocks`。
`normalize_reasoning_item` 是白名单——不放行该键，签名会在入队时被静默剥掉。本场景在**真实 app 的会话路径**上
钉住：mock 响应里带载荷的 reasoning 项 ⇒ 入队 ⇒ 留存 ⇒ 下一轮请求原样带回。

## 断言口径与已知边界

- mock 在 client 之上，**不走 Anthropic 翻译层**；wire 形状（messages / tool_result 顺序 / 缓存字段）归 cargo 单测
  `src-tauri/src/harness/anthropic.rs`、集成测 `src-tauri/tests/anthropic_stub.rs` 与场景 915（本地桩端点）。
- JSONL 里对象键按字母序落盘（serde BTreeMap），断言正则按 `at` → `signature` → `thinking` → `type` 的字母序写。
- 第二轮 `llm_request` 断言以「第二轮回答已渲染」为正向前置，防止回合没跑完时空过。
- 反向必红：把 `normalize_reasoning_item` 里放行 `anthropic` 键的那段注释掉，第二轮断言必红（载荷被剥）。

## 环境与副作用

- 不写 vault 文件、不碰剪贴板；mock provider 只在内存里弹脚本，零外部 API 调用。
- 合成 vault + 隔离 XDG_CONFIG_HOME；真实 `~/.config/lumir` 与真实 vault 全程不读写。
