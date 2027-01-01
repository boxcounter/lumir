---
# change gutter-copy-menu-dec20：行号 gutter 右键改为弹出复制菜单（相对 / 绝对路径）的真机链路。
#
# 为什么这条判据只能在真机层：右键走真实指针事件（`contextmenu`），菜单是 DOM 浮层、剪贴板是系统级
# 副作用；Chromium 桩能判同一逻辑（tests/visual/scenes/gutter-copy-path-line.spec.ts），但 WKWebView 的
# 指针事件序、AX 树里的菜单项与剪贴板权限面只有真机能证。
#
# 坐标口径（MUST 保持，与场景 722 同一份）：md / code 的行号数字**不在 AX 树里**（场景 56 的已登记
# 边界），因此右键落点只能按**比例**给（execute.mjs 的 click：px = bbox.x + w*dx，dx/dy 是节点 bbox 的
# 比例）。两模式的 gutter 落点不同，**不能共用一份系数**，而且两模式的锚节点也不同：
#   · md：gutter 贴在正文列左缘。落点锚 `AXTextArea`，`dx: -0.015` 落在正文列左缘之外约 1.5%
#     宽处（gutter 宽约 16–24px）；`dy: 0.01` 落在正文顶部留白，对应第 1 行。md 的
#     `AXTextArea` bbox 在两个驱动上一致（2026-12-06 旧驱动与 2026-12-09 DSH 驱动实测都是
#     @577,259 1297×1065），这条系数因此保持不动。
#   · code：gutter 钉在编辑器面板左缘（`src/editor.ts` 的 code grid 里 `.cm-gutters` 是
#     `justifySelf: start`，md 的 gutter 则在 col 1 里 `justifySelf: end` 贴正文列）。**code 模式的
#     `AXTextArea` bbox 口径随驱动而变**，因此 code 的落点改锚**窗口根节点** `AXScrollArea`：两个驱动
#     都把它报成整窗 bbox，比例等价于**窗口比例**。`dx: 0.205` / `dy: 0.108` = 定窗 1200×800 下实测的
#     gutter 首行落点 (420,148) 截图 px（首行行号字形 x 419–430 / y 138–158；gutter 单元格约
#     x 404–437——420 取在单元格中部；码行正文从 x≈513 起）。两轴都是比例，不随截图密度 / 窗口缩放漂；
#     侧栏宽度或 code 模式 gutter 位置变了要按新截图重标。
#
# 覆盖边界（如实登记）：
#   - 剪贴板**权限拒绝**无法在真机稳定造出（系统授权框不可脚本化），那一面由 chromium 场景以
#     `Clipboard.writeText` 拒绝注入覆盖。
#   - 键盘合同的逐键轨迹（↑↓ ≡ ⌃N/⌃P、到端钳制、组合期让路、指针接管游标）由 chromium 的
#     popup-nav-matrix 覆盖；本场景用 ↓ + Enter 走一遍真实 WKWebView 的菜单键盘路径，并验证
#     打开 / 取消菜单不写剪贴板、无 toast。
#   - `⌥G` 是 **editor 作用域**命令：`do: open` 打开**已存在的标签**时焦点留在 chrome 上，按键不
#     命中——每次 `⌥G` 前 MUST 先 `clickEditor` 并断言 `focused: AXTextArea`。change
#     `global-line-numbers-toggle-nov23` 起 md 与只读 code 共用 `[ui] line_numbers` 一个开关：
#     本场景的启动口径是 `on`（两模式 gutter 常驻），尾部再补一轮 `off` + `⌥G` 的临时 gutter。
#   - 绝对路径的 vault 根：macOS 把 `/tmp` 规范化为 `/private/tmp`，与场景 47a 同一口径，精确断言
#     取 `/private/tmp/lumir-m102-acceptance`。
id: "707-gutter-copy"
item: 707
tier: full
title: 行号 gutter 右键复制菜单——md / code 首行、两项菜单逐字剪贴板、vault 外只有绝对路径、off + ⌥G 临时 gutter、零写盘
fixtures: ["gutter 空格 中文.md", "block-copy.txt"]
open: "gutter 空格 中文.md"
marker: "GUTTER-707-MARKER"
config:
  lineNumbers: on
