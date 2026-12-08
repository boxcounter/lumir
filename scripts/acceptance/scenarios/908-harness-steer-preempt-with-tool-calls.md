---
# change add-harness-steer-message-dec06（tasks §3.1 补一条）：流式期间到达、且该轮响应带 tool call 的抢占。
#
# 覆盖缺口：900 / 901 / 905 用的是不可中断的 mock delay_ms（验「轮首注入」），904 验的是
# 「最后一轮（无 tool call）抢占」。本场景补上「流式期间到达 + 该轮响应带 tool call」这条路径：
# 按实现（Alex 2026-12-06 裁决 (b)），抢占中止流式，该响应里的 tool call **不执行**，但
# **保留调用项**并为每个合成一条**配对**的 function_call_output（无悬空对）。
#
# 判据分五层，每层都有区分度：
# 1. 抢占真的发生在流式期间（fixture 用可中断的 chunk_delay_ms；JSONL 记 turn_steer_interrupted）；
# 2. 该响应的 tool call 不执行（留存里没有任何 ok 为 true 的 function_call_output）；
# 3. 调用项保留 + 配对输出（结构化 jsonlOutput 判，键序无关）+ 项序（值锚定单行正则）；
# 4. 已产出正文保留并标「已按你的消息转向」，MUST NOT 标「已停止」；
# 5. 收件箱项在同一轮内消费（注入项进第二条 llm_request），无 turn_aborted。
id: "908-harness-steer-preempt-with-tool-calls"
item: 908
tier: core
title: 带 tool call 的流式抢占：流式中止、调用项保留并合成配对输出、无悬空对、同轮继续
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
      has: ["已按你的消息转向"]
    timeoutMs: 30000
    expect:
      - label: 半截回答标「已按你的消息转向」（D1131）
        ax: { has: "已按你的消息转向" }
      - label: 已产出正文保留
        ax: { has: "STEER908-PARTIAL" }
      - label: MUST NOT 标「已停止」（那是用户主动停止的语义）
        ax: { not: "已停止" }
      - label: 该响应的 tool call **不执行**——判在留存上：任何 llm_request 里都没有 ok 为 true 的
          function_call_output（合成输出是 ok=false / code=steer_interrupted 的三键 JSON；真正执行成功
          的输出 ok 为 true）。AX 侧读不到 class，MUST NOT 用它判终态（评审 I1）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"kind":"llm_request".*\\?"ok\\?":true/' }
      - label: 未执行的调用有「未执行」标记行（D1134）
        ax: { has: "未执行：被你的消息打断" }
      - label: JSONL 记下抢占事件（turn_steer_interrupted）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"turn_steer_interrupted"' }
      - label: MUST NOT 产生用户停止事件
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_aborted"' }
      - label: 区分度自证——该响应确实带 tool call（否则上面「不执行 / 配对」是空过）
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
      - label: 被抢占的调用**保留调用项 + 配对输出**（Alex 2026-12-06 裁决 (b)）；结构化判据，键序无关——
          `tool` 作用域同时要求该输出项的 call_id 配得上某个 function_call（配不上即 FAIL）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: "vault_read", has: { code: "steer_interrupted" } }
      - label: 配对输出的内容是「未执行」口径
        file: { path: "env:harness/sessions/*/*.jsonl", has: '未执行：被你的消息打断' }
      - label: 项序——调用项在输出项之前、steer 项在其后（值锚定，不假设键序）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"name":"vault_read".*steer_interrupted.*q908-STEER/' }
      - label: 半截回答的标注仍在（终态对账后以留存为准）
        ax: { has: "已按你的消息转向" }
      - shot: 04-同轮继续
---

# 908-harness-steer-preempt-with-tool-calls —— 带 tool call 的流式抢占（change add-harness-steer-message-dec06）

## 本场景在验什么

补上 900 / 901 / 904 / 905 之间那条没被覆盖的路径：**steer 在流式期间到达，而该轮响应带 tool call**。

按实现（design §2.4，Alex 2026-12-06 裁决 (b)）：抢占挂在流式接收路径上——流未收尾时无法预知
响应会不会带 tool call，因此任何一轮的流式期间到达 steer 都会抢占；抢占时该响应里**已完整解析
但尚未执行**的调用**保留调用项**并为每个合成一条**配对**的 `function_call_output`（「未执行：
被你的消息打断」），成组压栈（调用项在前、输出项在后），steer 项在其后——丢弃方案当初的动机
（避免悬空）改由**配对**来满足。本场景把这条钉成机器判据：

1. **抢占真的发生在流式期间**：fixture 用 `chunk_delay_ms`（可中断节拍，每 25ms 问一次
   `StreamSink::aborted`），不是 `delay_ms`（不可中断、不轮询）。
2. **调用不执行**：留存里没有任何 `ok` 为 true 的 `function_call_output`（判在留存上，不判 AX）。
3. **调用项保留 + 配对输出**：`llm_request` 里有 `function_call` 项与同 `call_id` 的
   `function_call_output`（`steer_interrupted` / 「未执行：被你的消息打断」）。
