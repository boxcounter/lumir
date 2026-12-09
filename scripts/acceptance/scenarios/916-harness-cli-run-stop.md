---
id: "916-harness-cli-run-stop"
item: 916
tier: full
title: cli_run 停止即时性：长命令在途点停止立即终止整个进程组、回合快速收口、工具行读命令
open: harness-note.md
marker: "HNL-ALPHA"
# 第 1 条响应带正文 + cli_run sleep 30（allow 规则免批准闸）。正文先上屏、随后工具行读 sleep 30——
# 点停止落在 sleep 30 执行期间。时长上界断言 = 点停止后 3 秒内「已停止」上屏且停止钮离场：
#   - 旧实现（忽略 aborted）会等满 30 秒（sleep 退完 + 检查点收口）→ 必超 3 秒上界（区分度自证）；
#   - 新实现 cli_run 循环里 20ms 一问 aborted()、翻真即 killpg 整组 → 亚秒级收口。
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cli-run-stop.json"
    permissions:
      allow: ["cli_run(sleep *)"]
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（分隔条在位）
        ax: { has: "分隔条" }
      - label: 空闲态：发送钮在场
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 输入提问（可打印序列）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|clistop" }
    text: "clistop"
    expect:
      - label: 提问落在 composer 里
        ax: { has: "clistop" }
  - name: 发送
    do: key
    key: enter

  - name: 等正文与 sleep 工具行出现（cli_run 已在途）
    do: waitFor
    waitFor:
      has: ["STOP-CLI 开始执行长命令。", "sleep"]
    timeoutMs: 30000
    expect:
      - label: 正文已上屏（「已停止」标注的落点前提）
        ax: { has: "STOP-CLI 开始执行长命令。" }
      - label: cli_run 工具行在读（sleep 命令本体在场）
        ax: { has: "sleep" }
      - label: 停止钮证明回合仍在途
        node: { role: AXButton, name: "^停止$", present: true }

  - name: 点停止——中断在途 cli_run（harness_abort）
    do: click
    target: { role: AXButton, name: "^停止$" }

  - name: 时长上界：3 秒内收口（「已停止」上屏且停止钮离场）
    do: waitFor
    waitFor:
      has: ["已停止"]
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 3000
    expect:
      - shot: 01-cli-run-停止收口
      - label: 中断标注「已停止」在场（D383，被停止的回合有显式标记）
        ax: { has: "已停止" }
      - label: 工具行仍在读 sleep（命令本体保留，停止不是回滚工具行）
        ax: { has: "sleep" }
      - label: 停止钮已离场（本轮结束）
        ax: { not: "/AXButton \\(停止\\)/" }
      - label: JSONL 记下停止事件（turn_aborted sidecar）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"turn_aborted"' }
---

# 916-harness-cli-run-stop —— cli_run 停止即时性（change fix-cli-run-stop-dec09）

## 本场景在验什么

Alex 2026-12-09 采纳「停止必须终止正在运行的 cli_run」的建议。旧实现里 `cli_run` 忽略 `aborted()`，
长命令（`sleep 30`）进行中点停止要等到 60 秒超时才收口。本场景按真实用户路径走一遍：
发送 → 正文上屏 + `cli_run sleep 30` 在途 → 点停止 → 断言回合**快速**收口（3 秒上界）且工具行标「已停止」。

- **时长上界**：`waitFor has 已停止 + not 停止钮, timeoutMs: 3000` 是「点停止到收口」的上界断言——
  新实现 cli_run 循环 20ms 一问 `aborted()`、翻真即 `killpg` 整组，亚秒级收口；旧实现等满 30 秒（`sleep`
  退完 + 检查点收口），必超 3 秒上界（区分度自证）。
- **工具行读命令**：`ax.has "sleep"` 证明 cli_run 真的执行了（工具行显示命令本体 `sleep 30`），
  停止不是「工具根本没跑」。
- **`turn_aborted` 落盘**：JSONL 记停止 sidecar，与场景 104 同口径。

## 断言口径

- **`allow: ["cli_run(sleep *)"]`**：`sleep` 是未知命令 → 保守归写 → 默认 `vault_write` 档逐个问；
  allow 规则（allow > 默认分层）免掉批准闸，让 `sleep 30` 直接执行——本场景验的是「停止」，不是批准闸。
- **`已停止` 在场**：`ax.has "已停止"` 只在被打断的本轮消息上挂一次（D383），是中断**已发生**的正观测；
  与场景 104 / 727 同口径。正文「STOP-CLI 开始执行长命令。」在场时该标注才挂得上（`mark_last_assistant_stopped`
  只认可见 assistant 行）。
- **反向必红**：旧实现（忽略 aborted）会让回合等满 30 秒，3 秒上界必红；`not 停止钮` 与 JSONL sidecar
  都只在停止路径收口后才成立。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；只发问与停止，不写 vault 文件。
  `sleep 30` 被停止后随进程组被 `killpg` 终止，不留残余 `sleep`（`ps` 清理由 killpg 保证）。
