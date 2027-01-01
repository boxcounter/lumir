---
id: "07c-external-reload"
item: 7
tier: full
title: M124 恢复路径之三——外部修改且缓冲干净时自动重载
fixtures: [plain.md]
open: plain.md
marker: "纯文本基线"
steps:
  - name: 干净缓冲下记录编辑器基线
    do: recordEditor
    as: clean
    expect:
      - label: 编辑器里是磁盘内容（无未保存改动）
        editor: { has: "第三行内容。" }
  - name: 外部改写磁盘文件
    do: vaultWrite
    file: plain.md
    content: "# 纯文本基线\n\n磁盘被外部改写，这一段只存在于磁盘。\n"
    expect:
      - label: 磁盘已按外部内容改写
        file: { path: plain.md, has: "只存在于磁盘" }
  - name: 等 watch 事件与自动重载（读的时刻要落在 toast 生命周期内）
    do: sleep
    ms: 2000
    expect:
      - shot: 自动重载之后
      - label: 编辑器内容等于外部写入的新内容
        editor: { has: "只存在于磁盘" }
      # change add-external-change-marks-jan01 起：干净缓冲的自动重载会留下改动标记——删掉的旧行以原文
      # 显示在原位（只在装饰层，不在文档里），「已自动重载」提示由改动条替代。AX 只读得到屏上文本，
      # 因此「旧内容不在文档里」改由改动条在场 + 保存链判据（下一步 ⌘S 不写旧内容）间接证明。
      - label: 给出改动反馈（改动条替代「已自动重载」提示）
        node: { role: AXButton, name: "^看过了$", present: true }
      - label: 不再弹「已自动重载」提示
        ax: { not: "已自动重载" }
  - name: 看过了，清掉改动标记
    do: click
    target: { role: AXButton, name: "^看过了$" }
    expect:
      - label: 旧内容不在文档里（标记清掉后屏上不再有旧行）
        editor: { not: "第三行内容。" }
      - label: 新内容仍在
        editor: { has: "只存在于磁盘" }
---

说明：外部修改的分支取决于缓冲是否 dirty——dirty 时给「重载（放弃我的修改）/保留我的版本」二选一，
**干净时自动重载**且不打扰用户。本场景走的是干净分支（不输入任何内容），断言编辑器文本被换成磁盘内容，
这是「自动重载真的发生」的直接证据。外部改动标记上线后（change add-external-change-marks-jan01），重载即刻
带改动条、删掉的旧行以原文留在屏上，直到点「看过了」；旧内容是否真的离开文档，在「看过了」之后判。
