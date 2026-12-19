---
id: "1318-pinned-tabs-dec19"
item: 1318
tier: full
title: pin 标签——固定在最左、菜单 Pin/Unpin、批量关闭跳过 pin、单击树文件不替换 pin、⌘1 按显示顺序、重启恢复 pin 顺序（change add-pinned-tabs-dec19）
fixtures: [tabs-a.md, tabs-b.md, tabs-long.md, block-copy.md]
seed:
  registry:
    - { id: acc-pin, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-pin:
      panes:
        - { tabs: [tabs-a.md, tabs-b.md, tabs-long.md], pinned: [tabs-long.md], active: tabs-a.md }
      ratio: 0.5
steps:
  - name: 会话恢复——pin 标签（tabs-long）显示在最左，打开顺序不变；只有它带「已固定」读屏名
    do: waitFor
    waitFor:
      has: ["标签场景 A"]
    timeoutMs: 30000
    expect:
      - shot: 起点：tabs-long 固定在最左
      - label: 三个标签都在
        ax: { count: { pattern: "关闭 ", exact: 3 } }
      - label: 显示顺序 tabs-long → tabs-a → tabs-b
        ax: { has: "/AXRadioButton \\(tabs-long\\.md[^\\n]*[\\s\\S]*AXRadioButton \\(tabs-a\\.md[^\\n]*[\\s\\S]*AXRadioButton \\(tabs-b\\.md/" }
      - label: 只有一个标签带已固定读屏名
        ax: { count: { pattern: "已固定", exact: 1 } }
      - label: 前台是会话里存的激活项 tabs-a
        ax: { has: "/AXRadioButton \\(tabs-a\\.md[^\\n]*Value: true/" }

  - name: 右键 tabs-b——菜单第二项是 Pin Tab（未 pin）
    do: click
    target: { role: AXRadioButton, name: "^tabs-b\\.md", button: right }
    expect:
      - label: 菜单里有 Pin Tab
        ax: { has: "Pin Tab" }
      - label: 菜单里有 Reveal in File Tree 与 Close All Tabs（六项菜单仍完整）
        ax: { has: "Close All Tabs" }
      - label: 右键不改前台
        ax: { has: "/AXRadioButton \\(tabs-a\\.md[^\\n]*Value: true/" }
  - name: 点 Pin Tab
    do: click
    target: { any: "Pin Tab" }
    expect:
      - shot: tabs-b 被固定
      - label: 两个标签带已固定读屏名
        ax: { count: { pattern: "已固定", exact: 2 } }
      - label: 显示顺序 tabs-long → tabs-b → tabs-a（pin 追加在 pin 组末尾，未 pin 的 tabs-a 在后）
        ax: { has: "/AXRadioButton \\(tabs-long\\.md[^\\n]*[\\s\\S]*AXRadioButton \\(tabs-b\\.md[^\\n]*[\\s\\S]*AXRadioButton \\(tabs-a\\.md/" }
      - label: 右键 Pin 不改前台
        ax: { has: "/AXRadioButton \\(tabs-a\\.md[^\\n]*Value: true/" }

  - name: 等会话回写（防抖 1s）——盘上 pinned 按 pin 顺序，tabs 仍是打开顺序
    do: waitForFile
    waitForFile:
      path: "env:vault-sessions/acc-pin.json"
      has: "/\"pinned\": \\[\\s*\"tabs-long\\.md\",\\s*\"tabs-b\\.md\"\\s*\\]/"
    timeoutMs: 15000
    expect:
      - label: tabs 仍是打开顺序（不因 pin 重排）
        file: { path: "env:vault-sessions/acc-pin.json", has: "/\"tabs\": \\[\\s*\"tabs-a\\.md\",\\s*\"tabs-b\\.md\",\\s*\"tabs-long\\.md\"\\s*\\]/" }

  - name: ⌘1 跳显示顺序的第一个（pin 的 tabs-long），不是打开顺序的第一个
    do: key
    key: "cmd+1"
    expect:
      - label: 前台是 tabs-long
        ax: { has: "/AXRadioButton \\(tabs-long\\.md[^\\n]*Value: true/" }

  - name: 右键 tabs-a → Close Other Tabs——两个 pin 标签都不被关
    do: click
    target: { role: AXRadioButton, name: "^tabs-a\\.md", button: right }
    expect:
      - label: 菜单在场
        ax: { has: "Close Other Tabs" }
  - name: 点 Close Other Tabs
    do: click
    target: { any: "Close Other Tabs" }
    expect:
      - shot: 关闭其他之后 pin 仍在
      - label: 三个标签都还在（pin 被跳过；tabs-a 本身是目标）
        ax: { count: { pattern: "关闭 ", exact: 3 } }

  - name: 单击文件树之前先确认前台确实是 pin 标签（前提不隐式）
    do: settle
    expect:
      - label: 前台是 pin 的 tabs-long（⌘1 之后、Close Other Tabs 不改前台）
        ax: { has: "/AXRadioButton \\(tabs-long\\.md[^\\n]*已固定[^\\n]*Value: true/" }

  - name: 前台是 pin 标签时单击文件树——新开标签，pin 标签不被替换
    do: click
    target: { role: AXButton, name: "^block-copy\\.md$" }
    expect:
      - label: 标签数 +1
        ax: { count: { pattern: "关闭 ", exact: 4 } }
      - label: pin 的 tabs-long 仍在
        ax: { has: "/AXRadioButton \\(tabs-long\\.md/" }
      - label: 新标签 block-copy 成为前台（未 pin）
        ax: { has: "/AXRadioButton \\(block-copy\\.md[^\\n]*Value: true/" }
      - label: 仍是两个 pin
        ax: { count: { pattern: "已固定", exact: 2 } }

  - name: 等会话回写（防抖 1s）后再重启——新开的 block-copy 也要落盘
    do: waitForFile
    waitForFile:
      path: "env:vault-sessions/acc-pin.json"
      has: "block-copy.md"
    timeoutMs: 15000
    expect:
      - label: 盘上 tabs 含新开的 block-copy（打开顺序在末尾）
        file: { path: "env:vault-sessions/acc-pin.json", has: "block-copy.md" }

  - name: 重启——pin 状态与 pin 顺序恢复（tabs-long、tabs-b 在前）
    do: restart
    expect:
      - label: 两个标签带已固定读屏名
        ax: { count: { pattern: "已固定", exact: 2 } }
      - label: 显示顺序 tabs-long → tabs-b 在前
        ax: { has: "/AXRadioButton \\(tabs-long\\.md[^\\n]*[\\s\\S]*AXRadioButton \\(tabs-b\\.md/" }

  - name: 右键 block-copy → Close All Tabs——pin 保留，不回空工作区
    do: click
    target: { role: AXRadioButton, name: "^block-copy\\.md", button: right }
    expect:
      - label: 菜单在场
        ax: { has: "Close All Tabs" }
  - name: 点 Close All Tabs
    do: click
    target: { any: "Close All Tabs" }
    expect:
      - shot: 关闭全部后 pin 仍在
      - label: 只剩两个 pin 标签
        ax: { count: { pattern: "关闭 ", exact: 2 } }
      - label: 它们仍是已固定
        ax: { count: { pattern: "已固定", exact: 2 } }

  - name: 显式关闭 pin 标签照常（点 tabs-long 的关闭钮）
    do: click
    target: { role: AXButton, name: "^关闭 tabs-long\\.md$" }
    expect:
      - label: 只剩 tabs-b
        ax: { count: { pattern: "关闭 ", exact: 1 } }
      - label: 剩下的仍是已固定
        ax: { count: { pattern: "已固定", exact: 1 } }
---

# 1318 pin 标签（change add-pinned-tabs-dec19）

判什么：真实 WKWebView 下 pin 标签的显示顺序、右键菜单 Pin Tab、批量关闭跳过 pin、单击文件树不替换 pin、
⌘1 按显示顺序、重启恢复 pin 顺序、盘上 `pinned` 与 `tabs` 的两套顺序。

未在真机覆盖（就地写放弃理由）：
- 跨 pane 移动 / `pane.close` 合并后的 pin 顺序：账本路径由 `tests/unit/pinned-tabs.test.ts` 的 repinAtEnd /
  appendPinsInOrder 判定，双 pane 的 DOM 路径在 chromium 层已有分栏场景；真机双 pane 的 pin 顺序留待手感验收。
- 改名后 `pinned` 路径随迁：pin 状态在会话对象上、落盘路径由会话 `path` 派生（无第二份路径清单），
  没有可 remap 的第二真源，真机不再单列。
- 删除文件后恢复跳过 pin 条目：由 Rust `pinned_drops_illegal_duplicate_and_non_tab_entries` 与前端
  `restorePlan` / `applyPins` 只对真建成壳的条目落 pin 判定。

**环境与副作用**：合成 vault 与隔离 `XDG_CONFIG_HOME`；会话文件断言走 `env:` 前缀。
