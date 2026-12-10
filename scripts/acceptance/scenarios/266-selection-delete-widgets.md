---
# 非空选区编辑按选区形状执行（ADR 0009，change propose-table-selection-shape-dec09）：cell 内的选区是线性范围、按源码精确编辑
# （M854 的口径），跨 cell 的选区是 cell 矩形、只改被覆盖 cell 的内容（管道符与对齐空白逐字节保留）。M842 发现选区端点落在渲染隐藏区（表格管道 / 分隔行、
# 列表 marker）时，Backspace / Delete 走原生路径、CM 的 DOMReader 按渲染结果回写源码，
# ⌘S 把损坏结果落盘（finding 20261119-worker-markdown-stability-bug-dom）。
#
# 真机 witness（完整矩阵在 tests/visual/scenes/markdown-editing-stability.spec.ts，
# chromium + webkit 两引擎逐字节判）：本场景取两条代表格（删除 / 键入替换），判真实
# WKWebView 的入口与落盘。
# 文档在场景内用 vaultWrite 改写成 M842 的最小现场（`| a | b | / | --- | --- | / | c | d |`）：
# M854 双引擎探针证明该形态在 WebKit 上删除单字符 cell 会丢空格（`[26,27)` 原生得 `|| d |`，
# 正确是 `|  | d |`），chromium 同操作正确——这是本场景在真机上的区分度来源。
#
# 为什么不用键盘 caret 导航：⌃A → → ↓ ⇧→ 在 Playwright 两引擎能造出 `[26,27)`，但真机
# WKWebView 的 caret 几何使 ↓/⇧↓ 落点与 Playwright 不同（实测落到 cell 后的空格，删除的是
# 空格而不是字符，M854 真机首跑 FAIL 现场）。改用真实鼠标双击 cell 的单字符（word
# selection）建立锚点，再 ⇧→ 扩选；落点由截图一次标定即可重复。
id: "266-selection-delete-widgets"
item: 266
tier: full
title: 非空选区编辑按形状——表格单字符 cell 的删除（线性）与跨 cell 键入（cell 矩形）、2026-12-09 现场 ⇧→ ×3、精确落盘、一次撤销（M854 / ADR 0009）
fixtures: [table-fullscreen.md]
open: table-fullscreen.md
marker: "表格全屏场景"
steps:
  # ---------------------------------------------------------------------------
  # 准备：把已打开的 fixture 改写成 M842 的最小现场，重启后从磁盘重载。
  # ---------------------------------------------------------------------------
  - name: 改写成最小表格现场（vaultWrite 从外部写，随后 restart 重载）
    do: vaultWrite
    file: table-fullscreen.md
    content: "| a | b |\n| --- | --- |\n| c | d |\n"

  - name: 重启并等文档重载
    do: restart
    expect:
      - label: 重启未留下 dirty 守卫（文档由外部写入，无未保存修改）
        ax: { not: "（未保存）" }

  - name: 起点：文档已重载、焦点在编辑器正文
    do: focusWindow
    retries: 4
    click: true
    expect:
      - label: 数据行 cell 文本在场（本轮 AX 读取是活的）
        editor: { has: "c" }
      - label: 表格以 grid 渲染（AX 里没有字面管道行）
        editor: { not: "| a | b |" }
      - label: 焦点在编辑器正文
        ax: { focused: "AXTextArea" }

  - name: 记录文档基线（删除之外的任何写盘都算红）
    do: record
    file: table-fullscreen.md
    as: 文档基线

  - name: 截取表格现场（校准 double-click 落点用；证据目录 shots/）
    do: settle
    expect:
      - shot: 01-最小表格现场

  # ---------------------------------------------------------------------------
  # W1：单字符 cell 选区（M842 的 WebKit 破坏形状）
  # 真实鼠标双击数据 cell 的词（单字符 `c`）——选区由浏览器 word-selection 给出，
  # 不依赖 caret 几何推算（真机 ↓/⇧↓ 的落点与 Playwright 不同，M854 实测）。
  # 坐标是窗口局部点（1200×800），由本场景 shots/01 按截图标定（`c` 字形中心 ≈ 384,202）；改 fixture / 字号 /
  # 栏宽后必须重标（与场景 228 / 233 同一纪律）。
  # ---------------------------------------------------------------------------
  - name: 双击数据 cell 的单字符（word selection）
    do: doubleClick
    target: { x: 384, y: 202 }
    settleMs: 300

  - name: Backspace 删除选区（闸门按 state 选区源码 dispatch）
    do: key
    key: "backspace"
    gapMs: 300
    expect:
      - label: 邻接 cell 保留（未被渲染回写吞掉空格）
        editor: { has: "d" }
      - label: 被删字符不在场
        editor: { not: "c" }
      - label: 删除未落盘（只有 ⌘S 写盘）
        file: { path: table-fullscreen.md, unchangedSince: 文档基线, mtimeUnchangedSince: 文档基线 }

  - name: ⌘S 落盘
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: ⌘S 落盘（落盘后）
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "文档基线" }
    timeoutMs: 15000
    expect:
      - label: 盘上全文 = 删掉源码 [26,27) 之后的精确结果（WebKit 修复前会写成 `|| d |`）
        file: { path: table-fullscreen.md, exact: "| a | b |\n| --- | --- |\n|  | d |\n", changedSince: 文档基线 }
      - label: dirty 已收窄
        ax: { not: "（未保存）" }

  - name: 记录保存后的基线（撤销不得再写盘）
    do: record
    file: table-fullscreen.md
    as: 保存基线

  - name: 一次撤销回删除前
    do: key
    key: "cmd+z"
    gapMs: 300
    expect:
      - label: 被删字符回来
        editor: { has: "c" }
      - label: 零额外写盘（sha256 + mtime 双比）
        file: { path: table-fullscreen.md, unchangedSince: 保存基线, mtimeUnchangedSince: 保存基线 }

  # ---------------------------------------------------------------------------
  # W2：跨 cell 选区直接键入（M855 finding；ADR 0009 后按 cell 矩形）
  # 双击 `c` 得到 word selection [26,27)，再 ⇧→ ×3：head 已在 `c` 的内容边缘，第一次 ⇧→ 就由 editor.table-extend-forward
  # 一步越过对齐空白与隐藏管道符落到 `d` 的内容起点（c、d 两格矩形），后两次在行末格不动——比旧口径更不依赖真机落点。
  # 直接键入 `Q`：左上格写 Q、另一格清空，列数不变（旧期望 `| Q |` 删掉了一根管道符，正是 ADR 0009 推翻的行为）。
  # ---------------------------------------------------------------------------
  - name: 双击数据 cell 的单字符（word selection，锚点 26）
    do: doubleClick
    target: { x: 384, y: 202 }
    settleMs: 300

  - name: ⇧→ 三次：第一次即越过隐藏管道符成 c、d 两格 cell 矩形，后两次在行末格不动（ADR 0009）
    do: keys
    keys: ["shift+right", "shift+right", "shift+right"]
    channel: cgevent
    gapMs: 200

  # 普通可打印键的 KimiCU 注入对本机编辑器偶发丢键（M854 实测 3 次均未落地），改走
  # cgevent 真键盘事件的 chord 形态（shift+q → 字面 `Q`），与场景 260 的 cgevent 通道同源。
  - name: 键入 Q 替换选区（真键盘事件通道）
    do: key
    key: "shift+q"
    channel: cgevent
    gapMs: 300
    expect:
      - label: 替换已落地（数据行只剩 Q）
        editor: { has: "Q" }
      - label: 被替换的 c 不在场
        editor: { not: "c" }
      - label: 被替换的 d 不在场
        editor: { not: "d" }
      - label: 替换未落盘
        file: { path: table-fullscreen.md, unchangedSince: 保存基线, mtimeUnchangedSince: 保存基线 }

  - name: ⌘S 落盘
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: ⌘S 落盘（落盘后）
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "保存基线" }
    timeoutMs: 15000
    expect:
      - label: 盘上全文 = 左上格写 Q、另一格清空、管道符与对齐空白逐字节保留（旧期望 `| Q |` 少一列）
        file: { path: table-fullscreen.md, exact: "| a | b |\n| --- | --- |\n| Q |  |\n", changedSince: 保存基线 }
      - label: dirty 已收窄
        ax: { not: "（未保存）" }

  - name: 记录替换后的基线（撤销不得再写盘）
    do: record
    file: table-fullscreen.md
    as: 替换基线

  - name: 一次撤销回替换前
    do: key
    key: "cmd+z"
    gapMs: 300
    expect:
      - label: 被替换字符回来
        editor: { has: "c" }
      - label: 零额外写盘（sha256 + mtime 双比）
        file: { path: table-fullscreen.md, unchangedSince: 替换基线, mtimeUnchangedSince: 替换基线 }
  # ---------------------------------------------------------------------------
  # W3：2026-12-09 Alex 现场（tasks 8.1，ADR 0009）——`| cx | d | 甲 |` 上从 `c` 之前按 ⇧→ ×3。旧行为：整个编辑区涂成选中色、
  # 键入 Q 写成 `| Q d | 甲 |`。新期望：前两次是格内线性，第三次越过隐藏管道符成 cx、d 两格矩形；段落 / 列表 / 引用无选中色，
  # 两格有、甲没有；键入 Q 得 `| Q |  | 甲 |`。
  # 坐标（窗口局部点）由 webkit-realua 在 1200×800 视口上的同一文档实测，再按 W1 的已知真机标定（`c` 实测 386,199 ↔ 真机 384,202）
  # 平移 (−2, +3) 得到；首跑请按 shots/W3-* 复核，偏差大于半格时重标（与 W1 同一纪律）。
  # 反向必红（8.4，编排方真机执行）：B-paint 变异体把绘制退回「按 state.selection 画线性带」（须连同 markers 里的 selectionPaint 一并换成
  # state.selection 的线性带，只改 linearSegments 是空转——见 group8/run-native.sh），「选中格与未选中的甲格异色」differ 判红（线性带退化覆盖整条
  # 表格行，甲格空白被涂成 --sel-band、与 cx 格同色）；把 tableHorizontalStep 恒 delegate 重建（A-step），file.exact 判红（`| Q d | 甲 |` 或 `| Q| d | 甲 |`）。
  # ---------------------------------------------------------------------------
  - name: W3 前先 ⌘S（W2 撤销后的文档是 dirty，restart 前存盘，避免崩溃备份与未保存守卫干扰）
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: W3 等撤销后的原文落盘
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", exact: "| a | b |\n| --- | --- |\n| c | d |\n" }
    timeoutMs: 15000
  - name: W3 改写成 Alex 现场的文档（段落 / 列表 / 引用 + 三列表）
    do: vaultWrite
    file: table-fullscreen.md
    content: "段落一句。\n\n- 列表项\n\n> 引用一句\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n| cx | d | 甲 |\n"
  - name: W3 重启并等文档重载
    do: restart
    expect:
      - label: 重启未留下 dirty 守卫
        ax: { not: "（未保存）" }
  - name: W3 起点：焦点在编辑器正文
    do: focusWindow
    retries: 4
    click: true
    expect:
      - label: 表格以 grid 渲染
        editor: { not: "| cx | d |" }
  - name: W3 记录文档基线
    do: record
    file: table-fullscreen.md
    as: W3基线
  - name: W3 双击 cx 建立 word selection，再 ← 折叠到 c 之前
    do: doubleClick
    target: { x: 384, y: 355 }
    settleMs: 300
  - name: W3 ← 折叠到 c 之前
    do: key
    key: "left"
  - name: W3 ⇧→ ×3（cgevent 真键盘事件）
    do: keys
    keys: ["shift+right", "shift+right", "shift+right"]
    channel: cgevent
    gapMs: 200
  - name: W3 截图取色：两格有选中色、甲没有；段落 / 列表 / 引用没有
    do: settle
    expect:
      - shot: W3-三次扩选后
      - label: cx 格与 d 格同为选中色（两格整格着色）
        pixel:
          same:
            - [ { x: 428, y: 355, as: "cx 格空白" }, { x: 493, y: 355, as: "d 格空白" } ]
          tol: 10
      - label: 选中格与未选中的甲格异色（矩形只到第二列）
        pixel:
          differ:
            - [ { x: 428, y: 355, as: "cx 格空白" }, { x: 548, y: 355, as: "甲格空白" } ]
      - label: 段落 / 列表 / 引用行的空白处都不是选中色（整窗带下这三条全红）
        pixel:
          differ:
            - [ { x: 428, y: 355, as: "cx 格空白" }, { x: 698, y: 168, as: "段落行空白" } ]
            - [ { x: 428, y: 355, as: "cx 格空白" }, { x: 698, y: 219, as: "列表行空白" } ]
            - [ { x: 428, y: 355, as: "cx 格空白" }, { x: 698, y: 270, as: "引用行空白" } ]
      - label: 文档未被扩选改动
        file: { path: table-fullscreen.md, unchangedSince: W3基线 }
  - name: W3 键入 Q（cgevent 真键盘事件）
    do: key
    key: "shift+q"
    channel: cgevent
    gapMs: 300
  - name: W3 ⌘S
    do: key
    key: "cmd+s"
    gapMs: 400
  - name: W3 落盘核对
    do: waitForFile
    waitForFile: { path: "table-fullscreen.md", changedSince: "W3基线" }
    timeoutMs: 15000
    expect:
      - label: 左上格写 Q、d 格清空、甲不动、列数不变（MUST NOT `| Q d | 甲 |`）
        file: { path: table-fullscreen.md, exact: "段落一句。\n\n- 列表项\n\n> 引用一句\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n| Q |  | 甲 |\n", changedSince: W3基线 }
