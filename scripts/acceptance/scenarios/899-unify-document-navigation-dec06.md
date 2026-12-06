---
# change unify-document-navigation-dec06：正文链接手势统一 + 每标签文档访问历史。
#
# 判据（真实 WKWebView）：普通点击正文链接 = 当前标签换文档；⌘-点击 / ⌘⏎ = 新标签；
# ⌘[ / ⌘] 只回 / 进当前标签的文档栈；⌘⇧[ / ⌘⇧] 仍是标签循环；dirty 时普通点击退回新标签，
# 原标签的未保存内容原样保留；全程不改写源文件。
#
# 为什么这条判据要真机：普通点击的按下 / 抬起时序、widget 按压进入源码与真实鼠标之间的竞争、
# 以及 WKWebView 的 ⌘[ / ⌘⇧[ 事件形态，chromium 层只能近似（结构场景见
# tests/visual/scenes/unify-document-navigation-dec06.spec.ts）。
id: "899-unify-document-navigation-dec06"
item: 899
tier: full
title: 正文链接手势统一——普通点击当前标签、修饰键新标签、每标签 Back/Forward 与 dirty 退回
steps:
  - name: 造三份合成笔记——首行是标准链接，末行是正文
    do: vaultWrite
    file: nav-a.md
    content: "[去乙](nav-b.md)\n\n甲正文。\n"
  - name: 造 nav-b
    do: vaultWrite
    file: nav-b.md
    content: "乙正文。\n"
  - name: 造 nav-c
    do: vaultWrite
    file: nav-c.md
    content: "丙正文。\n"

  - name: 打开 nav-a（树单击 = 当前标签）
    do: open
    file: nav-a.md
    marker: "甲正文"
    expect:
      - label: 源文档装载进编辑器
        editor: { has: "甲正文" }
      - label: 只有一个标签
        ax: { count: { pattern: "关闭 ", exact: 1 } }

  - name: 拿前台并把焦点建立到首行行尾（避开链接，不触发导航）
    do: clickEditor
    dx: 600
    dy: 6
    real: true
    retries: 4
    expect:
      - label: 焦点建立后仍停在 nav-a（点击落在链接右侧）
        editor: { has: "甲正文" }
      - label: 链接仍是渲染态
        editor: { not: "[去乙](nav-b.md)" }

  - name: 记录三份文档的落盘基线
    do: record
    file: nav-a.md
    as: nav-a 基线
  - name: 记录 nav-b 基线
    do: record
    file: nav-b.md
    as: nav-b 基线
  - name: 记录 nav-c 基线
    do: record
    file: nav-c.md
    as: nav-c 基线

  - name: 普通点击首行链接：当前标签就地换到 nav-b
    do: clickEditor
    dx: 50
    dy: 6
    real: true
    retries: 2
    expect:
      - label: 当前标签上屏 nav-b 的正文
        editor: { has: "乙正文。" }
      - label: 源文档正文不再上屏（不是「两个文档同屏」）
        editor: { not: "甲正文" }
      - label: 标签总数仍是 1（MUST NOT 新开标签）
        ax: { count: { pattern: "关闭 ", exact: 1 } }
      - label: 源文档字节未变
        file: { path: nav-a.md, unchangedSince: nav-a 基线, mtimeUnchangedSince: nav-a 基线 }
      - label: 目标文档字节未变
        file: { path: nav-b.md, unchangedSince: nav-b 基线, mtimeUnchangedSince: nav-b 基线 }

  - name: ⌘[ 回到 nav-a（真实 Back）
    do: key
    key: "cmd+leftbracket"
    gapMs: 400
    expect:
      - label: 当前标签回到源文档
        editor: { has: "甲正文" }
      - label: 反向：不是停在 nav-b
        editor: { not: "乙正文" }
      - label: 标签数仍是 1
        ax: { count: { pattern: "关闭 ", exact: 1 } }
      - label: 回退不写盘
        file: { path: nav-a.md, unchangedSince: nav-a 基线, mtimeUnchangedSince: nav-a 基线 }

  - name: ⌘] 前进回 nav-b
    do: key
    key: "cmd+rightbracket"
    gapMs: 400
    expect:
      - label: 前进回到目标文档
        editor: { has: "乙正文。" }
      - label: 标签数仍是 1（Back/Forward 不切换标签）
        ax: { count: { pattern: "关闭 ", exact: 1 } }
      - label: 前进不写盘
        file: { path: nav-b.md, unchangedSince: nav-b 基线, mtimeUnchangedSince: nav-b 基线 }

  - name: 先 Back 回 nav-a，再用 ⌘-点击打开新标签
    do: key
    key: "cmd+leftbracket"
    gapMs: 400
    expect:
      - label: 回到 nav-a 且链接重新渲染
        editor: { has: "甲正文" }
        # 光标可能停在链接源码附近；下一步的 Meta 点击按视图几何取点，不依赖源码态。

  - name: ⌘-点击首行链接：新开标签并激活
    do: click
    target: { role: "AXTextArea", any: "/去乙/", dx: 0.0658, dy: 0.0096, modifiers: ["meta"] }
    settleMs: 800
    expect:
      - label: 新标签上屏 nav-b
        editor: { has: "乙正文。" }
      - label: 标签总数变成 2（原标签保留）
        ax: { count: { pattern: "关闭 ", exact: 2 } }
      - label: 新标签是前台
        ax: { has: "/AXRadioButton \\(nav-b\\.md\\) Value: true/" }
      - label: 原标签仍在场但不是前台（在场由上一行的标签数 2 给出）
        ax: { not: "/AXRadioButton \\(nav-a\\.md\\) Value: true/" }
      - label: 点击不写盘
        file: { path: nav-a.md, unchangedSince: nav-a 基线, mtimeUnchangedSince: nav-a 基线 }

  - name: ⌘⇧[ 仍是标签循环：回到 nav-a
    do: key
    key: "cmd+shift+leftbracket"
    gapMs: 300
    expect:
      - label: 前台切到 nav-a（tab.prev 没有被 nav.back 抢占）
        ax: { has: "/AXRadioButton \\(nav-a\\.md\\) Value: true/" }
      - label: nav-a 的正文上屏
        editor: { has: "甲正文" }
      - label: 标签数仍是 2（循环不关标签）
        ax: { count: { pattern: "关闭 ", exact: 2 } }

  - name: ⌘⇧] 仍是标签循环：回到 nav-b
    do: key
    key: "cmd+shift+rightbracket"
    gapMs: 300
    expect:
      - label: 前台切到 nav-b
        ax: { has: "/AXRadioButton \\(nav-b\\.md\\) Value: true/" }
      - label: nav-b 的正文上屏
        editor: { has: "乙正文。" }

  - name: ⌘W 关掉 nav-b 标签，只剩 nav-a
    do: key
    key: "cmd+w"
    gapMs: 300
    expect:
      - label: 标签数回到 1
        ax: { count: { pattern: "关闭 ", exact: 1 } }
      - label: 前台回到 nav-a
        ax: { has: "/AXRadioButton \\(nav-a\\.md\\) Value: true/" }
      - label: nav-a 的正文上屏
        editor: { has: "甲正文" }

  - name: 在 nav-a 末尾键入一个字符制造 dirty（点击底部空白把光标送到文末）
    do: clickEditor
    dx: 600
    dy: 600
    real: true
    retries: 2
  - name: 键入 x
    do: keys
    keys: ["x"]
    gapMs: 200
    expect:
      - label: 字符落进 nav-a 文末
        editor: { has: "/甲正文。\nx/" }
      - label: 未保存标记上屏
        ax: { has: "（未保存）" }
      - label: 尚未写盘
        file: { path: nav-a.md, unchangedSince: nav-a 基线, mtimeUnchangedSince: nav-a 基线 }

  - name: dirty 时普通点击链接：退回新标签，原标签与修改保留
    do: clickEditor
    dx: 50
    dy: 6
    real: true
    retries: 2
    expect:
      - label: 新标签上屏 nav-b
        editor: { has: "乙正文。" }
      - label: 标签总数变成 2（MUST NOT 就地替换 dirty 标签）
        ax: { count: { pattern: "关闭 ", exact: 2 } }
      - label: 原标签的未保存标记仍在（nav-a 没有被替换）
        ax: { has: "（未保存）" }
      - label: 原文档仍未写盘
        file: { path: nav-a.md, unchangedSince: nav-a 基线, mtimeUnchangedSince: nav-a 基线 }

  - name: ⌘⇧[ 回到 dirty 的 nav-a，内容与修改都在
    do: key
    key: "cmd+shift+leftbracket"
    gapMs: 300
    expect:
      - label: 回到 nav-a 且键入的字符仍在
        editor: { has: "/甲正文。\nx/" }
      - label: 仍未写盘（直到用户显式保存 / 放弃）
        file: { path: nav-a.md, unchangedSince: nav-a 基线, mtimeUnchangedSince: nav-a 基线 }

  - name: 一次 undo 复原键入，收尾回到干净态
    do: key
    key: "cmd+z"
    gapMs: 300
    expect:
      - label: 字符已撤销
        editor: { not: "/甲正文。\\nx/" }
      - label: 内容回到原始正文
        editor: { has: "甲正文。" }
---

# 899 — 正文链接手势统一与每标签文档访问历史

本场景验四件事：

1. **手势统一**：正文内标准 Markdown 链接的普通点击落到**当前标签**（标签数不变）；⌘-点击落到
   **新标签**并激活。wikilink 的同一套手势由 865 的普通点击步骤与 Chromium 场景覆盖。
2. **每标签历史**：`⌘[` 回到当前标签的上一个文档，`⌘]` 前进；Back / Forward 全程不切换标签、
   不改变标签数。新标签（⌘-点击）的历史为空（由 Chromium 场景的「关闭丢弃历史」与「会话恢复
   空历史」用例覆盖，本场景不重复）。
3. **`⌘⇧[` / `⌘⇧]` 不被抢占**：同一轮里先验 `⌘[` 的 Back，再验 `⌘⇧[` 仍触发 `tab.prev`
   （切到另一个标签）。两条命令的区分由真实事件形态决定，chromium 层的 token 单测只覆盖归一。
4. **dirty 退回**：当前标签有未保存修改时，普通点击 MUST 新开标签（原标签与修改原样保留），
   MUST NOT 就地替换、MUST NOT 弹拦截提示。回到原标签时键入的字符仍在，且全程未写盘。

## 断言口径

- **落点读数 = 编辑器正文**（`AXTextArea.value`）。「换文档」必须看到目标正文上屏、源正文不再
  在编辑器里（正反配对，防「两个都 true」式的假绿）。
- **标签数 = 标签栏关闭钮的 AX 计数**（`关闭 `，与场景 45 同一口径）；**激活标签 =
  `AXRadioButton (文件名) Value: true`**。
- **落盘 = 哈希 + mtime 双判据**（`unchangedSince` + `mtimeUnchangedSince`）：本场景只做导航与
  键入，MUST NOT 写盘；dirty 步骤之后也不保存。
- 首行落点 `dx=50 / dy=6` 与 865 的标定同源（760×624 点窗口）；`dx=600 / dy=6` 点的是同一行
  的链接右侧，`dy=600` 点的是正文底部空白（光标送文末）。窗口尺寸 / 字号 / 栏宽变化会让点漂移，
  改 fixture 后按截图重取。

## 已知边界

- **Meta 点击的 AX 目标名**取 `any: "/去乙/"`：编辑器 `AXTextArea` 的可访问名来自正文首行渲染
  文本（865 的 `plain` 同源），不另设 aria-label。若未来首行渲染文本变化，改这条正则即可。
- **不验物理键盘手感**：`⌘[` / `⌘⇧[` 的物理按键在 TSM 层的字符形态仍归 Alex dogfood；本场景
  验的是 KimiCU 注入 → DOM keydown → token 归一 → 命令的整条链路。
- **不验外部只读 entry 的 Back**：该边界写入 `multi-tabs` 的「每标签的文档访问历史」，需要
  外部只读标签与历史栈的组合，本场景不铺第二套外部 vault。
- **不做像素 / 手感判定**：截图只作证据，不做逐像素比较。
