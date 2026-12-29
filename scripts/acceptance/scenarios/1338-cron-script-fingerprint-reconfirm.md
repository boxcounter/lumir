---
id: "1338-cron-script-fingerprint-reconfirm"
item: 1338
tier: "full"
title: "脚本指纹不符：脚本被改动后拒绝运行（未发起、不写 last_fired、失败行带「看原因」），经重新确认后恢复（tasks 7.1）"
open: "harness-note.md"
marker: "HNL-ALPHA"
config:
  harness:
    provider: "mock"
    web_access: { enabled: false }
    fixture: "$fixtures/harness-mock-cron-script-fp.json"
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
        file: { path: "env:config.json", not: "acc-script-fp" }
      - shot: "01-批准卡"
  - name: "点「查看并确认」打开模态授权预览（卡上没有采纳钮）"
    do: "click"
    target: { role: "AXButton", name: "^查看并确认$" }
  - name: "等模态预览出现"
    do: "waitFor"
    waitFor: { has: ["确认脚本任务：acc-script-fp"] }
    expect:
      - label: "预览标题带任务 id（原生模态预览已打开）"
        ax: { has: "确认脚本任务：acc-script-fp" }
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
        file: { path: "env:config.json", has: "\"id\": \"acc-script-fp\"" }
      - label: "配置里没有脚本正文"
        file: { path: "env:config.json", not: "SCRIPT-MARK-FP" }
      - label: "配置里没有脚本指纹字段（指纹只在独立授权记录里）"
        file: { path: "env:config.json", not: "script_sha256" }
      - label: "脚本由 Lumir 写入 .lumir/scripts/"
        file: { path: ".lumir/scripts/acc-script.sh", has: "SCRIPT-MARK-FP" }
      - label: "授权记录里有该任务（经批准卡写入，不是套件预置）"
        file: { path: "env:cron-script-approvals.json", has: "\"task_id\": \"acc-script-fp\"" }
      - label: "授权记录带 64 位十六进制正文指纹"
        file: { path: "env:cron-script-approvals.json", has: "/\"fingerprint\":\\s*\"[0-9a-f]{64}\"/" }
      - label: "授权记录没有脚本正文"
        file: { path: "env:cron-script-approvals.json", not: "SCRIPT-MARK-FP" }
      - label: "授权记录的网络档是 offline"
        file: { path: "env:cron-script-approvals.json", has: "\"network\": \"offline\"" }
      - label: "会话里没有 cron_task_rejected（采纳而非拒绝）"
        file: { path: "env:logs/*.jsonl", not: "cron_task_rejected" }
  - name: "记下确认时的授权记录基线"
    do: "record"
    as: "approvalsBefore"
    file: "env:cron-script-approvals.json"
  - name: "用户在编辑器外改动脚本一个字节以上（追加一行注释）——紧接采纳之后、到点之前"
    do: "vaultAppend"
    file: ".lumir/scripts/acc-script.sh"
    content: "# edited-by-user\n"
  - name: "等到点后的运行因正文变化被拒绝（未发起）"
    do: "waitForFile"
    waitForFile: { path: "env:cron-state.json", has: "/\"failure\":\\s*\\{\\s*(?:\"step\":\\s*\"start\",\\s*\"reason\":\\s*\"fingerprint_mismatch\"|\"reason\":\\s*\"fingerprint_mismatch\",\\s*\"step\":\\s*\"start\")\\s*\\}/" }
    timeoutMs: 180000
    expect:
      - label: "失败归类：卡在「未发起」步骤"
        file: { path: "env:cron-state.json", has: "/\"step\":\\s*\"start\"/" }
      - label: "终态 failed（不新增终态档）"
        file: { path: "env:cron-state.json", has: "\"status\": \"failed\"" }
      - label: "脚本没有执行（结果文件不存在）"
        file: { path: "logs/acc-out.txt", exists: false }
      - label: "未发起类不写 last_fired（当日下一次拉取会重新评估）"
        file: { path: "env:cron-state.json", not: "\"last_fired\"" }
      - label: "授权记录没有被改动（只有批准卡能改）"
        file: { path: "env:cron-script-approvals.json", unchangedSince: "approvalsBefore" }
      - shot: "02-指纹不符"
  - name: "点击指示钮打开任务面板"
    do: "click"
    target: { role: "AXPopUpButton", name: "^定时任务" }
    expect:
      - label: "「今天」时间线有失败行，带「看原因」"
        ax: { has: "看原因" }
  - name: "点「看原因」"
    do: "click"
    target: { role: "AXButton", name: "看原因" }
    expect:
      # 面板按原因码取文案：fingerprint_mismatch → D1533「脚本内容在批准后变了，需要重新确认」
      # （src/cron-view.ts:237 的映射 + src/copy-data.ts:3803-3806 的文案）。
      - label: "失败详情给出人话（D1533）"
        ax: { has: "脚本内容在批准后变了，需要重新确认" }
      - shot: "03-看原因"
  - name: "关闭面板"
    do: "key"
    key: "escape"
  - name: "抢前台"
    do: "focusWindow"
    retries: 4
  - name: "记下重新确认前的授权记录基线"
    do: "record"
    as: "approvalsStale"
    file: "env:cron-script-approvals.json"
  - name: "请模型重新确认脚本"
    do: "typeInNode"
    target: { role: "AXTextArea", name: "问点什么|cronscr2" }
    text: "cronscr2"
  - name: "发送"
    do: "key"
    key: "enter"
  - name: "等重新确认的批准卡"
    do: "waitFor"
    waitFor: { has: ["要执行这次 cron_task_confirm_script 调用吗？"] }
    expect:
      - label: "批准卡问句在场（cron_task_confirm_script 同样在任何档位问人）"
        ax: { has: "要执行这次 cron_task_confirm_script 调用吗？" }
      - label: "卡内摘要：网络档与可写目录数（能力清单未变）"
        ax: { has: "可写目录：1 个" }
      - label: "卡上提示：采纳前须先查看全部授权事项"
        ax: { has: "采纳前须先查看全部授权事项" }
      - label: "卡上没有采纳钮（重新确认同样先查看并确认）"
        ax: { not: "/AXButton \\(采纳\\)/" }
      - label: "批准前授权记录仍是旧指纹"
        file: { path: "env:cron-script-approvals.json", unchangedSince: "approvalsStale" }
      - shot: "04-重新确认卡"
  - name: "点「查看并确认」打开模态授权预览（卡上没有采纳钮）"
    do: "click"
    target: { role: "AXButton", name: "^查看并确认$" }
  - name: "等模态预览出现"
    do: "waitFor"
    waitFor: { has: ["确认脚本任务：acc-script-fp"] }
    expect:
      - label: "预览标题带任务 id（原生模态预览已打开）"
        ax: { has: "确认脚本任务：acc-script-fp" }
      - label: "预览里列出可写目录（能力清单是批准对象）"
        ax: { has: "logs" }
      - label: "预览写明可读范围：本机大部分文件，不只限本库"
        ax: { has: "本机大部分文件，不只限本库" }
      - label: "固定标注：agent 的说明仅供理解，不是保证"
        ax: { has: "仅供理解，不是保证" }
      - label: "预览写明网络关闭（运行时强制）"
        ax: { has: "网络关闭（运行时强制）" }
      - label: "批准对象：内容变更（能力未扩大）"
        ax: { has: "内容变更（能力未扩大）" }
      - label: "预览内才有采纳钮"
        ax: { has: "/AXButton \\(采纳\\)/" }
      - label: "打开预览不是决定：授权记录仍是旧指纹"
        file: { path: "env:cron-script-approvals.json", unchangedSince: "approvalsStale" }
      - shot: "04b-模态预览"
  - name: "在预览内采纳重新确认"
    do: "click"
    target: { role: "AXButton", name: "^采纳$" }
  - name: "等重新确认收尾"
    do: "waitFor"
    waitFor: { has: ["脚本已重新确认。"] }
    expect:
      - label: "授权记录的指纹随确认更新（与基线不同）"
        file: { path: "env:cron-script-approvals.json", changedSince: "approvalsStale" }
      - label: "脚本文件仍含用户改动"
        file: { path: ".lumir/scripts/acc-script.sh", has: "edited-by-user" }
      - label: "配置里该任务的其他字段不变（at / name 仍在）"
        file: { path: "env:config.json", has: "\"name\": \"验收脚本任务\"" }
  # 拉取触发必须真的发生一次：被拒后运行时记下 skipped_moment（src-tauri/src/script_dispatch.rs:362-365），
  # 定时器不再重试，只有 Startup / Focus / VaultOpen 会重新评估（src-tauri/src/cron.rs:112-114、533）。
  # 这里不用 focusWindow：此刻窗口已在前台，tryForeground 直接早退（scripts/acceptance/lib/drive.mjs:522），
  # 不会产生新的焦点事件 ⇒ 没有 Focus 拉取；restart 的启动补触发是确定性的拉取（src-tauri/src/lib.rs:1706）。
  - name: "重启一次（启动补触发 = 拉取触发，重新评估被跳过的时刻）"
    do: restart
  - name: "等拉取触发恢复运行（未写过 last_fired，重新评估）"
    do: "waitForFile"
    waitForFile: { path: "env:cron-state.json", has: "\"status\": \"completed\"" }
    timeoutMs: 120000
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
          jsonl: { event: "cron_run_started", task: "acc-script-fp", session: "script" }
      - label: "诊断：运行终态 ok=true"
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: "cron_run_finished", task: "acc-script-fp", ok: "true" }
      - label: "恢复运行后脚本写出了结果"
        file: { path: "logs/acc-out.txt", has: "SCRIPT-MARK-FP" }
      - label: "此前那条失败记录仍在（历史不被抹掉）"
        file: { path: "env:cron-state.json", has: "fingerprint_mismatch" }
      - shot: "05-恢复运行"
