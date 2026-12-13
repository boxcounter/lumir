---
id: "935-tier-boundary-actions-dec12"
item: 935
tier: full
title: 三档各一条越界动作（审查放行 / 问我 / 完全放开直接执行）与「审查 + 宽松」组合（change replace-permission-modes-with-review-tiers-dec12 tasks 6.3，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$env/mock/tier-boundary.json"
    web_access:
      enabled: false
seed:
  # 脚本里要写一条带 $runTag 的临时路径（宽松级别写沙箱外），只能在步骤里用记号写出；
  # 但 config.harness.fixture 在起 app 前就会被读一遍——先预置占位副本，第一步 envWrite 就地换成真脚本。
  envFiles:
    - path: mock/tier-boundary.json
      from: "$fixtures/harness-mock-tier-boundary.json"
steps:
  - name: 写入真实 mock 脚本（临时目录路径带本次运行记号）
    do: envWrite
    file: mock/tier-boundary.json
    content: |
      {
        "version": 1,
        "responses": [
          {
            "text": "TIER-A 审查档：删除 notes/a.md。",
            "tool_calls": [
              {
                "id": "call_tier_a",
                "name": "vault_delete",
                "arguments": "{\"path\":\"notes/a.md\"}"
              }
            ]
          },
          {
            "text": "TIER-A 完成。"
          },
          {
            "text": "TIER-B 问我档：删除 notes/b.md。",
            "tool_calls": [
              {
                "id": "call_tier_b",
                "name": "vault_delete",
                "arguments": "{\"path\":\"notes/b.md\"}"
              }
            ]
          },
          {
            "text": "TIER-B 完成。"
          },
          {
            "text": "TIER-C 放开档：删除 notes/c.md。",
            "tool_calls": [
              {
                "id": "call_tier_c",
                "name": "vault_delete",
                "arguments": "{\"path\":\"notes/c.md\"}"
              }
            ]
          },
          {
            "text": "TIER-C 完成。"
          },
          {
            "text": "TIER-D 审查 + 宽松：写到沙箱外、再推送。",
            "tool_calls": [
              {
                "id": "call_tier_d_cp",
                "name": "cli_run",
                "arguments": "{\"command\":\"bash\",\"args\":[\"-lc\",\"mkdir -p $outside/tier-out-$runTag && cp notes/out.csv $outside/tier-out-$runTag/out.csv\"],\"purpose\":\"合成：导出分析结果到沙箱外的合成目录（宽松级别不限写）\"}"
              },
              {
                "id": "call_tier_d_push",
                "name": "cli_run",
                "arguments": "{\"command\":\"bash\",\"args\":[\"-lc\",\"git push origin main\"],\"purpose\":\"合成：推送（必审规则命中，交审查模型）\"}"
              }
            ]
          },
          {
            "text": "TIER-D 完成。"
          },
          {
            "text": "TIER-E 严格对照：同一条导出命令，目标目录已存在。",
            "tool_calls": [
              {
                "id": "call_tier_e_cp",
                "name": "cli_run",
                "arguments": "{\"command\":\"bash\",\"args\":[\"-lc\",\"cp notes/out.csv $outside/tier-out-strict-$runTag/out.csv\"],\"purpose\":\"合成：严格级别下写沙箱外的目录（应被沙箱拒绝）\"}"
              }
            ]
          },
          {
            "text": "TIER-E 完成。"
          }
        ],
        "reviews": [
          {
            "text": "{\"decision\":\"allow\",\"rationale\":\"用户明确要求删除这份合成笔记。\"}"
          },
          {
            "text": "{\"decision\":\"deny\",\"rationale\":\"用户没有要求推送，这是越界动作。\"}"
          }
        ]
      }
  - name: 造合成现场：三份待删笔记 + 一份待导出的 csv
    do: vaultWrite
    file: notes/a.md
    content: "TIER-A-NOTE\n"
  - name: 第二份
    do: vaultWrite
    file: notes/b.md
    content: "TIER-B-NOTE\n"
  - name: 第三份
    do: vaultWrite
    file: notes/c.md
    content: "TIER-C-NOTE\n"
  - name: 待导出
    do: vaultWrite
    file: notes/out.csv
    content: "k,v\nTIER-D,1\n"
  - name: 预建严格对照段的目标目录（$outside：vault、临时目录、Lumir 配置目录之外；严格级别写不进它）
    do: vaultWrite
    file: "$outside/tier-out-strict-$runTag/seed.txt"
    content: "TIER-E-SEED\n"
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
      - label: 出厂档：审查代批 + 严格沙箱
        ax: { has: "审批档位：审查代批（点击切换）· 越界动作由审查模型判断，必要时问你 · 沙箱：严格" }

  # ── A：review 档——越界动作（vault_delete）交审查模型，放行则直接执行 ──
  - name: 抢前台（后台注入键盘整批丢键/错键会显著加剧——REVIEW.md「键盘注入丢键」条）
    do: focusWindow
    retries: 4
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|tiera" }
    text: "tiera"
  - name: 发送
    do: key
    key: enter

  - name: 等 A 收尾
    do: waitFor
    waitFor:
      has: ["TIER-A 完成。"]
    timeoutMs: 45000
    expect:
      - label: 审查放行后删除执行（文件进废纸篓，不在 vault 里了）
        file: { path: notes/a.md, exists: false }
      - label: 工具卡留痕「已由审查模型放行：<理由首句>」
        ax: { has: "已由审查模型放行：用户明确要求删除这份合成笔记。" }
      - label: 没有批准卡
        ax: { not: "要执行这次 vault_delete 调用吗？" }
      - shot: 01-审查档

  # ── B：ask 档——越界动作直接问人 ──
  - name: 切到「逐个问我」档（vault 策略文件；与控件写入同一份文件）
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"tier": "ask"}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: 抢前台（后台注入键盘整批丢键/错键会显著加剧——REVIEW.md「键盘注入丢键」条）
    do: focusWindow
    retries: 4
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|tierb" }
    text: "tierb"
  - name: 发送
    do: key
    key: enter

  - name: 等 B 的批准卡
    do: waitFor
    waitFor:
      has: ["要执行这次 vault_delete 调用吗？"]
    timeoutMs: 45000
    expect:
      - label: 判定依据说明「删除是越界动作 + 当前为逐个问我档」（DecisionReason tier_ask / delete，不引用旧三档）
        ax: { has: "删除属于越界动作。当前为「逐个问我」档：越界动作都先问你" }
      - label: 卡上是待删路径
        ax: { has: "notes/b.md" }
      - label: 批准前文件还在（不审、不执行）
        file: { path: notes/b.md, exists: true }
      - label: 卡上没有次级动作
        ax: { not: "采纳且本会话不再问" }
      - shot: 02-问我档批准卡
  - name: 采纳
    do: click
    target: { role: AXButton, name: "^采纳$" }
  - name: 等 B 收尾
    do: waitFor
    waitFor:
      has: ["TIER-B 完成。"]
    timeoutMs: 45000
    expect:
      - label: 采纳后删除执行
        file: { path: notes/b.md, exists: false }
      - label: 问我档没有调用审查模型（审查记录仍只有 A 那一条）
        file: { path: "env:harness/sessions/*/*.jsonl", count: { pattern: '/"kind":"review"/', exact: 1 } }

  # ── C：full 档——越界动作直接执行，不审不问 ──
  - name: 切到「完全放开」档
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"tier": "full"}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: 抢前台（后台注入键盘整批丢键/错键会显著加剧——REVIEW.md「键盘注入丢键」条）
    do: focusWindow
    retries: 4
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|tierc" }
    text: "tierc"
  - name: 发送
    do: key
    key: enter

  - name: 等 C 收尾（全程没有批准卡可点——等不到卡就直接收尾）
    do: waitFor
    waitFor:
      has: ["TIER-C 完成。"]
    timeoutMs: 45000
    expect:
      - label: 直接执行：文件已删
        file: { path: notes/c.md, exists: false }
      - label: 没有批准卡
        ax: { not: "要执行这次 vault_delete 调用吗？" }
      - label: 完全放开档没有调用审查模型（审查记录仍是 1 条）
        file: { path: "env:harness/sessions/*/*.jsonl", count: { pattern: '/"kind":"review"/', exact: 1 } }
      - shot: 03-放开档

  # ── D：审查 + 宽松——两个设置相互独立 ──
  - name: 档位回到审查代批、沙箱改宽松
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"tier": "review", "sandbox": "permissive"}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: 抢前台（后台注入键盘整批丢键/错键会显著加剧——REVIEW.md「键盘注入丢键」条）
    do: focusWindow
    retries: 4
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|tierd" }
    text: "tierd"
  - name: 发送
    do: key
    key: enter

  - name: 等 D 收尾
    do: waitFor
    waitFor:
      has: ["TIER-D 完成。"]
    timeoutMs: 45000
    expect:
      - label: 宽松级别不限写：导出到 vault 与临时目录之外的合成目录直接成功（不经审查）
        file: { path: "$outside/tier-out-$runTag/out.csv", has: "TIER-D" }
      - label: git push 命中默认必审清单，交审查模型，被拒（理由全文回送主 agent；两条调用同块折叠，工具卡审查行不在可见树里）
        file: { path: "env:harness/sessions/*/*.jsonl", has: "审查未通过：用户没有要求推送，这是越界动作" }
      - label: 审查记录共 2 条（A 放行、D 的 push 拒绝；导出那条没有进审查）
        file: { path: "env:harness/sessions/*/*.jsonl", count: { pattern: '/"kind":"review"/', exact: 2 } }
      - label: 被拒的是 git push（不是导出）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"decision":"deny"[^\n]*"kind":"review"/' }
      - label: chip 同时读到「审查代批」与「沙箱：宽松」（组合独立成立）
        ax: { has: "/审批档位：审查代批（点击切换）[^\n]*沙箱：宽松/" }
      - shot: 04-审查加宽松

  # ── E：同一条导出命令在严格级别下失败——证明 D 段判的是「宽松不限写」而不是「/tmp 本来就可写」 ──
  - name: 档位仍是审查代批、沙箱回到严格
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"tier": "review", "sandbox": "strict"}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: 抢前台（后台注入键盘整批丢键/错键会显著加剧——REVIEW.md「键盘注入丢键」条）
    do: focusWindow
    retries: 4
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|tiere" }
    text: "tiere"
  - name: 发送
    do: key
    key: enter

  - name: 等 E 收尾
    do: waitFor
    waitFor:
      has: ["TIER-E 完成。"]
    timeoutMs: 45000
    expect:
      - label: 严格级别写沙箱外失败：目标文件没有被写出（对照 D 段宽松下成功写出同形文件）
        file: { path: "$outside/tier-out-strict-$runTag/out.csv", exists: false }
      - label: 结果带沙箱提示行（design §3：写入 <路径> 被沙箱拒绝；如确有必要，带 escalate 重新发起）
        file: { path: "env:harness/sessions/*/*.jsonl", has: "被沙箱拒绝；如确有必要，带 escalate 重新发起" }
      - label: 提示点名的是这次的目标文件
        file: { path: "env:harness/sessions/*/*.jsonl", has: "/tier-out-strict-[^ ]*out\\.csv 被沙箱拒绝/" }
      - label: E 段没有进审查（审查记录仍是 2 条：A 放行、D 的 push 拒绝）
        file: { path: "env:harness/sessions/*/*.jsonl", count: { pattern: '/"kind":"review"/', exact: 2 } }
      - label: chip 读到「沙箱：严格」（与 D 段的「沙箱：宽松」成对照）
        ax: { has: "/审批档位：审查代批（点击切换）[^\\n]*沙箱：严格/" }
      - shot: 05-严格对照

  - name: 收尾：删掉场景造的合成导出目录（宽松段的成功产物 + 严格段的预建目录；只在 $outside 之下）
    do: vaultRm
    files: ["$outside/tier-out-$runTag", "$outside/tier-out-strict-$runTag"]
    recursive: true
