---
id: "151-harness-approval-reason"
item: 151
tier: full
title: 批准卡判定依据行（M459；新集合 change replace-permission-modes-with-review-tiers-dec12）：ask 档下命中必审规则的两类越界动作各说得出理由、vault 命令规则 forbid 的原文落工具行（mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    # 本场景不验证 Web；显式关闭以固定工具面（阶段5全量回扫）。
    web_access:
      enabled: false
    fixture: "$fixtures/harness-mock-approval-reason.json"
# 档位 ask：越界动作（命中必审规则）直接进人的批准卡；forbid 规则承接旧 deny 规则的「确定性拒绝」语义。
policy:
  tier: ask
  commands:
    - { pattern: "npm run deploy *", decision: forbid }
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 抢前台（后台注入键盘整批丢键/错键会显著加剧——REVIEW.md 「键盘注入丢键」条）
    do: focusWindow
    retries: 4

  - name: 输入提问并 Enter 发送（本场景只发这一条消息——见「已知边界」的键盘注入口径）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|reason" }
    text: "reason"
  - name: 发送
    do: key
    key: enter

  - name: 等第一张批准卡（zsh 包装器脚本里的 rm 段命中默认必审清单 → ask 档进人）
    do: waitFor
    waitFor:
      has: ["要运行这条命令吗？"]
    timeoutMs: 30000
    expect:
      - label: 判定依据行在场：点名命中的必审规则 + 当前「逐个问我」档与释义（D1280 / D1285，tier_ask / rule）
        ax: { has: "/命中必审规则 [^\\n]*。当前为「逐个问我」档：越界动作都先问你/" }
      - label: 判定依据不引用已退役的旧三档与黑名单句式
        ax: { not: "任何权限档都需逐个确认" }
      - label: 命令原文完整可见（依据行是解释，不替代命令）——程序名与包装器标志在场
        ax: { has: "zsh -lc" }
      - label: 命令原文的参数段完整可见（formatArgv 对含空白参数加引号，故按段断言、不写死引号形态）
        ax: { has: "echo HNA-WRAP" }
      - shot: 01-包装器判定依据

  - name: 拒绝这一条（危险命令不执行）
    do: click
    target: { role: AXButton, name: "^拒绝$" }

  - name: 等第二张批准卡（git push 命中默认必审清单）
    do: waitFor
    waitFor:
      has: ["把改动推送上去"]
    timeoutMs: 30000
    expect:
      - label: 判定依据行点名规则 git push、带当时档位与该档释义（{desc} 与浮层释义同源）
        ax: { has: "命中必审规则 git push。当前为「逐个问我」档：越界动作都先问你" }
      - label: 命令原文完整可见
        ax: { has: "git push origin main" }
      - shot: 02-模式分层判定依据

  - name: 拒绝这一条（不造真副作用）
    do: click
    target: { role: AXButton, name: "^拒绝$" }

  - name: 等第三段收尾（vault 命令规则 forbid 命中：直接拒绝、不进批准闸）
    do: waitFor
    waitFor:
      has: ["部署被规则挡住了。"]
    timeoutMs: 30000
    expect:
      - label: 工具行给出**命中的规则原文**（M459：forbid 的判定依据落工具行）
        ax: { has: "命中 命令规则 forbid npm run deploy *" }
      - label: deny 不产批准卡（拒绝对话不进批准闸——负向断言，卡在场时本轮不会收尾）
        ax: { not: "要运行这条命令吗？" }
      - label: 拒绝对话的细分状态与错误码在场
        ax: { has: "denied · permission_denied" }
      # 工具结果在留存里是**字符串化 JSON**（M783 的口径见 scripts/acceptance/README.md 的 `file` 行）：
      # 按解析后的字段判（`jsonlOutput`），不写字节层的转义。判据落在**同一条结果对象**上——旧的
      # `/^.*"call_id":"call_deny1".*命中 deny 规则 ….*$/` 只证明这些片段在同一行里出现过，不证明
      # 规则原文是这条 deploy 调用自己的结果（同行可能混着别的项）。
      - label: JSONL 里那条 deploy 的 cli_run 结果整条是 forbid 拒绝（ok=false + permission_denied + 规则原文 + 主体）
        file:
          path: "env:harness/sessions/*/*.jsonl"
          jsonlOutput:
            tool: cli_run
            has:
              ok: false
              code: permission_denied
              message: "命中 命令规则 forbid npm run deploy *：权限规则拒绝了 cli_run（npm run deploy）"
      - label: 两条被拒的 cli_run 都落在「已拒绝」终态（拒绝 = 未执行；正文里没有它们的 stdout）
        ax: { count: { pattern: "/cli_run .* 已拒绝/", exact: 2 } }
      - shot: 03-deny规则原文
---

# 151-harness-approval-reason —— 批准卡的判定依据行与 deny 规则原文

## 本场景在验什么

M459（change add-approval-decision-reason；判定依据新集合见 change replace-permission-modes-with-review-tiers-dec12 design §6）：Alex 2026-10-12 在旧 `vault_write` 档下收到
`zsh -lc …` 的批准询问而疑惑「档位没生效？」——裁决是**逻辑不改、把理由说出来**。本场景是
三处落点的真机判据（层级一律由 Rust 判定管线产出，前端只按 `kind` 取文案）：

| 段落 | 调用 | 拦截层 | 期望的「判定依据」 |
|---|---|---|---|
| A | `zsh -lc "echo HNA-WRAP; rm -rf /tmp/lumir-m459-nothing"` | 越界动作（包装器脚本切段后 `rm` 段命中默认必审清单），`ask` 档 | 卡上 D1280 + D1285：点名命中的规则 + 「逐个问我」档与释义 |
| B | `git push origin main` | 越界动作（命中默认必审清单），`ask` 档 | 卡上 D1280 + D1285：点名规则 `git push` + 档位与释义 |
| C | `npm run deploy`（命中 vault 命令规则 `forbid`） | 命令规则 forbid（第 1 层） | **不产卡**；工具行的 rejected 摘要里带规则原文 |

