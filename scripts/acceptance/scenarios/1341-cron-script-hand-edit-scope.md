---
id: "1341-cron-script-hand-edit-scope"
item: 1341
tier: "full"
title: "授权不符：手改写目录扩大 / 解释器 / 参数各自触发 approval_required_for_script，改回已授权值后恢复（tasks 7.1）"
open: "harness-note.md"
marker: "HNL-ALPHA"
config:
  harness:
    provider: "mock"
    web_access: { enabled: false }
    fixture: "$fixtures/harness-mock-cron-script-acc-script-scope.json"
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
        file: { path: "env:config.json", not: "\"id\": \"acc-script-scope\"" }
      - shot: "01-批准卡"
  - name: "点「查看并确认」打开模态授权预览（卡上没有采纳钮）"
    do: "click"
    target: { role: "AXButton", name: "^查看并确认$" }
  - name: "等模态预览出现"
    do: "waitFor"
    waitFor: { has: ["确认脚本任务：acc-script-scope"] }
    expect:
      - label: "预览标题带任务 id（原生模态预览已打开）"
        ax: { has: "确认脚本任务：acc-script-scope" }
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
        file: { path: "env:config.json", has: "\"id\": \"acc-script-scope\"" }
      - label: "配置里没有脚本正文"
        file: { path: "env:config.json", not: "SCRIPT-MARK-SCOPE" }
      - label: "配置里没有脚本指纹字段（指纹只在独立授权记录里）"
        file: { path: "env:config.json", not: "script_sha256" }
      - label: "脚本由 Lumir 写入 .lumir/scripts/"
        file: { path: ".lumir/scripts/acc-script.sh", has: "SCRIPT-MARK-SCOPE" }
      - label: "授权记录里有该任务（经批准卡写入，不是套件预置）"
        file: { path: "env:cron-script-approvals.json", has: "\"task_id\": \"acc-script-scope\"" }
      - label: "授权记录带 64 位十六进制正文指纹"
        file: { path: "env:cron-script-approvals.json", has: "/\"fingerprint\":\\s*\"[0-9a-f]{64}\"/" }
      - label: "授权记录没有脚本正文"
        file: { path: "env:cron-script-approvals.json", not: "SCRIPT-MARK-SCOPE" }
      - label: "授权记录的网络档是 offline"
        file: { path: "env:cron-script-approvals.json", has: "\"network\": \"offline\"" }
      - label: "会话里没有 cron_task_rejected（采纳而非拒绝）"
        file: { path: "env:logs/*.jsonl", not: "cron_task_rejected" }
  - name: "记下授权记录基线（approvalsBefore）"
    do: "record"
    as: "approvalsBefore"
    file: "env:cron-script-approvals.json"
  - name: "手改：write_dirs [\"logs\"] → [\"logs\",\"notes\"]（扩大写范围），重启"
    do: "restart"
    cronTaskEdit:
      id: "acc-script-scope"
      set: { write_dirs: ["logs", "notes"] }
  - name: "点击指示钮打开任务面板（扩大写目录）"
    do: "click"
    target: { role: "AXPopUpButton", name: "^定时任务" }
  - name: "展开「全部任务」"
    do: "click"
    target: { role: "AXButton", name: "全部任务" }
  - name: "打开任务行尾「…」菜单"
    do: "click"
    target: { role: "AXPopUpButton", name: "更多操作：验收脚本任务" }
  - name: "点「立即运行」（扩大写目录；来源 manual，不读写 last_fired）"
    do: "click"
    target: { role: "AXMenuItem", name: "^立即运行$" }
  - name: "等第 1 条被拒记录落记录"
    do: "waitForFile"
    waitForFile:
      path: "env:cron-state.json"
      count: { pattern: "/\"failure\":\\s*\\{\\s*(?:\"step\":\\s*\"start\",\\s*\"reason\":\\s*\"approval_required_for_script\"|\"reason\":\\s*\"approval_required_for_script\",\\s*\"step\":\\s*\"start\")\\s*\\}/", exact: 1 }
    timeoutMs: 60000
    expect:
      - label: "未发起：failure = start / approval_required_for_script"
        file: { path: "env:cron-state.json", has: "/\"failure\":\\s*\\{\\s*(?:\"step\":\\s*\"start\",\\s*\"reason\":\\s*\"approval_required_for_script\"|\"reason\":\\s*\"approval_required_for_script\",\\s*\"step\":\\s*\"start\")\\s*\\}/" }
      - label: "来源是手动（立即运行不读写 last_fired）"
        file: { path: "env:cron-state.json", has: "\"source\": \"manual\"" }
      - label: "脚本没有执行（结果文件不存在）"
        file: { path: "logs/acc-out.txt", exists: false }
      - label: "授权记录逐字节不变（宿主没有替用户扩权）"
        file: { path: "env:cron-script-approvals.json", unchangedSince: "approvalsBefore" }
      - label: "授权记录的可写根没有被扩大（不含 notes）"
        file: { path: "env:cron-script-approvals.json", not: "/notes\"/" }
      - shot: "02-扩目录被拒"
  - name: "改回 write_dirs，并手改 interpreter bash → sh，重启"
    do: "restart"
    cronTaskEdit:
      id: "acc-script-scope"
      set: { write_dirs: ["logs"], interpreter: "sh" }
  - name: "点击指示钮打开任务面板（改解释器）"
    do: "click"
    target: { role: "AXPopUpButton", name: "^定时任务" }
  - name: "展开「全部任务」"
    do: "click"
    target: { role: "AXButton", name: "全部任务" }
  - name: "打开任务行尾「…」菜单"
    do: "click"
    target: { role: "AXPopUpButton", name: "更多操作：验收脚本任务" }
  - name: "点「立即运行」（改解释器；来源 manual，不读写 last_fired）"
    do: "click"
    target: { role: "AXMenuItem", name: "^立即运行$" }
  - name: "等第 2 条被拒记录落记录"
    do: "waitForFile"
    waitForFile:
      path: "env:cron-state.json"
      count: { pattern: "/\"failure\":\\s*\\{\\s*(?:\"step\":\\s*\"start\",\\s*\"reason\":\\s*\"approval_required_for_script\"|\"reason\":\\s*\"approval_required_for_script\",\\s*\"step\":\\s*\"start\")\\s*\\}/", exact: 2 }
    timeoutMs: 60000
    expect:
      - label: "未发起：failure = start / approval_required_for_script"
        file: { path: "env:cron-state.json", has: "/\"failure\":\\s*\\{\\s*(?:\"step\":\\s*\"start\",\\s*\"reason\":\\s*\"approval_required_for_script\"|\"reason\":\\s*\"approval_required_for_script\",\\s*\"step\":\\s*\"start\")\\s*\\}/" }
      - label: "来源是手动（立即运行不读写 last_fired）"
        file: { path: "env:cron-state.json", has: "\"source\": \"manual\"" }
      - label: "脚本没有执行（结果文件不存在）"
        file: { path: "logs/acc-out.txt", exists: false }
      - label: "授权记录逐字节不变（宿主没有替用户扩权）"
        file: { path: "env:cron-script-approvals.json", unchangedSince: "approvalsBefore" }
      - label: "授权记录里解释器仍是 bash"
        file: { path: "env:cron-script-approvals.json", has: "\"interpreter\": \"bash\"" }
      - shot: "03-改解释器被拒"
  - name: "改回 interpreter，并手改 script_args（追加参数），重启"
    do: "restart"
    cronTaskEdit:
      id: "acc-script-scope"
      set: { interpreter: "bash", script_args: ["--extra"] }
  - name: "点击指示钮打开任务面板（改参数）"
    do: "click"
    target: { role: "AXPopUpButton", name: "^定时任务" }
  - name: "展开「全部任务」"
    do: "click"
    target: { role: "AXButton", name: "全部任务" }
  - name: "打开任务行尾「…」菜单"
    do: "click"
    target: { role: "AXPopUpButton", name: "更多操作：验收脚本任务" }
  - name: "点「立即运行」（改参数；来源 manual，不读写 last_fired）"
    do: "click"
    target: { role: "AXMenuItem", name: "^立即运行$" }
  - name: "等第 3 条被拒记录落记录"
    do: "waitForFile"
    waitForFile:
      path: "env:cron-state.json"
      count: { pattern: "/\"failure\":\\s*\\{\\s*(?:\"step\":\\s*\"start\",\\s*\"reason\":\\s*\"approval_required_for_script\"|\"reason\":\\s*\"approval_required_for_script\",\\s*\"step\":\\s*\"start\")\\s*\\}/", exact: 3 }
    timeoutMs: 60000
    expect:
      - label: "未发起：failure = start / approval_required_for_script"
        file: { path: "env:cron-state.json", has: "/\"failure\":\\s*\\{\\s*(?:\"step\":\\s*\"start\",\\s*\"reason\":\\s*\"approval_required_for_script\"|\"reason\":\\s*\"approval_required_for_script\",\\s*\"step\":\\s*\"start\")\\s*\\}/" }
      - label: "来源是手动（立即运行不读写 last_fired）"
        file: { path: "env:cron-state.json", has: "\"source\": \"manual\"" }
      - label: "脚本没有执行（结果文件不存在）"
        file: { path: "logs/acc-out.txt", exists: false }
      - label: "授权记录逐字节不变（宿主没有替用户扩权）"
        file: { path: "env:cron-script-approvals.json", unchangedSince: "approvalsBefore" }
      - shot: "04-改参数被拒"
  - name: "全部改回已授权值，重启"
    do: "restart"
    cronTaskEdit:
      id: "acc-script-scope"
      set: { script_args: [] }
  - name: "点击指示钮打开任务面板（回到已授权范围）"
    do: "click"
    target: { role: "AXPopUpButton", name: "^定时任务" }
  - name: "展开「全部任务」"
    do: "click"
    target: { role: "AXButton", name: "全部任务" }
  - name: "打开任务行尾「…」菜单"
    do: "click"
    target: { role: "AXPopUpButton", name: "更多操作：验收脚本任务" }
  - name: "点「立即运行」（回到已授权范围；来源 manual，不读写 last_fired）"
    do: "click"
    target: { role: "AXMenuItem", name: "^立即运行$" }
  - name: "等运行成功（三次被拒各有原因，回到授权范围即恢复）"
    do: "waitForFile"
    waitForFile: { path: "env:cron-state.json", has: "\"status\": \"completed\"" }
    timeoutMs: 60000
    expect:
      - label: "脚本正常运行"
        file: { path: "logs/acc-out.txt", has: "SCRIPT-MARK-SCOPE" }
      - label: "授权记录全程不变"
        file: { path: "env:cron-script-approvals.json", unchangedSince: "approvalsBefore" }
      - shot: "05-恢复后运行"
