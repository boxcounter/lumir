---
id: "14-tabs"
item: 14
tier: full
title: 多标签——动态序号 / 序号直达 / 循环切换 / 关闭确认 / 外部变更点名后台标签
fixtures: [tabs-a.md, tabs-b.md, tabs-long.md]
open: tabs-a.md
marker: "标签场景 A"
steps:
  - name: 首个标签就位（单击树文件 = 直接开一个正式标签）
    do: settle
    expect:
      - shot: 单标签
      - label: 编辑器装载 tabs-a
        editor: { has: "标签场景 A" }
      - label: 标签栏只有一个标签（每个标签恰好一个关闭钮，读屏名「关闭 <文件名>」）
        ax: { count: { pattern: "关闭 ", exact: 1 } }
      - label: 刚打开、还没编辑的标签读屏名不带未保存后缀
        ax: { count: { pattern: "（未保存）", exact: 0 } }

  - name: 键入内容（标签转 dirty）
    do: type
    text: "QQQ"
    expect:
      - shot: 键入后
      - label: 输入真的落进文档
        editor: { has: "QQQ" }

  # change improve-file-open-harness-affordance-nov26 起普通点击 = 当前标签就地打开，
  # ⌘-点击才新开标签并保留当前标签。本场景要建立多标签现场，因此用 ⌘-点击；普通点击的
  # 就地替换与「保留当前标签（内容 / dirty）」判据见场景 883。
  - name: 拿前台（修饰键点击走真实指针通道，要求 Lumir 是 key window）
    do: focusWindow
    retries: 4
  - name: ⌘-点击 tabs-b（真实指针 + 修饰键通道）
    do: click
    target: { role: AXButton, name: "^tabs-b\\.md$", modifiers: ["cmd"] }
    expect:
      - shot: 两个标签
      - label: 第二个文件上屏
        editor: { has: "标签场景 B" }
      - label: 现在有两个标签（⌘-点击新开并保留；tabs-a 的 QQQ 仍在它的标签里）
        ax: { count: { pattern: "关闭 ", exact: 2 } }

  - name: ⌘1 直达第一个标签
    do: key
    key: "cmd+1"
    expect:
      - shot: 直达第一个标签
      - label: 第一个标签的正文回到编辑器（含刚才键入的内容）
        editor: { has: "QQQ" }
      - label: 第二个标签的正文不在编辑器里
        editor: { not: "标签场景 B" }

  - name: ⌃⇥ 循环切到下一个标签
    do: key
    key: "ctrl+tab"
    expect:
      - shot: 循环到下一个标签
      - label: 第二个标签的正文上屏
        editor: { has: "标签场景 B" }

  - name: ⌘2 直达第二个标签（直达与循环落到同一个标签）
    do: key
    key: "cmd+2"
    expect:
      - shot: 直达第二个标签
      - label: 仍在第二个标签
        editor: { has: "标签场景 B" }

  # add-tab-dynamic-numbering-nov27：真实 WKWebView 下分别验左右 Meta 的按住 / 松开。
  # 序号 aria-hidden，截图才是可见性证据；AX 只钉既有标签数量与读屏面不被污染。
  - name: 按住左侧 Command——当前两个标签应叠加序号 1 / 2
    do: modifier
    side: left
    phase: down
    expect:
      - shot: 动态序号-左Command按住-1与2
      - label: 按住只展示序号，标签数量与正文不变
        ax: { count: { pattern: "关闭 ", exact: 2 } }
      - label: 仍在第二个标签
        editor: { has: "标签场景 B" }
  - name: 松开左侧 Command——序号立即撤下
    do: modifier
    side: left
    phase: up
    expect:
      - shot: 动态序号-左Command松开-无序号
      - label: 松开后仍不新增读屏节点或标签
        ax: { count: { pattern: "关闭 ", exact: 2 } }
  - name: 按住右侧 Command——同一当前 pane 仍叠加序号 1 / 2
    do: modifier
    side: right
    phase: down
    expect:
      - shot: 动态序号-右Command按住-1与2
      - label: 右侧 Command 不改前台文档
        editor: { has: "标签场景 B" }
  - name: 松开右侧 Command——不粘住
    do: modifier
    side: right
    phase: up
    expect:
      - shot: 动态序号-右Command松开-无序号
      - label: 右侧松开后标签仍完整
        ax: { count: { pattern: "关闭 ", exact: 2 } }

  - name: ⌘W 关掉干净的当前标签（标签吃掉 ⌘W，不关窗）
    do: key
    key: "cmd+w"
    expect:
      - shot: 关掉一个标签
      - label: 只剩一个标签
        ax: { count: { pattern: "关闭 ", exact: 1 } }
      - label: 当前是剩下的那个标签——⌘W 没有关窗，编辑器仍在渲染
        editor: { has: "标签场景 A" }
      - label: 第二个标签的正文已经不在了
        editor: { not: "标签场景 B" }

  - name: ⌘-点击再开一个标签，把 tabs-a 留在后台（普通点击会替换掉当前标签）
    do: click
    target: { role: AXButton, name: "^tabs-long\\.md$", modifiers: ["cmd"] }
    expect:
      - shot: 后台标签 + 前台长文
      - label: 长文上屏
        editor: { has: "TOP-MARK" }
      - label: 两个标签并存
        ax: { count: { pattern: "关闭 ", exact: 2 } }

  - name: 后台标签的文件被外部删除（浮条必须点名它，且只影响它）
    do: vaultRm
    file: tabs-a.md
    expect:
      - shot: 外部删除浮条
      - label: 浮条点名被删的那一份文档（删的是**后台**标签）
        ax: { has: "「tabs-a.md」" }
      - label: 前台标签的正文没有被顶掉
        editor: { has: "TOP-MARK" }
      - label: 标签数量不变（外部事件不关标签）
        ax: { count: { pattern: "关闭 ", exact: 2 } }

  # ⌘W 对 dirty 标签的确认需要**持久**的 dirty。M278 之前这里得先把自动保存停住（外部删除 →
  # not-found 暂停态），否则「刚打完字」撞不上 2s 防抖窗口（实测：断言那一刻还带未保存标记，
  # 下一步按 ⌘W 时它已被自动保存清掉，标签被直接关掉）。自动保存已整条移除，dirty 由构造就持久。
  - name: 切回被删的那个标签并键入内容（dirty 天然持久，不会被任何定时器清掉）
    do: key
    key: "cmd+1"
    expect:
      - shot: 切回 tabs-a
      - label: tabs-a 的正文回到编辑器
        editor: { has: "标签场景 A" }

  - name: 键入内容（dirty 会一直留着，直到用户显式保存或放弃）
    do: type
    text: "ZWQ"
    expect:
      - label: 输入落进文档
        editor: { has: "ZWQ" }

  - name: ⌘W 关有未保存修改的标签——先给三个出口
    do: key
    key: "cmd+w"
    expect:
      - shot: 关闭确认
      - label: 出现点名该文件的确认提示（文案 D92）
        ax: { has: "有未保存修改，关闭后修改将丢失" }
      - label: 三个动作都在（文案 D93）
        ax: { has: "放弃修改并关闭" }
      - label: 还没选，标签仍在
        ax: { count: { pattern: "关闭 ", exact: 2 } }

  - name: 选「放弃修改并关闭」
    do: click
    target: { role: AXButton, name: "^放弃修改并关闭$" }
    expect:
      - shot: 关闭后
      - label: 被关掉的那个标签不在了，另一个还在
        ax: { count: { pattern: "关闭 ", exact: 1 } }
      - label: 前台回到剩下的长文（关掉当前标签后交给邻座）
        editor: { has: "TOP-MARK" }

  - name: 关掉最后一个标签回空态
    do: key
    key: "cmd+w"
    expect:
      - shot: 空态
      - label: 标签全部关闭
        ax: { count: { pattern: "关闭 ", exact: 0 } }
      - label: 无当前文件：modeline 右段没有「N 行」读数（change slim-modeline-path-jan01 起不再写「无当前文件」）
        node: { role: AXStaticText, name: '^\d+ 行$', present: false }
      - label: 正锚点：modeline 在 AX 树里（行号指示钮在场），上面的「没有 N 行」因此有读数
        ax: { has: "/AXButton \\(行号：(on|off)（点击切换）\\)/" }

  - name: 空态之后还能继续开（空文档会话被复用成新标签）
    do: open
    file: tabs-b.md
    marker: "标签场景 B"
    expect:
      - shot: 空态之后重新打开
      - label: 编辑器装载 tabs-b
        editor: { has: "标签场景 B" }
      - label: 标签栏重新出现（空态是隐藏，不是「关掉就没了」）
        ax: { count: { pattern: "关闭 ", exact: 1 } }

  # —— M238（2026-09-26 Alex 报告）：标签栏溢出时「活跃标签必须完整可见」——
  # 真机通道读不到标签的 bbox（本套件没有几何断言通道），这条不变量的**判据**在 chromium 层
  # （`tests/visual/scenes/m149-tabs.spec.ts` 的「标签溢出：活跃标签恒完整可见」，含反向配对）；
  # 本场景只留一条**人可读的截图证据**：窄窗 + 三个标签（可视区必然溢出）+ 从第 1 个跳到第 3 个。
  - name: 凑满三个标签（普通点击会就地替换；多标签现场一律 ⌘-点击）
    do: type
    text: "PIN1"
    expect:
      - label: 输入落进文档（标签随之 dirty）
        editor: { has: "PIN1" }

  - name: ⌘-点击第二个文件——另开一个新标签
    do: click
    target: { role: AXButton, name: "^callout\\.md$", modifiers: ["cmd"] }
    expect:
      - label: 两个标签并存
        ax: { count: { pattern: "关闭 ", exact: 2 } }

  - name: 键入把第二个标签也固定住
    do: type
    text: "PIN2"
    expect:
      - label: 输入落进文档
        editor: { has: "PIN2" }

  - name: ⌘-点击第三个文件
    do: click
    target: { role: AXButton, name: "^plain\\.md$", modifiers: ["cmd"] }
    expect:
      - label: 三个标签并存
        ax: { count: { pattern: "关闭 ", exact: 3 } }

  - name: 窗口收窄到 520——标签栏可视区随之收窄，三个标签必然溢出
    do: resizeWindow
    width: 520
    expect:
      - label: 窗口宽度生效值 ≈520（AX 钳制后的真实值，±8pt）
        window: { width: 520 }

  - name: ⌘1 回到第一个标签，再 ⌘3 直达第三个（它原本滚在可视区之外）
    do: keys
    keys: ["cmd+1", "cmd+3"]
    expect:
      - label: 第三个标签的正文上屏（切换真的发生了，不是「按了没反应」）
        editor: { has: "纯文本基线" }
      - label: 三个标签都还在（切换不关标签）
        ax: { count: { pattern: "关闭 ", exact: 3 } }
      - shot: 窄窗三标签-⌘3 直达最后一个（截图上第三个标签没有被裁）
