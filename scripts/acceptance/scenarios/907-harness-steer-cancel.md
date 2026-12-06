---
# change add-harness-steer-message-dec06（tasks §3.1 第 8 条）：收件箱撤回。
#
# 判据三层（每层都有区分度）：
# 1. 显示面：撤回后待注入气泡从 transcript 消失（「待注入 · 下一轮开始前送达」不在场）；
# 2. composer 面：原文回填输入区（AXTextArea 的值里出现该文本）；
# 3. 落盘面：input / 面板 / 留存文件**逐字节不变**——MUST NOT 产生任何文件变化
#    （sha256 + mtime 成对判），且留存里 MUST NOT 出现这条消息的文本。
id: "907-harness-steer-cancel"
item: 907
tier: core
title: 收件箱撤回：气泡消失、原文回填 composer、留存文件逐字节不变
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-steer-cancel.json"
    web_access:
      enabled: false
seed:
  registry:
    - { id: acc-steer907, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-steer907:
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
    target: { role: AXTextArea, name: "问点什么|q907-ORIG" }
    text: "q907-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 等处理中相位（mock 的 delay_ms=14000）
    do: waitFor
    waitFor:
      has: ["/AXButton \\(停止\\)/"]
    timeoutMs: 20000

  - name: 记下撤回前的留存基线（sha256 + mtime；此刻第一条 llm_request 已落盘）
    do: record
    as: jsonl-before
    file: "env:harness/sessions/*/*.jsonl"

  - name: 在途输入 steer 并 Enter
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q907-STEER" }
    text: "q907-STEER"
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
      - label: 撤回入口读屏名在场（D1133）
        ax: { has: "/AXButton \\(撤回这条待注入的消息\\)/" }
      - label: 入队本身不落盘（消费之前只在内存里）
        file: { path: "env:harness/sessions/*/*.jsonl", unchangedSince: jsonl-before, mtimeUnchangedSince: jsonl-before }
      - shot: 02-待注入

  - name: 点撤回（harness_steer_cancel：只从收件箱移除）
    do: click
    target: { role: AXButton, name: "^撤回这条待注入的消息$" }

  - name: 等撤回落地
    do: waitFor
    waitFor:
      not: ["待注入 · 下一轮开始前送达"]
    timeoutMs: 20000
    expect:
      - label: 待注入气泡从显示面消失
        ax: { not: "待注入 · 下一轮开始前送达" }
      - label: 原文回填 composer
        ax: { has: "q907-STEER" }
      - label: 留存文件逐字节不变（sha256）
        file: { path: "env:harness/sessions/*/*.jsonl", unchangedSince: jsonl-before }
      - label: 留存文件 mtime 未推进
        file: { path: "env:harness/sessions/*/*.jsonl", mtimeUnchangedSince: jsonl-before }
      - label: 被撤回的消息从未进入 input / 留存
        file: { path: "env:harness/sessions/*/*.jsonl", not: "q907-STEER" }
      - shot: 03-已撤回

  - name: 等本轮收口（撤回不打断本轮）
    do: waitFor
    waitFor:
      has: ["STEER907 长流占住窗口。"]
    timeoutMs: 60000
    expect:
      - label: 本轮照常收口（撤回 MUST NOT 中断在途轮次）
        ax: { has: "STEER907 长流占住窗口。" }
      - label: 收口时收件箱为空 ⇒ 不自动起新一轮
        file: { path: "env:harness/sessions/*/*.jsonl", not: "q907-STEER" }
      - shot: 04-收口
---

# 907-harness-steer-cancel —— 收件箱撤回（change add-harness-steer-message-dec06）

## 本场景在验什么

「未消费（还在收件箱）的 steer 可撤回，只从收件箱移除，不进 `input`、不触碰撤回守卫」：

1. **显示面**：待注入气泡（含 meta 行与撤回钮）从 transcript 消失。
2. **composer 面**：原文回填输入区（合并口径 `mergeRejectedComposerContent`：原文在前、当前输入在后）。
3. **落盘面**：`input` / 面板 / 留存文件**逐字节不变**——sha256 与 mtime **成对**判
   （README「file 断言」条要求成对用，只判一半就是 REVIEW.md「断言看着有覆盖、实际不判」条）；
   且留存里 MUST NOT 出现这条消息的文本（它从未被消费）。

## 为什么基线在「发送 steer 之前」记

`harness_steer` 的入队只写收件箱——不写 `input` / 面板 / JSONL。因此**入队本身**就该让留存
逐字节不变；把基线记在入队之前，就能同时判「入队不落盘」与「撤回不落盘」两条。

## 断言口径

- **`unchangedSince` + `mtimeUnchangedSince` 成对**：前者判内容、后者判「没有一次空写」。
- **`not: "q907-STEER"`**：整份留存里都没有这条文本——它既没进 `llm_request.messages`，
  也没进任何 sidecar。这是「撤回只从收件箱移除」最强的机器读数。
- **撤回钮点击走 AXPress**（与 882 同款）：钮只在 hover / focus 时显形，AXPress 不依赖指针悬停。

## 已知边界（如实登记）

- **`null` 回执（幂等）**：收件箱里已无该条时 `harness_steer_cancel` 返回 `null`，
  前端按「无事可做」处理（不弹错误、不回填 composer）。本场景只验首次撤回；
  幂等分支由前端单测覆盖（`tests/unit/harness-steer-wiring.test.ts`）。
- **已消费的 steer 不可这样撤回**：撤回目标仍是本轮那条交互用户消息，steer 项随该轮一并移除
  （场景 882 / 887 的既有语义 + 守卫放宽）。本场景只验**未消费**那一段。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；不写 vault。
- 耗时主要是一次 14s 的 mock 延迟。
