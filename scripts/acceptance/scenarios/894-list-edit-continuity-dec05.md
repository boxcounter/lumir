---
# change stabilize-list-editing-semantics-dec05：有序列表首项正文起点 Enter 的结构连续性。
# 修前现场（.local/probes/list-semantics-dec05）：`aaaa\n1. bbbbbbb\n2. ccccccc` 的首项正文
# 起点按 Enter，上游拆出空首项；空列表项不能打断前导段落，整棵 OrderedList 降成 Paragraph。
# 本场景判 WKWebView 下的落盘源码：顶层与「引用 × 外层列表」两种容器各补一个必要空行
# （顶层空物理行；组合容器只含外层缩进 + 引用前缀），三个 item 保留、一次撤销完整还原。
# 引用容器数量 / 解析树归属归 unit（真 lezer）与 chromium 层；AX 不暴露列表层级与 marker widget。
# 另附分隔空白门控（change require-list-marker-separator-dec05）：段落后无空格 `1.` + 普通字符
# 必须保持原文 `1.s`；首个空格后才恢复列表反馈，`1. s` 逐字落盘。
# 用例 5（change preserve-list-split-separator-dec05）：`1. alpha` 正文起点连续三次 Enter，
# 三个旧空项都保留分隔空白（`1. \n2. \n3. \n4. alpha`）；⌃P 回旧空项留截图，一次 ⌘Z 只
# 撤回第三次拆分（`1. \n2. \n3. alpha`）。
#
# 2026-12-05 真机 run 的 FAIL 全部归因为**本场景 oracle / 驱动缺陷，不计产品 FAIL**
# （证据 .local/acceptance/2026-12-05-list-semantics-native/894-list-edit-continuity-dec05/）：
#   1. AXTextArea.value 把 marker 与正文序列化成 `1.\nbbbbbbb`（不是源码同串 `1. bbbbbbb`）；
#      起点 / z 断言误按源码同串判，产品实际落盘 file.exact 与一次 undo 均 PASS。
#   2. focusWindow.click 的落点在第 1 行 `- parent`；组合容器多按一次 ⌃N 到了第 4 行
#      （第二项）正文起点，file.exact 因此按第二项拆分形态失败，不是容器合法化缺陷。
# 修正：起点一律 `file.exact` 验源码 + `editor.has` 只验正文；z / 撤销用唯一子串
# `zbbbbbbb` / `bbbbbbb` 与负向 `z`；组合容器改两次 ⌃N（第 3 行 = 首项正文起点）。
# 2026-12-05 r2：用例 4 的空格步 `keys: [" "]` 三次注入未落地，属注入层 INVALID
# （不归产品缺陷）。改用 `clipboardText " "` + 真实 ⌘V（cgevent，不点击、不移动 caret），
# s 单独键入；最终 `file.exact: "aaaa\n1. s"` 是唯一落地判据（粘贴失败会停在 `1.s`）。
id: "894-list-edit-continuity-dec05"
item: 894
tier: full
title: 首项正文起点 Enter 的容器感知空行与结构连续（顶层 / 引用 × 外层列表；分隔空白门控；连续拆分）
fixtures: [list-edit-split.md, list-edit-split-quote.md, list-edit-candidate.md]
open: list-edit-split.md
marker: "bbbbbbb"
steps:
  # ---- 用例 1：顶层 `aaaa\n1. bbbbbbb\n2. ccccccc` ----
  - name: 起点：顶层 fixture 打开且是两 item 的合法有序列表
    do: clickEditor
    expect:
      - label: 起始源码逐字是两 item 有序列表（不猜 AX 的 marker 序列化）
        file: { path: list-edit-split.md, exact: "aaaa\n1. bbbbbbb\n2. ccccccc" }
      - label: 起始正文：首项正文在（AX 把 marker 与正文序列化成不同行）
        editor: { has: "bbbbbbb" }
      - label: 起始正文：第二项正文在
        editor: { has: "ccccccc" }
      - shot: 起点-顶层

  - name: 建立 key window 与编辑器焦点（真键盘通道前置）
    do: focusWindow
    retries: 4
    click: true

  - name: 记录落盘基线（Enter 有没有落地的正观测走磁盘）
    do: record
    as: 顶层拆分前
    file: list-edit-split.md

  - name: 光标到首项正文起点（⌃N 到第 2 行、⌃A 行首；真键盘事件通道）
    do: keys
    keys: ["ctrl+n", "ctrl+a"]
    channel: cgevent
    gapMs: 150
    expect:
      - label: 编辑器仍持焦点
        ax: { focused: "AXTextArea" }

  - name: 一次 → 原子跨过 marker 到正文起点
    do: keys
    keys: ["right"]
    gapMs: 150

  - name: 按 Enter（拆分首项 + 补必要空行 + 重编号，同一事务）
    do: key
    key: "return"

  - name: 留一拍让 Enter 单独成一个撤销步
    do: sleep
    ms: 700

  - name: 按 ⌘S 落盘（发两次换一次丢键的容错）
    do: keys
    keys: ["cmd+s", "cmd+s"]

  - name: 落盘后核对
    do: waitForFile
    waitForFile: { path: "list-edit-split.md", changedSince: "顶层拆分前" }
    timeoutMs: 15000
    expect:
      - label: 正观测：Enter 确实落地（文件被写过）——丢键时这条先红
        file: { path: list-edit-split.md, changedSince: 顶层拆分前 }
      - label: 精确落盘：必要空行 + `1. ` 空首项 + 正文下移 + 兄弟项顺延
        file: { path: list-edit-split.md, exact: "aaaa\n\n1. \n2. bbbbbbb\n3. ccccccc" }
      - shot: 顶层-拆分后

  - name: 光标落点探针：键入 z 看它落在新 `2.` 项正文起点
    do: keys
    keys: ["z"]
    gapMs: 150
    expect:
      - label: z 落在新 2. 项正文起点（唯一子串 zbbbbbbb；不要求 marker 与正文同串）
        editor: { has: "zbbbbbbb" }

  - name: 一次 ⌘Z 撤回 z（不回到 Enter 之前）
    do: keys
    keys: ["cmd+z"]
    gapMs: 150
    expect:
      - label: z 已撤回，新 2. 项正文还原
        editor: { has: "bbbbbbb" }
      - label: 对照：z 不在（负向 z）
        editor: { not: "z" }

  - name: 再一次 ⌘Z 撤回 Enter 并落盘
    do: keys
    keys: ["cmd+z", "cmd+s", "cmd+s"]
    gapMs: 150

  - name: 还原后核对
    do: waitForFile
    waitForFile: { path: "list-edit-split.md", exact: "aaaa\n1. bbbbbbb\n2. ccccccc" }
    timeoutMs: 15000
    expect:
      - label: 一次 undo 逐字恢复按键前（空行消失、空首项消失）
        file: { path: list-edit-split.md, exact: "aaaa\n1. bbbbbbb\n2. ccccccc" }
      - shot: 顶层-撤销后

  # ---- 用例 2：引用 × 外层列表组合容器 ----
  - name: 打开组合容器 fixture
    do: open
    file: list-edit-split-quote.md
    marker: "bbbbbbb"
    expect:
      - label: 起始源码逐字是外层列表 + 引用内两 item 有序列表
        file: { path: list-edit-split-quote.md, exact: "- parent\n   > aaaa\n   > 1. bbbbbbb\n   > 2. ccccccc" }
      - label: 起始正文：外层列表项正文在
        editor: { has: "parent" }
      - label: 起始正文：引用内首项正文在（AX 把 marker 与正文序列化成不同行）
        editor: { has: "bbbbbbb" }
      - label: 起始正文：引用内第二项正文在
        editor: { has: "ccccccc" }
      - shot: 起点-组合容器

  - name: 建立焦点
    do: focusWindow
    retries: 4
    click: true

  - name: 记录落盘基线
    do: record
    as: 组合拆分前
    file: list-edit-split-quote.md

  - name: 光标到引用内首项正文起点（⌃N 两次到第 3 行；focusWindow.click 落在第 1 行 parent）
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+a"]
    channel: cgevent
    gapMs: 150

  - name: 一次 → 原子跨过引用前缀与 marker
    do: keys
    keys: ["right"]
    gapMs: 150

  - name: 按 Enter
    do: key
    key: "return"

  - name: 留一拍让 Enter 单独成一个撤销步
    do: sleep
    ms: 700

  - name: 按 ⌘S 落盘
    do: keys
    keys: ["cmd+s", "cmd+s"]

  - name: 落盘后核对
    do: waitForFile
    waitForFile: { path: "list-edit-split-quote.md", changedSince: "组合拆分前" }
    timeoutMs: 15000
    expect:
      - label: 正观测：Enter 确实落地
        file: { path: list-edit-split-quote.md, changedSince: 组合拆分前 }
      - label: 精确落盘：必要空行只含外层缩进与引用前缀，Blockquote 不拆开
        file: { path: list-edit-split-quote.md, exact: "- parent\n   > aaaa\n   >\n   > 1. \n   > 2. bbbbbbb\n   > 3. ccccccc" }
      - label: 对照：原始空行形态（真正空物理行）MUST NOT 出现
        file: { path: list-edit-split-quote.md, not: "/^$/" }
      - shot: 组合容器-拆分后

  - name: 一次 ⌘Z 并落盘
    do: keys
    keys: ["cmd+z", "cmd+s", "cmd+s"]

  - name: 还原后核对
    do: waitForFile
    waitForFile: { path: "list-edit-split-quote.md", exact: "- parent\n   > aaaa\n   > 1. bbbbbbb\n   > 2. ccccccc" }
    timeoutMs: 15000
    expect:
      - label: 一次 undo 逐字恢复组合容器原文
        file: { path: list-edit-split-quote.md, exact: "- parent\n   > aaaa\n   > 1. bbbbbbb\n   > 2. ccccccc" }

  # ---- 用例 3：段落后无空格 `1.` + 普通字符：不提前显示列表（change
  # require-list-marker-separator-dec05）。AX 把「marker + 正文」序列化成 `1.\ns`；
  # 原文 `1.s` 才是同一行的连续子串——因此 `editor.has: "1.s"` 有区分度。
  - name: 打开候选 fixture（一段正文）
    do: open
    file: list-edit-candidate.md
    marker: "aaaa"

  - name: 建立焦点与编辑器焦点（真键盘通道前置）
    do: focusWindow
    retries: 4
    click: true

  - name: 记录落盘基线
    do: record
    as: 候选前
    file: list-edit-candidate.md

  - name: 到首行行尾并换行
    do: keys
    keys: ["ctrl+e"]
    channel: cgevent
    gapMs: 150

  - name: 按 Enter 新建一行（普通换行）
    do: key
    key: "return"

  - name: 输入 marker「1」（单字符可回读；单独的 `1` 不是列表）
    do: keys
    keys: ["1"]
    gapMs: 150

  - name: 补「.」与普通字符「s」（`1.` 不再构成候选，`.` 之后继续键入不会出现 marker）
    do: keys
    keys: [".", "s"]
    gapMs: 150
    expect:
      - label: 源码是同行的 `1.s`，不是 marker + 正文序列化（后者是 `1.\ns`）
        editor: { has: "1.s" }
      - shot: 无空格候选-原文

  - name: 光标离开该行（Ctrl+P 到上一行），再保存
    do: keys
    keys: ["ctrl+p", "cmd+s", "cmd+s"]
    gapMs: 150

  - name: 落盘后核对
    do: waitForFile
    waitForFile: { path: "list-edit-candidate.md", exact: "aaaa\n1.s" }
    timeoutMs: 15000
    expect:
      - label: 精确落盘：段落后无空格 `1.s` 逐字保存，未自动补空格
        file: { path: list-edit-candidate.md, exact: "aaaa\n1.s" }
      - shot: 无空格候选-落盘

  # ---- 用例 4：段落后 `1.` + 空格 + 普通字符：首字落下才成为列表（`1. s` 以 1 起号、非空，能打断段落；
  # change retire-bare-marker-editing-state 起空格后的 `1. ` 仍是原文，见 docs/specs/lists.md S4） ----
  - name: 重写候选 fixture 为一段正文
    do: vaultWrite
    file: list-edit-candidate.md
    content: "aaaa"

  - name: 打开 fixture
    do: open
    file: list-edit-candidate.md
    marker: "aaaa"

  - name: 建立焦点
    do: focusWindow
    retries: 4
    click: true

  - name: 到首行行尾并换行
    do: keys
    keys: ["ctrl+e", "return"]
    channel: cgevent
    gapMs: 150

  - name: 输入「1.」（无分隔空白，仍显示原文）
    do: keys
    keys: ["1", "."]
    gapMs: 150
    expect:
      - label: 无分隔空白时源码是 `1.`（不出现 marker 与正文的换行序列化）
        editor: { has: "1." }
      - shot: 分隔空白前-原文

  # 空格用剪贴板 + 真实 ⌘V 注入（不点击、不移动 caret）；s 单独键入。不用会点击改落点的
  # `do: type`，也不扩展 runner。空格步不写会被 AX 序列化愚弄的 editor 断言，落盘 exact 判落地。
  - name: 剪贴板置单个空格
    do: clipboardText
    text: " "

  - name: 在当前 caret 粘贴首个分隔空白（真实 ⌘V；不点击、不移动 caret）
    do: key
    key: "cmd+v"
    channel: cgevent
    gapMs: 500
    expect:
      - shot: 分隔空白-候选

  - name: 单独键入普通字符「s」
    do: keys
    keys: ["s"]
    gapMs: 150

  - name: 落盘并核对
    do: keys
    keys: ["cmd+s", "cmd+s"]
    gapMs: 150
  - name: 落盘并核对（落盘后）
    do: waitForFile
    waitForFile: { path: "list-edit-candidate.md", exact: "aaaa\n1. s" }
    timeoutMs: 15000
    expect:
      - label: 精确落盘：`1. s`（首个分隔空白逐字保留，不吞不补）
        file: { path: list-edit-candidate.md, exact: "aaaa\n1. s" }
      - shot: 分隔空白-落盘

  # ---- 用例 5：连续三次正文起点 Enter（change preserve-list-split-separator-dec05） ----
  # `1. alpha` 的正文起点连续三次 Enter：每次拆出一个旧空项，旧项 marker 后必须保留
  # 拆分前的分隔空白（普通形态 `1. `），最终逐字 `1. \n2. \n3. \n4. alpha`。
  # 三次 Enter 之间留历史边界（sleep），一次 ⌘Z 只撤回第三次按键。
  - name: 重写候选 fixture 为单行 `1. alpha`
    do: vaultWrite
    file: list-edit-candidate.md
    content: "1. alpha"

  - name: 打开单行 fixture
    do: open
    file: list-edit-candidate.md
    marker: "alpha"
    expect:
      - label: 起始源码逐字是单行有序列表
        file: { path: list-edit-candidate.md, exact: "1. alpha" }
      - shot: 连续拆分-起点

  - name: 建立 key window 与编辑器焦点（真键盘通道前置）
    do: focusWindow
    retries: 4
    click: true

  - name: 记录落盘基线（Enter 有没有落地的正观测走磁盘）
    do: record
    as: 连续拆分前
    file: list-edit-candidate.md

  - name: 光标到正文起点（⌃A 行首 + 一次 → 原子跨过 marker 与分隔空白）
    do: keys
    keys: ["ctrl+a", "right"]
    channel: cgevent
    gapMs: 150
    expect:
      - label: 编辑器仍持焦点
        ax: { focused: "AXTextArea" }

  - name: 第一次 Enter（拆出第一个旧空项）
    do: key
    key: "return"

  - name: 留一拍让第一次 Enter 单独成一个撤销步
    do: sleep
    ms: 700

  - name: 第二次 Enter（拆出第二个旧空项）
    do: key
    key: "return"

  - name: 留一拍让第二次 Enter 单独成一个撤销步
    do: sleep
    ms: 700

  - name: 第三次 Enter（拆出第三个旧空项）
    do: key
    key: "return"

  - name: 留一拍让第三次 Enter 单独成一个撤销步
    do: sleep
    ms: 700

  - name: 按 ⌘S 落盘
    do: keys
    keys: ["cmd+s", "cmd+s"]

  - name: 落盘后核对连续拆分
    do: waitForFile
    waitForFile: { path: "list-edit-candidate.md", changedSince: "连续拆分前" }
    timeoutMs: 15000
    expect:
      - label: 正观测：三次 Enter 确实落地（文件被写过）——丢键时这条先红
        file: { path: list-edit-candidate.md, changedSince: 连续拆分前 }
      - label: 精确落盘：三个旧空项均保留原分隔空白，正文在第四个 item
        file: { path: list-edit-candidate.md, exact: "1. \n2. \n3. \n4. alpha" }
      - shot: 连续拆分-落盘

  - name: 光标到旧空项（⌃P 从第 4 行正文起点回到第 3 行 `3. `）留证
    do: keys
    keys: ["ctrl+p"]
    channel: cgevent
    gapMs: 150
    expect:
      - shot: 连续拆分-旧空项

  - name: 一次 ⌘Z 只撤回第三次 Enter 并落盘
    do: keys
    keys: ["cmd+z", "cmd+s", "cmd+s"]
    gapMs: 150

  - name: 还原后核对
    do: waitForFile
    waitForFile: { path: "list-edit-candidate.md", exact: "1. \n2. \n3. alpha" }
    timeoutMs: 15000
    expect:
      - label: 一次 undo 只撤回最后一次拆分，前两个旧空项与正文逐字保留
        file: { path: list-edit-candidate.md, exact: "1. \n2. \n3. alpha" }
      - shot: 连续拆分-撤销后

