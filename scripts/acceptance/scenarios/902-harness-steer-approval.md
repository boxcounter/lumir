---
# change add-harness-steer-message-dec06（tasks §3.1 第 3 条）：等待批准中注入。
#
# 判据：批准卡保持待决（注入 MUST NOT 碰批准闸），消息进收件箱；批准决策之后的下一个轮首
# 消费——注入项进第二条 llm_request，带 lumir_steer_injected。批准闸的语义（采纳 ⇒ 越界动作
# vault_delete 执行）在 ask 档下成立，本场景只在此之上叠加「待批期间可注入」。
# （原先用 read_only 档让 vault_patch 进闸；新口径下 vault_patch 属免审层、没有闸，改用越界动作 vault_delete。）
id: "902-harness-steer-approval"
item: 902
tier: full
title: 等待批准中注入：批准卡保持待决，决策后的下一轮首注入同一轮
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-steer-approval.json"
    web_access:
      enabled: false
# ask 档：越界动作 vault_delete 直接进人的批准卡（change replace-permission-modes-with-review-tiers-dec12）。
policy:
  tier: ask
seed:
  registry:
    - { id: acc-steer902, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-steer902:
      panes:
        - { tabs: [harness-note.md], active: harness-note.md }
      ratio: 0.5
      harnessPane: true
steps:
  - name: 造待删的合成草稿
    do: vaultWrite
    file: notes/steer902.md
    content: "STEER902-DRAFT\n"
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: 记下待删草稿的基线
    do: record
    as: before
    file: notes/steer902.md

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
    target: { role: AXTextArea, name: "问点什么|q902-ORIG" }
    text: "q902-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 等批准闸出现（ask 档：vault_delete 逐个问，循环挂起）
    do: waitFor
    waitFor:
      has: ["要执行这次 vault_delete 调用吗？"]
    timeoutMs: 20000
    expect:
      - label: 批准闸在场（D415 按工具名的回落问句）
        ax: { has: "要执行这次 vault_delete 调用吗？" }
      - label: 待决工具行尾注「等待批准」（D416）
        ax: { has: "等待批准" }
      - shot: 02-批准闸

  - name: 待批期间输入 steer 并 Enter（会话仍 busy ⇒ 走 harness_steer）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q902-STEER" }
    text: "q902-STEER"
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
      - label: 批准卡**保持待决**（注入 MUST NOT 碰批准闸）
        ax: { has: "要执行这次 vault_delete 调用吗？" }
      - label: 待决工具行尾注仍在
        ax: { has: "等待批准" }
      - label: 闸悬停期间草稿还在、逐字节不变（未采纳不执行）
        file: { path: notes/steer902.md, unchangedSince: before }
      - shot: 03-待批注入

  - name: 点击采纳
    do: click
    target: { role: AXButton, name: "^采纳$" }

  - name: 等本轮收口
    do: waitFor
    waitFor:
      has: ["STEER902 第二行处理完了。"]
    timeoutMs: 60000
    expect:
      - label: 采纳后删除执行（批准闸语义不变：草稿进废纸篓）
        file: { path: notes/steer902.md, exists: false }
      - label: 注入项作为用户气泡留在 transcript
        ax: { has: "q902-STEER" }
      - label: 待注入 meta 行已退场
        ax: { not: "待注入 · 下一轮开始前送达" }
      - label: 本轮不产生抢占 / 停止事件
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_steer_interrupted"' }
      - label: 注入项带「运行中注入」机器字段
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"lumir_steer_injected":true' }
      - label: 注入项进第二条 llm_request（批准决策之后的轮首）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_request".*"type":"function_call".*q902-STEER/' }
      - shot: 04-收口
---

# 902-harness-steer-approval —— 等待批准中注入（change add-harness-steer-message-dec06）

## 本场景在验什么

1. **批准卡保持待决**：待批期间发 steer，卡片与「等待批准」尾注都在，磁盘逐字节不变
   （未采纳不落盘）。
2. **决策后的下一个轮首消费**：采纳之后工具执行完、`flush_call_items` 之后才是轮首，
   注入项进第二条 `llm_request`。
3. **批准闸语义不变**：采纳 ⇒ 越界动作执行（`ask` 档下的 `vault_delete`）。

## 为什么待批期间写会话是安全的

后端读数（`src-tauri/src/harness/run.rs:648`）：待批期间会话仍 busy，但**等待线程不持会话锁**，
因此 `harness_steer` 的 `with_session` 短临界区写入不会被挡。本场景是真机侧的正面确认。

## 断言口径

- **批准卡保持待决**：`ax.has "要执行这次 vault_delete 调用吗？"` + `ax.has "等待批准"` 在注入之后仍在场——
  注入 MUST NOT 把卡片撤下或代为决策。
- **注入进第二条请求**：第一条 `llm_request` 在批准闸挂起之前已发出，必然不含 `q902-STEER`；
  单行正则因此只可能命中第二条。

## 已知边界（如实登记）

- **不判「批准卡上的补充说明」形态**：裁决点 2 取默认（消息进收件箱、批准卡保持待决），
  不把消息当作批准卡的补充说明一并回送。
- **档位必须是 `ask`**（front-matter `policy.tier`）：默认的审查代批档会先把 `vault_delete` 交审查模型，
  不是人的批准闸；`vault_patch` 属免审层，任何档位都没有闸。

## 环境与副作用

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；**本场景写 vault**（经废纸篓删除合成草稿 `notes/steer902.md`），
  只改合成 vault，真实 vault 只读。
