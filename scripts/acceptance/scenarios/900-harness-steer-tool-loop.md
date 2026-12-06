---
# change add-harness-steer-message-dec06（tasks §3.1 第 1 条）：工具循环中注入。
#
# 判据分三层：
# 1. 可见面：发出后立刻出现「待注入 · 下一轮开始前送达」（D1132），与已被模型读到的普通用户气泡区分；
# 2. 上下文面：注入项进**第二条** llm_request（第一条里必然没有——注入点在轮首），且带机器字段
#    `lumir_steer_injected`（来源 MUST NOT 由正文文本推断）；
# 3. 项序面：注入项排在全部 `function_call` / `function_call_output` **之后**；负向断言——
#    任何一条 llm_request 里注入文本都 MUST NOT 出现在某个 `function_call` 之前
#    （交错即被 provider 以 400 拒绝）。
id: "900-harness-steer-tool-loop"
item: 900
tier: core
title: 工具循环中注入：消息在下一轮首进入模型，排在全部调用项之后，本轮不产生中断
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-steer-tool-loop.json"
    web_access:
      enabled: false
seed:
  registry:
    - { id: acc-steer900, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-steer900:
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
      - label: 空闲态：发送钮在场（D329）
        ax: { has: "/AXButton \\(发送\\)/" }
      - label: 空闲态没有停止钮（零像素占位）
        ax: { not: "/AXButton \\(停止\\)/" }

  - name: 抢前台（逐键注入需要 key window）
    do: focusWindow
    retries: 4

  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q900-ORIG" }
    text: "q900-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 等处理中相位（工具轮往返在途：mock 的 delay_ms=12000）
    do: waitFor
    waitFor:
      has: ["/AXButton \\(停止\\)/"]
    timeoutMs: 20000
    expect:
      - label: 处理中：停止钮在场（D378）
        ax: { has: "/AXButton \\(停止\\)/" }
      - label: 发送钮**仍在场**且仍可点（处理中发 steer，不再翻成停止态）
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 在途输入 steer 并 Enter（相位 running ⇒ 走 harness_steer）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q900-STEER" }
    text: "q900-STEER"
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
      - label: 撤回入口的读屏名在场（D1133）
        ax: { has: "/AXButton \\(撤回这条待注入的消息\\)/" }
      - shot: 02-待注入

  - name: 等本轮收口（第二轮读完后 done）
    do: waitFor
    waitFor:
      has: ["STEER900 读完了。"]
    timeoutMs: 60000
    expect:
      - label: 注入项作为用户气泡留在 transcript
        ax: { has: "q900-STEER" }
      - label: 待注入 meta 行已退场（已被轮首消费）
        ax: { not: "待注入 · 下一轮开始前送达" }
      - label: 本轮不产生中断事件
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_steer_interrupted"' }
      - label: 本轮不产生用户停止事件
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_aborted"' }
      - label: 注入项带「运行中注入」机器字段（来源不由正文推断）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"lumir_steer_injected":true' }
      - label: 注入项进第二条 llm_request，且排在全部 function_call_output 之后
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_request".*"type":"function_call_output".*q900-STEER/' }
      - label: 负向：任何 llm_request 里注入文本都不得出现在某个 function_call 之前（项序禁区）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"kind":"llm_request".*q900-STEER.*"type":"function_call",/' }
      - shot: 03-收口
---

# 900-harness-steer-tool-loop —— 工具循环中注入（change add-harness-steer-message-dec06）

## 本场景在验什么

1. **待注入可见态**：运行中发出的消息立刻以「待注入 · 下一轮开始前送达」（D1132）上屏，
   与已被模型读到的普通用户气泡区分；撤回入口（读屏名 D1133）在场。
2. **注入点 = 下一个轮首**：注入项进**第二条** `llm_request`（第一条在 steer 到达之前已发出，
   必然没有它），带机器字段 `lumir_steer_injected`。
3. **项序合同**：注入项排在全部 `function_call` / `function_call_output` 之后；
   负向断言——任何一条 `llm_request` 里注入文本都 MUST NOT 出现在某个 `function_call` 之前
   （交错即被 provider 以 400 拒绝，M360 真 API 实测）。
4. **不中断**：本轮既没有 `turn_steer_interrupted`（抢占）也没有 `turn_aborted`（用户停止）。

## 为什么发送窗口用 `delay_ms`

mock 的 `delay_ms` 让 `complete()` 阻塞式睡满 12 秒——这段时间是「工具轮往返在途」，
也是唯一稳定的「处理中」窗口（`execute_calls` 在 mock 下是瞬时的，无法可靠卡住）。
**`delay_ms` 不可中断、期间不轮询 `StreamSink::aborted`**，因此这段时间到达的 steer
不会被流式抢占收掉，只会进收件箱等轮首——这正是本场景要验的「轮首注入」路径。
「流式期间到达 ⇒ 抢占」由场景 904 覆盖。

## 断言口径

- **待注入 meta 行**：`ax.has "待注入 · 下一轮开始前送达"`（D1132）——只在待注入气泡上出现一次，
  是「消息已进收件箱、还没被模型读到」的正观测。
- **项序**：`file.has` 用单行正则（`matcher()` 对 `/…/` 形态加 `m` flag，`.` 不跨行）——
  `"kind":"llm_request".*"type":"function_call_output".*q900-STEER` 只可能命中第二条请求
  （第一条没有 `function_call_output`），因此它同时钉住「进的是第二条」与「排在输出项之后」。
- **负向**：`"type":"function_call",`（带尾逗号）只匹配调用项、不匹配 `function_call_output`，
  避免子串误命中。

## 已知边界（如实登记）

- **不在 `execute_calls` 期间发**：mock 的工具执行是瞬时的，本场景的发送窗口是往返在途
  （`delay_ms`）。判据是项序合同本身——它对「steer 在往返在途到达」与「在 execute_calls 期间到达」
  是同一条（都等 `flush_call_items` 之后的轮首），因此本场景验的就是那条保证。
- **注入不增加轮次计数**：本场景不判 `rounds`（留存里没有可直接读的轮次计数），该口径由 Rust 单测
  `steer_consumed_at_round_head_lands_after_every_call_item` 覆盖。
- **脉冲环 / 描边 / glyph 像素**：归视觉层（`tests/visual`）与截图证据，AX 只判可访问名与在场性。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；只读 `harness-note.md`
  （`vault_read`），不写 vault。JSONL 留存落在隔离配置目录的 `sessions/` 下。
- 本场景耗时主要是一次 12s 的 mock 延迟；`caffeinate` 包住整批以免休眠漂窗。