---

# 266 — 非空选区编辑 = 源码精确编辑（M854）

M842 的双引擎矩阵发现：选区任一端落在渲染隐藏区（表格 cell 间的管道、整行被 replace 覆盖的
分隔行、列表 marker）时，Backspace / Delete 走浏览器原生路径，CM 的 DOMReader 按渲染结果回写
源码，表格结构与列表 marker 会被摧毁并随 ⌘S 落盘。修复落在 `src/editor.ts` 的 beforeinput
闸门：**非空选区**的删除类 inputType 一律 preventDefault，并按 `state.selection` 的源码字节
dispatch 一个显式事务（空光标行边界合并沿用 M836 的判据；IME / readonly 语义不变）。

## witness

文档在场景内由 `vaultWrite` 改写为 M842 的最小现场（三行单字符 cell 表格）并 `restart`
重载。两条 witness 都先用**真实鼠标双击**数据 cell 的单字符（`c`）建立 word selection 锚点：

1. **删除**：Backspace，`⌘S` 的 `file.exact` 必须是 `|  | d |\n`。修复前 WebKit 的原生
   删除按渲染 DOM 回写、把邻接空格吞掉（探针实测 `|| d |`），chromium 正确。
2. **跨 cell 键入**（M855 finding；ADR 0009 后按 cell 矩形）：`⇧→ ×3` 在第一次就越过隐藏管道符成 `c`、`d` 两格矩形，直接键入 `Q`，
   `file.exact` 必须是 `| Q |  |\n`（左上格写入、另一格清空、列数不变）。

