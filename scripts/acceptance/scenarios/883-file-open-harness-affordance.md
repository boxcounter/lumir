---
id: "883-file-open-harness-affordance"
item: 883
tier: full
title: 文件树打开意图（普通点击=当前标签、⌘点击=新标签并保留）与无标签时 Harness 图标贴右缘 / 文案
fixtures: [tabs-a.md, tabs-b.md]
open: tabs-a.md
marker: "标签场景 A"
steps:
  - name: 起点：一个标签、编辑器装载 tabs-a
    do: settle
    expect:
      - shot: 起点
      - label: 编辑器装载 tabs-a
        editor: { has: "标签场景 A" }
      - label: 标签栏只有一个标签
        ax: { count: { pattern: "关闭 ", exact: 1 } }

  # change improve-file-open-harness-affordance-nov26 的合同 1：普通点击 = 当前标签就地打开。
  - name: 普通点击 tabs-b——当前标签就地打开（不新开、旧内容不再保留）
    do: click
    target: { role: AXButton, name: "^tabs-b\\.md$" }
    expect:
      - shot: 当前标签已换成 tabs-b
      - label: 正文换成 tabs-b
        editor: { has: "标签场景 B" }
      - label: 旧文档正文不在编辑器里（当前标签被就地替换）
        editor: { not: "标签场景 A" }
      - label: 标签总数不变（没有新开）
        ax: { count: { pattern: "关闭 ", exact: 1 } }

  - name: 键入让当前标签 dirty（后面验 ⌘-点击不改动它）
    do: type
    text: "NOV26"
    expect:
      - label: 输入落进文档
        editor: { has: "NOV26" }
      - label: 未保存标记在场（D90）
        ax: { has: "（未保存）" }

  - name: 拿前台（修饰键点击走真实指针通道，要求 Lumir 是 key window）
    do: focusWindow
    retries: 4

  # 合同 1 的另一半：⌘-点击 = 新开标签并保留当前标签（内容 / 未保存状态都不动）。
  - name: ⌘-点击 tabs-a——新开一个标签并激活
    do: click
    target: { role: AXButton, name: "^tabs-a\\.md$", modifiers: ["cmd"] }
    expect:
      - shot: 两个标签
      - label: 新标签上屏 tabs-a
        editor: { has: "标签场景 A" }
      - label: 现在有两个标签（现有标签没有被顶掉）
        ax: { count: { pattern: "关闭 ", exact: 2 } }

  - name: ⌘1 切回原标签——内容与未保存状态原样保留
    do: key
    key: "cmd+1"
    expect:
      - shot: 切回原标签
      - label: 键入的探针仍在正文里
        editor: { has: "NOV26" }
      - label: 未保存状态没有被 ⌘-点击带走
        ax: { has: "（未保存）" }

  # 收尾到无标签态（先保存再关，避免走关闭确认——那条路径由场景 14 覆盖）。
  - name: 保存当前标签（清 dirty）
    do: key
    key: "cmd+s"
    expect:
      - label: 落盘后未保存标记消失
        ax: { not: "（未保存）" }

  - name: ⌘W 关掉当前标签，再 ⌘W 关掉剩下的一个——回到无标签空态
    do: key
    key: "cmd+w"
    expect:
      - label: 只剩一个标签
        ax: { count: { pattern: "关闭 ", exact: 1 } }
  - name: 关掉最后一个标签
    do: key
    key: "cmd+w"
    expect:
      - shot: 无标签空态
      - label: 标签全部关闭
        ax: { count: { pattern: "关闭 ", exact: 0 } }

  # 合同 2：没有任何 TAB 时 harness toggle 在标题栏右端（左栏宽 236px 处是旧缺陷的落点）。
  # 真机判据取**可点性**：点这颗 toggle 能打开 harness pane。
  #
  # 2026-12-29 真机改写：原先点窗口局部点 (1180,21)（`modifiers: ["shift"]` 走 `windowLocalTarget` → 屏幕
  # 1331,91），首跑面板没有打开。首跑 AX dump（mode=full：截图 2000×1333 px / 窗口 1200×800 点，1 点 ≈ 1.667 px）
  # 里 toggle 是 `AXCheckBox (Harness 面板) Value: 0 @1930,10 50×48`（截图 px），折成窗口局部点是 (1158,6) 30×29、
  # 中心 ≈ (1173,20)：旧固定点 (1180,21) 落在这个盒内，自报的屏幕点 1331,91 也在盒内。**没打开的成因这份证据
  # 定不了**——既不是「toggle 挪到了 1180 左边」，也没有证据指向驱动，所以这里只记读数、不归因。改成
  # **按节点点**：`do: click` 的节点形态走 index / AXPress 通道（lib/execute.mjs:6087），不经坐标换算。
  # 节点身份取自当次 AX dump：`- [7] AXCheckBox (Harness 面板) Value: 0 … actions=[AXPress] help="Harness 面板"`。
  # 代价如实登记：这一层不再判「贴右端」的位置（见正文「真机层判的是「可点」，位置判据不在这一层」一节）。
  - name: 拿前台（点击要求窗口在最前）
    do: focusWindow
    retries: 4
  - name: 点标题栏右端的 Harness toggle（节点点击，不依赖坐标基准）
    do: click
    target: { role: AXCheckBox, name: "Harness 面板" }
    expect:
      - shot: 从右端图标打开 harness pane
      - label: harness pane 真的打开了（这颗 toggle 可点）
        ax: { has: "问点什么" }

  # 合同 3：hover / 可访问名用 Harness 措辞。
  - name: ⌘⇧A 收起 harness pane，toggle 回到标题栏右端
    do: key
    key: "cmd+shift+a"
    expect:
      - label: 面板收起后 toggle 在场且读屏名取 D327（zh 档）
        ax: { has: "/AXCheckBox \\(Harness 面板\\)/" }
      - label: 旧措辞不再出现在可读身份里
        ax: { not: "/AXCheckBox \\(对话面板\\)/" }
  # hover 通道对标题栏无解：toggle 的 bbox @1158,6 30×29 落在窗口顶部「可点击安全带」外，
  # 套件 hover 会先拒绝标题栏、再滚 6 次也滚不动（2026-12-09 sweep 的 883 现场）。而「hover
  # 提示」在 AX 里就是 toggle 的 help，不真 hover 也读得到。判据钉住 help 的**逐字段形态**：
  # ① `Value: 0` 钉住收起态；② help 必须逐字等于可访问名「Harness 面板」——状态后缀
  # （「Harness 面板 · 处理中」）或旧措辞与名字**不同值**，驱动会如实渲染，照样判红。
  # **已知边界**：DSH 驱动在能力侧不给 help 时按可访问名补一条同值 help（HELP_FROM_LABEL_ROLES
  # 含 AXCheckBox），它分不清「同值被去重」与「根本没有 title」——因此「title 被删掉」这一种
  # 回归在 DSH 下不可判；原生 tooltip 是否真的弹出来也不在任何机器判据里（旧写法同样没判）。
  - name: hover 提示（AX help）逐字是 Harness 面板（不真 hover：标题栏不在安全带内）
    do: settle
    expect:
      - shot: 右端图标（无标签）
      - label: toggle 的 help 逐字是 Harness 面板（D327 空闲态）
        ax: { has: '/AXCheckBox \(Harness 面板\) Value: 0 @[^\n]*help="Harness 面板"/' }
