---
id: "1336-cron-script-run-then-notify"
item: 1336
tier: "bundle"
title: "脚本任务 run-then-notify：批准卡采纳后到点直接执行脚本（无会话、无模型），结果通知点击只打开任务列表、不重跑（tasks 7.1）"
open: "harness-note.md"
marker: "HNL-ALPHA"
requires: "bundle"
config:
  harness:
    provider: "mock"
    web_access: { enabled: false }
    fixture: "$fixtures/harness-mock-cron-script-rtn.json"
steps:
  - name: "造 logs/ 与 notes/ 目录（沙箱可写根必须是已存在的目录）"
    do: "vaultWrite"
    file: "logs/.keep"
    content: ""
  - name: "造 notes/ 目录"
    do: "vaultWrite"
    file: "notes/.keep"
    content: ""
  # 基线必须取在任务注册之前：脚本到点即跑、终态即投递，结果通知可能早于下面的 waitForNotification
  # 开始轮询；在等待时才取基线会把本轮这条当旧条目挡掉（2026-12-30 真机两次复现）。
  - name: "预取「已完成」通知的新鲜度基线（任务注册之前）"
    do: "snapshotNotification"
    title: "验收脚本任务"
    body: "已完成"
    as: "scriptResult"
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
        file: { path: "env:config.json", not: "acc-script-rtn" }
      - shot: "01-批准卡"
  - name: "点「查看并确认」打开模态授权预览（卡上没有采纳钮）"
    do: "click"
    target: { role: "AXButton", name: "^查看并确认$" }
  - name: "等模态预览出现"
    do: "waitFor"
    waitFor: { has: ["确认脚本任务：acc-script-rtn"] }
    expect:
      - label: "预览标题带任务 id（原生模态预览已打开）"
        ax: { has: "确认脚本任务：acc-script-rtn" }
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
        file: { path: "env:config.json", has: "\"id\": \"acc-script-rtn\"" }
      - label: "配置里没有脚本正文"
        file: { path: "env:config.json", not: "SCRIPT-MARK-RTN" }
      - label: "配置里没有脚本指纹字段（指纹只在独立授权记录里）"
        file: { path: "env:config.json", not: "script_sha256" }
      - label: "脚本由 Lumir 写入 .lumir/scripts/"
        file: { path: ".lumir/scripts/acc-script.sh", has: "SCRIPT-MARK-RTN" }
      - label: "授权记录里有该任务（经批准卡写入，不是套件预置）"
        file: { path: "env:cron-script-approvals.json", has: "\"task_id\": \"acc-script-rtn\"" }
      - label: "授权记录带 64 位十六进制正文指纹"
        file: { path: "env:cron-script-approvals.json", has: "/\"fingerprint\":\\s*\"[0-9a-f]{64}\"/" }
      - label: "授权记录没有脚本正文"
        file: { path: "env:cron-script-approvals.json", not: "SCRIPT-MARK-RTN" }
      - label: "授权记录的网络档是 offline"
        file: { path: "env:cron-script-approvals.json", has: "\"network\": \"offline\"" }
      - label: "会话里没有 cron_task_rejected（采纳而非拒绝）"
        file: { path: "env:logs/*.jsonl", not: "cron_task_rejected" }
  - name: "等脚本运行到达终态（到点后台直接执行脚本，无会话）"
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
      - label: "运行记录带能力清单里的可写目录（vault 相对路径）"
        file: { path: "env:cron-state.json", has: "/\"write_dirs\":\\s*\\[\\s*\"logs\"\\s*\\]/" }
      - label: "运行记录没有 vault 绝对路径"
        file: { path: "env:cron-state.json", not: "/tmp/lumir-m102-acceptance" }
      - shot: "02-运行完成"
  # 诊断日志是批量落盘（200ms 静默期），cron-state.json 先落盘时日志可能还没写到（2026-12-30 真机复现）。
  # 判日志前先等它落盘（README「保存后的磁盘断言：先 waitForFile 再判」）。
  - name: "等运行终态的诊断日志落盘"
    do: "waitForFile"
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: "cron_run_finished", task: "acc-script-rtn" }
    timeoutMs: 10000
    expect:
      - label: "诊断：脚本运行以 session=script 发起"
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: "cron_run_started", task: "acc-script-rtn", session: "script" }
      - label: "诊断：运行终态 ok=true"
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: "cron_run_finished", task: "acc-script-rtn", ok: "true" }
      - label: "脚本在声明目录内写出了结果"
        file: { path: "logs/acc-out.txt", has: "SCRIPT-MARK-RTN" }
      - label: "运行记录里没有脚本输出与全文（输出只进诊断通道）"
        file: { path: "env:cron-state.json", not: "SCRIPT-MARK-RTN" }
      - label: "恰一次运行（completed 记录只有一条）"
        file:
          path: "env:cron-state.json"
          count: { pattern: "\"status\": \"completed\"", exact: 1 }
  - name: "等结果通知横幅（run-then-notify 终态后投递「已完成」）"
    do: "waitForNotification"
    title: "验收脚本任务"
    body: "已完成"
    baseline: "scriptResult"
    timeoutMs: 60000
    expect:
      - label: "终态后投递了结果通知（kind=result）"
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: "cron_notified", kind: "result" }
      - label: "不投「到点」通知"
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: "/^.*\"event\":\"cron_notified\".*\"kind\":\"trigger\".*$/", exact: 0 }
  - name: "按真实结果通知台账模拟点击（仅验证应用端处理，不验证 OS 点击）"
    do: "simulateNotificationTap"
    task: "acc-script-rtn"
    kind: "result"
    timeoutMs: 30000
  - name: "收起通知中心，避免遮挡验收窗口"
    do: "closeNotificationCenter"
  - name: "等结果通知通过应用内处置链打开任务列表"
    do: "waitForFile"
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: "cron_click", task: "acc-script-rtn", ok: "true", action: "open-tasks", source: "in-process", simulated: "true" }
    timeoutMs: 30000
    expect:
      - label: "当前结果通知被处理，动作明确为打开任务列表"
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: "cron_click", task: "acc-script-rtn", ok: "true", action: "open-tasks", source: "in-process", simulated: "true" }
      - label: "点击没有走恢复会话（脚本运行无会话）"
        file: { path: "env:logs/*.jsonl", not: "\"action\":\"open-session\"" }
      - label: "点击不重跑（completed 记录仍只有一条）"
        file:
          path: "env:cron-state.json"
          count: { pattern: "\"status\": \"completed\"", exact: 1 }
      - label: "点击不重跑（脚本只发起过一次）"
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: "\"event\":\"cron_run_started\"", exact: 1 }
      - label: "任务列表打开（面板里有「全部任务」）"
        ax: { has: "全部任务" }
      - shot: "03-点击结果通知后"
