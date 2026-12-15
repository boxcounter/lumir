---
id: "944-skill-resources-dec16"
item: 944
tier: full
title: Skill 资源清单与按路径读取 · skill_load 回执带 base 与资源清单、按相对路径读到资源、越界路径被拒、内置 lumir 的 references 可读（change reorg-lumir-skill，mock provider）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-skill-resources.json"
steps:
  - name: 造 vault-wide Skill（SKILL.md + references/detail.md）
    do: vaultWrite
    file: .agents/skills/res-skill/SKILL.md
    content: |
      ---
      description: 资源清单验收技能（reorg-lumir-skill 场景 944）
      ---

      # 资源技能

      正文入口。细节见 references/detail.md。
    expect:
      - label: SKILL.md 已落盘
        file: { path: .agents/skills/res-skill/SKILL.md, exists: true }

  - name: 造资源文件
    do: vaultWrite
    file: .agents/skills/res-skill/references/detail.md
    content: |
      资源密令：RES-SECRET-5518。看到本行即证明按相对路径读到了资源。
    expect:
      - label: 资源已落盘
        file: { path: .agents/skills/res-skill/references/detail.md, exists: true }

  - name: 等 watcher 收敛
    do: sleep
    ms: 1200

  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }

  - name: 输入提问并 Enter 发送
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|resit" }
    text: "resit"
  - name: 发送
    do: key
    key: enter

  - name: 等四个 skill_load 收尾
    do: waitFor
    waitFor:
      has: ["资源清单与读取验收完毕。"]
    expect:
      - label: 回执带 base 与资源清单（磁盘 skill）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/vault:\.agents\/skills\/res-skill.*references\/detail\.md/' }
      - label: 按相对路径读到资源（密令只在资源文件里）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/RES-SECRET-5518.*"type":"function_call_output"|"type":"function_call_output".*RES-SECRET-5518/' }
      - label: 越界路径被拒（skill_path_escape）
        file: { path: "env:harness/sessions/*/*.jsonl", has: "skill_path_escape" }
      - label: 内置 lumir 的 references 可读（回执带 builtin:lumir 基准与键位表头）
        file: { path: "env:harness/sessions/*/*.jsonl", has: "Lumir 命令与默认键位" }
---

spec 判据（harness「Skill 资源清单与按路径读取」三个 Scenario）：加载 skill 得到资源清单、读取资源成功、
越界路径被拒。mock provider 一轮发四个 skill_load：磁盘 skill 的清单、磁盘 skill 的资源、越界相对路径、
内置 lumir 的 references/keys.md。断言落在会话留存 JSONL（回执只出现在 function_call_output 里），
不依赖工具行折叠态的 AX 呈现。
