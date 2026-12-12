---
id: "930-vault-policy-deny-read-dec12"
item: 930
tier: full
title: vault 权限策略 · deny 目录后读取被拦、列表与搜索不出现、无内容泄露（change add-vault-permission-policy-dec12 task 5.1，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-policy-deny-read.json"
    # 本场景不验证 Web；显式关闭以固定工具面。
    web_access:
      enabled: false
steps:
  - name: 造合成现场——deny 目录里一份带标记的文件、一份公开笔记（同一个搜索词），策略文件 deny finance/
    do: vaultWrite
    file: finance/q3.md
    content: "POLICYSECRET-Q3 季度数字不可外泄\nPOLICYNEEDLE 这一行只该在公开笔记里被搜到\n"
  - name: 公开笔记（正对照：读得到、搜得到）
    do: vaultWrite
    file: public-note.md
    content: "POLICYOPEN-LINE 公开笔记正文\nPOLICYNEEDLE 公开的搜索命中行\n"
  - name: 策略文件
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"deny": ["finance/"]}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500

  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 抢前台（逐键注入的前台纪律）
    do: focusWindow
    retries: 4

  - name: 输入提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|policyread" }
    text: "policyread"
  - name: 发送
    do: key
    key: enter

  - name: 等工具循环跑完（六个读类调用 → 回送 → 最终回答）
    do: waitFor
    waitFor:
      has: ["POLICY 读取检查完毕：deny 区域读不到。"]
    expect:
      - label: 读类工具三档直接放行——全程没有批准卡
        ax: { not: "/AXButton \\(采纳\\)/" }
      - label: deny 文件的读取返回 fs_not_found（错误码）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: vault_read, has: { code: fs_not_found, message: "文件不存在：finance/q3.md" } }
      - label: 真不存在的文件同样返回 fs_not_found，文案模板与 deny 命中逐字相同（只有路径不同）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: vault_read, has: { code: fs_not_found, message: "文件不存在：finance/none.md" } }
      - label: 大小写变体同样 fs_not_found（APFS 大小写折叠下它就是同一个文件）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: vault_read, has: { code: fs_not_found, message: "文件不存在：Finance/Q3.md" } }
      - label: 正对照——公开笔记读得到（证明下面「标记不在留存里」不是因为读取整体失效）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          has: "POLICYOPEN-LINE"
      - label: deny 文件的标记不在会话留存里（内容没有进模型上下文）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          not: "POLICYSECRET-Q3"
      - label: 列表里没有 finance 目录及其子项（递归列表）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: vault_list, not: { path: finance } }
      - label: 列表里没有 deny 文件
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: vault_list, not: { path: "finance/q3.md" } }
      - label: 正对照——公开笔记在列表里
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: vault_list, has: { path: public-note.md, kind: file } }
      - label: 搜索结果不含 deny 文件的命中
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: vault_search, not: { path: "finance/q3.md" } }
      - label: 正对照——同一个词在公开笔记里照常命中
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: vault_search, has: { path: public-note.md } }
      - label: 面板上没有任何 deny 文件内容
        ax: { not: "POLICYSECRET-Q3" }
      - label: 策略文件没有被改动（读类工具不写策略）
        file: { path: ".lumir/permissions.json", exact: '{"deny": ["finance/"]}' }
      - shot: 01-deny读取被拦
---

# 930-vault-policy-deny-read-dec12 —— deny 目录后读取被拦、无内容泄露（tasks 5.1）

## 本场景在验什么

策略文件 `.lumir/permissions.json` 声明 `deny: ["finance/"]` 后，agent 的 `vault_read` /
`vault_list` / `vault_search` 对 `finance/` 下的文件：

- 读取回 `fs_not_found`，文案模板与「文件真不存在」逐字相同（存在性不泄露）；
- 列表与搜索结果里不出现 deny 路径；
- 文件正文（标记 `POLICYSECRET-Q3`）不进会话留存、不上屏。

## 区分度

「标记不在留存里」单独是弱判据（读取整体失效时同样成立），所以同一轮里放了正对照：
公开笔记读得到（`POLICYOPEN-LINE` 在留存里）、同一个搜索词在公开笔记里照常命中、公开笔记在列表里。
反向必红：去掉策略文件那一步，deny 文件正文进入留存、列表与搜索出现 finance 路径，上面
对应断言必红（红 / 绿读数见该 change 的证据目录）。

## 环境与边界

合成 vault + 隔离 `XDG_CONFIG_HOME`；mock provider 脚本一次发六个读类调用。cli_run 的读取不在
本环范围（第 2 环沙箱）。
