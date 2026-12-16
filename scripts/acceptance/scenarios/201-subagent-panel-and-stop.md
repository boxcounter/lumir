---
id: "201-subagent-panel-and-stop"
item: "8.19"
tier: full
title: 子代理 8.19 任务面板可见（WKWebView AX）+ 停止单个 run
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-subagent-panel.json"
steps:
  - name: 写入定义 .lumir/agents/alpha.md
    do: vaultWrite
    file: ".lumir/agents/alpha.md"
    content: |
      ---
      name: alpha
      description: 慢任务甲
      ---
      

  - name: 写入定义 .lumir/agents/beta.md
    do: vaultWrite
    file: ".lumir/agents/beta.md"
    content: |
      ---
      name: beta
      description: 慢任务乙
      ---
      

  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现
        ax: { has: "分隔条" }

  - name: 输入提问并发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|SUBQ" }
    text: "SUBQ"
  - name: 发送
    do: key
    key: enter

  - name: 等进展条标题行给出两个子任务的计数
    do: waitFor
    waitFor:
      has: ["2 子任务"]
    timeoutMs: 20000
    expect:
      - label: 进展条折叠标题行（一个 AXButton）给出子任务计数
        ax: { has: '/AXButton \([^)]*2 子任务\)/' }
      - label: 子运行自己的工具行不进主 transcript（父会话只看见 task 调用）
        ax: { not: '/vault_read\s*harness-note\.md/' }
      - shot: 01-进展条折叠

  - name: 点标题行展开进展条（整行可点）
    do: click
    target: { role: AXButton, name: "2 子任务" }
    expect:
      - label: 两个子任务行各自点名 description
        ax: { has: "/慢任务甲/" }
      - label: 第二行同样在场
        ax: { has: "/慢任务乙/" }
      - shot: 01b-两行运行中

  - name: 展开第一个子任务的详情（目标限定进展条的行：以 description 开头，transcript 指针行以 task 开头）
    do: click
    target: { role: AXButton, name: "^慢任务甲" }
    expect:
      - label: 行内状态词可见（不只靠图例）
        ax: { has: "/运行中/" }
      - label: 详情页脚点名 agent（agent 收进详情，不在行上）
        ax: { has: "/alpha/" }
      - label: 运行中的子任务在详情里提供「停止」（行上不放）
        ax: { has: '/AXButton \(停止该任务\)/' }
      - shot: 02-行详情

  # 用时是**进度读数**：产品只在 `elapsedMs > 0` 时渲染（harness-panel.ts 的 subrunDetailMeta），
  # 而 elapsed 由子运行的进度事件更新——行刚出现时是「模型 mock · 0 步」，没有「用时」。
  # 旧判据在行刚出现那一下就断「步 · 用时」，必然假红（2026-12-09 sweep 的 201 现场：
  # AX 有模型 mock / · / 0 步，无用时）。先等进度到达再断；等不到则超时判红（产品不报进度
  # 时这条仍会红，不是恒真等待）。
  - name: 等子运行的进度读数到达（用时只在 elapsedMs > 0 时渲染）
    do: waitFor
    waitFor:
      # 字段是独立 <span> + 「 · 」文本节点（harness-panel.ts 的 subrunDetailMeta），DSH 驱动不合并相邻静态文本：
      # 只判「用时 N」本身，步数另判；两种驱动形态都命中（评审 r1-delta P1-3）。
      has: ["/用时 ([0-9]+h[0-9]{2}m|[0-9]+m[0-9]{2}s|[0-9]+s)/"]
    timeoutMs: 15000
    expect:
      - label: 行详情给出模型 / 步数 / 用时（轮次只在触顶时作为原因出现）
        ax: { has: "/用时 ([0-9]+h[0-9]{2}m|[0-9]+m[0-9]{2}s|[0-9]+s)/" }
      - label: 行详情给出步数
        ax: { has: "/[0-9]+ 步/" }
      - shot: 02b-行详情带用时

  - name: 停止第一个 run（只停它；任务行停止钮的读屏名是「停止该任务」，与 harness 独立停止钮的「停止」区分）
    do: click
    target: { role: AXButton, name: "^停止该任务$" }

  - name: 等本轮结束
    do: waitFor
    waitFor:
      has: ["SGP-PANEL-PARENT 父会话：本轮结束。"]
    timeoutMs: 30000
    expect:
      - label: 停止后进展条收起（本轮结束且无子任务）
        ax: { not: "/[0-9]+ 子任务/" }
      - shot: 03-停止后

  # 日志断言必须钉住 **agent**（file.jsonl 判据，字段序无关）：只断「有一条 aborted、有一条
  # completed」时，若停止钮点错行停了 beta，两条照样 PASS——那是假绿。alpha 先出、停止钮
  # 命中的是第一行，aborted 必须落在 alpha 上；completed 钉 beta。
  - name: 等两条终态落日志（被停的 run 在下一个检查点收敛）
    do: sleep
    ms: 2000
    expect:
      - label: 被停止的 run 收敛为 aborted（不触发唤醒；被停的必须是 alpha）
        file: { path: "env:logs/*.jsonl", jsonl: { event: subagent_finished, agent: alpha, status: aborted } }
      - label: 另一个 run 照常完成（只停它，不影响兄弟 run；完成的是 beta）
        file: { path: "env:logs/*.jsonl", jsonl: { event: subagent_finished, agent: beta, status: completed } }
---

# 201 —— 8.19 任务面板可见 + 停止单个 run

两个前台 run 并行（各自先做一次 `vault_read`：首响应 `delay_ms: 8000` 撑出可见窗口；**最终
回复也 `delay_ms: 8000`**——「用时」只在第 2 轮开头的进度事件之后才渲染，没有这段延迟时第 2 轮
毫秒级完成、等到达「用时」已无 run 可停（2026-12-09 sweep 的 201 现场 + 评审 r1 P1-2 的推导））。
判据：进展条标题行与两行读数（AX）、子运行工具行不进主 transcript、展开行给出详情与「停止」、
停止**alpha**只让它自己 `aborted` 而**beta** 照常 `completed`（日志断言钉住 agent，字段序无关——
只断「有一条 aborted、有一条 completed」会让「点错行停了 beta」也 PASS）。M822 起行读数为
「状态词 + 用时」，轮次不再当进度读数。
