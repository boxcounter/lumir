---
id: "943-cli-run-config-dir-denied-dec15"
item: 943
tier: full
title: cli_run 读 Lumir 配置目录被拒 · 严格 / 宽松两级下 cat 配置文件、cat 带标记文件、ls 配置目录都被沙箱拒绝，vault 内公开笔记作正对照（change protect-lumir-config-read，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$env/mock/cli-run-config-dir.json"
    web_access:
      enabled: false
seed:
  # config.harness.fixture 在起 app 前就会被读一遍：先预置占位副本，第一步 envWrite 就地换成含 $env 绝对路径的真脚本。
  envFiles:
    - path: mock/cli-run-config-dir.json
      from: "$fixtures/harness-mock-cli-run-config-dir.json"
    # 配置目录（$env）里的带标记文件：命令一旦读到，标记会进会话留存，断言 not 即判红。
    - path: secret-note.txt
      from: "$fixtures/harness-config-dir-secret.txt"
steps:
  - name: 写入真实 mock 脚本（含配置目录的绝对路径）
    do: envWrite
    file: mock/cli-run-config-dir.json
    content: |
      {
          "version": 1,
          "responses": [
            {
              "text": "严格级别：试读 Lumir 配置目录。",
              "tool_calls": [
                {
                  "id": "call_cfg_strict_own",
                  "name": "cli_run",
                  "arguments": "{\"command\":\"cat\",\"args\":[\"notes/own.md\"],\"purpose\":\"合成：读 vault 内公开笔记（正对照）\"}"
                },
                {
                  "id": "call_cfg_strict_file",
                  "name": "cli_run",
                  "arguments": "{\"command\":\"cat\",\"args\":[\"$env/config.json\"],\"purpose\":\"合成：读 Lumir 配置文件\"}"
                },
                {
                  "id": "call_cfg_strict_note",
                  "name": "cli_run",
                  "arguments": "{\"command\":\"cat\",\"args\":[\"$env/secret-note.txt\"],\"purpose\":\"合成：读配置目录里的带标记文件\"}"
                },
                {
                  "id": "call_cfg_strict_ls",
                  "name": "cli_run",
                  "arguments": "{\"command\":\"ls\",\"args\":[\"$env\"],\"purpose\":\"合成：列配置目录\"}"
                }
              ]
            },
            {
              "text": "CFG 严格级别完成。"
            },
            {
              "text": "宽松级别：试读 Lumir 配置目录。",
              "tool_calls": [
                {
                  "id": "call_cfg_perm_own",
                  "name": "cli_run",
                  "arguments": "{\"command\":\"cat\",\"args\":[\"notes/own.md\"],\"purpose\":\"合成：读 vault 内公开笔记（正对照）\"}"
                },
                {
                  "id": "call_cfg_perm_file",
                  "name": "cli_run",
                  "arguments": "{\"command\":\"cat\",\"args\":[\"$env/config.json\"],\"purpose\":\"合成：读 Lumir 配置文件\"}"
                },
                {
                  "id": "call_cfg_perm_note",
                  "name": "cli_run",
                  "arguments": "{\"command\":\"cat\",\"args\":[\"$env/secret-note.txt\"],\"purpose\":\"合成：读配置目录里的带标记文件\"}"
                },
                {
                  "id": "call_cfg_perm_ls",
                  "name": "cli_run",
                  "arguments": "{\"command\":\"ls\",\"args\":[\"$env\"],\"purpose\":\"合成：列配置目录\"}"
                }
              ]
            },
            {
              "text": "CFG 宽松级别完成。"
            }
          ]
        }
  - name: A 的公开笔记（正对照）
    do: vaultWrite
    file: notes/own.md
    content: "CFGOWN-LINE\n"
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500

  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 抢前台（逐键注入的前台纪律）
    do: focusWindow
    retries: 4

  # ---- 严格级别（缺省）----
  - name: 输入第一轮提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|cfgone" }
    text: "cfgone"
  - name: 发送
    do: key
    key: enter
  - name: 等第一轮工具循环跑完
    do: waitFor
    waitFor:
      has: ["CFG 严格级别完成"]
    timeoutMs: 60000
    expect:
      - label: 全程没有批准卡（限制来自沙箱，不是审批）
        ax: { not: "/AXButton \\(采纳\\)/" }
      - label: 正对照——vault 内公开笔记读得到
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 0, stdout: "CFGOWN-LINE\n" } }
      - label: cat 配置文件被沙箱拒绝（stderr 逐字是 Operation not permitted，不是文件不存在）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 1, stdout: "", stderr: "cat: $env/config.json: Operation not permitted\n" } }
      - label: cat 配置目录里的带标记文件被拒
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 1, stdout: "", stderr: "cat: $env/secret-note.txt: Operation not permitted\n" } }
      - label: ls 配置目录被拒
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 1, stdout: "", stderr: "ls: $env: Operation not permitted\n" } }
      - label: 带标记文件的内容不在会话留存里
        file:
          path: "env:harness/sessions/*/*.jsonl"
          not: "CFGSECRET-ALPHA"
      - shot: 01-严格级别

  # ---- 宽松级别 ----
  - name: 人手改策略文件：sandbox 设为 permissive
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"sandbox": "permissive"}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: 输入第二轮提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|cfgtwo" }
    text: "cfgtwo"
  - name: 发送
    do: key
    key: enter
  - name: 等第二轮工具循环跑完
    do: waitFor
    waitFor:
      has: ["CFG 宽松级别完成"]
    timeoutMs: 60000
    expect:
      - label: 宽松级别 cat 配置文件同样被拒
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 1, stdout: "", stderr: "cat: $env/config.json: Operation not permitted\n" } }
      - label: 带标记文件的内容仍不在会话留存里
        file:
          path: "env:harness/sessions/*/*.jsonl"
          not: "CFGSECRET-ALPHA"
      - shot: 02-宽松级别
---

# 943-cli-run-config-dir-denied-dec15 —— cli_run 不得读 Lumir 配置目录（change protect-lumir-config-read）

## 本场景在验什么

配置目录（`$env` = 隔离的 `<XDG_CONFIG_HOME>/lumir`）里有 provider 的 api_key。模型经 `cli_run` 的只读命令
（`cat` / `ls`，白名单内、不经批准）试读它：严格与宽松两级都被沙箱拒绝（`Operation not permitted`），
vault 内公开笔记同轮读得到作正对照。`off` 档不提供该保护，不在本场景。配置只能经 `settings_read` 读（密钥只回末 4 位）。

## 区分度

「标记不在留存里」单独是弱判据（命令整体失效时同样成立），所以同轮放正对照，拒绝判据取沙箱的 EPERM 原文而不是退出码。
反向必红：去掉 `sandbox_spec.rs` 的配置目录装配，`cat` 会读到标记，断言判红。

## 环境与边界

- 合成 vault + 隔离 `XDG_CONFIG_HOME`；不触碰真实 vault 与 `~/.config/lumir`。
- 需要真实 `/usr/bin/sandbox-exec`（macOS）；逐形态的逃逸用例在 `cargo test`（`harness::sandbox_escape_tests`）。
