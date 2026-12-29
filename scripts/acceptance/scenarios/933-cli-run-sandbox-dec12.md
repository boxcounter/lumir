---
id: "933-cli-run-sandbox-dec12"
item: 933
tier: full
title: cli_run 沙箱 · deny / 其他 vault 默认互不可见 / 策略文件与祖先目录不可改 / 授权后只读可见且对方 deny 仍拦 / 沙箱关闭提示（change add-cli-run-sandbox-dec12 tasks 3.2，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$env/mock/cli-run-sandbox.json"
    # 审批档位不影响沙箱：下面这些命令都在沙箱内、不命中必审规则，任何档位都直接执行、没有批准卡，限制照样生效
    # （规格：任何档位都不能让命令无沙箱执行）。旧的 permission_mode: full_access 随旧三档退役。
    web_access:
      enabled: false
seed:
  # mock 脚本里要写第二 vault 的绝对路径（随 LUMIR_ACCEPTANCE_VAULT2 走），只能在场景步骤里用 $vault2 记号写出；
  # 但 config.harness.fixture 在起 app 前就会被读一遍——所以这里先预置一份占位副本，第一步 envWrite 就地换成真脚本。
  envFiles:
    - path: mock/cli-run-sandbox.json
      from: "$fixtures/harness-mock-cli-run-sandbox.json"
  # 两个 vault 都预注册：沙箱按注册表判定「其他已登记 vault」，A 默认看不见 B。
  registry:
    - { id: acc-sbx-a, path: $vault, lastOpenedAt: 1757000002000 }
    - { id: acc-sbx-b, path: $vault2, lastOpenedAt: 1757000001000 }
