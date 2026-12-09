---
id: "866-wikilink-suggestion-nov24"
item: 866
tier: full
title: 行内 [[ 候选：过滤 / 键鼠接受 / Escape / 空态 / 特殊扩展名与零隐式写入
fixtures: [wikilink-suggestion-source.md, notes/Alpha.md, notes/alphabet.md, notes/readme.markdown, foo.md, foo.md.md]
open: wikilink-suggestion-source.md
marker: '\[\[al'
steps:
  - name: 建立正文焦点，确保 opener 查询位于编辑器内
    do: focusWindow
    click: true

  - name: 记录源文档磁盘基线
    do: record
    file: wikilink-suggestion-source.md
    as: 源文档基线

  - name: 光标到 opener 查询末尾，候选按完整路径出现
    do: key
    key: "ctrl+e"
    expect:
      - label: 两个 .md 候选在场且含目录
        ax: { has: '/notes/Alpha\.md|notes/alphabet\.md/' }
      - label: .markdown 不进入候选
        ax: { not: "readme.markdown" }
      - label: 浮层不裁切（同时留截图证据）
        shot: 00-keyboard-candidates
      - label: 打开与过滤不写源文件
        file: { path: wikilink-suggestion-source.md, unchangedSince: 源文档基线, mtimeUnchangedSince: 源文档基线 }

  - name: ↓ 后 Enter 接受第二项，保留完整相对路径与实际扩展名
    do: key
    key: "down"
  - name: 接受当前候选
    do: key
    key: "enter"
  - name: 左移进入新增链接的源码，核对完整插入文本
    do: key
    key: "left"
    expect:
      - label: 文档插入所选完整路径
        editor: { has: "[[notes/alphabet.md]]" }
      - label: 候选已关闭且没有打开目标笔记
        ax: { not: "/# Alphabet|# Alpha/" }
      - label: 接受只改内存文档，未隐式落盘
        file: { path: wikilink-suggestion-source.md, unchangedSince: 源文档基线, mtimeUnchangedSince: 源文档基线 }

  - name: 重置为键盘查询，准备鼠标接受
    do: key
    key: "cmd+a"
    channel: cgevent
  - name: 输入 [[al
    do: type
    text: "[[al"
    expect:
      - label: 候选重新打开
        ax: { has: "Alpha.md" }

  - name: 等候选行完成本拍渲染
    do: settle

  # 落点取**候选行自己的 bbox 中心**（MUST NOT 写窗口坐标）：候选浮层的位置随光标所在的
  # 行 / 窗口高度浮动，而 2026-12-09 的驱动切换又改过编辑器 bbox 的口径——窗口局部坐标
  # `{x, y}` 那种写法两驱动都只能各标一次（旧的 `y: 190` 在 DSH 上仍落在 Alpha 行，但它是
  # 按旧现场量的，浮层一挪就静默落到 alphabet 行上）。改用节点形态后落点跟着行 bbox 走，
  # 且「点的是哪一行」由 name 锚定，不再依赖浮层的绝对位置。
  - name: 主键按下并抬起 Alpha 行，编辑器接受而不打开目标
    do: drag
    target: { role: AXStaticText, name: "^notes/Alpha\\.md$" }
    dx: 0
    dy: 0
  - name: 左移进入鼠标所接受链接的源码
    do: key
    key: "left"
    expect:
      - label: 鼠标接受完整路径
        editor: { has: "[[notes/Alpha.md]]" }
      - label: 焦点仍在编辑器
        ax: { focused: "AXTextArea" }
      - label: 源文件磁盘仍未改
        file: { path: wikilink-suggestion-source.md, unchangedSince: 源文档基线, mtimeUnchangedSince: 源文档基线 }

  - name: 再次打开候选并记录 Escape 前的内存文档
    do: key
    key: "cmd+a"
    channel: cgevent
  - name: 输入 [[al
    do: type
    text: "[[al"
  - name: 记录 Escape 前文档
    do: recordEditor
    as: Escape 前文档
  - name: Escape 只关闭候选
    do: key
    key: "escape"
    expect:
      - label: Escape 不消费文档或移动目标
        editor: { unchangedSince: Escape 前文档 }
      - label: 候选文案消失
        ax: { not: "notes/Alpha.md" }

  - name: 无匹配只有空态，不创建笔记
    do: key
    key: "cmd+a"
    channel: cgevent
  - name: 输入不存在名称
    do: type
    text: "[[no-such-note-xyz"
  - name: 等零命中浮层完成本拍渲染
    do: settle
    expect:
      - label: 既有零命中文案在场
        ax: { has: "/没有匹配的条目|No matching items/" }
      - label: 候选层不创建 missing.md
        file: { path: no-such-note-xyz.md, exists: false }
      - label: 空态也不写源文件
        file: { path: wikilink-suggestion-source.md, unchangedSince: 源文档基线, mtimeUnchangedSince: 源文档基线 }

  - name: foo.md.md 不被旧去扩展名算法重定向
    do: key
    key: "cmd+a"
    channel: cgevent
  - name: 输入重复扩展名查询
    do: type
    text: "[[foo.md."
  - name: 等重复扩展名候选行完成本拍渲染
    do: settle
  # 同上：落点锚候选行 bbox，name 锚定「接受的是哪一行」（`foo.md` / `foo.md.md` 两个
  # 目标行的可访问名分别是这两串，行文本在 AX 里来自 help，见 2026-12-09/866-*/ax/01-*.txt:250）。
  - name: 主键按下并抬起 foo.md.md 行，接受重复扩展名目标
    do: drag
    target: { role: AXStaticText, name: "^foo\\.md\\.md$" }
    dx: 0
    dy: 0
  - name: 左移进入重复扩展名链接的源码
    do: key
    key: "left"
    expect:
      - label: 插入完整实际文件名 foo.md.md
        editor: { has: "[[foo.md.md]]" }
      - label: 未误插会解析到 foo.md 的短目标
        editor: { not: "[[foo.md]]" }
      - label: 目标文件未被创建或改写，源文件仍未隐式保存
        file: { path: wikilink-suggestion-source.md, unchangedSince: 源文档基线, mtimeUnchangedSince: 源文档基线 }
---

# 866 — 行内 wikilink 候选的真机流程

本场景只覆盖真实 WKWebView 的打开 / 过滤 / 方向键 / Enter / Escape / 鼠标接受、空态、完整路径插入与磁盘字节。

**鼠标接受的落点口径（2026-12-09 驱动批次）**：两处「主键按下并抬起某一行」用 `drag` 的**节点形态**
（`target: {role: AXStaticText, name: …}` = 该候选行 bbox 的中心，动作内部按 mode=ax 的窗口局部点
换算），不再写死窗口坐标 `{x: 500, y: 190}`。理由：候选浮层的位置随光标所在行浮动，写死的点
一旦浮层挪位就会静默落到相邻行（alphabet / foo.md）上，而「落到了哪一行」本该由行身份决定；
节点形态还把「点的是 Alpha 而不是 alphabet」变成 name 锚定的断言，而不是靠坐标碰巧对上。

**输入通道的前提（「重置为键盘查询」那几步）**：第 5 步起的重置是 `⌘A`（`channel: cgevent`）+
`do: type "[[al"`。这条链要求注入通道**不破坏已有选区**：驱动若在注入前对目标点一下（哪怕只是
为了聚焦），⌘A 的选区会被点没，编辑器内容变成 `notes/alphabet.md\n[[al`（追加而非替换），后续三条
鼠标接受断言就连带判红。该缺口在 `fix-acceptance-sweep-c-dec10`（`b66501ad`）修掉：「目标已
focused 就不点，未聚焦才点元素与视口的可见交集」——本场景因此按**已修复的注入语义**写，不再把
它当已知失败；2026-12-09 sweep 上那条 FAIL 的归因见
`.local/missions/native-full-sweep-dec09/classify-r-sweep-b.md`。

**鼠标接受的落点排除编辑器内部同串文本**：`drag` 的节点形态走 `uiNodes` 过滤（与 `node` 断言
同一份），编辑器 `AXTextArea` 的后代 `AXStaticText` 不参与解析——否则正文里恰好有一行与目标同名
的文本时，落点会被拖到正文上（2026-12-09 的 866 现场：`^notes/alphabet\.md$` 的第 0 个命中是编辑器
内的 index 223 `@387,156`，不是候选行 238）。自测钉住这条行为：
`scripts/acceptance/lib/execute.test.mjs` 的「drag 的节点形态排除编辑器内部同名文本」用例。

**覆盖分工**：候选列表 DOM 的精确 active 项、caret 位于 `]]` 外、Link/Image/代码/frontmatter 排除、
IME pending MutationRecord 时序、万文件性能与三主题几何分别由 `tests/unit/link-suggest.test.ts`、
`tests/visual/scenes/wikilink-suggestion.spec.ts` 和 Rust
`wikilink_suggestion_full_path_round_trip_matrix` 覆盖。

截图 `00-keyboard-candidates` 用于 Alex 抽审浮层是否被裁切；不声称 AX 能读出浮层几何。场景会修改合成 vault 中文档的内存态但不保存，磁盘 `wikilink-suggestion-source.md` 必须始终保持基线；`no-such-note-xyz.md` 不得出现。目标文件只读，创建仍归既有显式 ⌘⏎ 动作，不由候选触发。