---

# 1336-cron-script-run-then-notify

## 本场景在验什么

脚本任务 `run-then-notify` 的全链路（change add-cron-script-executor-dec22 tasks 7.1）：

1. 批准卡在任何档位都问人；采纳前**没有**授权记录、脚本文件、配置项（未采纳不落盘）；
2. 采纳后由 Lumir 写 `.lumir/scripts/`、写独立授权记录（`cron-script-approvals.json`，带指纹，**无正文**），配置里**没有**脚本正文与指纹；
3. 到点后台直接执行脚本：`cron_run_started(session=script)` → 运行记录 completed + 退出码 0 + 指纹 + 能力清单；脚本只在声明目录写成功；
4. 终态后投递结果通知；点击只唤起窗口并打开任务列表，**不恢复会话、不重跑**。

## 授权怎么来的

授权只来自第 1 步的批准卡真点击。套件**没有**任何预置授权的手段：`envWrite` / `mockFill` / `seed.envFiles` / `envChmod` 经 `envRelPath` 拒绝触碰 `cron-script-approvals.json`，`cronTaskEdit.set` 只收白名单字段，每场景开始前清空授权记录。

## 已知边界

- 保留 `waitForNotification` 验证横幅投递；通过验收包的 `simulateNotificationTap` 从真实台账读取本任务的 `result` 通知编号。不会要求人点击横幅。
- 必须命中同一任务 `action=open-tasks`、`source=in-process`、`simulated=true` 的成功记录，且面板出现「全部任务」，没有恢复会话或重跑。此处不证明系统点击或冷启动。
- 此场景未经真机运行（本批只做静态校验与单测）。
