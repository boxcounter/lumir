---
# change add-harness-steer-message-dec06（tasks §3.1 第 4 条）：stopping 中注入。
#
# 判据（裁决点 1 默认）：不撤销停止——本轮照常以 aborted 收口（turn_aborted 落盘 + 「已停止」
# 标注），消息留在收件箱；收口后以该消息**自动起新一轮**（MUST NOT 让用户重发）。
id: "903-harness-steer-stopping"
item: 903
tier: full
title: stopping 中注入：不撤销停止、本轮照常收口、收口后以该消息自动起新一轮
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-steer-stopping.json"
    web_access:
      enabled: false
seed:
  registry:
    - { id: acc-steer903, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-steer903:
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
    target: { role: AXTextArea, name: "问点什么|q903-ORIG" }
    text: "q903-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 等处理中相位（mock 的 delay_ms=14000）
    do: waitFor
    waitFor:
      has: ["/AXButton \\(停止\\)/"]
    timeoutMs: 20000

  - name: 点停止——进入 stopping
    do: click
    target: { role: AXButton, name: "^停止$" }
    expect:
      - label: 停止钮禁用（stopping 连点幂等）
        ax: { has: "/AXButton \\(停止\\)/" }
      - label: 发送钮仍可点（stopping 期间发 steer）
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: stopping 期间输入 steer 并 Enter
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q903-STEER" }
    text: "q903-STEER"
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
      - label: 停止**未被撤销**——阶段行仍在停止中（D400）
        ax: { has: "正在停止…" }
      - shot: 02-停止中注入

  - name: 等中断收口（mock 睡满 14s 后 complete 返回，检查点判中断）
    do: waitFor
    waitFor:
      has: ["已停止"]
    timeoutMs: 60000
    expect:
      - label: 中断标注「已停止」在场（D383）
        ax: { has: "已停止" }
      - label: 已产出内容保留（中断是「不再继续」，不是回滚）
        ax: { has: "STEER903-KEEP" }
      - label: JSONL 记下中断事件（turn_aborted sidecar）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"turn_aborted"' }
      - label: stopping 期间的 steer **不抢占**（无 turn_steer_interrupted）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_steer_interrupted"' }
      - shot: 03-已停止

  - name: 等收口后自动起的新一轮（§2.5：收件箱非空 ⇒ 普通交互轮）
    do: waitFor
    waitFor:
      has: ["STEER903 收口后自动起的新一轮。"]
    timeoutMs: 60000
    expect:
      - label: 注入项作为用户气泡留在 transcript（MUST NOT 让用户重发）
        ax: { has: "q903-STEER" }
      - label: 待注入 meta 行已退场
        ax: { not: "待注入 · 下一轮开始前送达" }
      - label: 注入项带「运行中注入」机器字段
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"lumir_steer_injected":true' }
      - shot: 04-新一轮
---

# 903-harness-steer-stopping —— stopping 中注入（change add-harness-steer-message-dec06）

## 本场景在验什么

裁决点 1 的默认（不撤销停止）：

1. **不撤销停止**：stopping 期间发 steer，`abort_requested` 不被清除（阶段行仍读「正在停止…」，
   D400），本轮照常以 `aborted` 收口。
2. **本轮照常收口**：`turn_aborted` 落盘、已产出保留并标「已停止」（D383）。
3. **收口后自动转新一轮**：收件箱非空 ⇒ 复用 `acquire_turn` + `start_turn` 起一次普通交互轮，
   注入项作为用户气泡上屏——MUST NOT 让用户重发。

## 为什么「不撤销停止」是默认

后端读数：`request_abort` 置位中断标志的同时已经把待决批准项发 `Withdrawn` 收回
（`src-tauri/src/harness/session.rs`）；清标志无法把已收回的批准项还回去——「撤销停止」会恢复
一个批准决策已被销毁的轮次。

## 断言口径

- **停止未撤销**：`ax.has "正在停止…"`（D400）在注入之后仍在场；`turn_aborted` 落盘。
- **steer 不抢占**：`abort_requested` 已置时 `steer_preempt()` 恒假，因此没有
  `turn_steer_interrupted`——这是「优先级：abort > steer」的机器读数。
- **自动转新一轮**：fixture 的第二条响应 `STEER903 收口后自动起的新一轮。` 只可能由收口转新一轮
  触发（用户没有再发消息），是「自动起轮」的正观测。

## 已知边界（如实登记）

- **不判「被收回的批准项如何处置」**：本场景没有待批项；「撤销停止」这条备选已被裁决否决。
- **新轮次的相位**：收口转新一轮走 `start_turn_steer_batch`（acquire_turn + 起线程），
  本场景只判它的产出上屏，不判相位跃迁的时序。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；不写 vault。
- 耗时主要是一次 14s 的 mock 延迟 + 新一轮。
