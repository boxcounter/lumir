---
id: "888-list-line-indent"
item: 888
tier: full
title: 列表行缩进的行模型——父子同选整族缩进 / 凸排（含 `10.` 混合 marker 宽度、父项无位移不单独凸排）、6 行多选凸排（正向 / 反向同一结果）、未选行逐字节不动、一次撤销还原
fixtures: [list-line-indent-block.md, list-line-indent-block-reverse.md, list-line-indent-family.md, list-line-indent-family-wide.md, list-line-indent-family-nomove.md]
open: list-line-indent-block.md
marker: "alpha"
config:
  keys: { "Cmd-j": "editor.list-indent", "Cmd-Shift-j": "editor.list-outdent" }
steps:
  - name: 起点：源文件与渲染态都可读，[keys] 覆盖已生效
    do: record
    as: 原始基线
    file: list-line-indent-block.md
    expect:
      - label: 基线文件存在且可读（读不到一律 FAIL）
        file: { path: list-line-indent-block.md, exists: true }
      - label: 起点是干净的（标签读屏名没有「未保存」后缀）
        ax: { not: "（未保存）" }
      - label: "[keys] 覆盖已生效（没写进去则后面的按键全是空转）"
        file: { path: env:config.json, has: "\"Cmd-Shift-j\": \"editor.list-outdent\"" }
      - label: 渲染态可读（正向锚点）
        editor: { has: "alpha" }
      - shot: 起点

  - name: 建立编辑器焦点（点编辑器顶边；新会话光标在文档首行）
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }

  - name: 光标下移到第 3 行（`    - charlie`，起始列 0）
    do: keys
    keys: ["ctrl+n", "ctrl+n"]
    expect:
      - label: 纯光标移动不碰文档（正向锚点：编辑器此刻可读）
        editor: { has: "charlie" }

  - name: 向下扩选 5 行到第 8 行，再把选区头送到第 8 行行尾（共 6 行）
    # 扩选后 head 停在行首（列 0），按新合同「尾落行首不计入」第 8 行会被排除；
    # ⌃⇧E 把 head 送到该行行尾，才构成用户截图里的「选中整行内容」形态。
    do: keys
    keys:
      [
        "ctrl+shift+n",
        "ctrl+shift+n",
        "ctrl+shift+n",
        "ctrl+shift+n",
        "ctrl+shift+n",
        "ctrl+shift+e",
      ]
    expect:
      - label: 扩选手势不改文档（sha256 + mtime 双比）
        file: { path: list-line-indent-block.md, unchangedSince: 原始基线, mtimeUnchangedSince: 原始基线 }
      - label: 渲染态仍可读
        editor: { has: "hotel" }

  - name: ⌘⇧J（凸排）——选区触及的 6 行逐行处理
    do: key
    key: "cmd+shift+j"
    expect:
      - label: 焦点仍在编辑器里（命令命中即消费）
        ax: { focused: "AXTextArea" }

  - name: 按 ⌘S 落盘（发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对逐行凸排与未选行不动
    do: waitForFile
    waitForFile: { path: "list-line-indent-block.md", has: "/^  - charlie$/" }
    timeoutMs: 15000
    expect:
      - label: charlie 凸一层（4 → 2 空格）
        file: { path: list-line-indent-block.md, has: "/^  - charlie$/" }
      - label: 反向：charlie 原 4 空格形态不再存在
        file: { path: list-line-indent-block.md, not: "/^    - charlie$/" }
      - label: delta 凸一层（4 → 2 空格）
        file: { path: list-line-indent-block.md, has: "/^  - delta$/" }
      - label: echo 凸一层（2 → 0 空格）
        file: { path: list-line-indent-block.md, has: "/^- echo$/" }
      - label: foxtrot 凸一层（2 → 0 空格）
        file: { path: list-line-indent-block.md, has: "/^- foxtrot$/" }
      - label: golf 凸一层（4 → 2 空格）
        file: { path: list-line-indent-block.md, has: "/^  - golf$/" }
      - label: hotel 凸一层（2 → 0 空格）
        file: { path: list-line-indent-block.md, has: "/^- hotel$/" }
      - label: 未选中的首行 alpha 逐字节不动
        file: { path: list-line-indent-block.md, has: "/^- alpha$/" }
      - label: 未选中的 bravo 逐字节不动（首行下的子项不受牵连）
        file: { path: list-line-indent-block.md, has: "/^  - bravo$/" }
      - label: 未选中的末行 india 逐字节不动
        file: { path: list-line-indent-block.md, has: "/^- india$/" }
      - label: 没有引出「检测到外部修改」提示（自身写盘的回声护栏）
        ax: { not: "检测到外部修改" }
      - shot: 6 行凸排写回

  - name: 记下凸排后的磁盘基线（下一条撤销必须与它比较）
    do: record
    as: 凸排后基线
    file: list-line-indent-block.md

  - name: 一次 ⌘Z：单次 dispatch 应被撤销史归成一步
    do: key
    key: "cmd+z"
  - name: 按 ⌘S 落盘撤销（发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对撤销还原
    do: waitForFile
    waitForFile: { path: "list-line-indent-block.md", changedSince: "凸排后基线" }
    timeoutMs: 15000
    expect:
      - label: 一次撤销把 6 行全部还原（charlie 回到 4 空格）
        file: { path: list-line-indent-block.md, has: "/^    - charlie$/" }
      - label: 反向：凸排后的 `  - charlie` 不再存在
        file: { path: list-line-indent-block.md, not: "/^  - charlie$/" }
      - label: echo 回到 2 空格
        file: { path: list-line-indent-block.md, has: "/^  - echo$/" }
      - label: hotel 回到 2 空格
        file: { path: list-line-indent-block.md, has: "/^  - hotel$/" }
      - label: 撤销后与原始基线逐字节相同（本文件无见证字符，undo 应完全回到起点）
        file: { path: list-line-indent-block.md, unchangedSince: 原始基线 }
      - label: 撤销真的写了一次盘（与凸排后基线不同——凸排从未落盘时这条会红）
        file: { path: list-line-indent-block.md, changedSince: 凸排后基线 }
      - shot: 一次撤销后

  - name: 换一份同内容的 fixture 做反向选区（新会话光标回到首行，避免复用上一会话的光标 / 选区状态）
    do: open
    file: list-line-indent-block-reverse.md
    marker: "alpha"
    expect:
      - label: 反向选区用的 fixture 已装载
        editor: { has: "alpha" }

  - name: 建立编辑器焦点，光标移到第 8 行行尾
    do: clickEditor
    expect:
      - label: 焦点在编辑器正文里
        ax: { focused: "AXTextArea" }

  - name: 记下反向 fixture 的原始基线（收尾必须与它逐字节比较）
    do: record
    as: 反向基线
    file: list-line-indent-block-reverse.md

  - name: 光标下移到第 8 行并到行尾（⌃N ×7 + ⌃E）
    do: keys
    keys:
      [
        "ctrl+n",
        "ctrl+n",
        "ctrl+n",
        "ctrl+n",
        "ctrl+n",
        "ctrl+n",
        "ctrl+n",
        "ctrl+e",
      ]
    expect:
      - label: 落点已钉住（编辑器可读 hotel）
        editor: { has: "hotel" }

  - name: 向上扩选 5 行（第 8 → 3 行，反向选区），再把选区头送到第 3 行行首
    do: keys
    # 从第 8 行行尾起，第一次 ⌃⇧P 先补齐当前行到行首；之后五次才逐行到第 3 行。
    # 旧视觉行配方只发五次，会漏掉 charlie；⌃⇧A 保留作行首归位护栏。
    keys:
      [
        "ctrl+shift+p",
        "ctrl+shift+p",
        "ctrl+shift+p",
        "ctrl+shift+p",
        "ctrl+shift+p",
        "ctrl+shift+p",
        "ctrl+shift+a",
      ]
    expect:
      - label: 扩选手势不改文档
        file: { path: list-line-indent-block-reverse.md, has: "/^    - charlie$/" }

  - name: ⌘⇧J（凸排）——反向选区必须得到与正向相同的逐行结果
    do: key
    key: "cmd+shift+j"
    expect:
      - label: 焦点仍在编辑器里
        ax: { focused: "AXTextArea" }

  - name: 按 ⌘S 落盘（发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对反向选区结果
    do: waitForFile
    waitForFile: { path: "list-line-indent-block-reverse.md", has: "/^  - charlie$/" }
    timeoutMs: 15000
    expect:
      - label: charlie 凸一层（与正向相同）
        file: { path: list-line-indent-block-reverse.md, has: "/^  - charlie$/" }
      - label: delta 凸一层
        file: { path: list-line-indent-block-reverse.md, has: "/^  - delta$/" }
      - label: echo 凸一层
        file: { path: list-line-indent-block-reverse.md, has: "/^- echo$/" }
      - label: foxtrot 凸一层
        file: { path: list-line-indent-block-reverse.md, has: "/^- foxtrot$/" }
      - label: golf 凸一层
        file: { path: list-line-indent-block-reverse.md, has: "/^  - golf$/" }
      - label: hotel 凸一层
        file: { path: list-line-indent-block-reverse.md, has: "/^- hotel$/" }
      - label: 未选中的首行 alpha 逐字节不动
        file: { path: list-line-indent-block-reverse.md, has: "/^- alpha$/" }
      - label: 未选中的 bravo 逐字节不动（首行下的子项不受牵连）
        file: { path: list-line-indent-block-reverse.md, has: "/^  - bravo$/" }
      - label: 未选中的末行 india 逐字节不动
        file: { path: list-line-indent-block-reverse.md, has: "/^- india$/" }
      - shot: 反向选区-逐行凸排

  - name: 一次 ⌘Z + ⌘S 把反向凸排还原，收尾文件回到原始形态
    do: keys
    keys: ["cmd+z", "cmd+s", "cmd+s"]
  - name: 核对收尾
    do: waitForFile
    waitForFile: { path: "list-line-indent-block-reverse.md", has: "/^    - charlie$/" }
    timeoutMs: 15000
    expect:
      - label: charlie 回到 4 空格
        file: { path: list-line-indent-block-reverse.md, has: "/^    - charlie$/" }
      - label: golf 回到 4 空格
        file: { path: list-line-indent-block-reverse.md, has: "/^    - golf$/" }
      - label: hotel 回到 2 空格
        file: { path: list-line-indent-block-reverse.md, has: "/^  - hotel$/" }
      - label: 撤销后反向 fixture 与反向基线逐字节相同
        file: { path: list-line-indent-block-reverse.md, unchangedSince: 反向基线 }

  - name: 换一份父子同选的 fixture（父项 bravo + 两个子项 charlie / delta），新会话光标回到首行
    do: open
    file: list-line-indent-family.md
    marker: "alpha"
    expect:
      - label: 父子同选 fixture 已装载
        editor: { has: "alpha" }

  - name: 建立编辑器焦点（新会话光标在文档首行）
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }

  - name: 记下父子同选 fixture 的原始基线（整族缩进 → 凸排必须逐字节回到它）
    do: record
    as: 家族基线
    file: list-line-indent-family.md

  - name: 光标下移到第 2 行（`- bravo`），向下扩选 2 行到第 4 行行尾（父项 + 两个子项）
    do: keys
    keys: ["ctrl+n", "ctrl+shift+n", "ctrl+shift+n", "ctrl+shift+e"]
    expect:
      - label: 扩选手势不改文档
        file: { path: list-line-indent-family.md, has: "/^- bravo$/" }

  - name: ⌘J（缩进）——父项与子项同选，整族右移
    do: key
    key: "cmd+j"
    expect:
      - label: 焦点仍在编辑器里（命令命中即消费）
        ax: { focused: "AXTextArea" }

  - name: 按 ⌘S 落盘（发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  - name: 落盘后核对整族缩进与未选行不动
    do: waitForFile
    waitForFile: { path: "list-line-indent-family.md", has: "/^  - bravo$/" }
    timeoutMs: 15000
    expect:
      - label: 父项 bravo 右移一层（0 → 2 空格）
        file: { path: list-line-indent-family.md, has: "/^  - bravo$/" }
      - label: charlie 落到父项移动后的内容列（2 → 4 空格）
        file: { path: list-line-indent-family.md, has: "/^    - charlie$/" }
      - label: delta 与 charlie 同列（2 → 4 空格，仍是同级）
        file: { path: list-line-indent-family.md, has: "/^    - delta$/" }
      - label: 反向：charlie 没有留在旧列（父子层级被压平的直接判据）
        file: { path: list-line-indent-family.md, not: "/^  - charlie$/" }
      - label: 反向：delta 没有留在旧列
        file: { path: list-line-indent-family.md, not: "/^  - delta$/" }
      - label: 未选中的首行 alpha 逐字节不动
        file: { path: list-line-indent-family.md, has: "/^- alpha$/" }
      - label: 未选中的末行 echo 逐字节不动
        file: { path: list-line-indent-family.md, has: "/^- echo$/" }
      - label: 没有引出「检测到外部修改」提示（自身写盘的回声护栏）
        ax: { not: "检测到外部修改" }
      - shot: 整族缩进

  - name: 记下整族缩进后的磁盘基线（下一步凸排必须与它不同）
    do: record
    as: 整族缩进后基线
    file: list-line-indent-family.md

  - name: ⌘⇧J（凸排）+ ⌘S——同一批行整族左移，应逐字节回到原始基线
    do: keys
    keys: ["cmd+shift+j", "cmd+s", "cmd+s"]
  - name: 落盘后核对整族凸排与互逆
    do: waitForFile
    waitForFile: { path: "list-line-indent-family.md", changedSince: "整族缩进后基线" }
    timeoutMs: 15000
    expect:
      - label: 父项 bravo 回到 0 格
        file: { path: list-line-indent-family.md, has: "/^- bravo$/" }
      - label: charlie 回到 2 格（跟随父项实际位移 −2）
        file: { path: list-line-indent-family.md, has: "/^  - charlie$/" }
      - label: delta 回到 2 格
        file: { path: list-line-indent-family.md, has: "/^  - delta$/" }
      - label: 反向：缩进后的 4 格形态不再存在（凸排真的写了盘）
        file: { path: list-line-indent-family.md, not: "/^    - charlie$/" }
      - label: 整族「缩进 → 凸排」与原始基线逐字节相同（互逆）
        file: { path: list-line-indent-family.md, unchangedSince: 家族基线 }
      - label: 凸排真的落了一次盘（与缩进后基线不同）
        file: { path: list-line-indent-family.md, changedSince: 整族缩进后基线 }
      - shot: 整族凸排回到原样

  - name: 换混合 marker 宽度的 fixture（`10.` 父项 + `- ` 子项）
    do: open
    file: list-line-indent-family-wide.md
    marker: "foxtrot"
    expect:
      - label: 混合宽度 fixture 已装载
        editor: { has: "foxtrot" }

  - name: 建立编辑器焦点（新会话光标在文档首行）
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }

  - name: 记下混合宽度 fixture 的原始基线
    do: record
    as: 宽家族基线
    file: list-line-indent-family-wide.md

  - name: 光标下移到第 2 行（`10. golf`），扩选到第 3 行行尾（父项 + 子项）
    do: keys
    keys: ["ctrl+n", "ctrl+shift+n", "ctrl+shift+e"]
    expect:
      - label: 扩选手势不改文档
        file: { path: list-line-indent-family-wide.md, has: "/^10[.] golf$/" }

  - name: ⌘J（缩进）——`10.` 宽父项 + 子项同选
    do: key
    key: "cmd+j"
    expect:
      - label: 焦点仍在编辑器里
        ax: { focused: "AXTextArea" }

  - name: 按 ⌘S 落盘（发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]
  # 编号口径（change renumber-list-on-indent-dec03，4e6beda6 起）：TAB / SHIFT+TAB 改变项首行的
  # 组归属后，命令 SHALL 按**最终结构**重排受影响的有序列表组，且「本次 indent 新建的子列表首项
  # SHALL 为 1」（openspec/specs/keymap-commands/spec.md 的「列表行缩进键与有序编号重排（TAB /
  # SHIFT+TAB）」requirement，start 条）。本 fixture 里 `10. golf` 缩进后成为 `9. foxtrot` 下的
  # **新子列表首项** ⇒ 编号重排为 `1.`（marker 宽 3 → 2）。同一 requirement 的「父项联动」条：
  # 父项 marker 行在行集内时，子项目标列 = 父项**移动后**的内容列 = 3 + 2 + 1 = 6，所以 hotel
  # 4 → 6 空格（旧断言写 7 是「父项仍占 10. 宽度」的旧口径）。产品与本条 spec 一致：2026-12-09
  # 真机落盘内容为 `9. foxtrot\n   1. golf\n      - hotel\n`（888 的 steps.md:219）。旧断言钉死
  # `   10. golf` / 7 格，因此恒红——是 oracle 陈旧，不是产品缺陷。
  - name: 落盘后核对宽父项与子项的落列
    do: waitForFile
    waitForFile: { path: "list-line-indent-family-wide.md", has: "/^   1[.] golf$/" }
    timeoutMs: 15000
    expect:
      - label: 父项 `10. golf` 右移 3 格（按 `9. ` 的内容列）且编号按新归属重排为 `1.`
        file: { path: list-line-indent-family-wide.md, has: "/^   1[.] golf$/" }
      - label: 反向：编号没有被原地保留（「只挪位、不重排」的回归判红）
        file: { path: list-line-indent-family-wide.md, not: "/^   10[.] golf$/" }
      - label: 子项 hotel 落到父项移动后的内容列 6（4 → 6 空格，按重排后的 `1. ` 宽度）
        file: { path: list-line-indent-family-wide.md, has: "/^      - hotel$/" }
      - label: 反向：hotel 没有留在旧列 4 格（跟随父项而非旧树坐标的直接判据）
        file: { path: list-line-indent-family-wide.md, not: "/^    - hotel$/" }
      - label: 未选中的首行 `9. foxtrot` 逐字节不动
        file: { path: list-line-indent-family-wide.md, has: "/^9[.] foxtrot$/" }
      - shot: 宽父项整族缩进

  - name: ⌘⇧J（凸排）+ ⌘S——宽父项整族回到原样
    do: keys
    keys: ["cmd+shift+j", "cmd+s", "cmd+s"]
  - name: 落盘后核对宽父项的逐字节互逆
    do: waitForFile
    waitForFile: { path: "list-line-indent-family-wide.md", has: "/^    - hotel$/" }
    timeoutMs: 15000
    expect:
      - label: 子项 hotel 回到 4 格（跟随父项实际位移 −3）
        file: { path: list-line-indent-family-wide.md, has: "/^    - hotel$/" }
      - label: 反向：缩进态的 6 格形态不再存在
        file: { path: list-line-indent-family-wide.md, not: "/^      - hotel$/" }
      - label: 宽父项整族「缩进 → 凸排」与宽家族基线逐字节相同
        file: { path: list-line-indent-family-wide.md, unchangedSince: 宽家族基线 }
      - shot: 宽父项整族凸排回到原样

  - name: 换「父项无可动位移」的对照 fixture（顶层父项 + 子项）
    do: open
    file: list-line-indent-family-nomove.md
    marker: "india"
    expect:
      - label: 对照 fixture 已装载
        editor: { has: "india" }

  - name: 建立编辑器焦点（新会话光标在文档首行）
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }

  - name: 记下对照 fixture 的基线（no-op 必须不改内容）
    do: record
    as: 无位移基线
    file: list-line-indent-family-nomove.md

  - name: 光标留在第 1 行，扩选到第 2 行行尾（顶层父项 india + 子项 juliet）
    do: keys
    keys: ["ctrl+shift+n", "ctrl+shift+e"]
    expect:
      - label: 扩选手势不改文档
        file: { path: list-line-indent-family-nomove.md, has: "/^- india$/" }

  - name: ⌘⇧J（凸排）+ ⌘S——父项已在顶层，子项 MUST NOT 单独凸排
    do: keys
    keys: ["cmd+shift+j", "cmd+s", "cmd+s"]
  # no-op 保存没有可等待的**正向**事实：等待一个本来就会成立的条件等于没等。改用显式缺席窗口
  # （1500ms，覆盖 266p 实测 ~400ms 写盘 + IPC 裕量，且不短于旧写法的 1200ms），再判
  # unchangedSince + mtimeUnchangedSince——错误路径（子项被单独凸排）会在这段窗口内落盘并被判红。
  - name: 核对 no-op 与「子项没有单独凸排」（1500ms 缺席窗口）
    do: sleep
    ms: 1500
    expect:
      - label: 焦点仍在编辑器里（no-op 也命中即消费）
        ax: { focused: "AXTextArea" }
      - label: 文档与基线逐字节相同，且子项仍在父项之下（2 格；sha256 + mtime 双判，字节相等已蕴含 has）
        file:
          {
            path: list-line-indent-family-nomove.md,
            has: "/^  - juliet$/",
            unchangedSince: 无位移基线,
            mtimeUnchangedSince: 无位移基线,
          }
      - label: 反向：子项没有被单独凸到 0 列
        file: { path: list-line-indent-family-nomove.md, not: "/^- juliet$/" }
      - shot: 无位移对照

