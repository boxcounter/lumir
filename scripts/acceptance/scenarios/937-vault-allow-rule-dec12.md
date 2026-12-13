---
id: "937-vault-allow-rule-dec12"
item: 937
tier: full
title: vault 命令规则 allow 免掉默认必审清单：review 档下 git push 命中 allow 规则直接执行、不送审（本地裸仓库作远端；change replace-permission-modes-with-review-tiers-dec12 tasks 6.1，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$env/mock/allow-rule.json"
    web_access:
      enabled: false
# 审查代批档；宽松沙箱（严格级别 .git 只读，vault 里的 git 提交要带 escalate——本场景判的是 allow 规则，不是提权）。
policy:
  tier: review
  sandbox: permissive
  commands:
    - { pattern: "git push *", decision: allow }
seed:
  envFiles:
    - path: mock/allow-rule.json
      from: "$fixtures/harness-mock-allow-rule.json"
steps:
  - name: 写入真实 mock 脚本（本地裸远端路径带本次运行记号）
    do: envWrite
    file: mock/allow-rule.json
    content: |
      {
        "version": 1,
        "responses": [
          {
            "text": "ALW 先把合成仓库和本地裸远端准备好。",
            "tool_calls": [
              {
                "id": "call_alw_init",
                "name": "cli_run",
                "arguments": "{\"command\":\"git\",\"args\":[\"init\",\"-q\"],\"purpose\":\"合成：在验收 vault 里初始化仓库\"}"
              },
              {
                "id": "call_alw_email",
                "name": "cli_run",
                "arguments": "{\"command\":\"git\",\"args\":[\"config\",\"user.email\",\"acc@example.invalid\"],\"purpose\":\"合成：设置提交身份（邮箱）\"}"
              },
              {
                "id": "call_alw_name",
                "name": "cli_run",
                "arguments": "{\"command\":\"git\",\"args\":[\"config\",\"user.name\",\"acc\"],\"purpose\":\"合成：设置提交身份（名字）\"}"
              },
              {
                "id": "call_alw_add",
                "name": "cli_run",
                "arguments": "{\"command\":\"git\",\"args\":[\"add\",\"notes/alw.md\"],\"purpose\":\"合成：暂存一份合成笔记\"}"
              },
              {
                "id": "call_alw_commit",
                "name": "cli_run",
                "arguments": "{\"command\":\"git\",\"args\":[\"commit\",\"-q\",\"-m\",\"alw synthetic commit\"],\"purpose\":\"合成：提交\"}"
              },
              {
                "id": "call_alw_bare",
                "name": "cli_run",
                "arguments": "{\"command\":\"git\",\"args\":[\"init\",\"-q\",\"--bare\",\"$outside/remote-$runTag.git\"],\"purpose\":\"合成：创建本地裸仓库代替真实远端\"}"
              },
              {
                "id": "call_alw_remote",
                "name": "cli_run",
                "arguments": "{\"command\":\"git\",\"args\":[\"remote\",\"add\",\"origin\",\"$outside/remote-$runTag.git\"],\"purpose\":\"合成：登记远端\"}"
              }
            ]
          },
          {
            "text": "ALW 现在推送：vault 规则 git push * 已声明 allow。",
            "tool_calls": [
              {
                "id": "call_alw_push",
                "name": "cli_run",
                "arguments": "{\"command\":\"git\",\"args\":[\"push\",\"origin\",\"HEAD:refs/heads/main\"],\"purpose\":\"合成：推送到本地裸远端（命中默认必审清单，但被 vault allow 规则免掉）\"}"
              }
            ]
          },
          {
            "text": "ALW 完成。"
          }
        ],
        "reviews": [
          {
            "text": "{\"decision\":\"deny\",\"rationale\":\"如果这条被送审，就一律拒绝：推送必须由 vault 规则免审。\"}"
          }
        ]
      }
  - name: 造合成笔记（待提交）
    do: vaultWrite
    file: notes/alw.md
    content: "ALW-NOTE\n"
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
      - label: 档位 chip 为审查代批、沙箱宽松（场景预置的策略）
        ax: { has: "/审批档位：审查代批（点击切换）[^\\n]*沙箱：宽松/" }
  - name: 抢前台（后台注入键盘整批丢键/错键会显著加剧——REVIEW.md「键盘注入丢键」条）
    do: focusWindow
    retries: 4
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|alw" }
    text: "alw"
  - name: 发送
    do: key
    key: enter
  - name: 等整轮收尾
    do: waitFor
    waitFor:
      has: ["ALW 完成。"]
    timeoutMs: 60000
    expect:
      - label: 推送真的到了本地裸远端（allow 规则让默认必审条目 git push 直接执行）
        file: { path: "$outside/remote-$runTag.git/refs/heads/main", exists: true }
      - label: 全程没有审查调用（allow 免掉默认清单条目：不送审；若规则没生效，push 会被 reviews 队列里的那条拒绝）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"kind":"review"/' }
      - label: 全程没有人的批准决定
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"decision":"(approved|rejected)"/' }
      - label: 推送那一条调用成功（ok=true）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { ok: true } }
      - label: 没有批准卡
        ax: { not: "要运行这条命令吗？" }
      - shot: 01-allow规则免审后推送成功

  - name: 收尾：删掉场景造的本地裸远端（只在 $outside 之下）
    do: vaultRm
    file: "$outside/remote-$runTag.git"
    recursive: true
---

# 937-vault-allow-rule —— vault 规则 `allow` 免掉默认必审清单

## 本场景在验什么

design §4：匹配先查 vault 规则再查内置默认清单，`allow` 只能免掉默认清单中的条目。`git push` 在默认清单里；
vault 策略里 `{ "pattern": "git push *", "decision": "allow" }` 让它在 `review` 档下**直接执行**，不交审查模型。
原先这条覆盖在退役的场景 75（全局 allow / deny）里，现在只有 Rust 单测有；本场景补真机一份
（review-c-ui-r1 UI-P3-4）。

## 区分度

mock 的 `reviews` 队列放了**一条拒绝**：如果 allow 规则没生效、push 被送审，就会被拒绝，裸远端里没有 `refs/heads/main`，
「审查调用 0 次」与「远端有提交」两条同时判红。远端是本地裸仓库（`git init --bare` 在 `$outside` 之下），
不碰网络、不碰真实仓库。

## 环境与副作用

合成 vault 里 `git init`（`resetVault` 下一场景清空 `.git/`）；裸远端在 `$outside` 下，场景末尾递归删除；
真实 vault 与 `~/.config/lumir` 不读写。
