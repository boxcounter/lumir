---
id: "868-harness-skill-menu-ux-nov25"
item: 868
tier: full
title: Skill 候选：高亮即接受（Enter 新合同）、Ctrl+N/P 同方向键、长列表揭示与响应式加宽（change fix-skill-menu-ux-nov25 + fix-skill-enter-accept-nov26）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-skill.json"
seed:
  registry:
    - { id: acc-skill-ux, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-skill-ux:
      panes:
        - { tabs: [harness-note.md], active: harness-note.md }
      ratio: 0.8
      harnessPane: true
steps:
  - name: 合成 Skill 00（长描述用于宽度证据）
    do: vaultWrite
    file: .agents/skills/acc-skill-00/SKILL.md
    content: |
      ---
      description: 合成 Skill 00 的长描述，用于验证候选在正常 pane 中按可用空间加宽，而不是挤在旧的小菜单里。
      ---
      ACC-SKILL-00-BODY
  - name: 合成 Skill 01
    do: vaultWrite
    file: .agents/skills/acc-skill-01/SKILL.md
    content: |
      ---
      description: 合成 Skill 01 描述
      ---
      ACC-SKILL-01-BODY
  - name: 合成 Skill 02
    do: vaultWrite
    file: .agents/skills/acc-skill-02/SKILL.md
    content: |
      ---
      description: 合成 Skill 02 描述
      ---
      ACC-SKILL-02-BODY
  - name: 合成 Skill 03
    do: vaultWrite
    file: .agents/skills/acc-skill-03/SKILL.md
    content: |
      ---
      description: 合成 Skill 03 描述
      ---
      ACC-SKILL-03-BODY
  - name: 合成 Skill 04
    do: vaultWrite
    file: .agents/skills/acc-skill-04/SKILL.md
    content: |
      ---
      description: 合成 Skill 04 描述
      ---
      ACC-SKILL-04-BODY
  - name: 合成 Skill 05
    do: vaultWrite
    file: .agents/skills/acc-skill-05/SKILL.md
    content: |
      ---
      description: 合成 Skill 05 描述
      ---
      ACC-SKILL-05-BODY
  - name: 合成 Skill 06
    do: vaultWrite
    file: .agents/skills/acc-skill-06/SKILL.md
    content: |
      ---
      description: 合成 Skill 06 描述
      ---
      ACC-SKILL-06-BODY
  - name: 合成 Skill 07
    do: vaultWrite
    file: .agents/skills/acc-skill-07/SKILL.md
    content: |
      ---
      description: 合成 Skill 07 描述
      ---
      ACC-SKILL-07-BODY
  - name: 合成 Skill 08
    do: vaultWrite
    file: .agents/skills/acc-skill-08/SKILL.md
    content: |
      ---
      description: 合成 Skill 08 描述
      ---
      ACC-SKILL-08-BODY
  - name: 合成 Skill 09
    do: vaultWrite
    file: .agents/skills/acc-skill-09/SKILL.md
    content: |
      ---
      description: 合成 Skill 09 描述
      ---
      ACC-SKILL-09-BODY
  - name: 合成 Skill 10
    do: vaultWrite
    file: .agents/skills/acc-skill-10/SKILL.md
    content: |
      ---
      description: 合成 Skill 10 描述
      ---
      ACC-SKILL-10-BODY
  - name: 合成 Skill 11
    do: vaultWrite
    file: .agents/skills/acc-skill-11/SKILL.md
    content: |
      ---
      description: 合成 Skill 11 描述
      ---
      ACC-SKILL-11-BODY
  - name: 合成路径前缀 Skill（/tmp 不得误调用）
    do: vaultWrite
    file: .agents/skills/tmp-acc/SKILL.md
    content: |
      ---
      description: 路径前缀对照
      ---
      TMP-ACC-BODY
  - name: 等外部 Skill 写入 watcher 收敛
    do: sleep
    ms: 1200
  - name: 真实点击 composer 建立键盘焦点
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
    expect:
      - label: composer 已持焦
        ax: { focused: "AXTextArea" }
  - name: 部分匹配多候选：不按方向键，直接 Enter 接受当前高亮首项
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill-0" }
    text: "/acc-skill-0"
    expect:
      - label: 十个候选已出现（不要求全名或唯一候选）
        ax: { has: "AXList (Select a Skill)" }
  - name: Enter 接受首项 acc-skill-00（不发送）
    do: key
    key: enter
    expect:
      - label: 当前高亮首项被写入 composer
        ax: { has: '/AXTextArea = "/acc-skill-00"/' }
      - label: 未把普通文本 /acc-skill-0 发出（transcript 无该行）
        node: { role: AXStaticText, name: "^/acc-skill-0$", present: false }
      - label: 候选已关闭
        ax: { not: "AXList (Select a Skill)" }
      - shot: 00b-多候选默认接受首项
  # preserve-composer（change preserve-composer-across-sessions-nov26）之后，「新建会话」**保留**
  # 输入区文字：此刻 composer 里还是上一步接受的 "/acc-skill-00"，占位句不在场。定位改成
  # 「占位句或保留值」双形态；下一步 typeInNode 用 replace: true（先全选再注入）清掉它，
  # 与「新建会话后是空 composer」的旧假设等价——判据仍只看候选与 ref，不判输入区内容。
  - name: 新建会话，回到长列表导航流程
    do: click
    target: { role: AXButton, name: "新会话" }
  - name: 再次聚焦 composer（保留的文本由下一步 replace 清掉）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill-00" }
  # 停指针的落点取**内容区里的编辑器**（AXTextArea nth 0）：此前停标题条上的标签
  # （AXRadioButton 「harness-note.md」，bbox @255,13），落在套件「可点击安全带」上界 42pt
  # 之外，hover 被拒、滚轮也救不回来（2026-12-10 sweep 的 868 现场）；编辑器中心是中性落点，
  # 只把指针挪出 composer，语义不变。
  - name: 移开指针，确保候选从无 hover 的自动高亮状态打开
    do: hover
    target: { role: AXTextArea, nth: 0 }
  - name: 输入共同前缀，打开十二项长列表
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill" }
    text: "/acc-skill"
    replace: true
    expect:
      - label: 候选列表与长描述已出现
        ax: { has: "合成 Skill 00 的长描述" }
      - shot: 01-长列表与响应式宽度
  - name: 记录编辑器文档基线（导航不得漏进正文）
    do: recordEditor
    as: doc-before-skill-nav
  - name: 打开即有自动视觉游标（首项），Ctrl+N 两次到第三项
    do: keys
    keys: ["ctrl+n", "ctrl+n"]
    gapMs: 120
    expect:
      - label: 导航后候选仍在且正文未变
        editor: { unchangedSince: doc-before-skill-nav }
      # 判几何，不判「行在不在 AX 里」：当前驱动**不裁离屏行**（同 867 的驱动差异），候选行一直
      # 在树里、bbox 是未裁切的内容坐标。可见带用候选列表自己的 AXList 盒作参照（元素相对，
      # 不写窗口绝对坐标）：行盒整体落在列表盒内 = 可见；整体在列表下沿之下 = 在带外。
      - label: 首屏首行在候选列表可见带内（几何：行盒整体落在 AXList 盒内）
        node:
          role: AXStaticText
          name: "^acc-skill-00 "
          present: true
          bbox: { inside: { role: AXList, name: "Select a Skill" } }
      - label: 末项行整体在候选列表下沿之下（几何：与首段同一判据在末项处翻面）
        node:
          role: AXStaticText
          name: "^acc-skill-11 "
          present: true
          bbox: { below: { role: AXList, name: "Select a Skill" } }
      - shot: 02-Ctrl-N-第三项
  - name: Ctrl+P 回第二项
    do: key
    key: "ctrl+p"
    expect:
      - label: 反向导航仍未改编辑器
        editor: { unchangedSince: doc-before-skill-nav }
      - shot: 03-Ctrl-P-回第二项
  - name: Enter 接受第二项
    do: key
    key: enter
    expect:
      - label: 自动游标 00 起、两次下一项接一次上一项得到 acc-skill-01
        ax: { has: '/AXTextArea = "/acc-skill-01"/' }
      - label: 未误选首项
        ax: { not: '/AXTextArea = "/acc-skill-00"/' }
      - label: 接受后编辑器仍未变
        editor: { unchangedSince: doc-before-skill-nav }

  - name: 新建会话，准备从末项反向导航
    do: click
    target: { role: AXButton, name: "新会话" }
  - name: 再次聚焦 composer（保留的 "/acc-skill-01" 由下一步 replace 清掉）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill-01" }
  - name: 移开指针，确保候选从无 hover 的自动高亮状态打开
    do: hover
    target: { role: AXTextArea, nth: 0 }
  - name: 再次打开同一长列表
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill" }
    text: "/acc-skill"
    replace: true
    expect:
      - label: 第二份候选已出现
        ax: { has: "合成 Skill 00 的长描述" }
  - name: Ctrl+N 逐项走到末项（十一拍），末项再按一次停住
    do: keys
    keys: ["ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n", "ctrl+n"]
    gapMs: 90
    expect:
      - label: 逐项导航仍未改编辑器
        editor: { unchangedSince: doc-before-skill-nav }
      - label: 末项行（游标所在项）在候选列表可见带内（几何：行盒整体落在 AXList 盒内）
        node:
          role: AXStaticText
          name: "^acc-skill-11 "
          present: true
          bbox: { inside: { role: AXList, name: "Select a Skill" } }
      - label: 倒数第二项行同样在候选列表可见带内（缺陷现场最先消失的就是这一行）
        node:
          role: AXStaticText
          name: "^acc-skill-10 "
          present: true
          bbox: { inside: { role: AXList, name: "Select a Skill" } }
      - label: 首屏首行被推到候选列表上沿之上＝揭示真的滚到末段（与首段同一判据翻面，防恒绿）
        node:
          role: AXStaticText
          name: "^acc-skill-00 "
          present: true
          bbox: { above: { role: AXList, name: "Select a Skill" } }
      - shot: 04-滚动到末项-末项应完整可见
  - name: Ctrl+P 回到倒数第二项
    do: key
    key: "ctrl+p"
    expect:
      - label: 末段回退仍未改编辑器
        editor: { unchangedSince: doc-before-skill-nav }
      - label: 倒数第二项行（游标所在项）在候选列表可见带内
        node:
          role: AXStaticText
          name: "^acc-skill-10 "
          present: true
          bbox: { inside: { role: AXList, name: "Select a Skill" } }
      - label: 首屏首行仍在候选列表上沿之上（揭示没有回弹到顶部）
        node:
          role: AXStaticText
          name: "^acc-skill-00 "
          present: true
          bbox: { above: { role: AXList, name: "Select a Skill" } }
      - shot: 04b-末段导航-倒数第二项应完整可见
  - name: Enter 接受倒数第二项
    do: key
    key: enter
    expect:
      - label: 末项停住后回退一项得到 acc-skill-10
        ax: { has: '/AXTextArea = "/acc-skill-10"/' }
      - label: 未误选末项
        ax: { not: '/AXTextArea = "/acc-skill-11"/' }
      - label: 整个键盘流程未改编辑器
        editor: { unchangedSince: doc-before-skill-nav }

  - name: 新建会话，准备全名接受
    do: click
    target: { role: AXButton, name: "新会话" }
  - name: 聚焦 composer（保留的 "/acc-skill-10" 由下一步 replace 清掉）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill-10" }
  - name: 移开指针，避免指针悬停改变高亮
    do: hover
    target: { role: AXTextArea, nth: 0 }
  - name: 逐字键入完整 Skill 名 acc-skill-05
    do: typeInNode
    # 定位正则必须同时命中**注入前**（保留值 "/acc-skill-10"）与**注入后**（"/acc-skill-05"）
    # 两种形态：typeInNode 在注入前就按同一 target 找节点（drive.mjs 的 resolve），
    # 只写目标值会在保留值形态上「找不到目标节点」。
    target: { role: AXTextArea, name: "问点什么|/acc-skill-(05|10)" }
    text: "/acc-skill-05"
    replace: true
    expect:
      - label: 候选仍显示（全名命中不关闭候选）
        ax: { has: "AXList (Select a Skill)" }
      - shot: 04c-全名高亮即接受
  - name: 全名态 Enter 同样按高亮接受
    do: key
    key: enter
    expect:
      - label: 全名接受后候选关闭
        ax: { not: "AXList (Select a Skill)" }
      - label: 未接受相邻 Skill
        ax: { not: '/AXTextArea = "/acc-skill-04"/' }
      - label: 编辑器仍未变
        editor: { unchangedSince: doc-before-skill-nav }
  - name: 接受后继续键入一个字符，证明 token 之后留了空格
    do: keys
    keys: ["x"]
    expect:
      - label: 完整名之后留空格，后续输入另起一词（没留空格会拼成 /acc-skill-05x）
        ax: { has: '/AXTextArea = "/acc-skill-05 x"/' }
      - label: 继续输入不重新打开候选
        ax: { not: "AXList (Select a Skill)" }
      - shot: 04d-全名接受后留空格

  - name: 新建会话，准备 Shift+Arrow 原生选区对照
    do: click
    target: { role: AXButton, name: "新会话" }
  - name: 聚焦 Shift+Arrow 对照 composer（保留的 "/acc-skill-05 x" 由下一步 replace 清掉）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill-05 x" }
  - name: 移开指针，确保候选从无 hover 的自动高亮状态打开
    do: hover
    target: { role: AXTextArea, nth: 0 }
  - name: 打开 Shift+Arrow 对照候选
    do: typeInNode
    # 注入前保留值 "/acc-skill-05 x" 与注入后 "/acc-skill" 都命中这一条（子串）。
    target: { role: AXTextArea, name: "问点什么|/acc-skill" }
    text: "/acc-skill"
    replace: true
  - name: Shift+ArrowUp 关闭候选并保留原生扩选
    do: key
    key: "shift+up"
    expect:
      - label: 原生扩选使 caret 离开 Skill token 后候选关闭，事件未被候选消费
        ax: { not: "合成 Skill 00 的长描述" }
      - shot: 05-Shift-Arrow-原生扩选
  - name: 用替换选区的可见结果证明 Shift+Arrow 未被候选消费
    do: keys
    keys: ["z"]
    expect:
      - label: 原生选区被 z 替换，而不是候选导航后保留原文
        ax: { has: '/AXTextArea = "z"/' }
      - label: 替换后候选保持关闭
        ax: { not: "合成 Skill 00 的长描述" }
      - label: Shift 对照仍未改编辑器
        editor: { unchangedSince: doc-before-skill-nav }

  - name: 新建会话，准备 Ctrl+Shift 原生选区对照
    do: click
    target: { role: AXButton, name: "新会话" }
  - name: 聚焦 Ctrl+Shift 对照 composer（保留的 "z" 由下一步 replace 清掉）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|^z$" }
  - name: 移开指针，确保候选从无 hover 的自动高亮状态打开
    do: hover
    target: { role: AXTextArea, nth: 0 }
  - name: 打开 Ctrl+Shift 对照候选
    do: typeInNode
    # 同上：注入前保留值 "z"，注入后 "/acc-skill"。
    target: { role: AXTextArea, name: "问点什么|/acc-skill|^z$" }
    text: "/acc-skill"
    replace: true
  - name: Ctrl+Shift+P 关闭候选但保留原生扩选
    do: key
    key: "ctrl+shift+p"
    expect:
      - label: Ctrl+Shift 沿旧路径关闭候选
        ax: { not: "合成 Skill 00 的长描述" }
      - shot: 06-Ctrl-Shift-原生扩选
  - name: 用替换选区的可见结果证明 Ctrl+Shift+P 未被候选消费
    do: keys
    keys: ["z"]
    expect:
      - label: Ctrl+Shift 原生选区同样被 z 替换
        ax: { has: '/AXTextArea = "z"/' }
      - label: Ctrl+Shift 对照仍未改编辑器
        editor: { unchangedSince: doc-before-skill-nav }

  - name: 新建会话，准备 Meta 对照
    do: click
    target: { role: AXButton, name: "新会话" }
  - name: 聚焦 Meta 对照 composer（保留的 "z" 由下一步 replace 清掉）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|^z$" }
  - name: 移开指针，确保候选从无 hover 的自动高亮状态打开
    do: hover
    target: { role: AXTextArea, nth: 0 }
  - name: 打开 Meta 对照候选
    do: typeInNode
    # 注入前是 Ctrl+Shift 段留下的 "z"，注入后是 "/acc-skill-0"——两态都要能解析。
    # 这里刻意用**与 Alt 段不同的 query**（"-0"）：Alt 段要注入的 "/acc-skill" 必须与保留值不同，
    # 否则 type_text 的落地自验（before/after 值必须变化）会判「未落地」——2026-12-10 sweep 的
    # 868 就停在这一步（focus=current-focus、landed:false，而文本其实已注入）。
    target: { role: AXTextArea, name: "问点什么|/acc-skill|^z$" }
    text: "/acc-skill-0"
    replace: true
  - name: Meta+N 不关闭候选，截图保留真实高亮状态
    do: key
    key: "cmd+n"
    expect:
      - label: Meta 组合不走 Ctrl+N 的候选导航与关闭路径
        ax: { has: "AXList (Select a Skill)" }
      - shot: 07-Meta-N-候选高亮现场
  - name: 关闭 Meta 对照候选
    do: key
    key: escape
    expect:
      - label: Meta 对照后 Escape 合同仍在
        ax: { not: "合成 Skill 00 的长描述" }

  - name: 新建会话，准备 Alt 对照
    do: click
    target: { role: AXButton, name: "新会话" }
  - name: 聚焦 Alt 对照 composer（上一步 Meta 段保留的 "/acc-skill-0" 由下一步 replace 清掉）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill" }
  - name: 移开指针，确保候选从无 hover 的自动高亮状态打开
    do: hover
    target: { role: AXTextArea, nth: 0 }
  - name: 打开 Alt 对照候选
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill" }
    text: "/acc-skill"
    replace: true
  - name: Alt+N 走 macOS 原生组字，不被候选导航消费
    do: key
    key: "alt+n"
    channel: cgevent
    expect:
      - label: Alt+N 的原生组字精确落入 composer
        ax: { has: '/AXTextArea = "/acc-skill˜"/' }
      - label: 组字改变 query 后候选关闭，未产生候选导航
        ax: { not: "AXList (Select a Skill)" }
      - label: Alt 对照仍未改编辑器
        editor: { unchangedSince: doc-before-skill-nav }
      - shot: 08-Alt-N-原生组字现场
  - name: Alt 组字后 Escape 关闭 Harness 面板
    do: key
    key: escape
    expect:
      - label: Harness 面板已关闭
        ax: { has: "AXCheckBox (Harness 面板) Value: 0" }
      - label: Alt 对照候选保持关闭
        ax: { not: "AXList (Select a Skill)" }
  - name: 重开 Harness 面板，准备 20% 窄 pane 对照
    do: click
    target: { role: AXCheckBox, name: "^Harness 面板$" }

  - name: 新建会话，seed 已固定文档侧 80% 与 harness 20%
    do: click
    target: { role: AXButton, name: "新会话" }
    expect:
      - label: 会话文件确认文档侧 80%（AX 读不到栏宽，盘上是比例事实源）
        file: { path: "env:vault-sessions/acc-skill-ux.json", has: '"pane_split_ratio": 0.8' }
      - shot: 09-harness-20pct-窄-pane
  - name: 聚焦 20% 窄 pane composer（保留的 "/acc-skill˜" 由下一步 replace 清掉）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill" }
  - name: 移开指针，确保候选从无 hover 的自动高亮状态打开
    do: hover
    target: { role: AXTextArea, nth: 0 }
  - name: 20% 窄 pane 打开长描述候选并保留几何现场截图
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill" }
    text: "/acc-skill"
    replace: true
    expect:
      - label: 窄 pane 候选真实出现
        ax: { has: "合成 Skill 00 的长描述" }
      - shot: 10-harness-20pct-候选几何现场

  - name: 新建会话，准备 /tmp 路径前缀对照
    do: click
    target: { role: AXButton, name: "新会话" }
  - name: 聚焦 composer（保留的 "/acc-skill" 由下一步 replace 清掉）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill" }
  - name: 移开指针，避免指针悬停改变高亮
    do: hover
    target: { role: AXTextArea, nth: 0 }
  - name: 键入 /tmp，唯一候选高亮即可接受
    do: typeInNode
    # 注入前是 20% 窄 pane 留下的 "/acc-skill"，注入后是 "/tmp"——两态都要能解析。
    target: { role: AXTextArea, name: "问点什么|/tmp|/acc-skill" }
    text: "/tmp"
    replace: true
    expect:
      - label: 路径前缀命中 tmp-acc，候选已出现
        ax: { has: "AXList (Select a Skill)" }
      - shot: 10b-tmp-路径前缀候选
  - name: Enter 接受当前高亮 tmp-acc（不再发送普通文本）
    do: key
    key: enter
    expect:
      - label: 当前高亮被写入 composer（不要求全名）
        ax: { has: '/AXTextArea = "/tmp-acc"/' }
      - label: 未把普通文本 /tmp 发出（transcript 无该行）
        node: { role: AXStaticText, name: "^/tmp$", present: false }
      - label: 候选已关闭
        ax: { not: "AXList (Select a Skill)" }
      - label: 编辑器仍未变
        editor: { unchangedSince: doc-before-skill-nav }
      - shot: 10c-tmp-接受后现场
  - name: 再按 Enter 发送带显式引用的消息
    do: key
    key: enter
    expect:
      - label: composer 已清空（回到占位句）
        ax: { has: "问点什么" }
      - label: composer 不再持有 /tmp-acc
        ax: { not: '/AXTextArea = "/tmp-acc"/' }
      - label: 发送时带显式 Skill 引用 tmp-acc
        file: { path: "env:harness/sessions/acc-skill-ux/*.jsonl", has: '"lumir_skill":"tmp-acc"' }
      - label: transcript 出现 /tmp-acc（不是普通 /tmp）
        node: { role: AXStaticText, name: "^/tmp-acc", present: true }
      - shot: 10d-tmp-发送后现场

  - name: 新建会话，准备无候选对照
    do: click
    target: { role: AXButton, name: "新会话" }
  - name: 聚焦空 composer
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
  - name: 键入零命中的 /zzz
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|/zzz" }
    text: "/zzz"
    expect:
      - label: 无候选（候选不显示）
        ax: { not: "AXList (Select a Skill)" }
  - name: Enter 发送普通文本
    do: key
    key: enter
    expect:
      - label: transcript 出现 /zzz
        node: { role: AXStaticText, name: "^/zzz$", present: true }
      - label: composer 已清空（回到占位句）
        ax: { has: "问点什么" }
      - label: composer 不再持有 /zzz
        ax: { not: '/AXTextArea = "/zzz"/' }
      - label: 候选仍关闭
        ax: { not: "AXList (Select a Skill)" }
      - shot: 10e-无候选发送

  - name: 新建会话，准备 Esc 后发送原文
    do: click
    target: { role: AXButton, name: "新会话" }
  - name: 聚焦空 composer
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }
  - name: 键入 /acc-skill-0 打开候选
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|/acc-skill-0" }
    text: "/acc-skill-0"
    expect:
      - label: 候选已出现
        ax: { has: "AXList (Select a Skill)" }
  - name: Esc 关闭候选，保留原文
    do: key
    key: escape
    expect:
      - label: 候选已关闭
        ax: { not: "AXList (Select a Skill)" }
      - label: composer 原文未被改写
        ax: { has: '/AXTextArea = "/acc-skill-0"/' }
  - name: Enter 发送原文（不创建 Skill 引用）
    do: key
    key: enter
    expect:
      - label: transcript 出现原文 /acc-skill-0
        node: { role: AXStaticText, name: "^/acc-skill-0$", present: true }
      - label: 未被解释成显式 Skill 调用
        file: { path: "env:harness/sessions/acc-skill-ux/*.jsonl", not: '"lumir_skill":"acc-skill-0"' }
      - label: composer 已清空（回到占位句）
        ax: { has: "问点什么" }
      - label: composer 不再持有原文
        ax: { not: '/AXTextArea = "/acc-skill-0"/' }
      - shot: 10f-Esc后发送原文