---
# 14-tabs —— 多标签（M149）

## 本场景在验什么

标签的**能力面**（会话与切换）在 `src/editor.ts`，**装配面**（标签栏、打开意图、命令）在
`src/main.ts`。本场景走真机通道，验只有在真实 WKWebView + 真实键盘下才成立的事：

1. **打开语义**：⌘-点击树文件新开一个标签（change improve-file-open-harness-affordance-nov26
   起普通点击 = 当前标签就地打开、⌘-点击才新开并保留当前标签；本场景的多标签现场一律用
   ⌘-点击建立，普通点击的就地替换判据见场景 883），关掉全部标签后仍能继续开。
2. **键位**：`⌘1` / `⌘2` 直达、`⌃⇥` 循环、`⌘W` 关当前标签（干净直接关、dirty 先确认、
   关掉当前标签后前台交给邻座）。
3. **动态序号**：左右 Command 各自按住时当前两个标签叠加 1 / 2，松开立即撤下；截图是可见性
   判据，AX 计数与正文读数证明展示不改既有语义。序号的 1–9 顺序、>9 无号、宽度与滚动零变化、
   blur/visibility/destroy 与双 pane 隔离由单元和 chromium 场景机器判定。
4. **外部变更按标签路由**：**后台**标签的文件被外部删除时，浮条点名那一份文档、只影响它
   （前台正文与标签数量都不变）。