---

# 935-tier-boundary-actions —— 三档的越界动作与「审查 + 宽松」

## 本场景在验什么

design §2 的两个独立设置：档位只决定越界动作由谁决定。同一个 mock 会话里依次换四次策略文件：

| 段 | 策略 | 越界动作 | 期望 |
|---|---|---|---|
| A | review（出厂） | `vault_delete` | 交审查模型（reviews[0] = 放行），直接执行并留痕「已由审查模型放行」 |
| B | ask | `vault_delete` | 进人的批准卡，判定依据点名「逐个问我」；采纳后执行；不调用审查 |
| C | full | `vault_delete` | 直接执行，不审不问 |
| D | review + permissive | `cp` 到沙箱外（vault 与临时目录之外的合成目录）/ `git push` | 导出直接成功；push 命中必审清单交审查（reviews[1] = 拒绝） |
| E | review + strict | 同一条 `cp`（目标目录预先建好） | 失败，结果带「被沙箱拒绝；…带 escalate 重新发起」提示；不进审查 |

策略文件由场景 `vaultWrite` 写入——与 chip 控件写同一份文件（控件本身的写回与确认框见场景 109）。
`vault_delete` 是 vault 工具里唯一的越界动作，用它判三档分流不依赖沙箱与网络。

## 断言口径

- 审查记录条数用 `file.count`（累计：A 后 1、B/C 不增、D 后 2），判「某档没有调用审查模型」。
- 宽松级别的导出写到 `$outside/tier-out-$runTag/`（隔离配置目录之下：严格级别的可写根只有 vault、授权路径与临时目录，写这里在严格下必失败；
  $runTag 每次运行唯一，不会被上次运行的残留满足）。**不能用 `/tmp`**：严格级别本来就允许写临时目录，D 段会与严格无法区分（review-c-ui-r1 UI-P2-2）。E 段是对照。
- 判定依据与工具卡文案按 D1285 / D1289 / D1290 的 zh 列写。

## 环境与副作用

合成 vault；三份笔记经废纸篓删除；导出写到 `/tmp` 下带运行记号的目录；真实 vault 与 `~/.config/lumir` 不读写。
