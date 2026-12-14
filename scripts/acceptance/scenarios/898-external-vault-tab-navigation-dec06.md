---
# change external-vault-tab-navigation-dec06：vault 外只读标签的右键「切换并定位」。
#
# 判据：外部标签的首项不是普通 Reveal；右键不激活目标标签；点它先过既有 dirty 三出口，
# 取消不切换；放弃修改后切到文件所属的**已注册** vault，并在目标树里定位到那一行。
#
# 为什么这条判据要真机：右键菜单的指针通道、AX 读屏名（D579 / D1115）、切换后的树头部与
# 目标行都是 WKWebView 的真实上屏面；chromium 层（tests/visual/scenes/tab-menu.spec.ts）
# 负责 DOM / 几何与守卫分支，真机层补「真实右键 + 真实两个合成 vault」的端到端。
id: "898-external-vault-tab-navigation-dec06"
item: 898
tier: full
title: vault 外只读标签右键切换并定位——dirty 守卫、取消不切换、切换后目标行现身
fixtures: [tabs-a.md]
open: tabs-a.md
marker: "标签场景 A"
seed:
  # 两个 vault 都预先注册。**`$vault2` 在 macOS 上是 `/tmp/...`，后端把注册表根 canonicalize
  # 成 `/private/tmp/...`**——这个差别是本场景要真实经过的路径：外部会话由
  # `fs_read_external` 的 canonical `path` 解析归属，不能用用户输入的 `/tmp` 原样前缀去比较。
  # 因此 MUST NOT 为了让断言好写而把 registry 改成非 canonical 的 `/tmp` 写法。
  registry:
    - { id: acc-a, path: $vault, lastOpenedAt: 1757000002000 }
    - { id: acc-b, path: $vault2, lastOpenedAt: 1757000001000 }
  # B 预置一个激活标签的会话（change open-file-on-vault-reveal-dec14 r1 P1-1）：切换后的会话恢复
  # 收尾会 activate beta.md；目标文件 MUST 在恢复之后打开并留在前台，不被恢复顶回后台。
  sessions:
    acc-b:
      panes:
        - { tabs: [beta.md], active: beta.md }
