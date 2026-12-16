---
id: "994-harness-multisession-dec16"
item: 994
tier: full
title: 同 vault 多会话：A 待批时切到新会话 B 不报 busy、入口条只数非当前、点入口回 A 采纳、列表呈待批
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-multisession.json"
    web_access:
      enabled: false
policy:
  tier: ask
steps:
  - name: 造一份待删的合成草稿
    do: vaultWrite
    file: notes/ms1.md
    content: "MSES-DRAFT\n"
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现
        ax: { has: "分隔条" }
  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: 会话 A：提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|alpha-msess" }
    text: "alpha-msess"
  - name: 发送
    do: key
    key: enter
  - name: 等 A 的批准卡
    do: waitFor
    waitFor:
      has: ["要执行这次 vault_delete 调用吗？"]
    timeoutMs: 30000
    expect:
      - label: A 待批（当前会话自己的待批不进入口条）
        ax: { not: "个会话等你" }
      - shot: 01-A待批

  - name: A 待批中点「新会话」（旧实现：harness_busy 错误行，切不过去）
    do: click
    target: { role: AXButton, name: "新会话" }
    expect:
      - label: 没有「对话正在处理中」错误行
        ax: { not: "对话正在处理中" }
      - label: B 是空会话：A 的批准卡不在 B 的 transcript 里
        ax: { not: "要执行这次 vault_delete 调用吗？" }
      - label: 入口条只数非当前的待批会话（A）
        ax: { has: "1 个会话等你" }
      - shot: 02-B空会话与入口条

  - name: 会话 B：提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|beta-msess" }
    text: "beta-msess"
  - name: 发送（B 与 A 并行：不同会话互不 busy）
    do: key
    key: enter
  - name: 等 B 自己的批准卡
    do: waitFor
    waitFor:
      has: ["要执行这次 vault_delete 调用吗？"]
    timeoutMs: 30000
    expect:
      - label: B 的待批属于当前会话，入口条仍只数 A
        ax: { has: "1 个会话等你" }
      - label: A 的用户气泡不在 B 里
        ax: { not: "alpha-msess" }
      - shot: 03-B待批

  - name: 点入口条：切回 A 并定位批准卡
    do: click
    target: { role: AXButton, name: "个会话等你" }
    expect:
      - label: 回到 A：A 的气泡在场、B 的气泡不在
        ax: { has: "alpha-msess" }
      - label: B 的用户气泡不在 A 里
        ax: { not: "beta-msess" }
      - label: A 的批准卡在场
        ax: { has: "要执行这次 vault_delete 调用吗？" }
      - shot: 04-回到A

  - name: 在 A 采纳
    do: click
    target: { role: AXButton, name: "^采纳$" }
  - name: A 继续跑完（后台期间没被中断）
    do: waitFor
    waitFor:
      has: ["MSES-02 草稿已处理，本会话收尾。"]
    timeoutMs: 30000
    expect:
      - label: A 收尾正文上屏
        ax: { has: "MSES-02 草稿已处理，本会话收尾。" }
      - shot: 05-A收尾

  - name: 打开会话浮层（⌘⇧H）
    do: keys
    keys: ["cmd+shift+h"]
    expect:
      - label: 浮层里 B 呈待批读数（形状 + 文字）
        ax: { has: "待批 1" }
      - shot: 06-会话列表
---

# 994-harness-multisession-dec16 —— 同 vault 多会话并行

## 本场景在验什么

change `harness-multisession-dec16`：会话 A 待批时切到新会话 B 不再得到 `harness_busy`；批准卡只在所属
会话渲染；「N 个会话等你」只数非当前的待批会话；点入口条切回 A 并定位批准卡；A 在后台期间保持待批、
采纳后继续跑完；会话列表按行呈现状态读数。mock 脚本的游标是**会话级**的：B 的首轮同样吃到第一条
（带 vault_delete 的）响应，因此两个会话各有一张待批卡。列表的几何 / 配色 / eink 靠 `tests/visual`
的结构断言守护，观感归 Alex。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；`vault_delete` 只移入系统废纸篓的合成草稿。
- 未覆盖（写在这里不假装验过）：系统通知（真机授权不在套件内）、并发上限排队（mock 无法并行占用名额，
  由 Rust 单测 `turn_gate_tests` 守）、写冲突块（由 `tools.rs` 单测守）。