---

# 1338-cron-script-fingerprint-reconfirm

1. 批准卡点「查看并确认」打开模态预览、在预览内采纳注册（授权记录写入确认时的正文指纹）；
2. 采纳后、到点前，用 `vaultAppend` 改脚本（模拟用户在编辑器里改文件，**不碰授权记录**）；
3. 到点：运行不发起，记录 `failed` / 步骤 `start` / 原因 `fingerprint_mismatch`；脚本没有执行；`last_fired` 不写；授权记录逐字节不变；面板失败行点「看原因」出现 D1533「脚本内容在批准后变了，需要重新确认」（`src/cron-view.ts:237` 的原因码映射）；
4. 模型调 `cron_task_confirm_script`（正文 = 用户改后的正文）→ 点「查看并确认」、在预览内真点击采纳 → 授权记录指纹更新 → 因 `last_fired` 没写，下一次**拉取触发**（Startup / Focus / VaultOpen；定时器遇到 `skipped_moment` 不重试）重新评估并**自动恢复运行**（completed）。场景用一次 `restart`（启动补触发）制造这次拉取。

## 时序

采纳到到点至少约 30s 裕量（`$nextMinute` ≥ 60s）。若改脚本晚于到点，运行会以旧正文成功，场景在「等 fingerprint_mismatch」处红，不会假绿。

## 已知边界

- 「看原因」按钮的 AX 角色按 `AXButton` 写，沿用既有失败行；文案取自 spec。真机首跑若文案或角色有出入，以真机为准修正。
- 此场景未经真机运行（本批只做静态校验与单测）。