teardown:
  - label: 收尾：正向 fixture 与原始基线逐字节相同
    file: { path: list-line-indent-block.md, unchangedSince: 原始基线 }
  - label: 收尾：反向 fixture 与反向基线逐字节相同
    file: { path: list-line-indent-block-reverse.md, unchangedSince: 反向基线 }
  - label: 收尾：父子同选 fixture 与家族基线逐字节相同
    file: { path: list-line-indent-family.md, unchangedSince: 家族基线 }
  - label: 收尾：混合宽度 fixture 与宽家族基线逐字节相同
    file: { path: list-line-indent-family-wide.md, unchangedSince: 宽家族基线 }
  - label: 收尾：无位移对照 fixture 与无位移基线逐字节相同
    file: { path: list-line-indent-family-nomove.md, unchangedSince: 无位移基线 }
---

# 列表行缩进的行模型：多行选区（change rework-list-tab-line-model-nov27）

## 这个场景验什么、不验什么（先读这段）

`Tab` / `Shift-Tab` 的**按键链路**在真机上不可注入（KimiCU 的 `press_key("tab")` 产不出
WKWebView 的 Tab keydown，M240 三路归因），所以本场景与场景 43 同一口径：经 `[keys]` 把
`editor.list-indent` / `editor.list-outdent` 绑到通道可达的 `⌘J` / `⌘⇧J`，验**同一条命令**
在真机 WKWebView 上的「选区 → 行集 → 逐行写回 → 落盘」。`Tab` 键本身的链路归 chromium 场景
`tests/visual/scenes/m239-list-tab-indent.spec.ts`。

