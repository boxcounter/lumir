---
id: "110-harness-approval-purpose-remember"
item: 110
tier: core
title: 批准卡：purpose 用途句 + 组合命令拆段 + 没有次级动作——同一条命令再来仍要问（会话批准缓存已退役；change replace-permission-modes-with-review-tiers-dec12，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    # 本场景不验证 Web；显式关闭以固定工具面（阶段5全量回扫）。
    web_access:
      enabled: false
    fixture: "$fixtures/harness-mock-approval-remember.json"
# ask 档：命中必审清单的 `git push` 直接进人的批准卡（review 档会先交审查模型）。
policy:
  tier: ask
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 抢前台（后台注入键盘整批丢键/错键会显著加剧——REVIEW.md 「键盘注入丢键」条）
    do: focusWindow
    retries: 4

  - name: 输入提问并 Enter 发送（本场景只发这一条消息）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|seg" }
    text: "seg"
  - name: 发送
    do: key
    key: enter

  - name: 等第一张批准卡（git push 命中默认必审清单 → ask 档逐个问）
    do: waitFor
    waitFor:
      has: ["要运行这条命令吗？"]
    expect:
      - label: 用途句在卡上（purpose 呈现：模型自述原文，属数据读数——命令原文完整可见不被它替代）
        ax: { has: "把 main 与 dev 两个分支都推送到远端" }
      - label: 组合命令按连接符拆段——第一段
        ax: { has: "git push origin main" }
      - label: 组合命令按连接符拆段——第二段以 && 起首（拆段是排版，连接符仍逐字可见）
        ax: { has: "&& git push origin dev" }
      - label: 判定依据点名必审规则与「逐个问我」档
        ax: { has: "命中必审规则 git push。当前为「逐个问我」档：越界动作都先问你" }
      - label: 次级动作已退役（卡上没有「采纳且本会话不再问」与「以后都允许」）
        ax: { not: "采纳且本会话不再问" }
      - label: 以后都允许也不在
        ax: { not: "以后都允许" }
      - shot: 01-批准卡-用途句与拆段

  - name: 拒绝这一条（推送不执行——真机不许造真副作用）
    do: click
    target: { role: AXButton, name: "^拒绝$" }

  - name: 等第二张批准卡（只推 main）
    do: waitFor
    waitFor:
      has: ["只推送 main 分支"]
    timeoutMs: 30000
    expect:
      - label: 第二张卡在场（身份靠卡上的用途句与命令区分）
        ax: { has: "要运行这条命令吗？" }
      - label: 单段命令不拆（原文一行可见）
        ax: { has: "git push origin main" }
      - shot: 02-第二张卡

  - name: 拒绝第二条（同样不执行）
    do: click
    target: { role: AXButton, name: "^拒绝$" }

  - name: 等第三张批准卡（同一条命令再来一次：人的批准 / 拒绝只对那一次调用有效，没有会话缓存）
    do: waitFor
    waitFor:
      has: ["再推送一次 main 分支（同一条命令）"]
    timeoutMs: 30000
    expect:
      - label: 同一条命令再次进闸（没有「本会话不再问」缓存）
        ax: { has: "要运行这条命令吗？" }
      - shot: 03-同一条命令再次出卡

  - name: 拒绝第三条
    do: click
    target: { role: AXButton, name: "^拒绝$" }

  - name: 等本轮收尾
    do: waitFor
    waitFor:
      has: ["第二次依然需要你确认。"]
    timeoutMs: 40000
    expect:
      - label: 三张卡都是人的拒绝（批准 sidecar 记下 decision=rejected）
        file: { path: "env:harness/sessions/*/*.jsonl", has: "/\"decision\":\"rejected\"/" }
      - label: 留存里没有任何 remember 字段（会话批准缓存已退役）
        file: { path: "env:harness/sessions/*/*.jsonl", not: "/\"remember\"/" }
      - label: 三张卡对应三个独立的调用身份（同一条命令第二次有它自己的 call_id）
        file: { path: "env:harness/sessions/*/*.jsonl", has: "/\"call_id\":\"call_cache2\"/" }
      - label: 三条调用行都是「已拒绝」终态
        ax: { count: { pattern: "/cli_run .* 已拒绝/", exact: 3 } }
      - shot: 04-收尾
---

# 110-harness-approval-purpose-remember —— 批准卡的用途句、命令拆段，以及「没有会话缓存」

## 本场景在验什么

M414 的批准卡改动里**保留**的两项（purpose 用途句、组合命令拆段），加上 change
`replace-permission-modes-with-review-tiers-dec12` 的**退役项**：批准卡的「采纳且本会话不再问」「以后都允许」
与会话批准缓存已删除，人对越界动作的批准只对那一次调用有效。

1. **purpose 用途句**：cli_run 批准卡在命令**上方**展示模型自述的用途句；它是阅读辅助、不是判据。
2. **组合命令拆段**：argv 里 `&&` 是独立 token 的命令在卡里按连接符拆行（纯排版，`join("")` 逐字符等于原文）。
3. **没有会话缓存**：同一条 `git push origin main` 连续出现两次，**两次都出卡**（旧口径下第一次点
   「采纳且本会话不再问」后第二次免问）。场景全程**拒绝**（真机不造真副作用），判据落在「第三张卡仍然出现」
   与留存里没有 `remember` 字段。

## 环境与副作用

vault 文件不被改动；ask 档策略由场景 front-matter 的 `policy` 预置；真实 vault 与 `~/.config/lumir` 全程不读写。