两条各配一次 `⌘Z` 复原与零额外写盘断言。

3. **2026-12-09 现场（W3，ADR 0009）**：`| cx | d | 甲 |` 上 `⇧→ ×3` 后截图取色——两格整格着色、甲与段落 / 列表 / 引用无选中色（判整窗涂色），键入 `Q` 得 `| Q |  | 甲 |`。

## 真机执行记录

> 2026-12-10 起 W2 的期望随 ADR 0009 改为 `| Q |  |\n`；下面 2026-11-19 的记录是旧口径（源码精确）的读数，保留作历史，不再代表当前合同。

- 2026-11-19，master `594a0eae` + 本 change 实现（dev flavour，`LUMIR_ACCEPTANCE_PORT=4393`）：
  `PASS`、1/1、场景 21.9s、退出码 0。两条 witness 的逐字节判据：
  - W1 删除：`file.exact` = `| a | b |\n| --- | --- |\n|  | d |\n`（33 字符逐字一致）；
  - W2 跨 cell 键入替换：`file.exact` = `| a | b |\n| --- | --- |\n| Q |\n`（30 字符逐字一致）。
  两条各配一次 `⌘Z` 复原与零额外写盘断言。证据：
  `/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2026-11-19-m854-266/`
  （`steps.md` / `run.log` / `shots/01-01-最小表格现场.jpeg`，git 外）。