本场景守的是行模型的**多行选区**半边（单行 / 引用 / 有序 / 非列表在场景 43）：

1. **6 行选区逐行凸排**（用户截图形态）：第 3–8 行各按归属项的结构步长删前导空白；
   charlie / delta / golf 从 4 空格回到 2，echo / foxtrot / hotel 从 2 空格回到 0。
2. **未选中的行逐字节不动**：首行 `- alpha`、首行下的 `  - bravo`、末行 `- india` 的 `has` 是行模型
   的边界断言。如实登记：本场景的 head 在末行 hotel（无子项），旧 head 模型也只改 hotel 一项，所以
   这三条**不足以单独区分旧模型**；「不带子树」的区分度由 `tests/unit/list-indent.test.ts` 与
   chromium 的 bravo + child 用例提供，不要把本场景读成那条回归的唯一防线。
3. **正向 / 反向选区同一结果**：第二次从第 8 行向第 3 行反向扩选，凸排后的磁盘形态与正向逐字节
   相同。两份 fixture 内容逐字节相同——反向用例的增量是**选区方向 + 新会话的干净光标状态**，
   不是新的文档形态。
4. **一次撤销还原**：多行编辑是单次 dispatch，⌘Z 一次回到按键前；撤销后与「原始基线 / 反向基线」
   逐字节比较（`unchangedSince`），并用「凸排后基线」的 `changedSince` 堵死「撤销只在内存里、
   没写盘」的空过。
