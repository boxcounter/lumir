---
id: "1328-reviewer-selector-dec22"
item: 1328
tier: full
title: 设置面板「审查模型」区：悬空目标保留并标注、说明行常驻 AI 不能改、关闭面板不改写配置、下一次审查按回落执行（change add-reviewer-selector-dec22 tasks 4.2，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-reviewer-selector.json"
    review:
      provider: "ghost-reviewer"
    web_access:
      enabled: false
policy:
  tier: review
steps:
  - name: 造合成笔记
    do: vaultWrite
    file: notes/a.md
    content: "RSEL-NOTE\n"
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
      - label: 起始配置里审查目标确实指向悬空 id（否则后面的回落断言没有区分度）
        file: { path: "env:config.json", has: "ghost-reviewer" }
      - label: 审查模型区标题在位（自动化节内的独立区）
        ax: { has: "AXHeading (审查模型)" }
      - label: 目标 provider 选择器在位，保留悬空原始值并标注，且因没有可选 provider 而禁用
        ax: { has: '/AXPopUpButton \(审查模型发往的 provider\) Value: ghost-reviewer · 不存在，已回落[^\n]*\(disabled\)/' }
      - label: 目标模型选择器在位
        ax: { has: "AXPopUpButton (审查模型使用的模型)" }
      - label: 生效说明写明覆盖项悬空已回落当前 provider
        ax: { has: "覆盖项悬空，已回落当前 provider" }
      - label: 目标是 mock（fixture 驱动档）：说明行如实写「（无模型）」，不得写「审查调用会失败」
        ax: { has: "mock / （无模型）", not: "审查调用会失败" }
      - label: mock 未声明 JSON 对象输出，说明行如实写出
        ax: { has: "未声明 JSON 对象输出" }
      - label: 生效说明写明下一次审查生效
        ax: { has: "下一次审查生效" }
      - label: 生效说明常驻「AI 不能修改审查模型」
        ax: { has: "AI 不能修改审查模型" }
      - label: 没有新增顶层分区（面板仍只有阅读 / 模型接入 / 自动化三节）
        ax: { not: "AXHeading (审查)" }
      - shot: 01-审查模型区-悬空目标
  - name: 关闭设置面板（未保存）
    do: click
    target: { name: "^取消$" }
  - name: 面板关闭后留一拍
    do: sleep
    ms: 800
    expect:
      - label: 设置面板已关闭
        ax: { not: "AXHeading (审查模型)" }
      - label: 只打开不保存不改写配置：悬空值仍在文件里
        file: { path: "env:config.json", has: "ghost-reviewer" }

  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: 面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
  - name: 输入提问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|rsel" }
    text: "rsel"
  - name: 发送
    do: key
    key: enter
  - name: 等审查放行并执行完
    do: waitFor
    waitFor:
      has: ["RSEL 已删除。"]
    timeoutMs: 45000
    expect:
      - label: 审查记录落在会话留存里，provider 是回落后的会话当前 provider（mock）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"review"[^\n]*"provider":"mock"/' }
      - label: 审查放行后文件已删
        file: { path: notes/a.md, exists: false }
      - shot: 02-审查按回落目标执行
---

# 1328-reviewer-selector —— 设置面板的「审查模型」区：读数、悬空保留与下一次审查

## 本场景在验什么

change `add-reviewer-selector-dec22` task 4.2：设置面板自动化节「审查模型」区在真机上的读数。
起始配置把 `harness.review.provider` 指向一个不存在的 id，面板必须原样保留并标注「不存在，已回落」，
说明行写明覆盖项悬空已回落当前 provider、下一次审查生效、AI 不能修改审查模型；只打开不保存不改写配置；
随后发起的审查按回落后的会话当前 provider 执行。

## 断言口径

- **悬空保留**：选择器保留原始值并标注，说明行写「覆盖项悬空，已回落当前 provider」；不得静默改写成当前 provider。
- **只读打开零副作用**：关闭面板后 `config.json` 里悬空值仍在。
- **AI 不能改**：说明行常驻「AI 不能修改审查模型」；`settings_update` 的拒绝由场景 942 守。
- **下一次审查**：会话留存的 review 记录 `provider` 是会话当前 provider（mock），被审动作照常执行。

## 边界

本场景的验收环境只有 `mock` 一个 provider，而 provider 选项按口径不含 `mock`，所以这里两个选择器是禁用的
（没有可选目标），本场景只验读路径与下一次审查。写路径（面板改目标并保存 → 下一次审查用该目标）由场景
`1327-reviewer-target-stub-dec22` 守：它经 `rawProviders` 加一个指向本地合成桩的非 mock provider，
在面板里选它并保存。model 覆盖的写入 / 删键 / 换 provider 清除、model 不在清单被拒、删除保护要求替代目标
由前端单测、`settings.rs` 单测与 `tests/visual` 的「改审查目标并保存」用例覆盖。
