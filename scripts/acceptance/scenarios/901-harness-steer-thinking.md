---
# change add-harness-steer-message-dec06（tasks §3.1 第 2 条）：thinking 中注入。
#
# 判据：思考块照常渲染（已产出内容不因注入回滚），注入项进**第二条** llm_request（轮首注入），
# 本轮不产生中断事件（既无 turn_steer_interrupted 也无 turn_aborted）。
id: "901-harness-steer-thinking"
item: 901
tier: full
title: thinking 中注入：思考块保留、消息在下一轮首进入模型、本轮不中断
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-steer-thinking.json"
    web_access:
      enabled: false
seed:
  registry:
    - { id: acc-steer901, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-steer901:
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
    target: { role: AXTextArea, name: "问点什么|q901-ORIG" }
    text: "q901-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 等处理中相位（mock 的 delay_ms=12000）
    do: waitFor
    waitFor:
      has: ["/AXButton \\(停止\\)/"]
    timeoutMs: 20000

  - name: 在途输入 steer 并 Enter
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q901-STEER" }
    text: "q901-STEER"
  - name: 发送 steer
    do: key
    key: enter

  - name: 等待注入态上屏
    do: waitFor
    waitFor:
      has: ["待注入 · 下一轮开始前送达"]
    timeoutMs: 20000
    expect:
      - label: 待注入 meta 行在场（D1132）
        ax: { has: "待注入 · 下一轮开始前送达" }
      - shot: 02-待注入

  - name: 等本轮收口
    do: waitFor
    waitFor:
      has: ["STEER901 收到你的补充了。"]
    timeoutMs: 60000
    expect:
      - label: 思考块在场（已产出内容不因注入回滚）
        ax: { has: "STEER901-THINK" }
      - label: 第一轮正文保留
        ax: { has: "STEER901 思考后的回答。" }
      - label: 注入项作为用户气泡留在 transcript
        ax: { has: "q901-STEER" }
      - label: 待注入 meta 行已退场
        ax: { not: "待注入 · 下一轮开始前送达" }
      - label: 本轮不产生抢占事件
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_steer_interrupted"' }
      - label: 本轮不产生用户停止事件
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_aborted"' }
      - label: 注入项带「运行中注入」机器字段
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"lumir_steer_injected":true' }
      - label: 注入项进第二条 llm_request（第一条在 steer 到达前已发出）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_request".*"type":"function_call".*q901-STEER/' }
      - shot: 03-收口
---

# 901-harness-steer-thinking —— thinking 中注入（change add-harness-steer-message-dec06）

## 本场景在验什么

1. **已产出内容不因注入回滚**：思考块（`STEER901-THINK`）与第一轮正文照常在 transcript 里。
2. **注入点 = 下一个轮首**：注入项进第二条 `llm_request`，带 `lumir_steer_injected`。
3. **不中断**：本轮既无 `turn_steer_interrupted` 也无 `turn_aborted`。

## 发送窗口的口径

同 900：mock 的 `delay_ms` 提供稳定的「处理中」窗口，**期间不轮询 `StreamSink::aborted`**，
因此这段时间到达的 steer 不会被流式抢占收掉。fixture 的 `chunk_delay_ms` 显式写 0
（零延迟且不做中断探测），`reasoning_chunks` / `chunks` 在延迟结束后一次产出——
「流式期间到达 ⇒ 抢占」由场景 904 覆盖，本场景刻意停在轮首注入这条路径上。

## 断言口径

- **注入进第二条请求**：第一条 `llm_request` 在 steer 到达之前已发出（发送点落盘），
  必然不含 `q901-STEER`；因此 `"kind":"llm_request".*"type":"function_call".*q901-STEER`
  这类单行正则只可能命中第二条（第一条没有 `function_call` 项）。
- **思考块**：`ax.has "STEER901-THINK"`——思考分片由解析层即时转发（M369），
  注入不触碰它。

## 已知边界（如实登记）

- **不判思考时长**：读数在前端按分片墙钟差算，AX 读不到；本场景只判思考文本在场。
- **思考块折叠态**：默认折叠（`createRestoredThinking` / `createThinkingView` 的 M542 口径），
  折叠行仍带 D388/D468 文案；本场景判的是思考**文本**在场，因此要求展开——若默认折叠导致
  AX 读不到正文，判据会红；届时按截图复核（`shot: 03-收口`）。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；本场景不写 vault（无写工具调用）。
- 耗时主要是一次 12s 的 mock 延迟。
