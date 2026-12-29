---
id: "1339-cron-script-write-out-of-scope"
item: 1339
tier: "full"
title: "脚本越界写入：声明目录之外的 vault 目录写不进去，失败出现在「今天」时间线并显示被拒的 vault 相对路径（tasks 7.1）"
open: "harness-note.md"
marker: "HNL-ALPHA"
config:
  harness:
    provider: "mock"
    web_access: { enabled: false }
    fixture: "$fixtures/harness-mock-cron-script-acc-script-oos.json"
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
        file: { path: "env:config.json", not: "\"id\": \"acc-script-oos\"" }
      - shot: "01-批准卡"
  - name: "点「查看并确认」打开模态授权预览（卡上没有采纳钮）"
    do: "click"
    target: { role: "AXButton", name: "^查看并确认$" }
  - name: "等模态预览出现"
    do: "waitFor"
    waitFor: { has: ["确认脚本任务：acc-script-oos"] }
    expect:
      - label: "预览标题带任务 id（原生模态预览已打开）"
        ax: { has: "确认脚本任务：acc-script-oos" }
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
        file: { path: "env:config.json", has: "\"id\": \"acc-script-oos\"" }
      - label: "配置里没有脚本正文"
        file: { path: "env:config.json", not: "SCRIPT-MARK-OOS" }
      - label: "配置里没有脚本指纹字段（指纹只在独立授权记录里）"
        file: { path: "env:config.json", not: "script_sha256" }
      - label: "脚本由 Lumir 写入 .lumir/scripts/"
        file: { path: ".lumir/scripts/acc-script.sh", has: "SCRIPT-MARK-OOS" }
      - label: "授权记录里有该任务（经批准卡写入，不是套件预置）"
        file: { path: "env:cron-script-approvals.json", has: "\"task_id\": \"acc-script-oos\"" }
      - label: "授权记录带 64 位十六进制正文指纹"
        file: { path: "env:cron-script-approvals.json", has: "/\"fingerprint\":\\s*\"[0-9a-f]{64}\"/" }
      - label: "授权记录没有脚本正文"
        file: { path: "env:cron-script-approvals.json", not: "SCRIPT-MARK-OOS" }
      - label: "授权记录的网络档是 offline"
        file: { path: "env:cron-script-approvals.json", has: "\"network\": \"offline\"" }
      - label: "会话里没有 cron_task_rejected（采纳而非拒绝）"
        file: { path: "env:logs/*.jsonl", not: "cron_task_rejected" }
  - name: "等到点后的脚本运行到达终态（越界写被沙箱拒绝，运行终态 failed）"
    do: "waitForFile"
    waitForFile: { path: "env:cron-state.json", has: "/\"failure\":\\s*\\{\\s*(?:\"step\":\\s*\"run\",\\s*\"reason\":\\s*\"write_out_of_scope\"|\"reason\":\\s*\"write_out_of_scope\",\\s*\"step\":\\s*\"run\")\\s*\\}/" }
    timeoutMs: 180000
    expect:
      - label: "失败归类：脚本执行步骤（run）"
        file: { path: "env:cron-state.json", has: "/\"step\":\\s*\"run\"/" }
      - label: "终态 failed"
        file: { path: "env:cron-state.json", has: "\"status\": \"failed\"" }
      - label: "记录被拒目标"
        file: { path: "env:cron-state.json", has: "\"denied_path\": \"notes/out-of-scope.txt\"" }
      - label: "声明目录内的写入成功"
        file: { path: "logs/acc-in-scope.txt", has: "SCRIPT-MARK-OOS" }
      - label: "没有越界泄漏（泄漏探针文件不存在）"
        file: { path: "logs/leak.txt", exists: false }
      - label: "运行到达终态已写 last_fired（当日不自动重试）"
        file: { path: "env:cron-state.json", has: "/\"last_fired\":\\s*\"\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}\"/" }
      - label: "运行记录没有 vault 绝对路径"
        file: { path: "env:cron-state.json", not: "/tmp/lumir-m102-acceptance" }
      - label: "诊断：运行终态 ok=false 且 error 是失败原因码"
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: "cron_run_finished", task: "acc-script-oos", ok: "false", error: "write_out_of_scope" }
      - label: "被拒的 vault 内目标没有被创建"
        file: { path: "notes/out-of-scope.txt", exists: false }
      - shot: "02-越界失败"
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
      - label: "失败详情显示被拒目标：notes/out-of-scope.txt"
        ax: { has: "notes/out-of-scope.txt" }
      - shot: "03-看原因"
---

# 1339-cron-script-write-out-of-scope

脚本声明 `write_dirs: ["logs"]`，内容先在声明目录内写成功，再写 `notes/out-of-scope.txt`（声明之外）。沙箱拒绝后脚本以非零退出：

- 记录 `failed` / 步骤 `run` / 原因 `write_out_of_scope`，`denied_path` = `notes/out-of-scope.txt`；声明目录内的写入保留；
- 运行到达终态 ⇒ 写 `last_fired`（当日不自动重试）；
- 面板「今天」时间线的失败行点「看原因」显示 `notes/out-of-scope.txt`；
- 脚本自带泄漏探针：若沙箱没拦住，`logs/leak.txt` 会出现，断言它不存在。

## 已知边界

- **脚本里的越界写顺序（2026-12-29 真机修正）**：被拒路径取自 stderr 里**第一条** `Operation not permitted` 行
  （`src-tauri/src/harness/tools.rs:3196-3249` 的 `sandbox_write_denied_hint`），而 `/tmp` 探针的绝对路径会盖过
  vault 内的相对目标（那一跑报的是 `outside_vault`）。fixture 因此改成**先写 `notes/out-of-scope.txt`**、再跑 `/tmp`
  泄漏探针，并把 `/tmp` 那一跳的 stderr 用 `{ …; } 2>/dev/null` 收掉（否则它的绝对路径仍会抢先）；两条泄漏探针照旧
  在脚本退出前跑完——沙箱若没拦住任一处，`logs/leak.txt` 就会出现，「没有越界泄漏」这条断言仍能判红。
- 失败行在「今天」时间线、不在「等你处理」；modeline 指示钮的红色数字未做像素 / 文本断言（文案未定稿）。
- 此场景未经真机运行（本批只做静态校验与单测）。