## 断言口径

- **标签数量**用「关闭钮的读屏名」计数：每个标签恰好一个关闭钮，读屏名是
  `关闭 <文件名>`（文案 D89）。`pattern: "关闭 "`（带空格）因此等价于「标签总数」，且不会被
  toast / 面板文案误命中——确认提示写的是「关闭后修改将丢失」「放弃修改并关闭」，搜索 panel 与
  大纲浮层里的关闭钮读屏名是「关闭」（无空格）。
- **「哪一份文档在屏幕上」**一律用 `editor.has / editor.not` 判正文串——`AXTextArea.value`
  是编辑器当前文档的文本，标签切换是否真的换了文档，只有它能证。
- **这条场景不断言开始时那次 `（未保存）` 的计数**：`do: type` 本身要几百毫秒到一秒
  （点击 + 注入 + 回读校验），M278 之前 dirty 会被 2s 自动保存清掉，同一个断言因此随机器快慢
  时而红时而绿（实测过一次：断言那一刻还带未保存标记，下一步按 ⌘W 时它已被清掉，标签被直接
  关掉）。自动保存整条移除后 dirty 天然持久，这条时标顾虑不复存在，但计数断言仍未加回来——
  它在本场景里没有新增判别力（dirty 的逐标签隔离与「关闭前确认」由下面两步直接验）。
