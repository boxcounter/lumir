---
id: "19b-vault-switch-discard-keeps-other-vault-backup"
item: 19
tier: full
title: 放弃 A 的修改并切到 B——只清 A 的备份，B 里同名文件的备份逐字保留且仍可恢复
fixtures: [plain.md]
open: plain.md
marker: "纯文本基线"
seed:
  registry:
    - { id: acc-a, path: $vault, lastOpenedAt: 1757000002000 }
    - { id: acc-b, path: $vault2, lastOpenedAt: 1757000001000 }
steps:
  - name: 给 B 写一份与 A 同名的文件
    do: vaultWrite
    vault: second
    file: plain.md
    content: "# B 库基线\n\nB-BASE-19B 正文\n"
  - name: 切到 B（此时 A 无未保存修改，不触发拦截）
    do: click
    target: { any: "点击查看全部 vault" }
  - name: 点 B 那一行
    do: click
    target: { role: AXStaticText, any: "lumir-m102-acceptance-b" }
  - name: 等切到 B 完成
    do: waitFor
    waitFor:
      has: ["vault：lumir-m102-acceptance-b（点击查看全部 vault）"]
      not: ["AXProgressIndicator"]
    timeoutMs: 60000
  - name: 在 B 里打开同名文件
    do: open
    file: plain.md
    marker: "B-BASE-19B"
  - name: 在 B 里制造未保存修改
    do: clickEditor
    dy: 6
  - name: 输入 B 的内容
    do: type
    text: "B-EDIT-19B"
    expect:
      - editor: { has: "B-EDIT-19B" }
  - name: 等 B 的备份落盘
    do: waitForFile
    waitForFile: { path: "env:recovery/*/*", has: "B-EDIT-19B" }
    timeoutMs: 15000
  - name: 记下 B 备份文件的字节基线（此刻恢复目录里只有 B 这一份，glob 取到的就是它）
    do: record
    as: bBackup
    file: "env:recovery/*/*"
  - name: 硬停机，改从 A 启动（B 的备份留在磁盘上）
    do: configWrite
    lastVault: $vault
    expect:
      - label: 当前在 A
        ax: { has: "vault：lumir-m102-acceptance（点击查看全部 vault）" }
  - name: 在 A 里制造未保存修改
    do: clickEditor
    dy: 6
  - name: 输入 A 的内容
    do: type
    text: "A-EDIT-19B"
    expect:
      - editor: { has: "A-EDIT-19B" }
  - name: 等 A 的备份落盘
    do: waitForFile
    waitForFile: { path: "env:recovery/*/*", has: "A-EDIT-19B" }
    timeoutMs: 15000
    expect:
      - label: 两个库各有一份备份
        glob: { dir: "env:recovery", pattern: ".*", exact: 2 }
  - name: 请求切到 B
    do: click
    target: { any: "点击查看全部 vault" }
  - name: 点 B 那一行（被未保存修改拦下）
    do: click
    target: { role: AXStaticText, any: "lumir-m102-acceptance-b" }
    expect:
      - label: 拦截提示在场
        ax: { has: "切换会丢弃这些修改" }
  - name: 放弃修改并切换
    do: click
    target: { role: AXButton, name: "^放弃修改并切换$" }
  - name: 等 A 的备份被清掉（file 路径通配只读 mtime 最新的一份：A 的文件在时读到的是 A、不含 B 标记，所以等到含 B 标记就说明 A 已清）
    do: waitForFile
    waitForFile: { path: "env:recovery/*/*", has: "B-EDIT-19B" }
    timeoutMs: 15000
  - name: 等 B 的恢复提示出现（B 的备份仍在）
    do: waitFor
    waitFor:
      has: ["vault：lumir-m102-acceptance-b（点击查看全部 vault）", "恢复内容"]
      not: ["AXProgressIndicator"]
    timeoutMs: 60000
    expect:
      - shot: 切到 B 之后
      - label: A 的备份已按源库清理，B 的备份留下（旧实现按当前库清，会删 B 的同名备份并留下 A 的）
        glob: { dir: "env:recovery", pattern: ".*", exact: 1 }
      - label: 留下的是 B 的备份，字节与 mtime 同切换前记下的基线完全相同（B 的同名备份没被改写）
        file: { path: "env:recovery/*/*", has: "B-EDIT-19B", not: "A-EDIT-19B", unchangedSince: bBackup, mtimeUnchangedSince: bBackup }
  - name: 点「恢复内容」
    do: click
    target: { role: AXButton, name: "恢复内容" }
    expect:
      - label: 恢复的是 B 的内容
        editor: { has: "B-EDIT-19B" }
      - label: 没有混入 A 的内容
        editor: { not: "A-EDIT-19B" }
      - label: A 的文件未被写入
        file: { path: plain.md, not: "A-EDIT-19B" }
---

说明：对应 change preserve-vault-handoff-dec25 的「放弃时两库同名」。B 的备份由 B 自己的真实流程产生，
重启后留在磁盘上。

runner 边界（已读 `lib/execute.mjs`）：`file` 与 `waitForFile` 的 `env:recovery/*/*` 通配逐段展开，但多个命中时只取 mtime 最新的一份读正文，没有「任一文件含某串」的原语，也算不出 vault-key；所以两库同名记录靠三件事间接判：glob 文件个数（2 → 1）、B 单独存在时记下的字节 / mtime 基线、等到最新文件含 B 标记（A 已清）。需要逐库读内容的判据只能放 Rust 临时目录测试。

**未覆盖（需 Rust 临时目录测试与浏览器单测）**：切换未提交 / 目标失败 / 重定位取消时两库备份都保留；
等待期间产生新编辑使旧决定失效；旧库清理失败的提示（需要可控故障注入点）；A→B→A 同库重开乱序；
外部更新迟到回包、图片粘贴换文档、定时任务读取后切库。本 runner 没有延时注入点，这些不在此伪造。
