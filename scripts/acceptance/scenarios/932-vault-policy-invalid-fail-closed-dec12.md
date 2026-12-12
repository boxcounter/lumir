---
id: "932-vault-policy-invalid-fail-closed-dec12"
item: 932
tier: full
title: vault 权限策略 · 策略文件非法时拒绝发起新回合（错误行点名文件与第一处错误），改正后下一次发送恢复（change add-vault-permission-policy-dec12 task 1.3，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
    web_access:
      enabled: false
steps:
  - name: 写一份拼错键名的策略文件（deyn 而不是 deny）——静默忽略就等于静默解除全部隐私边界
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"deyn": ["finance/"]}'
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
    target: { role: AXTextArea, name: "问点什么|policybad" }
    text: "policybad"
  - name: 发送
    do: key
    key: enter

  - name: 等错误行（fail-closed：该回合不发起）
    do: waitFor
    waitFor:
      has: ["未知字段 deyn"]
    timeoutMs: 20000
    expect:
      - label: 错误行点名策略文件路径
        ax: { has: ".lumir/permissions.json" }
      - label: 错误行点名第一处错误（未知字段 deyn）
        ax: { has: "未知字段 deyn" }
      - label: 错误行说明恢复方式（D1236）
        ax: { has: "修正该文件后再发送" }
      - label: 回合没有发起——没有模型回答
        ax: { not: "验收回答：上下文已收到。" }
      - shot: 01-fail-closed错误行

  - name: 改正策略文件（键名拼对）
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"deny": ["finance/"]}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500

  - name: 点 composer（被拒的草稿已按既有口径还回输入框）并再次发送
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|policybad" }
  - name: 再次发送
    do: key
    key: enter

  - name: 等回合正常发起并完成
    do: waitFor
    waitFor:
      has: ["验收回答：上下文已收到。"]
    timeoutMs: 30000
    expect:
      - label: 改正后下一次发送恢复——模型回答上屏
        ax: { has: "验收回答：上下文已收到。" }
      - shot: 02-恢复后
---

# 932-vault-policy-invalid-fail-closed-dec12 —— 非法策略 fail-closed（task 1.3）

## 本场景在验什么

`.lumir/permissions.json` 含未知键 `deyn`：用户发送一条消息 → 该回合不发起（模型没有被调用），
面板错误行写明文件路径与第一处错误；改正文件后再发送 → 回合正常发起。

## 区分度

- 负向「没有模型回答」配后半段的正向：同一条消息改正文件后能得到回答（fixture 只有一条回答，
  前半段若悄悄发起了回合，回答会在前半段就出现、后半段再发就没有第二条——两处断言互相夹住）；
- 拼错的是**键名**而不是值：若实现按「未知键忽略」处理，前半段会直接出现模型回答，错误行断言必红。

## 环境与边界

合成 vault + 隔离 `XDG_CONFIG_HOME`；mock provider 单条回答。发送被拒后输入框内容按既有口径
（`mergeRejectedComposerContent`）还回，所以后半段只需聚焦输入框再按 Enter。