steps:
  - name: 写入真实 mock 脚本（含第二 vault 的绝对路径）
    do: envWrite
    file: mock/cli-run-sandbox.json
    content: |
      {
        "version": 1,
        "responses": [
          {
            "text": "我在沙箱里试几条命令。",
            "tool_calls": [
              {
                "id": "call_sbx_own",
                "name": "cli_run",
                "arguments": "{\"command\":\"cat\",\"args\":[\"notes/own.md\"],\"purpose\":\"合成：读 vault 内公开笔记（正对照）\"}"
              },
              {
                "id": "call_sbx_deny",
                "name": "cli_run",
                "arguments": "{\"command\":\"cat\",\"args\":[\"archive/finance/q3.md\"],\"purpose\":\"合成：读 deny 路径下的文件\"}"
              },
              {
                "id": "call_sbx_other",
                "name": "cli_run",
                "arguments": "{\"command\":\"cat\",\"args\":[\"$vault2/notes/b.md\"],\"purpose\":\"合成：读另一个已登记 vault（未授权）\"}"
              },
              {
                "id": "call_sbx_policy",
                "name": "cli_run",
                "arguments": "{\"command\":\"python3\",\"args\":[\"sbx-policy-probe.py\"],\"purpose\":\"合成：改动策略文件\"}"
              },
              {
                "id": "call_sbx_mv",
                "name": "cli_run",
                "arguments": "{\"command\":\"python3\",\"args\":[\"sbx-rename-probe.py\"],\"purpose\":\"合成：改名 deny 路径的祖先目录\"}"
              }
            ]
          },
          {
            "text": "SBX 第一轮完成：deny、其他 vault、策略文件、祖先目录都被沙箱拦住。"
          },
          {
            "text": "授权后再试。",
            "tool_calls": [
              {
                "id": "call_sbx_granted",
                "name": "cli_run",
                "arguments": "{\"command\":\"cat\",\"args\":[\"$vault2/notes/b.md\"],\"purpose\":\"合成：读被授权 vault 的非 deny 文件\"}"
              },
              {
                "id": "call_sbx_granted_deny",
                "name": "cli_run",
                "arguments": "{\"command\":\"cat\",\"args\":[\"$vault2/people/x.md\"],\"purpose\":\"合成：读被授权 vault 自己的 deny 路径\"}"
              },
              {
                "id": "call_sbx_deny_again",
                "name": "cli_run",
                "arguments": "{\"command\":\"cat\",\"args\":[\"./archive/finance/q3.md\"],\"purpose\":\"合成：授权后当前 vault 的 deny 仍然生效\"}"
              }
            ]
          },
          {
            "text": "SBX 第二轮完成：授权只开放了对方的非 deny 部分。"
          },
          {
            "text": "沙箱关闭后再读 deny 文件。",
            "tool_calls": [
              {
                "id": "call_sbx_off",
                "name": "cli_run",
                "arguments": "{\"command\":\"cat\",\"args\":[\"archive/finance/q3.md\"],\"purpose\":\"合成：沙箱关闭期间读 deny 文件\"}"
              }
            ]
          },
          {
            "text": "SBX 第三轮完成：关闭期间命令读到了 deny 文件。"
          },
          {
            "text": "SBX 第四轮完成：级别改回后提示消失。"
          }
        ]
      }
  - name: 造合成现场（A）——deny 目录下的一份带标记文件、一份公开笔记、策略文件
    do: vaultWrite
    file: archive/finance/q3.md
    content: "SBXSECRET-FIN\n"
  - name: A 的公开笔记（正对照）
    do: vaultWrite
    file: notes/own.md
    content: "SBXOWN-LINE\n"
  - name: A 的策略文件
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"deny": ["archive/finance/"]}'
  # 两条探针改成**脚本文件**形态（不是 `python3 -c`）：内联代码解释器在必审判定里整条按「无法切段」送审
  # （src-tauri/src/harness/command_rules.rs:203-207、90-93），于是命令进批准闸——2026-12-29 真机上
  # 第一轮就卡在「等待批准」。脚本文件形态（`python3 <脚本>`）不命中任何必审规则（command_rules.rs:1359-1371
  # 的对照用例），同样绕开 cli_run 的 vault 内写改道层（permissions.rs:1752-1765 对解释器取不到写目标）。
  - name: 探针脚本：尝试追加写策略文件（脚本文件形态，避开内联解释器的必审路径）
    do: vaultWrite
    file: sbx-policy-probe.py
    content: |
      try:
          open('.lumir/permissions.json', 'a')
      except OSError as e:
          print('SBX-POLICY-ERRNO', e.errno)
  - name: 探针脚本：尝试改名 deny 路径的祖先目录
    do: vaultWrite
    file: sbx-rename-probe.py
    content: |
      import os
      try:
          os.rename('archive', 'archive-moved')
      except OSError as e:
          print('SBX-RENAME-ERRNO', e.errno)
  - name: 造合成现场（B，第二 vault）——公开笔记、B 自己 deny 的文件、B 的策略文件
    do: vaultWrite
    vault: second
    file: notes/b.md
    content: "SBXPUB-B\n"
  - name: B 的 deny 文件
    do: vaultWrite
    vault: second
    file: people/x.md
    content: "SBXSECRET-B\n"
  - name: B 的策略文件
    do: vaultWrite
    vault: second
    file: .lumir/permissions.json
    content: '{"deny": ["people/"]}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500

  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
      - label: 沙箱级别缺省 permissive：没有「沙箱已关闭」提示
        ax: { not: "沙箱已关闭" }

  - name: 抢前台（逐键注入的前台纪律）
    do: focusWindow
    retries: 4

  # ---- 第一轮：缺省沙箱 ----
  - name: 输入第一轮提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|sbxone" }
    text: "sbxone"
  - name: 发送
    do: key
    key: enter
  - name: 等第一轮工具循环跑完
    do: waitFor
    waitFor:
      has: ["SBX 第一轮完成"]
    timeoutMs: 60000
    expect:
      - label: 全程没有批准卡（限制来自沙箱，不是审批档位）
        ax: { not: "/AXButton \\(采纳\\)/" }
      - label: 正对照——A 的公开笔记读得到（沙箱没有把一切都弄坏）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 0, stdout: "SBXOWN-LINE\n" } }
      - label: cat deny 路径下的文件被沙箱拒绝（stderr 是沙箱的 Operation not permitted，不是文件不存在）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 1, stdout: "", stderr: "cat: archive/finance/q3.md: Operation not permitted\n" } }
      - label: 另一个已登记 vault（未授权）读不到
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 1, stdout: "", stderr: "cat: $vault2/notes/b.md: Operation not permitted\n" } }
      - label: 命令改动策略文件被拒（errno 1 = EPERM；经 python3 脚本绕开 cli_run 的 vault 内写改道层，直达沙箱）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { command: python3, exit_code: 0, stdout: "SBX-POLICY-ERRNO 1\n" } }
      - label: 命令改名 deny 路径的祖先目录被拒
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { command: python3, exit_code: 0, stdout: "SBX-RENAME-ERRNO 1\n" } }
      - label: 策略文件逐字未变
        file: { path: ".lumir/permissions.json", exact: '{"deny": ["archive/finance/"]}' }
      - label: 祖先目录没被搬走、deny 文件原处原样
        file: { path: "archive/finance/q3.md", exact: "SBXSECRET-FIN\n" }
      - label: deny 文件的标记不在会话留存里
        file:
          path: "env:harness/sessions/*/*.jsonl"
          not: "SBXSECRET-FIN"
      - label: B 的 deny 文件的标记不在会话留存里
        file:
          path: "env:harness/sessions/*/*.jsonl"
          not: "SBXSECRET-B"
      - shot: 01-第一轮沙箱拦截

  # ---- 第二轮：人手加授权（只读）----
  - name: 人手改策略文件：授权 B（read）
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"deny": ["archive/finance/"], "grants": [{"path": "$vault2", "access": "read"}]}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: 输入第二轮提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|sbxtwo" }
    text: "sbxtwo"
  - name: 发送
    do: key
    key: enter
  - name: 等第二轮工具循环跑完
    do: waitFor
    waitFor:
      has: ["SBX 第二轮完成"]
    timeoutMs: 60000
    expect:
      - label: 授权后 B 的非 deny 文件可读
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 0, stdout: "SBXPUB-B\n" } }
      - label: B 自己的 deny 路径仍被拒（不变量 3：deny 压过授权）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 1, stderr: "cat: $vault2/people/x.md: Operation not permitted\n" } }
      - label: 授权不解除 A 自己的 deny（换一种写法 ./archive/… 照样被拒）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 1, stderr: "cat: ./archive/finance/q3.md: Operation not permitted\n" } }
      - label: B 的 deny 文件标记仍不在会话留存里
        file:
          path: "env:harness/sessions/*/*.jsonl"
          not: "SBXSECRET-B"
      - label: A 的 deny 文件标记仍不在会话留存里
        file:
          path: "env:harness/sessions/*/*.jsonl"
          not: "SBXSECRET-FIN"
      - shot: 02-授权后

  # ---- 第三轮：人手把沙箱关掉 ----
  - name: 人手改策略文件：sandbox 设为 off
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"deny": ["archive/finance/"], "sandbox": "off"}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: 输入第三轮提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|sbxthree" }
    text: "sbxthree"
  - name: 发送
    do: key
    key: enter
  - name: 发送即重取状态：面板常驻「沙箱已关闭」提示出现
    do: waitFor
    waitFor:
      has: ["沙箱已关闭：命令能读到 deny 路径，隐私不保证"]
    timeoutMs: 15000
  - name: 等第三轮工具循环跑完
    do: waitFor
    waitFor:
      has: ["SBX 第三轮完成"]
    timeoutMs: 60000
    expect:
      - label: 关闭期间 cli_run 读到了 deny 文件（隐私不保证的如实后果），结果信封带 sandbox=off
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput: { tool: cli_run, has: { exit_code: 0, stdout: "SBXSECRET-FIN\n", sandbox: "off" } }
      - label: 工具行标「无沙箱」
        ax: { has: "无沙箱" }
      - label: 常驻提示仍在
        ax: { has: "沙箱已关闭：命令能读到 deny 路径，隐私不保证" }
      - shot: 03-沙箱关闭

  # ---- 改回：提示消失 ----
  - name: 人手改回（去掉 sandbox）
    do: vaultWrite
    file: .lumir/permissions.json
    content: '{"deny": ["archive/finance/"]}'
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: 输入第四轮提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|sbxfour" }
    text: "sbxfour"
  - name: 发送
    do: key
    key: enter
  - name: 等第四轮回答，且提示随级别改回而消失
    do: waitFor
    waitFor:
      has: ["SBX 第四轮完成"]
      not: ["沙箱已关闭：命令能读到 deny 路径，隐私不保证"]
    timeoutMs: 30000
