---
id: "1337-cron-script-silent-run"
item: 1337
tier: "full"
title: "脚本任务 silent-run：ask 档下到点静默执行，不进批准闸、不投通知、无会话（tasks 7.1）"
open: "harness-note.md"
marker: "HNL-ALPHA"
config:
  harness:
    provider: "mock"
    web_access: { enabled: false }
    fixture: "$fixtures/harness-mock-cron-script-silent.json"
policy:
  tier: "ask"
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
        file: { path: "env:config.json", not: "acc-script-silent" }
      - shot: "01-批准卡"
  - name: "点「查看并确认」打开模态授权预览（卡上没有采纳钮）"
    do: "click"
    target: { role: "AXButton", name: "^查看并确认$" }
  - name: "等模态预览出现"
    do: "waitFor"
    waitFor: { has: ["确认脚本任务：acc-script-silent"] }
    expect:
      - label: "预览标题带任务 id（原生模态预览已打开）"
        ax: { has: "确认脚本任务：acc-script-silent" }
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
        file: { path: "env:config.json", has: "\"id\": \"acc-script-silent\"" }
      - label: "配置里没有脚本正文"
        file: { path: "env:config.json", not: "SCRIPT-MARK-SILENT" }
      - label: "配置里没有脚本指纹字段（指纹只在独立授权记录里）"
        file: { path: "env:config.json", not: "script_sha256" }
      - label: "脚本由 Lumir 写入 .lumir/scripts/"
        file: { path: ".lumir/scripts/acc-script.sh", has: "SCRIPT-MARK-SILENT" }
      - label: "授权记录里有该任务（经批准卡写入，不是套件预置）"
        file: { path: "env:cron-script-approvals.json", has: "\"task_id\": \"acc-script-silent\"" }
      - label: "授权记录带 64 位十六进制正文指纹"
        file: { path: "env:cron-script-approvals.json", has: "/\"fingerprint\":\\s*\"[0-9a-f]{64}\"/" }
      - label: "授权记录没有脚本正文"
        file: { path: "env:cron-script-approvals.json", not: "SCRIPT-MARK-SILENT" }
      - label: "授权记录的网络档是 offline"
        file: { path: "env:cron-script-approvals.json", has: "\"network\": \"offline\"" }
      - label: "会话里没有 cron_task_rejected（采纳而非拒绝）"
        file: { path: "env:logs/*.jsonl", not: "cron_task_rejected" }
  - name: "等脚本运行到达终态（silent-run 到点直接执行）"
    do: "waitForFile"
    waitForFile: { path: "env:cron-state.json", has: "\"status\": \"completed\"" }
    timeoutMs: 180000
    expect:
      - label: "运行记录终态 completed"
        file: { path: "env:cron-state.json", has: "\"status\": \"completed\"" }
      - label: "退出码 0"
        file: { path: "env:cron-state.json", has: "/\"exit_code\":\\s*0/" }
      - label: "运行记录带 64 位脚本指纹"
        file: { path: "env:cron-state.json", has: "/\"script_sha256\":\\s*\"[0-9a-f]{64}\"/" }
      - label: "运行记录没有 vault 绝对路径"
        file: { path: "env:cron-state.json", not: "/tmp/lumir-m102-acceptance" }
      - label: "诊断：脚本运行以 session=script 发起"
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: "cron_run_started", task: "acc-script-silent", session: "script" }
      - label: "诊断：运行终态 ok=true"
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: "cron_run_finished", task: "acc-script-silent", ok: "true" }
      - label: "脚本写出了结果"
        file: { path: "logs/acc-out.txt", has: "SCRIPT-MARK-SILENT" }
      - label: "silent-run 不投任何通知（无 trigger / result）"
        file: { path: "env:logs/*.jsonl", not: "\"event\":\"cron_notified\"" }
      - label: "ask 档下运行期没有任何批准卡（脚本运行不进批准闸）"
        ax: { not: "等待批准" }
      - label: "运行期没有审查模型 / 批准请求的痕迹"
        file: { path: "env:logs/*.jsonl", not: "approval_required" }
      - shot: "02-静默运行完成"
---

# 1337-cron-script-silent-run

`silent-run` 的脚本任务在 `ask` 档下：到点直接执行（`cron_run_started` 的 session 为 script），记录 completed、退出码 0；全程**没有**「到点 / 已完成」通知，运行期**没有**批准卡（脚本运行不进批准闸，与审批档位无关）。注册本身的批准卡是用户动作，在第一阶段先点「查看并确认」打开模态预览、再真点击预览内的「采纳」（授权来源同 1336）。

## 已知边界

- 「三档下脚本运行零审查调用」由 Rust 单测钉死（tasks 3.5）；本场景只取 `ask` 档做真机侧见证，`review` / `full` 不重复。
- 此场景未经真机运行（本批只做静态校验与单测）。
