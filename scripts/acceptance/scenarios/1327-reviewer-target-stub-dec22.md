---
id: "1327-reviewer-target-stub-dec22"
item: 1327
tier: full
title: 审查目标显式指向合成桩 provider → 面板读数如实、下一次审查用该目标（change add-reviewer-selector-dec22 tasks 4.5，mock 会话 + 本地 anthropic 桩）
open: harness-note.md
marker: "HNL-ALPHA"
# 前置：先起桩端点（不需要真实 Key）：node scripts/acceptance/stubs/anthropic-stub.mjs --port 4651
# 端口改了须同步改 rawProviders.base_url——front-matter 没有端口占位符。
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-reviewer-stub.json"
    review:
      provider: "stub"
      model: "claude-synthetic"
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
      - label: 起始配置里审查目标的 provider 显式指向合成桩（否则本场景没有区分度）
        file: { path: "env:config.json", has: '/"review":\s*\{[^}]*"provider":\s*"stub"/' }
      - label: 起始配置里审查目标的 model 是合成桩模型
        file: { path: "env:config.json", has: '/"review":\s*\{[^}]*"model":\s*"claude-synthetic"/' }
      - label: 审查模型区在位
        ax: { has: "AXHeading (审查模型)" }
      - label: 目标 provider 选择器显示显式目标
        ax: { has: "AXPopUpButton (审查模型发往的 provider) Value: stub" }
      - label: 目标模型选择器显示显式模型
        ax: { has: "AXPopUpButton (审查模型使用的模型) Value: claude-synthetic" }
      - label: 说明行写指定目标
        ax: { has: "指定目标" }
      - label: 说明行写当前协议不支持 JSON 对象输出（桩是 anthropic_messages）
        ax: { has: "当前协议不支持 JSON 对象输出" }
      - label: 说明行写下一次审查生效
        ax: { has: "下一次审查生效" }
      - label: 说明行常驻「AI 不能修改审查模型」
        ax: { has: "AI 不能修改审查模型" }
      - shot: 01-审查模型区-显式目标
  - name: 关闭设置面板（未保存）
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
      - label: 审查记录用的是显式目标（provider=stub / model=claude-synthetic）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"review"[^\n]*"model":"claude-synthetic"[^\n]*"provider":"stub"/' }
      - label: 桩回的是普通文本，审查判 not_json_object（证明确实从桩拿到了响应）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"call_id":"call_rstub_1"[^\n]*"failure":"not_json_object"/' }
      - label: 这次审查只调用了一次（没有重试）
        file: { path: "env:harness/sessions/*/*.jsonl", count: { pattern: '"kind":"review"', exact: 1 } }
      - shot: 02-批准卡-审查用显式目标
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
      - shot: 03-拒绝后笔记仍在
---

# 1327-reviewer-target-stub —— 显式审查目标：面板读数与下一次审查

## 本场景在验什么

change `add-reviewer-selector-dec22` task 4.5：审查目标显式指向一个**非 mock** 的合成桩 provider 时，
设置面板的「审查模型」区如实显示目标与能力读数，随后发起的越界动作（`vault_delete`，review 档）
交给**该目标**审查。桩是 `anthropic_messages` 方言，回的是普通文本，严格解析判 `not_json_object`，
交互会话转人的批准卡。

## 断言口径

- **显式目标生效**：会话留存的 review 记录同时带 `provider=stub` 与 `model=claude-synthetic`。
- **不是空跑**：`failure=not_json_object` 说明确实从桩拿到了文本响应；若调用没到桩，会是 `call_failed` 或 `timeout`。
- **面板读数**：选择器显示显式目标；桩是 `anthropic_messages`，说明行如实写「当前协议不支持 JSON 对象输出」，
  并常驻「AI 不能修改审查模型」。
- **降级不变**：审查出错转人工，拒绝后文件仍在。

## 边界：在面板里改目标这一步不在本场景

验收驱动**无法操作设置面板的原生下拉框**：点开选择器后原生菜单弹出，下一步开始时的窗口状态读取报
`WINDOW_UNAVAILABLE`（2026-12-23 两次实测：按菜单项名字点选、以及弹出后用 `down` / `enter` 键盘选择，
都在同一处失败；证据 `native-window.log`、`native-1327-keyboard.log`）。套件里也没有任何既有场景操作过
原生 `<select>`。因此本场景从「已配置显式目标」出发，只验读数与下一次审查；
「在面板里改目标并保存」由 `tests/visual` 的「改审查目标并保存」用例（前端发出的 patch 形状）与
`settings.rs` 单测（落盘、换 provider 清 model 覆盖、model 不在清单被拒、删除保护）覆盖。

## 前置

- 需要先起桩（见 front-matter 注释）；端口未监听时 runner 在起 app 之前判整场 INVALID。
