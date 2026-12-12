---
# change fix-emphasis-nested-inline-dec12：强调系祖先内的行内构造（链接 / 行内代码 / 内层强调）在渲染态照常
# 装饰，强调里的链接可 ⌘-点击与 ⌘⏎ 打开。编号按「相关既有场景 + 小写字母后缀」约定取 12e（item 取既有的 12）。
# 不变量的输入分布（强调链 × 内层构造 × 块上下文）由 chromium 属性测试守
#（tests/visual/scenes/emphasis-nested-inline-dec12.spec.ts）；本场景只验真实 WKWebView 下的上屏形态与两条激活路径。
id: "12e-emphasis-link-dec12"
item: 12
tier: full
title: 强调里的链接渲染为链接（源码不显露）并可 ⌘-点击 / ⌘⏎ 打开
fixtures: [links-emphasis.md]
open: links-emphasis.md
marker: "emph12e"
steps:
  - name: 拿前台并把光标放到首行行尾的普通正文里（选区复位到 0 时恰好与首行加粗范围端点相接，整段会显露源码）
    do: clickEditor
    dx: 600
    dy: 6
    real: true
    retries: 4
    expect:
      - label: 加粗里的外链渲染为显示文本 + ↗︎（不再是 `[` / `](url)` 原文）
        editor: { has: "/粗体外链↗/" }
      - label: 反向：首行链接目标源码不显露
        editor: { not: "example.invalid/bold12e" }
      - label: 反向：链接的方括号与加粗定界符都不显露
        editor: { not: "**[粗体外链]" }
      - label: 两层强调（斜体 + 删除线）里的外链同样渲染
        editor: { has: "/斜删外链↗/" }
      - label: 反向：两层强调里的链接目标源码不显露
        editor: { not: "example.invalid/em-strike12e" }
      - label: 内层强调照常渲染——`***粗斜***` 的内层 `**` 不显露（修复前外层只藏 `*`、上屏为 `**粗斜12e**`）
        editor: { not: "**粗斜12e" }
      - label: 正向锚点：被三层定界符包住的文字本身在场（上一条不是因为读不到而绿）
        editor: { has: "粗斜12e" }
      - shot: 渲染态

  - name: 记下源文件基线（装饰与激活 MUST NOT 改写磁盘内容）
    do: record
    as: 文件基线
    file: links-emphasis.md
  - name: 记下日志基线（下一步要证「落了一条新的外链打开事件」）
    do: record
    as: 日志基线
    file: "env:logs/*.jsonl"

  - name: ⌘-点击加粗里的链接显示文字
    # 落点与 899 的首行链接标定同源（760×624 点窗口、首行第一个渲染字附近）；本 fixture 首行渲染文字
    # 「粗体外链」比 899 的「去乙」宽，落点仍在链接内。窗口尺寸 / 字号变化后按截图重取。
    do: click
    target: { role: "AXTextArea", any: "/粗体外链/", dx: 0.0658, dy: 0.0096, modifiers: ["meta"] }
    settleMs: 800
    expect:
      - label: 打开链路没有报错
        ax: { not: "/打不开这类链接|打开链接失败/" }
      - shot: 点击打开后

  - name: 诊断日志确认 ⌘-点击走到了外链打开
    do: sleep
    ms: 1200
    expect:
      - label: 诊断日志被追加（与日志基线比 sha256）
        file: { path: "env:logs/*.jsonl", changedSince: 日志基线 }
      - label: 追加的是外链打开事件（category=external、outcome=opened）
        file: { path: "env:logs/*.jsonl", has: '/^.*"category":"external".*"outcome":"opened".*$/' }

  - name: 重新拿回前台（上一步唤起了系统浏览器），光标回到首行行尾
    do: clickEditor
    dx: 600
    dy: 6
    real: true
    retries: 4
    expect:
      - label: 编辑器仍可读，首行仍是渲染态
        editor: { has: "/粗体外链↗/" }
  - name: 把光标移进链接显示文本（⌃A 到行首，再 ⌃F 三下：越过 `**` 与 `[`，落在显示文本里）
    do: keys
    keys: ["ctrl+a", "ctrl+f", "ctrl+f", "ctrl+f"]
    expect:
      - label: 光标已触及加粗范围（整段显露源码 = 光标真的到了，丢键会红在这里）
        editor: { has: "**[粗体外链](https://example.invalid/bold12e)**" }
  - name: 记下日志基线（第二条：证明 ⌘⏎ 这一次也落了新事件）
    do: record
    as: 日志基线2
    file: "env:logs/*.jsonl"
  - name: ⌘⏎ 打开加粗里的链接
    do: key
    key: "cmd+return"
    expect:
      - label: 打开链路没有报错
        ax: { not: "/打不开这类链接|打开链接失败/" }
      - shot: 键盘打开后

  - name: 收尾断言
    do: sleep
    ms: 1200
    expect:
      - label: 诊断日志再次被追加
        file: { path: "env:logs/*.jsonl", changedSince: 日志基线2 }
      - label: 追加的仍是外链打开事件
        file: { path: "env:logs/*.jsonl", has: '/^.*"category":"external".*"outcome":"opened".*$/' }
      - label: 源文件全程逐字节未变（sha256 + mtime 双比；装饰与激活都不改写源文件，ADR 0003 §3）
        file: { path: links-emphasis.md, unchangedSince: 文件基线, mtimeUnchangedSince: 文件基线 }
