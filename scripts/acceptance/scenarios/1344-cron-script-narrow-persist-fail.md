---
id: "1344-cron-script-narrow-persist-fail"
item: 1344
tier: "full"
title: "收窄持久化失败：授权记录无法原子落盘时不运行、授权记录保持原状（tasks 7.1）"
open: "harness-note.md"
marker: "HNL-ALPHA"
config:
  harness:
    provider: "mock"
    web_access: { enabled: false }
    fixture: "$fixtures/harness-mock-cron-script-acc-script-persist.json"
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
        ax: { has: "可写目录：2 个" }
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
        file: { path: "env:config.json", not: "\"id\": \"acc-script-persist\"" }
      - shot: "01-批准卡"
  - name: "点「查看并确认」打开模态授权预览（卡上没有采纳钮）"
    do: "click"
    target: { role: "AXButton", name: "^查看并确认$" }
  - name: "等模态预览出现"
    do: "waitFor"
    waitFor: { has: ["确认脚本任务：acc-script-persist"] }
    expect:
      - label: "预览标题带任务 id（原生模态预览已打开）"
        ax: { has: "确认脚本任务：acc-script-persist" }
      - label: "预览里列出可写目录（能力清单是批准对象）"
        ax: { has: "logs" }
      - label: "预览里列出第二个可写目录"
        ax: { has: "notes" }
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
        ax: { has: "声明的网站：x.invalid（仅说明用途，不限制访问）" }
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
        file: { path: "env:config.json", has: "\"id\": \"acc-script-persist\"" }
      - label: "配置里没有脚本正文"
        file: { path: "env:config.json", not: "SCRIPT-MARK-PERSIST" }
      - label: "配置里没有脚本指纹字段（指纹只在独立授权记录里）"
        file: { path: "env:config.json", not: "script_sha256" }
      - label: "脚本由 Lumir 写入 .lumir/scripts/"
        file: { path: ".lumir/scripts/acc-script.sh", has: "SCRIPT-MARK-PERSIST" }
      - label: "授权记录里有该任务（经批准卡写入，不是套件预置）"
        file: { path: "env:cron-script-approvals.json", has: "\"task_id\": \"acc-script-persist\"" }
      - label: "授权记录带 64 位十六进制正文指纹"
        file: { path: "env:cron-script-approvals.json", has: "/\"fingerprint\":\\s*\"[0-9a-f]{64}\"/" }
      - label: "授权记录没有脚本正文"
        file: { path: "env:cron-script-approvals.json", not: "SCRIPT-MARK-PERSIST" }
      - label: "授权记录的网络档是 outbound_unrestricted"
        file: { path: "env:cron-script-approvals.json", has: "\"network\": \"outbound_unrestricted\"" }
      - label: "会话里没有 cron_task_rejected（采纳而非拒绝）"
        file: { path: "env:logs/*.jsonl", not: "cron_task_rejected" }
  - name: "记下授权记录基线（approvalsWide）"
    do: "record"
    as: "approvalsWide"
    file: "env:cron-script-approvals.json"
  - name: "占住授权记录原子落盘的临时路径（宿主「临时文件 + rename」会因此写失败；这是路径占位，不是授权记录本身）"
    do: "envWrite"
    file: "cron-script-approvals.json.tmp/hold"
    content: "block\n"
  - name: "手改（纯收窄）并重启：宿主要收窄但落盘必失败"
    do: "restart"
    cronTaskEdit:
      id: "acc-script-persist"
      set: { write_dirs: ["logs"], net_hosts: [] }
  - name: "点击指示钮打开任务面板（收窄持久化失败）"
    do: "click"
    target: { role: "AXPopUpButton", name: "^定时任务" }
  - name: "展开「全部任务」"
    do: "click"
    target: { role: "AXButton", name: "全部任务" }
  - name: "打开任务行尾「…」菜单"
    do: "click"
    target: { role: "AXPopUpButton", name: "更多操作：验收脚本任务" }
  - name: "点「立即运行」（收窄持久化失败；来源 manual，不读写 last_fired）"
    do: "click"
    target: { role: "AXMenuItem", name: "^立即运行$" }
  - name: "等这次手动运行落记录（未发起，failed / start）"
    do: "waitForFile"
    waitForFile: { path: "env:cron-state.json", has: "/\"source\":\\s*\"manual\"/" }
    timeoutMs: 60000
    expect:
      - label: "终态 failed"
        file: { path: "env:cron-state.json", has: "\"status\": \"failed\"" }
      - label: "卡在「未发起」步骤（start）"
        file: { path: "env:cron-state.json", has: "/\"step\":\\s*\"start\"/" }
      - label: "失败原因：approval_required_for_script（装载期收窄落盘失败 ⇒ 该任务被封，运行一律按需重新批准拒绝）"
        file: { path: "env:cron-state.json", has: "/\"failure\":\\s*\\{\\s*(?:\"step\":\\s*\"start\",\\s*\"reason\":\\s*\"approval_required_for_script\"|\"reason\":\\s*\"approval_required_for_script\",\\s*\"step\":\\s*\"start\")\\s*\\}/" }
      - label: "脚本没有执行（不在未持久化的收窄状态下运行）"
        file: { path: "logs/acc-out.txt", exists: false }
      - label: "授权记录保持原状（逐字节不变，下次加载重试收窄）"
        file: { path: "env:cron-script-approvals.json", unchangedSince: "approvalsWide" }
      - label: "授权记录仍是宽范围（含 notes）"
        file: { path: "env:cron-script-approvals.json", has: "/notes\"/" }
      - label: "运行记录没有 vault 绝对路径"
        file: { path: "env:cron-state.json", not: "/tmp/lumir-m102-acceptance" }
      - shot: "02-持久化失败不运行"
---

# 1344-cron-script-narrow-persist-fail

宿主纯收窄授权记录时要「写临时文件 + rename」。场景在隔离配置目录里把临时路径 `cron-script-approvals.json.tmp` 占成**目录**（`envWrite` 写 `.tmp/hold`；它不是授权记录文件，`envRelPath` 的闸门不拦），使宿主写临时文件必然失败。重启并「立即运行」后：不运行（脚本没有执行）、记录 `failed` / `start`、授权记录逐字节不变、仍含宽范围——不会在未持久化的收窄状态下运行。

## 已知边界

- 原因码已按后端定稿：装载期收窄落盘失败（`LoadReconcile::PersistFailed`）把该任务登记为封锁，运行时直接以 `approval_required_for_script`（步骤 `start`）收口；与「不运行、授权记录逐字节不变」一起判，不再只判 `failed` + `start`。
- 每场景开始前 `resetCronScriptApprovals` 会清掉占位目录。

## 怎么制造「手改」

`do: restart` 的 `cronTaskEdit.set` 在应用已退出、尚未拉起的窗口里改 `config.json`（字段白名单：`write_dirs` / `net_hosts` / `interpreter` / `script_args` / `timeout` / `at` / `delivery` / `paused`）。授权记录套件**碰不到**：`envRelPath` 拒绝一切写盘动作触碰 `cron-script-approvals.json`，所以授权只来自批准卡的真点击。

## 已知边界

- 用「立即运行」触发（来源 manual）以免依赖时钟；「未发起类不写 `last_fired`」在本场景不可判（手动运行本就不写），该口径由 1338 的到点路径判。
- 此场景未经真机运行（本批只做静态校验与单测）。