steps:
  - name: 起点：md 文档已打开、gutter 常驻（`line_numbers = on`；数字不在 AX，截图是唯一的形态证据）
    do: settle
    expect:
      - label: 正向锚点——文档可读（fixture 首行 marker）
        editor: { has: "GUTTER-707-MARKER" }
      - label: 起点是干净的（标签读屏名没有「未保存」后缀）
        ax: { not: "（未保存）" }
      - label: 配置已落盘（本场景的 gutter 常驻来自启动口径，不是运行期命令）
        file: { path: env:config.json, has: "\"line_numbers\": \"on\"" }
      - shot: md-起点-gutter-常驻

  - name: 记录 md 磁盘基线（后面的零写盘断言比 sha256 + mtime）
    do: record
    file: gutter 空格 中文.md
    as: md-baseline

  - name: 重建编辑器焦点（声明右键前归属 = 编辑器正文；菜单关闭后焦点应回到这里）
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }

  - name: 写入剪贴板哨兵（右键只开菜单 ⇒ 哨兵必须原样保留）
    do: clipboardText
    text: "GUTTER-707-SENTINEL-MD"
    expect:
      - label: 哨兵已写进剪贴板（读不到一律 FAIL）
        clipboard: { exact: "GUTTER-707-SENTINEL-MD" }

  - name: 右键 md gutter 首行 → 弹出复制菜单（不再直接写剪贴板）
    do: click
    target: { role: AXTextArea, button: right, dx: -0.015, dy: 0.01 }
    expect:
      - label: 菜单第一项「复制相对路径」在场
        ax: { has: "复制相对路径" }
      - label: 菜单第二项「复制绝对路径」在场
        ax: { has: "复制绝对路径" }
      - label: 右键只开菜单：剪贴板仍是哨兵，没有被写进 `{rel}:1`
        clipboard: { exact: "GUTTER-707-SENTINEL-MD" }
      - label: 只开菜单不出成功提示
        ax: { not: "已复制" }
      - label: 没有弹 WKWebView 原生菜单（落进正文外空白时会出现 Look Up / Translate）
        ax: { not: "/AXMenuItem \\((?:Look Up|Translate)[^)]*\\)/" }
      - shot: md-首行菜单

  - name: 点菜单项「复制相对路径」
    do: click
    target: { any: "复制相对路径" }
    expect:
      - label: 剪贴板是 vault 相对路径 + 1 基行号（无字面花括号）
        clipboard: { exact: "gutter 空格 中文.md:1" }
      - label: 成功提示逐字回显复制内容
        ax: { has: "已复制 gutter 空格 中文.md:1" }
      - label: 菜单已关闭（项从 AX 消失）
        ax: { not: "复制相对路径" }
      - shot: md-相对路径复制后

  - name: 再次右键 md gutter 首行并选「复制绝对路径」
    do: click
    target: { role: AXTextArea, button: right, dx: -0.015, dy: 0.01 }
    expect:
      - label: 菜单再次出现，两项仍在
        ax: { has: "复制绝对路径" }
  - name: 用 ↓ 选到第二项（绝对路径）、Enter 执行
    do: keys
    keys: ["down", "enter"]
    expect:
      - label: 剪贴板 = vault 根绝对路径 + 相对路径 + 第 1 行（经 vaultAbsolutePath 唯一拼法）
        clipboard: { exact: "/private/tmp/lumir-m102-acceptance/gutter 空格 中文.md:1" }
      - label: 成功提示逐字回显绝对路径串
        ax: { has: "已复制 /private/tmp/lumir-m102-acceptance/gutter 空格 中文.md:1" }
      - label: 菜单已关闭
        ax: { not: "复制相对路径" }
      - label: 菜单关闭后焦点回到编辑器
        ax: { focused: "AXTextArea" }

  - name: 仅打开菜单再 Esc 取消：不写剪贴板、无新 toast
    do: clipboardText
    text: "GUTTER-707-CANCEL-MD"
  - name: 等上一条「已复制」toast 自行消退（负向断言前置）
    do: waitFor
    waitFor:
      not: ["已复制"]
    timeoutMs: 8000
  - name: 右键 md gutter 首行 → Esc 只关菜单
    do: click
    target: { role: AXTextArea, button: right, dx: -0.015, dy: 0.01 }
    expect:
      - label: 菜单在场（Esc 前）
        ax: { has: "复制相对路径" }
  - name: 按 Esc 取消菜单
    do: key
    key: escape
    expect:
      - label: 菜单已关闭
        ax: { not: "复制相对路径" }
      - label: 取消不写剪贴板（哨兵原样）
        clipboard: { exact: "GUTTER-707-CANCEL-MD" }
      - label: 取消不出成功 / 失败提示
        ax: { not: "已复制" }
      - label: 没有失败提示
        ax: { not: "复制失败" }
      - shot: md-取消后

  - name: md 零写盘 / 无 dirty
    do: settle
    expect:
      - label: 文档逐字节与 mtime 都不变（右键只读）
        file: { path: gutter 空格 中文.md, unchangedSince: md-baseline, mtimeUnchangedSince: md-baseline }
      - label: 没有变 dirty
        ax: { not: "（未保存）" }

  - name: 打开 code 文件（同一开关对 code 生效：`on` 档下 gutter 同样常驻）
    do: open
    file: block-copy.txt
    marker: "纯文本文件"
    expect:
      - label: code 文件已装载到前台
        ax: { has: "纯文本文件" }
      - shot: code-起点-gutter-常驻

  - name: 重建编辑器焦点（声明右键前归属 = 编辑器正文；菜单关闭后焦点应回到这里）
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
  - name: 记录 code 磁盘基线
    do: record
    file: block-copy.txt
    as: code-baseline
  - name: 写入剪贴板哨兵
    do: clipboardText
    text: "GUTTER-707-SENTINEL-CODE"

  - name: 右键 code gutter 首行（code 的 gutter 钉在面板左缘，系数与 md 不同——见文件头）
    do: click
    target: { role: AXScrollArea, button: right, dx: 0.205, dy: 0.108 }
    expect:
      - label: 菜单两项在场（与 md 同一口径）
        ax: { has: "复制相对路径" }
      - label: 绝对路径项也在场
        ax: { has: "复制绝对路径" }
      - label: 右键只开菜单：剪贴板仍是哨兵
        clipboard: { exact: "GUTTER-707-SENTINEL-CODE" }
      - label: 没有弹 WKWebView 原生菜单
        ax: { not: "/AXMenuItem \\((?:Look Up|Translate)[^)]*\\)/" }
  - name: 点菜单项「复制相对路径」（code）
    do: click
    target: { any: "复制相对路径" }
    expect:
      - label: 剪贴板是 code 相对路径 + 第 1 行（与 md 同一口径）
        clipboard: { exact: "block-copy.txt:1" }
      - label: 成功提示逐字回显
        ax: { has: "已复制 block-copy.txt:1" }
      - label: code 零写盘
        file: { path: block-copy.txt, unchangedSince: code-baseline, mtimeUnchangedSince: code-baseline }
      - shot: code-相对路径复制后

  - name: 再次右键 code gutter 首行并选「复制绝对路径」
    do: click
    target: { role: AXScrollArea, button: right, dx: 0.205, dy: 0.108 }
    expect:
      - label: 菜单在场
        ax: { has: "复制绝对路径" }
  - name: 用 ↓ 选到第二项、Enter 执行（code）
    do: keys
    keys: ["down", "enter"]
    expect:
      - label: 剪贴板 = vault 绝对路径 + block-copy.txt + 第 1 行
        clipboard: { exact: "/private/tmp/lumir-m102-acceptance/block-copy.txt:1" }
      - label: 成功提示逐字回显
        ax: { has: "已复制 /private/tmp/lumir-m102-acceptance/block-copy.txt:1" }
      - label: 菜单已关闭
        ax: { not: "复制相对路径" }
      - label: 焦点回到编辑器
        ax: { focused: "AXTextArea" }
      - shot: code-绝对路径复制后

  - name: 原生菜单守卫——落点正确时立刻通过；弹了菜单就停在这里，别让它吃掉后面的键入
    do: waitFor
    waitFor:
      not: ["/AXMenuItem \\((?:Look Up|Translate)[^)]*\\)/"]
    timeoutMs: 3000

  - name: 用快速打开打开 vault 外只读文件（绝对路径口径）
    do: keys
    keys: ["cmd+p"]
  - name: 键入 /etc/hosts
    do: keys
    keys: ["/", "e", "t", "c", "/", "h", "o", "s", "t", "s"]
    expect:
      - label: 路径落进快速打开输入框
        ax: { has: "/AXComboBox \\(按路径快速打开文件\\) Value: /etc/hosts/" }
  - name: Enter 前只保留通用帮助，不生成 direct action 或普通空态
    do: settle
    expect:
      - label: 外部精确路径没有真实候选时保留通用帮助
        ax: { has: "输入路径或文件名；可加 :12 这样的行号后缀" }
      - label: 不生成 vault 内 direct action 伪候选
        ax: { not: "按 Enter 打开" }
      - label: 不生成外部 direct action 伪候选
        ax: { not: "按 Enter 只读打开" }
      - label: 外部文件尚未读取时不得抢先落普通空态
        ax: { not: "没有匹配的条目" }
  - name: Enter 打开
    do: key
    key: enter
  - name: 等外部文件经真实只读链装载
    do: waitFor
    waitFor:
      has: ["localhost"]
    timeoutMs: 15000
  - name: 外部只读文件就位
    do: settle
    expect:
      - label: 外部文件已打开，标签悬停提示是完整绝对路径 + 只读原因（change slim-modeline-path-jan01 起 modeline 不再显示路径，这是界面上唯一的路径读数）
        ax: { has: 'help="/etc/hosts — 文件不在当前 vault，因此只读"' }
      - label: 外部会话不再带「vault 外 · 只读」后缀（标签锁形图标 + 可访问名承担）
        ax: { not: "vault 外 · 只读" }
      - label: 外部文件正文精确来自 /etc/hosts
        editor: { has: "localhost" }
      - shot: external-起点

  - name: 写入剪贴板哨兵（外部只读文档的右键也只开菜单）
    do: clipboardText
    text: "GUTTER-707-SENTINEL-EXT"
  - name: 右键外部只读文档的 gutter 首行（外部文件同样是 code 模式，系数同上）
    do: click
    target: { role: AXScrollArea, button: right, dx: 0.205, dy: 0.108 }
    expect:
      - label: 菜单只有「复制绝对路径」一项
        ax: { has: "复制绝对路径" }
      - label: 菜单不显示「复制相对路径」（不显示置灰 / 不可用的相对项）
        ax: { not: "复制相对路径" }
      - label: 右键只开菜单：剪贴板仍是哨兵
        clipboard: { exact: "GUTTER-707-SENTINEL-EXT" }
      - shot: external-菜单（单项）
  - name: 点「复制绝对路径」（外部文件）
    do: click
    target: { any: "复制绝对路径" }
    expect:
      - label: 剪贴板是**绝对路径** + 第 1 行（MUST NOT 改写成 vault 相对路径）
        clipboard: { exact: "/etc/hosts:1" }
      - label: 成功提示逐字回显
        ax: { has: "已复制 /etc/hosts:1" }
      - label: 菜单已关闭
        ax: { not: "复制绝对路径" }
      - label: 外部会话仍只读（modeline 不再带只读后缀）
        ax: { not: "vault 外 · 只读" }
      - shot: external-首行复制后
      - label: 没有弹 WKWebView 原生菜单（否则后续 ⌘P / 键入会被菜单吃掉）
        ax: { not: "/AXMenuItem \\((?:Look Up|Translate)[^)]*\\)/" }

  - name: 原生菜单守卫——弹了菜单就停在这里，不让后续 /etc/hosts 键入被菜单污染
    do: waitFor
    waitFor:
      not: ["/AXMenuItem \\((?:Look Up|Translate)[^)]*\\)/"]
    timeoutMs: 3000

  # off 档 + ⌥G 的临时 gutter（change global-line-numbers-toggle-nov23：两模式都不常驻时，
  # 本手势唯一存在的形态）。切启动口径为 off 并重启——这是启动真源的通道，不是运行期命令。
  - name: 切到 off 档并重启（启动真源 = config.json 的 [ui] line_numbers）
    do: configWrite
    lineNumbers: off
    expect:
      - label: 配置已落盘（off）
        file: { path: env:config.json, has: "\"line_numbers\": \"off\"" }

  - name: 重新打开 md 文档（off 档：gutter 不常驻）
    do: open
    file: gutter 空格 中文.md
    marker: "GUTTER-707-MARKER"
    expect:
      - label: 文档已装载
        editor: { has: "GUTTER-707-MARKER" }
      - shot: off-md-起点-无-gutter

  - name: 重建编辑器焦点（打开已存在的标签 / 重启后焦点留在 chrome 上，⌥G 是 editor 作用域）
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
  - name: ⌥G 打开跳转输入条（临时 gutter 的唯一来源）
    do: key
    key: "alt+g"
    expect:
      - label: 输入条在场（截图外的唯一在读证据）
        ax: { has: '/AXTextField = "1"/' }
      - shot: off-md-临时-gutter

  - name: 右键临时 gutter 首行 → 菜单打开，输入条与临时 gutter 保持在场
    do: click
    target: { role: AXTextArea, button: right, dx: -0.015, dy: 0.01 }
    expect:
      - label: 菜单两项在场
        ax: { has: "复制相对路径" }
      - label: 菜单的绝对路径项也在场
        ax: { has: "复制绝对路径" }
      - label: 右键打开菜单不写剪贴板（仍是上一步的 /etc/hosts:1）
        clipboard: { exact: "/etc/hosts:1" }
      - shot: off-md-临时-gutter-菜单

  - name: 用 ↓ 与 Enter 选择「复制绝对路径」
    do: keys
    keys: ["down", "enter"]
    expect:
      - label: 剪贴板 = vault 绝对路径 + 第 1 行（临时 gutter 与常驻 gutter 同一口径）
        clipboard: { exact: "/private/tmp/lumir-m102-acceptance/gutter 空格 中文.md:1" }
      - label: 成功提示逐字回显
        ax: { has: "已复制 /private/tmp/lumir-m102-acceptance/gutter 空格 中文.md:1" }
      - label: 输入条仍开着（goto-line 放行协作浮层焦点，没有因 focusout 收起）
        ax: { has: '/AXTextField = "1"/' }
      - label: 菜单关闭后焦点回到输入条
        ax: { focused: "AXTextField" }
      - shot: off-md-临时-gutter-选择后

  - name: 等上一条成功 toast 消退（负向断言前置）
    do: waitFor
    waitFor:
      not: ["已复制"]
    timeoutMs: 8000
  - name: 写入哨兵并再次右键 → Esc 取消（只关菜单、不收起输入条）
    do: clipboardText
    text: "GUTTER-707-CANCEL-GOTO"
  - name: 再次右键临时 gutter 首行
    do: click
    target: { role: AXTextArea, button: right, dx: -0.015, dy: 0.01 }
    expect:
      - label: 菜单在场（Esc 前）
        ax: { has: "复制相对路径" }
  - name: 按 Esc 取消菜单
    do: key
    key: escape
    expect:
      - label: 菜单已关闭
        ax: { not: "复制相对路径" }
      - label: 取消不写剪贴板（哨兵原样）
        clipboard: { exact: "GUTTER-707-CANCEL-GOTO" }
      - label: 取消不出成功提示
        ax: { not: "已复制" }
      - label: Esc 只关菜单：输入条仍在场
        ax: { has: '/AXTextField = "1"/' }
      - label: 取消后焦点回到输入条
        ax: { focused: "AXTextField" }
      - shot: off-md-临时-gutter-取消后

  - name: Escape 收起输入条（临时 gutter 随之卸除）
    do: key
    key: escape
    expect:
      - label: 输入条已收起
        ax: { not: "AXTextField" }

  - name: 打开 code 文件（off 档：同样不常驻）
    do: open
    file: block-copy.txt
    marker: "纯文本文件"
    expect:
      - label: code 文件已装载到前台
        ax: { has: "纯文本文件" }

  - name: 重建编辑器焦点（同上：⌥G 只在编辑器焦点下命中）
    do: clickEditor
    expect:
      - label: 焦点落在编辑器正文里
        ax: { focused: "AXTextArea" }
  - name: ⌥G 在 code 模式打开输入条（临时 gutter 两模式一致）
    do: key
    key: "alt+g"
    expect:
      - label: 输入条在场
        ax: { has: "/AXTextField = \"1\"/" }
  - name: 右键 code 的临时 gutter 首行（code 系数与 md 不同——见文件头）
    do: click
    target: { role: AXScrollArea, button: right, dx: 0.205, dy: 0.108 }
    expect:
      - label: 菜单在场（两模式临时 gutter 同一口径）
        ax: { has: "复制相对路径" }
      - label: 输入条仍开着（菜单打开没有卸除临时 gutter）
        ax: { has: '/AXTextField = "1"/' }
  - name: 用 ↓ 与 Enter 选择「复制绝对路径」（code 临时 gutter）
    do: keys
    keys: ["down", "enter"]
    expect:
      - label: 剪贴板逐字 = vault 绝对路径 + block-copy.txt + 第 1 行
        clipboard: { exact: "/private/tmp/lumir-m102-acceptance/block-copy.txt:1" }
      - label: 成功提示逐字回显
        ax: { has: "已复制 /private/tmp/lumir-m102-acceptance/block-copy.txt:1" }
      - label: 输入条仍开着
        ax: { has: '/AXTextField = "1"/' }
      - label: 菜单关闭后焦点回到输入条
        ax: { focused: "AXTextField" }
      - shot: off-code-临时-gutter-选择后
  - name: Escape 收起输入条（临时 gutter 随之卸除）
    do: key
    key: escape
    expect:
      - label: 输入条已收起（code）
        ax: { not: "AXTextField" }
---

# 场景 707：行号 gutter 右键复制菜单（change `gutter-copy-menu-dec20`）

## 判据口径

- 右键 MUST NOT 直接写剪贴板：每个右键前写哨兵，右键后断言剪贴板原样且没有成功提示；菜单在场
  且能读到两项（vault 外只读只有绝对路径一项）。
- 菜单项文案来自 D1372 / D1373（zh 列）；成功提示沿用 D947、失败 D155（失败面只在 chromium
  以 `Clipboard.writeText` 拒绝注入覆盖——真机权限框不可脚本化）。
- 绝对路径来自 `vaultAbsolutePath(loadedRoot, rel)`（与文件树「复制完整路径」同一唯一拼法）；
  macOS 把 `/tmp` 规范化为 `/private/tmp`，与场景 47a 同一口径。
- `off` 档 + `⌥G` 的临时 gutter：右键 mousedown 默认行为被消费、goto-line 放行菜单焦点，因此
  输入条与临时 gutter 全程在场；Esc 只关菜单（焦点回输入条），再按一次才收起输入条与 gutter。
- 键盘合同在 chromium 的 `popup-nav-matrix` 里逐键覆盖；本场景用 ↓ / Enter 走一遍真实
  WKWebView 的菜单键盘路径。