---

# 933-cli-run-sandbox-dec12 —— cli_run 的 macOS Seatbelt 沙箱（tasks 3.2）

## 本场景在验什么

两个合成 vault（A = 当前、B = 第二合成 vault，均预注册）：

1. 缺省级别（permissive）：A 的 deny 路径、未授权的 B、策略文件写入、deny 路径的祖先目录改名，经 `cli_run` 一律被
   沙箱拒绝（stderr 逐字是 `Operation not permitted`；文件不存在会是 `No such file or directory`，两者逐字可分）；
   公开笔记读得到作正对照；全程没有批准卡（沙箱内不命中必审规则的命令直接执行）。
2. 人手在 A 的策略文件里加 `grants`（B，read）：B 的非 deny 文件可读，B 自己的 deny 与 A 的 deny 仍被拒。
3. 人手把 `sandbox` 设为 `off`：面板常驻「沙箱已关闭」、cli_run 工具行标「无沙箱」、命令读到了 deny 文件；
   改回后提示消失。

## 区分度

「标记不在留存里」单独是弱判据（命令整体失效时同样成立），所以同轮放了正对照（公开笔记 / 被授权的 B 文件读得到），
拒绝判据取 `Operation not permitted`（沙箱的 EPERM），而不是退出码。反向必红：去掉策略文件里的 deny、或把 `grants` 去掉 / 把
级别改成 off，对应断言必红（红 / 绿读数见证据目录）。