4. **项序合同**：调用项成组在输出项之前，steer 用户项在其后（值锚定单行正则，见「断言口径」）。
5. **可见性**：面板上这些调用带「未执行」标记行（D1134）。
6. **已产出保留 + 标注**：半截正文在 transcript 里，标「已按你的消息转向」（D1131），
   MUST NOT 标「已停止」。
7. **同轮继续**：注入项进第二条 `llm_request`，第二轮产出上屏；无 `turn_aborted`。

**参数不完整的调用**（只流了一半、无法解析成合法 JSON）**不进 `input`**、不产生面板行——
本场景的 fixture 参数完整，因此不触发该分支；判据在 Rust 单测
`preempted_call_with_incomplete_arguments_is_not_recorded`（边界登记见 design §2.4）。

## 断言口径与区分度

- **「不执行」判在留存上，不判 AX**（评审 I1）：`function_call_output.output` 是**字符串化的
  JSON**，落盘时引号被转义（`\"ok\":true`），故正则写 `\\?"ok\\?":true`（可选反斜杠）；
  合成输出的 `ok` 为 false、真正执行成功的输出 `ok` 为 true。AX 快照读不到 class，且 harness 工具行
  的成功态是 `is-done` + ✓ + 参数、**无尾注**——用 AX 文本判终态会恒真、无区分度
  （REVIEW.md「断言等价于子串 / 没有区分度」条）。
- **区分度自证**：`llm_response` 记录里带 `tool_calls`（模型当时回的是什么，如实留存）——
  场景断言它在场，证明「不执行 / 保留调用项 + 配对输出」这几条判据不是空过。
- **结构化判据、键序无关**（真机 2026-12-07 现场）：落盘项按 serde 的字母序输出键——
  `{"arguments":…,"call_id":…,"name":…,"type":"function_call"}`（`type` 是**最后一个**键，后面直接
  `}`）与 `{"call_id":…,"output":"…steer_interrupted…","type":"function_call_output"}`（正文在
  `type` **之前**）。写死 `"type":"function_call",`（带尾逗号）或「正文在 type 之后」的正则恒不命中。
  因此「保留调用项 + 配对输出」用套件的结构化 JSONL 匹配 `file.jsonlOutput`（`collectToolOutputs`
  解析 `llm_request.messages[]`、按 `call_id` 配对、**解析字符串化的 `output`** 后按字段子集比）。
  该条的 `tool` 作用域同时要求**该输出项的 `call_id` 配得上某个 `function_call`**（配不上即 FAIL）——
  这是「output 方向有配对」。**反方向（每个 `function_call` 都有配对 output）本层判不了**：
  `collectToolOutputs` 只收集 `function_call_output`、从不校验调用项是否都有输出，由 Rust 单测
  `preempted_calls_are_retained_with_paired_not_run_outputs` 的第 ② 条覆盖。
- **项序用值锚定的单行正则判**（评审 L3）：`llm_request.messages[]` 是数组，单行 JSON 里 items
  顺序保序，因此可以用**值锚定**（不假设键序）表达跨 items 的先后——
  `/"name":"vault_read".*steer_interrupted.*q908-STEER/` 同时钉住「调用项在输出项之前」与
  「steer 项在其后」（`matcher()` 对 `/…/` 形态加 `m` flag，`.` 不跨行）。
  **上一版删掉这条判据的理由（「`file` / `jsonlOutput` 无法在不假设键序的前提下表达跨 items 先后」）
  不成立**——恒红的真正原因是旧判据锚在 `"type":"function_call",`（带尾逗号 = 假设 `type` 不是
  最后一个键）与「正文在 type 之后」，而不是「跨 items 先后不可表达」。
  r2 留存实测：基线命中 **1** 行（items 顺序 `user | assistant | function_call | function_call_output | user`）；
  反向必红两条——call 与 output 换序 ⇒ 命中 **0**；steer 前移到 call 之前 ⇒ 命中 **0**。
- **`preempted: true` + `has_text: true` 的可观测后果**：「已按你的消息转向」标注只在
  `steer_consumed` 的 `preempted === true && has_text === true`（或快照
  `status = "steer_interrupted"` 的带正文面板行）时挂上，因此它就是判别键的机器读数。
  `has_text` = 被抢占响应产出了可见正文；本场景的抢占轮有正文，所以为真。

## 已知边界（如实登记）

- **不判「该 tool call 是否曾进入 `llm_response` 之外的任何面」**：留存里 `llm_response.tool_calls`
  如实记录了模型当时回的调用（wire 不可推导的留痕），本场景判的是它**不执行**、且**调用项保留 + 配对输出**。
- **参数不完整的调用不在本场景**：fixture 参数完整；该分支的判据在 Rust 单测（见上）。
- **不判轮次计数**：抢占后 `rounds` 照常 +1（裁决点 4，Alex 2026-12-06 采纳 A）；本场景不判触顶。
- **像素层**：抢占标注复用「已停止」的 meta 行位与样式，只换文案——像素判据在视觉层。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；**不写 vault**（被抢占的 `vault_read` 未执行）。
- 耗时主要是一次 10s 的分片节拍（被抢占后提前收口）+ 第二轮。