- **`⌘W` 对 dirty 标签的确认**：M278 之前依赖上一步先把自动保存停住（`vaultRm` 命中**已打开
  文档**时 save-controller 走「文件已被外部删除」分支并暂停自动保存，dirty 才不会被 2s 定时器
  清掉）。现在写盘只由用户的显式动作触发，dirty 一直留到用户保存或放弃为止——上面那一步的
  外部删除改为「制造本场景要验的『文件已被外部删除』现场」，不再是 dirty 持久化的前提。

## 本场景**不**覆盖「切换后滚动 / 光标恢复」——理由与替代通道

滚动位置的恢复是 M149 的核心行为之一，但**本套件没有能判它的可观测**：

- `AXTextArea.value` 不是视口代理。本应用的 scroller 是 `display: grid` 布局，CM 的视口范围
  远比可见区大（实测：可见区只显示约 24 行时，`.cm-content` 里能查到从滚动位置上方约 1000px
  一路到文末的 70+ 行）。所以「正文里有没有某个串」与「视口在哪」无关，
  `editor: { not: "..." }` 这类断言**不可能**成立为滚动判据。
- 套件也读不到 `scrollTop` 与光标位置（`AXSelectedTextRange` 不在 KimiCU 输出里）。

这条覆盖因此放在 **chromium 视觉通道**：`tests/visual/scenes/m149-tabs.spec.ts` 的
「切标签保留滚动位置与撤销史」用例用 `view.posAtCoords` 读出**视口顶行**，断言切换前后是同一行；
并做过**反向验证**——把 `src/editor.ts` 的 `activateSession → activate()` 里那句滚动恢复注释掉
重跑，该用例如实变红（Expected `填充 44 行。` / Received `# 顶部 TOP-MARK`）。撤销史的逐标签
保留同样在那条用例里（⌘Z 撤回的是切走之前那次输入）。

先例：M148 也把「指示段在真机上确实渲染」这件事放在视觉通道（`toc-outline.spec.ts`）。
**能在哪条通道上判得动就放在哪条**，不为了凑覆盖写一条恒真的断言。

## 没进本场景的其他通道（分工说明，不是漏项）

- **普通点击就地替换 / ⌘-点击新开并保留当前标签**：`do: click` 自 M379 起支持
  `target.modifiers`（真机已可表达），判据落在场景 883；视觉场景
  （`tests/visual/scenes/m149-tabs.spec.ts`）另用 `click({ modifiers: ["Meta"] })` 补充
  双击与其它修饰键的矩阵。
- **原生菜单「关闭」项 → `tab.close`**：`do:` 动作点不到 macOS 菜单栏。菜单手术的结构假设与
  事件载荷由 `src-tauri/src/lib.rs` 的内联测试覆盖（`menu_command_only_covers_our_menu_items`
  对 File / Window 两处 id 各断言一次，与 M131 当年的深度相同）；「菜单事件 → 关标签」这条
  前端链路由视觉场景用 `fireMenuCommand(page, "close")` 覆盖。真机上「菜单的关闭项不再带 ⌘W」
  是目视项，见 mission 报告。
- **标签栏自身的视觉**（激活高亮 / dirty 点 / 溢出横滚）：整页容差
  `maxDiffPixelRatio: 0.001`（1200×800 ≈ 960 px）会吞掉整条标签栏，所以视觉回归放在元素级
  基线上（`tab-bar-*.png`）。
- **标签栏溢出时「活跃标签必须完整可见」（M238 新增）**：判据在 chromium 层
  （`tests/visual/scenes/m149-tabs.spec.ts` 的「标签溢出：活跃标签恒完整可见」——矩形包含判据 +
  「手动滚走 → 同一判据判红」的反向配对），本场景末段只留截图证据（窄窗三标签 + ⌘3 直达最后一个）。
  同批的「标签整区可点」也在那条视觉场景里判（含 `×` 右侧内边距这类容器级命中区才覆盖得到的点），
  真机侧的点按通道没有修饰键、也读不到标签 bbox，判不动。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance`，隔离 `XDG_CONFIG_HOME`；真实 vault 只读。
- 本场景会**改**合成 vault：`vaultRm` 删掉 `tabs-a.md`、`do: type` 写脏内容（dirty 内容会按
  自己的 debounce 留下一个崩溃备份）。这些都是合成 vault 里的文件，不触碰任何真实文件。
- **不唤起任何系统应用**（不开外链、不调默认应用）。
- 会 `AXRaise` 抢前台焦点（键盘步骤需要），跑完由套件交还。
