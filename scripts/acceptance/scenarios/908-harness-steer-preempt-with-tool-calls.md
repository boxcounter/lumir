---
# change add-harness-steer-message-dec06（tasks §3.1 补一条）：流式期间到达、且该轮响应带 tool call 的抢占。
#
# 覆盖缺口：900 / 901 / 905 用的是不可中断的 mock delay_ms（验「轮首注入」），904 验的是
# 「最后一轮（无 tool call）抢占」。本场景补上「流式期间到达 + 该轮响应带 tool call」这条路径：
# 按实现，抢占中止流式，该响应里的 tool call **不执行、不进 input**（压栈会留下没有
# function_call_output 的悬空调用 → provider 400）。
#
# 判据分五层，每层都有区分度：
# 1. 抢占真的发生在流式期间（fixture 用可中断的 chunk_delay_ms；JSONL 记 turn_steer_interrupted）；
# 2. 该响应的 tool call 不执行（transcript 无工具行）；
# 3. tool call 不进 input（任何 llm_request 里都没有 function_call / function_call_output 项 ⇒
#    不存在「有调用却没有输出」的悬空对）；
# 4. 已产出正文保留并标「被你的消息打断」，MUST NOT 标「已停止」；
# 5. 收件箱项在同一轮内消费（注入项进第二条 llm_request），无 turn_aborted。
id: "908-harness-steer-preempt-with-tool-calls"
item: 908
tier: core
title: 带 tool call 的流式抢占：流式中止、该响应的 tool call 不执行也不进 input、无悬空调用对、同轮继续
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-steer-preempt-tool-calls.json"
    web_access:
      enabled: false
