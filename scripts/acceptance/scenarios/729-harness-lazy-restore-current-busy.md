---
id: "729-harness-lazy-restore-current-busy"
item: 729
tier: full
title: 处理中切到另一历史会话照常成功：B 成为当前会话、A 后台跑完、无 harness_busy、零新增文件
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-lazy-busy.json"
seed:
  registry:
    - { id: acc-lazy, path: $vault, lastOpenedAt: 1757000002000 }
  harnessSessions:
    - vaultId: acc-lazy
      name: s200000-lazy-b.jsonl
      raw: |
        {"ts":200000,"payload":{"kind":"session_open","session_id":"s200000-lazy-b","vault_root":"$vault","opened_from":"new","provider":"mock","model":"mock-model","thinking":"high","system":"S","assembly":[]}}
        {"ts":200001,"payload":{"kind":"llm_request","request":{"system":"S","messages":[{"role":"user","content":[{"type":"input_text","text":"乙问题"}]}]}}}
        {"ts":200002,"payload":{"kind":"llm_response","text":"乙回答"}}
        {"ts":200003,"payload":{"kind":"session_title","title":"查看乙","decision":"initial","reason":"first-turn"}}
        {"ts":200004,"payload":{"kind":"subrun","run_id":"run-lazy-b","agent":"research","description":"乙后台任务","status":"completed","model":"mock-model","usage":{"input_tokens":1,"cached_tokens":0,"output_tokens":1}}}
        {"ts":200005,"payload":{"kind":"notice_delivered","run_ids":["run-lazy-b"],"wake_batch":"batch-lazy-b","shown_at":200005}}
steps:
  - name: 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
  - name: 发送首轮建立当前已发布文件
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|BUSY-ONE" }
    text: "BUSY-ONE"
  - name: 发送
    do: key
    key: enter
  - name: 等首轮完成
    do: waitFor
    waitFor:
      has: ["BUSY-BASE"]
    timeoutMs: 30000
  - name: 发送慢第二轮撑开 busy 窗口
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|BUSY-TWO" }
    text: "BUSY-TWO"
  - name: 发送
    do: key
    key: enter
  - name: 等 busy 出现
    do: waitFor
    waitFor:
      has: ["/AXButton \\(停止\\)/"]
    timeoutMs: 10000
  - name: busy 下打开历史浮层
    do: click
    target: { role: AXPopUpButton, name: "BUSY-ONE" }
  - name: 等 B 的历史行出现
    do: waitFor
    waitFor:
      has: ["/AXMenuItem \\(查看乙/"]
    timeoutMs: 15000
  - name: 点击当前会话行 A（busy 下 switched=false 零副作用）
    do: clickInNode
    target: { role: AXMenuItem, name: "BUSY-ONE" }
    expect:
      - label: 当前会话仍是 A（会话钮仍读「BUSY-ONE」）
        ax: { has: "/AXPopUpButton \\(BUSY-ONE\\)/" }
      - label: 点当前行零新增文件（仍只有 A、B 两份 JSONL）
        glob: { dir: "env:harness/sessions", pattern: "\\.jsonl$", exact: 2 }
      - label: A 的第二轮仍在途（停止钮在场，点击没有打断它）
        ax: { has: "/AXButton \\(停止\\)/" }
  - name: 再开历史浮层（点行即收浮层）
    do: click
    target: { role: AXPopUpButton, name: "BUSY-ONE" }
  - name: 等 B 的历史行再次出现
    do: waitFor
    waitFor:
      has: ["/AXMenuItem \\(查看乙/"]
    timeoutMs: 15000
    expect:
      - label: B 的点击仍落在 busy 窗口内（停止钮在场；窗口外切到 B 同样成功，判不出「处理中」这一半）
        ax: { has: "/AXButton \\(停止\\)/" }
  - name: 点击另一历史 B（处理中照常切换，不返回 harness_busy）
    do: clickInNode
    target: { role: AXMenuItem, name: "查看乙" }
  - name: 等 B 成为当前会话
    do: waitFor
    waitFor:
      has: ["/AXPopUpButton \\(查看乙\\)/", "乙回答"]
    timeoutMs: 15000
    expect:
      - label: B 成为当前会话（会话钮读「查看乙」）
        ax: { has: "/AXPopUpButton \\(查看乙\\)/" }
      - label: B 的 transcript 已重建
        ax: { has: "乙回答" }
      - label: A 的旧 transcript 已替换（后台会话的事件不上屏）
        ax: { not: "BUSY-BASE" }
      - label: 切换没有 busy 错误行（跨会话不返回 harness_busy）
        ax: { not: "对话正在处理中" }
      - label: 切换零新增文件
        glob: { dir: "env:harness/sessions", pattern: "\\.jsonl$", exact: 2 }
      - shot: 01-busy切到B
  - name: 等 A 在后台跑完（B 仍是当前会话）
    do: waitForFile
    waitForFile: { path: "env:harness/sessions/*/*.jsonl", has: "BUSY-SLOW" }
    timeoutMs: 30000
    expect:
      - label: A 的第二轮在后台跑完并落盘（切走没有中断它）
        file: { path: "env:harness/sessions/*/*.jsonl", has: "BUSY-SLOW" }
      - label: 后台跑完期间 B 仍是当前会话
        ax: { has: "/AXPopUpButton \\(查看乙\\)/" }
      - label: 全程没有 busy 错误行
        ax: { not: "对话正在处理中" }
      - label: 仍零新增文件
        glob: { dir: "env:harness/sessions", pattern: "\\.jsonl$", exact: 2 }
      - shot: 02-A后台跑完
---

# 729 —— 处理中点当前会话行与另一历史会话

第二条 mock 响应延迟 12 秒，撑开一个稳定的「处理中」窗口。busy 期间在会话浮层里先点**当前**会话行 A，
再点另一份历史会话 B——spec「处理中切到另一历史会话照常成功」的两个 WHEN 都在本场景：

- 点当前行 A：`switched=false` 且零副作用。可观测判据三条：会话钮仍读「BUSY-ONE」（当前会话仍是 A）、
  会话目录仍只有 A、B 两份 JSONL（零新增）、停止钮仍在场（A 的第二轮没有被点击打断）。
- 点另一历史 B：B **照常**成为当前会话，MUST NOT 返回 `harness_busy`；A 转为后台继续跑，第二轮的回答
  在后台落盘（A 的会话文件里出现 `BUSY-SLOW`），全程零新增文件。

历史口径（2026-12-09 之前）：busy 下切另一历史被拒，界面出现「对话正在处理中」。2026-12-16 的多会话
spec 改成「切走不中断、跨会话不返回 `harness_busy`」（`openspec/specs/harness/spec.md` 的「处理中切到另一
历史会话照常成功」与「同一 vault 内多会话并行」两条），本场景随之改写。

## 已知边界

- 点任何一行都会收起浮层（`src/harness-panel.ts` 的行点击处理先 `setSessPop(false)` 再 `resumeSession`），
  所以点完当前行后要重开一次浮层、等 B 的行重新出现，再点 B。
- busy 窗口只有 12 秒（fixture `harness-mock-lazy-busy.json` 的 `delay_ms`）。当前行那一步的「停止钮在场」
  把「点当前行时 A 确实在处理中」钉成机器判据；B 的点击若落在窗口之外，B 那一段就不再是在 busy 下验的。
- A 在后台跑完的判据读的是 A 的会话文件（`env:harness/sessions/*/*.jsonl` 取 mtime 最新一份，A 是本场
  唯一被写入的文件）：切走期间 A 没有被中断 ⇒ 第二轮的 `llm_response` 照常落盘。
