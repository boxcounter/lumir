---
id: "1327-reviewer-target-stub-dec22"
item: 1327
tier: full
title: 面板把审查目标改成合成桩 provider 并保存 → 下一次审查用该目标（change add-reviewer-selector-dec22 tasks 4.5，mock 会话 + 本地 anthropic 桩）
open: harness-note.md
marker: "HNL-ALPHA"
# 前置：先起桩端点（不需要真实 Key）：node scripts/acceptance/stubs/anthropic-stub.mjs --port 4651
# 端口改了须同步改下面 rawProviders.base_url——front-matter 没有端口占位符。
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-reviewer-stub.json"
    rawProviders:
      stub:
        preset: generic
        base_url: "http://127.0.0.1:4651"
        wire_api: anthropic_messages
        api_key: "synthetic-acceptance-key"
        model: claude-synthetic
        models:
          - { id: claude-synthetic, effort: false, vision: false, window: 200000 }
    web_access:
      enabled: false
policy:
  tier: review
steps:
  - name: 造合成笔记
    do: vaultWrite
    file: notes/a.md
    content: "RSTUB-NOTE\n"
  - name: 外部写入后留一拍
    do: sleep
    ms: 1500
  - name: ⌘, 打开设置面板
    do: keys
    keys: ["cmd+,"]
  - name: 等面板落到可观测终态并出现审查模型区
    do: waitFor
    waitFor:
      has: ["阅读、模型接入与自动化", "审查模型"]
    timeoutMs: 20000
    expect:
      - label: 起始配置没有审查目标覆盖（面板显示跟随当前）
        file: { path: "env:config.json", not: '"review"' }
      - label: 审查模型区在位
        ax: { has: "AXHeading (审查模型)" }
      - label: 起始说明行写跟随当前 provider
        ax: { has: "跟随当前 provider" }
      - shot: 01-审查模型区-起始跟随当前
  - name: 展开目标 provider 选择器
    do: click
    target: { role: AXPopUpButton, name: "审查模型发往的 provider" }
  - name: 选合成桩 provider
    do: click
    target: { name: "^stub$" }
    expect:
      - label: 选择器值变为 stub
        ax: { has: "AXPopUpButton (审查模型发往的 provider) Value: stub" }
      - label: 草稿说明行写指定目标
        ax: { has: "指定目标" }
  - name: 记下保存前的 config.json 基线（设置面保存走异步 IPC）
    do: record
    as: 保存前配置基线
    file: "env:config.json"
  - name: 保存
    do: click
    target: { name: "^保存$" }
  - name: 保存落盘后核对（changedSince 屏障）
    do: waitForFile
    waitForFile: { path: "env:config.json", changedSince: 保存前配置基线 }
    timeoutMs: 15000
    expect:
      - label: 审查目标写进配置（只写 provider；model 跟随该 provider 的生效模型）
        file: { path: "env:config.json", has: '/"review":\s*\{[^}]*"provider":\s*"stub"/' }
      - label: 审查目标只写 provider，没有写 model 覆盖（model 跟随该 provider 的生效模型）
        file: { path: "env:config.json", not: '/"review":\s*\{[^}]*"model"/' }
      - label: 保存后状态行给出「已保存」
        ax: { has: /已保存/ }
      - label: 说明行写当前协议不支持 JSON 对象输出（桩是 anthropic_messages）
        ax: { has: "当前协议不支持 JSON 对象输出" }
      - label: 说明行写下一次审查生效
        ax: { has: "下一次审查生效" }
      - label: 说明行常驻「AI 不能修改审查模型」
        ax: { has: "AI 不能修改审查模型" }
      - shot: 02-审查模型区-已保存指向桩
  - name: 关闭设置面板
    do: click
    target: { name: "^取消$" }
  - name: 面板关闭后留一拍
    do: sleep
    ms: 800
    expect:
      - label: 设置面板已关闭
        ax: { not: "AXHeading (审查模型)" }
  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|rstub" }
    text: "rstub"
  - name: 发送
    do: key
    key: enter
  - name: 等审查模型输出不合格后转人工的批准卡
    do: waitFor
    waitFor:
      has: ["要执行这次 vault_delete 调用吗？"]
    timeoutMs: 45000
    expect:
      - label: 批准卡明说「审查模型输出不合格」（桩回的是普通文本）
        ax: { has: "删除属于越界动作。审查模型输出不合格，转交你确认" }
      - label: 审批前文件未删（仍在原位、内容逐字节不变）
        file: { path: notes/a.md, exists: true, exact: "RSTUB-NOTE\n" }
      - label: 审查记录用的是新目标（provider=stub / model=claude-synthetic）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"review"[^\n]*"model":"claude-synthetic"[^\n]*"provider":"stub"/' }
      - label: 桩回的是普通文本，审查判 not_json_object（证明确实从桩拿到了响应）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"call_id":"call_rstub_1"[^\n]*"failure":"not_json_object"/' }
      - shot: 03-批准卡-审查用新目标
  - name: 拒绝（人的决定只对这一次调用有效）
    do: click
    target: { role: AXButton, name: "^拒绝$" }
  - name: 等拒绝后的回合收尾
    do: waitFor
    waitFor:
      has: ["RSTUB 已取消删除，笔记保留。"]
    timeoutMs: 45000
    expect:
      - label: 拒绝后文件仍在且内容逐字节未变
        file: { path: notes/a.md, exists: true, exact: "RSTUB-NOTE\n" }
      - shot: 04-拒绝后笔记仍在
---

# 1327-reviewer-target-stub —— 面板改审查目标后，下一次审查用该目标

## 本场景在验什么

change `add-reviewer-selector-dec22` task 4.5 的写路径：在设置面板的「审查模型」区把目标 provider 选成
一个非 mock 的合成桩 provider 并保存，`config.json` 落下 `harness.review.provider`；随后发起的越界动作
（`vault_delete`，review 档）交给**该目标**审查。桩是 `anthropic_messages` 方言，回的是普通文本，
严格解析判 `not_json_object`，交互会话转人的批准卡。

## 断言口径

- **写入**：`config.json` 出现 `harness.review.provider = stub`；model 键不写（跟随该 provider 的生效模型）。
- **新目标生效**：会话留存的 review 记录同时带 `provider=stub` 与 `model=claude-synthetic`。
- **不是空跑**：`failure=not_json_object` 说明确实从桩拿到了文本响应；若调用没到桩，会是 `call_failed` 或 `timeout`。
- **面板读数**：桩是 `anthropic_messages`，说明行如实写「当前协议不支持 JSON 对象输出」，并常驻「AI 不能修改审查模型」。
- **降级不变**：审查出错转人工，拒绝后文件仍在。

## 前置与边界

- 需要先起桩（见 front-matter 注释）；端口未监听时 runner 在起 app 之前判整场 INVALID。
- 只改 provider，不改 model：model 覆盖的写入 / 删键 / 换 provider 清除由前端单测、`settings.rs` 单测与
  `tests/visual` 的「改审查目标并保存」用例覆盖。