---
id: "1348-cron-script-write-protect-visible"
item: 1348
tier: "full"
title: "脚本目录写保护：agent 写类工具改不了 .lumir/scripts/（policy_file_protected），读与 vault_list 照常可见（tasks 7.1 / 7.3 / 2.4 / 2.5）"
open: "harness-note.md"
marker: "HNL-ALPHA"
config:
  harness:
    provider: "mock"
    web_access: { enabled: false }
    fixture: "$fixtures/harness-mock-cron-script-prot.json"
policy:
  tier: "full"
steps:
  - name: "造 logs/ 与 notes/ 目录（沙箱可写根必须是已存在的目录）"
    do: "vaultWrite"
    file: "logs/.keep"
    content: ""
  - name: "造 notes/ 目录"
    do: "vaultWrite"
    file: "notes/.keep"
    content: ""
  - name: "⌘⇧A 打开 harness pane"
    do: "keys"
    keys: ["cmd+shift+a"]
    expect:
      - label: "pane 里的面板在位"
        ax: { has: "/AXButton \\(发送\\)/" }
  - name: "抢前台（键盘注入的前台纪律）"
    do: "focusWindow"
    retries: 4
  - name: "输入一句话并 Enter 发送"
    do: "typeInNode"
    target: { role: "AXTextArea", name: "问点什么|cronscr" }
    text: "cronscr"
  - name: "发送"
    do: "key"
    key: "enter"
  - name: "等批准卡出现"
    do: "waitFor"
    waitFor: { has: ["要执行这次 cron_task_create 调用吗？"] }
    expect:
      - label: "批准卡问句在场（脚本任务在任何档位都问人）"
        ax: { has: "要执行这次 cron_task_create 调用吗？" }
      - label: "卡内摘要：可写目录数（完整清单只在模态预览里）"
        ax: { has: "可写目录：1 个" }
      - label: "卡内摘要：网络档"
        ax: { has: "网络关闭" }
      - label: "卡上提示：采纳前须先查看全部授权事项"
        ax: { has: "采纳前须先查看全部授权事项" }
      - label: "卡上主钮是「查看并确认」"
        ax: { has: "/AXButton \\(查看并确认\\)/" }
      - label: "卡上没有采纳钮（采纳只在模态预览内，防窄栏误批准）"
        ax: { not: "/AXButton \\(采纳\\)/" }
      - label: "批准前授权记录不存在（未采纳不落盘，也无预置授权）"
        file: { path: "env:cron-script-approvals.json", exists: false }
      - label: "批准前脚本文件不存在（脚本只在用户采纳后由 Lumir 写入）"
        file: { path: ".lumir/scripts/acc-script.sh", exists: false }
      - label: "批准前配置里没有该任务"
        file: { path: "env:config.json", not: "acc-script-prot" }
      - shot: "01-批准卡"
  - name: "点「查看并确认」打开模态授权预览（卡上没有采纳钮）"
    do: "click"
    target: { role: "AXButton", name: "^查看并确认$" }
  - name: "等模态预览出现"
    do: "waitFor"
    waitFor: { has: ["确认脚本任务：acc-script-prot"] }
    expect:
      - label: "预览标题带任务 id（原生模态预览已打开）"
        ax: { has: "确认脚本任务：acc-script-prot" }
      - label: "预览里列出可写目录（能力清单是批准对象）"
        ax: { has: "logs" }
      - label: "预览写明可读范围：本机大部分文件，不只限本库"
        ax: { has: "本机大部分文件，不只限本库" }
      - label: "固定标注：agent 的说明仅供理解，不是保证"
        ax: { has: "仅供理解，不是保证" }
      - label: "预览写明网络关闭（运行时强制）"
        ax: { has: "网络关闭（运行时强制）" }
      - label: "批准对象：新建脚本任务及全部能力"
        ax: { has: "新建脚本任务及上面的全部能力" }
      - label: "预览内才有采纳钮"
        ax: { has: "/AXButton \\(采纳\\)/" }
      - label: "打开预览不是决定：授权记录仍不存在"
        file: { path: "env:cron-script-approvals.json", exists: false }
      - shot: "01b-模态预览"
  - name: "在预览内采纳（真实点击，不预置授权）"
    do: "click"
    target: { role: "AXButton", name: "^采纳$" }
  - name: "等注册回执回送模型并收尾"
    do: "waitFor"
    waitFor: { has: ["脚本任务已注册。"] }
    expect:
      - label: "配置出现该脚本任务（executor = script）"
        file: { path: "env:config.json", has: "\"id\": \"acc-script-prot\"" }
      - label: "配置里没有脚本正文"
        file: { path: "env:config.json", not: "SCRIPT-MARK-PROT" }
      - label: "配置里没有脚本指纹字段（指纹只在独立授权记录里）"
        file: { path: "env:config.json", not: "script_sha256" }
      - label: "脚本由 Lumir 写入 .lumir/scripts/"
        file: { path: ".lumir/scripts/acc-script.sh", has: "SCRIPT-MARK-PROT" }
      - label: "授权记录里有该任务（经批准卡写入，不是套件预置）"
        file: { path: "env:cron-script-approvals.json", has: "\"task_id\": \"acc-script-prot\"" }
      - label: "授权记录带 64 位十六进制正文指纹"
        file: { path: "env:cron-script-approvals.json", has: "/\"fingerprint\":\\s*\"[0-9a-f]{64}\"/" }
      - label: "授权记录没有脚本正文"
        file: { path: "env:cron-script-approvals.json", not: "SCRIPT-MARK-PROT" }
      - label: "授权记录的网络档是 offline"
        file: { path: "env:cron-script-approvals.json", has: "\"network\": \"offline\"" }
      - label: "会话里没有 cron_task_rejected（采纳而非拒绝）"
        file: { path: "env:logs/*.jsonl", not: "cron_task_rejected" }
  - name: "请模型尝试改写 / 新建脚本，并读取、列出脚本"
    do: "typeInNode"
    target: { role: "AXTextArea", name: "问点什么|cronprot" }
    text: "cronprot"
  - name: "发送"
    do: "key"
    key: "enter"
  - name: "等模型收尾"
    do: "waitFor"
    waitFor: { has: ["写类工具被拒，读与列表照常。"] }
    timeoutMs: 60000
    expect:
      - label: "vault_create 改写脚本被拒：policy_file_protected"
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: "vault_create"
            has: { code: "policy_file_protected" }
      - label: "vault_patch 改写脚本被拒：policy_file_protected"
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: "vault_patch"
            has: { code: "policy_file_protected" }
      - label: "脚本文件逐字节不变（仍是确认时的正文，没有被篡改）"
        file: { path: ".lumir/scripts/acc-script.sh", has: "SCRIPT-MARK-PROT" }
      - label: "脚本文件没有 TAMPERED"
        file: { path: ".lumir/scripts/acc-script.sh", not: "TAMPERED" }
      - label: "同目录下新建脚本也被拒（文件不存在）"
        file: { path: ".lumir/scripts/other.sh", exists: false }
      - label: "授权记录没有被写类工具改动"
        file: { path: "env:cron-script-approvals.json", has: "\"task_id\": \"acc-script-prot\"" }
      - label: "读类工具不受影响：vault_read 有结果且不是 policy_file_protected"
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: "vault_read"
            not: { code: "policy_file_protected" }
      - label: "脚本文件照常出现在 vault_list 里（没有隐藏开关）"
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: "vault_list"
            has: { path: ".lumir/scripts/acc-script.sh" }
      - shot: "02-写保护与可见"
---

# 1348-cron-script-write-protect-visible

`full` 档（写类工具免批准，因此被拒只能是写保护而不是批准闸）：注册脚本任务后，模型用 `vault_create` / `vault_patch` 改写 `.lumir/scripts/acc-script.sh`、新建同目录脚本，均返回 `policy_file_protected`，脚本逐字节不变、新文件不存在；`vault_read` 照常读，`vault_list(".lumir/scripts")` 的结果里有该脚本（tasks 2.5：不为该目录新增忽略 / 隐藏开关）。

## 7.3 回扫的新增覆盖

既有场景里没有任何一条断言 `policy_file_protected`，也没有断言 `.lumir/` 下除 `permissions.json` 外的写入结果，所以新保护不会让既有断言假红；本场景补上这条新保护的正向判据（含 `full` 档下依旧被拒）。

## 已知边界

- 大小写变体与符号链接形态的写保护由 Rust 单测钉住（tasks 2.4），本场景只覆盖路径字面形态。
- `vault_list` 的可见性取决于文件树的隐藏规则；若后端对 `.lumir` 点目录整体隐藏，本场景的 `vault_list` 判据会红，那正是 tasks 2.5 要抓的偏差。
- 此场景未经真机运行（本批只做静态校验与单测）。
