---
# change add-harness-steer-message-dec06（tasks §3.1 第 6 条）：竞态转新一轮。
#
# 判据：消息到达时本轮刚好已结束（或正在收口）⇒ 自动按普通发送转为新一轮，MUST NOT 让用户重发。
# 两条落点都验：收口前到达（收件箱 → §2.5 收口转新一轮）与收口后到达（harness_steer 看到
# !is_busy → started_new_turn）。两者都产出「第二条 llm_request 含注入项」这一读数。
id: "905-harness-steer-race"
item: 905
tier: full
title: 竞态转新一轮：消息到达时本轮已结束，自动按普通发送起新一轮（不要求用户重发）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-steer-race.json"
    web_access:
      enabled: false
seed:
  registry:
    - { id: acc-steer905, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-steer905:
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
    target: { role: AXTextArea, name: "问点什么|q905-ORIG" }
    text: "q905-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 紧接着输入第二条并 Enter（第一轮 delay_ms=2000，落在收口前 / 收口后两种窗口之一）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q905-STEER" }
    text: "q905-STEER"
  - name: 发送第二条
    do: key
    key: enter

  - name: 等自动转的新一轮产出
    do: waitFor
    waitFor:
      has: ["STEER905 自动转的新一轮。"]
    timeoutMs: 60000
    expect:
      - label: 第二条消息作为用户气泡留在 transcript（MUST NOT 让用户重发）
        ax: { has: "q905-STEER" }
      - label: 第一轮正文也在（两轮都在同一会话里）
        ax: { has: "STEER905 第一轮很快结束。" }
      - label: 待注入 meta 行已退场
        ax: { not: "待注入 · 下一轮开始前送达" }
      - label: 没有用户停止事件（不是「停止后重发」）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_aborted"' }
      - label: 没有抢占事件（本场景不验流式抢占）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_steer_interrupted"' }
      - label: 第二条消息进了某一轮 llm_request（收口转新一轮 / started_new_turn 两条落点同读数）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_request".*q905-STEER/' }
      - shot: 02-自动新一轮
---

# 905-harness-steer-race —— 竞态转新一轮（change add-harness-steer-message-dec06）

## 本场景在验什么

「注入请求到达时本轮已结束，SHALL 自动按普通发送转为新一轮，MUST NOT 让用户重发」。

后端有两条落点，本场景**都覆盖**（判据是同一条读数）：

| 到达时刻 | 后端落点 | 用户可见 |
|---|---|---|
| 收口前（会话仍 busy） | 收件箱 → `run_turn_inner` 收口后取走并 `start_turn_steer_batch` | 自动起新一轮 |
| 收口后（会话已 idle） | `harness_steer` 看到 `!is_busy()` → `started_new_turn`（走普通发送路径） | 自动起新一轮 |

两条都产出「第二条 `llm_request` 含 `q905-STEER`」+「transcript 里有这条用户气泡」，
因此本场景的断言对两种窗口都成立——**它验的是「不要求用户重发」这条合同**，不是某个具体窗口。

## 为什么不判「落在哪个窗口」

窗口由 mock 的 `delay_ms: 2000` 与逐键注入耗时共同决定，不可控也不必控：两条落点在后端是
线性化的（同一把会话锁），用户面完全一致。判「具体窗口」会把一条时序猜测写进机器判据。

## 断言口径

- **不要求重发**：`ax.has "q905-STEER"` 在 transcript 里 + `llm_request` 里有它——
  用户没有第二次点击发送。
- **不是「停止后重发」**：`not turn_aborted`（本场景没有任何停止动作）。

## 已知边界（如实登记）

- **前端相位与后端 busy 的错位窗口**：`Finishing` 相位里 `is_busy` 为真而 `in_flight` 为假
  （快照读数相反）。本场景不判这个窗口里的界面相位——它只判「消息进了新一轮」。
- **`started_new_turn` 的前端路径**：发送钮在 idle 相位走 `harnessSend`，因此
  `started_new_turn` 只在前端仍认为 running 时才可能到达；本场景不判回执形态。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；不写 vault。
- 耗时短（2s 延迟 + 新一轮）。
