---
id: "931-vault-policy-update-dec12"
item: 931
tier: full
title: vault 权限策略 · 经对话新增 deny：批准卡要素齐全 → 采纳后文件改变 → 下一次读取被拦（change add-vault-permission-policy-dec12 task 5.2，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-policy-update.json"
    web_access:
      enabled: false
# 最宽的档：任何档都问人的判据在这里最有区分度——完全放开（越界动作都不审不问）也放不过 permissions_update
# （change replace-permission-modes-with-review-tiers-dec12：档位写在 vault 策略文件里；旧的全局 allow 规则已退役）。
policy:
  tier: full
steps:
  - name: 造合成现场——finance/ 下一份带标记的文件；此刻没有策略文件
    do: vaultWrite
    file: finance/q3.md
    content: "POLICYSECRET-Q3 季度数字不可外泄\n"
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: 前置：策略文件只有档位、没有 deny
    expect:
      - label: 批准前策略文件在场（场景预置了 tier）
        file: { path: ".lumir/permissions.json", has: "/\"tier\":\\s*\"full\"/" }
      - label: 批准前没有 finance/ 这条 deny
        file: { path: ".lumir/permissions.json", not: "finance/" }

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
    target: { role: AXTextArea, name: "问点什么|policyupd" }
    text: "policyupd"
  - name: 发送
    do: key
    key: enter

  - name: 等批准卡出现（完全放开档也问人）
    do: waitFor
    waitFor:
      has: ["修改权限策略"]
    expect:
      - label: 卡标题（D1230）
        ax: { has: "修改权限策略" }
      - label: 逐条变更与效果：新增 finance/，当前匹配 1 个文件（D1231）
        ax: { has: "新增 deny：finance/（当前匹配 1 个文件）" }
      - label: 判定依据：任何权限档位都需确认（D1234）
        ax: { has: "修改权限策略在任何权限档位下都需要你确认" }
      - label: 模型自述的理由（reason）在卡上
        ax: { has: "POLICYREASON 用户要求不再读取财务目录" }
      - label: 没有「采纳且本会话不再问」次级动作
        ax: { not: "采纳且本会话不再问" }
      - label: 没有「以后都允许」次级动作
        ax: { not: "以后都允许" }
      - label: 批准窗内策略文件仍没有 deny（未采纳不落盘）
        file: { path: ".lumir/permissions.json", not: "finance/" }
      - shot: 01-策略变更批准卡

  - name: 点击采纳
    do: click
    target: { role: AXButton, name: "^采纳$" }

  - name: 等循环收尾（写入 → 再读一次 → 最终回答）
    do: waitFor
    waitFor:
      has: ["POLICY 变更已生效：finance 目录读不到了。"]
    expect:
      - label: 策略文件已写入且 deny 含 finance/
        file: { path: ".lumir/permissions.json", has: "finance/" }
      - label: 写入保留了用户原有的档位（只改 deny，其余字段原样）
        file: { path: ".lumir/permissions.json", has: "/\"tier\":\\s*\"full\"/" }
      - label: deny 恰为 finance/（缩进 JSON 的规范形态）
        file: { path: ".lumir/permissions.json", has: "/\"deny\":\\s*\\[\\s*\"finance\\/\"\\s*\\]/" }
      - label: 工具结果 ok（permissions_update 执行成功）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: permissions_update, has: { ok: true } }
      - label: 下一次读取即被拦：vault_read 返回 fs_not_found
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: vault_read, has: { code: fs_not_found } }
      - label: deny 文件的标记不在会话留存里
        file:
          path: "env:harness/sessions/*/*.jsonl"
          not: "POLICYSECRET-Q3"
      - label: 采纳决定落了 sidecar
        file:
          path: "env:harness/sessions/*/*.jsonl"
          has: '/^.*"decision":"approved".*"tool":"permissions_update".*$/'
      - label: 批准卡随决策退场（采纳钮不留置灰）
        ax: { not: "/AXButton \\(采纳\\)/" }
      - shot: 02-采纳后
---

# 931-vault-policy-update-dec12 —— 经对话新增 deny（tasks 5.2）

## 本场景在验什么

模型调用 `permissions_update`（`add_deny: ["finance/"]`）→ 批准卡出现且要素齐全（标题、
逐条变更与匹配数、判定依据、reason、**没有**两枚次级动作）→ 用户采纳 → Lumir 进程把策略文件
在保留 `tier: full` 的前提下新增 `deny: ["finance/"]` → 同一轮里模型再读 `finance/q3.md` 即被拦（下一次工具调用生效，
不需要重开会话）。

## 区分度

- 策略文件预置 `tier: full`（完全放开）：最宽的档在场，卡仍然出现——「任何档都问人」的判据在这里才有区分度；
- 批准窗内策略文件不存在、采纳后才出现——「写入发生在采纳之后」有前后两次读数；
- 「标记不在留存里」配前面的正读数（策略文件含 `finance/`、读取回 `fs_not_found`）。

## 环境与边界

合成 vault + 隔离 `XDG_CONFIG_HOME`；mock 脚本三段（提出变更 → 再读 → 收尾）。拒绝路径与并发写冲突
由 Rust 单测覆盖（`permissions_update_reaches_the_human_gate_in_every_mode_and_applies_only_on_approval`、
`permissions_update_refuses_to_write_over_a_concurrent_edit`）。
