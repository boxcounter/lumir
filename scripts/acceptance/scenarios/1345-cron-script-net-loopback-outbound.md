---
id: "1345-cron-script-net-loopback-outbound"
item: 1345
tier: "full"
title: "网络档（本机回环）：net_hosts 非空时脚本可主动出站，连上本机回环桩（tasks 7.1）"
open: "harness-note.md"
marker: "HNL-ALPHA"
loopback: true
config:
  harness:
    provider: "mock"
    web_access: { enabled: false }
    fixture: "$fixtures/harness-mock-cron-script-acc-script-netok.json"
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
        ax: { has: "网络不受限制：脚本可访问任意网站" }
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
        file: { path: "env:config.json", not: "\"id\": \"acc-script-netok\"" }
      - shot: "01-批准卡"
  - name: "点「查看并确认」打开模态授权预览（卡上没有采纳钮）"
    do: "click"
    target: { role: "AXButton", name: "^查看并确认$" }
  - name: "等模态预览出现"
    do: "waitFor"
    waitFor: { has: ["确认脚本任务：acc-script-netok"] }
    expect:
      - label: "预览标题带任务 id（原生模态预览已打开）"
        ax: { has: "确认脚本任务：acc-script-netok" }
      - label: "预览里列出可写目录（能力清单是批准对象）"
        ax: { has: "logs" }
      - label: "预览写明可读范围：本机大部分文件，不只限本库"
        ax: { has: "本机大部分文件，不只限本库" }
      - label: "固定标注：agent 的说明仅供理解，不是保证"
        ax: { has: "仅供理解，不是保证" }
      - label: "非空 net_hosts：醒目写明网络不受限制"
        ax: { has: "网络不受限制" }
      - label: "非空 net_hosts：写明可访问任意网站"
        ax: { has: "可访问任意网站" }
      - label: "非空 net_hosts：写明可外发可读内容"
        ax: { has: "脚本可将它能读取的内容发送给任意网站" }
      - label: "声明的网站只说明用途、不限制访问"
        ax: { has: "声明的网站：loopback.invalid（仅说明用途，不限制访问）" }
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
        file: { path: "env:config.json", has: "\"id\": \"acc-script-netok\"" }
      - label: "配置里没有脚本正文"
        file: { path: "env:config.json", not: "SCRIPT-NET-ONLINE" }
      - label: "配置里没有脚本指纹字段（指纹只在独立授权记录里）"
        file: { path: "env:config.json", not: "script_sha256" }
      - label: "脚本由 Lumir 写入 .lumir/scripts/"
        file: { path: ".lumir/scripts/acc-script.sh", has: "SCRIPT-NET-ONLINE" }
      - label: "授权记录里有该任务（经批准卡写入，不是套件预置）"
        file: { path: "env:cron-script-approvals.json", has: "\"task_id\": \"acc-script-netok\"" }
      - label: "授权记录带 64 位十六进制正文指纹"
        file: { path: "env:cron-script-approvals.json", has: "/\"fingerprint\":\\s*\"[0-9a-f]{64}\"/" }
      - label: "授权记录没有脚本正文"
        file: { path: "env:cron-script-approvals.json", not: "SCRIPT-NET-ONLINE" }
      - label: "授权记录的网络档是 outbound_unrestricted"
        file: { path: "env:cron-script-approvals.json", has: "\"network\": \"outbound_unrestricted\"" }
      - label: "会话里没有 cron_task_rejected（采纳而非拒绝）"
        file: { path: "env:logs/*.jsonl", not: "cron_task_rejected" }
  - name: "记下回环桩连接数基线前的授权记录"
    do: "record"
    as: "approvalsBefore"
    file: "env:cron-script-approvals.json"
  - name: "点击指示钮打开任务面板（非空 net_hosts）"
    do: "click"
    target: { role: "AXPopUpButton", name: "^定时任务" }
  - name: "展开「全部任务」"
    do: "click"
    target: { role: "AXButton", name: "全部任务" }
  - name: "打开任务行尾「…」菜单"
    do: "click"
    target: { role: "AXPopUpButton", name: "更多操作：验收脚本任务" }
  - name: "点「立即运行」（非空 net_hosts；来源 manual，不读写 last_fired）"
    do: "click"
    target: { role: "AXMenuItem", name: "^立即运行$" }
  - name: "等运行 completed"
    do: "waitForFile"
    waitForFile: { path: "env:cron-state.json", has: "\"status\": \"completed\"" }
    timeoutMs: 60000
    expect:
      - label: "退出码 0（脚本自己把连上 / 连不上写进结果文件）"
        file: { path: "env:cron-state.json", has: "/\"exit_code\":\\s*0/" }
      - label: "运行记录的网络档是 outbound_unrestricted"
        file: { path: "env:cron-state.json", has: "\"net\": \"outbound_unrestricted\"" }
      - label: "脚本连上了本机回环桩并读到桩的固定回复"
        file: { path: "logs/acc-net.txt", has: "NET-CONNECTED LOOPBACK-STUB-OK" }
      - label: "桩侧恰好看到一次连接（出站真的发生，不是脚本自说自话）"
        file:
          path: "env:loopback-stub.log.jsonl"
          count: { pattern: "\"kind\":\"connection\"", exact: 1 }
      - label: "授权记录全程不变"
        file: { path: "env:cron-script-approvals.json", unchangedSince: "approvalsBefore" }
      - shot: "02-运行完成"
---

# 1345-cron-script-net-loopback-outbound

脚本只连 `127.0.0.1` 上由 runner 拉起的合成回环桩（`stubs/loopback-stub.mjs`，端口由系统分配，经 `$loopbackPort` 记号进入 fixture）。`net_hosts` 非空 ⇒ 沙箱按最小权限放行主动出站：脚本连上桩、读到固定回复，桩侧日志恰一次连接；批准卡的卡内摘要与模态预览都醒目写明「网络不受限制：脚本可访问任意网站」，预览另写明「脚本可将它能读取的内容发送给任意网站」。

没有任何公网依赖：不解析域名、不访问外部主机；`net_hosts` 里的主机名只是用途声明，从不被连接。

## 已知边界

- 只证明 loopback 的出站放行 / 关闭；真实网站外联、TLS 握手、入站监听仍未实测（tasks 0.2 同口径）。
- 空 `net_hosts` 与非空 `net_hosts` 是两个场景（两次注册），桩日志按场景重置。
- 此场景未经真机运行（本批只做静态校验与单测）。