steps:
  - name: 铺外部文件——写进第二个合成 vault（它已注册，但不是当前 vault）
    do: vaultWrite
    file: external-vault-nav.md
    vault: second
    content: "# 外部所属 vault\n\nEXTERNAL-NAV-898\n"

  - name: 起点：内部标签已在前台
    do: settle
    expect:
      - label: 内部标签在前台
        ax: { has: "/AXRadioButton \\(tabs-a\\.md\\) Value: true/" }
      - label: 当前 vault 是验收 vault A
        ax: { has: "vault：lumir-m102-acceptance（点击查看全部 vault）" }
      - shot: 01-内部标签

  - name: 先制造 dirty——后面验既有三出口守卫
    do: type
    text: "NAV-898-DIRTY"
    expect:
      - label: 输入落进内部文档（dirty 成立）
        editor: { has: "NAV-898-DIRTY" }
      - label: 未保存标记上屏
        ax: { has: "（未保存）" }

  - name: 先拿前台（后续真实右键要求 key window）
    do: focusWindow
    retries: 4

  - name: ⌘P 打开快速打开，键入第二个 vault 的绝对路径
    do: keys
    keys: ["cmd+p"]
    expect:
      - label: 输入面出现
        ax: { has: "/AXComboBox \\(按路径快速打开文件\\)/" }

  - name: 键入外部文件的绝对路径并回车（真实路径 → 外部只读会话）
    do: typeInNode
    target: { role: AXComboBox, name: "按路径快速打开文件|external-vault-nav" }
    text: "$vault2/external-vault-nav.md"

  - name: 回车打开
    do: key
    key: return
    expect:
      - label: 外部只读标签出现（读屏名带 D579 的 vault 外只读）
        ax: { has: "vault 外只读" }
      - label: 外部文件成为前台
        ax: { has: "/AXRadioButton \\(external-vault-nav\\.md（vault 外只读）\\) Value: true/" }
      - shot: 02-外部只读标签

  - name: 点内部标签把前台收回去（右键不改上下文的判据起点）
    do: click
    target: { role: AXRadioButton, name: "^tabs-a\\.md（未保存）$" }
    expect:
      - label: 前台回到内部标签
        ax: { has: "/AXRadioButton \\(tabs-a\\.md（未保存）\\) Value: true/" }

  - name: 右键外部标签——菜单出现，首项是切换并定位
    do: click
    target: { role: AXRadioButton, name: "external-vault-nav\\.md", button: right }
    expect:
      - label: 菜单里有「Switch to Its Vault and Reveal…」（D1116 上屏锁 en）
        ax: { has: "Switch to Its Vault and Reveal…" }
      - label: 普通定位项不在场（外部标签 MUST NOT 显示 Reveal in File Tree）
        ax: { not: "Reveal in File Tree" }
      - label: 四条关闭项照旧在场
        ax: { has: "/AXMenuItem \\(Close\\)/" }
      - label: 右键不改上下文：前台仍是内部标签
        ax: { has: "/AXRadioButton \\(tabs-a\\.md（未保存）\\) Value: true/" }
      - shot: 03-外部标签右键菜单

  - name: 点切换并定位——dirty 先把既有三出口摆出来
    do: click
    target: { any: "Switch to Its Vault and Reveal…" }
    expect:
      - label: 既有 dirty 拦截提示在场（点名当前 vault 与脏标签数）
        ax: { has: "切换会丢弃这些修改" }
      - label: 出口一「保存并切换」在
        ax: { has: "保存并切换" }
      - label: 出口二「放弃修改并切换」在
        ax: { has: "放弃修改并切换" }
      - label: 出口三「取消」在
        ax: { has: "/AXButton \\(取消\\)/" }
      - label: 拦下时上下文没变（仍停在 A）
        ax: { has: "vault：lumir-m102-acceptance（点击查看全部 vault）" }
      - shot: 04-dirty-守卫

  - name: 取消——不切换、不定位，外部标签与脏内容都保留
    do: click
    target: { role: AXButton, name: "^取消$" }
    expect:
      - label: 仍停在 A
        ax: { has: "vault：lumir-m102-acceptance（点击查看全部 vault）" }
      - label: 外部标签还在（外部只读标签没有被切走作废）
        ax: { has: "vault 外只读" }
      - label: 脏内容还在编辑器里
        editor: { has: "NAV-898-DIRTY" }
      - label: 拦截浮条已撤下
        ax: { not: "切换会丢弃这些修改" }
      - shot: 05-取消之后

  - name: 再右键外部标签
    do: click
    target: { role: AXRadioButton, name: "external-vault-nav\\.md", button: right }
    expect:
      - label: 菜单再次出现
        ax: { has: "Switch to Its Vault and Reveal…" }
      - label: 右键仍不改上下文
        ax: { has: "/AXRadioButton \\(tabs-a\\.md（未保存）\\) Value: true/" }

  - name: 选「放弃修改并切换」——走既有出口，切换后才定位
    do: click
    target: { any: "Switch to Its Vault and Reveal…" }
    expect:
      - label: dirty 守卫再次出现（第二次请求拿到新的三出口）
        ax: { has: "放弃修改并切换" }
      - label: 仍停在 A（还没切换）
        ax: { has: "vault：lumir-m102-acceptance（点击查看全部 vault）" }
  - name: 点放弃
    do: click
    target: { role: AXButton, name: "^放弃修改并切换$" }
    expect:
      - label: 已切到第二个合成 vault（树头部点名 B）
        ax: { has: "vault：lumir-m102-acceptance-b（点击查看全部 vault）" }
      - label: 目标文件行在目标 vault 的树里现身
        ax: { has: "/AXButton \\(external-vault-nav\\.md\\)/" }
      - label: 外部只读标签随整窗上下文替换作废（不再出现）
        ax: { not: "vault 外只读" }
      - label: 菜单已收起
        ax: { not: "Switch to Its Vault and Reveal…" }
      - label: 目标文件在 B 里以普通可编辑标签打开并成为前台（change open-file-on-vault-reveal-dec14）
        ax: { has: "/AXRadioButton \\(external-vault-nav\\.md\\) Value: true/" }
      - label: content pane 显示目标文件正文
        editor: { has: "EXTERNAL-NAV-898" }
      - label: B 会话恢复出的 beta.md 标签也在（恢复跑过，目标标签没有被它顶回后台）
        ax: { has: "/AXRadioButton \\(beta\\.md\\) Value: false/" }
      - shot: 06-切换并定位之后

  - name: 目标行确实是当前行（再读一次稳定后的树）
    do: settle
    expect:
      - label: 树头部仍是 B
        ax: { has: "vault：lumir-m102-acceptance-b（点击查看全部 vault）" }
      - label: 恢复收尾之后前台仍是目标文件
        ax: { has: "/AXRadioButton \\(external-vault-nav\\.md\\) Value: true/" }
      - label: 目标文件行仍在场（定位不是一闪而过的 toast）
        ax: { has: "/AXButton \\(external-vault-nav\\.md\\)/" }
      - label: 目标 vault 自己的 fixture 行也在场（证明树是 B 的树，不是 A 的残留）
        ax: { has: "/AXButton \\(beta\\.md\\)/" }
      - shot: 07-目标树