---
# 强调里的链接（change `fix-emphasis-nested-inline-dec12`）

缺陷形态：链接嵌在加粗里（`**[显示文本](url)**`）时渲染态不显示为链接，`[`、`](url)` 原文全部可见。
根因是装饰层的强调分支推完样式与定界符隐藏后剪掉了子树，强调里的任何行内构造都拿不到装饰。

## 这个场景验什么

| 要判的东西 | 通道 | 说明 |
|---|---|---|
| 强调里的链接上屏为链接 | 编辑器 AX 文本（`粗体外链↗` 紧邻形态）+ 目标源码不在场 | 尾标是 DOM 里的 widget，AXTextArea.value 包含它（`12-links` 同款） |
| 两层强调、内层强调 | 同上（行内代码的样式不改变 AX 文本，真机层判不了，归 chromium） | 输入分布的全量矩阵归 chromium 属性测试；这里只抽两种组合做真机形态确认 |
| ⌘-点击打开 | 诊断日志 `link_open`（external / opened）+ 日志 sha256 变化 | 真机日志不含 URL 原文（隐私边界），「开的是哪个 URL」由 chromium 场景的 `__openedUrls` 断言承担 |
| ⌘⏎ 打开 | 同上，先 `record` 第二条日志基线 | 光标进入链接后加粗范围整段显露（既有显露口径），激活仍取语法树判定 |
| 不改文档 | 文件 sha256 + mtime 双比 | ADR 0003 §3 |

## 已知边界（如实登记）

- **落点标定**：⌘-点击的 `dx` / `dy` 沿用 899 的首行链接标定（同一窗口尺寸），2026-12-12 首次真机跑即命中，无需重取。
  `clickEditor dx=600` 依赖首行足够长、落点在链接之后的普通正文或行尾。
- **反向必红（2026-12-12 真机实测）**：修复前构建（master 1944e4f8）20 条断言 6 条判红，红的是渲染态断言（上屏为
  `[粗体外链](…)`——外层 `**` 已被隐藏，所以 `not: "**[粗体外链]"` 一条修复前也判绿，区分度由其余渲染断言承担）；
  ⌘-点击 / ⌘⏎ 修复前同样能打开外链（激活沿父链找 `Link`，与强调祖先无关），缺陷面是装饰而非激活。修复后 20/20 PASS。
- **会真的唤起系统浏览器两次**（保留域 `example.invalid`，不会加载任何页面）。
- **日志断言的残余风险**与 `12-links` / `54-bare-url-cmd-click` 同款：判据是「先 record 基线、再比 sha256 变化 + 类别」。