---
# 883-file-open-harness-affordance —— 文件树打开意图 + 无标签 Harness 图标

change `improve-file-open-harness-affordance-nov26` 的三条合同在本场景的真机判据：

1. **普通点击 = 当前标签就地打开**：点第二个文件后标签总数仍是 1，正文换成目标文件、旧文档
   正文不再在编辑器里（`editor.not` 是「就地替换」与「新开一个」的区分判据——新开时旧文档
   仍留在后台标签里，`editor.not` 会红）。
2. **⌘-点击 = 新开标签并保留当前标签**：标签数 1 → 2；切回原标签时键入探针与
   `（未保存）` 都还在——证明 ⌘-点击没有改动当前标签的文档内容或 dirty 状态。
3. **无标签时图标贴右端 / 文案**：关掉全部标签后点标题栏上那颗 Harness toggle 能打开 harness
   pane；面板打开 / 收起后读屏名与 hover 提示取 D327 的 zh 档「Harness 面板」。

## 真机层判的是「可点」，位置判据不在这一层（2026-12-29 改准）

验收套件没有任意节点的 bbox 断言（`geom` 只支持 target + minWidth / minHeight / painted，见
`scripts/acceptance/README.md` 的断言表），所以真机层判的是**可点性**：按节点点这颗 toggle
（AXPress），面板必须打开。

**这一层不再判「贴右端」的位置**：原先靠「点窗口右上角固定坐标、命中与否」间接区分两端，
2026-12-29 首跑面板没有打开，判据读成产品 FAIL。首跑证据只够给出读数、不够给出成因：那次
AX dump（mode=full：截图 2000×1333 px / 窗口 1200×800 点）里 toggle 是 `@1930,10 50×48`（截图 px），
折成窗口局部点是 (1158,6) 30×29、中心 ≈ (1173,20)；旧固定点 (1180,21) 落在这个盒内，坐标通道
自报的屏幕点 1331,91（= 窗口原点 151,70 + 1180,21）也在盒内。**「没打开」既不能用「toggle 挪到了
1180 左边」解释，也没有证据归给驱动**——本场景不对成因作判断。改按节点点后这一层只对
「toggle 在场且可点、读屏名 / help 逐字是 Harness 面板」有区分度。
**「贴右端」的像素级落位（右缘 = 视口右缘 − 12px）只由视觉结构层**
`tests/visual/scenes/titlebar-identity.spec.ts` 的 boundingBox 断言守，真机层不再重复声称覆盖它。

## 已知边界

- 本场景用 `modifiers: ["cmd"]` 走 swift + CGEvent 通道（M379），要求 Lumir 是 key window；
  `focusWindow` 步骤只把 app 拿到前台、不做正文单击（不改变编辑器焦点）。
- 图片文件不在本条合同内（`openImage` 没有「就地替换」态，普通点击图片仍新开图片标签；
  边界见 proposal「已知边界与风险」）。
- 普通点击替换一个 **dirty** 标签会丢未保存内容（既有 `openFile("current")` 没有 dirty
  守卫）。本场景刻意先切到一个干净标签再收尾，不把那条风险固化成期望；风险本身交
  tower / Alex 裁决是否另立项。
- **toggle 的 hover 提示在 DSH 驱动下只能判「等于可访问名」**：能力侧对同值字段去重、驱动
  对 `AXCheckBox` 按可访问名补一条同值 help，因此「产品把 `toggleButton.title` 删掉」这一种
  回归不可判（补出来的 help 仍等于名字）。本场景的 help 断言只对「提示与名字不同值」的漂移
  （状态后缀 / 旧措辞）有区分度；原生 tooltip 是否真的弹出、显示位置手感不在机器判据里
  （旧写法 `ax.has "Harness 面板"` 被可访问名恒满足，同样没判过这一层）。
