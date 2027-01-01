---
# change tree-follow-jan01：打开文件时左栏自动跟随。
#
# 判据：目标文件在两级折叠目录下（树里看不见），经 ⌘P 打开后，左栏把两级祖先展开、目标行现身；
# 前台是它、正文上屏。切到另一个标签再切回，被手动折叠的祖先重新展开。
#
# 为什么要真机：跟随挂在前台文档同步点上，真实 WKWebView 的打开链路（快速打开 → 装载 → 同步）
# 与 chromium 桩的时序不同；滚动几何与当前行标记归 chromium 层（tests/visual/scenes/tree-follow-jan01.spec.ts），
# 套件没有滚动通道（见 69 的「通道与已知边界」）。
id: "1350-tree-follow-jan01"
item: 1350
tier: full
title: 打开折叠目录里的文件时左栏自动跟随——两级祖先展开、目标行现身；切回标签时重新跟随
fixtures: [plain.md]
open: plain.md
marker: "纯文本基线"
steps:
  - name: 就绪起点——根层文件行在场（后续负向断言的完整性见证）
    do: settle
    expect:
      - label: 根层有文件行
        ax: { has: "/AXButton \\(plain\\.md\\)/" }
      - label: 起点还没有本场景的目录
        ax: { not: "/AXButton \\(follow-outer\\)/" }

  - name: 外部造出两级嵌套的目标文件
    do: vaultWrite
    file: follow-outer/follow-inner/follow-target.md
    content: "# 跟随目标\n\nFOLLOW-1350-BODY\n"
    expect:
      - label: 磁盘上有了这个文件
        file: { path: follow-outer/follow-inner/follow-target.md, exists: true }
  - name: 等 watcher 收敛
    do: sleep
    ms: 1500
    expect:
      - label: 一级目录行在树里
        ax: { has: "/AXButton \\(follow-outer\\)/" }
      - label: 起点：二级目录行看不见（祖先折叠）
        ax: { not: "/AXButton \\(follow-outer/follow-inner\\)/" }
      - label: 起点：目标文件行看不见
        ax: { not: "/AXButton \\(follow-outer/follow-inner/follow-target\\.md\\)/" }
      - shot: 01-祖先折叠

  - name: 先拿前台（键入要求 key window）
    do: focusWindow
    retries: 4

  - name: ⌘P 打开快速打开
    do: keys
    keys: ["cmd+p"]
    expect:
      - label: 输入面出现
        ax: { has: "/AXComboBox \\(按路径快速打开文件\\)/" }

  - name: 键入目标的 vault 相对路径
    do: typeInNode
    target: { role: AXComboBox, name: "按路径快速打开文件|follow-target" }
    text: "follow-outer/follow-inner/follow-target.md"

  - name: 回车打开——左栏跟随
    do: key
    key: return
    expect:
      - label: 目标文件成为前台
        ax: { has: "/AXRadioButton \\(follow-target\\.md\\) Value: true/" }
      - label: 正文上屏
        editor: { has: "FOLLOW-1350-BODY" }
      - label: 二级目录行现身（一级祖先被展开）
        ax: { has: "/AXButton \\(follow-outer/follow-inner\\)/" }
      - label: 目标文件行现身（两级祖先都被展开）
        ax: { has: "/AXButton \\(follow-outer/follow-inner/follow-target\\.md\\)/" }
      - shot: 02-打开后跟随

  - name: 手动收起一级目录
    do: click
    target: { role: AXButton, name: "^follow-outer$" }
    expect:
      - label: 目标文件行随之消失
        ax: { not: "/AXButton \\(follow-outer/follow-inner/follow-target\\.md\\)/" }
      - label: 见证：根层行照旧在
        ax: { has: "/AXButton \\(plain\\.md\\)/" }
      - label: 前台不变（收起目录不动会话）
        ax: { has: "/AXRadioButton \\(follow-target\\.md\\) Value: true/" }

  - name: 切到另一个标签
    do: click
    target: { role: AXRadioButton, name: "^plain\\.md$" }
    expect:
      - label: 前台换到 plain.md
        ax: { has: "/AXRadioButton \\(plain\\.md\\) Value: true/" }
      - label: 折叠的目录没有被拽开（新前台不在它下面）
        ax: { not: "/AXButton \\(follow-outer/follow-inner/follow-target\\.md\\)/" }

  - name: 切回目标标签——再次跟随
    do: click
    target: { role: AXRadioButton, name: "^follow-target\\.md$" }
    expect:
      - label: 前台回到目标
        ax: { has: "/AXRadioButton \\(follow-target\\.md\\) Value: true/" }
      - label: 目标文件行重新现身
        ax: { has: "/AXButton \\(follow-outer/follow-inner/follow-target\\.md\\)/" }
      - shot: 03-切回后跟随
---

## 这个场景验什么

change `tree-follow-jan01` 的自动跟随在真实 WKWebView 上的落点：前台文档**变化**时，左栏展开它的全部祖先、
目标行现身。起点用「祖先折叠」的真实现场，因此「行出现了」只可能由打开时的跟随造成（场景里没有任何
展开目录的点击）。第二段先手动收起、再切走切回：切走时新前台不在那个目录下，折叠态保留；切回是一次
前台变化，照常跟随。

## 已知边界

- 滚动进视口与当前行标记不在本场景断言（套件无滚动通道，AX 也读不出当前行），归 chromium 层
  `tests/visual/scenes/tree-follow-jan01.spec.ts`。
- 惰性目录下的跟随同样归 chromium 层（合成验收 vault 里没有惰性目录 fixture）。
