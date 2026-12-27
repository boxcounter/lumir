---
id: "71-harness-tool-loop-read"
item: 71
tier: core
title: Harness ② 工具循环：vault_read 读文件并回答（change add-harness-probe，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-read.json"
    # 本场景不验证 Web；显式关闭以固定工具面（阶段5回扫）。
    web_access:
      enabled: false
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 输入提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|readit" }
    text: "readit"
  - name: 发送
    do: key
    key: enter

  - name: 等工具循环跑完（vault_read → 回送 → 最终回答）
    do: waitFor
    waitFor:
      has: ["HNL 读完了：阿尔法行在，贝塔行在，伽马行在。"]
    expect:
      - label: 工具行带人话化参数（M406 三段式：名徽章 + 参数——vault_read 上屏路径，JSON 原文不上屏）
        # change harness-path-link 起路径渲染为独立 AXButton chip：名徽章与路径分属两行 AX 节点，
        # `/vault_read\s*harness-note\.md/` 因此恒不命中（M708 实测，产品行为正常——AX 与 JSONL
        # 都证明工具执行）。判据改为「名徽章行的下一行即该路径 chip」，仍钉两者同属一条工具行。
        ax: { has: '/vault_read"\n[^\n]*AXButton \(harness-note\.md\)/' }
      - label: 参数摘要的 JSON 原文不上屏（人话化取代摘要原文；区分度锚——旧形态必带这段 JSON）
        ax: { not: '{"path":"harness-note.md"}' }
      - label: 最终回答渲染
        ax: { has: &answer "HNL 读完了：阿尔法行在，贝塔行在，伽马行在。" }
      - label: 读类工具默认 allow——全程没有批准闸（负向断言的正观测 = 上面两条）
        ax: { not: "要修改这个文件吗？" }
      - label: 读类工具默认 allow——命令类闸问句也不在场（D340）
        ax: { not: "要运行这条命令吗？" }
      - label: 面板只显示一次读取工具行
        ax: { count: { pattern: '/AXStaticText = "vault_read"/', exact: 1 } }
      - label: 本次读取按同一调用编号和路径完整回送，之后才有最终回答
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: vault_read
            has: { ok: true, path: harness-note.md, truncated: false }
            singleRead: { callId: call_1, afterAbort: false, answer: *answer }
      - shot: 01-工具循环完成
---

spec 判据（harness「工具循环 · 多轮工具往返」+「权限机制 · 默认分层生效」的读侧）：
模型返回 vault_read 调用 → 系统执行读取 → 内容回送 → 继续生成最终回答；面板可见
「调用了什么工具、带了什么参数」（M406 起工具行是「名徽章 + 人话化参数」的三段式——
vault_read 上屏提取出的路径，参数 JSON 原文不上屏；人话化判据本体在
tests/unit/harness-restore.test.ts 的 humanizeToolArgs 系）；读类工具默认 allow 不进
批准闸。工具循环的两段响应都编在 harness-mock-read.json 里（mock 每次发送从头弹脚本，
一个场景只发一次问）。

## 判据修正（M708，2026-10-24）

change `harness-path-link` 起，工具行的路径参数渲染为独立 `AXButton` chip（读屏名
`harness-note.md`），名徽章文本节点与路径 chip 分属两行 AX 节点——旧判据
`/vault_read\s*harness-note\.md/` 因此恒不命中（M708 实跑：产品行为正常，AX 里徽章与 chip
都在，JSONL 证明工具执行）。判据改为「名徽章行的下一行即该路径 chip」，仍钉两者同属一条
工具行；JSON 原文不上屏的区分度锚不变。同一陈旧形态在 103 / 104-thinking 与 201
（负向断言，静默假绿）仍在，归 finding 收口。