teardown:
  - label: 收尾：顶层 fixture 回到打开时的逐字形态
    file: { path: list-edit-split.md, exact: "aaaa\n1. bbbbbbb\n2. ccccccc" }
---
# 首项正文起点 Enter 的容器感知空行与结构连续（change `stabilize-list-editing-semantics-dec05`）

## 这个场景验什么

| 动作 | 修前 | 修后 | 真机判据 |
|---|---|---|---|
| `aaaa\n1. bbbbbbb\n2. ccccccc` 首项正文起点 Enter | `aaaa\n1.\n2. bbbbbbb\n3. ccccccc`（整列表降成段落） | `aaaa\n\n1. \n2. bbbbbbb\n3. ccccccc` | `file.exact` 逐字 |
| 组合容器 `- parent\n   > aaaa\n   > 1. bbbbbbb\n   > 2. ccccccc` 首项正文起点 Enter | 引用内列表降成段落 | 空行 `   >`、引用容器不拆开 | `file.exact` + 无空物理行对照 |
| 一次 ⌘Z | （修复与上游同事务） | 逐字恢复按键前 | `file.exact` |
| 段落后输入无空格 `1.` + 普通字符 | 先显示 marker，下一字符跳回原文 | 全程原文（change retire-bare-marker-editing-state 起加空格后的 `1. ` 也是原文，首字后才成为列表） | `editor.has: "1.s"`；`file.exact: "aaaa\n1.s"` |
| `1. alpha` 正文起点连续三次 Enter | `1.\n2.\n3.\n4. alpha`（旧空项无分隔） | `1. \n2. \n3. \n4. alpha`（三个旧空项都保留分隔） | `file.exact` 逐字 + 旧空项活动行截图 + 一次 ⌘Z 只撤回第三次 |

