---
id: "08e-crash-pending-old-keeps-new"
item: 8
tier: full
title: 崩溃恢复——待处理的旧备份与后来的新编辑并存，丢弃旧备份不删新备份
fixtures: [plain.md]
open: plain.md
marker: "纯文本基线"
steps:
  - name: 制造旧备份的现场
    do: clickEditor
    dy: 6
  - name: 输入旧内容
    do: type
    text: "PENDING-OLD-8E"
    expect:
      - label: 输入已进入编辑器
        editor: { has: "PENDING-OLD-8E" }
  - name: 等旧内容的备份落盘（轮询磁盘事实，不猜 debounce 时长）
    do: waitForFile
    waitForFile: { path: "env:recovery/*/*", has: "PENDING-OLD-8E" }
    timeoutMs: 15000
    expect:
      - label: 前提成立：vault 内文件未被改写（备份 ≠ 保存）
        file: { path: plain.md, not: "PENDING-OLD-8E" }
  - name: 硬停机后重启（旧备份成为待处理记录，先不处置）
    do: restart
    expect:
      - shot: 重启后旧备份提示
      - label: 启动提示在场，含两个动作
        ax: { has: "恢复内容" }
      - label: 提示给出「丢弃备份」
        ax: { has: "丢弃备份" }
  - name: 不处置提示，继续编辑同一文件
    do: clickEditor
    dy: 6
  - name: 输入新内容
    do: type
    text: "NEWER-EDIT-8E"
    expect:
      - label: 新输入已进入编辑器
        editor: { has: "NEWER-EDIT-8E" }
  - name: 等新内容的备份落盘
    do: waitForFile
    waitForFile: { path: "env:recovery/*/*", has: "NEWER-EDIT-8E" }
    timeoutMs: 15000
    expect:
      - label: 新备份没有覆盖旧备份：恢复目录里保留两份记录
        glob: { dir: "env:recovery", pattern: ".*", min: 2 }
  - name: 点旧提示上的「丢弃备份」
    do: click
    target: { role: AXButton, name: "丢弃备份" }
    expect:
      - shot: 丢弃旧备份之后
      - label: 给出丢弃反馈
        ax: { has: "已丢弃崩溃备份" }
      - label: 新编辑仍在编辑器里
        editor: { has: "NEWER-EDIT-8E" }
      - label: 旧提示只处置了旧记录：恰剩新备份一份（旧实现按路径删，会剩 0 份）
        glob: { dir: "env:recovery", pattern: ".*", exact: 1 }
  - name: 再次硬停机重启，验证新备份仍可恢复
    do: restart
    expect:
      - label: 新备份仍触发恢复提示
        ax: { has: "恢复内容" }
  - name: 点「恢复内容」
    do: click
    target: { role: AXButton, name: "恢复内容" }
    expect:
      - shot: 恢复新备份之后
      - label: 恢复出的是新内容
        editor: { has: "NEWER-EDIT-8E" }
      - label: 被丢弃的旧内容没有回来
        editor: { not: "PENDING-OLD-8E" }
      - label: 恢复不写盘
        file: { path: plain.md, not: "NEWER-EDIT-8E" }
---

说明：对应 change preserve-vault-handoff-dec25 的「旧提示与后来编辑」。旧行为按路径同槽覆盖、按路径删除，
丢弃旧提示会把后来写的备份一并删掉；新合同保留一份待处理旧记录加最新工作备份，丢弃只作用于被指定的记录。
断言用「备份文件数」（min 2 / exact 1）而不依赖存储格式。

**未覆盖（需 Rust 临时目录测试与浏览器单测）**：两份未决已满后的拒覆与风险提示；写入中途中断；
旧格式信封；恢复期间继续键入与 token 过期（需要可控延时，本 runner 无注入点，不伪造）。
同一场景依赖冲突文案「备份已变化，请重新检查。」，真机无法稳定触发，亦归 Rust/浏览器。