---

本场景用 Enter 后的实际 ref 判定 Ctrl+N/P 的导航结果，不以「AX 里能看到 option 文本」冒充高亮或滚动位置断言。
接受（全名与部分匹配同路）写入的是 `/名字 `（带尾随空格，见 `tests/unit/skill-menu.test.ts` 对
`skillSelectionSpec` 的断言与 `tests/visual/scenes/skill-hybrid.spec.ts` 的 `/tmp`、`/in` 用例），但**真机 AX 的 `AXTextArea = "…"` 会把值尾的空白裁掉**
（同场景「Enter 接受第二项」按 `/acc-skill-01` 无空格判 PASS，走的是同一条插入路径），因此尾随空格不能靠
「期望值里写一个空格」来证明——那条断言在任何实现下都恒红。改为接受后继续键入一个字符：留了空格才会得到
`/acc-skill-05 x`，没留则是 `/acc-skill-05x`，同一个判据同时锁住「空格」与「caret 落在空格之后」。`/tmp`
那一步同受这条约束：接受后的正向断言不把尾随空格写进判据串（`/tmp-acc`），并以「transcript 不出现
普通 `/tmp`」与「发送文件里出现 `"lumir_skill":"tmp-acc"`」一正一负成对；`Esc` 后发送原文那一段再用
「transcript 出现 `/acc-skill-0`」与「文件无 `lumir_skill`」成对。
长列表揭示的**几何**（活动行 ⊆ 真实可见带、带内不动、留一行上下文、菜单外零滚动）仍由
`tests/visual/scenes/skill-hybrid.spec.ts` 与 `skill-visible-selection-nov25.spec.ts` 的逐拍判据钉住；
修饰键 `defaultPrevented`、候选高亮与 20% 窄 pane 不越界的机器判据同在那里。

