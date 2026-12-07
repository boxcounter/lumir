---
id: "39-titlebar-identity"
item: 39
tier: core
title: 标题栏产品标识块：版本号与 tauri.conf.json 逐字节一致、窄窗 ≈520px 退让 modeline、标识块上拖拽窗口成立、三主题截图
fixtures: [identity.md]
open: identity.md
marker: "标识块场景"
steps:
  - name: 标识块在场：产品名与版本号（值从 tauri.conf.json 读入，不硬编码）
    do: settle
    expect:
      - label: 标识块在场——产品名与版本号是同一父节点下的**相邻两个** AXStaticText（文本恰为 Lumir 与版本号；
          当前真机不合并，分隔符 aria-hidden 不出现，故按「相邻同级」判而非按「·」判）
        ax: { has: '/^([ \t]*)- \[\d+\] AXStaticText = "$appName"[^\n]*\n\1- \[\d+\] AXStaticText = "$appVersion"/' }
      - label: AX 树含版本号（$appVersion = tauri.conf.json 的 version，逐字节比对靠占位符代入保证）
        ax: { has: "$appVersion" }
      - label: 宽窗下 modeline 右段尾**没有**版本号节点（展示位互斥：版本号只在标题栏；按节点判，不按
          「UTF-8 · $appVersion」合并串判——当前真机两者从不合并，那条串恒不命中）
        node: { role: AXStaticText, name: '^· $appVersion$', present: false }
      - shot: 标识块-light-宽窗

  - name: 窄窗退让（D2 备选）：窗口调到 520 宽，版本号退 modeline 右段尾部
    do: resizeWindow
    width: 520
    expect:
      - label: 窗口宽度生效值 ≈520（AX 钳制后的真实值，±8pt）
        window: { width: 520 }
      - label: modeline 右段尾有一个文本恰为「· $appVersion」的节点（当前真机把版本号报成独立节点，不再与右段合并成一条）
        node: { role: AXStaticText, name: '^· $appVersion$', present: true }
      - label: 版本号与产品名已拆开——没有任何 AX 文本节点同时含两者（当前真机两者恒为独立节点，这条是「合并形态」的回归守卫；
          2026-09 的宽窗 dump 里那个「Lumir 0.2.0」合并节点会让它命中，今天不再命中）
        ax: { not: "/$appName[^\\n]{0,4}$appVersion/" }
      - shot: 标识块-窄窗520-退让

  - name: 拉宽恢复：回到 1200，版本号回标题栏、modeline 右段恢复原状
    do: resizeWindow
    width: 1200
    expect:
      - label: 窗口宽度恢复 ≈1200
        window: { width: 1200 }
      - label: modeline 右段尾不再有版本号节点（拉宽后版本号回标题栏）
        node: { role: AXStaticText, name: '^· $appVersion$', present: false }
      - label: 版本号回到标题栏——产品名与版本号重新成为同一父节点下的相邻两个 AXStaticText
        ax: { has: '/^([ \t]*)- \[\d+\] AXStaticText = "$appName"[^\n]*\n\1- \[\d+\] AXStaticText = "$appVersion"/' }
      - shot: 标识块-恢复宽窗

  - name: 主题 dark 下标识块同构（吃 token，零组件级覆盖）
    do: configWrite
    theme: dark
    expect:
      - label: 重启后标识块仍在（dark 下版本号照常读出）
        ax: { has: "$appVersion" }
      - shot: 标识块-dark

  - name: 主题 eink 下标识块同构
    do: configWrite
    theme: eink
    expect:
      - label: 重启后标识块仍在（eink 下版本号照常读出）
        ax: { has: "$appVersion" }
      - shot: 标识块-eink

  - name: 恢复出厂主题 light（不把主题留给下一场景）
    do: configWrite
    theme: light
    expect:
      - label: light 下标识块在
        ax: { has: "$appVersion" }
      - shot: 标识块-light-恢复

  - name: 标识块上按下拖拽窗口成立（drag region 不被标识块阻断）
    do: drag
    target: { x: 120, y: 21 }
    dx: 120
    dy: 40
    allowOutOfBounds: true
    expect:
      - label: 窗口位置随拖拽移动（Δ ≥ 8pt，动作前后 window_bounds 对比）
        window: { moved: true, control: { x: 600, y: 21, dx: 80, dy: 0 } }
