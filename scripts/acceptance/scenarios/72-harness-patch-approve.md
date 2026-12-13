---
id: "72-harness-patch-approve"
item: 72
tier: core
title: Harness ③ 免审 vault_patch：无批准卡直接落盘、只换命中段（未触及部分逐字节不变）、打开中会话同步、JSONL 留痕（change add-harness-probe；change replace-permission-modes-with-review-tiers-dec12 起 vault_patch 属免审层，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-patch.json"
    # 本场景不验证 Web；显式关闭以固定工具面（阶段5回扫）。
    web_access:
      enabled: false
# 不写 policy:——出厂档（审查代批 + 严格沙箱）。vault_patch 在任何档位都是免审层（design §1 层 5），
# 本场景在出厂档下判「没有批准闸 + 落盘精确」。
steps:
  - name: 记下 patch 前的磁盘基线（sha256 + mtime）
    do: record
    as: before
    file: harness-note.md

  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 抢前台（后台注入整批丢键/错键会显著加剧——REVIEW.md 「键盘注入丢键」条）
    do: focusWindow
    retries: 4

  - name: 输入提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|patchit" }
    text: "patchit"
  - name: 发送
    do: key
    key: enter

  - name: 等循环收尾（patch 直接执行 + 最终回答；全程没有批准闸可点）
    do: waitFor
    waitFor:
      has: ["第二行处理完了。"]
    timeoutMs: 40000
    expect:
      - label: 没有批准闸（问句不出现——vault_patch 免审层）
        ax: { not: "要修改这个文件吗？" }
      - label: 没有待决尾注「等待批准」
        ax: { not: "等待批准" }
      - label: 工具行是已完成的单行（名徽章 + 参数全文），不是「已采纳」终态（没有人的决策）
        ax: { has: '/vault_patch[\s\S]{0,200}?harness-note\.md/' }
      - label: 没有「已采纳」终态词（没有批准动作）
        ax: { not: "已采纳" }

  - name: 等打开中会话经 watch → 外部变更分流同步（留一拍再读）
    do: sleep
    ms: 1500
  - name: 界面落定
    do: settle
    expect:
      - label: 打开中的编辑器会话已同步到新内容
        editor: { has: "HNL-BETA 第二行，patch 已落盘。" }
      - label: 编辑器里旧文本已不在
        editor: { not: "等待 patch" }
      - label: 落盘内容 = 只换命中段、未触及部分逐字节不变（三行连续块整体断言）
        file: { path: harness-note.md, has: "HNL-ALPHA 第一行。\nHNL-BETA 第二行，patch 已落盘。\nHNL-GAMMA 第三行，不动。" }
      - label: 磁盘确实变了（与基线对比）
        file: { path: harness-note.md, changedSince: before }
      - label: JSONL 记下这次工具调用（wire 口径：llm_response 的 tool_calls）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/^.*"kind":"llm_response".*"id":"call_p1","name":"vault_patch".*$/' }
      - label: 全程没有人的批准决定（approval sidecar 不存在：免审层不进闸）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"decision":"(approved|rejected)"/' }
      - label: 全程没有审查调用（免审层不交审查模型）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"kind":"review"/' }
      - shot: 01-免审patch落盘后
---

spec 判据（harness「权限判定流程」层 5 + fs-io「局部 patch 写入」）：
**免审层**：`vault_patch` / `vault_create` / `vault_move` 在任何审批档位都直接执行，不进批准闸、不交审查模型。
落盘按口径：old_string 唯一命中替换、未触及部分不变（三行连续块断言：若未触及部分被动过，连续块必然断开）；
被 patch 文件有打开中的编辑器会话，经既有 watch → 会话刷新通路同步（编辑器从开头就开着 harness-note.md，
且全程未手动编辑 = clean 会话，外部变更自动重载）；wire 留存记下工具调用。

本场景原是 patch **批准闸**的判据（采纳 / 拒绝 / 决策后收敛）。change replace-permission-modes-with-review-tiers-dec12
让 `vault_patch` 不再进闸后，批准卡部分随旧三档退役（卡片的呈现与收敛由 `m384-harness-approval-decided` 的 chromium
结构场景守，人的批准闸的真机判据在 110 / 151 / 902 / 936），而落盘精确性、编辑器同步与留痕三项依然成立——所以改写保留，
不删。chromium 结构断言同面：tests/visual/scenes/m384-harness-approval-decided.spec.ts。
