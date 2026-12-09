---
id: "867-wikilink-suggestion-native-refresh-nov25"
item: 867
tier: full
title: 行内 [[ 候选：原生逐字输入立即打开、query 逐拍同步、逐字删除关闭
fixtures: [aaa-native-home.md, d/Alpha.md, d/Beta.md, d/sigma.md, d/source.md,
           d/list-00.md, d/list-01.md, d/list-02.md, d/list-03.md, d/list-04.md, d/list-05.md,
           d/list-06.md, d/list-07.md, d/list-08.md, d/list-09.md, d/list-10.md, d/list-11.md]
open: aaa-native-home.md
marker: "native candidate fixture"
steps:
  - name: 建立正文焦点，避免每拍输入前重点击而关闭再重开候选
    do: focusWindow
    click: true

  - name: 记录源文档磁盘基线
    do: record
    file: aaa-native-home.md
    as: 源文档基线

  - name: 全选 fixture 正文，准备逐字原生输入
    do: key
    key: "cmd+a"
    channel: cgevent

  - name: 第一个 [ 不构成 opener
    do: keys
    keys: ["["]
    expect:
      - label: 候选 listbox 未打开
        node: { role: AXList, name: 筛选, present: false }

  - name: 第二个 [ 形成完整 opener，立即显示当前空 query 候选
    do: keys
    keys: ["["]
    expect:
      - label: 候选 listbox 已打开
        node: { role: AXList, name: 筛选, present: true }
      - label: 空 query 含 Alpha
        node: { role: AXStaticText, name: "^d/Alpha\\.md$", present: true }
      - label: 空 query 含 Beta
        node: { role: AXStaticText, name: "^d/Beta\\.md$", present: true }
      - label: 空 query 含当前笔记
        node: { role: AXStaticText, name: "^aaa-native-home\\.md$", present: true }
      - label: 打开候选不改写磁盘
        file: { path: aaa-native-home.md, unchangedSince: 源文档基线, mtimeUnchangedSince: 源文档基线 }
      - shot: 00-empty-query

  - name: 输入 s，候选不得停留在空 query 的上一代 items
    do: keys
    keys: ["s"]
    expect:
      - label: query=s 时 sigma 在前、source 在后
        ax: { scope: { role: AXList, name: 筛选 }, order: ["d/sigma.md", "d/source.md"] }
      - label: Alpha 不含 s 且不再候选
        node: { role: AXStaticText, name: "^d/Alpha\\.md$", present: false }
      - label: Beta 不含 s 且不再候选
        node: { role: AXStaticText, name: "^d/Beta\\.md$", present: false }
      - label: 当前 query 落在正文
        editor: { has: "[[s" }
      - label: 过滤不写磁盘
        file: { path: aaa-native-home.md, unchangedSince: 源文档基线, mtimeUnchangedSince: 源文档基线 }
      - shot: 01-query-s

  - name: 再输入 i，候选同步收窄到 sigma
    do: keys
    keys: ["i"]
    expect:
      - label: query=si 时 sigma 保持在首位
        ax: { scope: { role: AXList, name: 筛选 }, order: ["d/sigma.md"] }
      - label: source 不含 si 且不再候选
        node: { role: AXStaticText, name: "^d/source\\.md$", present: false }
      - label: 当前 query 落在正文
        editor: { has: "[[si" }

  - name: 删除 i，恢复 query=s 的候选代际
    do: key
    key: "backspace"
    expect:
      - label: 删除后 sigma 与 source 按既有分层恢复
        ax: { scope: { role: AXList, name: 筛选 }, order: ["d/sigma.md", "d/source.md"] }
      - label: Alpha 仍不得复活
        node: { role: AXStaticText, name: "^d/Alpha\\.md$", present: false }

  - name: 删除 s，恢复空 query 候选
    do: key
    key: "backspace"
    expect:
      - label: 空 query 代际恢复：被 query=s 过滤掉的非 s 行与 d/ 邻居一起回到候选
        ax: { scope: { role: AXList, name: 筛选 }, order: ["d/list-11.md", "d/sigma.md", "d/source.md"] }
      # 「窗口滚离首屏」的判据（2026-12-09 驱动批次）：旧驱动在 AX 里**裁掉**离屏行（`truncated: true
      # [offscreen_filter]`），于是「首屏行不在树里」等价于「它滚出窗口」。当前驱动不做离屏裁切
      # （`truncated: true [closed_menu]`）——整份候选集（含首屏 aaa-native-home.md）一直留在树里，
      # 所以 `node present: false` 恒红，红的不是产品。改判**几何**：离屏行的 bbox 是**未裁切**的
      # 内容坐标，滚到窗口上沿之上时窗口局部 y 为负（口径见 README「节点在窗口外…bbox 的窗口局部
      # y 为负」条；867 的空 query dump 里排在列表可视区之外的行照样带非负 y，即未裁切）。
      # 判据写成「首屏行的 y **不是非负**」：旧驱动（行不在树里）与当前驱动（y<0）都成立；产品没
      # 滚动时 y 仍是正的 ⇒ 命中 ⇒ 判红。**依赖候选浮层靠近窗口上沿**（本场景 caret 在文档篇首、
      # 浮层顶在窗口 y≈188pt）：浮层整体下移后「滚离首屏」不再必然让 y 变负，那时按新现场重标。
      - label: 高亮按名字保留在 sigma，揭示把候选窗口滚离首屏（首屏行 y 变负；旧驱动则整行不在树里）
        ax: { not: '/AXStaticText \(aaa-native-home\.md\) @\d+,[0-9]/' }

  - name: 建立长列表现场：全选后键入完整 opener
    do: key
    key: "cmd+a"
    channel: cgevent
  - name: 键入两个 [ 打开全量候选（整仓 vault 索引，远超一屏）
    do: keys
    keys: ["[", "["]
    expect:
      - label: 候选首屏从索引头部开始
        node: { role: AXStaticText, name: "^aaa-native-home\\.md$", present: true }
      - label: 候选首屏仍含既有项
        ax: { has: "d/Alpha.md" }
      - shot: 02-长列表首屏

  # 拍数标定（2026-12-10，评审 r1 P1-1 订正）：候选浮层顶边在窗口局部 y=184pt、高 265pt、行距
  # 26pt（可见约 10 行），揭示是**按需**的——12 拍 ↓ 只让它滚 78pt，首屏行 y=+106（真机读数
  # 2026-12-09-full-sweep-a9dc3c1b/867-*/ax/05-*.txt:249，mode=ax），仍在窗口上沿之下，所以
  # 「y 变负」在 12 拍时**不成立**。同一份现场里 k=19（删除 s 后高亮保留在 d/sigma.md 那一代）
  # 的读数是 y=-102（ax/03-*.txt:249）——即活动行到第 19 项时揭示已经把首屏行推过窗口上沿。
  # 空 query 候选是整仓索引（ax/01-*.txt 里 100 行），24 拍不会到底；取 24（≥ 18 的阈值 + 盲发
  # 丢键余量）。两条真实读数（12 拍滚 78pt、k=19 滚 286pt）拟合同一条「揭示到可见带下沿」规则
  # scroll ≈ (k+1)×26 − 265：k=24 代入 ≈ 385pt ⇒ 首屏行 y ≈ 184−385 = -201；即使丢 5 拍（k=19）
  # 仍是 -102。即 k ≥ 19 就足以把 y 推成负值，24 拍是为盲发丢键留的余量。
  # **仍未在真机上取过 24 拍的原卷**（本机不跑真机）：24 拍那一步的 dump 由 lead 的 867 复跑落证，
  # 上面的 12 拍 / k=19 两份都是真实读数，判据形态本身在 03（负）与 07（非负）上双向复算过。
  - name: 连续 ↓ 二十四拍走到长列表深处（≥18 拍才能把首屏行推过窗口上沿）
    do: keys
    keys: ["down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down", "down"]
    gapMs: 80
    expect:
      - label: 导航不写正文
        editor: { has: "[[" }
      # 判几何（首屏行 y 变负 / 旧驱动整行不在树里）。区分度：揭示若没滚动或只滚了一点，首屏行
      # 仍带非负 y（12 拍实测 +106）⇒ 命中 ⇒ 判红；这条同时证明列表超过一屏。
      - label: 二十四拍下移后首屏行离开窗口＝列表超过一屏且揭示滚动了窗口（首屏行 y 变负）
        ax: { not: '/AXStaticText \(aaa-native-home\.md\) @\d+,[0-9]/' }
      - shot: 03-长列表深处-活动行应在屏内
  - name: 二十四拍 ↑ 回到首项
    do: keys
    keys: ["up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up", "up"]
    gapMs: 80
    expect:
      - label: 往返导航不写磁盘
        file: { path: aaa-native-home.md, unchangedSince: 源文档基线, mtimeUnchangedSince: 源文档基线 }
      # 反向的同一判据：回到首项后首屏行必须重新落在窗口上沿之下（y ≥ 0）；窗口没滚回来时
      # 它仍是负 y ⇒ 判红。旧驱动形态（行在树里）同样命中。
      - label: 回到首项后首屏行回到窗口（首屏行 y 恢复非负）
        ax: { has: '/AXStaticText \(aaa-native-home\.md\) @\d+,[0-9]/' }
      - shot: 04-长列表回到首项
  - name: Escape 关闭长列表候选
    do: key
    key: escape
    expect:
      - label: 候选关闭
        node: { role: AXList, name: 筛选, present: false }
      - label: 正文只剩完整 opener
        editor: { has: "[[" }

  - name: 再删除一个 [，opener 不完整必须关闭并清掉旧候选
    do: key
    key: "backspace"
    expect:
      - label: 候选 listbox 已关闭
        node: { role: AXList, name: 筛选, present: false }
      - label: 旧 Alpha 候选不残留
        node: { role: AXStaticText, name: "^d/Alpha\\.md$", present: false }
      - label: 旧 sigma 候选不残留
        node: { role: AXStaticText, name: "^d/sigma\\.md$", present: false }
      - label: 正文只剩单 [
        editor: { has: "[" }
      - label: 整个原生序列零隐式落盘
        file: { path: aaa-native-home.md, unchangedSince: 源文档基线, mtimeUnchangedSince: 源文档基线 }
---

# 867 — wikilink 候选的原生事务同步

本场景专门复现 Alex 2026-11-25 的 0.16.0 实测序列。每拍只输入一个可打印字符或一次 Backspace，不在拍间重新点击编辑器；因此旧实现中「首次打开后插件被禁用、后续继续显示上一代候选」不能被关闭再重开的路径掩盖。

`d/` 在文件树中保持折叠，候选行则显示完整路径。`d/Alpha.md` 等负向判据因此只可能来自候选，不会命中文件树 basename 或 fixture 正文。`aaa-native-home.md` 与 `d/` 均不含 `s`，query=s 的正向前缀候选只有 `d/sigma.md` 与 `d/source.md`；两者的 stem 都以 `s` 开头，同属 stem 前缀层并按索引顺序排列，本场景不覆盖完整路径子串层。

空 query 的候选集是**整个验收 vault 的索引**（`scripts/acceptance/fixtures/` 下的全部 `.md`，近百项），按显示名排序：根目录笔记先排，`d/` 块从 `d/Alpha.md` 起。

**离屏行是否进树随驱动而变（2026-12-09 驱动批次）**：旧驱动把 clip 外的行从 AX 树里裁掉
（`truncated: true [offscreen_filter]`，本窗口实测恰好 10 行）；当前驱动不裁（`truncated: true
[closed_menu]`），整份候选集都在树里、离屏行带**未裁切**的 bbox（空 query dump 里排在列表可视区
之外的行照样带非负 y）。因此：

- 按名字判在场的断言只写**首屏可见**的行（两个驱动都成立）：`aaa-native-home.md`（`aaa-` 前缀保证
  它是索引首项）、`d/Alpha.md`、`d/Beta.md`（`d/` 块的前两项）。
- `d/sigma.md` / `d/source.md` 在空 query 里排在第 17/18 位，永远落在首屏窗口外；它们的在场改由
  两条 AX 可观测的判据承担：query=s 时列表只剩两项（整表在窗口内）的顺序断言，以及删除 s 之后
  「被过滤掉的非 s 行 `d/list-11.md` 回到窗口」的顺序断言。
- 「窗口滚离首屏」判**几何**而不是在场性：候选行的 bbox 是未裁切的内容坐标，滚到窗口上沿之上后
  窗口局部 y 为负；旧驱动则是整行不在树里。两种形态统一写成「首屏行的 y **不是非负**」
  （`not: /AXStaticText \(aaa-native-home\.md\) @\d+,[0-9]/`），反向（上移回到首项）写同一判据的
  正向。产品没滚动时 y 仍是正的 ⇒ 判红。
- **拍数必须够深（2026-12-10 评审 r1 P1-1）**：揭示是按需滚动——浮层顶边在窗口 y=184pt、行距
  26pt、可见约 10 行，12 拍 ↓ 只滚 78pt，首屏行 y=+106（真机 2026-12-09-full-sweep 的
  `867-*/ax/05-*.txt:249`），仍在窗口上沿之下，**12 拍判不出「离开首屏」**。同一现场里活动行
  到第 19 项（删除 s 后高亮留在 `d/sigma.md`）时首屏行 y=-102（`ax/03-*.txt:249`）。因此下移拍数
  取 24（≥18 的阈值 + 盲发丢键余量；候选 100+ 项，不会到底）：滚动量对活动行序号单调不减，
  k=24 ≥ 19 ⇒ y ≤ -102。**仍依赖候选浮层靠近窗口上沿**：浮层整体下移后这条代理不再成立，要按
  新现场重标（判红形态是首屏行 y 仍非负 ⇒ 负向断言命中）。

长列表揭示的几何判据（活动行 ⊆ `listRect ∩ viewport`、`scrollTop` 不被重建归零、编辑器与页面不滚）在
`tests/visual/scenes/wikilink-suggestion.spec.ts` 的「长列表逐项导航」。真机 AX **读不到 `scrollTop`**，
本层只用可观测代理证明「窗口真的滚了」：二十四拍下移后首屏首行的 bbox 被滚到窗口上沿之上（y 变负），
二十四拍上移后 y 恢复非负。这是**必要不充分**的代理（只判「离开了上沿」，不判活动行是否完整落在
listRect ∩ viewport 内，也不判滚动的精确量），完整几何仍由视觉套件钉住；截图只留现场。

本 worker 只执行静态校验。真实 WKWebView 由主会话运行：

```bash
node scripts/acceptance/run.mjs 867-wikilink-suggestion-native-refresh-nov25
```

场景修改合成 vault 的内存文档但不保存；`aaa-native-home.md` 的磁盘字节与 mtime 必须始终等于基线。候选接受、创建文件、IME、完整路径与扩展名语义归既有 866 及浏览器回归，本场景不扩展这些行为。