真机侧判「行在不在可见带里」用**几何**，不判「行在不在 AX 里」（2026-12-10 驱动批次）：

- 当前 DSH 驱动**不裁离屏行**（`truncated: true [closed_menu]`，与 867 的驱动差异同源）——候选集
  （含首屏行 `acc-skill-00`）一直留在树里，离屏行的 bbox 是**未裁切**的内容坐标；旧写法
  `node present: false` 因此恒红，红的不是产品。
- 判据改成 `node.bbox`：以候选列表自己的 `AXList (Select a Skill)` 盒为参照（元素相对，不写窗口
  绝对坐标），行盒**整体**落在列表盒内 = 可见；整体在列表盒上沿之上 / 下沿之下 = 在带外。
- 三段现场因此写成同一组整盒关系的翻面：首段（窗口在顶部）`acc-skill-00 inside` +
  `acc-skill-11 below`；末段（⌃N 到底）`acc-skill-11 inside`、`acc-skill-10 inside` +
  `acc-skill-00 above`；回退到倒数第二项 `acc-skill-10 inside` + `acc-skill-00 above`。同一判据在
  两种现场必然翻面，不可能恒真；产品没滚动时首屏行仍 inside ⇒ 命中即判红。
- **边界**：这是「行盒相对列表盒」的整盒判据，不判「活动行完整落在像素可见带」的精确几何，也不判
  带内不动 / 留一行上下文——那些由浏览器矩阵（`skill-hybrid.spec.ts`、
  `skill-visible-selection-nov25.spec.ts`，chromium 与 `webkit-realua` 两支）判定，MUST NOT 用 AX
  几何冒充。AX 读不到 `aria-selected` / 左条样式，也读不到 `scrollTop`：「哪一行是游标」由 Enter 的
  实际 ref 判定（`/acc-skill-01`、`/acc-skill-10`），标记样式与完整几何由视觉套件判定——三者分工，
  截图只留现场。Shift/Ctrl+Shift 的原生路径仍用选区替换结果验证，Meta 用候选存续、Alt 用精确组字
  结果验证，不用截图冒充已通过的断言。