- 真机调参过程（如实登记）：普通可打印键的 KimiCU 注入对本机编辑器偶发丢键（`q` 三次均未
  落地）；改走 cgevent 真键盘事件的 `shift+q` 后稳定。双击 word selection 的宽度在「先删除
  再撤销」之后会多带一个空格，故 W2 用 ⇧→ ×3 扩选并在真机实测落点定档；shift-click 的扩选
  能力在 WKWebView 未坐实（首试未形成可编辑选区），已弃用。
- 同一窗口内的首跑曾被磁盘水位挡住（`磁盘可用 0.13G < 2G`，退出码 2、INVALID），
  按 tower 裁决清盘后复跑；该次运行不是产品失败，保留为环境证据。

## 判据边界（如实声明）

- 表格在 AX 里是渲染后的 grid 文本，**不是 raw doc oracle**：逐字节判据一律落在 `⌘S` 后的
  `file.exact`；`editor.has/not` 只做「删除确实落地 / 邻接 cell 没被吞」的正反向锚点。
- 键盘路线（`⌃A → → ↓ ⇧→`）在 Playwright 两引擎可造出同一选区，但真机 WKWebView 的
  caret 几何使 ↓/⇧↓ 落点与 Playwright 不同（M854 真机实测落到空格而非 cell 字符），故真机
  改用真实鼠标双击（word selection）；选区本身 AX 读不到，判据落在删除后的精确字节上
  （双击落空会让 `file.exact` 变红，不会假绿）。
- 新增 fixture 超出本 mission 写面，文档用 `vaultWrite` + `restart` 构造（套件既有动作）。
- 普通可打印键的 KimiCU 注入对本机编辑器偶发丢键，替换键入改走 cgevent 的 `shift+q`；
  这是通道选择，不改变判据（落盘仍是逐字节 `file.exact`）。