## 判据的写法纪律

1. **正观测配负向断言**：Enter 是盲发注入，丢键时「旧形态不在」会静默变绿；因此每条落盘
   断言都先要 `file.changedSince`，并保留 `exact` 全文判据（不是子串）。
2. **选区不靠 AX，也不猜 AX 的 marker 序列化**：真机 AX 不暴露 caret 几何，且
   `AXTextArea.value` 会把 marker 与正文序列化成 `1.\nbbbbbbb`（不是源码同串）；用例 1
   用唯一子串 `zbbbbbbb` 读落点，撤销后用 `bbbbbbb` + 负向 `z`，不要求 marker 与正文同串。
   精确选区与一次 undo 的选区恢复由 unit / chromium 层判定。
3. **解析树与 marker widget 不在本场景**：AX 不暴露列表层级与 widget；容器计数、逐行
   marker 数量、行高与 padding 归 `tests/unit/list-structure-continuity.test.ts`、
   `tests/unit/reveal-only-guard.test.ts` 与 `tests/visual/scenes/list-semantics-dec05.spec.ts`。
   本场景只守 WKWebView 下真实保存载荷与命令行为。

## 已知边界

- **AX 序列化口径**：`AXTextArea.value` 会把 marker 与正文分行（`1.\nbbbbbbb`），本场景
  因此只用 `file.exact` 判源码、`editor.has` 只判唯一正文子串；不把 AX 形状当源码。
  2026-12-05 首次真机 run 的起点 / z FAIL 即误按源码同串判——归因本场景 oracle 缺陷，
  不计产品 FAIL（产品实际 `file.exact` 与一次 undo 均 PASS）。
- 光标精确列、解析树祖先链、目标列表 tight/loose 与多行 marker 形段落的逐行呈现由单测与
  Chromium 场景覆盖；真机不复跑矩阵（注入成本与判据增量不成比例）。
- 用例 3 不保存（只判编辑器文档与零写盘）；保存载荷由用例 1 / 2 的 `file.exact` 负责。
