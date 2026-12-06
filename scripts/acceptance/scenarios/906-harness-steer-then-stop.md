---
# change add-harness-steer-message-dec06（tasks §3.1 第 7 条）：注入后停止。
#
# 判据：停止语义不变（aborted 终态、已产出保留并标「已停止」、turn_aborted 落盘）；收件箱里的
# steer 项按 §2.5 收口——收口后以它自动起新一轮，注入项进新轮次的 llm_request。
id: "906-harness-steer-then-stop"
item: 906
tier: full
title: 注入后停止：停止语义不变（已停止标注 + turn_aborted），收件箱项在收口后自动起新一轮
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-steer-then-stop.json"
    web_access:
      enabled: false
seed:
  registry:
    - { id: acc-steer906, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-steer906:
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
    target: { role: AXTextArea, name: "问点什么|q906-ORIG" }
    text: "q906-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 等处理中相位（工具轮往返在途：mock 的 delay_ms=14000）
    do: waitFor
    waitFor:
      has: ["/AXButton \\(停止\\)/"]
    timeoutMs: 20000

  - name: 在途输入 steer 并 Enter（先进收件箱）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q906-STEER" }
    text: "q906-STEER"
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

  - name: 注入之后点停止——停止语义不变
    do: click
    target: { role: AXButton, name: "^停止$" }

  - name: 等中断收口
    do: waitFor
    waitFor:
      has: ["已停止"]
    timeoutMs: 60000
    expect:
      - label: 中断标注「已停止」在场（D383）
        ax: { has: "已停止" }
      - label: 已产出内容保留
        ax: { has: "STEER906-KEEP" }
      - label: JSONL 记下中断事件
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"turn_aborted"' }
      - label: 停止期间 steer 不抢占
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_steer_interrupted"' }
      - shot: 03-已停止

  - name: 等收口后自动起的新一轮（§2.5）
    do: waitFor
    waitFor:
      has: ["STEER906 停止后自动起的新一轮。"]
    timeoutMs: 60000
    expect:
      - label: 注入项作为用户气泡留在 transcript
        ax: { has: "q906-STEER" }
      - label: 待注入 meta 行已退场
        ax: { not: "待注入 · 下一轮开始前送达" }
      - label: 注入项带「运行中注入」机器字段
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"lumir_steer_injected":true' }
      - label: 注入项进新轮次的 llm_request
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_request".*q906-STEER/' }
      - shot: 04-新一轮
---

# 906-harness-steer-then-stop —— 注入后停止（change add-harness-steer-message-dec06）

## 本场景在验什么

「注入后停止：停止语义不变，steer 项按 §2.5 收口」：

1. **停止语义不变**：`aborted` 终态、已产出保留并标「已停止」（D383）、`turn_aborted` 落盘。
2. **收件箱项不丢**：收口时收件箱非空 ⇒ 自动起一次普通交互轮，注入项进新轮次的 `llm_request`。
3. **steer 不抢占已停止的轮次**：`abort_requested` 已置时 `steer_preempt()` 恒假，
   因此没有 `turn_steer_interrupted`。

## 与 903 的分工

| 场景 | 顺序 | 验的点 |
|---|---|---|
| 903 | 先停 → 后发 steer | stopping 期间发 steer：不撤销停止 |
| 906 | 先发 steer → 后停 | 注入后停止：停止语义不变 + 收件箱项收口 |

两条都在「收口后自动起新一轮」上收束，但触发顺序不同——903 验「停止不被撤销」，
906 验「停止照常收口且收件箱项不丢」。

## 断言口径

- **`turn_aborted` 在场 + `turn_steer_interrupted` 不在场**：这两条一起钉住「停止优先于 steer」。
- **注入项进新轮次请求**：fixture 的第二条响应只可能由收口转新一轮触发。

## 已知边界（如实登记）

- **不判「注入项是否已消费」**：本场景的 steer 在 `delay_ms` 窗口里进收件箱、从未被轮首消费，
  收口时仍在收件箱——这正是 §2.5 的输入。若实现改成「收口前先 drain」，判据会变；本场景钉的是
  「收口后自动起新一轮」这条用户面合同。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；不写 vault（`vault_read` 只读）。
- 耗时主要是一次 14s 的 mock 延迟 + 新一轮。
