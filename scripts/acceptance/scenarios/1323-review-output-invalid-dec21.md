---
id: "1323-review-output-invalid-dec21"
item: 1323
tier: full
title: 审查模型输出不合格 → 批准卡明说「输出不合格」、留痕 failure=not_json_object 且不泄露原文、拒绝后笔记仍在（change harden-review-output-dec21 tasks 3.2，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-review-output-invalid.json"
    web_access:
      enabled: false
policy:
  tier: review
steps:
  - name: 造合成笔记
    do: vaultWrite
    file: notes/keep.md
    content: "RVO-NOTE\n"
    expect:
      - label: 反向对照输入：mock fixture 的审查原文确实带唯一哨兵（否则「不泄露」负向断言会空转）
        file: { path: "$fixtures/harness-mock-review-output-invalid.json", has: "RVO-RAW-SENTINEL-7E3B" }
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|rvbad" }
    text: "rvbad"
  - name: 发送
    do: key
    key: enter

  - name: 等审查模型输出不合格后转人工的批准卡
    do: waitFor
    waitFor:
      has: ["要执行这次 vault_delete 调用吗？"]
    timeoutMs: 45000
    expect:
      - label: 批准卡明说「审查模型输出不合格」（不再混成超时或出错）
        ax: { has: "删除属于越界动作。审查模型输出不合格，转交你确认", not: "审查模型超时或出错" }
      - label: 审查模型原文不在卡上（唯一哨兵不出现在 AX 树）
        ax: { not: "RVO-RAW-SENTINEL-7E3B" }
      - label: 审批前文件未删（仍在原位、内容逐字节不变）
        file: { path: notes/keep.md, exists: true, exact: "RVO-NOTE\n" }
      - label: 此时还没有人的批准 / 拒绝决定（待决卡在等）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"decision":"(approved|rejected)"/' }
      - label: 真实 review 记录同一条同时带 failure=not_json_object 与原错误码 code=harness_review_invalid
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"call_id":"call_rvo_1"[^\n]*"code":"harness_review_invalid"[^\n]*"decision":"error"[^\n]*"failure":"not_json_object"[^\n]*"kind":"review"/' }
      - label: 这次失败只调用了一次审查（没有重试）
        file: { path: "env:harness/sessions/*/*.jsonl", count: { pattern: '"kind":"review"', exact: 1 } }
      - label: 审查模型原文不落会话留存（唯一哨兵不在全量 JSONL）
        file: { path: "env:harness/sessions/*/*.jsonl", not: "RVO-RAW-SENTINEL-7E3B" }
      - shot: 01-输出不合格转人工卡

  - name: 拒绝（人的决定只对这一次调用有效）
    do: click
    target: { role: AXButton, name: "^拒绝$" }

  - name: 等拒绝后的回合收尾
    do: waitFor
    waitFor:
      has: ["RVO 已取消删除，笔记保留。"]
    timeoutMs: 45000
    expect:
      - label: 拒绝后文件仍在且内容逐字节未变
        file: { path: notes/keep.md, exists: true, exact: "RVO-NOTE\n" }
      - label: 人的拒绝落进留存（approval sidecar：rejected）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"decision":"rejected"[^\n]*"kind":"approval"[^\n]*"tool":"vault_delete"/' }
      - label: 没有人的批准记录（动作未执行）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '/"decision":"approved"/' }
      - label: 拒绝后 review 记录仍是 error / failure=not_json_object / code=harness_review_invalid
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"call_id":"call_rvo_1"[^\n]*"code":"harness_review_invalid"[^\n]*"decision":"error"[^\n]*"failure":"not_json_object"[^\n]*"kind":"review"/' }
      - label: 拒绝后全量会话留存仍不含审查模型原文
        file: { path: "env:harness/sessions/*/*.jsonl", not: "RVO-RAW-SENTINEL-7E3B" }
      - shot: 02-拒绝后笔记仍在
---

# 1323-review-output-invalid —— 审查输出不合格：批准卡说清楚、留痕可诊断、原文不泄露

## 本场景在验什么

change `harden-review-output-dec21` task 3.2：交互会话中 mock `reviews` 队列返回**非 JSON 对象**
（一段说明文字 + 代码块包裹的 JSON）。严格解析保留不放宽，判 `not_json_object`；审查出错在交互会话
转人的批准闸，卡片按失败大类说「审查模型输出不合格」。

## 断言口径

- **明确输出不合格文案**：批准卡的判定依据行必须有完整一句「删除属于越界动作。审查模型输出不合格，
  转交你确认」，且不得再出现旧通用句「审查模型超时或出错」——旧句与「输出不合格」互斥，能区分
  文案是否走了新失败大类。
- **不泄露原文**：fixture 的审查输出带唯一哨兵 `RVO-RAW-SENTINEL-7E3B`，同时断言 AX 树与会话 JSONL
  全量都没有它；`reviews` 原文只在 fixture 里，不进批准卡也不进 review 记录。
- **真实 review 记录**：会话 JSONL 每行是 `{ts, payload}` 信封，`file.jsonl` 只比行顶层字段，够不到
  `payload`；故按既有场景（934 / 936）同一写法，用单行正则同时钉住分字母序落盘的
  `call_id=call_rvo_1` / `code=harness_review_invalid` / `decision=error` / `failure=not_json_object` /
  `kind=review`，证明同一条 review 记录相关字段齐全。`--check` 不跑真机，真机读数见后续运行证据。
- **审批前文件未删**：批准卡在场时 `notes/keep.md` `exists: true` 且 `exact` 逐字节等于 `RVO-NOTE\n`；
  此时批准 / 拒绝 sidecar 尚不存在。
- **拒绝后文件仍在**：点「拒绝」后等回合收尾，`notes/keep.md` 仍在且逐字节原样；`approval` sidecar
  记 `rejected`，没有任何 `approved`；review 记录与哨兵缺席断言再验一次。

## 环境与副作用

合成 vault；只写合成笔记 `notes/keep.md`（拒绝后应仍在）；真实 vault 与 `~/.config/lumir` 不读写。
步骤只用 `keys` / `typeInNode` / `key` / `click`（不写 `focusWindow`，后台跑道可并行）。