## 输入区跨「新建会话」保留（2026-12-09 更新，preserve-composer）

change `preserve-composer-across-sessions-nov26`（Alex 2026-11-26「采纳」）之后，「新建会话」只切换消息
列表：composer 的文字、卡片、光标与撤销历史原样保留（living spec `openspec/specs/harness/spec.md` 的
「新建会话保留输入区」）。本场景写于该 change 之前，多个段落假设「新建会话后是空 composer」——
2026-12-09 全量 sweep 因此在第一个「再次聚焦空 composer」上判红（按占位句找 AXTextArea，而此刻值还在）。

修法只动**前置**、不动判据：聚焦步**与** `typeInNode` 的定位都改成「占位句或上一步的保留值」双
形态（`typeInNode` 在注入前就按同一 target 找节点，只写注入后的目标值会在保留值形态上「找不到
目标节点」）；随后 `typeInNode` 加 `replace: true`（先全选再注入），把保留值清掉再打字。
这等价于旧假设的初始态，场景判据（候选、导航、ref、编辑器未变）一条未改；「新建会话保留输入区」
这一行为本身由场景 878 判定，本场景不重复。

## 停指针的落点（2026-12-10 更新，标题条 hover 被安全带拒绝）

「移开指针」这类前置步此前停在标题条上的文档标签（AXRadioButton 「harness-note.md」），而该标签的
bbox 在 y≈13——套件的「可点击安全带」上界是标题栏 42pt，真鼠标通道拒绝这个落点，滚轮也救不回来
（2026-12-10 全量 sweep 的 868 第一个 hover 步就是这么红的）。改成停在内容区的编辑器
（AXTextArea，节点序 0）：只把指针挪出 composer，不产生 hover UI，语义与判据都不变。

所有 Skill 与描述均为合成 fixture，不读取真实配置或真实 vault。