## fixture 的四段意图（**全部发生在同一条用户消息内**）

| 段 | 命令 | 期望 |
|---|---|---|
| A | `zsh -lc "echo HNA-WRAP; rm -rf /tmp/lumir-m459-nothing"` | 出卡：判定依据 = 必审规则句 + 「逐个问我」档；场景**拒绝**它 |
| B | `git push origin main` | 出卡：判定依据 = 规则 git push + 档位释义；场景**拒绝**它 |
| C | `npm run deploy` | forbid 规则命中 ⇒ **不出卡**、工具行给规则原文；拒绝语义（不进闸）与 A/B 的「出卡」互证 |
| D | — | 最终答复（能到达即证明 C 段没有挂起在批准闸上） |

## 断言口径与已知边界

- **命令原文的上屏形态带引号**：fixture 把命令写成结构化 argv（`command="zsh"`、`args=["-lc","echo HNA-WRAP; rm -rf /tmp/lumir-m459-nothing"]`），
  展示层 `formatArgv`（`src/harness-panel.ts:2030-2036`）对**含空白**的参数加双引号，实际渲染是
  `zsh -lc "echo HNA-WRAP; rm -rf /tmp/lumir-m459-nothing"`。A 段因此拆成 `has: "zsh -lc"` +
  `has: "echo HNA-WRAP"` 两条**对引号不敏感**的
  断言（写死无引号整串会 FAIL）。B 段 `npm install` 无空白参数、不加引号，照旧一条 `has` 即可。
- **A 段的样本是「混合脚本」（只读 + 删除）**：change harness-permission-rules-oct23 A2 起，
  `sh|bash|zsh|dash` 的 `-c` / `-lc` / `-cl` 形态在**全部子命令只读**时会受限解包、不再出卡
  （原样本 `zsh -lc "echo HNA-WRAP"` 因此变成免问）。混合脚本必然解包失败 ⇒ 维持危险、照常出卡，
  这条样本同时把「fail-closed 方向」的真机行为钉住。
- **「两条被拒 cli_run 没真跑」的判据是正观测「已拒绝」**：原用的 `ax: { not: "HNA-WRAP" }` 是 oracle 自扰——
  `echo HNA-WRAP` 的 stdout 哨兵与命令参数**同串**，而命令原文在待决卡与终态行恒可见 ⇒ 该负断言在命令
  可见时**永远无法通过**，与「是否真跑」无因果。产品侧的真值是终态行 `已拒绝`（`src/copy-data.ts:1138` 的
  D406、`src/harness-panel.ts` 的 `settleApprovalRecord` 拒绝分支），且正文里没有任何 stdout / 输出块。
  判据因此改成对**两条**被拒行计数：`count: { pattern: "/cli_run .* 已拒绝/", exact: 2 }`。
- **「deny 不进批准闸」的正观测有两条**：C 段的 `ax: { not: "要运行这条命令吗？" }`，加上 D 段
  必须到达（若 C 段真挂起在闸上，那句答复永远不来 ⇒ `waitFor` 超时判 FAIL）。
- **两条依据句的互斥断言**：A 段同时断言「当前为 保险库写入 档」**不在** AX 里——防「依据行
  取错层级 / 两段文案串场」这类静默错挂（只断言目标句在场会漏掉串场）。
- **JSONL 侧的 deny 判据按解析后的字段判（M784）**：工具结果在留存里是字符串化 JSON
  （`function_call_output.output`，两层编码，见 `scripts/acceptance/README.md` 的 `file` 行），断言走
  `file.jsonlOutput`、限定 `tool: cli_run`，要求**同一条结果对象**同时满足
  `{ok: false, code: permission_denied, message: 命中 deny 规则 cli(npm run deploy*)…（npm run deploy）}`
  ——错误码、命中的规则原文、主体串一起钉。旧的 `/^.*"call_id":"call_deny1".*命中 deny 规则 ….*$/`
  只证明这些片段在同一行里出现过（`call_id` 来自 `function_call` 项、规则原文来自 `output` 的内层
  字符串），不证明规则原文是这条 deploy 调用自己的结果；`message` 逐字相等意味着 `denied_message`
  的措辞改动会让本场景判红——那是模型可见的契约文案，红是提醒同步场景，不是产品回归。
- **规则原文的位置与长度口径**：deny 文案把 `命中 deny 规则 {rule}` 放在**句首（领读）**，其后才是
  「权限规则拒绝了 {tool}（{subject}）」——工具行是**单行省略号**行（截断只落这一格），句末的规则名在
  窄面板下会被整段吞掉（M459 实测 482px 下不可见），领读才保证规则原文落在可见头部（口径修正的来历见
  change design §4.3）。工具行摘要按 80 字符截断 message：拼接后超限则**退回**既有文案（不呈现半截规则
  名）。本场景的规则串足够短（领读形态 62 字符），完整可见；「短规则 → 领读 / 超限 → 退回」两条分支由
  `src-tauri/src/harness/turn.rs` 的 `denied_message` 单测钉，不在真机判。
- **不判批准闸的内部状态**：判定依据来自事件 / 快照两条通道，真机侧的可判读数就是卡上文本与
  工具行文本；层级映射的真值表在 `src-tauri/src/harness/permissions.rs` 的单测里。
- **键盘口径同 110**：场景只发一条消息，避开 KimiCU 逐键注入在多段输入下的丢键面
  （REVIEW.md 「键盘注入丢键」条）。