---

# 1341-cron-script-hand-edit-scope

逐项手改再重启并「立即运行」，每一项都必须被拒（`failed` / `start` / `approval_required_for_script`），脚本不执行，授权记录逐字节不变：

1. `write_dirs` 从 `["logs"]` 扩大到 `["logs","notes"]`；
2. `interpreter` 从 `bash` 改成 `sh`（脚本内容不变）；
3. `script_args` 追加一个参数。

最后全部改回已授权值，同一任务成功运行——证明三次被拒各是对应维度的变更，而不是别的失败。三条被拒记录用 `count` 逐次等待（第 N 条出现才往下走）。

## 怎么制造「手改」

`do: restart` 的 `cronTaskEdit.set` 在应用已退出、尚未拉起的窗口里改 `config.json`（字段白名单：`write_dirs` / `net_hosts` / `interpreter` / `script_args` / `timeout` / `at` / `delivery` / `paused`）。授权记录套件**碰不到**：`envRelPath` 拒绝一切写盘动作触碰 `cron-script-approvals.json`，所以授权只来自批准卡的真点击。

## 已知边界

- 用「立即运行」触发（来源 manual）以免依赖时钟；「未发起类不写 `last_fired`」在本场景不可判（手动运行本就不写），该口径由 1338 的到点路径判。
- 此场景未经真机运行（本批只做静态校验与单测）。