---

## 判据说明

- **逐字节一致靠占位符**：`$appName` / `$appVersion` 在场景加载时从本 checkout 的
  `src-tauri/tauri.conf.json` 读真值代入（lib/execute.mjs 的 `appMetaTokens`），断言里的期望值
  因此**就是**真源内容——不是场景里抄一份副本。版本号 bump 后本场景跟着真源走，无需改。
- **拖拽落点 {x:120, y:21}**：**标识块自身**的命中区（1200pt 窗口里 traffic 灯区内、系统按钮之后，
  盒内水平居中处）。标识块是 span 纯展示元素，WKWebView 不给它 AX bbox，故用窗口局部坐标直给
  （drag 的 {x,y} 形态）。判据是窗口位置真的移动（window.moved），不是「拖拽事件发出过」。
- **落点取值纪律（M354，HP1 移位踩的坑）**：这个点 MUST 落在标识块**渲染盒内**，不是「标题栏上
  任意一处」。HP1（change `move-harness-to-pane-chat-frame`）把标识块从标题栏右端移进 traffic
  灯区之后，本场景的旧值 1160 落到了右端 harness toggle 钮上——button 是 Tauri drag.js 的拖拽
  阻断元素，于是窗口拖不动、断言假红（实测 Δ=(0,0)），而标识块的拖拽面其实完好。盒子口径由视觉层
  `tests/visual/scenes/titlebar-identity.spec.ts` 的属性测试钉住：它断言本点落在标识块盒内、且盒内
  均匀采样点全部是拖拽区（无 drag 阻断元素）。**改本场景的落点或改标识块的位置时，两边一起改。**
- **控制拖拽点 {x:600, y:21}（change `classify-window-drag-env-invalid-dec07`）**：`window.moved` 判红时
  套件在同一标题栏的**已知可拖点**补一次控制拖拽，区分「环境不能做原生窗口拖拽」（记 INVALID）与
  「标识块阻断拖拽」（记 FAIL）。控制点取 (600,21)：标题栏 42pt 全宽行内、traffic 灯区（x<78）与
  标识块（x≈78 起、结束于 236 之前，`titlebar-identity.spec.ts` 钉 `box.x≈78` 与 `box.x+box.width ≤ 236`）
  之后、标签栏空区——本场景只开 `identity.md` 一个标签，标签占标签栏左段、其右到 harness toggle 之间是
  空的 `nav.tabstrip` 背景。判据（`src/shell.ts` 的 `header.titlebar` 带 `data-tauri-drag-region="deep"`，
  `nav.tabstrip` role=tablist 不是 clickable）：该点是拖拽区，且不落在标识块 / 标签（role=tab）/
  harness toggle（button）任一阻断元素上——与视觉层「盒内采样点都是拖拽区」同一套
  CLICKABLE_TAGS / INTERACTIVE_ROLES 判据。向量 (80,0) 只做水平最小位移，终点 (680,21) 仍在 1200pt 窗口内。
  **改标识块 / 标签栏 / toggle 的布局时，核对本点仍落在空拖拽区。**
- **拖拽步骤在场景末尾（INVALID 会中止场景，2026-12-07 lead 判定）**：`window.moved: true` 判红后套件可能记
  INVALID（环境不能做原生窗口拖拽），而 INVALID 会中止本场景后续步骤；因此把拖拽步骤移到三主题步骤之后——
  dark / eink / 恢复 light 的 6 条断言先判完，环境判定只影响最后一步、不再吞掉主题同构断言。三主题步骤各自
  `configWrite` 会重启 app，重启后套件按 `tauri.conf.json` 重新钉窗到 1200×800（`run.mjs` 的
  `pinWindowSize(suiteWindowSize())`，39 不在 `NO_PIN_WINDOW_SCENARIOS`），故拖拽仍在 1200 宽布局下跑，
  控制点 (600,21) 与视觉层结构断言的 1200 视口假设成立。