5. **父子同选整族缩进 / 凸排**（change `fix-parent-child-list-indent-nov30`）：父项 marker 行在
   选区行集内时，子项目标列取**父项移动后的内容列**——bullet 家族 2 → 4 空格，`10.` 宽父项
   下的 `- ` 子项 4 → 6 空格（缩进后父项编号重排成 `1.`，内容列 = 3 + 2 + 1 = 6，见下条）。
   反向断言「子项没有留在旧列」（`not: /^  - charlie$/`、`not: /^    - hotel$/`）是「层级没有
   被压平」的直接判据：只判父项动了会漏掉子项变成父项同级项的回归。整族再 ⌘⇧J 后与基线逐字节
   相同，钉住「先缩进再凸排」互逆。
6. **有序编号随缩进重排**（change `renumber-list-on-indent-dec03`，2026-12-03 起，推翻 2026-11-27
   的切断）：TAB / SHIFT+TAB 改变项首行的组归属后，命令 SHALL 按**最终结构**重排受影响的有序列表
   组，且「本次 indent 新建的子列表首项 SHALL 为 1」（`openspec/specs/keymap-commands/spec.md` 的
   「列表行缩进键与有序编号重排（TAB / SHIFT+TAB）」requirement 的 start 条）。本场景的 `10. golf`
   缩进后成为 `9. foxtrot` 下的新子列表首项 ⇒ 磁盘上的编号是 `   1. golf`。旧断言钉 `   10. golf`
   （= 2026-11-27 那版「缩进不改编号」的口径）因此恒红，属 oracle 陈旧；本场景按**当前 spec**
   判 `   1. golf`，并用 `not: /^   10[.] golf$/` 挡住「只挪位、不重排」的回归。凸排方向仍与
   基线逐字节相同（`9.` 组复原 ⇒ `10. golf`），互逆断言因此照旧。
