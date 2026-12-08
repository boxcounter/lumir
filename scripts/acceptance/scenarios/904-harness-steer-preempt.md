---
# change add-harness-steer-message-dec06（tasks §3.1 第 5 条）：最后一轮打断式注入（裁决点 6 取 B）。
#
# 判据：流式输出中止、已产出正文保留并标「已按你的消息转向」（D1131）、MUST NOT 标「已停止」
# （那是用户主动停止的语义）、MUST NOT 产生 aborted 终态；消息在同一轮内送回模型，模型据此继续。
id: "904-harness-steer-preempt"
item: 904
tier: core
title: 最后一轮打断式注入：流式中止、已产出保留并标「已按你的消息转向」、无 aborted 终态、同轮继续
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-steer-preempt.json"
    web_access:
      enabled: false
seed:
  registry:
    - { id: acc-steer904, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-steer904:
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

  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q904-ORIG" }
    text: "q904-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 等流式首个分片上屏（chunk_delay_ms=10000 的可中断节拍从这里开始）
    do: waitFor
    waitFor:
      has: ["STEER904-PARTIAL"]
    timeoutMs: 20000
    expect:
      - label: 流式正文已上屏（抢占的「已产出」基线）
        ax: { has: "STEER904-PARTIAL" }
      - shot: 02-流式中

  - name: 流式期间输入 steer 并 Enter
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q904-STEER" }
    text: "q904-STEER"
  - name: 发送 steer
    do: key
    key: enter

  - name: 等抢占收口（半截回答就地标注，消息送回模型）
    do: waitFor
    waitFor:
      has: ["已按你的消息转向"]
    timeoutMs: 30000
    expect:
      - label: 半截回答标「已按你的消息转向」（D1131）
        ax: { has: "已按你的消息转向" }
      - label: 已产出正文保留
        ax: { has: "STEER904-PARTIAL" }
      - label: MUST NOT 标「已停止」（那是用户主动停止的语义）
        ax: { not: "已停止" }
      - label: JSONL 记下抢占事件（turn_steer_interrupted）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"turn_steer_interrupted"' }
      - label: MUST NOT 产生用户停止事件
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_aborted"' }
      - shot: 03-被打断

  - name: 等同轮继续（第二轮产出）
    do: waitFor
    waitFor:
      has: ["STEER904 收到你的消息后继续。"]
    timeoutMs: 60000
    expect:
      - label: 注入项作为用户气泡留在 transcript
        ax: { has: "q904-STEER" }
      - label: 注入项带「运行中注入」机器字段
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"lumir_steer_injected":true' }
      - label: 注入项进第二条 llm_request（抢占后 continue 进下一轮）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_request".*q904-STEER/' }
      - label: 半截回答的标注仍在（终态对账后以留存为准）
        ax: { has: "已按你的消息转向" }
      - shot: 04-同轮继续
---

# 904-harness-steer-preempt —— 最后一轮打断式注入（change add-harness-steer-message-dec06）

## 本场景在验什么

裁决点 6 取 B（最后一轮打断）：

1. **流式中止 + 已产出保留**：首个分片上屏后到达的 steer 让读流提前收口，已产出的分片留在
   `TurnOutput` 里并按既有口径入 `input` / 面板。
2. **标注口径**：半截回答标「已按你的消息转向」（D1131），MUST NOT 标「已停止」（D383）。
3. **无 aborted 终态**：抢占不 `finish_turn`、不发 `aborted`；JSONL 记 `turn_steer_interrupted`。
4. **同轮继续**：抢占后 `continue` 进下一轮，注入项进第二条 `llm_request`。

## 为什么「可中断的时序杠杆」是 `chunk_delay_ms`

`delay_ms` 是**不可中断**的（一次睡到底、不轮询 `StreamSink::aborted`），因此它给不出
「流式期间到达」这个窗口。`chunk_delay_ms` 给**相邻两片之间**加上可中断的节拍
（每 25ms 问一次 `StreamSink::aborted`）——steer 在节拍里到达即被读到、收流。
本场景的 fixture 用 3 片 + `chunk_delay_ms: 10000`，首个分片立刻上屏，随后的 10s 节拍就是发送窗口。

## 断言口径

- **「已按你的消息转向」**：D1131，与 D383 同一处 meta 行位、只换文案。它在抢占收口时由
  `steer_consumed` 的 `preempted: true` + `has_text: true` 两个判别键即时挂上
  （`has_text` = 被抢占响应产出了可见正文，与快照恢复落面板行的判据同一事实；
  终态对账后以留存为准）。本场景 fixture 的抢占轮有正文，因此 `has_text` 为真。
- **MUST NOT「已停止」**：`ax.not "已停止"`——本场景没有任何用户停止动作，出现即判红。
- **同轮继续**：fixture 的第二条响应只可能由「抢占后 continue 进下一轮」触发。

## 已知边界（如实登记）

- **抢占不区分「是否最后一轮」**：流未收尾时无法预知响应会不会带 tool call，因此实现挂在
  **流式接收路径**上（`execute_calls` 期间不抢占）。本场景的 fixture 响应不带 tool call，
  因此落在裁决点 6 的「最后一轮」形态上；「工具轮的流被抢占」这条实现边界不在本场景的判据里。
- **抢占时 `output.calls` 一律不压栈**：否则会留下没有 `function_call_output` 的悬空调用
  （provider 400）。本场景 fixture 无 tool call，不触发该分支。
- **轮次计数**：抢占后 `rounds` 照常 +1，受 `loop_max` 与预算闸约束；本场景不判触顶。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；不写 vault。
- 耗时主要是一次 10s 的分片节拍（被抢占后提前收口）+ 第二轮。