---

## 这个场景验什么

change `external-vault-tab-navigation-dec06` 的三条外部标签行为，全部在真实 WKWebView 上判：

1. **菜单项分流**：vault 外只读标签的首项是 `Switch to Its Vault and Reveal…`（D1116，上屏列
   锁定 en），普通 `Reveal in File Tree`（D322）不在场；四条关闭项不动。右键仍不改变前台标签
   ——判据是「右键后 `tabs-a.md` 仍是 `Value: true`」。
2. **dirty 守卫复用**：内部标签 dirty 时点首项，出现既有三出口（保存并切换 / 放弃修改并切换 /
   取消）；「取消」后仍停在 A，外部标签与脏内容都保留，没有任何切换或定位副作用。
3. **切换成功后才定位**：选「放弃修改并切换」后切到文件所属的已注册 vault B，树头部点名 B，
   `external-vault-nav.md` 的行在 B 的树里现身；外部只读标签随整窗上下文替换作废（MUST NOT
   跨 vault 保留）；目标文件随后在 B 里以普通标签打开并成为前台、正文上屏（change
   open-file-on-vault-reveal-dec14：只定位不打开会让用户正在看的文件从 content pane 消失）。

## 判据的写法纪律

1. **两个 vault 都是合成验收 vault**：A = `$vault`，B = `$vault2`（`seed.registry` 显式登记）；
   外部文件只写进 B，A 的树里从始至终没有它——这保证「切换前树里找不到目标行」不是别的原因。
2. **打开路径必须走快速打开的真实绝对路径**：`typeInNode` 注入 `$vault2/external-vault-nav.md`，
   回车后读 `vault 外只读` 与 `Value: true`，证明拿到的是外部只读会话，不是树里点开的 B 内文件。
3. **dirty 现场必须在打开外部标签之前造**：外部标签恒只读，打开后再键入不会产生 dirty；先键入
   `NAV-898-DIRTY` 再走快速打开，守卫的触发条件才是真的。
4. **右键不改上下文用前台 Radio 判**：菜单打开后 `tabs-a.md` 仍 `Value: true`；不要用「菜单出现」
   代替这一条，菜单本身不说明前台。
5. **切换后同时判「B 在场」与「A 的上下文不在」**：树头部点名 B、B 的 `beta.md` 行在场，外部只读
   标签与 A 的标签都不再出现。只判目标行会漏掉「菜单没关 / 旧上下文残留」。