- **主题截图三张**是 Alex 的过目证据（三主题同构的结构断言在 chromium 侧
  `tests/visual/scenes/titlebar-identity.spec.ts`，真机这里留观感证据）。

## 已知边界

- **AX 树里标识块的粒度（真机实测，2026-12-06 重取；2026-09-26 的旧读数已作废）**：WKWebView **不合并**
  标题栏的 `ti-name / ti-sep / ti-version` 三段——宽窗 dump 里是同一父节点下的**相邻两个**
  `AXStaticText`（`- [5] AXStaticText = "Lumir"` 与 `- [6] AXStaticText = "0.22.0"`；分隔符「·」标了
  `aria-hidden` 不出现）。modeline 侧同理：窄窗 dump 里路径、右段、版本号是三个相邻节点
  （`"identity.md"` / `"Markdown · 8 行 · UTF-8"` / `"· 0.22.0"`），版本号**不**并进右段。
  因此「版本号在标题栏还是 modeline」靠三条互补判据定位：宽窗 = 产品名与版本号**相邻同级**
  （行级结构判据：dump 里缩进相同且紧邻的两行）+ modeline 尾**没有**版本号节点（`node … present: false`）；
  窄窗 = 存在文本恰为 `· $appVersion` 的 `AXStaticText` 节点（`node … present: true`）+ 标题栏那对
  相邻节点不再成立。宽 / 窄窗下取值相反。
- **旧的 `not "/UTF-8 · $appVersion/"` 已换成节点判据（2026-12-06）**：版本号今天从不并进右段，那条串
  在宽窗与窄窗下都恒不命中 ⇒ 负向断言恒真。实测「宽窗 modeline 尾多出一个 `· 0.22.0` 节点」这一回归
  形态下它照样 PASS；换成 `node … present: false` 后该形态判红（反向必红读数见证据目录）。
- **为什么不用 `metaLine` 表达「相邻同级」**：套件里唯一实现 `nextSiblingNode` 的断言是 `metaLine`，
  它的 `role` 逐字比较要求「文本恰为 role 的节点」全是文本节点且都成对——而 `Lumir` 同时是
  `AXApplication "Lumir"` / `AXWindow (Lumir)` / `AXWebArea (Lumir)` 的可访问名，`metaLine` 会因这些
  非文本节点判红。故此处用「缩进相同 + 紧邻」的行级判据（等价于同一父节点下的相邻同级）。
- **`not "/$appName[^\n]{0,4}$appVersion/"` 现在是恒真守卫**：两个文本今天从不合并，它只在「合并形态」
  回归时判红。判「版本号在标题栏」不要靠它，靠上面那条相邻同级判据。
- **`AX 树含产品名` 这类子串断言在这里没有区分度**（REVIEW.md 「断言等价于子串」条）：窗口标题是「Lumir」，
  AX dump 里 `AXApplication "Lumir"` / `AXWindow "Lumir"` / `AXWebArea (Lumir)` / 菜单项都不来自标识块，
  所以「含 Lumir」在标识块整个隐藏时照样 PASS——ACL 漏配那一轮实测正是如此（版本号四条断言全红、
  产品名断言照绿）。本场景因此改成上面两条互补判据，MUST NOT 退回 `has: "$appName"` 形态。
- **configWrite 重启后不重开文档**：主题三步只断言标识块在场（它不属于任何文档），
  编辑器内容不是本场景的判据面。
- **resizeWindow 的生效值以窗口管理器为准**：若将来给窗口配 min-width 且 >520，本场景的
  `window.width` 断言会如实 FAIL——那是「退让区间不可达」的真信号，不要为它放宽断言。
