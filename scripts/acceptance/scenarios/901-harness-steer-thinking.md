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
      - label: 思考块**元素**在场（已产出内容不因注入回滚；折叠态可接受——正文读数留截图）
        node: { role: AXButton, name: "^思考过程", present: true }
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
      - label: 注入项进第二条 llm_request——恰好命中 1 行（第一条在 steer 到达前已发出，必然不含它）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          count: { pattern: '/"kind":"llm_request".*q901-STEER/', exact: 1 }
      - label: 区分度自证——会话共 2 条 llm_request（否则「恰好 1 行」无法区分第一条与第二条）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          count: { pattern: '/"kind":"llm_request"/', exact: 2 }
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

- **注入进第二条请求**（真机 2026-12-07 r2 现场修）：原判据带 `"type":"function_call"` 合取项，
  而**本场景的 fixture 两条 response 都没有 tool_calls** ⇒ 任何 `llm_request` 都不可能有
  `function_call` 项（复跑留存全文 `"type":"function_call"` 出现 **0** 次），判据恒红。
  901 是把 900 / 902（有 tool_calls 的 fixture）的判据套到了无工具调用的 fixture 上。
  修法：去掉 `function_call` 合取项，改用 `file.count` **按行计数**——「`llm_request` 行含
  `q901-STEER` 恰好 1 行」+ 自证「会话共 2 条 `llm_request`」。两条合起来即「只命中第二条、
  不命中第一条」，且不依赖字段序。**不改 fixture**（加 tool_call 会把本场景从「thinking 中注入」
  变成另一条路径）。
- **思考块**：`node: { role: AXButton, name: "^思考过程", present: true }`——判**折叠行按钮
  元素在场**（结构），不判思考正文（默认折叠，真机 AX 读不到；口径见「已知边界」）。
  思考分片由解析层即时转发（M369），注入不触碰它。

## 已知边界（如实登记）

- **思考块只判结构、不判正文**：思考块默认折叠（M542 口径，`createThinkingView` 的
  `aria-expanded="false"` + `body.hidden`），真机 AX 读不到折叠的思考正文——判正文会假红。
  因此本场景判**折叠行按钮元素在场**（`node: { role: AXButton, name: "^思考过程" }`，
  live 路径的折叠行文案是 D388「思考过程 · {sec} 秒」、恢复路径是 D468「思考过程」，
  `^思考过程` 两档都命中）；思考正文本身留 `shot: 03-收口` 供人复核。
- **不判思考时长**：读数在前端按分片墙钟差算（`{sec}` 随墙钟漂），AX 判它没有可重复性。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；本场景不写 vault（无写工具调用）。
- 耗时主要是一次 12s 的 mock 延迟。
