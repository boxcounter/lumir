---
# change fix-steer-mark-dec08：被抢占的响应**没有可见正文**（只有思考）时的标注口径。
#
# 判据：抢占轮的 output.text 为空 ⇒ steer_consumed 的 has_text=false ⇒ 面板不落
# steer_interrupted 行、transcript 不出现「已按你的消息转向」。live 与快照恢复因此一致
# （恢复路径只为带正文的抢占轮落面板行）。同轮继续照常：注入项进第二条 llm_request。
#
# 区分度：JSONL 必须同时证明「抢占真的发生」与「被抢占响应确实没有正文、只有思考」——
# 否则「没有标注」在没抢到 / 抢到有正文的响应上都恒真。
id: "909-harness-steer-preempt-thinking-only"
item: 909
tier: core
title: 思考中被抢占但无正文：不挂「已按你的消息转向」标注、同轮继续
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-steer-preempt-thinking-only.json"
    web_access:
      enabled: false
seed:
  registry:
    - { id: acc-steer909, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-steer909:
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
    target: { role: AXTextArea, name: "问点什么|q909-ORIG" }
    text: "q909-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 等处理中相位（chunk_delay_ms=10000 的可中断节拍从这里开始）
    do: waitFor
    waitFor:
      has: ["/AXButton \\(停止\\)/"]
    timeoutMs: 20000

  - name: 在途输入 steer 并 Enter
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q909-STEER" }
    text: "q909-STEER"
  - name: 发送 steer
    do: key
    key: enter

  - name: 等同轮继续（第二轮产出；它保证 steer_consumed 已先被前端处理）
    do: waitFor
    waitFor:
      has: ["STEER909 收到你的消息后继续。"]
    timeoutMs: 60000
    expect:
      - label: MUST NOT 挂「已按你的消息转向」标注（抢占轮没有可见正文）
        ax: { not: "已按你的消息转向" }
      - label: MUST NOT 出现旧文案「被你的消息打断」
        ax: { not: "被你的消息打断" }
      - label: MUST NOT 标「已停止」（那是用户主动停止的语义）
        ax: { not: "已停止" }
      - label: 思考块结构在场（已产出内容不回滚；折叠态可接受）
        node: { role: AXButton, name: "^思考过程", present: true }
      - label: 区分度自证——抢占真的发生（JSONL 记 turn_steer_interrupted）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"turn_steer_interrupted"' }
      - label: 区分度自证——被抢占响应确实没有正文、只有思考（text 为空 + thinking 在场）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_response".*"text":"".*"thinking":"STEER909-THINK/' }
      - label: 注入项作为用户气泡留在 transcript
        ax: { has: "q909-STEER" }
      - label: 注入项带「运行中注入」机器字段
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"lumir_steer_injected":true' }
      - label: 注入项进第二条 llm_request（抢占后 continue 进同一轮）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_request".*q909-STEER/' }
      - shot: 02-同轮继续且无标注
---

# 909-harness-steer-preempt-thinking-only —— 思考中被抢占、无正文时不挂标注（change fix-steer-mark-dec08）

## 本场景在验什么

修前现场：live 路径只看 `steer_consumed.preempted === true` 就挂标注，而恢复路径只为**产出了
正文**的抢占轮落面板行——于是只有思考（或只有已完成工具调用）的抢占会在 live 多出一个重载后
消失的标注。本 change 把「被抢占响应是否产出了可见正文」做成事件判别键 `has_text`（与恢复
路径同一个事实：`assistant_text` 是否为空），live 只在 `preempted && has_text` 时挂标注。

1. **不挂标注**：transcript 里 MUST NOT 出现「已按你的消息转向」（新文案）或「被你的消息打断」
   （旧文案），也 MUST NOT 出现「已停止」。
2. **抢占真的发生**：JSONL 记 `turn_steer_interrupted`（否则本场景的空断言恒真）。
3. **抢占轮确实没有正文**：该条 `llm_response` 的 `text` 为空、`thinking` 在场——这是
   `has_text=false` 的留存侧读数。
4. **同轮继续**：注入项带 `lumir_steer_injected` 并进第二条 `llm_request`。

## 为什么等第二轮产出再判「没有标注」

`steer_consumed` 与第二轮的内容事件走同一条前端事件流：第二轮正文上屏时，抢占消费早已处理完，
负向断言因此不是「抢占还没发生」的空过。可选：`has_text=false` 的强行为判据在 Rust 单测
`preempted_thinking_only_response_leaves_no_steer_mark` 与
`preempted_response_after_completed_tools_leaves_no_steer_mark`（后者覆盖「已完成工具行
所在的轮次」形态）。

## 断言口径

- **「没有标注」判 AX 文本**：D1131 是 meta 行文本，AX 可读；新文案「已按你的消息转向」在本
  场景没有任何其他来源，命中即判红。
- **旧文案也判红**：同一条断言钉住「文案已统一替换」，防止旧代码残留。
- **思考块只判结构**：折叠态下 AX 读不到正文（与 901 同口径），正文读数留截图。
- **区分度自证**：`turn_steer_interrupted` + `text:""`/`thinking` 两个留存读数证明
  「抢到了且没有正文」，不是「没抢到」。

## 已知边界

- **不判「重载后」**：重载后的面板行重建不在本场景的驱动面内；判据在 Rust 单测（事件
  `has_text` 与恢复路径落面板行同一事实）与前端单测。
- **不判标注的 DOM 落位**：AX 文本不暴露消息内节点顺序；落位判据在 `tests/visual/scenes/harness-message-action-row-dec16.spec.ts`
  （change move-harness-message-actions-dec16：标注并入消息底部同一操作行，与时间、复制钮同行）。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；不写 vault。
- 耗时主要是一次 10s 的可中断分片节拍（被抢占后提前收口）+ 第二轮。