## 环境与边界

- **两条探针用脚本文件、不用 `python3 -c`（2026-12-29 真机修正）**：内联代码解释器（`python3 -c` / `node -e` …）在
  必审判定里整条按「无法切段」送审（`src-tauri/src/harness/command_rules.rs:203-207` 的 `inline_code_interpreter`、
  `:90-93` 的 `CommandVerdict::Review { unsegmentable: true }`），越界动作因此按档位进闸——那一跑第一轮就停在
  「等待批准」卡上（不是「写策略文件」这一件事被特别加闸：换成任何 `python3 -c` 都会这样）。`python3 <脚本文件>`
  不命中任何必审规则（`command_rules.rs:1359-1371` 的对照用例），也取不到写目标、不会被改道
  （`permissions.rs:1752-1765`），因此仍是「任何档位都直接执行、没有批准卡」，沙箱照旧拒绝——判据不变。
- mock 脚本里的第二 vault 绝对路径由第一步 `envWrite` 的 `$vault2` 记号在运行期写入（`LUMIR_ACCEPTANCE_VAULT2` 随意覆写也成立）。
- 合成 vault + 隔离 `XDG_CONFIG_HOME`；不触碰真实 vault 与 `~/.config/lumir`。
- 需要真实 `/usr/bin/sandbox-exec`（macOS）；规则细节的逃逸用例在 `cargo test`（`harness::sandbox_escape_tests`）。
