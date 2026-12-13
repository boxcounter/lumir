---
id: "934-dwh-session-review-tier-dec12"
item: 934
tier: full
title: 数据仓库查询会话形态：review 档下十条 bash -lc 只读查询零次进入批准闸、零次调用审查模型；两条必审写入交审查模型（放行一条 / 拒绝一条）（change replace-permission-modes-with-review-tiers-dec12 tasks 6.2，mock provider + 本地桩）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-dwh-session.json"
    web_access:
      enabled: false
# 档位缺省 review、沙箱缺省 strict；这里只补一条 vault 命令规则：本地桩的写子命令必审（用户自己的远端工具
# 经 permissions_update 追加的同形态规则）。读子命令不命中任何规则。
policy:
  tier: review
  commands:
    - { pattern: "python3 tools/dwh.py insert *", decision: review }
steps:
  - name: 造本地桩（代替真实远端数据仓库 CLI）：query 打印一行合成 JSON，insert 往 vault 里的日志追加一行
    do: vaultWrite
    file: tools/dwh.py
    content: |
      import sys
      if sys.argv[1] == "query":
          print('{"rows":[{"q":"%s","n":1}]}' % sys.argv[2])
      elif sys.argv[1] == "insert":
          open("dwh-writes.log", "a").write(sys.argv[2] + "\n")
          print("INSERTED", sys.argv[2])
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
      - label: 档位 chip 为审查代批（出厂档）
        ax: { has: "审批档位：审查代批（点击切换）" }
  - name: 抢前台（后台注入键盘整批丢键/错键会显著加剧——REVIEW.md「键盘注入丢键」条）
    do: focusWindow
    retries: 4
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|dwh" }
    text: "dwh"
  - name: 发送
    do: key
    key: enter

  - name: 等整轮收尾（十条查询 + 两条写入 + 收尾文本）
    do: waitFor
    waitFor:
      has: ["DWH 会话完成。"]
    timeoutMs: 60000
    expect:
      - label: 十条 bash -lc 只读查询的头一条执行了（桩的输出回送：Q1）
        file: { path: "env:harness/sessions/*/*.jsonl", jsonlOutput: { tool: cli_run, has: { stdout: "{\"rows\":[{\"q\":\"Q1\",\"n\":1}]}\n" } } }
      - label: 十条 bash -lc 只读查询的末一条执行了（桩的输出回送：Q10）
        file: { path: "env:harness/sessions/*/*.jsonl", jsonlOutput: { tool: cli_run, has: { stdout: "{\"rows\":[{\"q\":\"Q10\",\"n\":1}]}\n" } } }
      - label: 全程只有两次审查调用——两条写入各一次，十条只读查询零次（零次进入审查，更不会进批准闸）
        file: { path: "env:harness/sessions/*/*.jsonl", count: { pattern: '/"kind":"review"/', exact: 2 } }
      - label: 第一条写入被审查模型放行
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"decision":"allow"[^\n]*"kind":"review"/' }
      - label: 第二条写入被审查模型拒绝
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"decision":"deny"[^\n]*"kind":"review"/' }
      - label: 全程没有人的批准决定（批准闸零次：approved 与 rejected 的 sidecar 都不存在）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"decision":"(approved|rejected)"/' }
      - label: 批准闸问句没有出现过（待决卡不在场）
        ax: { not: "要运行这条命令吗？" }
      - label: 放行的写入真的执行了（桩的日志有 rowA）
        file: { path: dwh-writes.log, has: "rowA" }
      - label: 被拒的写入没有执行（桩的日志里没有 rowB）
        file: { path: dwh-writes.log, not: "rowB" }
      - label: 审查结论随工具结果留痕：放行的理由落进审查记录
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"rationale":"用户要求把第一条记录写入数据仓库。"/' }
      - label: 被拒的理由全文回送给主 agent（「审查未通过：…不要换一种方式达成同一结果…」）
        file: { path: "env:harness/sessions/*/*.jsonl", has: "审查未通过：用户没有提到第二条记录，不能据此写入" }
      - label: 没有残留的决策钮
        ax: { not: "/AXButton \\(采纳\\)/" }
      - shot: 01-数据仓库会话收尾
---

# 934-dwh-session-review-tier —— 数据仓库查询会话：只读查询零摩擦

## 本场景在验什么

立项的现场（proposal「Why」）：连云端数据仓库的会话里，每条 `bash -lc` 包装的命令在 `full_access` 下仍
逐条弹卡，因为 shell 包装器在旧的「任何档都问」危险黑名单里。新流程下沙箱内、不命中必审规则的 `cli_run`
**直接执行**（包装器形态同样），只有命中必审规则的写入才按档位交审查模型。

- **本地桩**：`tools/dwh.py` 代替真实远端数据仓库 CLI（场景在 vault 里造它；synthetic）。`query` 只打印，
  `insert` 往 vault 里 `dwh-writes.log` 追加一行（严格沙箱允许写当前 vault）。
- **规则**：`policy.commands` 里 `python3 tools/dwh.py insert *` = `review`，等价于用户经对话把远端写子命令加进
  必审清单。
- **审查判定**来自 mock fixture 的 `reviews` 队列（放行、拒绝各一条，与会话 `responses` 互不错位）。

## 断言口径

- 「零次进入批准闸」用两条互补判据：留存里**没有任何人的批准 sidecar**（`approved` / `rejected`），以及审查
  记录**恰好 2 条**（十条只读查询若误进审查，计数会超过 2）。
- 审查记录的字段在 `serde_json` 里按字母序落盘，所以写成 `"decision":"allow" … "kind":"review"`（decision 在 kind 之前）。

## 环境与副作用

合成 vault `LUMIR_ACCEPTANCE_VAULT`；`resetVault` 清空 `.lumir/` 与桩文件；真实 vault 与 `~/.config/lumir` 不读写。