seed:
  registry:
    - { id: acc-steer908, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-steer908:
      panes:
        - { tabs: [harness-note.md], active: harness-note.md }
      ratio: 0.5
      harnessPane: true
steps:
  - name: 等 harness pane 按存储装配
    do: waitFor
    waitFor:
      has: ["分隔条", "/AXButton \\(发送\\)/", "问点什么"]
    timeoutMs: 40000
    expect:
      - shot: 01-起始态
      - label: 空闲态没有停止钮（零像素占位）
        ax: { not: "/AXButton \\(停止\\)/" }

  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q908-ORIG" }
    text: "q908-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 等流式首个分片上屏（chunk_delay_ms=10000 的可中断节拍从这里开始）
    do: waitFor
    waitFor:
      has: ["STEER908-PARTIAL"]
    timeoutMs: 20000
    expect:
      - label: 流式正文已上屏（抢占的「已产出」基线）
        ax: { has: "STEER908-PARTIAL" }
      - label: 此刻还没有工具行（该响应的 tool call 尚未执行）
        ax: { not: "vault_read" }
      - shot: 02-流式中

  - name: 流式期间输入 steer 并 Enter
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q908-STEER" }
    text: "q908-STEER"
  - name: 发送 steer
    do: key
    key: enter

  - name: 等抢占收口（半截回答就地标注，消息送回模型）
    do: waitFor
    waitFor:
      has: ["被你的消息打断"]
    timeoutMs: 30000
    expect:
      - label: 半截回答标「被你的消息打断」（D1131）
        ax: { has: "被你的消息打断" }
      - label: 已产出正文保留
        ax: { has: "STEER908-PARTIAL" }
      - label: MUST NOT 标「已停止」（那是用户主动停止的语义）
        ax: { not: "已停止" }
      - label: 该响应的 tool call **不执行**（transcript 无工具行）
        ax: { not: "vault_read" }
      - label: JSONL 记下抢占事件（turn_steer_interrupted）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"turn_steer_interrupted"' }
      - label: MUST NOT 产生用户停止事件
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_aborted"' }
      - label: 区分度自证——该响应确实带 tool call（否则上面「不执行 / 不进 input」是空过）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_response".*"tool_calls".*vault_read/' }
      - shot: 03-被打断

  - name: 等同轮继续（第二轮产出）
    do: waitFor
    waitFor:
      has: ["STEER908 收到你的消息后继续。"]
    timeoutMs: 60000
    expect:
      - label: 注入项作为用户气泡留在 transcript（同轮内消费）
        ax: { has: "q908-STEER" }
      - label: 注入项带「运行中注入」机器字段
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"lumir_steer_injected":true' }
      - label: 注入项进第二条 llm_request
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_request".*q908-STEER/' }
      - label: 任何 llm_request 里都没有 function_call 项（被抢占的调用不进 input）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"kind":"llm_request".*"type":"function_call",/' }
      - label: 任何 llm_request 里都没有 function_call_output 项（⇒ 不存在悬空调用对）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"kind":"llm_request".*"type":"function_call_output"/' }
      - label: 半截回答的标注仍在（终态对账后以留存为准）
        ax: { has: "被你的消息打断" }
      - shot: 04-同轮继续
---

# 908-harness-steer-preempt-with-tool-calls —— 带 tool call 的流式抢占（change add-harness-steer-message-dec06）

## 本场景在验什么

补上 900 / 901 / 904 / 905 之间那条没被覆盖的路径：**steer 在流式期间到达，而该轮响应带 tool call**。

按实现（design §2.4）：抢占挂在流式接收路径上——流未收尾时无法预知响应会不会带 tool call，
因此任何一轮的流式期间到达 steer 都会抢占；抢占时 `output.calls` **一律不压栈**
（否则会留下没有 `function_call_output` 的悬空调用，provider 400）。本场景把这条实现边界
钉成机器判据：

1. **抢占真的发生在流式期间**：fixture 用 `chunk_delay_ms`（可中断节拍，每 25ms 问一次
   `StreamSink::aborted`），不是 `delay_ms`（不可中断、不轮询）。
2. **tool call 不执行**：transcript 里没有 `vault_read` 工具行。
3. **tool call 不进 input**：任何 `llm_request` 里都没有 `function_call` 项，也没有
   `function_call_output` 项——两条一起钉住「不存在悬空调用对」。
4. **已产出保留 + 标注**：半截正文在 transcript 里，标「被你的消息打断」（D1131），
   MUST NOT 标「已停止」。
5. **同轮继续**：注入项进第二条 `llm_request`，第二轮产出上屏；无 `turn_aborted`。

## 断言口径与区分度

- **`"type":"function_call",`（带尾逗号）**：只匹配调用项、不匹配 `function_call_output`
  （否则子串会误命中输出项）。`llm_request` 的记录体只有 provider / model / system / messages /
  params，**不含 tools 定义数组**，因此这个判据不会撞上工具定义。
- **区分度自证**：`llm_response` 记录里带 `tool_calls`（模型当时回的是什么，如实留存）——
  场景断言它在场，证明「不执行 / 不进 input」这两条负向判据不是空过。
- **`preempted: true` 的可观测后果**：「被你的消息打断」标注只在 `steer_consumed` 的
  `preempted === true`（或快照 `status = "steer_interrupted"`）时挂上，因此它就是判别键的
  机器读数。

## 已知边界（如实登记）

- **不判「该 tool call 是否曾进入 `llm_response` 之外的任何面」**：留存里 `llm_response.tool_calls`
  如实记录了模型当时回的调用（wire 不可推导的留痕），本场景只判它**不执行、不进 input**。
- **不判轮次计数**：抢占后 `rounds` 照常 +1（裁决点 4，Alex 2026-12-06 采纳 A）；本场景不判触顶。
- **像素层**：抢占标注复用「已停止」的 meta 行位与样式，只换文案——像素判据在视觉层。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；**不写 vault**（被抢占的 `vault_read` 未执行）。
- 耗时主要是一次 10s 的分片节拍（被抢占后提前收口）+ 第二轮。