7. **父项无可动位移时子项不单独凸排**：顶层父项 + 子项整族 ⌘⇧J 是 no-op（父项 0 位移 ⇒ 子项
   目标列就是它当前所在的列），文件与基线逐字节相同、子项没有被单独捋到 0 列。

**不验**：逐像素观感（行首空白的渲染跟随归视觉门禁与 Alex 手感）；`Tab` / `Shift-Tab` 的默认
绑定链路（chromium 覆盖）；「选区尾落在行首不计入」的精确边界（AX 读不到选区，归
`tests/unit/list-indent.test.ts` 的专项用例）；多 range 选区（产品入口只有单 range，父项 + 非首
子项的并集形态归单测）。

## 判据走哪几条通道

| 要判的东西 | 通道 | 为什么不是别的 |
|---|---|---|
| 逐行写回（每行缩进量） | **落盘后的 vault 文件**（行锚点正则） | 编辑器 AX 读数是**渲染后**文本：列表 marker 被 widget 替换、行首空白不进 AX——源码级判据只能从磁盘取 |
| 命令真的被注入落实 | 每个操作步后的**配对的磁盘正向断言**（`^  - charlie$` 等） | 文件变了且变成期望形态，说明扩选与 ⌘⇧J 都落了地；⌘S 丢键会让正向断言直接红 |
| [keys] 覆盖本身生效 | 隔离 `config.json` 的内容 | 覆盖没写进去时所有按键空转，文件断言会「恰好保持原样」伪装成 PASS——先读回配置再开跑 |
| 未选行不动 | 行锚点 `has`（alpha / bravo / india）+ 撤销后的 `unchangedSince` 基线 | 只看被改行会漏掉「顺手带走未选行」的回归；这三行的 `has` 是边界判据——「不带子树」的旧模型区分度由单测 / chromium 的 bravo + child 用例承担，本场景不独自承担 |
| 父子层级是否保持 | 父项 / 子项各自的**行锚点**（2 vs 4 空格、3 vs 6 空格）+ `not` 旧列 | 只判「父项动了」会漏掉子项被压平成父项同级项；旧树坐标与父项移动后的内容列在 `10.` → `1.` 重排下相差 2 格，`not: /^    - hotel$/` 是那条差的判据 |
| 有序编号随缩进重排 | 磁盘行锚点 `/^   1[.] golf$/` + 反向 `not: /^   10[.] golf$/` | 当前口径见 change renumber-list-on-indent-dec03（新建子列表首项 = 1）；`not` 挡住「只挪位、不重排」的回归。旧口径（保留 `10.`）是 2026-11-27 的切断，已被推翻 |
| 父项无位移时子项不单独动 | no-op 后 `unchangedSince` 基线 + `not: /^- juliet$/` | 子项单独凸排会让文件变化并被 `unchangedSince` 判红；正向 `has` 单独不断言「没动过」（内容本来就对） |
| 一次撤销 | `changedSince: 凸排后基线` + 还原形态 | 只判形态会在「从未落盘」时空过（M256 现场）；先记凸排后基线再比 |
| 焦点是否仍在编辑器 | `ax: { focused: "AXTextArea" }` | 命令命中即消费的直接后果；焦点跑了说明按键落到别处 |

**落点纪律**（与场景 43 同）：`open` 之后必须 `clickEditor`；不用 `ctrl+a` 定位行首——KimiCU 对
`ctrl+a` 走 AX 全选兼容路径（零键盘事件，场景 68 的现场），会把选区变成全文。本场景的行首用
`ctrl+shift+a`（扩选到行首）把 head 钉在行首。三段父子用例各用**一份独立 fixture**：`open` 一个
新文件才拿到「新会话光标回到首行」的干净状态，同一文件重复 `open` 不保证光标复位，行号步进会漂。

## 已知边界

- **扩选键会整批丢键**：`ctrl+shift+n` / `ctrl+shift+p` 与 `⌘⇧J` / `⌘S` 都是 chord，套件保持
  盲发不重试（⌘S 发两次换一次容错）。红了先复跑一次再判产品缺陷（REVIEW.md「键盘注入丢键」条）；
  两种红可区分：① 某个 `has` 正向断言红但文件完全没变 ⇒ 多为 ⌘⇧J / ⌘S 丢了；② 变了但不在
  期望行 ⇒ 先查扩选落点；③ `focused` 红 ⇒ 焦点没在编辑器里，先看 `clickEditor`。
- **选区本身不可见**：AX 读不到选区，6 行是否真的被选中由「6 行都按期望形态改写」反推；
  扩选丢一拍时通常表现为只改了一部分行，断言会如实判红，不会假绿。
- **不做手感判定**：行首空白被渲染层隐藏后的观感归 Alex，本场景只留截图证据。
- **`state.readOnly` 守卫在真机上仍无入口**（editable-non-md-files 之后凡能进编辑器的文件类都可
  编辑），不在本场景的覆盖声明里（同场景 43 的口径）。
